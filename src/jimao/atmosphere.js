// 丧尸围城停电里的「空气」：手电的光柱看得见、手电照到的地方有灰尘在飘。
// 以前停电只是把雾拉近、颜色压暗——雾是一层均匀的灰，手电照进去和照不进去一个样，空气是「空」的。
//
// 1. 光柱（所有档）：给 three 的雾片段补一段「手电在雾里的散射」。每个像素沿着视线从镜头往外取几个点（最远 reach 米、近处取得密），
//    看每个点在不在手电的光锥里、离灯多远，累加起来乘手电的颜色 × 强度（已经含了近处收光）。手电就是场景里那盏挂了光罩的聚光灯
//    （聚光灯的位置、朝向、锥角本来就作为光照参数传进着色器了），不用另加参数：
//    只在 NUM_SPOT_LIGHT_MAPS > 0（场景里有手电）而且材质算光照（有 spotLights）时编进去——漫游、零点突围编出来的着色器一个字不变。
//    往长走廊里照，空气里亮起一道光；贴着墙照，视线短，几乎没有。室外（雾退远了）按雾的远近缩小。
//    每像素 6 个取样点（几次点乘和 smoothstep），手机上也吃得消；取样起点按像素抖一下，不出条纹。
// 2. 灰尘（所有档，手机少一半）：镜头周围一个 7 米的方盒里几百个小点（一次绘制），盒子跟着镜头平移、点在盒子里绕圈（着色器里取模，不用每帧改顶点），
//    慢慢飘；每个点只在手电光锥里才亮（按离灯的距离、离光轴的角度算），光锥外完全看不见。叠加混合、不写深度。
import * as THREE from 'three';
import { MOBILE } from '../render/device.js';

/** haze：reach 光柱最远算多少米、steps 每像素取样几个、density 空气有多「浊」、open 雾远平面超过这么多米（室外）开始按比例缩小。
 *  dust：count 灰尘数（low 档用 lowCount）、box 方盒边长（米）、size 点的大小（像素 × 米）、drift 飘的速度（米 / 秒）、gain 亮度 */
export const ATMOS = Object.freeze({
  haze: Object.freeze({ reach: 22, steps: 6, mobileSteps: 4, density: 0.0042, open: 70 }), // 手机每像素少取两个点（取样点是按像素抖开的，4 个也不出条纹）
  dust: Object.freeze({ count: 520, lowCount: 240, box: 7, size: 26, drift: 0.05, gain: 0.55 }),
});

/**
 * 手电在雾里的散射：改 three 的四个雾片段 + 光照参数片段（见文件头）。重复打补丁不叠加；片段对不上（three 换了版本）就什么都不改，返回 false。
 */
export function patchTorchHaze(chunks = THREE.ShaderChunk, H = ATMOS.haze) {
  const keys = ['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment', 'lights_pars_begin'];
  if (!keys.every((k) => typeof chunks?.[k] === 'string')) return false;
  if (chunks.fog_fragment.includes('siegeHaze')) return true;
  const mixLine = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';
  if (!chunks.fog_vertex.includes('vFogDepth = - mvPosition.z;') || !chunks.fog_fragment.includes(mixLine) || !chunks.lights_pars_begin.includes('uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];')) return false;
  const on = '#if defined( USE_FOG ) && ( NUM_SPOT_LIGHT_MAPS > 0 )';
  const f = (x) => x.toFixed(5);
  chunks.fog_pars_vertex += `\n${on}\n\tvarying vec3 vSiegeFogPos;\n#endif\n`;
  chunks.fog_vertex += `\n${on}\n\tvSiegeFogPos = mvPosition.xyz;\n#endif\n`;
  chunks.fog_pars_fragment += `\n${on}\n\tvarying vec3 vSiegeFogPos;\n#endif\n`;
  // 只有算光照的材质（标准、Lambert、Phong……）才有 spotLights：在光照参数片段末尾立一个记号
  chunks.lights_pars_begin += '\n#define SIEGE_LIT 1\n';
  const haze = `
	#if defined( SIEGE_LIT ) && ( NUM_SPOT_LIGHT_MAPS > 0 ) && ! defined( FOG_EXP2 )
	{ // siegeHaze：手电在雾里的散射（blackout / atmosphere.js）
		#if NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS > 0
		SpotLight sgT = spotLights[ 0 ];
		#else
		SpotLight sgT = spotLights[ NUM_SPOT_LIGHT_SHADOWS ];
		#endif
		float sgL = length( vSiegeFogPos );
		vec3 sgV = vSiegeFogPos / max( sgL, 1e-4 );
		float sgR = min( sgL, ${f(H.reach)} );
		float sgJ = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
		float sgSum = 0.0;
		for ( int sgI = 0; sgI < ${H.steps | 0}; sgI ++ ) {
			float sgU = ( float( sgI ) + sgJ ) / ${f(H.steps)};
			float sgD = sgR * sgU * sgU;
			vec3 sgW = sgV * sgD - sgT.position;
			float sgDist = length( sgW );
			float sgC = dot( sgW / max( sgDist, 1e-3 ), sgT.direction ) * -1.0;
			float sgCone = smoothstep( sgT.coneCos, sgT.penumbraCos, sgC );
			float sgCore = smoothstep( mix( sgT.coneCos, 1.0, 0.8 ), 1.0, sgC );
			sgSum += sgCone * ( 0.22 + 0.78 * sgCore ) * sgU / max( sgDist, 1.0 );
		}
		sgSum *= 2.0 * sgR / ${f(H.steps)} * ${f(H.density)} * clamp( ${f(H.open)} / max( fogFar, 1.0 ), 0.0, 1.0 );
		gl_FragColor.rgb += sgT.color * sgSum;
	}
	#endif`;
  chunks.fog_fragment = chunks.fog_fragment.replace(mixLine, mixLine + haze);
  return true;
}
export const HAZE_PATCHED = patchTorchHaze(THREE.ShaderChunk, MOBILE ? { ...ATMOS.haze, steps: ATMOS.haze.mobileSteps } : ATMOS.haze);

