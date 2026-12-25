// 第十二轮界面地基：ui/theme.js（字体、变量、图标、按键帽）和 ui/prefs.js（界面偏好）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { THEME_CSS, ICONS, icon, keycap, UI_FONT } from '../src/jimao/ui/theme.js';
import { HUD_FONT_WOFF2 } from '../src/jimao/ui/hud-font.js';
import { createUiPrefs, normalizeUiPrefs, UI_PREF_DEFAULTS, UI_PREFS_KEY, SUB_SIZES } from '../src/jimao/ui/prefs.js';

test('界面字体：三个字重都内嵌成 woff2，体积在预算内（单文件版 mall.html 只剩不到 1 MB 余量）', () => {
  assert.deepEqual(Object.keys(HUD_FONT_WOFF2).sort(), ['500', '600', '700']);
  for (const b64 of Object.values(HUD_FONT_WOFF2)) {
    const bytes = Buffer.from(b64, 'base64');
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2', 'woff2 文件头');
    assert.ok(bytes.length < 16000, `子集化后每个字重 < 16 KB（${bytes.length}）`);
  }
  assert.equal((THEME_CSS.match(/@font-face \{ font-family: 'JmNum'/g) || []).length, 3);
  assert.match(UI_FONT.num, /^'JmNum'/);
  assert.ok(!/JmNum/.test(UI_FONT.cjk), '纯中文正文不用窄体数字字体');
});

test('界面变量：缩放跟着 #ui 走（派生量在 :root 和 #ui 上各声明一次），字号都乘 --jm-u', () => {
  assert.match(THEME_CSS, /:root, #ui \{\s*--jm-u: calc\(1px \* var\(--jm-hud-scale\)\);/);
  for (const k of ['micro', 'xs', 's', 'm', 'l', 'xl', 'xxl', 'hero']) assert.match(THEME_CSS, new RegExp(`--jm-fs-${k}: calc\\([\\d.]+ \\* var\\(--jm-u\\)\\)`), k);
  for (const k of ['--jm-fg', '--jm-accent', '--jm-danger', '--jm-shadow', '--jm-scrim', '--jm-ease', '--jm-edge-x']) assert.ok(THEME_CSS.includes(k + ':'), k);
  assert.match(THEME_CSS, /prefers-reduced-motion/);
});

test('图标：24×24 单色线框，不引外部资源，不认识的名字给空串', () => {
  assert.ok(Object.keys(ICONS).length >= 25);
  for (const [k, body] of Object.entries(ICONS)) {
    assert.ok(!/href|url\(|<script|style=/.test(body), k);
    assert.ok(!/fill="#|stroke="#/.test(body), `${k} 只用 currentColor`);
    const svg = icon(k, 'x');
    assert.match(svg, /^<svg class="jm-ico x" viewBox="0 0 24 24" fill="none" stroke="currentColor"[^>]*aria-hidden="true"/);
    for (const n of body.replace(/opacity="[^"]*"/g, "").matchAll(/-?\d*\.?\d+/g)) assert.ok(Math.abs(+n[0]) <= 24, `${k} 的坐标 ${n[0]} 出了画布`);
  }
  assert.equal(icon('不存在'), '');
});

test('按键帽：转义、宽键', () => {
  assert.equal(keycap('E'), '<kbd class="jm-kc">E</kbd>');
  assert.equal(keycap('<b>', 'wide'), '<kbd class="jm-kc wide">&lt;b&gt;</kbd>');
});

test('界面偏好：夹值、丢掉不认识的键、存取、订阅、落到元素上', () => {
  assert.deepEqual(normalizeUiPrefs(null), { ...UI_PREF_DEFAULTS });
  assert.deepEqual(normalizeUiPrefs({ subSize: 'huge', subBg: 'x', hudScale: 9, hudAlpha: 0, mapRotate: 'yes', junk: 1 }),
    { ...UI_PREF_DEFAULTS, hudScale: 1.3, hudAlpha: 0.4 });
  const mem = new Map(), storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const p = createUiPrefs(storage), seen = [];
  const el = { style: { props: {}, setProperty(k, v) { this.props[k] = v; } }, dataset: {} };
  p.apply(el); p.subscribe((v) => seen.push(v.subSize));
  assert.equal(el.style.props['--jm-sub-scale'], '1');
  p.set({ subSize: 'xl', subBg: 'box', hudScale: 1.2 });
  assert.equal(el.style.props['--jm-sub-scale'], String(SUB_SIZES.xl));
  assert.equal(el.style.props['--jm-hud-scale'], '1.2');
  assert.equal(el.dataset.subBg, 'box');
  assert.deepEqual(seen, ['xl']);
  p.set({ subSize: 'xl' }); assert.deepEqual(seen, ['xl'], '没变就不通知');
  assert.equal(JSON.parse(mem.get(UI_PREFS_KEY)).subBg, 'box');
  assert.equal(createUiPrefs(storage).get().subSize, 'xl', '下次开局读回来');
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.deepEqual(createUiPrefs(broken).get(), { ...UI_PREF_DEFAULTS }, '隐私模式当没存过');
});

test('run.js：主题和四个区的覆盖层排在样式表最后，偏好落到 #ui，收场时解绑', () => {
  const src = readFileSync(new URL('../src/jimao/run.js', import.meta.url), 'utf8');
  assert.match(src, /\+ HOME_CSS \+ SETTINGS_CSS \+ THEME_CSS \+ HUD_CSS \+ NARRATIVE_CSS \+ NAV_CSS \+ MENUS_CSS; document\.head\.append\(style\);/);
  assert.match(src, /const uiPrefs = createUiPrefs\(\), unprefs = uiPrefs\.apply\(ui\);/);
  assert.match(src, /unprefs\(\); ui\.remove\(\);/);
});

test('四个区的样式只用统一规范里的变量：字体不另起、字号都跟着界面缩放、花括号配平', async () => {
  const { HUD_CSS } = await import('../src/jimao/ui/hud.css.js'), { NARRATIVE_CSS } = await import('../src/jimao/ui/narrative.css.js');
  const { NAV_CSS } = await import('../src/jimao/ui/nav.css.js'), { MENUS_CSS } = await import('../src/jimao/ui/menus.css.js');
  for (const [name, css] of Object.entries({ HUD_CSS, NARRATIVE_CSS, NAV_CSS, MENUS_CSS })) {
    const body = css.replace(/\/\*[^]*?\*\//g, '');
    assert.ok(body.trim().length > 500, `${name} 不再是空的占位`);
    assert.equal((body.match(/\{/g) || []).length, (body.match(/\}/g) || []).length, `${name} 花括号`);
    assert.doesNotMatch(body, /PingFang|YaHei|monospace|system-ui/, `${name} 不自己写字体名`);
    assert.doesNotMatch(body, /#ffb347|#ff5a4a|#78dcff/i, `${name} 不用旧的橙 / 红 / 蓝`);
    for (const m of body.matchAll(/var\((--jm-[a-z0-9-]+)/g)) assert.ok(THEME_CSS.includes(`${m[1]}:`) || HUD_CSS.includes(`${m[1]}:`) || body.includes(`${m[1]}:`) || m[1] === '--jm-map', `${name} 用了没定义的 ${m[1]}`);
  }
  assert.match(NARRATIVE_CSS, /calc\(17px \* var\(--jm-sub-scale\)\)/, '字幕大小读界面偏好');
  for (const bg of ['scrim', 'box']) assert.ok(NARRATIVE_CSS.includes(`data-sub-bg="${bg}"`), bg);
  assert.match(NARRATIVE_CSS, /data-sub-speaker="0"/);
  assert.match(HUD_CSS, /:not\(\.h-cross\):not\(\.h-hit\):not\(\.h-arcs\)/, '调淡界面时准星、命中、受伤方向不跟着淡');
  assert.match(HUD_CSS, /--jm-t-m: calc\(\d+ \* var\(--jm-u\)\)/, '各模块原来的字号档也跟着缩放');
});

test('设置页「界面」：六项都在同一类里，滑杆范围和存的时候夹的范围一致；小地图读「跟着视角转」', async () => {
  const { UI_SLIDERS } = await import('../src/jimao/ui/prefs-rows.js'), { settingsPlan } = await import('../src/jimao/settings-page.js');
  const keys = settingsPlan().find((c) => c.id === 'ui').groups.flatMap((g) => g.keys);
  for (const k of Object.keys(UI_PREF_DEFAULTS)) assert.ok(keys.includes(k), k);
  for (const [k, q] of Object.entries(UI_SLIDERS)) {
    assert.equal(normalizeUiPrefs({ [k]: q.min / 100 })[k], q.min / 100, `${k} 下限`); assert.equal(normalizeUiPrefs({ [k]: q.max / 100 })[k], q.max / 100, `${k} 上限`);
    assert.equal(normalizeUiPrefs({ [k]: q.min / 100 - 0.2 })[k], q.min / 100); assert.equal(normalizeUiPrefs({ [k]: q.max / 100 + 0.2 })[k], q.max / 100);
  }
  const map = readFileSync(new URL('../src/jimao/minimap.js', import.meta.url), 'utf8');
  assert.match(map, /yaw = spin \? p\.yaw : 0, face = spin \? 0 : -p\.yaw/);
  assert.doesNotMatch(map, /fillStyle = '#|strokeStyle = '#/, '画布上的颜色都从 INK 取');
  const run = readFileSync(new URL('../src/jimao/run.js', import.meta.url), 'utf8');
  assert.match(run, /if \(MOBILE\) document\.documentElement\.classList\.add\('is-touch'\);/, '手机第一次摸屏幕以前就按触屏排布');
});
