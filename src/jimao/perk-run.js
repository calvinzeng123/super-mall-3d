// 丧尸围城 · 通关技能接到游戏上的那一层（规则和数值在 perks.js，转盘在 perk-wheel.js，手持机枪在 perk-carry.js）。
// run.js 里只有几处很小的接线：建（createPerks → G.perks）、每帧 pre / update、设置页拿到 perks、武器那一行多一个「没端着机枪」；
// 别的都在这里自己接：
//   步枪（原游戏的模块，不改它）：把 G.rifle.update 包一层——快速射击 / 三连发改冷却，快手换弹让换弹的钟走快，弹药无限把扣掉的备弹补回去；
//   其他枪：它们自己调 G.perks.rate / spend / num（见 perks.js 的 createPerkRules）；榴弹枪弹仓变三发时 HUD 读的 magSize 在这里改；
//   三连发：N 键 / 手机上「连发」键切换，弹药数上面一枚小签写着现在哪一档；
//   手持机枪：M 键 / 手机上「机枪」键（perk-carry.js）；
//   一局开始：G.level.onReset 时拍快照（arm），开打三秒后一行提示「技能生效：……」；
//   结算页：真的单人通关（spinVerdict）当场抽、当场存，卡片上多一个「转动转盘」；用了技能的这一局评级旁边一枚「技能加成」；
//   暂停页一行「技能」、设置页「玩法」里一组开关、联机大厅里一句「联机里不生效」。
// 调试：网址带 ?perks=…（perks.js 的 applyPerkDebug：reset / all / 技能 id / spin，逗号隔开）。
import { PERKS, PERK_IDS, PERK_TUNE, PERK_TEXT, PERK_LOCKED, perkOf, createPerkStore, createPerkRules, applyPerkDebug, spinVerdict, burstInit, burstWant, burstAfter, fireTrim } from './perks.js';
import { createPerkWheel, perkIcon, PERK_WHEEL_CSS } from './perk-wheel.js';
import { createCarry } from './perk-carry.js';

const MODE_KEY = 'KeyN', HMG_KEY = 'KeyM';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * 把步枪的 update 包一层（纯逻辑，测试直接拿一把假步枪来试）。rifle：原游戏的步枪（update / ammo / reserve / rpm / anim.cooldown / anim.reload）；
 * input()：G.input；rules：createPerkRules 的结果；mode()：'auto' / 'burst'；B：三连发的状态；locked()：这一局步枪还没拿到（不补备弹）；
 * busy()：正在切枪（arsenal 这时把开火键挡掉了，三连发不能替它按回去）。
 * 返回还原用的函数。
 */
export function wrapRifle(rifle, { input = () => null, rules, mode = () => 'auto', B = burstInit(), locked = () => false, busy = () => false, T = PERK_TUNE } = {}) {
  const base = rifle.update;
  rifle.update = function perkUpdate(dt) {
    const inp = input(), a = rifle.anim || {}, burst = rules.active('burst') && mode() === 'burst' && !busy();
    const ammo0 = rifle.ammo, res0 = rifle.reserve, held = !!inp?.fire;
    if (burst && inp) inp.fire = burstWant(B, held, T.burst);
    else if (B.phase !== 'idle') Object.assign(B, burstInit());
    try { base.call(rifle, dt); } finally { if (burst && inp) inp.fire = held; }
    const shots = Math.max(0, ammo0 - rifle.ammo), rpm = rifle.rpm || 720;
    // 射速：三连发那一组里按它自己的 rpm，平时看有没有「快速射击」
    const rate = burst && B.phase === 'firing' ? T.burst.rpm / rpm : rules.rate('fire', 'rifle');
    const trim = fireTrim(shots, rpm, rate);
    if (trim && typeof a.cooldown === 'number') a.cooldown = Math.max(-1e-3, a.cooldown - trim);
    if (burst) burstAfter(B, { shots, dt, canFire: rifle.ammo > 0 && !a.reload }, T.burst);
    // 换弹：钟走快（动画、声音、装弹的时刻都按 reload.t 走，一起快）
    const rr = rules.rate('reload', 'rifle');
    if (rr !== 1 && a.reload && rifle.debug?.reloadT == null) a.reload.t += dt * (rr - 1);
    // 备弹无限：这一帧装弹扣掉的补回去；备弹不够一匣时垫到一匣（步枪还没拿到的时候不管）
    if (rules.spend('rifle', 1) === 0 && !locked()) rifle.reserve = Math.max(res0, rifle.reserve, rifle.magSize || 30);
  };
  return () => { rifle.update = base; };
}

