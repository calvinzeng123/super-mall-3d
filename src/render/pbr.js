import * as THREE from 'three';
import { MEM, capImage } from './device.js';
import { SURFACE_ASSETS, SURFACE_PACKS } from './pbr-data.js';
import { fetchBinary } from './fetch-binary.js';

/** 一张 JPEG 的字节（或 data: 地址）→ 图片。不用 img.decode()：iOS 上内存紧的时候它会一直不返回；也设个期限，坏图不拖住整个加载 */
function readImage(source, seconds = 15) {
  return new Promise((resolve, reject) => {
    const inline = typeof source === 'string', url = inline ? source : URL.createObjectURL(new Blob([source], { type: 'image/jpeg' }));
    const img = new Image(); let left = seconds;
    const end = (fn, value) => { clearInterval(timer); img.onload = img.onerror = null; if (!inline) URL.revokeObjectURL(url); fn(value); };
    const timer = setInterval(() => { if (--left <= 0) end(reject, new Error('图片解码超时')); }, 1000);
    img.onload = () => end(resolve, img); img.onerror = () => end(reject, new Error('图片解码失败'));
    img.src = url;
  });
}

/** 贴图实在下不来时的替身：一小块平均色（法线、粗糙度给中性值），照样能进游戏 */
function plainImage(purpose, mean) {
  const c = document.createElement('canvas'); c.width = c.height = 4;
  const g = c.getContext('2d'), v = purpose === 'normal' ? [128, 128, 255] : purpose === 'roughness' ? [200, 200, 200] : mean || [200, 198, 194];
  g.fillStyle = `rgb(${v.join(',')})`; g.fillRect(0, 0, 4, 4);
  return c;
}

/** 这个内存档位用哪个手机小包（scripts/mobile/pack.py 打的，线上构建才有）；高清档、电脑、单文件版没有，一张张读原图 */
export const surfacePackFor = (mem, packs = SURFACE_PACKS) => (!packs ? null
  : mem.pbrMaps === 'color' && mem.pbrColorSize <= 256 ? packs.color256 : Math.max(mem.pbrColorSize, mem.pbrSize) <= 512 ? packs.all512 : null) || null;

/** 面层贴图。按内存档位（device.js 的 MEM）：省内存档只留 256² 的颜色贴图（不要法线、粗糙度），
 * 标准档 512²，手机的高清档颜色贴图 1024²，电脑原样。材质跨所有楼层共享。
 * 手机的省内存 / 标准档只下一个缩好的小包（0.3 / 3 MB，以前是几十张原图、最多 12 MB）；
 * 下载卡住会掐掉重来（fetch-binary.js），还是下不来就用平均色顶上——以前一张图卡住，整个加载就永远停在这一步。 */
export async function loadSurfaceTextures(anisotropy = 4, { onBytes = () => {} } = {}) {
  const pack = surfacePackFor(MEM); let packed = null, missing = 0;
  if (pack) {
    try { packed = await fetchBinary(pack.url, { label: '地面和墙面贴图', onBytes: (n) => onBytes(n, pack.bytes) }); }
    catch (error) { console.warn('贴图包没有下载成功，先用纯色。', error); }
  }
  const read = async (asset, purpose, url) => {
    try {
      if (pack) { const at = pack.index[`${asset.id}/${purpose}`]; if (!packed || !at) throw new Error('贴图包里没有'); return await readImage(packed.slice(at[0], at[0] + at[1])); }
      return await readImage(url.startsWith('data:') ? url : await fetchBinary(url, { label: '地面和墙面贴图' }));
    } catch (error) { if (!missing++) console.warn(`贴图没有读出来，用纯色代替：${asset.id}/${purpose}`, error); return plainImage(purpose, asset.mean); }
  };
  const entries = await Promise.all(SURFACE_ASSETS.map(async (asset) => {
    const maps = {};
    await Promise.all(Object.entries(asset.maps).map(async ([purpose, url]) => {
      if (MEM.pbrMaps === 'color' && purpose !== 'color') return;
      const img = await read(asset, purpose, url);
      const source = capImage(img, purpose === 'color' ? MEM.pbrColorSize : MEM.pbrSize);
      const t = new THREE.Texture(source);
      t.name = `${asset.id}/${purpose}`;
      t.colorSpace = purpose === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = anisotropy;
      t.repeat.set(1 / asset.meters[0], 1 / asset.meters[1]);
      t.needsUpdate = true;
      t.userData = { source: asset.sourceUrl, license: 'CC0-1.0', width: source.width, height: source.height };
      maps[purpose] = t;
    }));
    return [asset.id, { ...asset, maps }];
  }));
  return Object.fromEntries(entries);
}

// 楼面种类 → 面层贴图 + 色调。贴图是网上的 CC0 扫描材质（Poly Haven、ambientCG，见 assets/textures/*/manifest.json），
// 颜色贴图都调成了接近中性的浅色，楼面的颜色由这里的 tint 给。
export const FLOOR_SURFACES = {
  'metro-terrazzo': { id: 'terrazzo_grey', tint: '#e5e5df', roughness: .65, glow: .22 },
  'metro-platform': { id: 'terrazzo_grey', tint: '#cbd4d6', roughness: .68, glow: .22 },
  granite: { id: 'granite_speckle', tint: '#eef0f3', roughness: .8, glow: .22 },
  'p1-paving': { id: 'plaza_pavers', tint: '#e6e0d3', roughness: .85, outdoor: true },
  'p1-paving-border': { id: 'plaza_pavers', tint: '#677575', roughness: .85, outdoor: true },
  'p1-paving-inlay': { id: 'plaza_pavers', tint: '#c7b18c', roughness: .85, outdoor: true },
  'carpet-linen': { id: 'carpet_loop', tint: '#c1b5a1', roughness: 1, normal: .5, glow: .18 },
  'carpet-ocean': { id: 'carpet_fleck', tint: '#cbb58e', roughness: 1, normal: .5, glow: .18 },
  'carpet-sage': { id: 'carpet_fleck', tint: '#d2c19c', roughness: 1, normal: .5, glow: .18 },
  'carpet-clay': { id: 'carpet_fleck', tint: '#a27b65', roughness: 1, normal: .5, glow: .18 },
  'carpet-flax': { id: 'carpet_loop', tint: '#d3bd92', roughness: 1, normal: .5, glow: .18 },
  'marble-white': { id: 'marble_01', tint: '#f7f6f2' },
  'terrazzo-cool': { id: 'terrazzo_grey', tint: '#bfc8cc' },
  'terrazzo-warm': { id: 'terrazzo_warm', tint: '#dcc7a6' },
  'wood-warm': { id: 'oak_wood_planks' },
  'deck-garden': { id: 'oak_wood_planks', tint: '#e2d1b8' },
  // Pale roof pavers of the concept aerial; timber stays under seating only.
  'roof-stone': { id: 'stone_slabs', tint: '#f4efe6' },
  'concrete-blue': { id: 'garage_concrete', tint: '#b9c6d3' },
  'concrete-green': { id: 'garage_concrete', tint: '#bccabf' },
  paving: { id: 'concrete_pavement_02' },
  stone: { id: 'stone_slabs', tint: '#766b5f' },
  cobble: { id: 'cobble_fan', tint: '#dbcab5', normal: .5 },
  rubber: { id: 'rubber_track', tint: '#ee7a50', roughness: 1 },
  asphalt: { id: 'clean_asphalt' },
  grass: { id: 'grass_ground', tint: '#d2dfa8' },
};

/**
 * 纯色材质上叠的细纹理（worldDetail）：哪种面用哪张贴图、多深、铺多大。
 * matte 是室内的墙和杂项，ext 是室外的墙、路缘和远处的楼，ceiling 是各层天花（楼板底面），
 * garageSoffit 是车库顶板，floorPaint 是车库车道的地坪漆。
 */
export const DETAIL_SURFACES = Object.freeze({
  // normal：法线细节的深浅（贴图有法线、档位载入了法线才有）；patch：大块深浅（补过的漆、晒褪的一片）；
  // sheen：大块的粗糙度起伏（±sheen：应急灯、手电扫过去，有的地方哑、有的地方泛一点光）；
  // repaint：补漆的方块（硬边、略冷或略暖几个百分点——3–8 米外平涂的墙就靠它和 patch 读出「刷过好几遍」）；
  // broad：低频法线（同一张法线贴图放大约 3.7 倍再取一次：抹刀的大起伏，5 米外 mip 以后细纹没了它还在）。电脑档才有。
  matte: { id: 'painted_plaster', strength: 0.9, normal: 0.32, patch: 0.16, sheen: 0.25, repaint: 1, broad: 0.5 },
  ext: { id: 'tunnel_concrete', strength: 0.75, normal: 0.6, patch: 0.1, sheen: 0.16, broad: 0.35 },
  // 吊顶板、清水混凝土的模板缝是规则的格子：转个角度再取一次会出斜缝，不做防重复（antiTile: false）。
  // panels：贴图一格里有几块板（水渍按整块板来，停在板缝上）
  ceiling: { id: 'ceiling_panels', strength: 1, patch: 0.06, sheen: 0.12, antiTile: false, panels: 2 },
  garageSoffit: { id: 'formed_concrete', strength: 1, meters: 2.4, normal: 0.6, patch: 0.1, sheen: 0.16, antiTile: false },
  floorPaint: { id: 'garage_concrete', strength: 0.8, meters: 4, normal: 0.45, patch: 0.06, sheen: 0.22, puddle: 1 },
  // ---- 下面几种只在游戏模式里叠（漫游里这些面照旧是纯色，见 materials.js）----
  // 都不做防重复（antiTile: false，电脑档少取一次颜色）：这些面小、碎，看不出重复；停电时还要多取一次大块噪声
  // 半亮的漆面（柜台、收银台、商亭、柱子的色带、管线）：抹灰的细纹压浅当漆面的橘皮和刷痕，粗糙度起伏大一点——手电扫过去高光是碎的，不是一整片
  satinGame: { id: 'painted_plaster', strength: 0.55, meters: 1.4, normal: 0.22, patch: 0.12, sheen: 0.3, repaint: 0.6, cavity: 0.04, antiTile: false },
  // 室内的金属（栏杆、卷帘箱、门框、设备外壳）：拉丝金属的划痕和拉丝纹
  metalGame: { id: 'brushed_metal', strength: 0.5, meters: 0.9, normal: 0.4, patch: 0.08, sheen: 0.24, cavity: 0.05, antiTile: false },
  // 车库的柱子、梁（结构混凝土刷了一层漆）：隧道混凝土的气孔、模板印透过漆面，法线深一点
  structure: { id: 'tunnel_concrete', strength: 0.85, meters: 2.2, normal: 0.75, patch: 0.14, sheen: 0.2, broad: 0.4, cavity: 0.1, antiTile: false },
  // 游戏自己的物件（巡逻车、发电机、配电柜、卷帘）：图集的漆面 / 金属纹只有一小块、拉到整件上是糊的，再按世界坐标叠一层
  // 车漆、钢板漆面要浅：抹灰的颗粒压到 0.25（深了像水磨石，不像漆），细节主要靠污垢和粗糙度起伏
  propPaint: { id: 'painted_plaster', strength: 0.25, meters: 1.1, normal: 0.1, patch: 0.1, sheen: 0.3, cavity: 0.02, antiTile: false },
  propMetal: { id: 'brushed_metal', strength: 0.45, meters: 0.8, normal: 0.35, patch: 0.08, sheen: 0.24, cavity: 0.05, antiTile: false },
});

