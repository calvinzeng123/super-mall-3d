// 进游戏卡、爆内存那一轮的优化（2026-12）：雾外不画、着色器只按真用到的状态编、第一帧在加载画面后面画完、
// 开局直接停电、压缩坐标的包围球收紧、整图一次性扫描不给每层建索引。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { fogFar, cullToFog } from '../src/jimao/fog-cull.js';
import { drawablesFor, warmShaders, programsReady } from '../src/jimao/warm-shaders.js';
import { afterFrames } from '../src/runtime.js';
import { BatchSet, releaseNow } from '../src/render/batch.js';
import { configureMemory } from '../src/render/device.js';
import { buildPlayableLayout } from '../src/layout/playable.js';
import { buildNav, supported, supportedExact, withoutIndexes, INDEX_HOT, __indexed } from '../src/layout/nav.js';

test('雾外不画：远平面收到线性雾的尽头（加一点余量），没有雾、指数雾、雾比远平面还远时不动', () => {
  assert.equal(fogFar(null, 0.05, 12000), null);
  assert.equal(fogFar(new THREE.FogExp2(0, 0.01), 0.05, 12000), null);
  assert.equal(fogFar(new THREE.Fog(0, 900, 3000), 0.05, 2000), null, '雾比远平面还远');
  assert.ok(Math.abs(fogFar(new THREE.Fog(0, 5, 62), 0.05, 12000) - (62 * 1.08 + 2)) < 1e-9);
  assert.equal(fogFar(new THREE.Fog(0, 0, 1), 1, 12000), 4, '再近也不比近平面的 4 倍近');
});

test('雾外不画：画之前远平面收进来、天空球和星星缩进远平面以内，画完全部还原；天空球半径拿不到就不收', () => {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 12000);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(6000, 8, 6)), stars = new THREE.Points(new THREE.SphereGeometry(3000, 8, 6));
  const fog = new THREE.Fog(0, 5, 62), proj = camera.projectionMatrix.clone();
  const undo = cullToFog({ camera, fog, sky, stars });
  const far = 62 * 1.08 + 2;
  assert.ok(Math.abs(camera.far - far) < 1e-9);
  assert.ok(!camera.projectionMatrix.equals(proj), '投影矩阵跟着更新');
  for (const o of [sky, stars]) {
    o.geometry.computeBoundingSphere();
    assert.ok(o.geometry.boundingSphere.radius * o.scale.x <= far * 0.9 + 1e-6, '整个球在远平面以内');
  }
  undo();
  assert.equal(camera.far, 12000); assert.ok(camera.projectionMatrix.equals(proj));
  assert.equal(sky.scale.x, 1); assert.equal(stars.scale.x, 1);
  // 天空球没有顶点（数组已经释放、又没留包围球）：宁可不省，不能把天空裁掉
  const bare = new THREE.Mesh(new THREE.BufferGeometry());
  assert.equal(cullToFog({ camera, fog, sky: bare }), null); assert.equal(camera.far, 12000);
  const day = cullToFog({ camera, fog: new THREE.Fog(0, 900, 3000), sky });
  assert.ok(day && camera.far < 3300, '白天的雾三公里：远平面照样收到雾的尽头（还是比十二公里近）'); day(); assert.equal(camera.far, 12000);
});

/** 记下每一遍 compile 看到了什么的假渲染器 */
function fakeRenderer({ fail = false } = {}) {
  const calls = [];
  return {
    calls, target: 'prev', info: { programs: [1, 2, 3] },
    getRenderTarget() { return this.target; }, setRenderTarget(t) { this.target = t; },
    compile(subset, camera, scene) {
      const objects = []; subset.traverse((o) => objects.push(o));
      let ownLights = 0; subset.traverseVisible(() => ownLights++);
      calls.push({ camera, fog: scene.fog, objects, ownLights, target: this.target, lights: scene.children.filter((c) => c.isLight).map((l) => l.name), torch: scene.getObjectByName('torch').visible });
      if (fail) throw new Error('compile failed');
      return new Set(objects.map((o) => o.material));
    },
  };
}

