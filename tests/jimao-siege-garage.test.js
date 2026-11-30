// 第十轮：地下车库段（src/jimao/siege-garage.js）和要轰开的障碍（siege-breach.js）。
// 一层守点之后：保安室后面的楼梯下到车库 → 巡逻车后备箱里拿霰弹枪（警报、尸群、安全点）→ 轰开去那栋楼路上的门 → 合闸。两栋楼各一道门。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildPlayableLayout } from '../src/layout/playable.js';
import { buildNav, landAt, clear, step } from '../src/layout/nav.js';
import { createMapPhysics } from '../src/jimao/physics.js';
import { stairRuns } from '../src/jimao/stairs.js';
import { createSiege, siegePlan, TOWERS, stairLanding, LOOT, SIEGE } from '../src/jimao/siege.js';
import { addZombies, ZOMBIE } from '../src/jimao/zombie.js';
import { createPathfinder } from '../src/jimao/pathfinder.js';
import { GARAGE, garageStages, carPoly, patrolCarModel } from '../src/jimao/siege-garage.js';
import { BREACH, blastDamage, blastsToBreak, breachRay, segPoint, buildBreach, createBreaches } from '../src/jimao/siege-breach.js';
import { releaseBarrierWalls } from '../src/jimao/siege-barriers.js';
import { tapStage } from '../src/jimao/pickup.js';
import { MALLROOF, roofStages, skylightPoly, antennaModel } from '../src/jimao/siege-mallroof.js';
import { pointInPoly } from '../src/layout/geom.js';

