// 丧尸围城的地下车库段（第十轮）：一层守点撬开保安室后面那道卷帘以后，顺着西头的楼梯间（P1-W-ST）下到商场地下一层的车库，
// 黑灯瞎火的车道上停着一辆保安巡逻车（顶上的警灯还在一闪一闪），后备箱里有一把 S12 霰弹枪和一盒霰弹——一开后备箱，车的警报响了，尸群从车库四面摸过来；
// 再穿过整片车库往这一局那栋楼走：
//   公寓：商场车库和公寓车库之间那道栅栏门（导航的门洞 P1-B1 ↔ A-B2）被铁链锁死，轰开以后从公寓车库的楼梯上一层到地下一层合闸；
//         美食广场通公寓地下一层的那道门（P1-B1M ↔ A-B1）一直落着卷帘（不让人绕过车库）；
//   北区 1 号楼：车库里北苑 1 号楼地库电梯厅那扇玻璃门被木板钉死，轰开进电梯厅合闸。
// 这里只管「在哪儿、叫什么、车长什么样」（纯函数 + 建模）；怎么演（警报、尸群、轰门）在 siege.js，障碍本身在 siege-breach.js。
import * as THREE from 'three';
import { landAt, clear } from '../layout/nav.js';
import { BREACH } from './siege-breach.js';
import { Kit, propMats } from './siege-props.js';

/**
 * floor：车库那一层；stair：从一层下来走的楼梯间（这一段放开它的休息平台）；
 * cars：巡逻车停哪儿（车身中心，几处里每局抽一处；车头朝着离开楼梯口的方向、车尾对着人下来的那边）；
 * len / wid / top：车身长、宽、挡子弹挡到多高；boot：人站在车尾后面多远开后备箱；
 * alarm：开了后备箱，警报响 seconds 秒——一开始马上来 burst 只，之后隔 every 秒从看不见的地方（near–far 米）来 each 只；响动 noise；
 * bar：警灯一闪多久、多远以内借一盏灯池里的灯照亮四周；
 * breach：每栋楼路上那道要轰开的（kind 见 siege-breach.js；x0 … z1 是导航里那段墙，extra：门洞另一边的楼层也挡上；face：人站着打的那一点）；
 * seal：一直落着卷帘的门洞（不让人绕过车库，世界坐标线段、两边楼层都挡；同一高度只画一道）
 */
export const GARAGE = Object.freeze({
  floor: 'P1-B1', stair: 'P1-W-ST',
  cars: Object.freeze([Object.freeze([-155, -125]), Object.freeze([-151, -121]), Object.freeze([-158, -130])]),
  len: 4.9, wid: 1.96, top: 1.45, boot: 1.0,
  alarm: Object.freeze({ seconds: 22, every: 3.2, each: 3, burst: 6, near: 14, far: 30, noise: 60 }),
  bar: Object.freeze({ every: 0.16, lamp: 42 }),
  breach: Object.freeze({
    A: Object.freeze({ kind: 'chain', floor: 'P1-B1', extra: Object.freeze(['A-B2']), x0: -54, z0: -218.3, x1: -54, z1: -209.7, face: Object.freeze([-57.5, -214]), where: '通公寓车库的栅栏门',
      text: '通公寓车库的那道栅栏门被铁链锁死了——凑近了用霰弹枪轰开（榴弹也行）', hud: '轰开通公寓车库的栅栏门' }),
    T1: Object.freeze({ kind: 'boards', floor: 'P1-B1', extra: Object.freeze([]), x0: -268.05, z0: -224, x1: -265.95, z1: -224, face: Object.freeze([-267, -221.4]), where: '北区 1 号楼地库电梯厅',
      text: '北区 1 号楼地库电梯厅的门被人从外面用木板钉死了——凑近了用霰弹枪轰开（榴弹也行）', hud: '轰开电梯厅门上的木板' }),
  }),
  // 公寓：商场通公寓的两处门洞（地下一层美食广场 ↔ 公寓地下一层、商场二层 ↔ 公寓二层，上下正好叠着）一直落着
  seal: Object.freeze({ A: Object.freeze([Object.freeze({ floors: Object.freeze(['A-B1', 'P1-B1M', 'A-2F', 'P1-2F']), x0: -57, z0: -176.2, x1: -57, z1: -170.7 })]), T1: Object.freeze([]) }),
});

