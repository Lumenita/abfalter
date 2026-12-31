import { abfalterSettingsKeys } from "./abfalterSettings.js";

const nonnegative = value => Math.max(0, Math.floor(Number.isFinite(Number(value)) ? Number(value) : 0));

export const supernaturalShieldSourceTypes = {
    magic: "abfalter.supernaturalShield.magic",
    psychic: "abfalter.supernaturalShield.psychic",
    ki: "abfalter.supernaturalShield.ki",
    other: "abfalter.supernaturalShield.other"
};

// Merge partial LP edits, enforce the capacity, and never activate an empty shield.
export function normalizeShieldState(current = {}, changes = {}) {
    const max = nonnegative(changes.lp?.max ?? current.lp?.max);
    const value = Math.min(max, nonnegative(changes.lp?.value ?? current.lp?.value));
    const active = (changes.active ?? current.active) === true && value > 0;
    return { lp: { value, max }, active };
}

export function supernaturalShieldRules() {
    return {
        atPenDamage: game.settings.get("abfalter", abfalterSettingsKeys.SupernaturalShield_ATPen),
        damageOnFailure: game.settings.get("abfalter", abfalterSettingsKeys.SupernaturalShield_DamageOnFailure)
    };
}

/**
 * Pure shield damage calculation. Does not mutate a shield, actor, or combat message.
 * On a successful shield defense, overflow is based on ordinary base damage,
 * never on the optional AT penetration bonus. On a failed defense the standard
 * character damage resolver remains responsible for character damage.
 */
export function supernaturalShieldDamage({shieldLP, baseDamage, atPen = 0, attack, defense, atPenDamage = false, damageOnFailure = false} = {}) {
    const lp = nonnegative(shieldLP);
    const base = nonnegative(baseDamage);
    const atk = Number(attack);
    const def = Number(defense);
    if (attack == null || defense == null || !Number.isFinite(atk) || !Number.isFinite(def)) {
        throw new TypeError("A finite attack and defense are required.");
    }
    const blocked = def > atk;
    const eligible = lp > 0 && (blocked || damageOnFailure);
    const bonus = eligible && blocked && atPenDamage ? 10 * nonnegative(atPen) : 0;
    const incoming = eligible ? base + bonus : 0;
    const shieldDamage = Math.min(lp, incoming);
    const remainingLP = lp - shieldDamage;
    const overflowDamage = eligible && blocked ? Math.max(0, base - lp) : 0;
    return { blocked, shieldDamage, remainingLP, overflowDamage, atPenBonus: bonus,
        shattered: lp > 0 && remainingLP === 0 };
}

/** Create a snapshot of an ability's shield LP; later ability changes never refill it. */
export function supernaturalShieldData({name, img, sourceType = "other", maintenanceId = "", lp, description = ""} = {}) {
    const capacity = nonnegative(lp);
    if (!capacity) throw new RangeError("A supernatural shield requires positive LP.");
    return {
        name: name || "Supernatural Shield", type: "supernaturalShield", img: img || "icons/svg/shield.svg",
        system: {
            sourceType: Object.hasOwn(supernaturalShieldSourceTypes, sourceType) ? sourceType : "other",
            maintenanceId, description,
            lp: {value: capacity, max: capacity}, active: true
        }
    };
}

/** Shared creation entry point for magic, psychic, Ki and custom abilities. */
export async function createSupernaturalShield(actor, data, {messageId = ""} = {}) {
    if (!actor?.isOwner) throw new Error("The caster must be owned to create a supernatural shield.");
    const itemData = supernaturalShieldData(data);
    if (messageId) {
        const existing = actor.items.find(item => item.type === "supernaturalShield" && item.flags?.abfalter?.shieldSourceMessageId === messageId);
        if (existing) return existing;
        itemData.flags = {abfalter: {shieldSourceMessageId: messageId}};
    }
    const [shield] = await actor.createEmbeddedDocuments("Item", [itemData]);
    if (!shield) throw new Error("Supernatural shield was not created.");
    return shield;
}

/** Physical defenses use one shared shield preference regardless of weapon/profile. */
export function shieldDefenseType(type) {
    const key = String(type ?? "").trim().toLowerCase();
    if (["combat", "physical", "weapon", "unarmed", "ki"].includes(key)) return "combat";
    if (["psychic", "psy", "psi", "defpsyproj"].includes(key)) return "psychic";
    if (["magic", "defmagicproj"].includes(key)) return "magic";
    return "";
}

function shieldSourceType(item) {
    const source = String(item.system?.sourceType ?? "").trim().toLowerCase();
    const key = source.replace(/^abfalter\.supernaturalshield\./, "");
    return ["psy", "psi"].includes(key) ? "psychic" : key;
}

