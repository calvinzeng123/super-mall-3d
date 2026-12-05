// 零点突围：触屏移动的两道保险。
// 1) 备用摇杆：用 Pointer Events 再跟一遍左半边那根拇指（pointerId 只拿 === 比较，不看正负）。
//    原游戏的摇杆读 Touch.identifier，iOS 上这个 id 可能是负数，以前被当成「没有手指」，摇杆圈出来了人却不动
//    （这一处已经在 scripts/jimao/patches.mjs 里修掉）。万一 iOS 的触摸还有别的怪脾气，这里接着顶上：
//    原游戏这一帧算出来的移动是 0、左边却确实按着一根手指并且推开了，就用这里算的移动。
// 2) 摇杆的「家」：没按的时候左下角显示一个淡淡的圈和「移动」，告诉玩家左半边按住拖动就是走。
// 3) 不卡死：拇指按着摇杆时切出去（上滑回桌面、拉通知栏这类系统手势常常就是从左下角起手的），系统把手指吞了，
//    pointerup / pointercancel 都不来。以前这里就一直当拇指还按着、一直往最后那个方向走，新按下的手指也不认，
//    暂停也没用（原游戏暂停时清了自己的摇杆，这里没清），只有杀后台重开。现在这几种情况都会松开：
//    页面切到后台 / 失焦 / 收起（visibilitychange、blur、pagehide）、不在能走的状态（暂停、菜单）、
//    触摸事件显示屏幕上已经没有别的手指了（touches 一个不剩，或新按下的就是屏幕上全部的手指）。
export const STICK = Object.freeze({ radius: 58, zone: 0.45, dead: 0.08, sprint: 0.93, sprintY: 0.8 });

/** 拇指从按下点拖开 (dx, dy) 像素 → 移动量：超过半径按半径算；x 向右为正，y 向上（往前）为正 */
export function stickVector(dx, dy, radius = STICK.radius) {
  const d = Math.hypot(dx, dy), k = d > radius ? radius / d : 1;
  return { x: (dx * k) / radius, y: (-dy * k) / radius };
}

/**
 * 摇杆区：跟随拇指时是屏幕左边 45%；固定位置时是摇杆圈附近（半径约两个圈）。
 * geo = { mode: 'float' | 'fixed', x, y, s }：摇杆中心（固定时用）和缩放（layout-editor.js 的 stick()）。
 */
export function inStickZone(geo, x, y, width = typeof innerWidth === 'number' ? innerWidth : 1e9) {
  if (geo?.mode === 'fixed') return Math.hypot(x - geo.x, y - geo.y) <= Math.max(90, STICK.radius * 2.2 * (geo.s || 1));
  return x < width * STICK.zone;
}
/** 摇杆中心：固定位置时是设定的中心，跟随拇指时是按下的点 */
export const stickOrigin = (geo, x, y) => (geo?.mode === 'fixed' ? [geo.x, geo.y] : [x, y]);

/**
 * canvas：画布（原游戏的触摸也挂在它上面）；input：G.input；active()：现在能不能走（开局中、没暂停）。
 * 每帧在 input.update 之后调 apply()：原游戏的移动是 0 而这里有推开的拇指，就把移动写进 input。
 */
