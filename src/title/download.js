// 进游戏前把要用的东西一次并行下好：游戏脚本 + 手机贴图 / 模型小包。
// 以前是一环套一环：首页脚本 → runtime.js → 贴图 → 模型 → 搭完园区才去下关卡脚本；手机网络一来一回几百毫秒，还有任何一个卡住就整个卡住。
// 清单由线上构建写进页面（scripts/build-netlify.mjs 的 <script id="game-files">）：{ scripts: [[地址, 字节]], packs: { 内存档位: [[地址, 字节]] } }。
// 脚本下完只进 HTTP 缓存，随后 import() 直接读缓存；数据包留给 fetchBinary 第一次来拿（preloadBinary）。
import { fetchBinary, preloadBinary, canGunzip } from '../render/fetch-binary.js';
import { expectedGameProfile } from '../render/device.js';

export function gameFiles(doc = globalThis.document) {
  try { return JSON.parse(doc.getElementById('game-files')?.textContent || 'null'); } catch { return null; }
}

const MB = (n) => (n / 1048576).toFixed(1);

/**
 * 开始下载。返回 { scripts: Promise（脚本全到了；有一个重试几次还是下不来就 reject） }；没有清单（本地开发、单文件版）scripts 立刻完成。
 * onProgress(文字, 0..1)：按字节算。packs：要不要带数据包（只有丧尸围城 / 零点突围用这些）。
 */
export function downloadGame({ files = gameFiles(), profile = expectedGameProfile(), packs = true, onProgress = () => {}, get = fetchBinary, keep = preloadBinary, gz = canGunzip() } = {}) {
  if (!files?.scripts) return { scripts: Promise.resolve() };
  const data = packs ? (files.packs?.[profile] || []).filter(([u]) => gz || !/\.gz$/.test(u)) : [];
  const got = new Map(), all = [...files.scripts, ...data].reduce((s, f) => s + f[1], 0);
  const report = (url, n) => { got.set(url, n); let sum = 0; for (const v of got.values()) sum += v; onProgress(`正在下载游戏 ${MB(Math.min(sum, all))} / ${MB(all)} MB`, Math.min(1, sum / all)); };
  const run = (fn, list, label) => list.map(([url, size]) => fn(url, { label, onBytes: (n) => report(url, Math.min(n, size)) }));
  const scripts = Promise.all(run(get, files.scripts, '游戏程序')).then(() => {});
  run(keep, data, '贴图和模型');
  return { scripts };
}

/** 盯着进度：连着 seconds 秒（按主线程空闲的秒数算，搭场景忙的时候不算）没有任何动静就喊一声 onStall。beat() 有动静，stop() 不盯了 */
export function watchStall(onStall, { seconds = 30, every = globalThis.setInterval, clear = globalThis.clearInterval } = {}) {
  let n = 0, on = false;
  const timer = every(() => { if (++n >= seconds && !on) { on = true; onStall(true); } }, 1000);
  timer?.unref?.(); // node 测试里别拖着进程不退
  return { beat() { n = 0; if (on) { on = false; onStall(false); } }, stop() { clear(timer); if (on) { on = false; onStall(false); } } };
}
