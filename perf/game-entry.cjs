// 量「从主菜单进游戏」：入场用了多久、主线程卡了多久、内存涨到多少。
//   node perf/game-entry.cjs [--entry=siege|zero] [--tier=auto|low|balanced|high|ultra] [--device=phone|desktop]
//                            [--play=20] [--profile] [--out=<目录>]
//                            [--heap]（抽样堆分配）[--draw[=层数]]（每个物体画了几次）[--tree]（场景树按分组的顶点量）[--keys]（着色器程序的键）
//                            [--dump]（Chrome 自己的内存分账：app-built、playing 两个时刻各进程按 v8 / blink_gc / malloc / canvas / gpu…… 分）
//                            [--exp=<文件.js>]（开打以后在页面里跑一段 async 函数体，返回值记进 summary.exp）
// 先 `npm run build:netlify`，量的是 dist/netlify（线上那一包）。一次只开一个浏览器（机器是共用的）。
// 内存三个口径：
//   进程：页面进程（renderer）和显卡进程（gpu-process，软件渲染时贴图和顶点缓冲都在它的内存里）的 PSS，/proc/<pid>/smaps_rollup；
//         入场过程中每 250 毫秒取一次，记峰值——手机上被系统杀掉看的就是峰值。
//   显卡：WebGL2 的 bufferData / texImage / texStorage / renderbufferStorage 挂钩子累加（perf/measure.cjs 同一套）。
//   JS 堆：performance.memory（--enable-precise-memory-info）。
// 卡顿：longtask（> 50 ms 的主线程任务）；软件渲染一帧本来就要几百毫秒，只看相对变化，别当真机数字。
const { chromium, devices } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const ROOT = path.resolve(__dirname, '../dist/netlify');
const ENTRY = args.entry || 'siege';
const TIER = args.tier || 'auto';
const DEVICE = args.device || 'phone';
const PLAY = Number(args.play ?? 20);
const OUT = args.out || null;
const TAG = `--gameentry-${process.pid}-${Date.now()}`;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.css': 'text/css', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml' };
const served = { bytes: 0, files: 0, list: [] };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end(); }
  const size = fs.statSync(f).size; served.bytes += size; served.files++; served.list.push([p, size, Date.now()]);
  res.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream');
  fs.createReadStream(f).pipe(res);
});

// ---- 进程内存（PSS，KB）
function procs() {
  const all = [];
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = fs.readFileSync(`/proc/${d}/stat`, 'utf8'); const ppid = +stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1];
      all.push({ pid: +d, ppid, cmd: fs.readFileSync(`/proc/${d}/cmdline`, 'utf8').replace(/\0/g, ' ') });
    } catch { /* 进程刚退出 */ }
  }
  const root = all.find((p) => p.cmd.includes(TAG) && !/--type=/.test(p.cmd));
  if (!root) return [];
  const out = [root], seen = new Set([root.pid]);
  for (let i = 0; i < out.length; i++) for (const p of all) if (p.ppid === out[i].pid && !seen.has(p.pid)) { seen.add(p.pid); out.push(p); }
  return out;
}
function pss(pid) { try { const m = fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+) kB/m); return m ? +m[1] : 0; } catch { return 0; } }
function sample() {
  let renderer = 0, gpu = 0, other = 0;
  for (const p of procs()) { const k = pss(p.pid); if (/--type=renderer/.test(p.cmd)) renderer += k; else if (/--type=gpu-process/.test(p.cmd)) gpu += k; else other += k; }
  return { renderer, gpu, other, total: renderer + gpu + other };
}

