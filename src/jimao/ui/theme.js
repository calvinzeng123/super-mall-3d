// 游戏界面的统一规范（第十二轮「界面往 3A 靠」的地基）：字体、颜色、字号、间距、动效、图标、按键帽。
// 各区的样式（ui/hud.css.js、ui/narrative.css.js、ui/nav.css.js、ui/menus.css.js 和各模块自己的 *_CSS）都只用这里的变量，
// 不再各写各的颜色和字号——以前二十几个模块各挑一套橙色、各定一个字号，拼在一起就是「小游戏」的感觉。
// 原则：少框子、多层次（字号 / 字重 / 透明度分主次）；一个强调色（琥珀）只给「要你去做的事」；红只给危险；
// 数字一律等宽的窄体（JmNum）；文字压在画面上靠柔和的投影和渐变底，不靠描边和实心底板。
import { HUD_FONT_WOFF2 } from './hud-font.js';

/** 字体栈。JmNum 只有 ASCII，中文自动落到后面的系统黑体；纯中文正文（字幕、说明）用 cjk，不要用 num（窄体数字夹在中文句子里很怪）。 */
export const UI_FONT = Object.freeze({
  num: "'JmNum', 'Barlow Condensed', 'Oswald', 'Arial Narrow', sans-serif",
  cjk: "'PingFang SC', 'HarmonyOS Sans SC', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Source Han Sans SC', 'Noto Sans SC', sans-serif",
});

/** 颜色。fg 是骨白，不是纯白（纯白压在暗场上刺眼）；accent 琥珀只给目标、可交互、选中；danger 只给受伤、敌人、弹尽。 */
export const UI_COLOR = Object.freeze({
  fg: '#ECE8DF', fg2: 'rgba(236, 232, 223, .74)', fg3: 'rgba(236, 232, 223, .48)', fg4: 'rgba(236, 232, 223, .22)', fg5: 'rgba(236, 232, 223, .10)',
  accent: '#F0A93A', accentHi: '#FFD08A', accentLo: 'rgba(240, 169, 58, .22)',
  danger: '#E5483A', dangerLo: 'rgba(229, 72, 58, .24)',
  ok: '#9BCF8E', ally: '#7FC4D9',
  ink: '#090B0D', ink2: '#12161A',
});

const FONT_FACES = Object.entries(HUD_FONT_WOFF2).map(([w, b64]) =>
  `@font-face { font-family: 'JmNum'; font-style: normal; font-weight: ${w}; font-display: block; src: url(data:font/woff2;base64,${b64}) format('woff2'); }`).join('\n');

/**
 * 全局变量 + 几个基础件。变量挂在 :root（菜单、确认框有的不在 #ui 里），只有游戏模式才插这张样式表，漫游不受影响。
 * 尺寸都乘 --jm-u（= 1px × 界面缩放，设置里可调 0.8–1.3），所以写 calc(13 * var(--jm-u)) 而不是 13px。
 */
