// D-30 / D-60 / D-90 customer activity – same rule as the "D 30-60-90" tab of the datasheet.
// For each month m:  denominator = customers (GST) that bought in the last 6 months (m-5 … m)
//   D-30 = of those, bought in m · D-60 = bought in m and m-1 · D-90 = bought in m, m-1 and m-2.
// The result is the average of the monthly % over the chosen months that have a denominator.
//
// facts:    sales fact rows ([cust, assoc, unit, dist, monthIdx, …, qty])
// keep(f):  true for facts inside the current scope / filters
// monthOk:  true for the month indexes to average over (FY or month range)
// nMonths:  number of months in the data
export function activityRates(facts, keep, monthOk, nMonths) {
  const byCust = new Map();
  for (const f of facts) {
    if (!keep(f)) continue;
    let s = byCust.get(f[0]); if (!s) { s = new Set(); byCust.set(f[0], s); } s.add(f[4]);
  }
  const sets = [...byCust.values()];
  let n = 0; const sum = [0, 0, 0];
  const last = { m: null, den: 0, d30: 0, d60: 0, d90: 0 };
  for (let m = 0; m < nMonths; m++) {
    if (!monthOk(m)) continue;
    let den = 0, a = 0, b = 0, c = 0;
    for (const s of sets) {
      let any = false; for (let i = 0; i < 6 && !any; i++) any = s.has(m - i);
      if (!any) continue;
      den++;
      if (s.has(m)) { a++; if (s.has(m - 1)) { b++; if (s.has(m - 2)) c++; } }
    }
    if (!den) continue;
    n++; sum[0] += a / den; sum[1] += b / den; sum[2] += c / den;
    Object.assign(last, { m, den, d30: a, d60: b, d90: c });
  }
  if (!n) return null;
  return { d30: sum[0] / n * 100, d60: sum[1] / n * 100, d90: sum[2] / n * 100, months: n, last };
}
