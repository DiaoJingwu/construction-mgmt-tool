import React, { useState, useEffect } from 'react';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function ShipmentsTab({ contractId, items, onDataChange }) {
  const [shipments, setShipments] = useState([]);
  const [shipmentItems, setShipmentItems] = useState({});
  const [attachmentsMap, setAttachments] = useState({});
  const [showModal, setShowModal] = useState(false);
  const [showSelectItems, setShowSelectItems] = useState(false);
  const [availableItems, setAvailableItems] = useState([]);
  const [selectedMap, setSelectedMap] = useState({});

  // Form state
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formDocNo, setFormDocNo] = useState('');
  const [formConfirmed, setFormConfirmed] = useState(false);
  const [formLines, setFormLines] = useState([]);

  const loadData = async () => {
    const data = await window.api.db.query(
      'SELECT * FROM shipments WHERE contract_id = ? ORDER BY record_date DESC, created_at DESC',
      [contractId]
    );
    setShipments(data);

    const itemsMap = {};
    for (const s of data) {
      const rows = await window.api.db.query(
        `SELECT si.*, ci.name, ci.spec, ci.unit, ci.quantity as contract_qty,
                (SELECT SUM(si2.quantity) FROM shipment_items si2
                 JOIN shipments s2 ON si2.shipment_id = s2.id
                 WHERE s2.contract_id = s.contract_id AND si2.item_id = si.item_id) as cumulative
         FROM shipment_items si
         JOIN shipments s ON si.shipment_id = s.id
         JOIN contract_items ci ON si.item_id = ci.id
         WHERE si.shipment_id = ?`, [s.id]
      );
      itemsMap[s.id] = rows;
    }
    setShipmentItems(itemsMap);

    const attachmentsMap = {};
    for (const s of data) {
      const atts = await window.api.db.query(
        `SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?`,
        [s.id]
      );
      attachmentsMap[s.id] = atts;
    }
    setAttachments(attachmentsMap);
  };

  useEffect(() => { loadData(); }, [contractId]);

  const handleSave = async () => {
    if (!formDate) return;
    const validLines = formLines.filter(l => l.item_id && l.quantity > 0);
    if (validLines.length === 0) return;

    const result = await window.api.db.run(
      'INSERT INTO shipments (contract_id, record_date, doc_no, customer_confirmed) VALUES (?, ?, ?, ?)',
      [contractId, formDate, formDocNo, formConfirmed ? 1 : 0]
    );
    const shipmentId = result.lastInsertRowid;

    // for...of with await — waits for ALL inserts to complete before reloading
    for (const line of validLines) {
      await window.api.db.run(
        'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
        [shipmentId, line.item_id, line.quantity]
      );
    }

    setShowModal(false);
    resetForm();
    await loadData();
    if (onDataChange) onDataChange();
  };

  const resetForm = () => {
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormDocNo('');
    setFormConfirmed(false);
    setFormLines([]);
  };

  const handleConfirm = async (shipmentId) => {
    const files = await window.api.file.selectFiles('pdf');
    if (!files || files.length === 0) return;

    const src = files[0];
    const originalName = src.split(/[\\/]/).pop();

    let dest = null;
    try {
      dest = await window.api.file.saveFile(src);
      await window.api.db.run(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES (?, ?, 'pdf', ?, ?)`,
        ['shipment', shipmentId, dest, originalName]
      );
      await window.api.db.run(
        'UPDATE shipments SET customer_confirmed = 1 WHERE id = ?',
        [shipmentId]
      );
      loadData();
    } catch (e) {
      // Cleanup on failure to avoid orphan files / partial state
      if (dest) {
        try { await window.api.file.deleteFile(dest); } catch {}
      }
      try {
        await window.api.db.run(
          `DELETE FROM attachments WHERE source_type = 'shipment' AND source_id = ? AND file_path = ?`,
          [shipmentId, dest]
        );
      } catch {}
      alert('上传失败: ' + (e.message || e));
    }
  };

  const handleDelete = async (shipmentId) => {
    if (!window.confirm('确定删除此发货记录？已上传的客户确认单 PDF 将一并删除。')) return;

    // 1. Query attachments for this shipment, delete file + record
    const atts = await window.api.db.query(
      `SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?`,
      [shipmentId]
    );
    for (const att of atts) {
      await window.api.file.deleteFile(att.file_path);
      await window.api.db.run('DELETE FROM attachments WHERE id = ?', [att.id]);
    }

    // 2. Delete shipment (FK cascade removes shipment_items)
    await window.api.db.run('DELETE FROM shipments WHERE id = ?', [shipmentId]);

    loadData();
    if (onDataChange) onDataChange();
  };

  const openSelectItems = async () => {
    const shippedMap = {};
    (await window.api.db.query(
      `SELECT si.item_id, SUM(si.quantity) as total FROM shipment_items si
       JOIN shipments s ON si.shipment_id = s.id WHERE s.contract_id = ? GROUP BY si.item_id`,
      [contractId]
    )).forEach(r => { shippedMap[r.item_id] = r.total; });

    const available = items.map(item => ({
      item_id: item.id,
      name: item.name,
      spec: item.spec,
      unit: item.unit,
      contract_qty: item.quantity,
      shipped: shippedMap[item.id] || 0,
    }));

    setAvailableItems(available);
    setSelectedMap({});
    setShowSelectItems(true);
  };

  if (shipments.length === 0 && !showModal) {
    return (
      <div>
        <div className="toolbar">
          <div className="toolbar-left">
            <button className="btn btn-primary" onClick={() => { resetForm(); setShowModal(true); }}>记录发货</button>
          </div>
        </div>
        <div className="empty-state"><p>暂无发货记录</p></div>
      </div>
    );
  }

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-left">
          <button className="btn btn-primary" onClick={() => { resetForm(); setShowModal(true); }}>记录发货</button>
        </div>
        <div className="toolbar-right">
          <button className="btn">导出Excel</button>
        </div>
      </div>

      {shipments.map(s => {
        const sItems = shipmentItems[s.id] || [];
        return (
          <div key={s.id} className="card" style={{ position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  {s.record_date}
                  {s.doc_no && <span style={{ color: '#888', fontWeight: 400, marginLeft: 8 }}>{s.doc_no}</span>}
                </div>
                {sItems.length > 0 && (
                  <table style={{ fontSize: 12, width: '100%', marginTop: 6, marginBottom: 4 }}>
                    <thead>
                      <tr style={{ background: '#f5f5f5' }}>
                        <th style={{ textAlign: 'left', padding: '2px 4px' }}>设备</th>
                        <th style={{ padding: '2px 4px' }}>规格</th>
                        <th style={{ textAlign: 'right', padding: '2px 4px' }}>合同量</th>
                        <th style={{ textAlign: 'right', padding: '2px 4px' }}>累计已发</th>
                        <th style={{ textAlign: 'right', padding: '2px 4px' }}>本次</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sItems.map(si => (
                        <tr key={si.id}>
                          <td style={{ padding: '2px 4px' }}>{si.name}</td>
                          <td style={{ color: '#888', padding: '2px 4px' }}>{si.spec}</td>
                          <td style={{ textAlign: 'right', padding: '2px 4px' }}>{si.contract_qty ?? '-'}</td>
                          <td style={{ textAlign: 'right', padding: '2px 4px' }}>{si.cumulative ?? '-'}</td>
                          <td style={{ textAlign: 'right', padding: '2px 4px', fontWeight: 600 }}>{si.quantity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, marginLeft: 8 }}>
                {s.customer_confirmed ? (
                  <span className="tag tag-green">已确认</span>
                ) : (
                  <span className="tag tag-yellow">待确认</span>
                )}
              </div>
            </div>
            <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
              {!s.customer_confirmed && (
                <button className="btn btn-sm" style={{ background: '#fff3e0', borderColor: '#ff9800', color: '#e65100' }}
                  onClick={() => handleConfirm(s.id)}>
                  📋 客户确认并上传PDF
                </button>
              )}
              {s.customer_confirmed && attachmentsMap[s.id]?.length > 0 && (
                <button className="btn btn-sm" onClick={async () => {
                  const err = await window.api.shell.openPath(attachmentsMap[s.id][0].file_path);
                  if (err) alert('打开失败: ' + err);
                }}>
                  📎 查看确认单 ({attachmentsMap[s.id][0].original_name})
                </button>
              )}
              <button className="btn btn-sm" onClick={() => handleDelete(s.id)}>删除</button>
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
            <span>发货录入</span>
            <button className="btn btn-sm" onClick={() => setShowModal(false)}>✕</button>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>发货日期 *</label>
              <input type="date" value={formDate} onChange={e => setFormDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label>发货单号</label>
              <input value={formDocNo} onChange={e => setFormDocNo(e.target.value)} placeholder="可选" />
            </div>
          </div>
          <div className="form-group">
            <label>
              <input type="checkbox" checked={formConfirmed}
                onChange={e => setFormConfirmed(e.target.checked)}
                style={{ width: 'auto', marginRight: 6 }} />
              客户已确认到货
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
                    <th style={{ textAlign: 'right' }}>合同量</th>
                    <th style={{ textAlign: 'right' }}>已发货</th>
                    <th style={{ textAlign: 'right' }}>本次数量</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {formLines.filter(l => l.item_id).map((line, i) => (
                    <tr key={line.item_id}>
                      <td>{line.name}</td>
                      <td style={{ color: '#888' }}>{line.spec}</td>
                      <td>{line.unit}</td>
                      <td style={{ textAlign: 'right' }}>{line.contract_qty}</td>
                      <td style={{ textAlign: 'right' }}>{line.shipped}</td>
                      <td>
                        <input type="number" style={{ width: 70, textAlign: 'right' }}
                          value={line.quantity || ''}
                          onChange={e => {
                            const qty = Number(e.target.value);
                            setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, quantity: qty } : l));
                          }}
                          min={0} />
                      </td>
                      <td>
                        <button className="btn btn-sm" onClick={() => setFormLines(prev => prev.filter((_, idx) => idx !== i))}>✕</button>
                      </td>
                    </tr>
                  ))}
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
    const handleCheck = (itemId, checked) => {
      setSelectedMap(prev => ({ ...prev, [itemId]: checked }));
    };

    const handleConfirm = () => {
      // Copy checked items from availableItems to formLines (preserve existing)
      const newLines = availableItems
        .filter(a => selectedMap[a.item_id])
        .map(a => ({
          item_id: a.item_id,
          name: a.name,
          spec: a.spec,
          unit: a.unit,
          contract_qty: a.contract_qty,
          shipped: a.shipped,
          quantity: 0,
        }));
      setFormLines(prev => {
        const existingIds = new Set(prev.map(l => l.item_id));
        const merged = [...prev];
        newLines.forEach(line => {
          if (!existingIds.has(line.item_id)) merged.push(line);
        });
        return merged;
      });
      setSelectedMap({});
      setShowSelectItems(false);
    };

    return (
      <div className="modal-overlay" onClick={() => { setSelectedMap({}); setShowSelectItems(false); }}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
          <div className="modal-header">
            <span>选择合同清单项</span>
            <button className="btn btn-sm" onClick={() => { setSelectedMap({}); setShowSelectItems(false); }}>✕</button>
          </div>
          <table style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>选择</th>
                <th>设备名称</th>
                <th>规格</th>
                <th>单位</th>
                <th style={{ textAlign: 'right' }}>合同量</th>
                <th style={{ textAlign: 'right' }}>已发货</th>
              </tr>
            </thead>
            <tbody>
              {availableItems.map(item => (
                <tr key={item.item_id}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox" checked={!!selectedMap[item.item_id]}
                      style={{ width: 'auto' }}
                      onChange={e => handleCheck(item.item_id, e.target.checked)} />
                  </td>
                  <td>{item.name}</td>
                  <td style={{ color: '#888' }}>{item.spec}</td>
                  <td>{item.unit}</td>
                  <td style={{ textAlign: 'right' }}>{item.contract_qty}</td>
                  <td style={{ textAlign: 'right' }}>{item.shipped}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ textAlign: 'right', marginTop: 12 }}>
            <button className="btn btn-primary" onClick={handleConfirm}>确定</button>
          </div>
        </div>
      </div>
    );
  }
}