// ---- 页面里：WebGL 分配挂钩、longtask、加载进度
function pageHooks() {
  const P = WebGL2RenderingContext.prototype;
  const M = window.__glmem = { buf: new Map(), tex: new Map(), rt: new Set(), rb: new Map() };
  const per = new WeakMap();
  const S = (gl) => { let s = per.get(gl); if (!s) per.set(gl, s = { b: {}, unit: 0x84C0, t: {}, rb: null }); return s; };
  const wrap = (name, fn) => { const o = P[name]; if (!o) return; P[name] = function (...a) { fn.call(this, a); return o.apply(this, a); }; };
  const BPP = { 0x8058: 4, 0x8C43: 4, 0x8051: 3, 0x8C41: 3, 0x8229: 1, 0x822B: 2, 0x881A: 8, 0x8814: 16, 0x822D: 2, 0x822F: 4, 0x8815: 12, 0x881B: 6,
    0x8C3A: 4, 0x81A6: 4, 0x88F0: 4, 0x8CAC: 4, 0x81A5: 2, 0x1908: 4, 0x1907: 3, 0x1909: 1, 0x190A: 2, 0x1906: 1 };
  const bpp = (f) => BPP[f] || 4;
  const CUBE = 0x8513;
  const texOf = (gl, target) => { const s = S(gl); const t = target >= 0x8515 && target <= 0x851A ? CUBE : target; return s.t[s.unit]?.[t]; };
  const rec = (tex) => { let r = M.tex.get(tex); if (!r) M.tex.set(tex, r = { storage: 0, levels: new Map(), mip: false }); return r; };
  wrap('bindBuffer', function ([t, b]) { S(this).b[t] = b; });
  wrap('bufferData', function ([t, d]) { const b = S(this).b[t]; if (b) M.buf.set(b, typeof d === 'number' ? d : (d?.byteLength || 0)); });
  wrap('deleteBuffer', function ([b]) { M.buf.delete(b); });
  wrap('activeTexture', function ([u]) { S(this).unit = u; });
  wrap('bindTexture', function ([t, x]) { const s = S(this); (s.t[s.unit] ||= {})[t] = x; });
  wrap('texStorage2D', function ([t, levels, f, w, h]) { const tex = texOf(this, t); if (!tex) return; let n = 0; for (let l = 0; l < levels; l++) n += Math.max(1, w >> l) * Math.max(1, h >> l) * bpp(f); rec(tex).storage = n * (t === CUBE ? 6 : 1); });
  wrap('texStorage3D', function ([t, levels, f, w, h, d]) { const tex = texOf(this, t); if (!tex) return; let n = 0; for (let l = 0; l < levels; l++) n += Math.max(1, w >> l) * Math.max(1, h >> l) * bpp(f); rec(tex).storage = n * d; });
  wrap('texImage2D', function (a) {
    const [t, level, f] = a, tex = texOf(this, t); if (!tex) return; let w, h;
    if (a.length >= 8) { w = a[3]; h = a[4]; } else { const s = a[5]; w = s?.videoWidth || s?.naturalWidth || s?.width || 0; h = s?.videoHeight || s?.naturalHeight || s?.height || 0; }
    rec(tex).levels.set(`${t}/${level}`, w * h * bpp(f));
  });
  wrap('texImage3D', function (a) { const [t, level, f, w, h, d] = a, tex = texOf(this, t); if (tex) rec(tex).levels.set(`${t}/${level}`, w * h * d * bpp(f)); });
  wrap('compressedTexImage2D', function (a) { const tex = texOf(this, a[0]); if (tex) rec(tex).levels.set(`${a[0]}/${a[1]}`, a[6]?.byteLength || 0); });
  wrap('generateMipmap', function ([t]) { const tex = texOf(this, t); if (tex) rec(tex).mip = true; });
  wrap('deleteTexture', function ([x]) { M.tex.delete(x); M.rt.delete(x); });
  wrap('framebufferTexture2D', function ([, , , tex]) { if (tex) M.rt.add(tex); });
  wrap('bindRenderbuffer', function ([, rb]) { S(this).rb = rb; });
  wrap('renderbufferStorage', function ([, f, w, h]) { const rb = S(this).rb; if (rb) M.rb.set(rb, w * h * bpp(f)); });
  wrap('renderbufferStorageMultisample', function ([, n, f, w, h]) { const rb = S(this).rb; if (rb) M.rb.set(rb, w * h * bpp(f) * Math.max(1, n)); });
  wrap('deleteRenderbuffer', function ([rb]) { M.rb.delete(rb); });
  let programs = 0; wrap('linkProgram', function () { programs++; });
  window.__glmemStats = () => {
    let buf = 0, tex = 0, rt = 0, rb = 0, ntex = 0, nbuf = 0;
    for (const n of M.buf.values()) { buf += n; nbuf++; }
    for (const [x, r] of M.tex) { let lv = 0; for (const n of r.levels.values()) lv += n; const n = r.storage || (r.mip ? lv * 4 / 3 : lv); if (M.rt.has(x)) rt += n; else { tex += n; ntex++; } }
    for (const n of M.rb.values()) rb += n;
    return { buffers: buf, nbuf, textures: tex, ntex, targets: rt + rb, linked: programs };
  };
  window.__longtasks = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__longtasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch { /* 没有 longtask */ }
  window.__phases = [];
  const hook = () => window.__title?.then?.((h) => {
    const m = h?.menu; if (!m || m.__hooked) return; m.__hooked = true;
    const o = m.setLoading.bind(m);
    m.setLoading = (label, p) => { window.__phases.push([Math.round(performance.now()), label, p == null ? null : Math.round(p * 100)]); return o(label, p); };
  });
  const iv = setInterval(() => { if (window.__title) { hook(); clearInterval(iv); } }, 50);
}

