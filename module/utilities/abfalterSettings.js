export var abfalterSettingsKeys;
(function (abfalterSettingsKeys) {
    abfalterSettingsKeys["SupernaturalShield_ATPen"] = "SupernaturalShield_ATPen";
    abfalterSettingsKeys["SupernaturalShield_DamageOnFailure"] = "SupernaturalShield_DamageOnFailure";
    abfalterSettingsKeys["Spirit_Damage"] = "Spirit_Damage";
    abfalterSettingsKeys["Corrected_Fumble"] = "Corrected_Fumble";
    abfalterSettingsKeys["Use_Meters"] = "Use_Meters";
    abfalterSettingsKeys["Change_Theme"] = "Change_Theme";
    abfalterSettingsKeys["Hide_Macro_Bar"] = "Hide_Macro_Bar";
    abfalterSettingsKeys["Corrected_OpenRoll"] = "Corrected_OpenRoll";
    abfalterSettingsKeys["Corrected_InitiativeRoll"] = "Corrected_InitiativeRoll";
    abfalterSettingsKeys["MartialArts_UseBonuses"] = "MartialArts_UseBonuses";
    abfalterSettingsKeys["MartialArts_UseMastery"] = "MartialArts_UseMastery";
    abfalterSettingsKeys["Characteristic_Fumble"] = "Characteristic_Fumble";
})(abfalterSettingsKeys || (abfalterSettingsKeys = {}));

const additionalRolls = {
    secondary: {},
    initiative: {},
    potential: {},
    matrix: {Name: "matrixName", Description: "description", Result: "matrixResult"},
    effect: {Name: "action", Difficulty: "difficulty"}
};

const rollSections = Object.fromEntries(Object.entries(additionalRolls).map(([type, extras]) => [type, [
    "rollView." + type,
    Object.fromEntries(Object.entries({
        ...extras, Label: type === "secondary" ? "ability" : "label", Total: "total", Formula: "formula", Outcome: "outcome"
    }).map(([field, label]) => [type + field, "rollView." + label]))
]]));

// Registration, the settings menu and chat rendering share defaults for missing keys.
const combatDefaults = {
    showPicture: true, showName: true,
    characteristicLabel: true, characteristicTotal: true, characteristicFormula: false, characteristicOutcome: true,
    resistanceLabel: true, resistanceTotal: true, resistanceFormula: false, resistanceOutcome: true,
    resistanceEffect: true,
    ...Object.fromEntries(Object.values(rollSections).flatMap(([, fields]) =>
        Object.keys(fields).map(key => [key, !key.endsWith("Formula")]))),
    effectOutcome: false, effectTotal: false, effectDifficulty: false,
    spellName: true, spellDescription: true, spellResult: true,
    atkWepName: true, atkAtkName: true, atkFinValue: false, atkFormula: false,
    atkDmg: true, atkAtPen: false, atkNote: true, atkTarget: true, atkOutcome: false,
    defWepName: true, defAtkName: true, defFinValue: false, defFormula: false,
    defAT: false, defNote: true, defOutcome: false,
    resFinalAT: false, resDefDmgTaken: false, resDefDmgPer: false, resShowDmgFormula: false,
    resDefInfoMsg: true, resCcNum: false, effectDifference: false,
    resDmgFormula: true, resDefInfoLumi: false
};

export function getCombatSettings() {
    const saved = game.settings.get("abfalter", "combatSettings");
    // Preserve projection preferences in worlds that predate separate effect switches.
    return {
        ...combatDefaults,
        effectOutcome: saved.atkFinValue ?? false,
        effectTotal: saved.atkFinValue ?? false, effectFormula: saved.atkFormula ?? false,
        effectDifficulty: saved.atkDmg ?? false, effectLabel: saved.atkAtkName ?? true,
        ...saved
    };
}

