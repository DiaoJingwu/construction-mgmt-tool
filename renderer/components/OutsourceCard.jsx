import React from 'react';
import { IconToolbox, IconWrench, IconNote } from './Icons';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function OutsourceCard({ order, summary, onClick }) {
  const settled = !!order.is_settled;

  return (
    <div
      className="card record-card"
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
      <div className="record-card-head">
        <div className="record-card-main">
          <div className="record-card-title">
            <span className="icon icon-md"><IconToolbox /></span>
            <span>{order.outsourcer}</span>
            <span className="record-card-ref record-card-date">{order.order_date}</span>
          </div>
          <div className="record-card-sub">
            {summary.itemCount} 项 · ¥{formatCurrency(order.total_amount)}
          </div>
          {order.installation_date && (
            <div className="record-card-meta">
              <span className="icon icon-sm"><IconWrench /></span>
              关联安装：{order.installation_date}
            </div>
          )}
          {order.remark && (
            <div className="record-card-meta is-ellipsis" title={order.remark}>
              <span className="icon icon-sm"><IconNote /></span>
              {order.remark}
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
