#!/usr/bin/env python3
"""Photo-derived model.json -> FE analysis -> RC design -> drawings -> FreeCAD model.

Usage
  python run_pipeline.py model.json --out out/ [--no-gravity] [--lateral seismic|wind|none]
                         [--dir x,y] [--auto-size 3] [--freecad auto|skip|/path/to/freecadcmd]
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from frame_fem import build_frame, analyze  # noqa: E402
from rc_design import design_all  # noqa: E402
import drawings  # noqa: E402


def find_freecadcmd(hint: str | None):
    if hint and hint not in ("auto", "skip") and os.path.exists(hint):
        return hint
    for c in ("freecadcmd", "FreeCADCmd", "freecad.cmd"):
        p = shutil.which(c)
        if p:
            return p
    for p in ("/opt/freecad/squashfs-root/usr/bin/freecadcmd",
              "/Applications/FreeCAD.app/Contents/Resources/bin/freecadcmd",
              r"C:\Program Files\FreeCAD 1.0\bin\freecadcmd.exe"):
        if os.path.exists(p):
            return p
    return None


def auto_size(cfg, design, step=0.05):
    """Grow failing members by `step` m and store as member_overrides. Returns #changed."""
    over = cfg.setdefault("member_overrides", {})
    changed = 0
    for name, d in design.items():
        if d["ok"]:
            continue
        b, h = d["b"], d["h"]
        if d["kind"] == "column":
            b, h = b + step, h + step
        else:
            txt = " ".join(d["checks"])
            if "shear" in txt and "widen" in txt:
                b += step
            h += step
        over[name] = {"b": round(b, 3), "h": round(h, 3)}
        changed += 1
    return changed


