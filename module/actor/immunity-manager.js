import { genericDialogs } from "../dialogs.js";
import { immunityActive, immunitySourceKind as sourceKind } from "../utilities/immunities.js";

const elemental = new Set(["energy", "heat", "cold", "ele"]);
const typeIcons = {
    physical: "icons/magic/defensive/armor-shield-barrier-steel.webp",
    energy: "icons/magic/defensive/barrier-shield-dome-blue-purple.webp",
    cut: "icons/skills/melee/hand-grip-sword-strike-orange.webp",
    imp: "icons/skills/melee/hand-grip-hammer-spiked-blue.webp",
    thr: "icons/skills/melee/spear-tips-triple-orange.webp",
    heat: "icons/skills/melee/shield-block-fire-orange.webp",
    cold: "icons/magic/water/barrier-ice-shield.webp",
    ele: "icons/magic/lightning/bolt-forked-blue-yellow.webp"
};
const conditions = ["always", "fixed", "relative", "higher"];
const limits = {fixed: [5, 10, 15, 20, 25, 30, 35, 40, 45], relative: [5, 10, 15, 20]};
const localize = key => game.i18n.localize(`abfalter.${key}`);

function sourceOptions(actor) {
    const sources = {turn: {}, daily: {}, maintPower: {}, kiTechnique: {}};
    for (const item of actor.items) {
        const kind = sourceKind(item);
        if (kind) sources[kind][item.id] = item.name;
    }
    return sources;
}

function normalizeRule(rule) {
    if (!elemental.has(rule.type) && rule.strength === "value") rule.strength = "full";
    if (rule.strength !== "value") rule.value = 0;
    if (!limits[rule.condition]?.includes(rule.threshold)) rule.threshold = 5;
    return rule;
}

export class ImmunityManager extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.sheets.ActorSheetV2) {
    static DEFAULT_OPTIONS = {
        classes: ["baseAbfalterV2", "immunityManager"],
        position: {width: 560, height: "auto"},
        window: {icon: "fa-solid fa-shield-halved"},
        form: {handler: function () {}, submitOnChange: false, closeOnSubmit: false},
        actions: {
            addImmunity: this.#add,
            expandImmunity: this.#expand,
            deleteImmunity: this.#remove,
            toggleImmunity: this.#toggle
        }
    };

    static PARTS = {
        manager: {
            template: "systems/abfalter/templates/actor/extensions/immunityManager.hbs",
            scrollable: [".immunityList"]
        }
    };

    #saved = JSON.stringify(this.actor.system.immunities);
    #rules = JSON.parse(this.#saved);
    #saving = false;
    #reveal = null;
    #expanded = new WeakSet();

    get title() {
        return `${this.actor.name} — ${localize("immunity.manager")}`;
    }

