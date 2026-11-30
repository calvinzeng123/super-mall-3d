// 几猫的画面：世界和枪先画进一张离屏 HDR 图，再用一个全屏三角形贴回屏幕，顺手做完调色和玩法反馈。
//
// 玩法反馈（公式照搬原游戏的合成着色器）：受伤红边、低血量去色和脉动暗角、开镜收紧的暗角、受伤时的轻微色散、开火闪白、黑场淡入淡出。
//
// 电影感调色（第十一轮；所有档位都有，只是一遍全屏着色器里的算术）：
//   1. 色调曲线：不再用渲染器的 ACES / Neutral（以前低、均衡档是 ACES，精细、极致档开了 HDR 变成 Neutral，同一个场景两种亮度），
//      统一换成一条带「脚」的胶片曲线（Lottes 2016：对比度 a、肩部 d、白点 hdrMax、中灰 0.18 → midOut）。
//      ACES 在 0.003 的线性亮度上只剩 1/255，停电的室内大片暗部会被压成纯黑；这条曲线（室内 a = 1.45）同一处 2/255，加上 lift 有 3.7–6/255，暗部的层次留得住。
//   2. 在 sRGB 编码空间里调色：分离色调（暗部偏冷、亮部偏暖）、lift / gamma / gain、绕中点的 S 曲线、整体略去色、暗部更灰。
//      lift 让黑位停在 3–6/255 的冷灰（胶片的黑，不是显示器的 0），A 把夜里压得更暗、光斑更硬，暗处也不会死黑一片。
//   3. 三套预设（GRADE_PRESETS，纯数据）：停电的室内、楼顶 / 直升机（室外月光）、零点突围的白天（暖、灰尘、去色的军事片）；
//      按停电程度和「在不在室外」（blackout.level / open）算权重，平滑混合，进出楼顶不会跳。
//   4. 胶片颗粒（每帧换、暗部多亮部少，顺带打散夜景暗部渐变的色带；手机上减到六成）、更自然的暗角、对比度自适应锐化
//      （AMD CAS 的思路：边缘对比度已经高的地方少锐化，不出白边；渲染分辨率低于屏幕时加强，补低档的 0.85 倍渲染）。
// 泛光（均衡 / 精细 / 极致）：在离屏 HDR 图上取超过阈值的部分，半分辨率起做 3–5 级下采样再逐级上采样累加（双 Kawase 核），
//   只有灯具、枪口火光、信号弹、火、手电贴墙的过曝芯会溢光；低档不做。漫游自己的夜景柔光 / HDR 管线在零点突围里不再跑（env.outerPost）。
// 环境光遮蔽（精细档半分辨率、极致档全分辨率）：离屏图带一张深度图，世界画完、枪还没画的时候算 GTAO（和漫游的 HDR 管线同一套着色器），
//   合成时乘进去；枪那一层清过深度（深度 < 1 的像素就是枪），不受遮蔽。墙角、柱脚、地上的箱子、丧尸脚下都压上接触阴影。
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { createAoMaterials } from '../render/post.js';

const fz = Object.freeze, v3 = (r, g, b) => fz([r, g, b]);
/**
 * 调色预设。每一项：
 *   exposure 曝光倍数（乘在渲染器的曝光上）；contrast / shoulder / hdrMax / midOut 色调曲线（见 toneCurve）；
 *   lift / gamma / gain：抬黑位（黑场变成这个颜色）、中间调的伽马（> 1 变亮）、白点增益，各 RGB 三个数；
 *   shadowTint / highTint：分离色调，暗部、亮部各加多少（sRGB 编码值，正负抵消，不改亮度）；
 *   sat 整体饱和度、shadowSat 暗部再乘的饱和度；scurve S 曲线强度（0 = 不加）、pivot 它的中点；
 *   vignette 暗角深度、vigInner 从多远开始（0 = 画面正中，1 = 四角）；grain 颗粒强度（sRGB 编码值）；
 *   bloom 泛光强度、threshold 泛光阈值（曝光以后的线性亮度）。
 */
