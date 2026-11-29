"""Simplified ULS reinforced-concrete design of frame members.

Beams   : flexure (rectangular stress block, with ductility limit on x/d),
          shear stirrups, minimum / maximum steel, bar selection.
Columns : N + biaxial bending, strain-compatibility interaction per axis +
          load-contour combination (EN 1992-1-1 eq. 5.39), minimum
          eccentricity, slenderness flag, ties.

This is a PRELIMINARY design aid. It ignores second-order effects, torsion,
capacity design, anchorage/lap detailing and crack-width checks. A licensed
engineer must verify any result before construction.
"""
from __future__ import annotations

import math

from codes import BAR_DIAMETERS, STIRRUP_DIAMETERS, bar_area

MM = 1000.0


# ====================================================================== beams
def _xlim_ratio(mat):
    # EC2 ductility (no redistribution, <= C50): x/d <= 0.45
    # GB 50010: xi_b = 0.518 (HRB400) / 0.482 (HRB500) => x/h0 = xi_b / beta1
    if mat["code"] == "EC2":
        return 0.45
    return (0.482 if mat["fyk"] >= 500 else 0.518) / mat["lam"]


def flexure_As(M_kNm, b, d, mat, d2=50.0):
    """Required tension steel (and compression steel) [mm2] for moment M."""
    M = abs(M_kNm) * 1e6  # Nmm
    if M < 1e-6:
        return 0.0, 0.0
    lam, eta, fcd, fyd = mat["lam"], mat["eta"], mat["fcd"], mat["fyd"]
    xlim = _xlim_ratio(mat) * d
    Mlim = eta * fcd * b * lam * xlim * (d - lam * xlim / 2)
    if M <= Mlim:
        disc = d * d - 2 * M / (eta * fcd * b)
        y = d - math.sqrt(max(disc, 0.0))  # y = lam * x
        z = min(d - y / 2, 0.95 * d)
        return M / (fyd * z), 0.0
    As2 = (M - Mlim) / (fyd * (d - d2))
    As1 = Mlim / (fyd * (d - lam * xlim / 2)) + As2
    return As1, As2


def beam_As_min(b, h, d, mat):
    if mat["code"] == "EC2":
        return max(0.26 * mat["fctm"] / mat["fyk"] * b * d, 0.0013 * b * d)
    return max(0.002, 0.45 * mat["fctd"] / mat["fyd"]) * b * h


