// India TMT Potential – map + dashboard. Plain DOM + d3.
// Reads the JSON made by lib/parseTemplate.js. Every filter is multi-select.
// Map: states → click/select a state → its districts (clusters outlined) → click a district.
// Colours: darker = better. Missing data shows as "—".
import { activityRates } from './activity';

export function mountMap({ d3, topojson, topo, data, askEnabled, upload }) {
  const { units: rawUnits = [], districts: distRows = [], potential = [], opportunity = [], sales, customers = [], projects = [], sellers = [], plants = [], fys = [], ytd } = data;
  const source = data.source || {};
  const warnings = [...(data.warnings || [])];
  const windowLbl = data.window || 'upcoming';
  const M = sales?.months?.length || 0;

  // ================= geography =================
  const norm = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z]/g, '');
  const STATE_ALIAS = { nctofdelhi: 'delhi', orissa: 'odisha', pondicherry: 'puducherry', uttaranchal: 'uttarakhand', andamanandnicobar: 'andamanandnicobarislands' };
  // Old / variant / newly-created district names → district name used on the map (same table as the template).
  const DIST_ALIAS = {"bangalore": "bengaluruurban", "bengaluru": "bengaluruurban", "bangalorerural": "bengalururural", "bengalurusouth": "ramanagara", "gurgaon": "gurugram", "allahabad": "prayagraj", "mysore": "mysuru", "belgaum": "belagavi", "gulbarga": "kalaburagi", "bijapur": "vijayapura", "bellary": "ballari", "vijayanagar": "ballari", "tumkur": "tumakuru", "tumkuru": "tumakuru", "shimoga": "shivamogga", "bagalkot": "bagalkote", "chamarajanagar": "chamarajanagara", "davangere": "davanagere", "faizabad": "ayodhya", "mewat": "nuh", "kachchh": "kutch", "ahmadabad": "ahmedabad", "arvalli": "aravalli", "chhotaudepur": "chhotaudaipur", "dangs": "dang", "mahesana": "mehsana", "panchmahals": "panchmahal", "baramula": "baramulla", "lehladakh": "leh", "lakshadweepdistrict": "lakshadweep", "ahilyanagar": "ahmednagar", "ahmadnagar": "ahmednagar", "bid": "beed", "buldana": "buldhana", "chhatrapatisambhajinagar": "aurangabad", "dharashiv": "osmanabad", "mumbaisuburban": "mumbai", "mumbaicity": "mumbai", "raigarhmah": "raigad", "khandwaeastnimar": "khandwa", "khargonewestnimar": "khargone", "maihar": "satna", "mauganj": "rewa", "narmadapuram": "hoshangabad", "jajapur": "jajpur", "chittaurgarh": "chittorgarh", "balotra": "barmer", "beawar": "ajmer", "deeg": "bharatpur", "didwanakuchaman": "nagaur", "khairthaltijara": "alwar", "kotputlibehror": "jaipur", "kanchipuram": "kancheepuram", "mayiladuthurai": "nagapattinam", "thoothukudi": "thoothukkudi", "tiruchchirappalli": "tiruchirappalli", "tiruvallur": "thiruvallur", "chitrakut": "chitrakoot", "gautambudhnagar": "gautambuddhanagar", "noida": "gautambuddhanagar", "kheri": "lakhimpurkheri", "raebareilly": "raebareli", "paraganasnorth": "northparganas", "parganasnorth": "northparganas", "paraganassouth": "southparganas", "parganassouth": "southparganas", "bilaspurhp": "bilaspur", "hamirpurhp": "hamirpur", "alluritsitharamaraju": "visakhapatnam", "allurisitharamaraju": "visakhapatnam", "anakapalli": "visakhapatnam", "ankapalli": "visakhapatnam", "visakhapatanam": "visakhapatnam", "vizag": "visakhapatnam", "ananthapuramu": "anantapur", "anantapuramu": "anantapur", "srisathyasai": "anantapur", "annamayya": "ysrkadapa", "ysr": "ysrkadapa", "kadapa": "ysrkadapa", "bapatla": "guntur", "palnadu": "guntur", "eluru": "westgodavari", "kakinada": "eastgodavari", "konaseema": "eastgodavari", "drbrambedkarkonaseema": "eastgodavari", "markapuram": "prakasam", "ntr": "krishna", "nandyal": "kurnool", "parvathipurammanyam": "vizianagaram", "vijayanagaram": "vizianagaram", "tirupati": "chittoor", "nellore": "spsnellore", "spsrnellore": "spsnellore", "medchal": "medchalmalkajgiri", "hanumakonda": "warangalurban", "warangal": "warangalrural", "warrangal": "warangalrural"};
  const PLACEHOLDER = /^(nodata|na|none|unknown|other|others|blank)$/;
  const words = s => String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/&/g, ' and ').replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean).sort().join('');
  const sGeoms = topo.objects.states.geometries;
  const sByNorm = new Map(sGeoms.map(g => [norm(g.properties.st_nm), g]));
  const findState = name => { let n = norm(name); n = STATE_ALIAS[n] || n; if (sByNorm.has(n)) return sByNorm.get(n); if (n.length >= 5) for (const [k, g] of sByNorm) if (k.startsWith(n)) return g; return null; };
  const used = new Set();
  const units = rawUnits.map((u, idx) => {
    const gs = []; (u.states.length ? u.states : [u.name]).forEach(s => { const g = findState(s); if (g && !used.has(g)) { used.add(g); gs.push(g); } });
    const unit = { ...u, idx, stNorms: new Set(gs.map(g => norm(g.properties.st_nm))) };
    unit.feature = gs.length ? { type: 'Feature', properties: { key: 'u:' + u.code, unit }, geometry: topojson.merge(topo, gs) } : null;
    return unit;
  });
  const byCode = new Map(units.map(u => [u.code, u]));
  const others = sGeoms.filter(g => !used.has(g)).map(g => { const f = topojson.feature(topo, g); f.properties = { key: 's:' + g.properties.st_nm, name: g.properties.st_nm }; return f; });
  const unitOfSt = st => units.find(u => u.stNorms.has(norm(st)));
  const dists = topo.objects.districts.geometries.map(g => {
    const f = topojson.feature(topo, g); const st = g.properties.st_nm, name = g.properties.district;
    const key = norm(st) + '|' + norm(name);
    f.properties = { key, name, st, unit: unitOfSt(st) };
    return f;
  });
  const distByKey = new Map(dists.map(f => [f.properties.key, f]));
  const distsOfUnit = new Map(units.map(u => [u.code, dists.filter(f => f.properties.unit === u)]));
  const centroid = new Map(dists.map(f => [f.properties.key, d3.geoCentroid(f)]));

  const tabRow = new Map(distRows.map(r => [r.code + '|' + norm(r.district), r]));
  const lev = (a, b) => { const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n); let p = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; };
  const resolveCache = new Map();
  // Sheet district name (+ AOP state) → map district key, using the Districts tab first.
  function resolveDist(code, name) {
    const ck = code + '|' + name; if (resolveCache.has(ck)) return resolveCache.get(ck);
    let out = null;
    const cands = distsOfUnit.get(code) || [];
    const row = tabRow.get(code + '|' + norm(name));
    for (const raw0 of [row?.map, name, String(name || '').replace(/\(.*?\)/g, '')].filter(Boolean)) {
      const raw = String(raw0).trim(); const t0 = norm(raw); if (!t0 || PLACEHOLDER.test(t0)) continue;
      const ts = [t0, DIST_ALIAS[t0]].filter(Boolean);
      let f = cands.find(c => ts.includes(norm(c.properties.name)));
      if (!f) f = cands.find(c => words(c.properties.name) === words(raw));
      if (!f && t0.length >= 5) f = cands.find(c => { const n = norm(c.properties.name); return n.startsWith(t0) || t0.startsWith(n); });
      if (!f && t0.length >= 5) { let best = null, bs = 0; for (const c of cands) for (const [n, t] of [[norm(c.properties.name), t0], [words(c.properties.name), words(raw)]]) { const sc = 1 - lev(n, t) / Math.max(n.length, t.length); if (sc > bs) { bs = sc; best = c; } } if (bs >= 0.8) f = best; }
      if (!f && cands.length === 1) f = cands[0];          // e.g. Delhi is one district on the map
      if (f) { out = f.properties.key; break; }
    }
    resolveCache.set(ck, out); return out;
  }
  // Cluster of each map district (from the Districts tab).
  const clusterOf = new Map();
  distRows.filter(r => r.cluster).sort((a, b) => (norm(a.district) === norm(a.map) ? -1 : 1) - (norm(b.district) === norm(b.map) ? -1 : 1)).forEach(r => {
    const k = resolveDist(r.code, r.district); if (k && !clusterOf.has(k)) clusterOf.set(k, r.cluster);
  });
  const clusters = [...new Set(clusterOf.values())].sort();
  const distGeoms = topo.objects.districts.geometries;
  const clusterOfGeom = g => clusterOf.get(norm(g.properties.st_nm) + '|' + norm(g.properties.district)) || null;
  // Cluster colours for the see-through overlay: neighbouring clusters never share a colour.
  const CL_PAL = ['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#db2777', '#0891b2', '#ca8a04', '#dc2626', '#4f46e5', '#65a30d', '#0d9488', '#c026d3'];
  const clusterColour = (() => {
    const nb = topojson.neighbors(distGeoms), adj = new Map(clusters.map(c => [c, new Set()]));
    distGeoms.forEach((g, i) => { const a = clusterOfGeom(g); if (!a) return; nb[i].forEach(j => { const b = clusterOfGeom(distGeoms[j]); if (b && b !== a) adj.get(a).add(b); }); });
    const col = new Map();
    [...clusters].sort((a, b) => adj.get(b).size - adj.get(a).size).forEach(c => {
      const used = new Set([...adj.get(c)].map(x => col.get(x)).filter(Boolean));
      col.set(c, CL_PAL.find(p => !used.has(p)) || CL_PAL[col.size % CL_PAL.length]);
    });
    return col;
  })();

  // Sales district index → map key
  const salesDistKey = (sales?.dims.dist || []).map(s => { const i = s.indexOf('|'); return s.slice(i + 1) ? resolveDist(s.slice(0, i), s.slice(i + 1)) : null; });
  const unmappedSales = [...new Set((sales?.dims.dist || []).filter((s, i) => s.split('|')[1] && !PLACEHOLDER.test(norm(s.split('|')[1])) && !salesDistKey[i]).map(s => s.split('|').reverse().join(' (') + ')'))];
  if (unmappedSales.length) warnings.push(`${unmappedSales.length} sales district name(s) not matched to the map – fill "Map District" in the Districts tab: ${unmappedSales.slice(0, 6).join(', ')}${unmappedSales.length > 6 ? '…' : ''}.`);
  if (!clusters.length) warnings.push('Clusters are not filled yet (Districts tab).');
  projects.forEach(p => { p.key = p.district ? resolveDist(p.code, p.district) : null; p.cl = p.cluster || (p.key ? clusterOf.get(p.key) : '') || ''; p.cityName = p.city || p.loc || ''; });
  const unplacedProjects = projects.filter(p => !p.key && !(p.lat && p.lng)).length;
  if (unplacedProjects) warnings.push(`${unplacedProjects} project(s) have no district (or one not on the map) in the Projects tab – they are counted in their state but not shown as pins.`);
  sellers.forEach(p => { p.key = p.district ? resolveDist(p.code, p.district) : null; });
  plants.forEach(p => { p.key = p.district ? resolveDist(p.code, p.district) : null; });
  customers.forEach(c => { c.key = c.dist && c.code ? resolveDist(c.code, c.dist) : null; });
  const potRows = potential.map(r => ({ ...r, key: r.district ? resolveDist(r.code, r.district) : null }));
  const oppRows = opportunity.map(r => ({ ...r, key: r.district ? resolveDist(r.code, r.district) : null }));

  // Company-name matching (contractors ↔ JSW One customers ↔ Project Today companies)
  const coName = s => String(s || '').toLowerCase().replace(/^m\/?s\.?\s+/, '').replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(private|pvt|limited|ltd|llp|company|co|corporation|corp|india|the|and)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const custCo = customers.map(c => coName(c.n));
  const custCoSet = new Set(custCo.filter(Boolean));
  const ptCoSet = new Set(projects.flatMap(p => [coName(p.promoter), coName(p.contractor)]).filter(Boolean));
  const custInPT = custCo.map(n => !!n && ptCoSet.has(n));
  const hasSL = customers.some(c => c.sl != null);

  // ================= icons =================
  // Project status: acquired = promoter/contractor already invoiced by JSW One · in BE = in BE, not invoiced yet · untapped = not in BE
  const PSTAT = { acq: 'Acquired (invoiced by JSW One)', be: 'In BE – not invoiced yet', gap: 'Untapped (not in BE)' };
  const pStatus = p => (p.invoiced ? 'acq' : p.inBE ? 'be' : 'gap');

  // ================= filter state =================
  // Default year = latest FY that has invoices (not a future FY that only has market potential)
  const salesFys = sales ? [...new Set(sales.fyOf)] : [];
  const latestFy = (ytd && ytd.fy) || salesFys.sort().at(-1) || fys[fys.length - 1];
  const SITE_VERSION = 'v2026-12-14b';
  const S = { regions: new Set(), states: new Set(), districts: new Set(), clusters: new Set(), assoc: new Set(), team: new Set(), fys: new Set(latestFy ? [latestFy] : []),
    mFrom: null, mTo: null, tmt: new Set(), brand: new Set(), seg: new Set(), credit: new Set(), supply: new Set(), city: null,
    metric: 'potential', district: null, tab: 'perf', layers: { projects: true, deliveries: true, sellers: true, plants: true, depots: true, acq: true, be: true, gap: true }, borders: 'district', clusterFill: false, pstat: new Set(), pseg: new Set() };
  const fySel = () => (S.fys.size ? S.fys : new Set(fys));
  const monthsIn = fy => (ytd && ytd.fy === fy ? ytd.months : 12);
  const monthRange = () => S.mFrom != null || S.mTo != null;
  // A sales month is "in period": month range if one is chosen, otherwise the selected financial years.
  const monthOk = mi => (monthRange() ? mi >= (S.mFrom ?? 0) && mi <= (S.mTo ?? M - 1) : fySel().has(sales.fyOf[mi]));
  const fyText = () => {
    if (monthRange()) return `${sales.months[S.mFrom ?? 0]} to ${sales.months[S.mTo ?? M - 1]}`;
    const f = [...fySel()].sort(); return f.length === fys.length && f.length > 1 ? 'All years' : f.map(x => (ytd && ytd.fy === x ? `${x} YTD` : x)).join(' + ');
  };
  const cityKey = () => (S.city ? S.city.toLowerCase() : null);
  const cityIdx = new Set();
  // Non-geography sales filters (associate, team, product filters, city)
  function factOk(f) {
    const [, ai, , , , ti, bi, si, cri, spi, tei, cii] = f;
    if ((S.assoc.size && !S.assoc.has(ai)) || (S.team.size && !S.team.has(tei)) || (S.tmt.size && !S.tmt.has(ti)) || (S.brand.size && !S.brand.has(bi)) ||
      (S.seg.size && !S.seg.has(si)) || (S.credit.size && !S.credit.has(cri)) || (S.supply.size && !S.supply.has(spi))) return false;
    if (S.city && !cityIdx.has(cii)) return false;
    return true;
  }
  // When an associate or team is chosen, the map shows only the states they deliver to.
  let deliveryCodes = null;
  function refreshDelivery() {
    cityIdx.clear(); if (S.city && sales) sales.dims.city.forEach((c, i) => { if (c.toLowerCase() === cityKey()) cityIdx.add(i); });
    if (!sales || (!S.assoc.size && !S.team.size)) { deliveryCodes = null; return; }
    deliveryCodes = new Set();
    for (const f of sales.facts) if (factOk(f) && monthOk(f[4])) deliveryCodes.add(units[f[2]].code);
  }
  const scopeSetNow = () => new Set(unitsInScope());
  const unitsInScope = () => units.filter(u => (!S.regions.size || S.regions.has(u.region)) && (!S.states.size || S.states.has(u.code)) && (!deliveryCodes || deliveryCodes.has(u.code)));
  const cityKeys = () => {
    if (!S.city) return null; const k = new Set(); const c = cityKey();
    projects.forEach(p => { if (p.key && p.cityName.toLowerCase() === c) k.add(p.key); });
    if (sales) sales.facts.forEach(f => { if (cityIdx.has(f[11]) && salesDistKey[f[3]]) k.add(salesDistKey[f[3]]); });
    return k.size ? k : null;
  };
  const distMode = () => S.states.size > 0 || S.clusters.size > 0 || S.districts.size > 0 || !!S.district || !!cityKeys();
  const keysInScope = () => {
    if (S.district) return new Set([S.district]);
    const us = new Set(unitsInScope());
    let k = null;
    const and = s => { k = k ? new Set([...k].filter(x => s.has(x))) : s; };
    if (S.districts.size) and(new Set([...S.districts].filter(x => us.has(distByKey.get(x)?.properties.unit))));
    if (S.clusters.size) and(new Set(dists.filter(f => us.has(f.properties.unit) && S.clusters.has(clusterOf.get(f.properties.key))).map(f => f.properties.key)));
    const ck = cityKeys(); if (ck) and(ck);
    return k;
  };
  const fyOfIso = iso => { if (!iso) return null; const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1, s = m >= 3 ? y : y - 1; return `FY ${String(s).slice(-2)}-${String(s + 1).slice(-2)}`; };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdxOfIso = iso => { if (!iso || !sales) return null; const l = `${MON[+iso.slice(5, 7) - 1]}-${iso.slice(2, 4)}`; const i = sales.months.indexOf(l); return i < 0 ? null : i; };
  // New customer = first-ever invoice inside the selected period
  const isNewCust = ci => { const iso = customers[ci]?.first; if (!iso) return false; if (monthRange()) { const i = monthIdxOfIso(iso); return i != null && monthOk(i); } return fySel().has(fyOfIso(iso)); };
  const projOk = p => (!S.pstat.size || S.pstat.has(pStatus(p))) && (!S.pseg.size || S.pseg.has(p.segment)) && (!S.city || p.cityName.toLowerCase() === cityKey() || (cityKeys() && p.key && cityKeys().has(p.key)));

  // ================= aggregation =================
  let U, D;   // per unit code / per district key
  const blank = () => ({ jsw: 0, ptVol: 0, slVol: 0, cust: new Set(), months: new Array(M).fill(0), pv: 0, pc: 0, pcov: 0, contr: new Set(), contrBE: new Set(), untapped: new Set(), sellers: 0, plants: 0, buckets: {} });
  const segNames = () => new Set([...S.seg].map(i => sales.dims.seg[i]));
  const assocNames = () => new Set([...S.assoc].map(i => sales.dims.assoc[i]));
  const projHasSeg = projects.some(p => p.segment);
  const hasRoleBE = projects.some(p => p.cBE != null || p.pBE != null);
  function precompute() {
    refreshDelivery();
    U = new Map(units.map(u => [u.code, blank()])); D = new Map();
    const dk = k => { let x = D.get(k); if (!x) { x = blank(); D.set(k, x); } return x; };
    if (sales) for (const f of sales.facts) {
      if (!factOk(f)) continue;
      const ci = f[0], ui = f[2], mi = f[4], q = f[12];
      const u = U.get(units[ui].code), k = salesDistKey[f[3]], d = k ? dk(k) : null;
      u.months[mi] += q; if (d) d.months[mi] += q;
      if (!monthOk(mi)) continue;
      for (const t of d ? [u, d] : [u]) { t.jsw += q; t.cust.add(ci); if (custInPT[ci]) t.ptVol += q; if (customers[ci]?.sl) t.slVol += q; }
    }
    for (const p of projects) {
      if (!projOk(p)) continue;
      const tgt = [U.get(p.code), p.key ? dk(p.key) : null].filter(Boolean);
      for (const t of tgt) {
        t.pv += p.vol; t.pc++; if (p.inBE) t.pcov += p.vol;
        if (p.contractor) { t.contr.add(p.contractor); if (hasRoleBE ? p.cBE : p.inBE) t.contrBE.add(p.contractor); }
        if (p.inBE === false) { if (p.promoter) t.untapped.add(p.promoter); if (p.contractor) t.untapped.add(p.contractor); }
      }
    }
    for (const s of sellers) [U.get(s.code), s.key ? dk(s.key) : null].filter(Boolean).forEach(t => t.sellers++);
    for (const s of plants) [U.get(s.code), s.key ? dk(s.key) : null].filter(Boolean).forEach(t => t.plants++);
    const an = assocNames();
    for (const c of customers) {
      if (!c.bucket || !byCode.has(c.code) || (an.size && !an.has(c.assoc))) continue;
      [U.get(c.code), c.key ? dk(c.key) : null].filter(Boolean).forEach(t => (t.buckets[c.bucket] = (t.buckets[c.bucket] || 0) + 1));
    }
  }
  // Potential for a set of units, optionally limited to district keys.
  // Returns { full: full-year potential, pr: potential for the months sold (YTD pro-rated) } or null.
  function potFor(list, keys) {
    const fset = fySel(); let full = 0, pr = 0, any = false;
    for (const u of list) for (const fy of fset) {
      const rows = potRows.filter(r => r.code === u.code && r.fy === fy); if (!rows.length) continue;
      const k = monthsIn(fy) / 12;
      if (!keys) { const st = rows.find(r => !r.district && !r.cluster); const v = st ? st.mt : rows.reduce((a, r) => a + r.mt, 0); full += v; pr += v * k; any = true; }
      else for (const r of rows) if ((r.key && keys.has(r.key)) || (!r.district && r.cluster && S.clusters.has(r.cluster))) { full += r.mt; pr += r.mt * k; any = true; }
    }
    return any ? { full, pr } : null;
  }
  function oppRowsFor(list, keys) {
    const fset = fySel(), codes = new Set(list.map(u => u.code));
    const cls = keys ? new Set([...keys].map(k => clusterOf.get(k)).filter(Boolean)) : null;
    return oppRows.filter(r => fset.has(r.fy) && codes.has(r.code) && oppOk(r) && (!keys || (r.key && keys.has(r.key)) || (!r.key && cls.has(r.cluster))));
  }
  // Opportunity rows follow the same filters as sales (associate, team, brand group, category, segment, supply type)
  const names = (set, dim) => (set.size && sales ? new Set([...set].map(i => sales.dims[dim][i])) : null);
  function oppOk(r) {
    const chk = [[names(S.assoc, 'assoc'), r.assoc], [names(S.team, 'team'), r.team], [names(S.tmt, 'tmt'), r.tmt], [names(S.brand, 'brand'), r.brand], [names(S.supply, 'supply'), r.supply]];
    return chk.every(([n, v]) => !n || n.has(v || ''));
  }
  const isLost = r => r.status === 'Lost';
  function oppFor(list, keys) { const r = oppRowsFor(list, keys); return r.length ? r.reduce((a, x) => a + x.mt, 0) : null; }   // total, incl. lost
  function lostFor(list, keys) { const r = oppRowsFor(list, keys).filter(isLost); return r.length ? r.reduce((a, x) => a + x.mt, 0) : null; }
  function stats(list, keys) {
    const parts = keys ? [...keys].map(k => D.get(k)).filter(Boolean) : list.map(u => U.get(u.code));
    const cust = new Set(), contr = new Set(), contrBE = new Set(), untapped = new Set(), buckets = {};
    let jsw = 0, ptVol = 0, slVol = 0, pv = 0, pc = 0, pcov = 0, sl = 0, pl = 0;
    for (const p of parts) {
      jsw += p.jsw; ptVol += p.ptVol; slVol += p.slVol; pv += p.pv; pc += p.pc; pcov += p.pcov; sl += p.sellers; pl += p.plants;
      p.cust.forEach(c => cust.add(c)); p.contr.forEach(c => contr.add(c)); p.contrBE.forEach(c => contrBE.add(c)); p.untapped.forEach(c => untapped.add(c));
      for (const [b, n] of Object.entries(p.buckets)) buckets[b] = (buckets[b] || 0) + n;
    }
    const potO = potFor(list, keys), pot = potO ? potO.full : null, opp = oppFor(list, keys);
    const newC = [...cust].filter(isNewCust).length;
    const contrInv = [...contr].filter(n => custCoSet.has(coName(n))).length;
    return { pot, opp, jsw, pv, pc, msMP: potO && potO.pr ? jsw / potO.pr * 100 : null, msPT: pv ? jsw / pv * 100 : null, cust: cust.size, custSet: cust, newC,
      contr: contr.size, contrInv, contrBE: contrBE.size, untapped: untapped.size, covPct: pv ? pcov / pv * 100 : null, sellers: sl, plants: pl, buckets,
      ptPct: jsw ? ptVol / jsw * 100 : null, slPct: hasSL && jsw ? slVol / jsw * 100 : null };
  }
  const scopeStats = () => stats(unitsInScope(), keysInScope());
  // D-30 / D-60 / D-90 % for the current scope (same rule as the "D 30-60-90" tab), averaged over the chosen period.
  function scopeActivity() {
    if (!sales || !M) return null;
    const list = unitsInScope(), keys = keysInScope(), uset = new Set(list.map(u => u.idx));
    return activityRates(sales.facts, f => factOk(f) && (keys ? keys.has(salesDistKey[f[3]]) : uset.has(f[2])), monthOk, M);
  }
  // Cluster view (Borders = Cluster): every district shows the numbers of its whole cluster.
  // Cluster level = a state is open, Borders = Cluster and no cluster/district picked yet. Click a cluster → its districts open.
  const clusterMode = () => distMode() && S.borders === 'cluster' && clusters.length > 0 && !S.clusters.size && !S.districts.size && !S.district && !S.city;
  let clCache = new Map();
  const clusterKeys = (c, u) => new Set((distsOfUnit.get(u.code) || []).filter(f => clusterOf.get(f.properties.key) === c).map(f => f.properties.key));
  function featStats(f) {
    const p = f.properties;
    if (p.unit && !p.st) return stats([p.unit], null);
    const c = clusterMode() ? clusterOf.get(p.key) : null;
    if (!c) return stats([p.unit], new Set([p.key]));
    const ck = p.unit.code + '|' + c;
    if (!clCache.has(ck)) clCache.set(ck, stats([p.unit], clusterKeys(c, p.unit)));
    return clCache.get(ck);
  }

  // ================= formatting =================
  const nf = new Intl.NumberFormat('en-IN');
  const num = v => (v == null ? '—' : nf.format(Math.round(v)));
  const tons = t => (t == null ? '—' : t >= 1e6 ? (t / 1e6).toFixed(2) + ' Mn MT' : nf.format(Math.round(t)) + ' MT');
  const pct = (v, d = 2) => (v == null ? '—' : (v > 0 && v < 0.01 ? '<0.01' : v.toFixed(d)) + '%');
  const METRICS = {
    potential: { label: 'Market potential', get: s => s.pot, fmt: tons },
    pv: { label: 'Project Today volume', get: s => s.pv || null, fmt: tons },
    jsw: { label: 'JSW Construct invoiced volume', get: s => s.jsw || null, fmt: tons },
    opportunity: { label: 'JSW Construct opportunity volume', get: s => s.opp, fmt: tons },
    msMP: { label: 'Market share vs market potential', get: s => s.msMP, fmt: v => pct(v) },
    msPT: { label: 'Market share vs Project Today', get: s => s.msPT, fmt: v => pct(v) },
    cust: { label: 'Active customers (GST)', get: s => s.cust || null, fmt: num },
    newC: { label: 'New customers', get: s => s.newC || null, fmt: num },
    pc: { label: 'Upcoming projects', get: s => s.pc || null, fmt: num },
    contr: { label: 'Contractors', get: s => s.contr || null, fmt: num },
    covPct: { label: '% project demand with BE accounts', get: s => s.covPct, fmt: v => pct(v, 0) },
    clusters: { label: 'Clusters', categorical: true }
  };

  // ================= small DOM helpers =================
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const openPop = new Set();
  function closePops(except) { openPop.forEach(p => { if (p !== except) p.close(); }); }
  const onDocClick = e => { if (!e.target.closest('.ms')) closePops(); };
  document.addEventListener('click', onDocClick);

  // Multi-select dropdown: options [{v, t}], selected Set.
  function multiSelect(label, options, set, onChange, emptyText = 'No data in sheet yet') {
    const box = el('div', 'ctl ms');
    box.appendChild(el('span', 'ctl-label', label));
    const btn = el('button', 'ms-btn'); btn.type = 'button'; btn.setAttribute('aria-haspopup', 'listbox');
    const pop = el('div', 'ms-pop'); pop.hidden = true;
    box.append(btn, pop);
    const getOpts = typeof options === 'function' ? options : () => options;
    const text = () => { const opts = getOpts(); const disabled = !opts.length; btn.disabled = disabled; const options = opts; btn.textContent = disabled ? emptyText : !set.size ? 'All' : set.size === 1 ? options.find(o => o.v === [...set][0])?.t || '1 selected' : `${set.size} selected`; btn.classList.toggle('on', set.size > 0); };
    text();
    const api = { close: () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); }, refresh: () => { text(); draw(); } };
    function draw() {
      pop.replaceChildren();
      const tools = el('div', 'ms-tools');
      let search = null;
      const options = getOpts();
      if (options.length > 8) { search = el('input'); search.type = 'search'; search.placeholder = 'Search…'; search.setAttribute('aria-label', 'Search ' + label); tools.appendChild(search); }
      const clear = el('button', 'ms-link', 'Clear'); clear.type = 'button'; clear.onclick = () => { set.clear(); text(); draw(); onChange(); };
      tools.appendChild(clear); pop.appendChild(tools);
      const list = el('div', 'ms-list'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-multiselectable', 'true'); pop.appendChild(list);
      const fill = () => {
        list.replaceChildren(); const q = (search?.value || '').toLowerCase();
        options.filter(o => !q || o.t.toLowerCase().includes(q)).forEach(o => {
          const row = el('label', 'ms-opt'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = set.has(o.v);
          cb.onchange = () => { cb.checked ? set.add(o.v) : set.delete(o.v); text(); onChange(); };
          row.append(cb, el('span', null, o.t)); list.appendChild(row);
        });
      };
      if (search) search.oninput = fill; fill();
    }
    btn.onclick = () => { const open = pop.hidden; closePops(api); if (open) { draw(); pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); pop.querySelector('input[type=search]')?.focus(); } else api.close(); };
    openPop.add(api);
    return { node: box, api };
  }

  // ================= header actions: upload + sign out =================
  const actions = document.getElementById('top-actions');
  const upBtn = el('button', 'ds-btn ds-btn-primary', 'Upload datasheet'); upBtn.onclick = () => openUpload();
  const outBtn = el('button', 'ds-btn ds-btn-ghost', 'Sign out'); outBtn.onclick = async () => { await fetch('/api/logout', { method: 'POST' }).catch(() => {}); window.location.href = '/login'; };
  actions.replaceChildren(upBtn, outBtn);

  // ================= banner + notes =================
  const bannerEl = document.getElementById('banner');
  const when = source.modified ? new Date(source.modified).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null;
  const srcTxt = { upload: 'Uploaded datasheet', onedrive: 'OneDrive', github: 'GitHub copy' }[source.from] || 'Datasheet';
  bannerEl.textContent = [`Site ${SITE_VERSION} · Data: ${srcTxt} · ${source.name}${when ? ' · ' + when : ''}.`, source.warning, ...warnings].filter(Boolean).join('  ');
  bannerEl.className = 'banner ' + (source.warning || warnings.length ? 'warn' : 'info');
  document.getElementById('notes').replaceChildren();   // methodology notes removed from the page

  // ================= filters =================
  const filtersEl = document.getElementById('filters');
  const msApis = [];
  const opt = (arr, labelFn = x => x) => arr.map((x, i) => ({ v: i, t: labelFn(x) })).filter(o => o.t).sort((a, b) => a.t.localeCompare(b.t));
  const changed = () => { S.district = null; render(); };
  // City / area search with suggestions while typing
  function citySearch() {
    const box = el('div', 'ctl city'); box.appendChild(el('span', 'ctl-label', 'City / area'));
    const wrap = el('div', 'city-in'); const inp = el('input'); inp.type = 'search'; inp.placeholder = 'Type a city or district…'; inp.setAttribute('aria-label', 'City or district'); inp.setAttribute('autocomplete', 'off');
    inp.value = S.city || (S.districts.size === 1 ? distByKey.get([...S.districts][0])?.properties.name || '' : '');
    const list = el('div', 'ms-pop city-pop'); list.hidden = true; list.setAttribute('role', 'listbox');
    wrap.append(inp, list); box.appendChild(wrap);
    const pool = () => {
      const m = new Map();
      const add = (t, kind, val, extra) => { const k = kind + '|' + val; if (!m.has(k)) m.set(k, { t, kind, val, extra, n: 0 }); m.get(k).n++; };
      dists.filter(f => f.properties.unit).forEach(f => add(f.properties.name, 'district', f.properties.key, f.properties.unit.name));
      (sales?.dims.city || []).filter(Boolean).forEach(c => add(c, 'city', c, 'city'));
      projects.forEach(p => { if (p.cityName) add(p.cityName, 'city', p.cityName, p.city ? 'city' : 'project area'); });
      return [...m.values()];
    };
    let all = null, act = -1, items = [];
    const pick = it => {
      list.hidden = true; inp.value = it.t;
      if (it.kind === 'district') { S.city = null; S.districts = new Set([it.val]); const u = distByKey.get(it.val)?.properties.unit; if (u) { S.states = new Set([u.code]); if (S.regions.size && !S.regions.has(u.region)) S.regions.clear(); } }
      else { S.city = it.val; }
      S.district = null; render();
    };
    const show = () => {
      const q = inp.value.trim().toLowerCase(); act = -1;
      if (!q) { list.hidden = true; return; }
      all = all || pool();
      const rank = x => { const t = x.t.toLowerCase(); return (t === q ? 0 : 4) + (t.startsWith(q) ? 0 : 2) + (x.kind === 'district' || x.extra === 'city' ? 0 : 1); };
      items = all.filter(x => x.t.toLowerCase().includes(q)).sort((a, b) => rank(a) - rank(b) || b.n - a.n || a.t.localeCompare(b.t)).slice(0, 12);
      list.replaceChildren(...(items.length ? items.map((it, i) => { const o = el('button', 'city-opt'); o.type = 'button'; o.setAttribute('role', 'option'); o.append(el('span', null, it.t), el('span', 'city-k', it.kind === 'district' ? `district · ${it.extra}` : it.extra)); o.onmousedown = e => { e.preventDefault(); pick(it); }; return o; }) : [el('div', 'note', 'No match')]));
      list.hidden = false;
    };
    inp.oninput = () => { if (!inp.value.trim() && (S.city || S.districts.size)) { S.city = null; S.districts.clear(); S.district = null; render(); } show(); };
    inp.onkeydown = e => {
      const opts = [...list.querySelectorAll('.city-opt')];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!opts.length) return; act = (act + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length; opts.forEach((o, i) => o.classList.toggle('act', i === act)); }
      else if (e.key === 'Enter') { e.preventDefault(); if (items[act >= 0 ? act : 0]) pick(items[act >= 0 ? act : 0]); }
      else if (e.key === 'Escape') list.hidden = true;
    };
    inp.onblur = () => setTimeout(() => (list.hidden = true), 150);
    return box;
  }
  function monthRangeCtl() {
    const box = el('div', 'ctl'); box.appendChild(el('span', 'ctl-label', 'Month range'));
    const row = el('div', 'mrange');
    const mk = (val, lab, set) => { const sel = el('select'); sel.setAttribute('aria-label', lab); const o0 = el('option', null, lab === 'From month' ? 'From' : 'To'); o0.value = ''; sel.appendChild(o0);
      (sales?.months || []).forEach((m, i) => { const o = el('option', null, m); o.value = i; sel.appendChild(o); }); sel.value = val == null ? '' : String(val); sel.disabled = !sales;
      sel.onchange = () => { set(sel.value === '' ? null : Number(sel.value)); if (S.mFrom != null && S.mTo != null && S.mFrom > S.mTo) [S.mFrom, S.mTo] = [S.mTo, S.mFrom]; buildFilters(); changed(); }; return sel; };
    row.append(mk(S.mFrom, 'From month', v => (S.mFrom = v)), el('span', null, '–'), mk(S.mTo, 'To month', v => (S.mTo = v)));
    box.appendChild(row); return box;
  }
  function buildFilters() {
    filtersEl.replaceChildren(); msApis.length = 0;
    const r1 = el('div', 'frow'), r2 = el('div', 'frow'), r3 = el('div', 'frow');
    const reg = el('div', 'ctl'); reg.appendChild(el('span', 'ctl-label', 'Region'));
    const chips = el('div', 'chips');
    const all = el('button', 'ds-chip', 'All India'); all.type = 'button'; all.onclick = () => { S.regions.clear(); S.states.clear(); S.districts.clear(); changed(); };
    chips.appendChild(all);
    [...new Set(units.map(u => u.region))].forEach(rg => { const b = el('button', 'ds-chip', rg); b.type = 'button'; b.dataset.r = rg; b.onclick = () => { S.regions.has(rg) ? S.regions.delete(rg) : S.regions.add(rg); [...S.states].forEach(c => { if (S.regions.size && !S.regions.has(byCode.get(c).region)) S.states.delete(c); }); changed(); }; chips.appendChild(b); });
    reg.appendChild(chips); r1.appendChild(reg);
    const add = (row, m) => { row.appendChild(m.node); msApis.push(m.api); };
    add(r1, multiSelect('State', () => units.filter(u => !S.regions.size || S.regions.has(u.region)).map(u => ({ v: u.code, t: u.name })).sort((a, b) => a.t.localeCompare(b.t)), S.states, () => { [...S.districts].forEach(k => { if (S.states.size && !S.states.has(distByKey.get(k)?.properties.unit?.code)) S.districts.delete(k); }); changed(); }));
    add(r1, multiSelect('District', () => dists.filter(f => f.properties.unit && (!S.regions.size || S.regions.has(f.properties.unit.region)) && (!S.states.size || S.states.has(f.properties.unit.code)))
      .map(f => ({ v: f.properties.key, t: S.states.size === 1 ? f.properties.name : `${f.properties.name}, ${f.properties.unit.code}` })).sort((a, b) => a.t.localeCompare(b.t)), S.districts, changed));
    add(r1, multiSelect('Cluster', clusters.map(c => ({ v: c, t: c })), S.clusters, changed));
    r1.appendChild(citySearch());
    add(r2, multiSelect('Associate', sales ? opt(sales.dims.assoc) : [], S.assoc, changed));
    add(r2, multiSelect('Team', sales ? opt(sales.dims.team) : [], S.team, changed));
    add(r2, multiSelect('Financial year', fys.map(f => ({ v: f, t: ytd && ytd.fy === f ? `${f} (YTD to ${ytd.through})` : f })), S.fys, changed));
    r2.appendChild(monthRangeCtl());
    const mc = el('div', 'ctl'); mc.appendChild(el('span', 'ctl-label', 'Colour map by'));
    const sel = el('select'); sel.setAttribute('aria-label', 'Colour map by');
    Object.entries(METRICS).forEach(([k, m]) => { const o = el('option', null, m.label); o.value = k; sel.appendChild(o); });
    sel.value = S.metric; sel.onchange = () => { S.metric = sel.value; render(); }; mc.appendChild(sel); r2.appendChild(mc);
    add(r3, multiSelect('Category (Primary / Secondary / One TMT)', sales ? opt(sales.dims.tmt) : [], S.tmt, changed));
    add(r3, multiSelect('Brand', sales ? opt(sales.dims.brand) : [], S.brand, changed));
    add(r3, multiSelect('Credit type', sales ? opt(sales.dims.credit) : [], S.credit, changed));
    add(r3, multiSelect('Supply type', sales ? opt(sales.dims.supply) : [], S.supply, changed));
    if (projHasSeg) add(r3, multiSelect('Segment (Government / Real Estate)', [...new Set(projects.map(p => p.segment).filter(Boolean))].sort().map(v => ({ v, t: `${v} · ${num(projects.filter(p => p.segment === v).length)}` })), S.pseg, changed));
    add(r3, multiSelect('Project status', Object.entries(PSTAT).map(([v, t]) => ({ v, t: `${t} · ${num(projects.filter(p => pStatus(p) === v).length)}` })), S.pstat, changed));
    const reset = el('button', 'ds-btn ds-btn-ghost reset', 'Reset filters'); reset.type = 'button';
    reset.onclick = () => { ['regions', 'states', 'districts', 'clusters', 'assoc', 'team', 'tmt', 'brand', 'seg', 'credit', 'supply', 'pstat', 'pseg'].forEach(k => S[k].clear()); S.fys = new Set(latestFy ? [latestFy] : []); S.mFrom = S.mTo = null; S.city = null; S.district = null; buildFilters(); render(); };
    r3.appendChild(reset);
    filtersEl.append(r1, r2, r3);
    syncChips();
  }
  function syncChips() { filtersEl.querySelectorAll('.chips .ds-chip').forEach(b => b.classList.toggle('active', b.dataset.r ? S.regions.has(b.dataset.r) : !S.regions.size)); }

  // ================= map =================
  const W = 800, H = 860;
  const svg = d3.select('#map').attr('viewBox', `0 0 ${W} ${H}`);
  const gZoom = svg.append('g');
  const gBase = gZoom.append('g'), gFill = gZoom.append('g'), gLines = gZoom.append('g'), gPins = gZoom.append('g');
  const tip = document.getElementById('tip'), card = document.getElementById('mapcard');
  let projFn = null, zk = 1;
  // Manual zoom: mouse wheel / pinch / drag, plus + − buttons. Pins keep a readable size.
  const pinScale = k => 1 / Math.pow(k, 0.65);
  function applyPinSize() {
    const f = pinScale(zk);
    gPins.selectAll('.pin').each(function (p) { const big = this.classList.contains('hover') ? 1.8 : 1; d3.select(this).attr('transform', `translate(${p._xy}) scale(${f * big})`); });
  }
  const zoom = d3.zoom().scaleExtent([1, 80]).translateExtent([[-W, -H], [2 * W, 2 * H]])
    .on('zoom', e => { zk = e.transform.k; gZoom.attr('transform', e.transform); applyPinSize(); gLines.selectAll('.cluster-label').style('font-size', `${11 / zk}px`).style('stroke-width', `${3 / zk}px`); hideTip(); });
  svg.call(zoom).on('dblclick.zoom', null);
  (function zoomButtons() {
    const box = document.createElement('div'); box.className = 'zoom-btns';
    [['+', 'Zoom in', () => svg.transition().duration(250).call(zoom.scaleBy, 1.8)], ['−', 'Zoom out', () => svg.transition().duration(250).call(zoom.scaleBy, 1 / 1.8)], ['⟲', 'Reset zoom', () => svg.transition().duration(250).call(zoom.transform, d3.zoomIdentity)]]
      .forEach(([t, l, fn]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.title = l; b.setAttribute('aria-label', l); b.onclick = fn; box.appendChild(b); });
    card.appendChild(box);
  })();

  function render() {
    syncChips(); msApis.forEach(a => a.refresh());
    precompute(); clCache = new Map();
    const scopeU = unitsInScope(), scopeSet = new Set(scopeU);
    const dm = distMode(), keys = keysInScope();
    let feats, fit;
    if (!dm) {
      feats = [...others, ...units.filter(u => u.feature).map(u => u.feature)];
      fit = scopeU.filter(u => u.feature).map(u => u.feature);
    } else {
      const shownDists = dists.filter(f => scopeSet.has(f.properties.unit));
      const bg = units.filter(u => u.feature && !scopeSet.has(u)).map(u => u.feature);
      feats = [...others, ...bg, ...shownDists];
      const focus = keys ? shownDists.filter(f => keys.has(f.properties.key)) : shownDists;
      fit = focus.length ? focus : scopeU.filter(u => u.feature).map(u => u.feature);
    }
    if (!fit.length) fit = units.filter(u => u.feature).map(u => u.feature);
    projFn = d3.geoMercator().fitExtent([[14, 14], [W - 14, H - 14]], { type: 'FeatureCollection', features: fit });
    const path = d3.geoPath(projFn);
    let m = METRICS[S.metric];
    const isActive = f => (dm ? !!f.properties.st && (!keys || keys.has(f.properties.key)) : !!f.properties.unit && scopeSet.has(f.properties.unit));
    const active = feats.filter(isActive);
    let colour, legendInfo;
    if (m.categorical) {
      const cmap = clusterColour;
      colour = f => { const c = f.properties.st ? clusterOf.get(f.properties.key) : null; return c ? cmap.get(c) : cssVar('--map-zero'); };
      legendInfo = { cat: [...new Set(active.map(f => clusterOf.get(f.properties.key)).filter(Boolean))].map(c => [cmap.get(c), c]) };
    } else {
      let val = new Map(active.map(f => [f.properties.key, m.get(featStats(f))]));
      const uniq = a => (clusterMode() ? [...new Set(a)] : a);   // one value per cluster in cluster view
      let nz = uniq([...val.values()].filter(v => v != null && v !== 0 && Number.isFinite(v)));
      // Inside a state, a state-level-only measure would leave the districts blank: colour by Project Today volume instead.
      if (dm && !nz.length && S.metric !== 'pv') {
        m = { ...METRICS.pv, note: `${METRICS[S.metric].label} is not available by district – colouring by Project Today volume.` };
        val = new Map(active.map(f => [f.properties.key, m.get(featStats(f))])); nz = uniq([...val.values()].filter(v => v != null && v !== 0 && Number.isFinite(v)));
      }
      const bins = Math.min(5, new Set(nz).size);
      const interp = d3.interpolateRgb(cssVar('--ramp-lo'), cssVar('--ramp-hi'));
      const scale = d3.scaleQuantile().domain(nz.length ? nz : [1]).range(bins >= 2 ? d3.quantize(interp, bins) : [cssVar('--ramp-hi')]);
      colour = f => { const v = val.get(f.properties.key); return v == null || v === 0 ? cssVar('--map-zero') : scale(v); };
      legendInfo = { scale, hasZero: [...val.values()].some(v => v == null || v === 0), hasValues: nz.length > 0, m };
    }
    const activeSet = new Set(active);
    gBase.selectAll('path').data(feats, f => f.properties.key).join('path')
      .attr('d', path)
      .attr('fill', f => (activeSet.has(f) ? colour(f) : cssVar('--map-dim')))
      .attr('class', f => [!f.properties.unit && !f.properties.st ? 'nodata' : '', !activeSet.has(f) ? 'dim' : '', f.properties.st ? 'dist' : '', S.district === f.properties.key ? 'sel' : ''].join(' ').trim())
      .on('mousemove', (e, f) => showTip(e, f, activeSet.has(f)))
      .on('mouseleave', hideTip)
      .on('click', (e, f) => clickFeature(f, activeSet.has(f)));
    gBase.selectAll('path.sel').raise();
    gLines.selectAll('*').remove(); gFill.selectAll('*').remove();
    svg.classed('bd-cluster', clusterMode());
    // Districts drawn under the cluster layers: inside the chosen states, or all of India at country level.
    const geomsIn = distGeoms.filter(g => { const u = unitOfSt(g.properties.st_nm); return u && (dm ? scopeSet.has(u) : true); });
    if (clusters.length && S.clusterFill) {
      const byCl = new Map(); geomsIn.forEach(g => { const c = clusterOfGeom(g); if (c) (byCl.get(c) || byCl.set(c, []).get(c)).push(g); });
      byCl.forEach((gs, c) => gFill.append('path').attr('class', 'cluster-fill').attr('fill', clusterColour.get(c)).attr('d', path(topojson.merge(topo, gs))));
    }
    if (clusters.length && S.borders !== 'district' && (dm || S.borders === 'cluster' || S.clusterFill))
      gLines.append('path').attr('class', 'cluster-line').attr('d', path(topojson.mesh(topo, { type: 'GeometryCollection', geometries: geomsIn }, (a, b) => a !== b && clusterOfGeom(a) !== clusterOfGeom(b))));
    if (clusters.length && dm && (S.clusterFill || S.borders === 'cluster')) {     // cluster names inside the chosen states
      const byCl = new Map(); geomsIn.forEach(g => { const c = clusterOfGeom(g); if (c) (byCl.get(c) || byCl.set(c, []).get(c)).push(g); });
      byCl.forEach((gs, c) => {
        const shape = topojson.merge(topo, gs), [x, y] = path.centroid(shape), short = c.replace(/^[A-Z]{2,4}\s*-\s*/, '');
        if (Number.isFinite(x)) gLines.append('text').attr('class', 'cluster-label').attr('x', x).attr('y', y).attr('text-anchor', 'middle').text(short);
      });
    }
    if (dm || S.clusterFill) gLines.append('path').attr('class', 'state-line').attr('d', path(topojson.mesh(topo, topo.objects.states, (a, b) => a !== b)));
    drawPins(dm, scopeSet, keys);
    svg.call(zoom.transform, d3.zoomIdentity);           // every new selection starts un-zoomed
    drawLegend(legendInfo, m);
    drawLayers(); drawCrumbs(); drawPanel();
  }

  function clickFeature(f, isActive) {
    hideTip();
    if (!f.properties.unit && !f.properties.st) return;
    if (!distMode()) { const u = f.properties.unit; if (!isActive) return; S.states = new Set([u.code]); S.district = null; return render(); }
    if (!f.properties.st) { const u = f.properties.unit; S.states = new Set([u.code]); S.districts.clear(); if (S.regions.size && !S.regions.has(u.region)) S.regions.clear(); S.district = null; return render(); }
    const fc = clusterOf.get(f.properties.key);
    if (!isActive) {   // a dimmed district of another cluster in the same view: jump to that cluster
      if (S.borders === 'cluster' && S.clusters.size && fc && scopeSetNow().has(f.properties.unit)) { S.clusters = new Set([fc]); S.district = null; S.districts.clear(); buildFilters(); return render(); }
      return;
    }
    const c = clusterMode() ? fc : null;
    if (c) { if (S.clusters.size === 1 && S.clusters.has(c)) S.clusters.clear(); else S.clusters = new Set([c]); S.district = null; S.districts.clear(); buildFilters(); return render(); }
    S.district = S.district === f.properties.key ? null : f.properties.key; render();
  }

  // ---- pins: projects ● (orange = not in BE, teal = in BE), JSW One deliveries ◆, sellers ▲, JSW plants ■ ----
  const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
  // Exact lat/long if given; else inside its district (small spread). Never at a state's centre.
  function where(p) {
    if (p.lat && p.lng) return [p.lng, p.lat];
    const c = p.key && centroid.get(p.key); if (!c) return null;
    const h = hash(p.id || p.name);
    return [c[0] + ((h & 255) / 255 - 0.5) * 0.12, c[1] + (((h >> 8) & 255) / 255 - 0.5) * 0.12];
  }
  const pinIn = (p, scopeSet, keys) => scopeSet.has(byCode.get(p.code)) && (!keys || (p.key && keys.has(p.key)));
  function pinLayer(cls, data, shape, size, tipFn) {
    const g = gPins.append('g');
    g.selectAll('path').data(data).join('path')
      .attr('class', p => 'pin ' + cls(p)).attr('d', p => d3.symbol(shape, size(p))())
      .each(function (p) { p._xy = projFn(p._ll); })
      .on('mouseenter', function () { this.classList.add('hover'); d3.select(this).raise(); applyPinSize(); })
      .on('mousemove', (e, p) => tipFn(e, p))
      .on('mouseleave', function () { this.classList.remove('hover'); applyPinSize(); hideTip(); });
  }
  function drawPins(dm, scopeSet, keys) {
    gPins.selectAll('*').remove();
    if (S.layers.deliveries && sales) {
      const agg = new Map();
      for (const f of sales.facts) {
        if (!factOk(f) || !monthOk(f[4])) continue;
        const k = salesDistKey[f[3]]; if (!k) continue;
        const u = units[f[2]]; if (!scopeSet.has(u) || (keys && !keys.has(k))) continue;
        const a = agg.get(k) || { key: k, vol: 0, cust: new Set() }; a.vol += f[12]; a.cust.add(f[0]); agg.set(k, a);
      }
      const list = [...agg.values()].map(a => ({ ...a, _ll: centroid.get(a.key) })).filter(a => a._ll);
      const r = d3.scaleSqrt().domain([0, d3.max(list, a => a.vol) || 1]).range([40, 420]);
      pinLayer(() => 'deliv', list, d3.symbolDiamond, a => r(a.vol), (e, a) => pinTip(e, `JSW One deliveries · ${distByKey.get(a.key).properties.name}`, [['Invoiced volume', tons(a.vol)], ['Customers', num(a.cust.size)], ['Period', fyText()]]));
    }
    if (S.layers.projects) {
      let list = projects.filter(p => pinIn(p, scopeSet, keys) && projOk(p) && S.layers[pStatus(p)]).map(p => { p._ll = where(p); return p; }).filter(p => p._ll);
      if (!dm) list = list.sort((a, b) => b.vol - a.vol).slice(0, 300);
      const r = d3.scaleSqrt().domain([0, d3.max(list, p => p.vol) || 1]).range([14, dm ? 240 : 150]);
      pinLayer(p => 'proj ' + pStatus(p), list, d3.symbolCircle, p => r(p.vol), (e, p) => pinTip(e, p.name, [['Promoter', p.promoter], ['Contractor', p.contractor], ['District', p.district], ['City / area', p.cityName], ['Type', p.type || p.industry], ['Stage', p.stage], ['TMT demand', tons(p.vol)], ['Status', PSTAT[pStatus(p)]]]));
    }
    if (S.layers.sellers) pinLayer(() => 'seller', sellers.filter(p => pinIn(p, scopeSet, keys)).map(p => { p._ll = where(p); return p; }).filter(p => p._ll), d3.symbolTriangle, () => 110,
      (e, p) => pinTip(e, p.name, [['Type', p.type], ['District', p.district], ['Address', p.address], ['Pincode', p.pin]]));
    const isDepotP = p => /depot/i.test(p.type || '');
    if (S.layers.plants || S.layers.depots) pinLayer(p => (isDepotP(p) ? 'depot' : 'plant'), plants.filter(p => pinIn(p, scopeSet, keys) && (isDepotP(p) ? S.layers.depots : S.layers.plants)).map(p => { p._ll = where(p); return p; }).filter(p => p._ll), d3.symbolSquare, () => 180,
      (e, p) => pinTip(e, p.name, [['Type', p.type], ['District', p.district], ['Capacity', p.capacity ? tons(p.capacity) + '/yr' : '—']]));
    applyPinSize();
  }
  function drawLayers() {
    const box = document.getElementById('layers'); box.replaceChildren(); box.appendChild(el('span', 'ctl-label', 'Show on map'));
    const nDepot = plants.filter(p => /depot/i.test(p.type || '')).length;
    [['projects', 'Projects', projects.length, 'proj'], ['deliveries', 'JSW One deliveries', sales ? sales.facts.length : 0, 'deliv'], ['sellers', 'Sellers', sellers.length, 'seller'], ['plants', 'JSW plants', plants.length - nDepot, 'plant'], ['depots', 'Depots', nDepot, 'depot']].forEach(([k, t, n, cls]) => {
      const l = el('label', 'layer' + (n ? '' : ' off')); const cb = el('input'); cb.type = 'checkbox'; cb.checked = S.layers[k] && n > 0; cb.disabled = !n;
      cb.onchange = () => { S.layers[k] = cb.checked; render(); };
      const dot = el('i', 'key ' + cls); l.append(cb, dot, el('span', null, n ? t : `${t} (no data yet)`)); box.appendChild(l);
    });
    if (projects.length && S.layers.projects) {   // tick / untick project circles by status
      const lg = el('span', 'pstat-key'); lg.setAttribute('role', 'group'); lg.setAttribute('aria-label', 'Project circles');
      [['acq', 'Acquired'], ['be', 'In BE'], ['gap', 'Untapped']].forEach(([k, t]) => {
        const l = el('label', 'layer small'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = S.layers[k];
        cb.onchange = () => { S.layers[k] = cb.checked; render(); };
        l.append(cb, el('i', 'pdot ' + k), el('span', null, `${t} · ${num(projects.filter(p => pStatus(p) === k).length)}`)); lg.appendChild(l);
      });
      box.appendChild(lg);
    }
    if (!clusters.length) return;
    // Borders: by district, by cluster, or both · see-through cluster colours on/off
    const seg = el('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Borders');
    seg.appendChild(el('span', 'ctl-label', 'Borders'));
    [['district', 'District'], ['cluster', 'Cluster'], ['both', 'Both']].forEach(([v, t]) => {
      const b = el('button', 'seg-btn' + (S.borders === v ? ' active' : ''), t); b.type = 'button'; b.setAttribute('aria-pressed', S.borders === v);
      b.onclick = () => { S.borders = v; render(); }; seg.appendChild(b);
    });
    box.appendChild(seg);
    const l = el('label', 'layer'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = S.clusterFill;
    cb.onchange = () => { S.clusterFill = cb.checked; render(); };
    l.append(cb, el('i', 'key clfill'), el('span', null, 'Cluster colours')); box.appendChild(l);
  }

  // ---- tooltip ----
  function placeTip(e) {
    const r = card.getBoundingClientRect(); let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
    const tw = tip.offsetWidth || 240, th = tip.offsetHeight || 200;
    if (x + tw > r.width - 6) x = e.clientX - r.left - tw - 14; if (x < 6) x = 6; if (y + th > r.height - 6) y = r.height - th - 6; if (y < 6) y = 6;
    tip.style.left = x + 'px'; tip.style.top = y + 'px'; tip.style.opacity = 1;
  }
  function rows(list) { list.forEach(([k, v]) => { const row = el('div', 'row'); row.append(el('span', null, k), el('span', null, v || '—')); tip.appendChild(row); }); }
  function pinTip(e, title, list) { tip.replaceChildren(el('h4', null, title)); rows(list); placeTip(e); }
  function showTip(e, f, isActive) {
    tip.replaceChildren();
    const p = f.properties;
    if (!p.unit && !p.st) { tip.append(el('h4', null, p.name), el('div', 'tz', 'Not in the datasheet')); return placeTip(e); }
    if (!isActive && p.st) return hideTip();
    const s = featStats(f);
    const cm = p.st && clusterMode() && clusterOf.get(p.key);
    tip.appendChild(el('h4', null, cm ? 'Cluster ' + cm : p.st ? p.name : p.unit.name));
    tip.appendChild(el('div', 'tz', (cm ? `whole cluster · ${p.unit?.name || p.st} · you are on ${p.name}` : p.st ? `${p.unit?.name || p.st}${clusterOf.get(p.key) ? ' · cluster ' + clusterOf.get(p.key) : ''}` : `${p.unit.region} region`) + ` · ${fyText()}` + (!isActive ? ' · click to open' : cm ? ' · click to select cluster' : '')));
    rows([['Market potential', tons(s.pot)], ['Opportunity', tons(s.opp)], ['Project Today volume', tons(s.pv || null)], ['JSW One volume', tons(s.jsw || null)],
      ['Share vs potential', pct(s.msMP)], ['Share vs Project Today', pct(s.msPT)], ['Active customers', num(s.cust)], ['New customers', num(s.newC)], ['Upcoming projects', num(s.pc)]]);
    placeTip(e);
  }
  function hideTip() { tip.style.opacity = 0; }

  function drawLegend(info, m) {
    const box = document.getElementById('legend'); box.replaceChildren();
    const lab = el('span', null, m.label + (m.categorical ? '' : ` · ${fyText()}`) + (clusterMode() && !m.categorical ? ' · by cluster' : '') + ':'); lab.style.fontWeight = '700'; box.appendChild(lab);
    const sw = (c, t) => { const s = el('span', 'sw'); const i = el('i'); i.style.background = c; s.append(i, el('span', null, t)); box.appendChild(s); };
    if (info.cat) { if (!info.cat.length) box.appendChild(el('span', null, distMode() ? 'No clusters filled yet' : 'Select a state to see its clusters')); info.cat.forEach(([c, t]) => sw(c, t)); return; }
    if (info.hasZero) sw(cssVar('--map-zero'), 'No data / none');
    if (info.hasValues) {
      const q = info.scale.quantiles(), r = info.scale.range();
      if (r.length === 1) sw(r[0], 'Has value');
      else r.forEach((c, i) => sw(c, i === 0 ? '< ' + m.fmt(q[0]) : i === r.length - 1 ? '≥ ' + m.fmt(q[i - 1]) : m.fmt(q[i - 1]) + ' – ' + m.fmt(q[i])));
    }
    if (m.note) box.appendChild(el('span', 'hint', m.note));
    if (!info.hasValues) box.appendChild(el('span', null, distMode() ? 'No district-level data for this measure – pick another in “Colour map by”.' : 'No data for this measure yet.'));
  }

  function drawCrumbs() {
    const c = document.getElementById('crumbs'); c.replaceChildren();
    const add = (t, fn) => { if (c.children.length) c.appendChild(el('span', 'sep', '›')); if (fn) { const b = el('button', null, t); b.type = 'button'; b.onclick = fn; c.appendChild(b); } else c.appendChild(el('span', 'cur', t)); };
    const scopeU = unitsInScope();
    const deeper = S.states.size || S.district || S.clusters.size || S.districts.size || S.city;
    add('All India', S.regions.size || deeper ? () => { S.regions.clear(); S.states.clear(); S.clusters.clear(); S.districts.clear(); S.city = null; S.district = null; buildFilters(); render(); } : null);
    if (S.regions.size) add([...S.regions].join(' + '), deeper ? () => { S.states.clear(); S.districts.clear(); S.clusters.clear(); S.city = null; S.district = null; buildFilters(); render(); } : null);
    if (S.states.size) add(S.states.size === 1 ? byCode.get([...S.states][0]).name : `${S.states.size} states`, S.district || S.districts.size || S.clusters.size || S.city ? () => { S.districts.clear(); S.clusters.clear(); S.city = null; S.district = null; buildFilters(); render(); } : null);
    if (S.clusters.size) add(S.clusters.size === 1 ? 'Cluster ' + [...S.clusters][0] : `${S.clusters.size} clusters`);
    if (S.districts.size) add(S.districts.size === 1 ? distByKey.get([...S.districts][0]).properties.name : `${S.districts.size} districts`, S.district ? () => { S.district = null; render(); } : null);
    if (S.city) add(S.city);
    if (S.district) add(distByKey.get(S.district).properties.name);
    if (deliveryCodes) c.appendChild(el('span', 'hint', `Showing ${deliveryCodes.size} delivery state(s) of the selected associate/team.`));
    c.appendChild(el('span', 'hint', S.district ? 'Click the district again to go back' : distMode() ? 'Click a district to zoom in' : scopeU.length ? 'Click a state to see its districts' : 'No deliveries for this selection'));
  }
  const scopeName = () => S.district ? distByKey.get(S.district).properties.name
    : S.city ? S.city
    : S.districts.size === 1 ? distByKey.get([...S.districts][0]).properties.name : S.districts.size ? `${S.districts.size} districts`
    : S.clusters.size === 1 ? 'Cluster ' + [...S.clusters][0]
    : S.states.size === 1 ? byCode.get([...S.states][0]).name : S.states.size ? `${S.states.size} states`
    : S.regions.size ? [...S.regions].join(' + ') + ' region' : 'All India';

  // ================= dashboard panel =================
  function drawPanel() {
    const P = document.getElementById('panel'); P.replaceChildren();
    const s = scopeStats();
    const nm = (set, dim, word) => set.size === 1 ? sales.dims[dim][[...set][0]] || `1 ${word}` : `${set.size} ${word}s`;
    const filt = [S.assoc.size && nm(S.assoc, 'assoc', 'associate'), S.team.size && nm(S.team, 'team', 'team'), S.clusters.size && `${S.clusters.size} cluster(s)`,
      S.pseg.size && [...S.pseg].join(' / '), S.credit.size && `${S.credit.size} credit type(s)`, S.tmt.size && 'category', S.brand.size && 'brand', S.supply.size && 'supply type'].filter(Boolean);
    const head = el('div', 'p-head'); head.append(el('h2', null, scopeName()), el('div', 'sub', fyText() + (filt.length ? ' · filtered by ' + filt.join(', ') : '')));
    P.appendChild(head);
    const cols = el('div', 'cardcols');
    const colA = el('div', 'cardcol'), colB = el('div', 'cardcol');
    const listLink = fn => { const b = el('button', 'go-btn', 'List ›'); b.type = 'button'; b.onclick = e => { e.stopPropagation(); fn(); }; return b; };
    // Single-number card
    const card = (col, lab, val, sub, onList, extra) => {
      const b = el('div', 'kpi' + (val === '—' ? ' empty' : ''));
      const top = el('div', 'k-row'); top.appendChild(el('div', 'k', lab)); if (onList) top.appendChild(listLink(onList)); b.appendChild(top);
      if (val !== null) b.appendChild(el('div', 'v', val)); if (sub) b.appendChild(el('div', 's', sub)); if (extra) b.appendChild(extra);
      col.appendChild(b);
    };
    // Card with several lines: [label, value, small note, onClick]
    const multi = (col, title, rowsArr, onList) => {
      const b = el('div', 'kpi multi');
      const top = el('div', 'k-row'); top.appendChild(el('div', 'k', title)); if (onList) top.appendChild(listLink(onList)); b.appendChild(top);
      rowsArr.forEach(([l, v, note, fn]) => {
        const r = el(fn ? 'button' : 'div', 'm-row' + (fn ? ' link' : '') + (v === '—' ? ' empty' : '')); if (fn) { r.type = 'button'; r.onclick = fn; }
        const left = el('div'); left.appendChild(el('span', 'm-l', l)); if (note) left.appendChild(el('span', 'm-n', note));
        r.append(left, el('span', 'm-v', v)); b.appendChild(r);
      });
      col.appendChild(b);
    };
    // ---- left column ----
    const prodF = S.assoc.size || S.team.size || S.tmt.size || S.brand.size || S.credit.size || S.supply.size;
    card(colA, 'Market potential', tons(s.pot), (s.pot == null ? (keysInScope() ? 'Only at state level in the sheet' : 'No data for this view') : [...fySel()].sort().join(' + ') + ' · full year') + (prodF ? ' · total market (not split by brand / associate / supply)' : ''));
    card(colA, 'Project Today volume', tons(s.pv || null), `TMT demand · ${windowLbl}` + (prodF ? ' · all projects (not split by brand / associate / supply)' : ''), projects.length ? () => openProjects() : null);
    card(colA, 'JSW Construct invoiced volume', tons(s.jsw || null), `TMT invoiced · ${fyText()}`, sales ? () => openCustomers() : null);
    const oppList = oppRowsFor(unitsInScope(), keysInScope());
    // Total opportunity (all stages) + its list; under it: lost opportunity, its own list, and MT by lost reason
    const lostList = oppList.filter(isLost), lostMt = lostList.reduce((a, r) => a + r.mt, 0);
    let lostBox = null;
    if (lostList.length) {
      lostBox = el('div', 'lost-box');
      const hd = el('div', 'k-row'); const t = el('div', 'lost-t'); t.append(el('span', null, 'Lost opportunity'), el('b', null, tons(lostMt)));
      hd.append(t, listLink(() => openOpportunity(lostList, 'Lost opportunity'))); lostBox.appendChild(hd);
      const byR = new Map(); lostList.forEach(r => byR.set(r.reason || 'Not given', (byR.get(r.reason || 'Not given') || 0) + r.mt));
      const rs = el('div', 'lost-reasons');
      [...byR.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, v]) => {
        const x = el('button', 'lost-r'); x.type = 'button'; x.title = `Show lost opportunity – ${k}`;
        x.append(el('span', null, k), el('b', null, tons(v)), el('i', null, pct(v / lostMt * 100, 0)));
        x.onclick = () => openOpportunity(lostList.filter(r => (r.reason || 'Not given') === k), `Lost opportunity · ${k}`); rs.appendChild(x);
      });
      lostBox.appendChild(rs);
    }
    card(colA, 'JSW Construct opportunity volume', tons(s.opp), s.opp == null ? 'No data in sheet yet' : `Total opportunity (all stages) · ${[...fySel()].sort().join(' + ')}`, oppList.length ? () => openOpportunity(oppList) : null, lostBox);
    const act = scopeActivity();
    const bk = el('div', 'buckets');
    [['D-30', 'd30'], ['D-60', 'd60'], ['D-90', 'd90']].forEach(([k, f]) => { const x = el('div', 'bucket'); x.title = act ? `${num(act.last[f])} of ${num(act.last.den)} customers in ${sales.months[act.last.m]}` : ''; x.append(el('span', null, k), el('b', null, act ? pct(act[f], 1) : '—')); bk.appendChild(x); });
    card(colA, 'Customer activity (D-30 / D-60 / D-90)', null, act ? `Avg of monthly % · ${fyText()} · base = customers who bought in the last 6 months` : 'No sales in this view', null, bk);
    // ---- right column ----
    const hasLoc = sellers.length || plants.length;
    // separate counts: sellers by type (distributor / plant / plant depot) and JSW plants vs JSW depots
    const lk = keysInScope(), lset = new Set(unitsInScope());
    const inS = p => pinIn(p, lset, lk) || (!lk && lset.has(byCode.get(p.code)));
    const sIn = sellers.filter(inS), pIn = plants.filter(inS);
    const isDepot = t => /depot/i.test(t || '');
    const cnt = (arr, f) => (hasLoc ? num(arr.filter(f).length) : '—');
    // three buckets: Sellers (Sellers tab) · JSW Plant and Depot (JSW_Plants tab, split by Plant Type)
    multi(colB, 'Sellers & plants', [
      ['Sellers', cnt(sIn, () => true)],
      ['JSW Plant', cnt(pIn, p => !isDepot(p.type))],
      ['Depot', cnt(pIn, p => isDepot(p.type))]], hasLoc ? () => openLocations() : null);
    multi(colB, 'Projects', [
      ['Upcoming projects', num(s.pc || null), windowLbl, projects.length ? () => openProjects() : null],
      ['Contractors', num(s.contr || null), s.contr ? `${num(s.contrInv)} invoiced by us · ${num(s.contrBE)} in BE` : '', projects.length ? () => openContractors() : null],
      ['Untapped project companies', num(s.untapped || null), 'Promoters/contractors not in BE', projects.length ? () => { S.tab = 'pros'; drawPanel(); document.querySelector('.tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } : null]
    ]);
    multi(colB, 'Customers', [
      ['Active customers', num(s.cust || null), s.cust ? `${num(companies(s.custSet).length)} companies (PAN)` : '', sales ? () => openCustomers() : null],
      ['New customers', num(s.newC || null), 'First invoice in this period', sales ? () => openCustomers(true) : null]
    ], sales ? () => openCustomers() : null);
    multi(colB, 'Share of invoiced volume', [
      ['From companies present in Project Today', pct(s.ptPct, 1)],
      ['From SL accounts', hasSL ? pct(s.slPct, 1) : '—', hasSL ? '' : 'SL accounts not filled yet']
    ]);
    cols.append(colA, colB); P.appendChild(cols);

    const tabs = [['perf', 'Performance'], ['cust', 'Customers'], ['proj', 'Projects'], ['pros', 'Prospects']];
    const bar = el('div', 'tabs'); bar.setAttribute('role', 'tablist');
    tabs.forEach(([id, n]) => { const b = el('button', 'tab' + (S.tab === id ? ' active' : ''), n); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.tab === id); b.onclick = () => { S.tab = id; drawPanel(); }; bar.appendChild(b); });
    P.appendChild(bar);
    const body = el('div', 'tabbody');
    if (S.tab === 'perf') perfTab(body, s);
    else if (S.tab === 'cust') custTab(body);
    else if (S.tab === 'proj') projTab(body);
    else prosTab(body);
    P.appendChild(body);

  }

  // ---------- simple lists (opportunity, sellers & plants, contractors) ----------
  function simpleList(title, sub, cols, rowsArr, file) {
    const search = el('input'); search.type = 'search'; search.placeholder = 'Search…'; search.setAttribute('aria-label', 'Search list');
    const dl = el('button', 'ds-btn ds-btn-ghost', 'Download CSV'); dl.type = 'button';
    const holder = el('div');
    const m = openModal(title, sub, holder, [search, dl]);
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const list = q ? rowsArr.filter(r => r.some(v => String(v ?? '').toLowerCase().includes(q))) : rowsArr;
      m.sub.textContent = `${num(list.length)} rows · ${sub}`;
      holder.replaceChildren(tbl(cols.map(([h, n]) => [h, n ? 'num' : '']), list.slice(0, 500).map(r => { const tr = el('tr'); r.forEach((v, i) => { const td = el('td', (cols[i][1] ? 'num' : '') + (i === 0 ? ' main' : ''), v == null || v === '' ? '—' : cols[i][1] ? num(v) : String(v)); td.title = td.textContent; tr.appendChild(td); }); return tr; }), 'full'));
      dl.onclick = () => csvDownload(file, cols.map(c => c[0]), list);
    };
    search.oninput = draw; draw(); search.focus();
  }
  function openOpportunity(list, title = 'Opportunity') {
    // one row per customer · associate · FY · status · lost reason · category · brand · district
    const g = new Map();
    list.forEach(r => { const k = [r.cust, r.custName, r.assoc, r.fy, r.status, r.reason, r.tmt, r.brand, r.code, r.district, r.cluster].join('|'); const x = g.get(k); if (x) x.mt += r.mt; else g.set(k, { ...r }); });
    const lostT = list.filter(isLost).reduce((a, r) => a + r.mt, 0), allT = list.reduce((a, r) => a + r.mt, 0);
    simpleList(`${title} · ${scopeName()}`, `${[...fySel()].sort().join(' + ')} · total ${tons(allT)} · lost ${tons(lostT)}`,
      [['Customer name'], ['TMT (MT)', true], ['Customer GST'], ['Associate'], ['Status'], ['Lost reason'], ['Category'], ['Brand'], ['Cluster'], ['State'], ['District'], ['FY']],
      [...g.values()].sort((a, b) => b.mt - a.mt).map(r => [r.custName, Math.round(r.mt), r.cust, r.assoc, r.status, r.reason, r.tmt, r.brand, r.cluster, byCode.get(r.code)?.name, r.district, r.fy]), `opportunity_${scopeName()}`);
  }
  function openLocations() {
    const keys = keysInScope(), scopeSet = new Set(unitsInScope());
    const rowsArr = [...sellers.filter(p => pinIn(p, scopeSet, keys) || (!keys && scopeSet.has(byCode.get(p.code)))).map(p => [p.name, 'Seller', byCode.get(p.code)?.name, p.district, p.address, p.pin]),
      ...plants.filter(p => pinIn(p, scopeSet, keys) || (!keys && scopeSet.has(byCode.get(p.code)))).map(p => [p.name, /depot/i.test(p.type || '') ? 'Depot' : 'JSW Plant', byCode.get(p.code)?.name, p.district, '', p.pin])];
    simpleList(`Sellers, JSW Plant & Depot · ${scopeName()}`, 'Sellers tab + JSW_Plants tab', [['Name'], ['Type'], ['State'], ['District'], ['Address'], ['Pincode']], rowsArr, `sellers_plants_${scopeName()}`);
  }
  function openContractors() {
    const by = new Map();
    projectsInScope().forEach(p => { if (!p.contractor) return; const e = by.get(p.contractor) || { n: p.contractor, c: 0, vol: 0, be: false }; e.c++; e.vol += p.vol; if (hasRoleBE ? p.cBE : p.inBE) e.be = true; by.set(p.contractor, e); });
    simpleList(`Contractors · ${scopeName()}`, `On upcoming projects · ${windowLbl}`, [['Contractor'], ['TMT demand (MT)', true], ['Invoiced by JSW One'], ['In BE'], ['Projects', true]],
      [...by.values()].sort((a, b) => b.vol - a.vol).map(e => [e.n, Math.round(e.vol), custCoSet.has(coName(e.n)) ? 'Yes' : 'No', e.be ? 'Yes' : 'No', e.c]), `contractors_${scopeName()}`);
  }

  // ---------- Performance ----------
  function bars(title, pts, foot) {
    const box = el('div'); box.appendChild(el('div', 'sec', title));
    if (!pts.some(p => p.v)) { box.appendChild(el('div', 'note', 'No sales for this selection.')); return box; }
    const CW = 520, CH = 160, ml = 40, mr = 4, mt = 8, mb = 20;
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    node.setAttribute('viewBox', `0 0 ${CW} ${CH}`); node.setAttribute('class', 'spark'); node.setAttribute('role', 'img'); node.setAttribute('aria-label', title);
    const s = d3.select(node);
    const x = d3.scaleBand().domain(pts.map(p => p.label)).range([ml, CW - mr]).padding(0.18);
    const y = d3.scaleLinear().domain([0, d3.max(pts, p => p.v) || 1]).nice().range([CH - mb, mt]);
    s.append('g').attr('class', 'ax').attr('transform', `translate(${ml},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(CW - ml - mr)).tickFormat(d3.format('~s')));
    s.append('g').selectAll('rect').data(pts).join('rect').attr('x', p => x(p.label)).attr('width', x.bandwidth()).attr('y', p => y(p.v)).attr('height', p => y(0) - y(p.v)).attr('rx', 1.5)
      .attr('class', p => (p.hi ? 'cur' : 'old')).append('title').text(p => `${p.label}: ${num(p.v)} MT`);
    pts.forEach(p => { if (/^Apr/.test(p.label)) s.append('text').attr('class', 'axl').attr('x', x(p.label)).attr('y', CH - 5).text(p.label); });
    box.appendChild(node); if (foot) box.appendChild(el('div', 'foot', foot));
    return box;
  }
  function perfTab(body, s) {
    body.appendChild(el('h3', 'tab-h', 'Construct sales (TMT MT)'));
    if (sales) {
      const keys = keysInScope(); const series = new Array(M).fill(0);
      (keys ? [...keys].map(k => D.get(k)).filter(Boolean) : unitsInScope().map(u => U.get(u.code))).forEach(p => p.months.forEach((v, i) => (series[i] += v)));
      let last = M - 1; while (last >= 0 && !series[last]) last--;
      body.appendChild(bars('JSW One TMT sold per month (MT)', sales.months.slice(0, last + 1).map((m, i) => ({ label: m, v: series[i], hi: monthOk(i) })), 'Dark bars = selected period. Hover a bar for its value.'));
    }
    const dm = distMode();
    const sec = el('div'); sec.appendChild(el('div', 'sec', dm ? 'Districts' : 'States'));
    let list;
    if (!dm) list = unitsInScope().map(u => ({ name: u.name, s: stats([u], null), go: () => { S.states = new Set([u.code]); S.district = null; render(); } }));
    else { const keys = keysInScope(); const scopeSet = new Set(unitsInScope()); list = dists.filter(f => (keys ? keys.has(f.properties.key) : scopeSet.has(f.properties.unit))).map(f => ({ name: f.properties.name + (S.states.size > 1 ? `, ${f.properties.unit.code}` : ''), s: featStats(f), go: () => { S.district = f.properties.key; render(); } })); }
    list.sort((a, b) => (b.s.jsw - a.s.jsw) || ((b.s.pot || 0) - (a.s.pot || 0)) || ((b.s.pv || 0) - (a.s.pv || 0)));
    const t = tbl([['Name', ''], ['Potential', 'num'], ['JSW One (MT)', 'num'], ['Share', 'num'], ['Customers', 'num'], ['Proj. demand', 'num']], list.slice(0, 40).map(r => {
      const tr = el('tr', 'click'); tr.append(el('td', null, r.name), el('td', 'num', tons(r.s.pot)), el('td', 'num', num(r.s.jsw)), el('td', 'num', pct(r.s.msMP)), el('td', 'num', num(r.s.cust)), el('td', 'num', tons(r.s.pv || null)));
      tr.onclick = r.go; return tr;
    }));
    sec.appendChild(t);
    sec.appendChild(el('div', 'foot', `Click a row to zoom in.${list.length > 40 ? ` Showing top 40 of ${list.length}.` : ''}`));
    body.appendChild(sec);
  }
  function tbl(heads, trs, cls) {
    const wrap = el('div', 'tbl-wrap'), t = el('table', cls), th = el('thead'), hr = el('tr');
    heads.forEach(([x, c]) => hr.appendChild(el('th', c, x))); th.appendChild(hr); t.appendChild(th);
    const tb = el('tbody'); trs.forEach(r => tb.appendChild(r)); t.appendChild(tb); wrap.appendChild(t); return wrap;
  }

  // ---------- Customers (one row per company / PAN) ----------
  function customerGsts(onlyNew) {
    if (!sales) return [];
    const keys = keysInScope(); const codes = new Set(unitsInScope().map(u => u.code));
    const agg = new Map();
    for (const f of sales.facts) {
      const [ci, ai, ui, di, mi, , , si] = f, q = f[12];
      if (!monthOk(mi) || !codes.has(units[ui].code) || !factOk(f)) continue;
      if (keys && !keys.has(salesDistKey[di])) continue;
      const r = agg.get(ci) || { ci, vol: 0, last: -1, assoc: {}, seg: {}, st: new Set(), dist: new Set() };
      r.vol += q; r.last = Math.max(r.last, mi); r.assoc[sales.dims.assoc[ai]] = (r.assoc[sales.dims.assoc[ai]] || 0) + q; r.seg[sales.dims.seg[si]] = (r.seg[sales.dims.seg[si]] || 0) + q;
      r.st.add(units[ui].name); const dn = sales.dims.dist[di].split('|')[1]; if (dn) r.dist.add(dn);
      agg.set(ci, r);
    }
    let out = [...agg.values()];
    if (onlyNew) out = out.filter(r => isNewCust(r.ci));
    return out;
  }
  const topKey = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  function companies(custSet, onlyNew) {
    const gsts = custSet ? customerGsts(onlyNew).filter(r => custSet.has(r.ci)) : customerGsts(onlyNew);
    const by = new Map();
    for (const r of gsts) {
      const c = customers[r.ci]; const pan = c.pan || c.g;
      const x = by.get(pan) || { pan, gsts: [], vol: 0, last: -1, assoc: {}, seg: {}, st: new Set(), dist: new Set(), name: {}, isNew: false };
      x.gsts.push({ ...r, c }); x.vol += r.vol; x.last = Math.max(x.last, r.last); x.name[c.n] = (x.name[c.n] || 0) + r.vol;
      for (const [k, v] of Object.entries(r.assoc)) x.assoc[k] = (x.assoc[k] || 0) + v; for (const [k, v] of Object.entries(r.seg)) x.seg[k] = (x.seg[k] || 0) + v;
      r.st.forEach(v => x.st.add(v)); r.dist.forEach(v => x.dist.add(v)); if (isNewCust(r.ci)) x.isNew = true;
      by.set(pan, x);
    }
    return [...by.values()].sort((a, b) => b.vol - a.vol).map(x => ({ ...x, name: topKey(x.name), assocList: Object.entries(x.assoc).sort((a, b) => b[1] - a[1]).map(e => e[0]), segTop: topKey(x.seg) }));
  }
  const CUST_COLS = [
    { h: 'Customer name', w: 200, get: x => x.name, main: true },
    { h: 'TMT (MT)', w: 90, get: x => Math.round(x.vol), num: true, fmt: num },
    { h: 'Last invoice', w: 90, get: x => (x.last >= 0 ? sales.months[x.last] : '') },
    { h: 'Associate', w: 150, get: x => x.assocList.join(', ') },
    { h: 'State', w: 140, get: x => [...x.st].join(', ') },
    { h: 'District', w: 140, get: x => [...x.dist].join(', ') },
    { h: 'GST', w: 150, get: x => (x.gsts.length === 1 ? x.gsts[0].c.g : `${x.gsts.length} GSTs`) },
    { h: 'PAN', w: 110, get: x => x.pan }
  ];
  function custTable(list, opts = {}) {
    const wrap = el('div', 'cust-wrap' + (opts.big ? ' big' : ''));
    const t = el('table', 'full cust'); const cg = el('colgroup');
    CUST_COLS.forEach(c => { const col = el('col'); col.style.width = c.w + 'px'; cg.appendChild(col); }); t.appendChild(cg);
    const th = el('thead'), hr = el('tr');
    CUST_COLS.forEach((c, i) => {
      const h = el('th', c.num ? 'num' : '', c.h); const grip = el('span', 'grip'); grip.title = 'Drag to resize';
      grip.onmousedown = e => { e.preventDefault(); const sx = e.clientX, sw = CUST_COLS[i].w; const mv = ev => { CUST_COLS[i].w = Math.max(60, sw + ev.clientX - sx); cg.children[i].style.width = CUST_COLS[i].w + 'px'; }; const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); }; document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); };
      h.appendChild(grip); hr.appendChild(h);
    });
    th.appendChild(hr); t.appendChild(th);
    const tb = el('tbody');
    list.slice(0, opts.limit || list.length).forEach(x => {
      const tr = el('tr', x.gsts.length > 1 ? 'click' : null);
      CUST_COLS.forEach(c => { const v = c.get(x); const td = el('td', (c.num ? 'num' : '') + (c.main ? ' main' : ''), v === '' || v == null ? '—' : c.fmt ? c.fmt(v) : String(v)); if (c.main) { if (x.gsts.length > 1) td.prepend(el('span', 'caret', '▸ ')); if (x.isNew) td.appendChild(el('span', 'tag mini green', 'New')); } td.title = td.textContent; tr.appendChild(td); });
      tb.appendChild(tr);
      if (x.gsts.length > 1) {
        const subs = x.gsts.sort((a, b) => b.vol - a.vol).map(g => {
          const sr = el('tr', 'subrow'); sr.hidden = true;
          const cells = [g.c.n, num(g.vol), sales.months[g.last], Object.keys(g.assoc).join(', '), [...g.st].join(', '), [...g.dist].join(', '), g.c.g, x.pan];
          cells.forEach((v, i) => { const td = el('td', i === 1 ? 'num' : i === 0 ? 'main' : '', v || '—'); td.title = td.textContent; sr.appendChild(td); });
          tb.appendChild(sr); return sr;
        });
        tr.onclick = () => { const open = subs[0].hidden; subs.forEach(s => (s.hidden = !open)); tr.querySelector('.caret').textContent = open ? '▾ ' : '▸ '; };
      }
    });
    t.appendChild(tb); wrap.appendChild(t); return wrap;
  }
  function csvDownload(file, heads, rowsArr) {
    const esc = v => { let s = v == null ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const csv = [heads.map(esc).join(','), ...rowsArr.map(r => r.map(esc).join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = file.replace(/[^\w-]+/g, '_') + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const custCsv = list => csvDownload(`customers_${scopeName()}`, ['Customer name', 'TMT (MT)', 'Last invoice', 'Associate', 'State', 'District', 'GST', 'PAN', 'New'],
    list.flatMap(x => x.gsts.map(g => [g.c.n, Math.round(g.vol), sales.months[g.last], Object.keys(g.assoc).join(', '), [...g.st].join(', '), [...g.dist].join(', '), g.c.g, x.pan, isNewCust(g.ci) ? 'Yes' : ''])));
  function custTab(body) {
    const list = companies();
    const gstN = list.reduce((a, x) => a + x.gsts.length, 0);
    const head = el('div', 'tab-tools');
    head.appendChild(el('div', 'sec', `${num(list.length)} companies · ${num(gstN)} GSTs · ${fyText()}`));
    const ex = el('button', 'ds-btn ds-btn-ghost', 'Full screen'); ex.type = 'button'; ex.onclick = () => openCustomers();
    const dl = el('button', 'ds-btn ds-btn-ghost', 'Download CSV'); dl.type = 'button'; dl.onclick = () => custCsv(list);
    const tools = el('div', 'btns'); tools.append(ex, dl); head.appendChild(tools); body.appendChild(head);
    if (!list.length) { body.appendChild(el('div', 'note', 'No customers for this selection.')); return; }
    body.appendChild(custTable(list, { limit: 200 }));
    body.appendChild(el('div', 'foot', 'One row per company (PAN). Click a company with ▸ to see each GST. Drag a column edge to resize; drag the bottom-right corner to resize the box.' + (list.length > 200 ? ' Showing top 200 – use Full screen for all.' : '')));
  }

  // ---------- pop-up (full screen, resizable) ----------
  let modal = null;
  const onKey = e => { if (e.key === 'Escape') closeModal(); };
  function closeModal() { if (modal) { modal.remove(); modal = null; document.removeEventListener('keydown', onKey); } }
  function openModal(title, sub, bodyNode, toolsNodes = []) {
    closeModal();
    modal = el('div', 'modal-back'); modal.onclick = e => { if (e.target === modal) closeModal(); };
    const box = el('div', 'modal'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', title);
    const head = el('div', 'modal-h'); const tb = el('div'); tb.append(el('h3', null, title), el('div', 'sub', sub));
    const tools = el('div', 'modal-tools'); toolsNodes.forEach(n => tools.appendChild(n));
    const x = el('button', 'ds-btn ds-btn-ghost', 'Close'); x.type = 'button'; x.onclick = closeModal; tools.appendChild(x);
    head.append(tb, tools); const b = el('div', 'modal-b'); b.appendChild(bodyNode);
    box.append(head, b); modal.appendChild(box); document.body.appendChild(modal);
    document.addEventListener('keydown', onKey);
    return { body: b, sub: head.querySelector('.sub') };
  }
  function openCustomers(onlyNew) {
    const all = companies(null, onlyNew);
    const search = el('input'); search.type = 'search'; search.placeholder = 'Search name, GST, PAN, district…'; search.setAttribute('aria-label', 'Search customers');
    const dl = el('button', 'ds-btn ds-btn-ghost', 'Download CSV'); dl.type = 'button';
    const holder = el('div');
    const m = openModal(`${onlyNew ? 'New customers' : 'Customers'} · ${scopeName()}`, '', holder, [search, dl]);
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const list = q ? all.filter(x => [x.name, x.pan, ...x.gsts.map(g => g.c.g + ' ' + g.c.n), ...x.dist, ...x.assocList].join(' ').toLowerCase().includes(q)) : all;
      m.sub.textContent = `${num(list.length)} companies · ${num(list.reduce((a, x) => a + x.gsts.length, 0))} GSTs · ${fyText()}`;
      holder.replaceChildren(custTable(list, { big: true })); dl.onclick = () => custCsv(list);
    };
    search.oninput = draw; draw(); search.focus();
  }

  // ---------- Projects / Prospects ----------
  function projectsInScope() {
    const keys = keysInScope(); const scopeSet = new Set(unitsInScope());
    return projects.filter(p => pinIn(p, scopeSet, keys) && projOk(p)).sort((a, b) => b.vol - a.vol);
  }
  function projTab(body) {
    const list = projectsInScope();
    if (!list.length) { body.appendChild(el('div', 'note', 'No projects for this selection.')); return; }
    const total = list.reduce((a, p) => a + p.vol, 0);
    const by = {}; list.forEach(p => (by[p.type || p.industry || 'Other'] = (by[p.type || p.industry || 'Other'] || 0) + p.vol));
    const sec = el('div'); sec.appendChild(el('div', 'sec', 'What is being built'));
    Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6).forEach(([b, v]) => { const r = el('div', 'mix'); const l = el('div', 'mix-l'); l.append(el('span', null, b), el('span', 'mix-v', `${pct(v / total * 100, 0)} · ${tons(v)}`)); const t = el('div', 'mix-t'); const f = el('div', 'mix-f'); f.style.width = Math.max(2, v / total * 100) + '%'; t.appendChild(f); r.append(l, t); sec.appendChild(r); });
    body.appendChild(sec);
    const s2 = el('div'); s2.appendChild(el('div', 'sec', 'Biggest upcoming projects'));
    s2.appendChild(tbl([['Project', ''], ['TMT', 'num'], ['BE', 'num']], list.slice(0, 8).map(p => {
      const tr = el('tr'); const td = el('td'); td.append(el('div', 'p-name', p.name), el('div', 'p-sub', [p.promoter, p.contractor && 'contractor ' + p.contractor].filter(Boolean).join(' · ')), el('div', 'p-sub', [p.district, p.industry, p.stage].filter(Boolean).join(' · ')));
      const be = el('td', 'num'); be.appendChild(el('span', 'tag ' + (p.inBE ? 'green' : 'amber'), p.inBE == null ? '—' : p.inBE ? 'Yes' : 'No')); tr.append(td, el('td', 'num', tons(p.vol)), be); return tr;
    }), 'list'));
    const more = el('button', 'ds-btn ds-btn-ghost more', `View all ${num(list.length)} projects ›`); more.type = 'button'; more.onclick = () => openProjects(); s2.appendChild(more);
    body.appendChild(s2);
  }
  function openProjects(company) {
    let all = projectsInScope(); if (company) all = all.filter(p => p.promoter === company || p.contractor === company);
    const cols = [['Project', p => p.name], ['TMT (MT)', p => p.vol], ['Invoiced', p => (p.invoiced == null ? '' : p.invoiced ? 'Yes' : 'No')], ['In BE', p => (p.inBE == null ? '' : p.inBE ? 'Yes' : 'No')], ['State', p => byCode.get(p.code)?.name], ['District', p => p.district], ['Segment', p => p.segment],
      ['Promoter', p => p.promoter], ['Contractor', p => p.contractor], ['Industry', p => p.industry], ['Stage', p => p.stage], ['Ends', p => p.ends]];
    const search = el('input'); search.type = 'search'; search.placeholder = 'Search project, company, district…'; search.setAttribute('aria-label', 'Search projects');
    const dl = el('button', 'ds-btn ds-btn-ghost', 'Download CSV'); dl.type = 'button';
    const holder = el('div');
    const m = openModal((company ? `Projects of ${company} · ` : 'Projects · ') + scopeName(), '', holder, [search, dl]);
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const list = q ? all.filter(p => cols.some(([, g]) => String(g(p) ?? '').toLowerCase().includes(q))) : all;
      m.sub.textContent = `${num(list.length)} projects · TMT demand ${windowLbl}` + (list.length > 400 ? ' · showing first 400, search to narrow' : '');
      holder.replaceChildren(tbl(cols.map(([h]) => [h, h === 'TMT (MT)' ? 'num' : '']), list.slice(0, 400).map(p => { const tr = el('tr'); cols.forEach(([h, g]) => { const v = g(p); const td = el('td', (h === 'TMT (MT)' ? 'num' : '') + (h === 'Project' ? ' main' : ''), v === '' || v == null ? '—' : h === 'TMT (MT)' ? num(v) : String(v)); td.title = td.textContent; tr.appendChild(td); }); return tr; }), 'full'));
      dl.onclick = () => csvDownload(`projects_${company || scopeName()}`, cols.map(c => c[0]), list.map(p => cols.map(([, g]) => g(p))));
    };
    search.oninput = draw; draw(); search.focus();
  }
  function prosTab(body) {
    const list = projectsInScope();
    const co = new Map();
    list.filter(p => p.inBE === false).forEach(p => [['Promoter', p.promoter], ['Contractor', p.contractor]].forEach(([role, n]) => { if (!n) return; const e = co.get(n) || { n, vol: 0, c: 0, roles: new Set(), own: role === 'Promoter' ? p.own : '' }; e.vol += p.vol; e.c++; e.roles.add(role); co.set(n, e); }));
    const rowsA = [...co.values()].sort((a, b) => b.vol - a.vol);
    body.appendChild(el('div', 'sec', `Companies on upcoming projects not yet in BE · ${num(rowsA.length)}`));
    if (!rowsA.length) { body.appendChild(el('div', 'note', 'None for this selection.')); return; }
    body.appendChild(tbl([['Company', ''], ['TMT', 'num'], ['Projects', 'num']], rowsA.slice(0, 15).map(e => { const tr = el('tr', 'click'); const td = el('td'); td.append(el('div', 'p-name', e.n), el('div', 'p-sub', [[...e.roles].join(' & '), e.own].filter(Boolean).join(' · '))); tr.append(td, el('td', 'num', tons(e.vol)), el('td', 'num', num(e.c))); tr.onclick = () => openProjects(e.n); return tr; }), 'list'));
    body.appendChild(el('div', 'foot', 'Click a company to see its projects.'));
  }

  // ---------- Upload ----------
  function openUpload() {
    const holder = el('div', 'upload');
    holder.appendChild(el('p', null, 'Choose the filled data template (.xlsx). The website checks it first; if something is wrong, the current data stays live.'));
    const input = el('input'); input.type = 'file'; input.accept = '.xlsx'; input.setAttribute('aria-label', 'Datasheet file');
    const go = el('button', 'ds-btn ds-btn-primary', 'Upload'); go.type = 'button'; go.disabled = true;
    const status = el('div', 'up-status'); status.setAttribute('role', 'status');
    input.onchange = () => { go.disabled = !input.files?.length; status.textContent = ''; status.className = 'up-status'; };
    holder.append(input, go, status);
    openModal('Upload datasheet', 'Replaces the data for everyone using the website', holder);
    go.onclick = async () => {
      const file = input.files?.[0]; if (!file) return;
      if (!/\.xlsx$/i.test(file.name)) { status.textContent = 'Please choose an .xlsx file.'; status.className = 'up-status err'; return; }
      go.disabled = true; input.disabled = true; status.className = 'up-status'; status.textContent = 'Uploading…';
      try {
        const safe = file.name.replace(/[^\w .()-]+/g, '_');
        const blob = await upload(`datasheets/${safe}`, file, { access: 'private', handleUploadUrl: '/api/upload', multipart: file.size > 8 * 1024 * 1024 });
        status.textContent = 'Checking the datasheet…';
        const r = await fetch('/api/upload/commit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pathname: blob.pathname, name: file.name }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Upload failed.');
        status.className = 'up-status ok';
        status.textContent = `Done. ${num(j.summary.tmt)} MT of sales, ${num(j.summary.customers)} customers, ${num(j.summary.projects)} projects. Reloading…` + (j.summary.warnings?.length ? ' Notes: ' + j.summary.warnings.join(' ') : '');
        setTimeout(() => window.location.reload(), 1800);
      } catch (e) {
        const msg = String(e.message || e);
        status.className = 'up-status err';
        status.textContent = /not set up|503|BLOB|token/i.test(msg) ? 'Upload is not switched on yet: connect a Vercel Blob store to the project (see README).' : msg;
        go.disabled = false; input.disabled = false;
      }
    };
  }

  // ---------- Ask Claude ----------
  let ctl = null;
  function contextText() {
    const s = scopeStats(); const L = [];
    L.push(`View: ${scopeName()}. Years: ${fyText()}. Units MT (tonnes).`);
    L.push(`Totals: market potential ${Math.round(s.pot || 0)}, opportunity ${s.opp == null ? 'n/a' : Math.round(s.opp)}, Project Today TMT demand ${Math.round(s.pv)} (${windowLbl}), JSW One ${Math.round(s.jsw)}, share vs potential ${s.msMP == null ? 'n/a' : s.msMP.toFixed(3)}%, share vs Project Today ${s.msPT == null ? 'n/a' : s.msPT.toFixed(2)}%, active customers ${s.cust}, new ${s.newC}, projects ${s.pc}, contractors ${s.contr}, untapped project companies ${s.untapped}, % demand with BE ${s.covPct == null ? 'n/a' : s.covPct.toFixed(0)}%.`);
    L.push('Rows (name, potential, JSW One MT, customers, project demand MT, % with BE):');
    const dm = distMode(); const scopeSet = new Set(unitsInScope()); const keys = keysInScope();
    const items = dm ? dists.filter(f => (keys ? keys.has(f.properties.key) : scopeSet.has(f.properties.unit))).map(f => [f.properties.name, featStats(f)]) : unitsInScope().map(u => [u.name, stats([u], null)]);
    items.forEach(([n, x]) => L.push([n, Math.round(x.pot || 0), Math.round(x.jsw), x.cust, Math.round(x.pv), x.covPct == null ? '' : x.covPct.toFixed(0)].join(',')));
    const cs = companies().slice(0, 20); if (cs.length) L.push('Top customers (company, MT, associate): ' + cs.map(x => `${x.name} (${Math.round(x.vol)}, ${x.assocList[0] || ''})`).join('; '));
    const ps = projectsInScope().slice(0, 20); if (ps.length) L.push('Biggest projects (name, district, promoter, contractor, TMT, in BE): ' + ps.map(p => `${p.name} (${p.district}, ${p.promoter}, ${p.contractor || '-'}, ${p.vol}, ${p.inBE ? 'yes' : 'no'})`).join('; '));
    return L.join('\n').slice(0, 19000);
  }
  function askBox() {
    const box = el('div', 'ask'); box.appendChild(el('div', 'sec', 'Ask Claude about ' + scopeName()));
    if (!askEnabled) { box.appendChild(el('div', 'note', 'Ask Claude will appear here once an Anthropic API key is added in Vercel settings.')); return box; }
    const ta = el('textarea'); ta.placeholder = 'Ask anything about this view'; ta.setAttribute('aria-label', 'Your question for Claude');
    const row = el('div', 'ask-row'); const ask = el('button', 'ds-btn ds-btn-primary', 'Ask Claude'); const stop = el('button', 'ds-btn ds-btn-ghost', 'Stop'); stop.disabled = true;
    const err = el('div', 'err'); const out = el('div', 'answer'); row.append(ask, stop); box.append(ta, row, err, out);
    ask.onclick = async () => {
      err.textContent = ''; const q = ta.value.trim(); if (!q) { err.textContent = 'Type a question first'; return; }
      ctl?.abort(); ctl = new AbortController(); ask.disabled = true; stop.disabled = false; out.style.display = 'block'; out.textContent = 'Thinking…';
      try {
        const r = await fetch('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q, context: contextText() }), signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { out.style.display = 'none'; err.textContent = j.error || 'Claude couldn’t answer right now.'; } else out.textContent = j.answer || 'No answer received.';
      } catch (e) { if (e.name !== 'AbortError') { out.style.display = 'none'; err.textContent = 'Claude couldn’t answer right now.'; } }
      finally { ask.disabled = false; stop.disabled = true; }
    };
    stop.onclick = () => ctl?.abort();
    return box;
  }

  const mq = window.matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener('change', render);
  buildFilters();
  render();
  return () => { mq.removeEventListener('change', render); document.removeEventListener('click', onDocClick); closeModal(); svg.selectAll('*').remove(); filtersEl.replaceChildren(); actions.replaceChildren(); ctl?.abort(); };
}
