import React from 'react';
import AttachmentImage from './AttachmentImage';
import DropZone, { IMAGE_EXTS } from './DropZone';
import Modal from './ui/Modal';
import Button from './ui/Button';

export default function InstallationDetailModal({
  installation,
  items,
  attachments,
  onClose,
  onDelete,
  onEdit,
  onUploadImages,
  onDeleteImage,
  onOpenFile,
  onImageClick,
  readOnly = false,
}) {
  // 拖拽 / 点击选择统一走共用的 DropZone（见 hooks/useDropImport.js）：
  // 主进程一次异步完成「授权 + 复制进 data/files」，这里只把导入结果交给上层建附件记录。
  const handleUploaded = (files) => onUploadImages(files);

  const imageAttachments = attachments.filter(a => a.file_type === 'image');

  const title =
    `安装详情 · ${installation.record_date}` +
    (installation.remark ? ` · ${installation.remark}` : '');

  return (
    <Modal
      title={title}
      size="lg"
      onClose={onClose}
      footer={
        <div className="modal-footer">
          {!readOnly && (
            <div className="toolbar-right">
              <Button variant="primary" onClick={() => onEdit?.(installation.id)}>编辑</Button>
              <Button variant="danger" onClick={() => onDelete(installation.id)}>删除安装记录</Button>
            </div>
          )}
        </div>
      }
    >
      {/* Section 1: 安装明细 */}
      <section className="modal-section">
        <h4 className="modal-section-title">安装明细 ({items.length} 项)</h4>
        <table className="detail-table">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>设备</th>
              <th>规格</th>
              <th style={{ textAlign: 'right' }}>已发货</th>
              <th style={{ textAlign: 'right' }}>累计已装</th>
              <th style={{ textAlign: 'right' }}>本次</th>
              <th>安装位置</th>
            </tr>
          </thead>
          <tbody>
            {items.map(it => (
              <tr key={it.id}>
                <td className="cell-ellipsis" title={it.name}>{it.name}</td>
                <td className="cell-muted cell-ellipsis" title={it.spec || ''}>{it.spec}</td>
                <td className="col-right num">{it.shipped_qty ?? '-'}</td>
                <td className="col-right num">{it.cumulative_installed ?? '-'}</td>
                <td className="col-right num cell-strong">{it.quantity}</td>
                <td className="cell-muted cell-ellipsis" title={it.remark || ''}>{it.remark || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <hr className="modal-divider" />

      {/* 图片库（现场照片，按单条记录上传；确认单上传已收敛到「验收上传」工作台） */}
      <section className="modal-section">
        <h4 className="modal-section-title">图片库</h4>
        {imageAttachments.length > 0 ? (
          <div className="gallery-grid">
            {imageAttachments.map((img, idx) => (
              <div
                key={img.id}
                data-testid={`thumbnail-${img.id}`}
                className="gallery-item"
              >
                <AttachmentImage
                  filePath={img.file_path}
                  alt={img.original_name}
                  className="attachment-image"
                  onClick={() => onImageClick ? onImageClick(imageAttachments, idx) : onOpenFile(img.file_path)}
                />
                {!readOnly && (
                  <button
                    data-testid={`thumb-delete-${img.id}`}
                    type="button"
                    aria-label={`删除 ${img.original_name}`}
                    onClick={() => onDeleteImage(img)}
                    className="gallery-remove"
                  >×</button>
                )}
              </div>
            ))}
          </div>
        ) : null}
        {!readOnly && (
          <DropZone
            testId="drop-zone"
            label="拖拽图片到此处或点击上传"
            accept={IMAGE_EXTS}
            acceptLabel="图片文件"
            invalidLabel="图片文件"
            pickType="image"
            onFiles={handleUploaded}
            onError={(message) => alert(message)}
          />
        )}
      </section>
    </Modal>
  );
}
