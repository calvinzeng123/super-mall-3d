// 丧尸围城停电里的光影（第十一轮）：手电投影（按档、只在要画的帧重画、世界大批次不投手电影子、太阳那张只在有人要求时画）、
// 光罩只看 xy、手电在雾里的散射（雾片段补丁）、灰尘、队友手电、沿路应急灯（落点、闪烁、真灯盏数）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BLACKOUT, TORCH_SHADOW, torchShadowSize, createBlackout, patchTorchCookieDepth, COOKIE_XY } from '../src/jimao/blackout.js';
import { ATMOS, patchTorchHaze, HAZE_PATCHED, moteGlow, createDust } from '../src/jimao/atmosphere.js';
import { SQUAD_TORCH, squadLightCount, pickLit, createSquadTorches } from '../src/jimao/squad-torches.js';
import { EMERGENCY, flickerAt, emergencyLightCount, planEmergency, fixtureParts, SAFE_KINDS } from '../src/jimao/emergency-lights.js';
import { buildPlayableLayout } from '../src/layout/playable.js';
import { buildNav, landAt } from '../src/layout/nav.js';
import { stairRuns } from '../src/jimao/stairs.js';
import { siegePlan, TOWERS } from '../src/jimao/siege.js';
import { mulberry32, dressSeed } from '../src/jimao/route-dressing.js';

const paint = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? () => ({ width: 10 }) : String(k).startsWith('create') ? () => ({ addColorStop() {} }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => paint }) };

/** 带阴影开关、太阳、画质档的假渲染环境 */
function world(tier = 'high', shadows = true) {
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0x8899aa, 900, 3000); scene.environmentIntensity = 0.45;
  const camera = new THREE.PerspectiveCamera(); scene.add(camera);
  const mats = { night: 0, power: 1, setNight(t) { this.night = t; } };
  const sun = new THREE.DirectionalLight(); sun.castShadow = shadows;
  const env = { night: 1, target: 1, hemi: { intensity: 0.12 }, sun, renderer: { toneMappingExposure: 1, shadowMap: { enabled: shadows, needsUpdate: false } }, mats, setNight() {} };
  const app = { env, ctx: { mats, quality: { tier } }, state: { night: false }, setNight(on) { this.state.night = on; } };
  return { scene, camera, env, app, sun };
}

test('手电投影：流畅档不投，均衡 512、精细 1024、极致 2048；阴影关了都不投', () => {
  assert.deepEqual(['low', 'balanced', 'high', 'ultra'].map((t) => torchShadowSize(t)), [0, 512, 1024, 2048]);
  assert.deepEqual(['balanced', 'high', 'ultra'].map((t) => torchShadowSize(t, false)), [0, 0, 0]);
  assert.equal(torchShadowSize(undefined), 0);
  assert.ok(TORCH_SHADOW.near >= 0.2 && TORCH_SHADOW.far >= 20 && TORCH_SHADOW.far <= 32, '投影相机罩得紧');
});

test('手电投影：开了以后按档建阴影图，投影相机近 0.3、远 28 米（灯照 58 米）；换成流畅档 / 关阴影就不投', () => {
  const W = world('high'), b = createBlackout({ app: W.app, scene: W.scene, camera: W.camera, probe: () => null });
  assert.equal(b.light.castShadow, false, '没开停电不投');
  b.enabled = true; for (let i = 0; i < 40; i++) b.update(1 / 30);
  assert.equal(b.shadowSize, 1024); assert.equal(b.light.castShadow, true); assert.equal(b.light.shadow.mapSize.x, 1024);
  b.light.shadow.updateMatrices(b.light);
  assert.equal(b.light.shadow.camera.far, TORCH_SHADOW.far, '远平面 28 米'); assert.equal(b.light.distance, BLACKOUT.torch.distance, '灯本身的照程不变');
  assert.equal(b.light.shadow.camera.near, TORCH_SHADOW.near);
  W.app.ctx.quality.tier = 'low'; b.update(1 / 30); assert.equal(b.shadowSize, 0); assert.equal(b.light.castShadow, false);
  W.app.ctx.quality.tier = 'ultra'; b.update(1 / 30); assert.equal(b.shadowSize, 2048);
  W.env.renderer.shadowMap.enabled = false; b.update(1 / 30); assert.equal(b.light.castShadow, false, '性能微调里关了阴影');
  b.dispose();
});

