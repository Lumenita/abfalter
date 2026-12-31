import { supernaturalShieldSourceTypes, shieldMaintenanceChoices } from "../utilities/supernatural-shield.js";
import { spellGrades, spellMechanicEditor } from "../utilities/spell-system.js";
import { ammoMode, loadedCount, loadWeaponAmmo, unloadWeaponAmmo, sortedProfileIds, profileSortUpdate } from "../utilities/weapon-system.js";
import { genericDialogs } from "../dialogs.js";
import { abfalterSettingsKeys } from "../utilities/abfalterSettings.js";

const { sheets, ux } = foundry.applications;

export default class abfalterItemSheet extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.sheets.ItemSheetV2) {
    static DEFAULT_OPTIONS = {
        tag: "form",
        classes: ["abfalter", "sheet", "item"],
        dragDrop: [{ dragSelector: ".draggable", dropSelector: null }],
        position: {
            width: 550,
            height: "auto"

        },
        form: {
            submitOnChange: true,
            closeOnSubmit: false,
            submitOnClose: true
        },
        window: {
            resizable: true
        },
        actions: {
            toggleValue: this.#toggleValue,
            itemToggleEachValue: this.#itemToggleEachValue, // Toggles values within #each handlebar
            kiAbilityToggle: this.#kiAbilityToggle,
            addWepAtk: this.#addWepAtk,
            moveWepAtk: this.#moveWepAtk,
            migrateWepProfiles: this.#migrateWepProfiles,
            loadWeaponAmmo: this.#loadWeaponAmmo,
            unloadWeaponAmmo: this.#unloadWeaponAmmo,
            removeWepAtk: this.#removeWepAtk,
            wepAtkToggle: this.#atkToggle,
            addElanGift: this.#addElanGift,
            removeElanGift: this.#deleteElanGift,
            viewEffect: this.#viewEffect,
            deleteEffect: this.#deleteEffect,
            createEffect: this.#createEffect,
            toggleEffect: this.#toggleEffect,
        }
    }

    static PARTS = {
        header: { scrollable: [""], template: "systems/abfalter/templates/item/partials/item-header.hbs" },
        tabs: { scrollable: [""], template: "systems/abfalter/templates/item/partials/item-tabs.hbs" },
        description: {scrollable: [""], template: "systems/abfalter/templates/item/partials/item-description.hbs"},
        details: { scrollable: [""], template: "dynamic" },
        profiles: {scrollable: [""], template: "systems/abfalter/templates/item/unique/wep-profiles.hbs"},
        gifts: {scrollable: [""], template: "systems/abfalter/templates/item/unique/elan-gifts.hbs"},
        dpCosts: {scrollable: [""], template: "systems/abfalter/templates/item/unique/class-dpCosts.hbs"},
        effects: {scrollable: [""], template: "systems/abfalter/templates/item/partials/item-effects.hbs"},
    }

    static TABS = {
        primary: {
            tabs: [
                { id: "description" },
                { id: "details" },
                { id: "profiles" },
                { id: "gifts" },
                { id: "dpCosts" },
                { id: "effects" },
            ],
            initial: "description",
        }
    }

    _configureRenderParts(options) {
        const { header, tabs, description, details, effects, profiles, gifts, dpCosts } = super._configureRenderParts(options);
    
        const itemType = this.item.type;
        details.template = `systems/abfalter/templates/item/details/${itemType}.hbs`;
        const parts = { header, tabs, description };

        if (this.document.limited) return;

        switch(itemType) {
            case "advantage":
            case "monsterPower":
            case "arsMagnus":
                parts.effects = effects;
                break;
            case "supernaturalShield":
            case "secondary":
            case "spell":
            case "ammo":
            case "kiAbility":
                parts.details = details;
                break;
            case "incarnation":
            case "invocation":
            case "mentalPattern":
            case "psychicMatrix":
            case "maintPower":
            case "zeonMaint":
            case "martialArt":
            case "kiSealCreature":
            case "kiTechnique":
            case "armor":
            case "inventory":
            case "backgroundInfo":
                parts.details = details;
                parts.effects = effects;
                break;
            case "elan":
                parts.details = details;
                parts.gifts = gifts;
                parts.effects = effects;
                break;
            case "weapon":
                parts.details = details;
                parts.profiles = profiles;
                parts.effects = effects;
                break;
            case "class":
                parts.details = details;
                parts.dpCosts = dpCosts;
                break;
            default:
                //case "proficiency":
                //case "spellPath":
                //case "discipline":
                //case "currency":
                break;
        }

        return parts;
    }
    
