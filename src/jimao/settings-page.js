// 游戏里的设置页（暂停页 / 封面上的「设置」「操作说明」「关于」打开的那一页）：照大作的设置页重排成整页——
// 左边一列分类（画面 / 操作 / 声音 / 键位 / 触屏布局 / 玩法 / 关于），右边一行一项（名字、现在的值、控件），
// 底下一行是当前这一项的说明，右下「恢复默认」「返回」。键盘（↑↓ 选、←→ 调、Enter 切换、Esc 退回分类 / 关掉）、鼠标、触屏都能用。
// 样子跟首页主菜单（src/title/title.css.js）走：黑底、选中那一项左边一道红条、标题用毛笔字、英文小字用窄体大写。
//
// 只是重排，不换控件：原游戏（vendor/game.js 的设置面板）、性能微调（tuning.js）、辅助瞄准（actions.js）、
// 键位布局 / 键盘按键 / 诊断 / 队友（run.js）各自建的那几行原样搬进新的分类里，监听、存的键（saltline.settings.v1、
// zerohour.tuning.v1、zerohour.controls.v1、yunlan.jimao.keys.v1、yunlan.jimao.layout.v2、jimao.diag.v1、jimao-squad）全都不变。
// 分类切换照原游戏的规矩：分类按钮是 .tab[data-tab]，每一类是 .panel-b[data-pane]（原游戏的点击委托、Esc 关面板、Tab 循环照常管用）。

/** 分类（顺序即左栏顺序）。settings / controls / about 三个是原游戏就有的页（「设置」「操作说明」「关于」按钮打开的就是它们） */
export const SETTINGS_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'settings', zh: '画面', en: 'GRAPHICS', desc: '画面质量、视野和全屏；卡的时候在「性能微调」里降分辨率、关阴影。' }),
  Object.freeze({ id: 'input', zh: '操作', en: 'CONTROLS', desc: '视角灵敏度、反转视角、辅助瞄准和触屏自动开火。' }),
  Object.freeze({ id: 'ui', zh: '界面', en: 'INTERFACE', desc: '字幕、战斗界面的大小和透明度、小地图。' }),
  Object.freeze({ id: 'audio', zh: '声音', en: 'AUDIO', desc: '游戏的总音量。' }),
  Object.freeze({ id: 'controls', zh: '键位', en: 'KEY BINDINGS', desc: '看和改键盘按键；鼠标、手柄、电梯的操作说明。', descRead: '键盘、鼠标、手柄、电梯的操作说明（改键要用电脑）。' }),
  Object.freeze({ id: 'touch', zh: '触屏布局', en: 'TOUCH LAYOUT', desc: '手机、平板上的摇杆、按键和 HUD 摆在哪、多大；触屏操作说明。' }),
  Object.freeze({ id: 'game', zh: '玩法', en: 'GAMEPLAY', desc: '丧尸围城里的电脑队友和通关技能。' }),
  Object.freeze({ id: 'about', zh: '关于', en: 'ABOUT', desc: '这款游戏和用到的素材。' }),
]);

/**
 * 每一项设置：key、放进哪一类（cat）、哪一组（group，组标题）、说明（desc）。
 * box: true 的是一整块（性能微调、辅助瞄准那一组），里面的每一行另外带 data-tune / data-ctl 的 key。
 */
export const SETTINGS_ROWS = Object.freeze([
  { key: 'quality', cat: 'settings', group: '画质', desc: '整体画质档位。换一档，下面的性能微调会回到那一档的默认值。' },
  { key: 'qnote', cat: 'settings', group: '画质', note: true },
  { key: 'fov', cat: 'settings', group: '显示', desc: '第一人称视野的角度：大一点看得更宽，小一点更聚焦。' },
  { key: 'fs', cat: 'settings', group: '显示', desc: '进入或退出全屏（有的手机浏览器不支持）。' },
  { key: 'tune', cat: 'settings', group: '性能微调', box: true },
  { key: 'diag', cat: 'settings', group: '性能微调', desc: '在屏幕角落显示帧率、画面耗时等诊断信息。' },
  { key: 'sens', cat: 'input', group: '视角', desc: '鼠标 / 触屏转动视角的快慢。' },
  { key: 'invert', cat: 'input', group: '视角', desc: '往上推鼠标时视角往下（飞行摇杆的习惯）。' },
  { key: 'ctl', cat: 'input', group: '辅助', box: true },
  { key: 'subSize', cat: 'ui', group: '字幕', desc: '无线电字幕的字号。' },
  { key: 'subBg', cat: 'ui', group: '字幕', desc: '字幕后面垫什么：「底板」最好读，「无」最干净。' },
  { key: 'subSpeaker', cat: 'ui', group: '字幕', desc: '字幕前面写不写是谁在说话。' },
  { key: 'subSample', cat: 'ui', group: '字幕', note: true },
  { key: 'hudScale', cat: 'ui', group: '战斗界面', desc: '弹药、血量、任务、小地图、标记这些字和图的大小。触屏按键的大小在「触屏布局」里调。' },
  { key: 'hudAlpha', cat: 'ui', group: '战斗界面', desc: '调低更不挡画面；准星、命中和受伤提示不受影响。' },
  { key: 'mapRotate', cat: 'ui', group: '战斗界面', desc: '开：人朝哪、地图哪边就朝上。关：地图固定北在上，箭头跟着人转。' },
  { key: 'volume', cat: 'audio', group: '音量', desc: '游戏里所有声音的总音量。' },
  { key: 'keys', cat: 'controls', group: '键盘按键', desc: '打开改键：点一个动作，再按想用的键。' },
  { key: 'layout', cat: 'touch', group: '布局', desc: '拖动调整摇杆、触屏按键和 HUD 的位置、大小、透明度。' },
  { key: 'squad', cat: 'game', group: '队友', desc: '丧尸围城里保安阿哲、林医生跟不跟你走（下一局起生效）。' },
].map(Object.freeze));

