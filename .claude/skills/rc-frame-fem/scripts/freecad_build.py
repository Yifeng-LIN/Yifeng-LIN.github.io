"""Build a 3D reinforced-concrete model in FreeCAD from design.json.

Runs three ways:
  1. headless:   RC_DESIGN=out/design.json RC_OUT=out/rc_frame.FCStd freecadcmd freecad_build.py
  2. GUI macro:  Macro > Macros... > select this file (edit DESIGN_PATH below or set RC_DESIGN)
  3. FreeCAD MCP: send this file's text to the `execute_code` tool, prefixed with
                  RC_DESIGN_PATH = r"/abs/path/design.json"

Creates: concrete columns / beams / slabs (Part solids, optionally BIM/Arch structures),
longitudinal bars and stirrups/ties as one compound per member, groups, colours,
then saves .FCStd and exports .step (+ .ifc when the BIM workbench is available).
All FreeCAD geometry is in millimetres.
"""
import json
import math
import os

import FreeCAD as App
import Part

V = App.Vector
DESIGN_PATH = globals().get("RC_DESIGN_PATH") or os.environ.get("RC_DESIGN", "design.json")
OUT_PATH = globals().get("RC_OUT_PATH") or os.environ.get("RC_OUT") or os.path.join(
    os.path.dirname(os.path.abspath(DESIGN_PATH)), "rc_frame.FCStd")
MAKE_IFC = os.environ.get("RC_IFC", "1") == "1"

with open(DESIGN_PATH) as f:
    D = json.load(f)

M = 1000.0
cover = D["cover_m"] * M
members = D["members"]
levels = [z * M for z in D["grid"]["levels"]]
xs = [x * M for x in D["grid"]["x"]]
ys = [y * M for y in D["grid"]["y"]]
t_slab = D.get("slab", {}).get("thickness", 0.15) * M
FREE = D.get("type") == "free"   # free 3D model: arbitrary member directions, polygon slab panels

doc = App.newDocument("RC_Frame")
g_conc = doc.addObject("App::DocumentObjectGroup", "Concrete")
g_reb = doc.addObject("App::DocumentObjectGroup", "Reinforcement")
g_slab = doc.addObject("App::DocumentObjectGroup", "Slabs")
GUI = App.GuiUp


def colour(obj, rgb, transp=0):
    if GUI and hasattr(obj, "ViewObject") and obj.ViewObject:
        obj.ViewObject.ShapeColor = rgb
        obj.ViewObject.Transparency = transp


def p3(p):
    return V(p[0] * M, p[1] * M, p[2] * M)


# column dimensions at each plan node (for beam clear spans)
col_at = {}
for n, d in members.items():
    if d["kind"] == "column":
        key = (round(d["i"][0], 4), round(d["i"][1], 4))
        col_at[key] = (d["b"] * M, d["h"] * M)


def bar(a, b, phi):
    v = b - a
    return Part.makeCylinder(phi / 2, v.Length, a, v.normalize() if v.Length else V(0, 0, 1))


def loop(corners, phi):
    """Closed rectangular stirrup from 4 corner points (centreline)."""
    edges = []
    for k in range(4):
        a, b = corners[k], corners[(k + 1) % 4]
        edges.append(bar(a, b, phi))
    for c in corners:
        edges.append(Part.makeSphere(phi / 2, c))
    return edges


# ---- detailed bars (bent per code) from the web tool / detailing module: lines + three-point arcs, swept solids
DETAIL = D.get("detail") or {}


def bar_solid(path, d):
    """Sweep a circle of diameter d along a centre-line made of lines and arcs (exact bends)."""
    edges = []
    for s in path:
        a = V(*s["a"]); b = V(*s["b"])
        if (b - a).Length < 1e-6:
            continue
        if s["t"] == "L":
            edges.append(Part.LineSegment(a, b).toShape())
        else:
            edges.append(Part.Arc(a, V(*s["m"]), b).toShape())
    wire = Part.Wire(edges)
    e0 = edges[0]
    p0 = e0.valueAt(e0.FirstParameter)
    t0 = e0.tangentAt(e0.FirstParameter)
    prof = Part.Wire(Part.makeCircle(d / 2.0, p0, t0))
    try:
        return wire.makePipeShell([prof], True, True)
    except Exception:  # fall back to straight cylinders per edge
        return Part.makeCompound([bar(e.valueAt(e.FirstParameter), e.valueAt(e.LastParameter), d) for e in edges])


