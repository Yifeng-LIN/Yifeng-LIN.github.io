// ===== RC Frame Studio — UI =====
const $ = id => document.getElementById(id);
const fmt = (v, d = 1) => (v == null || !isFinite(v)) ? "–" : (+v).toFixed(d);
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const el = (tag, txt, cls) => { const e = document.createElement(tag); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };

// ---------------------------------------------------------------- i18n
let LANG = "zh";
function t(key, p) {
  let s = (I18N[LANG] && I18N[LANG][key]) ?? I18N.en[key] ?? key;
  if (p) s = s.replace(/\{(\w+)\}/g, (_, k) => p[k] ?? "");
  return s;
}
function applyI18n() {
  document.documentElement.lang = LANG === "zh" ? "zh-CN" : LANG;
  document.querySelectorAll("[data-i18n]").forEach(e => e.textContent = t(e.dataset.i18n));
  document.querySelectorAll("[data-i18n-ph]").forEach(e => e.placeholder = t(e.dataset.i18nPh));
  document.querySelectorAll("[data-i18n-aria]").forEach(e => e.setAttribute("aria-label", t(e.dataset.i18nAria)));
  document.querySelectorAll("[data-i18n-title]").forEach(e => e.title = t(e.dataset.i18nTitle));
  const am = $("amax"), cur = am.value || "0.08";
  am.replaceChildren(...[["0.04", "6", "0.05g"], ["0.08", "7", "0.10g"], ["0.12", "7", "0.15g"], ["0.16", "8", "0.20g"], ["0.24", "8", "0.30g"], ["0.32", "9", "0.40g"]].map(([v, d, g]) => new Option(t("ld.deg", { d, g, a: v }), v)));
  am.value = cur;
  for (const k in statuses) paintStatus(k);
}
const statuses = {};
function setStatus(id, key, p, err) { statuses[id] = { key, p, err }; paintStatus(id); }
function paintStatus(id) { const s = statuses[id], e = $(id); if (!s || !e) return; e.textContent = s.key ? t(s.key, s.p) : (s.p && s.p.raw) || ""; e.classList.toggle("err", !!s.err); }
const chk = c => t("chk." + c.c, c);

// ---------------------------------------------------------------- state
const SAMPLE = {
  project: { zh: "示例：三层框架住宅", en: "Example: 3-storey frame house", fr: "Exemple : maison à ossature R+2" },
  code: "EC2", concrete: "C30/37", steel: "B500B",
  spans: { x: [4.5, 4.5, 4.0], y: [5.0, 4.0], h: [3.3, 3.0, 3.0] },
  sections: { column: { b: 0.4, h: 0.4 }, beam_x: { b: 0.3, h: 0.5 }, beam_y: { b: 0.3, h: 0.55 } },
  slab: { thickness: 0.18 }, omit: [], omit_panels: [],
  loads: { finishes_kPa: 1.5, roof_finishes_kPa: 2.5, live_kPa: 2.0, roof_live_kPa: 1.0, facade_line_kN_m: 8 },
  lateral: { type: "seismic", ag_g: 0.15, q: 3.9, alpha_max: 0.08, q_kPa: 0.8, Cf: 1.3 },
  assumptions: null
};
const state = { base: JSON.parse(JSON.stringify(SAMPLE)), result: null, cfgUsed: null, selected: null, line: null, isExample: true,
  step: "fe", sub: { fe: "forces", rebar: "member", export: "dwg" }, diag: "M", combo: "ULS_G", comboAuto: true, dscale: 0, dwgGroup: "plans", dwgCache: null };

const CONC = { EC2: ["C20/25", "C25/30", "C30/37", "C35/45", "C40/50", "C45/55", "C50/60"], GB50010: ["C25", "C30", "C35", "C40", "C45", "C50"] };
const STEEL = { EC2: ["B500A", "B500B", "B500C"], GB50010: ["HRB400", "HRB500"] };
function fillMatSelects(code, conc, steel) {
  const cs = $("conc"), ss = $("steel");
  cs.replaceChildren(...CONC[code].map(v => new Option(v, v))); ss.replaceChildren(...STEEL[code].map(v => new Option(v, v)));
  cs.value = CONC[code].includes(conc) ? conc : (code === "EC2" ? "C30/37" : "C30");
  ss.value = STEEL[code].includes(steel) ? steel : (code === "EC2" ? "B500B" : "HRB400");
  document.querySelectorAll("[data-ec]").forEach(e => e.hidden = code !== "EC2");
  document.querySelectorAll("[data-gb]").forEach(e => e.hidden = code === "EC2");
}
const list = s => TPL.parseList(s);
const bxh = (s, def) => { const m = String(s).match(/(\d+(?:\.\d+)?)\s*[x×*X]\s*(\d+(?:\.\d+)?)/); return m ? { b: +m[1] / 1000, h: +m[2] / 1000 } : def; };
const sbxh = o => `${Math.round(o.b * 1000)}×${Math.round(o.h * 1000)}`;
const projName = b => typeof b.project === "object" ? b.project[LANG] : b.project;

function writeForm(b) {
  const free = b.type === "free";
  document.querySelectorAll(".gridonly").forEach(e => e.hidden = free);
  $("freeInfo").hidden = !free;
  if (free) $("freeInfo").textContent = t("geo.freeInfo", { n: b.model.nodes.length, m: b.model.members.length, p: (b.model.panels || []).length, s: (b.model.supports || []).length });
  $("proj").value = projName(b) || "";
  if (!free) { $("spx").value = TPL.fmtList(b.spans.x); $("spy").value = TPL.fmtList(b.spans.y); $("sth").value = TPL.fmtList(b.spans.h); }
  $("omit").value = (b.omit || []).join(", ");
  $("colb").value = sbxh(b.sections.column); $("bxs").value = sbxh(b.sections.beam_x); $("bys").value = sbxh(b.sections.beam_y);
  $("slab").value = Math.round((b.slab.thickness || 0.15) * 1000);
  const code = b.code || $("code").value || "EC2"; $("code").value = code; fillMatSelects(code, b.concrete, b.steel);
  const L = b.loads; $("fin").value = L.finishes_kPa; $("live").value = L.live_kPa; $("rfin").value = L.roof_finishes_kPa; $("rlive").value = L.roof_live_kPa; $("fac").value = L.facade_line_kN_m;
  const la = b.lateral; document.querySelector(`input[name=lat][value=${la.type || "seismic"}]`).checked = true;
  $("ag").value = la.ag_g ?? 0.1; $("qf").value = la.q ?? 3.9; $("amax").value = String(la.alpha_max ?? 0.08); $("wq").value = la.q_kPa ?? 0.8; $("wcf").value = la.Cf ?? 1.3;
  syncLatUI(); renderAssumptions();
  $("exampleTag").hidden = !state.isExample;
}
function renderAssumptions() {
  const a = state.base.assumptions || [t("in.exampleNote")];
  $("assume").replaceChildren(...a.map(x => el("li", x)));
}
function syncLatUI() {
  const v = document.querySelector("input[name=lat]:checked").value;
  $("seisBox").hidden = v !== "seismic"; $("windBox").hidden = v !== "wind"; $("dirBox").hidden = v === "none";
}
function readFormFree() {
  const b = state.base, lat = document.querySelector("input[name=lat]:checked").value, dirs = [];
  if ($("dx").checked) dirs.push("x"); if ($("dy").checked) dirs.push("y");
  const cfg = {
    type: "free", project: $("proj").value.trim() || "RC structure", code: $("code").value, concrete: $("conc").value, steel: $("steel").value,
    nodes: b.model.nodes, members: b.model.members, panels: b.model.panels || [], supports: b.model.supports || [],
    slab: { thickness: (+$("slab").value || 150) / 1000 }, member_overrides: JSON.parse(JSON.stringify(b.member_overrides || {})),
    loads: { finishes_kPa: +$("fin").value, live_kPa: +$("live").value, roof_finishes_kPa: +$("rfin").value, roof_live_kPa: +$("rlive").value, facade_line_kN_m: +$("fac").value },
    lateral: { type: lat, directions: dirs, ag_g: +$("ag").value, q: +$("qf").value, S: 1.2, alpha_max: +$("amax").value, q_kPa: +$("wq").value, Cf: +$("wcf").value },
    options: { cracked: true, gravity: $("grav").checked }, assumptions: b.assumptions || []
  };
  return { cfg, opts: { gravity: $("grav").checked, lateral: lat === "none" || !dirs.length ? "none" : lat, dirs, autoSize: $("auto").checked ? 6 : 0 } };
}
function readForm() {
  if (state.base.type === "free") return readFormFree();
  const sx = list($("spx").value), sy = list($("spy").value), sh = list($("sth").value);
  if (!sx.length || !sy.length || !sh.length) throw { key: "err.spans" };
  if (sx.length > 30 || sy.length > 12 || sh.length > 20) throw { key: "err.big" };
  const cum = a => a.reduce((o, v) => (o.push(+(o[o.length - 1] + v).toFixed(4)), o), [0]);
  const code = $("code").value, lat = document.querySelector("input[name=lat]:checked").value;
  const dirs = []; if ($("dx").checked) dirs.push("x"); if ($("dy").checked) dirs.push("y");
  const cfg = {
    project: $("proj").value.trim() || "RC frame", code, concrete: $("conc").value, steel: $("steel").value,
    grid: { x: cum(sx), y: cum(sy), levels: cum(sh) },
    sections: { column: bxh($("colb").value, { b: .4, h: .4 }), beam_x: bxh($("bxs").value, { b: .3, h: .5 }), beam_y: bxh($("bys").value, { b: .3, h: .5 }) },
    omit: $("omit").value.split(/[,，;\s]+/).map(v => v.trim().toUpperCase()).filter(v => /^(C|BX|BY)\d+_\d+_\d+$/.test(v)),
    slab: { thickness: (+$("slab").value || 150) / 1000, omit_panels: state.base.omit_panels || [] },
    member_overrides: JSON.parse(JSON.stringify(state.base.member_overrides || {})),
    loads: { finishes_kPa: +$("fin").value, live_kPa: +$("live").value, roof_finishes_kPa: +$("rfin").value, roof_live_kPa: +$("rlive").value, facade_line_kN_m: +$("fac").value },
    lateral: { type: lat, directions: dirs, ag_g: +$("ag").value, q: +$("qf").value, S: 1.2, alpha_max: +$("amax").value, q_kPa: +$("wq").value, Cf: +$("wcf").value },
    options: { cracked: true, gravity: $("grav").checked },
    assumptions: state.base.assumptions || []
  };
  return { cfg, opts: { gravity: $("grav").checked, lateral: lat === "none" || !dirs.length ? "none" : lat, dirs, autoSize: $("auto").checked ? 6 : 0 } };
}

// ---------------------------------------------------------------- run
let runTimer = null;
function scheduleRun() { clearTimeout(runTimer); runTimer = setTimeout(runNow, 250); }
function runNow() {
  try {
    const { cfg, opts } = readForm();
    if (!opts.gravity && opts.lateral === "none") throw { key: "err.noLoad" };
    const t0 = performance.now(), work = JSON.parse(JSON.stringify(cfg)), out = RC.run(work, opts);
    const fails = Object.values(out.design).filter(d => !d.ok).length, grown = Object.keys(work.member_overrides || {}).length - Object.keys(cfg.member_overrides || {}).length;
    state.result = out; state.cfgUsed = work; state.opts = opts; state.dwgCache = null;
    // stage 5: reinforcement detailing (code rules -> bent bars -> checks -> schedule)
    const P0 = RC.designPayload(work, out.fr, out.res, out.design); P0.mat = out.res.meta.mat;
    state.detail = DET.detailAll(P0, opts.lateral === "seismic");
    state.pipe = buildPipeline(cfg, opts, out, state.detail, performance.now() - t0);
    if (!state.selected || !out.design[state.selected]) state.selected = pickDefault(out.design);
    if (!comboList().includes(state.combo) || state.comboAuto) { const l = comboList(); state.combo = l.includes("ULS_G") ? "ULS_G" : l[1] || "ENV"; state.comboAuto = true; }
    setStatus("runStatus", "run.ok", { n: Object.keys(out.design).length, ms: Math.round(performance.now() - t0), drop: out.fr.dropped.length ? t("run.drop", { n: out.fr.dropped.length }) : "", grow: grown ? t("run.grow", { n: grown }) : "", fail: fails ? t("run.fail", { n: fails }) : "" });
    renderAll();
    return true;
  } catch (e) { setStatus("runStatus", e.key || null, e.key ? e.p : { raw: (e && e.message) || String(e) }, true); return false; }
}
// deterministic pipeline: each stage has explicit inputs, outputs and pass/fail checks
function buildPipeline(cfg, opts, out, detail, ms) {
  const { fr, res, design } = out, ds = Object.values(design);
  const eqMax = Math.max(...res.equilibrium.map(e => e.ratio));
  const uFail = ds.filter(d => !d.ok).length;
  const inHash = RC.hash({ cfg, opts }), outHash = RC.hash({ d: RC.designPayload(cfg, fr, res, design), b: detail.summary });
  return { inHash, outHash, ms, stages: [
    { id: "input", ok: maxDim(fr) >= 10 - 1e-9, info: (fr.free ? t("pp.inputFree", { h: inHash, n: Object.keys(fr.nodes).length, m: ds.length }) : t("pp.input", { h: inHash, x: fr.xs.length - 1, y: fr.ys.length - 1, z: fr.zs.length - 1 })) + " · " + t("pp.size", { l: fmt(maxDim(fr), 1) }) },
    { id: "model", ok: true, info: t("pp.model", { n: Object.keys(fr.nodes).length, m: ds.length, d: fr.dropped.length }) },
    { id: "fe", ok: eqMax < 1e-6, info: t("pp.fe", { c: res.equilibrium.length, r: eqMax.toExponential(1) }), lines: res.equilibrium.map(e => `${e.case}: ΣF = (${e.applied.map(v => v.toFixed(1)).join(", ")}) kN · ΣR = (${e.reaction.map(v => v.toFixed(1)).join(", ")}) kN · ${t("pp.resid")} ${e.ratio.toExponential(1)}`) },
    { id: "design", ok: uFail === 0, info: t("pp.design", { n: ds.length, f: uFail }) },
    { id: "detail", ok: detail.summary.nFail === 0, info: t("pp.detail", { b: detail.summary.nBars, c: detail.summary.nChecks, f: detail.summary.nFail }) + " · " + t("pp.lines", { l: detail.summary.lines, c: detail.summary.couplers }) },
    { id: "clash", ok: detail.summary.clashes === 0, info: t("pp.clash", { n: detail.summary.clashBars, k: detail.summary.clashes }), lines: detail.clash.list.slice(0, 12).map(c => `${c.ma || "-"} ${t("role." + c.a)} × ${c.mb || "-"} ${t("role." + c.b)} · ${c.overlap} mm @ (${c.at.map(v => (v / 1000).toFixed(2)).join(", ")}) m`) },
    { id: "export", ok: true, info: t("pp.export", { h: outHash }) }
  ] };
}
const maxDim = fr => Math.max(fr.xs[fr.xs.length - 1] - fr.xs[0], fr.ys[fr.ys.length - 1] - fr.ys[0], fr.zs[fr.zs.length - 1] - fr.zs[0]);
function renderPipeline() {
  const P = state.pipe, box = $("pipeline"); if (!P) return;
  box.replaceChildren(...P.stages.map((s, k) => {
    const d = el("div", null, "pstage " + (s.ok ? "ok" : "bad"));
    const top = el("div", null, "ptop"); top.append(el("span", String(k + 1), "pn"), el("b", t("pp.s." + s.id)), el("span", s.ok ? "✓" : "✗", "pmark"));
    d.append(top, el("span", s.info, "pinfo")); return d;
  }));
  const lines = $("pipeLines"); lines.replaceChildren();
  for (const s of P.stages) { lines.append(el("div", `${t("pp.s." + s.id)} — ${s.info}`, "pline " + (s.ok ? "" : "bad"))); for (const L of s.lines || []) lines.append(el("div", L, "pline sub")); }
  lines.append(el("div", t("pp.determ", { a: P.inHash, b: P.outHash }), "pline"));
}
function pickDefault(design) {
  const cols = Object.values(design).filter(d => d.kind === "column" && d.level === 1).sort((a, b) => (b.utilisation || 0) - (a.utilisation || 0));
  return cols[0] ? cols[0].name : Object.keys(design)[0];
}
function comboList() { const m = state.result.res.meta; return ["ENV", ...Object.keys(m.combos), ...Object.keys(m.sls)]; }
function comboFactors(name) { const m = state.result.res.meta; return m.combos[name] || m.sls[name] || null; }
function combine(member, fac, key) {
  const cr = state.result.res.caseRes[member], n = cr.G[key].length, out = new Array(n).fill(0);
  for (const c in fac) { const a = cr[c][key]; for (let i = 0; i < n; i++) out[i] += fac[c] * a[i]; }
  return out;
}
// {hi, lo}: envelope over ULS combinations, or one combination (hi === lo)
function diagram(member, key) {
  if (state.combo !== "ENV") { const a = combine(member, comboFactors(state.combo), key); return { hi: a, lo: a, single: true }; }
  const m = state.result.res.meta; let hi = null, lo = null;
  for (const fac of Object.values(m.combos)) { const a = combine(member, fac, key); if (!hi) { hi = a.slice(); lo = a.slice(); } else a.forEach((v, i) => { hi[i] = Math.max(hi[i], v); lo[i] = Math.min(lo[i], v); }); }
  return { hi, lo, single: false };
}

