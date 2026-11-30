// 第六把武器：S12 泵动霰弹枪（丧尸围城里地下车库那辆巡逻车的后备箱里拿到）。
// 一发 8 粒弹丸、一个锥面打出去：8 米内一枪能掀翻两三只行尸，18 米外只剩一点零头；打中没倒的被掀得往后趔趄一步。
// 打一发要拉一下泵（往后一拉退壳、往前一推上膛，0.62 秒）；管式弹仓 6 发，一发一发从机匣底下塞进去，塞到一半可以开火打断。
// 动静比步枪大（siege.js 的 SIEGE.noise.shotgun）。贴着打能把木板封死的门、铁链锁住的栅栏轰开（siege-breach.js 听 shotgun:blast）。
// 模型手搭（skins/shotgun-skin.js：枪托、握把和 G40 同一块木料，所以步枪上那两只手搬过来就握得住——右手握把、左手托着泵）。
// 这里只管这把枪自己；接进切枪、HUD 读数、存档在本文件最后的 wireShotgun（arsenal.js 只留几行）。
import * as THREE from 'three';
import { buildS12, createS12Materials, S12 } from './skins/shotgun-skin.js';

/**
 * tube：弹仓装几发；reserve：捡到时带几发备弹，最多 reserveMax；pickup：再捡一把 / 一盒霰弹给几发；share：捡到步枪弹匣时顺带给的霰弹（按步枪弹数的几成）。
 * pellets：一发几粒；damage：每粒在 near 米内的伤害，到 far 米线性掉到 minK 成，再远就这么多，range 米外打不着；
 * spreadHip / spreadAds：弹丸散布锥的半角（弧度），开镜收紧一点；
 * pump：打一发以后拉泵要多久（秒，这期间开不了火）；reloadIn / reloadShell / reloadOut：装弹抬枪、每塞一发、收枪各多久；
 * push：打中没倒的往后掀的力道（米 / 秒，按距离衰减；每多中一粒加 pushPer 成，最多 1 倍）；recoil：镜头上抬（弧度）；noise：一枪的响动
 */
export const SHOTGUN = Object.freeze({ name: 'S12 霰弹枪', tube: 6, reserve: 18, reserveMax: 36, pickup: 6, share: 0.1,
  pellets: 8, damage: 34, near: 8, far: 18, minK: 0.14, range: 30, spreadHip: 0.078, spreadAds: 0.054,
  pump: 0.62, reloadIn: 0.36, reloadShell: 0.46, reloadOut: 0.3, rack: 0.5, adsRate: 5.2, push: 9, pushPer: 0.34, recoil: 0.05, noise: 12 });
/** 腰射 / 开镜时模型原点在镜头前的位置（开镜：脸贴着枪托，托底在眼睛后面一点、眼睛比机匣顶高 7 毫米，顺着机匣顶看得见枪管头上的准星——
以前机匣在眼前 0.42 米、眼睛和准星一样高，机匣后脸正好挡住准星，屏幕正中只看得见一截枪托和机匣屁股）；muzzle：枪口；eject：抛壳口（右侧）；port：装弹口外面那一点（霰弹从这儿往前上方推进去） */
export const SHOTGUN_VIEW = Object.freeze({ hip: Object.freeze([0.132, -0.118, -0.4]), ads: Object.freeze([0, -(S12.recvTop + 0.007), -0.29]), adsPitch: 0.1,
  muzzle: Object.freeze([0, S12.barrelY, S12.muzzleZ]), eject: Object.freeze([S12.recvHalf + 0.004, 0.01, -0.04]), port: Object.freeze([0, S12.recvBottom - 0.014, 0.004]) });
/**
 * 左手：fore 托着泵时相对步枪护木那个位置再挪多少（泵比步枪的护木靠前、靠下）；pouch 腰间（画面外左下，相对托泵的位置）；
 * hold 捏着霰弹时手相对弹底的位置和转角
 */
