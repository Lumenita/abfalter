import { rollSeries } from "./roll-display.js";
import { getCombatSettings, rollVisibility } from "../utilities/abfalterSettings.js";
import { pierceResistanceBonus } from "../utilities/spell-metamagic.js";
import { applicableImmunities, effectImmunityBonus } from "../utilities/immunities.js";
import { supernaturalShieldRules, supernaturalShieldDamage, resolvedDefenseShield, applySupernaturalShieldDamage } from "../utilities/supernatural-shield.js";

const combatResolutionTemplate = "systems/abfalter/templates/dialogues/diceRolls/resolveCombatCard.hbs";
export function renderEffectResolution(resolveData, basicInfo) {
    return foundry.applications.handlebars.renderTemplate(
        "systems/abfalter/templates/dialogues/diceRolls/resolveEffectCard.hbs", {resolveData, basicInfo}
    );
}

const shieldText = key => game.i18n.localize(`abfalter.supernaturalShield.${key}`);

/** Keep ordinary character damage separate from shield overflow and LP loss. */
export function refreshShieldResolution(defender, actor, attack, rules) {
    if (!defender.shieldId) return null;
    defender.standardDamage ??= Number(defender.totalDmg ?? 0);
    const shield = actor ? resolvedDefenseShield(actor, defender) : null;
    defender.shieldUnavailable = !shield;
    if (!shield) {
        defender.shieldResult = null;
        defender.totalDmg = defender.standardDamage;
        if (defender.overflowImmunities) defender.immunity = null;
        return null;
    }
    const beforeLP = Number(shield.system.lp.value);
    const result = supernaturalShieldDamage({shieldLP: beforeLP, baseDamage: attack.dmg,
        atPen: attack.atPen, attack: attack.finalValue, defense: defender.defenseTotal, ...rules});
    defender.shieldName = shield.name;
    defender.shieldResult = {...result, beforeLP, maxLP: Number(shield.system.lp.max)};
    // A successful block can overflow, but never also deals ordinary hit damage.
    // Character immunities do not protect the shield's own LP.
    if (result.blocked && defender.overflowImmunities) {
        const overflow = calculateResolvedDamage({
            baseDamage: result.overflowDamage, damagePercent: 1, immunities: defender.overflowImmunities
        });
        defender.immunity = overflow.immunity;
        defender.totalDmg = overflow.signedDamage;
    } else {
        defender.totalDmg = defender.standardDamage - result.overflowDamage;
    }
    defender.dmgColor = defender.totalDmg < 0 ? "fumbleRoll" : "openRoll";
    return shield;
}

async function resolutionActor(id, defender) {
    // New cards retain the scene token UUID (important for unlinked NPCs).
    const token = defender.tokenUuid ? await fromUuid(defender.tokenUuid) : canvas.tokens?.get(id);
    const actor = token?.actor;
    return actor && (!defender.actorUuid || actor.uuid === defender.actorUuid) ? actor : null;
}

export function createAttackWorkflow(actor, selectedDefenderIds = []) {
    const ids = [...new Set(selectedDefenderIds.filter(Boolean))];
    return {
        attackerUserId: game.user.id,
        attackerActorId: actor.id,
        attackerTokenId: actor.token?.id ?? actor.getActiveTokens()?.[0]?.id ?? null,
        attackerGnosis: actor.system?.info?.gnosis,
        selectedDefenderIds: ids,
        targetStates: Object.fromEntries(ids.map(id => [id, {status:"pending"}]))
    };
}

export function allDefensesCompleted(workflow) {
    const ids = workflow?.selectedDefenderIds ?? [];
    return ids.length > 0 && ids.every(id => workflow?.targetStates?.[id]?.status === "completed");
}


/** Pure damage calculation for a successful contested combat hit.
 */
function calculateHit({baseDamage, damagePercent, baseReduction = 0, finalReduction = 0, allMultiplier = 1, typeMultiplier = 1}) {
    const reducedBaseDamage = Math.max(0, Number(baseDamage) - Number(baseReduction));
    const percentageDamage = Number(damagePercent) > 0 ? reducedBaseDamage * Number(damagePercent) : 0;
    const multipliedDamage = Math.max(0, Math.round(percentageDamage * Number(allMultiplier) * Number(typeMultiplier)));
    const actualDamage = Math.max(0, multipliedDamage - Number(finalReduction));
    return { reducedBaseDamage, percentageDamage, multipliedDamage, actualDamage, signedDamage: actualDamage ? -actualDamage : 0 };
}