const L = buildPlayableLayout({ mode: 'arcade' }), nav = buildNav(L, { gates: 'open' }), runs = stairRuns(nav);
const seq = (seed) => { let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 5; i++) r(); return r; };
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} ≈ ${b}`);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** 和 jimao-siege-barriers.test.js 一样的小世界：真地图、真导航、真关卡，丧尸池子 */
function world(seed, tower = null) {
  const physics = createMapPhysics(nav), scene = new THREE.Scene(), handlers = {};
  const ctx = { rng: seq(11), list: [], retire(m) { m._deactivate(); const i = ctx.list.indexOf(m); if (i >= 0) ctx.list.splice(i, 1); }, releaseToken() {} };
  const enemies = { debug: { ctx }, list: ctx.list, spawn(type, pos, opts) { const z = ctx.pools[type].find((q) => !q.active); if (!z) return null; z._activate(pos, opts); ctx.list.push(z); return z; } };
  const msgs = [], grants = [];
  const player = { pos: V(-166, 0, -90), vel: V(0, 0, 0), alive: true, health: 100, yaw: 0, damage() {}, addShake() {} };
  const G = { scene, physics, player, enemies, time: { frame: 0 }, events: { emit(n, e) { for (const h of handlers[n] || []) h(e); }, on(n, h) { (handlers[n] ||= []).push(h); } }, fx: { smoke() {}, explosion() {} } };
  const zombies = addZombies(G, enemies, { count: ZOMBIE.pool });
  const heli = { root: new THREE.Group(), poses: [], setPose() {}, reset() {}, moveTo() {} };
  const director = { state: { mission: null, restore: false, checkpoint: null }, vehicles: { heli }, riding: false, openExtraction() {}, deadActions() {} };
  Object.assign(G, { game: { state: 'playing', run: { relays: [] }, refreshObjective() {}, debugCut() { const r = G.game.run.relays.find((q) => !q.cut); if (r) r.cut = true; } }, hud: { message: (t) => msgs.push(t), radio: (t) => msgs.push('R:' + t) }, rifle: { ammo: 30, reserve: 150 },
    weapon: { locked: [], melee: 'axe', owns: {}, select() {}, lock(l) { this.locked = l; }, unlock() { return true; }, setMelee(k) { this.melee = k; return true; }, grant(k) { grants.push(k); this.owns[k] = true; return true; } } });
  physics.stateOf = (p) => landAt(nav, p.x, p.z, p.y + 0.6); physics.forget = () => {};
  const store = new Map([['jimao-siege', '1']]);
  const siege = createSiege(G, { layout: L, nav, scene, zombies, director, runs, rng: seq(seed), tower, storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } });
  const m = siege.mission(seq(seed)); director.state.mission = m;
  m.objectives.forEach((o) => { o.object = o.model(); o.pos = V(o.site.x, o.site.y, o.site.z); });
  G.game.run.relays = m.objectives.map((o) => ({ o, cut: false, t: 0 }));
  siege.reset();
  const cut = (n) => { for (let i = 0; i < n; i++) G.game.run.relays.find((r) => !r.cut).cut = true; };
  const run = (secs, keep = false) => { for (let t = 0; t < secs - 1e-9; t += 1 / 30) { G.time.frame++; if (!keep) for (const z of zombies.pool) if (z.active) z._deactivate(); siege.update(1 / 30); } };
  return { G, siege, m, plan: m.plan, cut, run, msgs, grants, physics, zombies, director, handlers };
}
/** 丧尸和队友用的寻路（分帧的那个，一口气算完；每次新建一个，不吃上一次按墙算的缓存）：走得到返回路线，走不到 null */
function route(a, b) { const pf = createPathfinder(nav); let p; pf.request({ ...a, slope: null }, { ...b, slope: null }, (r) => { p = r; }, {}); for (let i = 0; i < 6000 && p === undefined; i++) pf.update(50); return p || null; }
const at = (st) => ({ floor: st.floor, x: st.site.x, y: st.site.y, z: st.site.z });

test('霰弹轰门：按距离扣血（3 米内 70、9 米 30、12 米外 0）；木板贴着一枪、铁链两三枪、杂物三枪；准星对着障碍（放宽一圈）才算', () => {
  assert.equal(blastDamage(1), 70); assert.equal(blastDamage(3), 70); near(blastDamage(6), 50, 1e-9, '6 米'); near(blastDamage(9), 30, 1e-9, '9 米'); assert.equal(blastDamage(12.5), 0);
  assert.equal(blastsToBreak('boards', 2), 1); assert.equal(blastsToBreak('boards', 7), 2);
  assert.equal(blastsToBreak('chain', 2), 2); assert.equal(blastsToBreak('chain', 5), 3);
  assert.equal(blastsToBreak('junk', 2.5), 3); assert.equal(blastsToBreak('junk', 13), Infinity);
  for (const k of Object.keys(BREACH.kinds)) assert.ok(blastsToBreak(k, 2) >= 1 && blastsToBreak(k, 2) <= 3, `${k} 贴着打 1–3 枪`);
  const b = { x0: 0, z0: 0, x1: 2, z1: 0, y: 0, h: 2.2 };
  near(breachRay(b, V(1, 1.5, 3), V(0, 0, -1)), 3, 1e-9, '正对着');
  assert.equal(breachRay(b, V(1, 1.5, 3), V(0, 0, 1)), null, '背对着');
  assert.ok(breachRay(b, V(2.2, 1.5, 3), V(0, 0, -1)) != null, '边上放宽一圈'); assert.equal(breachRay(b, V(3, 1.5, 3), V(0, 0, -1)), null, '偏太多');
  assert.equal(breachRay(b, V(1, 3.2, 3), V(0, 0, -1)), null, '高过门洞');
  near(segPoint(b, 1, 2).d, 2, 1e-9, '离线段'); near(segPoint(b, 3, 0).d, 1, 1e-9, '离端点');
  // 模型：每一种都有零件，掉的门槛在 0–1 之间；栅栏两扇是甩开的
  for (const k of Object.keys(BREACH.kinds)) { const m = buildBreach(k, k === 'chain' ? 8 : 1.8, BREACH.kinds[k].h); assert.ok(m.parts.length >= 5, k); for (const p of m.parts) assert.ok(p.at >= 0 && p.at <= 1, `${k} ${p.at}`); }
  assert.equal(buildBreach('chain', 8, 2.4).parts.filter((p) => p.kind === 'swing').length, 2);
});

test('障碍本身：关着挡人、挡子弹；霰弹一枪掉一截（零件飞出去），轰开放开导航；步枪子弹、刀不算，斧子慢慢劈也开；榴弹炸开；联机客户端只报给房主，房主核对后扣、快照照着轰开', () => {
  const F = 'P1-B1', y = nav.floors.get(F).y, physics = createMapPhysics(nav), handlers = {};
  const G = { physics, player: { pos: V(-140, y, -150), yaw: 0, addShake() {} }, weapon: { melee: 'axe' }, events: { emit(n, e) { for (const h of handlers[n] || []) h(e); }, on(n, h) { (handlers[n] ||= []).push(h); } } };
  const spec = { id: 't', kind: 'chain', floor: F, x0: -141.5, z0: -152, x1: -138.5, z1: -152, y, face: { x: -140, z: -150 } };
  const br = createBreaches(G, { nav, scene: new THREE.Scene() }), b = br.add(spec), hits = [];
  b.onBreak = (q, how) => hits.push(how);
  const cross = () => { let s = landAt(nav, -140, -150.5, y + 0.6); for (let i = 0; i < 40; i++) s = step(nav, s, 0, -0.08, 1 / 30); return s.z < -152; };
  assert.equal(cross(), false, '关着走不过去'); assert.ok(physics.raycast(V(-140, y + 1.2, -150), V(0, 0, -1), 5).dist < 2.05, '挡子弹');
  assert.ok(route({ floor: F, x: -140, y, z: -150 }, { floor: F, x: -140, y, z: -154 }).length > 2, '寻路绕过去（这一段墙不长）');
  // 步枪、刀：不算
  G.events.emit('weapon:fire', { origin: V(-140, y + 1.6, -150), dir: V(0, 0, -1), kind: 'rifle' }); assert.equal(b.hp, b.max);
  // 霰弹：2 米外一枪 70，零件掉了几个
  const shot = (x, z) => G.events.emit('shotgun:blast', { origin: V(x, y + 1.6, z), dir: new THREE.Vector3(0, -0.2, -1).normalize(), local: true });
  shot(-140, -150); near(b.hp, b.max - 70, 1e-6, '一枪'); assert.ok(b.parts.some((p) => p.gone) && b.parts.some((p) => !p.gone), '掉了几块、还剩几块'); assert.equal(b.broken, false);
  shot(-140, -140); near(b.hp, b.max - 70, 1e-6, '12 米外不算');
  // 斧子：朝着它、够得着才算，一下 9
  G.player.pos.set(-140, y, -150.4); G.player.yaw = Math.PI; G.events.emit('weapon:melee', {}); near(b.hp, b.max - 70, 1e-6, '背对着不算');
  G.player.yaw = 0; G.events.emit('weapon:melee', {}); near(b.hp, b.max - 70 - BREACH.axe.damage, 1e-6, '斧子一下');
  G.weapon.melee = 'knife'; G.events.emit('weapon:melee', {}); near(b.hp, b.max - 70 - BREACH.axe.damage, 1e-6, '刀不算');
  shot(-140, -150); assert.equal(b.broken, true); assert.deepEqual(hits, ['shotgun']);
  assert.equal(cross(), true, '轰开了走得过去'); assert.ok((physics.raycast(V(-140, y + 1.2, -150), V(0, 0, -1), 5)?.dist ?? 9) > 2.5, '不再挡子弹');
  for (let i = 0; i < 60; i++) br.update(1 / 30);
  // 榴弹：炸点 2 米内一发就开
  br.reset(); assert.equal(cross(), true, 'reset 放开');
  const c = br.add(spec); G.events.emit('grenade:explode', { pos: V(-140, y + 0.3, -151), kind: 'shell' }); assert.equal(c.broken, true, '榴弹');
  const d = br.add({ ...spec, id: 'u', x0: -141.5 + 0.01 }); G.events.emit('grenade:explode', { pos: V(-140, y + 0.3, -151), kind: 'frag' }); assert.ok(d.hp < d.max && !d.broken, '手雷只算一半');
  br.reset();
  // 联机：客户端打中的只记一笔，不扣；房主 hit（人在 14 米内、一笔最多 75）扣；客户端照房主的 state 轰开
  const hostG = { ...G, events: { on() {}, emit() {} } }, host = createBreaches(hostG, { nav, scene: new THREE.Scene() });
  const cl = createBreaches(G, { nav, scene: new THREE.Scene(), client: () => true });
  const hb = host.add(spec), cb = cl.add(spec);
  shot(-140, -150); assert.equal(cb.hp, cb.max, '客户端自己不扣'); assert.deepEqual(cl.net.out, [['t', 70]]);
  assert.equal(host.hit('t', 70, { x: -140, z: -120 }), 0, '离得太远不认'); assert.equal(host.hit('t', 500, { x: -140, z: -150 }), BREACH.net.max, '一笔有上限');
  cl.sync(host.state()); near(cb.hp, hb.hp, 1e-6, '客户端照着掉血');
  host.hit('t', 70, { x: -140, z: -150 }); assert.equal(hb.broken, true); cl.sync(host.state()); assert.equal(cb.broken, true, '客户端跟着轰开');
  host.reset(); cl.reset(); releaseBarrierWalls(nav);
});

test('抽一局（两栋楼、很多种子）：守点之后是巡逻车、轰门，再合闸；巡逻车停在楼梯口外的车道上，车尾站得住、车身四角都在车库地面上；门在去那栋楼的路上', () => {
  for (const T of [TOWERS.A, TOWERS.T1]) for (const seed of [1, 2, 3, 7, 21, 99, 1234, 4321, 777, 2024, 31337, 5]) {
    const plan = siegePlan(seq(seed), L, nav, runs, T), at = plan.stageOf, ks = plan.stages.map((s) => s.kind);
    assert.deepEqual(ks.slice(at('holdout'), at('power') + 1), ['holdout', 'antenna', 'patrol', 'breach', 'switch'], `${T.id} ${seed}`);
    assert.equal(plan.powerStage, at('holdout') + 4); for (const g of plan.gates) assert.equal(plan.stages[g.stage].kind, 'gate', '三道关的步数跟着挪');
    const car = plan.garage.car, pst = plan.stages[at('patrol')], bst = plan.stages[at('breach0')];
    assert.equal(pst.floor, GARAGE.floor); assert.ok(tapStage(pst), '开后备箱点一下'); assert.equal(pst.save, '地下车库');
    for (const [x, z] of carPoly(car, car.yaw, -0.35)) { const q = landAt(nav, x, z, -8.4 + 0.6); assert.ok(q && q.floor === GARAGE.floor && clear(nav, q), `车身 ${x.toFixed(1)},${z.toFixed(1)}`); }
    const q = landAt(nav, pst.site.x, pst.site.z, pst.site.y + 0.6); assert.ok(q && q.floor === pst.floor && clear(nav, q), '车尾站得住');
    // 车尾朝着人下来的楼梯口
    const stop = nav.links.find((l) => l.id === GARAGE.stair).stops.find((s) => s.floor === GARAGE.floor);
    assert.ok(Math.hypot(pst.site.x - stop.x, pst.site.z - stop.z) < Math.hypot(car.x - stop.x, car.z - stop.z), '车尾对着楼梯口');
    assert.equal(plan.breaches[0].kind, T.id === 'A' ? 'chain' : 'boards'); assert.equal(bst.breach, plan.breaches[0].id);
    const r = landAt(nav, bst.site.x, bst.site.z, bst.site.y + 0.6); assert.ok(r && r.floor === bst.floor && clear(nav, r), '轰门站的地方');
    assert.ok(segPoint(plan.breaches[0], bst.site.x, bst.site.z).d < 4.5, '站在门跟前');
    assert.ok(/霰弹/.test(bst.text) && /后备箱/.test(pst.text));
  }
  // 抽到的和以前一样（车库放在最后才抽）：三道关的楼层、商场段的店都不变
  const old = siegePlan(seq(7), L, nav, runs, TOWERS.A), g = garageStages(nav, seq(3), TOWERS.A);
  assert.equal(g.stages.length, 2); assert.equal(old.gates.length, 3);
});

for (const T of [TOWERS.A, TOWERS.T1]) test(`走得通（${T.name}，游戏里的卷帘都落着）：一层守点 → 楼梯下车库到巡逻车 → 门跟前；门关着到不了合闸那儿（绕不过去）、轰开就到；守点没完之前那部楼梯不让下`, () => {
  const w = world(7, T.id), { plan, siege } = w, st = (id) => plan.stages[plan.stageOf(id)];
  try {
    assert.ok(stairLanding('P1-W-ST-B1-B1M-landing-1') && stairLanding('P1-W-ST-B1M-1F-landing-1') && !stairLanding('P1-W-ST-B2-B1-landing-1') && !stairLanding('P1-W-STL-B1-B1M-landing-1'));
    const hold = route(at(st('antenna')), at(st('patrol'))); assert.ok(hold, '楼顶天线 → 一路下到车库的巡逻车');
    assert.ok(hold.some((q) => stairLanding(q.floor)), '走的是保安室后面那部楼梯');
    assert.ok(route(at(st('patrol')), at(st('breach0'))), '巡逻车 → 门跟前（车身挡着也绕得过去）');
    assert.equal(route(at(st('breach0')), at(st('power'))), null, '门关着：到不了合闸那儿');
    assert.equal(route(at(st('holdout')), at(st('power'))), null, '从一层也绕不过去');
    siege.breaches.smash(plan.breaches[0].id);
    assert.ok(route(at(st('breach0')), at(st('power'))), '轰开以后到得了');
    // 范围：守点没完之前那部楼梯不让下，之后让
    assert.equal(siege.inArea({ floor: 'P1-W-ST-B1M-1F-landing-1', x: -170, z: -110 }, 3), false);
    w.cut(plan.stageOf('holdout') + 1); w.run(0.1); assert.equal(siege.inArea({ floor: 'P1-W-ST-B1M-1F-landing-1', x: -170, z: -110 }, 3), true);
  } finally { w.siege.reset(); releaseBarrierWalls(nav); }
});

test('一步步来：开后备箱给霰弹枪、警报响（尸群从看不见的地方来、警灯闪）、记安全点；轰开门这一步算完；读档回到车库那个安全点门照样关着（霰弹枪、霰弹在补给的存档里，见 jimao-shotgun.test.js）；过了门再读档门是开的', () => {
  const w = world(21, 'T1'), { G, siege, plan, cut, run, msgs, grants, director } = w, at = plan.stageOf;
  try {
    cut(at('patrol')); run(0.1);
    assert.equal(siege.state.stage, at('patrol'));
    const car = w.m.objectives[at('patrol')].object; assert.ok(car.visible, '巡逻车一直看得见');
    G.player.pos.set(plan.garage.car.x + 3, -8.4, plan.garage.car.z + 3);
    cut(1); run(0.5, true);
    assert.equal(grants.at(-1), 'shotgun'); assert.ok(msgs.some((t) => /霰弹枪/.test(t)), '说了拿到霰弹枪');
    assert.ok(siege.state.alarmT > 0, '警报响着'); assert.ok(msgs.some((t) => /警报/.test(t)));
    assert.equal(director.state.checkpoint?.label, '地下车库'); assert.equal(director.state.checkpoint.stage, at('patrol') + 1);
    const alive = () => w.zombies.pool.filter((z) => z.active && z.alive).length; const n0 = alive(); run(GARAGE.alarm.every * 2 + 0.2, true); assert.ok(alive() > n0, `警报招来尸群（${n0} → ${alive()}）`);
    run(GARAGE.alarm.seconds, false); assert.equal(siege.state.alarmT, 0); assert.ok(msgs.some((t) => /警报总算停了/.test(t)));
    // 轰门：ghost（按不了），门轰开了自己算完
    const o = w.m.objectives[at('breach0')]; assert.equal(o.ghost, true);
    const b = siege.breaches.get(plan.breaches[0].id); assert.equal(b.broken, false);
    siege.breaches.hit(b.id, 999); run(0.1); assert.equal(siege.state.stage, at('power'), '门开了这一步算完');
    // 读档回到车库那个安全点：门又关上了，霰弹枪照给（supplies 的存档里有）
    const keep = director.state.checkpoint; director.state.restore = keep;
    G.game.run.relays.forEach((r, i) => { r.cut = i < keep.stage; });
    siege.reset(); assert.equal(siege.state.stage, at('patrol') + 1); assert.equal(siege.breaches.get(b.id).broken, false, '门在安全点后面：还关着');
    director.state.restore = { ...keep, stage: at('power') + 1 }; G.game.run.relays.forEach((r, i) => { r.cut = i <= at('power'); });
    siege.reset(); assert.equal(siege.breaches.get(b.id).broken, true, '过了门的安全点：门是开的');
  } finally { director.state.restore = false; w.siege.reset(); releaseBarrierWalls(nav); }
});

test('巡逻车模型：车尾的后备箱盖掀得开、箱里那把枪拿走就藏起来；警灯红蓝交替，警报时闪得快；补给：车那儿有霰弹和医疗包、门跟前一盒霰弹', () => {
  const g = patrolCarModel(); assert.ok(g.userData.lid && g.userData.gun);
  const box = new THREE.Box3().setFromObject(g), size = box.getSize(V(0, 0, 0)); near(size.z, GARAGE.len + 0.2, 0.3, '车长'); assert.ok(size.y > 1.4 && size.y < 1.7, `车高 ${size.y}`);
  g.userData.setState('cut'); for (let i = 0; i < 30; i++) g.userData.flash(i / 30, 1 / 30); assert.ok(g.userData.lid.rotation.x > 1, '盖子掀开'); assert.equal(g.userData.gun.visible, false);
  const look = (t, alarm) => g.userData.flash(t, 0, alarm);
  const slow = new Set([0, 0.1, 0.2, 0.3, 0.4].map((t) => look(t, false))), fast = [0, 0.05, 0.1, 0.15, 0.2, 0.25].map((t) => look(t, true));
  assert.ok(slow.size === 2 && fast.filter(Boolean).length >= 2 && fast.filter((x) => !x).length >= 2, '警灯交替');
  assert.ok(LOOT.patrol.includes('buck') && LOOT.breach.includes('buck'));
});

test('联机：客户端跟上主机的步数一路过车库（拿到霰弹枪、警报只在主机上招尸群）；客户端轰门报给房主（coop/rules.js 的 breach 字段），房主扣血、快照照着掉木板，轰开以后两边都到合闸那一步', async () => {
  const { createCoopRules } = await import('../src/jimao/coop/rules.js');
  const fake = (mode, seat) => { const ins = new Map(), outs = new Map(); return { mode, seat, inRoom: true, humans: 2, self: {}, rewardMul: 2, down: false, revive: 0, players: () => [], on() {}, send() {}, open() {}, extendInput(n, e) { ins.set(n, e); return this; }, extend(n, e) { outs.set(n, e); return this; }, ins, outs }; };
  const host = world(5, 'T1'), cl = world(5, 'T1'), at = host.plan.stageOf;
  const hc = fake('host', 0), cc = fake('client', 1), you = (w) => ({ byId: () => ({ pos: w.G.player.pos }), everyone: [], net: { local: 'lead' } });
  createCoopRules(host.G, { coop: hc, squad: you(cl), siege: host.siege, director: host.director }); createCoopRules(cl.G, { coop: cc, squad: you(cl), siege: cl.siege, director: cl.director });
  try {
    cl.siege.follow = true;
    const sync = () => { cl.G.game.run.relays.forEach((r, i) => { r.cut = host.G.game.run.relays[i].cut; }); cl.siege.followState(host.siege.followOut()); const v = hc.outs.get('breach').write(); if (v !== undefined) cc.outs.get('breach').read(v); const u = cc.ins.get('breach').write(); if (u !== undefined) hc.ins.get('breach').read(1, u); };
    const both = (secs) => { for (let t = 0; t < secs - 1e-9; t += 0.1) { host.run(0.1); sync(); cl.run(0.1); } };
    host.cut(at('breach0')); both(0.4);
    assert.equal(cl.siege.state.stage, at('breach0'), '客户端跟到轰门这一步'); assert.equal(cl.grants.at(-1), 'shotgun', '客户端也拿到霰弹枪');
    assert.ok(cl.siege.state.alarmT > 0 && host.siege.state.alarmT > 0, '两边警报都响');
    const face = host.plan.stages[at('breach0')].site, b = host.plan.breaches[0], cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    cl.G.player.pos.set(face.x, face.y, face.z);
    const shoot = () => cl.G.events.emit('shotgun:blast', { origin: V(face.x, face.y + 1.6, face.z), dir: V(cx - face.x, -0.6, cz - face.z).normalize(), local: true });
    const hb = host.siege.breaches.get(b.id), cb = cl.siege.breaches.get(b.id);
    shoot(); assert.equal(cb.hp, cb.max, '客户端自己不扣（等房主）'); both(0.2);
    assert.ok(hb.broken, `房主那边轰开了（木板贴着一枪，hp ${hb.hp}）`); both(0.4);
    assert.ok(cb.broken, '客户端照快照轰开'); assert.equal(host.siege.state.stage, at('power')); assert.equal(cl.siege.state.stage, at('power'), '两边都到合闸');
  } finally { host.siege.reset(); cl.siege.reset(); releaseBarrierWalls(nav); }
});

test('商场楼顶（两栋楼、很多种子）：守点之后先上楼顶架天线——天线立在中庭大天窗边上、屋面上站得住、离楼梯口二三十米；天窗一圈有几十处翻上来的点，都在屋面上、贴着天窗', () => {
  const poly = skylightPoly(L); assert.ok(poly && poly.length > 10, '屋面导航里有中庭大天窗');
  const stop = nav.links.find((l) => l.id === MALLROOF.stair).stops.find((s) => s.floor === MALLROOF.floor), y = nav.floors.get(MALLROOF.floor).y;
  const edge = (x, z) => Math.min(...poly.map((a, i) => { const b = poly[(i + 1) % poly.length]; return segPoint({ x0: a[0], z0: a[1], x1: b[0], z1: b[1] }, x, z).d; }));
  for (const T of [TOWERS.A, TOWERS.T1]) for (const seed of [1, 2, 3, 7, 21, 99, 1234, 4321, 777, 2024, 31337, 5]) {
    const plan = siegePlan(seq(seed), L, nav, runs, T), at = plan.stageOf, st = plan.stages[at('antenna')];
    assert.equal(at('antenna'), at('holdout') + 1); assert.equal(st.floor, MALLROOF.floor); assert.equal(st.save, '商场楼顶'); assert.equal(tapStage(st), false, '启动天线要按住');
    const q = landAt(nav, st.site.x, st.site.z, y + 0.6); assert.ok(q && q.floor === MALLROOF.floor && clear(nav, q), `${T.id} ${seed} 天线跟前站得住`);
    const d = Math.hypot(st.site.x - stop.x, st.site.z - stop.z); assert.ok(d >= MALLROOF.site.lo && d <= MALLROOF.site.hi, `离楼梯口 ${d.toFixed(1)} 米`);
    assert.ok(edge(st.site.x, st.site.z) < MALLROOF.site.out + 0.6 && !pointInPoly([st.site.x, st.site.z], poly), '贴着天窗、不在天窗里');
    assert.ok(plan.roof.rim.length >= 20); for (const r of plan.roof.rim) { const w = landAt(nav, r.x, r.z, y + 0.6); assert.ok(w && w.floor === MALLROOF.floor && edge(r.x, r.z) < MALLROOF.rim.out + 0.6); }
    assert.ok(/天线/.test(st.text) && /楼顶/.test(st.text) && new RegExp(T.name).test(st.text), '说清楚为什么要上去');
  }
  const g = antennaModel(); g.userData.setState('cut'); for (let i = 0; i < 10; i++) g.userData.tick(0.1, 1.2, 1); near(g.userData.head.rotation.y, 1.2, 1e-9, '天线转到那栋楼'); g.userData.setState('in'); g.userData.tick(0.1, 1.2, 1); assert.equal(g.userData.head.rotation.y, 0);
});

for (const T of [TOWERS.A, TOWERS.T1]) test(`楼顶走得通（${T.name}）：一层守点 → 保安室后面那部楼梯一路上到屋面的天线；天线 → 原路下到车库的巡逻车；经过的二到六层楼梯口算在范围里，那几层别处不算`, () => {
  const w = world(3, T.id), { plan, siege } = w, st = (id) => plan.stages[plan.stageOf(id)];
  try {
    const up = route(at(st('holdout')), at(st('antenna'))); assert.ok(up, '守点 → 楼顶天线');
    assert.ok(up.some((q) => stairLanding(q.floor)) && up.some((q) => String(q.floor).startsWith('P1-W-ST-6F-RF')), '走的是那部楼梯');
    assert.ok(route(at(st('antenna')), at(st('patrol'))), '天线 → 车库');
    w.cut(plan.stageOf('holdout') + 1); w.run(0.1);
    const s4 = nav.links.find((l) => l.id === MALLROOF.stair).stops.find((q) => q.floor === 'P1-4F');
    assert.equal(siege.inArea({ floor: 'P1-4F', x: s4.x + 1, z: s4.z }, 3), true, '四层楼梯口');
    assert.equal(siege.inArea({ floor: 'P1-4F', x: s4.x + 20, z: s4.z }, 3), false, '四层别处');
    assert.equal(siege.inArea({ floor: MALLROOF.floor, x: st('antenna').site.x, z: st('antenna').site.z }, 3), true, '屋面');
  } finally { w.siege.reset(); releaseBarrierWalls(nav); }
});

test('楼顶一步步来：人上到屋面，天线周围看不见的地方游荡着几只，清掉才启动得了；启动以后守 30 秒（下一步锁着、尸群从天窗边上翻上来、天线转过去），守完记安全点「商场楼顶」', () => {
  const w = world(7, 'A'), { G, siege, plan, cut, run, msgs, director } = w, at = plan.stageOf, i = at('antenna'), site = plan.stages[i].site;
  try {
    cut(i); run(0.1); assert.equal(siege.state.stage, i); assert.equal(siege.state.guards, null, '人还没上来：不摆');
    siege.state.holdT = 0; // 一层守点的倒计时（跳步过来的，不等它）
    G.player.pos.set(site.x + 6, site.y, site.z + 6); run(0.2, true);
    assert.ok(siege.state.guards?.length >= 3, `天线周围摆了 ${siege.state.guards?.length} 只`);
    for (const z of siege.state.guards) { const d = Math.hypot(z.pos.x - site.x, z.pos.z - site.z); assert.ok(d >= MALLROOF.guards.near - 0.5 && d <= MALLROOF.guards.far + 0.5, `离天线 ${d.toFixed(1)} 米`); assert.ok(!z.hunt, '在游荡、没认定人'); }
    const o = w.m.objectives[i]; run(0.1, true); assert.equal(o.locked, siege.state.guards.some((z) => z.alive && Math.hypot(z.pos.x - site.x, z.pos.z - site.z) < MALLROOF.guards.clear), '天线跟前有活的就锁着');
    for (const z of siege.state.guards) z._deactivate(); run(0.1, true); assert.equal(o.locked, false, '清掉了能启动');
    const born = []; { const sp = G.enemies.spawn.bind(G.enemies); G.enemies.spawn = (t, pos, op) => { const z = sp(t, pos, op); if (z) born.push(pos.clone()); return z; }; }
    cut(1); run(0.2, true); assert.ok(siege.state.antT > MALLROOF.hold.seconds - 1); assert.equal(w.m.objectives[i + 1].locked, true, '守着的时候下一步锁着');
    run(MALLROOF.hold.every * 2 + 0.5, true);
    const rim = born.filter((b) => plan.roof.rim.some((r) => Math.hypot(r.x - b.x, r.z - b.z) < 0.5)); // 平时零零星星补的不算
    assert.ok(rim.length >= MALLROOF.hold.each * 2, `天窗边上翻上来 ${rim.length} 只（一共出来 ${born.length} 只）`);
    for (const b of rim) assert.ok(Math.hypot(b.x - G.player.pos.x, b.z - G.player.pos.z) > MALLROOF.hold.near - 0.1, '不在人跟前冒出来');
    assert.ok(msgs.some((t) => /天窗那边爬上来了/.test(t)));
    run(MALLROOF.hold.seconds, false);
    assert.equal(siege.state.antT, 0); assert.equal(director.state.checkpoint?.label, '商场楼顶'); assert.equal(director.state.checkpoint.stage, i + 1);
    assert.equal(w.m.objectives[i + 1].locked, false); assert.ok(msgs.some((t) => /信号发出去了/.test(t)));
  } finally { w.siege.reset(); releaseBarrierWalls(nav); }
});

test('楼里给霰弹枪的活儿（两栋楼、很多种子）：最后一道关放工具的那一户，门口杂物堵死——在「找工具」前面；门关着进不了屋、轰开就进得去；人走到这层门口，屋里先挤上一群；第二道关的安全点有一盒霰弹', () => {
  assert.ok(LOOT.gate[1].includes('buck'), '第二道关（最后那道门之前的安全点）有霰弹');
  for (const T of [TOWERS.A, TOWERS.T1]) for (const seed of [1, 7, 21, 99, 1234, 777]) {
    const plan = siegePlan(seq(seed), L, nav, runs, T), at = plan.stageOf, b = plan.breaches.find((q) => q.id === 'flat'), st = plan.stages[at('breach1')], tool = plan.stages[at('breach1') + 1];
    assert.ok(b && st, `${T.id} ${seed} 有这一步`); assert.equal(b.kind, 'junk'); assert.equal(tool.kind, 'tool'); assert.equal(tool.gate, plan.gates.length - 1); assert.equal(st.floor, tool.floor);
    assert.equal(plan.stages[plan.gates.at(-1).stage - 1], tool, '工具还是在关卡前一步');
    const q = landAt(nav, st.site.x, st.site.z, st.site.y + 0.6); assert.ok(q && q.floor === st.floor && clear(nav, q), '门外站得住'); assert.ok(segPoint(b, st.site.x, st.site.z).d < 2.2, '站在门口');
    near(Math.hypot(b.x1 - b.x0, b.z1 - b.z0), 1.2, 0.5, '门洞那么宽'); assert.ok(b.inside.length >= 1);
  }
  const w = world(21, 'A'), { plan, siege, G, cut, run, msgs } = w, at = plan.stageOf, st = plan.stages[at('breach1')], tool = plan.stages[at('breach1') + 1];
  try {
    const face = { floor: st.floor, x: st.site.x, y: st.site.y, z: st.site.z }, room = { floor: tool.floor, x: tool.site.x, y: tool.site.y, z: tool.site.z };
    assert.equal(route(face, room), null, '门堵着：进不了屋');
    cut(at('breach1')); run(0.1); assert.equal(siege.state.stage, at('breach1'));
    G.player.pos.set(st.site.x, st.site.y, st.site.z); run(0.1, true);
    assert.equal(siege.state.packed, true); assert.ok(msgs.some((t) => /门后面有动静/.test(t)));
    const inside = w.zombies.pool.filter((z) => z.active && z.alive && Math.hypot(z.pos.x - tool.site.x, z.pos.z - tool.site.z) < 6);
    assert.ok(inside.length >= SIEGE.pack.count - 1, `屋里 ${inside.length} 只`);
    const b = siege.breaches.get('flat'); assert.equal(b.kind, 'junk');
    for (let k = 0; k < 3; k++) siege.breaches.hit('flat', 70); run(0.1, true);
    assert.equal(b.broken, true, '三枪轰开'); assert.equal(siege.state.stage, at('breach1') + 1, '这一步算完');
    assert.ok(route(face, room), '轰开了：进得去');
  } finally { w.siege.reset(); releaseBarrierWalls(nav); }
});