export const GRADE_PRESETS = fz({
  // 停电的商场室内：冷、灰、暗部偏青蓝，手电和应急灯的亮处略暖；暗角重一点，把视线收向手电光斑
  siegeIn: fz({ exposure: 1, contrast: 1.45, shoulder: 0.97, hdrMax: 8, midOut: 0.165,
    lift: v3(0.006, 0.010, 0.018), gamma: v3(1, 1, 1.02), gain: v3(1.03, 1, 0.95), shadowTint: v3(-0.014, 0.004, 0.02), highTint: v3(0.035, 0.014, -0.025),
    sat: 0.92, shadowSat: 0.75, scurve: 0.3, pivot: 0.42, vignette: 0.5, vigInner: 0.05, grain: 0.045, bloom: 0.9, threshold: 1 }),
  // 楼顶 / 直升机：月光下的室外，更冷、黑位更高（夜空不是纯黑），暗角轻一点（要看得到远处的尸群）
  siegeOut: fz({ exposure: 1.08, contrast: 1.35, shoulder: 0.97, hdrMax: 8, midOut: 0.17,
    lift: v3(0.008, 0.013, 0.026), gamma: v3(1, 1, 1.02), gain: v3(1, 1, 0.98), shadowTint: v3(-0.015, 0, 0.025), highTint: v3(0.01, 0.005, -0.01),
    sat: 0.88, shadowSat: 0.7, scurve: 0.24, pivot: 0.42, vignette: 0.38, vigInner: 0.08, grain: 0.04, bloom: 0.8, threshold: 1 }),
  // 零点突围的白天：暖、灰尘感、去色的军事片。黑位抬成暖灰（空气里的尘），暗部略偏橄榄绿，高光偏暖；泛光只留给枪口和爆炸
  zeroDay: fz({ exposure: 0.92, contrast: 1.35, shoulder: 0.975, hdrMax: 10, midOut: 0.18,
    lift: v3(0.026, 0.022, 0.014), gamma: v3(1, 1, 0.97), gain: v3(1.0, 0.97, 0.86), shadowTint: v3(-0.006, 0.006, 0.006), highTint: v3(0.02, 0.01, -0.02),
    sat: 0.66, shadowSat: 0.8, scurve: 0.28, pivot: 0.48, vignette: 0.32, vigInner: 0.1, grain: 0.025, bloom: 0.4, threshold: 1.4 }),
});
const KEYS = Object.keys(GRADE_PRESETS.siegeIn);

/**
 * 各档位多做的事：bloom 泛光几级（0 = 不做）、ao 遮蔽图相对画面的分辨率（0 = 不做）、sharpen 锐化强度（CAS 的负权重上限）、
 * ca 平时的径向色散。低档（手机）只有那一遍全屏调色，不多画任何缓冲。
 */
export const GRADE_TIERS = fz({
  low: fz({ bloom: 0, ao: 0, sharpen: 0.12, ca: 0 }),
  balanced: fz({ bloom: 3, ao: 0, sharpen: 0.08, ca: 0.0015 }),
  high: fz({ bloom: 4, ao: 0.5, sharpen: 0.06, ca: 0.0015 }),
  ultra: fz({ bloom: 5, ao: 1, sharpen: 0.05, ca: 0.0015 }),
});
/** 遮蔽：取样半径（米，墙角、柱脚、脚下那一圈）、压暗程度、GTAO 每像素取样数和降噪取样数 */
// 第一版 0.8 米 / 0.85 在截图里几乎看不出（夜里大半是手电直射光，遮蔽只压一层）：半径放到 1 米、合成时取平方，柱脚、箱子底、脚下那一圈才压得出来
export const GRADE_AO = fz({ radius: 1, intensity: 1, samples: 12, denoise: 8 });

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** 三套预设的权重：night 停电程度（0 = 零点突围的白天），open 在室外的程度（楼顶 0.7、直升机 1） */
export function presetWeights(night = 0, open = 0) {
  const n = clamp01(night), o = smooth(0, 0.7, open);
  return { siegeIn: n * (1 - o), siegeOut: n * o, zeroDay: 1 - n };
}

