/**
 * viewPreference —— 项目文件管理的本地偏好（展示方式 / 只看收藏）
 *
 * 沿用仓库既有 localStorage 写法（renderer/hooks/useColumnWidths.js 同一套）：
 * 读不出来 / 解析失败 / 隐私模式 → 一律回落默认值，不报错、不白屏。
 */

export const VIEW_MODE_STORAGE_KEY = 'projectFiles.viewMode';
export const FAVORITES_ONLY_STORAGE_KEY = 'projectFiles.favoritesOnly';
export const VIEW_MODE_LIST = 'list';
export const VIEW_MODE_CARD = 'card';
export const DEFAULT_VIEW_MODE = VIEW_MODE_LIST;

/** 判断是不是认识的展示方式。 */
export function isViewMode(value) {
  return value === VIEW_MODE_LIST || value === VIEW_MODE_CARD;
}

/**
 * 读本地保存的展示方式；没有 / 非法 → 默认列表。
 * @param {object} [storage] 可注入的 storage（测试用），默认 window.localStorage
 */
export function readViewMode(storage) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return DEFAULT_VIEW_MODE;
  try {
    const raw = store.getItem(VIEW_MODE_STORAGE_KEY);
    return isViewMode(raw) ? raw : DEFAULT_VIEW_MODE;
  } catch {
    return DEFAULT_VIEW_MODE;
  }
}

/**
 * 写展示方式到本地；写失败（隐私模式 / 配额满）静默忽略。
 * @param {string} mode
 * @param {object} [storage]
 */
export function writeViewMode(mode, storage) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store || !isViewMode(mode)) return;
  try {
    store.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    /* 隐私模式 / 配额满：忽略，切换本身不受影响 */
  }
}

/**
 * 读「只看收藏」开关；没有 / 非法 → false（默认关闭）。
 * @param {object} [storage]
 */
export function readFavoritesOnly(storage) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return false;
  try {
    return store.getItem(FAVORITES_ONLY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * 写「只看收藏」开关。
 * @param {boolean} value
 * @param {object} [storage]
 */
export function writeFavoritesOnly(value, storage) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(FAVORITES_ONLY_STORAGE_KEY, value ? '1' : '0');
  } catch {
    /* 隐私模式 / 配额满：忽略 */
  }
}

/* ---------------------------------------------------------------------------
   合同清单「全部 / 未完成」分段（需求⑥，2026-12-29 定稿）
   同一套读写风格：非法值 / 读不出来 / 写失败 → 静默回落，不报错。
   --------------------------------------------------------------------------- */

export const ITEMS_SEGMENT_STORAGE_KEY = 'contractItems.segment';
export const ITEMS_SEGMENT_ALL = 'all';
export const ITEMS_SEGMENT_PENDING = 'pending';
export const DEFAULT_ITEMS_SEGMENT = ITEMS_SEGMENT_ALL;

/** 判断是不是认识的清单分段。 */
export function isItemsSegment(value) {
  return value === ITEMS_SEGMENT_ALL || value === ITEMS_SEGMENT_PENDING;
}

/**
 * 读本地保存的清单分段；没有 / 非法 → 默认「全部」。
 * @param {object} [storage] 可注入的 storage（测试用），默认 window.localStorage
 */
export function readItemsSegment(storage) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return DEFAULT_ITEMS_SEGMENT;
  try {
    const raw = store.getItem(ITEMS_SEGMENT_STORAGE_KEY);
    return isItemsSegment(raw) ? raw : DEFAULT_ITEMS_SEGMENT;
  } catch {
    return DEFAULT_ITEMS_SEGMENT;
  }
}

/**
 * 写清单分段到本地；写失败（隐私模式 / 配额满）静默忽略。
 * @param {string} segment
 * @param {object} [storage]
 */
export function writeItemsSegment(segment, storage) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store || !isItemsSegment(segment)) return;
  try {
    store.setItem(ITEMS_SEGMENT_STORAGE_KEY, segment);
  } catch {
    /* 隐私模式 / 配额满：忽略，切换本身不受影响 */
  }
}


/* ---------------------------------------------------------------------------
   侧栏收起（需求⑤，2026-12-29 定稿）
   同一套读写风格：非法值 / 读不出来 / 写失败 → 静默回落（默认展开）。
   --------------------------------------------------------------------------- */

export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'sidebar.collapsed';

/** 读侧栏收起状态；没有 / 非法 → false（默认展开）。
 * @param {object} [storage] 可注入的 storage（测试用），默认 window.localStorage
 */
export function readSidebarCollapsed(storage) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return false;
  try {
    return store.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** 写侧栏收起状态；写失败（隐私模式 / 配额满）静默忽略。
 * @param {boolean} value
 * @param {object} [storage]
 */
export function writeSidebarCollapsed(value, storage) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, value ? '1' : '0');
  } catch {
    /* 隐私模式 / 配额满：忽略 */
  }
}
