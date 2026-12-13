import React from 'react';
import { deviceDetailParts, formatQuantity } from '../utils/recordAmounts';

/**
 * DeviceDetailCell —— 设备明细单元格
 *
 * 主文本：各货物的「名称 × 本次数量」（与改版前一致）。
 *
 * ⚠️ 每个设备后面的对侧累计小字（「已装 3」「已发 2」）已下线 ——
 *    实机反馈：这一列太挤，小字把设备名挤到换行。数量口径没变，
 *    只是不再在单元格里展示；需要看累计时去发货 / 安装记录列表。
 */
export default function DeviceDetailCell({ rows = [], opposite = 'installed' }) {
  const parts = deviceDetailParts(rows, opposite);
  if (parts.length === 0) {
    return <span className="cell-text cell-muted">暂无明细</span>;
  }
  const full = parts
    .map((p) => `${p.name} ×${formatQuantity(p.quantity)}`)
    .join('、');
  return (
    <span className="cell-text device-detail" title={full}>
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 && '、'}
          <span>{p.name} ×{formatQuantity(p.quantity)}</span>
        </React.Fragment>
      ))}
    </span>
  );
}