export function calculateResolvedDamage(hit) {
    const normal = calculateHit(hit);
    const options = hit.immunities;
    if (!options || !normal.actualDamage) return normal;
    if (options.full) return {...normal, actualDamage: 0, signedDamage: 0, immunity: {strength: "full"}};

    // Compare independent hits: never halve an already reduced elemental hit.
    const reduction = 5 * options.value;
    const reduced = reduction > 0 ? calculateHit({...hit, baseDamage: hit.baseDamage - reduction}) : normal;
    if (options.half && normal.actualDamage / 2 <= reduced.actualDamage) {
        const actualDamage = Math.floor(normal.actualDamage / 2);
        return {...normal, actualDamage, signedDamage: actualDamage ? -actualDamage : 0,
            immunity: {strength: "half", beforeHalf: normal.actualDamage}};
    }
    if (reduced.actualDamage < normal.actualDamage) {
        return {...reduced, immunity: {strength: "value", baseReduction: reduction}};
    }
    return normal;
}

// Use the same rounding for the GM's live preview and the eventual LP update.
export function adjustedDamage(defender, multiplier) {
    if (defender.immunity?.strength === "half") {
        const amount = Math.floor(defender.immunity.beforeHalf * Math.abs(multiplier) / 2);
        return amount ? -Math.sign(multiplier) * amount : 0;
    }
    return Math.floor(Number(defender.totalDmg ?? 0) * multiplier);
}

function attackerGnosis(workflow, token) {
    return token?.actor?.system.info?.gnosis ?? workflow.attackerGnosis
        ?? game.actors?.get(workflow.attackerActorId)?.system.info?.gnosis;
}

export async function finalizeDefenseMessage({defenseMessageId}) {
    const defenseMessage = game.messages.get(defenseMessageId);
    if (!defenseMessage) return;

    const defenseWorkflow = defenseMessage.flags.abfalter.defenseWorkflow;
    const defenseDetails = defenseMessage.flags.abfalter.defenseDetails;
    const rollData = defenseMessage.flags.abfalter.rollData ?? [];

    if (!defenseWorkflow || !defenseDetails) return;

    const parentMessage = game.messages.get(defenseWorkflow.parentMessageId);
    if (!parentMessage) return;

    const workflow = foundry.utils.deepClone(
        parentMessage.flags.abfalter.workflow ?? {}
    );

    const tokenId = defenseWorkflow.defTokenId;

    if (!workflow.targetStates) workflow.targetStates = {};
    // One accepted defense per target, irrespective of the number of active shields.
    if (workflow.targetStates[tokenId]?.status === "completed") return;

    const lastRoll = rollData[rollData.length - 1];
    const finalDefenseTotal = lastRoll?.total ?? defenseDetails.finalValue;

    workflow.targetStates[tokenId] = {
        ...workflow.targetStates[tokenId],
        status: "completed",
        defenseMessageId: defenseMessage.id,
        defenseSubLabel: defenseDetails.defTypeName,
        defenseName: defenseDetails.label,
        defenseType: defenseDetails.defenseType,
        combatDefenseType: defenseDetails.combatDefenseType,
        finalValue: finalDefenseTotal,
        formula: defenseDetails.formula,
        shieldId: defenseDetails.shieldId ?? null,
        shieldName: defenseDetails.shieldName ?? "",
        armorFinal: defenseDetails.armorFinal
    };

    await parentMessage.update({"flags.abfalter.workflow": workflow});

    const allDone = allDefensesCompleted(workflow);

    if (!allDone) return;

    if (defenseWorkflow.resolutionType === "effect") {
        await createEffectResolutionMessage({msg: parentMessage});
    } else {
        await createCombatResolutionMessage(parentMessage);
    }
}

