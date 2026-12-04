import React, { useState } from 'react';
import AttachmentImage from './AttachmentImage';
import { IconPaperclip } from './Icons';

export default function ShipmentDetailModal({
  shipment,
  items,
  attachments,
  onClose,
  onDelete,
  onEdit,
  onUploadPdf,
  onDeletePdf,
  onUploadImages,
  onDeleteImage,
  onOpenFile,
  onImageClick,
}) {
  const [isDragOver, setIsDragOver] = useState(false);

  const handleClickUpload = async () => {
    const paths = await window.api.file.selectFiles('image');
    if (!paths || paths.length === 0) return;
    const items = paths.map(p => ({
      name: p.split(/[\\/]/).pop(),
      path: p,
    }));
    onUploadImages(items);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    const items = files
      .filter(f => f.type.startsWith('image/'))
      .map(f => {
        const path = window.api.webUtils.getPathForFile(f);
        return path ? { name: f.name, path } : null;
      })
      .filter(Boolean);
    if (items.length === 0) {
      alert('请拖入有效的图片文件');
      return;
    }
    onUploadImages(items);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const confirmed = !!shipment.customer_confirmed;
  const pdfAttachment = attachments.find(a => a.file_type === 'pdf');
  const imageAttachments = attachments.filter(a => a.file_type === 'image');

  return (
    <div className="modal-overlay">
      <div className="modal-content modal-lg" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>发货详情 · {shipment.record_date}{shipment.doc_no ? ` · ${shipment.doc_no}` : ''}
            {shipment.delivery_date ? ` · 到货 ${shipment.delivery_date}` : ''}
            {shipment.service_entry_date ? ` · 进场 ${shipment.service_entry_date}` : ''}
          </span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        <div className="modal-body">
          {/* Section 1: 发货明细 */}
          <section className="modal-section">
            <h4 className="modal-section-title">发货明细 ({items.length} 项)</h4>
            <table className="detail-table">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>设备</th>
                  <th>规格</th>
                  <th style={{ textAlign: 'right' }}>合同量</th>
                  <th style={{ textAlign: 'right' }}>累计已发</th>
                  <th style={{ textAlign: 'right' }}>本次</th>
                </tr>
              </thead>
              <tbody>
                {items.map(it => (
                  <tr key={it.id}>
                    <td className="cell-ellipsis" title={it.name}>{it.name}</td>
                    <td className="cell-muted cell-ellipsis" title={it.spec || ''}>{it.spec}</td>
                    <td className="col-right num">{it.contract_qty ?? '-'}</td>
                    <td className="col-right num">{it.cumulative ?? '-'}</td>
                    <td className="col-right num cell-strong">{it.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <hr className="modal-divider" />

          {/* Section 2: 客户确认单 */}
          <section className="modal-section">
            <h4 className="modal-section-title">客户确认单</h4>
            {pdfAttachment ? (
              <div className="file-chip">
                <span className="icon icon-sm"><IconPaperclip /></span>
                <span>{pdfAttachment.original_name}</span>
                <button className="btn btn-sm" onClick={() => onOpenFile(pdfAttachment.file_path)}>查看</button>
                <button className="btn btn-sm" onClick={() => onUploadPdf(shipment.id)}>重传</button>
                <button className="btn btn-sm btn-danger" onClick={() => onDeletePdf(pdfAttachment)}>删除</button>
              </div>
            ) : (
              <button className="btn btn-primary" onClick={() => onUploadPdf(shipment.id)}>
                📋 上传 PDF 确认
              </button>
            )}
          </section>

          <hr className="modal-divider" />

          {/* Section 3: 图片库 */}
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
                    <button
                      data-testid={`thumb-delete-${img.id}`}
                      type="button"
                      aria-label={`删除 ${img.original_name}`}
                      onClick={() => onDeleteImage(img)}
                      className="gallery-remove"
                    >×</button>
                  </div>
                ))}
              </div>
            ) : null}
            <div
              data-testid="drop-zone"
              role="button"
              tabIndex={0}
              onClick={handleClickUpload}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleClickUpload();
                }
              }}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              className={`drop-zone${isDragOver ? ' is-over' : ''}`}
            >
              拖拽图片到此处或点击上传
            </div>
          </section>
        </div>

        <div className="modal-footer modal-footer-split">
          <button className="btn" onClick={onClose}>关闭</button>
          <div className="toolbar-right">
            <button className="btn btn-primary" onClick={() => onEdit?.(shipment.id)}>编辑</button>
            <button className="btn btn-danger" onClick={() => onDelete(shipment.id)}>删除发货记录</button>
          </div>
        </div>
      </div>
    </div>
  );
}