import { attackTotals, bindAttackModifiers } from "./diceHelpers/attack-modifiers.js";
import { weaponProfiles, ammoMode, ammoStats, ammoCost, ammoRequirement, profileUsesAmmo, resolvedAttack, spendWeaponAmmo, loadedCount } from "./utilities/weapon-system.js";
import { createRoll, performOpenRoll, performFumbleRoll } from "./diceHelpers/dice-roll-engine.js";
import { createAttackWorkflow, finalizeDefenseMessage, createEffectResolutionMessage, renderEffectResolution } from "./diceHelpers/combat-workflow.js";
export { finalizeDefenseMessage, updateResolveDamagePreview, resolveApplyDamageToActors } from "./diceHelpers/combat-workflow.js";
import { abfalterSettingsKeys, rollHeader, rollVisibility } from "./utilities/abfalterSettings.js";
import { spellGrades } from "./utilities/spell-system.js";
import { createHealingResolutionMessage, healingTargets } from "./diceHelpers/healing-workflow.js";
import { spellMaintenanceData } from "./utilities/spell-maintenance.js";
import { createSupernaturalShield, createShieldDefenseControl, defenseShields, shieldDefenseType } from "./utilities/supernatural-shield.js";
export { createHealingResolutionMessage, resolveApplyHealingToActors } from "./diceHelpers/healing-workflow.js";
import { metaMagicRanks, metaMagicSelection, metaMagicExtra, metaMagicPreferences, metaMagicPreferenceUpdate, metaMagicCastCost, bindSpellToggle, createMetaMagicControls, createDefenseExpertiseControl, defenseExpertiseValue, createDefinedProjectionControl, definedProjectionChoice, definedProjectionFormula } from "./utilities/spell-metamagic.js";

const diceDialogV2 = class extends foundry.applications.api.DialogV2 {
    #onRenderCallback;
    #onCloseCallback;

    constructor(options = {}) {
        const { onRender, onClose, ...dialogOptions } = options;
        super(dialogOptions);
        this.#onRenderCallback = onRender;
        this.#onCloseCallback = onClose;
    }

    async _onRender(context, options) {
        await super._onRender(context, options);

        const html = this.element;
        if (!html) return;

        html.querySelectorAll('.collapsable').forEach(el => {
            el.addEventListener('click', ev => {
                const next = ev.currentTarget.nextElementSibling;
                if (!next) return;

                const isHidden =
                    next.style.display === "none" ||
                    getComputedStyle(next).display === "none";

                next.style.display = isHidden ? "" : "none";
            });
        });

        if (this.#onRenderCallback) {
            await this.#onRenderCallback(html, this);
        }
    }

    async _onClose(options) {
        if (this.#onCloseCallback) {
            await this.#onCloseCallback(this.element, this);
        }
        return super._onClose(options);
    }
};

/** All Characteristic Rolls 1d10
 * @param {Actor} actor - actor document
 * @param {String} chaLabel - Already localized Name of Action
 * @param {Number} value - The passed based value of the defensive
 * @returns 
 */
export async function characteristicDialogue({actor, chaLabel, value}) {
    const template = "systems/abfalter/templates/dialogues/prompt/basicModifiers.hbs";
    let baseValue = Number(value); 
    let confirmed = false;
    let finalValue = 0;
    let finalFormula = "";
    let fatigueUsed = 0;

    const htmlContent = await foundry.applications.handlebars.renderTemplate(template);

    const clearOptions = (el) => {
        if (el) el.innerHTML = "";
    };
    const appendOption = (el, { value, label, selected = false, dataset = {} }) => {
        if (!el) return;
        const option = document.createElement("option");
        option.value = String(value ?? "");
        option.textContent = label ?? "";
        if (selected) option.selected = true;

        for (const [key, val] of Object.entries(dataset)) {
            option.dataset[key] = String(val);
        }

        el.appendChild(option);
    };
    const updateFinalValue = (html, dialog) => {
        const modifierValue = parseInt(html.querySelector('#modifierMod')?.value ?? 0, 10);
        const fatigueValue = parseInt(html.querySelector('#fatigueDropdown')?.value ?? 0, 10);
        fatigueUsed = fatigueValue;

        finalValue = baseValue + fatigueValue + modifierValue;
        finalFormula = `${baseValue}(${game.i18n.localize("abfalter.value")}) + ${fatigueValue}(${game.i18n.localize("abfalter.fatigue")}) + ${modifierValue}(${game.i18n.localize("abfalter.mod")})`;

        updateRollButtonLabel(dialog);
    };
    const updateRollButtonLabel = (dialog) => {
        const root = dialog.element;
        if (!root) return;

        const rollButton =
            root.querySelector('[data-action="roll"]') ||
            root.querySelector('button[data-action="roll"]');

        if (rollButton) {
            rollButton.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`;
        }
    };

    const dialog = new diceDialogV2({
        window: {
            title: `${actor.name} - ${chaLabel}`
        },
        position: {
            width: 400,
        },
        content: htmlContent,
        classes: ["baseAbfalterV2"],
        buttons: [
            {
                action: "roll",
                label: `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`,
                default: true,
                callback: () => {
                    confirmed = true;
                    return "roll";
                }
            },
            {
                action: "cancel",
                label: game.i18n.localize('abfalter.dialogs.cancel'),
                callback: () => {
                    confirmed = false;
                    return "cancel";
                }
            }
        ],
        onRender: async (html, dialogInstance) => {
            const modifierInput = html.querySelector('#modifierMod');
            const fatigueDropdown = html.querySelector('#fatigueDropdown');
            const maxFatigue = actor.system.kiAbility.kiUseOfEne.status ? 5 : 2;
            const fatigueVal = actor.system.fatigue.value;

            // Fatigue Dropdown
            const populateFatigueDropdown = () => {
                clearOptions(fatigueDropdown);
                const availableFatigue = Math.min(maxFatigue, fatigueVal);
                for (let i = 0; i <= availableFatigue; i++) {
                    appendOption(fatigueDropdown, { 
                        value: i,
                        label: String(i),
                        selected: i === 0
                    });
                }
            };
            populateFatigueDropdown();

            updateFinalValue(html, dialogInstance);

            modifierInput?.addEventListener('input', () => updateFinalValue(html, dialogInstance));
            fatigueDropdown?.addEventListener('change', () => updateFinalValue(html, dialogInstance));
        },
        onClose: async (html) => {
            if (!confirmed) return;
            await actor.update({ 
                "system.fatigue.value": Math.floor(actor.system.fatigue.value - fatigueUsed)
            });

            let rollDetails = {
                chaLabel,
                finalValue,
                formula: finalFormula
            }
            await characteristicRoll({actor, rollDetails});
        }
    });
    dialog.render({ force: true });
}

async function characteristicRoll({actor, rollDetails}) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/characteristicRoll.hbs"
    let rollResult;
    let finalFormula = "";
    let unlucky = actor.system.rollRange.limits == "unlucky";
    let canFumble = game.settings.get('abfalter', abfalterSettingsKeys.Characteristic_Fumble);

    rollResult = await Roll.create("1d10 + @bonus", { bonus: rollDetails.finalValue }).evaluate();
    rollResult.rolledDice = rollResult.dice[0].results[0].result;
    rollResult.color = "";
    rollResult.fumble = false;
    rollResult.explode = false;

    if (rollResult.rolledDice == 1 && canFumble) {
        rollResult.color = "fumbleRoll";
        finalFormula = `(${rollResult.rolledDice}) - 3(${game.i18n.localize("abfalter.fumble")}) + ` + rollDetails.formula;
        rollResult.newTotal = rollResult.total - 3;
        rollResult.fumble = true;
    } else if (rollResult.rolledDice == 10 && !unlucky) {
        rollResult.color = "openRoll";
        finalFormula = `(${rollResult.rolledDice}) + 2(${game.i18n.localize("abfalter.openRoll")}) + ` + rollDetails.formula;
        rollResult.newTotal = rollResult.total + 2;
        rollResult.explode = true;
    } else {
        rollResult.color = "normalRoll";
        finalFormula = `(${rollResult.rolledDice}) + ` + rollDetails.formula;
        rollResult.newTotal = rollResult.total;
    }

    let basicInfo = {
        portrait: actor.prototypeToken.texture.src,
        name: actor.name,
        userName: game.user.isGM ? game.i18n.localize("abfalter.gm") : game.user.name
    };

    const content = await foundry.applications.handlebars.renderTemplate(template, {
        rollResult, label: rollDetails.chaLabel, formula: finalFormula, basicInfo,
        opposed: rollDetails.chaLabel?.startsWith(game.i18n.localize("abfalter.opposed") + " "),
        view: rollVisibility(actor, "characteristic")
    });
    const chatData = {
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actor: actor }),
        sound: CONFIG.sounds.dice,
        content: content,
        flags: {            
            abfalter: {
                customChatHeaderCard: true
            } 
        }
    };

    const speakerMode = actor.system.rollRange.speaker; // "default" | "public" | "private"
    let rollMode;
    switch (speakerMode) {
        case "public":
            rollMode = "public";
            break;
        case "private":
            rollMode = "gm";
            break;
        default:
            rollMode = game.settings.get("core", "messageMode");
    }
    ChatMessage.applyMode(chatData, rollMode);
    await ChatMessage.create(chatData);
}



/** All Resistance Rolls
 * @param {Actor} actor - actor document
 * @param {String} chaLabel - Already localized Name of Action
 * @param {Number} value - The passed based value of the resistance
 * @returns 
 */
export async function resistanceDialogue({actor, resLabel, value}) {
    const template = "systems/abfalter/templates/dialogues/prompt/basicModifiers.hbs";
    let baseValue = Number(value); 
    let confirmed = false;
    let finalValue = 0;
    let finalFormula = "";

    const htmlContent = await foundry.applications.handlebars.renderTemplate(template);

    const hideEl = (el) => {
        if (el) el.style.display = "none";
    };
    const updateFinalValue = (html, dialog) => {
        const modifierValue = parseInt(html.querySelector('#modifierMod')?.value ?? 0, 10);

        finalValue = baseValue + modifierValue;
        finalFormula = `${baseValue}(${game.i18n.localize("abfalter.value")}) + ${modifierValue}(${game.i18n.localize("abfalter.mod")})`;

        updateRollButtonLabel(dialog);
    };
    const updateRollButtonLabel = (dialog) => {
        const root = dialog.element;
        if (!root) return;

        const rollButton =
            root.querySelector('[data-action="roll"]') ||
            root.querySelector('button[data-action="roll"]');

        if (rollButton) {
            rollButton.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`;
        }
    };

    const dialog = new diceDialogV2({
        window: {
            title: `${actor.name} - ${resLabel}`
        },
        position: {
            width: 400,
        },
        content: htmlContent,
        classes: ["baseAbfalterV2"],
        buttons: [
            {
                action: "roll",
                label: `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`,
                default: true,
                callback: () => {
                    confirmed = true;
                    return "roll";
                }
            },
            {
                action: "cancel",
                label: game.i18n.localize('abfalter.dialogs.cancel'),
                callback: () => {
                    confirmed = false;
                    return "cancel";
                }
            }
        ],
        onRender: async (html, dialogInstance) => {
            const modifierInput = html.querySelector('#modifierMod');
            const fatigueRow = html.querySelector('#fatigueRow');

            updateFinalValue(html, dialogInstance);

            const updateDefenseRowsVisibility = () => {
                hideEl(fatigueRow);
            };
            updateDefenseRowsVisibility();

            modifierInput?.addEventListener('input', () => updateFinalValue(html, dialogInstance));
        },
        onClose: async (html) => {
            if (!confirmed) return;

            let rollDetails = {
                resLabel,
                finalValue,
                formula: finalFormula
            }
            await resistanceRoll({actor, rollDetails});
        }
    });
    dialog.render({ force: true });
}

async function resistanceRoll({actor, rollDetails}) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/resistanceRoll.hbs"
    let rollResult;
    let finalFormula = "";
    let unlucky = actor.system.rollRange.limits == "unlucky";


    rollResult = await Roll.create("1d100 + @bonus", { bonus: rollDetails.finalValue }).evaluate();
    rollResult.rolledDice = rollResult.dice[0].results[0].result;
    rollResult.color = "";
    rollResult.fumble = false;
    rollResult.explode = false;
    finalFormula = `(${rollResult.rolledDice}) + ` + rollDetails.formula;

    const rollLimit = actor.system.rollRange.limits;

    if (rollResult.rolledDice == 1) {
        rollResult.color = "fumbleRoll";
        rollResult.fumble = true;
    } else if (rollResult.rolledDice == 100 && !unlucky) {
        if (rollLimit == "unlucky") {
            rollResult.color = "normalRoll";
            rollResult.explode = false;
        } else {
            rollResult.color = "openRoll";
            rollResult.explode = true;
        }
    } else {
        rollResult.color = "normalRoll";
    }

    let basicInfo = {
        portrait: actor.prototypeToken.texture.src,
        name: actor.name,
        userName: game.user.isGM ? game.i18n.localize("abfalter.gm") : game.user.name
    };

    const content = await foundry.applications.handlebars.renderTemplate(template, {
        rollResult, label: rollDetails.resLabel, formula: finalFormula, basicInfo,
        view: rollVisibility(actor, "resistance")
    });
    const chatData = {
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actorData: actor }),
        sound: CONFIG.sounds.dice,
        content,
        flags: {            
            abfalter: {
                customChatHeaderCard: true
            } 
        }
    };

    const speakerMode = actor.system.rollRange.speaker; // "default" | "public" | "private"
    let rollMode;
    switch (speakerMode) {
        case "public":
            rollMode = "public";
            break;
        case "private":
            rollMode = "gm";
            break;
        default:
            rollMode = game.settings.get("core", "messageMode");
    }
    ChatMessage.applyMode(chatData, rollMode);
    await ChatMessage.create(chatData);
}



/** Secondary Abilities
 * 
 */
