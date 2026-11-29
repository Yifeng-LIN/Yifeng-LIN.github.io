"""2D/3D drawings of the analysed RC frame (matplotlib).

Outputs (in out_dir):
  model_3d.png         3D wireframe with member marks and lateral load arrows
  moments_<line>.png   bending moment diagrams of every frame line (ULS envelope)
  rc_drawings.pdf      sheet set: section details per mark + beam rebar elevations
  sections.png         section details only (quick preview)
"""
from __future__ import annotations

import math
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.patches import Circle, Rectangle, FancyBboxPatch

INK = "#1f2933"
CONC = "#d9d4c7"
STEEL = "#b3261e"
STIR = "#2b5f9e"


def plot_model_3d(frame, results, design, path):
    fig = plt.figure(figsize=(9, 7))
    ax = fig.add_subplot(111, projection="3d")
    for name, mb in frame.members.items():
        (x1, y1, z1), (x2, y2, z2) = mb.i, mb.j
        ok = design[name]["ok"]
        ax.plot([x1, x2], [y1, y2], [z1, z2], color=INK if ok else STEEL,
                lw=2.4 if mb.kind == "column" else 1.6)
        if mb.kind != "column" or mb.level == 1:
            ax.text((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, design[name]["mark"], fontsize=6, color="#555")
    lf = results["meta"]["lateral_forces_kN"]
    zs = frame.cfg["grid"]["levels"]
    xs, ys = frame.cfg["grid"]["x"], frame.cfg["grid"]["y"]
    span = max(xs[-1] - xs[0], ys[-1] - ys[0])
    for case, forces in lf.items():
        if case.startswith("_"):
            continue
        fmax = max(forces.values()) or 1
        for iz, F in forces.items():
            L = 0.25 * span * F / fmax
            if case.endswith("X"):
                ax.quiver(xs[0] - L, (ys[0] + ys[-1]) / 2, zs[int(iz)], L, 0, 0, color="#c77d00", arrow_length_ratio=0.25)
                ax.text(xs[0] - L, (ys[0] + ys[-1]) / 2, zs[int(iz)], f"{F:.0f}kN", fontsize=6, color="#c77d00")
            else:
                ax.quiver((xs[0] + xs[-1]) / 2, ys[0] - L, zs[int(iz)], 0, L, 0, color="#6a3d9a", arrow_length_ratio=0.25)
    ax.set_xlabel("x [m]"); ax.set_ylabel("y [m]"); ax.set_zlabel("z [m]")
    ax.set_box_aspect((xs[-1] - xs[0] + 1, ys[-1] - ys[0] + 1, zs[-1] - zs[0] + 1))
    meta = results["meta"]
    ax.set_title(f"{frame.cfg.get('project', 'RC frame')} — {meta['code']} {meta['concrete']}/{meta['steel']}"
                 f"  gravity={'on' if meta['gravity'] else 'off'}  lateral={meta['lateral']}", fontsize=9)
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def plot_moment_lines(frame, results, design, out_dir):
    """One elevation per grid line; beam ULS envelope moment diagrams (sagging drawn below)."""
    lines = {}
    for name, mb in frame.members.items():
        if mb.kind == "column":
            continue
        lines.setdefault((mb.kind, mb.line), []).append(name)
    paths = []
    zs = frame.cfg["grid"]["levels"]
    for (kind, line), names in sorted(lines.items()):
        fig, ax = plt.subplots(figsize=(10, 4.5))
        axis = 0 if kind == "beam_x" else 1
        Mmax = max(max(max(abs(v) for v in c["diagram"]) for c in results["members"][n]["combos"].values()) for n in names) or 1
        scale = 0.35 * (zs[1] - zs[0]) / Mmax
        coord_line = set()
        for n in names:
            mb = frame.members[n]
            s1, s2, z = mb.i[axis], mb.j[axis], mb.i[2]
            coord_line.update([s1, s2])
            ax.plot([s1, s2], [z, z], color=INK, lw=2)
            combos = results["members"][n]["combos"]
            npt = len(next(iter(combos.values()))["diagram"])
            xs = [s1 + (s2 - s1) * k / (npt - 1) for k in range(npt)]
            env_max = [max(c["diagram"][k] for c in combos.values()) for k in range(npt)]
            env_min = [min(c["diagram"][k] for c in combos.values()) for k in range(npt)]
            ax.fill_between(xs, [z - max(v, 0) * scale for v in env_max], z, color="#4c78a8", alpha=0.45, lw=0)
            ax.fill_between(xs, [z - min(v, 0) * scale for v in env_min], z, color="#e45756", alpha=0.45, lw=0)
            d = design[n]
            ax.text((s1 + s2) / 2, z + 0.08, f"{d['mark']} {d['b']*1000:.0f}x{d['h']*1000:.0f}",
                    ha="center", fontsize=7)
            ax.text((s1 + s2) / 2, z - d["M_sag"] * scale - 0.15, f"{d['M_sag']:.0f}", ha="center", fontsize=6, color="#2d5986")
            ax.text(s1 + 0.1, z + d["M_hog_i"] * scale + 0.05, f"{d['M_hog_i']:.0f}", fontsize=6, color="#a33")
            ax.text(s2 - 0.1, z + d["M_hog_j"] * scale + 0.05, f"{d['M_hog_j']:.0f}", fontsize=6, color="#a33", ha="right")
        for c in sorted(coord_line):
            ax.plot([c, c], [zs[0], zs[-1]], color="#888", lw=2.5)
        ax.set_title(f"Frame {line} ({'x' if axis == 0 else 'y'}-direction) — ULS moment envelope [kNm]  "
                     f"blue = sagging, red = hogging", fontsize=9)
        ax.set_xlabel("x [m]" if axis == 0 else "y [m]"); ax.set_ylabel("z [m]")
        lo, hi = min(coord_line), max(coord_line)
        ax.set_xlim(lo - 0.05 * (hi - lo) - 0.5, hi + 0.05 * (hi - lo) + 0.5)
        fig.tight_layout()
        p = os.path.join(out_dir, f"moments_{kind}_{line.replace('=', '').replace('.', 'p').replace('/', '_')}.png")
        fig.savefig(p, dpi=140)
        plt.close(fig)
        paths.append(p)
    return paths


# --------------------------------------------------------------- sections
def _draw_rect_section(ax, b, h, cover, d_st, bars_xy, phi, title, note):
    ax.add_patch(Rectangle((-b / 2, -h / 2), b, h, fc=CONC, ec=INK, lw=1.2))
    c = cover + d_st / 2
    ax.add_patch(FancyBboxPatch((-b / 2 + c, -h / 2 + c), b - 2 * c, h - 2 * c,
                                boxstyle=f"round,pad=0,rounding_size={2*d_st}", fc="none", ec=STIR, lw=1.4))
    for x, y in bars_xy:
        ax.add_patch(Circle((x, y), phi / 2, fc=STEEL, ec="black", lw=0.5))
    ax.annotate("", xy=(b / 2, -h / 2 - 25), xytext=(-b / 2, -h / 2 - 25), arrowprops=dict(arrowstyle="<->", lw=0.7))
    ax.text(0, -h / 2 - 50, f"{b:.0f}", ha="center", va="top", fontsize=7)
    ax.annotate("", xy=(-b / 2 - 25, h / 2), xytext=(-b / 2 - 25, -h / 2), arrowprops=dict(arrowstyle="<->", lw=0.7))
    ax.text(-b / 2 - 45, 0, f"{h:.0f}", ha="right", va="center", rotation=90, fontsize=7)
    ax.set_title(title, fontsize=8, fontweight="bold")
    ax.text(0, h / 2 + 30, note, ha="center", va="bottom", fontsize=6.5)
    m = max(b, h) / 2 + 140
    ax.set_xlim(-m, m); ax.set_ylim(-m, m + 40); ax.set_aspect("equal"); ax.axis("off")


def _beam_bars_row(b, cover, d_st, n, phi, y):
    a = cover + d_st + phi / 2
    if n == 1:
        return [(0, y)]
    return [(-b / 2 + a + k * (b - 2 * a) / (n - 1), y) for k in range(n)]


def _beam_section_bars(d, at_support):
    b, h = d["b"] * 1000, d["h"] * 1000
    cover = d["cover_mm"]; d_st = d["stirrups"]["d"]
    bars = d["bars"]
    out = []
    bot = bars["bottom"]
    per = math.ceil(bot["n"] / bot["layers"])
    left = bot["n"]
    for L in range(bot["layers"]):
        k = min(per, left); left -= k
        out += [(p, bot["d"]) for p in _beam_bars_row(b, cover, d_st, k, bot["d"], -h / 2 + cover + d_st + bot["d"] / 2 + L * (bot["d"] + 25))]
    top = max((bars["top_i"], bars["top_j"]), key=lambda t: t["n"]) if at_support else bars["top_cont"]
    per = math.ceil(top["n"] / top.get("layers", 1))
    left = top["n"]
    for L in range(top.get("layers", 1)):
        k = min(per, left); left -= k
        out += [(p, top["d"]) for p in _beam_bars_row(b, cover, d_st, k, top["d"], h / 2 - cover - d_st - top["d"] / 2 - L * (top["d"] + 25))]
    return out


def section_sheets(design, mat_code):
    """Return list of figures: section details for every mark."""
    marks = {}
    for n, d in design.items():
        marks.setdefault(d["mark"], d)
    items = sorted(marks.items(), key=lambda kv: (kv[0][:2], int(kv[0][2:])))
    figs = []
    per_page = 8
    cells = []
    for mark, d in items:
        if d["kind"] == "column":
            cells.append((mark, d, None))
        else:
            cells.append((mark, d, True)); cells.append((mark, d, False))
    for p in range(0, len(cells), per_page):
        fig, axes = plt.subplots(2, 4, figsize=(11.7, 8.3))
        for ax in axes.flat:
            ax.axis("off")
        for ax, (mark, d, sup) in zip(axes.flat, cells[p:p + per_page]):
            b, h = d["b"] * 1000, d["h"] * 1000
            st = d["stirrups"]
            if d["kind"] == "column":
                bb = d["bars"]
                note = (f"{bb['n']}Ø{bb['d']} (ρ={bb['rho_pct']}%)\nties Ø{st['d']:.0f}@{st['s_end']}/{st['s_mid']}"
                        f"  u={d['utilisation']}")
                _draw_rect_section(ax, b, h, d["cover_mm"], st["d"], bb["xy"], bb["d"], f"{mark}  column", note)
            else:
                pts = _beam_section_bars(d, sup)
                bb = d["bars"]
                top = max((bb["top_i"], bb["top_j"]), key=lambda t: t["n"]) if sup else bb["top_cont"]
                note = (f"top {top['n']}Ø{top['d']}  bot {bb['bottom']['n']}Ø{bb['bottom']['d']}\n"
                        f"stirrups Ø{st['d']}@{st['s_end'] if sup else st['s_mid']} ({st['legs']} legs)")
                ax.add_patch(Rectangle((-b / 2, -h / 2), b, h, fc=CONC, ec=INK, lw=1.2))
                _draw_rect_section(ax, b, h, d["cover_mm"], st["d"], [], 0,
                                   f"{mark}  {'support' if sup else 'mid-span'}", note)
                for (x, y), phi in pts:
                    ax.add_patch(Circle((x, y), phi / 2, fc=STEEL, ec="black", lw=0.5))
        fig.suptitle(f"RC section details ({mat_code}) — dimensions in mm, cover {next(iter(design.values()))['cover_mm']:.0f} mm",
                     fontsize=10)
        fig.tight_layout(rect=(0, 0, 1, 0.96))
        figs.append(fig)
    return figs


def beam_elevation_sheets(design):
    """Longitudinal rebar layout for each beam mark."""
    marks = {}
    for n, d in design.items():
        if d["kind"] != "column":
            marks.setdefault(d["mark"], d)
    items = sorted(marks.items(), key=lambda kv: int(kv[0][2:]))
    figs = []
    for p in range(0, len(items), 4):
        fig, axes = plt.subplots(4, 1, figsize=(11.7, 8.3))
        for ax in axes:
            ax.axis("off")
        for ax, (mark, d) in zip(axes, items[p:p + 4]):
            L, h = d["length"] * 1000, d["h"] * 1000
            c = d["cover_mm"] + d["stirrups"]["d"]
            ax.add_patch(Rectangle((0, 0), L, h, fc=CONC, ec=INK))
            bb, st = d["bars"], d["stirrups"]
            ax.plot([c, L - c], [c, c], color=STEEL, lw=2)
            ax.plot([c, L - c], [h - c, h - c], color=STEEL, lw=2)
            le = d["extra_top_len"]
            if bb["top_i"]["n"] > 2:
                ax.plot([c, le], [h - c - 18, h - c - 18], color=STEEL, lw=1.5)
            if bb["top_j"]["n"] > 2:
                ax.plot([L - le, L - c], [h - c - 18, h - c - 18], color=STEEL, lw=1.5)
            x = 50.0
            while x < L - 25:
                in_end = x < max(st["end_len"], 1) or x > L - max(st["end_len"], 1)
                ax.plot([x, x], [c - 6, h - c + 6], color=STIR, lw=0.6)
                x += st["s_end"] if in_end else st["s_mid"]
            ax.text(L / 2, h + 40, f"{mark}  {d['b']*1000:.0f}x{h:.0f}  L={L:.0f}  "
                    f"top(i) {bb['top_i']['n']}Ø{bb['top_i']['d']}  top(j) {bb['top_j']['n']}Ø{bb['top_j']['d']}  "
                    f"bottom {bb['bottom']['n']}Ø{bb['bottom']['d']}  stirrups Ø{st['d']}@{st['s_end']}/{st['s_mid']}"
                    f"  (extra top bars {le:.0f} from support)", ha="center", fontsize=7)
            ax.set_xlim(-200, L + 200); ax.set_ylim(-150, h + 160); ax.set_aspect("equal")
        fig.suptitle("Beam reinforcement elevations (mm)", fontsize=10)
        fig.tight_layout(rect=(0, 0, 1, 0.96))
        figs.append(fig)
    return figs


def make_all(frame, results, design, mat, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    for d in design.values():
        d["cover_mm"] = mat["cover"] * 1000
    plot_model_3d(frame, results, design, os.path.join(out_dir, "model_3d.png"))
    mpaths = plot_moment_lines(frame, results, design, out_dir)
    sec = section_sheets(design, mat["code"])
    sec[0].savefig(os.path.join(out_dir, "sections.png"), dpi=130)
    with PdfPages(os.path.join(out_dir, "rc_drawings.pdf")) as pdf:
        for f in sec + beam_elevation_sheets(design):
            pdf.savefig(f)
            plt.close(f)
    return mpaths