export function createTouchStick({
  canvas, input, active = () => true, root = null, geometry = () => null,
  win = typeof window !== 'undefined' ? window : null, doc = typeof document !== 'undefined' ? document : null,
}) {
  let id = null, sx = 0, sy = 0, sc = 1, v = { x: 0, y: 0 }, used = 0, last = '', busy = null, fresh = false;
  const release = () => { id = null; v = { x: 0, y: 0 }; busy = null; fresh = false; };
  const down = (e) => {
    if (e.pointerType === 'mouse' || !active()) return;
    // 已经按着一根：先记下这一下，等触摸事件判断原来那根是不是早就不在屏幕上了（pointerdown 和 touchstart 谁先到都行）
    if (id !== null) { busy = { pointerType: e.pointerType, pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY }; return; }
    const geo = geometry();
    if (!inStickZone(geo, e.clientX, e.clientY)) return;
    id = e.pointerId; [sx, sy] = stickOrigin(geo, e.clientX, e.clientY); sc = geo?.s || 1;
    fresh = e.pointerType === 'touch'; // 浏览器先发 pointerdown、再发同一根手指的 touchstart：那一下 touchstart 不拿来对账
    v = geo?.mode === 'fixed' ? stickVector((e.clientX - sx) / sc, (e.clientY - sy) / sc) : { x: 0, y: 0 };
  };
  const move = (e) => { if (e.pointerId === id) v = stickVector((e.clientX - sx) / sc, (e.clientY - sy) / sc); };
  const up = (e) => { if (e.pointerId === id) release(); else if (e.pointerId === busy?.pointerId) busy = null; };
  const opts = { passive: true };
  canvas.addEventListener('pointerdown', down, opts);
  canvas.addEventListener('pointermove', move, opts);
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(t, up, opts);

  // 触摸事件对账：touches 是此刻屏幕上全部的手指（不管按在画布还是按钮上）。
  // 一根都不剩 → 拇指肯定不在了；新按下的就是全部（changedTouches 和 touches 一样多）→ 之前那根早不在了，换成这根。
  const recount = (e) => {
    const n = e?.touches?.length;
    if (id === null || typeof n !== 'number') return;
    if (e.type === 'touchstart' && fresh) { fresh = false; return; }
    const stale = e.type === 'touchstart' ? n <= (e.changedTouches?.length ?? 0) : n === 0;
    if (!stale) return;
    const next = e.type === 'touchstart' ? busy : null;
    release();
    if (next) { down(next); fresh = false; }
  };
  const lost = () => { if (id !== null) release(); };
  const onVis = () => { if (doc?.hidden) lost(); };
  const cap = { passive: true, capture: true };
  for (const t of ['touchstart', 'touchend', 'touchcancel']) win?.addEventListener?.(t, recount, cap);
  for (const t of ['blur', 'pagehide']) win?.addEventListener?.(t, lost);
  doc?.addEventListener?.('visibilitychange', onVis);

  // 摇杆的家：只在触屏、开局中、拇指没按着的时候显示
  let home = null;
  if (root && typeof document !== 'undefined') {
    home = document.createElement('div');
    home.className = 'jm-stick-home off';
    home.innerHTML = '<i></i><span>移动</span>';
    root.appendChild(home);
  }

  return {
    get held() { return id !== null; },
    get vector() { return v; },
    /** 用了几帧备用摇杆（诊断用） */
    get used() { return used; },
    apply() {
      const live = active();
      if (!live && id !== null) release(); // 暂停 / 菜单：和原游戏一样把摇杆松掉，回来要重新按
      const on = id !== null && live;
      if (home) { const show = !!input.touch && active() && id === null; if (home.classList.contains('off') === show) home.classList.toggle('off', !show); }
      if (!on) { last = ''; return false; }
      const m = input.move;
      if (Math.hypot(m.x, m.y) > 0.05 || Math.hypot(v.x, v.y) < STICK.dead) { last = ''; return false; }
      m.x = v.x; m.y = v.y;
      if (Math.hypot(v.x, v.y) > STICK.sprint && v.y > STICK.sprintY) input.sprint = true;
      used++; last = 'fallback';
      return true;
    },
    get mode() { return last; },
    release,
    dispose() {
      canvas.removeEventListener('pointerdown', down, opts);
      canvas.removeEventListener('pointermove', move, opts);
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.removeEventListener(t, up, opts);
      for (const t of ['touchstart', 'touchend', 'touchcancel']) win?.removeEventListener?.(t, recount, cap);
      for (const t of ['blur', 'pagehide']) win?.removeEventListener?.(t, lost);
      doc?.removeEventListener?.('visibilitychange', onVis);
      home?.remove();
    },
  };
}

// 「摇杆的家」是个 116 像素的圈，中心在左下；布局编辑器拖它、缩放它（scale），固定摇杆时摇杆就在它的中心。
// 原游戏按下时画的圈和小圆点也按 --jm-stick-s 缩放（拖动距离在补丁里按同一个倍数折算）。
export const TOUCH_STICK_CSS = `
.jm-stick-home { position: absolute; left: max(96px, 22vw); bottom: calc(150px + env(safe-area-inset-bottom)); width: 116px; height: 116px; margin: 0 0 -58px -58px; z-index: 2; pointer-events: none; }
.jm-stick-home.off { visibility: hidden; }
.jm-stick-home i { position: absolute; inset: 0; border-radius: 50%; border: 1.5px dashed rgba(232, 228, 218, .32); background: rgba(11, 13, 15, .1); }
.jm-stick-home span { position: absolute; left: 0; right: 0; top: 50px; text-align: center; font: 600 13px/16px system-ui, sans-serif; letter-spacing: .2em; color: rgba(232, 228, 218, .55); }
#ui.jm-stick-fixed .jm-stick-home i { border-style: solid; border-color: rgba(232, 228, 218, .45); }
#ui .t-ring, #ui .t-nub { scale: var(--jm-stick-s, 1); }
@media (max-height: 460px) { .jm-stick-home { bottom: calc(110px + env(safe-area-inset-bottom)); } }
`;
