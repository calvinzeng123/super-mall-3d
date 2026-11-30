// 零点突围：第二把枪和刀。原游戏只有一把步枪（「近战」键是空的）。这里加：
//   手枪「P17」：半自动，12 发弹匣，打身体三枪、打头一两枪；开镜快，后坐小；套筒会后坐复进、打空挂机，
//               换弹是倾枪 → 退弹匣 → 上新弹匣 →（打空时）释放套筒；
//   战术刀：近战键（V / F，手机「近战」键）随时出刀——不管手里拿的是哪把枪，刺完自动换回来；也可以切到 3 号位一直拿着刀；
//           2.3 米内、准星附近的敌人中刀掉 150 血（步枪手、突击手、狙击手一刀，重装兵两刀）。
//   消防斧：丧尸围城开局店门外的消火栓箱里拿到（setMelee('axe')），换掉近战槽里的刀——同一个键、同一只手；比刀慢，
//           够得远一点、一下抡倒两只（各自要看得见）、推得更狠。手搭的模型：木柄、黑胶套握把、红漆斧身和尖镐、磨亮的刃口。
//   切枪：1 步枪 / 2 手枪 / 3 刀，Q 换回上一把，滚轮轮换；手机上多一个「切枪」键。切的时候先把手里的放下去、再把新的举起来。
// 两个新模型都是照着原游戏步枪握把的位置搭的，手直接用步枪那双（克隆出来），所以握持对得上。
// 手枪是单手持枪（用户要求）：平时只有右手，左手只在换弹和掏枪拉套筒时上来。
// 对外：G.weapon 换成这里的「当前武器」代理（HUD、弹药补给、自动开火读的都是它），原来的步枪在 G.rifle。
// G.arms.setLowered(k) 给翻越用（翻的时候枪放低）。
import * as THREE from 'three';
import { SMG, createSmg } from './smg.js';
import { LAUNCHER, createLauncher } from './launcher.js';
import { createShotgun, wireShotgun } from './shotgun.js';
import { createRifleView, rifleTextureCap } from './rifle-view.js';
import { createReloadFeel } from './reload-feel.js';
import { createPistolSkin, scrubMarkings as scrubPistolMarkings, addSightDots } from './skins/pistol-skin.js';
import { buildKnife, createKnifeMaterials } from './skins/knife-skin.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const PISTOL = Object.freeze({ name: 'P17 手枪', mag: 12, reserve: 48, reserveMax: 72, damage: 36, range: 90, interval: 0.115, holdInterval: 0.2,
  spreadHip: 0.022, spreadAds: 0.0035, reload: 1.45, reloadEmpty: 1.75, adsRate: 11, recoil: 0.011 });
export const KNIFE = Object.freeze({ name: '战术刀', damage: 150, reach: 2.3, cone: 0.9, time: 0.5, hitAt: 0.14, cooldown: 0.08, lunge: 2.6 });
/**
 * 消防斧：hits 一下最多砍中几只（近的先，各自要看得见）；shove / shoveReach 这一下的推搡力道和距离（刀用 SHOVE 的）。
 * knock：推搡放在劈中之后（砍完把还站着的掀开）——刀是一出手就推，斧子 0.3 秒才落下来，先推的话人已经被推出两米开外，劈了个空；
 * grace：起手时够得着的先记下，落下那一刻它晃开了这么多米也照样砍中（还要在 cone + 0.35 的角度里）。
 * 一斧 200：行尸、奔尸、扑袭者、喷酸者一下倒，胖尸（190）也一下；比刀慢（0.8 秒一下），拿着它还是跑得和拿刀一样快
 */
export const AXE = Object.freeze({ name: '消防斧', damage: 200, reach: 2.7, cone: 0.95, hits: 2, time: 0.8, hitAt: 0.3, cooldown: 0.15, lunge: 2.0, shove: 9, shoveReach: 2.6, knock: true, grace: 0.8 });
/** 近战槽里能放的东西（setMelee 换）；刀是默认的 */
export const MELEE = Object.freeze({ knife: KNIFE, axe: AXE });
/**
 * 近战的握姿（整条前臂绕手肘转）：idle 平时的转角 [x, y, z]、elbow 这个姿势下手肘在镜头里的位置（再加上手肘到握把那一截转过去的位置）；
 * 挥的时候 slashPose 的三段（back 往后收 / thrust 送出去 / sweep 扫过去）各加多少位置 p、转角 r。
 * 刀：横着从右往左划；斧子：先举到右肩上方，再斜着往左下劈
 */
export const MELEE_POSE = Object.freeze({
  knife: Object.freeze({ idle: [-0.42, 0.3, 0.38], elbow: [0.105, -0.085, -0.4], back: Object.freeze({ p: [0, 0, 0.05], r: [0, -0.3, -0.1] }), thrust: Object.freeze({ p: [0, 0.02, -0.12], r: [-0.16, 0, 0] }), sweep: Object.freeze({ p: [0.03, 0, -0.24], r: [0, 0.5, 0.3] }) }),
  axe: Object.freeze({ idle: [-0.2, 0.53, -0.56], elbow: [0.25, -0.16, -0.55], back: Object.freeze({ p: [-0.02, 0.07, 0.09], r: [0.2, -0.1, 0.02] }), thrust: Object.freeze({ p: [0.3, 0.08, -0.25], r: [-0.16, 0.03, 0.32] }), sweep: Object.freeze({ p: [-0.25, 0.37, -0.21], r: [-1.02, -0.34, 1.27] }) }),
});
export const SWAP = Object.freeze({ lower: 0.17 });
/** 推搡：出刀的同时把贴身的敌人推开。reach 米内、身前（夹角余弦 > cos）的都算；power 是推开的速度（米 / 秒，持续 0.22 秒） */
export const SHOVE = Object.freeze({ reach: 2.1, cos: 0.3, power: 7 });
// 掏出来的动画各多长（秒）；quick 是近战键那种「马上要用」的快掏，不带花样
export const DRAW = Object.freeze({ rifle: 0.46, pistol: 0.64, knife: 0.58, smg: 0.42, launcher: 0.55, shotgun: 0.5, quick: 0.13 });
export const SLOTS = Object.freeze(['rifle', 'pistol', 'knife']);
/** 捡到冲锋枪以后的顺序（数字键 4；滚轮、手机上的换枪键按这个顺序轮） */
export const SLOTS_SMG = Object.freeze(['rifle', 'smg', 'pistol', 'knife']);
/** 所有可能的槽位（榴弹枪：数字键 5，排在冲锋枪后面；霰弹枪：数字键 6，排在榴弹枪后面） */
export const SLOTS_ALL = Object.freeze(['rifle', 'smg', 'launcher', 'shotgun', 'pistol', 'knife']);
/** 步枪握把在枪模型里的位置（原游戏的 grip）：手枪、刀的握把都摆在这里，手才握得上 */
const GRIP = Object.freeze([0, -0.1, 0.073]);
const GRIP_TILT = -0.3; // 握把往前倾的角度（弧度）：步枪握把大约这么斜
/** 托枪的左手相对握把中心的位置和偏转（照着截图调出来的） */
const LEFT_HAND = { x: 0, y: 0.035, z: -0.014, yaw: 0.15 };
/**
 * 手枪换弹时左手的两个姿势（相对平时托枪的左手位置 leftBase，手枪自己的坐标，米 / 弧度）：
 *   mag：手心托在弹匣底下（弹匣插到底时），之后沿弹匣井方向跟着弹匣走；rack：翻到套筒后部上方捏住锯齿（打空时拉套筒）
 */
export const PISTOL_HANDS = Object.freeze({ mag: Object.freeze({ p: Object.freeze([0.035, -0.06, 0.03]), r: Object.freeze([0.6, 0, 0.4]) }),
  rack: Object.freeze({ p: Object.freeze([0, 0.05, 0.08]), r: Object.freeze([0, 0.3, -0.6]) }) });
/** 弹匣长（米）：手搭的方块枪 */
const MAG_LEN = Object.freeze({ box: 0.1 });
/** 右手肘在枪模型里大概的位置（小臂从握把往后、往右下伸到这里） */
const ELBOW = new THREE.Vector3(0.15, -0.33, 0.48);

// ---- 几何小工具 ----
/** 按顶点位置重写 UV（一米 = 贴图一格），和原游戏的做法一样：它的金属、聚合物材质都是按米铺的 */
function metricUV(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    if (ax > 0.5) uv.setXY(i, p.getZ(i), p.getY(i)); else if (ay > 0.5) uv.setXY(i, p.getX(i), p.getZ(i)); else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return g;
}
const box = (w, h, d, x = 0, y = 0, z = 0, r = 0, rx = 0) => {
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)) : new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
};
const cyl = (r0, r1, len, x, y, z, seg = 14, axis = 'z') => {
  const g = new THREE.CylinderGeometry(r0, r1, len, seg);
  if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return g;
};
const merged = (parts) => { const g = mergeGeometries(parts.map((q) => (q.index ? q.toNonIndexed() : q))); g.computeVertexNormals(); return metricUV(g); };

/**
 * 单手握枪的姿势和后坐幅度。hip：腰射时握把参考点在镜头前的位置（右、下、前，米）；yaw 正 = 枪口朝屏幕中间收，cant 正 = 枪身顶部朝里侧（左）倾；
 * flip / rise / back：一发的枪口上抬（弧度 / 单位冲量）、整枪上抬和后顶（米）。
 */
export const HOLD = Object.freeze({ hip: Object.freeze([0.09, -0.02, -0.475]), yaw: 0.065, cant: 0.1, flip: 1, rise: 0.07, back: 0.42,
  wrap: -16 * Math.PI / 180, wrapTilt: 0.2 }); // wrap：右手绕握把轴转多少（负 = 从上往下看顺时针，手掌往握把后背挪）；wrapTilt：握把轴往后仰的角度

/**
 * 手枪换上真模型（仓库里旧射击模式那把带金属 / 法线 / 粗糙度贴图的手枪，ELIZION，CC BY 4.0，出处见 assets/models/fps/）：
 * 模型自己的坐标是厘米、枪口朝 +z、握把中心在 grip。scale 把它缩到握得住的大小；names 是开火时往后走的部件（枪管、准星不动）和弹匣。
 * 手搭的方块枪留着：模型没加载出来（或测试环境里）就还用它。
 */