export const THEME_CSS = `
${FONT_FACES}
:root {
  --jm-f-num: ${UI_FONT.num};
  --jm-f-cjk: ${UI_FONT.cjk};
  --jm-f-ui: 'JmNum', ${UI_FONT.cjk};
  --jm-fg: ${UI_COLOR.fg}; --jm-fg-2: ${UI_COLOR.fg2}; --jm-fg-3: ${UI_COLOR.fg3}; --jm-fg-4: ${UI_COLOR.fg4}; --jm-fg-5: ${UI_COLOR.fg5};
  --jm-accent: ${UI_COLOR.accent}; --jm-accent-hi: ${UI_COLOR.accentHi}; --jm-accent-lo: ${UI_COLOR.accentLo};
  --jm-danger: ${UI_COLOR.danger}; --jm-danger-lo: ${UI_COLOR.dangerLo}; --jm-ok: ${UI_COLOR.ok}; --jm-ally: ${UI_COLOR.ally};
  --jm-ink: ${UI_COLOR.ink}; --jm-ink-2: ${UI_COLOR.ink2};
  --jm-hud-scale: 1; --jm-hud-alpha: 1; --jm-sub-scale: 1;
  --jm-track: .18em; --jm-track-wide: .32em;
  /* 压在画面上的字：柔和投影，不描边 */
  --jm-shadow: 0 1px 2px rgba(0, 0, 0, .7), 0 0 14px rgba(0, 0, 0, .38);
  --jm-shadow-soft: 0 1px 2px rgba(0, 0, 0, .5);
  /* 渐变底（字后面那一片暗，四周化开，不是方块） */
  --jm-scrim: radial-gradient(closest-side, rgba(6, 8, 10, .62), rgba(6, 8, 10, .34) 62%, rgba(6, 8, 10, 0));
  --jm-scrim-l: linear-gradient(90deg, rgba(6, 8, 10, .62), rgba(6, 8, 10, .28) 70%, rgba(6, 8, 10, 0));
  --jm-scrim-r: linear-gradient(270deg, rgba(6, 8, 10, .62), rgba(6, 8, 10, .28) 70%, rgba(6, 8, 10, 0));
  --jm-panel: rgba(10, 12, 15, .72); --jm-panel-solid: rgba(10, 12, 15, .94); --jm-hair: 1px solid var(--jm-fg-4);
  /* 动效 */
  --jm-ease: cubic-bezier(.2, .8, .2, 1); --jm-ease-in: cubic-bezier(.5, 0, .9, .4); --jm-ease-io: cubic-bezier(.65, 0, .35, 1);
  --jm-t-fast: 140ms; --jm-t: 240ms; --jm-t-slow: 460ms;
}
/* 跟着缩放走的量：自定义属性在声明它的元素上就算好再往下传，所以 #ui 上（prefs.apply 写了 --jm-hud-scale）要再声明一遍才会跟着变 */
:root, #ui {
  --jm-u: calc(1px * var(--jm-hud-scale));
  /* 字号阶梯（1440×900 下的像素；手机横屏由各区自己再缩） */
  --jm-fs-micro: calc(10 * var(--jm-u)); --jm-fs-xs: calc(11.5 * var(--jm-u)); --jm-fs-s: calc(13 * var(--jm-u)); --jm-fs-m: calc(15 * var(--jm-u));
  --jm-fs-l: calc(18 * var(--jm-u)); --jm-fs-xl: calc(24 * var(--jm-u)); --jm-fs-xxl: calc(40 * var(--jm-u)); --jm-fs-hero: calc(56 * var(--jm-u));
  /* 屏幕边距：随屏幕走，再让开刘海 / 圆角 */
  --jm-edge-x: max(calc(28 * var(--jm-u)), 2.2vw, env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px));
  --jm-edge-y: max(calc(22 * var(--jm-u)), 2.6vh, env(safe-area-inset-top, 0px));
  --jm-edge-b: max(calc(22 * var(--jm-u)), 2.6vh, env(safe-area-inset-bottom, 0px));
  --jm-gap: calc(8 * var(--jm-u));
}

/* ---- 基础件（各区直接用这些类名） ---- */
.jm-label { font: 600 var(--jm-fs-micro)/1 var(--jm-f-ui); letter-spacing: var(--jm-track); text-transform: uppercase; color: var(--jm-fg-3); }
.jm-num { font-family: var(--jm-f-num); font-variant-numeric: tabular-nums lining-nums; font-feature-settings: 'tnum' 1, 'lnum' 1; }
.jm-hair { height: 1px; background: linear-gradient(90deg, var(--jm-fg-4), transparent); border: 0; }
.jm-ico { display: inline-block; width: 1em; height: 1em; vertical-align: -.14em; flex: none; overflow: visible; }
.jm-ico * { vector-effect: non-scaling-stroke; }
.jm-kc { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 1.75em; height: 1.75em; padding: 0 .45em;
  border: 1px solid var(--jm-fg-3); border-radius: 3px; background: rgba(9, 11, 13, .55); box-shadow: inset 0 -2px 0 rgba(236, 232, 223, .1), 0 1px 3px rgba(0, 0, 0, .5);
  font: 600 .82em/1 var(--jm-f-num); letter-spacing: .04em; color: var(--jm-fg); text-shadow: none; white-space: nowrap; vertical-align: .05em; }
.jm-kc.wide { padding: 0 .7em; }
.jm-kc.hold { border-color: var(--jm-accent); color: var(--jm-accent-hi); }
@keyframes jm-in-up { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes jm-in-left { from { opacity: 0; transform: translateX(-10px); } to { opacity: 1; transform: none; } }
@keyframes jm-wipe { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
@keyframes jm-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { #ui *, #ui *::before, #ui *::after { animation-duration: 1ms !important; transition-duration: 1ms !important; } }
`;

/**
 * 图标：24×24，线宽 1.75，圆头圆角，单色（跟着 currentColor 走）。只放各区都会用到的；某一区专用的放它自己的模块里，照这个规格画。
 * 每个值是 <svg> 里面的内容（path / circle / rect）；用 icon(name) 取完整的 <svg>。
 */