export async function secondaryDialogue({actor, label, value}) {
    const template = "systems/abfalter/templates/dialogues/prompt/secondaryAbility.hbs";
    let confirmed = false;
    let finalValue = 0;
    let finalFormula = "";
    let fatigueUsed = 0;
    let baseValue = Number(value);

    const htmlContent = await foundry.applications.handlebars.renderTemplate(template);

    const clearOptions = (el) => {
        if (el) el.innerHTML = "";
    };
    const appendOption = (el, { value, label, selected = false, dataset = {} }) => {
        if (!el) return;
        const option = document.createElement("option");
        option.value = String(value ?? "");
        option.textContent = label ?? "";
        if (selected) option.selected = true;

        for (const [key, val] of Object.entries(dataset)) {
            option.dataset[key] = String(val);
        }

        el.appendChild(option);
    };
    const updateFinalValue = (html, dialog) => {
        const modifierValue = parseInt(html.querySelector('#modifierMod')?.value ?? 0, 10);
        const fatigueValue = parseInt(html.querySelector('#fatigueDropdown')?.value ?? 0, 10);
        fatigueUsed = fatigueValue;

        finalValue = baseValue + (fatigueValue * actor.system.settings.fatigueValue) + modifierValue ;
        finalFormula = `${baseValue}(${game.i18n.localize("abfalter.value")}) + ${fatigueValue * actor.system.settings.fatigueValue}(${game.i18n.localize("abfalter.fatigue")}) + ${modifierValue}(${game.i18n.localize("abfalter.mod")})`;

        updateRollButtonLabel(dialog);
    };
    const updateRollButtonLabel = (dialog) => {
        const root = dialog.element;
        if (!root) return;

        const rollButton =
            root.querySelector('[data-action="roll"]') ||
            root.querySelector('button[data-action="roll"]');

        if (rollButton) {
            rollButton.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`;
        }
    };

    const dialog = new diceDialogV2({
        window: {
            title: `${actor.name} - ${label}`
        },
        position: {
            width: 400,
        },
        content: htmlContent,
        classes: ["baseAbfalterV2"],
        buttons: [
            {
                action: "roll",
                label: `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`,
                default: true,
                callback: () => {
                    confirmed = true;
                    return "roll";
                }
            },
            {
                action: "cancel",
                label: game.i18n.localize('abfalter.dialogs.cancel'),
                callback: () => {
                    confirmed = false;
                    return "cancel";
                }
            }
        ],
        onRender: async (html, dialogInstance) => {
            const modifierInput = html.querySelector('#modifierMod');
            const fatigueDropdown = html.querySelector('#fatigueDropdown');
            const fatigueVal = actor.system.fatigue.value;
            const maxFatigue = actor.system.kiAbility.kiUseOfEne.status ? 5 : 2;

            // Fatigue Dropdown
            const populateFatigueDropdown = () => {
                clearOptions(fatigueDropdown);
                const availableFatigue = Math.min(maxFatigue, fatigueVal);
                for (let i = 0; i <= availableFatigue; i++) {
                    appendOption(fatigueDropdown, { 
                        value: i,
                        label: String(i),
                        selected: i === 0
                    });
                }
            };
            populateFatigueDropdown();

            modifierInput?.addEventListener('input', () => updateFinalValue(html, dialogInstance));
            fatigueDropdown?.addEventListener('change', () => updateFinalValue(html, dialogInstance));
            updateFinalValue(html, dialogInstance);
        },
        onClose: async (html) => {
            if (!confirmed) return;
            await actor.update({ 
                "system.fatigue.value": Math.floor(actor.system.fatigue.value - fatigueUsed)
            });

            const secondaryDetails = {
                baseValue: baseValue,
                finalValue: finalValue,
                formula: finalFormula,
                label: label
            };
            secondaryRoll({actor, secondaryDetails});
        }
    });
    dialog.render({ force: true });
}

async function secondaryRoll({actor, secondaryDetails}) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/secondaryAbilityRoll.hbs"
    let fumbleRange = actor.system.fumleRange.final;
    let openRange = actor.system.rollRange.final;
    let isPredetermined = secondaryDetails.isPredetermined === true;
    let secondName = secondaryDetails.label;
    let num = 0;

    if (secondaryDetails.baseValue > 199 && fumbleRange > 1) {
        fumbleRange -= 1;
    }

    const rollResult = await createRoll(actor, secondaryDetails.finalValue, openRange, fumbleRange, isPredetermined);
    secondaryDetails.formula = `(${rollResult.rolledDice}) + ${secondaryDetails.formula}`;
    secondaryDetails.label = secondName; 

    const rollData = [];
    rollData[0] = {
        roll: rollResult.rolledDice, total: rollResult._total, doubles: rollResult.doubles, openRange: rollResult.openRange, fumbleLevel: rollResult.fumbleLevel,
        fumble: rollResult.fumble, explode: rollResult.explode, color: rollResult.color, formula: secondaryDetails.formula, label: secondaryDetails.label,
    };

    const basicInfo = rollHeader(actor, "secondary");

    const content = await foundry.applications.handlebars.renderTemplate(template, { 
        basicInfo,
        rollData,
        actor,
        secondaryDetails
    });

    const chatData = {
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actor: actor }),
        sound: CONFIG.sounds.dice,
        content: content,
        rolls: [rollResult],
        flags: {            
            abfalter: {
                customChatHeaderCard: true,
                basicInfo: basicInfo,
                secondaryDetails: secondaryDetails,
                rollData: rollData,
                num: num
            } 
        }
    };

    const speakerMode = actor.system.rollRange.speaker; // "default" | "public" | "private"
    let rollMode;
    switch (speakerMode) {
        case "public":
            rollMode = "public";
            break;
        case "private":
            rollMode = "gm";
            break;
        default:
            rollMode = game.settings.get("core", "messageMode");
    }
    ChatMessage.applyMode(chatData, rollMode);
    await ChatMessage.create(chatData);
}

export async function secondaryContinuationRollFunction(msg, html, event) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/secondaryAbilityRoll.hbs";
    const continuationType = event.currentTarget.dataset.rollType;
    const rollFunction = {
        open: performOpenRoll,
        fumble: performFumbleRoll
    }[continuationType];
    if (!rollFunction) {
        throw new Error(
            `Unknown offensive continuation type: ${continuationType}`
        );
    }
    const { actor, num, rollData } = await rollFunction(msg);

    const content = await foundry.applications.handlebars.renderTemplate(template, {
        basicInfo: msg.flags.abfalter.basicInfo,
        rollData,
        actor,
        secondaryDetails: msg.flags.abfalter.secondaryDetails
    });

    await msg.update({
        content,
        "flags.abfalter.rollData": rollData,
        "flags.abfalter.num": num
    });
}



/** Temporary summoning prompt. Uses the secondary-style d100 chat flow. TODO */
export function summoningDialogue({ actor, value, label }) {
    return secondaryDialogue({ actor, value, label: label ?? game.i18n.localize("abfalter.summoning") });
}

/** Dedicated temporary Summoning execution path; replace with summoning rules later. TODO */
async function summoningRoll({actor, secondaryDetails}) {
    return secondaryRoll({actor, secondaryDetails: {...secondaryDetails}});
}



/** All Defensive Rolls from the Actor Sheet
 * @param {Actor} actor - actor document
 * @param {String} defLabel - string identifier
 * @param {Number} value - The passed based value of the defensive
 * @param {String} weaponId - It's either null or has the weapon id
 */
export async function defensiveDialogue({actor, defLabel, value, weaponId}) {
    const template = "systems/abfalter/templates/dialogues/prompt/defense.hbs";
    let confirmed = false;
    let defenseExpertise = 0;
    let expertiseControl;
    let shieldControl;
    let definedControl;
    let definedDefense = {value:0,cost:0};
    let finalValue = 0;
    let finalFormula = "";
    let fatigueUsed = 0;
    let defenseType = "";
    let defBaseValue = Number(value); 
    let selectedArmorTag = "showAll";
    let selectedProfiles = [];
    let selectedProfileIndex = 0;

    const armorType = [
        { tag: 'showAll', name: game.i18n.localize('abfalter.showAll'), atValue: 0 },
        { tag: 'cut', name: game.i18n.localize('abfalter.cut'), atValue: actor.system.armor.body.aCutFinal },
        { tag: 'imp', name: game.i18n.localize('abfalter.imp'), atValue: actor.system.armor.body.aImpFinal },
        { tag: 'thr', name: game.i18n.localize('abfalter.thr'), atValue: actor.system.armor.body.aThrFinal },
        { tag: 'heat', name: game.i18n.localize('abfalter.heat'), atValue: actor.system.armor.body.aHeatFinal },
        { tag: 'cold', name: game.i18n.localize('abfalter.cold'), atValue: actor.system.armor.body.aColdFinal },
        { tag: 'ele', name: game.i18n.localize('abfalter.ele'), atValue: actor.system.armor.body.aEleFinal },
        { tag: 'ene', name: game.i18n.localize('abfalter.ene'), atValue: actor.system.armor.body.aEneFinal }
    ];

    switch(defLabel) {
        case "unarmedBlock":
        case "unarmedDodge":
            defenseType = "unarmed";
            break;
        case "defMagicProj":
            defenseType = "magic";
            break;
        case "defPsyProj":
            defenseType = "psychic";
            break;
        case "weaponBlock":
        case "weaponDodge":
            defenseType = "weapon";
            break;
    }

    const htmlContent = await foundry.applications.handlebars.renderTemplate(template);

    const setText = (html, selector, value) => {
        const el = html.querySelector(selector);
        if (el) el.textContent = String(value ?? "");
    };
    const showEl = (el) => {
        if (el) el.style.display = "";
    };
    const hideEl = (el) => {
        if (el) el.style.display = "none";
    };
    const clearOptions = (el) => {
        if (el) el.innerHTML = "";
    };
    const appendOption = (el, { value, label, selected = false, dataset = {} }) => {
        if (!el) return;
        const option = document.createElement("option");
        option.value = String(value ?? "");
        option.textContent = label ?? "";
        if (selected) option.selected = true;

        for (const [key, val] of Object.entries(dataset)) {
            option.dataset[key] = String(val);
        }

        el.appendChild(option);
    };
    const updateCombatBaseValue = (html, dialog) => {
        switch (defenseType) {
            case "weapon": {
                const profile = getSelectedProfile();
                // Weapon selected
                if (defLabel === "weaponBlock") {
                    if (profile?.finalBlock != null) {
                        defBaseValue = Number(profile.finalBlock) || 0;
                    } else if (selectedWeapon?.system?.derived?.baseBlk != null) {
                        defBaseValue = Number(selectedWeapon.system.derived.baseBlk) || 0;
                    } else {
                        defBaseValue = Number(actor.system.combatValues?.block?.final ?? 0);
                    }
                } else {
                    if (profile?.finalDodge != null) {
                        defBaseValue = Number(profile.finalDodge) || 0;
                    } else if (selectedWeapon?.system?.derived?.baseDod != null) {
                        defBaseValue = Number(selectedWeapon.system.derived.baseDod) || 0;
                    } else {
                        defBaseValue = Number(actor.system.combatValues?.dodge?.final ?? 0);
                    }
                }
                updateFinalValue(html, dialog);
                break;
            }
            default:
                defBaseValue = Number(value); 
                updateFinalValue(html, dialog);
                break;
        }
    };
    const getWeaponProfiles = (weapon) => weaponProfiles(weapon, "defensive");
    const getSelectedProfileEntry = () => selectedProfiles?.[selectedProfileIndex] ?? null;
    const getSelectedProfile = () => getSelectedProfileEntry()?.profile ?? null;
    const getSelectedProfileOriginalIndex = () => getSelectedProfileEntry()?.originalIndex ?? -1;
    const updateFinalValue = (html, dialog) => {
        const modifierValue = parseInt(html.querySelector('#modifierMod')?.value ?? 0, 10);
        const multDefPenalty = parseInt(html.querySelector('#defNumberDropdown option:checked')?.dataset.penalty ?? 0, 10);
        const fatigueValue = parseInt(html.querySelector('#fatigueDropdown')?.value ?? 0, 10);
        fatigueUsed = fatigueValue;

        shieldControl?.show(defenseType);
        definedDefense = definedControl?.show(defenseType === "magic") ?? {value:0,cost:0};
        defenseExpertise = expertiseControl?.(defenseType === "magic" && !definedDefense.value) ?? 0;
        for (const id of ["modifierMod","fatigueDropdown","defNumberDropdown"]) {const el=html.querySelector(`#${id}`);if(el) el.disabled=!!definedDefense.value;}
        if (definedDefense.value) {
            fatigueUsed=0;
            finalValue=definedDefense.value;
            finalFormula=definedProjectionFormula(finalValue);
            updateRollButtonLabel(dialog);
            const button=dialog.element?.querySelector('[data-action="roll"]');
            if(button) button.disabled=definedDefense.cost>spellCastingResources(actor).zeon;
            return;
        }
        const rollButton=dialog.element?.querySelector('[data-action="roll"]');
        if(rollButton) rollButton.disabled=false;
        finalValue = defenseExpertise + defBaseValue + (fatigueValue * actor.system.settings.fatigueValue) + modifierValue + multDefPenalty;
        finalFormula = `${defBaseValue}(${game.i18n.localize("abfalter.value")}) + ${fatigueValue * actor.system.settings.fatigueValue}(${game.i18n.localize("abfalter.fatigue")}) + ${modifierValue}(${game.i18n.localize("abfalter.mod")}) + ${multDefPenalty}(${game.i18n.localize("abfalter.multipleDef")})`;

        if(defenseExpertise) finalFormula += ` + ${defenseExpertise}(Defensive Expertise)`;
        updateRollButtonLabel(dialog);
    };
    const updateRollButtonLabel = (dialog) => {
        const root = dialog.element;
        if (!root) return;

        const rollButton =
            root.querySelector('[data-action="roll"]') ||
            root.querySelector('button[data-action="roll"]');

        if (rollButton) {
            rollButton.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`;
        }
    };

    const dialog = new diceDialogV2({
        window: {
            title: `${actor.name} - ${game.i18n.localize('abfalter.defense')}`
        },
        position: {
            width: 400,
        },
        content: htmlContent,
        classes: ["baseAbfalterV2"],
        buttons: [
            {
                action: "roll",
                label: `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`,
                default: true,
                callback: () => {
                    confirmed = true;
                    return "roll";
                }
            },
            {
                action: "cancel",
                label: game.i18n.localize('abfalter.dialogs.cancel'),
                callback: () => {
                    confirmed = false;
                    return "cancel";
                }
            }
        ],
        onRender: async (html, dialogInstance) => {
            // Core
            shieldControl = createShieldDefenseControl(html, actor);
            const modifierInput = html.querySelector('#modifierMod');
            expertiseControl = createDefenseExpertiseControl(html,actor,modifierInput.closest('label'),()=>updateFinalValue(html,dialogInstance));
            definedControl = createDefinedProjectionControl(actor,modifierInput.closest('label'),()=>updateFinalValue(html,dialogInstance));
            const fatigueDropdown = html.querySelector('#fatigueDropdown');
            const defNumberDropdown = html.querySelector('#defNumberDropdown');
            const armorDropdown = html.querySelector('#armorDropdown');
            const profileDropdown = html.querySelector('#profileDropdown');
            const profileRow = html.querySelector('#profileRow');
            const fatigueVal = actor.system.fatigue.value;
            const maxFatigue = actor.system.kiAbility.kiUseOfEne.status ? 5 : 2;
            const defensePenalty = [
                { tag: 'first', name: game.i18n.localize('abfalter.firstDef'), penalty: 0 },
                { tag: 'second', name: game.i18n.localize('abfalter.secondDef'), penalty: -30 },
                { tag: 'third', name: game.i18n.localize('abfalter.thirdDef'), penalty: -50 },
                { tag: 'fourth', name: game.i18n.localize('abfalter.fourthDef'), penalty: -70 },
                { tag: 'fifth', name: game.i18n.localize('abfalter.fifthDef'), penalty: -90 }
            ];

            // Fatigue Dropdown
            const populateFatigueDropdown = () => {
                clearOptions(fatigueDropdown);
                const availableFatigue = Math.min(maxFatigue, fatigueVal);
                for (let i = 0; i <= availableFatigue; i++) {
                    appendOption(fatigueDropdown, { 
                        value: i,
                        label: String(i),
                        selected: i === 0
                    });
                }
            };
            populateFatigueDropdown();

            // Multiple Defense Dropdown
            const populateDefNumberDropdown = () => {
                clearOptions(defNumberDropdown);
                defensePenalty.forEach(part => {
                    appendOption(defNumberDropdown, {
                        value: part.tag,
                        label: `${part.name} (${part.penalty})`,
                        dataset: { penalty: part.penalty }
                    });
                });
            };
            populateDefNumberDropdown();

            // Armor Dropdown
            const populateArmorDropdownDropdown = () => {
                clearOptions(armorDropdown);
                armorType.forEach(part => {
                    appendOption(armorDropdown, {
                        value: part.tag,
                        label: `${part.name} (${part.atValue})`,
                        dataset: { penalty: part.atValue }
                    });
                });
            };
            populateArmorDropdownDropdown();

            // Profiles Dropdown
            const populateProfileDropdown = () => {
                clearOptions(profileDropdown);

                if (weaponId === null) {
                    selectedProfiles = [];
                    selectedProfileIndex = 0;
                    return;
                }

                const weapon = actor.items.get(weaponId);
                selectedProfiles = getWeaponProfiles(weapon);

                if (!selectedProfiles.length) {
                    selectedProfileIndex = 0;
                    return;
                }

                const lastDefUsed = Number(weapon.system.info.lastDefUsed ?? 0);

                selectedProfileIndex = selectedProfiles.findIndex(entry => entry.key === weapon.system.info.lastDefProfileId);
                if (selectedProfileIndex < 0) selectedProfileIndex = selectedProfiles.findIndex(entry => entry.originalIndex === lastDefUsed);
                if (selectedProfileIndex < 0) selectedProfileIndex = 0;

                selectedProfiles.forEach((entry, index) => {
                    appendOption(profileDropdown, {
                        value: index,
                        label: entry.profile.name,
                        selected: index === selectedProfileIndex
                    });
                });

                profileDropdown.value = String(selectedProfileIndex);
            };
            populateProfileDropdown();

            const updateDefenseRowsVisibility = () => {
                switch (defenseType) {
                    case "unarmed":
                        hideEl(profileRow);
                        break;
                    case "magic":
                        hideEl(profileRow);
                        break;
                    case "psychic":
                        hideEl(profileRow);
                        break;
                    case "weapon":
                        showEl(profileRow);
                        break;
                }
            };
            updateDefenseRowsVisibility();
            updateCombatBaseValue(html, dialogInstance);

            profileDropdown?.addEventListener('change', (ev) => {
                selectedProfileIndex = Number(ev.currentTarget.value);
                updateCombatBaseValue(html, dialogInstance);
            });
            armorDropdown?.addEventListener('change', (ev) => { selectedArmorTag = ev.currentTarget.value; });
            modifierInput?.addEventListener('input', () => updateFinalValue(html, dialogInstance));
            fatigueDropdown?.addEventListener('change', () => updateFinalValue(html, dialogInstance));
            defNumberDropdown?.addEventListener('change', () => updateFinalValue(html, dialogInstance));
        },
        onClose: async (html) => {
            if (!confirmed) return;
            const shieldSelection = shieldControl.selection(defenseType);
            if (!shieldSelection) {
                ui.notifications.warn(game.i18n.localize("abfalter.supernaturalShield.unavailable"));
                return;
            }
            const metaUpdate = {};
            if (shieldSelection.shieldId || defenseShields(actor, defenseType).length) {
                metaUpdate[`flags.abfalter.defenseShields.${shieldDefenseType(defenseType)}`] = shieldSelection.shieldId ?? "";
            }
            if (defenseType === "magic" && definedDefense.value) {
                const current=definedProjectionChoice(actor,definedDefense.value);
                if (current.value!==definedDefense.value || current.cost>spellCastingResources(actor).zeon) {ui.notifications.warn("Insufficient Zeon or ranks for Defined Magic Projection.");return;}
                metaUpdate["system.zeon.value"]=spellCastingResources(actor).zeon-current.cost;
            } else if (defenseType === "magic" && metaMagicRanks(actor).defense) {
                if(defenseExpertiseValue(actor,defenseExpertise)!==defenseExpertise) {ui.notifications.warn("Insufficient Zeon for Defensive Expertise.");return;}
                metaUpdate["flags.abfalter.spellMetaMagic"]={...metaMagicPreferences(actor),defense:defenseExpertise};
                if(defenseExpertise) metaUpdate["system.zeon.value"]=spellCastingResources(actor).zeon-defenseExpertise;
            }
            await actor.update({
                ...metaUpdate,
                "system.fatigue.value": Math.floor(actor.system.fatigue.value - fatigueUsed)
            });

            let chosenIndex = null;
            if (defenseType == "weapon") {
                chosenIndex = getSelectedProfileOriginalIndex();
                const weapon = actor.items.get(weaponId);
                await weapon.update({
                    "system.info.lastDefUsed": getSelectedProfileOriginalIndex(),
                    "system.info.lastDefProfileId": getSelectedProfileEntry()?.key ?? ""
                });
            }
        
            const defenseDetails = {
                ...shieldSelection,
                baseValue: defBaseValue,
                finalValue: finalValue,
                formula: finalFormula,
                isPredetermined: !!definedDefense.value,
                defenseType: defenseType,
                defLabel: defLabel,
                selectedAT: selectedArmorTag,
                profileIndex: chosenIndex,
                weaponId: weaponId,
            };
            await defenseRoll({actor, defenseDetails});
        }
    });
    dialog.render({ force: true });
}

async function defenseRoll({actor, defenseDetails}) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/defensiveRoll.hbs"
    let weapon; 
    let fumbleRange = 3; 
    let openRange = 90; 
    let isPredetermined;
    let actionName = "";
    let defenseName = "";
    let num = 0;

    if (defenseDetails.defenseType == "weapon") {
        weapon = actor.items.get(defenseDetails.weaponId);
        if (!weapon) console.warn("Weapon not found even though a weapon was used for defense:", defenseDetails.weaponId);
        fumbleRange = weapon.system.derived.baseFumbleRange;
        openRange = weapon.system.derived.baseOpenRollRange;
        const profiles = Object.values(weapon.system.attacks ?? {});
        const profile = defenseDetails.profileIndex === -1
            ? weaponProfiles(weapon,"defensive")[0].profile
            : profiles[defenseDetails.profileIndex];
        isPredetermined = profile?.properties?.predetermined?.bool ?? false;
        actionName = weapon.name;
        defenseDetails.note = profile?.properties?.note?.bool ? profile.chatNote : "";
        defenseName = defenseDetails.defLabel == "weaponBlock" ? `${profile?.name ?? "Standard Defense"} ${game.i18n.localize("abfalter.block")}` : `${profile?.name ?? "Standard Defense"} ${game.i18n.localize("abfalter.dodge")}`;
    } else {
        openRange = actor.system.rollRange.final;
        fumbleRange = actor.system.fumleRange.final;
        isPredetermined = defenseDetails.defenseType === "magic" && defenseDetails.isPredetermined === true;
        actionName = `${game.i18n.localize("abfalter." + defenseDetails.defenseType)}`;
        if (defenseDetails.defenseType == "unarmed") {
            defenseName = defenseDetails.defLabel == "unarmedBlock" ? `${game.i18n.localize("abfalter.unarmed")} ${game.i18n.localize("abfalter.block")}` : `${game.i18n.localize("abfalter.unarmed")} ${game.i18n.localize("abfalter.dodge")}`
        } else {
            defenseName = defenseDetails.defenseType == "magic" ? game.i18n.localize("abfalter.defMagicProj") : game.i18n.localize("abfalter.defPsyProj");
        }
    }

    if (defenseDetails.baseValue > 199 && fumbleRange > 1) {
        fumbleRange -= 1;
    }

    const rollResult = await createRoll(actor, defenseDetails.finalValue, openRange, fumbleRange, isPredetermined);
    defenseDetails.formula = `(${rollResult.rolledDice}) + ${defenseDetails.formula}`;
    defenseDetails.defTypeName = actionName; // Name of the weapon / magic / psychic.
    defenseDetails.label = defenseName; // Name of profile / defense type

    const armorType = [
        { tag: 'cut', name: game.i18n.localize('abfalter.cut'), atValue: actor.system.armor.body.aCutFinal },
        { tag: 'imp', name: game.i18n.localize('abfalter.imp'), atValue: actor.system.armor.body.aImpFinal },
        { tag: 'thr', name: game.i18n.localize('abfalter.thr'), atValue: actor.system.armor.body.aThrFinal },
        { tag: 'heat', name: game.i18n.localize('abfalter.heat'), atValue: actor.system.armor.body.aHeatFinal },
        { tag: 'cold', name: game.i18n.localize('abfalter.cold'), atValue: actor.system.armor.body.aColdFinal },
        { tag: 'ele', name: game.i18n.localize('abfalter.ele'), atValue: actor.system.armor.body.aEleFinal },
        { tag: 'ene', name: game.i18n.localize('abfalter.ene'), atValue: actor.system.armor.body.aEneFinal }
    ];
    const selectedTag = defenseDetails.selectedAT;
    let typesToShow = [];
    if (selectedTag === 'showAll') {
        typesToShow = armorType.filter(t => t.tag !== 'showAll');
    } else {
        typesToShow = armorType.filter(t => t.tag === selectedTag);
    }
    defenseDetails.selectedAT = typesToShow;

    const rollData = [];
    rollData[0] = {
        roll: rollResult.rolledDice, total: rollResult._total, doubles: rollResult.doubles, openRange: rollResult.openRange, fumbleLevel: rollResult.fumbleLevel,
        fumble: rollResult.fumble, explode: rollResult.explode, color: rollResult.color, formula: defenseDetails.formula, label: defenseDetails.label,
    };

    const basicInfo = rollHeader(actor, "def");

    const content = await foundry.applications.handlebars.renderTemplate(template, { 
        basicInfo,
        rollData,
        actor,
        defenseDetails
    });

    const chatData = {
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actor: actor }),
        sound: CONFIG.sounds.dice,
        content: content,
        rolls: [rollResult],
        flags: {            
            abfalter: {
                customChatHeaderCard: true,
                basicInfo: basicInfo,
                defenseDetails: defenseDetails,
                rollData: rollData,
                num: num
            } 
        }
    };

    const speakerMode = actor.system.rollRange.speaker; // "default" | "public" | "private"
    let rollMode;
    switch (speakerMode) {
        case "public":
            rollMode = "public";
            break;
        case "private":
            rollMode = "gm";
            break;
        default:
            rollMode = game.settings.get("core", "messageMode");
    }
    ChatMessage.applyMode(chatData, rollMode);
    await ChatMessage.create(chatData);
}

export async function defensiveContinuationRoll(msg) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/defensiveRoll.hbs";
    const continuationType = event.currentTarget.dataset.rollType;
    const rollFunction = {
        open: performOpenRoll,
        fumble: performFumbleRoll
    }[continuationType];
    if (!rollFunction) {
        throw new Error(
            `Unknown offensive continuation type: ${continuationType}`
        );
    }
    const { actor, num, rollData } = await rollFunction(msg);

    const content = await foundry.applications.handlebars.renderTemplate(template, {
        basicInfo: msg.flags.abfalter.basicInfo,
        rollData,
        actor,
        defenseDetails: msg.flags.abfalter.defenseDetails
    });

    await msg.update({
        content,
        "flags.abfalter.rollData": rollData,
        "flags.abfalter.num": num
    });
}



/** Handles psychic projections attacks post Potential Picked in chat
 * @param {Actor} actor - The actor using the weapon.
 * @param {string} matrixInfo - Has all values of matrix if complex.
 * @param {string} type - complex has matrix info | simple doesn't
 */
export async function matrixAttackDialogue({actor, matrixInfo}) {
    const template = "systems/abfalter/templates/dialogues/prompt/offensivePsychic.hbs";
    const isMagic = matrixInfo.type === "magic";
    let confirmed = false;
    let baseValue = isMagic ? spellProjectionValue(actor, matrixInfo.projection) : actor.system.toggles.psychicModuleStatus ? actor.system.pproj.atkModule : actor.system.pproj.finalOff;
    let bonusProj = Number(matrixInfo.projBonus) || 0;
    let adjustments;
    let finalValue = 0;
    let finalFormula = "";
    let ppSpent = 0;
    let selectedAimTarget = "";
    let isPrecision = isMagic ? matrixInfo.metaMagic?.accuracy === true : actor.system.autoCombat.precisionMatrix === true;
    const damageTypes = Array.isArray(matrixInfo.dmgTypeList) ? matrixInfo.dmgTypeList : [];
    const favoriteDamageType = matrixInfo.favDmgType ?? "";
    let selectedDmgType = damageTypes.includes(favoriteDamageType) ? favoriteDamageType : damageTypes[0] ?? "";
    if (damageTypes.length === 0) {
        ui.notifications.warn(game.i18n.localize("abfalter.noDamageType"));
        return;
    }
    const htmlContent = await foundry.applications.handlebars.renderTemplate(template, { isMagic });
    // Get Target Token & Prepare Combat Workflow
    let selectedTargetIds = Array.from(game.user.targets).filter(t => t?.actor).map(t => t.id);
    let targetHookId = null;

    const getCurrentSelectedTargetIds = () => {
        return Array.from(game.user.targets)
            .filter(t => t?.actor)
            .map(t => t.id);
    };
    const renderSelectedTargets = (htmlRoot) => {
        const targetListEl = htmlRoot.querySelector('#selectedTargetsList');
        if (!targetListEl) return;

        const tokens = selectedTargetIds
            .map(id => canvas.tokens?.get(id))
            .filter(Boolean);

        targetListEl.textContent = tokens.length
            ? tokens.map(t => t.name).join(", ")
            : game.i18n.localize("abfalter.none");
    };
    const syncSelectedTargets = (htmlRoot) => {
        selectedTargetIds = getCurrentSelectedTargetIds();
        renderSelectedTargets(htmlRoot);
        if (isMagic) {
            const rollButton = htmlRoot.querySelector('button[data-action="roll"]');
            if (rollButton) rollButton.disabled = selectedTargetIds.length === 0;
        }
    };
    const clearOptions = (el) => {
        if (el) el.innerHTML = "";
    };
    const appendOption = (el, { value, label, selected = false, dataset = {} }) => {
        if (!el) return;
        const option = document.createElement("option");
        option.value = String(value ?? "");
        option.textContent = label ?? "";
        if (selected) option.selected = true;

        for (const [key, val] of Object.entries(dataset)) {
            option.dataset[key] = String(val);
        }

        el.appendChild(option);
    };
    const updateRollButtonLabel = (dialog) => {
        const root = dialog.element;
        if (!root) return;

        const rollButton =
            root.querySelector('[data-action="roll"]') ||
            root.querySelector('button[data-action="roll"]');

        if (rollButton) {
            rollButton.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`;
            if (isMagic) rollButton.disabled = selectedTargetIds.length === 0;
        }

        //rollButton.disabled = isMatrixRoll && (potentialSpent < 10 || !selectedMatrixId);
    };
    const updateFinalValue = (html, dialog) => {
        const modifierValue = Number(html.querySelector('#modifierMod')?.value) || 0;
        const selectedModifier = Number(html.querySelector('#modifierSelect')?.value) || 0;
        const selectedPenalty = parseInt(html.querySelector('#directedAtkDropdown option:checked')?.dataset.penalty ?? 0, 10);
        if (isMagic && matrixInfo.metaMagic?.defined) {
            finalValue = matrixInfo.metaMagic.defined;
            finalFormula = definedProjectionFormula(finalValue);
            selectedAimTarget = "none";
            updateRollButtonLabel(dialog);
            return;
        }

        ppSpent = isMagic ? 0 : Number(html.querySelector('#ppDropdown')?.value) || 0;
        const ppBonus = isMagic ? 0 : ppSpent * actor.system.psySettings.projPPValueFinal;

        finalValue =
            baseValue +
            bonusProj +
            ppBonus +
            modifierValue +
            selectedPenalty +
            selectedModifier;

        finalFormula =
            `${baseValue}(${game.i18n.localize(isMagic ? "abfalter.mproj" : "abfalter.potential")}) + ` +
            (isMagic ? (bonusProj ? `${bonusProj}(Offensive Expertise) + ` : "") : `${bonusProj}(${game.i18n.localize("abfalter.matrixBonus")}) + ${ppBonus}(${game.i18n.localize("abfalter.pp")}) + `) +
            `${modifierValue}(${game.i18n.localize("abfalter.mod")}) + ` +
            `${selectedPenalty}(${game.i18n.localize("abfalter.aim")}) + ` +
            `${selectedModifier}(${game.i18n.localize("abfalter.action")})`;

        updateRollButtonLabel(dialog);
    };

    const dialog = new diceDialogV2({
        window: {
            title: `${actor.name} - ${isMagic ? matrixInfo.name : game.i18n.localize('abfalter.psyProj')}`
        },
        position: {
            width: 400,
        },
        content: htmlContent,
        classes: ["baseAbfalterV2"],
        buttons: [
            {
                action: "roll",
                label: `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`,
                default: true,
                callback: () => {
                    confirmed = true;
                    return "roll";
                }
            },
            {
                action: "cancel",
                label: game.i18n.localize('abfalter.dialogs.cancel'),
                callback: () => {
                    confirmed = false;
                    return "cancel";
                }
            }
        ],
        onRender: async (html, dialogInstance) => {
            const modifierInput = html.querySelector('#modifierMod');
            const modifierSelect = html.querySelector('#modifierSelect');
            const directedAtkDropdown = html.querySelector('#directedAtkDropdown');
            const precisionMatrixToggle = html.querySelector("#precisionMatrixToggle");
            const precisionModeLabel = html.querySelector("#precisionModeLabel");
            const atkInfo = html.querySelector("#atkInfo");
            adjustments = bindAttackModifiers(html);
            adjustments.setBase(matrixInfo);
            const ppDropdown = html.querySelector('#ppDropdown');
            const damageTypeDropdown = html.querySelector("#damageTypeDropdown");
            const ppMax = isMagic ? 0 : actor.system.psySettings.projMaxPPFinal;
            const availablePP = isMagic ? 0 : actor.system.psychicPoint.value;
            const directedAtk = [
                { tag: 'none', name: game.i18n.localize('abfalter.none'), penalty: 0 },
                { tag: 'head', name: game.i18n.localize('abfalter.head'), penalty: -60 },
                { tag: 'eye', name: game.i18n.localize('abfalter.eye'), penalty: -100 },
                { tag: 'neck', name: game.i18n.localize('abfalter.neck'), penalty: -80 },
                { tag: 'shoulder', name: game.i18n.localize('abfalter.shoulder'), penalty: -30 },
                { tag: 'arm', name: game.i18n.localize('abfalter.arm'), penalty: -20 },
                { tag: 'elbow', name: game.i18n.localize('abfalter.elbow'), penalty: -60 },
                { tag: 'wrist', name: game.i18n.localize('abfalter.wrist'), penalty: -40 },
                { tag: 'hand', name: game.i18n.localize('abfalter.hand'), penalty: -40 },
                { tag: 'heart', name: game.i18n.localize('abfalter.heart'), penalty: -60 },
                { tag: 'torso', name: game.i18n.localize('abfalter.torso'), penalty: -10 },
                { tag: 'abdomen', name: game.i18n.localize('abfalter.abdomen'), penalty: -20 },
                { tag: 'groin', name: game.i18n.localize('abfalter.groin'), penalty: -60 },
                { tag: 'thigh', name: game.i18n.localize('abfalter.thigh'), penalty: -20 },
                { tag: 'knee', name: game.i18n.localize('abfalter.knee'), penalty: -40 },
                { tag: 'calf', name: game.i18n.localize('abfalter.calf'), penalty: -10 },
                { tag: 'foot', name: game.i18n.localize('abfalter.foot'), penalty: -50 }
            ];

            const populatePPDropdown = () => {
                clearOptions(ppDropdown);
                const usablePP = Math.min(ppMax, availablePP);
                for (let i = 0; i <= usablePP; i++) {
                    appendOption(ppDropdown, {
                        value: i,
                        label: String(i),
                        selected: i === 0
                    });
                }
            };

            const populateModifierDropdown = () => {
                clearOptions(modifierSelect);
                for (let index = 0; index < 10; index++) {
                    const value = -25 * index;

                    appendOption(modifierSelect, {
                        value,
                        label: game.i18n.localize(`abfalter.activeAction${index + 1}`),
                        selected: index === 0
                    });
                }
            };

            const populateDirectedAtkDropdown = () => {
                clearOptions(directedAtkDropdown);

                const previousTarget = directedAtkDropdown?.value ?? selectedAimTarget ?? "none";
                directedAtk.forEach(part => {
                    let penalty = Number(part.penalty) || 0;
                    if (part.tag === "none") {
                        penalty = 0;
                    } else if (isPrecision) {
                        penalty = Math.floor(penalty / 2);
                    }

                    appendOption(directedAtkDropdown, {
                        value: part.tag,
                        label: `${part.name} (${penalty})`,
                        selected: part.tag === previousTarget,
                        dataset: { penalty }
                    });
                });

                if (directedAtkDropdown) {
                    const targetStillExists = Array.from(directedAtkDropdown.options).some(option => option.value === previousTarget);
                    directedAtkDropdown.value = targetStillExists ? previousTarget : "none";
                }
                selectedAimTarget = directedAtkDropdown?.value ?? "none";
            };

            const updatePrecisionToggleDisplay = () => {
                if (!precisionModeLabel) return;
                precisionModeLabel.textContent = game.i18n.localize(isPrecision ? "abfalter.precision" : "abfalter.regular");
                precisionMatrixToggle.classList.toggle("kiBought", isPrecision);
            };

            const populateDamageTypeDropdown = () => {
                clearOptions(damageTypeDropdown);
                if (!damageTypeDropdown) return;

                if (!damageTypes.length) {
                    appendOption(damageTypeDropdown, {
                        value: "",
                        label: game.i18n.localize("abfalter.none"),
                        selected: true
                    });

                    damageTypeDropdown.disabled = true;
                    selectedDmgType = "";
                    return;
                }

                damageTypeDropdown.disabled = false;

                for (const damageType of damageTypes) {
                    appendOption(damageTypeDropdown, {
                        value: damageType,
                        label: game.i18n.localize(`abfalter.${damageType}`),
                        selected: damageType === selectedDmgType
                    });
                }

                damageTypeDropdown.value = selectedDmgType;
            };

            const updateAtkInfo = () => {
                if (!atkInfo) return;

                const infoParts = [`Proj: ${baseValue}`];
                if (bonusProj !== 0) {
                    infoParts.push(`Proj Bonus: ${bonusProj}`);
                }
                if (matrixInfo.mechanics?.ignoresAT) infoParts.push(game.i18n.localize("abfalter.rollCard.ignoresArmor"));
                atkInfo.textContent = infoParts.join(" · ");
            };


            modifierInput?.addEventListener("input", () => { updateFinalValue(html, dialogInstance) });
            ppDropdown?.addEventListener("change", () => { updateFinalValue(html, dialogInstance) });
            modifierSelect?.addEventListener("change", () => { updateFinalValue(html, dialogInstance) });
            directedAtkDropdown?.addEventListener('change', (ev) => {
                selectedAimTarget = ev.currentTarget.value;
                updateFinalValue(html, dialogInstance);
            });
            damageTypeDropdown?.addEventListener("change", event => {
                selectedDmgType = event.currentTarget.value ?? "";
            });
            precisionMatrixToggle?.addEventListener("click", () => {
                isPrecision = !isPrecision;

                updatePrecisionToggleDisplay();
                populateDirectedAtkDropdown();
                updateFinalValue(html, dialogInstance);
            });

            populatePPDropdown();
            populateModifierDropdown();
            updatePrecisionToggleDisplay();
            populateDirectedAtkDropdown();
            populateDamageTypeDropdown();
            if (isMagic && matrixInfo.metaMagic?.defined) {
                for (const el of [modifierInput,modifierSelect,directedAtkDropdown]) if(el) el.disabled=true;
                directedAtkDropdown.value="none";
            }
            updateAtkInfo();
            updateFinalValue(html, dialogInstance);
            syncSelectedTargets(html);
            targetHookId = Hooks.on("targetToken", (user, token, targeted) => {
                if (user.id !== game.user.id) return;
                syncSelectedTargets(html);
            });
        },
        onClose: async (html) => {
            if (targetHookId !== null) {
                Hooks.off("targetToken", targetHookId);
                targetHookId = null;
            }
            if (isMagic) pendingSpellTargets.delete(matrixInfo.spellMessageId);
            if (!confirmed) return;
            if (isMagic) {
                selectedTargetIds = getCurrentSelectedTargetIds();
                if (!canResolveSpellCard(matrixInfo.spellMessageId, selectedTargetIds)) return;
            }

            if (!isMagic) await actor.update({
                "system.psychicPoint.value": Math.max(0, actor.system.psychicPoint.value - ppSpent),
                "system.autoCombat.precisionMatrix": isPrecision
            });


            const workflow = createAttackWorkflow(actor, selectedTargetIds);

            const attackDetails = {
                actionName: game.i18n.localize(isMagic ? "abfalter.magic" : "abfalter.psychic"),
                label: matrixInfo.name,

                attackType: isMagic ? "magic" : "psychic",
                deliveryType: "projection",

                base: baseValue,
                value: finalValue, 
                formula: finalFormula,
                ...adjustments.totals(),
                dmgType: selectedDmgType,
                target: selectedAimTarget,

                openRange: actor.system.rollRange.final,
                fumbleRange: actor.system.fumleRange.final,
                isPredetermined: isMagic && !!matrixInfo.metaMagic?.defined,

                ammoName: "",
                hasNote: false,
                note: ""
            };
            if (isMagic) {
                Object.assign(attackDetails, {
                    spellId: matrixInfo.spellId, spellGrade: matrixInfo.grade, metaMagic:matrixInfo.metaMagic,
                    isFired: matrixInfo.isFired, isInvisible: matrixInfo.isInvisible,
                    ...matrixInfo.mechanics
                });
                await resolveSpellCard(matrixInfo.spellMessageId, () => offensiveRoll({actor, attackDetails, workflow}));
            } else {
                await finishPotentialMatrixMessage(matrixInfo.potentialMsgId);
                await offensiveRoll({actor, attackDetails, workflow});
            }
        }
    });
    dialog.render({ force: true });
}

async function finishPotentialMatrixMessage(potentialMsgId) {
    const potentialMsg = game.messages.get(potentialMsgId);
    if (!potentialMsg) {
        console.warn(`Potential message ${potentialMsgId} could not be found.`);
        return;
    }

    const matrixResolution = foundry.utils.deepClone(potentialMsg.flags.abfalter.matrixResolution);
    matrixResolution.rollFinished = true;
    const template = "systems/abfalter/templates/dialogues/diceRolls/potentialMatrixRoll.hbs";
    const content =
        await foundry.applications.handlebars.renderTemplate(template, {
            basicInfo: potentialMsg.flags.abfalter.basicInfo,
            rollData: potentialMsg.flags.abfalter.rollData,
            matrixDetails: potentialMsg.flags.abfalter.matrixDetails,
            matrixResolution
        });
    await potentialMsg.update({
        content,
        "flags.abfalter.matrixResolution": matrixResolution
    });
}

const MATRIX_EFFECT_KEYS = [
    "effect20",
    "effect40",
    "effect80",
    "effect120",
    "effect140",
    "effect180",
    "effect240",
    "effect280",
    "effect320",
    "effect440"
];

function getMatrixResolutionData({matrixDetails, rollTotal, upcastAmount = 0}) {
    const total = Math.max(0, Number(rollTotal) || 0);
    const upcast = Math.max(0, Number(upcastAmount) || 0);
    const effects = MATRIX_EFFECT_KEYS.map(key => {
        const effect = matrixDetails[key];
        if (!effect) return null;

        return {
            key,
            title: effect.title,
            titleNum: Number(key.replace("effect", "")),
            description: effect.description,
            failure: effect.failure === true,
            fatigue: Number(effect.fatigue) || 0
        };
    }).filter(Boolean);

    const firstSuccessfulEffect = effects.find(effect => !effect.failure);
    let reachedIndex = -1;

    for (let i = 0; i < effects.length; i++) {
        if (total >= effects[i].titleNum) {
            reachedIndex = i;
        }
    }

    if (reachedIndex === -1) {
        const lowestEffect = effects[0];
        const failureLevel = firstSuccessfulEffect
            ? Math.max(0, firstSuccessfulEffect.titleNum - total)
            : 0;
        return {
            hasSuccessfulEffect: false,
            failed: true,
            failureLevel,
            fatigue: lowestEffect?.fatigue ?? 0,
            achievedEffect: lowestEffect,
            availableEffects: []
        };
    }

    const effectiveIndex = Math.min(reachedIndex + upcast, effects.length - 1);
    const availableEffects = effects
        .slice(0, effectiveIndex + 1)
        .filter(effect => !effect.failure)
        .map(effect => ({
            ...effect,
            roll: {
                label: effect.title,
                total: effect.titleNum,
                color: "normalRoll",
                formula: effect.description
            }
        }));

    const achievedEffect = effects[effectiveIndex];
    const failed = availableEffects.length === 0;
    const failureLevel = failed && firstSuccessfulEffect
        ? Math.max(0, firstSuccessfulEffect.titleNum - total)
        : 0;

    return {
        hasSuccessfulEffect: availableEffects.length > 0,
        failed,
        failureLevel,
        fatigue: availableEffects.length === 0 ? achievedEffect.fatigue : 0,
        achievedEffect,
        availableEffects,
        chosen: false
    };
}

/** All Potential Rolls & Their Projection
 * 
 */
export async function potentialDialogue({ actor, mode }) {
    const isMatrixRoll = mode === "matrix";

    const psychicMatrices = actor.items
        .filter(item => item.type === "psychicMatrix")
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(item => ({
            id: item.id,
            name: item.name,
            type: item.system.type ?? "",
            finalPot: Number(item.system.finalPot) || 0
    }));

    if (isMatrixRoll && !psychicMatrices.length) {
        ui.notifications.warn(`${actor.name} has no psychic matrices.`);
        return;
    }

    const categories = [
        {
            value: "all",
            label: game.i18n.localize("abfalter.all")
        },
        {
            value: "basic",
            label: game.i18n.localize("abfalter.basic")
        },
        {
            value: "effect",
            label: game.i18n.localize("abfalter.effect")
        },
        {
            value: "attack",
            label: game.i18n.localize("abfalter.attack")
        },
        {
            value: "shield",
            label: game.i18n.localize("abfalter.shield")
        }
    ];

    const maximumPotential = Number(actor.system.ppotential?.final) || 0;
    const combat = game.combat;
    const remainingPotential = combat?.getRemainingPsychicPotential ? await combat.getRemainingPsychicPotential(actor) : maximumPotential;

    const template = "systems/abfalter/templates/dialogues/prompt/psychicMatrixPot.hbs";
    const htmlContent = await foundry.applications.handlebars.renderTemplate(template, {
        categories,
        matrices: psychicMatrices,
        maximumPotential,
        remainingPotential,
        isMatrixRoll
    });

    let confirmed = false;
    const preferredMatrixId = actor.system.autoCombat.prefMatrix ?? "";
    const preferredMatrixExists = psychicMatrices.some(matrix => matrix.id === preferredMatrixId);
    let selectedMatrixId = isMatrixRoll 
        ? preferredMatrixExists
            ? preferredMatrixId
            : psychicMatrices[0]?.id ?? null
        : null;
    let isInitialMatrixPopulation = true;
    let createShield = true;
    let maintainShield = true;

    let potentialSpent = isMatrixRoll ? remainingPotential >= 10 ? remainingPotential : 0 : 0;
    let baseValue  = isMatrixRoll ? potentialSpent : maximumPotential;
    let matrixBonus = isMatrixRoll ? psychicMatrices[0]?.finalPot ?? 0 : 0;
    let finalValue = baseValue + matrixBonus;
    let finalFormula = "";
    let ppSpent = 0;

    const clearOptions = (el) => {
        if (el) el.innerHTML = "";
    };
    const appendOption = (el, { value, label, selected = false, dataset = {} }) => {
        if (!el) return;
        const option = document.createElement("option");
        option.value = String(value ?? "");
        option.textContent = label ?? "";
        if (selected) option.selected = true;

        for (const [key, val] of Object.entries(dataset)) {
            option.dataset[key] = String(val);
        }

        el.appendChild(option);
    };
    const updateRollButtonLabel = (dialog) => {
        const root = dialog.element;
        if (!root) return;

        const rollButton =
            root.querySelector('[data-action="roll"]') ||
            root.querySelector('button[data-action="roll"]');

        if (rollButton) {
            rollButton.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`;
        }

        rollButton.disabled = isMatrixRoll && (potentialSpent < 10 || !selectedMatrixId);
    };
    const updateFinalValue = (html, dialog) => {
        const modifierValue = Number(html.querySelector('#modifierMod')?.value) || 0;
        const selectedModifier = Number(html.querySelector('#modifierSelect')?.value) || 0;
        ppSpent = Number(html.querySelector('#ppDropdown')?.value) || 0;
        baseValue = isMatrixRoll ? potentialSpent : maximumPotential;

        finalValue =
            baseValue +
            matrixBonus +
            (ppSpent * actor.system.psySettings.potPPValueFinal) +
            modifierValue +
            selectedModifier;

        const formulaParts = [
            `${baseValue}(${game.i18n.localize("abfalter.potential")})`
        ];
        if (isMatrixRoll) {
            formulaParts.push(`${matrixBonus}(${game.i18n.localize("abfalter.matrixBonus")})`);
        }
        formulaParts.push(
            `${ppSpent * actor.system.psySettings.potPPValueFinal}(${game.i18n.localize("abfalter.pp")})`,
            `${modifierValue}(${game.i18n.localize("abfalter.mod")})`,
            `${selectedModifier}(${game.i18n.localize("abfalter.action")})`
        );

        finalFormula = formulaParts.join(" + ");

        updateRollButtonLabel(dialog);
    };
    const dialog = new diceDialogV2({
        window: { title: `${actor.name} — ${game.i18n.localize( "abfalter.rollPotential" )}` },
        position: { width: 400 },
        content: htmlContent,
        classes: ["baseAbfalterV2"],
        buttons: [
            {
                action: "roll",
                label: `${game.i18n.localize("abfalter.dialogs.rollPotential")}: ${finalValue}`,
                default: true,
                callback: () => {
                    confirmed = true;
                    return "roll";
                }
            },
            {
                action: "cancel",
                label: game.i18n.localize( "abfalter.dialogs.cancel" ),
                callback: () => {
                    confirmed = false;
                    return "cancel";
                }
            }
        ],
        onRender: async (html, dialogInstance) => {
            const categorySelect = html.querySelector("#psychicMatrixCategory");
            const matrixSelect = html.querySelector("#psychicMatrixSelection");
            const emptyMessage = html.querySelector("#psychicMatrixEmptyMessage");
            const modifierInput = html.querySelector('#modifierMod');
            const modifierSelect = html.querySelector('#modifierSelect');
            const ppDropdown = html.querySelector('#ppDropdown');
            const potentialInput = html.querySelector("#potentialUsed");
            const maximumPotentialDisplay = html.querySelector("#maximumPotential");
            const remainingPotentialDisplay = html.querySelector("#remainingPotential");
            const bonusPotentialDisplay = html.querySelector("#bonusPotential");
            const bonusMatrixDisplay = html.querySelector("#bonusPotMatrix");
            const createShieldRow = html.querySelector("#matrixCreateShieldRow");
            const maintainShieldRow = html.querySelector("#matrixMaintainShieldRow");
            const createShieldInput = html.querySelector("#matrixCreateShield");
            const maintainShieldInput = html.querySelector("#matrixMaintainShield");
            createShieldInput?.addEventListener("change", () => { createShield = createShieldInput.checked; });
            maintainShieldInput?.addEventListener("change", () => { maintainShield = maintainShieldInput.checked; });
            const ppMax = actor.system.psySettings.potMaxPPFinal;
            const availablePP = actor.system.psychicPoint.value;

            const populatePPDropdown = () => {
                clearOptions(ppDropdown);
                const usablePP = Math.min(ppMax, availablePP);
                for (let i = 0; i <= usablePP; i++) {
                    appendOption(ppDropdown, {
                        value: i,
                        label: String(i),
                        selected: i === 0
                    });
                }
            };

            const populateModifierDropdown = () => {
                clearOptions(modifierSelect);
                for (let index = 0; index < 10; index++) {
                    const value = -25 * index;

                    appendOption(modifierSelect, {
                        value,
                        label: game.i18n.localize(`abfalter.activeAction${index + 1}`),
                        selected: index === 0
                    });
                }
            };

            const getFilteredMatrices = category => {
                if (category === "all") {
                    return psychicMatrices;
                }
                return psychicMatrices.filter(matrix => matrix.type === category);
            };

            const getSelectedMatrix = () => {
                return psychicMatrices.find(
                    matrix => matrix.id === selectedMatrixId
                ) ?? null;
            };

            const updatePotentialDisplay = () => {
                if (potentialInput) { 
                    potentialInput.value = String(potentialSpent);
                }
                if (maximumPotentialDisplay) {
                    maximumPotentialDisplay.textContent = String(maximumPotential);
                }
                if (remainingPotentialDisplay) {
                    remainingPotentialDisplay.textContent = String(remainingPotential);
                }
                updateFinalValue(
                    html,
                    dialogInstance
                );
            };

            const adjustPotential = change => {
                const minimum = remainingPotential >= 10 ? 10 : 0;
                potentialSpent = Math.clamp(
                    potentialSpent + change,
                    minimum,
                    remainingPotential
                );
                updatePotentialDisplay();
            };

            const updateMatrixBonus = () => {
                const selectedMatrix = getSelectedMatrix();
                matrixBonus = Number(selectedMatrix?.finalPot) || 0;
                const matrix = actor.items.get(selectedMatrixId);
                const isShield = selectedMatrix?.type === "shield";
                if (createShieldRow) createShieldRow.style.display = isShield ? "" : "none";
                if (maintainShieldRow) maintainShieldRow.style.display = isShield && matrix?.system.maint === "Yes" ? "" : "none";

                if (bonusMatrixDisplay) { 
                    bonusMatrixDisplay.value = matrixBonus;
                }

                updateFinalValue(
                    html,
                    dialogInstance
                );
            };

            const updateMatrixOptions = () => {
                if (!isMatrixRoll || !matrixSelect) return;

                const selectedCategory = categorySelect?.value ?? "all";
                const filteredMatrices = getFilteredMatrices(selectedCategory);

                matrixSelect.replaceChildren();

                for (const matrix of filteredMatrices) {
                    const option = document.createElement("option");
                    option.value = matrix.id;
                    option.textContent = matrix.name;
                    matrixSelect.append(option);
                }

                const hasMatrices = filteredMatrices.length > 0;

                matrixSelect.disabled = !hasMatrices;

                if (emptyMessage) {
                    emptyMessage.hidden = hasMatrices;
                }

                if (!hasMatrices) {
                    selectedMatrixId = null;
                } else if (
                    isInitialMatrixPopulation &&
                    filteredMatrices.some(matrix => matrix.id === preferredMatrixId)
                ) {
                    selectedMatrixId = preferredMatrixId;
                } else {
                    selectedMatrixId = filteredMatrices[0].id;
                }

                if (selectedMatrixId) {
                    matrixSelect.value = selectedMatrixId;
                }

                isInitialMatrixPopulation = false;
                updateMatrixBonus();
            };

            /*
             * Potential adjustment buttons:
             * -100, -10, -5, +5, +10, +100
             */
            html.querySelectorAll("[data-potential-change]").forEach(button => {
                button.addEventListener( "click", () => {
                        const change =
                            Number(
                                button.dataset
                                    .potentialChange
                            ) || 0;

                        adjustPotential(change);
                    }
                );
            });

            /*
            * Potential set buttons:
            * Min / Max
            */
            html.querySelectorAll("[data-potential-set]").forEach(button => {
                button.addEventListener("click", () => {
                        switch (button.dataset.potentialSet) {
                            case "min":
                                potentialSpent = remainingPotential >= 10 ? 10 : 0;
                                break;
                            case "max":
                                potentialSpent = remainingPotential;
                                break;
                        }
                        updatePotentialDisplay();
                    }
                );
            });


            categorySelect?.addEventListener("change", updateMatrixOptions);
            matrixSelect?.addEventListener("change", event => {
                selectedMatrixId = event.currentTarget.value || null;
                updateMatrixBonus();
            });
            modifierInput?.addEventListener("input", () => { updateFinalValue(html, dialogInstance) });
            ppDropdown?.addEventListener("change", () => { updateFinalValue(html, dialogInstance) });
            modifierSelect?.addEventListener("change", () => { updateFinalValue(html, dialogInstance) });

            populatePPDropdown();
            populateModifierDropdown();
            if (isMatrixRoll) {
                updatePotentialDisplay();
                updateMatrixOptions();
            } else {
                updateFinalValue(html, dialogInstance);
            }
        },
        onClose: async () => {
            if (!confirmed) return;
            // Error Checking
            let selectedMatrix = null;
            if (isMatrixRoll) {
                if (!selectedMatrixId) {
                    ui.notifications.warn(game.i18n.localize("abfalter.dialogs.noPsychicMatrixSelected" ));
                    return;
                }
                selectedMatrix = actor.items.get(selectedMatrixId);
                if (!selectedMatrix) {
                    ui.notifications.error("The selected psychic matrix could not be found.");
                    return;
                }
                if (potentialSpent < 10) {
                    ui.notifications.warn( game.i18n.localize("abfalter.minimumPsychicPotential"));
                    return;
                }
                /* Validate the remaining Potential again.
                * This protects against two open dialogs spending the same resource.
                */
                if (
                    combat?.getRemainingPsychicPotential
                ) {
                    const currentRemaining = await combat.getRemainingPsychicPotential(actor);
                    if (potentialSpent > currentRemaining) {
                        ui.notifications.warn(game.i18n.localize("abfalter.insufficientPsychicPotential"));
                        return;
                    }
                    await combat.spendPsychicPotential(actor, potentialSpent);
                }
                await actor.update({"system.autoCombat.prefMatrix": selectedMatrix.id});
            }

            // Remove free PP used
            await actor.update({ 
                "system.psychicPoint.value": Math.max(0, actor.system.psychicPoint.value - ppSpent)
            });

            /** Redirect to rollPotential
             *  Storing type and more for chat card resolution
             */
            let rollDetails = {
                label: `${game.i18n.localize("abfalter.potential")}`,
                finalValue: finalValue,
                formula: finalFormula,
            }
            if (isMatrixRoll) {
                let potString = `${game.i18n.localize("abfalter.potentiaUsed")} ${potentialSpent} / ${remainingPotential}`
                let rollType = "complex"
                let matrixDetails = {
                    matrixId: selectedMatrix.id,
                    actorUuid: actor.uuid,
                    name: selectedMatrix.name,
                    tag: selectedMatrix.system.descTag,
                    desc: selectedMatrix.system.description,
                    type: selectedMatrix.system.type,
                    createShield: selectedMatrix.system.type === "shield" && createShield,
                    maintainShield: selectedMatrix.system.type === "shield" && selectedMatrix.system.maint === "Yes" && maintainShield,
                    img: selectedMatrix.img,
                    resolved: false,
                    potInfo: potString
                }
                await potentialRoll({actor, rollDetails, matrixDetails, rollType: "complex"})
            } else {
                await potentialRoll({actor, rollDetails, matrixDetails: null, rollType: "simple"})
            }

        }
    });

    dialog.render({ force: true });
}

async function potentialRoll({actor, rollDetails, matrixDetails, rollType}) {
    const isMatrixRoll = rollType === "complex";
    const template = isMatrixRoll
        ? "systems/abfalter/templates/dialogues/diceRolls/potentialMatrixRoll.hbs"
        : "systems/abfalter/templates/dialogues/diceRolls/potentialRoll.hbs";
    let fumbleRange = actor.system.fumleRange.final; 
    let openRange = actor.system.rollRange.final; 
    let basePotential = actor.system.ppotential.final
    let isPredetermined = false;
    let num = 0;

    if (basePotential > 199 && fumbleRange > 1) {
        fumbleRange -= 1;
    }

    const rollResult = await createRoll(actor, rollDetails.finalValue, openRange, fumbleRange, isPredetermined);
    rollDetails.formula = `(${rollResult.rolledDice}) + ${rollDetails.formula}`;

    const rollData = [
        {
            roll: rollResult.rolledDice, 
            total: rollResult._total, 
            doubles: rollResult.doubles, 
            openRange: rollResult.openRange, 
            fumbleLevel: rollResult.fumbleLevel,
            fumble: rollResult.fumble, 
            explode: rollResult.explode, 
            color: rollResult.color, 
            formula: rollDetails.formula, 
            label: rollDetails.label
        }
    ];
    let matrixResolution = null;

    if (isMatrixRoll && matrixDetails) {
        const matrix = actor.items.get(matrixDetails.matrixId);
        matrixDetails.resolved = !rollResult.explode && !rollResult.fumble;
        if (matrixDetails.resolved) {
            matrixResolution = getMatrixResolutionData({
                matrixDetails: matrix.system.matrixDetails,
                rollTotal: rollResult.total,
                upcastAmount: matrix.system.upcastAmountFinal
            });
        }
    }

    const basicInfo = rollHeader(actor, isMatrixRoll ? "matrix" : "potential");

    const content = await foundry.applications.handlebars.renderTemplate(template, {
        matrixResolution, 
        matrixDetails,
        basicInfo,
        rollData,
        actor,
    });

    const chatData = {
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actor: actor }),
        sound: CONFIG.sounds.dice,
        content: content,
        rolls: [rollResult],
        flags: {            
            abfalter: {
                customChatHeaderCard: true,
                basicInfo: basicInfo,
                matrixDetails,
                rollData: rollData,
                num: num,
                potentialType: rollType,
                matrixResolution
            } 
        }
    };

    const speakerMode = actor.system.rollRange.speaker; // "default" | "public" | "private"
    let rollMode;
    switch (speakerMode) {
        case "public":
            rollMode = "public";
            break;
        case "private":
            rollMode = "gm";
            break;
        default:
            rollMode = game.settings.get("core", "messageMode");
    }
    ChatMessage.applyMode(chatData, rollMode);
    await ChatMessage.create(chatData);
}

export async function potentialContinuationRollFunction(msg, html, event) {
    const isMatrixRoll = msg.flags.abfalter.potentialType === "complex";
    const template = isMatrixRoll
        ? "systems/abfalter/templates/dialogues/diceRolls/potentialMatrixRoll.hbs"
        : "systems/abfalter/templates/dialogues/diceRolls/potentialRoll.hbs";

    const continuationType = event.currentTarget.dataset.rollType;
    const rollFunction = {
        open: performOpenRoll,
        fumble: performFumbleRoll
    }[continuationType];
    if (!rollFunction) {
        throw new Error(`Unknown potential continuation type: ${continuationType}`);
    }
    const { actor, num, rollData } = await rollFunction(msg);

    const matrixDetails = msg.flags.abfalter.matrixDetails ?? null;
    let matrixResolution = null;

    if (isMatrixRoll && matrixDetails) {
        const currentRoll = rollData[num];
        const rollActor = ChatMessage.getSpeakerActor(msg.speaker) ?? actor;
        const matrix = rollActor?.items.get(matrixDetails.matrixId);

        matrixDetails.resolved = !rollData[num].explode && !rollData[num].fumble;

        if (matrixDetails.resolved) {
            matrixResolution = getMatrixResolutionData({
                matrixDetails: matrix.system.matrixDetails,
                rollTotal: currentRoll.total,
                upcastAmount: matrix.system.upcastAmountFinal
            });
        }
    }

    const content = await foundry.applications.handlebars.renderTemplate(template, {
        basicInfo: msg.flags.abfalter.basicInfo,
        rollData,
        actor,
        matrixDetails,
        matrixResolution
    });

    await msg.update({
        content,
        "flags.abfalter.matrixDetails": matrixDetails,
        "flags.abfalter.matrixResolution": matrixResolution,
        "flags.abfalter.rollData": rollData,
        "flags.abfalter.num": num,
    });
}

/** General Psychic Projection Dialog
 * 
 */
export async function psychicProjectionDialogue({ actor, value } = {}) {
    if (!actor) return;
    const template = "systems/abfalter/templates/dialogues/prompt/psychicProjection.hbs";
    const content = await foundry.applications.handlebars.renderTemplate(template);
    const baseValue = Number(actor.system.toggles?.psychicModuleStatus
        ? actor.system.pproj?.atkModule
        : actor.system.pproj?.finalOff) || Number(value) || 0;
    const maximumPP = Math.max(0, Math.floor(Number(actor.system.psySettings?.projMaxPPFinal) || 0));
    const ppBonus = Number(actor.system.psySettings?.projPPValueFinal) || 0;
    let projectionMode = "generic";
    let chosenMatrixId = "";
    let chosenLevel = null;
    let chosenDamageType = "";
    let adjustments;
    let ppSpent = 0;
    let actionModifier = 0;
    let manualModifier = 0;
    let finalValue = baseValue;
    let confirmed = false;
    let targetHookId = null;

    const thresholds = [20, 40, 80, 120, 140, 180, 240, 280, 320, 440];
    const matrices = actor.items
        .filter(item => item.type === "psychicMatrix" &&
            ["attack", "effect"].includes(String(item.system.type).toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name));
    const showEl = (el) => {
        if (el) el.style.display = "";
    };
    const hideEl = (el) => {
        if (el) el.style.display = "none";
    };
        const getLevels = matrix => {
        if (!matrix) return [];

        return thresholds.flatMap(level => {
            const key = `effect${level}`;
            const effect = matrix.system.matrixDetails?.[key];

            if (!effect || effect.failure === true) return [];

            return [{
                level,
                key,
                title: effect.title || String(level),
                effect
            }];
        });
    };
    const getEffect = () => {
        const matrix = getMatrix();
        const selection = getLevels(matrix)
            .find(row => row.level === Number(chosenLevel));

        if (!selection) return null;

        const { effect } = selection;
        const type = String(matrix.system.type).toLowerCase();
        const enabledTypes = (flags, uppercase = true) =>
            Object.entries(flags ?? {})
                .filter(([, enabled]) => enabled === true)
                .map(([key]) => uppercase ? key.toUpperCase() : key.toLowerCase());
        return {
            matrixId: matrix.id,
            matrixName: matrix.name,
            matrixType: type,
            level: selection.level,
            title: selection.title,
            description: effect.description ?? "",
            projBonus: Number(effect.projAdditional ?? 0) +
                (type === "effect" ? Number(matrix.system.effectAddProjFinal ?? 0) : 0),
            dmg: Number(effect.dmgValueFinal ?? effect.dmgValue ?? 0),
            atPen: Number(effect.atPenFinal ?? effect.atPen ?? 0),
            damageTypes: enabledTypes(effect.dmgType),
            resValue: Number(effect.resValueFinal ?? effect.resValue ?? 0),
            resistanceTypes: enabledTypes(effect.resType, false),
            useAT: Boolean(matrix.system.effectUseAT ?? matrix.system.useAT ?? false),
            atLabel: matrix.system.effectWhichAT,
            resOnFailedProj: matrix.system.effectFailedProj === true,
            failedProjResBonus: Number(matrix.system.effectFailedBonus) || 0,
            useImmunity: matrix.system.effectImmunities === true,
            immunityType: matrix.system.effectImmuType ?? "",
            infoLine: effect.infoLine ?? ""
        };
    };
    const getMatrix = () => matrices.find(matrix =>
        matrix.id === chosenMatrixId && String(matrix.system.type).toLowerCase() === projectionMode
    ) ?? null;
    const readNumber = (root, id) => Number(root.querySelector(id)?.value) || 0;
    const chooseOption = (select, value, label) => {
        const option = document.createElement("option");
        option.value = String(value);
        option.textContent = String(label);
        select.appendChild(option);
    };
    const refresh = (root, dialog, levelsChanged = false) => {
        const matrix = getMatrix();
        root.querySelector("#projectionMatrixRow").style.display = projectionMode === "generic" ? "none" : "flex";
        const matrixInfo = root.querySelector("#projectionMatrixInfo");
        projectionMode === "generic" ? hideEl(matrixInfo) : showEl(matrixInfo);
        const levelRow = root.querySelector("#projectionLevelRow");
        const levelSelect = root.querySelector("#projectionLevel");
        levelRow.style.display = matrix ? "flex" : "none";
        if (levelsChanged) {
            levelSelect.replaceChildren();
            const levels = getLevels(matrix);
            for (const { level, title } of levels) {
                chooseOption(levelSelect, level, title === String(level) ? title : `${level} — ${game.i18n.localize(`abfalter.${title}`)}`);
            }
            chosenLevel = levels[0]?.level ?? null;
            if (chosenLevel !== null) levelSelect.value = String(chosenLevel);
        }
        const selectedEffect = getEffect();
        adjustments.setBase(selectedEffect?.matrixType === "attack" ? selectedEffect : null);
        const damageSelect = root.querySelector("#projectionDamageType");
        const damageRow = root.querySelector("#projectionDamageTypeRow");
        const activeTypes = selectedEffect?.matrixType === "attack" ? selectedEffect.damageTypes : [];
        damageRow.style.display = activeTypes.length > 1 ? "grid" : "none";
        damageSelect.replaceChildren();
        for (const type of activeTypes) {
            chooseOption(damageSelect, type, game.i18n.localize(`abfalter.${type.toLowerCase()}`));
        }
        if (!activeTypes.includes(chosenDamageType)) chosenDamageType = activeTypes[0] ?? "";
        if (chosenDamageType) damageSelect.value = chosenDamageType;

        ppSpent = readNumber(root, "#projectionPP");
        actionModifier = readNumber(root, "#projectionAction");
        manualModifier = readNumber(root, "#projectionMod");
        finalValue = baseValue + (selectedEffect?.projBonus ?? 0) + ppSpent * ppBonus + actionModifier + manualModifier;
        const parts = [];
        if (selectedEffect) {
            if (selectedEffect.infoLine) parts.push(selectedEffect.infoLine);
        }
        root.querySelector("#projectionMatrixInfo").textContent = parts.join(" · ");
        const selectedTargets = Array.from(game.user.targets).filter(t => t?.actor);
        root.querySelector("#projectionTargetSummary").textContent =
            `${game.i18n.localize("abfalter.targets")}: ${selectedTargets.length ? selectedTargets.map(t => t.name).join(", ") : game.i18n.localize("abfalter.none")}`;
        const button = dialog.element?.querySelector('[data-action="roll"]');
        if (button) {
            button.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`;
            button.disabled = projectionMode !== "generic" && !selectedEffect;
        }
    };
    const dialog = new diceDialogV2({
        window: { title: `${actor.name} — ${game.i18n.localize("abfalter.psyProj")}` },
        position: { width: 430 },
        classes: ["baseAbfalterV2"],
        content,
        buttons: [
            { action: "roll", label: game.i18n.localize("abfalter.dialogs.roll"), default: true,
                callback: () => { confirmed = true; return "roll"; } },
            { action: "cancel", label: game.i18n.localize("abfalter.dialogs.cancel"),
                callback: () => { confirmed = false; return "cancel"; } }
        ],
        onRender: (root, dialogInstance) => {
            adjustments = bindAttackModifiers(root);
            const modeSelect = root.querySelector("#projectionMode");
            const matrixSelect = root.querySelector("#projectionMatrix");
            const populateMatrices = () => {
                matrixSelect.replaceChildren();
                const eligible = matrices.filter(matrix => String(matrix.system.type).toLowerCase() === projectionMode);
                for (const matrix of eligible) chooseOption(matrixSelect, matrix.id, matrix.name);
                chosenMatrixId = eligible[0]?.id ?? "";
                matrixSelect.value = chosenMatrixId;
            };
            modeSelect.addEventListener("change", () => {
                projectionMode = modeSelect.value;
                chosenDamageType = "";
                populateMatrices();
                refresh(root, dialogInstance, true);
            });
            populateMatrices();
            const ppSelect = root.querySelector("#projectionPP");
            const usablePP = Math.min(maximumPP, Math.max(0, Math.floor(Number(actor.system.psychicPoint?.value) || 0)));
            for (let i = 0; i <= usablePP; i++) chooseOption(ppSelect, i, i);
            const actionSelect = root.querySelector("#projectionAction");
            for (let i = 0; i < 10; i++) chooseOption(actionSelect, -25 * i, game.i18n.localize(`abfalter.activeAction${i + 1}`));
            matrixSelect.addEventListener("change", () => {
                chosenMatrixId = matrixSelect.value;
                chosenDamageType = "";
                refresh(root, dialogInstance, true);
            });
            root.querySelector("#projectionLevel").addEventListener("change", event => {
                chosenLevel = Number(event.currentTarget.value);
                chosenDamageType = "";
                refresh(root, dialogInstance);
            });
            root.querySelector("#projectionDamageType").addEventListener("change", event => {
                chosenDamageType = event.currentTarget.value;
            });
            for (const selector of ["#projectionPP", "#projectionAction", "#projectionMod"]) {
                const field = root.querySelector(selector);
                field.addEventListener(field.tagName === "INPUT" ? "input" : "change", () => refresh(root, dialogInstance));
            }
            refresh(root, dialogInstance, true);
            targetHookId = Hooks.on("targetToken", user => {
                if (user.id === game.user.id) refresh(root, dialogInstance);
            });
        },
        onClose: async (root) => {
            if (targetHookId !== null) {
                Hooks.off("targetToken", targetHookId);
                targetHookId = null;
            }
            if (!confirmed) return;
            // Always recompute from current fields before committing resources.
            if (root) {
                projectionMode = root.querySelector("#projectionMode")?.value ?? "generic";
                chosenMatrixId = projectionMode === "generic" ? "" : root.querySelector("#projectionMatrix")?.value ?? "";
                chosenLevel = Number(root.querySelector("#projectionLevel")?.value) || null;
                ppSpent = readNumber(root, "#projectionPP");
                actionModifier = readNumber(root, "#projectionAction");
                manualModifier = readNumber(root, "#projectionMod");
                chosenDamageType = root.querySelector("#projectionDamageType")?.value || chosenDamageType;
            }
            const matrix = getMatrix();
            const chosen = matrix ? getEffect() : null;
            if (projectionMode !== "generic" && !chosen) {
                ui.notifications.warn("Select a successful matrix level before rolling.");
                return;
            }
            if (ppSpent > Number(actor.system.psychicPoint?.value ?? 0)) {
                ui.notifications.warn(game.i18n.localize("abfalter.insufficientPsychicPotential"));
                return;
            }
            if (chosen?.matrixType === "effect" && !chosen.resistanceTypes.length) {
                ui.notifications.warn("The selected effect has no resistance type configured.");
                return;
            }
            finalValue = baseValue + (chosen?.projBonus ?? 0) + ppSpent * ppBonus + actionModifier + manualModifier;
            const formula = [
                `${baseValue}(${game.i18n.localize("abfalter.pproj")})`,
                `${chosen?.projBonus ?? 0}(${game.i18n.localize("abfalter.projBonus")})`,
                `${ppSpent * ppBonus}(${game.i18n.localize("abfalter.pp")})`,
                `${actionModifier}(${game.i18n.localize("abfalter.action")})`,
                `${manualModifier}(${game.i18n.localize("abfalter.mod")})`
            ].join(" + ");
            const label = chosen ? `${chosen.matrixName} (${chosen.level})` : game.i18n.localize("abfalter.genericProjection");
            await psychicProjectionRoll({
                actor, chosen, chosenDamageType, baseValue, finalValue, formula, label, ppSpent, modifiers: adjustments.modifiers()
            });
        }
    });
    return dialog.render({ force: true });
}

/** Execute an already-configured psychic projection.
 * Generic -> seconary roll; 
 * Attack -> offensive roll.
 * Effect -> seconary roll.
 */
async function psychicProjectionRoll({actor, chosen, chosenDamageType, baseValue, finalValue, formula, label, ppSpent, modifiers}) {
    const common = {
        base: baseValue, value: finalValue, formula, label,
        openRange: actor.system.rollRange.final,
        fumbleRange: actor.system.fumleRange.final,
        isPredetermined: false,
        matrixId: chosen?.matrixId ?? null,
        matrixLevel: chosen?.level ?? null
    };
    if (ppSpent) {
        await actor.update({"system.psychicPoint.value": Number(actor.system.psychicPoint.value) - ppSpent});
    }
    if (!chosen) {
        // A generic projection has no matrix and must not create an attack workflow.
        return secondaryRoll({actor, secondaryDetails: {
            baseValue, finalValue, formula, label, typeName: "psychicProjection",
            matrixId: null, matrixLevel: null
        }});
    }

    const workflow = createAttackWorkflow(actor,
        Array.from(game.user.targets).filter(token => token?.actor).map(token => token.id));
    if (chosen.matrixType === "attack") {
        return offensiveRoll({actor, workflow, attackDetails: {
            ...common,
            actionName: game.i18n.localize("abfalter.psychic"),
            attackType: "psychic", deliveryType: "projection",
            ...attackTotals(chosen, modifiers),
            dmgType: chosenDamageType || chosen.damageTypes[0] || "ENE",
            target: "none", ammoName: "", hasNote: false, note: ""
        }});
    }
    return effectRoll({actor, workflow, effectDetails: {
        ...common,
        actionName: game.i18n.localize("abfalter.psychic"),
        effectType: "psychic", useProj: true,
        resValue: chosen.resValue, resTypeList: chosen.resistanceTypes,
        useAT: chosen.useAT, atLabel: chosen.atLabel, isFired: false, isInvisible: false,
        description: chosen.description, resOnFailedProj: chosen.resOnFailedProj,
        failedProjResBonus: chosen.failedProjResBonus, useImmunity: chosen.useImmunity,
        immunityType: chosen.immunityType,
    }});
}



// Spell casting posts a snapshot of the selected grade before any target rolls.
// Attack and Effect use the same resolution dialogs as psychic matrices.
const pendingSpellTargets = new Set();
const resolvingSpellCards = new Set();
const castingSpellActors = new Set();
const spellCastingModes = ["regular", "innate", "unrestricted"];

function spellProjectionValue(actor, projection) {
    const {mproj, toggles} = actor.system;
    if (String(projection).toLowerCase() === "defensive") {
        return Number(toggles.magicDefModule ? (toggles.magicDodgeModule ? mproj.dodModule : mproj.defModule) : mproj.finalDefensive) || 0;
    }
    return Number(toggles.magicAtkModule ? mproj.atkModule : mproj.finalOffensive) || 0;
}


function spellGradeLabel(key) {
    return game.i18n.localize(key === "intermediate" ? "abfalter.spellCastGradeIntermediate" : `abfalter.${key}`);
}

function spellCastData(item, gradeKey) {
    const system = item.system;
    const grade = system[gradeKey];
    const type = system.rollType ?? "basic";
    const number = value => Number(value) || 0;
    const enabled = values => Object.entries(values ?? {}).filter(([,value]) => value).map(([key]) => key);
    const dmgTypeList = enabled(grade.dmgType).map(key => key.toUpperCase());
    const resTypeList = enabled(grade.resType);
    return {
        spellId: item.id, name: item.name, img: item.img, grade: gradeKey,
        gradeLabel: spellGradeLabel(gradeKey), type, typeLabel: game.i18n.localize(`abfalter.${type}`),
        path: system.path, level: system.level, classification: system.type, action: system.action,
        projection: system.projection, description: system.description, gradeDescription: grade.rollDesc,
        intReq: number(grade.intReq), zeonCost: number(grade.zeonCost), maint: number(grade.maint), maintType: system.maintType,
        dmg: number(grade.dmgValueFinal ?? grade.dmgValue), atPen: number(grade.atPenFinal ?? grade.atPen), dmgTypeList,
        resValue: number(grade.resValueFinal ?? grade.resValue), resTypeList,
        shield: number(grade.shieldValueFinal ?? grade.shieldValue),
        heal: number(grade.healValueFinal ?? grade.healValue), healingMode: system.mechanics?.healingMode ?? "fixed",
        healingPercent: number(grade.mechanics?.healingPercent),
        useProj: system.effectUseProj === true, useAT: system.effectUseAT === true, atLabel: system.effectWhichAT,
        resistanceATMultiplier: number(grade.mechanics?.resistanceATMultiplier),
        isFired: system.isFired === true, isInvisible: system.isInvisible === true,
        mechanics: {
            canDamageEnergy: system.mechanics?.canDamageEnergy !== false,
            canClash: system.mechanics?.canClash !== false,
            ignoresAT: system.mechanics?.ignoresAT === true,
            automaticCritical: system.mechanics?.automaticCritical === true,
            criticalBonus: number(grade.mechanics?.criticalBonus),
            impact: system.mechanics?.impact === true,
            impactStrength: number(grade.mechanics?.impactStrength),
            trapping: system.mechanics?.trapping === true,
            trappingStrength: number(grade.mechanics?.trappingStrength),
            trappingFortitude: number(grade.mechanics?.trappingFortitude)
        },
        isAttack: type === "attack", isEffect: type === "effect", isShield: type === "shield", isHealing: type === "healing",
        requiresTargets: ["attack", "effect", "healing"].includes(type), resolved: false
    };
}

function spellCastSummary(data) {
    const l = key => game.i18n.localize(`abfalter.${key}`);
    const locTypes = types => types.map(l).join(", ");
    const defined = data.metaMagic?.defined ? ` · Defined Magic Projection: ${data.metaMagic.defined} (${data.metaMagic.definedCost} Zeon)` : "";
    switch (data.type) {
        case "attack": return `${l("damage")}: ${data.dmg} ${locTypes(data.dmgTypeList)} · ${l("atPen")}: ${data.mechanics.ignoresAT ? "—" : data.atPen}${data.metaMagic?.offense ? ` · +${data.metaMagic.offense} Projection` : ""}${data.metaMagic?.accuracy ? " · Mystic Accuracy" : ""}${data.metaMagic?.energy ? " · Energy Control" : ""}${defined}`;
        case "effect": return `${l("resistance")}: ${data.resValue} · ${locTypes(data.resTypeList)} · ${l("mproj")}: ${data.useProj ? data.projection : l("none")}${data.metaMagic?.pierce ? ` · Pierce Resistances +${data.metaMagic.pierce}/50%` : ""}${defined}`;
        case "shield": return `${l("shield")} LP: ${data.shield}`;
        case "healing": return `${l("healing")}: ${data.healingMode === "missingLPPercent" ? `${data.healingPercent}% missing LP` : `${data.heal} LP`}`;
        default: return "";
    }
}

function spellCastingResources(actor) {
    const {maccu, zeon, stats} = actor.system;
    return {
        accumulated: Math.max(0, Number(maccu.actual) || 0),
        zeon: Math.max(0, Number(zeon.value) || 0),
        maxZeon: Math.max(0, Number(zeon.max) || 0),
        intelligence: (Number(stats.Intelligence.final) || 0) + Number(metaMagicRanks(actor).maximize),
        unlimited: metaMagicRanks(actor).unlimited,
        innate: Math.max(0, Number(zeon.minnateFinal) || 0)
    };
}

function spellGradeAvailable(item, gradeKey, mode, resources) {
    const grade = item?.system?.[gradeKey];
    if (!grade || !spellGrades.includes(gradeKey) || !spellCastingModes.includes(mode)) return false;
    if (mode === "unrestricted") return true;
    const cost = Number(grade.zeonCost);
    if (!Number.isFinite(cost) || cost < 0) return false;
    const intReq = Number(grade.intReq);
    if (!Number.isFinite(intReq) || intReq > resources.intelligence) return false;
    if (mode === "innate") return cost <= resources.innate;
    return cost <= resources.accumulated && cost <= resources.zeon;
}

function spellCastingCost(mode, cost, resources, extra = 0, definedCost = 0) {
    return metaMagicCastCost(mode, cost, extra, resources, definedCost);
}

function spellResourceWarning(cost) {
    return (cost?.shortages ?? []).map(({key, missing}) =>
        game.i18n.format("abfalter.spellCastInsufficient", {
            resource: game.i18n.localize(`abfalter.${key}`), missing
        })
    ).join("\n");
}

function applySpellMetaMagic(data, choice) {
    data.metaMagic = choice;
    data.atPen += choice.penetration;
    data.mechanics.canDamageEnergy ||= choice.energy;
    return data;
}

function spellCastingModeLabel(mode) {
    return game.i18n.localize(`abfalter.spellCastMode_${mode}`);
}

export async function castSpellDialogue({actor}) {
    const ownedSpells = () => actor.items.filter(item => item.type === "spell").sort((a,b) => a.name.localeCompare(b.name, undefined, {numeric:true}));
    if (!ownedSpells().length) {
        ui.notifications.warn(game.i18n.localize("abfalter.spellCastNoOwnedSpells"));
        return;
    }
    const categories = ["all", "basic", "attack", "shield", "healing", "effect"].map(value => ({value, label: game.i18n.localize(`abfalter.${value}`)}));
    const modes = spellCastingModes.map(value => ({value, label:spellCastingModeLabel(value)}));
    const template = "systems/abfalter/templates/dialogues/prompt/castSpell.hbs";
    const htmlContent = await foundry.applications.handlebars.renderTemplate(template, {
        categories, modes
    });
    let selected = null;
    let confirmed = false;
    let renderSelection = null;
    let maintainSpell = true;
    let createShield = true;
    const dialog = new diceDialogV2({
        window: {title: `${actor.name} - ${game.i18n.localize("abfalter.castSpells")}`},
        position: {width: 440}, content: htmlContent, classes: ["baseAbfalterV2"],
        buttons: [
            {action:"cast", label:game.i18n.localize("abfalter.cast"), default:true, callback: () => {confirmed = !!selected; return "cast";}},
            {action:"cancel", label:game.i18n.localize("abfalter.dialogs.cancel"), callback: () => {confirmed = false; return "cancel";}}
        ],
        onRender: (html, dialogInstance) => {
            const mode = html.querySelector("#spellCastMode");
            const category = html.querySelector("#spellCastCategory");
            const spell = html.querySelector("#spellCastSelection");
            const grade = html.querySelector("#spellCastGrade");
            const maintain = html.querySelector("#spellCastMaintain");
            const maintainRow = html.querySelector("#spellCastMaintainRow");
            const shieldToggle = html.querySelector("#spellCastCreateShield");
            const shieldRow = html.querySelector("#spellCastCreateShieldRow");
            if (!spellCastingModes.includes(mode.value)) mode.value = "regular";
            const setText = (id, text) => {const el = html.querySelector(`#${id}`); if (el) el.textContent = text ?? "";};
            const replaceOptions = (select, entries, previous) => {
                select.replaceChildren();
                for (const {value, label} of entries) {
                    const option = document.createElement("option");
                    option.value = value;
                    option.textContent = label;
                    select.appendChild(option);
                }
                if (entries.some(entry => entry.value === previous)) select.value = previous;
                else if (entries.length) select.value = entries[0].value;
                select.disabled = !entries.length;
            };
            let metaControls;
            const update = () => {
                const resources = spellCastingResources(actor);
                const item = actor.items.get(spell.value);
                selected = item?.type === "spell" && spellGradeAvailable(item, grade.value, mode.value, resources) ? {id:item.id, grade:grade.value, mode:mode.value} : null;
                renderSelection = {category:category.value, id:spell.value, grade:grade.value, mode:mode.value};
                const data = selected ? spellCastData(item, grade.value) : null;
                const meta = metaControls.show(data);
                const cost = data ? spellCastingCost(mode.value, Math.max(0, data.zeonCost), resources, metaMagicExtra(meta), meta.definedCost) : null;
                const canMaintain = Boolean(data && spellMaintenanceData(data));
                maintainRow.hidden = !canMaintain;
                maintainRow.style.display = canMaintain ? "" : "none";
                maintain.disabled = !canMaintain;
                const canCreateShield = Boolean(data?.isShield && data.shield > 0);
                shieldRow.hidden = !canCreateShield;
                shieldRow.style.display = canCreateShield ? "" : "none";
                shieldToggle.disabled = !canCreateShield;
                if (selected) {
                    selected.meta = meta;
                    selected.maintain = canMaintain && maintainSpell;
                    selected.createShield = canCreateShield && createShield;
                }
                if (data) applySpellMetaMagic(data, meta);
                if (cost && !cost.allowed) selected = null;
                const l = key => game.i18n.localize(`abfalter.${key}`);
                const summary = data ? spellCastSummary({...data, metaMagic: null}) : l("spellCastNoEligible");
                const description = data?.gradeDescription?.trim() ?? "";
                const inlineDescription = !summary && description.length <= 100 && !description.includes("\n");
                setText("spellCastMechanics", inlineDescription ? description : summary);
                setText("spellCastDescription", inlineDescription || description === summary ? "" : description);
                setText("spellCastMaintenance", canMaintain ? `(${data.maint} ${l("zeon")} / ${l(data.maintType.toLowerCase())})` : "");

                const balance = (current, spent) => spent > 0 ? `${current} \u2192 ${current - spent}` : "";
                setText("spellCastAccumulated", cost?.allowed ? balance(resources.accumulated, cost.accumulationSpent) : "");
                setText("spellCastZeon", cost?.allowed ? balance(resources.zeon, cost.zeonSpent) : "");
                setText("spellCastRefund", cost?.allowed && cost.refund ? `(${l("spellCastRefund")} +${cost.refund})` : "");
                setText("spellCastWarning", spellResourceWarning(cost));
                const rollButton = dialogInstance.element.querySelector('button[data-action="cast"]');
                if (rollButton) {
                    rollButton.disabled = !selected;
                    rollButton.textContent = `${game.i18n.localize("abfalter.cast")}${cost?.allowed && cost.zeonSpent ? `: ${cost.zeonSpent} ${l("zeon")}` : ""}`;
                }
            };
            const filterGrades = (previous = grade.value) => {
                const resources = spellCastingResources(actor);
                const item = actor.items.get(spell.value);
                replaceOptions(grade, spellGrades.filter(key => spellGradeAvailable(item, key, mode.value, resources)).map(value => ({value, label:spellGradeLabel(value)})), previous);
                update();
            };
            const filter = (previous = spell.value, previousGrade = grade.value) => {
                const resources = spellCastingResources(actor);
                const eligible = ownedSpells().filter(item => (category.value === "all" || (item.system.rollType ?? "basic") === category.value) && spellGrades.some(key => spellGradeAvailable(item, key, mode.value, resources)));
                replaceOptions(spell, eligible.map(item => ({value:item.id, label:item.name})), previous);
                filterGrades(previousGrade);
            };
            metaControls = createMetaMagicControls(html, actor, html.querySelector("#spellCastResourcePreview"), update);
            mode.addEventListener("change", () => filter());
            category.addEventListener("change", () => filter());
            spell.addEventListener("change", () => filterGrades());
            grade.addEventListener("change", update);
            bindSpellToggle(maintain, maintainSpell, active => { maintainSpell = active; update(); });
            bindSpellToggle(shieldToggle, createShield, active => { createShield = active; update(); });
            if (renderSelection) {
                mode.value = renderSelection.mode;
                category.value = renderSelection.category;
                filter(renderSelection.id, renderSelection.grade);
            } else filter();
        },
        onClose: async () => {
            if (!confirmed || !selected) return;
            const choice = selected;
            confirmed = false;
            if (castingSpellActors.has(actor.uuid)) {
                ui.notifications.warn(game.i18n.localize("abfalter.spellCastBusy"));
                return;
            }
            castingSpellActors.add(actor.uuid);
            try {
                // Recheck the current item and resources, not the values shown when the dialog opened.
                const item = actor.items.get(choice.id);
                const resources = spellCastingResources(actor);
                if (item?.type !== "spell" || !spellGradeAvailable(item, choice.grade, choice.mode, resources)) {
                    ui.notifications.warn(game.i18n.localize("abfalter.spellCastRequirementsChanged"));
                    return;
                }
                const data = spellCastData(item, choice.grade);
                const meta = metaMagicSelection(actor, data, choice.meta);
                if (Object.keys(meta).some(key=>meta[key]!==choice.meta[key])) {ui.notifications.warn("Meta-Magic requirements changed.");return;}
                const cost = spellCastingCost(choice.mode, Math.max(0, data.zeonCost), resources, metaMagicExtra(meta), meta.definedCost);
                if (!cost.allowed) {ui.notifications.warn(spellResourceWarning(cost)); return;}
                applySpellMetaMagic(data, meta);
                data.metaMagicCost = metaMagicExtra(meta) + meta.definedCost;
                data.zeonRefund = cost.refund;
                data.totalZeonCost = cost.total;
                data.castMode = choice.mode;
                data.castModeLabel = spellCastingModeLabel(choice.mode);
                data.zeonSpent = cost.zeonSpent;
                data.accumulationSpent = cost.accumulationSpent;
                data.summary = spellCastSummary(data);
                data.actorUuid = actor.uuid;
                data.sceneId = canvas.scene?.id ?? null;
                const maintenance = choice.maintain ? spellMaintenanceData(data) : null;
                if (choice.maintain && !maintenance) {
                    ui.notifications.warn(game.i18n.localize("abfalter.spellCastRequirementsChanged"));
                    return;
                }
                if (choice.createShield && (!data.isShield || data.shield <= 0)) {
                    ui.notifications.warn(game.i18n.localize("abfalter.spellCastRequirementsChanged"));
                    return;
                }
                const paths = Object.keys(cost.update);
                let maintenanceItem, shieldItem;
                if (paths.length) await actor.update(cost.update);
                try {
                    if (maintenance) {
                        [maintenanceItem] = await actor.createEmbeddedDocuments("Item", [maintenance]);
                        if (!maintenanceItem) throw new Error("Maintenance item was not created.");
                        data.maintenanceCreated = true;
                    }
                    if (choice.createShield) {
                        shieldItem = await createSupernaturalShield(actor, {
                            name: data.name, img: data.img, sourceType: "magic",
                            maintenanceId: maintenanceItem?.id ?? "", lp: data.shield,
                            description: [data.description, data.gradeDescription].filter(Boolean).join("\n")
                        });
                        data.shieldCreated = true;
                        data.shieldItemId = shieldItem.id;
                    }
                    if (!await spellCastingRoll({actor, data})) throw new Error("Spell casting message was not created.");
                } catch (error) {
                    if (shieldItem) {
                        try {await actor.deleteEmbeddedDocuments("Item", [shieldItem.id], {abfalterShieldSync: true});}
                        catch (cleanupError) {console.error("Abfalter | Shield rollback failed", cleanupError);}
                    }
                    if (maintenanceItem) {
                        try {await actor.deleteEmbeddedDocuments("Item", [maintenanceItem.id], {abfalterShieldSync: true});}
                        catch (cleanupError) {console.error("Abfalter | Maintenance rollback failed", cleanupError);}
                    }
                    // Restore spent resources only if they still match this cast's update.
                    const current = spellCastingResources(actor);
                    if (paths.length && (!cost.zeonSpent || current.zeon === cost.update["system.zeon.value"]) && (!cost.accumulationSpent || current.accumulated === cost.update["system.maccu.actual"])) {
                        const restore = {};
                        if (cost.zeonSpent) restore["system.zeon.value"] = resources.zeon;
                        if (cost.accumulationSpent) restore["system.maccu.actual"] = resources.accumulated;
                        await actor.update(restore);
                    }
                    throw error;
                }
                const preferences = metaMagicPreferenceUpdate(actor, meta, data);
                if (Object.keys(preferences).length) await actor.update(preferences);
            } catch (error) {
                console.error("Abfalter | Spell casting failed", error);
                ui.notifications.error(game.i18n.localize("abfalter.spellCastFailed"));
            } finally {
                castingSpellActors.delete(actor.uuid);
            }
        }
    });
    dialog.render({force:true});
}

/** Cast the selected spell grade to chat. Target resolution is a separate action. */
async function spellCastingRoll({actor, data}) {
    const basicInfo = rollHeader(actor, "spell");
    const content = await renderSpellCastCard({basicInfo, spellCast:data});
    const chatData = {user:game.user.id, speaker:ChatMessage.getSpeaker({actor}), content,
        flags:{abfalter:{customChatHeaderCard:true, basicInfo, spellCast:data}}};
    const mode = actor.system.rollRange.speaker;
    ChatMessage.applyMode(chatData, mode === "public" ? "public" : mode === "private" ? "gm" : game.settings.get("core", "messageMode"));
    return ChatMessage.create(chatData);
}

function renderSpellCastCard(data) {
    return foundry.applications.handlebars.renderTemplate("systems/abfalter/templates/dialogues/diceRolls/spellCast.hbs", data);
}

function canResolveSpellCard(messageId, targets) {
    const msg = game.messages.get(messageId);
    if (!msg || (!msg.isAuthor && !game.user.isGM) || msg.flags.abfalter.spellCast?.resolved || resolvingSpellCards.has(messageId)) return false;
    if (!targets.length) {
        ui.notifications.warn(game.i18n.localize("abfalter.spellCastNoTargets"));
        return false;
    }
    if (msg.flags.abfalter.spellCast.sceneId && msg.flags.abfalter.spellCast.sceneId !== canvas.scene?.id) {
        ui.notifications.warn(game.i18n.localize("abfalter.spellCastWrongScene"));
        return false;
    }
    return true;
}

async function resolveSpellCard(messageId, resolve) {
    const msg = game.messages.get(messageId);
    if (!msg || msg.flags.abfalter.spellCast?.resolved || resolvingSpellCards.has(messageId)) return;
    resolvingSpellCards.add(messageId);
    try {
        await resolve();
        const spellCast = {...msg.flags.abfalter.spellCast, resolved:true};
        const content = await renderSpellCastCard({...msg.flags.abfalter, spellCast});
        await msg.update({content, "flags.abfalter.spellCast.resolved":true});
    } finally {
        resolvingSpellCards.delete(messageId);
    }
}

export async function spellTargetDialogue(msg, html, ev) {
    ev.preventDefault();
    const data = msg.flags?.abfalter?.spellCast;
    if (!data?.requiresTargets || data.resolved || (!msg.isAuthor && !game.user.isGM) || pendingSpellTargets.has(msg.id) || resolvingSpellCards.has(msg.id)) return;
    if (data.sceneId && data.sceneId !== canvas.scene?.id) {
        ui.notifications.warn(game.i18n.localize("abfalter.spellCastWrongScene"));
        return;
    }
    pendingSpellTargets.add(msg.id);
    try {
        const actor = data.actorUuid ? await fromUuid(data.actorUuid) : ChatMessage.getSpeakerActor(msg.speaker);
        if (!actor?.isOwner) {
            ui.notifications.warn(game.i18n.localize("abfalter.spellCastUnavailable"));
            pendingSpellTargets.delete(msg.id);
            return;
        }
        if (data.isAttack && !data.dmgTypeList?.length || data.isEffect && !data.resTypeList?.length) {
            ui.notifications.warn(game.i18n.localize(data.isAttack ? "abfalter.noDamageType" : "abfalter.noResistanceType"));
            pendingSpellTargets.delete(msg.id);
            return;
        }
        const info = {...data, name:`${data.name} (${data.gradeLabel})`, type:"magic", projBonus:data.metaMagic?.offense ?? 0,
            spellMessageId:msg.id, resOnFailedProj:false, failedProjResBonus:0, useImmunity:false, immunityType:""};
        if (data.isAttack) await matrixAttackDialogue({actor, matrixInfo:info});
        else if (data.isEffect) await effectProjDialogue({actor, effectInfo:info});
        else if (data.isHealing) await healingTargetDialogue({actor, message:msg, data});
    } catch (error) {
        pendingSpellTargets.delete(msg.id);
        console.error("Abfalter spell targeting failed", error);
        ui.notifications.error(String(error.message ?? error));
    }
}


/** Select healing recipients; a separate GM card applies the actual LP restoration. */
async function healingTargetDialogue({actor, message, data}) {
    const l = key => game.i18n.localize(`abfalter.${key}`);
    const content = await foundry.applications.handlebars.renderTemplate("systems/abfalter/templates/dialogues/prompt/healingTargets.hbs", {
        name: data.name, gradeLabel: data.gradeLabel, summary: spellCastSummary(data)
    });
    let targetHookId = null;
    let chosen = null;
    const dialog = new diceDialogV2({
        window: {title: `${actor.name} - ${l("healing")}`}, position: {width: 400},
        classes: ["baseAbfalterV2"], content,
        buttons: [
            {action:"heal", label:l("healingSubmitTargets"), default:true, callback: () => {
                chosen = healingTargets(game.user.targets); return "heal";
            }},
            {action:"cancel", label:l("dialogs.cancel"), callback: () => {chosen = null; return "cancel";}}
        ],
        onRender: (html, instance) => {
            const update = () => {
                const targets = healingTargets(game.user.targets);
                html.querySelector("#healingTargetList").textContent = targets.map(t => t.name).join(", ") || l("none");
                const button = instance.element.querySelector('button[data-action="heal"]');
                if (button) button.disabled = !targets.length;
            };
            if (targetHookId !== null) Hooks.off("targetToken", targetHookId);
            targetHookId = Hooks.on("targetToken", user => {if (user.id === game.user.id) update();});
            update();
        },
        onClose: async () => {
            if (targetHookId !== null) Hooks.off("targetToken", targetHookId);
            try {
                if (!chosen || !canResolveSpellCard(message.id, chosen)) return;
                await resolveSpellCard(message.id, () => createHealingResolutionMessage({
                    actor, targets:chosen, sourceName:`${data.name} (${data.gradeLabel})`, sourceMessageId:message.id,
                    mode:data.healingMode, amount:data.healingMode === "missingLPPercent" ? data.healingPercent : data.heal
                }));
            } catch (error) {
                console.error("Abfalter | Healing target submission failed", error);
                ui.notifications.error(l("healingResolutionFailed"));
            } finally {
                pendingSpellTargets.delete(message.id);
            }
        }
    });
    dialog.render({force:true});
}

/** Offensive Magic Projection. This resolves a roll, not a new resource-consuming cast. */
const magicAimPenalties = {none:0,head:-60,eye:-100,neck:-80,shoulder:-30,arm:-20,elbow:-60,wrist:-40,hand:-40,heart:-60,torso:-10,abdomen:-20,groin:-60,thigh:-20,knee:-40,calf:-10,foot:-50};
export async function magicProjectionDialogue({actor, value} = {}) {
    if (!actor) return;
    const template = "systems/abfalter/templates/dialogues/prompt/magicProjection.hbs";
    const content = await foundry.applications.handlebars.renderTemplate(template);
    const l = key => game.i18n.localize(`abfalter.${key}`);
    const getBase = () => {
        const base = Number(actor.system.toggles?.magicAtkModule ? actor.system.mproj?.atkModule : actor.system.mproj?.finalOffensive);
        return Number.isFinite(base) ? base : Number(value) || 0;
    };
    const getTargets = () => Array.from(game.user.targets).filter(token => token?.actor);
    const getSpells = mode => actor.items.filter(item => item.type === "spell" && item.system.rollType === mode)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric:true}));
    const replaceOptions = (select, entries, previous = select.value) => {
        select.replaceChildren();
        for (const {value, label} of entries) {
            const option = document.createElement("option");
            option.value = String(value);
            option.textContent = String(label);
            select.appendChild(option);
        }
        select.value = entries.some(entry => String(entry.value) === previous) ? previous : String(entries[0]?.value ?? "");
        select.disabled = !entries.length;
    };
    let selected = null;
    let confirmed = false;
    let targetHookId = null;
    let renderSelection = null;
    let metaControls;
    let adjustments;
    const readSelection = root => {
        const mode = root.querySelector("#projectionMode").value;
        const spellId = root.querySelector("#projectionSpell").value;
        const grade = root.querySelector("#projectionGrade").value;
        const item = actor.items.get(spellId);
        const data = mode !== "generic" && item?.type === "spell" && item.system.rollType === mode && spellGrades.includes(grade) && item.system[grade]
            ? spellCastData(item, grade) : null;
        const useProjection = mode !== "effect" || data?.useProj === true;
        const baseValue = getBase();
        const action = Number(root.querySelector("#projectionAction").value) || 0;
        const modifier = Number(root.querySelector("#projectionMod").value) || 0;
        const metaData = mode === "generic" ? {isGenericProjection:true} : data;
        const meta = metaControls?.get(metaData) ?? metaMagicSelection(actor,metaData);
        const aim = meta.defined ? "none" : root.querySelector("#magicProjectionAim")?.value ?? "none";
        const aimPenalty = data?.isAttack ? (meta.accuracy ? Math.floor((magicAimPenalties[aim] ?? 0)/2) : magicAimPenalties[aim] ?? 0) : 0;
        return {mode, spellId, grade, data, useProjection, baseValue, action, modifier, meta, aim, aimPenalty,
            modifiers: adjustments.modifiers(),
            damageType: root.querySelector("#projectionDamageType").value,
            finalValue: useProjection ? (meta.defined || baseValue + action + modifier + meta.offense + aimPenalty) : 0};
    };
    const valid = selection => {
        if (selection.mode === "generic") return selection.meta.definedCost<=spellCastingResources(actor).zeon;
        const data = selection.data;
        if (!data || !getTargets().length || metaMagicExtra(selection.meta)+selection.meta.definedCost>spellCastingResources(actor).zeon) return false;
        return selection.mode === "attack" ? data.dmgTypeList.includes(selection.damageType)
            : selection.mode === "effect" && data.resTypeList.length > 0;
    };
    const dialog = new diceDialogV2({
        window: {title: `${actor.name} — ${l("mproj")}`},
        position: {width:430}, classes:["baseAbfalterV2"], content,
        buttons: [
            {action:"roll", label:l("dialogs.roll"), default:true, callback: () => {confirmed = true; return "roll";}},
            {action:"cancel", label:l("dialogs.cancel"), callback: () => {confirmed = false; return "cancel";}}
        ],
        onRender: (root, dialogInstance) => {
            if (targetHookId !== null) Hooks.off("targetToken", targetHookId);
            adjustments = bindAttackModifiers(root, renderSelection?.modifiers);
            const mode = root.querySelector("#projectionMode");
            const spell = root.querySelector("#projectionSpell");
            const grade = root.querySelector("#projectionGrade");
            const damage = root.querySelector("#projectionDamageType");
            const action = root.querySelector("#projectionAction");
            const modifier = root.querySelector("#projectionMod");
            const show = (selector, visible, display = "") => {root.querySelector(selector).style.display = visible ? display : "none";};
            const refresh = () => {
                const current = readSelection(root);
                metaControls.show(current.mode === "generic" ? {isGenericProjection:true} : current.data);
                action.disabled=modifier.disabled=aim.disabled=!!current.meta.defined;
                aimRow.hidden = !current.data?.isAttack;
                aimRow.style.display = current.data?.isAttack ? "" : "none";
                for (const opt of aim.options) {const penalty=magicAimPenalties[opt.value];opt.textContent=`${l(opt.value)} (${current.meta.accuracy?Math.floor(penalty/2):penalty})`;}
                const data = current.data;
                const types = data?.isAttack ? data.dmgTypeList : [];
                replaceOptions(damage, types.map(value => ({value, label:l(value.toLowerCase())})));
                selected = readSelection(root);
                renderSelection = selected;
                show("#projectionSpellRow", mode.value !== "generic", "flex");
                show("#projectionGradeRow", mode.value !== "generic" && !!spell.value, "flex");
                show("#projectionDamageTypeRow", types.length > 1, "flex");
                show("#projectionSpellInfo", mode.value !== "generic");
                show("#projectionModifiers", selected.useProjection);
                const preview = data && applySpellMetaMagic({...data, mechanics:{...data.mechanics}}, selected.meta);
                adjustments.setBase(preview?.isAttack ? preview : null);
                root.querySelector("#projectionSpellInfo").textContent = preview
                    ? (preview.isAttack ? l("base") + " · " : "") + spellCastSummary(preview)
                    : l("magicProjectionNoSpell");
                root.querySelector("#projectionTargetSummary").textContent = `${l("targets")}: ${getTargets().map(token => token.name).join(", ") || l("none")}`;
                const button = dialogInstance.element.querySelector('[data-action="roll"]');
                if (button) {
                    button.textContent = selected.useProjection ? `${l("dialogs.roll")}: ${selected.finalValue}` : l("dialogs.roll");
                    button.disabled = !valid(selected);
                }
            };
            const populateGrades = (previous = grade.value) => {
                const item = actor.items.get(spell.value);
                const grades = item ? spellGrades.filter(key => item.system[key]) : [];
                replaceOptions(grade, grades.map(value => ({value, label:spellGradeLabel(value)})), previous);
                refresh();
            };
            const populateSpells = (previous = spell.value, previousGrade = grade.value) => {
                const spells = mode.value === "generic" ? [] : getSpells(mode.value);
                replaceOptions(spell, spells.map(item => ({value:item.id, label:item.name})), previous);
                populateGrades(previousGrade);
            };
            const aimRow=document.createElement("label"), aimLabel=document.createElement("span"), aim=document.createElement("select");
            aim.id="magicProjectionAim";aimLabel.textContent=l("aim");aimRow.append(aimLabel,aim);
            for(const [value,penalty] of Object.entries(magicAimPenalties)){const option=document.createElement("option");option.value=value;option.textContent=`${l(value)} (${penalty})`;aim.append(option);}
            root.querySelector("#projectionModifiers").append(aimRow);
            metaControls=createMetaMagicControls(root,actor,root.querySelector("#projectionTargetSummary"),refresh);
            aim.addEventListener("change",refresh);
            const previous = renderSelection;
            aim.value=previous?.aim??"none";
            replaceOptions(action, Array.from({length:10}, (_, i) => ({value:-25*i, label:l(`activeAction${i+1}`)})), String(previous?.action ?? 0));
            modifier.value = String(previous?.modifier ?? 0);
            mode.value = previous?.mode ?? "generic";
            mode.addEventListener("change", () => populateSpells());
            spell.addEventListener("change", () => populateGrades());
            grade.addEventListener("change", refresh);
            damage.addEventListener("change", refresh);
            action.addEventListener("change", refresh);
            modifier.addEventListener("input", refresh);
            populateSpells(previous?.spellId, previous?.grade);
            if (previous?.damageType && selected?.data?.dmgTypeList.includes(previous.damageType)) {
                damage.value = previous.damageType;
                refresh();
            }
            targetHookId = Hooks.on("targetToken", user => {if (user.id === game.user.id) refresh();});
        },
        onClose: async root => {
            if (targetHookId !== null) {Hooks.off("targetToken", targetHookId); targetHookId = null;}
            if (!confirmed) return;
            confirmed = false;
            const choice = root ? readSelection(root) : selected;
            if (!choice || !valid(choice)) {
                ui.notifications.warn(l(!getTargets().length ? "spellCastNoTargets" : "magicProjectionNoSpell"));
                return;
            }
            await magicProjectionRoll({actor, choice, targetIds:getTargets().map(token => token.id)});
        }
    });
    return dialog.render({force:true});
}

