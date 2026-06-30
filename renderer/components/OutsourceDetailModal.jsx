import React, { useState } from 'react';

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
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 800 }}>
        <div className="modal-header">
          <span>外协详情 · {order.order_date} · {order.outsourcer}</span>
          <button className="btn btn-sm" onClick={onClose}>✕</button>
        </div>

        <div style={{ fontSize: 13, color: '#555', marginBottom: 8, padding: '6px 8px', background: '#fafafa', borderRadius: 4 }}>
          备注：{order.remark || '（无）'}
        </div>

        {linkedInstallation && (
          <section style={{ marginBottom: 16, padding: '10px 12px', background: '#f5f5f5', borderRadius: 4 }}>
            <h4 style={{ marginBottom: 6 }}>关联安装记录</h4>
            <div style={{ fontSize: 13 }}>
              <div>日期：{linkedInstallation.record_date}</div>
              <div>
                设备明细：{linkedInstallation.items.map(it => `${it.name} ×${it.quantity}`).join('、') || '无明细'}
              </div>
            </div>
            {linkedInstallation.images && linkedInstallation.images.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>安装现场图片：</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, 80px)', gap: 8 }}>
                  {linkedInstallation.images.map((img, idx) => (
                    <div
                      key={img.id}
                      style={{ position: 'relative', width: 80, height: 80 }}
                    >
                      <img
                        src={`file:///${img.file_path.replace(/\\/g, '/').replace(/^\/+/, '')}`}
                        alt={img.original_name}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 4, cursor: 'pointer' }}
                        onClick={() => onImageClick ? onImageClick(linkedInstallation.images, idx) : onOpenFile(img.file_path)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        <div className="modal-body">
          {/* Section 1: 费用明细 */}
          <section style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h4>费用明细 ({items.length} 项)</h4>
              <button className="btn btn-sm" onClick={onExportItems}>导出Excel</button>
            </div>
            <table style={{ width: '100%', fontSize: 12 }}>
              <thead>
                <tr style={{ background: '#f5f5f5' }}>
                  <th style={{ padding: '4px 6px' }}>类别</th>
                  <th style={{ textAlign: 'left', padding: '4px 6px' }}>项目名称</th>
                  <th style={{ textAlign: 'right', padding: '4px 6px' }}>数量</th>
                  <th style={{ textAlign: 'right', padding: '4px 6px' }}>单价</th>
                  <th style={{ textAlign: 'right', padding: '4px 6px' }}>金额</th>
                  <th style={{ padding: '4px 6px' }}>规格型号</th>
                  <th style={{ padding: '4px 6px' }}>单位</th>
                  <th style={{ padding: '4px 6px' }}>备注</th>
                </tr>
              </thead>
              <tbody>
                {items.map(it => (
                  <tr key={it.id}>
                    <td style={{ padding: '4px 6px' }}>
                      <span className="tag tag-gray">{it.category}</span>
                    </td>
                    <td style={{ padding: '4px 6px' }}>{it.name}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}>{it.quantity}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}>{formatCurrency(it.unit_price)}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right', fontWeight: 600 }}>{formatCurrency(it.total_price)}</td>
                    <td style={{ padding: '4px 6px', color: '#888' }}>{it.spec || '-'}</td>
                    <td style={{ padding: '4px 6px' }}>{it.unit || '-'}</td>
                    <td style={{ padding: '4px 6px', fontSize: 11, color: '#555' }}>{it.remark || '-'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ fontWeight: 600, background: '#fff8e1' }}>
                  <td colSpan={4} style={{ textAlign: 'right', padding: '4px 6px' }}>合计</td>
                  <td style={{ textAlign: 'right', padding: '4px 6px', color: '#e65100' }}>
                    {formatCurrency(items.reduce((s, it) => s + (it.total_price || 0), 0))}
                  </td>
                  <td colSpan={3}></td>
                </tr>
              </tfoot>
            </table>
          </section>

          <hr />

          {/* Section 2: 结算状态 */}
          <section style={{ margin: '16px 0' }}>
            <h4 style={{ marginBottom: 8 }}>结算状态</h4>
            {settled ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: '#e8f5e9', borderRadius: 4 }}>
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

          <hr />

          {/* Section 3: 确认单附件 */}
          <section style={{ margin: '16px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h4>确认单</h4>
              <button className="btn btn-sm" onClick={() => onUploadConfirmation(order.id)}>
                {confirmationAttachments.length > 0 ? '+ 添加更多' : '📋 上传确认附件 (PDF/Word/图片)'}
              </button>
            </div>
            {confirmationAttachments.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {confirmationAttachments.map(att => (
                  <div
                    key={att.id}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8,
                      padding: '6px 10px', background: '#e8f5e9', borderRadius: 4,
                    }}
                  >
                    <span>📎 {att.original_name}</span>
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

          <hr />

          {/* Section 4: 图片库 */}
          <section style={{ margin: '16px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h4>图片库</h4>
              <button className="btn btn-sm" onClick={handleClickUpload}>
                + 上传图片
              </button>
            </div>
            {imageAttachments.length > 0 ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, 80px)', gap: 8, marginBottom: 8 }}>
                {imageAttachments.map(img => (
                  <div
                    key={img.id}
                    data-testid={`thumbnail-${img.id}`}
                    style={{ position: 'relative', width: 80, height: 80 }}
                  >
                    <img
                      src={`file:///${img.file_path.replace(/\\/g, '/').replace(/^\/+/, '')}`}
                      alt={img.original_name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 4, cursor: 'pointer' }}
                      onClick={() => onOpenFile(img.file_path)}
                    />
                    <button
                      data-testid={`thumb-delete-${img.id}`}
                      type="button"
                      aria-label={`删除 ${img.original_name}`}
                      onClick={() => onDeleteImage(img)}
                      style={{
                        position: 'absolute', top: -8, right: -8,
                        width: 24, height: 24, borderRadius: '50%',
                        background: '#c62828', color: '#fff', border: 'none',
                        cursor: 'pointer', fontSize: 14, lineHeight: '24px',
                        padding: 0,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}
                    >×</button>
                  </div>
                ))}
              </div>
            ) : null}
            <div
              data-testid="drop-zone"
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              style={{
                border: isDragOver ? '2px dashed #1a237e' : '2px dashed #ccc',
                background: isDragOver ? '#f0f4ff' : 'transparent',
                borderRadius: 4,
                padding: '16px',
                textAlign: 'center',
                color: '#888',
                fontSize: 12,
              }}
            >
              拖拽图片到此处或点击上传
            </div>
          </section>
        </div>

        <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16 }}>
          <button className="btn" onClick={onClose}>关闭</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" onClick={() => onEdit?.(order.id)}>编辑</button>
            <button className="btn btn-danger" onClick={() => onDelete(order.id)}>删除外协记录</button>
          </div>
        </div>
      </div>
    </div>
  );
}
