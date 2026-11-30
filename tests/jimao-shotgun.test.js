// S12 霰弹枪（src/jimao/shotgun.js、skins/shotgun-skin.js）：弹丸和衰减、拉泵 / 装弹的状态机、接进切枪和 HUD、补给和存档、联机的武器编号。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHOTGUN, SHOTGUN_VIEW, pelletFalloff, pelletSpread, blastPush, pumpPose, loadPose, createShotgunLogic, createShotgun } from '../src/jimao/shotgun.js';
import { S12, buildS12, recvRing } from '../src/jimao/skins/shotgun-skin.js';
import { createSupplies, SUPPLY, SUPPLY_KINDS } from '../src/jimao/supplies.js';
import { WEAPON_CODES, encodeInput, decodeInput, encodeChar, decodeChar } from '../src/jimao/coop/sync.js';
import { KEY_ACTIONS, EXTRA_KEYS, applyKeys, normalizeKeys, keysFor } from '../src/jimao/keybinds.js';
import { HELD } from '../src/jimao/squad.js';
import { HELD_POSES } from '../src/jimao/soldier.js';
import { RELOAD_FEEL } from '../src/jimao/reload-feel.js';
import { SIEGE } from '../src/jimao/siege.js';
import { ZOMBIE, KINDS } from '../src/jimao/zombie.js';
import { createPerkRules } from '../src/jimao/perks.js';

const seq = (seed) => { let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 5; i++) r(); return r; };
const run = (L, secs, input = {}, out = []) => { for (let t = 0; t < secs - 1e-9; t += 1 / 60) out.push(...L.step(1 / 60, typeof input === 'function' ? input(t) : input)); return out; };

test('弹丸：8 米内十成伤害，18 米外只剩一成多，30 米外打不着；一发 8 粒都在散布锥里、第一粒在正中、其余转着圈撒开；开镜的锥收紧一点', () => {
  assert.equal(pelletFalloff(0), 1); assert.equal(pelletFalloff(SHOTGUN.near), 1);
  assert.ok(Math.abs(pelletFalloff((SHOTGUN.near + SHOTGUN.far) / 2) - (1 + SHOTGUN.minK) / 2) < 1e-9, '中间线性');
  assert.equal(pelletFalloff(SHOTGUN.far), SHOTGUN.minK); assert.equal(pelletFalloff(SHOTGUN.far + 5), SHOTGUN.minK); assert.equal(pelletFalloff(SHOTGUN.range + 0.1), 0);
  for (let d = 0; d < SHOTGUN.range; d += 0.5) assert.ok(pelletFalloff(d + 0.5) <= pelletFalloff(d) + 1e-12, '越远越小');
  for (const seed of [1, 2, 3, 44, 555]) {
    const r = seq(seed), P = pelletSpread(r, SHOTGUN.pellets, SHOTGUN.spreadHip);
    assert.equal(P.length, 8);
    for (const [x, y] of P) assert.ok(Math.hypot(x, y) <= SHOTGUN.spreadHip + 1e-9, '在锥里');
    assert.ok(Math.hypot(...P[0]) <= 0.22 * SHOTGUN.spreadHip + 1e-9, '第一粒在正中附近');
    // 其余 7 粒各占一个扇区：按角度排好，相邻两粒的夹角不超过两个扇区
    const ang = P.slice(1).map(([x, y]) => Math.atan2(y, x)).sort((a, b) => a - b);
    for (let i = 0; i < ang.length; i++) { const gap = i ? ang[i] - ang[i - 1] : ang[0] + Math.PI * 2 - ang.at(-1); assert.ok(gap < 2 * (Math.PI * 2 / 7) + 1e-9, `不挤在一边：${gap.toFixed(2)}`); }
  }
  assert.ok(SHOTGUN.spreadAds < SHOTGUN.spreadHip && SHOTGUN.spreadAds > SHOTGUN.spreadHip * 0.5, '开镜收紧一点，不是变成独头弹');
  // 手感：近处一枪倒两三只行尸（每只挨两粒就倒），远处连一只都打不死；比步枪响
  assert.ok(SHOTGUN.damage * 2 >= ZOMBIE.hp && SHOTGUN.damage * SHOTGUN.pellets >= ZOMBIE.hp * 3, '8 米内：两粒倒一只行尸，一发够三只');
  assert.ok(SHOTGUN.damage * 2 >= KINDS.runner.hp, '奔尸两粒');
  assert.ok(SHOTGUN.damage * SHOTGUN.pellets * pelletFalloff(SHOTGUN.far) < ZOMBIE.hp, '18 米外整发都中也打不死一只行尸');
  assert.ok(SIEGE.noise.shotgun > SIEGE.noise.rifle && SIEGE.noise.shotgun < SIEGE.noise.launcher);
  // 掀开：中得越多、越近越狠；18 米外几乎不动
  assert.ok(blastPush(3, 4) > blastPush(1, 4) && blastPush(3, 4) > blastPush(3, 15) && blastPush(0, 2) === 0);
  assert.ok(blastPush(8, 2) <= SHOTGUN.push + 1e-9 && blastPush(2, 3) > 5, '近处中两粒就掀得动');
});

