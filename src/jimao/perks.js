// 丧尸围城：通关奖励的「技能」（第十轮）。
// 用户：「单人任务通关之后，可以新奖励玩家一个技能。随机挑选……游戏结束的时候转盘抽取……仅限在一周目之后解锁，多人暂不解锁。」
// 这个文件只有数据和规则（不碰 DOM、不引 three，首页也能引）：
//   PERKS / PERK_TUNE  技能表和全部数值（都在这一张冻结的表里）；
//   存档              localStorage 的 PERKS_KEY：{ v, runs（周目：单人通关几次）, owned: { id: { on, run } }, last: { id, run, seen } }；
//   转盘规则          rollPerk（没拿到的里面均匀抽一个）、spinVerdict（这次通关抽不抽）、completeRun（抽完当场存，动画只是放给人看）；
//   生效规则          createPerkRules：这一局开打时拍一张快照（arm），联机房间里有别的真人 / 零点突围里一律不生效；
//   给枪用的钩子      rate / mul / spend / num（见 createPerkRules 的注释，新加的枪照着调就行）；
//   两个小状态机      三连发（burst*）、手持机枪（carry*）。
// 接到游戏上的那一层在 perk-run.js，转盘在 perk-wheel.js，手持机枪的模型和开火在 perk-carry.js。

export const PERKS_KEY = 'yunlan.jimao.perks.v1';
export const PERKS_VERSION = 1;

/**
 * 全部数值。
 *   rapid   步枪射速 × fireRate（720 → 936 发 / 分）；
 *   reload  所有枪换弹时间 × time（动画跟着快：换弹的钟走快 1 / time 倍）；
 *   burst   三连发：一扣 shots 发、连发内按 rpm 走、打完隔 gap 秒才认下一扣（按住不放就一组一组打）；timeout：这一组迟迟打不完（没子弹、在换弹）就算了；
 *   volley  榴弹枪弹仓 mag 发、一扣全打出去，两发间隔 gap 秒；装三发比装一发慢，换弹时间 × reload；
 *   hmg     手持重机枪：speed 走多快（不能冲刺、不能开镜）；lift / lower 卸下、放回各几秒；reach 离梯子口多近能卸；
 *           gun 改掉 twin-hmg.js 的哪几项（腰射：散布大、后坐大、慢一点，没有辅助瞄准；过热和架着打一样）；view 枪在镜头里的位置；
 *   wheel   转盘：转几圈、转多久、起手往回带多少、落点离格子边至少留多少（格宽的比例）。
 */
export const PERK_TUNE = Object.freeze({
  rapid: Object.freeze({ fireRate: 1.3 }),
  reload: Object.freeze({ time: 0.65 }),
  burst: Object.freeze({ shots: 3, rpm: 1080, gap: 0.2, timeout: 0.6 }),
  volley: Object.freeze({ mag: 3, gap: 0.16, reload: 1.4 }),
  hmg: Object.freeze({ speed: 0.62, lift: 0.55, lower: 0.4, reach: 2.6,
    gun: Object.freeze({ rate: 7, spread: 0.042, kick: 0.011, shake: 0.075, assistCone: 0, assistPull: 0, assistPullIdle: 0, bulletCone: 0 }),
    view: Object.freeze({ pos: Object.freeze([0.0, -0.335, -0.66]), tilt: 0.045, scale: 0.8, bob: 0.012, kick: 0.035 }) }),
  wheel: Object.freeze({ turns: 6, seconds: 5.2, quick: 1.2, windup: 0.3, back: 14, margin: 0.18 }),
});

/** 技能表（顺序即转盘上的顺序）。line：一句话效果；key：要按键的那两个用哪个键 */
export const PERKS = Object.freeze([
  { id: 'rapid', name: '快速射击', icon: 'rapid', line: '步枪射速提高三成' },
  { id: 'reload', name: '快手换弹', icon: 'reload', line: '所有枪换弹快三分之一，动作跟着快' },
  { id: 'burst', name: '三连发', icon: 'burst', line: '步枪多一档三连发（N 键 / 手机「连发」键切换），一扣三发、弹着更密', key: 'KeyN' },
  { id: 'shells', name: '榴弹无限', icon: 'shells', line: '榴弹枪的备弹打不完（还是要装填）' },
  { id: 'volley', name: '榴弹三连发', icon: 'volley', line: '榴弹枪一次装三发，一扣连着打出去' },
  { id: 'hmg', name: '手持机枪', icon: 'hmg', line: '楼顶的重机枪能卸下来端着扫（M 键 / 手机「机枪」键），走得慢、不能冲刺', key: 'KeyM' },
  { id: 'ammo', name: '弹药无限', icon: 'ammo', line: '步枪、手枪、冲锋枪的备弹打不完（弹匣照样要换）' },
].map(Object.freeze));
export const PERK_IDS = Object.freeze(PERKS.map((p) => p.id));
export const perkOf = (id) => PERKS.find((p) => p.id === id) || null;
/** 没拿到的在列表里怎么写 */
export const PERK_LOCKED = Object.freeze({ name: '？？？', line: '通关后转盘抽取' });
/** 界面上的几句话（设置页、暂停页、联机大厅、结算页共用） */
export const PERK_TEXT = Object.freeze({
  coop: '联机房间里有其他真人时，技能一律不生效',
  zero: '技能只在丧尸围城的单人局里生效',
  next: '下一局起生效',
  all: '全部技能已解锁',
  tag: '技能加成',
  none: '还没有技能：单人通关丧尸围城，结算时转盘抽一个',
});

