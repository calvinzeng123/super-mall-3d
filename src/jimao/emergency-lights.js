// 丧尸围城：停电以后还亮着的几盏应急灯。
// 以前停电只是整体压暗：每个角落一样暗（补光是均匀的），没有「这儿亮一块、那儿黑一片」。真停了电的楼里，
// 亮着的只有电池撑着的东西：一根快坏的日光灯管一闪一闪、绿色的安全出口牌、报警器的红灯一下一下地闪、安全点上谁放了一盏电池工作灯。
// 这里沿着这一局的路线（关卡计划里每一步的地点）放这些灯：
//   1. 落点（每局按计划的种子算，同一局完全一样）：每一步的地点附近找墙（route-dressing.js 的落点工具：导航里的墙段、家具门扇的边不算墙），
//      墙上 2.2~2.4 米挂灯管 / 出口牌 / 报警灯；安全点（配电室、各层关卡、商场楼顶、地下车库）地上立一盏工作灯，灯头朝着那一步的目标。
//   2. 画（所有档）：灯具外壳（暗灰，手电照得到）+ 发光面（颜色乘闪烁，开着柔光时会溢出一点）+ 一团光晕（叠加的面片，空气里的雾被灯照亮的感觉）。
//      外壳、发光面、光晕各一次绘制（实例化），只画玩家所在那一层的。
//   3. 真的灯（按档：极致 6、精细 4、均衡 2、流畅 0）：离你最近的几盏灯具各配一盏不投影的点光，地上墙上真有一块光，跟着灯具一起闪；
//      盏数固定（换人时淡入淡出，不改着色器）。
// 都是画面：不碰导航、碰撞、射击；联机时每台机器自己算（种子来自计划，大家看到的一样）。
import * as THREE from 'three';
import { createPlacer, mulberry32, dressSeed } from './route-dressing.js';
import { pickLamps } from '../render/indoor-lighting.js';

/**
 * kinds：每种灯——color 颜色、glow 发光面亮度、halo 光晕直径（米）和 haloA 光晕亮度、light 真灯的光强 / 照程 / 离墙多远（out，米）、size 发光面尺寸（米）。
 * lights：各档真灯盏数；reach：多远以内的灯具才配真灯；every：几秒重新挑一次；mount：墙上挂多高（米）。
 */
export const EMERGENCY = Object.freeze({
  kinds: Object.freeze({
    tube: Object.freeze({ color: 0xd8ecff, glow: 2.2, halo: 1.2, haloA: 0.24, light: Object.freeze({ power: 1.6, distance: 10, out: 0.55 }), size: Object.freeze([1.15, 0.05, 0.05]) }),
    exit: Object.freeze({ color: 0x22ff78, glow: 1.5, halo: 0.9, haloA: 0.22, light: Object.freeze({ power: 0.5, distance: 5, out: 0.35 }), size: Object.freeze([0.34, 0.13, 0.02]) }),
    strobe: Object.freeze({ color: 0xff2414, glow: 3.2, halo: 1.4, haloA: 0.34, light: Object.freeze({ power: 2.5, distance: 9, out: 0.45 }), size: Object.freeze([0.1, 0.1, 0.06]) }),
    lamp: Object.freeze({ color: 0xffc68a, glow: 2.8, halo: 1.6, haloA: 0.42, light: Object.freeze({ power: 6, distance: 13, out: 0.25 }), size: Object.freeze([0.26, 0.2, 0.02]) }),
  }),
  lights: Object.freeze({ low: 0, balanced: 2, high: 4, ultra: 6 }),
  reach: 22, every: 0.25, mount: Object.freeze([2.2, 2.4]),
});
export const KIND_ORDER = Object.freeze(['tube', 'exit', 'strobe', 'lamp']);
/** 安全点（工作灯）：配电室、各层关卡、商场楼顶、地下车库 */
export const SAFE_KINDS = Object.freeze(['switch', 'gate', 'antenna', 'patrol']);
/** 危险处（红色报警灯）：守点、关卡、轰门 */
export const ALARM_KINDS = Object.freeze(['holdout', 'gate', 'breach', 'gen']);

