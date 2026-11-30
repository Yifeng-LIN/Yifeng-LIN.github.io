---
name: rc-frame-fem
description: Turn a photo or sketch of a building into a 3D reinforced-concrete frame, run a finite-element analysis with optional gravity and lateral (seismic or wind) loads, design the rebar (EC2 or GB 50010), and build the RC model in FreeCAD, either headless or live through a FreeCAD MCP server. Outputs reports, moment diagrams, section and rebar drawings, and FCStd/STEP/IFC files. Use for 拍照生成有限元, 钢筋混凝土框架, 重力/横向力/地震/风荷载计算, 配筋, FreeCAD 建模/画图, or "photo to structural model".
---

# 照片 → 有限元 → 钢筋混凝土配筋 → FreeCAD 模型

The pipeline runs in four steps. Each one writes files that you can check before the next step starts.

```
photo ──(1 you, vision)──▶ model.json ──(2 PyNite FE)──▶ results.json
                                     ──(3 RC design)──▶ design.json + report.md + rc_drawings.pdf
                                     ──(4 FreeCAD)────▶ rc_frame.FCStd / .step / .ifc
```

The scripts are in `scripts/` next to this file. `$SKILL` below means this skill's directory.

## 0. One-time setup

```bash
pip install PyNiteFEA==3.2.1 numpy matplotlib
```

FreeCAD is optional; step 4 needs it. `run_pipeline.py` looks for `freecadcmd` on PATH,
in `/opt/freecad/squashfs-root/usr/bin/` (an extracted AppImage), and in the standard macOS and Windows locations.
For a live FreeCAD window driven by Claude, see `references/freecad_mcp_setup.md`.

## 1. Photo → `model.json` (your job, using vision)

Follow `references/recognition_guide.md`: read the image literally (stage 1), then map it onto a template (stage 2). Apply the deterministic rules: Eurocode by default, longest dimension ≥ 10 m, and spans and storey heights rounded to whole metres when scaled.


1. Read the image(s) with the Read tool. Identify the storeys, the column lines in both
   directions, the spans, the roof type, openings, cantilevers and missing panels.
2. Set the scale from a known object. Typical references: door 2.10 m, storey 2.8–3.3 m,
   window sill 0.9 m, brick course 65 mm + 10 mm joint (GB) or 75 mm (EU), car 4.5 m.
3. Simplify the building to a **regular orthogonal grid**: `grid.x`, `grid.y`, `grid.levels`. Use
   `omit` (member names) and `slab.omit_panels` for voids, and `member_overrides` for
   members of a different size.
4. Assign trial sections when the photo does not show them. Beams: h ≈ L/12 for main beams and L/15 for secondary beams, b ≈ h/2,
   with b ≥ 250 mm. Columns: ≥ 350×350 for 2–3 storeys and ≥ 400×400 for 4–6 storeys.
