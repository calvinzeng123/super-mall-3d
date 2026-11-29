// 丧尸围城 · 技能「手持机枪」：楼顶机枪阵地上那挺双联重机枪能卸下来端着扫（用户：「可以把移动的机枪拿着手持来进行扫」）。
// 枪还是 twin-hmg.js 那一挺（模型、开火、落点炸开、过热都是它的，另建一份挂在镜头下面，画在枪那一层），只是换了打法：
//   端着走得慢（PERK_TUNE.hmg.speed）、不能冲刺、不能开镜；腰射散布大、后坐大、射速慢一点，没有辅助瞄准；连打照样过热。
//   枪只在游戏摆机枪的地方有（这一局那栋楼的楼顶）：走到梯子口（或者正架着枪）按 M / 手机上「卸下」键卸下来，再按一次放回枪架；
//   飞机落稳、坐上载具、离开楼顶、阵亡、读档、被扑袭者按住，枪自己回枪架（carryStep 的 ok = false）。端着的时候枪架上是空的、不能再架。
// 第一人称：枪在画面下半截，两只手握着后面那对铲形握把（步枪握把上那只右手搬过来一只、镜像一只）。
// 手里原来那把枪先收起来（不更新、不能切枪：G.weaponHold），放回机枪以后还是它。
import * as THREE from 'three';
import { createTwinHmg } from './twin-hmg.js';
import { PERK_TUNE, carryInit, carryStep, carryRaise } from './perks.js';

/** 步枪握把在枪模型里的位置（和 arsenal.js 的 GRIP 一样）：手是照着它握的 */
const GRIP = Object.freeze([0, -0.1, 0.073]);
/** 铲形握把在机枪模型里的位置（twin-hmg.js：x = ±0.17、握把中心 y = −0.03、z = −0.4，枪口朝 +z） */
const SPADE = Object.freeze({ x: 0.17, y: -0.03, z: -0.4 });
/** 手搬到铲形握把上以后再转多少（弧度）：步枪握把是往前斜的，铲形握把是竖的；小臂往外撇一点，不挡枪身 */
const HAND_TURN = Object.freeze({ x: 0.3, y: 0.38, z: 0.12 });

/**
 * active()：技能现在生不生效；roofGun / siege / director：楼顶机枪、丧尸围城、任务系统（判断现在能不能端着）；
 * camera / layer：镜头和枪那一层；say(text, sec) / radio(text, sec)：提示。
 * 返回 { update(dt, { key }), state, carrying（卸下来了：含正在卸、正在放回）, ready（端稳了）, near（够得着的那座）, hint（现在该提示什么）, heat, reset(), dispose() }
 */
