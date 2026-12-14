// 雾外面的东西不画。
// 丧尸围城停电时雾 5 米起、62 米就全黑了（blackout.js 的 BLACKOUT.fog），可相机的远平面还是 12 公里：
// 雾后面整个园区的楼、路、远景照样一个个做视锥判断、提交绘制（量到在商场三层每帧 3700 次绘制，远平面收到雾的尽头只剩 1900 次）。
// 线性雾在「视线方向的深度」到 fog.far 时已经全是雾色，远平面收到那里（加一点余量），凡是被裁掉的本来画出来也只是一片雾色。
// 天空球、星星是围着相机的大球（半径 6000 / 3000 米），只按方向上色、不吃雾：缩到远平面以内，大小变了颜色一样。
// 唯一的差别：雾色的远处轮廓后面露出的是夜空（停电时夜空的下半边 #0a0e17，雾色 #06080b，几乎看不出）。

const radii = new WeakMap();
/** 球的半径（几何体的包围球；拿不到就 null） */
function radiusOf(o) {
  let r = radii.get(o);
  if (r === undefined) {
    const g = o.geometry;
    try { if (g && !g.boundingSphere) g.computeBoundingSphere(); } catch { /* 顶点数组已经释放了 */ }
    r = g?.boundingSphere?.radius > 0 ? g.boundingSphere.radius + g.boundingSphere.center.length() : null;
    radii.set(o, r);
  }
  return r;
}

/** 这一帧的远平面该收到多少米；不用收（没有线性雾、雾比远平面还远）时给 null。纯函数 */
export function fogFar(fog, near, far, { margin = 1.08, pad = 2 } = {}) {
  if (!fog || fog.isFogExp2 || !(fog.far > 0)) return null;
  const want = Math.max(near * 4, fog.far * margin + pad);
  return want < far ? want : null;
}

/**
 * 画世界之前调：远平面收到雾的尽头，天空球、星星缩进远平面以内。返回还原函数（不用收时是 null）。
 * 天空球的半径拿不到（几何体数组已释放、又没有包围球）就不收：宁可不省，不能把天空裁掉
 */
export function cullToFog({ camera, fog, sky = null, stars = null }) {
  const far = fogFar(fog, camera.near, camera.far);
  if (far == null) return null;
  const domes = [];
  for (const o of [sky, stars]) {
    if (!o) continue;
    const r = radiusOf(o);
    if (r == null) return null;
    domes.push([o, o.scale.x, r]);
  }
  const keep = camera.far;
  camera.far = far; camera.updateProjectionMatrix();
  for (const [o, s, r] of domes) o.scale.setScalar(s * Math.min(1, (far * 0.9) / (r * s)));
  return () => {
    camera.far = keep; camera.updateProjectionMatrix();
    for (const [o, s] of domes) o.scale.setScalar(s);
  };
}