// ---------------------------------------------------------------- KPIs
function renderKPIs() {
  const { res, design } = state.result, m = res.meta, ds = Object.values(design), fails = ds.filter(d => !d.ok).length;
  let drift = 0; for (const rows of Object.values(res.drift)) for (const r of rows) drift = Math.max(drift, r.ratio);
  let Mmax = 0; for (const d of ds) if (d.kind !== "column") Mmax = Math.max(Mmax, d.M_sag, d.M_hog_i, d.M_hog_j);
  const steel = ds.reduce((s, d) => s + (d.kind === "column" ? d.bars.As : d.bars.bottom.As + d.bars.top_cont.As) * d.length / 1e6 * 7850, 0);
  const items = [
    [m.lateral === "seismic" ? fmt(m.latInfo.V, 0) + " kN" : m.lateral === "wind" ? t("k.wind") : "—", m.lateral === "seismic" ? t("k.base", { cs: fmt(m.latInfo.Cs, 3) }) : m.lateral === "wind" ? t("k.windSub") : t("k.noLat")],
    [drift ? "1/" + Math.round(1 / drift) : "—", t("k.drift")],
    [fmt(Mmax, 0) + " kNm", t("k.mmax")],
    [String(fails), fails ? t("k.fail") : t("k.ok"), fails ? "bad" : "good"],
    [fmt(steel / 1000, 1) + " t", t("k.steel", { n: ds.length })]
  ];
  $("kpis").replaceChildren(...items.map(([v, l, c]) => { const d = el("div", null, "kpi" + (c ? " " + c : "")); d.append(el("b", v), el("span", l)); return d; }));
}