export const SHOTGUN_HANDS = Object.freeze({ fore: Object.freeze([0, -0.004, -0.085]), pouch: Object.freeze([-0.12, -0.26, 0.2]),
  hold: Object.freeze({ p: Object.freeze([-0.006, -0.05, 0.045]), r: Object.freeze([0.5, 0.1, 0.3]) }) });

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

/** 一粒弹丸打到 d 米外还剩几成伤害：near 米内十成，到 far 米线性掉到 minK，再远保持，range 米外为 0。纯函数 */
export function pelletFalloff(d, W = SHOTGUN) {
  if (!(d >= 0) || d > W.range) return 0;
  if (d <= W.near) return 1;
  if (d >= W.far) return W.minK;
  return 1 - (1 - W.minK) * (d - W.near) / (W.far - W.near);
}
/**
 * 一发的 n 粒弹丸各往哪偏（[[x, y], …]，弧度，x 右、y 上）：第一粒在正中附近，其余在散布圆里转着圈撒开（每粒占一个扇区，不会全挤在一边）。
 * rand 返回 [0, 1)。纯函数
 */
export function pelletSpread(rand, n = SHOTGUN.pellets, spread = SHOTGUN.spreadHip) {
  const out = [], a0 = rand() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    if (i === 0) { const a = rand() * Math.PI * 2, r = rand() * 0.22 * spread; out.push([Math.cos(a) * r, Math.sin(a) * r]); continue; }
    const a = a0 + ((i - 1) + rand() * 0.9) / (n - 1) * Math.PI * 2, r = Math.sqrt(0.12 + 0.88 * rand()) * spread;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}
/** 一枪里中了 n 粒、离 d 米的那一只被掀开的力道（米 / 秒）。纯函数 */
export function blastPush(n, d, W = SHOTGUN) { return n > 0 ? W.push * pelletFalloff(d, W) * Math.min(1, 0.32 + W.pushPer * (n - 1)) : 0; }
/**
 * 拉泵进行到 k（0–1）：0.14–0.44 护木往后拉到底（back 0 → 1），0.4 退壳（eject），0.5–0.86 往前推回去，0.86 上膛到位（closed）。
 * 返回 { back, eject, closed, dip }。dip：枪身跟着一沉一顶的量。纯函数
 */
export const PUMP = Object.freeze({ pull: [0.14, 0.44], eject: 0.4, push: [0.5, 0.86] });
export function pumpPose(k, P = PUMP) {
  const seg = (r) => clamp01((k - r[0]) / (r[1] - r[0]));
  const back = ease(seg(P.pull)) * (1 - ease(seg(P.push)));
  return { back, eject: k >= P.eject, closed: k >= P.push[1], dip: Math.sin(clamp01(k) * Math.PI) };
}
/**
 * 塞一发进行到 k（0–1）：0–0.42 左手捏着霰弹从腰间送到装弹口（fetch 0 → 1），0.42–0.72 拇指把它推进弹仓（insert 1 → 0，0.72 算装进去 loaded），
 * 之后手往回撤（下一发接着来）。返回 { fetch, insert, loaded, shown }。纯函数
 */
export const LOAD = Object.freeze({ fetch: [0, 0.42], insert: [0.42, 0.72] });
export function loadPose(k, P = LOAD) {
  const seg = (r) => clamp01((k - r[0]) / (r[1] - r[0]));
  return { fetch: ease(seg(P.fetch)), insert: 1 - ease(seg(P.insert)), loaded: k >= P.insert[1], shown: k < P.insert[1] };
}

/**
 * 霰弹枪的那套「打一发、拉一下、一发一发装」的状态机（不碰模型，测试直接用）。state：{ ammo, reserve, chambered, pumpT, reload, queued, lastShot, time }
 * step(dt, { fire（这一帧扣了扳机 / 按着）, reload（按了换弹）, canFire（没在冲刺、没在切枪） }) 返回这一帧发生的事：
 *   ['shot'] 打了一发；['pump'] 泵拉到底退壳；['chamber'] 泵推到位；['reload-start']、['shell'] 塞进一发、['reload-end']；['dry'] 空枪。
 * 装弹能被开火打断：手里那一发还没送到装弹口就放下，已经在往里推的推完，然后收枪（弹膛空着的先拉一下泵）开火。
 */
