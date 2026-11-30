// 游戏模式的面层（pbr.js 的 setDetailGame、积水 / 返潮 / 烟熏，materials.js 的 game 选项，parking.js 的车漆）：
// 漫游的着色器一字不差；游戏版每档该有的都有（省内存档纯算术、不取贴图）；积水的覆盖率；车的部位。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MEMORY_PROFILES as M } from '../src/render/device.js';
import {
  detailVariant, wearVariant, uvVariant, worldDetailChunks, detailFetches, worldDetail, worldWear, detailFor, setDetailGame, detailGame, detailSurfaces,
  DETAIL_SURFACES, UV_SURFACES, PUDDLE, puddleField, puddleAt, macroNoise, carFinish, carFinishChunks, setWorldGrime, setWorldWear, worldWearLevel,
  worldDetailState, GAME_WEAR, GAME_NEAR, disposeWorldDetail, DETAIL_EYE,
} from '../src/render/pbr.js';
import { MaterialLib, FLOOR_PUDDLE } from '../src/render/materials.js';
import { carGeometry } from '../src/render/build/parking.js';

const tex = () => new THREE.Texture();
const asset = (id = 'painted_plaster', mean = [242, 241, 239]) => ({ id, meters: [2, 2], mean, maps: { color: tex(), normal: tex() } });
const SURF = Object.fromEntries(['painted_plaster', 'tunnel_concrete', 'brushed_metal', 'garage_concrete', 'formed_concrete', 'terrazzo_grey', 'carpet_loop', 'ceiling_panels']
  .map((id) => [id, asset(id, [200, 200, 200])]));
const fetches = (s) => (s.match(/texture2D\(/g) || []).length;
const realShader = () => ({
  uniforms: {},
  vertexShader: '#include <common>\nvoid main() {\n#include <uv_vertex>\n#include <beginnormal_vertex>\n#include <project_vertex>\n}',
  fragmentShader: '#include <common>\nvoid main() {\n#include <map_fragment>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_begin>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n}',
});
const paint = new Proxy({}, {
  get: (t, k) => k in t ? t[k] : k === 'measureText' ? () => ({ width: 10 }) : String(k).startsWith('create') ? () => ({ addColorStop() {} }) : () => {},
  set: (t, k, v) => { t[k] = v; return true; },
});
function withDocument(fn) {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => paint }) };
  try { return fn(); } finally { delete globalThis.document; disposeWorldDetail(); }
}
const GAME_IDS = /wdWear|wdPud|wdN2|wdVnoise|wdDampF|wdG\b/;

test('漫游（不是游戏模式）：变体、片段里没有游戏版的东西；省内存档照旧不叠', () => {
  setDetailGame(false);
  assert.equal(detailGame(), false);
  for (const prof of ['standard', 'rich', 'full']) {
    for (const kind of ['matte', 'ext', 'ceiling', 'garageSoffit', 'floorPaint']) {
      const v = detailVariant(SURF[DETAIL_SURFACES[kind].id] || asset(), DETAIL_SURFACES[kind], M[prof]);
      assert.equal(v.game, undefined);
      const c = worldDetailChunks(v);
      for (const s of Object.values(c)) if (typeof s === 'string') assert.ok(!GAME_IDS.test(s), `${prof} ${kind} 混进了游戏版：${s.match(GAME_IDS)}`);
    }
    const u = worldDetailChunks(uvVariant(UV_SURFACES.concrete, SURF.formed_concrete, SURF.garage_concrete, M[prof]));
    assert.ok(!GAME_IDS.test(u.color + u.rough + u.normal));
  }
  assert.deepEqual(wearVariant({}, M.full), { wearOnly: true });
  assert.equal(wearVariant({}, M.compact), null);
  assert.equal(detailVariant(asset(), DETAIL_SURFACES.matte, M.compact), null);
  // 缓存键不带游戏那一截
  const m = worldDetail(new THREE.MeshStandardMaterial(), asset(), DETAIL_SURFACES.matte);
  assert.ok(!/-g\d/.test(m.customProgramCacheKey()), m.customProgramCacheKey());
  assert.equal(worldWear(new THREE.MeshStandardMaterial()).customProgramCacheKey(), '|wear');
});

