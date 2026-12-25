// 界面偏好（第十二轮）：字幕大小 / 字幕底 / 显示说话人、界面缩放、界面透明度、小地图跟着转。
// 设置页（菜单区）往这里写，字幕 / HUD / 小地图（各区）从这里读；落到 #ui 上的 CSS 变量和 data- 属性，样式表直接用。
// 单独一个键 jm.ui.v1，不混进 saltline.settings.v1（那份是原游戏的，结构不归我们管）。

export const UI_PREFS_KEY = 'jm.ui.v1';
/** 字幕字号倍数 */
export const SUB_SIZES = Object.freeze({ s: 0.85, m: 1, l: 1.2, xl: 1.45 });
/** 字幕底：none 只有投影；scrim 字后面一片化开的暗（默认）；box 实心半透明底板（最好读，无障碍常用） */
export const SUB_BGS = Object.freeze(['none', 'scrim', 'box']);
export const UI_PREF_DEFAULTS = Object.freeze({ subSize: 'm', subBg: 'scrim', subSpeaker: true, hudScale: 1, hudAlpha: 1, mapRotate: true });

const clamp = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);

/** 把任意输入收成合法的一份（不认识的键丢掉，越界的夹回去）。纯函数。 */
export function normalizeUiPrefs(p = {}) {
  const d = UI_PREF_DEFAULTS, o = p && typeof p === 'object' ? p : {};
  return {
    subSize: Object.hasOwn(SUB_SIZES, o.subSize) ? o.subSize : d.subSize,
    subBg: SUB_BGS.includes(o.subBg) ? o.subBg : d.subBg,
    subSpeaker: typeof o.subSpeaker === 'boolean' ? o.subSpeaker : d.subSpeaker,
    hudScale: Math.round(clamp(o.hudScale, 0.8, 1.3, d.hudScale) * 100) / 100,
    hudAlpha: Math.round(clamp(o.hudAlpha, 0.4, 1, d.hudAlpha) * 100) / 100,
    mapRotate: typeof o.mapRotate === 'boolean' ? o.mapRotate : d.mapRotate,
  };
}

/**
 * storage 默认 localStorage（读写都 try，隐私模式下当没存过）。
 * 返回 { get(), set(patch), reset(), subscribe(fn) → 取消函数, apply(el) }。apply 把当前值落到 el（一般是 #ui）上，之后每次 set 自动再落一次。
 */
export function createUiPrefs(storage = globalThis.localStorage) {
  let cur = normalizeUiPrefs(read());
  const subs = new Set(), targets = new Set();
  function read() { try { return JSON.parse(storage?.getItem(UI_PREFS_KEY) || 'null') || {}; } catch { return {}; } }
  function write() { try { storage?.setItem(UI_PREFS_KEY, JSON.stringify(cur)); } catch {} }
  function paint(el) {
    if (!el?.style) return;
    el.style.setProperty('--jm-hud-scale', String(cur.hudScale));
    el.style.setProperty('--jm-hud-alpha', String(cur.hudAlpha));
    el.style.setProperty('--jm-sub-scale', String(SUB_SIZES[cur.subSize]));
    if (el.dataset) { el.dataset.subBg = cur.subBg; el.dataset.subSpeaker = cur.subSpeaker ? '1' : '0'; el.dataset.mapRotate = cur.mapRotate ? '1' : '0'; el.dataset.hudDim = cur.hudAlpha < 1 ? '1' : '0'; }
  }
  return {
    get: () => ({ ...cur }),
    set(patch) {
      const next = normalizeUiPrefs({ ...cur, ...(patch || {}) });
      if (JSON.stringify(next) === JSON.stringify(cur)) return cur;
      cur = next; write(); for (const el of targets) paint(el); for (const f of subs) { try { f({ ...cur }); } catch {} }
      return cur;
    },
    reset() { return this.set({ ...UI_PREF_DEFAULTS }); },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    apply(el) { targets.add(el); paint(el); return () => targets.delete(el); },
  };
}
