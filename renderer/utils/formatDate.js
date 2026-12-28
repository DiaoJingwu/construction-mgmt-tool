/**
 * formatDate —— 时间的日期部分（项目文件管理列表 / 卡片共用）。
 * 原为 ProjectFilesTab / ProjectFileCards 两份逐字相同的本地实现，2026-12-28 收敛到这一处。
 */

/** 上传时间（created_at 的日期部分），缺失显示「—」。 */
export function formatDate(createdAt) {
  return String(createdAt || '').slice(0, 10) || '—';
}
