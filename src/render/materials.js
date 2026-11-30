// 共享材质库。室内材质在夜间按自身颜色自发光（模拟室内照明），室外材质不发光。
import * as THREE from 'three';
import { floorTexture, stepTexture, chevronTexture } from './textures.js';
import { FLOOR_SURFACES, pbrOptions, metricFloor, detailFor, worldWear, uvDetail, setWorldGrime, setWorldWear, setDetailGame, carFinish, GAME_WEAR } from './pbr.js';
import { createFacadeMaterials } from './facade-materials.js';
import { MEM } from './device.js';

/** 让 emissive 乘以顶点色：夜间每个表面按自身颜色"亮起来" */
function patchVertexEmissive(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n\ttotalEmissiveRadiance *= vColor.rgb;\n#endif',
    );
  };
  mat.customProgramCacheKey = () => 'vertex-emissive';
  return mat;
}

const WARM = new THREE.Color(1.0, 0.9, 0.76);

/**
 * 绿植叶团、花球的细节（不用贴图、不多占内存）：以前是 flatShading 的二十面体，一块块平面像宝石。现在法线是圆的（batch.js 的 SOFT_TEMPLATES），
 * 片元里按世界坐标取两层值噪声：cluster（米⁻¹）一簇簇叶子的深浅、leaf 细碎的叶片明暗，亮过 glint 阈值的是向光的嫩叶（偏黄绿）；
 * bump：叶簇的凹凸（按噪声的屏幕导数扰动法线）只在非省内存档做（MEM.decor）。
 */
