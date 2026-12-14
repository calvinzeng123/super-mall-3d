// 第一人称导航模型（v4 规格第 3 节）：由布局数据生成各楼面的可站立区、墙、传送边、坡道与互动点，
// 并解算每一步移动。纯函数，可在 Node 中测试；渲染侧 explore.js 只负责输入、相机与显示。
//
// 楼面：每个楼层一个（y = 标高）；ground（室外地面）；bridge（云环天桥桥面）。
// 可站立：楼板拼块减洞口；人的中心与 8 个方向半径 r 处都可站立才算站得住——走到楼板边、中庭边自然被挡住。
// 墙：线段（铺位与用房轮廓减门洞、电梯井、扶梯占地、地铁闸机等），按半径 r 做扫掠与滑动。
// 传送边：入口、三期街区边界——人的移动线段穿过时切换楼面；两侧各加 0.6m 的门口区计入可站立。
// 坡道：扶梯、地铁出入口楼梯、落地塔扶梯、车库坡道——带方向的矩形，高度沿长度线性变化。
// 互动点：楼梯、电梯在各停靠层的门口。
import {
  frame, toW, toL, rect, rectPoly, lrectPoly, pointInPoly, unionOutline, mergeSegments, subtractOpenings,
  polySamples, polyCentroid, polyArea, polyBounds, dist,
} from './geom.js';
import { storeStyle, doorGaps } from './frontage.js';
import { cinemaPlan } from './cinema.js';
import { ESC } from './constants.js';
import { gantryPosts } from './west-parking.js';
import { EXIT } from './metro.js';
import { GATE } from './access-records.js';
import { liftStops } from './elevator-shafts.js';

export { GATE };

export const NAV = { r: 0.3, eye: 1.62, reach: 1.6, cell: 8, zone: 0.6 };
const DEG = 180 / Math.PI;
/** 相机 yaw：朝向水平方向 (fx, fz)（three.js 相机默认看向 −z，绕 y 轴转 yaw） */
export const yawOf = (fx, fz) => Math.atan2(-fx, -fz);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, 0.7071], [-0.7071, -0.7071]];
const CAMPUS = rect(-298, -298, 298, 298);

// ---------------------------------------------------------------------------
// 构建

/** options.gates === 'open': every card gate stays open (pathfinding, AI walkers) — also the fire-alarm
 * model (gates release on alarm), so lifts link their fire-only landings (e.fireOnly) too.
 * options.unitSolids(u): extra unit-local obstacle rects of a residence (the community homes' tall furniture).
 * options.levelSolids(lv): extra world-space obstacle polygons ({ poly }) the renderer placed on a level (tour planters, sculptures).
 * options.share (default true): floors whose walls and obstacles are identical (typical storeys) share one
 * walls / obstacles / grid record; false builds every floor separately (the nav-share test compares both). */
