// 丧尸围城的商场楼顶段（第十轮）：一层守点撬开保安室后面那道卷帘，后面是西头的楼梯间（P1-W-ST），往上一直通到商场屋面。
// 为什么要上去：指挥中心说直升机要靠引导信号才找得到人，商场楼顶那台应急通信天线断电了——上去打着它的发电机，守住它转到这一局那栋楼的方向；
// 天线架好以后最后在那栋楼的楼顶点信号弹，直升机才认得出来。
// 放在一层守点之后、下车库之前：同一部楼梯，先上后下，不用再绕别的楼梯；手里已经有步枪、榴弹枪（尸群从天窗那边一拨拨爬上来，刀和手枪顶不住）。
// 天线立在中庭大天窗（导航里屋面上的那个大洞 MEGA-sky）的边上：站在天线跟前能从天窗往下看到整个中庭；守的那 30 秒，尸群顺着中庭的钢架爬上来，
// 从天窗边上一只只翻上屋面（玻璃碎一地）。人到了屋面上，天线跟前先有几只在游荡（看不见的地方），清掉才启动得了。
// 这里只管「在哪儿、叫什么、天线长什么样」（纯函数 + 建模）；怎么演在 siege.js。
import * as THREE from 'three';
import { landAt, clear } from '../layout/nav.js';
import { Kit, propMats } from './siege-props.js';

/**
 * floor：商场屋面；sky：中庭大天窗（屋面导航里的洞）；stair：从一层上来走的楼梯间；
 * site：天线立在天窗外 out 米、离楼梯口 lo–hi 米（取最接近 best 的几处里抽一处）；
 * guards：人上到屋面时天线周围游荡着 count 只（near–far 米、看不见的地方），天线 clear 米内还有活的就启动不了；
 * hold：启动以后守 seconds 秒，隔 every 秒从天窗边上翻上来 each 只（离人 near 米以外、先挑看不见的）；
 * rim：天窗边上翻上来的点（天窗外 out 米，彼此隔 gap 米）
 */
export const MALLROOF = Object.freeze({
  floor: 'P1-RF', sky: 'MEGA-sky', stair: 'P1-W-ST',
  site: Object.freeze({ out: 2.4, lo: 18, hi: 44, best: 27, pick: 3 }),
  guards: Object.freeze({ count: 6, near: 9, far: 30, clear: 14 }),
  hold: Object.freeze({ seconds: 30, every: 4, each: 3, near: 10 }),
  rim: Object.freeze({ out: 1.2, gap: 2.6 }),
});

/** 天窗那一圈（世界坐标多边形）；没有返回 null */
export function skylightPoly(layout, R = MALLROOF) {
  return layout.levels.find((l) => l.id === R.floor)?.voids?.find((v) => v.id === R.sky)?.poly || null;
}
const centroid = (p) => p.reduce((a, q) => [a[0] + q[0] / p.length, a[1] + q[1] / p.length], [0, 0]);
/** 沿着天窗那一圈、往外 out 米的一串点（每 step 米一个；站得住的才要）：[{ x, z, nx, nz（朝外） }]。纯函数（只读导航） */
export function skyRing(nav, poly, out, step = 1.5, R = MALLROOF) {
  const y = nav.floors.get(R.floor)?.y ?? 34, [cx, cz] = centroid(poly), res = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 1e-6) continue;
    let nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len; const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2; if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
    for (let t = 0; t < len; t += step) {
      const x = a[0] + (b[0] - a[0]) * t / len + nx * out, z = a[1] + (b[1] - a[1]) * t / len + nz * out, st = landAt(nav, x, z, y + 0.6);
      if (st && st.floor === R.floor && Math.abs(st.y - y) < 0.3 && clear(nav, st)) res.push({ x: st.x, z: st.z, nx, nz });
    }
  }
  return res;
}