test('拉泵和塞弹的姿势曲线：首尾归零；泵先拉到底再推回去，拉到底那一下退壳；霰弹先送到装弹口再推进去', () => {
  assert.equal(pumpPose(0).back, 0); assert.equal(pumpPose(1).back, 0); assert.ok(pumpPose(0.46).back > 0.98);
  assert.ok(!pumpPose(0.3).eject && pumpPose(0.42).eject && !pumpPose(0.8).closed && pumpPose(0.9).closed);
  assert.deepEqual([loadPose(0).fetch, loadPose(0).insert, loadPose(0.42).fetch], [0, 1, 1]);
  assert.ok(!loadPose(0.7).loaded && loadPose(0.72).loaded && loadPose(0.5).shown && !loadPose(0.8).shown);
});

test('状态机：打一发要拉一下泵（这期间打不出第二发）；按住连着打是泵的节奏；打空了自己一发一发装，装满 6 发', () => {
  const L = createShotgunLogic(), S = L.state;
  assert.deepEqual(L.step(1 / 60, { fire: true }), ['shot']); assert.equal(S.ammo, 5); assert.equal(S.chambered, false);
  // 泵没拉完：再扣也不响
  const ev = run(L, SHOTGUN.pump - 0.05, { fire: true });
  assert.ok(!ev.includes('shot') && ev.includes('pump'), '拉泵时打不出去，拉到底退壳');
  const ev2 = run(L, 0.2, { fire: true }); assert.ok(ev2.includes('shot'), '泵推到位马上能打下一发');
  // 按住 3 秒：泵的节奏
  const L2 = createShotgunLogic(), shots = run(L2, 3, { fire: true }).filter((e) => e === 'shot').length;
  assert.ok(shots >= Math.floor(3 / SHOTGUN.pump) && shots <= Math.floor(3 / SHOTGUN.pump) + 1, `3 秒 ${shots} 发`);
  // 打空：六发打完，退最后一个壳，自己开始装
  const L3 = createShotgunLogic(), all = run(L3, SHOTGUN.pump * 6 + 0.6, () => ({ fire: L3.state.ammo > 0 })); // 打空就松手（一直按着的话塞进一发就会打断装弹）
  assert.equal(all.filter((e) => e === 'shot').length, 6); assert.equal(all.filter((e) => e === 'pump').length, 6, '每发都退壳'); assert.ok(all.includes('reload-start'));
  assert.equal(L3.state.ammo, 0);
  // 装满：一发一发（每发 reloadShell 秒），装完弹膛是空的——拉一下泵上膛，才能打
  const full = run(L3, SHOTGUN.reloadIn + SHOTGUN.reloadShell * 6 + SHOTGUN.reloadOut + SHOTGUN.rack + 0.3, {});
  assert.equal(full.filter((e) => e === 'shell').length, 6); assert.equal(L3.state.ammo, 6); assert.equal(L3.state.reserve, SHOTGUN.reserve - 6);
  assert.ok(full.includes('reload-end') && full.indexOf('chamber') > full.indexOf('reload-end'), '装完拉一下泵上膛'); assert.equal(L3.state.chambered, true);
  assert.ok(!full.includes('pump'), '上膛那一下没有壳可退');
  assert.deepEqual(L3.step(1 / 60, { fire: true }), ['shot']);
  // 冲刺 / 切枪时（canFire 假）不开火、也不自己装弹
  const L4 = createShotgunLogic(); assert.deepEqual(run(L4, 0.5, { fire: true, canFire: false }), []);
});