test('游戏版：污垢按 max(停电, 平时那层旧)，积水只在停电时、只在朝上的面；没积水的变体不抹平法线', () => {
  const v = detailVariant(asset('garage_concrete', [128, 128, 126]), DETAIL_SURFACES.floorPaint, M.full, true);
  assert.equal(v.game, true); assert.equal(v.puddle, 1);
  const c = worldDetailChunks(v);
  assert.match(c.pars, /uniform float wdWear;/);
  assert.match(c.color, /float wdG = max\(wdGrime, wdWear\);/);
  assert.match(c.color, /if \(wdG > 0\.001\)/);
  assert.match(c.color, /float wdGn = wdGrime \* wdNear, wdGw = wdG \* wdNear;/);
  assert.match(c.color, /wdPud = smoothstep\(.*\) \* wdUp \* wdGn \* 1\.0000;/, '积水只乘停电（wdGn），不乘平时那层旧（零点突围白天不积水）');
  assert.ok(c.color.indexOf(`if (wdDist < ${GAME_NEAR.toFixed(4)})`) < c.color.indexOf('vec4 wdN2'), '第二次取样只在近处');
  assert.match(c.rough, /mix\(roughnessFactor, 0\.0600, wdPud\)/);
  assert.match(c.normal, /nonPerturbedNormal/);
  assert.match(c.lights, /indirectSpecular \*= 1\.0 - 0\.6/, '积水处环境反射压暗（环境图是亮房间，不是这片黑车库）');
  // 墙（matte）没有积水：不算水洼、不抹平法线
  const w = worldDetailChunks(detailVariant(asset(), DETAIL_SURFACES.matte, M.full, true));
  assert.ok(!/wdPud = smoothstep/.test(w.color)); assert.ok(!/nonPerturbedNormal/.test(w.normal));
  assert.equal(w.lights, '');
  assert.match(w.color, /wdDampW/, '墙根返潮'); assert.match(w.color, /wdSoot/, '烟熏'); assert.match(w.color, /wdLeak/, '漏水流痕');
  // 每档的取样：停电时第二次大块噪声 +1（在分支里）；手机档平时还是 +2
  for (const [prof, base] of [['standard', 3], ['full', 5]]) {
    const vv = detailVariant(asset(), DETAIL_SURFACES.matte, M[prof], true), cc = worldDetailChunks(vv);
    assert.equal(fetches(cc.color) + fetches(cc.normal) + fetches(cc.rough), base + 1, prof);
    assert.equal(detailFetches(vv).blackout, 1);
    const branch = cc.color.indexOf('if (wdG > 0.001)'), second = cc.color.indexOf('vec4 wdN2');
    assert.ok(branch > 0 && second > branch, '第二次取样在分支里');
  }
  // 地面（worldWear）：游戏版带积水，停电时 +2
  const fw = wearVariant({ puddle: 1 }, M.standard, true);
  assert.deepEqual(fw, { wearOnly: true, game: true, puddle: 1 });
  assert.equal(detailFetches(fw).blackout, 2);
  assert.equal(fetches(worldDetailChunks(fw).color), 2);
});

