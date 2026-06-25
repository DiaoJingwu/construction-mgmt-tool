import React from 'react';

export default function ShipmentCard({ shipment, summary, onClick, onExportRequisition }) {
  const confirmed = !!shipment.customer_confirmed;

  return (
    <div
      className="card"
      style={{ cursor: 'pointer', marginBottom: 8 }}
      onClick={() => onClick(shipment.id)}
      role="button"
      tabIndex={0}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(shipment.id);
        }
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            <span>📦</span>
            <span style={{ marginRight: 12, marginLeft: 6 }}>{shipment.record_date}</span>
            {shipment.doc_no && (
              <span style={{ color: '#888', fontWeight: 400 }}>{shipment.doc_no}</span>
            )}
          </div>
          <div style={{ fontSize: 12, color: '#666' }}>
            {summary.itemCount} 项 · 共 {summary.totalQty} 件
          </div>
        </div>
        <div>
          {confirmed ? (
            <span className="tag tag-green">已确认</span>
          ) : (
            <span className="tag tag-yellow">待确认</span>
          )}
        </div>
      </div>
      <div
        style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #eee' }}
        onClick={e => e.stopPropagation()}
        onKeyDown={e => e.stopPropagation()}
      >
        <button
          className="btn btn-sm"
          onClick={(e) => { e.stopPropagation(); onExportRequisition?.(shipment.id); }}
        >
          📋 请购单
        </button>
      </div>
    </div>
  );
}
