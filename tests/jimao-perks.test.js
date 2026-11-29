// 第十轮：丧尸围城的通关技能（src/jimao/perks.js、perk-run.js、perk-wheel.js、perk-carry.js）。
//   ① 存档：给、有没有、开关、版本、坏存档、全部都有；
//   ② 转盘：没拿到的里面均匀抽、动画之前就定了也存了、一次通关只抽一次、联机 / 零点突围 / 调试跳结算不抽；落点、角度、过了几格；
//   ③ 每个技能改了哪个数：步枪射速、换弹时间（步枪 / 手枪 / 冲锋枪 / 榴弹枪）、三连发的状态机、榴弹枪弹仓和连打、手持机枪的状态机、备弹无限；
//   ④ 联机房间里有别的真人、零点突围里一律不生效；一局开始时拍快照，打到一半改开关这一局不变。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { PERKS, PERK_IDS, PERK_TUNE, PERKS_KEY, PERKS_VERSION, PERK_TEXT, normalizePerks, loadPerks, savePerks, createPerkStore, createPerkRules, rollPerk, spinVerdict, applyPerkDebug, runBadge,
  burstInit, burstWant, burstAfter, fireTrim, carryInit, carryStep, carryRaise } from '../src/jimao/perks.js';
import { wheelPlan, wheelAt, segmentAt, ticksBetween, wheelSvg, PERK_ICONS, createPerkWheel } from '../src/jimao/perk-wheel.js';
import { wrapRifle, offerState, createPerks } from '../src/jimao/perk-run.js';
import { createCarry } from '../src/jimao/perk-carry.js';
import { createLauncher, LAUNCHER } from '../src/jimao/launcher.js';
import { createSmg, SMG } from '../src/jimao/smg.js';
import { PISTOL, createArsenal } from '../src/jimao/arsenal.js';
import { TWIN_HMG } from '../src/jimao/twin-hmg.js';

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => m.delete(k), raw: m }; };
const seq = (seed) => { let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 5; i++) r(); return r; };
const emitter = () => { const m = new Map(); return { on(n, f) { (m.get(n) || m.set(n, []).get(n)).push(f); }, off(n, f) { const l = m.get(n); if (l) { const i = l.indexOf(f); if (i >= 0) l.splice(i, 1); } }, emit(n, e) { for (const f of [...(m.get(n) || [])]) f(e); } }; };
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} ≈ ${b}`);

// ---------------------------------------------------------------- ① 存档
test('技能表：七个都在、名字和一句话效果齐全、每个都有图标；数值都在一张冻结的表里', () => {
  assert.deepEqual(PERK_IDS, ['rapid', 'reload', 'burst', 'shells', 'volley', 'hmg', 'ammo']);
  assert.deepEqual(PERKS.map((p) => p.name), ['快速射击', '快手换弹', '三连发', '榴弹无限', '榴弹三连发', '手持机枪', '弹药无限']);
  for (const p of PERKS) { assert.ok(p.line.length >= 6, p.id); assert.ok(PERK_ICONS[p.icon], `${p.id} 的图标`); assert.ok(Object.isFrozen(p)); }
  assert.ok(Object.isFrozen(PERK_TUNE) && Object.isFrozen(PERK_TUNE.hmg) && Object.isFrozen(PERK_TUNE.hmg.gun) && Object.isFrozen(PERK_TUNE.burst) && Object.isFrozen(PERK_TUNE.wheel));
  assert.ok(PERK_TUNE.rapid.fireRate > 1.2 && PERK_TUNE.rapid.fireRate < 1.45, '射速快三成上下');
  assert.ok(PERK_TUNE.reload.time > 0.55 && PERK_TUNE.reload.time < 0.75, '换弹短三分之一上下');
  assert.equal(PERK_TUNE.burst.shots, 3); assert.equal(PERK_TUNE.volley.mag, 3);
  assert.ok(PERK_TUNE.hmg.speed < 0.8 && PERK_TUNE.hmg.gun.spread > TWIN_HMG.spread * 2 && PERK_TUNE.hmg.gun.kick > TWIN_HMG.kick, '端着：走得慢、散布和后坐比架着大');
  assert.equal(PERKS_KEY, 'yunlan.jimao.perks.v1');
});

test('存档：给、有没有、开关都记进 localStorage；重新读出来一样', () => {
  const st = mem(), s = createPerkStore(st);
  assert.equal(s.runs, 0); assert.deepEqual(s.owned(), []); assert.equal(s.unowned().length, 7); assert.equal(s.allOwned, false);
  assert.equal(s.owns('rapid'), false); assert.equal(s.enabled('rapid'), false);
  assert.equal(s.toggle('rapid'), false, '没有的不能开关');
  assert.equal(s.grant('rapid'), true); assert.equal(s.grant('rapid'), false, '已经有了');
  assert.equal(s.grant('nope'), false, '不认识的不给');
  assert.equal(s.owns('rapid'), true); assert.equal(s.enabled('rapid'), true);
  assert.equal(s.toggle('rapid'), true); assert.equal(s.enabled('rapid'), false); assert.equal(s.owns('rapid'), true, '关了还是有');
  const again = createPerkStore(st);
  assert.equal(again.owns('rapid'), true); assert.equal(again.enabled('rapid'), false);
  again.toggle('rapid', true); assert.equal(createPerkStore(st).enabled('rapid'), true);
  const saved = JSON.parse(st.getItem(PERKS_KEY));
  assert.equal(saved.v, PERKS_VERSION); assert.equal(typeof saved.runs, 'number'); assert.deepEqual(Object.keys(saved.owned), ['rapid']);
  again.grant('ammo'); again.toggle('ammo', false); again.enableAll(); assert.equal(createPerkStore(st).enabled('ammo'), true, '恢复默认：全部打开');
});

test('坏存档 / 版本不对 / 读写会抛的 storage：都当空档，不抛；不认识的技能丢掉', () => {
  for (const bad of ['', 'x{', 'null', '[]', '42', '"str"', JSON.stringify({ v: 2, runs: 9, owned: { rapid: { on: true } } }), JSON.stringify({ runs: 3 })]) {
    const s = loadPerks(mem({ [PERKS_KEY]: bad })); assert.deepEqual(s, { v: 1, runs: 0, owned: {}, last: null }, bad);
  }
  const n = normalizePerks({ v: 1, runs: '3', owned: { rapid: { on: false, run: 2 }, hack: { on: true }, ammo: true, burst: 'x' }, last: { id: 'hmg', run: 3 } });
  assert.deepEqual(n.owned, { rapid: { on: false, run: 2 }, ammo: { on: true, run: 0 } });
  assert.equal(n.runs, 3); assert.equal(n.last, null, '「上次抽到」指着没有的技能：不要');
  assert.equal(normalizePerks({ v: 1, runs: -5, owned: [] }).runs, 0);
  const thrower = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  assert.deepEqual(loadPerks(thrower), { v: 1, runs: 0, owned: {}, last: null });
  assert.equal(savePerks(thrower, { v: 1, runs: 1, owned: {} }), false);
  const s = createPerkStore(thrower); assert.equal(s.grant('rapid'), true, '存不了也照给（这一次打开页面有效）'); assert.equal(s.owns('rapid'), true);
  assert.equal(createPerkStore(null).grant('burst'), true, '没有 storage 也不抛');
});

test('调试参数 ?perks=：reset / all / 技能 id / spin；首页的周目牌子', () => {
  const st = mem(), s = createPerkStore(st);
  assert.deepEqual(applyPerkDebug(s, 'rapid,burst'), { spin: false, granted: ['rapid', 'burst'], reset: false });
  assert.deepEqual(applyPerkDebug(s, 'reset,hmg,spin'), { spin: true, granted: ['hmg'], reset: true });
  assert.deepEqual(s.owned(), ['hmg']);
  assert.equal(applyPerkDebug(s, 'all').granted.length, 6); assert.equal(s.allOwned, true);
  assert.deepEqual(applyPerkDebug(s, ''), { spin: false, granted: [], reset: false });
  assert.equal(runBadge(mem()), '', '没通关过：没有牌子');
  assert.equal(runBadge(mem({ [PERKS_KEY]: JSON.stringify({ v: 1, runs: 1, owned: {} }) })), '周目 2');
  assert.equal(runBadge({ getItem() { throw new Error('x'); } }), '');
});

// ---------------------------------------------------------------- ② 转盘
test('抽技能：只在没拿到的里面抽、每个一样多；都有了返回 null', () => {
  const r = seq(42), count = Object.fromEntries(PERK_IDS.map((id) => [id, 0])), N = 14000;
  for (let i = 0; i < N; i++) count[rollPerk(PERK_IDS, r)]++;
  for (const id of PERK_IDS) near(count[id] / N, 1 / 7, 0.012, `${id} 的比例`);
  const left = ['burst', 'hmg', 'ammo'], c2 = { burst: 0, hmg: 0, ammo: 0 };
  for (let i = 0; i < 9000; i++) c2[rollPerk(left, r)]++;
  for (const id of left) near(c2[id] / 9000, 1 / 3, 0.02, id);
  assert.equal(rollPerk([], r), null);
  assert.equal(rollPerk(['x'], () => 0.9999999), 'x'); assert.equal(rollPerk(['a', 'b'], () => 1), 'b', '随机数给到 1 也不越界'); assert.equal(rollPerk(['a', 'b'], () => NaN), 'a');
});

test('通关一次：周目 +1、抽到的当场存进 localStorage（转盘转不转、刷新都不影响）；七次全拿到，第八次起「全部已解锁」', () => {
  const st = mem(), s = createPerkStore(st, { rnd: seq(7) }), got = [];
  for (let i = 1; i <= 7; i++) {
    const r = s.completeRun(); got.push(r.id);
    assert.equal(r.run, i); assert.equal(r.all, false);
    const disk = JSON.parse(st.getItem(PERKS_KEY));
    assert.equal(disk.runs, i); assert.ok(disk.owned[r.id], '还没看转盘，存档里已经有了'); assert.deepEqual(disk.last, { id: r.id, run: i, seen: false });
    assert.equal(createPerkStore(st).owns(r.id), true, '重新打开页面：还在，不会重抽');
  }
  assert.deepEqual([...got].sort(), [...PERK_IDS].sort(), '七次各不相同');
  assert.equal(s.allOwned, true);
  const r8 = s.completeRun(); assert.deepEqual(r8, { id: null, run: 8, all: true }); assert.equal(s.runs, 8);
  s.markSeen(); assert.equal(JSON.parse(st.getItem(PERKS_KEY)).last.seen, true);
});

test('这次结算抽不抽：真的单人打完丧尸围城才抽；联机、零点突围、截图局、控制台跳结算都不抽；调试参数 spin 放行', () => {
  const ok = { siege: true, realFinish: true };
  assert.deepEqual(spinVerdict(ok), { spin: true, why: 'ok' });
  assert.deepEqual(spinVerdict({ ...ok, siege: false }), { spin: false, why: 'mode' });
  assert.deepEqual(spinVerdict({ ...ok, room: true }), { spin: false, why: 'coop' });
  assert.deepEqual(spinVerdict({ ...ok, coopSeen: true }), { spin: false, why: 'coop' }, '这一局里来过别的真人');
  assert.deepEqual(spinVerdict({ ...ok, realFinish: false }), { spin: false, why: 'debug' }, 'game.finish() 直接跳到结算');
  assert.deepEqual(spinVerdict({ ...ok, shot: true }), { spin: false, why: 'debug' });
  assert.deepEqual(spinVerdict({ ...ok, realFinish: false, allowDebug: true }), { spin: true, why: 'ok' });
  assert.deepEqual(spinVerdict({ ...ok, room: true, allowDebug: true }), { spin: false, why: 'coop' }, '调试参数也不放行联机');
  assert.deepEqual(spinVerdict({ ...ok, done: true }), { spin: false, why: 'done' });
  assert.deepEqual(spinVerdict(), { spin: false, why: 'mode' });
  assert.equal(offerState({ verdict: { spin: true, why: 'ok' }, result: { id: 'rapid', run: 1, all: false } }), 'spin');
  assert.equal(offerState({ verdict: { spin: true, why: 'ok' }, result: { id: 'rapid', run: 1, all: false }, seen: true }), 'got');
  assert.equal(offerState({ verdict: { spin: true, why: 'ok' }, result: { id: null, run: 8, all: true } }), 'all');
  assert.equal(offerState({ verdict: { spin: false, why: 'coop' } }), 'coop');
  assert.equal(offerState({ verdict: { spin: false, why: 'debug' } }), 'none'); assert.equal(offerState({}), 'none');
});

test('转盘的落点：停在抽到的那一格里（离两边留着边），转够圈数；角度先往回带、再减速转到头；每过一道格子边算一声', () => {
  const r = seq(3), n = 7;
  for (let i = 0; i < n; i++) for (let k = 0; k < 40; k++) {
    const p = wheelPlan(n, i, { rnd: r });
    assert.equal(segmentAt(n, p.final), i, `第 ${i} 格`);
    const inSeg = p.local / p.seg - i; assert.ok(inSeg >= PERK_TUNE.wheel.margin - 1e-9 && inSeg <= 1 - PERK_TUNE.wheel.margin + 1e-9, '不贴着格子边');
    assert.ok(p.final >= PERK_TUNE.wheel.turns * 360 && p.final < (PERK_TUNE.wheel.turns + 1) * 360);
  }
  const p = wheelPlan(n, 4, { rnd: () => 0.5 }), W = PERK_TUNE.wheel;
  assert.equal(wheelAt(p, 0).angle, 0);
  assert.ok(wheelAt(p, W.windup * 0.6).angle < 0, '起手往回带');
  near(wheelAt(p, W.windup).angle, -W.back, 1e-6);
  let last = -Infinity, speed0 = 0, speed1 = 0;
  for (let t = W.windup; t <= W.seconds + 1e-9; t += 0.05) { const a = wheelAt(p, t).angle; assert.ok(a >= last - 1e-9, '只往前转'); if (t < W.windup + 0.06) speed0 = wheelAt(p, t + 0.05).angle - a; if (t > W.seconds - 0.11) speed1 = Math.max(speed1, wheelAt(p, t + 0.05).angle - a); last = a; }
  assert.ok(speed0 > speed1 * 50, '越转越慢');
  const end = wheelAt(p, W.seconds); assert.equal(end.done, true); near(end.angle, p.final, 1e-6);
  assert.equal(wheelAt(p, 99).angle, p.final);
  const lastSec = p.final - wheelAt(p, W.seconds - 1).angle; assert.ok(lastSec > 3 && lastSec < 60, `最后一秒还在慢慢蹭（${lastSec.toFixed(1)} 度）`);
  assert.equal(ticksBetween(7, 0, 360), 7); assert.equal(ticksBetween(7, 10, 20), 0); assert.equal(ticksBetween(7, 50, 52), 1);
  // 盘面：七格都在，已经有的标成暗的
  const svg = wheelSvg(PERKS, new Set(['rapid', 'ammo']));
  for (const q of PERKS) assert.ok(svg.includes(q.name));
  assert.equal((svg.match(/jw-seg[^"]* had/g) || []).length, 2);
  assert.equal(createPerkWheel({ doc: null }).open({ id: 'rapid' }), false, '没有 DOM（测试环境）：什么都不做');
});

// ---------------------------------------------------------------- ③ 每个技能
const rulesWith = (ids, { blocked = () => false } = {}) => { const s = createPerkStore(mem()); for (const id of ids) s.grant(id); const r = createPerkRules(s, { blocked }); r.arm(); return { s, r }; };

test('钩子：没有技能时全部原样；rate / mul / spend / num 各管各的', () => {
  const none = rulesWith([]).r;
  for (const k of ['rifle', 'pistol', 'smg', 'launcher', 'shotgun']) { assert.equal(none.rate('reload', k), 1); assert.equal(none.rate('fire', k), 1); assert.equal(none.spend(k, 5), 5); assert.equal(none.mul('reload', k), 1); }
  assert.equal(none.num('launcherMag', 1), 1); assert.equal(none.num('launcherGap', 0.35), 0.35); assert.equal(none.num('whatever', 9), 9);
  const all = rulesWith(PERK_IDS).r;
  for (const k of ['rifle', 'pistol', 'smg', 'shotgun']) { near(all.mul('reload', k), 0.65, 1e-9, `${k} 换弹时间`); assert.equal(all.spend(k, 5), 0, `${k} 备弹不扣`); }
  near(all.rate('fire', 'rifle'), 1.3, 1e-9); assert.equal(all.rate('fire', 'smg'), 1, '射速只加步枪'); assert.equal(all.rate('fire', 'pistol'), 1);
  near(all.mul('reload', 'launcher'), 0.65 * PERK_TUNE.volley.reload, 1e-9, '榴弹枪：快手换弹 × 装三发的慢');
  assert.equal(all.num('launcherMag', 1), 3); assert.equal(all.num('launcherGap', 0.35), PERK_TUNE.volley.gap);
  const shells = rulesWith(['shells']).r; assert.equal(shells.spend('launcher', 1), 0); assert.equal(shells.spend('rifle', 30), 30, '榴弹无限不管子弹');
  const ammo = rulesWith(['ammo']).r; assert.equal(ammo.spend('launcher', 1), 1, '弹药无限不管榴弹'); assert.equal(ammo.spend('smg', 25), 0);
  near(rulesWith(['volley']).r.mul('reload', 'launcher'), PERK_TUNE.volley.reload, 1e-9);
});

/** 一把假步枪：开火、冷却、换弹的做法照着原游戏那一段（每帧冷却减 dt，≤ 0 就打、每发加 60 / rpm，一帧最多三发；换弹 2.1 秒，1.3 秒时装上） */
function fakeRifle() {
  const k = { cooldown: 0, reload: null, t: 0 }, inp = { fire: false, wantReload: false };
  const r = { ammo: 30, magSize: 30, reserve: 90, rpm: 720, anim: k, debug: {}, shots: [], seen: [],
    update(dt) {
      k.t += dt; r.seen.push(inp.fire);
      if (inp.wantReload && !k.reload && r.ammo < r.magSize && r.reserve > 0) k.reload = { t: 0, T: 2.1, f: {} };
      inp.wantReload = false;
      if (k.reload) { const q = k.reload; q.t += dt; if (q.t >= 1.3 && !q.f.in) { q.f.in = 1; const take = Math.min(r.magSize - r.ammo, r.reserve); r.ammo += take; r.reserve -= take; } if (q.t >= q.T) k.reload = null; }
      k.cooldown -= dt;
      if (inp.fire && !k.reload && r.ammo > 0) { let n = 0; for (; k.cooldown <= 0 && r.ammo > 0 && n < 3;) { r.ammo--; r.shots.push(k.t); k.cooldown += 60 / r.rpm; n++; } }
      if (k.cooldown < 0) k.cooldown = Math.max(k.cooldown, -1e-3);
    } };
  return { r, k, inp };
}
const hold = (rifle, inp, secs, dt = 1 / 60, each = null) => { for (let t = 0; t < secs - 1e-9; t += dt) { each?.(t); rifle.update(dt); } };

test('快速射击：步枪两发之间从 1/12 秒缩到约 1/15.6 秒（帧率高低都一样），别的没动', () => {
  for (const dt of [1 / 120, 1 / 60, 1 / 30, 1 / 20]) {
    const base = fakeRifle(); wrapRifle(base.r, { input: () => base.inp, rules: rulesWith([]).r }); base.inp.fire = true; base.r.ammo = base.r.magSize = 999; hold(base.r, base.inp, 2, dt);
    const fast = fakeRifle(); wrapRifle(fast.r, { input: () => fast.inp, rules: rulesWith(['rapid']).r }); fast.inp.fire = true; fast.r.ammo = fast.r.magSize = 999; hold(fast.r, fast.inp, 2, dt);
    near(base.r.shots.length, 24, 1.01, `原来两秒 24 发（dt ${dt.toFixed(4)}）`);
    near(fast.r.shots.length, 24 * 1.3, 1.6, `快三成（dt ${dt.toFixed(4)}）`);
    assert.equal(fast.r.reserve, 90, '备弹没动');
  }
  near(fireTrim(1, 720, 1.3), (60 / 720) * (1 - 1 / 1.3), 1e-12); assert.equal(fireTrim(0, 720, 1.3), 0); assert.equal(fireTrim(2, 720, 1), 0);
});

test('快手换弹：步枪换弹 2.1 秒 → 约 1.37 秒，装弹的时刻跟着提前', () => {
  const time = (rules) => { const f = fakeRifle(); wrapRifle(f.r, { input: () => f.inp, rules }); f.r.ammo = 5; f.inp.wantReload = true; let t = 0, inAt = -1; f.r.update(1 / 120); while (f.k.reload && t < 5) { f.r.update(1 / 120); t += 1 / 120; if (inAt < 0 && f.r.ammo === 30) inAt = t; } return { t, inAt }; };
  const a = time(rulesWith([]).r), b = time(rulesWith(['reload']).r);
  near(a.t, 2.1, 0.03, '原来'); near(b.t, 2.1 * 0.65, 0.03, '快手换弹'); near(b.inAt / a.inAt, 0.65, 0.02, '装上弹匣的时刻');
});

test('三连发的状态机：一扣三发、打完歇一下才认下一扣、按住不放一组一组打；没子弹 / 在换弹 / 拖太久这一组就算了', () => {
  const T = PERK_TUNE.burst, B = burstInit();
  assert.equal(burstWant(B, false), false); assert.equal(B.phase, 'idle');
  assert.equal(burstWant(B, true), true); assert.equal(B.phase, 'firing'); assert.equal(B.left, 3);
  burstAfter(B, { shots: 1, dt: 0.016 }); assert.equal(B.left, 2);
  assert.equal(burstWant(B, false), true, '松开了这一组也打完');
  burstAfter(B, { shots: 1, dt: 0.016 }); burstAfter(B, { shots: 1, dt: 0.016 });
  assert.equal(B.phase, 'gap'); assert.equal(burstWant(B, true), false, '歇着的时候不打');
  burstAfter(B, { dt: T.gap / 2 }); assert.equal(B.phase, 'gap'); burstAfter(B, { dt: T.gap / 2 + 1e-6 }); assert.equal(B.phase, 'idle');
  assert.equal(burstWant(B, true), true, '还按着：下一组');
  burstAfter(B, { shots: 1, dt: 0.016, canFire: false }); assert.equal(B.phase, 'gap', '打不出来了');
  const C = burstInit(); burstWant(C, true); burstAfter(C, { dt: T.timeout + 0.01 }); assert.equal(C.phase, 'gap', '拖太久');
});

test('三连发接到步枪上：点一下正好三发、组内间隔按 1080 发 / 分；按住两秒是一组一组的；全自动档不受影响；切枪途中不替玩家按扳机', () => {
  const mk = (ids, mode = 'burst', busy = () => false) => { const f = fakeRifle(), B = burstInit(); wrapRifle(f.r, { input: () => f.inp, rules: rulesWith(ids).r, mode: () => mode, B, busy }); return { ...f, B }; };
  const tap = mk(['burst']);
  hold(tap.r, tap.inp, 1, 1 / 120, (t) => { tap.inp.fire = t < 0.03; });
  assert.equal(tap.r.shots.length, 3, '点一下三发');
  near(tap.r.shots[1] - tap.r.shots[0], 60 / PERK_TUNE.burst.rpm, 0.01, '组内间隔'); near(tap.r.shots[2] - tap.r.shots[1], 60 / PERK_TUNE.burst.rpm, 0.01);
  assert.equal(tap.inp.fire, false, '真实的扳机状态原样还回去');
  const held = mk(['burst']); held.inp.fire = true; hold(held.r, held.inp, 2, 1 / 120);
  assert.equal(held.r.shots.length % 3 === 0 || held.B.phase === 'firing', true);
  const gaps = held.r.shots.slice(1).map((t, i) => t - held.r.shots[i]), long = gaps.filter((g) => g > 0.15), short = gaps.filter((g) => g <= 0.15);
  assert.ok(long.length >= 4 && short.length >= long.length * 2 - 1, `一组一组（${held.r.shots.length} 发，${long.length} 个间歇）`);
  assert.ok(held.r.shots.length < 24 * 1.3 && held.r.shots.length >= 15, '按住的总射速比全自动低一点');
  const auto = mk(['burst'], 'auto'); auto.inp.fire = true; hold(auto.r, auto.inp, 2, 1 / 60); near(auto.r.shots.length, 24, 1.01, '全自动档：原来的射速');
  const none = mk([], 'burst'); none.inp.fire = true; hold(none.r, none.inp, 2, 1 / 60); near(none.r.shots.length, 24, 1.01, '没有这个技能：切不到三连发');
  // 最后两发：打完就停，不会倒欠
  const last = mk(['burst']); last.r.ammo = 2; hold(last.r, last.inp, 1, 1 / 120, (t) => { last.inp.fire = t < 0.03; }); assert.equal(last.r.shots.length, 2); assert.equal(last.r.ammo, 0);
  // 切枪途中（arsenal 把开火挡掉了）：这一组作废，枪看不到开火
  let sw = false; const q = mk(['burst'], 'burst', () => sw); q.inp.fire = true; q.r.update(1 / 120); assert.equal(q.r.shots.length, 1); sw = true; q.inp.fire = false; q.r.seen.length = 0; hold(q.r, q.inp, 0.3, 1 / 120);
  assert.equal(q.r.shots.length, 1); assert.ok(q.r.seen.every((v) => v === false));
});

test('弹药无限（步枪）：换弹装满、备弹一发不少；不够一匣时垫到一匣；这一局步枪还没拿到时不管', () => {
  const f = fakeRifle(); wrapRifle(f.r, { input: () => f.inp, rules: rulesWith(['ammo']).r }); f.r.ammo = 0; f.inp.wantReload = true; hold(f.r, f.inp, 2.3);
  assert.equal(f.r.ammo, 30); assert.equal(f.r.reserve, 90);
  f.r.reserve = 4; f.r.update(1 / 60); assert.equal(f.r.reserve, 30);
  const g = fakeRifle(); wrapRifle(g.r, { input: () => g.inp, rules: rulesWith(['ammo']).r, locked: () => true }); g.r.ammo = 0; g.r.reserve = 0; hold(g.r, g.inp, 0.5); assert.equal(g.r.reserve, 0, '还锁着：不凭空给子弹');
  const h = fakeRifle(); wrapRifle(h.r, { input: () => h.inp, rules: rulesWith([]).r }); h.r.ammo = 0; h.inp.wantReload = true; hold(h.r, h.inp, 2.3); assert.equal(h.r.reserve, 60, '没有技能：照扣');
  const undo = wrapRifle(h.r, { input: () => h.inp, rules: rulesWith([]).r }); const wrapped = h.r.update; undo(); assert.notEqual(h.r.update, wrapped, '能还原');
});

/** 榴弹枪 / 冲锋枪用的最小环境 */
function gunWorld(perks) {
  const pressed = new Set(), log = [], camera = new THREE.PerspectiveCamera(74, 1.6, 0.01, 10);
  const G = { perks, input: { look: { dx: 0, dy: 0 }, fire: false, ads: false, pressed: (a) => pressed.has(a), down: () => false }, player: { vel: new THREE.Vector3(), onGround: true, sprinting: false, addRecoil() {}, addShake() {} },
    events: { emit: (n, e) => log.push([n, e]) }, actions: { launched: 0, launch() { this.launched++; return true; } }, combat: { playerShot: () => null }, fx: {}, render: {} };
  return { G, pressed, log, camera };
}
function reloadSeconds(update, state, dt = 1 / 120) { let t = 0; while (state.reload && t < 9) { update(dt); t += dt; } return t; }

test('榴弹枪：没有技能时一发一装、1.9 秒；快手换弹 1.24 秒；榴弹无限备弹不减；榴弹三连发装三发、一扣连着打出去、装填慢四成', () => {
  // 原样
  { const w = gunWorld(null), gl = createLauncher(w.G, { camera: w.camera }), S = gl.state;
    assert.equal(S.ammo, 1); assert.equal(gl.mag, 1);
    w.pressed.add('fire'); gl.update(1 / 60, true, false); w.pressed.clear(); assert.equal(w.G.actions.launched, 1); assert.equal(S.ammo, 0);
    assert.equal(gl.startReload(), true); near(reloadSeconds((dt) => gl.update(dt, true, false), S), LAUNCHER.reload, 0.03); assert.equal(S.ammo, 1); assert.equal(S.reserve, LAUNCHER.reserve - 1); }
  // 快手换弹 + 榴弹无限
  { const w = gunWorld(rulesWith(['reload', 'shells']).r), gl = createLauncher(w.G, { camera: w.camera }), S = gl.state; S.ammo = 0;
    gl.startReload(); near(reloadSeconds((dt) => gl.update(dt, true, false), S), LAUNCHER.reload * 0.65, 0.03, '快手换弹'); assert.equal(S.ammo, 1); assert.equal(S.reserve, LAUNCHER.reserve, '备弹不减'); }
  // 榴弹三连发
  { const w = gunWorld(rulesWith(['volley']).r), gl = createLauncher(w.G, { camera: w.camera }), S = gl.state;
    gl.reset(); assert.equal(S.ammo, 3, '捡到时弹仓里三发'); assert.equal(gl.mag, 3);
    const at = []; w.pressed.add('fire');
    for (let t = 0; t < 1; t += 1 / 120) { const n = w.G.actions.launched; gl.update(1 / 120, true, false); w.pressed.clear(); if (w.G.actions.launched > n) at.push(t); if (S.reload) break; }
    assert.equal(at.length, 3, '一扣三发'); near(at[1] - at[0], PERK_TUNE.volley.gap, 0.02); near(at[2] - at[1], PERK_TUNE.volley.gap, 0.02); assert.equal(S.ammo, 0);
    S.reload = null; gl.startReload(); near(reloadSeconds((dt) => gl.update(dt, true, false), S), LAUNCHER.reload * PERK_TUNE.volley.reload, 0.04, '装三发慢一点');
    assert.equal(S.ammo, 3); assert.equal(S.reserve, LAUNCHER.reserve - 3, '没有榴弹无限：照扣三发');
    S.reserve = 2; S.ammo = 0; gl.startReload(); reloadSeconds((dt) => gl.update(dt, true, false), S); assert.equal(S.ammo, 2, '备弹不够三发：有几发装几发'); assert.equal(S.reserve, 0);
    // 换到一半切走 / 正在切枪：剩下的不自己打出去
    S.ammo = 3; S.cool = 0; w.pressed.add('fire'); gl.update(1 / 120, true, false); w.pressed.clear(); const n = w.G.actions.launched; for (let i = 0; i < 60; i++) gl.update(1 / 120, true, true); assert.equal(w.G.actions.launched, n, '切枪途中不连打'); }
  // 三连发 + 无限：三发打完再装还是三发，备弹不减
  { const w = gunWorld(rulesWith(['volley', 'shells']).r), gl = createLauncher(w.G, { camera: w.camera }), S = gl.state; gl.reset(); S.ammo = 0; gl.startReload(); reloadSeconds((dt) => gl.update(dt, true, false), S); assert.equal(S.ammo, 3); assert.equal(S.reserve, LAUNCHER.reserve); }
});

test('冲锋枪、手枪：快手换弹让换弹短三分之一；弹药无限备弹不减；没有技能时和原来一样', async () => {
  const smgTime = (perks) => { const w = gunWorld(perks), g = createSmg(w.G, { camera: w.camera }), S = g.state; S.ammo = 3; g.startReload(); const t = reloadSeconds((dt) => g.update(dt, true, false), S); return { t, S }; };
  const a = smgTime(null), b = smgTime(rulesWith(['reload']).r), c = smgTime(rulesWith(['ammo']).r);
  near(a.t, SMG.reload, 0.03); assert.equal(a.S.reserve, SMG.reserve - (SMG.mag - 3));
  near(b.t, SMG.reload * 0.65, 0.03); assert.equal(b.S.ammo, SMG.mag);
  near(c.t, SMG.reload, 0.03); assert.equal(c.S.reserve, SMG.reserve, '备弹不减'); assert.equal(c.S.ammo, SMG.mag);
  // 手枪（在 arsenal 里）
  const pistol = (perks) => {
    const camera = new THREE.PerspectiveCamera(74, 1.6, 0.01, 10), pressed = new Set();
    const rifle = { name: '步枪', ammo: 30, magSize: 30, reserve: 150, state: 'idle', ads: 0, spread: 0.01, update() {}, reset() {}, setVisible() {}, addAmmo() {}, snap() {} };
    const G = { perks, weapon: rifle, player: { pos: new THREE.Vector3(), vel: new THREE.Vector3(), onGround: true, sprinting: false, addRecoil() {}, addShake() {} }, enemies: { list: [] }, game: { state: 'playing' },
      input: { look: { dx: 0, dy: 0 }, fire: false, ads: false, pressed: (k) => pressed.has(k), down: () => false }, events: { emit() {} }, combat: { playerShot: () => null }, fx: {}, physics: { lineOfSight: () => true }, render: {} };
    const ar = createArsenal(G, { camera }); G.rifle = rifle; G.weapon = ar;
    ar.select('pistol'); for (let i = 0; i < 120; i++) ar.update(1 / 60);
    assert.equal(ar.current, 'pistol');
    ar.pistol.ammo = 4; assert.equal(ar.startReload(), true);
    let t = 0; while (ar.pistol.reload && t < 5) { ar.update(1 / 120); t += 1 / 120; }
    return { t, P: ar.pistol };
  };
  const p0 = pistol(null), p1 = pistol(rulesWith(['reload']).r), p2 = pistol(rulesWith(['ammo']).r);
  near(p0.t, PISTOL.reload, 0.03); assert.equal(p0.P.reserve, PISTOL.reserve - 8);
  near(p1.t, PISTOL.reload * 0.65, 0.03); assert.equal(p1.P.ammo, PISTOL.mag);
  assert.equal(p2.P.reserve, PISTOL.reserve, '备弹不减'); assert.equal(p2.P.ammo, PISTOL.mag);
});

test('手持机枪的状态机：枪架上 → 卸下（半秒多）→ 端着 → 放回 → 枪架上；条件不满足（落稳、坐上载具、阵亡……）不管在哪一步都马上回枪架', () => {
  const T = PERK_TUNE.hmg, C = carryInit();
  assert.equal(carryStep(C, { dt: 0.1 }), null); assert.equal(C.state, 'mounted');
  assert.equal(carryStep(C, { take: true, ok: false }), null, '不能用的时候卸不下来');
  assert.equal(carryStep(C, { take: true }), 'lift'); assert.equal(C.state, 'lifting'); assert.equal(carryRaise(C), 0);
  assert.equal(carryStep(C, { dt: T.lift / 2, drop: true }), null, '正卸着：再按不管'); near(carryRaise(C), 0.5, 1e-9);
  assert.equal(carryStep(C, { dt: T.lift / 2 + 1e-6 }), 'ready'); assert.equal(C.state, 'carried'); assert.equal(carryRaise(C), 1);
  assert.equal(carryStep(C, { dt: 1, take: true }), null, '端着的时候「卸下」不算数');
  assert.equal(carryStep(C, { drop: true }), 'lower'); assert.equal(C.state, 'lowering');
  assert.equal(carryStep(C, { dt: T.lower + 1e-6 }), 'home'); assert.equal(C.state, 'mounted'); assert.equal(carryRaise(C), 0);
  for (const s of ['lifting', 'carried', 'lowering']) { const D = { state: s, t: 0.1 }; assert.equal(carryStep(D, { dt: 0.016, ok: false }), 'home', s); assert.equal(D.state, 'mounted'); }
});

/** 手持机枪用的最小环境：一座机枪台（枪架上的枪只要一个能藏起来的 root） */
function carryWorld({ active = () => true } = {}) {
  const ev = emitter(), camera = new THREE.PerspectiveCamera(74, 1.6, 0.01, 200); camera.position.set(0, 31.6, 0); camera.updateMatrixWorld(true);
  const shots = [], weapon = { visible: true, updates: 0, setVisible(v) { this.visible = v; }, update() { this.updates++; } };
  const mountGun = { gun: { root: new THREE.Group() } };
  const e = { id: 'A-0', name: '机枪阵地', geo: { y: 30, foot: new THREE.Vector3(2, 30, 0) }, gun: mountGun };
  const roofGun = { list: [e], active: false, current: null, dismounts: 0, dismount() { this.active = false; this.current = null; this.dismounts++; } };
  const siege = { enabled: true, state: { landed: false, pin: null }, demo: { running: false } }, director = { riding: false };
  const G = { speedMul: 1, weapon, weaponHold: false, game: { state: 'playing' }, events: ev, hud: { said: [], message(t) { this.said.push(t); }, radio(t) { this.said.push(t); } },
    player: { pos: new THREE.Vector3(1, 30, 0), vel: new THREE.Vector3(), alive: true, pitch: 0, yaw: 0, addShake() {} },
    input: { fire: false, ads: true, sprint: true, down: () => false, pressed: () => false }, combat: { playerShot(o, d, opt) { shots.push(opt); return null; } }, zombies: { pool: [] }, fx: {}, render: {} };
  const carry = createCarry(G, { camera, layer: 3, roofGun, siege, director, active });
  return { G, carry, roofGun, siege, director, e, shots, weapon, camera };
}

test('手持机枪接到游戏上：梯子口按一下卸下来——枪架空了、手里的枪收起来不能切、走得慢；端稳了才打得出来，散布大、照样过热；再按一下放回去全部还原', () => {
  const w = carryWorld(), { G, carry } = w, T = PERK_TUNE.hmg;
  assert.equal(carry.hint, 'take'); assert.equal(carry.carrying, false);
  G.player.pos.set(9, 30, 0); assert.equal(carry.hint, null, '离梯子口远了：够不着'); carry.update(1 / 60, { key: true }); assert.equal(carry.carrying, false);
  G.player.pos.set(1, 30, 0);
  carry.update(1 / 60, { key: true });
  assert.equal(carry.state, 'lifting'); assert.equal(carry.carrying, true); assert.equal(carry.ready, false);
  assert.equal(w.e.gun.gun.root.visible, false, '枪架上空了'); assert.equal(w.weapon.visible, false); assert.equal(G.weaponHold, true); assert.ok(w.weapon.updates >= 10, '收枪前让它自己回到端着的姿势');
  near(G.speedMul, T.speed, 1e-9); G.speedMul = 0.8; near(G.speedMul, 0.8 * T.speed, 1e-9, '丧尸围城照常写它的速度，读出来再乘一次');
  assert.equal(carry.root.visible, true);
  let layers = 0; carry.root.traverse((o) => { if (o.isMesh) { layers++; assert.equal(o.layers.mask, 1 << 3, '画在枪那一层'); } }); assert.ok(layers > 8, '模型建出来了');
  G.input.fire = true; carry.update(1 / 60); assert.equal(w.shots.length, 0, '还没端稳：打不出来');
  for (let i = 0; i < 40; i++) carry.update(1 / 60);
  assert.equal(carry.state, 'carried'); assert.equal(carry.hint, 'drop');
  const n0 = w.shots.length; for (let i = 0; i < 60; i++) carry.update(1 / 60);
  near(w.shots.length - n0, T.gun.rate, 1.01, '一秒打几发'); assert.equal(w.shots.at(-1).damage, TWIN_HMG.damage); assert.ok(carry.heat > 0.1, '在涨热');
  assert.equal(carry.gun.cfg.spread, T.gun.spread); assert.equal(carry.gun.cfg.assistCone, 0, '没有辅助瞄准');
  for (let i = 0; i < 60 * 12 && !carry.gun.overheated; i++) carry.update(1 / 60);
  assert.equal(carry.gun.overheated, true, '连打会过热');
  G.input.fire = false;
  carry.update(1 / 60, { key: true }); assert.equal(carry.state, 'lowering');
  for (let i = 0; i < 40; i++) carry.update(1 / 60);
  assert.equal(carry.state, 'mounted'); assert.equal(w.e.gun.gun.root.visible, true, '枪回到枪架上'); assert.equal(w.weapon.visible, true); assert.equal(G.weaponHold, false);
  assert.equal(G.speedMul, 0.8, '速度还原成丧尸围城写的那个数'); assert.equal(Object.getOwnPropertyDescriptor(G, 'speedMul').get, undefined, '不再包着');
  assert.equal(carry.root.visible, false);
  assert.ok(G.hud.said.some((t) => /卸下来了/.test(t)) && G.hud.said.some((t) => /放回枪架/.test(t)));
});

test('手持机枪：正架着枪时按键是先下台再卸；飞机落稳、坐上载具、离开屋面、被按住、阵亡、读档——枪自己回枪架；没有这个技能按了没用', () => {
  const up = (w) => { w.carry.update(1 / 60, { key: true }); for (let i = 0; i < 40; i++) w.carry.update(1 / 60); assert.equal(w.carry.state, 'carried'); };
  { const w = carryWorld(); w.G.player.pos.set(40, 30, 0); w.roofGun.active = true; w.roofGun.current = w.e; w.carry.update(1 / 60, { key: true }); assert.equal(w.roofGun.dismounts, 1); assert.equal(w.carry.carrying, true); }
  for (const [name, breakIt] of [['飞机落稳', (w) => { w.siege.state.landed = true; }], ['坐上载具', (w) => { w.director.riding = true; }], ['下楼了', (w) => { w.G.player.pos.y = 26; }],
    ['被扑袭者按住', (w) => { w.siege.state.pin = {}; }], ['不在打了', (w) => { w.G.game.state = 'paused'; }], ['换成零点突围', (w) => { w.siege.enabled = false; }]]) {
    const w = carryWorld(); up(w); breakIt(w); w.carry.update(1 / 60);
    assert.equal(w.carry.state, 'mounted', name); assert.equal(w.e.gun.gun.root.visible, true, name); assert.equal(w.G.weaponHold, false, name); assert.equal(w.G.speedMul, 1, name);
    if (name !== '坐上载具') assert.equal(w.weapon.visible, true, name); else assert.equal(w.weapon.visible, false, '坐在载具上：步枪照旧藏着');
  }
  { const w = carryWorld(); up(w); w.G.events.emit('player:dead', {}); assert.equal(w.carry.state, 'mounted'); assert.equal(w.G.speedMul, 1); }
  { const w = carryWorld(); up(w); w.carry.reset(); assert.equal(w.carry.state, 'mounted'); assert.equal(w.G.weaponHold, false); }
  { let on = false; const w = carryWorld({ active: () => on }); assert.equal(w.carry.hint, null); w.carry.update(1 / 60, { key: true }); assert.equal(w.carry.carrying, false, '没有技能');
    on = true; up(w); on = false; w.carry.update(1 / 60); assert.equal(w.carry.state, 'mounted', '技能失效（房间里来了别的真人）：马上放回'); }
});

// ---------------------------------------------------------------- ④ 什么时候生效、整条线接起来
test('一局开始时拍快照：关着的不算；打到一半去设置里改，这一局不变，下一局才变', () => {
  const s = createPerkStore(mem()); s.grant('rapid'); s.grant('ammo'); s.toggle('ammo', false);
  const r = createPerkRules(s); assert.deepEqual(r.list(), [], '还没开打');
  assert.deepEqual(r.arm(), ['rapid']); assert.equal(r.active('rapid'), true); assert.equal(r.active('ammo'), false);
  s.toggle('rapid', false); s.toggle('ammo', true); s.grant('burst');
  assert.equal(r.active('rapid'), true, '这一局不变'); assert.equal(r.active('ammo'), false); assert.equal(r.active('burst'), false, '这一局里刚拿到的下一局才有');
  r.arm(); assert.deepEqual(r.list(), ['burst', 'ammo']);
});

test('联机房间里有别的真人 / 零点突围：所有钩子都回到原样，一个技能都不生效', () => {
  let stop = false; const { r } = rulesWith(PERK_IDS, { blocked: () => stop });
  assert.equal(r.list().length, 7);
  stop = true;
  assert.deepEqual(r.list(), []); for (const id of PERK_IDS) assert.equal(r.active(id), false, id);
  for (const k of ['rifle', 'pistol', 'smg', 'launcher']) { assert.equal(r.rate('reload', k), 1); assert.equal(r.rate('fire', k), 1); assert.equal(r.spend(k, 7), 7); }
  assert.equal(r.num('launcherMag', 1), 1); assert.equal(r.num('launcherGap', 0.35), 0.35);
  const f = fakeRifle(); wrapRifle(f.r, { input: () => f.inp, rules: r, mode: () => 'burst' }); f.inp.fire = true; f.r.ammo = f.r.magSize = 999; hold(f.r, f.inp, 2);
  near(f.r.shots.length, 24, 1.01, '步枪：原来的射速，三连发也没有'); assert.equal(f.r.reserve, 90);
  stop = false; assert.equal(r.list().length, 7, '人走了又生效');
});

/** 整条线：假的游戏（事件、任务阶段、联机、丧尸围城开关），没有 DOM */
function perkGame({ storage = mem(), params = {}, rnd = seq(11) } = {}) {
  const ev = emitter(), camera = new THREE.PerspectiveCamera(74, 1.6, 0.01, 200), f = fakeRifle(), said = [];
  const coop = { inRoom: false, humans: 0 }, siege = { enabled: true, state: {}, demo: {} }, director = { riding: false, state: { phase: 'play' } };
  const weapon = { current: 'rifle', switching: false, locked: [], get magSize() { return this.current === 'launcher' ? 1 : 30; }, setVisible() {}, update() {} };
  const G = { events: ev, rifle: f.r, weapon, input: f.inp, game: { state: 'playing' }, level: { resets: 0, onReset() { this.resets++; } }, hud: { message: (t) => said.push(t), radio: (t) => said.push(t) },
    player: { pos: new THREE.Vector3(), vel: new THREE.Vector3(), alive: true } };
  const perks = createPerks(G, { camera, storage, params, siege, director, coop: () => coop, doc: null, win: null, rnd });
  G.perks = perks;
  const finish = (real = true) => { director.state.phase = real ? 'end' : 'ride'; G.game.state = 'complete'; ev.emit('game:state', { state: 'complete', prev: 'playing' }); };
  const restart = () => { G.level.onReset(); director.state.phase = 'play'; G.game.state = 'playing'; ev.emit('game:state', { state: 'playing', prev: 'intro' }); };
  return { G, perks, storage, coop, siege, director, f, said, finish, restart, weapon };
}

test('整条线 · 单人通关：结算那一下抽一个、存进存档、周目 +1；同一局不会抽第二次；这一局还没有效果，下一局开打才生效并提示一行', () => {
  const g = perkGame();
  assert.deepEqual(g.perks.live, [], '一周目：什么都没有');
  g.finish(true);
  const r = g.perks.run.result; assert.ok(r && PERK_IDS.includes(r.id)); assert.equal(r.run, 1); assert.deepEqual(r.had, []);
  assert.deepEqual(g.perks.run.verdict, { spin: true, why: 'ok' });
  const disk = JSON.parse(g.storage.getItem(PERKS_KEY)); assert.equal(disk.runs, 1); assert.deepEqual(Object.keys(disk.owned), [r.id]); assert.equal(disk.last.seen, false, '转盘还没看');
  g.G.events.emit('game:state', { state: 'complete', prev: 'playing' });
  assert.equal(createPerkStore(g.storage).runs, 1, '同一局再来一次结算事件：不重抽'); assert.equal(g.perks.store.owned().length, 1);
  assert.deepEqual(g.perks.live, [], '这一局不生效');
  g.restart(); assert.deepEqual(g.perks.live, [r.id], '下一局生效');
  for (let i = 0; i < 60 * 4; i++) g.perks.update(1 / 60);
  assert.ok(g.said.some((t) => t.includes('技能生效') && t.includes(PERKS.find((p) => p.id === r.id).name)), '开打提示一行');
  assert.ok(g.said.some((t) => t.includes('上一局转盘抽到')), '转盘没看完就走了：下一局告诉一声'); assert.equal(g.perks.store.last.seen, true);
  // 第二次通关：只在没有的里面抽
  g.finish(true); const r2 = g.perks.run.result; assert.notEqual(r2.id, r.id); assert.equal(r2.run, 2); assert.deepEqual(r2.had, [r.id]); assert.equal(g.perks.run.used, true, '这一局用了技能：结算页标「技能加成」');
});

test('整条线 · 不抽的几种：控制台 game.finish() 跳结算、截图局、联机房间里、这一局来过别的真人、零点突围；?perks=spin 放行调试结算', () => {
  { const g = perkGame(); g.finish(false); assert.equal(g.perks.run.result, null); assert.equal(g.perks.run.verdict.why, 'debug'); assert.equal(g.storage.getItem(PERKS_KEY), null, '存档没动'); }
  { const g = perkGame({ params: { shot: '1' } }); g.finish(true); assert.equal(g.perks.run.result, null); assert.equal(g.perks.run.verdict.why, 'debug'); }
  { const g = perkGame(); g.coop.inRoom = true; g.coop.humans = 1; g.finish(true); assert.equal(g.perks.run.verdict.why, 'coop'); assert.equal(g.perks.run.result, null); }
  { const g = perkGame(); g.coop.inRoom = true; g.coop.humans = 2; g.perks.update(1 / 60); g.coop.inRoom = false; g.coop.humans = 0; g.finish(true); assert.equal(g.perks.run.verdict.why, 'coop', '中途有人来过'); assert.equal(g.perks.store.runs, 0); }
  { const g = perkGame(); g.siege.enabled = false; g.finish(true); assert.equal(g.perks.run.verdict.why, 'mode'); assert.equal(g.perks.store.runs, 0); }
  { const g = perkGame({ params: { perks: 'spin' } }); g.finish(false); assert.ok(g.perks.run.result?.id, '调试参数放行'); assert.equal(g.perks.store.runs, 1); }
  { const g = perkGame({ params: { perks: 'all' } }); g.finish(true); assert.deepEqual(g.perks.run.result, { id: null, run: 2, all: true, had: PERK_IDS }, '都有了：周目照记，不抽'); }
});

test('整条线 · 生效和不生效：?perks= 直给的这一局就有；联机房间里来了别的真人马上全部失效（提示一句）、人走了恢复；零点突围里不生效；榴弹枪弹仓数跟着变', () => {
  const g = perkGame({ params: { perks: 'rapid,volley,burst,ammo' } });
  assert.deepEqual(g.perks.live, ['rapid', 'burst', 'volley', 'ammo']);
  assert.equal(g.perks.rate('fire', 'rifle'), 1.3); assert.equal(g.perks.spend('smg', 9), 0); assert.equal(g.perks.num('launcherMag', 1), 3);
  g.weapon.current = 'launcher'; assert.equal(g.weapon.magSize, 3, 'HUD 读到的弹仓数'); g.weapon.current = 'rifle'; assert.equal(g.weapon.magSize, 30);
  // 三连发：切换
  assert.equal(g.perks.mode, 'auto'); assert.equal(g.perks.toggleMode(), true); assert.equal(g.perks.mode, 'burst'); assert.ok(g.said.at(-1).includes('三连发'));
  g.f.inp.fire = true; g.f.r.update(1 / 120); g.f.inp.fire = false; for (let i = 0; i < 100; i++) g.f.r.update(1 / 120); assert.equal(g.f.r.shots.length, 3, '接到真的步枪更新上：一扣三发');
  // 联机
  g.coop.inRoom = true; g.coop.humans = 2;
  assert.deepEqual(g.perks.live, []); assert.equal(g.perks.rate('fire', 'rifle'), 1); assert.equal(g.perks.spend('smg', 9), 9); assert.equal(g.perks.num('launcherMag', 1), 1); assert.equal(g.perks.blocked, true);
  g.weapon.current = 'launcher'; assert.equal(g.weapon.magSize, 1); g.weapon.current = 'rifle';
  g.perks.update(1 / 60); assert.equal(g.perks.mode, 'auto', '三连发档位收回'); assert.equal(g.perks.toggleMode(), false);
  g.restart(); for (let i = 0; i < 60 * 4; i++) g.perks.update(1 / 60); assert.ok(g.said.some((t) => t.includes('联机中：技能不生效')));
  g.coop.inRoom = true; g.coop.humans = 1; assert.equal(g.perks.live.length, 4, '房间里只有自己：照常');
  g.coop.inRoom = false; g.siege.enabled = false; assert.deepEqual(g.perks.live, [], '零点突围');
  g.siege.enabled = true; g.perks.dispose(); g.weapon.current = 'launcher'; assert.equal(g.weapon.magSize, 1, '拆掉以后 magSize 还原');
});

test('端着机枪时：不能冲刺、不能开镜（pre 把这两个输入关掉）', () => {
  const g = perkGame(); g.G.input.sprint = true; g.G.input.ads = true; g.perks.pre(1 / 60); assert.equal(g.G.input.sprint, true, '没端着：不管');
  Object.defineProperty(g.perks.carry, 'carrying', { get: () => true }); g.perks.pre(1 / 60); assert.equal(g.G.input.sprint, false); assert.equal(g.G.input.ads, false);
});

// ---------------------------------------------------------------- 接线（看源码）
test('接线：run.js 建 G.perks、每帧 pre / update、端着机枪时不更新手里的枪；各把枪调钩子；枪架被卸空时不能架；存档键、调试参数、话术都在', () => {
  const run = src('src/jimao/run.js');
  assert.match(run, /import \{ createPerks \} from '\.\/perk-run\.js'/);
  assert.match(run, /const perks = createPerks\(G, \{ camera, layer: VIEW_LAYER, ui, storage: safeStorage\(\), params, roofGun, siege, director, coop: \(\) => coop \}\);\s*\n\s*G\.perks = perks;/);
  assert.match(run, /perks\.pre\(dt\)/); assert.match(run, /perks\.update\(dt\)/); assert.match(run, /!roofGun\?\.active && !perks\.carrying\) run\('weapon', dt\)/); assert.match(run, /perks\.dispose\(\)/);
  assert.ok(run.indexOf('roofGun.update(dt)') < run.indexOf('perks.update(dt)'), '排在楼顶机枪后面');
  assert.match(src('src/jimao/arsenal.js'), /G\.perks\?\.rate\?\.\('reload', 'pistol'\) \?\? 1/); assert.match(src('src/jimao/arsenal.js'), /G\.perks\?\.spend\?\.\('pistol', take\) \?\? take/);
  assert.match(src('src/jimao/smg.js'), /G\.perks\?\.rate\?\.\('reload', 'smg'\) \?\? 1/); assert.match(src('src/jimao/smg.js'), /G\.perks\?\.spend\?\.\('smg', take\) \?\? take/);
  assert.match(src('src/jimao/launcher.js'), /G\.perks\?\.num\?\.\('launcherMag', W\.mag\) \?\? W\.mag/); assert.match(src('src/jimao/launcher.js'), /G\.perks\?\.spend\?\.\('launcher', take\) \?\? take/);
  assert.match(src('src/jimao/roof-gun.js'), /!S\(\)\.pin && !G\.perks\?\.carrying \? near\(\) : null/);
  assert.match(src('src/jimao/settings-page.js'), /hooks\.perks\?\.enableAll\?\.\(\)/);
  assert.match(src('src/title/boot.js'), /badges: tryDo\(\(\) => \(\{ siege: runBadge\(storage\) \}\)\)/);
  // 原游戏的那份（vendor/game.js）没有为技能改过：步枪是在外面包的
  assert.ok(!src('src/jimao/vendor/game.js').includes('perks'));
  assert.ok(PERK_TEXT.coop.includes('联机') && PERK_TEXT.next === '下一局起生效' && PERK_TEXT.all === '全部技能已解锁' && PERK_TEXT.tag === '技能加成');
  // perks.js 是纯数据和规则：不引 three、不碰 DOM（首页也引它）
  const pure = src('src/jimao/perks.js'); assert.ok(!/from 'three'|document\.|window\./.test(pure));
});
