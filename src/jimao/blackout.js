// 丧尸围城的停电场景：00:00，全楼断电。
// 渲染器本来有昼夜（env.setNight）：入夜以后天黑了，但室内的地面、天花、招牌会按贴图自发光——那是「晚上开着灯的商场」。
// 停电是另一回事：天照样黑，室内的自发光只留一点点（应急电源），补光和环境反射压到很低，近处起一层薄雾；
// 人手里一支手电（一盏不投影的聚光灯，跟着镜头），照到哪儿哪儿才看得清。开枪的火光、燃烧瓶的火会把周围照亮一下。
// 只在丧尸围城里开；零点突围还是原来的白天。所有改动都是「画这一帧之前乘上去、画完还原」，不动渲染器自己存的昼夜状态。
//
// 手电要像一支真的 LED 强光手电，而不是一个均匀的大白圆：
//   光斑分两层——中间一小团亮的「聚光芯」，外面一大圈暗的「泛光」（真手电的反光杯就是这样），芯的边上还有一道很淡的环。
//   这两层画在一张小小的「光罩」图上（SpotLight.map）：three r170 只要聚光灯挂了 map，每帧都会自己算投影矩阵，不投影也照样生效，
//   多出来的只是每个像素一次贴图采样——比再加一盏宽角度的灯（每个像素多算一遍整套光照）便宜得多。
//   人的眼睛会适应：贴着墙照，墙不会一片死白。这里每秒探几次手电前面的东西有多远（几条射线打物理世界的墙和楼板），
//   近了就把亮度往下收（像相机的自动曝光），远处照人还是原来的亮度。
import * as THREE from 'three';
import { MEM } from '../render/device.js';

/**
 * glow：室内自发光留多少（0 = 全黑，1 = 正常夜景）；hemi / room / sun / exposure：补光、环境反射、月光、曝光各乘多少；
 * fog：雾从几米起、到几米全遮住；torch：手电的光强（聚光芯正中）、照多远、光锥半角（泛光的外沿）、边缘虚化、衰减指数、颜色。
 * torch.plain：不挂光罩时（省内存档）光锥的半角和边缘虚化。
 * torch.beam：光罩——core 聚光芯半径（光锥半径的几分之几）、spill 泛光亮度（芯的几分之几）、ring 芯边上那道环、warm 泛光偏暖多少、size 光罩边长（像素）。
 * torch.adapt：近处收光——ref 米以内开始收、k 收的快慢（亮度 ∝ (距离/ref)^k）、min 最少留几成、every 几秒探一次、spread 侧边几条射线偏开多少弧度、
 *   down / up：变暗、变亮各用几秒（挡到墙上很快收，移开慢慢放，像眼睛）；turn：镜头一下子转过这么多弧度就不等下一次，马上再探
 *   （猛一转身脸贴着墙，不然要白一下才暗下来）。
 */
/**
 * 手电投影（L4D 那种「丧尸的长影子被你的手电甩到墙上」）：只在均衡 / 精细 / 极致档、并且阴影开着时投。
 * size：各档阴影图边长（流畅档 0 = 不投）；every：几帧重画一次（均衡档隔一帧，影子慢一帧看不出来，省一半）。
 * near / far：投影相机只罩手电前面 0.3~28 米（灯本身照 58 米，但二十几米外影子已经糊在雾里；罩得越紧深度精度越好，不长「影子粉刺」）。
 * bias / normalBias / radius：深度偏移、沿法线偏移（米）、软阴影的模糊半径。
 * big：投影只画「人和物件」——世界本身是按层、按材质合并好的大批次（一批几十万顶点），每帧在手电的投影里重画一遍太贵；
 *   而且手电几乎就在眼睛上，墙、楼板的影子都落在墙后面，眼睛本来就看不见。顶点数超过 verts 或者包围球半径超过 radius 米的网格不投手电的影子
 *   （它们照样接收影子；太阳的阴影图要重画的那一帧，它们照常投）。
 */
