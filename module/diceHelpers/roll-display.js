// A continuation stores a running total. Derive the displayed change without
// altering the roll data used by subsequent rolls and combat resolution.
export function rollSeries(rows) {
    if (!Array.isArray(rows) || !rows.length) return null;
    const first = rows[0];
    const last = rows.at(-1);
    const steps = rows.slice(1).map((row, index) => {
        const delta = row.total - rows[index].total;
        return {...row, previous: rows[index].total, change: delta > 0 ? "+" + delta : String(delta)};
    });
    // The last die can be normal even though it completed an open roll.
    let color = last.color;
    if (last.fumble || last.showSeverity || last.color === "fumbleRoll") color = "fumbleRoll";
    else if (last.explode || steps.length) color = "openRoll";
    return {first, last, steps, color};
}

export function shieldPercent(result) {
    if (!(result?.maxLP > 0) || !Number.isFinite(result.remainingLP)) return 0;
    return Math.max(0, Math.min(100, 100 * result.remainingLP / result.maxLP));
}