/**
 * 自带 UV 的面层（materials.js 的 plaster / concrete 批次：楼梯间的墙、踏步、平台、梯段底板，地下室的清水混凝土墙）：
 * 贴图照旧按批次投的米制 UV 取，这里再叠 uvDetail（见下）。
 * tread：朝上的面（踏步、平台、楼面）换成水泥地面的纹理（墙上的抹灰 / 木模板纹铺在踏步上是一片平的）；
 * panel / contrast / scale：清水混凝土墙按 panel 米一块模板错开贴图（板缝、对拉螺栓孔不再在每面墙同一高度连成一线），
 * 墙上的板缝深浅压到 contrast、贴图放大 1/scale 倍（原样 37 厘米一道深缝，像刷了漆的木挂板；放大后 75 厘米一道，是大模板的拼缝）。
 */
export const UV_SURFACES = Object.freeze({
  plaster: { id: 'painted_plaster', patch: 0.16, sheen: 0.22, repaint: 1, broad: 0.2, tread: 'garage_concrete' },
  concrete: { id: 'formed_concrete', patch: 0.1, sheen: 0.16, panel: 2.4, contrast: 0.5, scale: 0.5, tread: 'garage_concrete' },
});
/** 踏步、平台上的水泥纹理：铺多大（米）、多深、法线多深 */
export const TREAD = Object.freeze({ meters: 1.6, strength: 0.6, normal: 0.55 });

export function pbrOptions(asset, normalStrength = 0.35) {
  // 省内存档没有法线、粗糙度贴图（只有颜色）
  return { map: asset.maps.color, normalMap: asset.maps.normal || null,
    roughnessMap: asset.maps.roughness || null, normalScale: new THREE.Vector2(normalStrength, normalStrength) };
}

