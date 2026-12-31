import test from "node:test";
import assert from "node:assert/strict";

// Exercise the same confirmation and close callbacks as the Foundry dialog.
let dialog;
class DialogV2 {
    constructor(options) {
        this.options = options;
        this.element = {querySelector: () => null, querySelectorAll: () => []};
    }
    render() { dialog = this; }
    _onRender() {}
    _onClose() {}
}
globalThis.foundry = {
    utils: {deepClone: structuredClone},
    applications: {
        api: {DialogV2},
        handlebars: {renderTemplate: (path, data) => {
            if (!path.endsWith("/resolveEffectCard.hbs")) return "";
            return data.resolveData.defenderValues.w.resistanceOutcome;
        }}
    }
};
const {effectResolverResistance, acceptEffectResistance} = await import("../module/diceroller.js");
globalThis.CONST = {TOKEN_DISPOSITIONS: {FRIENDLY: 1}};
globalThis.CONFIG = {sounds: {dice: ""}};
globalThis.canvas = {tokens: new Map([["w", {document: {disposition: -1}}]])};

async function rollCheck({isGM, die, visible = true}) {
    const resolveData = {defenderValues: {w: {requiresResistance: true}, c: {requiresResistance: false}}};
    const source = {
        flags: {abfalter: {resolveData, basicInfo: {view: {}}}},
        async update(changes) {
            this.content = changes.content;
            this.flags.abfalter.resolveData = changes["flags.abfalter.resolveData"];
        }
    };
    globalThis.game = {
        user: {isGM}, messages: new Map([["effect", source]]),
        i18n: {localize: key => key, format: key => key},
        settings: {get: () => ({resistanceEffect: visible})}
    };
    globalThis.ChatMessage = {
        getSpeaker: ({actor}) => ({actor: actor.name}), applyMode() {},
        async create(data) {
            const check = {...data, id: "check", async update(changes) {
                this.flags.abfalter.resistanceResult.accepted = changes["flags.abfalter.resistanceResult.accepted"];
            }};
            game.messages.set(check.id, check);
            return check;
        }
    };
    globalThis.Roll = {create: (_, {bonus}) => ({
        evaluate: async () => ({dice: [{results: [{result: die}]}], total: bonus + die})
    })};
    const actor = {name: "Willow", prototypeToken: {texture: {}},
        system: {rollRange: {speaker: "public"}, resistances: {Psychic: {final: 60}}}};
    await effectResolverResistance({actor, resData: {
        resTypeList: ["psychic"], resValue: 180, sourceMessageId: "effect", tokenId: "w"
    }});
    await dialog._onRender();
    dialog.options.buttons.find(button => button.action === "roll").callback();
    await dialog._onClose();
    return {source, result: game.messages.get("check").flags.abfalter.resistanceResult};
}

test("GM resistance 94 vs 180 updates only Willow and marks the roll accepted", async () => {
    const {source, result} = await rollCheck({isGM: true, die: 34});
    const {w, c} = source.flags.abfalter.resolveData.defenderValues;
    assert.equal(result.accepted, true);
    assert.equal(w.resistanceAccepted, true);
    assert.equal(w.resistanceMessageId, "check");
    assert.equal(source.content, "failure");
    assert.equal(w.hideResistanceOutcome, false);
    assert.deepEqual(c, {requiresResistance: false});
});

test("player resistance waits for GM approval and preserves a hidden natural 100 success", async () => {
    const {source, result} = await rollCheck({isGM: false, die: 100, visible: false});
    assert.equal(result.accepted, false);
    assert.equal(source.content, undefined);
    game.user.isGM = true;
    await acceptEffectResistance({resistanceMessageId: "check"});
    assert.equal(result.accepted, true);
    assert.equal(source.content, "resisted");
    assert.equal(source.flags.abfalter.resolveData.defenderValues.w.hideResistanceOutcome, true);
});