/** 这一点在 floor 那层站得住（楼面上、四周空着） */
const stands = (nav, floor, x, z) => { const y = nav.floors.get(floor)?.y ?? 0, st = landAt(nav, x, z, y + 0.6); return !!st && st.floor === floor && Math.abs(st.y - y) < 0.25 && clear(nav, st); };
/** 车身在地上的一圈（世界坐标，四个角）。c：车身中心，yaw：车头朝向（rotation.y），pad：往外多放多少。纯函数 */
export function carPoly(c, yaw, pad = 0, G = GARAGE) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx, l = G.len / 2 + pad, w = G.wid / 2 + pad;
  return [[c.x + fx * l + rx * w, c.z + fz * l + rz * w], [c.x + fx * l - rx * w, c.z + fz * l - rz * w], [c.x - fx * l - rx * w, c.z - fz * l - rz * w], [c.x - fx * l + rx * w, c.z - fz * l + rz * w]];
}

/**
 * 抽这一局车库那两步。rng 返回 [0, 1)；tower：siege.js 的 TOWERS 里那一栋。
 * 返回 { stages: [patrol, breach], car: { x, z, yaw }, breach: { id, kind, floor, extra, x0, z0, x1, z1, y, face }, seals: [{ floor, x0, z0, x1, z1, y }] }。纯函数（只读导航）
 */
export function garageStages(nav, rng, tower, G = GARAGE) {
  const f = G.floor, y = nav.floors.get(f)?.y ?? -8.4;
  const stop = nav.links.find((l) => l.id === G.stair)?.stops?.find((s) => s.floor === f) || { x: -164.3, z: -108 };
  // 车停哪儿：几处里从抽到的那一处开始挨个试，车身四个角、车尾后面开后备箱那一点都站得住
  const n = G.cars.length, k0 = Math.floor(rng() * n);
  let car = null;
  for (let i = 0; i < n && !car; i++) {
    const [cx, cz] = G.cars[(k0 + i) % n], dx = cx - stop.x, dz = cz - stop.z, d = Math.hypot(dx, dz) || 1, yaw = Math.atan2(dx / d, dz / d);
    const fx = Math.sin(yaw), fz = Math.cos(yaw), sx = cx - fx * (G.len / 2 + G.boot), sz = cz - fz * (G.len / 2 + G.boot);
    if (!stands(nav, f, sx, sz) || !carPoly({ x: cx, z: cz }, yaw, -0.35, G).every(([x, z]) => stands(nav, f, x, z))) continue;
    car = { x: cx, z: cz, yaw, site: { floor: f, x: sx, y, z: sz } };
  }
  if (!car) { const [cx, cz] = G.cars[0]; car = { x: cx, z: cz, yaw: 2.4, site: { floor: f, x: cx - 3.4 * Math.sin(2.4), y, z: cz - 3.4 * Math.cos(2.4) } }; }
  const B = G.breach[tower.id] || G.breach.A, K = BREACH.kinds[B.kind];
  const breach = { id: 'garage', kind: B.kind, floor: B.floor, extra: [...B.extra], x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, y: nav.floors.get(B.floor)?.y ?? y, face: { x: B.face[0], z: B.face[1] }, seed: 31 };
  const seals = (G.seal[tower.id] || []).flatMap((q) => q.floors.map((fl) => ({ floor: fl, x0: q.x0, z0: q.z0, x1: q.x1, z1: q.z1, y: nav.floors.get(fl)?.y ?? 0 })));
  const stages = [
    { id: 'patrol', kind: 'patrol', floor: f, site: car.site, mount: { x: car.x, z: car.z, yaw: car.yaw }, label: '巡逻车 · 地下车库', verb: '打开后备箱',
      text: '下到地下车库：保安的巡逻车就停在楼梯口外头，警灯还亮着。后备箱里该有家伙', hud: '到车库的巡逻车开后备箱', noise: 0, save: '地下车库' },
    { id: 'breach0', kind: 'breach', breach: 'garage', floor: B.floor, site: { floor: B.floor, x: B.face[0], y: breach.y, z: B.face[1] }, label: `${K.name} · ${B.where}`, verb: '轰开', text: B.text, hud: B.hud, noise: 0 },
  ];
  return { stages, car, breach, seals };
}