/** 按权重混合预设（数和三元组逐项线性混合），结果写进 out */
export function blendPreset(weights, presets = GRADE_PRESETS, out = {}) {
  let sum = 0; for (const k in weights) sum += weights[k] || 0;
  for (const key of KEYS) {
    const tri = Array.isArray(presets.siegeIn[key]);
    let acc = tri ? [0, 0, 0] : 0;
    for (const name in weights) {
      const w = (weights[name] || 0) / (sum || 1), v = presets[name]?.[key]; if (!w || v == null) continue;
      if (tri) for (let i = 0; i < 3; i++) acc[i] += v[i] * w; else acc += v * w;
    }
    out[key] = acc;
  }
  return out;
}

/**
 * Lottes 2016 的色调曲线 f(x) = x^a / ((x^a)^d · b + c)：a 管对比度（> 1 暗部有个柔和的脚），d 管肩部，
 * hdrMax 映射到 1（白点），中灰 midIn 映射到 midOut。返回着色器要的 [a, d, b, c]。
 */
export function toneCurve({ contrast: a, shoulder: d, hdrMax, midOut }, midIn = 0.18) {
  const pa = Math.pow(midIn, a), pad = Math.pow(midIn, a * d), ha = Math.pow(hdrMax, a), had = Math.pow(hdrMax, a * d);
  const den = (had - pad) * midOut;
  return [a, d, (-pa + ha * midOut) / den, (had * pa - ha * pad * midOut) / den];
}
/** 同一条曲线在 CPU 上算（测试、标定用） */
export function applyCurve([a, d, b, c], x) { const z = Math.pow(Math.max(0, x), a); return z / (Math.pow(z, d) * b + c); }

/**
 * 这一档实际做什么：quality（画质管理器的当前结果：tier、pixelRatio），fx（性能微调里的「光影特效」：false 关泛光和遮蔽，true 低档也开泛光），
 * scale（渲染分辨率 / 屏幕像素比：低于 1 时锐化加强）。
 */
