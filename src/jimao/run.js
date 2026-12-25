// 「零点突围 · ZERO HOUR」模式（原游戏叫「几猫」）：地图用我们现有的 FPS 地图（一期、酒店、公寓），其余全部用用户自己的「几猫」游戏：
// 步枪和双手、手感、声音、弹孔火花弹壳、界面、菜单、操作、任务流程。
// 游戏代码原样抽在 vendor/game.js（scripts/jimao/build-vendor.mjs 生成）；这里只是接线：
//   上下文对象 G（原游戏各模块共用的那一个）里的渲染器、场景、相机换成我们的，
//   物理换成 physics.js（在我们的导航网格上实现原游戏的同一套接口），关卡数据从我们的任务布局来。
import * as THREE from 'three';
import * as J from './vendor/game.js';
import { UI_CSS } from './vendor/ui-css.js';
import { THEME_CSS } from './ui/theme.js';
import { createUiPrefs } from './ui/prefs.js';
import { createPrefRows } from './ui/prefs-rows.js';
import { HUD_CSS } from './ui/hud.css.js';
import { NARRATIVE_CSS } from './ui/narrative.css.js';
import { NAV_CSS } from './ui/nav.css.js';
import { MENUS_CSS } from './ui/menus.css.js';
import { createMapPhysics } from './physics.js';
import { createGrade } from './grade.js';
import { createTouchStick, inStickZone, stickOrigin, TOUCH_STICK_CSS } from './touch-stick.js';
import { createKeybinds, KEYS_CSS, KEY_ACTIONS, keysFor, keyLabel } from './keybinds.js';
import { createSettingsPage, SETTINGS_CSS } from './settings-page.js';
import { createDiag, DIAG_CSS } from './diag.js';
import { createLiftControl, LIFT_CSS } from './lift.js';
import { applyCover, locCard, COVER_CSS } from './cover.js';
import { playIntro } from './intro.js';
import { createLayoutEditor, LAYOUT_CSS } from './layout-editor.js';
import { addSoldiers } from './soldier.js';
import { buildNav, landAt, clear } from '../layout/nav.js';
import { distToPolyEdge, toW } from '../layout/geom.js';
import { FPS_MISSION } from '../fps/mission-layout.js';
import { createMissionDirector, OPS_SITES, EXTRACTIONS } from './missions.js';
import { rideFootprint } from './ride-vehicles.js';
import { createAmmoSupply } from './ammo.js';
import { createRouteGuide } from './guide.js';
import { createPathfinder, PATH } from './pathfinder.js';
import { createTuning, TUNING_CSS } from './tuning.js';
import { createActions, ACTIONS_CSS } from './actions.js';
import { createMinimap, MINIMAP_CSS } from './minimap.js';
import { createHudLayout, HUD_LAYOUT_CSS } from './hud-layout.js';
import { createScore, SCORE_CSS } from './score.js';
import { createPickupFx, PICKUP_CSS } from './pickup.js';
import { registerDressing, buildDressing } from './dressing.js';
import { createArsenal, ARSENAL_CSS } from './arsenal.js';
import { rifleTextureCap } from './rifle-view.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FPS_MODEL_ASSETS } from '../fps/model-data.js';
import { fetchBinary } from '../render/fetch-binary.js';
import { createCutscenes, CUT, CUTSCENE_CSS } from './cutscene.js';
import { createStairControl, STAIRS_CSS } from './stairs.js';
import { addZombies } from './zombie.js';
import { createSiege, SIEGE_CSS } from './siege.js';
import { createSupplies, MEDIC_CSS } from './supplies.js';
import { createSquad, SQUAD_CSS } from './squad.js';
import { createHealthBars, BARS_CSS } from './healthbars.js';
import { createRouteDressing } from './route-dressing.js';
import { createViewLight } from './view-light.js';
import { createBlackout } from './blackout.js';
import { loadZombieKit } from './zombie-skin.js';
import { HELI_ORBIT } from './ride-paths.js';
import { DOOR_GUN_CSS } from './door-gun.js';
import { createRoofGun, ROOF_GUN_CSS } from './roof-gun.js';
import { VEHICLE_HP_CSS } from './vehicle-damage.js';
import { MOBILE, MEM } from '../render/device.js';
import { createCoop, holdsForLobby, LOBBY_CSS } from './coop/coop.js';
import { returnToTitle } from '../title/route.js';
import { createHome, HOME_CSS } from './home.js';
import { createCoopRules, RULES_CSS } from './coop/rules.js';
import { createPerks } from './perk-run.js'; // [perks] 通关技能（第十轮）
import { createDust } from './atmosphere.js'; // 停电里的空气：手电光柱（雾片段补丁，导入时打上）、灰尘
import { createSquadTorches, squadLightCount } from './squad-torches.js';
import { createEmergencyLights, emergencyLightCount } from './emergency-lights.js';
import { warmShaders, programsReady } from './warm-shaders.js';
import { cullToFog } from './fog-cull.js';

/** 标题是四个字（原游戏是两个字）：字号收小、不换行，手机横屏按高度算 */
const TITLE_CSS = `
.m-word { font-size: clamp(40px, 7.6vw, 108px) !important; white-space: nowrap !important; letter-spacing: .1em !important; }
@media (max-width: 700px) { .m-word { font-size: clamp(34px, 10vw, 60px) !important; } }
@media (max-height: 500px) { .m-word { font-size: clamp(30px, 12vh, 60px) !important; } }
/* 开始界面上下的电影黑边去掉：在手机、折叠屏上看起来像是没全屏 */
.m-bars { display: none !important; }
`;
/** 封面背景镜头的起点（一期 1F 大中庭）、朝向和仰看的高度 */
export const TITLE_SHOT = Object.freeze({ x: -135, y: 0, z: -98, yaw: 2.3, rise: 5.5 });
/** 原游戏的画质名 → 我们的画质档位 */
const VENDOR_TIER = Object.freeze({ low: 'low', medium: 'balanced', high: 'high', ultra: 'ultra' });
/** 玩家在原游戏设置里选过的画质（auto 或没选过返回 null） */
/** 手机上枪和材质的贴图最多 1024：2048 那套要多占约 80MB 显存，iOS 容易回收（手机屏幕上看不出差别） */
const capTex = (q) => (MOBILE && q && q.tex > 1024 ? { ...q, tex: 1024 } : q);
function safeStorage() { try { return window.localStorage; } catch { return null; } }
function savedVendorQuality() {
  try { const q = JSON.parse(localStorage.getItem('saltline.settings.v1') || '{}').quality; return VENDOR_TIER[q] ? q : null; } catch { return null; }
}
/** HUD 上弹药箱的标记：绿色 */
const SUPPLY_CSS = `
.h-cm.supply, .h-wm.supply { color: #7dffb0; }
.h-cm.supply i, .h-wm.supply i { background: #7dffb0; }
.h-cm.enemy, .h-wm.enemy { color: #ff5a4a; }
.h-cm.enemy i, .h-wm.enemy i { background: #ff5a4a; }
.h-wm.enemy span, .h-wm.enemy b { display: none; }
.h-cm.hunt, .h-wm.hunt { color: #ff5a4a; }
.h-cm.hunt i, .h-wm.hunt i { background: #ff5a4a; }
.h-wm.hunt b { display: none; }
/* 拆弹任务的计时牌 */
.jm-bomb-clock { position: absolute; left: 50%; top: calc(78px + var(--sat, 0px)); transform: translateX(-50%); z-index: 3; padding: 5px 14px 6px; background: rgba(40, 8, 6, .72); border: 1px solid rgba(255, 90, 74, .7); color: #ff7a6c; font: 700 20px/1 var(--f-mono, monospace); letter-spacing: .12em; pointer-events: none; }
.jm-bomb-clock.hurry { color: #fff; background: rgba(170, 24, 16, .85); font-size: 24px; animation: jm-bomb-blink .5s steps(2) infinite; }
@keyframes jm-bomb-blink { 50% { opacity: .55; } }
`;
/** 枪画在单独的一层，用自己的相机（视角固定 54°）在世界之后再画一遍，永远不会插进墙里。 */
const VIEW_LAYER = 3;
/** 原游戏的灯光按它自己的亮度标定（太阳 9）；我们的太阳是 2.1，枪口闪光等点光源按这个比例缩。 */
const LIGHT_SCALE = 2.1 / 9;

/** 丧尸围城里枪的真模型晚点加载：开局玩稳了 settle 秒（和 render/device.js 的 BOOT.settle 一样），或者走到第 stage 步（拿撬棍那一步；手枪在第 8 步） */
export const GUN_DEFER = Object.freeze({ settle: 20, stage: 2 });

