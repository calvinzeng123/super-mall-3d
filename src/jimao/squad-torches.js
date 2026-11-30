// 丧尸围城：队友手里的手电。
// 停电以后队友只有胸前一个小亮点，黑里看得出人在哪，但看不出他在看哪、照着什么——一屋子人各照各的那种感觉没有。
// 这里每个队友（联机时也包括别的真人扮演的角色、救出来的小许）胸前那盏灯打出一道光柱：
//   1. 光柱（所有档）：一个开口的圆锥面（顶点在灯上），叠加混合、不写深度；沿着光柱越远越淡，锥面的边缘按视线方向淡掉（看起来是一团柔的光，
//      不是一个塑料锥子），离镜头远了也淡掉。方向跟着他的枪（瞄准时平端，低持枪时照着前面的地上）。一个人一次绘制。
//      灯头那儿再贴一小片发光的光晕：他朝你照的时候晃眼，背对你时看不见。
//   2. 真的灯（精细、极致档）：离你最近的两个人各打一盏不投影的聚光灯，地面墙面上真有一块光斑；换人时淡入淡出，灯的盏数固定（不改着色器）。
// 全是画面：不碰射击、导航；联机时各台机器自己画（不同步）。
import * as THREE from 'three';

/**
 * beam：length 光柱长（米）、radius 光柱末端半径、alpha 最亮处的不透明度、color 颜色、fade 离镜头多远开始淡（米）、gone 多远完全看不见。
 * glow：灯头光晕的大小（米）和亮度。
 * light：真灯的盏数（按画质档）、光强、照程、半角、虚化、衰减。
 */
export const SQUAD_TORCH = Object.freeze({
  beam: Object.freeze({ length: 10, radius: 1.75, alpha: 0.075, color: 0xe6ecff, fade: 26, gone: 46 }),
  glow: Object.freeze({ size: 0.16, gain: 0.9 }),
  light: Object.freeze({ count: Object.freeze({ low: 0, balanced: 0, high: 2, ultra: 2 }), power: 4.5, distance: 26, angle: 0.42, penumbra: 0.55, decay: 1, fade: 0.4 }),
});

/** 这一档打几盏真的灯。纯函数 */
export const squadLightCount = (tier, S = SQUAD_TORCH) => S.light.count[tier] | 0;

/**
 * 挑离镜头最近的 count 个人点真灯：people：[{ id, x, y, z }]，keep：上一次挑中的 id（离得差不多时不换，免得两个人站一样远时来回闪）。
 * 返回 id 数组。纯函数
 */
export function pickLit(people, from, count, keep = [], slack = 2) {
  if (count <= 0) return [];
  const d = (p) => Math.hypot(p.x - from.x, (p.y - from.y) * 1.5, p.z - from.z) - (keep.includes(p.id) ? slack : 0);
  return [...people].sort((a, b) => d(a) - d(b)).slice(0, count).map((p) => p.id);
}

function beamGeometry(S) {
  const g = new THREE.CylinderGeometry(S.radius, 0.03, S.length, 24, 6, true);
  g.translate(0, S.length / 2, 0); g.rotateX(Math.PI / 2); // 顶点（灯）在原点，往 +z 张开（队友的枪也朝 +z）
  return g;
}

function beamMaterial(S) {
  return new THREE.ShaderMaterial({
    name: 'squad-torch-beam', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uColor: { value: new THREE.Color(S.color) }, uAlpha: { value: 0 }, uLen: { value: S.length }, uFade: { value: new THREE.Vector2(S.fade, S.gone) } },
    vertexShader: /* glsl */`
      uniform float uLen; varying float vT; varying vec3 vN; varying vec3 vV;
      void main() {
        vT = clamp( position.z / uLen, 0.0, 1.0 );
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        vN = normalize( normalMatrix * normal ); vV = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uAlpha; uniform vec2 uFade; varying float vT; varying vec3 vN; varying vec3 vV;
      void main() {
        float dist = length( vV );
        float face = abs( dot( normalize( vN ), vV / max( dist, 1e-4 ) ) ); // 锥面正对视线处最亮，边缘（侧着看）淡掉
        float along = pow( 1.0 - vT, 1.7 ) * smoothstep( 0.0, 0.05, vT );
        float far = 1.0 - smoothstep( uFade.x, uFade.y, dist );
        float near = smoothstep( 0.3, 1.6, dist ); // 镜头钻进光柱里：别糊一脸
        float a = uAlpha * along * face * face * far * near;
        gl_FragColor = vec4( uColor * a, 1.0 );
      }`,
  });
}

function glowTexture() {
  const n = 32, data = new Uint8Array(n * n * 4), h = (n - 1) / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x - h, y - h) / h, v = Math.max(0, 1 - r), a = Math.round(255 * v * v * (0.4 + 0.6 * Math.exp(-r * r * 18)));
    const i = (y * n + x) * 4; data[i] = data[i + 1] = data[i + 2] = a; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/**
 * scene / camera：场景、镜头；squad：squad.js 的队伍（everyone、isOn；每个人的 aimNode（枪那一组）、lampNode（胸前那盏灯））；
 * tier()：现在的画质档；level()：停电的程度（0–1，没停电不打光柱）。
 * 返回 { update(dt), lights, beams, dispose() }
 */
