// 几猫的调色（src/jimao/grade.js）：预设、混合权重、色调曲线、各档位做什么，以及一帧里各遍画到哪儿。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTuning } from '../src/jimao/tuning.js';
import { GRADE_PRESETS, GRADE_TIERS, presetWeights, blendPreset, toneCurve, applyCurve, gradeFeatures, createGrade } from '../src/jimao/grade.js';

const srgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('三套预设是冻结的纯数据，字段一致；三元组都是 RGB 三个数', () => {
  const names = Object.keys(GRADE_PRESETS), keys = Object.keys(GRADE_PRESETS.siegeIn).sort();
  assert.deepEqual(names, ['siegeIn', 'siegeOut', 'zeroDay']);
  assert.ok(Object.isFrozen(GRADE_PRESETS) && Object.isFrozen(GRADE_TIERS));
  for (const n of names) {
    const p = GRADE_PRESETS[n];
    assert.ok(Object.isFrozen(p), n); assert.deepEqual(Object.keys(p).sort(), keys, n);
    for (const k of ['lift', 'gamma', 'gain', 'shadowTint', 'highTint']) { assert.equal(p[k].length, 3, `${n}.${k}`); assert.ok(Object.isFrozen(p[k])); }
    // 黑位抬起来（不死黑），整体去一点色，有颗粒
    assert.ok(Math.min(...p.lift) > 0 && p.sat < 1 && p.grain > 0, n);
  }
  // 夜里暗部冷（蓝多于红），零点突围的白天亮部暖（红多于蓝）
  for (const n of ['siegeIn', 'siegeOut']) assert.ok(GRADE_PRESETS[n].lift[2] > GRADE_PRESETS[n].lift[0] && GRADE_PRESETS[n].shadowTint[2] > 0, n);
  assert.ok(GRADE_PRESETS.zeroDay.gain[0] > GRADE_PRESETS.zeroDay.gain[2] && GRADE_PRESETS.zeroDay.highTint[0] > 0);
});

test('预设权重：停电室内 / 楼顶直升机 / 白天，加起来是 1，楼顶（open 0.7）已经全是室外那套', () => {
  for (const [night, open] of [[0, 0], [1, 0], [1, 0.7], [1, 1], [0.4, 0.3], [0.5, 0.35]]) {
    const w = presetWeights(night, open);
    assert.ok(near(w.siegeIn + w.siegeOut + w.zeroDay, 1), `${night},${open}`);
  }
  assert.deepEqual(presetWeights(1, 0), { siegeIn: 1, siegeOut: 0, zeroDay: 0 });
  assert.deepEqual(presetWeights(1, 0.7), { siegeIn: 0, siegeOut: 1, zeroDay: 0 });
  assert.deepEqual(presetWeights(0, 1), { siegeIn: 0, siegeOut: 0, zeroDay: 1 });
  // 进出楼顶是平滑的：open 从 0 到 0.7 室外权重单调变大
  let last = -1; for (let o = 0; o <= 0.7001; o += 0.05) { const w = presetWeights(1, o).siegeOut; assert.ok(w >= last); last = w; }
});

test('混合预设：权重全给一套就是那一套，各一半就是中间值', () => {
  const a = blendPreset({ siegeIn: 1 }), b = blendPreset({ siegeIn: 0.5, zeroDay: 0.5 });
  for (const k of Object.keys(GRADE_PRESETS.siegeIn)) {
    const x = GRADE_PRESETS.siegeIn[k], y = GRADE_PRESETS.zeroDay[k];
    if (Array.isArray(x)) for (let i = 0; i < 3; i++) { assert.ok(near(a[k][i], x[i]), k); assert.ok(near(b[k][i], (x[i] + y[i]) / 2), k); }
    else { assert.ok(near(a[k], x), k); assert.ok(near(b[k], (x + y) / 2), k); }
  }
});

test('色调曲线：中灰落在 midOut、白点落在 1、单调；暗部有脚但加上 lift 不压成纯黑（比 ACES 多留层次）', () => {
  // ACES（three 的拟合，灰色近似）在同样的曝光下 0.003 的线性亮度只剩 1/255
  const rrt = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081), aces = (x) => rrt(x * 1.12 / 0.6);
  for (const n of Object.keys(GRADE_PRESETS)) {
    const p = GRADE_PRESETS[n], c = toneCurve(p);
    assert.ok(near(applyCurve(c, 0.18), p.midOut, 1e-9), n);
    assert.ok(near(applyCurve(c, p.hdrMax), 1, 1e-9), n);
    let prev = -1; for (let x = 0; x <= p.hdrMax; x += 0.01) { const y = applyCurve(c, x); assert.ok(y >= prev, `${n} @${x}`); prev = y; }
    // 曲线本身在暗部不比 ACES 压得狠；再加上 lift，0.003 的线性亮度至少还有 3.5/255（ACES 只剩 1/255），黑场不是 0
    for (const x of [0.003, 0.01, 0.03]) assert.ok(srgb(applyCurve(c, x * 1.12)) >= srgb(Math.max(0, aces(x))), `${n} @${x}`);
    const enc = srgb(applyCurve(c, 0.003 * 1.12)), lifted = Math.min(...p.lift.map((l, i) => p.gain[i] * enc + l * (1 - enc)));
    assert.ok(lifted * 255 > 3.5, `${n} ${lifted * 255}`);
  }
});