export async function createCombatResolutionMessage(msg) {
    const existing = game.messages.find(message => message.flags?.abfalter?.resolveData?.sourceAttackMessageId === msg.id);
    if (existing) return existing;
    const attackDetails = msg.flags.abfalter.attackDetails;
    const workflow = msg.flags.abfalter.workflow;
    const atkSettings = msg.flags.abfalter.atkSettings;
    const defenderIds = workflow.selectedDefenderIds;
    const attackerToken = canvas.tokens?.get(workflow.attackerTokenId);
    const combatSettings = getCombatSettings();

    const resolveData = {
        sourceAttackMessageId: msg.id,
        attackColor: rollSeries(msg.flags.abfalter.rollData)?.color,
        shieldRules: supernaturalShieldRules(),
        attackerValues: {
            finalValue: 0,
            formula: attackDetails.formula,
            dmg: attackDetails.dmg,
            dmgMod: attackDetails.dmgMod ?? 0,
            atPenMod: attackDetails.atPenMod ?? 0,
            ignoresAT: attackDetails.ignoresAT === true,
            dmgType: attackDetails.dmgType,
            atPen: attackDetails.atPen,
            attackSubLabel: attackDetails.actionName,
            attackName: attackDetails.label
        },
        atkSettings,
        defenderIds,
        defenderValues: Object.fromEntries(
            defenderIds.map(id => {
                const targetState = workflow.targetStates?.[id] ?? {};
                const token = canvas.tokens?.get(id);
                const defenderDisposition = token?.document?.disposition ?? CONST.TOKEN_DISPOSITIONS.NEUTRAL;
                const isFriendly = defenderDisposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY;
                const defSettings = {
                    resDefDmgTaken: isFriendly || combatSettings.resDefDmgTaken,
                    resFinalAT: isFriendly || combatSettings.resFinalAT,
                    resDefDmgPer: isFriendly || combatSettings.resDefDmgPer,
                    resShowDmgFormula: isFriendly || combatSettings.resShowDmgFormula,
                    resDefInfoMsg: isFriendly || combatSettings.resDefInfoMsg,
                    resCcNum: isFriendly || combatSettings.resCcNum,
                }
                const view = rollVisibility(token?.actor, "def", id);
                view.hidePercentage = !defSettings.resDefDmgPer;
                return [id, {
                    view,
                    tokenUuid: token?.document?.uuid ?? null,
                    actorUuid: token?.actor?.uuid ?? null,
                    portrait: token?.document?.texture?.src ?? token?.actor?.img ?? "",
                    name: token?.name ?? targetState.defenseName ?? "Unknown Defender",
                    defenseTotal: targetState.finalValue,
                    armorFinal: targetState.armorFinal ?? 0,
                    dmgPercentage: 0,
                    totalDmg: 0,
                    ccBonus: 0,
                    dmgInfo: "",
                    defenseSubLabel: targetState.defenseSubLabel,
                    defenseName: targetState.defenseName,
                    defenseType: targetState.defenseType,
                    combatDefenseType: targetState.combatDefenseType,
                    shieldId: targetState.shieldId ?? null,
                    shieldName: targetState.shieldName ?? "",
                    formula: targetState.formula ?? "",
                    defSettings
                }];
            })
        ),
        resolved: false
    };

    const lastIndex = (msg.flags.abfalter.rollData?.length ?? 1) - 1;
    const finalAttackValue = Number(
        msg.flags.abfalter.rollData?.[lastIndex]?.total
        ?? attackDetails?.value
        ?? 0
    );
    resolveData.attackerValues.finalValue = finalAttackValue;

    const attackDamage = Number(attackDetails?.dmg ?? 0);
    const gnosis = attackerGnosis(workflow, attackerToken);
    const attackAtPen = Math.max(0, Number(attackDetails?.atPen ?? 0));

    for (const id of resolveData.defenderIds) {
        const defenderData = resolveData.defenderValues[id];
        if (!defenderData) continue;

        const defenderActor = canvas.tokens?.get(id)?.actor;
        const immunities = applicableImmunities(defenderActor, attackDetails.dmgType, gnosis);
        const defenseTotal = Number(defenderData.defenseTotal ?? 0);
        const diff = finalAttackValue - defenseTotal;
        const effectiveArmor = attackDetails.ignoresAT === true ? 0 : Math.max(0, Number(defenderData.armorFinal ?? 0) - attackAtPen);

        if (diff < 0) {
            if (defenderData.shieldId) defenderData.overflowImmunities = immunities;
            const counter = Math.floor(Math.abs(diff) / 2);

            defenderData.defended = true;
            defenderData.ccBonus = counter;
            defenderData.dmgPercentage = 0;
            defenderData.totalDmg = 0;
            if (!defenderData.defSettings.resDefInfoMsg) {
                defenderData.dmgInfoGM = `${game.i18n.localize("abfalter.defCcBonus")}: +${counter}`;
                defenderData.dmgInfoPlayer = game.i18n.localize("abfalter.hiddenToGm");
            } else {
                defenderData.dmgInfoGM = `${game.i18n.localize("abfalter.defCcBonus")}: +${counter}`;
                defenderData.dmgInfoPlayer = defenderData.defSettings.resCcNum ? `${game.i18n.localize("abfalter.defCcBonus")}: +${counter}` : `${game.i18n.localize("abfalter.defCcBonus")}: ???`;
            }
        } else {
            const damagePercent = combatSettings.resDmgFormula 
                ? calculateCoreExxetDmgPercentage(diff, effectiveArmor) 
                : calculateDamagePercentage(diff, effectiveArmor) ;
            const percentValue = Math.round((damagePercent * 100) * 100) / 100;


            const otherStats = defenderActor?.system?.otherStats ?? {};
            const receivedStats = defenderActor?.system?.combatDmgReceivedStats ?? {};

            const damageTypeMap = {
                CUT: "cutRecDmg",
                IMP: "impRecDmg",
                THR: "thrRecDmg",
                HEAT: "heatRecDmg",
                COLD: "coldRecDmg",
                ELE: "eleRecDmg",
                ENE: "eneRecDmg"
            };
            const receivedDamageKey = damageTypeMap[String(attackDetails.dmgType).toUpperCase()];
            const allDamageMultiplier = Number(receivedStats.allRecDmg?.final ?? 1);
            const typeDamageMultiplier = Number(receivedStats[receivedDamageKey]?.final ?? 1);
            const terms = {
                // Preserve the rule used for this hit when the card is reopened.
                absorption: combatSettings.resDmgFormula ? CORE_ABSORPTION : null,
                baseReduction: otherStats.dmgRdcBaseFinal ?? 0,
                finalReduction: otherStats.dmgRdcFinal ?? 0,
                allMultiplier: allDamageMultiplier,
                typeMultiplier: typeDamageMultiplier
            };
            const { signedDamage, immunity, reducedBaseDamage, multipliedDamage } = calculateResolvedDamage({
                immunities, baseDamage: attackDamage, damagePercent, ...terms
            });
            defenderData.ccBonus = 0;
            defenderData.dmgPercentage = percentValue;

            if (immunity) defenderData.immunity = immunity;
            defenderData.damageTerms = {...terms, reducedBaseDamage, multipliedDamage};
            defenderData.totalDmg = signedDamage;
            defenderData.dmgColor = defenderData.totalDmg < 0 ? "fumbleRoll" : "openRoll";
            if (!defenderData.defSettings.resDefInfoMsg) {
                defenderData.dmgInfoGM = damagePercent > 0
                    ? (
                        combatSettings.resDefInfoLumi
                            ? game.i18n.localize("abfalter.defResLumiRules") 
                            : game.i18n.localize("abfalter.defResCoreRules")
                    )
                    : ( 
                        combatSettings.resDefInfoLumi
                        ? game.i18n.localize("abfalter.defResLumiRules2") 
                        : game.i18n.localize("abfalter.defResCoreRules2")
                    );
                defenderData.dmgInfoPlayer = game.i18n.localize("abfalter.hiddenToGm");
            } else {
                defenderData.dmgInfoGM = damagePercent > 0
                    ? (
                        combatSettings.resDefInfoLumi
                            ? game.i18n.localize("abfalter.defResLumiRules") 
                            : game.i18n.localize("abfalter.defResCoreRules")
                    )
                    : ( 
                        combatSettings.resDefInfoLumi
                        ? game.i18n.localize("abfalter.defResLumiRules2") 
                        : game.i18n.localize("abfalter.defResCoreRules2")
                    );
                defenderData.dmgInfoPlayer = defenderData.dmgInfoGM;
            }
        }
        defenderData.hiddenInfo = defenderData.dmgInfoGM !== defenderData.dmgInfoPlayer;
        defenderData.effectiveArmor = effectiveArmor;
        if (defenderData.shieldId) {
            refreshShieldResolution(defenderData, canvas.tokens?.get(id)?.actor, resolveData.attackerValues, resolveData.shieldRules);
        }
    }

    let basicInfo = {
        view: msg.flags.abfalter.basicInfo?.view ?? rollVisibility(attackerToken?.actor, "atk", workflow.attackerTokenId),
        portrait: attackerToken?.document?.texture?.src ?? msg.flags?.abfalter?.basicInfo?.portrait ?? "",
        name: attackerToken?.actor?.name ?? msg.flags?.abfalter?.basicInfo?.name ?? "Unknown Attacker",
        userName: "Gamemaster"
    };

    const content = await renderCombatResolution(resolveData, basicInfo);

    const gmUser = game.users.find(u => u.isGM && u.active) || game.users.find(u => u.isGM);
    if (!gmUser) {
        ui.notifications.error("No GM user found.");
        return;
    }

    const chatData = {
        user: gmUser.id,
        speaker: {
            alias: gmUser.name
        },
        content: content,
        flags: {            
            abfalter: {
                resolveData,
                basicInfo,
                customChatHeaderCard: true
            } 
        }
    };

    let rollMode = game.settings.get("core", "messageMode");
    ChatMessage.applyMode(chatData, rollMode);
    await ChatMessage.create(chatData);
}