/** Generic projection uses the secondary roll; spell projection shares combat/effect resolution. */
async function magicProjectionRoll({actor, choice, targetIds}) {
    const {data, baseValue, finalValue, action, modifier, damageType, useProjection, meta, aim, aimPenalty} = choice;
    const l = key => game.i18n.localize(`abfalter.${key}`);
    const formula = meta?.defined ? definedProjectionFormula(meta.defined) : useProjection ? `${baseValue}(${l("mproj")}) + ${action}(${l("action")}) + ${modifier}(${l("mod")})${meta?.offense?` + ${meta.offense}(Offensive Expertise)`:""}${aimPenalty?` + ${aimPenalty}(${l("aim")})`:""}` : "";
    const label = data ? `${data.name} (${data.gradeLabel})` : l("genericProjection");
    const current = metaMagicSelection(actor,data ?? {isGenericProjection:true},meta);
    if (Object.keys(current).some(key=>current[key]!==meta[key]) || metaMagicExtra(current)+current.definedCost>spellCastingResources(actor).zeon) {ui.notifications.warn("Meta-Magic requirements changed.");return;}
    const extra=metaMagicExtra(current)+current.definedCost;
    const update=metaMagicPreferenceUpdate(actor,current,data);
    if(extra) update["system.zeon.value"]=spellCastingResources(actor).zeon-extra;
    if(Object.keys(update).length) await actor.update(update);
    if (!data) return secondaryRoll({actor, secondaryDetails:{baseValue, finalValue, formula, label, typeName:"magicProjection", isPredetermined:!!current.defined}});
    applySpellMetaMagic(data,current);
    const common = {actionName:l("magic"), label, base:baseValue, value:finalValue, formula,
        openRange:actor.system.rollRange.final, fumbleRange:actor.system.fumleRange.final, isPredetermined:!!current.defined,
        spellId:data.spellId, spellGrade:data.grade, isFired:data.isFired, isInvisible:data.isInvisible};
    const workflow = createAttackWorkflow(actor, targetIds);
    if (data.isAttack) return offensiveRoll({actor, workflow, attackDetails:{...common,
        attackType:"magic", deliveryType:"projection", ...attackTotals(data, choice.modifiers), dmgType:damageType,
        target:aim??"none", metaMagic:current, ammoName:"", hasNote:false, note:"", ...data.mechanics}});
    return effectRoll({actor, workflow, effectDetails:{...common,
        effectType:"magic", pierceResistance:current.pierce, useProj:useProjection, resValue:data.resValue, resTypeList:data.resTypeList,
        useAT:data.useAT, atLabel:data.atLabel, resistanceATMultiplier:data.resistanceATMultiplier,
        resOnFailedProj:false, failedProjResBonus:0, useImmunity:false, immunityType:"", description:data.description}});
}


