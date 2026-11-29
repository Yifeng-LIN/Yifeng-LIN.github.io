"""Design-code data: materials, partial factors and load combinations.

Supported codes
---------------
EC2      Eurocode (EN 1990 / EN 1992-1-1 / EN 1998-1 simplified)
GB50010  Chinese codes (GB 55001-2021 / GB 50010-2010(2015) / GB 50011-2010(2016) simplified)

Units: kN, m, kPa (kN/m2), MPa only where noted (strengths).
"""
from __future__ import annotations

import math

GAMMA_CONCRETE = 25.0  # kN/m3, reinforced concrete unit weight

# ---------------------------------------------------------------- concrete
# fck [MPa] characteristic cylinder strength, fctm [MPa], Ecm [MPa]
EC2_CONCRETE = {
    "C20/25": (20, 2.2, 30000), "C25/30": (25, 2.6, 31000),
    "C30/37": (30, 2.9, 33000), "C35/45": (35, 3.2, 34000),
    "C40/50": (40, 3.5, 35000), "C45/55": (45, 3.8, 36000),
    "C50/60": (50, 4.1, 37000),
}
# GB 50010 table 4.1.4 / 4.1.5: (fck, fc, ft, Ec) in MPa
GB_CONCRETE = {
    "C25": (16.7, 11.9, 1.27, 28000), "C30": (20.1, 14.3, 1.43, 30000),
    "C35": (23.4, 16.7, 1.57, 31500), "C40": (26.8, 19.1, 1.71, 32500),
    "C45": (29.6, 21.1, 1.80, 33500), "C50": (32.4, 23.1, 1.89, 34500),
}
# steel: (fyk, fyd) MPa
EC2_STEEL = {"B500A": (500, 500 / 1.15), "B500B": (500, 500 / 1.15), "B500C": (500, 500 / 1.15)}
GB_STEEL = {"HRB400": (400, 360), "HRB500": (500, 435), "HPB300": (300, 270)}

BAR_DIAMETERS = [12, 14, 16, 20, 25, 28, 32]  # mm, longitudinal
STIRRUP_DIAMETERS = [8, 10, 12]


def materials(code: str, concrete: str, steel: str) -> dict:
    """Return design material properties in MPa (and E in kPa for the FE model)."""
    code = code.upper()
    if code == "EC2":
        fck, fctm, Ecm = EC2_CONCRETE[concrete]
        fyk, fyd = EC2_STEEL[steel]
        fcd = 1.0 * fck / 1.5
        return dict(code=code, concrete=concrete, steel=steel, fck=fck, fcd=fcd,
                    fctm=fctm, fctd=0.7 * fctm / 1.5, Ec=Ecm, fyk=fyk, fyd=fyd,
                    fywd=fyd, Es=200000, cover=0.035, eps_cu=0.0035,
                    lam=0.8, eta=1.0)
    if code == "GB50010":
        fck, fc, ft, Ec = GB_CONCRETE[concrete]
        fyk, fy = GB_STEEL[steel]
        return dict(code=code, concrete=concrete, steel=steel, fck=fck, fcd=fc,
                    fctm=ft * 1.4, fctd=ft, Ec=Ec, fyk=fyk, fyd=fy,
                    fywd=min(fy, 360), Es=200000, cover=0.030 if fck <= 23 else 0.025,
                    eps_cu=0.0033, lam=0.8, eta=1.0)
    raise ValueError(f"unknown code {code!r}; use EC2 or GB50010")


def default_materials(code: str) -> tuple[str, str]:
    return ("C30/37", "B500B") if code.upper() == "EC2" else ("C30", "HRB400")


# ---------------------------------------------------------------- combos
def load_combinations(code: str, gravity: bool, lateral_cases: list[str], lateral_type: str) -> dict:
    """Build ULS / SLS combinations.

    lateral_cases are case names such as 'EX', 'EY' or 'WX', 'WY'; each is used
    with + and - sign. Returns {combo_name: {case: factor}} plus tags.
    """
    code = code.upper()
    uls: dict[str, dict] = {}
    sls: dict[str, dict] = {}
    if code == "EC2":
        gG, gQ, psi0, psi2, gW, gE_G, gE_Q = 1.35, 1.5, 0.7, 0.3, 1.5, 1.0, 0.3
    else:  # GB 55001-2021: 1.3G + 1.5Q ; seismic 1.3*GE + 1.4*Eh (GB 55002-2021)
        gG, gQ, psi0, psi2, gW, gE_G, gE_Q = 1.3, 1.5, 0.7, 0.5, 1.5, 1.3, 0.65

    if gravity:
        uls["ULS_G"] = {"G": gG, "Q": gQ}
        sls["SLS_char"] = {"G": 1.0, "Q": 1.0}
    for case in lateral_cases:
        for sgn, tag in ((1, "+"), (-1, "-")):
            n = f"{case}{tag}"
            if lateral_type == "wind":
                if gravity:
                    uls[f"ULS_{n}_Qlead"] = {"G": gG, "Q": gQ, case: sgn * gW * 0.6}
                    uls[f"ULS_{n}_Wlead"] = {"G": gG, "Q": gQ * psi0, case: sgn * gW}
                    uls[f"ULS_{n}_Gfav"] = {"G": 1.0, case: sgn * gW}
                else:
                    uls[f"ULS_{n}"] = {case: sgn * gW}
                sls[f"SLS_{n}"] = {**({"G": 1.0, "Q": psi0} if gravity else {}), case: sgn * 1.0}
            else:  # seismic
                eh = 1.0 if code == "EC2" else 1.4
                combo = {case: sgn * eh}
                if gravity:
                    combo.update({"G": gE_G, "Q": gE_Q})
                uls[f"ULS_{n}"] = combo
                sls[f"SLS_{n}"] = {**({"G": 1.0, "Q": psi2} if gravity else {}), case: sgn * 1.0}
    return {"uls": uls, "sls": sls, "psi2": psi2}


def seismic_coefficient(code: str, lat: dict) -> float:
    """Base-shear coefficient Cs = V / W.

    Priority: explicit 'Cs'.  Otherwise
      EC2 (EN 1998 plateau): Cs = ag_g * S * 2.5 / q * lambda
      GB  (GB 50011 plateau): Cs = alpha_max * 0.85 (Geq = 0.85 GE)
    """
    if "Cs" in lat:
        return float(lat["Cs"])
    if code.upper() == "EC2":
        ag = float(lat.get("ag_g", 0.1))
        S = float(lat.get("S", 1.2))
        q = float(lat.get("q", 3.9))
        lam = float(lat.get("lambda", 0.85))
        return ag * S * 2.5 / q * lam
    return float(lat.get("alpha_max", 0.08)) * 0.85


def bar_area(d_mm: float) -> float:
    return math.pi * d_mm ** 2 / 4.0  # mm2
