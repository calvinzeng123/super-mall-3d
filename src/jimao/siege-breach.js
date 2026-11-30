// 丧尸围城：要轰开的障碍——木板封死的门、铁链锁住的栅栏、杂物堵死的门（第十轮，给霰弹枪的活儿）。
//   碰撞：和卷帘一样在导航网格上登记一段真墙（siege-barriers.js 的 barrierWall：门禁墙，gate.open 为假时挡人、队友、丧尸、子弹和视线），
//        轰开那一下才放开，寻路格子按这一层重算。墙按位置缓存在导航网格上，换一局重用。
//   怎么开：霰弹枪贴近了打（shotgun.js 每一枪发 shotgun:blast：从镜头出发、朝准星那条线打中这道障碍——留一圈 blast.margin 的余量，一枪的弹丸锥本来就宽——
//          按离得多远扣血：near 米内 hi，到 far 米掉到 lo，再到 max 米掉到 0）；榴弹（grenade:explode 的 shell）炸在 shell.radius 米内也行，手雷只算 frag 成。
//          步枪、手枪、冲锋枪的子弹不算（打在木板上只溅木屑）；刀不算。
//          消防斧算，但很慢（axe.damage 一下，木板要七八下、铁链十几下，每一下都有响动）：霰弹打光了、榴弹也没了的时候不至于卡死在门口
//          （关卡前面都摆了霰弹，正常玩不会用到斧子）。
//   样子：每扣一截血就掉一块（木板一根根飞出去、铁链和锁先崩开、杂物一件件滚开），轰开那一下剩下的全飞开（栅栏两扇往里甩开），木屑、火星、灰。
//   响动：每一枪、每一斧都有动静；轰开以后由 siege.js 把附近几只引过来（onBreak）。
//   联机：房主说了算。客户端自己打中的只记一笔（net.out：[id, 伤害]），由 coop/rules.js 报给房主，房主核对（人离得不远、一笔有上限）再扣；
//        每道障碍还剩多少血随快照发给大家（list / sync），客户端照着掉木板、到 0 轰开。
// 纯函数（blastDamage、breachRay、blastsToBreak、segPoint）测试直接用；建模、碎片、事件在 createBreaches 里。
import * as THREE from 'three';
import { barrierWall } from './siege-barriers.js';
import { forgetPathfindingFloor } from '../fps/pathfinding.js';
import { Kit, propMats } from './siege-props.js';

/**
 * kinds：三种障碍（名字、血量、多高）；blast：霰弹按距离扣血（见上）；shell / frag：榴弹炸点多远以内算、中心扣多少，手雷按几成算；
 * axe：斧子够得着多远、一下扣多少、得大致朝着它（cos）；noise：一枪 / 一斧的响动（siege.js 的 addNoise）；
 * net：联机客户端报的一笔，离障碍 reach 米以内才认、一笔最多扣 max；debris：碎片躺多久、重力
 */
export const BREACH = Object.freeze({
  kinds: Object.freeze({
    boards: Object.freeze({ name: '木板封死的门', short: '木板', hp: 65, h: 2.2 }),
    chain: Object.freeze({ name: '铁链锁住的栅栏', short: '栅栏', hp: 130, h: 2.4 }),
    junk: Object.freeze({ name: '杂物堵死的门', short: '杂物', hp: 180, h: 1.9 }),
  }),
  blast: Object.freeze({ near: 3, far: 9, max: 12, hi: 70, lo: 30, margin: 0.35 }),
  shell: Object.freeze({ radius: 4.5, damage: 150 }), frag: 0.5,
  axe: Object.freeze({ reach: 2.4, damage: 9, cos: 0.55 }),
  noise: 18, axeNoise: 8,
  net: Object.freeze({ reach: 14, max: 75 }),
  debris: Object.freeze({ life: 9, g: 9.8 }),
});

