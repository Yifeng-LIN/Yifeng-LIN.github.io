/* DamTwin — rendering helpers: FEM contour canvas, colour maps, ECharts option builders */
(function (DT) {
  'use strict';
  const C = {
    ml: '#338ced', fem: '#e76624', s3: '#00a888', meas: '#d7dbe1', ink: '#eef1f5', ink2: '#a3acb9', ink3: '#6f7886',
    grid: 'rgba(255,255,255,0.07)', axis: '#474747', good: '#0aac23', warn: '#fbb315', serious: '#f18a59', crit: '#dc3c3d', fault: '#9887ef', hist: '#7d8594',
    water: '#338ced'
  };
  DT.C = C;
  const STATUS = {
    ok: { c: C.good, t: '正常', icon: '✓' }, warn: { c: C.warn, t: '关注', icon: '!' }, alarm: { c: C.crit, t: '告警', icon: '▲' },
    fault: { c: C.fault, t: '传感器异常', icon: '◇' }, hist: { c: C.hist, t: '历史案例', icon: '⌛' }, pend: { c: '#3a4250', t: '计算中', icon: '…' }
  };
  DT.STATUS = STATUS;

  /* ---------- colour maps ---------- */
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const SEQ = ['#0d1b2e', '#0f3566', '#1757ac', '#2370cd', '#519ced', '#9dc8f7', '#e8f2fd'].map(hex);
  const DIV = ['#0f4a96', '#2370cd', '#6aabf1', '#3b4049', '#f18a59', '#e24a3b', '#b3262b'].map(hex);
  function ramp(stops, t) {
    t = Math.max(0, Math.min(1, t)); const s = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(s)), f = s - i;
    const a = stops[i], b = stops[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  const rgb = c => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  const cssGrad = stops => 'linear-gradient(90deg,' + stops.map((c, i) => `${rgb(c)} ${(i / (stops.length - 1) * 100).toFixed(0)}%`).join(',') + ')';
  DT.cmap = { SEQ, DIV, ramp, rgb, cssGrad };

  const FIELDS = {
    umag: { label: '位移幅值 |u|', unit: 'mm', signed: false, nodal: true },
    ux: { label: '水平位移 uₓ（向下游 +）', unit: 'mm', signed: true, nodal: true },
    uy: { label: '竖向位移 u_y（向上 +）', unit: 'mm', signed: true, nodal: true },
    s1: { label: '最大主应力 σ₁（拉 +）', unit: 'MPa', signed: true },
    s3: { label: '最小主应力 σ₃（压 −）', unit: 'MPa', signed: true },
    sy: { label: '竖向应力 σ_y（拉 +）', unit: 'MPa', signed: true },
    vm: { label: 'von Mises 等效应力', unit: 'MPa', signed: false }
  };
  DT.FIELDS = FIELDS;

  /* ---------- FEM canvas ---------- */
  function drawFEM(canvas, model, st, opt) {
    opt = Object.assign({ field: 'umag', scale: 1, mesh: false, sensors: true, schematic: false, Hw: 0 }, opt);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = canvas.clientWidth || 600, Hc = canvas.clientHeight || 360;
    canvas.width = W * dpr; canvas.height = Hc * dpr;
    const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, Hc);
    const M = model.mesh, P = model.P, H = P.H;
    let xa = Infinity, xb = -Infinity;
    for (let k = 0; k <= M.ny; k++) { const y = H * k / M.ny; xa = Math.min(xa, P.xu(y)); xb = Math.max(xb, P.xd(y)); }
    const wd = xb - xa, pad = Math.max(0.35 * wd, 0.45 * H);
    const vx0 = xa - pad, vx1 = xb + pad * 0.75, vy0 = -Math.max(0.42 * H, 0.22 * wd), vy1 = H * 1.16;
    const k = Math.min((W - 24) / (vx1 - vx0), (Hc - 24) / (vy1 - vy0));
    const ox = (W - (vx1 - vx0) * k) / 2, oy = Hc - (Hc - (vy1 - vy0) * k) / 2;
    const px = x => ox + (x - vx0) * k, py = y => oy - (y - vy0) * k;
    // nodal field
    const nn = M.nn;
    let val = null, range = null, F = FIELDS[opt.field];
    let sc = 0;
    if (st) {
      let umax = 0; for (let n = 0; n < nn; n++) umax = Math.max(umax, Math.hypot(st.u[2 * n], st.u[2 * n + 1]));
      sc = umax > 0 ? opt.scale * 0.07 * H / umax : 0;
      val = new Float64Array(nn);
      if (F.nodal) {
        for (let n = 0; n < nn; n++) { const ux = st.u[2 * n] * 1000, uy = st.u[2 * n + 1] * 1000; val[n] = opt.field === 'umag' ? Math.hypot(ux, uy) : opt.field === 'ux' ? ux : uy; }
      } else {
        const arr = st[opt.field], wsum = new Float64Array(nn);
        // average dam and foundation separately at the interface by weighting dam elements higher
        for (let e = 0; e < M.ne; e++) { const w = M.area[e] * (M.T[e][3] === 1 ? 4 : 1); for (let p = 0; p < 3; p++) { val[M.T[e][p]] += arr[e] / 1e6 * w; wsum[M.T[e][p]] += w; } }
        for (let n = 0; n < nn; n++) val[n] /= wsum[n] || 1;
      }
      let mn = Infinity, mx = -Infinity;
      for (let n = 0; n < nn; n++) { if (M.X[n] < vx0 || M.X[n] > vx1 || M.Y[n] < vy0) continue; const isDam = n >= M.damBase || Math.abs(M.Y[n]) < 1e-6; if (!F.nodal && !isDam) continue; mn = Math.min(mn, val[n]); mx = Math.max(mx, val[n]); }
      if (F.signed) { const a = Math.max(Math.abs(mn), Math.abs(mx)) || 1; range = [-a, a]; } else range = [Math.max(0, mn), mx || 1];
    }
    const X = n => px(M.X[n] + (st ? sc * st.u[2 * n] : 0)), Y = n => py(M.Y[n] + (st ? sc * st.u[2 * n + 1] : 0));
    const colorOf = v => {
      if (!range) return null;
      if (F.signed) return rgb(ramp(DIV, (v - range[0]) / (range[1] - range[0])));
      return rgb(ramp(SEQ, (v - range[0]) / (range[1] - range[0] || 1)));
    };
    // water
    if (opt.Hw > 0) {
      const Hw = Math.min(opt.Hw, H);
      g.beginPath(); g.moveTo(px(vx0), py(0));
      g.lineTo(px(P.xu(0)), py(0));
      const steps = 30; for (let i = 0; i <= steps; i++) { const y = Hw * i / steps; g.lineTo(px(P.xu(y)), py(y)); }
      g.lineTo(px(vx0), py(Hw)); g.closePath();
      const gr = g.createLinearGradient(0, py(Hw), 0, py(0)); gr.addColorStop(0, 'rgba(51,140,237,0.32)'); gr.addColorStop(1, 'rgba(23,87,172,0.12)');
      g.fillStyle = gr; g.fill();
      g.strokeStyle = 'rgba(157,200,247,0.8)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(px(vx0), py(Hw)); g.lineTo(px(P.xu(Hw)), py(Hw)); g.stroke();
      g.fillStyle = '#9dc8f7'; g.font = '11px system-ui'; g.fillText('▽ ' + Hw.toFixed(1) + ' m', px(vx0) + 8, py(Hw) - 6);
    }
    // elements
    const sub = st && !opt.schematic ? 3 : 1;
    for (let e = 0; e < M.ne; e++) {
      const [a, b, c, reg] = M.T[e];
      const xs = [M.X[a], M.X[b], M.X[c]]; if (Math.max(...xs) < vx0 || Math.min(...xs) > vx1) continue;
      if (Math.max(M.Y[a], M.Y[b], M.Y[c]) < vy0) continue;
      const pa = [X(a), Y(a)], pb = [X(b), Y(b)], pc = [X(c), Y(c)];
      if (!st || opt.schematic) {
        g.beginPath(); g.moveTo(pa[0], pa[1]); g.lineTo(pb[0], pb[1]); g.lineTo(pc[0], pc[1]); g.closePath();
        g.fillStyle = reg === 1 ? (M.T[e][4] === 'core' ? '#6b5a45' : M.T[e][4] === 'shell' || M.T[e][4] === 'cfrd' ? '#5d6470' : '#8a929e') : '#2a2f37';
        g.fill();
        if (opt.mesh) { g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 0.5; g.stroke(); }
        continue;
      }
      const va = val[a], vb = val[b], vc = val[c];
      for (let i = 0; i < sub; i++) for (let j = 0; j < sub - i; j++) {
        const tri = [[i, j], [i + 1, j], [i, j + 1]];
        const tri2 = j + i + 1 < sub ? [[i + 1, j], [i + 1, j + 1], [i, j + 1]] : null;
        for (const T of tri2 ? [tri, tri2] : [tri]) {
          let vs = 0; g.beginPath();
          T.forEach(([u, v], q) => {
            const l1 = u / sub, l2 = v / sub, l0 = 1 - l1 - l2;
            const x = l0 * pa[0] + l1 * pb[0] + l2 * pc[0], y = l0 * pa[1] + l1 * pb[1] + l2 * pc[1];
            vs += l0 * va + l1 * vb + l2 * vc;
            q ? g.lineTo(x, y) : g.moveTo(x, y);
          });
          g.closePath(); g.fillStyle = colorOf(vs / 3);
          g.globalAlpha = reg === 1 ? 1 : 0.55; g.fill(); g.strokeStyle = g.fillStyle; g.lineWidth = 0.6; g.stroke();
        }
      }
      g.globalAlpha = 1;
      if (opt.mesh) { g.beginPath(); g.moveTo(pa[0], pa[1]); g.lineTo(pb[0], pb[1]); g.lineTo(pc[0], pc[1]); g.closePath(); g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 0.5; g.stroke(); }
    }
    // undeformed outline
    const outline = () => { g.beginPath(); M.face.forEach((n, i) => (i ? g.lineTo(px(M.X[n]), py(M.Y[n])) : g.moveTo(px(M.X[n]), py(M.Y[n])))); M.crestRow.forEach(n => g.lineTo(px(M.X[n]), py(M.Y[n]))); [...M.dface].reverse().forEach(n => g.lineTo(px(M.X[n]), py(M.Y[n]))); };
    if (st && !opt.schematic && sc > 0) { outline(); g.setLineDash([4, 4]); g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1; g.stroke(); g.setLineDash([]); }
    else { outline(); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1.2; g.stroke(); }
    // ground line
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(px(vx0), py(0)); g.lineTo(px(P.xu(0)), py(0)); g.moveTo(px(P.xd(0)), py(0)); g.lineTo(px(vx1), py(0)); g.stroke();
    // sensors
    if (opt.sensors) {
      const S = M.sensors, emb = P.type === 'embankment' || P.type === 'cfrd';
      const dotAt = (x, y, col, lab, dx) => {
        g.beginPath(); g.arc(x, y, 4.5, 0, Math.PI * 2); g.fillStyle = col; g.fill(); g.lineWidth = 2; g.strokeStyle = '#0a0d12'; g.stroke();
        g.font = '600 11px system-ui'; g.fillStyle = '#eef1f5'; g.textAlign = dx < 0 ? 'right' : 'left'; g.fillText(lab, x + (dx || 8), y + 4); g.textAlign = 'left';
      };
      if (!emb) { g.setLineDash([3, 3]); g.strokeStyle = 'rgba(246,231,185,0.65)'; g.beginPath(); g.moveTo(X(S.crest), Y(S.crest)); g.lineTo(X(S.anchor), Y(S.anchor)); g.stroke(); g.setLineDash([]); }
      dotAt(X(S.crest), Y(S.crest), '#f6e7b9', emb ? 'GNSS' : 'PL1', 9);
      dotAt(X(S.mid), Y(S.mid), '#f6e7b9', 'PL2', 9);
      if (!emb) dotAt(X(S.anchor), Y(S.anchor), '#a3acb9', '倒垂锚点', 9);
      dotAt(px(P.xu(0) + 0.15 * (P.xd(0) - P.xu(0))), py(-0.04 * H), C.s3, 'PZ1', 9);
      if (!emb) dotAt(px(P.xd(H * 0.3) - 2.5), py(H * 0.3), C.fem, 'T1', -10);
      if (!emb || P.type === 'cfrd') dotAt(px(P.xu(0)), py(0.02 * H), '#c9a7ff', 'J1', -10);
      dotAt(px(P.xd(0) + 0.06 * H), py(0.01 * H), '#9dc8f7', 'Q 渗流', 9);
    }
    // scale bar
    const sbm = Math.pow(10, Math.floor(Math.log10(H / 2))), sbp = sbm * k;
    g.strokeStyle = '#a3acb9'; g.lineWidth = 2; g.beginPath(); g.moveTo(14, Hc - 14); g.lineTo(14 + sbp, Hc - 14); g.stroke();
    g.fillStyle = '#a3acb9'; g.font = '11px system-ui'; g.fillText(sbm + ' m', 18 + sbp, Hc - 10);
    return { range, sc, field: F };
  }
  DT.drawFEM = drawFEM;

  /* ---------- ECharts helpers ---------- */
  const fmtDate = ms => new Date(ms).toISOString().slice(0, 10);
  DT.fmtDate = fmtDate;
  function axisBase() {
    return {
      axisLine: { lineStyle: { color: C.axis } }, axisTick: { show: false },
      axisLabel: { color: C.ink2, fontSize: 11 }, splitLine: { lineStyle: { color: C.grid } }, nameTextStyle: { color: C.ink3, fontSize: 11 }
    };
  }
  function timeOption(o) {
    o = o || {};
    return {
      backgroundColor: 'transparent', animation: false,
      textStyle: { fontFamily: 'system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif' },
      grid: Object.assign({ left: 54, right: 16, top: 18, bottom: o.zoom ? 56 : 26 }, o.grid || {}),
      tooltip: {
        trigger: 'axis', backgroundColor: 'rgba(24,29,38,0.96)', borderColor: 'rgba(255,255,255,0.14)', textStyle: { color: C.ink, fontSize: 12 },
        axisPointer: { type: 'line', lineStyle: { color: 'rgba(255,255,255,0.35)' } },
        formatter: ps => {
          ps = (Array.isArray(ps) ? ps : [ps]).filter(p => p.seriesName[0] !== '~');
          if (!ps.length) return '';
          const d = o.digits == null ? 2 : o.digits;
          let h = '<div style="font-size:11px;color:#a3acb9;margin-bottom:3px">' + fmtDate(ps[0].value[0]) + '</div>';
          for (const p of ps) { const v = p.value[1]; h += `<div style="display:flex;gap:10px;justify-content:space-between"><span>${p.marker}${p.seriesName}</span><b style="font-variant-numeric:tabular-nums">${v == null || isNaN(v) ? '—' : (+v).toFixed(d)}${o.unit ? ' ' + o.unit : ''}</b></div>`; }
          return h;
        }
      },
      xAxis: Object.assign({ type: 'time' }, axisBase(), { splitLine: { show: false } }),
      yAxis: Object.assign({ type: 'value', scale: true, name: o.yname || '', nameGap: 8, nameLocation: 'end' }, axisBase()),
      dataZoom: o.zoom ? [{ type: 'inside', filterMode: 'none' }, { type: 'slider', height: 18, bottom: 10, borderColor: 'transparent', backgroundColor: 'rgba(255,255,255,0.03)', fillerColor: 'rgba(51,140,237,0.15)', handleStyle: { color: '#338ced' }, textStyle: { color: C.ink3, fontSize: 10 }, dataBackground: { lineStyle: { color: '#3a4250' }, areaStyle: { color: 'rgba(255,255,255,0.04)' } }, filterMode: 'none', labelFormatter: v => fmtDate(v) }] : [{ type: 'inside', filterMode: 'none' }],
      series: []
    };
  }
  const zip = (ms, arr, from, to) => { const o = []; for (let i = from || 0; i < (to || arr.length); i++) o.push([ms[i], isNaN(arr[i]) ? null : arr[i]]); return o; };
  DT.zip = zip;
  DT.chartOpt = { timeOption, axisBase };
  DT.lineSeries = (name, data, color, extra) => Object.assign({ name, type: 'line', data, showSymbol: false, symbol: 'none', sampling: 'lttb', lineStyle: { width: 2, color }, itemStyle: { color }, emphasis: { disabled: true } }, extra || {});
  DT.dotSeries = (name, data, color, extra) => Object.assign({ name, type: 'scatter', data, symbolSize: 3, itemStyle: { color, opacity: 0.55 }, large: true, largeThreshold: 1500, emphasis: { disabled: true } }, extra || {});
  // confidence band via stacked areas
  DT.bandSeries = (name, lo, hi, color, stack) => [
    { name: '~' + name + '_lo', type: 'line', data: lo, stack, stackStrategy: 'all', symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { opacity: 0 }, tooltip: { show: false }, emphasis: { disabled: true }, silent: true },
    { name: '~' + name, type: 'line', stackStrategy: 'all', data: hi.map((p, i) => [p[0], p[1] == null || lo[i][1] == null ? null : p[1] - lo[i][1]]), stack, symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color, opacity: 0.18 }, tooltip: { show: false }, emphasis: { disabled: true }, silent: true }
  ];
})(window.DT = window.DT || {});