/** 一整块里每一行的说明（性能微调：data-tune；辅助：data-ctl） */
export const BOX_DESC = Object.freeze({
  maxFps: '每秒最多画多少帧。「不限」跟着屏幕刷新率走；调低更省电、少发热。',
  resolution: '渲染分辨率的倍数。卡的时候先降这一项。',
  shadows: '实时阴影。关掉能明显减轻显卡负担。',
  aa: '抗锯齿：边缘更平滑，费一点性能。',
  fx: '光影特效（HDR 光照、柔光）。',
  crowd: '商场里路人的多少（只影响画面）。',
  enemies: '同时在场的敌人上限：少一点更流畅，也更好打。',
  assist: '准星靠近敌人时轻轻吸住、放慢转动。',
  autoFire: '触屏上准星对准敌人时自动开火。',
});

/** 键位页上每个动作那一行的说明 */
export const KEY_ROW_DESC = '点一下（或按 Enter）打开改键。';

/**
 * 按这台设备上实际有的设置排出每一类的内容（纯函数，测试用）。has：找得到的 key 的集合。
 * 返回 [{ id, zh, en, desc, groups: [{ name, keys: [...] }] }]；没有任何一项、也不是说明页的类不出现（比如没有队友时的「玩法」）。
 */
export function settingsPlan(has = new Set(SETTINGS_ROWS.map((r) => r.key)), { info = ['controls', 'touch', 'about'] } = {}) {
  const out = [];
  for (const c of SETTINGS_CATEGORIES) {
    const groups = [];
    for (const r of SETTINGS_ROWS) {
      if (r.cat !== c.id || !has.has(r.key)) continue;
      let g = groups.find((q) => q.name === r.group); if (!g) groups.push(g = { name: r.group, keys: [] });
      g.keys.push(r.key);
    }
    if (groups.length || info.includes(c.id)) out.push({ ...c, groups });
  }
  return out;
}

/**
 * 键盘在设置页里怎么走（纯函数）：where 'nav'（左栏）/ 'row'（右边一行），kind 这一行是什么控件（slider / seg / toggle / button / none）。
 * 返回动作：prev / next（上下移）、enter（进右边）、back（回左栏）、dec / inc（调值）、press（按一下）、close（交给原游戏关面板）、null（不管）。
 */