def detailed_shapes(bars):
    out = []
    for bar_ in bars:
        solid = bar_solid(bar_["path"], bar_["d"])
        cp = bar_.get("copies")
        if not cp:
            out.append(solid)
            continue
        dv = V(*cp["dir"])
        for o in cp["offsets"]:
            c = solid.copy()
            c.translate(dv * o)
            out.append(c)
    return out


def spacing_positions(L, s_end, s_mid, end_len, start=50.0):
    pos, x = [], start
    while x <= L - start + 1e-6:
        pos.append(x)
        in_end = end_len > 0 and (x < end_len or x > L - end_len)
        x += s_end if in_end else s_mid
    return pos


# ------------------------------------------------------------------ columns
for n, d in ([] if FREE else members.items()):
    if d["kind"] != "column":
        continue
    b, h = d["b"] * M, d["h"] * M
    base = p3(d["i"])
    H = (d["j"][2] - d["i"][2]) * M
    box = Part.makeBox(b, h, H, V(base.x - b / 2, base.y - h / 2, base.z))
    obj = doc.addObject("Part::Feature", f"Col_{n}")
    obj.Shape = box
    obj.Label = f"{d['mark']}_{n}"
    g_conc.addObject(obj)
    colour(obj, (0.80, 0.78, 0.72), 0)

    bb, st = d["bars"], d["stirrups"]
    phi, dst = bb["d"], st["d"]
    shapes = []
    z_top = base.z + H
    for x, y in bb["xy"]:
        a = V(base.x + x, base.y + y, base.z)
        shapes.append(bar(a, V(a.x, a.y, z_top), phi))
    c = cover + dst / 2
    for z in spacing_positions(H, st["s_end"], st["s_mid"], st["end_len"]):
        zz = base.z + z
        cs = [V(base.x - b / 2 + c, base.y - h / 2 + c, zz), V(base.x + b / 2 - c, base.y - h / 2 + c, zz),
              V(base.x + b / 2 - c, base.y + h / 2 - c, zz), V(base.x - b / 2 + c, base.y + h / 2 - c, zz)]
        shapes += loop(cs, dst)
    if DETAIL.get(n):
        shapes = detailed_shapes(DETAIL[n])
    r = doc.addObject("Part::Feature", f"Rebar_{n}")
    r.Shape = Part.makeCompound(shapes)
    r.Label = f"Rebar_{d['mark']}_{n}"
    g_reb.addObject(r)
    colour(r, (0.70, 0.15, 0.12))