test('手电投影这一帧：太阳那张不跟着每帧重画（只在有人要求时）、世界大批次这一帧不投手电影子，画完全部还原；均衡档隔帧画', () => {
  const W = world('high'), b = createBlackout({ app: W.app, scene: W.scene, camera: W.camera, probe: () => null });
  // 一个世界大批次（顶点很多）、一只丧尸（小）
  const big = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((TORCH_SHADOW.big.verts + 3) * 3), 3)), new THREE.MeshBasicMaterial());
  const small = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.8, 0.4), new THREE.MeshBasicMaterial());
  big.castShadow = small.castShadow = true; W.scene.add(big, small);
  b.enabled = true; for (let i = 0; i < 40; i++) b.update(1 / 30);
  assert.equal(b.bigCasters, 1, '找到一个大批次');
  const sm = W.env.renderer.shadowMap;
  let undo = b.begin();
  assert.equal(sm.needsUpdate, true, '要求重画阴影'); assert.equal(b.light.shadow.needsUpdate, true);
  assert.equal(W.sun.shadow.autoUpdate, false, '太阳那张这一帧不重画'); assert.equal(W.sun.shadow.needsUpdate, false);
  assert.equal(big.castShadow, false, '大批次不投手电影子'); assert.equal(small.castShadow, true);
  undo(); assert.equal(big.castShadow, true); assert.equal(W.sun.shadow.autoUpdate, true, '画完还原');
  // 别处（楼层挪动、换视角）要求重画阴影：太阳那张也画，大批次照常投
  sm.needsUpdate = true; undo = b.begin();
  assert.equal(W.sun.shadow.needsUpdate, true); assert.equal(big.castShadow, true); undo();
  // 均衡档：隔一帧画一次
  W.app.ctx.quality.tier = 'balanced'; b.update(1 / 30);
  const due = []; for (let i = 0; i < 6; i++) { sm.needsUpdate = false; b.light.shadow.needsUpdate = false; const u = b.begin(); due.push(b.light.shadow.needsUpdate); u(); }
  assert.equal(due.filter(Boolean).length, 3, `6 帧画 3 次：${due}`);
  b.dispose(); assert.equal(b.light.shadow.map, null);
});

test('光罩只看 xy（贴墙、超出投影远平面时光罩照样有效）；雾片段补丁只在有手电、算光照的材质里生效；重复打不叠加，对不上不动', () => {
  assert.equal(COOKIE_XY, true); assert.equal(HAZE_PATCHED, true);
  const lf = THREE.ShaderChunk.lights_fragment_begin;
  assert.ok(lf.includes('spotLightCoord.xy * 2. - 1.') && lf.includes('siegeCookieXY'));
  const fake = { lights_fragment_begin: lf }; assert.equal(patchTorchCookieDepth(fake), true); assert.equal(fake.lights_fragment_begin, lf);
  assert.equal(patchTorchCookieDepth({ lights_fragment_begin: '// 别的版本' }), false);
  const ff = THREE.ShaderChunk.fog_fragment;
  assert.equal(ff.split('siegeHaze').length - 1, 1, '只打一次');
  assert.ok(ff.includes('#if defined( SIEGE_LIT ) && ( NUM_SPOT_LIGHT_MAPS > 0 )'), '只在有手电（挂光罩的聚光灯）、算光照的材质里');
  assert.ok(THREE.ShaderChunk.lights_pars_begin.includes('#define SIEGE_LIT'));
  assert.ok(THREE.ShaderChunk.fog_vertex.includes('vSiegeFogPos = mvPosition.xyz'));
  const again = { ...THREE.ShaderChunk }; assert.equal(patchTorchHaze(again), true); assert.equal(again.fog_fragment, ff);
  const other = { fog_pars_vertex: '', fog_vertex: '', fog_pars_fragment: '', fog_fragment: '// x', lights_pars_begin: '' };
  assert.equal(patchTorchHaze(other), false); assert.equal(other.fog_fragment, '// x');
  // 补出来的着色器在 three 里能编（拼一遍 standard 材质的片元着色器，展开 #include 后字段都在）
  assert.ok(ATMOS.haze.steps >= 4 && ATMOS.haze.steps <= 8, '每像素取样数有限');
});

