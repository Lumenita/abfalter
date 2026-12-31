// Purchased ranks and last-used choices are independent from spell item data.
export function metaMagicRanks(actor) {
    const bought = key => Number(actor.system.metaMagic?.[key]?.bought === true);
    const ranks = (key, count) => Array.from({length:count}, (_,i) => bought(i ? `${key}${i+1}` : key)).reduce((a,b)=>a+b,0);
    return {penetration:2*ranks("remProtection",3), offense:20*ranks("offExper",3), defense:20*ranks("defExper",3),
        accuracy:ranks("mysticAcc",2), energy:!!bought("eneControl"), pierce:5*ranks("pierceRes",2),
        defined:ranks("defMagicProj",7), regeneration:10*ranks("advZeonRegen",3), maximize:!!bought("maxSpells"), unlimited:!!bought("unlimitedZeon")};
}
const clamp = (value, max) => Math.max(0, Math.min(max, Math.floor(Number(value)||0)));
const expertiseClamp = (value,max) => Math.floor(clamp(value,max)/5)*5;
export const definedProjectionLevels = Object.freeze([ [120,10], [140,20], [180,40], [240,60], [280,80], [320,100], [440,200] ].map(([value,cost])=>Object.freeze({value,cost})));
export function definedProjectionChoice(actor, value) {
    return definedProjectionLevels.slice(0,metaMagicRanks(actor).defined).find(level=>level.value===Number(value)) ?? {value:0,cost:0};
}
export function definedProjectionFormula(value) {return `${value}(Defined Magic Projection)`;}
export function metaMagicSelection(actor, data, requested = {}) {
    const r = metaMagicRanks(actor);
    const attack = data?.isAttack === true;
    const defined = data?.isAttack || (data?.isEffect && data.useProj) || data?.isGenericProjection ? definedProjectionChoice(actor, requested.defined) : {value:0,cost:0};
    return {defined:defined.value, definedCost:defined.cost, penetration:attack && !data.mechanics?.ignoresAT ? clamp(requested.penetration,r.penetration) : 0,
        offense:attack && !defined.value ? expertiseClamp(requested.offense,r.offense) : 0,
        accuracy:attack && !!r.accuracy && (r.accuracy===2 || requested.accuracy === true),
        energy:attack && r.energy && requested.energy === true,
        pierce:data?.isEffect && data.useProj && String(data.classification).toLowerCase() === "spiritual" && data.resTypeList?.some(type=>String(type).toLowerCase()==="magic") ? r.pierce : 0};
}
export function metaMagicExtra(choice) {return 10*(choice?.penetration||0)+(choice?.offense||0)+(choice?.energy?10:0);}
export function metaMagicPreferences(actor) {return actor.flags?.abfalter?.spellMetaMagic ?? {};}
export function metaMagicPreferenceUpdate(actor, choice, data) {
    if (!data?.isAttack) return {};
    const old = metaMagicPreferences(actor), ranks=metaMagicRanks(actor), saved={...old};
    for (const key of ["penetration","offense","accuracy","energy"]) if (ranks[key] && !(key==="penetration" && data.mechanics?.ignoresAT) && !(key==="offense" && choice.defined)) saved[key]=choice[key];
    return {"flags.abfalter.spellMetaMagic":saved};
}
export function metaMagicCastCost(mode, base, extra, resources, definedCost=0) {
    const castTotal=base+extra, total=castTotal+definedCost, payable=(mode==="innate"?extra:castTotal)+definedCost;
    const refund=resources.unlimited && payable<=resources.zeon?Math.floor((payable-definedCost)/2):0;
    // Regular and Innate must meet the gross requirement; unrestricted bypasses base requirements.
    const shortages = [];
    function requireResource(key, available, required) {
        if (available < required) shortages.push({key, missing: required - available});
    }
    if (mode === "regular") requireResource("maccua", resources.accumulated, castTotal);
    if (mode === "innate") requireResource("minnate", resources.innate, castTotal);
    requireResource("spellCastZeonPool", resources.zeon, mode === "regular" ? total : extra + definedCost);
    const allowed = shortages.length === 0;
    const zeonSpent=Math.min(resources.zeon,payable-refund), accumulationSpent=mode==="regular"?castTotal:0;
    const update={};
    if(zeonSpent) update["system.zeon.value"]=resources.zeon-zeonSpent;
    if(accumulationSpent) update["system.maccu.actual"]=resources.accumulated-accumulationSpent;
    return {allowed,shortages,total,refund,zeonSpent,accumulationSpent,update};
}
export function pierceResistanceBonus(rank, damagePercent) {return Math.max(0,Math.floor((Number(damagePercent)||0)*2)) * Math.max(0,Number(rank)||0);}
export function defenseExpertiseValue(actor, choice) {return expertiseClamp(choice,Math.min(metaMagicRanks(actor).defense,Math.max(0,Number(actor.system.zeon.value)||0)));}