// ---------------------------------------------------------------- 3D
const V = { renderer: null, scene: null, camera: null, group: null, slabs: null, meshes: {}, labels: [], target: new THREE.Vector3(), r: 30, th: -0.9, ph: 1.05, showAll: false, showSlab: true, showDims: true, dirty: true };
const toThree = p => new THREE.Vector3(p[0], p[2], -p[1]);
function initViewer() {
  const cv = $("cv");
  V.renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  V.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  V.scene = new THREE.Scene(); V.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 3000);
  V.scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.85));
  const dl = new THREE.DirectionalLight(0xffffff, 0.55); dl.position.set(30, 50, 20); V.scene.add(dl);
  new ResizeObserver(() => { const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; V.renderer.setSize(w, h, false); V.camera.aspect = w / h; V.camera.updateProjectionMatrix(); V.dirty = true; }).observe(cv);
  const pts = new Map(); let g2 = null, moved = 0, pan = false;
  const panBy = (dx, dy) => { const s = V.r * 0.0016, right = new THREE.Vector3(), up = new THREE.Vector3(); V.camera.matrix.extractBasis(right, up, new THREE.Vector3()); V.target.addScaledVector(right, -dx * s).addScaledVector(up, dy * s); };
  const two = () => { const [a, b] = [...pts.values()]; return { mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; };
  cv.addEventListener("pointerdown", e => { try { cv.setPointerCapture(e.pointerId); } catch {} pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pan = e.shiftKey || e.button === 2; cv.style.cursor = "grabbing"; });
  cv.addEventListener("contextmenu", e => e.preventDefault());
  cv.addEventListener("pointermove", e => {
    if (!pts.has(e.pointerId)) return;
    const [px, py] = pts.get(e.pointerId), dx = e.clientX - px, dy = e.clientY - py; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
    if (pts.size === 2) {           // two fingers: move together = pan, spread/pinch = zoom
      const g = two();
      if (g2) { panBy(g.mx - g2.mx, g.my - g2.my); if (g.d > 10 && g2.d > 10) V.r = Math.min(Math.max(V.r * g2.d / g.d, 1), 600); }
      g2 = g;
    }
    else if (pan) panBy(dx, dy);
    else { V.th += dx * 0.008; V.ph = Math.min(Math.max(V.ph - dy * 0.008, 0.08), Math.PI - 0.08); }
    V.dirty = true;
  });
  cv.addEventListener("pointerdown", () => { if (pts.size === 2) { g2 = two(); moved = 99; } });
  const up = e => { pts.delete(e.pointerId); if (pts.size < 2) g2 = null; cv.style.cursor = "grab"; if (moved < 6 && e.type === "pointerup") pick(e); };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("wheel", e => {
    e.preventDefault();
    const trackpadPan = !e.ctrlKey && e.deltaMode === 0 && (Math.abs(e.deltaX) > 0.5 || Math.abs(e.deltaY) < 50);
    if (trackpadPan) panBy(-e.deltaX, -e.deltaY);                 // two-finger scroll on a trackpad
    else V.r = Math.min(Math.max(V.r * Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0012)), 1), 600); // wheel or pinch
    V.dirty = true;
  }, { passive: false });
  cv.addEventListener("dblclick", fitView);
  const loop = () => { if (V.dirty) { placeCamera(); V.renderer.render(V.scene, V.camera); placeLabels(); V.dirty = false; } requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  const rebuild = () => state.result && buildScene();
  new MutationObserver(rebuild).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", rebuild);
}
function placeCamera() { const t0 = V.target, r = V.r; V.camera.position.set(t0.x + r * Math.sin(V.ph) * Math.cos(V.th), t0.y + r * Math.cos(V.ph), t0.z + r * Math.sin(V.ph) * Math.sin(V.th)); V.camera.lookAt(t0); V.camera.updateMatrixWorld(); }
function modelSize() { const { fr } = state.result; return Math.hypot(fr.xs[fr.xs.length - 1] - fr.xs[0], fr.ys[fr.ys.length - 1] - fr.ys[0], fr.zs[fr.zs.length - 1] - fr.zs[0]); }
function fitView() {
  const { fr } = state.result, xs = fr.xs, ys = fr.ys, zs = fr.zs;
  V.target.copy(toThree([(xs[0] + xs[xs.length - 1]) / 2, (ys[0] + ys[ys.length - 1]) / 2, (zs[0] + zs[zs.length - 1]) / 2]));
  V.r = modelSize() * 1.45 + 3; V.th = -0.95; V.ph = 1.1; V.dirty = true;
}
function focusSel() { const d = state.result.design[state.selected]; if (!d) return; V.target.copy(toThree([(d.i[0] + d.j[0]) / 2, (d.i[1] + d.j[1]) / 2, (d.i[2] + d.j[2]) / 2])); V.r = Math.max(d.length * 1.6, 3); V.dirty = true; }
const C3 = n => new THREE.Color(css(n) || "#999");
function addLabel(pos, text, cls) {
  const c = cls || "", pri = c.includes("mx") || c.includes("mn") ? 0 : c.includes("sel") ? 1 : c.includes("axis") ? 2 : c.includes("dim") ? 3 : 4;
  const e = el("div", text, "lab " + c); $("labels").append(e); V.labels.push({ pos, e, pri, n: V.labels.length });
}
function placeLabels() {
  const cv = $("cv"), w = cv.clientWidth, h = cv.clientHeight, v = new THREE.Vector3(), taken = [];
  const order = V.labels.slice().sort((a, b) => a.pri - b.pri || a.n - b.n);
  for (const L of order) {
    v.copy(L.pos).project(V.camera);
    let vis = v.z < 1 && v.z > -1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
    if (vis) {
      const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
      if (!L.w) { L.e.style.display = ""; L.w = L.e.offsetWidth || 40; L.h = L.e.offsetHeight || 16; }
      const r = [x - L.w / 2 - 2, y - L.h / 2 - 1, x + L.w / 2 + 2, y + L.h / 2 + 1];
      if (L.pri > 0 && taken.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) vis = false;
      else { taken.push(r); L.e.style.left = x.toFixed(1) + "px"; L.e.style.top = y.toFixed(1) + "px"; }
    }
    L.e.style.display = vis ? "" : "none";
  }
}
function colAt(p) { const n = Object.values(state.result.design).find(c => c.kind === "column" && Math.abs(c.i[0] - p[0]) < 1e-6 && Math.abs(c.i[1] - p[1]) < 1e-6); return n ? [n.b, n.h] : [0, 0]; }
function memberFrame(d) {   // same convention as the FE core: x along, y = global X for vertical members else "up", z = x × y
  const ex = new THREE.Vector3(d.j[0] - d.i[0], d.j[1] - d.i[1], d.j[2] - d.i[2]).normalize();
  const ey = Math.abs(ex.z) > 0.999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-ex.z * ex.x, -ex.z * ex.y, 1 - ex.z * ex.z).normalize();
  return [ex, ey, new THREE.Vector3().crossVectors(ex, ey)];
}
const T3 = v => new THREE.Vector3(v.x, v.z, -v.y);   // user (x,y,z) vector -> three.js
function memberBox(d) {
  const mit = state.detail && state.detail.miter && state.detail.miter[d.name];
  if (state.result.fr.free && mit && (mit.i || mit.j)) {   // members of a bent line: ends cut on the bisector planes (mitre)
    const [ex, ey, ez] = memberFrame(d).map(v => [v.x, v.y, v.z]), col = d.kind === "column", hy = (col ? d.b : d.h) / 2, hz = (col ? d.h : d.b) / 2;
    const c0 = [0, 1, 2].map(a => (d.i[a] + d.j[a]) / 2), corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]], pos = [];
    for (const [end, P] of [["i", d.i], ["j", d.j]]) for (const [sy, sz] of corners) {
      const off = [0, 1, 2].map(a => ey[a] * sy * hy + ez[a] * sz * hz), nrm = mit[end];
      const t = nrm ? -(off[0] * nrm[0] + off[1] * nrm[1] + off[2] * nrm[2]) / (ex[0] * nrm[0] + ex[1] * nrm[1] + ex[2] * nrm[2] || 1) : 0;
      const X = [0, 1, 2].map(a => P[a] + off[a] + ex[a] * t - c0[a]); const v = toThree(X); pos.push(v.x, v.y, v.z);
    }
    const idx = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const o = toThree([0, 0, 0]), cc = toThree(c0); return [g, new THREE.Vector3(cc.x - o.x, cc.y - o.y, cc.z - o.z)];
  }
  if (state.result.fr.free) {   // oriented box centred on the member axis: x along, y (local) = depth, z (local) = width
    const [ex, ey, ez] = memberFrame(d), col = d.kind === "column";
    const g = new THREE.BoxGeometry(d.length, col ? d.b : d.h, col ? d.h : d.b);
    const m4 = new THREE.Matrix4().makeBasis(T3(ex), T3(ey), T3(ez)); g.applyMatrix4(m4);
    return [g, toThree([0, 1, 2].map(a => (d.i[a] + d.j[a]) / 2))];
  }
  if (d.kind === "column") return [new THREE.BoxGeometry(d.b, d.length, d.h), toThree([d.i[0], d.i[1], (d.i[2] + d.j[2]) / 2])];
  const ci = colAt(d.i), cj = colAt(d.j), ax = d.kind === "beam_x" ? 0 : 1;
  const a0 = d.i[ax] + ci[ax] / 2, a1 = d.j[ax] - cj[ax] / 2, Lc = Math.max(a1 - a0, 0.05), mid = d.i.slice();
  mid[ax] = (a0 + a1) / 2; mid[2] = d.i[2] - d.h / 2;
  return [ax === 0 ? new THREE.BoxGeometry(Lc, d.h, d.b) : new THREE.BoxGeometry(d.b, d.h, Lc), toThree(mid)];
}
function buildScene() {
  if (!state.result) return;
  const { fr, design } = state.result;
  if (V.group) V.scene.remove(V.group);
  V.group = new THREE.Group(); V.meshes = {}; V.labels = []; $("labels").replaceChildren();
  const fe = state.step === "fe", sel = state.selected;
  for (const d of Object.values(design)) {
    const [g, c] = memberBox(d), isSel = d.name === sel;
    const mat = fe ? new THREE.MeshStandardMaterial({ color: isSel ? C3("--sel") : C3("--conc"), transparent: true, opacity: isSel ? 0.35 : 0.13, depthWrite: false, side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({ color: isSel ? C3("--sel") : d.ok ? C3("--conc") : C3("--bad"), roughness: 0.9, transparent: true, opacity: (V.showAll || isSel) ? 0.28 : 0.92, side: THREE.DoubleSide });
    const m = new THREE.Mesh(g, mat); m.position.copy(c); m.userData.name = d.name; V.group.add(m); V.meshes[d.name] = m;
    if (!fe) { const ed = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: C3("--muted"), transparent: true, opacity: 0.35 })); ed.position.copy(c); V.group.add(ed); }
  }
  $("viewer").classList.toggle("fe", fe); if (!fe) renderContour(null);
  if (fe) buildFE(); else V.group.add(rebarMesh(V.showAll ? Object.keys(design) : [sel].filter(Boolean)));
  V.slabs = new THREE.Group();
  const tt = (state.cfgUsed.slab || {}).thickness || 0.15, sm = new THREE.MeshStandardMaterial({ color: C3("--slab"), transparent: true, opacity: fe ? 0.08 : 0.18, depthWrite: false });
  if (fr.free) for (const pn of fr.panels) {
    const P = pn.nodes.map(k => toThree(fr.nodes[k].p)), pos = [];
    for (let k = 1; k < P.length - 1; k++) for (const q of [P[0], P[k], P[k + 1]]) pos.push(q.x, q.y, q.z);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    V.slabs.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: C3("--slab"), transparent: true, opacity: fe ? 0.12 : 0.25, side: THREE.DoubleSide, depthWrite: false })));
  }
  if (!fr.free) for (let iz = 1; iz < fr.zs.length; iz++) for (let iy = 0; iy < fr.ys.length - 1; iy++) for (let ix = 0; ix < fr.xs.length - 1; ix++) {
    if (fr.omitPanels.has(`${ix}_${iy}_${iz}`)) continue;
    const lx = fr.xs[ix + 1] - fr.xs[ix], ly = fr.ys[iy + 1] - fr.ys[iy], m = new THREE.Mesh(new THREE.BoxGeometry(lx, tt, ly), sm);
    m.position.copy(toThree([fr.xs[ix] + lx / 2, fr.ys[iy] + ly / 2, fr.zs[iz] - tt / 2])); V.slabs.add(m);
  }
  V.slabs.visible = V.showSlab; V.group.add(V.slabs);
  const span = Math.max(fr.xs[fr.xs.length - 1], fr.ys[fr.ys.length - 1]) + 8;
  const grid = new THREE.GridHelper(span * 2, Math.round(span * 2), C3("--line"), C3("--line")); grid.position.copy(toThree([fr.xs[fr.xs.length - 1] / 2, fr.ys[fr.ys.length - 1] / 2, fr.zs[0] - 0.01])); grid.visible = !fe; V.group.add(grid);
  if (V.showDims) buildDims();
  const d = design[sel];
  if (d) addLabel(toThree([(d.i[0] + d.j[0]) / 2, (d.i[1] + d.j[1]) / 2, (d.i[2] + d.j[2]) / 2 + (d.kind === "column" ? 0 : 0.25)]), `${d.mark} ${Math.round(d.b * 1000)}×${Math.round(d.h * 1000)}`, "sel");
  V.scene.add(V.group); renderLegend(); V.dirty = true;
}
// ANSYS-style 9-band contour map (blue = minimum ... red = maximum)
const BANDS = ["#0000ff", "#00b2ff", "#00ffff", "#00ffb2", "#00ff00", "#b2ff00", "#ffff00", "#ffb200", "#ff0000"].map(c => new THREE.Color(c));
function band(v, lo, hi) { if (!(hi > lo)) return BANDS[4]; return BANDS[Math.min(8, Math.max(0, Math.floor((v - lo) / (hi - lo) * 9)))]; }
function renderContour(info) {
  const box = $("contour");
  if (!info) { box.hidden = true; return; }
  box.hidden = false;
  const head = el("div", null, "chead"); head.append(el("b", info.title), el("span", info.sub));
  const bar = el("div", null, "cbar");
  for (let k = 8; k >= 0; k--) {
    const row = el("div", null, "crow"), sw = el("i"); sw.style.background = "#" + BANDS[k].getHexString();
    const v = info.lo + (info.hi - info.lo) * (k + 1) / 9; row.append(sw, el("span", fmt(v, info.dec)));
    if (k === 0) row.append(el("span", fmt(info.lo, info.dec), "cmin"));
    bar.append(row);
  }
  box.replaceChildren(head, bar, el("div", info.foot, "cfoot"));
}
function lineSeg(pts, color, opacity = 1) { const g = new THREE.BufferGeometry().setFromPoints(pts); return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity })); }
function buildDimsFree() {
  const { fr } = state.result, [x0, x1] = fr.xs, [y0, y1] = fr.ys, zs = fr.zs, z0 = zs[0], z1 = zs[zs.length - 1], off = 0.06 * modelSize() + 0.8, seg = [], P = (x, y, z) => toThree([x, y, z]);
  seg.push(P(x0, y0 - off, z0), P(x1, y0 - off, z0), P(x0 - off, y0, z0), P(x0 - off, y1, z0), P(x1 + off, y0, z0), P(x1 + off, y0, z1));
  for (const [a, b] of [[P(x0, y0 - off * 1.2, z0), P(x0, y0 - off * 0.8, z0)], [P(x1, y0 - off * 1.2, z0), P(x1, y0 - off * 0.8, z0)], [P(x0 - off * 1.2, y0, z0), P(x0 - off * 0.8, y0, z0)], [P(x0 - off * 1.2, y1, z0), P(x0 - off * 0.8, y1, z0)]]) seg.push(a, b);
  addLabel(P((x0 + x1) / 2, y0 - off, z0), "Lx " + fmt(x1 - x0, 2), "dim"); addLabel(P(x0 - off, (y0 + y1) / 2, z0), "Ly " + fmt(y1 - y0, 2), "dim"); addLabel(P(x1 + off, y0, (z0 + z1) / 2), "H " + fmt(z1 - z0, 2), "dim");
  const step = Math.max(1, Math.ceil(zs.length / 10));
  zs.forEach((z, k) => { if (k % step && k !== zs.length - 1) return; seg.push(P(x1 + off * 0.85, y0, z), P(x1 + off * 1.15, y0, z)); addLabel(P(x1 + off * 1.6, y0, z), (z >= 0 ? "+" : "") + z.toFixed(3), "dim"); });
  V.group.add(lineSeg(seg, new THREE.Color("#2f7d4f"), 0.9));
}
function buildDims() {
  if (state.result.fr.free) return buildDimsFree();
  const { fr } = state.result, xs = fr.xs, ys = fr.ys, zs = fr.zs, off = 0.06 * modelSize() + 0.8, seg = [];
  const P = (x, y, z) => toThree([x, y, z]), tick = off * 0.15, yd = ys[0] - off, xd = xs[0] - off, xr = xs[xs.length - 1] + off;
  seg.push(P(xs[0], yd, 0), P(xs[xs.length - 1], yd, 0));
  xs.forEach((x, k) => { seg.push(P(x, yd - tick, 0), P(x, yd + tick, 0), P(x, ys[0], 0), P(x, yd - tick * 2, 0)); addLabel(P(x, yd - off * 0.55, 0), String(k + 1), "axis"); });
  for (let k = 0; k < xs.length - 1; k++) addLabel(P((xs[k] + xs[k + 1]) / 2, yd, 0), fmt(xs[k + 1] - xs[k], 2), "dim");
  seg.push(P(xd, ys[0], 0), P(xd, ys[ys.length - 1], 0));
  ys.forEach((y, k) => { seg.push(P(xd - tick, y, 0), P(xd + tick, y, 0), P(xs[0], y, 0), P(xd - tick * 2, y, 0)); addLabel(P(xd - off * 0.55, y, 0), k < 26 ? String.fromCharCode(65 + k) : "A" + k, "axis"); });
  for (let k = 0; k < ys.length - 1; k++) addLabel(P(xd, (ys[k] + ys[k + 1]) / 2, 0), fmt(ys[k + 1] - ys[k], 2), "dim");
  seg.push(P(xr, ys[0], zs[0]), P(xr, ys[0], zs[zs.length - 1]));
  zs.forEach(z => { seg.push(P(xr - tick, ys[0], z), P(xr + tick, ys[0], z)); addLabel(P(xr + off * 0.7, ys[0], z), (z >= 0 ? "+" : "") + z.toFixed(3), "dim"); });
  for (let k = 0; k < zs.length - 1; k++) addLabel(P(xr, ys[0], (zs[k] + zs[k + 1]) / 2), fmt(zs[k + 1] - zs[k], 2), "dim");
  V.group.add(lineSeg(seg, new THREE.Color("#2f7d4f"), 0.9));
}
function buildFE() {
  const { design, res } = state.result, segs = [];
  for (const d of Object.values(design)) segs.push(toThree(d.i), toThree(d.j));
  V.group.add(lineSeg(segs, C3("--ink"), 0.55));
  const sg = new THREE.BoxGeometry(0.35, 0.12, 0.35), sm = new THREE.MeshStandardMaterial({ color: C3("--muted") });
  const pg = new THREE.SphereGeometry(0.22, 12, 8);
  for (const n of res.nodeList) if (n.support) { const m = new THREE.Mesh(n.support === "pinned" ? pg : sg, sm); m.position.copy(toThree(n.p)).add(new THREE.Vector3(0, n.support === "pinned" ? 0 : -0.06, 0)); V.group.add(m); }
  const type = state.diag, size = modelSize(), k = Math.pow(2, state.dscale);
  if (type === "D") return buildDeformed(size * 0.05 * k);
  if (type === "N") return buildAxial();
  const items = [];
  for (const d of Object.values(design)) {
    const R = res.elem[d.name].R;
    const parts = d.kind === "column" ? [[type === "M" ? "M" : "V", R[1]], [type === "M" ? "My" : "Vz", R[2]]] : [[type === "M" ? "M" : "V", type === "M" ? R[1].map(v => -v) : R[1]]];
    for (const [key, dir] of parts) items.push({ d, dir, dg: diagram(d.name, key) });
  }
  let lo = Infinity, hi = -Infinity, mx = null, mn = null;
  for (const it of items) for (const arr of [it.dg.hi, it.dg.lo]) arr.forEach((v, q) => { if (v > hi) { hi = v; mx = { it, q, arr }; } if (v < lo) { lo = v; mn = { it, q, arr }; } });
  const peak = Math.max(Math.abs(lo), Math.abs(hi), 1e-9), s = size * 0.09 * k / peak, edge = new THREE.Color(0x202020);
  const at = (it, arr, q, f = 1) => { const n = arr.length, d = it.d; return toThree([0, 1, 2].map(a => d.i[a] + (d.j[a] - d.i[a]) * q / (n - 1) + it.dir[a] * arr[q] * s * f)); };
  const pos = [], cols = [], outl = [];
  for (const it of items) {
    const { d, dg } = it, n = dg.hi.length;
    for (const arr of dg.single ? [dg.hi] : [dg.hi, dg.lo]) {
      if (arr.every(v => Math.abs(v) < peak * 1e-4)) continue;
      for (let q = 0; q < n - 1; q++) {
        const b0 = at(it, arr, q, 0), b1 = at(it, arr, q + 1, 0), p0 = at(it, arr, q), p1 = at(it, arr, q + 1), c = band((arr[q] + arr[q + 1]) / 2, lo, hi);
        for (const p of [b0, b1, p1, b0, p1, p0]) { pos.push(p.x, p.y, p.z); cols.push(c.r, c.g, c.b); }
        outl.push(p0, p1);
      }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  V.group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false })));
  V.group.add(lineSeg(outl, edge, 0.6));
  if (mx) addLabel(at(mx.it, mx.arr, mx.q, 1.15), `MX ${fmt(hi, 1)}`, "mx");
  if (mn) addLabel(at(mn.it, mn.arr, mn.q, 1.15), `MN ${fmt(lo, 1)}`, "mn");
  const sel = items.filter(it => it.d.name === state.selected);
  for (const it of sel) for (const arr of it.dg.single ? [it.dg.hi] : [it.dg.hi, it.dg.lo]) { const n = arr.length; let qi = 0; arr.forEach((v, q) => { if (Math.abs(v) > Math.abs(arr[qi])) qi = q; }); for (const q of new Set([0, n - 1, qi])) if (Math.abs(arr[q]) > peak * 1e-3) addLabel(at(it, arr, q, 1.12), fmt(arr[q], 1), "sel"); }
  renderContour({ title: t(type === "M" ? "an.M" : "an.V"), sub: `${comboLabel()} · ${t("an.unit")} ${type === "M" ? "kNm" : "kN"}`, lo, hi, dec: 1, foot: t("an.foot", { mx: fmt(hi, 1), mn: fmt(lo, 1) }) });
}
function buildAxial() {
  const { design } = state.result; const vals = {}; let lo = Infinity, hi = -Infinity, mxN = null, mnN = null;
  for (const d of Object.values(design)) { const dg = diagram(d.name, "N"), h = Math.max(...dg.hi), l = Math.min(...dg.lo), v = Math.abs(h) >= Math.abs(l) ? h : l; vals[d.name] = { v, h, l }; if (h > hi) { hi = h; mxN = d; } if (l < lo) { lo = l; mnN = d; } }
  for (const d of Object.values(design)) V.meshes[d.name].material = new THREE.MeshStandardMaterial({ color: band(vals[d.name].v, lo, hi), roughness: 0.8, transparent: true, opacity: 0.95 });
  const mid = d => toThree([0, 1, 2].map(a => (d.i[a] + d.j[a]) / 2));
  if (mxN) addLabel(mid(mxN), `MX ${fmt(hi, 0)}`, "mx");
  if (mnN) addLabel(mid(mnN), `MN ${fmt(lo, 0)}`, "mn");
  const sd = design[state.selected]; if (sd) addLabel(mid(sd), state.combo === "ENV" ? `${fmt(vals[sd.name].h, 0)} / ${fmt(vals[sd.name].l, 0)}` : fmt(vals[sd.name].v, 0), "sel");
  renderContour({ title: t("an.N"), sub: `${comboLabel()} · ${t("an.unit")} kN · ${t("an.comp")}`, lo, hi, dec: 0, foot: t("an.foot", { mx: fmt(hi, 0), mn: fmt(lo, 0) }) });
}
function buildDeformed(target) {
  const { design, res, fr } = state.result, m = res.meta;
  let cname = state.combo; if (cname === "ENV") cname = Object.keys(m.sls)[0] || Object.keys(m.combos)[0];
  const fac = comboFactors(cname), Dg = {};
  for (const n of res.nodeList) Dg[n.key] = [0, 1, 2].map(k => n.dof && n.dof[k] != null ? Object.entries(fac).reduce((s, [c, f]) => s + f * res.D[c][n.dof[k]], 0) : 0);
  const shapes = []; let umax = 1e-12, best = null;
  for (const d of Object.values(design)) {
    const e = res.elem[d.name], R = e.R, ui = Dg[fr.members[d.name].ni.join("_")], uj = Dg[fr.members[d.name].nj.join("_")];
    const v = RC.relDefl(combine(d.name, fac, "M"), d.length, e.EIz), w = RC.relDefl(combine(d.name, fac, "My").map(x => -x), d.length, e.EIy), n = v.length, pts = [];
    for (let q = 0; q < n; q++) { const s = q / (n - 1), u = [0, 1, 2].map(a => ui[a] + (uj[a] - ui[a]) * s + R[1][a] * v[q] + R[2][a] * w[q]), mag = Math.hypot(...u); if (mag > umax) { umax = mag; best = { d, s, u }; } pts.push({ s, u, mag }); }
    shapes.push({ d, pts });
  }
  const amp = target / umax, pos = [], cols = [];
  const P = (d, p) => toThree([0, 1, 2].map(a => d.i[a] + (d.j[a] - d.i[a]) * p.s + p.u[a] * amp));
  for (const { d, pts } of shapes) for (let q = 0; q < pts.length - 1; q++) for (const p of [pts[q], pts[q + 1]]) { const v = P(d, p), c = band(p.mag, 0, umax); pos.push(v.x, v.y, v.z); cols.push(c.r, c.g, c.b); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  V.group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true })));
  if (best) addLabel(P(best.d, best), `MX ${fmt(umax * 1000, 2)} mm`, "mx");
  V.deformInfo = { combo: cname, amp };
  renderContour({ title: t("an.D"), sub: `${cname} · ${t("an.unit")} mm · ×${fmt(amp, 0)}`, lo: 0, hi: umax * 1000, dec: 2, foot: t("an.footD", { mx: fmt(umax * 1000, 2) }) });
}
function barsFor(names) {
  if (names.length > 3) return DET.allBars(state.detail).map(x => x[1]);
  const seen = new Set(), out = [];
  for (const n of names) for (const b of DET.barsOf(state.detail, n)) if (!seen.has(b)) { seen.add(b); out.push(b); }
  return out;
}
function rebarSegments(bars, perQuarter, stride = 1) {
  const segs = [];
  for (const bar of bars) {
    const pts = DET.polyline(bar.path, perQuarter), r = Math.max(bar.d / 2000, 0.005), ty = bar.role === "stirrup" || bar.role === "tie" || bar.role === "crosstie" ? 1 : 0;
    const offs = bar.copies ? bar.copies.offsets.filter((_, i) => i % stride === 0) : [0], dir = bar.copies ? bar.copies.dir : [0, 0, 0];
    for (const o of offs) for (let k = 0; k < pts.length - 1; k++) {
      const A = pts[k], B = pts[k + 1];
      segs.push([[(A[0] + dir[0] * o) / 1000, (A[1] + dir[1] * o) / 1000, (A[2] + dir[2] * o) / 1000], [(B[0] + dir[0] * o) / 1000, (B[1] + dir[1] * o) / 1000, (B[2] + dir[2] * o) / 1000], r, ty]);
    }
  }
  return segs;
}
function rebarMesh(names) {
  // rendering budget: estimate segments, thin out repeated links/ties when the whole structure is shown (data stays complete)
  const pq = names.length > 3 ? 2 : 6, segs = [];
  const bars = barsFor(names);
  let est = 0; for (const b of bars) est += (b.path.length + (pq * b.path.filter(s => s.t === "A").length)) * (b.copies ? b.copies.offsets.length : 1);
  const stride = Math.max(1, Math.ceil(est / 250000)); V.rebarStride = stride;
  segs.push(...rebarSegments(bars, pq, stride));
  const grp = new THREE.Group();
  for (const ty of [0, 1]) {
    const ss = segs.filter(s => s[3] === ty); if (!ss.length) continue;
    const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1), new THREE.MeshStandardMaterial({ color: C3(ty ? "--steel" : "--rebar"), roughness: 0.6 }), ss.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), yA = new THREE.Vector3(0, 1, 0);
    ss.forEach(([a, b, r], k) => { const A = toThree(a), B = toThree(b), dir = B.clone().sub(A), L = dir.length() || 1e-6; q.setFromUnitVectors(yA, dir.normalize()); m4.compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(r, L, r)); im.setMatrixAt(k, m4); });
    grp.add(im);
    if (names.length <= 3) { // smooth joints at bends for the inspected member
      const js = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), im.material, ss.length);
      ss.forEach(([a, , r], k) => { m4.compose(toThree(a), new THREE.Quaternion(), new THREE.Vector3(r, r, r)); js.setMatrixAt(k, m4); });
      grp.add(js);
    }
  }
  return grp;
}
function pick(e) {
  const cv = $("cv"), rect = cv.getBoundingClientRect(), v = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  const rc = new THREE.Raycaster(); rc.setFromCamera(v, V.camera);
  const hit = rc.intersectObjects(Object.values(V.meshes))[0];
  if (hit) select(hit.object.userData.name);
}
function select(name) { state.selected = name; buildScene(); renderPane(); }
function renderLegend() {
  // FE step uses the contour legend (renderContour); the rebar/export steps use this one
  if (state.step === "fe") { $("legend").hidden = true; return; }
  const sw = (c, txt) => { const s = el("span"), i = el("i", null, "sw"); i.style.background = c; s.append(i, document.createTextNode(txt)); return s; };
  $("legend").hidden = false;
  const thin = V.showAll && V.rebarStride > 1 ? [el("span", t("lg.thin", { k: V.rebarStride }))] : [];
  $("legend").replaceChildren(...thin, sw("var(--conc)", t("lg.ok")), sw("var(--bad)", t("lg.bad")), sw("var(--sel)", t("lg.sel")), sw("var(--rebar)", t("lg.bar")), sw("var(--steel)", t("lg.stir")));
}