/** 霰弹从 d 米外打在障碍上扣多少血。纯函数 */
export function blastDamage(d, B = BREACH.blast) {
  if (!(d >= 0) || d > B.max) return 0;
  if (d <= B.near) return B.hi;
  if (d <= B.far) return B.hi + (B.lo - B.hi) * (d - B.near) / (B.far - B.near);
  return B.lo * (B.max - d) / (B.max - B.far);
}
/** 站在 d 米外要几枪才轰得开 kind 这种（打不动返回 Infinity）。纯函数 */
export function blastsToBreak(kind, d, K = BREACH.kinds, B = BREACH.blast) {
  const dmg = blastDamage(d, B), hp = K[kind]?.hp ?? 100;
  return dmg > 0 ? Math.ceil(hp / dmg - 1e-9) : Infinity;
}
/**
 * 一条射线（起点 o、方向 d，都是 { x, y, z }）打不打得中障碍 b（{ x0, z0, x1, z1, y, h }，竖着的一块板）：打得中返回距离（米），打不中 null。
 * margin：板子四周再放宽多少（霰弹的锥宽，准星偏一点也算）。纯函数
 */
export function breachRay(b, o, d, margin = BREACH.blast.margin) {
  const tx = b.x1 - b.x0, tz = b.z1 - b.z0, len = Math.hypot(tx, tz); if (len < 1e-6) return null;
  const nx = -tz / len, nz = tx / len, den = d.x * nx + d.z * nz;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((b.x0 - o.x) * nx + (b.z0 - o.z) * nz) / den; if (t <= 0) return null;
  const hx = o.x + d.x * t, hz = o.z + d.z * t, hy = o.y + d.y * t, along = ((hx - b.x0) * tx + (hz - b.z0) * tz) / len;
  if (along < -margin || along > len + margin || hy < b.y - margin || hy > b.y + b.h + margin) return null;
  return t * Math.hypot(d.x, d.y, d.z);
}
/** (x, z) 离线段 b 最近的那一点和距离。纯函数 */
export function segPoint(b, x, z) {
  const tx = b.x1 - b.x0, tz = b.z1 - b.z0, l2 = tx * tx + tz * tz || 1, k = Math.max(0, Math.min(1, ((x - b.x0) * tx + (z - b.z0) * tz) / l2)), px = b.x0 + tx * k, pz = b.z0 + tz * k;
  return { x: px, z: pz, d: Math.hypot(x - px, z - pz) };
}

// ---- 建模：每一块都是一个零件，按「掉了几成血」的门槛一块块掉 ----
const C = Object.freeze({ pine: 0x9a7650, oak: 0x7c5a38, dark: 0x5a3f27, steel: 0x6b7077, rust: 0x7a4a2e, chain: 0x9aa0a8, lock: 0xb08a3a, crate: 0x8a6a44, red: 0x9c2b22, blue: 0x2f5d8a, card: 0xb8986a });
/** 一个零件：Kit 合并成每材质一个网格，挂在一个组上（碎片飞的时候整组飞） */
function part(build) {
  const k = new Kit(!!propMats().map); build(k);
  const g = new THREE.Group(), M = propMats();
  for (const [key, geo] of Object.entries(k.geometries())) { const m = new THREE.Mesh(geo, M[key]); m.castShadow = true; m.receiveShadow = true; g.add(m); }
  return g;
}
const rnd = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
/**
 * 搭一道障碍（局部坐标：线段沿 x 从 −len/2 到 len/2，+z 是人过来的那一面，底在 y = 0）。
 * 返回 { group, parts: [{ g, at（掉到这几成血时飞出去）, kind: 'fly' | 'swing', pivot?, dir? }] }。纯建模（不碰场景）
 */