export async function createEffectResolutionMessage({msg = null, effectDetails = null, workflow = null}) {
    if (msg) {
        effectDetails ??= msg.flags?.abfalter?.effectDetails;
        workflow ??= msg.flags?.abfalter?.workflow;
    }

    if (!effectDetails || !workflow) return;

    const defenderIds = workflow.selectedDefenderIds ?? [];
    const attackerToken = canvas.tokens?.get(workflow.attackerTokenId);
    const gnosis = attackerGnosis(workflow, attackerToken);

    let finalEffectValue = null;

    if (effectDetails.useProj && msg) {
        const rollData = msg.flags?.abfalter?.rollData ?? [];
        const lastIndex = rollData.length - 1;

        finalEffectValue = Number(
            rollData?.[lastIndex]?.total ??
            effectDetails.value ??
            0
        );
    }

    const resolveData = {
        effectDetails,
        attackerValue: finalEffectValue,
        attackColor: rollSeries(msg?.flags?.abfalter?.rollData)?.color,
        defenderIds,
        defenderValues: {},
        resolved: false
    };

    for (const id of defenderIds) {
        const targetState = workflow.targetStates?.[id] ?? {};
        const token = canvas.tokens?.get(id);

        if (!token?.actor) continue;
        const view = rollVisibility(token.actor, "def", id);
        const immunityBonus = effectImmunityBonus(token.actor, effectDetails, gnosis);
        const armorMultiplier = effectDetails.useAT && effectDetails.effectType === "magic" ? Number(effectDetails.resistanceATMultiplier) || 0 : 0;

        /*
         * No projection:
         * automatically proceed to resistance.
         */
        if (!effectDetails.useProj) {
            resolveData.defenderValues[id] = {
                view,
                portrait: token.document.texture.src,
                name: token.name,

                penetrated: true,
                requiresResistance: true,

                resValue: effectDetails.resValue,
                resTypeList: effectDetails.resTypeList,

                failedRes: false,
                resBonus: 0,
                ...(armorMultiplier ? {armorResBonus: Math.max(0, Number(token.actor.system.armor?.body?.[`a${String(effectDetails.atLabel).slice(0,1).toUpperCase()}${String(effectDetails.atLabel).slice(1).toLowerCase()}Final`]) || 0) * armorMultiplier} : {}),

                useImmunity: effectDetails.useImmunity === true,
                immunityBonus,
                immunityType: effectDetails.immunityType ?? ""
            };

            continue;
        }

        /*
         * Projection:
         * compare attack vs defense normally.
         */
        const defenseTotal = Number(targetState.finalValue ?? 0);
        const diff = finalEffectValue - defenseTotal;
        const effectiveArmor = effectDetails.useAT ? Math.max(0, Number(targetState.armorFinal ?? 0)) : 0;
        const damagePercent = diff > 0 ? calculateDamagePercentage(diff, effectiveArmor) : 0;
        const penetrated = damagePercent >= 0.10;
        const failedRes = !penetrated;

        const requiresResistance =
            penetrated ||
            (failedRes && effectDetails.resOnFailedProj === true);

        const resBonus = failedRes && effectDetails.resOnFailedProj
            ? Number(effectDetails.failedProjResBonus) || 0
            : 0;

        resolveData.defenderValues[id] = {
            view,
            portrait: token.document.texture.src,
            name: token.name,

            defenseTotal,
            difference: diff,

            armorFinal: Number(targetState.armorFinal ?? 0),
            effectiveArmor,

            hypotheticalDamagePercentage: Math.round(damagePercent * 100),
            ...(effectDetails.effectType === "magic" && effectDetails.pierceResistance ? {pierceResBonus: pierceResistanceBonus(effectDetails.pierceResistance, damagePercent)} : {}),

            penetrated,
            requiresResistance,

            resValue: effectDetails.resValue,
            resTypeList: effectDetails.resTypeList,

            failedRes,
            resBonus,
            ...(armorMultiplier ? {armorResBonus: effectiveArmor * armorMultiplier} : {}),

            useImmunity: effectDetails.useImmunity === true,
            immunityBonus: requiresResistance ? immunityBonus : 0,
            immunityType: effectDetails.immunityType ?? "",

            defenseSubLabel: targetState.defenseSubLabel,
            defenseName: targetState.defenseName,
            shieldId: targetState.shieldId ?? null,
            shieldName: targetState.shieldName ?? "",
            formula: targetState.formula ?? ""
        };
    }

    const basicInfo = {
        view: msg?.flags?.abfalter?.basicInfo?.view ?? rollVisibility(attackerToken?.actor, "effect", workflow.attackerTokenId),
        portrait: attackerToken?.document?.texture?.src ?? "",
        name: attackerToken?.actor?.name ?? "",
        userName: game.user.isGM ? game.i18n.localize("abfalter.gm") : game.user.name
    };

    const content = await renderEffectResolution(resolveData, basicInfo);

    const chatData = {
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({
            actor: attackerToken?.actor
        }),
        content,
        flags: {
            abfalter: {
                resolveData,
                basicInfo,
                customChatHeaderCard: true,
                effectResolution: true
            }
        }
    };

    const rollMode = game.settings.get("core", "messageMode");
    ChatMessage.applyMode(chatData, rollMode);

    await ChatMessage.create(chatData);
}

