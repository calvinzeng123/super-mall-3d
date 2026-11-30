// 游戏界面（HUD / 菜单）的数字和拉丁字母字体：Barlow Condensed 三个字重（500 / 600 / 700），OFL 1.1。
// 源文件 assets/fonts/BarlowCondensed-*-latin.woff2（fontsource 5.3.0 的 latin 子集），再用 fonttools 收成只剩 ASCII 和几个符号，
// 每个字重约 12 KB，base64 进 src/jimao/ui/hud-font.js（单文件版 mall.html 也能用，不多一次请求）。
// 用法：node scripts/jimao/bake-hud-font.mjs   （要 python3 + fonttools + brotli）
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const WEIGHTS = { 500: 'Medium', 600: 'SemiBold', 700: 'Bold' };
// ASCII + 度 / 间隔点 / 乘号 / 连接号 / 破折号 / 圆点 / 省略号 / 四个箭头 / 除号斜线
const UNICODES = 'U+0020-007E,U+00B0,U+00B7,U+00D7,U+2013,U+2014,U+2022,U+2026,U+2190-2193,U+2215';
const dir = mkdtempSync(join(tmpdir(), 'hudfont-'));
const faces = {};
try {
  for (const [w, name] of Object.entries(WEIGHTS)) {
    const out = join(dir, `${w}.woff2`);
    execFileSync('python3', ['-I', '-m', 'fontTools.subset', `assets/fonts/BarlowCondensed-${name}-latin.woff2`, `--unicodes=${UNICODES}`,
      '--layout-features=kern,tnum,lnum,case', '--flavor=woff2', `--output-file=${out}`], { stdio: ['ignore', 'ignore', 'inherit'] });
    faces[w] = readFileSync(out).toString('base64');
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
const body = Object.entries(faces).map(([w, b64]) => `  ${w}: '${b64}',`).join('\n');
writeFileSync('src/jimao/ui/hud-font.js', `// 由 scripts/jimao/bake-hud-font.mjs 生成，不要手改。Barlow Condensed（Copyright 2017 The Barlow Project Authors，SIL OFL 1.1，assets/fonts/OFL-BarlowCondensed.txt）。
/** 字重 → woff2 的 base64（只有 ASCII 和几个符号） */
export const HUD_FONT_WOFF2 = Object.freeze({
${body}
});
`);
console.log('hud-font.js', Object.entries(faces).map(([w, b]) => `${w}:${Math.round(b.length / 1024)}KB`).join(' '));