export async function createJimaoGame(app, { onProgress = () => {} } = {}) {
  const { camera, renderer, ctx, scene } = app;
  const params = Object.fromEntries(new URLSearchParams(location.search));
  app.cancelFlight?.(); app.controls.enabled = false; app.state.labels = false; app.state.flows = false;

  // ---- 原游戏的地图常量：海、码头、地面那几个值改到够不着，免得「掉进海里」的救援把地下室当成海 ----
  Object.assign(J.LEVEL_BOUNDS, { groundY: -1e4, seaY: -1e4, quayX: 1e9 });
  J.LEVEL_BOUNDS.min.set(-1e5, -1e4, -1e5); J.LEVEL_BOUNDS.max.set(1e5, 1e4, 1e5);

  // 进这个模式之前场景里已有的东西（商场本身）：后面加进来的都是游戏的（预热着色器时用来区分）
  const mallChildren = new Set(scene.children);

  // ---- 界面层 ----
  const style = document.createElement('style'); style.textContent = UI_CSS + LAYOUT_CSS + TITLE_CSS + DOOR_GUN_CSS + SUPPLY_CSS + MEDIC_CSS + SQUAD_CSS + BARS_CSS + VEHICLE_HP_CSS + TOUCH_STICK_CSS + DIAG_CSS + KEYS_CSS + LIFT_CSS + COVER_CSS + TUNING_CSS + ACTIONS_CSS + MINIMAP_CSS + SCORE_CSS + ARSENAL_CSS + CUTSCENE_CSS + STAIRS_CSS + SIEGE_CSS + ROOF_GUN_CSS + PICKUP_CSS + LOBBY_CSS + RULES_CSS + HUD_LAYOUT_CSS + HOME_CSS + SETTINGS_CSS + THEME_CSS + HUD_CSS + NARRATIVE_CSS + NAV_CSS + MENUS_CSS; document.head.append(style);
  const ui = document.createElement('div'); ui.id = 'ui'; document.body.append(ui);
  // 界面偏好（字幕大小 / 底、界面缩放 / 透明度、小地图转不转）：落成 #ui 上的 CSS 变量和 data- 属性，设置页写、各区读（ui/prefs.js）
  const uiPrefs = createUiPrefs(), unprefs = uiPrefs.apply(ui);
  // 手机上第一次摸屏幕以前就按触屏排布 HUD：原游戏等到第一次 touchstart 才加 is-touch，开场那段字幕会先按电脑的位置压在任务栏上
  if (MOBILE) document.documentElement.classList.add('is-touch');

  // ---- 共享上下文 ----
  const viewCamera = new THREE.PerspectiveCamera(J.PLAYER.viewFov || 54, camera.aspect, 0.01, 10);
  viewCamera.layers.set(VIEW_LAYER);
  scene.add(camera); // 枪挂在相机下面，相机得在场景里
  const lights = [];
  for (let i = 0; i < 4; i++) {
    const l = new THREE.PointLight(0xffffff, 0, 12, 2); l.userData = { busy: false, ttl: 0, dur: 0, peak: 0, persistent: false };
    l.layers.enable(VIEW_LAYER); scene.add(l); lights.push(l);
  }
  const lightPool = {
    flash(pos, color = 0xffc880, intensity = 30, range = 10, dur = 0.06) {
      const l = lights.find((q) => !q.userData.busy) || lights.filter((q) => !q.userData.persistent).sort((a, b) => a.userData.ttl - b.userData.ttl)[0];
      if (!l) return;
      l.position.copy(pos); l.color.set(color); l.distance = range; l.intensity = intensity * LIGHT_SCALE;
      Object.assign(l.userData, { busy: true, ttl: dur, dur, peak: intensity * LIGHT_SCALE, persistent: false });
    },
    acquire() {
      const l = lights.find((q) => !q.userData.busy);
      if (!l) return null;
      l.userData.busy = l.userData.persistent = true; l.intensity = 0;
      return { light: l, release() { l.userData.busy = l.userData.persistent = false; l.intensity = 0; } };
    },
    update(dt) {
      for (const l of lights) { const u = l.userData; if (!u.busy || u.persistent) continue; u.ttl -= dt; if (u.ttl <= 0) { u.busy = false; l.intensity = 0; } else l.intensity = u.peak * (u.ttl / u.dur); }
    },
  };
  // 太阳和半球光也照到枪上
  for (const o of [app.env?.sun, app.env?.hemi]) o?.layers.enable(VIEW_LAYER);
  const resolution = new THREE.Vector2();
  const render = {
    renderer, scene, camera, viewCamera, lightPool, resolution, exposure: 1,
    // 原游戏的调色参数（受伤、低血量、开镜、闪白、黑场、饱和度），由 grade.js 画出来
    post: { damage: 0, lowHealth: 0, ads: 0, flash: 0, fade: 0, saturation: 1, focusDist: 0, shake: 0, wet: 0 },
    addPrePass() {}, onLevelReady() {}, frame() {}, renderWorld() {}, stats: () => ({}),
    // 原游戏设置面板里切画质（低 / 中 / 高 / 极致）：接到我们的画质档位（流畅 / 均衡 / 精细 / 极致），
    // 分辨率、阴影、HDR 光影、柔光、环境光遮蔽、室内灯、贴图、模型细节都跟着变（以前这里是空函数，切了没反应）
    // 只改这一局（persist: false）：原游戏自己存了档位，不再顺带改掉漫游存的画质
    setQuality(preset) {
      G.quality = capTex({ ...preset });
      const tier = VENDOR_TIER[preset?.name];
      if (tier) app.setQuality(tier, { persist: false });
      // 换了一档画面质量：性能微调回到这一档的默认值
      G.tuning?.resetToTier();
    },
  };
  const G = {
    THREE, params, events: J.createEvents(), rng: J.createRng(+(params.seed || 4207)), time: { t: 0, dt: 0, frame: 0, real: 0 },
    // 开局按玩家上次在设置里选的档位（原游戏存在 saltline.settings.v1）：枪、材质的贴图分辨率在开局时就按它生成
    quality: capTex(J.resolveQuality(params.q || savedVendorQuality() || (MOBILE ? 'low' : 'medium'))), render, renderer, scene, camera, viewCamera,
    uiPrefs,
  };
  window.__G = G;
  // 画面档位跟原游戏存的档位走；手机上没选过就按流畅（不跟着漫游存的那一档，免得漫游选了极致、这里开局就很重）
  { const q = params.q || savedVendorQuality() || (MOBILE ? 'low' : null); if (VENDOR_TIER[q]) app.setQuality(VENDOR_TIER[q], { persist: false }); }

  onProgress('正在生成涂装、锈迹与金属表面', 0.05);
  G.mats = await J.createMats(G);
  if (G.mats.uniforms?.wet) G.mats.uniforms.wet.value = 0; // 商场里没有雨

  onProgress('正在接入地图碰撞', 0.25);
  addCover(ctx);
  // 战术布置（dressing.js）：任务地点周围的沙袋墙和隔离墩，导航里是实心障碍
  registerDressing(ctx.layout);
  const dressing = buildDressing(scene, ctx.layout);
  // 住宅楼的门禁全部释放（紧急状态，和消防联动一个道理）：北区塔楼的楼梯间、电梯厅才走得进去；门扇也摆成开着的
  const nav = buildNav(ctx.layout, { gates: 'open' });
  for (const g of nav.gates?.values?.() || []) ctx.accessGates?.set?.(g.id, true);
  G.physics = createMapPhysics(nav);
  // 分帧寻路（pathfinder.js）：敌人、路线指引的寻路都排队，每帧只算几毫秒；跨层连接表在加载画面里先建好
  const pathfinder = createPathfinder(nav);
  pathfinder.prepare();
  G.physics.pathfinder = pathfinder; G.pathfinder = pathfinder;
  G.input = J.createInput(G);
  G.level = buildLevel(ctx, nav);
  G.backdrop = J.stubs.backdrop();
  G.ground = { stub: true, update() {}, wetnessAt: () => 0, isPuddle: () => false };

  onProgress('正在加载弹道与烟雾', 0.4);
  G.fx = await guarded('fx', () => J.createFx(G));
  onProgress('正在合成枪声与环境声', 0.55);
  G.audio = params.noaudio ? J.stubs.audio() : await guarded('audio', () => J.createAudio(G));
  G.player = J.createPlayer(G);
  G.combat = J.createCombat(G);
  onProgress('正在检查制式步枪', 0.75);
  G.weapon = await J.createWeapon(G);
  G.weapon.setWetness?.(0);
  // 枪（相机下面的所有东西）挪到自己那一层
  camera.traverse((o) => { if (o !== camera) o.layers.set(VIEW_LAYER); });
  // 第二把枪和刀（arsenal.js）：G.weapon 换成「当前武器」，原来的步枪留在 G.rifle；G.arms 给翻越用（把枪放低）
  G.rifle = G.weapon;
  G.weapon = createArsenal(G, { camera, layer: VIEW_LAYER, ui });
  // 枪那一层的专用打光（view-light.js）：主光 + 轮廓光 + 一点补光，只照枪，停电时更要靠它——不然贴图再细也是一团黑
  const viewLight = createViewLight({ camera, layer: VIEW_LAYER });
  if (params.gunlight !== undefined) viewLight.scale = +params.gunlight || 0; // ?gunlight=0 关掉对比
  G.viewLight = viewLight;
  G.arms = G.weapon;
  // 三把枪的真模型（手枪、M4A1 步枪、冲锋枪，GLB 一共 5.7 MB，贴图解开二十多张）：零点突围开局就要用，马上加载；
  // 丧尸围城开局手里只有刀（手枪在二层、步枪在一层武器柜），等开局玩稳了（GUN_DEFER.settle 秒）或者走到 GUN_DEFER.stage 那一步再加载——
  // 不跟着进场那一下一起解贴图，手机上进模式的内存峰值低一截（iOS 内存超限直接关页面）。见下面 siege 建好以后的 scheduleGuns
  let gunsLoaded = false;
  const loadGuns = () => {
    if (gunsLoaded) return; gunsLoaded = true;
    // 一把一把来：上一把解完、换上了再取下一把（以前手枪、步枪一起解，冲锋枪 1.5 秒后跟上，几份贴图、GLB 同时摊在内存里，峰值高一截）
    let line = Promise.resolve();
    const next = (job) => { line = line.then(job).catch(() => {}).then(() => new Promise((r) => setTimeout(r, 250))); };
    // 手枪换上带贴图的真模型（2 MB，后台加载；加载不出来就用 arsenal.js 里手搭的那把，不影响开打）
    { const rec = !params.boxgun && FPS_MODEL_ASSETS.find((a) => a.id === 'pistol'), arsenal = G.weapon;
      if (rec) next(() => fetchBinary(rec.url, { label: '手枪模型' }).then((data) => new GLTFLoader().parseAsync(data, ''))
        .then((gltf) => { if (G.weapon === arsenal) arsenal.skinPistol(gltf.scene, undefined, { sliced: true }); }) // sliced：贴图一帧处理一种材质，不卡一下长的
        .catch((e) => console.warn('[零点突围] 手枪模型没加载出来，用简化模型', e))); }
    // 新步枪（rifle-view.js）：M4A1 真模型（0.8 MB），手臂借下面冲锋枪模型上那双——两个都加载好才换上，之前是原来那把步枪。
    // 贴图按内存档位：电脑 1024，手机省内存 / 标准档 512。?oldrifle=1 不换（对比用）
    { const rec = !params.boxgun && !params.oldrifle && FPS_MODEL_ASSETS.find((a) => a.id === 'm4a1'), arsenal = G.weapon;
      if (rec) next(() => fetchBinary(rec.url, { label: '步枪模型' }).then((data) => new GLTFLoader().parseAsync(data, ''))
        .then((gltf) => { if (G.weapon === arsenal) arsenal.skinRifle(gltf, { textureCap: rifleTextureCap(MEM, G.quality) }); })
        .catch((e) => console.warn('[零点突围] 新步枪模型没加载出来，用原来那把', e))); }
    // 冲锋枪（丧尸围城里捡得到的第四把）：带手臂和换弹动画的真模型，2.9 MB，排在最后；加载不出来就没有这把枪
    { const rec = !params.boxgun && FPS_MODEL_ASSETS.find((a) => a.id === 'rifle'), arsenal = G.weapon;
      if (rec) next(() => fetchBinary(rec.url, { label: '冲锋枪模型' }).then((data) => new GLTFLoader().parseAsync(data, ''))
        .then((gltf) => { if (G.weapon === arsenal) arsenal.skinSmg(gltf); })
        .catch((e) => console.warn('[零点突围] 冲锋枪模型没加载出来', e))); }
  };
  // 敌人：原游戏的机械飞鸥、机械猎犬，加上真人敌人「武装劫持者」（soldier.js，登记进同一个敌人模块）
  onProgress('正在部署敌人', 0.85);
  G.enemies = await guarded('enemies', () => J.createEnemies(G));
  // 只有真人敌人（武装劫持者）：机械飞鸥（无人机）和机械猎犬不再出场，真人敌人的池子加大到 18 个
  if (G.enemies.debug) addSoldiers(G, G.enemies, { patrolLines: G.level.patrolLines, count: 18 });
  tuneFlow();
  G.hud = J.createHud(G);
  // 随机任务：每局开始（含重开）抽一种任务和撤离方式，摆装置、物品和载具（missions.js）。网址参数 mission= / exit= 可以指定
  // 过场镜头（cutscene.js）：开局从空中推向商场、切进室内起身举枪；撤离时切到机外 / 车外看载具离开。上下遮幅和字幕也在这里
  const roofElev = ctx.layout.levels.find((l) => l.id === EXTRACTIONS.heli.floor)?.elev ?? 30;
  const cuts = createCutscenes(G, { ui, start: G.level.playerStart, eye: J.PLAYER?.eye ?? 1.62, center: HELI_ORBIT.center, roofY: roofElev, post: render.post });
  const director = createMissionDirector(G, { scene, layout: ctx.layout, nav, J, camera, letterbox: cuts.letterbox,
    force: { type: params.mission, exit: params.exit } });
  // 弹药补给（ammo.js）：备弹打完不会自动补，只能捡敌人掉的弹匣、开弹药箱、完成目标；坐车时击倒敌人补车里的弹药
  const ammo = createAmmoSupply(G, { scene, layout: ctx.layout, nav, isRiding: () => director.riding || !!G.roofGun?.active, rideKind: () => director.rideKind });
  // 地面路线指引（guide.js）：脚下一串淡蓝色小箭头指向最近的目标 / 撤离点，坐载具时不画
  const guide = createRouteGuide(G, { scene, layout: ctx.layout, nav, hidden: () => director.riding, pathfinder });
  // 坐电梯（lift.js）：走到电梯门口，按 Z / X（手机上 ▲ ▼）选楼层，停手就出发，真的走进轿厢坐过去；坐载具时不显示
  // stairsHere：电梯口挨着楼梯口、电梯又去不了楼梯能去的方向时（围城爬楼：电梯只到第一道关那层），这一点的 Z / X 让给楼梯（stairs 就在下面建，回调只在每帧更新时调）
  const lift = createLiftControl(G, { nav, layout: ctx.layout, root: ui, hidden: () => director.riding, post: render.post, cars: ctx.elevatorCars, guide, stairsHere: () => stairs.here() });
  // 滑铲、手雷、手机上的蹲 / 近战 / 手雷键、辅助瞄准、自动开火（actions.js）；坐载具、坐电梯时不管
  // 消防楼梯（stairs.js）：每层楼梯口挂楼层牌；站在楼梯口按 Z / X（手机 ▲ ▼）快速上 / 下一层，不用自己绕折返梯（用户反馈绕得头晕）
  const stairs = createStairControl(G, { nav, scene, root: ui, hidden: () => director.riding, post: render.post, lift, blocked: (run, dir) => G.stairBlock?.(run, dir) || null });
  G.stairs = stairs;
  const actions = createActions(G, { scene, nav, ui, storage: safeStorage(), hidden: () => director.riding || lift.riding || stairs.riding || !!G.roofGun?.active });
  G.actions = actions;
  // 小地图 + 下一步提示（minimap.js）：左上角；坐载具时不显示
  const minimap = createMinimap(G, { nav, layout: ctx.layout, ui, guide, hidden: () => director.riding });
  // 手机按键和 HUD 的统一排布（hud-layout.js）：按键图标、左手开火键、目标标记不叠、没有分步时不显示「0/0」
  const hudLayout = createHudLayout(G, ui); G.hudLayout = hudLayout;
  G.minimap = minimap;
  // 丧尸围城（zombie.js、siege.js）：封面上切模式；丧尸另有一池（34 只），任务系统改抽「从商场突围到公寓楼顶」这一局
  const zombies = G.enemies.debug ? addZombies(G, G.enemies) : null;
  // 医疗包、止痛药和地上的补给（supplies.js）：只在丧尸围城里开
  const supplies = zombies ? createSupplies(G, { scene, ui, actions, ammo }) : null;
  G.supplies = supplies;
  const siege = zombies ? createSiege(G, { layout: ctx.layout, nav, scene, ui, zombies, director, runs: stairs.runs, flow: J.GAME_FLOW, storage: safeStorage(), tower: params.tower || null, supplies }) : null;
  if (siege && params.siege !== undefined) siege.enabled = params.siege !== '0';
  if (siege && (params.room || params.mp === '1')) siege.enabled = true; // 联机只在丧尸围城里：带房间码 / 封面联机入口进来时不管 siege 参数
  // 首页主菜单选了模式直接开局（autostart）：游戏里的模式存档也切到所选的（没建丧尸围城时上面的 siege.enabled 写不到，这里补上）
  if (params.autostart && params.siege !== undefined) {
    const on = params.siege !== '0' || !!params.room || params.mp === '1';
    try { safeStorage()?.setItem('jimao-siege', on ? '1' : '0'); } catch { /* 存不了就不存 */ }
  }
  // 撤离楼顶上只画给看的机房、屋顶花园（markSiegeRoofs 登记的 ctx.siegeRoofProps）：开着丧尸围城时藏起来，零点突围照旧
  const siegeRoofProps = () => { for (const g of ctx.siegeRoofProps || []) g.visible = !siege?.enabled; };
  siegeRoofProps();
  G.siege = siege; G.zombies = zombies;
  // 丧尸围城里没有原游戏的「一波一波敌人」，每做完一步弹的「发现敌情 · 南方」是空的（方向也永远是南）：不显示
  { const baseWarn = G.hud?.warn?.bind(G.hud); if (baseWarn) G.hud.warn = (t, ...r) => (siege?.enabled && /^发现敌情/.test(String(t)) ? undefined : baseWarn(t, ...r)); }
  // 枪的真模型什么时候加载（见上面 loadGuns）：不是丧尸围城、从存档点回来、开局玩了 settle 秒、走到第 stage 步，哪个先到算哪个
  let gunTimer = null;
  if (!siege?.enabled || params.guns === 'now') loadGuns(); // ?guns=now：照旧马上加载（量内存对比用）
  else { let played = 0; gunTimer = setInterval(() => {
    if (gunsLoaded) { clearInterval(gunTimer); gunTimer = null; return; }
    if (G.game?.state === 'playing') played++;
    if (!siege.enabled || director.state.restore || played >= GUN_DEFER.settle || (siege.state?.stage ?? 0) >= GUN_DEFER.stage) loadGuns();
  }, 1000); }
  // 两名电脑队友（squad.js）：只在丧尸围城里出场。网址带 ?squad=0 关掉（一个人闯）
  const squad = siege ? createSquad(G, { scene, nav, zombies, siege, director, ui }) : null;
  if (squad) { try { if (safeStorage()?.getItem('jimao-squad') === '0') squad.wanted = false; } catch { /* 读不了就按默认 */ } if (params.squad !== undefined) squad.wanted = params.squad !== '0'; }
  G.squad = squad;
  // 楼顶重机枪台（roof-gun.js）：只在丧尸围城里、这一局那栋楼的楼顶上；架着枪时步枪不更新、不切枪、操作补强不管
  const roofGun = siege ? createRoofGun(G, { scene, nav, siege, director, camera, ui }) : null;
  G.roofGun = roofGun;
  // 血条（healthbars.js）：被打中的丧尸、近处的特殊感染者、队友；巨尸另有屏幕上方的大血条。只在丧尸围城里开
  const bars = zombies ? createHealthBars(G, { scene, camera, zombies, squad, ui }) : null;
  G.bars = bars;
  // 沿途痕迹（route-dressing.js）：血迹、拖痕、弹孔、纸张、警戒线、涂鸦，按这一局的关卡摆；只画玩家所在那一层。只在丧尸围城里有
  const routeDress = siege ? createRouteDressing(G, { scene, nav, layout: ctx.layout, runs: stairs.runs, renderer, explore: () => app.state?.explore }) : null;
  G.routeDress = routeDress;
  // 丧尸换上贴图外形（行人模型改的，后台加载；加载不出来就还是方块人）。网址带 ?boxzombie=1 不换
  if (zombies && !params.boxzombie) loadZombieKit().then((kit) => { if (G.zombies === zombies) zombies.useSkin(kit); else kit.dispose(); }).catch((e) => console.warn('[零点突围] 丧尸模型没加载出来，用简化模型', e));
  G.level.onReset = () => { pathfinder.reset(); director.roll(); siege?.reset(); roofGun?.reset(); squad?.reset(); ammo.reset(); guide.reset(); lift.reset(); stairs.reset(); actions.reset(); minimap.reset(); locCard(document, director.state.mission); };
  G.level.extraMarkers = () => [...ammo.markers(), ...director.markers(), ...(roofGun?.markers() || [])];
  director.roll(); siege?.reset(); roofGun?.reset(); squad?.reset();
  G.missions = director; G.ammo = ammo; G.guide = guide; G.lift = lift;
  G.game = J.createGame(G);
  // 新封面和各菜单页的话术（cover.js）：原游戏的菜单建好以后改版面、改文字，按钮照旧
  const cover = applyCover(document);
  actions.buildUi(); supplies?.buildUi(); squad?.buildUi(); bars?.buildUi();
  // 得分和连杀奖励（score.js）：菜单建好以后搭（结算页要加一行）
  const score = createScore(G, { ui });
  G.score = score;
  const pickup = createPickupFx(G, { scene, camera, ui }); // 拿东西点一下就行：拿到手的小动作（pickup.js）
  { const reset0 = G.level.onReset; G.level.onReset = () => { reset0(); score.reset(); }; }
  locCard(document, director.state.mission);
  // 三人联机（coop/）：只在丧尸围城里。不进房间时什么都不变；进了房间，主机照常跑整局、发快照，客户端的丧尸和队友当木偶（见 coop/coop.js）
  // 首页「联机 · 三人」入口 / 邀请链接（lobbyHold）：不自动开局，停在标题那一步、大厅盖在上面；没进房间就关大厅 → 回首页主菜单
  const lobbyHold = !!siege && holdsForLobby(params);
  const coop = siege ? createCoop(G, { squad, zombies, siege, director, ui, params, storage: safeStorage(), scene, lobbyHold, onExit: () => returnToTitle(window) }) : null;
  G.coop = coop;
  // 联机的玩法规则（coop/rules.js）：倒地互扶、三人全倒结束、资源翻倍、守屋顶加量、直升机两挺机枪 + 机舱里的第三个人。只在房间里有两个以上真人时生效
  const coopRules = coop ? createCoopRules(G, { coop, squad, siege, director, ui }) : null;
  // 封面上的模式切换：零点突围（打武装劫持者，任务随机）/ 丧尸围城（从商场突围到公寓楼顶）
  if (siege) {
    const box = document.querySelector('[data-s="title"] [data-zh="actions"]') || document.querySelector('[data-s="title"] .m-actions');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'jm-mode';
    const paint = () => { b.innerHTML = `<small>模式</small><b>${siege.enabled ? '丧尸围城' : '零点突围'}</b><i>点一下切换</i>`; b.classList.toggle('on', siege.enabled); };
    b.addEventListener('click', (e) => { e.stopPropagation(); if (coop?.inRoom) { G.hud?.message?.('联机房间里只能玩丧尸围城', 2.5); return; } siege.enabled = !siege.enabled; siegeRoofProps(); director.roll(); siege.reset(); roofGun?.reset(); squad?.reset(); locCard(document, director.state.mission); paint(); });
    paint(); box?.parentElement?.insertBefore(b, box);
    // 联机入口：模式按钮旁边一个「联机（三人）」（打开大厅；网址带 ?room=房间码 直接进）
    coop?.entry(box);
    // 暂停菜单里也放一个（开打以后再把房间码发给朋友、离开房间）
    { const r = document.querySelector('[data-s="paused"] [data-act="restart"]'); if (r) coop?.entry(r); }
  }
  // 「返回主菜单」（home.js）：暂停、阵亡、结算页和游戏自己的封面上各一个；联机房间里先确认、退出房间，打到一半先确认进度不存
  const home = createHome(G, { coop, siege, director, exit: () => returnToTitle(window) });
  G.home = home;
  // [perks] 通关技能（perks.js / perk-run.js）：单人通关丧尸围城后转盘抽一个，下一局起生效；联机、零点突围里不生效。枪的代码通过 G.perks 的 rate / spend / num 读
  const perks = createPerks(G, { camera, layer: VIEW_LAYER, ui, storage: safeStorage(), params, roofGun, siege, director, coop: () => coop });
  G.perks = perks;
  // 备用摇杆（touch-stick.js）：Pointer Events 再跟一遍左半边的拇指，原游戏的摇杆这一帧没给出移动时顶上；没按时左下角显示摇杆的位置
  const stick = createTouchStick({ canvas: renderer.domElement, input: G.input, active: () => G.game?.state === 'playing' && !director.riding, root: ui, geometry: () => G.stickGeo?.() });
  async function guarded(name, make) {
    try { return await make(); } catch (error) { console.error(`[零点突围] ${name} 没有加载成功，改用空模块`, error); return J.stubs[name](); }
  }

  // ---- 每帧 ----
  let visibilityKey = '', prefer = null, preferAt = null, preferFrom = null;
  const levelOf = (id) => { const F = nav.floors.get(id); return F?.parentFloor || F?.level?.id || null; };
  /** 人在楼梯、扶梯上，或离梯口不到 16 米：梯子另一头是哪一层（楼层内装先搭那一层）。离开 22 米才放手，免得两部梯子之间来回换 */
  function preferFloor(s) {
    if (s.slope) { const sl = nav.slopeById.get(s.slope.id); if (sl) { prefer = levelOf(sl.low === s.floor ? sl.high : sl.low); preferAt = { x: s.x, z: s.z }; preferFrom = s.floor; return prefer; } }
    if (preferFrom !== s.floor) { prefer = null; preferFrom = s.floor; } // 换了一层：上一层选的不算数
    let best = prefer && preferAt ? Math.hypot(s.x - preferAt.x, s.z - preferAt.z) - 6 : Infinity, pick = null, at = null;
    if (best > 16) { best = 16; prefer = null; }
    for (const sl of nav.floors.get(s.floor)?.slopes || []) {
      const low = sl.low === s.floor, [x, z] = toW(sl.F, low ? 0 : sl.len, 0), d = Math.hypot(x - s.x, z - s.z);
      if (d < best) { best = d; pick = levelOf(low ? sl.high : sl.low); at = { x, z }; }
    }
    if (pick) { prefer = pick; preferAt = at; }
    return prefer;
  }
  function syncVisibility() {
    // 开局的空中镜头不另选楼层：一开场（还黑着）就按人在的那一层搭好，漫游状态下屋顶、外立面本来都画着，切进室内时不用再搭
    const s = G.physics.stateOf(G.player.pos);
    if (!s) return;
    const F = nav.floors.get(s.floor), level = F?.parentFloor || F?.level?.id || null, building = F?.building || null;
    let near = null;
    if (!building) { let best = 24; for (const b of ctx.layout.buildings) { const d = distToPolyEdge([s.x, s.z], b.outline); if (d < best) { best = d; near = b.id; } } }
    const want = preferFloor(s);
    // 正在坐电梯（真轿厢）：显示轿厢正经过的那一层，两头的楼层都留着（漫游模式坐电梯也是这么选的）
    const r = lift.rideInfo, rideLv = r?.car ? levelOf(r.pass) : null;
    const key = r?.car ? `lift/${r.id}/${r.to}/${rideLv}` : `${building}/${level}/${near}/${s.y < -0.5}/${Math.floor(s.x / 24)}/${Math.floor(s.z / 24)}/${want}`;
    if (key === visibilityKey) return;
    visibilityKey = key;
    // 开打以后楼层内装分帧搭（每帧几毫秒）；标题画面、开局前照旧一次搭完
    if (app.floorBuild) app.floorBuild.incremental = G.game?.state === 'playing';
    if (r?.car) {
      const y = nav.floors.get(r.pass)?.y ?? s.y;
      app.state.explore = { building, level: rideLv || level, near, metro: false, under: y < -0.5, position: { x: s.x, z: s.z }, prefer: levelOf(r.to), elevator: { id: r.id, from: levelOf(r.from), to: levelOf(r.to) } };
    } else app.state.explore = { building, level, near, metro: false, under: s.y < -0.5, position: { x: s.x, z: s.z }, prefer: want && want !== level ? want : null };
    app.refresh();
  }
  // 每个模块各自兜住报错（只打一次控制台）；报错的名字和第一条消息留在 run.err / run.msg，诊断面板里能看到
  const fail = (name, e, what) => { if (!run.err[name]) { run.err[name] = 1; run.msg[name] = String(e?.message || e).slice(0, 60); console.error(`[零点突围] ${what}`, e); } };
  const run = (name, dt) => { const m = G[name]; if (m?.update) try { m.update(dt); } catch (e) { fail(name, e, `${name}.update 出错`); } };
  run.err = {}; run.msg = {};
  // 帧率掉到 20 以下时，每帧的步长封顶 0.05 秒会让人走得比实际时间慢（10fps 只剩一半速度）：
  // 只有玩家按真实间隔（最多 0.15 秒）分几小步走完，敌人、特效照旧一步（不再加重这一帧）。转头只算一次。坐车 / 用机枪时不拆。
  let lastNow = 0, ridingUi = false;
  function stepPlayer(dt, gap) {
    const span = gap > 0.5 ? dt : Math.min(Math.max(gap, dt), 0.15), steps = Math.max(1, Math.ceil(span / 0.05 - 1e-6));
    if (steps === 1 || director.riding || director.gunActive || roofGun?.active) { run('player', dt); return; }
    const L = G.input.look, dx = L.dx, dy = L.dy;
    for (let i = 0; i < steps; i++) { run('player', span / steps); L.dx = L.dy = 0; }
    L.dx = dx; L.dy = dy; // 枪的晃动还要用这一帧的转头量
  }
  /** 联机而且房间里不止你一个真人：世界不跟着你的暂停停下来（主机停了大家都定住；客户端停了自己眼前的木偶也接着动） */
  const netLive = () => !!coop?.inRoom && coop.mode !== 'off' && coop.humans > 1;
  const dynamic = {
    name: 'jimao-session',
    update(rawDt) {
      const dt = Math.min(rawDt, 0.05), now = performance.now(), gap = lastNow ? (now - lastNow) / 1000 : rawDt;
      lastNow = now;
      diag.begin(rawDt, dt);
      Object.assign(G.time, { dt, t: G.time.t + dt, real: performance.now() / 1000, frame: G.time.frame + 1 });
      renderer.getDrawingBufferSize(resolution);
      run('input', dt);
      try { stick.apply(); } catch (e) { fail('stick', e, '备用摇杆出错'); }
      try { perks.pre(dt); } catch (e) { fail('perks', e, '技能出错'); } // [perks] 端着机枪：不能冲刺、不能开镜
      let active = false;
      try { active = G.game.update(dt) !== false && G.game.state !== 'title' && G.game.state !== 'paused'; } catch (e) { fail('game', e, 'game.update 出错'); }
      // 联机（房间里不止一个真人）时暂停只停你自己：丧尸、关卡、队友、手雷照常跑——不然房主一按 Esc / 一切到别的窗口，所有人眼前都定住
      const live = G.game.state === 'paused' && netLive(), world = active || live, running = G.game.state !== 'paused' || live;
      G.time.net = now / 1000; // 联机对表用真实时间（游戏时间每帧最多走 0.05 秒，帧率低的主机会走慢）
      // 坐在载具上：玩家更新之前先把载具和玩家摆到这一帧的位置；用舱门机枪时步枪不更新（不开火、不显示）
      if (world) { try { director.prePlayer(dt); } catch (e) { fail('ride', e, '载具出错'); } }
      if (active) { try { lift.update(dt); } catch (e) { fail('lift', e, '电梯出错'); } }
      if (active) { try { stairs.update(dt); } catch (e) { fail('stairs', e, '楼梯出错'); } }
      // 寻路每帧最多算 PATH.budget 毫秒（帧率很低时减半，别再雪上加霜）
      if (world) { try { pathfinder.update(rawDt > 0.05 ? PATH.budget / 2 : PATH.budget); } catch (e) { fail('path', e, '寻路出错'); } }
      if (active) { try { actions.pre(dt); } catch (e) { fail('actions', e, '操作补强出错'); } }
      // 联机：客户端把丧尸、队友摆到主机快照插值好的位置（之后它们的更新只摆姿势）；主机把远程玩家的位置插值好（之后队友按它走）
      if (coop) { try { coop.pre(dt); coopRules?.pre(dt); } catch (e) { fail('coop', e, '联机出错'); } }
      if (active) { stepPlayer(dt, gap); if (!director.gunActive && !roofGun?.active && !perks.carrying) run('weapon', dt); } // [perks] 端着机枪时手里那把枪不更新
      if (world) run('enemies', dt);
      if (running) { try { actions.update(dt); } catch (e) { fail('actions', e, '手雷出错'); } }
      if (running) { try { ammo.update(dt); } catch (e) { fail('ammo', e, '弹药补给出错'); } }
      if (running) { try { pickup.update(dt); } catch (e) { fail('pickup', e, '拿东西的动作出错'); } }
      if (siege && running) { try { siege.update(dt); } catch (e) { fail('siege', e, '丧尸围城出错'); } }
      if (roofGun && running) { try { roofGun.update(dt); } catch (e) { fail('roofgun', e, '楼顶重机枪出错'); } }
      if (running) { try { perks.update(dt); } catch (e) { fail('perks', e, '技能出错'); } } // [perks] 排在丧尸围城、楼顶机枪后面
      if (supplies && running) { try { supplies.update(dt); } catch (e) { fail('supplies', e, '补给出错'); } }
      if (squad && running) { try { squad.update(dt); } catch (e) { fail('squad', e, '队友出错'); } }
      if (routeDress) { try { routeDress.update(rawDt); } catch (e) { fail('dress', e, '沿途痕迹出错'); } }
      if (bars) { try { bars.enabled = !!siege?.enabled && !director.riding; bars.update(dt); } catch (e) { fail('bars', e, '血条出错'); } }
      // 雾：坐上直升机全退远；站在撤离那栋楼的屋面上（露天，守屋顶等飞机）退远一大半——不然三十米外楼梯口涌出来的尸群糊在雾里
      darkTarget(); blackout.update(dt);
      // 停电里的灯光（都只是画面，各台机器自己画）：灰尘、队友的手电、沿路的应急灯
      try { dust.update(rawDt, blackout.level); squadTorches?.update(rawDt); emergency?.update(rawDt); } catch (e) { fail('lights', e, '停电灯光出错'); }
      // 丧尸围城里商场没有逛街的路人了（那些人就是丧尸）；切回零点突围把人群按画质设置放回来
      { const pq = app.ctx?.peopleQuality, want = siege?.enabled ? 0 : null;
        if (pq && want === 0 && pq.stats.density !== 0) { crowdWas = pq.stats.density; pq.setDensity(0); }
        else if (pq && want === null && crowdWas != null) { pq.setDensity(crowdWas); crowdWas = null; } }
      if (running) { try { guide.update(dt); } catch (e) { fail('guide', e, '路线指引出错'); } }
      try { minimap.update(dt); } catch (e) { fail('minimap', e, '小地图出错'); }
      try { G.score?.update(dt); } catch (e) { fail('score', e, '得分出错'); }
      if (running) { run('fx', dt); run('mats', dt); }
      // 任务物件动画、歼灭任务增援；撤离时镜头登机、坐进直升机 / 接应车里（missions.js 给出位置、朝向和压暗）
      try {
        const view = director.update(dt);
        if (view?.position) {
          camera.position.copy(view.position);
          if (view.quaternion) camera.quaternion.copy(view.quaternion); else camera.lookAt(view.lookAt);
          G.weapon?.setVisible?.(false);
        }
        if (view) render.post.fade = view.fade ?? 0;
      } catch (e) { fail('missions', e, 'missions.update 出错'); }
      // 开局过场：镜头、枪放多低、切镜头时的压黑
      try {
        const cv = cuts.intro.view(dt);
        if (cv) { camera.position.copy(cv.position); camera.quaternion.copy(cv.quaternion); render.post.fade = cv.fade; }
      } catch (e) { fail('cutscene', e, '过场镜头出错'); }
      // 坐在载具上（含登机、返航的过场）：界面换成只有开火键和机枪状态条
      { const riding = !!director.riding; if (riding !== ridingUi) { ridingUi = riding; ui.classList.toggle('jm-riding', riding); } }
      run('audio', dt); run('hud', dt);
      try { hudLayout.update(dt); } catch (e) { fail('hudlayout', e, '界面排布出错'); }
      try { cover.tick(); } catch (e) { fail('cover', e, '封面出错'); }
      lightPool.update(dt);
      syncVisibility();
      if (coop) { try { coopRules?.post(dt); coop.post(dt); } catch (e) { fail('coop', e, '联机出错'); } }
      G.input.endFrame?.();
    },
  };
  ctx.dynamic.push(dynamic);
  // 联机当主机时切到别的标签页：浏览器不再调每帧（rAF 停了），丧尸和快照都停，别人眼前全定住。
  // 拿一个 Worker 当节拍器（后台标签页里主线程的定时器被压到一秒一次，Worker 的不压），每 50 毫秒照样走一帧世界（不画）
  let bg = null, bgLast = 0, bgUrl = null;
  const bgStop = () => { if (bg) { try { bg.terminate(); } catch { /* */ } bg = null; } if (bgUrl) { try { URL.revokeObjectURL(bgUrl); } catch { /* */ } bgUrl = null; } };
  const bgSync = () => {
    const want = typeof document !== 'undefined' && document.hidden && netLive() && coop.mode === 'host' && G.game.state !== 'title';
    if (!want) { bgStop(); return; }
    if (bg || typeof Worker === 'undefined') return;
    try {
      bgUrl = URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},50)'], { type: 'text/javascript' }));
      bg = new Worker(bgUrl); bgLast = performance.now();
      bg.onmessage = () => {
        if (!document.hidden || !netLive() || coop.mode !== 'host') { bgStop(); return; }
        const t = performance.now(), dt = Math.min(0.25, (t - bgLast) / 1000); bgLast = t;
        try { dynamic.update(dt); } catch (e) { fail('bg', e, '后台运行出错'); }
      };
      bg.onerror = bgStop;
    } catch { bgStop(); }
  };
  if (coop && typeof document !== 'undefined') { document.addEventListener('visibilitychange', bgSync); for (const n of ['coop:peer', 'coop:join', 'coop:leave', 'coop:host']) G.events?.on?.(n, bgSync); }
  // 世界画完以后画枪：清掉深度，用枪自己的相机画枪那一层。环境反射调亮一点（原游戏也这样，暗色金属才看得出质感）
  // 丧尸围城的停电场景（blackout.js）：天黑、室内只留应急亮度、手电、薄雾；零点突围不开
  const blackout = createBlackout({ app, scene, camera, viewLayer: VIEW_LAYER });
  // 停电的目标：丧尸围城就停电；坐上直升机雾全退远，站在撤离那栋楼的屋面上退远一大半
  const darkTarget = () => { blackout.enabled = !!siege?.enabled; blackout.open = director.riding ? 1 : siege?.onRoof?.() ? 0.7 : 0; };
  let crowdWas = null;
  G.blackout = blackout;
  // 画质档（流畅 / 均衡 / 精细 / 极致）：手电投影、队友的真灯、应急灯的真灯按它给盏数
  const tierNow = () => app.ctx?.quality?.tier ?? 'balanced';
  // 手电照到的灰尘（atmosphere.js）：所有档，流畅档少一半
  const dust = createDust({ scene, camera, torch: blackout.light, low: tierNow() === 'low' });
  // 队友的手电（squad-torches.js）：光柱所有档；精细 / 极致档离你最近的两个人各打一盏真灯
  const squadTorches = squad ? createSquadTorches({ scene, camera, squad, tier: tierNow, level: () => blackout.level }) : null;
  // 沿路的应急灯（emergency-lights.js）：灯管、出口牌、报警灯、安全点的工作灯；真灯盏数按档（极致 6 / 精细 4 / 均衡 2 / 流畅 0）
  const emergency = siege ? createEmergencyLights(G, { scene, camera, nav, layout: ctx.layout, explore: () => app.state?.explore, tier: tierNow, level: () => blackout.level }) : null;
  G.dust = dust; G.squadTorches = squadTorches; G.emergency = emergency;
  const drawView = () => {
    viewCamera.position.copy(camera.position); viewCamera.quaternion.copy(camera.quaternion);
    if (Math.abs(viewCamera.aspect - camera.aspect) > 1e-4) { viewCamera.aspect = camera.aspect; viewCamera.updateProjectionMatrix(); }
    viewLight.update(blackout.level);
    const undo = blackout.begin({ view: true }); // 停电时枪也跟着暗（靠手电和枪口火光照亮），不然黑屋子里飘着一把亮枪
    const auto = renderer.autoClear, envI = scene.environmentIntensity, fog = scene.fog;
    renderer.autoClear = false; renderer.clearDepth();
    scene.environmentIntensity = undo ? Math.max(0.42, scene.environmentIntensity * 2.4) : Math.max(1.1, envI * 2.4); scene.fog = null;
    // 世界那一遍刚把整个场景的矩阵算过（这之间没有东西挪动，枪灯只改亮度）：这一遍不再重算一万多个物体的矩阵
    const autoMatrix = scene.matrixWorldAutoUpdate; scene.matrixWorldAutoUpdate = false;
    try { renderer.render(scene, viewCamera); } finally { scene.matrixWorldAutoUpdate = autoMatrix; }
    scene.environmentIntensity = envI; scene.fog = fog; renderer.autoClear = auto;
    undo?.();
  };
  // 画面反馈 + 调色：世界和枪先画进离屏图（包一层 env.render），世界画完算遮蔽，枪画完以后做泛光、调色、贴回屏幕。
  // 预设按停电程度和在不在室外混合（grade.js 的 GRADE_PRESETS）；遮蔽、泛光由调色自己做，漫游的那套后处理不再跑（env.outerPost）
  const grade = createGrade(renderer, render.post, { samples: MOBILE ? 2 : 4, quality: () => ctx.quality, mood: () => ({ night: blackout.level, open: blackout.open }), camera, mobile: MOBILE });
  const env = app.env, baseRender = env.render;
  env.outerPost = true;
  env.labelPass = false; // 游戏里没有文字标注（app.state.labels = false）
  // 雾外面的东西不画（fog-cull.js）：停电时雾六十多米就全黑了，远平面却有十几公里，雾后面几千个绘制照样提交
  env.render = function () {
    grade.begin(); const undo = blackout.begin(), uncull = cullToFog({ camera, fog: scene.fog, sky: env.sky, stars: env.stars });
    try { return baseRender.call(this); } finally { grade.world(); uncull?.(); undo?.(); } // 遮蔽要用画这一帧时的远平面：先算遮蔽再还原
  };
  // 诊断面板（diag.js）：设置里「诊断信息 · 显示」或 ?diag=1
  // 性能微调（tuning.js）：设置面板「画面质量」下面加帧率上限、分辨率、阴影、抗锯齿、光影特效、路人、敌人数，标题旁显示当前帧率
  const tuning = createTuning({ app, ui, grade, flow: J.GAME_FLOW, mobile: MOBILE, storage: safeStorage(), baseSamples: MOBILE ? 2 : 4 });
  G.tuning = tuning; tuning.apply();
  const diag = createDiag({ app, G, renderer, grade, stick, run, params });
  const finish = () => { diag.end(grade.end(G.time.t)); tuning.tick(); };
  G.touchStick = stick; G.diag = diag; G.grade = grade;
  ctx.afterRender.push(drawView, finish);
  // 键位布局：设置面板里加一行「键位布局 · 拖动调整」（摇杆、触屏按键、HUD 的位置和大小，摇杆跟随拇指 / 固定位置）
  const layoutEditor = createLayoutEditor(ui);
  // 原游戏的摇杆（补丁）按这里给的摇杆区、中心、缩放走；备用摇杆也用同一套
  G.stickGeo = () => layoutEditor.stick();
  G.stickZone = (x, y) => inStickZone(layoutEditor.stick(), x, y);
  G.stickAnchor = (x, y) => stickOrigin(layoutEditor.stick(), x, y);
  Object.defineProperty(G, 'stickScale', { configurable: true, get: () => layoutEditor.stickScale() });
  // 键盘按键可改（keybinds.js）：设置面板里「键盘按键 · 修改」，手机上不显示
  let settingsPage = null, prefRows = null;
  const keybinds = createKeybinds(G, { onClose: () => settingsPage?.refresh() });
  const fsRow = ui.querySelector('[data-row="fs"]');
  if (fsRow) {
    const row = document.createElement('div'); row.className = 'row';
    row.innerHTML = '<label id="l-layout">键位布局</label><button class="btn small" data-act="jm-layout" aria-labelledby="l-layout">拖动调整</button>';
    row.querySelector('button').addEventListener('click', () => layoutEditor.open());
    fsRow.after(row);
    if (keybinds.available && !MOBILE) {
      const kRow = document.createElement('div'); kRow.className = 'row';
      kRow.innerHTML = '<label id="l-keys">键盘按键</label><button class="btn small" data-act="jm-keys" aria-labelledby="l-keys">修改</button>';
      kRow.querySelector('button').addEventListener('click', () => keybinds.open());
      row.after(kRow);
    }
    const dRow = document.createElement('div'); dRow.className = 'row';
    dRow.innerHTML = '<label id="l-diag">诊断信息</label><button class="btn small" data-act="jm-diag" aria-labelledby="l-diag"></button>';
    const dBtn = dRow.querySelector('button'), dLabel = () => { dBtn.textContent = diag.on ? '隐藏' : '显示'; };
    dLabel(); dBtn.addEventListener('click', () => { diag.toggle(); dLabel(); });
    row.after(dRow);
    // 丧尸围城的电脑队友：开 / 关（关了就是一个人闯；下一局起生效）
    if (squad) {
      const sRow = document.createElement('div'); sRow.className = 'row';
      sRow.innerHTML = '<label id="l-squad">围城队友</label><button class="btn small" data-act="jm-squad" aria-labelledby="l-squad"></button>';
      const sBtn = sRow.querySelector('button'), sLabel = () => { sBtn.textContent = squad.wanted ? '两名队友' : '单人'; };
      sLabel(); sBtn.addEventListener('click', () => { squad.wanted = !squad.wanted; try { safeStorage()?.setItem('jimao-squad', squad.wanted ? '1' : '0'); } catch { /* 存不了就不存 */ } sLabel(); G.hud?.message?.(squad.wanted ? '队友：下一局起加入' : '队友：下一局起不出场', 2.5); });
      row.after(sRow);
    }
  }

  // 设置页重排成整页（settings-page.js）：上面这些行（原游戏的、性能微调、辅助瞄准、键位布局、改键、诊断、队友）都建好以后再搬，存的键、监听都不变
  prefRows = createPrefRows(uiPrefs);
  settingsPage = createSettingsPage(ui.querySelector('.menu') || ui, {
    menus: G.game.menus, tuning, actions, keybinds, layoutEditor, squad, diag, perks, uiPrefs, uiRows: prefRows, touch: MOBILE || !!G.input?.touch,
    keyActions: keybinds.available && !MOBILE ? KEY_ACTIONS : null, keyText: (a) => keysFor(G.input.keyMap, a).map(keyLabel).join(' / '),
    defaults: { quality: MOBILE ? 'low' : 'medium', fov: 74, sens: 1, volume: 0.8 },
  });
  G.settingsPage = settingsPage;

  // 预热：敌人、特效、任务物件、载具开局时都藏着，第一次出现才编译着色器、上传贴图——每种材质卡一下（第一个敌人露头、第一次开枪时最明显）。
  // 趁加载画面把场景里所有材质按游戏真画的两种状态编好（warm-shaders.js：世界画进调色的离屏图，枪那一层不带雾，各按各的灯）。
  // 灯的盏数凑成开打以后的样子：丧尸围城手电开着，这一档的应急灯、队友手电先拿空灯占上；零点突围手电关着。盏数不对，第一帧照样全部重编
  onProgress('正在预热着色器', 0.95);
  try {
    const dark = !!siege?.enabled, tier = tierNow(), extra = [];
    if (dark) {
      for (let i = emergency ? emergencyLightCount(tier) : 0; i > 0; i--) extra.push(new THREE.PointLight(0xffffff, 0, 8, 2));
      for (let i = squadTorches ? squadLightCount(tier) : 0; i > 0; i--) extra.push(new THREE.SpotLight(0xffffff, 0));
    }
    const warm = warmShaders({ renderer, scene, camera, viewCamera, bind: () => grade.begin(), lights: extra, show: dark ? [blackout.light] : [], hide: dark ? [] : [blackout.light] });
    const textures = new Set();
    for (const root of scene.children) {
      if (mallChildren.has(root)) continue;
      root.traverse((o) => { for (const m of [].concat(o.material || [])) for (const v of Object.values(m)) if (v?.isTexture && v.image) textures.add(v); });
    }
    // 贴图预先上传只在电脑（原始大小档）上做：手机 / 平板一进来就把所有贴图（载具、直升机、另一个模式的敌人……）一口气传上去，正是开局那一下内存的尖峰，iOS 会直接关掉网页；用到时再传
    if (!MEM.lite) for (const tex of textures) { try { renderer.initTexture(tex); } catch { /* 还没准备好的贴图等用到时再传 */ } }
    // 等显卡把这些程序编完再画第一帧（加载画面这时还在，主线程不卡、进度条照常动）；浏览器不支持「后台编译」时马上返回，和以前一样
    const ready = await programsReady(renderer, warm.materials, { timeout: 12000 });
    G.warm = { world: warm.world, view: warm.view, programs: warm.programs, ready, textures: MEM.lite ? 0 : textures.size, skipped: MEM.lite ? textures.size : 0 };
  } catch (e) { console.error('[零点突围] 预热着色器出错', e); }

  // 从首页菜单直接开局（跳过了片头）：开场那段任务简报照样念一遍（不然不知道自己在哪、要干什么）；电脑上鼠标还没捕获的提示一句（不然鼠标动了没反应）
  G.events?.on?.('game:state', (e) => {
    if (e?.state !== 'playing' || e.prev === 'intro' || e.prev === 'paused' || params.shot) return;
    setTimeout(() => {
      if (G.game?.state !== 'playing') return;
      if (!director.state?.checkpoint && !director.state?.restore && !(coop?.mode === 'client') && J.RADIO?.intro) G.hud?.radio?.(J.RADIO.intro, 4.2);
      const inp = G.input; if (inp && inp.mode === 'lock' && !inp.locked && !inp.touch && !MOBILE) G.hud?.message?.('点一下画面：捕获鼠标后才能转视角、开火', 6);
    }, 1200);
  });
  if (lobbyHold && coop && !params.shot) { /* 联机入口：等大厅里开打（主机「开始游戏」/ 客户端收到开局）；标题那一步什么都不跑 */ }
  else if (params.autostart || params.shot) G.game.start({ skipIntro: true });
  // 入场动画：盖在标题菜单上面放一次（自动开局、截图时不放）
  else if (!params.nointro) playIntro({ volume: 0.5 });
  // 第一帧之前把停电、天黑直接拉到位（不从亮慢慢暗下来）：第一帧的雾已经很近，远处的楼不用在第一帧传上去（blackout.snap、fog-cull.js）
  if (siege?.enabled) { try { darkTarget(); blackout.snap(); env.night = env.target; env.apply(); } catch (e) { console.warn('[零点突围] 开局停电没能直接到位，照旧渐变', e); } }
  // 加载画面后面一直没画（app.hold，见 render/app.js）：这里起才开始画第一帧
  app.hold = false;
  onProgress('准备就绪', 1);
  return {
    G, layoutEditor,
    dispose() {
      ctx.dynamic.splice(ctx.dynamic.indexOf(dynamic), 1);
      bgStop(); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', bgSync);
      for (const f of [drawView, finish]) ctx.afterRender.splice(ctx.afterRender.indexOf(f), 1);
      env.render = baseRender; env.outerPost = false; env.labelPass = true; grade.dispose(); tuning.dispose(); layoutEditor.dispose(); hudLayout.dispose(); keybinds.dispose(); diag.dispose(); stick.dispose();
      if (gunTimer) clearInterval(gunTimer); prefRows?.dispose(); unprefs(); ui.remove(); style.remove(); for (const l of lights) l.removeFromParent(); actions.dispose(); minimap.dispose(); cuts.dispose(); stairs.dispose(); roofGun?.dispose(); siege?.dispose(); squad?.dispose(); bars?.dispose(); routeDress?.dispose(); viewLight.dispose(); supplies?.dispose(); coopRules?.dispose(); perks.dispose(); home.dispose(); settingsPage?.dispose(); coop?.dispose(); dust.dispose(); squadTorches?.dispose(); emergency?.dispose(); blackout.dispose(); zombies?.dispose(); G.score?.dispose(); dressing.dispose(); G.arms?.dispose?.(); director.dispose(); ammo.dispose(); guide.dispose();
    },
  };
}