test('通关技能：快手换弹让装一管的时间按 mul 缩短、弹药无限时装弹不扣备弹；没技能原样', () => {
  const store = { enabled: () => true }, all = createPerkRules(store); all.arm();
  const empty = (perks) => { const L = createShotgunLogic(SHOTGUN, () => perks); Object.assign(L.state, { ammo: 0, chambered: false }); return L; };
  const time = (L) => { L.startReload(); let t = 0; while (L.state.reload && t < 10) { L.step(1 / 120, {}); t += 1 / 120; } return t; };
  const L0 = empty(null), L1 = empty(all), t0 = time(L0), t1 = time(L1);
  assert.equal(L0.state.ammo, 6); assert.equal(L0.state.reserve, SHOTGUN.reserve - 6);
  assert.equal(L1.state.ammo, 6); assert.equal(L1.state.reserve, SHOTGUN.reserve, '弹药无限：备弹不扣');
  assert.ok(Math.abs(t1 / t0 - all.mul('reload', 'shotgun')) < 0.03, `快手换弹 ${t1.toFixed(2)} / ${t0.toFixed(2)}`);
});

test('装弹能被开火打断：已经塞进去的算数，手里那发还没到装弹口就放下；没弹了打不断；备弹见底就装到没有为止；没弹的空枪声不连着响', () => {
  const L = createShotgunLogic(), S = L.state;
  S.ammo = 1; S.chambered = true;
  assert.deepEqual(L.step(1 / 60, { reload: true }), ['reload-start']);
  run(L, SHOTGUN.reloadIn + SHOTGUN.reloadShell * 2 + 0.05, {}); assert.equal(S.ammo, 3, '塞了两发');
  // 第三发刚从腰间拿上来（还没到装弹口）：开火——这一发放下，收枪，打
  const ev = run(L, 0.6, (t) => ({ fire: t < 0.05 }));
  assert.ok(ev.includes('reload-end') && ev.includes('shot'), `打断后开火：${ev}`); assert.equal(ev.filter((e) => e === 'shell').length, 0, '手里那发没塞进去');
  assert.equal(S.ammo, 2); assert.equal(S.reserve, SHOTGUN.reserve - 2);
  assert.ok(ev.indexOf('shot') > ev.indexOf('reload-end'));
  // 正在往里推的那一发推完再打断
  const L2 = createShotgunLogic(), S2 = L2.state; S2.ammo = 2; L2.step(1 / 60, { reload: true });
  run(L2, SHOTGUN.reloadIn + SHOTGUN.reloadShell * 0.55, {}); // 第一发推到一半
  const ev2 = run(L2, 0.8, (t) => ({ fire: t < 0.05 }));
  assert.equal(ev2.filter((e) => e === 'shell').length, 1, '推到一半的那发推完'); assert.ok(ev2.includes('shot')); assert.equal(S2.ammo, 2);
  // 从打空开始装、塞了一发就打断：弹膛是空的，先拉一下泵再响
  const L3 = createShotgunLogic(), S3 = L3.state; S3.ammo = 0; S3.chambered = false; L3.step(1 / 60, {});
  run(L3, SHOTGUN.reloadIn + SHOTGUN.reloadShell * 0.9, {}); assert.equal(S3.ammo, 1);
  const ev3 = run(L3, 1.2, (t) => ({ fire: t < 0.05 || (t > 0.5 && t < 0.9) }));
  assert.ok(ev3.indexOf('chamber') >= 0 && ev3.indexOf('shot') > ev3.indexOf('chamber'), `先上膛再打：${ev3}`);
  // 弹仓空着时按开火打不断（没东西可打）
  const L4 = createShotgunLogic(), S4 = L4.state; S4.ammo = 0; S4.chambered = false; L4.step(1 / 60, {});
  const ev4 = run(L4, SHOTGUN.reloadIn + SHOTGUN.reloadShell * 0.5, { fire: true }); assert.ok(!ev4.includes('reload-end'));
  // 备弹只有 2 发：装两发就收
  const L5 = createShotgunLogic(), S5 = L5.state; S5.ammo = 0; S5.chambered = false; S5.reserve = 2;
  const ev5 = run(L5, 4, {}); assert.equal(ev5.filter((e) => e === 'shell').length, 2); assert.equal(S5.ammo, 2); assert.equal(S5.reserve, 0);
  // 一发都没有：装不了；按着开火空枪声隔一会儿才响一下
  const L6 = createShotgunLogic(), S6 = L6.state; S6.ammo = 0; S6.reserve = 0; S6.chambered = false;
  assert.equal(L6.startReload(), false);
  const dry = run(L6, 1, { fire: true }).filter((e) => e === 'dry').length; assert.ok(dry >= 2 && dry <= 3, `一秒 ${dry} 声`);
  // 捡霰弹：封顶
  assert.equal(L6.addShells(6), 6); assert.equal(L6.addShells(999), SHOTGUN.reserveMax - 6); assert.equal(L6.addShells(1), 0);
  // 满的不用装；换到别的枪上去：装到一半的不算
  const L7 = createShotgunLogic(); assert.equal(L7.startReload(), false);
  L7.state.ammo = 3; L7.startReload(); run(L7, 0.2, {}); L7.stow(); assert.equal(L7.state.reload, null);
});

