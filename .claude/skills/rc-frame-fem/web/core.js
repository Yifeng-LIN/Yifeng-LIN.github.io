// ===== RC frame core: model generation, 3D frame FE (direct stiffness), RC design =====
// Units: m, kN, kPa; rebar mm. User coords: x,y horizontal, z up.
const RC = (() => {
  const GAMMA = 25.0;
  const EC2_CONC = { "C20/25": [20, 2.2, 30000], "C25/30": [25, 2.6, 31000], "C30/37": [30, 2.9, 33000], "C35/45": [35, 3.2, 34000], "C40/50": [40, 3.5, 35000], "C45/55": [45, 3.8, 36000], "C50/60": [50, 4.1, 37000] };
  const GB_CONC = { C25: [16.7, 11.9, 1.27, 28000], C30: [20.1, 14.3, 1.43, 30000], C35: [23.4, 16.7, 1.57, 31500], C40: [26.8, 19.1, 1.71, 32500], C45: [29.6, 21.1, 1.80, 33500], C50: [32.4, 23.1, 1.89, 34500] };
  const EC2_STEEL = { B500A: 500, B500B: 500, B500C: 500 };
  const GB_STEEL = { HRB400: [400, 360], HRB500: [500, 435] };
  const BARS = [12, 14, 16, 20, 25, 28, 32];
  const STIRR = [8, 10, 12, 14, 16];
  const area = d => Math.PI * d * d / 4;

  function materials(code, conc, steel) {
    if (code === "EC2") {
      const [fck, fctm, Ecm] = EC2_CONC[conc] || EC2_CONC["C30/37"];
      const fyk = EC2_STEEL[steel] || 500;
      return { code, concrete: EC2_CONC[conc] ? conc : "C30/37", steel: EC2_STEEL[steel] ? steel : "B500B", fck, fcd: fck / 1.5, fctm, fctd: 0.7 * fctm / 1.5, Ec: Ecm, fyk, fyd: fyk / 1.15, fywd: fyk / 1.15, Es: 200000, cover: 0.035, ecu: 0.0035, lam: 0.8, eta: 1.0 };
    }
    const [fck, fc, ft, Ec] = GB_CONC[conc] || GB_CONC.C30;
    const [fyk, fy] = GB_STEEL[steel] || GB_STEEL.HRB400;
    return { code: "GB50010", concrete: GB_CONC[conc] ? conc : "C30", steel: GB_STEEL[steel] ? steel : "HRB400", fck, fcd: fc, fctm: ft * 1.4, fctd: ft, Ec, fyk, fyd: fy, fywd: Math.min(fy, 360), Es: 200000, cover: fck <= 23 ? 0.03 : 0.025, ecu: 0.0033, lam: 0.8, eta: 1.0 };
  }

  function combos(code, gravity, latCases, ltype) {
    const EC = code === "EC2";
    const [gG, gQ, psi0, psi2, gW, gEG, gEQ] = EC ? [1.35, 1.5, 0.7, 0.3, 1.5, 1.0, 0.3] : [1.3, 1.5, 0.7, 0.5, 1.5, 1.3, 0.65];
    const uls = {}, sls = {};
    if (gravity) { uls.ULS_G = { G: gG, Q: gQ }; sls.SLS_char = { G: 1, Q: 1 }; }
    for (const c of latCases) for (const [s, t] of [[1, "+"], [-1, "-"]]) {
      const n = c + t;
      if (ltype === "wind") {
        if (gravity) {
          uls[`ULS_${n}_Q`] = { G: gG, Q: gQ, [c]: s * gW * 0.6 };
          uls[`ULS_${n}_W`] = { G: gG, Q: gQ * psi0, [c]: s * gW };
          uls[`ULS_${n}_Gfav`] = { G: 1, [c]: s * gW };
        } else uls[`ULS_${n}`] = { [c]: s * gW };
        sls[`SLS_${n}`] = Object.assign(gravity ? { G: 1, Q: psi0 } : {}, { [c]: s });
      } else {
        const o = { [c]: s * (EC ? 1.0 : 1.4) };
        if (gravity) Object.assign(o, { G: gEG, Q: gEQ });
        uls[`ULS_${n}`] = o;
        sls[`SLS_${n}`] = Object.assign(gravity ? { G: 1, Q: psi2 } : {}, { [c]: s });
      }
    }
    return { uls, sls, psi2 };
  }

  function seismicCs(code, lat) {
    if (lat.Cs != null && lat.Cs !== "") return +lat.Cs;
    if (code === "EC2") return (+lat.ag_g || 0.1) * (+lat.S || 1.2) * 2.5 / (+lat.q || 3.9) * 0.85;
    return (+lat.alpha_max || 0.08) * 0.85;
  }

  // ---------------------------------------------------------------- model
  function buildFrame(cfg) {
    const xs = cfg.grid.x.map(Number), ys = cfg.grid.y.map(Number), zs = cfg.grid.levels.map(Number);
    const sec = cfg.sections || {};
    const col = sec.column || { b: 0.4, h: 0.4 }, bx = sec.beam_x || sec.beam || { b: 0.3, h: 0.5 }, by = sec.beam_y || sec.beam || { b: 0.3, h: 0.5 };
    const omit = new Set(cfg.omit || []), over = cfg.member_overrides || {};
    const members = {};
    const add = (m) => { if (omit.has(m.name)) return; if (over[m.name]) { m.b = +over[m.name].b || m.b; m.h = +over[m.name].h || m.h; } m.length = Math.hypot(m.j[0] - m.i[0], m.j[1] - m.i[1], m.j[2] - m.i[2]); members[m.name] = m; };
    for (let iz = 1; iz < zs.length; iz++) {
      ys.forEach((y, iy) => xs.forEach((x, ix) => add({ name: `C${ix}_${iy}_${iz}`, kind: "column", i: [x, y, zs[iz - 1]], j: [x, y, zs[iz]], b: +col.b, h: +col.h, level: iz, ni: [ix, iy, iz - 1], nj: [ix, iy, iz], line: `X=${x}/Y=${y}` })));
      ys.forEach((y, iy) => { for (let ix = 0; ix < xs.length - 1; ix++) add({ name: `BX${ix}_${iy}_${iz}`, kind: "beam_x", i: [xs[ix], y, zs[iz]], j: [xs[ix + 1], y, zs[iz]], b: +bx.b, h: +bx.h, level: iz, ni: [ix, iy, iz], nj: [ix + 1, iy, iz], line: `Y=${y}` }); });
      xs.forEach((x, ix) => { for (let iy = 0; iy < ys.length - 1; iy++) add({ name: `BY${ix}_${iy}_${iz}`, kind: "beam_y", i: [x, ys[iy], zs[iz]], j: [x, ys[iy + 1], zs[iz]], b: +by.b, h: +by.h, level: iz, ni: [ix, iy, iz], nj: [ix, iy + 1, iz], line: `X=${x}` }); });
    }
    // keep only members connected to the ground (rigid joints): drop floating pieces left by omissions
    const adj = new Map(), link = (a, b, n) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push([b, n]); };
    for (const m of Object.values(members)) { const a = m.ni.join("_"), b = m.nj.join("_"); link(a, b, m.name); link(b, a, m.name); }
    const seen = new Set([...adj.keys()].filter(k => k.endsWith("_0"))), stack = [...seen];
    while (stack.length) { const k = stack.pop(); for (const [b] of adj.get(k) || []) if (!seen.has(b)) { seen.add(b); stack.push(b); } }
    const dropped = [];
    for (const m of Object.values(members)) if (!seen.has(m.ni.join("_"))) { dropped.push(m.name); delete members[m.name]; }
    const nodes = {};
    for (const m of Object.values(members)) for (const [k, p] of [[m.ni, m.i], [m.nj, m.j]]) nodes[k.join("_")] = { key: k.join("_"), idx: k, p };
    if (!Object.values(members).some(m => m.kind === "column" && m.level === 1)) throw new Error("没有落地的柱，无法建模。");
    // slab panels: user-omitted, or any edge beam missing
    const omitPanels = new Set(((cfg.slab || {}).omit_panels || []).map(p => p.join("_")));
    for (let iz = 1; iz < zs.length; iz++) for (let iy = 0; iy < ys.length - 1; iy++) for (let ix = 0; ix < xs.length - 1; ix++) {
      const edges = [`BX${ix}_${iy}_${iz}`, `BX${ix}_${iy + 1}_${iz}`, `BY${ix}_${iy}_${iz}`, `BY${ix + 1}_${iy}_${iz}`];
      if (edges.some(e => !members[e])) omitPanels.add(`${ix}_${iy}_${iz}`);
    }
    return { cfg, xs, ys, zs, members, nodes, dropped, omitPanels };
  }

  // ---------------------------------------------------------------- free 3D model
  // cfg.type = "free": nodes [[id,x,y,z]], members [{id,i,j,b,h,role}], panels [{nodes:[ids], t?}], supports [[id,"fixed"|"pinned"]]
  function buildFree(cfg) {
    const all = {}, members = {}, over = cfg.member_overrides || {}, omit = new Set(cfg.omit || []);
    for (const [id, x, y, z] of cfg.nodes) all[String(id)] = { key: String(id), idx: [+x, +y, +z], p: [+x, +y, +z] };
    (cfg.members || []).forEach((mm, k) => {
      const name = String(mm.id || `M${k + 1}`), a = String(mm.i), b = String(mm.j);
      if (omit.has(name) || !all[a] || !all[b] || a === b) return;
      let pi = all[a].p, pj = all[b].p, ni = a, nj = b;
      const L = Math.hypot(pj[0] - pi[0], pj[1] - pi[1], pj[2] - pi[2]); if (L < 1e-6) return;
      const steep = Math.abs(pj[2] - pi[2]) / L;
      const kind = mm.role === "column" ? "column" : mm.role === "beam" ? "beam" : (steep >= 0.7 ? "column" : "beam");
      if (kind === "column" && pj[2] < pi[2]) { [pi, pj, ni, nj] = [pj, pi, nj, ni]; }   // columns run bottom -> top
      const o = over[name] || {};
      members[name] = { name, kind, i: pi.slice(), j: pj.slice(), b: +o.b || +mm.b || 0.4, h: +o.h || +mm.h || 0.6, ni: [ni], nj: [nj], length: L, line: "", level: 0, free: true };
    });
    const zmin = Math.min(...Object.values(all).map(n => n.p[2]));
    const supports = {};
    if (cfg.supports && cfg.supports.length) for (const [id, ty] of cfg.supports) { if (all[String(id)]) supports[String(id)] = ty === "pinned" ? "pinned" : "fixed"; }
    else for (const n of Object.values(all)) if (n.p[2] <= zmin + 1e-6) supports[n.key] = "fixed";
    // keep members connected to a support
    const adj = new Map(); for (const m of Object.values(members)) for (const [a, b] of [[m.ni[0], m.nj[0]], [m.nj[0], m.ni[0]]]) { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(b); }
    const seen = new Set(Object.keys(supports).filter(k => adj.has(k))), st = [...seen];
    while (st.length) { const k = st.pop(); for (const b of adj.get(k) || []) if (!seen.has(b)) { seen.add(b); st.push(b); } }
    const dropped = []; for (const m of Object.values(members)) if (!seen.has(m.ni[0])) { dropped.push(m.name); delete members[m.name]; }
    if (!Object.keys(members).length) throw new Error("No member is connected to a support.");
    const nodes = {}; for (const m of Object.values(members)) for (const k of [m.ni[0], m.nj[0]]) nodes[k] = all[k];
    for (const k of Object.keys(supports)) if (!nodes[k]) delete supports[k];
    // storey-like levels by clustering node heights (5 cm)
    const zsU = [...new Set(Object.values(nodes).map(n => Math.round(n.p[2] * 20) / 20))].sort((a, b) => a - b);
    const levelOf = z => { let bi = 0; zsU.forEach((v, i) => { if (Math.abs(v - z) < Math.abs(zsU[bi] - z)) bi = i; }); return bi; };
    for (const m of Object.values(members)) m.level = Math.max(1, levelOf(Math.max(m.i[2], m.j[2])));
    const xsA = Object.values(nodes).map(n => n.p[0]), ysA = Object.values(nodes).map(n => n.p[1]);
    const panels = (cfg.panels || []).filter(pn => Array.isArray(pn.nodes) && pn.nodes.length >= 3 && pn.nodes.every(k => nodes[String(k)])).map(pn => ({ nodes: pn.nodes.map(String), t: +pn.t || +(cfg.slab || {}).thickness || 0.15 }));
    return { cfg, free: true, xs: [Math.min(...xsA), Math.max(...xsA)], ys: [Math.min(...ysA), Math.max(...ysA)], zs: zsU.length > 1 ? zsU : [zsU[0], zsU[0] + 1], members, nodes, supports, panels, dropped, omitPanels: new Set(), levelOf };
  }
  function freeLoads(fr, nodeList, code, gravity, ltype, dirs) {
    const cfg = fr.cfg, loads = cfg.loads || {}, mload = {}, Wn = {}, Qn = {}, nodalLoads = [];
    for (const k in fr.nodes) { Wn[k] = 0; Qn[k] = 0; }
    for (const n in fr.members) mload[n] = { G: { tr: [], ax: 0 }, Q: { tr: [], ax: 0 } };
    const udl = (m, w, cs) => { // w in kN/m acting in global -Z, split into the local transverse and axial parts
      const R = localAxes(m), wy = -w * R[1][2], wx = -w * R[0][2];
      mload[m.name][cs].tr.push([0, m.length, wy, wy]); mload[m.name][cs].ax += wx;
      (cs === "G" ? Wn : Qn)[m.ni[0]] += w * m.length / 2; (cs === "G" ? Wn : Qn)[m.nj[0]] += w * m.length / 2;
    };
    for (const m of Object.values(fr.members)) udl(m, m.b * m.h * GAMMA, "G");
    const byPair = {}; for (const m of Object.values(fr.members)) byPair[[m.ni[0], m.nj[0]].sort().join("|")] = m;
    const zTop = fr.zs[fr.zs.length - 1];
    for (const pn of fr.panels) {
      const P = pn.nodes.map(k => fr.nodes[k].p);
      let ax = 0, ay = 0, az = 0; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length]; ax += (a[1] - b[1]) * (a[2] + b[2]); ay += (a[2] - b[2]) * (a[0] + b[0]); az += (a[0] - b[0]) * (a[1] + b[1]); }
      const Atrue = Math.hypot(ax, ay, az) / 2, Aproj = Math.abs(az) / 2, roof = Math.max(...P.map(p => p[2])) >= zTop - 0.05;
      const fin = +(roof ? loads.roof_finishes_kPa : loads.finishes_kPa) || (roof ? 2 : 1.5), live = +(roof ? loads.roof_live_kPa : loads.live_kPa) || (roof ? 1 : 2);
      const tot = { G: pn.t * GAMMA * Atrue + fin * Aproj, Q: live * Aproj };
      const edges = P.map((a, k) => [pn.nodes[k], pn.nodes[(k + 1) % P.length], Math.hypot(...a.map((v, i) => P[(k + 1) % P.length][i] - v))]);
      const per = edges.reduce((s2, e) => s2 + e[2], 0);
      for (const cs of ["G", "Q"]) for (const [a, b, Le] of edges) {   // panel load to its edges in proportion to edge length
        const m = byPair[[a, b].sort().join("|")], F = tot[cs] * Le / per;
        if (m) udl(m, F / m.length, cs);
        else for (const k of [a, b]) { nodalLoads.push([cs, k, 2, -F / 2]); (cs === "G" ? Wn : Qn)[k] += F / 2; }
      }
    }
    const psi2 = combos(code, gravity, [], ltype).psi2, z0 = fr.zs[0];
    const levelNodes = {}, levelW = {};
    for (let iz = 1; iz < fr.zs.length; iz++) { levelNodes[iz] = []; levelW[iz] = 0; }
    for (const nd of nodeList) { const iz = fr.levelOf(nd.p[2]); if (nd.support || iz < 1) continue; levelNodes[iz].push(nd); levelW[iz] += Wn[nd.key] + psi2 * Qn[nd.key]; }
    const latCases = [], latForces = {}; let latInfo = null;
    const lat = cfg.lateral || {}, freeN = nodeList.filter(nd => !nd.support);
    if (ltype === "seismic") {   // lateral force method on nodal masses: F_i = V W_i z_i / Σ W z
      const Cs = seismicCs(code, lat), Wt = freeN.reduce((s2, nd) => s2 + Wn[nd.key] + psi2 * Qn[nd.key], 0), V = Cs * Wt;
      const den = freeN.reduce((s2, nd) => s2 + (Wn[nd.key] + psi2 * Qn[nd.key]) * (nd.p[2] - z0), 0) || 1;
      for (const d of dirs) {
        const c = "E" + d.toUpperCase(); latCases.push(c); latForces[c] = {};
        for (let iz = 1; iz < fr.zs.length; iz++) latForces[c][iz] = 0;
        for (const nd of freeN) { const F = V * (Wn[nd.key] + psi2 * Qn[nd.key]) * (nd.p[2] - z0) / den; if (!F) continue; nodalLoads.push([c, nd.key, d === "x" ? 0 : 1, F]); const iz = fr.levelOf(nd.p[2]); if (iz >= 1) latForces[c][iz] += F; }
      }
      latInfo = { Cs, W: Wt, V };
    } else if (ltype === "wind") {
      const qp = +lat.q_kPa || 0.8, cf = +lat.Cf || 1.3, zs = fr.zs, top = zs.length - 1;
      for (const d of dirs) {
        const c = "W" + d.toUpperCase(); latCases.push(c); latForces[c] = {};
        const width = d === "x" ? fr.ys[1] - fr.ys[0] : fr.xs[1] - fr.xs[0];
        for (let iz = 1; iz < zs.length; iz++) {
          const ns = levelNodes[iz]; if (!ns.length) { latForces[c][iz] = 0; continue; }
          const F = qp * cf * Math.max(width, 1) * ((zs[iz] - zs[iz - 1]) / 2 + (iz < top ? (zs[iz + 1] - zs[iz]) / 2 : 0)); latForces[c][iz] = F;
          for (const nd of ns) nodalLoads.push([c, nd.key, d === "x" ? 0 : 1, F / ns.length]);
        }
      }
      latInfo = { q_kPa: qp, Cf: cf };
    }
    return { mload, levelW, levelNodes, latCases, latForces, latInfo, nodalLoads };
  }

  // ---------------------------------------------------------------- FE
  function localAxes(m) {
    const d = [m.j[0] - m.i[0], m.j[1] - m.i[1], m.j[2] - m.i[2]], L = m.length;
    const ex = d.map(v => v / L);
    // local y: global X for (near-)vertical members, otherwise the upward direction in the vertical plane of the member
    let ey;
    if (Math.abs(ex[2]) > 0.999) ey = [1, 0, 0];
    else { const u = [-ex[2] * ex[0], -ex[2] * ex[1], 1 - ex[2] * ex[2]], l = Math.hypot(...u); ey = u.map(v => v / l); }
    const ez = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]];
    return [ex, ey, ez];
  }

  function sectionProps(m, k) {
    const b = m.b, h = m.h, A = b * h;
    let Iz, Iy;
    if (m.kind === "column") { Iz = h * b ** 3 / 12; Iy = b * h ** 3 / 12; } else { Iz = b * h ** 3 / 12; Iy = h * b ** 3 / 12; }
    const a = Math.max(b, h), c = Math.min(b, h);
    const J = a * c ** 3 * (1 / 3 - 0.21 * c / a * (1 - c ** 4 / (12 * a ** 4)));
    return { A, Iy: Iy * k, Iz: Iz * k, J: J * k };
  }

  function kLocal(E, G, A, Iy, Iz, J, L) {
    const k = Array.from({ length: 12 }, () => new Float64Array(12));
    const set = (i, j, v) => { k[i][j] += v; if (i !== j) k[j][i] += v; };
    const EA = E * A / L, GJ = G * J / L;
    set(0, 0, EA); set(0, 6, -EA); set(6, 6, EA);
    set(3, 3, GJ); set(3, 9, -GJ); set(9, 9, GJ);
    const z12 = 12 * E * Iz / L ** 3, z6 = 6 * E * Iz / L ** 2, z4 = 4 * E * Iz / L, z2 = 2 * E * Iz / L;
    set(1, 1, z12); set(1, 5, z6); set(1, 7, -z12); set(1, 11, z6);
    set(5, 5, z4); set(5, 7, -z6); set(5, 11, z2);
    set(7, 7, z12); set(7, 11, -z6); set(11, 11, z4);
    const y12 = 12 * E * Iy / L ** 3, y6 = 6 * E * Iy / L ** 2, y4 = 4 * E * Iy / L, y2 = 2 * E * Iy / L;
    set(2, 2, y12); set(2, 4, -y6); set(2, 8, -y12); set(2, 10, -y6);
    set(4, 4, y4); set(4, 8, y6); set(4, 10, y2);
    set(8, 8, y12); set(8, 10, y6); set(10, 10, y4);
    return k;
  }

  // piecewise-linear transverse load pieces [x1,x2,w1,w2] (w in local +y) -> equivalent nodal loads
  const GP = [[-0.7745966692414834, 0.5555555555555556], [0, 0.8888888888888888], [0.7745966692414834, 0.5555555555555556]];
  function equivTransverse(pieces, L) {
    let F = [0, 0, 0, 0];
    for (const [x1, x2, w1, w2] of pieces) {
      const h = (x2 - x1) / 2, c = (x1 + x2) / 2;
      for (const [g, wt] of GP) {
        const x = c + g * h, q = w1 + (w2 - w1) * (x - x1) / (x2 - x1 || 1), s = x / L;
        const N = [1 - 3 * s * s + 2 * s ** 3, L * (s - 2 * s * s + s ** 3), 3 * s * s - 2 * s ** 3, L * (-s * s + s ** 3)];
        for (let i = 0; i < 4; i++) F[i] += N[i] * q * wt * h;
      }
    }
    return F; // [Fy_i, Mz_i, Fy_j, Mz_j]
  }
  // integrals of load from 0..x: Q(x)=∫q, Mq(x)=∫(x-s)q ds
  function loadIntegrals(pieces, x) {
    let Q = 0, M = 0;
    for (const [x1, x2, w1, w2] of pieces) {
      if (x <= x1) continue;
      const b = Math.min(x, x2), slope = (w2 - w1) / ((x2 - x1) || 1);
      const qa = w1, qb = w1 + slope * (b - x1), len = b - x1;
      const F = (qa + qb) / 2 * len;
      const xc = len > 0 ? x1 + len * (qa + 2 * qb) / (3 * (qa + qb || 1e-12)) : x1;
      const xcen = Math.abs(qa + qb) < 1e-12 ? x1 + len / 2 : xc;
      Q += F; M += F * (x - xcen);
    }
    return [Q, M];
  }

  function solveBanded(n, bw, entries, rhsList) {
    // symmetric positive definite banded Cholesky. band[i][k] = K[i][i+k], k=0..bw
    const W = bw + 1, A = new Float64Array(n * W);
    for (const [i, j, v] of entries) { const a = Math.min(i, j), b = Math.max(i, j); A[a * W + (b - a)] += v; }
    for (let i = 0; i < n; i++) {
      // A[i][i..] already reduced by previous rows
      let d = A[i * W];
      if (!(d > 1e-12)) throw new Error("结构不稳定（刚度矩阵奇异）：请检查是否缺少柱或梁。");
      d = Math.sqrt(d); A[i * W] = d;
      const lim = Math.min(bw, n - 1 - i);
      for (let k = 1; k <= lim; k++) A[i * W + k] /= d;
      for (let k = 1; k <= lim; k++) {
        const lik = A[i * W + k]; if (lik === 0) continue;
        const r = i + k;
        for (let m = k; m <= lim; m++) A[r * W + (m - k)] -= lik * A[i * W + m];
      }
    }
    return rhsList.map(b0 => {
      const y = Float64Array.from(b0);
      for (let i = 0; i < n; i++) { y[i] /= A[i * W]; const lim = Math.min(bw, n - 1 - i); for (let k = 1; k <= lim; k++) y[i + k] -= A[i * W + k] * y[i]; }
      for (let i = n - 1; i >= 0; i--) { const lim = Math.min(bw, n - 1 - i); let s = y[i]; for (let k = 1; k <= lim; k++) s -= A[i * W + k] * y[i + k]; y[i] = s / A[i * W]; }
      return y;
    });
  }

  // deflection relative to the chord from a moment diagram (n points over L): v'' = M/EI, v(0)=v(L)=0
  function relDefl(M, L, EI) {
    const n = M.length, h = L / (n - 1), th = [0], v = [0];
    for (let k = 1; k < n; k++) th.push(th[k - 1] + (M[k - 1] + M[k]) / 2 * h / EI);
    for (let k = 1; k < n; k++) v.push(v[k - 1] + (th[k - 1] + th[k]) / 2 * h);
    return v.map((y, k) => y - v[n - 1] * k / (n - 1));
  }
  function analyze(fr, opts) {
    const cfg = fr.cfg, code = cfg.code === "GB50010" ? "GB50010" : "EC2";
    const mat = materials(code, cfg.concrete, cfg.steel);
    const gravity = opts.gravity, ltype = opts.lateral, dirs = opts.dirs;
    const E = mat.Ec * 1000, G = E / 2.4;
    const cracked = (cfg.options || {}).cracked !== false;
    const xs = fr.xs, ys = fr.ys, zs = fr.zs, top = zs.length - 1;
    const loads = cfg.loads || {}, slab = cfg.slab || {}, t = +slab.thickness || 0.15;
    const omitPanels = fr.omitPanels;
    const gk = iz => t * GAMMA + (+(iz === top ? loads.roof_finishes_kPa : loads.finishes_kPa) || (iz === top ? 2.0 : 1.5));
    const qk = iz => { const v = iz === top ? loads.roof_live_kPa : loads.live_kPa; return v == null || v === "" ? (iz === top ? 1.0 : 2.0) : +v; };

    // DOF numbering: base nodes fixed
    const nodeList = Object.values(fr.nodes).sort((a, b) => (a.idx[2] - b.idx[2]) || (a.idx[1] - b.idx[1]) || (a.idx[0] - b.idx[0]));
    let ndof = 0;
    // supports: grid models fix the ground level; free models list fixed or pinned nodes
    for (const nd of nodeList) {
      const sup = fr.free ? fr.supports[nd.key] : (nd.idx[2] === 0 ? "fixed" : null);
      nd.support = sup || null; nd.fixed = sup === "fixed";
      const fix = sup === "fixed" ? [1, 1, 1, 1, 1, 1] : sup === "pinned" ? [1, 1, 1, 0, 0, 0] : [0, 0, 0, 0, 0, 0];
      nd.dof = fix.map(f => f ? null : ndof++);
      if (nd.dof.every(v => v === null)) nd.dof = null;
    }
    const caseNames = ["G", "Q"];
    if (fr.free) return analyzeRest(fr, opts, { mat, code, gravity, ltype, dirs, E, G, cracked, nodeList, ndof, caseNames, ...freeLoads(fr, nodeList, code, gravity, ltype, dirs) });
    // member load pieces per case
    const mload = {};  // name -> {G:{tr:[],ax:0}, Q:{...}}
    const W = {}, Qlev = {};
    for (let iz = 1; iz < zs.length; iz++) { W[iz] = 0; Qlev[iz] = 0; }
    for (const n in fr.members) mload[n] = { G: { tr: [], ax: 0 }, Q: { tr: [], ax: 0 } };
    const addPieces = (name, pieces, cs) => { if (!mload[name]) return; for (const p of pieces) mload[name][cs].tr.push([p[0], p[1], -p[2], -p[3]]); };
    const edge = (L, a, peak) => L <= a + 1e-9 ? [[0, L / 2, 0, peak], [L / 2, L, peak, 0]] : [[0, a / 2, 0, peak], [a / 2, L - a / 2, peak, peak], [L - a / 2, L, peak, 0]];
    for (let iz = 1; iz < zs.length; iz++) for (let iy = 0; iy < ys.length - 1; iy++) for (let ix = 0; ix < xs.length - 1; ix++) {
      if (omitPanels.has(`${ix}_${iy}_${iz}`)) continue;
      const lx = xs[ix + 1] - xs[ix], ly = ys[iy + 1] - ys[iy], a = Math.min(lx, ly);
      for (const [cs, q] of [["G", gk(iz)], ["Q", qk(iz)]]) {
        const ex = edge(lx, a, q * a / 2), ey = edge(ly, a, q * a / 2);
        addPieces(`BX${ix}_${iy}_${iz}`, ex, cs); addPieces(`BX${ix}_${iy + 1}_${iz}`, ex, cs);
        addPieces(`BY${ix}_${iy}_${iz}`, ey, cs); addPieces(`BY${ix + 1}_${iy}_${iz}`, ey, cs);
      }
      W[iz] += gk(iz) * lx * ly; Qlev[iz] += qk(iz) * lx * ly;
    }
    const facade = +loads.facade_line_kN_m || 0;
    for (const m of Object.values(fr.members)) {
      if (m.kind === "column") {
        const w = m.b * m.h * GAMMA; mload[m.name].G.ax = -w; // along local x (up) -> downward = negative
        W[m.level] += w * m.length / 2; if (m.level - 1 >= 1) W[m.level - 1] += w * m.length / 2;
      } else {
        let w = m.b * Math.max(m.h - t, 0) * GAMMA;
        const onEdge = (m.kind === "beam_x" && (m.i[1] === ys[0] || m.i[1] === ys[ys.length - 1])) || (m.kind === "beam_y" && (m.i[0] === xs[0] || m.i[0] === xs[xs.length - 1]));
        if (onEdge && m.level !== top) w += facade;
        mload[m.name].G.tr.push([0, m.length, -w, -w]); W[m.level] += w * m.length;
      }
    }
    const cmb0 = combos(code, gravity, [], ltype);
    const levelW = {}; for (const iz in W) levelW[iz] = W[iz] + cmb0.psi2 * Qlev[iz];
    const levelNodes = {}; for (let iz = 1; iz < zs.length; iz++) levelNodes[iz] = nodeList.filter(n => n.idx[2] === iz);
    const nodal = {}; // case -> Float64Array
    const lat = cfg.lateral || {};
    const latCases = [], latForces = {};
    let latInfo = null;
    if (ltype === "seismic") {
      const Cs = seismicCs(code, lat), Wt = Object.values(levelW).reduce((a, b) => a + b, 0), V = Cs * Wt;
      let den = 0; for (const iz in levelW) den += levelW[iz] * (zs[iz] - zs[0]);
      for (const d of dirs) {
        const c = "E" + d.toUpperCase(); latCases.push(c); latForces[c] = {};
        for (const iz in levelW) latForces[c][iz] = V * levelW[iz] * (zs[iz] - zs[0]) / den;
      }
      latInfo = { Cs, W: Wt, V };
    } else if (ltype === "wind") {
      const qp = +lat.q_kPa || 0.8, cf = +lat.Cf || 1.3;
      for (const d of dirs) {
        const c = "W" + d.toUpperCase(); latCases.push(c); latForces[c] = {};
        const width = d === "x" ? ys[ys.length - 1] - ys[0] : xs[xs.length - 1] - xs[0];
        for (let iz = 1; iz < zs.length; iz++) {
          const below = (zs[iz] - zs[iz - 1]) / 2, above = iz < top ? (zs[iz + 1] - zs[iz]) / 2 : (+lat.parapet_m || 0);
          latForces[c][iz] = qp * cf * width * (below + above);
        }
      }
      latInfo = { q_kPa: qp, Cf: cf };
    }
    return analyzeRest(fr, opts, { mat, code, gravity, ltype, dirs, E, G, cracked, nodeList, ndof, caseNames, mload, levelW, levelNodes, latCases, latForces, latInfo, nodalLoads: null });
  }
  function analyzeRest(fr, opts, ctx) {
    const { mat, code, gravity, ltype, dirs, E, G, cracked, nodeList, caseNames, mload, levelW, levelNodes, latCases, latForces, latInfo } = ctx;
    let ndof = ctx.ndof; const nodal = {};
    const allCases = caseNames.concat(latCases);
    for (const c of allCases) nodal[c] = new Float64Array(ndof);
    if (ctx.nodalLoads) for (const [c, key, k, v] of ctx.nodalLoads) { const nd = fr.nodes[key]; if (nd.dof && nd.dof[k] != null) nodal[c][nd.dof[k]] += v; }
    for (const c of latCases) for (const iz in latForces[c]) {
      const ns = levelNodes[iz]; if (!ns.length) continue;
      const f = latForces[c][iz] / ns.length, k = c.endsWith("X") ? 0 : 1;
      if (!fr.free) for (const nd of ns) nodal[c][nd.dof[k]] += f;
    }

    // assemble
    const entries = []; let bw = 0;
    const elem = {};
    for (const m of Object.values(fr.members)) {
      const sp = sectionProps(m, cracked ? (m.kind === "column" ? 0.7 : 0.5) : 1);
      const kl = kLocal(E, G, sp.A, sp.Iy, sp.Iz, sp.J, m.length);
      const R = localAxes(m);
      // T (12x12) blocks of R; k_g = T^T k T
      const kg = Array.from({ length: 12 }, () => new Float64Array(12));
      const tmp = Array.from({ length: 12 }, () => new Float64Array(12));
      for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { // tmp = k * T
        const bj = Math.floor(j / 3), cj = j % 3; let s = 0;
        for (let r = 0; r < 3; r++) s += kl[i][bj * 3 + r] * R[r][cj];
        tmp[i][j] = s;
      }
      for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { // kg = T^T * tmp
        const bi = Math.floor(i / 3), ci = i % 3; let s = 0;
        for (let r = 0; r < 3; r++) s += R[r][ci] * tmp[bi * 3 + r][j];
        kg[i][j] = s;
      }
      const ni = fr.nodes[m.ni.join("_")], nj = fr.nodes[m.nj.join("_")];
      const map = [];
      for (const nd of [ni, nj]) for (let k = 0; k < 6; k++) map.push(nd.dof && nd.dof[k] != null ? nd.dof[k] : -1);
      for (let a = 0; a < 12; a++) { if (map[a] < 0) continue; for (let b = a; b < 12; b++) { if (map[b] < 0 || kg[a][b] === 0) continue; entries.push([map[a], map[b], kg[a][b]]); bw = Math.max(bw, Math.abs(map[a] - map[b])); } }
      // equivalent nodal loads
      const feq = {};
      for (const c of caseNames) {
        const L = m.length, ml = mload[m.name][c];
        const f = new Float64Array(12);
        if (ml.tr.length) { const [a, b, cc, d] = equivTransverse(ml.tr, L); f[1] = a; f[5] = b; f[7] = cc; f[11] = d; }
        if (ml.ax) { f[0] += ml.ax * L / 2; f[6] += ml.ax * L / 2; }
        feq[c] = f;
        for (let a = 0; a < 12; a++) { if (map[a] < 0) continue; const bi = Math.floor(a / 3), ci = a % 3; let s = 0; for (let r = 0; r < 3; r++) s += R[r][ci] * f[bi * 3 + r]; nodal[c][map[a]] += s; }
      }
      elem[m.name] = { kl, R, map, feq, L: m.length, EIz: E * sp.Iz, EIy: E * sp.Iy };
    }
    // entries for diag duplicates: handled by summation in solver (both triangles not duplicated since b>=a)
    const disp = solveBanded(ndof, bw, entries, allCases.map(c => nodal[c]));
    const D = {}; allCases.forEach((c, i) => D[c] = disp[i]);

    // member end forces per case (local)
    const npt = 21;
    const caseRes = {}; // member -> case -> {N[], V[], M[], My_end, Mz_end}
    // equilibrium bookkeeping: support reactions and applied load resultants per case (global x, y, z)
    const reac = {}, applied = {};
    for (const c of allCases) { reac[c] = [0, 0, 0]; applied[c] = [0, 0, 0]; }
    if (fr.free) { for (const [c, , k, v] of ctx.nodalLoads) applied[c][k] += v; }
    else for (const c of latCases) for (const iz in latForces[c]) if (levelNodes[iz].length) applied[c][c.endsWith("X") ? 0 : 1] += latForces[c][iz];
    for (const m of Object.values(fr.members)) {
      const e = elem[m.name]; caseRes[m.name] = {};
      for (const c of caseNames) {
        const ml = mload[m.name][c]; let wy = 0;
        for (const [x1, x2, w1, w2] of ml.tr) wy += (w1 + w2) / 2 * (x2 - x1);
        for (let a = 0; a < 3; a++) applied[c][a] += e.R[1][a] * wy + e.R[0][a] * ml.ax * e.L;
      }
      const supI = !!fr.nodes[m.ni.join("_")].support, supJ = !!fr.nodes[m.nj.join("_")].support;
      for (const c of allCases) {
        const dg = e.map.map(k => k < 0 ? 0 : D[c][k]);
        const dl = new Float64Array(12);
        for (let b = 0; b < 4; b++) for (let r = 0; r < 3; r++) { let s = 0; for (let q = 0; q < 3; q++) s += e.R[r][q] * dg[b * 3 + q]; dl[b * 3 + r] = s; }
        const f = new Float64Array(12);
        for (let i = 0; i < 12; i++) { let s = 0; for (let j = 0; j < 12; j++) s += e.kl[i][j] * dl[j]; f[i] = s - (e.feq[c] ? e.feq[c][i] : 0); }
        if (supI) for (let a = 0; a < 3; a++) reac[c][a] += e.R[0][a] * f[0] + e.R[1][a] * f[1] + e.R[2][a] * f[2];
        if (supJ) for (let a = 0; a < 3; a++) reac[c][a] += e.R[0][a] * f[6] + e.R[1][a] * f[7] + e.R[2][a] * f[8];
        const tr = mload[m.name][c] ? mload[m.name][c].tr : [], ax = mload[m.name][c] ? mload[m.name][c].ax : 0;
        const M = [], V = [], N = [], My = [], Vz = [];
        for (let k = 0; k < npt; k++) {
          const x = e.L * k / (npt - 1), [Q, Mq] = loadIntegrals(tr, x);
          M.push(-f[5] + f[1] * x + Mq);   // moment in local x-y plane, sagging (+ = tension on -y side)
          V.push(f[1] + Q);                // shear along local y
          N.push(f[0] + ax * x);           // compression positive
          My.push(-f[4] - f[2] * x);       // moment in local x-z plane (columns: bending along global y)
          Vz.push(f[2]);
        }
        caseRes[m.name][c] = { M, V, N, My, Vz, Mz: [-f[5], f[11]], MyE: [f[4], -f[10]], VzMax: Math.max(Math.abs(f[2]), Math.abs(f[8])) };
      }
    }
    const cmb = combos(code, gravity, latCases, ltype);
    const lin = (name, fac, key) => {
      const out = new Array(caseRes[name].G[key].length).fill(0);
      for (const c in fac) { const a = caseRes[name][c][key]; for (let i = 0; i < a.length; i++) out[i] += fac[c] * a[i]; }
      return out;
    };
    const zs = fr.zs;
    const res = { members: {}, drift: {}, meta: { code, mat, gravity, lateral: ltype, dirs, combos: cmb.uls, sls: cmb.sls, levelW, latForces, latInfo } };
    for (const m of Object.values(fr.members)) {
      const r = { kind: m.kind, combos: {} };
      for (const [cn, fac] of Object.entries(cmb.uls)) {
        const M = lin(m.name, fac, "M"), V = lin(m.name, fac, "V"), N = lin(m.name, fac, "N");
        // both sets for every member: beams may be re-designed as columns (inclined, compressed), and vice versa
        const My = lin(m.name, fac, "My"), Vz = Math.max(...lin(m.name, fac, "Vz").map(Math.abs)), Vy = Math.max(...V.map(Math.abs));
        const colq = { N_max_comp: Math.max(Math.max(...N), 0), N_min_comp: Math.min(...N), M_b: Math.max(...M.map(Math.abs)), M_h: Math.max(...My.map(Math.abs)), Vcol: Math.max(Vy, Vz) };
        const beamq = { M_sag: Math.max(Math.max(...M), 0), M_hog_i: Math.max(-M[0], 0), M_hog_j: Math.max(-M[M.length - 1], 0), diagram: M };
        r.combos[cn] = Object.assign(colq, beamq, { V: m.kind === "column" ? Math.max(Vy, Vz) : Vy });
      }
      res.members[m.name] = r;
    }
    // SLS beam deflection (G+Q) using nodal + local cubic: approx from mid displacement relative to chord
    // storey drift
    for (const [cn, fac] of Object.entries(cmb.sls)) {
      if (cn === "SLS_char") continue;
      const rows = []; let prev = [0, 0];
      for (let iz = 1; iz < zs.length; iz++) {
        const ns = levelNodes[iz]; let ux = 0, uy = 0;
        if (!ns.length) continue;
        for (const nd of ns) for (const c in fac) { ux += fac[c] * (nd.dof && nd.dof[0] != null ? D[c][nd.dof[0]] : 0); uy += fac[c] * (nd.dof && nd.dof[1] != null ? D[c][nd.dof[1]] : 0); }
        ux /= ns.length; uy /= ns.length;
        const h = zs[iz] - zs[iz - 1];
        rows.push({ level: iz, ux: ux * 1000, uy: uy * 1000, ratio: Math.max(Math.abs(ux - prev[0]), Math.abs(uy - prev[1])) / h });
        prev = [ux, uy];
      }
      res.drift[cn] = rows;
    }
    // reactions check: sum vertical of ULS_G = sum of applied loads
    // SLS beam deflection relative to chord, exact for Euler-Bernoulli: v'' = M / EI
    if (cmb.sls.SLS_char) for (const m of Object.values(fr.members)) {
      if (m.kind === "column") continue;
      const Mc = lin(m.name, cmb.sls.SLS_char, "M");
      res.members[m.name].defl_mm = Math.max(...relDefl(Mc, m.length, elem[m.name].EIz).map(Math.abs)) * 1000;
    }
    res.equilibrium = allCases.map(c => {
      const app = applied[c], R = reac[c], mag = Math.max(Math.hypot(...app), 1e-9);
      const resid = Math.hypot(app[0] + R[0], app[1] + R[1], app[2] + R[2]);
      return { case: c, applied: app, reaction: R, residual: resid, ratio: resid / mag, ok: resid / mag < 1e-6 };
    });
    res.D = D; res.nodeList = nodeList; res.caseRes = caseRes; res.cases = allCases; res.elem = elem; res.npt = npt;
    return res;
  }

  // ---------------------------------------------------------------- design
  const xlimRatio = mat => mat.code === "EC2" ? 0.45 : (mat.fyk >= 500 ? 0.482 : 0.518) / mat.lam;
  function flexureAs(Mk, b, d, mat, d2 = 50) {
    const M = Math.abs(Mk) * 1e6; if (M < 1e-6) return [0, 0];
    const { lam, eta, fcd, fyd } = mat, xl = xlimRatio(mat) * d;
    const Ml = eta * fcd * b * lam * xl * (d - lam * xl / 2);
    if (M <= Ml) { const y = d - Math.sqrt(Math.max(d * d - 2 * M / (eta * fcd * b), 0)); const z = Math.min(d - y / 2, 0.95 * d); return [M / (fyd * z), 0]; }
    const As2 = (M - Ml) / (fyd * (d - d2));
    return [Ml / (fyd * (d - lam * xl / 2)) + As2, As2];
  }
  const beamAsMin = (b, h, d, mat) => mat.code === "EC2" ? Math.max(0.26 * mat.fctm / mat.fyk * b * d, 0.0013 * b * d) : Math.max(0.002, 0.45 * mat.fctd / mat.fyd) * b * h;
  // clear spacing rule shared with the detailing checks: EC2 §8.2 max(φ, 25); GB 50010 §9.2.1 bottom max(25, φ), top max(30, 1.5φ)
  const clearRule = (code, phi, top) => code === "EC2" ? Math.max(phi, 25) : (top ? Math.max(30, 1.5 * phi) : Math.max(25, phi));
  // link mandrel (same rule as the detailing module) and the inset of a corner bar that sits inside the link bend
  const linkMandrel = (dst, mat) => mat.code === "EC2" ? (dst <= 16 ? 4 * dst : 7 * dst) : (mat.fyk >= 500 ? (dst < 28 ? 6 * dst : 7 * dst) : 4 * dst);
  function cornerInset(phi, dst, mat) { const Ds = Math.max(linkMandrel(dst, mat), phi), R = Ds / 2 + dst / 2; return (R - dst / 2 - phi / 2) * (1 - Math.SQRT1_2); }
  function chooseBars(As, b, cover, dst, mat, top, maxLayers = 2) {
    let best = null; const code = mat.code;
    for (const phi of BARS) {
      const clear = clearRule(code, phi, top), nfit = Math.floor((b - 2 * cover - 2 * dst - 2 * cornerInset(phi, dst, mat) + clear) / (phi + clear));
      if (nfit < 2) continue;
      for (let layers = 1; layers <= maxLayers; layers++) {
        const n = Math.max(2, Math.ceil(As / area(phi)));
        if (n <= nfit * layers) { const key = layers * 1e9 + n * area(phi); if (!best || key < best.key) best = { key, n, d: phi, layers, As: Math.round(n * area(phi)) }; break; }
      }
    }
    if (best) delete best.key;
    return best;
  }
  function stirrups(Vk, b, d, h, Asl, mat, seismic, legs = 2) {
    const V = Math.abs(Vk) * 1e3, { fck, fcd, fywd, fyk } = mat;
    let VRdc, VRdmax, Asw, smax;
    if (mat.code === "EC2") {
      const k = Math.min(1 + Math.sqrt(200 / d), 2), rho = Math.min(Asl / (b * d), 0.02);
      VRdc = Math.max(0.12 * k * Math.cbrt(100 * rho * fck), 0.035 * k ** 1.5 * Math.sqrt(fck)) * b * d;
      let cot = 2.5; const nu1 = 0.6 * (1 - fck / 250);
      VRdmax = b * 0.9 * d * nu1 * fcd / (cot + 1 / cot);
      if (V > VRdmax) { cot = 1; VRdmax = b * 0.9 * d * nu1 * fcd / 2; }
      Asw = Math.max(V > VRdc ? V / (0.9 * d * fywd * cot) : 0, 0.08 * Math.sqrt(fck) / fyk * b);
      smax = Math.min(0.75 * d, 300);
    } else {
      VRdc = 0.7 * mat.fctd * b * d; VRdmax = 0.25 * fcd * b * d;
      Asw = Math.max(V > VRdc ? (V - VRdc) / (fywd * d) : 0, 0.24 * mat.fctd / fywd * b);
      smax = h <= 500 ? 200 : h <= 800 ? 250 : 300;
    }
    let phi, s;
    for (phi of STIRR) { s = Math.floor(Math.min(legs * area(phi) / Math.max(Asw, 1e-9), smax) / 25) * 25; if (s >= 100) break; }
    s = Math.max(s, 75);
    let sEnd = s, endLen = 0;
    if (seismic) { sEnd = Math.max(Math.floor(Math.min(s, h / 4, 150) / 25) * 25, 75); endLen = Math.max(1.5 * h, 500); }
    return { d: phi, legs, s_mid: s, s_end: sEnd, end_len: Math.round(endLen), VEd: V / 1e3, VRdc: VRdc / 1e3, VRdmax: VRdmax / 1e3, ok: V <= VRdmax };
  }
  function designBeam(m, env, mat, seismic) {
    // two deterministic passes: pass 1 assumes Ø10 links; pass 2 re-lays the main bars with the link diameter actually chosen
    let dst = 10, out = null;
    for (let pass = 0; pass < 2; pass++) {
      out = designBeamPass(m, env, mat, seismic, dst);
      if (out.stirrups.d === dst) break;
      dst = out.stirrups.d;
    }
    return out;
  }
  function designBeamPass(m, env, mat, seismic, dst) {
    const b = m.b * 1000, h = m.h * 1000, cover = mat.cover * 1000, d = h - cover - dst - 10;
    const out = { checks: [], ok: true, bars: {} };
    const Asmin = beamAsMin(b, h, d, mat), Asmax = 0.04 * b * h;
    for (const [key, M] of [["bottom", env.M_sag], ["top_i", env.M_hog_i], ["top_j", env.M_hog_j]]) {
      const [As1, As2] = flexureAs(M, b, d, mat), As = Math.max(As1, Asmin);
      let sel = chooseBars(As, b, cover, dst, mat, key !== "bottom", key === "bottom" && h >= 1000 ? 3 : 2);
      if (!sel || As > Asmax) { out.ok = false; out.checks.push({ c: "noFit", key, As: Math.round(As) }); sel = sel || { n: 2, d: 32, layers: 2, As: Math.round(2 * area(32)) }; }
      if (As2 > 0) out.checks.push({ c: "compSteel", key, As: Math.round(As2) });
      sel.As_req = Math.round(As); out.bars[key] = sel;
    }
    const pt = Math.max(out.bars.top_i.d, out.bars.top_j.d);
    out.bars.top_cont = { n: 2, d: pt, layers: 1, As: Math.round(2 * area(pt)) };
    const st = stirrups(env.V, b, d, h, out.bars.bottom.As, mat, seismic, b >= 600 ? 4 : 2);
    if (!st.ok) { out.ok = false; out.checks.push({ c: "shear", V: Math.round(st.VEd), Vmax: Math.round(st.VRdmax), widen: true }); }
    if (env.defl_mm != null) { const lim = m.length * 1000 / 250; out.deflection = { mm: env.defl_mm, limit: lim, ok: env.defl_mm <= lim }; if (env.defl_mm > lim) out.checks.push({ c: "defl", mm: +env.defl_mm.toFixed(1), lim: Math.round(lim) }); }
    Object.assign(out, { d_eff: Math.round(d), stirrups: st, M_sag: env.M_sag, M_hog_i: env.M_hog_i, M_hog_j: env.M_hog_j, V: env.V, extra_top_len: Math.round(m.length * 1000 / (mat.code === "EC2" ? 4 : 3)) });
    return out;
  }

  // perimeter layout; corner bars sit inside the link bends (inset δ), face bars touch the straight legs
  function columnLayout(b, h, cover, dst, phi, nb, nh, mat) {
    const a = cover + dst + phi / 2, dl = mat ? cornerInset(phi, dst, mat) : 0, out = [], r1 = v => +v.toFixed(1);
    const cx = b / 2 - a - dl, cy = h / 2 - a - dl;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) out.push([r1(sx * cx), r1(sy * cy)]);
    for (let i = 1; i < nb - 1; i++) { const x = -cx + i * 2 * cx / (nb - 1); out.push([r1(x), r1(-(h / 2 - a))], [r1(x), r1(h / 2 - a)]); }
    for (let j = 1; j < nh - 1; j++) { const y = -cy + j * 2 * cy / (nh - 1); out.push([r1(-(b / 2 - a)), r1(y)], [r1(b / 2 - a), r1(y)]); }
    return out.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  }
  function uniaxialMRd(N, B, Dd, bars, mat) {
    const { lam, eta, fcd, fyd, Es, ecu } = mat;
    const forces = x => {
      const yc = Math.min(lam * x, Dd), Fc = eta * fcd * B * yc; let F = Fc, M = Fc * (Dd / 2 - yc / 2);
      for (const [di, A] of bars) { let sig = Math.max(Math.min(Es * ecu * (x - di) / x, fyd), -fyd); if (di < yc) sig -= eta * fcd; F += sig * A; M += sig * A * (Dd / 2 - di); }
      return [F, M];
    };
    let lo = 1e-3 * Dd, hi = 1e3 * Dd;
    if (N > forces(hi)[0] || N < forces(lo)[0]) return null;
    for (let i = 0; i < 48; i++) { const mid = (lo + hi) / 2; if (forces(mid)[0] < N) lo = mid; else hi = mid; }
    return forces((lo + hi) / 2)[1];
  }
  function columnUtil(Nk, Mb, Mh, b, h, bars, phi, mat) {
    const A = area(phi), N = Nk * 1e3;
    const bx = bars.map(([x]) => [b / 2 - x, A]), by = bars.map(([, y]) => [h / 2 - y, A]);
    const MEb = Math.max(Math.abs(Mb) * 1e6, Math.abs(N) * Math.max(b / 30, 20)), MEh = Math.max(Math.abs(Mh) * 1e6, Math.abs(N) * Math.max(h / 30, 20));
    const MRb = uniaxialMRd(N, h, b, bx, mat), MRh = uniaxialMRd(N, b, h, by, mat);
    if (!MRb || !MRh || MRb <= 0 || MRh <= 0) return 9.99;
    const NRd = b * h * mat.eta * mat.fcd + bars.length * A * mat.fyd, r = Math.max(N, 0) / NRd;
    const a = r <= 0.1 ? 1 : r >= 1 ? 2 : r <= 0.7 ? 1 + (r - 0.1) / 0.6 * 0.5 : 1.5 + (r - 0.7) / 0.3 * 0.5;
    return (MEb / MRb) ** a + (MEh / MRh) ** a;
  }
  function designColumn(m, envs, mat, seismic) {
    const b = m.b * 1000, h = m.h * 1000, cover = mat.cover * 1000, dst = (b <= 400 && h <= 400) ? 8 : 10, Ac = b * h;
    const rhoMin = mat.code === "EC2" ? (seismic ? 0.01 : 0.002) : (seismic ? 0.007 : 0.006);
    const Nmax = Math.max(...envs.map(e => e.N_max_comp));
    const AsMin = Math.max(rhoMin * Ac, mat.code === "EC2" ? 0.1 * Nmax * 1e3 / mat.fyd : 0);
    const smaxBar = seismic ? 200 : 300, cands = [];
    for (const phi of [16, 20, 25, 28, 32]) {
      const a = cover + dst + phi / 2;
      for (let nb = 2; nb <= 30; nb++) for (let nh = 2; nh <= 30; nh++) {
        const sb = (b - 2 * a) / (nb - 1), sh = (h - 2 * a) / (nh - 1);
        // clear spacing: the code minimum plus 25 mm so that beam bars can pass between the column bars in the joints
        if (sb - phi < Math.max(phi, 25) + 25 || sh - phi < Math.max(phi, 25) + 25 || sb > smaxBar || sh > smaxBar) continue;
        const n = 2 * (nb + nh) - 4, As = n * area(phi);
        if (As < AsMin || As > 0.04 * Ac) continue;
        cands.push([As, phi, nb, nh]);
      }
    }
    // deterministic order: area, then smaller bars, then more evenly split
    cands.sort((p, q) => p[0] - q[0] || p[1] - q[1] || Math.abs(p[2] - p[3]) - Math.abs(q[2] - q[3]) || p[2] - q[2]);
    const evalC = ([As, phi, nb, nh]) => {
      const bars = columnLayout(b, h, cover, dst, phi, nb, nh, mat); let worst = 0, wc = null;
      for (const e of envs) { for (const N of [e.N_max_comp, e.N_min_comp]) { const u = columnUtil(N, e.M_b, e.M_h, b, h, bars, phi, mat); if (u > worst) { worst = u; wc = e.combo; } } if (worst > 1) break; }
      return { ok: worst <= 1, worst, wc, bars };
    };
    // utilisation falls as steel area rises: binary search for the lightest passing arrangement, then step back to confirm
    let chosen = null, util = null, gov = null, lo = 0, hi = cands.length - 1, found = -1;
    if (cands.length && evalC(cands[hi]).ok) {
      while (lo < hi) { const mid = (lo + hi) >> 1; if (evalC(cands[mid]).ok) hi = mid; else lo = mid + 1; }
      found = lo;
      for (let k = Math.max(0, found - 6); k < found; k++) if (evalC(cands[k]).ok) { found = k; break; }
      const [As, phi, nb, nh] = cands[found], r = evalC(cands[found]);
      chosen = { phi, nb, nh, bars: r.bars, As }; util = r.worst; gov = r.wc;
    }
    const out = { checks: [], ok: !!chosen };
    if (!chosen) { out.checks.push({ c: "colFail" }); const bars = columnLayout(b, h, cover, dst, 32, 4, 4, mat); chosen = { phi: 32, nb: 4, nh: 4, bars, As: bars.length * area(32) }; }
    const L = m.length * 1000, lamS = 3.46 * L / Math.min(b, h);
    if (lamS > 25) out.checks.push({ c: "slender", lam: Math.round(lamS) });
    let sTie = Math.floor(Math.min(mat.code === "EC2" ? 20 * chosen.phi : 15 * chosen.phi, Math.min(b, h), mat.code === "EC2" ? 400 : 300) / 25) * 25, sEnd = sTie, endLen = 0;
    if (seismic) { sEnd = Math.max(Math.floor(Math.min(sTie, 8 * chosen.phi, 150, Math.min(b, h) / 2) / 25) * 25, 75); endLen = Math.max(b, h, L / 6, 500); }
    const Vmax = Math.max(...envs.map(e => e.V));
    const st = stirrups(Vmax, Math.min(b, h), Math.max(b, h) - cover - 20, Math.max(b, h), chosen.As / 2, mat, false);
    const sMid = Math.min(sTie, st.s_mid);
    Object.assign(out, { bars: { d: chosen.phi, nb: chosen.nb, nh: chosen.nh, n: chosen.bars.length, As: Math.round(chosen.As), rho_pct: +(100 * chosen.As / Ac).toFixed(2), xy: chosen.bars },
      stirrups: { d: dst, s_mid: sMid, s_end: Math.min(sEnd, sMid), end_len: Math.round(endLen) }, N_max: Nmax, utilisation: util, governing_combo: gov, slenderness: lamS, V: Vmax });
    return out;
  }
  function designAll(fr, res, seismic) {
    const mat = res.meta.mat, design = {};
    for (const m of Object.values(fr.members)) {
      const r = res.members[m.name], cs = Object.entries(r.combos);
      const base = { name: m.name, kind: m.kind, b: m.b, h: m.h, i: m.i, j: m.j, length: m.length, level: m.level, line: m.line, ni: m.ni.join("_"), nj: m.nj.join("_") };
      let d;
      if (m.free && m.kind !== "column") {   // inclined / arch members in compression: N-M design instead of flexure only
        const Nmax = Math.max(...cs.map(([, v]) => v.N_max_comp)), ratio = Nmax * 1e3 / (m.b * m.h * 1e6 * mat.fcd);
        if (ratio > 0.1) { base.kind = "column"; base.reclass = true; }
      }
      if (base.kind === "column") d = designColumn(m, cs.map(([c, v]) => Object.assign({ combo: c }, v, { V: v.Vcol })), mat, seismic);
      else {
        const env = { M_sag: Math.max(...cs.map(([, v]) => v.M_sag)), M_hog_i: Math.max(...cs.map(([, v]) => v.M_hog_i)), M_hog_j: Math.max(...cs.map(([, v]) => v.M_hog_j)), V: Math.max(...cs.map(([, v]) => v.V)), defl_mm: r.defl_mm };
        d = designBeam(m, env, mat, seismic);
      }
      design[m.name] = Object.assign(base, d);
    }
    // marks: same section, same reinforcement AND same end conditions (so detailing is identical within a mark)
    const groups = new Map(), has = n => !!design[n];
    const endCond = d => {
      const m = /^(C|BX|BY)(\d+)_(\d+)_(\d+)$/.exec(d.name); if (!m) return "";
      const [ix, iy, iz] = [+m[2], +m[3], +m[4]];
      if (m[1] === "C") return [iz === 1 ? "F" : "L", has(`C${ix}_${iy}_${iz + 1}`) ? "U" : "T"].join("");
      return m[1] === "BX" ? [has(`BX${ix - 1}_${iy}_${iz}`) ? "c" : "e", has(`BX${ix + 1}_${iy}_${iz}`) ? "c" : "e"].join("") : [has(`BY${ix}_${iy - 1}_${iz}`) ? "c" : "e", has(`BY${ix}_${iy + 1}_${iz}`) ? "c" : "e"].join("");
    };
    for (const d of Object.values(design)) {
      const key = d.kind === "column" ? ["C", d.b, d.h, d.length.toFixed(2), d.bars.d, d.bars.nb, d.bars.nh, d.stirrups.s_end, d.stirrups.s_mid, endCond(d)].join("|")
        : ["B", d.b, d.h, d.length.toFixed(2), d.bars.bottom.n, d.bars.bottom.d, d.bars.top_i.n, d.bars.top_i.d, d.bars.top_j.n, d.bars.top_j.d, d.stirrups.s_end, d.stirrups.s_mid, endCond(d)].join("|");
      if (!groups.has(key)) groups.set(key, []); groups.get(key).push(d.name);
    }
    const cnt = { C: 0, B: 0 };
    [...groups.keys()].sort().forEach(k => { const t = k[0]; cnt[t]++; for (const n of groups.get(k)) design[n].mark = (t === "C" ? "KZ" : "KL") + cnt[t]; });
    return design;
  }

  function autoSize(cfg, design, step = 0.05) {
    cfg.member_overrides = cfg.member_overrides || {}; let n = 0;
    for (const d of Object.values(design)) {
      if (d.ok) continue; let { b, h } = d;
      const grow = v => Math.ceil(v * 1.15 / 0.05) * 0.05;   // +15 %, rounded up to 50 mm
      if (d.kind === "column") { b = grow(b); h = grow(h); } else { if (d.checks.some(c => c.widen || c.c === "noFit")) b = grow(b); h = grow(h); }
      cfg.member_overrides[d.name] = { b: +b.toFixed(3), h: +h.toFixed(3) }; n++;
    }
    return n;
  }

  function run(cfg, opts) {
    let fr, res, design;
    const iters = opts.autoSize || 0;
    for (let it = 0; it <= iters; it++) {
      fr = cfg.type === "free" ? buildFree(cfg) : buildFrame(cfg);
      res = analyze(fr, opts);
      design = designAll(fr, res, opts.lateral === "seismic");
      const fails = Object.values(design).filter(d => !d.ok).length;
      if (!fails || it === iters) break;
      autoSize(cfg, design);
    }
    return { fr, res, design };
  }

  function designPayload(cfg, fr, res, design) {
    const mat = res.meta.mat, members = {};
    for (const [n, d] of Object.entries(design)) {
      const o = Object.assign({}, d); delete o.name; members[n] = o;
    }
    return { project: cfg.project || "RC frame", code: mat.code, concrete: mat.concrete, steel: mat.steel, cover_m: mat.cover, grid: { x: fr.xs, y: fr.ys, levels: fr.zs }, slab: { thickness: (cfg.slab || {}).thickness || 0.15 }, omit_panels: [...fr.omitPanels].map(k => k.split("_").map(Number)), mat, members,
      type: fr.free ? "free" : "grid", support_nodes: res.nodeList.filter(n => n.support).map(n => n.key),
      nodes: fr.free ? Object.values(fr.nodes).map(n => [n.key, ...n.p]) : undefined, panels: fr.free ? fr.panels : undefined };
  }

  // FNV-1a 32-bit fingerprint of a canonical JSON string (keys sorted) - same input, same hash
  function canon(v) { if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]"; if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}"; return typeof v === "number" ? (Number.isFinite(v) ? +v.toPrecision(10) + "" : "null") : JSON.stringify(v); }
  function hash(v) { const s = canon(v); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); }
  return { linkMandrel, cornerInset, hash, canon, run, buildFrame, analyze, designAll, designPayload, materials, area, relDefl, localAxes };
})();
if (typeof module !== "undefined") module.exports = RC;
