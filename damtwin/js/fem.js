/* DamTwin — 2D plane-strain finite element model of a dam section
 * - Structured mesh of the dam cross-section + rock foundation (CST triangles)
 * - Load cases: self-weight, hydrostatic pressure (any level), seasonal thermal fields
 * - Arch dams: crown cantilever + elastic "arch springs" (simplified trial-load method)
 * - Banded Cholesky solver, factorise once / solve many right-hand sides
 */
(function (DT) {
  'use strict';
  const GAMMA_W = 9810;   // N/m3
  const G = 9.81;
  const DELTA_T = 3.2;    // thermal penetration depth (m), sqrt(2*kappa/omega) for kappa≈1e-6 m2/s

  // Nominal materials (E in GPa)
  const MAT = {
    concrete: { E: 30, nu: 0.20, rho: 2400, label: '常态混凝土' },
    rcc:      { E: 20, nu: 0.20, rho: 2350, label: '碾压混凝土 RCC' },
    rock:     { E: 18, nu: 0.25, rho: 0,    label: '基岩' },
    shell:    { E: 0.08, nu: 0.30, rho: 2150, label: '堆石/坝壳' },
    core:     { E: 0.03, nu: 0.35, rho: 2050, label: '黏土心墙' },
    cfrd:     { E: 0.12, nu: 0.28, rho: 2150, label: '碾压堆石' }
  };

  /* ---------- Cross-section geometry by dam type ---------- */
  function profile(dam) {
    const H = dam.height;
    const L = dam.crest || 3 * H;
    const t = dam.type;
    const P = { H, type: t, tf: 1, arch: null, body: 'concrete', thermal: true };
    if (t === 'gravity' || t === 'rcc') {
      const B = 0.78 * H, bc = Math.max(6, 0.07 * H), Hk = 0.92 * H, m = (B - bc) / Hk;
      P.xu = y => (y < 0.3 * H ? -0.05 * (0.3 * H - y) : 0);
      P.xd = y => Math.max(bc, bc + m * (Hk - y));
      P.body = t === 'rcc' ? 'rcc' : 'concrete';
      P.nd = 10; P.ny = 20;
      P.label = t === 'rcc' ? '碾压混凝土重力坝典型断面' : '混凝土重力坝典型断面';
    } else if (t === 'arch' || t === 'archgravity') {
      const ag = t === 'archgravity';
      const tb = ag ? 0.6 * H : Math.max(6, 0.2 * H);
      const tc = ag ? Math.max(10, 0.06 * H) : Math.max(4, 0.035 * H);
      const ex = ag ? 1.5 : 1.2;
      P.xu = y => -(ag ? 0.02 : 0.06) * H * Math.sin(Math.PI * y / H);
      P.xd = y => P.xu(y) + tc + (tb - tc) * Math.pow(Math.max(0, 1 - y / H), ex);
      const Rc = 0.61 * L;
      P.arch = { R: y => Math.max(0.2 * H, Rc * (0.3 + 0.7 * y / H)) };
      P.nd = ag ? 10 : 6; P.ny = ag ? 20 : 26;
      P.label = ag ? '拱冠梁断面（拱-重力坝）+ 拱圈弹簧' : '拱冠梁断面 + 拱圈弹簧（简化试载法）';
    } else if (t === 'buttress') {
      const bc = Math.max(5, 0.04 * H);
      P.xu = y => -0.45 * (H - y);
      P.xd = y => bc + 0.35 * (H - y);
      P.tf = 0.4;
      P.nd = 10; P.ny = 20;
      P.label = '支墩断面（等效厚度系数 0.4）';
    } else { // embankment / cfrd
      const cfrd = t === 'cfrd';
      const m1 = cfrd ? 1.4 : 2.2, m2 = cfrd ? 1.5 : 2.0, c = Math.max(10, 0.04 * H);
      P.xu = y => -(c / 2 + m1 * (H - y));
      P.xd = y => c / 2 + m2 * (H - y);
      P.body = cfrd ? 'cfrd' : 'shell';
      const cw0 = Math.max(6, 0.05 * H);
      if (!cfrd) P.zone = (x, y) => (Math.abs(x) < (cw0 + 0.45 * (H - y)) / 2 ? 'core' : 'shell');
      P.thermal = false;
      P.nd = 14; P.ny = 16;
      P.label = cfrd ? '面板堆石坝断面' : '心墙堆石坝断面（心墙 + 坝壳分区）';
    }
    if (!P.zone) P.zone = () => P.body;
    return P;
  }

  /* ---------- Structured mesh ---------- */
  function buildMesh(P) {
    const H = P.H, nd = P.nd, ny = P.ny, ns = 9, nf = 8;
    const x0 = P.xu(0), x1 = P.xd(0), B = x1 - x0;
    const Wf = Math.max(1.0 * H, 0.6 * B), Df = Math.max(1.0 * H, 0.5 * B);
    const rowX = [];
    for (let i = 0; i <= ns; i++) rowX.push(x0 - Wf * Math.pow((ns - i) / ns, 1.7));
    for (let i = 1; i <= nd; i++) rowX.push(x0 + B * i / nd);
    for (let i = 1; i <= ns; i++) rowX.push(x1 + Wf * Math.pow(i / ns, 1.7));
    const nr = rowX.length;
    const X = [], Y = [];
    for (let j = 0; j <= nf; j++) {
      const y = -Df * Math.pow((nf - j) / nf, 1.6);
      for (let i = 0; i < nr; i++) { X.push(rowX[i]); Y.push(y); }
    }
    const damBase = (nf + 1) * nr;
    for (let k = 1; k <= ny; k++) {
      const y = H * k / ny, xa = P.xu(y), xb = P.xd(y);
      for (let i = 0; i <= nd; i++) { X.push(xa + (xb - xa) * i / nd); Y.push(y); }
    }
    const fnode = (j, i) => j * nr + i;
    const dnode = (k, i) => (k === 0 ? fnode(nf, ns + i) : damBase + (k - 1) * (nd + 1) + i);
    const T = []; // [a,b,c, region(0 found,1 dam), zone]
    const pushQuad = (a, b, c, d, alt, reg, zone) => {
      if (alt) { T.push([a, b, d, reg, zone]); T.push([b, c, d, reg, zone]); }
      else { T.push([a, b, c, reg, zone]); T.push([a, c, d, reg, zone]); }
    };
    for (let j = 0; j < nf; j++) for (let i = 0; i < nr - 1; i++)
      pushQuad(fnode(j, i), fnode(j, i + 1), fnode(j + 1, i + 1), fnode(j + 1, i), (i + j) % 2 === 1, 0, 'rock');
    for (let k = 0; k < ny; k++) for (let i = 0; i < nd; i++) {
      const a = dnode(k, i), b = dnode(k, i + 1), c = dnode(k + 1, i + 1), d = dnode(k + 1, i);
      const xc = (X[a] + X[b] + X[c] + X[d]) / 4, yc = (Y[a] + Y[b] + Y[c] + Y[d]) / 4;
      pushQuad(a, b, c, d, (i + k) % 2 === 1, 1, P.zone(xc, yc));
    }
    // geometry per element
    const ne = T.length;
    const area = new Float64Array(ne), Bm = new Float64Array(ne * 6), cx = new Float64Array(ne), cy = new Float64Array(ne);
    for (let e = 0; e < ne; e++) {
      const [a, b, c] = T[e];
      const x1_ = X[a], y1 = Y[a], x2 = X[b], y2 = Y[b], x3 = X[c], y3 = Y[c];
      const A = 0.5 * ((x2 - x1_) * (y3 - y1) - (x3 - x1_) * (y2 - y1));
      area[e] = A;
      Bm.set([y2 - y3, y3 - y1, y1 - y2, x3 - x2, x1_ - x3, x2 - x1_], e * 6);
      cx[e] = (x1_ + x2 + x3) / 3; cy[e] = (y1 + y2 + y3) / 3;
    }
    // semi-bandwidth (in dofs)
    let bw = 0;
    for (const t of T) { const mx = Math.max(t[0], t[1], t[2]), mn = Math.min(t[0], t[1], t[2]); bw = Math.max(bw, 2 * (mx - mn) + 1); }
    // boundary: upstream face nodes (dam col 0, k=0..ny) and reservoir floor (foundation top, i=0..ns)
    const face = []; for (let k = 0; k <= ny; k++) face.push(dnode(k, 0));
    const floor = []; for (let i = 0; i <= ns; i++) floor.push(fnode(nf, i));
    const dface = []; for (let k = 0; k <= ny; k++) dface.push(dnode(k, nd));
    const crestRow = []; for (let i = 0; i <= nd; i++) crestRow.push(dnode(ny, i));
    const bottom = [], sides = [];
    for (let i = 0; i < nr; i++) bottom.push(fnode(0, i));
    for (let j = 1; j <= nf; j++) { sides.push(fnode(j, 0)); sides.push(fnode(j, nr - 1)); }
    // sensors
    const im = Math.round(nd / 2);
    let anchor = 0, best = 1e30;
    const xm = (x0 + x1) / 2;
    for (let n = 0; n < damBase; n++) { const d = (X[n] - xm) ** 2 + (Y[n] + 0.6 * Df) ** 2; if (d < best) { best = d; anchor = n; } }
    const sensors = {
      crest: dnode(ny, im),
      mid: dnode(Math.round(ny / 2), im),
      anchor,
      heel: dnode(0, 0),
      toe: dnode(0, nd)
    };
    // thermal unit fields per element
    const dC = new Float64Array(ne), dS = new Float64Array(ne), dskin = new Float64Array(ne);
    for (let e = 0; e < ne; e++) {
      if (T[e][3] !== 1) continue;
      const y = cy[e], x = cx[e];
      const d = Math.max(0, Math.min(x - P.xu(y), P.xd(y) - x, H - y));
      dskin[e] = d;
      if (!P.thermal) continue;
      const r = d / DELTA_T;
      dC[e] = Math.exp(-r) * Math.cos(r); dS[e] = Math.exp(-r) * Math.sin(r);
    }
    return { X, Y, T, ne, nn: X.length, ndof: 2 * X.length, bw, area, Bm, cx, cy, face, floor, dface, crestRow, bottom, sides, sensors, dC, dS, dskin,
      nd, ny, nf, ns, nr, Wf, Df, B, x0, x1, damBase, dnode };
  }

  /* ---------- Banded symmetric matrix ---------- */
  function Band(n, bw) { this.n = n; this.bw = bw; this.w = bw + 1; this.a = new Float64Array(n * (bw + 1)); }
  Band.prototype.add = function (i, j, v) { if (j < i) { const t = i; i = j; j = t; } this.a[i * this.w + (j - i)] += v; };
  Band.prototype.factor = function () { // A = U^T U, in place
    const n = this.n, bw = this.bw, w = this.w, a = this.a;
    for (let i = 0; i < n; i++) {
      let s = a[i * w];
      for (let k = Math.max(0, i - bw); k < i; k++) { const u = a[k * w + (i - k)]; s -= u * u; }
      if (s <= 0) throw new Error('Matrix not positive definite at ' + i);
      const d = Math.sqrt(s); a[i * w] = d;
      const jm = Math.min(n - 1, i + bw);
      for (let j = i + 1; j <= jm; j++) {
        let t = a[i * w + (j - i)];
        for (let k = Math.max(0, j - bw); k < i; k++) t -= a[k * w + (i - k)] * a[k * w + (j - k)];
        a[i * w + (j - i)] = t / d;
      }
    }
  };
  Band.prototype.solve = function (b) {
    const n = this.n, bw = this.bw, w = this.w, a = this.a, x = Float64Array.from(b);
    for (let i = 0; i < n; i++) { let s = x[i]; for (let k = Math.max(0, i - bw); k < i; k++) s -= a[k * w + (i - k)] * x[k]; x[i] = s / a[i * w]; }
    for (let i = n - 1; i >= 0; i--) { let s = x[i]; const jm = Math.min(n - 1, i + bw); for (let j = i + 1; j <= jm; j++) s -= a[i * w + (j - i)] * x[j]; x[i] = s / a[i * w]; }
    return x;
  };

  /* ---------- Model ---------- */
  function Model(dam) {
    this.dam = dam;
    this.P = profile(dam);
    this.mesh = buildMesh(this.P);
    const bm = MAT[this.P.body];
    this.nominal = { Ed: bm.E, Ef: dam.Ef || MAT.rock.E, alpha: this.P.thermal ? 1.0 : 0 };
  }
  Model.MAT = MAT;
  Model.GAMMA_W = GAMMA_W;

  Model.prototype.matOf = function (e, prm) {
    const z = this.mesh.T[e][4];
    if (z === 'rock') return { E: prm.Ef * 1e9, nu: MAT.rock.nu, rho: 0, t: 1 };
    const m = MAT[z];
    const scale = prm.Ed / MAT[this.P.body].E;
    return { E: m.E * scale * 1e9, nu: m.nu, rho: m.rho, t: this.P.tf };
  };
  function Dmat(E, nu) {
    const c = E / ((1 + nu) * (1 - 2 * nu));
    return [c * (1 - nu), c * nu, c * (1 - 2 * nu) / 2];
  }

  Model.prototype.assemble = function (prm) {
    const M = this.mesh, K = new Band(M.ndof, M.bw);
    let maxd = 0;
    for (let e = 0; e < M.ne; e++) {
      const tri = M.T[e], A = M.area[e], o = e * 6, Bm = M.Bm;
      const m = this.matOf(e, prm), D = Dmat(m.E, m.nu);
      const b = [Bm[o], Bm[o + 1], Bm[o + 2]], c = [Bm[o + 3], Bm[o + 4], Bm[o + 5]];
      const f = m.t / (4 * A);
      for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) {
        const kxx = f * (D[0] * b[p] * b[q] + D[2] * c[p] * c[q]);
        const kxy = f * (D[1] * b[p] * c[q] + D[2] * c[p] * b[q]);
        const kyx = f * (D[1] * c[p] * b[q] + D[2] * b[p] * c[q]);
        const kyy = f * (D[0] * c[p] * c[q] + D[2] * b[p] * b[q]);
        const ip = 2 * tri[p], iq = 2 * tri[q];
        if (ip <= iq) { K.add(ip, iq, kxx); K.add(ip + 1, iq + 1, kyy); }
        if (ip < iq) { K.add(ip, iq + 1, kxy); K.add(ip + 1, iq, kyx); }
        if (ip === iq) K.add(ip, iq + 1, kxy);
      }
    }
    // arch springs on dam nodes (horizontal), k = E t / R^2 per unit height
    if (this.P.arch) {
      const Ec = prm.Ed * 1e9, ny = M.ny, nd = M.nd;
      for (let k = 1; k <= ny; k++) {
        const y = this.P.H * k / ny, th = this.P.xd(y) - this.P.xu(y);
        const R = this.P.arch.R(y), dy = this.P.H / ny * (k === ny ? 0.5 : 1);
        const kk = Ec * th / (R * R) * dy / (nd + 1);
        for (let i = 0; i <= nd; i++) { const n = M.dnode(k, i); K.add(2 * n, 2 * n, kk); }
      }
    }
    for (let i = 0; i < M.ndof; i++) maxd = Math.max(maxd, K.a[i * K.w]);
    const pen = maxd * 1e8;
    for (const n of M.bottom) { K.add(2 * n, 2 * n, pen); K.add(2 * n + 1, 2 * n + 1, pen); }
    for (const n of M.sides) K.add(2 * n, 2 * n, pen);
    K.factor();
    return K;
  };

  Model.prototype.loadWeight = function (prm) {
    const M = this.mesh, f = new Float64Array(M.ndof);
    for (let e = 0; e < M.ne; e++) {
      if (M.T[e][3] !== 1) continue;
      const m = this.matOf(e, prm), w = -m.rho * G * M.area[e] * m.t / 3;
      for (let p = 0; p < 3; p++) f[2 * M.T[e][p] + 1] += w;
    }
    return f;
  };
  Model.prototype.loadHydro = function (Hw) {
    const M = this.mesh, f = new Float64Array(M.ndof);
    if (Hw <= 0) return f;
    const edge = (a, b, nxp) => {
      const xa = M.X[a], ya = M.Y[a], xb = M.X[b], yb = M.Y[b];
      const dx = xb - xa, dy = yb - ya, L = Math.hypot(dx, dy);
      let nx = dy / L, nyv = -dx / L;
      if (nxp && nx < 0) { nx = -nx; nyv = -nyv; }
      if (!nxp) { nx = 0; nyv = -1; }
      const pa = GAMMA_W * (Hw - ya), pb = GAMMA_W * (Hw - yb);
      let Fa, Fb;
      if (pa <= 0 && pb <= 0) return;
      if (pa >= 0 && pb >= 0) { Fa = L * (2 * pa + pb) / 6; Fb = L * (pa + 2 * pb) / 6; }
      else { const s = pa / (pa - pb); Fa = L * pa * (s / 2 - s * s / 6); Fb = L * pa * s * s / 6; }
      f[2 * a] += Fa * nx; f[2 * a + 1] += Fa * nyv; f[2 * b] += Fb * nx; f[2 * b + 1] += Fb * nyv;
    };
    for (let i = 0; i < M.floor.length - 1; i++) edge(M.floor[i], M.floor[i + 1], false);
    for (let k = 0; k < M.face.length - 1; k++) edge(M.face[k], M.face[k + 1], true);
    return f;
  };
  // thermal load for unit surface amplitude, field 'C' or 'S'
  Model.prototype.loadThermal = function (prm, which) {
    const M = this.mesh, f = new Float64Array(M.ndof), fld = which === 'C' ? M.dC : M.dS;
    const alpha = prm.alpha * 1e-5;
    for (let e = 0; e < M.ne; e++) {
      const dT = fld[e]; if (!dT) continue;
      const m = this.matOf(e, prm), D = Dmat(m.E, m.nu);
      const e0 = (1 + m.nu) * alpha * dT;            // plane strain initial strain (εx=εy)
      const sx = (D[0] + D[1]) * e0, sy = sx;          // D·ε0
      const o = e * 6, tri = M.T[e], h = m.t / 2;      // f = t·A·Bᵀσ0, B = (1/2A)[...]
      for (let p = 0; p < 3; p++) {
        f[2 * tri[p]] += h * M.Bm[o + p] * sx;
        f[2 * tri[p] + 1] += h * M.Bm[o + 3 + p] * sy;
      }
    }
    return f;
  };

  /* Full analysis: factorise and solve all unit load cases */
  Model.prototype.analyze = function (prm, nLev) {
    const t0 = performance.now();
    nLev = nLev || 16;
    const K = this.assemble(prm);
    const H = this.P.H;
    const levels = [], uH = [];
    for (let i = 0; i < nLev; i++) { const h = H * i / (nLev - 1); levels.push(h); uH.push(K.solve(this.loadHydro(h))); }
    const res = {
      prm: Object.assign({}, prm), K, levels, uH,
      uW: K.solve(this.loadWeight(prm)),
      uC: this.P.thermal && prm.alpha ? K.solve(this.loadThermal(prm, 'C')) : new Float64Array(this.mesh.ndof),
      uS: this.P.thermal && prm.alpha ? K.solve(this.loadThermal(prm, 'S')) : new Float64Array(this.mesh.ndof)
    };
    res.ms = performance.now() - t0;
    // sensor responses (mm, relative to inverted-pendulum anchor)
    const S = this.mesh.sensors;
    const rel = (u, n, comp) => 1000 * (u[2 * n + comp] - (comp === 0 ? u[2 * S.anchor] : 0));
    res.resp = {};
    for (const key of ['crest', 'mid']) {
      res.resp[key] = {
        H: uH.map(u => rel(u, S[key], 0)), C: rel(res.uC, S[key], 0), S: rel(res.uS, S[key], 0),
        Hv: uH.map(u => rel(u, S[key], 1)), Cv: rel(res.uC, S[key], 1), Sv: rel(res.uS, S[key], 1)
      };
    }
    return res;
  };
  // interpolate hydro response at level h
  Model.interpLevel = function (levels, arr, h) {
    const n = levels.length, dh = levels[1] - levels[0];
    let s = h / dh; if (s <= 0) return arr[0]; if (s >= n - 1) { return arr[n - 1] + (arr[n - 1] - arr[n - 2]) * (s - n + 1); }
    const i = Math.floor(s), f = s - i; return arr[i] * (1 - f) + arr[i + 1] * f;
  };
  // displacement time series at sensor for given water levels & thermal coefficients
  Model.prototype.series = function (res, key, Hs, ac, as, comp) {
    const r = res.resp[key], n = Hs.length, out = new Float64Array(n);
    const arrH = comp === 1 ? r.Hv : r.H, C = comp === 1 ? r.Cv : r.C, S = comp === 1 ? r.Sv : r.S;
    for (let t = 0; t < n; t++) out[t] = Model.interpLevel(res.levels, arrH, Hs[t]) + ac[t] * C + as[t] * S;
    return out;
  };

  /* State for display: combine load cases, compute nodal displacements and element stresses */
  Model.prototype.state = function (res, opt) {
    const M = this.mesh, n = M.ndof, u = new Float64Array(n);
    const Hw = Math.min(opt.Hw, this.P.H);
    const uh = opt.hydro ? res.K.solve(this.loadHydro(Hw)) : null;
    const ac = opt.thermal ? opt.ac : 0, as = opt.thermal ? opt.as : 0;
    for (let i = 0; i < n; i++) u[i] = (opt.weight ? res.uW[i] : 0) + (uh ? uh[i] : 0) + ac * res.uC[i] + as * res.uS[i];
    const prm = res.prm, alpha = prm.alpha * 1e-5;
    const sx = new Float64Array(M.ne), sy = new Float64Array(M.ne), txy = new Float64Array(M.ne), vm = new Float64Array(M.ne), s1 = new Float64Array(M.ne), s3 = new Float64Array(M.ne);
    for (let e = 0; e < M.ne; e++) {
      const tri = M.T[e], o = e * 6, A2 = 2 * M.area[e];
      let ex = 0, ey = 0, gxy = 0;
      for (let p = 0; p < 3; p++) {
        const ux = u[2 * tri[p]], uy = u[2 * tri[p] + 1];
        ex += M.Bm[o + p] * ux; ey += M.Bm[o + 3 + p] * uy; gxy += M.Bm[o + 3 + p] * ux + M.Bm[o + p] * uy;
      }
      ex /= A2; ey /= A2; gxy /= A2;
      const m = this.matOf(e, prm), D = Dmat(m.E, m.nu);
      const dT = ac * M.dC[e] + as * M.dS[e];
      const e0 = (1 + m.nu) * alpha * dT;
      const a = ex - e0, b = ey - e0;
      sx[e] = D[0] * a + D[1] * b; sy[e] = D[1] * a + D[0] * b; txy[e] = D[2] * gxy;
      const sz = m.nu * (sx[e] + sy[e]) - m.E * alpha * dT;   // plane strain: εz = 0
      const c = (sx[e] + sy[e]) / 2, r = Math.hypot((sx[e] - sy[e]) / 2, txy[e]);
      s1[e] = c + r; s3[e] = c - r;
      vm[e] = Math.sqrt(0.5 * ((sx[e] - sy[e]) ** 2 + (sy[e] - sz) ** 2 + (sz - sx[e]) ** 2) + 3 * txy[e] ** 2);
    }
    return { u, sx, sy, txy, vm, s1, s3, Hw };
  };

  DT.FEM = Model;
  const cache = {};
  DT.getModel = dam => cache[dam.id] || (cache[dam.id] = new Model(dam));
})(window.DT = window.DT || {});