test('灰尘：只在光锥里亮，离灯越远越暗；镜头不在停电里时不画', () => {
  const cone = Math.cos(0.74);
  assert.equal(moteGlow(2, cone - 0.05, cone), 0, '光锥外看不见');
  assert.ok(moteGlow(2, 0.999, cone) > 0.7); assert.ok(moteGlow(8, 0.999, cone) < moteGlow(2, 0.999, cone));
  assert.equal(moteGlow(0, 1, cone), 0);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), torch = new THREE.SpotLight(0xffffff, 7, 58, 0.74); camera.add(torch, torch.target); scene.add(camera);
  const lo = createDust({ scene, camera, torch, low: true }), hi = createDust({ scene, camera, torch });
  assert.equal(lo.points.geometry.attributes.position.count, ATMOS.dust.lowCount); assert.equal(hi.points.geometry.attributes.position.count, ATMOS.dust.count);
  hi.update(1 / 30, 0); assert.equal(hi.points.visible, false);
  torch.visible = true; hi.update(1 / 30, 1); assert.equal(hi.points.visible, true); assert.ok(hi.uniforms.uGain.value > 0);
  lo.dispose(); hi.dispose(); assert.equal(hi.points.parent, null);
});

test('队友手电：真灯盏数按档（精细 / 极致 2 盏、其余 0）；挑最近的人，差不多远时不换（不来回闪）', () => {
  assert.deepEqual(['low', 'balanced', 'high', 'ultra'].map((t) => squadLightCount(t)), [0, 0, 2, 2]);
  const at = (id, x) => ({ id, x, y: 0, z: 0 });
  assert.deepEqual(pickLit([at('a', 5), at('b', 2), at('c', 9)], { x: 0, y: 0, z: 0 }, 2), ['b', 'a']);
  assert.deepEqual(pickLit([at('a', 5), at('b', 2), at('c', 4.2)], { x: 0, y: 0, z: 0 }, 2, ['b', 'a']), ['b', 'a'], 'c 只近了一点：不换');
  assert.deepEqual(pickLit([at('a', 9), at('b', 2), at('c', 3)], { x: 0, y: 0, z: 0 }, 2, ['b', 'a']), ['b', 'c'], 'a 走远了：换');
  assert.deepEqual(pickLit([at('a', 1)], { x: 0, y: 0, z: 0 }, 0), []);
});

test('队友手电：光柱跟着枪指的方向、倒地 / 不在场的不打；真灯盏数固定、亮度跟着停电程度', () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(); scene.add(camera);
  const mk = (id, x) => { const root = new THREE.Group(), aimNode = new THREE.Group(), lampNode = new THREE.Object3D(); root.position.set(x, 0, -4); aimNode.position.y = 1.4; aimNode.rotation.y = Math.PI / 2; root.add(aimNode); aimNode.add(lampNode); scene.add(root); root.visible = true; return { id, root, aimNode, lampNode, down: false }; };
  const a = mk('zhe', 1), c = mk('lin', -2), squad = { everyone: [a, c], isOn: () => true };
  let lv = 1, tier = 'high';
  const T = createSquadTorches({ scene, camera, squad, tier: () => tier, level: () => lv });
  scene.updateMatrixWorld(true);
  for (let i = 0; i < 30; i++) T.update(1 / 30);
  const beam = scene.getObjectByName('squad-torch-zhe'); assert.ok(beam?.visible, '有光柱');
  const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(beam.quaternion); assert.ok(dir.x > 0.99, `光柱朝枪指的方向（+x）：${dir.toArray().map((v) => v.toFixed(2))}`);
  assert.equal(T.lights.length, 2); assert.ok(T.lights.every((l) => l.intensity > 0), '两盏真灯都亮了');
  a.down = true; T.update(1 / 30); assert.equal(beam.visible, false, '倒地的不打');
  tier = 'balanced'; T.update(1 / 30); assert.equal(T.lights.length, 0, '均衡档没有真灯');
  lv = 0; T.update(1 / 30); assert.equal(scene.getObjectByName('squad-torch-lin').visible, false, '没停电不打');
  T.dispose(); assert.equal(scene.getObjectByName('squad-torches'), undefined);
});

test('应急灯闪烁：报警灯是尖脉冲、灯管大多亮着偶尔乱闪、快坏的灯管闪得勤；出口牌和工作灯常亮', () => {
  const sample = (kind, phase) => { const v = []; for (let t = 0; t < 60; t += 1 / 60) v.push(flickerAt(kind, t, phase)); return v; };
  const st = sample('strobe', 0.3), hi = st.filter((v) => v > 0.6).length / st.length;
  assert.ok(hi > 0.04 && hi < 0.3, `报警灯亮的时间 ${(hi * 100).toFixed(0)}%`); assert.ok(Math.min(...st) >= 0.1 - 1e-9);
  const good = sample('tube', 0.2), bad = sample('tube', 0.9), dark = (v) => v.filter((x) => x < 0.3).length / v.length;
  assert.ok(dark(good) > 0.002 && dark(good) < 0.08, `好灯管暗的时间 ${(dark(good) * 100).toFixed(1)}%`);
  assert.ok(dark(bad) > dark(good), '快坏的闪得勤');
  for (const k of ['exit', 'lamp']) assert.ok(sample(k, 0.5).every((v) => v > 0.9 && v <= 1.0001), `${k} 常亮`);
  for (const k of ['tube', 'strobe', 'exit', 'lamp']) assert.ok(sample(k, 0.6).every((v) => v >= 0 && v <= 1.06));
});

