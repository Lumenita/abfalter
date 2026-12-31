export const spellGrades = ["basic", "intermediate", "advanced", "arcane"];

export function prepareMagicSettings(settings) {
    for (const key of magicSettingKeys) {
        const value = settings[key] + settings[`${key}Bonus`];
        settings[`${key}Final`] = key.endsWith("Mult") || key.endsWith("Multiple")
            ? Number(value.toFixed(2)) : Math.floor(value);
    }
}

export const magicSettingKeys = ["spellDmgInc", "spellDmgMultiple", "spellPenInc", "spellResCheckInc", "spellShieldInc", "spellShieldMult", "spellHealInc", "spellHealMult", "spellDmgIncBasic", "spellDmgIncIntermediate", "spellDmgIncAdvanced", "spellDmgIncArcane"];

export function deriveSpellGrade(grade, gradeKey, rollType, settings, metaMagic) {
    const rank = spellGrades.indexOf(gradeKey) + 1;
    const bought = key => metaMagic?.[key]?.bought === true;
    const count = (a, b) => Number(bought(a)) + Number(bought(b));
    const modifier = (key, fallback = 0) => settings?.[`${key}Final`] ??
        ((settings?.[key] ?? fallback) + (settings?.[`${key}Bonus`] ?? 0));
    const gradeBonus = modifier(`spellDmgInc${gradeKey[0].toUpperCase()}${gradeKey.slice(1)}`);
    const destruction = rollType === "attack" ? 10 * rank * count("incDestro", "incDestro2") : 0;
    const life = rollType === "healing" ? 20 * rank * count("lifeMagic", "lifeMagic2") : 0;
    const shieldMultiplier = rollType === "shield" ? 1 + count("empShield", "empShield2") : 1;
    const doubleDamage = rollType === "attack" && bought("doubleDmg") ? 2 : 1;
    return {
        dmgValueFinal: Math.max(0, Math.floor((grade.dmgValue + destruction + modifier("spellDmgInc") + gradeBonus) * doubleDamage * modifier("spellDmgMultiple", 1))),
        atPenFinal: grade.atPen + modifier("spellPenInc"),
        shieldValueFinal: Math.max(0, Math.floor((grade.shieldValue + modifier("spellShieldInc")) * shieldMultiplier * modifier("spellShieldMult", 1))),
        healValueFinal: Math.max(0, Math.floor((grade.healValue + life + modifier("spellHealInc")) * modifier("spellHealMult", 1))),
        resValueFinal: grade.resValue + modifier("spellResCheckInc")
    };
}

// The same migration is used for owned spells and compendium documents.
const optionKeys = new Set(["canDamageEnergy", "canClash", "ignoresAT", "automaticCritical", "impact", "trapping", "healingMode"]);
const valueKeys = new Set(["criticalBonus", "impactStrength", "trappingStrength", "trappingFortitude", "resistanceATMultiplier", "healingPercent"]);
const retiredFields = ["stepCount", "secondary", "tertiary", "projectionMode", "fixedProjection", "manualProjection", "projAdditional", "projAdditionalFinal", "projectionBonus", "projectionBonusFinal", "damageMode", "damageCharacteristic", "characteristicDamageMultiplier", "characteristicValue", "singleTargetCharacteristicBonus", "singleTargetDamageBonus", "persistentAttack", "shieldSubtype", "regenerationMode", "cannotBlock", "damageImmunities", "damageVulnerabilities", "reflectionMode", "reflectionTags", "reflectionThreshold", "cancellationDifficulty", "damageBarrier", "shieldThreshold", "resistanceMode", "resistanceFormula", "resistanceMultiplier", "effectDamageMode", "effectDamage", "failureDamageMultiplier", "effectDamageIgnoresAT", "defenderResistanceBonus", "additionalFailureThreshold", "additionalConsequenceFailureThreshold", "resistanceBonus", "sacrificeMultiplier"];
function pruneFields(data, keys) {
    if (!data) return;
    for (const key of Object.keys(data)) if (!keys.has(key)) delete data[key];
}
export function migrateSimplifiedSpell(source) {
    const o = source.mechanics ?? {};
    const grades = spellGrades.map(key => source[key]).filter(Boolean);
    const healingMode = o.healingMode ?? "fixed";
    const resistanceMode = o.resistanceMode ?? "fixed";
    if (source.rollType === "shield" && (o.shieldSubtype ?? "standard") !== "standard" && !grades.every(g => g.shieldValue > 0)) source.rollType = "basic";
    if (source.rollType === "healing" && !["fixed", "missingLPPercent"].includes(healingMode)) source.rollType = "basic";
    if (source.rollType === "effect" && resistanceMode !== "fixed" && !grades.every(g => g.resValue > 0)) source.rollType = "basic";
    // Older effects sometimes stored projection/AT options in the nested object.
    if (source.rollType === "effect") {
        for (const key of ["effectUseProj", "effectUseAT", "effectWhichAT"]) {
            if (source[key] == null && o[key] != null) source[key] = o[key];
        }
    }
    if (!["fixed", "missingLPPercent"].includes(healingMode)) delete o.healingMode;
    pruneFields(source.mechanics, optionKeys);
    for (const key of retiredFields) delete source[key];
    for (const grade of grades) {
        pruneFields(grade.mechanics, valueKeys);
        for (const key of retiredFields) delete grade[key];
    }
    return source;
}