export function createShotgunLogic(W = SHOTGUN, perks = () => null) { // perks()：G.perks（通关技能的钩子：快手换弹 / 弹药无限，见 perks.js 的 createPerkRules）
  const S = { ammo: W.tube, reserve: W.reserve, chambered: true, pumpT: 0, pumpK: 1, racking: false, reload: null, queued: 0, lastShot: -9, time: 0 };
  const startReload = () => { if (S.reload || S.ammo >= W.tube || S.reserve <= 0 || S.pumpT > 0) return false; S.reload = { phase: 'in', t: 0, stop: false, loaded: false, n: 0 }; return true; };
  /** 拉一下泵（eject：有壳要退）。rack 秒 / pump 秒 */
  const pump = (dur, eject) => { S.pumpT = dur; S.pumpDur = dur; S.pumpK = 0; S.racking = !eject; S.ejected = !eject; S.closed = false; };
  function step(dt, { fire = false, reload = false, canFire = true } = {}) {
    const ev = []; S.time += dt; S.queued = Math.max(0, S.queued - dt);
    if (fire) S.queued = 0.35; // 扣了扳机：记 0.35 秒（拉泵、收枪那一小会儿里按的也算数）
    // 泵
    if (S.pumpT > 0) {
      S.pumpT = Math.max(0, S.pumpT - dt); S.pumpK = 1 - S.pumpT / S.pumpDur;
      const p = pumpPose(S.pumpK);
      if (!S.ejected && p.eject) { S.ejected = true; ev.push('pump'); }
      if (!S.closed && p.closed) { S.closed = true; S.chambered = S.ammo > 0; ev.push('chamber'); }
      if (S.pumpT <= 0) { S.pumpK = 1; S.racking = false; if (!S.closed) { S.closed = true; S.chambered = S.ammo > 0; ev.push('chamber'); } }
    }
    // 装弹
    const r = S.reload;
    if (r) {
      if (S.queued > 0 && S.ammo > 0) r.stop = true;
      r.t += dt * (perks()?.rate?.('reload', 'shotgun') ?? 1); // [perks] 快手换弹：抬枪、每一发、收枪的钟都走快
      if (r.phase === 'in') { if (r.stop) { r.phase = 'out'; r.t = 0; } else if (r.t >= W.reloadIn) { r.phase = 'shell'; r.t = 0; r.loaded = false; } }
      else if (r.phase === 'shell') {
        const k = r.t / W.reloadShell, p = loadPose(k);
        if (r.stop && !r.loaded && k < LOAD.fetch[1]) { r.phase = 'out'; r.t = 0; } // 还没送到装弹口：放下
        else {
          if (!r.loaded && p.loaded) { r.loaded = true; r.n++; S.ammo++; S.reserve -= perks()?.spend?.('shotgun', 1) ?? 1; ev.push('shell'); }
          if (r.loaded && (r.stop || k >= 1)) { if (!r.stop && S.ammo < W.tube && S.reserve > 0) { r.t = 0; r.loaded = false; } else { r.phase = 'out'; r.t = 0; } }
        }
      } else if (r.t >= W.reloadOut * (r.stop ? 0.6 : 1)) { S.reload = null; ev.push('reload-end'); if (!S.chambered && S.ammo > 0) pump(W.rack, false); } // 弹膛空着：拉一下泵上膛
    }
    // 开火
    const ready = canFire && !S.reload && S.pumpT <= 0;
    if (ready && S.queued > 0) {
      if (S.ammo > 0 && S.chambered) { S.queued = 0; S.ammo--; S.chambered = false; S.lastShot = S.time; pump(W.pump, true); ev.push('shot'); }
      else if (S.ammo > 0) pump(W.rack, false);
      else { S.queued = 0; if (startReload()) ev.push('reload-start'); else if (S.time - (S.dryAt ?? -9) > 0.45) { S.dryAt = S.time; ev.push('dry'); } } // 按着不放时空枪声隔一会儿才响一下
    }
    if (reload && !S.reload && startReload()) ev.push('reload-start');
    // 打空了自己装
    if (canFire && S.ammo <= 0 && !S.reload && S.pumpT <= 0 && S.reserve > 0 && S.time - S.lastShot > 0.2 && startReload()) ev.push('reload-start');
    return ev;
  }
  return {
    state: S, step, startReload,
    reset() { Object.assign(S, { ammo: W.tube, reserve: W.reserve, chambered: true, pumpT: 0, pumpK: 1, racking: false, reload: null, queued: 0, lastShot: -9 }); },
    /** 换到别的枪上去了：装到一半的不算，泵拉到一半的推回去 */
    stow() { S.reload = null; S.queued = 0; if (S.pumpT > 0) { S.pumpT = 0; S.pumpK = 1; S.racking = false; S.chambered = S.ammo > 0; } },
    addShells(n) { const b = S.reserve; S.reserve = Math.min(W.reserveMax, S.reserve + Math.max(0, n | 0)); return S.reserve - b; },
  };
}

