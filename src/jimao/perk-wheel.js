// 丧尸围城：通关转盘（结算页上「转动转盘」打开的那一层）。
// 抽到哪个在打开之前就定了、也存了（perks.js 的 completeRun）；这里只是把它转给人看：
//   起手往回带一下 → 甩出去转 PERK_TUNE.wheel.turns 圈、越转越慢 → 指针每过一格「嗒」一声、抖一下 → 停在那一格 → 弹出技能卡。
// 转的时候点一下 / 按空格、回车、Esc 直接跳到结果（手机上点哪儿都行）；系统设了「减少动态效果」的转得短。
// 盘面上是全部技能：已经有的那几格是暗的、打了勾，指针不会停在上面（抽的时候只在没有的里面均匀抽，和格子多大没关系）。
// 样子跟结算卡片、首页主菜单一套：红黑、毛笔字标题。上半个文件是纯函数（落点、角度、过了几格），node 里能测。
import { PERKS, PERK_TUNE, PERK_TEXT, perkOf } from './perks.js';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const mod = (a, n) => ((a % n) + n) % n;

/**
 * 转到第 index 格要停在多少度。n：一共几格（第 i 格占盘面上从正上方顺时针 i × seg 到 (i + 1) × seg 度）；指针在正上方，盘顺时针转 angle 度。
 * 落点在那一格里随机偏一点（离两边至少留 margin × 格宽），不是每次都停在正中。返回 { final（一共转多少度）, local（指针指着盘面上哪一度）, seg, index }
 */
export function wheelPlan(n, index, { rnd = Math.random, turns = PERK_TUNE.wheel.turns, margin = PERK_TUNE.wheel.margin } = {}) {
  const seg = 360 / Math.max(1, n), i = Math.max(0, Math.min(n - 1, index | 0));
  const off = (clamp01(+rnd() || 0) - 0.5) * (1 - 2 * margin), local = (i + 0.5 + off) * seg;
  return { final: turns * 360 + mod(360 - local, 360), local, seg, index: i };
}
/** 盘转了 angle 度时指针指着第几格 */
export const segmentAt = (n, angle) => Math.min(n - 1, Math.floor(mod(360 - mod(angle, 360), 360) / (360 / n)));
/** 从 a0 转到 a1 度，指针过了几道格子边（每过一道「嗒」一声） */
export const ticksBetween = (n, a0, a1) => { const seg = 360 / n; return Math.abs(Math.floor(a1 / seg) - Math.floor(a0 / seg)); };
/**
 * 开转以后 t 秒盘在多少度：先用 windup 秒往回带 back 度，再甩出去，三次方减速转到 plan.final（最后一秒只挪十几度，慢慢蹭过最后一格）。
 * t 超过总时长就停在 final。返回 { angle, done, spinning（过了起手、正在转） }
 */
export function wheelAt(plan, t, { seconds = PERK_TUNE.wheel.seconds, windup = PERK_TUNE.wheel.windup, back = PERK_TUNE.wheel.back } = {}) {
  if (t <= 0) return { angle: 0, done: false, spinning: false };
  if (t < windup) return { angle: -back * Math.sin((t / windup) * Math.PI / 2), done: false, spinning: false };
  const p = clamp01((t - windup) / Math.max(1e-6, seconds - windup)), e = 1 - (1 - p) ** 3;
  return { angle: -back + (plan.final + back) * e, done: p >= 1, spinning: p < 1 };
}