function isActiveShield(item) {
    return item?.type === "supernaturalShield" && item.system.active === true &&
        Number(item.system.lp?.value) > 0 && Number(item.system.lp?.max) > 0;
}

/** Other shields can be selected with any defense; Ki uses physical defenses. */
export function defenseShields(actor, defenseType) {
    const type = shieldDefenseType(defenseType);
    if (!type) return [];
    const source = type === "combat" ? "ki" : type;
    return actor.items.filter(item => isActiveShield(item) &&
        [source, "other"].includes(shieldSourceType(item)));
}

/** An explicit empty selection preserves untracked projection defenses. */
export function preferredDefenseShield(actor, defenseType, shields = defenseShields(actor, defenseType)) {
    const preferred = actor.flags?.abfalter?.defenseShields?.[shieldDefenseType(defenseType)];
    if (preferred === "") return "";
    return shields.find(shield => shield.id === preferred)?.id ?? shields[0]?.id ?? "";
}

/** Per-dialog state: remember choices independently when switching defense types. */
export function createShieldDefenseControl(html, actor) {
    const row = html.querySelector("#supernaturalShieldRow");
    const select = html.querySelector("#supernaturalShieldDropdown");
    const choices = new Map();
    let currentType = null;
    select.addEventListener("change", () => choices.set(currentType, select.value));
    return {
        show(defenseType) {
            defenseType = shieldDefenseType(defenseType);
            if (currentType === defenseType) return;
            currentType = defenseType;
            const shields = defenseShields(actor, defenseType);
            // Physical defenses need no extra row when there are no eligible shields.
            row.style.display = shields.length || defenseType === "magic" || defenseType === "psychic" ? "" : "none";
            select.replaceChildren();
            const choice = choices.has(defenseType) ? choices.get(defenseType) : preferredDefenseShield(actor, defenseType, shields);
            const none = document.createElement("option");
            none.value = "";
            none.textContent = game.i18n.localize("abfalter.supernaturalShield.noShield");
            select.appendChild(none);
            for (const shield of shields) {
                const option = document.createElement("option");
                option.value = shield.id;
                option.textContent = `${shield.name} (${shield.system.lp.value} / ${shield.system.lp.max} LP)`;
                select.appendChild(option);
            }
            select.value = shields.some(shield => shield.id === choice) ? choice : "";
            choices.set(defenseType, select.value);
        },
        selection(defenseType) {
            defenseType = shieldDefenseType(defenseType);
            if (!defenseType) return {};
            const id = choices.get(defenseType) ?? "";
            // Revalidate against the current actor before consuming any resources.
            const shield = id ? defenseShields(actor, defenseType).find(item => item.id === id) : null;
            if (id && !shield) return null;
            return {shieldId: shield?.id ?? null, shieldName: shield?.name ?? ""};
        }
    };
}

/** Return the exact shield chosen for this defense, never a replacement shield. */
export function resolvedDefenseShield(actor, defense) {
    return defenseShields(actor, defense.defenseType).find(item => item.id === defense.shieldId) ?? null;
}

const isMaintenance = item => ["zeonMaint", "maintPower"].includes(item?.type);
const cascadeShieldDeletion = shield => ["magic", "psychic"].includes(shieldSourceType(shield));

function linkedShields(actor, maintenanceId) {
    return actor.items.filter(item => item.type === "supernaturalShield" && item.system.maintenanceId === maintenanceId);
}

/** Offer same-actor upkeep items only. New links are one-to-one; existing links remain selectable. */
export function shieldMaintenanceChoices(actor, shield, sourceType = shield.system.sourceType) {
    if (!actor?.items) return [];
    const source = shieldSourceType({system: {sourceType}});
    const types = source === "magic" ? ["zeonMaint"] : source === "psychic" ? ["maintPower"] : ["zeonMaint", "maintPower"];
    return actor.items.filter(item => types.includes(item.type) &&
        (shield.system.maintenanceId === item.id && actor.items.get(shield.id) === shield ||
        !linkedShields(actor, item.id).some(other => other.id !== shield.id)));
}

/** Deactivate both ends of a link, including any legacy shields sharing that upkeep. */
export function shieldMaintenanceEndUpdates(actor, shield) {
    const maintenance = actor.items.get(shield.system.maintenanceId);
    if (!isMaintenance(maintenance)) return [];
    const updates = [];
    if (maintenance.system.equipped) updates.push({_id: maintenance.id, "system.equipped": false});
    for (const other of linkedShields(actor, maintenance.id)) {
        if (other.id !== shield.id && other.system.active) updates.push({_id: other.id, "system.active": false});
    }
    return updates;
}