/**
 * 敌人的数量和组成（原游戏是开局 2 飞鸥 + 1 猎犬，三波 3+1、3+2、4+3）。
 * 我们的地图是室内为主、楼层多，真人敌人当主力，机器穿插：开局 4 人 + 1 猎犬 + 1 飞鸥在各处巡逻，
 * 每切断一个中继来一波，撤离时有追兵。同时在场最多 10 个。
 */
function tuneFlow() {
  // 只有真人敌人：开局 8 人分散巡逻，每完成一个目标来一波（5、6、7 人），撤离时还有追兵；同时在场最多 14 个
  Object.assign(J.GAME_FLOW, {
    patrol: { gull: 0, hound: 0, soldier: 8 },
    waves: [{ gull: 0, hound: 0, soldier: 5 }, { gull: 0, hound: 0, soldier: 6 }, { gull: 0, hound: 0, soldier: 7 }],
    maxAlive: 14, spawnMax: 60,
    pursuitMix: () => 'soldier',
    introSeconds: CUT.intro, // 开局过场（cutscene.js）；重新出击还是原来的 1.3 秒
  });
}

/** 掩体（旧 FPS 任务的五组设备箱、货箱、行李箱）：导航里算实心家具（market-stall），画成箱子 */
function addCover(ctx) {
  const dark = new THREE.MeshStandardMaterial({ color: '#2b343a', metalness: 0.4, roughness: 0.6 });
  const metal = new THREE.MeshStandardMaterial({ color: '#7d878c', metalness: 0.75, roughness: 0.4 });
  const wood = ctx.mats?.base?.wood || new THREE.MeshStandardMaterial({ color: '#8a6a45', roughness: 0.8 });
  const group = new THREE.Group(); group.name = '零点突围掩体'; ctx.scene.add(group);
  for (const c of FPS_MISSION.cover) {
    const lv = ctx.layout.levels.find((l) => l.id === c.floor);
    if (!lv) continue;
    if (!lv.features.some((f) => f.id === c.id)) lv.features.push({ ...c, y: lv.elev, type: 'market-stall', tactical: true });
    const box = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.height, c.d), c.style === 'cargo' ? wood : dark);
    box.position.set(c.x, lv.elev + c.height / 2, c.z); group.add(box);
    for (const y of [0.12, c.height - 0.12]) { const band = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.04, 0.07, c.d + 0.04), metal); band.position.set(c.x, lv.elev + y, c.z); group.add(band); }
  }
  // 两台撤离载具的机身 / 车身是导航障碍（人走不穿；上去是走到门口登机，见 missions.js）
  for (const [id, x] of Object.entries(EXTRACTIONS)) {
    const lv = ctx.layout.levels.find((l) => l.id === x.floor), r = rideFootprint(x.vehicle);
    if (lv && !lv.features.some((f) => f.id === `ride-${id}`)) lv.features.push({ id: `ride-${id}`, type: 'market-stall', tactical: true, floor: x.floor, y: lv.elev,
      x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, w: r.x1 - r.x0, d: r.z1 - r.z0, height: 2.4, ride: true });
  }
}