// ---------------------------------------------------------------- section SVG (rebar step)
const escX = x => String(x).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
function sectionSVG(d, where) {
  const W = 230, Hh = 256, b = d.b * 1000, h = d.h * 1000, cover = state.result.res.meta.mat.cover * 1000;
  const s = Math.min((W - 70) / b, (Hh - 110) / h), cx = W / 2 + 8, cy = 28 + (Hh - 110) / 2 + 8, X = x => (cx + x * s).toFixed(1), Y = y => (cy - y * s).toFixed(1);
  const st = d.stirrups, dst = st.d, c = cover + dst / 2; let bars = [], label = "";
  const cut = state.detail ? DET.sectionCut(DET.barsOf(state.detail, d.name), d, d.kind === "column" ? d.length * 500 : where === "support" ? Math.min(d.length * 120 + 300, d.length * 500) : d.length * 500, state.result.fr.free) : [];
  if (cut.length) {
    bars = cut; const ds = [...new Set(cut.map(q => q[2]))].sort((p, q) => q - p);
    label = ds.map(D => `${cut.filter(q => q[2] === D).length}Ø${D}`).join(" + ") + `  Ø${dst}@${d.kind === "column" || where === "support" ? st.s_end : st.s_mid}`;
  } else if (d.kind === "column") { bars = d.bars.xy.map(([x, y]) => [x, y, d.bars.d]); label = `${d.bars.n}Ø${d.bars.d}  Ø${dst}@${st.s_end}/${st.s_mid}`; }
  else {
    const bb = d.bars, sup = where === "support", row = (n, phi, y) => { const a = cover + dst + phi / 2; return (n === 1 ? [0] : Array.from({ length: n }, (_, k) => -b / 2 + a + k * (b - 2 * a) / (n - 1))).map(x => [x, y, phi]); };
    const bot = bb.bottom, per = Math.ceil(bot.n / bot.layers); let left = bot.n;
    for (let L = 0; L < bot.layers; L++) { const k = Math.min(per, left); left -= k; bars.push(...row(k, bot.d, -h / 2 + cover + dst + bot.d / 2 + L * (bot.d + 25))); }
    const top = sup ? (bb.top_i.n >= bb.top_j.n ? bb.top_i : bb.top_j) : bb.top_cont, tl = top.layers || 1, tp = Math.ceil(top.n / tl); left = top.n;
    for (let L = 0; L < tl; L++) { const k = Math.min(tp, left); left -= k; bars.push(...row(k, top.d, h / 2 - cover - dst - top.d / 2 - L * (top.d + 25))); }
    label = `${top.n}Ø${top.d} / ${bot.n}Ø${bot.d}  Ø${dst}@${sup ? st.s_end : st.s_mid}`;
  }
  const title = `${d.mark} · ${d.kind === "column" ? t("dwg.colSec") : where === "support" ? t("dwg.supSec") : t("dwg.midSec")}`;
  return [`<svg viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}" role="img" aria-label="${escX(title)}">`,
    `<text x="${W / 2}" y="16" text-anchor="middle" font-size="12" font-weight="600" fill="var(--ink)" font-family="var(--f-head)">${escX(title)}</text>`,
    `<rect x="${X(-b / 2)}" y="${Y(h / 2)}" width="${(b * s).toFixed(1)}" height="${(h * s).toFixed(1)}" fill="var(--soft)" stroke="var(--ink)" stroke-width="1.2"/>`,
    `<rect x="${X(-b / 2 + c)}" y="${Y(h / 2 - c)}" width="${((b - 2 * c) * s).toFixed(1)}" height="${((h - 2 * c) * s).toFixed(1)}" rx="${Math.max(2 * s * dst, 3).toFixed(1)}" fill="none" stroke="var(--steel)" stroke-width="${Math.max(dst * s, 1.4).toFixed(1)}"/>`,
    ...bars.map(([x, y, phi]) => `<circle cx="${X(x)}" cy="${Y(y)}" r="${Math.max(phi * s / 2, 2.2).toFixed(1)}" fill="var(--rebar)" stroke="var(--ink)" stroke-width="0.5"/>`),
    `<line x1="${X(-b / 2)}" x2="${X(b / 2)}" y1="${+Y(-h / 2) + 12}" y2="${+Y(-h / 2) + 12}" stroke="var(--muted)" stroke-width="0.8"/>`,
    `<text x="${cx}" y="${+Y(-h / 2) + 25}" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--f-mono)">${Math.round(b)}</text>`,
    `<line x1="${+X(-b / 2) - 12}" x2="${+X(-b / 2) - 12}" y1="${Y(h / 2)}" y2="${Y(-h / 2)}" stroke="var(--muted)" stroke-width="0.8"/>`,
    `<text x="${+X(-b / 2) - 16}" y="${cy}" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--f-mono)" transform="rotate(-90 ${+X(-b / 2) - 16} ${cy})">${Math.round(h)}</text>`,
    `<text x="${W / 2}" y="${Hh - 6}" text-anchor="middle" font-size="11" fill="var(--ink)" font-family="var(--f-mono)">${escX(label)}</text>`, `</svg>`].join("");
}

