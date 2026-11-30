// S12 泵动霰弹枪的外形和表面（shotgun.js 只管开火、拉泵、装弹、摆位；这里管它长什么样）。
// 没有授权合适的贴图模型，所以和 G40 榴弹枪一样手搭：几何工具（放样、车削、挤出、按棱角算磨损）、胡桃木和烤蓝钢两套贴图都是 launcher-skin.js 的，
// 枪托连握把也照 G40 那一块木料的尺寸来（步枪上搬来的右手握的就是这个握把、同一个位置）——只是前面换成霰弹枪的样子：
//   方正的长机匣（顶上一条防反光的棱、左侧两根销、右侧抛壳窗和枪机）、细长的枪管压在弹仓管上面（前头一道箍把两根管子箍在一起）、
//   弹仓管上套着带横棱的木护木（泵：往后一拉一推，两根连杆带着枪机走）、枪口上一粒黄铜准星、机匣底下的装弹口。
// 坐标和别的枪一样：前 −z、上 +y、右 +x，握把在步枪握把的位置。没有 document（测试环境）时不做贴图，几何照常生成。
import * as THREE from 'three';
import { pw, loft, lathe, extrude, stripShape, curve2, plain, finish, merge, rounded, G40, createG40Materials } from './launcher-skin.js';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const sstep = (a, b, x) => smooth((x - a) / (b - a));
const spow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);

/**
 * 尺寸（米）。recv：机匣前后、顶、半宽、底；barrel / tube：枪管和弹仓管的轴线高度、半径、前端；
 * pump：护木平时的前后位置、往后拉多远（travel）、半宽、底；bead：准星的位置；sightY：开镜时眼睛的高度（准星顶和机匣顶上那条棱连成的线）；
 * port：右侧抛壳窗；load：底下装弹口的前后
 */
export const S12 = Object.freeze({
  recvZ: Object.freeze([-0.088, 0.0925]), recvTop: 0.027, recvHalf: 0.0198, recvBottom: -0.05,
  barrelY: 0.009, barrelR: 0.0115, boreR: 0.0092, muzzleZ: -0.55,
  tubeY: -0.0155, tubeR: 0.0125, tubeZ: -0.505,
  pumpZ: Object.freeze([-0.345, -0.175]), travel: 0.07, pumpHalf: 0.0238, pumpBottom: -0.0435, pumpTop: 0.004,
  beadZ: -0.538, beadY: 0.0262, sightY: 0.0285,
  port: Object.freeze({ z: Object.freeze([-0.068, -0.012]), y: Object.freeze([0.0005, 0.019]) }), loadZ: Object.freeze([-0.08, -0.012]),
  shell: Object.freeze({ len: 0.058, r: 0.0101, base: 0.013 }),
});
const STOCK_BOX = [[0.052, 0.3], [0.092, 0.3], [0.1, 0.55], [0.14, 0.78]];
const recvBottom = (z) => pw([[0.05, S12.recvBottom], [0.094, -0.012]], z);