test('各档位：低档只有一遍全屏调色（不泛光、不遮蔽）；均衡开泛光；精细半分辨率遮蔽；极致全分辨率；关「光影特效」都不做', () => {
  const f = (tier, o) => gradeFeatures({ tier }, o);
  assert.deepEqual([f('low').bloom, f('low').ao], [0, 0]);
  assert.deepEqual([f('balanced').bloom, f('balanced').ao], [3, 0]);
  assert.deepEqual([f('high').bloom, f('high').ao], [4, 0.5]);
  assert.deepEqual([f('ultra').bloom, f('ultra').ao], [5, 1]);
  assert.deepEqual([f('ultra', { fx: false }).bloom, f('ultra', { fx: false }).ao], [0, 0]);
  assert.deepEqual([f('low', { fx: true }).bloom, f('low', { fx: true }).ao], [3, 0], '手动开光影特效：低档也加泛光，遮蔽还是跟档位');
  // 渲染分辨率低于屏幕时锐化加强，有上限
  assert.ok(f('low', { scale: 0.85 }).sharpen > f('low').sharpen);
  assert.ok(f('low', { scale: 0.2 }).sharpen <= 0.2);
  assert.deepEqual(f('nope'), f('low'));
});

function fakeRenderer() {
  const calls = [];
  let target = null;
  const r = {
    calls, autoClear: true, toneMappingExposure: 1.12, pixelRatio: 1,
    getDrawingBufferSize: (v) => v.set(1280, 800), getPixelRatio: () => r.pixelRatio, getClearColor: (c) => c.set(0), getClearAlpha: () => 1,
    setClearColor() {}, clear() {}, setRenderTarget(t) { target = t; }, getRenderTarget: () => target,
    render(mesh) { calls.push(`${mesh.material?.name || mesh.material?.fragmentShader?.match(/tSrc|tDepth|tDiffuse/)?.[0] || '?'}>${target ? target.texture.name || 'rt' : 'screen'}`); },
  };
  return r;
}

test('一帧：低档只有一遍调色上屏；精细档世界画完算遮蔽（两遍半分辨率），枪画完以后泛光 4 级下采样 + 3 级上采样再调色上屏', () => {
  const renderer = fakeRenderer(), post = { damage: 0 };
  let tier = 'low', mood = { night: 1, open: 0 };
  const camera = new THREE.PerspectiveCamera();
  const g = createGrade(renderer, post, { quality: () => ({ tier }), mood: () => mood, camera });
  g.begin(); assert.equal(renderer.getRenderTarget(), g.target);
  g.world();
  assert.equal(g.end(1), true);
  assert.deepEqual(renderer.calls, ['jimao-grade>screen']);
  assert.deepEqual([g.info().bloom, g.info().ao, g.info().depth], [0, 0, false]);
  // 预设：停电室内
  assert.ok(near(g.info().preset.sat, GRADE_PRESETS.siegeIn.sat));

  tier = 'high'; renderer.calls.length = 0;
  g.begin();
  assert.equal(g.info().depth, true, '要算遮蔽：离屏图带深度图');
  assert.ok(g.target.depthTexture instanceof THREE.DepthTexture);
  assert.deepEqual([g.target.width, g.target.height], [1280, 800]);
  g.world();
  assert.equal(renderer.getRenderTarget(), g.target, '遮蔽算完把目标交回离屏图（接着画枪）');
  assert.equal(g.end(1.1), true);
  const c = renderer.calls;
  assert.deepEqual(c.slice(0, 2), ['tDepth>jimao-ao-raw', 'tDiffuse>jimao-ao']);
  assert.deepEqual(c.slice(2), ['tSrc>jimao-bloom-0', 'tSrc>jimao-bloom-1', 'tSrc>jimao-bloom-2', 'tSrc>jimao-bloom-3',
    'tSrc>jimao-bloom-2', 'tSrc>jimao-bloom-1', 'tSrc>jimao-bloom-0', 'jimao-grade>screen']);
  assert.equal(renderer.autoClear, true, '上采样累加时关掉的自动清屏要还回去');

  // 进楼顶：预设往室外那套平滑靠，不是一下子跳过去
  mood = { night: 1, open: 0.7 };
  g.begin(); g.end(1.2);
  const sat = g.info().preset.sat;
  assert.ok(sat < GRADE_PRESETS.siegeIn.sat && sat > GRADE_PRESETS.siegeOut.sat, String(sat));
  for (let t = 1.3; t < 6; t += 0.1) { g.begin(); g.end(t); }
  assert.ok(near(g.info().preset.sat, GRADE_PRESETS.siegeOut.sat, 1e-3));

  // 关「光影特效」：深度图、泛光都放掉
  g.setFx(false); g.begin();
  assert.deepEqual([g.info().bloom, g.info().ao, g.info().depth], [0, 0, false]);
  // 世界没画进离屏图（某条后处理直接上了屏）：不调色，不拿旧图盖住屏幕
  renderer.setRenderTarget(null); assert.equal(g.end(7), false); assert.equal(g.misses, 1);
  g.dispose();
});

test('性能微调的「光影特效」：均衡档默认算开着（调色里有泛光）；关掉 / 打开都传给调色', () => {
  const seen = [], grade = { setSamples() {}, setFx(v) { seen.push(v); } }, store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const app = { quality: { tier: 'balanced', hdr: false, maxFps: 45 }, customizeQuality() {} };
  const tuning = createTuning({ app, ui: null, grade, flow: null, storage });
  tuning.apply();
  assert.equal(tuning.current().fx, true);
  assert.deepEqual(seen, [null], '没调过：跟档位');
  app.quality = { tier: 'low', hdr: false }; assert.equal(tuning.current().fx, false);
  store.set('zerohour.tuning.v1', JSON.stringify({ fx: false }));
  const off = createTuning({ app, ui: null, grade, flow: null, storage }); off.apply();
  assert.equal(seen.at(-1), false);
});
