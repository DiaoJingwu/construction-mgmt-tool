import React from 'react';
import { deviceDetailParts, formatQuantity } from '../utils/recordAmounts';

/**
 * DeviceDetailCell —— 设备明细单元格
 *
 * 主文本：各货物的「名称 × 本次数量」（与改版前一致）
 * 紧跟其后：对侧累计数量的小字（如「已装 3」）
 * 悬停用原生 title 显示完整内容。
 */
export default function DeviceDetailCell({ rows = [], opposite = 'installed' }) {
  const parts = deviceDetailParts(rows, opposite);
  if (parts.length === 0) {
    return <span className="cell-text cell-muted">暂无明细</span>;
  }
  const full = parts
    .map((p) => `${p.name} ×${formatQuantity(p.quantity)}（${p.tag} ${formatQuantity(p.oppositeQty)}）`)
    .join('、');
  return (
    <span className="cell-text device-detail" title={full}>
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 && '、'}
          <span>{p.name} ×{formatQuantity(p.quantity)}</span>
          <small className="device-detail-opposite">{p.tag} {formatQuantity(p.oppositeQty)}</small>
        </React.Fragment>
      ))}
    </span>
  );
}
