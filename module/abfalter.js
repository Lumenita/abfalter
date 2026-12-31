import { supernaturalShieldDamage, supernaturalShieldRules, createSupernaturalShield, syncSupernaturalShieldMaintenance } from "./utilities/supernatural-shield.js";
import { migrateSimplifiedSpell } from "./utilities/spell-system.js";
import { abfalter } from "./config.js";
import { preloadHandlebarsTemplates } from "./utilities/preloadTemplates.js";
import * as Chat from "./chat.js";
import { rollSeries, shieldPercent } from "./diceHelpers/roll-display.js";
import abfalterCombat from "./combat.js";
import abfalterCombatTracker from "./utilities/abfalterCombatTracker.js";
import abfalterItem from "./item/abfalterItem.js";
import abfalterItemSheet from "./item/abfalterItemSheet.mjs";
import abfalterActor from "./actor/abfalterActor.js";
import abfalterCharacterSheet from "./actor/abfalterCharacterSheet.mjs";
import { registerCustomMacros } from "./utilities/registerCustomMacros.js";
import { customMacroBar } from "./utilities/customMacroBar.js";
import { abfalterSettings } from "./utilities/abfalterSettings.js";
import { handleMigrations } from "./utilities/migration.js";
import { handleChangelog } from "./utilities/changelog.js";
import { abfalterSettingsKeys } from "./utilities/abfalterSettings.js";
import abfalterEffectConfig from "./helpers/abfalterEffectConfig.js";
import * as dice from "./diceroller.js";

Hooks.once("init", async () => {
    console.log("abfalter | Initializing Anima Beyond Fantasy Alter System");

    // Custom Sheets
    foundry.documents.collections.Actors.unregisterSheet("core", foundry.appv1.sheets.ActorSheet);
    foundry.documents.collections.Actors.registerSheet("abfalter", abfalterCharacterSheet, { types:["character"], makeDefault: true });
    foundry.documents.collections.Items.unregisterSheet("core", foundry.appv1.sheets.ItemSheet);
    foundry.documents.collections.Items.registerSheet("abfalter", abfalterItemSheet, { makeDefault: true });

    foundry.applications.apps.DocumentSheetConfig.unregisterSheet(ActiveEffect, "core", foundry.applications.sheets.ActiveEffectConfig);
    foundry.applications.apps.DocumentSheetConfig.registerSheet(ActiveEffect, "abfalter", abfalterEffectConfig, { makeDefault: true });

    // Register data models
    CONFIG.Actor.dataModels["character"] = actorDataModel;

    CONFIG.Item.dataModels = {
        //general
        supernaturalShield: supernaturalShieldDataModel,
        advantage: advantageDataModel,
        secondary: secondaryDataModel,
        //Background
        proficiency: proficiencyDataModel,
        elan: elanDataModel,
        backgroundInfo: backgroundInfoDataModel,
        //Creature
        monsterPower: monsterPowerDataModel,
        //Magic
        spellPath: spellPathDataModel,
        zeonMaint: zeonMaintDataModel,
        spell: spellDataModel,
        incarnation: incarnationDataModel,
        invocation: invocationDataModel,
        //Psychic
        discipline: disciplineDataModel,
        mentalPattern: mentalPatternDataModel,
        psychicMatrix: psychicMatrixDataModel,
        maintPower: maintPowerDataModel,
        //Ki
        kiAbility: kiAbilityDataModel,
        arsMagnus: arsMagnusDataModel,
        martialArt: martialArtDataModel,
        kiSealCreature: kiSealCreatureDataModel,
        kiTechnique: kiTechniqueDataModel,
        //Armory
        currency: currencyDataModel,
        armor: armorDataModel,
        weapon: weaponDataModel,
        ammo: ammoDataModel,
        inventory: inventoryDataModel,
        //Settings
        class: classDataModel,
    }

    //Exposing all roll functions to the game object
    game.abfalter = {
        characteristicDialogue: dice.characteristicDialogue,
        resistanceDialogue: dice.resistanceDialogue,
        secondaryDialogue: dice.secondaryDialogue,
        defensiveDialogue: dice.defensiveDialogue,
        matrixAttackDialogue: dice.matrixAttackDialogue,
        potentialDialogue: dice.potentialDialogue,
        castSpellDialogue: dice.castSpellDialogue,
        createHealingResolutionMessage: dice.createHealingResolutionMessage,
        supernaturalShieldDamage,
        supernaturalShieldRules,
        createSupernaturalShield,
        psychicProjectionDialogue: dice.psychicProjectionDialogue,
        offensiveDialogue: dice.offensiveDialogue,
        effectProjDialogue: dice.effectProjDialogue,
        openMeleeTrapDialogue: dice.openMeleeTrapDialogue,
        openMeleeBreakDialogue: dice.openMeleeBreakDialogue
    }

    CONFIG.time.roundTime = 6;

    // Custom Classes
    CONFIG.abfalter = abfalter;
    CONFIG.Actor.documentClass = abfalterActor;
    CONFIG.Item.documentClass = abfalterItem;
    CONFIG.Combat.documentClass = abfalterCombat;
    CONFIG.ui.combat = abfalterCombatTracker;
    CONFIG.ActiveEffect.legacyTransferral = false;
    abfalterSettings();
    
    return preloadHandlebarsTemplates();
});
Hooks.on("renderChatMessageHTML", (chatMessage, html) => {
    Chat.addChatListeners(chatMessage, html);
    Chat.hideResolveControls(chatMessage, html);

    const isCustomResolution = chatMessage.flags?.abfalter?.customChatHeaderCard;
    if (!isCustomResolution) return;

    const timeEl = html.querySelector(".abfResolutionTime");
    if (timeEl) {
        const updateTime = () => {
            timeEl.textContent = foundry.utils.timeSince(new Date(chatMessage.timestamp));
        };

        updateTime();

        const interval = setInterval(updateTime, 15000);

        const observer = new MutationObserver(() => {
            if (!document.body.contains(timeEl)) {
                clearInterval(interval);
                observer.disconnect();
            }
        });

        observer.observe(document.body, { childList: true, subtree: true });
    }

    const header = html.querySelector("header.message-header");
    if (header) header.remove();
});

//Custom Macro Bar
Hooks.once('ready', () => {
    registerCustomMacros();
    customMacroBar();
    if (game.settings.get('abfalter', abfalterSettingsKeys.Change_Theme) == true) {
        document.documentElement.setAttribute('data-theme', 'light');
        console.log("dark theme is gone");
    }
});

Hooks.once("ready", async function () {
    if (!game.user.isGM) return;

    await handleMigrations();

    const showChangelog = game.settings.get("abfalter", "systemChangeLog");
    if (showChangelog === false) {
        handleChangelog();
    }
})

Hooks.on("preCreateItem", async (item, options, userId) => {
    if (!item.parent || !(item.parent instanceof Actor)) return;

    const siblings = item.parent.items.filter(i => i.type === item.type);
    const maxSort = siblings.reduce((max, i) => Math.max(max, i.sort ?? 0), 0);

    await item.updateSource({ sort: maxSort + 10 });
});
//Change source name for Active Effects (Fixes Unknown Error)
Hooks.on("createItem", async item => {
    if (!item.parent || item.parent.documentName !== "Actor") return;
    if (!item.effects?.size) return;

    const updates = item.effects.map(effect => ({
        _id: effect.id,
        origin: item.uuid
    }));

    await item.updateEmbeddedDocuments("ActiveEffect", updates);
});

//Automatically activate/deactivate effects when item is equipped/unequipped
Hooks.on('updateItem', async (item, _updateData, _options, userId) => { 
    if (game.user.id !== userId) return;
    const isEquipped = foundry.utils.getProperty(_updateData, "system.equipped");
    const isActive = foundry.utils.getProperty(_updateData, "system.active");
    if (isEquipped === undefined && isActive === undefined) return;
    if (isEquipped || isActive) {
        activateItemEffects(item);
    } else {
        deactivateItemEffects(item);
    }
});

// Synchronize linked shields and maintenance on creation, deactivation and deletion.
Hooks.on("createItem", async (item, options, userId) => {
    if (game.user.id !== userId || options?.abfalterShieldSync || item.type !== "supernaturalShield") return;
    try { await syncSupernaturalShieldMaintenance(item, {system: {maintenanceId: item.system.maintenanceId}}); }
    catch (error) { console.error("Abfalter | Shield maintenance synchronization failed", error); }
});
Hooks.on("updateItem", async (item, changes, options, userId) => {
    if (game.user.id !== userId || options?.abfalterShieldSync) return;
    try { await syncSupernaturalShieldMaintenance(item, changes); }
    catch (error) { console.error("Abfalter | Shield maintenance synchronization failed", error); }
});
Hooks.on("deleteItem", async (item, options, userId) => {
    if (game.user.id !== userId || options?.abfalterShieldSync) return;
    try { await syncSupernaturalShieldMaintenance(item, {}, true); }
    catch (error) { console.error("Abfalter | Shield maintenance synchronization failed", error); }
});

async function activateItemEffects(item) {
    const actor = item.actor;
    const effects = item.effects.contents;
    for (let effect of effects) {
        if (!effect.disabled) continue; // Ignore already active effects
        await effect.update({ disabled: false });
    }
}
async function deactivateItemEffects(item) {
    const actor = item.actor;
    const effects = item.effects.contents;
    for (let effect of effects) {
        if (effect.disabled) continue; // Ignore already inactive effects
        await effect.update({ disabled: true });
    }
}



Handlebars.registerHelper('abfRollSeries', rollSeries);
Handlebars.registerHelper('abfShieldPercent', shieldPercent);
Handlebars.registerHelper('ifEquals', function (arg1, arg2, options) {
    return (arg1 == arg2) ? options.fn(this) : options.inverse(this);
});
Handlebars.registerHelper('ifNotEquals', function (arg1, arg2, options) {
    return (arg1 != arg2) ? options.fn(this) : options.inverse(this);
});
Handlebars.registerHelper('ifIn', function (val, list, options) {
    if (list.includes(val)) return options.fn(this);
    return options.inverse(this);
});
Handlebars.registerHelper('getDistanceType', function (arg1) {
    const metric = game.settings.get('abfalter', abfalterSettingsKeys.Use_Meters);

    switch (arg1) {
        case "small":
            return metric ? "m" : "ft";
        case "big":
            return metric ? "km" : "mi";
        default:
            return arg1;            
    }
});
Handlebars.registerHelper('array', function () {
  // Convert all arguments except the last one (Handlebars options object) into an array
  return Array.prototype.slice.call(arguments, 0, -1);
});
Handlebars.registerHelper('shortStat', function(type) {
  const map = {
    agility: game.i18n.localize('abfalter.agi'),
    consti: game.i18n.localize('abfalter.con'),
    dexterity: game.i18n.localize('abfalter.dex'),
    strength: game.i18n.localize('abfalter.str'),
    perception: game.i18n.localize('abfalter.per'),
    intelligence: game.i18n.localize('abfalter.int'),
    power: game.i18n.localize('abfalter.pow'),
    willPower: game.i18n.localize('abfalter.wp')
  };

  return map[type] || type; // fallback to original if not found
});
Handlebars.registerHelper('armoryPropSelector', function (weaponType, propKey) {
    const type = String(weaponType ?? "");
    const key = String(propKey ?? "");

    if (type === "shield") {
        return key === "magical";
    }

    if (type === "melee") {
        if (key === "ammunition" || key === "ammo" || key === "specialAmmo") return false;
    }

    if (type === "ranged") {
        if (key === "throwable" || key === "trapping") return false;
    }

    return true;
});


