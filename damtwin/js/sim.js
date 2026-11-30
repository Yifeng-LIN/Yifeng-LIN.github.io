/* DamTwin — synthetic monitoring data (placeholder for real data)
 * The "true" structural response is produced by the FEM model with hidden "true" parameters,
 * plus non-modelled effects (hysteresis, irreversible creep, noise) and injected anomalies.
 * Replace with real data through DT.Sim.fromJSON / fromCSV (see methodology §9).
 */
(function (DT) {
  'use strict';
  const DAY = 86400000;
  const END = Date.UTC(2026, 10, 29);            // last reading: 2026-11-29
  const N = 3653;                                 // ~10 years of daily readings
  const START = END - (N - 1) * DAY;
  const OMEGA = 2 * Math.PI / 365.25;

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function gaussFn(rng) { return () => { let u = 0, v = 0; while (u === 0) u = rng(); v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }; }
  function trailingMA(a, w) {
    const n = a.length, o = new Float64Array(n); let s = 0, c = 0;
    for (let i = 0; i < n; i++) { const v = a[i]; if (!isNaN(v)) { s += v; c++; } if (i >= w) { const u = a[i - w]; if (!isNaN(u)) { s -= u; c--; } } o[i] = c ? s / c : NaN; }
    return o;
  }
  function ewma(a, lam) { const o = new Float64Array(a.length); let z = a[0]; for (let i = 0; i < a.length; i++) { z = isNaN(a[i]) ? z : lam * a[i] + (1 - lam) * z; o[i] = z; } return o; }

  const TIME = (() => {
    const ms = new Float64Array(N), doy = new Float64Array(N), theta = new Float64Array(N), iso = new Array(N);
    for (let i = 0; i < N; i++) {
      const t = START + i * DAY; ms[i] = t;
      const d = new Date(t), y0 = Date.UTC(d.getUTCFullYear(), 0, 1);
      doy[i] = (t - y0) / DAY + 1; theta[i] = i / 365.25; iso[i] = d.toISOString().slice(0, 10);
    }
    return { ms, doy, theta, iso };
  })();

  const META = {
    H:    { name: '库水位', unit: 'm', desc: '相对坝基的水深', group: 'load' },
    Tair: { name: '气温', unit: '°C', desc: '坝址气象站', group: 'load' },
    RAIN: { name: '降雨量', unit: 'mm/d', desc: '坝址雨量计', group: 'load' },
    Tc:   { name: '坝体温度计 T1', unit: '°C', desc: '距下游面 2.5 m', group: 'load' },
    PL1:  { name: '垂线 PL1 · 坝顶径向位移', nameEmb: 'GNSS · 坝顶水平位移', unit: 'mm', desc: '向下游为正，相对倒垂锚点', group: 'resp', fem: 'crest' },
    PL2:  { name: '垂线 PL2 · 坝中部位移', nameEmb: '测斜仪 · 坝中部水平位移', unit: 'mm', desc: '向下游为正', group: 'resp', fem: 'mid' },
    SET:  { name: '坝顶沉降', unit: 'mm', desc: '向下为正', group: 'resp' },
    PZ1:  { name: '坝基渗压计 PZ1（扬压力）', nameEmb: '心墙渗压计 PZ1', unit: 'm', desc: '测压管水头', group: 'resp' },
    SEEP: { name: '渗流量（量水堰）', unit: 'L/s', desc: '坝基 + 坝体总渗流', group: 'resp' },
    CRK:  { name: '测缝计 J1 · 开度', nameEmb: '周边缝测缝计 J1', unit: 'mm', desc: '张开为正', group: 'resp' }
  };
  function sensorList(dam) {
    if (dam.type === 'embankment') return ['H', 'Tair', 'RAIN', 'PL1', 'PL2', 'SET', 'PZ1', 'SEEP'];
    if (dam.type === 'cfrd') return ['H', 'Tair', 'RAIN', 'PL1', 'PL2', 'SET', 'PZ1', 'SEEP', 'CRK'];
    return ['H', 'Tair', 'RAIN', 'Tc', 'PL1', 'PL2', 'PZ1', 'SEEP', 'CRK'];
  }
  function sensorName(dam, id) {
    const m = META[id]; const emb = dam.type === 'embankment' || dam.type === 'cfrd';
    return (emb && m.nameEmb) ? m.nameEmb : m.name;
  }

  // harmonic decomposition of air temperature -> thermal coefficients for FEM unit fields
  function thermalCoefs(Tair, a, b, extra) {
    const n = Tair.length, ac = new Float64Array(n), as = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const w = OMEGA * i, c = Math.cos(w), s = Math.sin(w);
      ac[i] = a * c + b * s + (extra ? extra[i] : 0);
      as[i] = a * s - b * c;
    }
    return { ac, as };
  }
  function fitHarmonic(T, upto) { // T ≈ m + a cos(ωi) + b sin(ωi)
    let S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], r = [0, 0, 0];
    for (let i = 0; i < upto; i++) {
      if (isNaN(T[i])) continue;
      const x = [1, Math.cos(OMEGA * i), Math.sin(OMEGA * i)];
      for (let p = 0; p < 3; p++) { r[p] += x[p] * T[i]; for (let q = 0; q < 3; q++) S[p][q] += x[p] * x[q]; }
    }
    const sol = DT.LA.solveSPD(S, r);
    return { m: sol[0], a: sol[1], b: sol[2] };
  }

  function generate(dam) {
    const rng = mulberry32(hashStr(dam.id)), g = gaussFn(rng);
    const H = dam.height, nh = dam.lat >= 0, alat = Math.abs(dam.lat);
    const emb = dam.type === 'embankment' || dam.type === 'cfrd';
    const { doy, theta } = TIME;
    const S = {};
    // --- climate
    const Tm = Math.max(-1, Math.min(28, 29 - 0.42 * alat - (dam.country === '瑞士' || dam.id === 'roselend' || dam.id === 'inguri' || dam.id === 'kurobe' ? 8 : 0)));
    const Ta = Math.min(16, 1.5 + 0.30 * alat);
    const peak = nh ? 200 : 20;
    const Tair = new Float64Array(N), anom = new Float64Array(N);
    let ar = 0;
    for (let i = 0; i < N; i++) { ar = 0.75 * ar + 2.2 * g(); anom[i] = ar; Tair[i] = Tm + Ta * Math.cos(OMEGA * (doy[i] - peak)) + ar; }
    S.Tair = Tair;
    const anom30 = trailingMA(anom, 30);
    // --- reservoir level
    const Hmax = 0.95 * H, Hmin = (emb ? 0.74 : 0.70) * H, mid = (Hmax + Hmin) / 2, amp = (Hmax - Hmin) / 2;
    const pk = (nh ? 280 : 100) + (rng() - 0.5) * 80;
    const Hs = new Float64Array(N);
    let slow = 0, fast = 0;
    const ddStart = Math.floor(N * (0.25 + 0.4 * rng())), ddLen = 70;
    for (let i = 0; i < N; i++) {
      slow = 0.997 * slow + 0.06 * g(); fast = 0.9 * fast + 0.15 * g();
      let h = mid + 0.72 * amp * Math.cos(OMEGA * (doy[i] - pk)) + 0.22 * amp * Math.tanh(slow / 1.5) + 0.03 * amp * fast;
      if (i >= ddStart && i < ddStart + ddLen) h -= 0.35 * amp * Math.sin(Math.PI * (i - ddStart) / ddLen);
      Hs[i] = Math.max(Hmin * 0.92, Math.min(Hmax, h));
    }
    S.H = Hs;
    const H30 = trailingMA(Hs, 30), H10 = ewma(Hs, 0.1);
    // --- hidden "true" structure
    const fem = DT.getModel(dam);
    const nom = fem.nominal;
    const truth = { fE: 0.72 + 0.2 * rng(), fEf: 0.6 + 0.7 * rng(), fA: 0.9 + 0.3 * rng(), fsol: 1.15 };
    const prmTrue = { Ed: nom.Ed * truth.fE, Ef: nom.Ef * truth.fEf, alpha: nom.alpha * truth.fA };
    const resTrue = fem.analyze(prmTrue, 16);
    truth.prm = prmTrue;
    const Ac = Ta * truth.fsol;
    // exact harmonic with the site phase: ΔT_s(i) = Ac cos(ω(doy-peak)) ≈ a cos(ωi) + b sin(ωi)
    const ph = OMEGA * (doy[0] - peak);
    const a0 = Ac * Math.cos(ph), b0 = -Ac * Math.sin(ph);
    const th = thermalCoefs(Tair, a0, b0, Float64Array.from(anom30, v => truth.fsol * (isNaN(v) ? 0 : v)));
    const Heff = Float64Array.from(Hs, (v, i) => 0.85 * v + 0.15 * (isNaN(H30[i]) ? v : H30[i]));
    const age = dam.year ? Math.max(0, 2016.9 - dam.year) : 0;
    const creepF = 1 / (1 + age / 8);
    // --- structural responses
    const resp = (key, scale) => {
      const base = fem.series(resTrue, key, Heff, th.ac, th.as, 0);
      let mn = Infinity, mx = -Infinity; for (const v of base) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
      const rngAmp = Math.max(0.5, mx - mn);
      const cA = (emb ? 0.08 : 0.012) * H * (0.5 + rng()) * creepF * scale, cB = (emb ? 0.01 : 0.002) * H * (0.2 + rng()) * scale;
      const sig = 0.1 + 0.025 * rngAmp;
      const out = new Float64Array(N);
      const off = base[0];
      for (let i = 0; i < N; i++) out[i] = base[i] - off + cA * Math.log(1 + theta[i]) / Math.log(11) + cB * theta[i] + sig * g();
      return { out, rngAmp, sig };
    };
    const r1 = resp('crest', 1), r2 = resp('mid', 0.6);
    S.PL1 = r1.out; S.PL2 = r2.out;
    if (!emb) {
      const d = 2.5 / 3.2, Tc = new Float64Array(N); let e = 0;
      for (let i = 0; i < N; i++) { e = 0.9 * e + 0.05 * g(); Tc[i] = Tm + 1.1 * Ta * Math.exp(-d) * Math.cos(OMEGA * (doy[i] - peak) - d) + 0.5 * Math.exp(-d) * (isNaN(anom30[i]) ? 0 : anom30[i]) + e; }
      S.Tc = Tc;
    }
    if (emb) {
      const Sinf = 0.5 * H * (0.4 + 0.6 * rng()) * creepF, hv = fem.series(resTrue, 'crest', Heff, th.ac, th.as, 1);
      let mn = Infinity, mx = -Infinity; for (const v of hv) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
      const sgs = 1.0 + 0.04 * (mx - mn);
      S.SET = Float64Array.from(hv, (v, i) => Sinf * Math.log(1 + theta[i]) / Math.log(11) - (v - hv[0]) + sgs * g());
    }
    // piezometer
    const rp = emb ? 0.55 : 0.3, PZ = new Float64Array(N);
    for (let i = 0; i < N; i++) PZ[i] = rp * H10[i] + 0.04 * H * 0.01 * theta[i] * 10 + 0.12 * g();
    S.PZ1 = PZ;
    // seepage
    const q0 = 2 + 0.05 * H * (0.5 + rng()), SEEP = new Float64Array(N);
    let rain = 0; const RAIN = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const wet = 0.5 + 0.5 * Math.cos(OMEGA * (doy[i] - pk + 60));
      RAIN[i] = rng() < 0.18 * wet ? -Math.log(rng()) * 8 : 0;
      if (rng() < 6 / 365) RAIN[i] += 30 + 60 * rng();
      rain = 0.7 * rain + 0.3 * RAIN[i] * q0 * 0.004;
      const winter = emb ? 0 : 0.15 * Math.cos(OMEGA * (doy[i] - peak) + Math.PI);
      SEEP[i] = q0 * Math.exp(2.2 * (Hs[i] / Hmax - 0.85)) + q0 * winter + rain + q0 * 0.004 * theta[i];
      SEEP[i] *= 1 + 0.03 * g();
    }
    S.SEEP = SEEP; S.RAIN = RAIN;
    if (!emb || dam.type === 'cfrd') {
      const CRK = new Float64Array(N), Tref = S.Tc || trailingMA(Tair, 30);
      for (let i = 0; i < N; i++) CRK[i] = 0.3 - 0.045 * ((isNaN(Tref[i]) ? Tm : Tref[i]) - Tm) * (emb ? 0.3 : 1) + 0.004 * (Hs[i] - mid) + 0.015 * theta[i] + 0.008 * g();
      S.CRK = CRK;
    }
    // --- injected anomalies (deterministic, for demonstration)
    const anomalies = [];
    const kinds = ['none', 'drift', 'none', 'seep', 'fault', 'none', 'piezo', 'spike', 'none', 'drift'];
    let kind = kinds[Math.floor(rng() * kinds.length)];
    if (dam.status === 'failed' || dam.status === 'historical') kind = 'none';
    const t0 = N - 120 - Math.floor(rng() * 160);
    applyAnomaly(S, kind, t0, { r1, q0, H, sensors: sensorList(dam) }, anomalies);

    const sensors = sensorList(dam);
    const harm = fitHarmonic(Tair, Math.floor(N * 0.7));
    return { dam, N, time: TIME, series: S, sensors, anomalies, truth, climate: { Tm, Ta, peak, harm }, Hmin, Hmax, source: 'sim', split: Math.floor(N * 0.7), from: 0 };
  }

  function applyAnomaly(S, kind, t0, ctx, list) {
    const N = S.H.length;
    if (kind === 'drift' && S.PL1) {
      const k = Math.max(1.2, 8 * ctx.r1.sig) / (N - t0);
      for (let i = t0; i < N; i++) S.PL1[i] += k * (i - t0) * Math.min(1, (i - t0) / 30 + 0.2);
      list.push({ sensor: 'PL1', kind: 'drift', start: t0, label: '坝顶位移不可逆漂移（模拟：材料劣化/基础变形）' });
    } else if (kind === 'seep' && S.SEEP) {
      for (let i = t0; i < N; i++) S.SEEP[i] *= 1 + 0.35 / (1 + Math.exp(-(i - t0 - 10) / 6)) + 0.001 * (i - t0);
      list.push({ sensor: 'SEEP', kind: 'step', start: t0, label: '渗流量突增并持续上升（模拟：防渗帷幕/排水通道变化）' });
    } else if (kind === 'fault' && S.PZ1) {
      const v = S.PZ1[t0];
      for (let i = t0; i < Math.min(N, t0 + 25); i++) S.PZ1[i] = v;
      if (t0 + 40 < N) S.PZ1[t0 + 40] += 6;
      list.push({ sensor: 'PZ1', kind: 'fault', start: t0, label: '渗压计卡死 25 天 + 单点跳变（模拟：传感器故障，非结构异常）' });
    } else if (kind === 'piezo' && S.PZ1) {
      const amp = Math.max(1.0, 0.012 * ctx.H);
      for (let i = t0; i < N; i++) S.PZ1[i] += amp * Math.min(1, (i - t0) / 45);
      list.push({ sensor: 'PZ1', kind: 'step', start: t0, label: '扬压力抬升（模拟：排水孔淤堵）' });
    } else if (kind === 'spike' && S.CRK) {
      for (const d of [0, 17, 41]) if (t0 + d < N) S.CRK[t0 + d] += (d % 2 ? -1 : 1) * 0.35;
      list.push({ sensor: 'CRK', kind: 'spike', start: t0, label: '测缝计孤立尖峰（模拟：数据采集噪声）' });
    }
  }

  /* ---- real data import: JSON {records:[{t:'YYYY-MM-DD', H:.., PL1:..}, ...]} or CSV with header ---- */
  function alignRecords(ds, records) {
    const idx = new Map(TIME.iso.map((d, i) => [d, i]));
    const keys = new Set();
    records.forEach(r => Object.keys(r).forEach(k => { if (k !== 't' && k !== 'date' && META[k]) keys.add(k); }));
    let hits = 0;
    keys.forEach(k => { ds.series[k] = new Float64Array(N).fill(NaN); if (!ds.sensors.includes(k)) ds.sensors.push(k); });
    for (const r of records) {
      const i = idx.get(String(r.t || r.date).slice(0, 10));
      if (i === undefined) continue; hits++;
      keys.forEach(k => { const v = parseFloat(r[k]); if (!isNaN(v)) ds.series[k][i] = v; });
    }
    ds.source = 'imported'; ds.anomalies = []; ds.truth = null;
    // gap fill for load variables (needed as model inputs)
    ['H', 'Tair', 'Tc'].forEach(k => { const a = ds.series[k]; if (!a) return; let last = NaN; for (let i = 0; i < N; i++) { if (isNaN(a[i])) a[i] = last; else last = a[i]; } let first = a.find(v => !isNaN(v)); for (let i = 0; i < N && isNaN(a[i]); i++) a[i] = first; });
    ds.climate.harm = fitHarmonic(ds.series.Tair, ds.split);
    return { hits, keys: [...keys] };
  }
  function parseCSV(text) {
    const lines = text.trim().split(/\r?\n/), head = lines[0].split(/[,;\t]/).map(s => s.trim());
    return lines.slice(1).map(l => { const c = l.split(/[,;\t]/), o = {}; head.forEach((h, i) => o[h] = c[i]); return o; });
  }

  DT.Sim = { N, TIME, META, OMEGA, generate, sensorList, sensorName, thermalCoefs, fitHarmonic, trailingMA, ewma, alignRecords, parseCSV, mulberry32, hashStr };
})(window.DT = window.DT || {});