/**
 * 抽这一局楼顶那一步。rng 返回 [0, 1)；tower：siege.js 的 TOWERS 里那一栋（天线转向它）。
 * 返回 { stages: [antenna], site, aim（天线对着的方向，弧度）, rim: [{ x, y, z }] }；屋面上找不到天窗返回 null。纯函数
 */
export function roofStages(layout, nav, rng, tower, R = MALLROOF) {
  const poly = skylightPoly(layout, R); if (!poly) return null;
  const y = nav.floors.get(R.floor)?.y ?? 34, stop = nav.links.find((l) => l.id === R.stair)?.stops?.find((s) => s.floor === R.floor) || { x: -164.3, z: -108 };
  const S = R.site, cand = skyRing(nav, poly, S.out, 1.2, R).map((q) => ({ ...q, d: Math.hypot(q.x - stop.x, q.z - stop.z) })).filter((q) => q.d >= S.lo && q.d <= S.hi);
  // 天线背后（离天窗更远那边）也要站得住：人绕着它打，不贴着屋面边
  const ok = cand.filter((q) => { const st = landAt(nav, q.x + q.nx * 1.4, q.z + q.nz * 1.4, y + 0.6); return st && st.floor === R.floor && clear(nav, st); });
  const list = (ok.length ? ok : cand).sort((a, b) => Math.abs(a.d - S.best) - Math.abs(b.d - S.best));
  // 前几名里抽一处，彼此至少隔开 4 米（不然抽来抽去是同一个地方）
  const picks = []; for (const q of list) { if (picks.length >= S.pick) break; if (!picks.some((p) => Math.hypot(p.x - q.x, p.z - q.z) < 4)) picks.push(q); }
  const at = picks[Math.floor(rng() * picks.length)] || list[0]; if (!at) return null;
  const site = { floor: R.floor, x: at.x, y, z: at.z };
  // 天线转向那栋楼的停机位（直升机在那儿接人）
  const aim = Math.atan2(tower.pad.x - at.x, tower.pad.z - at.z);
  const rim = []; for (const q of skyRing(nav, poly, R.rim.out, 1.0, R)) if (!rim.some((p) => Math.hypot(p.x - q.x, p.z - q.z) < R.rim.gap)) rim.push({ x: q.x, y, z: q.z });
  const stages = [{ id: 'antenna', kind: 'antenna', floor: R.floor, site, mount: { x: at.x - at.nx * 0.2, z: at.z - at.nz * 0.2, yaw: Math.atan2(at.nx, at.nz) }, label: '应急天线 · 商场楼顶', verb: '启动天线',
    text: `指挥中心：直升机要靠引导信号才找得到你们，商场楼顶那台应急通信天线断电了。顺着保安室后面的楼梯一直上到楼顶，打着天线的发电机，守住 ${R.hold.seconds} 秒等它转到${tower.name}那边`,
    hud: '上商场楼顶启动应急天线', noise: 0, save: '商场楼顶' }];
  return { stages, site, aim, rim, face: { nx: at.nx, nz: at.nz } };
}

/**
 * 应急天线（局部坐标：原点在人站着按的那一点前面，正面朝 +z 对着人；底在 y = 0）：落地的发电机箱（带启动按钮和指示灯）、
 * 三角桁架天线杆、杆顶一面能转的抛物面天线。userData：{ head（转的那一截）, setState, tick(dt, on, aim, k) }
 */
