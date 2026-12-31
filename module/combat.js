import { rollHeader } from "./utilities/abfalterSettings.js";
import { renderTemplates } from './utilities/renderTemplates.js';
import { templates } from './utilities/templates.js';
import { abfalterSettingsKeys } from "./utilities/abfalterSettings.js";
import { kiAccumulate, kiRemoveMaint, zeonAccumulate } from "./helpers/actorFunctions.js";


const SYSTEM_ID = "abfalter";
const PSYCHIC_POTENTIAL_FLAG = "remainingPsychicPotential";
const KI_ACCUMULATION_ROUND_FLAG = "kiAccumulationRound";
const ZEON_ACCUMULATION_ROUND_FLAG = "zeonAccumulationRound";
const ZEON_MAINTENANCE_ROUND_FLAG = "zeonMaintenanceRound";

function accumulationAmount(setting, choice, bulk) {
    if (setting === "alwaysFull") return "full";
    if (setting === "alwaysHalf" || bulk) return "half";
    return choice;
}


export default class abfalterCombat extends Combat {
	// Foundry runs this on the active GM, including the first round of combat.
	async _onStartRound(context) {
		await super._onStartRound(context);
		const {round} = context;
		if (round <= 0 || Number(this.getFlag(SYSTEM_ID, ZEON_MAINTENANCE_ROUND_FLAG)) >= round) return;

		const charged = new Set();
		for (const {actor} of this.combatants) {
			if (!actor?.system.toggles?.automaticZeon || charged.has(actor.uuid)) continue;

			// The sheet already totals only equipped turn spells, independently of accumulation.
			const pool = actor.system.zeon;
			if (!(pool?.turnMaint > 0 && pool.value > 0)) continue;

			await actor.update({"system.zeon.value": Math.max(0, pool.value - pool.turnMaint)});
			charged.add(actor.uuid);
		}

		if (charged.size) await this.setFlag(SYSTEM_ID, ZEON_MAINTENANCE_ROUND_FLAG, round);
	}

	/**
	* Advances combat to the next round after resetting
	* all round-based actor resources.
	*/
    async nextRound() {
        const result = await super.nextRound();
    	await this.resetRoundKi();
		await this.removeKiMaintenance();
        await this.resetRoundResources();
        await super.resetAll();

        return result;
    }

	/**
	* Resets all round-based resources.
	* @returns {Promise<void>}
	*/
	async resetRoundResources() {
		const updates = this.combatants
			.filter(combatant => combatant.actor)
			.map(combatant => ({
				_id: combatant.id,
				[`flags.${SYSTEM_ID}.${PSYCHIC_POTENTIAL_FLAG}`]:
					this.getMaximumPsychicPotential(combatant.actor)
			}));

		if (!updates.length) return;

		await this.updateEmbeddedDocuments("Combatant", updates);
	}

	/**
	* Returns an actor's maximum Psychic Potential.
	* @param {Actor} actor
	* @returns {number}
	*/
	getMaximumPsychicPotential(actor) {
		return Number(actor?.system.ppotential.final) || 0;
	}

	/**
	 * Finds this combat's combatant for an actor.
	 * @param {Actor} actor
	 * @returns {Combatant|null}
	 */
	getCombatantForActor(actor) {
		if (!actor) return null;
		return this.combatants.find(combatant => {
			if (actor.isToken) {
				return combatant.tokenId === actor.token?.id;
			}

			return combatant.actorId === actor.id;
		}) ?? null;
	}

	/**
	 * Returns the actor's remaining Psychic Potential.
	 *
	 * Outside combat, this returns the actor's full Potential.
	 * Inside combat, the value is stored on the Combatant.
	 * @param {Actor} actor
	 * @returns {Promise<number>}
	 */
	async getRemainingPsychicPotential(actor) {
		const maximum = this.getMaximumPsychicPotential(actor);
		const combatant = this.getCombatantForActor(actor);
		if (!combatant) return maximum

		const storedValue = combatant.getFlag(SYSTEM_ID, PSYCHIC_POTENTIAL_FLAG);
		if (storedValue !== undefined) { 
			return Number(storedValue) || 0;
		}

		await combatant.setFlag(
			SYSTEM_ID,
			PSYCHIC_POTENTIAL_FLAG,
			maximum
		);

		return maximum;
	}