/**
 * Data Models from here on 
 */
function makeIntField(init = 0, max, min) {
    return new foundry.data.fields.NumberField({
        required: true,
        initial: init,
        min: min,
        max: max,
        integer: true
    })
}
function makeLongIntField(init = 0, max, min) {
    return new foundry.data.fields.NumberField({
        required: true,
        initial: init,
        min: min,
        max: max,
        integer: false
    })
}

function makeBoolField(init = false) {
    return new foundry.data.fields.BooleanField({
        initial: init
    })
}

function makeStringField(init = '', blank = true) {
    return new foundry.data.fields.StringField({
        initial: init,
        blank: blank
    })
}

function makeHtmlField(init = '') {
    return new foundry.data.fields.HTMLField({
        initial: init,
    })
}

class actorDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        const type = 'character';

        return {
            lp: valueMaxAbility(),
            immunities: new foundry.data.fields.ArrayField(new foundry.data.fields.SchemaField({
                manualActive: makeBoolField(true),
                sourceId: makeStringField(),
                pendingSource: makeStringField(),
                name: new foundry.data.fields.StringField({initial: "", trim: false}),
                type: makeStringField("physical"),
                condition: makeStringField("always"),
                threshold: makeIntField(5, 45, 5),
                strength: makeStringField("full"),
                value: makeIntField(0, undefined, 0)
            }), {initial: []}),
            shield: valueMaxAbility(),
            unifiedKi: valueMaxAbility(),
            psychicPoint: valueMaxAbility(),
            innatePowerKi: valueMaxAbility(),
            mentalHealth: valueMaxAbility(),
            info: new foundry.data.fields.SchemaField({
                race: makeStringField(),
                class: makeStringField(),
                gender: makeStringField(),
                height: makeStringField(),
                weight: makeStringField(),
                size: makeStringField(),
                age: makeStringField(),
                appearance: makeStringField(),
                notesOne: makeStringField(),
                notesTwo: makeStringField(),
                destiny: makeIntField(),
                gnosis: makeIntField(),
                bio: makeHtmlField()
            }),
            levelinfo: new foundry.data.fields.SchemaField({
                experience: makeIntField(),
                levelmod: makeIntField(),
                levelmodBonus: makeIntField(),
                presencemod: makeIntField(),
                presencemodBonus: makeIntField(),
                dpmod: makeIntField(),
                dpmodBonus: makeIntField(),
                primDpMod: makeIntField(),
                combatDpMod: makeIntField(),
                mysticDpMod: makeIntField(),
                mysticProjDpMod: makeIntField(),
                psychicDpMod: makeIntField(),
                psychicProjDpMod: makeIntField(),
                totalCP: makeIntField(),
                extraCP: makeIntField(),
                totalLvlMod: makeIntField(),
                classManagerState: makeStringField("classless"),
                levelUpAvailable: makeBoolField(false),
                classString: makeStringField(""),
                totalExp: makeIntField()
            }),
            aamField: new foundry.data.fields.SchemaField({
                base: makeIntField(),
                boon: makeIntField(),
                crit: makeIntField(),
                critBig: makeIntField(),
                bonus: makeIntField()
            }),
            autoCombat: new foundry.data.fields.SchemaField({
                prefDefenseType: makeStringField("combat"),
                prefWeapon: makeStringField(""),
                prefMatrix: makeStringField(""),
                precisionMatrix: makeBoolField()
            }),
            otherStats: new foundry.data.fields.SchemaField({
                itemPresence: makeIntField(),
                artPresence: makeIntField(),
                mentalThreshold: makeIntField(),
                shieldRatio: makeLongIntField(),
                shieldBonus: makeIntField(),
                damageBarrier: makeIntField(),
                damageBarrierBonus: makeIntField(),
                dmgRdc: makeIntField(),
                dmgRdcBonus: makeIntField(),
                dmgRdcBase: makeIntField(),
                dmgRdcBaseBonus: makeIntField(),
            }),
            combatDmgReceivedStats: new foundry.data.fields.SchemaField({
                allRecDmg: makeDamageMultiplierField(),
                cutRecDmg: makeDamageMultiplierField(),
                impRecDmg: makeDamageMultiplierField(),
                thrRecDmg: makeDamageMultiplierField(),
                heatRecDmg: makeDamageMultiplierField(),
                coldRecDmg: makeDamageMultiplierField(),
                eleRecDmg: makeDamageMultiplierField(),
                eneRecDmg: makeDamageMultiplierField()
            }),
            isMass: new foundry.data.fields.SchemaField({
                isMass: makeBoolField(),
                max: makeIntField(),
                value: makeIntField()
            }),
            rollRange: new foundry.data.fields.SchemaField({
                base: makeIntField(90),
                spec: makeIntField(),
                temp: makeIntField(),
                bonus: makeIntField(),
                doubles: makeBoolField(),
                limits: makeStringField("none"),
                speaker: makeStringField("default")
            }),
            fumleRange: new foundry.data.fields.SchemaField({
                base: makeIntField(3),
                spec: makeIntField(),
                temp: makeIntField(),
                bonus: makeIntField()
            }),
            itemToggle: new foundry.data.fields.SchemaField({
                advantages: makeBoolField(),
                disadvantages: makeBoolField(),
                discipline: makeBoolField(),
                mentalPattern: makeBoolField(),
                psychicMatrix: makeBoolField(),
                maintPowers: makeBoolField(),
                arsMagnus: makeBoolField(),
                martialArt: makeBoolField(),
                kiSealCreature: makeBoolField(),
                kiTechnique: makeBoolField(),
                proficiency: makeBoolField(),
                weapon: makeBoolField(),
                currency: makeBoolField(),
                inventory: makeBoolField(),
                armor: makeBoolField(),
                armorHelmet: makeBoolField(),
                spellPath: makeBoolField(),
                spell: makeBoolField(),
                invocation: makeBoolField(),
                incarnation: makeBoolField(),
                turnMaint: makeBoolField(),
                dailyMaint: makeBoolField(),
                elan: makeBoolField(),
                class: makeBoolField(),
                secondary: makeBoolField(),
                monsterPowers: makeBoolField(),
                ammo: makeBoolField(),
                race: makeBoolField(),
                culturalRoots: makeBoolField(),
                bloodBonds: makeBoolField(),
                kiAbility: makeBoolField()
            }),
            toggles: new foundry.data.fields.SchemaField({
                actorHeaderInfo1: makeBoolField(),
                greaterEnergyArmor: makeBoolField(),
                arcaneEnergyArmor: makeBoolField(),
                psychicStrengthening: makeBoolField(),
                unifiedPools: makeBoolField(),
                innatePower: makeBoolField(),
                dragonSeals: makeBoolField(),
                currencyHide: makeBoolField(),
                magicAtkModule: makeBoolField(),
                magicDefModule: makeBoolField(),
                magicDodgeModule: makeBoolField(),
                psychicDodgeStatus: makeBoolField(),
                backgroundTab: makeBoolField(),
                magicTab: makeBoolField(),
                psychicTab: makeBoolField(),
                kiTab: makeBoolField(),
                bioTab: makeBoolField(),
                shield: makeBoolField(),
                magicTheoryVis: makeBoolField(),
                innateMagicVis: makeBoolField(),
                summoningVis: makeBoolField(),
                invocationsVis: makeBoolField(),
                incarnationsVis: makeBoolField(),
                spellcastingVis: makeBoolField(),
                turnMaintVis: makeBoolField(),
                mentalPatternsvis: makeBoolField(),
                arsMagVis: makeBoolField(),
                maVis: makeBoolField(),
                unarmedVis: makeBoolField(),
                nemesisVis: makeBoolField(),
                kiSealsVis: makeBoolField(),
                kiTech: makeBoolField(),
                customSecondary: makeBoolField(),
                monsterPowerShortDesc: makeBoolField(),
                dmgRes: makeBoolField(),
                monsterChar: makeBoolField(),
                movementInfo: makeBoolField(),
                monsterNatWep: makeBoolField(),
                monsterdisadvVis: makeBoolField(),
                monsterdefVis: makeBoolField(),
                monsterdivineVis: makeBoolField(),
                monsterTab: makeBoolField(true),
                effectTab: makeBoolField(),
                psychicDodgeStatus: makeBoolField(),
                psychicModuleStatus: makeBoolField(),
                elanStatus: makeBoolField(),
                bloodBondsStatus: makeBoolField(),
                raceRootsStatus: makeBoolField(),
                mentalHealthStatus: makeBoolField(),
                weightStatus: makeBoolField(),
                presenceStatus: makeBoolField(),
                automaticKi: makeBoolField(),
                accumulatingKi: makeBoolField(),
                automaticZeon: makeBoolField(),
                accumulatingZeon: makeBoolField()
            }),
            settings: new foundry.data.fields.SchemaField({
                phrMult: makeLongIntField(1),
                drMult: makeLongIntField(1),
                psnrMult: makeLongIntField(1),
                mrMult: makeLongIntField(1),
                psyrMult: makeLongIntField(1),
                fatigueValue: makeIntField(15),
                fatiguePenMult: makeLongIntField(1),
                fatigueZeroMod: makeIntField(-120),
                fatigueOneMod: makeIntField(-80),
                fatigueTwoMod: makeIntField(-40),
                fatigueThreeMod: makeIntField(-20),
                fatigueFourMod: makeIntField(-10),
                negHealthMult: makeLongIntField(5),
                artiPresenceMult: makeLongIntField(10),
                artiPresenceMultMax: makeLongIntField(20),
                presenceWarningLower: makeBoolField(),
                presenceWarningUpper: makeBoolField(),
                autoLowZeonPen: makeBoolField(),
                lowZeonPenalty: makeIntField(-10),
                noZeonPenalty: makeIntField(-30),
                alwaysFullKiAccu: makeStringField("query"),
                alwaysFullZeonAccu: makeStringField("query"),
            }),
            magicSettings: new foundry.data.fields.SchemaField({
                spellDmgInc: makeIntField(0),
                spellDmgIncBonus: makeIntField(),
                spellDmgMultiple: makeLongIntField(1),
                spellDmgMultipleBonus: makeLongIntField(),
                spellPenInc: makeIntField(0),
                spellPenIncBonus: makeIntField(),
                spellResCheckInc: makeIntField(0),
                spellResCheckIncBonus: makeIntField(),
                spellShieldInc: makeIntField(0),
                spellShieldIncBonus: makeIntField(),
                spellShieldMult: makeLongIntField(1),
                spellShieldMultBonus: makeLongIntField(),
                spellHealInc: makeIntField(0),
                spellHealIncBonus: makeIntField(),
                spellHealMult: makeLongIntField(1),
                spellHealMultBonus: makeLongIntField(),
                spellDmgIncBasic: makeIntField(0),
                spellDmgIncBasicBonus: makeIntField(),
                spellDmgIncIntermediate: makeIntField(0),
                spellDmgIncIntermediateBonus: makeIntField(),
                spellDmgIncAdvanced: makeIntField(0),
                spellDmgIncAdvancedBonus: makeIntField(),
                spellDmgIncArcane: makeIntField(0),
                spellDmgIncArcaneBonus: makeIntField(),
            }),
            psySettings: new foundry.data.fields.SchemaField({
                projMaxPP: makeIntField(5),
                projMaxPPBonus: makeIntField(),
                projPPValue: makeIntField(10),
                projPPValueBonus: makeIntField(),
                potMaxPP: makeIntField(5),
                potMaxPPBonus: makeIntField(),
                potPPValue: makeIntField(20),
                potPPValueBonus: makeIntField(),
                maintMaxPP: makeIntField(5),
                maintMaxPPBonus: makeIntField(),
                maintPPValue: makeIntField(20),
                maintPPValueBonus: makeIntField(),
                maintIncValue: makeIntField(),
                maintIncValueBonus: makeIntField(),
                maintSlotInc: makeIntField(),
                maintSlotIncBonus: makeIntField(),
                upcastValue: makeIntField(),
                upcastValueBonus: makeIntField(),
                matrixDmgInc: makeIntField(),
                matrixDmgIncBonus: makeIntField(),
                matrixDmgMultiple: makeLongIntField(1),
                matrixDmgMultipleBonus: makeLongIntField(),
                matrixPenInc: makeIntField(),
                matrixPenIncBonus: makeIntField(),
                matrixResCheckInc: makeIntField(),
                matrixResCheckIncBonus: makeIntField(),
                matrixResProjInc: makeIntField(),
                matrixResProjIncBonus: makeIntField(),
                matrixShieldInc: makeIntField(),
                matrixShieldIncBonus: makeIntField(),
                matrixShieldMult: makeLongIntField(1),
                matrixShieldMultBonus: makeLongIntField(),
            }),
            stats: new foundry.data.fields.SchemaField({
                Agility: characteristics(),
                Constitution: characteristics(),
                Strength: characteristics(),
                Dexterity: characteristics(),
                Perception: characteristics(),
                Intelligence: characteristics(),
                Power: characteristics(),
                Willpower: characteristics()
            }),
            resistances: new foundry.data.fields.SchemaField({
                Physical: resistances(),
                Disease: resistances(),
                Poison: resistances(),
                Magic: resistances(),
                Psychic: resistances()
            }),
            movement: new foundry.data.fields.SchemaField({
                pen: makeIntField(),
                spec: makeIntField(),
                temp: makeIntField(),
                bonus: makeIntField()
            }),
            lifepoints: new foundry.data.fields.SchemaField({
                status: makeBoolField(),
                multiple: makeIntField(),
                spec: makeIntField(),
                temp: makeIntField(),
                actual: makeIntField(),
                bonus: makeIntField(),
                ratio: makeLongIntField(),
                threshold: makeIntField(),
                negRatio: makeLongIntField(),
                isNegative: makeBoolField()
            }),
            fatigue: new foundry.data.fields.SchemaField({
                status: makeBoolField(),
                spec: makeIntField(),
                temp: makeIntField(),
                actual: makeIntField(5),
                value: makeIntField(5),
                max: makeIntField(),
                bonus: makeIntField(),
                ratio: makeLongIntField()
            }),
            regeneration: new foundry.data.fields.SchemaField({
                spec: makeIntField(),
                temp: makeIntField(),
                value: makeIntField(),
                bonus: makeIntField()
            }),
            combatValues: new foundry.data.fields.SchemaField({
                attack: combatValues(),
                block: combatValues(),
                dodge: combatValues()
            }),
            initiative: new foundry.data.fields.SchemaField({
                status: makeBoolField(),
                spec: makeIntField(),
                other: makeIntField(),
                bonus: makeIntField()
            }),
            secondaryFields: new foundry.data.fields.SchemaField({
                category: new foundry.data.fields.SchemaField({
                    athletics: makeBoolField(),
                    social: makeBoolField(),
                    perceptive: makeBoolField(),
                    intellectual: makeBoolField(),
                    vigor: makeBoolField(),
                    subterfuge: makeBoolField(),
                    creative: makeBoolField()
                }),
                athletics: new foundry.data.fields.SchemaField({
                    acrobatics: secondaryAbilities('acrobatic', 'agi', 'physical', true),
                    athleticism: secondaryAbilities('athleticism', 'agi', 'physical', true),
                    climb: secondaryAbilities('climb', 'agi', 'physical', true),
                    jump: secondaryAbilities('jump', 'str', 'physical', true),
                    piloting: secondaryAbilities('piloting', 'dex', 'physical', true),
                    ride: secondaryAbilities('ride', 'agi', 'physical', true),
                    swim: secondaryAbilities('swim', 'agi', 'physical', true)
                }),
                social: new foundry.data.fields.SchemaField({
                    etiquette: secondaryAbilities('etiquette', 'int', 'mental', false),
                    intimidate: secondaryAbilities('intimidate', 'wp', 'mental', false),
                    leadership: secondaryAbilities('leadership', 'pow', 'mental', false),
                    persuasion: secondaryAbilities('persuasion', 'int', 'mental', false),
                    streetwise: secondaryAbilities('streetwise', 'int', 'mental', false),
                    style: secondaryAbilities('style', 'pow', 'mental', false),
                    trading: secondaryAbilities('trading', 'int', 'mental', false)
                }),
                perceptive: new foundry.data.fields.SchemaField({
                    kidetection: secondaryAbilities('kiDetection', 'per', 'mental', false),
                    notice: secondaryAbilities('notice', 'per', 'mental', false),
                    search: secondaryAbilities('search', 'per', 'mental', false),
                    track: secondaryAbilities('track', 'per', 'mental', false)
                }),
                intellectual: new foundry.data.fields.SchemaField({
                    animals: secondaryAbilities('animals', 'int', 'mental', false),
                    appraisal: secondaryAbilities('appraisal', 'int', 'mental', false),
                    architecture: secondaryAbilities('architecture', 'int', 'mental', false),
                    herballore: secondaryAbilities('herballore', 'int', 'mental', false),
                    history: secondaryAbilities('history', 'int', 'mental', false),
                    law: secondaryAbilities('law', 'int', 'mental', false),
                    magicappr: secondaryAbilities('magicAppr', 'pow', 'mental', false),
                    medicine: secondaryAbilities('medicine', 'int', 'mental', false),
                    memorize: secondaryAbilities('memorize', 'int', 'mental', false),
                    navigation: secondaryAbilities('navigation', 'int', 'mental', false),
                    occult: secondaryAbilities('occult', 'int', 'mental', false),
                    science: secondaryAbilities('science', 'int', 'mental', false),
                    tactics: secondaryAbilities('tactics', 'int', 'mental', false),
                    technomagic: secondaryAbilities('technomagic', 'int', 'mental', false)
                }),
                vigor: new foundry.data.fields.SchemaField({
                    composure: secondaryAbilities('composure', 'wp', 'mental', false),
                    featsofstr: secondaryAbilities('featsofstr', 'str', 'mental', true),
                    withstpain: secondaryAbilities('withstpain', 'wp', 'mental', false)
                }),
                subterfuge: new foundry.data.fields.SchemaField({
                    disguise: secondaryAbilities('disguise', 'dex', 'physical', false),
                    hide: secondaryAbilities('hide', 'per', 'mental', true),
                    kiconceal: secondaryAbilities('kiConceal', 'per', 'mental', false),
                    lockpicking: secondaryAbilities('lockpicking', 'dex', 'physical', false),
                    poisons: secondaryAbilities('poisons', 'int', 'mental', false),
                    stealth: secondaryAbilities('stealth', 'agi', 'physical', true),
                    theft: secondaryAbilities('theft', 'dex', 'physical', false),
                    traplore: secondaryAbilities('traplore', 'dex', 'physical', false)
                }),
                creative: new foundry.data.fields.SchemaField({
                    alchemy: secondaryAbilities('alchemy', 'int', 'mental', false),
                    animism: secondaryAbilities('animism', 'pow', 'mental', false),
                    art: secondaryAbilities('art', 'pow', 'mental', false),
                    cooking: secondaryAbilities('cooking', 'pow', 'mental', false),
                    dance: secondaryAbilities('dance', 'agi', 'physical', true),
                    forging: secondaryAbilities('forging', 'dex', 'physical', false),
                    jewelry: secondaryAbilities('jewelry', 'dex', 'physical', false),
                    toymaking: secondaryAbilities('toymaking', 'pow', 'mental', false),
                    music: secondaryAbilities('music', 'pow', 'mental', false),
                    runes: secondaryAbilities('runes', 'dex', 'physical', false),
                    ritualcalig: secondaryAbilities('ritualcalig', 'dex', 'physical', false),
                    slofhand: secondaryAbilities('slofhand', 'dex', 'physical', false),
                    tailoring: secondaryAbilities('tailoring', 'dex', 'physical', false)
                })
            }),
            monsterChar: new foundry.data.fields.SchemaField({
                agi: monsterCharacteristics("physical", game.i18n.localize('abfalter.agi')),
                con: monsterCharacteristics("physical", game.i18n.localize('abfalter.con')),
                str: monsterCharacteristics("physical", game.i18n.localize('abfalter.str')),
                dex: monsterCharacteristics("physical", game.i18n.localize('abfalter.dex')),
                per: monsterCharacteristics("mental", game.i18n.localize('abfalter.per')),
                int: monsterCharacteristics("mental", game.i18n.localize('abfalter.int')),
                pow: monsterCharacteristics("mental", game.i18n.localize('abfalter.pow')),
                wp: monsterCharacteristics("mental", game.i18n.localize('abfalter.wp'))
            }),
            monsterStats: new foundry.data.fields.SchemaField({
                hpDp: makeIntField()
            }),
            mproj: new foundry.data.fields.SchemaField({
                base: makeIntField(),
                spec: makeIntField(),
                spec2: makeIntField(),
                imbalance: makeIntField(),
                temp: makeIntField(),
                temp2: makeIntField(),
                bonus: makeIntField(),
                bonus2: makeIntField(),
                mtheory: makeStringField("Standard"),
                status: makeBoolField()
            }),
            maccu: new foundry.data.fields.SchemaField({
                base: makeIntField(),
                mult: makeIntField(),
                spec: makeIntField(),
                temp: makeIntField(),
                actual: makeIntField(),
                bonus: makeIntField(),
                status: makeBoolField()
            }),
            mregen: new foundry.data.fields.SchemaField({
                regenmult: makeIntField(),
                spec: makeIntField(),
                recoverymult: makeIntField(1),
                temp: makeIntField(),
                bonus: makeIntField(),
                status: makeBoolField()
            }),
            zeon: new foundry.data.fields.SchemaField({
                base: makeIntField(),
                spec: makeIntField(),
                temp: makeIntField(),
                actual: makeIntField(),
                value: makeIntField(),
                max: makeIntField(),
                minnate: makeIntField(),
                bonus: makeIntField(),
                status: makeBoolField()
            }),
            mlevel: new foundry.data.fields.SchemaField({
                base: makeIntField(),
                spec: makeIntField(),
                temp: makeIntField(),
                bonus: makeIntField(),
                status: makeBoolField()
            }),
            summoning: new foundry.data.fields.SchemaField({
                summon: summoningAbiities(),
                control: summoningAbiities(),
                bind: summoningAbiities(),
                banish: summoningAbiities()
            }),
            metaMagic: new foundry.data.fields.SchemaField({
                derived: new foundry.data.fields.SchemaField({
                }),
                info: makeStringField(),
                cost: makeIntField(),
                extraCost: makeIntField(),
                incDestro: metamagic(),
                incDestro2: metamagic(),
                empShield: metamagic(),
                empShield2: metamagic(),
                remProtection: metamagic(),
                remProtection2: metamagic(),
                remProtection3: metamagic(),
                defExper: metamagic(),
                defExper2: metamagic(),
                defExper3: metamagic(),
                mysticAcc: metamagic(),
                mysticAcc2: metamagic(),
                expArea: metamagic(),
                expArea2: metamagic(),
                offExper: metamagic(),
                offExper2: metamagic(),
                offExper3: metamagic(),
                doubleDmg: metamagic(),
                secDefense: metamagic(),
                lifeMagic: metamagic(),
                lifeMagic2: metamagic(),
                feelMagic: metamagic(),
                hiddenMagic: metamagic(),
                spiritLoop: metamagic(),
                spiritLoop2: metamagic(),
                controlSpace: metamagic(),
                eneControl: metamagic(),
                endureDamage: metamagic(),
                transferMagic: metamagic(),
                forceSpeed: metamagic(),
                forceSpeed2: metamagic(),
                forceSpeed3: metamagic(),
                doubleInnate: metamagic(),
                natMaint: metamagic(),
                combinedMagic: metamagic(),
                persisEffects: metamagic(),
                defMagicProj: metamagic(),
                defMagicProj2: metamagic(),
                defMagicProj3: metamagic(),
                defMagicProj4: metamagic(),
                defMagicProj5: metamagic(),
                defMagicProj6: metamagic(),
                defMagicProj7: metamagic(),
                exploitEne: metamagic(),
                exploitEne2: metamagic(),
                advZeonRegen: metamagic(),
                advZeonRegen2: metamagic(),
                advZeonRegen3: metamagic(),
                elevation: metamagic(),
                avatar: metamagic(),
                unlimitedZeon: metamagic(),
                mysticConcen: metamagic(),
                spellSpec30: metamagic(),
                spellSpec30x: metamagic(),
                spellSpec50: metamagic(),
                spellSpec60: metamagic(),
                spellSpec60x: metamagic(),
                spellSpec70: metamagic(),
                spellSpec80: metamagic(),
                pierceRes: metamagic(),
                pierceRes2: metamagic(),
                incRange: metamagic(),
                incRange2: metamagic(),
                bindSpells: metamagic(),
                maxSpells: metamagic(),
                doubleSpell: metamagic(),
                supInnateSpell: metamagic(),
                highMagic: metamagic()
            }),
            kiAbility: new foundry.data.fields.SchemaField({
                useOfKi: kiAbility(40),
                kiControl: kiAbility(30),
                kiDetection: kiAbility(20),
                kiErudition: kiAbility(10),
                kiCombatAura: kiAbility(10),
                kiPhysDom: kiAbility(10),
                kiPhysChange: kiAbility(30),
                kiSuperiorChange: kiAbility(20),
                kiMultBodies: kiAbility(30),
                kiGreaterMult: kiAbility(30),
                kiArcaneMult: kiAbility(40),
                kiMagnitude: kiAbility(30),
                kiArcaneMagn: kiAbility(30),
                kiAgeControl: kiAbility(20),
                kiTechImi: kiAbility(50),
                kiTechPush: kiAbility(20),
                weightElimination: kiAbility(10),
                kiLevitation: kiAbility(20),
                kiObjectMotion: kiAbility(10),
                kiMassMove: kiAbility(20),
                kiFlight: kiAbility(20),
                kiPresenceEx: kiAbility(10),
                kiEnergyArmor: kiAbility(10),
                kiGreaterArmor: kiAbility(10),
                kiArcaneArmor: kiAbility(10),
                kiAuraEx: kiAbility(10),
                kiEleFire: kiAbility(10),
                kiEleWater: kiAbility(10),
                kiEleAir: kiAbility(10),
                kiEleEarth: kiAbility(10),
                kiEleLight: kiAbility(10),
                kiEleDark: kiAbility(10),
                kiIncreaseDmg: kiAbility(10),
                kiIncreaseReach: kiAbility(10),
                kiIncreaseSpd: kiAbility(10),
                kiDestruction: kiAbility(20),
                kiAbsorbtion: kiAbility(30),
                kiPhysShield: kiAbility(10),
                kiTrans: kiAbility(10),
                kiHeal: kiAbility(10),
                kiSupHeal: kiAbility(10),
                kiStabil: kiAbility(10),
                kiLifeSac: kiAbility(10),
                kiUseOfEne: kiAbility(10),
                kiConceal: kiAbility(10),
                kiAuraConceal: kiAbility(10),
                kiFalseDeath: kiAbility(10),
                kiEleminationOfNec: kiAbility(10),
                kiEleImmHeat: kiAbility(20),
                kiEleImmCold: kiAbility(20),
                kiEleImmEle: kiAbility(20),
                kiPenRed: kiAbility(20),
                kiRecovery: kiAbility(20),
                kiRestoreOther: kiAbility(10),
                kiCharacAug: kiAbility(20),
                kiSupCharacAug: kiAbility(20),
                kiImpovTech: kiAbility(50),
                kiInhumanity: kiAbility(30),
                kiZen: kiAbility(50),
                useOfNemesis: kiAbility(70), //Nemesis abilities
                nemiArmor: kiAbility(20),
                nemiNoht: kiAbility(30),
                nemiKiCancel: kiAbility(30),
                nemiGreaterKiCancel: kiAbility(20),
                nemiMysticCancel: kiAbility(30),
                nemiGreaterMysticCancel: kiAbility(20),
                nemiMatrixCancel: kiAbility(30),
                nemiGreaterMatrixCancel: kiAbility(20),
                nemiBindCancel: kiAbility(30),
                nemiEmptyExt: kiAbility(30),
                nemiFormOfEmpty: kiAbility(30),
                nemiBodyEmpty: kiAbility(10),
                nemiNoNeeds: kiAbility(10),
                nemiMoveEmpty: kiAbility(20),
                nemiEssenceEmpty: kiAbility(20),
                nemiOneNothing: kiAbility(40),
                nemiAuraEmpty: kiAbility(30),
                nemiUndetectable: kiAbility(10),
                nemiInhumanity: kiAbility(20),
                useOfnemiZenKi: kiAbility(40)
            }),
            fistDamage: new foundry.data.fields.SchemaField({
                maToggle: makeBoolField(),
                masterBonusSelected: makeStringField("none"),
                base: makeIntField(10),
                mult: makeIntField(),
                mult2: makeIntField(),
                descNum: makeIntField(),
                desc: makeStringField(),
                multOption: makeStringField("str"),
                multOption2: makeStringField("none"),
                bonus: makeIntField(),
                dmgType: makeStringField("CUT"),
                atPen: makeIntField()
            }),
            kiPool: new foundry.data.fields.SchemaField({
                agi: kiPoolAbilities(),
                con: kiPoolAbilities(),
                dex: kiPoolAbilities(),
                str: kiPoolAbilities(),
                pow: kiPoolAbilities(),
                wp: kiPoolAbilities(),
                unified: makeIntField(),
                unifiedBonus: makeIntField(),
                customMaint: makeIntField(),
                genericKi: makeIntField(),
                showGenericKi: makeBoolField(),
                recoveryInterval: makeStringField("oneHour"),
                recoveryAmount: makeIntField(6),
                innate: new foundry.data.fields.SchemaField({
                    type: makeStringField("POW"),
                    tag: makeStringField("POW"),
                    spec: makeIntField(),
                    temp: makeIntField(),
                    actual: makeIntField(),
                    bonus: makeIntField(),
                    status: makeBoolField()
                })
            }),
            mk: new foundry.data.fields.SchemaField({
                base: makeIntField(),
                spec: makeIntField(),
                temp: makeIntField(),
                bonus: makeIntField(),
                status: makeBoolField()
            }),
            kiSeal: new foundry.data.fields.SchemaField({
                status: makeBoolField(),
                minor: new foundry.data.fields.SchemaField({
                    wood: kiSealAbilities(),
                    metal: kiSealAbilities(),
                    air: kiSealAbilities(),
                    water: kiSealAbilities(),
                    fire: kiSealAbilities()
                }),
                major: new foundry.data.fields.SchemaField({
                    wood: kiSealAbilities(),
                    metal: kiSealAbilities(),
                    air: kiSealAbilities(),
                    water: kiSealAbilities(),
                    fire: kiSealAbilities()
                })
            }),
            limits: new foundry.data.fields.SchemaField({
                limitOne: makeStringField(),
                limitTwo: makeStringField()
            }),
            arsMagnus: new foundry.data.fields.SchemaField({
                dragonSeal: makeIntField(),
                dragonDoor: makeIntField(),
                dragonPerToggle: makeBoolField()
            }),
            armor: new foundry.data.fields.SchemaField({
                tag: makeStringField("body"),
                wearArmor: new foundry.data.fields.SchemaField({
                    base: makeIntField(),
                    spec: makeIntField(),
                    temp: makeIntField(),
                    bonus: makeIntField()
                }),
                body: new foundry.data.fields.SchemaField({
                }),
                helmet: new foundry.data.fields.SchemaField({
                })
            }),
            currency: new foundry.data.fields.SchemaField({
                copper: makeIntField(),
                silver: makeIntField(),
                gold: makeIntField()
            }),
            ppoint: new foundry.data.fields.SchemaField({
                base: makeIntField(),
                spec: makeIntField(),
                extra: makeIntField(),
                freepp: makeIntField(),
                desc: makeStringField(),
                bonus: makeIntField(),
                status: makeBoolField()
            }),
            ppotential: new foundry.data.fields.SchemaField({
                base: makeIntField(),
                spent: makeIntField(),
                spec: makeIntField(),
                temp: makeIntField(),
                bonus: makeIntField(),
                status: makeBoolField()
            }),
            pproj: new foundry.data.fields.SchemaField({
                base: makeIntField(),
                spec: makeIntField(),
                temp: makeIntField(),
                bonusBase: makeIntField(),
                bonus: makeIntField(),
                bonus2: makeIntField(),
                extraOff: makeIntField(),
                extraDef: makeIntField(),
                status: makeBoolField()
            }),
            other: new foundry.data.fields.SchemaField({
                innateSlots: makeIntField(),
                status: makeBoolField(),
                weightType: makeStringField("lb"),
                naturalCarryLoad: makeStringField(),
                maxCarryLoad: makeStringField(),
                weaponWeight: makeLongIntField(),
                armorWeight: makeLongIntField(),
                consumbablesWeight: makeLongIntField(),
                lootWeight: makeLongIntField(),
                totalWeight: makeLongIntField(),
                totalPresence: makeIntField(),
                accuZeonBar: new foundry.data.fields.SchemaField({
                    value: makeIntField(),
                    max: makeIntField()
                })
            })
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }

    get type() {
        return 'character'
    }
}

class ammoDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            expand: makeBoolField(),
            presence: makeIntField(),
            damage: makeIntField(),
            dmgType: makeStringField("THR"),
            break: makeIntField(),
            atPen: makeIntField(),
            quantity: makeIntField(),
            price: makeLongIntField(),
            priceType: makeStringField("sCoin"),
            priceTotal: makeLongIntField(),
            weight: makeLongIntField(),
            weightType: makeStringField("lb"),
            weightTotal: makeLongIntField(),
            rarity: makeStringField(),
            type: makeStringField("consumable"),
            descTag: makeStringField(),
            properties: new foundry.data.fields.SchemaField({
                magical: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("magical"),
                }),
                endless: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("endless"),
                })
            })
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class weaponDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            equipped: makeBoolField(),
            expand: makeBoolField(),
            quantity: makeIntField(),
            rarity: makeStringField(),
            price: makeLongIntField(),
            priceType: makeStringField("sCoin"),
            priceTotal: makeLongIntField(),
            weight: makeLongIntField(),
            weightType: makeStringField("lb"),
            weightTotal: makeLongIntField(),
            descTag: makeStringField(),
            properties: new foundry.data.fields.SchemaField({
                magical: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("magical"),
                }),
                precision: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("precision"),
                }),
                vorpal: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("vorpal"),
                }),
                versatile: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("versatile"),
                }),
                twoHanded: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("twoHanded"),
                }),
                throwable: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("throwable"),
                }),
                trapping: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("trapping"),
                }),
                ammunition: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("ammunition"),
                }),
            }),
            info: new foundry.data.fields.SchemaField({
                type: makeStringField("hybrid"),
                weaponClass: makeStringField(),
                complex: makeBoolField(),
                openRollMod: makeIntField(),
                fumbleRollMod: makeIntField(),
                reqType: makeStringField("str"),
                reqWarning: makeBoolField(),
                reqMod: makeIntField(),
                reqMod2h: makeIntField(),
                vorpalLocation: makeStringField("anywhere"),
                vorpalMod: makeIntField(),
                hasSpecialConditions: makeBoolField(),
                hasAmmunition: makeBoolField(),
                lastWepUsed: makeIntField(),
                lastDefUsed: makeIntField(),
                lastWepProfileId: makeStringField(),
                lastDefProfileId: makeStringField(),
                proficiency: makeStringField("proficient"), //this
                showButtonsOnActor: makeBoolField(),
                //toMigrate
                twoHandedBonus: makeBoolField(), //2Handed
                precision: makeBoolField(), //properties.precision.bool
                vorpal: makeBoolField(), //properties.vorpal.bool
            }),
            quality: makeIntField(),
            presence: makeIntField(),
            fortitude: makeIntField(),
            speed: makeIntField(),
            pushSpeed: new foundry.data.fields.SchemaField({
                isNegative: makeBoolField(),
                negMagnitude: makeIntField(),
                applied: makeBoolField(),
                max: makeIntField(),
                value: makeIntField()
            }),
            distance: new foundry.data.fields.SchemaField({
                range: makeIntField(),
                rangeUnitType: makeStringField("ftLong"),
                reach: makeIntField(),
                reachUnitType: makeStringField("ftLong"),
                usesRange: makeBoolField(false)
            }),
            attack: makeIntField(),
            criticalBoost: makeIntField(),
            block: makeIntField(),
            dodge: makeIntField(),
            atPen: makeIntField(),
            breakage: makeIntField(),
            baseDmg: makeIntField(),
            rangedAtPen: makeIntField(),
            rangedBreakage: makeIntField(),
            rangedBaseDmg: makeIntField(),
            primDmgT: makeStringField("CUT"),
            secDmgT: makeStringField("NONE"),
            derived: new foundry.data.fields.SchemaField({
                baseAtk: makeIntField(),
                baseBlk: makeIntField(),
                baseDod: makeIntField(),
                finalFortitude: makeIntField(),
                finalPresence: makeIntField(),
                finalWeaponSpeed: makeIntField(),
                meleeAtPen: makeIntField(),
                meleeBreak: makeIntField(),
                meleeDmg: makeIntField(),
                rangedAtPen: makeIntField(),
                rangedBreak: makeIntField(),
                rangedDmg: makeIntField()
            }),
            melee: new foundry.data.fields.SchemaField({
                trappingType: makeBoolField(),
                trappingValue: makeIntField(),
                trappingTypeF: makeStringField("str"),
                trappingTypeS: makeStringField("agi"),
                throwableRof: makeIntField(),
                throwableFired: makeBoolField(),
                rofThrownPerTurn: makeIntField(),
                thrownRofDisplay: makeStringField(""),
                thrownRofCalculationTitle: makeStringField(""),
                throwConsumption: makeIntField(1),
                returning: makeBoolField(),
                dmgMod: makeStringField("str"),
                showVersatileDmgMod: makeBoolField(),
                twoHandedBonusDmg: makeBoolField(),
                //toMigrate 
                baseDmg: makeIntField(), //derived
                finalATPen: makeIntField(),//derived
                finalBreakage: makeIntField(),//derived
                trapping: makeBoolField(), // to properties.trapping.bool
                throwable: makeBoolField(), // to properties.throwable.bool
                throwRange: makeIntField(), // to distance.range
                throwDistanceType: makeStringField("small"), // to distance.rangeUnitType
                throwQuantity: makeIntField(), // old Quantity
                twoHanded: makeBoolField(), // to properties.twoHanded.bool
            }),
            ranged: new foundry.data.fields.SchemaField({
                // Ammo handling: "direct" (draw when attacking), "loaded" (transfer
                // to internal storage), or "none" (intrinsic ranged attack).
                ammoHandling: makeStringField("direct"),
                ammoModelVersion: makeIntField(),
                loadedAmmo: new foundry.data.fields.SchemaField({
                    itemId: makeStringField(),
                    name: makeStringField(),
                    quantity: makeIntField(),
                    damage: makeIntField(),
                    dmgType: makeStringField("THR"),
                    atPen: makeIntField(),
                    break: makeIntField(),
                    itemData: new foundry.data.fields.ObjectField({initial: () => ({})})
                }),
                reloadTime: makeIntField(),
                bestReloadValue: makeIntField(),
                reloadTag: makeStringField("none"),
                reloadSteps: makeIntField(),
                reloadTimeEffective: makeIntField(),
                shotsPerTurn: makeIntField(),
                turnsBetweenShots: makeIntField(),
                reloadSpeedPenalty: makeIntField(),
                reloadDisplay: makeStringField(""),
                reloadCalculationTitle: makeStringField(""),
                useReadyToFire: makeBoolField(),
                isLoaded: makeBoolField(),
                hasMagazine: makeBoolField(false),
                magSize: makeIntField(),
                magSizeMax: makeIntField(1),
                hasClip: makeBoolField(false),
                clipRof: makeIntField(),
                rofShotsPerTurn: makeIntField(),
                clipRofDisplay: makeStringField(""),
                clipRofCalculationTitle: makeStringField(""),
                infiniteAmmo: makeBoolField(),
                ammoConsumption: makeIntField(1),
                selectedAmmo: makeStringField("none"),
                fired: makeBoolField(true),
                showStrFields: makeBoolField(),
                strField: makeIntField(),
                strOverride: makeBoolField(),
                strOverrideValue: makeIntField(),
                //toMigrate 
                readyToFire: makeBoolField(),//useReadyToFire
                ammoDmgMod: makeIntField(), //derived
                ammoBreakMod: makeIntField(),//derived
                ammoAtPenMod: makeIntField(),//derived
                range: makeIntField(), //to range
                rangeType: makeStringField("small"), //to rangeUnitType
                reloadTimeFinal: makeIntField(), //no migrate all derived
            }),
            shield: new foundry.data.fields.SchemaField({
                type: makeStringField("shieldBuckler")
            }),
            profilesVersion: makeIntField(),
            attacks: new foundry.data.fields.TypedObjectField(
                new foundry.data.fields.SchemaField({
                    profileType: makeStringField("offensive"),
                    sort: makeIntField(),
                    damageMultiplier: new foundry.data.fields.NumberField({initial: 1, min: 0}),
                    // Positive capabilities; customization is independent of enablement.
                    customizeThrowable: makeBoolField(),
                    customizeVorpal: makeBoolField(),
                    customizeTrapping: makeBoolField(),
                    ammoIndependent: makeBoolField(),
                    ammoNoConsume: makeBoolField(),
                    ammoCustomConsumption: makeBoolField(),
                    ammoConsumption: makeIntField(1),
                    wepType: makeStringField("melee"),
                    atkType: makeStringField("melee"),
                    expand: makeBoolField(true),
                    properties: new foundry.data.fields.SchemaField({
                        attack: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("attack"),
                        }),
                        block: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("block"),
                        }),
                        dodge: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("dodge"),
                        }),
                        damage: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("damage"),
                        }),
                        // Property checkboxes control whether the profile input
                        // replaces its weapon baseline instead of adding to it.
                        atPen: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("atPen"),
                        }),
                        breakage: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("breakage"),
                        }),
                        damageType: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("damageType"),
                        }),
                        predetermined: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("predetermined"),
                        }),
                        precision: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("precision"),
                        }),
                        vorpal: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("vorpal"),
                        }),
                        throwable: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("throwable"),
                        }),
                        trapping: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("trapping"),
                        }),
                        ammunition: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("ammunition"),
                        }),
                        note: new foundry.data.fields.SchemaField({
                            parent: makeBoolField(),
                            bool: makeBoolField(),
                            label: makeStringField("note"),
                        })
                    }),
                    name: makeStringField(),
                    attack: makeIntField(),
                    finalAttack: makeIntField(),
                    block: makeIntField(),
                    finalBlock: makeIntField(),
                    dodge: makeIntField(),
                    finalDodge: makeIntField(),
                    atPen: makeIntField(),
                    finalAtPen: makeIntField(),
                    breakage: makeIntField(),
                    finalBreakage: makeIntField(),
                    damage: makeIntField(),
                    finalDamage: makeIntField(),
                    criticalMod: makeIntField(),
                    finalCriticalBoost: makeIntField(),
                    ignoreVorpal: makeBoolField(),
                    vorpalLocation: makeStringField(),
                    vorpalMod: makeIntField(),
                    ignoreThrown: makeBoolField(),
                    fired: makeBoolField(),
                    quantityConsumed: makeBoolField(),
                    consumedValue:  makeIntField(),
                    ignoreTrapping: makeBoolField(),
                    trappingType: makeBoolField(),                
                    trappingValue: makeIntField(),
                    ignoreAmmo: makeBoolField(),
                    rangedAmmoFired: makeBoolField(),
                    rangedAmmoConsumed: makeBoolField(),
                    rangedAmmoConsumedValue: makeIntField(),
                    damageType: makeStringField(),
                    attackNote: makeStringField(),
                    chatNote: makeStringField(),
                    standardInfo: makeStringField(),
                    ignorePrecision: makeBoolField(),

                })
            ),
            migrated: makeBoolField(true)
        }
    }

    static migrateData(source) {
        const data = super.migrateData(source);
        // v1 stored two numbers (modifier + custom replacement baseline).
        // v2 uses a single profile number and a checkbox under properties.
        // Converting the sum preserves the preexisting final result.
        if (Number(data.profilesVersion) === 1 && data.attacks) {
            for (const profile of Object.values(data.attacks)) {
                profile.properties ??= {};
                for (const stat of ["attack", "block", "dodge", "damage", "atPen", "breakage"]) {
                    const name = stat[0].toUpperCase() + stat.slice(1);
                    if (profile[`override${name}`]) {
                        const originalBase = Number(profile[`${stat}Base`] ?? 0);
                        const originalModifier = Number(profile[stat] ?? 0);
                        profile[stat] = originalBase + originalModifier;
                        profile.properties[stat] ??= {};
                        profile.properties[stat].bool = true;
                    }
                    delete profile[`override${name}`];
                    delete profile[`${stat}Base`];
                }
                delete profile.speed;
                delete profile.overrideSpeed;
                delete profile.speedBase;
            }
            data.profilesVersion = 2;
        }
        // Speed is always weapon-level, even for legacy profiles.
        if (data.ranged) {
            delete data.ranged.useSeparateSpeed;
            delete data.ranged.weaponSpeed;
        }
        return data;
    }

    get type() {
        return 'weapon'
    }
}

class classDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            expand: makeBoolField(),
            athletics: makeBoolField(),
            social: makeBoolField(),
            perceptive: makeBoolField(),
            intellectual: makeBoolField(),
            vigor: makeBoolField(),
            subterfuge: makeBoolField(),
            creative: makeBoolField(),
            main: new foundry.data.fields.SchemaField({
                levels: makeIntField(0),
                archeType: makeStringField(),
                lp: makeIntField(),
                initiative: makeIntField(),
                attack: makeIntField(),
                dodge: makeIntField(),
                block: makeIntField(),
                weararmor: makeIntField(),
                mk: makeIntField(),
                pp: makeIntField(),
                zeon: makeIntField(),
                summon: makeIntField(),
                control: makeIntField(),
                bind: makeIntField(),
                banish: makeIntField()
            }),
            secondary: new foundry.data.fields.SchemaField({
                acro: makeIntField(),
                athleticism: makeIntField(),
                climb: makeIntField(),
                jump: makeIntField(),
                ride: makeIntField(),
                swim: makeIntField(),
                etiquette: makeIntField(),
                intimidate: makeIntField(),
                leadership: makeIntField(),
                persuasion: makeIntField(),
                streetwise: makeIntField(),
                style: makeIntField(),
                trading: makeIntField(),
                notice: makeIntField(),
                search: makeIntField(),
                track: makeIntField(),
                animals: makeIntField(),
                appraisal: makeIntField(),
                architecture: makeIntField(),
                herballore: makeIntField(),
                history: makeIntField(),
                law: makeIntField(),
                magicappr: makeIntField(),
                medicine: makeIntField(),
                memorize: makeIntField(),
                navigation: makeIntField(),
                occult: makeIntField(),
                science: makeIntField(),
                tactics: makeIntField(),
                composure: makeIntField(),
                featsofstr: makeIntField(),
                withstpain: makeIntField(),
                disguise: makeIntField(),
                hide: makeIntField(),
                lockpicking: makeIntField(),
                poisons: makeIntField(),
                stealth: makeIntField(),
                theft: makeIntField(),
                traplore: makeIntField(),
                alchemy: makeIntField(),
                animism: makeIntField(),
                art: makeIntField(),
                dance: makeIntField(),
                forging: makeIntField(),
                jewelry: makeIntField(),
                music: makeIntField(),
                runes: makeIntField(),
                ritualcalig: makeIntField(),
                slofhand: makeIntField(),
                tailoring: makeIntField(),
                cooking: makeIntField(),
                technomagic: makeIntField(),
                piloting: makeIntField(),
                toymaking: makeIntField(),
                kiDetection: makeIntField(),
                kiconceal: makeIntField()
            }),
            dpCost: new foundry.data.fields.SchemaField({
                limits: new foundry.data.fields.SchemaField({
                    primary: makeLongIntField(50),
                    supernatural: makeLongIntField(50),
                    psychic: makeLongIntField(50)
                }),
                primary: new foundry.data.fields.SchemaField({
                    attack: makeLongIntField(2),
                    block: makeLongIntField(2),
                    dodge: makeLongIntField(2),
                    wearArmor: makeLongIntField(2),
                    kiPoint: makeLongIntField(2),
                    kiAccuMult: makeLongIntField(20),
                }),
                supernatural: new foundry.data.fields.SchemaField({
                    zeon: makeLongIntField(2),
                    maMult: makeLongIntField(50),
                    maRegen: makeLongIntField(25),
                    magicProj: makeLongIntField(2),
                    summon: makeLongIntField(2),
                    control: makeLongIntField(2),
                    bind: makeLongIntField(2),
                    banish: makeLongIntField(2)
                }),
                psychic: new foundry.data.fields.SchemaField({
                    psyPoint: makeLongIntField(10),
                    psyProj: makeLongIntField(2)
                }),
                other: new foundry.data.fields.SchemaField({
                    lpMult: makeLongIntField(20)
                }),
                fields: new foundry.data.fields.SchemaField({
                    athletics: makeLongIntField(2),
                    athleticsToggle: makeBoolField(true),
                    social: makeLongIntField(2),
                    socialToggle: makeBoolField(true),
                    perceptive: makeLongIntField(2),
                    perceptiveToggle: makeBoolField(true),
                    intellectual: makeLongIntField(2),
                    intellectualToggle: makeBoolField(true),
                    vigor: makeLongIntField(2),
                    vigorToggle: makeBoolField(true),
                    subterfuge: makeLongIntField(2),
                    subterfugeToggle: makeBoolField(true),
                    creative: makeLongIntField(2),
                    creativeToggle: makeBoolField(true)
                }),
                subject: new foundry.data.fields.SchemaField({
                    acro: makeLongIntField(2),
                    athleticism: makeLongIntField(2),
                    climb: makeLongIntField(2),
                    jump: makeLongIntField(2),
                    piloting: makeLongIntField(2),
                    ride: makeLongIntField(2),
                    swim: makeLongIntField(2),
                    etiquette: makeLongIntField(2),
                    intimidate: makeLongIntField(2),
                    leadership: makeLongIntField(2),
                    persuasion: makeLongIntField(2),
                    streetwise: makeLongIntField(2),
                    style: makeLongIntField(2),
                    trading: makeLongIntField(2),
                    notice: makeLongIntField(2),
                    search: makeLongIntField(2),
                    track: makeLongIntField(2),
                    animals: makeLongIntField(2),
                    appraisal: makeLongIntField(2),
                    architecture: makeLongIntField(2),
                    herballore: makeLongIntField(2),
                    history: makeLongIntField(2),
                    law: makeLongIntField(2),
                    magicappr: makeLongIntField(2),
                    medicine: makeLongIntField(2),
                    memorize: makeLongIntField(2),
                    navigation: makeLongIntField(2),
                    occult: makeLongIntField(2),
                    science: makeLongIntField(2),
                    tactics: makeLongIntField(2),
                    technomagic: makeLongIntField(2),
                    composure: makeLongIntField(2),
                    featsofstr: makeLongIntField(2),
                    withstpain: makeLongIntField(2),
                    disguise: makeLongIntField(2),
                    hide: makeLongIntField(2),
                    lockpicking: makeLongIntField(2),
                    poisons: makeLongIntField(2),
                    stealth: makeLongIntField(2),
                    theft: makeLongIntField(2),
                    traplore: makeLongIntField(2),
                    alchemy: makeLongIntField(2),
                    animism: makeLongIntField(2),
                    art: makeLongIntField(2),
                    cooking: makeLongIntField(2),
                    dance: makeLongIntField(2),
                    forging: makeLongIntField(2),
                    jewelry: makeLongIntField(2),
                    toymaking: makeLongIntField(2),
                    music: makeLongIntField(2),
                    runes: makeLongIntField(2),
                    ritualcalig: makeLongIntField(2),
                    slofhand: makeLongIntField(2),
                    tailoring: makeLongIntField(2)
                })
            })
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }

    get type() {
        return 'class'
    }
}

class armorDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            equipped: makeBoolField(),
            expand: makeBoolField(),
            spiritHomebrew: makeBoolField(),
            layerType: makeStringField("soft"),
            quality: makeIntField(),
            presence: makeIntField(),
            fortitude: makeIntField(),
            requirement: makeIntField(),
            natPenalty: makeIntField(),
            movePenalty: makeIntField(),
            ignorePenalty: makeBoolField(),
            ignoreLayerRules: makeBoolField(),
            AT: new foundry.data.fields.SchemaField({
                cut: makeIntField(),
                imp: makeIntField(),
                thr: makeIntField(),
                heat: makeIntField(),
                cold: makeIntField(),
                ele: makeIntField(),
                ene: makeIntField(),
                spt: makeIntField()
            }),
            derived: new foundry.data.fields.SchemaField({
                presence: makeIntField(),
                fortitude: makeIntField(),
                requirement: makeIntField(),
                natPenalty: makeIntField(),
                movePenalty: makeIntField(),
                cut: makeIntField(),
                imp: makeIntField(),
                thr: makeIntField(),
                heat: makeIntField(),
                cold: makeIntField(),
                ele: makeIntField(),
                ene: makeIntField(),
                spt: makeIntField()
            }),
            quantity: makeIntField(1),
            price: makeLongIntField(),
            priceType: makeStringField("sCoin"),
            priceTotal: makeLongIntField(),
            weight: makeLongIntField(),
            weightType: makeStringField("lb"),
            weightTotal: makeLongIntField(),
            rarity: makeStringField(),
            type: makeStringField("equipment"),
            descTag: makeStringField(),
            properties: new foundry.data.fields.SchemaField({
                magical: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("magical"),
                }),
                unbreakable: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("unbreakable"),
                })
            }),
            //Deprecated
            armorType: makeStringField("armor"),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class proficiencyDataModel extends foundry.abstract.DataModel { 
    static defineSchema() {
        return {
            description: makeHtmlField(),
            type: makeStringField("Starting"),
            cost: makeIntField(),
            expand: makeBoolField(),
            toggleItem: makeBoolField(),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class elanDataModel extends foundry.abstract.DataModel { 
    static defineSchema() {
        
        return {
            description: makeHtmlField(),
            expand: makeBoolField(),
            showDesc: makeBoolField(),
            showGains: makeBoolField(),
            upper: makeBoolField(), //Show above 50 Elan gain on true
            title: makeStringField(), 
            gain: makeHtmlField(), //how to gain elan below 50
            gainUpper: makeHtmlField(), //how to gain elan above 50
            lose: makeHtmlField(), //ways to lose elan
            level: makeIntField(),
            totalCost: makeIntField(),
            gifts: new foundry.data.fields.TypedObjectField(
                new foundry.data.fields.SchemaField({
                    name: makeStringField(),
                    req: makeIntField(),
                    cost: makeIntField(),
                    desc: makeHtmlField(),
                    expand: makeBoolField(true),
                    bought: makeBoolField(),
                    active: makeBoolField(),
                    showGift: makeBoolField(true),
            })),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class backgroundInfoDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            type: makeStringField("race"),
            expand: makeBoolField(),
            descToggle: makeBoolField(),
            levelMod: makeIntField(),
            expPen: makeIntField(),
            region: makeStringField(),
            city: makeStringField(),
            cpCost: makeIntField()
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class secondaryDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeStringField(),
            base: makeIntField(),
            spec: makeIntField(),
            extra: makeIntField(),
            temp: makeIntField(),
            nat: makeIntField(),
            natural: makeIntField(),
            atr: makeStringField("none"),
            expand: makeBoolField(),
            fav: makeBoolField(),
            dpValue: makeLongIntField(2),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class advantageDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeStringField(),
            expand: makeBoolField(),
            cost: makeIntField(),
            toggleItem: makeBoolField(),
            type: makeStringField("advantage"),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class spellPathDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            level: makeIntField(),
            toggleItem: makeBoolField(true),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class spellDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeStringField(),
            expand: makeBoolField(),
            path: makeStringField(),
            level: makeIntField(),
            action: makeStringField("Active"),
            projection: makeStringField("Offensive"),
            bought: makeStringField("SpellPath"),
            cost: makeIntField(),
            type: makeStringField("Attack"),
            maintType: makeStringField("None"),
            rollType: new foundry.data.fields.StringField({ initial: "basic", required: true, choices: ["basic", "attack", "shield", "healing", "effect"] }),
            isFired: makeBoolField(),
            isInvisible: makeBoolField(),
            effectUseProj: makeBoolField(),
            effectUseAT: makeBoolField(),
            effectWhichAT: makeStringField("CUT"),




            mechanics: spellMechanicOptions(),

            basic: spellDif(),
            intermediate: spellDif(),
            advanced: spellDif(),
            arcane: spellDif()
        }
    }

    static migrateData(source) {
        migrateSimplifiedSpell(source);
        return super.migrateData(source);
    }
}

class incarnationDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeStringField(),
            level: makeIntField(),
            cost: makeIntField(),
            difficulty: makeIntField(),
            expand: makeBoolField()
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}
//Combine with incarnationDataModel to make a single model for both
class invocationDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeStringField(),
            difficulty: makeIntField(),
            cost: makeIntField(),
            atk: makeStringField("N/A"),
            def: makeStringField("N/A"),
            action: makeStringField(),
            pact: makeStringField(),
            expand: makeBoolField(),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class supernaturalShieldDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            sourceType: makeStringField("other"),
            maintenanceId: makeStringField(),
            lp: new foundry.data.fields.SchemaField({
                value: makeIntField(0, undefined, 0),
                max: makeIntField(0, undefined, 0)
            }),
            active: makeBoolField(),
            expand: makeBoolField(),
            description: makeStringField()
        };
    }

    static migrateData(source) {
        delete source.sourceId;
        delete source.sourceGrade;
        return super.migrateData(source);
    }
}

class zeonMaintDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeStringField(),
            expand: makeBoolField(),
            zeon: makeIntField(),
            cost: makeIntField(),
            equipped: makeBoolField(),
            type: makeStringField("turn"),
            toggleItem: makeBoolField(),

            linked: makeBoolField(),
            maintLevel: makeStringField("basic"),
            maintSpellId: makeStringField()
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class inventoryDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeStringField(),
            expand: makeBoolField(),
            quantity: makeIntField(),
            price: makeIntField(),
            priceType: makeStringField("sCoin"),
            priceTotal: makeIntField(),
            priceIcon: makeStringField(),
            weight: makeLongIntField(),
            weightType: makeStringField("lb"),
            weightTotal: makeLongIntField(),
            quality: makeStringField(),
            fortitude: makeStringField(),
            presence: makeIntField(),
            rarity: makeStringField("Common"),
            type: makeStringField("loot"),
            descTag: makeStringField(),
            readOnly: makeBoolField(),
            properties: new foundry.data.fields.SchemaField({
                magical: new foundry.data.fields.SchemaField({
                    bool: makeBoolField(),
                    label: makeStringField("magical"),
                })
            })
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class currencyDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            quantity: makeIntField(),
            toggleItem: makeBoolField(true),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class disciplineDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            quantity: makeIntField(1),
            toggleItem: makeBoolField(),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class mentalPatternDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            cost: makeIntField(),
            expand: makeBoolField(),
            toggle: makeBoolField(),
            cancelCost: makeIntField(),
            opposite: makeStringField(),
            penalty: makeStringField(),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class psychicMatrixDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            expand: makeBoolField(),
            level: makeIntField(1),
            action: makeStringField("Active"),
            type: makeStringField("basic"), // basic, attack, shield, effect
            maint: makeStringField("No"),
            upcastAmount: makeIntField(),
            higherLvl: makeBoolField(),
            countCost: makeBoolField(true),
            resProj: makeIntField(),
            bonus: makeIntField(),
            ppInvested: makeIntField(),
            isFired: makeBoolField(true),
            isInvisible: makeBoolField(true),
            effectUseProj: makeBoolField(),
            effectAddProj: makeIntField(),
            effectUseAT: makeBoolField(),
            effectWhichAT: makeStringField("CUT"),
            effectFailedProj: makeBoolField(),
            effectFailedBonus: makeIntField(),
            effectImmunities: makeBoolField(),
            effectImmuType: makeStringField("heat"),
            favorite: makeBoolField(),
            matrixDetails: new foundry.data.fields.SchemaField({
                effect20: matrixStuff("routine", 20),
                effect40: matrixStuff("easy", 40),
                effect80: matrixStuff("average", 80),
                effect120: matrixStuff("difficult", 120),
                effect140: matrixStuff("vDifficult", 140),
                effect180: matrixStuff("absurd", 180),
                effect240: matrixStuff("almostImp", 240),
                effect280: matrixStuff("impossible", 280),
                effect320: matrixStuff("inhuman", 320),
                effect440: matrixStuff("zen", 440)
            }),
            //Old - to Migrate
            quantity: makeIntField(1),
            shortDesc: makeStringField(),
            effect20: makeStringField(),
            effect40: makeStringField(),
            effect80: makeStringField(),
            effect120: makeStringField(),
            effect140: makeStringField(),
            effect180: makeStringField(),
            effect240: makeStringField(),
            effect280: makeStringField(),
            effect320: makeStringField(),
            effect440: makeStringField()
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class maintPowerDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            expand: makeBoolField(),
            equipped: makeBoolField(),
            upcastAmount: makeIntField(),
            ppInvested: makeIntField(),
            value: makeIntField(),
            linked: makeBoolField(),
            maintainMatrix: makeBoolField(),
            maintainedMatrixId: makeStringField(),
            maintPotencyAchieved: makeStringField(),
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class monsterPowerDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeStringField(),
            shortDesc: makeStringField(),
            type: makeStringField("other"),
            expand: makeBoolField(),
            cost: makeStringField(),
            gnosis: makeIntField()
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class kiSealCreatureDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            level: makeIntField(),
            expand: makeBoolField(),
            alwaysSeals: makeBoolField(),
            alwaysDesc: makeBoolField(),
            minor: new foundry.data.fields.SchemaField({
                wood: makeIntField(),
                metal: makeIntField(),
                air: makeIntField(),
                fire: makeIntField(),
                water: makeIntField()
            }),
            major: new foundry.data.fields.SchemaField({
                wood: makeIntField(),
                metal: makeIntField(),
                air: makeIntField(),
                fire: makeIntField(),
                water: makeIntField()
            })
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class kiTechniqueDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            showDesc: makeBoolField(false),
            showStats: makeBoolField(true),
            active: makeBoolField(false),
            hold: makeBoolField(false),
            holdPushed: makeBoolField(false),
            expand: makeBoolField(false),
            level: makeIntField(),
            mk: makeIntField(),
            actionType: makeStringField("attack"),
            frequency: makeStringField("action"),
            maintainable: makeStringField("none"),
            maintBool: makeBoolField(false),
            combinable: makeBoolField(false),
            combinedLabel: makeStringField(),
            innatePower: makeBoolField(false),
            unified: makeBoolField(false),
            showColumnNumber: makeIntField(),
            use: new foundry.data.fields.SchemaField({
                agi: makeIntField(),
                con: makeIntField(),
                dex: makeIntField(),
                str: makeIntField(),
                pow: makeIntField(),
                wp: makeIntField()
            }),
            maint: new foundry.data.fields.SchemaField({
                unified: makeIntField(),
                agi: makeIntField(),
                con: makeIntField(),
                dex: makeIntField(),
                str: makeIntField(),
                pow: makeIntField(),
                wp: makeIntField()
            })
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class arsMagnusDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            expand: makeBoolField(),
            dp: makeIntField(),
            mk: makeIntField()
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class martialArtDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            expand: makeBoolField(),
            category: makeStringField("basic"),
            degree: makeStringField("base"),
            tao: makeBoolField(),
            firstPurchase: makeBoolField(),
            costModifier: makeIntField(),
            baseDegrees: new foundry.data.fields.SchemaField({
                base: new foundry.data.fields.SchemaField({
                    bonusAtk: makeIntField(),
                    bonusBlk: makeIntField(),
                    bonusDod: makeIntField(),
                    bonusMK: makeIntField()
                }),
                advanced: new foundry.data.fields.SchemaField({
                    bonusAtk: makeIntField(),
                    bonusBlk: makeIntField(),
                    bonusDod: makeIntField(),
                    bonusMK: makeIntField()
                }),
                supreme: new foundry.data.fields.SchemaField({
                    bonusAtk: makeIntField(),
                    bonusBlk: makeIntField(),
                    bonusDod: makeIntField(),
                    bonusMK: makeIntField()
                }),
            }),
            advDegrees: new foundry.data.fields.SchemaField({
                base: new foundry.data.fields.SchemaField({
                    bonusAtk: makeIntField(),
                    bonusBlk: makeIntField(),
                    bonusDod: makeIntField(),
                    bonusMK: makeIntField(),
                    masterAtk: makeIntField(),
                    masterBlk: makeIntField(),
                    masterDod: makeIntField(),
                }),
                arcane: new foundry.data.fields.SchemaField({
                    bonusAtk: makeIntField(),
                    bonusBlk: makeIntField(),
                    bonusDod: makeIntField(),
                    bonusMK: makeIntField(),
                    masterAtk: makeIntField(),
                    masterBlk: makeIntField(),
                    masterDod: makeIntField(),
                }),
            })
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

class kiAbilityDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeStringField(),
            mk: makeIntField(),
            bought: makeBoolField(false),
            bought2: makeBoolField(false),
            toggleItem: makeBoolField(false),
            indent: makeStringField("subKiBase")
        }
    }

    static migrateData(source) {
        return super.migrateData(source);
    }
}

export class kiCreatorDataModel extends foundry.abstract.DataModel {
    static defineSchema() {
        return {
            description: makeHtmlField(),
            previewDescription: makeHtmlField(),
            level: makeIntField(1),
            prevLevel: makeIntField(1),
            levelMinMk: makeIntField(20),
            levelMaxMk: makeIntField(50),
            levelDisadvLimit: makeIntField(1),
            maintType: makeStringField("none"),
            maintMk: makeIntField(0),
            isCombinable: makeBoolField(),
            combAddedKi: makeIntField(0),
            combAddedMk: makeIntField(0),
            abilityMk: makeIntField(0),
            totalMk: makeIntField(0),
            disadvNumber: makeIntField(0),
            combKiPlaced: makeIntField(0),
            kiFinalLength: makeIntField(0),
            showPreview: makeBoolField(false),
            finalActionType: makeStringField(""),
            finalFrequency: makeStringField(""),
            unifiedCost: makeIntField(0),
            abilities: new foundry.data.fields.TypedObjectField(
                new foundry.data.fields.SchemaField({
                })
            ),
            kiFinalValues: new foundry.data.fields.ArrayField(
                new foundry.data.fields.SchemaField({
                })
            ),
            warning: new foundry.data.fields.SchemaField({
                mk: makeBoolField(false),
                disadvantage: makeBoolField(false),
                combinableKi: makeBoolField(false),
            })
        }
    }
}