// ---- 接到 arsenal.js 上 ----
async function world() {
  const A = await import('../src/jimao/arsenal.js');
  const camera = new THREE.PerspectiveCamera(74, 1.6, 0.01, 10); camera.position.set(0, 1.68, 0); camera.updateMatrixWorld(true);
  const vm = new THREE.Group(); vm.name = 'viewmodel-test';
  const glove = new THREE.MeshBasicMaterial(); glove.name = 'glove_fabric';
  for (const x of [0.03, -0.03]) { const h = new THREE.Group(); h.position.set(x, -0.07, x > 0 ? 0.15 : -0.18); h.add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.1), glove)); vm.add(h); }
  camera.add(vm);
  const pressed = new Set(), log = [];
  const rifle = { name: '九式突击步枪', ammo: 30, magSize: 30, reserve: 150, state: 'idle', ads: 0, spread: 0.0125, update() {}, reset() { this.ammo = 30; }, setVisible() {}, addAmmo(n) { this.reserve += n; }, snap() {}, muzzleWorld: (o) => o };
  const player = { pos: new THREE.Vector3(0, 0, 0), vel: new THREE.Vector3(), onGround: true, sprinting: false, recoil: 0, health: 100, alive: true, addRecoil(p) { this.recoil += p; }, addShake() {} };
  // 敌人：站在镜头前（镜头朝 −z）；raycast 只按水平角度粗算打没打中（半宽 0.3 米）
  const enemies = { list: [], raycast(o, d, max) { let best = null; for (const e of this.list) { if (!e.alive) continue; const dx = e.pos.x - o.x, dz = e.pos.z - o.z, t = dx * d.x + dz * d.z; if (t <= 0 || t > max) continue; const px = o.x + d.x * t, pz = o.z + d.z * t; if (Math.hypot(px - e.pos.x, pz - e.pos.z) < 0.3 && (!best || t < best.dist)) best = { enemy: e, dist: t, point: new THREE.Vector3(px, 1.2, pz), part: 'body' }; } return best; } };
  const G = { weapon: rifle, player, enemies, game: { state: 'playing' }, input: { look: { dx: 0, dy: 0 }, fire: false, ads: false, pressed: (a) => pressed.has(a), down: () => false },
    events: { emit: (n, e) => log.push([n, e]), on() {} }, fx: { tracers: 0, shells: 0, tracer() { this.tracers++; }, shell() { this.shells++; }, smoke() {} },
    combat: { shots: [], playerShot(o, d, opt) { this.shots.push({ d: d.clone(), opt }); const h = enemies.raycast(o, d, opt.range); if (!h) return { point: o.clone().addScaledVector(d, 12), dist: 12, surface: 'concrete', enemy: null }; const killed = h.enemy.damage(opt.damage) === true; return { ...h, surface: 'enemy', killed }; } },
    physics: { lineOfSight: () => true }, render: { lightPool: { flash() {} } } };
  const arsenal = A.createArsenal(G, { camera }); G.rifle = rifle; G.weapon = arsenal;
  const step = (secs, each) => { for (let t = 0; t < secs - 1e-9; t += 1 / 60) { each?.(t); arsenal.update(1 / 60); pressed.clear(); } };
  const enemy = (x, z, hp = 60) => { const e = { pos: new THREE.Vector3(x, 0, z), alive: true, active: true, hp, hits: [], shoves: [], damage(n) { this.hits.push(n); this.hp -= n; if (this.hp <= 0) { this.alive = false; return true; } return false; }, shove(dx, dz, p) { this.shoves.push([dx, dz, p]); return true; } }; enemies.list.push(e); return e; };
  return { A, G, arsenal, rifle, player, pressed, log, step, enemy, camera };
}

