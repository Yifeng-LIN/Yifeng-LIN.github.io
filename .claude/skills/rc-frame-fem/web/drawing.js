// ===== Drawings: one primitive list -> DXF (AutoCAD R12, mm) and SVG preview; ZIP packer =====
const DWG = (() => {
  const LAYERS = { AXIS: 1, CONCRETE: 7, BEAM: 8, REBAR: 1, STIRRUP: 5, DIM: 3, TEXT: 2, TITLE: 6 };
  const COL = { AXIS: "#c0392b", CONCRETE: "var(--ink)", BEAM: "var(--muted)", REBAR: "var(--rebar)", STIRRUP: "var(--steel)", DIM: "#3a8a4f", TEXT: "var(--ink)", TITLE: "var(--ink)" };

  function Block(name) { return { name, p: [], minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity }; }
  function grow(B, x, y) { B.minx = Math.min(B.minx, x); B.maxx = Math.max(B.maxx, x); B.miny = Math.min(B.miny, y); B.maxy = Math.max(B.maxy, y); }
  const line = (B, l, a, b) => { B.p.push({ t: "line", l, a, b }); grow(B, ...a); grow(B, ...b); };
  const pl = (B, l, pts, closed = true, fill = false) => { B.p.push({ t: "pl", l, pts, closed, fill }); pts.forEach(q => grow(B, ...q)); };
  const rect = (B, l, x, y, w, h, fill = false) => pl(B, l, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true, fill);
  const circle = (B, l, c, r) => { B.p.push({ t: "circle", l, c, r }); grow(B, c[0] - r, c[1] - r); grow(B, c[0] + r, c[1] + r); };
  const disk = (B, l, c, d) => { B.p.push({ t: "disk", l, c, d }); grow(B, c[0] - d / 2, c[1] - d / 2); grow(B, c[0] + d / 2, c[1] + d / 2); };
  // 2D path of lines and three-point arcs, drawn with width w (true bar diameter)
  const path = (B, l, segs, w) => { B.p.push({ t: "path", l, segs, w }); for (const sg of segs) { grow(B, ...sg.a); grow(B, ...sg.b); if (sg.m) grow(B, ...sg.m); } };
  const text = (B, l, p, h, s, al = "l", rot = 0) => { B.p.push({ t: "text", l, p, h, s: String(s), al, rot }); const w = String(s).length * h * 0.62; grow(B, p[0] - (al === "c" ? w / 2 : al === "r" ? w : 0), p[1] - h * 0.3); grow(B, p[0] + (al === "c" ? w / 2 : al === "l" ? w : 0), p[1] + h * 1.1); };
  function dimH(B, x1, x2, y, h, label) {
    line(B, "DIM", [x1, y], [x2, y]);
    for (const x of [x1, x2]) { line(B, "DIM", [x, y - h * 0.6], [x, y + h * 0.6]); line(B, "DIM", [x - h * 0.4, y - h * 0.4], [x + h * 0.4, y + h * 0.4]); }
    text(B, "DIM", [(x1 + x2) / 2, y + h * 0.5], h, label, "c");
  }
  function dimV(B, y1, y2, x, h, label) {
    line(B, "DIM", [x, y1], [x, y2]);
    for (const y of [y1, y2]) { line(B, "DIM", [x - h * 0.6, y], [x + h * 0.6, y]); line(B, "DIM", [x - h * 0.4, y - h * 0.4], [x + h * 0.4, y + h * 0.4]); }
    text(B, "DIM", [x - h * 0.5, (y1 + y2) / 2], h, label, "c", 90);
  }
  const axisName = (k, dir) => dir === "x" ? String(k + 1) : (k < 26 ? String.fromCharCode(65 + k) : "A" + String.fromCharCode(65 + k - 26));
  const fmtE = z => (z >= 0 ? "+" : "") + (z / 1000).toFixed(3);

  // ------------------------------------------------------------ blocks
  function planBlock(P, iz, T) {
    const B = Block("plan" + iz), xs = P.grid.x.map(v => v * 1000), ys = P.grid.y.map(v => v * 1000), z = P.grid.levels[iz] * 1000;
    const W = xs[xs.length - 1], H = ys[ys.length - 1], ext = 1500, th = 250, br = 450;
    xs.forEach((x, k) => { line(B, "AXIS", [x, -ext], [x, H + ext * 0.6]); circle(B, "AXIS", [x, -ext - br], br); text(B, "AXIS", [x, -ext - br - th * 0.4], th, axisName(k, "x"), "c"); });
    ys.forEach((y, k) => { line(B, "AXIS", [-ext, y], [W + ext * 0.6, y]); circle(B, "AXIS", [-ext - br, y], br); text(B, "AXIS", [-ext - br, y - th * 0.4], th, axisName(k, "y"), "c"); });
    const mem = Object.values(P.members), cols = {};
    for (const d of mem) if (d.kind === "column" && d.level === iz) {
      const cx = d.i[0] * 1000, cy = d.i[1] * 1000, b = d.b * 1000, h = d.h * 1000;
      rect(B, "CONCRETE", cx - b / 2, cy - h / 2, b, h, true); cols[`${cx},${cy}`] = [b, h];
      text(B, "TEXT", [cx + b / 2 + 60, cy + h / 2 + 60], th * 0.7, d.mark, "l");
    }
    for (const d of mem) if (d.kind === "column" && d.level === iz + 1 && !cols[`${d.i[0] * 1000},${d.i[1] * 1000}`]) {
      const cx = d.i[0] * 1000, cy = d.i[1] * 1000, b = d.b * 1000, h = d.h * 1000; rect(B, "CONCRETE", cx - b / 2, cy - h / 2, b, h, false); cols[`${cx},${cy}`] = [b, h];
    }
    for (const d of mem) if (d.kind !== "column" && d.level === iz) {
      const ax = d.kind === "beam_x" ? 0 : 1, b = d.b * 1000;
      const ci = cols[`${d.i[0] * 1000},${d.i[1] * 1000}`] || [0, 0], cj = cols[`${d.j[0] * 1000},${d.j[1] * 1000}`] || [0, 0];
      const a0 = d.i[ax] * 1000 + ci[ax] / 2, a1 = d.j[ax] * 1000 - cj[ax] / 2, c = d.i[1 - ax] * 1000;
      const P2 = (a, o) => ax === 0 ? [a, c + o] : [c + o, a];
      line(B, "BEAM", P2(a0, -b / 2), P2(a1, -b / 2)); line(B, "BEAM", P2(a0, b / 2), P2(a1, b / 2));
      const mid = P2((a0 + a1) / 2, b / 2 + 80 + (ax === 1 ? th * 0.62 : 0));
      text(B, "TEXT", mid, th * 0.62, `${d.mark} ${Math.round(d.b * 1000)}x${Math.round(d.h * 1000)}`, "c", ax === 0 ? 0 : 90);
    }
    const omit = new Set((P.omit_panels || []).map(p => p.join("_")));
    for (let iy = 0; iy < ys.length - 1; iy++) for (let ix = 0; ix < xs.length - 1; ix++) {
      const cx = (xs[ix] + xs[ix + 1]) / 2, cy = (ys[iy] + ys[iy + 1]) / 2;
      if (omit.has(`${ix}_${iy}_${iz}`)) { line(B, "BEAM", [xs[ix] + 300, ys[iy] + 300], [xs[ix + 1] - 300, ys[iy + 1] - 300]); line(B, "BEAM", [xs[ix] + 300, ys[iy + 1] - 300], [xs[ix + 1] - 300, ys[iy] + 300]); text(B, "TEXT", [cx, cy + 150], th * 0.7, T("dwg.opening"), "c"); }
      else text(B, "TEXT", [cx, cy - th * 0.3], th * 0.7, `${T("dwg.slab")} h=${Math.round((P.slab.thickness || 0.15) * 1000)}`, "c");
    }
    for (let k = 0; k < xs.length - 1; k++) dimH(B, xs[k], xs[k + 1], -ext * 0.55, th * 0.7, Math.round(xs[k + 1] - xs[k]));
    if (xs.length > 2) dimH(B, xs[0], W, -ext * 0.55 - th * 2.2, th * 0.7, Math.round(W));
    for (let k = 0; k < ys.length - 1; k++) dimV(B, ys[k], ys[k + 1], -ext * 0.55, th * 0.7, Math.round(ys[k + 1] - ys[k]));
    if (ys.length > 2) dimV(B, ys[0], H, -ext * 0.55 - th * 2.2, th * 0.7, Math.round(H));
    text(B, "TITLE", [W / 2, -ext - 2 * br - th * 2.2], th * 1.3, `${T("dwg.plan", { n: iz })}  ${fmtE(z)}`, "c");
    text(B, "TITLE", [W / 2, -ext - 2 * br - th * 3.6], th * 0.7, T("dwg.planNote"), "c");
    return B;
  }

  // member frame identical to the FE core and the detailing module
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const crs3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function mframe(d) {
    const ex = norm3(sub3(d.j, d.i)), ey = Math.abs(ex[2]) > 0.999 ? [1, 0, 0] : norm3([-ex[2] * ex[0], -ex[2] * ex[1], 1 - ex[2] * ex[2]]);
    return [ex, ey, crs3(ex, ey)];
  }
  // project a member's detailed 3D bars into its section plane (2D, origin at the section centre)
  function sectionProjector(d) {
    const I = d.i.map(v => v * 1000), [ex, ey, ez] = mframe(d);
    if (d.kind === "column") return X => { const r = sub3(X, I); return [dot3(r, ey), dot3(r, ez)]; };
    const n = crs3(ey, ex), h = d.h * 1000, off = d.free_centred ? 0 : h / 2;
    return X => { const r = sub3(X, I); return [dot3(r, n), dot3(r, ey) + off]; };
  }
  const norm3 = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
  const proj2 = (segs, f) => segs.map(sg => sg.t === "L" ? { t: "L", a: f(sg.a), b: f(sg.b) } : { t: "A", a: f(sg.a), m: f(sg.m), b: f(sg.b), r: sg.r, ang: sg.ang });
  function sectionBlock(d, where, T, det) {
    const B = Block("sec" + d.mark + where), b = d.b * 1000, h = d.h * 1000, cover = d.cover_mm, st = d.stirrups, dst = st.d, th = 40;
    rect(B, "CONCRETE", -b / 2, -h / 2, b, h);
    const f = sectionProjector(d);
    for (const bar of det || []) if (bar.role === "stirrup" || bar.role === "tie" || bar.role === "crosstie") path(B, "STIRRUP", proj2(bar.path, f), dst);
    let bars = [], label;
    const cut = typeof DET !== "undefined" && det && det.length ? DET.sectionCut(det, d, d.kind === "column" ? d.length * 500 : where === "support" ? Math.min(d.length * 120 + 300, d.length * 500) : d.length * 500, !!d.free_centred) : [];
    if (cut.length) {
      bars = cut; const ds = [...new Set(cut.map(q => q[2]))].sort((p, q) => q - p);
      label = [ds.map(D => `${cut.filter(q => q[2] === D).length}%%c${D}`).join(" + "), `%%c${dst}@${d.kind === "column" || where === "support" ? st.s_end : st.s_mid}  135°`];
    } else if (d.kind === "column") { bars = d.bars.xy.map(([x, y]) => [x, y, d.bars.d]); label = [`${d.bars.n}%%c${d.bars.d}`, `%%c${dst}@${st.s_end}/${st.s_mid}  135°`]; }
    else {
      const bb = d.bars, sup = where === "support";
      const row = (n, phi, y) => { const a = cover + dst + phi / 2; return (n === 1 ? [0] : Array.from({ length: n }, (_, k) => -b / 2 + a + k * (b - 2 * a) / (n - 1))).map(x => [x, y, phi]); };
      const bot = bb.bottom, per = Math.ceil(bot.n / bot.layers); let left = bot.n;
      for (let L = 0; L < bot.layers; L++) { const k = Math.min(per, left); left -= k; bars.push(...row(k, bot.d, -h / 2 + cover + dst + bot.d / 2 + L * (bot.d + 25))); }
      const top = sup ? (bb.top_i.n >= bb.top_j.n ? bb.top_i : bb.top_j) : bb.top_cont, tl = top.layers || 1, tper = Math.ceil(top.n / tl); left = top.n;
      for (let L = 0; L < tl; L++) { const k = Math.min(tper, left); left -= k; bars.push(...row(k, top.d, h / 2 - cover - dst - top.d / 2 - L * (top.d + 25))); }
      label = [`${T("dwg.top")} ${top.n}%%c${top.d}  ${T("dwg.bot")} ${bot.n}%%c${bot.d}`, `%%c${dst}@${sup ? st.s_end : st.s_mid} (${st.legs})  135°`];
    }
    for (const [x, y, phi] of bars) disk(B, "REBAR", [x, y], phi);
    dimH(B, -b / 2, b / 2, -h / 2 - 90, th * 0.8, Math.round(b));
    dimV(B, -h / 2, h / 2, -b / 2 - 90, th * 0.8, Math.round(h));
    text(B, "TITLE", [0, h / 2 + 120], th * 1.3, `${d.mark}  ${d.kind === "column" ? T("dwg.colSec") : where === "support" ? T("dwg.supSec") : T("dwg.midSec")}`, "c");
    text(B, "TEXT", [0, -h / 2 - 210], th, label[0], "c"); text(B, "TEXT", [0, -h / 2 - 270], th, label[1], "c");
    return B;
  }

  function beamElevBlock(d, T, det, P) {
    const B = Block("elev" + d.mark), L = d.length * 1000, h = d.h * 1000, bb = d.bars, st = d.stirrups, th = 70;
    const I = d.i.map(v => v * 1000), [e, k] = mframe(d);
    const f = X => { const r = sub3(X, I); return [dot3(r, e), dot3(r, k) + (d.free_centred ? h / 2 : h)]; };
    const colAt = key => { const cs = Object.values(P.members).filter(c => c.kind === "column" && (c.ni === key || c.nj === key)); return cs.find(c => c.nj === key) || cs[0] || null; };
    const depth = c => { if (!c) return 0; const [, cu, cv] = mframe(c); return (Math.abs(dot3(e, cu)) * c.b + Math.abs(dot3(e, cv)) * c.h) * 1000; };
    const ci = depth(colAt(d.ni)), cj = depth(colAt(d.nj));
    // columns at both ends (outline) and the beam between faces
    for (const [u, c] of [[0, ci], [L, cj]]) if (c) { line(B, "BEAM", [u - c / 2, -600], [u - c / 2, h + 400]); line(B, "BEAM", [u + c / 2, -600], [u + c / 2, h + 400]); }
    line(B, "CONCRETE", [ci / 2, 0], [L - cj / 2, 0]); line(B, "CONCRETE", [ci / 2, h], [L - cj / 2, h]);
    if (ci) { line(B, "CONCRETE", [-ci / 2, h], [ci / 2, h]); } if (cj) { line(B, "CONCRETE", [L - cj / 2, h], [L + cj / 2, h]); }
    const lo = -ci / 2 - 400, hi = L + cj / 2 + 400;
    for (const bar of det || []) {
      if (bar.role === "stirrup") { for (const o of bar.copies.offsets) line(B, "STIRRUP", [o, d.cover_mm + st.d / 2], [o, h - d.cover_mm - st.d / 2]); continue; }
      if (bar.copies) continue;
      const segs = proj2(bar.path, f), keep = [];
      for (const sg of segs) {
        if (sg.t === "A") { if ([sg.a, sg.m, sg.b].every(q => q[0] >= lo && q[0] <= hi)) keep.push(sg); continue; }
        let [a, b] = [sg.a, sg.b]; if ((a[0] < lo && b[0] < lo) || (a[0] > hi && b[0] > hi)) continue;
        const cl = (p, q, x) => [x, p[1] + (q[1] - p[1]) * (x - p[0]) / ((q[0] - p[0]) || 1e-9)];
        if (a[0] < lo) a = cl(a, b, lo); if (b[0] < lo) b = cl(b, a, lo); if (a[0] > hi) a = cl(a, b, hi); if (b[0] > hi) b = cl(b, a, hi);
        keep.push({ t: "L", a, b });
      }
      if (keep.length) path(B, "REBAR", keep, bar.d);
    }
    const le = d.extra_top_len;
    if (st.end_len > 0) { dimH(B, ci / 2, ci / 2 + st.end_len, -160, th * 0.7, `${Math.round(st.end_len)} (@${st.s_end})`); dimH(B, L - cj / 2 - st.end_len, L - cj / 2, -160, th * 0.7, `${Math.round(st.end_len)} (@${st.s_end})`); }
    if (bb.top_i.n > 2) dimH(B, ci / 2, ci / 2 + le, h + 160, th * 0.7, Math.round(le));
    if (bb.top_j.n > 2) dimH(B, L - cj / 2 - le, L - cj / 2, h + 160, th * 0.7, Math.round(le));
    dimH(B, ci / 2, L - cj / 2, -420, th * 0.8, Math.round(L - ci / 2 - cj / 2));
    text(B, "TITLE", [0, h + 460], th * 1.4, `${d.mark}  ${Math.round(d.b * 1000)}x${Math.round(h)}  ${T("dwg.clear")} ${Math.round(L - ci / 2 - cj / 2)}`, "l");
    text(B, "TEXT", [0, -640], th, `${T("dwg.topI")} ${bb.top_i.n}%%c${bb.top_i.d} · ${T("dwg.topJ")} ${bb.top_j.n}%%c${bb.top_j.d} · ${T("dwg.cont")} 2%%c${bb.top_cont.d} · ${T("dwg.bot")} ${bb.bottom.n}%%c${bb.bottom.d} · %%c${st.d}@${st.s_end}/${st.s_mid} 135°`, "l");
    return B;
  }

  function bbsBlock(P, T) {
    const B = Block("bbs"), th = 110, rowH = 240, cols = [0, 1500, 3300, 4100, 7300, 8500, 9800, 11000, 12200, 13600];
    const heads = [T("bbs.bar"), T("bbs.role"), "%%c", T("bbs.shape"), T("bbs.len"), T("bbs.nPer"), T("bbs.members"), T("bbs.total"), "kg"];
    let y = 0; text(B, "TITLE", [0, rowH * 1.4], th * 1.4, T("bbs.title"), "l");
    line(B, "TEXT", [0, rowH], [cols[9], rowH]); heads.forEach((hd, k) => text(B, "TEXT", [cols[k] + 50, rowH * 0.3], th, hd, "l")); line(B, "TEXT", [0, 0], [cols[9], 0]);
    let kg = 0, n = 0;
    for (const r of P.schedule || []) {
      y -= rowH; kg += r.kg; n += r.total;
      [r.bar, T("role." + r.role), String(r.d), `${r.shape} ${T("shape." + r.shape)}`, String(r.len), String(r.n), String(r.members), String(r.total), r.kg.toFixed(1)].forEach((s2, k) => text(B, "TEXT", [cols[k] + 50, y + rowH * 0.3], th, s2, "l"));
      line(B, "TEXT", [0, y], [cols[9], y]);
    }
    y -= rowH; text(B, "TITLE", [cols[0] + 50, y + rowH * 0.3], th, T("bbs.total"), "l"); text(B, "TITLE", [cols[7] + 50, y + rowH * 0.3], th, String(n), "l"); text(B, "TITLE", [cols[8] + 50, y + rowH * 0.3], th, kg.toFixed(0), "l"); line(B, "TEXT", [0, y], [cols[9], y]);
    cols.forEach(x => line(B, "TEXT", [x, y], [x, rowH]));
    text(B, "TEXT", [0, y - rowH * 1.2], th, T("bbs.note2"), "l");
    return B;
  }

  // free 3D models: plan (XY) and two elevations (XZ, YZ) of the member centre-lines with marks
  function viewBlock(P, T, view) {
    const B = Block("view" + view), th = 250, proj = { xy: p => [p[0] * 1000, p[1] * 1000], xz: p => [p[0] * 1000, p[2] * 1000], yz: p => [p[1] * 1000, p[2] * 1000] }[view];
    const seen = new Set();
    for (const d of Object.values(P.members)) {
      const a = proj(d.i), b = proj(d.j);
      line(B, d.kind === "column" ? "CONCRETE" : "BEAM", a, b);
      const key = d.mark + "@" + Math.round((a[0] + b[0]) / 2) + "," + Math.round((a[1] + b[1]) / 2);
      if (!seen.has(key) && Math.hypot(b[0] - a[0], b[1] - a[1]) > 1500) { seen.add(key); text(B, "TEXT", [(a[0] + b[0]) / 2 + 60, (a[1] + b[1]) / 2 + 60], th * 0.55, d.mark, "l"); }
    }
    for (const k of P.support_nodes || []) { const n = (P.nodes || []).find(q => q[0] === k); if (n) { const c = proj(n.slice(1)); circle(B, "AXIS", c, 250); } }
    text(B, "TITLE", [B.minx, B.miny - th * 2.5], th * 1.3, T("dwg.view." + view), "l");
    return B;
  }
  function scheduleBlock(P, T) {
    const B = Block("sched"), th = 120, rowH = 260, cols = [0, 1300, 3300, 6800, 10000, 11600];
    const heads = [T("dwg.mark"), T("dwg.size"), T("dwg.long"), T("dwg.stirr"), T("dwg.count")];
    const marks = new Map();
    for (const d of Object.values(P.members)) { if (!marks.has(d.mark)) marks.set(d.mark, { d, n: 0 }); marks.get(d.mark).n++; }
    const rows = [...marks.values()].sort((a, b) => a.d.mark.localeCompare(b.d.mark, "en", { numeric: true }));
    let y = 0;
    text(B, "TITLE", [0, rowH * 1.4], th * 1.4, T("dwg.schedule"), "l");
    line(B, "TEXT", [0, y + rowH], [cols[5], y + rowH]);
    heads.forEach((hd, k) => text(B, "TEXT", [cols[k] + 60, y + rowH * 0.3], th, hd, "l"));
    line(B, "TEXT", [0, y], [cols[5], y]);
    for (const { d, n } of rows) {
      y -= rowH;
      const lng = d.kind === "column" ? `${d.bars.n}%%c${d.bars.d} (${d.bars.rho_pct}%)` : `${T("dwg.top")} ${d.bars.top_i.n}%%c${d.bars.top_i.d}/${d.bars.top_j.n}%%c${d.bars.top_j.d} ${T("dwg.bot")} ${d.bars.bottom.n}%%c${d.bars.bottom.d}`;
      [d.mark, `${Math.round(d.b * 1000)}x${Math.round(d.h * 1000)}`, lng, `%%c${d.stirrups.d}@${d.stirrups.s_end}/${d.stirrups.s_mid}`, String(n)].forEach((s, k) => text(B, "TEXT", [cols[k] + 60, y + rowH * 0.3], th, s, "l"));
      line(B, "TEXT", [0, y], [cols[5], y]);
    }
    cols.forEach(x => line(B, "TEXT", [x, y], [x, rowH]));
    y -= rowH * 1.6;
    for (const s of [`${P.project} · ${P.code} · ${P.concrete} / ${P.steel} · ${T("dwg.cover")} ${Math.round(P.cover_m * 1000)} mm`, T("dwg.units"), T("dwg.disclaimer")]) { text(B, "TEXT", [0, y], th, s, "l"); y -= rowH; }
    return B;
  }

  // ------------------------------------------------------------ assemble
  function build(P, T) {
    for (const d of Object.values(P.members)) { d.cover_mm = P.cover_m * 1000; d.free_centred = P.type === "free"; }
    const groups = { plans: [], sections: [], elevations: [], schedule: [] };
    if (P.type === "free") for (const v of ["xy", "xz", "yz"]) groups.plans.push(viewBlock(P, T, v));
    else for (let iz = 1; iz < P.grid.levels.length; iz++) groups.plans.push(planBlock(P, iz, T));
    const marks = new Map(); for (const d of Object.values(P.members)) if (!marks.has(d.mark)) marks.set(d.mark, d);
    const sorted = [...marks.values()].sort((a, b) => a.mark.localeCompare(b.mark, "en", { numeric: true }));
    const nameOf = {}; for (const [n, d] of Object.entries(P.members)) if (!nameOf[d.mark]) nameOf[d.mark] = n;
    // a member's bars: its own links / column bars plus every continuous line bar running through it
    const det = d => { const n = nameOf[d.mark]; return ((P.detail || {})[n] || []).concat(((P.memberChains || {})[n] || []).flatMap(id => (P.lines || {})[id] || [])); };
    for (const d of sorted) { if (d.kind === "column") groups.sections.push(sectionBlock(d, "col", T, det(d))); else { groups.sections.push(sectionBlock(d, "support", T, det(d))); groups.sections.push(sectionBlock(d, "mid", T, det(d))); } }
    for (const d of sorted) if (d.kind !== "column") groups.elevations.push(beamElevBlock(d, T, det(d), P));
    groups.schedule.push(scheduleBlock(P, T));
    if (P.schedule) groups.schedule.push(bbsBlock(P, T));
    // layout: rows in model space, top to bottom
    const placed = []; let cy = 0;
    const row = (blocks, gap, perRow) => {
      let x = 0, rowH = 0, k = 0;
      for (const B of blocks) {
        const w = B.maxx - B.minx, h = B.maxy - B.miny;
        if (perRow && k && k % perRow === 0) { cy -= rowH + gap; x = 0; rowH = 0; }
        placed.push({ B, dx: x - B.minx, dy: cy - B.maxy }); x += w + gap; rowH = Math.max(rowH, h); k++;
      }
      cy -= rowH + gap * 2;
    };
    row(groups.plans, 3000, 3); row(groups.sections, 400, 12); row(groups.elevations, 900, 2); row(groups.schedule, 1000, 1);
    return { groups, placed };
  }

  // ------------------------------------------------------------ DXF (R12)
  const enc = s => s.replace(/[^\x20-\x7e]/g, ch => "\\U+" + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0"));
  function toDXF(dwg) {
    const o = [];
    const g = (c, v) => o.push(String(c), typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : v);
    g(0, "SECTION"); g(2, "HEADER"); g(9, "$ACADVER"); g(1, "AC1009"); g(9, "$INSBASE"); g(10, 0); g(20, 0); g(30, 0); g(0, "ENDSEC");
    g(0, "SECTION"); g(2, "TABLES");
    g(0, "TABLE"); g(2, "LTYPE"); g(70, 1); g(0, "LTYPE"); g(2, "CONTINUOUS"); g(70, 0); g(3, "Solid line"); g(72, 65); g(73, 0); g(40, 0); g(0, "ENDTAB");
    g(0, "TABLE"); g(2, "LAYER"); g(70, Object.keys(LAYERS).length);
    for (const [n, c] of Object.entries(LAYERS)) { g(0, "LAYER"); g(2, n); g(70, 0); g(62, c); g(6, "CONTINUOUS"); }
    g(0, "ENDTAB"); g(0, "TABLE"); g(2, "STYLE"); g(70, 1); g(0, "STYLE"); g(2, "STANDARD"); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, "txt"); g(4, ""); g(0, "ENDTAB");
    g(0, "ENDSEC");
    g(0, "SECTION"); g(2, "ENTITIES");
    for (const { B, dx, dy } of dwg.placed) for (const e of B.p) {
      const X = x => x + dx, Y = y => y + dy;
      if (e.t === "line") { g(0, "LINE"); g(8, e.l); g(10, X(e.a[0])); g(20, Y(e.a[1])); g(30, 0); g(11, X(e.b[0])); g(21, Y(e.b[1])); g(31, 0); }
      else if (e.t === "circle") { g(0, "CIRCLE"); g(8, e.l); g(10, X(e.c[0])); g(20, Y(e.c[1])); g(30, 0); g(40, e.r); }
      else if (e.t === "pl") {
        if (e.fill && e.pts.length === 4) { g(0, "SOLID"); g(8, e.l); const q = e.pts; [[10, 20, q[0]], [11, 21, q[1]], [12, 22, q[3]], [13, 23, q[2]]].forEach(([a, b, p]) => { g(a, X(p[0])); g(b, Y(p[1])); }); g(30, 0); g(31, 0); g(32, 0); g(33, 0); }
        g(0, "POLYLINE"); g(8, e.l); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, e.closed ? 1 : 0);
        for (const p of e.pts) { g(0, "VERTEX"); g(8, e.l); g(10, X(p[0])); g(20, Y(p[1])); g(30, 0); }
        g(0, "SEQEND"); g(8, e.l);
      } else if (e.t === "disk") { // filled donut
        const r = e.d / 4; g(0, "POLYLINE"); g(8, e.l); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, 1); g(40, e.d / 2); g(41, e.d / 2);
        for (const sx of [-1, 1]) { g(0, "VERTEX"); g(8, e.l); g(10, X(e.c[0] + sx * r)); g(20, Y(e.c[1])); g(30, 0); g(40, e.d / 2); g(41, e.d / 2); g(42, 1); }
        g(0, "SEQEND"); g(8, e.l);
      } else if (e.t === "path") {
        g(0, "POLYLINE"); g(8, e.l); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, 0); g(40, e.w); g(41, e.w);
        const bulge = sg => { if (sg.t !== "A") return 0; const cz = (sg.m[0] - sg.a[0]) * (sg.b[1] - sg.m[1]) - (sg.m[1] - sg.a[1]) * (sg.b[0] - sg.m[0]); return Math.sign(cz) * Math.tan(sg.ang * Math.PI / 180 / 4); };
        for (const sg of e.segs) { g(0, "VERTEX"); g(8, e.l); g(10, X(sg.a[0])); g(20, Y(sg.a[1])); g(30, 0); const bu = bulge(sg); if (bu) g(42, bu); }
        const last = e.segs[e.segs.length - 1]; g(0, "VERTEX"); g(8, e.l); g(10, X(last.b[0])); g(20, Y(last.b[1])); g(30, 0);
        g(0, "SEQEND"); g(8, e.l);
      } else if (e.t === "text") {
        g(0, "TEXT"); g(8, e.l); g(10, X(e.p[0])); g(20, Y(e.p[1])); g(30, 0); g(40, e.h); g(1, enc(e.s)); if (e.rot) g(50, e.rot);
        if (e.al !== "l") { g(72, e.al === "c" ? 1 : 2); g(11, X(e.p[0])); g(21, Y(e.p[1])); g(31, 0); }
      }
    }
    g(0, "ENDSEC"); g(0, "EOF");
    return o.join("\r\n") + "\r\n";
  }

  // ------------------------------------------------------------ SVG
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  function toSVG(blocks, opts = {}) {
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (const { B, dx, dy } of blocks) { minx = Math.min(minx, B.minx + dx); maxx = Math.max(maxx, B.maxx + dx); miny = Math.min(miny, B.miny + dy); maxy = Math.max(maxy, B.maxy + dy); }
    const pad = (maxx - minx) * 0.02 + 50, W = maxx - minx + 2 * pad, H = maxy - miny + 2 * pad;
    const X = x => (x - minx + pad).toFixed(1), Y = y => (maxy - y + pad).toFixed(1);
    const sw = Math.max(W, H) / 900, solid = !!opts.standalone;
    const color = l => solid ? ({ AXIS: "#c0392b", CONCRETE: "#222", BEAM: "#666", REBAR: "#b3261e", STIRRUP: "#2d5b86", DIM: "#2f7d4f", TEXT: "#222", TITLE: "#222" })[l] : COL[l];
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" ${solid ? `width="${(W / 10).toFixed(0)}" height="${(H / 10).toFixed(0)}"` : ""} font-family="IBM Plex Sans, Noto Sans SC, sans-serif">`];
    if (solid) out.push(`<rect width="100%" height="100%" fill="#fff"/>`);
    for (const { B, dx, dy } of blocks) for (const e of B.p) {
      const c = color(e.l);
      if (e.t === "line") out.push(`<line x1="${X(e.a[0] + dx)}" y1="${Y(e.a[1] + dy)}" x2="${X(e.b[0] + dx)}" y2="${Y(e.b[1] + dy)}" stroke="${c}" stroke-width="${(sw * (e.l === "AXIS" ? 0.6 : e.l === "REBAR" ? 1.6 : 0.9)).toFixed(2)}"${e.l === "AXIS" ? ` stroke-dasharray="${(sw * 12).toFixed(1)} ${(sw * 4).toFixed(1)} ${(sw * 2).toFixed(1)} ${(sw * 4).toFixed(1)}"` : ""}/>`);
      else if (e.t === "circle") out.push(`<circle cx="${X(e.c[0] + dx)}" cy="${Y(e.c[1] + dy)}" r="${e.r}" fill="none" stroke="${c}" stroke-width="${sw.toFixed(2)}"/>`);
      else if (e.t === "disk") out.push(`<circle cx="${X(e.c[0] + dx)}" cy="${Y(e.c[1] + dy)}" r="${e.d / 2}" fill="${c}"/>`);
      else if (e.t === "pl") out.push(`<${e.closed ? "polygon" : "polyline"} points="${e.pts.map(p => X(p[0] + dx) + "," + Y(p[1] + dy)).join(" ")}" fill="${e.fill ? (solid ? "#bbb" : "var(--soft)") : "none"}" stroke="${c}" stroke-width="${sw.toFixed(2)}"/>`);
      else if (e.t === "path") {
        let dd = `M${X(e.segs[0].a[0] + dx)} ${Y(e.segs[0].a[1] + dy)}`;
        for (const sg of e.segs) {
          if (sg.t === "L") dd += ` L${X(sg.b[0] + dx)} ${Y(sg.b[1] + dy)}`;
          else { const cz = (sg.m[0] - sg.a[0]) * (sg.b[1] - sg.m[1]) - (sg.m[1] - sg.a[1]) * (sg.b[0] - sg.m[0]); dd += ` A${sg.r.toFixed(1)} ${sg.r.toFixed(1)} 0 0 ${cz > 0 ? 1 : 0} ${X(sg.b[0] + dx)} ${Y(sg.b[1] + dy)}`; }
        }
        out.push(`<path d="${dd}" fill="none" stroke="${c}" stroke-width="${Math.max(e.w, sw * 0.8).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
      else if (e.t === "text") {
        const x = X(e.p[0] + dx), y = Y(e.p[1] + dy);
        out.push(`<text x="${x}" y="${y}" font-size="${e.h.toFixed(0)}" fill="${c}" text-anchor="${e.al === "c" ? "middle" : e.al === "r" ? "end" : "start"}"${e.rot ? ` transform="rotate(${-e.rot} ${x} ${y})"` : ""}>${esc(e.s.replace(/%%c/g, "Ø"))}</text>`);
      }
    }
    out.push("</svg>");
    return out.join("");
  }

  // ------------------------------------------------------------ ZIP (store)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const te = new TextEncoder(), parts = [], central = []; let off = 0;
    const d = new Date(), dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    for (const f of files) {
      const name = te.encode(f.name), data = typeof f.data === "string" ? te.encode(f.data) : f.data, crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, tm, true); h.setUint16(12, dt, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, tm, true); c.setUint16(14, dt, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const csize = central.reduce((s, a) => s + a.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: "application/zip" });
  }
  return { build, toDXF, toSVG, zip, crc32 };
})();
if (typeof module !== "undefined") module.exports = DWG;
