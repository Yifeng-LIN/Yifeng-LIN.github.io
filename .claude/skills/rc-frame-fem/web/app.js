// ===== UI =====
const $ = id => document.getElementById(id);
const fmt = (v, d = 1) => (v == null || !isFinite(v)) ? "–" : (+v).toFixed(d);
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const SAMPLE = {
  project: "示例：三层框架住宅", code: "EC2", concrete: "C30/37", steel: "B500B",
  spans: { x: [4.5, 4.5, 4.0], y: [5.0, 4.0], h: [3.3, 3.0, 3.0] },
  sections: { column: { b: 0.4, h: 0.4 }, beam_x: { b: 0.3, h: 0.5 }, beam_y: { b: 0.3, h: 0.55 } },
  slab: { thickness: 0.18 }, omit: [], omit_panels: [],
  loads: { finishes_kPa: 1.5, roof_finishes_kPa: 2.5, live_kPa: 2.0, roof_live_kPa: 1.0, facade_line_kN_m: 8 },
  lateral: { type: "seismic", ag_g: 0.15, q: 3.9, alpha_max: 0.08, q_kPa: 0.8, Cf: 1.3 },
  assumptions: ["示例数据：拍照或选图后点击“识别并建模”替换为你的建筑"]
};
let state = { base: JSON.parse(JSON.stringify(SAMPLE)), result: null, cfgUsed: null, selected: null, line: null, isExample: true };

const CONC = { EC2: ["C20/25", "C25/30", "C30/37", "C35/45", "C40/50", "C45/55", "C50/60"], GB50010: ["C25", "C30", "C35", "C40", "C45", "C50"] };
const STEEL = { EC2: ["B500A", "B500B", "B500C"], GB50010: ["HRB400", "HRB500"] };

function fillMatSelects(code, conc, steel) {
  const cs = $("conc"), ss = $("steel");
  cs.replaceChildren(...CONC[code].map(v => new Option(v, v)));
  ss.replaceChildren(...STEEL[code].map(v => new Option(v, v)));
  cs.value = CONC[code].includes(conc) ? conc : (code === "EC2" ? "C30/37" : "C30");
  ss.value = STEEL[code].includes(steel) ? steel : (code === "EC2" ? "B500B" : "HRB400");
  document.querySelectorAll("[data-ec]").forEach(e => e.hidden = code !== "EC2");
  document.querySelectorAll("[data-gb]").forEach(e => e.hidden = code === "EC2");
}
const list = s => String(s).split(/[,，\s]+/).map(Number).filter(v => isFinite(v) && v > 0);
const bxh = (s, def) => { const m = String(s).match(/(\d+(?:\.\d+)?)\s*[x×*X]\s*(\d+(?:\.\d+)?)/); if (!m) return def; return { b: +m[1] / 1000, h: +m[2] / 1000 }; };
const sbxh = o => `${Math.round(o.b * 1000)}×${Math.round(o.h * 1000)}`;

function writeForm(b) {
  $("proj").value = b.project || "";
  $("spx").value = b.spans.x.join(", "); $("spy").value = b.spans.y.join(", "); $("sth").value = b.spans.h.join(", ");
  $("colb").value = sbxh(b.sections.column); $("bxs").value = sbxh(b.sections.beam_x); $("bys").value = sbxh(b.sections.beam_y);
  $("slab").value = Math.round((b.slab.thickness || 0.15) * 1000);
  $("omit").value = (b.omit || []).join(", ");
  $("code").value = b.code; fillMatSelects(b.code, b.concrete, b.steel);
  const L = b.loads; $("fin").value = L.finishes_kPa; $("live").value = L.live_kPa; $("rfin").value = L.roof_finishes_kPa; $("rlive").value = L.roof_live_kPa; $("fac").value = L.facade_line_kN_m;
  const la = b.lateral; document.querySelector(`input[name=lat][value=${la.type || "seismic"}]`).checked = true;
  $("ag").value = la.ag_g ?? 0.1; $("qf").value = la.q ?? 3.9; $("amax").value = String(la.alpha_max ?? 0.08); $("wq").value = la.q_kPa ?? 0.8; $("wcf").value = la.Cf ?? 1.3;
  syncLatUI();
  const ul = $("assume"); ul.replaceChildren(...(b.assumptions || []).map(a => { const li = document.createElement("li"); li.textContent = a; return li; }));
  $("exampleTag").hidden = !state.isExample;
}
function syncLatUI() {
  const t = document.querySelector("input[name=lat]:checked").value;
  $("seisBox").hidden = t !== "seismic"; $("windBox").hidden = t !== "wind"; $("dirBox").hidden = t === "none";
}
function readForm() {
  const sx = list($("spx").value), sy = list($("spy").value), sh = list($("sth").value);
  if (!sx.length || !sy.length || !sh.length) throw new Error("跨度和层高至少各填一个正数。");
  if (sx.length > 12 || sy.length > 12 || sh.length > 20) throw new Error("模型过大：每向最多 12 跨、20 层。");
  const cum = a => a.reduce((o, v) => (o.push(+(o[o.length - 1] + v).toFixed(4)), o), [0]);
  const code = $("code").value, latType = document.querySelector("input[name=lat]:checked").value;
  const dirs = []; if ($("dx").checked) dirs.push("x"); if ($("dy").checked) dirs.push("y");
  const cfg = {
    project: $("proj").value.trim() || "RC frame", code, concrete: $("conc").value, steel: $("steel").value,
    grid: { x: cum(sx), y: cum(sy), levels: cum(sh) },
    sections: { column: bxh($("colb").value, { b: .4, h: .4 }), beam_x: bxh($("bxs").value, { b: .3, h: .5 }), beam_y: bxh($("bys").value, { b: .3, h: .5 }) },
    omit: $("omit").value.split(/[,，\s]+/).map(v => v.trim().toUpperCase()).filter(v => /^(C|BX|BY)\d+_\d+_\d+$/.test(v)),
    slab: { thickness: (+$("slab").value || 150) / 1000, omit_panels: state.base.omit_panels || [] },
    loads: { finishes_kPa: +$("fin").value, live_kPa: +$("live").value, roof_finishes_kPa: +$("rfin").value, roof_live_kPa: +$("rlive").value, facade_line_kN_m: +$("fac").value },
    lateral: { type: latType, directions: dirs, ag_g: +$("ag").value, q: +$("qf").value, S: 1.2, alpha_max: +$("amax").value, q_kPa: +$("wq").value, Cf: +$("wcf").value },
    options: { cracked: true, gravity: $("grav").checked },
    assumptions: state.base.assumptions || []
  };
  const spans = { x: sx, y: sy, h: sh };
  return { cfg, opts: { gravity: $("grav").checked, lateral: latType === "none" || !dirs.length ? "none" : latType, dirs, autoSize: $("auto").checked ? 4 : 0 }, spans };
}