def choose_bars(As_req, b, cover, d_st, n_min=2, max_layers=2):
    """Pick (n, diameter, layers) with minimal area >= As_req that fits."""
    best = None
    for phi in BAR_DIAMETERS:
        if phi > 32:
            continue
        clear = max(phi, 25.0)
        n_fit = int((b - 2 * cover - 2 * d_st + clear) // (phi + clear))
        if n_fit < 2:
            continue
        for layers in range(1, max_layers + 1):
            n_need = max(n_min, math.ceil(As_req / bar_area(phi)))
            if n_need <= n_fit * layers:
                area = n_need * bar_area(phi)
                key = (layers, area)
                if best is None or key < best[0]:
                    best = (key, {"n": n_need, "d": phi, "layers": layers, "As": round(area)})
                break
    return best[1] if best else None


def stirrups(V_kN, b, d, h, As_l, mat, seismic, n_legs=2):
    """Return stirrup diameter/spacing (mm) and shear check info."""
    V = abs(V_kN) * 1e3
    fck, fcd, fywd, fyk = mat["fck"], mat["fcd"], mat["fywd"], mat["fyk"]
    if mat["code"] == "EC2":
        k = min(1 + math.sqrt(200 / d), 2.0)
        rho = min(As_l / (b * d), 0.02)
        vmin = 0.035 * k ** 1.5 * math.sqrt(fck)
        VRdc = max(0.12 * k * (100 * rho * fck) ** (1 / 3), vmin) * b * d
        cot = 2.5
        nu1 = 0.6 * (1 - fck / 250)
        VRdmax = b * 0.9 * d * nu1 * fcd / (cot + 1 / cot)
        if V > VRdmax:  # try steeper strut
            cot = 1.0
            VRdmax = b * 0.9 * d * nu1 * fcd / 2
        Asw_s = max(V / (0.9 * d * fywd * cot) if V > VRdc else 0.0,
                    0.08 * math.sqrt(fck) / fyk * b)
        smax = min(0.75 * d, 300.0)
    else:
        ft = mat["fctd"]
        VRdc = 0.7 * ft * b * d
        VRdmax = 0.25 * mat["fcd"] * b * d
        Asw_s = max((V - VRdc) / (fywd * d) if V > VRdc else 0.0, 0.24 * ft / fywd * b)
        smax = 200.0 if h <= 500 else (250.0 if h <= 800 else 300.0)
    ok = V <= VRdmax
    for phi in STIRRUP_DIAMETERS:
        s = n_legs * bar_area(phi) / max(Asw_s, 1e-9)
        s = min(s, smax)
        s = math.floor(s / 25) * 25
        if s >= 100:
            break
    s = max(s, 75)
    s_end = s
    end_len = 0.0
    if seismic:
        s_end = min(s, h / 4, 150.0)
        s_end = max(math.floor(s_end / 25) * 25, 75)
        end_len = max(1.5 * h, 500.0)
    return {"d": phi, "legs": n_legs, "s_mid": int(s), "s_end": int(s_end),
            "end_len": round(end_len), "VEd_kN": round(V / 1e3, 1),
            "VRdc_kN": round(VRdc / 1e3, 1), "VRdmax_kN": round(VRdmax / 1e3, 1), "ok": ok}


def design_beam(name, mem, env, mat, seismic):
    b, h = mem["b"] * MM, mem["h"] * MM
    cover = mat["cover"] * MM
    d_st = 10.0
    d = h - cover - d_st - 10.0
    out = {"checks": [], "ok": True}
    req = {}
    for key, M in (("bottom", env["M_sag"]), ("top_i", env["M_hog_i"]), ("top_j", env["M_hog_j"])):
        As1, As2 = flexure_As(M, b, d, mat)
        req[key] = (As1, As2)
    As_min = beam_As_min(b, h, d, mat)
    As_max = 0.04 * b * h
    bars = {}
    for key, (As1, As2) in req.items():
        As = max(As1, As_min)
        sel = choose_bars(As, b, cover, d_st)
        if sel is None or As > As_max:
            out["ok"] = False
            out["checks"].append(f"{key}: As_req={As:.0f}mm2 cannot be placed / > 4% -> enlarge section")
            sel = sel or {"n": 2, "d": 32, "layers": 2, "As": round(2 * bar_area(32))}
        if As2 > 0:
            out["checks"].append(f"{key}: compression steel {As2:.0f}mm2 needed (x/d limit) - consider deeper beam")
        sel["As_req"] = round(As)
        bars[key] = sel
    # continuous top bars: 2 bars of the larger end diameter (corner bars)
    phi_top = max(bars["top_i"]["d"], bars["top_j"]["d"])
    bars["top_cont"] = {"n": 2, "d": phi_top, "layers": 1, "As": round(2 * bar_area(phi_top))}
    st = stirrups(env["V"], b, d, h, bars["bottom"]["As"], mat, seismic)
    if not st["ok"]:
        out["ok"] = False
        out["checks"].append(f"shear V={st['VEd_kN']}kN > VRd,max={st['VRdmax_kN']}kN -> widen section")
    out.update({"d_eff": round(d), "As_min": round(As_min), "bars": bars, "stirrups": st,
                "M_sag": round(env["M_sag"], 1), "M_hog_i": round(env["M_hog_i"], 1),
                "M_hog_j": round(env["M_hog_j"], 1), "V": round(env["V"], 1)})
    L = mem["length"]
    if env.get("defl_sls_mm") is not None:
        lim = L * 1000 / 250
        out["deflection"] = {"sls_mm": round(env["defl_sls_mm"], 1), "limit_mm": round(lim, 1),
                             "ok": env["defl_sls_mm"] <= lim}
        if env["defl_sls_mm"] > lim:
            out["checks"].append("deflection > L/250 (short-term, cracked EI)")
    out["extra_top_len"] = round(L * 1000 / (4 if mat["code"] == "EC2" else 3))
    return out


# ==================================================================== columns
def _column_layout(b, h, cover, d_st, phi, nb, nh):
    """Bar coordinates (mm, origin at section centre). nb bars along b faces, nh along h faces."""
    a = cover + d_st + phi / 2
    xs = [-b / 2 + a + i * (b - 2 * a) / (nb - 1) for i in range(nb)]
    ys = [-h / 2 + a + j * (h - 2 * a) / (nh - 1) for j in range(nh)]
    pts = set()
    for x in xs:
        pts.add((round(x, 1), round(ys[0], 1))); pts.add((round(x, 1), round(ys[-1], 1)))
    for y in ys:
        pts.add((round(xs[0], 1), round(y, 1))); pts.add((round(xs[-1], 1), round(y, 1)))
    return sorted(pts)


def _uniaxial_MRd(N, B, D, bars_1d, mat):
    """Moment capacity [Nmm] about the section centroid for axial N [N] (compression +).

    D: section depth in bending direction, B: width; bars_1d: [(depth_from_top, area)].
    Returns None if N exceeds the axial capacity.
    """
    lam, eta, fcd, fyd, Es, ecu = mat["lam"], mat["eta"], mat["fcd"], mat["fyd"], mat["Es"], mat["eps_cu"]

    def forces(x):
        yc = min(lam * x, D)
        Fc = eta * fcd * B * yc
        Mc = Fc * (D / 2 - yc / 2)
        Fs = Ms = 0.0
        for di, A in bars_1d:
            eps = ecu * (x - di) / x
            sig = max(min(Es * eps, fyd), -fyd)
            if di < yc:  # displaced concrete
                sig -= eta * fcd
            Fs += sig * A
            Ms += sig * A * (D / 2 - di)
        return Fc + Fs, Mc + Ms

    lo, hi = 1e-3 * D, 1e3 * D
    if N > forces(hi)[0] or N < forces(lo)[0]:
        return None
    for _ in range(80):
        mid = 0.5 * (lo + hi)
        if forces(mid)[0] < N:
            lo = mid
        else:
            hi = mid
    return forces(0.5 * (lo + hi))[1]


def column_check(N_kN, Mx_kNm, My_kNm, b, h, bars, phi, mat):
    """Biaxial utilisation. Mx: moment bending across dimension b (about y axis); My across h."""
    A = bar_area(phi)
    N = N_kN * 1e3
    # bending across b (moment vector along y): depth = b, width = h, coordinate = x
    bx = [(b / 2 - x, A) for x, _ in bars]
    by = [(h / 2 - y, A) for _, y in bars]
    e0b, e0h = max(b / 30, 20.0), max(h / 30, 20.0)
    MEd_b = max(abs(Mx_kNm) * 1e6, abs(N) * e0b)
    MEd_h = max(abs(My_kNm) * 1e6, abs(N) * e0h)
    MRd_b = _uniaxial_MRd(N, h, b, bx, mat)
    MRd_h = _uniaxial_MRd(N, b, h, by, mat)
    if not MRd_b or not MRd_h or MRd_b <= 0 or MRd_h <= 0:
        return 9.99
    NRd = b * h * mat["eta"] * mat["fcd"] + len(bars) * A * mat["fyd"]
    r = max(N, 0) / NRd
    a = 1.0 if r <= 0.1 else (2.0 if r >= 1.0 else (1.0 + (r - 0.1) / 0.6 * 0.5 if r <= 0.7 else 1.5 + (r - 0.7) / 0.3 * 0.5))
    return (MEd_b / MRd_b) ** a + (MEd_h / MRd_h) ** a


def design_column(name, mem, env_list, mat, seismic):
    b, h = mem["b"] * MM, mem["h"] * MM
    cover = mat["cover"] * MM
    d_st = 8.0 if b <= 400 and h <= 400 else 10.0
    Ac = b * h
    if mat["code"] == "EC2":
        rho_min = 0.01 if seismic else 0.002
    else:
        rho_min = 0.007 if seismic else 0.006
    Nmax = max(e["N_max_comp"] for e in env_list)
    As_min = max(rho_min * Ac, 0.1 * Nmax * 1e3 / mat["fyd"] if mat["code"] == "EC2" else 0)
    s_max = 200.0 if seismic else 300.0
    cands = []
    for phi in [16, 20, 25, 28, 32]:
        a = cover + d_st + phi / 2
        for nb in range(2, 8):
            for nh in range(2, 8):
                sb = (b - 2 * a) / (nb - 1)
                sh = (h - 2 * a) / (nh - 1)
                if sb - phi < max(phi, 25) or sh - phi < max(phi, 25):
                    continue
                if sb > s_max or sh > s_max:  # max bar centre spacing
                    continue
                n = 2 * (nb + nh) - 4
                As = n * bar_area(phi)
                if As < As_min or As > 0.04 * Ac:
                    continue
                cands.append((As, phi, nb, nh))
    cands.sort()
    chosen, util, gov = None, None, None
    for As, phi, nb, nh in cands:
        bars = _column_layout(b, h, cover, d_st, phi, nb, nh)
        worst, wc = 0.0, None
        for e in env_list:
            for N in (e["N_max_comp"], e["N_min_comp"]):
                u = column_check(N, e["M_about_y_dir"], e["M_about_x_dir"], b, h, bars, phi, mat)
                if u > worst:
                    worst, wc = u, e["combo"]
            if worst > 1.0:
                break
        if worst <= 1.0:
            chosen, util, gov = (phi, nb, nh, bars, As), worst, wc
            break
    out = {"checks": [], "ok": chosen is not None}
    if chosen is None:
        out["checks"].append("no bar arrangement <= 4% satisfies N-M interaction -> enlarge section")
        phi, nb, nh = 32, 4, 4
        bars = _column_layout(b, h, cover, d_st, phi, nb, nh)
        chosen = (phi, nb, nh, bars, len(bars) * bar_area(phi))
        util = float("nan")
    phi, nb, nh, bars, As = chosen
    L = mem["length"] * MM
    lam_sl = 3.46 * L / min(b, h)
    if lam_sl > 25:
        out["checks"].append(f"slenderness lambda={lam_sl:.0f} > 25: second-order effects not included")
    s_tie = min(20 * phi if mat["code"] == "EC2" else 15 * phi, min(b, h), 400 if mat["code"] == "EC2" else 300)
    s_tie = math.floor(s_tie / 25) * 25
    s_end = s_tie
    end_len = 0.0
    if seismic:
        s_end = min(s_tie, 8 * phi, 150.0, min(b, h) / 2)
        s_end = max(math.floor(s_end / 25) * 25, 75)
        end_len = max(max(b, h), L / 6, 500.0)
    Vmax = max(e["V"] for e in env_list)
    st = stirrups(Vmax, min(b, h), max(b, h) - cover - 20, max(b, h), As / 2, mat, False)
    s_mid = min(s_tie, st["s_mid"])
    out.update({
        "bars": {"d": phi, "nb": nb, "nh": nh, "n": len(bars), "As": round(As),
                 "rho_pct": round(100 * As / Ac, 2), "xy": bars},
        "stirrups": {"d": max(d_st, phi / 4 if mat["code"] == "EC2" else 8), "s_mid": int(s_mid),
                     "s_end": int(min(s_end, s_mid)), "end_len": round(end_len)},
        "N_max": round(Nmax, 1), "utilisation": round(util, 3) if util == util else None,
        "governing_combo": gov, "slenderness": round(lam_sl, 1),
        "V": round(Vmax, 1),
    })
    return out


# =================================================================== driver
def design_all(frame, results, mat, seismic):
    design = {}
    for name, mb in frame.members.items():
        r = results["members"][name]
        mem = {"kind": mb.kind, "b": mb.b, "h": mb.h, "i": list(mb.i), "j": list(mb.j),
               "length": mb.length, "level": mb.level, "line": mb.line}
        if mb.kind == "column":
            env = [{**v, "combo": c} for c, v in r["combos"].items()]
            d = design_column(name, mem, env, mat, seismic)
        else:
            cs = r["combos"].values()
            env = {"M_sag": max(c["M_sag"] for c in cs), "M_hog_i": max(c["M_hog_i"] for c in cs),
                   "M_hog_j": max(c["M_hog_j"] for c in cs), "V": max(c["V"] for c in cs),
                   "defl_sls_mm": r.get("defl_sls_mm")}
            d = design_beam(name, mem, env, mat, seismic)
        design[name] = {**mem, **d}
    _assign_marks(design)
    return design


def _assign_marks(design):
    """Group identical members (same section + reinforcement) under one mark."""
    groups = {}
    for name, d in design.items():
        if d["kind"] == "column":
            key = ("C", d["b"], d["h"], d["bars"]["d"], d["bars"]["nb"], d["bars"]["nh"],
                   d["stirrups"]["s_end"], d["stirrups"]["s_mid"])
        else:
            bb = d["bars"]
            key = ("B", d["b"], d["h"], round(d["length"], 2), bb["bottom"]["n"], bb["bottom"]["d"],
                   max(bb["top_i"]["n"], bb["top_j"]["n"]), bb["top_i"]["d"],
                   d["stirrups"]["s_end"], d["stirrups"]["s_mid"])
        groups.setdefault(key, []).append(name)
    counters = {"C": 0, "B": 0}
    for key in sorted(groups, key=lambda k: (k[0], str(k[1:]))):
        counters[key[0]] += 1
        mark = f"{'KZ' if key[0] == 'C' else 'KL'}{counters[key[0]]}"
        for n in groups[key]:
            design[n]["mark"] = mark
