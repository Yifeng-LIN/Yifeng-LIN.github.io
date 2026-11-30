# Recognition guide: photo / drawing / sketch / text → model

Recognition has two stages followed by a deterministic generator. The web tool (`web/app.js`, `promptRead` / `promptMap`) and this skill follow the same procedure.

## Stage 1: read, don't design
Extract everything literally before deciding anything:
1. **Candidates**: the 3 most likely structure types (ids below), each with a probability and the visible evidence.
2. **Texts**: every legible string exactly as written, with what it refers to:
   - axis labels (1 2 3 / A B C)
   - dimension strings (6000, 7200, 3×8000)
   - elevation marks (±0.000, +13.700)
   - titles and scale notes
3. **Counts**: storeys, bays along the long side, bays across, piers, spans, generating units, cranes.
4. **Dimensions**: `{item, value_m, source: written | measured | estimated, basis}`. Written values beat measured values, and measured values beat estimates.
5. **Features**:
   - plant: turbine hall, boiler house, chimney, cooling tower, containment dome, crane, bunker bay
   - bridge: deck, piers, bearings, abutments
   - general: cantilevers, openings, roof type
6. **Scale references**: door 2.1 m, person 1.7 m, car 4.5 m, truck 12 m, rail car 20–25 m, traffic lane 3.5 m, brick course 60–75 mm.
7. **Kind**: photo, drawing or sketch; whether it is a building; what the object is; its real size when it is not a building.

## Stage 2: map onto a template
| id | recognise by | main parameters |
|---|---|---|
| `thermal_main` | boiler house, chimney, cooling towers, long tall turbine hall, coal conveyors | longitudinal bays, turbine span 27–33 m, deaerator + bunker bays, levels |
| `nuclear_ci` | turbine hall next to a cylindrical containment with dome | span 36–45 m, operating floor 15–20 m |
| `nuclear_aux` | massive windowless blocks around the containment | dense 6–8 m grid, thick slabs, heavy loads, high seismic |
| `hydro` | powerhouse at a dam toe, penstocks, tailrace, crane | unit bays 15–25 m, hall span 20–30 m |
| `substation` | control building next to a switchyard (transformers, gantries) | 2–3 storeys, 7–8 m grid, equipment load |
| `bridge` | deck on a few piers, abutments, spans 20–60 m | span list, deck width, pier height |
| `viaduct` | many equal spans on single or double column piers | 25–35 m spans, bent width, pier height |
| `industrial` | single-storey hall, roof lights, crane rails | clear span 18–30 m, 6–9 m bays |
| `building` | multi-storey office / housing / school | spans, storey heights |
| `arch_bridge` (free 3D) | curved arch carrying the deck through spandrel columns | span, rise, width, deck level, panels |
| `rigid_frame_bridge` (free 3D) | two inclined legs from the valley sides to the deck | span, leg projection, deck level, side spans |
| `radial_building` (free 3D) | circular plan: rings of columns, radial and ring beams | ring radii, radial lines, storey heights |
| `ribbed_dome` (free 3D) | dome on a cylindrical wall (containment-like, tanks, round halls) | radius, wall height, rise, ribs, rings |
| `free3d` | any other non-orthogonal structure (inclined, curved, towers, irregular) | nodes `[id,x,y,z]`, members `[i,j,role,b,h]`, panels, supports |
| `custom` | anything else (furniture, objects, unusual forms) | free-form grid + omitted members |

Fill each parameter from written dimensions first, then from counts × a typical module, then from the template default.

## Free 3D models
Structures do not have to be orthogonal frames. A free model is a list of nodes, members (any direction), polygon slab panels and supports (fixed or pinned):
- Member axes follow the FE convention: x along the member; y = global X for vertical members, otherwise "up" in the member's vertical plane; z = x × y.
- Self-weight and panel loads act in global −Z and are split into axial and transverse parts. A panel load goes to its edge members in proportion to edge length, or to the nodes where an edge has no member.
- Seismic forces follow the lateral force method on nodal masses: F_i = V·W_i·z_i / ΣW·z.
- Members in compression (N / (A·fcd) > 0.1), such as arch ribs and inclined struts, are designed for N-M as beam-columns.
- Detailing uses connectivity: members that continue within 35° form bar lines with continuous bent bars; at most two lines per family cross at a node.
- Templates avoid points where many bars would meet: radial plans stop at an inner ring (core), domes end at a crown ring, and an arch bridge's end piers do not stand on the springings (the deck ends rest on the abutments).

## Deterministic rules (applied in code, not left to the model)
- **Code**: Eurocode (EC2 / EN 1990 / EN 1998) by default. Only a manual choice switches to GB.
- **Overall size**: the longest of length, width and height must be **≥ 10 m**. Anything smaller is scaled up uniformly to 10 m.
- **Whole metres** (free models: node coordinates are rounded, and coincident nodes are merged): whenever a model is scaled (an object, a sketch, or a chosen scale factor), every span and storey height is rounded to whole metres (spans ≥ 1 m, storeys ≥ 3 m). If rounding drops the longest dimension below 10 m, the largest span in that direction gets +1 m until it reaches 10 m.
- **Templates**: the generator turns parameters into the grid, sections, loads and omitted members. A large main bay keeps floors only at the listed levels and the roof, and gets main-span beam overrides.
- Every result then goes through the pipeline gates: equilibrium, ULS design, detailing checks, DXF audit.

## Limits to state in every answer
- Nuclear safety-related structures need nuclear codes (RCC-CW, ACI 349, GB 50267, NB/T); here they are approximated as frames.
- Containment shells, shear walls, crane and machine loads, and the full bridge load models (EN 1991-2 / JTG D60) are not modelled.