export function buildNav(layout, options = {}) {
  const floors = new Map();
  const mk = (id, y, kind, extra = {}) => {
    const F = { id, y, kind, building: null, level: null, pieces: [], zones: [], walls: [], obstacles: [], grid: new Map(), portals: [], slopes: [], ...extra };
    floors.set(id, F);
    return F;
  };
  const piece = (outer, holes = []) => ({ outer, holes: holes.map((h) => ({ poly: h, bb: polyBounds(h) })), bb: polyBounds(outer) });

  // ---------- 楼面与可站立区 ----------
  for (const lv of layout.levels) {
    const F = mk(lv.id, lv.elev, 'level', { building: lv.building, level: lv });
    for (const p of lv.slab.pieces) F.pieces.push(piece(p.outer, [...p.holes, ...lv.voids.map((v) => v.poly)]));
    for (const p of lv.navSurfaces || []) F.pieces.push(piece(p.outer, p.holes || []));
    // 夹层属于原楼层的某一户，不新增建筑楼层或住户。独立导航面仅由套内楼梯进入；
    // 仍站在原楼面的人经过其下方时不会被自动投影到较高的支撑面。
    for (const u of lv.units) {
      const d = u.residence?.duplex;
      if (!d) continue;
      const M = mk(d.surface.id, lv.elev + d.height, 'mezzanine', { building: lv.building, level: lv, parentFloor: lv.id, unit: u });
      M.pieces.push(piece(lrectPoly(u.frame, d.surface.rect), (d.surface.holes || []).map(r => lrectPoly(u.frame, r))));
    }
  }
  // 街区外挂楼梯的半层平台是独立支撑面。它们复用下层显示组，
  // 不新增目录楼层；两个梯段必须经过实体平台，不能传送跳层。
  for (const b of layout.buildings) for (const surface of b.access?.surfaces || []) {
    const level = layout.levels.find(l => l.id === surface.parentFloor);
    const F = mk(surface.id, surface.elev, 'mezzanine', {
      building: b.id, level, parentFloor: surface.parentFloor, stairLanding: true,
    });
    F.pieces.push(piece(surface.poly));
  }
  // 新区地下联廊与空桥由独立结构板支撑，仍属于其起点楼面；
  // 到终点的门线后再切换到商场/另一栋楼，整条通道可实际步行。
  for (const path of layout.extensions?.paths || []) {
    const F = floors.get(path.level);
    if (!F) continue;
    for (const p of path.slab?.pieces || []) F.pieces.push(piece(p.outer, p.holes || []));
  }
  const S = layout.site;
  const p3 = layout.buildings.find((b) => b.kind === 'street');
  const district = p3 ? p3.outline : null;
  const ground = mk('ground', 0, 'ground');
  const groundHoles = [
    ...layout.buildings.filter((b) => ['mall', 'tower', 'annex'].includes(b.kind)).map((b) => b.outline),
    ...(layout.extensions?.gateways || []).filter(g => Math.abs(g.elev) < .01).map(g => g.poly),
    ...(district ? [district] : []),
    ...(S.park ? [S.park.lake] : []),
    ...S.trenches,
    ...(S.openings || []),
    ...(S.river?.navHoles || []),
  ];
  ground.pieces.push(piece(rectPoly(S.bounds || CAMPUS), groundHoles));
  const br = layout.bridges;
  const bridge = br ? mk('bridge', br.y, 'bridge') : null;
  if (bridge) for (const w of br.walk) bridge.pieces.push(piece(w.poly,w.holes||[]));
  // 三期街区内的地面就是三期 1F 街巷楼层
  const street = p3 ? p3.levels.find((id) => floors.get(id).level.ground) : null;
  const groundAt = (x, z) => (street && pointInPoly([x, z], district) ? street : 'ground');
  for(const surface of br?.access?.surfaces||[]) {
    const F=mk(surface.id,surface.elev,'bridge',{parentFloor:'bridge',stairLanding:true});
    F.pieces.push(piece(surface.poly));
  }
  for(const record of br?.access?.navigationCuts||[]) {
    const r=record.rect,poly=lrectPoly(record.frame,r);
    const floor=record.floor==='street'?groundAt(...toW(record.frame,(r.x0+r.x1)/2,(r.z0+r.z1)/2)):record.floor;
    for(const plate of floors.get(floor)?.pieces||[])plate.holes.push({poly,bb:polyBounds(poly)});
  }

  // ---------- 墙 ----------
  const wall = (F, x0, z0, x1, z1) => { if (F && Math.hypot(x1 - x0, z1 - z0) > 0.02) F.walls.push({ x0, z0, x1, z1 }); };
  const wallL = (F, Fr, s) => {
    const [ax, az] = toW(Fr, s.x0, s.z0), [bx, bz] = toW(Fr, s.x1, s.z1);
    wall(F, ax, az, bx, bz);
  };
  const box = (F, Fr, r) => {
    const P = lrectPoly(Fr, r);
    for (let i = 0; i < 4; i++) wall(F, ...P[i], ...P[(i + 1) % 4]);
  };
  const obstacle = (F, Fr, r) => {
    box(F, Fr, r);
    F.obstacles.push(piece(lrectPoly(Fr, r)));
  };
  const polygonObstacle = (F, Fr, o) => {
    const transform = P => P.map(p => toW(Fr, ...p));
    const outer = transform(o.poly), holes = (o.holes || []).map(transform);
    for (const P of [outer, ...holes]) for (let i = 0; i < P.length; i++) wall(F, ...P[i], ...P[(i + 1) % P.length]);
    F.obstacles.push(piece(outer, holes));
  };
  for(const record of br?.access?.navigationWalls||[]) {
    const first=record.segments[0];if(!first)continue;
    const floor=record.floor==='street'?groundAt(...toW(record.frame,first.x0,first.z0)):record.floor;
    for(const segment of record.segments)wallL(floors.get(floor),record.frame,segment);
  }
  for(const record of br?.access?.navigationObstacles||[]) {
    const r=record.rect;
    const floor=record.floor==='street'?groundAt(...toW(record.frame,(r.x0+r.x1)/2,(r.z0+r.z1)/2)):record.floor;
    obstacle(floors.get(floor),record.frame,r);
  }
  for (const o of S.urban?.buildings || []) polygonObstacle(ground, frame(0, 0, 0), o);
  for (const o of S.river?.obstacles || []) polygonObstacle(ground, frame(0, 0, 0), o);
  for (const o of S.forecourt?.obstacles || []) polygonObstacle(ground, frame(0, 0, 0), o);
  for (const stop of S.busStops || []) for (const o of stop.obstacles) polygonObstacle(ground, frame(0, 0, 0), o);
  for (const o of S.transitCenter?.obstacles || []) polygonObstacle(ground, frame(0, 0, 0), o);
  for (const o of S.westParking?.islands || []) polygonObstacle(ground, frame(0, 0, 0), o);
  // Gantry posts are solid; a post over a walk is dropped by the layout (cantilevered beam).
  for (const g of S.westParking?.gates || []) {
    const [fx, fz] = g.facing || [1, 0], Fr = frame(g.x, g.z, Math.atan2(fz, fx) * 180 / Math.PI);
    for (const dz of gantryPosts(g)) obstacle(ground, Fr, rect(-.18, dz - .18, .18, dz + .18));
  }
  for (const lot of layout.extensions?.surfaceParking || []) {
    for (const [i, s] of lot.stalls.entries()) {
      if (i % 4 === 0) continue;
      const sideways = s.face === 'E' || s.face === 'W';
      const hx = sideways ? 2.2 : .9, hz = sideways ? .9 : 2.2;
      obstacle(ground, frame(0, 0, 0), rect(s.x-hx,s.z-hz,s.x+hx,s.z+hz));
    }
  }
  // All 29 residential floors reuse the same three plans at identical world
  // X/Z frames. Collision vertices and wall records are immutable; share them
  // instead of allocating another complete model projection on every storey.
  const measuredUnitGeometry = new Map();
  // lv.navPlan (optional, the render module key of a typical storey): a repeat of an already built key
  // copies that level's own walls and obstacles instead of rebuilding them (levels with duplex
  // mezzanines always build, since their upper surfaces are separate floors).
  const navPlans = new Map();
  const cinemaAisles = []; // 影厅过道：坡道要等下面 slope() 定义好再登记
  const partition = (F, Fr, p) => {
    const [x0, z0] = p.a, [x1, z1] = p.b;
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.02) return;
    const seg = (a, b) => wallL(F, Fr, { x0: x0 + (x1 - x0) * a / len,
      z0: z0 + (z1 - z0) * a / len, x1: x0 + (x1 - x0) * b / len,
      z1: z0 + (z1 - z0) * b / len });
    if (p.door) {
      seg(0, Math.max(0, p.door.at - p.door.width / 2));
      seg(Math.min(len, p.door.at + p.door.width / 2), len);
    } else seg(0, len);
  };
  for (const lv of layout.levels) {
    const F = floors.get(lv.id);
    const planKey = lv.navPlan != null && !lv.units.some((u) => u.residence?.duplex) ? lv.navPlan : null;
    const repeat = planKey != null && navPlans.get(planKey);
    if (repeat) { F.walls.push(...repeat.walls); F.obstacles.push(...repeat.obstacles); continue; }
    const w0 = F.walls.length, o0 = F.obstacles.length;
    for (const u of lv.units) {
      // Detailed residential models already include measured external walls,
      // open door leaves, balcony glass, wetroom screens and furniture solids.
      // Rebuilding a generic rectangular shell would seal their real openings.
      if (u.residence?.collisionFromModel) {
        const key = `${u.residence.prototype}/${u.frame.ox}/${u.frame.oz}/${u.frame.a}`;
        if (!measuredUnitGeometry.has(key)) {
          const geometry = { walls: [], obstacles: [] };
          for (const o of u.residence.obstacles) polygonObstacle(geometry, u.frame, o);
          measuredUnitGeometry.set(key, geometry);
        }
        const geometry = measuredUnitGeometry.get(key);
        F.walls.push(...geometry.walls); F.obstacles.push(...geometry.obstacles);
        continue;
      }
      const style = storeStyle(lv, u);
      const openings = [];
      for (const f of u.fronts) {
        const len = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
        const entry = u.residence?.entryDoor;
        const gaps = entry ? [[entry.at - entry.width / 2, entry.at + entry.width / 2]] : doorGaps(style, len);
        for (const [a, b] of gaps) {
          const t0 = a / len, t1 = b / len;
          openings.push({ x0: f.x0 + (f.x1 - f.x0) * t0, z0: f.z0 + (f.z1 - f.z0) * t0, x1: f.x0 + (f.x1 - f.x0) * t1, z1: f.z0 + (f.z1 - f.z0) * t1, side: f.side });
        }
      }
      for (const s of subtractOpenings(mergeSegments(unionOutline(u.rects)), openings)) wallL(F, u.frame, s);
      // 影城（cinema.js，和 interiors.js 画的是同一份）：厅墙、隔墙、柱子是整面墙；柜台、长椅、栏杆、看台每一级、每排椅背是有顶高的实心东西
      // （走路照样挡，子弹只挡到顶高）；过道台阶底下从地面上进不去，过道本身是一段坡道（下面「坡道」那一节登记）
      if (u.brand?.cat === 'cinema' && !u.residence) {
        const C = cinemaPlan(u);
        for (const w of C.walls) wallL(F, u.frame, w);
        for (const w of C.low) { const n = F.walls.length; wallL(F, u.frame, w); for (let i = n; i < F.walls.length; i++) F.walls[i].top = w.top; }
        for (const o of C.solids) {
          const n = F.walls.length; obstacle(F, u.frame, o.rect);
          if (o.top != null) { for (let i = n; i < F.walls.length; i++) F.walls[i].top = o.top; F.obstacles.at(-1).top = o.top; }
        }
        for (const r of C.under) { const o = piece(lrectPoly(u.frame, r)); o.top = 0.02; F.obstacles.push(o); }
        C.aisles.forEach((a, i) => cinemaAisles.push({ id: `${u.id}-aisle-${i}`, floor: lv.id, y: lv.elev, F: u.frame, a }));
      }
      for (const p of u.residence?.partitions || []) partition(F, u.frame, p);
      for (const o of u.residence?.obstacles || []) obstacle(F, u.frame, o.rect);
      // Furniture placed by the renderer (options.unitSolids(u) → unit-local rects): tall cabinets are solid too.
      if (options.unitSolids && u.residence) for (const r of options.unitSolids(u) || []) obstacle(F, u.frame, r);
      const d = u.residence?.duplex;
      if (d) {
        const M = floors.get(d.surface.id);
        for (const p of d.surface.railings) partition(M, u.frame, p);
        for (const o of d.obstacles || []) obstacle(M, u.frame, o.rect);
        // 下层不能横穿阶梯实体；低端入口与高端落脚处保留净空。
        const s = d.stair, hw = s.width / 2;
        const dx = s.top[0] - s.bottom[0], dz = s.top[1] - s.bottom[1], len = Math.hypot(dx, dz);
        const nx = -dz / len * hw, nz = dx / len * hw;
        for (const sign of [-1, 1]) wallL(F, u.frame, { x0: s.bottom[0] + sign * nx, z0: s.bottom[1] + sign * nz, x1: s.top[0] + sign * nx, z1: s.top[1] + sign * nz });
        wallL(F, u.frame, { x0: s.top[0] + nx, z0: s.top[1] + nz, x1: s.top[0] - nx, z1: s.top[1] - nz });
        F.obstacles.push(piece([
          toW(u.frame, s.bottom[0] + nx, s.bottom[1] + nz), toW(u.frame, s.top[0] + nx, s.top[1] + nz),
          toW(u.frame, s.top[0] - nx, s.top[1] - nz), toW(u.frame, s.bottom[0] - nx, s.bottom[1] - nz),
        ]));
      }
    }
    for (const m of lv.rooms) {
      // 开放式钢梯的实体侧护栏由布局登记，入口和两跑之间不封墙。
      if (m.openStair) {
        for (const s of m.navigationWalls || []) wallL(F, m.frame, s);
        continue;
      }
      const outline = mergeSegments(unionOutline(m.rects));
      // Protected residential stair rooms have a real doorway and a solid
      // landing before the shaft. Their floor-change interaction is retained.
      const segments = m.shaftRect || m.publicAccess ? subtractOpenings(outline, m.doors || []) : outline;
      for (const s of segments) wallL(F, m.frame, s);
    }
    if (lv.lobbyPlan) {
      for (const p of lv.lobbyPlan.partitions || []) partition(F, lv.lobbyPlan.frame, p);
      for (const o of lv.lobbyPlan.obstacles || []) obstacle(F, lv.lobbyPlan.frame, o.rect);
    }
    for (const fixture of lv.expansion?.publicFixtures || [])
      polygonObstacle(F, frame(0, 0, 0), fixture);
    // Ramp slabs that drop into a deck storey: guard lines leave the low end open.
    for (const s of lv.navWalls || []) wall(F, s.x0, s.z0, s.x1, s.z1);
    for (const o of lv.navObstacles || []) polygonObstacle(F, frame(0, 0, 0), o);
    for (const o of options.levelSolids?.(lv) || []) polygonObstacle(F, frame(0, 0, 0), o);
    for (const f of lv.features) {
      if (f.type === 'gates' && f.axis === 'x') {
        // 沿 x 横排的闸机（地铁站厅长边栏杆上）：机柜是一道道沿 z 的短墙
        const n = Math.max(2, Math.round((f.x1 - f.x0) / (f.pitch || 0.95)));
        for (let i = 0; i <= n; i++) { const x = f.x0 + ((f.x1 - f.x0) * i) / n; wall(F, x, f.z - 0.85, x, f.z + 0.85); }
      } else if (f.type === 'gates') {
        const n = Math.max(2, Math.round((f.z1 - f.z0) / (f.pitch || 0.95)));
        for (let i = 0; i <= n; i++) { const z = f.z0 + ((f.z1 - f.z0) * i) / n; wall(F, f.x - 0.85, z, f.x + 0.85, z); }
      } else if (f.type === 'market-stall') {
        const before = F.walls.length;
        obstacle(F, frame(0, 0, 0), rect(f.x - f.w / 2, f.z - f.d / 2, f.x + f.w / 2, f.z + f.d / 2));
        // 矮掩体（零点突围的沙袋墙、隔离墩）：围它的四段墙记上顶高。走路照样挡；射线（子弹、视线）只挡到这个高度，
        // 站着能从上面打过去、蹲下就被挡住，也凭这个认出它是能翻越的矮东西
        if (f.tactical && f.height > 0 && f.height <= 1.3) for (let i = before; i < F.walls.length; i++) F.walls[i].top = f.height;
      } else if (f.type === 'fence') wall(F, f.x0, f.z, f.x1, f.z);
      else if (f.type === 'psd') wall(F, f.x0, f.z, f.x1, f.z);
      else if (f.type === 'tvm') {
        const hw = (f.n * 1.1) / 2;
        box(F, frame(0, 0, 0), rect(f.x - hw, f.z - 0.3, f.x + hw, f.z + 0.3));
      }
    }
    if (planKey != null) navPlans.set(planKey, { walls: F.walls.slice(w0), obstacles: F.obstacles.slice(o0) });
  }
  // 不在核心筒里的电梯井
  for (const e of layout.elevators) {
    if (!(e.type === 'glass' || e.exterior)) continue;
    for (const id of e.serves) box(floors.get(id), e.frame, rect(e.lu - e.w / 2, e.lv - e.d / 2, e.lu + e.w / 2, e.lv + e.d / 2));
  }
  // 地铁地面出入口：雨棚两侧玻璃与背板
  for (const e of layout.entrances.filter((x) => x.kiosk)) {
    const G = e.kiosk.frame;
    const [kx, kz] = toW(G, e.kiosk.run + 1.5, 0);
    const F = floors.get(groundAt(kx, kz));
    for (const v of [-3.45, 3.45]) wallL(F, G, { x0: -0.5, z0: v, x1: 12, z1: v });
    wallL(F, G, { x0: -0.5, z0: -3.45, x1: -0.5, z1: 3.45 });
    // M 标识柱（布局登记，渲染同一位置）
    const p = e.kiosk.pylon;
    if (p) obstacle(floors.get(groundAt(...toW(G, p.u, p.v))), G, rect(p.u - p.w / 2, p.v - p.w / 2, p.u + p.w / 2, p.v + p.w / 2));
    // 梯井在站厅层的外皮：A / C 梯井顶端伸进扩大后的站厅角部，侧墙与顶端墙都要挡人
    const sh = EXIT.shaft, M = floors.get(e.level);
    for (const v of [sh.z0, sh.z1]) wallL(M, G, { x0: 0, z0: v, x1: sh.x1, z1: v });
    wallL(M, G, { x0: sh.x1, z0: sh.z0, x1: sh.x1, z1: sh.z1 });
  }

  // ---------- 坡道 ----------
  const slopes = [];
  const slope = (o) => {
    const sl = { belt: 0, ...o };
    slopes.push(sl);
    for (const id of [sl.low, sl.high]) { const F = floors.get(id); if (F && !F.slopes.includes(sl)) F.slopes.push(sl); }
    return sl;
  };
  const lane = (id, kind, bx, bz, by, tx, tz, ty, hw, low, high, belt) => {
    const len = Math.hypot(tx - bx, tz - bz);
    return slope({ id, kind, F: frame(bx, bz, Math.atan2(tz - bz, tx - bx) * DEG), len, hw, y0: by, y1: ty, low, high, belt });
  };
  // 影厅过道：两头都在这一层（kind 'aisle'），底端在银幕前的平地上，顶端顶着后墙——走到头是死胡同，原路下来
  for (const c of cinemaAisles) {
    const [bx, bz] = toW(c.F, ...c.a.bottom), [tx, tz] = toW(c.F, ...c.a.top);
    lane(c.id, 'aisle', bx, bz, c.y + c.a.y0, tx, tz, c.y + c.a.y1, c.a.hw, c.floor, c.floor, 0);
  }
  // 扶梯：每条梯道一段；下层占地封闭，只留梯道下端入口
  const escalators = [...layout.escalators];
  if (br) {
    for (const v of br.verticals.filter((x) => x.type === 'escalator')) {
      const [bx, bz] = toW(v.frame, v.bottom.lu, v.bottom.lv), [tx, tz] = toW(v.frame, v.top.lu, v.top.lv);
      escalators.push({ id: v.id, pair: v.tower, dir: v.dir, from: groundAt(bx, bz), to: 'bridge', bottom: { x: bx, y: 0, z: bz }, top: { x: tx, y: br.y, z: tz }, width: v.width });
    }
  }
  const pairs = new Map();
  for (const e of escalators) {
    lane(e.id, 'escalator', e.bottom.x, e.bottom.z, e.bottom.y, e.top.x, e.top.z, e.top.y, (e.width || ESC.width) / 2, e.from, e.to, e.dir === 'up' ? 1 : -1);
    if (!pairs.has(e.pair)) pairs.set(e.pair, []);
    pairs.get(e.pair).push(e);
  }
  for (const list of pairs.values()) {
    const e = list[0];
    const run = Math.hypot(e.top.x - e.bottom.x, e.top.z - e.bottom.z);
    const ux = (e.top.x - e.bottom.x) / run, uz = (e.top.z - e.bottom.z) / run;
    const cx = list.reduce((a, q) => a + q.bottom.x, 0) / list.length, cz = list.reduce((a, q) => a + q.bottom.z, 0) / list.length;
    const Fr = frame(cx, cz, Math.atan2(uz, ux) * DEG);
    const offs = list.map((q) => toL(Fr, q.bottom.x, q.bottom.z)[1]);
    const half = Math.max(...offs.map((o) => Math.abs(o))) + (e.width || ESC.width) / 2 + 0.05;
    const F = floors.get(e.from);
    wallL(F, Fr, { x0: 0, z0: -half, x1: run, z1: -half });
    wallL(F, Fr, { x0: 0, z0: half, x1: run, z1: half });
    wallL(F, Fr, { x0: run, z0: -half, x1: run, z1: half });
    // 下端：扣掉每条梯道的入口
    const ent = offs.map((o) => [o - ((e.width || ESC.width) / 2 - NAV.r), o + ((e.width || ESC.width) / 2 - NAV.r)]).sort((a, b) => a[0] - b[0]);
    let v = -half;
    for (const [a, b] of ent) { if (a > v) wallL(F, Fr, { x0: 0, z0: v, x1: 0, z1: a }); v = Math.max(v, b); }
    if (v < half) wallL(F, Fr, { x0: 0, z0: v, x1: 0, z1: half });
  }
  // 地铁地面出入口：楼梯踏步带一段（扶手之间）+ 上行扶梯一段（30°，与 exitKiosk 同一几何）
  for (const e of layout.entrances.filter((x) => x.kiosk)) {
    const G = e.kiosk.frame, St = EXIT.stair, X = EXIT.escalator;
    const [kx, kz] = toW(G, e.kiosk.run + 1.5, 0);
    const high = groundAt(kx, kz), y0 = floors.get(e.level).y;
    slope({ id: `exit-${e.exit}`, kind: 'exit', F: frame(...toW(G, 0, (St.v0 + St.v1) / 2), G.deg), len: e.kiosk.run,
      hw: (St.v1 - St.v0) / 2 - 0.05, y0, y1: 0, low: e.level, high });
    const run = -y0 * Math.sqrt(3), half = X.width / 2, top = X.u + run;
    lane(`exit-${e.exit}-escalator`, 'escalator', ...toW(G, X.u, X.v), y0, ...toW(G, top, X.v), 0, half, e.level, high, 1);
    // 梳齿板：站厅侧（梯井内 u<X.u）与地面侧（地面开洞内 u>top）各补一块落脚面
    const lo = X.v - half - 0.02, hi = X.v + half + 0.02;
    floors.get(e.level).pieces.push(piece(lrectPoly(G, rect(-0.1, lo, X.u + 0.05, hi))));
    floors.get(high).pieces.push(piece(lrectPoly(G, rect(top - 0.05, lo, e.kiosk.run + 0.1, hi))));
    // 两端栏板、扶手回转：沿梯道两侧各 1.8m 护墙，梯道口敞开
    for (const v of [lo, hi]) {
      wallL(floors.get(e.level), G, { x0: X.u - 1.8, z0: v, x1: X.u, z1: v });
      wallL(floors.get(high), G, { x0: top, z0: v, x1: top + 1.8, z1: v });
    }
  }
  // 与站厅不同标高的地铁连接口（二期 B1 −4.2）：站厅侧 3m 缓坡板（metro.js portals() 所画）。
  // 坡道越过门线 0.5m 落到对方楼面，两个方向都先进坡道、不在门线上跳 0.3m。
  const metroB1 = floors.get('M-B1');
  for (const e of layout.entrances.filter((x) => x.to === 'M-B1' && metroB1)) {
    const hi = floors.get(e.level);
    if (!hi || Math.abs(hi.y - metroB1.y) < 0.05) continue;
    const mx = (e.seg.x0 + e.seg.x1) / 2, mz = (e.seg.z0 + e.seg.z1) / 2;
    lane(`${e.id}-ramp`, 'ramp', mx + e.nx * 3, mz + e.nz * 3, metroB1.y, mx - e.nx * 0.5, mz - e.nz * 0.5, hi.y, e.width / 2 - 0.1, metroB1.id, hi.id, 0);
  }
  // 车库坡道、一期 B1↔B2 坡道
  for (const r of layout.ramps) {
    const [lo, hi] = r.from.y <= r.to.y ? [r.from, r.to] : [r.to, r.from];
    const fl = (p) => (p.level === 'street' ? groundAt(p.x, p.z) : p.level);
    lane(r.id, 'ramp', lo.x, lo.z, lo.y, hi.x, hi.z, hi.y, r.width / 2, fl(lo), fl(hi), 0);
  }
  for (const lv of layout.levels) for (const u of lv.units) {
    const d = u.residence?.duplex;
    if (!d) continue;
    const s = d.stair, [bx, bz] = toW(u.frame, ...s.bottom), [tx, tz] = toW(u.frame, ...s.top);
    lane(s.id, 'interior-stair', bx, bz, lv.elev, tx, tz, lv.elev + d.height, s.width / 2, lv.id, d.surface.id, 0);
  }

  for (const b of layout.buildings) for (const f of b.access?.flights || []) {
    lane(f.id, f.kind || (b.access.protected || f.protected ? 'protected-stair' : 'exterior-stair'), f.bottom.x, f.bottom.z, f.bottom.y,
      f.top.x, f.top.z, f.top.y, f.width / 2, f.from, f.to, 0);
  }
  for(const f of br?.access?.flights||[]) {
    const from=f.from==='street'?groundAt(f.bottom.x,f.bottom.z):f.from;
    const to=f.to==='street'?groundAt(f.top.x,f.top.z):f.to;
    lane(f.id,'protected-stair',f.bottom.x,f.bottom.z,f.bottom.y,f.top.x,f.top.z,f.top.y,f.width/2,from,to,0);
  }

  // ---------- 传送边与门口区 ----------
  const portals = [];
  const portal = (a, b, seg, kind) => {
    const p = { a, b, seg, kind };
    portals.push(p);
    const len = Math.hypot(seg.x1 - seg.x0, seg.z1 - seg.z0) || 1;
    const nx = -(seg.z1 - seg.z0) / len, nz = (seg.x1 - seg.x0) / len;
    const k = NAV.zone;
    const zone = [[seg.x0 - nx * k, seg.z0 - nz * k], [seg.x1 - nx * k, seg.z1 - nz * k], [seg.x1 + nx * k, seg.z1 + nz * k], [seg.x0 + nx * k, seg.z0 + nz * k]];
    for (const id of [a, b]) { const F = floors.get(id); if (F) { F.portals.push(p); F.zones.push(zone); } }
  };
  for (const e of layout.entrances) {
    if (e.kiosk || e.architecturalOpening) continue;
    const mx = (e.seg.x0 + e.seg.x1) / 2, mz = (e.seg.z0 + e.seg.z1) / 2;
    const to = e.to === 'bridge' ? 'bridge' : e.to === 'site' ? groundAt(mx + e.nx, mz + e.nz) : e.to;
    if (floors.has(e.level) && floors.has(to)) portal(e.level, to, e.seg, 'entrance');
  }
  if (district) {
    const gid = groundAt(...polyCentroid(district));
    for (let i = 0; i < district.length; i++) {
      const [x0, z0] = district[i], [x1, z1] = district[(i + 1) % district.length];
      portal('ground', gid, { x0, z0, x1, z1 }, 'district');
    }
  }

  // ---------- 门禁：读卡闸机 / 玻璃门。机柜与侧挡常设；通道门扇是可开关的墙 ----------
  const gates = new Map(), fixedOpen = options.gates === 'open';
  for (const g of layout.accessControl?.gates || []) {
    const state = { id: g.id, record: g, open: fixedOpen, fixed: fixedOpen, until: 0, frame: g.frame, floors: g.floors };
    gates.set(g.id, state);
    const cuts = [...g.lanes, ...(g.cabinets || [])].map((q) => [q.u0, q.u1]).sort((a, b) => a[0] - b[0]);
    for (const id of g.floors) {
      const F = floors.get(id);
      if (!F) continue;
      let u = g.line.u0;
      for (const [a, b] of cuts) { if (a > u + 1e-6) wallL(F, g.frame, { x0: u, z0: 0, x1: a, z1: 0 }); u = Math.max(u, b); }
      if (u < g.line.u1 - 1e-6) wallL(F, g.frame, { x0: u, z0: 0, x1: g.line.u1, z1: 0 });
      for (const c of g.cabinets || []) box(F, g.frame, rect(c.u0, c.v0, c.u1, c.v1));
      for (const l of g.lanes) {
        const [ax, az] = toW(g.frame, l.u0, 0), [bx, bz] = toW(g.frame, l.u1, 0);
        F.walls.push({ x0: ax, z0: az, x1: bx, z1: bz, gate: state }); F.gated = true;
      }
    }
  }

  // ---------- 空间索引 ----------
  // Typical storeys repeat their plan in X/Z: share walls, obstacles and the wall grid between floors
  // whose records are identical (numeric hash at 1 mm, gate leaves included, then an element-wise check).
  // Pieces, portals, zones, slopes and y stay per floor. step / clearAt / wallsNear read by reference.
  if (options.share !== false) {
    const plans = new Map();
    for (const F of floors.values()) {
      const h = planHash(F), list = plans.get(h) || plans.set(h, []).get(h), T = list.find((P) => samePlan(P, F));
      if (T) { F.walls = T.walls; F.obstacles = T.obstacles; F.grid = T.grid; F.sharedPlan = T.id; }
      else { indexWalls(F); list.push(F); }
    }
  } else for (const F of floors.values()) indexWalls(F);

  const nav = { floors, portals, slopes, slopeById: new Map(slopes.map((s) => [s.id, s])), links: [], groundAt, gates,
    zones: layout.accessControl?.zones || [] };

  // ---------- 互动点（楼梯、电梯、落地塔）：门外找一个站得住的点 ----------
  const stopAt = (floor, x, z, nx, nz) => {
    const F = floors.get(floor);
    for (const d of [1.0, 0.8, 1.3, 0.6, 1.6, 2.0]) {
      const px = x + nx * d, pz = z + nz * d;
      if (F && clearAt(nav, F, px, pz)) return { floor, x: px, z: pz, face: [nx, nz] };
    }
    return { floor, x: x + nx, z: z + nz, face: [nx, nz] };
  };
  for (const s of layout.stairs) {
    const stops = s.serves.filter((id) => floors.has(id) && !(s.passLevels || []).includes(id)).map((id) => {
      const d = (s.wdoorByLevel && s.wdoorByLevel[id]) || s.wdoor;
      return stopAt(id, (d.x0 + d.x1) / 2, (d.z0 + d.z1) / 2, d.nx, d.nz);
    });
    nav.links.push({ id: s.id, kind: 'stair', name: s.kind === 'kiosk' ? '地库楼梯' : '楼梯', stops: sortStops(stops, floors) });
  }
  for (const e of layout.elevators) {
    // Normal mode links e.serves; fire mode (gates 'open') adds the 消防专用 landings in e.fireOnly.
    const stops = liftStops(e, { fire: fixedOpen }).filter((id) => floors.has(id)).map((id) => stopAt(id, e.x + e.nx * e.reach, e.z + e.nz * e.reach, e.nx, e.nz));
    nav.links.push({ id: e.id, kind: 'lift', elevator: e, name: e.label || (e.type === 'glass' || e.tower ? '观光电梯' : e.type === 'freight' ? '货梯' : '电梯'), stops: sortStops(stops, floors) });
  }
  if (br) {
    for (const v of br.verticals.filter((x) => x.type !== 'escalator')) {
      const t = br.towers.find((q) => q.id === v.tower);
      const [cx, cz] = t.center;
      const d = Math.hypot(v.ground[0] - cx, v.ground[1] - cz) || 1;
      const face = [(v.ground[0] - cx) / d, (v.ground[1] - cz) / d];
      nav.links.push({
        id: v.id, kind: v.type === 'lift' ? 'lift' : 'stair', name: `${t.name}${v.type === 'lift' ? '电梯' : '楼梯'}`,
        stops: [{ floor: groundAt(...v.ground), x: v.ground[0], z: v.ground[1], face }, { floor: 'bridge', x: v.deck[0], z: v.deck[1], face }],
      });
    }
  }
  // 读卡器：站在公共一侧（v < 0）面向门线
  for (const g of gates.values()) {
    const r = g.record.reader, [x, z] = toW(g.frame, r.u, r.v), [fx, fz] = toW(g.frame, r.u, 1);
    const d = Math.hypot(fx - x, fz - z) || 1;
    nav.links.push({ id: g.id, kind: 'gate', gate: g, name: g.record.name, stops: [{ floor: r.floor || g.floors[0], x, z, face: [(fx - x) / d, (fz - z) / d] }] });
  }
  // 楼面的支承面（pieces、zones）到这里不再变了：supported() 可以按格子缓存结果
  for (const F of floors.values()) sealed.add(F);
  return nav;
}

