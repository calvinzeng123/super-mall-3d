// 进游戏加载：下载卡住要自己重来、手机小包、并行预下载、联机走同域名（朋友用 iPhone 打不开联机、停在「加载石材……」那次修的）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fetchBinary, preloadBinary } from '../src/render/fetch-binary.js';
import { downloadGame, watchStall } from '../src/title/download.js';
import { MEMORY_PROFILES } from '../src/render/device.js';
import { surfacePackFor } from '../src/render/pbr.js';
import { serverUrls, COOP_SERVER } from '../src/jimao/coop/net.js';
import { probeAnyServer } from '../src/title/route.js';
import worker from '../cloud/pages/_worker.js';

const quick = { wait: async () => {}, stall: 3, tick: 5 };
const never = () => new Promise(() => {});

test('连上了一直没回音：掐掉重来，第二次成功', async () => {
  let n = 0; const signals = [];
  const out = await fetchBinary('/a', { ...quick, fetchImpl: (_u, o) => { signals.push(o.signal); return ++n === 1 ? never() : Promise.resolve(new Response(new Uint8Array([7]))); } });
  assert.deepEqual([...new Uint8Array(out)], [7]); assert.equal(n, 2); assert.equal(signals[0].aborted, true);
});

test('下到一半不动了：也重来；一直不通就报错，不会永远等着', async () => {
  let n = 0;
  const half = () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1, 2])); } }));
  await assert.rejects(fetchBinary('/b', { ...quick, label: '贴图', fetchImpl: async () => { n++; return half(); } }), /贴图下载失败：网络连接中断（已尝试 3 次）/);
  assert.equal(n, 3);
});

test('慢但一直有数据：不算卡住', async () => {
  let i = 0;
  const slow = new Response(new ReadableStream({ async pull(c) { await new Promise((r) => setTimeout(r, 8)); if (++i > 8) c.close(); else c.enqueue(new Uint8Array([i])); } }));
  let calls = 0; const seen = [];
  const out = await fetchBinary('/c', { ...quick, stall: 6, fetchImpl: async () => { calls++; return slow; }, onBytes: (n) => seen.push(n) });
  assert.equal(out.byteLength, 8); assert.equal(calls, 1); assert.equal(seen.at(-1), 8);
});

test('提前下载：第一次来要直接拿走；提前那次失败了就重新下', async () => {
  let n = 0; const ok = async () => { n++; return new Response(new Uint8Array([n])); };
  preloadBinary('/d', { ...quick, fetchImpl: ok }); preloadBinary('/d', { ...quick, fetchImpl: ok });
  assert.deepEqual([...new Uint8Array(await fetchBinary('/d', { ...quick, fetchImpl: ok }))], [1]); assert.equal(n, 1);
  preloadBinary('/e', { ...quick, fetchImpl: async () => { throw new TypeError('x'); } });
  assert.deepEqual([...new Uint8Array(await fetchBinary('/e', { ...quick, fetchImpl: ok }))], [2]);
});

test('预下载清单：脚本和这个内存档位的包一起下；脚本到了就能进；没有清单不拦着', async () => {
  const files = { scripts: [['s1', 10], ['s2', 30]], packs: { compact: [['p.bin', 40], ['q.bin.gz', 20]], full: [['big', 900]] } };
  const got = [], kept = [], lines = [];
  const load = (list) => (u, o) => { list.push(u); o.onBytes(1e9); return Promise.resolve(); };
  await downloadGame({ files, profile: 'compact', gz: true, get: load(got), keep: load(kept), onProgress: (_l, p) => lines.push(p) }).scripts;
  assert.deepEqual(got, ['s1', 's2']); assert.deepEqual(kept, ['p.bin', 'q.bin.gz']); assert.equal(lines.at(-1), 1);
  kept.length = 0; downloadGame({ files, profile: 'compact', gz: false, get: load(got), keep: load(kept) });
  assert.deepEqual(kept, ['p.bin'], '解不开 gzip 的浏览器不下压缩包');
  await downloadGame({ files: null }).scripts;
});

test('盯进度：没动静才提示，又动了就收起', () => {
  let tick; const log = [];
  const w = watchStall((on) => log.push(on), { seconds: 3, every: (f) => { tick = f; return 1; }, clear() {} });
  tick(); tick(); w.beat(); tick(); tick(); assert.deepEqual(log, []);
  tick(); tick(); assert.deepEqual(log, [true]); w.beat(); assert.deepEqual(log, [true, false]); w.stop();
});