let runTimer = null;
function scheduleRun() { clearTimeout(runTimer); runTimer = setTimeout(runNow, 250); }
function runNow() {
  const st = $("runStatus"); st.classList.remove("err");
  try {
    const { cfg, opts } = readForm();
    if (!opts.gravity && opts.lateral === "none") throw new Error("重力与横向力都关闭了，没有可计算的荷载。");
    const t0 = performance.now();
    const work = JSON.parse(JSON.stringify(cfg));
    const out = RC.run(work, opts);
    const fails = Object.values(out.design).filter(d => !d.ok).length;
    const grown = Object.keys(work.member_overrides || {}).length;
    state.result = out; state.cfgUsed = work; state.opts = opts;
    if (!state.selected || !out.design[state.selected]) state.selected = pickDefault(out.design);
    st.textContent = `已计算 ${Object.keys(out.design).length} 个构件，用时 ${Math.round(performance.now() - t0)} ms` + (out.fr.dropped.length ? `；${out.fr.dropped.length} 个悬空构件未落地已忽略` : "") + (grown ? `；自动加大了 ${grown} 个构件截面` : "") + (fails ? `；仍有 ${fails} 个不满足` : "");
    renderAll();
  } catch (e) { st.textContent = e.message || String(e); st.classList.add("err"); }
}
function pickDefault(design) {
  const cols = Object.values(design).filter(d => d.kind === "column" && d.level === 1);
  cols.sort((a, b) => (b.utilisation || 0) - (a.utilisation || 0));
  return cols[0] ? cols[0].name : Object.keys(design)[0];
}

// ---------------------------------------------------------------- KPIs
function renderKPIs() {
  const { res, design } = state.result, meta = res.meta;
  const ds = Object.values(design), fails = ds.filter(d => !d.ok).length;
  let maxDrift = 0; for (const rows of Object.values(res.drift)) for (const r of rows) maxDrift = Math.max(maxDrift, r.ratio);
  const conc = ds.reduce((s, d) => s + d.b * d.h * (d.kind === "column" ? d.length : d.length), 0);
  const steel = ds.reduce((s, d) => s + (d.kind === "column" ? d.bars.As * d.length : (d.bars.bottom.As + d.bars.top_cont.As) * d.length) / 1e6 * 7850, 0);
  const items = [
    [meta.latInfo && meta.latInfo.V ? fmt(meta.latInfo.V, 0) + " kN" : meta.lateral === "wind" ? "风" : "—", meta.lateral === "seismic" ? `底部剪力 Cs=${fmt(meta.latInfo.Cs, 3)}` : meta.lateral === "wind" ? "风荷载工况" : "未计横向力"],
    [maxDrift ? "1/" + Math.round(1 / maxDrift) : "—", "最大层间位移角 (SLS)"],
    [ds.length, `构件（${ds.filter(d => d.kind === "column").length} 柱 / ${ds.filter(d => d.kind !== "column").length} 梁）`],
    [fails, fails ? "不满足" : "全部满足", fails ? "bad" : "good"],
    [fmt(steel / 1000, 1) + " t", `纵筋（不含箍筋）· 梁柱混凝土 ${fmt(conc, 0)} m³`]
  ];
  $("kpis").replaceChildren(...items.map(([v, l, c]) => { const d = document.createElement("div"); d.className = "kpi" + (c ? " " + c : ""); const b = document.createElement("b"); b.textContent = v; const s = document.createElement("span"); s.textContent = l; d.append(b, s); return d; }));
}