function sortStops(stops, floors) {
  return stops.sort((a, b) => floors.get(a.floor).y - floors.get(b.floor).y);
}

const mm = (v) => Math.round(v * 1000);
/** Numeric hash of a floor's walls and obstacles at 1 mm (gate leaves flagged). */
function planHash(F) {
  let h = (F.walls.length * 7919 + F.obstacles.length) | 0;
  for (const w of F.walls) h = (Math.imul(h, 31) + mm(w.x0) * 3 + mm(w.z0) * 5 + mm(w.x1) * 7 + mm(w.z1) * 11 + (w.gate ? 13 : 0)) | 0;
  for (const o of F.obstacles) for (const p of o.outer) h = (Math.imul(h, 17) + mm(p[0]) * 3 + mm(p[1]) * 5) | 0;
  return h;
}
const samePoly = (P, Q) => P.length === Q.length && P.every((p, i) => mm(p[0]) === mm(Q[i][0]) && mm(p[1]) === mm(Q[i][1]));
/** Element-wise equality of two floors' walls (same gate state object) and obstacles (outer and holes) at 1 mm. */
function samePlan(A, B) {
  if (A.walls.length !== B.walls.length || A.obstacles.length !== B.obstacles.length) return false;
  for (let i = 0; i < A.walls.length; i++) {
    const w = A.walls[i], o = B.walls[i];
    if (mm(w.x0) !== mm(o.x0) || mm(w.z0) !== mm(o.z0) || mm(w.x1) !== mm(o.x1) || mm(w.z1) !== mm(o.z1) || w.gate !== o.gate) return false;
  }
  for (let i = 0; i < A.obstacles.length; i++) {
    const a = A.obstacles[i], b = B.obstacles[i];
    if (!samePoly(a.outer, b.outer) || a.holes.length !== b.holes.length || !a.holes.every((h, j) => samePoly(h.poly, b.holes[j].poly))) return false;
  }
  return true;
}