const CORE_ABSORPTION = 20;
const AT_ABSORPTION = 10;

function afterAbsorption(diff, armorCount, absorption) {
    return diff - absorption - AT_ABSORPTION * armorCount;
}

export function calculateCoreExxetDmgPercentage(diff, armorCount) {
    return Math.floor(afterAbsorption(diff, armorCount, CORE_ABSORPTION) / 10) / 10;
}

export function calculateDamagePercentage(diff, armorCount) {
    if (diff <= 0) return 0;

    if (armorCount === 0) {
        if (diff < 30) return 0;
        if (diff < 40) return 0.10;
        if (diff < 50) return 0.30;
        if (diff < 60) return 0.50;
        return (Math.floor((diff - 60) / 10) + 6) * 0.10;
    }

    if (armorCount === 1) {
        if (diff < 30) return 0;
        if (diff < 40) return 0.10;
        if (diff < 50) return 0.20;
        if (diff < 60) return 0.40;
        return (Math.floor((diff - 60) / 10) + 5) * 0.10;
    }

    if (armorCount >= 2) {
        const start = armorCount * 10;
        if (diff <= start) return 0;
        return Math.floor((diff - start) / 10) * 0.10;
    }

    return 0;
}

// Display the stored totals, including the system's rounding and zero minimum.
// Current actor values can differ when the GM reopens an applied resolution.
export function damageFormula(attack, defender, factor = defender.appliedMultiplier ?? 1, lp = defender.totalDmg, playerView = null) {
    const l = key => game.i18n.localize(`abfalter.${key}`);
    const {damageTerms: terms, shieldResult: shield, immunity} = defender;
    const lines = [];
    const addition = (total, extra) => `${total - extra} ${extra < 0 ? "−" : "+"} ${Math.abs(extra)} = ${total}`;
    const subtract = (value, key) => value ? ` ${value < 0 ? "+" : "−"} ${Math.abs(value)} (${l(key)})` : "";

    // Keep separately hidden attack, defense and armor totals out of the player tooltip.
    if (!playerView || !(playerView.hideTotal || defender.view?.hideTotal)) {
        const diff = attack.finalValue - defender.defenseTotal;
        lines.push(`${attack.finalValue} (${l("attack")}) − ${defender.defenseTotal} (${l("defense")}) = ${diff}`);
        if (terms?.absorption !== undefined && (!playerView || !defender.view?.hideFinalArmor)) {
            const armor = `${defender.effectiveArmor} ${l("at")}`;
            const percent = `${defender.dmgPercentage}%`;
            if (terms.absorption === null) {
                lines.push(`${diff} (${armor}, ${l("rollCard.damageTable")}) → ${percent}`);
            } else {
                const net = afterAbsorption(diff, defender.effectiveArmor, terms.absorption);
                lines.push(`${diff} − ${terms.absorption} (${l("rollCard.absorption")}) − (${armor} × ${AT_ABSORPTION}) = ${net}`);
                lines.push(`${net} → ${percent} (${l("rollCard.roundDown")})`);
            }
        }
    }
    if (attack.ignoresAT) lines.push(l("rollCard.ignoresArmor"));
    else if (!playerView || !(playerView.hidePen || defender.view?.hideArmor || defender.view?.hideFinalArmor)) {
        if (attack.atPenMod) lines.push(`${addition(attack.atPen, attack.atPenMod)} (${l("atPen")})`);
        lines.push(`${defender.armorFinal ?? 0} (${l("at")}) − ${attack.atPen} (${l("atPen")}) = ${defender.effectiveArmor} (${l("finalAt")})`);
    }
    if (attack.dmgMod) lines.push(`${addition(attack.dmg, attack.dmgMod)} (${l("rollCard.baseDamage")})`);
    if (shield) {
        const bonus = shield.atPenBonus ? ` + ${shield.atPenBonus} (${l("atPen")})` : "";
        const incoming = shield.blocked || shield.shieldDamage ? `${Math.max(0, attack.dmg)}${bonus} → ` : "";
        lines.push(`${shieldText("shieldDamage")} · ${incoming}${shield.shieldDamage} ${l("lp")}`);
        if (shield.blocked) lines.push(`${attack.dmg} − ${shield.beforeLP} (${l("shield")}) = ${shield.overflowDamage} (${shieldText("overflowDamage")})`);
    }
    const reduction = subtract(immunity?.baseReduction, "immunity.label");
    if (terms) {
        const baseRed = subtract(terms.baseReduction, "rollCard.damageReduction");
        if (baseRed || reduction) {
            lines.push(`${attack.dmg} (${l("rollCard.baseDamage")})${baseRed}${reduction} = ${terms.reducedBaseDamage} (${l("rollCard.finalBaseDamage")})`);
        }
        if (terms.reducedBaseDamage || (!baseRed && !reduction)) {
            const all = terms.allMultiplier !== 1 ? ` × ${terms.allMultiplier} (${l("allDmgMult")})` : "";
            const type = terms.typeMultiplier !== 1 ? ` × ${terms.typeMultiplier} (${l("typeDmgMult")})` : "";
            lines.push(`${terms.reducedBaseDamage} × ${defender.dmgPercentage}%${all}${type} = ${terms.multipliedDamage}`);
        }
        if (terms.finalReduction && (terms.multipliedDamage || terms.finalReduction < 0)) {
            const final = Math.max(0, terms.multipliedDamage - terms.finalReduction);
            lines.push(`${terms.multipliedDamage}${subtract(terms.finalReduction, "finalRed")} = ${final}`);
        }
    } else if (defender.totalDmgFormula) {
        lines.push(defender.totalDmgFormula);
    } else if (shield?.blocked && reduction) {
        lines.push(`${shield.overflowDamage}${reduction} = ${Math.max(0, shield.overflowDamage - immunity.baseReduction)} (${l("rollCard.finalBaseDamage")})`);
    } else if (defender.defended && !shield?.blocked) {
        lines.push(`${l("rollCard.defended")} · 0 ${l("dmgShort")}`);
    }
    if (immunity?.strength === "full") lines.push(`${l("full")} ${l("immunity.label")} · 0 ${l("dmgShort")}`);
    const multiplier = factor === 1 ? "" : ` × ${factor}`;
    if (immunity?.strength === "half") {
        lines.push(`${-immunity.beforeHalf}${multiplier} ÷ 2 (${l("immunity.label")}) = ${lp} ${l("lp")}`);
    } else if (multiplier) {
        lines.push(`${defender.unscaledDamage ?? defender.totalDmg}${multiplier} = ${lp} ${l("lp")}`);
    } else {
        lines.push(`${lp} ${l("lp")}`);
    }
    return lines.join("\n");
}