export const PISTOL_SKIN = Object.freeze({
  // offset：枪相对手再挪多少。往上抬了 1.7 厘米——手是步枪握把上搬来的，拇指和虎口那块手套比手枪的套筒座高，
  // 按解剖位置对齐的话从后面看手背把套筒后部挡掉一截（用户「大拇指的肉比枪还高，挡住了」）；抬上来以后整条套筒都在手背上方
  scale: 0.0088, grip: Object.freeze([0, 16.54, -10.85]), offset: Object.freeze([0, 0.017, 0.004]),
  muzzle: Object.freeze([0, 23.3, 10.84]), eject: Object.freeze([-1.3, 24.6, -4.5]), sight: 26.02, trigger: Object.freeze([0, 19.6, -5.7]),
  slideTravel: 3.4, magDrop: 15,
  slides: /^(Slide_low|Safety_low|BoltMain_low|BoltAdd_low|RearSight_low|BoltButton_low|BoltBack_low)$/,
  mags: /^(Magazine_low|MagazineBase_low|BaseInside_low)$/, hidden: /^(BulletCase_low|Bullet_low)$/, hammer: /^Hammer_low$/,
  // 原模型是亮面不锈钢，在商场的平光下发白、像玩具。贴图处理得了的时候（skins/pistol-skin.js）深色直接画进贴图里（烤蓝套筒、磷化黑的套筒座）；
  // 处理不了（贴图没读出来）就退回老办法：材质颜色整体乘暗
  tint: Object.freeze({ Slide: 0.38, MainBody: 0.5, Magazine: 0.55 }),
  // 贴图上原厂的铭文、口径、编号和握把徽标抹掉（园区里只用虚构品牌）。坐标是 512 × 512 贴图上的像素：
  //   rects：at 是铭文所在的框 [x, y, 宽, 高]（框要落在同一块平面里，四边留一两个像素）；along：拉丝的方向——'v' 从框的上边接到下边，'h' 从左接到右；
  //          from 是旁边一块干净的面，只借它的细颗粒；
  //   discs：握把片上的圆片 [圆心 x, y, 半径]，改画成握把螺帽。
  scrub: Object.freeze({
    Slide: Object.freeze({ rects: Object.freeze([
      { at: [125, 134, 21, 99], from: [125, 62, 21, 58] },                 // 左侧：型号 / 产地两行
      { at: [151, 92, 22, 93], from: [151, 54, 22, 34] },                  // 右侧：厂名两行
      { at: [206, 271, 11, 31], from: [199, 272, 6, 28], along: 'h' },     // 枪口两侧的口径
      { at: [198, 325, 11, 31], from: [194, 326, 4, 28], along: 'h' },
      { at: [347, 72, 28, 17], from: [336, 63, 10, 9], along: 'h' },      // 抛壳窗里露出来的弹膛上还有一处口径
    ]) }),
    MainBody: Object.freeze({ rects: Object.freeze([{ at: [62, 108, 13, 45], from: [62, 92, 13, 14] }]), discs: Object.freeze([[400.1, 209.6, 13.6], [400, 342.7, 13.6]]) }), // 编号；两侧握把片的圆片
  }),
  // 瞄具的荧光点（做法见 skins/pistol-skin.js 的 addSightDots）。坐标是模型里的厘米：准星是一片往前斜的刀片（后面那个斜面朝后上方），
  // 点在斜面正中；照门后面是一个竖直的平面，两个点在缺口两边、和准星的点一样高（开镜时三点一线）
  // 准星的点更亮一档：它最远、最小，开镜时眼睛要先找到它
  dots: Object.freeze({ glow: Object.freeze([0.16, 0.62, 0.1]), items: Object.freeze([
    Object.freeze({ node: 'FrontSight_low', at: Object.freeze([0, 25.975, 9.52]), normal: Object.freeze([0, 0.834, -0.552]), r: Object.freeze([0.105, 0.15]), glow: Object.freeze([0.3, 1.0, 0.2]) }),
    Object.freeze({ node: 'RearSight_low', at: Object.freeze([-0.74, 25.92, -11.7]), normal: Object.freeze([0, 0, -1]), r: Object.freeze([0.09, 0.145]) }),
    Object.freeze({ node: 'RearSight_low', at: Object.freeze([0.74, 25.92, -11.7]), normal: Object.freeze([0, 0, -1]), r: Object.freeze([0.09, 0.145]) }),
  ]) }),
});

/**
 * 把一种材质贴图上的铭文 / 徽标抹掉（颜色、粗糙度、法线三张图；做法见 skins/pistol-skin.js）。返回改了几张贴图。
 * 没有 document（测试环境）就什么都不做、返回 0。
 */
export function scrubMarkings(material, spec, doc = typeof document === 'undefined' ? null : document) { return scrubPistolMarkings(material, spec, doc); }

/** 模型里的一点（厘米）换到手枪自己的坐标（原点在握把中心、−z 朝前、米）：绕 y 转半圈、缩放、平移 */
export function skinPoint([x, y, z], K = PISTOL_SKIN) {
  return [-(x - K.grip[0]) * K.scale + K.offset[0], (y - K.grip[1]) * K.scale + K.offset[1], -(z - K.grip[2]) * K.scale + K.offset[2]];
}
/** 换上真模型后的枪口、抛壳口、照门高度、套筒行程、转枪的轴（都在手枪自己的坐标里） */
export function pistolSkinFit(K = PISTOL_SKIN) {
  return { muzzle: skinPoint(K.muzzle, K), eject: skinPoint(K.eject, K), sightY: skinPoint([0, K.sight, 0], K)[1], slideTravel: K.slideTravel * K.scale, pivot: skinPoint(K.trigger, K) };
}

/**
 * 手枪的几何：坐标原点在握把中心（之后整体挪到步枪握把的位置），−z 朝前，y 朝上。
 * 返回 { frame, slide, dark, mag, trigger, dots, muzzle, eject, sightY }：frame 是聚合物套筒座，slide 是钢套筒（开火时往后走），
 * dark 是套筒上的防滑纹、抛壳窗、照门缺口这些深色细节（跟着套筒动），mag 是弹匣，dots 是三点白光瞄具。
 */
export function pistolGeometry() {
  const t = GRIP_TILT, top = 0.05;
  // 套筒座：握把（前后有弧面、带防滑块）、扳机护圈、防尘盖（下面有导轨槽）、海狸尾
  const frame = [
    box(0.03, 0.108, 0.05, 0, 0, 0, 0.008, t),
    box(0.032, 0.05, 0.004, 0, -0.008, 0.0255, 0.001, t), box(0.032, 0.05, 0.004, 0, -0.004, -0.0255, 0.001, t), // 握把前后的防滑块
    box(0.0325, 0.06, 0.03, 0, -0.008, 0, 0.002, t),                                                              // 两侧握把片
    box(0.027, 0.022, 0.15, 0, top + 0.011, -0.058, 0.004),                                                       // 防尘盖 / 机匣座
    box(0.024, 0.012, 0.03, 0, top + 0.012, 0.03, 0.004),                                                         // 海狸尾
    box(0.012, 0.0045, 0.05, 0, top - 0.031, -0.04, 0.002), box(0.012, 0.03, 0.0045, 0, top - 0.017, -0.064, 0.002), // 扳机护圈：底、前
    box(0.012, 0.012, 0.012, 0, top - 0.026, -0.014, 0.003, 0.5),                                                 // 护圈和握把的过渡
  ];
  for (const z of [-0.075, -0.09, -0.105]) frame.push(box(0.0275, 0.004, 0.006, 0, top - 0.002, z));             // 导轨槽之间的筋
  // 套筒：主体（顶上两条棱倒角）、枪口、照门、准星
  const sy = top + 0.036, sz = -0.04, slide = [
    box(0.0268, 0.027, 0.186, 0, sy, sz, 0.0045),
    cyl(0.0078, 0.0078, 0.012, 0, sy - 0.002, sz - 0.094, 14),                                                    // 枪管口
    box(0.0045, 0.006, 0.006, -0.0052, sy + 0.0165, sz + 0.082), box(0.0045, 0.006, 0.006, 0.0052, sy + 0.0165, sz + 0.082), // 照门两个柱
    box(0.016, 0.003, 0.008, 0, sy + 0.0135, sz + 0.082),
    box(0.0036, 0.0055, 0.006, 0, sy + 0.0163, sz - 0.082),                                                       // 准星
    box(0.006, 0.012, 0.012, -0.0146, top + 0.018, -0.012, 0.001),                                                // 套筒挡板（左侧）
  ];
  // 深色细节：后部防滑纹（两侧各 7 道）、抛壳窗、枪口内孔、扳机
  const dark = [];
  for (let i = 0; i < 7; i++) for (const x of [-0.0136, 0.0136]) dark.push(box(0.0006, 0.019, 0.0022, x, sy - 0.001, sz + 0.058 + i * 0.0045 - 0.002, 0, 0.18));
  dark.push(box(0.012, 0.0008, 0.03, 0.006, sy + 0.0138, sz - 0.004), box(0.0008, 0.011, 0.03, 0.0137, sy + 0.006, sz - 0.004)); // 抛壳窗（顶、右侧）
  dark.push(cyl(0.0046, 0.0046, 0.0125, 0, sy - 0.002, sz - 0.0945, 12));
  const trigger = [box(0.006, 0.02, 0.005, 0, top - 0.014, -0.03, 0.002, 0.25)];
  // 弹匣：斜插在握把里，底板露在外面
  const mag = [box(0.021, 0.1, 0.034, 0, -0.004, 0, 0.002, t), box(0.0305, 0.008, 0.052, 0, -0.058, 0.0165, 0.003, t)];
  const dots = [];
  for (const x of [-0.0052, 0.0052]) dots.push(new THREE.CircleGeometry(0.0011, 10).translate(x, sy + 0.0172, sz + 0.0851));
  dots.push(new THREE.CircleGeometry(0.0012, 10).translate(0, sy + 0.0172, sz - 0.0789));
  return { frame: merged(frame), slide: merged(slide), dark: merged(dark), mag: merged(mag), trigger: merged(trigger), dots: mergeGeometries(dots),
    muzzle: [0, sy - 0.002, sz - 0.1], eject: [0.014, sy + 0.008, sz - 0.004], sightY: sy + 0.0185, slideTravel: 0.032 };
}

/**
 * 战术刀的几何：原点在握把中心，握把沿着步枪握把的方向（斜着朝上朝前），刀尖朝握把上端。
 * 返回 { blade, fuller, handle, guard }。blade 是单刃刀身（17 厘米：刀背、刀面、主刃面、刃口），fuller 是两面的血槽，
 * handle 是带防滑槽的握把，guard 是护手和尾锤（带穿绳孔）。模型本身在 skins/knife-skin.js 里搭，这里只把它倾到握把的角度。
 */
export function knifeGeometry() {
  const k = buildKnife();
  for (const g of Object.values(k)) g.rotateX(GRIP_TILT);
  return k;
}

/**
 * 消防斧的几何：原点在握把中心（右手握的地方，靠近柄尾），柄朝 +y（顶上是斧头），刃朝 −z、尖镐朝 +z，x 是厚度方向；
 * 再绕柄转 AXE_SPIN（刃转到左前方），和刀一样倾到握把的角度。
 * 返回 { paint（红漆的斧身和尖镐）, steel（刃口、柄头的铁箍）, wood（木柄）, grip（黑胶套握把） }。
 * 斧身、尖镐是把带分段的方块按一个函数捏出来的：越往刃口越薄、越高（下面长出一截斧胡），刃口是一道外凸的弧；尖镐越往外越细、略往下勾
 */