function indexWalls(F) {
  const c = NAV.cell, pad = NAV.r + 0.05;
  F.walls.forEach((w, i) => {
    const x0 = Math.floor((Math.min(w.x0, w.x1) - pad) / c), x1 = Math.floor((Math.max(w.x0, w.x1) + pad) / c);
    const z0 = Math.floor((Math.min(w.z0, w.z1) - pad) / c), z1 = Math.floor((Math.max(w.z0, w.z1) + pad) / c);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const k = `${gx},${gz}`;
        if (!F.grid.has(k)) F.grid.set(k, []);
        F.grid.get(k).push(i);
      }
    }
  });
}

// An open gate leaf is not a wall. Only gated floors pay for the filter.
const live = (w) => !w.gate || !w.gate.open;
/** 原来的查法：8 米一格，返回这一格（或几格）登记过的所有墙。跨格的查询、和测试对照时还用它 */
function wallsNearCoarse(F, x0, z0, x1, z1) {
  const c = NAV.cell, pad = NAV.r + 0.05;
  const gx0 = Math.floor((Math.min(x0, x1) - pad) / c), gx1 = Math.floor((Math.max(x0, x1) + pad) / c);
  const gz0 = Math.floor((Math.min(z0, z1) - pad) / c), gz1 = Math.floor((Math.max(z0, z1) + pad) / c);
  if (gx0 === gx1 && gz0 === gz1) {
    const out = (F.grid.get(`${gx0},${gz0}`) || []).map((i) => F.walls[i]);
    return F.gated ? out.filter(live) : out;
  }
  const set = new Set();
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) for (const i of F.grid.get(`${gx},${gz}`) || []) set.add(i);
  const out = [...set].map((i) => F.walls[i]);
  return F.gated ? out.filter(live) : out;
}

