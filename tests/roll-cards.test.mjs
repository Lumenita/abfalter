import test from "node:test";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {rollSeries, shieldPercent} from "../module/diceHelpers/roll-display.js";
import {attackTotals, bindAttackModifiers} from "../module/diceHelpers/attack-modifiers.js";
import {calculateCoreExxetDmgPercentage, createCombatResolutionMessage, damageFormula, refreshShieldResolution, resolveApplyDamageToActors, updateResolveDamagePreview}
    from "../module/diceHelpers/combat-workflow.js";

test("attack bonuses follow changes in base values, without stacking or changing the next prompt", () => {
    const fields = {"#dmgMod": {}, "#atPenMod": {}, "#dmgFinalValue": {}, "#atPenFinalValue": {}};
    let refresh;
    const panel = {querySelector: name => fields[name], addEventListener: (_, fn) => { refresh = fn; }};
    const root = {querySelector: () => panel};
    const controls = bindAttackModifiers(root, {dmgMod: 15, atPenMod: 2});
    controls.setBase({dmg: 100, atPen: 4});
    assert.equal(fields["#dmgFinalValue"].textContent, "115");
    assert.equal(fields["#atPenFinalValue"].textContent, "6");
    fields["#dmgMod"].value = "-5";
    refresh();
    assert.equal(fields["#dmgFinalValue"].textContent, "95");
    controls.setBase(null);
    assert.equal(panel.hidden, true);
    const base = {dmg: 120, atPen: 1};
    controls.setBase(base);
    assert.equal(panel.hidden, false);
    assert.deepEqual(controls.totals(), {dmg: 115, atPen: 3, dmgMod: -5, atPenMod: 2});
    assert.deepEqual(base, {dmg: 120, atPen: 1});
    const next = bindAttackModifiers(root);
    next.setBase(base);
    assert.deepEqual(next.totals(), {dmg: 120, atPen: 1, dmgMod: 0, atPenMod: 0});
});

test("ignoring armor disables only the manual penetration bonus", () => {
    const base = {dmg: "70", atPen: "3", mechanics: {ignoresAT: true}};
    assert.deepEqual(attackTotals(base, {dmgMod: 5, atPenMod: 2}),
        {dmg: 75, atPen: 3, dmgMod: 5, atPenMod: 0});
});

test("the applied damage formula keeps the original hit and the selected multiplier", () => {
    globalThis.game = {i18n: {localize: key => key.split(".").at(-1)}};
    const attack = {finalValue: 200, dmg: 150, dmgMod: 15, atPen: 4, atPenMod: 1};
    const defender = {defenseTotal: 68, armorFinal: 5, effectiveArmor: 1, dmgPercentage: 100,
        damageTerms: {baseReduction: 5, reducedBaseDamage: 145, allMultiplier: 1.2,
            typeMultiplier: 1, multipliedDamage: 174, finalReduction: 3},
        totalDmg: -171};
    const preview = damageFormula(attack, defender, 0.5, -86);
    assert.match(preview, /135 \+ 15 = 150/);
    assert.match(preview, /3 \+ 1 = 4/);
    assert.match(preview, /-171 × 0.5.*= -86/);
    assert.equal(damageFormula(attack, {...defender, unscaledDamage: -171, appliedMultiplier: 0.5, totalDmg: -86}), preview);
});