export function gradeFeatures(quality, { fx = null, scale = 1 } = {}) {
  const tier = GRADE_TIERS[quality?.tier] || GRADE_TIERS.low;
  const bloom = fx === false ? 0 : fx === true ? Math.max(3, tier.bloom) : tier.bloom;
  const ao = fx === false ? 0 : tier.ao;
  const sharpen = Math.min(0.2, tier.sharpen + 0.3 * Math.max(0, 1 - scale));
  return { bloom, ao, sharpen, ca: tier.ca };
}

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const FRAGMENT = /* glsl */`
uniform sampler2D tScene;
#ifdef BLOOM
uniform sampler2D tBloom; uniform float uBloom;
#endif
#ifdef AO
uniform sampler2D tAo, tDepth; uniform float uAoAmt;
#endif
uniform vec2 uTexel;
uniform float uAspect, uDamage, uLowHealth, uAds, uFlash, uFadeK, uSaturation, uCA, uTime, uSharpen;
uniform float uExposure, uSat, uShadowSat, uContrast, uPivot, uVignette, uVigInner, uGrain;
uniform vec4 uCurve; uniform vec3 uLift, uGammaInv, uGain, uShadowTint, uHighTint;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// x^a 和 (x^a)^d 共用一次 log2（每个通道一次 log、两次 exp，比两次 pow 省一半）
vec3 curve(vec3 x) { vec3 lx = log2(max(x, 1e-6)); return exp2(uCurve.x * lx) / (exp2(uCurve.x * uCurve.y * lx) * uCurve.z + uCurve.w); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(0.41666)) - 0.055, step(0.0031308, c)); }
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 c = vUv - 0.5;
  float r2 = dot(c * vec2(uAspect, 1.0), c * vec2(uAspect, 1.0)) / (0.25 * (uAspect * uAspect + 1.0));
  vec3 col = texture2D(tScene, vUv).rgb;
  vec3 base = col;
  #ifdef SHARPEN
  {
    // 对比度自适应锐化：十字四个邻居；局部对比度在 x/(1+x) 压过的空间里估（HDR 高光不会锐出白边），已经很锐的边少加
    vec3 n = texture2D(tScene, vUv + vec2(0.0, uTexel.y)).rgb, s = texture2D(tScene, vUv - vec2(0.0, uTexel.y)).rgb;
    vec3 e = texture2D(tScene, vUv + vec2(uTexel.x, 0.0)).rgb, w = texture2D(tScene, vUv - vec2(uTexel.x, 0.0)).rgb;
    vec3 mn = min(col, min(min(n, s), min(e, w))), mx = max(col, max(max(n, s), max(e, w)));
    mn /= 1.0 + mn; mx /= 1.0 + mx;
    vec3 wgt = -uSharpen * sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
    col = max((col + (n + s + e + w) * wgt) / (1.0 + 4.0 * wgt), 0.0);
  }
  #endif
  // 径向色散：平时几乎看不出，受伤时变大（加的是差值，锐化留着）
  float ca = uCA + uDamage * 0.006;
  if (ca > 1e-4) { vec2 off = c * r2 * ca; col.r += texture2D(tScene, vUv + off).r - base.r; col.b += texture2D(tScene, vUv - off).b - base.b; }
  #ifdef AO
  // 枪那一层画之前清过深度：深度 < 1 的是枪，不压遮蔽
  float ao = texture2D(tAo, vUv).r;
  col *= texture2D(tDepth, vUv).x < 1.0 ? 1.0 : mix(1.0, ao * ao, uAoAmt);
  #endif
  col *= uExposure;
  #ifdef BLOOM
  col += texture2D(tBloom, vUv).rgb * uBloom;
  #endif
  col += vec3(1.0, 0.97, 0.9) * uFlash * 2.5;
  col = clamp(curve(col), 0.0, 1.0);
  float lin = luma(col);
  col = srgb(col);
  // 分离色调：暗部偏冷、亮部偏暖
  float l = luma(col);
  col += uShadowTint * (1.0 - smoothstep(0.0, 0.55, l)) + uHighTint * smoothstep(0.35, 1.0, l);
  // lift / gamma / gain：黑场停在 lift 的颜色上，不是 0
  col = clamp(uGain * col + uLift * (1.0 - col), 0.0, 1.0);
  col = pow(col, uGammaInv);
  // S 曲线：绕 pivot，0 和 1 不动
  col += uContrast * (col - uPivot) * col * (1.0 - col) * 4.0;
  // 饱和度：整体略去色，暗部再灰一些；低血量、受伤时去色
  l = luma(col);
  float sat = uSat * mix(uShadowSat, 1.0, smoothstep(0.04, 0.45, l)) * uSaturation * (1.0 - 0.65 * uLowHealth) * (1.0 - 0.5 * uDamage);
  col = mix(vec3(l), col, sat);
  // 暗角：底子（预设）+ 低血量 + 开镜收紧（乘在线性亮度上的量换到编码空间：开平方，近似 2.2 次方根）
  float vig = uVignette + uLowHealth * 0.55 + uAds * 0.22;
  float vr = smoothstep(uVigInner - uAds * 0.08, 1.05, r2);
  col *= sqrt(max(1.0 - vig * vr * vr * (3.0 - 2.0 * vr), 0.0));
  // 受伤：四周红边；低血量：红边随心跳脉动（平时整段跳过）
  if (uDamage + uLowHealth > 0.001) {
    float edge = smoothstep(0.18, 1.0, r2);
    vec3 red = srgb(vec3(0.55, 0.02, 0.01) * (0.35 + lin));
    col = mix(col, red, clamp(uDamage * edge * 0.85 + uLowHealth * edge * edge * 0.25 * (0.75 + 0.25 * sin(uTime * 5.0)), 0.0, 1.0));
  }
  // 胶片颗粒：两次哈希相加（三角分布，比均匀噪声柔），每帧换；暗部多、亮部少
  vec2 gp = gl_FragCoord.xy + fract(uTime * 7.31) * vec2(517.0, 293.0);
  col += (hash(gp) + hash(gp + 71.3) - 1.0) * uGrain * (1.0 - 0.7 * l);
  col *= uFadeK; // 黑场：(1 - fade) 的 2.2 次方根，在 CPU 上算好
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

// 泛光：亮部提取（半分辨率，4 个双线性取样 = 4×4 个像素；按 1/(1+亮度) 加权，单个极亮的像素不会闪）
const BLOOM_PREFILTER = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uExposure, uThreshold; varying vec2 vUv;
vec3 pick(vec2 uv, out float w) {
  vec3 c = texture2D(tSrc, uv).rgb * uExposure; float br = max(c.r, max(c.g, c.b)), knee = 0.5 * uThreshold;
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee); soft = soft * soft / (4.0 * knee + 1e-4);
  c *= max(soft, br - uThreshold) / max(br, 1e-4);
  w = 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); return c * w;
}
void main() {
  float a, b, c, d;
  vec3 s = pick(vUv + uTexel * vec2(-1.0, -1.0), a) + pick(vUv + uTexel * vec2(1.0, -1.0), b) + pick(vUv + uTexel * vec2(-1.0, 1.0), c) + pick(vUv + uTexel, d);
  gl_FragColor = vec4(min(s / (a + b + c + d), vec3(64.0)), 1.0);
}`;
// 双 Kawase：下采样 5 个取样，上采样 8 个取样（加到上一级上）
const BLOOM_DOWN = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec2 h = uTexel * 0.5;
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0 + texture2D(tSrc, vUv - h).rgb + texture2D(tSrc, vUv + h).rgb
    + texture2D(tSrc, vUv + vec2(h.x, -h.y)).rgb + texture2D(tSrc, vUv - vec2(h.x, -h.y)).rgb;
  gl_FragColor = vec4(s / 8.0, 1.0);
}`;
const BLOOM_UP = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec2 h = uTexel * 0.5;
  vec3 s = texture2D(tSrc, vUv + vec2(-h.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv + vec2(h.x * 2.0, 0.0)).rgb
    + texture2D(tSrc, vUv + vec2(0.0, -h.y * 2.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, h.y * 2.0)).rgb
    + (texture2D(tSrc, vUv + h).rgb + texture2D(tSrc, vUv - h).rgb + texture2D(tSrc, vUv + vec2(h.x, -h.y)).rgb + texture2D(tSrc, vUv - vec2(h.x, -h.y)).rgb) * 2.0;
  gl_FragColor = vec4(s / 12.0, 1.0);
}`;