const fresh = () => ({ v: PERKS_VERSION, runs: 0, owned: {}, last: null });
const int = (n) => (Number.isFinite(+n) && +n > 0 ? Math.min(99999, Math.floor(+n)) : 0);

/** 读出来的存档检查一遍：版本不对 / 不是对象 → 空档；不认识的技能丢掉；on 缺了当开着。纯函数 */
export function normalizePerks(raw) {
  const out = fresh();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== PERKS_VERSION) return out;
  out.runs = int(raw.runs);
  if (raw.owned && typeof raw.owned === 'object' && !Array.isArray(raw.owned)) {
    for (const id of PERK_IDS) { const o = raw.owned[id]; if (o && typeof o === 'object') out.owned[id] = { on: o.on !== false, run: int(o.run) }; else if (o === true) out.owned[id] = { on: true, run: 0 }; }
  }
  const L = raw.last;
  if (L && typeof L === 'object' && (L.id === null || PERK_IDS.includes(L.id))) out.last = { id: L.id, run: int(L.run), seen: L.seen === true };
  if (out.last?.id && !out.owned[out.last.id]) out.last = null;
  return out;
}
/** 从 storage 读（读不了、坏了都给空档，不抛） */
export function loadPerks(storage) {
  try { return normalizePerks(JSON.parse(storage?.getItem?.(PERKS_KEY) || 'null')); } catch { return fresh(); }
}
/** 存（存不了返回 false，不抛） */
export function savePerks(storage, state) {
  try { storage?.setItem?.(PERKS_KEY, JSON.stringify(normalizePerks(state))); return !!storage?.setItem; } catch { return false; }
}

/** 没拿到的里面均匀抽一个（rnd：0–1 的随机数）；都有了返回 null */
export function rollPerk(unowned, rnd = Math.random) {
  if (!unowned?.length) return null;
  return unowned[Math.min(unowned.length - 1, Math.floor(Math.max(0, Math.min(0.999999, +rnd() || 0)) * unowned.length))];
}

/**
 * 这次到结算页抽不抽。siege：丧尸围城；room：现在在联机房间里；coopSeen：这一局里房间里有过别的真人；shot：截图 / 自动跑的调试局；
 * realFinish：真的坐完撤离那一段才结算的（控制台 game.finish() 直接跳过来的不是）；allowDebug：调试参数 ?perks=spin 放行；done：这一局已经抽过了。
 * 返回 { spin, why }：why 是 'ok' / 'mode' / 'coop' / 'debug' / 'done'
 */
export function spinVerdict({ siege = false, room = false, coopSeen = false, shot = false, realFinish = false, allowDebug = false, done = false } = {}) {
  if (!siege) return { spin: false, why: 'mode' };
  if (room || coopSeen) return { spin: false, why: 'coop' };
  if (done) return { spin: false, why: 'done' };
  if ((shot || !realFinish) && !allowDebug) return { spin: false, why: 'debug' };
  return { spin: true, why: 'ok' };
}

/**
 * 存档的读写接口。storage：localStorage（可以没有：只在内存里）；rnd：抽技能用的随机数。
 * completeRun()：单人通关一次——周目 +1，没拿到的里面抽一个，**当场记进存档**（之后转盘怎么转、看没看完都不影响结果，刷新也不会重抽）；
 *   返回 { id（抽到哪个；都有了是 null）, run（第几周目）, all（是不是已经全有了） }。
 */
