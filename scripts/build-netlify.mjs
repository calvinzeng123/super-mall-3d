// Dedicated public output: only the application and the runtime assets it uses.
// The existing single-file build remains available for offline delivery.
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { FPS_MODEL_ASSETS } from '../src/fps/model-data.js';
import { geometryLicenses } from './geometry-licenses.mjs';
import { TITLE_FALLBACK } from '../src/title/fallback-data.js';
import { packProps } from './props/pack.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
await import('../build.mjs');

const output = path.join(root, 'dist/netlify');
await rm(output, { recursive: true, force: true });
await mkdir(path.join(output, 'assets'), { recursive: true });
const files = [];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
async function emitAsset(name, extension, bytes, kind) {
  const hash = sha256(bytes), relative = `assets/${name}.${hash.slice(0, 16)}.${extension}`;
  await writeFile(path.join(output, relative), bytes);
  files.push({ path: relative, bytes: bytes.length, sha256: hash, kind });
  return `./${relative}`;
}

// Read the offline generator's metadata, so image deduplication and dimensions
// continue to have one source of truth. The plugin prevents base64 being bundled.
async function generatedData(filename, exportName) {
  const text = await readFile(`src/render/${filename}`, 'utf8');
  const prefix = `export const ${exportName} = `;
  const start = text.indexOf(prefix);
  if (start < 0 || !text.trimEnd().endsWith(';')) throw new Error(`Invalid generated module: ${filename}`);
  return JSON.parse(text.slice(start + prefix.length).trim().slice(0, -1));
}
function dataBytes(url, mime) {
  const prefix = `data:${mime};base64,`;
  if (!url.startsWith(prefix)) throw new Error(`Unexpected asset encoding: ${mime}`);
  return Buffer.from(url.slice(prefix.length), 'base64');
}