// 细格索引（2 米一格）：8 米的格子里常有二三十段墙，人每走一步要查四五次、每次都把它们全过一遍。
// 细格只返回查询范围附近的墙——真正会碰到的墙（离点不到半径、或和这一步的线段相交）一定在里面，
// 而且按墙的编号从小到大排（和粗格单格查询的顺序一样），所以扫掠、滑动、站不站得住的结果和原来完全相同。
// 只有查询范围落在同一个粗格里时才用细格；跨粗格的（很少）照旧走原来的查法，顺序也照旧。
const FINE = 2, FINE_OFF = 32768, FINE_SPAN = 65536, fineIndex = new WeakMap(), EMPTY = Object.freeze([]);
function buildFineIndex(F) {
  const cells = new Map(), pad = NAV.r + 0.05;
  F.walls.forEach((w, i) => {
    const x0 = Math.floor((Math.min(w.x0, w.x1) - pad) / FINE), x1 = Math.floor((Math.max(w.x0, w.x1) + pad) / FINE);
    const z0 = Math.floor((Math.min(w.z0, w.z1) - pad) / FINE), z1 = Math.floor((Math.max(w.z0, w.z1) + pad) / FINE);
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const k = (gx + FINE_OFF) * FINE_SPAN + (gz + FINE_OFF);
      let c = cells.get(k); if (!c) cells.set(k, c = { idx: [], walls: [] });
      c.idx.push(i); c.walls.push(w);
    }
  });
  return { cells, count: F.walls.length };
}
function wallsNear(F, x0, z0, x1, z1) {
  const c = NAV.cell, pad = NAV.r + 0.05;
  const ax = Math.min(x0, x1) - pad, bx = Math.max(x0, x1) + pad, az = Math.min(z0, z1) - pad, bz = Math.max(z0, z1) + pad;
  if (!sealed.has(F) || Math.floor(ax / c) !== Math.floor(bx / c) || Math.floor(az / c) !== Math.floor(bz / c)) return wallsNearCoarse(F, x0, z0, x1, z1);
  let fine = fineIndex.get(F);
  if (!fine || fine.count !== F.walls.length) {
    if (!hot(F, 0)) return wallsNearCoarse(F, x0, z0, x1, z1);
    fineIndex.set(F, fine = buildFineIndex(F));
  }
  const fx0 = Math.floor(ax / FINE), fx1 = Math.floor(bx / FINE), fz0 = Math.floor(az / FINE), fz1 = Math.floor(bz / FINE);
  let out;
  if (fx0 === fx1 && fz0 === fz1) out = fine.cells.get((fx0 + FINE_OFF) * FINE_SPAN + (fz0 + FINE_OFF))?.walls || EMPTY;
  else {
    let idx = null, many = false;
    for (let gx = fx0; gx <= fx1; gx++) for (let gz = fz0; gz <= fz1; gz++) {
      const cell = fine.cells.get((gx + FINE_OFF) * FINE_SPAN + (gz + FINE_OFF));
      if (!cell) continue;
      if (!idx) idx = cell.idx; else { if (!many) { idx = idx.slice(); many = true; } for (const i of cell.idx) idx.push(i); }
    }
    if (!idx) out = EMPTY;
    else {
      if (many) { idx.sort((p, q) => p - q); let n = 0; for (let i = 0; i < idx.length; i++) if (i === 0 || idx[i] !== idx[i - 1]) idx[n++] = idx[i]; idx.length = n; }
      out = new Array(idx.length); for (let i = 0; i < idx.length; i++) out[i] = F.walls[idx[i]];
    }
  }
  return F.gated ? out.filter(live) : out;
}
/** 测试用：粗格、细格两种查法 */
export const __wallQueries = { fine: wallsNear, coarse: wallsNearCoarse };

// ---------------------------------------------------------------------------
// 判定

// 细格（wallsNear）、楼板格子（supported）两份索引是给人、敌人在同一层上每帧反复问准备的。以前一层被问一次就建，
// 开局对整图扫一遍的那些（跨层连接表：全园区一千三百多层，每个楼梯口、扶梯口、门洞都试站一遍；楼梯、出生点……每层只问几十下）
// 就给一千多层全建上了，加起来一百多兆，大多数楼层一局里根本没人去。现在一层被问够 INDEX_HOT 次才建（有人在上面走的楼层一两秒就到了），
// withoutIndexes(fn) 里的查询干脆不建也不计数。没建索引时走粗格（wallsNearCoarse）和精确判断（supportedExact）：结果完全一样，只是单次慢一点
export const INDEX_HOT = 256;
let bare = 0;
const asked = [new WeakMap(), new WeakMap()];
function hot(F, kind) {
  if (bare) return false;
  const m = asked[kind], n = (m.get(F) || 0) + 1;
  m.set(F, n);
  return n >= INDEX_HOT;
}
/** 在 fn 里的墙、楼板查询都不建索引（见上） */
export function withoutIndexes(fn) { bare++; try { return fn(); } finally { bare--; } }
/** 测试用：这一层的两份索引建了没有 */
export function __indexed(F) { return { walls: fineIndex.has(F), support: supportIndex.has(F) }; }

// supported() 的格子缓存：人、敌人每走一步都要问九次「这个点下面有没有楼板」，每次都是对整层的楼板多边形做点在多边形内的判断
// （一期 1F 一次约 5 微秒 × 9）。把楼面按 0.5 米分格：没有任何多边形边经过的格子，整格的答案一样，算一次记下来；
// 有边经过的格子（连同周围一圈）照旧逐点精确算。结果和不缓存完全一样。
const sealed = new WeakSet(), supportIndex = new WeakMap();
const SUP = 0.5, SUP_OFF = 32768, SUP_SPAN = 65536;
function buildSupportIndex(F) {
  const mixed = new Set();
  const mark = (poly) => {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (SUP / 2)));
      for (let k = 0; k <= n; k++) {
        const ci = Math.floor((a[0] + (b[0] - a[0]) * k / n) / SUP), cj = Math.floor((a[1] + (b[1] - a[1]) * k / n) / SUP);
        for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) mixed.add((ci + di + SUP_OFF) * SUP_SPAN + (cj + dj + SUP_OFF));
      }
    }
  };
  for (const zp of F.zones) mark(zp);
  for (const p of F.pieces) { mark(p.outer); for (const h of p.holes) mark(h.poly); }
  return { mixed, flat: new Map() };
}

export function supported(F, x, z) {
  if (!sealed.has(F)) return supportedExact(F, x, z);
  let idx = supportIndex.get(F);
  if (!idx) {
    if (!hot(F, 1)) return supportedExact(F, x, z);
    supportIndex.set(F, idx = buildSupportIndex(F));
  }
  const k = (Math.floor(x / SUP) + SUP_OFF) * SUP_SPAN + (Math.floor(z / SUP) + SUP_OFF);
  if (idx.mixed.has(k)) return supportedBinned(F, x, z);
  let v = idx.flat.get(k);
  if (v === undefined) { v = supportedBinned(F, x, z); idx.flat.set(k, v); }
  return v;
}

// 楼板边上的格子还得逐点算。楼板轮廓、中庭洞口常有上百个顶点，射线法每次要过一遍所有的边；
// 这里按 z 把每个多边形的边分到 1 米一档的桶里，只看和这个点同一档的边——判断式和 geom.js 的 pointInPoly 一字不差，
// 没被看的边本来就不会让结果翻转（它们不跨过这个 z），所以结果相同。
const polyBins = new WeakMap(), BIN = 1;
function inPoly(poly, x, z) {
  let ix = polyBins.get(poly);
  if (!ix || ix.n !== poly.length) {
    let z0 = Infinity, z1 = -Infinity, x0 = Infinity, x1 = -Infinity;
    for (const q of poly) { if (q[1] < z0) z0 = q[1]; if (q[1] > z1) z1 = q[1]; if (q[0] > x1) x1 = q[0]; if (q[0] < x0) x0 = q[0]; }
    const count = Math.max(1, Math.ceil((z1 - z0) / BIN) + 1), bins = Array.from({ length: count }, () => []);
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = Math.min(poly[i][1], poly[j][1]), b = Math.max(poly[i][1], poly[j][1]);
      for (let q = Math.max(0, Math.floor((a - z0) / BIN)), e = Math.min(count - 1, Math.floor((b - z0) / BIN)); q <= e; q++) bins[q].push(i, j);
    }
    polyBins.set(poly, ix = { n: poly.length, z0, z1, x0, x1, bins });
  }
  if (z < ix.z0 || z > ix.z1 || x >= ix.x1 || x < ix.x0) return false; // 包围盒外一定在外面（左边：跨过这个 z 的边成对出现；右边：一条都不算）
  const list = ix.bins[Math.min(ix.bins.length - 1, Math.floor((z - ix.z0) / BIN))];
  let inside = false;
  for (let q = 0; q < list.length; q += 2) {
    const pi = poly[list[q]], pj = poly[list[q + 1]], xi = pi[0], zi = pi[1], xj = pj[0], zj = pj[1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function supportedBinned(F, x, z) {
  for (const zp of F.zones) if (inPoly(zp, x, z)) return true;
  for (const p of F.pieces) {
    const b = p.bb;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    if (!inPoly(p.outer, x, z)) continue;
    let hole = false;
    for (const h of p.holes) {
      const hb = h.bb;
      if (x < hb.x0 || x > hb.x1 || z < hb.z0 || z > hb.z1) continue;
      if (inPoly(h.poly, x, z)) { hole = true; break; }
    }
    if (!hole) return true;
  }
  return false;
}

/** 不走缓存的精确判断（测试拿它和 supported 对照） */
export function supportedExact(F, x, z) {
  for (const zp of F.zones) if (pointInPoly([x, z], zp)) return true;
  for (const p of F.pieces) {
    const b = p.bb;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    if (!pointInPoly([x, z], p.outer)) continue;
    let hole = false;
    for (const h of p.holes) {
      const hb = h.bb;
      if (x < hb.x0 || x > hb.x1 || z < hb.z0 || z > hb.z1) continue;
      if (pointInPoly([x, z], h.poly)) { hole = true; break; }
    }
    if (!hole) return true;
  }
  return false;
}

/** 点是否落在与本楼面相连的某段坡道的梯道矩形里（人的边缘可以探到坡道上方） */
function overSlope(F, x, z) {
  for (const sl of F.slopes) {
    const [u, v] = toL(sl.F, x, z);
    if (u >= -0.05 && u <= sl.len + 0.05 && Math.abs(v) <= sl.hw) return true;
  }
  return false;
}

function segDist(px, pz, w) {
  const dx = w.x1 - w.x0, dz = w.z1 - w.z0;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - w.x0) * dx + (pz - w.z0) * dz) / l2));
  const qx = w.x0 + dx * t, qz = w.z0 + dz * t;
  return [Math.hypot(px - qx, pz - qz), qx, qz];
}

