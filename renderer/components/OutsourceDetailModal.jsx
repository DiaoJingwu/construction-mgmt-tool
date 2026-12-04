import React, { useState } from 'react';
import AttachmentImage from './AttachmentImage';
import { IconPaperclip } from './Icons';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function OutsourceDetailModal({
  order,
  items,
  attachments,
  linkedInstallation,
  onClose,
  onDelete,
  onEdit,
  onUploadConfirmation,
  onDeleteAttachment,
  onUploadImages,
  onDeleteImage,
  onOpenFile,
  onImageClick,
  onToggleSettlement,
  onExportItems,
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

  const settled = !!order.is_settled;
  const confirmationAttachments = attachments.filter(
    a => a.file_type === 'pdf' || a.file_type === 'word' || a.file_type === 'image'
  );
  const imageAttachments = attachments.filter(a => a.file_type === 'image');

  return (
    <div className="modal-overlay">
      <div className="modal-content modal-lg" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>外协详情 · {order.order_date} · {order.outsourcer}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        <div className="modal-body">
        <div className="remark-bar">
          备注：{order.remark || '（无）'}
        </div>

        {linkedInstallation && (
          <section className="linked-panel">
            <h4 className="modal-section-title">关联安装记录</h4>
            <div className="record-card-sub">
              <div>日期：{linkedInstallation.record_date}</div>
              <div>
                设备明细：{linkedInstallation.items.map(it => `${it.name} ×${it.quantity}`).join('、') || '无明细'}
              </div>
            </div>
            {linkedInstallation.images && linkedInstallation.images.length > 0 && (
              <div style={{ marginTop: 'var(--space-2)' }}>
                <div className="record-card-meta" style={{ marginBottom: 'var(--space-1)' }}>安装现场图片：</div>
                <div className="gallery-grid">
                  {linkedInstallation.images.map((img, idx) => (
                    <div
                      key={img.id}
                      className="gallery-item"
                    >
                      <AttachmentImage
                        filePath={img.file_path}
                        alt={img.original_name}
                        className="attachment-image"
                        onClick={() => onImageClick ? onImageClick(linkedInstallation.images, idx) : onOpenFile(img.file_path)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

          {/* Section 1: 费用明细 */}
          <section className="modal-section">
            <div className="modal-section-title">
              <h4>费用明细 ({items.length} 项)</h4>
              <button className="btn btn-sm" onClick={onExportItems}>导出Excel</button>
            </div>
            <table className="detail-table">
              <thead>
                <tr>
                  <th>类别</th>
                  <th style={{ textAlign: 'left' }}>项目名称</th>
                  <th style={{ textAlign: 'right' }}>数量</th>
                  <th style={{ textAlign: 'right' }}>单价</th>
                  <th style={{ textAlign: 'right' }}>金额</th>
                  <th>规格型号</th>
                  <th>单位</th>
                  <th>备注</th>
                </tr>
              </thead>
              <tbody>
                {items.map(it => (
                  <tr key={it.id}>
                    <td>
                      <span className="tag tag-gray">{it.category}</span>
                    </td>
                    <td className="cell-ellipsis" title={it.name}>{it.name}</td>
                    <td className="col-right num">{it.quantity}</td>
                    <td className="col-right num">{formatCurrency(it.unit_price)}</td>
                    <td className="col-right num cell-strong">{formatCurrency(it.total_price)}</td>
                    <td className="cell-muted cell-ellipsis" title={it.spec || ''}>{it.spec || '-'}</td>
                    <td>{it.unit || '-'}</td>
                    <td className="cell-muted cell-ellipsis" title={it.remark || ''}>{it.remark || '-'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="footer-row footer-row-inside">
                  <td colSpan={4} style={{ textAlign: 'right' }}>合计</td>
                  <td className="col-right num" style={{ color: '#e65100' }}>
                    {formatCurrency(items.reduce((s, it) => s + (it.total_price || 0), 0))}
                  </td>
                  <td colSpan={3}></td>
                </tr>
              </tfoot>
            </table>
          </section>

          <hr className="modal-divider" />

          {/* Section 2: 结算状态 */}
          <section className="modal-section">
            <h4 className="modal-section-title">结算状态</h4>
            {settled ? (
              <div className="file-chip">
                <span className="tag tag-green">✓ 已结算</span>
                <button className="btn btn-sm" onClick={() => onToggleSettlement(order.id, 1)}>
                  取消结算
                </button>
              </div>
            ) : (
              <button className="btn btn-primary" onClick={() => onToggleSettlement(order.id, 0)}>
                💰 确认结算
              </button>
            )}
          </section>

          <hr className="modal-divider" />

          {/* Section 3: 确认单附件 */}
          <section className="modal-section">
            <div className="modal-section-title">
              <h4>确认单</h4>
              <button className="btn btn-sm" onClick={() => onUploadConfirmation(order.id)}>
                {confirmationAttachments.length > 0 ? '+ 添加更多' : '📋 上传确认附件 (PDF/Word/图片)'}
              </button>
            </div>
            {confirmationAttachments.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                {confirmationAttachments.map(att => (
                  <div key={att.id} className="file-chip">
                    <span className="icon icon-sm"><IconPaperclip /></span>
                    <span>{att.original_name}</span>
                    <button className="btn btn-sm" onClick={() => onOpenFile(att.file_path)}>查看</button>
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => onDeleteAttachment(att)}
                    >
                      删除
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <hr className="modal-divider" />

          {/* Section 4: 图片库 */}
          <section className="modal-section">
            <h4 className="modal-section-title">图片库</h4>
            {imageAttachments.length > 0 ? (
              <div className="gallery-grid">
                {imageAttachments.map(img => (
                  <div
                    key={img.id}
                    data-testid={`thumbnail-${img.id}`}
                    className="gallery-item"
                  >
                    <AttachmentImage
                      filePath={img.file_path}
                      alt={img.original_name}
                      className="attachment-image"
                      onClick={() => onOpenFile(img.file_path)}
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
            <button className="btn btn-primary" onClick={() => onEdit?.(order.id)}>编辑</button>
            <button className="btn btn-danger" onClick={() => onDelete(order.id)}>删除外协记录</button>
          </div>
        </div>
      </div>
    </div>
  );
}