export const AXE_SPIN = 1.1; // 斧头绕着柄转过去这么多（弧度）：刃朝左前、红漆的那一面朝着镜头（不转的话拿在手里只看得到一条边）
export function axeGeometry() {
  const yc = 0.55, T = 0.028, H = 0.092, zEye = -0.03, zEdge = -0.152;
  /** 斧身从 u0 到 u1（0 = 贴着斧眼，1 = 刃口）那一段 */
  const blade = (u0, u1) => {
    const z0 = zEye + (zEdge - zEye) * u0, z1 = zEye + (zEdge - zEye) * u1, g = new THREE.BoxGeometry(T, H, Math.abs(z1 - z0), 1, 6, 4).translate(0, yc, (z0 + z1) / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = clamp01((z - zEye) / (zEdge - zEye)), v = (y - yc) / (H / 2);
      p.setXYZ(i, x * (1 - 0.84 * Math.pow(u, 0.7)), yc + v * (H / 2) * (1 + 1.05 * Math.pow(u, 1.3)) - 0.026 * Math.pow(u, 1.5), z - 0.016 * u * u * (1 - v * v));
    }
    return g;
  };
  /** 尖镐：从斧眼后面往外伸 0.1 米，收成一个尖、略往下勾 */
  const spike = () => {
    const z0 = 0.03, len = 0.1, g = new THREE.BoxGeometry(0.026, 0.05, len, 1, 2, 5).translate(0, yc, z0 + len / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = clamp01((z - z0) / len); p.setXYZ(i, x * (1 - 0.86 * u), yc + (y - yc) * (1 - 0.88 * u) - 0.014 * u * u, z); }
    return g;
  };
  // 木柄：椭圆截面（前后厚、左右薄），柄尾一个鼓出来的柄头，靠斧头那一截粗一点
  // 柄和握把是圆的：法线保持平滑（不走 merged 的按面算法线，不然一棱一棱的）
  const handle = new THREE.LatheGeometry([[0, -0.088], [0.0165, -0.088], [0.019, -0.078], [0.0158, -0.062], [0.0146, 0], [0.0136, 0.3], [0.0152, 0.48], [0.0164, 0.6], [0, 0.6]].map(([r, y]) => new THREE.Vector2(r, y)), 16);
  handle.scale(0.8, 1, 1);
  const grip = [cyl(0.0168, 0.0168, 0.15, 0, 0.0225, 0, 12, 'y').scale(0.82, 1, 1)];
  for (let i = 0; i < 4; i++) grip.push(new THREE.TorusGeometry(0.0168, 0.0022, 6, 14).rotateX(Math.PI / 2).scale(0.82, 1, 1).translate(0, -0.035 + i * 0.038, 0)); // 握把上几道防滑棱
  const paint = [box(0.034, 0.106, 0.064, 0, yc, 0, 0.006), blade(0, 0.84), spike()];
  const steel = [blade(0.84, 1), cyl(0.0182, 0.0182, 0.012, 0, yc - 0.058, 0, 12, 'y').scale(0.82, 1, 1), box(0.012, 0.004, 0.02, 0, yc + 0.054, 0)]; // 刃口、斧眼下面的铁箍、柄顶上的楔子
  const out = { paint: merged(paint), steel: merged(steel), wood: handle, grip: mergeGeometries(grip) };
  for (const g of Object.values(out)) { g.rotateY(AXE_SPIN); g.rotateX(GRIP_TILT); }
  return out;
}

const ease = (k) => k * k * (3 - 2 * k);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

/**
 * 手枪换弹进行到 k（0–1）时各部件在哪（empty：打空了，最后要拉一下套筒）。时间轴：
 *   0–0.12 枪往里侧一歪（tilt）；0.12–0.30 拇指按弹匣卡笋，旧弹匣顺着弹匣井滑出、自己掉出画面（magDrop 越来越快，掉远了 magShown 关掉）；
 *   0.34–0.40 左手从画面下方捏着新弹匣上来（handOn），0.40–0.60 弹匣对准握把底部往里送（magDrop 和左手一起从 2.6 → 0.15），
 *   0.60–0.66 掌根往上一拍到底（magIn，0.62）；
 *   不打空：0.68–0.86 左手放下去；打空：0.68–0.76 左手翻到套筒后部上方捏住（rack），0.76–0.84 往后一拉（slide 1 → 1.12），0.84 松手套筒复进（bolt），0.86–1 左手放下去。
 * 返回 { tilt, magDrop（弹匣离开弹匣井多远，单位：一个弹匣长）, magShown, handOn（左手在画面里 0–1）, handTravel（左手跟着弹匣底走到哪，单位同 magDrop）,
 *        rack（左手在套筒上 0–1）, slide（套筒往后多少，1 = 挂机位）, magIn, bolt, hand（旧字段：左手离开平时位置的量） }
 */
export const PISTOL_RELOAD = Object.freeze({ out: [0.12, 0.30], fall: 3.2, fetch: [0.34, 0.40], insert: [0.40, 0.60], from: 2.6, start: 0.15, slap: [0.60, 0.66], magIn: 0.62,
  leave: [0.68, 0.86], rack: [0.68, 0.76], pull: [0.76, 0.84], release: 0.84, leaveEmpty: [0.86, 1] });
export function reloadPose(k, empty = false, R = PISTOL_RELOAD) {
  const seg = (a, b) => clamp01((k - a) / (b - a)), S = (r) => seg(r[0], r[1]);
  const tilt = ease(seg(0, 0.12)) * (1 - ease(seg(0.84, 1)));
  const fallK = S(R.out), insK = ease(S(R.insert)), slapK = S(R.slap);
  // 旧弹匣：自由落体（越掉越快）；新弹匣：送进来，最后一拍到底
  let magDrop = 0, magShown = true;
  if (k < R.out[0]) magDrop = 0;
  else if (k < R.fetch[1]) { magDrop = fallK * fallK * R.fall; magShown = magDrop < R.fall - 1e-6; if (k >= R.out[1]) magShown = false; }
  else if (k < R.slap[0]) magDrop = R.from + (R.start - R.from) * insK;
  else magDrop = R.start * (1 - ease(slapK));
  if (k >= 1) { magDrop = 0; magShown = true; }
  // 左手：从下面捏着新弹匣上来，拍完离开（打空的先去拉套筒）
  const up = ease(S(R.fetch)), leaveK = empty ? ease(S(R.leaveEmpty)) : ease(S(R.leave));
  const rack = empty ? ease(S(R.rack)) * (1 - ease(seg(R.release + 0.01, R.release + 0.06))) : 0;
  const pull = empty ? ease(S(R.pull)) : 0;
  const handOn = k <= 0 || k >= 1 ? 0 : up * (1 - leaveK);
  let handTravel = k < R.fetch[1] ? R.from + 0.6 * (1 - up) : k < R.slap[1] ? magDrop - 0.08 * Math.sin(Math.PI * slapK) : leaveK * R.from;
  if (k >= 1) handTravel = R.from;
  const slide = empty ? (k < R.release ? 1 + 0.12 * pull : 0) : 0;
  return { tilt, magDrop, magShown, handOn, handTravel, rack, slide, magIn: k >= R.magIn, bolt: empty && k >= R.release, hand: handOn };
}
/**
 * 掏枪 / 掏刀进行到 k（0–1）时的姿势。都从「在下面」（drop = 1）开始，k = 1 时全部归零。
 *   手枪：从枪套里抽上来，绕扳机护圈转一整圈（spin 是还剩多少弧度没转完），左手跟上来（hand 1 → 0）拉一下套筒（rack 0 → 1 → 0，枪往里侧一歪 cant）；
 *   刀：  抽上来往上一抛（toss），刀在手里前后翻一整圈（spin）接住，手腕一抖（flick）摆好；
 *   步枪：从右下斜着甩上来（cant：枪身侧倾 → 摆正），顶到肩上有个回弹（snap）。
 * plain：不带花样，只是举起来（近战键的快掏、刺完换回原来那把）。
 */
export function drawPose(slot, k, plain = false) {
  k = clamp01(k);
  const seg = (a, b) => clamp01((k - a) / (b - a)), out = (x) => 1 - (1 - x) * (1 - x) * (1 - x), bump = (x) => Math.sin(clamp01(x) * Math.PI);
  const zero = { drop: 0, spin: 0, toss: 0, rack: 0, hand: 0, cant: 0, snap: 0, flick: 0 };
  if (plain) return { ...zero, drop: 1 - ease(k) };
  if (slot === 'pistol') return { ...zero, drop: 1 - out(seg(0, 0.36)), spin: (1 - out(seg(0.03, 0.56))) * Math.PI * 2, hand: 1 - ease(seg(0.5, 0.66)), rack: bump(seg(0.64, 0.92)), cant: bump(seg(0.56, 1)) };
  if (slot === 'knife') return { ...zero, drop: 1 - out(seg(0, 0.34)), spin: (1 - out(seg(0.04, 0.64))) * Math.PI * 2, toss: bump(seg(0.04, 0.64)), flick: bump(seg(0.64, 1)) };
  return { ...zero, drop: 1 - out(seg(0, 0.55)), cant: 1 - ease(seg(0.12, 0.72)), snap: bump(seg(0.66, 1)) * (1 - seg(0.66, 1)) };
}
/** 出刀进行到 k（0–1）时刀的位置：{ back, thrust, sweep }。先往右后收一下，再往前往左刺出去，然后收回 */
export function slashPose(k) {
  const wind = ease(clamp01(k / 0.2)) * (1 - ease(clamp01((k - 0.2) / 0.12)));
  const thrust = ease(clamp01((k - 0.18) / 0.14)) * (1 - ease(clamp01((k - 0.42) / 0.5)));
  return { back: wind, thrust, sweep: ease(clamp01((k - 0.2) / 0.3)) * (1 - ease(clamp01((k - 0.6) / 0.4))) };
}
/** 刀能不能刺到这个敌人：水平距离、高差、和视线方向的夹角。eye 是眼睛位置，(fx, fy, fz) 是视线方向 */
export function knifeReaches(eye, fx, fy, fz, enemy, reach = KNIFE.reach, cone = KNIFE.cone) {
  const dx = enemy.pos.x - eye.x, dy = enemy.pos.y + 1.1 - eye.y, dz = enemy.pos.z - eye.z, d = Math.hypot(dx, dy, dz);
  if (d > reach || d < 1e-3) return d < 1e-3;
  return Math.acos(Math.max(-1, Math.min(1, (dx * fx + dy * fy + dz * fz) / d))) <= cone;
}

/**
 * 一次性的贴图活儿（几十到几百毫秒的同步计算）排成队，一帧做一件：开局时手枪真模型、刀、榴弹枪的贴图不挤在同一帧里，
 * 手机上不会卡出一下长的停顿。每件之间隔一次 requestAnimationFrame（中间画一帧）。没有画布（测试环境）时不排队，当场做。
 * 返回 { add(job), stop() }；stop 以后排着的不再做。
 */
function frameQueue() {
  const q = []; let busy = false, dead = false;
  const tick = typeof requestAnimationFrame === 'function' ? (f) => requestAnimationFrame(() => setTimeout(f, 0)) : (f) => setTimeout(f, 16);
  const run = () => {
    if (dead) return;
    const job = q.shift();
    if (job) { try { job(); } catch (e) { console.error('[零点突围] 武器贴图处理出错', e); } }
    if (q.length) tick(run); else busy = false;
  };
  return {
    add(job) { if (dead) return; if (typeof document === 'undefined' || typeof setTimeout !== 'function') { job(); return; } q.push(job); if (!busy) { busy = true; tick(run); } },
    stop() { dead = true; q.length = 0; },
  };
}

