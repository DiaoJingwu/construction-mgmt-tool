/**
 * RecordAttachments —— 表格行内的附件区（上传 / 单个下载 / 多选打包下载）
 *
 * 一个附件一条 chip：勾选框（多选打包用）+ 文件名（省略号截断）+ 下载按钮。
 * 传入 onPreview 时，文件名变成可点击的「查看」入口：图片走大图预览，
 * 非图片（PDF / Word）走系统默认程序打开（shell.openPath，路径仍受 data 目录边界约束）。
 * 打包下载的入口在只读抽屉里（列表页的附件列已下线），选择状态由
 * useAttachmentSelection() 持有 —— 跨行多选时状态必须活在列表页这一层。
 *
 * 下载链路（主进程）：
 *   file:downloadAttachment —— 单个附件另存为
 *   file:downloadZip       —— 多选附件打包成 zip
 */

import React, { useCallback, useMemo, useState } from 'react';
import { IconDownload, IconEye, IconPaperclip, IconUpload } from './Icons';
import Button from './ui/Button';
import Checkbox from './ui/Checkbox';

/** 按扩展名猜附件类型（与 attachments.file_type 枚举一致）。 */
function guessFileType(name) {
  const ext = (name || '').split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  return 'word';
}

/**
 * 多选附件的选择状态（挂在列表页这一层，跨行共享）。
 * key 用「来源类型:附件 id」，避免不同业务的 id 撞车。
 */
export function useAttachmentSelection() {
  const [selected, setSelected] = useState({});

  const toggle = useCallback((key, attachment) => {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[key]) {
        delete next[key];
      } else {
        next[key] = {
          filePath: attachment.file_path,
          name: attachment.original_name || '附件',
        };
      }
      return next;
    });
  }, []);

  const clear = useCallback(() => setSelected({}), []);

  const entries = useMemo(() => Object.values(selected), [selected]);

  return { selected, toggle, clear, entries, count: entries.length };
}

/**
 * 行内附件单元格。
 *
 * @param {Array} attachments       该记录的附件行
 * @param {string} sourceType       shipment / installation / outsource / acceptance_upload
 * @param {number} sourceId         所属记录 id
 * @param {boolean} readOnly        归档项目 / 只读态：不显示上传入口
 * @param {object} selection        useAttachmentSelection() 的返回值
 * @param {(attachment) => void} onChanged  上传成功后回调（列表刷新）
 * @param {(attachment) => void} onPreview  点文件名查看内容（可选；不传则文件名不可点）
 */
export default function AttachmentCell({
  attachments = [],
  sourceType,
  sourceId,
  readOnly = false,
  selection,
  onChanged,
  onPreview,
}) {
  const [busy, setBusy] = useState(false);

  const handleUpload = async (e) => {
    if (e) e.stopPropagation();
    if (busy) return;
    let paths = [];
    try {
      paths = await window.api.file.selectFiles('document');
    } catch (err) {
      alert('选择文件失败: ' + (err.message || err));
      return;
    }
    if (!paths || paths.length === 0) return;

    setBusy(true);
    try {
      for (const p of paths) {
        const name = p.split(/[\\/]/).pop();
        try {
          const dest = await window.api.file.saveFile(p);
          const result = await window.api.attachment.create({
            sourceType,
            sourceId,
            fileType: guessFileType(name),
            filePath: dest,
            originalName: name,
          });
          onChanged?.({
            id: result.id,
            source_type: sourceType,
            source_id: sourceId,
            file_type: guessFileType(name),
            file_path: dest,
            original_name: name,
          });
        } catch (err) {
          alert(`上传 ${name} 失败: ${err.message || err}`);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (attachment, e) => {
    if (e) e.stopPropagation();
    try {
      await window.api.file.downloadAttachment({
        filePath: attachment.file_path,
        defaultName: attachment.original_name,
      });
    } catch (err) {
      alert('下载失败: ' + (err.message || err));
    }
  };

  const isChecked = (attachment) => !!selection?.selected?.[`${sourceType}:${attachment.id}`];

  return (
    <div className="record-attachments" onClick={(e) => e.stopPropagation()}>
      {attachments.length === 0 && <span className="cell-muted">—</span>}
      {attachments.map((attachment) => {
        const key = `${sourceType}:${attachment.id}`;
        return (
          <span key={attachment.id} className="record-attachment-chip">
            <Checkbox
              checked={isChecked(attachment)}
              onChange={() => selection?.toggle?.(key, attachment)}
              label={`选择附件 ${attachment.original_name || ''}`}
            />
            <span className="icon icon-sm"><IconPaperclip /></span>
            {onPreview ? (
              <button
                type="button"
                className="record-attachment-view"
                aria-label={`查看 ${attachment.original_name || '附件'}`}
                title="点击查看"
                onClick={(e) => { e.stopPropagation(); onPreview(attachment); }}
              >
                <span className="icon icon-sm"><IconEye /></span>
                <span className="record-attachment-name">{attachment.original_name}</span>
              </button>
            ) : (
              <span className="record-attachment-name" title={attachment.original_name}>
                {attachment.original_name}
              </span>
            )}
            <button
              type="button"
              className="record-attachment-btn"
              aria-label={`下载 ${attachment.original_name || '附件'}`}
              title="下载"
              onClick={(e) => handleDownload(attachment, e)}
            >
              <span className="icon icon-sm"><IconDownload /></span>
            </button>
          </span>
        );
      })}
      {!readOnly && (
        <button
          type="button"
          className="record-attachment-btn"
          aria-label="上传附件"
          title="上传附件"
          disabled={busy}
          onClick={handleUpload}
        >
          <span className="icon icon-sm"><IconUpload /></span>
        </button>
      )}
    </div>
  );
}