/** Handles unarmed and weapon attacks Dialog
 * @param {Actor} actor - The actor using the weapon.
 * @param {string} offLabel - The label for the dialog.
 * @param {string} value - The base value of the attack.
 * @param {string} weaponId - The ID of the weapon.
 */
export async function offensiveDialogue({ actor, offLabel, value, weaponId }) {
    const template = "systems/abfalter/templates/dialogues/prompt/offensivePhysical.hbs";
    let confirmed = false;
    let baseValue = Number(value);
    let offenseType = "";
    let finalValue = 0;
    let finalFormula = "";
    let fatigueUsed = 0;
    let adjustments;
    let isPrecise = false;
    let isVorpal = false;
    let vorpalLocation = "none";
    let vorpalModifier = 0;
    let selectedProfiles = [];
    let selectedProfileIndex = 0;
    let ammoUsed = 0;
    let ammoIdUsed = "";
    let rangedAmmoUsed = 0;
    let selectedDamageType = "";
    let selectedAimTarget = "";
    let currentDmgTypes = [];
    let promptNote = "";
    offenseType = offLabel === "unarmedAttack" ? "unarmed" : "weapon";
    // Standard hidden profiles are always available without custom entries.
    const htmlContent = await foundry.applications.handlebars.renderTemplate(template);

    // Get Target Token & Prepare Combat Workflow
    let selectedTargetIds = Array.from(game.user.targets).filter(t => t?.actor).map(t => t.id);
    let targetHookId = null;

    

    const getCurrentSelectedTargetIds = () => {
        return Array.from(game.user.targets)
            .filter(t => t?.actor)
            .map(t => t.id);
    };
    const renderSelectedTargets = (htmlRoot) => {
        const targetListEl = htmlRoot.querySelector('#selectedTargetsList');
        if (!targetListEl) return;

        const tokens = selectedTargetIds
            .map(id => canvas.tokens?.get(id))
            .filter(Boolean);

        targetListEl.textContent = tokens.length
            ? tokens.map(t => t.name).join(", ")
            : game.i18n.localize("abfalter.none");
    };
    const syncSelectedTargets = (htmlRoot) => {
        selectedTargetIds = getCurrentSelectedTargetIds();
        renderSelectedTargets(htmlRoot);
    };
    const setText = (html, selector, value) => {
        const el = html.querySelector(selector);
        if (el) el.textContent = String(value ?? "");
    };
    const showEl = (el) => {
        if (el) el.style.display = "";
    };
    const hideEl = (el) => {
        if (el) el.style.display = "none";
    };
    const clearOptions = (el) => {
        if (el) el.innerHTML = "";
    };
    const appendOption = (el, { value, label, selected = false, dataset = {} }) => {
        if (!el) return;
        const option = document.createElement("option");
        option.value = String(value ?? "");
        option.textContent = label ?? "";
        if (selected) option.selected = true;

        for (const [key, val] of Object.entries(dataset)) {
            option.dataset[key] = String(val);
        }

        el.appendChild(option);
    };
    const getSelectedWeapon = () => {
        if (!weaponId) return null;
        return actor.items.get(weaponId) ?? null;
    };
    const getWeaponProfiles = (weapon) => weaponProfiles(weapon, "offensive");
    const getSelectedProfileEntry = () => selectedProfiles?.[selectedProfileIndex] ?? null;
    const getSelectedProfile = () => getSelectedProfileEntry()?.profile ?? null;
    const getSelectedProfileOriginalIndex = () => getSelectedProfileEntry()?.originalIndex ?? -1;
    const getSelectedProfileId = () => getSelectedProfileEntry()?.key ?? "";
    const getEffectiveWeaponType = (weapon, profile) => {
        const weaponType = String(weapon?.system?.info?.type ?? "").toLowerCase();

        if (weaponType === "hybrid") {
            return String(profile?.atkType ?? "melee").toLowerCase();
        }

        if (weaponType === "ranged" || weaponType === "melee") {
            return weaponType;
        }

        return String(profile?.atkType ?? "melee").toLowerCase();
    };
    const updateRollButtonLabel = (dialog) => {
        const root = dialog.element;
        if (!root) return;

        const rollButton =
            root.querySelector('[data-action="roll"]') ||
            root.querySelector('button[data-action="roll"]');

        if (rollButton) {
            rollButton.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`;
        }
    };
    const updateFinalValue = (html, dialog) => {
        const selectedModifier = parseInt(html.querySelector('#modifierSelect')?.value ?? 0, 10);
        const fatigueValue = parseInt(html.querySelector('#fatigueDropdown')?.value ?? 0, 10);
        const modifierValue = parseInt(html.querySelector('#modifierMod')?.value ?? 0, 10);
        const selectedPenalty = parseInt(html.querySelector('#directedAtkDropdown option:checked')?.dataset.penalty ?? 0, 10);

        fatigueUsed = fatigueValue;

        finalValue =
            baseValue +
            (fatigueValue * actor.system.settings.fatigueValue) +
            modifierValue +
            selectedPenalty +
            selectedModifier;

        finalFormula =
            `${baseValue}(${game.i18n.localize("abfalter.value")}) + ` +
            `${fatigueValue * actor.system.settings.fatigueValue}(${game.i18n.localize("abfalter.fatigue")}) + ` +
            `${modifierValue}(${game.i18n.localize("abfalter.mod")}) + ` +
            `${selectedPenalty}(${game.i18n.localize("abfalter.aim")}) + ` +
            `${selectedModifier}(${game.i18n.localize("abfalter.action")})`;

        updateRollButtonLabel(dialog);
    };

    const dialog = new diceDialogV2({
        window: {
            title: `${actor.name} - ${game.i18n.localize('abfalter.offense')}`
        },
        position: {
            width: 400,
        },
        content: htmlContent,
        classes: ["baseAbfalterV2"],
        buttons: [
            {
                action: "roll",
                label: `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`,
                default: true,
                callback: () => {
                    confirmed = true;
                    return "roll";
                }
            },
            {
                action: "cancel",
                label: game.i18n.localize('abfalter.dialogs.cancel'),
                callback: () => {
                    confirmed = false;
                    return "cancel";
                }
            }
        ],
        onRender: async (html, dialogInstance) => {
            adjustments = bindAttackModifiers(html);
            const modifierInput = html.querySelector('#modifierMod');
            const modifierSelect = html.querySelector('#modifierSelect');
            const atkDmgTypeDropdown = html.querySelector('#atkDmgTypeDropdown');
            const directedAtkDropdown = html.querySelector('#directedAtkDropdown');
            const fatigueDropdown = html.querySelector('#fatigueDropdown');
            const profileDropdown = html.querySelector('#profileDropdown');

            const profileRow = html.querySelector('#profileRow');
            const ammoDropdown = html.querySelector('#ammoDropdown');
            const ammoRow = html.querySelector('#ammoRow');
            const noteRow = html.querySelector('#noteRow');
            const maxFatigue = actor.system.kiAbility.kiUseOfEne.status ? 5 : 2;
            const fatigueVal = actor.system.fatigue.value;
            const directedAtk = [
                { tag: 'none', name: game.i18n.localize('abfalter.none'), penalty: 0 },
                { tag: 'head', name: game.i18n.localize('abfalter.head'), penalty: -60 },
                { tag: 'eye', name: game.i18n.localize('abfalter.eye'), penalty: -100 },
                { tag: 'neck', name: game.i18n.localize('abfalter.neck'), penalty: -80 },
                { tag: 'shoulder', name: game.i18n.localize('abfalter.shoulder'), penalty: -30 },
                { tag: 'arm', name: game.i18n.localize('abfalter.arm'), penalty: -20 },
                { tag: 'elbow', name: game.i18n.localize('abfalter.elbow'), penalty: -60 },
                { tag: 'wrist', name: game.i18n.localize('abfalter.wrist'), penalty: -40 },
                { tag: 'hand', name: game.i18n.localize('abfalter.hand'), penalty: -40 },
                { tag: 'heart', name: game.i18n.localize('abfalter.heart'), penalty: -60 },
                { tag: 'torso', name: game.i18n.localize('abfalter.torso'), penalty: -10 },
                { tag: 'abdomen', name: game.i18n.localize('abfalter.abdomen'), penalty: -20 },
                { tag: 'groin', name: game.i18n.localize('abfalter.groin'), penalty: -60 },
                { tag: 'thigh', name: game.i18n.localize('abfalter.thigh'), penalty: -20 },
                { tag: 'knee', name: game.i18n.localize('abfalter.knee'), penalty: -40 },
                { tag: 'calf', name: game.i18n.localize('abfalter.calf'), penalty: -10 },
                { tag: 'foot', name: game.i18n.localize('abfalter.foot'), penalty: -50 }
            ];
            const damageTypes = {
                NONE: game.i18n.localize('abfalter.na'),
                CUT: game.i18n.localize('abfalter.cut'),
                IMP: game.i18n.localize('abfalter.imp'),
                THR: game.i18n.localize('abfalter.thr'),
                HEAT: game.i18n.localize('abfalter.heat'),
                COLD: game.i18n.localize('abfalter.cold'),
                ELE: game.i18n.localize('abfalter.ele'),
                ENE: game.i18n.localize('abfalter.ene')
            };

            const populateFatigueDropdown = () => {
                clearOptions(fatigueDropdown);
                const availableFatigue = Math.min(maxFatigue, fatigueVal);

                for (let i = 0; i <= availableFatigue; i++) {
                    appendOption(fatigueDropdown, {
                        value: i,
                        label: String(i),
                        selected: i === 0
                    });
                }
            };
            populateFatigueDropdown();

            const populateDirectedAtkDropdown = () => {
                clearOptions(directedAtkDropdown);

                directedAtk.forEach(part => {
                    let penalty = part.penalty;
                    if (isPrecise && penalty !== 0) penalty = Math.floor(penalty / 2);
                    if (isVorpal && (vorpalLocation === part.tag || vorpalLocation === "anywhere")) penalty = vorpalModifier;
                    if (part.tag === "none") penalty = 0;

                    appendOption(directedAtkDropdown, {
                        value: part.tag,
                        label: `${part.name} (${penalty})`,
                        dataset: { penalty }
                    });
                });

                if (isVorpal && directedAtkDropdown) {
                    directedAtkDropdown.value = vorpalLocation === "anywhere" ? "none" : vorpalLocation;
                }

                selectedAimTarget = directedAtkDropdown?.value ?? "none";
            };
            populateDirectedAtkDropdown();

            const populateAtkTypeDropdown = () => {
                clearOptions(atkDmgTypeDropdown);

                if (offenseType === "unarmed") {
                    const actorDmgType = actor.system.fistDamage?.dmgType ?? "CUT";
                    const selectedType = damageTypes[actorDmgType] ? actorDmgType : "CUT";

                    for (const [value, label] of Object.entries(damageTypes)) {
                        appendOption(atkDmgTypeDropdown, {
                            value,
                            label,
                            selected: value === selectedType
                        });
                    }

                    selectedDamageType = selectedType;
                    return;
                }

                currentDmgTypes.forEach((type, i) => {
                    const labelPrefix = i === 0
                        ? game.i18n.localize('abfalter.primaryShort')
                        : game.i18n.localize('abfalter.secondaryShort');

                    const labelText = type
                        ? `${labelPrefix}${type}`
                        : game.i18n.localize('abfalter.noDamageType');

                    appendOption(atkDmgTypeDropdown, {
                        value: type,
                        label: labelText,
                        selected: i === 0
                    });
                });

                selectedDamageType = atkDmgTypeDropdown?.value ?? "";
            };

            const populateProfileDropdown = () => {
                clearOptions(profileDropdown);

                if (!weaponId) {
                    selectedProfiles = [];
                    selectedProfileIndex = 0;
                    return;
                }

                const weapon = getSelectedWeapon();
                selectedProfiles = getWeaponProfiles(weapon);

                if (!selectedProfiles.length) {
                    selectedProfileIndex = 0;
                    return;
                }

                const lastAtkUsed = Number(weapon?.system?.info?.lastWepUsed ?? -1);
                const lastId = weapon?.system?.info?.lastWepProfileId;
                selectedProfileIndex = selectedProfiles.findIndex(entry => entry.key === lastId);
                if (selectedProfileIndex < 0) selectedProfileIndex = selectedProfiles.findIndex(entry => entry.originalIndex === lastAtkUsed);
                if (selectedProfileIndex < 0) selectedProfileIndex = 0;

                selectedProfiles.forEach((entry, index) => {
                    appendOption(profileDropdown, {
                        value: index,
                        label: entry.profile.name,
                        selected: index === selectedProfileIndex
                    });
                });

                profileDropdown.value = String(selectedProfileIndex);
            };
            populateProfileDropdown();

            const updateMeleeDmgTypes = () => {
                const weapon = getSelectedWeapon();
                const profile = getSelectedProfile();
                currentDmgTypes.length = 0;

                if (!weapon || !profile) {
                    currentDmgTypes.push("");
                    return;
                }

                const profileForcesDamageType = profile.properties?.damageType?.bool === true;

                if (profileForcesDamageType) {
                    currentDmgTypes.push(profile.damageType ?? "");
                    return;
                }

                const prim = weapon?.system?.primDmgT;
                const sec = weapon?.system?.secDmgT;

                if (
                    (!prim || String(prim).toLowerCase() === "none" || prim === "NONE") &&
                    (!sec || String(sec).toLowerCase() === "none" || sec === "NONE")
                ) {
                    currentDmgTypes.push("");
                    return;
                }

                let availableTypes = [];

                if (prim === "ANY" || sec === "ANY") {
                    const allTypes = Object.keys(damageTypes).filter(t => t !== "NONE");

                    if (prim && prim !== "ANY" && prim !== "NONE") {
                        availableTypes.push(prim);
                        allTypes.filter(t => t !== prim).forEach(t => availableTypes.push(t));
                    } else {
                        availableTypes = allTypes;
                    }
                } else {
                    if (prim && prim !== "NONE") availableTypes.push(prim);
                    if (sec && sec !== "NONE" && sec !== prim) availableTypes.push(sec);
                }

                if (!availableTypes.length) {
                    currentDmgTypes.push("");
                    return;
                }

                availableTypes.forEach(type => currentDmgTypes.push(type));
            };

            const updateRangedDmgTypes = (dmgType) => {
                const profile = getSelectedProfile();
                currentDmgTypes.length = 0;

                if (!profile) {
                    currentDmgTypes.push("");
                    return;
                }

                const profileForcesDamageType = profile.properties?.damageType?.bool === true;
                const chosenDmgType = profileForcesDamageType ? profile.damageType : dmgType;

                if (!chosenDmgType || String(chosenDmgType).toLowerCase() === "none") {
                    currentDmgTypes.push("");
                    return;
                }

                let availableTypes;
                if (chosenDmgType === "ANY") {
                    availableTypes = Object.keys(damageTypes).filter(type => type !== "NONE");
                } else {
                    availableTypes = [chosenDmgType];
                }

                availableTypes.forEach(type => currentDmgTypes.push(type));
            };

            const populateAmmoDropdown = () => {
                clearOptions(ammoDropdown);
                const weapon = getSelectedWeapon();
                if (!weapon || !ammoDropdown) return;
                const mode = ammoMode(weapon);
                if (mode === "loaded") {
                    const loaded = weapon.system.ranged.loadedAmmo;
                    ammoIdUsed = loadedCount(weapon) ? loaded.itemId : "none";
                    appendOption(ammoDropdown, {value:ammoIdUsed,label:loadedCount(weapon) ? `${loaded.name} (${loadedCount(weapon)}/${weapon.system.ranged.magSizeMax})` : "Unloaded — load in Armory"});
                    ammoDropdown.disabled = true;
                } else if (mode === "none") {
                    ammoIdUsed = "none";
                    appendOption(ammoDropdown, {value:"none", label:game.i18n.localize("abfalter.none")});
                    ammoDropdown.disabled = true;
                } else if (mode === "direct") {
                    ammoDropdown.disabled = false;
                    const available = (weapon.system.ranged.ammoIds ?? []).filter(entry =>
                        entry.id !== "none" && Number(weapon.parent?.items?.get(entry.id)?.system?.quantity ?? 0) > 0);
                    for (const ammo of available) appendOption(ammoDropdown,{value:ammo.id,label:ammo.name});
                    if (!available.length) appendOption(ammoDropdown, {value:"none",label:game.i18n.localize("abfalter.none")});
                    const current = weapon.system.ranged.selectedAmmo;
                    ammoIdUsed = available.some(a=>String(a.id) === String(current)) ? String(current) : String(available[0]?.id ?? "none");
                    ammoDropdown.value = ammoIdUsed;
                    ammoDropdown.disabled = available.length === 0;
                }
            };

            const updateAmmoValues = () => {
                const weapon = getSelectedWeapon();
                const profile = getSelectedProfile();
                if (!weapon || !profile) return;

                const ammunition = Number(weapon.system.profilesVersion) ?
                    (profileUsesAmmo(profile) ? ammoStats(weapon,ammoIdUsed) : null) :
                    (profile.ignoreAmmo ? null : ammoStats(weapon,ammoIdUsed));
                const resolved = resolvedAttack(weapon,profile,ammunition);
                // Always use the same resolved Attack in the prompt and dice formula.
                // This also supports future ammunition bonuses to Attack.
                baseValue = resolved.attack;
                updateRangedDmgTypes(resolved.dmgType);
                populateAtkTypeDropdown();
                setText(html, '#newAtkInfo',
                    `${game.i18n.localize('abfalter.baseAtkShort')}: ${resolved.attack}` +
                    ` · ${game.i18n.localize('abfalter.baseDmgShort')}: ${resolved.damage}` +
                    ` · ${game.i18n.localize('abfalter.basePenShort')}: ${resolved.atPen}`);
                adjustments.setBase({dmg: resolved.damage, atPen: resolved.atPen});
                updateFinalValue(html, dialogInstance);
            };

            const updateWeaponProfileState = () => {
                const weapon = getSelectedWeapon();
                const profile = getSelectedProfile();
                if (!weapon || !profile) return;

                const effectiveWeaponType = getEffectiveWeaponType(weapon,profile);
                const useRanged = effectiveWeaponType === "ranged";
                const legacy = !Number(weapon.system.profilesVersion) && !profile.isFallback;
                isPrecise = Boolean(weapon.system.properties?.precision?.bool && (legacy ? !profile.properties?.precision?.bool : profile.properties?.precision?.bool));
                isVorpal = Boolean(weapon.system.properties?.vorpal?.bool && (legacy ? !profile.ignoreVorpal : profile.properties?.vorpal?.bool));
                const vorpalOverride = legacy ? profile.properties?.vorpal?.bool : profile.customizeVorpal;
                vorpalLocation = vorpalOverride ? profile.vorpalLocation : weapon.system.info.vorpalLocation;
                vorpalModifier = vorpalOverride ? profile.vorpalMod : weapon.system.info.vorpalMod;
                populateDirectedAtkDropdown();
                ammoUsed = 0;
                if (!useRanged && weapon.system.properties?.throwable?.bool &&
                    (legacy ? !profile.ignoreThrown : profile.properties?.throwable?.bool)) {
                    ammoUsed = (legacy ? profile.properties?.throwable?.bool : profile.customizeThrowable) ? (profile.quantityConsumed ? 0 : Number(profile.consumedValue ?? 0)) :
                        (weapon.system.melee?.returning ? 0 : Number(weapon.system.melee?.throwConsumption ?? 1));
                }
                rangedAmmoUsed = useRanged ? ammoCost(weapon,profile) : 0;
                const resolved = resolvedAttack(weapon,profile, null);
                baseValue = resolved.attack;
                if (useRanged) {
                    populateAmmoDropdown();
                    updateAmmoValues();
                    if (ammoMode(weapon) === "none" || (Number(weapon.system.profilesVersion) ? !profileUsesAmmo(profile) : profile.ignoreAmmo)) hideEl(ammoRow);
                    else showEl(ammoRow);
                } else {
                    updateMeleeDmgTypes();
                    populateAtkTypeDropdown();
                    hideEl(ammoRow);
                    adjustments.setBase({dmg: resolved.damage, atPen: resolved.atPen});
                    setText(html,'#newAtkInfo',
                        `${game.i18n.localize('abfalter.baseAtkShort')}: ${baseValue}` +
                        ` · ${game.i18n.localize('abfalter.baseDmgShort')}: ${resolved.damage}` +
                        ` · ${game.i18n.localize('abfalter.basePenShort')}: ${resolved.atPen}`);
                }

                const reachLabel = game.i18n.localize(`abfalter.${weapon.system.distance?.reachUnitType}`);
                const rangeLabel = game.i18n.localize(`abfalter.${weapon.system.distance?.rangeUnitType}`);
                const usesRange = useRanged ||
                    (weapon.system.properties?.throwable?.bool &&
                        (legacy ? !profile.ignoreThrown : profile.properties?.throwable?.bool));

                if (usesRange) {
                    setText(
                        html,
                        '#newRangeInfo',
                        `${game.i18n.localize('abfalter.reach')}: ${weapon.system.distance?.reach} ${reachLabel}
                         · ${game.i18n.localize('abfalter.range')}: ${weapon.system.distance?.range} ${rangeLabel}`
                    );
                } else {
                    setText(
                        html,
                        '#newRangeInfo',
                        `${game.i18n.localize('abfalter.reach')}: ${weapon.system.distance?.reach} ${reachLabel}`
                    );
                }

                if (profile.properties?.note?.bool) {
                    promptNote = profile.attackNote ?? "";
                    showEl(noteRow);
                } else {
                    promptNote = "";
                    hideEl(noteRow);
                }

                setText(html, '#noteInfo', promptNote);

                populateAtkTypeDropdown();
                updateFinalValue(html, dialogInstance);
            };

            const updateDialogueModeVisibility = () => {
                if (offenseType === "weapon") {
                    showEl(profileRow);
                } else {
                    hideEl(profileRow);
                    hideEl(ammoRow);
                    hideEl(noteRow);
                }
            };


            clearOptions(modifierSelect);
            for (let i = 0; i < 10; i++) {
                const modValue = -25 * i;
                appendOption(modifierSelect, {
                    value: modValue,
                    label: game.i18n.localize(`abfalter.activeAction${i + 1}`),
                    selected: i === 0
                });
            }
            if (modifierSelect) modifierSelect.value = "0";

            updateDialogueModeVisibility();

            if (offenseType === "unarmed") {
                baseValue = Number(value ?? 0);
                adjustments.setBase({dmg: actor.system.fistDamage.final ?? 10, atPen: actor.system.fistDamage.atPen});
                isPrecise = false;
                isVorpal = false;
                vorpalLocation = "none";
                vorpalModifier = 0;


                populateAtkTypeDropdown();
                updateFinalValue(html, dialogInstance);
            } else {
                updateWeaponProfileState();
            }

            profileDropdown?.addEventListener('change', (ev) => {
                selectedProfileIndex = Number(ev.currentTarget.value);
                updateWeaponProfileState();
            });
            ammoDropdown?.addEventListener('change', (ev) => {
                const activeWeapon = getSelectedWeapon();
                if (!activeWeapon || ammoMode(activeWeapon) !== "direct") return;
                ammoIdUsed = ev.currentTarget.value;
                updateAmmoValues();
                updateFinalValue(html, dialogInstance);
            });
            fatigueDropdown?.addEventListener('change', () => updateFinalValue(html, dialogInstance));
            modifierInput?.addEventListener('input', () => updateFinalValue(html, dialogInstance));
            modifierSelect?.addEventListener('change', () => updateFinalValue(html, dialogInstance));
            directedAtkDropdown?.addEventListener('change', (ev) => {
                selectedAimTarget = ev.currentTarget.value;
                updateFinalValue(html, dialogInstance);
            });
            atkDmgTypeDropdown?.addEventListener('change', (ev) => {
                selectedDamageType = ev.currentTarget.value;
            });
            syncSelectedTargets(html);
            targetHookId = Hooks.on("targetToken", (user, token, targeted) => {
                if (user.id !== game.user.id) return;
                syncSelectedTargets(html);
            });
        },
        onClose: async (html) => {
            if (targetHookId !== null) {
                Hooks.off("targetToken", targetHookId);
                targetHookId = null;
            }
            if (!confirmed) return;
            if (offenseType === "unarmed") {
                const totals = adjustments.totals();
                await actor.update({
                    "system.fatigue.value": Math.floor(actor.system.fatigue.value - fatigueUsed),
                    "system.fistDamage.dmgType": selectedDamageType
                });
                const workflow = createAttackWorkflow(actor, selectedTargetIds);
                await offensiveRoll({actor, attackDetails:{
                    actionName:game.i18n.localize("abfalter.unarmed"),
                    label:`${game.i18n.localize("abfalter.unarmed")} ${game.i18n.localize("abfalter.attack")}`,
                    attackType:"unarmed",deliveryType:"melee",base:Number(value ?? 0),value:finalValue,formula:finalFormula,
                    ...totals, dmgType:selectedDamageType, target:selectedAimTarget,
                    openRange:actor.system.rollRange.final,fumbleRange:actor.system.fumleRange.final,
                    isPredetermined:false,ammoName:"",hasNote:false,note:""
                },workflow});
                return;
            }
            const weapon = getSelectedWeapon();
            const profile = getSelectedProfile();
            if (!weapon || !profile) return;
            const effectiveWeaponType = getEffectiveWeaponType(weapon,profile);
            const selectedAmmoName = effectiveWeaponType === "ranged" && ammoRequirement(weapon, profile)
                ? (ammoStats(weapon,ammoIdUsed)?.name ?? "") : "";
            if (effectiveWeaponType === "ranged") {
                try { await spendWeaponAmmo(weapon,profile,ammoIdUsed); }
                catch (error) { ui.notifications.warn(error.message); return; }
            } else if (ammoUsed > 0) {
                if (Number(weapon.system.quantity) < ammoUsed) {
                    ui.notifications.warn("Not enough throwable weapons remaining."); return;
                }
                await weapon.update({"system.quantity": Math.floor(Number(weapon.system.quantity)-ammoUsed)});
            }
            await weapon.update({
                "system.info.lastWepProfileId":getSelectedProfileId(),
                "system.info.lastWepUsed":getSelectedProfileOriginalIndex(),
                ...(effectiveWeaponType === "ranged" && ammoMode(weapon) === "direct" && profileUsesAmmo(profile)
                    ? {"system.ranged.selectedAmmo":ammoIdUsed} : {})
            });
            await actor.update({"system.fatigue.value":Math.floor(actor.system.fatigue.value-fatigueUsed)});
            const ammoName = selectedAmmoName;

            const isPredetermined = profile.properties?.predetermined?.bool === true;
            const attackSuffix = game.i18n.localize("abfalter.attack");
            const hasNote = profile.properties?.note?.bool === true;
            const note = hasNote ? (profile.chatNote ?? "") : "";

            const workflow = createAttackWorkflow(actor, selectedTargetIds);

            const attackDetails = {
                actionName: weapon.name,
                label: profile.name?.endsWith(attackSuffix) ? profile.name : `${profile.name} ${attackSuffix}`,

                attackType: "weapon",
                deliveryType: effectiveWeaponType,
    
                base: baseValue,
                value: finalValue,
                formula: finalFormula,
                ...adjustments.totals(),
                dmgType: selectedDamageType,
                target: selectedAimTarget,

                openRange: Number(weapon.system.derived.baseOpenRollRange),
                fumbleRange: Number(weapon.system.derived.baseFumbleRange),
                isPredetermined,

                ammoName,
                hasNote,
                note
            };

            await offensiveRoll({actor, attackDetails, workflow});
        }
    });

    dialog.render({ force: true });
}

async function offensiveRoll({actor, attackDetails, workflow}) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/offensiveRoll.hbs"
    let num = 0;

    const isPredetermined = attackDetails.isPredetermined ?? false;
    let fumbleRange = attackDetails.fumbleRange;
    let openRange = attackDetails.openRange;

    if (attackDetails.base > 199 && fumbleRange > 1) {
        fumbleRange -= 1;
    }
    const rollResult = await createRoll(actor, attackDetails.value, openRange, fumbleRange, isPredetermined);
    attackDetails.formula = `(${rollResult.rolledDice}) + ${attackDetails.formula}`;

    const rollData = [];
    rollData[0] = {
        roll: rollResult.rolledDice, total: rollResult._total, 
        doubles: rollResult.doubles, openRange: rollResult.openRange, 
        fumbleLevel: rollResult.fumbleLevel, fumble: rollResult.fumble, 
        explode: rollResult.explode, color: rollResult.color, 
        formula: attackDetails.formula, label: attackDetails.label
    };

    // Workflow - Combat Data
    const targetList = workflow.selectedDefenderIds
        .map(tokenId => canvas.tokens?.get(tokenId))
        .filter(Boolean)
        .map(token => {
            const actor = token.actor;
            const isOwner = actor?.testUserPermission(game.user, "OWNER");
            const isGM = game.user.isGM;
            return {
                tokenId: token.id,
                actorId: actor?.id ?? null,
                name: token.name,
                view: rollVisibility(token.actor, "def", token.id),
                img: token.document?.texture?.src ?? actor?.img ?? "",
                canDefend: isGM || isOwner,
                state: workflow.targetStates[token.id] ?? { status: "pending" }
            };
        });

    const defendLocked = isAttackRollPendingResolution(rollData);

    const basicInfo = rollHeader(actor, "atk", workflow.attackerTokenId);
    const view = basicInfo.view;
    const atkSettings = {
        atkWepName: !view.hideAction, atkAtkName: !view.hideLabel,
        atkFinValue: !view.hideTotal, atkFormula: !view.hideFormula,
        atkDmg: !view.hideDamage, atkAtPen: !view.hidePen, atkNote: !view.hideNote
    };

    const content = await foundry.applications.handlebars.renderTemplate(template, { 
        basicInfo,
        rollData,
        actor,
        attackDetails,
        workflow,
        targetList,
        defendLocked,
        atkSettings
    });
    const chatData = {
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actor: actor }),
        sound: CONFIG.sounds.dice,
        content: content,
        rolls: [rollResult],
        flags: {            
            abfalter: {
                customChatHeaderCard: true,
                basicInfo,
                attackDetails: attackDetails,
                rollData: rollData,
                num: num,
                workflow,
                atkSettings
            } 
        }
    };

    const speakerMode = actor.system.rollRange.speaker; // "default" | "public" | "private"
    let rollMode;
    switch (speakerMode) {
        case "public":
            rollMode = "public";
            break;
        case "private":
            rollMode = "gm";
            break;
        default:
            rollMode = game.settings.get("core", "messageMode");
    }
    ChatMessage.applyMode(chatData, rollMode);
    await ChatMessage.create(chatData);
}

/** Helper function to derermine if the attack roll is fully completed.
 * @param {*} rollData 
 * @returns {Boolean}
 */
function isAttackRollPendingResolution(rollData) {
    if (!Array.isArray(rollData) || !rollData.length) return false;
    const lastRoll = rollData[rollData.length - 1];
    return Boolean(lastRoll?.explode || lastRoll?.fumble);
}

export async function offenseContinuationRollFunction(msg, html, event) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/offensiveRoll.hbs";
    const continuationType = event.currentTarget.dataset.rollType;
    const rollFunction = {
        open: performOpenRoll,
        fumble: performFumbleRoll
    }[continuationType];
    if (!rollFunction) {
        throw new Error(
            `Unknown offensive continuation type: ${continuationType}`
        );
    }
    const { actor, num, rollData } = await rollFunction(msg);

    const workflow = msg.flags.abfalter.workflow ?? {
        selectedDefenderIds: [],
        targetStates: {}
    };

    const targetList = workflow.selectedDefenderIds
        .map(tokenId => canvas.tokens?.get(tokenId))
        .filter(Boolean)
        .map(token => {
            const targetActor = token.actor;
            const isOwner = targetActor?.testUserPermission(
                game.user,
                "OWNER"
            );

            return {
                tokenId: token.id,
                actorId: targetActor?.id ?? null,
                name: token.name,
                view: rollVisibility(token.actor, "def", token.id),
                img: token.document?.texture?.src ?? targetActor?.img ?? "",
                canDefend: game.user.isGM || isOwner,
                state: workflow.targetStates[token.id] ?? { status: "pending" }
            };
        });

    const defendLocked = isAttackRollPendingResolution(rollData);

    const content = await foundry.applications.handlebars.renderTemplate(template, {
        basicInfo: msg.flags.abfalter.basicInfo,
        rollData,
        actor,
        attackDetails: msg.flags.abfalter.attackDetails,
        workflow,
        targetList,
        defendLocked,
        atkSettings: msg.flags.abfalter.atkSettings
    });

    await msg.update({
        content,
        "flags.abfalter.rollData": rollData,
        "flags.abfalter.num": num
    });
}



/** Defensive rolls that are called from attack or effect chat cards.
 * @param {String} atkDmgType - has atk dmg type
 * @param {String} atkMsgId - has atk msg id
 * @param {String} tokenId - has defender token id
 * @returns 
 */
export async function defendAgainstAttacks({atkDmgType, atkMsgId, tokenId}) {
    return defendAgainstEverything({
        tokenId,
        parentMessageId: atkMsgId,
        armorType: atkDmgType,
        resolutionType: "attack"
    });
}

export async function defendAgainstEffects({effectMsgId, tokenId}) {
    const msg = game.messages.get(effectMsgId);
    const effectDetails = msg?.flags?.abfalter?.effectDetails;
    if (!effectDetails) return;

    return defendAgainstEverything({
        tokenId,
        parentMessageId: effectMsgId,
        armorType: effectDetails.useAT ? effectDetails.atLabel : null,
        resolutionType: "effect"
    });
}

export async function defendAgainstEverything({tokenId, parentMessageId, armorType, resolutionType}) {
    const defenderToken = canvas.tokens?.get(tokenId);
    const actor = defenderToken?.actor;

    // Armor values for defensive rolls
    const armorTypes = [
        { tag: 'cut', name: game.i18n.localize('abfalter.cut'), atValue: actor.system.armor.body.aCutFinal },
        { tag: 'imp', name: game.i18n.localize('abfalter.imp'), atValue: actor.system.armor.body.aImpFinal },
        { tag: 'thr', name: game.i18n.localize('abfalter.thr'), atValue: actor.system.armor.body.aThrFinal },
        { tag: 'heat', name: game.i18n.localize('abfalter.heat'), atValue: actor.system.armor.body.aHeatFinal },
        { tag: 'cold', name: game.i18n.localize('abfalter.cold'), atValue: actor.system.armor.body.aColdFinal },
        { tag: 'ele', name: game.i18n.localize('abfalter.ele'), atValue: actor.system.armor.body.aEleFinal },
        { tag: 'ene', name: game.i18n.localize('abfalter.ene'), atValue: actor.system.armor.body.aEneFinal }
    ];
    
    const chosenArmorType = armorType
        ? armorTypes.find(row => row.tag === String(armorType).toLowerCase())
        : null;

    let confirmed = false;
    let defenseExpertise = 0;
    let expertiseControl;
    let shieldControl;
    let definedControl;
    let definedDefense = {value:0,cost:0};
    let finalValue = 0;
    let finalFormula = "";
    let fatigueUsed = 0;
    let defBaseValue = 0; // Current selected defense's base value
    let selectedDefenseType = shieldDefenseType(actor.system.autoCombat.prefDefenseType) || "combat";
    let selectedCombatDefense = "block";
    const unarmedOption = "__unarmed__";
    let selectedWeaponId = actor.system.autoCombat.prefWeapon;
    let selectedProfileIndex = 0;
    let selectedWeapon = null;
    let selectedProfiles = [];
    let armorFinalValue = 0;

    const templateData = {
        armorTypeName: chosenArmorType?.name ?? game.i18n.localize("abfalter.none")
    };
    const template = "systems/abfalter/templates/dialogues/prompt/defenseAuto.hbs";
    const htmlContent = await foundry.applications.handlebars.renderTemplate(template, templateData);

    // Helpers
    const setText = (html, selector, value) => {
        const el = html.querySelector(selector);
        if (el) el.textContent = String(value ?? "");
    };
    const showEl = (el) => {
        if (el) el.style.display = "";
    };
    const hideEl = (el) => {
        if (el) el.style.display = "none";
    };
    const clearOptions = (el) => {
        if (el) el.innerHTML = "";
    };
    const appendOption = (el, { value, label, selected = false, dataset = {} }) => {
        if (!el) return;
        const option = document.createElement("option");
        option.value = String(value ?? "");
        option.textContent = label ?? "";
        if (selected) option.selected = true;

        for (const [key, val] of Object.entries(dataset)) {
            option.dataset[key] = String(val);
        }

        el.appendChild(option);
    };
    const updateRollButtonLabel = (dialog) => {
        const root = dialog.element;
        if (!root) return;

        const rollButton =
            root.querySelector('[data-action="roll"]') ||
            root.querySelector('button[data-action="roll"]');

        if (rollButton) {
            rollButton.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`;
        }
    };
    const getDefensiveWeapons = () => {
        const weapons = actor.items.filter(i => i.type === "weapon");

        const hasValidProfiles = (weapon) => {
            const allAttacks = weaponProfiles(weapon,"defensive").map(e=>e.profile);
            return allAttacks.some(profile => {
                const pType = profile.profileType?.trim().toLowerCase();
                return pType === "both" || pType === "defensive";
            });
        };

        const equipped = weapons.filter(w =>
            w.system?.equipped === true && hasValidProfiles(w)
        );

        return [
            {
                id: unarmedOption,
                name: game.i18n.localize("abfalter.unarmed"),
                isUnarmed: true
            },
            ...equipped
        ];
    };
    const getWeaponProfiles = (weapon) => weaponProfiles(weapon, "defensive");
    const getSelectedProfileEntry = () => selectedProfiles?.[selectedProfileIndex] ?? null;
    const getSelectedProfile = () => getSelectedProfileEntry()?.profile ?? null;
    const getSelectedProfileOriginalIndex = () => getSelectedProfileEntry()?.originalIndex ?? -1;
    const getCurrentCombatDefenseValues = () => {
        // Unarmed uses actor defaults
        if (selectedWeaponId === unarmedOption) {
            return {
                block: Number(actor.system.combatValues?.block?.final ?? 0),
                dodge: Number(actor.system.combatValues?.dodge?.final ?? 0)
            };
        }

        const profile = getSelectedProfile();

        return {
            block: Number(
                profile?.finalBlock ??
                selectedWeapon?.system?.derived?.baseBlk ??
                actor.system.combatValues?.block?.final ??
                0
            ),
            dodge: Number(
                profile?.finalDodge ??
                selectedWeapon?.system?.derived?.baseDod ??
                actor.system.combatValues?.dodge?.final ??
                0
            )
        };
    };
    const updateCombatBaseValue = (html, dialog) => {
        switch (selectedDefenseType) {
            case "combat": {
                const profile = getSelectedProfile();
                // Unarmed uses actor defaults
                if (selectedWeaponId === unarmedOption) {
                    if (selectedCombatDefense === "block") {
                        defBaseValue = actor.system.combatValues.block.final;
                    } else {
                        defBaseValue = actor.system.combatValues.dodge.final;
                    }
                    updateFinalValue(html, dialog);
                    break;
                }

                // Weapon selected
                if (selectedCombatDefense === "block") {
                    if (profile?.finalBlock != null) {
                        defBaseValue = Number(profile.finalBlock) || 0;
                    } else if (selectedWeapon?.system?.derived?.baseBlk != null) {
                        defBaseValue = Number(selectedWeapon.system.derived.baseBlk) || 0;
                    } else {
                        defBaseValue = Number(actor.system.combatValues?.block?.final ?? 0);
                    }
                } else {
                    if (profile?.finalDodge != null) {
                        defBaseValue = Number(profile.finalDodge) || 0;
                    } else if (selectedWeapon?.system?.derived?.baseDod != null) {
                        defBaseValue = Number(selectedWeapon.system.derived.baseDod) || 0;
                    } else {
                        defBaseValue = Number(actor.system.combatValues?.dodge?.final ?? 0);
                    }
                }
                updateFinalValue(html, dialog);
                break;
            }

            case "magic":
                defBaseValue = actor.system.toggles.magicDefModule
                    ? actor.system.toggles.magicDodgeModule
                        ? actor.system.mproj.dodModule
                        : actor.system.mproj.defModule
                    : actor.system.mproj.finalDefensive ;
                updateFinalValue(html, dialog);
                break;

            case "psychic":
                defBaseValue = actor.system.toggles.psychicModuleStatus
                    ? actor.system.toggles.psychicDodgeStatus
                        ? actor.system.pproj.dodModule
                        : actor.system.pproj.defModule
                    : actor.system.pproj.finalDef ;
                updateFinalValue(html, dialog);
                break;

            default:
                defBaseValue = 0;
                updateFinalValue(html, dialog);
                break;
        }
    };
    const updateFinalValue = (html, dialog) => {
        const modifierValue = parseInt(html.querySelector('#modifierMod')?.value ?? 0, 10);
        const multDefPenalty = parseInt(html.querySelector('#defNumberDropdown option:checked')?.dataset.penalty ?? 0, 10);
        const fatigueValue = parseInt(html.querySelector('#fatigueDropdown')?.value ?? 0, 10);
        fatigueUsed = fatigueValue;

        shieldControl?.show(selectedDefenseType);
        definedDefense = definedControl?.show(selectedDefenseType === "magic") ?? {value:0,cost:0};
        defenseExpertise = expertiseControl?.(selectedDefenseType === "magic" && !definedDefense.value) ?? 0;
        for (const id of ["modifierMod","fatigueDropdown","defNumberDropdown"]) {const el=html.querySelector(`#${id}`);if(el) el.disabled=!!definedDefense.value;}
        if (definedDefense.value) {
            fatigueUsed=0;
            finalValue=definedDefense.value;
            finalFormula=definedProjectionFormula(finalValue);
            updateRollButtonLabel(dialog);
            const button=dialog.element?.querySelector('[data-action="roll"]');
            if(button) button.disabled=definedDefense.cost>spellCastingResources(actor).zeon;
            return;
        }
        const rollButton=dialog.element?.querySelector('[data-action="roll"]');
        if(rollButton) rollButton.disabled=false;
        finalValue = defenseExpertise + defBaseValue + (fatigueValue * actor.system.settings.fatigueValue) + modifierValue + multDefPenalty;
        finalFormula = `${defBaseValue}(${game.i18n.localize("abfalter.value")}) + ${fatigueValue * actor.system.settings.fatigueValue}(${game.i18n.localize("abfalter.fatigue")}) + ${modifierValue}(${game.i18n.localize("abfalter.mod")}) + ${multDefPenalty}(${game.i18n.localize("abfalter.multipleDef")})`;

        if(defenseExpertise) finalFormula += ` + ${defenseExpertise}(Defensive Expertise)`;
        updateRollButtonLabel(dialog);
    };

    const dialog = new diceDialogV2({
        window: {
            title: `${actor.name} - ${game.i18n.localize('abfalter.defense')}`
        },
        position: {
            width: 400,
        },
        content: htmlContent,
        classes: ["baseAbfalterV2"],
        buttons: [
            {
                action: "roll",
                label: `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`,
                default: true,
                callback: () => {
                    confirmed = true;
                    return "roll";
                }
            },
            {
                action: "cancel",
                label: game.i18n.localize('abfalter.dialogs.cancel'),
                callback: () => {
                    confirmed = false;
                    return "cancel";
                }
            }
        ],
        onRender: async (html, dialogInstance) => {
            shieldControl = createShieldDefenseControl(html, actor);
            const modifierInput = html.querySelector('#modifierMod');
            expertiseControl = createDefenseExpertiseControl(html,actor,modifierInput.closest('label'),()=>updateFinalValue(html,dialogInstance));
            definedControl = createDefinedProjectionControl(actor,modifierInput.closest('label'),()=>updateFinalValue(html,dialogInstance));
            const fatigueDropdown = html.querySelector('#fatigueDropdown');
            const fatigueVal = actor.system.fatigue.value;
            const maxFatigue = actor.system.kiAbility.kiUseOfEne.status ? 5 : 2;
            const defenseTypeDropdown = html.querySelector('#defenseTypeDropdown');
            const defNumberDropdown = html.querySelector('#defNumberDropdown');
            const combatDefenseDropdown = html.querySelector('#combatDefenseDropdown');
            const weaponDropdown = html.querySelector('#weaponDropdown');
            const profileDropdown = html.querySelector('#profileDropdown');
            const combatDefenseRow = html.querySelector('#combatDefenseRow');
            const weaponRow = html.querySelector('#weaponRow');
            const profileRow = html.querySelector('#profileRow');
            const armorModInput = html.querySelector('#armorMod');
            const armorFinalValueEl = html.querySelector('#armorFinalValue');
            let armorBaseValue = Number(chosenArmorType?.atValue ?? 0);


            const defensePenalty = [
                { tag: 'first', name: game.i18n.localize('abfalter.firstDef'), penalty: 0 },
                { tag: 'second', name: game.i18n.localize('abfalter.secondDef'), penalty: -30 },
                { tag: 'third', name: game.i18n.localize('abfalter.thirdDef'), penalty: -50 },
                { tag: 'fourth', name: game.i18n.localize('abfalter.fourthDef'), penalty: -70 },
                { tag: 'fifth', name: game.i18n.localize('abfalter.fifthDef'), penalty: -90 }
            ];
            const defenseTypes = [
                { value: "combat", label: game.i18n.localize("abfalter.physical") },
                { value: "magic", label: game.i18n.localize("abfalter.magic") },
                { value: "psychic", label: game.i18n.localize("abfalter.psychic") }
            ];

            // Defense Type Dropdown
            const populateDefenseTypeDropdown = () => {
                clearOptions(defenseTypeDropdown);
                defenseTypes.forEach(type => {
                    appendOption(defenseTypeDropdown, {
                        value: type.value,
                        label: type.label,
                        selected: type.value === selectedDefenseType
                    });
                });
            };

            const populateCombatDefenseDropdown = () => {
                clearOptions(combatDefenseDropdown);

                const values = getCurrentCombatDefenseValues();

                selectedCombatDefense = values.block >= values.dodge ? "block" : "dodge";

                appendOption(combatDefenseDropdown, {
                    value: "block",
                    label: `${game.i18n.localize("abfalter.block")} (${values.block})`,
                    selected: selectedCombatDefense === "block"
                });

                appendOption(combatDefenseDropdown, {
                    value: "dodge",
                    label: `${game.i18n.localize("abfalter.dodge")} (${values.dodge})`,
                    selected: selectedCombatDefense === "dodge"
                });
            };

            const populateWeaponDropdown = () => {
                clearOptions(weaponDropdown);

                const weapons = getDefensiveWeapons();

                if (!weapons.length) {
                    selectedWeaponId = unarmedOption;
                    selectedWeapon = null;
                    selectedProfiles = [];
                    clearOptions(profileDropdown);
                    return;
                }

                const prefWeaponId = actor.system.autoCombat.prefWeapon;
                const isValidEquipped = (id) => id && id !== unarmedOption && weapons.some(w => w.id === id);
                if (!weapons.some(w => w.id === selectedWeaponId)) {
                    if (isValidEquipped(prefWeaponId)) {
                        selectedWeaponId = prefWeaponId;
                    } else {
                        const firstRealWeapon = weapons.find(w => w.id !== unarmedOption);
                        selectedWeaponId = firstRealWeapon ? firstRealWeapon.id : unarmedOption;
                    }
                }

                weapons.forEach(weapon => {
                    appendOption(weaponDropdown, {
                        value: weapon.id,
                        label: weapon.name,
                        selected: weapon.id === selectedWeaponId
                    });
                });

                selectedWeapon = selectedWeaponId === unarmedOption
                    ? null
                    : actor.items.get(selectedWeaponId);
            };

            const populateProfileDropdown = () => {
                clearOptions(profileDropdown);

                if (selectedWeaponId === unarmedOption) {
                    selectedWeapon = null;
                    selectedProfiles = [];
                    selectedProfileIndex = 0;
                    return;
                }

                selectedWeapon = actor.items.get(selectedWeaponId);
                selectedProfiles = getWeaponProfiles(selectedWeapon);

                if (!selectedProfiles.length) {
                    selectedProfileIndex = 0;
                    return;
                }

                const lastDefUsed = Number(selectedWeapon.system.info.lastDefUsed ?? 0);

                selectedProfileIndex = selectedProfiles.findIndex(entry => entry.key === selectedWeapon.system.info.lastDefProfileId);
                if (selectedProfileIndex < 0) selectedProfileIndex = selectedProfiles.findIndex(entry => entry.originalIndex === lastDefUsed);
                if (selectedProfileIndex < 0) selectedProfileIndex = 0;

                selectedProfiles.forEach((entry, index) => {
                    appendOption(profileDropdown, {
                        value: index,
                        label: entry.profile.name,
                        selected: index === selectedProfileIndex
                    });
                });
                profileDropdown.value = String(selectedProfileIndex);
            };

            // Multiple Defense Dropdown
            const populateDefNumberDropdown = () => {
                clearOptions(defNumberDropdown);
                defensePenalty.forEach(part => {
                    appendOption(defNumberDropdown, {
                        value: part.tag,
                        label: `${part.name} (${part.penalty})`,
                        dataset: { penalty: part.penalty }
                    });
                });
            };

            // Fatigue Dropdown
            const populateFatigueDropdown = () => {
                clearOptions(fatigueDropdown);
                const availableFatigue = Math.min(maxFatigue, fatigueVal);
                for (let i = 0; i <= availableFatigue; i++) {
                    appendOption(fatigueDropdown, { 
                        value: i,
                        label: String(i),
                        selected: i === 0
                    });
                }
            };

            // Update on Change Listeners
            const updateArmorValue = () => {
                const mod = parseInt(armorModInput?.value ?? 0, 10);
                armorFinalValue  = armorBaseValue + mod;

                if (armorFinalValueEl) {
                    armorFinalValueEl.textContent = armorFinalValue ;
                }
            };

            const updateDefenseRowsVisibility = () => {
                if (selectedDefenseType === "combat") {
                    showEl(combatDefenseRow);
                    showEl(weaponRow);
                    if (selectedWeaponId === unarmedOption) {
                        hideEl(profileRow);
                    } else {
                        showEl(profileRow);
                    }
                } else {
                    hideEl(combatDefenseRow);
                    hideEl(weaponRow);
                    hideEl(profileRow);
                }
            };

            populateDefenseTypeDropdown();
            populateWeaponDropdown();
            populateProfileDropdown();
            populateCombatDefenseDropdown();
            populateDefNumberDropdown();
            populateFatigueDropdown();
            updateArmorValue();

            updateDefenseRowsVisibility();
            updateCombatBaseValue(html, dialogInstance);

            defenseTypeDropdown?.addEventListener('change', (ev) => {
                selectedDefenseType = ev.currentTarget.value;
                updateDefenseRowsVisibility();
                updateCombatBaseValue(html, dialogInstance);
            });
            combatDefenseDropdown?.addEventListener('change', (ev) => {
                selectedCombatDefense = ev.currentTarget.value;
                updateDefenseRowsVisibility();
                updateCombatBaseValue(html, dialogInstance);
            });
            weaponDropdown?.addEventListener('change', (ev) => {
                selectedWeaponId = ev.currentTarget.value;
                selectedProfileIndex = 0;
                populateProfileDropdown();
                populateCombatDefenseDropdown();
                updateDefenseRowsVisibility();
                updateCombatBaseValue(html, dialogInstance);
            });
            profileDropdown?.addEventListener('change', (ev) => {
                selectedProfileIndex = Number(ev.currentTarget.value);
                populateCombatDefenseDropdown();
                updateCombatBaseValue(html, dialogInstance);
            });

            armorModInput?.addEventListener('input', updateArmorValue);
            modifierInput?.addEventListener('input', () => updateFinalValue(html, dialogInstance));
            fatigueDropdown?.addEventListener('change', () => updateFinalValue(html, dialogInstance));
            defNumberDropdown?.addEventListener('change', () => updateFinalValue(html, dialogInstance));
        },
        onClose: async (html) => {
            if (!confirmed) return;
            const currentWorkflow = game.messages.get(parentMessageId)?.flags?.abfalter?.workflow;
            if (!currentWorkflow || currentWorkflow.targetStates?.[tokenId]?.status === "completed") {
                ui.notifications.warn(game.i18n.localize("abfalter.defenseAccepted"));
                return;
            }
            const shieldSelection = shieldControl.selection(selectedDefenseType);
            if (!shieldSelection) {
                ui.notifications.warn(game.i18n.localize("abfalter.supernaturalShield.unavailable"));
                return;
            }
            const metaUpdate = {};
            if (shieldSelection.shieldId || defenseShields(actor, selectedDefenseType).length) {
                metaUpdate[`flags.abfalter.defenseShields.${shieldDefenseType(selectedDefenseType)}`] = shieldSelection.shieldId ?? "";
            }
            if (selectedDefenseType === "magic" && definedDefense.value) {
                const current=definedProjectionChoice(actor,definedDefense.value);
                if (current.value!==definedDefense.value || current.cost>spellCastingResources(actor).zeon) {ui.notifications.warn("Insufficient Zeon or ranks for Defined Magic Projection.");return;}
                metaUpdate["system.zeon.value"]=spellCastingResources(actor).zeon-current.cost;
            } else if (selectedDefenseType === "magic" && metaMagicRanks(actor).defense) {
                if(defenseExpertiseValue(actor,defenseExpertise)!==defenseExpertise) {ui.notifications.warn("Insufficient Zeon for Defensive Expertise.");return;}
                metaUpdate["flags.abfalter.spellMetaMagic"]={...metaMagicPreferences(actor),defense:defenseExpertise};
                if(defenseExpertise) metaUpdate["system.zeon.value"]=spellCastingResources(actor).zeon-defenseExpertise;
            }
            await actor.update({
                ...metaUpdate,
                "system.fatigue.value": Math.floor(actor.system.fatigue.value - fatigueUsed),
                "system.autoCombat.prefDefenseType": selectedDefenseType,
                "system.autoCombat.prefWeapon": selectedWeaponId
            });
            if (selectedWeaponId !== unarmedOption && selectedWeapon) {
                await selectedWeapon.update({
                    "system.info.lastDefUsed": getSelectedProfileOriginalIndex(),
                    "system.info.lastDefProfileId": getSelectedProfileEntry()?.key ?? ""
                });
            }

            let chosenIndex = null;
            let chosenWeaponId = getSelectedProfileOriginalIndex();

            switch (selectedDefenseType) {
                case "combat":
                    if (selectedWeaponId === "__unarmed__") {
                        chosenWeaponId = "__unarmed__";
                        chosenIndex = null;
                    } else {
                        chosenWeaponId = selectedWeaponId;
                        chosenIndex = getSelectedProfileOriginalIndex();
                    }
                    break;
                case "magic":
                    chosenWeaponId = null;
                    break;
                case "psychic":
                    chosenWeaponId = null;
                    break;
            } 
        
            const defenseDetails = {
                ...shieldSelection,
                baseValue: defBaseValue,
                finalValue: finalValue,
                formula: finalFormula,
                isPredetermined: !!definedDefense.value,
                defenseType: selectedDefenseType,           // combat / magic / psychic
                combatDefenseType: selectedCombatDefense,   // block / dodge
                armorType: chosenArmorType?.tag ?? null,
                armorFinal: armorFinalValue,
                weaponId: chosenWeaponId,                 // __unarmed__ / weapons
                profileIndex: chosenIndex
            };
            await autoDefenseRoll({actor, tokenId, defenseDetails, parentMessageId, resolutionType});
        }
    });
    dialog.render({ force: true });
}