// 枪托、握把的截面：和 G40 一样（launcher-skin.js 的 stockRing / gripRing；那边没导出，尺寸表是导出的）
function stockRing(z, k = 1, zOut = z, N = 24) {
  const under = z < 0.0925, yt = pw(G40.stockTop, under ? 0.0925 : z), lid = under ? pw(G40.stockTop, z) : Infinity, yb = pw(G40.stockBottom, z), w = pw(G40.stockHalf, z) * k, p = pw(STOCK_BOX, z), yc = (yt + yb) / 2, h = (yt - yb) / 2 * k, comb = sstep(0.0925, 0.13, z), out = [];
  for (let j = 0; j < N; j++) { const a = -Math.PI / 2 + j / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); out.push([w * spow(c, p) * (1 - 0.5 * comb * Math.max(0, s) ** 1.3), Math.min(lid, yc + h * spow(s, 0.72)), zOut]); }
  return out;
}
function gripRing(s, k = 1, N = 16) {
  const sl = G40.gripSlant, cy = G40.gripTop[0] - s * Math.cos(sl), cz = G40.gripTop[1] + s * Math.sin(sl), t = s / G40.gripLen;
  const a = pw([[0, 0.0192], [0.18, 0.0155], [0.5, 0.015], [0.8, 0.015], [1, 0.0155]], t) * k, b = pw([[0, 0.0235], [0.18, 0.0215], [0.5, 0.021], [0.8, 0.021], [1, 0.0216]], t) * k, out = [];
  for (let j = 0; j < N; j++) { const g = Math.PI / 2 + j / N * Math.PI * 2, X = a * spow(Math.cos(g), 0.8), F = b * spow(Math.sin(g), 0.8); out.push([X, cy + F * Math.sin(sl), cz + F * Math.cos(sl)]); }
  return out;
}
/** 机匣的截面：两侧是平的，顶上两条棱倒圆、中间略鼓，底下两条棱小倒角；尾部（z > 0.05）底面往上斜（木头从斜口里接出来）、顶面往下收到枪托的高度 */
export function recvRing(z, inset = 0, zOut = z) {
  const w = S12.recvHalf - inset, top = S12.recvTop - inset - 0.0045 * sstep(0.066, 0.0925, z), yb = recvBottom(z) + inset, r = 0.0075, c = 0.0016, half = [[0, top]];
  for (let k = 1; k <= 5; k++) { const f = k * Math.PI / 10; half.push([w - r + r * Math.sin(f), top - r + r * Math.cos(f) + 0.0006 * (1 - k / 5)]); }
  half.push([w, top - r - 0.0006], [w, Math.max(yb + c + 0.001, -0.02)], [w, yb + c], [w - c, yb], [0, yb]);
  const ring = half.map((p) => [p[0], p[1], zOut]); for (let i = half.length - 2; i >= 1; i--) ring.push([-half[i][0], half[i][1], zOut]);
  return ring;
}
/** 护木（泵）的截面：包着弹仓管的一个 U 形，两侧靠上各一道指槽，前后隔 12 毫米一道横棱（z 是相对护木后端的位置，len 护木长） */
export function pumpRing(z, len) {
  const t = z / len, ends = sstep(0, 0.07, t) * (1 - sstep(0.93, 1, t)), rib = ends * 0.0011 * (0.5 + 0.5 * Math.cos(z / 0.012 * Math.PI * 2));
  const hw = (S12.pumpHalf - 0.0022 * (1 - ends)) - rib, yb = S12.pumpBottom + 0.002 * (1 - ends) + rib, yt = S12.pumpTop, ys = yt - 0.016, half = [[hw * 0.6, yt]];
  for (const d of [0.0012, 0.005, 0.009, 0.013, 0.016]) half.push([hw - 0.0022 * ends * Math.exp(-(((d - 0.009) / 0.0038) ** 2)), yt - d]);
  for (let k = 1; k <= 5; k++) { const f = k * Math.PI / 12; half.push([hw * Math.pow(Math.cos(f), 0.7), ys - (ys - yb) * Math.pow(Math.sin(f), 0.7)]); }
  half.push([0, yb]);
  const ring = half.map((p) => [p[0], p[1], -z]); for (let i = half.length - 2; i >= 0; i--) ring.push([-half[i][0], half[i][1], -z]);
  return ring;
}
const arc = (cx, cy, r, a0, a1, n) => { const out = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } return out; };
const shapeOf = (pts) => new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));

/**
 * 搭 S12 的全部几何。返回 { body: { steel, dark, wood, rubber, ink, brass }, pump: { wood, dark }（相对护木平时的位置，整组往后挪就是拉泵）,
 *   bolt（抛壳窗里的枪机：跟着泵往后走）, shell: { hull, brass }（一发霰弹：弹底在 z = 0、弹头朝 −z）, triangles }
 */