export function createPerkStore(storage = null, { rnd = Math.random } = {}) {
  let S = loadPerks(storage);
  const save = () => savePerks(storage, S);
  const api = {
    get state() { return S; }, get runs() { return S.runs; }, get last() { return S.last; },
    owns: (id) => !!S.owned[id],
    enabled: (id) => !!S.owned[id] && S.owned[id].on !== false,
    owned: () => PERK_IDS.filter((id) => S.owned[id]),
    unowned: () => PERK_IDS.filter((id) => !S.owned[id]),
    get allOwned() { return PERK_IDS.every((id) => S.owned[id]); },
    /** 给一个技能（已经有了返回 false）。调试用的直给也走这里：没通关过的话周目记成 1 */
    grant(id, { run = Math.max(1, S.runs) } = {}) { if (!PERK_IDS.includes(id) || S.owned[id]) return false; S.owned[id] = { on: true, run }; S.runs = Math.max(S.runs, 1); save(); return true; },
    /** 开 / 关（没有的返回 false）。on 不传就是反过来 */
    toggle(id, on) { const o = S.owned[id]; if (!o) return false; o.on = on === undefined ? !o.on : !!on; save(); return true; },
    enableAll() { for (const id of PERK_IDS) if (S.owned[id]) S.owned[id].on = true; save(); },
    completeRun() {
      const id = rollPerk(api.unowned(), rnd), all = id === null;
      S.runs += 1;
      if (id) S.owned[id] = { on: true, run: S.runs };
      S.last = { id, run: S.runs, seen: false };
      save();
      return { id, run: S.runs, all };
    },
    /** 转盘看完了（或者下次进来提示过了） */
    markSeen() { if (S.last && !S.last.seen) { S.last.seen = true; save(); } },
    /** 清空（调试 ?perks=reset） */
    reset() { S = fresh(); save(); },
    reload() { S = loadPerks(storage); return S; },
  };
  return api;
}

/**
 * 调试参数 ?perks=…（逗号隔开，按这个顺序做）：reset 清空；all 全给；技能 id（rapid、reload、burst、shells、volley、hmg、ammo）给那一个；
 * spin：这一次打开页面，调试跳到结算（game.finish()）也照抽。返回 { spin, granted: [...], reset }
 */
export function applyPerkDebug(store, value) {
  const out = { spin: false, granted: [], reset: false };
  const toks = String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (toks.includes('reset')) { store.reset(); out.reset = true; }
  for (const t of toks) {
    if (t === 'spin') out.spin = true;
    else if (t === 'all') { for (const id of PERK_IDS) if (store.grant(id)) out.granted.push(id); }
    else if (PERK_IDS.includes(t) && store.grant(t)) out.granted.push(t);
  }
  return out;
}

/** 首页「丧尸围城（单人）」后面的小牌子：通关过才有（「周目 2」= 正在打第二遍） */
export function runBadge(storage) {
  const s = loadPerks(storage);
  return s.runs > 0 ? `周目 ${s.runs + 1}` : '';
}

/**
 * 生效规则和给枪用的钩子。store：上面的存档；blocked()：现在是不是不让生效（联机房间里有别的真人、不是丧尸围城）。
 *   arm()            一局开始（含从安全点重来）时调：把「有、而且开着」的拍成这一局的快照——打到一半去设置里关 / 开，下一局才变；
 *   active(id)       这个技能现在生不生效（快照里有、而且没被 blocked）；
 *   list()           这一局生效的那几个（给 HUD 那一行用）；
 * 给枪用的钩子（枪的代码里写 G.perks?.rate?.('reload', 'smg') ?? 1 这样的一句；没有技能、联机里都返回原样）：
 *   rate(what, kind) 钟走快几倍：what = 'reload'（换弹的计时 r.t += dt * rate；kind 是哪把枪：'rifle' / 'pistol' / 'smg' / 'launcher' / 新枪自己的名字）、
 *                    'fire'（射速；只有步枪大于 1）；
 *   mul(what, kind)  时间乘几：rate 的倒数（换弹一共几秒 = 原来的 × mul('reload', kind)）；
 *   spend(kind, n)   这次装填从备弹里扣几发：平时原样返回 n，备弹无限时返回 0（'launcher' 归「榴弹无限」，其余的枪都归「弹药无限」）；
 *   num(name, base)  改一个数：'launcherMag'（榴弹枪弹仓几发）、'launcherGap'（一扣连打时两发隔几秒）；不认识的名字原样返回 base。
 */