test('接进切枪：没拿到之前换不过去；grant 以后多一个槽（排在榴弹枪后面）、HUD 读的是霰弹枪的名字和弹数；重开一局收回去；再捡一把当一盒霰弹', async () => {
  const { A, arsenal, step, pressed } = await world();
  assert.deepEqual(A.SLOTS_ALL, ['rifle', 'smg', 'launcher', 'shotgun', 'pistol', 'knife']);
  assert.deepEqual(arsenal.slots, ['rifle', 'pistol', 'knife']); assert.equal(arsenal.owns.shotgun, false); assert.equal(arsenal.select('shotgun'), false);
  assert.equal(arsenal.grant('shotgun'), true); step(1.2);
  assert.equal(arsenal.current, 'shotgun'); assert.deepEqual(arsenal.slots, ['rifle', 'shotgun', 'pistol', 'knife']); assert.equal(arsenal.owns.shotgun, true);
  assert.equal(arsenal.name, SHOTGUN.name); assert.equal(arsenal.ammo, SHOTGUN.tube); assert.equal(arsenal.magSize, SHOTGUN.tube); assert.equal(arsenal.reserve, SHOTGUN.reserve); assert.equal(arsenal.state, 'idle');
  assert.equal(arsenal.roots.shotgun.visible, true); assert.equal(arsenal.shotgun.root, arsenal.roots.shotgun);
  // 有了榴弹枪：顺序是 步枪、榴弹枪、霰弹枪、手枪、刀
  arsenal.grant('launcher', { equip: false }); assert.deepEqual(arsenal.slots, ['rifle', 'launcher', 'shotgun', 'pistol', 'knife']);
  // 换弹键、状态
  arsenal.shotgun.state.ammo = 2; pressed.add('reload'); step(1 / 60); assert.equal(arsenal.state, 'reloading');
  step(SHOTGUN.reloadIn + SHOTGUN.reloadShell * 4 + SHOTGUN.reloadOut + 0.2); assert.equal(arsenal.ammo, 6); assert.equal(arsenal.state, 'idle');
  // 再「捡」一把：当一盒霰弹；备弹满了就捡不了
  const before = arsenal.reserve; assert.equal(arsenal.grant('shotgun'), true); assert.equal(arsenal.reserve, before + SHOTGUN.pickup);
  arsenal.shotgun.state.reserve = SHOTGUN.reserveMax; assert.equal(arsenal.grant('shotgun'), false);
  // 步枪弹匣顺带给一点霰弹
  arsenal.shotgun.state.reserve = 0; arsenal.addAmmo(30); assert.equal(arsenal.shotgun.state.reserve, Math.round(30 * SHOTGUN.share));
  // 换走再换回来：模型跟着显隐；切枪途中读数不乱
  arsenal.select('rifle'); step(1); assert.equal(arsenal.current, 'rifle'); assert.equal(arsenal.roots.shotgun.visible, false); assert.equal(arsenal.name, '九式突击步枪');
  arsenal.setVisible(false); arsenal.select('shotgun'); step(1); assert.equal(arsenal.roots.shotgun.visible, false, '藏着（坐飞机时）不显示'); arsenal.setVisible(true); assert.equal(arsenal.roots.shotgun.visible, true);
  // 重开：没有了
  arsenal.reset(); assert.equal(arsenal.owns.shotgun, false); assert.deepEqual(arsenal.slots, ['rifle', 'pistol', 'knife']); assert.equal(arsenal.current, 'rifle'); assert.equal(arsenal.roots.shotgun.visible, false);
  assert.equal(arsenal.grant('shotgun', { equip: false }), true); assert.equal(arsenal.current, 'rifle', 'equip: false 不换到手上'); assert.equal(arsenal.shotgun.state.ammo, SHOTGUN.tube);
  arsenal.dispose();
});

