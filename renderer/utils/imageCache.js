/**
 * imageCache —— 渲染层图片 base64 缓存（LRU + 体积双上限）。
 *
 * 附件只存相对路径，只有主进程知道真实位置，渲染层看图必须拿 base64。
 * 旧实现把看过的图一直留在组件的 React state 里（ImageViewer 的 cache、
 * 缩略图 map），翻几十张大图就能把内存吃穿，表现为窗口越来越卡。
 *
 * 这里统一收敛到一个模块级 LRU：条目数与总字节数双上限，超出淘汰最旧的。
 * 用法：getCachedImage 命中直接用；cacheImage 写入并按需淘汰。
 */

/**
 * 造一个独立缓存实例（默认实例供全应用共用；测试可用小上限单独造一个）。
 * @param {number} maxEntries   最多缓存多少张
 * @param {number} maxTotalBytes 缓存总字节上限（base64 字符串约按 0.75 折回原始体积）
 */
export function createImageCache({ maxEntries = 24, maxTotalBytes = 64 * 1024 * 1024 } = {}) {
  /** filePath → { url, bytes }，Map 的插入顺序即 LRU 顺序。 */
  const cache = new Map();

  const bytesOf = (url) => Math.ceil(url.length * 0.75);

  return {
    limits: { maxEntries, maxTotalBytes },

    /** 命中则返回 data URL（并把它移到最新），未命中返回 null。 */
    get(filePath) {
      const hit = cache.get(filePath);
      if (!hit) return null;
      cache.delete(filePath);
      cache.set(filePath, hit);
      return hit.url;
    },

    /** 写入缓存；超出上限时淘汰最旧条目。单张就超上限则不缓存。 */
    set(filePath, url) {
      if (!filePath || !url) return null;
      const bytes = bytesOf(url);
      if (bytes > maxTotalBytes) return null;
      cache.delete(filePath);
      cache.set(filePath, { url, bytes });
      let total = 0;
      for (const item of cache.values()) total += item.bytes;
      while (cache.size > maxEntries || total > maxTotalBytes) {
        const oldest = cache.keys().next().value;
        const item = cache.get(oldest);
        cache.delete(oldest);
        total -= item ? item.bytes : 0;
      }
      return url;
    },

    clear() {
      cache.clear();
    },

    stats() {
      let bytes = 0;
      for (const item of cache.values()) bytes += item.bytes;
      return { entries: cache.size, bytes };
    },
  };
}

/** 全应用共用的默认缓存实例。 */
const defaultCache = createImageCache();

export const IMAGE_CACHE_LIMITS = defaultCache.limits;

export const getCachedImage = (filePath) => defaultCache.get(filePath);
export const cacheImage = (filePath, url) => defaultCache.set(filePath, url);
export const clearImageCache = () => defaultCache.clear();
export const imageCacheStats = () => defaultCache.stats();
