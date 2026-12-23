/**
 * formatFileSize —— 文件大小格式化（项目文件管理模块用）
 *
 * 口径：字节数 → B / KB / MB / GB，KB 及以上保留 1 位小数。
 *  · 字节数缺失（存量记录 file_size 为 NULL）→ 返回「—」，不猜、不写 0。
 *  · 只做展示格式化，不落库、不参与任何金额口径。
 */

const UNITS = ['KB', 'MB', 'GB'];

/**
 * @param {number|null|undefined} bytes 字节数
 * @returns {string} 形如 "512 B" / "1.2 MB"；缺失或非法返回「—」
 */
export function formatFileSize(bytes) {
  const n = Number(bytes);
  if (bytes === null || bytes === undefined || bytes === '' || !Number.isFinite(n) || n < 0) {
    return '—';
  }
  if (n < 1024) return Math.round(n) + ' B';
  let value = n / 1024;
  let index = 0;
  while (value >= 1024 && index < UNITS.length - 1) {
    value = value / 1024;
    index += 1;
  }
  return value.toFixed(1) + ' ' + UNITS[index];
}

export default formatFileSize;