test('开一枪：8 粒各走各的、都在锥里；近处并排的两只行尸一枪都倒；没倒的被掀开；远处伤害按距离掉；发 weapon:fire（kind shotgun）和 shotgun:blast；退壳、后坐', async () => {
  const { G, arsenal, step, enemy, log, player, pressed } = await world();
  arsenal.grant('shotgun'); step(1.2);
  // 两只行尸并排站在 4 米外（间隔 0.5 米），后面 4.5 米处一只胖尸
  const a = enemy(-0.25, -4), b = enemy(0.25, -4), fat = enemy(0, -4.6, 190);
  let seed = 7; const rnd = Math.random; Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  try { pressed.add('fire'); step(1 / 60); } finally { Math.random = rnd; }
  const shots = G.combat.shots; assert.equal(shots.length, SHOTGUN.pellets);
  for (const s of shots) { const ang = Math.acos(Math.min(1, -s.d.z)); assert.ok(ang <= SHOTGUN.spreadHip + 1e-6, `在锥里 ${ang.toFixed(3)}`); assert.equal(s.opt.range, SHOTGUN.range); }
  const hitN = a.hits.length + b.hits.length + fat.hits.length; assert.ok(hitN >= 5, `8 粒里 ${hitN} 粒打中了人堆`);
  for (const n of [...a.hits, ...b.hits, ...fat.hits]) assert.equal(n, SHOTGUN.damage, '8 米内每粒十成');
  assert.ok(!a.alive || !b.alive, '至少倒一只'); assert.ok((a.alive ? 0 : 1) + (b.alive ? 0 : 1) + (fat.alive ? 0 : 1) >= 1);
  for (const e of [a, b, fat]) { if (e.alive && e.hits.length) { assert.equal(e.shoves.length, 1, '没倒的掀开'); assert.ok(e.shoves[0][1] < -0.9 && e.shoves[0][2] > 2, '往后掀'); } else if (!e.alive) assert.equal(e.shoves.length, 0, '倒了的不掀'); }
  const fire = log.filter(([n]) => n === 'weapon:fire'); assert.equal(fire.length, 1, '一枪只报一次响动'); assert.equal(fire[0][1].kind, 'shotgun');
  const blast = log.find(([n]) => n === 'shotgun:blast')?.[1]; assert.ok(blast && blast.local && Array.isArray(blast.points));
  assert.equal(blast.points.length + hitN, SHOTGUN.pellets, '没打中人的那几粒落点都报了（破障用）'); for (const p of blast.points) assert.ok(Number.isFinite(p.x + p.y + p.z + p.dist));
  assert.equal(arsenal.ammo, SHOTGUN.tube - 1); assert.equal(arsenal.state, 'firing'); assert.ok(player.recoil > 0.03); assert.ok(G.fx.tracers >= 3);
  // 拉泵：退一个壳、发 bolt（泵拉到底）和 tap（推到位）
  step(SHOTGUN.pump + 0.05); assert.equal(G.fx.shells, 1);
  const phases = log.filter(([n, e]) => n === 'weapon:reload' && e.kind === 'shotgun').map(([, e]) => e.phase); assert.deepEqual(phases, ['bolt', 'tap']);
  assert.ok(arsenal.shotgun.parts.pump.position.z === 0, '泵回到前面');
  // 拉泵途中护木真的往后走了
  pressed.add('fire'); step(1 / 60); step(SHOTGUN.pump * 0.45); assert.ok(arsenal.shotgun.parts.pump.position.z > S12.travel * 0.9, `护木往后 ${arsenal.shotgun.parts.pump.position.z.toFixed(3)}`);
  step(1);
  // 远处：16 米外的一只，每粒只剩两三成
  G.combat.shots.length = 0; for (const e of [a, b, fat]) e.alive = false;
  const far = enemy(0, -16, 600); G.input.ads = true; step(0.6); pressed.add('fire'); step(1 / 60); G.input.ads = false;
  assert.ok(far.hits.length >= 1, '开镜 16 米还能蹭到'); for (const n of far.hits) assert.ok(Math.abs(n - SHOTGUN.damage * pelletFalloff(16)) < 1.5, `16 米每粒 ${n.toFixed(1)}`);
  for (const s of G.combat.shots) assert.ok(Math.acos(Math.min(1, -s.d.z)) <= SHOTGUN.spreadAds + 1e-6, '开镜的锥');
  arsenal.dispose();
});