/** 出生点朝哪：16 个方向里顺着导航往前直走最远（最多 30 米）的那个；一样远时选离原朝向近的 */
export function openYaw(nav, st) {
  let best = st.yaw, bestD = -1;
  for (let k = 0; k < 16; k++) {
    const yaw = st.yaw + (k / 16) * Math.PI * 2, dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    let d = 0;
    while (d < 30 && clear(nav, { floor: st.floor, x: st.x + dx * (d + 0.5), z: st.z + dz * (d + 0.5), y: st.y, slope: null })
      && clear(nav, { floor: st.floor, x: st.x + dx * (d + 0.5) - dz * 0.4, z: st.z + dz * (d + 0.5) + dx * 0.4, y: st.y, slope: null })
      && clear(nav, { floor: st.floor, x: st.x + dx * (d + 0.5) + dz * 0.4, z: st.z + dz * (d + 0.5) - dx * 0.4, y: st.y, slope: null })) d += 0.5;
    if (d > bestD + 0.25) { bestD = d; best = yaw; }
  }
  return best;
}

/** 原游戏的关卡数据：出生点、敌人出生点、室内范围、标题画面的镜头路线。目标和撤离点由 missions.js 每局填进来 */
function buildLevel(ctx, nav) {
  const elev = (f) => ctx.layout.levels.find((l) => l.id === f)?.elev ?? 0;
  const v = (p, dy = 0) => new THREE.Vector3(p.x, (p.y ?? 0) + dy, p.z);
  const s = { ...FPS_MISSION.spawn, y: elev(FPS_MISSION.spawn.floor) };
  s.yaw = openYaw(nav, s); // 开局正对最空的方向（原朝向 2 米外就是咖啡外摆桌椅，一推摇杆就顶住，手机上像是走不动）
  const interiorBoxes = ctx.layout.buildings.filter((b) => b.outline?.length).map((b) => {
    const xs = b.outline.map((p) => p[0]), zs = b.outline.map((p) => p[1]);
    return { min: new THREE.Vector3(Math.min(...xs), -30, Math.min(...zs)), max: new THREE.Vector3(Math.max(...xs), 80, Math.max(...zs)) };
  });
  const mission = { enemies: FPS_MISSION.enemies.map((e) => ({ ...e, y: elev(e.floor), patrol: e.patrol.map((p) => ({ ...p, y: elev(p.floor) })) })),
    cover: FPS_MISSION.cover.map((c) => ({ ...c, y: elev(c.floor) })) };
  const anchors = [...OPS_SITES, ...Object.values(EXTRACTIONS)].map((p) => ({ ...p, y: elev(p.floor) }));
  const { enemySpawns, coverPoints, patrolLines } = buildSpawns(mission, nav, anchors, ctx.layout);
  // 封面背景的镜头：在一期大中庭里低机位慢慢往前推，仰看一圈圈退台和天窗（以前对着开局点前面的一堵墙）
  const T = TITLE_SHOT, fx = -Math.sin(T.yaw), fz = -Math.cos(T.yaw);
  const cinematicPath = [0, 5, 10, 15].map((d, i) => ({
    pos: [T.x + fx * d + (i % 2 ? 0.5 : -0.5), T.y + 1.9 + d * 0.05, T.z + fz * d],
    look: [T.x + fx * (d + 14), T.y + 1.9 + T.rise, T.z + fz * (d + 14)],
  }));
  return {
    stub: false, playerStart: { pos: v(s), yaw: s.yaw }, objectives: [],
    extraction: null, enemySpawns, zones: [], coverPoints, patrolLines, interiorBoxes, cinematicPath,
    groundSurfaceAt: () => 'concrete', update() {},
  };
}

