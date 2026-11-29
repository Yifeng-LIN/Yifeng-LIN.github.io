# model.json schema

Units: m, kN, kPa. x and y are horizontal; z points up. The ground level `levels[0]` is fully fixed.

```jsonc
{
  "project": "name shown in report and drawings",
  "code": "EC2",                 // "EC2" | "GB50010"
  "concrete": "C30/37",          // EC2: C20/25…C50/60   GB: C25…C50
  "steel": "B500B",              // EC2: B500A/B/C       GB: HRB400, HRB500
  "grid": {
    "x": [0, 4.5, 9.0],          // column lines along x
    "y": [0, 5.0],               // column lines along y
    "levels": [0, 3.3, 6.3]      // floor levels (top of slab); first = foundation
  },
  "sections": {
    "column": {"b": 0.40, "h": 0.40},   // b along x, h along y
    "beam_x": {"b": 0.30, "h": 0.50},   // beams spanning along x
    "beam_y": {"b": 0.30, "h": 0.55}    // or a single "beam" for both
  },
  "member_overrides": {"C1_0_1": {"b": 0.5, "h": 0.5}},
  "omit": ["BX0_1_2", "C2_1_3"],         // members to delete (voids, double-height)
  "slab": {"thickness": 0.18, "omit_panels": [[0, 0, 2]]},  // [ix, iy, level] bay index
  "loads": {
    "finishes_kPa": 1.5, "roof_finishes_kPa": 2.5,
    "live_kPa": 2.0, "roof_live_kPa": 1.0,
    "facade_line_kN_m": 8.0       // infill wall on perimeter beams (not on roof)
  },
  "lateral": {
    "type": "seismic",            // "seismic" | "wind" | "none"
    "directions": ["x", "y"],
    // seismic: either "Cs": 0.1, or EC8 {"ag_g":0.15,"S":1.2,"q":3.9,"lambda":0.85}, or GB {"alpha_max":0.08}
    // wind:    {"q_kPa": 0.8, "Cf": 1.3, "parapet_m": 1.0}
  },
  "options": {"gravity": true, "cracked": true},  // cracked: EI x0.5 beams, x0.7 columns
  "assumptions": ["scale from door 2.10 m", "..."]
}
```

## Member naming

| name | meaning |
|---|---|
| `C{ix}_{iy}_{iz}` | column at grid (ix, iy), storey below level iz |
| `BX{ix}_{iy}_{iz}` | beam along x from x[ix] to x[ix+1], on line y[iy], level iz |
| `BY{ix}_{iy}_{iz}` | beam along y from y[iy] to y[iy+1], on line x[ix], level iz |

Slab load reaches the beams through 45° yield lines (triangular or trapezoidal loads). Lateral storey
forces are shared equally among the nodes of each level, because the beams act as axial ties. There is no rigid diaphragm and no accidental torsion.

Design marks: `KZn` columns, `KL n` beams. Members with identical section and reinforcement share a mark.