function valueMaxAbility() {
    return new foundry.data.fields.SchemaField({
        value: makeIntField(),
        max: makeIntField()
    })
}

function characteristics() {
    return new foundry.data.fields.SchemaField({
        base: makeIntField(5),
        spec: makeIntField(),
        temp: makeIntField(),
        opposed: makeIntField(),
        opposedBonus: makeIntField(),
        status: makeBoolField()
    })
}

function combatValues() {
    return new foundry.data.fields.SchemaField({
        base: makeIntField(),
        special: makeIntField(),
        temp: makeIntField(),
        status: makeBoolField(),
        bonus: makeIntField()
    })
}

function resistances() {
    return new foundry.data.fields.SchemaField({
        mod: makeIntField(),
        bonus: makeIntField()
    })
}

function secondaryAbilities(label, mod, type, armor) {
    return new foundry.data.fields.SchemaField({
        base: makeIntField(),
        spec: makeIntField(),
        temp: makeIntField(-30),
        nat: makeIntField(),
        natural: makeIntField(),
        bonus: makeIntField(),
        label: makeStringField(label),
        modifier: makeStringField(mod),
        type: makeStringField(type),
        armorPen: makeBoolField(armor),
        fav: makeBoolField(),
        status: makeBoolField()
    })
}

function monsterCharacteristics(type, name) {
    return new foundry.data.fields.SchemaField({
        base: makeIntField(),
        additional: makeIntField(),
        type: makeStringField(type),
        name: makeStringField(name)
    })
}

function summoningAbiities() {
    return new foundry.data.fields.SchemaField({
        base: makeIntField(),
        spec: makeIntField(),
        bonus: makeIntField()
    })
}

function metamagic() {
    return new foundry.data.fields.SchemaField({
        bought: makeBoolField(),
        free: makeBoolField()
    })
}

function kiAbility(num) {
    return new foundry.data.fields.SchemaField({
        status: makeBoolField(),
        status2: makeBoolField(),
        cost: makeIntField(num)
    })
}

function kiPoolAbilities() {
    return new foundry.data.fields.SchemaField({
        spec: makeIntField(),
        specMax: makeIntField(),
        temp: makeIntField(),
        tempMax: makeIntField(),
        default: makeIntField(),
        defaultMax: makeIntField(),
        actual: makeIntField(),
        current: makeIntField(),
        bonus: makeIntField(),
        bonusMax: makeIntField(),
        accumulating: makeBoolField(true),
        status: makeBoolField(),
        maint: makeIntField(),
        maintExtra: makeIntField()
    })
}

function kiSealAbilities() {
    return new foundry.data.fields.SchemaField({
        mastery: makeBoolField(),
        mastery2: makeBoolField()
    })
}

// Shared options apply to all four grades of a spell.
function spellMechanicOptions() {
    return new foundry.data.fields.SchemaField({
        canDamageEnergy: makeBoolField(true),
        canClash: makeBoolField(true),
        ignoresAT: makeBoolField(false),
        automaticCritical: makeBoolField(false),
        impact: makeBoolField(false),
        trapping: makeBoolField(false),
        healingMode: new foundry.data.fields.StringField({ initial: "fixed", choices: ["fixed", "missingLPPercent"] })
    });
}
function spellMechanicValues() {
    return new foundry.data.fields.SchemaField({
        criticalBonus: makeLongIntField(0),
        impactStrength: makeLongIntField(0),
        trappingStrength: makeLongIntField(0),
        trappingFortitude: makeLongIntField(0),
        resistanceATMultiplier: makeLongIntField(0),
        healingPercent: makeLongIntField(0)
    });
}

function spellDif() {
    return new foundry.data.fields.SchemaField({
        mechanics: spellMechanicValues(),
        intReq: makeIntField(),
        zeonCost: makeIntField(),
        maint: makeIntField(),
        rollDesc: makeStringField(),
        expand: makeBoolField(true),
        dmgValue: makeIntField(),
        atPen: makeIntField(),
        dmgType: new foundry.data.fields.SchemaField({
            cut: makeBoolField(), imp: makeBoolField(), thr: makeBoolField(),
            heat: makeBoolField(), cold: makeBoolField(), ele: makeBoolField(), ene: makeBoolField()
        }),
        shieldValue: makeIntField(),
        healValue: makeIntField(),
        resValue: makeIntField(),
        resType: new foundry.data.fields.SchemaField({
            physical: makeBoolField(), disease: makeBoolField(), poison: makeBoolField(),
            magic: makeBoolField(), psychic: makeBoolField()
        })
    })
}

function matrixStuff(header, value) {
    return new foundry.data.fields.SchemaField({
        description: makeHtmlField(),
        expand: makeBoolField(true),
        toggle: makeBoolField(),
        title: makeStringField(header),
        titleNum: makeIntField(value),
        failure: makeBoolField(),
        fatigue: makeIntField(),
        dmgValue: makeIntField(),
        projAdditional: makeIntField(),
        dmgType: new foundry.data.fields.SchemaField({
            cut: makeBoolField(),
            imp: makeBoolField(),
            thr: makeBoolField(),
            heat: makeBoolField(),
            cold: makeBoolField(),
            ele: makeBoolField(),
            ene: makeBoolField(),
        }),
        favDmgType: makeStringField(),
        atPen: makeIntField(),
        shieldValue: makeIntField(),
        resType: new foundry.data.fields.SchemaField({
            physical: makeBoolField(),
            disease: makeBoolField(),
            poison: makeBoolField(),
            magic: makeBoolField(),
            psychic: makeBoolField()
        }),
        resValue: makeIntField(),
        infoLine: makeStringField()
    })
}

function makeDamageMultiplierField() {
    return new foundry.data.fields.SchemaField({
        mult: makeLongIntField(1),
        bonus: makeLongIntField()
    })
}








function usage() {
    return new foundry.data.fields.SchemaField({
        spent: makeIntField(),
        max: makeIntField(),
        destroyEmpty: makeBoolField(),
        recoveryPeriod: makeStringField(), // day, initiative, x turns
        recoveryType: makeStringField(), // full or x amount 
        recoveryTime: makeIntField(), // x value until recovered
    })
}