export function rollVisibility(actor, type, tokenId) {
    const token = (tokenId && canvas.tokens?.get(tokenId)) ?? actor?.token ?? actor?.getActiveTokens?.()?.[0];
    const disposition = token?.document?.disposition ?? token?.disposition ?? actor?.prototypeToken?.disposition;
    if (disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY) return {};
    const settings = getCombatSettings();
    if (type === "trap" || type === "break") type = "atk";
    const header = {hidePicture: !settings.showPicture, hideName: !settings.showName};
    if (type === "atk" || type === "def") {
        return {
            ...header,
            hideAction: !settings[type + "WepName"], hideLabel: !settings[type + "AtkName"],
            hideTotal: !settings[type + "FinValue"], hideFormula: !settings[type + "Formula"],
            hideOutcome: !settings[type + "Outcome"], hideNote: !settings[type + "Note"],
            ...(type === "atk"
                ? {hideTarget: !settings.atkTarget, hideDamage: !settings.atkDmg, hidePen: !settings.atkAtPen}
                : {hideArmor: !settings.defAT, hideFinalArmor: !settings.resFinalAT})
        };
    }
    if (type === "spell") return {
        ...header, hideAction: !settings.spellName, hideDescription: !settings.spellDescription,
        hideResult: !settings.spellResult
    };
    const extras = {};
    for (const field of Object.keys(additionalRolls[type] ?? {})) {
        extras[field === "Name" ? "hideAction" : "hide" + field] = !settings[type + field];
    }
    if (type === "effect") extras.hideDifference = !settings.effectDifference;
    return {
        ...header, ...extras,
        hideLabel: !settings[`${type}Label`],
        hideTotal: !settings[`${type}Total`],
        hideFormula: !settings[`${type}Formula`],
        hideOutcome: !settings[`${type}Outcome`],
        hideEffect: type === "resistance" && !settings.resistanceEffect
    };
}

// Store the view with the header so chat continuations use the original roll's settings.
export function rollHeader(actor, type, tokenId) {
    return {
        view: rollVisibility(actor, type, tokenId),
        portrait: actor.prototypeToken.texture.src,
        name: actor.name,
        userName: game.user.isGM ? game.i18n.localize("abfalter.gm") : game.user.name
    };
}

