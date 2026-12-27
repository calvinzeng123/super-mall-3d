const RETRY_DELAYS = [500, 1000];
const TRANSIENT_HTTP = new Set([408, 429, 500, 502, 503, 504]);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** 一个字节都没来、连着数到这么多秒：当这次下载卡死了，掐掉重来。按「每秒数一下」数：主线程忙着搭场景的那十几秒只算一下，不会误判 */
export const STALL_SECONDS = 12;

// 提前下载好的（进游戏前就开始并行下，见 title/download.js）：第一次有人要这个地址就直接拿走，拿走就不留在内存里
const early = new Map();
/** 提前开始下载；同一个地址只下一次。返回这次下载的 Promise（失败也不抛到外面，真要用的时候会重新下） */
export function preloadBinary(url, options) {
  if (!early.has(url)) { const job = fetchBinary(url, options); job.catch(() => {}); early.set(url, job); }
  return early.get(url);
}

/** 读完一个响应；onBytes(已收到多少字节) 每来一段调一次。没有流可读的环境（老浏览器、测试）整段读 */
async function readBody(response, onBytes) {
  const reader = response.body?.getReader?.();
  if (!reader) { const all = await response.arrayBuffer(); onBytes(all.byteLength); return all; }
  const parts = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); size += value.byteLength; onBytes(size);
  }
  const all = new Uint8Array(size); let at = 0;
  for (const part of parts) { all.set(part, at); at += part.byteLength; }
  return all.buffer;
}

/** Retry the complete download, including interrupted response bodies and
 * downloads that silently stall (no bytes for `stall` seconds). Parsing
 * and asset validation stay with the caller; corrupt models are not retried. */
export async function fetchBinary(url, { label = '模型', fetchImpl = globalThis.fetch, wait = sleep, stall = STALL_SECONDS, tick = 1000, onBytes = () => {} } = {}) {
  const ready = early.get(url);
  if (ready) {
    early.delete(url);
    try { return await ready; } catch { /* 提前下的那次没成：下面重新来 */ }
  }
  for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
    let status, timer, stalled = false, idle = 0;
    const control = typeof AbortController === 'function' ? new AbortController() : null;
    const stuck = new Promise((_, reject) => {
      timer = setInterval(() => { if (++idle < stall) return; stalled = true; clearInterval(timer); reject(new Error('stalled')); control?.abort(); }, tick);
    });
    try {
      return await Promise.race([stuck, (async () => {
        const response = await fetchImpl(url, { signal: control?.signal });
        idle = 0;
        if (!response.ok) {
          status = response.status;
          // Release an HTTP error response before opening another connection.
          await response.body?.cancel().catch(() => {});
          throw new Error(`HTTP ${status}`);
        }
        return readBody(response, (n) => { if (stalled) return; idle = 0; onBytes(n); });
      })()]);
    } catch (cause) {
      const canceled = !stalled && cause?.name === 'AbortError';
      const retryable = !canceled && (status === undefined || TRANSIENT_HTTP.has(status));
      if (!retryable || attempt === RETRY_DELAYS.length) {
        const reason = status === undefined ? canceled ? '下载已取消' : '网络连接中断' : `HTTP ${status}`;
        const attempts = attempt ? `（已尝试 ${attempt + 1} 次）` : '';
        throw new Error(`${label}下载失败：${reason}${attempts}，请检查网络后刷新重试。`, { cause });
      }
      onBytes(0);
    } finally { clearInterval(timer); }
    await wait(RETRY_DELAYS[attempt]);
  }
}

/** 解开 gzip；浏览器没有 DecompressionStream（iOS 16.4 以前）时返回 null，调用的地方换没压过的那份 */
export const canGunzip = () => typeof DecompressionStream === 'function';
export const gunzip = (buffer) => new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