	/**
	 * Spends Psychic Potential from a combatant.
	 *
	 * @param {Actor} actor
	 * @param {number} amount
	 * @returns {Promise<number>} New remaining Potential
	 */
	async spendPsychicPotential(actor, amount) {
		const combatant = this.getCombatantForActor(actor);

		/*
		 * Outside combat, Potential is not tracked.
		 */
		if (!combatant) { return this.getMaximumPsychicPotential(actor); }

		const spent = Math.max( 0, Number(amount) || 0 );
		const remaining = await this.getRemainingPsychicPotential(actor);
		if (spent > remaining) {
			throw new Error(`${actor.name} does not have enough remaining Psychic Potential.`);
		}
		const newRemaining = Math.max( 0, remaining - spent);

		await combatant.setFlag(
			SYSTEM_ID,
			PSYCHIC_POTENTIAL_FLAG,
			newRemaining
		);

		return newRemaining;
	}

	/**
	 * Restores one combatant's Psychic Potential.
	 *
	 * @param {Combatant} combatant
	 * @returns {Promise<void>}
	 */
	async resetPsychicPotential(combatant) {
		const actor = combatant?.actor;
		if (!actor) {
			throw new Error("The selected combatant does not have an actor.");
		}

		const maximumPotential = this.getMaximumPsychicPotential(actor);
		await combatant.setFlag(SYSTEM_ID, PSYCHIC_POTENTIAL_FLAG, maximumPotential);

		return maximumPotential;
	}

	// Query uses half on bulk initiative, where there is no individual dialog.
	async processAutomaticKi(actor, combatant, { kiAmount = null, removeHalf = false, bulk = false } = {}) {
		if (!actor.system.toggles?.automaticKi || !actor.system.toggles.accumulatingKi) return;

		const round = Math.max(Number(this.round) || 0, 1);
		if (Number(combatant.getFlag(SYSTEM_ID, KI_ACCUMULATION_ROUND_FLAG)) === round) return;

		const setting = actor.system.settings?.alwaysFullKiAccu ?? "query";
		const amount = accumulationAmount(setting, kiAmount, bulk);
		if (!amount) return;

		if (!bulk && setting === "query" && removeHalf)
			await kiAccumulate(actor, "removeHalf");

		await kiAccumulate(actor, amount);
		await combatant.setFlag(SYSTEM_ID, KI_ACCUMULATION_ROUND_FLAG, round);
	}

	async processAutomaticZeon(actor, combatant, { zeonAmount = null, bulk = false } = {}) {
		if (!actor.system.toggles?.automaticZeon || !actor.system.toggles.accumulatingZeon) return;

		const round = Math.max(Number(this.round) || 0, 1);
		if (Number(combatant.getFlag(SYSTEM_ID, ZEON_ACCUMULATION_ROUND_FLAG)) === round) return;

		const amount = accumulationAmount(actor.system.settings?.alwaysFullZeonAccu, zeonAmount, bulk);
		if (!amount) return;

		await zeonAccumulate(actor, amount);
		await combatant.setFlag(SYSTEM_ID, ZEON_ACCUMULATION_ROUND_FLAG, round);
	}

	async resetRoundKi() {
		for (const combatant of this.combatants) {
			const actor = combatant.actor;
			if (!actor) continue;

			// Turn off active techniques which are not maintained.
			const techniqueUpdates = actor.items
				.filter(item =>
					item.type === "kiTechnique" &&
					item.system.active &&
					!item.system.maintBool
				)
				.map(item => ({
					_id: item.id,
					"system.active": false
				}));

			if (techniqueUpdates.length)
				await actor.updateEmbeddedDocuments("Item", techniqueUpdates);
		}
	}