function clearAt(nav, F, x, z) {
  if (!supported(F, x, z)) return false;
  for (const o of F.obstacles) if (x >= o.bb.x0 && x <= o.bb.x1 && z >= o.bb.z0 && z <= o.bb.z1
    && pointInPoly([x, z], o.outer) && !o.holes.some(h => pointInPoly([x, z], h.poly))) return false;
  const r = NAV.r;
  for (const [ox, oz] of DIRS) {
    const sx = x + ox * r, sz = z + oz * r;
    if (!supported(F, sx, sz) && !overSlope(F, sx, sz)) return false;
  }
  for (const w of wallsNear(F, x, z, x, z)) if (segDist(x, z, w)[0] < r - 0.01) return false;
  return true;
}

/** 状态 s 是否站得住（坡道状态只检查横向位置） */
export function clear(nav, s) {
  if (s.slope) {
    const sl = nav.slopeById.get(s.slope.id);
    return !!sl && Math.abs(s.slope.v) <= sl.hw - NAV.r + 1e-6 && s.slope.u >= 0 && s.slope.u <= sl.len;
  }
  const F = nav.floors.get(s.floor);
  return !!F && clearAt(nav, F, s.x, s.z);
}

/** 两线段是否相交（含端点） */
function segCross(ax, az, bx, bz, s) {
  const d = (x0, z0, x1, z1, x2, z2) => (x1 - x0) * (z2 - z0) - (z1 - z0) * (x2 - x0);
  const d1 = d(s.x0, s.z0, s.x1, s.z1, ax, az), d2 = d(s.x0, s.z0, s.x1, s.z1, bx, bz);
  const d3 = d(ax, az, bx, bz, s.x0, s.z0), d4 = d(ax, az, bx, bz, s.x1, s.z1);
  // Half-open sides: a point exactly on the portal line counts as the d >= 0
  // side, so a step that ends on the line and the next one that starts there
  // cross once, instead of switching floors and straight back again.
  return (d1 >= 0) !== (d2 >= 0) && d3 * d4 <= 0;
}

/** 扫掠：从 (x0,z0) 走到 (x1,z1)，碰到墙就停在墙前 */
function sweep(F, x0, z0, x1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 1e-9) return [x1, z1];
  let tMin = 1;
  for (const w of wallsNear(F, x0, z0, x1, z1)) {
    const ex = w.x1 - w.x0, ez = w.z1 - w.z0, mx = x1 - x0, mz = z1 - z0;
    const den = mx * ez - mz * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((w.x0 - x0) * ez - (w.z0 - z0) * ex) / den;
    const s = ((w.x0 - x0) * mz - (w.z0 - z0) * mx) / den;
    if (t >= 0 && t <= 1 && s >= 0 && s <= 1) tMin = Math.min(tMin, t);
  }
  if (tMin >= 1) return [x1, z1];
  const t = Math.max(0, tMin - 0.02 / len);
  return [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
}

/** 把点推离半径 r 内的墙（迭代 3 次，沿墙滑动） */
function slide(F, x, z) {
  const r = NAV.r;
  for (let k = 0; k < 3; k++) {
    let moved = false;
    for (const w of wallsNear(F, x, z, x, z)) {
      const [d, qx, qz] = segDist(x, z, w);
      if (d >= r || d < 1e-6) continue;
      x = qx + ((x - qx) / d) * r;
      z = qz + ((z - qz) / d) * r;
      moved = true;
    }
    if (!moved) break;
  }
  return [x, z];
}

// ---------------------------------------------------------------------------
// 移动

const atSlope = (s, sl, u, v) => {
  const [x, z] = toW(sl.F, u, v);
  return { floor: s.floor, x, z, y: sl.y0 + ((sl.y1 - sl.y0) * Math.max(0, Math.min(sl.len, u))) / sl.len, slope: { id: sl.id, u, v } };
};

/**
 * 坡道上的门禁停点（sl.stops = [{ u, gate }]，丧尸围城登记：楼梯口堵着的杂物、落下的栅门、关着的防火门、着火的那一段）：
 * gate.open 为假时，人（身子半径 NAV.r）过不去 u 那一处，两头来都一样；从 u0 走到 u，返回能走到的 u。没有停点的坡道不受影响
 */
function stopU(sl, u0, u) {
  for (const p of sl.stops) {
    if (p.gate.open) continue;
    if (u0 <= p.u) { const lo = p.u - NAV.r; if (u > lo) u = Math.max(Math.min(u0, u), lo); }
    else { const hi = p.u + NAV.r; if (u < hi) u = Math.min(Math.max(u0, u), hi); }
  }
  return u;
}

/**
 * 解算一步移动：s = { floor, x, z, y, slope }，(dx, dz) 为水平位移，dt 用于扶梯皮带。
 * 楼面状态：墙（扫掠 + 滑动）→ 传送边 → 坡道入口 → 可站立；不行就只走 x 或只走 z。
 */
export function step(nav, s, dx, dz, dt = 0) {
  if (s.slope) return stepSlope(nav, s, dx, dz, dt);
  const F = nav.floors.get(s.floor);
  const tries = [[dx, dz], [dx, 0], [0, dz]];
  for (const [mx, mz] of tries) {
    if (!mx && !mz) continue;
    let [x, z] = sweep(F, s.x, s.z, s.x + mx, s.z + mz);
    [x, z] = slide(F, x, z);
    for (const p of F.portals) {
      if (!segCross(s.x, s.z, x, z, p.seg)) continue;
      const G = nav.floors.get(p.a === F.id ? p.b : p.a);
      if (G && clearAt(nav, G, x, z)) return { floor: G.id, x, z, y: G.y, slope: null };
    }
    let stopped = false;
    for (const sl of F.slopes) {
      const [u0] = toL(sl.F, s.x, s.z), [u1, v1] = toL(sl.F, x, z);
      const lim = sl.hw - NAV.r;
      const inside = u1 >= 0 && u1 <= sl.len && Math.abs(v1) <= lim;
      if (!inside) continue;
      // A diagonal approach or wall slide can leave the player's centre just
      // inside the first tread while still on the landing. Capture only the
      // endpoint band; entering the middle from another floor stays forbidden.
      const capture = NAV.r + .08;
      if ((sl.low === F.id && u0 <= capture) || (sl.high === F.id && u0 >= sl.len - capture)) {
        // 门禁停点挡着（停点离梯段口太近、一步都踏不上去）：不上坡道，留在楼面上
        const u2 = sl.stops ? stopU(sl, u0, u1) : u1;
        if (u2 < 0 || u2 > sl.len) { stopped = true; break; }
        return atSlope({ ...s, floor: F.id }, sl, u2, v1);
      }
    }
    if (stopped) continue;
    if (clearAt(nav, F, x, z)) return { floor: F.id, x, z, y: F.y, slope: null };
  }
  return { ...s, y: F.y, slope: null };
}

function stepSlope(nav, s, dx, dz, dt) {
  const sl = nav.slopeById.get(s.slope.id);
  const du = dx * sl.F.c + dz * sl.F.s, dv = -dx * sl.F.s + dz * sl.F.c;
  const lim = sl.hw - NAV.r;
  let u = s.slope.u + du + sl.belt * 0.5 * dt;
  if (sl.stops) u = stopU(sl, s.slope.u, u);
  const v = Math.max(-lim, Math.min(lim, s.slope.v + dv));
  if (u < 0 || u > sl.len) {
    const G = nav.floors.get(u < 0 ? sl.low : sl.high);
    const [x, z] = toW(sl.F, u, v);
    if (G && clearAt(nav, G, x, z)) return { floor: G.id, x, z, y: G.y, slope: null };
    u = Math.max(0, Math.min(sl.len, u));
  }
  return atSlope(s, sl, u, v);
}

// ---------------------------------------------------------------------------
// 查询