# -------------------------------------------------------------------- beams
for n, d in ([] if FREE else members.items()):
    if d["kind"] == "column":
        continue
    b, h = d["b"] * M, d["h"] * M
    pi, pj = p3(d["i"]), p3(d["j"])
    e = (pj - pi).normalize()
    k = V(0, 0, 1)
    nrm = k.cross(e)  # horizontal, across the beam
    ci = col_at.get((round(d["i"][0], 4), round(d["i"][1], 4)), (0, 0))
    cj = col_at.get((round(d["j"][0], 4), round(d["j"][1], 4)), (0, 0))
    along_i = ci[0] if d["kind"] == "beam_x" else ci[1]
    along_j = cj[0] if d["kind"] == "beam_x" else cj[1]
    a0 = pi + e * (along_i / 2)
    a1 = pj - e * (along_j / 2)
    Lc = (a1 - a0).Length

    def W(u, p, q, origin=a0):
        """local (u along, p across from axis, q up from soffit) -> world"""
        return origin + e * u + nrm * p + k * (q - h)

    # concrete box: built in local frame then placed
    box = Part.makeBox(Lc, b, h)
    pl = App.Placement()
    pl.Base = a0 - nrm * (b / 2) - k * h
    pl.Rotation = App.Rotation(V(1, 0, 0), e)
    box.Placement = pl
    obj = doc.addObject("Part::Feature", f"Beam_{n}")
    obj.Shape = box
    obj.Label = f"{d['mark']}_{n}"
    g_conc.addObject(obj)
    colour(obj, (0.86, 0.84, 0.78), 0)

    bb, st = d["bars"], d["stirrups"]
    dst = st["d"]
    shapes = []
    anch_i = max(along_i - cover - 10, 0)  # bars run into the column core
    anch_j = max(along_j - cover - 10, 0)

    def row(n_bars, phi, q, u0, u1):
        a = cover + dst + phi / 2
        ps = [0.0] if n_bars == 1 else [-b / 2 + a + s * (b - 2 * a) / (n_bars - 1) for s in range(n_bars)]
        for p in ps:
            shapes.append(bar(W(u0, p, q), W(u1, p, q), phi))

    bot = bb["bottom"]
    per = math.ceil(bot["n"] / bot["layers"])
    left = bot["n"]
    for L_ in range(bot["layers"]):
        nb = min(per, left); left -= nb
        row(nb, bot["d"], cover + dst + bot["d"] / 2 + L_ * (bot["d"] + 25), -anch_i, Lc + anch_j)
    tc = bb["top_cont"]
    q_top = h - cover - dst - tc["d"] / 2
    row(2, tc["d"], q_top, -anch_i, Lc + anch_j)
    le = d.get("extra_top_len", Lc / 4)
    for end, u0, u1 in (("top_i", -anch_i, le), ("top_j", Lc - le, Lc + anch_j)):
        t = bb[end]
        extra = t["n"] - 2
        if extra > 0:
            # extra bars placed between the corner bars, second layer if they do not fit
            a = cover + dst + t["d"] / 2
            ps = [-b / 2 + a + s * (b - 2 * a) / (t["n"] - 1) for s in range(1, t["n"] - 1)] if t.get("layers", 1) == 1 \
                else [-b / 2 + a + s * (b - 2 * a) / max(extra - 1, 1) for s in range(extra)]
            q = q_top if t.get("layers", 1) == 1 else q_top - t["d"] - 25
            for p in ps:
                shapes.append(bar(W(u0, p, q), W(u1, p, q), t["d"]))
    c = cover + dst / 2
    for u in spacing_positions(Lc, st["s_end"], st["s_mid"], st["end_len"]):
        cs = [W(u, -b / 2 + c, c), W(u, b / 2 - c, c), W(u, b / 2 - c, h - c), W(u, -b / 2 + c, h - c)]
        shapes += loop(cs, dst)
    if DETAIL.get(n):
        shapes = detailed_shapes(DETAIL[n])
    r = doc.addObject("Part::Feature", f"Rebar_{n}")
    r.Shape = Part.makeCompound(shapes)
    r.Label = f"Rebar_{d['mark']}_{n}"
    g_reb.addObject(r)
    colour(r, (0.70, 0.15, 0.12))


# -------------------------------------------------------------------- free 3D members and panels
if FREE:
    nodes = {k: V(x * M, y * M, z * M) for k, x, y, z in D.get("nodes", [])}
    for n, d in members.items():
        pi, pj = p3(d["i"]), p3(d["j"])
        ex = pj - pi
        L = ex.Length
        ex.normalize()
        if abs(ex.z) > 0.999:
            ey = V(1, 0, 0)
        else:
            ey = V(-ex.z * ex.x, -ex.z * ex.y, 1 - ex.z * ex.z)
            ey.normalize()
        ez = ex.cross(ey)
        col = d["kind"] == "column"
        wy, wz = (d["b"] * M, d["h"] * M) if col else (d["h"] * M, d["b"] * M)
        mit = (D.get("miter") or {}).get(n) or {}
        if mit.get("i") or mit.get("j"):
            # member of a bent line (arch rib, ring beam): both ends cut on the bisector planes, so neighbours meet without gaps
            quads = []
            for end, P0 in (("i", pi), ("j", pj)):
                nr = mit.get(end)
                q = []
                for sy, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    off = ey * (sy * wy / 2) + ez * (sz * wz / 2)
                    t = 0.0
                    if nr:
                        nv = V(*nr)
                        t = -off.dot(nv) / (ex.dot(nv) or 1.0)
                    q.append(P0 + off + ex * t)
                quads.append(q)
            a, b = quads
            faces = [Part.Face(Part.makePolygon(a + [a[0]])), Part.Face(Part.makePolygon(b + [b[0]]))]
            for k in range(4):
                faces.append(Part.Face(Part.makePolygon([a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k], a[k]])))
            box = Part.Solid(Part.Shell(faces))
        else:
            box = Part.makeBox(L, wy, wz, V(0, -wy / 2, -wz / 2))
            mat = App.Matrix(ex.x, ey.x, ez.x, pi.x, ex.y, ey.y, ez.y, pi.y, ex.z, ey.z, ez.z, pi.z, 0, 0, 0, 1)
            box = box.transformGeometry(mat)
        obj = doc.addObject("Part::Feature", ("Col_" if col else "Beam_") + n)
        obj.Shape = box
        obj.Label = f"{d['mark']}_{n}"
        g_conc.addObject(obj)
        colour(obj, (0.82, 0.80, 0.74), 0)
        if DETAIL.get(n):
            r = doc.addObject("Part::Feature", f"Rebar_{n}")
            r.Shape = Part.makeCompound(detailed_shapes(DETAIL[n]))
            r.Label = f"Rebar_{d['mark']}_{n}"
            g_reb.addObject(r)
            colour(r, (0.70, 0.15, 0.12))
    for k, pn in enumerate(D.get("panels") or []):
        pts = [nodes[q] for q in pn["nodes"] if q in nodes]
        t_p = pn.get("t", D.get("slab", {}).get("thickness", 0.15)) * M
        solids = []
        for a in range(1, len(pts) - 1):        # triangle fan: works for non-planar panels (domes)
            try:
                face = Part.Face(Part.makePolygon([pts[0], pts[a], pts[a + 1], pts[0]]))
                nrm = face.normalAt(0, 0)
                if nrm.z < 0:
                    nrm = nrm * -1
                solids.append(face.extrude(nrm * -t_p))
            except Exception:
                pass
        if solids:
            o = doc.addObject("Part::Feature", f"Slab_{k + 1}")
            o.Shape = Part.makeCompound(solids)
            g_slab.addObject(o)
            colour(o, (0.75, 0.80, 0.85), 60)