test('预热着色器：世界那一遍只编世界图层的东西（藏着的也编）、带雾、绑着离屏图；枪那一遍只编枪那一层、不带雾；临时的灯编完拿走，一切还原', () => {
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0, 5, 62);
  const camera = new THREE.PerspectiveCamera(), viewCamera = new THREE.PerspectiveCamera(); viewCamera.layers.set(3);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); wall.name = 'wall';
  const enemy = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); enemy.visible = false; enemy.name = 'enemy';
  const gun = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); gun.layers.set(3); gun.name = 'gun';
  const torch = new THREE.SpotLight(); torch.name = 'torch'; torch.visible = false;
  scene.add(wall, enemy, gun, torch);
  const extra = new THREE.PointLight(); extra.name = 'extra'; let disposed = false; extra.dispose = () => { disposed = true; };
  const r = fakeRenderer(); let bound = 0;
  const out = warmShaders({ renderer: r, scene, camera, viewCamera, bind: () => { bound++; r.target = 'grade'; }, lights: [extra], show: [torch] });
  assert.equal(bound, 1); assert.equal(r.calls.length, 2);
  const [world, view] = r.calls;
  assert.deepEqual(world.objects.map((o) => o.name).sort(), ['enemy', 'wall'], '藏着的敌人也编（以后会出来）');
  assert.equal(world.camera, camera); assert.equal(world.fog, scene.fog); assert.equal(world.target, 'grade');
  assert.deepEqual(view.objects.map((o) => o.name), ['gun']); assert.equal(view.camera, viewCamera); assert.equal(view.fog, null, '枪那一遍不带雾');
  assert.equal(world.ownLights + view.ownLights, 0, '灯只从真场景收一遍（不会算两遍）');
  assert.ok(world.lights.includes('extra') && world.torch, '临时的灯、手电编的时候在');
  assert.equal(out.world, 2); assert.equal(out.view, 1); assert.equal(out.materials.size, 3); assert.equal(out.programs, 3);
  assert.equal(scene.fog?.far, 62, '雾还原'); assert.equal(torch.visible, false, '手电还原'); assert.equal(extra.parent, null); assert.ok(disposed, '临时的灯释放了');
  assert.equal(r.target, 'prev', '画布还原');
  // 编的时候出错：照样全部还原
  const bad = fakeRenderer({ fail: true });
  assert.throws(() => warmShaders({ renderer: bad, scene, camera, viewCamera, lights: [new THREE.PointLight()], show: [torch] }));
  assert.equal(scene.fog?.far, 62); assert.equal(torch.visible, false); assert.equal(scene.children.filter((c) => c.isPointLight).length, 0); assert.equal(bad.target, 'prev');
  assert.deepEqual(drawablesFor(scene, viewCamera.layers).map((o) => o.name), ['gun']);
});

test('等着色器编完：每隔一会儿不卡地问一次，全好了就放行；等太久也放行（剩下的第一帧再等）；没有程序的材质不等', async () => {
  const ready = new Map(), props = new Map(), mats = [{}, {}, {}];
  props.set(mats[0], { currentProgram: { isReady: () => ready.get(0) } });
  props.set(mats[1], { currentProgram: { isReady: () => ready.get(1) } });
  props.set(mats[2], {});
  const renderer = { properties: { get: (m) => props.get(m) } };
  let t = 0, polls = 0;
  const clock = { now: () => t, wait: (fn) => { polls++; t += 16; if (polls === 2) ready.set(0, true); if (polls === 3) ready.set(1, true); queueMicrotask(fn); } };
  const done = await programsReady(renderer, mats, { ...clock, timeout: 1000 });
  assert.deepEqual(done, { waitedMs: 48, pending: 0 }); assert.equal(polls, 3);
  // 一直没编完：到时间就放行
  ready.clear(); t = 0; polls = 0;
  const late = await programsReady(renderer, mats, { now: () => t, wait: (fn) => { t += 100; queueMicrotask(fn); }, timeout: 300 });
  assert.equal(late.pending, 2); assert.ok(late.waitedMs >= 300);
  // 浏览器不支持后台编译时 isReady() 一开始就是 true：马上放行，一次也不等
  const now = await programsReady({ properties: { get: () => ({ currentProgram: { isReady: () => true } }) } }, mats, { wait: () => assert.fail('不该等') });
  assert.equal(now.pending, 0);
});