// ---------------------------------------------------------------- 3D viewer
const V = { renderer: null, scene: null, camera: null, group: null, rebarAll: null, rebarSel: null, slabs: null, meshes: {}, target: new THREE.Vector3(), r: 30, th: -0.9, ph: 1.05, showAll: false, showSlab: true, dirty: true };
const toThree = p => new THREE.Vector3(p[0], p[2], -p[1]);
function initViewer() {
  const cv = $("cv");
  V.renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  V.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  V.scene = new THREE.Scene();
  V.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 2000);
  V.scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.85));
  const dl = new THREE.DirectionalLight(0xffffff, 0.55); dl.position.set(30, 50, 20); V.scene.add(dl);
  new ResizeObserver(() => { const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; V.renderer.setSize(w, h, false); V.camera.aspect = w / h; V.camera.updateProjectionMatrix(); V.dirty = true; }).observe(cv);
  // orbit
  const pts = new Map(); let lastPinch = 0, moved = 0, downPos = null, panMode = false;
  cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; downPos = [e.clientX, e.clientY]; panMode = e.shiftKey || e.button === 2; cv.style.cursor = "grabbing"; });
  cv.addEventListener("contextmenu", e => e.preventDefault());
  cv.addEventListener("pointermove", e => {
    if (!pts.has(e.pointerId)) return;
    const [px, py] = pts.get(e.pointerId), dx = e.clientX - px, dy = e.clientY - py;
    pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (lastPinch) { V.r = Math.min(Math.max(V.r * lastPinch / d, 1), 400); } lastPinch = d;
    } else if (panMode) {
      const s = V.r * 0.0016, right = new THREE.Vector3(), up = new THREE.Vector3();
      V.camera.matrix.extractBasis(right, up, new THREE.Vector3());
      V.target.addScaledVector(right, -dx * s).addScaledVector(up, dy * s);
    } else { V.th -= dx * 0.008; V.ph = Math.min(Math.max(V.ph - dy * 0.008, 0.08), Math.PI - 0.08); }
    V.dirty = true;
  });
  const up = e => { pts.delete(e.pointerId); if (pts.size < 2) lastPinch = 0; cv.style.cursor = "grab"; if (moved < 6 && downPos && e.type === "pointerup") pick(e); };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("wheel", e => { e.preventDefault(); V.r = Math.min(Math.max(V.r * Math.exp(e.deltaY * 0.0012), 1), 400); V.dirty = true; }, { passive: false });
  cv.addEventListener("dblclick", fitView);
  const loop = () => { if (V.dirty) { placeCamera(); V.renderer.render(V.scene, V.camera); V.dirty = false; } requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  new MutationObserver(() => { if (state.result) buildScene(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => state.result && buildScene());
}
function placeCamera() {
  const t = V.target, r = V.r;
  V.camera.position.set(t.x + r * Math.sin(V.ph) * Math.cos(V.th), t.y + r * Math.cos(V.ph), t.z + r * Math.sin(V.ph) * Math.sin(V.th));
  V.camera.lookAt(t);
}
function fitView() {
  const { fr } = state.result, xs = fr.xs, ys = fr.ys, zs = fr.zs;
  const c = [(xs[0] + xs[xs.length - 1]) / 2, (ys[0] + ys[ys.length - 1]) / 2, (zs[0] + zs[zs.length - 1]) / 2];
  V.target.copy(toThree(c));
  V.r = Math.hypot(xs[xs.length - 1] - xs[0], ys[ys.length - 1] - ys[0], zs[zs.length - 1] - zs[0]) * 1.35 + 2;
  V.th = -0.95; V.ph = 1.1; V.dirty = true;
}
function focusSel() {
  const d = state.result.design[state.selected]; if (!d) return;
  V.target.copy(toThree([(d.i[0] + d.j[0]) / 2, (d.i[1] + d.j[1]) / 2, (d.i[2] + d.j[2]) / 2]));
  V.r = Math.max(d.length * 1.6, 3); V.dirty = true;
}
function colorOf(name) { return new THREE.Color(css(name) || "#999"); }
function memberBox(d) {
  const { fr } = state.result;
  const colAt = (p) => { const n = Object.values(state.result.design).find(c => c.kind === "column" && Math.abs(c.i[0] - p[0]) < 1e-6 && Math.abs(c.i[1] - p[1]) < 1e-6); return n ? [n.b, n.h] : [0, 0]; };
  if (d.kind === "column") {
    const g = new THREE.BoxGeometry(d.b, d.length, d.h); const c = toThree([d.i[0], d.i[1], (d.i[2] + d.j[2]) / 2]); return [g, c, 0];
  }
  const ci = colAt(d.i), cj = colAt(d.j), ax = d.kind === "beam_x" ? 0 : 1;
  const a0 = d.i[ax] + (ax ? ci[1] : ci[0]) / 2, a1 = d.j[ax] - (ax ? cj[1] : cj[0]) / 2, Lc = Math.max(a1 - a0, 0.05);
  const mid = d.i.slice(); mid[ax] = (a0 + a1) / 2; mid[2] = d.i[2] - d.h / 2;
  const g = ax === 0 ? new THREE.BoxGeometry(Lc, d.h, d.b) : new THREE.BoxGeometry(d.b, d.h, Lc);
  return [g, toThree(mid), 0];
}
function buildScene() {
  const { fr, design } = state.result;
  if (V.group) V.scene.remove(V.group);
  V.group = new THREE.Group(); V.meshes = {};
  const sel = state.selected, conc = colorOf("--conc"), bad = colorOf("--bad"), selc = colorOf("--sel");
  for (const d of Object.values(design)) {
    const [g, c] = memberBox(d);
    const isSel = d.name === sel;
    const mat = new THREE.MeshStandardMaterial({ color: isSel ? selc : d.ok ? conc : bad, roughness: 0.9, metalness: 0, transparent: true, opacity: (V.showAll || isSel) ? 0.28 : 0.92 });
    const m = new THREE.Mesh(g, mat); m.position.copy(c); m.userData.name = d.name; V.group.add(m); V.meshes[d.name] = m;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: colorOf("--muted"), transparent: true, opacity: 0.35 }));
    edges.position.copy(c); V.group.add(edges);
  }
  // slabs
  V.slabs = new THREE.Group();
  const t = (state.cfgUsed.slab || {}).thickness || 0.15, slabMat = new THREE.MeshStandardMaterial({ color: colorOf("--slab"), transparent: true, opacity: 0.18, depthWrite: false });
  for (let iz = 1; iz < fr.zs.length; iz++) for (let iy = 0; iy < fr.ys.length - 1; iy++) for (let ix = 0; ix < fr.xs.length - 1; ix++) {
    if (fr.omitPanels.has(`${ix}_${iy}_${iz}`)) continue;
    const lx = fr.xs[ix + 1] - fr.xs[ix], ly = fr.ys[iy + 1] - fr.ys[iy];
    const m = new THREE.Mesh(new THREE.BoxGeometry(lx, t, ly), slabMat);
    m.position.copy(toThree([fr.xs[ix] + lx / 2, fr.ys[iy] + ly / 2, fr.zs[iz] - t / 2])); V.slabs.add(m);
  }
  V.slabs.visible = V.showSlab; V.group.add(V.slabs);
  // ground grid
  const span = Math.max(fr.xs[fr.xs.length - 1], fr.ys[fr.ys.length - 1]) + 6;
  const grid = new THREE.GridHelper(span * 2, Math.round(span * 2), colorOf("--line"), colorOf("--line"));
  grid.position.copy(toThree([fr.xs[fr.xs.length - 1] / 2, fr.ys[fr.ys.length - 1] / 2, fr.zs[0] - 0.01])); V.group.add(grid);
  // rebar
  const names = V.showAll ? Object.keys(design) : [sel];
  V.group.add(rebarMesh(names.filter(Boolean)));
  V.scene.add(V.group); V.dirty = true;
}
// rebar segments in world coords (m): [[p1,p2,r,type]]  type 0 = bar, 1 = stirrup
function rebarSegments(d) {
  const mat = state.result.res.meta.mat, cover = mat.cover * 1000, segs = [];
  const S = (a, b, phi, ty) => segs.push([a, b, Math.max(phi / 2000, 0.006), ty]);
  const spacing = (L, se, sm, el, st = 50) => { const p = []; let x = st; while (x <= L - st + 1e-6) { p.push(x); x += (el > 0 && (x < el || x > L - el)) ? se : sm; } return p; };
  if (d.kind === "column") {
    const b = d.b * 1000, h = d.h * 1000, H = d.length * 1000, st = d.stirrups, c = cover + st.d / 2;
    const P = (x, y, z) => [d.i[0] + x / 1000, d.i[1] + y / 1000, d.i[2] + z / 1000];
    for (const [x, y] of d.bars.xy) S(P(x, y, 0), P(x, y, H), d.bars.d, 0);
    for (const z of spacing(H, st.s_end, st.s_mid, st.end_len)) {
      const cs = [P(-b / 2 + c, -h / 2 + c, z), P(b / 2 - c, -h / 2 + c, z), P(b / 2 - c, h / 2 - c, z), P(-b / 2 + c, h / 2 - c, z)];
      for (let k = 0; k < 4; k++) S(cs[k], cs[(k + 1) % 4], st.d, 1);
    }
    return segs;
  }
  const des = state.result.design;
  const colAt = p => { const n = Object.values(des).find(c => c.kind === "column" && Math.abs(c.i[0] - p[0]) < 1e-6 && Math.abs(c.i[1] - p[1]) < 1e-6); return n ? [n.b * 1000, n.h * 1000] : [0, 0]; };
  const b = d.b * 1000, h = d.h * 1000, ax = d.kind === "beam_x" ? 0 : 1;
  const ci = colAt(d.i), cj = colAt(d.j), ai = ax ? ci[1] : ci[0], aj = ax ? cj[1] : cj[0];
  const Lc = d.length * 1000 - ai / 2 - aj / 2, st = d.stirrups, dst = st.d, bb = d.bars;
  // local: u along (from face i), p across (+ = left of direction), q up from soffit
  const P = (u, p, q) => { const o = d.i.slice(); o[ax] += (ai / 2 + u) / 1000; const across = ax === 0 ? 1 : 0; o[across] += (ax === 0 ? p : -p) / 1000; o[2] = d.i[2] - (h - q) / 1000; return o; };
  const anchI = Math.max(ai - cover - 10, 0), anchJ = Math.max(aj - cover - 10, 0);
  const row = (n, phi, q, u0, u1) => { const a = cover + dst + phi / 2; const ps = n === 1 ? [0] : Array.from({ length: n }, (_, s) => -b / 2 + a + s * (b - 2 * a) / (n - 1)); for (const p of ps) S(P(u0, p, q), P(u1, p, q), phi, 0); };
  const bot = bb.bottom, per = Math.ceil(bot.n / bot.layers); let left = bot.n;
  for (let L = 0; L < bot.layers; L++) { const k = Math.min(per, left); left -= k; row(k, bot.d, cover + dst + bot.d / 2 + L * (bot.d + 25), -anchI, Lc + anchJ); }
  const tc = bb.top_cont, qTop = h - cover - dst - tc.d / 2; row(2, tc.d, qTop, -anchI, Lc + anchJ);
  const le = d.extra_top_len;
  for (const [end, u0, u1] of [["top_i", -anchI, le], ["top_j", Lc - le, Lc + anchJ]]) {
    const t = bb[end], extra = t.n - 2; if (extra <= 0) continue;
    const a = cover + dst + t.d / 2;
    const ps = (t.layers || 1) === 1 ? Array.from({ length: t.n - 2 }, (_, s) => -b / 2 + a + (s + 1) * (b - 2 * a) / (t.n - 1)) : Array.from({ length: extra }, (_, s) => -b / 2 + a + s * (b - 2 * a) / Math.max(extra - 1, 1));
    const q = (t.layers || 1) === 1 ? qTop : qTop - t.d - 25;
    for (const p of ps) S(P(u0, p, q), P(u1, p, q), t.d, 0);
  }
  const c = cover + dst / 2;
  for (const u of spacing(Lc, st.s_end, st.s_mid, st.end_len)) {
    const cs = [P(u, -b / 2 + c, c), P(u, b / 2 - c, c), P(u, b / 2 - c, h - c), P(u, -b / 2 + c, h - c)];
    for (let k = 0; k < 4; k++) S(cs[k], cs[(k + 1) % 4], dst, 1);
  }
  return segs;
}
function rebarMesh(names) {
  const segs = []; for (const n of names) segs.push(...rebarSegments(state.result.design[n]));
  const grp = new THREE.Group();
  for (const ty of [0, 1]) {
    const ss = segs.filter(s => s[3] === ty); if (!ss.length) continue;
    const geo = new THREE.CylinderGeometry(1, 1, 1, 6, 1);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: colorOf(ty ? "--steel" : "--rebar"), roughness: 0.6 }), ss.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), yAxis = new THREE.Vector3(0, 1, 0);
    ss.forEach(([a, b, r], k) => {
      const A = toThree(a), B = toThree(b), dir = B.clone().sub(A), L = dir.length() || 1e-6;
      q.setFromUnitVectors(yAxis, dir.clone().normalize());
      m.compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(r, L, r)); im.setMatrixAt(k, m);
    });
    grp.add(im);
  }
  return grp;
}
function pick(e) {
  const cv = $("cv"), rect = cv.getBoundingClientRect();
  const v = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  const rc = new THREE.Raycaster(); rc.setFromCamera(v, V.camera);
  const hit = rc.intersectObjects(Object.values(V.meshes))[0];
  if (hit) select(hit.object.userData.name);
}
function select(name) { state.selected = name; buildScene(); renderMember(); showTab("member"); }

