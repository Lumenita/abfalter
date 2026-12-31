import test from "node:test";
import assert from "node:assert/strict";
import { applicableImmunities, effectImmunityBonus } from "../module/utilities/immunities.js";

// The settings module declares a Foundry options form at import time.
globalThis.FormApplication = class {};
const { calculateResolvedDamage, adjustedDamage, refreshShieldResolution } =
    await import("../module/diceHelpers/combat-workflow.js");

const rule = (type, strength, value = 0) => ({type, strength, value, manualActive: true, condition: "always"});
const actor = (...immunities) => ({system: {info: {gnosis: 15}, immunities}, items: new Map()});

test("Gnosis limits are inclusive and linked entries follow their source", () => {
    const entry = rule("physical", "full");
    const target = actor(entry);
    const immune = gnosis => applicableImmunities(target, "THR", gnosis).full;
    for (const [condition, threshold, last] of [["fixed", 10, 10], ["higher", 5, 15], ["relative", 20, 35]]) {
        Object.assign(entry, {condition, threshold});
        assert.equal(immune(last), true);
        assert.equal(immune(last + 1), false);
        assert.equal(immune(undefined), false);
    }
    entry.condition = "always";
    entry.manualActive = false;
    assert.equal(immune(50), false);
    entry.sourceId = "link";
    for (const [type, period] of [["kiTechnique"], ["zeonMaint", "turn"], ["zeonMaint", "daily"], ["maintPower"]]) {
        const system = {type: period, active: true, equipped: true};
        target.items.set("link", {type, system});
        assert.equal(immune(50), true);
        system[type === "kiTechnique" ? "active" : "equipped"] = false;
        assert.equal(immune(50), false);
    }
    target.items.clear();
    assert.equal(immune(50), false);
});

test("a partially selected source cannot grant an unlinked immunity during autosave", () => {
    const entry = rule("energy", "full");
    const target = actor(entry);
    entry.pendingSource = "daily";
    assert.equal(applicableImmunities(target, "heat", 10).full, false);
    entry.pendingSource = "";
    assert.equal(applicableImmunities(target, "heat", 10).full, true);
});

test("physical and energy groups exclude unrelated damage and ENE", () => {
    const target = actor(rule("physical", "half"), rule("energy", "full"), rule("cut", "value", 50));
    for (const key of ["CUT", "imp", "THR"]) {
        assert.deepEqual(applicableImmunities(target, key, 10), {half: true, full: false, value: 0});
    }
    for (const key of ["heat", "COLD", "ELE"]) {
        assert.deepEqual(applicableImmunities(target, key, 10), {half: false, full: true, value: 0});
    }
    assert.equal(applicableImmunities(target, "ENE", 10).full, false);
});

test("strongest outcome wins without stacking base and final reductions", () => {
    const target = actor(rule("heat", "value", 3), rule("energy", "value", 6), rule("heat", "half"));
    const hit = baseDamage => calculateResolvedDamage({
        baseDamage, baseReduction: 10, damagePercent: 0.5, allMultiplier: 2,
        typeMultiplier: 1.5, finalReduction: 5, immunities: applicableImmunities(target, "HEAT", 10)
    });
    // (60 - 10 - 30) * 0.5 * 2 * 1.5 - 5 = 25. Half alone would leave 35.
    assert.equal(hit(60).actualDamage, 25);
    assert.equal(hit(60).immunity.baseReduction, 30);
    assert.equal(hit(20).actualDamage, 0);
    // (110 - 10) * 0.5 * 2 * 1.5 - 5 = 145. Round down only after halving.
    assert.equal(hit(110).signedDamage, -72);
    assert.equal(adjustedDamage({immunity: hit(110).immunity, totalDmg: -72}, 2), -145);
    target.system.immunities.push(rule("energy", "full"));
    assert.equal(hit(110).actualDamage, 0);
});

test("a shield takes its own damage and character immunity applies to overflow once", () => {
    const shield = {id: "s", type: "supernaturalShield", system: {sourceType: "magic", active: true, lp: {value: 30, max: 30}}};
    const defender = {shieldId: "s", defenseType: "magic", defenseTotal: 150, totalDmg: 0, overflowImmunities: {half: true}};
    for (let refresh = 0; refresh < 2; refresh++) {
        refreshShieldResolution(defender, {items: [shield]}, {dmg: 80, finalValue: 100}, {});
        assert.equal(defender.shieldResult.shieldDamage, 30);
        assert.equal(defender.totalDmg, -25);
    }
});

test("only opted-in elemental resistance checks get five per strongest numeric point", () => {
    const target = actor(rule("energy", "value", 3), rule("cold", "value", 7), rule("cold", "full"));
    target.system.immunities[1].condition = "higher";
    const bonus = (immunityType, gnosis, useImmunity = true) =>
        effectImmunityBonus(target, {immunityType, useImmunity}, gnosis);
    assert.equal(bonus("COLD", 15), 35);
    assert.equal(bonus("cold", 16), 15);
    assert.equal(bonus("ele", 15), 15);
    assert.equal(bonus("heat", 15, false), 0);
    assert.equal(bonus("imp", 15), 0);
});
