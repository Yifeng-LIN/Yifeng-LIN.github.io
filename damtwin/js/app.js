/* DamTwin — application shell: map, dam list, drawer, overview & sensor tabs */
(function (DT) {
  'use strict';
  const $ = s => document.querySelector(s);
  const C = DT.C, STATUS = DT.STATUS;
  const st = DT.state = { ds: {}, cur: null, tab: 'ov', charts: {}, filter: { group: 'all', status: 'all', q: '' }, markers: {}, done: 0 };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  DT.esc = esc;
  const fmt = (v, d) => (v == null || isNaN(v) ? '—' : (+v).toLocaleString('zh-CN', { minimumFractionDigits: d == null ? 1 : d, maximumFractionDigits: d == null ? 1 : d }));
  DT.fmt = fmt;

  DT.getDS = dam => st.ds[dam.id] || (st.ds[dam.id] = DT.Sim.generate(dam));
  DT.resetDS = ds => { ds._cache = {}; ds._feat = null; ds.calib = null; ds.screen = null; ds.ver = (ds.ver || 0) + 1; };
  DT.statusOf = dam => { const ds = st.ds[dam.id]; return ds && ds.screen ? ds.screen.code : 'pend'; };

  /* ---------- chart registry ---------- */
  DT.mkChart = (el, pane) => {
    const c = echarts.init(el, null, { renderer: 'canvas' });
    (st.charts[pane] = st.charts[pane] || []).push(c);
    return c;
  };
  DT.disposePane = pane => { (st.charts[pane] || []).forEach(c => c.dispose()); st.charts[pane] = []; };
  window.addEventListener('resize', () => { Object.values(st.charts).flat().forEach(c => c.resize()); if (DT.onResize) DT.onResize(); });

  /* ---------- map ---------- */
  const map = L.map('map', { zoomControl: false, worldCopyJump: true, minZoom: 2, zoomSnap: 0.25 }).setView([18, 25], 2.5);
  DT.map = map;
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  const dark = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { attribution: '&copy; OpenStreetMap contributors &copy; CARTO', subdomains: 'abcd', maxZoom: 19 });
  const sat = L.layerGroup([
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics', maxZoom: 19 }),
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png', { subdomains: 'abcd', maxZoom: 19, pane: 'shadowPane' })
  ]);
  dark.addTo(map);
  let base = 'dark';
  L.control.layers({ '暗色地图': dark, '卫星影像': sat }, null, { position: 'topright' }).addTo(map);
  map.on('baselayerchange', e => { base = e.layer === sat ? 'sat' : 'dark'; });
  const setBase = b => { if (b === base) return; if (b === 'sat') { map.removeLayer(dark); sat.addTo(map); } else { map.removeLayer(sat); dark.addTo(map); } base = b; };
  const legend = L.control({ position: 'bottomleft' });
  legend.onAdd = () => {
    const d = L.DomUtil.create('div', 'legend');
    d.innerHTML = ['ok', 'warn', 'alarm', 'fault', 'hist'].map(k => `<div class="row"><span class="dot" style="background:${STATUS[k].c}"></span>${STATUS[k].icon} ${STATUS[k].t}</div>`).join('') +
      '<div class="row" style="margin-top:4px;border-top:1px solid rgba(255,255,255,.1);padding-top:4px"><span class="shape tb" style="background:#a3acb9;width:10px;height:10px;box-shadow:0 0 0 2px #f6e7b9"></span>Tractebel / Coyne et Bellier</div><div class="row"><span class="shape" style="background:#a3acb9;width:10px;height:10px"></span>其他重要大坝</div>';
    return d;
  };
  legend.addTo(map);

  function markerHTML(dam) {
    const code = DT.statusOf(dam), s = Math.round(10 + Math.min(12, dam.height / 28));
    return { html: `<div class="mk ${dam.group === 'tractebel' ? 'tb' : ''} ${code === 'pend' ? 'pend' : ''} ${code === 'alarm' ? 'alarm' : ''}" style="--c:${STATUS[code].c};--s:${s}px"></div>`, s };
  }
  function tipHTML(dam) {
    const code = DT.statusOf(dam);
    return `<b>${esc(dam.name)}</b> <span style="color:#a3acb9">${esc(dam.en)}</span><br>${esc(dam.country)} · ${esc(DT.TYPE_LABEL[dam.type])} · ${dam.height} m<br><span style="color:${STATUS[code].c}">${STATUS[code].icon} ${STATUS[code].t}</span>${dam.group === 'tractebel' ? ' · <span style="color:#f6e7b9">Tractebel / Coyne et Bellier</span>' : ''}`;
  }
  DT.DAMS.forEach(dam => {
    const { html, s } = markerHTML(dam);
    const m = L.marker([dam.lat, dam.lon], { icon: L.divIcon({ className: 'mkw', html, iconSize: [s, s] }), riseOnHover: true, keyboard: true, title: dam.name })
      .addTo(map).bindTooltip(() => tipHTML(dam), { className: 'dt-tip', direction: 'top', offset: [0, -s / 2 - 2] });
    m.on('click', () => openDam(dam));
    st.markers[dam.id] = m;
  });
  function updateMarker(dam) { const { html, s } = markerHTML(dam); st.markers[dam.id].setIcon(L.divIcon({ className: 'mkw', html, iconSize: [s, s] })); }
  DT.updateMarker = updateMarker;

  /* ---------- side list ---------- */
  function renderList() {
    const f = st.filter, q = f.q.trim().toLowerCase();
    const rows = DT.DAMS.filter(d => (f.group === 'all' || d.group === f.group) && (f.status === 'all' || DT.statusOf(d) === f.status) &&
      (!q || [d.name, d.en, d.country, d.river, DT.TYPE_LABEL[d.type]].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => b.height - a.height);
    $('#count').textContent = `${rows.length} / ${DT.DAMS.length} 座大坝`;
    $('#list').innerHTML = rows.map(d => {
      const code = DT.statusOf(d);
      return `<div class="item ${st.cur === d ? 'on' : ''}" data-id="${d.id}" tabindex="0">
        <span class="shape ${d.group === 'tractebel' ? 'tb' : ''}" style="background:${STATUS[code].c}"></span>
        <div style="min-width:0"><div class="nm">${esc(d.name)}${d.group === 'tractebel' ? '<span class="badge tb">TE</span>' : ''}</div>
        <div class="sub">${esc(d.country)} · ${esc(DT.TYPE_LABEL[d.type])}${d.status === 'construction' ? ' · 在建' : ''}</div></div>
        <div class="h tnum">${d.height} m<br><span style="color:${STATUS[code].c}">${STATUS[code].t}</span></div></div>`;
    }).join('');
  }
  DT.renderList = renderList;
  $('#list').addEventListener('click', e => { const it = e.target.closest('.item'); if (it) openDam(DT.DAMS.find(d => d.id === it.dataset.id)); });
  $('#list').addEventListener('keydown', e => { if (e.key === 'Enter') { const it = e.target.closest('.item'); if (it) openDam(DT.DAMS.find(d => d.id === it.dataset.id)); } });
  $('#q').addEventListener('input', e => { st.filter.q = e.target.value; renderList(); });
  const segBind = (sel, key) => $(sel).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; $(sel).querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); st.filter[key] = b.dataset.v; renderList(); });
  segBind('#fgroup', 'group'); segBind('#fstatus', 'status');
  $('#mtoggle').addEventListener('click', () => { $('#side').classList.toggle('up'); $('#mtoggle').textContent = $('#side').classList.contains('up') ? '▼ 收起列表' : '▲ 大坝列表'; });

  function renderKPIs() {
    const cnt = { ok: 0, warn: 0, alarm: 0, fault: 0, hist: 0, pend: 0 };
    DT.DAMS.forEach(d => cnt[DT.statusOf(d)]++);
    const tb = DT.DAMS.filter(d => d.group === 'tractebel').length;
    $('#kpis').innerHTML = `<div class="kpi">监测大坝 <b class="tnum">${DT.DAMS.length}</b><span style="color:#f6e7b9">（TE ${tb}）</span></div>` +
      ['alarm', 'warn', 'fault', 'ok'].map(k => `<div class="kpi"><span class="dot" style="background:${STATUS[k].c}"></span>${STATUS[k].t} <b class="tnum">${cnt[k]}</b></div>`).join('');
  }
  DT.renderKPIs = renderKPIs;

  /* ---------- progressive screening of all dams ---------- */
  function screenAll() {
    const queue = DT.DAMS.slice();
    const step = () => {
      const t0 = performance.now();
      while (queue.length && performance.now() - t0 < 40) {
        const dam = queue.shift(), ds = DT.getDS(dam);
        DT.Models.screen(ds); updateMarker(dam); st.done++;
      }
      $('#lbar').style.width = (st.done / DT.DAMS.length * 100) + '%';
      $('#ltext').textContent = `有限元 + 统计模型筛查 ${st.done}/${DT.DAMS.length}`;
      renderKPIs(); renderList();
      if (queue.length) setTimeout(step, 0);
      else { $('#loading').classList.add('hide'); if (st.cur) renderHeader(st.cur); }
    };
    setTimeout(step, 30);
  }

  /* ---------- drawer ---------- */
  const drawer = $('#drawer');
  function renderHeader(dam) {
    const code = DT.statusOf(dam), S = STATUS[code];
    $('#dname').textContent = dam.name; $('#den').textContent = dam.en + ' · ' + dam.country;
    $('#dchips').innerHTML = [
      `<span class="badge" style="color:${S.c};border-color:${S.c}66">${S.icon} ${S.t}</span>`,
      `<span class="badge">${esc(dam.typeLabel)}</span>`, `<span class="badge tnum">坝高 ${dam.height} m</span>`,
      `<span class="badge">${dam.year ? dam.year + ' 年建成' : (dam.status === 'construction' ? '在建' : '—')}</span>`,
      dam.group === 'tractebel' ? '<span class="badge tb">◆ Tractebel / Coyne et Bellier</span>' : '',
      `<span class="badge sim">模拟监测数据</span>`
    ].join('');
  }
  function openDam(dam) {
    st.cur = dam; renderList(); renderHeader(dam);
    drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false');
    $('#side').classList.remove('up');
    const z = 14, p = map.project([dam.lat, dam.lon], z);
    const mw = map.getSize().x, shift = Math.min(drawer.offsetWidth, mw * 0.8) / 2;
    const target = map.unproject(p.add([window.innerWidth > 860 ? shift : 0, window.innerWidth > 860 ? 0 : 120]), z);
    setBase('sat');
    map.flyTo(target, z, { duration: 1.6 });
    Object.keys(st.charts).forEach(DT.disposePane);
    document.querySelectorAll('.pane').forEach(p => { p.dataset.key = ''; });
    showTab(st.tab);
  }
  DT.openDam = openDam;
  $('#dclose').addEventListener('click', () => {
    drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); st.cur = null; renderList();
    map.flyTo([18, 25], 2.5, { duration: 1.2 }); setTimeout(() => setBase('dark'), 600);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && st.cur) $('#dclose').click(); });
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.t); });
  function showTab(t) {
    st.tab = t;
    $('#tabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + t));
    const dam = st.cur; if (!dam) return;
    const ds = DT.getDS(dam), pane = $('#p-' + t), key = dam.id + ':' + (ds.ver || 0);
    if (pane.dataset.key === key) { (st.charts[t] || []).forEach(c => c.resize()); if (DT.onShow && DT.onShow[t]) DT.onShow[t](); return; }
    pane.dataset.key = key;
    DT.disposePane(t);
    const R = DT.TABS[t]; if (R) R(pane, dam, ds);
  }
  DT.showTab = showTab;
  DT.refreshAll = () => { const dam = st.cur; if (!dam) return; document.querySelectorAll('.pane').forEach(p => { p.dataset.key = ''; }); renderHeader(dam); updateMarker(dam); renderList(); renderKPIs(); showTab(st.tab); };

  /* ---------- tab: overview ---------- */
  DT.TABS = {};
  function summary(ds) {
    const sc = ds.screen || DT.Models.screen(ds), N = ds.N;
    const recent = sc.events.filter(e => e.end >= N - 150);
    const KIND = { drift: '持续漂移 (EWMA)', residual: '残差超限', flat: '数值卡死', spike: '孤立尖峰', discrepancy: '模型分歧' };
    if (ds.dam.status === 'failed') return '1959 年溃决的历史大坝。此处的“监测数据”为假想回溯演示，用于说明今天的数字孪生方法如何应用于同类拱坝。';
    if (ds.dam.status === 'historical') return '历史案例（1963 年库岸滑坡涌浪）。此处为假想监测演示：大坝本体幸存，事故源于库岸山体，说明监测须覆盖库区边坡。';
    if (!recent.length) return '近 150 天所有监测量均处于统计控制限内（|残差| < 2.5σ，EWMA 未越限）。';
    const by = {}; recent.forEach(e => { const k = DT.Sim.sensorName(ds.dam, e.sensor) + ' · ' + KIND[e.kind]; by[k] = Math.max(by[k] || 0, e.level); });
    return '近 150 天检测到：' + Object.keys(by).map(k => k + (by[k] === 3 ? '（传感器）' : by[k] === 2 ? '（告警）' : '（关注）')).join('；') + '。';
  }
  DT.summary = summary;
  function last(a) { for (let i = a.length - 1; i >= 0; i--) if (!isNaN(a[i])) return [a[i], i]; return [NaN, -1]; }
  DT.TABS.ov = (pane, dam, ds) => {
    const S = ds.series, N = ds.N, code = (ds.screen || DT.Models.screen(ds)).code, ST = STATUS[code];
    const tiles = ['H', 'PL1', 'SEEP', S.Tc ? 'PZ1' : 'SET'].filter(k => S[k]).map(k => {
      const [v, i] = last(S[k]), d30 = v - S[k][Math.max(0, i - 30)], m = DT.Sim.META[k];
      const extra = k === 'H' ? `坝高的 ${(v / dam.height * 100).toFixed(0)}%` : `30 天变化 ${d30 >= 0 ? '+' : ''}${fmt(d30, 2)} ${m.unit}`;
      return `<div class="card tile"><div class="lab">${esc(DT.Sim.sensorName(dam, k))}</div><div class="val tnum">${fmt(v, k === 'SEEP' ? 1 : 2)}<small>${m.unit}</small></div><div class="dl">${extra}</div></div>`;
    }).join('');
    const kv = [['国家', dam.country], ['河流', dam.river], ['坝型', dam.typeLabel], ['坝高', dam.height + ' m'], ['坝顶长', dam.crest ? dam.crest.toLocaleString() + ' m' : '—'],
      ['建成', dam.year || (dam.status === 'construction' ? '在建' : '—')], ['库容', dam.reservoir != null ? dam.reservoir + ' km³' : '—'], ['装机', dam.power ? dam.power.toLocaleString() + ' MW' : '—'],
      ['坐标', `${dam.lat.toFixed(4)}, ${dam.lon.toFixed(4)}${dam.approx ? '（近似）' : ''}`]];
    const role = dam.group === 'tractebel' ? `<div class="role"><div class="r-h">TRACTEBEL / COYNE ET BELLIER 参与角色</div>${esc(dam.role)}</div><div class="src">来源：${(dam.sources || []).map(s => `<a href="${s.u}" target="_blank" rel="noopener">${esc(s.t)}</a>`).join('')}</div>` : '';
    const hist = dam.status === 'failed' || dam.status === 'historical' ? `<div class="histbox">⌛ ${esc(summary(ds))}</div>` : dam.status === 'construction' ? '<div class="histbox">🏗 在建或首次蓄水前的工程：下列数据是“设计运行情景”的模拟，用来演示上线后的监测流程。</div>' : '';
    pane.innerHTML = `
      ${hist}
      <div class="status" style="border-color:${ST.c}55"><div class="ico" style="background:${ST.c}22;color:${ST.c};font-size:20px">${ST.icon}</div>
        <div><b style="color:${ST.c}">${ST.t}</b><div class="t">${esc(summary(ds))}</div></div>
        <button class="btn small" style="margin-left:auto" data-go="twin">查看告警 →</button></div>
      <div class="grid g4 mt">${tiles}</div>
      <div class="grid g2 mt">
        <div class="card"><h3>工程信息</h3><div class="cap">公开资料（取整）</div><dl class="kv">${kv.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>${role}</div>
        <div class="card"><div class="flexsp"><div><h3>数字孪生断面与测点布置</h3><div class="cap">${esc(DT.getModel(dam).P.label)} · 当前库水位</div></div><button class="btn small" data-go="fem">有限元 →</button></div>
          <div class="femwrap small"><canvas id="ov-sec"></canvas></div></div>
      </div>
      <div class="grid g2 mt">
        <div class="card"><h3>传感器 · 最近 12 个月</h3><div class="cap">点击“传感器”页查看完整 10 年时程</div><div id="ov-sens"></div></div>
        <div class="card"><h3>数据接口</h3><div class="cap">当前数据源：<b style="color:${ds.source === 'sim' ? '#ffd27a' : '#53c556'}">${ds.source === 'sim' ? '模拟数据（可替换）' : '已导入的实测数据'}</b></div>
          <div class="note">按下面格式（JSON 或 CSV，按日对齐）导入真实监测数据后，机器学习、有限元反演、告警和情景模拟都会自动用新数据重新计算。字段名对应测点编号，单位见方法论 §9。</div>
<pre class="code">{
  "dam_id": "${dam.id}",
  "sensors": [{"id":"PL1","type":"pendulum","unit":"mm"}, …],
  "records": [
    {"t":"2026-11-29","H":${fmt(S.H[N - 1], 2).replace(/,/g, '')},"Tair":${fmt(S.Tair[N - 1], 1)},"PL1":${fmt(S.PL1[N - 1], 2).replace(/,/g, '')}, …}
  ]
}</pre>
<pre class="code" style="max-height:60px">date,H,Tair,RAIN,Tc,PL1,PL2,PZ1,SEEP,CRK
2026-11-29,${fmt(S.H[N - 1], 2).replace(/,/g, '')},${fmt(S.Tair[N - 1], 1)},…</pre>
          <div class="ctrls" style="margin:8px 0 0"><button class="btn small" id="ov-exp">导出 JSON</button><button class="btn small" id="ov-csv">导出 CSV</button><button class="btn small primary" id="ov-imp">导入实测数据…</button>${ds.source !== 'sim' ? '<button class="btn small" id="ov-reset">恢复模拟数据</button>' : ''}</div>
        </div>
      </div>`;
    pane.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.go)));
    requestAnimationFrame(() => DT.drawFEM(pane.querySelector('#ov-sec'), DT.getModel(dam), null, { schematic: true, Hw: S.H[N - 1], sensors: true }));
    DT.onResize = () => { const c = document.querySelector('#ov-sec'); if (c && st.tab === 'ov') DT.drawFEM(c, DT.getModel(dam), null, { schematic: true, Hw: S.H[N - 1] }); };
    // sensor rows with sparklines
    const box = pane.querySelector('#ov-sens');
    box.innerHTML = ds.sensors.map(k => `<div class="srow"><div class="n">${esc(DT.Sim.sensorName(dam, k))}<small>${esc(DT.Sim.META[k].desc)}</small></div><div class="v tnum">${fmt(last(S[k])[0], 2)} <small style="color:#6f7886;font-weight:400">${DT.Sim.META[k].unit}</small></div><canvas class="spark" data-k="${k}"></canvas></div>`).join('');
    requestAnimationFrame(() => box.querySelectorAll('canvas').forEach(cv => spark(cv, S[cv.dataset.k], N - 365, N, ds.anomalies.some(a => a.sensor === cv.dataset.k) ? C.warn : C.ml)));
    pane.querySelector('#ov-exp').onclick = () => exportData(ds, 'json');
    pane.querySelector('#ov-csv').onclick = () => exportData(ds, 'csv');
    pane.querySelector('#ov-imp').onclick = () => { const f = $('#file'); f.value = ''; f.onchange = () => importFile(ds, f.files[0]); f.click(); };
    const rs = pane.querySelector('#ov-reset'); if (rs) rs.onclick = () => { delete st.ds[dam.id]; const nds = DT.getDS(dam); DT.Models.screen(nds); nds.ver = (ds.ver || 0) + 1; DT.refreshAll(); };
  };
  function spark(cv, arr, a, b, col) {
    const dpr = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    let mn = Infinity, mx = -Infinity; for (let i = a; i < b; i++) if (!isNaN(arr[i])) { mn = Math.min(mn, arr[i]); mx = Math.max(mx, arr[i]); }
    const sx = i => (i - a) / (b - a - 1) * (w - 4) + 2, sy = v => h - 3 - (v - mn) / ((mx - mn) || 1) * (h - 6);
    g.beginPath(); let started = false;
    for (let i = a; i < b; i++) { if (isNaN(arr[i])) continue; started ? g.lineTo(sx(i), sy(arr[i])) : g.moveTo(sx(i), sy(arr[i])); started = true; }
    g.strokeStyle = col; g.lineWidth = 1.4; g.stroke();
    g.fillStyle = col; g.beginPath(); g.arc(sx(b - 1), sy(arr[b - 1]), 2.5, 0, 7); g.fill();
  }
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  function exportData(ds, kind) {
    const keys = ds.sensors, T = ds.time;
    if (kind === 'csv') {
      const lines = ['date,' + keys.join(',')];
      for (let i = 0; i < ds.N; i++) lines.push(T.iso[i] + ',' + keys.map(k => (isNaN(ds.series[k][i]) ? '' : ds.series[k][i].toFixed(4))).join(','));
      return download(ds.dam.id + '_monitoring.csv', lines.join('\n'), 'text/csv');
    }
    const out = { dam_id: ds.dam.id, name: ds.dam.en, source: ds.source, note: ds.source === 'sim' ? 'SIMULATED DATA – replace with real monitoring records' : 'imported', sensors: keys.map(k => ({ id: k, name: DT.Sim.sensorName(ds.dam, k), unit: DT.Sim.META[k].unit })), records: [] };
    for (let i = 0; i < ds.N; i++) { const r = { t: T.iso[i] }; keys.forEach(k => { if (!isNaN(ds.series[k][i])) r[k] = +ds.series[k][i].toFixed(4); }); out.records.push(r); }
    download(ds.dam.id + '_monitoring.json', JSON.stringify(out), 'application/json');
  }
  function importFile(ds, file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const txt = String(rd.result), recs = /^\s*[\[{]/.test(txt) ? (j => (Array.isArray(j) ? j : j.records))(JSON.parse(txt)) : DT.Sim.parseCSV(txt);
        if (!recs || !recs.length) throw new Error('未找到记录');
        const r = DT.Sim.alignRecords(ds, recs);
        if (!r.hits) throw new Error('没有日期落在 ' + ds.time.iso[0] + ' ~ ' + ds.time.iso[ds.N - 1] + ' 范围内');
        DT.resetDS(ds); DT.Models.screen(ds); DT.refreshAll();
        alert(`已导入 ${r.hits} 天记录，字段：${r.keys.join(', ')}。模型已基于新数据重新计算。`);
      } catch (err) { alert('导入失败：' + err.message); }
    };
    rd.readAsText(file);
  }

  /* ---------- tab: sensors ---------- */
  DT.TABS.sen = (pane, dam, ds) => {
    const S = ds.series, T = ds.time, N = ds.N;
    const sel = new Set(ds.sensors);
    pane.innerHTML = `<div class="ctrls"><div class="chipbox" id="sen-chips">${ds.sensors.map(k => `<label><input type="checkbox" value="${k}" checked>${esc(DT.Sim.sensorName(dam, k))}</label>`).join('')}</div></div>
      <div class="legendrow"><span><i class="sw" style="background:${C.ml}"></i>测值</span><span><i class="sw band" style="background:${C.warn}"></i>已注入的模拟异常区间</span><span><i class="sw" style="background:#6f7886;height:1px"></i>训练/监测期分界</span><span class="note">拖动底部滑块或在图上滚轮缩放，所有图表联动</span></div>
      <div id="sen-charts"></div>
      <div class="card mt"><h3>统计摘要</h3><div class="cap">全部 10 年数据</div><div style="overflow:auto"><table class="tb" id="sen-tab"></table></div></div>`;
    const group = 'sen-' + dam.id + '-' + Date.now();
    function draw() {
      DT.disposePane('sen');
      const keys = ds.sensors.filter(k => sel.has(k));
      const box = pane.querySelector('#sen-charts');
      box.innerHTML = keys.map((k, i) => `<div class="card" style="margin-bottom:10px;padding:10px 12px 4px"><div class="flexsp"><h3 style="font-size:13px">${esc(DT.Sim.sensorName(dam, k))} <span class="note">${DT.Sim.META[k].unit} · ${esc(DT.Sim.META[k].desc)}</span></h3></div><div class="chart ${i === keys.length - 1 ? 'sm' : 'xs'}" data-k="${k}"></div></div>`).join('');
      box.querySelectorAll('.chart').forEach((el, i) => {
        const k = el.dataset.k, isLast = i === keys.length - 1, ch = DT.mkChart(el, 'sen');
        const o = DT.chartOpt.timeOption({ zoom: isLast, unit: DT.Sim.META[k].unit, grid: { top: 10 } });
        const an = ds.anomalies.filter(a => a.sensor === k);
        o.series.push(DT.lineSeries(DT.Sim.sensorName(dam, k), DT.zip(T.ms, S[k]), k === 'H' ? '#6aabf1' : k === 'RAIN' ? '#519ced' : k === 'Tair' || k === 'Tc' ? C.s3 : C.ml, {
          lineStyle: { width: 1.3, color: k === 'H' ? '#6aabf1' : k === 'Tair' || k === 'Tc' ? C.s3 : C.ml },
          markArea: an.length ? { silent: true, itemStyle: { color: 'rgba(251,179,21,0.12)' }, label: { color: '#fbb315', fontSize: 11, position: 'insideTopLeft' }, data: an.map(a => [{ xAxis: T.ms[a.start], name: '模拟异常' }, { xAxis: T.ms[N - 1] }]) } : undefined,
          markLine: { silent: true, symbol: 'none', lineStyle: { color: '#6f7886', type: 'dashed', width: 1 }, label: { show: false }, data: [{ xAxis: T.ms[ds.split] }] }
        }));
        if (k === 'RAIN') { o.series[0].type = 'bar'; o.series[0].barMaxWidth = 2; o.series[0].large = true; }
        o.dataZoom.forEach(z => { z.start = 0; z.end = 100; });
        ch.setOption(o); ch.group = group;
      });
      echarts.connect(group);
    }
    draw();
    pane.querySelector('#sen-chips').addEventListener('change', e => { e.target.checked ? sel.add(e.target.value) : sel.delete(e.target.value); draw(); });
    const rows = ds.sensors.map(k => {
      const a = S[k]; let mn = Infinity, mx = -Infinity, s = 0, n = 0; for (const v of a) if (!isNaN(v)) { mn = Math.min(mn, v); mx = Math.max(mx, v); s += v; n++; }
      // trend over the last 365 days (least squares slope, per year)
      let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0; for (let i = N - 365; i < N; i++) { if (isNaN(a[i])) continue; const x = (i - N) / 365.25; sx += x; sy += a[i]; sxx += x * x; sxy += x * a[i]; m++; }
      const slope = (m * sxy - sx * sy) / (m * sxx - sx * sx);
      return `<tr><td>${esc(DT.Sim.sensorName(dam, k))}</td><td>${DT.Sim.META[k].unit}</td><td class="n">${fmt(last(a)[0], 2)}</td><td class="n">${fmt(mn, 2)}</td><td class="n">${fmt(mx, 2)}</td><td class="n">${fmt(s / n, 2)}</td><td class="n">${slope >= 0 ? '+' : ''}${fmt(slope, 2)}</td></tr>`;
    }).join('');
    pane.querySelector('#sen-tab').innerHTML = `<thead><tr><th>测点</th><th>单位</th><th class="n">最新</th><th class="n">最小</th><th class="n">最大</th><th class="n">均值</th><th class="n">近一年趋势 /年</th></tr></thead><tbody>${rows}</tbody>`;
  };

  renderKPIs(); renderList(); screenAll();
})(window.DT = window.DT || {});
