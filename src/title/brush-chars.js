// 毛笔字体（TitleBrush）是按 src/title/ 里出现过的字做的子集（scripts/title/bake.mjs 的 collectChars：只收字符串里的字）。
// 游戏里别的页面也用这套字体写大标题；它们的字不在首页代码里，就在这里列一遍，烘字体时一起收进去——不然标题里一半毛笔字、一半黑体。
// 这个文件不用被谁引用：bake.mjs 扫的是整个目录。改了以后跑一遍 node scripts/title/bake.mjs（打包时也会自动重烘）。

/** 通关转盘和技能（src/jimao/perk-wheel.js、perk-run.js）：「技能转盘」、盘心的「技」、七个技能的名字 */
export const PERK_BRUSH_CHARS = '技能转盘' + '快速射击' + '快手换弹' + '三连发' + '榴弹无限' + '榴弹三连发' + '手持机枪' + '弹药无限';
