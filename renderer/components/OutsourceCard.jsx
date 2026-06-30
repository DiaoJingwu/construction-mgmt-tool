import React from 'react';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function OutsourceCard({ order, summary, onClick }) {
  const settled = !!order.is_settled;

  return (
    <div
      className="card"
      style={{ cursor: 'pointer', marginBottom: 8 }}
      onClick={() => onClick(order.id)}
      role="button"
      tabIndex={0}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(order.id);
        }
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            <span>🏗</span>
            <span style={{ marginRight: 12, marginLeft: 6 }}>{order.outsourcer}</span>
            <span style={{ color: '#888', fontWeight: 400, fontSize: 13 }}>{order.order_date}</span>
          </div>
          <div style={{ fontSize: 12, color: '#666' }}>
            {summary.itemCount} 项 · ¥{formatCurrency(order.total_amount)}
          </div>
          {order.installation_date && (
            <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>
              🔧 关联安装：{order.installation_date}
            </div>
          )}
          {order.remark && (
            <div style={{ fontSize: 12, color: '#888', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 300 }}>
              📝 {order.remark}
            </div>
          )}
        </div>
        <div>
          {settled ? (
            <span className="tag tag-green">已结算</span>
          ) : (
            <span className="tag tag-yellow">未结算</span>
          )}
        </div>
      </div>
    </div>
  );
}