export function spellHealingAmount(mode, grade, context = {}) {
    if (mode === "fixed") return grade.healValueFinal ?? grade.healValue;
    if (mode !== "missingLPPercent" || !Number.isFinite(context.missingLP)) return null;
    return Math.max(0, Math.floor(context.missingLP * grade.mechanics.healingPercent / 100));
}

const spellMechanicFields = {
    groups: {
        attack: {
            canDamageEnergy: ["Can damage energy", true], canClash: ["Can clash", true],
            ignoresAT: ["Ignores AT", false], automaticCritical: ["Automatic critical", false],
            impact: ["Impact", false], trapping: ["Trapping", false]
        },
        healing: {healingMode: ["Healing mode", "fixed", {fixed: "Fixed", missingLPPercent: "Missing LP percentage"}]}
    },
    nums: {
        attack: {criticalBonus: "Critical bonus", impactStrength: "Impact strength", trappingStrength: "Trapping strength", trappingFortitude: "Trapping fortitude"},
        effect: {resistanceATMultiplier: "Defender bonus per AT"},
        healing: {healingPercent: "Healing percentage"}
    }
};
function mechanicFieldVisible(key, o) {
    const rules = {
        atPen: !o.ignoresAT,
        criticalBonus: o.automaticCritical,
        impactStrength: o.impact,
        trappingStrength: o.trapping,
        trappingFortitude: o.trapping,
        resistanceATMultiplier: o.effectUseAT,
        healValue: o.healingMode === "fixed",
        healingPercent: o.healingMode === "missingLPPercent"
    };
    return !(key in rules) || Boolean(rules[key]);
}
export function spellMechanicEditor(system) {
    const type = system.rollType;
    const typeLabels = {basic: "Basic", attack: "Attack", effect: "Effect", shield: "Shield", healing: "Healing"};
    const enabled = ["attack", "effect", "shield", "healing"].includes(type);
    const o = {healingMode: "fixed", ...system.mechanics, effectUseAT: system.effectUseAT};
    const options = Object.entries(spellMechanicFields.groups[type] ?? {}).map(([key,[label,initial,choices]]) => ({
        path: `system.mechanics.${key}`, label, value: o[key] ?? initial, select: !!choices, choices
    }));
    const grades = spellGrades.map(key => {
        const grade = system[key];
        const prefix = `system.${key}`;
        const core = {attack: {dmgValue: "Damage", atPen: "AT penetration"}, effect: {resValue: "Resistance difficulty"}, shield: {shieldValue: "Shield LP"}, healing: {healValue: "Healing"}}[type] ?? {};
        const coreFields = Object.entries(core).filter(([k]) => mechanicFieldVisible(k,o)).map(([k,label]) => ({path: `${prefix}.${k}`, label, value: grade[k], final: grade[`${k}Final`]}));
        const flagType = type === "attack" ? "dmgType" : type === "effect" ? "resType" : null;
        const flags = Object.entries(flagType ? (grade[flagType] ?? {}) : {}).map(([k,value]) => ({path: `${prefix}.${flagType}.${k}`, label: `abfalter.${k}`, value}));
        const numbers = Object.entries(spellMechanicFields.nums[type] ?? {}).filter(([k]) => mechanicFieldVisible(k,o)).map(([k,label]) => ({path: `${prefix}.mechanics.${k}`, label, value: grade.mechanics?.[k]}));
        return {enabled, type, typeLabel: typeLabels[type], coreFields, flags, numbers, flagLabel: flagType === "dmgType" ? "abfalter.dmgType" : "abfalter.resType"};
    });
    return {options, grades};
}