export const ICONS = Object.freeze({
  bullet: '<path d="M10 21.5h4V11h-4z"/><path d="M10 11c0-3.6.8-6.4 2-8.5 1.2 2.1 2 4.9 2 8.5"/><path d="M9 21.5h6"/>',
  shell: '<path d="M8.5 21.5h7v-3.5h-7z"/><path d="M9.5 18V6.5h5V18"/><path d="M9.5 10h5"/>',
  grenade: '<circle cx="12" cy="15" r="6"/><path d="M10 9V6.5h4V9"/><path d="M14 7l4-2.5"/><circle cx="8.5" cy="5" r="1.6"/><path d="M8 15h8M12 11v8" opacity=".55"/>',
  medkit: '<rect x="3.5" y="7" width="17" height="12.5" rx="1.5"/><path d="M9 7V4.5h6V7"/><path d="M12 10.5v6M9 13.5h6"/>',
  pills: '<path d="M5.6 18.4a3.6 3.6 0 0 1 0-5.1l7.7-7.7a3.6 3.6 0 0 1 5.1 5.1l-7.7 7.7a3.6 3.6 0 0 1-5.1 0z"/><path d="M9.5 9.5l5 5"/>',
  barricade: '<rect x="3" y="8.5" width="18" height="5" rx=".8"/><path d="M6 13.5V20M18 13.5V20"/><path d="M7.5 8.5l4 5M13.5 8.5l4 5"/>',
  knife: '<path d="M4 20l7.5-7.5"/><path d="M11.5 12.5L20 4c.4 3.6-1.6 7.9-6 10.5z"/><path d="M9 15l2 2"/>',
  skull: '<path d="M12 3.5a7.2 7.2 0 0 0-7.2 7.2c0 2.6 1.3 4.4 3.2 5.4v3.4h8v-3.4c1.9-1 3.2-2.8 3.2-5.4A7.2 7.2 0 0 0 12 3.5z"/><circle cx="9.3" cy="11.3" r="1.4" fill="currentColor"/><circle cx="14.7" cy="11.3" r="1.4" fill="currentColor"/><path d="M10.3 19.5v-2M13.7 19.5v-2"/>',
  diamond: '<path d="M12 3l7.5 9L12 21l-7.5-9z"/>',
  chevron: '<path d="M6 15l6-6 6 6"/>',
  person: '<circle cx="12" cy="7.5" r="3.5"/><path d="M5 20.5c.6-4 3.3-6.5 7-6.5s6.4 2.5 7 6.5"/>',
  squad: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19.5c.5-3.4 2.6-5.5 5.5-5.5s5 2.1 5.5 5.5"/><circle cx="16.5" cy="8.5" r="2.5"/><path d="M15.5 14.1c2.6.2 4.4 2.1 5 5.4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  stairs: '<path d="M3.5 20.5h4.5V16h4.5v-4.5H17V7h3.5"/>',
  lift: '<rect x="5" y="3.5" width="14" height="17" rx="1"/><path d="M12 3.5v17"/><path d="M8.5 9.5l-1-1.2-1 1.2M15.5 8.3l1 1.2 1-1.2" />',
  card: '<rect x="3.5" y="6" width="17" height="12" rx="1.5"/><rect x="6" y="9" width="4" height="3.2" rx=".5"/><path d="M6 15h7"/>',
  fuel: '<path d="M6 21V8.5L9.5 5H17a1 1 0 0 1 1 1v15z"/><path d="M6 21h12"/><path d="M9 12h6M9 16h6" opacity=".55"/><path d="M11 5V3.5h3"/>',
  tool: '<path d="M14.5 4a4 4 0 0 0-3.8 5.2L4 15.9V20h4.1l6.7-6.7A4 4 0 0 0 20 9.5l-2.8 1.8-2.5-.6-.6-2.5L16 5.4a4 4 0 0 0-1.5-1.4z"/>',
  radio: '<rect x="7" y="7" width="10" height="14" rx="1.5"/><path d="M10 7V3"/><path d="M9.5 11h5M9.5 14h5" opacity=".6"/><circle cx="12" cy="17.6" r="1"/>',
  warning: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.4" r=".9" fill="currentColor"/>',
  check: '<path d="M4.5 12.5l4.5 4.5L19.5 6.5"/>',
  plus: '<path d="M12 4.5v15M4.5 12h15"/>',
  door: '<path d="M6 21V3.5h12V21"/><path d="M4 21h16"/><circle cx="15" cy="12.5" r=".9" fill="currentColor"/>',
  flare: '<path d="M8.5 21l6-11"/><path d="M14.5 10l1.6-3"/><path d="M17 3.5l.8 2M20.5 6l-2 .8M19.8 2.8l-1.4 1.5" />',
  heart: '<path d="M12 20s-7.5-4.4-7.5-10a4.3 4.3 0 0 1 7.5-2.9A4.3 4.3 0 0 1 19.5 10C19.5 15.6 12 20 12 20z"/>',
  target: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  arrowUp: '<path d="M12 20V4.5M6 10.5l6-6 6 6"/>',
  arrowDown: '<path d="M12 4v15.5M6 13.5l6 6 6-6"/>',
});

/** 取一个完整的 <svg> 字符串（aria-hidden，不抢读屏）。cls 追加类名；不认识的名字给空串，不抛。 */
export function icon(name, cls = '') {
  const body = ICONS[name]; if (!body) return '';
  return `<svg class="jm-ico${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

/** 按键帽：keycap('E')、keycap('Space', 'wide')。label 会转义。 */
export function keycap(label, cls = '') {
  const t = String(label ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  return `<kbd class="jm-kc${cls ? ' ' + cls : ''}">${t}</kbd>`;
}