function renderCombatResolution(resolveData, basicInfo) {
    const defenderValues = {};
    for (const [id, defender] of Object.entries(resolveData.defenderValues)) {
        const hide = !defender.defSettings?.resShowDmgFormula;
        const formula = damageFormula(resolveData.attackerValues, defender);
        const publicFormula = hide ? null : damageFormula(resolveData.attackerValues, defender, undefined, undefined, basicInfo.view);
        defenderValues[id] = {...defender, hideDamageFormula: hide, damageFormula: formula,
            playerDamageFormula: publicFormula !== formula ? publicFormula : null};
    }
    return foundry.applications.handlebars.renderTemplate(combatResolutionTemplate, {
        resolveData: {...resolveData, defenderValues}, basicInfo
    });
}

export function updateResolveDamagePreview(msg, html, ev) {
    const control = ev.currentTarget;
    if (control.type === "radio" && !control.checked) return;

    const multiplier = Number(control.value);
    const defenderContainer = control.closest(".resolveDefenderContainer");
    if (!defenderContainer) return;

    const baseDamage = Number(defenderContainer.dataset.baseDamage ?? 0);
    const totalDamageEl = defenderContainer.querySelector(".resolveDefenderTotalDamageValue");
    if (!totalDamageEl) return;

    const defender = msg.flags?.abfalter?.resolveData?.defenderValues?.[defenderContainer.dataset.defenderId];
    const newDamage = adjustedDamage(defender ?? {totalDmg: baseDamage}, multiplier);
    totalDamageEl.textContent = newDamage;
    const tip = defenderContainer.querySelector(".rcDamageFormula .rcTip");
    if (tip && defender) {
        const formula = damageFormula(msg.flags.abfalter.resolveData.attackerValues, defender, multiplier, newDamage);
        tip.textContent = tip.classList.contains("abfPrivate") ? `⟨${formula}⟩` : formula;
    }
    totalDamageEl.classList.toggle("fumbleRoll", newDamage < 0);
    totalDamageEl.classList.toggle("openRoll", newDamage >= 0);
}