test('省内存档的游戏版：纯算术（一次贴图也不取），墙、地面都有污垢和积水', () => {
  const v = detailVariant(asset(), { ...DETAIL_SURFACES.floorPaint }, M.compact, true);
  assert.deepEqual(v, { tier: 'off', cheap: true, game: true, puddle: 1 });
  const c = worldDetailChunks(v);
  assert.equal(fetches(c.color) + fetches(c.rough) + fetches(c.normal), 0);
  assert.match(c.pars, /vec4 wdVnoise/); assert.ok(!/sin\(/.test(c.pars.slice(c.pars.indexOf('vec4 wdHash4'))), '值噪声的哈希不用 sin（手机上又慢又不准）');
  assert.match(c.color, /wdPud = smoothstep/);
  assert.deepEqual(detailFetches(v), { wall: 0, up: 0, blackout: 0 });
  const fw = wearVariant({ puddle: 0 }, M.compact, true);
  assert.equal(fw.cheap, true);
  assert.equal(fetches(worldDetailChunks(fw).color), 0);
  assert.ok(!/wdPud = smoothstep/.test(worldDetailChunks(fw).color), '地毯不积水');
});

test('积水的覆盖率：水洼约占地面一成，湿印子（含水洼）两成多；每处的场值和着色器同一个式子', () => {
  const size = 128, d = macroNoise(size, 1207);
  let water = 0, damp = 0;
  for (let i = 0; i < size * size; i++) {
    const f = puddleField(d[i * 4 + 1] / 255, d[i * 4 + 3] / 255), p = puddleAt(f);
    water += p.water > 0.5 ? 1 : 0; damp += p.damp > 0.5 ? 1 : 0;
  }
  water /= size * size; damp /= size * size;
  assert.ok(water > 0.05 && water < 0.16, `水洼 ${(water * 100).toFixed(1)}%`);
  assert.ok(damp > water * 1.6 && damp < 0.4, `湿印子 ${(damp * 100).toFixed(1)}%`);
  const c = worldDetailChunks(detailVariant(asset(), DETAIL_SURFACES.floorPaint, M.full, true)).color;
  assert.ok(c.includes(`wdN2.g * ${PUDDLE.mix.toFixed(4)} + wdN2.a * ${(1 - PUDDLE.mix).toFixed(4)}`));
});

test('材质库：游戏模式给漆面、金属叠细节，车库柱子换结构混凝土，地面按种类积水；漫游一样都不动', () => {
  const game = withDocument(() => new MaterialLib({ ...SURF }, { game: true }));
  assert.equal(detailGame(), true); assert.equal(detailSurfaces().painted_plaster, SURF.painted_plaster);
  assert.equal(worldWearLevel(), GAME_WEAR);
  assert.equal(game.base.satin.userData.detail, 'painted_plaster');
  assert.equal(game.base.metal.userData.detail, 'brushed_metal');
  assert.equal(game.base.structure.userData.detail, 'tunnel_concrete');
  assert.equal(game.carPaint().userData.car, true); assert.equal(game.carPaint(), game.carPaint(), '只建一份');
  const pud = (kind) => { const sh = realShader(); game.floor(kind).onBeforeCompile(sh, null); return /wdPud = smoothstep/.test(sh.fragmentShader); };
  assert.equal(pud('terrazzo-cool'), true);
  assert.equal(pud('carpet-linen'), false);
  assert.equal(FLOOR_PUDDLE['carpet-linen'], 0);
  // 漫游：新建一个材质库就复位
  const tour = withDocument(() => new MaterialLib({ ...SURF }));
  assert.equal(detailGame(), false); assert.equal(worldWearLevel(), 0);
  assert.equal(tour.base.satin.userData.detail, undefined);
  assert.equal(tour.base.metal.userData.detail, undefined);
  assert.equal(tour.base.structure, undefined);
  assert.equal(tour.carPaint(), null);
  const sh = realShader(); tour.floor('terrazzo-cool').onBeforeCompile(sh, null);
  assert.ok(!GAME_IDS.test(sh.fragmentShader));
});

test('零点突围白天（只有平时那层旧）：照样估脚下地面（墙根那圈脏跟着人）；都为 0 时清掉', () => {
  setDetailGame(true, SURF); setWorldGrime(0); setWorldWear(0.3);
  const m = worldDetail(new THREE.MeshStandardMaterial(), asset(), DETAIL_SURFACES.matte);
  const sh = realShader(); m.onBeforeCompile(sh, null);
  assert.equal(sh.uniforms.wdWear.value, 0.3);
  const cam = new THREE.PerspectiveCamera(); cam.position.set(0, 12 + DETAIL_EYE, 0); cam.updateMatrixWorld();
  m.onBeforeRender({ info: { render: { frame: 901 } } }, null, cam);
  assert.ok(Math.abs(worldDetailState().floorY - 12) < 1e-6);
  setWorldWear(0);
  assert.equal(worldDetailState().tracked, null);
  setDetailGame(false);
});

test('车：带部位的几何（前后挡风也算玻璃），车漆着色器纯算术、按部位给粗糙度和金属度', () => {
  const plain = carGeometry();
  assert.equal(plain.getAttribute('carPart'), undefined, '漫游的几何不多带属性');
  const g = carGeometry({ parts: true }), part = g.getAttribute('carPart'), nor = g.getAttribute('normal'), pos = g.getAttribute('position');
  assert.equal(part.count, pos.count);
  const count = (k) => { let n = 0; for (let i = 0; i < part.count; i++) if (part.getX(i) === k) n++; return n; };
  assert.ok(count(0) > 0 && count(1) > 0 && count(2) > 0 && count(3) > 0);
  // 前挡：朝 +z、在车舱高度的面是玻璃
  let front = 0;
  for (let i = 0; i < part.count; i++) if (nor.getZ(i) > 0.9 && pos.getY(i) > 0.9 && pos.getY(i) < 1.3 && pos.getZ(i) > 0.8 && pos.getZ(i) < 1.0) { front++; assert.equal(part.getX(i), 1); }
  assert.ok(front > 0, '找到了前挡');
  const c = carFinishChunks();
  assert.equal(fetches(c.color), 0);
  assert.match(c.rough, /roughnessFactor = wdCarR/); assert.match(c.metal, /metalnessFactor = wdCarM/);
  const m = carFinish(new THREE.MeshStandardMaterial({ vertexColors: true }));
  const sh = realShader(); m.onBeforeCompile(sh, null);
  assert.match(sh.vertexShader, /attribute float carPart/);
  assert.match(sh.fragmentShader, /metalnessFactor = wdCarM/);
  assert.ok('wdGrime' in sh.uniforms && 'wdWear' in sh.uniforms);
  assert.equal(m.customProgramCacheKey(), 'car-finish');
  assert.equal(carFinish(m), m, '不叠两次');
});

test('游戏物件（detailFor 拿游戏模式的贴图）：没有游戏模式时原样返回', () => {
  setDetailGame(false);
  assert.equal(detailSurfaces(), null);
  const m = new THREE.MeshStandardMaterial();
  assert.equal(detailFor(m, detailSurfaces(), 'propMetal').userData.detail, undefined);
  setDetailGame(true, SURF);
  assert.equal(detailFor(new THREE.MeshStandardMaterial(), detailSurfaces(), 'propMetal').userData.detail, 'brushed_metal');
  setDetailGame(false);
});
