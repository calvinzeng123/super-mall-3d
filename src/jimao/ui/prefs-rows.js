// 设置页「界面」那一类的几行（第十二轮）：字幕大小 / 底板 / 说话人、界面大小 / 透明度、小地图跟着转。
// 控件和别的行一个样子（.jm-seg / .slider / .toggle），所以设置页的键盘、焦点、说明不用另写；值只存在 ui/prefs.js 里。
// createSettingsPage 之前调，把返回的 rows 交给它的 hooks.uiRows。

const SEG = Object.freeze({
  subSize: [['s', '小'], ['m', '中'], ['l', '大'], ['xl', '特大']],
  subBg: [['none', '无'], ['scrim', '渐变'], ['box', '底板']],
});
/** 滑杆：显示成百分比；min / max 和 normalizeUiPrefs 夹的范围一致 */
export const UI_SLIDERS = Object.freeze({ hudScale: { min: 80, max: 130, step: 5 }, hudAlpha: { min: 40, max: 100, step: 5 } });
const LABEL = Object.freeze({ subSize: '字幕大小', subBg: '字幕底色', subSpeaker: '显示说话人', hudScale: '界面大小', hudAlpha: '界面不透明度', mapRotate: '小地图跟着视角转' });

export function createPrefRows(prefs, doc = globalThis.document) {
  if (!prefs || !doc?.createElement) return null;
  const rows = {};
  const make = (key, control) => {
    const r = doc.createElement('div'); r.className = 'row'; r.dataset.pref = key;
    r.innerHTML = `<label id="l-ui-${key}">${LABEL[key]}</label>${control}`; rows[key] = r;
  };
  for (const [key, items] of Object.entries(SEG)) make(key, `<div class="jm-seg" role="group" aria-labelledby="l-ui-${key}">${items.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="false">${t}</button>`).join('')}</div>`);
  for (const [key, q] of Object.entries(UI_SLIDERS)) make(key, `<div class="slider"><input type="range" min="${q.min}" max="${q.max}" step="${q.step}" aria-labelledby="l-ui-${key}"><output></output></div>`);
  for (const key of ['subSpeaker', 'mapRotate']) make(key, `<button type="button" class="toggle" aria-labelledby="l-ui-${key}" aria-pressed="false"><i></i><span></span></button>`);
  // 字幕长什么样，当场看得见（用的就是游戏里那套变量）
  const sample = doc.createElement('div'); sample.className = 'jm-sub-sample'; sample.setAttribute('aria-hidden', 'true');
  sample.innerHTML = '<div class="jm-sub-demo"><span class="comms-who">指挥中心</span><span class="comms-t">直升机两分钟后到楼顶，守住天台门。</span></div>';

  const paint = (p = prefs.get()) => {
    for (const key of Object.keys(SEG)) for (const b of rows[key].querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === p[key]));
    for (const key of Object.keys(UI_SLIDERS)) { const v = Math.round(p[key] * 100), i = rows[key].querySelector('input'); if (+i.value !== v) i.value = String(v); rows[key].querySelector('output').textContent = `${v}%`; }
    for (const key of ['subSpeaker', 'mapRotate']) { const b = rows[key].querySelector('.toggle'); b.setAttribute('aria-pressed', String(p[key])); b.querySelector('span').textContent = p[key] ? '开启' : '关闭'; }
  };
  for (const key of Object.keys(SEG)) rows[key].addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) prefs.set({ [key]: b.dataset.v }); });
  for (const key of Object.keys(UI_SLIDERS)) rows[key].querySelector('input').addEventListener('input', (e) => prefs.set({ [key]: +e.target.value / 100 }));
  for (const key of ['subSpeaker', 'mapRotate']) rows[key].querySelector('.toggle').addEventListener('click', () => prefs.set({ [key]: !prefs.get()[key] }));
  paint(); const off = prefs.subscribe(paint);
  return { rows, sample, dispose: off };
}