/**
 * samples：离屏图的多重采样数（画布本身的抗锯齿在离屏图上不起作用）。
 * quality()：画质管理器的当前结果（tier、pixelRatio），决定泛光几级、遮蔽多大；mood()：{ night, open }（停电程度、在不在室外），决定用哪套预设；
 * camera：世界的相机（算遮蔽用）；mobile：手机上颗粒减到六成。
 */
export function createGrade(renderer, post, { samples = 4, quality = () => null, mood = () => null, camera = null, mobile = false } = {}) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples });
  target.texture.name = 'jimao-scene';
  const uniforms = {
    tScene: { value: target.texture }, tBloom: { value: null }, tAo: { value: null }, tDepth: { value: null },
    uTexel: { value: new THREE.Vector2(1, 1) }, uAspect: { value: 1 }, uDamage: { value: 0 }, uLowHealth: { value: 0 }, uAds: { value: 0 },
    uFlash: { value: 0 }, uFadeK: { value: 1 }, uSaturation: { value: 1 }, uCA: { value: 0 }, uTime: { value: 0 }, uSharpen: { value: 0 },
    uExposure: { value: 1 }, uSat: { value: 1 }, uShadowSat: { value: 1 }, uContrast: { value: 0 }, uPivot: { value: 0.4 }, uVignette: { value: 0.12 },
    uVigInner: { value: 0.15 }, uGrain: { value: 0 }, uBloom: { value: 0 }, uAoAmt: { value: GRADE_AO.intensity },
    uCurve: { value: new THREE.Vector4(1, 1, 1, 0) }, uLift: { value: new THREE.Vector3() }, uGammaInv: { value: new THREE.Vector3(1, 1, 1) },
    uGain: { value: new THREE.Vector3(1, 1, 1) }, uShadowTint: { value: new THREE.Vector3() }, uHighTint: { value: new THREE.Vector3() },
  };
  const material = new THREE.ShaderMaterial({ name: 'jimao-grade', uniforms, fragmentShader: FRAGMENT, vertexShader: VERTEX, depthTest: false, depthWrite: false, toneMapped: false });
  const quad = new FullScreenQuad(material), size = new THREE.Vector2();
  const pass = (frag) => new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uExposure: { value: 1 }, uThreshold: { value: 1 } },
    vertexShader: VERTEX, fragmentShader: frag, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
  let bloomParts = null, aoParts = null, feat = { bloom: 0, ao: 0, sharpen: 0, ca: 0 }, fx = null, misses = 0, lastT = null, defKey = '';
  const cur = blendPreset(presetWeights(0, 0)), want = {};

  function buildBloom(levels) {
    disposeBloom();
    const mips = [];
    for (let i = 0; i < levels; i++) { const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }); t.texture.name = `jimao-bloom-${i}`; mips.push(t); }
    const up = pass(BLOOM_UP); up.blending = THREE.CustomBlending; up.blendSrc = THREE.OneFactor; up.blendDst = THREE.OneFactor; up.blendEquation = THREE.AddEquation;
    bloomParts = { mips, pre: pass(BLOOM_PREFILTER), down: pass(BLOOM_DOWN), up, w: 0, h: 0 };
  }
  function disposeBloom() { if (!bloomParts) return; for (const t of bloomParts.mips) t.dispose(); for (const k of ['pre', 'down', 'up']) bloomParts[k].dispose(); bloomParts = null; }
  function buildAo() {
    disposeAo();
    const { gtao, denoise } = createAoMaterials({ samples: GRADE_AO.samples, denoiseSamples: GRADE_AO.denoise });
    const make = (n) => { const t = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }); t.texture.name = n; return t; };
    aoParts = { gtao, denoise, raw: make('jimao-ao-raw'), clean: make('jimao-ao'), w: 0, h: 0 };
  }
  function disposeAo() { if (!aoParts) return; for (const k of ['gtao', 'denoise']) { aoParts[k].uniforms.tNoise.value?.dispose(); aoParts[k].dispose(); } aoParts.raw.dispose(); aoParts.clean.dispose(); aoParts = null; }
  /** 离屏图要不要带深度图（遮蔽要读）：换的时候整张重建 */
  function depthTarget(on) {
    if (!!target.depthTexture === on) return;
    target.depthTexture?.dispose(); target.dispose();
    target.depthTexture = on ? new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) : null;
    target.width = target.height = 0; // begin() 里按画面尺寸重设（深度图的尺寸 three 自己跟上）
  }
  /** 档位、像素比可能随时变（设置面板、自动降档）：每帧对一遍，只在变了的时候重建 */
  function configure() {
    const q = quality() || {}, dpr = globalThis.devicePixelRatio || 1;
    feat = gradeFeatures(q, { fx, scale: renderer.getPixelRatio() / dpr });
    if (feat.bloom && bloomParts?.mips.length !== feat.bloom) buildBloom(feat.bloom); else if (!feat.bloom && bloomParts) disposeBloom();
    if (feat.ao && !aoParts) buildAo(); else if (!feat.ao && aoParts) disposeAo();
    depthTarget(!!feat.ao);
    const key = `${feat.bloom ? 1 : 0}${feat.ao ? 1 : 0}${feat.sharpen > 0 ? 1 : 0}`;
    if (key !== defKey) {
      defKey = key; material.defines = {};
      if (feat.bloom) material.defines.BLOOM = 1; if (feat.ao) material.defines.AO = 1; if (feat.sharpen > 0) material.defines.SHARPEN = 1;
      material.needsUpdate = true;
    }
  }
  function fullscreen(mat, to, clear = null) {
    renderer.setRenderTarget(to);
    if (clear !== null) { renderer.setClearColor(clear, 1); renderer.clear(true, false, false); }
    quad.material = mat; quad.render(renderer);
  }
  function renderBloom(exposure, threshold) {
    const B = bloomParts, { mips } = B;
    let w = Math.max(1, size.x >> 1), h = Math.max(1, size.y >> 1);
    if (B.w !== w || B.h !== h) { B.w = w; B.h = h; for (const t of mips) { t.setSize(w, h); w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); } }
    B.pre.uniforms.tSrc.value = target.texture; B.pre.uniforms.uTexel.value.set(1 / size.x, 1 / size.y);
    B.pre.uniforms.uExposure.value = exposure; B.pre.uniforms.uThreshold.value = threshold;
    fullscreen(B.pre, mips[0]);
    for (let i = 1; i < mips.length; i++) { B.down.uniforms.tSrc.value = mips[i - 1].texture; B.down.uniforms.uTexel.value.set(1 / mips[i - 1].width, 1 / mips[i - 1].height); fullscreen(B.down, mips[i]); }
    for (let i = mips.length - 1; i > 0; i--) { B.up.uniforms.tSrc.value = mips[i].texture; B.up.uniforms.uTexel.value.set(1 / mips[i].width, 1 / mips[i].height); fullscreen(B.up, mips[i - 1]); }
    return mips[0].texture;
  }

  return {
    target,
    /** 改多重采样数（性能微调里的「抗锯齿」）：0 关掉。离屏图下一帧按新的采样数重建 */
    setSamples(n) { n = Math.max(0, n | 0); if (target.samples !== n) { target.samples = n; target.dispose(); } },
    get samples() { return target.samples; },
    /** 性能微调里的「光影特效」：null 跟档位，false 关泛光和遮蔽，true 低档也开泛光 */
    setFx(v) { fx = typeof v === 'boolean' ? v : null; },
    /** 现在做了哪些（诊断、测试用） */
    info() { return { ...feat, depth: !!target.depthTexture, preset: { ...cur } }; },
    /** 这一帧往离屏图里画 */
    begin() {
      configure();
      renderer.getDrawingBufferSize(size);
      if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
      renderer.setRenderTarget(target);
    },
    /** 世界画完、枪还没画：算遮蔽（只读这张离屏图的深度，不把场景再画一遍）。画完把目标交回离屏图 */
    world() {
      if (!feat.ao || !aoParts || !camera || renderer.getRenderTarget() !== target || !target.depthTexture) return;
      const A = aoParts, w = Math.max(1, Math.round(size.x * feat.ao)), h = Math.max(1, Math.round(size.y * feat.ao));
      if (A.w !== w || A.h !== h) { A.w = w; A.h = h; A.raw.setSize(w, h); A.clean.setSize(w, h); A.gtao.uniforms.resolution.value.set(w, h); A.denoise.uniforms.resolution.value.set(w, h); }
      const auto = renderer.autoClear, cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
      renderer.autoClear = false;
      const u = A.gtao.uniforms, depth = target.depthTexture;
      u.tDepth.value = depth; u.radius.value = GRADE_AO.radius; u.cameraNear.value = camera.near; u.cameraFar.value = camera.far;
      u.cameraProjectionMatrix.value.copy(camera.projectionMatrix); u.cameraProjectionMatrixInverse.value.copy(camera.projectionMatrixInverse);
      u.cameraWorldMatrix.value.copy(camera.matrixWorld);
      fullscreen(A.gtao, A.raw, 0xffffff);
      const d = A.denoise.uniforms; d.tDiffuse.value = A.raw.texture; d.tDepth.value = depth; d.cameraProjectionMatrixInverse.value.copy(camera.projectionMatrixInverse);
      fullscreen(A.denoise, A.clean, 0xffffff);
      renderer.setClearColor(cc, ca); renderer.autoClear = auto;
      renderer.setRenderTarget(target);
    },
    /** 贴回屏幕。返回 false：这一帧的世界没画进离屏图（某条后处理直接上了屏），这时不拿空图 / 旧图盖住屏幕，宁可这一帧不调色 */
    end(time) {
      if (renderer.getRenderTarget() !== target) { renderer.setRenderTarget(null); misses++; return false; }
      // 预设：按停电、室外的程度混合，再往目标值平滑靠（半秒左右）
      const m = mood() || {}, dt = lastT == null ? 1 : Math.max(0, Math.min(0.25, time - lastT)); lastT = time;
      blendPreset(presetWeights(m.night ?? 0, m.open ?? 0), GRADE_PRESETS, want);
      const k = dt >= 1 ? 1 : 1 - Math.exp(-dt / 0.5);
      for (const key of KEYS) { if (Array.isArray(want[key])) for (let i = 0; i < 3; i++) cur[key][i] += (want[key][i] - cur[key][i]) * k; else cur[key] += (want[key] - cur[key]) * k; }
      const exposure = renderer.toneMappingExposure * cur.exposure;
      const auto = renderer.autoClear; renderer.autoClear = false;
      if (feat.bloom && bloomParts) uniforms.tBloom.value = renderBloom(exposure, cur.threshold);
      renderer.autoClear = auto;
      const U = uniforms;
      U.uAspect.value = size.x / Math.max(1, size.y); U.uTexel.value.set(1 / size.x, 1 / size.y);
      U.uDamage.value = post.damage || 0; U.uLowHealth.value = post.lowHealth || 0; U.uAds.value = post.ads || 0;
      U.uFlash.value = post.flash || 0; U.uFadeK.value = Math.pow(Math.max(0, 1 - (post.fade || 0)), 0.4545); U.uSaturation.value = post.saturation ?? 1; U.uTime.value = time;
      U.uCA.value = feat.ca; U.uSharpen.value = feat.sharpen;
      U.uExposure.value = exposure; U.uCurve.value.fromArray(toneCurve(cur));
      U.uLift.value.fromArray(cur.lift); U.uGain.value.fromArray(cur.gain); U.uGammaInv.value.set(1 / cur.gamma[0], 1 / cur.gamma[1], 1 / cur.gamma[2]);
      U.uShadowTint.value.fromArray(cur.shadowTint); U.uHighTint.value.fromArray(cur.highTint);
      U.uSat.value = cur.sat; U.uShadowSat.value = cur.shadowSat; U.uContrast.value = cur.scurve; U.uPivot.value = cur.pivot;
      U.uVignette.value = cur.vignette; U.uVigInner.value = cur.vigInner; U.uGrain.value = cur.grain * (mobile ? 0.6 : 1);
      U.uBloom.value = feat.bloom ? cur.bloom / feat.bloom : 0;
      if (feat.ao && aoParts) { U.tAo.value = aoParts.clean.texture; U.tDepth.value = target.depthTexture; }
      renderer.setRenderTarget(null);
      quad.material = material; quad.render(renderer);
      return true;
    },
    /** 有多少帧因为没画进离屏图而跳过了调色（诊断用） */
    get misses() { return misses; },
    dispose() { disposeBloom(); disposeAo(); target.depthTexture?.dispose(); target.dispose(); material.dispose(); quad.dispose(); },
  };
}
