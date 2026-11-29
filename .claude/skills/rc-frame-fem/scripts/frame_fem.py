"""3D reinforced-concrete frame finite-element model (PyNite).

Input coordinates (model.json): x, y horizontal, z vertical (up).
PyNite uses Y as the vertical axis, so internally: X = x, Y = z, Z = y.

Load cases
    G   self weight of beams/columns/slabs + finishes + facade line loads
    Q   imposed (live) load
    EX/EY  equivalent static seismic forces   (lateral.type == "seismic")
    WX/WY  wind forces                          (lateral.type == "wind")
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from Pynite import FEModel3D

from codes import GAMMA_CONCRETE, load_combinations, materials, seismic_coefficient, default_materials


@dataclass
class Member:
    name: str
    kind: str            # "column" | "beam_x" | "beam_y"
    i: tuple             # (x, y, z) user coords
    j: tuple
    b: float             # width  (column: dimension along x)
    h: float             # depth  (column: dimension along y)
    level: int = 0       # storey index (beam: level it sits on; column: storey below level)
    line: str = ""       # grid line label for drawings, e.g. "Y=0.0"

    @property
    def length(self) -> float:
        return float(np.linalg.norm(np.subtract(self.j, self.i)))


@dataclass
class Frame:
    cfg: dict
    nodes: dict = field(default_factory=dict)    # name -> (x, y, z)
    members: dict = field(default_factory=dict)  # name -> Member
    level_weight: dict = field(default_factory=dict)  # level index -> seismic weight W [kN]
    lateral_forces: dict = field(default_factory=dict)  # case -> {level: F}


def _node_name(ix, iy, iz):
    return f"N{ix}_{iy}_{iz}"


def _sec(cfg, key, default):
    s = cfg.get("sections", {}).get(key, default)
    return float(s["b"]), float(s["h"])


def build_frame(cfg: dict) -> Frame:
    """Generate nodes and members from the grid definition."""
    g = cfg["grid"]
    xs, ys, zs = [float(v) for v in g["x"]], [float(v) for v in g["y"]], [float(v) for v in g["levels"]]
    omit = set(cfg.get("omit", []))
    fr = Frame(cfg)
    col_b, col_h = _sec(cfg, "column", {"b": 0.4, "h": 0.4})
    bx_b, bx_h = _sec(cfg, "beam_x", cfg.get("sections", {}).get("beam", {"b": 0.3, "h": 0.55}))
    by_b, by_h = _sec(cfg, "beam_y", cfg.get("sections", {}).get("beam", {"b": 0.3, "h": 0.55}))
    over = cfg.get("member_overrides", {})

    for iz, z in enumerate(zs):
        for iy, y in enumerate(ys):
            for ix, x in enumerate(xs):
                fr.nodes[_node_name(ix, iy, iz)] = (x, y, z)

    def add(m: Member):
        if m.name in omit:
            return
        if m.name in over:
            m.b = float(over[m.name].get("b", m.b))
            m.h = float(over[m.name].get("h", m.h))
        fr.members[m.name] = m

    for iz in range(1, len(zs)):
        for iy, y in enumerate(ys):
            for ix, x in enumerate(xs):
                add(Member(f"C{ix}_{iy}_{iz}", "column", (x, y, zs[iz - 1]), (x, y, zs[iz]),
                           col_b, col_h, iz, f"X={x:g}/Y={y:g}"))
        for iy, y in enumerate(ys):
            for ix in range(len(xs) - 1):
                add(Member(f"BX{ix}_{iy}_{iz}", "beam_x", (xs[ix], y, zs[iz]), (xs[ix + 1], y, zs[iz]),
                           bx_b, bx_h, iz, f"Y={y:g}"))
        for ix, x in enumerate(xs):
            for iy in range(len(ys) - 1):
                add(Member(f"BY{ix}_{iy}_{iz}", "beam_y", (x, ys[iy], zs[iz]), (x, ys[iy + 1], zs[iz]),
                           by_b, by_h, iz, f"X={x:g}"))
    # keep only members connected to the ground (rigid joints); floating pieces are dropped
    adj = {}
    for m in fr.members.values():
        adj.setdefault(m.i, []).append(m.j); adj.setdefault(m.j, []).append(m.i)
    seen = {p for p in adj if abs(p[2] - zs[0]) < 1e-9}
    stack = list(seen)
    while stack:
        for q in adj[stack.pop()]:
            if q not in seen:
                seen.add(q); stack.append(q)
    fr.dropped = [n for n, m in fr.members.items() if m.i not in seen]
    for n in fr.dropped:
        del fr.members[n]
    used = set()
    for m in fr.members.values():
        used.add(m.i); used.add(m.j)
    fr.nodes = {k: v for k, v in fr.nodes.items() if v in used}
    # slab panels whose edge beams are missing carry no slab
    sl = cfg.setdefault("slab", {})
    panels = {tuple(p) for p in sl.get("omit_panels", [])}
    for iz in range(1, len(zs)):
        for iy in range(len(ys) - 1):
            for ix in range(len(xs) - 1):
                edges = (f"BX{ix}_{iy}_{iz}", f"BX{ix}_{iy + 1}_{iz}", f"BY{ix}_{iy}_{iz}", f"BY{ix + 1}_{iy}_{iz}")
                if any(e not in fr.members for e in edges):
                    panels.add((ix, iy, iz))
    sl["omit_panels"] = sorted(list(p) for p in panels)
    return fr


def _P(p):  # user (x,y,z) -> PyNite (X,Y,Z)
    return p[0], p[2], p[1]


def _section_props(m: Member):
    """Return A, Iy, Iz, J for PyNite local axes."""
    b, h = m.b, m.h
    A = b * h
    if m.kind == "column":
        # local y = -X(user x), local z = user y  -> Mz bends across user-x dimension (b)
        Iz = h * b ** 3 / 12.0
        Iy = b * h ** 3 / 12.0
    else:
        # beams: local y = vertical; Mz is the major (gravity) moment
        Iz = b * h ** 3 / 12.0
        Iy = h * b ** 3 / 12.0
    a, c = max(b, h), min(b, h)
    J = a * c ** 3 * (1 / 3 - 0.21 * c / a * (1 - c ** 4 / (12 * a ** 4)))
    return A, Iy, Iz, J


def _panel_edge_loads(lx: float, ly: float, q: float):
    """Two-way slab tributary loads (45-degree yield lines).

    Returns piecewise-linear load definitions [(x1, x2, w1, w2), ...] along the
    x-edges (length lx) and y-edges (length ly) for one side of the panel.
    """
    a = min(lx, ly)
    peak = q * a / 2.0

    def edge(L):
        if L <= a + 1e-9:  # triangle
            return [(0, L / 2, 0, peak), (L / 2, L, peak, 0)]
        return [(0, a / 2, 0, peak), (a / 2, L - a / 2, peak, peak), (L - a / 2, L, peak, 0)]

    return edge(lx), edge(ly)


def build_model(fr: Frame, gravity: bool = True, lateral: str | None = None,
                directions=("x", "y")):
    cfg = fr.cfg
    code = cfg.get("code", "EC2").upper()
    dc, ds = default_materials(code)
    mat = materials(code, cfg.get("concrete", dc), cfg.get("steel", ds))
    E = mat["Ec"] * 1000.0  # kPa
    G = E / (2 * 1.2)
    crack = cfg.get("options", {}).get("cracked", True)
    k_beam, k_col = (0.5, 0.7) if crack else (1.0, 1.0)

    m = FEModel3D()
    for name, p in fr.nodes.items():
        m.add_node(name, *_P(p))
    m.add_material("RC", E, G, 0.2, GAMMA_CONCRETE)

    loc = {v: k for k, v in fr.nodes.items()}
    for mb in fr.members.values():
        A, Iy, Iz, J = _section_props(mb)
        k = k_col if mb.kind == "column" else k_beam
        sec = f"S_{mb.name}"
        m.add_section(sec, A, Iy * k, Iz * k, J * k)
        m.add_member(mb.name, loc[mb.i], loc[mb.j], "RC", sec)

    zmin = min(p[2] for p in fr.nodes.values())
    for name, p in fr.nodes.items():
        if abs(p[2] - zmin) < 1e-6:
            m.def_support(name, True, True, True, True, True, True)

    # ------------------------------------------------------------ gravity cases
    xs = [float(v) for v in cfg["grid"]["x"]]
    ys = [float(v) for v in cfg["grid"]["y"]]
    zs = [float(v) for v in cfg["grid"]["levels"]]
    slab = cfg.get("slab", {})
    t = float(slab.get("thickness", 0.15))
    loads = cfg.get("loads", {})
    top = len(zs) - 1
    W = {iz: 0.0 for iz in range(1, len(zs))}  # seismic weight per level
    Qlev = {iz: 0.0 for iz in range(1, len(zs))}
    omit_panels = set(tuple(p) for p in slab.get("omit_panels", []))

    def gk(iz):
        fin = float(loads.get("roof_finishes_kPa" if iz == top else "finishes_kPa", 1.5))
        return t * GAMMA_CONCRETE + fin

    def qk(iz):
        return float(loads.get("roof_live_kPa" if iz == top else "live_kPa", 2.0))

    def add_piecewise(member, pieces, factor, case, reverse=False):
        if member not in fr.members:
            return
        L = fr.members[member].length
        for x1, x2, w1, w2 in pieces:
            if reverse:
                x1, x2, w1, w2 = L - x2, L - x1, w2, w1
            m.add_member_dist_load(member, "FY", -w1 * factor, -w2 * factor, x1, x2, case=case)

    for iz in range(1, len(zs)):
        for iy in range(len(ys) - 1):
            for ix in range(len(xs) - 1):
                if (ix, iy, iz) in omit_panels:
                    continue
                lx, ly = xs[ix + 1] - xs[ix], ys[iy + 1] - ys[iy]
                for case, q in (("G", gk(iz)), ("Q", qk(iz))):
                    ex, ey = _panel_edge_loads(lx, ly, q)
                    for beam in (f"BX{ix}_{iy}_{iz}", f"BX{ix}_{iy + 1}_{iz}"):
                        add_piecewise(beam, ex, 1.0, case)
                    for beam in (f"BY{ix}_{iy}_{iz}", f"BY{ix + 1}_{iy}_{iz}"):
                        add_piecewise(beam, ey, 1.0, case)
                W[iz] += gk(iz) * lx * ly
                Qlev[iz] += qk(iz) * lx * ly

    facade = float(loads.get("facade_line_kN_m", 0.0))
    for mb in fr.members.values():
        if mb.kind == "column":
            w = mb.b * mb.h * GAMMA_CONCRETE
            m.add_member_dist_load(mb.name, "FY", -w, -w, case="G", self_weight=True)
            W[mb.level] += w * mb.length / 2
            if mb.level - 1 >= 1:
                W[mb.level - 1] += w * mb.length / 2
        else:
            w = mb.b * max(mb.h - t, 0.0) * GAMMA_CONCRETE
            on_edge = (mb.kind == "beam_x" and mb.i[1] in (ys[0], ys[-1])) or \
                      (mb.kind == "beam_y" and mb.i[0] in (xs[0], xs[-1]))
            if on_edge and mb.level != top:
                w += facade
            m.add_member_dist_load(mb.name, "FY", -w, -w, case="G")
            W[mb.level] += w * mb.length

    # ------------------------------------------------------------ lateral cases
    lat = dict(cfg.get("lateral", {}))
    ltype = (lateral or lat.get("type", "none")).lower()
    lat_cases = []
    code_c = load_combinations(code, gravity, [], ltype)
    psi2 = code_c["psi2"]
    level_W = {iz: W[iz] + psi2 * Qlev[iz] for iz in W}
    fr.level_weight = level_W
    level_nodes = {iz: [n for n, p in fr.nodes.items() if abs(p[2] - zs[iz]) < 1e-6] for iz in W}

    if ltype == "seismic":
        Cs = seismic_coefficient(code, lat)
        Wtot = sum(level_W.values())
        V = Cs * Wtot
        denom = sum(level_W[iz] * (zs[iz] - zs[0]) for iz in level_W)
        for d in directions:
            case = f"E{d.upper()}"
            lat_cases.append(case)
            fr.lateral_forces[case] = {}
            for iz in level_W:
                F = V * level_W[iz] * (zs[iz] - zs[0]) / denom
                fr.lateral_forces[case][iz] = F
                for n in level_nodes[iz]:
                    m.add_node_load(n, "FX" if d == "x" else "FZ", F / len(level_nodes[iz]), case=case)
        fr.lateral_forces["_info"] = {"Cs": Cs, "W_total": Wtot, "V_base": V}
    elif ltype == "wind":
        qp = float(lat.get("q_kPa", 0.8))
        cf = float(lat.get("Cf", 1.3))
        for d in directions:
            case = f"W{d.upper()}"
            lat_cases.append(case)
            fr.lateral_forces[case] = {}
            width = (ys[-1] - ys[0]) if d == "x" else (xs[-1] - xs[0])
            for iz in level_W:
                below = (zs[iz] - zs[iz - 1]) / 2
                above = (zs[iz + 1] - zs[iz]) / 2 if iz < top else float(lat.get("parapet_m", 0.0))
                F = qp * cf * width * (below + above)
                fr.lateral_forces[case][iz] = F
                for n in level_nodes[iz]:
                    m.add_node_load(n, "FX" if d == "x" else "FZ", F / len(level_nodes[iz]), case=case)
        fr.lateral_forces["_info"] = {"q_kPa": qp, "Cf": cf}

    combos = load_combinations(code, gravity, lat_cases, ltype)
    if not combos["uls"]:
        raise ValueError("No load combination: enable gravity and/or a lateral load type.")
    for name, f in combos["uls"].items():
        m.add_load_combo(name, f, combo_tags=["ULS"])
    for name, f in combos["sls"].items():
        m.add_load_combo(name, f, combo_tags=["SLS"])
    return m, mat, combos, ltype


def analyze(fr: Frame, gravity=True, lateral=None, directions=("x", "y"), n_points=21):
    model, mat, combos, ltype = build_model(fr, gravity, lateral, directions)
    model.analyze_linear(check_statics=False)

    res = {"members": {}, "drift": {}, "reactions": {}}
    for name, mb in fr.members.items():
        pm = model.members[name]
        r = {"kind": mb.kind, "combos": {}}
        for c in combos["uls"]:
            Mz = pm.moment_array("Mz", n_points, c)[1]
            Vy = pm.shear_array("Fy", n_points, c)[1]
            N = pm.axial_array(n_points, c)[1]
            if mb.kind == "column":
                My = pm.moment_array("My", n_points, c)[1]
                # PyNite axial_array: positive = compression (verified against reactions)
                r["combos"][c] = {
                    "N_max_comp": float(max(N.max(), 0.0)),
                    "N_min_comp": float(N.min()),  # negative = tension
                    "M_about_y_dir": float(np.max(np.abs(Mz))),  # bending across dimension b (x)
                    "M_about_x_dir": float(np.max(np.abs(My))),  # bending across dimension h (y)
                    "V": float(max(np.max(np.abs(Vy)), np.max(np.abs(pm.shear_array("Fz", n_points, c)[1])))),
                }
            else:
                r["combos"][c] = {
                    "M_sag": float(max(np.max(-Mz), 0.0)),
                    "M_hog": float(max(np.max(Mz), 0.0)),
                    "M_hog_i": float(max(Mz[0], 0.0)),
                    "M_hog_j": float(max(Mz[-1], 0.0)),
                    "V": float(np.max(np.abs(Vy))),
                    "N": float(np.max(np.abs(N))),
                    "diagram": [float(v) for v in -Mz],
                }
        # SLS deflection for beams (relative, mid-span)
        if mb.kind != "column" and "SLS_char" in combos["sls"]:
            d = pm.rel_deflection_array("dy", n_points, "SLS_char")[1]
            r["defl_sls_mm"] = float(np.max(np.abs(d)) * 1000)
        res["members"][name] = r

    zs = [float(v) for v in fr.cfg["grid"]["levels"]]
    for c in combos["sls"]:
        if c == "SLS_char":
            continue
        per = []
        for iz in range(1, len(zs)):
            def avg(level):
                ns = [n for n, p in fr.nodes.items() if abs(p[2] - zs[level]) < 1e-6]
                ux = np.mean([model.nodes[n].DX[c] for n in ns])
                uy = np.mean([model.nodes[n].DZ[c] for n in ns])
                return ux, uy
            ux1, uy1 = avg(iz)
            ux0, uy0 = avg(iz - 1) if iz > 1 else (0.0, 0.0)
            h = zs[iz] - zs[iz - 1]
            per.append({"level": iz, "ux_mm": ux1 * 1000, "uy_mm": uy1 * 1000,
                        "drift_ratio": max(abs(ux1 - ux0), abs(uy1 - uy0)) / h})
        res["drift"][c] = per

    first = next(iter(combos["uls"]))
    for n, p in fr.nodes.items():
        nd = model.nodes[n]
        if abs(p[2] - zs[0]) < 1e-6:
            res["reactions"][n] = {c: {"Fz": nd.RxnFY[c], "Fx": nd.RxnFX[c], "Fy": nd.RxnFZ[c]}
                                   for c in combos["uls"]}
    res["meta"] = {
        "code": mat["code"], "concrete": mat["concrete"], "steel": mat["steel"],
        "gravity": gravity, "lateral": ltype, "directions": list(directions),
        "combos": combos["uls"], "sls_combos": combos["sls"],
        "level_weight_kN": fr.level_weight,
        "lateral_forces_kN": fr.lateral_forces, "first_combo": first,
    }
    return model, res, mat
