import test from "node:test";
import assert from "node:assert/strict";
import { getCombatSettings, rollVisibility } from "../module/utilities/abfalterSettings.js";

globalThis.CONST = {TOKEN_DISPOSITIONS: {FRIENDLY: 1}};
const friendly = {document: {disposition: 1}};
const hostile = {document: {disposition: -1}};
const actor = {getActiveTokens: () => [hostile]};
globalThis.canvas = {tokens: new Map([["friend", friendly], ["enemy", hostile]])};

function useSettings(settings) {
    globalThis.game = {settings: {get: () => settings}};
}

test("new worlds and missing fields use the requested visibility defaults", () => {
    useSettings({});
    for (const type of ["characteristic", "resistance", "secondary", "initiative", "potential", "matrix"]) {
        const view = rollVisibility(actor, type);
        assert.deepEqual(Object.keys(view).filter(key => view[key]), ["hideFormula"], type);
    }
    assert.ok(Object.values(rollVisibility(actor, "spell")).every(value => !value));
    const settings = getCombatSettings();
    const groups = [
        ["atk", ["atkFinValue", "atkFormula", "atkAtPen", "atkOutcome"]],
        ["def", ["defFinValue", "defFormula", "defAT", "defOutcome"]]
    ];
    for (const [prefix, hidden] of groups) {
        const keys = Object.keys(settings).filter(key => key.startsWith(prefix));
        assert.deepEqual(keys.filter(key => !settings[key]).sort(), hidden.sort());
    }
    assert.equal(settings.resDefInfoMsg, true);
    for (const field of ["resFinalAT", "resDefDmgTaken", "resDefDmgPer", "resShowDmgFormula", "resCcNum", "effectDifference"]) {
        assert.equal(settings[field], false);
    }
});

test("only shared header switches affect identities, including in older worlds", () => {
    for (const type of ["atk", "def", "trap", "break"]) {
        useSettings({atkTokName: false, defTokName: false, showName: true, showPicture: false});
        assert.equal(rollVisibility(actor, type).hideName, false);
        assert.equal(rollVisibility(actor, type).hidePicture, true);
        useSettings({atkTokName: true, defTokName: true, showName: false, showPicture: true});
        assert.equal(rollVisibility(actor, type).hideName, true);
        assert.equal(rollVisibility(actor, type).hidePicture, false);
    }
});

test("trap and break ignore retired settings and follow attack overrides", () => {
    useSettings({atkWepName: false, atkAtkName: false, atkFormula: true, atkFinValue: true,
        atkOutcome: true, trapFormula: false, breakName: true, trapTotal: false, breakOutcome: false});
    for (const type of ["trap", "break"]) {
        assert.deepEqual(rollVisibility(actor, type), rollVisibility(actor, "atk"));
        assert.deepEqual(rollVisibility(actor, type, "friend"), {});
    }
});

test("header settings are shared and each roll type controls its own fields", () => {
    useSettings({showPicture: false, showName: false, characteristicTotal: false, characteristicFormula: true,
        resistanceFormula: false, resistanceLabel: false, resistanceOutcome: false, resistanceEffect: false});
    assert.deepEqual(rollVisibility(actor, "characteristic"), {
        hidePicture: true, hideName: true, hideTotal: true, hideFormula: false,
        hideLabel: false, hideOutcome: false, hideEffect: false
    });
    assert.deepEqual(rollVisibility(actor, "resistance"), {
        hidePicture: true, hideName: true, hideTotal: false, hideFormula: true,
        hideLabel: true, hideOutcome: true, hideEffect: true
    });
});

test("friendly rolls stay visible and effect resistance uses the actual target token", () => {
    useSettings({showName: false, characteristicLabel: false, resistanceEffect: false});
    const linked = {...actor, token: friendly.document};
    assert.deepEqual(rollVisibility(linked, "characteristic"), {});
    assert.deepEqual(rollVisibility(actor, "resistance", "friend"), {});
    assert.equal(rollVisibility(linked, "resistance", "enemy").hideEffect, true);
    assert.deepEqual(rollVisibility({getActiveTokens: () => [], prototypeToken: friendly.document}, "resistance"), {});
});

test("each remaining roll has independent switches and honors the actual friendly token", () => {
    for (const type of ["secondary", "initiative", "potential", "matrix", "effect", "atk", "def"]) {
        const combat = type === "atk" || type === "def";
        const switches = ["Outcome", "Formula", combat ? "FinValue" : "Total", combat ? "AtkName" : "Label"];
        const settings = {showName: false, showPicture: false};
        for (const key of switches) settings[type + key] = false;
        useSettings(settings);
        const view = rollVisibility(actor, type);
        for (const field of ["Outcome", "Label", "Total", "Formula", "Name", "Picture"]) {
            assert.equal(view["hide" + field], true, type + field);
        }
        assert.deepEqual(rollVisibility(actor, type, "friend"), {});
        assert.equal(rollVisibility(actor, "characteristic").hideTotal, false);
        for (const key of switches) settings[type + key] = true;
        assert.equal(rollVisibility(actor, type).hideTotal, false);
        assert.equal(rollVisibility(actor, type).hideFormula, false);
    }
});

test("legacy projection preferences and explicit spell overrides are retained", () => {
    useSettings({atkAtkName: false, atkFinValue: false, atkDmg: false, atkNote: false});
    assert.equal(rollVisibility(actor, "spell").hideAction, false);
    assert.equal(rollVisibility(actor, "effect").hideDifficulty, true);
    assert.equal(rollVisibility(actor, "atk").hideOutcome, true);
    useSettings({atkFinValue: false, effectTotal: true, spellResult: false, atkOutcome: true});
    assert.equal(rollVisibility(actor, "effect").hideTotal, false);
    assert.equal(rollVisibility(actor, "spell").hideResult, true);
    assert.equal(rollVisibility(actor, "atk").hideOutcome, false);
    assert.equal(rollVisibility(actor, "atk").hideTotal, true);
});

test("type-specific fields can be hidden independently", () => {
    useSettings({matrixName: false, matrixDescription: true, matrixResult: false,
        defAT: false, defNote: false, atkTarget: false, effectDifference: false});
    assert.equal(rollVisibility(actor, "matrix").hideAction, true);
    assert.equal(rollVisibility(actor, "matrix").hideDescription, false);
    assert.equal(rollVisibility(actor, "matrix").hideResult, true);
    assert.equal(rollVisibility(actor, "def").hideArmor, true);
    assert.equal(rollVisibility(actor, "def").hideNote, true);
    assert.equal(rollVisibility(actor, "atk").hideTarget, true);
    assert.equal(rollVisibility(actor, "effect").hideDifference, true);
});