    _prepareTabs(group) {
        const tabs = super._prepareTabs(group);
        const itemType = this.item.type;

        if (itemType !== "elan") { delete tabs.gifts; }
        if (itemType !== "weapon") { delete tabs.profiles; }
        if (itemType !== "class") { delete tabs.dpCosts; }
        
        switch(itemType) {
            case "spellPath":
            case "discipline":
            case "currency":
                delete tabs.description;
                delete tabs.details;
                delete tabs.effects;
                break
            case "proficiency":
                delete tabs.details;
                delete tabs.effects;
                break;
            case "advantage":
            case "monsterPower":
            case "arsMagnus":
                delete tabs.details;
                break;
            case "supernaturalShield":
            case "secondary":
            case "spell":
            case "ammo":
            case "kiAbility":
                delete tabs.effects;
                break;
            default:
                break;
        }

        return tabs;
    }


    /**
     * V13 form submissions must supply actual Number values to schema NumberFields.
     * A missing data-dtype, a blank HTML number input, or duplicate legacy
     * weapon-detail controls can otherwise make an unrelated form change fail.
     * Keep this narrow: normalize only the ranged capacity field used
     * by the Profiles tab, and preserve the current value for invalid inputs.
     */
    _processFormData(event, form, formData) {
        const data = super._processFormData(event, form, formData);
        if (this.item.type !== "weapon" || !data.system?.ranged) return data;

        const ranged = data.system.ranged;
        const current = this.document.system.ranged;
        const has = key => Object.prototype.hasOwnProperty.call(ranged, key);

        if (has("magSizeMax")) {
            // Prefer our Profiles tab field if an older details template has
            // another input with the same name.
            const input = form.querySelector('.wepAmmoManagement [name="system.ranged.magSizeMax"]');
            const raw = input ? input.value : ranged.magSizeMax;
            const capacity = raw === "" || raw == null ? NaN : Number(raw);
            ranged.magSizeMax = Number.isFinite(capacity) && capacity >= 1
                ? Math.floor(capacity)
                : Math.max(1, Math.floor(Number(current.magSizeMax)) || 1);
        }
        return data;
    }

