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
 * 列（实机反馈第 5 轮 + 外协结算上传实机反馈）：
 *   复选框 → 日期 → 外协单位 → 设备明细 → 金额 → 备注 → 状态
 *   · 「明细项数」列已下线；
 *   · 「设备明细」显示方式与发货 / 安装记录列表一致；
 *   · 「金额」取候选记录的金额（发货 / 安装 = 明细合计，外协 = 该单金额）；
 *   · 「外协单位」是新增列：外协记录取 outsource_orders.outsourcer，
 *     发货 / 安装来源没有这个概念 → 显示「-」；
 *   · 「备注」列**只显示 remark**，不再回退到 label ——
 *     外协记录的 label 就是外协单位，早前两者混在一格里（实机反馈）。
 *   · 列宽用 colgroup 百分比固定（table-layout: fixed），
 *     「设备明细」超长时单行省略号，不把整表撑宽。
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
            确认
          </Button>
        </div>
      }
    >
          {rows.length === 0 ? (
            <div className="empty-state"><p>没有可选择的记录</p></div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="matrix-table record-picker-table">
                {/* 列宽：百分比合计 100%；复选框列 ≥56px（对齐 .col-check 的宽度） */}
                <colgroup>
                  <col style={{ width: '7%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '17%' }} />
                  <col style={{ width: '25%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '18%' }} />
                  <col style={{ width: '10%' }} />
                </colgroup>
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
                    <th>外协单位</th>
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
                      <td className="record-picker-cell" title={r.outsourcer || ''}>{r.outsourcer || '-'}</td>
                      <td className="record-picker-detail">
                        <DeviceDetailCell rows={r.items || []} opposite="installed" />
                      </td>
                      <td className="col-right num">{formatCurrency(r.amount !== undefined ? r.amount : sumRecordValue(r.items || []))}</td>
                      <td className="record-picker-cell" title={r.remark || ''}>{r.remark || '-'}</td>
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
