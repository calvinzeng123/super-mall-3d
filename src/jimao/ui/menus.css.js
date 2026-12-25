// 第十二轮界面：菜单区（暂停、设置、按键、性能微调、技能转盘、阵亡 / 结算、返回确认、联机房间、手机触屏按键和布局编辑）的样式覆盖层。
// 排在原游戏的 UI_CSS 和各模块自己的 *_CSS 后面（run.js 里拼样式表的那一行），所以同样权重的选择器写在这里会盖过去。
// 原游戏的 vendor/ui-css.js 是生成的，不要手改；要改它的样子就在这里覆盖。变量和基础件见 ui/theme.js。
export const MENUS_CSS = `
/* 整页的菜单（设置、暂停、阵亡、结算、转盘）跟首页主菜单一套红黑，第十轮已经统一；这里收掉还各用各的琥珀圆角的几处：
   触屏按键、改键、布局编辑，联机的提示条。菜单里的数字换成同一套窄体。 */
#ui .menu { --signal: #ff3b2a; --signal-hot: #ff6a5a; }
.menu .m-card, .menu .panel.st-page { --cd-latin: var(--jm-f-num); --st-latin: var(--jm-f-num); }
.menu .m-card:is([data-s="dead"], [data-s="complete"]) .m-stats dd { font: 600 20px/1 var(--jm-f-ui); font-variant-numeric: tabular-nums; }

/* ---- 触屏按键：只有「现在要你按的」（交互）是琥珀，开火亮一点，其余一律骨白细线 ---- */
#ui .t-btn { background: rgba(9, 11, 13, .3); border: 1px solid var(--jm-fg-3); color: var(--jm-fg); box-shadow: none; transition: background var(--jm-t-fast), transform var(--jm-t-fast); }
#ui .t-btn.active { background: rgba(236, 232, 223, .3); border-color: var(--jm-fg); color: #fff; }
#ui .t-fire, #ui .t-fire2 { border: 1.5px solid var(--jm-fg-2); background: rgba(9, 11, 13, .38); color: var(--jm-fg); }
#ui :is(.t-nade, .t-heal, .t-wall, .t-swap, .t-mode, .t-hmg) { border-color: var(--jm-fg-3); color: var(--jm-fg); }
#ui .t-ads.active, #ui .t-crouch.latched, #ui .t-mode.latched { background: rgba(236, 232, 223, .82); border-color: var(--jm-fg); color: var(--jm-ink); }
/* 页面全局的 .empty（空列表的说明文字）带内边距，会把「没有了」的治疗 / 路障 / 手雷键里的图标挤成一个小点 */
#ui .t-btn.empty:not(.lbl) { padding: 0; }
#ui .t-interact { border: 1.5px solid var(--jm-accent); background: rgba(40, 26, 6, .5); color: var(--jm-accent-hi); }
#ui .t-btn.has-ic.lbl > span { font: 600 var(--jm-t-xs)/1 var(--jm-f-ui); letter-spacing: 0; }
.t-ring { border-color: var(--jm-fg-3); } .t-nub { border-color: var(--jm-fg-2); }

/* ---- 改键、布局编辑：黑底直角、红条，跟设置页一致 ---- */
.jm-keys, .jm-edit { font-family: var(--jm-f-cjk); color: var(--jm-fg); }
.jm-keys-card, .jm-bar { border-radius: 0; border: 0; background: var(--jm-panel-solid); box-shadow: inset 4px 0 0 #ff3b2a, inset 0 0 0 1px rgba(255, 255, 255, .07), 0 24px 70px rgba(0, 0, 0, .6); padding: 18px 20px 18px 24px; }
.jm-key-row button, :is(.jm-keys, .jm-edit) .jm-acts button, .jm-mode button { border-radius: 0; border-color: rgba(255, 255, 255, .2); background: rgba(255, 255, 255, .04); }
.jm-key-row button { font: 600 15px/1 var(--jm-f-ui); }
.jm-key-row button.wait { border-color: #ff3b2a; color: #fff; background: rgba(216, 38, 28, .3); }
:is(.jm-keys, .jm-edit) .jm-acts .primary, .jm-mode button.primary { background: rgba(216, 38, 28, .82); border-color: #ff3b2a; color: #fff; }
.jm-bar input[type=range] { accent-color: #ff3b2a; }
.jm-box { border-radius: 0; border-color: var(--jm-fg-3); background: rgba(236, 232, 223, .06); } .jm-box.on { border-color: #ff3b2a; background: rgba(216, 38, 28, .2); }
.jm-box span { border-radius: 0; }
.jm-coop-vote, .menu .m-card .m-line.jm-coop-pause { color: var(--jm-fg-2); }
/* 卡片大标题用黑体：毛笔字库是裁过的，「待命中」只有「中」有，一行里混着两种字 */
.menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-h { font: 700 clamp(34px, 8vw, 46px)/1.1 var(--jm-f-cjk) !important; }
@media (max-height: 520px) { .menu .m-card:is([data-s="paused"], [data-s="dead"], [data-s="complete"]) .m-h { font-size: clamp(24px, 9vh, 34px) !important; } }
`;
