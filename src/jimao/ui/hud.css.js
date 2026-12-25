// 第十二轮界面：HUD 核心区（弹药 / 武器、血量和物品、队友、准星和命中、受伤方向、击杀提示、得分、守点计时、头顶血条、载具 / 机枪 HUD）的样式覆盖层。
// 排在原游戏的 UI_CSS 和各模块自己的 *_CSS 后面（run.js 里拼样式表的那一行），所以同样权重的选择器写在这里会盖过去。
// 原游戏的 vendor/ui-css.js 是生成的，不要手改；要改它的样子就在这里覆盖。变量和基础件见 ui/theme.js。
export const HUD_CSS = `
/* ---- 把原游戏和各模块用的变量接到统一规范上：颜色、字体、字号一处改全都跟着变，字号乘界面缩放（--jm-u） ---- */
#ui {
  --bone: var(--jm-fg); --bone-dim: var(--jm-fg-2); --bone-faint: var(--jm-fg-4); --signal: var(--jm-accent); --signal-hot: var(--jm-accent-hi); --alarm: var(--jm-danger); --steel: var(--jm-fg-3);
  --f-display: var(--jm-f-ui); --f-label: var(--jm-f-ui); --f-mono: var(--jm-f-ui); --shadow: var(--jm-shadow);
  --jm-c-obj: var(--jm-accent); --jm-c-pick: var(--jm-ok); --jm-c-enemy: var(--jm-danger); --jm-c-mate: var(--jm-ally); --jm-c-text: var(--jm-fg); --jm-c-dim: var(--jm-fg-2);
  --jm-t-xs: calc(11 * var(--jm-u)); --jm-t-s: calc(12 * var(--jm-u)); --jm-t-m: calc(14 * var(--jm-u)); --jm-t-l: calc(17 * var(--jm-u)); --jm-t-xl: calc(30 * var(--jm-u)); --jm-t-xxl: calc(58 * var(--jm-u));
  --gl: var(--jm-edge-x); --gr: var(--jm-edge-x);
}
.is-touch #ui { --gl: max(16px, env(safe-area-inset-left, 0px)); --gr: max(16px, env(safe-area-inset-right, 0px)); --jm-t-xs: calc(10 * var(--jm-u)); --jm-t-s: calc(11 * var(--jm-u)); --jm-t-m: calc(13 * var(--jm-u)); --jm-t-l: calc(15 * var(--jm-u)); }
/* 界面不透明度：用 filter，不碰各块自己用来淡入淡出的 opacity；准星、命中、受伤方向不跟着淡（看不清会死人） */
#ui[data-hud-dim="1"] .hud > :not(.h-cross):not(.h-hit):not(.h-arcs):not(.h-prompt) { filter: opacity(var(--jm-hud-alpha)); }

/* ---- 弹药：大数字 + 小备弹，枪名是一行小字；一排细格 ---- */
.h-ammo { bottom: var(--jm-edge-b); }
.h-ammo-n { font: 600 var(--jm-t-xxl)/.78 var(--jm-f-num) !important; letter-spacing: 0; font-variant-numeric: tabular-nums; }
.h-ammo-r { font: 500 calc(22 * var(--jm-u))/1 var(--jm-f-num) !important; color: var(--jm-fg-2); padding-bottom: 0; }
.h-ammo-r::before { content: ''; display: inline-block; width: 1px; height: .85em; margin-right: calc(8 * var(--jm-u)); background: var(--jm-fg-4); vertical-align: -.06em; }
.h-ammo.low .h-ammo-n { color: var(--jm-danger); }
.h-pips { gap: 2px; margin: calc(10 * var(--jm-u)) 0 calc(8 * var(--jm-u)) !important; }
.h-pips i { width: 2px; height: calc(7 * var(--jm-u)) !important; box-shadow: none; opacity: .85; }
.h-pips i.off { opacity: 1; }
.h-ammo.low .h-pips i:not(.off) { background: var(--jm-danger); }
.h-wname { font: 600 var(--jm-t-s)/1 var(--jm-f-ui) !important; letter-spacing: .1em; margin-right: -.1em; color: var(--jm-fg-2); }
.h-cue { border: 0 !important; border-radius: 0; padding: 0 0 0 10px !important; background: none !important; color: var(--jm-fg); font: 600 var(--jm-t-s)/1.4 var(--jm-f-ui) !important; }
.h-cue::before { content: ''; position: absolute; left: 0; top: .2em; bottom: .2em; width: 2px; background: currentColor; }
.jm-inf .h-ammo-r::after { content: '∞'; font: 500 calc(22 * var(--jm-u))/1 var(--jm-f-ui); color: var(--jm-fg-2); }
.jm-firemode { border: 0; border-radius: 0; background: none; padding: 0; color: var(--jm-fg-2); font: 600 var(--jm-t-s)/1.4 var(--jm-f-ui); letter-spacing: .1em; }
.jm-firemode.on { border: 0; background: none; color: var(--jm-fg); }
.jm-firemode::before { background: none; border: 1px solid var(--jm-fg-3); border-radius: 3px; color: var(--jm-fg); font: 600 .9em/1.4 var(--jm-f-num); padding: 0 .4em; }
.jm-perk-hint { background: none; text-shadow: var(--jm-shadow); font: 600 var(--jm-t-m)/1.4 var(--jm-f-ui); letter-spacing: .06em; color: var(--jm-fg); }
.jm-perk-hint kbd { border: 1px solid var(--jm-fg-3); background: rgba(9, 11, 13, .55); color: var(--jm-fg); font-family: var(--jm-f-num); }

/* ---- 血量 ---- */
.h-health { bottom: var(--jm-edge-b); }
.h-health .h-k { font: 600 var(--jm-t-xs)/1 var(--jm-f-ui); letter-spacing: .1em; color: var(--jm-fg-2); }
.h-hp-n { font: 600 calc(38 * var(--jm-u))/.8 var(--jm-f-num); min-width: 1.35em; }
.h-hp-bar { gap: 2px; padding-bottom: 1px; }
.h-hp-bar i { width: calc(14 * var(--jm-u)); height: calc(4 * var(--jm-u)); box-shadow: none; }
.h-hp-bar i.off { background: var(--jm-fg-4); box-shadow: none; }

/* ---- 治疗、路障、手雷：图标 + 数量，没有的压暗 ---- */
.jm-heal { left: var(--gl); bottom: calc(var(--jm-edge-b) + 60 * var(--jm-u)); font: 500 var(--jm-t-s)/1.4 var(--jm-f-ui); letter-spacing: .04em; color: var(--jm-fg-2); text-shadow: var(--jm-shadow); }
.jm-heal > span:first-child { display: flex; align-items: center; gap: calc(16 * var(--jm-u)); }
.jm-heal em { display: inline-flex; align-items: center; gap: .4em; font-style: normal; }
.jm-heal em.none { opacity: .45; }
.jm-heal .jm-ico, .jm-walls .jm-ico { width: 1.5em; height: 1.5em; color: var(--jm-fg); vertical-align: -.4em; }
.jm-heal b, .jm-walls b { color: var(--jm-fg); font: 600 1.35em/1 var(--jm-f-ui); margin: 0; }
.jm-heal i { display: inline-flex; align-items: center; gap: .4em; opacity: 1; color: var(--jm-fg-2); }
.jm-heal .bar { width: calc(170 * var(--jm-u)); height: 3px; border-radius: 0; background: var(--jm-fg-4); }
.jm-heal .bar u { background: var(--jm-fg); }
.jm-walls { left: var(--gl); bottom: calc(var(--jm-edge-b) + 94 * var(--jm-u)); font: 500 var(--jm-t-s)/1.4 var(--jm-f-ui); letter-spacing: .04em; color: var(--jm-fg-2); text-shadow: var(--jm-shadow); }
.jm-walls .jm-ico { margin-right: .4em; }
.jm-walls b { margin: 0 .7em 0 .4em; } .jm-walls .jm-kc { margin-right: .4em; }
.jm-nade-hud { right: var(--gr); bottom: calc(var(--jm-edge-b) + 116 * var(--jm-u)); font: 500 var(--jm-t-s)/1 var(--jm-f-ui); letter-spacing: .08em; color: var(--jm-fg-2); text-shadow: var(--jm-shadow); }

/* ---- 队友 ---- */
.jm-squad { gap: calc(6 * var(--jm-u)) !important; color: var(--jm-fg-2); letter-spacing: .02em; text-shadow: var(--jm-shadow); font: 500 var(--jm-t-s)/1 var(--jm-f-ui) !important; }
.jm-squad .m { grid-template-columns: calc(44 * var(--jm-u)) calc(72 * var(--jm-u)) auto !important; }
.jm-squad .m i { height: 3px !important; border-radius: 0; background: var(--jm-fg-4); }
.jm-squad .m i b { background: var(--jm-ally); }
.jm-squad .m.hurt i b { background: var(--jm-fg); }
.jm-squad .m.down i b { background: var(--jm-danger); }
.jm-squad .m.down { color: var(--jm-danger); }

/* ---- 准星、命中、受伤方向 ---- */
.h-cross i { box-shadow: 0 0 2px rgba(0, 0, 0, .75); }
.h-cross .c-t, .h-cross .c-b { width: 2px; height: 8px; } .h-cross .c-l, .h-cross .c-r { width: 8px; height: 2px; }
.h-hit i { box-shadow: 0 0 2px rgba(0, 0, 0, .6); }
.h-hit.weak i { background: var(--jm-accent-hi); }
.h-arc path { stroke-width: 3; }

/* ---- 击杀、得分、连杀 ---- */
.h-fl { font: 500 var(--jm-t-m)/1.6 var(--jm-f-ui) !important; letter-spacing: .04em; color: var(--jm-fg-3); }
.h-fl em { color: var(--jm-accent-hi); }
.jm-score-total { right: var(--gr); top: var(--jm-edge-y); font: 600 var(--jm-t-l)/1 var(--jm-f-ui); letter-spacing: .06em; color: var(--jm-fg-2); text-shadow: var(--jm-shadow); }
.jm-score-pop { font: 600 var(--jm-t-l)/1.2 var(--jm-f-ui); color: var(--jm-fg); text-shadow: var(--jm-shadow); }
.jm-score-banner { top: calc(96 * var(--jm-u) + var(--sat, 0px)); padding: 10px 56px; background: var(--jm-scrim); border: 0; }
.jm-score-banner b { font: 600 var(--jm-fs-xl)/1.2 var(--jm-f-ui); letter-spacing: .06em; color: var(--jm-fg); }
.jm-score-banner span { font: 500 var(--jm-t-m)/1.5 var(--jm-f-ui); color: var(--jm-fg-2); }

/* ---- 巨尸血条、载具血条、机枪条、炸楼、拆弹倒计时 ---- */
.jm-boss { font: 600 var(--jm-t-l)/1 var(--jm-f-ui); letter-spacing: .3em; color: var(--jm-fg); text-shadow: var(--jm-shadow); }
.jm-boss span { margin-right: -.3em; }
.jm-boss i { height: 5px; border: 0; background: var(--jm-fg-4); }
.jm-boss i b { background: var(--jm-danger); }
.jm-vhp, .jm-doorgun { border-radius: 0; background: var(--jm-scrim); padding: 10px 40px; color: var(--jm-fg); font: 600 var(--jm-t-m)/1 var(--jm-f-ui); text-shadow: var(--jm-shadow); }
.jm-vhp i, .jm-doorgun i { height: 4px; border-radius: 0; background: var(--jm-fg-4); }
.jm-vhp em { background: var(--jm-fg); } .jm-vhp.mid em { background: var(--jm-accent-hi); } .jm-vhp.low em { background: var(--jm-danger); } .jm-vhp.low { color: var(--jm-danger); }
.jm-vhp.hit { background: radial-gradient(closest-side, var(--jm-danger), rgba(229, 72, 58, 0)); }
.jm-doorgun .inf, .jm-doorgun .st { color: var(--jm-fg-2); }
.jm-doorgun em { background: linear-gradient(90deg, var(--jm-fg-2), var(--jm-danger)); } .jm-doorgun.hot em { background: var(--jm-danger); } .jm-doorgun.hot .st { color: var(--jm-danger); }
.jm-demo { border: 0; background: var(--jm-scrim); padding: 14px 60px; color: var(--jm-fg); font: 600 var(--jm-t-l)/1.35 var(--jm-f-ui); text-shadow: var(--jm-shadow); }
.jm-demo b { color: var(--jm-accent-hi); }
.jm-demo-btn { border-color: var(--jm-danger); background: rgba(120, 28, 20, .82); color: var(--jm-fg); }
.jm-bomb-clock { border: 0; background: var(--jm-scrim); padding: 8px 48px; color: var(--jm-fg); font: 600 var(--jm-fs-xl)/1 var(--jm-f-num); letter-spacing: .04em; text-shadow: var(--jm-shadow); }
.jm-bomb-clock.hurry { background: var(--jm-scrim); color: var(--jm-danger); font-size: calc(32 * var(--jm-u)); }

/* ---- 手机横屏：弹药、血量在切枪条两边，数字收小 ---- */
.is-touch .h-ammo-r, .is-touch .jm-inf .h-ammo-r::after { font-size: var(--jm-t-l) !important; }
.is-touch .h-ammo-r::before { margin-right: calc(5 * var(--jm-u)); }
.is-touch .h-hp-n { font-size: calc(26 * var(--jm-u)); } .is-touch .h-hp-bar i { width: calc(8 * var(--jm-u)); height: 3px; }
.is-touch .jm-score-total { right: calc(var(--gr) + 50px); top: calc(20px + var(--sat, 0px)); font-size: var(--jm-t-m); }
.is-touch .jm-squad .m { grid-template-columns: calc(38 * var(--jm-u)) calc(48 * var(--jm-u)) auto !important; }
`;
