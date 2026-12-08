import React, { useState } from 'react';

/**
 * RecordPickerModal — 引用弹窗：勾选要关联的记录
 *
 * 只列出**未被其它上传单占用**的记录（candidates 接口已过滤；
 * 编辑态还会带上本单自己已关联的记录）。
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
    <div className="modal-overlay">
      <div className="modal-content modal-lg" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>{title || '选择记录'}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        <div className="modal-body">
          {rows.length === 0 ? (
            <div className="empty-state"><p>没有可选择的记录</p></div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="matrix-table">
                <thead>
                  <tr>
                    <th className="col-check">
                      <input
                        type="checkbox"
                        ref={el => { if (el) el.indeterminate = someChecked && !allChecked; }}
                        checked={allChecked}
                        onChange={toggleAll}
                        style={{ width: 'auto' }}
                      />
                    </th>
                    <th>日期</th>
                    <th>单号 / 名称</th>
                    <th className="col-right">明细项数</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id}>
                      <td className="col-check">
                        <input
                          type="checkbox"
                          checked={checked.has(r.id)}
                          onChange={e => {
                            const next = new Set(checked);
                            if (e.target.checked) next.add(r.id);
                            else next.delete(r.id);
                            setChecked(next);
                          }}
                          style={{ width: 'auto' }}
                        />
                      </td>
                      <td>{r.record_date}</td>
                      <td>{r.label || '-'}</td>
                      <td className="col-right num">{r.item_count}</td>
                      <td>{r.status_label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="form-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button
            className="btn btn-primary"
            onClick={() => onConfirm([...checked])}
            disabled={checked.size === 0}
          >
            确定（已选 {checked.size} 条）
          </button>
        </div>
      </div>
    </div>
  );
}