export function createCarry(G, { camera, layer = 0, roofGun = null, siege = null, director = null, ui = null, active = () => false, T = PERK_TUNE.hmg } = {}) {
  const C = carryInit(), V = T.view;
  const root = new THREE.Group(); root.name = 'viewmodel-hmg'; root.visible = false; camera?.add(root);
  // 机枪模型的 +z 是枪口；镜头看 −z：挂点绕 y 转半圈
  const mount = new THREE.Object3D(); mount.rotation.y = Math.PI; mount.scale.setScalar(V.scale); root.add(mount);
  let hmg = null, site = null, slowed = false, raw = 1, said = false, kick = 0, shots0 = 0, bob = 0, hands = [];
  const P = () => G.player;

  /** 第一次卸下来才建模型（没有这个技能的人不花这份开销） */
  function build() {
    if (hmg) return hmg;
    hmg = createTwinHmg(G, mount, { label: '手持重机枪', cfg: T.gun, base: 0.12 });
    // 立柱、滑座是枪架上的东西：端在手里不要（转台 root 下面直接挂的那几块）
    for (const o of hmg.gun.root.children) if (o.isMesh) o.visible = false;
    // 两翼的防盾也留在枪架上：端着的时候挡掉左右两大块视野（防盾是摇架下面 x = ±0.5、z = 0.5 的那两组）
    for (const o of hmg.gun.pitchG.children) if (o.isGroup && Math.abs(Math.abs(o.position.x) - 0.5) < 1e-3 && Math.abs(o.position.z - 0.5) < 1e-3) o.visible = false;
    // 两只手：步枪上握握把的那只右手搬过来（连小臂），右边一只、左边镜像一只
    const src = (G.rifle?.root?.children || []).filter((c) => c.isGroup && c.children[0]?.material?.name === 'glove_fabric')[0] || null;
    if (src) for (const s of [1, -1]) {
      const holder = new THREE.Group(); holder.name = s > 0 ? 'hmg-hand-r' : 'hmg-hand-l';
      holder.position.set(s * SPADE.x * V.scale, SPADE.y * V.scale, -SPADE.z * V.scale);
      holder.rotation.set(HAND_TURN.x, -s * HAND_TURN.y, -s * HAND_TURN.z, 'YXZ'); holder.scale.x = s;
      const h = src.clone(true); h.traverse((o) => { o.visible = true; });
      h.position.x -= GRIP[0]; h.position.y -= GRIP[1]; h.position.z -= GRIP[2];
      holder.add(h); root.add(holder); hands.push(holder);
    }
    root.traverse((o) => { if (layer) o.layers.set(layer); if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; } });
    return hmg;
  }

  /** 现在能不能端着（和楼顶机枪能不能用一个条件，另加：技能生效、人还在那片屋面上、没被按住） */
  function ok() {
    const p = P(), S = siege?.state || {};
    if (!active() || !siege?.enabled || G.game?.state !== 'playing' || S.landed || S.pin || director?.riding || siege?.demo?.running || !p || p.alive === false) return false;
    const e = site || roofGun?.list?.[0];
    return !!e && Math.abs(p.pos.y - e.geo.y) < 1.6;
  }
  /** 够得着的那座：正架着的，或者梯子口 reach 米内的 */
  function near() {
    if (roofGun?.active) return roofGun.current;
    const p = P()?.pos; if (!p) return null;
    let best = null, bd = T.reach;
    for (const e of roofGun?.list || []) { if (Math.abs(p.y - e.geo.y) > 1.2) continue; const d = Math.hypot(e.geo.foot.x - p.x, e.geo.foot.z - p.z); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  /** 端着的时候走得慢：G.speedMul 是丧尸围城每帧写的，这里包一层——它写它的，读出来的乘上 speed；放回去了还原 */
  function slow(on) {
    if (on && !slowed) { raw = G.speedMul ?? 1; Object.defineProperty(G, 'speedMul', { configurable: true, enumerable: true, get: () => raw * T.speed, set: (v) => { raw = v; } }); slowed = true; }
    else if (!on && slowed) { delete G.speedMul; G.speedMul = raw; slowed = false; }
  }
  /** 手里那把枪先收起来：开镜放掉、换弹不管了（把输入挡住空跑几步，让它自己回到端着的姿势），然后藏起来 */
  function stow() {
    const inp = G.input, w = G.weapon;
    if (inp && w?.update) {
      const down = inp.down, pressed = inp.pressed, fire = inp.fire, ads = inp.ads;
      inp.down = () => false; inp.pressed = () => false; inp.fire = false; inp.ads = false;
      try { for (let i = 0; i < 12; i++) w.update(1 / 30); } catch { /* 收不好就直接藏 */ } finally { inp.down = down; inp.pressed = pressed; inp.fire = fire; inp.ads = ads; }
    }
    w?.setVisible?.(false); G.weaponHold = true;
  }
  function lift(e) {
    site = e; build();
    if (roofGun?.active) roofGun.dismount();
    stow(); slow(true);
    e.gun.gun.root.visible = false; // 枪架上空了
    root.visible = true; ui?.classList?.add('jm-hmg');
    shots0 = hmg.stats.shots; kick = 0;
    G.events?.emit?.('perk:hmg', { on: true });
    if (!said) { said = true; G.hud?.radio?.('机枪卸下来了：端着走得慢、不能冲刺，散布大——贴近了扫。连打照样过热。再按 M 放回枪架。', 5.5); }
    else G.hud?.message?.('手持重机枪 · 再按 M 放回枪架', 2);
  }
  function home(why = '') {
    const e = site; site = null;
    if (e) e.gun.gun.root.visible = true;
    root.visible = false; ui?.classList?.remove('jm-hmg'); slow(false);
    if (hmg) { hmg.update(0, { active: false }); hmg.reset(); }
    G.weaponHold = false; if (!director?.riding && !roofGun?.active) G.weapon?.setVisible?.(true);
    G.events?.emit?.('perk:hmg', { on: false, why });
    if (why) G.hud?.message?.(why, 2);
  }
  /** 枪在镜头里的位置：端稳在下面那一截；卸 / 放时从画面下面升上来 / 降下去；走路起伏、开火往后一坐 */
  function pose(dt) {
    const k = carryRaise(C, T), e = k * k * (3 - 2 * k), p = P(), sp = p?.vel ? Math.hypot(p.vel.x, p.vel.z) : 0;
    bob += sp * dt * 2.2;
    const n = hmg ? hmg.stats.shots - shots0 : 0; if (hmg) shots0 = hmg.stats.shots;
    kick = Math.min(1.6, kick + n) * Math.exp(-dt * 14);
    const amt = Math.min(1, sp / 2.5);
    root.position.set(V.pos[0] + Math.sin(bob) * V.bob * amt, V.pos[1] - (1 - e) * 0.55 - Math.abs(Math.cos(bob)) * V.bob * amt, V.pos[2] + V.kick * kick);
    root.rotation.set(V.tilt - (1 - e) * 0.5 + 0.012 * kick, 0, Math.sin(bob) * 0.01 * amt);
  }

  function update(dt, { key = false } = {}) {
    const can = ok(), at = C.state === 'mounted' && can ? near() : null;
    const ev = carryStep(C, { dt, take: key && !!at, drop: key, ok: can }, T);
    if (ev === 'lift') lift(at);
    else if (ev === 'home') home(can ? '机枪放回枪架了' : (siege?.state?.pin ? '机枪脱手了！' : ''));
    else if (ev === 'ready') G.events?.emit?.('perk:hmg', { on: true, ready: true });
    if (C.state === 'mounted') return;
    pose(dt);
    const inp = G.input, firing = C.state === 'carried' && !!(inp?.down?.('fire') || inp?.fire);
    hmg.update(dt, { active: C.state !== 'mounted', firing, camera });
  }
  const onDead = () => { if (C.state !== 'mounted') { C.state = 'mounted'; C.t = 0; home(); } };
  G.events?.on?.('player:dead', onDead);

  return {
    update, tune: T,
    get state() { return C.state; }, get carrying() { return C.state !== 'mounted'; }, get ready() { return C.state === 'carried'; },
    get near() { return C.state === 'mounted' && ok() ? near() : null; },
    /** 现在该提示什么：'take'（够得着、能卸）/ 'drop'（端着：能放回）/ null */
    get hint() { return C.state === 'carried' ? 'drop' : C.state === 'mounted' && ok() && near() ? 'take' : null; },
    get heat() { return hmg?.heat || 0; }, get gun() { return hmg; }, get root() { return root; }, get hands() { return hands; },
    reset() { if (C.state !== 'mounted') { C.state = 'mounted'; C.t = 0; home(); } said = false; },
    dispose() { if (C.state !== 'mounted') home(); G.events?.off?.('player:dead', onDead); slow(false); hmg?.dispose(); root.removeFromParent(); },
  };
}