	async removeKiMaintenance() {
		for (const combatant of this.combatants) {
			if (combatant.actor) await kiRemoveMaint(combatant.actor);
		}
	}

	/**
	 * Initiative Roll and Rules
	 */
	async rollAll(options = {}) {
		return super.rollAll({ ...options, abfalterBulkRoll: true });
	}

	async rollNPC(options = {}) {
		return super.rollNPC({ ...options, abfalterBulkRoll: true });
	}

	async rollInitiative(ids, { updateTurn = false, messageOptions, abfalterBulkRoll  = false } = {}) {
		const correctedInitiative = game.settings.get("abfalter", abfalterSettingsKeys.Corrected_InitiativeRoll); 
		const correctedOpenRoll = game.settings.get("abfalter", abfalterSettingsKeys.Corrected_OpenRoll);

		if (typeof ids === "string") ids = [ids];

		for (const id of ids) {
			const combatant = this.combatants.get(id);
			const actor = combatant?.actor;
			if (!actor) continue;

			let dialogResult = { mod: 0 };
			if (!abfalterBulkRoll) {
				const round = Math.max(Number(this.round) || 0, 1);
				const kiProcessed = Number(combatant.getFlag(SYSTEM_ID, KI_ACCUMULATION_ROUND_FLAG)) === round;
				const zeonProcessed = Number(combatant.getFlag(SYSTEM_ID, ZEON_ACCUMULATION_ROUND_FLAG)) === round;
				dialogResult = await openInitiativeDialog(actor, kiProcessed, zeonProcessed);
				if (!dialogResult) continue;
			}

			const options = { ...dialogResult, bulk: abfalterBulkRoll };
			await this.processAutomaticKi(actor, combatant, options);
			await this.processAutomaticZeon(actor, combatant, options);

			const mod = Number(dialogResult.mod) || 0;
			const baseInit = actor.system.initiative.final ?? 0;

			const roll = await new Roll("1d100").evaluate();
			const baseRoll = roll.total;
			const fumbleRange = actor.system.fumleRange.final ?? 3;
			let openRange = actor.system.rollRange.final ?? 90;

			let total = baseRoll;
			let notes = `(${baseRoll})`;
			const isFumble = baseRoll <= fumbleRange;
			let hasExploded = false;

			if (isFumble) {
				const penalty = baseRoll === 1 ? -125 : baseRoll === 2 ? -100 : -75;
				total += penalty;
				notes += ` ${penalty}(Fumble Penalty)`;
			} else if (correctedInitiative) {
				const isDouble = baseRoll % 11 === 0 && baseRoll <= 99;
				let previousRoll = baseRoll;
				let rollCount = 0;
				const rollLimit = actor.system.rollRange.limits;
				rollLimit == "unlucky";

				let shouldExplode = rollLimit !== "unlucky" && (
					correctedOpenRoll
						? baseRoll === 100 || baseRoll >= openRange || (isDouble && baseRoll >= openRange)
						: baseRoll === 100 || baseRoll >= openRange || (isDouble && baseRoll > previousRoll)
				);

				if (correctedOpenRoll) {
					if (baseRoll >= openRange) openRange = Math.min(openRange + 1, 100);
				} else {
					if (baseRoll > openRange) openRange = Math.min(baseRoll, 100);
				}

				while (shouldExplode) {
					const extraRoll = await new Roll("1d100").evaluate();
					const rollValue = extraRoll.total;
					const isDoubleAgain = rollValue % 11 === 0 && rollValue <= 99;

					rollCount++;
					total += rollValue;
					notes += ` + ${rollValue}(Open Roll #${rollCount})`;
					hasExploded = true;

					if (correctedOpenRoll) {
						if (rollValue >= openRange) openRange = Math.min(openRange + 1, 100);

						shouldExplode =
							rollValue === 100 ||
							rollValue >= openRange ||
							(isDoubleAgain && rollValue > previousRoll);
					} else {
						if (rollValue > openRange) openRange = Math.min(rollValue, 100);
						shouldExplode =
							rollValue === 100 ||
							rollValue > openRange ||
							(isDoubleAgain && rollValue > previousRoll);
					}

					previousRoll = rollValue;
				}
			}

			const finalTotal = total + baseInit + mod;
			notes += ` + ${baseInit}(Base Ini) + ${mod}(Mod)`;

			const rollResult = {
				label: game.i18n.localize("abfalter.initiative"),
				result: notes,
				total: finalTotal,
				color: isFumble ? "fumble" : (hasExploded ? "open-roll" : ""),
				fumble: isFumble,
				explode: hasExploded
			};

			const rollData = [rollResult];
			const label = game.i18n.localize("abfalter.initiative");
			const content = await foundry.applications.handlebars.renderTemplate(
				"systems/abfalter/templates/dialogues/diceRolls/initiativeRoll.hbs",
				{ rollData, label, actor, basicInfo: rollHeader(actor, "initiative", combatant.tokenId) }
			);

			const chatData = {
				user: game.user.id,
				speaker: ChatMessage.getSpeaker({ actor }),
				sound: CONFIG.sounds.dice,
				content,
				flags: { rollData, actor, abfalter: {customChatHeaderCard: true} }
			};

			ChatMessage.applyMode(chatData, game.settings.get("core", "messageMode"));
			await ChatMessage.create(chatData);
			await this.setInitiative(id, finalTotal);
		}

		return this.update({ turn: 0 });
	}
}