export function settingsKey(code, where = 'nav', kind = 'none') {
  if (code === 'ArrowUp') return 'prev';
  if (code === 'ArrowDown') return 'next';
  if (where === 'nav') {
    if (code === 'ArrowRight' || code === 'Enter' || code === 'NumpadEnter' || code === 'Space') return 'enter';
    if (code === 'Escape' || code === 'Backspace') return 'close';
    return null;
  }
  if (code === 'Escape' || code === 'Backspace') return 'back';
  if (code === 'ArrowLeft') return kind === 'slider' || kind === 'seg' || kind === 'toggle' ? 'dec' : 'back';
  if (code === 'ArrowRight') return kind === 'slider' || kind === 'seg' || kind === 'toggle' ? 'inc' : null;
  if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') return kind === 'slider' ? null : 'press';
  return null;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * 把原游戏的设置面板改成整页设置。menuRoot：原游戏菜单的根（.menu）。hooks：恢复默认要用的东西、键位行要读的按键表。
 *   menus（G.game.menus：settings 对象）、tuning、actions、keybinds、layoutEditor、squad、keyActions（[[动作, 名字]]）、keyText(动作)、
 *   defaults：{ quality（auto 时用哪一档）, sens, volume, fov }、touch（是不是触屏设备：「操作说明」打开触屏那一类）
 * 返回 { el, plan, select(id), refresh(), dispose() }；找不到面板返回 null。
 */
export function createSettingsPage(menuRoot, hooks = {}) {
  const doc = menuRoot?.ownerDocument; if (!doc) return null;
  const panel = menuRoot.querySelector('.panel'); if (!panel) return null;
  const $ = (s, r = menuRoot) => r.querySelector(s);
  const rowOf = (sel) => $(sel)?.closest('.row') || null;
  // ---- 找到每一项（找不到的这台设备上就没有：比如手机上没有改键、浏览器不支持全屏时那一行是 hidden）
  const found = {
    quality: rowOf('[data-pane="settings"] .seg'), qnote: $('[data-f="qnote"]'), fov: rowOf('#s-fov'), fs: $('[data-row="fs"]'),
    tune: $('.jm-tune'), diag: rowOf('[data-act="jm-diag"]'),
    sens: rowOf('#s-sens'), invert: rowOf('[data-act="invert"]'), ctl: $('.jm-ctl'),
    volume: rowOf('#s-vol'),
    keys: rowOf('[data-act="jm-keys"]'), layout: rowOf('[data-act="jm-layout"]'), squad: rowOf('[data-act="jm-squad"]'),
    ...(hooks.uiRows ? { ...hooks.uiRows.rows, subSample: hooks.uiRows.sample } : {}), // 界面偏好（ui/prefs-rows.js 新建的几行）
  };
  const has = new Set(Object.keys(found).filter((k) => found[k]));
  const plan = settingsPlan(has);

  // ---- 页头、左栏、页脚（原来的页签、「关闭」按钮换掉；关面板还是走原游戏的 close-panel）
  panel.classList.add('st-page');
  const head = $('.panel-h', panel);
  head.className = 'panel-h st-head';
  head.innerHTML = `<div class="st-title"><b>设置</b><span>SETTINGS</span></div><div class="st-crumb"><b data-f="st-cat"></b><span data-f="st-en"></span></div>
    <button class="st-x" type="button" data-act="close-panel" aria-label="返回"><span>返回</span><kbd>Esc</kbd></button>`;
  const nav = doc.createElement('nav'); nav.className = 'tabs st-nav'; nav.setAttribute('role', 'tablist'); nav.setAttribute('aria-label', '设置分类');
  nav.innerHTML = plan.map((c, i) => `<button class="tab" type="button" role="tab" data-tab="${c.id}" aria-selected="${i === 0}"><b>${esc(c.zh)}</b><small>${esc(c.en)}</small></button>`).join('');
  const body = doc.createElement('div'); body.className = 'st-body';
  const main = doc.createElement('div'); main.className = 'st-main'; main.append(nav, body);
  const foot = doc.createElement('footer'); foot.className = 'st-foot';
  foot.innerHTML = `<p class="st-desc" data-f="st-desc" aria-live="polite"></p>
    <div class="st-acts"><span class="st-hint">↑↓ 选择　←→ 调整　Enter 确定　Esc 返回</span>
    <button class="st-btn" type="button" data-st="reset">恢复默认</button><button class="st-btn st-back" type="button" data-act="close-panel">返回</button></div>`;
  head.after(main); main.after(foot);
  const descEl = $('[data-f="st-desc"]', foot), resetBtn = $('[data-st="reset"]', foot);

  // ---- 每一类一页：原来的三页（settings / controls / about）留着，其余新建；按计划把行搬进去
  const panes = {};
  for (const c of plan) {
    let p = $(`.panel-b[data-pane="${c.id}"]`, panel);
    if (!p) { p = doc.createElement('div'); p.className = 'panel-b'; p.dataset.pane = c.id; p.hidden = true; }
    p.classList.add('st-pane'); p.setAttribute('role', 'tabpanel'); body.append(p); panes[c.id] = p;
  }
  // 原来 settings 页里不归画面的行先拿出来（下面按计划放回去）
  const settingsPane = panes.settings, controlsPane = panes.controls;
  const info = controlsPane ? [...controlsPane.childNodes] : []; // 操作说明原来的内容（键盘 / 触屏 / 手柄 / 电梯）
  if (settingsPane) settingsPane.textContent = '';
  if (controlsPane) controlsPane.textContent = '';
  const groupHead = (name, en = '') => { const h = doc.createElement('h4'); h.className = 'st-group'; h.innerHTML = `<span>${esc(name)}</span>${en ? `<small>${esc(en)}</small>` : ''}`; return h; };
  const GROUP_EN = { 画质: 'QUALITY', 显示: 'DISPLAY', 性能微调: 'PERFORMANCE', 视角: 'VIEW', 辅助: 'ASSIST', 字幕: 'SUBTITLES', 战斗界面: 'HUD', 音量: 'VOLUME', 键盘按键: 'KEYBOARD', 布局: 'LAYOUT', 队友: 'SQUAD' };
  const tag = (row, key, desc) => { row.classList.add('st-row'); row.dataset.k = key; if (desc) row.dataset.desc = desc; row.tabIndex = -1; };
  for (const c of plan) {
    const pane = panes[c.id];
    for (const g of c.groups) {
      pane.append(groupHead(g.name, GROUP_EN[g.name]));
      for (const key of g.keys) {
        const el = found[key], spec = SETTINGS_ROWS.find((r) => r.key === key);
        if (spec.note) { el.classList.add('st-note'); pane.append(el); continue; }
        if (spec.box) {
          el.classList.add('st-box'); pane.append(el);
          for (const r of el.querySelectorAll('.row')) { const k = r.querySelector('[data-tune], [data-ctl]'); const id = k?.dataset.tune || k?.dataset.ctl || 'box'; tag(r, id, BOX_DESC[id]); }
          continue;
        }
        tag(el, key, spec.desc); pane.append(el);
      }
    }
  }
  // 性能微调原来自己的小标题（「性能微调」+ 当前帧率）：组标题已经有了，只留帧率挪到组标题右边
  const tuneHead = found.tune?.querySelector('.jm-tune-h');
  if (tuneHead) { const fps = tuneHead.querySelector('[data-f="fps"]'); const gh = [...(settingsPane?.querySelectorAll('.st-group') || [])].find((h) => h.textContent.startsWith('性能微调')); if (fps && gh) { fps.classList.add('st-fps'); gh.append(fps); } tuneHead.remove(); }

  // ---- 键位：每个动作一行（名字、现在的键），点一下打开改键；下面是原来的说明（触屏那段挪到「触屏布局」）
  let keyRows = [];
  if (controlsPane && hooks.keyActions?.length && found.keys) {
    for (const [a, label] of hooks.keyActions) {
      const r = doc.createElement('div'); r.className = 'row st-row st-keyrow'; r.dataset.k = `key:${a}`; r.dataset.desc = KEY_ROW_DESC; r.tabIndex = -1;
      r.innerHTML = `<label>${esc(label)}</label><button class="btn small st-kbd" type="button" data-act="jm-keys"></button>`;
      r.querySelector('button').dataset.key = a; r.querySelector('button').addEventListener('click', () => hooks.keybinds?.open?.());
      controlsPane.append(r); keyRows.push(r);
    }
  }
  // 原来的说明按小标题（h3）分段：触屏那段去「触屏布局」，其余（键盘 · 鼠标、手柄、电梯）留在键位；小标题换成组标题的样子
  const keysInfo = [], touchInfo = [];
  { let touch = false; for (const n of info) { if (n.nodeType === 1 && n.tagName === 'H3') touch = /触屏/.test(n.textContent); (touch ? touchInfo : keysInfo).push(n); } }
  const infoBlock = (nodes) => {
    if (!nodes.some((n) => n.nodeType === 1)) return null;
    const box = doc.createElement('div'); box.className = 'st-info';
    for (const n of nodes) box.append(n.nodeType === 1 && n.tagName === 'H3' ? groupHead(n.textContent.trim(), /触屏/.test(n.textContent) ? 'TOUCH' : /电梯/.test(n.textContent) ? 'ELEVATORS' : /手柄/.test(n.textContent) ? 'GAMEPAD' : 'KEYBOARD · MOUSE') : n);
    return box;
  };
  { const k = controlsPane && infoBlock(keysInfo); if (k) controlsPane.append(k); }
  { const t = panes.touch && infoBlock(touchInfo); if (t) panes.touch.append(t); }
  if (panes.about) panes.about.classList.add('st-about');

  // ---- 选中哪一类 / 哪一行
  let cur = plan[0]?.id || 'settings', where = 'nav', rowEl = null, armed = false;
  const tabs = () => [...nav.querySelectorAll('.tab')];
  const tabOf = (id) => nav.querySelector(`.tab[data-tab="${id}"]`);
  const catOf = (id) => plan.find((c) => c.id === id) || plan[0];
  const catDesc = (id) => { const c = catOf(id); return c.descRead && !c.groups.length ? c.descRead : c.desc; };
  const visibleRows = () => [...(panes[cur]?.querySelectorAll('.st-row') || [])].filter((r) => !r.hidden && r.offsetParent !== null);
  function say(text) { descEl.textContent = text || ''; }
  function paintHead() {
    const c = catOf(cur); $('[data-f="st-cat"]', head).textContent = c.zh; $('[data-f="st-en"]', head).textContent = c.en;
    const can = !!RESETS[cur] && (cur !== 'controls' || (!!hooks.keybinds?.available && keyRows.length > 0)) && (cur !== 'touch' || !!hooks.layoutEditor);
    resetBtn.disabled = !can; disarm();
  }
  function select(id, { focus = false } = {}) {
    if (!panes[id]) return;
    cur = id;
    // 和原游戏切页签一样：所有 .tab 的 aria-selected、所有 .panel-b 的 hidden（原游戏点页签走的也是这一套）
    for (const t of menuRoot.querySelectorAll('.tab')) t.setAttribute('aria-selected', String(t.dataset.tab === id));
    for (const p of menuRoot.querySelectorAll('.panel-b')) p.hidden = p.dataset.pane !== id;
    panes[id].scrollTop = 0; refresh(); paintHead(); markRow(null);
    say(catDesc(id));
    tabOf(id)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); // 竖屏时分类是横着滑的一条：选中的那个滑进来
    if (focus) { where = 'nav'; tabOf(id)?.focus({ preventScroll: true }); }
  }
  function markRow(r, { focus = false } = {}) {
    if (rowEl) rowEl.classList.remove('on');
    rowEl = r || null;
    if (!rowEl) return;
    rowEl.classList.add('on'); where = 'row';
    say(rowEl.dataset.desc || catDesc(cur));
    if (focus) { try { rowEl.focus({ preventScroll: true }); } catch { /* */ } rowEl.scrollIntoView?.({ block: 'nearest' }); }
  }
  const kindOf = (r) => (!r ? 'none' : r.querySelector('input[type="range"]') ? 'slider' : r.querySelector('.seg, .jm-seg') ? 'seg' : r.querySelector('.toggle') ? 'toggle' : r.querySelector('button') ? 'button' : 'none');
  function adjust(r, dir) {
    const k = kindOf(r);
    if (k === 'slider') { const i = r.querySelector('input[type="range"]'); if (dir > 0) i.stepUp(); else i.stepDown(); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }
    else if (k === 'seg') { const bs = [...r.querySelectorAll('.seg button, .jm-seg button')], at = bs.findIndex((b) => b.getAttribute('aria-pressed') === 'true'); const n = bs[Math.max(0, Math.min(bs.length - 1, (at < 0 ? 0 : at) + dir))]; if (n && n.getAttribute('aria-pressed') !== 'true') n.click(); }
    else if (k === 'toggle') { const t = r.querySelector('.toggle'); if ((t.getAttribute('aria-pressed') === 'true') !== dir > 0) t.click(); }
  }
  function press(r) {
    const k = kindOf(r);
    if (k === 'seg') { const bs = [...r.querySelectorAll('.seg button, .jm-seg button')], at = bs.findIndex((b) => b.getAttribute('aria-pressed') === 'true'); bs[(at + 1) % bs.length]?.click(); }
    else if (k === 'toggle') r.querySelector('.toggle').click();
    else if (k === 'button') r.querySelector('button').click();
  }
  /** 刷新键位那几行显示的键（改完键、打开页面时） */
  function refresh() {
    for (const r of keyRows) { const b = r.querySelector('button'); b.textContent = hooks.keyText?.(b.dataset.key) || '未设置'; }
  }

  // ---- 键盘：挂在面板上（冒泡到原游戏菜单根之前），Esc 在右边时先退回左栏，不让原游戏关面板
  const onKey = (e) => {
    if (panel.hidden || e.defaultPrevented) return;
    const inNav = !!e.target.closest?.('.st-nav'), r = e.target.closest?.('.st-row') || (where === 'row' ? rowEl : null);
    const act = settingsKey(e.code, inNav || !r ? 'nav' : 'row', kindOf(r));
    if (!act) return;
    if (act === 'close') return; // 交给原游戏（关面板）
    e.preventDefault(); e.stopPropagation();
    if (inNav || !r) {
      const ts = tabs(), i = Math.max(0, ts.findIndex((t) => t.dataset.tab === cur));
      if (act === 'prev' || act === 'next') { const n = ts[(i + (act === 'next' ? 1 : -1) + ts.length) % ts.length]; select(n.dataset.tab, { focus: true }); }
      else if (act === 'enter') { const first = visibleRows()[0]; if (first) markRow(first, { focus: true }); else panes[cur].focus?.(); }
      return;
    }
    const rows = visibleRows(), i = rows.indexOf(r);
    if (act === 'prev' || act === 'next') { const n = rows[i + (act === 'next' ? 1 : -1)]; if (n) markRow(n, { focus: true }); else if (act === 'prev') select(cur, { focus: true }); }
    else if (act === 'back') select(cur, { focus: true });
    else if (act === 'dec' || act === 'inc') adjust(r, act === 'inc' ? 1 : -1);
    else if (act === 'press') press(r);
  };
  panel.addEventListener('keydown', onKey);
  // 鼠标移上去 / 手指点到哪一行就选中哪一行（说明跟着换）；点左栏切类
  panel.addEventListener('pointerover', (e) => { const r = e.target.closest?.('.st-row'); if (r && r !== rowEl && panel.contains(r)) markRow(r); });
  panel.addEventListener('focusin', (e) => { const r = e.target.closest?.('.st-row'); if (r && r !== rowEl) markRow(r); const t = e.target.closest?.('.st-nav .tab'); if (t) { where = 'nav'; if (rowEl) { rowEl.classList.remove('on'); rowEl = null; } } });
  nav.addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (!t) return; e.stopPropagation(); select(t.dataset.tab); });
  panel.addEventListener('pointerleave', () => { if (where === 'row' && rowEl && doc.activeElement !== rowEl && !rowEl.contains(doc.activeElement)) say(rowEl.dataset.desc); });

  // ---- 恢复默认：只恢复这一类；点一下变成「再点一次确认」，3 秒内再点才动手
  const defaults = { sens: 1, volume: 0.8, fov: 74, quality: 'medium', ...(hooks.defaults || {}) };
  const setRange = (sel, v) => { const i = $(sel); if (!i) return; i.value = String(v); i.dispatchEvent(new Event('input', { bubbles: true })); };
  const RESETS = {
    settings() {
      const s = hooks.menus?.settings;
      $(`[data-pane="settings"] .seg button[data-q="${defaults.quality}"]`)?.click(); // 原游戏的切画质（顺带把性能微调恢复成这一档的默认）
      if (s) s.quality = 'auto';
      setRange('#s-fov', defaults.fov); // 这一下会把整份设置（含 quality: auto）存回 saltline.settings.v1
      hooks.tuning?.resetToTier?.();
      if (hooks.diag?.on) $('[data-act="jm-diag"]')?.click();
    },
    input() {
      setRange('#s-sens', defaults.sens);
      if (hooks.menus?.settings?.invertY) $('[data-act="invert"]')?.click();
      hooks.actions?.resetControls?.();
    },
    ui() { hooks.uiPrefs?.reset(); },
    audio() { setRange('#s-vol', Math.round(defaults.volume * 100)); },
    controls() { hooks.keybinds?.reset?.(); refresh(); },
    touch() { hooks.layoutEditor?.reset?.(); },
    game() { if (hooks.squad && !hooks.squad.wanted) $('[data-act="jm-squad"]')?.click(); hooks.perks?.enableAll?.(); }, // [perks] 技能的开关全部打开
  };
  let armT = 0;
  function disarm() { armed = false; clearTimeout(armT); resetBtn.classList.remove('armed'); resetBtn.textContent = '恢复默认'; }
  resetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (resetBtn.disabled || !RESETS[cur]) return;
    if (!armed) { armed = true; resetBtn.classList.add('armed'); resetBtn.textContent = `再点一次：恢复「${catOf(cur).zh}」`; clearTimeout(armT); armT = setTimeout(disarm, 3000); return; }
    disarm(); RESETS[cur](); say(`「${catOf(cur).zh}」已恢复默认。`);
  });

  // ---- 打开时：「操作说明」在触屏设备上直接到触屏布局；焦点放在左栏当前那一类上
  let want = null;
  const onAct = (e) => { const a = e.target.closest?.('[data-act]')?.dataset.act; if (a === 'controls') want = hooks.touch && panes.touch ? 'touch' : 'controls'; else if (a === 'settings') want = 'settings'; else if (a === 'about') want = 'about'; };
  menuRoot.addEventListener('click', onAct, true);
  let wasOpen = !panel.hidden;
  function onToggle() {
    const open = !panel.hidden; if (open === wasOpen) return; wasOpen = open;
    if (!open) { disarm(); markRow(null); return; }
    const active = want || menuRoot.querySelector('.panel-b:not([hidden])')?.dataset.pane || cur; want = null;
    select(panes[active] ? active : plan[0].id, { focus: true });
  }
  const Obs = globalThis.MutationObserver;
  const obs = Obs ? new Obs(onToggle) : null; obs?.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  select(cur);
  return {
    el: panel, plan, panes, select, refresh, get current() { return cur; }, get row() { return rowEl?.dataset.k || null; },
    dispose() { obs?.disconnect(); menuRoot.removeEventListener('click', onAct, true); panel.removeEventListener('keydown', onKey); },
  };
}