export const TORCH_SHADOW = Object.freeze({
  size: Object.freeze({ low: 0, balanced: 512, high: 1024, ultra: 2048 }), every: Object.freeze({ balanced: 2, high: 1, ultra: 1 }),
  near: 0.3, far: 28, bias: -0.0006, normalBias: 0.03, radius: 2.5,
  big: Object.freeze({ verts: 24000, radius: 9 }),
});
/** 这一档手电投不投影、阴影图多大（0 = 不投）。shadows：阴影开关（性能微调里能单独关）。纯函数 */
export function torchShadowSize(tier, shadows = true, S = TORCH_SHADOW) {
  return shadows ? (S.size[tier] | 0) : 0;
}

export const BLACKOUT = Object.freeze({
  // 第十一轮：均匀的补光再压一截（hemi 1 → 0.45、room 0.9 → 0.45、glow 0.11 → 0.07）——以前每个角落一样灰，像开着一层看不见的灯；
  // 现在暗处是真的暗，亮的地方靠手电、队友的手电和沿路的应急灯（emergency-lights.js）。手电照着的丧尸、路线指引不受影响（都是自己发光 / 被手电照亮）
  glow: 0.07, power: 0, hemi: 0.45, room: 0.45, sun: 0.6, exposure: 1.1, // power：灯具、招牌、LED 屏的供电（materials.setPower）
  fog: Object.freeze({ near: 5, far: 62, color: 0x06080b, openNear: 60, openFar: 900 }), // open*：坐上直升机 / 到了室外，雾退远（不然从天上什么都看不见）
  // 手电的衰减故意比真实的慢（decay 1，不是平方反比）：二三十米外还照得见人影；贴着墙的过曝交给 adapt 收。
  // 颜色是偏中性略冷的白（常见的强光 LED 手电那样）：血、皮肤在暖黄光下会糊成一片土色，在中性白下红是红、灰是灰
  torch: Object.freeze({ power: 7, distance: 58, angle: 0.74, penumbra: 0.12, decay: 1, color: 0xf1f4ff, sway: 0.35, plain: Object.freeze({ angle: 0.62, penumbra: 0.8 }),
    beam: Object.freeze({ core: 0.34, hot: 0.4, spill: 0.28, ring: 0.1, gap: 0.3, warm: 0.08, cool: 0.05, size: 128 }), // 泛光不能太暗：两边的丧尸要在泛光里认得出来；hot：芯里那个小热点占几成、gap：环外暗缝深几成、cool：热点偏冷多少
    adapt: Object.freeze({ ref: 5, k: 0.9, min: 0.07, every: 0.12, spread: 0.2, down: 0.06, up: 0.45, turn: 0.12 }),
    shadow: TORCH_SHADOW }),
  flicker: Object.freeze({ every: [7, 19], dip: 0.45, time: 0.5 }),
});

/**
 * 手电照到玻璃、亮面百叶上，镜面高光是一个很小、很亮的点（光滑表面把整支手电的光反回镜头），亮度远超泛光阈值，
 * 被泛光放大成屏幕正中一个大白圆，看着像一盏灯，不像手电的反光。这里把「挂了光罩的聚光灯」（只有手电挂光罩）的镜面项软压一下：
 * d / (1 + d / cap)——小的高光（墙、皮肤、血）几乎不变，大的压到 cap 附近。改的是 three 的公共着色器片段，但只在
 * NUM_SPOT_LIGHT_MAPS > 0 时生效：漫游模式、零点突围里没有挂光罩的聚光灯，编出来的着色器跟原来一样。
 * 返回是否打上了（three 换版本、片段对不上就不打，什么都不变）。
 */