const GAME_FLOORS = new Set(['P1-B1M', 'P1-1F', 'P1-2F', 'P1-3F', 'P1-RF', 'H-1F', 'H-2F', 'H-3F', 'H-4F', 'H-5F', 'H-6F', 'A-B1', 'A-1F', 'A-2F', 'A-3F', 'A-4F',
  // 任务地点铺到全图以后加的：商场地库和 4–6F、艺文馆、酒店和公寓的高层、地铁三层
  'P1-B1', 'P1-4F', 'P1-5F', 'P1-6F', 'P1C-1F', 'H-7F', 'H-8F', 'H-12F', 'A-5F', 'A-6F', 'M-B1', 'M-B2', 'M-B3']);

/**
 * 敌人出生点：原 FPS 任务里的七个守卫位置和它们的巡逻点、三个中继周围、掩体旁边。
 * 地面的（猎犬、真人）就站在楼面上；空中的（飞鸥）只取头顶有 3.8 米以上净空的地上楼层，高度定在离地 2.5–4.5 米。
 */
export function buildSpawns(mission, nav, relays, layout = null) {
  const ground = [], seen = new Set();
  const add = (x, y, z) => {
    const st = landAt(nav, x, z, y + 0.6);
    if (!st || Math.abs(st.y - y) > 0.6) return;
    const key = `${Math.round(st.x / 2)},${Math.round(st.y)},${Math.round(st.z / 2)}`;
    if (seen.has(key)) return;
    seen.add(key); ground.push(new THREE.Vector3(st.x, st.y, st.z));
  };
  for (const e of mission.enemies) { add(e.x, e.y, e.z); for (const p of e.patrol) add(p.x, p.y, p.z); }
  // 中继周围（同一层）：近处 6–16 米一圈，波次敌人常用的 22–34 米再一圈
  for (const r of relays) for (let k = 0; k < 24; k++) {
    const a = k / 24 * Math.PI * 2 + (k % 2) * 0.13, d = [6, 11, 16, 22, 28, 34][k % 6];
    add(r.x + Math.cos(a) * d, r.y, r.z + Math.sin(a) * d);
  }
  const coverPoints = [];
  for (const c of mission.cover) for (const [dx, dz] of [[c.w / 2 + 0.7, 0], [-(c.w / 2 + 0.7), 0], [0, c.d / 2 + 0.7], [0, -(c.d / 2 + 0.7)]]) {
    const st = landAt(nav, c.x + dx, c.z + dz, c.y + 0.6);
    if (st && Math.abs(st.y - c.y) < 0.6) coverPoints.push(new THREE.Vector3(st.x, st.y, st.z));
  }
  for (const p of coverPoints) add(p.x, p.y, p.z);
  // 任务会去的楼层（商场 B1M–3F、酒店 1F–6F、公寓 B1–4F、商场屋顶）的走道上每 9 米一个点：任务地点每局不同，敌人哪儿都可能来
  if (layout) for (const lv of layout.levels.filter((l) => GAME_FLOORS.has(l.id))) for (const w of lv.walk) {
    const xs = w.poly.map((p) => p[0]), zs = w.poly.map((p) => p[1]);
    for (let x = Math.ceil(Math.min(...xs) / 9) * 9; x <= Math.max(...xs); x += 9) for (let z = Math.ceil(Math.min(...zs) / 9) * 9; z <= Math.max(...zs); z += 9) add(x, lv.elev, z);
  }
  // 只有地面敌人（没有会飞的机械飞鸥了）
  const enemySpawns = ground.map((pos) => ({ type: 'ground', pos }));
  const patrolLines = mission.enemies.map((e) => e.patrol.map((p) => ({ x: p.x, y: p.y, z: p.z })));
  return { enemySpawns, coverPoints, patrolLines };
}
