// 第八轮：菜单三件事。
//   ① 首页「联机 · 三人」进来、没进房间就关大厅（✕ / Esc）→ 回首页主菜单；在房间里 / 开打以后关大厅只是收起来；联机入口进来不自动开一局单人。
//   ② 暂停页（还有阵亡页、结算页、游戏自己的封面）有「返回主菜单」：联机房间里先确认、退出房间；单人打到一半先确认进度不存；然后 returnToTitle。
//   ③ 设置页重排成整页（左栏分类、右边一行一项、底下说明）：每一类都排得出来、每一项只出现一次、存的键都没变。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lobbyDismiss } from '../src/jimao/coop/lobby.js';
import { opensLobby, holdsForLobby } from '../src/jimao/coop/coop.js';
import { homeConfirm, createHome, HOME_SCREENS, HOME_LABEL } from '../src/jimao/home.js';
import { SETTINGS_CATEGORIES, SETTINGS_ROWS, BOX_DESC, settingsPlan, settingsKey } from '../src/jimao/settings-page.js';
import { TUNING_KEY } from '../src/jimao/tuning.js';
import { CONTROLS_KEY } from '../src/jimao/actions.js';
import { KEYS_KEY } from '../src/jimao/keybinds.js';
import { LAYOUT_KEY } from '../src/jimao/layout-editor.js';
import { DIAG_KEY } from '../src/jimao/diag.js';

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ---------------------------------------------------------------- ① 联机大厅
test('关大厅：联机入口进来、不在房间里、还没开打 → 回首页；在房间里（连着或正在连）→ 只收起来；不是入口进来的 → 只收起来', () => {
  assert.equal(lobbyDismiss({ exitOnClose: true, inRoom: false }), 'exit');
  assert.equal(lobbyDismiss({ exitOnClose: true, inRoom: true }), 'stay');
  assert.equal(lobbyDismiss({ exitOnClose: false, inRoom: false }), 'hide');
  assert.equal(lobbyDismiss({}), 'hide');
});

test('联机入口（mp=1 / 邀请链接 room=）先不开局，停在标题那一步等大厅；?mp=wss://… 只是指定服务器', () => {
  assert.equal(opensLobby({ mp: '1' }), true);
  assert.equal(opensLobby({ mp: 'wss://rooms.example.com' }), false);
  assert.equal(holdsForLobby({ room: '1234' }), true);
  assert.equal(holdsForLobby({ mp: '1' }), true);
  assert.equal(holdsForLobby({ siege: '1', autostart: '1' }), false);
  assert.equal(holdsForLobby({ mp: 'https://x.dev' }), false);
});

test('大厅的 ✕、Esc、「回到游戏」都走 dismiss（回首页 / 在房间里不关 / 收起）；coop 给的 exitOnClose 只在联机入口、没开打、游戏停在标题时为真', () => {
  const lobby = src('src/jimao/coop/lobby.js'), coop = src('src/jimao/coop/coop.js'), run = src('src/jimao/run.js');
  assert.match(lobby, /if \(a === 'close'\) api\.dismiss\(\);/);
  assert.match(lobby, /if \(a === 'hide'\) api\.dismiss\(\);/);
  assert.match(lobby, /e\.key === 'Escape'[^\n]*api\.dismiss\(\)/);
  assert.match(lobby, /const how = exit \? lobbyDismiss\(state\(\)\) : 'hide';\s*if \(how === 'exit'\) exit\(\); else if \(how === 'stay'\) say\([^)]*\); else api\.close\(\);/);
  assert.match(coop, /inRoom: !!C\.room, exitOnClose: !!lobbyHold && !C\.started && \(G\.game\?\.state \?\? 'title'\) === 'title'/);
  assert.match(coop, /createLobby\(\{ ui, storage, params, exit: onExit,/);
  // run.js：联机入口传 lobbyHold、回首页用 returnToTitle；不自动开局（标题那一步什么都不跑：丧尸不动、不挨打）
  assert.match(run, /const lobbyHold = !!siege && holdsForLobby\(params\);/);
  assert.match(run, /createCoop\(G, \{[^}]*lobbyHold, onExit: \(\) => returnToTitle\(window\) \}\)/);
  assert.match(run, /if \(lobbyHold && coop && !params\.shot\) \{[^}]*\}\s*else if \(params\.autostart \|\| params\.shot\) G\.game\.start/);
  // 邀请链接照旧自动加入
  assert.match(coop, /if \(params\.room && lobby\) setTimeout\(\(\) => lobby\.autoJoin\(params\.room\), 1500\);/);
});