export function createPerkRules(store, { blocked = () => false, T = PERK_TUNE } = {}) {
  let live = new Set();
  const active = (id) => live.has(id) && !blocked();
  const rate = (what, kind = 'rifle') => {
    if (what === 'reload') return (active('reload') ? 1 / T.reload.time : 1) / (kind === 'launcher' && active('volley') ? T.volley.reload : 1);
    if (what === 'fire') return kind === 'rifle' && active('rapid') ? T.rapid.fireRate : 1;
    return 1;
  };
  return {
    arm() { live = new Set(PERK_IDS.filter((id) => store.enabled(id))); return [...live]; },
    disarm() { live = new Set(); },
    active, rate,
    get armed() { return [...live]; },
    list: () => (blocked() ? [] : PERK_IDS.filter((id) => live.has(id))),
    mul: (what, kind) => 1 / rate(what, kind),
    spend: (kind, n) => (active(kind === 'launcher' ? 'shells' : 'ammo') ? 0 : n),
    num(name, base) {
      if (name === 'launcherMag') return active('volley') ? T.volley.mag : base;
      if (name === 'launcherGap') return active('volley') ? T.volley.gap : base;
      return base;
    },
  };
}

// ---------------------------------------------------------------- 三连发
/** 三连发的状态：phase 'idle'（等扣扳机）/ 'firing'（这一组还差 left 发）/ 'gap'（打完了，歇 t 秒） */
export const burstInit = () => ({ phase: 'idle', left: 0, t: 0 });
/** 枪更新之前：扳机按着没有（held）→ 这一帧该不该让枪「看到」开火键。纯状态机 */
export function burstWant(B, held, T = PERK_TUNE.burst) {
  if (B.phase === 'idle' && held) { B.phase = 'firing'; B.left = T.shots; B.t = 0; }
  return B.phase === 'firing';
}
/** 枪更新之后：这一帧打了 shots 发；canFire：还打得出来（有子弹、没在换弹）。一组打完 / 打不出来 / 拖太久 → 歇 gap 秒再认下一扣 */
export function burstAfter(B, { shots = 0, dt = 0, canFire = true } = {}, T = PERK_TUNE.burst) {
  if (B.phase === 'firing') { B.left -= shots; B.t += dt; if (B.left <= 0 || !canFire || B.t > T.timeout) { B.phase = 'gap'; B.t = T.gap; B.left = 0; } }
  else if (B.phase === 'gap') { B.t -= dt; if (B.t <= 0) { B.phase = 'idle'; B.t = 0; } }
  return B.phase;
}
/**
 * 步枪这一帧打了 shots 发以后，冷却要再减多少（原游戏每发加 60 / rpm 秒；射速 × rate 就是每发只该加 60 / rpm / rate）。
 * 返回要从冷却里减掉的秒数（rate = 1 时是 0）
 */
export const fireTrim = (shots, rpm, rate) => (shots > 0 && rate > 0 && rate !== 1 ? shots * (60 / rpm) * (1 - 1 / rate) : 0);

// ---------------------------------------------------------------- 手持机枪
/** 状态：'mounted'（在枪架上）→ 'lifting'（正卸下来，t 秒）→ 'carried'（端着）→ 'lowering'（放回去）→ 'mounted' */
export const carryInit = () => ({ state: 'mounted', t: 0 });
/**
 * 走一步。ev：{ dt, take（按了卸下键而且够得着）, drop（端着时按了放回键）, ok（现在还能端着：技能生效、人在楼顶、飞机没落稳、没坐载具、活着） }。
 * 返回这一步发生了什么：'lift'（开始卸）/ 'ready'（端稳了，可以打）/ 'lower'（开始放回）/ 'home'（回到枪架上）/ null。
 * 不 ok 的时候不管在哪一步都马上回枪架（'home'），不放动画。
 */
export function carryStep(C, { dt = 0, take = false, drop = false, ok = true } = {}, T = PERK_TUNE.hmg) {
  if (C.state !== 'mounted' && !ok) { C.state = 'mounted'; C.t = 0; return 'home'; }
  if (C.state === 'mounted') { if (take && ok) { C.state = 'lifting'; C.t = 0; return 'lift'; } return null; }
  if (C.state === 'lifting') { C.t += dt; if (C.t >= T.lift) { C.state = 'carried'; C.t = 0; return 'ready'; } return null; }
  if (C.state === 'carried') { if (drop) { C.state = 'lowering'; C.t = 0; return 'lower'; } return null; }
  if (C.state === 'lowering') { C.t += dt; if (C.t >= T.lower) { C.state = 'mounted'; C.t = 0; return 'home'; } return null; }
  return null;
}
/** 枪举到位了多少（0 在下面、1 端稳）：卸下时升上来、放回时降下去 */
export function carryRaise(C, T = PERK_TUNE.hmg) {
  if (C.state === 'carried') return 1;
  if (C.state === 'lifting') return Math.min(1, C.t / T.lift);
  if (C.state === 'lowering') return Math.max(0, 1 - C.t / T.lower);
  return 0;
}