async function autoDefenseRoll({actor, tokenId, defenseDetails, parentMessageId, resolutionType}) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/defensiveAutoRoll.hbs"
    let weapon; 
    let fumbleRange = 3; 
    let openRange = 90; 
    let isPredetermined;
    let actionName = "";
    let defenseName = "";
    let num = 0;

    if (
        defenseDetails.defenseType === "combat" &&
        defenseDetails.weaponId &&
        defenseDetails.weaponId !== "__unarmed__"
    ) {
        weapon = actor.items.get(defenseDetails.weaponId);
        if (!weapon) console.warn("Weapon not found even though a weapon was used for defense:", defenseDetails.weaponId);
        fumbleRange = weapon.system.derived.baseFumbleRange;
        openRange = weapon.system.derived.baseOpenRollRange;
        const profiles = Object.values(weapon.system.attacks ?? {});
        const profile = defenseDetails.profileIndex === -1
            ? weaponProfiles(weapon,"defensive")[0].profile
            : profiles[defenseDetails.profileIndex];
        isPredetermined = profile?.properties?.predetermined?.bool ?? false;
        actionName = weapon.name;
        defenseDetails.note = profile?.properties?.note?.bool ? profile.chatNote : "";
        defenseName = defenseDetails.combatDefenseType == "block" ? `${profile?.name ?? "Standard Defense"} ${game.i18n.localize("abfalter.block")}` : `${profile?.name ?? "Standard Defense"} ${game.i18n.localize("abfalter.dodge")}`;;
    } else {
        openRange = actor.system.rollRange.final;
        fumbleRange = actor.system.fumleRange.final;
        isPredetermined = defenseDetails.defenseType === "magic" && defenseDetails.isPredetermined === true;
        actionName = `${game.i18n.localize("abfalter." + defenseDetails.defenseType)}`;
        if (defenseDetails.defenseType == "combat" && defenseDetails.weaponId == "__unarmed__") {
            defenseName = defenseDetails.combatDefenseType == "block" ? `${game.i18n.localize("abfalter.unarmed")} ${game.i18n.localize("abfalter.block")}` : `${game.i18n.localize("abfalter.unarmed")} ${game.i18n.localize("abfalter.dodge")}`;
        } else {
            defenseName = defenseDetails.defenseType == "magic" ? game.i18n.localize("abfalter.defMagicProj") : game.i18n.localize("abfalter.psyProj");
        }
    }
    if (defenseDetails.baseValue > 199 && fumbleRange > 1) {
        fumbleRange -= 1;
    }

    const rollResult = await createRoll(actor, defenseDetails.finalValue, openRange, fumbleRange, isPredetermined);
    defenseDetails.formula = `(${rollResult.rolledDice}) + ${defenseDetails.formula}`;
    defenseDetails.defTypeName = actionName; // Name of the weapon / magic / psychic.
    defenseDetails.label = defenseName; // Name of profile / defense type

    const rollData = [];
    rollData[0] = {
        roll: rollResult.rolledDice, total: rollResult._total, doubles: rollResult.doubles, openRange: rollResult.openRange, fumbleLevel: rollResult.fumbleLevel,
        fumble: rollResult.fumble, explode: rollResult.explode, color: rollResult.color, formula: defenseDetails.formula, label: defenseDetails.label,
    };

    const isGM = game.user.isGM;
    const needsContinuation = rollResult.explode || rollResult.fumble;
    let status = "";
    if (isGM) {
        status = needsContinuation ? 'pending' : 'complete';
    } else {
        status = needsContinuation ? 'pending' : 'pendingGMAccept';
    }

    const basicInfo = rollHeader(actor, "def", tokenId);

    const content = await foundry.applications.handlebars.renderTemplate(template, { 
        basicInfo,
        rollData,
        actor,
        defenseDetails,
        status
    });

    const chatData = {
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actor: actor }),
        sound: CONFIG.sounds.dice,
        content: content,
        rolls: [rollResult],
        flags: {            
            abfalter: {
                customChatHeaderCard: true,
                basicInfo,
                defenseDetails: defenseDetails,
                rollData: rollData,
                num: num,
                defenseWorkflow: {
                    parentMessageId,
                    resolutionType,
                    defenderActorId: actor.id,
                    defTokenId: tokenId
                }
            } 
        }
    };

    const speakerMode = actor.system.rollRange.speaker; // "default" | "public" | "private"
    let rollMode;
    switch (speakerMode) {
    case "public":
        rollMode = "public";
        break;
    case "private":
        rollMode = "gm";
        break;
    default:
        rollMode = game.settings.get("core", "messageMode");
    }
    ChatMessage.applyMode(chatData, rollMode);
    const createdMessage = await ChatMessage.create(chatData);

    if (!needsContinuation) {
        if (isGM) {
            await finalizeDefenseMessage({
                defenseMessageId: createdMessage.id
            });
        }
    }
}