    async _prepareContext(options) {
        // DataModel.migrateData upgrades v1 overrides in memory. Persist the
        // converted single-field values before the player edits the sheet;
        // otherwise an old saved replacement-base could be added again on
        // the next render if the underlying document source is still v1.
        if (this.item.type === "weapon" &&
            Number(this.document._source?.system?.profilesVersion) === 1 &&
            Number(this.document.system.profilesVersion) === 2 &&
            !this._savingWeaponProfilesV2) {
            this._savingWeaponProfilesV2 = true;
            try {
                await this.document.update({
                    "system.attacks": foundry.utils.deepClone(this.document.system.attacks),
                    "system.profilesVersion": 2
                });
            } finally {
                this._savingWeaponProfilesV2 = false;
            }
        }
        const context = await super._prepareContext(options);

        context.item = this.item;
        context.document = this.document;
        context.system = this.document.system;
        context.systemFields = this.document.system.schema.fields;
        context.isEditable = this.isEditable;
        context.config = CONFIG.abfalter;
        context.effects = this.prepareActiveEffectCategories();

        switch (this.item.type) {
            case "supernaturalShield": {
                context.shieldSourceTypes = supernaturalShieldSourceTypes;
                const choices = shieldMaintenanceChoices(this.item.actor, this.item);
                const options = {"": game.i18n.localize("abfalter.supernaturalShield.noMaintenance")};
                for (const item of choices) {
                    const status = game.i18n.localize(item.system.equipped ? "abfalter.supernaturalShield.active" : "abfalter.supernaturalShield.inactive");
                    options[item.id] = `${item.name} (${status})`;
                }
                if (this.item.system.maintenanceId && !Object.hasOwn(options, this.item.system.maintenanceId)) {
                    options[this.item.system.maintenanceId] = game.i18n.localize("abfalter.supernaturalShield.unavailableMaintenance");
                }
                context.shieldMaintenanceOptions = options;
                break;
            }
            case "advantage": {
                context.advObjList = CONFIG.abfalter.advDropdown;
                break;
            }
            case "secondary": {
                context.customSecObjList = CONFIG.abfalter.customSecondaryDropdown;
                break;
            }
            case "proficiency": {
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description);
                context.proficiencyObjList = CONFIG.abfalter.proficiencyDropdown;
                break;
            }
            case "elan": {
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description);
                context.enrichedGain = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.gain);
                context.enrichedGainUpper = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.gainUpper);
                context.enrichedLose = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.lose);

                const gifts = this.item.system.gifts ?? {};

                for (const gift of Object.values(gifts)) {
                    gift.enrichedDesc = await foundry.applications.ux.TextEditor.enrichHTML(gift.desc || "", {
                        async: true
                    });
                }
                break;
            }
            case "backgroundInfo": {
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description);
                context.backgroundInfoObjList = CONFIG.abfalter.backgroundInfoDropdown;
                break;
                
            }
            case "monsterPower": {
                context.monsterTypeObjList = CONFIG.abfalter.MonsterPowerDropdown;
                break;
            }
            case "spell": {
                context.actionObjList = CONFIG.abfalter.ActionDropdown;
                context.spellTypeObjList = CONFIG.abfalter.spellTypeDropdown;
                context.spellProjObjList = CONFIG.abfalter.spellProjDropdown;
                context.spellMaintTypeObjList = CONFIG.abfalter.spellMaintTypeDropdown;
                context.spellBoughtObjList = CONFIG.abfalter.spellBoughtDropdown;
                context.spellRollTypeObjList = { ...CONFIG.abfalter.psyTypeDropdown, healing: "abfalter.healing" };
                context.atTypeObjList = CONFIG.abfalter.damageTypeDropdown;
                context.eleImmunityObjList = CONFIG.abfalter.eleImmunityDropdown;
                const editor = spellMechanicEditor(this.item.system);
                context.spellOptions = editor.options;
                context.spellGrades = spellGrades.map((key, index) => ({ key, number: index + 1, label: CONFIG.abfalter.spellMaintLevelDropdown[key], grade: this.item.system[key], mechanics: editor.grades[index] }));
                break;
            }
            case "zeonMaint": {
                context.zeonMaintObjList = CONFIG.abfalter.zeonMaintDropdown;
                context.zeonLevelObjList = CONFIG.abfalter.spellMaintLevelDropdown;
                context.spellOptions = Object.fromEntries(this.item.system.spellList.map(i => [i.id, i.name]));
                break;
            }

            // Pyschic Tab
            case "mentalPattern": {
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description ?? "",
                    { async: true }
                );
                context.enrichedPenalty = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.penalty ?? "",
                    { async: true }
                );
                break;
            }
            case "maintPower": {
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description ?? "",
                    { async: true }
                );
                const actor = this.item.actor;
                const maxPP = actor?.system.psySettings.maintMaxPPFinal || 5;
                context.ppInvestedObjList = Object.fromEntries(
                    Array.from({ length: maxPP + 1 }, (_, i) => [i, String(i)])
                );
                context.matricesOptions = Object.fromEntries(this.item.system.matricesList.map(i => [i.id, i.name]));

                break;
            }
            case "psychicMatrix": {
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description ?? "",
                    { async: true }
                );
                const matrices = this.item.system.matrixDetails ?? {};                
                for (const [key, matrix] of Object.entries(matrices)) {
                    matrix.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(matrix.description ?? "",
                        { async: true }
                    );
                };
                context.atTypeObjList = CONFIG.abfalter.damageTypeDropdown;
                context.psyTypeObjList = CONFIG.abfalter.psyTypeDropdown;
                context.actionObjList = CONFIG.abfalter.ActionDropdown;
                context.yesnoObjList = CONFIG.abfalter.yesnoDropdown;
                context.eleImmunityObjList = CONFIG.abfalter.eleImmunityDropdown;
                context.matrixLevelObjList = {
                    1: "1",
                    2: "2",
                    3: "3"
                };
                context.ppInvestedObjList = Object.fromEntries(
                    Array.from({ length: 11 }, (_, i) => [i, String(i)])
                );
                break;
            }
            // Ki Tab
            case "kiAbility": {
                context.indentTypeList = CONFIG.abfalter.indentTypeDropdown;
                break;
            }
            case "arsMagnus": {
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description);
                break;
            }
            case "kiSealCreature": {
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description);
                break;
            }
            case "martialArt": {
                const system = this.item.system;
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description);
                context.martialArtsCatObjList = CONFIG.abfalter.martialArtsCatDropdown;
                context.martialArtsDegreeObjList = this.item.system.category == "basic" ? CONFIG.abfalter.martialArtsDegreeDropdown : CONFIG.abfalter.martialArtsDegreeTwoDropdown;
                const isAdvanced = system.category === "advanced";
                const degrees = isAdvanced
                    ? ["base", "arcane"]
                    : ["base", "advanced", "supreme"];
                context.martialArtDegrees = degrees.map(degree => ({
                    degree,
                    label: isAdvanced
                        ? CONFIG.abfalter.martialArtsDegreeTwoDropdown[degree]
                        : CONFIG.abfalter.martialArtsDegreeDropdown[degree],
                    path: `system.${isAdvanced ? "advDegrees" : "baseDegrees"}.${degree}`,
                    data: isAdvanced
                        ? system.advDegrees[degree]
                        : system.baseDegrees[degree],
                    isAdvanced
                }));
                break;
            }
            case "kiTechnique": {
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description);
                context.kiFrequencyObjList = CONFIG.abfalter.kiFrequencyDropdown;
                context.kiActionTypeObjList = CONFIG.abfalter.kiActionTypeDropdown;
                context.kiMaintObjList = CONFIG.abfalter.kiMaintDropdown;
                break;
            }
            // Armory Tab
            case "armor": {
                context.currencyOptions = Object.fromEntries(this.item.system.priceListIds.map(i => [i.id, i.name]));
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description ?? "",
                    { async: true }
                );

                context.weightList = CONFIG.abfalter.weightDropdown;
                context.equipmentTypeList = CONFIG.abfalter.equipmentTypeDropdown;
                context.armorTypeList = CONFIG.abfalter.armorTypeDropdown;
                context.layerTypeList = CONFIG.abfalter.layerTypeDropdown;
                break;
            }
            case "weapon": {
                context.currencyOptions = Object.fromEntries(this.item.system.priceListIds.map(i => [i.id, i.name]));
                context.ammoOptions = Object.fromEntries(this.item.system.ranged.ammoIds.map(i => [i.id, i.name]));
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description ?? "",
                    { async: true }
                );
                context.weightList = CONFIG.abfalter.weightDropdown;
                context.distanceLongList = CONFIG.abfalter.distanceLongDropdown;
                context.wepProfileAtkTypeList = CONFIG.abfalter.wepProfileAtkTypeDropdown;
                context.customSecObjList = CONFIG.abfalter.customSecondaryDropdown;
                context.shieldObjList = CONFIG.abfalter.shieldDropdown;
                context.damageModObjList = CONFIG.abfalter.damageModDropdown;
                context.wepDamageTypeObjList = CONFIG.abfalter.wepDamageTypeDropdown;
                context.wepDamageTypeSpiritObjList = CONFIG.abfalter.wepDamageTypeSpiritDropdown;
                context.profileTypeList = {
                    offensive: game.i18n.localize("abfalter.offense"),
                    defensive: game.i18n.localize("abfalter.defense")
                };
                context.ammoHandlingOptions = { 
                    direct: game.i18n.localize("abfalter.ammoDirect"), 
                    loaded: game.i18n.localize("abfalter.ammoLoaded"), 
                    none: game.i18n.localize("abfalter.ammoNone") 
                };
                context.ammoInventoryEntries = (this.item.parent?.items?.filter(i => i.type === "ammo" && i.system.type === "ammo" && Number(i.system.quantity) > 0) ?? [])
                    .map(i=>({id:i.id,name:i.name,quantity:i.system.quantity}));
                context.ammoMode = ammoMode(this.item);
                context.loadedCount = loadedCount(this.item);
                context.loadedAmmoName = this.item.system.ranged.loadedAmmo?.name ?? "";
                context.isLoadedMode = context.ammoMode === "loaded";
                context.isDirectMode = context.ammoMode === "direct";
                context.legacyProfiles = !Number(this.item.system.profilesVersion) && Object.keys(this.item.system.attacks ?? {}).length > 0;
                context.sortedWeaponProfiles = Object.fromEntries(
                    sortedProfileIds(this.item.system.attacks).map(id => [id, this.item.system.attacks[id]])
                );
                context.weaponTypeList = CONFIG.abfalter.weaponTypeDropdown;
                context.vorpalAtkList = CONFIG.abfalter.vorpalAtkDropdown;

                const stripNone = (obj) => Object.fromEntries(Object.entries(obj).filter(([key]) => key !== "NONE"));
                context.profileDamageTypeObjList = CONFIG.abfalter.damageTypeDropdown;
                context.profileDamageTypeSpiritObjList = stripNone(CONFIG.abfalter.damageTypeSpiritDropdown);
                break;
            }
            case "ammo": {
                context.currencyOptions = Object.fromEntries(this.item.system.priceListIds.map(i => [i.id, i.name]));
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description ?? "",
                    { async: true }
                );

                context.consumableTypeList = CONFIG.abfalter.consumableTypeDropdown;
                context.wepDamageTypeObjList = CONFIG.abfalter.wepDamageTypeDropdown;
                context.wepDamageTypeSpiritObjList = CONFIG.abfalter.wepDamageTypeSpiritDropdown;
                context.weightList = CONFIG.abfalter.weightDropdown;
                break;
            }
            case "inventory": {
                context.currencyOptions = Object.fromEntries(this.item.system.priceListIds.map(i => [i.id, i.name]));
                context.weightList = CONFIG.abfalter.weightDropdown;
                context.lootTypeList = CONFIG.abfalter.lootTypeDropdown;
                break;
            }
            // Settings Tab
            case "class": {
                context.enrichedDesc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.description);
                context.classppBonusObjList = {
                    3: "+1 PP /3 lvls",
                    2: "+1 PP /2 lvls",
                    1: "+1 PP /1 lvls"
                }
                break;
            }

        }
        return context;
    }

    async _onRender(context, options) {
        await super._onRender(context, options);
        this.#dragDrop.forEach((d) => d.bind(this.element));

        for (const editor of this.element.querySelectorAll("prose-mirror")) {
            editor.addEventListener("focusout", () => {
                this.submit({ preventClose: true });
            });
        }

        const autoResizes = this.element.querySelectorAll("textarea.textarea-auto-resize");
        for (const textarea of autoResizes) {
            textarea.addEventListener("input", function () {
                if (this.nextElementSibling) {
                    this.nextElementSibling.textContent = this.value;
                }
            });
        }

        if (this.item.type === "weapon") {
            this._bindWeaponProfileDragDrop();
            // Preserve expanded profile settings across sheet rerenders
            this._openProfileSections ??= new Set();

            this.element.querySelectorAll(
                '#attack-list .profile[data-profile-id] details'
            ).forEach(details => {
                const profileId = details.closest(".profile").dataset.profileId;
                const section = details.querySelector("summary")?.textContent.trim();
                const key = `${profileId}:${section}`;

                // Restore previously expanded sections
                details.open = this._openProfileSections.has(key);

                // Remember whenever the user expands or collapses a section
                details.addEventListener("toggle", () => {
                    if (details.open) {
                        this._openProfileSections.add(key);
                    } else {
                        this._openProfileSections.delete(key);
                    }
                });
            });
            this.element.querySelector('select[name="system.ranged.ammoHandling"]')?.addEventListener("change",ev=>{
                if (loadedCount(this.item) > 0 && ev.currentTarget.value !== "loaded") {
                    ev.preventDefault();
                    ev.currentTarget.value = "loaded";
                    ui.notifications.warn("Unload the weapon before changing ammunition handling.");
                }
            });
        }

        // Reset Martial Art degree when category changes
        if (this.item.type === "martialArt") {
            this.element.querySelector('select[name="system.category"]')?.addEventListener("change", async (event) => {
                await this.item.update({
                    "system.category": event.target.value,
                    "system.degree": "base"
                });
            });
        }
    }

    static #toggleValue(ev) {
        ev.preventDefault();
        const target = ev.target.closest('[data-label][data-ability]');
        if (!target) return;
        const label = target.dataset.label;
        let value = target.dataset.ability;
        value = !(value === 'true');
        this.document.update({ [label]: value });
    }

    static #itemToggleEachValue(ev) {
        ev.preventDefault();
        const target = ev.target.closest("[data-path][data-value]");
        if (!target) return;
        const path = target.dataset.path;
        let value = target.dataset.value;
        value = !(value === 'true');
        this.document.update({ [path]: value });
    }

    static #kiAbilityToggle(ev) {
        ev.preventDefault();
        let value = ev.target.dataset.ability;
        let value2 = ev.target.dataset.ability2;
                if (value == "false" && value2 == "false") {
            value = true;
            value2 = false;
        } else if (value == "true" && value2 == "false") {
            value = true;
            value2 = true;
        } else {
            value = false;
            value2 = false;
        }
        this.document.update({ "system.bought": value, "system.bought2": value2 });
    }

    static async #addWepAtk(ev) {
        ev.preventDefault();
        if (!this.item.system.profilesVersion && Object.keys(this.item.system.attacks ?? {}).length) {
            ui.notifications.warn("Upgrade legacy profiles before adding new ones.");
            return;
        }
        const attacks = foundry.utils.deepClone(this.item.system.attacks ?? {});
        const type = this.item.system.info.type;
        const target = ev.target.closest("[data-role]");
        const role = target.dataset.role === "defensive" ? "defensive" : "offensive";
        const mode = type === "ranged" ? "ranged" : "melee";
        const sort = Math.max(-1, ...Object.values(attacks).map(p=>Number(p.sort ?? 0))) + 1;
        attacks[foundry.utils.randomID()] = {
            name: role === "offensive" ? "New Attack" : "New Defense",
            profileType: role, atkType: mode, wepType: type, sort, expand:true,
            attack:0,block:0,dodge:0,damage:0,atPen:0,breakage:0,damageMultiplier:1,
            ammoIndependent:false,ammoNoConsume:false,ammoCustomConsumption:false,
            ammoConsumption: this.item.system.ranged.ammoConsumption,
            damageType: this.item.system.primDmgT,
            properties: { ammunition: {bool:mode === "ranged"} },
            vorpalLocation: this.item.system.info.vorpalLocation,
            vorpalMod: this.item.system.info.vorpalMod,
            consumedValue:this.item.system.melee.throwConsumption,
            quantityConsumed:this.item.system.melee.returning,
            trappingType:this.item.system.melee.trappingType,
            trappingValue:this.item.system.melee.trappingValue,
            attackNote:"",chatNote:""
        };
        await this.document.update({"system.attacks": attacks,"system.profilesVersion":2});
    }

    /** Reorder only sort fields, leaving all custom profile settings untouched. */
    async _saveWeaponProfileOrder(ids) {
        await this.document.update(profileSortUpdate(ids));
    }

    static async #moveWepAtk(ev) {
        ev.preventDefault();
        const button = ev.target.closest('[data-action="moveWepAtk"]');
        if (!button) return;
        const { code, direction } = button.dataset;
        const ids = sortedProfileIds(this.item.system.attacks);
        const from = ids.indexOf(code);
        const to = from + (direction === "up" ? -1 : 1);
        if (from < 0 || to < 0 || to >= ids.length) return;
        [ids[from], ids[to]] = [ids[to], ids[from]];
        await this._saveWeaponProfileOrder(ids);
    }

    /** Drop above or below the hovered profile, respecting pointer position. */
    async _dropWeaponProfile(sourceId, targetId, after = false) {
        const ids = sortedProfileIds(this.item.system.attacks);
        const from = ids.indexOf(sourceId);
        if (from < 0 || !ids.includes(targetId) || sourceId === targetId) return;
        ids.splice(from, 1);
        ids.splice(ids.indexOf(targetId) + (after ? 1 : 0), 0, sourceId);
        await this._saveWeaponProfileOrder(ids);
    }

    _bindWeaponProfileDragDrop() {
        const rows = [...this.element.querySelectorAll('#attack-list .profile[data-profile-id]')];
        const clearHighlights = () => {
            for (const row of rows) row.style.outline = '';
        };

        for (const row of rows) {
            const handle = row.querySelector('.weapon-profile-drag-handle');
            if (!handle) continue;

            handle.addEventListener('dragstart', event => {
                this._draggingWeaponProfileId = row.dataset.profileId;
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', this._draggingWeaponProfileId);
            });

            handle.addEventListener('dragend', () => {
                this._draggingWeaponProfileId = null;
                clearHighlights();
            });

            row.addEventListener('dragover', event => {
                if (!this._draggingWeaponProfileId || this._draggingWeaponProfileId === row.dataset.profileId) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                clearHighlights();
                row.style.outline = '2px dashed var(--color-border-highlight, currentColor)';
            });

            row.addEventListener('drop', async event => {
                if (!this._draggingWeaponProfileId) return;
                event.preventDefault();
                event.stopPropagation();
                const sourceId = this._draggingWeaponProfileId;
                this._draggingWeaponProfileId = null;
                clearHighlights();
                const rect = (row.querySelector('.wepProfileName') ?? row).getBoundingClientRect();
                const after = event.clientY > rect.top + rect.height / 2;
                try {
                    await this._dropWeaponProfile(sourceId, row.dataset.profileId, after);
                } catch (error) {
                    console.error('Failed to reorder weapon profiles:', error);
                    ui.notifications.error('Unable to reorder profiles.');
                }
            });
        }
    }

    static async #migrateWepProfiles(ev) {
        ev.preventDefault();
        if (Number(this.item.system.profilesVersion)) return;
        const old = this.item.system.attacks ?? {};
        const migrated = {};
        let order = 0;
        const caps = this.item.system.properties;
        for (const [id, source] of Object.entries(old)) {
            const base = foundry.utils.deepClone(source);
            base.sort = order++;
            base.damageMultiplier = 1;
            for (const stat of ["attack", "block", "dodge", "damage", "atPen", "breakage"]) {
                base.properties ??= {};
                base.properties[stat] ??= {};
                if (!["attack", "block", "dodge", "damage"].includes(stat))
                    base.properties[stat].bool = false;
            }
            delete base.speed;
            delete base.overrideSpeed;
            delete base.speedBase;
            base.properties ??= {};
            const original = source.properties ?? {};
            base.properties.precision ??= {};
            base.properties.precision.bool = Boolean(caps.precision.bool && !original.precision?.bool && !source.ignorePrecision);
            for (const [prop, ignored, customized] of [
                ["vorpal", "ignoreVorpal", "customizeVorpal"],
                ["throwable", "ignoreThrown", "customizeThrowable"],
                ["trapping", "ignoreTrapping", "customizeTrapping"]
            ]) {
                base.properties[prop] ??= {};
                base[customized] = Boolean(original[prop]?.bool);
                base.properties[prop].bool = Boolean(caps[prop].bool && !source[ignored]);
            }
            base.ammoIndependent = Boolean(source.ignoreAmmo);
            base.ammoNoConsume = Boolean(source.rangedAmmoConsumed);
            base.ammoCustomConsumption = Boolean(original.ammunition?.bool);
            base.ammoConsumption = Number(source.rangedAmmoConsumedValue ?? this.item.system.ranged.ammoConsumption);
            base.properties.ammunition ??= {};
            base.properties.ammunition.bool = !base.ammoIndependent;
            if (source.profileType === "both") {
                const defense = foundry.utils.deepClone(base);
                defense.profileType = "defensive";
                defense.name += " (Defense)";
                defense.sort = order++;
                base.profileType = "offensive";
                migrated[foundry.utils.randomID()] = defense;
            }
            migrated[id] = base;
        }
        await this.document.update({"system.attacks": migrated,"system.profilesVersion":2});
    }

    static async #loadWeaponAmmo(ev) {
        ev.preventDefault();
        const id = ev.currentTarget.dataset.ammoId;
        const amount = Infinity;
        try {
            const moved = await loadWeaponAmmo(this.item,id,amount);
            ui.notifications.info(
                game.i18n.format("abfalter.loadedRounds", { moved })
            );
        } catch(error) { ui.notifications.warn(error.message); }
    }

    static async #unloadWeaponAmmo(ev) {
        ev.preventDefault();
        try {
            const moved = await unloadWeaponAmmo(this.item);
            ui.notifications.info(
                game.i18n.format("abfalter.unloadedRounds", { moved })
            );
        } catch(error) { ui.notifications.warn(error.message); }
    }

    static async #removeWepAtk(ev) {
        ev.preventDefault();
        const target = ev.target.closest('[data-code]');
        const key = target.dataset.code;

        const confirmed = await genericDialogs.confirm(
            game.i18n.localize("abfalter.removeProfile"),
            game.i18n.localize("abfalter.confirmRemAtkPrompt")
        );
        if (!confirmed) return;
        await this.item.update({
            [`system.attacks.${key}`]: new foundry.data.operators.ForcedDeletion()
        });
    }

    static async #atkToggle(ev) {
        const target = ev.target.closest('[data-label][data-code][data-value]');
        if (!target) return;
        const label = target.dataset.label;
        const key = target.dataset.code;
        let value = target.dataset.value;
        value = !(value === 'true');
        this.document.update({ [`system.attacks.${key}.${label}`]: value });
    }

    static #addElanGift(ev) {
        ev.preventDefault();
        const gifts = this.item.system.gifts;
        gifts[foundry.utils.randomID()] = {
            name: game.i18n.localize("abfalter.giftName"),
            req: 0,
            cost: 0,
            desc: "",
            expand: true,
            bought: false
        }
        
        this.document.update({ "system.gifts": gifts });
    }

    static #deleteElanGift(ev) {
        ev.preventDefault();
        const target = ev.target.closest('[data-code]');
        const key = target.dataset.code;

        new Dialog({
            title: "Remove Gift",
            content: game.i18n.localize('abfalter.confirmRemGiftPrompt'),
            buttons: {
                yes: {
                    label: game.i18n.localize('abfalter.yes'),
                    callback: () => {
                        this.item.update({ [`system.gifts.-=${key}`]: null });
                    }
                },
                no: {
                    label: game.i18n.localize('abfalter.no')
                }
            },
        }).render(true);
    }



    /**
     * AE inherited from Draw Steel System
     * 
    */
    prepareActiveEffectCategories() {
        const categories = {
            temporary: {
                type: 'temporary',
                label: game.i18n.localize('abfalter.tempEff'),
                effects: [],
            },
            passive: {
                type: 'passive',
                label: game.i18n.localize('abfalter.passEff'),
                effects: [],
            },
            inactive: {
                type: 'inactive',
                label: game.i18n.localize('abfalter.InEff'),
                effects: [],
            },
        };

        // Iterate over active effects, classifying them into categories
        for (const e of this.item.effects) {
        if (!e.active) categories.inactive.effects.push(e);
        else if (e.isTemporary) categories.temporary.effects.push(e);
        else categories.passive.effects.push(e);
        }

        // Sort each category
        for (const c of Object.values(categories)) {
        c.effects.sort((a, b) => (a.sort || 0) - (b.sort || 0));
        }
        return categories;
    }

    static async #viewEffect(event, target) {
        const effect = this._getEffect(target);
        effect.sheet.render(true);
        
    }

    static async #deleteEffect(event, target) {
        const effect = this._getEffect(target);
        await effect.deleteDialog();
    }

    static async #createEffect(event, target) {
        const aeCls = getDocumentClass("ActiveEffect");

        const effectData = {
            name: aeCls.defaultName({ type: target.dataset.type, parent: this.item }),
            origin: this.item.uuid
        };

        for (const [dataKey, value] of Object.entries(target.dataset)) {
            if (["action", "documentClass"].includes(dataKey)) continue;
            foundry.utils.setProperty(effectData, dataKey, value);
        }

        effectData.origin = this.item.uuid;

        await aeCls.create(effectData, { parent: this.item });
    }

    static async #toggleEffect(event, target) {
        const effect = this._getEffect(target);
        await effect.update({ disabled: !effect.disabled });
    }

    _getEffect(target) {
        const li = target.closest(".effect");
        return this.item.effects.get(li?.dataset?.effectId);
    }

    /**
     * DragDrop inherited from Draw Steel System
     * 
    */
    _canDragStart(selector) {
        // game.user fetches the current user
        return this.isEditable;
    }
    _canDragDrop(selector) {
        // game.user fetches the current user
        return this.isEditable;
    }
    _onDragStart(event) {
        const li = event.currentTarget;
        if ("link" in event.target.dataset) return;

        let dragData = null;

        // Active Effect
        if (li.dataset.effectId) {
            const effect = this.item.effects.get(li.dataset.effectId);
            dragData = effect.toDragData();
        }

        if (!dragData) return;

        // Set data transfer
        event.dataTransfer.setData("text/plain", JSON.stringify(dragData));
    }
    _onDragOver(event) { }

    async _onDrop(event) {
        const data = ux.TextEditor.implementation.getDragEventData(event);
        const item = this.item;
        const allowed = Hooks.call("dropItemSheetData", item, this, data);
        if (allowed === false) return;

        // Handle different data types
        switch (data.type) {
            case "ActiveEffect":
                return this._onDropActiveEffect(event, data);
        }
    }

    async _onDropActiveEffect(event, data) {
        const aeCls = getDocumentClass("ActiveEffect");
        const effect = await aeCls.fromDropData(data);
        if (!this.item.isOwner || !effect) return false;

        if (this.item.uuid === effect.parent?.uuid)
            return this._onEffectSort(event, effect);
        return aeCls.create(effect, { parent: this.item });
    }

    _onEffectSort(event, effect) {
        const effects = this.item.effects;
        const dropTarget = event.target.closest("[data-effect-id]");
        if (!dropTarget) return;
        const target = effects.get(dropTarget.dataset.effectId);

        // Don't sort on yourself
        if (effect.id === target.id) return;

        // Identify sibling items based on adjacent HTML elements
        const siblings = [];
        for (let el of dropTarget.parentElement.children) {
            const siblingId = el.dataset.effectId;
            if (siblingId && (siblingId !== effect.id))
                siblings.push(effects.get(el.dataset.effectId));
        }

        // Perform the sort
        const sortUpdates = foundry.utils.SortingHelpers.performIntegerSort(effect, {
            target,
            siblings,
        });
        const updateData = sortUpdates.map((u) => {
            const update = u.update;
            update._id = u.target._id;
            return update;
        });

        // Perform the update
        return this.item.updateEmbeddedDocuments("ActiveEffect", updateData);
    }

    get dragDrop() {
        return this.#dragDrop;
    }

    #createDragDropHandlers() {
        return this.options.dragDrop.map((d) => {
            d.permissions = {
                dragstart: this._canDragStart.bind(this),
                drop: this._canDragDrop.bind(this),
            };
            d.callbacks = {
                dragstart: this._onDragStart.bind(this),
                dragover: this._onDragOver.bind(this),
                drop: this._onDrop.bind(this),
            };
            return new ux.DragDrop.implementation(d);
        });
    }

    #dragDrop = this.#createDragDropHandlers();

}