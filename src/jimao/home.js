// 「返回主菜单」：暂停页、阵亡页、结算页（还有游戏自己的封面）上各放一个按钮，回首页主菜单（src/title/route.js 的 returnToTitle：
// 记返回标记不重播开场、擦掉启动参数）。丧尸围城 / 零点突围单人、三人联机都有。
// 会丢东西的先问一句：联机房间里——会退出房间（coop 的 leave，走干净）；这一局打到一半（暂停页）——进度不存（安全点只在这一局里有效）。
// 阵亡 / 结算以后单人直接回去（这一局已经结束了，没有要丢的）。
// 原游戏的菜单按钮靠 data-act 走根节点上的事件委托；这里的按钮带 data-act="jm-home"（原游戏不认识这个动作，只放一下点击声），自己接点击。

/**
 * 确认框的话：screen 是哪一页（paused / dead / complete / title），room 是联机房间的情况（{ code, host, humans }，不在房间里 null），
 * siege 是不是丧尸围城，stage 打到第几步（> 0 才算有进度），checkpoint 有没有安全点。
 * 不用问直接回去时返回 null；要问返回 { title, body, ok, cancel }。纯函数。
 */
export function homeConfirm({ screen = 'paused', room = null, siege = false, stage = 0, checkpoint = false } = {}) {
  const ok = '返回主菜单', cancel = '取消';
  if (room) {
    const others = Math.max(0, (room.humans | 0) - 1);
    const who = room.host ? (others ? '你是房主：房主会换成下一个人，大家接着打。' : '房间里只有你，走了房间就关了。') : '你的角色会由电脑队友接手。';
    return { title: '返回主菜单会退出房间', body: `退出房间 ${room.code || ''}，${who}${screen === 'paused' ? '这一局的进度不会保存。' : ''}`.replace(/\s+，/, '，'), ok, cancel };
  }
  if (screen !== 'paused') return null;
  if (siege) {
    return { title: '返回主菜单？', body: checkpoint || stage > 0
      ? '这一局的进度不会保存：安全点只在这一局里有效，下次进来从头开始。'
      : '这一局的进度不会保存，下次进来重新开始。', ok, cancel };
  }
  return { title: '返回主菜单？', body: '这一局的任务进度不会保存，下次进来重新抽一项任务。', ok, cancel };
}

/** 按钮放在哪几页、放在那一页的哪一组按钮里 */
export const HOME_SCREENS = Object.freeze([
  ['paused', '[data-s="paused"] .m-actions'],
  ['dead', '[data-s="dead"] .m-actions'],
  ['complete', '[data-s="complete"] .m-actions'],
  ['title', '[data-s="title"] [data-zh="actions"]'],
]);
export const HOME_LABEL = '返回主菜单';

/**
 * 接到游戏上（run.js 在菜单、联机都建好以后调）。exit()：真的回去（run.js 传 returnToTitle）。
 * 返回 { buttons, ask(screen), confirm: { open, close, isOpen }, dispose() }
 */