// 页面里：场景里还有多少顶点 / 三角形、CPU 那份顶点数组还留着多少（没渲染过的网格上传前不释放），按场景顶层分组
function sceneStats() {
  const app = window.__mall; if (!app) return null;
  const r = app.renderer, out = { geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs?.length || 0, meshes: 0, verts: 0, tris: 0, cpuBytes: 0, gpuBytesEst: 0, groups: {} };
  const seen = new Set();
  const bytesOf = (g) => { let cpu = 0, all = g.userData?.bufferBytes || 0; let est = 0;
    for (const a of Object.values(g.attributes)) { if (a.array) cpu += a.array.byteLength; est += (a.array ? a.array.byteLength : a.count * a.itemSize * 4); }
    if (g.index) { if (g.index.array) cpu += g.index.array.byteLength; est += g.index.array ? g.index.array.byteLength : g.index.count * 4; }
    return { cpu, gpu: all || est }; };
  const top = (o) => { let p = o; while (p.parent && p.parent !== app.scene) p = p.parent; return p; };
  app.scene.traverse((o) => {
    if (!o.geometry || !(o.isMesh || o.isLine || o.isPoints)) return;
    out.meshes++;
    const g = o.geometry; if (seen.has(g)) return; seen.add(g);
    const b = bytesOf(g), pos = g.attributes.position, n = pos ? pos.count : 0;
    const t = g.index ? g.index.count / 3 : n / 3;
    out.verts += n; out.tris += t; out.cpuBytes += b.cpu; out.gpuBytesEst += b.gpu;
    const tp = top(o), key = (tp.name || tp.userData?.kind || tp.type) + (tp.userData?.building ? `:${tp.userData.building}` : '');
    const G = out.groups[key] ||= { n: 0, verts: 0, gpu: 0, cpu: 0 }; G.n++; G.verts += n; G.gpu += b.gpu; G.cpu += b.cpu;
  });
  out.groups = Object.entries(out.groups).sort((a, b) => b[1].gpu - a[1].gpu).slice(0, 25).map(([k, v]) => [k, v.n, Math.round(v.verts / 1e3) + 'k verts', (v.gpu / 1048576).toFixed(1) + ' MB', (v.cpu / 1048576).toFixed(1) + ' MB cpu']);
  return out;
}