// 样式：盖在原游戏的 .panel 样式上（cover.js 的 .menu .panel 带 !important，这里同样带）
export const SETTINGS_CSS = `
.menu .panel.st-page { --st-red: #d8261c; --st-redhot: #ff3b2a; --st-ink: #ece8df; --st-dim: rgba(236, 232, 223, .62); --st-faint: rgba(236, 232, 223, .34); --st-line: rgba(255, 255, 255, .09);
  --st-latin: 'TitleLatin', 'Oswald', 'Arial Narrow', 'Roboto Condensed', sans-serif; --st-brush: 'TitleBrush', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif;
  --st-ui: 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', 'Noto Sans CJK SC', sans-serif;
  position: fixed !important; inset: 0 !important; width: auto !important; z-index: 6; display: grid !important; grid-template-rows: auto minmax(0, 1fr) auto; padding: 0 !important;
  background: linear-gradient(90deg, rgba(5, 6, 7, .97) 0%, rgba(7, 8, 9, .95) 34%, rgba(9, 10, 11, .9) 100%) !important; border: 0 !important; box-shadow: none !important;
  color: var(--st-ink); font-family: var(--st-ui); user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
.menu .panel.st-page[hidden] { display: none !important; }
/* 设置页开着时，后面的暂停卡片 / 封面不透出来 */
.menu.panel-open .m-screen { visibility: hidden; }
.menu .panel.st-page::before { content: ''; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(120% 60% at 0% 0%, rgba(216, 38, 28, .12), rgba(216, 38, 28, 0) 55%), repeating-linear-gradient(0deg, rgba(255, 255, 255, .018) 0 1px, transparent 1px 3px); }
.st-page > * { position: relative; }
/* 页头：毛笔字「设置」+ 英文小字；右边是当前分类和返回 */
.st-page .st-head { display: flex; align-items: flex-end; gap: 28px; padding: calc(26px + var(--sat, 0px)) calc(5.2vw + var(--sar, 0px)) 18px calc(5.2vw + var(--sal, 0px)); border-bottom: 1px solid var(--st-line); }
.st-page .st-title { display: flex; align-items: baseline; gap: 14px; }
.st-page .st-title b { font: 400 44px/1 var(--st-brush); letter-spacing: .06em; color: #fff; text-shadow: 0 2px 18px rgba(0, 0, 0, .8); }
.st-page .st-title span, .st-page .st-crumb span, .st-page .st-nav small, .st-page .st-group small, .st-page .st-hint, .st-page .st-x kbd { font-family: var(--st-latin); text-transform: uppercase; }
.st-page .st-title span { font-size: 12px; font-weight: 500; letter-spacing: .34em; color: var(--st-dim); }
.st-page .st-crumb { display: flex; align-items: baseline; gap: 10px; padding-bottom: 4px; padding-left: 18px; border-left: 1px solid rgba(255, 255, 255, .16); }
.st-page .st-crumb b { font-size: 15px; font-weight: 700; letter-spacing: .14em; }
.st-page .st-crumb span { font-size: 10px; letter-spacing: .3em; color: var(--st-faint); }
.st-page .st-x { margin-left: auto; display: inline-flex; align-items: center; gap: 10px; min-height: 36px; padding: 0 4px 0 14px; background: none; border: 0; border-radius: 0; color: var(--st-dim); font: 600 13px/1 var(--st-ui); letter-spacing: .18em; cursor: pointer; }
.st-page .st-x kbd { font-size: 9px; letter-spacing: .12em; border: 0; padding: 4px 6px; background: rgba(255, 255, 255, .12); color: rgba(255, 255, 255, .75); border-radius: 2px; }
.st-page .st-x:hover, .st-page .st-x:focus-visible { color: #fff; outline: none; }
/* 主体：左栏分类 + 右边内容 */
.st-page .st-main { display: grid; grid-template-columns: clamp(190px, 19vw, 280px) minmax(0, 1fr); gap: clamp(20px, 3vw, 56px); min-height: 0; padding: 22px calc(5.2vw + var(--sar, 0px)) 0 calc(5.2vw + var(--sal, 0px)); }
.st-page .st-nav { display: flex; flex-direction: column; gap: 2px; min-height: 0; overflow-y: auto; scrollbar-width: none; }
.st-page .st-nav::-webkit-scrollbar { display: none; }
.st-page .st-nav .tab { position: relative; display: flex; align-items: baseline; gap: 12px; margin: 0; padding: 13px 14px 13px 22px; border: 0; border-radius: 0; background: none; color: var(--st-dim); text-align: left; cursor: pointer;
  font: 700 18px/1.1 var(--st-ui); letter-spacing: .12em; text-transform: none; text-shadow: 0 2px 12px rgba(0, 0, 0, .85); transition: color .15s, background .15s; }
.st-page .st-nav .tab b { font-weight: 700; white-space: nowrap; }
.st-page .st-nav .tab small { margin-left: auto; font-size: 9.5px; font-weight: 500; letter-spacing: .26em; opacity: .55; white-space: nowrap; }
.st-page .st-nav .tab:hover { color: #fff; }
.st-page .st-nav .tab[aria-selected="true"] { color: #fff; background: linear-gradient(90deg, rgba(216, 38, 28, .58), rgba(216, 38, 28, .14) 60%, rgba(216, 38, 28, 0)); }
.st-page .st-nav .tab[aria-selected="true"]::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--st-redhot); box-shadow: 0 0 14px var(--st-red); }
.st-page .st-nav .tab:focus-visible { outline: none; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .2); }
.st-page .st-body { min-height: 0; min-width: 0; display: flex; }
.st-page .panel-b.st-pane { flex: 1 1 auto; min-width: 0; max-width: 940px; padding: 0 6px 28px 0 !important; overflow-y: auto; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, .2) transparent; outline: none; }
.st-page .panel-b.st-pane[hidden] { display: none; }
.st-page .st-group { display: flex; align-items: baseline; gap: 12px; margin: 22px 0 6px; padding: 0 0 8px 22px; border-bottom: 1px solid var(--st-line); font: 700 12px/1 var(--st-ui); letter-spacing: .26em; color: var(--st-faint); }
.st-page .st-pane > .st-group:first-child, .st-page .st-pane > .st-info:first-child > .st-group:first-child { margin-top: 0; }
.st-page .st-group small { font-size: 9px; font-weight: 500; letter-spacing: .3em; opacity: .8; }
.st-page .st-group .st-fps { margin-left: auto; font: 500 11px/1 var(--st-latin); letter-spacing: .12em; color: rgba(255, 214, 120, .78); text-transform: none; font-variant-numeric: tabular-nums; }
/* 一行：名字 | 控件（值在控件里：滑杆右边的数字、分段里亮着的那一格、开关旁边的字） */
.st-page .row.st-row { position: relative; display: grid !important; grid-template-columns: minmax(0, 1fr) minmax(260px, 1.15fr); align-items: center; gap: 18px; min-height: 54px; padding: 6px 12px 6px 22px; border: 0; border-bottom: 1px solid rgba(255, 255, 255, .045); outline: none; transition: background .12s; }
.st-page .row.st-row[hidden] { display: none !important; }
.st-page .row.st-row > label { font: 700 15px/1.3 var(--st-ui); letter-spacing: .1em; text-transform: none; color: var(--st-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: color .12s; }
.st-page .row.st-row.on { background: linear-gradient(90deg, rgba(216, 38, 28, .42), rgba(216, 38, 28, .1) 55%, rgba(216, 38, 28, 0)); }
.st-page .row.st-row.on::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--st-redhot); box-shadow: 0 0 14px var(--st-red); }
.st-page .row.st-row.on > label { color: #fff; }
.st-page .st-box { margin: 0 !important; padding: 0 !important; border: 0 !important; }
.st-page .st-box > .panel-note, .st-page .st-note { margin: 10px 0 4px 22px !important; max-width: 56em; font: 400 12px/1.65 var(--st-ui) !important; letter-spacing: .04em; color: var(--st-faint) !important; }
.st-page .st-note:empty { display: none; }
/* 控件换成首页那种：分段亮红、开关红、滑杆白 */
.st-page .st-row .seg, .st-page .st-row .jm-seg { display: flex; justify-self: stretch; }
.st-page .st-row .seg button, .st-page .st-row .jm-seg button { min-height: 36px; min-width: 0; padding: 1px 4px 0; border: 1px solid rgba(255, 255, 255, .16); margin-left: -1px; background: rgba(255, 255, 255, .03); color: var(--st-dim);
  font: 600 13px/1 var(--st-ui); letter-spacing: .1em; }
.st-page .st-row .seg button:hover, .st-page .st-row .jm-seg button:hover { color: #fff; background: rgba(255, 255, 255, .08); }
.st-page .st-row .seg button[aria-pressed="true"], .st-page .st-row .jm-seg button[aria-pressed="true"] { position: relative; z-index: 1; background: rgba(216, 38, 28, .82); border-color: var(--st-redhot); color: #fff; }
.st-page .st-row .slider { justify-self: stretch; gap: 16px; }
.st-page .st-row .slider output { min-width: 4.6em; font: 600 14px/1 var(--st-latin); letter-spacing: .06em; color: #fff; font-variant-numeric: tabular-nums; }
.st-page .st-row .slider input::-webkit-slider-runnable-track { height: 3px; background: rgba(255, 255, 255, .22); }
.st-page .st-row .slider input::-moz-range-track { height: 3px; background: rgba(255, 255, 255, .22); }
.st-page .st-row .slider input::-webkit-slider-thumb { width: 8px; height: 22px; margin-top: -10px; background: #fff; box-shadow: 0 0 10px rgba(255, 59, 42, .7); }
.st-page .st-row .slider input::-moz-range-thumb { width: 8px; height: 22px; background: #fff; }
.st-page .st-row.on .slider input::-webkit-slider-thumb { background: var(--st-redhot); }
.st-page .st-row .toggle { justify-self: start; gap: 14px; font: 600 13px/1 var(--st-ui); letter-spacing: .12em; color: var(--st-dim); min-height: 36px; }
.st-page .st-row .toggle i { width: 46px; height: 22px; border-color: rgba(255, 255, 255, .28); background: rgba(255, 255, 255, .04); }
.st-page .st-row .toggle i::after { background: rgba(255, 255, 255, .5); }
.st-page .st-row .toggle[aria-pressed="true"] { color: #fff; }
.st-page .st-row .toggle[aria-pressed="true"] i { border-color: var(--st-redhot); background: rgba(216, 38, 28, .3); }
.st-page .st-row .toggle[aria-pressed="true"] i::after { background: var(--st-redhot); transform: translateX(22px); }
.st-page .st-row .btn.small { justify-self: start; min-height: 36px; min-width: 132px; padding: 0 16px; border: 1px solid rgba(255, 255, 255, .22); border-radius: 0; background: rgba(255, 255, 255, .04); color: #fff;
  font: 600 13px/1 var(--st-ui); letter-spacing: .14em; text-transform: none; }
.st-page .st-row .btn.small:hover, .st-page .st-row.on .btn.small { border-color: var(--st-redhot); background: rgba(216, 38, 28, .22); }
.st-page .st-row .btn.small::after { content: '  ›'; opacity: .55; white-space: pre; }
.st-page .st-keyrow .btn.st-kbd { min-width: 96px; font: 600 13px/1 var(--st-latin); letter-spacing: .12em; }
.st-page .st-keyrow .btn.st-kbd::after { content: ''; }
.st-page .st-row button:focus-visible, .st-page .st-row input:focus-visible { outline: 1px solid rgba(255, 255, 255, .55); outline-offset: 2px; }
/* 说明页（键位说明、触屏操作、关于） */
.st-page .st-info { margin-top: 26px; }
.st-page .st-pane > .st-info:first-child { margin-top: 0; }
.st-page .st-info .keys { margin: 4px 0 0 22px; max-width: 640px; }
.st-page .st-info .keys > div { padding: 6px 0; border-bottom: 1px solid rgba(255, 255, 255, .04); }
.st-page .st-info .keys dt { font: 600 13px/1.4 var(--st-ui); letter-spacing: .1em; color: var(--st-dim); text-transform: none; }
.st-page .st-info .keys dd { font: 500 13px/1.4 var(--st-ui); color: var(--st-ink); }
.st-page .st-info .panel-note, .st-page .st-info p { margin: 10px 0 0 22px !important; max-width: 640px; font: 400 12.5px/1.7 var(--st-ui) !important; letter-spacing: .04em; color: var(--st-dim) !important; }
.st-page kbd { border-color: rgba(255, 255, 255, .3); color: #fff; font-family: var(--st-latin); }
.st-page .st-about { padding-left: 22px !important; }
.st-page .st-about h3 { margin: 0 0 14px !important; padding: 0 0 10px; border-bottom: 1px solid var(--st-line); font: 400 30px/1.1 var(--st-brush) !important; letter-spacing: .06em; color: #fff; text-transform: none; }
.st-page .st-about p { max-width: 46em; margin: 0 0 12px !important; font: 400 13.5px/1.8 var(--st-ui); letter-spacing: .04em; color: var(--st-dim); }
.st-page .st-about a { color: #fff; }
/* 页脚：当前这一项的说明 + 操作 */
.st-page .st-foot { display: flex; align-items: center; gap: 24px; min-height: 64px; padding: 12px calc(5.2vw + var(--sar, 0px)) calc(14px + var(--sab, 0px)) calc(5.2vw + var(--sal, 0px));
  border-top: 1px solid var(--st-line); background: linear-gradient(to top, rgba(0, 0, 0, .5), rgba(0, 0, 0, 0)); }
.st-page .st-desc { flex: 1 1 auto; min-width: 0; margin: 0 !important; padding-left: 18px; border-left: 2px solid var(--st-red); font: 400 13px/1.5 var(--st-ui); letter-spacing: .06em; color: rgba(255, 255, 255, .72);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-page .st-acts { display: flex; align-items: center; gap: 10px; flex: none; }
.st-page .st-hint { margin-right: 10px; font-size: 10px; font-weight: 500; letter-spacing: .16em; color: var(--st-faint); white-space: nowrap; }
.st-page .st-btn { min-height: 40px; padding: 0 22px; border: 1px solid rgba(255, 255, 255, .22); border-radius: 0; background: rgba(255, 255, 255, .04); color: var(--st-ink); font: 700 13px/1 var(--st-ui); letter-spacing: .16em; cursor: pointer; white-space: nowrap; }
.st-page .st-btn:hover, .st-page .st-btn:focus-visible { outline: none; border-color: var(--st-redhot); color: #fff; }
.st-page .st-btn.st-back { background: linear-gradient(90deg, rgba(216, 38, 28, .78), rgba(216, 38, 28, .42)); border-color: rgba(255, 59, 42, .8); color: #fff; }
.st-page .st-btn.armed { border-color: var(--st-redhot); color: #fff; background: rgba(216, 38, 28, .3); }
.st-page .st-btn:disabled { opacity: .35; cursor: default; }
/* 粗指针（手机、平板）：不显示键盘提示 */
@media (pointer: coarse) { .st-page .st-hint, .st-page .st-x kbd { display: none; } .st-page .row.st-row { min-height: 50px; } }
/* 矮屏（手机横屏）：页头、页脚压成一条，左栏收窄 */
@media (max-height: 520px) {
  .st-page .st-head { align-items: center; gap: 16px; padding-top: calc(8px + var(--sat, 0px)); padding-bottom: 8px; padding-left: calc(18px + var(--sal, 0px)); padding-right: calc(18px + var(--sar, 0px)); }
  .st-page .st-title b { font-size: 26px; } .st-page .st-title span { font-size: 9px; letter-spacing: .28em; }
  .st-page .st-crumb { padding-left: 12px; padding-bottom: 0; } .st-page .st-crumb b { font-size: 13px; }
  .st-page .st-x { min-height: 32px; }
  .st-page .st-main { grid-template-columns: 158px minmax(0, 1fr); gap: 14px; padding: 8px calc(14px + var(--sar, 0px)) 0 calc(10px + var(--sal, 0px)); }
  .st-page .st-nav .tab { padding: 9px 8px 9px 16px; font-size: 14px; gap: 8px; } .st-page .st-nav .tab small { font-size: 8px; letter-spacing: .14em; }
  .st-page .st-group { margin: 12px 0 2px; padding: 0 0 6px 16px; font-size: 11px; }
  .st-page .row.st-row { grid-template-columns: minmax(0, .9fr) minmax(0, 1.25fr); gap: 12px; min-height: 46px; padding: 4px 8px 4px 16px; }
  .st-page .row.st-row > label { font-size: 13.5px; letter-spacing: .06em; }
  .st-page .st-row .seg button, .st-page .st-row .jm-seg button { min-height: 34px; font-size: 12px; letter-spacing: .04em; }
  .st-page .st-row .btn.small { min-height: 34px; min-width: 112px; }
  .st-page .st-box > .panel-note, .st-page .st-note, .st-page .st-info .keys, .st-page .st-info .panel-note, .st-page .st-info p { margin-left: 16px !important; }
  .st-page .st-about h3 { font-size: 22px !important; }
  .st-page .st-foot { min-height: 0; gap: 12px; padding-top: 6px; padding-bottom: calc(6px + var(--sab, 0px)); padding-left: calc(18px + var(--sal, 0px)); padding-right: calc(14px + var(--sar, 0px)); }
  .st-page .st-desc { font-size: 12px; padding-left: 12px; }
  .st-page .st-btn { min-height: 36px; padding: 0 16px; font-size: 12px; }
}
/* 窄屏（手机竖屏）：分类变成页头下面一条横着滑的标签，说明和按钮上下两行 */
@media (max-width: 640px) {
  .st-page .st-head { align-items: center; gap: 12px; padding: calc(12px + var(--sat, 0px)) calc(16px + var(--sar, 0px)) 10px calc(16px + var(--sal, 0px)); }
  .st-page .st-title b { font-size: 30px; } .st-page .st-title span { display: none; }
  .st-page .st-crumb { display: none; }
  .st-page .st-main { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); gap: 8px; padding: 0 calc(10px + var(--sar, 0px)) 0 calc(10px + var(--sal, 0px)); }
  .st-page .st-nav { flex-direction: row; overflow-x: auto; overflow-y: hidden; gap: 0; margin: 0 calc(-10px - var(--sar, 0px)) 0 calc(-10px - var(--sal, 0px)); padding: 0 10px; border-bottom: 1px solid var(--st-line); }
  .st-page .st-nav .tab { flex: none; padding: 12px 14px 11px; font-size: 15px; }
  .st-page .st-nav .tab small { display: none; }
  .st-page .st-nav .tab[aria-selected="true"] { background: linear-gradient(0deg, rgba(216, 38, 28, .5), rgba(216, 38, 28, 0)); }
  .st-page .st-nav .tab[aria-selected="true"]::before { top: auto; right: 0; width: auto; height: 3px; }
  .st-page .row.st-row { grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 10px 6px 12px 16px; }
  .st-page .st-row .toggle, .st-page .st-row .btn.small { justify-self: start; }
  /* 开关、按钮那几行放得下：名字左、控件右，不折成两行 */
  .st-page .row.st-row:has(> .toggle), .st-page .row.st-row:has(> .btn.small) { grid-template-columns: minmax(0, 1fr) auto; padding-top: 6px; padding-bottom: 6px; }
  .st-page .row.st-row:has(> .toggle) > .toggle, .st-page .row.st-row:has(> .btn.small) > .btn.small { justify-self: end; }
  .st-page .st-group { padding-left: 16px; }
  .st-page .st-foot { flex-direction: column; align-items: stretch; gap: 8px; padding: 8px calc(12px + var(--sar, 0px)) calc(10px + var(--sab, 0px)) calc(12px + var(--sal, 0px)); }
  .st-page .st-desc { white-space: normal; font-size: 12px; min-height: 2.9em; }
  .st-page .st-acts .st-btn { flex: 1 1 0; }
  .st-page .st-hint { display: none; }
}
@media (max-width: 640px) and (max-height: 520px) { .st-page .st-nav .tab { padding: 8px 12px; } }
`;