const applyingDamageMessages = new Set();

export async function resolveApplyDamageToActors(msg, html, ev) {
    ev?.preventDefault();
    if (!game.user.isGM) return;
    const live = game.messages.get(msg.id) ?? msg;
    const original = live.flags?.abfalter?.resolveData;
    if (!original || applyingDamageMessages.has(msg.id) || original.resolved || original.processing) {
        ui.notifications.info("This damage resolution has already been applied or is being processed.");
        return;
    }
    applyingDamageMessages.add(msg.id);
    const resolveData = foundry.utils.deepClone(original);
    const basicInfo = foundry.utils.deepClone(live.flags?.abfalter?.basicInfo ?? {});
    // A pending message can predate the shared card view. Keep its hidden
    // fields private when it is redrawn for processing or after application.
    const prior = resolveData.atkSettings;
    basicInfo.view ??= {
        hideName: prior?.atkTokName === false, hideAction: !prior?.atkWepName,
        hideLabel: !prior?.atkAtkName, hideFormula: !prior?.atkFormula,
        hideTotal: !prior?.atkFinValue, hideDamage: !prior?.atkDmg, hidePen: !prior?.atkAtPen
    };
    for (const [id, defender] of Object.entries(resolveData.defenderValues ?? {})) {
        const settings = defender.defSettings;
        if (settings && settings.resShowDmgFormula == null) {
            const token = canvas.tokens?.get(id);
            settings.resShowDmgFormula = token?.document?.disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY
                || getCombatSettings().resShowDmgFormula;
        }
        defender.view ??= {
            hideName: settings?.defTokName === false, hideAction: !settings?.defWepName,
            hideLabel: !settings?.defAtkName, hideTotal: !settings?.defFinValue,
            hideFinalArmor: !settings?.resFinalAT
        };
        defender.view.hidePercentage ??= !settings?.resDefDmgPer;
    }
    const save = async () => live.update({
        content: await renderCombatResolution(resolveData, basicInfo),
        "flags.abfalter.resolveData": resolveData
    });
    try {
        const rows = new Map([...html.querySelectorAll(".resolveDefenderContainer")].map(row => [row.dataset.defenderId, row]));
        const ids = resolveData.defenderIds ?? Object.keys(resolveData.defenderValues ?? {});
        const plans = [];
        const shieldsUsed = new Set();
        let changed = false;
        let unavailable = false;
        resolveData.shieldRules ??= supernaturalShieldRules();
        for (const id of ids) {
            const defender = resolveData.defenderValues[id];
            const actor = await resolutionActor(id, defender);
            if (!actor) {
                ui.notifications.warn(`${shieldText("targetUnavailable")} (${defender.name})`);
                return;
            }
            if (!Number.isFinite(Number(actor.system?.lp?.value))) {
                ui.notifications.warn(`${shieldText("targetUnavailable")} (${defender.name})`);
                return;
            }
            let shield = null;
            if (defender.shieldId) {
                const previous = JSON.stringify(defender.shieldResult ?? null);
                shield = refreshShieldResolution(defender, actor, resolveData.attackerValues, resolveData.shieldRules);
                changed ||= previous !== JSON.stringify(defender.shieldResult ?? null);
                if (!shield) unavailable = true;
                else {
                    const key = `${actor.uuid ?? actor.id}.${shield.id}`;
                    // Two linked tokens selecting the same shield need separate resolutions.
                    if (shieldsUsed.has(key)) {
                        ui.notifications.warn(shieldText("duplicateResolutionShield"));
                        return;
                    }
                    shieldsUsed.add(key);
                }
            }
            // Existing chat messages may still use the multiplier dropdown.
            const control = rows.get(id)?.querySelector('select.rcFactor, .resolveDmgOption input[type="radio"]:checked');
            const multiplier = Number(control?.value ?? 1);
            if (![-1, 0, 0.5, 1, 1.5, 2].includes(multiplier)) return;
            const totalDmg = adjustedDamage(defender, multiplier);
            if (!Number.isFinite(totalDmg)) {
                ui.notifications.warn(`${shieldText("targetUnavailable")} (${defender.name})`);
                return;
            }
            plans.push({actor, defender, shield, totalDmg, multiplier});
        }
        if (changed || unavailable) {
            await save();
            ui.notifications.warn(shieldText(unavailable ? "resolutionShieldUnavailable" : "resolutionShieldChanged"));
            return;
        }
        // Persist the guard before writing LP. On failure do not retry a partially applied card.
        resolveData.processing = true;
        await save();
        for (const {actor, defender, shield, totalDmg, multiplier} of plans) {
            try {
                if (shield) await applySupernaturalShieldDamage(actor, shield, defender.shieldResult);
                if (totalDmg) {
                    const currentLife = Number(actor.system.lp.value);
                    if (!Number.isFinite(currentLife)) throw new Error("Invalid character LP.");
                    await actor.update({"system.lp.value": currentLife + totalDmg});
                }
                defender.unscaledDamage = defender.totalDmg;
                defender.appliedMultiplier = multiplier;
                defender.totalDmg = totalDmg;
                defender.dmgColor = totalDmg < 0 ? "fumbleRoll" : "openRoll";
                defender.applied = true;
            } catch (error) {
                defender.applicationReview = true;
                console.error("Abfalter | Damage application requires manual review", defender.name, error);
            }
            await save();
        }
        resolveData.processing = false;
        resolveData.resolved = true;
        await save();
    } catch (error) {
        console.error("Abfalter | Combat resolution interrupted", error);
        ui.notifications.error(shieldText("resolutionInterrupted"));
    } finally {
        applyingDamageMessages.delete(msg.id);
    }
}