export function buildS12() {
  const TS = 0.12, TSV = 0.06, TWU = 0.3, TWV = 0.15, GRAIN = { slope: G40.grainSlope, bend: G40.grainBend }, GRAIN_FORE = { slope: 0, shift: [0.37, 0.53] };
  const B = { steel: [], dark: [], wood: [], rubber: [], ink: [], brass: [] }, Pm = { wood: [], dark: [] };
  const at = (g, x = 0, y = 0, z = 0) => g.translate(x, y, z);
  const ink = (g, v) => { const n = g.attributes.position.count, c = new Float32Array(n * 3).fill(v); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.computeVertexNormals(); return g; };
  const pinX = (y, z, r, len, segs = 10) => at(lathe([[-len / 2, 0], [-len / 2, r - 0.0006], [-len / 2 + 0.0006, r], [len / 2 - 0.0006, r], [len / 2, r - 0.0006], [len / 2, 0]], { segs, tileU: TS, refine: 0 }).rotateY(Math.PI / 2), 0, y, z);
  const [RZ0, RZ1] = S12.recvZ, W = S12.recvHalf;

  // ---- 机匣：磨损落在顶上两条棱、前端那一圈口和尾部；抛壳窗、装弹口周围发暗
  const wearRecv = (x, y, z) => [sstep(S12.recvTop - 0.01, S12.recvTop, y) * 0.12 + sstep(RZ0 + 0.008, RZ0, z) * 0.2 + sstep(0.08, 0.0925, z) * 0.12, sstep(-0.044, -0.05, y) * (z < -0.008 ? 0.35 : 0.1)];
  const rz = [RZ0, RZ0 + 0.0012, RZ0 + 0.006, -0.05, -0.012, 0.02, 0.05, 0.058, 0.066, 0.074, 0.082, 0.088, RZ1];
  B.steel.push(finish(loft([recvRing(RZ0, 0.0012), ...rz.slice(1).map((z) => recvRing(z))], { tileU: TS, tileV: TSV, capStart: true, capEnd: true, vRef: 1 }), { crease: 36, edge: 0.55, extra: wearRecv }));
  // 顶上的瞄准棱：一条矮的平台，从机匣前沿到尾部，开镜时眼睛顺着它找准星
  B.steel.push(finish(at(extrude(shapeOf([[-0.0042, -0.058], [0.0042, -0.058], [0.0042, 0.086], [0.003, 0.0885], [-0.003, 0.0885], [-0.0042, 0.086]]), 0.0014, { bevel: 0.0005, plane: 'top', tile: TSV, tileV: TS }), 0, S12.recvTop - 0.0003, 0), { edge: 0.6, extra: () => [0.1, 0] }));
  // 左右两侧各两根销（扳机组的固定销）
  for (const [y, z] of [[-0.028, 0.012], [-0.022, 0.05]]) B.steel.push(finish(pinX(y, z, 0.0026, W * 2 + 0.0012), { crease: 30, edge: 0.45 }));
  // 机匣前端：枪管座的一圈加厚（枪管从这里拧进去）和弹仓管的管座
  B.steel.push(finish(at(lathe([[-0.012, S12.barrelR + 0.0035], [0.004, S12.barrelR + 0.0035], [0.004, 0]], { segs: 20, tileU: TS, tileV: TSV, refine: 0 }), 0, S12.barrelY, RZ0), { edge: 0.6 }));
  // 抛壳窗（右侧）：一块凹进去的黑，前面露着枪机；装弹口（底下）一样是一块黑
  { const P = S12.port, g = new THREE.PlaneGeometry(P.z[1] - P.z[0], P.y[1] - P.y[0]).toNonIndexed(); g.rotateY(Math.PI / 2); B.ink.push(ink(at(g, W + 0.00025, (P.y[0] + P.y[1]) / 2, (P.z[0] + P.z[1]) / 2), 0.006)); }
  { const g = new THREE.PlaneGeometry(0.021, S12.loadZ[1] - S12.loadZ[0]).toNonIndexed(); g.rotateX(Math.PI / 2); B.ink.push(ink(at(g, 0, S12.recvBottom - 0.0002, (S12.loadZ[0] + S12.loadZ[1]) / 2), 0.008)); }
  // 抛壳窗的边框：一圈略高出机匣的薄框（看得出是一个开口，不是贴上去的黑方块）
  { const P = S12.port, o = rounded([[P.z[0] - 0.002, P.y[0] - 0.002], [P.z[1] + 0.002, P.y[0] - 0.002], [P.z[1] + 0.002, P.y[1] + 0.002], [P.z[0] - 0.002, P.y[1] + 0.002]], 0.002), s = shapeOf(o);
    s.holes.push(new THREE.Path(rounded([[P.z[0], P.y[0]], [P.z[1], P.y[0]], [P.z[1], P.y[1]], [P.z[0], P.y[1]]], 0.0015).map((p) => new THREE.Vector2(p[0], p[1]))));
    B.steel.push(finish(at(extrude(s, 0.001, { bevel: 0.0003, tile: TS, tileV: TSV }), W, 0, 0), { edge: 0.7 })); }
  // 扳机护圈、扳机（位置和 G40 一样：右手食指就在这儿）
  const guard = curve2([[-0.006, -0.048], [-0.0065, -0.063], [0.002, -0.0775], [0.016, -0.0812], [0.044, -0.0812], [0.066, -0.0812]], 20);
  B.steel.push(finish(extrude(stripShape(guard, 0.0034), 0.0128, { bevel: 0.0008, tile: TS, tileV: TSV }), { crease: 50, edge: 0.5 }));
  const trig = curve2([[0.041, -0.048], [0.0398, -0.056], [0.0366, -0.0642], [0.031, -0.071]], 9);
  B.dark.push(finish(extrude(stripShape(trig, (t) => 0.0058 - 0.0018 * t), 0.0074, { bevel: 0.0007, tile: TS, tileV: TSV }), { crease: 50, edge: 0.5 }));

  // ---- 枪管、弹仓管、箍、准星
  const R = S12.barrelR, MZ = S12.muzzleZ, RT = S12.tubeR;
  const wearBarrel = (x, y, z) => { const r = Math.hypot(x, y - S12.barrelY); return [sstep(MZ + 0.03, MZ + 0.002, z) * 0.4 + sstep(0.6, 0.98, (y - S12.barrelY) / (r || 1)) * 0.1, (z < MZ + 0.0006 && r < R - 0.0015 ? 0.6 : 0) + sstep(MZ + 0.025, MZ + 0.003, z) * 0.1]; };
  B.steel.push(finish(at(lathe([[RZ0 + 0.004, R + 0.0012], [RZ0 - 0.03, R + 0.0012], [RZ0 - 0.036, R], [MZ + 0.004, R], [MZ + 0.0012, R - 0.0005], [MZ, R - 0.002], [MZ, S12.boreR + 0.0008], [MZ + 0.0015, S12.boreR], [MZ + 0.012, S12.boreR]], { segs: 20, tileU: TS, tileV: TSV }), 0, S12.barrelY, 0), { edge: 0.5, extra: wearBarrel }));
  B.ink.push(ink(at(new THREE.CircleGeometry(S12.boreR, 14).toNonIndexed().rotateY(Math.PI), 0, S12.barrelY, MZ + 0.011), 0.004)); // 膛口里面一片黑
  const TZ = S12.tubeZ;
  B.steel.push(finish(at(lathe([[RZ0 + 0.004, RT], [TZ + 0.014, RT], [TZ + 0.0125, RT + 0.0014], [TZ + 0.002, RT + 0.0014], [TZ, RT - 0.0012], [TZ, 0.004], [TZ + 0.0012, 0.0034], [TZ + 0.0012, 0]], { segs: 20, tileU: TS, tileV: TSV }), 0, S12.tubeY, 0),
    { edge: 0.5, extra: (x, y, z) => [sstep(TZ + 0.016, TZ + 0.002, z) * 0.35, 0] }));
  // 箍：一块把枪管和弹仓管箍在一起的扁环（从前面看是一个竖着的跑道形，中间两个孔）
  { const o = [...arc(0, S12.barrelY, R + 0.0034, 0, Math.PI, 10), ...arc(0, S12.tubeY, RT + 0.0034, Math.PI, Math.PI * 2, 10)], s = shapeOf(o);
    for (const [cy, r] of [[S12.barrelY, R - 0.0002], [S12.tubeY, RT - 0.0002]]) s.holes.push(new THREE.Path(arc(0, cy, r, 0, Math.PI * 2, 16).reverse().map((p) => new THREE.Vector2(p[0], p[1]))));
    B.dark.push(finish(at(extrude(s, 0.011, { bevel: 0.0007, plane: 'back', tile: TS, tileV: TSV }), 0, 0, TZ + 0.035), { edge: 0.6 })); }
  // 准星：枪口上一个小座、一粒黄铜珠
  B.dark.push(finish(at(extrude(shapeOf([[-0.0032, S12.barrelY + R - 0.0015], [0.0032, S12.barrelY + R - 0.0015], [0.0022, S12.beadY - 0.0012], [-0.0022, S12.beadY - 0.0012]]), 0.012, { bevel: 0.0005, plane: 'back', tile: TS, tileV: TSV }), 0, 0, S12.beadZ), { edge: 0.6 }));
  B.brass.push(finish(at(plain(new THREE.SphereGeometry(0.0024, 10, 8), 0.3, 0.3), 0, S12.beadY, S12.beadZ), { crease: 80, edge: 0.2, occl: 0 }));
  // 背带环：弹仓管盖下面、托腹上各一个
  const swivel = (y, z, lean) => [at(lathe([[0, 0.0034], [-0.0045, 0.003], [-0.0052, 0.0022], [-0.0052, 0]], { segs: 10, tileU: TS, refine: 0 }).rotateX(-Math.PI / 2), 0, y, z),
    at(plain(new THREE.TorusGeometry(0.0078, 0.0013, 5, 12), 2, 1).scale(1.35, 1, 1).rotateX(lean), 0, y - 0.0052 - 0.0074 * Math.cos(lean), z - 0.0074 * Math.sin(lean))];
  for (const g of [...swivel(pw(G40.stockBottom, 0.248) + 0.001, 0.248, -0.5), ...swivel(S12.tubeY - RT + 0.0008, TZ + 0.008, 0.4)]) B.dark.push(finish(g, { crease: 50, edge: 0.35 }));

  // ---- 枪托、握把（一整块胡桃木，和 G40 同一个尺寸）、橡胶托底
  const wearStock = (x, y, z, nx, ny) => {
    const top = pw(G40.stockTop, z), bot = pw(G40.stockBottom, z), nearButt = sstep(0.262, 0.29, z);
    const steel = z < 0.0925 ? 1 - sstep(0.001, 0.008, recvBottom(z) - y) : (1 - sstep(0.094, 0.104, z)) * sstep(-0.03, -0.014, y);
    return [nearButt * (0.3 + sstep(top - 0.012, top, y) * 0.3 + sstep(bot + 0.014, bot, y) * 0.35), steel * 0.6 + sstep(0.15, 0.105, z) * sstep(-0.075, -0.04, y) * 0.3 + 4 * nx * nx * ny * ny * 0.32];
  };
  const stockZ = [0.052, 0.066, 0.08, 0.092, 0.0925, 0.1, 0.11, 0.114, 0.118, 0.125, 0.14, 0.16, 0.19, 0.22, 0.25, 0.275, 0.292];
  B.wood.push(finish(loft(stockZ.map((z) => stockRing(z)), { tileU: TWU, tileV: TWV, capStart: true, grain: GRAIN }), { crease: 75, edge: 0, extra: wearStock }));
  const gs = [-0.014, 0, 0.012, 0.024, 0.04, 0.058, 0.076, 0.094, 0.11];
  B.wood.push(finish(loft([...gs.map((s) => gripRing(s)), gripRing(0.117, 0.94), gripRing(G40.gripLen, 0.78)], { tileU: TWU, tileV: TWV, capStart: true, capEnd: true, grain: GRAIN }),
    { crease: 75, edge: 0.12, extra: (x, y, z, nx) => [sstep(-0.15, -0.16, y) * 0.3, 0.16 + sstep(-0.075, -0.055, y) * 0.2 + 4 * nx * nx * (1 - nx * nx) * 0.25] }));
  B.rubber.push(finish(loft([stockRing(G40.buttZ, 1.004), stockRing(G40.buttZ, 1.004, 0.3035), stockRing(G40.buttZ, 0.975, 0.305), stockRing(G40.buttZ, 0.93, G40.padZ)], { tileU: 0.06, tileV: 0.06, swapUV: true, capEnd: true }), { crease: 50, edge: 0, occl: 0 }));
  for (const y of [-0.062, -0.103]) B.ink.push(ink(at(new THREE.CircleGeometry(0.0032, 10).toNonIndexed(), 0, y, G40.padZ + 0.0002), 0.012));

  // ---- 泵：木护木（原点在护木后端、轴线上；整组往后挪 travel 就是拉到底）和两根连杆
  const [PZ0, PZ1] = S12.pumpZ, PL = PZ1 - PZ0, pz = []; for (let z = 0; z <= PL + 1e-9; z += 0.003) pz.push(Math.min(PL, z));
  const wearPump = (x, y, z, nx, ny, nz) => [sstep(S12.pumpTop - 0.004, S12.pumpTop, y) * 0.18 + (Math.abs(nz) > 0.7 ? 0 : 0.05), (y < -0.03 ? 0.12 : 0) + (Math.abs(nz) > 0.7 ? 0.4 : 0)];
  Pm.wood.push(finish(at(loft(pz.map((z) => pumpRing(z, PL)), { tileU: TWU, tileV: TWV, capStart: true, capEnd: true, grain: GRAIN_FORE }), 0, 0, PZ1), { crease: 50, edge: 0.3, extra: wearPump }));
  // 连杆：护木后端伸进机匣的两根扁钢（拉泵时露出来的那一截更长）
  for (const sx of [-1, 1]) Pm.dark.push(finish(at(plain(new THREE.BoxGeometry(0.0022, 0.0075, 0.125), 8, 8), sx * (RT + 0.0016), S12.tubeY + 0.011, PZ1 + 0.06), { crease: 40, edge: 0.6 }));

  // ---- 枪机（抛壳窗里露出来的那一块亮钢：闭锁时堵着窗口，拉泵时跟着往后走，露出黑洞洞的膛）
  const P = S12.port, bolt = finish(at(plain(new THREE.BoxGeometry(0.006, P.y[1] - P.y[0] - 0.002, P.z[1] - P.z[0] - 0.002), 6, 6), W - 0.0024, (P.y[0] + P.y[1]) / 2, (P.z[0] + P.z[1]) / 2), { crease: 40, edge: 0.7 });

  // ---- 一发霰弹：黄铜弹底（底缘、底火）+ 红色塑料弹壳（前端收口压成一圈褶）
  const K = S12.shell;
  const brass = finish(lathe([[0, 0], [0, 0.0034], [-0.0005, 0.0038], [-0.0005, 0.0046], [0, 0.005], [0, K.r + 0.0008], [-0.0016, K.r + 0.0008], [-0.0022, K.r], [-K.base, K.r]], { segs: 16, tileU: 0.06, refine: 0 }), { edge: 0.5, occl: 0.6 });
  const hull = finish(lathe([[-K.base + 0.0002, K.r - 0.0001], [-K.len + 0.006, K.r - 0.0001], [-K.len + 0.002, K.r - 0.001], [-K.len, K.r - 0.0032], [-K.len + 0.0012, 0.003], [-K.len + 0.0018, 0]], { segs: 16, tileU: 0.06, refine: 0 }), { edge: 0.15, occl: 0.5 });

  const pack = (set) => { const out = {}; for (const [k, list] of Object.entries(set)) out[k] = list.length ? merge(list) : null; return out; };
  const body = pack(B), pump = pack(Pm);
  let triangles = (bolt.attributes.position.count + brass.attributes.position.count + hull.attributes.position.count) / 3;
  for (const g of [...Object.values(body), ...Object.values(pump)]) if (g) triangles += g.attributes.position.count / 3;
  return { body, pump, bolt, shell: { hull, brass }, triangles };
}

/**
 * S12 的材质：胡桃木、烤蓝钢、橡胶、黄铜和 G40 是同一套配方（createG40Materials：另起一份贴图，两把枪各管各的释放），另加红色的塑料弹壳。
 * 返回 { M: { steel, dark, wood, rubber, brass, ink, hull }, ready, dress(), dispose() }。defer：贴图等 dress() 再做
 */
export function createS12Materials({ size = 512, defer = false } = {}) {
  const base = createG40Materials({ size, defer });
  const hull = new THREE.MeshStandardMaterial({ color: 0x8a1c17, roughness: 0.5, metalness: 0.05 }); hull.envMapIntensity = 0.5; hull.name = 's12-hull';
  for (const [k, m] of Object.entries(base.M)) m.name = `s12-${k}`;
  return { M: { ...base.M, hull }, get ready() { return base.ready; }, get ms() { return base.ms; }, dress: () => base.dress(), dispose() { base.dispose(); hull.dispose(); } };
}