export const TORCH_SPEC_CAP = 0.5;
export function patchTorchSpecular(chunks = THREE.ShaderChunk, cap = TORCH_SPEC_CAP) {
  const key = 'lights_fragment_begin', src = chunks?.[key];
  if (typeof src !== 'string') return false;
  if (src.includes('siegeTorchSpec')) return true;
  const a = src.indexOf('#if ( NUM_SPOT_LIGHTS > 0 )'), b = a >= 0 ? src.indexOf('#pragma unroll_loop_end', a) : -1;
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const decl = 'bool inSpotLightMap;';
  if (a < 0 || b < 0) return false;
  const block = src.slice(a, b), i = block.indexOf(call), j = block.indexOf(decl);
  if (i < 0 || j < 0) return false;
  const c = cap.toFixed(3);
  const wrapped = `#if NUM_SPOT_LIGHT_MAPS > 0
		siegeTorchSpec = reflectedLight.directSpecular;
		${call}
		siegeTorchSpec = reflectedLight.directSpecular - siegeTorchSpec;
		reflectedLight.directSpecular += siegeTorchSpec / ( 1.0 + siegeTorchSpec / ${c} ) - siegeTorchSpec;
		#else
		${call}
		#endif`;
  const out = block.slice(0, j) + decl + '\n\tvec3 siegeTorchSpec;' + block.slice(j + decl.length, i) + wrapped + block.slice(i + call.length);
  chunks[key] = src.slice(0, a) + out + src.slice(b);
  return true;
}
patchTorchSpecular();

/**
 * 光罩只看横竖两个方向、不看深度：three 判「在不在光罩里」连投影深度也算（xyz 都在 0–1 里），比投影相机近平面还近、比远平面还远的地方光罩就失效，
 * 那一截光锥变成一片均匀死白（贴着墙照的那个「大白圆贴纸」就是这么来的）。手电要投影时投影相机必须罩得紧（近 0.3、远 28 米，深度精度才够），
 * 所以把判断改成只看 xy（点在灯前面：w > 0）。只动挂了光罩的那一段（NUM_SPOT_LIGHT_MAPS > 0 才编进去），漫游、零点突围编出来的着色器不变。
 */
export function patchTorchCookieDepth(chunks = THREE.ShaderChunk) {
  const key = 'lights_fragment_begin', src = chunks?.[key];
  if (typeof src !== 'string') return false;
  if (src.includes('siegeCookieXY')) return true;
  const from = 'inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );';
  if (!src.includes(from)) return false;
  chunks[key] = src.replace(from, 'inSpotLightMap = all( lessThan( abs( spotLightCoord.xy * 2. - 1. ), vec2( 1.0 ) ) ) && vSpotLightCoord[ i ].w > 0.0; // siegeCookieXY');
  return true;
}
export const COOKIE_XY = patchTorchCookieDepth();

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * 手电光斑在距离 d 米处的亮度（相对值，聚光芯正中）：power ÷ d^decay，超过 distance 归零前平滑收掉。纯函数，测试和调参用。
 */
export function torchAt(d, T = BLACKOUT.torch) {
  if (!(d > 0) || d >= T.distance) return 0;
  const k = 1 - (d / T.distance) ** 4;
  return (T.power / Math.max(0.5, d) ** T.decay) * k * k;
}

/**
 * 光罩上离中心 r（0 = 正中，1 = 光锥外沿）处的亮度和颜色 [r, g, b]（0–1）。纯函数。
 * 真手电贴墙照出来不是一个平顶的白圆：
 *   芯 = 一个很小的热点（LED 本身的像）+ 一圈往外慢慢掉下去的「肩」（不是平台）——近墙时整块不会一起顶到白；
 *   芯的边上一道淡亮环（反光杯的边），环外一圈略暗的缝，然后是泛光平台，平台上有极淡的同心纹和不匀，往外沿慢慢收到 0；
 *   颜色：芯偏冷白，环带一点黄（反光杯的色差），泛光偏暖。
 * a：方位角（弧度），给泛光加一点点不匀——真手电的光斑从来不是完美的圆。
 */
