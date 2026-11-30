/* DamTwin — data-driven models (HST, HSTT, GBRT, MLP), FEM-hybrid calibration and anomaly detection */
(function (DT) {
  'use strict';
  const OMEGA = 2 * Math.PI / 365.25;

  /* ---------------- small dense linear algebra ---------------- */
  const LA = {
    solveSPD(A, b) { // Cholesky on small dense SPD matrix (array of arrays)
      const n = b.length, L = A.map(r => r.slice());
      for (let j = 0; j < n; j++) {
        let s = L[j][j]; for (let k = 0; k < j; k++) s -= L[j][k] * L[j][k];
        if (s <= 1e-300) s = 1e-12; L[j][j] = Math.sqrt(s);
        for (let i = j + 1; i < n; i++) { let t = L[i][j]; for (let k = 0; k < j; k++) t -= L[i][k] * L[j][k]; L[i][j] = t / L[j][j]; }
      }
      const y = new Array(n);
      for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
      const x = new Array(n);
      for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
      return x;
    }
  };
  DT.LA = LA;

  /* ---------------- feature construction ---------------- */
  function features(ds) {
    const T = ds.time, S = ds.series, Hd = ds.dam.height;
    const h = Float64Array.from(S.H, v => v / Hd);
    const ma = DT.Sim.trailingMA;
    const F = {
      h, h7: ma(h, 7), h30: ma(h, 30),
      sin1: Float64Array.from(T.doy, d => Math.sin(OMEGA * d)), cos1: Float64Array.from(T.doy, d => Math.cos(OMEGA * d)),
      sin2: Float64Array.from(T.doy, d => Math.sin(2 * OMEGA * d)), cos2: Float64Array.from(T.doy, d => Math.cos(2 * OMEGA * d)),
      th: Float64Array.from(T.theta, v => v), lnth: Float64Array.from(T.theta, v => Math.log(1 + v)),
      T7: ma(S.Tair, 7), T30: ma(S.Tair, 30), T90: ma(S.Tair, 90),
      Tc: S.Tc ? S.Tc : null,
      R: S.RAIN ? DT.Sim.ewma(S.RAIN, 0.3) : null,
      shortWin: (ds.split - (ds.from || 0)) < 3 * 365
    };
    return F;
  }

  const DEF = {
    HST: { label: 'HST', full: 'Hydrostatic–Season–Time', color: 'ml' },
    HSTT: { label: 'HSTT', full: 'HST + 实测温度（Thermal）', color: 'ml' },
    GBRT: { label: 'GBRT', full: '梯度提升回归树（去趋势）', color: 'ml' },
    MLP: { label: 'MLP', full: '多层感知机神经网络（去趋势）', color: 'ml' }
  };

  function columns(F, kind) {
    const cols = [];
    const add = (name, arr, grp) => cols.push({ name, arr, grp });
    const h = F.h, p = k => Float64Array.from(h, v => Math.pow(v, k));
    add('h', h, 'H'); add('h²', p(2), 'H'); add('h³', p(3), 'H'); add('h⁴', p(4), 'H');
    if (kind === 'HST') {
      add('sin s', F.sin1, 'S'); add('cos s', F.cos1, 'S'); add('sin 2s', F.sin2, 'S'); add('cos 2s', F.cos2, 'S');
    } else {
      add('h̄30', F.h30, 'H');
      add('T̄7', F.T7, 'T'); add('T̄30', F.T30, 'T'); add('T̄90', F.T90, 'T');
      if (F.Tc) add('Tc', F.Tc, 'T');
      if (F.R) add('R̃', F.R, 'R');
      add('sin s', F.sin1, 'S'); add('cos s', F.cos1, 'S');
    }
    add('θ', F.th, 'Ti'); if (!F.shortWin) add('ln(1+θ)', F.lnth, 'Ti');
    return cols;
  }

  /* ridge-regularised least squares on standardised columns */
  function fitLinear(cols, y, split, lam, from) {
    from = from || 0;
    const N = y.length, p = cols.length;
    const mu = new Float64Array(p), sd = new Float64Array(p);
    const ok = i => !isNaN(y[i]) && cols.every(c => !isNaN(c.arr[i]));
    let n = 0;
    for (let i = from; i < split; i++) if (ok(i)) { n++; for (let j = 0; j < p; j++) mu[j] += cols[j].arr[i]; }
    for (let j = 0; j < p; j++) mu[j] /= n;
    for (let i = from; i < split; i++) if (ok(i)) for (let j = 0; j < p; j++) sd[j] += (cols[j].arr[i] - mu[j]) ** 2;
    for (let j = 0; j < p; j++) sd[j] = Math.sqrt(sd[j] / n) || 1;
    const A = Array.from({ length: p + 1 }, () => new Array(p + 1).fill(0)), b = new Array(p + 1).fill(0);
    const x = new Float64Array(p + 1);
    for (let i = from; i < split; i++) {
      if (!ok(i)) continue;
      x[0] = 1; for (let j = 0; j < p; j++) x[j + 1] = (cols[j].arr[i] - mu[j]) / sd[j];
      for (let a = 0; a <= p; a++) { b[a] += x[a] * y[i]; for (let c = a; c <= p; c++) A[a][c] += x[a] * x[c]; }
    }
    for (let a = 0; a <= p; a++) for (let c = 0; c < a; c++) A[a][c] = A[c][a];
    for (let a = 1; a <= p; a++) A[a][a] += (lam || 1e-3) * n * 1e-3;
    const beta = LA.solveSPD(A, b);
    const pred = new Float64Array(N), comps = {};
    for (let j = 0; j < p; j++) if (!comps[cols[j].grp]) comps[cols[j].grp] = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let s = beta[0];
      for (let j = 0; j < p; j++) { const v = (cols[j].arr[i] - mu[j]) / sd[j] * beta[j + 1]; const vv = isNaN(v) ? 0 : v; s += vv; comps[cols[j].grp][i] += vv; }
      pred[i] = s;
    }
    // centre components on training mean (intercept absorbs constants)
    const coef = cols.map((c, j) => ({ name: c.name, grp: c.grp, b: beta[j + 1] / sd[j] }));
    return { pred, comps, coef, intercept: beta[0], beta, mu, sd };
  }

  function predictLinear(fit, cols, i0) {
    const n = cols[0].arr.length, out = new Float64Array(n - i0), p = cols.length;
    for (let i = i0; i < n; i++) { let s = fit.beta[0]; for (let j = 0; j < p; j++) { const v = (cols[j].arr[i] - fit.mu[j]) / fit.sd[j] * fit.beta[j + 1]; if (!isNaN(v)) s += v; } out[i - i0] = s; }
    return out;
  }
  function stats(y, pred, from, to) {
    let n = 0, s = 0, s2 = 0, se = 0, ae = 0;
    for (let i = from; i < to; i++) { if (isNaN(y[i]) || isNaN(pred[i])) continue; n++; s += y[i]; s2 += y[i] * y[i]; const e = y[i] - pred[i]; se += e * e; ae += Math.abs(e); }
    const mean = s / n, vt = s2 / n - mean * mean;
    return { n, rmse: Math.sqrt(se / n), mae: ae / n, r2: 1 - (se / n) / (vt || 1) };
  }
  function residualSigma(y, pred, split, from) {
    const r = []; for (let i = from || 0; i < split; i++) if (!isNaN(y[i]) && !isNaN(pred[i])) r.push(y[i] - pred[i]);
    const m = r.reduce((a, b) => a + b, 0) / r.length;
    return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1));
  }

  /* ---------------- GBRT ---------------- */
  function treeFeatures(F) {
    const list = [['h', F.h], ['h̄7', F.h7], ['h̄30', F.h30], ['sin s', F.sin1], ['cos s', F.cos1], ['T̄7', F.T7], ['T̄30', F.T30], ['T̄90', F.T90]];
    if (F.Tc) list.push(['Tc', F.Tc]);
    if (F.R) list.push(['R̃', F.R]);
    return list.map(([name, arr]) => ({ name, arr: Float64Array.from(arr, v => (isNaN(v) ? 0 : v)) }));
  }
  function trainGBRT(feat, target, split, opt, from) {
    opt = Object.assign({ trees: 160, depth: 3, lr: 0.08, minLeaf: 25, bins: 32, sub: 0.8 }, opt);
    const rng = DT.Sim.mulberry32(12345);
    const nf = feat.length, N = target.length;
    const train = []; for (let i = from || 0; i < split; i++) if (!isNaN(target[i])) train.push(i);
    const edges = feat.map(f => {
      const v = train.map(i => f.arr[i]).sort((a, b) => a - b), e = [];
      for (let k = 1; k < opt.bins; k++) { const q = v[Math.floor(k * v.length / opt.bins)]; if (!e.length || q > e[e.length - 1]) e.push(q); }
      return e;
    });
    const bin = feat.map((f, j) => { const e = edges[j], b = new Uint8Array(N); for (let i = 0; i < N; i++) { let lo = 0, hi = e.length; const x = f.arr[i]; while (lo < hi) { const m = (lo + hi) >> 1; if (x > e[m]) lo = m + 1; else hi = m; } b[i] = lo; } return b; });
    let base = 0; train.forEach(i => base += target[i]); base /= train.length;
    const F = new Float64Array(N).fill(base), imp = new Float64Array(nf), trees = [];
    const res = new Float64Array(N);
    function build(idx, depth) {
      let s = 0; for (const i of idx) s += res[i];
      const n = idx.length, leaf = { v: s / n * opt.lr };
      if (depth >= opt.depth || n < 2 * opt.minLeaf) return leaf;
      let best = { g: 1e-12 };
      for (let j = 0; j < nf; j++) {
        const nb = edges[j].length + 1, hs = new Float64Array(nb), hc = new Uint32Array(nb), b = bin[j];
        for (const i of idx) { hs[b[i]] += res[i]; hc[b[i]]++; }
        let sl = 0, cl = 0;
        for (let k = 0; k < nb - 1; k++) {
          sl += hs[k]; cl += hc[k]; const cr = n - cl;
          if (cl < opt.minLeaf || cr < opt.minLeaf) continue;
          const sr = s - sl, g = sl * sl / cl + sr * sr / cr - s * s / n;
          if (g > best.g) best = { g, j, k };
        }
      }
      if (best.j === undefined) return leaf;
      imp[best.j] += best.g;
      const L = [], R = [], b = bin[best.j];
      for (const i of idx) (b[i] <= best.k ? L : R).push(i);
      return { j: best.j, k: best.k, l: build(L, depth + 1), r: build(R, depth + 1) };
    }
    const evalT = (t, i) => { while (t.v === undefined) t = bin[t.j][i] <= t.k ? t.l : t.r; return t.v; };
    for (let m = 0; m < opt.trees; m++) {
      for (const i of train) res[i] = target[i] - F[i];
      const sub = train.filter(() => rng() < opt.sub);
      const t = build(sub, 0); trees.push(t);
      for (let i = 0; i < N; i++) F[i] += evalT(t, i);
    }
    const tot = imp.reduce((a, b) => a + b, 0) || 1;
    return { pred: F, importance: feat.map((f, j) => ({ name: f.name, v: imp[j] / tot })) };
  }

  /* ---------------- MLP (1 hidden layer, tanh, Adam) ---------------- */
  function trainMLP(feat, target, split, opt, from) {
    opt = Object.assign({ hidden: 20, epochs: 45, batch: 32, lr: 0.004, l2: 1e-4 }, opt);
    const rng = DT.Sim.mulberry32(777), nin = feat.length, nh = opt.hidden, N = target.length;
    const mu = feat.map(f => { let s = 0; for (let i = 0; i < split; i++) s += f.arr[i]; return s / split; });
    const sd = feat.map((f, j) => { let s = 0; for (let i = 0; i < split; i++) s += (f.arr[i] - mu[j]) ** 2; return Math.sqrt(s / split) || 1; });
    const X = new Float64Array(N * nin);
    for (let i = 0; i < N; i++) for (let j = 0; j < nin; j++) X[i * nin + j] = (feat[j].arr[i] - mu[j]) / sd[j];
    const train = []; for (let i = from || 0; i < split; i++) if (!isNaN(target[i])) train.push(i);
    let ym = 0; train.forEach(i => ym += target[i]); ym /= train.length;
    let ys = 0; train.forEach(i => ys += (target[i] - ym) ** 2); ys = Math.sqrt(ys / train.length) || 1;
    const W1 = new Float64Array(nh * nin), b1 = new Float64Array(nh), W2 = new Float64Array(nh); let b2 = 0;
    const sc = Math.sqrt(2 / (nin + nh));
    for (let k = 0; k < W1.length; k++) W1[k] = (rng() * 2 - 1) * sc * 1.7;
    for (let k = 0; k < nh; k++) W2[k] = (rng() * 2 - 1) * sc;
    const params = [W1, b1, W2], m1 = params.map(p => new Float64Array(p.length)), v1 = params.map(p => new Float64Array(p.length));
    let mb2 = 0, vb2 = 0, step = 0;
    const gW1 = new Float64Array(W1.length), gb1 = new Float64Array(nh), gW2 = new Float64Array(nh), a = new Float64Array(nh);
    const loss = [];
    for (let ep = 0; ep < opt.epochs; ep++) {
      for (let i = train.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = train[i]; train[i] = train[j]; train[j] = t; }
      let L = 0;
      for (let s0 = 0; s0 < train.length; s0 += opt.batch) {
        gW1.fill(0); gb1.fill(0); gW2.fill(0); let gb2 = 0;
        const s1 = Math.min(train.length, s0 + opt.batch), B = s1 - s0;
        for (let q = s0; q < s1; q++) {
          const i = train[q], o = i * nin;
          let out = b2;
          for (let k = 0; k < nh; k++) { let z = b1[k]; for (let j = 0; j < nin; j++) z += W1[k * nin + j] * X[o + j]; a[k] = Math.tanh(z); out += W2[k] * a[k]; }
          const err = out - (target[i] - ym) / ys; L += err * err;
          const d = 2 * err / B; gb2 += d;
          for (let k = 0; k < nh; k++) { gW2[k] += d * a[k]; const dz = d * W2[k] * (1 - a[k] * a[k]); gb1[k] += dz; for (let j = 0; j < nin; j++) gW1[k * nin + j] += dz * X[o + j]; }
        }
        step++;
        const b1c = 1 - Math.pow(0.9, step), b2c = 1 - Math.pow(0.999, step);
        const grads = [gW1, gb1, gW2];
        for (let p = 0; p < 3; p++) {
          const P = params[p], G = grads[p], M = m1[p], V = v1[p];
          for (let k = 0; k < P.length; k++) {
            const g = G[k] + opt.l2 * P[k];
            M[k] = 0.9 * M[k] + 0.1 * g; V[k] = 0.999 * V[k] + 0.001 * g * g;
            P[k] -= opt.lr * (M[k] / b1c) / (Math.sqrt(V[k] / b2c) + 1e-8);
          }
        }
        mb2 = 0.9 * mb2 + 0.1 * gb2; vb2 = 0.999 * vb2 + 0.001 * gb2 * gb2;
        b2 -= opt.lr * (mb2 / b1c) / (Math.sqrt(vb2 / b2c) + 1e-8);
      }
      loss.push(L / train.length);
    }
    const pred = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let out = b2; const o = i * nin;
      for (let k = 0; k < nh; k++) { let z = b1[k]; for (let j = 0; j < nin; j++) z += W1[k * nin + j] * X[o + j]; out += W2[k] * Math.tanh(z); }
      pred[i] = out * ys + ym;
    }
    return { pred, loss };
  }

  /* ---------------- unified model runner ---------------- */
  function runModel(ds, sensor, kind) {
    const key = sensor + ':' + kind;
    ds._cache = ds._cache || {};
    if (ds._cache[key]) return ds._cache[key];
    const t0 = performance.now();
    const y = ds.series[sensor], split = ds.split, F = ds._feat || (ds._feat = features(ds));
    let out;
    if (kind === 'HST' || kind === 'HSTT') {
      const fit = fitLinear(columns(F, kind), y, split, 0, ds.from);
      out = { pred: fit.pred, comps: fit.comps, coef: fit.coef, intercept: fit.intercept, fit };
    } else {
      // detrend with the HSTT time component, learn the reversible part with ML
      const base = runModel(ds, sensor, 'HSTT');
      const trend = base.comps.Ti;
      const target = Float64Array.from(y, (v, i) => v - trend[i]);
      const feat = treeFeatures(F);
      const r = kind === 'GBRT' ? trainGBRT(feat, target, split, null, ds.from) : trainMLP(feat, target, split, null, ds.from);
      out = { pred: Float64Array.from(r.pred, (v, i) => v + trend[i]), importance: r.importance, loss: r.loss, trend };
    }
    out.kind = kind; out.sensor = sensor;
    out.sigma = residualSigma(y, out.pred, split, ds.from);
    out.train = stats(y, out.pred, ds.from || 0, split);
    out.test = stats(y, out.pred, split, ds.N);
    out.ms = performance.now() - t0;
    ds._cache[key] = out;
    return out;
  }

  /* ---------------- FEM-hybrid model + inverse analysis ---------------- */
  // δ(t) = c0 + δ_FEM(H(t), T(t); Ed, Ef, α) + c1·θ + c2·ln(1+θ)
  function femHybrid(ds, res, key) {
    const fem = DT.getModel(ds.dam), S = ds.series, N = ds.N;
    const hm = ds.climate.harm, T30 = DT.Sim.trailingMA(S.Tair, 30);
    // surface temperature anomaly = fitted annual harmonic + measured 30-day anomaly, solar gain factor 1.15
    const extra = Float64Array.from(T30, (v, i) => (isNaN(v) ? 0 : 1.15 * (v - (hm.m + hm.a * Math.cos(OMEGA * i) + hm.b * Math.sin(OMEGA * i)))));
    const th = DT.Sim.thermalCoefs(S.Tair, hm.a * 1.15, hm.b * 1.15, extra);
    const H30 = DT.Sim.trailingMA(S.H, 30);
    const Heff = Float64Array.from(S.H, (v, i) => 0.85 * v + 0.15 * (isNaN(H30[i]) ? v : H30[i]));
    const d = fem.series(res, key, Heff, th.ac, th.as, 0);
    const sensor = key === 'crest' ? 'PL1' : 'PL2', y = S[sensor];
    // LS for c0, c1, c2 on training window
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
    for (let i = ds.from || 0; i < ds.split; i++) {
      if (isNaN(y[i])) continue;
      const x = [1, ds.time.theta[i], Math.log(1 + ds.time.theta[i])], r = y[i] - d[i];
      for (let p = 0; p < 3; p++) { b[p] += x[p] * r; for (let q = 0; q < 3; q++) A[p][q] += x[p] * x[q]; }
    }
    for (let p = 0; p < 3; p++) A[p][p] += 1e-9;
    const c = LA.solveSPD(A, b);
    const pred = Float64Array.from(d, (v, i) => v + c[0] + c[1] * ds.time.theta[i] + c[2] * Math.log(1 + ds.time.theta[i]));
    let sse = 0, n = 0; for (let i = ds.from || 0; i < ds.split; i++) if (!isNaN(y[i])) { sse += (y[i] - pred[i]) ** 2; n++; }
    return { pred, fem: d, c, rmse: Math.sqrt(sse / n), th, Heff };
  }
  function objective(ds, prm) {
    const fem = DT.getModel(ds.dam);
    const res = fem.analyze(prm, 12);
    const a = femHybrid(ds, res, 'crest'), b = femHybrid(ds, res, 'mid');
    const s1 = ds._sig1 || 1, s2 = ds._sig2 || 1;
    return { J: (a.rmse / s1) ** 2 + (b.rmse / s2) ** 2, res, a, b };
  }
  /* Nelder–Mead in log-parameter space, run in chunks to keep UI responsive */
  function calibrate(ds, onStep, done) {
    const fem = DT.getModel(ds.dam), nom = fem.nominal;
    const sens = runModel(ds, 'PL1', 'HSTT'), sens2 = runModel(ds, 'PL2', 'HSTT');
    ds._sig1 = Math.max(0.05, sens.sigma); ds._sig2 = Math.max(0.05, sens2.sigma);
    const thermal = fem.P.thermal;
    const toPrm = v => ({ Ed: nom.Ed * Math.exp(v[0]), Ef: nom.Ef * Math.exp(v[1]), alpha: thermal ? nom.alpha * Math.exp(v[2]) : 0 });
    const dim = thermal ? 3 : 2;
    const f = v => objective(ds, toPrm(v)).J;
    let simplex = [new Array(dim).fill(0)];
    for (let k = 0; k < dim; k++) { const v = new Array(dim).fill(0); v[k] = 0.35; simplex.push(v); }
    let vals = simplex.map(f);
    const hist = []; let it = 0; const maxIt = 70;
    function stepNM() {
      const ord = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]);
      simplex = ord.map(i => simplex[i]); vals = ord.map(i => vals[i]);
      const cen = new Array(dim).fill(0);
      for (let i = 0; i < dim; i++) for (let k = 0; k < dim; k++) cen[k] += simplex[i][k] / dim;
      const w = simplex[dim], lin = (p, q, t) => p.map((x, k) => x + t * (q[k] - x));
      const xr = lin(cen, w, -1), fr = f(xr);
      if (fr < vals[0]) { const xe = lin(cen, w, -2), fe = f(xe); if (fe < fr) { simplex[dim] = xe; vals[dim] = fe; } else { simplex[dim] = xr; vals[dim] = fr; } }
      else if (fr < vals[dim - 1]) { simplex[dim] = xr; vals[dim] = fr; }
      else {
        const xc = lin(cen, w, fr < vals[dim] ? -0.5 : 0.5), fc = f(xc);
        if (fc < Math.min(fr, vals[dim])) { simplex[dim] = xc; vals[dim] = fc; }
        else { for (let i = 1; i <= dim; i++) { simplex[i] = lin(simplex[0], simplex[i], 0.5); vals[i] = f(simplex[i]); } }
      }
      it++;
      const best = Math.min(...vals), bi = vals.indexOf(best);
      hist.push({ it, J: best, prm: toPrm(simplex[bi]) });
      const spread = Math.max(...vals) - best;
      return spread < 1e-5 * Math.max(1, best) || it >= maxIt;
    }
    (function loop() {
      let stop = false; const t0 = performance.now();
      while (!stop && performance.now() - t0 < 60) stop = stepNM();
      onStep && onStep(hist);
      if (!stop) setTimeout(loop, 0);
      else {
        const bi = vals.indexOf(Math.min(...vals)), prm = toPrm(simplex[bi]);
        const fin = objective(ds, prm);
        ds.calib = { prm, hist, J: fin.J, res: DT.getModel(ds.dam).analyze(prm, 16) };
        done && done(ds.calib);
      }
    })();
  }

  /* ---------------- anomaly detection ---------------- */
  function detect(ds, sensor, pred, sigma, opt) {
    opt = opt || {};
    const y = ds.series[sensor], N = ds.N, split = ds.split, lam = 0.05;
    const r = Float64Array.from(y, (v, i) => v - pred[i]);
    const z = new Float64Array(N); let e = 0;
    for (let i = 0; i < N; i++) { if (!isNaN(r[i])) e = lam * r[i] + (1 - lam) * e; z[i] = e; }
    // empirical EWMA control limit from the training window (residuals are autocorrelated)
    let zs = 0, zn = 0; for (let i = (ds.from || 0) + 200; i < split; i++) { zs += z[i] * z[i]; zn++; }
    const Le = Math.max(4 * sigma * Math.sqrt(lam / (2 - lam)), 4 * Math.sqrt(zs / Math.max(1, zn)));
    const level = new Uint8Array(N), events = [];
    // sensor fault: flat-line and isolated spikes (robust)
    const fault = new Uint8Array(N);
    for (let i = split; i < N; i++) {
      if (i >= 6) { let flat = true; for (let k = 1; k <= 6; k++) if (y[i - k] !== y[i]) { flat = false; break; } if (flat && !isNaN(y[i])) for (let k = 0; k <= 6; k++) fault[i - k] = 1; }
      if (i > 2 && i < N - 2) {
        const nb = [y[i - 2], y[i - 1], y[i + 1], y[i + 2]].sort((a, b) => a - b), med = (nb[1] + nb[2]) / 2;
        if (Math.abs(y[i] - med) > 6 * sigma && Math.abs(nb[2] - nb[1]) < 3 * sigma) fault[i] = 2;
      }
    }
    // EWMA recomputed so that flagged sensor faults do not contaminate the drift statistic
    e = 0; for (let i = 0; i < N; i++) { if (!isNaN(r[i]) && !fault[i]) e = lam * r[i] + (1 - lam) * e; z[i] = e; }
    const drift = new Uint8Array(N);
    for (let i = split; i < N; i++) drift[i] = Math.abs(z[i]) > Le ? 1 : 0;
    for (let i = split; i < N; i++) {
      if (fault[i]) continue;
      const a = Math.abs(r[i]);
      if (a > 3 * sigma) level[i] = 2; else if (a > 2.5 * sigma) level[i] = 1;
      if (drift[i]) { let run = 0; for (let k = i; k >= split && drift[k] && run < 7; k--) run++; if (run >= 7) level[i] = 2; }
    }
    // persistence rule: an alarm requires ≥3 consecutive flagged days, single days are downgraded
    for (let i = split; i < N; i++) if (level[i] === 2 && !(level[i - 1] === 2 || level[i + 1] === 2)) level[i] = 1;
    const group = (arr, test, mk) => {
      let s = -1;
      for (let i = split; i <= N; i++) {
        const on = i < N && test(arr[i], i);
        if (on && s < 0) s = i;
        if (!on && s >= 0) { const ev = mk(s, i - 1); if (ev) events.push(ev); s = -1; }
      }
    };
    group(level, v => v === 2, (s, t) => (t - s >= 2 ? { sensor, kind: Math.abs(z[t]) > Le ? 'drift' : 'residual', level: 2, start: s, end: t, peak: maxAbs(r, s, t) / sigma } : null));
    group(level, v => v >= 1, (s, t) => (t - s >= 4 && !events.some(e => e.sensor === sensor && e.start <= t && e.end >= s) ? { sensor, kind: 'residual', level: 1, start: s, end: t, peak: maxAbs(r, s, t) / sigma } : null));
    group(fault, v => v > 0, (s, t) => ({ sensor, kind: fault[s] === 2 ? 'spike' : 'flat', level: 3, start: s, end: t, peak: maxAbs(r, s, t) / sigma }));
    // merge events of the same sensor/kind separated by < 15 days
    events.sort((a, b) => a.level - b.level || a.start - b.start);
    const merged = [];
    for (const e of events) {
      const last = merged[merged.length - 1];
      if (last && last.level === e.level && last.kind === e.kind && e.start - last.end < 15) { last.end = Math.max(last.end, e.end); last.peak = Math.max(last.peak, e.peak); }
      else merged.push(Object.assign({}, e));
    }
    return { r, z, Le, level, fault, events: merged, sigma };
  }
  function maxAbs(a, s, t) { let m = 0; for (let i = s; i <= t; i++) if (!isNaN(a[i])) m = Math.max(m, Math.abs(a[i])); return m; }

  /* quick screening used for map colours */
  function screen(ds) {
    const out = { events: [], level: 0 };
    const plan = [['PL1', 'HSTT'], ['PL2', 'HSTT'], ['PZ1', 'HSTT'], ['SEEP', 'HSTT'], ['CRK', 'HSTT'], ['SET', 'HSTT']];
    for (const [s, k] of plan) {
      if (!ds.series[s]) continue;
      const m = runModel(ds, s, k), d = detect(ds, s, m.pred, m.sigma);
      out.events.push(...d.events);
    }
    const recent = out.events.filter(e => e.end >= ds.N - 150);
    out.level = recent.reduce((a, e) => Math.max(a, e.level === 3 ? 0.5 : e.level), 0);
    out.fault = recent.some(e => e.level === 3);
    out.code = out.level >= 2 ? 'alarm' : out.level >= 1 ? 'warn' : out.fault ? 'fault' : 'ok';
    if (ds.dam.status === 'failed' || ds.dam.status === 'historical') out.code = 'hist';
    ds.screen = out;
    return out;
  }

  DT.Models = { DEF, features, columns, fitLinear, predictLinear, runModel, stats, femHybrid, calibrate, objective, detect, screen };
})(window.DT = window.DT || {});