/** 飞行落地：正下方（y ≤ yMax）最高的可站立楼面 */
export function landAt(nav, x, z, yMax) {
  const ix = landOrder(nav);
  let best = null;
  if (ix) {
    // 楼面按高度从高到低排好了：从上往下第一个站得住的就是最高的（同高的保持原来的先后）。包围盒外的楼面直接跳过
    for (let i = ix.first(yMax); i < ix.floors.length; i++) {
      const e = ix.floors[i];
      if (x < e.x0 || x > e.x1 || z < e.z0 || z > e.z1) continue;
      if (clearAt(nav, e.F, x, z)) { best = e.F; break; }
    }
  } else {
    for (const F of nav.floors.values()) {
      if (F.y > yMax + 1e-6 || (best && F.y <= best.y)) continue;
      if (clearAt(nav, F, x, z)) best = F;
    }
  }
  let result = best ? { floor: best.id, x, z, y: best.y, slope: null } : null;
  if (ix) {
    for (const e of ix.stairs) {
      if (x < e.x0 || x > e.x1 || z < e.z0 || z > e.z1) continue;
      const sl = e.sl, [u, v] = toL(sl.F, x, z);
      if (u < 0 || u > sl.len || Math.abs(v) > sl.hw - NAV.r) continue;
      const y = sl.y0 + (sl.y1 - sl.y0) * u / sl.len;
      if (y <= yMax + 1e-6 && (!result || y > result.y)) result = atSlope({ floor: sl.low }, sl, u, v);
    }
    return result;
  }
  for (const sl of nav.slopes) {
    if (!STAIR_KINDS.includes(sl.kind)) continue;
    const [u, v] = toL(sl.F, x, z);
    if (u < 0 || u > sl.len || Math.abs(v) > sl.hw - NAV.r) continue;
    const y = sl.y0 + (sl.y1 - sl.y0) * u / sl.len;
    if (y <= yMax + 1e-6 && (!result || y > result.y)) result = atSlope({ floor: sl.low }, sl, u, v);
  }
  return result;
}
const STAIR_KINDS = ['interior-stair', 'exterior-stair', 'protected-stair', 'aisle'];
// landAt 的索引：楼面按高度从高到低排（稳定排序，同高的先后不变），每层带一个包围盒；楼梯单独列出来。
// 以前每次都把所有楼面过一遍、每层做一次「站不站得住」——子弹、敌人落点、掉落物每帧要问很多次。
const landIndex = new WeakMap();
function landOrder(nav) {
  let ix = landIndex.get(nav);
  if (ix && ix.n === nav.floors.size && ix.slopes === nav.slopes.length) return ix;
  const list = [...nav.floors.values()];
  if (!list.length || !list.every((F) => sealed.has(F))) return null;
  const floors = list.map((F, order) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of F.pieces) { if (p.bb.x0 < x0) x0 = p.bb.x0; if (p.bb.x1 > x1) x1 = p.bb.x1; if (p.bb.z0 < z0) z0 = p.bb.z0; if (p.bb.z1 > z1) z1 = p.bb.z1; }
    for (const zp of F.zones) for (const q of zp) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < z0) z0 = q[1]; if (q[1] > z1) z1 = q[1]; }
    return { F, order, x0, x1, z0, z1 };
  }).sort((a, b) => b.F.y - a.F.y || a.order - b.order);
  const ys = floors.map((e) => e.F.y);
  ix = { n: nav.floors.size, slopes: nav.slopes.length, floors, stairs: nav.slopes.filter((sl) => STAIR_KINDS.includes(sl.kind)).map((sl) => {
      // 梯段矩形（u ∈ [0, len]，v ∈ [−hw, hw]）的包围盒
      const c = [toW(sl.F, 0, -sl.hw), toW(sl.F, 0, sl.hw), toW(sl.F, sl.len, -sl.hw), toW(sl.F, sl.len, sl.hw)];
      return { sl, x0: Math.min(...c.map((q) => q[0])) - 1e-6, x1: Math.max(...c.map((q) => q[0])) + 1e-6, z0: Math.min(...c.map((q) => q[1])) - 1e-6, z1: Math.max(...c.map((q) => q[1])) + 1e-6 };
    }),
    /** 高度不超过 yMax 的第一层在第几个（二分） */
    first(yMax) { let lo = 0, hi = ys.length; const lim = yMax + 1e-6; while (lo < hi) { const m = (lo + hi) >> 1; if (ys[m] > lim) lo = m + 1; else hi = m; } return lo; } };
  landIndex.set(nav, ix);
  return ix;
}
/** 楼面按高度从高到低排好的表（{ floors: [{ F, x0, x1, z0, z1 }], first(yMax) }），没建好返回 null。射线找楼板时用 */
export function floorsByHeight(nav) { return landOrder(nav); }
/** 测试用：不走索引的 landAt（原来的写法） */
export function landAtExact(nav, x, z, yMax) {
  let best = null;
  for (const F of nav.floors.values()) {
    if (F.y > yMax + 1e-6 || (best && F.y <= best.y)) continue;
    if (clearAt(nav, F, x, z)) best = F;
  }
  let result = best ? { floor: best.id, x, z, y: best.y, slope: null } : null;
  for (const sl of nav.slopes) {
    if (!STAIR_KINDS.includes(sl.kind)) continue;
    const [u, v] = toL(sl.F, x, z);
    if (u < 0 || u > sl.len || Math.abs(v) > sl.hw - NAV.r) continue;
    const y = sl.y0 + (sl.y1 - sl.y0) * u / sl.len;
    if (y <= yMax + 1e-6 && (!result || y > result.y)) result = atSlope({ floor: sl.low }, sl, u, v);
  }
  return result;
}

