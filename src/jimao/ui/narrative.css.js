// 第十二轮界面：叙事区（字幕对话、任务目标和进度、新目标横幅、提示 / 警告、交互提示、拾取提示、过场字卡）的样式覆盖层。
// 排在原游戏的 UI_CSS 和各模块自己的 *_CSS 后面（run.js 里拼样式表的那一行），所以同样权重的选择器写在这里会盖过去。
// 原游戏的 vendor/ui-css.js 是生成的，不要手改；要改它的样子就在这里覆盖。变量和基础件见 ui/theme.js。
export const NARRATIVE_CSS = `
/* ---- 任务目标：不要底板和竖杠，一枚琥珀菱形 + 一行标题 + 细进度 ---- */
.h-obj { padding: 0 0 0 calc(18 * var(--jm-u)) !important; border-left: 0 !important; background: none !important; text-shadow: var(--jm-shadow); }
.h-obj::before { content: ''; position: absolute; left: calc(3 * var(--jm-u)); top: calc(3 * var(--jm-u)); width: calc(6 * var(--jm-u)); height: calc(6 * var(--jm-u)); background: var(--jm-accent); transform: rotate(45deg); }
.h-obj .h-k { font: 600 var(--jm-t-xs)/1.2 var(--jm-f-ui); letter-spacing: .1em; color: var(--jm-fg-2); }
.h-obj-t { font: 600 var(--jm-t-l)/1.35 var(--jm-f-ui) !important; letter-spacing: .02em !important; margin: calc(3 * var(--jm-u)) 0 calc(6 * var(--jm-u)) !important; white-space: normal !important; color: var(--jm-fg); }
.h-relays { font: 500 var(--jm-t-s)/1 var(--jm-f-ui); letter-spacing: .02em; color: var(--jm-fg-2); }
.h-relays span { display: none; }
.h-relays b { font: 500 var(--jm-t-s)/1 var(--jm-f-ui); color: var(--jm-fg-2); }
.h-relays .h-rbar { height: 2px; background: var(--jm-fg-4); box-shadow: none; } .h-relays .h-rbar u { background: var(--jm-fg); }
.h-relays i { width: calc(14 * var(--jm-u)); height: 3px; border: 0; background: var(--jm-fg-4); box-shadow: none; } .h-relays i.cut { background: var(--jm-fg); }
@keyframes jm-obj-new { 0% { opacity: 0; transform: translateX(-10px); } 100% { opacity: 1; transform: none; } }
.h-obj.flash { animation: jm-obj-new var(--jm-t-slow) var(--jm-ease); }

/* ---- 横幅（新目标 / 警告）：大字 + 渐变底，不要上下两根线 ---- */
.h-warn { border: 0; padding: calc(16 * var(--jm-u)) calc(90 * var(--jm-u)); background: var(--jm-scrim); color: var(--jm-fg); font: 600 clamp(20px, 2.6vw, calc(36 * var(--jm-u)))/1.1 var(--jm-f-ui); letter-spacing: .1em; margin-right: 0; text-shadow: var(--jm-shadow); }
@keyframes jm-warn { 0% { opacity: 0; transform: translateX(-50%) translateY(8px); } 10%, 84% { opacity: 1; transform: translateX(-50%); } 100% { opacity: 0; transform: translateX(-50%); } }
.h-warn.on { animation: jm-warn 3.4s var(--jm-ease-io) both; }

/* ---- 无线电字幕：说话人琥珀 → 骨白次要色（琥珀留给目标）；字号、底、说话人在设置里调。.jm-sub-demo 是设置页里的样例 ---- */
.comms, .jm-sub-demo { --jm-fs-sub: calc(17px * var(--jm-sub-scale)); gap: .7em; padding: .35em 1.6em; border-radius: 0; background: none; color: var(--jm-fg); text-align: left; text-shadow: var(--jm-shadow); }
.comms-who, .jm-sub-demo .comms-who { font: 600 calc(var(--jm-fs-sub) * .8)/1.5 var(--jm-f-cjk) !important; letter-spacing: .04em !important; color: var(--jm-ally); }
.comms-t, .jm-sub-demo .comms-t { font: 500 var(--jm-fs-sub)/1.5 var(--jm-f-cjk) !important; letter-spacing: .01em; color: var(--jm-fg); }
.is-touch .comms, .is-touch .jm-sub-demo { --jm-fs-sub: calc(14px * var(--jm-sub-scale)); }
.is-touch .comms-t { font-size: var(--jm-fs-sub) !important; }
#ui[data-sub-bg="scrim"] :is(.comms, .jm-sub-demo) { background: linear-gradient(90deg, rgba(6, 8, 10, 0), rgba(6, 8, 10, .6) 12%, rgba(6, 8, 10, .6) 88%, rgba(6, 8, 10, 0)); }
#ui[data-sub-bg="box"] :is(.comms, .jm-sub-demo) { background: rgba(6, 8, 10, .88); text-shadow: none; }
#ui[data-sub-speaker="0"] .comms-who { display: none !important; }
.jm-sub-demo { display: flex; align-items: baseline; width: max-content; max-width: 100%; box-sizing: border-box; }
.jm-sub-demo .comms-who { flex: none; }
.jm-sub-sample { display: flex; justify-content: center; margin: 12px 0 4px; padding: 26px 12px 22px; background: linear-gradient(160deg, #59625f, #2b3134 55%, #171b1e); }

/* ---- 提示条、交互提示、拾取 ---- */
.h-msg { background: none !important; font: 500 var(--jm-t-m)/1.4 var(--jm-f-ui) !important; color: var(--jm-fg); text-shadow: var(--jm-shadow); }
.h-prompt { gap: calc(10 * var(--jm-u)); }
.h-prompt svg { width: calc(44 * var(--jm-u)); height: calc(44 * var(--jm-u)); }
.h-prompt circle { stroke-width: 2.5; }
.h-key { width: calc(44 * var(--jm-u)); font: 600 calc(19 * var(--jm-u))/calc(44 * var(--jm-u)) var(--jm-f-num); letter-spacing: 0; }
.h-key.wide { font: 600 calc(12 * var(--jm-u))/calc(44 * var(--jm-u)) var(--jm-f-ui); letter-spacing: 0; }
.h-plabel { padding: 0; background: none; border: 0; font: 600 var(--jm-t-l)/1.2 var(--jm-f-ui); letter-spacing: .03em; color: var(--jm-fg); text-shadow: var(--jm-shadow); }
.h-prompt.busy .h-plabel { color: var(--jm-accent-hi); }
.jm-pick { font: 600 var(--jm-t-m)/1 var(--jm-f-ui); letter-spacing: .04em; color: var(--jm-fg); text-shadow: var(--jm-shadow); }

/* ---- 过场字卡 ---- */
.jm-bars .cap { left: var(--jm-edge-x); bottom: calc(11vh + 20px); font: 500 var(--jm-fs-m)/1.7 var(--jm-f-ui); letter-spacing: .08em; color: var(--jm-fg-2); text-shadow: var(--jm-shadow); }
.jm-bars .cap b { font: 600 var(--jm-fs-xl)/1.3 var(--jm-f-ui); letter-spacing: .1em; color: var(--jm-fg); }
.jm-bars .skip { right: var(--jm-edge-x); font: 500 var(--jm-fs-s)/1 var(--jm-f-ui); letter-spacing: .08em; color: var(--jm-fg-3); }
/* ---- 手机横屏：字幕放到罗盘下面那一条。准星下面左边是任务栏、右边是一簇按键，正中只剩一百来像素，长一点的话就压到治疗 / 近战键和交互提示上 ---- */
@media (orientation: landscape) {
  .is-touch .comms { top: calc(68px + var(--sat, 0px)) !important; bottom: auto !important; max-width: min(460px, 54vw); }
  .is-touch #ui:has(.jm-boss:not(.off)) .comms { top: calc(106px + var(--sat, 0px)) !important; }
  .is-touch #ui.jm-radio .h-msg { translate: none; }
  .is-touch #ui.jm-radio .h-warn { top: 38%; }
  .is-touch .jm-heal { top: calc(146px + var(--sat, 0px)); }
}
/* 手机上交互提示靠右对齐到准星右边一点，往左长：右边是治疗 / 路障键 */
@media (orientation: landscape) { .is-touch .h-prompt { left: auto; right: calc(50% - 44px); transform: none; } }
/* 暂停、结算时字幕不从菜单底下露出来 */
#ui:has(.menu.open) > .comms, #ui:has(.menu.open) .hud ~ .comms { opacity: 0 !important; }
`;