/** 技能图标：24 × 24 的线稿（跟手机按键的图标一个画法），跟着文字颜色 */
export const PERK_ICONS = Object.freeze({
  rapid: '<path d="M3 7h6M2 12h8M3 17h6" opacity=".6"/><path d="M12 8.5h5.5l3.5 3.5-3.5 3.5H12z"/>',
  reload: '<path d="M19.5 12.5a7.5 7.5 0 1 1-2.2-5.8"/><path d="M19.8 3.8v4.4h-4.4"/><rect x="10" y="9" width="4" height="7.5" rx="1"/>',
  burst: '<path d="M5 20v-9.5c0-2 .7-3.6 1.8-4.8C7.900 6.900 8.600 8.500 8.600 10.500V20zM10.2 20v-9.500c0-2 .700-3.600 1.800-4.800 1.100 1.200 1.800 2.800 1.800 4.800V20zM15.400 20v-9.500c0-2 .700-3.600 1.800-4.800 1.100 1.200 1.800 2.800 1.800 4.800V20z"/><path d="M4 16.500h16" opacity=".55"/>',
  shells: '<path d="M4.500 20v-9c0-2.500 1.100-4.500 2.800-6 1.700 1.500 2.800 3.500 2.800 6v9z"/><path d="M4.500 16.500h5.600" opacity=".55"/><path d="M13.200 12c0-1.400 1-2.400 2.200-2.400 2.300 0 2.600 4.800 4.900 4.800 1.200 0 2.200-1 2.200-2.400s-1-2.400-2.200-2.400c-2.300 0-2.600 4.800-4.900 4.800-1.200 0-2.200-1-2.200-2.400z"/>',
  volley: '<circle cx="6.500" cy="15.500" r="3.600"/><circle cx="17.500" cy="15.500" r="3.600"/><circle cx="12" cy="7.500" r="3.600"/><path d="M12 11.100v3M9.400 13.400l1.300-1.300M14.600 13.400l-1.300-1.300" opacity=".55"/>',
  hmg: '<path d="M2.5 10h10.5"/><path d="M2.5 8.4v3.2" stroke-width="2.6"/><rect x="13" y="7.5" width="6.5" height="5" rx="1"/><path d="M19.5 9h2.5v3.5"/><rect x="13.8" y="12.5" width="4" height="4" rx=".6"/><path d="M6.5 10l-2.5 8.5M6.5 10l2.5 8.5"/>',
  ammo: '<path d="M3.500 20v-9c0-2.300.800-4.200 2-5.600 1.200 1.400 2 3.300 2 5.600v9zM9 20v-9c0-2.300.800-4.200 2-5.600 1.200 1.400 2 3.300 2 5.600v9z"/><path d="M3.500 16.500h9.500" opacity=".55"/><path d="M15 13.500c0-1.200.800-2 1.800-2 1.900 0 2.100 4 4 4 1 0 1.800-.800 1.800-2s-.800-2-1.800-2c-1.900 0-2.100 4-4 4-1 0-1.800-.800-1.800-2z"/>',
  lock: '<rect x="5.500" y="10.500" width="13" height="9.500" rx="1.500"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>',
});
export const perkIcon = (name, cls = 'jw-ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PERK_ICONS[name] || PERK_ICONS.lock}</svg>`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** 盘面的 SVG：每格一块扇形（红黑相间；已经有的是暗的）、图标、名字，格子边上一圈铆钉 */
export function wheelSvg(perks = PERKS, had = new Set()) {
  const n = perks.length, seg = 360 / n, R = 96, pt = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [(Math.cos(a) * r).toFixed(2), (Math.sin(a) * r).toFixed(2)]; };
  let out = `<svg class="jw-svg" viewBox="-100 -100 200 200" aria-hidden="true"><circle r="99" class="jw-rim"/>`;
  perks.forEach((p, i) => {
    const [x0, y0] = pt(i * seg, R), [x1, y1] = pt((i + 1) * seg, R), own = had.has(p.id);
    out += `<g class="jw-seg${own ? ' had' : ''}${n % 2 && i === n - 1 ? ' odd' : i % 2 ? ' alt' : ''}" data-id="${p.id}"><path d="M0 0L${x0} ${y0}A${R} ${R} 0 0 1 ${x1} ${y1}Z"/>`
      + `<g transform="rotate(${((i + 0.5) * seg).toFixed(2)})"><text y="-74" text-anchor="middle">${esc(p.name)}</text>`
      + `<g transform="translate(-11 -64) scale(0.92)" class="jw-gi" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PERK_ICONS[p.icon] || ''}</g>`
      + (own ? '<text y="-30" text-anchor="middle" class="jw-had">已有</text>' : '') + '</g></g>';
  });
  for (let i = 0; i < n; i++) { const [x, y] = pt(i * seg, R); out += `<circle cx="${x}" cy="${y}" r="2.6" class="jw-pin"/>`; }
  return `${out}<circle r="${R}" class="jw-edge"/></svg>`;
}