test('补给和存档：霰弹（buck）要有霰弹枪才捡得起来、一盒 6 发；存档点记着枪和一共几发，读档照样给回来（不换到手上、弹膛上好）', async () => {
  const { G, arsenal } = await world();
  assert.ok(SUPPLY_KINDS.includes('buck') && SUPPLY.buck.give === 6);
  const scene = new THREE.Group(), sp = createSupplies(G, { scene, actions: { countOf: () => 0, give: () => 0 }, ammo: { give: (n) => n }, rng: () => 0.5 }); sp.enabled = true;
  assert.equal(sp.give('buck'), 0, '没有霰弹枪：捡不了'); assert.equal(sp.snapshot().buck, -1);
  arsenal.grant('shotgun', { equip: false }); arsenal.shotgun.state.reserve = 3;
  assert.equal(sp.give('buck'), 1); assert.equal(arsenal.shotgun.state.reserve, 9);
  assert.ok(sp.place('buck', { x: 0, y: 0, z: 0 }), '摆得出来（有模型）');
  arsenal.shotgun.state.ammo = 4; const snap = sp.snapshot(); assert.equal(snap.buck, 13);
  arsenal.reset(); assert.equal(arsenal.owns.shotgun, false);
  sp.restore(snap); assert.equal(arsenal.owns.shotgun, true); assert.equal(arsenal.current, 'rifle');
  assert.equal(arsenal.shotgun.state.ammo, SHOTGUN.tube); assert.equal(arsenal.shotgun.state.reserve, 13 - SHOTGUN.tube); assert.equal(arsenal.shotgun.state.chambered, true);
  // 存档时还没有这把枪：读档也没有
  arsenal.reset(); sp.restore({ ...snap, buck: -1 }); assert.equal(arsenal.owns.shotgun, false);
  sp.dispose(); arsenal.dispose();
});

test('联机：武器编号只往后加（老的不动）、霰弹枪走一个来回不变；别人眼里是端长枪的姿势、有自己的枪模和枪口', () => {
  assert.deepEqual(WEAPON_CODES.slice(0, 6), ['knife', 'pistol', 'rifle', 'smg', 'launcher', 'axe']); assert.equal(WEAPON_CODES[6], 'shotgun');
  const st = { x: 1, y: 2, z: 3, yaw: 0.5, pitch: 0.1, speed: 2, weapon: 'shotgun', reload: true };
  assert.equal(decodeInput(encodeInput(st)).weapon, 'shotgun'); assert.equal(decodeInput(encodeInput(st)).reload, true);
  assert.equal(decodeChar(encodeChar({ role: 'zhe', on: true, hp: 80, ...st })).weapon, 'shotgun');
  assert.deepEqual(HELD.shotgun, { arms: ['rifle'], gun: 'shotgun' }); assert.equal(HELD_POSES.muzzle.shotgun.length, 3);
  assert.ok(HELD_POSES.muzzle.shotgun[2] > HELD_POSES.muzzle.rifle[2], '枪管比步枪长一点');
});

test('按键：霰弹枪是一个能改的动作（默认数字键 6），改到别的键上原来的 6 就不算了；换弹的手感表里有它', () => {
  assert.ok(KEY_ACTIONS.some(([a, label]) => a === 'shotgun' && label === '霰弹枪')); assert.equal(EXTRA_KEYS.Digit6, 'shotgun');
  const base = { KeyW: 'forward', KeyR: 'reload', ...EXTRA_KEYS };
  assert.deepEqual(keysFor(base, 'shotgun'), ['Digit6']);
  const map = applyKeys(base, normalizeKeys({ shotgun: 'KeyT' })); assert.deepEqual(keysFor(map, 'shotgun'), ['KeyT']); assert.equal(map.Digit6, undefined);
  for (const k of ['start', 'magin', 'bolt', 'tap', 'done']) assert.ok(RELOAD_FEEL.shotgun[k], k);
});