export function createArsenal(G, { camera, layer = 0, ui = null }) {
  const rifle = G.weapon, later = frameQueue(), rifleVm = camera.children.find((c) => /^viewmodel/.test(c.name || '')) || null;
  // 手搭的方块手枪自己的材质（原游戏那几种枪用材质要配它自己的顶点数据，直接拿来用会发白）：深色磷化钢、哑光聚合物。
  // 真模型加载出来以后这几个就不显示了；刀的材质在 skins/knife-skin.js
  const M = {
    slide: new THREE.MeshStandardMaterial({ color: 0x1d1f22, metalness: 0.62, roughness: 0.48 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x151617, metalness: 0.08, roughness: 0.66 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x070808, metalness: 0.3, roughness: 0.85 }),
    dot: new THREE.MeshBasicMaterial({ color: 0xf2f2ee, toneMapped: false }),
    flash: new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
  };
  const mesh = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false; parent.add(m); return m; };
  // 步枪上的两只手（材质叫 glove_fabric 的两个组：先右后左）
  const hands = rifleVm ? rifleVm.children.filter((c) => c.isGroup && c.children[0]?.material?.name === 'glove_fabric') : [];
  const cloneHand = (i, parent) => { if (!hands[i]) return null; const h = hands[i].clone(true); parent.add(h); return h; };

  // ---- 手枪 ----
  const pg = pistolGeometry();
  // 枪口、抛壳口、照门高度、套筒行程：先按手搭的方块枪，换上真模型（skinPistol）后改成模型的
  const fit = { muzzle: [...pg.muzzle], eject: [...pg.eject], sightY: pg.sightY, slideTravel: pg.slideTravel };
  let skin = null, pending = null; // pending：真模型的贴图还在一帧一种材质地处理（skinPistol 的 sliced），处理完才换上
  const pistolRoot = new THREE.Group(); pistolRoot.name = 'viewmodel-p17';
  const pBody = new THREE.Group(); pBody.position.set(...GRIP); pistolRoot.add(pBody);
  mesh(pg.frame, M.frame, pBody);
  const pSlide = new THREE.Group(); pBody.add(pSlide);
  mesh(pg.slide, M.slide, pSlide); mesh(pg.dark, M.dark, pSlide); mesh(pg.dots, M.dot, pSlide);
  const pTrigger = mesh(pg.trigger, M.dark, pBody);
  // 转枪的轴：扳机护圈正中（食指穿过去的地方）
  pg.trigger.computeBoundingBox();
  const pPivot = pg.trigger.boundingBox.getCenter(new THREE.Vector3()), pBase = new THREE.Vector3(...GRIP);
  const pMag = new THREE.Group(); pBody.add(pMag); mesh(pg.mag, M.frame, pMag);
  const flash = new THREE.Group(); flash.position.set(fit.muzzle[0], fit.muzzle[1], fit.muzzle[2] - 0.03); pBody.add(flash);
  // 枪口焰：一张中心亮、四周带几道火舌的贴图，正面一片、侧面两片交叉
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,240,1)'); grad.addColorStop(0.25, 'rgba(255,214,140,0.9)'); grad.addColorStop(0.6, 'rgba(255,150,60,0.28)'); grad.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    g.globalCompositeOperation = 'lighter'; g.strokeStyle = 'rgba(255,220,160,0.55)'; g.lineWidth = 3;
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.3; g.beginPath(); g.moveTo(32, 32); g.lineTo(32 + Math.cos(a) * 29, 32 + Math.sin(a) * 29); g.stroke(); }
    M.flash.map = new THREE.CanvasTexture(c); M.flash.map.colorSpace = THREE.SRGBColorSpace;
  }
  { const q = mesh(new THREE.PlaneGeometry(0.075, 0.075), M.flash, flash); q.position.z = -0.005; }
  for (const r of [0.6, -0.6]) { const q = mesh(new THREE.PlaneGeometry(0.05, 0.11), M.flash, flash); q.rotation.set(Math.PI / 2, r, 0); q.position.z = -0.03; }
  flash.visible = false;
  const pRight = cloneHand(0, pistolRoot), pLeft = cloneHand(1, pistolRoot);
  // 右手是从步枪握把上搬来的：手掌贴在握把右侧、小臂往右后下方斜出去——单手举手枪时握把后背整个露着，像用手指捏着枪。
  // 绕握把的轴把整只手（连小臂）转过去一点：虎口顶到握把后背，小臂顺着枪身往后，枪像是「坐」在拳头上。
  if (pRight) {
    pRight.updateMatrix();
    const axis = new THREE.Vector3(0, Math.cos(HOLD.wrapTilt), -Math.sin(HOLD.wrapTilt));
    const m = new THREE.Matrix4().makeTranslation(...GRIP).multiply(new THREE.Matrix4().makeRotationAxis(axis, HOLD.wrap))
      .multiply(new THREE.Matrix4().makeTranslation(-GRIP[0], -GRIP[1], -GRIP[2])).multiply(pRight.matrix);
    m.decompose(pRight.position, pRight.quaternion, pRight.scale);
  }
  // 左手从护木挪到握把左前方托住右手。步枪上左手是掌心朝上托着护木（手指绕着枪管方向弯）；
  // 托手枪要掌心朝右贴住握把、手指绕着握把弯、小臂从左下后方伸过来——整体转一下：x → −z，y → +x，z → −y，再跟着握把的倾角斜过去。
  const leftBase = new THREE.Vector3(), leftQ = new THREE.Quaternion();
  if (pLeft) {
    const R = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0));
    pLeft.updateMatrix();
    const m = new THREE.Matrix4().makeTranslation(GRIP[0] + LEFT_HAND.x, GRIP[1] + LEFT_HAND.y, GRIP[2] + LEFT_HAND.z)
      .multiply(new THREE.Matrix4().makeRotationX(GRIP_TILT)).multiply(new THREE.Matrix4().makeRotationY(LEFT_HAND.yaw)).multiply(R)
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.255)).multiply(pLeft.matrix);
    m.decompose(pLeft.position, pLeft.quaternion, pLeft.scale);
    leftBase.copy(pLeft.position); leftQ.copy(pLeft.quaternion);
  }

  // ---- 刀 ----
  const kg = knifeGeometry();
  // 整个模型挂在「手肘」下面（knifeRoot 的原点就是手肘）：出刀时绕手肘转，前臂和刀挥出去，手肘留在右下方不动
  const knifeRoot = new THREE.Group(); knifeRoot.name = 'viewmodel-knife';
  const kArm = new THREE.Group(); kArm.position.copy(ELBOW).negate(); knifeRoot.add(kArm);
  const kBody = new THREE.Group(); kBody.position.set(...GRIP); kArm.add(kBody);
  // 刀自己的三种材质（刀身专用贴图、橡胶握把、缎面钢的护手和尾锤）：见 skins/knife-skin.js
  // 贴图推迟到开局后的下一帧做（later）；在那之前就换到刀的话，updateKnife 里当场做
  const KM = createKnifeMaterials({ defer: true }); later.add(() => KM.dress());
  mesh(kg.blade, KM.blade, kBody); mesh(kg.fuller, KM.blade, kBody); mesh(kg.handle, KM.handle, kBody); mesh(kg.guard, KM.steel, kBody);
  cloneHand(0, kArm);
  // 消防斧：挂在同一条前臂上（同一只手握着），换上斧子时刀藏起来（setMelee）。网格要在下面设图层之前挂好——游戏里枪在第 3 层，不在那层的画不出来
  const ag = axeGeometry();
  const AM = {
    paint: new THREE.MeshStandardMaterial({ color: 0xb0281e, metalness: 0.25, roughness: 0.42 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xaeb3b8, metalness: 0.9, roughness: 0.24 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x8c5a30, metalness: 0, roughness: 0.6 }),
    grip: new THREE.MeshStandardMaterial({ color: 0x151515, metalness: 0, roughness: 0.85 }),
  };
  const aBody = new THREE.Group(); aBody.name = 'viewmodel-axe'; aBody.position.set(...GRIP); aBody.visible = false; kArm.add(aBody);
  for (const k of Object.keys(ag)) mesh(ag[k], AM[k], aBody);
  // 平时的握姿（刀尖朝前上方、往里斜；斧子竖着提在右边）和这个姿势下手肘在镜头里的位置（MELEE_POSE）
  const POSE = {};
  for (const [k, q] of Object.entries(MELEE_POSE)) { const idle = new THREE.Euler(...q.idle); POSE[k] = { ...q, idle, elbow: new THREE.Vector3(...q.elbow).add(ELBOW.clone().applyEuler(idle)) }; }
  let MW = KNIFE, mKind = 'knife';
  /** 近战槽里换成什么：'knife' / 'axe'。换了以后近战键、拿着刀时的开火键都用它 */
  function setMelee(kind) { const w = MELEE[kind]; if (!w) return false; MW = w; mKind = kind; kBody.visible = w === KNIFE; aBody.visible = w !== KNIFE; return true; }

  for (const root of [pistolRoot, knifeRoot]) { root.visible = false; camera.add(root); root.traverse((o) => { if (layer) o.layers.set(layer); }); }

  // ---- 状态 ----
  const P = { ammo: PISTOL.mag, reserve: PISTOL.reserve, cool: 0, held: 0, ads: 0, adsLin: 0, slide: 0, locked: false, reload: null, kick: 0, kickV: 0, flip: 0, flipV: 0, twist: 0, twistV: 0, lean: 0, flashT: 0, spread: PISTOL.spreadHip, lastShot: -9, bob: 0, swayX: 0, swayY: 0, sprint: 0, finger: 0, left: 0 };
  const K = { t: -1, cool: 0, hit: false, marks: null, bob: 0, swayX: 0, swayY: 0, sprint: 0 };
  const S = { cur: 'rifle', prev: 'pistol', next: null, phase: null, t: 0, drop: 0, lowered: 0, shown: true, quick: null, plain: false, pose: null, racked: false, time: 0, tapT: -1 };
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e1 = new THREE.Euler();
  const X_AXIS = new THREE.Vector3(1, 0, 0);
  // 冲锋枪（smg.js）：模型后台加载，加载好、并且这一局捡到了才换得过去
  const smg = createSmg(G, { camera, layer }), Q = smg.state;
  // 榴弹枪（launcher.js）：手搭的模型，步枪上的两只手原样搬过去
  const gl = createLauncher(G, { camera, layer, cloneHand, defer: true }), L = gl.state; later.add(() => gl.prepare());
  let hasSmg = false, hasGl = false;
  // 霰弹枪（shotgun.js）：和榴弹枪一样手搭的模型；这一局拿到了没有记在 sgOwn.has（读数、给枪、重置都在 wireShotgun 里接）
  const sg = createShotgun(G, { camera, layer, cloneHand, defer: true }), sgOwn = { has: false }; later.add(() => sg.prepare());
  // 换弹的分量（reload-feel.js）：弹匣拔出 / 拍进、拉机柄那几下枪身一顶、镜头一磕
  const feel = createReloadFeel(G);
  // 新步枪：M4A1 模型（m4Gltf）和冲锋枪模型（借它的手臂，smgGltf）都到了才换上
  let rifleView = null, m4Gltf = null, smgGltf = null, rifleOpts = {};
  function dressRifle() {
    if (rifleView || !m4Gltf || !smgGltf || !rifle?.anim) return false;
    const view = createRifleView(rifle, { layer, V: rifleOpts.view, KEYS: rifleOpts.keys }); // view / keys：预览台调参用，平时不传
    try { if (!view.attach(m4Gltf, smgGltf, { textureCap: rifleOpts.textureCap ?? rifleTextureCap(null, G.quality) })) return false; }
    catch (e) { console.warn('[零点突围] 新步枪没换上，继续用原来那把', e); view.dispose(); return false; }
    rifleView = view; return true;
  }
  // 这一局还没拿到的枪（丧尸围城开局只有刀：手枪要捡、步枪在武器柜里）。lock(['rifle', 'pistol']) 以后换不过去，unlock 了才行
  const denied = new Set();
  const slots = () => SLOTS_ALL.filter((s) => (s !== 'smg' || (hasSmg && smg.ready)) && (s !== 'launcher' || hasGl) && (s !== 'shotgun' || sgOwn.has) && !denied.has(s));
  const rootOf = (slot) => (slot === 'pistol' ? pistolRoot : slot === 'knife' ? knifeRoot : slot === 'smg' ? smg.root : slot === 'launcher' ? gl.root : slot === 'shotgun' ? sg.root : rifleVm);
  const rand = () => (G.rng?.fork ? Math.random() : Math.random());

  function muzzleWorld(out = new THREE.Vector3()) { pBody.updateWorldMatrix(true, false); return out.set(...fit.muzzle).applyMatrix4(pBody.matrixWorld); }
  function fireDir(spread) {
    camera.getWorldDirection(v1);
    if (spread > 0) { const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * spread; v2.set(Math.cos(a) * r, Math.sin(a) * r, 0).applyQuaternion(camera.getWorldQuaternion(q1)); v1.add(v2).normalize(); }
    return v1;
  }
  function shootPistol() {
    P.ammo--; P.cool = PISTOL.interval; P.held = 0; P.lastShot = S.time; P.slide = 1; P.locked = P.ammo <= 0;
    const origin = camera.getWorldPosition(v3).clone(), dir = fireDir(P.spread).clone();
    let hit = null;
    try { hit = G.combat?.playerShot?.(origin, dir, { damage: PISTOL.damage, range: PISTOL.range }) || null; } catch (e) { console.error('[零点突围] 手枪开火出错', e); }
    const muzzle = muzzleWorld();
    G.events?.emit?.('weapon:fire', { origin, dir, muzzle, ads: P.ads, kind: 'pistol' });
    G.fx?.tracer?.(muzzle, hit?.point || origin.clone().addScaledVector(dir, PISTOL.range));
    // 抛壳：往右上方甩
    pBody.updateWorldMatrix(true, false);
    const ej = v2.set(...fit.eject).applyMatrix4(pBody.matrixWorld).clone(), vel = new THREE.Vector3(1.8 + rand(), 1.4 + rand() * 0.6, 0.3 - rand() * 0.5).applyQuaternion(camera.getWorldQuaternion(q1));
    if (G.player?.vel) vel.add(G.player.vel);
    G.fx?.shell?.(ej, vel);
    G.render?.lightPool?.flash?.(muzzle, 0xffc880, 20, 7, 0.05);
    const k = 1 - 0.45 * P.ads;
    G.player?.addRecoil?.(PISTOL.recoil * k * (0.85 + rand() * 0.3), (rand() - 0.5) * 0.006 * k);
    G.player?.addShake?.(0.07 * k);
    // 后坐要看得见、收得快：枪口猛地一抬（腰射六度上下）、整把枪往后顶一下，再被手腕压回来；每发往外侧带一点随机的拧动
    P.kickV += 2.2 * k; P.flipV += 4.6 * k; P.twistV += (0.9 + rand() * 1.4) * k; P.flashT = 0.045; P.finger = 1;
    M.flash.opacity = 0.95; flash.visible = true; flash.rotation.z = rand() * Math.PI;
    P.spread = Math.min(0.06, P.spread + 0.012 * k);
  }
  function startReload() {
    if (P.reload || P.ammo >= PISTOL.mag || P.reserve <= 0) return false;
    const empty = P.ammo <= 0;
    P.reload = { t: 0, dur: empty ? PISTOL.reloadEmpty : PISTOL.reload, empty, out: false, in: false, bolt: false };
    G.events?.emit?.('weapon:reload', { phase: 'start', empty });
    return true;
  }
  function stepReload(dt) {
    const r = P.reload; r.t += dt * (G.perks?.rate?.('reload', 'pistol') ?? 1); // [perks] 快手换弹：换弹的钟走快（perks.js）
    const k = r.t / r.dur, pose = reloadPose(k, r.empty);
    if (!r.out && k >= 0.16) { r.out = true; G.events?.emit?.('weapon:reload', { phase: 'magout', empty: r.empty }); }
    if (!r.in && pose.magIn) {
      r.in = true; const take = Math.min(PISTOL.mag - P.ammo, P.reserve); P.ammo += take; P.reserve -= G.perks?.spend?.('pistol', take) ?? take; // [perks] 弹药无限：备弹不扣
      G.events?.emit?.('weapon:reload', { phase: 'magin', empty: r.empty });
    }
    if (r.empty && !r.bolt && pose.bolt) { r.bolt = true; P.locked = false; G.events?.emit?.('weapon:reload', { phase: 'bolt', empty: true }); }
    if (k >= 1) { P.reload = null; P.locked = false; G.events?.emit?.('weapon:reload', { phase: 'done' }); return reloadPose(1, false); }
    return pose;
  }

  /**
   * 出刀：算一次命中（刺出去 / 劈下去的那一刻）。够得着的按远近排：刀只扎最近的那一只（它被墙挡住就算没扎到）；
   * 斧子一下最多砍中 hits 只，每只各自要看得见（挡住的那只跳过，接着砍后面的）
   */
  function knifeHit() {
    const eye = camera.getWorldPosition(new THREE.Vector3()), f = camera.getWorldDirection(new THREE.Vector3()), hits = MW.hits || 1, list = [];
    // 斧子：起手时记下的（K.marks）落下时晃开一点也算
    const reach = (e) => knifeReaches(eye, f.x, f.y, f.z, e, MW.reach, MW.cone) || (MW.grace > 0 && !!K.marks?.includes(e) && knifeReaches(eye, f.x, f.y, f.z, e, MW.reach + MW.grace, MW.cone + 0.35));
    for (const e of G.enemies?.list || []) if (e.alive && e.active && reach(e)) list.push({ e, d: Math.hypot(e.pos.x - eye.x, e.pos.z - eye.z) });
    list.sort((a, b) => a.d - b.d);
    let n = 0;
    for (const { e, d } of list) {
      if (n >= hits) break;
      const point = new THREE.Vector3(e.pos.x, e.pos.y + 1.15, e.pos.z), dir = f.clone();
      if (d > 0.8 && G.physics?.lineOfSight && !G.physics.lineOfSight(eye, point)) { if (hits === 1) break; continue; }
      let killed = false;
      try { killed = e.damage(MW.damage, point, dir, 'body') === true; } catch (err) { console.error('[零点突围] 刀伤害出错', err); }
      G.events?.emit?.('impact', { point, normal: dir.clone().negate(), dist: d, surface: 'enemy', enemy: e, part: 'body', dir, from: 'player', killed });
      G.events?.emit?.('player:hitEnemy', { enemy: e, part: 'body', killed, weak: false, melee: true, tool: mKind });
      n++;
    }
    if (n) G.player?.addShake?.(MW === KNIFE ? 0.18 : 0.26);
    return n > 0;
  }
  /** 推搡：刀只扎得到一个，但这一下会把贴身的都推开一步、打个趔趄——被围住的时候腾出空来（丧尸才有 shove，劫持者不吃这一套）；斧子推得更远更狠 */
  function shove() {
    const eye = camera.getWorldPosition(v3), f = camera.getWorldDirection(v1), fl = Math.hypot(f.x, f.z) || 1, reach = Math.max(SHOVE.reach, MW.shoveReach || 0), power = MW.shove || SHOVE.power; let n = 0;
    for (const e of G.enemies?.list || []) {
      if (!e.alive || !e.active || !e.shove) continue;
      const dx = e.pos.x - eye.x, dz = e.pos.z - eye.z, d = Math.hypot(dx, dz);
      if (d > reach || Math.abs(e.pos.y + 1.6 - eye.y) > 1.5 || (d > 0.6 && (dx * f.x + dz * f.z) / (d * fl) < SHOVE.cos)) continue;
      if (e.shove(d > 0.05 ? dx / d : f.x / fl, d > 0.05 ? dz / d : f.z / fl, power)) n++;
    }
    if (n) { G.events?.emit?.('weapon:shove', { count: n }); G.player?.addShake?.(0.1); }
  }
  function slash() {
    if (K.t >= 0 || K.cool > 0) return false;
    K.t = 0; K.hit = false;
    G.events?.emit?.('weapon:melee', {});
    // 刀：一出手就推；斧子：劈中以后再把还站着的掀开（updateKnife），起手时够得着的先记下
    K.marks = null;
    if (MW.knock) { const eye = camera.getWorldPosition(v3), f = camera.getWorldDirection(v1); K.marks = (G.enemies?.list || []).filter((e) => e.alive && e.active && knifeReaches(eye, f.x, f.y, f.z, e, MW.reach, MW.cone)); }
    else shove();
    // 近处有人：往前垫一小步
    const p = G.player;
    if (p?.onGround && p.vel) {
      const eye = camera.getWorldPosition(v3), f = camera.getWorldDirection(v1);
      if ((G.enemies?.list || []).some((e) => e.alive && e.active && knifeReaches(eye, f.x, f.y, f.z, e, MW.reach + 1.2))) { p.vel.x += f.x * MW.lunge; p.vel.z += f.z * MW.lunge; }
    }
    return true;
  }

  // ---- 切枪 ----
  function select(slot, { quick = false, plain = false } = {}) {
    if (G.weaponHold) return false; // 架着楼顶重机枪（roof-gun.js）：不切枪，下来还是原来那把
    if (!slots().includes(slot) || (slot === S.cur && !S.next) || S.next === slot) return false;
    if (S.cur === 'pistol' && P.reload) P.reload = null;
    // 正掏到一半又换：从现在放下去的位置接着放（不跳）
    const from = S.phase === 'draw' ? clamp01(S.drop) : 0;
    S.next = slot; S.phase = 'lower'; S.t = from * SWAP.lower; S.quick = quick ? (S.quick || S.cur) : null; S.plain = quick || plain; S.pose = null;
    return true;
  }
  function applySwitch() {
    S.prev = S.cur; S.cur = S.next; S.next = null; S.phase = 'draw'; S.t = 0; S.racked = false;
    if (S.cur === 'knife' && MW !== KNIFE) S.plain = true; // 斧子不像刀那样抛起来翻一圈：直接举起来
    for (const s of SLOTS_ALL) { const r = rootOf(s); if (s === 'rifle') rifle?.setVisible?.(S.shown && S.cur === 'rifle'); else if (r) r.visible = S.shown && S.cur === s; }
    if (S.cur === 'rifle') rifle?.snap?.();
    ui?.classList?.toggle('jm-knife', S.cur === 'knife');
    paintBtn();
    G.events?.emit?.('weapon:switch', { to: S.cur, from: S.prev });
  }
  const DIGIT = { Digit1: 'rifle', Digit2: 'pistol', Digit3: 'knife', Digit4: 'smg', Digit5: 'launcher', Digit6: 'shotgun' };
  const onKey = (e) => {
    if (e.repeat || G.game?.state !== 'playing') return;
    // 霰弹枪的键可以改（keybinds.js 的「霰弹枪」：按键表里记成动作 shotgun）；没有按键表（测试）就是数字键 6
    const map = G.input?.keyMap, bound = !!map && Object.values(map).includes('shotgun');
    if (map?.[e.code] === 'shotgun') select('shotgun');
    else if (DIGIT[e.code] && !(bound && DIGIT[e.code] === 'shotgun')) select(DIGIT[e.code]); else if (e.code === 'KeyQ') select(S.prev === S.cur ? 'pistol' : S.prev);
  };
  const onWheel = (e) => { if (G.game?.state !== 'playing' || Math.abs(e.deltaY) < 1) return; const L = slots(), i = L.indexOf(S.next || S.cur); select(L[(i + (e.deltaY > 0 ? 1 : L.length - 1)) % L.length]); };
  if (typeof addEventListener === 'function') { addEventListener('keydown', onKey); addEventListener('wheel', onWheel, { passive: true }); }
  let btn = null;
  const GUN_LABEL = { rifle: '步枪', smg: '冲锋枪', launcher: '榴弹枪', shotgun: '霰弹枪', pistol: '手枪' };
  /** 手机上的换枪键换到哪把：几把枪轮着来（刀走近战键） */
  const nextGun = () => { const L = slots().filter((s) => s !== 'knife'), i = L.indexOf(S.next || S.cur); return L[(i + 1) % L.length] || 'rifle'; };
  function paintBtn() { if (btn) btn.querySelector('span').textContent = GUN_LABEL[nextGun()]; }
  function buildUi() {
    const touch = ui?.querySelector?.('.touch');
    if (!touch || btn || typeof document === 'undefined') return;
    btn = document.createElement('button'); btn.className = 't-btn t-swap'; btn.setAttribute('aria-label', '切换武器'); btn.innerHTML = '<span></span>';
    const down = (e) => { e.preventDefault(); e.stopPropagation(); btn.classList.add('active'); select(nextGun()); paintBtn(); };
    const up = (e) => { e.preventDefault?.(); btn.classList.remove('active'); };
    btn.addEventListener('touchstart', down, { passive: false }); btn.addEventListener('touchend', up, { passive: false }); btn.addEventListener('touchcancel', up, { passive: false });
    touch.appendChild(btn); paintBtn();
  }

  // ---- 每帧 ----
  /** 手枪 / 刀共用的晃动：走路的起伏、转头时枪跟得慢一点、冲刺时枪抬起来。写进 st.bob / swayX / swayY / sprint，返回起伏量 */
  function sway(st, dt, adsK = 0) {
    const p = G.player, inp = G.input, sp = p ? Math.hypot(p.vel.x, p.vel.z) : 0, amt = Math.min(1, sp / 4) * (p?.onGround === false ? 0.2 : 1) * (1 - 0.82 * adsK);
    st.bob += sp * dt * 1.9;
    st.swayX = damp(st.swayX, Math.max(-0.03, Math.min(0.03, -(inp?.look?.dx || 0) * 0.9)), 9, dt);
    st.swayY = damp(st.swayY, Math.max(-0.03, Math.min(0.03, (inp?.look?.dy || 0) * 0.9)), 9, dt);
    st.sprint = damp(st.sprint, p?.sprinting ? 1 : 0, 9, dt);
    return amt;
  }
  function updatePistol(dt, active, busy) {
    const inp = G.input, p = G.player;
    P.cool -= dt; P.flashT -= dt;
    if (P.flashT <= 0 && flash.visible) { flash.visible = false; M.flash.opacity = 0; }
    let pose = null;
    if (active && !busy) {
      const wantAds = !!inp.ads && !P.reload && !p?.sprinting;
      P.adsLin = clamp01(P.adsLin + (wantAds ? 1 : -1) * PISTOL.adsRate * dt * 0.5);
      if (inp.pressed?.('reload')) startReload();
      const edge = !!inp.pressed?.('fire'), holding = !!inp.fire || !!inp.down?.('fire');
      P.held = holding ? P.held + dt : 0;
      if ((edge || (holding && P.held >= PISTOL.holdInterval)) && P.cool <= 0 && !P.reload && P.sprint < 0.4) {
        if (P.ammo > 0) shootPistol();
        else if (!startReload() && edge) G.events?.emit?.('weapon:dry', {});
      }
      if (P.ammo <= 0 && !P.reload && P.reserve > 0 && S.time - P.lastShot > 0.35) startReload();
    } else P.adsLin = clamp01(P.adsLin - PISTOL.adsRate * dt * 0.5);
    if (P.reload) pose = stepReload(dt);
    P.ads = ease(P.adsLin);
    // 套筒：开火后坐 0.09 秒复进；打空挂在后面
    P.slide = P.locked ? Math.max(P.slide, 1) : Math.max(0, P.slide - dt / 0.09);
    if (pose && pose.slide !== undefined && P.reload?.empty) P.slide = Math.max(P.slide * (P.locked ? 1 : 0), pose.slide);
    // 掏枪：枪绕扳机护圈转、左手跟上来拉套筒
    const dr = active ? S.pose : null;
    if (dr && !P.locked) P.slide = Math.max(P.slide, dr.rack);
    if (dr && dr.rack > 0.5 && !S.racked) { S.racked = true; G.events?.emit?.('weapon:reload', { phase: 'bolt', kind: 'pistol', draw: true }); }
    const spin = dr ? -dr.spin : 0;
    pBody.rotation.x = spin;
    pBody.position.copy(pBase).add(pPivot).sub(v3.copy(pPivot).applyAxisAngle(X_AXIS, spin));
    pSlide.position.z = fit.slideTravel * Math.min(1, P.slide);
    if (skin) {
      const back = PISTOL_SKIN.slideTravel * Math.min(1, P.slide);
      for (const q of skin.slides) q.object.position.z = q.base.z - back; // 模型里枪口朝 +z：往后是 −z
      if (skin.hammer) skin.hammer.object.rotation.x = skin.hammer.base + 0.5 * Math.min(1, P.slide);
    }
    P.finger = Math.max(0, P.finger - dt * 9); pTrigger.position.z = 0.004 * P.finger;
    // 后坐弹簧
    // 弹簧调硬、阻尼调大：一下到位、几乎不回弹（原来又软又小——枪口只抬半度，看着像没握住）
    // 小步长积分：弹簧这么硬，按整帧（手机上 30 帧）一步算会把后坐吃掉大半，帧率不同手感也不同
    for (let n = Math.max(1, Math.ceil(dt * 240)), h = dt / n, i = 0; i < n; i++) {
      P.kickV += (-P.kick * 420 - P.kickV * 34) * h; P.kick += P.kickV * h;
      P.flipV += (-P.flip * 380 - P.flipV * 30) * h; P.flip += P.flipV * h;
      P.twistV += (-P.twist * 300 - P.twistV * 26) * h; P.twist += P.twistV * h;
    }
    const moving = p ? Math.hypot(p.vel.x, p.vel.z) : 0;
    const target = bi(PISTOL.spreadHip, PISTOL.spreadAds, P.ads) * (1 + Math.min(1, moving / 6) * 1.2) * (p?.onGround === false ? 1.8 : 1);
    P.spread = damp(P.spread, target, 7, dt);
    const amt = sway(P, dt, P.ads), bobX = Math.sin(P.bob) * 0.0042 * amt, bobY = -Math.abs(Math.cos(P.bob)) * 0.0038 * amt;
    const tilt = (pose?.tilt || 0) + 0.45 * (dr?.cant || 0), hand = Math.max(pose?.hand || 0, dr?.hand || 0);
    // 腰射在右下、开镜到正中（照门准星对到屏幕中心）
    // 单手持枪（用户要求）：腰射时手臂往右前方伸、枪身朝里斜一点；开镜还是把照门准星对到屏幕中心
    // 握得住的样子（用户「拿着像肌无力，特别是手枪」）：手臂往前伸出去、枪举高一点，枪口朝准星收、枪身朝里侧倾（原来是往外歪、又低又近，像手腕塌着）；
    // 平时跟着呼吸微微起伏，横移时枪身顺势偏一点，都是小幅度——稳，但不是钉死在屏幕上
    const hip = v1.set(HOLD.hip[0], HOLD.hip[1], HOLD.hip[2]), ads = v2.set(0, -(GRIP[1] + fit.sightY), -0.38), oneHand = (1 - P.ads) * (1 - Math.min(1, tilt * 2));
    const calm = (1 - 0.7 * P.ads) * (1 - P.sprint), bt = S.time, mx = (G.input?.move?.x || 0) * (1 - P.ads);
    P.lean = damp(P.lean, mx, 8, dt);
    pistolRoot.position.lerpVectors(hip, ads, P.ads);
    pistolRoot.position.x += bobX + P.swayX * 0.5 - P.lean * 0.004 + Math.sin(bt * 0.85 + 1) * 0.0011 * calm - 0.035 * tilt;
    pistolRoot.position.y += bobY - P.swayY * 0.4 - 0.05 * P.sprint + 0.04 * tilt + HOLD.rise * P.flip + Math.sin(bt * 1.7) * 0.0015 * calm;
    pistolRoot.position.z += HOLD.back * P.kick + 0.04 * P.sprint;
    e1.set(HOLD.flip * P.flip + 0.5 * P.sprint + 0.26 * tilt - P.swayY * 0.6 + Math.sin(bt * 1.7 + 0.8) * 0.0032 * calm,
      P.swayX * 0.9 + 0.25 * P.sprint + HOLD.yaw * oneHand - 0.12 * P.twist + Math.sin(bt * 0.6) * 0.002 * calm,
      -0.62 * tilt + P.swayX * 0.4 + HOLD.cant * oneHand - 0.3 * P.twist - P.lean * 0.03);
    pistolRoot.quaternion.setFromEuler(e1);
    // 弹匣：顺着握把里的弹匣井滑出去（握把是斜的，直上直下会从握把背后穿出来）——旧的自己掉出画面，新的由左手从下面送进来、一拍到底
    const shown = !pose || pose.magShown !== false;
    pMag.position.y = -MAG_LEN.box * (pose?.magDrop || 0); pMag.visible = !skin && shown;
    if (skin) { const d = PISTOL_SKIN.magDrop * (pose?.magDrop || 0); for (const q of skin.mags) { q.object.position.copy(q.base).addScaledVector(skin.magAxis, -d); q.object.visible = shown; } }
    // 左手平时不在枪上（单手持枪）：换弹时捏着新弹匣从下面上来、掌根拍底，打空的再翻上去拉一下套筒；掏枪拉套筒时也上来
    if (pLeft) {
      const axis = magAxisLocal(v1), len = skin ? PISTOL_SKIN.magDrop * PISTOL_SKIN.scale : MAG_LEN.box;
      if (pose) {
        const PH = G.tune?.pistolHands || PISTOL_HANDS, H = PH.mag, Rk = PH.rack, rk = pose.rack || 0; // G.tune：预览台调参用
        // 托弹匣：手心在弹匣底下，跟着弹匣（handTravel）一起走
        v2.set(...H.p).addScaledVector(axis, -len * pose.handTravel).add(leftBase);
        v3.set(...Rk.p).add(leftBase); v3.z += 0.026 * Math.max(0, (pose.slide || 0) - 1) / 0.12; // 拉套筒：手跟着往后走
        pLeft.position.lerpVectors(v2, v3, rk);
        q1.setFromEuler(e1.set(...H.r)); q2.setFromEuler(e1.set(...Rk.r)); q1.slerp(q2, rk);
        pLeft.quaternion.copy(leftQ).premultiply(q1);
        pLeft.visible = pose.handOn > 0.02 || rk > 0.02;
        P.left = 1;
      } else {
        P.left = damp(P.left, dr && dr.hand < 1 ? 1 : 0, 13, dt);
        pLeft.quaternion.copy(leftQ);
        pLeft.visible = P.left > 0.04; pLeft.position.copy(leftBase); pLeft.position.y -= 0.21 * hand + 0.32 * (1 - P.left); pLeft.position.z += 0.05 * hand + 0.07 * (1 - P.left);
      }
    }
  }
  /** 弹匣井的方向（往握把里插的方向，手枪自己的坐标；模型里在 skin.magAxis，转半圈） */
  function magAxisLocal(out) { if (skin) return out.set(-skin.magAxis.x, skin.magAxis.y, -skin.magAxis.z).applyAxisAngle(X_AXIS, pBody.rotation.x).normalize(); return out.set(0, Math.cos(GRIP_TILT), -Math.sin(GRIP_TILT)); }
  function updateKnife(dt, active, busy) {
    if (active && !KM.ready) KM.dress();
    const inp = G.input;
    K.cool -= dt;
    if (active && !busy && K.t < 0 && (inp.pressed?.('fire') || inp.pressed?.('melee') || (inp.fire && K.cool <= -0.15))) slash();
    let pose = { back: 0, thrust: 0, sweep: 0 };
    if (K.t >= 0) {
      K.t += dt;
      if (!K.hit && K.t >= MW.hitAt) { K.hit = true; knifeHit(); if (MW.knock) shove(); K.marks = null; } // 斧子：砍完再推（砍倒的不推，没倒的掀开）
      pose = slashPose(K.t / MW.time);
      if (K.t >= MW.time) { K.t = -1; K.cool = MW.cooldown; if (S.quick && S.cur === 'knife') { const back = S.quick; S.quick = null; select(back, { plain: true }); } }
    }
    const amt = sway(K, dt), bobX = Math.sin(K.bob) * 0.005 * amt, bobY = -Math.abs(Math.cos(K.bob)) * 0.0045 * amt;
    // 平时刀尖朝前上方斜着握在右下；出刀：先往右后收，再往前往左刺
    // 挥的时候手肘往前送（手臂伸出去），不然前臂绕过来会贴到镜头上
    // 斧子：平时竖着提在右边，劈的时候先举到右肩上方、再斜着往左下劈（各段的量见 MELEE_POSE）
    const Q = POSE[mKind], E = Q.elbow, I = Q.idle, b = pose.back, th = pose.thrust, sw = pose.sweep;
    const lin = (i) => b * Q.back.p[i] + th * Q.thrust.p[i] + sw * Q.sweep.p[i], ang = (i) => b * Q.back.r[i] + th * Q.thrust.r[i] + sw * Q.sweep.r[i];
    knifeRoot.position.set(E.x + bobX + K.swayX * 0.5 + lin(0), E.y + bobY - K.swayY * 0.4 - 0.04 * K.sprint + lin(1), E.z + lin(2));
    // 横着从右往左划（绕手肘转）：刀先往右后摆，再扫到左前方、略往下压
    e1.set(I.x + ang(0) + 0.3 * K.sprint, I.y + ang(1) + K.swayX, I.z + ang(2));
    knifeRoot.quaternion.setFromEuler(e1);
    // 掏刀：刀离手往上一抛、前后翻一整圈落回手里，接住以后手腕一抖
    const dr = active ? S.pose : null;
    kBody.rotation.x = dr ? -dr.spin : 0;
    kBody.position.set(GRIP[0], GRIP[1] + 0.075 * (dr?.toss || 0), GRIP[2] - 0.03 * (dr?.toss || 0));
    if (dr?.flick) { knifeRoot.rotateZ(-0.24 * dr.flick); knifeRoot.rotateX(-0.05 * dr.flick); } // 幅度小一点：这里转的是整条前臂（原点在手肘）
  }
  const bi = (a, b, k) => a + (b - a) * k;
  const MUTED = new Set(['fire', 'ads', 'reload', 'melee']);
  function quietUpdate(dt) {
    const inp = G.input;
    if (!inp || !rifle?.update) return;
    const down = inp.down, pressed = inp.pressed, fire = inp.fire, ads = inp.ads;
    if (down) inp.down = (a) => !MUTED.has(a) && down.call(inp, a);
    if (pressed) inp.pressed = (a) => !MUTED.has(a) && pressed.call(inp, a);
    inp.fire = false; inp.ads = false;
    try { rifle.update(dt); } finally { if (down) inp.down = down; if (pressed) inp.pressed = pressed; inp.fire = fire; inp.ads = ads; }
  }

  /** 真模型手枪的资源全部释放（也用于处理到一半就放弃的：还没处理的材质上挂的是原贴图，一起放掉） */
  function freeSkin(k) {
    for (const m of k.res.materials) for (const v of Object.values(m)) if (v?.isTexture) k.res.textures.add(v);
    for (const g of k.res.geometries) g.dispose(); for (const m of k.res.materials) m.dispose(); for (const t of k.res.textures) { t.dispose(); t.image?.close?.(); } k.dresser.dispose();
  }
  const proxy = {
    stub: false,
    get name() { return S.cur === 'pistol' ? PISTOL.name : S.cur === 'knife' ? MW.name : S.cur === 'smg' ? SMG.name : S.cur === 'launcher' ? LAUNCHER.name : rifle?.name; },
    // 拿着刀时报满弹（HUD 上数字藏起来了）：报 0 的话原游戏会一直提示「弹药耗尽」「弹药不足」
    get ammo() { return S.cur === 'pistol' ? P.ammo : S.cur === 'knife' ? 30 : S.cur === 'smg' ? Q.ammo : S.cur === 'launcher' ? L.ammo : rifle?.ammo; },
    get magSize() { return S.cur === 'pistol' ? PISTOL.mag : S.cur === 'knife' ? 30 : S.cur === 'smg' ? SMG.mag : S.cur === 'launcher' ? LAUNCHER.mag : rifle?.magSize; },
    get reserve() { return S.cur === 'pistol' ? P.reserve : S.cur === 'knife' ? 150 : S.cur === 'smg' ? Q.reserve : S.cur === 'launcher' ? L.reserve : rifle?.reserve; },
    get state() { return S.phase ? 'idle' : S.cur === 'pistol' ? (P.reload ? 'reloading' : S.time - P.lastShot < 0.14 ? 'firing' : P.sprint > 0.5 ? 'sprinting' : 'idle') : S.cur === 'knife' ? (K.t >= 0 ? 'firing' : 'idle') : S.cur === 'smg' ? (Q.reload ? 'reloading' : Q.time - Q.lastShot < 0.12 ? 'firing' : Q.sprint > 0.5 ? 'sprinting' : 'idle') : S.cur === 'launcher' ? (L.reload ? 'reloading' : L.time - L.lastShot < 0.2 ? 'firing' : L.sprint > 0.5 ? 'sprinting' : 'idle') : rifle?.state; },
    get ads() { return S.phase ? 0 : S.cur === 'pistol' ? P.ads : S.cur === 'knife' ? 0 : S.cur === 'smg' ? Q.ads : S.cur === 'launcher' ? L.ads : rifle?.ads; },
    get spread() { return S.cur === 'pistol' ? P.spread : S.cur === 'knife' ? 0.004 : S.cur === 'smg' ? Q.spread : S.cur === 'launcher' ? L.spread : rifle?.spread; },
    get current() { return S.cur; }, get switching() { return !!S.phase; }, get slashing() { return K.t >= 0; },
    /** 近战槽里是什么（'knife' / 'axe'）、够多远；setMelee(kind) 换（不随 reset() 换回刀：一局开始时由丧尸围城自己定） */
    get melee() { return mKind; }, get meleeReach() { return MW.reach; }, setMelee,
    pistol: P, knife: K, smg, launcher: gl, roots: { pistol: pistolRoot, knife: knifeRoot, rifle: rifleVm, smg: smg.root, launcher: gl.root }, parts: { pistol: pBody, knife: kBody, axe: aBody, left: pLeft }, get draw() { return S.pose; },
    select, slash, startReload, buildUi,
    /** 冲锋枪：模型加载好了交进来（run.js）；grant() = 这一局捡到了（换过去）；owns = 现在换得到 */
    skinSmg(gltf) { const ok = smg.attach(gltf); if (ok) { smg.root.visible = false; paintBtn(); smgGltf = gltf; dressRifle(); } return ok; },
    /** 新步枪（rifle-view.js）：M4A1 模型加载好了交进来；手臂用冲锋枪模型上那双，两个都到了才换上（之前一直是原来那把） */
    skinRifle(gltf, opts = {}) { if (!gltf?.scene || rifleView) return false; m4Gltf = gltf; rifleOpts = opts; return dressRifle(); },
    get rifleView() { return rifleView; }, get feel() { return feel; },
    grant(slot = 'smg', { equip = true } = {}) {
      // 榴弹枪：第一次捡换到手上（带 4 发备弹）；已经有了就当两发榴弹
      if (slot === 'launcher') { const fresh = !hasGl; hasGl = true; if (fresh) gl.reset(); else if (gl.addShells(2) <= 0) return false; if (equip && fresh) select('launcher'); paintBtn(); return true; }
      if (slot !== 'smg' || !smg.ready) return false; const fresh = !hasSmg; hasSmg = true; if (fresh) smg.reset(); else smg.addAmmo(SMG.mag * 2); if (equip && fresh) select('smg'); paintBtn(); return true;
    },
    get owns() { return { smg: hasSmg && smg.ready, launcher: hasGl }; }, get slots() { return slots(); },
    /** 这一局先不给的枪：lock(['rifle', 'pistol'])；手里正拿着被锁的就换成刀。unlock(slot, { equip }) 拿到了 */
    lock(list = []) { denied.clear(); for (const s of list) if (s !== 'knife') denied.add(s); if (denied.has(S.next || S.cur)) { S.next = null; select('knife', { plain: true }); } paintBtn(); },
    unlock(slot, { equip = true } = {}) { if (!denied.delete(slot)) return false; if (equip) select(slot); paintBtn(); return true; },
    get locked() { return [...denied]; },
    /** 近战键：手里不是刀就先换成刀刺一下、刺完换回来 */
    quickKnife() { if (S.cur === 'knife' && !S.next) return slash(); if (S.next === 'knife') return false; return select('knife', { quick: true }); },
    update(dt) {
      S.time += dt;
      if (G.input?.touch && !btn) buildUi();
      // 近战键
      if (G.input?.pressed?.('melee') && G.game?.state === 'playing' && S.shown) proxy.quickKnife();
      // 切枪动画：放下 → 换 → 举起
      if (S.phase) {
        S.t += dt;
        if (S.phase === 'lower') { S.drop = clamp01(S.t / (S.quick ? SWAP.lower * 0.6 : SWAP.lower)); if (S.drop >= 1) applySwitch(); }
        if (S.phase === 'draw') {
          const k = clamp01(S.t / (S.plain ? DRAW.quick : DRAW[S.cur]));
          S.pose = drawPose(S.cur, k, S.plain); S.drop = S.pose.drop;
          if (k >= 1) { S.phase = null; S.drop = 0; S.pose = null; S.plain = false; if (S.cur === 'knife' && S.quick) slash(); }
        }
      }
      const busy = !!S.phase || S.lowered > 0.3;
      // 步枪每帧都要更新（它自己把模型摆回握姿，放下 / 掏出的偏移才加得上去）；切枪途中把开火、开镜、换弹的输入挡掉
      if (S.cur === 'rifle') { if (S.phase) quietUpdate(dt); else rifle?.update?.(dt); }
      updatePistol(dt, S.cur === 'pistol', busy);
      smg.update(dt, S.cur === 'smg', busy);
      gl.update(dt, S.cur === 'launcher', busy);
      sg.update(dt, S.cur === 'shotgun', busy);
      updateKnife(dt, S.cur === 'knife', busy);
      // 放下去的量（切枪、翻越）：加在当前这把的模型上
      // 掏的时候 S.drop 已经是缓动过的（先快后慢地上来）；放下、翻越是线性的，这里再缓动
      const d = Math.max(S.phase === 'draw' ? S.drop : ease(S.drop), ease(S.lowered)), root = rootOf(S.cur);
      if (root && d > 0) { root.position.y -= 0.24 * d; root.position.z += 0.05 * d; root.rotateX(-0.75 * d); }
      // 步枪的花样：从右下斜着甩上来，枪身侧倾着摆正，顶到肩上回弹一下
      const dr = S.cur === 'rifle' ? S.pose : null;
      if (root && dr) { root.position.x += 0.07 * dr.cant; root.position.z += 0.03 * dr.snap; root.position.y -= 0.012 * dr.snap; root.rotateZ(-0.95 * dr.cant); root.rotateY(0.5 * dr.cant); root.rotateX(0.07 * dr.snap); }
      // 新步枪的零件和左手（rifle-view.js）：放下步枪时左手先松开，掏出来时左手最后托上护木
      if (rifleView && S.cur === 'rifle') {
        const rk = S.phase === 'lower' ? clamp01(S.t / (S.quick ? SWAP.lower * 0.6 : SWAP.lower)) : S.phase === 'draw' ? clamp01(S.t / (S.plain ? DRAW.quick : DRAW.rifle)) : 1;
        rifleView.update(dt, { phase: S.phase, k: rk, ads: rifle?.ads || 0 });
      }
      // 步枪拍弹匣底座那一下（原游戏 1.5 秒弹一下，不发事件）：补一个 tap
      { const rl = S.cur === 'rifle' ? rifle?.anim?.reload : null, t = rl ? rl.t : -1;
        if (rl && S.tapT < 1.5 && t >= 1.5) feel.kick('rifle', 'tap'); S.tapT = t; }
      feel.update(dt);
      if (root && S.shown) { feel.apply(root); if (G.game?.state === 'playing') feel.camera(camera); }
    },
    reset() {
      rifle?.reset?.(); rifleView?.reset();
      Object.assign(P, { ammo: PISTOL.mag, reserve: PISTOL.reserve, cool: 0, held: 0, ads: 0, adsLin: 0, slide: 0, locked: false, reload: null, kick: 0, kickV: 0, flip: 0, flipV: 0, twist: 0, twistV: 0, lean: 0, flashT: 0, lastShot: -9, sprint: 0, left: 0 });
      Object.assign(K, { t: -1, cool: 0, hit: false });
      Object.assign(S, { cur: 'rifle', prev: 'pistol', next: null, phase: null, t: 0, drop: 0, lowered: 0, quick: null, plain: false, pose: null, racked: false });
      pistolRoot.visible = knifeRoot.visible = false; flash.visible = false; smg.root.visible = false; smg.reset(); hasSmg = false; gl.root.visible = false; gl.reset(); hasGl = false;
      rifle?.setVisible?.(S.shown);
      ui?.classList?.remove('jm-knife'); paintBtn();
    },
    setVisible(v) { S.shown = !!v; rifle?.setVisible?.(S.shown && S.cur === 'rifle'); pistolRoot.visible = S.shown && S.cur === 'pistol'; knifeRoot.visible = S.shown && S.cur === 'knife'; smg.root.visible = S.shown && S.cur === 'smg'; gl.root.visible = S.shown && S.cur === 'launcher'; },
    /** 弹药补给：步枪照旧，手枪顺带补四成（封顶） */
    addAmmo(n) { rifle?.addAmmo?.(n); P.reserve = Math.min(PISTOL.reserveMax, P.reserve + Math.round(n * 0.4)); if (hasSmg) smg.addAmmo(Math.round(n * 0.7)); },
    muzzleWorld(out) { return S.cur === 'pistol' ? muzzleWorld(out) : S.cur === 'smg' ? smg.muzzleWorld(out) : S.cur === 'launcher' ? gl.muzzleWorld(out) : rifle?.muzzleWorld?.(out); },
    reloadNow() { return S.cur === 'pistol' ? startReload() : S.cur === 'smg' ? smg.startReload() : S.cur === 'launcher' ? gl.startReload() : rifle?.reloadNow?.(); },
    setWetness(v) { rifle?.setWetness?.(v); }, snap() { rifle?.snap?.(); },
    /**
     * 手枪换上真模型：scene 是加载好的 glTF 场景（run.js 在后台加载，加载不出来就一直用手搭的那把）。
     * 套筒那几个部件、弹匣、击锤各自记下原位，之后跟着开火 / 换弹动；方块枪的网格藏起来。
     * sliced：贴图一帧处理一种材质（套筒、套筒座各要三四百毫秒），全处理完才把真模型换上（之前一直是方块枪，
     *   不会露出没抹字的原贴图）；中途出错就放弃、继续用方块枪。不传（预览台、测试）就当场全做完。
     */
    skinPistol(scene, K = PISTOL_SKIN, { sliced = false } = {}) {
      if (skin || pending || !scene) return false;
      const holder = new THREE.Group(); holder.name = 'p17-skin';
      holder.scale.setScalar(K.scale); holder.rotation.y = Math.PI; // 模型枪口朝 +z，我们朝 −z
      holder.position.set(K.grip[0] * K.scale + K.offset[0], -K.grip[1] * K.scale + K.offset[1], K.grip[2] * K.scale + K.offset[2]);
      holder.add(scene);
      const slides = [], mags = [], res = { geometries: new Set(), materials: new Set(), textures: new Set() }, dresser = createPistolSkin(), uses = new Map();
      let hammer = null, magAxis = new THREE.Vector3(0, 1, 0);
      scene.updateMatrixWorld(true); const toScene = new THREE.Matrix4().copy(scene.matrixWorld).invert(), rel = new THREE.Matrix4();
      scene.traverse((o) => {
        if (K.slides.test(o.name)) slides.push({ object: o, base: o.position.clone() });
        if (K.mags.test(o.name)) mags.push({ object: o, base: o.position.clone() });
        if (K.hidden.test(o.name)) o.visible = false;
        if (K.hammer.test(o.name)) hammer = { object: o, base: o.rotation.x };
        if (o.name === 'Magazine_low') { magAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion); if (magAxis.y < 0) magAxis.negate(); }
        if (layer) o.layers.set(layer);
        if (!o.isMesh) return;
        o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
        res.geometries.add(o.geometry);
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (!uses.has(m)) uses.set(m, []);
          // 这件的 UV 和顶点（贴图处理要知道每个部件在贴图上占哪几块：渗掉岛缝里的白边、把网纹拨片压平、找防滑槽的槽壁）
          // 法线（nrm）和这件在模型里的缩放（unit）：按几何找棱时用——分得清硬棱和顺滑的圆弧，带宽按厘米算
          const uv = o.geometry.attributes.uv, pa = o.geometry.attributes.position, na = o.geometry.attributes.normal;
          if (uv && pa) {
            const a = new Float32Array(uv.count * 2), pos = new Float32Array(pa.count * 3), nrm = na ? new Float32Array(na.count * 3) : null;
            for (let i = 0; i < uv.count; i++) { a[i * 2] = uv.getX(i); a[i * 2 + 1] = uv.getY(i); }
            for (let i = 0; i < pa.count; i++) { pos[i * 3] = pa.getX(i); pos[i * 3 + 1] = pa.getY(i); pos[i * 3 + 2] = pa.getZ(i); }
            if (nrm) for (let i = 0; i < na.count; i++) { nrm[i * 3] = na.getX(i); nrm[i * 3 + 1] = na.getY(i); nrm[i * 3 + 2] = na.getZ(i); }
            const unit = rel.multiplyMatrices(toScene, o.matrixWorld).getMaxScaleOnAxis() || 1;
            uses.get(m).push({ name: `${o.name}|${o.parent?.name || ''}`, uv: a, pos, nrm, unit, index: o.geometry.index?.array || null });
          }
        }
      });
      for (const m of uses.keys()) res.materials.add(m);
      const dressOne = (m, parts) => {
        m.side = THREE.FrontSide; m.envMapIntensity = 1.15;
        if (K.tint[m.name]) m.color.setScalar(K.tint[m.name]);
        // 整套贴图处理（抹字、重新上色、放大锐化、细节）；做不了（测试环境、贴图不全）就只抹字，深色靠上面的颜色乘数
        if (!dresser.dress(m, K.scrub[m.name], parts)) scrubMarkings(m, K.scrub[m.name]);
        for (const v of Object.values(m)) if (v?.isTexture) { res.textures.add(v); v.anisotropy = Math.max(v.anisotropy, 8); }
      };
      const finishSkin = () => {
        // 瞄具的荧光点：等材质处理完再加（不进上面那一遍贴图处理）
        const dots = addSightDots(scene, K.dots);
        for (const m of dots.meshes) if (layer) m.layers.set(layer);
        for (const g of dots.geometries) res.geometries.add(g); for (const m of dots.materials) res.materials.add(m);
        if (layer) holder.layers.set(layer);
        pBody.add(holder);
        for (const o of [...pBody.children]) if (o !== holder && o !== flash && o !== pSlide && o !== pMag) o.visible = false; // 套筒座、扳机
        pSlide.visible = false; pMag.visible = false;
        const f = pistolSkinFit(K);
        Object.assign(fit, { muzzle: f.muzzle, eject: f.eject, sightY: f.sightY, slideTravel: f.slideTravel });
        pPivot.set(...f.pivot);
        flash.position.set(fit.muzzle[0], fit.muzzle[1], fit.muzzle[2] - 0.03);
        dresser.seal();
        skin = { holder, slides, mags, hammer, magAxis, res, dresser };
      };
      if (sliced && typeof document !== 'undefined') {
        const job = { res, dresser, failed: false }; pending = job;
        const step = (f) => () => { if (pending !== job || job.failed) return; try { f(); } catch (e) { job.failed = true; pending = null; freeSkin(job); console.warn('[零点突围] 手枪贴图处理出错，继续用简化模型', e); } };
        for (const [m, parts] of uses) later.add(step(() => dressOne(m, parts)));
        later.add(step(() => { pending = null; finishSkin(); }));
        return true;
      }
      for (const [m, parts] of uses) dressOne(m, parts);
      finishSkin();
      return true;
    },
    get skinned() { return !!skin; },
    /** 翻越时把枪放低（0–1） */
    setLowered(k) { S.lowered = clamp01(k); },
    dispose() {
      if (typeof removeEventListener === 'function') { removeEventListener('keydown', onKey); removeEventListener('wheel', onWheel); }
      feel.dispose(); for (const r of [pistolRoot, knifeRoot]) r.removeFromParent(); rifleView?.dispose(); rifleView = null; smg.dispose(); gl.dispose();
      for (const g of [pg.frame, pg.slide, pg.dark, pg.mag, pg.trigger, pg.dots, kg.blade, kg.fuller, kg.handle, kg.guard, ...Object.values(ag)]) g.dispose();
      M.flash.map?.dispose?.(); for (const m of [...Object.values(M), ...Object.values(AM)]) m.dispose(); KM.dispose();
      later.stop();
      if (skin) { freeSkin(skin); skin = null; }
      if (pending) { freeSkin(pending); pending = null; }
      btn?.remove();
    },
  };
  wireShotgun(proxy, sg, { cur: () => S.cur, switching: () => !!S.phase, select, repaint: paintBtn, own: sgOwn });
  return proxy;
}

export const ARSENAL_CSS = `
/* 「切枪」键：换弹键左上方 */
.t-swap { width: 54px; height: 54px; right: calc(246px + var(--sar)); bottom: calc(120px + var(--sab)); border-color: #9fc4e8; color: #cfe4f7; }
/* 拿着刀：不显示弹药数 */
.jm-knife .h-ammo-n, .jm-knife .h-ammo-r, .jm-knife .h-pips { visibility: hidden; }
`;
