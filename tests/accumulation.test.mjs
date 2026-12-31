import test from "node:test";
import assert from "node:assert/strict";
import {kiCast} from "../module/helpers/actorFunctions.js";

globalThis.Combat = class {
    flags = {};
    async _onStartRound() {}
    getFlag(_, key) { return this.flags[key]; }
    async setFlag(_, key, value) { this.flags[key] = value; }
    async setInitiative(id, total) { this.combatants.get(id).initiative = total; }
    async update() {}
};
const {default: AbfCombat} = await import("../module/combat.js");
const attributes = ["agi", "dex", "con", "str", "pow", "wp"];

function setup() {
    const flags = {};
    const items = [{id: "move", type: "kiTechnique", system: {use: {agi: 2}}}];
    items.get = id => items.find(item => item.id === id);
    const system = {
        toggles: {automaticKi: true, accumulatingKi: true, automaticZeon: true, accumulatingZeon: true},
        settings: {}, kiAbility: {kiTechPush: {}},
        kiPool: Object.fromEntries(attributes.map(attr => [attr,
            {actual: 20, current: 6, accumulating: true, accumTot: 4, poolTot: 20}])),
        maccu: {actual: 10, finalFull: 35, finalHalf: 20}, zeon: {value: 100},
        initiative: {}, fumleRange: {}, rollRange: {}
    };
    const actor = {
        id: "actor", uuid: "Actor.actor", items, system, prototypeToken: {texture: {}, disposition: 1},
        async update(changes) {
            for (const [path, value] of Object.entries(changes)) {
                const keys = path.split("."), field = keys.pop();
                keys.reduce((o, k) => o[k], this)[field] = value;
            }
        },
        async updateEmbeddedDocuments(_, updates) {
            for (const {_id, ...changes} of updates) {
                for (const [path, value] of Object.entries(changes)) items.get(_id).system[path.slice(7)] = value;
            }
        }
    };
    const combatant = {actor, actorId: actor.id, getFlag: (_, key) => flags[key],
        setFlag: async (_, key, value) => { flags[key] = value; }};
    const combat = new AbfCombat();
    combat.combatants = [combatant];
    combat.combatants.get = () => combatant;
    combat.round = 1;
    const form = {elements: {kiAmount: {value: "full"}, zeonAmount: {value: "half"}}};
    const prompts = [];
    let dialog;
    globalThis.game = {combat, settings: {get: () => false}, user: {id: "gm", isGM: true}, i18n: {localize: k => k}};
    globalThis.CONST = {TOKEN_DISPOSITIONS: {FRIENDLY: 1}};
    globalThis.CONFIG = {sounds: {}};
    globalThis.Roll = class { async evaluate() { return {total: 50}; } };
    globalThis.ChatMessage = {getSpeaker() {}, applyMode() {}, create() {}};
    globalThis.foundry = {applications: {
        handlebars: {renderTemplate: (file, context) => {
            if (file.endsWith("initiative.hbs")) prompts.push(context);
            return "";
        }},
        api: {DialogV2: class {
            constructor(options) { this.options = options; }
            close() {}
            render() {
                dialog = this;
                this.options.buttons.find(b => b.action === (form.cancel ? "cancel" : "submit"))?.callback(null, {form});
            }
        }}
    }};
    async function activate(mode) {
        await kiCast(actor);
        const element = {querySelectorAll: () => [{dataset: {techniqueId: "move"}}], querySelector: () => ({value: mode})};
        return dialog.options.buttons[0].callback(null, null, {element});
    }
    return {system, items, combat, flags, form, prompts, activate};
}

test("initiative queries Ki and Zeon independently and grants each only once per round", async () => {
    const {combat, system, form, prompts} = setup();
    form.cancel = true;
    await combat.rollInitiative("a");
    assert.equal(system.maccu.actual, 10);
    assert.equal(system.kiPool.agi.current, 6);
    form.cancel = false;
    await combat.rollInitiative("a");
    assert.ok(prompts.at(-1).showZeonOptions && prompts.at(-1).showKiOptions);
    assert.equal(system.maccu.actual, 30);
    assert.equal(system.kiPool.agi.current, 10);
    await combat.rollInitiative("a");
    assert.ok(!prompts.at(-1).showZeonOptions && !prompts.at(-1).showKiOptions);
    assert.equal(system.maccu.actual, 30);
    combat.round++;
    form.elements.zeonAmount.value = "full";
    await combat.rollInitiative("a");
    assert.equal(system.maccu.actual, 65);
    assert.equal(system.zeon.value, 100);
});

