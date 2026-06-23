import React from 'react';

export default function InstallationCard({ installation, summary, onClick }) {
  const confirmed = !!installation.customer_confirmed;

  return (
    <div
      className="card"
      style={{ cursor: 'pointer', marginBottom: 8 }}
      onClick={() => onClick(installation.id)}
      role="button"
      tabIndex={0}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(installation.id);
        }
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            <span>🔧</span>
            <span style={{ marginRight: 12, marginLeft: 6 }}>{installation.record_date}</span>
            {installation.remark && (
              <span style={{ color: '#888', fontWeight: 400 }}>{installation.remark}</span>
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
    </div>
  );
}