    async _prepareContext(options) {
        const context = await super._prepareContext(options);
        const current = JSON.stringify(this.actor.system.immunities);
        if (!this.#saving && current !== this.#saved) {
            this.#saved = current;
            this.#rules = JSON.parse(current);
        }
        const sources = sourceOptions(this.actor);
        const groups = {
            unlinked: localize("immunity.unlinked"),
            turn: localize("turnMaint"),
            daily: localize("dailyMaint"),
            maintPower: localize("immunity.psychic"),
            kiTechnique: localize("itemNames.kiTechnique")
        };
        context.types = Object.fromEntries(Object.keys(typeIcons).map(key => [key, localize(
            ["physical", "energy"].includes(key) ? `immunity.${key}` : key
        )]));
        context.conditions = Object.fromEntries(conditions.map(key => [key, localize(`immunity.${key}`)]));
        context.rules = this.#rules.map((rule, index) => {
            const item = rule.sourceId && this.actor.items.get(rule.sourceId);
            const group = rule.pendingSource || (rule.sourceId ? sourceKind(item) ?? "missing" : "unlinked");
            const choices = sources[group];
            const sourceLabel = group === "missing" ? localize("immunity.missing")
                : item ? `${groups[group]} · ${item.name}` : groups[group];
            const strengths = {half: localize("half"), full: localize("full")};
            if (elemental.has(rule.type)) strengths.value = localize("value");
            return {
                ...rule, strengths, index, group, sourceLabel,
                expanded: this.#expanded.has(rule),
                image: typeIcons[rule.type],
                displayName: rule.name?.trim(),
                typeLabel: context.types[rule.type],
                strengthLabel: rule.strength === "value" ? rule.value : strengths[rule.strength],
                limitLabel: rule.condition === "always" ? context.conditions.always
                    : game.i18n.format(`abfalter.immunity.summary.${rule.condition}`, {threshold: rule.threshold}),
                linked: group !== "unlinked",
                active: immunityActive(this.actor, rule),
                groups: group === "missing" ? {...groups, missing: sourceLabel} : groups,
                sources: choices && {"": localize(Object.keys(choices).length ? "immunity.choose" : "immunity.unavailable"), ...choices},
                thresholds: limits[rule.condition]?.map(value => ({value, label: String(value)})),
                numeric: rule.strength === "value"
            };
        });
        return context;
    }

    async _onRender(context, options) {
        await super._onRender(context, options);
        const list = this.element.querySelector(".immunityList");
        if (this.#reveal) {
            list.children[this.#rules.indexOf(this.#reveal)]?.scrollIntoView({block: "nearest"});
            this.#reveal = null;
        }
        this.#bindReorder(list);
        list.addEventListener("input", event => {
            const field = event.target.dataset.field;
            if (!field || !this.isEditable) return;
            const value = event.target.value;
            const section = event.target.closest("[data-index]");
            const rule = this.#rules[section.dataset.index];
            if (field === "value") {
                if (!event.target.validity.valid) return;
                rule.value = event.target.valueAsNumber;
                section.querySelector(".immunityStrength").textContent = value;
            } else if (field === "group") {
                rule.sourceId = "";
                rule.pendingSource = value === "unlinked" ? "" : value;
            } else {
                if (field === "sourceId") {
                    rule.pendingSource = value ? "" : section.querySelector('[data-field="group"]').value;
                }
                rule[field] = field === "threshold" ? Number(value) : value;
            }
            normalizeRule(rule);
            this.#persist();
        });
        list.addEventListener("change", event => {
            if (event.target.dataset.field === "value" && !event.target.validity.valid) {
                event.target.value = this.#rules[event.target.closest("[data-index]").dataset.index].value;
            }
        });
    }

    static #add() {
        if (!this.isEditable) return;
        const rule = {manualActive: false, sourceId: "", pendingSource: "", name: "", type: "physical", condition: "always",
            threshold: 5, strength: "full", value: 0};
        this.#expanded.add(rule);
        this.#rules.push(rule);
        this.#reveal = rule;
        return this.#persist();
    }

    static #expand(event, target) {
        const rule = this.#rules[target.closest("[data-index]").dataset.index];
        if (this.#expanded.has(rule)) this.#expanded.delete(rule);
        else this.#expanded.add(rule);
        return this.render();
    }

    static async #remove(event, target) {
        if (!this.isEditable) return;
        const rule = this.#rules[target.closest("[data-index]").dataset.index];
        if (!await genericDialogs.confirm(localize("immunity.remove"), localize("immunity.confirmRemove"))) return;
        const index = this.#rules.indexOf(rule);
        if (index < 0) return;
        this.#rules.splice(index, 1);
        return this.#persist();
    }

    static #toggle(event, target) {
        const rule = this.#rules[target.closest("[data-index]").dataset.index];
        if (!this.isEditable || rule.sourceId || rule.pendingSource) return;
        rule.manualActive = !rule.manualActive;
        return this.#persist();
    }

    #reorder(from, to) {
        if (!this.isEditable || from === to || !this.#rules[from] || !this.#rules[to]) return;
        const [rule] = this.#rules.splice(from, 1);
        this.#rules.splice(to, 0, rule);
        this.#reveal = rule;
        return this.#persist();
    }

    #bindReorder(list) {
        let dragged = null;
        const clear = () => list.querySelectorAll(".dropAbove, .dropBelow").forEach(row =>
            row.classList.remove("dropAbove", "dropBelow"));
        const dropAfter = (row, event) => {
            const rect = row.querySelector(".armoryItemContainer").getBoundingClientRect();
            return event.clientY > rect.top + rect.height / 2;
        };
        list.addEventListener("dragstart", event => {
            if (!this.isEditable || !event.target.closest(".immunityDragHandle")) return;
            dragged = event.target.closest("[data-index]");
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setDragImage(dragged.querySelector(".armoryItemContainer"), 12, 16);
            event.dataTransfer.setData("application/x-abfalter-immunity", dragged.dataset.index);
        });
        list.addEventListener("dragover", event => {
            if (!dragged) return;
            event.preventDefault();
            const row = event.target.closest("[data-index]");
            clear();
            if (!row || row === dragged) return;
            event.dataTransfer.dropEffect = "move";
            row.classList.add(dropAfter(row, event) ? "dropBelow" : "dropAbove");
        });
        list.addEventListener("drop", event => {
            if (!dragged) return;
            event.preventDefault();
            event.stopPropagation();
            const row = event.target.closest("[data-index]");
            clear();
            if (row && row !== dragged) {
                const from = Number(dragged.dataset.index);
                const boundary = Number(row.dataset.index) + Number(dropAfter(row, event));
                this.#reorder(from, boundary > from ? boundary - 1 : boundary);
            }
            dragged = null;
        });
        list.addEventListener("dragend", () => { dragged = null; clear(); });
    }

    // Serialize whole-array updates. Changes made during a write go into the next snapshot.
    async #persist() {
        if (this.#saving) return;
        this.#saving = true;
        try {
            let next = JSON.stringify(this.#rules);
            if (next === this.#saved) return this.render();
            while (next !== this.#saved) {
                if (JSON.stringify(this.actor.system.immunities) !== this.#saved) {
                    ui.notifications.warn(localize("immunity.conflict"));
                    break;
                }
                const updated = await this.actor.update({"system.immunities": JSON.parse(next)});
                if (!updated) throw new Error("Actor update cancelled");
                this.#saved = next;
                next = JSON.stringify(this.#rules);
            }
            if (next === this.#saved) return;
        } catch (error) {
            console.error("Abfalter | Could not save immunities", error);
            ui.notifications.error(localize("immunity.saveFailed"));
        } finally {
            this.#saving = false;
        }
        this.#saved = JSON.stringify(this.actor.system.immunities);
        this.#rules = JSON.parse(this.#saved);
        this.#reveal = null;
        if (this.rendered) await this.render();
    }
}