// ---- 巡逻车 ----
const COL = Object.freeze({ body: 0xe9ecef, stripe: 0x1f4f9a, trim: 0x22262b, glass: 0x10161c, tyre: 0x151515, rim: 0x9aa1a8, red: 0xff2a22, blue: 0x2a62ff, lamp: 0xfff2c8, tail: 0xb0201a });
/**
 * 保安巡逻车（局部坐标：车身中心在原点，车头朝 +z，底在 y = 0）。白车身、蓝腰线、车门上「保安巡逻」，车顶红蓝警灯，后备箱盖能掀开，
 * 箱里躺着一把霰弹枪和一盒霰弹。userData：{ lid（后备箱盖的转轴）, gun（箱里那把枪，拿走藏起来）, bar: { red, blue }（两半警灯的材质）, setState('cut'), flash(t, alarm) }
 */
export function patrolCarModel(G = GARAGE) {
  const g = new THREE.Group(); g.name = '保安巡逻车';
  const M = propMats(), L = G.len, W = G.wid, k = new Kit(!!M.map);
  // 车身：下半截（含轮拱）、上半截车舱、引擎盖 / 后备箱斜面；腰线、保险杠、门缝
  k.box('paint', W, 0.62, L, { color: COL.body, region: 'paint', p: [0, 0.55, 0] });
  k.box('paint', W - 0.12, 0.5, L * 0.48, { color: COL.body, region: 'paint', p: [0, 1.1, -0.15] });
  k.box('gloss', W - 0.1, 0.42, L * 0.46, { color: COL.glass, p: [0, 1.12, -0.15] });
  k.box('paint', W - 0.16, 0.06, L * 0.5, { color: COL.body, region: 'paint', p: [0, 1.37, -0.15] }); // 车顶
  for (const s of [-1, 1]) {
    k.box('paint', 0.012, 0.16, L * 0.96, { color: COL.stripe, p: [s * (W / 2 + 0.004), 0.62, 0] }); // 蓝腰线
    k.box('paint', 0.01, 0.12, 1.1, { color: COL.stripe, label: true, region: 'stencil', p: [s * (W / 2 + 0.006), 0.42, -0.1] }); // 「保安巡逻」
    for (const z of [-L * 0.32, L * 0.32]) {
      k.cyl('paint', 0.34, 0.34, 0.24, 16, { color: COL.tyre, p: [s * (W / 2 - 0.1), 0.34, z], r: [0, 0, Math.PI / 2] });
      k.cyl('metal', 0.2, 0.2, 0.25, 10, { color: COL.rim, region: 'metal', p: [s * (W / 2 - 0.09), 0.34, z], r: [0, 0, Math.PI / 2] });
    }
    k.box('paint', 0.012, 0.5, 0.012, { color: COL.trim, p: [s * (W / 2 + 0.005), 0.6, 0.2] }); // 门缝
    k.box('gloss', 0.2, 0.12, 0.03, { color: COL.lamp, p: [s * (W / 2 - 0.25), 0.68, L / 2 + 0.005] }); // 大灯
    k.box('gloss', 0.26, 0.12, 0.03, { color: COL.tail, p: [s * (W / 2 - 0.22), 0.72, -L / 2 - 0.005] }); // 尾灯
  }
  for (const z of [L / 2 + 0.04, -L / 2 - 0.04]) k.box('paint', W + 0.04, 0.18, 0.1, { color: COL.trim, p: [0, 0.32, z] }); // 保险杠
  k.box('paint', W - 0.1, 0.04, L * 0.26, { color: COL.body, region: 'paint', p: [0, 0.87, L * 0.36] }); // 引擎盖
  k.box('paint', W - 0.3, 0.12, 0.05, { color: COL.trim, label: true, region: 'plate', p: [0, 0.48, -L / 2 - 0.1] }); // 车牌
  // 警灯底座
  k.box('metal', 1.2, 0.06, 0.26, { color: COL.trim, region: 'metal', p: [0, 1.43, -0.05] });
  // 后备箱里：箱底、侧壁（盖子掀开才看得见）、一盒霰弹
  k.box('paint', W - 0.24, 0.03, 0.85, { color: 0x202326, p: [0, 0.6, -L / 2 + 0.5] });
  k.box('paint', 0.18, 0.1, 0.12, { color: 0xb0201a, label: true, region: 'warn', p: [0.42, 0.67, -L / 2 + 0.55] });
  for (const [key, geo] of Object.entries(k.geometries())) { const m = new THREE.Mesh(geo, M[key]); m.castShadow = true; m.receiveShadow = true; m.name = `car-${key}`; g.add(m); }
  // 两半警灯：自己的材质（一闪一闪改亮度）
  const red = new THREE.MeshBasicMaterial({ color: COL.red, toneMapped: false }), blue = new THREE.MeshBasicMaterial({ color: COL.blue, toneMapped: false });
  const unit = new THREE.BoxGeometry(1, 1, 1);
  for (const [mat, x] of [[red, -0.32], [blue, 0.32]]) { const m = new THREE.Mesh(unit, mat); m.scale.set(0.5, 0.12, 0.22); m.position.set(x, 1.52, -0.05); g.add(m); }
  // 后备箱盖：铰链在后窗下沿，往上掀开
  const lid = new THREE.Group(); lid.position.set(0, 0.88, -L / 2 + 0.95); g.add(lid);
  { const lk = new Kit(!!M.map); lk.box('paint', W - 0.1, 0.05, 0.95, { color: COL.body, region: 'paint', p: [0, 0, -0.47] }); lk.box('paint', W - 0.12, 0.3, 0.04, { color: COL.body, region: 'paint', p: [0, -0.15, -0.95] });
    for (const [key, geo] of Object.entries(lk.geometries())) { const m = new THREE.Mesh(geo, M[key]); m.castShadow = true; lid.add(m); } }
  // 箱里那把霰弹枪（简化的：木托、机匣、长管、泵）
  const gun = new THREE.Group(); gun.name = '后备箱里的霰弹枪'; gun.position.set(-0.15, 0.66, -L / 2 + 0.5); gun.rotation.set(0, Math.PI / 2 - 0.15, 0); g.add(gun);
  { const gk = new Kit(!!M.map); gk.box('paint', 0.07, 0.11, 0.34, { color: 0x6e4a2c, region: 'wood', p: [0, 0, -0.42] }); gk.box('metal', 0.06, 0.08, 0.26, { color: 0x24272b, region: 'metal', p: [0, 0.02, -0.12] });
    gk.cyl('metal', 0.016, 0.016, 0.62, 8, { color: 0x1d2024, region: 'metal', p: [0, 0.045, 0.3], r: [Math.PI / 2, 0, 0] }); gk.cyl('metal', 0.02, 0.02, 0.5, 8, { color: 0x2a2d31, region: 'metal', p: [0, 0.005, 0.25], r: [Math.PI / 2, 0, 0] });
    gk.box('paint', 0.06, 0.06, 0.16, { color: 0x3b2a1c, region: 'woodDark', p: [0, 0.0, 0.2] });
    for (const [key, geo] of Object.entries(gk.geometries())) gun.add(new THREE.Mesh(geo, M[key])); }
  let open = 0, want = 0;
  g.userData = { lid, gun, bar: { red, blue }, mats: [red, blue], geo: unit,
    setState(q) { if (q === 'cut') { want = 1; gun.visible = false; } else { want = 0; gun.visible = true; open = 0; lid.rotation.x = 0; } },
    /** 每帧：后备箱盖掀开的动画；警灯 t 秒时亮哪一半（alarm：警报响着时闪得更快、更亮） */
    flash(t, dt, alarm = false) {
      if (open < want) { open = Math.min(want, open + dt * 2.5); lid.rotation.x = 1.25 * (1 - (1 - open) ** 3); }
      const rate = alarm ? 6 : 2.2, on = Math.floor(t * rate * 2) % 2 === 0;
      red.color.setHex(on ? COL.red : 0x3a0806); blue.color.setHex(on ? 0x0c1640 : COL.blue);
      return on;
    } };
  return g;
}
