import React, { useState, useEffect } from 'react';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

const CATEGORIES = ['设备安装费', '安装耗材费'];

function emptyLine() {
  return { category: '设备安装费', name: '', spec: '', unit: '', quantity: 0, unit_price: 0, total_price: 0 };
}

export default function OutsourceTab({ contractId, onDataChange }) {
  const [orders, setOrders] = useState([]);
  const [orderItems, setOrderItems] = useState({});
  const [showModal, setShowModal] = useState(false);

  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formOutsourcer, setFormOutsourcer] = useState('');
  const [formRemark, setFormRemark] = useState('');
  const [formLines, setFormLines] = useState([emptyLine()]);

  const loadData = async () => {
    const data = await window.api.db.query(
      'SELECT * FROM outsource_orders WHERE contract_id = ? ORDER BY order_date DESC, created_at DESC',
      [contractId]
    );
    setOrders(data);

    const itemsMap = {};
    await Promise.all(data.map(async (o) => {
      const rows = await window.api.db.query(
        'SELECT * FROM outsource_items WHERE order_id = ?', [o.id]
      );
      itemsMap[o.id] = rows;
    }));
    setOrderItems(itemsMap);
  };

  useEffect(() => { loadData(); }, [contractId]);

  const totalAmount = formLines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_price) || 0), 0);

  const handleSave = async () => {
    if (!formDate || !formOutsourcer.trim()) return;
    const validLines = formLines.filter(l => l.name.trim() && l.quantity > 0);
    if (validLines.length === 0) return;

    const result = await window.api.db.run(
      'INSERT INTO outsource_orders (contract_id, outsourcer, order_date, remark, total_amount) VALUES (?, ?, ?, ?, ?)',
      [contractId, formOutsourcer.trim(), formDate, formRemark, totalAmount]
    );
    const orderId = result.lastInsertRowid;

    validLines.forEach(async (line) => {
      const tp = line.quantity * line.unit_price;
      await window.api.db.run(
        'INSERT INTO outsource_items (order_id, category, name, spec, unit, quantity, unit_price, total_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [orderId, line.category, line.name, line.spec || '', line.unit || '', line.quantity, line.unit_price, tp]
      );
    });

    setShowModal(false);
    resetForm();
    loadData();
    if (onDataChange) onDataChange();
  };

  const resetForm = () => {
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormOutsourcer('');
    setFormRemark('');
    setFormLines([emptyLine()]);
  };

  const handleDelete = async (orderId) => {
    if (!window.confirm('确定删除此外协记录？')) return;
    await window.api.db.run('DELETE FROM outsource_orders WHERE id = ?', [orderId]);
    loadData();
    if (onDataChange) onDataChange();
  };

  const addLine = () => setFormLines(prev => [...prev, emptyLine()]);
  const removeLine = (idx) => setFormLines(prev => prev.filter((_, i) => i !== idx));

  if (orders.length === 0 && !showModal) {
    return (
      <div>
        <div className="toolbar">
          <div className="toolbar-left">
            <button className="btn btn-primary" onClick={() => { resetForm(); setShowModal(true); }}>记录外协</button>
          </div>
        </div>
        <div className="empty-state"><p>暂无外协记录</p></div>
      </div>
    );
  }

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-left">
          <button className="btn btn-primary" onClick={() => { resetForm(); setShowModal(true); }}>记录外协</button>
        </div>
        <div className="toolbar-right">
          <span style={{ fontSize: 13, color: '#888', marginRight: 8 }}>
            外协总成本: <strong style={{ color: '#e65100' }}>{formatCurrency(orders.reduce((s, o) => s + o.total_amount, 0))}</strong>
          </span>
          <button className="btn">导出汇总</button>
        </div>
      </div>

      {orders.map(o => {
        const oItems = orderItems[o.id] || [];
        return (
          <div key={o.id} className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>{o.outsourcer}</div>
                <div style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>{o.order_date}</div>
                <div style={{ fontSize: 13, color: '#555' }}>
                  {oItems.map((oi, i) => (
                    <span key={oi.id || i}>
                      <span className="tag tag-gray" style={{ marginRight: 4 }}>{oi.category}</span>
                      {oi.name} × {oi.quantity}{oi.unit}{i < oItems.length - 1 ? '、' : ''}
                    </span>
                  ))}
                </div>
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#e65100' }}>
                ¥{formatCurrency(o.total_amount)}
              </div>
            </div>
            <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
              <button className="btn btn-sm" onClick={() => handleDelete(o.id)}>删除</button>
            </div>
          </div>
        );
      })}

      {showModal && renderModal()}
    </div>
  );

  function renderModal() {
    return (
      <div className="modal-overlay" onClick={() => setShowModal(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 800 }}>
          <div className="modal-header">
            <span>外协录入</span>
            <button className="btn btn-sm" onClick={() => setShowModal(false)}>✕</button>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>施工日期 *</label>
              <input type="date" value={formDate} onChange={e => setFormDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label>外协单位 *</label>
              <input value={formOutsourcer} onChange={e => setFormOutsourcer(e.target.value)} placeholder="单位名称" />
            </div>
          </div>
          <div className="form-group">
            <label>备注</label>
            <textarea value={formRemark} onChange={e => setFormRemark(e.target.value)} />
          </div>

          <h3 style={{ fontSize: 14, marginBottom: 8 }}>费用明细</h3>
          <div style={{ overflowX: 'auto', marginBottom: 8 }}>
            <table style={{ fontSize: 12 }}>
              <thead>
                <tr>
                  <th style={{ width: 100 }}>类别</th>
                  <th>项目名称</th>
                  <th>规格型号</th>
                  <th style={{ width: 50 }}>单位</th>
                  <th style={{ width: 60, textAlign: 'right' }}>数量</th>
                  <th style={{ width: 70, textAlign: 'right' }}>单价</th>
                  <th style={{ width: 80, textAlign: 'right' }}>总价</th>
                  <th style={{ width: 30 }}></th>
                </tr>
              </thead>
              <tbody>
                {formLines.map((line, i) => (
                  <tr key={i}>
                    <td>
                      <select value={line.category} onChange={e => {
                        setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, category: e.target.value } : l));
                      }}>
                        {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </td>
                    <td><input type="text" value={line.name} onChange={e => {
                      setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, name: e.target.value } : l));
                    }} placeholder="项目名称" /></td>
                    <td><input type="text" value={line.spec} onChange={e => {
                      setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, spec: e.target.value } : l));
                    }} placeholder="规格" /></td>
                    <td><input type="text" value={line.unit} onChange={e => {
                      setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, unit: e.target.value } : l));
                    }} placeholder="单位" /></td>
                    <td><input type="number" value={line.quantity || ''} onChange={e => {
                      const q = Number(e.target.value);
                      setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, quantity: q } : l));
                    }} style={{ width: 60, textAlign: 'right' }} min={0} /></td>
                    <td><input type="number" value={line.unit_price || ''} onChange={e => {
                      const p = Number(e.target.value);
                      setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, unit_price: p } : l));
                    }} style={{ width: 65, textAlign: 'right' }} min={0} /></td>
                    <td style={{ textAlign: 'right' }}>{formatCurrency(line.quantity * line.unit_price)}</td>
                    <td>
                      <button className="btn btn-sm" onClick={() => removeLine(i)}
                        disabled={formLines.length <= 1}>✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ fontWeight: 600, background: '#fff8e1' }}>
                  <td colSpan={6} style={{ textAlign: 'right' }}>合计</td>
                  <td style={{ textAlign: 'right', color: '#e65100' }}>{formatCurrency(totalAmount)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <button className="btn btn-sm" onClick={addLine}>+ 添加一行</button>

          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowModal(false)}>取消</button>
            <button className="btn btn-primary" onClick={handleSave}
              disabled={!formDate || !formOutsourcer.trim() || formLines.filter(l => l.name.trim() && l.quantity > 0).length === 0}>
              保存
            </button>
          </div>
        </div>
      </div>
    );
  }
}