// ---------------------------------------------------------------- section SVG
function sectionSVG(d, where) {
  const W = 230, Hh = 256, b = d.b * 1000, h = d.h * 1000, mat = state.result.res.meta.mat, cover = mat.cover * 1000;
  const s = Math.min((W - 70) / b, (Hh - 110) / h), cx = W / 2 + 8, cy = 28 + (Hh - 110) / 2 + 8;
  const X = x => (cx + x * s).toFixed(1), Y = y => (cy - y * s).toFixed(1);
  const st = d.stirrups, dst = st.d, c = cover + dst / 2;
  let bars = [], label = "";
  if (d.kind === "column") { bars = d.bars.xy.map(([x, y]) => [x, y, d.bars.d]); label = `${d.bars.n}Φ${d.bars.d}  箍Φ${dst}@${st.s_end}/${st.s_mid}`; }
  else {
    const bb = d.bars, sup = where === "support";
    const row = (n, phi, y) => { const a = cover + dst + phi / 2; return (n === 1 ? [0] : Array.from({ length: n }, (_, k) => -b / 2 + a + k * (b - 2 * a) / (n - 1))).map(x => [x, y, phi]); };
    const bot = bb.bottom, per = Math.ceil(bot.n / bot.layers); let left = bot.n;
    for (let L = 0; L < bot.layers; L++) { const k = Math.min(per, left); left -= k; bars.push(...row(k, bot.d, -h / 2 + cover + dst + bot.d / 2 + L * (bot.d + 25))); }
    const top = sup ? (bb.top_i.n >= bb.top_j.n ? bb.top_i : bb.top_j) : bb.top_cont;
    const tper = Math.ceil(top.n / (top.layers || 1)); left = top.n;
    for (let L = 0; L < (top.layers || 1); L++) { const k = Math.min(tper, left); left -= k; bars.push(...row(k, top.d, h / 2 - cover - dst - top.d / 2 - L * (top.d + 25))); }
    label = `上${top.n}Φ${top.d} 下${bot.n}Φ${bot.d}  箍Φ${dst}@${sup ? st.s_end : st.s_mid}`;
  }
  const r = Math.max(2 * s * dst, 3);
  const parts = [
    `<svg viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}" role="img" aria-label="${d.mark} 截面">`,
    `<text x="${W / 2}" y="16" text-anchor="middle" font-size="12" font-weight="600" fill="var(--ink)" font-family="var(--f-head)">${d.mark} ${d.kind === "column" ? "柱截面" : where === "support" ? "支座截面" : "跨中截面"}</text>`,
    `<rect x="${X(-b / 2)}" y="${Y(h / 2)}" width="${(b * s).toFixed(1)}" height="${(h * s).toFixed(1)}" fill="var(--soft)" stroke="var(--ink)" stroke-width="1.2"/>`,
    `<rect x="${X(-b / 2 + c)}" y="${Y(h / 2 - c)}" width="${((b - 2 * c) * s).toFixed(1)}" height="${((h - 2 * c) * s).toFixed(1)}" rx="${r.toFixed(1)}" fill="none" stroke="var(--steel)" stroke-width="${Math.max(dst * s, 1.4).toFixed(1)}"/>`,
    ...bars.map(([x, y, phi]) => `<circle cx="${X(x)}" cy="${Y(y)}" r="${Math.max(phi * s / 2, 2.2).toFixed(1)}" fill="var(--rebar)" stroke="var(--ink)" stroke-width="0.5"/>`),
    `<line x1="${X(-b / 2)}" x2="${X(b / 2)}" y1="${+Y(-h / 2) + 12}" y2="${+Y(-h / 2) + 12}" stroke="var(--muted)" stroke-width="0.8"/>`,
    `<text x="${cx}" y="${+Y(-h / 2) + 25}" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--f-mono)">${Math.round(b)}</text>`,
    `<line x1="${+X(-b / 2) - 12}" x2="${+X(-b / 2) - 12}" y1="${Y(h / 2)}" y2="${Y(-h / 2)}" stroke="var(--muted)" stroke-width="0.8"/>`,
    `<text x="${+X(-b / 2) - 16}" y="${cy}" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--f-mono)" transform="rotate(-90 ${+X(-b / 2) - 16} ${cy})">${Math.round(h)}</text>`,
    `<text x="${W / 2}" y="${Hh - 6}" text-anchor="middle" font-size="11" fill="var(--ink)" font-family="var(--f-mono)">${label}</text>`,
    `</svg>`];
  return parts.join("");
}