export function buildBreach(kind, len, h, seed = 7) {
  const r = rnd(seed), group = new THREE.Group(), parts = [];
  const add = (g, at, extra = {}) => { group.add(g); parts.push({ g, at, kind: 'fly', ...extra }); return g; };
  if (kind === 'boards') {
    // 门洞里横七竖八钉的木板：五根横的（高低错开、斜一点）、两根交叉的，钉子头一排排；最下面一根最后才掉
    const L = len + 0.36, ys = [0.32, 0.7, 1.08, 1.46, 1.84].slice(0, Math.max(3, Math.floor(h / 0.4)));
    ys.forEach((y, i) => {
      const w = 0.15 + r() * 0.07, tilt = (r() - 0.5) * 0.16, col = [C.pine, C.oak, C.dark][i % 3];
      add(part((k) => {
        k.box('paint', L, w, 0.035, { color: col, region: i % 2 ? 'wood' : 'woodDark', r: [0, 0, tilt] });
        for (const s of [-1, 1]) for (const dy of [-0.04, 0.04]) k.box('metal', 0.018, 0.018, 0.012, { color: 0x2a2a2a, p: [s * (len / 2 + 0.08), dy, 0.022] });
      }), 0, { y, z: 0.05 + i * 0.004 });
    });
    for (const s of [-1, 1]) {
      const dl = Math.hypot(len, h * 0.78), ang = Math.atan2(h * 0.78, len) * s;
      add(part((k) => k.box('paint', dl + 0.1, 0.13, 0.03, { color: C.oak, region: 'wood', r: [0, 0, ang] })), 0, { y: h * 0.48, z: 0.1 + (s > 0 ? 0.03 : 0) });
    }
    // 门洞后面压着的一块旧门板（暗的，轰开时一起飞）
    add(part((k) => k.box('paint', len - 0.04, h - 0.08, 0.04, { color: 0x3b2f26, region: 'door' })), 0, { y: (h - 0.08) / 2, z: -0.06 });
  } else if (kind === 'chain') {
    // 两扇钢栅栏门：方管边框、竖钢条（每 0.14 米一根）、中间一道横档；两扇在正中用铁链缠几圈、挂一把大挂锁。
    // 先崩的是铁链和锁（第一枪），之后钢条一根根被打弯掉下来；轰开时两扇门往里甩开（swing）
    const half = len / 2, bars = Math.max(4, Math.floor((half - 0.1) / 0.14));
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.position.set(side * half, 0, 0);
      const leaf = part((k) => {
        const cx = -side * half / 2; // 门扇中心（相对铰链）
        for (const y of [0.12, h - 0.05, h * 0.5]) k.box('metal', half - 0.04, 0.06, 0.05, { color: C.steel, region: 'metal', p: [cx, y, 0] });
        for (const x of [-side * 0.03, -side * (half - 0.05)]) k.box('metal', 0.06, h - 0.05, 0.05, { color: C.steel, region: 'metal', p: [x, h / 2, 0] });
        for (let i = 1; i < bars; i++) { const x = -side * (0.04 + (half - 0.08) * i / bars); k.box('metal', 0.022, h - 0.2, 0.022, { color: i % 4 ? C.steel : C.rust, region: 'metal', p: [x, h / 2, 0] }); }
        k.box('paint', half * 0.5, 0.32, 0.01, { color: 0xd8c040, region: 'hazard', p: [cx, 1.25, 0.035] }); // 黄黑警示牌
      });
      pivot.add(leaf); group.add(pivot);
      parts.push({ g: pivot, at: 1, kind: 'swing', side });
    }
    add(part((k) => {
      for (let i = 0; i < 9; i++) { const a = i * 0.7; k.torus('metal', 0.045, 0.012, 6, 10, Math.PI * 2, { color: C.chain, region: 'metal', p: [0.0 + Math.sin(a) * 0.06, 1.02 + i * 0.055, 0.05 + Math.cos(a) * 0.03], r: [i % 2 ? Math.PI / 2 : 0, 0.3 * i, 0] }); }
    }), 0.05, { y: 0, z: 0 });
    add(part((k) => { k.box('metal', 0.12, 0.14, 0.05, { color: C.lock, region: 'metal', p: [0, 0, 0] }); k.torus('metal', 0.04, 0.01, 6, 12, Math.PI, { color: 0xb9bcc0, region: 'metal', p: [0, 0.07, 0] }); }), 0.05, { y: 0.98, z: 0.09 });
    // 钢条被轰弯掉下来的几根（挂在门前面的几截，看得出挨了几枪）
    for (let i = 0; i < 4; i++) { const x = (r() - 0.5) * (len - 0.6); add(part((k) => k.box('metal', 0.022, 1.0 + r() * 0.6, 0.022, { color: C.steel, region: 'metal', r: [0, 0, (r() - 0.5) * 0.4] })), 0.3 + i * 0.16, { x, y: 1.1, z: 0.07 }); }
  } else {
    // 杂物：纸箱、木箱、一张翻倒的桌子、床垫、椅子，从地上一直码到一人多高；一件件被轰开滚走
    const items = [];
    const n = Math.max(5, Math.round(len * 2.4));
    for (let i = 0; i < n; i++) {
      const w = 0.45 + r() * 0.45, hh = 0.35 + r() * 0.4, d = 0.4 + r() * 0.35, x = (r() - 0.5) * (len - w * 0.6), row = i % 3;
      const y = row * 0.55 + hh / 2, col = [C.card, C.crate, C.red, C.blue][Math.floor(r() * 4)], reg = col === C.card ? 'cardboard' : col === C.crate ? 'wood' : 'paint';
      items.push({ x, y, w, hh, d, col, reg, rot: (r() - 0.5) * 0.5 });
    }
    items.sort((a, b) => b.y - a.y); // 上面的先掉
    items.forEach((q, i) => add(part((k) => k.box('paint', q.w, q.hh, q.d, { color: q.col, region: q.reg, r: [0, q.rot, (r() - 0.5) * 0.15] })), (i + 1) / (items.length + 1), { x: q.x, y: q.y, z: 0.05 }));
    add(part((k) => { k.box('paint', len * 0.8, 0.05, 0.75, { color: C.oak, region: 'wood' }); for (const s of [-1, 1]) for (const t of [-1, 1]) k.box('paint', 0.05, 0.7, 0.05, { color: C.dark, region: 'woodDark', p: [s * len * 0.36, 0.37, t * 0.3] }); }), 1, { y: h - 0.75, z: -0.05, rx: Math.PI / 2 - 0.2 });
    add(part((k) => k.box('paint', len * 0.9, 1.6, 0.2, { color: 0xc9bfac, region: 'mattress' })), 0.92, { y: 0.85, z: -0.25 });
  }
  for (const p of parts) if (p.kind === 'fly') { p.g.position.set(p.x || 0, p.y || 0, p.z || 0); if (p.rx) p.g.rotation.x = p.rx; }
  // 门槛不能都一样：fly 零件按 at 排开（0 的那几个按顺序摊到 0–0.85 之间），最后一刻剩下的全飞
  const zero = parts.filter((p) => p.kind === 'fly' && p.at === 0);
  zero.forEach((p, i) => { p.at = zero.length > 1 ? (i / (zero.length - 1)) * 0.85 : 0.5; });
  if (kind === 'boards') zero.forEach((p, i) => { p.at = [0.05, 0.4, 0.75, 0.55, 0.2, 0.3, 0.65, 1.0][i % 8]; });
  return { group, parts };
}

