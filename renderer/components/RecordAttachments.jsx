/**
 * RecordAttachments —— 抽屉里的附件区（现仅工作台抽屉调用：预览 / 勾选批量下载 / 上传）
 *
 * 一个附件一行（紧凑列表行，方案 A）：勾选框 + 可点击的文件名 + 类型小字。
 * 传入 onPreview 时，点文件名：图片走大图预览，非图片（PDF / Word）走系统默认程序
 * 打开（shell.openPath，路径仍受 data 目录边界约束）。**勾选框不触发预览**。
 * ⚠️ 单个附件的下载按钮已下线 —— 下载统一走抽屉里的「批量下载」：
 *   file:downloadToDirectory —— 勾选的附件弹目录选择框后原文件直落（不打包 zip）
 * 选择状态由 useAttachmentSelection() 持有 —— 跨行多选时状态必须活在列表页这一层。
 */

import React, { useCallback, useMemo, useState } from 'react';
import { IconUpload } from './Icons';
import Button from './ui/Button';
import Checkbox from './ui/Checkbox';
import InlineNotice, { useNotice } from './InlineNotice';

/** 附件类型小字（attachments.file_type 枚举 → 中文标签）。 */
const TYPE_LABEL = { image: '图片', pdf: 'PDF', word: 'Word', excel: 'Excel' };

/** 按扩展名猜附件类型（与 attachments.file_type 枚举一致；
 *  2026-12-29 起 xls / xlsx 归 excel，不再一律误归 word）。 */
function guessFileType(name) {
  const ext = (name || '').split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'xls' || ext === 'xlsx') return 'excel';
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
  // 非阻塞内联提示条（替代会冻结 <dialog> 焦点的 window.alert）—— 见 components/InlineNotice.jsx
  const [notice, setNotice] = useNotice();

  const handleUpload = async (e) => {
    if (e) e.stopPropagation();
    if (busy) return;
    let paths = [];
    try {
      paths = await window.api.file.selectFiles('document');
    } catch (err) {
      setNotice({ type: 'danger', text: '选择文件失败: ' + (err.message || err) });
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
          setNotice({ type: 'danger', text: `上传 ${name} 失败: ${err.message || err}` });
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const isChecked = (attachment) => !!selection?.selected?.[`${sourceType}:${attachment.id}`];

  return (
    <div className="record-attachments" onClick={(e) => e.stopPropagation()}>
      {attachments.length === 0 && <span className="cell-muted">—</span>}
      {attachments.map((attachment) => {
        const key = `${sourceType}:${attachment.id}`;
        return (
          <div
            key={attachment.id}
            className="record-attachment-chip"
            onClick={(e) => {
              // 点复选框只切换勾选，不触发预览；点整行 / 文件名才打开预览
              if (!onPreview) return;
              if (e.target.closest('.record-attachment-check')) return;
              onPreview(attachment);
            }}
          >
            <span className="record-attachment-check" onClick={(e) => e.stopPropagation()}>
              <Checkbox
                checked={isChecked(attachment)}
                onChange={() => selection?.toggle?.(key, attachment)}
                label={`选择附件 ${attachment.original_name || ''}`}
              />
            </span>
            {onPreview ? (
              <button
                type="button"
                className="record-attachment-name"
                aria-label={`查看 ${attachment.original_name || '附件'}`}
                title={attachment.original_name}
                onClick={(e) => { e.stopPropagation(); onPreview(attachment); }}
              >
                {attachment.original_name}
              </button>
            ) : (
              <span className="record-attachment-name" title={attachment.original_name}>
                {attachment.original_name}
              </span>
            )}
            <span className="record-attachment-meta">{TYPE_LABEL[attachment.file_type] || '文件'}</span>
          </div>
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
      <InlineNotice notice={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

