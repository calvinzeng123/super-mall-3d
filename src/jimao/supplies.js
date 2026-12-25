// 丧尸围城的补给：血不会自己回，得靠身上带的东西——
//   医疗包：包扎 2.6 秒，回 80 点；只带得下 1 个。包扎时开枪、被扑倒会打断（东西不扣）。
//   止痛药：半秒吞下去，回 30 点；带 2 瓶。
// 一个「治疗」键（H / 手机上的十字键）：伤得重先用医疗包，轻伤先吃药，没有合适的就用剩下的那种。
// 地上的补给走到跟前自动捡（带满了就留在原地）：医疗包、止痛药、手雷、燃烧瓶、诱饵弹、弹匣；还有枪和消防斧（近战从刀换成斧子）。
// 放在哪儿由 siege.js 定（武器柜旁、每间放工具的屋里、清掉一道关以后的安全点）。
import * as THREE from 'three';
import { AMMO } from './ammo.js';
import { icon, keycap } from './ui/theme.js';

/** heal：回多少；time：用多久（秒）；max：带几个；color：地上那圈光的颜色。light：伤到多少以内算轻伤（先吃药） */
export const SUPPLY = Object.freeze({
  medkit: Object.freeze({ name: '医疗包', max: 1, heal: 80, time: 2.6, color: 0x5aff8a }),
  pills: Object.freeze({ name: '止痛药', max: 2, heal: 30, time: 0.5, color: 0xffe9a0 }),
  frag: Object.freeze({ name: '手雷', color: 0xb9d27a }),
  fire: Object.freeze({ name: '燃烧瓶', color: 0xff8a30 }),
  lure: Object.freeze({ name: '诱饵弹', color: 0xff4a6a }),
  ammo: Object.freeze({ name: '弹匣', give: 45, color: 0x8ecbff }),
  smg: Object.freeze({ name: '冲锋枪', color: 0xffffff }),
  launcher: Object.freeze({ name: '榴弹枪', color: 0xffc04a }),
  shell: Object.freeze({ name: '榴弹', give: 2, color: 0xffc04a }),
  buck: Object.freeze({ name: '霰弹', give: 6, color: 0xff6a4a }),
  axe: Object.freeze({ name: '消防斧', color: 0xff7a4a }),
  light: 40, pickR: 1.3, restoreHp: 60,
});
export const SUPPLY_KINDS = Object.freeze(['medkit', 'pills', 'frag', 'fire', 'lure', 'ammo', 'smg', 'launcher', 'shell', 'axe', 'buck']);

/** 这一下该用哪样：hp / max 是现在和满的血量，inv = { medkit, pills }。纯函数；不用治（或没东西）返回 null */
export function healChoice(hp, max, inv, S = SUPPLY) {
  const missing = max - hp;
  if (!(missing > 0.5)) return null;
  if (inv.pills > 0 && (missing <= S.light || !(inv.medkit > 0))) return 'pills';
  return inv.medkit > 0 ? 'medkit' : null;
}

export const MEDIC_CSS = `
.jm-heal { position: absolute; left: calc(22px + var(--sal, 0px)); bottom: calc(128px + var(--sab, 0px)); z-index: 3; pointer-events: none; font: 600 12px/1.5 var(--f-label, sans-serif); letter-spacing: .12em; color: var(--bone, #e8e4da); text-shadow: 0 1px 4px rgba(0, 0, 0, .7); }
.jm-heal.off { display: none; }
.jm-heal b { color: #ff8a7a; font-weight: 700; }
.jm-heal i { font-style: normal; opacity: .65; }
.jm-heal .bar { display: block; width: 150px; height: 4px; margin-top: 5px; background: rgba(255, 255, 255, .16); border-radius: 2px; overflow: hidden; visibility: hidden; }
.jm-heal.busy .bar { visibility: visible; }
.jm-heal .bar u { display: block; height: 100%; width: 0; background: #ff8a7a; }
/* 手机上数量写在治疗键上，这一行只在包扎的时候出来（进度条），放在响动条下面——屏幕中下是字幕 */
.is-touch .jm-heal { display: none; left: 50%; bottom: auto; top: calc(118px + var(--sat, 0px)); transform: translateX(-50%); text-align: center; }
.is-touch .jm-heal.busy:not(.off) { display: block; }
.is-touch .jm-heal .bar { margin-inline: auto; }
.is-touch .jm-heal i { display: none; }
.t-heal { width: 50px; height: 50px; right: calc(248px + var(--sar)); bottom: calc(186px + var(--sab)); border-color: #ff8a7a; color: #ffc2b8; }
.t-heal.off { display: none; }
.t-heal.empty { opacity: .4; }
`;

