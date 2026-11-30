// ===== Infrastructure templates: recognition cues (for Claude) + deterministic parametric generators =====
// A template turns a small set of semantic parameters into a full grid model (spans, levels, sections,
// loads, omitted members). The same parameters always give the same model.
const TPL = (() => {
  // ---- parameter vocabulary shared by all templates
  const PL = {
    spans_x: { zh: "纵向跨度 x（m，可写 9*8 表示 8 跨 9 m）", en: "Spans along x (m; 9*8 = eight 9 m bays)", fr: "Portées en x (m ; 9*8 = huit travées de 9 m)" },
    spans_y: { zh: "横向跨度 y（m）", en: "Spans along y (m)", fr: "Portées en y (m)" },
    heights: { zh: "层高 / 墩高（m，自下而上）", en: "Storey / pier heights (m, bottom up)", fr: "Hauteurs d’étage / de pile (m, de bas en haut)" },
    span_main: { zh: "大跨主厂房跨度（m）", en: "Main hall span (m)", fr: "Portée du hall principal (m)" },
    floors_main: { zh: "大跨内楼层标高（m，如运转层）", en: "Floor levels inside the main hall (m, e.g. operating floor)", fr: "Niveaux de plancher dans le hall (m, ex. plancher d’exploitation)" },
    col: { zh: "柱 / 墩 b×h（mm）", en: "Column / pier b×h (mm)", fr: "Poteau / pile b×h (mm)" },
    beam_x: { zh: "x 向梁 b×h（mm）", en: "Beam x b×h (mm)", fr: "Poutre x b×h (mm)" },
    beam_y: { zh: "y 向梁 b×h（mm）", en: "Beam y b×h (mm)", fr: "Poutre y b×h (mm)" },
    beam_main: { zh: "大跨梁 b×h（mm）", en: "Main-span beam b×h (mm)", fr: "Poutre de grande portée b×h (mm)" },
    slab: { zh: "板 / 桥面板厚（mm）", en: "Slab / deck thickness (mm)", fr: "Épaisseur dalle / tablier (mm)" },
    live: { zh: "活载 / 设备 / 交通荷载（kPa）", en: "Imposed / equipment / traffic load (kPa)", fr: "Charge d’exploitation / équipements / trafic (kPa)" },
    facade: { zh: "周边线荷载（kN/m）", en: "Edge line load (kN/m)", fr: "Charge linéique de rive (kN/m)" },
    ag: { zh: "设计地震加速度 ag/g", en: "Design ground acceleration ag/g", fr: "Accélération de calcul ag/g" },
    span: { zh: "主跨（m）", en: "Main span (m)", fr: "Portée principale (m)" },
    rise: { zh: "矢高（m）", en: "Rise (m)", fr: "Flèche (m)" },
    width: { zh: "宽度 / 肋间距（m）", en: "Width / rib spacing (m)", fr: "Largeur / entraxe (m)" },
    deck_h: { zh: "桥面高度（m，自拱脚起）", en: "Deck level above springing (m)", fr: "Niveau du tablier (m)" },
    n_div: { zh: "分段数", en: "Number of panels", fr: "Nombre de panneaux" },
    side_span: { zh: "边跨（m）", en: "Side span (m)", fr: "Travée de rive (m)" },
    leg_proj: { zh: "斜腿水平投影（m）", en: "Leg horizontal projection (m)", fr: "Projection horizontale des béquilles (m)" },
    radii: { zh: "环半径（m，由内向外）", en: "Ring radii (m, inside out)", fr: "Rayons des anneaux (m)" },
    n_radial: { zh: "径向分格数", en: "Number of radial lines", fr: "Nombre de files radiales" },
    radius: { zh: "半径（m）", en: "Radius (m)", fr: "Rayon (m)" },
    wall_h: { zh: "筒壁高度（m）", en: "Wall height (m)", fr: "Hauteur du fût (m)" },
    n_rings: { zh: "穹顶环数", en: "Number of dome rings", fr: "Nombre d’anneaux de coupole" },
    arch: { zh: "拱肋 / 经向肋 b×h（mm）", en: "Arch rib / meridian rib b×h (mm)", fr: "Arc / nervure b×h (mm)" },
    leg: { zh: "斜腿 b×h（mm）", en: "Inclined leg b×h (mm)", fr: "Béquille b×h (mm)" },
  };
  const NAME = {
    auto: { zh: "自动识别", en: "Detect automatically", fr: "Détection automatique" },
    building: { zh: "多层建筑（办公 / 住宅 / 学校）", en: "Multi-storey building", fr: "Bâtiment à étages" },
    thermal_main: { zh: "火电厂主厂房（汽机房 + 除氧间 + 煤仓间）", en: "Thermal power plant main building", fr: "Bâtiment principal de centrale thermique" },
    nuclear_ci: { zh: "核电常规岛汽机厂房", en: "Nuclear conventional island turbine hall", fr: "Salle des machines (îlot conventionnel)" },
    nuclear_aux: { zh: "核岛辅助厂房（框架近似）", en: "Nuclear auxiliary building (frame model)", fr: "Bâtiment des auxiliaires nucléaires (modèle portique)" },
    hydro: { zh: "水电站地面厂房", en: "Hydropower surface powerhouse", fr: "Usine hydroélectrique de surface" },
    bridge: { zh: "多跨连续梁桥（墩梁固结）", en: "Multi-span continuous bridge (integral piers)", fr: "Pont continu multi-travées (piles encastrées)" },
    viaduct: { zh: "城市高架 / 轨道交通高架", en: "Urban / rail viaduct", fr: "Viaduc urbain / ferroviaire" },
    substation: { zh: "变电站主控楼", en: "Substation control building", fr: "Bâtiment de commande de poste électrique" },
    industrial: { zh: "单层工业厂房 / 仓库", en: "Single-storey industrial hall", fr: "Halle industrielle de plain-pied" },
    arch_bridge: { zh: "上承式拱桥（自由三维）", en: "Deck arch bridge (free 3D)", fr: "Pont en arc à tablier supérieur (3D libre)" },
    rigid_frame_bridge: { zh: "斜腿刚构桥（自由三维）", en: "Slant-legged rigid frame bridge (free 3D)", fr: "Pont à béquilles (3D libre)" },
    radial_building: { zh: "圆形放射框架（自由三维）", en: "Circular radial frame (free 3D)", fr: "Ossature circulaire rayonnante (3D libre)" },
    ribbed_dome: { zh: "肋形穹顶 / 筒壁（自由三维）", en: "Ribbed dome on a cylindrical wall (free 3D)", fr: "Coupole nervurée sur fût (3D libre)" },
    free3d: { zh: "自由三维识别（任意杆件）", en: "Free 3D recognition (any members)", fr: "Reconnaissance 3D libre (barres quelconques)" },
    custom: { zh: "自由识别（其他物体 / 草图）", en: "Free-form (other objects / sketches)", fr: "Forme libre (autres objets / croquis)" },
  };
  const GROUP = { energy: { zh: "能源与核电", en: "Energy & nuclear", fr: "Énergie et nucléaire" }, transport: { zh: "桥梁与交通", en: "Bridges & transport", fr: "Ponts et transports" }, bldg: { zh: "建筑", en: "Buildings", fr: "Bâtiments" }, other: { zh: "其他", en: "Other", fr: "Autre" } };
  const agToAlpha = ag => ag <= 0.05 ? 0.04 : ag <= 0.10 ? 0.08 : ag <= 0.15 ? 0.12 : ag <= 0.20 ? 0.16 : ag <= 0.30 ? 0.24 : 0.32;

  // ---- template definitions
  const T = {
    building: { group: "bldg",
      cues: "multi-storey office, residential, school or hospital frame; regular window rhythm; storey height 3-4.5 m",
      params: { spans_x: [7.2, 7.2, 7.2, 7.2], spans_y: [7.2, 6.0, 7.2], heights: [4.5, 3.6, 3.6, 3.6, 3.6], col: [600, 600], beam_x: [300, 650], beam_y: [300, 650], slab: 150, live: 2.5, facade: 10, ag: 0.10 },
      notes: { zh: ["按规则框架建模；楼梯、电梯井与剪力墙未建模"], en: ["Modelled as a regular frame; stairs, lift cores and shear walls are not modelled"], fr: ["Modélisé en portique régulier ; escaliers, noyaux et voiles non modélisés"] } },
    thermal_main: { group: "energy",
      cues: "coal / gas fired power station main building: long tall block (30-45 m) beside a boiler house, chimney or stack, cooling towers, coal conveyor galleries; inside a turbine hall with overhead crane and an operating floor at 12-17 m, then deaerator bay and coal bunker bay",
      params: { spans_x: [9, 9, 9, 9, 9, 9, 9, 9, 9], span_main: 30, spans_y: [10, 12], heights: [6.9, 6.8, 12.3, 10.5], floors_main: [], col: [1000, 1400], beam_x: [500, 1000], beam_y: [450, 1000], beam_main: [800, 2500], slab: 200, live: 10, facade: 15, ag: 0.10 },
      notes: { zh: ["汽机房大跨屋面按混凝土梁近似（实际多为钢屋架）", "吊车荷载、汽轮机基座与设备动力荷载未建模", "汽机房为通高大空间（只设屋面）；运转层由汽机基座与中间柱支承，未建模，可在“大跨内楼层标高”中加入"], en: ["The turbine-hall roof span is approximated by RC beams (often a steel truss in practice)", "Crane loads, turbine pedestal and machine dynamic loads are not modelled", "The turbine hall is full height (roof only); the operating floor sits on the turbine pedestal and intermediate columns and is not modelled. Add it under \"Floor levels inside the main hall\""], fr: ["La toiture de la salle des machines est approchée par des poutres BA (souvent une charpente métallique)", "Charges de pont roulant, massif de turbine et charges dynamiques non modélisés", "Salle des machines sur toute la hauteur (toiture seule) ; le plancher d’exploitation repose sur le massif et des poteaux intermédiaires, non modélisé. L’ajouter dans « Niveaux de plancher dans le hall »"] } },
    nuclear_ci: { group: "energy",
      cues: "nuclear power plant conventional island: very long turbine hall next to a cylindrical containment building with a dome; clear span 36-45 m, operating floor 15-20 m, roof 30-40 m",
      params: { spans_x: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10], span_main: 36, spans_y: [12], heights: [8.5, 9.0, 15.5], floors_main: [], col: [1600, 2200], beam_x: [800, 1600], beam_y: [600, 1300], beam_main: [1200, 3200], slab: 300, live: 10, facade: 15, ag: 0.20 },
      notes: { zh: ["常规岛按工业建筑规范近似；核安全相关厂房须按核电规范（RCC-CW / ACI 349 / GB 50267 / NB/T）设计", "吊车、汽轮发电机基座未建模"], en: ["Conventional island approximated with general codes; safety-related buildings need nuclear codes (RCC-CW / ACI 349 / GB 50267 / NB/T)", "Crane and turbine-generator pedestal not modelled"], fr: ["Îlot conventionnel approché avec les règles générales ; les bâtiments classés sûreté relèvent des codes nucléaires (RCC-CW / ACI 349 / GB 50267 / NB/T)", "Pont roulant et massif du groupe turbo-alternateur non modélisés"] } },
    nuclear_aux: { group: "energy",
      cues: "nuclear island auxiliary, fuel or control building: massive, mostly windowless concrete blocks around the containment; thick walls and slabs; dense grid 6-8 m",
      params: { spans_x: [7, 7, 7, 7, 7, 7], spans_y: [7, 7, 7, 7], heights: [6, 6, 6, 6, 6], col: [1300, 1300], beam_x: [600, 1200], beam_y: [600, 1200], slab: 600, live: 15, facade: 40, ag: 0.30 },
      notes: { zh: ["实际为剪力墙 / 厚墙结构，此处仅按框架近似，厚墙作为线荷载", "安全壳（预应力壳体）不在本工具范围内", "必须按核电规范与场地地震谱复核，本结果仅供方案比选"], en: ["Really a shear-wall / thick-wall structure; approximated here as a frame with walls as line loads", "The prestressed containment shell is outside the scope of this tool", "Must be checked with nuclear codes and the site spectrum; scheme comparison only"], fr: ["Structure réelle à voiles épais ; approchée ici par un portique, les voiles en charges linéiques", "L’enceinte précontrainte est hors du champ de cet outil", "À vérifier avec les codes nucléaires et le spectre du site ; comparaison de variantes uniquement"] } },
    hydro: { group: "energy",
      cues: "hydropower surface powerhouse at a dam toe or river bank: generating units in a row, penstocks, tailrace, overhead or gantry crane, large span hall, erection bay",
      params: { spans_x: [20, 20, 20, 20], span_main: 26, spans_y: [8], heights: [10, 16], floors_main: [10], col: [1200, 2000], beam_x: [600, 1400], beam_y: [500, 1000], beam_main: [900, 2400], slab: 300, live: 20, facade: 15, ag: 0.15 },
      notes: { zh: ["下部块体（蜗壳、尾水管）为大体积混凝土，未建模", "桥机荷载未建模"], en: ["The substructure mass concrete (spiral case, draft tube) is not modelled", "Overhead crane loads are not modelled"], fr: ["Le béton de masse de l’infrastructure (bâche spirale, aspirateur) n’est pas modélisé", "Charges de pont roulant non modélisées"] } },
    bridge: { group: "transport",
      cues: "highway or road bridge: deck on a few piers, spans 20-60 m, abutments at both ends, bearings, crash barriers; elevation view shows pier heights",
      params: { spans_x: [30, 40, 40, 30], spans_y: [9], heights: [12], col: [1800, 1800], beam_x: [1600, 2200], beam_y: [1800, 2000], slab: 300, live: 9, facade: 3, ag: 0.15 },
      notes: { zh: ["按墩梁固结的整体式框架近似；两端桥台按桥墩近似，支座未建模", "交通荷载按均布 9 kPa 近似（EN 1991-2 LM1 车道 1），未计集中轴载与冲击；正式设计须按 EN 1991-2 / JTG D60", "x 向梁代表主梁（每侧一片），y 向梁为盖梁"], en: ["Approximated as an integral frame with piers fixed to the deck; abutments modelled as piers, bearings not modelled", "Traffic as a 9 kPa UDL (EN 1991-2 LM1 lane 1) without tandem axles or dynamic factor; final design per EN 1991-2 / JTG D60", "Beams along x are the main girders (one per side); beams along y are the pier caps"], fr: ["Approché par un portique intégral, piles encastrées au tablier ; culées modélisées en piles, appareils d’appui non modélisés", "Trafic en charge répartie 9 kPa (EN 1991-2 LM1 voie 1) sans tandem ni coefficient dynamique ; calcul définitif selon EN 1991-2", "Poutres en x = poutres principales (une par côté) ; poutres en y = chevêtres"] } },
    viaduct: { group: "transport",
      cues: "urban elevated road or rail viaduct: many equal spans 25-35 m on single or double column piers along a street or track",
      params: { spans_x: [25, 25, 25, 25, 25, 25], spans_y: [6.5], heights: [10], col: [1500, 1500], beam_x: [1200, 1800], beam_y: [1600, 1600], slab: 300, live: 12, facade: 5, ag: 0.15 },
      notes: { zh: ["双柱墩框架近似，轨道 / 车辆荷载按均布近似，未计列车动力与制动力"], en: ["Double-column bents; rail or traffic load as a UDL without train dynamics or braking"], fr: ["Palées à deux colonnes ; charge ferroviaire ou routière répartie, sans dynamique ni freinage"] } },
    substation: { group: "energy",
      cues: "substation control / relay building near a switchyard with transformers and gantries; 2-3 storeys, cable floor",
      params: { spans_x: [7.5, 7.5, 7.5, 7.5, 7.5], spans_y: [8, 6, 8], heights: [5.5, 4.5, 4.5], col: [600, 600], beam_x: [350, 750], beam_y: [350, 750], slab: 150, live: 7, facade: 8, ag: 0.15 },
      notes: { zh: ["设备荷载按均布 7 kPa 近似，电缆夹层荷载未单独建模"], en: ["Equipment load as a 7 kPa UDL; cable floor not modelled separately"], fr: ["Charge d’équipements répartie 7 kPa ; faux-plancher de câbles non modélisé à part"] } },
    industrial: { group: "bldg",
      cues: "single-storey industrial hall or warehouse with a large clear span, sometimes crane rails, roof lights",
      params: { spans_x: [7.5, 7.5, 7.5, 7.5, 7.5, 7.5, 7.5, 7.5], spans_y: [24], heights: [12], col: [600, 900], beam_x: [400, 800], beam_y: [600, 2000], slab: 120, live: 0.7, facade: 5, ag: 0.10 },
      notes: { zh: ["大跨屋面按混凝土梁近似（实际多为预应力梁或钢屋架）；吊车荷载未建模"], en: ["Large roof span approximated by RC beams (often prestressed or steel in practice); crane loads not modelled"], fr: ["Grande portée de toiture approchée par des poutres BA (souvent précontraintes ou métalliques) ; pont roulant non modélisé"] } },
  };
  // ---- free 3D templates: build(p) -> { nodes, members, panels, supports }
  const mm2m = a => ({ b: a[0] / 1000, h: a[1] / 1000 });
  function FreeModel() { this.nodes = []; this.members = []; this.panels = []; this.supports = []; this.ix = {}; }
  FreeModel.prototype.node = function (x, y, z) { const k = [x, y, z].map(v => Math.round(v * 1000) / 1000).join(","); if (!this.ix[k]) { this.ix[k] = "N" + (this.nodes.length + 1); this.nodes.push([this.ix[k], +x.toFixed(3), +y.toFixed(3), +z.toFixed(3)]); } return this.ix[k]; };
  FreeModel.prototype.mem = function (i, j, sec, role) { if (i !== j) this.members.push({ id: "M" + (this.members.length + 1), i, j, b: sec.b, h: sec.h, role: role || "auto" }); };
  const FREE = {
    arch_bridge: { group: "transport",
      cues: "deck arch bridge: a curved concrete arch springing from the valley sides carries the deck through spandrel columns; open spandrels; arch rise 1/4-1/8 of the span",
      params: { span: 60, rise: 12, width: 10, deck_h: 15, n_div: 12, arch: [1200, 1800], col: [800, 800], beam_x: [1000, 1500], beam_y: [800, 1200], slab: 300, live: 9, facade: 3, ag: 0.15 },
      build(p) {
        const F = new FreeModel(), n = p.n_div, L = p.span, f = p.rise, H = Math.max(p.deck_h, f + 1.5), ys = [0, p.width];
        const z = x => 4 * f * x * (L - x) / (L * L);
        const A = ys.map(y => Array.from({ length: n + 1 }, (_, k) => F.node(k * L / n, y, z(k * L / n))));
        const Dk = ys.map(y => Array.from({ length: n + 1 }, (_, k) => H - z(k * L / n) < 0.8 ? null : F.node(k * L / n, y, H)));
        ys.forEach((y, s) => {
          for (let k = 0; k < n; k++) F.mem(A[s][k], A[s][k + 1], mm2m(p.arch), "beam");
          // no pier on the springings: the deck ends rest on the abutments (bearings), the arch springs from its own footing
          for (let k = 0; k <= n; k++) { if (k === 0 || k === n) { Dk[s][k] = F.node(k * L / n, y, H); continue; } if (Dk[s][k]) F.mem(A[s][k], Dk[s][k], mm2m(p.col), "column"); else Dk[s][k] = A[s][k]; }
          for (let k = 0; k < n; k++) F.mem(Dk[s][k], Dk[s][k + 1], mm2m(p.beam_x), "beam");
        });
        for (let k = 0; k <= n; k++) { F.mem(Dk[0][k], Dk[1][k], mm2m(p.beam_y), "beam"); if (k % 3 === 0 && k > 0 && k < n) F.mem(A[0][k], A[1][k], mm2m(p.beam_y), "beam"); }
        for (let k = 0; k < n; k++) F.panels.push({ nodes: [Dk[0][k], Dk[0][k + 1], Dk[1][k + 1], Dk[1][k]], t: p.slab / 1000 });
        for (const s of [0, 1]) for (const k of [0, n]) F.supports.push([A[s][k], "fixed"], [Dk[s][k], "pinned"]);
        return F;
      },
      notes: { zh: ["拱肋按抛物线离散为直杆，立柱、纵梁、横梁与拱肋固结；拱脚固接", "交通荷载按均布近似；拱的面内屈曲与施工阶段未计算"], en: ["Parabolic arch ribs discretised into straight members; columns, girders and cross beams rigidly connected; fixed springings", "Traffic as a UDL; in-plane arch buckling and construction stages not checked"], fr: ["Arcs paraboliques discrétisés en barres droites ; montants, poutres et entretoises encastrés ; naissances encastrées", "Trafic en charge répartie ; flambement de l’arc et phasage non vérifiés"] } },
    rigid_frame_bridge: { group: "transport",
      cues: "slant-legged rigid frame bridge: two inclined legs rise from the valley sides to the deck, forming a trapezoid with the deck girder; abutments at both deck ends",
      params: { span: 50, leg_proj: 10, deck_h: 12, side_span: 15, width: 10, n_div: 10, leg: [1400, 1400], beam_x: [1200, 1800], beam_y: [900, 1200], slab: 300, live: 9, facade: 3, ag: 0.15 },
      build(p) {
        const F = new FreeModel(), L = p.span, a = Math.min(p.leg_proj, L / 2 - 2), H = p.deck_h, ys = [0, p.width];
        const xsD = [...new Set([-p.side_span, 0, a, L - a, L, L + p.side_span].concat(Array.from({ length: p.n_div + 1 }, (_, k) => a + k * (L - 2 * a) / p.n_div)).map(v => +v.toFixed(3)))].filter(x => x >= -p.side_span && x <= L + p.side_span).sort((u, v) => u - v);
        const D = ys.map(y => xsD.map(x => F.node(x, y, H)));
        ys.forEach((y, s) => {
          for (let k = 0; k < xsD.length - 1; k++) F.mem(D[s][k], D[s][k + 1], mm2m(p.beam_x), "beam");
          for (const [xf, xt] of [[0, a], [L, L - a]]) { const foot = F.node(xf, y, 0); F.mem(foot, D[s][xsD.indexOf(+xt.toFixed(3))], mm2m(p.leg), "column"); F.supports.push([foot, "fixed"]); }
          F.supports.push([D[s][0], "pinned"], [D[s][xsD.length - 1], "pinned"]);
        });
        xsD.forEach((x, k) => F.mem(D[0][k], D[1][k], mm2m(p.beam_y), "beam"));
        for (let k = 0; k < xsD.length - 1; k++) F.panels.push({ nodes: [D[0][k], D[0][k + 1], D[1][k + 1], D[1][k]], t: p.slab / 1000 });
        return F;
      },
      notes: { zh: ["斜腿与主梁固结，腿脚固接；两端桥台按铰支（支座）", "交通荷载按均布近似"], en: ["Legs rigidly connected to the girders, fixed feet; abutments as pinned bearings", "Traffic as a UDL"], fr: ["Béquilles encastrées dans les poutres, pieds encastrés ; culées sur appuis articulés", "Trafic en charge répartie"] } },
    radial_building: { group: "bldg",
      cues: "round or curved building: circular plan, columns on concentric rings, radial and ring beams, e.g. control towers, round offices, stadium-like plans",
      params: { radii: [6, 12, 18], n_radial: 16, heights: [4.5, 4, 4, 4], col: [600, 600], beam_x: [350, 700], beam_y: [350, 700], slab: 200, live: 3, facade: 8, ag: 0.10 },
      build(p) {
        const F = new FreeModel(), lv = [0]; for (const h of p.heights) lv.push(lv[lv.length - 1] + h);
        // the radial lines stop at an inner ring (core); radial bars cannot all meet in one point
        const pt = (r, j, z) => F.node(r * Math.cos(2 * Math.PI * j / p.n_radial), r * Math.sin(2 * Math.PI * j / p.n_radial), z);
        const r0 = Math.max(2, Math.round(p.radii[0] * 0.4)), rings = [r0, ...p.radii.filter(r => r > r0 + 1)], step = Math.max(1, Math.round(p.n_radial / 8));
        for (let iz = 1; iz < lv.length; iz++) {
          rings.forEach((r, ri) => { for (let j = 0; j < p.n_radial; j++) if (ri > 0 || j % step === 0) F.mem(pt(r, j, lv[iz - 1]), pt(r, j, lv[iz]), mm2m(p.col), "column"); });
          for (let ri = 0; ri < rings.length; ri++) for (let j = 0; j < p.n_radial; j++) {
            F.mem(pt(rings[ri], j, lv[iz]), pt(rings[ri], (j + 1) % p.n_radial, lv[iz]), mm2m(p.beam_y), "beam");
            if (ri === 0) continue;
            F.mem(pt(rings[ri - 1], j, lv[iz]), pt(rings[ri], j, lv[iz]), mm2m(p.beam_x), "beam");
            F.panels.push({ nodes: [pt(rings[ri - 1], j, lv[iz]), pt(rings[ri], j, lv[iz]), pt(rings[ri], (j + 1) % p.n_radial, lv[iz]), pt(rings[ri - 1], (j + 1) % p.n_radial, lv[iz])], t: p.slab / 1000 });
          }
          F.panels.push({ nodes: Array.from({ length: p.n_radial }, (_, j) => pt(r0, j, lv[iz])), t: p.slab / 1000 });
        }
        return F;
      },
      notes: { zh: ["环梁按弦线直梁近似；径向梁止于内环（核心筒位置），内环每隔数格设柱，避免钢筋在圆心交汇"], en: ["Ring beams approximated by straight chords; radial beams stop at an inner ring (core position) carried by a few columns, so bars never converge in one point"], fr: ["Poutres annulaires approchées par des cordes ; les radiales s’arrêtent sur un anneau intérieur (noyau) porté par quelques poteaux, les barres ne convergent jamais en un point"] } },
    ribbed_dome: { group: "energy",
      cues: "dome on a cylindrical wall: containment-like domed building, tanks, silos, planetarium or large round hall; meridian ribs and rings",
      params: { radius: 20, wall_h: 12, rise: 10, n_radial: 16, n_rings: 5, col: [1000, 1000], arch: [800, 1200], beam_y: [600, 1000], slab: 300, live: 1, facade: 0, ag: 0.20 },
      build(p) {
        const F = new FreeModel(), R = p.radius, n = p.n_radial, m = p.n_rings, f = p.rise, H = p.wall_h;
        const Rs = (R * R + f * f) / (2 * f), z0 = H - (Rs - f);      // sphere radius and centre height for the cap
        const pt = (r, j, z) => r < 1e-6 ? F.node(0, 0, z) : F.node(r * Math.cos(2 * Math.PI * j / n), r * Math.sin(2 * Math.PI * j / n), z);
        const ringR = k => R * (1 - k / m * 0.88), ringZ = k => { const r = ringR(k); return z0 + Math.sqrt(Math.max(Rs * Rs - r * r, 0)); };
        for (let j = 0; j < n; j++) {
          if (H > 0) { const b = pt(R, j, 0); F.mem(b, pt(R, j, H), mm2m(p.col), "column"); F.supports.push([b, "fixed"]); }
          else F.supports.push([pt(R, j, 0), "fixed"]);
          for (let k = 0; k < m; k++) F.mem(pt(ringR(k), j, ringZ(k)), pt(ringR(k + 1), j, ringZ(k + 1)), mm2m(p.arch), "beam");
          for (let k = 0; k <= m; k++) F.mem(pt(ringR(k), j, ringZ(k)), pt(ringR(k), (j + 1) % n, ringZ(k)), mm2m(p.beam_y), "beam");
          for (let k = 0; k < m; k++) F.panels.push({ nodes: [pt(ringR(k), j, ringZ(k)), pt(ringR(k), (j + 1) % n, ringZ(k)), pt(ringR(k + 1), (j + 1) % n, ringZ(k + 1)), pt(ringR(k + 1), j, ringZ(k + 1))], t: p.slab / 1000 });
        }
        // crown ring (compression ring) instead of an apex where all meridian bars would meet
        F.panels.push({ nodes: Array.from({ length: n }, (_, j) => pt(ringR(m), j, ringZ(m))), t: p.slab / 1000 });
        return F;
      },
      notes: { zh: ["壳体按经向肋 + 环梁框架近似，壳厚作为荷载；顶部为压环（不设顶点，避免钢筋汇交）；薄膜作用与预应力未建模", "核安全壳须按核电规范（RCC-CW / ASME III Div.2 / ACI 359）设计，此处仅作方案比选"], en: ["Shell approximated by meridian ribs and ring beams, shell thickness taken as load; a crown ring replaces the apex so bars never meet in one point; membrane action and prestress not modelled", "Containments must be designed to nuclear codes (RCC-CW / ASME III Div.2 / ACI 359); scheme comparison only"], fr: ["Coque approchée par nervures méridiennes et anneaux, épaisseur prise en charge ; un anneau de clé remplace le sommet pour que les barres ne convergent pas ; effet membranaire et précontrainte non modélisés", "Les enceintes relèvent des codes nucléaires (RCC-CW / ASME III Div.2 / ACI 359) ; comparaison de variantes uniquement"] } },
  };
  for (const [k, v] of Object.entries(FREE)) T[k] = Object.assign({ free: true }, v);

  const ORDER = [["energy", ["thermal_main", "nuclear_ci", "nuclear_aux", "hydro", "substation", "ribbed_dome"]], ["transport", ["bridge", "viaduct", "arch_bridge", "rigid_frame_bridge"]], ["bldg", ["building", "industrial", "radial_building"]], ["other", ["free3d", "custom"]]];
  const MAIN = ["thermal_main", "nuclear_ci", "hydro"];   // templates with a large main bay as the first y span

  // ---- parse / format helpers ("9*8" means eight 9 m spans)
  function parseList(s) {
    const out = [];
    for (const tok of String(s).split(/[,，;\s]+/)) { if (!tok) continue; const m = /^(\d+(?:\.\d+)?)\s*[*x×]\s*(\d+)$/.exec(tok); if (m) { for (let k = 0; k < Math.min(+m[2], 40); k++) out.push(+m[1]); } else if (isFinite(+tok) && +tok > 0) out.push(+tok); }
    return out;
  }
  function fmtList(a) {
    const out = []; let k = 0;
    while (k < a.length) { let j = k; while (j + 1 < a.length && a[j + 1] === a[k]) j++; out.push(j > k ? `${a[k]}*${j - k + 1}` : String(a[k])); k = j + 1; }
    return out.join(", ");
  }
  const BOUNDS = { span: [10, 300], rise: [2, 120], width: [3, 60], deck_h: [3, 150], n_div: [4, 40], side_span: [0, 120], leg_proj: [2, 80], radii: [2, 150, 8], n_radial: [6, 48], radius: [5, 150], wall_h: [0, 120], n_rings: [2, 12], arch: [200, 5000], leg: [200, 5000], spans_x: [1.5, 60, 30], spans_y: [1.5, 60, 12], heights: [2.4, 60, 20], span_main: [6, 60], floors_main: [1, 80, 4], slab: [100, 1200], live: [0, 50], facade: [0, 80], ag: [0, 0.6], col: [200, 4000], beam_x: [200, 4000], beam_y: [200, 4000], beam_main: [200, 5000] };
  // clamp one parameter to its schema (deterministic)
  function clampParam(key, v, def) {
    const B = BOUNDS[key]; if (!B) return def;
    if (Array.isArray(def) && def.length === 2 && ["col", "beam_x", "beam_y", "beam_main", "arch", "leg"].includes(key)) {
      const a = Array.isArray(v) ? v : String(v).match(/\d+(?:\.\d+)?/g) || []; if (a.length < 2) return def;
      return [Math.round(Math.min(Math.max(+a[0], B[0]), B[1]) / 50) * 50, Math.round(Math.min(Math.max(+a[1], B[0]), B[1]) / 50) * 50];
    }
    if (Array.isArray(def)) {
      const a = (Array.isArray(v) ? v.map(Number) : parseList(v)).filter(x => isFinite(x) && x > 0).map(x => Math.min(Math.max(+(+x).toFixed(2), B[0]), B[1])).slice(0, B[2] || 30);
      return a.length ? a : (key === "floors_main" && (v === "" || (Array.isArray(v) && !v.length)) ? [] : def);
    }
    if (!(isFinite(+v) && v !== "" && v !== null)) return def;
    const x = Math.min(Math.max(+v, B[0]), B[1]);
    return ["n_div", "n_radial", "n_rings"].includes(key) ? Math.round(x) : x;
  }
  function normalise(id, raw) {
    const def = T[id].params, out = {};
    for (const k of Object.keys(def)) out[k] = raw && raw[k] !== undefined ? clampParam(k, raw[k], def[k]) : def[k];
    return out;
  }

  // ---- deterministic generator: parameters -> base model
  function generate(id, raw, lang) {
    const t = T[id], p = normalise(id, raw), sec = a => ({ b: a[0] / 1000, h: a[1] / 1000 });
    if (t.free) {
      const F = t.build(p), bridge = ["arch_bridge", "rigid_frame_bridge"].includes(id);
      const summ = { zh: "模板参数", en: "Template parameters", fr: "Paramètres du modèle" }[lang];
      return {
        type: "free", template: id, tplParams: p, project: NAME[id][lang], code: null,
        model: { nodes: F.nodes, members: F.members, panels: F.panels, supports: F.supports },
        sections: { column: sec(p.col || p.leg || [600, 600]), beam_x: sec(p.beam_x || p.arch || [400, 800]), beam_y: sec(p.beam_y || [400, 800]) },
        slab: { thickness: p.slab / 1000 }, omit: [], omit_panels: [], member_overrides: {},
        loads: { finishes_kPa: bridge ? 2.4 : 1.5, roof_finishes_kPa: bridge ? 2.4 : 2.0, live_kPa: p.live, roof_live_kPa: bridge ? p.live : Math.min(p.live, 2.0), facade_line_kN_m: p.facade },
        lateral: { type: "seismic", ag_g: p.ag, q: bridge || id === "ribbed_dome" ? 1.5 : 3.0, S: 1.2, alpha_max: agToAlpha(p.ag), q_kPa: 0.8, Cf: 1.3 },
        assumptions: [`${NAME[id][lang]} · ${summ}: ${F.nodes.length} / ${F.members.length}`, ...t.notes[lang]]
      };
    }
    const ys = MAIN.includes(id) ? [p.span_main, ...p.spans_y] : p.spans_y.slice();
    const base = {
      template: id, tplParams: p, project: NAME[id][lang],
      code: null, spans: { x: p.spans_x.slice(), y: ys, h: p.heights.slice() },
      sections: { column: sec(p.col), beam_x: sec(p.beam_x), beam_y: sec(p.beam_y) },
      slab: { thickness: p.slab / 1000 }, omit: [], omit_panels: [], member_overrides: {},
      loads: { finishes_kPa: id === "bridge" || id === "viaduct" ? 2.4 : 1.5, roof_finishes_kPa: id === "bridge" || id === "viaduct" ? 2.4 : 2.0, live_kPa: p.live, roof_live_kPa: id === "bridge" || id === "viaduct" ? p.live : Math.min(p.live, 2.0), facade_line_kN_m: p.facade },
      lateral: { type: "seismic", ag_g: p.ag, q: ["bridge", "viaduct", "nuclear_aux", "nuclear_ci"].includes(id) ? 1.5 : 3.0, S: 1.2, alpha_max: agToAlpha(p.ag), q_kPa: 0.8, Cf: 1.3 },
      assumptions: []
    };
    // large main bay: floors only at the listed levels and the roof; big beams across it
    if (MAIN.includes(id)) {
      const lv = [0]; for (const h of p.heights) lv.push(+(lv[lv.length - 1] + h).toFixed(3));
      const keep = new Set([lv.length - 1, ...(p.floors_main || []).map(z => lv.reduce((bi, v, i) => Math.abs(v - z) < Math.abs(lv[bi] - z) ? i : bi, 1))]);
      for (let iz = 1; iz < lv.length; iz++) for (let ix = 0; ix <= p.spans_x.length; ix++) {
        if (!keep.has(iz)) { base.omit.push(`BY${ix}_0_${iz}`); if (ix < p.spans_x.length) base.omit_panels.push([ix, 0, iz]); }
        else base.member_overrides[`BY${ix}_0_${iz}`] = { b: p.beam_main[0] / 1000, h: p.beam_main[1] / 1000 };
      }
    }
    const summ = { zh: "模板参数", en: "Template parameters", fr: "Paramètres du modèle" }[lang];
    base.assumptions = [`${NAME[id][lang]} · ${summ}: x = ${fmtList(p.spans_x)} m; y = ${fmtList(ys)} m; h = ${fmtList(p.heights)} m`, ...t.notes[lang]];
    return base;
  }
  // catalogue text for the recognition prompts
  function catalogue() {
    return Object.entries(T).map(([id, t]) => `- ${id}${t.free ? " (free 3D)" : ""}: ${t.cues}. Parameters (default): ${JSON.stringify(t.params)}`).join("\n") + "\n- free3d: any other non-orthogonal structure (inclined, curved, towers, irregular plans): give nodes and members directly.\n- custom: furniture, objects or forms that fit an orthogonal grid; use the free-form grid schema.";
  }
  return { T, PL, NAME, GROUP, ORDER, MAIN, generate, normalise, parseList, fmtList, catalogue, clampParam };
})();
if (typeof module !== "undefined") module.exports = TPL;