export async function autoDefContinuationRoll(msg, html, event) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/defensiveAutoRoll.hbs";
    const isGM = game.user.isGM;
    const continuationType = event.currentTarget.dataset.rollType;
    const rollFunction = {
        open: performOpenRoll,
        fumble: performFumbleRoll
    }[continuationType];
    if (!rollFunction) {
        throw new Error(`Unknown effect continuation type: ${continuationType}`);
    }
    const { actor, num, rollData } = await rollFunction(msg);
    const needsContinuation = Boolean(rollData[num]?.explode);
    const status = needsContinuation
        ? "pending"
        : isGM
            ? "complete"
            : "pendingGMAccept";

    const content =
        await foundry.applications.handlebars.renderTemplate(template, {
            basicInfo: msg.flags.abfalter.basicInfo,
            rollData,
            actor,
            defenseDetails: msg.flags.abfalter.defenseDetails,
            status
        });

    await msg.update({
        content,
        "flags.abfalter.rollData": rollData,
        "flags.abfalter.num": num
    });

    if (!needsContinuation && isGM) {
        await finalizeDefenseMessage({
            defenseMessageId: msg.id
        });
    }
}



/** Handles psychic & magic effect projection checks
 * @param {Actor} actor - The actor using the weapon.
 * @param {string} effectInfo - Has all values of matrix if complex.
 * @param {string} type - complex has matrix info | simple doesn't
 */