/** Apply LP loss and end linked upkeep in the same embedded-item update. */
export async function applySupernaturalShieldDamage(actor, shield, result) {
    const live = actor.items.get(shield.id);
    if (!isActiveShield(live) || Number(live.system.lp.value) !== result.beforeLP) throw new Error("Shield LP changed before application.");
    if (!result.shieldDamage) return;
    const updates = [{_id: shield.id, "system.lp.value": result.remainingLP, "system.active": !result.shattered}];
    if (result.shattered) updates.push(...shieldMaintenanceEndUpdates(actor, live));
    await actor.updateEmbeddedDocuments("Item", updates, {abfalterShieldSync: true});
    const updated = actor.items.get(shield.id);
    if (!updated || Number(updated.system.lp.value) !== result.remainingLP || (result.shattered && updated.system.active)) {
        throw new Error("Shield damage was not persisted.");
    }
    for (const change of updates.slice(1)) {
        const item = actor.items.get(change._id);
        if (!item || (isMaintenance(item) ? item.system.equipped : item.system.active)) throw new Error("Shield maintenance was not terminated.");
    }
}

/** Keep deletion and deactivation bidirectional without recursively invoking item hooks.
 * Only Magic/Psychic shield links cascade deletion; Ki/Other links merely end upkeep.
 * Unlinking is non-destructive, and activation is deliberately never propagated. */
export async function syncSupernaturalShieldMaintenance(item, changes = {}, deleted = false) {
    if (item.type !== "supernaturalShield" && !isMaintenance(item)) return;
    const actor = item.actor ?? item.parent;
    if (!actor?.items || !actor.isOwner) return;
    const system = foundry.utils.expandObject(changes).system ?? {};
    const options = {abfalterShieldSync: true};
    let updates = [], removals = [];
    if (item.type === "supernaturalShield") {
        const maintenance = actor.items.get(item.system.maintenanceId);
        if (!isMaintenance(maintenance)) return;
        if (deleted) {
            if (cascadeShieldDeletion(item)) {
                removals.push(maintenance.id);
                for (const other of linkedShields(actor, maintenance.id)) {
                    if (other.id === item.id) continue;
                    if (cascadeShieldDeletion(other)) removals.push(other.id);
                    else updates.push({_id: other.id, "system.active": false, "system.maintenanceId": ""});
                }
            } else updates = shieldMaintenanceEndUpdates(actor, item);
        } else if ((Object.hasOwn(system, "active") || Object.hasOwn(system, "lp")) && !item.system.active) {
            updates = shieldMaintenanceEndUpdates(actor, item);
        } else if (Object.hasOwn(system, "maintenanceId") && !maintenance.system.equipped && item.system.active) {
            updates = [{_id: item.id, "system.active": false}, ...shieldMaintenanceEndUpdates(actor, item)];
        } else if (Object.hasOwn(system, "maintenanceId") && !item.system.active) {
            updates = shieldMaintenanceEndUpdates(actor, item);
        }
    } else if (deleted || (Object.hasOwn(system, "equipped") && !item.system.equipped)) {
        for (const shield of linkedShields(actor, item.id)) {
            if (deleted && cascadeShieldDeletion(shield)) removals.push(shield.id);
            else if (deleted || shield.system.active) updates.push({_id: shield.id, "system.active": false, ...(deleted ? {"system.maintenanceId": ""} : {})});
        }
    }
    // Filter out items already removed by a multi-item deletion or another hook.
    updates = updates.filter(change => actor.items.get(change._id));
    if (updates.length) await actor.updateEmbeddedDocuments("Item", updates, options);
    removals = [...new Set(removals)].filter(id => actor.items.get(id));
    if (removals.length) await actor.deleteEmbeddedDocuments("Item", removals, options);
}

/** Create an upkeep item only after a successful, explicitly maintained matrix cast. */
export async function createPsychicShieldMaintenance(actor, matrix, {messageId = "", description = ""} = {}) {
    if (!actor?.isOwner || matrix?.type !== "psychicMatrix" || matrix.system.maint !== "Yes") {
        throw new Error("The selected psychic matrix cannot be maintained.");
    }
    if (messageId) {
        const existing = actor.items.find(item => item.type === "maintPower" && item.flags?.abfalter?.shieldSourceMessageId === messageId);
        if (existing) return existing;
    }
    const [maintenance] = await actor.createEmbeddedDocuments("Item", [{
        name: matrix.name, img: matrix.img, type: "maintPower",
        system: {linked: true, equipped: true, maintainedMatrixId: matrix.id,
            ppInvested: 0, value: 0, upcastAmount: 0, description},
        ...(messageId ? {flags: {abfalter: {shieldSourceMessageId: messageId}}} : {})
    }]);
    if (!maintenance) throw new Error("Psychic maintenance item was not created.");
    return maintenance;
}