export function createHome(G, { coop = null, siege = null, director = null, exit = () => {}, doc = globalThis.document, win = globalThis.window, leaveDelay = 160 } = {}) {
  if (!doc?.querySelector) return { buttons: [], ask() {}, confirm: { open() {}, close() {}, isOpen: false }, dispose() {} };
  const buttons = [];
  for (const [screen, sel] of HOME_SCREENS) {
    const box = doc.querySelector(sel); if (!box) continue;
    const b = doc.createElement('button'); b.type = 'button'; b.className = 'btn jm-home'; b.dataset.act = 'jm-home'; b.dataset.home = screen; b.textContent = HOME_LABEL;
    b.addEventListener('click', (e) => { e.stopPropagation(); ask(screen); });
    box.appendChild(b); buttons.push(b);
  }

  // ---- 确认框：盖在菜单上面；默认停在「取消」上（手一滑按了 Enter 不会直接走掉）
  const dlg = doc.createElement('div'); dlg.className = 'jm-confirm'; dlg.hidden = true; dlg.setAttribute('role', 'alertdialog'); dlg.setAttribute('aria-modal', 'true');
  dlg.innerHTML = '<div class="jm-confirm-card"><i class="jm-confirm-bar"></i><b data-f="t"></b><p data-f="b"></p><div class="jm-confirm-acts"><button type="button" class="jm-confirm-ok" data-c="ok"></button><button type="button" class="jm-confirm-no" data-c="no"></button></div><small>←→ 选择 · Enter 确定 · Esc 取消</small></div>';
  (doc.querySelector('#ui') || doc.body).appendChild(dlg);
  const okBtn = dlg.querySelector('[data-c="ok"]'), noBtn = dlg.querySelector('[data-c="no"]');
  let pending = null;
  for (const t of ['pointerdown', 'mousedown', 'touchstart', 'click', 'wheel']) dlg.addEventListener(t, (e) => e.stopPropagation(), { passive: t === 'touchstart' || t === 'wheel' });
  dlg.addEventListener('click', (e) => {
    const c = e.target.closest?.('[data-c]')?.dataset.c;
    if (c === 'ok') go(); else if (c === 'no' || e.target === dlg) close();
  });
  // 开着时按键全接住（暂停页按 Esc 原游戏会直接继续游戏）
  const onKey = (e) => {
    if (dlg.hidden) return;
    e.stopImmediatePropagation(); e.preventDefault?.();
    if (e.type !== 'keydown') return;
    if (e.code === 'Escape' || e.key === 'Escape') close();
    else if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') (doc.activeElement === okBtn ? go : doc.activeElement === noBtn ? close : go)();
    else if (/^Arrow(Left|Right|Up|Down)$/.test(e.code) || e.code === 'Tab') (doc.activeElement === okBtn ? noBtn : okBtn).focus();
  };
  win?.addEventListener?.('keydown', onKey, true); win?.addEventListener?.('keyup', onKey, true);

  function open(text) {
    pending = text;
    dlg.querySelector('[data-f="t"]').textContent = text.title; dlg.querySelector('[data-f="b"]').textContent = text.body;
    okBtn.textContent = text.ok; noBtn.textContent = text.cancel;
    dlg.hidden = false; try { noBtn.focus({ preventScroll: true }); } catch { /* */ }
  }
  function close() { if (dlg.hidden) return; dlg.hidden = true; pending = null; doc.querySelector('.menu.open .m-screen [data-home]')?.focus?.({ preventScroll: true }); }
  function go() { pending = null; dlg.hidden = true; leave(); }
  function leave() {
    if (coop?.inRoom) { try { coop.leave(); } catch (e) { console.error('[返回主菜单] 退出房间出错', e); } setTimeout(exit, leaveDelay); return; } // 等关闭帧发出去
    exit();
  }
  function ask(screen = G.game?.menus?.screen || 'paused') {
    const room = coop?.inRoom ? { code: coop.code, host: coop.seat === coop.host, humans: coop.humans } : null;
    const text = homeConfirm({ screen, room, siege: !!siege?.enabled, stage: siege?.state?.stage ?? 0, checkpoint: !!director?.state?.checkpoint });
    if (text) open(text); else leave();
    return text;
  }
  return {
    buttons, ask,
    confirm: { open, close, get isOpen() { return !dlg.hidden; } },
    dispose() { win?.removeEventListener?.('keydown', onKey, true); win?.removeEventListener?.('keyup', onKey, true); dlg.remove(); for (const b of buttons) b.remove(); },
  };
}