test("the damage tooltip uses each defender's disposition and the actual zero after reductions", async () => {
    const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
    const settings = {};
    const actor = {system: {
        otherStats: {dmgRdcBaseFinal: 5},
        immunities: [{type: "heat", strength: "value", value: 18, manualActive: true, condition: "always"}]
    }};
    const token = disposition => ({actor, document: {disposition}});
    globalThis.CONST = {TOKEN_DISPOSITIONS: {FRIENDLY: 1, NEUTRAL: 0}};
    globalThis.canvas = {tokens: new Map([["friend", token(1)], ["enemy", token(-1)]])};
    globalThis.game = {
        users: [{isGM: true, active: true, id: "gm"}], messages: {find: () => null},
        settings: {get: (_, key) => key === "combatSettings" ? settings : false},
        i18n: {localize: key => key.split(".").reduce((obj, k) => obj?.[k], lang)}
    };
    let rows;
    globalThis.foundry = {applications: {handlebars: {renderTemplate(_, {resolveData}) {
        rows = resolveData.defenderValues;
        return "";
    }}}};
    globalThis.ChatMessage = {applyMode() {}, create() {}};
    const state = {finalValue: 68, armorFinal: 5};
    const attack = {id: "a", flags: {abfalter: {
        attackDetails: {dmg: 80, dmgType: "HEAT", atPen: 2, value: 200},
        workflow: {attackerTokenId: "enemy", selectedDefenderIds: ["friend", "enemy"],
            targetStates: {friend: state, enemy: state}}
    }}};
    await createCombatResolutionMessage(attack);
    assert.equal(rows.friend.hideDamageFormula, false);
    assert.equal(rows.enemy.hideDamageFormula, true);
    assert.equal(rows.friend.totalDmg, 0);
    assert.equal(rows.friend.damageTerms.absorption, 20);
    assert.match(rows.friend.playerDamageFormula, /80 \(Base Dmg\) − 5 \(Dmg Red\.\) − 90 \(Immunity\) = 0 \(Final Base Dmg\)/);
    assert.match(rows.friend.playerDamageFormula, /0 LP$/);
    assert.doesNotMatch(rows.friend.playerDamageFormula, /200|68|\b(max|min|floor|round)\(/);
    assert.match(rows.enemy.damageFormula, /200 \(Attack\) − 68 \(Defense\)/);
    settings.resShowDmgFormula = true;
    settings.resDmgFormula = false;
    await createCombatResolutionMessage(attack);
    assert.equal(rows.enemy.hideDamageFormula, false);
    assert.equal(rows.enemy.totalDmg, 0);
    assert.equal(rows.enemy.damageTerms.absorption, null);
    assert.equal(rows.enemy.playerDamageFormula, rows.friend.playerDamageFormula);
});

test("damage hover explains the percentage with the stored rule and effective AT", () => {
    const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
    globalThis.game = {i18n: {localize: key => key.split(".").reduce((obj, k) => obj?.[k], lang)}};
    const attack = {finalValue: 462, dmg: 100, atPen: 2};
    const defender = {defenseTotal: 265, armorFinal: 2, effectiveArmor: 0,
        dmgPercentage: calculateCoreExxetDmgPercentage(197, 0) * 100, totalDmg: -170,
        damageTerms: {absorption: 20, reducedBaseDamage: 100, multipliedDamage: 170, allMultiplier: 1, typeMultiplier: 1}};
    assert.deepEqual(damageFormula(attack, defender).split("\n").slice(0, 3), [
        "462 (Attack) − 265 (Defense) = 197",
        "197 − 20 (Absorption) − (0 AT × 10) = 177",
        "177 → 170% (round down to tens)"
    ]);
    defender.armorFinal = 5;
    defender.effectiveArmor = 3;
    defender.dmgPercentage = calculateCoreExxetDmgPercentage(197, 3) * 100;
    assert.match(damageFormula(attack, defender), /\(3 AT × 10\) = 147\n147 → 140%/);
    defender.damageTerms.absorption = null;
    defender.dmgPercentage = 160;
    assert.match(damageFormula(attack, defender), /197 \(3 AT, Table 38\) → 160%/);
    assert.doesNotMatch(damageFormula(attack, defender), /Absorption/);
});

test("the title and the current total survive repeated open rolls", () => {
    const attack = {label: "Standard Melee Attack", total: 165, explode: true};
    const rows = [{...attack, explode: false}, {label: "Open Roll #1", total: 219, color: "normalRoll"}];
    assert.equal(rollSeries([attack]).last.explode, true);
    assert.equal(rollSeries([attack]).color, "openRoll");
    assert.equal(rollSeries([rows[1]]).color, "normalRoll");
    const series = rollSeries(rows);
    assert.equal(series.first.label, attack.label);
    assert.equal(series.last.total, 219);
    assert.equal(series.steps[0].change, "+54");
    assert.equal(series.color, "openRoll");
    const multi = rollSeries([...rows, {total: 245}]);
    assert.equal(multi.color, "openRoll");
    assert.equal(multi.steps[1].previous, 219);
    assert.equal(multi.steps[1].change, "+26");
    assert.equal(rows[1].change, undefined);
});

test("fumble history uses the actual change, including severity", () => {
    const series = rollSeries([{total: 355}, {total: -207, showSeverity: true, fumbleS: 562}]);
    assert.equal(rollSeries([{total: 355, fumble: true}]).color, "fumbleRoll");
    assert.equal(rollSeries([{total: 355}, {total: -207, color: "fumbleRoll"}]).color, "fumbleRoll");
    assert.equal(series.color, "fumbleRoll");
    assert.equal(series.last.total, -207);
    assert.equal(series.steps[0].change, "-562");
    assert.equal(series.steps[0].fumbleS, 562);
});

test("shield meters use remaining LP and stay within the card", () => {
    assert.equal(shieldPercent({remainingLP: 370, maxLP: 750}), 37000 / 750);
    assert.equal(shieldPercent({remainingLP: 8, maxLP: 4}), 100);
    assert.equal(shieldPercent({remainingLP: 0, maxLP: 0}), 0);
    assert.equal(shieldPercent({maxLP: 750}), 0);
});

test("per-defender radio buttons preview and apply the same LP without scaling shield damage", async () => {
    const shield = {type: "supernaturalShield", id: "s", name: "Barrier",
        system: {sourceType: "other", active: true, lp: {value: 70, max: 100}}};
    const makeActor = () => ({
        system: {lp: {value: 200}},
        items: [],
        async update(changes) { this.system.lp.value = changes["system.lp.value"]; }
    });
    const a = makeActor(), b = makeActor();
    b.items.push(shield);
    b.items.get = id => b.items.find(item => item.id === id);
    b.updateEmbeddedDocuments = async (_, [changes]) => {
        shield.system.lp.value = changes["system.lp.value"];
        shield.system.active = changes["system.active"];
    };
    const attack = {finalValue: 100, dmg: 90, atPen: 0};
    const defender = {defenseTotal: 125, totalDmg: 0, defenseType: "combat", shieldId: "s"};
    refreshShieldResolution(defender, b, attack, {});
    const resolveData = {attackerValues: attack, shieldRules: {}, defenderIds: ["a", "b"],
        defenderValues: {a: {totalDmg: -24}, b: defender}};
    const message = {id: "m", flags: {abfalter: {resolveData}}, async update(changes) {
        this.flags.abfalter.resolveData = changes["flags.abfalter.resolveData"];
    }};
    globalThis.canvas = {tokens: new Map([["a", {actor: a}], ["b", {actor: b}]])};
    globalThis.game = {user: {isGM: true}, i18n: {localize: key => key}, messages: new Map([["m", message]])};
    globalThis.foundry = {utils: {deepClone: structuredClone}, applications: {handlebars: {renderTemplate: () => ""}}};
    const previews = [];
    const row = (id, value) => {
        const output = {classList: {toggle() {}}};
        const radio = {type: "radio", checked: true, value, closest: () => element};
        const element = {dataset: {defenderId: id}, querySelector: selector =>
            selector.includes('input[type="radio"]:checked') ? radio : selector.includes(".rcTip") ? null : output};
        updateResolveDamagePreview(message, null, {currentTarget: radio});
        previews.push(Number(output.textContent));
        return element;
    };
    const elements = [row("a", "0.5"), row("b", "1.5")];
    assert.deepEqual(previews, [-12, -30]);
    assert.equal(shield.system.lp.value, 70);
    await resolveApplyDamageToActors(message, {querySelectorAll: () => elements});
    assert.equal(message.flags.abfalter.resolveData.resolved, true);
    assert.deepEqual([a.system.lp.value, b.system.lp.value], [188, 170]);
    assert.equal(shield.system.lp.value, 0);
    assert.equal(shield.system.active, false);
});
