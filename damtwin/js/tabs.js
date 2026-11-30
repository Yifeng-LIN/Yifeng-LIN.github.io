/* DamTwin — analysis tabs: machine learning, finite elements, digital twin & alarms, scenarios */
(function (DT) {
  'use strict';
  const C = DT.C, STATUS = DT.STATUS, esc = DT.esc, fmt = DT.fmt, M = DT.Models;
  const OMEGA = 2 * Math.PI / 365.25;
  const sel = (pane, s) => pane.querySelector(s);
  const respSensors = ds => ds.sensors.filter(k => DT.Sim.META[k].group === 'resp');
  const later = fn => setTimeout(fn, 20);
  const segm = (id, items, on) => `<div class="segm" id="${id}">${items.map(([v, t]) => `<button data-v="${v}" class="${v === on ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  const bindSegm = (el, cb) => el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; el.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); cb(b.dataset.v); });
  const valueAxis = (name) => Object.assign({ type: 'value', scale: true, name, nameGap: 8 }, DT.chartOpt.axisBase());
  const baseOpt = (o) => ({ backgroundColor: 'transparent', animation: false, grid: Object.assign({ left: 50, right: 14, top: 22, bottom: 30 }, o && o.grid), tooltip: { trigger: 'axis', backgroundColor: 'rgba(24,29,38,0.96)', borderColor: 'rgba(255,255,255,0.14)', textStyle: { color: C.ink, fontSize: 12 } } });
  const SEV = lvl => lvl === 3 ? `<span class="sev" style="color:${C.fault}">◇ 传感器</span>` : lvl === 2 ? `<span class="sev" style="color:${C.crit}">▲ 告警</span>` : `<span class="sev" style="color:${C.warn}">! 关注</span>`;
  const KIND = { drift: '持续漂移（EWMA 越限）', residual: '残差超限 (>3σ)', flat: '数值卡死', spike: '孤立尖峰', discrepancy: '物理-数据模型分歧' };
  DT.onShow = {};

  /* ===================================================== ML ===================================================== */
  const FORMULA = {
    HST: 'δ(t) = a₀ + Σᵢ₌₁⁴ aᵢ hⁱ + b₁ sin s + b₂ cos s + b₃ sin 2s + b₄ cos 2s + c₁ θ + c₂ ln(1+θ)',
    HSTT: 'δ(t) = a₀ + Σ aᵢ hⁱ + a₅ h̄₃₀ + Σ dⱼ T̄ⱼ (7/30/90 天均值, 坝体温度 Tc) + e R̃ + b₁ sin s + b₂ cos s + c₁ θ + c₂ ln(1+θ)',
    GBRT: 'δ(t) = Time_HSTT(θ) + F(x),  F = Σₘ η·treeₘ(x)，x = [h, h̄₇, h̄₃₀, sin s, cos s, T̄₇, T̄₃₀, T̄₉₀, Tc, R̃]',
    MLP: 'δ(t) = Time_HSTT(θ) + W₂·tanh(W₁x + b₁) + b₂，20 个隐藏神经元，Adam 优化'
  };
  DT.TABS.ml = (pane, dam, ds) => {
    const T = ds.time, N = ds.N, resp = respSensors(ds);
    let sensor = resp[0], kind = 'HSTT';
    pane.innerHTML = `
      <div class="ctrls">
        <label class="ctrl">测点 <select id="ml-s">${resp.map(k => `<option value="${k}">${esc(DT.Sim.sensorName(dam, k))}</option>`).join('')}</select></label>
        ${segm('ml-k', [['HST', 'HST'], ['HSTT', 'HSTT'], ['GBRT', 'GBRT 梯度提升'], ['MLP', 'MLP 神经网络']], kind)}
        <span class="note" id="ml-info"></span>
      </div>
      <div class="grid g-side">
        <div style="min-width:0">
          <div class="card"><h3 id="ml-title"></h3><div class="cap" id="ml-cap"></div>
            <div class="legendrow"><span><i class="sw dotm" style="background:${C.meas}"></i>实测</span><span><i class="sw" style="background:${C.ml}"></i>模型预测</span><span><i class="sw band" style="background:${C.ml}"></i>95% 预测区间</span><span><i class="sw band" style="background:#fff"></i>验证 / 在线监测期</span></div>
            <div class="chart lg" id="ml-main"></div></div>
          <div class="card mt"><h3>残差 = 实测 − 预测</h3><div class="cap">虚线为 ±2σ（关注）与 ±3σ（告警）控制限；σ 只用训练期估计</div><div class="chart sm" id="ml-res"></div></div>
          <div class="grid g3 mt">
            <div class="card"><h3 id="c1-t"></h3><div class="cap" id="c1-c"></div><div class="chart xs" id="ml-c1"></div></div>
            <div class="card"><h3 id="c2-t"></h3><div class="cap" id="c2-c"></div><div class="chart xs" id="ml-c2"></div></div>
            <div class="card"><h3>残差分布</h3><div class="cap">训练期 vs 监测期</div><div class="chart xs" id="ml-c3"></div></div>
          </div>
        </div>
        <div style="min-width:0">
          <div class="card"><h3>模型性能</h3><div class="cap">训练期：${T.iso[ds.from || 0]} ~ ${T.iso[ds.split - 1]}</div><div id="ml-met"></div></div>
          <div class="card mt"><div class="flexsp"><h3>四种模型对比</h3><button class="btn small" id="ml-all">全部训练</button></div><div class="cap">监测期（样本外）指标</div><table class="tb" id="ml-cmp"></table></div>
          <div class="card mt"><h3>模型表达式</h3><div class="cap" id="ml-f" style="font-family:var(--mono);font-size:11.5px;color:#c9d3e0;line-height:1.6"></div>
            <div class="note">h = H/H<sub>坝高</sub>；s = 2π·日序/365.25；θ = 自起始日的年数；T̄ₙ = n 天滑动平均气温；R̃ = 降雨指数。机器学习模型先用 HSTT 时效项去趋势，避免树模型/神经网络无法外推时间趋势。</div></div>
        </div>
      </div>`;
    const ch = { main: DT.mkChart(sel(pane, '#ml-main'), 'ml'), res: DT.mkChart(sel(pane, '#ml-res'), 'ml'), c1: DT.mkChart(sel(pane, '#ml-c1'), 'ml'), c2: DT.mkChart(sel(pane, '#ml-c2'), 'ml'), c3: DT.mkChart(sel(pane, '#ml-c3'), 'ml') };
    echarts.connect([ch.main, ch.res]);
    function compare() {
      const rows = ['HST', 'HSTT', 'GBRT', 'MLP'].map(k => ({ k, r: ds._cache && ds._cache[sensor + ':' + k] }));
      const best = rows.filter(r => r.r).reduce((b, r) => (!b || r.r.test.rmse < b.r.test.rmse ? r : b), null);
      sel(pane, '#ml-cmp').innerHTML = '<thead><tr><th>模型</th><th class="n">R²</th><th class="n">RMSE</th><th class="n">σ训练</th><th class="n">耗时</th></tr></thead><tbody>' +
        rows.map(({ k, r }) => r ? `<tr class="${best && best.k === k ? 'best' : ''}"><td>${k}${best && best.k === k ? ' ★' : ''}</td><td class="n">${r.test.r2.toFixed(3)}</td><td class="n">${r.test.rmse.toFixed(3)}</td><td class="n">${r.sigma.toFixed(3)}</td><td class="n">${r.ms.toFixed(0)} ms</td></tr>` : `<tr><td>${k}</td><td class="n" colspan="4" style="color:#6f7886">未训练</td></tr>`).join('') + '</tbody>';
    }
    function render() {
      sel(pane, '#ml-info').innerHTML = '<span class="spin"></span> 训练中…';
      later(() => {
        const m = M.runModel(ds, sensor, kind), y = ds.series[sensor], unit = DT.Sim.META[sensor].unit, sg = m.sigma;
        sel(pane, '#ml-info').textContent = `${M.DEF[kind].full} · 浏览器内训练 ${m.ms.toFixed(0)} ms`;
        sel(pane, '#ml-title').textContent = `${DT.Sim.sensorName(dam, sensor)} · ${kind} 拟合与预测`;
        sel(pane, '#ml-cap').textContent = `单位 ${unit}。灰色背景为监测期：模型参数在此之前冻结，监测期为样本外预测。`;
        sel(pane, '#ml-f').textContent = FORMULA[kind];
        const pred = DT.zip(T.ms, m.pred), lo = DT.zip(T.ms, Float64Array.from(m.pred, v => v - 1.96 * sg)), hi = DT.zip(T.ms, Float64Array.from(m.pred, v => v + 1.96 * sg));
        const o = DT.chartOpt.timeOption({ zoom: true, unit, yname: unit });
        o.series.push(...DT.bandSeries('95%', lo, hi, C.ml, 'band'));
        o.series.push(DT.dotSeries('实测', DT.zip(T.ms, y), C.meas));
        o.series.push(DT.lineSeries(kind + ' 预测', pred, C.ml, { markArea: { silent: true, itemStyle: { color: 'rgba(255,255,255,0.035)' }, label: { color: C.ink3, fontSize: 11 }, data: [[{ xAxis: T.ms[ds.split], name: '监测期（样本外）' }, { xAxis: T.ms[N - 1] }]] } }));
        ch.main.setOption(o, true);
        const r = Float64Array.from(y, (v, i) => v - m.pred[i]);
        const ro = DT.chartOpt.timeOption({ unit, yname: unit });
        const lim = (v, c, n) => ({ yAxis: v, lineStyle: { color: c, type: 'dashed', width: 1 }, label: { show: true, formatter: n, color: c, fontSize: 10, position: 'insideEndTop' } });
        ro.series.push(DT.dotSeries('残差', DT.zip(T.ms, r), C.ml, { itemStyle: { color: C.ml, opacity: 0.6 }, markLine: { silent: true, symbol: 'none', data: [lim(3 * sg, C.crit, '+3σ'), lim(-3 * sg, C.crit, '−3σ'), lim(2 * sg, C.warn, '+2σ'), lim(-2 * sg, C.warn, '−2σ')] } }));
        ch.res.setOption(ro, true);
        // component / diagnostics charts
        if (m.comps) {
          sel(pane, '#c1-t').textContent = '水压分量 H'; sel(pane, '#c1-c').textContent = '随库水位变化（可逆）';
          const pts = []; for (let i = ds.from || 0; i < N; i += 3) pts.push([ds.series.H[i], m.comps.H[i]]);
          ch.c1.setOption(Object.assign(baseOpt(), { tooltip: { show: false }, xAxis: valueAxis('H (m)'), yAxis: valueAxis(unit), series: [{ type: 'scatter', data: pts, symbolSize: 3, itemStyle: { color: C.ml, opacity: 0.6 } }] }), true);
          sel(pane, '#c2-t').textContent = kind === 'HST' ? '季节分量 S + 时效分量' : '温度分量 T + 时效分量'; sel(pane, '#c2-c').textContent = '时效项 = 不可逆变形（徐变、固结、劣化）';
          const so = DT.chartOpt.timeOption({ unit, grid: { left: 44, top: 22 } });
          const seas = kind === 'HST' ? m.comps.S : Float64Array.from(m.comps.T, (v, i) => v + (m.comps.S ? m.comps.S[i] : 0) + (m.comps.R ? m.comps.R[i] : 0));
          so.series.push(DT.lineSeries(kind === 'HST' ? '季节' : '温度+季节', DT.zip(T.ms, seas), C.s3, { lineStyle: { width: 1.2, color: C.s3 } }));
          so.series.push(DT.lineSeries('时效', DT.zip(T.ms, m.comps.Ti), C.fem));
          so.legend = { top: 0, right: 0, textStyle: { color: C.ink2, fontSize: 10 }, itemWidth: 12, itemHeight: 3 };
          ch.c2.setOption(so, true);
        } else if (m.importance) {
          sel(pane, '#c1-t').textContent = '特征重要性'; sel(pane, '#c1-c').textContent = '分裂增益占比';
          const imp = m.importance.slice().sort((a, b) => a.v - b.v);
          ch.c1.setOption(Object.assign(baseOpt({ grid: { left: 54, right: 20, top: 8, bottom: 22 } }), { tooltip: { trigger: 'item', formatter: p => p.name + ' ' + (p.value * 100).toFixed(1) + '%' }, xAxis: Object.assign(valueAxis(''), { axisLabel: { color: C.ink2, fontSize: 10, formatter: v => (v * 100).toFixed(0) + '%' } }), yAxis: Object.assign({ type: 'category', data: imp.map(d => d.name) }, DT.chartOpt.axisBase()), series: [{ type: 'bar', data: imp.map(d => d.v), barWidth: 8, itemStyle: { color: C.ml, borderRadius: [0, 4, 4, 0] } }] }), true);
          timeTrend(m, unit);
        } else {
          sel(pane, '#c1-t').textContent = '训练损失'; sel(pane, '#c1-c').textContent = '标准化 MSE / epoch';
          ch.c1.setOption(Object.assign(baseOpt(), { xAxis: Object.assign({ type: 'category', data: m.loss.map((_, i) => i + 1) }, DT.chartOpt.axisBase()), yAxis: valueAxis(''), series: [{ type: 'line', data: m.loss, symbol: 'none', lineStyle: { color: C.ml, width: 2 } }] }), true);
          timeTrend(m, unit);
        }
        // residual histograms
        const hist = (a, b) => { const bins = 30, lo2 = -4 * sg, w = 8 * sg / bins, h = new Array(bins).fill(0); let n = 0; for (let i = a; i < b; i++) { if (isNaN(r[i])) continue; const k = Math.floor((r[i] - lo2) / w); if (k >= 0 && k < bins) { h[k]++; } n++; } return h.map((v, k) => [lo2 + (k + 0.5) * w, v / n / w]); };
        ch.c3.setOption(Object.assign(baseOpt(), { legend: { top: 0, right: 0, textStyle: { color: C.ink2, fontSize: 10 }, itemWidth: 12, itemHeight: 3 }, xAxis: valueAxis(unit), yAxis: Object.assign(valueAxis(''), { axisLabel: { show: false } }), tooltip: { show: false },
          series: [{ name: '训练期', type: 'line', step: 'middle', data: hist(ds.from || 0, ds.split), symbol: 'none', lineStyle: { color: C.ml, width: 2 }, areaStyle: { color: C.ml, opacity: 0.15 } }, { name: '监测期', type: 'line', step: 'middle', data: hist(ds.split, N), symbol: 'none', lineStyle: { color: C.fem, width: 2 } }] }), true);
        sel(pane, '#ml-met').innerHTML = [['R² 训练 / 监测', `${m.train.r2.toFixed(4)} / ${m.test.r2.toFixed(4)}`], ['RMSE 训练 / 监测', `${m.train.rmse.toFixed(3)} / ${m.test.rmse.toFixed(3)} ${unit}`], ['MAE 监测期', `${m.test.mae.toFixed(3)} ${unit}`], ['残差 σ（控制限基准）', `${sg.toFixed(3)} ${unit}`], ['样本数 训练 / 监测', `${m.train.n} / ${m.test.n}`]]
          .map(([a, b]) => `<div class="metric"><span>${a}</span><b>${b}</b></div>`).join('') +
          (m.coef ? `<details style="margin-top:8px"><summary class="note" style="cursor:pointer">回归系数（${m.coef.length} 项）</summary><table class="tb" style="margin-top:6px">${m.coef.map(c => `<tr><td>${c.name}</td><td class="n">${c.b.toExponential(3)}</td></tr>`).join('')}</table></details>` : '');
        compare();
      });
    }
    function timeTrend(m, unit) {
      sel(pane, '#c2-t').textContent = '时效趋势（来自 HSTT）'; sel(pane, '#c2-c').textContent = '机器学习只学习去趋势后的可逆部分';
      const so = DT.chartOpt.timeOption({ unit, grid: { left: 44, top: 14 } });
      so.series.push(DT.lineSeries('时效', DT.zip(ds.time.ms, m.trend), C.fem));
      ch.c2.setOption(so, true);
    }
    sel(pane, '#ml-s').addEventListener('change', e => { sensor = e.target.value; render(); });
    bindSegm(sel(pane, '#ml-k'), v => { kind = v; render(); });
    sel(pane, '#ml-all').addEventListener('click', () => { sel(pane, '#ml-info').innerHTML = '<span class="spin"></span> 训练全部模型…'; later(() => { ['HST', 'HSTT', 'GBRT', 'MLP'].forEach(k => M.runModel(ds, sensor, k)); compare(); sel(pane, '#ml-info').textContent = '全部模型训练完成'; }); });
    render();
  };

  /* ===================================================== FEM ===================================================== */
  function thermalAt(ds, doy) {
    const A = 1.15 * ds.climate.Ta, ph = OMEGA * (doy - ds.climate.peak);
    return { ac: A * Math.cos(ph), as: A * Math.sin(ph) };
  }
  function damStats(model, s) {
    // stresses are read away from the re-entrant heel/toe corners (singular points of a linear-elastic model)
    const Mh = model.mesh; let s1 = -Infinity, s3 = Infinity, heel = 0, best = Infinity;
    const B0 = model.P.xd(0) - model.P.xu(0), hx = model.P.xu(0) + 0.1 * B0, hy = 0.06 * model.P.H;
    for (let e = 0; e < Mh.ne; e++) {
      if (Mh.T[e][3] !== 1) continue;
      if (Mh.cy[e] > 0.05 * model.P.H && (!model.P.thermal || Mh.dskin[e] > 1.5)) { s1 = Math.max(s1, s.s1[e]); s3 = Math.min(s3, s.s3[e]); }
      const d = (Mh.cx[e] - hx) ** 2 + (Mh.cy[e] - hy) ** 2; if (d < best) { best = d; heel = s.sy[e]; }
    }
    const c = Mh.sensors.crest, a = Mh.sensors.anchor;
    return { s1: s1 / 1e6, s3: s3 / 1e6, heel: heel / 1e6, crest: (s.u[2 * c] - s.u[2 * a]) * 1000, crestV: s.u[2 * c + 1] * 1000 };
  }
  DT.damStats = damStats; DT.thermalAt = thermalAt;
  // simplified allowable stresses (MPa): tensile strength and admissible vertical stress at the heel
  DT.allow = P => (P.type === 'arch' || P.type === 'archgravity' ? { ft: 3.0, heel: 2.0 } : P.body === 'rcc' ? { ft: 1.5, heel: 0.1 } : { ft: 2.0, heel: 0.1 });
  DT.TABS.fem = (pane, dam, ds) => {
    const model = DT.getModel(dam), P = model.P, Mh = model.mesh, nom = model.nominal, S = ds.series, N = ds.N;
    let prm = Object.assign({}, ds.calib ? ds.calib.prm : nom), res = null;
    const v = { field: 'umag', scale: 1, mesh: false, Hw: S.H[N - 1], doy: Math.round(ds.time.doy[N - 1]), weight: P.thermal, hydro: true, thermal: P.thermal };
    const fields = Object.entries(DT.FIELDS).map(([k, f]) => `<option value="${k}">${f.label}</option>`).join('');
    const emb = !P.thermal;
    pane.innerHTML = `
      <div class="grid g-side">
        <div style="min-width:0">
          <div class="ctrls">
            <label class="ctrl">场变量 <select id="fe-f">${fields}</select></label>
            <label class="ctrl">变形放大 <input type="range" id="fe-sc" min="0" max="3" step="0.1" value="1"><output id="fe-sco">×1.0</output></label>
            <label class="ctrl"><input type="checkbox" id="fe-mesh"> 网格</label>
          </div>
          <div class="femwrap"><canvas id="fe-cv"></canvas><div class="femtag" id="fe-tag"></div><div class="cbar" id="fe-cb"></div></div>
          <div class="ctrls mt">
            <label class="ctrl">库水位 <input type="range" id="fe-hw" min="0" max="${P.H}" step="${(P.H / 200).toFixed(2)}" value="${v.Hw.toFixed(2)}"><output id="fe-hwo"></output></label>
            <label class="ctrl" ${emb ? 'style="display:none"' : ''}>季节（日序） <input type="range" id="fe-doy" min="1" max="365" step="1" value="${v.doy}"><output id="fe-doyo"></output></label>
            <label class="ctrl" title="${emb ? '土石坝自重需按分层填筑模拟，一次加载的结果没有意义，默认只显示蓄水增量' : ''}"><input type="checkbox" id="fe-w" ${emb ? '' : 'checked'}> 自重${emb ? '（分层施工，默认关闭）' : ''}</label>
            <label class="ctrl"><input type="checkbox" id="fe-h" checked> 水压</label>
            <label class="ctrl" ${emb ? 'style="display:none"' : ''}><input type="checkbox" id="fe-t" checked> 温度</label>
          </div>
        </div>
        <div style="min-width:0">
          <div class="card"><h3>材料参数（可调 / 可反演）</h3><div class="cap">拖动滑块会重新组装刚度矩阵并求解</div>
            <div class="param"><div class="ph"><span>坝体弹性模量 E<sub>d</sub></span><b id="pv-Ed"></b></div><input type="range" id="p-Ed" min="${(nom.Ed * 0.4).toFixed(3)}" max="${(nom.Ed * 1.5).toFixed(3)}" step="${(nom.Ed / 200).toFixed(4)}"></div>
            <div class="param"><div class="ph"><span>基岩变形模量 E<sub>f</sub></span><b id="pv-Ef"></b></div><input type="range" id="p-Ef" min="${(nom.Ef * 0.25).toFixed(2)}" max="${(nom.Ef * 2.2).toFixed(2)}" step="0.05"></div>
            <div class="param" ${emb ? 'style="display:none"' : ''}><div class="ph"><span>线膨胀系数 α</span><b id="pv-al"></b></div><input type="range" id="p-al" min="0" max="2.2" step="0.01"></div>
            <div class="ctrls" style="margin:4px 0 0"><button class="btn small" id="p-nom">名义值</button><button class="btn small" id="p-cal" ${ds.calib ? '' : 'disabled'}>反演值</button><button class="btn small primary" id="p-inv">▶ 自动反演</button></div>
          </div>
          <div class="card mt"><h3>计算结果</h3><div class="cap" id="fe-cap"></div><div id="fe-met"></div></div>
        </div>
      </div>
      <div class="grid g2 mt">
        <div class="card"><h3>参数反演（Nelder–Mead）</h3><div class="cap">目标函数 J = Σ (RMSE / σ) over PL1, PL2（训练期，混合模型）</div><div class="chart sm" id="fe-conv"></div><table class="tb" id="fe-ptab"></table></div>
        <div class="card"><h3>影响线：坝顶位移 – 库水位</h3><div class="cap">有限元（当前参数 / 名义参数）vs 实测数据中 HSTT 识别的水压分量</div><div class="chart" id="fe-inf" style="height:300px"></div></div>
      </div>`;
    const cv = sel(pane, '#fe-cv'), conv = DT.mkChart(sel(pane, '#fe-conv'), 'fem'), inf = DT.mkChart(sel(pane, '#fe-inf'), 'fem');
    const setSl = () => {
      sel(pane, '#p-Ed').value = prm.Ed; sel(pane, '#p-Ef').value = prm.Ef; sel(pane, '#p-al').value = prm.alpha;
      sel(pane, '#pv-Ed').textContent = (prm.Ed >= 1 ? prm.Ed.toFixed(2) : (prm.Ed * 1000).toFixed(0)) + (prm.Ed >= 1 ? ' GPa' : ' MPa');
      sel(pane, '#pv-Ef').textContent = prm.Ef.toFixed(2) + ' GPa'; sel(pane, '#pv-al').textContent = prm.alpha.toFixed(2) + '×10⁻⁵ /°C';
    };
    function solve() { res = model.analyze(prm, 16); draw(); influence(); }
    function draw() {
      const th = thermalAt(ds, v.doy);
      const s = model.state(res, { Hw: v.Hw, weight: v.weight, hydro: v.hydro, thermal: v.thermal && P.thermal, ac: th.ac, as: th.as });
      const r = DT.drawFEM(cv, model, s, { field: v.field, scale: v.scale, mesh: v.mesh, Hw: v.hydro ? v.Hw : 0 });
      const F = DT.FIELDS[v.field];
      sel(pane, '#fe-cb').innerHTML = `${F.label}（${F.unit}）<div class="bar" style="background:${DT.cmap.cssGrad(F.signed ? DT.cmap.DIV : DT.cmap.SEQ)}"></div><div class="ends"><span>${r.range[0].toFixed(F.unit === 'MPa' ? 2 : 1)}</span>${F.signed ? '<span>0</span>' : ''}<span>${r.range[1].toFixed(F.unit === 'MPa' ? 2 : 1)}</span></div>`;
      sel(pane, '#fe-tag').innerHTML = `${esc(P.label)}<br>平面应变 · CST 三角形单元 · 变形放大 ×${r.sc ? (r.sc).toFixed(0) : 0}`;
      sel(pane, '#fe-hwo').textContent = v.Hw.toFixed(1) + ' m'; sel(pane, '#fe-doyo').textContent = DT.fmtDate(Date.UTC(2026, 0, v.doy)).slice(5);
      const d = damStats(model, s), ft = DT.allow(P).ft, hz = DT.allow(P).heel;
      sel(pane, '#fe-cap').textContent = `网格 ${Mh.nn} 节点 · ${Mh.ne} 单元 · ${Mh.ndof} 自由度 · 半带宽 ${Mh.bw} · 求解 ${res.ms.toFixed(0)} ms`;
      const ok = (b) => `<span style="color:${b ? C.good : C.crit}">${b ? '✓' : '✗'}</span>`;
      sel(pane, '#fe-met').innerHTML = [
        ['坝顶水平位移（相对锚点）', `${fmt(d.crest, 2)} mm`],
        ['坝顶竖向位移', `${fmt(d.crestV, 2)} mm`],
        emb ? null : ['坝体内部最大拉应力 σ₁', `${fmt(d.s1, 2)} MPa ${ok(d.s1 < ft)} <small style="color:#6f7886">fₜ=${ft}</small>`],
        ['坝体最大压应力 σ₃', `${fmt(d.s3, 2)} MPa`],
        emb ? null : ['坝踵竖向应力 σ_y', `${fmt(d.heel, 2)} MPa ${ok(d.heel <= hz)} <small style="color:#6f7886">≤ ${hz}</small>`]
      ].filter(Boolean).map(([a, b]) => `<div class="metric"><span>${a}</span><b>${b}</b></div>`).join('');
    }
    function influence() {
      const hs = res.levels, cur = res.resp.crest.H, nres = ds._nomRes || (ds._nomRes = model.analyze(nom, 16)), nm = nres.resp.crest.H;
      const i0 = Math.max(0, hs.findIndex(h => h >= ds.Hmin * 0.92));
      const sh = (arr) => hs.map((h, i) => [h, arr[i] - DT.FEM.interpLevel(hs, arr, ds.Hmin)]).filter((p, i) => i >= i0 - 1);
      const sensor = 'PL1', m = M.runModel(ds, sensor, 'HSTT'), pts = [];
      let base = null; const Hmin = ds.Hmin;
      // align the statistical hydrostatic component at Hmin
      let bv = 0, bn = 0; for (let i = 0; i < N; i++) if (Math.abs(S.H[i] - Hmin) < 0.02 * P.H) { bv += m.comps.H[i]; bn++; }
      base = bn ? bv / bn : 0;
      for (let i = ds.from || 0; i < N; i += 4) pts.push([S.H[i], m.comps.H[i] - base]);
      inf.setOption(Object.assign(baseOpt({ grid: { left: 50, right: 14, top: 30, bottom: 34 } }), {
        legend: { top: 0, textStyle: { color: C.ink2, fontSize: 11 }, itemWidth: 14, itemHeight: 3 },
        tooltip: { trigger: 'item', formatter: p => `${p.seriesName}<br>H = ${p.value[0].toFixed(1)} m<br>δ = ${p.value[1].toFixed(2)} mm` },
        xAxis: Object.assign(valueAxis('库水位 H (m)'), { nameLocation: 'middle', nameGap: 22, min: Math.floor(ds.Hmin * 0.9), max: Math.ceil(P.H) }), yAxis: valueAxis('Δδ (mm)'),
        series: [
          { name: 'HSTT 水压分量（数据）', type: 'scatter', data: pts, symbolSize: 3, itemStyle: { color: C.meas, opacity: 0.45 } },
          { name: 'FEM 当前参数', type: 'line', data: sh(cur), symbol: 'circle', symbolSize: 5, lineStyle: { color: C.fem, width: 2 }, itemStyle: { color: C.fem } },
          { name: 'FEM 名义参数', type: 'line', data: sh(nm), symbol: 'none', lineStyle: { color: C.fem, width: 1.5, type: 'dashed', opacity: 0.6 }, itemStyle: { color: C.fem } }
        ]
      }), true);
    }
    function ptable(hist) {
      const tr = ds.truth && ds.truth.prm, cal = ds.calib && ds.calib.prm;
      const f = (x, k) => x == null ? '—' : k === 'Ed' && x < 1 ? (x * 1000).toFixed(0) + ' MPa' : k === 'alpha' ? x.toFixed(2) : x.toFixed(2) + ' GPa';
      const keys = [['Ed', '坝体 E'], ['Ef', '基岩 E'], ...(emb ? [] : [['alpha', 'α (×10⁻⁵)']])];
      sel(pane, '#fe-ptab').innerHTML = `<thead><tr><th>参数</th><th class="n">名义值</th><th class="n">反演值</th><th class="n">合成数据“真值”</th></tr></thead><tbody>${keys.map(([k, n]) => `<tr><td>${n}</td><td class="n">${f(nom[k], k)}</td><td class="n" style="color:${C.fem}">${f(cal && cal[k], k)}</td><td class="n">${f(tr && tr[k], k)}</td></tr>`).join('')}</tbody>`;
      if (hist && hist.length) conv.setOption(Object.assign(baseOpt({ grid: { left: 44, right: 14, top: 14, bottom: 26 } }), { tooltip: { trigger: 'axis' }, xAxis: Object.assign({ type: 'category', data: hist.map(h => h.it) }, DT.chartOpt.axisBase()), yAxis: Object.assign(valueAxis(''), { type: 'log' }), series: [{ name: 'J', type: 'line', data: hist.map(h => h.J), symbol: 'none', lineStyle: { color: C.fem, width: 2 }, areaStyle: { color: C.fem, opacity: 0.08 } }] }), true);
      else conv.setOption(Object.assign(baseOpt(), { title: { text: '点击“自动反演”', left: 'center', top: 'middle', textStyle: { color: C.ink3, fontSize: 12, fontWeight: 400 } }, xAxis: { show: false }, yAxis: { show: false }, series: [] }), true);
    }
    // controls
    sel(pane, '#fe-f').addEventListener('change', e => { v.field = e.target.value; draw(); });
    sel(pane, '#fe-sc').addEventListener('input', e => { v.scale = +e.target.value; sel(pane, '#fe-sco').textContent = '×' + v.scale.toFixed(1); draw(); });
    sel(pane, '#fe-mesh').addEventListener('change', e => { v.mesh = e.target.checked; draw(); });
    sel(pane, '#fe-hw').addEventListener('input', e => { v.Hw = +e.target.value; draw(); });
    sel(pane, '#fe-doy').addEventListener('input', e => { v.doy = +e.target.value; draw(); });
    [['#fe-w', 'weight'], ['#fe-h', 'hydro'], ['#fe-t', 'thermal']].forEach(([id, k]) => sel(pane, id).addEventListener('change', e => { v[k] = e.target.checked; draw(); }));
    let tmr = 0;
    const onParam = () => { prm = { Ed: +sel(pane, '#p-Ed').value, Ef: +sel(pane, '#p-Ef').value, alpha: emb ? 0 : +sel(pane, '#p-al').value }; setSl(); clearTimeout(tmr); tmr = setTimeout(solve, 60); };
    ['#p-Ed', '#p-Ef', '#p-al'].forEach(id => sel(pane, id).addEventListener('input', onParam));
    sel(pane, '#p-nom').onclick = () => { prm = Object.assign({}, nom); setSl(); solve(); };
    sel(pane, '#p-cal').onclick = () => { if (ds.calib) { prm = Object.assign({}, ds.calib.prm); setSl(); solve(); } };
    sel(pane, '#p-inv').onclick = () => {
      const b = sel(pane, '#p-inv'); b.disabled = true; b.innerHTML = '<span class="spin"></span> 反演中…';
      M.calibrate(ds, hist => { ptable(hist); const h = hist[hist.length - 1]; if (h) { prm = Object.assign({}, h.prm); setSl(); } }, c => {
        b.disabled = false; b.textContent = '▶ 重新反演'; sel(pane, '#p-cal').disabled = false; prm = Object.assign({}, c.prm); setSl(); solve(); ptable(c.hist);
        const tw = document.querySelector('#p-twin'); if (tw) tw.dataset.key = '';
      });
    };
    setSl(); ptable(ds.calib && ds.calib.hist);
    DT.onShow.fem = () => draw();
    DT.onResize = () => { if (DT.state.tab === 'fem' && res) draw(); };
    requestAnimationFrame(solve);
  };

  /* ===================================================== Twin ===================================================== */
  function ensureCalib(ds, box, done) {
    if (ds.calib) return done();
    box.innerHTML = `<div class="card"><h3><span class="spin"></span> 首次打开：有限元参数反演中…</h3><div class="cap">用训练期的 PL1/PL2 实测数据，以 Nelder–Mead 算法反演坝体与基岩模量、线膨胀系数（每次迭代都重新组装和求解有限元模型）</div><div class="chart sm" id="tw-prog"></div></div>`;
    const ch = echarts.init(box.querySelector('#tw-prog'));
    const plot = hist => { if (!ch.isDisposed()) ch.setOption(Object.assign(baseOpt(), { xAxis: Object.assign({ type: 'category', data: hist.map(h => h.it) }, DT.chartOpt.axisBase()), yAxis: Object.assign(valueAxis('J'), { type: 'log' }), series: [{ type: 'line', data: hist.map(h => h.J), symbol: 'none', lineStyle: { color: C.fem, width: 2 } }] }), true); };
    const fin = () => { ch.dispose(); const fp = document.querySelector('#p-fem'); if (fp) fp.dataset.key = ''; if (DT.state.cur === ds.dam) done(); };
    if (ds._calibWait) { ds._calibWait.push({ plot, fin }); return; }
    ds._calibWait = [{ plot, fin }];
    M.calibrate(ds, hist => ds._calibWait.forEach(w => w.plot(hist)), () => { const w = ds._calibWait; ds._calibWait = null; w.forEach(x => x.fin()); });
  }
  function discrepancy(ds, ml, hy) {
    const N = ds.N, d = Float64Array.from(ml, (v, i) => v - hy[i]);
    let m = 0, n = 0; for (let i = ds.from || 0; i < ds.split; i++) { m += d[i]; n++; } m /= n;
    let s = 0; for (let i = ds.from || 0; i < ds.split; i++) s += (d[i] - m) ** 2; s = Math.sqrt(s / n);
    const thr = Math.max(4 * s, 0.25);
    const ev = []; let st = -1;
    for (let i = ds.split; i <= N; i++) { const on = i < N && Math.abs(d[i] - m) > thr; if (on && st < 0) st = i; if (!on && st >= 0) { if (i - st >= 7) ev.push({ kind: 'discrepancy', level: 1, start: st, end: i - 1, peak: thr ? Math.abs(d[i - 1] - m) / s : 0 }); st = -1; } }
    return { d: Float64Array.from(d, v => v - m), thr, ev };
  }
  DT.TABS.twin = (pane, dam, ds) => {
    if (!respSensors(ds).includes('PL1')) { pane.innerHTML = '<div class="card">该坝无位移测点。</div>'; return; }
    ensureCalib(ds, pane, () => renderTwin(pane, dam, ds));
  };
  function renderTwin(pane, dam, ds) {
    const T = ds.time, N = ds.N, S = ds.series;
    let sensor = 'PL1', kind = 'HSTT';
    const code = (ds.screen || M.screen(ds)).code, ST = STATUS[code];
    const resp = respSensors(ds);
    if (!ds._orig) { ds._orig = {}; ds.sensors.forEach(k => { ds._orig[k] = Float64Array.from(S[k]); }); ds._origAn = ds.anomalies.slice(); }
    pane.innerHTML = `
      <div class="status" style="border-color:${ST.c}55"><div class="ico" style="background:${ST.c}22;color:${ST.c};font-size:20px">${ST.icon}</div><div><b style="color:${ST.c}">综合状态：${ST.t}</b><div class="t">${esc(DT.summary(ds))}</div></div></div>
      <div class="ctrls mt">
        <label class="ctrl">位移测点 <select id="tw-s"><option value="PL1">${esc(DT.Sim.sensorName(dam, 'PL1'))}</option><option value="PL2">${esc(DT.Sim.sensorName(dam, 'PL2'))}</option></select></label>
        <span class="ctrl">数据驱动模型</span>${segm('tw-k', [['HST', 'HST'], ['HSTT', 'HSTT'], ['GBRT', 'GBRT'], ['MLP', 'MLP']], kind)}
        <span class="note" id="tw-info"></span>
      </div>
      <div class="card"><h3>实测 vs 机器学习 vs 有限元混合模型</h3><div class="cap">有限元混合模型 = 反演参数下的 FEM 可逆响应（水压 + 温度）+ 统计时效项。两类模型相互独立，结论一致才可信。</div>
        <div class="legendrow"><span><i class="sw dotm" style="background:${C.meas}"></i>实测</span><span><i class="sw" style="background:${C.ml}"></i>数据驱动模型</span><span><i class="sw band" style="background:${C.ml}"></i>95% 区间</span><span><i class="sw" style="background:${C.fem}"></i>有限元混合模型</span><span><i class="sw band" style="background:${C.crit}"></i>告警事件</span></div>
        <div class="chart lg" id="tw-main"></div></div>
      <div class="grid g2 mt">
        <div class="card"><h3>残差与 EWMA 漂移检测</h3><div class="cap">点：数据模型残差；粗线：EWMA(λ=0.05)；虚线：EWMA 控制限</div><div class="chart sm" id="tw-res"></div></div>
        <div class="card"><h3>模型分歧：数据模型 − 有限元</h3><div class="cap">两模型在训练期一致；监测期若持续偏离 ±阈值，说明结构行为或输入数据超出了已验证的范围</div><div class="chart sm" id="tw-dis"></div></div>
      </div>
      <div class="grid g-side mt">
        <div class="card"><div class="flexsp"><h3>告警事件（全部测点 · 监测期）</h3><span class="note">点击一行可在图中定位</span></div><div style="overflow:auto;max-height:340px"><table class="tb" id="tw-ev"></table></div></div>
        <div class="card"><h3>异常注入测试</h3><div class="cap">往监测期数据里人为加入异常，检验检测链路能否发现</div>
          <label class="ctrl" style="margin-bottom:8px">测点 <select id="in-s">${resp.map(k => `<option value="${k}">${esc(DT.Sim.sensorName(dam, k))}</option>`).join('')}</select></label>
          <label class="ctrl" style="margin-bottom:8px">类型 <select id="in-k"><option value="drift">渐进漂移</option><option value="step">阶跃突变</option><option value="spike">孤立尖峰</option><option value="stuck">传感器卡死</option></select></label>
          <label class="ctrl" style="margin-bottom:8px">起始日 <input type="date" id="in-d" min="${T.iso[ds.split]}" max="${T.iso[N - 15]}" value="${T.iso[N - 100]}"></label>
          <label class="ctrl" style="margin-bottom:10px">幅度 <input type="range" id="in-m" min="1" max="12" step="0.5" value="5"><output id="in-mo">5σ</output></label>
          <div class="ctrls"><button class="btn small primary" id="in-go">注入并重新检测</button><button class="btn small" id="in-rs">恢复原始数据</button></div>
          <div class="note" id="in-note"></div></div>
      </div>`;
    const ch = { main: DT.mkChart(sel(pane, '#tw-main'), 'twin'), res: DT.mkChart(sel(pane, '#tw-res'), 'twin'), dis: DT.mkChart(sel(pane, '#tw-dis'), 'twin') };
    echarts.connect([ch.main, ch.res, ch.dis]);
    function render() {
      sel(pane, '#tw-info').innerHTML = '<span class="spin"></span>';
      later(() => {
        const m = M.runModel(ds, sensor, kind), y = S[sensor], sg = m.sigma, unit = 'mm';
        const hy = M.femHybrid(ds, ds.calib.res, sensor === 'PL1' ? 'crest' : 'mid');
        const det = M.detect(ds, sensor, m.pred, sg), dis = discrepancy(ds, m.pred, hy.pred);
        sel(pane, '#tw-info').textContent = `σ = ${sg.toFixed(2)} mm · FEM 混合模型 RMSE(训练) = ${hy.rmse.toFixed(2)} mm`;
        const evs = det.events.concat(dis.ev.map(e => Object.assign({ sensor }, e)));
        const o = DT.chartOpt.timeOption({ zoom: true, unit, yname: unit });
        o.series.push(...DT.bandSeries('95%', DT.zip(T.ms, Float64Array.from(m.pred, v => v - 1.96 * sg)), DT.zip(T.ms, Float64Array.from(m.pred, v => v + 1.96 * sg)), C.ml, 'b'));
        o.series.push(DT.dotSeries('实测', DT.zip(T.ms, y), C.meas));
        o.series.push(DT.lineSeries(kind, DT.zip(T.ms, m.pred), C.ml, { lineStyle: { width: 1.6, color: C.ml } }));
        o.series.push(DT.lineSeries('FEM 混合', DT.zip(T.ms, hy.pred), C.fem, { lineStyle: { width: 1.6, color: C.fem }, markArea: { silent: true, data: [[{ xAxis: T.ms[ds.split], itemStyle: { color: 'rgba(255,255,255,0.035)' } }, { xAxis: T.ms[N - 1] }]].concat(evs.filter(e => e.level >= 2 && e.kind !== 'discrepancy').map(e => [{ xAxis: T.ms[e.start], itemStyle: { color: e.level === 3 ? 'rgba(152,135,239,0.18)' : 'rgba(220,60,61,0.18)' } }, { xAxis: T.ms[Math.min(N - 1, e.end + 1)] }])) } }));
        ch.main.setOption(o, true);
        const ro = DT.chartOpt.timeOption({ unit });
        const lim = (v2, c) => ({ yAxis: v2, lineStyle: { color: c, type: 'dashed', width: 1 }, label: { show: false } });
        ro.series.push(DT.dotSeries('残差', DT.zip(T.ms, det.r), C.ml, { itemStyle: { color: C.ml, opacity: 0.4 }, markLine: { silent: true, symbol: 'none', data: [lim(3 * sg, C.crit), lim(-3 * sg, C.crit)] } }));
        ro.series.push(DT.lineSeries('EWMA', DT.zip(T.ms, det.z), C.warn, { lineStyle: { width: 2, color: C.warn }, markLine: { silent: true, symbol: 'none', data: [lim(det.Le, C.warn), lim(-det.Le, C.warn)] } }));
        ch.res.setOption(ro, true);
        const dov = DT.chartOpt.timeOption({ unit });
        dov.series.push(DT.lineSeries('数据模型 − FEM', DT.zip(T.ms, dis.d), C.s3, { lineStyle: { width: 1.4, color: C.s3 }, areaStyle: { color: C.s3, opacity: 0.08 }, markLine: { silent: true, symbol: 'none', data: [lim(dis.thr, C.warn), lim(-dis.thr, C.warn)] } }));
        ch.dis.setOption(dov, true);
        // event table: screening of all sensors (+ current twin events for selected sensor)
        const all = (ds.screen ? ds.screen.events.filter(e => e.sensor !== sensor) : []).concat(evs).sort((a, b) => b.end - a.end);
        sel(pane, '#tw-ev').innerHTML = '<thead><tr><th>级别</th><th>测点</th><th>类型</th><th>起止</th><th class="n">峰值</th></tr></thead><tbody>' +
          (all.length ? all.map((e, i) => `<tr data-i="${i}" style="cursor:pointer"><td>${SEV(e.level)}</td><td>${esc(DT.Sim.sensorName(dam, e.sensor))}</td><td>${KIND[e.kind] || e.kind}</td><td class="tnum">${T.iso[e.start].slice(2)} → ${T.iso[e.end].slice(2)}</td><td class="n">${e.peak ? e.peak.toFixed(1) + 'σ' : '—'}</td></tr>`).join('') : '<tr><td colspan="5" style="color:#0aac23">✓ 监测期无告警事件</td></tr>') + '</tbody>' +
          (ds.anomalies.length ? `<tfoot><tr><td colspan="5" class="note" style="padding-top:10px">已注入的模拟异常（真值）：${ds.anomalies.map(a => `${esc(DT.Sim.sensorName(dam, a.sensor))} @ ${T.iso[a.start]} — ${esc(a.label)}`).join('；')}</td></tr></tfoot>` : '');
        sel(pane, '#tw-ev').querySelectorAll('tbody tr[data-i]').forEach(tr => tr.addEventListener('click', () => {
          const e = all[+tr.dataset.i]; if (e.sensor === 'PL1' || e.sensor === 'PL2') { if (e.sensor !== sensor) { sensor = e.sensor; sel(pane, '#tw-s').value = sensor; render(); return; } }
          ch.main.dispatchAction({ type: 'dataZoom', startValue: T.ms[Math.max(0, e.start - 90)], endValue: T.ms[Math.min(N - 1, e.end + 60)] });
        }));
      });
    }
    sel(pane, '#tw-s').addEventListener('change', e => { sensor = e.target.value; render(); });
    bindSegm(sel(pane, '#tw-k'), v => { kind = v; render(); });
    sel(pane, '#in-m').addEventListener('input', e => { sel(pane, '#in-mo').textContent = e.target.value + 'σ'; });
    sel(pane, '#in-go').addEventListener('click', () => {
      const k = sel(pane, '#in-s').value, t0 = T.iso.indexOf(sel(pane, '#in-d').value), mag = +sel(pane, '#in-m').value, ty = sel(pane, '#in-k').value;
      if (t0 < ds.split) return;
      const sg = M.runModel(ds, k, 'HSTT').sigma, a = S[k];
      if (ty === 'drift') for (let i = t0; i < N; i++) a[i] += mag * sg * Math.min(1.5, (i - t0) / 90);
      if (ty === 'step') for (let i = t0; i < N; i++) a[i] += mag * sg;
      if (ty === 'spike') { a[t0] += mag * sg; if (t0 + 9 < N) a[t0 + 9] -= mag * sg; }
      if (ty === 'stuck') for (let i = t0; i < Math.min(N, t0 + 20); i++) a[i] = a[t0];
      ds.anomalies.push({ sensor: k, kind: ty, start: t0, label: '用户注入：' + sel(pane, '#in-k').selectedOptions[0].text + ' ' + mag + 'σ' });
      const calib = ds.calib; DT.resetDS(ds); ds.calib = calib; M.screen(ds); DT.refreshAll();
    });
    sel(pane, '#in-rs').addEventListener('click', () => {
      ds.sensors.forEach(k => { if (ds._orig[k]) S[k].set(ds._orig[k]); }); ds.anomalies = ds._origAn.slice();
      const calib = ds.calib; DT.resetDS(ds); ds.calib = calib; M.screen(ds); DT.refreshAll();
    });
    render();
  }

  /* ===================================================== Scenario ===================================================== */
  function buildScenario(ds, o) {
    const N = ds.N, Mf = Math.round(o.months * 30.44), L = N + Mf, H = ds.dam.height, T = ds.time, S = ds.series;
    const DAY = 86400000, ms = new Float64Array(L), doy = new Float64Array(L), theta = new Float64Array(L);
    for (let i = 0; i < L; i++) { ms[i] = i < N ? T.ms[i] : T.ms[N - 1] + (i - N + 1) * DAY; const d = new Date(ms[i]); doy[i] = (ms[i] - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY + 1; theta[i] = i / 365.25; }
    // reservoir climatology from the last 3 years
    const clim = new Float64Array(367), cn = new Float64Array(367);
    for (let i = N - 1096; i < N; i++) { const d = Math.round(doy[i]); clim[d] += S.H[i]; cn[d]++; }
    for (let d = 1; d <= 366; d++) clim[d] = cn[d] ? clim[d] / cn[d] : clim[d - 1];
    const Hf = new Float64Array(L), H0 = S.H[N - 1];
    for (let i = 0; i < L; i++) {
      if (i < N) { Hf[i] = S.H[i]; continue; }
      const t = i - N, c = clim[Math.round(doy[i])], blend = Math.min(1, t / 30);
      let h = H0 * (1 - blend) + c * blend;
      if (o.sc === 'high') h = h + (0.99 * H - h) * Math.min(1, t / 25);
      if (o.sc === 'drawdown') { const tgt = 0.5 * H; h = t < 45 ? H0 + (tgt - H0) * t / 45 : t < 135 ? tgt : t < 255 ? tgt + (c - tgt) * (t - 135) / 120 : c; }
      if (o.sc === 'flood') { const w = t >= 50 && t < 80 ? 1 : t >= 35 && t < 50 ? (t - 35) / 15 : t >= 80 && t < 110 ? 1 - (t - 80) / 30 : 0; h = h + (1.0 * H - h) * w; }
      Hf[i] = Math.min(H, Math.max(0.05 * H, h + o.dH * Math.min(1, t / 30)));
    }
    const hm = ds.climate.harm, Tf = new Float64Array(L), anomT = new Float64Array(L);
    const hw0 = N + Math.round(o.hwMonth * 30.44);
    for (let i = 0; i < L; i++) {
      if (i < N) { Tf[i] = S.Tair[i]; continue; }
      const w = i >= hw0 && i < hw0 + 30 ? Math.sin(Math.PI * (i - hw0) / 30) ** 0.5 : 0;
      anomT[i] = o.dT * w;
      Tf[i] = hm.m + hm.a * Math.cos(OMEGA * i) + hm.b * Math.sin(OMEGA * i) + anomT[i];
    }
    let Tcf = null;
    if (S.Tc) { // harmonic model of the concrete thermometer
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
      for (let i = 0; i < N; i++) { const x = [1, Math.cos(OMEGA * i), Math.sin(OMEGA * i)]; for (let p = 0; p < 3; p++) { b[p] += x[p] * S.Tc[i]; for (let q = 0; q < 3; q++) A[p][q] += x[p] * x[q]; } }
      const c = DT.LA.solveSPD(A, b), a30 = DT.Sim.trailingMA(anomT, 30);
      Tcf = Float64Array.from({ length: L }, (_, i) => (i < N ? S.Tc[i] : c[0] + c[1] * Math.cos(OMEGA * i) + c[2] * Math.sin(OMEGA * i) + 0.35 * a30[i]));
    }
    const ext = (a) => { const o2 = new Float64Array(L).fill(NaN); if (a) o2.set(a); return o2; };
    const pds = { dam: ds.dam, N: L, time: { ms, doy, theta }, split: ds.split, from: ds.from, climate: ds.climate, Hmin: ds.Hmin,
      series: { H: Hf, Tair: Tf, Tc: Tcf, RAIN: S.RAIN ? ext(S.RAIN).fill(0, N) : null, PL1: ext(S.PL1), PL2: ext(S.PL2) } };
    if (!pds.series.Tc) delete pds.series.Tc;
    if (!pds.series.RAIN) delete pds.series.RAIN;
    return pds;
  }
  DT.TABS.scen = (pane, dam, ds) => {
    if (!respSensors(ds).includes('PL1')) { pane.innerHTML = '<div class="card">该坝无位移测点。</div>'; return; }
    ensureCalib(ds, pane, () => renderScen(pane, dam, ds));
  };
  function renderScen(pane, dam, ds) {
    const model = DT.getModel(dam), P = model.P, N = ds.N, emb = !P.thermal;
    const o = { sc: 'normal', months: 24, dH: 0, dT: 0, hwMonth: 7, deg: 0 };
    pane.innerHTML = `
      <div class="card"><h3>情景设定</h3><div class="cap">从最新一次读数（${ds.time.iso[N - 1]}）起向后预测：数据模型外推历史规律，有限元模型按物理规律计算（可以考虑材料劣化）</div>
        <div class="ctrls" style="margin:6px 0 0">
          <label class="ctrl">水位情景 <select id="sc-sc"><option value="normal">正常调度（近 3 年平均）</option><option value="high">持续高水位（0.99 H）</option><option value="flood">洪水：短时满库至坝顶</option><option value="drawdown">快速放空至 0.5 H</option></select></label>
          <label class="ctrl">预测期 <select id="sc-m"><option value="12">12 个月</option><option value="24" selected>24 个月</option><option value="36">36 个月</option></select></label>
          <label class="ctrl">水位偏移 <input type="range" id="sc-dh" min="${(-0.15 * P.H).toFixed(1)}" max="${(0.1 * P.H).toFixed(1)}" step="0.5" value="0"><output id="sc-dho">0 m</output></label>
          <label class="ctrl" ${emb ? 'style="display:none"' : ''}>极端气温 <input type="range" id="sc-dt" min="-15" max="15" step="1" value="0"><output id="sc-dto">0 °C</output></label>
          <label class="ctrl" ${emb ? 'style="display:none"' : ''}>发生于第 <input type="number" id="sc-hm" min="0" max="11" value="7" style="width:52px"> 个月</label>
          <label class="ctrl">坝体刚度退化 <input type="range" id="sc-deg" min="0" max="40" step="1" value="0"><output id="sc-dego">0%</output></label>
        </div></div>
      <div class="grid g4 mt" id="sc-tiles"></div>
      <div class="grid g-side mt">
        <div style="min-width:0">
          <div class="card"><h3>库水位情景</h3><div class="chart xs" id="sc-h"></div></div>
          <div class="card mt"><h3>${esc(DT.Sim.sensorName(dam, 'PL1'))} · 预测</h3><div class="cap">警戒值 = 历史包络 ± 3σ；设计限值 = FEM 在坝顶水位与最不利温度组合下的计算值 + 15% 历史变幅</div>
            <div class="legendrow"><span><i class="sw dotm" style="background:${C.meas}"></i>历史实测</span><span><i class="sw" style="background:${C.ml}"></i>HSTT 外推</span><span><i class="sw band" style="background:${C.ml}"></i>95% 区间</span><span><i class="sw" style="background:${C.fem}"></i>FEM 混合模型（含退化）</span><span><i class="sw" style="background:${C.warn}"></i>警戒值</span><span><i class="sw" style="background:${C.crit}"></i>设计限值</span></div>
            <div class="chart lg" id="sc-p"></div></div>
        </div>
        <div style="min-width:0">
          <div class="card"><h3>最不利时刻 · 有限元应力</h3><div class="cap" id="sc-wc"></div><div class="femwrap small"><canvas id="sc-cv" style="height:280px"></canvas></div><div class="cbar" id="sc-cb" style="position:static;width:auto;margin-top:8px"></div></div>
          <div class="verdict mt" id="sc-v"></div>
        </div>
      </div>`;
    const chH = DT.mkChart(sel(pane, '#sc-h'), 'scen'), chP = DT.mkChart(sel(pane, '#sc-p'), 'scen');
    echarts.connect([chH, chP]);
    let tmr = 0;
    const kick = () => { clearTimeout(tmr); tmr = setTimeout(run, 80); };
    function run() {
      const pds = buildScenario(ds, o), L = pds.N, T = pds.time;
      const m = M.runModel(ds, 'PL1', 'HSTT'), sg = m.sigma;
      const F = M.features(pds), cols = M.columns(F, 'HSTT');
      const mlF = M.predictLinear(m.fit, cols, 0);
      const hyC = M.femHybrid(pds, ds.calib.res, 'crest');
      let fem = hyC.pred, resDeg = ds.calib.res;
      if (o.deg > 0) {
        resDeg = model.analyze(Object.assign({}, ds.calib.prm, { Ed: ds.calib.prm.Ed * (1 - o.deg / 100) }), 16);
        const dd = model.series(resDeg, 'crest', hyC.Heff, hyC.th.ac, hyC.th.as, 0), dc = hyC.fem;
        fem = Float64Array.from(fem, (v, i) => (i < N ? v : v + (dd[i] - dc[i]) * (i - N) / (L - N)));
      }
      // thresholds
      let hmx = -Infinity, hmn = Infinity; for (let i = 0; i < N; i++) { const v = ds.series.PL1[i]; if (!isNaN(v)) { hmx = Math.max(hmx, v); hmn = Math.min(hmn, v); } }
      const warnHi = hmx + 3 * sg, warnLo = hmn - 3 * sg;
      const r = ds.calib.res.resp.crest, A = 1.15 * ds.climate.Ta, thAmp = A * Math.hypot(r.C, r.S);
      const c = hyC.c, th = T.theta[N - 1], tim = c[0] + c[1] * th + c[2] * Math.log(1 + th);
      const dHi = tim + DT.FEM.interpLevel(ds.calib.res.levels, r.H, P.H) + thAmp + 0.15 * (hmx - hmn);
      const dLo = Math.min(warnLo, tim + DT.FEM.interpLevel(ds.calib.res.levels, r.H, ds.Hmin * 0.8) - thAmp - 0.15 * (hmx - hmn));
      // worst time (FEM)
      let wi = N, wv = -Infinity, mlMax = -Infinity, cross = null, crossD = null;
      for (let i = N; i < L; i++) {
        if (Math.abs(fem[i]) > wv) { wv = Math.abs(fem[i]); wi = i; }
        mlMax = Math.max(mlMax, mlF[i]);
        if (cross == null && (fem[i] > warnHi || fem[i] < warnLo || mlF[i] > warnHi || mlF[i] < warnLo)) cross = i;
        if (crossD == null && (fem[i] > dHi || fem[i] < dLo)) crossD = i;
      }
      let femMax = -Infinity; for (let i = N; i < L; i++) femMax = Math.max(femMax, fem[i]);
      let divMax = 0; for (let i = N; i < L; i++) divMax = Math.max(divMax, Math.abs(fem[i] - mlF[i]));
      // charts
      const i0 = N - 730, zipF = (a) => { const out = []; for (let i = i0; i < L; i++) out.push([T.ms[i], a[i]]); return out; };
      const ho = DT.chartOpt.timeOption({ unit: 'm', grid: { top: 14 } });
      ho.series.push(DT.lineSeries('库水位', zipF(pds.series.H), '#6aabf1', { lineStyle: { width: 1.6, color: '#6aabf1' }, areaStyle: { color: '#338ced', opacity: 0.08 }, markLine: { silent: true, symbol: 'none', data: [{ yAxis: P.H, lineStyle: { color: C.crit, type: 'dashed' }, label: { formatter: '坝顶', color: C.crit, fontSize: 10, position: 'insideEndTop' } }, { xAxis: T.ms[N - 1], lineStyle: { color: '#6f7886', type: 'dashed' }, label: { formatter: '今天', color: C.ink3, fontSize: 10 } }] } }));
      ho.yAxis.max = Math.ceil(P.H * 1.02);
      chH.setOption(ho, true);
      const po = DT.chartOpt.timeOption({ zoom: true, unit: 'mm', yname: 'mm' });
      const lo = [], hi = []; for (let i = N; i < L; i++) { lo.push([T.ms[i], mlF[i] - 1.96 * sg * (1 + (i - N) / 730)]); hi.push([T.ms[i], mlF[i] + 1.96 * sg * (1 + (i - N) / 730)]); }
      po.series.push(...DT.bandSeries('95%', lo, hi, C.ml, 'b'));
      const meas = []; for (let i = i0; i < N; i++) meas.push([T.ms[i], ds.series.PL1[i]]);
      po.series.push(DT.dotSeries('实测', meas, C.meas, { symbolSize: 3.5 }));
      const mlS = [], feS = []; for (let i = N - 1; i < L; i++) { mlS.push([T.ms[i], mlF[i]]); feS.push([T.ms[i], fem[i]]); }
      const hl = (v, col, n) => ({ yAxis: v, lineStyle: { color: col, type: 'dashed', width: 1.2 }, label: { formatter: n, color: col, fontSize: 10, position: 'insideStartTop' } });
      po.series.push(DT.lineSeries('HSTT 外推', mlS, C.ml));
      po.series.push(DT.lineSeries('FEM 混合', feS, C.fem, { markLine: { silent: true, symbol: 'none', data: [hl(warnHi, C.warn, '警戒值'), hl(warnLo, C.warn, '警戒值'), hl(dHi, C.crit, '设计限值'), hl(dLo, C.crit, '设计限值')] }, markArea: { silent: true, itemStyle: { color: 'rgba(255,255,255,0.03)' }, label: { color: C.ink3, fontSize: 11 }, data: [[{ xAxis: T.ms[N - 1], name: '预测期' }, { xAxis: T.ms[L - 1] }]] } }));
      let ymn = Math.min(warnLo, dLo), ymx = Math.max(warnHi, dHi);
      for (let i = i0; i < L; i++) { const a = [ds.series.PL1[i], mlF[i], fem[i]]; for (const v2 of a) if (v2 != null && !isNaN(v2)) { ymn = Math.min(ymn, v2); ymx = Math.max(ymx, v2); } }
      const pad = 0.06 * (ymx - ymn); po.yAxis.min = Math.floor(ymn - pad); po.yAxis.max = Math.ceil(ymx + pad);
      chP.setOption(po, true);
      // FEM worst state
      const HwW = pds.series.H[wi], acW = hyC.th.ac[wi], asW = hyC.th.as[wi];
      const sW = model.state(resDeg, { Hw: HwW, weight: !emb, hydro: true, thermal: P.thermal, ac: acW, as: asW });
      const ds2 = DT.damStats(model, sW), ft = DT.allow(P).ft, hz = DT.allow(P).heel;
      const rr = DT.drawFEM(sel(pane, '#sc-cv'), model, sW, { field: emb ? 'umag' : 's1', scale: 1, Hw: HwW, sensors: false });
      const Fd = DT.FIELDS[emb ? 'umag' : 's1'];
      sel(pane, '#sc-cb').innerHTML = `${Fd.label}<div class="bar" style="background:${DT.cmap.cssGrad(Fd.signed ? DT.cmap.DIV : DT.cmap.SEQ)}"></div><div class="ends"><span>${rr.range[0].toFixed(2)}</span><span>${rr.range[1].toFixed(2)}</span></div>`;
      sel(pane, '#sc-wc').textContent = `${DT.fmtDate(T.ms[wi])} · H = ${HwW.toFixed(1)} m · 表面温度距平 ${(acW).toFixed(1)} °C${o.deg ? ' · E 退化 ' + o.deg + '%' : ''}`;
      const tile = (lab, val, sub, col) => `<div class="card tile"><div class="lab">${lab}</div><div class="val tnum" style="${col ? 'color:' + col : ''}">${val}</div><div class="dl">${sub}</div></div>`;
      const marginW = Math.min(warnHi - Math.max(femMax, mlMax), 1e9);
      sel(pane, '#sc-tiles').innerHTML =
        tile('预测最大坝顶位移 (FEM)', fmt(femMax, 1) + '<small>mm</small>', `HSTT：${fmt(mlMax, 1)} mm`) +
        tile('距警戒值裕度', fmt(marginW, 1) + '<small>mm</small>', cross != null ? `<span style="color:${C.warn}">! 预计 ${DT.fmtDate(T.ms[cross])} 越限</span>` : '预测期内不越限', marginW < 0 ? C.warn : null) +
        (emb ? tile('蓄水引起坝顶竖向位移', fmt(ds2.crestV, 1) + '<small>mm</small>', '向上为正 · 土石坝以变形与渗流控制（不含施工期自重）') : tile('最不利内部拉应力 σ₁', fmt(ds2.s1, 2) + '<small>MPa</small>', `允许 fₜ = ${ft} MPa · 坝踵 σ_y = ${fmt(ds2.heel, 2)}`, ds2.s1 > ft ? C.crit : null)) +
        tile('模型分歧 max|FEM − HSTT|', fmt(divMax, 1) + '<small>mm</small>', divMax > 4 * sg ? '<span style="color:#fbb315">! 物理模型与经验模型分歧</span>' : '两种模型一致', divMax > 4 * sg ? C.warn : null);
      // verdict
      const msgs = [];
      let lvl = 'ok';
      if (crossD != null) { lvl = 'alarm'; msgs.push(`有限元预测 ${DT.fmtDate(T.ms[crossD])} 超过设计限值：建议启动应急预案、降低库水位并加密观测。`); }
      else if (cross != null) { lvl = 'warn'; msgs.push(`预测位移将超出历史包络（警戒值），预计日期 ${DT.fmtDate(T.ms[cross])}：建议加密观测频次并复核运行调度。`); }
      if (!emb && ds2.s1 > ft) { lvl = 'alarm'; msgs.push(`最不利时刻坝体最大拉应力 ${ds2.s1.toFixed(2)} MPa 超过抗拉强度 ${ft} MPa，可能开裂。`); }
      if (!emb && ds2.heel > hz) { if (lvl === 'ok') lvl = 'warn'; msgs.push(`坝踵出现竖向拉应力 ${ds2.heel.toFixed(2)} MPa，需关注坝踵开裂和扬压力上升。`); }
      if (divMax > 4 * sg) { if (lvl === 'ok') lvl = 'warn'; msgs.push(`FEM 与 HSTT 最大相差 ${divMax.toFixed(1)} mm（> 4σ）：${o.deg ? '刚度退化只有物理模型能反映，数据模型仍按历史规律外推。' : '情景超出了数据模型的训练范围（外推），应以物理模型为准。'}`); }
      if (!msgs.length) msgs.push('在该情景下，两种模型都预测结构响应位于历史包络内，应力满足控制标准。');
      const SS = STATUS[lvl];
      sel(pane, '#sc-v').style.borderColor = SS.c + '88'; sel(pane, '#sc-v').style.background = SS.c + '12';
      sel(pane, '#sc-v').innerHTML = `<b style="color:${SS.c}">${SS.icon} 情景评估：${lvl === 'ok' ? '安全' : lvl === 'warn' ? '需关注' : '危险'}</b><ul style="margin:6px 0 0;padding-left:18px">${msgs.map(m2 => `<li>${esc(m2)}</li>`).join('')}</ul><div class="note" style="margin-top:6px">基于简化 2D 模型与模拟数据，仅作方法演示。</div>`;
    }
    const bind = (id, key, fmtO, num) => sel(pane, id).addEventListener('input', e => { o[key] = num === false ? e.target.value : +e.target.value; if (fmtO) sel(pane, fmtO[0]).textContent = fmtO[1](o[key]); kick(); });
    bind('#sc-sc', 'sc', null, false); bind('#sc-m', 'months');
    bind('#sc-dh', 'dH', ['#sc-dho', v => (v > 0 ? '+' : '') + v + ' m']);
    bind('#sc-dt', 'dT', ['#sc-dto', v => (v > 0 ? '+' : '') + v + ' °C']);
    bind('#sc-hm', 'hwMonth');
    bind('#sc-deg', 'deg', ['#sc-dego', v => v + '%']);
    sel(pane, '#sc-sc').addEventListener('change', e => { o.sc = e.target.value; kick(); });
    sel(pane, '#sc-m').addEventListener('change', e => { o.months = +e.target.value; kick(); });
    DT.onResize = () => { if (DT.state.tab === 'scen') kick(); };
    later(run);
  }
})(window.DT = window.DT || {});