export function bindSpellToggle(button, initial, onChange) {
    function render(active) {
        button.setAttribute("aria-pressed", String(active));
        button.textContent = game.i18n.localize(active ? "abfalter.active" : "abfalter.inactive");
    }
    render(initial);
    button.addEventListener("click", () => {
        const active = button.getAttribute("aria-pressed") !== "true";
        render(active);
        onChange(active);
    });
}

// Shared DOM controls are local to each dialog; values are saved only on confirmation.
export function createMetaMagicControls(root, actor, anchor, onChange) {
    const r=metaMagicRanks(actor), draft={...metaMagicPreferences(actor)};
    const box=document.createElement("fieldset"); box.className="spellMetaMagic";
    const legend=document.createElement("legend"); legend.textContent="Meta-Magic"; box.append(legend);
    const rows={};
    const l = key => game.i18n.localize(`abfalter.${key}`);
    function addRange(key, label, max, step) {
        const row = document.createElement("label"), name = document.createElement("span");
        const input = document.createElement("input"), value = document.createElement("strong");
        row.className = "spellRange";
        name.textContent = label;
        input.type = "range";
        input.min = "0";
        input.max = String(max);
        input.step = String(step);
        input.value = String(step === 5 ? expertiseClamp(draft[key], max) : clamp(draft[key], max));
        // Follow the pointer continuously, but only price legal bonus increments.
        const refresh = (notify = false) => {
            const position = Number(input.value);
            input.style.setProperty("--filled", `${100 * position / max}%`);
            const bonus = Math.round(position / step) * step;
            if (notify && draft[key] === bonus) return;
            draft[key] = bonus;
            value.textContent = `+${bonus}`;
            input.setAttribute("aria-valuetext", value.textContent);
            if (notify) onChange();
        };
        refresh();
        input.addEventListener("input", () => refresh(true));
        // The first paid bonus can resize the dialog. Keep the same drag and
        // track coordinates even if the native range would lose its thumb.
        let drag = null;
        const move = event => {
            if (event.pointerId !== drag?.id) return;
            const fraction = (event.clientX - drag.start) / drag.width;
            input.value = String(max * Math.max(0, Math.min(1, fraction)));
            refresh(true);
        };
        input.addEventListener("pointerdown", event => {
            if (drag || event.button !== 0 || !event.isPrimary) return;
            event.preventDefault();
            input.focus({preventScroll: true});
            input.setPointerCapture(event.pointerId);
            const rect = input.getBoundingClientRect();
            const thumb = parseFloat(getComputedStyle(input).getPropertyValue("--spell-thumb")) || 17;
            const width = Math.max(1, rect.width - thumb);
            const start = rect.left + thumb / 2;
            const offset = event.clientX - (start + width * Number(input.value) / max);
            drag = {id: event.pointerId, width, start: start + (Math.abs(offset) <= thumb / 2 ? offset : 0)};
            input.step = "any";
            move(event);
        });
        input.addEventListener("pointermove", move);
        const snap = event => {
            if (!drag || (event.pointerId != null && event.pointerId !== drag.id)) return;
            if (event.type === "pointerup") move(event);
            const {id} = drag;
            drag = null;
            if (input.hasPointerCapture(id)) input.releasePointerCapture(id);
            input.step = String(step);
            input.value = String(draft[key]);
            refresh();
        };
        for (const event of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) {
            input.addEventListener(event, snap);
        }
        row.append(name, input, value);
        box.append(row);
        rows[key] = row;
    }
    function addToggle(key, label) {
        const row = document.createElement("div"), name = document.createElement("span");
        const button = document.createElement("button");
        row.className = "spellToggleRow";
        name.textContent = label;
        button.type = "button";
        button.className = "spellToggle";
        button.setAttribute("aria-label", label);
        bindSpellToggle(button, draft[key] === true, active => { draft[key] = active; onChange(); });
        row.append(name, button);
        box.append(row);
        rows[key] = row;
    }
    const passive = document.createElement("div");
    passive.className = "spellPassive";
    box.append(passive);
    if (r.penetration) addRange("penetration", l("metaMagic.remProtect") + " (AT Pen)", r.penetration, 1);
    if (r.offense) addRange("offense", l("metaMagic.offeExper"), r.offense, 5);
    if (r.accuracy === 1) addToggle("accuracy", l("metaMagic.mysticAccu") + " (not area attacks)");
    if (r.energy) addToggle("energy", `${l("metaMagic.eneControl")} (+10 ${l("zeon")})`);
    const definedRow=createDefinedProjectionControl(actor, null, onChange, value=>{draft.defined=value;});
    draft.defined=0;
    if(definedRow) box.append(definedRow.row);
    const info = document.createElement("div");
    info.className = "spellExtraCost";
    box.append(info);
    anchor.before(box);
    return {get:data=>metaMagicSelection(actor,data,draft),show(data){
        const eligible=!!(data?.isAttack || (data?.isEffect && data.useProj) || data?.isGenericProjection);
        definedRow?.show(eligible);
        const choice=metaMagicSelection(actor,data,draft);
        for(const [key,row] of Object.entries(rows)) {row.hidden=!data?.isAttack||(key==="penetration"&&data.mechanics?.ignoresAT)||(key==="offense"&&!!choice.defined);row.style.display=row.hidden?"none":"";}
        box.hidden=!(data?.isAttack&&Object.entries(rows).some(([key])=>key!=="penetration"||!data.mechanics?.ignoresAT))&&!choice.pierce&&!(eligible&&r.defined)&&!(data?.isAttack&&r.accuracy===2);
        box.style.display=box.hidden?"none":"";
        passive.textContent = data?.isAttack && r.accuracy === 2
            ? `${l("metaMagic.mysticAccu")} \u00b7 ${l("spellCastAlwaysActive")}`
            : choice.pierce ? `Pierce Resistances: +${choice.pierce} MR difficulty per 50% damage` : "";
        const extra = metaMagicExtra(choice) + choice.definedCost;
        info.textContent = extra ? `${l("spellCastAdditionalZeon")}: ${extra}${choice.defined ? ` (${choice.definedCost} directly from pool)` : ""}` : "";
        return choice;
    }};
}
export function createDefenseExpertiseControl(root,actor,anchor,onChange){
    const row=document.createElement("label"), name=document.createElement("span"), input=document.createElement("input"), value=document.createElement("span");
    name.textContent="Defensive Expertise";input.type="range";input.min="0";input.step="5";
    input.max=String(defenseExpertiseValue(actor,metaMagicRanks(actor).defense));input.value=String(defenseExpertiseValue(actor,metaMagicPreferences(actor).defense));
    row.append(name,input,value);anchor.before(row);
    const show=enabled=>{row.hidden=!enabled||!metaMagicRanks(actor).defense;row.style.display=row.hidden?"none":"";const amount=enabled?defenseExpertiseValue(actor,input.value):0;value.textContent=`+${amount} (${amount} Zeon)`;return amount;};
    input.addEventListener("input",onChange);return show;
}

// The fixed result is a final ability, not a bonus. Never add roll modifiers to it.
export function createDefinedProjectionControl(actor, anchor, onChange, save = () => {}) {
    const ranks=metaMagicRanks(actor).defined;
    if(!ranks) return null;
    const row=document.createElement("label"), name=document.createElement("span"), select=document.createElement("select");
    name.textContent="Defined Magic Projection";
    for(const level of [{value:0,cost:0},...definedProjectionLevels.slice(0,ranks)]) {
        const opt=document.createElement("option");opt.value=String(level.value);
        opt.textContent=level.value?`${level.value} (${level.cost} Zeon)` : "Normal Roll";
        select.append(opt);
    }
    row.append(name,select);if(anchor) anchor.before(row);
    select.addEventListener("change",()=>{save(Number(select.value));onChange();});
    return {row,show(enabled){row.hidden=!enabled;row.style.display=enabled?"":"none";return enabled?definedProjectionChoice(actor,select.value):{value:0,cost:0};}};
}
