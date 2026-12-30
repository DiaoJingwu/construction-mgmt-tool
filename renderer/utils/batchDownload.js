/**
 * 图片区「批量下载」共用逻辑（发货 / 安装 / 外协 抽屉与整页表单）。
 *
 * 复用既有 file:downloadToDirectory 通道（不改 ipc/files.js）：
 * 每次弹系统目录选择框，原文件直落所选文件夹——不打包 zip、同名自动加 (1)(2)、
 * 无总大小上限；用户取消选目录返回 null（不提示、不清空选择）。
 */

/** 附件行（{file_path, original_name}）→ downloadToDirectory entries。 */
export function imageEntries(images) {
  return (images || [])
    .filter((a) => a && a.file_path)
    .map((a) => ({ filePath: a.file_path, name: a.original_name || '图片' }));
}

/**
 * @param {Array} images 附件行或 {filePath, name} 待上传图片混合列表（自动识别两种形态）
 * @param {(n: number) => void} onDone 成功落盘后的回调（Toast 文案由调用方决定）
 * @param {(err: Error) => void} onError
 */
export async function downloadImagesToDirectory(images, onDone, onError) {
  const entries = (images || [])
    .filter((a) => (a && (a.file_path || a.filePath)))
    .map((a) => ({
      filePath: a.file_path || a.filePath,
      name: a.original_name || a.name || '图片',
    }));
  if (entries.length === 0) return null;
  try {
    const out = await window.api.file.downloadToDirectory({ entries });
    if (out) onDone?.((out.saved || []).length);
    return out;
  } catch (e) {
    onError?.(e);
    return null;
  }
}
