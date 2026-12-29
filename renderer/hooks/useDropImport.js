/**
 * useDropImport —— 四个拖拽区（发货 / 安装 / 外协详情弹窗 + 验收上传弹窗）共用的
 * 拖放 / 点击选择实现。
 *
 * 为什么抽成共用实现：
 *  - 四个弹窗原本各抄一份逻辑，规则不一致（有的按 MIME 判、有的按扩展名判），
 *    不支持类型的处理也不一样（有的静默丢弃、有的弹窗）。
 *
 * 关键约束：
 *  - **零同步 IPC**：旧实现在拖放回调里 sendSync 授权路径，同步 IPC 会阻塞渲染
 *    线程 —— 拖大文件时整个窗口失去响应（本次要修的 P0 卡死）。
 *    现在路径解析走 preload 的 webUtils.getPathForFile（纯本地调用、无 IPC），
 *    「授权 + 复制进 data/files」由主进程 file:importFiles **一次异步**完成，渲染层只 await。
 *  - **统一规则**：类型不在白名单 → 可见提示；一个都不合格 → 提示拖入有效文件；
 *    单个文件失败 → 逐个报出失败原因（不静默丢文件）。
 *  - **安全**：渲染层只把真实 File 对象交给 preload，磁盘路径由 preload 现场解析，
 *    渲染层无法凭空指定任意路径（主进程另有扩展名白名单 + 授权集合把关）。
 */

import { useCallback, useState } from 'react';

/** 图片类扩展名。 */
export const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'];

/** 文档类扩展名（PDF / Word / Excel / 图片；验收上传工作台的确认单白名单）。 */
export const DOCUMENT_EXTS = [...IMAGE_EXTS, '.pdf', '.doc', '.docx', '.xls', '.xlsx'];

/** 取小写扩展名（无扩展名返回空串）。 */
export function extOf(name) {
  const s = String(name || '');
  const i = s.lastIndexOf('.');
  return i < 0 ? '' : s.slice(i).toLowerCase();
}

/**
 * @param {object} opts
 * @param {string[]} opts.accept       允许的扩展名（小写，含点）
 * @param {string}   opts.acceptLabel  白名单的可读描述（提示文案用）
 * @param {string}   opts.invalidLabel "请拖入有效的 ___" 里的 ___（如「图片文件」）
 * @param {string}   opts.pickType     点击选择时的对话框类型（image / document）
 * @param {(files: Array<{name: string, filePath: string, fileType: string}>) => void} opts.onFiles
 * @param {(message: string) => void} opts.onError  可见提示（弹窗或内联错误块）
 */
export default function useDropImport({
  accept,
  acceptLabel = '文件',
  invalidLabel = '文件',
  pickType = 'image',
  onFiles,
  onError,
}) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [busy, setBusy] = useState(false);

  const report = useCallback((message) => {
    if (message) onError?.(message);
  }, [onError]);

  const importEntries = useCallback(async (entries) => {
    const result = await window.api.file.importFiles(entries);
    return result || { files: [], failed: [] };
  }, []);

  const handleDrop = useCallback(async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const dropped = Array.from(e.dataTransfer?.files || []);
    if (dropped.length === 0) {
      report(`请拖入有效的${invalidLabel}`);
      return;
    }
    // 先解析真实磁盘路径：解析不到说明不是磁盘文件（浏览器里拖进来的文本 / 链接）
    const usable = [];
    dropped.forEach((f) => {
      const p = window.api.webUtils.getPathForFile(f);
      if (p) usable.push({ file: f, path: p });
    });
    if (usable.length === 0) {
      report(`请拖入有效的${invalidLabel}`);
      return;
    }
    const accepted = usable.filter((r) => accept.includes(extOf(r.file.name)));
    const unsupported = usable.filter((r) => !accept.includes(extOf(r.file.name)));
    if (accepted.length === 0) {
      report(
        `请拖入有效的${invalidLabel}（不支持的文件类型：${unsupported.map((r) => r.file.name).join('、')}，只支持 ${acceptLabel}）`
      );
      return;
    }
    setBusy(true);
    try {
      const result = await importEntries(accepted.map((r) => r.file));
      const imported = result.files || [];
      const failed = result.failed || [];
      if (imported.length > 0) onFiles?.(imported);
      const messages = [];
      if (failed.length > 0) {
        messages.push(failed.map((f) => `上传 ${f.name} 失败: ${f.reason || '未知错误'}`).join('\n'));
      }
      if (unsupported.length > 0) {
        messages.push(
          `不支持的文件类型：${unsupported.map((r) => r.file.name).join('、')}（只支持 ${acceptLabel}）`
        );
      }
      if (messages.length > 0) report(messages.join('\n'));
    } catch (err) {
      report(`上传失败: ${err?.message || err}`);
    } finally {
      setBusy(false);
    }
  }, [accept, acceptLabel, invalidLabel, onFiles, importEntries, report]);

  const handlePick = useCallback(async () => {
    if (busy) return;
    const paths = await window.api.file.selectFiles(pickType);
    if (!paths || paths.length === 0) return;
    setBusy(true);
    try {
      const result = await importEntries(paths);
      const imported = result.files || [];
      const failed = result.failed || [];
      if (imported.length > 0) onFiles?.(imported);
      if (failed.length > 0) {
        report(failed.map((f) => `上传 ${f.name} 失败: ${f.reason || '未知错误'}`).join('\n'));
      }
    } catch (err) {
      report(`上传失败: ${err?.message || err}`);
    } finally {
      setBusy(false);
    }
  }, [busy, pickType, importEntries, onFiles, report]);

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  return { isDragOver, busy, handleDrop, handlePick, handleDragOver, handleDragLeave };
}