def write_report(cfg, res, design, out):
    meta = res["meta"]
    L = [f"# {cfg.get('project', 'RC frame')} — preliminary FE analysis & RC design", ""]
    L += [f"- Code: **{meta['code']}**, concrete {meta['concrete']}, steel {meta['steel']}",
          f"- Gravity loads: **{'on' if meta['gravity'] else 'off'}**; lateral: **{meta['lateral']}** "
          f"({', '.join(meta['directions'])})"]
    info = meta["lateral_forces_kN"].get("_info")
    if info:
        L.append("- Lateral parameters: " + ", ".join(f"{k}={v:.3g}" for k, v in info.items()))
    L.append("- Seismic weight per level [kN]: " + ", ".join(f"L{k}={v:.0f}" for k, v in meta["level_weight_kN"].items()))
    for case, f in meta["lateral_forces_kN"].items():
        if not case.startswith("_"):
            L.append(f"- {case} storey forces [kN]: " + ", ".join(f"L{k}={v:.1f}" for k, v in f.items()))
    L += ["", "## Assumptions taken from the photo", ""]
    L += [f"- {a}" for a in cfg.get("assumptions", ["(none recorded)"])]
    L += ["", "## Load combinations (ULS)", ""]
    for n, f in meta["combos"].items():
        L.append(f"- `{n}` = " + " + ".join(f"{v:g}·{k}" for k, v in f.items()))
    if res["drift"]:
        L += ["", "## Storey drift (SLS)", "", "| combo | level | ux [mm] | uy [mm] | drift |", "|---|---|---|---|---|"]
        for c, rows in res["drift"].items():
            for r in rows:
                L.append(f"| {c} | {r['level']} | {r['ux_mm']:.1f} | {r['uy_mm']:.1f} | 1/{1/max(r['drift_ratio'],1e-9):.0f} |")
    L += ["", "## Columns", "", "| member | mark | b×h [mm] | N_max [kN] | bars | ρ % | ties | util | notes |",
          "|---|---|---|---|---|---|---|---|---|"]
    for n, d in design.items():
        if d["kind"] != "column":
            continue
        bb, st = d["bars"], d["stirrups"]
        L.append(f"| {n} | {d['mark']} | {d['b']*1000:.0f}×{d['h']*1000:.0f} | {d['N_max']} | {bb['n']}Ø{bb['d']} | "
                 f"{bb['rho_pct']} | Ø{st['d']:.0f}@{st['s_end']}/{st['s_mid']} | {d['utilisation']} | {'; '.join(d['checks'])} |")
    L += ["", "## Beams", "", "| member | mark | b×h [mm] | M+ / M-i / M-j [kNm] | V [kN] | bottom | top i / j | stirrups | defl | notes |",
          "|---|---|---|---|---|---|---|---|---|---|"]
    for n, d in design.items():
        if d["kind"] == "column":
            continue
        bb, st = d["bars"], d["stirrups"]
        df = d.get("deflection")
        L.append(f"| {n} | {d['mark']} | {d['b']*1000:.0f}×{d['h']*1000:.0f} | {d['M_sag']} / {d['M_hog_i']} / {d['M_hog_j']} | "
                 f"{d['V']} | {bb['bottom']['n']}Ø{bb['bottom']['d']} | {bb['top_i']['n']}Ø{bb['top_i']['d']} / "
                 f"{bb['top_j']['n']}Ø{bb['top_j']['d']} | Ø{st['d']}@{st['s_end']}/{st['s_mid']} | "
                 f"{(str(df['sls_mm']) + '/' + str(df['limit_mm'])) if df else '-'} | {'; '.join(d['checks'])} |")
    n_fail = sum(1 for d in design.values() if not d["ok"])
    L += ["", f"**Members failing a check: {n_fail}**", "",
          "> Preliminary design only. Second-order effects, torsion, capacity design (strong column / weak beam),",
          "> joints, foundations, anchorage/laps, crack widths and fire are NOT covered. Have a licensed engineer verify."]
    with open(os.path.join(out, "report.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(L) + "\n")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("model")
    ap.add_argument("--out", default="rc_out")
    ap.add_argument("--no-gravity", action="store_true", help="skip gravity load cases G/Q in the combinations")
    ap.add_argument("--lateral", choices=["seismic", "wind", "none"], help="override lateral.type")
    ap.add_argument("--dir", default=None, help="lateral directions, e.g. x or x,y")
    ap.add_argument("--auto-size", type=int, default=0, help="iterations of automatic section growth for failing members")
    ap.add_argument("--freecad", default="auto", help="auto | skip | path to freecadcmd")
    a = ap.parse_args(argv)

    with open(a.model, encoding="utf-8") as f:
        cfg = json.load(f)
    os.makedirs(a.out, exist_ok=True)
    opts = cfg.get("options", {})
    gravity = (not a.no_gravity) and opts.get("gravity", True)
    lateral = a.lateral or cfg.get("lateral", {}).get("type", "none")
    dirs = tuple((a.dir or ",".join(cfg.get("lateral", {}).get("directions", ["x", "y"]))).split(","))

    for it in range(a.auto_size + 1):
        frame = build_frame(cfg)
        model, res, mat = analyze(frame, gravity=gravity, lateral=lateral, directions=dirs)
        design = design_all(frame, res, mat, seismic=(lateral == "seismic"))
        fails = sum(1 for d in design.values() if not d["ok"])
        print(f"[iter {it}] members={len(design)} failing={fails}")
        if fails == 0 or it == a.auto_size:
            break
        auto_size(cfg, design)

    drawings.make_all(frame, res, design, mat, a.out)
    # strip bulky diagrams from saved results
    for r in res["members"].values():
        for c in r["combos"].values():
            c.pop("diagram", None)
    with open(os.path.join(a.out, "results.json"), "w") as f:
        json.dump(res, f, indent=1, default=float)
    payload = {"project": cfg.get("project", "RC frame"), "code": mat["code"],
               "concrete": mat["concrete"], "steel": mat["steel"], "cover_m": mat["cover"],
               "grid": cfg["grid"], "slab": cfg.get("slab", {"thickness": 0.15}),
               "omit_panels": cfg.get("slab", {}).get("omit_panels", []), "members": design}
    dpath = os.path.join(a.out, "design.json")
    with open(dpath, "w") as f:
        json.dump(payload, f, indent=1, default=float)
    with open(os.path.join(a.out, "model_final.json"), "w") as f:
        json.dump(cfg, f, indent=1)
    write_report(cfg, res, design, a.out)
    print(f"wrote {a.out}/report.md, design.json, results.json, rc_drawings.pdf, *.png")

    if a.freecad != "skip":
        fc = find_freecadcmd(a.freecad)
        if fc:
            script = os.path.join(HERE, "freecad_build.py")
            env = dict(os.environ, RC_DESIGN=os.path.abspath(dpath),
                       RC_OUT=os.path.abspath(os.path.join(a.out, "rc_frame.FCStd")))
            r = subprocess.run([fc, script], env=env, capture_output=True, text=True, timeout=900)
            tail = (r.stdout + r.stderr).strip().splitlines()[-5:]
            print("[freecad]", *tail, sep="\n  ")
        else:
            print("[freecad] freecadcmd not found — open FreeCAD and run scripts/freecad_build.py as a macro, "
                  "or send it through the FreeCAD MCP execute_code tool.")


if __name__ == "__main__":
    main()
