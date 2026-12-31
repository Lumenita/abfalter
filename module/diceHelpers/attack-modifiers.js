// Keep the profile, ammunition or spell values separate from the two manual adjustments.
export function attackTotals(base, {dmgMod = 0, atPenMod = 0} = {}) {
    if (base.mechanics?.ignoresAT) atPenMod = 0;
    return {
        dmg: (Number(base.dmg) || 0) + dmgMod,
        atPen: (Number(base.atPen) || 0) + atPenMod,
        dmgMod, atPenMod
    };
}

export function bindAttackModifiers(root, initial = {}) {
    const panel = root.querySelector(".attackAdjustments");
    const damage = panel.querySelector("#dmgMod");
    const penetration = panel.querySelector("#atPenMod");
    const damageTotal = panel.querySelector("#dmgFinalValue");
    const penetrationTotal = panel.querySelector("#atPenFinalValue");
    damage.value = initial.dmgMod ?? 0;
    penetration.value = initial.atPenMod ?? 0;
    let base = null;

    const modifiers = () => ({
        dmgMod: Math.trunc(Number(damage.value) || 0),
        atPenMod: Math.trunc(Number(penetration.value) || 0)
    });
    const totals = () => attackTotals(base, modifiers());
    const refresh = () => {
        if (!base) return;
        const {dmg, atPen} = totals();
        damageTotal.textContent = String(dmg);
        penetrationTotal.textContent = penetration.disabled ? "—" : String(atPen);
    };
    panel.addEventListener("input", refresh);
    return {
        modifiers, totals,
        setBase(attack) {
            base = attack;
            panel.hidden = !base;
            penetration.disabled = !!base?.mechanics?.ignoresAT;
            penetration.title = penetration.disabled ? game.i18n.localize("abfalter.rollCard.ignoresArmor") : "";
            refresh();
        }
    };
}