test("Zeon skips manual and standby, uses fixed modes, and follows Ki on bulk rolls", async () => {
    const {combat, system, prompts} = setup();
    system.toggles.automaticZeon = false;
    await combat.rollInitiative("a");
    system.toggles.automaticZeon = true;
    system.toggles.accumulatingZeon = false;
    await combat.rollInitiative("a");
    assert.equal(system.maccu.actual, 10);
    system.toggles.accumulatingZeon = true;
    system.settings.alwaysFullZeonAccu = "alwaysFull";
    await combat.rollInitiative("a");
    assert.equal(system.maccu.actual, 45);
    combat.round++;
    system.settings.alwaysFullZeonAccu = "alwaysHalf";
    await combat.rollInitiative("a");
    assert.equal(system.maccu.actual, 65);
    assert.ok(prompts.every(p => !p.showZeonOptions));
    combat.round++;
    system.settings.alwaysFullZeonAccu = "query";
    await combat.rollInitiative("a", {abfalterBulkRoll: true});
    assert.equal(system.maccu.actual, 85);
    assert.equal(prompts.length, 4);
});

test("a combat technique clears all accumulated Ki immediately without a second reset next round", async () => {
    const {activate, combat, items, system, flags} = setup();
    await combat.rollInitiative("a");
    assert.equal(await activate("cast"), "confirm");
    assert.ok(items[0].system.active);
    assert.ok(attributes.every(k => system.kiPool[k].current === 0));
    assert.equal(system.kiPool.agi.actual, 18);
    assert.equal(system.kiPool.pow.actual, 20);
    await combat.rollInitiative("a");
    assert.equal(system.kiPool.agi.current, 0);
    flags.kiCastRound = 1;
    system.kiPool.agi.current = 1;
    combat.round++;
    await combat.resetRoundKi();
    assert.equal(items[0].system.active, false);
    assert.equal(system.kiPool.agi.current, 1);
    await combat.rollInitiative("a");
    assert.equal(system.kiPool.agi.current, 5);
});

test("holding only pays preparation, releasing a held technique clears accumulation and charges unified Ki", async () => {
    const {activate, system} = setup();
    system.toggles.unifiedPools = true;
    system.unifiedKi = {value: 10};
    await activate("hold");
    assert.equal(system.kiPool.agi.current, 4);
    assert.equal(system.kiPool.pow.current, 6);
    assert.equal(system.unifiedKi.value, 10);
    await activate("cast");
    assert.ok(attributes.every(k => system.kiPool[k].current === 0));
    assert.equal(system.unifiedKi.value, 8);
});

test("failed activation keeps accumulation and out-of-combat casts pay the usual cost", async () => {
    const {activate, system, items} = setup();
    globalThis.ui = {notifications: {warn() {}}};
    system.kiPool.agi.actual = 0;
    assert.equal(await activate("cast"), false);
    assert.equal(system.kiPool.agi.current, 6);
    assert.equal(system.kiPool.pow.current, 6);
    assert.ok(!items[0].system.active);
    system.kiPool.agi.actual = 20;
    globalThis.game.combat = null;
    assert.equal(await activate("cast"), "confirm");
    assert.equal(system.kiPool.agi.current, 4);
    assert.equal(system.kiPool.pow.current, 6);
});

test("automatic Zeon pays only turn upkeep on standby, including round one, once per linked actor", async () => {
    const {combat, system} = setup();
    system.toggles.accumulatingZeon = false;
    system.zeon.turnMaint = 15;
    system.zeon.dailyMaint = 50;
    combat.combatants.push({...combat.combatants[0]}, {actor: null});
    await combat._onStartRound({round: 1});
    assert.equal(system.zeon.value, 85);
    assert.equal(system.maccu.actual, 10);
    await combat.rollInitiative("a");
    await combat._onStartRound({round: 1});
    assert.equal(system.zeon.value, 85);
    assert.equal(system.zeon.dailyMaint, 50);

    system.toggles.accumulatingZeon = true;
    system.zeon.turnMaint = 5;
    combat.round++;
    await combat._onStartRound({round: 2});
    assert.equal(system.zeon.value, 80);
    await combat.rollInitiative("a");
    assert.equal(system.zeon.value, 80);
    assert.equal(system.maccu.actual, 30);
});

test("manual Zeon and daily-only maintenance are untouched and insufficient Zeon stops at zero", async () => {
    const {combat, system} = setup();
    system.toggles.automaticZeon = false;
    system.zeon.turnMaint = 15;
    system.zeon.dailyMaint = 40;
    await combat._onStartRound({round: 1});
    assert.equal(system.zeon.value, 100);
    system.toggles.automaticZeon = true;
    system.zeon.turnMaint = 0;
    await combat._onStartRound({round: 2});
    assert.equal(system.zeon.value, 100);
    system.zeon.turnMaint = 120;
    await combat._onStartRound({round: 3});
    assert.equal(system.zeon.value, 0);
    assert.equal(system.maccu.actual, 10);
});