export function beamAt(r, a = 0, P = BLACKOUT.torch.beam) {
  if (!(r >= 0) || r >= 1) return [0, 0, 0];
  const c = P.core, hot = Math.exp(-((r / (c * 0.3)) ** 2)), shoulder = Math.exp(-((r / (c * 0.82)) ** 1.8));
  const core = (1 - P.hot) * shoulder + P.hot * hot;
  const ring = P.ring * Math.exp(-(((r - c * 1.05) / (c * 0.15)) ** 2));
  const gap = 1 - P.gap * Math.exp(-(((r - c * 1.38) / (c * 0.2)) ** 2));
  const edge = 1 - smooth(0.62, 0.98, r);
  const wob = 1 + 0.06 * Math.sin(a * 3 + 0.7) + 0.035 * Math.sin(a * 7 + 2.1) + 0.03 * Math.sin(r * 31) + 0.02 * Math.sin(r * 57 + a * 2); // 泛光里极淡的不匀和同心纹
  const spill = P.spill * edge * wob * gap * smooth(0, c * 0.9, r);
  const v = Math.min(1, core + ring + spill * (1 - core));
  // 越往外越偏暖（LED 泛光边上那圈淡黄）；芯略偏冷；亮环带一点黄
  const w = P.warm * smooth(c * 0.6, 1, r), cool = P.cool * hot, y = ring / Math.max(1e-6, v) * 0.5;
  return [v * (1 - cool * 0.6), v * (1 - w * 0.35) * (1 - cool * 0.2), v * (1 - w) * (1 - y)];
}

/** 这一档内存挂多大的光罩（边长像素，0 = 不挂）：省内存档不挂，其余 128²（线性、不要 mipmap，64 KB）。读的是传进来的 MEM。纯函数 */
export function beamSize(T = BLACKOUT.torch, mem = MEM) {
  return T.beam && mem.modelTex >= 512 ? T.beam.size : 0;
}

/** 光罩图（size × size，RGBA，线性值 0–255）。纯函数：节点测试里也能算，不需要画布。 */
export function beamCookie(size = BLACKOUT.torch.beam.size, P = BLACKOUT.torch.beam) {
  const n = Math.max(8, size | 0), data = new Uint8Array(n * n * 4), h = (n - 1) / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (x - h) / h, dy = (y - h) / h, [r, g, b] = beamAt(Math.hypot(dx, dy), Math.atan2(dy, dx), P), i = (y * n + x) * 4;
    data[i] = Math.round(r * 255); data[i + 1] = Math.round(g * 255); data[i + 2] = Math.round(b * 255); data[i + 3] = 255;
  }
  return { size: n, data };
}

/**
 * 近处收光：手电前面的东西离 d 米时，光强乘多少（0–1）。ref 米以外不收；以内按 (d/ref)^k 收，最少留 min。
 * k 略小于 1：墙上的照度 ∝ 光强 ÷ 距离，贴得越近仍然稍微更亮一点（不然像是手电自己变暗了），但不会一片死白。纯函数。
 */
export function torchGain(d, A = BLACKOUT.torch.adapt) {
  if (!(d > 0)) return A.min;
  if (d >= A.ref) return 1;
  return Math.max(A.min, (d / A.ref) ** A.k);
}

/**
 * 几条探测射线的结果合成一个「有效距离」：屏幕上最亮的那块决定曝光。w 是各条射线的权重（正中 1，偏到泛光里的小一些）。
 * 没打到东西的射线记 far。纯函数。
 */
export function nearOf(dists, w, far) {
  let best = 0;
  for (let i = 0; i < dists.length; i++) { const d = dists[i] > 0 ? Math.min(dists[i], far) : far; best = Math.max(best, (w[i] ?? 1) / Math.max(0.15, d)); }
  return best > 0 ? 1 / best : far;
}