export async function effectProjDialogue({actor, effectInfo}) {
    const template = "systems/abfalter/templates/dialogues/prompt/effectProjCheck.hbs";
    const isMagic = effectInfo.type === "magic";
    let confirmed = false;
    const useProjection = effectInfo.useProj === true;
    const resistanceTypes = Array.isArray(effectInfo.resTypeList) ? effectInfo.resTypeList.filter(Boolean) : [];
    if (resistanceTypes.length === 0) {
        ui.notifications.warn(game.i18n.localize("abfalter.noResistanceType"));
        return;
    }

    let baseValue = 0;
    let bonusProj = Number(effectInfo.projBonus) || 0;
    let baseResValue = effectInfo.resValue;
    let finalResValue = baseResValue;
    let finalValue = 0;
    let finalFormula = "";
    let ppSpent = 0;


    if (effectInfo.type == "psychic") {
        baseValue = actor.system.toggles.psychicModuleStatus ? actor.system.pproj.atkModule : actor.system.pproj.finalOff;
    } else if (isMagic) {
        baseValue = spellProjectionValue(actor, effectInfo.projection);
    }

    const htmlContent = await foundry.applications.handlebars.renderTemplate(template, { isMagic });
    // Get Target Token & Prepare Combat Workflow
    let selectedTargetIds = Array.from(game.user.targets).filter(t => t?.actor).map(t => t.id);
    let targetHookId = null;

    const getCurrentSelectedTargetIds = () => {
        return Array.from(game.user.targets)
            .filter(t => t?.actor)
            .map(t => t.id);
    };
    const renderSelectedTargets = (htmlRoot) => {
        const targetListEl = htmlRoot.querySelector('#selectedTargetsList');
        if (!targetListEl) return;

        const tokens = selectedTargetIds
            .map(id => canvas.tokens?.get(id))
            .filter(Boolean);

        targetListEl.textContent = tokens.length
            ? tokens.map(t => t.name).join(", ")
            : game.i18n.localize("abfalter.none");
    };
    const syncSelectedTargets = (htmlRoot) => {
        selectedTargetIds = getCurrentSelectedTargetIds();
        renderSelectedTargets(htmlRoot);
        if (isMagic) {
            const rollButton = htmlRoot.querySelector('button[data-action="roll"]');
            if (rollButton) rollButton.disabled = selectedTargetIds.length === 0;
        }
    };
    const clearOptions = (el) => {
        if (el) el.innerHTML = "";
    };
    const appendOption = (el, { value, label, selected = false, dataset = {} }) => {
        if (!el) return;
        const option = document.createElement("option");
        option.value = String(value ?? "");
        option.textContent = label ?? "";
        if (selected) option.selected = true;

        for (const [key, val] of Object.entries(dataset)) {
            option.dataset[key] = String(val);
        }

        el.appendChild(option);
    };
    const updateRollButtonLabel = (dialog) => {
        const root = dialog.element;
        if (!root) return;

        const rollButton =
            root.querySelector('[data-action="roll"]') ||
            root.querySelector('button[data-action="roll"]');

        if (rollButton) {
            rollButton.textContent = useProjection
            ? `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`
            : game.i18n.localize("abfalter.dialogs.confirm");
            if (isMagic) rollButton.disabled = selectedTargetIds.length === 0;
        }

        //rollButton.disabled = isMatrixRoll && (potentialSpent < 10 || !selectedMatrixId);
    };
    const updateFinalValue = (html, dialog) => {
        if (!useProjection) {
            finalValue = 0;
            finalFormula = "";
            ppSpent = 0;

            updateRollButtonLabel(dialog);
            return;
        }

        if (isMagic && effectInfo.metaMagic?.defined) {
            finalValue = effectInfo.metaMagic.defined;
            finalFormula = definedProjectionFormula(finalValue);
            updateRollButtonLabel(dialog);
            return;
        }
        const modifierValue = Number(html.querySelector('#modifierMod')?.value) || 0;
        const selectedModifier = Number(html.querySelector('#modifierSelect')?.value) || 0;

        ppSpent = isMagic ? 0 : Number(html.querySelector('#ppDropdown')?.value) || 0;
        const ppBonus = isMagic ? 0 : ppSpent * actor.system.psySettings.projPPValueFinal;

        finalValue =
            baseValue +
            bonusProj +
            ppBonus +
            modifierValue +
            selectedModifier;

        finalFormula =
            `${baseValue}(${game.i18n.localize(isMagic ? "abfalter.mproj" : "abfalter.potential")}) + ` +
            (isMagic ? "" : `${bonusProj}(${game.i18n.localize("abfalter.matrixBonus")}) + ${ppBonus}(${game.i18n.localize("abfalter.pp")}) + `) +
            `${modifierValue}(${game.i18n.localize("abfalter.mod")}) + ` +
            `${selectedModifier}(${game.i18n.localize("abfalter.action")})`;

        updateRollButtonLabel(dialog);
    };

    const dialog = new diceDialogV2({
        window: {
            title: `${actor.name} - ${isMagic ? effectInfo.name : game.i18n.localize('abfalter.effectProjection')}`
        },
        position: {
            width: 400,
        },
        content: htmlContent,
        classes: ["baseAbfalterV2"],
        buttons: [
            {
                action: "roll",
                label: useProjection
                    ? `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`
                    : game.i18n.localize("abfalter.dialogs.confirm"),
                default: true,
                callback: () => {
                    confirmed = true;
                    return "roll";
                }
            },
            {
                action: "cancel",
                label: game.i18n.localize('abfalter.dialogs.cancel'),
                callback: () => {
                    confirmed = false;
                    return "cancel";
                }
            }
        ],
        onRender: async (html, dialogInstance) => {
            const modifierInput = html.querySelector('#modifierMod');
            const modifierSelect = html.querySelector('#modifierSelect');
            const ppDropdown = html.querySelector('#ppDropdown');
            const resInfo = html.querySelector("#resInfo");
            const resModifierInput = html.querySelector("#resMod");
            const ppMax = isMagic ? 0 : actor.system.psySettings.projMaxPPFinal;
            const availablePP = isMagic ? 0 : actor.system.psychicPoint.value;
            if (isMagic && effectInfo.metaMagic?.defined) for (const el of [modifierInput,modifierSelect]) if(el) el.disabled=true;
            const projectionControls = html.querySelector("#projectionControls");
            if (projectionControls) {
                 projectionControls.hidden = !useProjection;
            }

            const populatePPDropdown = () => {
                clearOptions(ppDropdown);
                const usablePP = Math.min(ppMax, availablePP);
                for (let i = 0; i <= usablePP; i++) {
                    appendOption(ppDropdown, {
                        value: i,
                        label: String(i),
                        selected: i === 0
                    });
                }
            };

            const populateModifierDropdown = () => {
                clearOptions(modifierSelect);
                for (let index = 0; index < 10; index++) {
                    const value = -25 * index;

                    appendOption(modifierSelect, {
                        value,
                        label: game.i18n.localize(`abfalter.activeAction${index + 1}`),
                        selected: index === 0
                    });
                }
            };

            const updateResistanceValue = html => {
                const resModifier = Number(html.querySelector("#resMod")?.value) || 0;
                finalResValue = baseResValue + resModifier;
                const finalValueDisplay = html.querySelector("#resFinalValue");
                if (finalValueDisplay) {
                    finalValueDisplay.textContent = String(finalResValue);
                }
            };

            const updateResistanceInfo = () => {
                if (!resInfo) return;

                const localizedResistanceTypes =
                    resistanceTypes.map(type =>
                        game.i18n.localize(
                            `abfalter.${String(type).toLowerCase()}`
                        )
                    );

                const infoParts = [];

                if (useProjection) {
                    infoParts.push(
                        `${game.i18n.localize("abfalter.projShort")}: ${baseValue}`
                    );

                    if (bonusProj !== 0) {
                        infoParts.push(
                            `${game.i18n.localize("abfalter.projBonus")}: ${bonusProj}`
                        );
                    }
                }

                infoParts.push(
                    `${game.i18n.localize("abfalter.resistance")}: ${baseResValue}`
                );

                infoParts.push(
                    `${game.i18n.localize("abfalter.resTypes")}: ` +
                    localizedResistanceTypes.join(", ")
                );

                resInfo.textContent = infoParts.join(" · ");
            };

            resModifierInput?.addEventListener("input", () => updateResistanceValue(html));
            modifierInput?.addEventListener("input", () => { updateFinalValue(html, dialogInstance) });
            ppDropdown?.addEventListener("change", () => { updateFinalValue(html, dialogInstance) });
            modifierSelect?.addEventListener("change", () => { updateFinalValue(html, dialogInstance) });

            updateResistanceValue(html);
            updateResistanceInfo()
            populatePPDropdown();
            populateModifierDropdown();
            updateFinalValue(html, dialogInstance);
            syncSelectedTargets(html);
            targetHookId = Hooks.on("targetToken", (user, token, targeted) => {
                if (user.id !== game.user.id) return;
                syncSelectedTargets(html);
            });
        },
        onClose: async (html) => {
            if (targetHookId !== null) {
                Hooks.off("targetToken", targetHookId);
                targetHookId = null;
            }
            if (isMagic) pendingSpellTargets.delete(effectInfo.spellMessageId);
            if (!confirmed) return;
            if (isMagic) {
                selectedTargetIds = getCurrentSelectedTargetIds();
                if (!canResolveSpellCard(effectInfo.spellMessageId, selectedTargetIds)) return;
            }

            if (useProjection && effectInfo.type === "psychic") {
                await actor.update({
                    "system.psychicPoint.value": Math.max(0, actor.system.psychicPoint.value - ppSpent)
                });
            }

            const workflow = createAttackWorkflow(actor, selectedTargetIds);

            const effectDetails = {
                actionName: effectInfo.type === "psychic"
                    ? game.i18n.localize("abfalter.psychic")
                    : game.i18n.localize("abfalter.magic"),
                label: effectInfo.name,

                effectType: effectInfo.type,
                useProj: useProjection,

                base: baseValue,
                value: finalValue,
                formula: finalFormula,
                resValue: finalResValue,
                resTypeList: resistanceTypes,

                resOnFailedProj: effectInfo.resOnFailedProj === true,
                failedProjResBonus: Number(effectInfo.failedProjResBonus) || 0,

                useAT: effectInfo.useAT,
                atLabel: effectInfo.atLabel,
                useImmunity: effectInfo.useImmunity === true,
                immunityType: effectInfo.immunityType ?? "",


                isFired: effectInfo.isFired,
                isInvisible: effectInfo.isInvisible,

                openRange: actor.system.rollRange.final,
                fumbleRange: actor.system.fumleRange.final,
                isPredetermined: isMagic && !!effectInfo.metaMagic?.defined,
            };

            if (isMagic) {
                Object.assign(effectDetails, {spellId: effectInfo.spellId, spellGrade: effectInfo.grade, resistanceATMultiplier: effectInfo.resistanceATMultiplier, pierceResistance:effectInfo.metaMagic?.pierce ?? 0});
                await resolveSpellCard(effectInfo.spellMessageId, () => effectRoll({actor, effectDetails, workflow}));
            } else {
                await finishPotentialMatrixMessage(effectInfo.potentialMsgId);
                await effectRoll({actor, effectDetails, workflow});
            }
        }
    });
    dialog.render({ force: true });
}