export const openInitiativeDialog = (actor, kiAlreadyProcessed = false, zeonAlreadyProcessed = false) => {
    const {toggles = {}, settings = {}, maccu} = actor.system;
    return initiativeDialog({
        content: "Modifier",
        placeholder: "0",
        showKiOptions: toggles.automaticKi && toggles.accumulatingKi
            && (settings.alwaysFullKiAccu ?? "query") === "query" && !kiAlreadyProcessed,
        showZeonOptions: toggles.automaticZeon && toggles.accumulatingZeon
            && (settings.alwaysFullZeonAccu ?? "query") === "query" && !zeonAlreadyProcessed,
        zeonFull: maccu?.finalFull,
        zeonHalf: maccu?.finalHalf
    });
};

export const initiativeDialog = async ({ content, placeholder = "", showKiOptions = false, showZeonOptions = false, zeonFull, zeonHalf }) => {
    const [html] = await renderTemplates({
        name: templates.initiative,
        context: { content, placeholder, showKiOptions, showZeonOptions, zeonFull, zeonHalf }
    });

    return new Promise(resolve => {
        let done = false;
        const finish = value => {
            if (done) return;
            done = true;
            resolve(value);
        };

        class InitiativeDialogV2 extends foundry.applications.api.DialogV2 {
            async _onRender(context, options) {
                await super._onRender(context, options);
                this.element?.querySelector("#dialog-input")?.focus();
            }
        }

        const dlg = new InitiativeDialogV2({
            window: { title: "Initiative Roller" },
            position: { width: 400 },
            classes: ["baseAbfalterV2", "initiativeDialog"],
            content: html,
            buttons: [
                {
                    action: "submit",
                    label: "Continue",
                    default: true,
                    callback: (event, button) => {
                        const form = button.form;
                        finish({
                            mod: Number(form.elements["dialog-input"]?.value) || 0,
                            kiAmount: showKiOptions
                                ? form.elements.kiAmount?.value ?? "full"
                                : null,
                            zeonAmount: showZeonOptions ? form.elements.zeonAmount?.value ?? "full" : null,
                            removeHalf: showKiOptions
                                ? form.elements.removeHalf?.checked ?? false
                                : false
                        });
                    }
                },
                {
                    action: "cancel",
                    label: game.i18n.localize("abfalter.dialogs.cancel"),
                    callback: () => finish(null)
                }
            ]
        });

        const originalClose = dlg.close.bind(dlg);
        dlg.close = async (...args) => {
            finish(null);
            return originalClose(...args);
        };

        dlg.render(true);
    });
};