function models() {
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.15, ...o });
  const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return b; };
  const cyl = (r, h, m, x = 0, y = 0, z = 0, r2 = r) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, h, 12), m); c.position.set(x, y, z); return c; };
  const group = (...parts) => { const g = new THREE.Group(); g.add(...parts); return g; };
  const red = std('#2f7a46', { emissive: '#0c3a1a', emissiveIntensity: 0.6 }), // 医疗包：绿底白十字
     white = std('#f0ede6', { emissive: '#8a8780', emissiveIntensity: 0.5 }), dark = std('#22252a', { metalness: 0.5 });
  const amber = std('#c9892c', { emissive: '#6a3a08', emissiveIntensity: 0.7, roughness: 0.25 }), olive = std('#4c5a34', { emissive: '#1c240c', emissiveIntensity: 0.5 }), blue = std('#3a5878', { emissive: '#10283a', emissiveIntensity: 0.6 });
  // 消防斧：木柄、黑色胶套握把、红漆斧身、磨亮的刃口、背后一根尖镐（暗场里也认得出来：漆面带一点自发光）
  const wood = std('#8a5a32', { roughness: 0.7, metalness: 0, emissive: '#2a1608', emissiveIntensity: 0.4 }), axeRed = std('#b3261e', { roughness: 0.45, metalness: 0.3, emissive: '#4a0a06', emissiveIntensity: 0.6 }), steel = std('#b4b9be', { roughness: 0.28, metalness: 0.85 });
  const spike = () => { const c = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.12, 6), axeRed); c.rotation.z = -Math.PI / 2; c.position.set(0.075, 0.56, 0); return c; };
  return {
    medkit: () => group(box(0.3, 0.2, 0.12, red, 0, 0.1, 0), box(0.12, 0.035, 0.125, white, 0, 0.1, 0), box(0.035, 0.12, 0.125, white, 0, 0.1, 0), box(0.12, 0.02, 0.03, dark, 0, 0.21, 0)),
    pills: () => group(cyl(0.035, 0.085, amber, 0, 0.045, 0), cyl(0.037, 0.022, white, 0, 0.098, 0), box(0.071, 0.035, 0.005, white, 0, 0.045, 0.034)),
    frag: () => group(new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), olive).translateY(0.06), cyl(0.018, 0.04, dark, 0, 0.125, 0), box(0.012, 0.07, 0.03, dark, 0.03, 0.11, 0)),
    fire: () => group(cyl(0.04, 0.16, amber, 0, 0.08, 0), cyl(0.016, 0.07, amber, 0, 0.195, 0, 0.014), box(0.03, 0.06, 0.03, white, 0, 0.25, 0)),
    lure: () => group(cyl(0.045, 0.13, dark, 0, 0.065, 0), cyl(0.012, 0.06, dark, 0, 0.16, 0), new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), std('#ff2a1a', { emissive: '#ff2a1a', emissiveIntensity: 2 })).translateY(0.2)),
    launcher: () => group(cyl(0.034, 0.34, dark, 0, 0.13, -0.12).rotateX(Math.PI / 2), box(0.05, 0.07, 0.13, dark, 0, 0.12, 0.1), box(0.04, 0.06, 0.2, olive, 0, 0.11, 0.26), box(0.035, 0.1, 0.045, dark, 0, 0.04, 0.12)),
    shell: () => group(cyl(0.024, 0.09, std('#b8923c', { metalness: 0.8, roughness: 0.3, emissive: '#3a2a08', emissiveIntensity: 0.6 }), -0.03, 0.045, 0), cyl(0.024, 0.09, olive, 0.03, 0.045, 0), new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 6), olive).translateX(0.03).translateY(0.09)),
    // 一盒霰弹：红纸盒、盒口露着两排黄铜弹底
    buck: () => { const card = std('#8e2a20', { emissive: '#3a0c08', emissiveIntensity: 0.6, roughness: 0.75 }), brass = std('#c8a24a', { metalness: 0.8, roughness: 0.3, emissive: '#3a2a08', emissiveIntensity: 0.5 }), g = group(box(0.16, 0.075, 0.1, card, 0, 0.0375, 0), box(0.165, 0.012, 0.105, white, 0, 0.03, 0));
      for (let i = 0; i < 5; i++) for (const z of [-0.025, 0.025]) g.add(cyl(0.011, 0.012, brass, -0.056 + i * 0.028, 0.08, z)); return g; },
    smg: () => group(box(0.05, 0.07, 0.36, dark, 0, 0.12, 0), box(0.04, 0.13, 0.05, dark, 0, 0.04, 0.08), box(0.035, 0.16, 0.045, dark, 0, 0.02, -0.05), cyl(0.02, 0.16, dark, 0, 0.12, -0.26).rotateX(Math.PI / 2), box(0.03, 0.05, 0.14, dark, 0, 0.11, 0.24)),
    // 原点在柄尾，柄朝 +y，刃朝 −x、尖镐朝 +x（挂在消火栓箱里时贴着箱膛）
    axe: () => group(cyl(0.015, 0.6, wood, 0, 0.3, 0), cyl(0.018, 0.15, dark, 0, 0.085, 0), cyl(0.021, 0.02, dark, 0, 0.01, 0), box(0.07, 0.1, 0.036, axeRed, -0.01, 0.56, 0),
      box(0.07, 0.15, 0.014, axeRed, -0.075, 0.56, 0), box(0.016, 0.17, 0.01, steel, -0.115, 0.56, 0), spike(), box(0.036, 0.02, 0.038, steel, 0, 0.615, 0)),
    ammo: () => group(box(0.07, 0.2, 0.045, blue, 0, 0.1, 0), box(0.07, 0.2, 0.045, blue, 0.085, 0.1, 0.01), box(0.05, 0.02, 0.03, std('#c8a24a', { metalness: 0.8, roughness: 0.3 }), 0, 0.21, 0)),
  };
}

