// India TMT Potential – map + dashboard. Plain DOM + d3.
// Reads the JSON made by lib/parseTemplate.js. Every filter is multi-select.
// Map: states → click/select a state → its districts (clusters outlined) → click a district.
// Colours: darker = better. Missing data shows as "—".
export function mountMap({ d3, topojson, topo, data, askEnabled, upload }) {
  const { units: rawUnits = [], districts: distRows = [], potential = [], opportunity = [], sales, customers = [], projects = [], sellers = [], plants = [], fys = [], ytd } = data;
  const source = data.source || {};
  const warnings = [...(data.warnings || [])];
  const windowLbl = data.window || 'upcoming';
  const M = sales?.months?.length || 0;

  // ================= geography =================
  const norm = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z]/g, '');
  const STATE_ALIAS = { nctofdelhi: 'delhi', orissa: 'odisha', pondicherry: 'puducherry', uttaranchal: 'uttarakhand', andamanandnicobar: 'andamanandnicobarislands' };
  // Old / variant district spellings → names used by the map (the map uses current names).
  const DIST_ALIAS = { bangalore: 'bengaluruurban', bangaloreurban: 'bengaluruurban', bangalorerural: 'bengalururural', gurgaon: 'gurugram', allahabad: 'prayagraj', mysore: 'mysuru', belgaum: 'belagavi',
    gulbarga: 'kalaburagi', bijapur: 'vijayapura', bellary: 'ballari', tumkur: 'tumakuru', shimoga: 'shivamogga', chikmagalur: 'chikkamagaluru', mangalore: 'dakshinakannada', mangaluru: 'dakshinakannada',
    faizabad: 'ayodhya', mewat: 'nuh', kachchh: 'kutch', kachh: 'kutch', ahmadabad: 'ahmedabad', visakhapatanam: 'visakhapatnam', vizag: 'visakhapatnam', spsrnellore: 'spsnellore', nellore: 'spsnellore',
    ysr: 'ysrkadapa', kadapa: 'ysrkadapa', cuddapah: 'ysrkadapa', medchal: 'medchalmalkajgiri', mumbaisuburban: 'mumbai', mumbaicity: 'mumbai', anantapuramu: 'anantapur', ananthapuramu: 'anantapur',
    panchmahals: 'panchmahal', dangs: 'dang', thedangs: 'dang', noida: 'gautambuddhanagar', gbnagar: 'gautambuddhanagar', sasnagar: 'sahibzadaajitsinghnagar', mohali: 'sahibzadaajitsinghnagar' };
  const PLACEHOLDER = /^(nodata|na|none|unknown|other|others|blank)$/;
  const words = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean).sort().join('');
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
  const unitCentroid = new Map(units.filter(u => u.feature).map(u => [u.code, d3.geoCentroid(u.feature)]));

  const tabRow = new Map(distRows.map(r => [r.code + '|' + norm(r.district), r]));
  const lev = (a, b) => { const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n); let p = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; };
  const resolveCache = new Map();
  // Sheet district name (+ AOP state) → map district key, using the Districts tab first.
  function resolveDist(code, name) {
    const ck = code + '|' + name; if (resolveCache.has(ck)) return resolveCache.get(ck);
    let out = null;
    const cands = distsOfUnit.get(code) || [];
    const row = tabRow.get(code + '|' + norm(name));
    for (const raw of [row?.map, name].filter(Boolean)) {
      const t0 = norm(raw); if (!t0 || PLACEHOLDER.test(t0)) continue;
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

  // Sales district index → map key
  const salesDistKey = (sales?.dims.dist || []).map(s => { const i = s.indexOf('|'); return s.slice(i + 1) ? resolveDist(s.slice(0, i), s.slice(i + 1)) : null; });
  const unmappedSales = [...new Set((sales?.dims.dist || []).filter((s, i) => s.split('|')[1] && !PLACEHOLDER.test(norm(s.split('|')[1])) && !salesDistKey[i]).map(s => s.split('|').reverse().join(' (') + ')'))];
  if (unmappedSales.length) warnings.push(`${unmappedSales.length} sales district name(s) not matched to the map – fill "Map District" in the Districts tab: ${unmappedSales.slice(0, 6).join(', ')}${unmappedSales.length > 6 ? '…' : ''}.`);
  if (!clusters.length) warnings.push('Clusters are not filled yet (Districts tab).');
  projects.forEach(p => { p.key = p.district ? resolveDist(p.code, p.district) : null; p.cl = p.cluster || (p.key ? clusterOf.get(p.key) : '') || ''; });
  sellers.forEach(p => { p.key = p.district ? resolveDist(p.code, p.district) : null; });
  plants.forEach(p => { p.key = p.district ? resolveDist(p.code, p.district) : null; });
  customers.forEach(c => { c.key = c.dist && c.code ? resolveDist(c.code, c.dist) : null; });
  const potRows = potential.map(r => ({ ...r, key: r.district ? resolveDist(r.code, r.district) : null }));
  const oppRows = opportunity.map(r => ({ ...r, key: r.district ? resolveDist(r.code, r.district) : null }));

  // ================= filter state =================
  const latestFy = fys[fys.length - 1];
  const S = { regions: new Set(), states: new Set(), assoc: new Set(), fys: new Set(latestFy ? [latestFy] : []), tmt: new Set(), brand: new Set(), seg: new Set(), credit: new Set(), supply: new Set(), clusters: new Set(), metric: 'potential', district: null, tab: 'perf', layers: { projects: true, sellers: true, plants: true } };
  const fySel = () => (S.fys.size ? S.fys : new Set(fys));
  const monthsIn = fy => (ytd && ytd.fy === fy ? ytd.months : 12);
  const fyText = () => { const f = [...fySel()].sort(); return f.length === fys.length && f.length > 1 ? 'All years' : f.map(x => (ytd && ytd.fy === x ? `${x} YTD` : x)).join(' + '); };
  const unitsInScope = () => units.filter(u => (!S.regions.size || S.regions.has(u.region)) && (!S.states.size || S.states.has(u.code)));
  const distMode = () => S.states.size > 0 || S.clusters.size > 0 || !!S.district;
  const keysInScope = () => { if (S.district) return new Set([S.district]); if (S.clusters.size) { const us = new Set(unitsInScope()); return new Set(dists.filter(f => us.has(f.properties.unit) && S.clusters.has(clusterOf.get(f.properties.key))).map(f => f.properties.key)); } return null; };
  const fyOfIso = iso => { if (!iso) return null; const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1, s = m >= 3 ? y : y - 1; return `FY ${String(s).slice(-2)}-${String(s + 1).slice(-2)}`; };

  // ================= aggregation =================
  let U, D;   // per unit code / per district key
  const blank = () => ({ jsw: 0, cust: new Set(), months: new Array(M).fill(0), pv: 0, pc: 0, pcov: 0, contr: new Set(), untapped: new Set(), sellers: 0, plants: 0, buckets: {} });
  const segNames = () => new Set([...S.seg].map(i => sales.dims.seg[i]));
  const assocNames = () => new Set([...S.assoc].map(i => sales.dims.assoc[i]));
  const projHasSeg = projects.some(p => p.segment);
  function precompute() {
    U = new Map(units.map(u => [u.code, blank()])); D = new Map();
    const dk = k => { let x = D.get(k); if (!x) { x = blank(); D.set(k, x); } return x; };
    const fset = fySel();
    if (sales) for (const [ci, ai, ui, di, mi, ti, bi, si, cri, spi, q] of sales.facts) {
      if ((S.assoc.size && !S.assoc.has(ai)) || (S.tmt.size && !S.tmt.has(ti)) || (S.brand.size && !S.brand.has(bi)) || (S.seg.size && !S.seg.has(si)) || (S.credit.size && !S.credit.has(cri)) || (S.supply.size && !S.supply.has(spi))) continue;
      const u = U.get(units[ui].code), k = salesDistKey[di], d = k ? dk(k) : null;
      u.months[mi] += q; if (d) d.months[mi] += q;
      if (!fset.has(sales.fyOf[mi])) continue;
      u.jsw += q; u.cust.add(ci); if (d) { d.jsw += q; d.cust.add(ci); }
    }
    const segs = segNames();
    for (const p of projects) {
      if (projHasSeg && S.seg.size && !segs.has(p.segment)) continue;
      const tgt = [U.get(p.code), p.key ? dk(p.key) : null].filter(Boolean);
      for (const t of tgt) {
        t.pv += p.vol; t.pc++; if (p.inBE) t.pcov += p.vol;
        if (p.contractor) t.contr.add(p.contractor);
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
  // Potential / opportunity for a set of units, optionally limited to district keys.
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
  function oppFor(list, keys) {
    const fset = fySel(), codes = new Set(list.map(u => u.code)); let total = 0, any = false;
    const cls = keys ? new Set([...keys].map(k => clusterOf.get(k)).filter(Boolean)) : null;
    for (const r of oppRows) {
      if (!fset.has(r.fy) || !codes.has(r.code)) continue;
      if (keys && !((r.key && keys.has(r.key)) || (!r.key && cls.has(r.cluster)))) continue;
      total += r.mt; any = true;
    }
    return any ? total : null;
  }
  function stats(list, keys) {
    const parts = keys ? [...keys].map(k => D.get(k)).filter(Boolean) : list.map(u => U.get(u.code));
    const cust = new Set(), contr = new Set(), untapped = new Set(), buckets = {};
    let jsw = 0, pv = 0, pc = 0, pcov = 0, sl = 0, pl = 0;
    for (const p of parts) { jsw += p.jsw; pv += p.pv; pc += p.pc; pcov += p.pcov; sl += p.sellers; pl += p.plants; p.cust.forEach(c => cust.add(c)); p.contr.forEach(c => contr.add(c)); p.untapped.forEach(c => untapped.add(c)); for (const [b, n] of Object.entries(p.buckets)) buckets[b] = (buckets[b] || 0) + n; }
    const potO = potFor(list, keys), pot = potO ? potO.full : null, opp = oppFor(list, keys);
    const fset = fySel();
    const newC = [...cust].filter(ci => fset.has(fyOfIso(customers[ci]?.first))).length;
    return { pot, opp, jsw, pv, pc, msMP: potO && potO.pr ? jsw / potO.pr * 100 : null, msPT: pv ? jsw / pv * 100 : null, cust: cust.size, custSet: cust, newC, contr: contr.size, untapped: untapped.size, covPct: pv ? pcov / pv * 100 : null, sellers: sl, plants: pl, buckets };
  }
  const scopeStats = () => stats(unitsInScope(), keysInScope());
  const featStats = f => (f.properties.unit && !f.properties.st ? stats([f.properties.unit], null) : stats([f.properties.unit], new Set([f.properties.key])));

  // ================= formatting =================
  const nf = new Intl.NumberFormat('en-IN');
  const num = v => (v == null ? '—' : nf.format(Math.round(v)));
  const tons = t => (t == null ? '—' : t >= 1e6 ? (t / 1e6).toFixed(2) + ' Mn MT' : nf.format(Math.round(t)) + ' MT');
  const pct = (v, d = 2) => (v == null ? '—' : (v > 0 && v < 0.01 ? '<0.01' : v.toFixed(d)) + '%');
  const METRICS = {
    potential: { label: 'Market potential', get: s => s.pot, fmt: tons },
    opportunity: { label: 'Opportunity', get: s => s.opp, fmt: tons },
    pv: { label: 'Project Today volume', get: s => s.pv || null, fmt: tons },
    jsw: { label: 'JSW One volume', get: s => s.jsw || null, fmt: tons },
    msMP: { label: 'Market share vs market potential', get: s => s.msMP, fmt: v => pct(v) },
    msPT: { label: 'Market share vs Project Today', get: s => s.msPT, fmt: v => pct(v) },
    cust: { label: 'Active customers (GST)', get: s => s.cust || null, fmt: num },
    newC: { label: 'New customers acquired', get: s => s.newC || null, fmt: num },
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
    const disabled = !options.length;
    const text = () => { btn.textContent = disabled ? emptyText : !set.size ? 'All' : set.size === 1 ? options.find(o => o.v === [...set][0])?.t || '1 selected' : `${set.size} selected`; btn.classList.toggle('on', set.size > 0); };
    btn.disabled = disabled; text();
    const api = { close: () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); }, refresh: () => { text(); draw(); } };
    function draw() {
      pop.replaceChildren();
      const tools = el('div', 'ms-tools');
      let search = null;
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
  bannerEl.textContent = [`Data: ${srcTxt} · ${source.name}${when ? ' · ' + when : ''}.`, source.warning, ...warnings].filter(Boolean).join('  ');
  bannerEl.className = 'banner ' + (source.warning || warnings.length ? 'warn' : 'info');
  document.getElementById('notes').replaceChildren(...[
    'Market potential and opportunity in MT from the datasheet; JSW One volume = TMT invoices (MT).' + (ytd ? ` ${ytd.fy} is year-to-date (${ytd.months} months to ${ytd.through}); its market potential is pro-rated to ${ytd.months}/12.` : ''),
    `Market share vs market potential = JSW One volume ÷ market potential. Market share vs Project Today = JSW One volume ÷ Project Today TMT demand (${windowLbl}).`,
    'Active customers = GSTs with a TMT invoice in the selected years. Customers are shown once per company (PAN) with their GSTs added together. New = first invoice in the selected years.',
    'Untapped project companies = promoters and contractors on upcoming projects that are not BE accounts. % with BE accounts = share of Project Today demand on projects where the promoter or contractor is a BE account.',
    'Darker colour = better. "—" = not in the datasheet yet.'
  ].map(t => el('p', null, t)));

  // ================= filters =================
  const filtersEl = document.getElementById('filters');
  const msApis = [];
  const opt = (arr, labelFn = x => x) => arr.map((x, i) => ({ v: i, t: labelFn(x) })).filter(o => o.t).sort((a, b) => a.t.localeCompare(b.t));
  const changed = () => { S.district = null; render(); };
  function buildFilters() {
    filtersEl.replaceChildren(); msApis.length = 0;
    const r1 = el('div', 'frow'), r2 = el('div', 'frow');
    // Region chips (multi)
    const reg = el('div', 'ctl'); reg.appendChild(el('span', 'ctl-label', 'Region'));
    const chips = el('div', 'chips');
    const all = el('button', 'ds-chip', 'All India'); all.type = 'button'; all.onclick = () => { S.regions.clear(); S.states.clear(); changed(); };
    chips.appendChild(all);
    [...new Set(units.map(u => u.region))].forEach(rg => { const b = el('button', 'ds-chip', rg); b.type = 'button'; b.dataset.r = rg; b.onclick = () => { S.regions.has(rg) ? S.regions.delete(rg) : S.regions.add(rg); [...S.states].forEach(c => { if (S.regions.size && !S.regions.has(byCode.get(c).region)) S.states.delete(c); }); changed(); }; chips.appendChild(b); });
    reg.appendChild(chips); r1.appendChild(reg);
    const stOpts = units.filter(u => !S.regions.size || S.regions.has(u.region)).map(u => ({ v: u.code, t: u.name })).sort((a, b) => a.t.localeCompare(b.t));
    const add = (row, m) => { row.appendChild(m.node); msApis.push(m.api); };
    add(r1, multiSelect('State', stOpts, S.states, changed));
    add(r1, multiSelect('Associate', sales ? opt(sales.dims.assoc) : [], S.assoc, changed));
    add(r1, multiSelect('Financial year', fys.map(f => ({ v: f, t: ytd && ytd.fy === f ? `${f} (YTD to ${ytd.through})` : f })), S.fys, changed));
    const mc = el('div', 'ctl'); mc.appendChild(el('span', 'ctl-label', 'Colour map by'));
    const sel = el('select'); sel.setAttribute('aria-label', 'Colour map by');
    Object.entries(METRICS).forEach(([k, m]) => { const o = el('option', null, m.label); o.value = k; sel.appendChild(o); });
    sel.value = S.metric; sel.onchange = () => { S.metric = sel.value; render(); }; mc.appendChild(sel); r1.appendChild(mc);
    add(r1, multiSelect('TMT type', sales ? opt(sales.dims.tmt) : [], S.tmt, changed));
    add(r2, multiSelect('Brand', sales ? opt(sales.dims.brand) : [], S.brand, changed));
    add(r2, multiSelect('Segment', sales ? opt(sales.dims.seg) : [], S.seg, changed));
    add(r2, multiSelect('Credit type', sales ? opt(sales.dims.credit) : [], S.credit, changed));
    add(r2, multiSelect('Cluster', clusters.map(c => ({ v: c, t: c })), S.clusters, changed));
    add(r2, multiSelect('Supply type', sales ? opt(sales.dims.supply) : [], S.supply, changed));
    const reset = el('button', 'ds-btn ds-btn-ghost reset', 'Reset filters'); reset.type = 'button';
    reset.onclick = () => { ['regions', 'states', 'assoc', 'tmt', 'brand', 'seg', 'credit', 'supply', 'clusters'].forEach(k => S[k].clear()); S.fys = new Set(latestFy ? [latestFy] : []); S.district = null; buildFilters(); render(); };
    r2.appendChild(reset);
    filtersEl.append(r1, r2);
    syncChips();
  }
  function syncChips() { filtersEl.querySelectorAll('.chips .ds-chip').forEach(b => b.classList.toggle('active', b.dataset.r ? S.regions.has(b.dataset.r) : !S.regions.size)); }

  // ================= map =================
  const W = 800, H = 860;
  const svg = d3.select('#map').attr('viewBox', `0 0 ${W} ${H}`);
  const gBase = svg.append('g'), gLines = svg.append('g'), gPins = svg.append('g');
  const tip = document.getElementById('tip'), card = document.getElementById('mapcard');
  let projFn = null;

  function render() {
    syncChips(); msApis.forEach(a => a.refresh());
    precompute();
    const scopeU = unitsInScope(), scopeSet = new Set(scopeU);
    const dm = distMode(), keys = keysInScope();
    let feats, fit;
    if (!dm) {
      feats = [...others, ...units.filter(u => u.feature).map(u => u.feature)];
      fit = scopeU.filter(u => u.feature).map(u => u.feature);
    } else {
      const shownDists = dists.filter(f => scopeSet.has(f.properties.unit) && (!S.clusters.size || S.clusters.has(clusterOf.get(f.properties.key))));
      const bg = units.filter(u => u.feature && !scopeSet.has(u)).map(u => u.feature);
      feats = [...others, ...bg, ...shownDists];
      fit = S.district ? [distByKey.get(S.district)] : shownDists.length ? shownDists : scopeU.filter(u => u.feature).map(u => u.feature);
    }
    if (!fit.length) fit = units.filter(u => u.feature).map(u => u.feature);
    projFn = d3.geoMercator().fitExtent([[14, 14], [W - 14, H - 14]], { type: 'FeatureCollection', features: fit });
    const path = d3.geoPath(projFn);
    const m = METRICS[S.metric];
    const active = feats.filter(f => (dm ? f.properties.st : f.properties.unit && scopeSet.has(f.properties.unit)));
    let colour, legendInfo;
    if (m.categorical) {
      const pal = ['#1e3a8a', '#0f766e', '#b45309', '#7c3aed', '#be123c', '#0369a1', '#4d7c0f', '#a16207', '#9d174d', '#155e75', '#6d28d9', '#c2410c'];
      const cmap = new Map(clusters.map((c, i) => [c, pal[i % pal.length]]));
      colour = f => { const c = f.properties.st ? clusterOf.get(f.properties.key) : null; return c ? cmap.get(c) : cssVar('--map-zero'); };
      legendInfo = { cat: [...new Set(active.map(f => clusterOf.get(f.properties.key)).filter(Boolean))].map(c => [cmap.get(c), c]) };
    } else {
      const val = new Map(active.map(f => [f.properties.key, m.get(featStats(f))]));
      const nz = [...val.values()].filter(v => v != null && v !== 0 && Number.isFinite(v));
      const bins = Math.min(5, new Set(nz).size);
      const interp = d3.interpolateRgb(cssVar('--ramp-lo'), cssVar('--ramp-hi'));
      const scale = d3.scaleQuantile().domain(nz.length ? nz : [1]).range(bins >= 2 ? d3.quantize(interp, bins) : [cssVar('--ramp-hi')]);
      colour = f => { const v = val.get(f.properties.key); return v == null || v === 0 ? cssVar('--map-zero') : scale(v); };
      legendInfo = { scale, hasZero: [...val.values()].some(v => v == null || v === 0), hasValues: nz.length > 0, m };
    }
    gBase.selectAll('path').data(feats, f => f.properties.key).join('path')
      .attr('d', path)
      .attr('fill', f => (active.includes(f) ? colour(f) : cssVar('--map-dim')))
      .attr('class', f => [!f.properties.unit && !f.properties.st ? 'nodata' : '', !active.includes(f) ? 'dim' : '', f.properties.st ? 'dist' : '', S.district === f.properties.key ? 'sel' : ''].join(' ').trim())
      .on('mousemove', (e, f) => showTip(e, f, active.includes(f)))
      .on('mouseleave', hideTip)
      .on('click', (e, f) => clickFeature(f, active.includes(f)));
    gBase.selectAll('path.sel').raise();
    // cluster outlines + state borders in district mode
    gLines.selectAll('*').remove();
    if (dm) {
      const geomsIn = topo.objects.districts.geometries.filter(g => scopeSet.has(unitOfSt(g.properties.st_nm)));
      const cl = g => clusterOf.get(norm(g.properties.st_nm) + '|' + norm(g.properties.district)) || null;
      if (clusters.length) gLines.append('path').attr('class', 'cluster-line').attr('d', path(topojson.mesh(topo, { type: 'GeometryCollection', geometries: geomsIn }, (a, b) => a !== b && cl(a) !== cl(b))));
      gLines.append('path').attr('class', 'state-line').attr('d', path(topojson.mesh(topo, topo.objects.states, (a, b) => a !== b)));
    }
    drawPins(dm, scopeSet, keys);
    drawLegend(legendInfo, m);
    drawLayers(); drawCrumbs(); drawPanel();
  }

  function clickFeature(f, isActive) {
    hideTip();
    if (!f.properties.unit && !f.properties.st) return;
    if (!distMode()) { const u = f.properties.unit; if (!isActive) return; S.states = new Set([u.code]); S.district = null; return render(); }
    if (!f.properties.st) { const u = f.properties.unit; S.states = new Set([u.code]); if (S.regions.size && !S.regions.has(u.region)) S.regions.clear(); S.district = null; return render(); }
    if (!isActive) return;
    S.district = S.district === f.properties.key ? null : f.properties.key; render();
  }

  // ---- pins ----
  const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
  function where(p) {
    if (p.lat != null && p.lng != null && p.lat && p.lng) return [p.lng, p.lat];
    const c = (p.key && centroid.get(p.key)) || unitCentroid.get(p.code); if (!c) return null;
    const h = hash(p.id || p.name), r = p.key ? 0.12 : 0.6;
    return [c[0] + ((h & 255) / 255 - 0.5) * r, c[1] + (((h >> 8) & 255) / 255 - 0.5) * r];
  }
  const pinIn = (p, scopeSet, keys) => scopeSet.has(byCode.get(p.code)) && (!keys || (p.key && keys.has(p.key)));
  function drawPins(dm, scopeSet, keys) {
    gPins.selectAll('*').remove();
    const segs = segNames();
    if (S.layers.projects) {
      let list = projects.filter(p => pinIn(p, scopeSet, keys) && (!projHasSeg || !S.seg.size || segs.has(p.segment)));
      if (!dm) list = list.slice().sort((a, b) => b.vol - a.vol).slice(0, 300);
      const r = d3.scaleSqrt().domain([0, d3.max(list, p => p.vol) || 1]).range([2, dm ? 9 : 7]);
      gPins.append('g').selectAll('circle').data(list.filter(where)).join('circle')
        .attr('class', p => 'pin proj' + (p.inBE ? ' be' : '')).attr('r', p => r(p.vol))
        .attr('cx', p => projFn(where(p))[0]).attr('cy', p => projFn(where(p))[1])
        .on('mousemove', (e, p) => pinTip(e, p.name, [['Promoter', p.promoter], ['Contractor', p.contractor], ['District', p.district], ['Type', p.type || p.industry], ['Stage', p.stage], ['TMT demand', tons(p.vol)], ['In BE', p.inBE == null ? '—' : p.inBE ? 'Yes' : 'No']]))
        .on('mouseleave', hideTip);
    }
    if (S.layers.sellers) gPins.append('g').selectAll('path').data(sellers.filter(p => pinIn(p, scopeSet, keys) && where(p))).join('path')
      .attr('class', 'pin seller').attr('d', d3.symbol(d3.symbolTriangle, 70)).attr('transform', p => `translate(${projFn(where(p))})`)
      .on('mousemove', (e, p) => pinTip(e, p.name, [['Type', p.type], ['District', p.district], ['Address', p.address], ['Pincode', p.pin]])).on('mouseleave', hideTip);
    if (S.layers.plants) gPins.append('g').selectAll('path').data(plants.filter(p => pinIn(p, scopeSet, keys) && where(p))).join('path')
      .attr('class', 'pin plant').attr('d', d3.symbol(d3.symbolSquare, 110)).attr('transform', p => `translate(${projFn(where(p))})`)
      .on('mousemove', (e, p) => pinTip(e, p.name, [['Type', p.type], ['District', p.district], ['Capacity', p.capacity ? tons(p.capacity) + '/yr' : '—']])).on('mouseleave', hideTip);
  }
  function drawLayers() {
    const box = document.getElementById('layers'); box.replaceChildren(); box.appendChild(el('span', 'ctl-label', 'Show on map'));
    [['projects', 'Projects', projects.length, 'proj'], ['sellers', 'Sellers', sellers.length, 'seller'], ['plants', 'JSW plants', plants.length, 'plant']].forEach(([k, t, n, cls]) => {
      const l = el('label', 'layer' + (n ? '' : ' off')); const cb = el('input'); cb.type = 'checkbox'; cb.checked = S.layers[k] && n > 0; cb.disabled = !n;
      cb.onchange = () => { S.layers[k] = cb.checked; render(); };
      const dot = el('i', 'key ' + cls); l.append(cb, dot, el('span', null, n ? t : `${t} (no data yet)`)); box.appendChild(l);
    });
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
    tip.appendChild(el('h4', null, p.st ? p.name : p.unit.name));
    tip.appendChild(el('div', 'tz', (p.st ? `${p.unit?.name || p.st}${clusterOf.get(p.key) ? ' · cluster ' + clusterOf.get(p.key) : ''}` : `${p.unit.region} region`) + ` · ${fyText()}` + (!isActive ? ' · click to open' : '')));
    rows([['Market potential', tons(s.pot)], ['Opportunity', tons(s.opp)], ['Project Today volume', tons(s.pv || null)], ['JSW One volume', tons(s.jsw || null)],
      ['Share vs potential', pct(s.msMP)], ['Share vs Project Today', pct(s.msPT)], ['Active customers', num(s.cust)], ['New customers', num(s.newC)], ['Upcoming projects', num(s.pc)]]);
    placeTip(e);
  }
  function hideTip() { tip.style.opacity = 0; }

  function drawLegend(info, m) {
    const box = document.getElementById('legend'); box.replaceChildren();
    const lab = el('span', null, m.label + (m.categorical ? '' : ` · ${fyText()}`) + ':'); lab.style.fontWeight = '700'; box.appendChild(lab);
    const sw = (c, t) => { const s = el('span', 'sw'); const i = el('i'); i.style.background = c; s.append(i, el('span', null, t)); box.appendChild(s); };
    if (info.cat) { if (!info.cat.length) box.appendChild(el('span', null, distMode() ? 'No clusters filled yet' : 'Select a state to see its clusters')); info.cat.forEach(([c, t]) => sw(c, t)); return; }
    if (info.hasZero) sw(cssVar('--map-zero'), 'No data / none');
    if (info.hasValues) {
      const q = info.scale.quantiles(), r = info.scale.range();
      if (r.length === 1) sw(r[0], 'Has value');
      else r.forEach((c, i) => sw(c, i === 0 ? '< ' + m.fmt(q[0]) : i === r.length - 1 ? '≥ ' + m.fmt(q[i - 1]) : m.fmt(q[i - 1]) + ' – ' + m.fmt(q[i])));
    }
    if (!info.hasValues) box.appendChild(el('span', null, distMode() ? 'No district-level data for this measure – pick another in “Colour map by”.' : 'No data for this measure yet.'));
    box.appendChild(el('span', 'hint', 'Darker = better'));
  }

  function drawCrumbs() {
    const c = document.getElementById('crumbs'); c.replaceChildren();
    const add = (t, fn) => { if (c.children.length) c.appendChild(el('span', 'sep', '›')); if (fn) { const b = el('button', null, t); b.type = 'button'; b.onclick = fn; c.appendChild(b); } else c.appendChild(el('span', 'cur', t)); };
    const scopeU = unitsInScope();
    add('All India', S.regions.size || S.states.size || S.district || S.clusters.size ? () => { S.regions.clear(); S.states.clear(); S.clusters.clear(); S.district = null; render(); } : null);
    if (S.regions.size) add([...S.regions].join(' + '), S.states.size || S.district ? () => { S.states.clear(); S.district = null; render(); } : null);
    if (S.states.size) add(S.states.size === 1 ? byCode.get([...S.states][0]).name : `${S.states.size} states`, S.district ? () => { S.district = null; render(); } : null);
    if (S.clusters.size) add(S.clusters.size === 1 ? 'Cluster ' + [...S.clusters][0] : `${S.clusters.size} clusters`);
    if (S.district) add(distByKey.get(S.district).properties.name);
    c.appendChild(el('span', 'hint', S.district ? 'Click the district again to go back' : distMode() ? 'Click a district to zoom in' : scopeU.length ? 'Click a state to see its districts' : ''));
  }
  const scopeName = () => S.district ? distByKey.get(S.district).properties.name : S.states.size === 1 ? byCode.get([...S.states][0]).name : S.states.size ? `${S.states.size} states` : S.regions.size ? [...S.regions].join(' + ') + ' region' : 'All India';

  // ================= dashboard panel =================
  function drawPanel() {
    const P = document.getElementById('panel'); P.replaceChildren();
    const s = scopeStats();
    const filt = [S.assoc.size && `${S.assoc.size === 1 ? sales.dims.assoc[[...S.assoc][0]] : S.assoc.size + ' associates'}`, S.clusters.size && `${S.clusters.size} cluster(s)`,
      S.seg.size && `${S.seg.size} segment(s)`, S.credit.size && `${S.credit.size} credit type(s)`, S.tmt.size && 'TMT type', S.brand.size && 'brand', S.supply.size && 'supply type'].filter(Boolean);
    const head = el('div', 'p-head'); head.append(el('h2', null, scopeName()), el('div', 'sub', fyText() + (filt.length ? ' · filtered by ' + filt.join(', ') : '')));
    P.appendChild(head);
    const cols = el('div', 'cardcols');
    const colA = el('div', 'cardcol'), colB = el('div', 'cardcol');
    const card = (col, lab, val, sub, onClick, extra) => {
      const b = el(onClick ? 'button' : 'div', 'kpi' + (onClick ? ' clickable' : '') + (val === '—' ? ' empty' : ''));
      if (onClick) { b.type = 'button'; b.onclick = onClick; }
      b.append(el('div', 'k', lab), el('div', 'v', val)); if (sub) b.appendChild(el('div', 's', sub)); if (extra) b.appendChild(extra);
      if (onClick) b.appendChild(el('div', 'go', 'View list ›'));
      col.appendChild(b);
    };
    // D30 / D60 / D90
    const bk = el('div', 'buckets');
    const bkeys = ['D30', 'D60', 'D90'];
    bkeys.forEach(k => { const x = el('div', 'bucket'); x.append(el('span', null, k), el('b', null, s.buckets[k] != null ? num(s.buckets[k]) : '—')); bk.appendChild(x); });
    const anyB = bkeys.some(k => s.buckets[k] != null);
    card(colA, 'Customer activity', '', anyB ? 'Customers by bucket' : 'No data in sheet yet', null, bk);
    card(colA, 'Market potential', tons(s.pot), s.pot == null ? (keysInScope() ? 'Only at state level in the sheet' : 'No data for this view') : fyText() + ' (full year)');
    card(colA, 'Opportunity', tons(s.opp), s.opp == null ? 'No data in sheet yet' : fyText());
    card(colA, 'Project Today volume', tons(s.pv || null), `TMT demand ${windowLbl}`, projects.length ? () => openProjects() : null);
    card(colA, 'JSW One volume', tons(s.jsw || null), 'Construct sales (TMT)');
    card(colA, 'Market share vs potential', pct(s.msMP), ytd && fySel().has(ytd.fy) ? `JSW One ÷ potential (${ytd.fy} pro-rated ${ytd.months}/12)` : 'JSW One ÷ market potential');
    card(colA, 'Market share vs Project Today', pct(s.msPT), 'JSW One ÷ project demand');
    card(colB, 'Sellers (plants)', sellers.length || plants.length ? `${num(s.sellers)} (${num(s.plants)})` : '—', sellers.length || plants.length ? 'Sellers · JSW plants' : 'No data in sheet yet');
    card(colB, 'Active customers', num(s.cust || null), `${num(companies(s.custSet).length)} companies (PAN)`, sales ? () => openCustomers() : null);
    card(colB, 'New customers acquired', num(s.newC || null), 'First invoice in selected years', sales ? () => openCustomers(true) : null);
    card(colB, 'Upcoming projects', num(s.pc || null), windowLbl, projects.length ? () => openProjects() : null);
    card(colB, 'Contractors', num(s.contr || null), 'On upcoming projects');
    card(colB, 'Untapped project companies', num(s.untapped || null), 'Promoters/contractors not in BE', projects.length ? () => { S.tab = 'pros'; drawPanel(); document.querySelector('.tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } : null);
    card(colB, '% with BE accounts', pct(s.covPct, 0), 'Of Project Today demand');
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
    P.appendChild(askBox());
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
      const fset = fySel();
      body.appendChild(bars('JSW One TMT sold per month (MT)', sales.months.slice(0, last + 1).map((m, i) => ({ label: m, v: series[i], hi: fset.has(sales.fyOf[i]) })), 'Dark bars = selected years. Hover a bar for its value.'));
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
    const keys = keysInScope(); const codes = new Set(unitsInScope().map(u => u.code)); const fset = fySel();
    const agg = new Map();
    for (const [ci, ai, ui, di, mi, ti, bi, si, cri, spi, q] of sales.facts) {
      if (!fset.has(sales.fyOf[mi]) || !codes.has(units[ui].code)) continue;
      if (keys && !keys.has(salesDistKey[di])) continue;
      if ((S.assoc.size && !S.assoc.has(ai)) || (S.tmt.size && !S.tmt.has(ti)) || (S.brand.size && !S.brand.has(bi)) || (S.seg.size && !S.seg.has(si)) || (S.credit.size && !S.credit.has(cri)) || (S.supply.size && !S.supply.has(spi))) continue;
      const r = agg.get(ci) || { ci, vol: 0, last: -1, assoc: {}, seg: {}, st: new Set(), dist: new Set() };
      r.vol += q; r.last = Math.max(r.last, mi); r.assoc[sales.dims.assoc[ai]] = (r.assoc[sales.dims.assoc[ai]] || 0) + q; r.seg[sales.dims.seg[si]] = (r.seg[sales.dims.seg[si]] || 0) + q;
      r.st.add(units[ui].name); const dn = sales.dims.dist[di].split('|')[1]; if (dn) r.dist.add(dn);
      agg.set(ci, r);
    }
    let out = [...agg.values()];
    if (onlyNew) out = out.filter(r => fset.has(fyOfIso(customers[r.ci]?.first)));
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
      r.st.forEach(v => x.st.add(v)); r.dist.forEach(v => x.dist.add(v)); if (fySel().has(fyOfIso(c.first))) x.isNew = true;
      by.set(pan, x);
    }
    return [...by.values()].sort((a, b) => b.vol - a.vol).map(x => ({ ...x, name: topKey(x.name), assocList: Object.entries(x.assoc).sort((a, b) => b[1] - a[1]).map(e => e[0]), segTop: topKey(x.seg) }));
  }
  const CUST_COLS = [
    { h: 'Customer name', w: 200, get: x => x.name, main: true },
    { h: 'TMT (MT)', w: 90, get: x => Math.round(x.vol), num: true, fmt: num },
    { h: 'Last invoice', w: 90, get: x => (x.last >= 0 ? sales.months[x.last] : '') },
    { h: 'Associate', w: 150, get: x => x.assocList.join(', ') },
    { h: 'Segment', w: 160, get: x => x.segTop },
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
          const cells = [g.c.n, num(g.vol), sales.months[g.last], Object.keys(g.assoc).join(', '), topKey(g.seg), [...g.st].join(', '), [...g.dist].join(', '), g.c.g, x.pan];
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
  const custCsv = list => csvDownload(`customers_${scopeName()}`, ['Customer name', 'TMT (MT)', 'Last invoice', 'Associate', 'Segment', 'State', 'District', 'GST', 'PAN', 'New'],
    list.flatMap(x => x.gsts.map(g => [g.c.n, Math.round(g.vol), sales.months[g.last], Object.keys(g.assoc).join(', '), topKey(g.seg), [...g.st].join(', '), [...g.dist].join(', '), g.c.g, x.pan, fySel().has(fyOfIso(g.c.first)) ? 'Yes' : ''])));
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
    const keys = keysInScope(); const scopeSet = new Set(unitsInScope()); const segs = segNames();
    return projects.filter(p => pinIn(p, scopeSet, keys) && (!projHasSeg || !S.seg.size || segs.has(p.segment))).sort((a, b) => b.vol - a.vol);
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
    const cols = [['Project', p => p.name], ['Invoiced', p => (p.invoiced == null ? '' : p.invoiced ? 'Yes' : 'No')], ['In BE', p => (p.inBE == null ? '' : p.inBE ? 'Yes' : 'No')], ['State', p => byCode.get(p.code)?.name], ['District', p => p.district], ['Segment', p => p.segment],
      ['Promoter', p => p.promoter], ['Contractor', p => p.contractor], ['Industry', p => p.industry], ['Stage', p => p.stage], ['Ends', p => p.ends], ['TMT (MT)', p => p.vol]];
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
    body.appendChild(tbl([['Company', ''], ['Projects', 'num'], ['TMT', 'num']], rowsA.slice(0, 15).map(e => { const tr = el('tr', 'click'); const td = el('td'); td.append(el('div', 'p-name', e.n), el('div', 'p-sub', [[...e.roles].join(' & '), e.own].filter(Boolean).join(' · '))); tr.append(td, el('td', 'num', num(e.c)), el('td', 'num', tons(e.vol))); tr.onclick = () => openProjects(e.n); return tr; }), 'list'));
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
      go.disabled = true; input.disabled = true; status.className = 'up-status'; status.textContent = 'Checking upload is switched on…';
      try {
        // Ask the server (at request time) whether Blob is connected, and with which access type.
        const sr = await fetch('/api/upload', { cache: 'no-store' });
        if (sr.status === 401) { window.location.href = '/login'; return; }
        const st = await sr.json().catch(() => ({}));
        if (!sr.ok || !st.enabled || st.error) throw new Error(st.error || `Upload check failed (${sr.status}).`);
        status.textContent = 'Uploading…';
        const safe = file.name.replace(/[^\w .()-]+/g, '_');
        const blob = await upload(`datasheets/${safe}`, file, { access: st.access === 'public' ? 'public' : 'private', handleUploadUrl: '/api/upload', multipart: file.size > 8 * 1024 * 1024 });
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
        // Show the real reason. (Every @vercel/blob error starts with "Vercel Blob:", so guessing
        // from the text used to turn every failure into "not switched on".)
        status.textContent = /client token/i.test(msg) ? msg + ' The server refused the upload; see the Vercel function logs for /api/upload.' : msg;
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
