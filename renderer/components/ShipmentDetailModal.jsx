import React, { useState } from 'react';
import AttachmentImage from './AttachmentImage';
import { IconPencil, IconTrash } from './Icons';

export default function ShipmentDetailModal({
  shipment,
  items,
  attachments,
  expresses = [],
  phoneTail = '',
  onClose,
  onDelete,
  onEdit,
  onUploadImages,
  onDeleteImage,
  onOpenFile,
  onImageClick,
  onAddExpress,
  onEditExpress,
  onRemoveExpress,
  onTrackExpress,
  readOnly = false,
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

          {/* 快递与物流（运单 ↔ 货物明细 多对多；查物流走浏览器打开快递查询页） */}
          <section className="modal-section">
            <h4 className="modal-section-title">快递与物流 ({expresses.length} 个运单)</h4>
            {expresses.length > 0 ? (
              <div className="express-row-list">
                {expresses.map(ex => (
                  <div className="express-row" key={ex.id}>
                    <span className="express-no">{ex.express_no}</span>
                    {ex.carrier
                      ? <span className="tag tag-blue">{ex.carrier}</span>
                      : <span className="tag tag-gray">自动识别</span>}
                    <span className="express-goods" title={ex.goodsSummary}>
                      {ex.goodsSummary || '未关联货物'}
                    </span>
                    <span className="express-actions">
                      <button
                        className="btn btn-sm"
                        onClick={() => onTrackExpress?.(ex)}
                        title="用系统浏览器打开快递查询页"
                      >
                        🔍 查物流
                      </button>
                      {!readOnly && (
                        <>
                          <button
                            className="btn btn-sm btn-icon-only"
                            aria-label={`编辑运单 ${ex.express_no}`}
                            title="编辑运单"
                            onClick={() => onEditExpress?.(ex)}
                          >
                            <IconPencil size={12} />
                          </button>
                          <button
                            className="btn btn-sm btn-icon-only"
                            aria-label={`删除运单 ${ex.express_no}`}
                            title="删除运单"
                            onClick={() => onRemoveExpress?.(ex)}
                          >
                            <IconTrash size={12} />
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="cell-muted">未回填快递单号</div>
            )}

            {!readOnly && (
              <div style={{ marginTop: 'var(--space-3)' }}>
                <button className="btn btn-sm" onClick={() => onAddExpress?.()}>+ 添加运单</button>
              </div>
            )}

            <div className="express-hint-box">
              「查物流」用系统浏览器打开快递100查询页，运单号自动带入；
              {phoneTail
                ? <>顺丰 / 中通等需校验手机号后四位 —— 点「查物流」时会自动把 <strong>{phoneTail}</strong> 复制到剪贴板。</>
                : <>部分快递公司需校验手机号后四位 —— 请先在项目基础信息里填写「联系电话」。</>}
            </div>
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
            )}
          </section>
        </div>

        <div className="modal-footer">
          {!readOnly && (
            <div className="toolbar-right">
              <button className="btn btn-primary" onClick={() => onEdit?.(shipment.id)}>编辑</button>
              <button className="btn btn-danger" onClick={() => onDelete(shipment.id)}>删除发货记录</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}