/** 灰尘点在光锥里有多亮（0–1）：离灯 d 米、和光轴夹角的余弦 c、锥角余弦 coneCos。纯函数（着色器里同样的算式） */
export function moteGlow(d, c, coneCos) {
  if (!(d > 0)) return 0;
  const t = Math.max(0, Math.min(1, (c - coneCos) / (1 - coneCos)));
  const cone = t * t * (3 - 2 * t);
  return cone * Math.min(1, 1.6 / Math.max(0.5, d));
}

/**
 * scene：场景；camera：镜头；torch：手电那盏聚光灯（blackout.light）；low：手机档（灰尘少一半）。
 * 返回 { points, update(dt, level)（level：停电的程度 0–1）, dispose() }
 */
export function createDust({ scene, camera, torch, low = false, A = ATMOS.dust, rng = Math.random }) {
  const n = low ? A.lowCount : A.count, pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos[i * 3] = rng() * A.box; pos[i * 3 + 1] = rng() * A.box; pos[i * 3 + 2] = rng() * A.box; seed[i] = rng(); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const U = {
    uCam: { value: new THREE.Vector3() }, uBox: { value: A.box }, uTime: { value: 0 }, uDrift: { value: A.drift },
    uTorch: { value: new THREE.Vector3() }, uAxis: { value: new THREE.Vector3(0, 0, -1) }, uCone: { value: Math.cos(torch?.angle ?? 0.7) },
    uColor: { value: new THREE.Color() }, uSize: { value: A.size }, uGain: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    name: 'siege-dust', uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: true,
    vertexShader: /* glsl */`
      attribute float seed; uniform vec3 uCam, uTorch, uAxis; uniform float uBox, uTime, uDrift, uCone, uSize, uGain; varying float vGlow;
      void main() {
        // 在方盒里绕圈：盒子跟着镜头走，点在盒子里取模（不用每帧改顶点）；各自慢慢飘、上下起伏
        vec3 drift = vec3( sin( seed * 41.0 + uTime * 0.13 ), sin( seed * 17.0 + uTime * 0.09 ) * 0.6 - 0.15, cos( seed * 29.0 + uTime * 0.11 ) ) * uDrift * uTime;
        vec3 p = mod( position + drift - uCam + 0.5 * uBox, uBox ) - 0.5 * uBox + uCam;
        p.y += sin( uTime * ( 0.4 + seed ) + seed * 6.28 ) * 0.04;
        vec3 w = p - uTorch; float d = length( w ), c = dot( w / max( d, 1e-3 ), uAxis );
        float t = clamp( ( c - uCone ) / ( 1.0 - uCone ), 0.0, 1.0 );
        float edge = 1.0 - smoothstep( 0.35 * uBox, 0.5 * uBox, length( p - uCam ) ); // 盒子边上淡出，绕回来时不跳
        float tw = 0.55 + 0.45 * sin( uTime * ( 1.3 + seed * 2.0 ) + seed * 40.0 );     // 翻转时一闪一闪
        vGlow = t * t * ( 3.0 - 2.0 * t ) * min( 1.0, 1.6 / max( 0.5, d ) ) * edge * tw * uGain;
        vec4 mv = viewMatrix * vec4( p, 1.0 );
        gl_Position = projectionMatrix * mv;
        gl_PointSize = vGlow > 0.002 ? clamp( uSize * ( 0.5 + seed ) / max( 0.2, - mv.z ), 1.0, 9.0 ) : 0.0;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; varying float vGlow;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot( q, q ); if ( r > 1.0 ) discard;
        gl_FragColor = vec4( uColor * vGlow * ( 1.0 - r ) * ( 1.0 - r ), 1.0 );
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'siege-dust'; points.frustumCulled = false; points.renderOrder = 6; points.visible = false;
  points.raycast = () => {};
  scene.add(points);
  const tp = new THREE.Vector3(), tt = new THREE.Vector3();
  return {
    points, uniforms: U,
    update(dt, level = 0) {
      U.uTime.value = (U.uTime.value + dt) % 3600;
      const on = level > 0.01 && !!torch?.visible && torch.intensity > 0;
      points.visible = on; if (!on) return;
      camera.getWorldPosition(U.uCam.value);
      torch.getWorldPosition(tp); torch.target.getWorldPosition(tt);
      U.uTorch.value.copy(tp); U.uAxis.value.copy(tt).sub(tp).normalize();
      U.uCone.value = Math.cos(torch.angle);
      U.uColor.value.copy(torch.color); U.uGain.value = A.gain * level * torch.intensity / 7;
    },
    dispose() { points.removeFromParent(); geo.dispose(); mat.dispose(); },
  };
}