// ---------------------------------------------------------------- panes
const SUBS = { fe: ["forces", "frame", "loads"], rebar: ["member", "checks", "bbs", "table"], export: ["dwg", "files"] };
function kvList(rows) { const dl = el("dl", null, "kv"); for (const [k, v] of rows) dl.append(el("dt", k), el("dd", v)); return dl; }
function table(heads, rows, onRow) {
  const tb = el("table"), th = el("thead"), hr = el("tr"); heads.forEach(h => hr.append(el("th", h))); th.append(hr);
  const body = el("tbody");
  for (const r of rows) { const tr = el("tr", null, r.fail ? "fail" : ""); r.cells.forEach((c, k) => tr.append(el("td", c, k > 0 ? "mono" : ""))); if (onRow) tr.addEventListener("click", () => onRow(r)); body.append(tr); }
  tb.append(th, body); const w = el("div", null, "tablewrap"); w.append(tb); return w;
}
const kindName = d => t(d.reclass ? "kind.strut" : d.kind === "column" ? "kind.col" : d.kind === "beam_x" ? "kind.bx" : d.kind === "beam_y" ? "kind.by" : "kind.beam");
const comboLabel = () => state.combo === "ENV" ? t("v.env") : state.combo;
function renderSubtabs() {
  const subs = SUBS[state.step].filter(k => !(k === "frame" && state.result && state.result.fr.free));
  if (!subs.includes(state.sub[state.step])) state.sub[state.step] = subs[0];
  $("subtabs").replaceChildren(...subs.map(k => { const b = el("button", t("sub." + k)); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(state.sub[state.step] === k)); b.addEventListener("click", () => { state.sub[state.step] = k; renderSubtabs(); renderPane(); }); return b; }));
}
function renderPane() {
  if (!state.result) return;
  const f = { forces: paneForces, frame: paneFrame, loads: paneLoads, member: paneMember, checks: paneChecks, bbs: paneBBS, table: paneTable, dwg: paneDwg, files: paneFiles }[state.sub[state.step]];
  $("pane").replaceChildren(...f());
}
function paneForces() {
  const rows = [];
  for (const d of Object.values(state.result.design)) {
    const N = diagram(d.name, "N"), M = diagram(d.name, "M"), Vv = diagram(d.name, "V"), absMax = dg => Math.max(...dg.hi.map(Math.abs), ...dg.lo.map(Math.abs));
    const cells = [d.name, kindName(d), `${fmt(Math.max(...N.hi), 0)} / ${fmt(Math.min(...N.lo), 0)}`, fmt(absMax(Vv), 1), `${fmt(Math.max(...M.hi), 1)} / ${fmt(Math.min(...M.lo), 1)}`,
      d.kind === "column" ? fmt(absMax(diagram(d.name, "My")), 1) : "—", d.deflection ? `${fmt(d.deflection.mm, 1)} / ${fmt(d.deflection.limit, 0)}` : "—"];
    rows.push({ name: d.name, cells });
  }
  return [el("p", t("fe.note", { c: comboLabel() }), "note"), table([t("th.member"), t("th.kind"), t("th.N"), t("th.V"), t("th.M"), t("th.My"), t("th.defl")], rows, r => select(r.name))];
}
function frameLines() { const L = new Map(); for (const d of Object.values(state.result.design)) if (d.kind !== "column") { const k = `${d.kind}|${d.line}`; if (!L.has(k)) L.set(k, []); L.get(k).push(d.name); } return L; }
function paneFrame() {
  const lines = frameLines(), keys = [...lines.keys()]; if (!keys.length) return [el("p", "—", "note")];
  if (!keys.includes(state.line)) state.line = keys[0];
  const wrap = el("div", null, "field"); wrap.style.maxWidth = "300px"; wrap.style.marginBottom = "10px";
  const lab = el("label", t("fe.line")); lab.htmlFor = "lineSel";
  const sel = el("select"); sel.id = "lineSel";
  keys.forEach(k => { const [kind, line] = k.split("|"); sel.append(new Option(`${t(kind === "beam_x" ? "fe.fx" : "fe.fy")} ${line}`, k)); });
  sel.value = state.line; sel.addEventListener("change", () => { state.line = sel.value; renderPane(); });
  wrap.append(lab, sel);
  const names = lines.get(state.line) || [], { design, fr } = state.result;
  const ax = state.line.startsWith("beam_x") ? 0 : 1, coords = ax ? fr.ys : fr.xs, zs = fr.zs;
  const W = 900, H = 120 + 110 * (zs.length - 1), pad = 50, sx = (W - 2 * pad) / (coords[coords.length - 1] - coords[0] || 1), sz = (H - 70) / (zs[zs.length - 1] - zs[0] || 1);
  const X = v => pad + (v - coords[0]) * sx, Z = v => H - 35 - (v - zs[0]) * sz, key = state.diag === "V" ? "V" : "M";
  let peak = 1e-9; const dgs = {}; for (const n of names) { dgs[n] = diagram(n, key); for (const v of dgs[n].hi.concat(dgs[n].lo)) peak = Math.max(peak, Math.abs(v)); }
  const ms = 0.32 * Math.min(...zs.slice(1).map((z, i) => z - zs[i])) * sz / peak, sgn = key === "M" ? 1 : -1, c0 = design[names[0]].i[1 - ax];
  const o = [`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escX(t("sub.frame"))}">`];
  for (const d of Object.values(design)) if (d.kind === "column" && Math.abs(d.i[1 - ax] - c0) < 1e-6) o.push(`<line x1="${X(d.i[ax])}" x2="${X(d.i[ax])}" y1="${Z(d.i[2])}" y2="${Z(d.j[2])}" stroke="var(--muted)" stroke-width="5" stroke-opacity=".45"/>`);
  for (const n of names) {
    const d = design[n], dg = dgs[n], np = dg.hi.length, z = d.i[2], xs = Array.from({ length: np }, (_, k) => X(d.i[ax] + (d.j[ax] - d.i[ax]) * k / (np - 1)));
    const poly = arr => `M${xs[0]},${Z(z)} ` + arr.map((v, k) => `L${xs[k].toFixed(1)},${(Z(z) + sgn * v * ms).toFixed(1)}`).join(" ") + ` L${xs[np - 1]},${Z(z)} Z`;
    if (dg.single) o.push(`<path d="${poly(dg.hi)}" fill="var(--steel)" fill-opacity=".35" stroke="var(--steel)" stroke-width=".8"/>`);
    else o.push(`<path d="${poly(dg.hi.map(v => Math.max(v, 0)))}" fill="var(--steel)" fill-opacity=".35"/>`, `<path d="${poly(dg.lo.map(v => Math.min(v, 0)))}" fill="var(--rebar)" fill-opacity=".35"/>`);
    o.push(`<line x1="${X(d.i[ax])}" x2="${X(d.j[ax])}" y1="${Z(z)}" y2="${Z(z)}" stroke="var(--ink)" stroke-width="2.5"/>`);
    const xm = (X(d.i[ax]) + X(d.j[ax])) / 2, mx = Math.max(...dg.hi);
    o.push(`<text x="${xm}" y="${Z(z) - 6}" text-anchor="middle" font-size="11" fill="var(--ink)" font-family="var(--f-mono)">${escX(d.mark)}</text>`);
    o.push(`<text x="${xm}" y="${Z(z) + sgn * mx * ms + (sgn > 0 ? 13 : -5)}" text-anchor="middle" font-size="10.5" fill="var(--steel)" font-family="var(--f-mono)">${fmt(mx, 0)}</text>`);
    o.push(`<text x="${X(d.i[ax]) + 6}" y="${Z(z) + sgn * dg.lo[0] * ms + (sgn > 0 ? -5 : 13)}" font-size="10.5" fill="var(--rebar)" font-family="var(--f-mono)">${fmt(dg.lo[0], 0)}</text>`);
    o.push(`<text x="${X(d.j[ax]) - 6}" y="${Z(z) + sgn * dg.lo[np - 1] * ms + (sgn > 0 ? -5 : 13)}" text-anchor="end" font-size="10.5" fill="var(--rebar)" font-family="var(--f-mono)">${fmt(dg.lo[np - 1], 0)}</text>`);
  }
  coords.forEach(v => o.push(`<text x="${X(v)}" y="${H - 12}" text-anchor="middle" font-size="10.5" fill="var(--muted)" font-family="var(--f-mono)">${fmt(v, 2)}</text>`));
  o.push("</svg>");
  const dg = el("div", null, "diag"); dg.innerHTML = o.join("");
  return [wrap, dg, el("p", t(key === "M" ? "fe.frameNoteM" : "fe.frameNoteV", { c: comboLabel() }), "note")];
}
function paneLoads() {
  const { res } = state.result, m = res.meta, out = [];
  out.push(kvList([[t("ld.codeK"), t(m.code === "EC2" ? "ld.codeEC" : "ld.codeGB")], [t("geo.conc") + " / " + t("geo.steel"), `${m.mat.concrete} fcd=${fmt(m.mat.fcd, 1)} MPa · ${m.mat.steel} fyd=${fmt(m.mat.fyd, 0)} MPa · c=${m.mat.cover * 1000} mm`],
    [t("ld.stiff"), t("ld.stiffV")], [t("ld.gravK"), m.gravity ? "✓" : "—"],
    [t("ld.lat"), m.lateral === "seismic" ? t("ld.seisV", { cs: fmt(m.latInfo.Cs, 3), w: fmt(m.latInfo.W, 0), v: fmt(m.latInfo.V, 0) }) : m.lateral === "wind" ? t("ld.windV", { q: m.latInfo.q_kPa, cf: m.latInfo.Cf }) : "—"]]));
  const ul = el("ul", null, "assume"); for (const [n, f] of Object.entries(m.combos)) ul.append(el("li", `${n} = ` + Object.entries(f).map(([k, v]) => `${+v.toFixed(2)}·${k}`).join(" + "))); out.push(ul);
  const rows = Object.keys(m.levelW).map(iz => ({ cells: [iz, fmt(m.levelW[iz], 0), ...Object.values(m.latForces).map(f => fmt(f[iz], 1))] }));
  const w1 = table([t("th.level"), t("th.W"), ...Object.keys(m.latForces).map(c => t("th.F", { c }))], rows); w1.style.marginTop = "12px"; out.push(w1);
  const dr = []; for (const [c, rs] of Object.entries(res.drift)) for (const r of rs) dr.push({ cells: [c, String(r.level), fmt(r.ux, 1), fmt(r.uy, 1), r.ratio ? "1/" + Math.round(1 / r.ratio) : "—"] });
  if (dr.length) { const w = table([t("th.case"), t("th.level"), "ux (mm)", "uy (mm)", t("th.drift")], dr); w.style.marginTop = "12px"; out.push(w); }
  return out;
}
function paneMember() {
  const d = state.result.design[state.selected]; if (!d) return [el("p", t("rb.pick"), "note")];
  const head = el("div", null, "member-head");
  head.append(el("h3", `${d.mark} · ${d.name}`), el("span", d.ok ? t("rb.ok") : t("rb.bad"), "pill " + (d.ok ? "ok" : "bad")), el("span", t("rb.desc", { k: kindName(d), b: Math.round(d.b * 1000), h: Math.round(d.h * 1000), L: fmt(d.length, 2), lv: d.level, line: d.line }), "note"));
  const grid = el("div", null, "mgrid"), secs = el("div", null, "secs");
  secs.innerHTML = d.kind === "column" ? sectionSVG(d, "col") : sectionSVG(d, "support") + sectionSVG(d, "mid");
  let rows;
  if (d.kind === "column") rows = [[t("rb.N"), fmt(d.N_max, 1) + " kN"], [t("rb.long"), `${d.bars.n}Ø${d.bars.d}  As=${d.bars.As} mm²  ρ=${d.bars.rho_pct}%`], [t("rb.ties"), t("rb.tiesV", { d: d.stirrups.d, se: d.stirrups.s_end, el: d.stirrups.end_len, sm: d.stirrups.s_mid })],
    [t("rb.util"), d.utilisation != null ? fmt(d.utilisation, 2) : "—"], [t("rb.gov"), d.governing_combo || "—"], [t("rb.lam"), fmt(d.slenderness, 0)], [t("rb.Vmax"), fmt(d.V, 1) + " kN"]];
  else { const bb = d.bars, st = d.stirrups; rows = [[t("rb.Mpos"), fmt(d.M_sag, 1) + " kNm"], [t("rb.Mneg"), `${fmt(d.M_hog_i, 1)} / ${fmt(d.M_hog_j, 1)} kNm`], [t("rb.Vmax"), fmt(d.V, 1) + " kN"],
    [t("rb.bot"), t("rb.req", { n: bb.bottom.n, d: bb.bottom.d, r: bb.bottom.As_req })], [t("rb.topI"), t("rb.req", { n: bb.top_i.n, d: bb.top_i.d, r: bb.top_i.As_req })], [t("rb.topJ"), t("rb.req", { n: bb.top_j.n, d: bb.top_j.d, r: bb.top_j.As_req })],
    [t("rb.cont"), t("rb.contV", { d: bb.top_cont.d, l: d.extra_top_len })], [t("rb.stir"), `Ø${st.d} @${st.s_end}/${st.s_mid} (${st.legs})`], [t("rb.shear"), `VRd,c ${fmt(st.VRdc, 0)} · VRd,max ${fmt(st.VRdmax, 0)} kN`],
    [t("rb.defl"), d.deflection ? `${fmt(d.deflection.mm, 1)} / ${fmt(d.deflection.limit, 0)} mm` : "—"]]; }
  const right = el("div"); right.append(kvList(rows));
  if (d.checks.length) { const ul = el("ul", null, "checks"); d.checks.forEach(c => ul.append(el("li", chk(c)))); right.append(ul); }
  grid.append(secs, right);
  const det = state.detail.members[d.name], out = [head, grid];
  if (det) {
    out.push(el("h4", t("dt.title"), "subhead"));
    out.push(table([t("dt.item"), t("dt.ref"), t("dt.req"), t("dt.prov"), t("dt.res")], det.checks.map(c => ({ fail: !c.ok, cells: [dkLabel(c), c.ref, c.unit ? `${c.req} ${c.unit}` : "—", c.unit ? `${c.prov} ${c.unit}` : t("dt.cont"), c.ok ? "✓" : "✗"] }))));
    const lines = state.detail.memberChains[d.name] || [];
    const rows = state.detail.schedule.filter(r => r.mark === d.mark || lines.includes(r.mark)).map(r => ({ cells: [r.bar, t("role." + r.role), "Ø" + r.d, r.shape + " · " + t("shape." + r.shape), String(r.len), String(r.n)] }));
    out.push(el("h4", t("dt.bbsMember", { m: d.mark }), "subhead"), table([t("bbs.bar"), t("bbs.role"), "Ø", t("bbs.shape"), t("bbs.len"), t("bbs.nPer")], rows));
  }
  return out;
}
function dkLabel(c) {
  return t("dk." + c.key) + (c.end ? " · " + t("dt.end", { e: c.end }) : "") + (c.tail ? " · " + t("dt.tail", { t: c.tail }) : "") + (c.D ? " · D=" + c.D + " mm" : "") + (c.n ? " · " + t("dt.nct", { n: c.n }) : "") + (c.ang ? " · " + c.ang + "°" : "");
}
function paneChecks() {
  const agg = new Map(), fails = [];
  for (const [n, m] of Object.entries(state.detail.members)) for (const c of m.checks) {
    if (!agg.has(c.key)) agg.set(c.key, { key: c.key, ref: c.ref, n: 0, fail: 0 }); const a = agg.get(c.key); a.n++; if (!c.ok) { a.fail++; fails.push({ n, c }); }
  }
  const s = state.detail.summary, out = [el("p", t("dt.summary", { n: s.nChecks, f: s.nFail, b: s.nBars, kg: fmt(s.kg, 0) }), "note")];
  out.push(table([t("dt.item"), t("dt.ref"), t("dt.count"), t("dt.fails")], [...agg.values()].map(a => ({ fail: a.fail > 0, cells: [t("dk." + a.key), a.ref, String(a.n), String(a.fail)] }))));
  if (fails.length) out.push(el("h4", t("dt.failList"), "subhead"), table([t("th.member"), t("dt.item"), t("dt.req"), t("dt.prov")], fails.map(({ n, c }) => ({ name: n, fail: true, cells: [n, dkLabel(c), `${c.req} ${c.unit}`, `${c.prov} ${c.unit}`] })), r => select(r.name)));
  out.push(el("p", t("dt.method"), "note"));
  return out;
}
function paneBBS() {
  const sc = state.detail.schedule, tot = sc.reduce((a, r) => a + r.kg, 0);
  const rows = sc.map(r => ({ cells: [r.bar, t("role." + r.role), "Ø" + r.d, r.shape + " · " + t("shape." + r.shape), String(r.len), String(r.n), String(r.members), String(r.total), fmt(r.kg, 1)] }));
  rows.push({ cells: [t("bbs.total"), "", "", "", "", "", "", String(sc.reduce((a, r) => a + r.total, 0)), fmt(tot, 0)] });
  return [el("p", t("bbs.note"), "note"), table([t("bbs.bar"), t("bbs.role"), "Ø", t("bbs.shape"), t("bbs.len"), t("bbs.nPer"), t("bbs.members"), t("bbs.total"), "kg"], rows)];
}
function paneTable() {
  const ds = Object.values(state.result.design).sort((a, b) => (a.kind === "column" ? 0 : 1) - (b.kind === "column" ? 0 : 1) || a.level - b.level || a.name.localeCompare(b.name));
  const rows = ds.map(d => ({ name: d.name, fail: !d.ok, cells: [d.name, d.mark, `${Math.round(d.b * 1000)}×${Math.round(d.h * 1000)}`,
    d.kind === "column" ? `N ${fmt(d.N_max, 0)}` : `M+ ${fmt(d.M_sag, 0)} / M− ${fmt(Math.max(d.M_hog_i, d.M_hog_j), 0)} / V ${fmt(d.V, 0)}`,
    d.kind === "column" ? `${d.bars.n}Ø${d.bars.d} (${d.bars.rho_pct}%)` : `${t("dwg.top")} ${d.bars.top_i.n}Ø${d.bars.top_i.d}/${d.bars.top_j.n}Ø${d.bars.top_j.d} · ${t("dwg.bot")} ${d.bars.bottom.n}Ø${d.bars.bottom.d}`,
    `Ø${d.stirrups.d}@${d.stirrups.s_end}/${d.stirrups.s_mid}`, (d.kind === "column" && d.utilisation != null ? fmt(d.utilisation, 2) + " " : "") + (d.checks[0] ? chk(d.checks[0]) : "")] }));
  return [table([t("th.member"), t("th.mark"), "b×h", t("th.forces"), t("th.long"), t("th.stir"), t("th.note")], rows, r => select(r.name))];
}
function drawing() {
  if (!state.dwgCache || state.dwgCache.lang !== LANG) state.dwgCache = { lang: LANG, dwg: DWG.build(designPayload(), t) };
  return state.dwgCache.dwg;
}
function paneDwg() {
  const dwg = drawing(), bar = el("div", null, "dwgbar");
  for (const g of ["plans", "sections", "elevations", "schedule"]) { const b = el("button", t("dwg.g." + g)); b.type = "button"; b.setAttribute("aria-pressed", String(state.dwgGroup === g)); b.addEventListener("click", () => { state.dwgGroup = g; renderPane(); }); bar.append(b); }
  const view = el("div", null, "dwgview");
  const perRow = { plans: 1, sections: 6, elevations: 1, schedule: 1 }[state.dwgGroup], gap = { plans: 2500, sections: 300, elevations: 600, schedule: 0 }[state.dwgGroup];
  const placed = []; let x = 0, y = 0, rowH = 0;
  dwg.groups[state.dwgGroup].forEach((B, k) => { if (k && k % perRow === 0) { y -= rowH + gap; x = 0; rowH = 0; } placed.push({ B, dx: x - B.minx, dy: y - B.maxy }); x += B.maxx - B.minx + gap; rowH = Math.max(rowH, B.maxy - B.miny); });
  view.innerHTML = DWG.toSVG(placed);
  const btns = el("div", null, "btns"); btns.style.marginTop = "10px";
  const b1 = el("button", t("ex.zip"), "primary"); b1.type = "button"; b1.addEventListener("click", exportZip);
  const b2 = el("button", t("ex.svg")); b2.type = "button"; b2.addEventListener("click", () => save(fname() + "_drawings.svg", DWG.toSVG(dwg.placed, { standalone: true }), "dlStatus"));
  btns.append(b1, b2);
  const st = el("div", null, "status"); st.id = "dlStatus"; setTimeout(() => paintStatus("dlStatus"));
  return [bar, view, btns, st, el("p", t("ex.dxfNote"), "note")];
}
function paneFiles() {
  const wrap = el("div", null, "export");
  const c1 = el("div", null, "card"); c1.append(el("h3", t("ex.fcTitle")));
  const ol = el("ol"); ["ex.fc1", "ex.fc2", "ex.fc3"].forEach(k => ol.append(el("li", t(k)))); c1.append(ol);
  const b1 = el("div", null, "btns"), d1 = el("button", t("ex.dlMacro"), "primary"), cp = el("button", t("ex.cpMacro")); d1.type = cp.type = "button";
  d1.addEventListener("click", () => save(fname() + "_freecad_macro.txt", macroText(), "fcStatus")); cp.addEventListener("click", () => copyText(macroText(), "fcStatus"));
  b1.append(d1, cp); const s1 = el("div", null, "status"); s1.id = "fcStatus"; c1.append(b1, s1);
  const c2 = el("div", null, "card"); c2.append(el("h3", t("ex.mcpTitle")), el("p", t("ex.mcp")));
  const b2 = el("div", null, "btns");
  for (const [k, fn] of [["design.json", () => save(fname() + "_design.json", JSON.stringify(designPayload(), null, 1), "fStatus")], ["model.json", () => save(fname() + "_model.json", JSON.stringify(state.cfgUsed, null, 1), "fStatus")], [t("ex.report"), () => save(fname() + "_report.md", reportMd(), "fStatus")]]) { const b = el("button", k); b.type = "button"; b.addEventListener("click", fn); b2.append(b); }
  const s2 = el("div", null, "status"); s2.id = "fStatus"; c2.append(b2, s2);
  wrap.append(c1, c2); setTimeout(() => { paintStatus("fcStatus"); paintStatus("fStatus"); });
  return [wrap];
}
function setStep(step) {
  state.step = step;
  document.querySelectorAll(".steptabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.step === step)));
  document.querySelectorAll(".flowstep").forEach(b => b.classList.toggle("on", b.dataset.go === step));
  $("vbarFE").hidden = step !== "fe"; $("vbarRB").hidden = step === "fe";
  renderSubtabs(); buildScene(); renderPane();
}
function renderComboSel() { const s = $("comboSel"); s.replaceChildren(...comboList().map(c => new Option(c === "ENV" ? t("v.env") : c, c))); s.value = state.combo; }
function renderAll() { renderPipeline(); renderKPIs(); renderComboSel(); if (!state.fitted) { fitView(); state.fitted = true; } buildScene(); renderSubtabs(); renderPane(); }

// ---------------------------------------------------------------- exports
const fname = () => (state.cfgUsed.project || "rc_frame").replace(/[^\w一-龥À-ɏ-]+/g, "_").slice(0, 40) || "rc_frame";
function designPayload() {
  const P = RC.designPayload(state.cfgUsed, state.result.fr, state.result.res, state.result.design);
  P.mat = state.result.res.meta.mat; P.detail = {};
  for (const [n, m] of Object.entries(state.detail.members)) P.detail[n] = m.bars.map(b => ({ role: b.role, d: b.d, shape: b.shape, path: b.path.map(sg => sg.t === "L" ? { t: "L", a: sg.a.map(v => +v.toFixed(1)), b: sg.b.map(v => +v.toFixed(1)) } : { t: "A", a: sg.a.map(v => +v.toFixed(1)), m: sg.m.map(v => +v.toFixed(1)), b: sg.b.map(v => +v.toFixed(1)), r: +sg.r.toFixed(1), ang: sg.ang }), copies: b.copies ? { dir: b.copies.dir, offsets: b.copies.offsets.map(v => +v.toFixed(1)) } : null }));
  const ser = b => ({ role: b.role, d: b.d, shape: b.shape, path: b.path.map(sg => sg.t === "L" ? { t: "L", a: sg.a.map(v => +v.toFixed(1)), b: sg.b.map(v => +v.toFixed(1)) } : { t: "A", a: sg.a.map(v => +v.toFixed(1)), m: sg.m.map(v => +v.toFixed(1)), b: sg.b.map(v => +v.toFixed(1)), r: +sg.r.toFixed(1), ang: sg.ang }), copies: b.copies ? { dir: b.copies.dir, offsets: b.copies.offsets.map(v => +v.toFixed(1)) } : null, line: b.line || null });
  P.lines = {}; for (const [id, bars] of Object.entries(state.detail.chainBars)) P.lines[id] = bars.map(ser);
  P.memberChains = state.detail.memberChains; P.miter = state.detail.miter; P.clash = { count: state.detail.clash.list.length, checked: state.detail.clash.checked };
  P.schedule = state.detail.schedule; P.fingerprint = state.pipe.outHash;
  return P;
}
function macroText() { const json = JSON.stringify(designPayload()); return MACRO_PY.replace("__DESIGN_JSON__", () => json); }
function reportMd() {
  const { res, design } = state.result, m = res.meta, L = [];
  L.push(`# ${state.cfgUsed.project} — ${t("rep.title")}`, "", `- ${t("ld.codeK")}: ${m.code}, ${m.mat.concrete} / ${m.mat.steel}`, `- ${t("ld.gravK")}: ${m.gravity ? "✓" : "—"}; ${t("ld.lat")}: ${m.lateral}`);
  if (m.latInfo) L.push("- " + Object.entries(m.latInfo).map(([k, v]) => `${k}=${(+v).toFixed(3)}`).join(", "));
  L.push("", `## ${t("rep.assume")}`, "", ...(state.cfgUsed.assumptions || []).map(a => "- " + a), "", `## ${t("rep.combos")}`, "");
  for (const [n, f] of Object.entries(m.combos)) L.push(`- ${n} = ` + Object.entries(f).map(([k, v]) => `${+v.toFixed(2)}·${k}`).join(" + "));
  L.push("", `## ${t("rep.cols")}`, "", `| ${t("th.member")} | ${t("th.mark")} | b×h | N kN | ${t("th.long")} | ρ% | ${t("th.stir")} | ${t("rb.util")} | ${t("th.note")} |`, "|---|---|---|---|---|---|---|---|---|");
  for (const d of Object.values(design)) if (d.kind === "column") L.push(`| ${d.name} | ${d.mark} | ${Math.round(d.b * 1000)}×${Math.round(d.h * 1000)} | ${fmt(d.N_max, 0)} | ${d.bars.n}Ø${d.bars.d} | ${d.bars.rho_pct} | Ø${d.stirrups.d}@${d.stirrups.s_end}/${d.stirrups.s_mid} | ${d.utilisation != null ? fmt(d.utilisation, 2) : "-"} | ${d.checks.map(chk).join("; ")} |`);
  L.push("", `## ${t("rep.beams")}`, "", `| ${t("th.member")} | ${t("th.mark")} | b×h | M+ / M-i / M-j kNm | V kN | ${t("dwg.bot")} | ${t("dwg.top")} i / j | ${t("th.stir")} | ${t("th.note")} |`, "|---|---|---|---|---|---|---|---|---|");
  for (const d of Object.values(design)) if (d.kind !== "column") L.push(`| ${d.name} | ${d.mark} | ${Math.round(d.b * 1000)}×${Math.round(d.h * 1000)} | ${fmt(d.M_sag, 0)} / ${fmt(d.M_hog_i, 0)} / ${fmt(d.M_hog_j, 0)} | ${fmt(d.V, 0)} | ${d.bars.bottom.n}Ø${d.bars.bottom.d} | ${d.bars.top_i.n}Ø${d.bars.top_i.d} / ${d.bars.top_j.n}Ø${d.bars.top_j.d} | Ø${d.stirrups.d}@${d.stirrups.s_end}/${d.stirrups.s_mid} | ${d.checks.map(chk).join("; ")} |`);
  L.push("", "> " + t("app.disclaimer"));
  return L.join("\n") + "\n";
}
let DL = null;
async function exportZip() {
  const dwg = drawing(), n = fname(), dxf = DWG.toDXF(dwg);
  const files = [{ name: n + ".dxf", data: dxf }, { name: n + "_drawings.svg", data: DWG.toSVG(dwg.placed, { standalone: true }) }, { name: n + "_freecad.FCMacro", data: macroText() }, { name: n + "_design.json", data: JSON.stringify(designPayload(), null, 1) }, { name: n + "_report.md", data: reportMd() }, { name: "README.txt", data: t("ex.readme") }];
  await save(n + "_dxf_freecad.zip", DWG.zip(files), "dlStatus", dxf);
}
async function save(filename, data, statusId, fallbackText) {
  if (!DL) { showFallback(typeof data === "string" ? data : fallbackText || ""); setStatus(statusId, "ex.noDl"); return; }
  try { await DL.save({ filename, data }); setStatus(statusId, "ex.saved", { f: filename }); }
  catch (e) { if (e && e.code === "declined") setStatus(statusId, "ex.declined"); else { showFallback(typeof data === "string" ? data : fallbackText || ""); setStatus(statusId, "ex.failDl", { c: (e && e.code) || "error" }, true); } }
}
function showFallback(text) { const f = $("fallbackText"); f.value = text; f.hidden = false; }
async function copyText(text, statusId) {
  try { await navigator.clipboard.writeText(text); setStatus(statusId, "ex.copied"); }
  catch { showFallback(text); const f = $("fallbackText"); f.focus(); f.select(); setStatus(statusId, "ex.copyFail"); }
}

// ---------------------------------------------------------------- unified input
let SAMPLE_FN = null, DICT = null, photos = [], aiCtl = null, dictBase = "";
function renderThumbs() {
  $("thumbs").replaceChildren(...photos.map((f, k) => {
    const fig = el("figure"), img = el("img"); img.alt = t("in.img", { n: k + 1 }); img.src = URL.createObjectURL(f);
    const x = el("button", "×"); x.type = "button"; x.setAttribute("aria-label", t("in.rm", { n: k + 1 })); x.addEventListener("click", () => { photos.splice(k, 1); renderThumbs(); });
    fig.append(img, x); return fig;
  }));
  $("btnAI").disabled = !SAMPLE_FN || (!photos.length && !$("prompt").value.trim());
}
function addFiles(files) { const max = (state.imgLimits && state.imgLimits.maxCount) || 4; for (const f of files) if (f.type.startsWith("image/") && photos.length < max) photos.push(f); renderThumbs(); }
function scaleChoice() { const v = document.querySelector("input[name=scale]:checked").value; return v === "auto" ? 0 : v === "custom" ? Math.min(Math.max(+$("scaleCustom").value || 1, 1), 500) : +v; }
function currentModelBrief() {
  if (!state.cfgUsed || state.isExample) return "";
  const c = state.cfgUsed, sp = a => a.slice(1).map((v, i) => +(v - a[i]).toFixed(3)), mm = s => ({ b: Math.round(s.b * 1000), h: Math.round(s.h * 1000) });
  if (c.type === "free") return JSON.stringify({ template: state.base.template || "free3d", params: state.base.tplParams || null, nodes: c.nodes.length <= 120 ? c.nodes : c.nodes.length + " nodes", members: c.members.length <= 200 ? c.members.map(m => [m.i, m.j, m.role, Math.round(m.b * 1000), Math.round(m.h * 1000)]) : c.members.length + " members" });
  return JSON.stringify({ template: state.base.template || "custom", params: state.base.tplParams || null, x_spans: sp(c.grid.x), y_spans: sp(c.grid.y), storey_heights: sp(c.grid.levels), column: mm(c.sections.column), beam_x: mm(c.sections.beam_x), beam_y: mm(c.sections.beam_y), omit: c.omit });
}
const LANG_NAME = { zh: "Simplified Chinese", en: "English", fr: "French" };

// ---- deterministic size rule: longest of length / width / height >= 10 m; when scaled, whole metres
function sizeRule(b, roundToMetre) {
  const sum = a => a.reduce((s, v) => s + v, 0), dims = () => [sum(b.spans.x), sum(b.spans.y), sum(b.spans.h)];
  const L0 = Math.max(...dims()); let k = 1;
  if (L0 < 10) { k = 10 / L0; roundToMetre = true; }
  if (roundToMetre) {
    b.spans.x = b.spans.x.map(v => Math.max(1, Math.round(v * k)));
    b.spans.y = b.spans.y.map(v => Math.max(1, Math.round(v * k)));
    b.spans.h = b.spans.h.map(v => Math.max(3, Math.round(v * k)));
    let guard = 0;
    while (Math.max(...dims()) < 10 && guard++ < 50) {      // rounding fell short: lengthen the largest span of the longest direction
      const d = dims(), key = ["x", "y", "h"][d.indexOf(Math.max(...d))], arr = b.spans[key];
      arr[arr.indexOf(Math.max(...arr))] += 1;
    }
  }
  const L = Math.max(...dims());
  return { k, L, rounded: !!roundToMetre, note: t("size.note", { l: fmt(L, 1) }) + (roundToMetre ? t("size.scaled", { k: fmt(k, 2) }) : "") };
}

function sizeRuleFree(b, roundToMetre) {
  const M = b.model, ext = a => Math.max(...M.nodes.map(n => n[a])) - Math.min(...M.nodes.map(n => n[a]));
  const L0 = Math.max(ext(1), ext(2), ext(3)); let k = 1;
  if (L0 < 10) { k = 10 / Math.max(L0, 1e-6); roundToMetre = true; }
  if (k !== 1 || roundToMetre) {
    const q = v => roundToMetre ? Math.round(v * k) : +(v * k).toFixed(3), seen = {}, alias = {};
    const nodes = [];
    for (const [id, x, y, z] of M.nodes) { const c = [q(x), q(y), q(z)], key = c.join(","); if (seen[key]) alias[id] = seen[key]; else { seen[key] = id; alias[id] = id; nodes.push([id, ...c]); } }
    M.nodes = nodes; const A = id => alias[id] || id;
    M.members = M.members.map(m => Object.assign({}, m, { i: A(m.i), j: A(m.j) })).filter(m => m.i !== m.j);
    M.panels = (M.panels || []).map(p => ({ ...p, nodes: [...new Set(p.nodes.map(A))] })).filter(p => p.nodes.length >= 3);
    M.supports = (M.supports || []).map(([id, ty]) => [A(id), ty]);
  }
  const L = Math.max(ext(1), ext(2), ext(3));
  return { k, L, note: t("size.note", { l: fmt(L, 1) }) + (roundToMetre ? t("size.scaled", { k: fmt(k, 2) }) : "") };
}
// ---- templates
function applyTemplate(id, params, aiNotes) {
  const b = TPL.generate(id, params, LANG);
  const sz = b.type === "free" ? sizeRuleFree(b, false) : sizeRule(b, false);
  b.aiNotes = aiNotes || []; b.sizeNote = sz.note;
  b.assumptions = b.assumptions.concat(b.aiNotes, [sz.note]);
  state.base = b; state.isExample = false; state.fitted = false; state.selected = null;
  $("tplSel").value = id; writeForm(b); renderTplParams(); runNow();
}
function renderTplSelect() {
  const sel = $("tplSel"), cur = sel.value || "auto";
  sel.replaceChildren(new Option(TPL.NAME.auto[LANG], "auto"), ...TPL.ORDER.map(([g, ids]) => { const og = document.createElement("optgroup"); og.label = TPL.GROUP[g][LANG]; ids.forEach(id => og.append(new Option(TPL.NAME[id][LANG], id))); return og; }));
  sel.value = cur;
}
function renderTplParams() {
  const id = state.base.template, card = $("tplCard");
  if (!id || !TPL.T[id]) { card.hidden = true; return; }
  card.hidden = false; $("tplName").textContent = TPL.NAME[id][LANG];
  const p = state.base.tplParams, box = $("tplFields");
  box.replaceChildren(...Object.keys(TPL.T[id].params).map(k => {
    const f = el("div", null, "field" + (Array.isArray(p[k]) && !["col", "beam_x", "beam_y", "beam_main", "arch", "leg"].includes(k) ? " full" : "")), lab = el("label", TPL.PL[k][LANG]), inp = el("input");
    inp.id = "tp_" + k; lab.htmlFor = inp.id; inp.dataset.key = k;
    if (["col", "beam_x", "beam_y", "beam_main", "arch", "leg"].includes(k)) { inp.type = "text"; inp.value = `${p[k][0]}×${p[k][1]}`; }
    else if (Array.isArray(p[k])) { inp.type = "text"; inp.value = TPL.fmtList(p[k]); }
    else { inp.type = "number"; inp.step = k === "ag" ? "0.01" : "any"; inp.value = p[k]; }
    inp.addEventListener("input", () => { clearTimeout(state.tplTimer); state.tplTimer = setTimeout(() => applyTemplate(id, readTplParams(), state.base.aiNotes), 400); });
    f.append(lab, inp); return f;
  }));
}
function readTplParams() { const o = {}; document.querySelectorAll("#tplFields input").forEach(i => { o[i.dataset.key] = i.value; }); return o; }

// ---- two-stage recognition: (1) read the material literally, (2) map it onto a template; then deterministic generation
function promptRead(text, nImg) {
  return `You are reading engineering material for a structural model. Do NOT design anything yet; only read and extract.
MATERIAL: ${nImg} image(s): photos, construction drawings (plans, elevations, sections) or hand sketches.${text ? " User text (typed or dictated, any language): «" + text.replace(/[«»]/g, "") + "»." : ""}
STRUCTURE TYPES (id: recognition cues):
${Object.entries(TPL.T).map(([id, t]) => `- ${id}: ${t.cues}`).join("\n")}
- custom: furniture, objects or forms that match none of the above

Extract exhaustively and literally:
1. candidates: the 3 most likely type ids, each with a probability and the visible evidence.
2. texts: every legible text exactly as written (axis labels such as 1 2 3 / A B C, dimension strings such as 6000, 7200, 3×8000, elevation marks such as ±0.000 or +13.700, titles, scale notes) and what each refers to.
3. counts: storeys, bays along the long side, bays across, piers, spans, generating units, cranes.
4. dimensions: {item, value_m, source: "written" | "measured" | "estimated", basis}. Prefer written values; convert mm to m.
5. features: visible structural or plant components (turbine hall, boiler house, chimney, cooling tower, containment dome, crane, bunker bay, deck, piers, bearings, abutments, cantilevers, openings, roof type…).
6. scale_refs: objects used for scale (door 2.1 m, person 1.7 m, car 4.5 m, truck, rail car, traffic lane 3.5 m…).
7. kind: photo | drawing | sketch; is_building; object (what it is); real_size_m when it is not a building.
Reply with ONE JSON object only, written in ${LANG_NAME[LANG]} for free text:
{"candidates":[{"id":"","p":0.0,"why":""}],"texts":[{"text":"","meaning":""}],"counts":{},"dimensions":[{"item":"","value_m":0,"source":"written","basis":""}],"features":[""],"scale_refs":[""],"kind":"photo","is_building":true,"object":"","real_size_m":""}`;
}
function promptMap(text, reading, scale, forced) {
  const cur = currentModelBrief();
  return `You are a structural engineer turning a reading of the user's input into model parameters. Use only the reading and the user's text.
READING: ${reading ? JSON.stringify(reading) : "none (text only)"}
USER TEXT: ${text ? "«" + text.replace(/[«»]/g, "") + "»" : "none"}
${forced ? "FORCED TEMPLATE: " + forced + " (use it unless the input clearly asks for something else)" : ""}
${cur ? "CURRENT MODEL (if the user asks for a change such as 'add a storey' or 'spans 6 m', modify it; otherwise start a new one): " + cur : ""}
TEMPLATES (id: cues. Parameters with their defaults; lists in metres, sections b×h in mm):
${TPL.catalogue()}

RULES
- Pick the template whose cues fit best. Use "custom" only when no template fits (furniture, objects, unusual forms).
- Fill template parameters: written dimensions first and exactly; then counts × a typical module; then the template defaults. Give spans as full lists.
- Overall size: the longest of length, width and height must be at least 10 m. Objects, furniture and sketches of objects are scaled up${scale ? " by EXACTLY ×" + scale : " automatically"}, and every span and storey height is then rounded to whole metres.
- Eurocode is used; do not choose a design code.
- For "free3d" (structures that are not orthogonal grids: inclined legs, arches, curved or radial plans, towers, irregular shapes, objects with slanted parts) give the members directly in "free": nodes [[id,x,y,z]] in metres (z up, ground at 0), members [[i,j,role,b_mm,h_mm]] with role "beam" | "column" | "auto", panels [[node ids around a floor or deck]], supports [[id,"fixed"|"pinned"]] (default: all ground nodes fixed). At most 400 nodes and 800 members; every member must reach a support through other members.
- For "custom" fill: x_spans, y_spans, storey_heights (m), column/beam_x/beam_y {b,h} (mm), slab_mm, omit_columns / omit_beams_x / omit_beams_y / omit_panels as [ix,iy,iz] (column C{ix}_{iy}_{iz} sits below level iz), live_kPa, roof_live_kPa, facade_kN_m, is_building, scale_factor.
Reply with ONE JSON object only; "assumptions" in ${LANG_NAME[LANG]}:
{"template":"id","params":{},"custom":null,"free":null,"confidence":"low|medium|high","assumptions":["one short sentence each: what was read, which values were written vs estimated, scale factor"]}`;
}
function renderReading(r) {
  const box = $("reading"); if (!r) { box.hidden = true; return; }
  box.hidden = false; const body = $("readingBody"); body.replaceChildren();
  const sec = (title, items) => { if (!items || !items.length) return; body.append(el("div", title, "rtitle")); const ul = el("ul", null, "assume"); items.slice(0, 40).forEach(x => ul.append(el("li", x))); body.append(ul); };
  sec(t("rd.cands"), (r.candidates || []).map(c => `${TPL.NAME[c.id] ? TPL.NAME[c.id][LANG] : String(c.id)} · ${Math.round((+c.p || 0) * 100)}% · ${String(c.why || "").slice(0, 160)}`));
  sec(t("rd.texts"), (r.texts || []).map(x => `${String(x.text).slice(0, 60)} → ${String(x.meaning || "").slice(0, 100)}`));
  sec(t("rd.dims"), (r.dimensions || []).map(x => `${String(x.item).slice(0, 60)}: ${fmt(+x.value_m, 2)} m (${t("rd.src." + (["written", "measured", "estimated"].includes(x.source) ? x.source : "estimated"))})`));
  sec(t("rd.feats"), (r.features || []).map(x => String(x).slice(0, 80)));
}
function applyFreeModel(f, notes, reading) {
  const num = v => isFinite(+v) ? +v : NaN;
  const nodes = (Array.isArray(f.nodes) ? f.nodes : []).slice(0, 400).filter(n => Array.isArray(n) && n.length >= 4 && [1, 2, 3].every(k => isFinite(num(n[k])))).map(n => [String(n[0]), num(n[1]), num(n[2]), num(n[3])]);
  const ids = new Set(nodes.map(n => n[0]));
  const sec = v => Math.round(Math.min(Math.max(num(v) || 400, 150), 5000) / 50) * 50 / 1000;
  const members = (Array.isArray(f.members) ? f.members : []).slice(0, 800).filter(m => Array.isArray(m) && ids.has(String(m[0])) && ids.has(String(m[1]))).map((m, k) => ({ id: "M" + (k + 1), i: String(m[0]), j: String(m[1]), role: ["beam", "column"].includes(m[2]) ? m[2] : "auto", b: sec(m[3]), h: sec(m[4] || m[3]) }));
  if (nodes.length < 2 || !members.length) throw { key: "ai.empty" };
  const panels = (Array.isArray(f.panels) ? f.panels : []).filter(p => Array.isArray(p) && p.length >= 3 && p.every(k => ids.has(String(k)))).slice(0, 400).map(p => ({ nodes: p.map(String) }));
  const supports = (Array.isArray(f.supports) ? f.supports : []).filter(s => Array.isArray(s) && ids.has(String(s[0]))).map(s => [String(s[0]), s[1] === "pinned" ? "pinned" : "fixed"]);
  const b0 = state.base, b = {
    type: "free", template: null, project: t("ai.freeName"), code: null, model: { nodes, members, panels, supports },
    sections: b0.sections, slab: { thickness: 0.2 }, omit: [], omit_panels: [], member_overrides: {},
    loads: { finishes_kPa: 1.5, roof_finishes_kPa: 2.0, live_kPa: 3, roof_live_kPa: 1, facade_line_kN_m: 0 }, lateral: Object.assign({}, b0.lateral), aiNotes: notes || []
  };
  const scaled = (reading && reading.is_building === false) || scaleChoice() > 1;
  const sz = sizeRuleFree(b, scaled); b.sizeNote = sz.note; b.assumptions = b.aiNotes.concat([sz.note]);
  state.base = b; state.isExample = false; state.fitted = false; state.selected = null;
  $("tplSel").value = "free3d"; writeForm(b); renderTplParams(); runNow();
}
function applyFree(o, notes) {
  const c = o || {}, nums = (a, lo, hi, max) => Array.isArray(a) ? a.map(Number).filter(v => isFinite(v) && v > 0).map(v => Math.min(Math.max(+v.toFixed(2), lo), hi)).slice(0, max) : [];
  const xs = nums(c.x_spans, 0.01, 60, 30), ys = nums(c.y_spans, 0.01, 60, 12), hs = nums(c.storey_heights, 0.01, 60, 20);   // raw proportions; limits applied after scaling
  if (!xs.length || !ys.length || !hs.length) throw { key: "ai.empty" };
  const idx3 = a => Array.isArray(a) ? a.filter(q => Array.isArray(q) && q.length === 3 && q.every(v => Number.isInteger(+v) && +v >= 0)).map(q => q.map(Number)).slice(0, 400) : [];
  const omit = [...idx3(c.omit_columns).filter(q => q[2] >= 1).map(q => `C${q[0]}_${q[1]}_${q[2]}`), ...idx3(c.omit_beams_x).map(q => `BX${q[0]}_${q[1]}_${q[2]}`), ...idx3(c.omit_beams_y).map(q => `BY${q[0]}_${q[1]}_${q[2]}`)];
  const sec = (s, def) => s && isFinite(+s.b) && isFinite(+s.h) ? { b: Math.round(Math.min(Math.max(+s.b, 200), 4000) / 50) * 50 / 1000, h: Math.round(Math.min(Math.max(+s.h, 200), 5000) / 50) * 50 / 1000 } : def;
  const num = (v, def, lo, hi) => v !== null && v !== "" && v !== undefined && isFinite(+v) ? Math.min(Math.max(+v, lo), hi) : def;
  const b0 = state.base;
  const b = {
    template: null, project: t("ai.freeName"), code: null,
    spans: { x: xs, y: ys, h: hs },
    sections: { column: sec(c.column, b0.sections.column), beam_x: sec(c.beam_x, b0.sections.beam_x), beam_y: sec(c.beam_y, b0.sections.beam_y) },
    slab: { thickness: num(c.slab_mm, 150, 100, 600) / 1000 }, omit, omit_panels: idx3(c.omit_panels), member_overrides: {},
    loads: { finishes_kPa: 1.5, roof_finishes_kPa: 2.0, live_kPa: num(c.live_kPa, 2.5, 0, 50), roof_live_kPa: num(c.roof_live_kPa, 1, 0, 20), facade_line_kN_m: num(c.facade_kN_m, 8, 0, 80) },
    lateral: Object.assign({}, b0.lateral), aiNotes: notes || []
  };
  const scaled = c.is_building === false || (+c.scale_factor || 1) > 1 || scaleChoice() > 1;
  const sz = sizeRule(b, scaled); b.sizeNote = sz.note;
  b.spans.x = b.spans.x.map(v => Math.min(Math.max(v, 1), 60)); b.spans.y = b.spans.y.map(v => Math.min(Math.max(v, 1), 60)); b.spans.h = b.spans.h.map(v => Math.min(Math.max(v, 2.4), 60));
  b.assumptions = b.aiNotes.concat([sz.note]);
  state.base = b; state.isExample = false; state.fitted = false; state.selected = null;
  $("tplSel").value = "custom"; writeForm(b); renderTplParams();
  if (!runNow() && (omit.length || b.omit_panels.length)) { b.omit = []; b.omit_panels = []; b.assumptions.push(t("ai.restored")); writeForm(b); runNow(); }
}
async function runAI() {
  const text = $("prompt").value.trim().slice(0, 1500);
  if (!SAMPLE_FN || (!photos.length && !text)) return;
  aiCtl = new AbortController(); $("btnAI").disabled = true; $("btnStop").hidden = false;
  const forced = $("tplSel").value !== "auto" ? $("tplSel").value : null;
  try {
    let reading = null;
    if (photos.length) {
      setStatus("aiStatus", "ai.read");
      reading = await SAMPLE_FN.json(promptRead(text, photos.length), { images: photos, signal: aiCtl.signal, onText: ({ text: tx }) => setStatus("aiStatus", "ai.readP", { n: tx.length }) });
      renderReading(reading);
    } else renderReading(null);
    setStatus("aiStatus", "ai.map");
    const o = await SAMPLE_FN.json(promptMap(text, reading, scaleChoice(), forced), { signal: aiCtl.signal, onText: ({ text: tx }) => setStatus("aiStatus", "ai.mapP", { n: tx.length }) });
    const notes = [];
    if (reading && reading.object) notes.push(t("ai.object", { o: String(reading.object).slice(0, 60), k: t("ai.kind." + (["photo", "sketch", "drawing"].includes(reading.kind) ? reading.kind : "photo")) }) + (reading.is_building === false && reading.real_size_m ? t("ai.real", { s: String(reading.real_size_m).slice(0, 40) }) : ""));
    notes.push(...(Array.isArray(o && o.assumptions) ? o.assumptions : []).map(a => String(a).slice(0, 240)).slice(0, 10));
    notes.push(t("ai.conf", { c: t("ai.c." + (["low", "medium", "high"].includes(o && o.confidence) ? o.confidence : "none")) }));
    const id = o && TPL.T[o.template] ? o.template : null;
    if (o && o.template === "free3d" && o.free) applyFreeModel(o.free, notes, reading);
    else if (id) { notes.unshift(t("ai.tplUsed", { n: TPL.NAME[id][LANG] })); applyTemplate(id, o.params || {}, notes); }
    else applyFree((o && (o.custom || o.params)) || o, notes);
    setStatus("aiStatus", "ai.done"); setStep("fe");
  } catch (e) {
    const code = e && e.code, known = ["cancelled", "not_granted", "rate_limited", "image_rejected", "images_unavailable", "invalid_json", "refused", "session_expired"];
    if (e && e.key) setStatus("aiStatus", e.key, null, true); else setStatus("aiStatus", known.includes(code) ? "ai.e." + code : "ai.e.other", null, code !== "cancelled");
    if (code === "not_granted" || code === "sampling_disabled") SAMPLE_FN = null;
  } finally { $("btnStop").hidden = true; aiCtl = null; renderThumbs(); }
}
function toggleMic() {
  if (!DICT) return;
  const btn = $("btnMic");
  if (btn.getAttribute("aria-pressed") === "true") { DICT.stop().catch(() => {}); return; }
  dictBase = $("prompt").value ? $("prompt").value.replace(/\s*$/, " ") : "";
  DICT.start({ language: LANG }).catch(e => {
    if (e && e.code === "unavailable") DICT.start().catch(() => {});
    else if (e && e.code === "not_granted") { btn.hidden = true; setStatus("aiStatus", "ai.micDenied"); }
  });
}

// ---------------------------------------------------------------- wire
function wire() {
  document.querySelectorAll("input[name=lang]").forEach(r => r.addEventListener("change", () => {
    LANG = r.value; try { localStorage.setItem("rcLang", LANG); } catch {}
    applyI18n(); renderTplSelect(); if (state.isExample) { state.base.project = SAMPLE.project; $("proj").value = projName(state.base); }
    if (state.base.template) { const g = TPL.generate(state.base.template, state.base.tplParams, LANG); state.base.assumptions = g.assumptions.concat(state.base.aiNotes || [], [state.base.sizeNote ? state.base.sizeNote : ""]).filter(Boolean); renderTplParams(); }
    renderAssumptions(); if (state.result) { state.dwgCache = null; runNow(); }
  }));
  $("btnCam").addEventListener("click", () => $("fileCam").click());
  $("btnPick").addEventListener("click", () => $("filePick").click());
  for (const id of ["fileCam", "filePick"]) $(id).addEventListener("change", e => { addFiles(e.target.files); e.target.value = ""; });
  const drop = $("drop");
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("drag"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("drag"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("drag"); addFiles(e.dataTransfer.files); });
  document.addEventListener("paste", e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) addFiles(fs); });
  $("prompt").addEventListener("input", renderThumbs);
  $("prompt").addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runAI(); } });
  $("btnAI").addEventListener("click", runAI);
  // choosing a template loads its default parametric model at once; "auto" and "custom" leave the choice to recognition
  $("tplSel").addEventListener("change", e => { const id = e.target.value; if (!["auto", "custom", "free3d"].includes(id)) applyTemplate(id, {}, []); });
  $("tplReset").addEventListener("click", () => { const id = state.base.template; if (id) applyTemplate(id, {}, state.base.aiNotes); });
  $("btnStop").addEventListener("click", () => aiCtl && aiCtl.abort());
  $("btnMic").addEventListener("click", toggleMic);
  $("scaleCustom").addEventListener("focus", () => { document.querySelector("input[name=scale][value=custom]").checked = true; });
  $("code").addEventListener("change", () => { fillMatSelects($("code").value); scheduleRun(); });
  document.querySelectorAll("input[name=lat]").forEach(r => r.addEventListener("change", () => { syncLatUI(); scheduleRun(); }));
  document.querySelectorAll(".rail .card:not(#inputCard) input, .rail .card:not(#inputCard) select").forEach(x => x.addEventListener(x.type === "text" || x.type === "number" ? "input" : "change", scheduleRun));
  document.querySelectorAll(".steptabs button").forEach(b => b.addEventListener("click", () => setStep(b.dataset.step)));
  document.querySelectorAll(".flowstep").forEach(b => b.addEventListener("click", () => {
    if (b.dataset.go === "input") { $("inputCard").scrollIntoView({ behavior: "smooth", block: "start" }); $("prompt").focus({ preventScroll: true }); }
    else { setStep(b.dataset.go); $("viewer").scrollIntoView({ behavior: "smooth", block: "start" }); }
  }));
  document.querySelectorAll("input[name=diag]").forEach(r => r.addEventListener("change", () => { state.diag = r.value; buildScene(); if (state.sub.fe === "frame") renderPane(); }));
  $("comboSel").addEventListener("change", e => { state.combo = e.target.value; state.comboAuto = false; buildScene(); renderPane(); });
  $("dscale").addEventListener("input", e => { state.dscale = +e.target.value; buildScene(); });
  $("vFit").addEventListener("click", fitView); $("vFocus").addEventListener("click", focusSel);
  $("vRebar").addEventListener("click", e => { V.showAll = !V.showAll; e.currentTarget.setAttribute("aria-pressed", String(V.showAll)); buildScene(); });
  $("vSlab").addEventListener("click", e => { V.showSlab = !V.showSlab; e.currentTarget.setAttribute("aria-pressed", String(V.showSlab)); if (V.slabs) { V.slabs.visible = V.showSlab; V.dirty = true; } });
  $("vDims").addEventListener("click", e => { V.showDims = !V.showDims; e.currentTarget.setAttribute("aria-pressed", String(V.showDims)); buildScene(); });
}
function boot() {
  let saved = null; try { saved = localStorage.getItem("rcLang"); } catch {}
  const nav = (navigator.language || "en").toLowerCase();
  LANG = saved && I18N[saved] ? saved : nav.startsWith("zh") ? "zh" : nav.startsWith("fr") ? "fr" : "en";
  document.querySelector(`input[name=lang][value=${LANG}]`).checked = true;
  applyI18n(); renderTplSelect(); wire(); writeForm(state.base); initViewer();
  setStatus("aiStatus", "ai.idle");
  runNow(); setStep("fe");
  if (window.claude && claude.use) {
    claude.use("sample").then(async s => {
      if (!s) { setStatus("aiStatus", "ai.noClaude"); return; }
      const lim = await s.limits().catch(() => null);
      SAMPLE_FN = s; state.imgLimits = lim && lim.images;
      if (!state.imgLimits) { $("btnCam").hidden = true; $("btnPick").hidden = true; setStatus("aiStatus", "ai.noImg"); }
      renderThumbs();
    });
    claude.use("downloads").then(d => { DL = d; });
    claude.use("dictation").then(d => {
      if (!d) return; DICT = d; $("btnMic").hidden = false;
      d.onPartial(({ text }) => { $("prompt").value = dictBase + text; });
      d.onFinal(({ text }) => { dictBase += text + " "; $("prompt").value = dictBase; renderThumbs(); });
      d.onState(({ state: s }) => { $("btnMic").setAttribute("aria-pressed", String(s === "listening" || s === "starting")); if (s === "idle") { $("prompt").value = dictBase.trim(); renderThumbs(); } });
    });
  } else setStatus("aiStatus", "ai.noClaude");
  renderThumbs();
}
boot();