export function antennaModel() {
  const g = new THREE.Group(); g.name = '应急天线';
  const M = propMats(), k = new Kit(!!M.map);
  // 发电机箱：灰绿漆面、散热百叶、油箱盖、红色启动按钮
  k.box('paint', 1.2, 0.95, 0.75, { color: 0x56624f, region: 'paint', p: [0, 0.5, -0.55] });
  for (let i = 0; i < 6; i++) k.box('paint', 0.9, 0.025, 0.02, { color: 0x2c312a, p: [0, 0.3 + i * 0.09, -0.17] });
  k.cyl('metal', 0.07, 0.07, 0.05, 10, { color: 0x9a9da0, region: 'metal', p: [0.38, 1.0, -0.6] });
  k.box('paint', 0.34, 0.2, 0.02, { color: 0xd8c040, label: true, region: 'hazard', p: [-0.3, 0.82, -0.165] });
  // 天线杆：三根立柱 + 一节节横撑（桁架），斜拉三根钢索
  const H = 3.6, r = 0.18;
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; k.box('metal', 0.035, H, 0.035, { color: 0x8d9298, region: 'metal', p: [0.9 + Math.cos(a) * r, H / 2, -0.7 + Math.sin(a) * r] }); }
  for (let y = 0.4; y < H; y += 0.45) for (let i = 0; i < 3; i++) { const a = (i / 3 + 1 / 6) * Math.PI * 2; k.box('metal', 0.02, 0.02, r * 1.75, { color: 0x8d9298, region: 'metal', p: [0.9 + Math.cos(a) * r * 0.5, y, -0.7 + Math.sin(a) * r * 0.5], r: [0, -a, 0] }); }
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.5, L = 2.6; k.box('metal', 0.008, 0.008, L, { color: 0x3a3d40, p: [0.9 + Math.cos(a) * 0.9, H * 0.42, -0.7 + Math.sin(a) * 0.9], r: [Math.atan2(H * 0.78, 1.7) - Math.PI / 2, -a + Math.PI / 2, 0] }); }
  k.box('paint', 0.06, 0.06, 1.4, { color: 0x1a1a1a, p: [0.45, 0.05, -0.62] }); // 电缆
  for (const [key, geo] of Object.entries(k.geometries())) { const m = new THREE.Mesh(geo, M[key]); m.castShadow = true; m.receiveShadow = true; g.add(m); }
  // 杆顶转的那一截：抛物面、馈源、一盏航空障碍灯
  const head = new THREE.Group(); head.position.set(0.9, H, -0.7); g.add(head);
  { const hk = new Kit(!!M.map);
    hk.lathe('metal', [[0, -0.02], [0.25, 0.0], [0.42, 0.08], [0.5, 0.16]], 18, { color: 0xd6d9dc, region: 'metal', p: [0, 0.35, 0.12], r: [Math.PI / 2, 0, 0] });
    hk.cyl('metal', 0.012, 0.012, 0.5, 6, { color: 0x6a6e72, region: 'metal', p: [0, 0.35, 0.36], r: [Math.PI / 2, 0, 0] });
    hk.box('metal', 0.12, 0.35, 0.12, { color: 0x6a6e72, region: 'metal', p: [0, 0.17, 0] });
    for (const [key, geo] of Object.entries(hk.geometries())) head.add(new THREE.Mesh(geo, M[key])); }
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x3a0806, toneMapped: false }), btnMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false });
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const lamp = new THREE.Mesh(unit, lampMat); lamp.scale.set(0.09, 0.09, 0.09); lamp.position.set(0, 0.62, 0); head.add(lamp);
  const btn = new THREE.Mesh(unit, btnMat); btn.scale.set(0.09, 0.09, 0.04); btn.position.set(0.25, 0.8, -0.16); g.add(btn);
  let on = false, t = 0;
  g.userData = { head, lamp, mats: [lampMat, btnMat], geo: unit,
    setState(q) { on = q === 'cut'; btnMat.color.setHex(on ? 0x4dff7a : 0xff2a1a); },
    /** 每帧：开着时障碍灯一闪一闪、天线转到 aim（世界朝向，弧度；转多少看 k：0 → 1） */
    tick(dt, aimLocal = 0, k = 0) { t += dt; lampMat.color.setHex(on && Math.floor(t * 1.5) % 2 === 0 ? 0xff2a1a : 0x3a0806); head.rotation.y = on ? aimLocal * Math.min(1, k) : 0; head.rotation.x = on ? -0.12 * Math.min(1, k) : 0; return on; } };
  return g;
}