5. Write **every assumption** into `assumptions[]`, because the report prints them.
6. Copy the schema from `references/model_schema.md`, or start from `examples/sample_frame.json`.
7. **The photo is not a building** (a chair, table, toy, sculpture, vehicle, sketch …): never refuse. Estimate the object's real size, then
   scale it up uniformly until its largest dimension is ≥ 8 m with storeys ≥ 3 m, or to the size the user asks for. Map its load path:
   legs and posts → columns, rails and frames → beams, seats, tops and shelves → slabs. Snap that to the grid and delete the parts
   the object lacks with `omit` (e.g. a chair's front posts stop at the seat). Record the scale factor in `assumptions`.
   Members that are not connected to the ground are dropped automatically, and panels with a missing edge beam get no slab.

When the user does not say, choose these defaults yourself and state them at the end:
- code `EC2` (French, European or other users) or `GB50010` (Chinese projects)
- seismic `ag_g = 0.10`, `q = 3.9` (EC8 DCM frame); or GB `alpha_max = 0.08` (7度 0.10g)
- live 2.0 kPa, roof 1.0 kPa (flat accessible roof 2.0), finishes 1.5 kPa, façade 8 kN/m

## 2–4. Run the pipeline

```bash
python $SKILL/scripts/run_pipeline.py model.json --out out/            # gravity + lateral from model.json
python $SKILL/scripts/run_pipeline.py model.json --out out/ --lateral wind --dir x
python $SKILL/scripts/run_pipeline.py model.json --out out/ --no-gravity --lateral seismic   # lateral only
python $SKILL/scripts/run_pipeline.py model.json --out out/ --auto-size 4  # grow failing members and re-analyse
python $SKILL/scripts/run_pipeline.py model.json --out out/ --freecad skip # no FreeCAD step
```

Toggles (可选):
- **重力 (gravity)**: on by default; `--no-gravity` or `options.gravity: false`. G = self weight of beams, columns and slabs + finishes + façade; Q = live load.
- **横向力 (lateral)**: `--lateral seismic|wind|none` and `--dir x|y|x,y`.
  - seismic: equivalent static method, V = Cs·W, distributed to storeys ∝ W·z. Cs comes from `Cs`, or from EC8 `ag_g,S,q`, or from GB `alpha_max`.
  - wind: storey force = `q_kPa · Cf · building width · tributary height`.
- The combinations come from `scripts/codes.py`: EC2 1.35G+1.5Q, G+ψ2Q±E, and wind with leading Q or W; GB 1.3G+1.5Q, 1.3(G+0.5Q)±1.4E.

Outputs in `out/`:

| file | content |
|---|---|
| `report.md` | assumptions, storey forces, combinations, drift, column and beam tables, failing checks |
| `model_3d.png` | frame wireframe with member marks (KZ/KL) and lateral load arrows |
| `moments_*.png` | ULS moment envelope for every frame line |
| `rc_drawings.pdf`, `sections.png` | section details (support and mid-span), column sections, beam rebar elevations |
| `design.json` | geometry + reinforcement for every member (input to FreeCAD) |
| `rc_frame.FCStd/.step/.ifc` | 3D RC model: concrete (Part/Arch), bars and stirrups, slabs |

To preview the FreeCAD model without a GUI:
```bash
python $SKILL/scripts/render_preview.py out/rc_frame.FCStd out/preview.png              # concrete
python $SKILL/scripts/render_preview.py out/rc_frame.FCStd out/beam.png --member BX1_1_1 # rebar cage
```

## Using a live FreeCAD through MCP

If tools named like `mcp__freecad__execute_code` are available (neka-nat/freecad-mcp):
1. Run steps 2–3 with `--freecad skip`.
2. Call `execute_code` with code `RC_DESIGN_PATH = r"<abs path>/design.json"\n` followed by
   the full text of `scripts/freecad_build.py`. The model appears in the user's FreeCAD window,
   grouped as Concrete / Reinforcement / Slabs, and is saved next to design.json.
3. Call `get_view` (Isometric) to show it to the user. To refine the model, use `edit_object` or more `execute_code` calls.
4. If you need FreeCAD FEM with CalculiX on a single member, `run_fem_analysis` exists. The frame analysis
   itself stays in PyNite, which is faster and gives beam forces that rebar design can use directly.

If no MCP is available but FreeCAD is on the machine, the pipeline runs `freecadcmd` headless.
If FreeCAD is not installed at all, give the user `freecad_build.py` with the instruction to run it as a macro.

## Reporting back

- Show `model_3d.png`, one moment diagram, `sections.png` and a preview image.
- Summarise: base shear, maximum drift, governing members, failing checks (and what `--auto-size` changed).
- Always state the photo assumptions and the limits below.

## Limits (always tell the user)

This is a preliminary design and must not be used for construction. It does not include second-order (P-Δ) effects
(slender columns are flagged), torsion, capacity design (strong column / weak beam), joints,
foundations, anchorage and laps, crack width, fire, or modal or response-spectrum analysis. The infill is treated as load only.
A licensed structural engineer has to verify the design.

## Web version: a deterministic pipeline

Models can be **orthogonal grids** or **free 3D structures**: nodes, members in any direction, polygon slab panels, and fixed or pinned supports. Free templates: deck arch bridge, slant-legged rigid frame bridge, circular radial frame, ribbed dome on a wall. Claude can also return nodes and members directly (`free3d`).


`web/rc_studio.html` is published at https://claude.ai/artifact/Eu2Syd6c6mdh1sLJTDYEHx. Its UI is in Chinese, English and French.
Every stage has explicit inputs, outputs and pass/fail checks. A stage is changed and re-verified on its own, one at a time.

| # | stage | module | gate |
|---|---|---|---|
| 1 | input (text / voice / photo / sketch, scale factor) | app.js | normalised + FNV hash of the input |
| 2 | model (grid, omissions, floating members dropped) | core.js `buildFrame` | connectivity to the ground |
| 3 | FE analysis (3D frame, cases G/Q/E/W) | core.js `analyze` | equilibrium ΣR + ΣF = 0, residual < 1e-6 |
| 4 | section design (ULS) | core.js `designAll` | N-M, flexure, shear, deflection |
| 5 | detailing (continuous bent bars per code) | detailing.js | mandrels, 135° hooks, anchorage, couplers / laps, spacing, cover, restraint, lever arm after layer moves → checks + bar schedule |
| 6 | clash check | detailing.js `clashCheck` | every bar (every link copy) against every other bar: axis distance ≥ r1 + r2 − 1 mm |
| 7 | drawings / export | drawing.js, freecad_build.py | DXF R12 (ezdxf audit 0 errors), FreeCAD sweeps along line+arc centre-lines |

Detailing works on bar lines, not single members:
- Members of one family that continue through a node within 35° form a line (beam line, column stack, arch rib, ring beam). At most two lines per family meet at a node.
- Continuous bars run along the whole line. Kinks get circular fillets on the code mandrel (EC2 Tab. 8.1N / GB 50010). Bars longer than 12 m are split by mechanical couplers. A depth step over 150 mm ends the bars there with an anchorage.
- Placement order: curved column lines (arch ribs), column bars reserved, then beam lines (closest to global X first). Each layer goes where it clears every bar already placed: sideways first, then the layer moves inward 4 mm at a time, then extra layers. A lowered top layer gets extra support bars for the lost lever arm (check `layerShift`).
- Corner bars sit inside the link bends. Link hook tails, crossties and their hook side are part of the obstacle set.
- Column stacks are spliced with couplers at mid-height of the storey above (no lap cranks). Top bends and starter feet are staggered by one bar diameter per face.
- Links and ties are moved along the member so that no bar crossing them touches their outline.
- Mitred concrete (bisector planes) for members of bent lines, in the viewer and in FreeCAD.

The FE view uses ANSYS-style 9-band contours with MX/MN markers. One-finger drag rotates, two fingers pan and pinch to zoom, a trackpad two-finger scroll pans, and Shift or right-drag pans.
Rebuild with `python web/build.py` and republish. The FreeCAD macro uses `design.detail` (member links and column bars) and `design.lines` (continuous line bars) when present, and `design.miter` for mitred ends.