test('揭开加载画面之前等页面画完几帧：数帧数放行；切到后台不画也最多等 wait 毫秒；没有 requestAnimationFrame 直接放行', async () => {
  const queue = [], raf = (fn) => queue.push(fn);
  let done = false; const p = afterFrames(3, 60000, raf).then(() => { done = true; });
  for (let i = 0; i < 2; i++) { queue.shift()(); await null; }
  assert.equal(done, false, '才两帧');
  queue.shift()(); await p; assert.equal(done, true);
  const t0 = Date.now(); await afterFrames(5, 30, () => {}); assert.ok(Date.now() - t0 >= 25, '一帧都不画：等到超时');
  await afterFrames(2, 1000, null);
});

test('加载过程中不画（app.hold），游戏的第一帧在加载画面后面画完再揭开；游戏里不画文字标注、不建漫游的拾取盒；开局直接停电', () => {
  const app = readFileSync('src/render/app.js', 'utf8'), run = readFileSync('src/jimao/run.js', 'utf8'), rt = readFileSync('src/runtime.js', 'utf8'), env = readFileSync('src/render/env.js', 'utf8');
  assert.match(app, /hold: game === 'jimao',/); assert.match(app, /if \(app\.hold\) \{ held = true; clock\.getDelta\(\); return; \}/);
  assert.match(app, /if \(game !== 'jimao'\) buildPicks\(ctx\);/);
  assert.match(rt, /app\.hold=false;await afterFrames\(2\);/);
  assert.match(env, /if \(this\.labelPass === false\) return;/); assert.match(run, /env\.labelPass = false;/);
  // 停电直接到位要在放开 hold（画第一帧）之前
  const snap = run.indexOf('blackout.snap()'), release = run.indexOf('app.hold = false;');
  assert.ok(snap > 0 && release > snap, '先停电到位、再画第一帧');
  assert.match(run, /await programsReady\(renderer, warm\.materials/);
});

test('压缩坐标（省内存档）的包围球正好是包围盒的外接球：又宽又扁的楼层批次不再大出三四成；所有顶点照样在球里', (t) => {
  t.after(() => configureMemory('auto'));
  configureMemory('low', { mobile: true, lost: 0 });
  const mats = { matte: new THREE.MeshStandardMaterial() }, B = new BatchSet(mats), g = new THREE.Group();
  for (let i = 0; i < 40; i++) B.get('matte').box(-150 + i * 7.5, 2, (i % 5) * 20 - 40, 2, 4, 2, '#999');
  B.flush(g);
  const m = g.children[0]; m.updateMatrixWorld(true);
  assert.ok(m.geometry.attributes.position.array instanceof Int16Array, '压过了');
  const sphere = m.geometry.boundingSphere.clone().applyMatrix4(m.matrixWorld), half = m.scale;
  assert.ok(Math.abs(sphere.radius - Math.hypot(half.x, half.y, half.z)) < 1e-6, `半径 ${sphere.radius.toFixed(1)}，外接球 ${half.length().toFixed(1)}`);
  assert.ok(sphere.radius < Math.sqrt(3) * Math.max(half.x, half.y, half.z) * 0.8, '比以前的 √3 × 最长半边紧得多');
  const a = m.geometry.attributes.position, p = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) assert.ok(sphere.containsPoint(p.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld)));
  // 马上释放：分离以后长度是 0；再放一次、放 null 都不出错
  const f = new Float32Array(64); releaseNow(f); assert.equal(f.length, 0); releaseNow(f); releaseNow(null);
});

test('楼层索引按需建：整图一次性扫描（withoutIndexes）里不建也不计数；同一层被问够 INDEX_HOT 次才建；建没建结果都一样', () => {
  const L = buildPlayableLayout({ mode: 'arcade' }), nav = buildNav(L), F = nav.floors.get('P1-3F');
  let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pts = Array.from({ length: INDEX_HOT * 2 }, () => [-200 + rnd() * 300, -150 + rnd() * 250]);
  withoutIndexes(() => { for (const [x, z] of pts) assert.equal(supported(F, x, z), supportedExact(F, x, z)); });
  assert.equal(__indexed(F).support, false, '整图扫描不建');
  for (let i = 0; i < INDEX_HOT - 1; i++) supported(F, pts[i][0], pts[i][1]);
  assert.equal(__indexed(F).support, false, `问了 ${INDEX_HOT - 1} 次还不建`);
  supported(F, pts[0][0], pts[0][1]);
  assert.equal(__indexed(F).support, true, `第 ${INDEX_HOT} 次建`);
  for (const [x, z] of pts) assert.equal(supported(F, x, z), supportedExact(F, x, z));
});
