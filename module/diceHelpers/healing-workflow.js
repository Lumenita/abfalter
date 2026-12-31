const healingTemplate = "systems/abfalter/templates/dialogues/diceRolls/resolveHealingCard.hbs";
const applyingHealingMessages = new Set();
const l = key => game.i18n.localize(`abfalter.${key}`);

/** Use current LP, including negative LP; never reduce LP or exceed the maximum. */
export function healingAmount(mode, amount, current, maximum) {
    if (![amount, current, maximum].every(Number.isFinite) || amount < 0 || maximum < 0) return null;
    const missing = Math.max(0, maximum - current);
    if (!["fixed", "missingLPPercent"].includes(mode)) return null;
    const requested = mode === "missingLPPercent" ? Math.floor(missing * amount / 100) : Math.floor(amount);
    return Math.min(missing, Math.max(0, requested));
}

/** Linked tokens share LP; unlinked tokens have distinct synthetic actor UUIDs. */
export function healingTargets(tokens) {
    const targets = new Map();
    for (const token of tokens ?? []) {
        if (token?.actorUuid && token?.tokenUuid) {
            if (!targets.has(token.actorUuid)) targets.set(token.actorUuid, {actorUuid:token.actorUuid, tokenUuid:token.tokenUuid, name:token.name});
            continue;
        }
        if (!token) continue;
        const doc = token.document ?? token;
        const actor = token.actor ?? doc.actor;
        if (!actor?.uuid || !doc.uuid || targets.has(actor.uuid)) continue;
        targets.set(actor.uuid, {actorUuid:actor.uuid, tokenUuid:doc.uuid, name:token.name ?? doc.name ?? actor.name});
    }
    return [...targets.values()];
}

async function targetActor(target) {
    const token = await fromUuid(target.tokenUuid);
    const actor = token?.actor;
    return actor?.uuid === target.actorUuid ? actor : null;
}

function renderHealingCard(healingData) {
    return foundry.applications.handlebars.renderTemplate(healingTemplate, {
        healingData,
        pending:healingData.status === "pending",
        processing:healingData.status === "processing",
        complete:healingData.status === "complete"
    });
}

/** Generic entry point for spells, psychic powers, Ki, consumables and other healing sources.
 * targets: tokens, token documents, or snapshots from healingTargets(); mode: fixed or missingLPPercent.
 * Creates a GM-only review message; does not mutate the targets.
 */
export async function createHealingResolutionMessage({actor, targets, sourceName, sourceMessageId = null, mode = "fixed", amount}) {
    if (!actor?.isOwner && !game.user.isGM) throw new Error("Caster is not owned.");
    if (!["fixed", "missingLPPercent"].includes(mode) || !Number.isFinite(amount) || amount < 0) throw new Error("Invalid healing data.");
    const existing = sourceMessageId && game.messages.find(m => m.flags?.abfalter?.healingData?.sourceMessageId === sourceMessageId);
    if (existing) return existing;
    const gmIds = game.users.filter(user => user.isGM).map(user => user.id);
    if (!gmIds.length) throw new Error(l("healingNoGM"));
    const rows = [];
    for (const target of healingTargets(targets)) {
        const recipient = await targetActor(target);
        const current = recipient?.system?.lp?.value;
        const maximum = recipient?.system?.lp?.max;
        const suggested = healingAmount(mode, amount, current, maximum);
        if (suggested === null) throw new Error(`${l("healingInvalidTargets")} (${target.name})`);
        rows.push({...target, current, maximum, suggested, applied:0, status:"pending", pending:true});
    }
    if (!rows.length) throw new Error(l("healingInvalidTargets"));
    const healingData = {sourceName, sourceMessageId, actorUuid:actor.uuid, casterName:actor.name,
        mode, amount, percentage:mode === "missingLPPercent", status:"pending", targets:rows};
    const content = await renderHealingCard(healingData);
    // Only GMs receive target LP and adjustment controls, even for player-originated casts.
    const message = await ChatMessage.create({user:game.user.id, speaker:ChatMessage.getSpeaker({actor}), content,
        whisper:gmIds, flags:{abfalter:{customChatHeaderCard:true, healingData}}});
    if (!message) throw new Error("Healing resolution message was not created.");
    return message;
}

/** Only a GM can apply a submitted resolution. Each target is refreshed at application time. */
export async function resolveApplyHealingToActors(msg, html, ev) {
    ev?.preventDefault();
    if (!game.user.isGM || applyingHealingMessages.has(msg.id)) return;
    const live = game.messages.get(msg.id) ?? msg;
    const original = live.flags?.abfalter?.healingData;
    if (original?.status !== "pending") return;
    const overrides = new Map();
    for (const input of html.querySelectorAll("input.healingOverride")) {
        if (input.value.trim() === "") continue;
        const value = Number(input.value);
        if (!Number.isSafeInteger(value) || value < 0) {ui.notifications.warn(l("healingInvalidAmount")); return;}
        overrides.set(input.dataset.actorUuid, value);
    }
    applyingHealingMessages.add(msg.id);
    const data = foundry.utils.deepClone(original);
    const save = async () => live.update({content:await renderHealingCard(data), "flags.abfalter.healingData":data});
    try {
        // Persist a processing guard before modifying LP. An interrupted card needs manual review.
        data.status = "processing";
        await save();
        for (const target of data.targets) {
            target.pending = false;
            try {
                const actor = await targetActor(target);
                const current = actor?.system?.lp?.value;
                const maximum = actor?.system?.lp?.max;
                const override = overrides.get(target.actorUuid);
                const amount = healingAmount(override === undefined ? data.mode : "fixed", override ?? data.amount, current, maximum);
                if (amount === null) throw new Error("Target unavailable or invalid LP values.");
                target.current = current;
                target.maximum = maximum;
                target.applied = 0;
                target.after = current;
                if (amount > 0) await actor.update({"system.lp.value":current + amount});
                target.applied = amount;
                target.after = current + amount;
                target.status = "applied";
                target.success = true;
            } catch (error) {
                target.status = "review";
                target.review = true;
                console.error("Abfalter | Healing target requires review", target.tokenUuid, error);
            }
            await save();
        }
        data.status = "complete";
        await save();
    } catch (error) {
        console.error("Abfalter | Healing application interrupted", error);
        ui.notifications.error(l("healingResolutionFailed"));
    } finally {
        applyingHealingMessages.delete(msg.id);
    }
}