/**
 * camera：镜头；layer：枪那一层；cloneHand(i, parent)：把步枪上的第 i 只手搬一份过来（0 右、1 左；测试环境可以没有）。defer：贴图等 prepare() 再做。
 * 返回 { root, state, spec, update(dt, active, busy), reset(), startReload(), muzzleWorld(out), addShells(n), prepare(), dispose() }。
 */
export function createShotgun(G, { camera, layer = 0, cloneHand = null, V = SHOTGUN_VIEW, W = SHOTGUN, defer = false } = {}) {
  const root = new THREE.Group(); root.name = 'viewmodel-s12'; root.visible = false; camera.add(root);
  const look = createS12Materials({ defer }), M = look.M, model = buildS12();
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const geos = [];
  const add = (geo, mat, parent, name) => { geos.push(geo); const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false; parent.add(m); return m; };
  const body = new THREE.Group(); root.add(body);
  for (const [k, g] of Object.entries(model.body)) if (g) add(g, M[k], body, `s12-body-${k}`);
  const pump = new THREE.Group(); root.add(pump);
  for (const [k, g] of Object.entries(model.pump)) if (g) add(g, M[k], pump, `s12-pump-${k}`);
  const bolt = add(model.bolt, M.steel, root, 's12-bolt');
  // 手里那一发霰弹（装弹时才露出来）
  const shell = new THREE.Group(); shell.name = 's12-shell'; shell.visible = false; root.add(shell);
  add(model.shell.hull, M.hull, shell, 's12-shell-hull'); add(model.shell.brass, M.brass, shell, 's12-shell-brass');
  // 枪口焰：正面一团、侧面两片交叉的火舌（比步枪的大一圈）
  const flash = new THREE.Group(); flash.position.set(V.muzzle[0], V.muzzle[1], V.muzzle[2] - 0.03); flash.visible = false; root.add(flash);
  { const a = add(new THREE.CircleGeometry(0.075, 14), flashMat, flash, 's12-flash'); a.position.z = -0.01;
    for (const r of [0.7, -0.7]) { const q = add(new THREE.PlaneGeometry(0.07, 0.2), flashMat, flash, 's12-flash'); q.rotation.set(Math.PI / 2, r, 0); q.position.z = -0.07; } }
  const right = cloneHand?.(0, root) || null, left = cloneHand?.(1, root) || null;
  void right;
  const leftBase = left ? left.position.clone() : null, leftQ = left ? left.quaternion.clone() : null;
  root.traverse((o) => { if (layer) o.layers.set(layer); });

  const logic = createShotgunLogic(W, () => G.perks), L = logic.state;
  const S = Object.assign(L, { cool: 0, ads: 0, adsLin: 0, spread: W.spreadHip, kick: 0, kickV: 0, flashT: 0, bob: 0, swayX: 0, swayY: 0, sprint: 0, tilt: 0, shots: 0 });
  const e1 = new THREE.Euler(), vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3(), vD = new THREE.Vector3(), qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), eA = new THREE.Euler();
  const rand = () => Math.random();

  function muzzleWorld(out = new THREE.Vector3()) { root.updateWorldMatrix(true, false); return out.set(...V.muzzle).applyMatrix4(root.matrixWorld); }
  /** 这一发真打出去：8 粒弹丸各走各的，中了谁、打在哪儿记下来；没倒的掀开 */
  function blast() {
    const origin = camera.getWorldPosition(new THREE.Vector3()), fwd = camera.getWorldDirection(new THREE.Vector3()), q = camera.getWorldQuaternion(qA);
    const muzzle = muzzleWorld(), hitBy = new Map(), points = [];
    let n = 0;
    for (const [ox, oy] of pelletSpread(rand, W.pellets, S.spread)) {
      const dir = vB.set(ox, oy, 0).applyQuaternion(q).add(fwd).normalize().clone();
      // 先量这一粒会打到多远的敌人（按距离定伤害），再照常走原游戏的命中（掉血、溅血、命中提示、弹孔都在那边）
      let pre = null; try { pre = G.enemies?.raycast?.(origin, dir, W.range) || null; } catch { pre = null; }
      const dmg = W.damage * (pre ? pelletFalloff(pre.dist, W) : 1);
      let hit = null;
      try { hit = G.combat?.playerShot?.(origin, dir, { damage: dmg, range: W.range }) || null; } catch (e) { console.error('[零点突围] 霰弹枪开火出错', e); }
      if (hit?.enemy) { const rec = hitBy.get(hit.enemy) || { n: 0, dist: hit.dist ?? pre?.dist ?? 0, killed: false }; rec.n++; rec.killed ||= !!hit.killed; hitBy.set(hit.enemy, rec); }
      else if (hit?.point) points.push({ x: hit.point.x, y: hit.point.y, z: hit.point.z, dist: hit.dist ?? origin.distanceTo(hit.point) });
      if (n++ % 2 === 0) G.fx?.tracer?.(muzzle, hit?.point || origin.clone().addScaledVector(dir, W.far));
    }
    // 没倒的被掀得往后趔趄一步（巨尸掀不动，只顿一下）
    for (const [e, rec] of hitBy) {
      if (rec.killed || !e.alive || !e.shove) continue;
      const dx = e.pos.x - origin.x, dz = e.pos.z - origin.z, d = Math.hypot(dx, dz) || 1, power = blastPush(rec.n, rec.dist, W);
      if (power > 0.5) { try { e.shove(dx / d, dz / d, power); } catch { /* 推不动就算了 */ } }
    }
    S.shots++;
    G.events?.emit?.('weapon:fire', { origin, dir: fwd, muzzle, ads: S.ads, kind: 'shotgun' });
    G.events?.emit?.('shotgun:blast', { origin, dir: fwd, muzzle, points, enemies: hitBy.size, local: true });
    // 声音：原游戏那一声步枪响之外，再垫一声低的、一声闷的
    G.audio?.play?.('rifle_shot', { gain: 1, pitch: 0.52, jitter: 0.02 }); G.audio?.play?.('explosion', { gain: 0.28, pitch: 1.7 });
    G.fx?.smoke?.(muzzle, { size: 0.3, life: 0.5, color: 0x9a9a94, rise: 0.4 });
    G.render?.lightPool?.flash?.(muzzle, 0xffc880, 34, 10, 0.06);
    const k = 1 - 0.25 * S.ads;
    G.player?.addRecoil?.(W.recoil * k * (0.9 + rand() * 0.2), (rand() - 0.5) * 0.014 * k);
    G.player?.addShake?.(0.3 * k);
    S.kickV += 5.2 * k; S.flashT = 0.055; flashMat.opacity = 0.95; flash.visible = true; flash.rotation.z = rand() * Math.PI;
  }
  function ejectShell() {
    root.updateWorldMatrix(true, false);
    const at = vA.set(...V.eject).applyMatrix4(root.matrixWorld).clone(), vel = new THREE.Vector3(2.2 + rand(), 1.1 + rand() * 0.6, 0.5 - rand() * 0.6).applyQuaternion(camera.getWorldQuaternion(qA));
    if (G.player?.vel) vel.add(G.player.vel);
    G.fx?.shell?.(at, vel);
  }

  return {
    root, state: S, spec: W, logic, parts: { body, pump, bolt, shell, left, right },
    muzzleWorld,
    startReload() { const ok = logic.startReload(); if (ok) G.events?.emit?.('weapon:reload', { phase: 'start', kind: 'shotgun' }); return ok; },
    prepare: () => look.dress(),
    update(dt, active, busy) {
      if (active && !look.ready) look.dress();
      S.flashT -= dt;
      if (S.flashT <= 0 && flash.visible) { flash.visible = false; flashMat.opacity = 0; }
      const inp = G.input, p = G.player;
      if (!active) { logic.stow(); S.adsLin = clamp01(S.adsLin - W.adsRate * dt); S.ads = ease(S.adsLin); return; }
      const can = !busy && !!inp && S.sprint < 0.4;
      const wantAds = !busy && !!inp?.ads && !S.reload && !p?.sprinting;
      S.adsLin = clamp01(S.adsLin + (wantAds ? 1 : -1) * W.adsRate * dt);
      S.ads = ease(S.adsLin);
      S.spread = W.spreadHip + (W.spreadAds - W.spreadHip) * S.ads;
      const fire = !busy && !!inp && (!!inp.pressed?.('fire') || !!inp.fire || !!inp.down?.('fire'));
      for (const ev of logic.step(dt, { fire, reload: !busy && !!inp?.pressed?.('reload'), canFire: can })) {
        if (ev === 'shot') blast();
        else if (ev === 'pump') { ejectShell(); G.events?.emit?.('weapon:reload', { phase: 'bolt', kind: 'shotgun' }); }
        else if (ev === 'chamber') { G.events?.emit?.('weapon:reload', { phase: 'tap', kind: 'shotgun' }); G.audio?.play?.('reload_magin', { gain: 0.7, pitch: 0.8 }); }
        else if (ev === 'shell') G.events?.emit?.('weapon:reload', { phase: 'magin', kind: 'shotgun' });
        else if (ev === 'reload-start') G.events?.emit?.('weapon:reload', { phase: 'start', kind: 'shotgun' });
        else if (ev === 'reload-end') G.events?.emit?.('weapon:reload', { phase: 'done', kind: 'shotgun' });
        else if (ev === 'dry') G.events?.emit?.('weapon:dry', {});
      }
      for (let n = Math.max(1, Math.ceil(dt * 240)), h = dt / n, i = 0; i < n; i++) { S.kickV += (-S.kick * 300 - S.kickV * 24) * h; S.kick += S.kickV * h; }
      // 泵、枪机
      const pp = S.pumpT > 0 ? pumpPose(S.pumpK) : { back: 0, dip: 0 }, back = pp.back;
      pump.position.z = S12.travel * back; bolt.position.z = 0.056 * back;
      // 装弹：抬枪、侧过来露出底下的装弹口；左手从腰间捏一发上来、推进去
      const r = S.reload, lp = r?.phase === 'shell' ? loadPose(r.t / W.reloadShell) : null;
      const tiltTo = r ? (r.phase === 'out' ? 0 : 1) : 0; S.tilt = damp(S.tilt, tiltTo, r?.phase === 'out' ? 16 : 13, dt);
      const tilt = S.tilt, H = G.tune?.shotgunHands || SHOTGUN_HANDS;
      const fresh = !!lp && lp.shown;
      shell.visible = fresh;
      if (fresh) shell.position.set(V.port[0], V.port[1] + 0.012 * (1 - lp.insert), V.port[2] - 0.05 * (1 - lp.insert));
      S.hand = damp(S.hand || 0, r && r.phase !== 'out' ? 1 : 0, 15, dt); // 左手离开泵的量（装完收枪时顺着回来，不跳）
      if (left && leftBase) {
        vC.set(...H.fore).add(leftBase); vC.z += S12.travel * back; // 托着泵的位置（拉泵时跟着走）
        vA.set(...H.pouch).add(vC);                                 // 腰间
        if (lp) {
          vD.set(...H.hold.p);
          const k = lp.loaded ? 1 - ease((r.t / W.reloadShell - LOAD.insert[1]) / (1 - LOAD.insert[1])) : lp.fetch;
          vA.lerp(vB.copy(shell.position).add(vD), k);              // 捏着霰弹送到装弹口、推进去，再撤回来
          if (fresh && lp.fetch < 1) shell.position.copy(vA).sub(vD); // 还没对上装弹口：弹跟着手走
        }
        left.position.copy(vC).lerp(vA, S.hand);
        qB.setFromEuler(eA.set(...H.hold.r)).multiply(leftQ); left.quaternion.copy(leftQ).slerp(qB, S.hand);
      }
      // 摆位：走路的起伏、转头时跟得慢一点、冲刺时抬起来、后坐、拉泵那一沉、装弹时的侧倾
      const moving = p?.vel ? Math.hypot(p.vel.x, p.vel.z) : 0, amt = Math.min(1, moving / 4) * (p?.onGround === false ? 0.2 : 1) * (1 - 0.8 * S.ads);
      S.bob += moving * dt * 1.9;
      S.swayX = damp(S.swayX, Math.max(-0.03, Math.min(0.03, -(inp?.look?.dx || 0) * 0.9)), 9, dt);
      S.swayY = damp(S.swayY, Math.max(-0.03, Math.min(0.03, (inp?.look?.dy || 0) * 0.9)), 9, dt);
      S.sprint = damp(S.sprint, p?.sprinting ? 1 : 0, 9, dt);
      const calm = (1 - 0.7 * S.ads) * (1 - S.sprint), dip = pp.dip * (1 - 0.5 * S.ads);
      root.position.set(V.hip[0] + (V.ads[0] - V.hip[0]) * S.ads, V.hip[1] + (V.ads[1] - V.hip[1]) * S.ads, V.hip[2] + (V.ads[2] - V.hip[2]) * S.ads);
      root.position.x += Math.sin(S.bob) * 0.004 * amt + S.swayX * 0.5 + Math.sin(S.time * 0.85) * 0.001 * calm - 0.03 * tilt;
      root.position.y += -Math.abs(Math.cos(S.bob)) * 0.0036 * amt - S.swayY * 0.4 - 0.04 * S.sprint + 0.035 * tilt + 0.014 * S.kick - 0.012 * dip + Math.sin(S.time * 1.7) * 0.0014 * calm;
      root.position.z += 0.07 * S.kick + 0.03 * S.sprint + 0.012 * dip;
      e1.set(0.13 * S.kick + 0.3 * S.sprint + 0.2 * tilt - S.swayY * 0.6 - 0.035 * dip, S.swayX * 0.9 + 0.3 * S.sprint + 0.045 * (1 - S.ads) + 0.1 * tilt, 0.62 * tilt + S.swayX * 0.4 - 0.12 * S.sprint - 0.07 * dip);
      e1.x += (V.adsPitch || 0) * S.ads;
      root.quaternion.setFromEuler(e1);
      // 开镜时枪口往上抬一点、绕准星转（准星不动）：枪托顺势沉下去，不再一整块木头竖在屏幕正下方（像真枪托的落差）
      if (V.adsPitch && S.ads > 0) { const a = V.adsPitch * S.ads, c = Math.cos(a), s = Math.sin(a), by = S12.beadY, bz = S12.beadZ; root.position.y += by - (by * c - bz * s); root.position.z += bz - (by * s + bz * c); }
    },
    reset() { logic.reset(); Object.assign(S, { cool: 0, ads: 0, adsLin: 0, kick: 0, kickV: 0, flashT: 0, sprint: 0, tilt: 0 }); flash.visible = false; pump.position.z = 0; bolt.position.z = 0; shell.visible = false; },
    /** 捡到霰弹：加 n 发（封顶）。返回实际加了几发 */
    addShells: (n) => logic.addShells(n),
    dispose() { root.removeFromParent(); for (const g of geos) g.dispose(); flashMat.dispose(); look.dispose(); },
  };
}

