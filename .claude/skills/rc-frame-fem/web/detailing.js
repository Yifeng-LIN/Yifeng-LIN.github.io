// ===== Reinforcement detailing: code rules -> continuous, clash-free bent bars -> checks -> clash check -> schedule =====
// Deterministic: the same design payload always gives the same bars, checks and schedule.
// Geometry in global mm. A bar path is a list of segments:
//   {t:"L", a:[x,y,z], b:[x,y,z]}                       straight
//   {t:"A", a:[..], m:[..], b:[..], r: R, ang: deg}     circular arc through a, m, b (centre-line radius R)
// Order of work (each step only places bars that keep clear of the bars already placed):
//   1. lines: members of one family that continue through a node form a line (beam line, column stack, arch rib)
//   2. curved column-type lines (arch ribs, dome meridians): continuous bars bent through every kink
//   3. straight column lines: their vertical bars (and lap cranks) are reserved for the beams to pass between
//   4. beam lines by priority: continuous bars through the supports, fillets at kinks, anchorage hooks at the
//      ends; each layer is put where it clears every bar already placed (sideways first, else the layer moves)
//   5. straight column bars: foundation feet, starters on members, laps with cranks, top bends under the beam bars
//   6. links, ties and crossties (moved off the heights of bars crossing the joint), member checks
//   7. clash check of every bar against every other bar (pipeline gate), bar schedule
const DET = (() => {
  const add = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const mul = (p, s) => [p[0] * s, p[1] * s, p[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = v => Math.hypot(v[0], v[1], v[2]);
  const norm = p => { const l = len(p) || 1; return mul(p, 1 / l); };
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const DEG = Math.PI / 180;

  // ------------------------------------------------------------------ code rules
  function rules(code, mat, seismic) {
    const EC = code === "EC2";
    const r = {
      code, seismic,
      mandrel: d => EC ? (d <= 16 ? 4 * d : 7 * d) : (mat.fyk >= 500 ? (d < 28 ? 6 * d : 7 * d) : 4 * d),   // EN 1992-1-1 Tab. 8.1N / GB 50010
      refMandrel: EC ? "EN 1992-1-1 §8.3, Tab. 8.1N" : "GB 50010 §9.3 / 22G101-1",
      hookExt: d => EC ? Math.max(10 * d, 70) : (seismic ? Math.max(10 * d, 75) : Math.max(5 * d, 50)),
      refHook: EC ? "EN 1992-1-1 §8.5, Fig. 8.5" : (seismic ? "GB 50011 §6.3.3, §6.3.9" : "GB 50010 §9.2.9"),
      lbRqd: (d, poorBond) => {
        if (EC) { const fbd = 2.25 * (poorBond ? 0.7 : 1.0) * 1.0 * mat.fctd; return d / 4 * mat.fyd / fbd; }
        const lab = 0.14 * mat.fyd / mat.fctd * d; return seismic ? 1.15 * lab : lab;
      },
      refAnch: EC ? "EN 1992-1-1 §8.4.3–8.4.4" : "GB 50010 §8.3.1; GB 50011 (laE)",
      cmin: EC ? 25 : 20, refCover: EC ? "EN 1992-1-1 §4.4.1.2" : "GB 50010 §8.2.1",
      clearMin: (d, top) => EC ? Math.max(d, 25) : (top ? Math.max(30, 1.5 * d) : Math.max(25, d)),
      refClear: EC ? "EN 1992-1-1 §8.2" : "GB 50010 §9.2.1",
      restrain: EC ? 150 : (seismic ? 200 : 250), refRestrain: EC ? "EN 1992-1-1 §9.5.3(6)" : "GB 50011 §6.3.9",
      colTopTail: d => 12 * d, refColTop: EC ? "EN 1992-1-1 §9.5 / Fig. 8.1" : "GB 50010 / 22G101-1 (12d)",
      refLap: EC ? "EN 1992-1-1 §8.7.3" : "GB 50010 §8.4.4",
      refCoupler: EC ? "EN 1992-1-1 §8.7.1; EN 1998-1 §5.6.3" : "GB 50010 §8.4.7; GB 50011 §6.3.8",
      refClash: EC ? "EN 1992-1-1 §8.2: bars must not intersect" : "GB 50010 §9.2.1: bars must not intersect",
      refLine: EC ? "EN 1992-1-1 §8.3, §8.7 (continuous bars, couplers)" : "GB 50010 §8.4 (continuous bars, couplers)",
      stock: 12000,
    };
    r.lbdHook = (d, poor) => EC ? Math.max(0.7 * r.lbRqd(d, poor), 0.3 * r.lbRqd(d, poor), 10 * d, 100) : r.lbRqd(d, poor);
    r.lbdStraight = (d, poor) => EC ? Math.max(r.lbRqd(d, poor), 10 * d, 100) : r.lbRqd(d, poor);
    r.lap = (d, poor) => EC ? Math.max(1.5 * r.lbdStraight(d, poor), 0.3 * 1.5 * r.lbRqd(d, poor), 15 * d, 200) : Math.max(1.4 * r.lbRqd(d, poor), 300);
    r.tailGB = d => 15 * d;
    r.bendR = d => r.mandrel(d) / 2 + d / 2;                     // centre-line radius of a main-bar bend
    return r;
  }
  // a corner bar of diameter phi sits inside a link bend of mandrel Ds: move it inward by this much in both directions
  const insetFor = (phi, Ds) => Math.max(Ds / 2 - phi / 2, 0) * (1 - Math.SQRT1_2);

  // ------------------------------------------------------------------ path geometry
  function Turtle(p, q, angDeg) { this.p = p; this.q = q; this.h = angDeg; this.s = []; }
  Turtle.prototype.fwd = function (L) {
    if (L <= 1e-6) return this;
    const np = this.p + L * Math.cos(this.h * DEG), nq = this.q + L * Math.sin(this.h * DEG);
    this.s.push({ t: "L", a: [this.p, this.q], b: [np, nq] }); this.p = np; this.q = nq; return this;
  };
  Turtle.prototype.turn = function (deg, R, dir) {
    const h = this.h * DEG, nx = dir > 0 ? -Math.sin(h) : Math.sin(h), ny = dir > 0 ? Math.cos(h) : -Math.cos(h);
    const cx = this.p + nx * R, cy = this.q + ny * R, a0 = Math.atan2(this.q - cy, this.p - cx);
    const a1 = a0 + dir * deg * DEG, am = a0 + dir * deg * DEG / 2, b = [cx + R * Math.cos(a1), cy + R * Math.sin(a1)];
    this.s.push({ t: "A", a: [this.p, this.q], m: [cx + R * Math.cos(am), cy + R * Math.sin(am)], b, r: R, ang: deg });
    this.p = b[0]; this.q = b[1]; this.h += dir * deg; return this;
  };
  // closed link (rectangle a x c half-sizes of the centre line, bend radius R, two 135° hooks with straight ext)
  function link2D(a, c, R, ext) {
    const probe = new Turtle(0, 0, 135).fwd(ext).turn(135, R, -1);
    const ps = [-a + R, c], t = new Turtle(ps[0] - probe.p, ps[1] - probe.q, 135);
    t.fwd(ext).turn(135, R, -1).fwd(2 * a - 2 * R).turn(90, R, -1).fwd(2 * c - 2 * R).turn(90, R, -1).fwd(2 * a - 2 * R).turn(90, R, -1).fwd(2 * c - 2 * R).turn(135, R, -1).fwd(ext);
    return t.s;
  }
  function crosstie2D(c, R, ext) {
    const probe = new Turtle(0, 0, -45).fwd(ext).turn(135, R, +1);
    const t = new Turtle(R - probe.p, -c - probe.q, -45);
    t.fwd(ext).turn(135, R, +1).fwd(2 * c).turn(135, R, +1).fwd(ext);
    return t.s;
  }
  const map2D = (segs, P) => segs.map(s => s.t === "L" ? { t: "L", a: P(s.a), b: P(s.b) } : { t: "A", a: P(s.a), m: P(s.m), b: P(s.b), r: s.r, ang: s.ang });
  const segLen = s => s.t === "L" ? len(sub(s.b, s.a)) : s.r * s.ang * DEG;
  const pathLen = path => path.reduce((t, s) => t + segLen(s), 0);
  const revSegs = segs => segs.slice().reverse().map(s => s.t === "L" ? { t: "L", a: s.b, b: s.a } : { t: "A", a: s.b, m: s.m, b: s.a, r: s.r, ang: s.ang });
  const shiftSegs = (segs, v) => segs.map(s => s.t === "L" ? { t: "L", a: add(s.a, v), b: add(s.b, v) } : { t: "A", a: add(s.a, v), m: add(s.m, v), b: add(s.b, v), r: s.r, ang: s.ang });
  // straight part along tdir, 90° bend of centre-line radius R towards bdir, then a tail along bdir
  function bentEnd(Pstart, tdir, bdir, straight, R, tail) {
    const segs = [], P1 = add(Pstart, mul(tdir, straight));
    if (straight > 1e-6) segs.push({ t: "L", a: Pstart, b: P1 });
    const C = add(P1, mul(bdir, R)), P2 = add(C, mul(tdir, R)), Pm = add(C, mul(norm(sub(tdir, bdir)), R));
    segs.push({ t: "A", a: P1, m: Pm, b: P2, r: R, ang: 90 });
    if (tail > 1e-6) segs.push({ t: "L", a: P2, b: add(P2, mul(bdir, tail)) });
    return segs;
  }
  // polyline through vertices with a circular fillet (centre-line radius r) at every kink: one continuous bent bar
  function filletPath(V, r) {
    const segs = []; let cur = V[0];
    for (let k = 1; k < V.length - 1; k++) {
      const d1 = norm(sub(V[k], V[k - 1])), d2 = norm(sub(V[k + 1], V[k])), th = Math.acos(clamp(dot(d1, d2), -1, 1));
      if (th < 0.2 * DEG) continue;
      const l1 = len(sub(V[k], cur)), l2 = len(sub(V[k + 1], V[k])) / 2, tn = Math.tan(th / 2);
      const rr = Math.min(r, l1 / tn * 0.999, l2 / tn * 0.999), t = rr * tn;
      const A = sub(V[k], mul(d1, t)), B = add(V[k], mul(d2, t)), bis = norm(sub(d2, d1)), C = add(V[k], mul(bis, rr / Math.cos(th / 2)));
      if (len(sub(A, cur)) > 1e-6) segs.push({ t: "L", a: cur, b: A });
      segs.push({ t: "A", a: A, m: sub(C, mul(bis, rr)), b: B, r: rr, ang: th / DEG });
      cur = B;
    }
    if (len(sub(V[V.length - 1], cur)) > 1e-6) segs.push({ t: "L", a: cur, b: V[V.length - 1] });
    return segs;
  }
  // stock lengths: a long bar is cut inside straight runs (away from bends) and joined by mechanical couplers
  function splitStock(segs, stock) {
    const pieces = []; let cur = [], acc = 0;
    for (const s of segs) {
      let L = segLen(s), seg = s;
      while (seg.t === "L" && acc + L > stock - 300 && L > 900) {
        const x = clamp(stock - 300 - acc, 400, L - 400), P = add(seg.a, mul(norm(sub(seg.b, seg.a)), x));
        cur.push({ t: "L", a: seg.a, b: P }); pieces.push(cur); cur = []; acc = 0;
        seg = { t: "L", a: P, b: seg.b }; L = L - x;
      }
      cur.push(seg); acc += L;
    }
    if (cur.length) pieces.push(cur);
    return pieces;
  }
  function polyline(path, perQuarter = 6) {
    const pts = [];
    for (const s of path) {
      if (!pts.length) pts.push(s.a);
      if (s.t === "L") { pts.push(s.b); continue; }
      const n = Math.max(2, Math.ceil(s.ang / 90 * perQuarter)), c = circumcentre(s.a, s.m, s.b), u = norm(sub(s.a, c)), wv = norm(sub(s.m, c)), nr = norm(cross(u, wv)), v = cross(nr, u), rr = len(sub(s.a, c));
      for (let q = 1; q <= n; q++) { const th = s.ang * DEG * q / n; pts.push(add(c, add(mul(u, rr * Math.cos(th)), mul(v, rr * Math.sin(th))))); }
    }
    return pts;
  }
  function circumcentre(A, B, C) {
    const a = sub(A, C), b = sub(B, C), axb = cross(a, b), d2 = 2 * dot(axb, axb) || 1e-12;
    return add(C, mul(cross(sub(mul(b, dot(a, a)), mul(a, dot(b, b))), axb), 1 / d2));
  }
  // midpoint of the closest points of two lines (the vertex of two offset lines meeting at a kink)
  function lineMeet(P1, d1, P2, d2) {
    const w = sub(P1, P2), a = dot(d1, d1), b = dot(d1, d2), c = dot(d2, d2), d = dot(d1, w), e = dot(d2, w), D = a * c - b * b;
    if (Math.abs(D) < 1e-9) return mul(add(P1, P2), 0.5);
    const t = (b * e - c * d) / D, s = (a * e - b * d) / D;
    return mul(add(add(P1, mul(d1, t)), add(P2, mul(d2, s))), 0.5);
  }
  function segSegDist(p1, q1, p2, q2) {
    const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
    let s, t;
    if (a < 1e-9 && e < 1e-9) return len(r);
    if (a < 1e-9) { s = 0; t = clamp(f / e, 0, 1); }
    else {
      const c = dot(d1, r);
      if (e < 1e-9) { t = 0; s = clamp(-c / a, 0, 1); }
      else {
        const b = dot(d1, d2), den = a * e - b * b;
        s = den > 1e-12 ? clamp((b * f - c * e) / den, 0, 1) : 0; t = (b * s + f) / e;
        if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
      }
    }
    return len(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
  }
  // point of segment [a,b] closest to the infinite line (P, dir)
  function segClosestToLine(a, b, P, dir) {
    const d = sub(b, a), L2 = dot(d, d); if (L2 < 1e-9) return a;
    const w = sub(a, P), bb = dot(d, dir), c = dot(dir, dir), D = L2 * c - bb * bb;
    const s = D > 1e-9 ? clamp((bb * dot(dir, w) - c * dot(d, w)) / D, 0, 1) : 0;
    return add(a, mul(d, s));
  }

  // ------------------------------------------------------------------ members, connectivity, lines
  function frame(d) {
    const ex = norm(sub(d.j, d.i)), ey = Math.abs(ex[2]) > 0.999 ? [1, 0, 0] : norm([-ex[2] * ex[0], -ex[2] * ex[1], 1 - ex[2] * ex[2]]);
    return [ex, ey, cross(ex, ey)];
  }
  // size of a member's cross-section seen along direction e (mm)
  function extentAlong(m, e) {
    const [, y, z] = frame(m);
    return m.kind === "column" ? (Math.abs(dot(e, y)) * m.b + Math.abs(dot(e, z)) * m.h) * 1000 : (Math.abs(dot(e, y)) * m.h + Math.abs(dot(e, z)) * m.b) * 1000;
  }
  function graph(P) {
    const at = {}, pos = {};
    for (const [n, d] of Object.entries(P.members)) {
      (at[d.ni] = at[d.ni] || []).push(n); (at[d.nj] = at[d.nj] || []).push(n);
      pos[d.ni] = mul(d.i, 1000); pos[d.nj] = mul(d.j, 1000);
    }
    const away = (d, key) => key === d.ni ? norm(sub(d.j, d.i)) : norm(sub(d.i, d.j));
    const colAt = key => { const cs = (at[key] || []).map(n => P.members[n]).filter(d => d.kind === "column"); return cs.find(d => d.nj === key) || cs[0] || null; };
    return { at, away, pos: k => pos[k], colAt, supports: new Set(P.support_nodes || []) };
  }
  // members of one family continue through a node when they are within 35° of straight; at most two lines per family per node
  function buildChains(P, G) {
    const link = {}; for (const n in P.members) link[n] = { i: null, j: null };
    for (const key of Object.keys(G.at).sort()) for (const fam of ["column", "beam"]) {
      const L = G.at[key].filter(n => (P.members[n].kind === "column") === (fam === "column")).sort();
      const pairs = [];
      for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) { const c = dot(G.away(P.members[L[a]], key), G.away(P.members[L[b]], key)); if (c < -Math.cos(35 * DEG)) pairs.push([c, L[a], L[b]]); }
      pairs.sort((p, q) => p[0] - q[0] || (p[1] + "|" + p[2] < q[1] + "|" + q[2] ? -1 : 1));
      const used = new Set(); let k = 0;
      for (const [, a, b] of pairs) {
        if (used.has(a) || used.has(b) || k >= 2) continue;
        used.add(a); used.add(b); k++;
        link[a][P.members[a].ni === key ? "i" : "j"] = b; link[b][P.members[b].ni === key ? "i" : "j"] = a;
      }
    }
    const endKey = (n, end) => end === "i" ? P.members[n].ni : P.members[n].nj;
    const seen = new Set(), chains = [];
    for (const start of Object.keys(P.members).sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
      if (seen.has(start)) continue;
      let cur = start, from = "i", guard = 0, closed = false;
      while (link[cur][from] && guard++ < 100000) {
        const nx = link[cur][from], k = endKey(cur, from);
        if (nx === start) { closed = true; break; }
        from = P.members[nx].ni === k ? "j" : "i"; cur = nx;
      }
      const first = closed ? start : cur, items = [], nodes = [];
      let m = first, entry = closed ? "i" : from; guard = 0;
      while (m && !seen.has(m) && guard++ < 100000) {
        seen.add(m); items.push({ name: m, rev: entry === "j" });
        if (!nodes.length) nodes.push(endKey(m, entry));
        const exit = entry === "i" ? "j" : "i", k = endKey(m, exit); nodes.push(k);
        const nx = link[m][exit]; if (!nx || seen.has(nx)) break;
        entry = P.members[nx].ni === k ? "i" : "j"; m = nx;
      }
      const fam = P.members[first].kind === "column" ? "column" : "beam";
      const dirs = items.map(it => { const d = P.members[it.name], e = norm(sub(d.j, d.i)); return it.rev ? mul(e, -1) : e; });
      const isClosed = closed && items.length > 2 && nodes[0] === nodes[nodes.length - 1];
      let kinked = false;
      for (let k = 1; k < dirs.length; k++) if (dot(dirs[k - 1], dirs[k]) < Math.cos(1 * DEG)) kinked = true;
      if (isClosed && dot(dirs[dirs.length - 1], dirs[0]) < Math.cos(1 * DEG)) kinked = true;
      chains.push({ id: "L" + (chains.length + 1), fam, items, nodes, closed: isClosed, kinked, dirs });
    }
    return chains;
  }

  // ------------------------------------------------------------------ placed bars (spatial hash) and slot search
  function Obstacles(cell) { this.cell = cell || 600; this.map = new Map(); this.segs = []; }
  Obstacles.prototype.add = function (a, b, r, owner, line) {
    const s = { a, b, r, owner, line, g: norm(sub(b, a)) }, id = this.segs.length, c = this.cell; this.segs.push(s);
    const lo = [0, 1, 2].map(q => Math.floor((Math.min(a[q], b[q]) - r) / c)), hi = [0, 1, 2].map(q => Math.floor((Math.max(a[q], b[q]) + r) / c));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const k = x + "," + y + "," + z; let L = this.map.get(k); if (!L) this.map.set(k, L = []); L.push(id);
    }
  };
  Obstacles.prototype.addPath = function (path, d, owner, line) { const pts = polyline(path, 6); for (let k = 0; k < pts.length - 1; k++) this.add(pts[k], pts[k + 1], d / 2, owner, line); };
  Obstacles.prototype.near = function (P, rad) {
    const c = this.cell, ids = new Set(), lo = P.map(v => Math.floor((v - rad) / c)), hi = P.map(v => Math.floor((v + rad) / c));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const L = this.map.get(x + "," + y + "," + z); if (L) for (const i of L) ids.add(i); }
    return [...ids].sort((a, b) => a - b).map(i => this.segs[i]).filter(s => segSegDist(s.a, s.b, P, P) < rad + s.r);
  };
  // forbidden lateral positions p for a bar through X0 + z k + p n running along e (r = its radius).
  // Each placed segment is seen in the bar's cross-section plane (n, k): the positions p where the bar would come
  // closer than the two radii form one interval (a capsule cut by the layer line). A segment running alongside in the
  // same layer keeps the clear spacing instead. An interval covering the whole width blocks the layer.
  function capsuleCut(A, B, rr) {
    let t0 = 0, t1 = 1; const dk = B[1] - A[1];
    if (Math.abs(dk) < 1e-9) { if (Math.abs(A[1]) >= rr) return null; }
    else { let ta = (-rr - A[1]) / dk, tb = (rr - A[1]) / dk; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(0, ta); t1 = Math.min(1, tb); if (t0 > t1) return null; }
    let mn = Infinity, mx = -Infinity;
    for (let q = 0; q <= 16; q++) { const t = t0 + (t1 - t0) * q / 16, pn = A[0] + (B[0] - A[0]) * t, pk = A[1] + dk * t, w = Math.sqrt(Math.max(rr * rr - pk * pk, 0)); mn = Math.min(mn, pn - w); mx = Math.max(mx, pn + w); }
    return [mn - 0.5, mx + 0.5];
  }
  function constraints(near, X0, e, n, k, z, r, clear, lo, hi, uSkip) {
    const out = { intervals: [], blocked: false }, B0 = add(X0, mul(k, z));
    for (const s of near) {
      if (s.dir && Math.abs(dot(s.dir, e)) < 0.7) continue;
      if (uSkip && uSkip(dot(sub(s.a, X0), e), dot(sub(s.b, X0), e))) continue;
      const rr = r + s.r + 1, A2 = [dot(sub(s.a, B0), n), dot(sub(s.a, B0), k)], B2 = [dot(sub(s.b, B0), n), dot(sub(s.b, B0), k)];
      let iv;
      if (Math.abs(dot(s.g, e)) > 0.77 && Math.abs(A2[1] + B2[1]) / 2 < r + s.r - 1) { const m = (A2[0] + B2[0]) / 2, hw = Math.abs(B2[0] - A2[0]) / 2 + r + s.r + clear; iv = [m - hw, m + hw]; }
      else iv = capsuleCut(A2, B2, rr);
      if (!iv) continue;
      if (iv[0] <= lo && iv[1] >= hi) out.blocked = true; else out.intervals.push(iv);
    }
    return out;
  }
  // n positions in [lo, hi]: the outermost first, the rest spread evenly, spacing >= sp, outside the forbidden intervals
  function choose(n, lo, hi, sp, forb) {
    if (n <= 0) return [];
    // merge the forbidden intervals once, then test positions by binary search
    const M = []; for (const iv of forb.filter(v => v[1] > lo - 1 && v[0] < hi + 1).sort((p, q) => p[0] - q[0])) { if (M.length && iv[0] <= M[M.length - 1][1]) M[M.length - 1][1] = Math.max(M[M.length - 1][1], iv[1]); else M.push([iv[0], iv[1]]); }
    const inside = p => { let a = 0, b = M.length - 1; while (a <= b) { const m = (a + b) >> 1; if (p <= M[m][0]) b = m - 1; else if (p >= M[m][1]) a = m + 1; else return true; } return false; };
    const ok = p => p >= lo - 1e-6 && p <= hi + 1e-6 && !inside(p);
    const scan = (from, to, step) => { for (let p = from; step > 0 ? p <= to + 1e-9 : p >= to - 1e-9; p += step) if (ok(p)) return p; return null; };
    const L = scan(lo, hi, 0.5); if (L === null) return null;
    if (n === 1) { const c = scan((lo + hi) / 2, hi, 0.5); return [c !== null ? c : L]; }
    const R = scan(hi, L + sp * (n - 1), -0.5); if (R === null) return null;
    const out = [L]; let prev = L;
    for (let k = 1; k < n - 1; k++) {
      const target = L + k * (R - L) / (n - 1); let best = null;
      for (let dlt = 0; dlt <= R - L && best === null; dlt += 0.5) for (const p of [target + dlt, target - dlt]) if (p >= prev + sp && p <= R - sp * (n - 1 - k) && ok(p)) { best = p; break; }
      if (best === null) return null; out.push(best); prev = best;
    }
    out.push(R); return out.map(v => Math.round(v * 2) / 2);
  }

  // face of a bar in a column layout: the nearer of the two outer bar lines (corners count to the x faces);
  // returns the inward unit direction in section coordinates
  const faceIn = xy => {
    const mx = Math.max(...xy.map(q => Math.abs(q[0]))), my = Math.max(...xy.map(q => Math.abs(q[1])));
    return (x, y) => (mx - Math.abs(x) <= my - Math.abs(y) + 0.6) ? [-Math.sign(x) || -1, 0] : [0, -Math.sign(y) || -1];
  };

  // ------------------------------------------------------------------ main
  function detailAll(P, seismic) {
    const R = rules(P.code, P.mat, seismic), G = graph(P), chains = buildChains(P, G), free = P.type === "free";
    const cover = P.cover_m * 1000, obs = new Obstacles(600), reserve = new Obstacles(600);
    const out = { members: {}, chainBars: {}, chains: [], memberChains: {}, miter: {}, rules: { code: P.code } };
    for (const n in P.members) { out.members[n] = { bars: [], checks: [] }; out.memberChains[n] = []; out.miter[n] = { i: null, j: null }; }
    const mem = n => P.members[n];
    const chk = (n, key, ref, req, prov, ok, unit = "mm", extra) => out.members[n].checks.push(Object.assign({ key, ref, req: Math.round(req * 10) / 10, prov: Math.round(prov * 10) / 10, ok, unit }, extra || {}));
    const hTop = d => free ? d.h * 500 : 0;          // grid beams hang below the node (top flush with the floor); free members are centred on their axis
    const kink = {};                                  // member -> {i: angle, j: angle} where its line bends
    for (const c of chains) {
      c.items.forEach(it => out.memberChains[it.name].push(c.id));
      for (let k = 0; k < c.items.length; k++) {
        const nx = k + 1 < c.items.length ? k + 1 : (c.closed ? 0 : -1); if (nx < 0) continue;
        const th = Math.acos(clamp(dot(c.dirs[k], c.dirs[nx]), -1, 1)); if (th < 1 * DEG) continue;
        const nrm = norm(add(c.dirs[k], c.dirs[nx])), a = c.items[k], b = c.items[nx], ea = a.rev ? "i" : "j", eb = b.rev ? "j" : "i";
        out.miter[a.name][ea] = nrm.map(v => +v.toFixed(6)); out.miter[b.name][eb] = nrm.map(v => +v.toFixed(6));
        (kink[a.name] = kink[a.name] || {})[ea] = th; (kink[b.name] = kink[b.name] || {})[eb] = th;
      }
    }
    // a bar path is clean when it keeps clear of every placed bar (touching allowed)
    const clean = (segs, phi) => {
      const pts = polyline(segs, 6), lo = [0, 1, 2].map(q => Math.min(...pts.map(p => p[q]))), hi = [0, 1, 2].map(q => Math.max(...pts.map(p => p[q])));
      const C = mul(add(lo, hi), 0.5), rad = len(sub(hi, lo)) / 2 + phi + 60, near = obs.near(C, rad).concat(reserve.near(C, rad));
      for (let k = 0; k < pts.length - 1; k++) for (const s of near) if (segSegDist(pts[k], pts[k + 1], s.a, s.b) < phi / 2 + s.r - 0.5) return false;
      return true;
    };
    // bars along a line are owned by the member holding the middle of the bar (for viewing and schedules by member)
    const ownerOf = (path, names) => {
      const pts = polyline(path, 2); let acc = 0; const tot = pts.reduce((s, p, k) => k ? s + len(sub(p, pts[k - 1])) : 0, 0); let mid = pts[0];
      for (let k = 1; k < pts.length; k++) { const L = len(sub(pts[k], pts[k - 1])); if (acc + L >= tot / 2) { mid = add(pts[k - 1], mul(sub(pts[k], pts[k - 1]), (tot / 2 - acc) / (L || 1))); break; } acc += L; }
      let best = names[0], bd = Infinity;
      for (const n of names) { const d = mem(n), dd = segSegDist(mul(d.i, 1000), mul(d.j, 1000), mid, mid); if (dd < bd - 1e-6) { bd = dd; best = n; } }
      return best;
    };
    const lineBars = (cid, names, pieces, base) => {
      for (const pc of pieces) {
        const b = Object.assign({}, base, { path: pc, len: pathLen(pc), chain: cid, member: ownerOf(pc, names) });
        (out.chainBars[cid] = out.chainBars[cid] || []).push(b);
        obs.addPath(pc, b.d, cid, b.line);
      }
    };
    const memBar = (n, owner, b) => { out.members[n].bars.push(b); if (!b.copies) obs.addPath(b.path, b.d, owner, b.line || (n + ":" + out.members[n].bars.length)); };

    // ---------- 2. curved column-type lines: one continuous bent bar per section position
    const curvedCols = chains.filter(c => c.fam === "column" && c.kinked);
    for (const c of curvedCols) {
      const names = c.items.map(it => it.name), ref = names.map(mem).reduce((a, d) => (d.bars.As > a.bars.As ? d : a)), phi = ref.bars.d, rb = R.bendR(phi);
      // one bar layout along the whole line (the largest requirement), fitted into the smallest section of the line
      const bminL = Math.min(...names.map(n => mem(n).b)), hminL = Math.min(...names.map(n => mem(n).h));
      const aRef = cover + Math.max(...names.map(n => mem(n).stirrups.d)) + phi / 2;
      const sx = (bminL * 500 - aRef) / Math.max(ref.b * 500 - aRef, 1), sy = (hminL * 500 - aRef) / Math.max(ref.h * 500 - aRef, 1);
      const lineXY = ref.bars.xy.map(([x, y]) => [+(x * Math.min(sx, 1)).toFixed(1), +(y * Math.min(sy, 1)).toFixed(1)]);
      for (const n of names) out.members[n].layout = { xy: lineXY, d: phi, n: lineXY.length };
      const frames = c.items.map(it => { const d = mem(it.name), [ex, ey, ez] = frame(d); return { d, e: it.rev ? mul(ex, -1) : ex, u: ey, v: ez }; });
      const faceL = faceIn(lineXY);
      lineXY.forEach(([x, y], q) => {
        const off = f => add(mul(f.u, x), mul(f.v, y)), N = c.nodes.length, V = [];
        if (c.closed) { for (let k = 0; k < N - 1; k++) { const fa = frames[(k - 1 + frames.length) % frames.length], fb = frames[k]; V.push(lineMeet(add(G.pos(c.nodes[k]), off(fa)), fa.e, add(G.pos(c.nodes[k]), off(fb)), fb.e)); } V.push(V[0]); }
        else {
          V.push(add(G.pos(c.nodes[0]), off(frames[0])));
          for (let k = 1; k < N - 1; k++) V.push(lineMeet(add(G.pos(c.nodes[k]), off(frames[k - 1])), frames[k - 1].e, add(G.pos(c.nodes[k]), off(frames[k])), frames[k].e));
          V.push(add(G.pos(c.nodes[N - 1]), off(frames[frames.length - 1])));
        }
        let segs = filletPath(V, rb);
        if (!c.closed) for (const end of [0, 1]) {
          const f = end ? frames[frames.length - 1] : frames[0], key = c.nodes[end ? N - 1 : 0], P0 = end ? segs[segs.length - 1].b : segs[0].a, along = end ? f.e : mul(f.e, -1);
          const in2 = faceL(x, y), inward = norm(add(mul(f.u, in2[0]), mul(f.v, in2[1])));
          const tail = G.supports.has(key) ? bentEnd(P0, along, mul(inward, -1), Math.max(R.lbdHook(phi, false), 20 * phi) - rb, rb, R.code === "EC2" ? 12 * phi : Math.max(6 * phi, 150))
            : bentEnd(P0, along, inward, 0, rb, Math.min(R.colTopTail(phi), 2 * Math.abs(in2[0] ? x : y) - rb - phi - 1));
          segs = end ? segs.concat(tail) : revSegs(tail).concat(segs);
        }
        lineBars(c.id, names, splitStock(segs, R.stock), { role: "col_long", d: phi, shape: "31", line: c.id + ":c" + q });
      });
      for (const n of names) chk(n, "lineBar", R.refLine, 0, 0, true, "", { line: c.id });
    }

    // column section geometry: corner bars, crank directions, crossties, and the plan lines of the tie hooks and
    // crossties ("curtains": a vertical bar inside the column must not stand on one of them)
    const colGeoCache = new Map(), nameOfObj = new Map(Object.entries(P.members).map(([n, d]) => [d, n]));
    // crossties: walking along a face, the fewest restrained bars so that no bar is further than the limit from one
    const restrainSet = xs => {
      const need = []; if (xs.length < 3) return need;
      let lastR = xs[0]; const end = xs[xs.length - 1];
      for (let i = 1; i < xs.length - 1; i++) {
        if (xs[i] - lastR <= R.restrain + 1e-6 || end - xs[i] <= R.restrain + 1e-6) continue;
        let j = i; while (j + 1 < xs.length - 1 && xs[j + 1] - xs[i] <= R.restrain + 1e-6) j++;
        need.push(xs[j]); lastR = xs[j]; i = j;
      }
      return need;
    };
    const colGeo = d => {
      if (colGeoCache.has(d)) return colGeoCache.get(d);
      const lay = (out.members[nameOfObj.get(d)] || {}).layout || d.bars, xy = lay.xy;
      const phi = lay.d, dst = d.stirrups.d, b = d.b * 1000, h = d.h * 1000, Dt = Math.max(R.mandrel(dst), phi), Rt = Dt / 2 + dst / 2, ext = R.hookExt(dst);
      const aF = cover + dst + phi / 2, dlF = insetFor(phi, Dt) + 0.5, a2 = b / 2 - cover - dst / 2, c2 = h / 2 - cover - dst / 2;
      const isCorner = (x, y) => Math.abs(x) >= b / 2 - aF - dlF - 0.5 && Math.abs(y) >= h / 2 - aF - dlF - 0.5;
      const xsF = [...new Set(xy.filter(q => Math.abs(q[1]) >= h / 2 - aF - dlF).map(q => q[0]))].sort((p, q) => p - q);
      const ysF = [...new Set(xy.filter(q => Math.abs(q[0]) >= b / 2 - aF - dlF).map(q => q[1]))].sort((p, q) => p - q);
      const needX = restrainSet(xsF), needY = restrainSet(ysF);
      const tp = link2D(a2, c2, Rt, ext), curtains = [tp[0], tp[tp.length - 1]].map(sg => ({ a: sg.a, b: sg.b, r: dst / 2 }));
      // crossties: hooks may point either way along the face; take the side that keeps clear of the neighbouring bars
      const sh = (phi + dst) / 2 - Rt, cross = [];
      // the hooks wrap the face bars themselves (centred on the bar line), the legs run between them
      const cF = h / 2 - aF, aFb = b / 2 - aF;
      const shape = (dir, pos, side) => dir === "x" ? map2D(crosstie2D(cF, Rt, ext), pq => [pos + side * (pq[0] + sh), pq[1], 0]) : map2D(crosstie2D(aFb, Rt, ext), pq => [pq[1], pos - side * (pq[0] + sh), 0]);
      const clearance = (pts, dir, pos) => { let m = Infinity; for (const [bx, by] of xy) { if (dir === "x" ? Math.abs(bx - pos) < 1 : Math.abs(by - pos) < 1) continue; for (let k = 0; k < pts.length - 1; k++) m = Math.min(m, segSegDist(pts[k], pts[k + 1], [bx, by, 0], [bx, by, 0]) - phi / 2 - dst / 2); } return m; };
      for (const [dir, list] of [["x", needX], ["y", needY]]) for (const pos of list) {
        const opts = [1, -1].map(side => { const sg = shape(dir, pos, side); return { side, sg, c: clearance(polyline(sg, 8), dir, pos) }; }).sort((p, q) => q.c - p.c || q.side - p.side);
        cross.push({ dir, pos, side: opts[0].side, segs: opts[0].sg });
        for (const sg of opts[0].sg) if (sg.t === "L") curtains.push({ a: sg.a.slice(0, 2), b: sg.b.slice(0, 2), r: dst / 2 });
      }
      const [ax, u, v] = frame(d);
      const g = { cross, xy, phi, dst, Dt, Rt, ext, a2, c2, isCorner, xsF, ysF, needX, needY, curtains, ax, u, v, I: mul(d.i, 1000),
        in2: faceIn(xy),
        crankDir: (x, y) => { if (isCorner(x, y)) return norm(add(mul(u, -Math.sign(x)), mul(v, -Math.sign(y)))); const f = g.in2(x, y); return norm(add(mul(u, f[0]), mul(v, f[1]))); } };
      colGeoCache.set(d, g); return g;
    };
    // does a bar path stand on a tie hook / crosstie of column col (vertical parts only)
    const onCurtain = (segs, phi, col) => {
      const g = colGeo(col), pts = polyline(segs, 6);
      for (let k = 0; k < pts.length - 1; k++) {
        const dv = sub(pts[k + 1], pts[k]), L = len(dv); if (L < 1e-6 || Math.abs(dot(dv, g.ax)) / L <= 0.5) continue;
        const pa = sub(pts[k], g.I), pb = sub(pts[k + 1], g.I), A = [dot(pa, g.u), dot(pa, g.v), 0], B = [dot(pb, g.u), dot(pb, g.v), 0];
        for (const cu of g.curtains) { const dd = segSegDist([...cu.a, 0], [...cu.b, 0], A, B); if (dd < cu.r + phi / 2 - 0.5) return true; }
      }
      return false;
    };
    // ---------- 3. straight column lines: reserve their vertical bars and lap cranks
    const straightCols = chains.filter(c => c.fam === "column" && !c.kinked);
    for (const c of straightCols) for (const [idx, it] of c.items.entries()) {
      const d = mem(it.name), g = colGeo(d), [ax, u, v] = frame(d), I = mul(d.i, 1000), Lc = d.length * 1000, phi = d.bars.d, above = idx < c.items.length - 1;
      const ext = R.lap(phi, false) + 300;
      for (const [x, y] of d.bars.xy) { const P0 = add(add(I, mul(u, x)), mul(v, y)); reserve.add(sub(P0, mul(ax, idx > 0 ? ext : 300)), add(P0, mul(ax, Lc + (above ? ext : 300))), phi / 2, c.id, "res"); }
    }

    // ---------- 4. beam lines, most nearly along global X first, then the longer lines
    const beamChains = chains.filter(c => c.fam === "beam").sort((a, b) => {
      const ka = Math.round(Math.abs(a.dirs[0][0]) * 100), kb = Math.round(Math.abs(b.dirs[0][0]) * 100);
      return kb - ka || b.items.length - a.items.length || a.id.localeCompare(b.id, "en", { numeric: true });
    });
    const anchInfo = {};
    for (const c of beamChains) {
      const names = c.items.map(it => it.name), ds = names.map(mem), F = c.items.length, n0 = c.nodes.length;
      const frames = c.items.map(it => { const d = mem(it.name), [ex, ey] = frame(d), e = it.rev ? mul(ex, -1) : ex; return { d, e, k: ey, n: cross(ey, e) }; });
      const dst = Math.max(...ds.map(d => d.stirrups.d)), bmin = Math.min(...ds.map(d => d.b * 1000)), hmin = Math.min(...ds.map(d => d.h * 1000));
      const bot = ds.map(d => d.bars.bottom).reduce((a, x) => (x.As > a.As ? x : a));
      const phiT = Math.max(...ds.map(d => d.bars.top_cont.d));
      const phiMax = Math.max(...ds.flatMap(d => [d.bars.bottom.d, d.bars.top_cont.d, d.bars.top_i.d, d.bars.top_j.d]));
      const Ds = Math.max(R.mandrel(dst), phiMax);
      names.forEach((n, i) => { out.members[n].linkD = Math.max(R.mandrel(ds[i].stirrups.d), phiMax); });
      const nodeP = k => G.pos(c.nodes[k]);
      const zTop = (f, phi, lay) => hTop(f.d) - (cover + dst + phi / 2) - lay * (phi + 25);
      const zBot = (f, phi, lay) => hTop(f.d) - f.d.h * 1000 + (cover + dst + phi / 2) + lay * (phi + 25);
      const rad = Math.max(...ds.map(d => Math.max(d.h, d.b))) * 1000 + 600;
      const nodeIdx = c.closed ? [...Array(n0 - 1).keys()] : [...Array(n0).keys()];
      const adjFrames = k => c.closed ? [(k - 1 + F) % F, k % F] : [k - 1, k].filter(q => q >= 0 && q < F);
      // at the line ends only what lies inside the end column (or past the bar end) matters
      const endLim = k => { const col = G.colAt(c.nodes[k]); return col ? extentAlong(col, frames[k ? F - 1 : 0].e) / 2 + 5 : 30 - cover; };
      const uSkipAt = k => c.closed || (k > 0 && k < n0 - 1) ? null : k === 0 ? ((lim => (ua, ub) => Math.max(ua, ub) < -lim)(endLim(0))) : ((lim => (ua, ub) => Math.min(ua, ub) > lim)(endLim(n0 - 1)));
      // links of each member: top leg follows the (possibly lowered) top layer, bottom leg the (possibly raised) bottom layer
      const link = names.map((n, i) => { const d = ds[i], dm = d.stirrups.d, Dl = Math.max(R.mandrel(dm), phiMax); return { a2: d.b * 500 - cover - dm / 2, c2: d.h * 500 - cover - dm / 2, R: Dl / 2 + dm / 2, ext: R.hookExt(dm), dm, Dl, drop: 0, rise: 0 }; });
      names.forEach((n, i) => { out.members[n].link = link[i]; });
      let linkKnown = false;
      // the two 135° hook tails of each member's links in the line's section coordinates (p, z)
      const hookTails = fi => {
        const L = link[fi], f = frames[fi], sgn = c.items[fi].rev ? -1 : 1, c2 = L.c2 - (L.drop + L.rise) / 2, zc = hTop(f.d) - f.d.h * 500 + (L.rise - L.drop) / 2;
        const tp = link2D(L.a2, c2, L.R, L.ext), P2 = q => [sgn * q[0], q[1] + zc];
        return [tp[0], tp[tp.length - 1]].map(sg => [P2(sg.a), P2(sg.b)]);
      };
      // a bar near a corner sits in the link bend (or under the hook): lower (raise) it until it clears the actual link
      // outline of every member of the line
      const outlineCache = new Map();
      const outline = (fi, drop, rise) => {
        const key = fi + "|" + drop + "|" + rise; if (outlineCache.has(key)) return outlineCache.get(key);
        const L = link[fi], f = frames[fi], sgn = c.items[fi].rev ? -1 : 1, c2 = L.c2 - (drop + rise) / 2, zc = hTop(f.d) - f.d.h * 500 + (rise - drop) / 2;
        const pts = polyline(map2D(link2D(L.a2, c2, L.R, L.ext), q => [sgn * q[0], q[1] + zc, 0]), 12);
        outlineCache.set(key, pts); return pts;
      };
      const zDrop = (p, zs, phi, top, drop, rise) => {
        let need = 0;
        frames.forEach((f, fi) => {
          const pts = outline(fi, drop, rise), lim = phi / 2 + link[fi].dm / 2 - 0.2;
          for (let dlt = 0; dlt <= phi; dlt += 0.25) {
            const B = [p, zs[fi] + (top ? -dlt : dlt), 0]; let ok = true;
            for (let k = 0; k < pts.length - 1 && ok; k++) if (segSegDist(pts[k], pts[k + 1], B, B) < lim) ok = false;
            if (ok) { need = Math.max(need, dlt); break; }
          }
        });
        return need;
      };
      // shift: how far (mm) the whole layer moves inward when the crossing bars leave no room at its normal level
      // bars near each node of the line: cached, and topped up with the bars placed since
      const nearMemo = new Map();
      const nearAt = k => {
        let m = nearMemo.get(k);
        if (!m) { m = { list: obs.near(nodeP(k), rad).concat(reserve.near(nodeP(k), rad)), upto: obs.segs.length }; nearMemo.set(k, m); }
        if (m.upto < obs.segs.length) { const X = nodeP(k); for (let i = m.upto; i < obs.segs.length; i++) { const sg = obs.segs[i]; if (segSegDist(sg.a, sg.b, X, X) < rad + sg.r) m.list.push(sg); } m.upto = obs.segs.length; }
        return m.list;
      };
      function solveLayer(nBars, phi, zfun, lay, top, nodesOnly, minShift) {
        const sp = phi + R.clearMin(phi, top), dl = insetFor(phi, Ds), pmax = bmin / 2 - cover - dst - phi / 2 - dl;
        for (let j = 0; j <= 45; j++) {
          const shift = (minShift || 0) + 4 * j, zs = frames.map(f => zfun(f, phi, lay) + (top ? -1 : 1) * shift);
          if (Math.abs(zs[0] - zfun(frames[0], phi, 0)) > hmin / 2 - cover) break;
          let blocked = false; const forb = [];
          for (const k of nodeIdx) {
            if (nodesOnly && !nodesOnly.includes(k)) continue;
            const X0 = nodeP(k), near = nearAt(k);
            for (const fi of adjFrames(k)) {
              const f = frames[fi], cs = constraints(near, X0, f.e, f.n, f.k, zs[fi], phi / 2, R.clearMin(phi, top), -pmax, pmax, uSkipAt(k));
              if (cs.blocked) blocked = true; forb.push(...cs.intervals);
            }
            if (blocked) break;
          }
          if (typeof process !== "undefined" && process.env.DBGL === c.id) console.log("SOLVE", c.id, "top", top, "lay", lay, "shift", shift, "blocked", blocked, "nodes", nodeIdx.map(k => c.nodes[k] + ":" + nearAt(k).length).join(","));
          for (const k of c.closed ? [] : [0, n0 - 1]) {   // legs at the line ends must not stand on a crosstie running along the line
            const col = G.colAt(c.nodes[k]); if (!col) continue;
            const g = colGeo(col), f = frames[k ? F - 1 : 0], X0 = nodeP(k);
            for (const cu of g.curtains) {
              const A = add(g.I, add(mul(g.u, cu.a[0]), mul(g.v, cu.a[1]))), B = add(g.I, add(mul(g.u, cu.b[0]), mul(g.v, cu.b[1]))), dv = sub(B, A);
              if (len(dv) < 1 || Math.abs(dot(norm(dv), f.e)) < 0.9) continue;
              const pc = dot(sub(A, X0), f.n), hw = cu.r + phi / 2 + 1; forb.push([pc - hw, pc + hw]);
            }
          }
          if (linkKnown) frames.forEach((f, fi) => {   // keep clear of the link hook tails
            for (const [A, B] of hookTails(fi)) { const iv = capsuleCut([A[0], A[1] - zs[fi]], [B[0], B[1] - zs[fi]], phi / 2 + link[fi].dm / 2 + 1); if (iv) forb.push(iv); }
          });
          if (blocked) continue;
          const ps = choose(nBars, -pmax, pmax, sp, forb);
          if (typeof process !== "undefined" && process.env.DBGL === c.id && !blocked && !ps) { const M = []; for (const iv of forb.filter(v => v[1] > -pmax && v[0] < pmax).sort((p, q) => p[0] - q[0])) { if (M.length && iv[0] <= M[M.length - 1][1]) M[M.length - 1][1] = Math.max(M[M.length - 1][1], iv[1]); else M.push([iv[0], iv[1]]); } console.log("FAIL", shift, "pmax", pmax.toFixed(1), "sp", sp, JSON.stringify(M.map(v => v.map(Math.round)))); }
          if (ps) return { ps, zs, shift, ok: true, dl, pmax };
        }
        if (typeof process !== "undefined" && process.env.DETDBG) { const zs = frames.map(f => zfun(f, phi, lay)); const fb = []; let bl = []; for (const k of nodeIdx) { if (nodesOnly && !nodesOnly.includes(k)) continue; const X0 = nodeP(k), near = obs.near(X0, rad).concat(reserve.near(X0, rad)); for (const fi of adjFrames(k)) { const f = frames[fi], cs = constraints(near, X0, f.e, f.n, f.k, zs[fi], phi / 2, R.clearMin(phi, top), -pmax, pmax, uSkipAt(k)); fb.push(...cs.intervals.map(v => v.map(Math.round))); if (cs.blocked) bl.push(k); } } console.log("NOSLOT", c.id, names[0], "n", nBars, "phi", phi, "top", top, "lay", lay, "pmax", pmax.toFixed(1), "sp", sp, "blockedAt", bl, "forb", JSON.stringify(fb.filter(v => v[1] > -pmax && v[0] < pmax))); }
        // no free slot: evenly spaced, each bar nudged to the nearest free position (what remains is reported by the clash check)
        const zs = frames.map(f => zfun(f, phi, lay) + (top ? -1 : 1) * (minShift || 0));
        const ps0 = nBars === 1 ? [0] : Array.from({ length: nBars }, (_, s) => -pmax + s * 2 * pmax / (nBars - 1));
        return { ps: ps0, zs, shift: minShift || 0, ok: false, dl, pmax };
      }
      // anchorage at a line end (start: end = 0, finish: end = 1) for a bar with offset function off
      function anchor(end, phi, top, off, kN, fN) {
        const kk = kN !== undefined ? kN : (end ? n0 - 1 : 0), fi = fN !== undefined ? fN : (end ? F - 1 : 0), f = frames[fi], key = c.nodes[kk], col = G.colAt(key), sg = end ? -1 : 1;
        const base = add(nodeP(kk), off(fi));
        if (!col) return { V: add(base, mul(f.e, sg * cover)), segs: [], info: null };
        const cdep = extentAlong(col, f.e), poor = top && f.d.h * 1000 > 250, cph = col.bars.d, cdst = col.stirrups.d;
        const dlc = insetFor(cph, Math.max(R.mandrel(cdst), cph));
        const lh0 = cdep - cover - cdst - cph - phi / 2 - dlc - (top ? 0 : (phiT + phi) / 2 + 2);
        const need = R.lbdStraight(phi, poor);
        if (R.code === "EC2" ? lh0 >= need : lh0 >= need && lh0 >= 0.5 * need + 5 * phi)
          return { V: add(base, mul(f.e, sg * (cdep / 2 - lh0))), segs: [], info: { straight: true, need, lh: lh0, cdep } };
        const r = R.bendR(phi), bdir = mul(f.k, top ? -1 : 1);
        const tailCap = top ? Infinity : f.d.h * 1000 - 2 * (cover + dst) - phiT - phi - r - 3;
        let first = null;
        for (let step = 0; step <= 30; step++) {
          const lh = lh0 - 5 * step; if (lh < r + 2 * phi) break;
          let tail, nd;
          if (R.code === "EC2") { nd = R.lbdHook(phi, poor); tail = Math.max(nd - (lh - r) - Math.PI * r / 2, 5 * phi); }
          else { nd = 0.4 * R.lbRqd(phi, poor); tail = R.tailGB(phi); }
          tail = Math.max(Math.min(tail, tailCap), 0);
          const A = add(base, mul(f.e, sg * (cdep / 2 - lh))), Vb = add(A, mul(f.e, sg * r));
          const hook = bentEnd(Vb, mul(f.e, -sg), bdir, 0, r, tail);
          const res = { V: Vb, segs: end ? hook : revSegs(hook), info: { straight: false, need: nd, lh, cdep, r, tail, D: R.mandrel(phi) } };
          if (!first) first = res;
          if (clean(hook, phi) && !onCurtain(hook, phi, col)) return res;
        }
        if (first) return first;
        const lh = Math.max(lh0, r + phi), A = add(base, mul(f.e, sg * (cdep / 2 - lh))), Vb = add(A, mul(f.e, sg * r)), tl = R.code === "EC2" ? 5 * phi : R.tailGB(phi);
        const hook = bentEnd(Vb, mul(f.e, -sg), bdir, 0, r, Math.min(tl, tailCap));
        return { V: Vb, segs: end ? hook : revSegs(hook), info: { straight: false, need: R.code === "EC2" ? R.lbdHook(phi, poor) : 0.4 * R.lbRqd(phi, poor), lh, cdep, r, tail: Math.min(tl, tailCap), D: R.mandrel(phi) } };
      }
      // one bar along the whole line at lateral position p, layer heights zs (per member), corner drop zc
      function lineBar(p, zs, zc, phi, top, tag) {
        const off = fi => add(mul(frames[fi].n, p), mul(frames[fi].k, zs[fi] + (top ? -zc : zc)));
        const rb = R.bendR(phi);
        if (c.closed) {   // closed ring: start in the middle of the first member, join with a coupler there
          const W = []; for (let k = 0; k < n0 - 1; k++) { const P0 = nodeP(k), fa = (k - 1 + F) % F, fb = k % F; W.push(lineMeet(add(P0, off(fa)), frames[fa].e, add(P0, off(fb)), frames[fb].e)); }
          const m = mul(add(W[0], W[1]), 0.5);
          return { pieces: splitStock(filletPath([m, ...W.slice(1), W[0], m], rb), R.stock), ends: [null, null] };
        }
        // a large depth step between collinear members ends the bar there (anchored in the support) instead of a long slope
        const gap = k => len(sub(add(nodeP(k), off(k)), add(nodeP(k), off(k - 1))));
        const breaks = []; for (let k = 1; k < n0 - 1; k++) if (dot(frames[k - 1].e, frames[k].e) > Math.cos(1 * DEG) && gap(k) > Math.max(150, 0.15 * hmin)) breaks.push(k);
        const bounds = [0, ...breaks, n0 - 1], pieces = []; let ends = [null, null];
        for (let r = 0; r < bounds.length - 1; r++) {
          const ks = bounds[r], ke = bounds[r + 1], V = [null];
          for (let k = ks + 1; k < ke; k++) {
            const P0 = nodeP(k), A = add(P0, off(k - 1)), B = add(P0, off(k)), dz = len(sub(B, A));
            if (dot(frames[k - 1].e, frames[k].e) > Math.cos(1 * DEG) && dz > 0.5) { const t = Math.max(3 * dz, 150); V.push(sub(A, mul(frames[k - 1].e, t)), add(B, mul(frames[k].e, t))); }
            else V.push(lineMeet(A, frames[k - 1].e, B, frames[k].e));
          }
          V.push(null);
          const a0 = anchor(0, phi, top, off, ks, ks), a1 = anchor(1, phi, top, off, ke, ke - 1);
          V[0] = a0.V; V[V.length - 1] = a1.V;
          pieces.push(...splitStock(a0.segs.concat(filletPath(V, rb), a1.segs), R.stock));
          if (r === 0) ends[0] = a0.info; if (r === bounds.length - 2) ends[1] = a1.info;
        }
        return { pieces, ends };
      }
      const pRec = {}; for (const n of names) pRec[n] = [];
      const record = (p, zs, phi) => c.items.forEach((it, fi) => pRec[it.name].push({ p: it.rev ? -p : p, z: zs[fi], phi, at: "all" }));
      const placeLine = (S, phi, top, role, lay) => S.ps.forEach((p, i) => {
        const zc = lay === 0 ? zDrop(p, S.zs, phi, top, top ? S.shift : topS.shift, top ? 0 : S.shift) : 0, tag = role + lay + "_" + i, res = lineBar(p, S.zs, zc, phi, top, tag);
        lineBars(c.id, names, res.pieces, { role, d: phi, shape: c.closed ? "51" : ["00", "11", "21"][(res.ends[0] && !res.ends[0].straight ? 1 : 0) + (res.ends[1] && !res.ends[1].straight ? 1 : 0)], line: c.id + ":" + tag });
        if (!anchInfo[c.id + role]) anchInfo[c.id + role] = res.ends;
        record(p, S.zs.map(z => z + (top ? -zc : zc)), phi);
      });
      // continuous top corner bars, continuous bottom bars (layer by layer)
      const topS = solveLayer(2, phiT, zTop, 0, true, null, 0);
      placeLine(topS, phiT, true, "top_cont", 0);
      // as many bars per layer as fit between the bars already there; the rest go to the next layer
      const fill = (total, perLayer, phi, zfun, top, nodesOnly, minShift, maxLay) => {
        const sets = []; let left = total, lay = 0, ok = true, sh = minShift;
        while (left > 0) {
          let S = null;
          for (let m = Math.min(perLayer, left); m >= 1 && !(S && S.ok); m--) S = solveLayer(m, phi, zfun, lay, top, nodesOnly, sh);
          if (!S.ok && lay < maxLay - 1) { lay++; continue; }
          if (!S.ok) { S = solveLayer(Math.min(perLayer, left), phi, zfun, lay, top, nodesOnly, sh); ok = false; }
          if (!sets.length) sh = S.shift;
          sets.push({ S, lay }); left -= S.ps.length; lay++;
          if (lay >= maxLay + 2) break;
        }
        return { sets, ok, shift: sets.length ? sets[0].S.shift : 0, layers: sets.length };
      };
      const BF = fill(bot.n, Math.ceil(bot.n / bot.layers), bot.d, zBot, false, null, 0, Math.max(bot.layers + 2, 3));
      BF.sets.forEach(({ S, lay }) => placeLine(S, bot.d, false, "bottom", lay));
      let botOk = BF.ok; const botShift = BF.shift;
      link.forEach(L => { L.drop = topS.shift; L.rise = botShift; }); linkKnown = true;
      // support bars at every node: the larger requirement of the two sides, cut off extra_top_len past the faces
      let supOk = true; const supAs = {};
      for (const k of nodeIdx) {
        const [fa, fb] = c.closed ? adjFrames(k) : [k - 1 >= 0 ? k - 1 : -1, k < F ? k : -1];
        const top = fi => fi < 0 ? null : (c.items[fi].rev ? frames[fi].d.bars[fi === fa ? "top_i" : "top_j"] : frames[fi].d.bars[fi === fa ? "top_j" : "top_i"]);
        const req = [top(fa), top(fb)].filter(Boolean).reduce((a, x) => (!a || x.As > a.As ? x : a), null);
        if (!req) continue;
        // a lowered top layer has a smaller lever arm: add support bars until the requirement is covered again
        const aB = Math.PI * req.d * req.d / 4, sideReq = [fa, fb].filter(fi => fi >= 0).map(fi => { const dd = frames[fi].d, d0 = dd.d_eff || dd.h * 1000 - cover - 30; return Math.max(dd.bars.top_i.As_req || 0, dd.bars.top_j.As_req || 0) * d0 / Math.max(d0 - topS.shift, 1); });
        const nNeed = topS.shift > 0 ? Math.max(req.n, Math.ceil((Math.max(...sideReq) - 2 * Math.PI * phiT * phiT / 4) / aB - 1e-9) + 2) : req.n;
        for (const fi of [fa, fb]) if (fi >= 0) { const nm = names[fi]; supAs[nm] = Math.max(supAs[nm] || 0, 2 * Math.PI * phiT * phiT / 4 + Math.max(nNeed - 2, 0) * aB); }
        if (nNeed <= 2) continue;
        const col = G.colAt(c.nodes[k]), phi = req.d, extra = nNeed - 2, P0 = nodeP(k);
        const le = fi => fi < 0 ? 0 : frames[fi].d.extra_top_len + (col ? extentAlong(col, frames[fi].e) / 2 : 0);
        const SF = fill(extra, extra, phi, zTop, true, [k], topS.shift, 4);
        supOk = supOk && SF.ok;
        SF.sets.forEach(({ S }, si) => S.ps.forEach((p, i0) => {
          const i = si * 100 + i0;
          const off = fi => add(mul(frames[fi].n, p), mul(frames[fi].k, S.zs[fi]));
          let segs, role = "top_s", shape = "00";
          if (fa >= 0 && fb >= 0) {
            const A = add(P0, off(fa)), B = add(P0, off(fb)), dz = len(sub(B, A)), t = Math.min(Math.max(3 * dz, 150), 0.4 * Math.min(le(fa), le(fb)));
            const mid = dot(frames[fa].e, frames[fb].e) > Math.cos(1 * DEG) && dz > 0.5 ? [sub(A, mul(frames[fa].e, t)), add(B, mul(frames[fb].e, t))] : [lineMeet(A, frames[fa].e, B, frames[fb].e)];
            const V = [sub(A, mul(frames[fa].e, le(fa))), ...mid, add(B, mul(frames[fb].e, le(fb)))];
            segs = filletPath(V, R.bendR(phi));
          } else {
            const end = fa < 0 ? 0 : 1, fi = end ? fa : fb, a = anchor(end, phi, true, off), cut = end ? sub(add(P0, off(fi)), mul(frames[fi].e, le(fi))) : add(add(P0, off(fi)), mul(frames[fi].e, le(fi)));
            segs = end ? [{ t: "L", a: cut, b: a.V }, ...a.segs] : [...a.segs, { t: "L", a: a.V, b: cut }];
            role = end ? "top_j" : "top_i"; shape = a.segs.length ? "11" : "00";
          }
          lineBars(c.id, names, splitStock(segs, R.stock), { role, d: phi, shape, line: c.id + ":s" + k + "_" + i });
          c.items.forEach((it, fi) => { if (fi === fa || fi === fb) pRec[it.name].push({ p: it.rev ? -p : p, z: S.zs[fi], phi, at: c.nodes[k] }); });
        }));
      }
      for (const n of names) out.members[n].lineP = pRec[n];
      // per member line checks
      for (const n of names) {
        chk(n, "lineBar", R.refLine, 0, 0, true, "", { line: c.id });
        if (topS.shift || botShift) {   // a lowered top / raised bottom layer loses lever arm: the provided steel must cover it
          const d0 = mem(n).d_eff || mem(n).h * 1000 - cover - 30, bb = mem(n).bars;
          const reqT = Math.max(bb.top_i.As_req || 0, bb.top_j.As_req || 0) * d0 / Math.max(d0 - topS.shift, 1), provT = topS.shift > 0 ? (supAs[n] || Math.min(bb.top_i.As, bb.top_j.As)) : Math.min(bb.top_i.As, bb.top_j.As);
          const reqB = (bb.bottom.As_req || 0) * d0 / Math.max(d0 - botShift, 1);
          chk(n, "layerShift", R.refClash, Math.round(Math.max(reqT / Math.max(provT, 1), reqB / Math.max(bb.bottom.As, 1)) * 100), 100, reqT <= provT * 1.0001 && reqB <= bb.bottom.As * 1.0001, "%", { shift: Math.max(topS.shift, botShift) });
        }
        if (!topS.ok || !botOk || !supOk) chk(n, "noSlot", R.refClash, 0, 0, false, "");
        if (BF.layers > bot.layers) chk(n, "barLayers", R.refClear, bot.layers, BF.layers, true, "");
      }
      out.chains.push({ id: c.id, fam: c.fam, members: names, closed: c.closed, kinked: c.kinked });
    }
    for (const c of curvedCols) out.chains.push({ id: c.id, fam: c.fam, members: c.items.map(x => x.name), closed: c.closed, kinked: true });

    // ---------- 5. straight columns: feet, starters, laps with cranks, top bends below every beam bar at the node
    for (const c of straightCols) for (const [idx, it] of c.items.entries()) {
      const d = mem(it.name), n = it.name, phi = d.bars.d, dst = d.stirrups.d, b = d.b * 1000, h = d.h * 1000;
      const [ax, u, v] = frame(d), I = mul(d.i, 1000), Lc = d.length * 1000, Q = (x, y, s) => add(add(add(I, mul(u, x)), mul(v, y)), mul(ax, s));
      const above = idx < c.items.length - 1, below = idx > 0, onSupport = G.supports.has(d.ni);
      const lap = R.lap(phi, false), rb = R.bendR(phi);
      // splices: bars at the same position above / below are joined by a mechanical coupler at mid-height of the
      // upper storey (outside the critical end regions); others continue straight by a lap length when they fit in
      // the next section, otherwise they are anchored in the joint like a top / starter bar
      const up = above ? mem(c.items[idx + 1].name) : null, dn = below ? mem(c.items[idx - 1].name) : null;
      const same = (m, x, y) => m && colGeo(m).phi === phi && colGeo(m).xy.some(q => Math.abs(q[0] - x) < 1 && Math.abs(q[1] - y) < 1);
      const fits = (m, x, y) => m && Math.abs(x) <= m.b * 500 - cover - m.stirrups.d - phi / 2 - 0.5 && Math.abs(y) <= m.h * 500 - cover - m.stirrups.d - phi / 2 - 0.5 && !colGeo(m).xy.some(q => Math.hypot(q[0] - x, q[1] - y) < (phi + colGeo(m).phi) / 2 + 1);
      let nCoup = 0, nDowel = 0;
      // height band of the bars crossing the joint at the top: tails go just below the lowest top bar
      const beamsTop = (G.at[d.nj] || []).map(mem).filter(m => m.kind !== "column");
      const hmax = beamsTop.length ? Math.max(...beamsTop.map(m => m.h * 1000)) : 0, hTopMax = beamsTop.length ? Math.max(...beamsTop.map(hTop)) : 0;
      let low = Infinity;
      for (const s of obs.near(mul(d.j, 1000), Math.max(b, h) + hmax + 600)) {
        if (Math.abs(dot(s.g, ax)) > 0.5 || s.owner === c.id) continue;
        const Qp = segClosestToLine(s.a, s.b, I, ax), sQ = dot(sub(Qp, I), ax), lat = len(sub(sub(Qp, I), mul(ax, sQ)));
        if (lat < Math.hypot(b, h) / 2 && sQ > Lc + hTopMax - hmax / 2 - 1 && sQ < Lc + hTopMax + 100) low = Math.min(low, sQ - s.r);
      }
      const H0 = Math.min(low, Lc - cover - dst);
      // bottom of a starter (column standing on a member): above the highest bar crossing the footprint
      // starter on a member: above every bar (and its links) of the supporting member within the column footprint
      let topB = -Infinity;
      if (!onSupport) {
        const linkMax = Math.max(0, ...(G.at[d.ni] || []).filter(m => m !== n).map(m => mem(m).stirrups.d));
        for (const s of obs.near(I, Math.max(b, h) + 1500)) {
          if (Math.abs(dot(s.g, ax)) > 0.95 || s.owner === c.id) continue;
          const Rf = Math.hypot(b, h) / 2 + 30 + s.r, w0 = sub(sub(s.a, I), mul(ax, dot(sub(s.a, I), ax))), dv = sub(s.b, s.a), wd = sub(dv, mul(ax, dot(dv, ax)));
          const qa = dot(wd, wd), qb = 2 * dot(w0, wd), qc = dot(w0, w0) - Rf * Rf; let t0 = 0, t1 = 1;
          if (qa < 1e-9) { if (qc > 0) continue; } else { const D = qb * qb - 4 * qa * qc; if (D < 0) continue; const r1 = (-qb - Math.sqrt(D)) / (2 * qa), r2 = (-qb + Math.sqrt(D)) / (2 * qa); t0 = Math.max(0, r1); t1 = Math.min(1, r2); if (t0 > t1) continue; }
          for (const t of [t0, t1]) { const sQ = dot(sub(add(s.a, mul(dv, t)), I), ax); if (sQ < Lc / 2) topB = Math.max(topB, sQ + s.r + linkMax); }
        }
        out.members[n].tieStart = (isFinite(topB) ? topB : 0) + 4 * phi + 50;
      }
      const shortTop = [];
      for (const [q, [x, y]] of d.bars.xy.entries()) {
        const in2 = colGeo(d).in2(x, y);
        const inward = norm(add(mul(u, in2[0]), mul(v, in2[1]))), rank = in2[0] < 0 ? 0 : in2[0] > 0 ? 1 : in2[1] < 0 ? 2 : 3;
        const aa = in2[0] ? Math.abs(x) : Math.abs(y), half = in2[0] ? b / 2 : h / 2, lat = in2[0] ? y : x;
        const tMax = rank % 2 === 0 ? aa - rb + half - cover - dst - phi / 2 : 2 * aa - rb - phi - 1;
        let pre = [], shape = "00", s0 = 0, startAt = null;
        if (below && same(dn, x, y)) startAt = Q(x, y, Lc / 2);
        else if (below && fits(dn, x, y)) startAt = Q(x, y, -lap);
        if (startAt) { /* coupler / dowel from the storey below */ }
        else if (onSupport) {
          const embed = Math.max(R.code === "EC2" ? R.lbdHook(phi, false) : 0.6 * R.lbRqd(phi, false), 20 * phi), foot = R.code === "EC2" ? 12 * phi : Math.max(6 * phi, 150);
          const Pf = Q(x, y, -(embed - rb));
          pre = [...revSegs(bentEnd(Pf, mul(ax, -1), mul(inward, -1), 0, rb, foot)), { t: "L", a: Pf, b: Q(x, y, 0) }]; shape = "11";
        } else {   // starter on a beam / arch (or a bar with no partner below): foot just above the supporting bars
          // feet: +x, -x, +y, -y faces one diameter apart, lowest first, so a higher foot never meets a lower bar's bend
          s0 = (isFinite(topB) ? topB : 0) + phi / 2 + 1 + rank * phi;
          const fMax = rank % 2 === 0 ? aa - rb + half - cover - dst - phi / 2 : 2 * aa - 2 * rb - phi - 1;
          const foot = Math.max(Math.min(Math.max(6 * phi, 150), fMax), 0);
          pre = revSegs(bentEnd(Q(x, y, s0 + rb), mul(ax, -1), inward, 0, rb, foot)); shape = "11";
        }
        const startP = startAt || (pre.length ? pre[pre.length - 1].b : Q(x, y, 0)), startS = dot(sub(startP, I), ax);
        let segs = null;
        if (above && same(up, x, y)) { segs = pre.concat([{ t: "L", a: startP, b: Q(x, y, Lc + up.length * 500) }]); nCoup++; }
        else if (above && fits(up, x, y)) { segs = pre.concat([{ t: "L", a: startP, b: Q(x, y, Lc + lap) }]); nDowel++; }
        else {
          // top: tail below the joint's top bars; faces at different heights (+x, -x, +y, -y), tails that would hit the
          // opposite bars bend outward into a beam when one is there, else they are shortened (reported)
          const T = R.colTopTail(phi);
          let mode = T <= tMax ? "in" : null, outBeam = null;
          if (!mode) {
            const outward = mul(inward, -1);
            outBeam = beamsTop.find(m => dot(G.away(m, d.nj), outward) > 0.9 && Math.abs(lat) <= m.b * 500 - cover - m.stirrups.d - phi / 2);
            mode = outBeam ? "out" : "short";
          }
          const tail = mode === "short" ? Math.max(tMax, 4 * phi) : T, bdir = mode === "out" ? mul(inward, -1) : inward;
          for (let tr = 0; tr < 6; tr++) {
            const sT = H0 - phi / 2 - 1 - rank * phi - tr * 4 * phi;
            const be = bentEnd(startP, ax, bdir, Math.max(sT - rb - startS, 0), rb, tail), cand = pre.concat(be);
            if (!segs) segs = cand;
            if (clean(be.filter(sg => sg.t === "A" || sg !== be[0]), phi)) { segs = cand; break; }
          }
          if (mode === "short") shortTop.push(Math.round(tail));
          shape = shape === "11" ? "21" : "11";
        }
        const tag = c.id + ":" + Math.round(x) + "," + Math.round(y);
        for (const pc of splitStock(segs, Math.max(R.stock, pathLen(segs) + 1))) memBar(n, c.id, { role: "col_long", d: phi, shape, path: pc, len: pathLen(pc), line: tag });
      }
      if (nCoup) chk(n, "coupler", R.refCoupler, 0, nCoup, true, "");
      if (nDowel) chk(n, "lap", R.refLap, lap, lap, true);
      if (!above || nCoup + nDowel < d.bars.xy.length) chk(n, "colTop", R.refColTop, R.colTopTail(phi), shortTop.length ? Math.min(...shortTop) : R.colTopTail(phi), !shortTop.length);
      chk(n, "barMandrel", R.refMandrel, R.mandrel(phi), R.mandrel(phi), true);
    }

    // ---------- 6. links, ties, crossties; their positions keep off the bars crossing the member
    // links / ties sit in planes across the member; a plane position is free when no placed bar crossing (or lying
    // in) that plane touches the link outline (a rectangle of half sizes a x c centred at zc) or a crosstie
    const crossSegs = (d, ax, I, L) => {
      const hw = Math.hypot(d.b, d.h) * 500 + 100, out2 = [], seen = new Set();
      for (const P0 of [I, add(I, mul(ax, L / 2)), add(I, mul(ax, L))]) for (const s of obs.near(P0, hw + L / 2 + 300)) {
        if (seen.has(s)) continue; seen.add(s);
        if (Math.abs(dot(s.g, ax)) > 0.97) continue;
        const sa = dot(sub(s.a, I), ax), sb = dot(sub(s.b, I), ax); if (Math.max(sa, sb) < -50 || Math.min(sa, sb) > L + 50) continue;
        out2.push(s);
      }
      return out2;
    };
    const rectSegs = (a, c, zc) => [[[-a, zc - c, 0], [a, zc - c, 0]], [[a, zc - c, 0], [a, zc + c, 0]], [[a, zc + c, 0], [-a, zc + c, 0]], [[-a, zc + c, 0], [-a, zc - c, 0]]];
    const planeHit = (segs, I, ax, U, V, outline, rw, o) => {
      for (const s of segs) {
        const ga = Math.abs(dot(s.g, ax)), sa = dot(sub(s.a, I), ax), sb = dot(sub(s.b, I), ax), P2 = X => { const r = sub(X, I); return [dot(r, U), dot(r, V), 0]; };
        if (ga < 0.05) {
          if (Math.abs(o - (sa + sb) / 2) >= s.r + rw + 1) continue;
          const A = P2(s.a), B = P2(s.b);
          for (const [p, q] of outline) if (segSegDist(p, q, A, B) < s.r + rw + 0.5) return true;
          continue;
        }
        if ((o - sa) * (o - sb) > 0) continue;
        const t = (o - sa) / ((sb - sa) || 1e-9), X = P2(add(s.a, mul(sub(s.b, s.a), t))), lim = (s.r + rw) / Math.max(ga, 0.2) + 0.5;
        for (const [p, q] of outline) if (segSegDist(p, q, X, X) < lim) return true;
      }
      return false;
    };
    const placeSets = (offs, group, hit, lo, hi) => offs.map(o => {
      const bad = x => group.some(g => hit(x + g));
      if (!bad(o)) return o;
      for (let k = 1; k <= 120; k++) for (const x of [o + k, o - k]) if (x >= lo && x <= hi && !bad(x)) return x;
      return o;
    }).filter((o, i, a) => i === 0 || o - a[i - 1] > 1e-6);
    for (const [n, d] of Object.entries(P.members)) {
      const st = d.stirrups, dst = st.d, b = d.b * 1000, h = d.h * 1000, kk = kink[n] || {};
      const kinkPad = end => kk[end] ? Math.max(b, h) / 2 * Math.tan(kk[end] / 2) + dst : 0;
      if (d.kind === "column") {
        const g = colGeo(d), phi = g.phi, [ax, u, v] = frame(d), I = mul(d.i, 1000), Lc = d.length * 1000, Q = (x, y, s) => add(add(add(I, mul(u, x)), mul(v, y)), mul(ax, s));
        const Dt = g.Dt, Rt = g.Rt, ext = g.ext;
        const a2 = g.a2, c2 = g.c2, s0 = Math.max(50 + kinkPad("i"), out.members[n].tieStart || 0), s1 = Lc - 50 - kinkPad("j");
        let offs = []; let zz = s0; while (zz <= s1 + 1e-6) { offs.push(zz); zz += (st.end_len > 0 && (zz < st.end_len || zz > Lc - st.end_len)) ? st.s_end : st.s_mid; }
        // restraint: face bars further than the limit from a restrained bar get a crosstie
        const xsF = g.xsF, ysF = g.ysF, needX = g.needX, needY = g.needY;
        let worst = 0; const rX = [xsF[0], xsF[xsF.length - 1], ...needX], rY = [ysF[0], ysF[ysF.length - 1], ...needY];
        for (const x of xsF) worst = Math.max(worst, Math.min(...rX.map(r => Math.abs(r - x))));
        for (const y of ysF) worst = Math.max(worst, Math.min(...rY.map(r => Math.abs(r - y))));
        const group = [0, ...(needX.length ? [dst] : []), ...(needY.length ? [2 * dst] : [])];
        const outlineC = rectSegs(a2, c2, 0).concat(g.curtains.map(cu => [[...cu.a, 0], [...cu.b, 0]])), segsC = crossSegs(d, ax, I, Lc);
        offs = placeSets(offs, group, o => planeHit(segsC, I, ax, u, v, outlineC, dst / 2, o), 20, Lc - 20);
        const tie0 = map2D(link2D(a2, c2, Rt, ext), pq => Q(pq[0], pq[1], 0));
        out.members[n].bars.push({ role: "tie", d: dst, shape: "51", path: tie0, len: pathLen(tie0), copies: { dir: ax, offsets: offs } });
        for (const cx of g.cross) { const ct = map2D(cx.segs, pq => Q(pq[0], pq[1], 0)); out.members[n].bars.push({ role: "crosstie", d: dst, shape: "99", path: ct, len: pathLen(ct), copies: { dir: ax, offsets: offs.map(o => o + (cx.dir === "x" ? dst : 2 * dst)) } }); }
        chk(n, "cover", R.refCover, Math.max(R.cmin, dst), cover, cover >= Math.max(R.cmin, dst) - 1e-6);
        let clear = Infinity; const xy = g.xy;
        for (let p = 0; p < xy.length; p++) for (let q = p + 1; q < xy.length; q++) clear = Math.min(clear, Math.hypot(xy[p][0] - xy[q][0], xy[p][1] - xy[q][1]) - phi);
        chk(n, "clearCol", R.refClear, R.clearMin(phi, false), clear, clear >= R.clearMin(phi, false) - 1e-6);
        chk(n, "restrain", R.refRestrain, R.restrain, worst, worst <= R.restrain + 1e-6, "mm", { n: needX.length + needY.length });
        chk(n, "stirMandrel", R.refMandrel, Dt, Dt, true);
        chk(n, "hook", R.refHook, ext, ext, true, "mm", { ang: 135 });
        chk(n, "cornerBend", R.refMandrel, 0, insetFor(phi, Dt), true);
      } else {
        const [e, k] = frame(d), nn = cross(k, e), I = mul(d.i, 1000), L = d.length * 1000, chainIds = out.memberChains[n];
        // clear zone at each end: column (or crossing members) at the node, or the mitre of a bend in the line
        const endPad = (key, end) => {
          const col = G.colAt(key); let w = col ? extentAlong(col, e) / 2 : 0;
          if (!col) for (const m2 of (G.at[key] || [])) { if (m2 === n || chainIds.some(id => (out.chains.find(cc => cc.id === id) || { members: [] }).members.includes(m2) && mem(m2).kind !== "column")) continue; w = Math.max(w, extentAlong(mem(m2), e) / 2); }
          return Math.max(w, kinkPad(end));
        };
        const ci = endPad(d.ni, "i"), cj = endPad(d.nj, "j");
        const Pt = (uu, p, q) => add(add(add(I, mul(e, uu)), mul(nn, p)), mul(k, q - h + hTop(d)));
        const LK = out.members[n].link || { Dl: Math.max(R.mandrel(dst), d.bars.top_cont.d, d.bars.bottom.d), drop: 0, rise: 0 };
        const Dst = LK.Dl, Rs = Dst / 2 + dst / 2, ext = R.hookExt(dst), qMid = h / 2 + (LK.rise - LK.drop) / 2;
        const a2 = b / 2 - cover - dst / 2, c2 = h / 2 - cover - dst / 2 - (LK.drop + LK.rise) / 2, Lc = L - ci - cj;
        let offs = []; let x = 50; while (x <= Lc - 50 + 1e-6) { offs.push(ci + x); x += (st.end_len > 0 && (x < st.end_len || x > Lc - st.end_len)) ? st.s_end : st.s_mid; }
        const outlineB = rectSegs(a2, c2, qMid - h + hTop(d)), segsB = crossSegs(d, e, I, L);
        offs = placeSets(offs, [0, dst], o => planeHit(segsB, I, e, nn, k, outlineB, dst / 2, o), ci + 20, L - cj - 20);
        const path0 = map2D(link2D(a2, c2, Rs, ext), pq => Pt(0, pq[0], pq[1] + qMid));
        out.members[n].bars.push({ role: "stirrup", d: dst, shape: "51", path: path0, len: pathLen(path0), copies: { dir: e, offsets: offs } });
        if ((st.legs || 2) >= 4) {   // inner link: its legs wrap the bars nearest a/3 and keep clear of every other bar
          // the inner link outline (legs, bends, hooks) must keep clear of every longitudinal bar of the member
          const rec = out.members[n].lineP || [], zOf = q => q + qMid - h + hTop(d);
          const okA = A => {
            const pts = polyline(link2D(A, c2, Rs, ext).map(sg => sg.t === "L" ? { t: "L", a: [sg.a[0], zOf(sg.a[1]), 0], b: [sg.b[0], zOf(sg.b[1]), 0] } : { t: "A", a: [sg.a[0], zOf(sg.a[1]), 0], m: [sg.m[0], zOf(sg.m[1]), 0], b: [sg.b[0], zOf(sg.b[1]), 0], r: sg.r, ang: sg.ang }), 12);
            return rec.every(r0 => { const B = [r0.p, r0.z, 0]; for (let k2 = 0; k2 < pts.length - 1; k2++) if (segSegDist(pts[k2], pts[k2 + 1], B, B) < r0.phi / 2 + dst / 2 - 0.2) return false; return true; });
          };
          let aIn = null;
          for (let dA = 0; dA <= a2 && aIn === null; dA += 1) for (const A of [a2 / 3 + dA, a2 / 3 - dA]) if (A >= Rs + 1 && A <= a2 - 2 * Rs && okA(A)) { aIn = A; break; }
          if (aIn !== null) {
            const inner = map2D(link2D(aIn, c2, Rs, ext), pq => Pt(0, pq[0], pq[1] + qMid));
            out.members[n].bars.push({ role: "stirrup", d: dst, shape: "51", path: inner, len: pathLen(inner), copies: { dir: e, offsets: offs.map(o => o + dst) } });
          } else {   // no room for inner legs between the bars: the same shear steel as two-leg links at half the spacing
            let o2 = [], x2 = 50; const se = Math.max(st.s_end / 2, 50), sm = Math.max(st.s_mid / 2, 50);
            while (x2 <= Lc - 50 + 1e-6) { o2.push(ci + x2); x2 += (st.end_len > 0 && (x2 < st.end_len || x2 > Lc - st.end_len)) ? se : sm; }
            o2 = placeSets(o2, [0], o => planeHit(segsB, I, e, nn, k, outlineB, dst / 2, o), ci + 20, L - cj - 20);
            out.members[n].bars[out.members[n].bars.length - 1].copies.offsets = o2;
            chk(n, "legsSpacing", R.refClear, st.s_mid, sm, true, "mm");
          }
        }
        chk(n, "cover", R.refCover, Math.max(R.cmin, dst), cover, cover >= Math.max(R.cmin, dst) - 1e-6);
        chk(n, "stirMandrel", R.refMandrel, Dst, Dst, true);
        chk(n, "hook", R.refHook, ext, ext, true, "mm", { ang: 135 });
        chk(n, "cornerBend", R.refMandrel, 0, insetFor(Math.max(d.bars.top_cont.d, d.bars.bottom.d), Dst), true);
        // clear spacing between the actual bars of this member's layers
        const rec = (out.members[n].lineP || []).slice().sort((p, q) => p.z - q.z || p.p - q.p);
        let cb = Infinity, ct = Infinity;
        for (let i = 0; i < rec.length; i++) for (let j = i + 1; j < rec.length; j++) if (Math.abs(rec[i].z - rec[j].z) < 1 && (rec[i].at === "all" || rec[j].at === "all" || rec[i].at === rec[j].at)) {
          const cl = Math.abs(rec[i].p - rec[j].p) - (rec[i].phi + rec[j].phi) / 2; if (rec[i].z > hTop(d) - h / 2) ct = Math.min(ct, cl); else cb = Math.min(cb, cl);
        }
        if (isFinite(cb)) chk(n, "clearBot", R.refClear, R.clearMin(d.bars.bottom.d, false), cb, cb >= R.clearMin(d.bars.bottom.d, false) - 0.6);
        if (isFinite(ct)) chk(n, "clearTop", R.refClear, R.clearMin(d.bars.top_cont.d, true), ct, ct >= R.clearMin(d.bars.top_cont.d, true) - 0.6);
      }
    }
    // anchorage at beam line ends
    for (const c of beamChains) for (const role of ["top_cont", "bottom"]) {
      const ends = anchInfo[c.id + role]; if (!ends) continue;
      ends.forEach((E, end) => {
        const n = c.items[end ? c.items.length - 1 : 0].name, tag = end ? (c.items[c.items.length - 1].rev ? "i" : "j") : (c.items[0].rev ? "j" : "i");
        if (!E) { if (!c.closed) chk(n, "anchInt", R.refAnch, 0, 0, true, "", { end: tag }); return; }
        const key = role === "bottom" ? "botAnch" : null;
        if (E.straight) chk(n, key || "anchStraight", R.refAnch, E.need, E.lh, E.lh >= E.need - 1e-6, "mm", { end: tag });
        else if (R.code === "EC2") { const prov = (E.lh - E.r) + Math.PI * E.r / 2 + E.tail; chk(n, key || "anchHookEC", R.refAnch, E.need, prov, prov >= E.need - 1e-6, "mm", { end: tag, D: Math.round(E.D), tail: Math.round(E.tail) }); }
        else chk(n, key || "anchHookGB", R.refAnch, E.need, E.lh, E.lh >= E.need - 1e-6, "mm", { end: tag, tail: Math.round(E.tail), D: Math.round(E.D) });
      });
    }

    // ---------- 7. global clash check, then the bar schedule
    out.clash = clashCheck(out);
    const clashBy = {};
    for (const cl of out.clash.list) for (const m of [cl.ma, cl.mb]) if (m) clashBy[m] = Math.max(clashBy[m] || 0, cl.overlap);
    for (const n in out.members) chk(n, "clash", R.refClash, 0, clashBy[n] || 0, !clashBy[n], "mm");

    const sched = [], byMark = {};
    for (const [n, d] of Object.entries(P.members)) (byMark[d.mark] = byMark[d.mark] || []).push(n);
    const group = bars => {
      const g = new Map();
      for (const bar of bars) { const L = Math.round(bar.len / 5) * 5, key = `${bar.role}|${bar.d}|${bar.shape}|${L}`; if (!g.has(key)) g.set(key, { role: bar.role, d: bar.d, shape: bar.shape, len: L, total: 0 }); g.get(key).total += bar.copies ? bar.copies.offsets.length : 1; }
      return [...g.values()].sort((a, b) => (a.role > b.role ? 1 : a.role < b.role ? -1 : b.d - a.d || b.len - a.len));
    };
    for (const mark of Object.keys(byMark).sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
      const names = byMark[mark];
      group(names.flatMap(n => out.members[n].bars)).forEach((g, k) => { const id = `${mark}-${String(k + 1).padStart(2, "0")}`, per = g.total / names.length; sched.push({ bar: id, mark, members: names.length, ...g, n: Number.isInteger(per) ? per : +per.toFixed(1), kg: g.total * g.len / 1000 * 0.00617 * g.d * g.d }); });
    }
    for (const c of out.chains) {
      const bars = out.chainBars[c.id] || []; if (!bars.length) continue;
      const marks = c.members.map(m => P.members[m].mark).filter((v, i, a) => a.indexOf(v) === i);
      group(bars).forEach((g, k) => sched.push({ bar: `${c.id}-${String(k + 1).padStart(2, "0")}`, mark: c.id, line: marks.join("/"), members: 1, ...g, n: g.total, kg: g.total * g.len / 1000 * 0.00617 * g.d * g.d }));
    }
    out.schedule = sched;
    let nChecks = 0, nFail = 0, nBars = 0;
    for (const m of Object.values(out.members)) { nChecks += m.checks.length; nFail += m.checks.filter(c => !c.ok).length; nBars += m.bars.reduce((s, b) => s + (b.copies ? b.copies.offsets.length : 1), 0); }
    for (const bars of Object.values(out.chainBars)) nBars += bars.length;
    out.summary = { nChecks, nFail, nBars, kg: sched.reduce((s, r) => s + r.kg, 0), clashes: out.clash.list.length, clashBars: out.clash.checked, lines: out.chains.length, couplers: Object.values(out.chainBars).reduce((s, bs) => s + bs.length, 0) - new Set(Object.values(out.chainBars).flat().map(b => b.line)).size };
    return out;
  }

  // ------------------------------------------------------------------ clash check: every bar against every other bar
  function allBars(det) {
    const L = [];
    for (const [n, m] of Object.entries(det.members)) for (const b of m.bars) L.push([n, b]);
    for (const bars of Object.values(det.chainBars || {})) for (const b of bars) L.push([b.member, b]);
    return L;
  }
  function clashCheck(det, budget = 250000) {
    const items = [];
    const all = allBars(det);
    let pts0 = 0; for (const [, b] of all) pts0 += polyline(b.path, 6).length * (b.copies ? b.copies.offsets.length : 1);
    const stride = Math.max(1, Math.ceil(pts0 / budget));
    let id = 0;
    for (const [n, bar] of all) {
      const base = polyline(bar.path, 6), line = bar.line || ("#" + id);
      if (bar.copies) bar.copies.offsets.forEach((o, k) => { if (k % stride === 0 || k === bar.copies.offsets.length - 1) items.push({ pts: base.map(q => add(q, mul(bar.copies.dir, o))), r: bar.d / 2, id: id++, line: line + "@" + k, member: n, role: bar.role }); });
      else items.push({ pts: base, r: bar.d / 2, id: id++, line, member: n, role: bar.role });
    }
    const cell = 200, grid = new Map(), segs = [];
    for (const it of items) for (let k = 0; k < it.pts.length - 1; k++) {
      const a = it.pts[k], b = it.pts[k + 1], sIdx = segs.length; segs.push({ a, b, it });
      const lo = [0, 1, 2].map(q => Math.floor((Math.min(a[q], b[q]) - it.r) / cell)), hi = [0, 1, 2].map(q => Math.floor((Math.max(a[q], b[q]) + it.r) / cell));
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const key = x + "," + y + "," + z; let L = grid.get(key); if (!L) grid.set(key, L = []); L.push(sIdx); }
    }
    const list = [], seen = new Set();
    for (const L of grid.values()) for (let p = 0; p < L.length; p++) for (let q = p + 1; q < L.length; q++) {
      const s1 = segs[L[p]], s2 = segs[L[q]]; if (s1.it === s2.it || s1.it.line === s2.it.line) continue;
      const key = s1.it.id < s2.it.id ? s1.it.id + "|" + s2.it.id : s2.it.id + "|" + s1.it.id; if (seen.has(key)) continue;
      const dd = segSegDist(s1.a, s1.b, s2.a, s2.b), lim = s1.it.r + s2.it.r - 1.0;
      if (dd < lim) {
        seen.add(key);
        const at = mul(add(s1.a, s1.b), 0.5).map(v => Math.round(v));
        list.push({ a: s1.it.role, b: s2.it.role, ma: s1.it.member, mb: s2.it.member, overlap: Math.round((lim + 1 - dd) * 10) / 10, at, segs: [s1.a, s1.b, s2.a, s2.b].map(p => p.map(v => Math.round(v))) });
      }
    }
    list.sort((a, b) => b.overlap - a.overlap);
    return { list, checked: items.length, stride };
  }

  // bars to show / draw for one member: its own bars plus every line bar running through it
  function barsOf(det, name) {
    const own = (det.members[name] || { bars: [] }).bars, lines = (det.memberChains[name] || []).flatMap(id => det.chainBars[id] || []);
    return own.concat(lines);
  }
  // section cut: every longitudinal bar crossing the plane at distance u0 along the member, in section coordinates
  // (columns: x along local y, y along local z; beams: x along n = y × x, y up from the section centre)
  function sectionCut(bars, d, u0, free) {
    const [ex, ey, ez] = frame(d), I = mul(d.i, 1000), X0 = add(I, mul(ex, u0)), col = d.kind === "column", hOff = col ? 0 : (free ? 0 : -d.h * 500), nn = cross(ey, ex);
    const outp = [];
    for (const bar of bars) {
      if (bar.copies || bar.role === "stirrup" || bar.role === "tie" || bar.role === "crosstie") continue;
      const pts = polyline(bar.path, 6);
      for (let k = 0; k < pts.length - 1; k++) {
        const sa = dot(sub(pts[k], X0), ex), sb = dot(sub(pts[k + 1], X0), ex);
        if ((sa < 0) === (sb < 0) || Math.abs(sb - sa) < 1e-9) continue;
        const X = add(pts[k], mul(sub(pts[k + 1], pts[k]), sa / (sa - sb))), r = sub(X, X0);
        const xy = col ? [dot(r, ey), dot(r, ez)] : [dot(r, nn), dot(r, ey) - hOff];
        if (Math.abs(xy[0]) <= d.b * 500 + 1 && Math.abs(xy[1]) <= (col ? d.h : d.h) * 500 + 1) outp.push([+xy[0].toFixed(1), +xy[1].toFixed(1), bar.d]);
      }
    }
    return outp.filter((p, i, a) => a.findIndex(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.5) === i);
  }
  return { detailAll, polyline, pathLen, rules, link2D, crosstie2D, barsOf, frame, clashCheck, sectionCut, allBars, filletPath, splitStock };
})();
if (typeof module !== "undefined") module.exports = DET;