# -------------------------------------------------------------------- continuous bar lines (beam lines, column stacks, arch ribs)
for lid, bars in sorted((D.get("lines") or {}).items(), key=lambda kv: int(kv[0][1:]) if kv[0][1:].isdigit() else 0):
    if not bars:
        continue
    r = doc.addObject("Part::Feature", f"Rebar_Line_{lid}")
    r.Shape = Part.makeCompound(detailed_shapes(bars))
    r.Label = f"Rebar_Line_{lid}"
    g_reb.addObject(r)
    colour(r, (0.70, 0.15, 0.12))

# -------------------------------------------------------------------- slabs
omit = set(tuple(p) for p in D.get("omit_panels", []))
for iz in (range(0) if FREE else range(1, len(levels))):
    for iy in range(len(ys) - 1):
        for ix in range(len(xs) - 1):
            if (ix, iy, iz) in omit:
                continue
            s = Part.makeBox(xs[ix + 1] - xs[ix], ys[iy + 1] - ys[iy], t_slab,
                             V(xs[ix], ys[iy], levels[iz] - t_slab))
            o = doc.addObject("Part::Feature", f"Slab_{ix}_{iy}_{iz}")
            o.Shape = s
            g_slab.addObject(o)
            colour(o, (0.75, 0.80, 0.85), 60)

doc.recompute()
os.makedirs(os.path.dirname(os.path.abspath(OUT_PATH)), exist_ok=True)
doc.saveAs(OUT_PATH)
step_path = os.path.splitext(OUT_PATH)[0] + ".step"
try:
    import Import
    Import.export([o for o in doc.Objects if o.isDerivedFrom("Part::Feature")], step_path)
except Exception as ex:  # pragma: no cover
    print("STEP export failed:", ex)

ifc_path = None
if MAKE_IFC:
    try:
        import Arch
        structs = []
        for o in list(g_conc.Group) + list(g_slab.Group):
            s = Arch.makeStructure(o)
            name = o.Name
            s.IfcType = "Column" if name.startswith("Col_") else ("Beam" if name.startswith("Beam_") else "Slab")
            s.Label = o.Label
            structs.append(s)
        doc.recompute()
        import importers.exportIFC as exportIFC
        ifc_path = os.path.splitext(OUT_PATH)[0] + ".ifc"
        exportIFC.export(structs, ifc_path)
        doc.save()
    except Exception as ex:
        ifc_path = None
        print("IFC export skipped:", ex)

if GUI:
    import FreeCADGui as Gui
    Gui.SendMsgToActiveView("ViewFit")
    Gui.activeDocument().activeView().viewIsometric()

n_obj = len(doc.Objects)
print(f"RC model built: {n_obj} objects -> {OUT_PATH}; STEP -> {step_path}" + (f"; IFC -> {ifc_path}" if ifc_path else ""))