/**
 * 接到游戏上。actions：投掷物那边（give(n, kind)）；ammo：弹药那边（give(n, why)）；isTouch：手机上多一个治疗键。
 * 返回 { inv, give(kind, n), heal(), place(kind, pos), drops, snapshot(), restore(snap), reset(), update(dt), buildUi(), enabled, dispose() }。
 */
export function createSupplies(G, { scene, ui = null, actions = null, ammo = null, rng = Math.random, P = SUPPLY } = {}) {
  const root = new THREE.Group(); root.name = '补给'; scene?.add(root);
  const make = models(), inv = { medkit: 0, pills: 0 }, drops = [];
  const haloGeo = new THREE.RingGeometry(0.2, 0.34, 20).rotateX(-Math.PI / 2);
  const halos = {};
  const haloOf = (k) => (halos[k] ||= new THREE.MeshBasicMaterial({ color: P[k].color, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
  let enabled = false, busy = null, hud = null, btn = null, tellT = 0, want = false;
  const say = (t, s = 2) => G.hud?.message?.(t, s);
  const player = () => G.player;
  const maxHp = () => player()?.maxHealth ?? 100;

  function paint() {
    const any = inv.medkit + inv.pills > 0;
    if (hud) {
      hud.classList.toggle('off', !enabled);
      hud.classList.toggle('busy', !!busy);
      hud.firstChild.innerHTML = busy ? `<b>${busy.kind === 'medkit' ? '包扎中…' : '吃药…'}</b>` : `<em class="${inv.medkit ? '' : 'none'}">${icon('medkit')}医疗包<b>${inv.medkit}</b></em><em class="${inv.pills ? '' : 'none'}">${icon('pills')}止痛药<b>${inv.pills}</b></em>${any ? `<i>${keycap('H')}治疗</i>` : ''}`;
      hud.querySelector('u').style.width = busy ? `${Math.min(100, busy.t / busy.time * 100)}%` : '0';
    }
    if (btn) { btn.classList.toggle('off', !enabled); btn.classList.toggle('empty', !any); btn.querySelector('span').textContent = `治疗 ${inv.medkit + inv.pills}`; }
  }

  /** 拿到一样东西（走过去捡 / 安全点发的）。返回实际拿了几个（带满了是 0）。联机多人时（G.rewardMul）医疗用品、投掷物、榴弹翻倍，带得下的也翻倍；弹匣在 ammo.give 里翻 */
  function give(kind, n = 1) {
    let got = 0; const mul = G.rewardMul || 1;
    if (kind === 'medkit' || kind === 'pills') { const before = inv[kind]; inv[kind] = Math.min(P[kind].max * mul, before + n * mul); got = inv[kind] - before; }
    else if (kind === 'ammo') { const w = G.weapon; got = ammo?.give && !(w && !w.stub && (w.reserve | 0) >= AMMO.cap) && ammo.give(P.ammo.give * n, '捡到弹匣') > 0 ? 1 : 0; }
    else if (kind === 'smg') got = G.weapon?.grant?.('smg') ? 1 : 0; // 第一次捡：换到手上；已经有了：当两个弹匣
    else if (kind === 'launcher') got = G.weapon?.grant?.('launcher') ? 1 : 0;
    else if (kind === 'shell') got = G.weapon?.owns?.launcher && G.weapon.launcher.addShells(P.shell.give * n * mul) > 0 ? 1 : 0; // 没有榴弹枪的时候捡不了，留在原地
    else if (kind === 'buck') got = G.weapon?.owns?.shotgun && G.weapon.shotgun.addShells(P.buck.give * n * mul) > 0 ? 1 : 0; // 霰弹枪还没拿到：留在原地
    else if (kind === 'axe') { got = G.weapon?.setMelee && G.weapon.melee !== 'axe' ? 1 : 0; if (got) G.weapon.setMelee('axe'); } // 近战从刀换成斧子（已经是斧子了就不捡）
    else got = actions?.give?.(n * mul, kind) || 0;
    paint();
    return got;
  }

  /** 按了治疗键：挑一样开始用。返回用的是哪样（null = 没用上） */
  function heal() {
    const p = player();
    if (!enabled || busy || !p?.alive || G.downed) return null; // 联机倒在地上的时候用不了（以前白白用掉一个）
    const kind = healChoice(p.health, maxHp(), inv, P);
    if (!kind) { if (tellT <= 0) { tellT = 1.5; say(inv.medkit + inv.pills > 0 ? '不用治——血是满的' : '身上没有医疗用品', 1.6); } return null; }
    busy = { kind, t: 0, time: P[kind].time };
    G.audio?.play?.('reload', { gain: 0.5, pitch: kind === 'medkit' ? 0.7 : 1.5 });
    G.events?.emit?.('supply:heal-start', { kind });
    paint();
    return kind;
  }
  function cancel(why) { if (!busy) return; busy = null; if (why) say(why, 1.6); paint(); }
  function finish() {
    const p = player(), kind = busy.kind; busy = null;
    inv[kind] = Math.max(0, inv[kind] - 1);
    const before = p.health; p.health = Math.min(maxHp(), p.health + P[kind].heal);
    say(`${P[kind].name} · 生命 +${Math.round(p.health - before)}`, 2);
    G.events?.emit?.('supply:heal', { kind, amount: p.health - before });
    paint();
  }

  /**
   * 在 pos 放一样补给（pos 是地面上的点）。hang：东西不放在地上转，而是挂在那儿不动（世界坐标 { x, y, z, yaw }——消火栓箱里的斧子）；
   * 地上那圈光还在 pos（人站到那儿捡）。ready()：另外的条件，返回假时走到跟前也不捡（斧子：卷帘起来了、看得见它）
   */
  function place(kind, pos, { hang = null, ready = null } = {}) {
    if (!P[kind] || !make[kind]) return null;
    const g = new THREE.Group(); g.position.set(pos.x, pos.y, pos.z);
    const model = make[kind](); model.scale.setScalar(1.25); model.position.y = 0.22; g.add(model);
    if (hang) { model.scale.setScalar(1); model.position.set(hang.x - pos.x, hang.y - pos.y, hang.z - pos.z); model.rotation.set(0, hang.yaw || 0, 0); }
    const halo = new THREE.Mesh(haloGeo, haloOf(kind)); halo.position.y = 0.03; g.add(halo);
    root.add(g);
    const d = { kind, pos: new THREE.Vector3(pos.x, pos.y, pos.z), g, model, halo, t: rng() * 6, fullT: 0, hang: !!hang, ready };
    drops.push(d);
    return d;
  }
  const clearDrops = () => { for (const d of drops.splice(0)) d.g.removeFromParent(); };
  /** 把地上某一种全收走（斧子另外给了：箱子里那把就不留了）。返回收走几个 */
  function take(kind) { let n = 0; for (let i = drops.length - 1; i >= 0; i--) if (drops[i].kind === kind) { drops[i].g.removeFromParent(); drops.splice(i, 1); n++; } return n; }

  // 开枪打断包扎；被扑倒也打断
  G.events?.on?.('weapon:fire', () => { if (busy?.kind === 'medkit') cancel('包扎被打断'); });
  G.events?.on?.('zombie:pin', () => cancel('包扎被打断'));
  const onKey = (e) => { if (e.code === 'KeyH' && !e.repeat && enabled && G.game?.state === 'playing') want = true; };
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKey);

  const api = {
    inv, give, heal, place, cancel, take,
    get drops() { return drops; }, get busy() { return busy; },
    get enabled() { return enabled; }, set enabled(v) { v = !!v; if (v !== enabled) { enabled = v; if (!v) { busy = null; clearDrops(); } paint(); } },
    /** 存档点记下身上的东西（投掷物、血量、近战用的是刀还是斧子一起） */
    snapshot() { return { medkit: inv.medkit, pills: inv.pills, frag: actions?.countOf?.('frag') ?? 0, fire: actions?.countOf?.('fire') ?? 0, lure: actions?.countOf?.('lure') ?? 0, hp: player()?.health ?? maxHp(), smg: !!G.weapon?.owns?.smg, shells: G.weapon?.owns?.launcher ? (G.weapon.launcher.state.ammo | 0) + (G.weapon.launcher.state.reserve | 0) : -1, melee: G.weapon?.melee || 'knife',
      buck: G.weapon?.owns?.shotgun ? (G.weapon.shotgun.state.ammo | 0) + (G.weapon.shotgun.state.reserve | 0) : -1 }; }, // buck：霰弹枪里和身上一共几发（−1 = 还没有这把枪）
    /** 从存档点重来：身上的东西照存档时的来，血量至少 restoreHp */
    restore(snap) {
      if (!snap) return;
      const mul = G.rewardMul || 1; inv.medkit = Math.min(P.medkit.max * mul, snap.medkit | 0); inv.pills = Math.min(P.pills.max * mul, snap.pills | 0);
      if (actions?.give) { for (const k of ['fire', 'lure']) if (snap[k] > 0) actions.give(snap[k], k); const have = actions.countOf?.('frag') ?? 0; if ((snap.frag | 0) > have) actions.give(snap.frag - have, 'frag'); } // 手雷也照存档时的还（重开给的那两颗不够数就补上）
      if (snap.smg) G.weapon?.grant?.('smg', { equip: false });
      if (snap.shells >= 0 && G.weapon?.grant?.('launcher', { equip: false })) { const st = G.weapon.launcher.state; st.ammo = Math.min(1, snap.shells); st.reserve = Math.max(0, snap.shells - st.ammo); }
      if (snap.buck >= 0 && G.weapon?.grant?.('shotgun', { equip: false })) { const st = G.weapon.shotgun.state, tube = G.weapon.shotgun.spec.tube; st.ammo = Math.min(tube, snap.buck); st.reserve = Math.max(0, snap.buck - st.ammo); st.chambered = st.ammo > 0; }
      if (snap.melee && snap.melee !== 'knife') G.weapon?.setMelee?.(snap.melee); // 斧子只给不收
      const p = player(); if (p) p.health = Math.min(maxHp(), Math.max(P.restoreHp, snap.hp || 0));
      paint();
    },
    reset() { inv.medkit = 0; inv.pills = 0; busy = null; want = false; clearDrops(); paint(); },
    update(dt) {
      tellT -= dt;
      if (!btn && G.input?.touch) api.buildUi(); // 手机上的按键层是第一次触屏以后才有的：那时再把治疗键补上
      if (!enabled) return;
      const p = player(), playing = G.game?.state === 'playing' && p?.alive;
      if (want) { want = false; if (playing) heal(); }
      if (busy) {
        if (!playing) busy = null;
        else if ((busy.t += dt) >= busy.time) finish();
        paint();
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i]; d.t += dt; d.fullT -= dt;
        if (!d.hang) { d.model.rotation.y = d.t * 1.4; d.model.position.y = 0.22 + Math.sin(d.t * 2.2) * 0.04; }
        d.halo.scale.setScalar(1 + Math.sin(d.t * 3) * 0.12);
        if (!playing || Math.abs(d.pos.y - p.pos.y) > 1.7 || Math.hypot(d.pos.x - p.pos.x, d.pos.z - p.pos.z) > P.pickR || (d.ready && !d.ready())) continue;
        const had = d.kind === 'launcher' && !!G.weapon?.owns?.launcher, touch = !!G.input?.touch; // 已经有榴弹枪：再捡一把只算两发榴弹
        const got = give(d.kind, 1), x2 = got > 1 ? ` ×${got}` : ''; // 联机多人时一次捡两份
        if (got > 0) {
          d.g.removeFromParent(); drops.splice(i, 1);
          if (d.kind === 'smg') say(`捡到冲锋枪 · 动静小，${touch ? '点换枪键切换' : '按 4 换'}`, 3); else if (d.kind === 'launcher') say(had ? `榴弹 +${P.shell.give}` : `捡到榴弹枪 · 一发一装，${touch ? '点换枪键切换' : '按 5 换'}`, had ? 1.8 : 3);
          else if (d.kind === 'axe') say(`捡到消防斧 · 近战换成斧子：抡得开，一下能砍倒两只（${touch ? '近战键' : 'V / F'}）`, 3.2);
          else if (d.kind === 'shell') say(`榴弹 +${P.shell.give * (G.rewardMul || 1)}`, 1.8); else if (d.kind === 'buck') say(`霰弹 +${P.buck.give * (G.rewardMul || 1)}`, 1.8); else if (d.kind !== 'ammo') say(`捡到${P[d.kind].name}${x2}`, 1.8);
          G.audio?.play?.('reload', { gain: 0.4, pitch: 1.3 });
          G.events?.emit?.('supply:pickup', { kind: d.kind });
        } else if (d.fullT <= 0) { d.fullT = 4; if (d.kind !== 'smg' && d.kind !== 'axe' && !(d.kind === 'shell' && !G.weapon?.owns?.launcher) && !(d.kind === 'buck' && !G.weapon?.owns?.shotgun)) say(`${P[d.kind].name}带满了`, 1.5); } // 冲锋枪捡不起来只会是模型还没加载好：不吭声，等一下就能捡
      }
    },
    buildUi() {
      if (!ui || typeof document === 'undefined') return;
      if (!hud) { hud = document.createElement('div'); hud.className = 'jm-heal off'; hud.innerHTML = '<span></span><span class="bar"><u></u></span>'; (ui.querySelector('.hud') || ui).appendChild(hud); }
      const touch = ui.querySelector('.touch');
      if (touch && !btn) {
        btn = document.createElement('button'); btn.className = 't-btn t-heal off'; btn.setAttribute('aria-label', '治疗'); btn.innerHTML = '<span>治疗</span>';
        const down = (e) => { e.preventDefault(); e.stopPropagation(); want = true; };
        btn.addEventListener('touchstart', down, { passive: false });
        touch.appendChild(btn);
      }
      paint();
    },
    dispose() {
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKey);
      clearDrops(); root.removeFromParent(); haloGeo.dispose(); for (const m of Object.values(halos)) m.dispose(); hud?.remove(); btn?.remove();
    },
  };
  return api;
}