export const abfalterSettings = () => {
    game.settings.register("abfalter", "migrationInProgress", {
        name: "Migration in Progress (internal)",
        scope: "world", 
        config: false, 
        type: Boolean, 
        default: false
    });
    game.settings.register('abfalter', "systemMigrationVersion", {
        name: "System Migration Version",
        scope: 'world',
        config: false,
        default: "",
        type: String
    });
    game.settings.register("abfalter", "combatSettings", {
        name: game.i18n.localize('abfalter.globalSettings.combatSettingsData'),
        scope: "world",
        config: false,
        type: Object,
        default: combatDefaults
    });
    game.settings.register("abfalter", "forceMigration", {
        name: game.i18n.localize('abfalter.globalSettings.forceMigration'),
        hint: game.i18n.localize('abfalter.globalSettings.forceMigrationDetails'),
        scope: "world",
        config: true,
        requiresReload: true,
        type: Boolean,
        default: false
    });
    game.settings.register('abfalter', "systemChangeLog", {
        name: game.i18n.localize('abfalter.globalSettings.changelogName'),
        hint: game.i18n.localize('abfalter.globalSettings.changelogDetails'),
        scope: 'world',
        config: true,
        default: false,
        type: Boolean
    });
    game.settings.register('abfalter', abfalterSettingsKeys.SupernaturalShield_ATPen, {
        name: game.i18n.localize('abfalter.globalSettings.shieldATPenName'),
        hint: game.i18n.localize('abfalter.globalSettings.shieldATPenDetails'),
        scope: 'world',
        config: false,
        type: Boolean,
        default: false
    });
    game.settings.register('abfalter', abfalterSettingsKeys.SupernaturalShield_DamageOnFailure, {
        name: game.i18n.localize('abfalter.globalSettings.shieldFailureName'),
        hint: game.i18n.localize('abfalter.globalSettings.shieldFailureDetails'),
        scope: 'world',
        config: false,
        type: Boolean,
        default: false
    });
    registerCombatMenus();
    game.settings.register('abfalter', abfalterSettingsKeys.Spirit_Damage, {
        name: game.i18n.localize('abfalter.globalSettings.spiritDmg'),
        hint: game.i18n.localize('abfalter.globalSettings.spiritDetail'),
        scope: 'world',
        config: true,
        requiresReload: true,
        default: false,
        type: Boolean
    });
    game.settings.register('abfalter', abfalterSettingsKeys.Change_Theme, {
        name: game.i18n.localize('abfalter.globalSettings.changeThemeName'),
        hint: game.i18n.localize('abfalter.globalSettings.changeThemeDetails'),
        scope: 'client',
        config: true,
        requiresReload: true,
        default: false,
        type: Boolean
    });
    game.settings.register('abfalter', abfalterSettingsKeys.Hide_Macro_Bar, {
        name: game.i18n.localize('abfalter.globalSettings.hideMacroBarName'),
        hint: game.i18n.localize('abfalter.globalSettings.hideMacroBarDetails'),
        scope: 'client',
        config: true,
        requiresReload: true,
        default: false,
        type: Boolean
    });
    game.settings.register('abfalter', abfalterSettingsKeys.Use_Meters, {
        name: game.i18n.localize('abfalter.globalSettings.meterName'),
        hint: game.i18n.localize('abfalter.globalSettings.meterDetail'),
        scope: 'world',
        config: true,
        requiresReload: true,
        default: false,
        type: Boolean,
        onChange: value => {
            updateGridUnits(value);
        }
    });
    game.settings.register('abfalter', abfalterSettingsKeys.Corrected_Fumble, {
        name: game.i18n.localize('abfalter.globalSettings.fumbleName'),
        hint: game.i18n.localize('abfalter.globalSettings.fumbleDetail'),
        scope: 'world',
        config: true,
        default: false,
        type: Boolean
    });
    game.settings.register('abfalter', abfalterSettingsKeys.Corrected_OpenRoll, {
        name: game.i18n.localize('abfalter.globalSettings.openRollName'),
        hint: game.i18n.localize('abfalter.globalSettings.openRollNameDetails'),
        scope: "world",
        config: true,
        default: false,
        type: Boolean
    });
    game.settings.register('abfalter', abfalterSettingsKeys.Corrected_InitiativeRoll, {
        name: game.i18n.localize('abfalter.globalSettings.openRollInitiative'),
        hint: game.i18n.localize('abfalter.globalSettings.openRollInitiativeDetails'),
        scope: "world",
        config: true,
        default: false,
        type: Boolean
    });
    game.settings.register('abfalter', abfalterSettingsKeys.Characteristic_Fumble, {
        name: game.i18n.localize('abfalter.globalSettings.charFumble'),
        hint: game.i18n.localize('abfalter.globalSettings.charFumbleDetails'),
        scope: "world",
        config: true,
        default: false,
        type: Boolean
    });
    game.settings.register('abfalter', abfalterSettingsKeys.MartialArts_UseBonuses, {
        name: game.i18n.localize('abfalter.globalSettings.maUseBonuses'),
        hint: game.i18n.localize('abfalter.globalSettings.maUseBonusesDetails'),
        scope: "world",
        config: true,
        requiresReload: true,
        default: true,
        type: Boolean
    });
    game.settings.register('abfalter', abfalterSettingsKeys.MartialArts_UseMastery, {
        name: game.i18n.localize('abfalter.globalSettings.maUseMastery'),
        hint: game.i18n.localize('abfalter.globalSettings.maUseMasteryDetails'),
        scope: "world",
        config: true,
        requiresReload: true,
        default: true,
        type: Boolean
    });
};
function updateGridUnits(value) {
    const units = value ? 'm' : 'ft';
    const scenes = game.scenes.contents;
    for (let scene of scenes) {
        scene.update({ gridUnits: units });
    }
}
// All three menus share a layout and write only the changed key. Keep the original
// world storage so damage calculations, macros and existing worlds continue to work.
function registerCombatMenus() {
    const shieldAT = abfalterSettingsKeys.SupernaturalShield_ATPen;
    const shieldFailure = abfalterSettingsKeys.SupernaturalShield_DamageOnFailure;
    const standalone = new Set([shieldAT, shieldFailure]);
    const localize = key => game.i18n.localize("abfalter." + key);
    const menus = {
        combatSettings: {
            icon: "fa-solid fa-sliders",
            sections: [
                ["rollView.header", {showPicture: "rollView.picture", showName: "rollView.name"}],
                ["rollView.characteristics", {
                    characteristicLabel: "rollView.characteristicName", characteristicTotal: "showFinValue",
                    characteristicFormula: "showFormula", characteristicOutcome: "rollView.characteristicOutcome"
                }],
                ["rollView.resistances", {
                    resistanceLabel: "rollView.resistanceName", resistanceTotal: "showFinValue",
                    resistanceFormula: "showFormula", resistanceOutcome: "rollView.resistanceOutcome",
                    resistanceEffect: "rollView.effectResisted"
                }],
                rollSections.secondary, rollSections.initiative, rollSections.potential, rollSections.matrix,
                ["rollView.spell", {
                    spellName: "rollView.spellName", spellDescription: "rollView.description", spellResult: "rollView.spellResult"
                }],
                ["atkSettings", {
                    atkWepName: "showWepName", atkAtkName: "showAtkName",
                    atkFinValue: "showFinValue", atkFormula: "showFormula", atkDmg: "showDmg",
                    atkAtPen: "showAtPen", atkNote: "showNote",
                    atkTarget: "rollView.target", atkOutcome: "rollView.outcome"
                }],
                ["defSettings", {
                    defWepName: "rollView.defenseName", defAtkName: "showAtkName",
                    defFinValue: "showFinValue", defFormula: "showFormula", defAT: "showAT", defNote: "showNote",
                    defOutcome: "rollView.outcome"
                }],
                ["resSetting", {
                    resDefDmgTaken: "resDefDmgTaken", resDefDmgPer: "resDefDmgPer", resFinalAT: "resFinalAT",
                    resShowDmgFormula: "resShowDmgFormula", resDefInfoMsg: "resDefInfoMsg", resCcNum: "resCcNum",
                    effectDifference: "rollView.difference"
                }],
                rollSections.effect
            ]
        },
        ruleSettings: {
            icon: "fa-solid fa-book",
            sections: [[null, {
                resDmgFormula: "globalSettings.absorption",
                [shieldAT]: "globalSettings.shieldATPenName"
            }]]
        },
        lumiSettings: {
            icon: "fa-solid fa-moon",
            sections: [[null, {
                resDefInfoLumi: "globalSettings.lumiHit",
                [shieldFailure]: "globalSettings.shieldFailureName"
            }]]
        }
    };
    const hints = {
        resDmgFormula: "resDmgFormula", resDefInfoLumi: "resDefInfoLumi",
        [shieldAT]: "globalSettings.shieldATPenDetails", [shieldFailure]: "globalSettings.shieldFailureDetails"
    };
    let writes = Promise.resolve();
    for (const [key, menu] of Object.entries(menus)) {
        const title = localize("globalSettings." + key);
        class SettingsWindow extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2) {
            static DEFAULT_OPTIONS = {
                id: "abfalter-" + key,
                classes: ["baseAbfalterV2", "abfalterSettingsWindow"],
                window: {title, icon: menu.icon},
                position: {width: 490, height: "auto"}
            };
            static PARTS = {
                settings: {template: "systems/abfalter/templates/dialogues/combatSettings.hbs", scrollable: [""]}
            };

            async _prepareContext(options) {
                const context = await super._prepareContext(options);
                const settings = getCombatSettings();
                context.visibility = key === "combatSettings";
                context.sections = menu.sections.map(([heading, fields], index) => ({
                    heading: heading && localize(heading),
                    open: index < 3,
                    fields: Object.entries(fields).map(([name, label]) => ({
                        name, label: localize(label), hint: hints[name] && localize(hints[name]),
                        checked: standalone.has(name) ? game.settings.get("abfalter", name) : settings[name]
                    }))
                }));
                return context;
            }

            async _onRender(context, options) {
                await super._onRender(context, options);
                this.element.querySelector(".abfSettingsList").addEventListener("change", event => {
                    const {name, checked} = event.target;
                    if (!menu.sections.some(([, fields]) => Object.hasOwn(fields, name))) return;
                    writes = writes.then(async () => {
                        if (standalone.has(name)) return game.settings.set("abfalter", name, checked);
                        // Snapshot inherited values before editing an old attack switch.
                        const current = getCombatSettings();
                        await game.settings.set("abfalter", "combatSettings", {...current, [name]: checked});
                    }).catch(error => {
                        ui.notifications.error(error.message);
                        if (this.rendered) this.render();
                    });
                });
            }
        }

        game.settings.registerMenu("abfalter", key + "Menu", {
            name: title, label: localize("globalSettings.configure"),
            hint: localize("globalSettings." + key + "Details"),
            icon: menu.icon, type: SettingsWindow, restricted: true
        });
    }
}