/**
 * 把霰弹枪接到 arsenal.js 的「当前武器」上：HUD 读的弹数 / 名字 / 状态、给枪（grant('shotgun')）、重置、显隐、弹药补给、枪口、换弹键。
 * arsenal.js 那边只建枪、每帧更新、认槽位和按键；这里把代理对象上的读数换成「拿着霰弹枪时读霰弹枪的」。
 * hooks：{ cur()（现在拿的哪把）, switching()（正在切枪）, select(slot), repaint()（手机换枪键上的字）, own: { has }（这一局拿到了没有） }
 */
export function wireShotgun(proxy, sg, { cur, switching, select, repaint, own }) {
  const S = sg.state, W = sg.spec, mine = () => cur() === 'shotgun';
  const over = (key, f) => { const d = Object.getOwnPropertyDescriptor(proxy, key); Object.defineProperty(proxy, key, { configurable: true, enumerable: true, get() { return mine() ? f() : d.get.call(proxy); } }); };
  over('name', () => W.name); over('ammo', () => S.ammo); over('magSize', () => W.tube); over('reserve', () => S.reserve); over('spread', () => S.spread);
  over('ads', () => (switching() ? 0 : S.ads));
  over('state', () => (switching() ? 'idle' : S.reload ? 'reloading' : S.time - S.lastShot < 0.2 ? 'firing' : S.sprint > 0.5 ? 'sprinting' : 'idle'));
  { const d = Object.getOwnPropertyDescriptor(proxy, 'owns'); Object.defineProperty(proxy, 'owns', { configurable: true, enumerable: true, get() { return { ...d.get.call(proxy), shotgun: !!own.has }; } }); }
  proxy.shotgun = sg; proxy.roots.shotgun = sg.root;
  const wrap = (key, f) => { const base = proxy[key].bind(proxy); proxy[key] = (...a) => f(base, ...a); };
  // 第一次拿到：换到手上（equip: false 不换）；已经有了就当一盒霰弹
  wrap('grant', (base, slot = 'smg', opts = {}) => {
    if (slot !== 'shotgun') return base(slot, opts);
    const fresh = !own.has; own.has = true;
    if (fresh) sg.reset(); else if (sg.addShells(W.pickup) <= 0) return false;
    if (opts.equip !== false && fresh) select('shotgun');
    repaint(); return true;
  });
  wrap('reset', (base) => { base(); own.has = false; sg.root.visible = false; sg.reset(); repaint(); });
  wrap('setVisible', (base, v) => { base(v); sg.root.visible = !!v && mine(); });
  wrap('addAmmo', (base, n) => { base(n); if (own.has) sg.addShells(Math.round(n * W.share)); });
  wrap('muzzleWorld', (base, out) => (mine() ? sg.muzzleWorld(out) : base(out)));
  wrap('reloadNow', (base) => (mine() ? sg.startReload() : base()));
  wrap('dispose', (base) => { base(); sg.dispose(); });
  return proxy;
}