test('手机小包没过期：源文件没变、每张图每个模型都在、包和清单对得上', () => {
  const man = JSON.parse(readFileSync('assets/mobile/manifest.json', 'utf8')), sha = (b) => createHash('sha256').update(b).digest('hex');
  for (const p of Object.values(man)) assert.equal(sha(readFileSync(`assets/mobile/${p.file}`)), p.sha256, p.file);
  const assets = ['assets/textures/manifest.json', 'assets/textures/scans/manifest.json'].flatMap((f) => JSON.parse(readFileSync(f, 'utf8')).assets);
  for (const [key, only] of [['surfaces256', 'color'], ['surfaces512', null]]) {
    const src = createHash('sha256'); let n = 0;
    for (const a of assets) for (const [kind, m] of Object.entries(a.maps)) { if (only && kind !== only) continue; n++; src.update(readFileSync(m.path)); assert.ok(man[key].index[`${a.id}/${kind}`], `${a.id}/${kind}`); }
    assert.equal(src.digest('hex'), man[key].source, '贴图改过：重跑 scripts/mobile/pack.py'); assert.equal(Object.keys(man[key].index).length, n);
  }
  const src = createHash('sha256'), props = JSON.parse(readFileSync('assets/models/props/manifest.json', 'utf8')).props;
  for (const p of props) { assert.equal(man.propsCompact.index[p.id].length, 4); for (const f of [`${p.id}.glb`, `${p.id}.lod1.glb`]) src.update(readFileSync(`assets/models/props/${f}`)); }
  assert.equal(src.digest('hex'), man.propsCompact.source, '小模型改过：重跑 scripts/mobile/pack.py');
  assert.ok(man.surfaces256.bytes + man.propsCompact.bytes < 2e6, '手机默认档等的数据不超过 2 MB');
});

test('哪个档位用哪个包', () => {
  const packs = { color256: 'a', all512: 'b' }, P = MEMORY_PROFILES;
  assert.equal(surfacePackFor(P.compact, packs), 'a'); assert.equal(surfacePackFor(P.standard, packs), 'b');
  assert.equal(surfacePackFor(P.rich, packs), null); assert.equal(surfacePackFor(P.full, packs), null); assert.equal(surfacePackFor(P.compact, null), null);
});

test('联机：正式站先走同一个域名，连不上换 workers.dev；指定了服务器就只连那一个', async () => {
  const loc = (hostname) => ({ hostname });
  assert.deepEqual(serverUrls({ loc: loc('yunlan-mall.pages.dev') }), ['wss://yunlan-mall.pages.dev/mp', COOP_SERVER.url]);
  assert.deepEqual(serverUrls({ loc: loc('abc.yunlan-mall.pages.dev') })[0], 'wss://abc.yunlan-mall.pages.dev/mp');
  assert.deepEqual(serverUrls({ loc: loc('evil-yunlan-mall.pages.dev') }), [COOP_SERVER.url]);
  assert.deepEqual(serverUrls({ loc: loc('localhost') }), [COOP_SERVER.dev]);
  assert.deepEqual(serverUrls({ params: { mp: 'wss://x.y' }, loc: loc('yunlan-mall.pages.dev') }), ['wss://x.y']);
  assert.equal(await probeAnyServer(['a', 'b'], async (u) => u === 'b'), true); assert.equal(await probeAnyServer(['a'], async () => false), false);
});

test('网站上的转发：/mp/ 去掉前缀交给房间服务器，别的还是静态文件', async () => {
  const seen = []; const env = { ROOMS: { fetch: async (r) => { seen.push([new URL(r.url).pathname + new URL(r.url).search, r.headers.get('origin')]); return new Response('ok'); } }, ASSETS: { fetch: async () => new Response('page') } };
  const req = (p) => new Request(`https://yunlan-mall.pages.dev${p}`, { headers: { origin: 'https://yunlan-mall.pages.dev' } });
  assert.equal(await (await worker.fetch(req('/mp/room/1234?want=join'), env)).text(), 'ok');
  assert.deepEqual(seen, [['/room/1234?want=join', 'https://yunlan-mall.pages.dev']]);
  assert.equal(await (await worker.fetch(req('/'), env)).text(), 'page'); assert.equal((await worker.fetch(req('/mp/health'), {})).status, 503);
});