/**
 * 转盘那一层。root：挂在哪（#ui）；audio：G.audio（play(name, { gain, pitch })；没声音 / 关了声音就是静的）；
 * onClose(result)：收下以后；reduced()：是不是要减少动态效果。
 * open({ id, run, had（抽之前已经有的 id）, total }) 打开停在「转动转盘」；spin() 开转；skip() 跳到结果；close()。
 * 返回 { el, open, spin, skip, close, phase, dispose }
 */
export function createPerkWheel({ root = null, audio = null, onClose = null, onReveal = null, doc = globalThis.document, win = globalThis.window, rnd = Math.random,
  reduced = () => !!win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches, now = () => (globalThis.performance?.now?.() ?? Date.now()) / 1000 } = {}) {
  if (!doc?.createElement) return { el: null, open() { return false; }, spin() {}, skip() {}, close() {}, phase: 'closed', dispose() {} };
  const el = doc.createElement('div'); el.className = 'jm-wheel'; el.hidden = true; el.dataset.phase = 'closed';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', '通关转盘');
  el.innerHTML = `<div class="jw-box">
    <header class="jw-head"><small data-f="k"></small><b>技能转盘</b><span>SKILL WHEEL</span></header>
    <div class="jw-stage"><div class="jw-glow"></div><div class="jw-disc"></div><div class="jw-hub"><b>技</b></div><div class="jw-ptr"><i></i></div></div>
    <div class="jw-side">
      <p class="jw-tip" data-f="tip"></p>
      <button type="button" class="jw-go" data-w="go"></button>
      <div class="jw-card" hidden><small data-f="ck"></small><div class="jw-card-top"><span class="jw-card-ic" data-f="ci"></span><b data-f="cn"></b></div><p data-f="cl"></p><em>${PERK_TEXT.next}</em>
        <button type="button" class="jw-ok" data-w="ok">收下</button></div>
    </div></div>`;
  (root || doc.body).appendChild(el);
  const $ = (s) => el.querySelector(s), disc = $('.jw-disc'), ptr = $('.jw-ptr'), go = $('[data-w="go"]'), card = $('.jw-card'), tip = $('[data-f="tip"]');
  let cur = null, plan = null, t0 = 0, last = 0, raf = 0, phase = 'closed', dur = PERK_TUNE.wheel.seconds, tickAt = 0;
  const setPhase = (p) => { phase = p; el.dataset.phase = p; };
  const turn = (deg) => { disc.style.transform = `rotate(${deg.toFixed(3)}deg)`; };
  const play = (name, o) => { try { audio?.play?.(name, o); } catch { /* 没声音就算了 */ } };
  const frame = (f) => (win?.requestAnimationFrame ? win.requestAnimationFrame(f) : setTimeout(f, 16));
  const cancel = (id) => { if (win?.cancelAnimationFrame) win.cancelAnimationFrame(id); else clearTimeout(id); };

  function tick(n, speed) {
    if (n <= 0) return;
    // 转得快的时候不是每一格都响（一帧过好几格只响一声），越慢音越低
    const t = now(); if (t - tickAt < 0.03) return; tickAt = t;
    play('ui_hover', { gain: 0.55, pitch: 0.85 + Math.min(0.8, speed / 900) });
    ptr.classList.remove('hit'); void ptr.offsetWidth; ptr.classList.add('hit');
  }
  function step() {
    raf = 0; if (phase !== 'spin') return;
    const t = now() - t0, s = wheelAt(plan, t, { seconds: dur });
    if (s.spinning || s.done) tick(ticksBetween(plan.n, last, s.angle), Math.abs(s.angle - last) * 60);
    last = s.angle; turn(s.angle);
    if (s.done) reveal(); else raf = frame(step);
  }
  function reveal() {
    if (raf) { cancel(raf); raf = 0; }
    turn(plan.final); setPhase('reveal');
    const p = perkOf(cur.id);
    for (const g of el.querySelectorAll('.jw-seg')) g.classList.toggle('win', g.dataset.id === cur.id);
    $('[data-f="ck"]').textContent = `第 ${cur.run} 周目通关奖励 · 已解锁 ${cur.count} / ${cur.total}`;
    $('[data-f="ci"]').innerHTML = perkIcon(p.icon); $('[data-f="cn"]').textContent = p.name; $('[data-f="cl"]').textContent = p.line;
    card.hidden = false; go.hidden = true; tip.hidden = true;
    play('objective_all', { gain: 0.8 });
    try { onReveal?.(cur); } catch { /* */ }
    try { $('[data-w="ok"]').focus({ preventScroll: true }); } catch { /* */ }
  }
  const api = {
    el,
    get phase() { return phase; }, get plan() { return plan; },
    open({ id, run = 1, had = [], total = PERKS.length } = {}) {
      if (!perkOf(id)) return false;
      const hs = new Set(had); hs.delete(id);
      cur = { id, run, total, count: hs.size + 1 };
      disc.innerHTML = wheelSvg(PERKS, hs); turn(0); last = 0;
      plan = { ...wheelPlan(PERKS.length, PERKS.findIndex((p) => p.id === id), { rnd }), n: PERKS.length };
      $('[data-f="k"]').textContent = `通关奖励 · 第 ${run} 周目`;
      tip.textContent = '没拿到的技能里随机抽一个。结果已经记下了，转给你看——点一下开转，再点一下跳过。'; tip.hidden = false;
      go.textContent = '转动转盘'; go.hidden = false; card.hidden = true;
      el.hidden = false; setPhase('idle');
      try { go.focus({ preventScroll: true }); } catch { /* */ }
      return true;
    },
    spin() {
      if (phase !== 'idle') return false;
      dur = reduced() ? PERK_TUNE.wheel.quick : PERK_TUNE.wheel.seconds;
      t0 = now(); last = 0; setPhase('spin'); go.textContent = '跳过'; tip.textContent = '点一下 / 空格：直接看结果';
      play('ui_click', { gain: 0.8 });
      raf = frame(step);
      return true;
    },
    skip() { if (phase === 'spin') reveal(); },
    /** 调试 / 截图：把转盘摆到开转后第 t 秒的样子（不走时钟） */
    pose(t) { if (!plan) return; const s = wheelAt(plan, t, { seconds: dur }); turn(s.angle); return s; },
    close() {
      if (phase === 'closed') return;
      if (raf) { cancel(raf); raf = 0; }
      const done = phase === 'reveal', r = cur;
      el.hidden = true; setPhase('closed');
      try { onClose?.({ ...r, seen: done }); } catch { /* */ }
    },
    dispose() { if (raf) cancel(raf); win?.removeEventListener?.('keydown', onKey, true); win?.removeEventListener?.('keyup', onKeyUp, true); el.remove(); },
  };
  // 点哪儿都行：没转 → 开转；在转 → 跳过；出结果了 → 只有「收下」关
  for (const t of ['pointerdown', 'mousedown', 'touchstart', 'wheel']) el.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    const w = e.target.closest?.('[data-w]')?.dataset.w;
    if (w === 'ok') { api.close(); return; }
    if (phase === 'idle') api.spin(); else if (phase === 'spin') api.skip();
  });
  // 开着的时候按键全接住（结算页按键会走到原游戏的菜单上）
  function onKey(e) {
    if (el.hidden) return;
    e.stopImmediatePropagation(); e.preventDefault?.();
    if (e.repeat) return;
    const k = e.code || e.key;
    if (k === 'Space' || k === 'Enter' || k === 'NumpadEnter' || k === 'Escape') { if (phase === 'idle') { if (k !== 'Escape') api.spin(); } else if (phase === 'spin') api.skip(); else api.close(); }
  }
  function onKeyUp(e) { if (!el.hidden) { e.stopImmediatePropagation(); e.preventDefault?.(); } }
  win?.addEventListener?.('keydown', onKey, true); win?.addEventListener?.('keyup', onKeyUp, true);
  return api;
}

