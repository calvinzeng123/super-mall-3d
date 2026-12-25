// 第十二轮界面：导航区（小地图、罗盘、世界里的目标标记、楼层 / 楼梯 / 电梯指示、地上的引路标记）的样式覆盖层。
// 排在原游戏的 UI_CSS 和各模块自己的 *_CSS 后面（run.js 里拼样式表的那一行），所以同样权重的选择器写在这里会盖过去。
// 原游戏的 vendor/ui-css.js 是生成的，不要手改；要改它的样子就在这里覆盖。变量和基础件见 ui/theme.js。
export const NAV_CSS = `
/* ---- 左上一列：小地图 → 下一步 → 任务栏 → 队友。间距也跟着界面缩放走 ---- */
.jm-map { top: calc(var(--jm-edge-y)); }
.jm-map-floor { position: static; display: block; margin-top: calc(6 * var(--jm-u)); font: 600 var(--jm-t-xs)/1.2 var(--jm-f-ui) !important; letter-spacing: .02em; color: var(--jm-fg-2); text-shadow: var(--jm-shadow); }
.jm-map-hint { display: flex; align-items: center; gap: .45em; margin-top: calc(8 * var(--jm-u)) !important; padding: 0; border: 0; background: none; font: 600 var(--jm-t-m)/1.3 var(--jm-f-ui) !important; letter-spacing: .02em; color: var(--jm-fg); text-shadow: var(--jm-shadow); }
.jm-map-hint .jm-ico { width: 1.25em; height: 1.25em; color: var(--jm-ally); }
.jm-map-hint[data-kind="goal"] { color: var(--jm-fg); } .jm-map-hint[data-kind="goal"] .jm-ico { color: var(--jm-accent); }
.h-obj { top: calc(var(--jm-edge-y) + var(--jm-map, 148px) + 62 * var(--jm-u)) !important; }
.jm-squad { top: calc(var(--jm-edge-y) + var(--jm-map, 148px) + 150 * var(--jm-u)); }
.is-touch .jm-map { top: calc(10px + var(--sat, 0px)); }
.is-touch .jm-map-hint { margin-top: calc(5 * var(--jm-u)) !important; }
.is-touch .h-obj { top: calc(10px + var(--sat, 0px) + var(--jm-map, 104px) + 46 * var(--jm-u)) !important; }

/* ---- 罗盘：刻度收细，方位字是主、度数是次 ---- */
.h-compass { top: var(--jm-edge-y); }
.is-touch .h-compass { top: calc(10px + var(--sat, 0px)); }
.h-tape i { box-shadow: none; } .h-tape i.mj { width: 1px; margin-left: -.5px; }
.h-tape b.card { font: 600 15px/1 var(--jm-f-ui); letter-spacing: 0; }
.h-tape b.ic { font: 500 11px/1.4 var(--jm-f-ui); letter-spacing: 0; color: var(--jm-fg-2); }
.h-tape b.num { font: 500 11px/1.5 var(--jm-f-num); color: var(--jm-fg-3); }
.h-needle { width: 1px; margin-left: -.5px; background: var(--jm-fg); box-shadow: none; }
.h-heading { font: 500 13px/1 var(--jm-f-num); color: var(--jm-fg-2); }
.h-cm i { border: 0; background: var(--jm-accent); }
.h-cm span { font: 500 var(--jm-t-s)/1.1 var(--jm-f-ui) !important; }

/* ---- 世界里的标记：实心小菱形，名字骨白，距离次要 ---- */
.h-wm { opacity: .95; }
.h-wm:not(.jm-icon) i { left: calc(-4 * var(--jm-u)); top: calc(-4 * var(--jm-u)); width: calc(8 * var(--jm-u)); height: calc(8 * var(--jm-u)); border: 0; background: currentColor; box-shadow: 0 0 0 1px rgba(9, 11, 13, .55); }
.h-wm b { left: -60px; width: 120px; font: 600 var(--jm-t-m)/1 var(--jm-f-ui) !important; letter-spacing: .02em; color: var(--jm-fg); text-shadow: var(--jm-shadow); }
.h-wm span { font: 500 var(--jm-t-s)/1.3 var(--jm-f-ui) !important; color: var(--jm-fg-2); text-shadow: var(--jm-shadow); }
.h-cm.extract, .h-wm.extract { color: var(--jm-accent); } .h-cm.extract i, .h-wm.extract i { background: var(--jm-accent); }
.h-cm.supply i, .h-wm.supply i { background: var(--jm-ok); } .h-cm:is(.enemy, .hunt) i, .h-wm:is(.enemy, .hunt) i { background: var(--jm-danger); }

/* ---- 电梯 / 楼梯卡 ---- */
.jm-lift-card { padding: 12px 30px; border: 0; border-radius: 0; background: linear-gradient(90deg, rgba(6, 8, 10, 0), rgba(6, 8, 10, .66) 14%, rgba(6, 8, 10, .66) 86%, rgba(6, 8, 10, 0)); color: var(--jm-fg); font: 500 var(--jm-t-m)/1.4 var(--jm-f-ui); }
.jm-lift-card b, .jm-stair .jm-lift-card b { font: 600 var(--jm-t-l)/1.3 var(--jm-f-ui); letter-spacing: .02em; color: var(--jm-fg); }
.jm-lift-hint { font: 500 var(--jm-t-s)/1.4 var(--jm-f-ui); color: var(--jm-fg-2); }
.jm-lift-floors { gap: 2px; margin: 7px 0 6px; }
.jm-lift-floors i { border: 0; background: var(--jm-fg-5); font: 600 var(--jm-t-m)/1.4 var(--jm-f-num); color: var(--jm-fg-2); }
.jm-lift-floors i.here { box-shadow: inset 0 -2px 0 var(--jm-fg); color: var(--jm-fg); }
.jm-lift-floors i.sel { background: var(--jm-accent); color: var(--jm-ink); }
.jm-lift-btn, .jm-stair .jm-lift-btn { border: 1.5px solid var(--jm-accent); background: rgba(9, 11, 13, .55); color: var(--jm-accent-hi); }
.jm-lift-big { font: 600 calc(72 * var(--jm-u))/1 var(--jm-f-ui); letter-spacing: 0; color: var(--jm-fg); text-shadow: var(--jm-shadow); }
/* 手机：罗盘收窄一点，左边给队友的状态字（包扎中、倒地）让出位置 */
@media (orientation: landscape) { .is-touch .h-compass { width: min(224px, 30vw) !important; } }
`;
