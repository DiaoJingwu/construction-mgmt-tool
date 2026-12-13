import React, { useState } from 'react';
import Modal from './ui/Modal';
import Button from './ui/Button';
import Checkbox from './ui/Checkbox';
import DeviceDetailCell from './DeviceDetailCell';
import { sumRecordValue, formatCurrency } from '../utils/recordAmounts';

/**
 * RecordPickerModal — 引用弹窗：勾选要关联的记录
 *
 * 只列出**未被其它上传单占用**的记录（candidates 接口已过滤；
 * 编辑态还会带上本单自己已关联的记录）。
 *
 * 列（实机反馈第 5 轮）：复选框 → 日期 → 设备明细 → 金额 → 备注 → 状态
 *   · 「明细项数」列已下线；
 *   · 「设备明细」紧跟日期，显示方式与发货 / 安装记录列表一致；
 *   · 「金额」用 recordAmounts.js 的同一个取值函数（本次货物金额合计）；
 *   · 原「单号 / 名称」列改为「备注」，放在状态列前一格。
 *
 * 关闭入口只有头部 ✕（.modal-overlay 不挂 onClick）。
 */
export default function RecordPickerModal({ candidates, selected, onConfirm, onClose, title }) {
  const [checked, setChecked] = useState(() => new Set(selected || []));

  const rows = candidates || [];
  const allChecked = rows.length > 0 && rows.every(r => checked.has(r.id));
  const someChecked = rows.some(r => checked.has(r.id));

  const toggleAll = () => {
    const next = new Set(checked);
    const target = !allChecked;
    rows.forEach(r => {
      if (target) next.add(r.id);
      else next.delete(r.id);
    });
    setChecked(next);
  };

  return (
    <Modal
      title={title || '选择记录'}
      size="lg"
      onClose={onClose}
      footer={
        <div className="form-actions">
          <Button onClick={onClose}>取消</Button>
          <Button
            variant="primary"
            onClick={() => onConfirm([...checked])}
            disabled={checked.size === 0}
          >
            确定
          </Button>
        </div>
      }
    >
          {rows.length === 0 ? (
            <div className="empty-state"><p>没有可选择的记录</p></div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="matrix-table">
                <thead>
                  <tr>
                    <th className="col-check">
                      <Checkbox
                        checked={allChecked}
                        indeterminate={someChecked && !allChecked}
                        onChange={toggleAll}
                        label="全选"
                      />
                    </th>
                    <th>日期</th>
                    <th>设备明细</th>
                    <th className="col-right">金额</th>
                    <th>备注</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id}>
                      <td className="col-check">
                        <Checkbox
                          checked={checked.has(r.id)}
                          onChange={e => {
                            const next = new Set(checked);
                            if (e.target.checked) next.add(r.id);
                            else next.delete(r.id);
                            setChecked(next);
                          }}
                          label={`选择 ${r.remark || r.label || r.id}`}
                        />
                      </td>
                      <td>{r.record_date}</td>
                      <td>
                        <DeviceDetailCell rows={r.items || []} opposite="installed" />
                      </td>
                      <td className="col-right num">{formatCurrency(sumRecordValue(r.items || []))}</td>
                      <td>{r.remark || r.label || '-'}</td>
                      <td>{r.status_label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
    </Modal>
  );
}
