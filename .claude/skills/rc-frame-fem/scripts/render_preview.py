#!/usr/bin/env python3
"""Render a PNG preview of an RC .FCStd model without the FreeCAD GUI.

  python render_preview.py out/rc_frame.FCStd out/preview.png [--member BX0_0_1] [--freecadcmd PATH]

Step 1 runs inside freecadcmd to tessellate shapes into a temporary .npz;
step 2 draws them with matplotlib. --member zooms on one member's concrete
(transparent) + its reinforcement cage; without it only concrete is drawn.
"""
import argparse
import os
import subprocess
import sys
import tempfile

TESS = r'''
import FreeCAD as App, numpy as np, os
doc = App.openDocument(os.environ["RC_FCSTD"])
only = os.environ.get("RC_MEMBER", "")
out = {}
for o in doc.Objects:
    if not o.isDerivedFrom("Part::Feature") or o.TypeId != "Part::Feature":
        continue
    n = o.Name
    kind = "rebar" if n.startswith("Rebar_") else ("slab" if n.startswith("Slab_") else "conc")
    if only and not n.endswith("_" + only):
        continue
    if not only and kind == "rebar":
        continue  # whole-model preview: concrete only (rebar cages are too many triangles)
    tol = 3.0 if kind == "rebar" else 20.0
    pts, tris = o.Shape.tessellate(tol)
    if not tris:
        continue
    P = np.array([[p.x, p.y, p.z] for p in pts]); T = np.array(tris)
    out[kind + "|" + n] = P[T]
np.savez_compressed(os.environ["RC_NPZ"], **out)
'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("fcstd"); ap.add_argument("png")
    ap.add_argument("--member", default="")
    ap.add_argument("--freecadcmd", default=None)
    a = ap.parse_args()
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from run_pipeline import find_freecadcmd
    fc = find_freecadcmd(a.freecadcmd)
    if not fc:
        sys.exit("freecadcmd not found")
    tmp = tempfile.mkdtemp()
    script, npz = os.path.join(tmp, "tess.py"), os.path.join(tmp, "tri.npz")
    open(script, "w").write(TESS)
    env = dict(os.environ, RC_FCSTD=os.path.abspath(a.fcstd), RC_NPZ=npz, RC_MEMBER=a.member)
    subprocess.run([fc, script], env=env, check=True, capture_output=True)

    import numpy as np
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from mpl_toolkits.mplot3d.art3d import Poly3DCollection
    data = np.load(npz)
    fig = plt.figure(figsize=(10, 7.5))
    ax = fig.add_subplot(111, projection="3d")
    style = {"conc": ("#cfc8b8", 0.18 if a.member else 0.35), "slab": ("#a9bccf", 0.12), "rebar": ("#b3261e", 1.0)}
    allp = []
    for key in data.files:
        kind = key.split("|")[0]
        tri = data[key]
        c, al = style[kind]
        ax.add_collection3d(Poly3DCollection(tri, facecolor=c, edgecolor="none", alpha=al))
        allp.append(tri.reshape(-1, 3))
    P = np.vstack(allp)
    lo, hi = P.min(0), P.max(0)
    ax.set_xlim(lo[0], hi[0]); ax.set_ylim(lo[1], hi[1]); ax.set_zlim(lo[2], hi[2])
    ax.set_box_aspect(hi - lo + 1)
    ax.view_init(elev=22, azim=-58)
    ax.set_axis_off()
    ax.set_title(f"FreeCAD RC model {'— ' + a.member if a.member else ''}", fontsize=10)
    fig.tight_layout()
    fig.savefig(a.png, dpi=150)
    print("wrote", a.png)


if __name__ == "__main__":
    main()