async function effectRoll({actor, effectDetails, workflow}) {
    if (!effectDetails.useProj) {
        await createEffectResolutionMessage({effectDetails, workflow});
        return;
    }
    const template = "systems/abfalter/templates/dialogues/diceRolls/effectRoll.hbs";
    let rollData = [];
    let num = 0;
    let fumbleRange = effectDetails.fumbleRange;
    const openRange = effectDetails.openRange;
    if (effectDetails.base > 199 && fumbleRange > 1) {
        fumbleRange -= 1;
    }

    const rollResult = await createRoll(
        actor,
        effectDetails.value,
        openRange,
        fumbleRange,
        effectDetails.isPredetermined
    );

    effectDetails.formula = `(${rollResult.rolledDice}) + ${effectDetails.formula}`;

    rollData[0] = {
        roll: rollResult.rolledDice,
        total: rollResult._total,
        doubles: rollResult.doubles,
        openRange: rollResult.openRange,
        fumbleLevel: rollResult.fumbleLevel,
        fumble: rollResult.fumble,
        explode: rollResult.explode,
        color: rollResult.color,
        formula: effectDetails.formula,
        label: effectDetails.label
    };

    const targetList = workflow.selectedDefenderIds
        .map(tokenId => canvas.tokens?.get(tokenId))
        .filter(Boolean)
        .map(token => {
            const targetActor = token.actor;
            const isOwner = targetActor?.testUserPermission(game.user, "OWNER");

            return {
                tokenId: token.id,
                actorId: targetActor?.id ?? null,
                name: token.name,
                view: rollVisibility(token.actor, "def", token.id),
                img: token.document?.texture?.src ?? targetActor?.img ?? "",
                canDefend: game.user.isGM || isOwner,
                state: workflow.targetStates[token.id] ?? {status: "pending"}
            };
        });

    const basicInfo = rollHeader(actor, "effect", workflow.attackerTokenId);

    const defendLocked = isEffectRollPendingResolution(rollData);

    const content = await foundry.applications.handlebars.renderTemplate(template, {
        basicInfo,
        rollData,
        actor,
        effectDetails,
        workflow,
        targetList,
        defendLocked
    });

    const chatData = {
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({actor}),
        sound: effectDetails.useProj ? CONFIG.sounds.dice : null,
        content,
        rolls: [rollResult],
        flags: {
            abfalter: {
                customChatHeaderCard: true,
                basicInfo,
                effectDetails,
                rollData,
                num,
                workflow,
            }
        }
    };

    const speakerMode = actor.system.rollRange.speaker;
    let rollMode;

    switch (speakerMode) {
        case "public":
            rollMode = "public";
            break;
        case "private":
            rollMode = "gm";
            break;
        default:
            rollMode = game.settings.get("core", "messageMode");
    }

    ChatMessage.applyMode(chatData, rollMode);
    await ChatMessage.create(chatData);
}

/** Helper function to derermine if the projection roll is fully completed.
 * @param {*} rollData 
 * @returns {Boolean}
 */
function isEffectRollPendingResolution(rollData) {
    if (!Array.isArray(rollData) || !rollData.length) return false;
    const lastRoll = rollData[rollData.length - 1];
    return Boolean(lastRoll?.explode || lastRoll?.fumble);
}

export async function effectContinuationRollFunction(msg, html, event) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/effectRoll.hbs";
    const continuationType = event.currentTarget.dataset.rollType;
    const rollFunction = {
        open: performOpenRoll,
        fumble: performFumbleRoll
    }[continuationType];
    if (!rollFunction) {
        throw new Error(`Unknown effect continuation type: ${continuationType}`);
    }
    const { actor, num, rollData } = await rollFunction(msg);

    const workflow = msg.flags.abfalter.workflow ?? {
        selectedDefenderIds: [],
        targetStates: {}
    };

    const targetList = workflow.selectedDefenderIds
        .map(tokenId => canvas.tokens?.get(tokenId))
        .filter(Boolean)
        .map(token => {
            const targetActor = token.actor;
            const isOwner = targetActor?.testUserPermission( game.user, "OWNER");
            return {
                tokenId: token.id,
                actorId: targetActor?.id ?? null,
                name: token.name,
                view: rollVisibility(token.actor, "def", token.id),
                img: token.document?.texture?.src ?? targetActor?.img ?? "",
                canDefend: game.user.isGM || isOwner,
                state: workflow.targetStates[token.id] ?? { status: "pending" }
            };
        });

    const defendLocked = isEffectRollPendingResolution(rollData);

    const content = await foundry.applications.handlebars.renderTemplate(template, {
        basicInfo: msg.flags.abfalter.basicInfo,
        rollData,
        actor,
        effectDetails: msg.flags.abfalter.effectDetails,
        workflow,
        targetList,
        defendLocked
    });

    await msg.update({
        content,
        "flags.abfalter.rollData": rollData,
        "flags.abfalter.num": num
    });
}

export async function effectResolverResistance({actor, resData}) {
    const template = "systems/abfalter/templates/dialogues/prompt/effectResolverResistance.hbs";

    const resTypeList = resData.resTypeList ?? [];
    if (!resTypeList.length) return;
    const toModelKey = (type) => type.charAt(0).toUpperCase() + type.slice(1);
    const resLabels = {
        Physical: game.i18n.localize("abfalter.physicalRes"),
        Disease: game.i18n.localize("abfalter.diseaseRes"),
        Poison: game.i18n.localize("abfalter.poisonRes"),
        Magic: game.i18n.localize("abfalter.magicRes"),
        Psychic: game.i18n.localize("abfalter.psychicRes")
    };
    const getResLabel = (type) => {
        const key = toModelKey(type);
        return resLabels[key] ?? `${key} Resistance`;
    };
    const getBaseValue = (type) => {
        const key = toModelKey(type);
        return Number(actor.system.resistances?.[key]?.final ?? 0);
    };
    const resOptions = resTypeList.map(type => ({
        value: type,
        label: getResLabel(type)
    }));

    const multipleResistances = resOptions.length > 1;
    let resType = resOptions[0].value;
    let resLabel = getResLabel(resType);
    let baseValue = getBaseValue(resType);
    let confirmed = false;
    let finalValue = baseValue;
    let finalFormula = "";

    const failedRes = resData.failedRes === true;

    const resBonus = failedRes
        ? Number(resData.resBonus) || 0
        : 0;

    const armorResBonus = Number(resData.armorResBonus) || 0;
    const pierceResBonus = Math.max(0,Number(resData.pierceResBonus)||0);
    const resistanceDifficulty = type => Number(resData.resValue) + (String(type).toLowerCase()==="magic" ? pierceResBonus : 0);
    const immunityType = String(resData.immunityType ?? "").toUpperCase();
    const immunityBonus = resData.useImmunity === true ? Number(resData.immunityBonus) || 0 : 0;

    const failedLabel = failedRes
        ? game.i18n.format("abfalter.failedPsyRes", { resBonus })
        : "";

    const htmlContent = await foundry.applications.handlebars.renderTemplate(template,
        {
            resOptions,
            multipleResistances,
            resType,
            resBonus,
            failedRes,
            failedLabel,
            immunityBonus,
            armorResBonus,
            immunityType
        }
    );

    const updateFinalValue = (html, dialog) => {
        const modifierValue = parseInt(html.querySelector('#modifierMod')?.value ?? 0, 10);
        resType = html.querySelector("#resistanceType")?.value ?? resOptions[0].value;
        resLabel = getResLabel(resType);
        baseValue = getBaseValue(resType);

        const difficulty = html.querySelector("#resistanceDifficultyPreview");
        if(difficulty) difficulty.textContent=`Resistance difficulty: ${resistanceDifficulty(resType)}${String(resType).toLowerCase()==="magic" && pierceResBonus ? ` (+${pierceResBonus} Pierce Resistances)` : ""}`;
        finalValue =
            baseValue +
            resBonus +
            armorResBonus +
            immunityBonus +
            modifierValue;

        finalFormula = [
            `${baseValue}(${game.i18n.localize("abfalter.value")})`,
            `${resBonus}(Failed Projection)`,
            ...(armorResBonus ? [`${armorResBonus}(AT)`] : []),
            ...(immunityBonus ? [`${immunityBonus}(${immunityType} ${game.i18n.localize("abfalter.immunity.label")})`] : []),
            `${modifierValue}(${game.i18n.localize("abfalter.mod")})`
        ].join(" + ");

        updateRollButtonLabel(dialog);
    };

    const updateRollButtonLabel = (dialog) => {
        const root = dialog.element;
        if (!root) return;

        const rollButton =
            root.querySelector('[data-action="roll"]') ||
            root.querySelector('button[data-action="roll"]');

        if (rollButton) {
            rollButton.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`;
        }
    };

    const dialog = new diceDialogV2({
        window: {
            title: `${actor.name} - ${resLabel}`
        },
        position: {
            width: 400,
        },
        content: htmlContent,
        classes: ["baseAbfalterV2"],
        buttons: [
            {
                action: "roll",
                label: `${game.i18n.localize("abfalter.dialogs.roll")}: ${finalValue}`,
                default: true,
                callback: () => {
                    confirmed = true;
                    return "roll";
                }
            },
            {
                action: "cancel",
                label: game.i18n.localize('abfalter.dialogs.cancel'),
                callback: () => {
                    confirmed = false;
                    return "cancel";
                }
            }
        ],
        onRender: async (html, dialogInstance) => {
            const modifierInput = html.querySelector('#modifierMod');
            const resistanceSelect = html.querySelector('#resistanceType');
            if(pierceResBonus) {
                const preview=document.createElement("small");preview.id="resistanceDifficultyPreview";
                resistanceSelect.closest("label").after(preview);
            }

            updateFinalValue(html, dialogInstance);
            resistanceSelect?.addEventListener('change', () => {
                updateFinalValue(html, dialogInstance);
            });

            modifierInput?.addEventListener('input', () => updateFinalValue(html, dialogInstance));
        },
        onClose: async (html) => {
            if (!confirmed) return;

            const rollDetails = {
                resType,
                resLabel,
                finalValue,
                formula: finalFormula,
                resValue: resistanceDifficulty(resType),
                sourceMessageId: resData.sourceMessageId,
                tokenId: resData.tokenId
            };
            await effeResRoll({actor, rollDetails});
        }
    });
    dialog.render({ force: true });
}

async function effeResRoll({actor, rollDetails}) {
    const template = "systems/abfalter/templates/dialogues/diceRolls/resistanceRoll.hbs"
    const pendingGMAccept = !game.user.isGM;
    let rollResult;
    let finalFormula = "";
    let unlucky = actor.system.rollRange.limits == "unlucky";

    rollResult = await Roll.create("1d100 + @bonus", { bonus: rollDetails.finalValue }).evaluate();
    rollResult.rolledDice = rollResult.dice[0].results[0].result;
    rollResult.color = "";
    rollResult.fumble = false;
    rollResult.explode = false;
    finalFormula = `(${rollResult.rolledDice}) + ` + rollDetails.formula;

    let difference = rollResult.total - rollDetails.resValue;
    let success = difference > 0;

    if (rollResult.rolledDice == 1) {
        rollResult.color = "fumbleRoll";
        rollResult.fumble = true;
        success = false;
    } else if (rollResult.rolledDice == 100 && !unlucky) {
        rollResult.color = "openRoll";
        rollResult.explode = true;
        success = true;
    } else {
        rollResult.color = "normalRoll";
    }

    const effectLabel = success
        ? game.i18n.localize("abfalter.effectResisted")
        : difference < 0
            ? game.i18n.format("abfalter.effectFailed", { difference: -difference })
            : game.i18n.localize("abfalter.failure");

    let basicInfo = {
        portrait: actor.prototypeToken.texture.src,
        name: actor.name,
        userName: game.user.isGM ? game.i18n.localize("abfalter.gm") : game.user.name
    };

    const view = rollVisibility(actor, "resistance", rollDetails.tokenId);
    const content = await foundry.applications.handlebars.renderTemplate(template, {
        rollResult: rollResult, 
        label: rollDetails.resLabel, 
        formula: finalFormula, 
        basicInfo: basicInfo,
        isEffectResolver: true,
        view,
        effectLabel,
        pendingGMAccept
    });
    
    const chatData = {
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actor }),
        sound: CONFIG.sounds.dice,
        content,
        flags: {            
            abfalter: {
                customChatHeaderCard: true,
                resistanceResult: {
                    sourceMessageId: rollDetails.sourceMessageId,
                    tokenId: rollDetails.tokenId,
                    success,
                    hideEffect: !!view.hideEffect,
                    accepted: false
                }
            } 
        }
    };

    const speakerMode = actor.system.rollRange.speaker; // "default" | "public" | "private"
    let rollMode;
    switch (speakerMode) {
        case "public":
            rollMode = "public";
            break;
        case "private":
            rollMode = "gm";
            break;
        default:
            rollMode = game.settings.get("core", "messageMode");
    }
    ChatMessage.applyMode(chatData, rollMode);
    const createdMessage = await ChatMessage.create(chatData);

    if (game.user.isGM && createdMessage) {
        await acceptEffectResistance({
            resistanceMessageId: createdMessage.id
        });
    }
}

export async function acceptEffectResistance({resistanceMessageId}) {
    if (!game.user.isGM) return;

    const resistanceMessage = game.messages.get(resistanceMessageId);
    if (!resistanceMessage) return;

    const result = resistanceMessage.flags?.abfalter?.resistanceResult;
    if (!result || result.accepted) return;

    const sourceMessage = game.messages.get(result.sourceMessageId);
    if (!sourceMessage) {
        ui.notifications.error("Original effect resolution message not found.");
        return;
    }

    const resolveData = foundry.utils.deepClone(
        sourceMessage.flags?.abfalter?.resolveData ?? {}
    );

    const defenderData = resolveData.defenderValues?.[result.tokenId];
    if (!defenderData) {
        ui.notifications.error("Original resistance target not found.");
        return;
    }

    if (!defenderData.requiresResistance || defenderData.resistanceAccepted) return;

    defenderData.resistanceAccepted = true;
    defenderData.resistanceMessageId = resistanceMessageId;
    // Older pending checks have no recorded outcome. Never infer failure from missing data.
    if (typeof result.success === "boolean") {
        defenderData.resistanceOutcome = result.success ? "resisted" : "failure";
        defenderData.hideResistanceOutcome = result.hideEffect || resistanceMessage.blind || !!resistanceMessage.whisper?.length;
    }

    await sourceMessage.update({
        content: await renderEffectResolution(resolveData, sourceMessage.flags.abfalter.basicInfo),
        "flags.abfalter.resolveData": resolveData
    });

    // Mark the resistance chat message as accepted.
    await resistanceMessage.update({
        "flags.abfalter.resistanceResult.accepted": true
    });
}






/** Shared chat visibility rules for generic and weapon utility rolls. */
function rollModeForActor(actor) {
    switch (actor.system.rollRange.speaker) {
        case "public": return "public";
        case "private": return "gm";
        default: return game.settings.get("core", "messageMode");
    }
}



/** Opens the trap dialogue for melee weapons.
 * @param {Actor} actor - The actor using the weapon.
 * @param {string} label - The label for the dialogue.
 * @param {string} wepId - The ID of the weapon being used.
 */
export async function openMeleeTrapDialogue(actor, label, wepId) {
    const weapon = actor.items.get(wepId);
    if (!weapon) return;
    const entries = weaponProfiles(weapon, "offensive").filter(entry => !entry.isFallback &&
        (Number(weapon.system.profilesVersion) ? entry.profile.properties?.trapping?.bool : !entry.profile.ignoreTrapping));
    if (!entries.length) {
        ui.notifications.error(game.i18n.localize("abfalter.trapError"));
        return;
    }
    const attacks = entries.map(entry => ({
        ...entry.profile,
        trappingType: Number(weapon.system.profilesVersion) && !entry.profile.customizeTrapping
            ? weapon.system.melee.trappingType : entry.profile.trappingType,
        trappingValue: Number(weapon.system.profilesVersion) && !entry.profile.customizeTrapping
            ? weapon.system.melee.trappingValue : entry.profile.trappingValue
    }));
    let selected = Math.max(0, entries.findIndex(e => e.key === weapon.system.info.lastWepProfileId));
    let modifier = 0;
    let confirmed = false;
    const template = "systems/abfalter/templates/dialogues/weaponPrompts/trapAtk.hbs";
    const content = await foundry.applications.handlebars.renderTemplate(template, { weapon, attacks, label });
    const dialog = new diceDialogV2({
        window: { title: game.i18n.localize("abfalter.trapAttack") },
        classes: ["baseAbfalterV2"], content,
        buttons: [
            {action:"roll", label:game.i18n.localize("abfalter.dialogs.roll"), default:true,
                callback:()=>{confirmed=true;return "roll";}},
            {action:"cancel", label:game.i18n.localize("abfalter.dialogs.cancel"),
                callback:()=>{confirmed=false;return "cancel";}}
        ],
        onRender: (html, instance) => {
            const select = html.querySelector("#attackSelect");
            const input = html.querySelector("#modifierMod");
            if (select) {
                select.replaceChildren();
                attacks.forEach((attack,index) => select.add(new Option(attack.name,String(index))));
                select.value = String(selected);
            }
            const refresh = () => {
                selected = Number(select?.value ?? selected);
                modifier = Number(input?.value ?? 0) || 0;
                const attack = attacks[selected];
                const amount = Number(attack.trappingValue ?? 0) + modifier;
                const formula = attack.trappingType === true ? String(amount) : `1d10 + ${amount}`;
                const button = instance.element?.querySelector('[data-action="roll"]');
                if (button) button.textContent = `${game.i18n.localize("abfalter.dialogs.roll")}: ${formula}`;
            };
            select?.addEventListener("change", refresh);
            input?.addEventListener("input", refresh);
            refresh();
        },
        onClose: async (html) => {
            if (!confirmed) return;
            selected = Number(html?.querySelector("#attackSelect")?.value ?? selected);
            modifier = Number(html?.querySelector("#modifierMod")?.value ?? modifier) || 0;
            const attack = attacks[selected];
            if (!attack) return;
            const value = Number(attack.trappingValue ?? 0) + modifier;
            await trapRoll(actor, {
                label: `${attack.name} ${game.i18n.localize("abfalter.trap")}`,
                name:attack.name, wepName:weapon.name, value,
                formula:`${attack.trappingValue}(${game.i18n.localize("abfalter.value")}) + ${modifier}(${game.i18n.localize("abfalter.mod")})`,
                type:attack.trappingType
            });
        }
    });
    return dialog.render({force:true});
}

/** Rolls the trap and sends the result to chat.
 * @param {Actor} actor - The actor using the weapon.
 * @param {Object} trapDetails - The details of the trap from openMeleeTrapDialogue.
 */
async function trapRoll(actor, trapDetails) {
    let baseDice = "1d10";
    let rollFormula = (trapDetails.type === true) ? `${trapDetails.value}` : `${baseDice} + ${trapDetails.value}`;

    const rollResult = await new Roll(rollFormula, actor).roll();
    rollResult.rolledDice = rollResult.total - trapDetails.value;

    rollResult.color = "";
    rollResult.fumble = false;
    rollResult.explode = false;

    switch (rollResult.rolledDice) {
        case 1:
            rollResult.color = "fumbleRoll";
            rollResult.fumble = true;
            rollResult.newTotal = rollResult.total - 3;
            trapDetails.formula = `(${rollResult.rolledDice} - 3) + ${trapDetails.formula}`;
            break;
        case 10:
            rollResult.color = "openRoll";
            rollResult.explode = true;
            rollResult.newTotal = rollResult.total + 2;
            trapDetails.formula = `(${rollResult.rolledDice} + 2) + ${trapDetails.formula}`;
            break;
        default:
            rollResult.color = "normalRoll";
            rollResult.newTotal = rollResult.total;
            trapDetails.formula = (trapDetails.type === true) ? `${trapDetails.formula}` : `(${rollResult.rolledDice}) + ${trapDetails.formula}`;
            break;
    }

    const template = "systems/abfalter/templates/dialogues/diceRolls/trapRoll.hbs"
    const content = await foundry.applications.handlebars.renderTemplate(template, {
        actor, rollResult, trapDetails, basicInfo: rollHeader(actor, "trap")
    });
    const chatData = {
        flags: {abfalter: {customChatHeaderCard: true}},
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actor: actor }),
        sound: CONFIG.sounds.dice,
        content: content
    };

    ChatMessage.applyMode(chatData, rollModeForActor(actor));
    await ChatMessage.create(chatData);
}

/** Opens the break dialogue for melee weapons.
 * @param {Actor} actor - The actor using the weapon.
 * @param {string} label - The label for the dialogue.
 * @param {string} wepId - The ID of the weapon being used.
 * @param {string} wepType - The type of the weapon (melee or ranged).
 */
export async function openMeleeBreakDialogue(actor, label, wepId, wepType) {
    const weapon = actor.items.get(wepId);
    if (!weapon) return;
    const entries = weaponProfiles(weapon, "offensive");
    if (!entries.length) return;
    let selected = Math.max(0, entries.findIndex(e => e.key === weapon.system.info.lastWepProfileId));
    let ammoId = null;
    let modifier = 0;
    let confirmed = false;
    const template = "systems/abfalter/templates/dialogues/weaponPrompts/weaponBreak.hbs";
    const content = await foundry.applications.handlebars.renderTemplate(template, {
        weaponType:wepType, weapon, attacks:entries.map(e=>e.profile),label
    });
    const dialog = new diceDialogV2({
        window:{title:`${weapon.name} ${game.i18n.localize("abfalter.breakRoll")}`},
        classes:["baseAbfalterV2"],content,
        buttons:[
            {action:"roll", label:game.i18n.localize("abfalter.dialogs.roll"), default:true,
                callback:()=>{confirmed=true;return "roll";}},
            {action:"cancel", label:game.i18n.localize("abfalter.dialogs.cancel"),
                callback:()=>{confirmed=false;return "cancel";}}
        ],
        onRender:(html,instance) => {
            const profileSelect = html.querySelector("#attackSelect");
            const ammoSelect = html.querySelector("#ammoDropdown");
            const modifierInput = html.querySelector("#modifierMod");
            if (profileSelect) {
                profileSelect.replaceChildren();
                entries.forEach((entry,index)=>profileSelect.add(new Option(entry.profile.name,String(index))));
                profileSelect.value = String(selected);
            }
            const updateAmmo = () => {
                const profile = entries[selected]?.profile;
                const ranged = (weapon.system.info.type === "hybrid" ? profile?.atkType : weapon.system.info.type) === "ranged";
                if (!ammoSelect) return;
                ammoSelect.replaceChildren();
                ammoSelect.disabled = true;
                ammoId = null;
                if (!ranged || !profile || !ammoRequirement(weapon,profile)) {
                    ammoSelect.add(new Option(game.i18n.localize("abfalter.none"),"none"));
                    return;
                }
                if (ammoMode(weapon) === "loaded") {
                    const loaded = ammoStats(weapon);
                    ammoId = loaded?.id ?? null;
                    ammoSelect.add(new Option(loaded?.name ?? "Unloaded",ammoId ?? "none"));
                } else if (ammoMode(weapon) === "direct") {
                    ammoSelect.disabled = false;
                    for (const item of weapon.parent?.items ?? []) {
                        if (item.type !== "ammo" || item.system.type !== "ammo" || Number(item.system.quantity) <= 0) continue;
                        ammoSelect.add(new Option(`${item.name} (${item.system.quantity})`,item.id));
                    }
                    ammoId = ammoSelect.value || null;
                    const preferred = weapon.system.ranged.selectedAmmo;
                    if (ammoId && Array.from(ammoSelect.options).some(o=>o.value===preferred)) ammoId=preferred;
                    if (ammoId) ammoSelect.value=ammoId;
                } else {
                    ammoSelect.add(new Option(game.i18n.localize("abfalter.none"),"none"));
                }
            };
            const refresh = () => {
                const profile = entries[selected]?.profile;
                if (!profile) return;
                modifier = Number(modifierInput?.value ?? 0) || 0;
                const ranged = (weapon.system.info.type === "hybrid" ? profile.atkType : weapon.system.info.type) === "ranged";
                const ammo = ranged && ammoRequirement(weapon,profile) ? ammoStats(weapon,ammoId) : null;
                const value = resolvedAttack(weapon,profile,ammo).breakage + modifier;
                const button = instance.element?.querySelector('[data-action="roll"]');
                if (button) button.textContent=`${game.i18n.localize("abfalter.dialogs.roll")}: ${value} + 1d10`;
            };
            profileSelect?.addEventListener("change", () => {
                selected = Number(profileSelect.value); updateAmmo(); refresh();
            });
            ammoSelect?.addEventListener("change", () => {
                if (ammoMode(weapon) !== "direct") return;
                ammoId = ammoSelect.value; refresh();
            });
            modifierInput?.addEventListener("input",refresh);
            updateAmmo(); refresh();
        },
        onClose:async (html) => {
            if (!confirmed) return;
            selected=Number(html?.querySelector("#attackSelect")?.value ?? selected);
            modifier=Number(html?.querySelector("#modifierMod")?.value ?? modifier) || 0;
            const profile=entries[selected]?.profile;
            if (!profile) return;
            const ranged = (weapon.system.info.type === "hybrid" ? profile.atkType : weapon.system.info.type) === "ranged";
            const ammo = ranged && ammoRequirement(weapon,profile) ? ammoStats(weapon,ammoId) : null;
            const base = resolvedAttack(weapon,profile,ammo).breakage;
            await breakRoll(actor, {
                label:`${profile.name} ${game.i18n.localize("abfalter.breakageShort")}`,
                name:profile.name, wepName:weapon.name, wepType:ranged ? "ranged":"melee",
                value:base+modifier,
                formula:`${base}(${game.i18n.localize("abfalter.value")}) + ${modifier}(${game.i18n.localize("abfalter.mod")})`,
                ammoName:ammo?.name ?? ""
            });
        }
    });
    return dialog.render({force:true});
}

/** Rolls the break and sends the result to chat.
 * @param {Actor} actor - The actor using the weapon.
 * @param {Object} breakDetails - The details of the break from openMeleeBreakDialogue.
 */
async function breakRoll(actor, breakDetails) {
    let baseDice = "1d10";
    let rollFormula = `${baseDice} + ${breakDetails.value}`;

    const rollResult = await new Roll(rollFormula, actor).roll();
    rollResult.rolledDice = rollResult.total - breakDetails.value;

    rollResult.color = "";
    rollResult.fumble = false;
    rollResult.explode = false;

    switch (rollResult.rolledDice) {
        case 1:
            rollResult.color = "fumbleRoll";
            rollResult.fumble = true;
            rollResult.newTotal = rollResult.total - 3;
            breakDetails.formula = `(${rollResult.rolledDice} - 3) + ${breakDetails.formula}`;
            break;
        case 10:
            rollResult.color = "openRoll";
            rollResult.explode = true;
            rollResult.newTotal = rollResult.total + 2;
            breakDetails.formula = `(${rollResult.rolledDice} + 2) + ${breakDetails.formula}`;
            break;
        default:
            rollResult.color = "normalRoll";
            rollResult.newTotal = rollResult.total;
            breakDetails.formula = `(${rollResult.rolledDice}) + ${breakDetails.formula}`;
            break;
    }

    const template = "systems/abfalter/templates/dialogues/diceRolls/breakRoll.hbs"
    const content = await foundry.applications.handlebars.renderTemplate(template, {
        actor, rollResult, breakDetails, basicInfo: rollHeader(actor, "break")
    });
    const chatData = {
        flags: {abfalter: {customChatHeaderCard: true}},
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actor: actor }),
        sound: CONFIG.sounds.dice,
        content: content
    };
    
    ChatMessage.applyMode(chatData, rollModeForActor(actor));
    await ChatMessage.create(chatData);
}