/** 这一档配几盏真灯。纯函数 */
export const emergencyLightCount = (tier, E = EMERGENCY) => E.lights[tier] | 0;

const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/**
 * 灯在 t 秒时的亮度倍数（0–1 多一点）。phase：每盏灯自己的 0–1 种子。纯函数。
 * tube：大多数时候亮着、带一点交流的嗡（±3%）；每隔几秒一阵乱闪（十几赫兹忽明忽暗）；phase > 0.7 的是快坏的，乱闪得勤、平时也暗一截。
 * strobe：每秒一下多一点的红色脉冲（尖），底下留一点余光。exit：常亮。lamp：常亮（电池灯轻轻「呼吸」一点）。
 */
export function flickerAt(kind, t, phase = 0) {
  if (kind === 'strobe') { const s = Math.max(0, Math.sin((t * 1.25 + phase) * Math.PI * 2)); return 0.1 + 0.95 * s ** 10; }
  if (kind === 'exit') return 0.96 + 0.04 * Math.sin(t * 2.1 + phase * 9);
  if (kind === 'lamp') return 0.95 + 0.05 * Math.sin(t * 0.7 + phase * 6);
  // 灯管：按 phase 错开，每 period 秒里有 burst 秒在乱闪
  const dying = phase > 0.7, period = dying ? 2.6 + phase * 2 : 5 + phase * 7, burst = dying ? 1.1 : 0.45;
  const u = (t + phase * 37) % period, hum = 0.97 + 0.03 * Math.sin(t * 50 + phase * 20);
  const base = dying ? 0.72 : 1;
  if (u > burst) return base * hum;
  const k = Math.floor((t + phase * 37) * 16), r = hash(k + phase * 1000);
  return r < (dying ? 0.55 : 0.35) ? 0.05 + 0.15 * r : base * hum;
}

const levelOf = (nav, id) => { const F = nav.floors.get(id); return F?.parentFloor || F?.level?.id || id; };

/**
 * 摆这一局的应急灯（生成器：每摆完一步 yield 一次，调用方按时间切片）。返回 [{ kind, floor, lv, p: [x, y, z], n: [nx, nz], phase, aim? }]。
 * 墙上的：p 是发光面中心（离墙几厘米），n 是墙朝外的法线；地上的工作灯：p 是灯头，aim 是灯头朝着的那一点 [x, z]。
 */
