const physical = new Set(["cut", "imp", "thr"]);
const elements = new Set(["heat", "cold", "ele"]);

export function immunitySourceKind(item) {
    if (item?.type === "zeonMaint" && ["daily", "turn"].includes(item.system.type)) return item.system.type;
    if (item?.type === "maintPower" || item?.type === "kiTechnique") return item.type;
    return null;
}

// Linked state is read from the owned item, never copied into the manual toggle.
export function immunityActive(actor, rule) {
    if (rule.pendingSource) return false;
    if (!rule.sourceId) return rule.manualActive;
    const item = actor.items.get(rule.sourceId);
    if (!immunitySourceKind(item)) return false;
    return item.type === "kiTechnique" ? item.system.active === true : item.system.equipped === true;
}

function gnosisAllows(rule, attacker, defender) {
    if (rule.condition === "always") return true;
    if (!Number.isFinite(attacker)) return false;
    if (rule.condition === "fixed") return attacker <= rule.threshold;
    if (!Number.isFinite(defender)) return false;
    if (rule.condition === "higher") return attacker <= defender;
    if (rule.condition === "relative") return attacker <= defender + Number(rule.threshold);
    return false;
}

// Keep only the candidates needed to compare outcomes, never the actor's linked items.
export function applicableImmunities(actor, type, attackerGnosis) {
    const key = String(type ?? "").toLowerCase();
    const group = physical.has(key) ? "physical" : elements.has(key) ? "energy" : null;
    const options = {full: false, half: false, value: 0};
    if (!group || !actor) return options;
    const defenderGnosis = actor.system.info?.gnosis;
    for (const rule of actor.system.immunities ?? []) {
        if (rule.type !== key && rule.type !== group) continue;
        if (!gnosisAllows(rule, attackerGnosis, defenderGnosis) || !immunityActive(actor, rule)) continue;
        if (rule.strength === "full") options.full = true;
        if (rule.strength === "half") options.half = true;
        if (group === "energy" && rule.strength === "value" && Number.isInteger(rule.value)) {
            options.value = Math.max(options.value, rule.value);
        }
    }
    return options;
}

export function effectImmunityBonus(actor, effect, attackerGnosis) {
    if (effect.useImmunity !== true) return 0;
    return 5 * applicableImmunities(actor, effect.immunityType, attackerGnosis).value;
}
