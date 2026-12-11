import React, { useMemo, useState } from 'react';
import Modal from './ui/Modal';
import Checkbox from './ui/Checkbox';

/**
 * ShipmentExpressModal — 发货运单（快递单号）录入 / 编辑弹窗
 *
 * 一对多的表达方式：
 *  - 一个运单（快递单号）可勾选**多条**货物明细 → 一个单号对应多个货物；
 *  - 同一货物明细可被**多个**运单覆盖（数量拆分）→ 一行货拆多个快递。
 *
 * UI 约定：
 *  - 快递公司用 chip 按钮组，**不用原生 select**（合同详情页内禁用原生 select）；
 *  - 弹窗只能通过页头 ✕ 关闭（蒙版点击不关闭）；
 *  - 勾选行才可编辑「本单号数量」，默认填「本次发货量 - 其他运单已占用」；
 *  - 关联货物的勾选框用项目统一的 ui/Checkbox（与「从合同清单选择」「导出到货确认单」
 *    两个表格选择器一致）：带无障碍名称「选择该行」，尺寸与表格刻度一致。
 *
 * ⚠️ 外壳必须走 ui/Modal（astryx Dialog → 原生 <dialog>）：
 *   本弹窗是从「发货详情」弹窗里点「+ 添加运单」打开的，而发货详情已经是
 *   原生 <dialog>（top layer）。若本弹窗留在普通流里：
 *     · top layer 永远绘制在普通流 z-index 之上 → 本弹窗被盖在详情弹窗后面；
 *     · 更致命的是，原生模态 <dialog> 打开后文档其余部分被标记为 inert，
 *       本弹窗正落在那个 inert 区域里 → 复选框根本不参与命中测试，鼠标点不到。
 *   改成 <dialog> 后本弹窗进入 top layer 栈顶，既压得住详情弹窗，也不再是 inert 区域。
 */
export const CARRIERS = ['顺丰', '中通', '圆通', '韵达', '申通', '极兔', '德邦', '京东', 'EMS', '邮政'];

export default function ShipmentExpressModal({
  express,
  items,
  usedQty = {},
  phoneTail = '',
  onClose,
  onSave,
}) {
  const isEdit = !!express;

  const [expressNo, setExpressNo] = useState(express?.express_no || '');
  const [carrier, setCarrier] = useState(express?.carrier || '');
  const [remark, setRemark] = useState(express?.remark || '');
  const [saving, setSaving] = useState(false);

  // 勾选状态与本单号数量：{ [item_id]: { checked, quantity } }
  const [rows, setRows] = useState(() => {
    const map = {};
    for (const it of items) {
      const shipped = Number(it.quantity) || 0;
      const used = Number(usedQty[it.item_id]) || 0;
      const remain = Math.max(shipped - used, 0);
      map[it.item_id] = { checked: false, quantity: remain };
    }
    // 编辑态：已有运单的关联行默认勾选
    if (express?.items) {
      for (const link of express.items) {
        if (map[link.item_id]) {
          map[link.item_id] = { checked: true, quantity: Number(link.quantity) || 0 };
        }
      }
    }
    return map;
  });

  const entries = useMemo(
    () => Object.entries(rows)
      .filter(([, v]) => v.checked)
      .map(([item_id, v]) => ({ item_id: Number(item_id), quantity: Number(v.quantity) || 0 })),
    [rows]
  );

  const toggleRow = (itemId, checked) => {
    setRows(prev => ({ ...prev, [itemId]: { ...prev[itemId], checked } }));
  };

  const setQty = (itemId, quantity) => {
    setRows(prev => ({ ...prev, [itemId]: { ...prev[itemId], quantity } }));
  };

  const handleSave = async () => {
    if (!expressNo.trim()) {
      alert('请输入快递单号');
      return;
    }
    if (entries.length === 0) {
      alert('请至少勾选一项关联货物');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        expressNo: expressNo.trim(),
        carrier,
        remark,
        items: entries,
      });
    } catch (e) {
      alert('保存失败: ' + (e.message || e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={isEdit ? '编辑运单' : '添加运单'}
      size="lg"
      onClose={onClose}
      footer={
        <div className="form-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn btn-primary" onClick={handleSave} disabled={saving}>保存</button>
        </div>
      }
    >
      <div className="form-row">
        <div className="form-group">
          <label>快递单号 *</label>
          <input
            value={expressNo}
            onChange={e => setExpressNo(e.target.value)}
            placeholder="快递单号"
          />
          <div className="form-hint">一个单号可关联多条货物；同一单号重复录入会自动合并。</div>
        </div>
        <div className="form-group">
          <label>快递公司</label>
          <div className="carrier-picker">
            <button
              type="button"
              className={`carrier-chip${carrier === '' ? ' on' : ''}`}
              onClick={() => setCarrier('')}
            >
              自动识别
            </button>
            {CARRIERS.map(c => (
              <button
                type="button"
                key={c}
                className={`carrier-chip${carrier === c ? ' on' : ''}`}
                onClick={() => setCarrier(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="form-group">
        <label>关联货物（可多选）</label>
        {items.length === 0 ? (
          <div className="empty-state"><p>本次发货没有明细，无法关联运单</p></div>
        ) : (
          <div className="table-wrap">
            <table className="detail-table express-picker-table">
              <thead>
                <tr>
                  <th className="col-check" style={{ width: 34 }}></th>
                  <th style={{ textAlign: 'left' }}>设备</th>
                  <th>规格</th>
                  <th style={{ textAlign: 'right' }}>本次发货</th>
                  <th style={{ textAlign: 'right' }}>本单号数量</th>
                </tr>
              </thead>
              <tbody>
                {items.map(it => {
                  const r = rows[it.item_id] || { checked: false, quantity: 0 };
                  return (
                    <tr key={it.item_id}>
                      <td className="col-check">
                        <Checkbox
                          checked={!!r.checked}
                          onChange={e => toggleRow(it.item_id, e.target.checked)}
                          label="选择该行"
                        />
                      </td>
                      <td className="cell-ellipsis" title={it.name}>{it.name}</td>
                      <td className="cell-muted cell-ellipsis" title={it.spec || ''}>{it.spec}</td>
                      <td className="col-right num">{it.quantity}</td>
                      <td className="col-right">
                        <input
                          type="number"
                          className="express-qty-input"
                          value={r.quantity}
                          disabled={!r.checked}
                          min={0}
                          onChange={e => setQty(it.item_id, e.target.value)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="form-hint">数量合计不得超过本次发货量；一个货物行也可拆到多个运单。</div>
      </div>

      {phoneTail && (
        <div className="express-hint-box">
          查快递需要的手机号后四位取自项目基础信息「联系电话」 → <strong>{phoneTail}</strong>
        </div>
      )}
    </Modal>
  );
}