export function* planEmergency({ plan, nav, layout = null, rng = Math.random, E = EMERGENCY }) {
  const out = [];
  if (!plan?.stages?.length || !nav?.floors) return out;
  const avoid = [];
  for (const st of plan.stages) if (st.site && st.floor) avoid.push({ floor: st.floor, x: st.site.x, z: st.site.z, r: 0.9, wall: 0.8 });
  for (const g of plan.gates || []) if (g.model) avoid.push({ floor: g.floor, x: g.model.x, z: g.model.z, r: 1.2, wall: 0.5 });
  const items = [], P = createPlacer({ nav, rng, items, avoid, density: 1, layout });
  const seen = []; // 离已经放了的灯太近（同一处的两步）：少放
  const crowded = (floor, x, z, r) => seen.some((q) => q.floor === floor && Math.hypot(q.x - x, q.z - z) < r);
  const wallLamp = (S, kind, st, { r1 = 9, toward = null } = {}) => {
    const w = E.kinds[kind].size[0] + 0.3, q = S.wallPoint(w, { r1, toward, spread: 1.5 });
    if (!q) return null;
    const h = E.mount[0] + (E.mount[1] - E.mount[0]) * rng(), off = (q.off ?? 0.1) + 0.04;
    const it = { kind, floor: st.floor, lv: S.lv, p: [q.x + q.nx * off, S.y + h, q.z + q.nz * off], n: [q.nx, q.nz], phase: rng() };
    out.push(it); seen.push({ floor: st.floor, x: q.x, z: q.z }); return it;
  };
  for (const st of plan.stages) {
    if (!st.site || !st.floor) continue;
    const sx = st.site.x, sz = st.site.z;
    if (crowded(st.floor, sx, sz, 6)) { yield; continue; }
    const S = P.spot(st.floor, sx, sz, 10);
    if (!S) { yield; continue; }
    // 每一步一根灯管（有的快坏了）
    wallLamp(S, 'tube', st);
    // 危险处：红色报警灯，挂在离目标近的那面墙上
    if (ALARM_KINDS.includes(st.kind)) wallLamp(S, 'strobe', st, { r1: 7, toward: [sx, sz] });
    // 关卡在楼梯口：绿色的出口牌
    if (st.kind === 'gate' || st.kind === 'breach') wallLamp(S, 'exit', st, { r1: 6, toward: [sx, sz] });
    // 安全点：地上一盏电池工作灯，灯头朝着目标
    if (SAFE_KINDS.includes(st.kind)) {
      const f = S.floorPoint(1.4, 3.6, 0.45);
      if (f) { out.push({ kind: 'lamp', floor: st.floor, lv: S.lv, h: 1.55, p: [f[0], S.y + 1.55, f[1]], n: [sx - f[0], sz - f[1]], aim: [sx, sz], phase: rng() }); seen.push({ floor: st.floor, x: f[0], z: f[1] }); }
    }
    yield;
  }
  for (const it of out) { const L = Math.hypot(it.n[0], it.n[1]) || 1; it.n = [it.n[0] / L, it.n[1] / L]; it.lv = it.lv ?? levelOf(nav, it.floor); }
  return out;
}

/** 一盏灯的外壳、发光面、光晕的局部尺寸和位置（灯朝 +z = 墙的法线方向）。返回 [{ part: 'housing' | 'face', size: [w, h, d], at: [x, y, z] }] */
export function fixtureParts(it, E = EMERGENCY) {
  const K = E.kinds[it.kind], [w, h, d] = K.size;
  if (it.kind === 'lamp') {
    // 工作灯：三脚架（三条腿 + 一根杆）+ 灯头（外壳 + 正面发光）
    const y = it.h ?? 1.55; // 灯头离地多高
    return [
      { part: 'housing', size: [0.34, 0.28, 0.12], at: [0, 0, -0.04] },
      { part: 'face', size: [w, h, d], at: [0, 0, 0.025] },
      { part: 'housing', size: [0.025, y - 0.1, 0.025], at: [0, -(y - 0.1) / 2 - 0.12, -0.05] },
      { part: 'leg', size: [0.02, 0.9, 0.02], at: [0, -y + 0.42, -0.05], legs: true },
    ];
  }
  if (it.kind === 'tube') return [{ part: 'housing', size: [w + 0.12, 0.09, 0.1], at: [0, 0.035, -0.05] }, { part: 'face', size: [w, h, d], at: [0, -0.01, 0.0] }];
  if (it.kind === 'exit') return [{ part: 'housing', size: [w + 0.04, h + 0.04, 0.05], at: [0, 0, -0.03] }, { part: 'face', size: [w, h, d], at: [0, 0, 0.0] }];
  return [{ part: 'housing', size: [0.16, 0.06, 0.1], at: [0, -0.07, -0.04] }, { part: 'face', size: [w, h, d], at: [0, 0, 0] }];
}

function haloMaterial() {
  return new THREE.ShaderMaterial({
    name: 'siege-emergency-halo', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: /* glsl */`
      attribute vec4 aHalo; varying vec3 vC; varying vec2 vQ; varying float vNear;
      void main() {
        vec4 c = modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        float s = aHalo.w; vQ = position.xy * 2.0; vC = aHalo.rgb;
        vNear = clamp( length( c.xyz ) / 5.0, 0.35, 1.0 ); // 走近了光晕不糊一脸（近处在屏幕上本来就大）
        c.xy += position.xy * s;
        c.xyz += normalize( - c.xyz ) * min( 0.45, s * 0.35 ); // 往镜头挪一点：别被它挂着的那面墙切掉一半
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; varying vec2 vQ; varying float vNear;
      void main() {
        float r = dot( vQ, vQ ); if ( r > 1.0 ) discard;
        float a = exp( - r * 5.0 ) * 0.75 + exp( - r * 40.0 ) * 0.6;
        gl_FragColor = vec4( vC * a * ( 1.0 - r ) * vNear, 1.0 );
      }`,
  });
}

