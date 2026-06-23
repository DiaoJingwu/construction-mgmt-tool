import React, { useState, useEffect } from 'react';

export default function InstallationsTab({ contractId, items, onDataChange }) {
  const [records, setRecords] = useState([]);
  const [recordItems, setRecordItems] = useState({});
  const [showModal, setShowModal] = useState(false);
  const [showSelectItems, setShowSelectItems] = useState(false);

  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formRemark, setFormRemark] = useState('');
  const [formConfirmed, setFormConfirmed] = useState(false);
  const [formLines, setFormLines] = useState([]);

  const loadData = async () => {
    const data = await window.api.db.query(
      'SELECT * FROM installations WHERE contract_id = ? ORDER BY record_date DESC, created_at DESC',
      [contractId]
    );
    setRecords(data);

    const itemsMap = {};
    await Promise.all(data.map(async (r) => {
      const rows = await window.api.db.query(
        `SELECT ii.*, ci.name, ci.spec, ci.unit FROM installation_items ii
         JOIN contract_items ci ON ii.item_id = ci.id
         WHERE ii.installation_id = ?`, [r.id]
      );
      itemsMap[r.id] = rows;
    }));
    setRecordItems(itemsMap);
  };

  useEffect(() => { loadData(); }, [contractId]);

  const handleSave = async () => {
    if (!formDate) return;
    const validLines = formLines.filter(l => l.item_id && l.quantity > 0);
    if (validLines.length === 0) return;

    const result = await window.api.db.run(
      'INSERT INTO installations (contract_id, record_date, customer_confirmed, remark) VALUES (?, ?, ?, ?)',
      [contractId, formDate, formConfirmed ? 1 : 0, formRemark]
    );
    const recordId = result.lastInsertRowid;

    validLines.forEach(async (line) => {
      await window.api.db.run(
        'INSERT INTO installation_items (installation_id, item_id, quantity, remark) VALUES (?, ?, ?, ?)',
        [recordId, line.item_id, line.quantity, line.position || '']
      );
    });

    setShowModal(false);
    resetForm();
    loadData();
    if (onDataChange) onDataChange();
  };

  const resetForm = () => {
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormRemark('');
    setFormConfirmed(false);
    setFormLines([]);
  };

  const handleConfirm = async (recordId) => {
    await window.api.db.run('UPDATE installations SET customer_confirmed = 1 WHERE id = ?', [recordId]);
    loadData();
  };

  const handleDelete = async (recordId) => {
    if (!window.confirm('确定删除此安装记录？')) return;
    await window.api.db.run('DELETE FROM installations WHERE id = ?', [recordId]);
    loadData();
    if (onDataChange) onDataChange();
  };

  const openSelectItems = async () => {
    // Only show items with shipped quantity > 0
    const shippedMap = {};
    (await window.api.db.query(
      `SELECT si.item_id, SUM(si.quantity) as total FROM shipment_items si
       JOIN shipments s ON si.shipment_id = s.id WHERE s.contract_id = ? GROUP BY si.item_id`,
      [contractId]
    )).forEach(r => { shippedMap[r.item_id] = r.total; });

    const installedMap = {};
    (await window.api.db.query(
      `SELECT ii.item_id, SUM(ii.quantity) as total FROM installation_items ii
       JOIN installations i ON ii.installation_id = i.id WHERE i.contract_id = ? GROUP BY ii.item_id`,
      [contractId]
    )).forEach(r => { installedMap[r.item_id] = r.total; });

    const available = items
      .filter(item => (shippedMap[item.id] || 0) > 0)
      .map(item => ({
        item_id: item.id,
        name: item.name,
        spec: item.spec,
        unit: item.unit,
        shipped: shippedMap[item.id] || 0,
        installed: installedMap[item.id] || 0,
        quantity: 0,
        position: '',
      }));

    setFormLines(available);
    setShowSelectItems(true);
  };

  if (records.length === 0 && !showModal) {
    return (
      <div>
        <div className="toolbar">
          <div className="toolbar-left">
            <button className="btn btn-primary" onClick={() => { resetForm(); setShowModal(true); }}>记录安装</button>
          </div>
        </div>
        <div className="empty-state"><p>暂无安装记录</p></div>
      </div>
    );
  }

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-left">
          <button className="btn btn-primary" onClick={() => { resetForm(); setShowModal(true); }}>记录安装</button>
        </div>
        <div className="toolbar-right">
          <button className="btn">导出Excel</button>
        </div>
      </div>

      {records.map(r => {
        const rItems = recordItems[r.id] || [];
        return (
          <div key={r.id} className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>{r.record_date}</div>
                <div style={{ fontSize: 13, color: '#555', marginBottom: 6 }}>
                  {rItems.map((ri, i) => (
                    <span key={ri.id || i}>
                      {ri.name} × {ri.quantity}{ri.remark ? ` (${ri.remark})` : ''}
                      {i < rItems.length - 1 ? '、' : ''}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                {r.customer_confirmed ? (
                  <span className="tag tag-green">已确认</span>
                ) : (
                  <span className="tag tag-yellow">待确认</span>
                )}
              </div>
            </div>
            <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
              {!r.customer_confirmed && (
                <button className="btn btn-sm" style={{ background: '#fff3e0', borderColor: '#ff9800', color: '#e65100' }}
                  onClick={() => handleConfirm(r.id)}>
                  📋 客户确认并上传PDF
                </button>
              )}
              <button className="btn btn-sm" onClick={() => handleDelete(r.id)}>删除</button>
            </div>
          </div>
        );
      })}

      {showModal && renderModal()}
      {showSelectItems && renderItemSelector()}
    </div>
  );

  function renderModal() {
    return (
      <div className="modal-overlay" onClick={() => setShowModal(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 750 }}>
          <div className="modal-header">
            <span>安装录入</span>
            <button className="btn btn-sm" onClick={() => setShowModal(false)}>✕</button>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>安装日期 *</label>
              <input type="date" value={formDate} onChange={e => setFormDate(e.target.value)} />
            </div>
          </div>
          <div className="form-group">
            <label>备注</label>
            <textarea value={formRemark} onChange={e => setFormRemark(e.target.value)} placeholder="安装备注" />
          </div>
          <div className="form-group">
            <label>
              <input type="checkbox" checked={formConfirmed}
                onChange={e => setFormConfirmed(e.target.checked)}
                style={{ width: 'auto', marginRight: 6 }} />
              客户已确认安装
            </label>
          </div>

          <div style={{ marginBottom: 8 }}>
            <button className="btn btn-sm" onClick={openSelectItems}>从合同清单选择</button>
          </div>

          {formLines.filter(l => l.item_id).length > 0 && (
            <div style={{ overflowX: 'auto', marginBottom: 12 }}>
              <table style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>设备名称</th>
                    <th>规格</th>
                    <th>单位</th>
                    <th style={{ textAlign: 'right' }}>已发货</th>
                    <th style={{ textAlign: 'right' }}>已安装</th>
                    <th style={{ textAlign: 'right' }}>本次安装</th>
                    <th>安装位置</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {formLines.filter(l => l.item_id).map((line, i) => {
                    const exceed = line.quantity + line.installed > line.shipped;
                    return (
                      <tr key={line.item_id}>
                        <td>{line.name}</td>
                        <td style={{ color: '#888' }}>{line.spec}</td>
                        <td>{line.unit}</td>
                        <td style={{ textAlign: 'right' }}>{line.shipped}</td>
                        <td style={{ textAlign: 'right' }}>{line.installed}</td>
                        <td>
                          <input type="number" style={{ width: 70, textAlign: 'right' }}
                            value={line.quantity || ''}
                            onChange={e => {
                              const qty = Number(e.target.value);
                              setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, quantity: qty } : l));
                            }}
                            min={0} />
                          {exceed && <span style={{ color: '#c62828', fontSize: 11, marginLeft: 4 }}>超出!</span>}
                        </td>
                        <td>
                          <input type="text" style={{ width: 80 }}
                            value={line.position || ''}
                            onChange={e => setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, position: e.target.value } : l))}
                            placeholder="安装位置" />
                        </td>
                        <td>
                          <button className="btn btn-sm" onClick={() => setFormLines(prev => prev.filter((_, idx) => idx !== i))}>✕</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowModal(false)}>取消</button>
            <button className="btn btn-primary" onClick={handleSave}
              disabled={!formDate || formLines.filter(l => l.item_id && l.quantity > 0).length === 0}>
              保存
            </button>
          </div>
        </div>
      </div>
    );
  }

  function renderItemSelector() {
    return (
      <div className="modal-overlay" onClick={() => setShowSelectItems(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
          <div className="modal-header">
            <span>选择合同清单项（仅显示已发货设备）</span>
            <button className="btn btn-sm" onClick={() => setShowSelectItems(false)}>✕</button>
          </div>
          <table style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>选择</th>
                <th>设备名称</th>
                <th>规格</th>
                <th>单位</th>
                <th style={{ textAlign: 'right' }}>已发货</th>
                <th style={{ textAlign: 'right' }}>已安装</th>
              </tr>
            </thead>
            <tbody>
              {formLines.map((line, i) => (
                <tr key={line.item_id}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox" checked={line.item_id ? true : false}
                      style={{ width: 'auto' }}
                      onChange={e => {
                        if (!e.target.checked) {
                          setFormLines(prev => prev.filter((_, idx) => idx !== i));
                        }
                      }} />
                  </td>
                  <td>{line.name}</td>
                  <td style={{ color: '#888' }}>{line.spec}</td>
                  <td>{line.unit}</td>
                  <td style={{ textAlign: 'right' }}>{line.shipped}</td>
                  <td style={{ textAlign: 'right' }}>{line.installed}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ textAlign: 'right', marginTop: 12 }}>
            <button className="btn btn-primary" onClick={() => setShowSelectItems(false)}>确定</button>
          </div>
        </div>
      </div>
    );
  }
}