// ---------------------------------------------------------------- panes
function kvList(rows) {
  const dl = document.createElement("dl"); dl.className = "kv";
  for (const [k, v] of rows) { const dt = document.createElement("dt"); dt.textContent = k; const dd = document.createElement("dd"); dd.textContent = v; dl.append(dt, dd); }
  return dl;
}
function renderMember() {
  const pane = $("pane-member"), d = state.result.design[state.selected];
  if (!d) { pane.textContent = "点选三维模型中的构件。"; return; }
  const head = document.createElement("div"); head.className = "member-head";
  const h3 = document.createElement("h3"); h3.textContent = `${d.mark} · ${d.name}`;
  const kind = document.createElement("span"); kind.className = "note"; kind.textContent = `${d.kind === "column" ? "柱" : d.kind === "beam_x" ? "x 向梁" : "y 向梁"} ${Math.round(d.b * 1000)}×${Math.round(d.h * 1000)} mm · L=${fmt(d.length, 2)} m · 第 ${d.level} 层 · ${d.line}`;
  const pill = document.createElement("span"); pill.className = "pill " + (d.ok ? "ok" : "bad"); pill.textContent = d.ok ? "满足" : "不满足";
  head.append(h3, pill, kind);
  const grid = document.createElement("div"); grid.className = "mgrid";
  const secs = document.createElement("div"); secs.className = "secs";
  secs.innerHTML = d.kind === "column" ? sectionSVG(d, "col") : sectionSVG(d, "support") + sectionSVG(d, "mid");
  let rows;
  if (d.kind === "column") {
    rows = [["最大轴力 N", fmt(d.N_max, 1) + " kN"], ["纵筋", `${d.bars.n}Φ${d.bars.d}  As=${d.bars.As} mm²  ρ=${d.bars.rho_pct}%`], ["箍筋", `Φ${d.stirrups.d} @${d.stirrups.s_end}（加密区 ${d.stirrups.end_len} mm）/ @${d.stirrups.s_mid}`],
      ["N-M 利用率", d.utilisation != null ? fmt(d.utilisation, 2) : "—"], ["控制组合", d.governing_combo || "—"], ["长细比 λ", fmt(d.slenderness, 0)], ["最大剪力", fmt(d.V, 1) + " kN"]];
  } else {
    const bb = d.bars, st = d.stirrups;
    rows = [["M+ 跨中", fmt(d.M_sag, 1) + " kNm"], ["M− 左/右支座", `${fmt(d.M_hog_i, 1)} / ${fmt(d.M_hog_j, 1)} kNm`], ["V 最大", fmt(d.V, 1) + " kN"],
      ["底筋", `${bb.bottom.n}Φ${bb.bottom.d}（需 ${bb.bottom.As_req} mm²）`], ["左支座面筋", `${bb.top_i.n}Φ${bb.top_i.d}（需 ${bb.top_i.As_req}）`], ["右支座面筋", `${bb.top_j.n}Φ${bb.top_j.d}（需 ${bb.top_j.As_req}）`],
      ["通长面筋", `2Φ${bb.top_cont.d}；附加筋伸出支座 ${d.extra_top_len} mm`], ["箍筋", `Φ${st.d} @${st.s_end}/${st.s_mid}（${st.legs} 肢）`], ["受剪", `VRd,c ${fmt(st.VRdc, 0)} · VRd,max ${fmt(st.VRdmax, 0)} kN`]];
  }
  const right = document.createElement("div"); right.append(kvList(rows));
  if (d.checks.length) { const ul = document.createElement("ul"); ul.className = "checks"; for (const c of d.checks) { const li = document.createElement("li"); li.textContent = c; ul.append(li); } right.append(ul); }
  grid.append(secs, right);
  pane.replaceChildren(head, grid);
}
function frameLines() {
  const lines = new Map();
  for (const d of Object.values(state.result.design)) if (d.kind !== "column") { const k = `${d.kind}|${d.line}`; if (!lines.has(k)) lines.set(k, []); lines.get(k).push(d.name); }
  return lines;
}
function renderLineSelect() {
  const sel = $("lineSel"), lines = frameLines(), keys = [...lines.keys()];
  sel.replaceChildren(...keys.map(k => { const [kind, line] = k.split("|"); return new Option(`${kind === "beam_x" ? "x 向框架" : "y 向框架"} ${line}`, k); }));
  if (!keys.includes(state.line)) state.line = keys[0];
  sel.value = state.line;
}
function renderMoment() {
  const lines = frameLines(), names = lines.get(state.line) || [], { res, design, fr } = state.result;
  if (!names.length) { $("diag").textContent = ""; return; }
  const kind = state.line.split("|")[0], ax = kind === "beam_x" ? 0 : 1, coords = ax ? fr.ys : fr.xs, zs = fr.zs;
  const W = 900, H = 120 + 110 * (zs.length - 1), pad = 50;
  const sx = (W - 2 * pad) / (coords[coords.length - 1] - coords[0] || 1), sz = (H - 70) / (zs[zs.length - 1] - zs[0] || 1);
  const X = v => pad + (v - coords[0]) * sx, Z = v => H - 35 - (v - zs[0]) * sz;
  let Mmax = 1; for (const n of names) for (const c of Object.values(res.members[n].combos)) for (const v of c.diagram) Mmax = Math.max(Mmax, Math.abs(v));
  const ms = 0.32 * Math.min(...zs.slice(1).map((z, i) => z - zs[i])) * sz / Mmax;
  const out = [`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="弯矩包络图">`];
  // columns on this line
  for (const d of Object.values(design)) if (d.kind === "column" && Math.abs(d.i[1 - ax] - names.map(n => design[n].i[1 - ax])[0]) < 1e-6)
    out.push(`<line x1="${X(d.i[ax])}" x2="${X(d.i[ax])}" y1="${Z(d.i[2])}" y2="${Z(d.j[2])}" stroke="var(--muted)" stroke-width="5" stroke-opacity=".45"/>`);
  for (const n of names) {
    const d = design[n], cs = Object.values(res.members[n].combos), npt = cs[0].diagram.length, z = d.i[2];
    const xs = Array.from({ length: npt }, (_, k) => X(d.i[ax] + (d.j[ax] - d.i[ax]) * k / (npt - 1)));
    const emax = xs.map((_, k) => Math.max(0, ...cs.map(c => c.diagram[k]))), emin = xs.map((_, k) => Math.min(0, ...cs.map(c => c.diagram[k])));
    const poly = (arr) => `M${xs[0]},${Z(z)} ` + arr.map((v, k) => `L${xs[k].toFixed(1)},${(Z(z) + v * ms).toFixed(1)}`).join(" ") + ` L${xs[npt - 1]},${Z(z)} Z`;
    out.push(`<path d="${poly(emax)}" fill="var(--steel)" fill-opacity=".35"/>`, `<path d="${poly(emin)}" fill="var(--rebar)" fill-opacity=".35"/>`);
    out.push(`<line x1="${X(d.i[ax])}" x2="${X(d.j[ax])}" y1="${Z(z)}" y2="${Z(z)}" stroke="var(--ink)" stroke-width="2.5"/>`);
    const xm = (X(d.i[ax]) + X(d.j[ax])) / 2;
    out.push(`<text x="${xm}" y="${Z(z) - 6}" text-anchor="middle" font-size="11" fill="var(--ink)" font-family="var(--f-mono)">${d.mark}</text>`);
    out.push(`<text x="${xm}" y="${Z(z) + d.M_sag * ms + 13}" text-anchor="middle" font-size="10.5" fill="var(--steel)" font-family="var(--f-mono)">${fmt(d.M_sag, 0)}</text>`);
    out.push(`<text x="${X(d.i[ax]) + 6}" y="${Z(z) - d.M_hog_i * ms - 4}" font-size="10.5" fill="var(--rebar)" font-family="var(--f-mono)">${fmt(d.M_hog_i, 0)}</text>`);
    out.push(`<text x="${X(d.j[ax]) - 6}" y="${Z(z) - d.M_hog_j * ms - 4}" text-anchor="end" font-size="10.5" fill="var(--rebar)" font-family="var(--f-mono)">${fmt(d.M_hog_j, 0)}</text>`);
  }
  coords.forEach(v => out.push(`<text x="${X(v)}" y="${H - 12}" text-anchor="middle" font-size="10.5" fill="var(--muted)" font-family="var(--f-mono)">${fmt(v, 2)}</text>`));
  out.push("</svg>");
  $("diag").innerHTML = out.join("");
}
function renderTable() {
  const ds = Object.values(state.result.design);
  const mk = (tag, txt, cls) => { const e = document.createElement(tag); e.textContent = txt; if (cls) e.className = cls; return e; };
  const t = document.createElement("table");
  const thead = document.createElement("thead"); const hr = document.createElement("tr");
  for (const h of ["构件", "编号", "b×h", "内力", "纵筋", "箍筋", "利用 / 备注"]) hr.append(mk("th", h));
  thead.append(hr); const tb = document.createElement("tbody");
  ds.sort((a, b) => (a.kind === "column" ? 0 : 1) - (b.kind === "column" ? 0 : 1) || a.level - b.level || a.name.localeCompare(b.name));
  for (const d of ds) {
    const tr = document.createElement("tr"); if (!d.ok) tr.className = "fail";
    const force = d.kind === "column" ? `N ${fmt(d.N_max, 0)}` : `M+ ${fmt(d.M_sag, 0)} / M− ${fmt(Math.max(d.M_hog_i, d.M_hog_j), 0)} / V ${fmt(d.V, 0)}`;
    const bars = d.kind === "column" ? `${d.bars.n}Φ${d.bars.d} (${d.bars.rho_pct}%)` : `上 ${d.bars.top_i.n}Φ${d.bars.top_i.d}/${d.bars.top_j.n}Φ${d.bars.top_j.d} 下 ${d.bars.bottom.n}Φ${d.bars.bottom.d}`;
    const note = d.kind === "column" ? (d.utilisation != null ? fmt(d.utilisation, 2) : "—") + (d.checks.length ? " · " + d.checks[0] : "") : (d.checks[0] || "");
    tr.append(mk("td", d.name, "mono"), mk("td", d.mark, "mono"), mk("td", `${Math.round(d.b * 1000)}×${Math.round(d.h * 1000)}`, "mono"), mk("td", force, "mono"), mk("td", bars, "mono"), mk("td", `Φ${d.stirrups.d}@${d.stirrups.s_end}/${d.stirrups.s_mid}`, "mono"), mk("td", note));
    tr.addEventListener("click", () => select(d.name)); tb.append(tr);
  }
  t.append(thead, tb); $("tbl").replaceChildren(t);
}
function renderCalc() {
  const { res } = state.result, m = res.meta, pane = $("pane-calc");
  const mk = (tag, txt) => { const e = document.createElement(tag); e.textContent = txt; return e; };
  const els = [];
  els.push(mk("h3", "材料与组合"));
  els.push(kvList([["规范", m.code === "EC2" ? "Eurocode 2 / EN 1990 / EN 1998（简化）" : "GB 50010 / GB 55001 / GB 50011（简化）"], ["材料", `${m.mat.concrete}  fcd=${fmt(m.mat.fcd, 1)} MPa · ${m.mat.steel} fyd=${fmt(m.mat.fyd, 0)} MPa · 保护层 ${m.mat.cover * 1000} mm`],
    ["刚度", "开裂折减：梁 0.5 EI，柱 0.7 EI；柱脚固接"], ["重力", m.gravity ? "开" : "关"], ["横向力", m.lateral === "seismic" ? `地震（底部剪力法）Cs=${fmt(m.latInfo.Cs, 3)}，W=${fmt(m.latInfo.W, 0)} kN，V=${fmt(m.latInfo.V, 0)} kN` : m.lateral === "wind" ? `风 q=${m.latInfo.q_kPa} kPa · Cf=${m.latInfo.Cf}` : "无"]]));
  const ul = document.createElement("ul"); ul.className = "assume";
  for (const [n, f] of Object.entries(m.combos)) ul.append(mk("li", `${n} = ` + Object.entries(f).map(([k, v]) => `${+v.toFixed(2)}·${k}`).join(" + ")));
  els.push(ul);
  const t = document.createElement("table"); const hr = document.createElement("tr");
  for (const h of ["楼层", "重力代表值 W (kN)", ...Object.keys(m.latForces).map(c => `${c} 楼层力 (kN)`)]) hr.append(mk("th", h));
  const th = document.createElement("thead"); th.append(hr); const tb = document.createElement("tbody");
  for (const iz in m.levelW) { const tr = document.createElement("tr"); tr.append(mk("td", iz), mk("td", fmt(m.levelW[iz], 0)), ...Object.values(m.latForces).map(f => mk("td", fmt(f[iz], 1)))); tb.append(tr); }
  t.append(th, tb); const w1 = document.createElement("div"); w1.className = "tablewrap"; w1.style.marginTop = "12px"; w1.append(t); els.push(w1);
  if (Object.keys(res.drift).length) {
    const t2 = document.createElement("table"); const h2 = document.createElement("tr");
    for (const h of ["工况", "楼层", "ux (mm)", "uy (mm)", "层间位移角"]) h2.append(mk("th", h));
    const th2 = document.createElement("thead"); th2.append(h2); const tb2 = document.createElement("tbody");
    for (const [c, rows] of Object.entries(res.drift)) for (const r of rows) { const tr = document.createElement("tr"); tr.append(mk("td", c), mk("td", r.level), mk("td", fmt(r.ux, 1)), mk("td", fmt(r.uy, 1)), mk("td", r.ratio ? "1/" + Math.round(1 / r.ratio) : "—")); tb2.append(tr); }
    t2.append(th2, tb2); const w2 = document.createElement("div"); w2.className = "tablewrap"; w2.style.marginTop = "12px"; w2.append(t2); els.push(w2);
  }
  pane.replaceChildren(...els);
}
function showTab(name) {
  document.querySelectorAll(".tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  for (const p of ["member", "moment", "table", "calc", "export"]) $("pane-" + p).hidden = p !== name;
  if (name === "moment") renderMoment();
}
function renderAll() {
  renderKPIs(); buildScene();
  if (!state.fitted) { fitView(); state.fitted = true; }
  renderMember(); renderLineSelect(); renderMoment(); renderTable(); renderCalc();
}

// ---------------------------------------------------------------- exports
function designPayload() { return RC.designPayload(state.cfgUsed, state.result.fr, state.result.res, state.result.design); }
function macroText() {
  const json = JSON.stringify(designPayload()).replace(/"""/g, '\\"\\"\\"');
  return MACRO_PY.replace("__DESIGN_JSON__", () => json);
}
function reportMd() {
  const { res, design } = state.result, m = res.meta, L = [];
  L.push(`# ${state.cfgUsed.project} — 初步有限元分析与配筋`, "", `- 规范 ${m.code}，${m.mat.concrete} / ${m.mat.steel}`, `- 重力：${m.gravity ? "开" : "关"}；横向力：${m.lateral}`);
  if (m.latInfo) L.push("- 横向参数：" + Object.entries(m.latInfo).map(([k, v]) => `${k}=${(+v).toFixed(3)}`).join(", "));
  L.push("", "## 照片识别假设", "", ...(state.cfgUsed.assumptions || []).map(a => "- " + a), "", "## 荷载组合", "");
  for (const [n, f] of Object.entries(m.combos)) L.push(`- ${n} = ` + Object.entries(f).map(([k, v]) => `${+v.toFixed(2)}·${k}`).join(" + "));
  L.push("", "## 柱", "", "| 构件 | 编号 | b×h | N_max kN | 纵筋 | ρ% | 箍筋 | 利用率 | 备注 |", "|---|---|---|---|---|---|---|---|---|");
  for (const d of Object.values(design)) if (d.kind === "column") L.push(`| ${d.name} | ${d.mark} | ${Math.round(d.b * 1000)}×${Math.round(d.h * 1000)} | ${fmt(d.N_max, 0)} | ${d.bars.n}Φ${d.bars.d} | ${d.bars.rho_pct} | Φ${d.stirrups.d}@${d.stirrups.s_end}/${d.stirrups.s_mid} | ${d.utilisation != null ? fmt(d.utilisation, 2) : "-"} | ${d.checks.join("; ")} |`);
  L.push("", "## 梁", "", "| 构件 | 编号 | b×h | M+ / M-i / M-j kNm | V kN | 底筋 | 面筋 i / j | 箍筋 | 备注 |", "|---|---|---|---|---|---|---|---|---|");
  for (const d of Object.values(design)) if (d.kind !== "column") L.push(`| ${d.name} | ${d.mark} | ${Math.round(d.b * 1000)}×${Math.round(d.h * 1000)} | ${fmt(d.M_sag, 0)} / ${fmt(d.M_hog_i, 0)} / ${fmt(d.M_hog_j, 0)} | ${fmt(d.V, 0)} | ${d.bars.bottom.n}Φ${d.bars.bottom.d} | ${d.bars.top_i.n}Φ${d.bars.top_i.d} / ${d.bars.top_j.n}Φ${d.bars.top_j.d} | Φ${d.stirrups.d}@${d.stirrups.s_end}/${d.stirrups.s_mid} | ${d.checks.join("; ")} |`);
  L.push("", "> 初步设计：未计二阶效应、扭转、强柱弱梁、节点、基础、锚固搭接与裂缝；须由注册结构工程师复核。");
  return L.join("\n") + "\n";
}
let DL = null;
async function save(filename, data, statusEl) {
  statusEl.classList.remove("err");
  if (!DL) { showFallback(data); statusEl.textContent = "此视图无法下载文件，内容已显示在下方文本框，可全选复制。"; return; }
  try { await DL.save({ filename, data }); statusEl.textContent = `已保存 ${filename}`; }
  catch (e) {
    if (e && e.code === "declined") statusEl.textContent = "已取消保存。";
    else { showFallback(data); statusEl.textContent = "无法下载（" + ((e && e.code) || "错误") + "），内容已显示在下方文本框。"; statusEl.classList.add("err"); }
  }
}
function showFallback(text) { const t = $("fallbackText"); t.value = text; t.hidden = false; }
async function copyText(text, statusEl) {
  try { await navigator.clipboard.writeText(text); statusEl.textContent = "已复制到剪贴板。"; }
  catch { showFallback(text); const t = $("fallbackText"); t.focus(); t.select(); statusEl.textContent = "无法直接复制，已在下方文本框选中，请手动复制。"; }
}

// ---------------------------------------------------------------- photo → model
let SAMPLE_FN = null, photos = [], aiCtl = null;
function renderThumbs() {
  const box = $("thumbs");
  box.replaceChildren(...photos.map((f, k) => {
    const fig = document.createElement("figure"); const img = document.createElement("img"); img.alt = "照片 " + (k + 1); img.src = URL.createObjectURL(f);
    const x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "移除照片 " + (k + 1));
    x.addEventListener("click", () => { photos.splice(k, 1); renderThumbs(); });
    fig.append(img, x); return fig;
  }));
  $("btnAI").disabled = !photos.length || !SAMPLE_FN;
}
function addFiles(files) {
  const max = (state.imgLimits && state.imgLimits.maxCount) || 4;
  for (const f of files) if (f.type.startsWith("image/") && photos.length < max) photos.push(f);
  renderThumbs();
  if (photos.length && SAMPLE_FN) $("aiStatus").textContent = `已选 ${photos.length} 张照片。点击“识别并建模”。`;
}
const PROMPT = (notes, target) => `你是结构工程师。附图可能是建筑，也可能是任何物体（家具、器物、玩具、雕塑、车辆、植物、手绘草图……）。无论是什么，都必须把它转换成一个规则正交轴网的钢筋混凝土框架模型，绝不拒绝、绝不回复“不是建筑”。

如果是建筑：
- 数楼层，按窗、门、壁柱、立面分隔的开间节奏定 x 向（正立面方向）跨度。
- 用已知尺寸定比例：门高约 2.1 m，窗台 0.9 m，普通层高 2.8–3.3 m，底层商铺 3.6–4.5 m，标准砖一皮约 60 mm，汽车长约 4.5 m。
- 看不到进深时按建筑类型估计，住宅一般 9–12 m。

如果不是建筑：
- 先估计物体真实尺寸，再等比放大成结构。${target ? `放大后物体最大尺寸约 ${target} m。` : "放大后最大尺寸不少于 8 m，且每层层高不小于 3 m。"}
- 提取它的承重骨架：
  - 腿、立杆、支柱、墙肢 → 柱。
  - 横档、边框、横梁、桌面边缘 → 梁。
  - 座面、台面、隔板、平台 → 楼板（层）。
- 把骨架对齐到正交轴网：
  - 列 ix（x 向）、行 iy（y 向）、层 iz。iz=0 为地面，柱 C{ix}_{iy}_{iz} 位于第 iz 层下方。
  - 原物缺的部分用删除列表表示。例：椅子靠背只在后排，就删去前排第 2 层的柱和梁，以及第 2 层的楼板。
- 斜杆、曲线按最接近的竖直或水平构件近似，并写进假设。
- 必须保证每个保留构件都能通过其他构件连到地面柱。

通用规则：
- 跨度取 0.1 m 整数，每跨 1.5–15 m；x、y 方向各不超过 10 跨，最多 15 层，层高 2.4–8 m。
- 截面：梁 h≈L/12，b≈h/2 且 ≥250 mm；柱随层数和跨度加大，2–3 层 ≥350×350，4–6 层 ≥400×400；截面尺寸取 50 mm 的整数倍。
- 活载：住宅 2.0，办公 2.5–3.0，商铺或物体放大后的平台 3.5–5.0 kPa；屋面 0.5–2.0。外围护线荷载（kN/m）：砖墙约 7–10，轻质墙约 3–5，无围护取 0–1。

${notes ? "用户补充说明（优先采用）：" + notes + "\n\n" : ""}只回复一个 JSON 对象，不要其他文字。格式如下：
{"object":"识别出的东西","is_building":true,"real_size_m":"原物估计尺寸，如 0.5×0.5×0.9","scale_factor":1,"project":"简短中文名称","x_spans":[4.5,4.5],"y_spans":[5.0,4.0],"storey_heights":[3.3,3.0],"column":{"b":400,"h":400},"beam_x":{"b":300,"h":500},"beam_y":{"b":300,"h":550},"slab_mm":150,"omit_columns":[[0,0,2]],"omit_beams_x":[[0,0,2]],"omit_beams_y":[[0,0,2]],"omit_panels":[[0,0,2]],"live_kPa":2.0,"roof_live_kPa":1.0,"facade_kN_m":8,"code":"EC2 或 GB50010（照片明显在中国或用户要求时用 GB50010，否则 EC2）","confidence":"low|medium|high","assumptions":["每条一句中文：比例参照、放大倍数、骨架如何对应柱梁板、删除了哪些构件及原因"]}
不需要删除时，删除列表给 []。`;
function applyAI(o) {
  if (!o || typeof o !== "object") throw new Error("Claude 没有返回模型数据。");
  if (o.error && !o.x_spans) throw new Error("没有得到模型：" + String(o.error).slice(0, 200) + "。可在补充说明里写“按物体骨架放大建模”后重试。");
  const nums = (a, lo, hi, max) => Array.isArray(a) ? a.map(Number).filter(v => isFinite(v)).map(v => Math.min(Math.max(+v.toFixed(2), lo), hi)).slice(0, max) : [];
  const xs = nums(o.x_spans, 1.5, 15, 10), ys = nums(o.y_spans, 1.5, 15, 10), hs = nums(o.storey_heights, 2.4, 8, 15);
  const idx3 = (a) => Array.isArray(a) ? a.filter(t => Array.isArray(t) && t.length === 3 && t.every(v => Number.isInteger(+v) && +v >= 0)).map(t => t.map(Number)).slice(0, 400) : [];
  const omit = [...idx3(o.omit_columns).filter(t => t[2] >= 1).map(t => `C${t[0]}_${t[1]}_${t[2]}`), ...idx3(o.omit_beams_x).map(t => `BX${t[0]}_${t[1]}_${t[2]}`), ...idx3(o.omit_beams_y).map(t => `BY${t[0]}_${t[1]}_${t[2]}`)];
  if (!xs.length || !ys.length || !hs.length) throw new Error("返回的跨度或层高为空，请换一张更清晰的照片或补充说明后重试。");
  const sec = (s, def) => s && isFinite(+s.b) && isFinite(+s.h) ? { b: Math.min(Math.max(+s.b, 200), 1200) / 1000, h: Math.min(Math.max(+s.h, 200), 1500) / 1000 } : def;
  const code = o.code === "GB50010" ? "GB50010" : "EC2";
  const num = (v, def, lo, hi) => isFinite(+v) && v !== null && v !== "" ? Math.min(Math.max(+v, lo), hi) : def;
  const b = state.base;
  state.base = {
    project: String(o.project || "照片建模").slice(0, 60), code, concrete: code === "EC2" ? "C30/37" : "C30", steel: code === "EC2" ? "B500B" : "HRB400",
    spans: { x: xs, y: ys, h: hs },
    sections: { column: sec(o.column, b.sections.column), beam_x: sec(o.beam_x, b.sections.beam_x), beam_y: sec(o.beam_y, b.sections.beam_y) },
    slab: { thickness: num(o.slab_mm, 150, 100, 400) / 1000 }, omit, omit_panels: idx3(o.omit_panels),
    loads: { finishes_kPa: 1.5, roof_finishes_kPa: 2.5, live_kPa: num(o.live_kPa, 2, 0, 10), roof_live_kPa: num(o.roof_live_kPa, 1, 0, 5), facade_line_kN_m: num(o.facade_kN_m, 8, 0, 25) },
    lateral: Object.assign({}, b.lateral),
    assumptions: (o.object ? [`识别对象：${String(o.object).slice(0, 60)}${o.is_building === false ? `（非建筑，原尺寸约 ${String(o.real_size_m || "?").slice(0, 40)}，放大 ${isFinite(+o.scale_factor) ? Math.round(+o.scale_factor) : "?"} 倍）` : ""}`] : []).concat((Array.isArray(o.assumptions) ? o.assumptions : []).map(a => String(a).slice(0, 240)).slice(0, 12)).concat([`识别置信度：${({ low: "低", medium: "中", high: "高" })[o.confidence] || "未给出"}`])
  };
  state.isExample = false; state.fitted = false; state.selected = null;
  writeForm(state.base); runNow();
  if ($("runStatus").classList.contains("err") && (state.base.omit.length || state.base.omit_panels.length)) {
    state.base.omit = []; state.base.omit_panels = [];
    state.base.assumptions.push("按识别结果删除构件后无法形成稳定结构，已恢复为完整轴网");
    writeForm(state.base); runNow();
  }
}
async function runAI() {
  if (!SAMPLE_FN || !photos.length) return;
  const st = $("aiStatus"); st.classList.remove("err");
  aiCtl = new AbortController(); $("btnAI").disabled = true; $("btnStop").hidden = false;
  st.textContent = "Claude 正在看照片、提取骨架并放大成结构…（约 20–60 秒）";
  try {
    const o = await SAMPLE_FN.json(PROMPT($("notes").value.trim().slice(0, 600), +$("target").value > 0 ? Math.min(+$("target").value, 80) : 0), { images: photos, signal: aiCtl.signal, onText: ({ text }) => { st.textContent = "Claude 正在识别… 已生成 " + text.length + " 字"; } });
    applyAI(o);
    st.textContent = "识别完成，已生成模型并计算。可在下方修改尺寸后自动重算。";
  } catch (e) {
    const code = e && e.code;
    const msg = { cancelled: "已停止。", not_granted: "未允许此页面调用 Claude，可手动填写下方参数。", rate_limited: "调用太频繁或已达用量上限，请稍后再试。", image_rejected: "照片无法读取（格式或尺寸），请换一张。", images_unavailable: "此视图不能发送图片给 Claude。", invalid_json: "返回格式有误，请再点一次。", refused: "Claude 拒绝了该请求，请换一张建筑照片。", session_expired: "登录已过期，请重新登录。" }[code];
    st.textContent = msg || (e && e.message) || "识别失败，请重试。"; if (code !== "cancelled") st.classList.add("err");
    if (code === "not_granted" || code === "images_unavailable" || code === "sampling_disabled") { SAMPLE_FN = null; }
  } finally { $("btnStop").hidden = true; aiCtl = null; renderThumbs(); }
}

// ---------------------------------------------------------------- wire up
function wire() {
  $("btnCam").addEventListener("click", () => $("fileCam").click());
  $("btnPick").addEventListener("click", () => $("filePick").click());
  $("fileCam").addEventListener("change", e => { addFiles(e.target.files); e.target.value = ""; });
  $("filePick").addEventListener("change", e => { addFiles(e.target.files); e.target.value = ""; });
  const drop = $("drop");
  drop.addEventListener("dragover", e => { e.preventDefault(); });
  drop.addEventListener("drop", e => { e.preventDefault(); addFiles(e.dataTransfer.files); });
  document.addEventListener("paste", e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) addFiles(fs); });
  $("btnAI").addEventListener("click", runAI);
  $("btnStop").addEventListener("click", () => aiCtl && aiCtl.abort());
  $("code").addEventListener("change", () => { fillMatSelects($("code").value); scheduleRun(); });
  document.querySelectorAll("input[name=lat]").forEach(r => r.addEventListener("change", () => { syncLatUI(); scheduleRun(); }));
  document.querySelectorAll(".rail input:not([type=file]), .rail select").forEach(el => el.addEventListener(el.type === "text" || el.type === "number" ? "input" : "change", scheduleRun));
  document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));
  $("lineSel").addEventListener("change", e => { state.line = e.target.value; renderMoment(); });
  $("vFit").addEventListener("click", fitView);
  $("vFocus").addEventListener("click", focusSel);
  $("vRebar").addEventListener("click", e => { V.showAll = !V.showAll; e.currentTarget.setAttribute("aria-pressed", String(V.showAll)); buildScene(); });
  $("vSlab").addEventListener("click", e => { V.showSlab = !V.showSlab; e.currentTarget.setAttribute("aria-pressed", String(V.showSlab)); if (V.slabs) { V.slabs.visible = V.showSlab; V.dirty = true; } });
  const fn = () => (state.cfgUsed.project || "rc_frame").replace(/[^\w一-龥-]+/g, "_").slice(0, 40);
  $("dlMacro").addEventListener("click", () => save(fn() + "_freecad_macro.txt", macroText(), $("macroStatus")));
  $("cpMacro").addEventListener("click", () => copyText(macroText(), $("macroStatus")));
  $("dlDesign").addEventListener("click", () => save(fn() + "_design.json", JSON.stringify(designPayload(), null, 1), $("dlStatus")));
  $("dlModel").addEventListener("click", () => save(fn() + "_model.json", JSON.stringify(state.cfgUsed, null, 1), $("dlStatus")));
  $("dlReport").addEventListener("click", () => save(fn() + "_report.md", reportMd(), $("dlStatus")));
}

async function boot() {
  wire(); writeForm(state.base); initViewer(); runNow();
  if (window.claude && claude.use) {
    claude.use("sample").then(async s => {
      if (!s) { $("aiStatus").textContent = "此视图无法调用 Claude 识别照片；可直接在下方填写尺寸，计算照常进行。"; return; }
      const lim = await s.limits().catch(() => null);
      if (!lim || !lim.images) { $("aiStatus").textContent = "此视图不能发送图片给 Claude；可直接在下方填写尺寸。"; return; }
      SAMPLE_FN = s; state.imgLimits = lim.images; renderThumbs();
    });
    claude.use("downloads").then(d => { DL = d; });
  } else {
    $("aiStatus").textContent = "当前环境无法调用 Claude 识别照片；可直接在下方填写尺寸。";
  }
}
boot();