/** 结算页那一块该是什么：'spin'（等着转）/ 'got'（转完了，写着抽到什么）/ 'all'（都有了）/ 'coop'（联机不抽）/ 'none'（不显示）。纯函数 */
export function offerState({ verdict = null, result = null, seen = false } = {}) {
  if (!verdict) return 'none';
  if (verdict.why === 'coop') return 'coop';
  if (!verdict.spin || !result) return 'none';
  if (result.all) return 'all';
  return seen ? 'got' : 'spin';
}

/**
 * 接到游戏上。camera / layer：镜头和枪那一层（手持机枪用）；ui：界面根；storage：localStorage；params：网址参数；
 * roofGun / siege / director：楼顶机枪、丧尸围城、任务系统；coop()：联机（建得比这里晚，用的时候再取）。
 * 返回 G.perks：{ active, rate, mul, spend, num（给枪用的钩子）, store, carrying, mode, toggleMode(), pre(dt), update(dt), enableAll(), … }
 */
export function createPerks(G, { camera = null, layer = 0, ui = null, storage = null, params = {}, roofGun = null, siege = null, director = null, coop = () => G.coop,
  doc = globalThis.document, win = globalThis.window, rnd = Math.random, T = PERK_TUNE } = {}) {
  const store = createPerkStore(storage, { rnd });
  const debug = params.perks !== undefined ? applyPerkDebug(store, params.perks) : { spin: false, granted: [], reset: false };
  const others = () => { const c = coop?.(); return !!c?.inRoom && (c.humans | 0) > 1; };
  const blocked = () => !siege?.enabled || others();
  const rules = createPerkRules(store, { blocked, T });
  const B = burstInit();
  let mode = 'auto', run = newRun(), wantMode = false, wantHmg = false, announceT = 0, disposed = false;
  function newRun() { return { coopSeen: false, done: false, used: false, verdict: null, result: null, seen: false }; }

  // ---- 步枪、榴弹枪弹仓
  const rifleLocked = () => { try { return !!G.weapon?.locked?.includes?.('rifle'); } catch { return false; } };
  const unwrap = G.rifle?.update ? wrapRifle(G.rifle, { input: () => G.input, rules, mode: () => mode, B, locked: rifleLocked, busy: () => !!G.weapon?.switching, T }) : () => {};
  // 榴弹枪弹仓几发：arsenal 给 HUD 的 magSize 读的是常数，这里在「当前武器」上包一层（不改 arsenal 那一行）
  let magDesc = null;
  { const w = G.weapon, d = w && Object.getOwnPropertyDescriptor(w, 'magSize');
    if (d?.get && d.configurable) { magDesc = d; Object.defineProperty(w, 'magSize', { ...d, get() { const v = d.get.call(this); return this.current === 'launcher' ? rules.num('launcherMag', v) : v; } }); } }

  // ---- 手持机枪
  const carry = createCarry(G, { camera, layer, roofGun, siege, director, ui, active: () => rules.active('hmg'), T: T.hmg });

  // ---- 样式、HUD 上的小签和提示、手机按键
  let style = null, tag = null, hint = null, modeBtn = null, hmgBtn = null;
  if (doc?.createElement && ui) {
    style = doc.createElement('style'); style.textContent = PERK_WHEEL_CSS + PERKS_CSS; doc.head?.append(style);
    tag = doc.createElement('div'); tag.className = 'jm-firemode'; tag.hidden = true;
    (ui.querySelector('.h-ammo') || ui.querySelector('.hud') || ui).appendChild(tag);
    hint = doc.createElement('div'); hint.className = 'jm-perk-hint'; hint.hidden = true;
    (ui.querySelector('.hud') || ui).appendChild(hint);
  }
  function touchBtn(cls, icon, label, fn) {
    const b = doc.createElement('button'); b.className = `t-btn has-ic lbl ${cls}`; b.setAttribute('aria-label', label);
    b.innerHTML = `${perkIcon(icon, 't-ic')}<span>${esc(label)}</span>`;
    const down = (e) => { e.preventDefault(); e.stopPropagation(); b.classList.add('active'); fn(); };
    const up = (e) => { e.preventDefault?.(); b.classList.remove('active'); };
    b.addEventListener('touchstart', down, { passive: false }); b.addEventListener('touchend', up, { passive: false }); b.addEventListener('touchcancel', up, { passive: false });
    b.addEventListener('click', (e) => { e.stopPropagation(); if (!G.input?.touch) fn(); });
    return b;
  }
  function buildTouch() {
    const box = ui?.querySelector?.('.touch'); if (!box || modeBtn || !doc?.createElement) return;
    modeBtn = touchBtn('t-mode', 'burst', '连发', () => { wantMode = true; }); hmgBtn = touchBtn('t-hmg', 'hmg', '机枪', () => { wantHmg = true; });
    modeBtn.classList.add('off'); hmgBtn.classList.add('off'); box.append(modeBtn, hmgBtn);
  }
  const onKey = (e) => {
    if (e.repeat || G.game?.state !== 'playing') return;
    if (e.code === MODE_KEY) wantMode = true; else if (e.code === HMG_KEY) wantHmg = true;
  };
  win?.addEventListener?.('keydown', onKey);

  /** 三连发 ↔ 全自动（有这个技能、这一局生效、手里是步枪才切） */
  function toggleMode() {
    if (!rules.active('burst')) return false;
    mode = mode === 'burst' ? 'auto' : 'burst'; Object.assign(B, burstInit());
    G.hud?.message?.(mode === 'burst' ? '射击模式：三连发' : '射击模式：全自动', 1.6);
    try { G.audio?.play?.('ui_click', { gain: 0.7 }); } catch { /* */ }
    return true;
  }

  // ---- 一局开始：拍快照；开打以后提示一行
  const names = (ids) => ids.map((id) => perkOf(id)?.name).filter(Boolean).join(' · ');
  function arm() { rules.arm(); run = newRun(); Object.assign(B, burstInit()); carry.reset(); announceT = 0; paintOffer(); }
  if (G.level) { const reset0 = G.level.onReset; G.level.onReset = function perkReset() { reset0?.call(this); arm(); }; }
  rules.arm();
  function announce() {
    const armed = rules.armed, L = store.last;
    if (L && !L.seen && L.id) { store.markSeen(); G.hud?.radio?.(`上一局转盘抽到的技能「${perkOf(L.id).name}」这一局起生效。`, 4.5); }
    if (!armed.length) return;
    if (!siege?.enabled) return; // 零点突围里不提
    if (others()) { G.hud?.message?.(`联机中：技能不生效（${armed.length} 个）`, 4); return; }
    G.hud?.message?.(`技能生效：${names(armed)}`, 6);
  }
  const onState = (e) => {
    if (e?.state === 'playing' && e.prev !== 'paused') announceT = 3.4;
    else if (e?.state === 'complete') complete();
    else if (e?.state === 'paused') paintPause();
  };
  G.events?.on?.('game:state', onState);

  // ---- 结算：抽不抽、抽到什么（当场存），卡片上那一块
  let offer = null, rateTag = null;
  const wheel = createPerkWheel({ root: ui, audio: { play: (...a) => G.audio?.play?.(...a) }, doc, win, rnd,
    onClose: (r) => { if (r?.seen) { run.seen = true; store.markSeen(); } paintOffer(); paintSettings(); } });
  function complete() {
    const c = coop?.();
    const v = spinVerdict({ siege: !!siege?.enabled, room: !!c?.inRoom, coopSeen: run.coopSeen, shot: !!params.shot, realFinish: director?.state?.phase === 'end', allowDebug: debug.spin, done: run.done });
    if (v.why === 'done') return;
    run.done = true; run.verdict = v;
    if (rules.list().length) run.used = true;
    if (v.spin) { const had = store.owned(); run.result = { ...store.completeRun(), had }; }
    paintOffer(); paintSettings();
    G.events?.emit?.('perk:complete', { verdict: v, result: run.result });
  }
  function buildOffer() {
    if (offer || !doc?.querySelector) return;
    const card = doc.querySelector('[data-s="complete"]'), acts = card?.querySelector('.m-actions'); if (!card || !acts) return;
    offer = doc.createElement('div'); offer.className = 'jm-perk-offer'; offer.hidden = true;
    acts.parentElement.insertBefore(offer, acts);
    offer.addEventListener('click', (e) => {
      const b = e.target.closest?.('[data-perk="spin"]'); if (!b) return;
      e.stopPropagation(); e.preventDefault();
      const r = run.result; if (r?.id) wheel.open({ id: r.id, run: r.run, had: r.had });
    });
    const rating = card.querySelector('.m-rating');
    if (rating) { rateTag = doc.createElement('em'); rateTag.className = 'jm-perk-tag'; rateTag.hidden = true; rating.appendChild(rateTag); }
  }
  function paintOffer() {
    buildOffer(); if (!offer) return;
    const st = offerState({ verdict: run.verdict, result: run.result, seen: run.seen }), r = run.result, p = r?.id ? perkOf(r.id) : null;
    offer.dataset.state = st; offer.hidden = st === 'none';
    if (st === 'spin') offer.innerHTML = `<button type="button" class="jm-perk-spin" data-act="jm-perk-spin" data-perk="spin"><i>${perkIcon('lock')}</i><span><b>转动转盘</b><small>通关奖励 · 第 ${r.run} 周目 · 抽一个技能</small></span><u>›</u></button>`;
    else if (st === 'got') offer.innerHTML = `<div class="jm-perk-got"><i>${perkIcon(p.icon)}</i><span><b>${esc(p.name)}</b><small>${esc(p.line)}</small></span><em>${PERK_TEXT.next}</em></div>`;
    else if (st === 'all') offer.innerHTML = `<p class="jm-perk-line"><b>${PERK_TEXT.all}</b><span>第 ${r.run} 周目 · ${PERKS.length} / ${PERKS.length}</span></p>`;
    else if (st === 'coop') offer.innerHTML = `<p class="jm-perk-line"><b>联机通关不抽技能</b><span>技能只在单人局里抽取和生效</span></p>`;
    else offer.textContent = '';
    if (rateTag) { const n = run.used ? rules.armed.length : 0; rateTag.hidden = !(run.verdict && n); rateTag.textContent = `${PERK_TEXT.tag} · ${n}`; }
  }

  // ---- 暂停页那一行、设置页「玩法」里那一组、联机大厅里那一句
  let pauseRow = null, setBox = null, lobbyNote = false;
  /** 现在这种情况该给玩家看哪一句（联机 / 零点突围 / 还没有技能）；没什么要说的返回 '' */
  const note = () => (others() ? PERK_TEXT.coop : !siege?.enabled ? PERK_TEXT.zero : !store.owned().length ? PERK_TEXT.none : '');
  function openSettings() {
    const b = doc.querySelector('.menu [data-s="paused"] [data-act="settings"]') || doc.querySelector('.menu [data-act="settings"]');
    b?.click(); setTimeout(() => { try { G.settingsPage?.select?.('game', { focus: true }); } catch { /* */ } }, 30);
  }
  function paintPause() {
    if (!doc?.querySelector) return;
    if (!pauseRow) {
      const acts = doc.querySelector('[data-s="paused"] .m-actions'); if (!acts) return;
      pauseRow = doc.createElement('button'); pauseRow.type = 'button'; pauseRow.className = 'jm-perk-row'; pauseRow.dataset.act = 'jm-perks';
      pauseRow.addEventListener('click', (e) => { e.stopPropagation(); openSettings(); });
      acts.parentElement.insertBefore(pauseRow, acts);
    }
    const own = store.owned().length, live = rules.list(), n = note();
    const text = n || (live.length ? `本局生效：${names(live)}` : rules.armed.length ? '本局没有生效的技能' : '都关着：下一局起按设置里的开关生效');
    pauseRow.classList.toggle('warn', !!n && own > 0);
    pauseRow.innerHTML = `<b>技能</b><i>${own} / ${PERKS.length}</i><span>${esc(text)}</span><u>›</u>`;
  }
  function paintSettings() {
    const page = G.settingsPage, pane = page?.panes?.game; if (!pane || !doc?.createElement) return;
    if (!setBox) {
      const h = doc.createElement('h4'); h.className = 'st-group jm-perk-group'; h.innerHTML = '<span>通关技能</span><small>PERKS</small><em data-f="perk-runs"></em>';
      setBox = doc.createElement('div'); setBox.className = 'jm-perks';
      pane.append(h, setBox);
      setBox.addEventListener('click', (e) => {
        const t = e.target.closest?.('.toggle[data-perk]'); if (!t) return;
        e.stopPropagation(); store.toggle(t.dataset.perk); paintSettings();
      });
    }
    const runsEl = pane.querySelector('[data-f="perk-runs"]'); if (runsEl) runsEl.textContent = store.runs ? `已通关 ${store.runs} 次 · ${store.owned().length} / ${PERKS.length}` : `0 / ${PERKS.length}`;
    const n = note(), armed = new Set(rules.armed);
    let html = `<p class="jm-perk-note${n && store.owned().length ? ' warn' : ''}">${esc(n || '开着的技能下一局起生效（打到一半改，这一局不变）。')}</p>`;
    for (const p of PERKS) {
      const own = store.owns(p.id), on = store.enabled(p.id);
      const desc = own ? `${p.line}。${armed.has(p.id) ? '这一局已生效' : on ? PERK_TEXT.next : '已关闭'}${p.key ? '' : ''}` : `${PERK_LOCKED.line}。`;
      html += `<div class="row st-row jm-perk-item${own ? '' : ' locked'}" data-k="perk:${p.id}" data-desc="${esc(desc)}" tabindex="-1">`
        + `<label>${perkIcon(own ? p.icon : 'lock', 'jm-perk-ic')}<span><b>${esc(own ? p.name : PERK_LOCKED.name)}</b><small>${esc(own ? p.line : PERK_LOCKED.line)}</small></span></label>`
        + (own ? `<button class="toggle" type="button" data-act="jm-perk" data-perk="${p.id}" aria-pressed="${on}" aria-label="${esc(p.name)}"><i></i><span>${on ? '开启' : '关闭'}</span></button>` : '<span class="jm-perk-lock">未解锁</span>')
        + '</div>';
    }
    setBox.innerHTML = html;
  }
  function paintLobby() {
    if (lobbyNote || !doc?.querySelector) return;
    const facts = doc.querySelector('.jm-lobby dl.facts'); if (!facts) return;
    const dt = doc.createElement('dt'); dt.textContent = '技能'; const dd = doc.createElement('dd'); dd.className = 'jm-perk-lobby'; dd.textContent = '有其他真人时不生效'; dd.title = PERK_TEXT.coop;
    facts.append(dt, dd); lobbyNote = true;
    // 大厅底下那一行也写一句（没进房间时右边那一栏看不到上面那条）
    const foot = doc.querySelector('.jm-lobby .foot');
    if (foot) { const s = doc.createElement('span'); s.className = 'jm-perk-foot'; s.textContent = '通关技能：联机里不生效'; s.title = PERK_TEXT.coop; foot.insertBefore(s, foot.querySelector('.ver')); }
  }
  let settingsUp = false, uiT = 0;

  const api = {
    store, rules, carry, wheel, debug, tune: T,
    // 给枪用的钩子
    active: rules.active, rate: rules.rate, mul: rules.mul, spend: rules.spend, num: rules.num,
    get mode() { return mode; }, get burst() { return B; }, toggleMode,
    get carrying() { return carry.carrying; },
    get run() { return run; }, get live() { return rules.list(); }, get blocked() { return blocked(); },
    enableAll() { store.enableAll(); paintSettings(); },
    /** 输入读完以后、玩家动之前：端着机枪不能冲刺、不能开镜 */
    pre() { if (carry.carrying && G.input) { G.input.sprint = false; G.input.ads = false; } },
    update(dt) {
      if (others()) run.coopSeen = true;
      if (G.game?.state === 'playing' && rules.list().length) run.used = true;
      if (G.input?.touch && !modeBtn) buildTouch();
      const playing = G.game?.state === 'playing', cur = G.weapon?.current;
      // 三连发：切换、小签
      const canMode = playing && rules.active('burst') && cur === 'rifle' && !carry.carrying && !G.roofGun?.active && !director?.riding;
      if (wantMode) { wantMode = false; if (canMode) toggleMode(); }
      if (mode === 'burst' && !rules.active('burst')) mode = 'auto';
      if (tag) { const show = canMode && !rifleLocked(); if (tag.hidden === show) tag.hidden = !show; const t = mode === 'burst' ? '三连发' : '全自动'; if (show && tag.textContent !== t) { tag.textContent = t; tag.classList.toggle('on', mode === 'burst'); } }
      if (modeBtn) { modeBtn.classList.toggle('off', !canMode); modeBtn.classList.toggle('latched', mode === 'burst'); }
      // 手持机枪
      const key = wantHmg; wantHmg = false;
      carry.update(dt, { key: key && playing });
      const h = playing ? carry.hint : null;
      if (hint) { if (hint.hidden === !!h) hint.hidden = !h; const t = h === 'take' ? '卸下机枪 · 端着扫' : h === 'drop' ? '放回枪架' : ''; if (h && hint.dataset.t !== t) { hint.dataset.t = t; hint.innerHTML = `<kbd>M</kbd><span>${t}</span>`; } }
      if (hmgBtn) { hmgBtn.classList.toggle('off', !h); const l = h === 'drop' ? '放回' : '卸下'; const s = hmgBtn.querySelector('span'); if (s && s.textContent !== l) s.textContent = l; }
      // 备弹无限：数字换成 ∞
      if (ui?.classList) { const inf = playing && !!cur && cur !== 'knife' && !carry.carrying && rules.spend(cur, 1) === 0; if (ui.classList.contains('jm-inf') !== inf) ui.classList.toggle('jm-inf', inf); }
      if (announceT > 0 && playing && (announceT -= dt) <= 0) announce();
      // 设置页建好以后把那一组放进去；联机大厅建出来以后补那一句（都只做一次）
      if ((uiT -= dt) <= 0) { uiT = 0.5; if (!settingsUp && G.settingsPage?.panes?.game) { settingsUp = true; paintSettings(); } paintLobby(); }
    },
    paint() { paintOffer(); paintPause(); paintSettings(); },
    dispose() {
      if (disposed) return; disposed = true;
      win?.removeEventListener?.('keydown', onKey); G.events?.off?.('game:state', onState);
      unwrap(); if (magDesc && G.weapon) Object.defineProperty(G.weapon, 'magSize', magDesc);
      carry.dispose(); wheel.dispose(); style?.remove(); tag?.remove(); hint?.remove(); modeBtn?.remove(); hmgBtn?.remove(); offer?.remove(); rateTag?.remove(); pauseRow?.remove(); setBox?.previousElementSibling?.remove?.(); setBox?.remove();
    },
  };
  return api;
}