export const HOME_CSS = `
.menu .m-actions .btn.jm-home { border-color: rgba(232, 228, 218, .28); color: rgba(232, 228, 218, .82); }
.menu .m-actions .btn.jm-home:hover, .menu .m-actions .btn.jm-home:focus-visible { border-color: #ff3b2a; color: #fff; }
.jm-confirm { position: fixed; inset: 0; z-index: 70; display: flex; align-items: center; justify-content: center; pointer-events: auto;
  padding: calc(16px + var(--sat, 0px)) calc(16px + var(--sar, 0px)) calc(16px + var(--sab, 0px)) calc(16px + var(--sal, 0px));
  background: rgba(3, 4, 5, .66); font-family: 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif; color: #ece8df; }
.jm-confirm[hidden] { display: none; }
.jm-confirm-card { position: relative; width: min(460px, 100%); padding: 22px 24px 16px 28px; background: linear-gradient(90deg, rgba(14, 15, 17, .98), rgba(10, 11, 12, .96)); box-shadow: 0 24px 70px rgba(0, 0, 0, .6), inset 0 0 0 1px rgba(255, 255, 255, .07); }
.jm-confirm-bar { position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: #ff3b2a; box-shadow: 0 0 14px #d8261c; }
.jm-confirm b { display: block; font-size: 19px; font-weight: 700; letter-spacing: .12em; }
.jm-confirm p { margin: 10px 0 18px; font-size: 13.5px; line-height: 1.7; letter-spacing: .04em; color: rgba(236, 232, 223, .72); }
.jm-confirm-acts { display: flex; gap: 10px; }
.jm-confirm-acts button { flex: 1 1 0; min-height: 44px; padding: 0 14px; border: 1px solid rgba(255, 255, 255, .2); border-radius: 0; background: rgba(255, 255, 255, .04); color: #ece8df;
  font-family: inherit; font-size: 14px; font-weight: 700; line-height: 1; letter-spacing: .14em; cursor: pointer; }
.jm-confirm-acts .jm-confirm-ok { background: linear-gradient(90deg, rgba(216, 38, 28, .78), rgba(216, 38, 28, .42)); border-color: rgba(255, 59, 42, .8); color: #fff; }
.jm-confirm-acts button:hover, .jm-confirm-acts button:focus-visible { outline: none; border-color: #ff3b2a; box-shadow: inset 4px 0 0 #ff3b2a; color: #fff; }
.jm-confirm small { display: block; margin-top: 12px; font: 500 10px/1 'TitleLatin', 'Oswald', 'Arial Narrow', sans-serif; letter-spacing: .24em; color: rgba(236, 232, 223, .38); }
@media (pointer: coarse) { .jm-confirm small { display: none; } }
/* 暂停 / 阵亡 / 结算卡片：跟设置页、联机大厅一套红黑（原版是琥珀色）。只改外观，按钮和字段都是原来的元素 */
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) { --cd-red: #d8261c; --cd-hot: #ff3b2a; --cd-ink: #ece8df; --cd-dim: rgba(236, 232, 223, .6);
  --cd-latin: 'TitleLatin', 'Oswald', 'Arial Narrow', 'Roboto Condensed', sans-serif; --cd-brush: 'TitleBrush', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif;
  --cd-ui: 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif;
  width: min(480px, calc(100vw - 24px - var(--gl, 0px) - var(--gr, 0px))); padding: 26px 28px 22px 32px; border: 0; border-radius: 0; color: var(--cd-ink); font-family: var(--cd-ui);
  background: radial-gradient(120% 70% at 0% 0%, rgba(216, 38, 28, .16), rgba(216, 38, 28, 0) 60%), linear-gradient(90deg, rgba(12, 13, 15, .97), rgba(8, 9, 10, .94));
  box-shadow: 0 30px 90px rgba(0, 0, 0, .66), inset 0 0 0 1px rgba(255, 255, 255, .07); }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"])::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--cd-hot); box-shadow: 0 0 16px var(--cd-red); pointer-events: none; }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-k { font: 500 11px/1.3 var(--cd-ui); letter-spacing: .3em; color: var(--cd-dim); }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-h { font: 400 clamp(38px, 9vw, 54px)/1 var(--cd-brush) !important; letter-spacing: .06em; text-transform: none; color: #fff; text-shadow: 0 2px 18px rgba(0, 0, 0, .8); margin: 10px 0 14px !important; white-space: normal; }
.menu .m-card[data-s="dead"] .m-h { color: var(--cd-hot); text-shadow: 0 0 24px rgba(216, 38, 28, .45); }
.menu .m-card[data-s="complete"] .m-h { font-size: clamp(30px, 7vw, 42px) !important; }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-line { font: 400 12px/1.6 var(--cd-ui); letter-spacing: .04em; color: var(--cd-dim); }
.menu .m-card:is([data-s="dead"], [data-s="complete"]) .m-stats > div { border-color: rgba(255, 255, 255, .09); }
.menu .m-card:is([data-s="dead"], [data-s="complete"]) .m-stats dt, .menu .m-card[data-s="complete"] .m-rating span { font: 500 12px/1 var(--cd-ui); letter-spacing: .2em; color: var(--cd-dim); }
.menu .m-card:is([data-s="dead"], [data-s="complete"]) .m-stats dd { font: 600 17px/1 var(--cd-latin); letter-spacing: .06em; color: #fff; }
.menu .m-card[data-s="complete"] .m-rating b { font: 400 42px/1 var(--cd-brush); letter-spacing: .06em; color: var(--cd-hot); text-shadow: 0 0 22px rgba(216, 38, 28, .4); }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-actions .btn { position: relative; min-height: 46px; padding: 0 18px; border: 1px solid rgba(255, 255, 255, .16); border-radius: 0; background: rgba(255, 255, 255, .035);
  color: rgba(236, 232, 223, .88); font: 700 14px/1.2 var(--cd-ui); letter-spacing: .16em; text-transform: none; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-actions .btn.primary { min-height: 54px; padding-left: 22px; border-color: rgba(255, 59, 42, .85); color: #fff; font-size: 17px; letter-spacing: .3em;
  background: linear-gradient(90deg, rgba(216, 38, 28, .9), rgba(216, 38, 28, .45)); box-shadow: inset 4px 0 0 var(--cd-hot); }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-actions .btn:is(:hover, :focus-visible) { outline: none; border-color: var(--cd-hot); color: #fff; background: linear-gradient(90deg, rgba(216, 38, 28, .34), rgba(216, 38, 28, .06)); box-shadow: inset 4px 0 0 var(--cd-hot); }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-actions .btn.primary:is(:hover, :focus-visible) { background: linear-gradient(90deg, rgba(255, 59, 42, .95), rgba(216, 38, 28, .55)); }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-actions .jm-mp-btn { margin: 0; align-self: stretch; border-color: rgba(255, 255, 255, .16); background: rgba(255, 255, 255, .035); color: rgba(236, 232, 223, .88); font-family: var(--cd-ui); }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-actions .jm-mp-btn:is(:hover, :focus-visible) { border-color: var(--cd-hot); background: linear-gradient(90deg, rgba(216, 38, 28, .34), rgba(216, 38, 28, .06)); box-shadow: inset 4px 0 0 var(--cd-hot); }
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-actions .btn.jm-home { color: rgba(236, 232, 223, .7); }
@media (max-height: 520px) {
  .menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) { width: min(560px, calc(100vw - 24px - var(--gl, 0px) - var(--gr, 0px))); padding: 14px 20px 14px 24px; }
  .menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-h { font-size: clamp(28px, 10vh, 40px) !important; margin: 4px 0 8px !important; }
  .menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-actions .btn { min-height: 40px; font-size: 13px; letter-spacing: .1em; padding: 0 12px; }
  .menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-actions .btn.primary { min-height: 44px; font-size: 15px; }
}
/* 矮屏（手机横屏）：暂停页、阵亡页按钮多了一个，排成两列（主按钮占一整行），不然底下的按钮出了屏幕 */
@media (max-height: 520px) {
  .menu [data-s="paused"] .m-actions.col, .menu [data-s="dead"] .m-actions.col, .menu [data-s="complete"] .m-actions.col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .menu [data-s] .m-actions.col > .btn.primary { grid-column: 1 / -1; }
  .menu [data-s] .m-actions.col > .jm-mp-btn { margin: 0; min-height: 40px; padding-top: 5px; padding-bottom: 5px; }
  .menu [data-s] .m-actions.col > .btn, .menu [data-s] .m-actions.col > .jm-mp-btn { width: auto; min-width: 0; }
}
`;
