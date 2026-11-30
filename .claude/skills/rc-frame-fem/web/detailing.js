// ===== Reinforcement detailing: code rules -> bent bar geometry -> detailing checks -> bar schedule =====
// Deterministic: the same design payload always gives the same bars, checks and schedule.
// Geometry in global mm. A bar path is a list of segments:
//   {t:"L", a:[x,y,z], b:[x,y,z]}                       straight
//   {t:"A", a:[..], m:[..], b:[..], r: R, ang: deg}     circular arc through a, m, b (centre-line radius R)
const DET = (() => {
  const add = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
  const mul = (p, s) => [p[0] * s, p[1] * s, p[2] * s];
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const norm = p => { const l = Math.hypot(...p) || 1; return mul(p, 1 / l); };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const DEG = Math.PI / 180;

  // ------------------------------------------------------------------ code rules
  function rules(code, mat, seismic) {
    const EC = code === "EC2";
    const r = {
      code, seismic,
      // minimum mandrel (inner bend) diameter
      mandrel: (d, kind) => {
        if (EC) return d <= 16 ? 4 * d : 7 * d;                                  // EN 1992-1-1 Table 8.1N
        if (mat.fyk >= 500) return d < 28 ? 6 * d : 7 * d;                        // GB 50010 9.2/9.3 (500 MPa)
        return kind === "stirrup" ? Math.max(2.5 * d, 4 * d) : 4 * d;             // 400 MPa: 4d
      },
      refMandrel: EC ? "EN 1992-1-1 §8.3, Tab. 8.1N" : "GB 50010 §9.3.? / 22G101-1",
      // 135-degree hook extension for links and ties
      hookExt: d => EC ? Math.max(10 * d, 70) : (seismic ? Math.max(10 * d, 75) : Math.max(5 * d, 50)),
      refHook: EC ? "EN 1992-1-1 §8.5, Fig. 8.5" : (seismic ? "GB 50011 §6.3.3, §6.3.9" : "GB 50010 §9.2.9"),
      // basic anchorage
      lbRqd: (d, poorBond) => {
        if (EC) { const fbd = 2.25 * (poorBond ? 0.7 : 1.0) * 1.0 * mat.fctd; return d / 4 * mat.fyd / fbd; }
        const lab = 0.14 * mat.fyd / mat.fctd * d; return seismic ? 1.15 * lab : lab;  // labE = ζaE·lab (grade 2)
      },
      refAnch: EC ? "EN 1992-1-1 §8.4.3–8.4.4" : "GB 50010 §8.3.1; GB 50011 §6.3.? (laE)",
      cmin: EC ? 25 : 20,
      refCover: EC ? "EN 1992-1-1 §4.4.1.2" : "GB 50010 §8.2.1",
      clearMin: (d, top) => EC ? Math.max(d, 20, 25) : (top ? Math.max(30, 1.5 * d) : Math.max(25, d)),
      refClear: EC ? "EN 1992-1-1 §8.2" : "GB 50010 §9.2.1",
      restrain: EC ? 150 : (seismic ? 200 : 250),   // max distance to a restrained bar / tie-leg spacing
      refRestrain: EC ? "EN 1992-1-1 §9.5.3(6)" : "GB 50011 §6.3.9",
      colTopTail: d => 12 * d,
      refColTop: EC ? "EN 1992-1-1 §9.5 / Fig. 8.1" : "GB 50010 §9.3.? / 22G101-1 (12d)",
      refLap: EC ? "EN 1992-1-1 §8.7.3" : "GB 50010 §8.4.4",
    };
    // design anchorage with a standard 90-degree bend (EC2 α1 = 0.7) or straight
    r.lbdHook = (d, poor) => EC ? Math.max(0.7 * r.lbRqd(d, poor), 0.3 * r.lbRqd(d, poor), 10 * d, 100) : r.lbRqd(d, poor);
    r.lbdStraight = (d, poor) => EC ? Math.max(r.lbRqd(d, poor), 10 * d, 100) : r.lbRqd(d, poor);
    r.lap = (d, poor) => EC ? Math.max(1.5 * r.lbdStraight(d, poor), 0.3 * 1.5 * r.lbRqd(d, poor), 15 * d, 200) : Math.max(1.4 * r.lbRqd(d, poor), 300);
    r.tailGB = d => 15 * d;
    return r;
  }

  // ------------------------------------------------------------------ 2D turtle -> segments
  function Turtle(p, q, angDeg) { this.p = p; this.q = q; this.h = angDeg; this.s = []; }
  Turtle.prototype.fwd = function (L) {
    if (L <= 1e-6) return this;
    const np = this.p + L * Math.cos(this.h * DEG), nq = this.q + L * Math.sin(this.h * DEG);
    this.s.push({ t: "L", a: [this.p, this.q], b: [np, nq] }); this.p = np; this.q = nq; return this;
  };
  Turtle.prototype.turn = function (deg, R, dir) { // dir -1 = right (clockwise), +1 = left
    const h = this.h * DEG, nx = dir > 0 ? -Math.sin(h) : Math.sin(h), ny = dir > 0 ? Math.cos(h) : -Math.cos(h);
    const cx = this.p + nx * R, cy = this.q + ny * R, a0 = Math.atan2(this.q - cy, this.p - cx);
    const a1 = a0 + dir * deg * DEG, am = a0 + dir * deg * DEG / 2;
    const b = [cx + R * Math.cos(a1), cy + R * Math.sin(a1)];
    this.s.push({ t: "A", a: [this.p, this.q], m: [cx + R * Math.cos(am), cy + R * Math.sin(am)], b, r: R, ang: deg });
    this.p = b[0]; this.q = b[1]; this.h += dir * deg; return this;
  };
  // closed link with two 135° hooks at the top-left corner. a, c: half width/height of the centre-line rectangle
  function link2D(a, c, R, ext) {
    const probe = new Turtle(0, 0, 135).fwd(ext).turn(135, R, -1);
    const ps = [-a + R, c], t = new Turtle(ps[0] - probe.p, ps[1] - probe.q, 135);
    t.fwd(ext).turn(135, R, -1).fwd(2 * a - 2 * R).turn(90, R, -1).fwd(2 * c - 2 * R).turn(90, R, -1).fwd(2 * a - 2 * R).turn(90, R, -1).fwd(2 * c - 2 * R).turn(135, R, -1).fwd(ext);
    return t.s;
  }
  // single-leg crosstie between (p, -c) and (p, +c) with 135° hooks at both ends
  function crosstie2D(c, R, ext) {
    const probe = new Turtle(0, 0, -45).fwd(ext).turn(135, R, +1);
    const t = new Turtle(R - probe.p, -c - probe.q, -45);
    t.fwd(ext).turn(135, R, +1).fwd(2 * c).turn(135, R, +1).fwd(ext);
    return t.s;
  }
  const map2D = (segs, P) => segs.map(s => s.t === "L" ? { t: "L", a: P(s.a), b: P(s.b) } : { t: "A", a: P(s.a), m: P(s.m), b: P(s.b), r: s.r, ang: s.ang });
  const segLen = s => s.t === "L" ? Math.hypot(...sub(s.b, s.a)) : s.r * s.ang * DEG;
  const pathLen = path => path.reduce((t, s) => t + segLen(s), 0);
  // bent bar in a plane: straight part from P0 along t to the bend, 90° bend toward b, tail
  function bentEnd(Pstart, tdir, bdir, straight, R, tail) {
    const segs = [], P1 = add(Pstart, mul(tdir, straight));
    if (straight > 1e-6) segs.push({ t: "L", a: Pstart, b: P1 });
    const C = add(P1, mul(bdir, R)), P2 = add(C, mul(tdir, R)), Pm = add(C, mul(norm(sub(tdir, bdir)), R));
    segs.push({ t: "A", a: P1, m: Pm, b: P2, r: R, ang: 90 });
    if (tail > 1e-6) segs.push({ t: "L", a: P2, b: add(P2, mul(bdir, tail)) });
    return segs;
  }

  // ------------------------------------------------------------------ helpers on the payload
  // member frame: x along the member; y = global X for vertical members, else "up" in the member's vertical plane; z = x × y
  function frame(d) {
    const ex = norm(sub(d.j, d.i));
    const ey = Math.abs(ex[2]) > 0.999 ? [1, 0, 0] : norm([-ex[2] * ex[0], -ex[2] * ex[1], 1 - ex[2] * ex[2]]);
    return [ex, ey, cross(ex, ey)];
  }
  // connectivity: which members meet at each node, columns at a node, continuation through a node
  function index(P) {
    const at = {};
    for (const [n, d] of Object.entries(P.members)) { (at[d.ni] = at[d.ni] || []).push(n); (at[d.nj] = at[d.nj] || []).push(n); }
    const away = (d, key) => key === d.ni ? norm(sub(d.j, d.i)) : norm(sub(d.i, d.j));   // direction from the node into the member
    const colAt = key => { const cs = (at[key] || []).map(n => P.members[n]).filter(d => d.kind === "column"); return cs.find(d => d.nj === key) || cs[0] || null; };
    const continues = (name, key, isCol) => { const d = P.members[name], out = away(d, key); return (at[key] || []).some(n => n !== name && (P.members[n].kind === "column") === isCol && dot(away(P.members[n], key), out) < -0.98); };
    const membersAt = key => (at[key] || []).map(n => P.members[n]);
    return { colAt, continues, membersAt, supports: new Set(P.support_nodes || []) };
  }

  // ------------------------------------------------------------------ beams
  function detailBeam(name, d, P, R, idx) {
    const cover = P.cover_m * 1000, b = d.b * 1000, h = d.h * 1000, st = d.stirrups, dst = st.d, bb = d.bars;
    const [e, k] = frame(d), n = cross(k, e);
    const I = mul(d.i, 1000), L = d.length * 1000;
    const colI = idx.colAt(d.ni), colJ = idx.colAt(d.nj);
    const depthAlong = c => { if (!c) return 0; const [, cu, cv] = frame(c); return (Math.abs(dot(e, cu)) * c.b + Math.abs(dot(e, cv)) * c.h) * 1000; };   // column size seen along the beam
    const ci = depthAlong(colI), cj = depthAlong(colJ);
    const extI = !idx.continues(name, d.ni, false), extJ = !idx.continues(name, d.nj, false);
    const Pt = (u, p, q) => add(add(add(I, mul(e, u)), mul(n, p)), mul(k, q - h));
    const bars = [], checks = [];
    const chk = (key, ref, req, prov, ok, unit = "mm", extra) => checks.push(Object.assign({ key, ref, req: Math.round(req * 10) / 10, prov: Math.round(prov * 10) / 10, ok, unit }, extra || {}));
    const colBarD = c => c ? c.bars.d : 0, colStD = c => c ? c.stirrups.d : 0;
    // end anchorage geometry for one bar diameter at one end
    function endInfo(end, dd, top) {
      const c = end === "i" ? ci : cj, col = end === "i" ? colI : colJ, ext = end === "i" ? extI : extJ;
      const poor = top && h > 250, D = R.mandrel(dd, "bar"), r = D / 2 + dd / 2;
      if (!ext || !col) return { ext: false, uFar: c / 2 - cover - 10, c };
      const lhFace = c - cover - colStD(col) - colBarD(col) - dd / 2;           // straight run available inside the column
      const straightNeed = R.lbdStraight(dd, poor);
      if (R.code === "EC2" ? lhFace >= straightNeed : lhFace >= straightNeed && lhFace >= 0.5 * straightNeed + 5 * dd)
        return { ext: true, straight: true, need: straightNeed, lhFace, D, r, c, uFar: c / 2 - lhFace + 0 };
      let tail, need;
      if (R.code === "EC2") { need = R.lbdHook(dd, poor); tail = Math.max(need - (lhFace - r) - Math.PI * r / 2, 5 * dd); }
      else { need = 0.4 * R.lbRqd(dd, poor); tail = R.tailGB(dd); }
      return { ext: true, straight: false, need, lhFace, D, r, tail, c, uFar: c / 2 - lhFace };
    }
    // longitudinal bar along the beam from end i to end j (or to a cut-off), bending at exterior ends
    function longBar(role, dd, p, q, fromEnd, toU, top) {
      // fromEnd: null = full length; "i" = from end i to the cut-off toU; "j" = from the cut-off toU to end j
      const bdir = mul(k, top ? -1 : 1);                     // top bars bend down, bottom bars bend up (in the member's plane)
      const Ei = endInfo("i", dd, top), Ej = endInfo("j", dd, top);
      const u0 = Ei.ext ? Ei.c / 2 - Ei.lhFace : -Ei.c / 2 + cover + 10;          // bar end (or hook leg) near i
      const u1 = Ej.ext ? L - Ej.c / 2 + Ej.lhFace : L + Ej.c / 2 - cover - 10;  // bar end (or hook leg) near j
      const hookI = fromEnd !== "j" && Ei.ext && !Ei.straight, hookJ = fromEnd !== "i" && Ej.ext && !Ej.straight;
      const sA = fromEnd === "j" ? toU : hookI ? u0 + Ei.r : u0;
      const sB = fromEnd === "i" ? toU : hookJ ? u1 - Ej.r : u1;
      const segs = [];
      if (hookI) { const hk = bentEnd(Pt(sA, p, q), mul(e, -1), bdir, 0, Ei.r, Ei.tail); for (let k2 = hk.length - 1; k2 >= 0; k2--) { const s = hk[k2]; segs.push(s.t === "L" ? { t: "L", a: s.b, b: s.a } : { t: "A", a: s.b, m: s.m, b: s.a, r: s.r, ang: s.ang }); } }
      segs.push({ t: "L", a: Pt(sA, p, q), b: Pt(sB, p, q) });
      if (hookJ) segs.push(...bentEnd(Pt(sB, p, q), e, bdir, 0, Ej.r, Ej.tail));
      bars.push({ role, d: dd, shape: hookI && hookJ ? "21" : hookI || hookJ ? "11" : "00", path: segs, len: pathLen(segs) });
      return { Ei, Ej };
    }
    const rowP = (nBars, dd) => { const a = cover + dst + dd / 2; return nBars === 1 ? [0] : Array.from({ length: nBars }, (_, s) => -b / 2 + a + s * (b - 2 * a) / (nBars - 1)); };
    // bottom bars
    const bot = bb.bottom, per = Math.ceil(bot.n / bot.layers); let left = bot.n, botInfo = null;
    for (let Ly = 0; Ly < bot.layers; Ly++) { const kk = Math.min(per, left); left -= kk; for (const p of rowP(kk, bot.d)) botInfo = longBar("bottom", bot.d, p, cover + dst + bot.d / 2 + Ly * (bot.d + 25), null, null, false); }
    // continuous top bars (2 corners)
    const tc = bb.top_cont, qTop = h - cover - dst - tc.d / 2; let topInfo = null;
    for (const p of rowP(2, tc.d)) topInfo = longBar("top_cont", tc.d, p, qTop, null, null, true);
    // extra support bars
    for (const [end, key] of [["i", "top_i"], ["j", "top_j"]]) {
      const tb = bb[key], extra = tb.n - 2; if (extra <= 0) continue;
      const a = cover + dst + tb.d / 2, one = (tb.layers || 1) === 1, q = one ? qTop : qTop - tb.d - 25;
      const ps = one ? Array.from({ length: tb.n - 2 }, (_, s) => -b / 2 + a + (s + 1) * (b - 2 * a) / (tb.n - 1)) : Array.from({ length: extra }, (_, s) => -b / 2 + a + s * (b - 2 * a) / Math.max(extra - 1, 1));
      const cut = end === "i" ? ci / 2 + d.extra_top_len : L - cj / 2 - d.extra_top_len;
      for (const p of ps) longBar(key, tb.d, p, q, end, cut, true);
    }
    // stirrups
    const dLc = Math.max(tc.d, bot.d), Dst = Math.max(R.mandrel(dst, "stirrup"), dLc), Rs = Dst / 2 + dst / 2, ext = R.hookExt(dst);
    const a2 = b / 2 - cover - dst / 2, c2 = h / 2 - cover - dst / 2;
    const proto = link2D(a2, c2, Rs, ext);
    const Lc = L - ci / 2 - cj / 2, offs = [];
    let x = 50; while (x <= Lc - 50 + 1e-6) { offs.push(ci / 2 + x); x += (st.end_len > 0 && (x < st.end_len || x > Lc - st.end_len)) ? st.s_end : st.s_mid; }
    const path0 = map2D(proto, pq => Pt(0, pq[0], pq[1] + h / 2));
    bars.push({ role: "stirrup", d: dst, shape: "51", path: path0, len: pathLen(path0), copies: { dir: e, offsets: offs } });
    if ((st.legs || 2) >= 4) { // inner closed link for 4-leg stirrups (wide beams), same hooks and mandrel
      const aIn = Math.max(a2 / 3, Rs + 1), inner = map2D(link2D(aIn, c2, Rs, ext), pq => Pt(0, pq[0], pq[1] + h / 2));
      bars.push({ role: "stirrup", d: dst, shape: "51", path: inner, len: pathLen(inner), copies: { dir: e, offsets: offs } });
    }
    // ---- checks
    chk("cover", R.refCover, Math.max(R.cmin, dst), cover, cover >= Math.max(R.cmin, dst) - 1e-6);
    const clearOf = (nBars, dd) => nBars > 1 ? (b - 2 * (cover + dst) - nBars * dd) / (nBars - 1) : Infinity;
    const cb = clearOf(Math.ceil(bot.n / bot.layers), bot.d), tTop = bb.top_i.n >= bb.top_j.n ? bb.top_i : bb.top_j, ct = clearOf(Math.ceil(tTop.n / (tTop.layers || 1)), tTop.d);
    chk("clearBot", R.refClear, R.clearMin(bot.d, false), cb, cb >= R.clearMin(bot.d, false) - 1e-6);
    chk("clearTop", R.refClear, R.clearMin(tTop.d, true), ct, ct >= R.clearMin(tTop.d, true) - 1e-6);
    chk("stirMandrel", R.refMandrel, Math.max(R.mandrel(dst, "stirrup"), dLc), Dst, true);
    chk("hook", R.refHook, ext, ext, true, "mm", { ang: 135 });
    for (const [end, inf] of [["i", topInfo.Ei], ["j", topInfo.Ej]]) {
      if (!inf.ext) { chk("anchInt", R.refAnch, 0, 0, true, "", { end }); continue; }
      if (inf.straight) chk("anchStraight", R.refAnch, inf.need, inf.lhFace, inf.lhFace >= inf.need - 1e-6, "mm", { end });
      else if (R.code === "EC2") { const prov = (inf.lhFace - inf.r) + Math.PI * inf.r / 2 + inf.tail; chk("anchHookEC", R.refAnch, inf.need, prov, prov >= inf.need - 1e-6, "mm", { end, D: Math.round(inf.D) }); }
      else { chk("anchHookGB", R.refAnch, inf.need, inf.lhFace, inf.lhFace >= inf.need - 1e-6, "mm", { end, tail: Math.round(inf.tail), D: Math.round(inf.D) }); }
    }
    for (const [end, inf] of [["i", botInfo.Ei], ["j", botInfo.Ej]]) if (inf.ext && !inf.straight) chk("botAnch", R.refAnch, R.code === "EC2" ? inf.need : inf.need, R.code === "EC2" ? (inf.lhFace - inf.r) + Math.PI * inf.r / 2 + inf.tail : inf.lhFace, R.code === "EC2" ? true : inf.lhFace >= inf.need - 1e-6, "mm", { end });
    return { bars, checks };
  }

  // ------------------------------------------------------------------ columns
  function detailColumn(name, d, P, R, idx) {
    const cover = P.cover_m * 1000, b = d.b * 1000, h = d.h * 1000, st = d.stirrups, dst = st.d, phi = d.bars.d;
    const above = idx.continues(name, d.nj, true), onSupport = idx.supports.has(d.ni);
    const [ax, u, v] = frame(d), I = mul(d.i, 1000), Lc = d.length * 1000;
    const Q = (x, y, s) => add(add(add(I, mul(u, x)), mul(v, y)), mul(ax, s));   // section (x along b, y along h), s along the axis
    const C = I, z0 = 0, z1 = Lc;
    const bars = [], checks = [];
    const chk = (key, ref, req, prov, ok, unit = "mm", extra) => checks.push(Object.assign({ key, ref, req: Math.round(req * 10) / 10, prov: Math.round(prov * 10) / 10, ok, unit }, extra || {}));
    const lap = R.lap(phi, false), Dm = R.mandrel(phi, "bar"), rb = Dm / 2 + phi / 2;
    // beam depth at the top (deepest beam framing in) to place the top bend under the beam top bars
    let hb = 0; for (const m of idx.membersAt(d.nj)) if (m.kind !== "column") hb = Math.max(hb, m.h * 1000);
    const crank = Math.max(10 * phi, 100);
    for (const [x, y] of d.bars.xy) {
      const segs = [], B0 = Q(x, y, 0);
      const in2 = [Math.abs(x) >= Math.abs(y) ? -Math.sign(x) || -1 : 0, Math.abs(y) > Math.abs(x) ? -Math.sign(y) || -1 : 0];
      const inward = norm(add(mul(u, in2[0]), mul(v, in2[1])));
      let shape = "00";
      // bottom: foundation starter with an outward 90° foot, or start at the floor (lapped with the bars below)
      if (onSupport) {
        const embed = Math.max(R.code === "EC2" ? R.lbdHook(phi, false) : 0.6 * R.lbRqd(phi, false), 20 * phi), foot = R.code === "EC2" ? 12 * phi : Math.max(6 * phi, 150);
        const out = mul(inward, -1), Pf = Q(x, y, -(embed - rb));
        const hook = bentEnd(Pf, mul(ax, -1), out, 0, rb, foot);
        for (let q = hook.length - 1; q >= 0; q--) { const s = hook[q]; segs.push(s.t === "L" ? { t: "L", a: s.b, b: s.a } : { t: "A", a: s.b, m: s.m, b: s.a, r: s.r, ang: s.ang }); }
        segs.push({ t: "L", a: Pf, b: B0 }); shape = "11";
      }
      if (above) {
        // straight up to the crank, crank inward by phi over 'crank' length, then lap length beyond the node
        const Pc = Q(x, y, z1 - crank), Pk = add(Q(x, y, z1), mul(inward, phi));
        segs.push({ t: "L", a: B0, b: Pc }, { t: "L", a: Pc, b: Pk }, { t: "L", a: Pk, b: add(Pk, mul(ax, lap)) });
        shape = shape === "11" ? "12" : "21";
      } else {
        // top of the column line: up to under the beam top bars, 90° bend inward, tail 12d
        const zt = z1 - cover - 10 - 25 - phi / 2 - rb;
        segs.push(...bentEnd(B0, ax, inward, zt - z0, rb, R.colTopTail(phi)));
        shape = shape === "11" ? "12" : "11";
      }
      bars.push({ role: "col_long", d: phi, shape, path: segs, len: pathLen(segs) });
    }
    // ties
    const Dt = Math.max(R.mandrel(dst, "stirrup"), phi), Rt = Dt / 2 + dst / 2, ext = R.hookExt(dst);
    const a2 = b / 2 - cover - dst / 2, c2 = h / 2 - cover - dst / 2, H = z1 - z0, offs = [];
    let zz = 50; while (zz <= H - 50 + 1e-6) { offs.push(zz); zz += (st.end_len > 0 && (zz < st.end_len || zz > H - st.end_len)) ? st.s_end : st.s_mid; }
    const tie0 = map2D(link2D(a2, c2, Rt, ext), pq => Q(pq[0], pq[1], 0));
    bars.push({ role: "tie", d: dst, shape: "51", path: tie0, len: pathLen(tie0), copies: { dir: ax, offsets: offs } });
    // crossties so that no bar is further than the limit from a restrained bar
    const xs = [...new Set(d.bars.xy.map(q => q[0]))].sort((p, q) => p - q), ys = [...new Set(d.bars.xy.map(q => q[1]))].sort((p, q) => p - q);
    const needX = xs.filter(x => Math.min(x - xs[0], xs[xs.length - 1] - x) > R.restrain), needY = ys.filter(y => Math.min(y - ys[0], ys[ys.length - 1] - y) > R.restrain);
    let worst = 0;
    const restrainedX = [xs[0], xs[xs.length - 1], ...needX], restrainedY = [ys[0], ys[ys.length - 1], ...needY];
    for (const x of xs) worst = Math.max(worst, Math.min(...restrainedX.map(r => Math.abs(r - x))));
    for (const y of ys) worst = Math.max(worst, Math.min(...restrainedY.map(r => Math.abs(r - y))));
    for (const x of needX) { const ct = map2D(crosstie2D(c2, Rt, ext), pq => Q(x + pq[0] - Rt, pq[1], 0)); bars.push({ role: "crosstie", d: dst, shape: "99", path: ct, len: pathLen(ct), copies: { dir: ax, offsets: offs } }); }
    for (const y of needY) { const ct = map2D(crosstie2D(a2, Rt, ext), pq => Q(pq[1], y - pq[0] + Rt, 0)); bars.push({ role: "crosstie", d: dst, shape: "99", path: ct, len: pathLen(ct), copies: { dir: ax, offsets: offs } }); }
    // checks
    chk("cover", R.refCover, Math.max(R.cmin, dst), cover, cover >= Math.max(R.cmin, dst) - 1e-6);
    const sx = xs.length > 1 ? (xs[1] - xs[0]) - phi : Infinity, sy = ys.length > 1 ? (ys[1] - ys[0]) - phi : Infinity, clear = Math.min(sx, sy);
    chk("clearCol", R.refClear, R.clearMin(phi, false), clear, clear >= R.clearMin(phi, false) - 1e-6);
    chk("restrain", R.refRestrain, R.restrain, worst, worst <= R.restrain + 1e-6, "mm", { n: needX.length + needY.length });
    chk("stirMandrel", R.refMandrel, Math.max(R.mandrel(dst, "stirrup"), phi), Dt, true);
    chk("hook", R.refHook, ext, ext, true, "mm", { ang: 135 });
    if (above) chk("lap", R.refLap, lap, lap, true);
    else chk("colTop", R.refColTop, R.colTopTail(phi), R.colTopTail(phi), true);
    chk("barMandrel", R.refMandrel, R.mandrel(phi, "bar"), Dm, true);
    return { bars, checks };
  }

  // ------------------------------------------------------------------ all members + schedule
  function detailAll(P, seismic) {
    const R = rules(P.code, P.mat, seismic), idx = index(P), out = { members: {}, rules: { code: P.code } };
    for (const [n, d] of Object.entries(P.members)) out.members[n] = d.kind === "column" ? detailColumn(n, d, P, R, idx) : detailBeam(n, d, P, R, idx);
    // bar bending schedule: every bar of every member, grouped by member mark and identical bar (role, d, shape, length)
    const sched = new Map(), countMark = {}, byMark = {};
    for (const [n, d] of Object.entries(P.members)) { countMark[d.mark] = (countMark[d.mark] || 0) + 1; (byMark[d.mark] = byMark[d.mark] || []).push(n); }
    for (const mark of Object.keys(byMark).sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
      const groups = new Map();
      for (const n of byMark[mark]) for (const bar of out.members[n].bars) {
        const L = Math.round(bar.len / 5) * 5, key = `${bar.role}|${bar.d}|${bar.shape}|${L}`;
        if (!groups.has(key)) groups.set(key, { role: bar.role, d: bar.d, shape: bar.shape, len: L, total: 0 });
        groups.get(key).total += bar.copies ? bar.copies.offsets.length : 1;
      }
      let k = 0; const nm = countMark[mark];
      for (const g of [...groups.values()].sort((a, b) => (a.role > b.role ? 1 : a.role < b.role ? -1 : b.d - a.d || b.len - a.len))) {
        k++; const id = `${mark}-${String(k).padStart(2, "0")}`, per = g.total / nm;
        sched.set(id, { bar: id, mark, members: nm, role: g.role, d: g.d, shape: g.shape, len: g.len, n: Number.isInteger(per) ? per : +per.toFixed(1), total: g.total, kg: g.total * g.len / 1000 * 0.00617 * g.d * g.d });
      }
    }
    out.schedule = [...sched.values()].sort((a, b) => a.bar.localeCompare(b.bar, "en", { numeric: true }));
    let nChecks = 0, nFail = 0, nBars = 0;
    for (const m of Object.values(out.members)) { nChecks += m.checks.length; nFail += m.checks.filter(c => !c.ok).length; nBars += m.bars.reduce((s, b) => s + (b.copies ? b.copies.offsets.length : 1), 0); }
    out.summary = { nChecks, nFail, nBars, kg: out.schedule.reduce((s, r) => s + r.kg, 0) };
    return out;
  }
  // discretise a path into points (arcs into nArc pieces per 90°) for drawing
  function polyline(path, perQuarter = 6) {
    const pts = [];
    for (const s of path) {
      if (!pts.length) pts.push(s.a);
      if (s.t === "L") { pts.push(s.b); continue; }
      // circle through a, m, b
      const n = Math.max(2, Math.ceil(s.ang / 90 * perQuarter));
      const A = s.a, M = s.m, B = s.b, c = circumcentre(A, M, B), u = norm(sub(A, c)), wv = norm(sub(M, c)), nrm = norm(cross(u, wv)), v = cross(nrm, u), rr = Math.hypot(...sub(A, c));
      for (let q = 1; q <= n; q++) { const th = s.ang * DEG * q / n; pts.push(add(c, add(mul(u, rr * Math.cos(th)), mul(v, rr * Math.sin(th))))); }
    }
    return pts;
  }
  function circumcentre(A, B, C) {
    const a = sub(A, C), b = sub(B, C), axb = cross(a, b), d2 = 2 * (axb[0] ** 2 + axb[1] ** 2 + axb[2] ** 2) || 1e-12;
    const t1 = mul(b, a[0] ** 2 + a[1] ** 2 + a[2] ** 2), t2 = mul(a, b[0] ** 2 + b[1] ** 2 + b[2] ** 2);
    return add(C, mul(cross(sub(t1, t2), axb), 1 / d2));
  }
  return { detailAll, polyline, pathLen, rules, link2D, crosstie2D };
})();
if (typeof module !== "undefined") module.exports = DET;