export const LEAF = Object.freeze({ cluster: 2.3, leaf: 9, depth: 0.34, fine: 0.32, glint: 0.86, glintGain: 0.12, bump: 0.45 });
// 着色器里先把世界坐标转一个角度再取噪声（值噪声的格子不和楼的轴线对齐，近看不出方块）；细叶两层频率叠，
// 远处一个像素跨过好几片叶子时细叶淡成平均值（按 fwidth），不闪成一片噪点
export function leafDetail(mat, bump = MEM.decor, L = LEAF) {
  if (!mat?.isMeshStandardMaterial) return mat;
  mat.flatShading = false;
  const f = (x) => Number(x).toFixed(3);
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLeafPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvLeafPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vLeafPos;
float leafHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float leafNoise(vec3 x) { vec3 i = floor(x), u = fract(x); u = u * u * (3.0 - 2.0 * u);
  return mix(mix(mix(leafHash(i), leafHash(i + vec3(1, 0, 0)), u.x), mix(leafHash(i + vec3(0, 1, 0)), leafHash(i + vec3(1, 1, 0)), u.x), u.y),
             mix(mix(leafHash(i + vec3(0, 0, 1)), leafHash(i + vec3(1, 0, 1)), u.x), mix(leafHash(i + vec3(0, 1, 1)), leafHash(i + vec3(1, 1, 1)), u.x), u.y), u.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 leafQ = mat3(0.8, 0.36, -0.48, -0.6, 0.48, -0.64, 0.0, 0.8, 0.6) * vLeafPos;
float leafC = leafNoise(leafQ * ${f(L.cluster)}), leafF = leafNoise(leafQ * ${f(L.leaf)} + 7.1) * 0.65 + leafNoise(leafQ * ${f(L.leaf * 1.9)} + 3.7) * 0.35;
leafF = mix(leafF, 0.5, clamp(length(fwidth(leafQ)) * ${f(L.leaf * 1.2)} - 0.3, 0.0, 1.0));
diffuseColor.rgb *= (1.0 - ${f(L.depth)} + ${f(L.depth * 1.4)} * leafC) * (1.0 - ${f(L.fine)} * 0.5 + ${f(L.fine)} * leafF);
diffuseColor.rgb += smoothstep(${f(L.glint)}, 1.0, leafF) * ${f(L.glintGain)} * vec3(0.55, 0.62, 0.18) * diffuseColor.rgb / max(0.05, dot(diffuseColor.rgb, vec3(0.33)));`)
      .replace('#include <normal_fragment_maps>', bump ? `#include <normal_fragment_maps>
{ vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1), h = leafF * 0.6 + leafC * 0.4; vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  normal = normalize(abs(det) * normal - ${f(L.bump)} * grad); }` : '#include <normal_fragment_maps>');
  };
  mat.customProgramCacheKey = () => `leaf-${bump ? 'b' : 'c'}`;
  mat.userData.leaf = bump ? 'bump' : 'color';
  // 各栋楼克隆共享材质（带自己的剖切面）：three 的 clone 不带 onBeforeCompile，克隆出来的再挂一遍
  const clone = mat.clone; mat.clone = function () { return leafDetail(clone.call(this), bump, L); };
  return mat;
}

/**
 * 「HDR 光影」下的面层做法：数值是粗糙度（越小越反光）。只换这几种本来就该亮的面——抛光石材、清漆木地板、
 * 不锈钢、烤漆——墙面、地毯、混凝土不动。关掉 HDR 就回到原来的数值。
 */
export const HDR_FINISH = Object.freeze({
  base: Object.freeze({ satin: 0.2, metal: 0.16, extSatin: 0.24, extMetal: 0.18, stone: 0.3, wood: 0.6 }),
  floor: Object.freeze({ 'marble-white': 0.26, 'terrazzo-cool': 0.3, 'terrazzo-warm': 0.3, 'wood-warm': 0.46, 'metro-terrazzo': 0.5, 'metro-platform': 0.56,
    'concrete-blue': 0.62, 'concrete-green': 0.62 }),
});
/** 室外材质反射天空的强度倍数（乘在 env.js 的 HDR_GRADE.sky 上）：玻璃幕墙和水面要亮一些才看得出云。 */
const SKY_GAIN = Object.freeze({ water: 1.3, mirror: 1.3, facadeWindow: 1.2, facadeWindowLit: 1.2 });

/**
 * 贴地的假阴影用的两张渐变图：blob 是中间深、四周淡出的一团（家具脚下），edge 是一边深、向另一边淡出的一条（墙根）。
 * 只有黑色和透明度；画不出来（没有 DOM）时返回 null。
 */
function shadowTextures() {
  if (typeof document === 'undefined') return null;
  const make = (draw) => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); if (!g?.createRadialGradient) return null;
    draw(g);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const blob = make((g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(0,0,0,.58)'); r.addColorStop(.5, 'rgba(0,0,0,.44)'); r.addColorStop(.8, 'rgba(0,0,0,.15)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
  const edge = make((g) => {
    const l = g.createLinearGradient(0, 0, 0, 64);
    l.addColorStop(0, 'rgba(0,0,0,.52)'); l.addColorStop(.35, 'rgba(0,0,0,.26)'); l.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = l; g.fillRect(0, 0, 64, 64);
  });
  // 灯下的光斑：中间亮、向外淡出的一团（加色混合，颜色由顶点色给）
  const pool = make((g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.62)'); r.addColorStop(.7, 'rgba(255,255,255,.2)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
  // 窗边的天光：贴着窗的一边最亮，向屋里淡出；两头也收一下，不留硬边
  const spill = make((g) => {
    const l = g.createLinearGradient(0, 0, 0, 64);
    l.addColorStop(0, 'rgba(255,255,255,1)'); l.addColorStop(.3, 'rgba(255,255,255,.6)'); l.addColorStop(.7, 'rgba(255,255,255,.16)'); l.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = l; g.fillRect(0, 0, 64, 64);
    const ends = g.createLinearGradient(0, 0, 64, 0);
    ends.addColorStop(0, 'rgba(0,0,0,0)'); ends.addColorStop(.14, 'rgba(0,0,0,1)'); ends.addColorStop(.86, 'rgba(0,0,0,1)'); ends.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = ends; g.fillRect(0, 0, 64, 64);
    g.globalCompositeOperation = 'source-over';
  });
  return blob && edge && pool && spill ? { blob, edge, pool, spill } : null;
}

/**
 * 游戏模式里各种楼面积多少水（pbr.js 的 PUDDLE，停电时才有）：地毯、草地不积水（只落灰），木地板半份，其余整份。
 * 没列的种类按 1。纯数据（测试直接看）。
 */
export const FLOOR_PUDDLE = Object.freeze({ 'carpet-linen': 0, 'carpet-ocean': 0, 'carpet-sage': 0, 'carpet-clay': 0, 'carpet-flax': 0, grass: 0, rubber: 0.4,
  'wood-warm': 0.5, 'deck-garden': 0.5 });

export class MaterialLib {
  /**
   * depthCues：要不要准备贴地假阴影的材质（完整园区和小游戏要；FPS 不要，画面保持原样）。
   * game：游戏模式（零点突围、丧尸围城）。打开以后墙、地面的细节换游戏版（积水、返潮、烟熏……见 pbr.js 的 setDetailGame），
   * 半亮的漆面、室内金属也叠细节，车库的柱子和梁是结构混凝土、停着的车有灰有泥；漫游不开，画面和以前一样。
   */
  constructor(surfaces = {}, { depthCues = false, game = false } = {}) {
    this.surfaces = surfaces;
    this.game = !!game;
    // 先定游戏模式再建材质：下面的 detailFor / worldWear 按它选变体。一页只进一个模式；测试里新建一个材质库就复位
    setDetailGame(this.game, surfaces);
    setWorldWear(this.game ? GAME_WEAR : 0);
    this.night = 0;
    this.power = 1; // 供电：见 setPower()
    this.nightHooks = [];
    // 停电污垢（pbr.js 的 worldDetail / worldWear）：跟着供电走——丧尸围城的停电（blackout.js 把 power 压到 0 再调 setNight）
    // 时墙根发黑、流痕、天花水渍、地面落灰都出来；漫游、白天、来电以后是 0，画面干干净净。只有这里设它。
    this.onNight(() => setWorldGrime(1 - this.power));
    // HDR 光影：finishes 记下哪些材质有「亮面」做法；outdoorMats 是室外材质，开着时反射真实天空
    this.hdr = false; this.sky = null; this.skyIntensity = 1;
    this.finishes = []; this.outdoorMats = new Set();
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const interior = (o, glow = 0.42) => {
      const m = patchVertexEmissive(std({ vertexColors: true, ...o }));
      this.onNight((t) => m.emissive.copy(WARM).multiplyScalar(t * glow));
      return m;
    };
    this.base = {
      matte: interior({ roughness: 0.82, metalness: 0 }),
      satin: interior({ roughness: 0.32, metalness: 0.05 }),
      metal: interior({ roughness: 0.3, metalness: 0.88 }, 0.18),
      ext: std({ vertexColors: true, roughness: 0.78, metalness: 0 }),
      extSatin: std({ vertexColors: true, roughness: 0.35, metalness: 0.1 }),
      extMetal: std({ vertexColors: true, roughness: 0.3, metalness: 0.85 }),
      foliage: leafDetail(std({ vertexColors: true, roughness: 0.92, metalness: 0 })), // 圆法线 + 叶簇噪声（见 leafDetail；以前 flatShading）
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
      glowSoft: new THREE.MeshBasicMaterial({ vertexColors: true }),
      glass: std({ color: 0xc9e2ea, roughness: 0.05, metalness: 0.15, transparent: true, opacity: 0.24, depthWrite: false, envMapIntensity: 1.6 }),
      glassTint: std({ color: 0x7fa6b8, roughness: 0.04, metalness: 0.55, transparent: true, opacity: 0.62, depthWrite: false, envMapIntensity: 2.0 }),
      // Opaque (park lake, fountains, the 'water' batch key): drawn in the opaque pass, so the curtain-wall glassTint
      // (transparent, no depth write) seen in front of it is no longer painted over by a later transparent sheet.
      water: std({ color: 0x356f8f, roughness: 0.04, metalness: 0.65, envMapIntensity: 2.2 }),
      mirror: std({ color: 0x8fb4c8, roughness: 0.02, metalness: 0.95, envMapIntensity: 2.4 }),
    };
    // 纯色的墙、天花、家具面和室外的墙、路缘：叠一层真实贴图的细纹理（抹灰 / 混凝土），不再是一片死平的颜色。省内存档不叠。
    detailFor(this.base.matte, surfaces, 'matte');
    detailFor(this.base.ext, surfaces, 'ext');
    // 车库车道的地坪漆：半亮的漆面，底下透出混凝土的深浅
    this.base.floorPaint = detailFor(interior({ roughness: 0.62, metalness: 0 }, 0.3), surfaces, 'floorPaint');
    if (this.game) {
      // 游戏模式：柜台、商亭、色带（satin）和室内金属不再是一块纯色；车库的柱子、梁换结构混凝土（parking.js / ceiling.js 认 base.structure）
      detailFor(this.base.satin, surfaces, 'satinGame');
      detailFor(this.base.metal, surfaces, 'metalGame');
      this.base.structure = detailFor(interior({ roughness: 0.86, metalness: 0 }), surfaces, 'structure');
      this.base.structure.name = 'structure concrete';
    }
    const shadows = depthCues ? shadowTextures() : null;
    if (shadows) for (const [key, map] of [['aoBlob', shadows.blob], ['aoEdge', shadows.edge]]) {
      // 贴花：只有透明度起作用；略微抬离地面并加深度偏移，不和地面打架；不写深度
      const m = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      m.name = key; m.userData.decal = true;
      this.base[key] = m;
    }
    // 住宅里的墙面和家具：细抹灰纹理（有法线起伏，不再是一片纯色），夜里的亮度和原来的纯色墙面一样
    if (surfaces.painted_plaster) {
      const m = interior({ roughness: 0.86, metalness: 0, ...pbrOptions(surfaces.painted_plaster, 0.3) }, 0.42);
      m.name = 'home wall · painted_plaster'; m.userData.homeFinish = true;
      this.base.homeMatte = worldWear(m);
    }
    if (shadows) {
      // 光斑贴花：灯下、窗边地面上的一团光。加色混合；白天淡，入夜（室内靠灯照明时）明显一些
      const m = new THREE.MeshBasicMaterial({ map: shadows.pool, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      m.name = 'lightPool'; m.userData.decal = true;
      this.base.lightPool = m;
      this.onNight((t) => { m.opacity = ((this.hdr ? 0.32 : 0.2) + t * 0.1) * this.power; }); // 白天也明显一些：效果图里店门口、走道上一片片暖光
    }
    if (shadows) {
      // 天花上的一团光（灯周围、灯槽洗亮的一条）：和 lightPool 同一张贴图，正反两面都画（从下往上看）。商场白天也开着灯，白天淡、夜里亮
      const m = new THREE.MeshBasicMaterial({ map: shadows.pool, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
        side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      m.name = 'ceilPool'; m.userData.decal = true;
      this.base.ceilPool = m;
      this.onNight((t) => { m.opacity = ((this.hdr ? 0.24 : 0.18) + t * (this.hdr ? 0.26 : 0.24)) * this.power; });
    }
    if (shadows) {
      // 窗边的天光：只在白天有，入夜淡出
      const m = new THREE.MeshBasicMaterial({ map: shadows.spill, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      m.name = 'dayPool'; m.userData.decal = true;
      this.base.dayPool = m;
      this.onNight((t) => { m.opacity = (this.hdr ? 0.36 : 0.28) * Math.max(0, 1 - t * 1.4); });
    }
    Object.assign(this.base, createFacadeMaterials(surfaces, fn => this.onNight(fn)));
    for (const [key, id, strength, roughness = 0.86, metalness = 0] of [
      ['wood', 'oak_wood_planks', 0.32], ['stone', 'marble_01', 0.22, 0.48],
      // 混凝土墙、梯段、挡墙：清水混凝土（以前借用地面铺装的贴图，墙上是一格格发棕的地砖）
      // 法线 0.35：模板缝的凹凸再深就像木挂板（墙上的板缝深浅在 pbr.js 的 uvDetail 里也压了一半）
      ['concrete', 'formed_concrete', 0.35, 0.88], ['brick', 'brick_wall_09', 0.55],
      // 室内墙面：抹灰、木格栅、洞石墙板、拉丝铜饰面（CC0 扫描贴图只有颜色和法线，粗糙度是这里的数）
      ['plaster', 'painted_plaster', 0.35, 0.86], ['slat', 'timber_slats', 0.7, 0.7],
      ['travertine', 'travertine_cladding', 0.5, 0.62], ['bronze', 'brushed_metal', 0.3, 0.38, 0.7],
      ['carpet', 'carpet_loop', 0.5, 1],
    ]) {
      const asset = surfaces[id];
      this.base[key] = interior({ roughness, metalness,
        ...(asset ? pbrOptions(asset, strength) : {}) }, 0.14);
      this.base[key].name = `CC0 ${key}`;
    }
    // 楼梯间的清水混凝土、抹灰墙、踏步（自带 UV 贴图）：大块深浅、补漆、踏步的水泥纹理、模板块错开，停电时也一起变脏、变旧
    for (const key of ['concrete', 'plaster']) uvDetail(this.base[key], surfaces, key);
    for (const [key, roughness] of Object.entries(HDR_FINISH.base)) this.finish(this.base[key], roughness);
    for (const key of ['ext', 'extSatin', 'extMetal', 'foliage', 'glassTint', 'water', 'mirror']) this.outdoor(this.base[key], SKY_GAIN[key]);
    // 外立面材质（地铁站厅的两种墙面虽然也在那张表里，但在地下，不反射天空）
    for (const [key, material] of Object.entries(this.base)) if (/^(facade|roofTile)/.test(key)) this.outdoor(material, SKY_GAIN[key]);
    // 灯具类：白天灰白，夜晚明亮（配合泛光）。HDR 光影下白天也是亮着的（亮度超过 1，高光柔光会让它溢出一点光）
    const glow = this.base.glow;
    this.onNight((t) => glow.color.setScalar((this.hdr ? 1.55 + t * 0.35 : 0.85 + t * 0.9) * (0.06 + 0.94 * this.power)));
    const soft = this.base.glowSoft;
    this.onNight((t) => soft.color.setScalar((0.88 - t * 0.18) * (0.2 + 0.8 * this.power)));
    const glass = this.base.glass;
    this.onNight((t) => { glass.opacity = 0.24 + t * 0.1; });
    this.floors = {};
    this.steps = { up: this.makeStep(), down: this.makeStep() };
    this.chevron = chevronTexture();
    this.flows = {};
  }

  /** 游戏模式的车漆（parking.js 停着的车）：灰、泥、锈、深色玻璃（pbr.js 的 carFinish）。只建一份，漫游没有这个方法的效果（parking.js 只在游戏模式里调） */
  carPaint() {
    if (!this.game) return null;
    return (this._carPaint ||= carFinish(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.45, name: 'car paint (game)' })));
  }

  onNight(fn) {
    this.nightHooks.push(fn);
    fn(this.night);
  }

  /**
   * 登记一种材质在 HDR 光影下的粗糙度（亮面做法）。base 是它平时的粗糙度。
   * 各栋楼会克隆共享材质（带上自己的剖切面），克隆出来的也自动登记；谁要是自己改过粗糙度，就不再动它。
   */
  finish(material, roughness, base = material?.roughness) {
    if (!material) return material;
    this.finishes.push({ material, base, hdr: roughness });
    if (material.roughness === base || material.roughness === roughness) material.roughness = this.hdr ? roughness : base;
    const lib = this, clone = material.clone;
    material.clone = function () { return lib.finish(clone.call(this), roughness, base); };
    return material;
  }

  /**
   * 登记一种室外材质：HDR 光影下它反射真实天空，而不是室内环境图。gain 是反射强度的倍数。
   * 克隆出来的材质也自动登记：反射强度要跟着昼夜变，漏掉一个，夜里那栋楼就会被白天的天空照得发白。
   */
  outdoor(material, gain = 1) {
    if (!material?.isMeshStandardMaterial) return material;
    material.userData.skyGain = gain;
    this.outdoorMats.add(material);
    if (material.envMap !== this.sky) { material.envMap = this.sky; material.needsUpdate = true; }
    if (this.sky) material.envMapIntensity = this.skyIntensity * gain;
    const lib = this, clone = material.clone;
    material.clone = function () { return lib.outdoor(clone.call(this), gain); };
    return material;
  }

  /** 开关 HDR 光影：亮面做法、室外材质的天空反射（sky 是天空环境图；没有就用场景的室内环境图）。 */
  setHdr(on, sky = null) {
    this.hdr = !!on;
    for (const f of this.finishes) if (f.material.roughness === f.base || f.material.roughness === f.hdr) f.material.roughness = on ? f.hdr : f.base;
    if (this.sky !== sky) {
      this.sky = sky;
      for (const m of this.outdoorMats) { m.envMap = sky; m.needsUpdate = true; }
    }
    this.setSkyIntensity(this.skyIntensity);
    this.setNight(this.night);
  }

  setSkyIntensity(value) {
    this.skyIntensity = value;
    if (this.sky) for (const m of this.outdoorMats) m.envMapIntensity = value * (m.userData.skyGain ?? 1);
  }

  setNight(t) {
    this.night = t;
    for (const fn of this.nightHooks) fn(t);
  }

  /**
   * 供电（0–1）：1 = 正常；0 = 全楼断电——灯具、灯下的光斑、招牌、LED 屏都灭掉（留一点点，看得出那里有盏灯）。
   * 和昼夜是两回事：昼夜管天色和「开着灯的室内有多亮」，供电管灯开没开。零点突围的丧尸围城用。
   */
  setPower(p) {
    this.power = Math.max(0, Math.min(1, +p));
    this.setNight(this.night);
  }

  /** 楼层地面材质（夜间按贴图自发光） */
  floor(kind, roughness = 0.5) {
    if (this.floors[kind]) return this.floors[kind];
    const def = FLOOR_SURFACES[kind];
    const asset = def && this.surfaces[def.id];
    const outdoor = def?.outdoor || ['paving', 'asphalt', 'grass', 'deck-garden', 'roof-stone', 'rubber', 'cobble'].includes(kind);
    if (asset) {
      const colorAsset = this.surfaces[def.pattern] || asset;
      const m = metricFloor(new THREE.MeshStandardMaterial({
        ...pbrOptions(asset, def.normal ?? (kind === 'grass' ? 0.7 : 0.32)), color: def.tint || '#ffffff',
        map: colorAsset.maps.color,
        roughness: def.roughness ?? Math.min(1, roughness + 0.2), metalness: 0,
        emissiveMap: colorAsset.maps.color, emissive: 0x000000,
      }), asset, colorAsset);
      worldWear(m, { puddle: FLOOR_PUDDLE[kind] ?? 1 }); // 停电时地面落灰、发暗、积水（平时不多取样）
      m.name = `${kind} · ${asset.id} · CC0`;
      m.userData = { surface: asset.id, pattern: colorAsset.id, finish: kind, outdoor: !!outdoor };
      this.onNight((t) => m.emissive.copy(WARM).multiplyScalar(t * (def.glow ?? (outdoor ? .055 : .32))));
      this.floors[kind] = m;
      if (HDR_FINISH.floor[kind] != null) this.finish(m, HDR_FINISH.floor[kind]);
      if (outdoor) this.outdoor(m);
      return m;
    }
    const { texture, meters } = floorTexture(kind);
    texture.repeat.set(1 / meters, 1 / meters);
    const m = new THREE.MeshStandardMaterial({ map: texture, roughness, metalness: 0, emissiveMap: texture, emissive: 0x000000 });
    this.onNight((t) => m.emissive.copy(WARM).multiplyScalar(outdoor ? t * 0.06 : t * 0.36));
    this.floors[kind] = m;
    if (HDR_FINISH.floor[kind] != null) this.finish(m, HDR_FINISH.floor[kind]);
    if (outdoor) this.outdoor(m);
    return m;
  }

  /** 招牌材质：白天轻微自发光，夜晚明亮 */
  sign(texture) {
    const m = new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0xffffff, roughness: 0.45, metalness: 0 });
    this.onNight((t) => { m.emissiveIntensity = (0.18 + t * 1.05) * (0.1 + 0.9 * this.power); });
    return m;
  }

  /** 自发光贴图材质（LED 屏、灯箱） */
  screen(texture, day = 0.75, night = 1.5) {
    const m = new THREE.MeshBasicMaterial({ map: texture, toneMapped: true });
    this.onNight((t) => m.color.setScalar((day + (night - day) * t) * (0.03 + 0.97 * this.power)));
    return m;
  }

  makeStep() {
    const t = stepTexture();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0.6, emissiveMap: t, emissive: 0x000000 });
    this.onNight((k) => m.emissive.setScalar(k * 0.25));
    return m;
  }

  /** 动线箭头材质（每种类型一份，贴图偏移独立滚动） */
  flow(type, color) {
    if (this.flows[type]) return this.flows[type];
    const t = this.chevron.clone();
    t.needsUpdate = true;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    const m = new THREE.MeshBasicMaterial({ map: t, color, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
    this.flows[type] = m;
    return m;
  }
}
