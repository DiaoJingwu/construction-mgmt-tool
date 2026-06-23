import React from 'react';

export default function ShipmentDetailModal({
  shipment,
  items,
  attachments,
  onClose,
  onDelete,
  onUploadPdf,
  onDeletePdf,
  onUploadImages,
  onDeleteImage,
  onOpenFile,
}) {
  const confirmed = !!shipment.customer_confirmed;
  const pdfAttachment = attachments.find(a => a.file_type === 'pdf');
  const imageAttachments = attachments.filter(a => a.file_type === 'image');

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 800 }}>
        <div className="modal-header">
          <span>发货详情 · {shipment.record_date}{shipment.doc_no ? ` · ${shipment.doc_no}` : ''}</span>
          <button className="btn btn-sm" onClick={onClose}>✕</button>
        </div>

        <div className="modal-body">
          {/* Section 1: 发货明细 */}
          <section style={{ marginBottom: 16 }}>
            <h4 style={{ marginBottom: 8 }}>发货明细 ({items.length} 项)</h4>
            <table style={{ width: '100%', fontSize: 12 }}>
              <thead>
                <tr style={{ background: '#f5f5f5' }}>
                  <th style={{ textAlign: 'left', padding: '4px 6px' }}>设备</th>
                  <th style={{ padding: '4px 6px' }}>规格</th>
                  <th style={{ textAlign: 'right', padding: '4px 6px' }}>合同量</th>
                  <th style={{ textAlign: 'right', padding: '4px 6px' }}>累计已发</th>
                  <th style={{ textAlign: 'right', padding: '4px 6px' }}>本次</th>
                </tr>
              </thead>
              <tbody>
                {items.map(it => (
                  <tr key={it.id}>
                    <td style={{ padding: '4px 6px' }}>{it.name}</td>
                    <td style={{ padding: '4px 6px', color: '#888' }}>{it.spec}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}>{it.contract_qty ?? '-'}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}>{it.cumulative ?? '-'}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right', fontWeight: 600 }}>{it.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <hr />

          {/* Section 2: 客户确认单 */}
          <section style={{ margin: '16px 0' }}>
            <h4 style={{ marginBottom: 8 }}>客户确认单</h4>
            {pdfAttachment ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: '#e8f5e9', borderRadius: 4 }}>
                <span>📎 {pdfAttachment.original_name}</span>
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

          <hr />

          {/* Section 3: 图片库 */}
          <section style={{ margin: '16px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h4>图片库</h4>
              <button className="btn btn-sm" onClick={() => {/* drag-drop task 6 处理 */}}>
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
              style={{
                border: '2px dashed #ccc',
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
          <button className="btn btn-danger" onClick={() => onDelete(shipment.id)}>删除发货记录</button>
        </div>
      </div>
    </div>
  );
}