export const PERKS_CSS = `
/* 射击模式的小签：弹药数上面（手机上弹药在切枪键右边，同样在它上面） */
.jm-firemode { position: absolute; left: 0; bottom: calc(100% + 6px); padding: 2px 7px; border: 1px solid rgba(236, 232, 222, .45); border-radius: 3px; background: rgba(10, 13, 15, .5);
  font: 700 var(--jm-t-xs, 10px)/1.3 var(--f-label, sans-serif); letter-spacing: .14em; color: rgba(236, 232, 222, .8); white-space: nowrap; }
.jm-firemode[hidden] { display: none; }
.jm-firemode.on { border-color: #ff3b2a; color: #fff; background: rgba(216, 38, 28, .42); }
.jm-firemode::before { content: 'N'; margin-right: 6px; padding: 0 3px; border-radius: 2px; background: rgba(236, 232, 222, .82); color: #14181b; font: 700 9px/1.2 var(--f-mono, monospace); letter-spacing: 0; }
.is-touch .jm-firemode::before { display: none; }
.jm-knife .jm-firemode, .jm-mg .jm-firemode, .jm-riding .jm-firemode { display: none; }
/* 备弹无限：「/ 90」换成「/ ∞」 */
.jm-inf .h-ammo-r { font-size: 0 !important; }
.jm-inf .h-ammo-r::after { content: '/ ∞'; font: 600 20px/1 var(--f-mono, monospace); color: #9fe3a8; }
.is-touch.jm-inf .h-ammo-r::after, .is-touch .jm-inf .h-ammo-r::after { font-size: 15px; }
/* 手持机枪：提示条（准星下面偏右）、端着的时候用不着的键和步枪的子弹数藏起来 */
.jm-perk-hint { position: absolute; left: 50%; top: calc(50% + 118px); transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 4px 10px; border-radius: 3px; background: rgba(10, 13, 15, .58);
  font: 600 var(--jm-t-s, 11px)/1.4 var(--f-label, sans-serif); letter-spacing: .08em; color: #ece8de; white-space: nowrap; pointer-events: none; }
.jm-perk-hint[hidden] { display: none; }
.jm-perk-hint kbd { min-width: 18px; padding: 1px 5px; border-radius: 3px; background: #ffb347; color: #14181b; font: 700 11px/1.3 var(--f-mono, monospace); text-align: center; }
.is-touch .jm-perk-hint { display: none; }
.jm-hmg .t-reload, .jm-hmg .t-ads, .jm-hmg .t-melee, .jm-hmg .t-swap { display: none !important; }
.jm-hmg .h-ammo { display: none !important; }
/* 手机按键：连发（换弹键上面）、机枪（治疗键左边）；竖屏在跳跃键上面一排 */
#ui .t-mode, #ui .t-hmg { border-color: rgba(255, 110, 96, .75); color: #ffc9c2; }
#ui .t-mode.latched { background: rgba(216, 38, 28, .5); border-color: #ff3b2a; color: #fff; }
#ui .t-mode, #ui .t-hmg { width: 50px; height: 50px; right: calc(20px + var(--sar)); bottom: calc(250px + var(--sab)); }
#ui .t-hmg { right: calc(80px + var(--sar)); }
@media (orientation: landscape) {
  #ui .t-mode { width: 48px; height: 48px; right: calc(203px + var(--sar)); bottom: calc(232px + var(--sab)); left: auto; top: auto; }
  #ui .t-hmg { width: 54px; height: 54px; right: calc(340px + var(--sar)); bottom: calc(166px + var(--sab)); left: auto; top: auto; }
}
#ui .t-mode.has-ic.lbl, #ui .t-hmg.has-ic.lbl { padding: 5px 0 4px; }
#ui .t-mode.has-ic.lbl .t-ic, #ui .t-hmg.has-ic.lbl .t-ic { width: 20px; height: 20px; }
/* 结算页：转盘那一块、评级旁边的「技能加成」 */
.jm-perk-offer { margin: 12px 0 2px; font-family: var(--cd-ui, sans-serif); }
.jm-perk-offer[hidden] { display: none; }
.jm-perk-spin, .jm-perk-got { position: relative; width: 100%; display: flex; align-items: center; gap: 12px; padding: 9px 14px 9px 12px; border: 1px solid rgba(255, 59, 42, .8); border-radius: 0; color: #fff; text-align: left; font-family: inherit;
  background: linear-gradient(90deg, rgba(216, 38, 28, .5), rgba(216, 38, 28, .1)); }
.jm-perk-spin { cursor: pointer; animation: jm-perk-glow 1.8s ease-in-out infinite; }
@keyframes jm-perk-glow { 50% { box-shadow: 0 0 22px rgba(255, 59, 42, .55), inset 0 0 0 1px rgba(255, 255, 255, .12); } }
.jm-perk-spin:is(:hover, :focus-visible) { outline: none; background: linear-gradient(90deg, rgba(255, 59, 42, .8), rgba(216, 38, 28, .3)); }
.jm-perk-spin > i, .jm-perk-got > i { flex: none; width: 38px; height: 38px; display: grid; place-items: center; background: linear-gradient(135deg, #ff3b2a, #8f1a13); }
.jm-perk-spin > i .jw-ic, .jm-perk-got > i .jw-ic { width: 24px; height: 24px; }
.jm-perk-spin > i { border-radius: 50%; animation: jm-perk-turn 3.2s linear infinite; background: conic-gradient(#ff3b2a 0 25%, #17181a 0 50%, #ff3b2a 0 75%, #17181a 0); box-shadow: 0 0 0 2px #060707, 0 0 0 3px rgba(255, 255, 255, .3); }
.jm-perk-spin > i .jw-ic { display: none; }
@keyframes jm-perk-turn { to { transform: rotate(360deg); } }
.jm-perk-spin > span, .jm-perk-got > span { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.jm-perk-spin b, .jm-perk-got b { font: 700 17px/1.1 var(--cd-ui, sans-serif); letter-spacing: .24em; }
.jm-perk-got b { font: 400 24px/1 var(--cd-brush, sans-serif); letter-spacing: .08em; }
.jm-perk-spin small, .jm-perk-got small { font: 400 11.5px/1.3 var(--cd-ui, sans-serif); letter-spacing: .06em; color: rgba(236, 232, 223, .78); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.jm-perk-spin u { text-decoration: none; font: 400 22px/1 var(--cd-ui, sans-serif); color: #fff; }
.jm-perk-got { border-color: rgba(255, 255, 255, .16); background: rgba(255, 255, 255, .035); }
.jm-perk-got em { flex: none; padding: 3px 8px; font: 600 10px/1.2 var(--cd-ui, sans-serif); font-style: normal; letter-spacing: .16em; color: #ff3b2a; border: 1px solid rgba(255, 59, 42, .55); }
.jm-perk-line { margin: 0; display: flex; align-items: baseline; gap: 10px; padding: 8px 12px; border-left: 2px solid rgba(255, 59, 42, .7); background: rgba(255, 255, 255, .035); }
.jm-perk-line b { font: 700 13px/1.3 var(--cd-ui, sans-serif); letter-spacing: .16em; color: #fff; }
.jm-perk-line span { font: 400 11.5px/1.3 var(--cd-ui, sans-serif); letter-spacing: .06em; color: rgba(236, 232, 223, .6); }
.menu .m-card[data-s="complete"] .m-rating { position: relative; }
.jm-perk-tag { display: inline-block; margin-left: 12px; padding: 3px 8px; vertical-align: 8px; font: 600 10px/1.2 var(--cd-ui, sans-serif); font-style: normal; letter-spacing: .16em; color: #ffb347; border: 1px solid rgba(255, 179, 71, .55); white-space: nowrap; }
.jm-perk-tag[hidden] { display: none; }
/* 暂停页：一行「技能」 */
.jm-perk-row { width: 100%; display: flex; align-items: center; gap: 10px; min-height: 38px; margin: 10px 0 8px; padding: 0 12px; border: 1px solid rgba(255, 255, 255, .12); border-left: 2px solid rgba(255, 59, 42, .75); border-radius: 0;
  background: rgba(255, 255, 255, .03); color: rgba(236, 232, 223, .86); font-family: var(--cd-ui, sans-serif); text-align: left; cursor: pointer; }
.jm-perk-row:is(:hover, :focus-visible) { outline: none; border-color: #ff3b2a; color: #fff; }
.jm-perk-row b { flex: none; font: 700 13px/1 var(--cd-ui, sans-serif); letter-spacing: .2em; }
.jm-perk-row i { flex: none; font: 600 12px/1 var(--cd-latin, sans-serif); font-style: normal; letter-spacing: .08em; color: #ff3b2a; }
.jm-perk-row span { flex: 1 1 auto; min-width: 0; font: 400 12px/1.3 var(--cd-ui, sans-serif); letter-spacing: .04em; color: rgba(236, 232, 223, .62); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.jm-perk-row.warn span { color: #ffb347; }
.jm-perk-row u { flex: none; text-decoration: none; color: rgba(236, 232, 223, .5); }
@media (max-height: 520px) { .jm-perk-row { min-height: 32px; margin: 4px 0 6px; } .jm-perk-offer { margin: 6px 0 2px; } .jm-perk-spin, .jm-perk-got { padding: 6px 12px 6px 10px; } .jm-perk-spin > i, .jm-perk-got > i { width: 30px; height: 30px; } .jm-perk-spin b { font-size: 15px; } .jm-perk-got b { font-size: 20px; } }
/* 设置页「玩法」里的技能 */
.jm-perk-group em { margin-left: auto; font: 500 11px/1 var(--st-ui, sans-serif); font-style: normal; letter-spacing: .1em; color: var(--st-dim, rgba(236, 232, 223, .62)); }
.jm-perk-note { margin: 2px 0 8px; font: 400 12.5px/1.6 var(--st-ui, sans-serif); letter-spacing: .04em; color: var(--st-dim, rgba(236, 232, 223, .62)); }
.jm-perk-note.warn { color: #ffb347; }
.jm-perk-item label { display: flex; align-items: center; gap: 12px; min-width: 0; }
.jm-perk-item label > span { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.jm-perk-item label b { font-weight: 700; letter-spacing: .08em; }
.jm-perk-item label small { font: 400 11.5px/1.35 var(--st-ui, sans-serif); letter-spacing: .03em; color: var(--st-dim, rgba(236, 232, 223, .62)); white-space: normal; }
.jm-perk-ic { flex: none; width: 26px; height: 26px; padding: 4px; color: #fff; background: linear-gradient(135deg, #ff3b2a, #8f1a13); }
.jm-perk-item.locked .jm-perk-ic { background: rgba(255, 255, 255, .06); color: var(--st-faint, rgba(236, 232, 223, .34)); }
.jm-perk-item.locked label b { color: var(--st-faint, rgba(236, 232, 223, .34)); letter-spacing: .2em; }
.jm-perk-lock { font: 500 11px/1 var(--st-ui, sans-serif); letter-spacing: .16em; color: var(--st-faint, rgba(236, 232, 223, .34)); white-space: nowrap; }
.jm-lobby .jm-perk-lobby { color: var(--lb-amber, #d6c35a); }
.jm-lobby .foot .jm-perk-foot { flex: none; font-size: 11px; letter-spacing: .04em; color: var(--lb-amber, #d6c35a); white-space: nowrap; }
@media (max-width: 700px), (max-height: 520px) { .jm-lobby .foot .jm-perk-foot { display: none; } }
`;
