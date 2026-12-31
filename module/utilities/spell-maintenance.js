/** Build an existing linked zeonMaint item for a cast grade, without charging upkeep. */
export function spellMaintenanceData(data) {
    const type = String(data.maintType ?? "").toLowerCase();
    const zeon = Number(data.maint);
    if (!["turn", "daily"].includes(type) || !Number.isFinite(zeon) || zeon <= 0 || !data.spellId || !["basic", "intermediate", "advanced", "arcane"].includes(data.grade)) return null;
    return {
        name: data.name, type:"zeonMaint", img:data.img,
        system: {
            type, linked:true, equipped:true, maintSpellId:data.spellId, maintLevel:data.grade,
            zeon, cost:data.zeonCost, description:data.gradeDescription ?? ""
        }
    };
}