const surfaces = await generatedData('pbr-data.js', 'SURFACE_ASSETS');
for (const surface of surfaces) for (const [kind, url] of Object.entries(surface.maps)) {
  surface.maps[kind] = await emitAsset(`${surface.id}-${kind}`, 'jpg', dataBytes(url, 'image/jpeg'), 'texture');
}
// 手机小包（scripts/mobile/pack.py）：省内存 / 标准档进游戏只下这几个文件
const mobile = JSON.parse(await readFile('assets/mobile/manifest.json', 'utf8'));
const emitMobile = async (key, name, ext, kind) => ({ url: await emitAsset(name, ext, await readFile(`assets/mobile/${mobile[key].file}`), kind), bytes: mobile[key].bytes, index: mobile[key].index });
const surfacePacks = { color256: await emitMobile('surfaces256', 'surfaces-256', 'bin', 'texture-pack'), all512: await emitMobile('surfaces512', 'surfaces-512', 'bin', 'texture-pack') };
const propsPhone = await emitMobile('propsCompact', 'props-phone', 'bin.gz', 'prop-pack');
const suiteURL = await emitAsset('suite', 'glb', dataBytes(await generatedData('suite-data.js', 'SUITE_MODEL_URL'), 'model/gltf-binary'), 'suite');
const people = await generatedData('people-data.js', 'PEOPLE_ASSETS');
for (const person of people) person.url = await emitAsset(`person-${person.id}`, 'glb', dataBytes(person.url, 'model/gltf-binary'), 'textured-person');
// Only exploration imports this module and fetches the three residential assets.
// FPS keeps its physically pruned layout and never requests these model files.
const residences = await generatedData('residential-data.js', 'RESIDENTIAL_ASSETS');
for (const residence of residences) {
  residence.url = await emitAsset(`residence-${residence.unit}`, 'bin',
    Buffer.from(residence.data, 'base64'), 'residential-model');
  delete residence.data;
}
const fpsAssets = await Promise.all(FPS_MODEL_ASSETS.map(async a=>({...a,
  url:await emitAsset(a.id==='rifle'?'smg45':a.id==='pistol'?'deagle':'fps-hands','glb',await readFile(a.url.replace(/^\.\//,'')),'fps-model'),
})));
// 首页兜底素材（静态主视觉、静态 Logo）：只在开场场景建不起来 / 毛笔 Logo 画不出来时才读
const titleFallback = { scene: await emitAsset('title-fallback', 'jpg', await readFile(TITLE_FALLBACK.scene.replace(/^\.\//, '')), 'title-fallback'),
  logo: await emitAsset('title-logo', 'png', await readFile(TITLE_FALLBACK.logo.replace(/^\.\//, '')), 'title-fallback') };
// 贴图小模型：打成一个文件，开场下载一次；各模型按偏移量取用。
const props = await packProps();
const propPackURL = await emitAsset('props', 'bin', props.bytes, 'prop-pack');

// HDR 天空素材：两个小文件，开了「HDR 光影」才下载。
const skyAssets = { radiance: await emitAsset('sky-radiance', 'hdr', await readFile('assets/sky/day-radiance.hdr'), 'sky'),
  photo: await emitAsset('sky', 'jpg', await readFile('assets/sky/day-sky.jpg'), 'sky') };

// 开场资源：丧尸贴图、去掉原贴图的行人模型、字体各出一个带哈希的文件（进度条阶段按需读），楼型直接内联在模块里
const { TITLE_TOWERS, TITLE_ZOMBIE_TEX, TITLE_PEOPLE, TITLE_FONTS, TITLE_FONT_FAMILIES } = await import(`../src/title/title-data.js?${Date.now()}`);
const titleZombies = await Promise.all(TITLE_ZOMBIE_TEX.map(async (e) => ({ ...e, url: await emitAsset(e.id, 'jpg', await readFile(e.url.replace(/^\.\//, '')), 'title-texture') })));
const titlePeople = await Promise.all(TITLE_PEOPLE.map(async (m) => ({ ...m, url: await emitAsset(`title-person-${m.id}`, 'glb', await readFile(m.url.replace(/^\.\//, '')), 'title-model') })));
const titleFonts = Object.fromEntries(await Promise.all(Object.entries(TITLE_FONTS).map(async ([k, u]) => [k, await emitAsset(`title-${k}`, 'woff2', await readFile(u.replace(/^\.\//, '')), 'title-font')])));
const replacements = new Map([
  ['people-data.js', `export const PEOPLE_ASSETS = ${JSON.stringify(people)};`],
  ['pbr-data.js', `export const SURFACE_ASSETS = ${JSON.stringify(surfaces)};\nexport const SURFACE_PACKS = ${JSON.stringify(surfacePacks)};`],
  ['suite-data.js', `export const SUITE_MODEL_URL = ${JSON.stringify(suiteURL)};`],
  ['residential-data.js', `export const RESIDENTIAL_ASSETS = ${JSON.stringify(residences)};`],
  ['model-data.js', `export const FPS_MODEL_ASSETS = ${JSON.stringify(fpsAssets)};`],
  ['fallback-data.js', `export const TITLE_FALLBACK = ${JSON.stringify(titleFallback)};`],
  ['prop-data.js', `export const PROP_ASSETS = ${JSON.stringify(props.assets)};\nexport const PROP_PACK = ${JSON.stringify({ url: propPackURL, bytes: props.bytes.length, phone: propsPhone })};`],
  ['sky-data.js', `export const SKY_ASSETS = ${JSON.stringify(skyAssets)};`],
  ['title-data.js', `export const TITLE_TOWERS = ${JSON.stringify(TITLE_TOWERS)};\nexport const TITLE_ZOMBIE_TEX = ${JSON.stringify(titleZombies)};\nexport const TITLE_PEOPLE = ${JSON.stringify(titlePeople)};\n`
    + `export const TITLE_FONTS = ${JSON.stringify(titleFonts)};\nexport const TITLE_FONT_FAMILIES = ${JSON.stringify(TITLE_FONT_FAMILIES)};`],
]);
const bundled = await build({
  // PERF_NAMES=1：留函数名（只给 perf/game-entry.cjs 量性能时看调用栈用，别拿这一包去发布）
  entryPoints: ['src/main.js'], bundle: true, splitting:true, format: 'esm', minify: !process.env.PERF_NAMES,
  outdir:path.join(output,'assets'), entryNames:'[name].[hash]',chunkNames:'chunk.[hash]',metafile:true,
  target: 'es2022', write: false, legalComments: 'none',
  // 诊断面板里显示的版本号（构建时间 + 提交），用来确认手机上跑的是不是新版本
  define: { __JM_BUILD__: JSON.stringify(buildId()) },
  plugins: [{ name: 'local-runtime-assets', setup(builder) {
    builder.onLoad({ filter: /[\\/](?:pbr|suite|residential|people|model|fallback|prop|sky|title)-data\.js$/ }, args => ({
      contents: replacements.get(path.basename(args.path)), loader: 'js',
    }));
  } }],
});
let script;
for(const file of bundled.outputFiles){
  const relative=path.relative(output,file.path).split(path.sep).join('/');
  await writeFile(file.path,file.contents);
  const isEntry=/\/main\./.test(file.path);
  files.push({path:relative,bytes:file.contents.length,sha256:sha256(file.contents),kind:isEntry?'launcher-script':'application-chunk'});
  if(isEntry)script=`./${relative}`;
}
if(!script)throw new Error('Missing launcher entry');
// 首页菜单出来以后后台预下载的游戏脚本：runtime.js、jimao/run.js 两个动态块，连同它们静态引用、首页自己没读的块
// （只进 HTTP 缓存、不解析；省流量模式下不做，见 src/title/boot.js）
const prefetch=(()=>{
  const outs=bundled.metafile.outputs, keyOf=(entry)=>Object.keys(outs).find((k)=>outs[k].entryPoint===entry);
  const closure=(start)=>{const seen=new Set(),todo=[start];while(todo.length){const k=todo.pop();if(!k||seen.has(k)||!outs[k])continue;seen.add(k);for(const i of outs[k].imports||[])if(i.kind==='import-statement')todo.push(i.path);}return seen;};
  const home=closure(keyOf('src/main.js')),want=new Set();
  for(const entry of ['src/runtime.js','src/jimao/run.js']){const k=keyOf(entry);if(!k)throw new Error(`预下载：找不到 ${entry} 的块`);for(const x of closure(k))if(!home.has(x))want.add(x);}
  return [...want].map((k)=>`./${path.relative(output,path.resolve(root,k)).split(path.sep).join('/')}`);
})();
// 进游戏前并行下载的清单（src/title/download.js）：脚本 + 各内存档位要的数据包
const gameFiles = { scripts: prefetch.map((u) => [u, files.find((f) => `./${f.path}` === u).bytes]), packs: {
  compact: [[surfacePacks.color256.url, surfacePacks.color256.bytes], [propsPhone.url, propsPhone.bytes]],
  standard: [[surfacePacks.all512.url, surfacePacks.all512.bytes], [propPackURL, props.bytes.length]], rich: [[propPackURL, props.bytes.length]], full: [[propPackURL, props.bytes.length]] } };
const credits = await readFile('assets/models/fps/CREDITS.txt','utf8');
const escaped = credits.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const creditsPage='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>围城 · 素材署名</title><style>body{max-width:760px;margin:40px auto;padding:0 22px;background:#101d28;color:#e2eaf0;font:15px/1.8 system-ui}pre{white-space:pre-wrap}a{color:#edc188}</style><h1>围城 · 素材署名</h1><p><a href="./">返回主菜单</a></p><pre>'+escaped+'</pre><p>园区地面、墙面、外立面的 PBR 贴图来自 Poly Haven 和 ambientCG（均为 CC0），逐项出处见仓库的 assets/textures/manifest.json 和 assets/textures/scans/manifest.json；家具、绿植、摆件等小模型来自 Poly Haven（CC0），逐项出处见 assets/models/props/manifest.json。「HDR 光影」用的天空图也来自 Poly Haven（Kloofendal 48d Partly Cloudy，Greg Zaal、Jarod Guest，CC0），出处见 assets/sky/manifest.json。贴图行人来自 Microsoft Rocketbox（MIT）。用户提供的套房模型由用户授权在本项目使用，不属于 CC0。首页 Logo 和菜单的字体是马善政毛笔楷书（Ma Shan Zheng）和 Oswald，游戏界面的数字和字母是 Barlow Condensed，均为 SIL OFL 1.1，许可见 assets/fonts/。</p></html>';
await writeFile(path.join(output,'credits.html'),creditsPage);
files.push({path:'credits.html',bytes:Buffer.byteLength(creditsPage),sha256:sha256(creditsPage),kind:'credits'});
await mkdir(path.join(output,'assets/models/fps'),{recursive:true});
for(const name of ['CREDITS.txt','UPSTREAM-SMG-LICENSE.md','UPSTREAM-DESERT-EAGLE-LICENSE.md','UPSTREAM-MIT-LICENSE.txt','sources.json']){
  const bytes=await readFile(`assets/models/fps/${name}`),relative=`assets/models/fps/${name}`;
  await writeFile(path.join(output,relative),bytes);files.push({path:relative,bytes:bytes.length,sha256:sha256(bytes),kind:'license'});
}
// 开场字体（SIL OFL 1.1）的许可随字体一起发布
await mkdir(path.join(output,'assets/fonts'),{recursive:true});
for(const name of ['OFL-MaShanZheng.txt','OFL-Oswald.txt','OFL-BarlowCondensed.txt','SOURCES.txt']){
  const bytes=await readFile(`assets/fonts/${name}`),relative=`assets/fonts/${name}`;
  await writeFile(path.join(output,relative),bytes);files.push({path:relative,bytes:bytes.length,sha256:sha256(bytes),kind:'license'});
}
const license = await readFile('node_modules/three/LICENSE', 'utf8');
const peopleLicense = await readFile('assets/models/people/LICENSE.txt', 'utf8');
const geometryLicense = await geometryLicenses();
await writeFile(path.join(output,'geometry-licenses.txt'),geometryLicense);
files.push({path:'geometry-licenses.txt',bytes:Buffer.byteLength(geometryLicense),sha256:sha256(geometryLicense),kind:'license'});
const shell = (await readFile('src/shell.html', 'utf8'))
  .replace(/<link[^>]*https:\/\/fonts\.[^>]+>\s*/g, '')
  .replace(/<script type="importmap">[\s\S]*?<\/script>/, '');
if (!shell.includes('<!--APP-->')) throw new Error('src/shell.html 缺少 <!--APP--> 占位');
const body = shell.replace('<!--APP-->', () => `<!-- Three.js license\n${license}\n-->\n<!-- Microsoft Rocketbox avatar license\n${peopleLicense}\n-->\n<script type="application/json" id="prefetch">${JSON.stringify(prefetch)}</script>\n<script type="application/json" id="game-files">${JSON.stringify(gameFiles)}</script>\n<script type="module" src="${script}"></script>`);
// 添加到主屏幕：iOS 独立应用 + 透明状态栏全屏打开；安卓用 manifest（display: fullscreen）和图标
for (const name of ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest']) {
  await mkdir(path.join(output, 'icons'), { recursive: true });
  const bytes = await readFile(`assets/icons/${name}`), relative = name === 'manifest.webmanifest' ? name : `icons/${name}`;
  await writeFile(path.join(output, relative), bytes); files.push({ path: relative, bytes: bytes.length, sha256: sha256(bytes), kind: 'app-icon' });
}
const html = '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n' +
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
  '<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n' +
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">\n<meta name="apple-mobile-web-app-title" content="围城">\n' +
  '<meta name="theme-color" content="#070809">\n' +
  '<link rel="manifest" href="./manifest.webmanifest">\n<link rel="apple-touch-icon" href="./icons/apple-touch-icon.png">\n' +
  '</head>\n<body>\n' + body + '\n</body>\n</html>\n';
await writeFile(path.join(output, 'index.html'), html);
files.push({ path: 'index.html', bytes: Buffer.byteLength(html), sha256: sha256(html), kind: 'document' });
// 没有这一页的话，Pages 对不存在的地址回首页（200）：旧页面来要已经换掉的脚本会拿到一份 HTML，还会被按 /assets/* 永久缓存
const missing = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>围城</title><body style="margin:20vh auto;max-width:20em;padding:0 20px;background:#070809;color:#ece8df;font:16px/1.8 system-ui"><p>这一页不在了。<a style="color:#edc188" href="/">回到首页</a></p></body></html>\n';
await writeFile(path.join(output, '404.html'), missing);
files.push({ path: '404.html', bytes: Buffer.byteLength(missing), sha256: sha256(missing), kind: 'document' });
await writeFile(path.join(output, 'asset-manifest.json'), JSON.stringify({ version: 1, files }, null, 2) + '\n');
console.log(`预下载（菜单出来以后）：${prefetch.length} 个脚本块，${(prefetch.reduce((s,u)=>s+(files.find((f)=>`./${f.path}`===u)?.bytes||0),0)/1024/1024).toFixed(2)} MiB`);
console.log(`dist/netlify: ${files.length + 1} files · ${(files.reduce((sum, file) => sum + file.bytes, 0) / 1024 / 1024).toFixed(2)} MiB · lazy launcher ${script}`);

function buildId() {
  let rev = 'nogit';
  try { rev = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* 没有 git 也能构建 */ }
  return `${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${rev}`;
}