/** 楼面一律按米制坐标取样，不受 ShapeGeometry 或旧局部 UV 缩放影响。 */
export function metricFloor(mat, asset, colorAsset = asset) {
  mat.onBeforeCompile = (shader) => {
    // 按世界坐标取样（乘 modelMatrix）：省内存档把批次的顶点坐标压成了归一化整数，position 不再是米。
    // 省内存档没有法线、粗糙度贴图：对应的 varying 不存在，要按宏判断，不然着色器编译失败、整块地面不画。
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      vec4 surfaceWorld = modelMatrix * vec4(position, 1.0);
      vec2 surfaceUv = vec2(surfaceWorld.x, -surfaceWorld.z) / vec2(${asset.meters[0].toFixed(3)}, ${asset.meters[1].toFixed(3)});
      vec2 surfaceColorUv = vec2(surfaceWorld.x, -surfaceWorld.z) / vec2(${colorAsset.meters[0].toFixed(3)}, ${colorAsset.meters[1].toFixed(3)});
      #ifdef USE_MAP
        vMapUv = surfaceColorUv;
      #endif
      #ifdef USE_NORMALMAP
        vNormalMapUv = surfaceUv;
      #endif
      #ifdef USE_ROUGHNESSMAP
        vRoughnessMapUv = surfaceUv;
      #endif
      #ifdef USE_EMISSIVEMAP
        vEmissiveMapUv = surfaceColorUv;
      #endif
    `);
  };
  mat.customProgramCacheKey = () => `metric-floor-${asset.id}-${colorAsset.id}`;
  return mat;
}

const srgbToLinear = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };

// ---------------------------------------------------------------------------------------------------------
// 纯色面的世界坐标细节（worldDetail / worldWear）。
// 楼里的墙、天花、楼板、混凝土大多是按顶点色画的盒子，没有 UV。以前只按世界坐标投一张颜色贴图：手电一照还是一片平涂。
// 现在按档位叠几层，全部在像素着色器里算，不加顶点数据：
//   · 法线：同一套 CC0 扫描的法线贴图，按投影轴给出切线（投影 u 方向 = 切线，v 方向 = 副切线，正好是 dP/du、dP/dv），
//     贴图法线的 xy 沿切线、副切线叠到几何法线上（UDN 混合）——手电斜着扫过墙面，抹灰、混凝土的起伏会拉出明暗。
//   · 粗糙度：贴图深的地方（坑、毛面）粗一点，再按大块噪声上下浮动——光斑里有的地方哑、有的地方泛一点光。
//   · 防重复：电脑档在另一个比例、转过一个角度的位置再取一次，按低频噪声混合，长走廊的墙上看不出一格格的重复。
//     手机档不多取样，靠大块深浅和细纹理深浅的起伏把重复打散。
//   · 大块变化：一张程序生成的 256² 低频噪声图（macroNoise），通道分别是 补漆斑块 / 水渍与污斑 / 竖向流痕 / 防重复权重。
//   · 停电污垢（只在丧尸围城）：materials.js 按供电（power）设 wdGrime。墙根一圈脏（离脚下地面越近越脏）、竖向流痕、
//     天花上的水渍圈、地面的灰；整体旧一点、黄一点、哑一点。漫游、白天 wdGrime 是 0，画面和以前一样干净。
// 每像素多取样几次（基线是 1 次颜色）：compact 不做；standard / rich（手机）+2（法线、大块噪声）；
// full（电脑）+4（颜色两次、细法线 + 低频法线、大块噪声；贴图有粗糙度时再 +1）。
// 自带 UV 的楼梯间 / 混凝土面（uvDetail）：手机 +2（大块噪声；朝上的面再取一次水泥颜色），电脑墙面 +2（大块噪声、低频法线）、
// 朝上的面 +3（大块噪声、水泥颜色和法线）。数一数见 detailFetches()。
// ---------------------------------------------------------------------------------------------------------

/** 大块噪声图铺多大（米）。256 像素铺 16 米：一格 6 厘米，流痕一条 15 厘米宽左右 */
export const MACRO_METERS = 16;
/** 玩家站着时眼睛离地多高（和 layout/nav.js 的 NAV.eye 一致）：用相机高度估脚下地面，墙根的脏按这个算 */
export const DETAIL_EYE = 1.62;
/** 估地面高度时的平滑时间（秒）：跳一下、蹲一下，墙根那圈脏不跟着上下跳 */
export const FLOOR_TAU = 0.45;

/** 相机竖直方向要「停稳」多久（秒）才认新的地面：一路走楼梯、跳起来的时候墙根那圈脏不跟着人往上爬 */
export const FLOOR_STILL = 0.3;
/** 比当前估计低这么多以内（米）的下沉不认：蹲下（眼睛低 0.72 米）、滑铲，脏的那一圈不该跟着往下掉 */
export const FLOOR_DIP = 0.8;

/** 所有细节材质共用的几个 uniform：停电污垢的强度、玩家脚下地面的高度（世界 y）、大块噪声图；
 * wear：游戏里平时就有的一层旧（零点突围白天：墙根一点脏、地上一点灰；漫游里没有这个 uniform 的着色器） */
const WD = { grime: { value: 0 }, floorY: { value: 0 }, macro: { value: null }, wear: { value: 0 } };
const floorTrack = { y: null, cam: null, still: 0, chase: false, t: 0, frame: -1 };
const clamp01 = (v) => Math.max(0, Math.min(1, +v || 0));

/** 停电污垢的强度（0 = 干净，1 = 断电的楼）。materials.js 按供电设。 */
export function setWorldGrime(v) {
  WD.grime.value = clamp01(v);
  if (!(WD.grime.value > 0) && !(WD.wear.value > 0)) floorTrack.y = floorTrack.cam = null;
  return WD.grime.value;
}
/** 游戏里平时那层旧（0–1）。materials.js 在游戏模式里设 GAME_WEAR，漫游是 0。 */
export function setWorldWear(v) {
  WD.wear.value = clamp01(v);
  if (!(WD.grime.value > 0) && !(WD.wear.value > 0)) floorTrack.y = floorTrack.cam = null;
  return WD.wear.value;
}
export const worldWearLevel = () => WD.wear.value;

/**
 * 游戏模式（零点突围、丧尸围城：createApp 的 game: 'jimao'，materials.js 设）。一页只进一个模式，所以是模块级的开关：
 * 开着的时候 worldDetail / worldWear / uvDetail 叠「游戏版」的着色器（积水、返潮、漏水流痕、烟熏、常走的路磨亮、粗糙度起伏），
 * 省内存档也叠一份纯算术（不取贴图）的精简版；漫游关着，编出来的着色器、缓存键和以前一字不差。
 * surfaces：loadSurfaceTextures 的结果（游戏自己的物件——巡逻车、发电机、卷帘——按 detailFor 叠细节时用）。
 */
let GAME = null;
export function setDetailGame(on, surfaces = null) { GAME = on ? { surfaces } : null; return !!GAME; }
export const detailGame = () => !!GAME;
export const detailSurfaces = () => GAME?.surfaces || null;
export const worldGrime = () => WD.grime.value;
/** 调试 / 测试：当前停电污垢强度和估出来的脚下地面高度 */
export const worldDetailState = () => ({ grime: WD.grime.value, floorY: WD.floorY.value, tracked: floorTrack.y });

/**
 * 指数平滑一步：目标 = 相机 y − 站姿眼高。一下差出 2.5 米以上直接跳过去。纯函数，返回新的估计值。
 */
export function trackFloor(prev, cameraY, dt, tau = FLOOR_TAU, eye = DETAIL_EYE) {
  const target = cameraY - eye;
  if (prev == null || !Number.isFinite(prev) || Math.abs(target - prev) > 2.5) return target;
  return prev + (target - prev) * (1 - Math.exp(-Math.max(0, Math.min(0.1, dt)) / tau));
}

/**
 * 按相机高度估玩家脚下的地面（墙根那圈停电污垢按它画）。只在相机竖直方向停稳 FLOOR_STILL 秒以后才慢慢挪过去：
 * 爬楼梯的一路上，脏的那一圈留在出发那层的墙根，不会顺着梯段的墙跟人一起往上滑；跳起来、落地也不动。
 * 比估计低一点点（蹲下、滑铲）不认。一帧里差出 1.2 米以上（传送、过场镜头切回）直接跳过去；
 * 坐电梯是连续移动，停稳后慢慢挪过去——差得远的时候新楼层墙根的脏是从无到有淡入的，不会一条线扫过墙面。
 * 纯函数：s = { y, cam, still, chase }（第一次传 null），返回新的状态。
 */
export function stepFloor(s, cameraY, dt, eye = DETAIL_EYE) {
  const target = cameraY - eye;
  if (!Number.isFinite(target)) return s;
  if (!s || s.y == null || !Number.isFinite(s.y) || s.cam == null) return { y: target, cam: cameraY, still: 0, chase: false };
  const step = Math.max(0, Math.min(0.1, +dt || 0));
  const dy = cameraY - s.cam;
  if (Math.abs(dy) > 1.2) return { y: target, cam: cameraY, still: 0, chase: false };
  const still = Math.abs(dy) <= 0.3 * Math.max(step, 1e-3) ? s.still + step : 0;
  let y = s.y, chase = !!s.chase;
  // chase：已经认了新地面、正在挪过去——从上往下挪到最后那 0.8 米也要挪完（不然坐电梯下楼会停在半空）
  if (still >= FLOOR_STILL && (chase || target > y || y - target >= FLOOR_DIP)) {
    y += (target - y) * (1 - Math.exp(-step / FLOOR_TAU));
    chase = Math.abs(target - y) > 0.05;
  }
  return { y, cam: cameraY, still, chase };
}

/** 画每个细节材质之前（每帧只算一次）：停电时更新脚下地面的高度。不停电什么都不做。 */
function updateFloor(renderer, scene, camera) {
  if (!(WD.grime.value > 0 || WD.wear.value > 0) || !camera?.matrixWorld) return;
  const frame = renderer?.info?.render?.frame ?? 0;
  if (frame === floorTrack.frame && floorTrack.y != null) return;
  floorTrack.frame = frame;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const next = stepFloor(floorTrack, camera.matrixWorld.elements[13], (now - floorTrack.t) / 1000);
  floorTrack.y = next.y; floorTrack.cam = next.cam; floorTrack.still = next.still; floorTrack.chase = next.chase;
  floorTrack.t = now;
  WD.floorY.value = floorTrack.y;
}

/** 可复现的随机数（mulberry32） */
function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 一层可平铺的值噪声：横向 px 格、纵向 py 格铺满整张图，按权重 w 加到 acc 上（平滑插值，首尾相接） */
function addNoise(acc, size, px, py, w, rand) {
  const lat = new Float32Array(px * py);
  for (let i = 0; i < lat.length; i++) lat[i] = rand();
  const axis = (cells) => {
    const i0 = new Int32Array(size), i1 = new Int32Array(size), f = new Float32Array(size);
    for (let x = 0; x < size; x++) { const u = (x + 0.5) * cells / size, i = Math.floor(u), t = u - i; i0[x] = i % cells; i1[x] = (i + 1) % cells; f[x] = t * t * (3 - 2 * t); }
    return { i0, i1, f };
  };
  const X = axis(px), Y = axis(py);
  for (let y = 0; y < size; y++) {
    const r0 = Y.i0[y] * px, r1 = Y.i1[y] * px, fy = Y.f[y], row = y * size;
    for (let x = 0; x < size; x++) {
      const a = lat[r0 + X.i0[x]], b = lat[r0 + X.i1[x]], c = lat[r1 + X.i0[x]], d = lat[r1 + X.i1[x]], fx = X.f[x];
      const top = a + (b - a) * fx, bottom = c + (d - c) * fx;
      acc[row + x] += w * (top + (bottom - top) * fy);
    }
  }
  return acc;
}

/** 按直方图拉平到 0–1 均匀分布：着色器里的阈值就是百分位（0.9 = 最高的一成），各通道好调 */
function equalize(acc) {
  const n = acc.length;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { const v = acc[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const bins = 1024, cdf = new Float32Array(bins + 1), k = (bins - 1) / Math.max(1e-6, hi - lo);
  for (let i = 0; i < n; i++) cdf[((acc[i] - lo) * k + 0.5) | 0]++;
  // cdf[b] = 落在 b 之前（不含 b）的个数 + 半个 b 本身：拉平后的值在格子中间，不偏
  let run = 0;
  for (let b = 0; b <= bins; b++) { const c = cdf[b]; cdf[b] = (run + c * 0.5) / n; run += c; }
  for (let i = 0; i < n; i++) {
    const p = (acc[i] - lo) * k, b = p | 0, f = p - b;
    acc[i] = cdf[b] + (cdf[b + 1 > bins ? bins : b + 1] - cdf[b]) * f;
  }
  return acc;
}

const smooth01 = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * 分步生成大块噪声（每一步是一层噪声，几毫秒）：先在 out 里填好「中性值」，最后一步才写真正的像素。
 * R：补漆斑块、深浅不匀（低频）；G：水渍、污斑（中低频，另一组随机数）；
 * B：竖向流痕（横向密、纵向很疏的噪声，取最高的一小撮，再按一层低频噪声成片出现；一格约 17 厘米宽——太细会像一道道划痕，不像水流过的印子）；
 * A：防重复的混合权重（低频）。
 * 纵向（图的行）对应墙上的世界 y：流痕是竖的。
 */
export function* macroNoiseSteps(size, seed, out) {
  const rand = mulberry(seed), n = size * size;
  const spec = { R: [[3, 3, 0.5], [6, 6, 0.25], [12, 12, 0.15], [24, 24, 0.1]], G: [[4, 4, 0.45], [8, 8, 0.3], [16, 16, 0.15], [32, 32, 0.1]],
    S: [[96, 6, 0.7], [96, 17, 0.3]], Sg: [[9, 3, 0.7], [18, 6, 0.3]], A: [[3, 3, 0.7], [6, 6, 0.3]] };
  const ch = {};
  for (const [name, octaves] of Object.entries(spec)) {
    const acc = new Float32Array(n);
    for (const [px, py, w] of octaves) { addNoise(acc, size, px, py, w, rand); yield; }
    ch[name] = equalize(acc); yield;
  }
  const { R, G, S, Sg, A } = ch;
  for (let i = 0; i < n; i++) {
    const streak = smooth01(0.86, 0.98, S[i]) * smooth01(0.45, 0.85, Sg[i]);
    out[i * 4] = (R[i] * 255 + 0.5) | 0; out[i * 4 + 1] = (G[i] * 255 + 0.5) | 0;
    out[i * 4 + 2] = (streak * 255 + 0.5) | 0; out[i * 4 + 3] = (A[i] * 255 + 0.5) | 0;
  }
}

/** 中性值：没有斑块、没有水渍和流痕、防重复权重一半——噪声还没算完时画面和不加这层差不多 */
export const MACRO_NEUTRAL = Object.freeze([128, 128, 0, 128]);
function neutralFill(out) { for (let i = 0; i < out.length; i += 4) out.set(MACRO_NEUTRAL, i); return out; }

/** 大块噪声图的像素（RGBA，size×size，可平铺），一次算完。纯函数，测试直接用。 */
export function macroNoise(size = 256, seed = 1207) {
  const out = neutralFill(new Uint8Array(size * size * 4));
  const steps = macroNoiseSteps(size, seed, out);
  while (!steps.next().done);
  return out;
}

/**
 * 大块噪声贴图（全页共用一张，256²，约 340 KB 显存含 mipmap）。没有 DOM（node 测试）时返回 null。
 * 一次算完要二三十毫秒（手机更久），所以先放中性值，再分十几步（每步一层噪声）在空闲时算完、上传一次。
 */
export function macroTexture() {
  if (WD.macro.value || typeof document === 'undefined') return WD.macro.value;
  const size = 256, data = neutralFill(new Uint8Array(size * size * 4));
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.name = 'world-detail/macro'; t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  WD.macro.value = t;
  // 写到另一块缓冲里，算完再整块换上：中途不会上传半张图
  const buffer = new Uint8Array(size * size * 4), work = macroNoiseSteps(size, 1207, buffer);
  const tick = () => {
    if (WD.macro.value !== t) return; // 中途被释放了
    if (!work.next().done) { setTimeout(tick, 0); return; }
    data.set(buffer); t.needsUpdate = true;
  };
  setTimeout(tick, 0);
  return t;
}
/** 释放大块噪声图（材质库一起不用了的时候；之后再要会重新生成） */
export function disposeWorldDetail() { WD.macro.value?.dispose(); WD.macro.value = null; floorTrack.y = null; }

/** 这一档做到哪一步：'off'（省内存档，材质照旧纯色）/ 'lite'（手机：+2 次取样）/ 'full'（电脑：+4 次取样）。用的时候现读 MEM。 */
export function worldDetailTier(mem = MEM) {
  if (!mem?.decor) return 'off';
  return mem.lite ? 'lite' : 'full';
}

/**
 * 世界法线 n 对应的投影：取哪根轴（'x' / 'y' / 'z'）、u 翻不翻号（s）、切线 T、副切线 B。
 * 和着色器里 faces 那段一一对应（测试用它验证六个面都是右手系：T × B = 面的法线）。
 */
export function detailFrame([x, y, z]) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  if (ay > Math.max(ax, az)) { const s = y >= 0 ? -1 : 1; return { axis: 'y', s, T: [s, 0, 0], B: [0, 0, 1] }; }
  if (ax > az) { const s = x >= 0 ? -1 : 1; return { axis: 'x', s, T: [0, 0, s], B: [0, 1, 0] }; }
  const s = z >= 0 ? 1 : -1;
  return { axis: 'z', s, T: [s, 0, 0], B: [0, 1, 0] };
}

const f3 = (v) => (+v).toFixed(4);
const v3 = (a) => `vec3(${a.map(f3).join(', ')})`;
const ROT = [Math.cos(0.66), Math.sin(0.66)]; // 防重复的第二次取样转过的角度（约 38°）
/** 低频法线：同一张法线贴图铺大约 3.7 倍（抹灰 2 米一格 → 7.4 米），5 米外细纹 mip 掉了，这层大起伏还在 */
export const BROAD_SCALE = 0.27;

/** 着色器里的小工具：按格子取一个 0–1 的随机数（格子编号是整数，sin 的精度够用，不闪） */
const HASH = 'float wdHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }';

/** 投影轴、切线、朝向（朝上 / 朝下 / 墙）：放在 <map_fragment> 前面（清水混凝土按模板块错开贴图要先知道是哪面墙） */
function facesChunk(v) {
  return `
    vec3 wdN = normalize(vDetailNormal);
    vec3 wdA = abs(wdN);
    vec2 wdP; vec3 wdT; vec3 wdB; float wdAxis;
    // 投影的 u 按面朝向翻个号，让 (切线, 副切线, 法线) 在六个面上都是右手系、切线正好是 dP/du：
    // 不翻的话一半的面（朝 +x、+y、-z）法线贴图的凹凸是反的，手电从一边照过来，坑看着像鼓包
    if (wdA.y > max(wdA.x, wdA.z)) { float s = wdN.y >= 0.0 ? -1.0 : 1.0; wdP = vec2(vDetailPos.x * s, vDetailPos.z); wdT = vec3(s, 0.0, 0.0); wdB = vec3(0.0, 0.0, 1.0); wdAxis = 0.0; }
    else if (wdA.x > wdA.z) { float s = wdN.x >= 0.0 ? -1.0 : 1.0; wdP = vec2(vDetailPos.z * s, vDetailPos.y); wdT = vec3(0.0, 0.0, s); wdB = vec3(0.0, 1.0, 0.0); wdAxis = 1.0 + step(0.0, wdN.x); }
    else { float s = wdN.z >= 0.0 ? 1.0 : -1.0; wdP = vec2(vDetailPos.x * s, vDetailPos.y); wdT = vec3(s, 0.0, 0.0); wdB = vec3(0.0, 1.0, 0.0); wdAxis = 3.0 + step(0.0, wdN.z); }
    float wdUp = smoothstep(0.6, 0.8, wdN.y), wdDown = smoothstep(0.6, 0.8, -wdN.y), wdWall = 1.0 - wdUp - wdDown;
    float wdDist = distance(vDetailPos, cameraPosition);${v.panel ? `
    // 清水混凝土：每 ${v.panel} 米一块模板，各块的贴图上下左右错开——板缝、螺栓孔不再在每面墙的同一高度连成一线；
    // 错开的地方是一道竖缝，正好是模板块之间的拼缝
    float wdPn = floor(wdP.x / ${f3(v.panel)} + 0.37) + wdAxis * 37.0;
    vec2 wdOff = vec2(wdHash(vec2(wdPn, 3.1)), wdHash(vec2(wdPn, 8.7))) * step(0.5, wdWall);` : ''}`;
}

/** 清水混凝土墙：放大、错开后的 UV 取颜色，墙上的板缝深浅压一压（朝上、朝下的面不动） */
function panelMapChunk(v) {
  return `#ifdef USE_MAP
    vec4 sampledDiffuseColor = texture2D( map, vMapUv * ${f3(v.scale)} + wdOff );
    sampledDiffuseColor.rgb = mix(${v3(v.meanLin)}, sampledDiffuseColor.rgb, mix(1.0, ${f3(v.contrast)}, step(0.5, wdWall)));
    diffuseColor *= sampledDiffuseColor;
  #endif`;
}

/** 补漆的方块：墙面按 1.7 × 1.15 米分格（各面墙错开），约六分之一的格子里有一块随机大小的补漆——硬边、略冷或略暖、漆面新一点 */
function repaintChunk(amount) {
  return `{
      vec2 wdQ = wdP / vec2(1.7, 1.15) + vec2(wdAxis * 0.37, wdAxis * 0.61);
      vec2 wdCell = floor(wdQ), wdF = fract(wdQ);
      float wdR1 = wdHash(wdCell), wdR2 = wdHash(wdCell + 17.3), wdR3 = wdHash(wdCell + 41.9);
      vec2 wdLo = vec2(0.04 + 0.3 * wdR2, 0.06 + 0.3 * wdR3), wdHi = min(wdLo + vec2(0.35 + 0.55 * wdR3, 0.3 + 0.6 * wdR2), vec2(0.97));
      vec2 wdIn2 = step(wdLo, wdF) * step(wdF, wdHi);
      float wdRep = wdIn2.x * wdIn2.y * step(0.84, wdR1) * wdWall * ${f3(amount)};
      wdMul *= mix(vec3(1.0), wdR2 > 0.5 ? vec3(1.045, 1.025, 0.985) : vec3(0.98, 1.0, 1.035), wdRep);
      wdRough -= 0.1 * wdRep;
    }`;
}

/** 大块深浅：补漆斑块（R）带一点色相（深的一片略暖、浅的一片略冷），粗糙度按另一个通道（A）上下浮动 ±sheen */
const patchChunk = (v) => `
    wdMul *= (1.0 + (wdM.r - 0.5) * ${f3(v.patch * 2)}) * mix(vec3(1.0), vec3(0.985, 1.0, 1.02), smoothstep(0.6, 0.95, wdM.r)) * mix(vec3(1.0), vec3(1.02, 1.0, 0.975), 1.0 - smoothstep(0.05, 0.4, wdM.r));
    wdRough += (wdM.a - 0.5) * ${f3(v.sheen * 2)};`;

/** 吊顶板的水渍：按整块板来（停在板缝上），一块板里一团淡黄褐、边上一圈深一点的水线。平时淡，停电时深 */
const panelStainChunk = (v) => `{
      vec2 wdTq = wdUv * ${f3(v.panels)}; vec2 wdTc = floor(wdTq), wdTf = fract(wdTq);
      vec2 wdSc = vec2(0.3) + 0.4 * vec2(wdHash(wdTc + 9.1), wdHash(wdTc + 5.3));
      float wdSr = 0.2 + 0.28 * wdHash(wdTc + 12.7);
      float wdSd = length(wdTf - wdSc) + (wdM.g - 0.5) * 0.32;
      float wdSin = (1.0 - smoothstep(wdSr - 0.012, wdSr, wdSd)) * step(0.86, wdHash(wdTc + 3.7)) * wdDown;
      float wdTide = smoothstep(wdSr - 0.055, wdSr - 0.01, wdSd) * wdSin;
      float wdSk = 0.3 + 0.7 * wdGrime;
      wdMul *= mix(vec3(1.0), vec3(0.94, 0.9, 0.8), wdSin * wdSk);
      wdMul *= mix(vec3(1.0), vec3(0.8, 0.71, 0.58), wdTide * wdSk);
      wdRough -= 0.06 * wdSin;
    }`;

/**
 * 停电污垢：墙根一圈脏（离脚下地面 0–0.8 米，高低不齐，带棕灰色——深绿的墙裙、深色地砖上也看得出来），
 * 墙地交接处最深；竖向流痕（高处浓、往下淡，矮处也有一点）；成片的污斑；天花水渍、整体发灰；
 * 地面的灰积成一片一片（大块噪声高的地方），常走的地方（大块噪声低）干净些。
 */
const GRIME = `
    float wdH = vDetailPos.y - wdFloorY;
    // 只算脚下这一层的墙根（往下 0.4 米以外是楼下那层、中庭里看到的下面几层，不算）
    float wdIn = smoothstep(-0.4, -0.05, wdH);
    // 脏的那一圈高低不齐：拖把水、鞋踢、靠墙堆过东西——高度按大块噪声在 0.18–0.78 米之间起伏，上沿是一团一团的
    float wdBand = 0.2 + 0.6 * wdM.g * (0.35 + 0.65 * wdM.r);
    float wdLow = (1.0 - smoothstep(0.0, wdBand, wdH)) * wdIn;
    float wdHaze = (1.0 - smoothstep(0.0, 1.5, wdH)) * wdIn;
    // 墙和地面交接的那一线积灰最深（12 厘米内）
    float wdContact = (1.0 - smoothstep(0.0, 0.12, wdH)) * wdIn;
    float wdBlot = smoothstep(0.45, 0.95, wdM.g);
    // 流痕：高处的浓（从窗台、管井、楼板缝漏下来），往下淡；矮处留一点（溅上去的泥水）
    float wdStreak = wdM.b * (0.22 + 0.4 * smoothstep(0.2, 2.0, wdH));
    wdDirt = wdWall * (wdLow * (0.45 + 0.3 * wdBlot) + wdHaze * 0.16 + wdContact * 0.4 + wdStreak + wdBlot * 0.18)
      + wdDown * (wdStain * 0.25 + wdBlot * 0.15 + 0.08);
    wdDirt = min(wdDirt, 0.85) * wdGrime;
    // 地面的灰：一片一片（R 高的地方），常走的路上（A 低）干净；整片只有薄薄一层
    float wdDrift = smoothstep(0.5, 0.92, wdM.r) * (0.55 + 0.45 * wdBlot) * smoothstep(0.2, 0.55, wdM.a);
    wdDust = wdUp * wdGrime * (0.04 + 0.42 * wdDrift + 0.08 * wdBlot);
    wdMul *= mix(vec3(1.0), vec3(0.9, 0.86, 0.78), wdGrime);
    wdRough += wdDirt * 0.45 + wdDust * 0.6 + wdGrime * 0.05;`;

/** 最后上色：细纹理 / 大块变化（wdMul），污垢往棕灰色上混（深色面也变色，不只是更黑），地面的灰往灰褐色上混 */
const APPLY = `
    vec3 wdCol = diffuseColor.rgb * wdMul;
    wdCol = mix(wdCol, wdCol * vec3(0.42, 0.36, 0.28) + vec3(0.035, 0.028, 0.018), wdDirt);
    diffuseColor.rgb = mix(wdCol, vec3(0.3, 0.28, 0.25), wdDust);`;
/** 游戏版的最后上色：磨穿了漆的地方（wdBare）先换成底下的灰水泥，再上污垢和灰 */
const APPLY_GAME = APPLY.replace('vec3 wdCol = diffuseColor.rgb * wdMul;', 'vec3 wdCol = mix(diffuseColor.rgb * wdMul, vec3(0.2, 0.195, 0.185), wdBare);');

// ---------------------------------------------------------------------------------------------------------
// 游戏版（只在游戏模式里编进去，见 setDetailGame）。停电（wdGrime）越深越明显；零点突围白天只有 wdWear 那一层薄薄的旧（不积水）：
//   · 积水：地面上一片片的水洼（世界坐标定死，每局一样）——中间是一汪水：颜色深、粗糙度压到 0.06、法线抹平（地砖缝、混凝土的起伏被水面盖住），
//     手电、应急灯照过去是一道清楚的反光；外面一圈是湿印子（深一点、半亮），再外面一圈是水干了留下的泥。
//   · 返潮：墙根一截颜色深、略亮（湿的），上沿一道褐色的盐碱水线，高低不齐（0.3–1.15 米）。
//   · 漏水流痕：竖向流痕更深、更湿（粗糙度低：手电扫过去流痕是亮的一道）。
//   · 烟熏：成片的熏黑，往上越浓，天花板上也有。
//   · 常走的路：地面上大块噪声低的那几条，灰被踩掉、磨得发亮。
//   · 粗糙度起伏：再叠一层中频（1–2 米）的粗糙度起伏——手电的光斑落在墙上、地上是碎的，不是一整片均匀的亮。
// 省内存档（tier 'off'）不取贴图：大块噪声换成纯算术的值噪声（无 sin 的整数哈希，每次 4 个角），每像素十几次乘加。
// ---------------------------------------------------------------------------------------------------------

/**
 * 积水：第二次取大块噪声（铺 scale 米一格、转过 37°，和第一次不对齐），G、A 两个通道按 mix 混成积水场 f = g·mix + a·(1 − mix)；
 * f 过了 core 是水（core[0] → core[1] 渐变），过了rim 是湿印子。rough / dampRough：水面、湿印子的粗糙度；dark / dampDark：颜色乘多少。
 * 百分位见测试（积水约占地面一成，湿印子再一成多）。
 */
export const PUDDLE = Object.freeze({ scale: 6.5, mix: 0.7, core: Object.freeze([0.8, 0.84]), rim: Object.freeze([0.68, 0.8]), rough: 0.06, dampRough: 0.34, dark: 0.66, dampDark: 0.8 });
/** 游戏版的积水、返潮、烟熏、磨穿这些只算多少米以内（再往外 8 米淡出）：远处看不清，省下第二次取样和那一大段算术 */
export const GAME_NEAR = 32;
/** 游戏模式平时那层旧有多深（wdWear）：零点突围白天的墙根、地面 */
export const GAME_WEAR = 0.3;
/** 积水场（和着色器同一个式子）：g、a 是大块噪声第二次取样的两个通道（0–1）。纯函数 */
export const puddleField = (g, a, P = PUDDLE) => g * P.mix + a * (1 - P.mix);
/** 这一点有多少水（0–1）、多湿（0–1）。纯函数，测试用来数覆盖率 */
export function puddleAt(field, P = PUDDLE) { return { water: smooth01(P.core[0], P.core[1], field), damp: smooth01(P.rim[0], P.rim[1], field) }; }

/** 纯算术的值噪声（省内存档用；有贴图的档位里只拿 wdHash4 给车漆的锈点）：4 个角各一次整数哈希，平滑插值，四个通道互不相关 */
const NOISE = `
vec4 wdHash4(vec2 p) { vec4 p4 = fract(p.xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
vec4 wdVnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wdHash4(i), wdHash4(i + vec2(1.0, 0.0)), f.x), mix(wdHash4(i + vec2(0.0, 1.0)), wdHash4(i + vec2(1.0, 1.0)), f.x), f.y); }`;

/** 第一次大块噪声：有贴图的档位取 wdMacro；省内存档按值噪声现算（拉到大致均匀分布，阈值还是百分位），竖向流痕另算一层（只在墙上） */
function macroChunk(v) {
  const stain = 'float wdStain = smoothstep(0.83, 0.9, wdM.g) * (1.0 - 0.55 * smoothstep(0.9, 0.98, wdM.g));';
  if (!v.cheap) return `vec4 wdM = texture2D(wdMacro, wdP * ${f3(1 / MACRO_METERS)} + vec2(0.13, 0.41));
    ${stain}`;
  // 一层就够（4 个角的哈希）：省内存档的手机按每像素的算术算账——墙上连流痕、积水场一共三层，地面连磨穿三层
  return `vec4 wdM = smoothstep(0.15, 0.85, wdVnoise(wdP * 0.42 + vec2(0.13, 0.41)));
    wdM.b = 0.0;
    if (wdWall > 0.5) wdM.b = smoothstep(0.74, 0.94, wdVnoise(vec2(wdP.x * 6.0, wdP.y * 0.37)).x) * smoothstep(0.35, 0.75, wdM.g);
    ${stain}`;
}
/** 第二次大块噪声（积水、返潮高度、烟熏、粗糙度起伏）：另一个比例、转过 37° */
function macro2Chunk(v) {
  const uv = `mat2(0.8, 0.6, -0.6, 0.8) * wdP * ${f3(1 / PUDDLE.scale)}`;
  return v.cheap ? `vec4 wdN2 = smoothstep(0.2, 0.8, wdVnoise(${uv} * 4.0 + vec2(3.7, 8.1)));`
    : `vec4 wdN2 = texture2D(wdMacro, ${uv} + vec2(0.37, 0.19));`;
}
/** 游戏版的污垢：原来那段按 wdG（= max(停电, 平时那层旧)）算，再加返潮、漏水、烟熏、积水、常走的路、粗糙度起伏 */
function gameGrime(v) {
  const P = PUDDLE, pud = +(v.puddle || 0);
  const extra = `${macro2Chunk(v)}
    float wdDampH = 0.3 + 0.85 * wdN2.g;
    float wdDampW = (1.0 - smoothstep(wdDampH - 0.18, wdDampH, wdH)) * smoothstep(0.4, 0.6, wdM.g) * wdWall * wdIn;
    float wdTideL = smoothstep(wdDampH - 0.16, wdDampH - 0.04, wdH) * wdDampW;
    float wdLeak = wdM.b * wdWall * (0.35 + 0.65 * smoothstep(0.4, 2.4, wdH));
    float wdSoot = smoothstep(0.88, 0.99, wdN2.r) * max(wdWall * smoothstep(0.2, 2.4, wdH), wdDown * 0.4);
    float wdPath = (1.0 - smoothstep(0.12, 0.4, wdM.a)) * wdUp;
    ${pud > 0 ? `// 积水（只在停电时）：f 是积水场，水洼外面一圈湿印子，再外面一圈泥
    float wdPf = wdN2.g * ${f3(P.mix)} + wdN2.a * ${f3(1 - P.mix)};
    wdDampF = smoothstep(${f3(P.rim[0])}, ${f3(P.rim[1])}, wdPf) * wdUp * wdGrime * ${f3(pud)};
    wdPud = smoothstep(${f3(P.core[0])}, ${f3(P.core[1])}, wdPf) * wdUp * wdGrime * ${f3(pud)};
    float wdMud = smoothstep(${f3(P.rim[0] - 0.06)}, ${f3(P.rim[0])}, wdPf) * (1.0 - wdDampF) * wdUp * wdGrime;
    wdDust = wdDust * (1.0 - wdPud) + wdMud * 0.22;
    wdMul *= mix(vec3(1.0), vec3(${f3(P.dampDark)}), wdDampF) * mix(1.0, ${f3(P.dark)}, wdPud);` : ''}
    wdDust *= 1.0 - wdPath * 0.8;${v.wearOnly ? `
    // 自带贴图的楼面：贴图深的颗粒、缝（石子、砖缝）粗一点、浅的光一点——手电的高光在地上是碎的（贴图颜色已经乘过材质色，除回去）
    float wdTexL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / max(dot(diffuse, vec3(0.2126, 0.7152, 0.0722)), 0.02);
    wdRough += (0.73 - wdTexL) * 0.5 * wdG;` : `
    // 朝上的漆面磨穿：车道的标线、地坪漆、台面上一块块磨掉了漆，露出底下灰色的水泥（两次大块噪声各取一个通道混起来，不再多算噪声）
    float wdScuff = smoothstep(0.62, 0.86, wdN2.r * 0.5 + wdM.g * 0.5) * wdUp * wdG;
    wdBare = wdScuff * 0.75;
    wdRough += wdScuff * 0.2;`}
    wdMul *= mix(vec3(1.0), vec3(0.7, 0.7, 0.68), wdDampW * wdGrime);
    wdMul *= mix(vec3(1.0), vec3(0.66, 0.56, 0.44), wdTideL * wdGrime * 0.7);
    wdMul *= mix(vec3(1.0), vec3(0.55, 0.5, 0.44), wdLeak * wdGrime * 0.8);
    wdMul *= mix(vec3(1.0), vec3(0.26, 0.24, 0.22), wdSoot * wdGrime * 0.7);
    wdRough += ((wdN2.a - 0.5) * 0.4 + (wdM.r - 0.5) * 0.2 - wdPath * 0.18) * wdG
      + (0.25 * wdSoot - 0.35 * wdDampW - 0.3 * wdLeak) * wdGrime;`;
  // 这些只算 NEAR 米以内（24 米起淡出）：远处一个像素盖好几块，水洼、返潮、烟熏都看不清，中庭里抬头一看全是远处的楼板和栏杆——
  // 白算一次取样加一大段算术。远处照旧有原来那层污垢
  return `${GRIME.replace(/wdGrime/g, 'wdG')}
    if (wdDist < ${f3(GAME_NEAR)}) {
      float wdNear = 1.0 - smoothstep(${f3(GAME_NEAR - 8)}, ${f3(GAME_NEAR)}, wdDist);
      float wdGn = wdGrime * wdNear, wdGw = wdG * wdNear;
      ${extra.replace(/\bwdGrime\b/g, 'wdGn').replace(/\bwdG\b/g, 'wdGw')}
    }`;
}
/** 游戏版的粗糙度：湿印子最多到 dampRough、水面拉到 rough */
const GAME_ROUGH = `
    roughnessFactor = min(roughnessFactor, mix(1.0, ${f3(PUDDLE.dampRough)}, wdDampF));
    roughnessFactor = mix(roughnessFactor, ${f3(PUDDLE.rough)}, wdPud);`;
/**
 * 游戏版：积水处的环境反射压到四成。环境图是一张通用的亮房间（不是这片黑车库），水面粗糙度 0.06、掠射角菲涅尔接近 1，
 * 照原样反射出来是一汪汪发白的牛奶；手电、应急灯这些直射光的高光不动（那是要的反光）。
 */
const GAME_LIGHTS = `#include <lights_fragment_end>
    reflectedLight.indirectSpecular *= 1.0 - 0.6 * max(wdPud, wdDampF * 0.5);`;
/** 游戏版的法线：水面把细节法线抹平（回到几何法线），再加一点点水纹（波长 1.5 米上下、幅度 1.2%）——反光是一道微微弯的亮影，不是死板的镜面点，也不碎成锡纸 */
const GAME_NORMAL = `
    if (wdPud > 0.001) {
      vec2 wdRp = vDetailPos.xz * 4.0;
      vec2 wdRi = vec2(sin(wdRp.x + 1.7 * sin(wdRp.y * 0.7)), sin(wdRp.y * 1.3 + 1.3 * sin(wdRp.x * 0.6))) * 0.012;
      normal = normalize(mix(normal, nonPerturbedNormal, wdPud) + (viewMatrix * vec4(wdRi.x, 0.0, wdRi.y, 0.0)).xyz * wdPud);
    }`;

/**
 * 着色器片段（纯函数，测试直接看）。三种：
 *   detail（纯色材质，worldDetail）：v = { map, normal, roughMap, antiTile, broad, strength, inv, gain, ns, patch, sheen, repaint, panels, cavity }；
 *   wear（自带贴图的楼面、住宅墙，worldWear）：v = { wearOnly: true }；
 *   uv（楼梯间的抹灰 / 清水混凝土批次，uvDetail）：v = { uv: true, patch, sheen, repaint, broad, tread, treadNormal, gainT, panel, contrast, meanLin }。
 * 返回 { pars, faces, map, color, rough, normal, normalMap }：pars 插在 <common> 后；faces 插在 <map_fragment> 前（没有就并进 color）；
 * map 非空时替换 <map_fragment>；color、rough、normal 分别插在 <color_fragment>、<roughnessmap_fragment>、<normal_fragment_maps> 后；
 * normalMap 为真时 <normal_fragment_maps> 本身也换掉（法线贴图按错开后的 UV 取）。
 */
export function worldDetailChunks(v) {
  const [c, s] = ROT;
  const pars = ['varying vec3 vDetailPos;', 'varying vec3 vDetailNormal;', 'uniform sampler2D wdMacro;', 'uniform float wdGrime;', 'uniform float wdFloorY;', HASH,
    v.map ? 'uniform sampler2D wdMap;' : '', v.normal ? 'uniform sampler2D wdNormalMap;' : '', v.roughMap ? 'uniform sampler2D wdRoughMap;' : '',
    v.tread ? 'uniform sampler2D wdTreadMap;' : '', v.treadNormal ? 'uniform sampler2D wdTreadNormal;' : '',
    v.game ? 'uniform float wdWear;' : '', v.game ? NOISE : ''].filter(Boolean).join('\n');
  const faces = facesChunk(v);
  const macro = `vec4 wdM = texture2D(wdMacro, wdP * ${f3(1 / MACRO_METERS)} + vec2(0.13, 0.41));
    float wdStain = smoothstep(0.83, 0.9, wdM.g) * (1.0 - 0.55 * smoothstep(0.9, 0.98, wdM.g));`;
  // 游戏版（v.game）：污垢按 wdG = max(停电, 平时那层旧) 算，再叠积水、返潮这些（gameGrime）；漫游的变体没有 game，片段和以前一字不差
  const G = !!v.game;
  const head = 'float wdRough = 0.0, wdDust = 0.0, wdDirt = 0.0;' + (G ? `
    float wdPud = 0.0, wdDampF = 0.0, wdBare = 0.0;
    float wdG = max(wdGrime, wdWear);` : '');
  const when = G ? 'wdG > 0.001' : 'wdGrime > 0.001', grime = G ? gameGrime(v) : GRIME;
  let color, normal = '';
  if (v.wearOnly || v.cheap) {
    // 自带贴图的材质（楼面、住宅墙）：只在停电时叠污垢，平时不多取样（按 uniform 分支跳过，整批像素走同一边）。
    // 省内存档的游戏版（cheap）也是这个样子：大块噪声在分支里按值噪声现算，一次贴图也不取
    color = `
    ${head}
    vec3 wdMul = vec3(1.0);
    if (${when}) {
      ${G ? macroChunk(v) : macro}
      ${grime}
    }${G ? APPLY_GAME : APPLY}`;
  } else if (v.uv) {
    // 楼梯间的抹灰、清水混凝土（批次投好的米制 UV，贴图在 <map_fragment> 里已经取了）：叠大块变化、补漆、踏步的水泥纹理、低频法线、停电污垢
    color = `
    ${macro}
    ${head}
    vec3 wdMul = vec3(1.0);${patchChunk(v)}
    ${v.repaint ? repaintChunk(v.repaint) : ''}
    vec2 wdTn = vec2(0.0), wdNb = vec2(0.0);
    ${v.tread ? `// 朝上的面（踏步、平台、楼面）：水泥地面的深浅和抹痕（只有朝上的像素取样）
    if (wdUp > 0.01) {
      vec2 wdTuv = wdP * ${f3(1 / TREAD.meters)} + vec2(0.21, 0.63);
      vec3 wdTc = texture2D(wdTreadMap, wdTuv).rgb * ${v3(v.gainT)};
      wdMul *= mix(vec3(1.0), wdTc, ${f3(TREAD.strength)} * wdUp * (0.75 + 0.5 * wdM.r));
      wdRough += (0.5 - 0.5 * dot(wdTc, vec3(0.2126, 0.7152, 0.0722))) * 0.3 * wdUp;
      ${v.treadNormal ? 'wdTn = (texture2D(wdTreadNormal, wdTuv).xy * 2.0 - 1.0) * wdUp;' : ''}
    }` : ''}
    ${v.broad ? `#ifdef USE_NORMALMAP
    // 低频法线：墙上的抹灰按 ${f3(1 / BROAD_SCALE)} 倍再取一次（远处还看得出抹刀的大起伏）
    if (wdWall > 0.5 && wdDist < 45.0) wdNb = texture2D(normalMap, wdP * ${f3(BROAD_SCALE * v.inv)} + vec2(0.37, 0.71)).xy * 2.0 - 1.0;
    #endif` : ''}
    if (${when}) {
      ${grime}
    }${G ? APPLY_GAME : APPLY}`;
    if (v.treadNormal || v.broad) normal = `{
      vec2 wdXY = wdTn * ${f3(TREAD.normal)} + wdNb * ${f3(v.broad || 0)} * (1.0 - smoothstep(25.0, 45.0, wdDist));
      vec3 wdTt = normalize(wdT - wdN * dot(wdN, wdT)), wdBt = normalize(wdB - wdN * dot(wdN, wdB));
      normal = normalize(normal + faceDirection * (viewMatrix * vec4(wdTt * wdXY.x + wdBt * wdXY.y, 0.0)).xyz);
    }`;
  } else {
    color = `
    ${macro}
    ${head}
    vec2 wdUv = wdP * ${f3(v.inv)};
    vec3 wdC = texture2D(wdMap, wdUv).rgb;
    ${v.antiTile ? `vec2 wdUv2 = mat2(${f3(c)}, ${f3(s)}, ${f3(-s)}, ${f3(c)}) * wdUv * 0.73 + vec2(0.31, 0.57);
    float wdW = smoothstep(0.4, 0.6, wdM.a);
    wdC = mix(wdC, texture2D(wdMap, wdUv2).rgb, wdW);` : ''}
    wdC *= ${v3(v.gain)};
    float wdLum = dot(wdC, vec3(0.2126, 0.7152, 0.0722));
    vec2 wdNb = vec2(0.0);
    ${v.normal ? `// 法线贴图在这里就取（下面法线那段接着用）：抹灰、混凝土的颜色贴图几乎是平的（白漆墙标准差不到 2%），
    // 起伏全在法线里——坡度大的地方（坑边、刮痕、抹刀印）压暗一点、粗一点，手电正对着照也看得出质感
    vec3 wdNm = texture2D(wdNormalMap, wdUv).xyz * 2.0 - 1.0;
    ${v.broad ? `// 低频法线：同一张法线贴图铺大 ${f3(1 / BROAD_SCALE)} 倍（墙上的大起伏、抹刀的波浪，5 米外还在；也顺带把重复打散）
    if (wdDist < 45.0) wdNb = texture2D(wdNormalMap, wdUv * ${f3(BROAD_SCALE)} + vec2(0.37, 0.71)).xy * 2.0 - 1.0;` : ''}
    float wdSlope = smoothstep(0.04, 0.4, length(wdNm.xy)) * (1.0 - smoothstep(10.0, 30.0, wdDist));
    float wdCav = wdSlope * ${f3(v.cavity ?? 0)};` : 'float wdCav = 0.0;'}
    // 细纹理本身的深浅也成片起伏：有的地方抹得平、有的地方糙
    vec3 wdMul = mix(vec3(1.0), wdC, ${f3(v.strength)} * (0.7 + 0.6 * wdM.r));${patchChunk(v)}
    ${v.repaint ? repaintChunk(v.repaint) : ''}
    wdMul *= 1.0 - wdCav;
    ${v.panels ? panelStainChunk(v) : `// 天花上淡淡的水渍圈（漫游里几乎看不出，停电时深一些）
    wdMul *= mix(vec3(1.0), vec3(0.93, 0.88, 0.78), wdStain * wdDown * (0.45 + 0.55 * wdGrime));
    wdRough -= wdStain * wdDown * 0.08;`}
    wdRough += (1.0 - wdLum) * 0.18 + wdCav * 1.5;
    ${v.roughMap ? `wdRough += (texture2D(wdRoughMap, wdUv).g - 0.5) * 0.3;` : ''}
    if (${when}) {
      ${grime}
    }${G ? APPLY_GAME : APPLY}`;
    // 法线：切线、副切线先投到这个面上（斜墙也对）；细纹离相机远了逐渐收掉（远处 mip 之后只剩闪烁），低频的留到 25–45 米
    if (v.normal) normal = `{
      float wdNs = ${f3(v.ns)} * (1.0 - smoothstep(14.0, 40.0, wdDist));
      vec3 wdTt = normalize(wdT - wdN * dot(wdN, wdT)), wdBt = normalize(wdB - wdN * dot(wdN, wdB));
      vec2 wdXY = wdNm.xy * wdNs + wdNb * ${f3((v.broad || 0) * v.ns)} * (1.0 - smoothstep(25.0, 45.0, wdDist));
      vec3 wdBump = wdTt * wdXY.x + wdBt * wdXY.y;
      normal = normalize(normal + faceDirection * (viewMatrix * vec4(wdBump, 0.0)).xyz);
    }`;
  }
  const rough = `roughnessFactor = clamp(roughnessFactor + wdRough, 0.05, 1.0);` + (G ? GAME_ROUGH : '');
  if (G && v.puddle > 0) normal += GAME_NORMAL;
  return { pars, faces, map: v.panel ? panelMapChunk(v) : '', color, rough, normal, normalMap: !!v.panel, lights: G && v.puddle > 0 ? GAME_LIGHTS : '' };
}

/** 一个变体每像素多取样几次（朝上的面 / 墙面分开数；不含材质自己原来就取的贴图）。报告和测试用 */
export function detailFetches(v) {
  if (!v) return { wall: 0, up: 0 };
  // 游戏版：停电（或零点突围平时那层旧）时第二次取大块噪声，+1；省内存档的游戏版一次也不取（纯算术）
  if (v.cheap) return { wall: 0, up: 0, blackout: 0 };
  const g = v.game ? 1 : 0;
  if (v.wearOnly) return { wall: 0, up: 0, blackout: 1 + g };
  if (v.uv) return { wall: 1 + (v.broad ? 1 : 0), up: 1 + (v.tread ? 1 : 0) + (v.treadNormal ? 1 : 0), ...(g ? { blackout: g } : {}) };
  const n = (v.antiTile ? 2 : 1) - 1 + 1 + (v.normal ? 1 + (v.broad ? 1 : 0) : 0) + (v.roughMap ? 1 : 0);
  return { wall: n, up: n, ...(g ? { blackout: g } : {}) };
}

/** 世界坐标和世界法线传给像素着色器（实例化、批次坐标压缩都已经算进 modelMatrix / instanceMatrix 里） */
const DETAIL_VERTEX = `#include <project_vertex>
      vec4 detailWorld = vec4(transformed, 1.0);
      vec3 detailN = objectNormal;
      // 顺序和 three 的 project_vertex 一样：先批次矩阵，再实例矩阵，最后模型矩阵
      #ifdef USE_BATCHING
        detailWorld = batchingMatrix * detailWorld;
        detailN = mat3(batchingMatrix) * detailN;
      #endif
      #ifdef USE_INSTANCING
        detailWorld = instanceMatrix * detailWorld;
        detailN = mat3(instanceMatrix) * detailN;
      #endif
      vDetailPos = (modelMatrix * detailWorld).xyz;
      vDetailNormal = mat3(modelMatrix) * detailN;`;

/** 短字符串哈希（FNV-1a），只用来区分缓存键 */
export function hashText(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/** 给材质挂上着色器补丁：前面已有的补丁（夜间自发光、楼面米制坐标……）照样先跑；克隆出来的材质（各栋楼带剖切面那份）也对 */
function hookDetail(mat, variant, textures, key) {
  // 材质上原来的补丁和缓存键：只认自己挂上去的（原型上的默认缓存键是整段 onBeforeCompile 的源码，不串进来）
  const own = (k) => Object.prototype.hasOwnProperty.call(mat, k) ? mat[k] : null;
  const prev = own('onBeforeCompile'), ownKey = own('customProgramCacheKey');
  // 前面的补丁没给自己的缓存键（three 默认拿 onBeforeCompile 的源码当键）：把它的源码折成短哈希串进来，
  // 不然两种不同补丁的材质叠上同一种细节，会被当成同一个着色器程序
  const prevKey = ownKey || (prev ? ((h) => () => h)(`p${hashText(String(prev))}`) : null);
  mat.onBeforeCompile = function (shader, renderer) {
    prev?.call(this, shader, renderer);
    if (typeof shader.fragmentShader !== 'string' || typeof shader.vertexShader !== 'string') return;
    const chunks = worldDetailChunks(variant);
    shader.uniforms ||= {};
    Object.assign(shader.uniforms, { wdMacro: WD.macro, wdGrime: WD.grime, wdFloorY: WD.floorY });
    if (variant.game) shader.uniforms.wdWear = WD.wear;
    for (const [name, t] of Object.entries(textures)) shader.uniforms[name] = { value: t };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;\nvarying vec3 vDetailNormal;')
      .replace('#include <project_vertex>', DETAIL_VERTEX);
    let frag = shader.fragmentShader.replace('#include <common>', `#include <common>\n${chunks.pars}`);
    // 投影轴、朝向放在 <map_fragment> 前（清水混凝土按模板块错开 UV 取颜色要用）；没有这一段（测试里的假着色器）就并进颜色那段
    const early = frag.includes('#include <map_fragment>');
    if (early) frag = frag.replace('#include <map_fragment>', `${chunks.faces}\n${chunks.map || '#include <map_fragment>'}`);
    // 法线贴图也按错开后的 UV 取（切线框架仍按原 UV 的导数算，错开只是平移，方向不变）
    const maps = chunks.normalMap ? THREE.ShaderChunk.normal_fragment_maps.replace('texture2D( normalMap, vNormalMapUv )', `texture2D( normalMap, vNormalMapUv * ${f3(variant.scale)} + wdOff )`) : '#include <normal_fragment_maps>';
    shader.fragmentShader = frag
      .replace('#include <color_fragment>', `#include <color_fragment>\n${early ? '' : chunks.faces}${chunks.color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${chunks.rough}`)
      .replace('#include <normal_fragment_maps>', `${maps}\n${chunks.normal}`);
    if (chunks.lights) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', chunks.lights);
    // 这份材质（也可能是克隆）画之前更新脚下地面的高度；材质自己原来的 onBeforeRender 照样调
    if (this && this.onBeforeRender !== detailBeforeRender && !this.userData?.detailBeforeRender) {
      const own = this.onBeforeRender;
      this.onBeforeRender = own && own !== THREE.Material.prototype.onBeforeRender
        ? function (...a) { detailBeforeRender(...a); return own.apply(this, a); } : detailBeforeRender;
      if (this.userData) this.userData.detailBeforeRender = true;
    }
  };
  mat.customProgramCacheKey = function () { return `${prevKey ? prevKey.call(this) : ''}|${key}`; };
  return mat;
}
function detailBeforeRender(renderer, scene, camera) { updateFloor(renderer, scene, camera); }

/** 这种材质在当前档位下的变体（哪些贴图、几次取样）。纯函数（mem 可以传进来测）。 */
export function detailVariant(asset, { strength = 1, meters = asset?.meters?.[0] || 2, normal = 0, patch = 0.06, sheen = 0.15, cavity = 0.06, antiTile = true,
  repaint = 0, broad = 0, panels = 0, puddle = 0 } = {}, mem = MEM, game = !!GAME) {
  const tier = worldDetailTier(mem);
  // 省内存档：漫游照旧纯色；游戏里给一份纯算术的污垢 / 积水（cheap，不取贴图）
  if (tier === 'off') return game ? { tier, cheap: true, game: true, puddle } : null;
  if (!asset?.maps?.color) return null;
  const mean = asset.mean || [255, 255, 255];
  const all = mem.pbrMaps === 'all', hasNormal = !!(all && normal > 0 && asset.maps.normal);
  return {
    tier, map: true, strength, inv: 1 / meters, patch, sheen, repaint, panels,
    gain: mean.map((v) => 1 / Math.max(0.05, srgbToLinear(v))),
    normal: hasNormal, ns: normal, cavity,
    // 低频法线多一次取样：只给电脑档（手机档守 +2）
    broad: hasNormal && tier === 'full' ? broad : 0,
    roughMap: !!(all && tier === 'full' && asset.maps.roughness),
    antiTile: tier === 'full' && antiTile !== false,
    ...(game ? { game: true, puddle } : {}),
  };
}

/** 只叠污垢的变体（worldWear）：漫游 { wearOnly }，省内存档不叠；游戏里省内存档也叠纯算术的一份。puddle：积多少水（楼面按种类给，见 materials.js 的 FLOOR_PUDDLE；住宅墙、家具不积水，默认 0）。纯函数 */
export function wearVariant({ puddle = 0 } = {}, mem = MEM, game = !!GAME) {
  if (!game) return mem?.decor ? { wearOnly: true } : null;
  return { wearOnly: true, game: true, puddle, ...(mem?.decor ? {} : { cheap: true }) };
}

/** 游戏版变体在缓存键里的那一截（漫游的变体是空串，缓存键和以前一样） */
const gameKey = (v) => (v?.game ? `-g${v.puddle || 0}${v.cheap ? 'c' : ''}` : '');

/**
 * 自带 UV 的面层（UV_SURFACES）在当前档位下的变体。base：材质自己的贴图（painted_plaster / formed_concrete）；
 * tread：踏步用的水泥贴图。纯函数。
 */
export function uvVariant(def, base, tread, mem = MEM, game = !!GAME) {
  const tier = worldDetailTier(mem);
  if (tier === 'off' || !def) return null;
  const all = mem.pbrMaps === 'all', full = tier === 'full';
  const mean = base?.mean || [255, 255, 255];
  return {
    uv: true, tier, patch: def.patch, sheen: def.sheen, repaint: def.repaint || 0,
    inv: 1 / (base?.meters?.[0] || 2),
    broad: full && all && def.broad && base?.maps?.normal ? def.broad : 0,
    tread: !!tread?.maps?.color, treadNormal: !!(full && all && tread?.maps?.normal),
    gainT: (tread?.mean || [128, 128, 128]).map((v) => 1 / Math.max(0.05, srgbToLinear(v))),
    panel: def.panel && base?.maps?.color ? def.panel : 0, contrast: def.contrast ?? 1, scale: def.scale ?? 1,
    meanLin: mean.map(srgbToLinear),
    // 游戏里楼梯间的平台、踏步上也有一点积水（半份：楼梯间漏下来的水顺着台阶流走了，积不多）
    ...(game ? { game: true, puddle: 0.5 } : {}),
  };
}

/**
 * 纯色材质上的细纹理：墙、天花、楼板、外墙这些面是按顶点色画的，没有 UV。这里按世界坐标把一张面层贴图投上去
 * （看面朝哪边，取另外两个坐标），乘到底色上，再除掉贴图的平均色——平均下来颜色不变，只多了真实材质的深浅纹理；
 * 再按档位叠法线、粗糙度、防重复、大块变化和停电污垢（见上面的说明）。不加顶点数据；法线贴图是已经载入的那一张。
 * strength：纹理的深浅（1 是贴图原样）；meters：贴图铺多大（默认用贴图自己的尺寸）；normal / patch / sheen 见 DETAIL_SURFACES。
 * 省内存档没有这层，材质照旧是纯色。surfaces 是 loadSurfaceTextures 的结果，kind 是 DETAIL_SURFACES 里的一项。
 */
export function worldDetail(mat, asset, opts = {}) {
  if (!MEM.decor && !GAME) return mat;
  if (!asset?.maps?.color || !mat?.isMeshStandardMaterial) return mat;
  // 同一份材质只叠一层（两层会重复声明 wdN 这些变量，着色器编译失败、整批不画）
  if (mat.userData?.detail || mat.userData?.wear) return mat;
  const v = detailVariant(asset, opts);
  if (!v) return mat;
  if (v.cheap) {
    // 省内存档的游戏版：不取贴图，只叠纯算术的污垢 / 积水
    hookDetail(mat, v, {}, `cheap${gameKey(v)}`);
    mat.userData.detail = asset.id;
    return mat;
  }
  macroTexture();
  const textures = { wdMap: asset.maps.color };
  if (v.normal) textures.wdNormalMap = asset.maps.normal;
  if (v.roughMap) textures.wdRoughMap = asset.maps.roughness;
  const key = `detail-${asset.id}-${v.strength}-${(1 / v.inv).toFixed(3)}-${v.tier}-${v.normal ? `n${v.ns}` : 'c'}${v.roughMap ? 'r' : ''}${v.antiTile ? 'a' : ''}`
    + `${v.broad ? `b${v.broad}` : ''}-${v.patch}-${v.sheen}${v.normal ? `-c${v.cavity}` : ''}${v.repaint ? `-p${v.repaint}` : ''}${v.panels ? `-t${v.panels}` : ''}${gameKey(v)}`;
  hookDetail(mat, v, textures, key);
  mat.userData.detail = asset.id;
  return mat;
}

/**
 * 自带贴图（有 UV）的面——清水混凝土墙、抹灰墙、楼面——只叠停电污垢：平时一次也不多取样（按 uniform 分支跳过），
 * 丧尸围城断电时 +1 次（大块噪声图）。省内存档不叠。
 */
export function worldWear(mat, opts = {}) {
  if (!mat?.isMeshStandardMaterial || mat.userData?.wear || mat.userData?.detail) return mat;
  const v = wearVariant(opts);
  if (!v) return mat;
  if (!v.cheap) macroTexture();
  hookDetail(mat, v, {}, `wear${gameKey(v)}`);
  mat.userData.wear = true;
  return mat;
}

/**
 * 自带 UV 的面层（materials.js 的 plaster / concrete）：大块深浅和粗糙度、补漆、踏步和平台的水泥纹理、低频法线、
 * 清水混凝土按模板块错开，再加停电污垢（见 UV_SURFACES）。平时手机 +1–2 次取样、电脑 +2–3 次；省内存档不叠。
 * kind 是 UV_SURFACES 里的一项，surfaces 是 loadSurfaceTextures 的结果。
 */
export function uvDetail(mat, surfaces, kind) {
  const def = UV_SURFACES[kind];
  if (!def || !MEM.decor || !mat?.isMeshStandardMaterial || mat.userData?.wear || mat.userData?.detail) return mat;
  const base = surfaces?.[def.id], tread = surfaces?.[def.tread];
  const v = uvVariant(def, base, tread);
  if (!v) return mat;
  macroTexture();
  const textures = {};
  if (v.tread) textures.wdTreadMap = tread.maps.color;
  if (v.treadNormal) textures.wdTreadNormal = tread.maps.normal;
  const key = `uv-${kind}-${v.tier}-${v.tread ? 't' : ''}${v.treadNormal ? 'n' : ''}${v.broad ? `b${v.broad}` : ''}${v.panel ? `p${v.panel}-${v.contrast}-${v.scale}` : ''}-${v.patch}-${v.sheen}-${v.repaint}${gameKey(v)}`;
  hookDetail(mat, v, textures, key);
  mat.userData.wear = true; mat.userData.uvDetail = kind;
  return mat;
}

/** 按 DETAIL_SURFACES 给一种纯色材质叠细纹理。 */
export function detailFor(mat, surfaces, kind) {
  const def = DETAIL_SURFACES[kind];
  return def ? worldDetail(mat, surfaces?.[def.id], def) : mat;
}

/**
 * 车漆（只在游戏模式里：parking.js 停着的车、酒店车库的车；几何要带 carPart，见 parking.js 的 carGeometry）。
 * 漫游里车是干干净净的亮面；停电的车库里放了几个月的车应该是：车顶、引擎盖上一层灰（朝上的面，一片一片的），
 * 下半截溅满泥（离地 0.2–0.8 米往上淡），车门下沿、轮拱附近几块锈（停电时才有），玻璃是深色的亮面（手电、应急灯扫过去一道反光），
 * 轮胎是哑的。全部纯算术（两层值噪声，按世界坐标——每辆车不一样），不取贴图，省内存档也一样。
 * 粗糙度、金属度按部位重给（漫游的车整车 0.35 / 0.45）。
 */
export const CAR_FINISH = Object.freeze({ paintRough: 0.3, glassRough: 0.05, tyreRough: 0.9, dustRough: 0.85, metal: 0.35 });
export function carFinishChunks(C = CAR_FINISH) {
  return {
    vertexPars: 'attribute float carPart;\nvarying float vCarPart;\nvarying vec3 vCarLocal;\nvarying vec3 vDetailPos;\nvarying vec3 vDetailNormal;',
    vertex: `${DETAIL_VERTEX}
      vCarPart = carPart; vCarLocal = position;`,
    pars: `varying float vCarPart;\nvarying vec3 vCarLocal;\nvarying vec3 vDetailPos;\nvarying vec3 vDetailNormal;\nuniform float wdGrime;\nuniform float wdWear;\n${NOISE}`,
    color: `
    float wdG = max(wdGrime, wdWear);
    float wdUp = smoothstep(0.45, 0.85, normalize(vDetailNormal).y);
    float wdGlass = step(0.5, vCarPart) * step(vCarPart, 1.5), wdTyre = step(1.5, vCarPart) * step(vCarPart, 2.5), wdLamp = step(2.5, vCarPart);
    float wdBody = 1.0 - step(0.5, vCarPart);
    vec2 wdQ = vDetailPos.xz + vDetailPos.y * vec2(0.71, 0.37);
    vec4 wdA = wdVnoise(wdQ * 1.7), wdB = wdVnoise(wdQ * 9.0 + 4.1);
    float wdLow = 1.0 - smoothstep(0.18, 0.8, vCarLocal.y);
    // 灰：朝上的面一片一片的厚灰，侧面薄薄一层；玻璃上淡一些（车窗是竖的、雨刮扫过）
    float wdDustC = wdG * (wdUp * (0.35 + 0.55 * wdA.x) + (1.0 - wdUp) * 0.14 * wdA.y) * (1.0 - 0.55 * wdGlass) * (1.0 - wdLamp);
    // 泥：下半截溅上去的，高低不齐
    float wdDirtC = wdG * smoothstep(0.0, 0.25, wdLow * (0.45 + 0.55 * wdA.z)) * (1.0 - wdTyre) * (1.0 - wdLamp);
    // 锈：车身下半截几块（停电时才有）
    float wdRust = wdGrime * wdBody * smoothstep(0.8, 0.93, wdA.w * 0.6 + wdB.x * 0.4) * (0.35 + 0.65 * wdLow);
    vec3 wdCar = mix(diffuseColor.rgb, vec3(0.012, 0.014, 0.017), wdGlass);
    wdCar = mix(wdCar, wdCar * vec3(0.45, 0.38, 0.3) + vec3(0.03, 0.025, 0.018), wdDirtC);
    wdCar = mix(wdCar, vec3(0.2, 0.075, 0.03) * (0.7 + 0.6 * wdB.y), wdRust);
    diffuseColor.rgb = mix(wdCar, vec3(0.3, 0.285, 0.26), wdDustC);
    float wdCarR = mix(${f3(C.paintRough)} + 0.25 * (wdA.y - 0.5) * wdG, ${f3(C.glassRough)} + 0.08 * wdB.z * wdG, wdGlass);
    wdCarR = mix(wdCarR, ${f3(C.tyreRough)}, wdTyre);
    wdCarR = mix(wdCarR, ${f3(C.dustRough)}, max(wdDustC, max(wdDirtC * 0.8, wdRust)));
    float wdCarM = ${f3(C.metal)} * wdBody * (1.0 - max(wdDustC, max(wdRust, wdDirtC * 0.7)));`,
    rough: 'roughnessFactor = wdCarR;',
    metal: 'metalnessFactor = wdCarM;',
  };
}
export function carFinish(mat) {
  if (!mat?.isMeshStandardMaterial || mat.userData?.car) return mat;
  mat.onBeforeCompile = (shader) => {
    const c = carFinishChunks();
    shader.uniforms ||= {};
    shader.uniforms.wdGrime = WD.grime; shader.uniforms.wdWear = WD.wear;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${c.vertexPars}`).replace('#include <project_vertex>', c.vertex);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${c.pars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${c.color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${c.rough}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${c.metal}`);
  };
  mat.customProgramCacheKey = () => 'car-finish';
  mat.userData.car = true;
  return mat;
}
