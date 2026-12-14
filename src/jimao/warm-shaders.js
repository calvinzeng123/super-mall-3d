// 开局前预热着色器：只按游戏真正画的两种状态各编一遍，不多编。
//
// 游戏每帧画两遍（run.js）：
//  - 世界：画进调色的离屏图（grade.js）：不做色调映射、线性输出；灯是世界那几盏（太阳、半球、四盏点光，
//    丧尸围城再加手电，高档位再加应急灯、队友的手电）；带雾
//  - 枪那一层（VIEW_LAYER）：同一张离屏图，枪自己的相机；灯是这一层的（太阳、半球、四盏点光、三盏枪灯）；不带雾
// three 的着色器程序按「材质 + 这几样状态」各编一份，状态对不上的话第一帧照样要重编。
// 以前是 compile(scene, camera) + compile(scene, viewCamera)：两遍都没绑离屏图（按直接上屏编，每种材质多一份带色调映射的），
// 第二遍还把整个商场的材质按枪那层的灯又编了一遍。手机上量到 357 个程序，真用到的一百出头；每个编几十到上百毫秒，还占显存。

/** root 下面能画的东西（网格、点、线、精灵）里，这台相机的图层看得见的那些。藏着的也算：以后会出来（敌人、特效、任务物件） */
export function drawablesFor(root, layers) {
  const out = [];
  root.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.layers.test(layers)) out.push(o); });
  return out;
}

/**
 * 只编 objects 这一批的材质；灯从 scene 里收（显示着的、相机图层看得见的），雾、环境图也按 scene 的。
 * three 的 compile(scene, camera, targetScene) 对第一个参数 traverse 一遍编材质、traverseVisible 一遍收灯：
 * 给它一个只列出这批物体、自己不带灯的「场景」，灯就只从 targetScene 收一遍（直接传真的子树进去，子树里的灯会被算两遍）。
 * 依赖 three 0.170.0 的 compile 实现（package.json 钉死了版本，升级时对一遍）
 */
export function compileSubset(renderer, objects, camera, scene) {
  const subset = { traverse(fn) { for (const o of objects) fn(o); }, traverseVisible() {} };
  return renderer.compile(subset, camera, scene);
}

/**
 * 等这些材质的着色器程序在显卡那边编完、链接好（不卡主线程：每隔 every 毫秒问一次，最多等 timeout 毫秒）。
 * 浏览器有 KHR_parallel_shader_compile 时 three 的 program.isReady() 可以不卡地问「编完没有」；没有这个扩展时它直接答「好了」，这里马上返回，
 * 和以前一样把等待留到第一帧（three 自己的 compileAsync 也是这么处理的）。
 * 不等的话：第一帧画到每个新程序都要停下来等它链接完（three 第一次用程序时要读链接日志、取 uniform 位置），
 * 手机上一百多个程序就是好几秒卡在一帧里，加载画面也跟着定住。返回 { waitedMs, pending }
 */
export function programsReady(renderer, materials, { timeout = 10000, every = 16, now = () => performance.now(), wait = (fn, ms) => setTimeout(fn, ms) } = {}) {
  const left = new Set(materials), t0 = now();
  return new Promise((resolve) => {
    const check = () => {
      for (const m of left) {
        const program = renderer.properties.get(m)?.currentProgram;
        if (!program || program.isReady()) left.delete(m);
      }
      const waited = now() - t0;
      if (!left.size || waited >= timeout) resolve({ waitedMs: Math.round(waited), pending: left.size });
      else wait(check, every);
    };
    check();
  });
}

/**
 * 预热：bind() 绑上世界那一遍的画布（调色的离屏图）；lights：编的时候临时加进场景的灯（开打以后才建的那几盏，凑齐盏数用，编完拿走）；
 * show / hide：编的时候临时显示 / 藏起的灯（手电：丧尸围城开着，零点突围关着）。编完一切还原（画布、雾、灯）。
 * 返回 { world, view, programs, materials }：两遍各编了几种材质、渲染器现在一共有几个着色器程序、编过的材质（交给 programsReady 等它们编完）
 */
export function warmShaders({ renderer, scene, camera, viewCamera, bind = null, lights = [], show = [], hide = [] }) {
  const prevTarget = renderer.getRenderTarget(), fog = scene.fog;
  const toggled = [...show, ...hide], was = toggled.map((o) => o.visible);
  for (const o of show) o.visible = true;
  for (const o of hide) o.visible = false;
  for (const l of lights) scene.add(l);
  let world = 0, view = 0;
  const materials = new Set();
  try {
    bind?.();
    const a = compileSubset(renderer, drawablesFor(scene, camera.layers), camera, scene);
    world = a.size; for (const m of a) materials.add(m);
    scene.fog = null; // 枪那一遍不带雾（run.js 的 drawView）
    const b = viewCamera ? compileSubset(renderer, drawablesFor(scene, viewCamera.layers), viewCamera, scene) : new Set();
    view = b.size; for (const m of b) materials.add(m);
  } finally {
    scene.fog = fog;
    for (const l of lights) { l.removeFromParent(); l.dispose?.(); }
    toggled.forEach((o, i) => { o.visible = was[i]; });
    renderer.setRenderTarget(prevTarget);
  }
  return { world, view, programs: renderer.info.programs?.length || 0, materials };
}