/**
 * G：游戏（siege.plan、game.state）；scene；nav；layout；explore()：现在逛的是哪一层（app.state.explore）；tier()：画质档；level()：停电程度 0–1；camera。
 * 返回 { update(dt), items, stats, lights, dispose() }
 */
export function createEmergencyLights(G, { scene, camera, nav, layout = null, explore = () => null, tier = () => 'high', level = () => 0, E = EMERGENCY } = {}) {
  const stats = { items: 0, shown: 0, lights: 0, buildMs: 0 };
  const root = new THREE.Group(); root.name = '丧尸围城应急灯'; scene.add(root);
  const cap = 160, partsCap = cap * 6;
  const box = new THREE.BoxGeometry(1, 1, 1);
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.55, metalness: 0.35 });
  const faceMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true });
  const housing = new THREE.InstancedMesh(box, housingMat, partsCap), face = new THREE.InstancedMesh(box, faceMat, cap);
  face.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); face.instanceColor.setUsage(THREE.DynamicDrawUsage);
  const quad = new THREE.PlaneGeometry(1, 1), aHalo = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); aHalo.setUsage(THREE.DynamicDrawUsage);
  quad.setAttribute('aHalo', aHalo);
  const halo = new THREE.InstancedMesh(quad, haloMaterial(), cap);
  for (const m of [housing, face, halo]) { m.count = 0; m.frustumCulled = false; m.raycast = () => {}; m.visible = false; root.add(m); }
  housing.castShadow = true; housing.receiveShadow = true; face.castShadow = false; halo.castShadow = false; halo.renderOrder = 8;
  const lights = [];
  let plan = null, gen = null, items = null, shown = [], key = '', pickT = 0, t = 0, picks = [];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), cam = new THREE.Vector3(), col = new THREE.Color();

  function ensureLights(n) {
    while (lights.length > n) { const l = lights.pop(); l.light.removeFromParent(); l.light.dispose(); }
    while (lights.length < n) { const light = new THREE.PointLight(0xffffff, 0, 8, 2); light.name = `siege-emergency-${lights.length}`; light.castShadow = false; root.add(light); lights.push({ light, it: null }); }
  }
  /** 这一层（和电梯要去的那层）要画哪些灯 */
  function activeKey() {
    const ex = explore?.() || null; if (!ex) return '';
    return [...new Set([ex.level, ex.prefer, ex.elevator?.from, ex.elevator?.to].filter(Boolean))].sort().join('|');
  }
  function layoutShown() {
    const ids = new Set(key.split('|'));
    shown = (items || []).filter((it) => ids.has(it.lv)).slice(0, cap);
    let n = 0;
    shown.forEach((it, i) => {
      const yaw = Math.atan2(it.n[0], it.n[1]);
      Q.setFromAxisAngle(Y, yaw);
      for (const p of fixtureParts(it, E)) {
        if (p.part === 'face') {
          M.compose(V.set(...p.at).applyQuaternion(Q).add(Sc.set(...it.p)), Q, Sc.set(...p.size)); face.setMatrixAt(i, M);
          halo.setMatrixAt(i, M);
          continue;
        }
        const legs = p.legs ? [0, 2.094, 4.189] : [null];
        for (const a of legs) {
          if (n >= partsCap) break;
          if (a === null) { M.compose(V.set(...p.at).applyQuaternion(Q).add(Sc.set(...it.p)), Q, Sc.set(...p.size)); }
          else { // 三脚架的腿：从杆底往外斜着撑到地上
            const q2 = new THREE.Quaternion().setFromAxisAngle(Y, yaw + a).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.42));
            const off = new THREE.Vector3(0, 0, 0.19).applyAxisAngle(Y, yaw + a);
            M.compose(V.set(...p.at).applyQuaternion(Q).add(Sc.set(...it.p)).add(off), q2, Sc.set(...p.size));
          }
          housing.setMatrixAt(n++, M);
        }
      }
    });
    housing.count = n; face.count = halo.count = shown.length;
    for (const m of [housing, face, halo]) { m.instanceMatrix.needsUpdate = true; m.visible = m.count > 0; }
    stats.shown = shown.length;
    pickT = 0;
  }
  function clear() { plan = gen = items = null; shown = []; key = ''; for (const m of [housing, face, halo]) { m.count = 0; m.visible = false; } stats.items = stats.shown = 0; }

  return {
    stats, root, lights, get items() { return items; }, get shown() { return shown; },
    update(dt) {
      const siege = G.siege, lv = Math.max(0, Math.min(1, level() || 0));
      const on = !!siege?.enabled && !!siege?.plan && G.game?.state !== 'title';
      if (!on) { if (plan) clear(); ensureLights(0); root.visible = false; return; }
      if (siege.plan !== plan) { clear(); plan = siege.plan; gen = planEmergency({ plan, nav, layout, rng: mulberry32(dressSeed(plan, 0xe1e7)), E }); }
      if (gen) {
        const t0 = performance.now();
        while (performance.now() - t0 < 2) { const r = gen.next(); if (r.done) { items = r.value || []; gen = null; stats.items = items.length; key = '\u0000'; break; } }
        stats.buildMs += performance.now() - t0;
      }
      root.visible = lv > 0.01 && !!items;
      if (!items) return;
      const k = activeKey(); if (k !== key) { key = k; layoutShown(); }
      t += dt;
      // 发光面、光晕：颜色 × 亮度 × 闪烁 × 停电程度
      const glow = new Array(shown.length);
      shown.forEach((it, i) => {
        const K = E.kinds[it.kind], f = flickerAt(it.kind, t, it.phase) * lv; glow[i] = f;
        col.set(K.color).multiplyScalar(K.glow * f); face.instanceColor.setXYZ(i, col.r, col.g, col.b);
        col.set(K.color).multiplyScalar(K.haloA * f); aHalo.setXYZW(i, col.r, col.g, col.b, K.halo);
      });
      if (shown.length) { face.instanceColor.needsUpdate = true; aHalo.needsUpdate = true; }
      // 真灯：盏数按档固定；每 every 秒挑离镜头最近的几盏（pickLamps 给权重，换灯时淡入淡出）
      const n = lv > 0.01 ? emergencyLightCount(tier(), E) : 0;
      ensureLights(n); stats.lights = n;
      camera.getWorldPosition(cam);
      pickT -= dt;
      if (pickT <= 0 && n) { pickT = E.every; picks = pickLamps(shown.map((it) => it.p), cam, n, E.reach); }
      for (let i = 0; i < lights.length; i++) {
        const L = lights[i].light, pk = picks[i], it = pk ? shown[pk.index] : null;
        if (!it) { L.intensity = 0; continue; }
        // 点光离墙 out 米：贴着墙的点光在墙上烧出一个白洞（照度 ∝ 光强 ÷ 距离²，0.12 米时是 0.55 米的 21 倍）
        const K = E.kinds[it.kind], out = K.light.out;
        L.position.set(it.p[0] + it.n[0] * out, it.p[1] - (it.kind === 'lamp' ? 0 : 0.2), it.p[2] + it.n[1] * out);
        L.color.set(K.color); L.distance = K.light.distance;
        L.intensity = K.light.power * (glow[pk.index] ?? 0) * pk.weight;
      }
    },
    dispose() { ensureLights(0); root.removeFromParent(); box.dispose(); quad.dispose(); housingMat.dispose(); faceMat.dispose(); halo.material.dispose(); },
  };
}