/** 视线 a → b（[x, y, z]）是否被楼板挡住：穿过某个楼面高度处若是楼板实体就挡；中庭、扶梯洞等洞口不挡 */
export function sightBlocked(nav, a, b) {
  const [x0, y0, z0] = a, [x1, y1, z1] = b;
  for (const F of nav.floors.values()) {
    if ((y0 - F.y) * (y1 - F.y) >= 0) continue;
    const t = (F.y - y0) / (y1 - y0);
    if (supported(F, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return true;
  }
  return false;
}

/** 本楼面 reach 内的互动点；options 为可去的停靠层（楼梯：相邻层；电梯：全部） */
export function linksNear(nav, floor, x, z) {
  const out = [];
  for (const k of nav.links) {
    const i = k.stops.findIndex((st) => st.floor === floor && Math.hypot(st.x - x, st.z - z) <= NAV.reach);
    if (i < 0) continue;
    if (k.kind === 'gate') { out.push({ link: k, stop: k.stops[i], options: [{ action: 'tap', gate: k.gate.id }] }); continue; }
    const options = k.kind === 'stair' ? [k.stops[i - 1], k.stops[i + 1]].filter(Boolean) : k.stops.filter((_, j) => j !== i);
    if (options.length) out.push({ link: k, stop: k.stops[i], options });
  }
  return out;
}

/** 出生点：楼层 → 最大走道里离中心最近的站得住的点；楼栋 → 主入口内侧；默认 → 一期东南主入口外广场 */
export function spawn(nav, layout, { building, level } = {}) {
  if (level) return levelSpawn(nav, layout, level);
  const inside = (e, d) => {
    const mx = (e.seg.x0 + e.seg.x1) / 2, mz = (e.seg.z0 + e.seg.z1) / 2;
    // 室外出生面朝入口，室内出生面朝楼内：两种情况都是朝 −n
    return { x: mx + e.nx * d, z: mz + e.nz * d, yaw: yawOf(-e.nx, -e.nz) };
  };
  if (building) {
    const b = layout.buildings.find((x) => x.id === building);
    // A tower stacked on the mall has no ground floor of its own: it names its lobby.
    if (b?.spawn) {
      const { floor, x, z, yaw = 0 } = b.spawn, F = nav.floors.get(floor);
      if (F && clearAt(nav, F, x, z)) return { floor, x, z, y: F.y, slope: null, yaw };
    }
    if (b && ['mall', 'tower', 'annex'].includes(b.kind)) {
      const e = layout.entrances.find((x) => x.building === building && x.main) || layout.entrances.find((x) => x.building === building && x.to === 'site');
      if (e) {
        const p = inside(e, -2);
        const F = nav.floors.get(e.level);
        if (clearAt(nav, F, p.x, p.z)) return { floor: e.level, x: p.x, z: p.z, y: F.y, slope: null, yaw: p.yaw };
      }
    }
    const lv = b && (layout.levels.find((l) => l.building === building && (l.ground || l.short === '1F')) || layout.levels.find((l) => l.building === building && l.short === 'B1'));
    if (lv) return levelSpawn(nav, layout, lv.id, b.kind === 'street' ? featurePoint(lv, 'plaza') : null);
  }
  const e = layout.entrances.find((x) => x.building === 'P1' && x.main) || layout.entrances.find((x) => x.to === 'site' && !x.kiosk);
  if (e) {
    for (const d of [12, 9, 6, 4]) {
      const p = inside(e, d);
      const F = nav.floors.get(nav.groundAt(p.x, p.z));
      if (clearAt(nav, F, p.x, p.z)) return { floor: F.id, x: p.x, z: p.z, y: F.y, slope: null, yaw: p.yaw };
    }
  }
  return levelSpawn(nav, layout, layout.levels[0].id);
}

const featurePoint = (lv, type) => { const f = lv.features.find((q) => q.type === type); return f && f.x !== undefined ? [f.x, f.z] : null; };

/**
 * 铺位门面（世界坐标，带外法线 nx/nz）。复式上层没有门面：借用同户下层的入户门面
 * （两层平面位置相同）；都没有时取铺位轮廓第一条边、法线朝外。
 */
export function unitFront(layout, u) {
  if (u.wfronts?.length) return u.wfronts[0];
  const partner = u.residence?.partner;
  if (partner) for (const lv of layout.levels) {
    if (!u.residence.homeLevels?.includes(lv.id)) continue;
    const p = lv.units.find((q) => q.id === partner);
    if (p?.wfronts?.length) return p.wfronts[0];
  }
  const P = u.polys[0], [a, b] = [P[0], P[1]], c = polyCentroid(P), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let nx = (b[1] - a[1]) / len, nz = -(b[0] - a[0]) / len;
  if (nx * ((a[0] + b[0]) / 2 - c[0]) + nz * ((a[1] + b[1]) / 2 - c[1]) < 0) { nx = -nx; nz = -nz; }
  return { x0: a[0], z0: a[1], x1: b[0], z1: b[1], nx, nz };
}

/**
 * 目录传送到铺位：店门外 2 m 面朝店（住宅在入户门外 0.85 m 起）；门口外是中庭洞口或窄走道时往近处找。
 * 复式上层没有入户门：落在户内楼梯上层到达口外、背对楼梯；再不行取户内任一站得住的点。
 */
export function unitSpawn(nav, layout, u) {
  const F = nav.floors.get(u.level);
  if (!F) return null;
  const at = (x, z, yaw) => (clearAt(nav, F, x, z) ? { floor: u.level, x, z, y: F.y, slope: null, yaw } : null);
  const w = u.wfronts?.[0];
  if (w) {
    const entry = u.residence?.entryDoor;
    const t = entry ? entry.at / Math.hypot(w.x1 - w.x0, w.z1 - w.z0) : .5;
    const dx = w.x0 + (w.x1 - w.x0) * t, dz = w.z0 + (w.z1 - w.z0) * t;
    for (const d of entry ? [.85, 1.15, 1.5, 2] : [2, 1.5, 1, 2.5, 3]) {
      const q = at(dx + w.nx * d, dz + w.nz * d, yawOf(-w.nx, -w.nz));
      if (q) return q;
    }
    return null;
  }
  const hs = u.residence?.homeStair, arr = hs?.upperArrival, blk = hs?.block;
  if (arr && blk && u.frame) {
    const m = [(arr.a[0] + arr.b[0]) / 2, (arr.a[1] + arr.b[1]) / 2], e = 1e-6;
    const dir = Math.abs(m[1] - blk.z1) < e ? [0, 1] : Math.abs(m[1] - blk.z0) < e ? [0, -1] : Math.abs(m[0] - blk.x1) < e ? [1, 0] : [-1, 0];
    const [ox, oz] = toW(u.frame, 0, 0), [fx, fz] = toW(u.frame, dir[0], dir[1]);
    for (const d of [.6, .9, 1.2, 1.6, 2]) {
      const [x, z] = toW(u.frame, m[0] + dir[0] * d, m[1] + dir[1] * d);
      const q = at(x, z, yawOf(fx - ox, fz - oz));
      if (q) return q;
    }
  }
  for (const P of u.polys) {
    const c = polyCentroid(P);
    for (const p of polySamples(P, 1, .4).sort((a, b) => dist(a, c) - dist(b, c))) {
      const q = at(p[0], p[1], 0);
      if (q) return q;
    }
  }
  return null;
}

function levelSpawn(nav, layout, levelId, prefer = null) {
  const lv = layout.levels.find((l) => l.id === levelId);
  const F = nav.floors.get(levelId);
  if (prefer && clearAt(nav, F, prefer[0], prefer[1])) return { floor: levelId, x: prefer[0], z: prefer[1], y: F.y, slope: null, yaw: 0 };
  // A level may name its own public arrival point (北苑 7F 空中大堂: inside the S door, not the residents' club).
  if (lv?.spawn && clearAt(nav, F, lv.spawn.x, lv.spawn.z)) return { floor: levelId, x: lv.spawn.x, z: lv.spawn.z, y: F.y, slope: null, yaw: lv.spawn.yaw ?? 0 };
  const walks = [...lv.walk].sort((a, b) => Math.abs(polyArea(b.poly)) - Math.abs(polyArea(a.poly)));
  for (const w of walks) {
    const c = polyCentroid(w.poly);
    const pts = polySamples(w.poly, 1.5, 0.4).sort((p, q) => dist(p, c) - dist(q, c));
    for (const p of pts) {
      if (!clearAt(nav, F, p[0], p[1])) continue;
      const yaw = w.frame ? yawOf(w.frame.c, w.frame.s) : 0;
      return { floor: levelId, x: p[0], z: p[1], y: F.y, slope: null, yaw };
    }
  }
  return null;
}

/** 位置名称（HUD 顶部） */
export function floorLabel(nav, layout, s) {
  if (s.slope) {
    const sl = nav.slopeById.get(s.slope.id);
    return { escalator: '扶梯', exit: '地铁出入口楼梯', ramp: '坡道', 'interior-stair': '套内复式楼梯', 'exterior-stair': '街区楼梯', 'protected-stair': '消防楼梯', aisle: '影厅台阶' }[sl && sl.kind] || '';
  }
  const F = nav.floors.get(s.floor);
  if (!F) return '';
  const at = [s.x, s.z], inRect = (r) => !!r && s.x >= r.x0 && s.x <= r.x1 && s.z >= r.z0 && s.z <= r.z1;
  if (F.kind === 'level' || F.kind === 'mezzanine') {
    const b = layout.buildings.find((x) => x.id === F.building), lv = F.level;
    // Community towers read by their full name (云澜·西苑 1 号楼), matching the signage.
    const title = b.community ? b.name : b.short, where = b.community ? lv.short : `${b.short} ${lv.short}`;
    const zone = F.kind === 'level' && nav.zones?.find((z) => z.floors.includes(F.id) && z.polys.some((p) => pointInPoly(at, p)));
    if (zone) return `${zone.label}（${where}）`;
    if (F.kind === 'level') {
      // Residents' street vestibule (outside the card door): label only, no gate logic.
      const vest = lv.residentsLobbies?.find((r) => inRect(r.vestibule));
      if (vest) return `北苑 ${vest.building.slice(1)} 号楼 · 住户门厅（${where}）`;
      // 7F 空中大堂：闸机外的大堂前厅与江景休息区、闸机内的住户会所（候梯厅由住户区命名）
      const sky = lv.skyLobby;
      if (sky?.publicRects.some(inRect)) return `${sky.name}（${where}）`;
      if (sky?.clubRects.some(inRect)) return `${title} · 住户会所（${where}）`;
      // 一期天台上两座空中大堂之间的前庭（连廊雨棚下）
      if (inRect(lv.skyForecourt?.rect)) return `${lv.skyForecourt.name}（${where}）`;
      const rt = lv.riverTerrace;
      if (rt?.prows?.some((p) => inRect(p.rect))) return `云澜江景台 · 江景台玻璃挑台（${where}）`;
      if (rt?.pieces?.some((p) => pointInPoly(at, p.outer))) return `云澜江景台（${where}）`;
      // 避难层：避难区由 lv.refugePlan 命名（社区塔楼「云澜·北苑 1 号楼 · 24F 避难层（避难区）」，其他「R1 · 14F 避难层 · 避难区」）
      const refuge = lv.refugePlan?.areas?.find((a) => pointInPoly(at, a.poly));
      if (refuge) return b.community ? `${title} · ${lv.name}（${refuge.name}）` : `${title} · ${lv.name} · ${refuge.name}`;
      // Sky lobbies and public floors name the zone you stand in: lv.amenityPlan always, a lobbyPlan when it opts in (labelZones).
      for (const plan of [lv.amenityPlan, lv.lobbyPlan?.labelZones ? lv.lobbyPlan : null]) {
        const z = plan && planZoneAt(plan, s.x, s.z);
        if (z) return `${title} · ${lv.short} ${z.name}`;
      }
    }
    const suffix = F.kind === 'mezzanine' ? (F.unit ? ` · ${F.unit.code} 夹层` : ' · 楼梯中间平台') : '';
    return `${title} · ${lv.name}${suffix}`;
  }
  if (F.kind === 'bridge') return '云环天桥';
  const river = riverPlace(layout.site.river, s, inRect);
  if (river) return `室外 · ${river}`;
  const plot = layout.site.plots.find((p) => pointInPoly(at, p.poly));
  return `室外 · ${plot ? plot.name : '道路'}`;
}

/** The named zone ({ name, rect } in plan.frame) of an amenity / lobby plan at world (x, z), or null. */
function planZoneAt(plan, x, z) {
  if (!plan.frame || !Array.isArray(plan.zones)) return null;
  const [u, v] = toL(plan.frame, x, z);
  return plan.zones.find((q) => q.name && q.rect && u >= q.rect.x0 && u <= q.rect.x1 && v >= q.rect.z0 && v <= q.rect.z1) || null;
}

/** Name of the riverside place at s: bridges and their lookouts, the glass lookout, pavilion and promenades. */
function riverPlace(R, s, inRect) {
  if (!R) return null;
  for (const b of R.bridges || []) {
    if ((b.lookouts || []).some(inRect)) return `${b.name} · 跨中玻璃挑台`;
    if (inRect(b.deck)) return b.name;
  }
  for (const l of R.lookouts || []) if (inRect(l.rect)) return l.name;
  if (inRect(R.pavilion?.rect)) return `${R.pavilion.name} · 对岸滨江公园`;
  for (const p of R.promenades || []) if (p.bank && inRect(p.rect)) return p.bank === 'N' ? '北岸滨江绿道' : '南岸滨江步道';
  const S = R.south;
  if (S && s.z >= S.revetment[0] && s.z <= S.terrace[1] && (R.promenades || []).some((p) => p.bank === 'S' && s.x >= p.rect.x0 && s.x <= p.rect.x1)) return '南岸亲水平台';
  return null;
}


// ---------------------------------------------------------------------------
// 门禁状态（纯函数：explore 每帧调用 updateGates，刷卡调用 tapGate）

/** 刷卡：门扇打开 hold 秒。未知门禁返回 false。 */
export function tapGate(nav, id, now) {
  const g = nav.gates?.get(id);
  if (!g) return false;
  g.open = true;
  g.until = Math.max(g.until, now + (g.record.hold ?? GATE.hold));
  return true;
}

/** 每帧：出门感应（住户一侧靠近门线自动开）、到时关门（人在通道里不关，防夹）。返回状态变化的门。 */
export function updateGates(nav, s, now) {
  const changed = [];
  for (const g of nav.gates?.values() || []) {
    if (g.fixed) continue;
    const was = g.open;
    const here = !!s && !s.slope && g.floors.includes(s.floor);
    const [u, v] = here ? toL(g.frame, s.x, s.z) : [0, 0];
    const across = here && u > g.record.line.u0 - 0.2 && u < g.record.line.u1 + 0.2;
    if (across && v > 0 && v < GATE.exitSensor) { g.open = true; g.until = Math.max(g.until, now + GATE.exitHold); }
    const inLane = across && Math.abs(v) < GATE.pinch;
    if (g.open && now >= g.until && !inLane) g.open = false;
    if (g.open !== was) changed.push(g);
  }
  return changed;
}

/** 在公共一侧贴着关闭的门扇（用于 HUD 提示“请刷卡”），否则 null。 */
export function gateBlocking(nav, s) {
  for (const g of nav.gates?.values() || []) {
    if (g.open || !s || s.slope || !g.floors.includes(s.floor)) continue;
    const [u, v] = toL(g.frame, s.x, s.z);
    if (v < 0 && v > -0.75 && u > g.record.line.u0 && u < g.record.line.u1) return g;
  }
  return null;
}

/** 离开漫游：所有门禁复位为关闭（常开模式除外）。 */
export function resetGates(nav) {
  for (const g of nav.gates?.values() || []) if (!g.fixed) { g.open = false; g.until = 0; }
}