// ---------------------------------------------------------------- ② 返回主菜单
test('确认框的话：联机里说会退出房间；单人暂停页说进度不存（围城 / 零点突围各一句）；阵亡、结算以后单人直接回去', () => {
  const host = homeConfirm({ screen: 'paused', room: { code: '4821', host: true, humans: 2 } });
  assert.match(host.title, /退出房间/); assert.match(host.body, /4821/); assert.match(host.body, /房主/); assert.match(host.body, /进度不会保存/);
  const guest = homeConfirm({ screen: 'dead', room: { code: '4821', host: false, humans: 3 } });
  assert.match(guest.body, /电脑队友接手/); assert.doesNotMatch(guest.body, /进度/);
  const solo = homeConfirm({ screen: 'paused', siege: true, stage: 4, checkpoint: true });
  assert.match(solo.body, /进度不会保存/); assert.match(solo.body, /安全点/);
  assert.match(homeConfirm({ screen: 'paused', siege: false }).body, /任务进度不会保存/);
  assert.equal(homeConfirm({ screen: 'dead', siege: true }), null);
  assert.equal(homeConfirm({ screen: 'complete' }), null);
  for (const t of [host, solo]) { assert.equal(t.ok, '返回主菜单'); assert.equal(t.cancel, '取消'); }
});