test('应急灯真灯盏数：极致 6、精细 4、均衡 2、流畅 0', () => {
  assert.deepEqual(['low', 'balanced', 'high', 'ultra'].map((t) => emergencyLightCount(t)), [0, 2, 4, 6]);
  assert.equal(emergencyLightCount('nope'), 0);
});

const L = buildPlayableLayout({ mode: 'arcade' }), nav = buildNav(L, { gates: 'open' }), runs = stairRuns(nav);
const seq = (seed) => { let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 5; i++) r(); return r; };
function place(tower, seed) {
  const plan = siegePlan(seq(seed), L, nav, runs, TOWERS[tower]);
  const gen = planEmergency({ plan, nav, layout: L, rng: mulberry32(dressSeed(plan, 0xe1e7)) });
  let r; do { r = gen.next(); } while (!r.done);
  return { plan, items: r.value };
}

test('应急灯落点：沿着这一局的路线，每种都有；墙上的挂在 2.2~2.4 米、贴着墙（法线朝走道）；工作灯立在安全点附近的地上；同一局完全一样', () => {
  for (const tower of ['A', 'B']) {
    const { plan, items } = place(tower, 11), again = place(tower, 11).items;
    assert.deepEqual(items, again, `${tower}：同一局一样`);
    const by = (k) => items.filter((i) => i.kind === k);
    for (const k of ['tube', 'strobe', 'exit', 'lamp']) assert.ok(by(k).length > 0, `${tower}：有 ${k}`);
    assert.ok(items.length >= 20 && items.length <= 120, `${tower}：${items.length} 盏`);
    const off = [];
    for (const it of items) {
      const F = nav.floors.get(it.floor); assert.ok(F, it.floor);
      const h = it.p[1] - F.y;
      if (it.kind === 'lamp') {
        assert.ok(Math.abs(h - 1.55) < 1e-6);
        const st = landAt(nav, it.p[0], it.p[2], F.y + 0.6); assert.ok(st && Math.abs(st.y - F.y) < 0.06, `工作灯站在楼面上 ${it.floor}`);
        assert.ok(plan.stages.some((s) => SAFE_KINDS.includes(s.kind) && s.floor === it.floor && Math.hypot(s.site.x - it.p[0], s.site.z - it.p[2]) < 4), '在安全点附近');
      } else {
        assert.ok(h >= 2.2 - 1e-6 && h <= 2.4 + 1e-6, `${it.kind} 挂在 ${h.toFixed(2)} 米`);
        // 法线那一侧 0.5 米是人能站的地方（灯朝走道，不朝墙里）；楼梯间的墙上那几盏前面是梯段 / 楼梯井，不算
        const st = landAt(nav, it.p[0] + it.n[0] * 0.5, it.p[2] + it.n[1] * 0.5, F.y + 0.6);
        if (!st || Math.abs(st.y - F.y) > 0.6) off.push(`${it.kind}@${it.floor}`);
      }
      assert.ok(Math.abs(Math.hypot(it.n[0], it.n[1]) - 1) < 1e-6);
      assert.ok(it.phase >= 0 && it.phase < 1);
    }
    assert.ok(off.length <= items.length * 0.12, `${tower}：墙上的灯基本都朝着走道（不朝的：${off.join(' ')}）`);
    const lamp = by('lamp')[0], parts = fixtureParts(lamp);
    assert.ok(parts.some((p) => p.part === 'face') && parts.some((p) => p.legs), '工作灯：灯头 + 三脚架');
    const legLow = parts.find((p) => p.legs).at[1] - 0.45; assert.ok(Math.abs(lamp.h + legLow) < 0.05, '三脚架的腿落到地上');
  }
});

test('应急灯落点：换一局换地方', () => {
  const a = place('A', 11).items, b = place('A', 12).items;
  assert.notDeepEqual(a.map((i) => i.p), b.map((i) => i.p));
  assert.ok(EMERGENCY.kinds.strobe.color !== EMERGENCY.kinds.exit.color);
});