export const PERK_WHEEL_CSS = `
.jm-wheel { --jw-red: #d8261c; --jw-hot: #ff3b2a; --jw-ink: #ece8df; --jw-dim: rgba(236, 232, 223, .62); --jw-size: min(64vh, 46vw, 540px);
  --jw-brush: 'TitleBrush', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif; --jw-latin: 'TitleLatin', 'Oswald', 'Arial Narrow', 'Roboto Condensed', sans-serif;
  --jw-ui: 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif;
  position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; pointer-events: auto; cursor: pointer; overflow: hidden;
  padding: calc(14px + var(--sat, 0px)) calc(18px + var(--sar, 0px)) calc(14px + var(--sab, 0px)) calc(18px + var(--sal, 0px));
  background: radial-gradient(90% 80% at 34% 50%, rgba(216, 38, 28, .2), rgba(216, 38, 28, 0) 62%), linear-gradient(90deg, rgba(5, 6, 7, .97), rgba(8, 9, 10, .95));
  color: var(--jw-ink); font-family: var(--jw-ui); user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
.jm-wheel[hidden] { display: none; }
.jm-wheel *, .jm-wheel *::before, .jm-wheel *::after { box-sizing: border-box; }
.jw-box { display: grid; grid-template-columns: auto minmax(240px, 380px); grid-template-areas: 'stage head' 'stage side'; grid-template-rows: auto 1fr; column-gap: clamp(28px, 5vw, 72px); row-gap: 18px; align-items: start; max-width: 100%; max-height: 100%; }
.jw-head { grid-area: head; align-self: end; padding-top: 4vh; }
.jw-head small { display: block; font: 500 12px/1.3 var(--jw-ui); letter-spacing: .3em; color: var(--jw-dim); }
.jw-head b { display: block; margin: 10px 0 6px; font: 400 clamp(44px, 6vw, 76px)/1 var(--jw-brush); letter-spacing: .06em; color: #fff; text-shadow: 0 2px 22px rgba(0, 0, 0, .8), 0 0 34px rgba(216, 38, 28, .35); }
.jw-head span { font: 500 12px/1 var(--jw-latin); letter-spacing: .42em; color: var(--jw-hot); }
.jw-stage { grid-area: stage; position: relative; width: var(--jw-size); height: var(--jw-size); align-self: center; }
.jw-glow { position: absolute; inset: -9%; border-radius: 50%; background: radial-gradient(closest-side, rgba(216, 38, 28, .34), rgba(216, 38, 28, 0) 72%); pointer-events: none; }
.jw-disc { position: absolute; inset: 0; will-change: transform; filter: drop-shadow(0 18px 34px rgba(0, 0, 0, .6)); }
.jw-svg { width: 100%; height: 100%; display: block; overflow: visible; }
.jw-rim { fill: #0b0c0d; stroke: rgba(255, 255, 255, .16); stroke-width: 1; }
.jw-edge { fill: none; stroke: rgba(255, 59, 42, .55); stroke-width: 1.2; }
.jw-seg path { fill: #a8221a; stroke: #060707; stroke-width: 1.2; }
.jw-seg.alt path { fill: #17181a; }
.jw-seg.odd path { fill: #5c1510; }
.jw-seg text { fill: #fff; font: 700 11.5px/1 var(--jw-ui); letter-spacing: .04em; }
.jw-seg .jw-gi { stroke: rgba(255, 255, 255, .92); }
.jw-seg.alt text { fill: #f3d9d4; } .jw-seg.alt .jw-gi { stroke: var(--jw-hot); }
.jw-seg.had path { fill: #232527; } .jw-seg.had.alt path { fill: #131415; } .jw-seg.had.odd path { fill: #1b1c1e; }
.jw-seg.had text { fill: rgba(236, 232, 223, .34); } .jw-seg.had .jw-gi { stroke: rgba(236, 232, 223, .28); }
.jw-seg .jw-had { font: 600 6.5px/1 var(--jw-ui); letter-spacing: .2em; fill: rgba(236, 232, 223, .4); }
.jw-pin { fill: #e9e4d8; stroke: #050505; stroke-width: .8; }
.jm-wheel[data-phase="reveal"] .jw-seg:not(.win) { opacity: .38; transition: opacity .35s; }
.jm-wheel[data-phase="reveal"] .jw-seg.win path { fill: var(--jw-hot); }
.jm-wheel[data-phase="reveal"] .jw-seg.win text { fill: #fff; } .jm-wheel[data-phase="reveal"] .jw-seg.win .jw-gi { stroke: #fff; }
.jw-hub { position: absolute; left: 50%; top: 50%; width: 21%; height: 21%; transform: translate(-50%, -50%); border-radius: 50%; display: grid; place-items: center;
  background: radial-gradient(circle at 36% 30%, #ff5a48, #b81d14 58%, #6d0f0a); box-shadow: 0 0 0 3px #060707, 0 0 0 4.5px rgba(255, 255, 255, .22), 0 8px 22px rgba(0, 0, 0, .6); pointer-events: none; }
.jw-hub b { font: 400 calc(var(--jw-size) * .1)/1 var(--jw-brush); color: #fff; text-shadow: 0 2px 6px rgba(0, 0, 0, .5); }
.jw-ptr { position: absolute; left: 50%; top: -3.2%; width: 9%; height: 12%; transform: translateX(-50%); transform-origin: 50% 12%; pointer-events: none; filter: drop-shadow(0 4px 6px rgba(0, 0, 0, .6)); }
.jw-ptr i { position: absolute; inset: 0; background: linear-gradient(180deg, #fff, #e9e4d8); clip-path: polygon(50% 100%, 4% 16%, 22% 0, 78% 0, 96% 16%); }
.jw-ptr::after { content: ''; position: absolute; left: 50%; top: 14%; width: 22%; aspect-ratio: 1; transform: translateX(-50%); border-radius: 50%; background: var(--jw-red); }
.jw-ptr.hit { animation: jw-hit .12s ease-out; }
@keyframes jw-hit { 0% { transform: translateX(-50%) rotate(-16deg); } 100% { transform: translateX(-50%) rotate(0); } }
.jw-side { grid-area: side; align-self: start; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.jw-tip { margin: 0; font: 400 13px/1.75 var(--jw-ui); letter-spacing: .04em; color: var(--jw-dim); }
.jw-go, .jw-ok { min-height: 54px; padding: 0 22px; border: 1px solid rgba(255, 59, 42, .85); border-radius: 0; color: #fff; font: 700 17px/1.2 var(--jw-ui); letter-spacing: .3em; text-align: left; cursor: pointer;
  background: linear-gradient(90deg, rgba(216, 38, 28, .9), rgba(216, 38, 28, .45)); box-shadow: inset 4px 0 0 var(--jw-hot); }
.jw-go:is(:hover, :focus-visible), .jw-ok:is(:hover, :focus-visible) { outline: none; background: linear-gradient(90deg, rgba(255, 59, 42, .95), rgba(216, 38, 28, .55)); }
.jm-wheel[data-phase="idle"] .jw-go { animation: jw-pulse 1.6s ease-in-out infinite; }
@keyframes jw-pulse { 50% { box-shadow: inset 4px 0 0 var(--jw-hot), 0 0 26px rgba(255, 59, 42, .5); } }
.jm-wheel[data-phase="spin"] .jw-go { background: rgba(255, 255, 255, .04); border-color: rgba(255, 255, 255, .2); box-shadow: none; color: rgba(236, 232, 223, .8); font-size: 14px; letter-spacing: .2em; min-height: 44px; }
.jw-card { position: relative; padding: 18px 20px 18px 24px; background: linear-gradient(90deg, rgba(14, 15, 17, .98), rgba(10, 11, 12, .94)); box-shadow: 0 24px 70px rgba(0, 0, 0, .6), inset 0 0 0 1px rgba(255, 255, 255, .08); animation: jw-card .42s cubic-bezier(.2, .9, .25, 1.15); cursor: default; }
.jw-card[hidden] { display: none; }
.jw-card::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--jw-hot); box-shadow: 0 0 16px var(--jw-red); }
@keyframes jw-card { 0% { opacity: 0; transform: translateY(16px) scale(.96); } 100% { opacity: 1; transform: none; } }
.jw-card small { display: block; font: 500 11px/1.3 var(--jw-ui); letter-spacing: .22em; color: var(--jw-dim); }
.jw-card-top { display: flex; align-items: center; gap: 14px; margin: 12px 0 8px; }
.jw-card-ic { flex: none; width: 58px; height: 58px; display: grid; place-items: center; color: #fff; background: linear-gradient(135deg, var(--jw-hot), #8f1a13); box-shadow: 0 0 22px rgba(216, 38, 28, .5); }
.jw-card-ic .jw-ic { width: 36px; height: 36px; }
.jw-card b { font: 400 clamp(34px, 4.4vw, 50px)/1 var(--jw-brush); letter-spacing: .06em; color: #fff; text-shadow: 0 0 24px rgba(216, 38, 28, .45); }
.jw-card p { margin: 0 0 10px; font: 400 14px/1.7 var(--jw-ui); letter-spacing: .04em; color: var(--jw-ink); }
.jw-card em { display: inline-block; margin-bottom: 16px; padding: 4px 10px; font: 600 11px/1.2 var(--jw-ui); font-style: normal; letter-spacing: .2em; color: var(--jw-hot); border: 1px solid rgba(255, 59, 42, .55); }
.jw-ok { display: block; width: 100%; }
/* 手机横屏：盘在左边占满高度，右边标题收小 */
@media (max-height: 520px) {
  .jm-wheel { --jw-size: min(80vh, 42vw, 320px); }
  .jw-box { column-gap: 26px; row-gap: 8px; grid-template-columns: auto minmax(200px, 340px); }
  .jw-head { padding-top: 0; } .jw-head b { font-size: clamp(30px, 11vh, 44px); margin: 4px 0 4px; } .jw-head small, .jw-head span { font-size: 10px; }
  .jw-tip { font-size: 12px; line-height: 1.6; } .jw-side { gap: 10px; }
  .jw-go, .jw-ok { min-height: 44px; font-size: 15px; }
  .jw-card { padding: 10px 14px 12px 18px; } .jw-card-top { margin: 6px 0 4px; gap: 10px; } .jw-card-ic { width: 40px; height: 40px; } .jw-card-ic .jw-ic { width: 26px; height: 26px; }
  .jw-card b { font-size: clamp(26px, 9vh, 34px); } .jw-card p { font-size: 12.5px; margin-bottom: 6px; line-height: 1.55; } .jw-card em { margin-bottom: 8px; }
  .jm-wheel[data-phase="reveal"] .jw-head small, .jm-wheel[data-phase="reveal"] .jw-head span { display: none; }
}
/* 竖屏：标题、盘、按钮 / 结果卡从上到下 */
@media (orientation: portrait) {
  .jm-wheel { --jw-size: min(84vw, 42vh, 460px); align-items: flex-start; overflow-y: auto; }
  .jw-box { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'head' 'stage' 'side'; grid-template-rows: auto auto auto; row-gap: 18px; width: 100%; justify-items: center; margin: auto 0; }
  .jw-head { padding-top: 0; text-align: center; } .jw-head b { font-size: clamp(40px, 13vw, 60px); }
  .jw-stage { margin-top: 10px; }
  .jw-side { width: min(100%, 420px); }
  .jw-tip { text-align: center; }
}
@media (prefers-reduced-motion: reduce) { .jm-wheel[data-phase="idle"] .jw-go, .jw-ptr.hit, .jw-card { animation: none; } }
`;