/**
 * 挂到游戏上。client()：联机客户端（打中的只报给房主）。返回 { add(spec), list, get(id), hit(id, dmg), smash(id, snap), update(dt), reset(), state(), sync(v), net, dispose() }。
 * spec：{ id, kind, floor, x0, z0, x1, z1, y, extra（同一道还要挡的别的楼层）, face（人过来那一边的一点 { x, z }）, seed }
 * 返回的那一道：{ id, kind, hp, max, broken, gates, group, onBreak（轰开以后调：(b, how)）, onBlast（每扣一次血调：(b, dmg, how)）}
 */
export function createBreaches(G, { nav, scene, client = () => false, B = BREACH } = {}) {
  const root = new THREE.Group(); root.name = '丧尸围城 · 要轰开的障碍'; scene?.add(root);
  const list = [], flying = [], floors = new Set(), net = { out: [] };
  const replan = (f) => { G?.physics?.pathfinder?.forget?.(f); forgetPathfindingFloor(nav, f); };
  const v = new THREE.Vector3();

  function add(spec) {
    const K = B.kinds[spec.kind] || B.kinds.boards, len = Math.hypot(spec.x1 - spec.x0, spec.z1 - spec.z0); if (len < 0.3) return null;
    const gates = [spec.floor, ...(spec.extra || [])].map((f) => barrierWall(nav, f, spec)).filter(Boolean);
    for (const g of gates) g.open = false;
    const { group, parts } = buildBreach(spec.kind, len, K.h, spec.seed || 7);
    group.name = `${K.name} · ${spec.id}`;
    group.position.set((spec.x0 + spec.x1) / 2, spec.y, (spec.z0 + spec.z1) / 2); group.rotation.y = -Math.atan2(spec.z1 - spec.z0, spec.x1 - spec.x0);
    // 人过来的那一面是局部 +z：face 在线段的哪一边，不对就整个转过来
    if (spec.face) { const nx = -(spec.z1 - spec.z0) / len, nz = (spec.x1 - spec.x0) / len, s = (spec.face.x - group.position.x) * nx + (spec.face.z - group.position.z) * nz; if (s < 0) group.rotation.y += Math.PI; }
    root.add(group);
    for (const f of [spec.floor, ...(spec.extra || [])]) { floors.add(f); replan(f); }
    const b = { id: spec.id, kind: spec.kind, name: K.name, floor: spec.floor, floors: [spec.floor, ...(spec.extra || [])], x0: spec.x0, z0: spec.z0, x1: spec.x1, z1: spec.z1, y: spec.y, h: K.h, len, hp: K.hp, max: K.hp, broken: false, gates, group, parts, onBreak: null, onBlast: null, face: spec.face || null,
      center: new THREE.Vector3(group.position.x, spec.y + K.h / 2, group.position.z) };
    list.push(b);
    return b;
  }
  const get = (id) => list.find((b) => b.id === id) || null;
  /** 按剩下的血把该掉的零件扔出去（dir：从哪边打过来的，碎片往那边飞） */
  function chip(b, dir = null, all = false) {
    const lost = 1 - Math.max(0, b.hp) / b.max;
    for (const p of b.parts) {
      if (p.gone || (!all && p.at > lost + 1e-6)) continue;
      p.gone = true;
      if (p.kind === 'swing') { flying.push({ swing: p, t: 0, b }); continue; }
      p.g.updateWorldMatrix(true, false);
      const w = p.g.getWorldPosition(new THREE.Vector3()), q = p.g.getWorldQuaternion(new THREE.Quaternion());
      p.g.removeFromParent(); p.g.position.copy(w); p.g.quaternion.copy(q); root.add(p.g);
      const away = dir ? new THREE.Vector3(dir.x, 0, dir.z).normalize() : new THREE.Vector3(Math.sin(b.group.rotation.y + Math.PI), 0, Math.cos(b.group.rotation.y + Math.PI));
      const speed = 2.5 + Math.random() * 3.5;
      flying.push({ g: p.g, vel: new THREE.Vector3(away.x * speed + (Math.random() - 0.5) * 1.5, 1.2 + Math.random() * 2.2, away.z * speed + (Math.random() - 0.5) * 1.5), spin: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 9), t: 0, y0: b.y });
    }
  }
  function dust(b, at, metal) {
    for (let i = 0; i < 4; i++) G?.fx?.smoke?.(v.set(at.x + (Math.random() - 0.5) * 0.6, at.y + (Math.random() - 0.3) * 0.8, at.z + (Math.random() - 0.5) * 0.6).clone(), { size: 0.35, life: 0.8, color: metal ? 0x8c8f94 : 0xb89a72, rise: 0.4 });
  }
  /** 扣血（房主 / 单人）。how：'shotgun' / 'shell' / 'axe' / 'net'。返回扣了多少 */
  function damage(b, dmg, how, dir = null, at = null) {
    if (!b || b.broken || !(dmg > 0)) return 0;
    b.hp = Math.max(0, b.hp - dmg);
    chip(b, dir);
    dust(b, at || b.center, b.kind === 'chain');
    G?.audio?.play?.(b.kind === 'chain' ? 'impact_metal' : 'impact_wood', { pos: b.center, gain: 1, pitch: 0.7 + Math.random() * 0.15 });
    try { b.onBlast?.(b, dmg, how); } catch (e) { console.error('[丧尸围城] 障碍挨打回调出错', e); }
    if (b.hp <= 0) smash(b, false, dir, how);
    return dmg;
  }
  /** 轰开：墙放开、剩下的全飞开、栅栏甩开。snap：读档 / 跳步，一下子到位（不响、不飞碎片，直接收掉） */
  function smash(b, snap = false, dir = null, how = 'net') {
    if (typeof b === 'string') b = get(b);
    if (!b || b.broken) return;
    b.broken = true; b.hp = 0;
    for (const g of b.gates) g.open = true;
    for (const f of b.floors) replan(f);
    if (snap) { for (const p of b.parts) { p.gone = true; if (p.kind === 'swing') p.g.rotation.y = -p.side * 1.7; else p.g.removeFromParent(); } }
    else {
      chip(b, dir, true);
      G?.audio?.play?.('explosion', { pos: b.center, gain: 0.35, pitch: 1.6 }); G?.audio?.play?.(b.kind === 'chain' ? 'land' : 'reload_bolt', { pos: b.center, gain: 1, pitch: 0.5 });
      for (let i = 0; i < 3; i++) dust(b, b.center, b.kind === 'chain');
      G?.player?.addShake?.(0.12);
    }
    try { b.onBreak?.(b, snap ? 'snap' : how); } catch (e) { console.error('[丧尸围城] 障碍轰开回调出错', e); }
  }
  /** 本机打出来的一下：单人 / 房主直接扣；客户端报给房主（本机先扬一点木屑，看着打中了） */
  function local(b, dmg, how, dir, at) {
    if (!client()) return damage(b, dmg, how, dir, at);
    if (net.out.length < 8) net.out.push([b.id, Math.round(Math.min(dmg, B.net.max))]);
    dust(b, at || b.center, b.kind === 'chain');
    return 0;
  }
  /** 房主：客户端报上来的一笔（who：报的那个人的位置）。离得太远、扣得太多的不认 */
  function hit(id, dmg, who = null) {
    const b = get(id); if (!b || b.broken || !Number.isFinite(dmg)) return 0;
    if (who && segPoint(b, who.x, who.z).d > B.net.reach) return 0;
    return damage(b, Math.max(0, Math.min(dmg, B.net.max)), 'net');
  }

  // 子弹、弹丸打在障碍上的弹孔：原游戏按命中点在「墙」上贴弹孔，门轰开以后那一片弹孔就悬在半空。打在关着的障碍上的命中不往下传（木屑、火星由 dust 自己出）
  const emit0 = G?.events?.emit;
  if (emit0 && !G.events.__breach) {
    G.events.__breach = true;
    G.events.emit = function (n, e) {
      if (n === 'impact' && e?.point && !e.enemy && list.some((b) => !b.broken && Math.abs(e.point.y - b.y - b.h / 2) < b.h / 2 + 0.3 && segPoint(b, e.point.x, e.point.z).d < 0.12)) return undefined;
      return emit0.call(this, n, e);
    };
  }

  // ---- 听枪声、炸点、斧子 ----
  const on = G?.events?.on?.bind(G.events);
  on?.('shotgun:blast', (ev) => {
    if (!ev?.origin || !ev?.dir || ev.local === false) return;
    let best = null, bt = Infinity;
    for (const b of list) { if (b.broken || Math.abs(ev.origin.y - (b.y + 1.5)) > 2.5) continue; const t = breachRay(b, ev.origin, ev.dir); if (t != null && t < bt) { bt = t; best = b; } }
    if (!best) return;
    // 隔着墙的不算：准星那条线在障碍前面半米多就打到了别的东西（障碍自己那段墙关着，也挡射线，打到它算数）
    const pre = G?.physics?.raycast?.(ev.origin, ev.dir, bt + 0.5); if (pre && pre.dist < bt - 0.5) return;
    const hitAt = new THREE.Vector3().copy(ev.origin).addScaledVector(ev.dir, bt);
    const d = blastDamage(bt); if (d > 0) local(best, d, 'shotgun', ev.dir, hitAt);
  });
  on?.('grenade:explode', (ev) => {
    if (!ev?.pos || client()) return; // 客户端那颗只是画的（伤害在房主那份算）
    const k = ev.kind === 'shell' ? 1 : ev.kind === 'frag' ? B.frag : 0; if (!k) return;
    for (const b of list) {
      if (b.broken || Math.abs(ev.pos.y - (b.y + 1)) > 2.5) continue;
      const d = segPoint(b, ev.pos.x, ev.pos.z).d; if (d > B.shell.radius) continue;
      damage(b, B.shell.damage * k * (1 - 0.6 * d / B.shell.radius), 'shell', new THREE.Vector3(b.center.x - ev.pos.x, 0, b.center.z - ev.pos.z), b.center);
    }
  });
  on?.('weapon:melee', () => {
    if (G?.weapon?.melee !== 'axe' || !G.player?.pos) return;
    const p = G.player.pos, yaw = G.player.yaw || 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (const b of list) {
      if (b.broken || Math.abs(p.y - b.y) > 1.5) continue;
      const q = segPoint(b, p.x, p.z); if (q.d > B.axe.reach) continue;
      const dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz) || 1; if ((dx * fx + dz * fz) / l < B.axe.cos && q.d > 0.6) continue;
      local(b, B.axe.damage, 'axe', new THREE.Vector3(fx, 0, fz), new THREE.Vector3(q.x, p.y + 1.2, q.z));
      break;
    }
  });

  function update(dt) {
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i]; f.t += dt;
      if (f.swing) { const k = Math.min(1, f.t / 0.45), e = 1 - (1 - k) ** 3, p = f.swing; p.g.rotation.y = -p.side * 1.7 * e + Math.sin(Math.min(1, f.t / 1.2) * Math.PI * 3) * 0.06 * (1 - k); if (f.t > 1.3) flying.splice(i, 1); continue; }
      if (f.t < B.debris.life) {
        f.vel.y -= B.debris.g * dt; f.g.position.addScaledVector(f.vel, dt);
        if (f.g.position.y < f.y0 + 0.04) { f.g.position.y = f.y0 + 0.04; f.vel.y = Math.abs(f.vel.y) * 0.25; f.vel.x *= 0.6; f.vel.z *= 0.6; f.spin.multiplyScalar(0.5); }
        f.g.rotation.x += f.spin.x * dt; f.g.rotation.y += f.spin.y * dt; f.g.rotation.z += f.spin.z * dt;
      } else { f.g.removeFromParent(); flying.splice(i, 1); }
    }
  }
  function reset() {
    for (const b of list.splice(0)) { for (const g of b.gates) g.open = true; b.group.removeFromParent(); for (const p of b.parts) p.g.removeFromParent(); }
    for (const f of flying.splice(0)) f.g?.removeFromParent();
    for (const f of floors) replan(f); floors.clear(); net.out.length = 0;
  }
  return {
    root, list, add, get, hit, smash, update, reset, net,
    /** 打中算不算（测试、调试）：本机打出来的一下 */
    blast: (id, dmg, how = 'shotgun') => local(get(id), dmg, how),
    /** 房主发给大家的：每道还剩多少血 [[id, hp]] */
    state: () => list.map((b) => [b.id, Math.round(b.hp)]),
    /** 客户端照房主的：掉血就掉零件，到 0 轰开 */
    sync(v2) {
      if (!Array.isArray(v2)) return;
      for (const e of v2) { if (!Array.isArray(e)) continue; const b = get(e[0]); if (!b || b.broken || !Number.isFinite(e[1])) continue; if (e[1] < b.hp) { b.hp = Math.max(0, e[1]); chip(b); if (b.hp <= 0) smash(b, false); } }
    },
    dispose() { reset(); root.removeFromParent(); },
  };
}