const MB = (k) => (k / 1024).toFixed(0);
(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc', TAG, '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const ctxOpts = DEVICE === 'phone' ? { ...devices['iPhone 13 landscape'] } : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
  const context = await browser.newContext(ctxOpts);
  if (TIER !== 'auto') {
    const q = { low: 'low', balanced: 'medium', high: 'high', ultra: 'ultra' }[TIER];
    await context.addInitScript((q) => { try { if (!localStorage.getItem('saltline.settings.v1')) localStorage.setItem('saltline.settings.v1', JSON.stringify({ quality: q })); } catch {} }, q);
  }
  await context.addInitScript(pageHooks);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`); });
  page.on('crash', () => errors.push('PAGE CRASHED'));
  const cdp = await context.newCDPSession(page);

  const peaks = { renderer: 0, gpu: 0, total: 0 };
  const series = [];
  let stage = 'title';
  const t00 = Date.now();
  const poll = setInterval(() => { const s = sample(); for (const k of Object.keys(peaks)) peaks[k] = Math.max(peaks[k], s[k]); series.push([Date.now() - t00, stage, s.renderer, s.gpu]); }, 250);
  const snap = async (label) => {
    await page.evaluate(() => window.gc?.()).catch(() => {});
    const s = sample();
    const inPage = await page.evaluate(() => ({ heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, gl: window.__glmemStats?.(), mem: window.__memory || null })).catch(() => ({}));
    const row = { label, rendererMB: +MB(s.renderer), gpuMB: +MB(s.gpu), totalMB: +MB(s.total), jsHeapMB: inPage.heap,
      glBuffersMB: inPage.gl ? +(inPage.gl.buffers / 1048576).toFixed(1) : null, glTexturesMB: inPage.gl ? +(inPage.gl.textures / 1048576).toFixed(1) : null,
      glTargetsMB: inPage.gl ? +(inPage.gl.targets / 1048576).toFixed(1) : null, glTextures: inPage.gl?.ntex, glBuffers: inPage.gl?.nbuf, linkedPrograms: inPage.gl?.linked, memProfile: inPage.mem?.profile };
    console.log(JSON.stringify(row));
    return row;
  };

  // --dump：Chrome 自己的内存分账（memory-infra）：每个进程按分配器（v8、blink_gc、malloc、partition_alloc、canvas、gpu、skia……）记多少
  const dumps = {};
  const memoryDump = async (label) => {
    if (!args.dump) return;
    const b = await browser.newBrowserCDPSession(), events = [];
    b.on('Tracing.dataCollected', (e) => events.push(...e.value));
    const done = new Promise((r) => b.once('Tracing.tracingComplete', r));
    await b.send('Tracing.start', { traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'], memoryDumpConfig: { triggers: [] } }, transferMode: 'ReportEvents' });
    await b.send('Tracing.requestMemoryDump', { deterministic: true, levelOfDetail: 'detailed' }).catch((e) => console.error('dump', e.message));
    await b.send('Tracing.end'); await done; await b.detach().catch(() => {});
    const names = {}; for (const e of events) if (e.ph === 'M' && e.name === 'process_name') names[e.pid] = e.args?.name;
    const hex = (v) => (typeof v === 'string' ? parseInt(v, 16) : +v || 0);
    const out = {};
    for (const e of events) {
      const d = e.ph === 'v' && e.args?.dumps; if (!d?.allocators) continue;
      const pname = names[e.pid] || String(e.pid), sizes = {};
      for (const [k, v] of Object.entries(d.allocators)) sizes[k] = hex(v.attrs?.size?.value);
      const tops = Object.entries(sizes).filter(([k]) => !k.includes('/')).sort((x, y) => y[1] - x[1]);
      const kids = (top) => Object.entries(sizes).filter(([k]) => k.startsWith(top + '/') && k.split('/').length === 2).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, v]) => `${(v / 1048576).toFixed(1)} ${k}`);
      const pf = hex(d.process_totals?.private_footprint_bytes), rss = hex(d.process_totals?.resident_set_bytes);
      const entry = { footprintMB: +(pf / 1048576).toFixed(0), rssMB: +(rss / 1048576).toFixed(0),
        top: tops.slice(0, 14).map(([k, v]) => `${(v / 1048576).toFixed(1)} ${k}`), detail: Object.fromEntries(tops.slice(0, 6).map(([k]) => [k, kids(k)])) };
      const key = out[pname] && out[pname].footprintMB > entry.footprintMB ? `${pname}#${e.pid}` : pname;
      if (out[pname] && key === pname) out[`${pname}#prev`] = out[pname];
      out[key] = entry;
    }
    dumps[label] = out;
    console.log(`[dump ${label}]`, JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, `${v.footprintMB} MB: ${v.top.slice(0, 6).join(', ')}`]))));
  };

  const rows = [];
  await page.goto(`${base}?intro=none`, { waitUntil: 'load' });
  await page.waitForSelector(`.wc-item[data-id="${ENTRY}"]`, { timeout: 120000 });
  await page.waitForTimeout(1500);
  rows.push(await snap('menu'));
  if (args.profile) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
  if (args.heap) { await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.startSampling', { samplingInterval: 65536 }); }
  stage = 'entering';
  const tClick = await page.evaluate(() => performance.now());
  await page.click(`.wc-item[data-id="${ENTRY}"]`);
  await page.waitForTimeout(800);
  if (!(await page.evaluate(() => window.__title?.then ? true : false))) { /* noop */ }
  const entered = await page.evaluate(() => (window.__mall || document.querySelector('.wc-item.busy, .busy')) ? true : false);
  if (!entered) await page.keyboard.press('Enter');
  await page.waitForFunction(() => !!window.__mall, null, { timeout: 600000, polling: 200 });
  const tApp = await page.evaluate(() => performance.now());
  stage = 'game-init';
  rows.push(await snap('app-built'));
  await memoryDump('app-built');
  await page.waitForFunction(() => window.__G?.game?.state === 'playing', null, { timeout: 600000, polling: 200 });
  const tPlay = await page.evaluate(() => performance.now());
  // 真正看得见：加载画面揭开、游戏画完头三帧（以前只等 state === 'playing'，第一帧那一下可能算不进来）
  await page.waitForFunction(() => document.getElementById('loading')?.hidden && (window.__G?.time?.frame || 0) >= 3, null, { timeout: 600000, polling: 100 });
  const tShown = await page.evaluate(() => performance.now());
  stage = 'playing';
  let profile = null;
  if (args.profile) { profile = (await cdp.send('Profiler.stop')).profile; }
  rows.push(await snap('playing'));
  await memoryDump('playing');
  const scene0 = await page.evaluate(sceneStats);
  await page.waitForTimeout(PLAY * 1000);
  rows.push(await snap(`playing+${PLAY}s`));
  let heapProfile = null;
  if (args.heap) { await page.evaluate(() => window.gc?.()); heapProfile = (await cdp.send('HeapProfiler.getSamplingProfile')).profile; await cdp.send('HeapProfiler.stopSampling'); }
  const shaders = await page.evaluate(() => {
    const r = window.__mall?.renderer; if (!r) return null;
    const by = {};
    for (const p of r.info.programs || []) { const k = p.name || '?'; by[k] = (by[k] || 0) + 1; }
    return Object.entries(by).sort((a, b) => b[1] - a[1]);
  });
  if (args.keys && OUT) {
    const keys = await page.evaluate(() => (window.__mall?.renderer.info.programs || []).map((p) => ({ name: p.name, key: p.cacheKey, users: p.usedTimes })));
    fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'program-keys.json'), JSON.stringify(keys));
  }
  const tree = args.tree ? await page.evaluate(() => {
    const app = window.__mall, by1 = {}, by2 = {}; let pick = 0, pickObjs = 0, hidden = 0, hiddenVerts = 0; const seen = new Set();
    const names = (o) => { const out = []; let p = o; while (p && p !== app.scene) { if (p.name) out.unshift(p.name); p = p.parent; } return out; };
    const vis = (o) => { let p = o; while (p) { if (!p.visible) return false; p = p.parent; } return true; };
    app.scene.traverse((o) => {
      if (o.userData?.unit || o.userData?.kind === 'building') pickObjs++;
      if (!o.geometry || !(o.isMesh || o.isLine || o.isPoints)) return;
      if (o.material && o.material.visible === false) { pick++; return; }
      const g = o.geometry; const n = g.attributes.position?.count || 0;
      const inst = o.isInstancedMesh ? o.count : 1;
      const first = !seen.has(g); seen.add(g);
      const nm = names(o); const k1 = nm[0] || o.type, k2 = nm.slice(0, 2).join('/') || o.type;
      const bytes = first ? (g.userData?.bufferBytes || Object.values(g.attributes).reduce((s, a) => s + (a.array ? a.array.byteLength : a.count * a.itemSize * 4), 0)) : 0;
      for (const [m, k] of [[by1, k1], [by2, k2]]) { const e = m[k] ||= { meshes: 0, verts: 0, MB: 0, visible: 0 }; e.meshes++; e.verts += first ? n : 0; e.MB += bytes / 1048576; if (vis(o)) e.visible++; }
      if (!vis(o)) { hidden++; hiddenVerts += first ? n : 0; }
    });
    const fmt = (m, k) => Object.entries(m).sort((a, b) => b[1].MB - a[1].MB).slice(0, k).map(([n, e]) => `${e.MB.toFixed(1).padStart(6)} MB ${String(Math.round(e.verts / 1e3)).padStart(6)}k v ${String(e.meshes).padStart(5)} meshes (${e.visible} vis)  ${n}`);
    return { pickMeshes: pick, pickObjs, hiddenMeshes: hidden, hiddenVerts, by1: fmt(by1, 40), by2: fmt(by2, 60) };
  }) : null;
  if (args.draw) await page.evaluate((d) => { window.__drawDepth = d; }, +(args.draw === true ? 3 : args.draw));
  const drawBreakdown = args.draw ? await page.evaluate(() => new Promise((res) => {
    const app = window.__mall, r = app?.renderer; if (!r) return res(null);
    const orig = r.renderBufferDirect; const by = {}, mats = {}; let shadow = 0, main = 0;
    const depth = +(window.__drawDepth || 3); const label = (o) => { let p = o, path = []; while (p && p !== app.scene) { if (p.name) path.unshift(p.name); p = p.parent; } return path.slice(0, depth).join('/') || o.type; };
    r.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      const isShadow = material.isMeshDepthMaterial || material.isMeshDistanceMaterial;
      if (isShadow) shadow++; else main++;
      const k = (isShadow ? '[shadow] ' : '') + label(object); by[k] = (by[k] || 0) + 1;
      const mk = material.type + (material.name ? ':' + material.name : ''); mats[mk] = (mats[mk] || 0) + 1;
      return orig.apply(this, arguments);
    };
    requestAnimationFrame(() => requestAnimationFrame(() => { r.renderBufferDirect = orig;
      res({ main, shadow, byObject: Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 80), byMaterial: Object.entries(mats).sort((a, b) => b[1] - a[1]).slice(0, 25) }); }));
  })) : null;
  // --exp=文件.js：开打以后在页面里跑一段试验（文件内容是一个 async 函数体，返回值打出来），比如改远平面量绘制次数
  const exp = args.exp ? await page.evaluate(`(async () => { ${fs.readFileSync(args.exp, 'utf8')} })()`).catch((e) => `exp failed: ${e.message}`) : null;
  const scene1 = await page.evaluate(sceneStats);
  const draw = await page.evaluate(() => new Promise((res) => {
    const r = window.__mall?.renderer; if (!r) return res(null);
    const keep = r.info.autoReset; r.info.autoReset = false; r.info.reset();
    requestAnimationFrame(() => requestAnimationFrame(() => { const v = { calls: r.info.render.calls, triangles: r.info.render.triangles }; r.info.autoReset = keep; res(v); }));
  }));
  const lt = await page.evaluate(([a, b]) => {
    const L = window.__longtasks.filter(([s]) => s >= a && s <= b);
    return { count: L.length, totalMs: L.reduce((n, [, d]) => n + d, 0), top: [...L].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([s, d]) => `${Math.round((s - a) / 100) / 10}s:${d}ms`) };
  }, [tClick, tShown]);
  const phases = await page.evaluate(() => window.__phases);
  clearInterval(poll);
  const summary = {
    entry: ENTRY, tier: TIER, device: DEVICE, memProfile: rows.at(-1)?.memProfile,
    seconds: { clickToApp: +((tApp - tClick) / 1000).toFixed(1), appToPlaying: +((tPlay - tApp) / 1000).toFixed(1), clickToPlaying: +((tPlay - tClick) / 1000).toFixed(1), clickToShown: +((tShown - tClick) / 1000).toFixed(1) },
    peakMB: { renderer: +MB(peaks.renderer), gpu: +MB(peaks.gpu), total: +MB(peaks.total) },
    longtasks: lt, draw, exp, memdump: args.dump ? dumps : undefined, shaders, drawBreakdown, tree, scene: scene1, scenePlayStart: scene0 && { meshes: scene0.meshes, verts: scene0.verts, cpuMB: +(scene0.cpuBytes / 1048576).toFixed(1) },
    downloads: { files: served.files, MB: +(served.bytes / 1048576).toFixed(1) },
    phases: phases.map(([t, l, p]) => `${((t - tClick) / 1000).toFixed(1)}s ${l}${p == null ? '' : ' ' + p + '%'}`).filter((x, i, a) => a.findIndex((y) => y.split(' ').slice(1, 2)[0] === x.split(' ').slice(1, 2)[0]) === i),
    errors: errors.slice(0, 20),
  };
  console.log(JSON.stringify(summary, null, 1));
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, `entry-${ENTRY}-${TIER}-${DEVICE}.json`), JSON.stringify({ summary, rows, series }, null, 1));
    if (profile) fs.writeFileSync(path.join(OUT, `entry-${ENTRY}-${TIER}-${DEVICE}.cpuprofile`), JSON.stringify(profile));
    if (heapProfile) fs.writeFileSync(path.join(OUT, `entry-${ENTRY}-${TIER}-${DEVICE}.heapprofile`), JSON.stringify(heapProfile));
  }
  await browser.close(); server.close();
})().catch((e) => { console.error(e); process.exit(1); });