// 很小的假 DOM：querySelector 按选择器给同一个元素；createElement 的元素能挂监听、能 querySelector 子元素
function stubDoc() {
  const mk = (tag = 'div') => {
    const kids = new Map(), ls = {};
    const el = { tagName: tag.toUpperCase(), dataset: {}, hidden: false, textContent: '', className: '', children: [], attrs: {},
      addEventListener(t, f) { (ls[t] ||= []).push(f); }, removeEventListener() {}, setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { this.children.push(c); c.parentNode = this; return c; }, remove() {}, focus() { doc.activeElement = this; },
      querySelector(s) { if (!kids.has(s)) kids.set(s, mk()); return kids.get(s); },
      fire(t, target = el) { for (const f of ls[t] || []) f({ type: t, target: Object.assign(target, { closest: (s) => (s === '[data-c]' ? target : null) }), stopPropagation() {}, preventDefault() {} }); },
    };
    return el;
  };
  const boxes = new Map();
  const doc = { activeElement: null, body: mk('body'), createElement: mk, querySelector(s) { if (s.startsWith('.menu.open')) return null; if (!boxes.has(s)) boxes.set(s, mk()); return boxes.get(s); }, boxes };
  return doc;
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test('「返回主菜单」放在暂停、阵亡、结算页和封面上；联机房间里点了先确认，确认后退出房间再 returnToTitle', async () => {
  assert.deepEqual(HOME_SCREENS.map(([s]) => s), ['paused', 'dead', 'complete', 'title']);
  const doc = stubDoc(); let exits = 0, left = 0;
  const coop = { inRoom: true, code: '7310', seat: 1, host: 0, humans: 2, leave() { left++; this.inRoom = false; } };
  const home = createHome({ game: { menus: { screen: 'paused' } } }, { coop, siege: { enabled: true, state: { stage: 2 } }, director: { state: {} }, exit: () => exits++, doc, win: null, leaveDelay: 0 });
  assert.equal(home.buttons.length, 4);
  for (const b of home.buttons) { assert.equal(b.textContent, HOME_LABEL); assert.equal(b.dataset.act, 'jm-home'); }
  const paused = home.buttons.find((b) => b.dataset.home === 'paused');
  paused.fire('click');
  assert.equal(home.confirm.isOpen, true); assert.equal(exits, 0); assert.equal(left, 0);
  // 取消：什么都不做
  home.confirm.close(); assert.equal(home.confirm.isOpen, false); assert.equal(left, 0);
  // 再点、确认：先退出房间，再回首页
  paused.fire('click');
  const dlg = doc.body.children.find((c) => c.className === 'jm-confirm') || doc.boxes.get('#ui').children.find((c) => c.className === 'jm-confirm');
  dlg.fire('click', Object.assign(doc.createElement('button'), { dataset: { c: 'ok' } }));
  assert.equal(left, 1); await tick(); assert.equal(exits, 1);
});

test('单人：丧尸围城、零点突围暂停页都先确认；阵亡、结算页直接回首页', async () => {
  for (const siegeOn of [true, false]) {
    const doc = stubDoc(); let exits = 0;
    const home = createHome({ game: {} }, { coop: { inRoom: false }, siege: { enabled: siegeOn, state: { stage: 3 } }, director: { state: { checkpoint: siegeOn ? { kind: 'safe' } : null } }, exit: () => exits++, doc, win: null, leaveDelay: 0 });
    const t = home.ask('paused'); assert.ok(t, '暂停页要先问'); assert.equal(home.confirm.isOpen, true); assert.equal(exits, 0);
    home.confirm.close();
    assert.equal(home.ask('dead'), null); assert.equal(exits, 1);
    assert.equal(home.ask('complete'), null); assert.equal(exits, 2);
  }
});

test('run.js 接上「返回主菜单」：returnToTitle、带上联机和关卡（各模式都有）；按钮不改原游戏', () => {
  const run = src('src/jimao/run.js');
  assert.match(run, /const home = createHome\(G, \{ coop, siege, director, exit: \(\) => returnToTitle\(window\) \}\);/);
  assert.match(run, /import \{ returnToTitle \} from '\.\.\/title\/route\.js';/);
  // createHome 在 if (siege) 外面：零点突围（没有丧尸模块时）也有
  const at = run.indexOf('const home = createHome'), block = run.indexOf('if (siege) {\n    const box = document.querySelector(\'[data-s="title"]');
  assert.ok(at > block && run.slice(block, at).includes('\n  }\n'), 'createHome 不在 if (siege) 里');
  assert.doesNotMatch(src('src/jimao/vendor/game.js'), /jm-home|返回主菜单/);
});

// ---------------------------------------------------------------- ③ 设置页
test('设置页：八类都排得出来，每一项只出现一次；没有队友时没有「玩法」，说明页（键位、触屏、关于）总在', () => {
  const plan = settingsPlan();
  assert.deepEqual(plan.map((c) => c.id), ['settings', 'input', 'ui', 'audio', 'controls', 'touch', 'game', 'about']);
  assert.deepEqual(plan.map((c) => c.zh), ['画面', '操作', '界面', '声音', '键位', '触屏布局', '玩法', '关于']);
  for (const c of plan) { assert.ok(c.en && /^[A-Z ·]+$/.test(c.en), c.id); assert.ok(c.desc, c.id); }
  const keys = plan.flatMap((c) => c.groups.flatMap((g) => g.keys));
  assert.deepEqual([...keys].sort(), SETTINGS_ROWS.map((r) => r.key).sort());
  assert.equal(new Set(keys).size, keys.length);
  for (const r of SETTINGS_ROWS) if (!r.box && !r.note) assert.ok(r.desc, `${r.key} 没有说明`);
  for (const k of ['maxFps', 'resolution', 'shadows', 'aa', 'fx', 'crowd', 'enemies', 'assist', 'autoFire']) assert.ok(BOX_DESC[k], k);
  const phone = settingsPlan(new Set(SETTINGS_ROWS.map((r) => r.key).filter((k) => k !== 'keys' && k !== 'squad' && k !== 'fs')));
  assert.deepEqual(phone.map((c) => c.id), ['settings', 'input', 'ui', 'audio', 'controls', 'touch', 'about']);
  assert.deepEqual(phone.find((c) => c.id === 'controls').groups, []);
  assert.equal(SETTINGS_CATEGORIES.length, 8);
});

test('设置页键盘：↑↓ 选、→/Enter 进右边、←/Esc 回左栏、←→ 调滑杆 / 分段 / 开关、左栏 Esc 交给原游戏关面板', () => {
  assert.equal(settingsKey('ArrowDown', 'nav'), 'next'); assert.equal(settingsKey('ArrowUp', 'row', 'slider'), 'prev');
  assert.equal(settingsKey('ArrowRight', 'nav'), 'enter'); assert.equal(settingsKey('Enter', 'nav'), 'enter');
  assert.equal(settingsKey('Escape', 'nav'), 'close'); assert.equal(settingsKey('Escape', 'row', 'seg'), 'back');
  assert.equal(settingsKey('ArrowLeft', 'row', 'slider'), 'dec'); assert.equal(settingsKey('ArrowRight', 'row', 'seg'), 'inc');
  assert.equal(settingsKey('ArrowLeft', 'row', 'button'), 'back'); assert.equal(settingsKey('ArrowRight', 'row', 'button'), null);
  assert.equal(settingsKey('Enter', 'row', 'toggle'), 'press'); assert.equal(settingsKey('Enter', 'row', 'slider'), null);
});

test('存的键一个都没变；设置页自己不碰存储（恢复默认也走原来的控件 / 模块）', () => {
  assert.match(src('src/jimao/vendor/game.js'), /var fM = "saltline\.settings\.v1";/);
  assert.equal(TUNING_KEY, 'zerohour.tuning.v1');
  assert.equal(CONTROLS_KEY, 'zerohour.controls.v1');
  assert.equal(KEYS_KEY, 'yunlan.jimao.keys.v1');
  assert.equal(LAYOUT_KEY, 'yunlan.jimao.layout.v2');
  assert.equal(DIAG_KEY, 'jimao.diag.v1');
  assert.match(src('src/jimao/run.js'), /setItem\('jimao-squad', squad\.wanted \? '1' : '0'\)/);
  const page = src('src/jimao/settings-page.js');
  assert.doesNotMatch(page, /localStorage|sessionStorage|setItem\(/);
  // 分类按原游戏的规矩：.tab[data-tab] + .panel-b[data-pane]；原来的三页（settings / controls / about）还在
  assert.match(page, /class="tab" type="button" role="tab" data-tab="\$\{c\.id\}"/);
  assert.match(page, /p\.className = 'panel-b'; p\.dataset\.pane = c\.id;/);
});

test('run.js：设置页在所有行（性能微调、辅助瞄准、键位布局、改键、诊断、队友）建好以后才重排，挂在原游戏菜单根上', () => {
  const run = src('src/jimao/run.js');
  const at = run.indexOf('settingsPage = createSettingsPage(');
  assert.ok(at > 0);
  for (const before of ['createTuning(', "data-act=\"jm-layout\"", "data-act=\"jm-keys\"", "data-act=\"jm-diag\"", "data-act=\"jm-squad\"", 'actions.buildUi()']) assert.ok(run.indexOf(before) < at, before);
  assert.match(run, /createSettingsPage\(ui\.querySelector\('\.menu'\) \|\| ui, \{/);
  assert.match(run, /createKeybinds\(G, \{ onClose: \(\) => settingsPage\?\.refresh\(\) \}\)/);
});