test('模型：枪口在最前面、准星顶在瞄准线上、机匣顶比瞄准线低一点；泵拉到底不顶到机匣；腰射在右下、开镜对到正中；没画布也建得出来', () => {
  const g = buildS12();
  assert.ok(g.triangles > 5000 && g.triangles < 14000, `${g.triangles} 个三角形`);
  for (const k of ['steel', 'dark', 'wood', 'rubber', 'ink', 'brass']) assert.ok(g.body[k]?.attributes.position.count > 10, k);
  for (const geo of [...Object.values(g.body), ...Object.values(g.pump), g.bolt, g.shell.hull, g.shell.brass]) for (const v of geo.attributes.position.array) assert.ok(Number.isFinite(v));
  g.body.steel.computeBoundingBox(); const sb = g.body.steel.boundingBox;
  assert.ok(Math.abs(sb.min.z - S12.muzzleZ) < 1e-3, '钢件最前面是枪口'); assert.ok(sb.max.x - sb.min.x < 0.045, '机匣四厘米宽');
  g.body.brass.computeBoundingBox(); assert.ok(Math.abs(g.body.brass.boundingBox.max.y - S12.sightY) < 0.0012, '准星顶在瞄准线上');
  assert.ok(S12.recvTop + 0.0012 < S12.sightY, '机匣顶（连瞄准棱）不挡准星');
  g.pump.wood.computeBoundingBox(); const pb = g.pump.wood.boundingBox;
  assert.ok(pb.max.z + S12.travel < S12.recvZ[0] - 0.01, '泵拉到底离机匣前沿还有一指宽'); assert.ok(pb.min.z > S12.tubeZ + 0.1, '护木在弹仓管上');
  assert.ok(pb.max.y < S12.barrelY && pb.min.y < S12.tubeY - S12.tubeR, '护木包着弹仓管、不盖过枪管');
  // 机匣的截面：每一圈点数一样（放样要用）、尾部往下收
  assert.equal(recvRing(0).length, recvRing(0.09).length); assert.ok(Math.max(...recvRing(0.0925).map((p) => p[1])) < Math.max(...recvRing(0).map((p) => p[1])));
  // 霰弹：6 厘米长，弹底朝后
  g.shell.hull.computeBoundingBox(); assert.ok(Math.abs(g.shell.hull.boundingBox.min.z + S12.shell.len) < 1e-3);
  // 摆位
  assert.ok(SHOTGUN_VIEW.hip[0] > 0.08 && SHOTGUN_VIEW.hip[1] < -0.08, '腰射在右下'); assert.equal(SHOTGUN_VIEW.ads[0], 0); { const eye = -SHOTGUN_VIEW.ads[1], dz = -SHOTGUN_VIEW.ads[2]; // 开镜：眼睛在机匣顶上面一点，顺着机匣顶看得见准星，准星离屏幕正中不到 1 度
    assert.ok(eye > S12.recvTop, '眼睛高过机匣顶'); assert.ok((eye - S12.beadY) / (dz - S12.beadZ) < (eye - S12.recvTop) / (dz - S12.recvZ[1]), '准星露在机匣顶上面');
    assert.ok(Math.atan((eye - S12.beadY) / (dz - S12.beadZ)) < Math.PI / 180, '准星差不多在正中'); assert.ok(dz < 0.305, '托底在眼睛后面'); }
  // 不带手也能建、能更新、能释放
  const camera = new THREE.PerspectiveCamera(), sg = createShotgun({}, { camera, layer: 3 });
  sg.update(1 / 60, true, false); sg.update(1 / 60, false, false); assert.equal(sg.root.parent, camera); sg.root.traverse((o) => { if (o.isMesh) assert.ok(o.layers.test(Object.assign(new THREE.Layers(), { mask: 1 << 3 })), o.name); });
  sg.dispose(); assert.equal(sg.root.parent, null);
});