/**
 * app：园区渲染器（app.env、app.ctx.mats、app.setNight）；viewLayer：枪那一层（手电不照那一层）。
 * probe(origin, dir, max)：往前打一条射线，返回打到东西的距离（米）或 null；不给就用 physics.raycast（physics 不给就找游戏里的 G.physics）。
 * 返回 { enabled（读写）, level（0–1，渐变中的当前值）, gain（近处收光的当前倍数）, near（探到的有效距离）, update(dt), begin()（画之前调，返回还原函数）, light, dispose() }。
 */
export function createBlackout({ app, scene, camera, viewLayer = 0, rng = Math.random, B = BLACKOUT, probe = null, physics = null }) {
  const env = app.env, mats = app.ctx?.mats || env?.mats || null, T = B.torch, A = T.adapt;
  let enabled = false, level = 0, t = 0, glowNow = -1, open = 0, openTarget = 0, flickT = lerp(B.flicker.every[0], B.flicker.every[1], rng()), dip = 0;
  let gain = 1, gainTo = 1, near = T.distance, probeT = 0;
  // 手电：挂在镜头上，稍微偏右下（握枪那只手的位置），光锥指向镜头前方
  const light = new THREE.SpotLight(T.color, 0, T.distance, T.angle, T.penumbra, T.decay);
  light.name = 'siege-torch'; light.castShadow = false;
  // 灯在右肩下一点（以前 0.16 / -0.14）：离眼睛再远几厘米，丧尸的影子才从它身后错出来一圈，不是整个藏在它自己背后
  light.position.set(0.2, -0.18, 0.02); light.target.position.set(0.02, -0.02, -6);
  // 投影（见 TORCH_SHADOW）：阴影图不跟着渲染器的「每次都重画」走，这里自己决定哪一帧重画
  const SH = T.shadow || TORCH_SHADOW;
  light.shadow.autoUpdate = false; light.shadow.bias = SH.bias; light.shadow.normalBias = SH.normalBias; light.shadow.radius = SH.radius;
  let shadowSize = 0, shadowFrame = 0;
  { // 投影时投影相机只罩到 far 米（灯的照程是 58 米；three 默认拿照程当远平面）
    const base = light.shadow.updateMatrices.bind(light.shadow);
    light.shadow.updateMatrices = (l) => { const d = l.distance; if (shadowSize) l.distance = SH.far; try { base(l); } finally { l.distance = d; } };
  }
  // 光罩：聚光芯 + 泛光（见文件头）。128² 的线性图，不要 mipmap（光斑很柔，放大缩小都看不出），64 KB
  // 省内存档（低画质手机）不挂光罩：多一张图、每个被照亮的像素多一次采样都不要；光锥边缘改回软的（plain），近处收光照样有
  let cookie = null, beamNow = -1;
  function beam() {
    const size = beamSize(T, MEM);
    if (size === beamNow) return;
    beamNow = size; cookie?.dispose(); cookie = null; light.map = null;
    light.angle = size ? T.angle : T.plain.angle; light.penumbra = size ? T.penumbra : T.plain.penumbra;
    if (!size) return;
    const c = beamCookie(size, T.beam);
    cookie = new THREE.DataTexture(c.data, c.size, c.size, THREE.RGBAFormat);
    cookie.name = 'siege-torch-beam'; cookie.colorSpace = THREE.NoColorSpace;
    cookie.magFilter = cookie.minFilter = THREE.LinearFilter; cookie.generateMipmaps = false;
    cookie.wrapS = cookie.wrapT = THREE.ClampToEdgeWrapping; cookie.needsUpdate = true;
    light.map = cookie;
  }
  // 光罩是按灯的「投影相机」投上去的，比它的近平面（默认 0.5 米）还近的地方不在罩里——贴着墙照，正好那儿光罩失效、
  // 整个光锥一片均匀死白。近平面拉到几厘米（不投影，这个相机只拿来算光罩坐标，不影响别的）
  light.shadow.camera.near = 0.03;
  beam();
  // 手电投影：这一档的阴影图多大（流畅档、阴影关着：0）。换了就重建；开着的时候近平面拉回 0.3（光罩改成只看 xy，近处照样有效）
  const tierOf = () => app.ctx?.quality?.tier ?? app.quality?.tier ?? null;
  function shadowSync() {
    const r = env?.renderer, want = enabled && r?.shadowMap?.enabled ? torchShadowSize(tierOf(), true, SH) : 0;
    if (want === shadowSize) return;
    shadowSize = want; light.castShadow = want > 0;
    light.shadow.map?.dispose(); light.shadow.map = null;
    if (want) light.shadow.mapSize.set(want, want);
    light.shadow.camera.near = want ? SH.near : 0.03; light.shadow.camera.far = want ? SH.far : T.distance;
    light.shadow.camera.updateProjectionMatrix(); light.shadow.needsUpdate = !!want;
  }
  // 不投手电影子的大网格（世界的合并批次）：两秒重找一次（换层时内装是现搭的）
  const bigMemo = new WeakMap(); let bigList = [], bigT = 0;
  function isBig(o) {
    const g = o.geometry; if (!g) return false;
    let v = bigMemo.get(g);
    if (v === undefined) {
      const n = g.index ? g.index.count : g.attributes?.position?.count || 0;
      if (!g.boundingSphere) { try { g.computeBoundingSphere(); } catch { /* 没有顶点 */ } }
      v = { n, r: g.boundingSphere?.radius || 0 }; bigMemo.set(g, v);
    }
    const n = v.n * (o.isInstancedMesh ? o.count : 1);
    return n > SH.big.verts || (!o.isInstancedMesh && !o.isSkinnedMesh && v.r > SH.big.radius);
  }
  // 别的投影灯（太阳、住宅套房里投影的筒灯）：手电每帧要求重画阴影时它们不跟着重画，只在有人要求时画
  let others = [];
  function scanBig() { bigList = []; others = []; scene.traverse((o) => { if (o.isMesh && o.castShadow && isBig(o)) bigList.push(o); else if (o.isLight && o.castShadow && o !== light && o.shadow) others.push(o); }); }
  void viewLayer; // 手电不照枪那一层：离光源只有三四十厘米，手和枪会一片死白；枪靠环境反射和枪口火光
  camera.add(light); camera.add(light.target);
  const wasNight = !!app.state?.night;
  const fogColor = new THREE.Color(B.fog.color), keepFog = new THREE.Color();

  // 探测射线：正中一条，上下左右各偏 spread 弧度一条（偏出去的落在泛光里，权重低一些）
  const origin = new THREE.Vector3(), fwd = new THREE.Vector3(), dir = new THREE.Vector3(), q = new THREE.Quaternion(), lastDir = new THREE.Vector3(), nowDir = new THREE.Vector3();
  const turnCos = Math.cos(A.turn ?? 0.12);
  const OFFS = [[0, 0, 1], [A.spread, 0, 0.62], [-A.spread, 0, 0.62], [0, A.spread, 0.55], [0, -A.spread, 0.7]], W = OFFS.map((o) => o[2]), dists = OFFS.map(() => 0);
  const ray = probe || ((o, d, max) => {
    const P = physics || app?.physics || globalThis.__G?.physics || null;
    const hit = P?.raycast?.(o, d, max);
    return hit && Number.isFinite(hit.dist) ? hit.dist : null;
  });
  function measure() {
    camera.updateMatrixWorld?.();
    camera.getWorldPosition(origin); camera.getWorldQuaternion(q); lastDir.set(0, 0, -1).applyQuaternion(q);
    for (let i = 0; i < OFFS.length; i++) {
      fwd.set(OFFS[i][0], OFFS[i][1], -1).normalize().applyQuaternion(q);
      dir.copy(fwd);
      let d = null; try { d = ray(origin, dir, A.ref * 2); } catch { d = null; }
      dists[i] = d > 0 ? d : T.distance;
    }
    near = nearOf(dists, W, T.distance);
    gainTo = torchGain(near, A);
  }

  function setEnabled(v) {
    v = !!v; if (v === enabled) return;
    enabled = v;
    if (enabled) beam(); // 画质（内存档）可能在两局之间换过：开的时候按当时的档重做光罩
    // 天色跟着换：开 → 入夜；关 → 回到进来时的样子
    app.setNight?.(enabled ? true : wasNight);
  }

  function update(dt) {
    t += dt;
    level = Math.max(0, Math.min(1, level + (enabled ? dt : -dt) / 1.4));
    open += (openTarget - open) * Math.min(1, dt * 1.5);
    // 应急电源偶尔抖一下：整层暗半秒
    if (level > 0.5) { flickT -= dt; if (flickT <= 0) { flickT = lerp(B.flicker.every[0], B.flicker.every[1], rng()); dip = B.flicker.time; } }
    dip = Math.max(0, dip - dt);
    const wob = dip > 0 ? 1 - B.flicker.dip * Math.abs(Math.sin(dip * 38)) : 1;
    // 室内自发光：夜景是 1，停电只留一点。昼夜渐变的那一秒多里渲染器自己在设，等它到位再接手
    const night = env?.night ?? 0;
    if (mats && level > 0 && Math.abs(night - (env?.target ?? night)) < 1e-3) {
      const g = lerp(night, B.glow * wob, level);
      if (Math.abs(g - glowNow) > 0.004) { glowNow = g; mats.power = lerp(1, B.power, level); mats.setNight(g); }
    } else if (mats && level === 0 && glowNow >= 0) { glowNow = -1; mats.power = 1; mats.setNight(night); }
    // 近处收光：每 every 秒探一次，变暗快、变亮慢（指数逼近，帧率高低结果一样）
    if (level > 0.01) {
      probeT -= dt;
      if (probeT > 0) { camera.getWorldQuaternion(q); if (nowDir.set(0, 0, -1).applyQuaternion(q).dot(lastDir) < turnCos) probeT = 0; } // 猛一转：马上探
      if (probeT <= 0) { probeT = A.every; measure(); }
      const tau = gainTo < gain ? A.down : A.up;
      gain += (gainTo - gain) * (1 - Math.exp(-dt / Math.max(1e-3, tau)));
    } else { gain = gainTo = 1; probeT = 0; }
    // 手电：亮度跟着渐变走，带一点手的晃动
    light.intensity = T.power * level * gain;
    light.target.position.x = 0.02 + Math.sin(t * 1.3) * 0.02 * T.sway;
    light.target.position.y = -0.02 + Math.sin(t * 1.9 + 1) * 0.015 * T.sway;
    light.visible = level > 0.01;
    shadowSync();
    if (shadowSize) { bigT -= dt; if (bigT <= 0) { bigT = 2; scanBig(); } } else if (bigList.length) bigList = [];
  }

  /**
   * 这一帧的阴影图：渲染器的阴影是「有人要求才重画」（shadowMap.autoUpdate = false，漫游里只有楼层挪动、换视角时才要求）。
   * 手电要每帧（均衡档隔帧）重画自己那张，但不能顺带把太阳那张 4096² 的也每帧重画：太阳那张改成只在有人要求时画。
   * 只画手电那张的帧里，世界的大批次不投影（见 TORCH_SHADOW.big）。返回还原函数。
   */
  function shadowBegin() {
    const r = env?.renderer, sm = r?.shadowMap, sun = env?.sun;
    if (!shadowSize || !light.visible || !sm?.enabled) return null;
    const asked = !!sm.needsUpdate, held = sun?.shadow && !others.includes(sun) ? [sun, ...others] : others, keepAuto = held.map((l) => l.shadow.autoUpdate);
    for (const l of held) { l.shadow.autoUpdate = false; if (asked) l.shadow.needsUpdate = true; }
    const due = shadowFrame++ % Math.max(1, SH.every[tierOf()] || 1) === 0;
    let off = null;
    if (due) {
      light.shadow.needsUpdate = true; sm.needsUpdate = true;
      if (!asked) { off = bigList.filter((o) => o.castShadow); for (const o of off) o.castShadow = false; }
    }
    return () => { if (off) for (const o of off) o.castShadow = true; held.forEach((l, i) => { l.shadow.autoUpdate = keepAuto[i]; }); };
  }

  /** 画这一帧之前：把补光、环境反射、月光、曝光压下去，雾拉近。返回还原函数（画完马上调）。view：画枪那一层（不碰阴影图：枪那一层不画阴影，也别把隔帧的节拍数乱） */
  function begin({ view = false } = {}) {
    if (!(level > 0) || !env) return null;
    const { hemi, sun } = env, renderer = env.renderer, fog = scene.fog;
    const keep = [hemi.intensity, sun.intensity, scene.environmentIntensity, renderer.toneMappingExposure, fog?.near, fog?.far];
    if (fog) keepFog.copy(fog.color);
    hemi.intensity *= lerp(1, B.hemi, level); sun.intensity *= lerp(1, B.sun, level);
    scene.environmentIntensity *= lerp(1, B.room, level); renderer.toneMappingExposure *= lerp(1, B.exposure, level);
    if (fog) { fog.near = lerp(fog.near, lerp(B.fog.near, B.fog.openNear, open), level); fog.far = lerp(fog.far, lerp(B.fog.far, B.fog.openFar, open), level); fog.color.lerp(fogColor, level); }
    const shadowUndo = view ? null : shadowBegin();
    return () => {
      [hemi.intensity, sun.intensity, scene.environmentIntensity, renderer.toneMappingExposure] = keep;
      if (fog) { fog.near = keep[4]; fog.far = keep[5]; fog.color.copy(keepFog); }
      shadowUndo?.();
    };
  }

  return {
    get enabled() { return enabled; }, set enabled(v) { setEnabled(v); },
    get level() { return level; }, get gain() { return gain; }, get near() { return near; }, light, update, begin,
    /**
     * 直接到位：停电程度、室外程度跳到目标值，不再花 1.4 秒渐变。只在开局画第一帧之前用（jimao/run.js）：
     * 丧尸围城一进来就是停电，第一帧的雾已经拉近，远平面跟着收（fog-cull.js），第一帧只传近处的模型——
     * 不然第一帧按三公里的雾把整片园区都传上去，手机上卡十来秒、内存冲顶。
     */
    snap() {
      level = enabled ? 1 : 0; open = openTarget;
      // 供电也马上断：室内灯池（render/indoor-lighting.js）排在停电前面更新，等到第一次 update 才断电的话，第一帧还会按八盏灯亮着画（着色器也按那个盏数多编一套）。
      // 自发光多少由后面的 setNight / update 定；glowNow 记 1（正常夜景），第一次 update 一定会重设，关掉、销毁时也知道要还原
      if (mats && level > 0) { mats.power = B.power; glowNow = 1; mats.setNight(mats.night ?? 0); }
    },
    /** 手电阴影图现在多大（0 = 不投）；不投手电影子的大网格有几个（调试、实拍用） */
    get shadowSize() { return shadowSize; }, get bigCasters() { return bigList.length; },
    /** 人在室外 / 直升机上（0–1）：雾退远 */
    set open(v) { openTarget = Math.max(0, Math.min(1, +v || 0)); }, get open() { return open; },
    dispose() { setEnabled(false); light.shadow.map?.dispose(); light.shadow.map = null; if (mats && glowNow >= 0) { mats.power = 1; mats.setNight(env?.night ?? 0); } light.removeFromParent(); light.target.removeFromParent(); light.map = null; cookie?.dispose(); light.dispose(); },
  };
}