export function createSquadTorches({ scene, camera, squad, tier = () => 'high', level = () => 1, S = SQUAD_TORCH }) {
  const group = new THREE.Group(); group.name = 'squad-torches'; scene.add(group);
  const geo = beamGeometry(S.beam), tex = glowTexture();
  const per = new Map(); // 人 → { beam, glow, mat, gmat }
  const lights = [], lit = [];
  let litIds = [];
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), fwd = new THREE.Vector3(), cam = new THREE.Vector3(), toCam = new THREE.Vector3();
  function rig(m) {
    let r = per.get(m); if (r) return r;
    const mat = beamMaterial(S.beam), beam = new THREE.Mesh(geo, mat);
    beam.name = `squad-torch-${m.id}`; beam.frustumCulled = false; beam.renderOrder = 7; beam.raycast = () => {}; beam.castShadow = false; beam.receiveShadow = false;
    const gmat = new THREE.SpriteMaterial({ map: tex, color: S.beam.color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
    const glow = new THREE.Sprite(gmat); glow.scale.setScalar(S.glow.size); glow.renderOrder = 7; glow.raycast = () => {};
    group.add(beam, glow);
    r = { beam, glow, mat, gmat }; per.set(m, r); return r;
  }
  function ensureLights(n) {
    while (lights.length > n) { const l = lights.pop(); lit.pop(); l.removeFromParent(); l.target.removeFromParent(); l.dispose(); }
    while (lights.length < n) {
      const L = S.light, l = new THREE.SpotLight(S.beam.color, 0, L.distance, L.angle, L.penumbra, L.decay);
      l.name = `squad-torch-light-${lights.length}`; l.castShadow = false; group.add(l, l.target);
      lights.push(l); lit.push({ id: null, k: 0 });
    }
  }
  function aimOf(m, out, dir) {
    const lamp = m.lampNode || m.aimNode || m.root;
    lamp.getWorldPosition(out);
    (m.aimNode || m.root).getWorldQuaternion(q); dir.set(0, 0, 1).applyQuaternion(q);
  }
  return {
    group, lights, get litIds() { return litIds; },
    update(dt) {
      const lv = Math.max(0, Math.min(1, level() || 0));
      camera.getWorldPosition(cam);
      const people = [];
      for (const m of squad?.everyone || []) {
        const on = lv > 0.01 && squad.isOn?.(m) && m.root?.visible && !m.down;
        const r = on || per.has(m) ? rig(m) : null; if (!r) continue;
        r.beam.visible = r.glow.visible = !!on; if (!on) continue;
        aimOf(m, p, fwd);
        r.beam.position.copy(p); r.beam.quaternion.copy(q);
        r.mat.uniforms.uAlpha.value = S.beam.alpha * lv;
        // 灯头光晕：朝着镜头照时亮
        toCam.copy(cam).sub(p); const dist = toCam.length(); toCam.divideScalar(Math.max(1e-3, dist));
        const facing = Math.max(0, fwd.dot(toCam));
        r.glow.position.copy(p).addScaledVector(fwd, 0.04);
        r.gmat.opacity = Math.min(1, S.glow.gain * facing ** 6 * lv * Math.min(1, dist / 1.5));
        people.push({ id: m.id, x: p.x, y: p.y, z: p.z, m, pos: p.clone(), dir: fwd.clone() });
      }
      // 真的灯：盏数按画质档固定（不跟着人数变，免得重编着色器）
      const n = lv > 0.01 ? squadLightCount(tier(), S) : 0;
      ensureLights(n);
      litIds = pickLit(people, cam, n, litIds);
      const k = Math.min(1, dt / Math.max(1e-3, S.light.fade));
      for (let i = 0; i < lights.length; i++) {
        const l = lights[i], slot = lit[i];
        const want = people.find((o) => o.id === slot.id && litIds.includes(o.id));
        if (!want) { // 这盏灯原来那个人不再是最近的：先淡出，淡完换到还没灯的那个人身上
          slot.k = Math.max(0, slot.k - k);
          if (slot.k <= 0) { const free = litIds.find((id) => !lit.some((s) => s.id === id)); slot.id = free ?? null; }
        } else slot.k = Math.min(1, slot.k + k);
        const o = people.find((x) => x.id === slot.id);
        if (o) { l.position.copy(o.pos); l.target.position.copy(o.pos).addScaledVector(o.dir, 8); l.target.updateMatrixWorld(); }
        l.intensity = o ? S.light.power * lv * slot.k : 0;
      }
    },
    dispose() {
      ensureLights(0); group.removeFromParent(); geo.dispose(); tex.dispose();
      for (const r of per.values()) { r.mat.dispose(); r.gmat.dispose(); }
      per.clear();
    },
  };
}
