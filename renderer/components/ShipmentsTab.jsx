import React, { useState, useEffect } from 'react';
import ShipmentCard from './ShipmentCard';
import ShipmentDetailModal from './ShipmentDetailModal';

export default function ShipmentsTab({ contractId, items, onDataChange }) {
  const [shipments, setShipments] = useState([]);
  const [shipmentItems, setShipmentItems] = useState({});
  const [attachmentsMap, setAttachments] = useState({});
  const [detailId, setDetailId] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [showSelectItems, setShowSelectItems] = useState(false);
  const [availableItems, setAvailableItems] = useState([]);
  const [selectedMap, setSelectedMap] = useState({});
  const [itemSearchTerm, setItemSearchTerm] = useState('');

  // Form state
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formDocNo, setFormDocNo] = useState('');
  const [formConfirmed, setFormConfirmed] = useState(false);
  const [formLines, setFormLines] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmSelected, setConfirmSelected] = useState({});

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

    if (editingId) {
      // UPDATE existing record
      await window.api.db.run(
        `UPDATE shipments SET record_date = ?, doc_no = ?, customer_confirmed = ?,
         updated_at = datetime('now','localtime') WHERE id = ?`,
        [formDate, formDocNo, formConfirmed ? 1 : 0, editingId]
      );

      // Replace child items: DELETE old, INSERT new
      await window.api.db.run(
        'DELETE FROM shipment_items WHERE shipment_id = ?', [editingId]
      );

      for (const line of validLines) {
        await window.api.db.run(
          'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
          [editingId, line.item_id, line.quantity]
        );
      }
    } else {
      // INSERT new record
      const result = await window.api.db.run(
        'INSERT INTO shipments (contract_id, record_date, doc_no, customer_confirmed) VALUES (?, ?, ?, ?)',
        [contractId, formDate, formDocNo, formConfirmed ? 1 : 0]
      );
      const shipmentId = result.lastInsertRowid;

      for (const line of validLines) {
        await window.api.db.run(
          'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
          [shipmentId, line.item_id, line.quantity]
        );
      }
    }

    setShowModal(false);
    resetForm();

    try {
      await Promise.all([loadData(), onDataChange?.()]);
    } catch (e) {
      alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
    }
  };

  const resetForm = () => {
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormDocNo('');
    setFormConfirmed(false);
    setFormLines([]);
    setEditingId(null);
  };

  const handleEdit = async (shipmentId) => {
    const shipment = shipments.find(s => s.id === shipmentId);
    if (!shipment) return;

    const sItems = shipmentItems[shipmentId] || [];

    // Pre-fill form state
    setFormDate(shipment.record_date);
    setFormDocNo(shipment.doc_no || '');
    setFormConfirmed(!!shipment.customer_confirmed);

    // Build formLines with cumulative shipped excluding current record
    const lines = [];
    for (const si of sItems) {
      const [contractItem] = await window.api.db.query(
        'SELECT * FROM contract_items WHERE id = ?', [si.item_id]
      );
      const [cumResult] = await window.api.db.query(
        `SELECT COALESCE(SUM(si2.quantity), 0) as total FROM shipment_items si2
         JOIN shipments s2 ON si2.shipment_id = s2.id
         WHERE s2.contract_id = ? AND si2.item_id = ? AND s2.id != ?`,
        [contractId, si.item_id, shipmentId]
      );
      if (contractItem) {
        lines.push({
          item_id: si.item_id,
          name: contractItem.name,
          spec: contractItem.spec || '',
          unit: contractItem.unit || '',
          contract_qty: contractItem.quantity || 0,
          shipped: cumResult?.total || 0,
          quantity: si.quantity,
        });
      }
    }

    setFormLines(lines);
    setEditingId(shipmentId);
    setDetailId(null);
    setShowModal(true);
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
      try {
        await Promise.all([loadData(), onDataChange?.()]);
      } catch (e) {
        alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
      }
    } catch (e) {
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
    if (!window.confirm('确定删除此发货记录？所有附件（PDF 和图片）将一并删除。')) return;

    const atts = await window.api.db.query(
      `SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?`,
      [shipmentId]
    );
    for (const att of atts) {
      await window.api.file.deleteFile(att.file_path);
      await window.api.db.run('DELETE FROM attachments WHERE id = ?', [att.id]);
    }

    await window.api.db.run('DELETE FROM shipments WHERE id = ?', [shipmentId]);

    setDetailId(null);
    try {
      await Promise.all([loadData(), onDataChange?.()]);
    } catch (e) {
      alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
    }
  };

  const handleDeleteAttachment = async (attachment) => {
    if (!window.confirm(`确定删除 ${attachment.original_name}？`)) return;

    try {
      await window.api.file.deleteFile(attachment.file_path);
    } catch {}

    await window.api.db.run('DELETE FROM attachments WHERE id = ?', [attachment.id]);

    if (attachment.file_type === 'pdf') {
      await window.api.db.run(
        'UPDATE shipments SET customer_confirmed = 0 WHERE id = ?',
        [attachment.source_id]
      );
      const data = await window.api.db.query(
        'SELECT * FROM shipments WHERE contract_id = ? ORDER BY record_date DESC, created_at DESC',
        [contractId]
      );
      setShipments(data);
    }

    setAttachments(prev => ({
      ...prev,
      [attachment.source_id]: (prev[attachment.source_id] || []).filter(a => a.id !== attachment.id),
    }));
  };

  const handleUploadImages = async (shipmentId, items) => {
    const newAttachments = [];
    for (const item of items) {
      try {
        const dest = await window.api.file.saveFile(item.path);
        const result = await window.api.db.run(
          `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
           VALUES (?, ?, 'image', ?, ?)`,
          ['shipment', shipmentId, dest, item.name]
        );
        newAttachments.push({
          id: result.lastInsertRowid,
          source_type: 'shipment',
          source_id: shipmentId,
          file_type: 'image',
          file_path: dest,
          original_name: item.name,
        });
      } catch (e) {
        alert(`上传 ${item.name} 失败: ${e.message || e}`);
      }
    }
    if (newAttachments.length > 0) {
      setAttachments(prev => ({
        ...prev,
        [shipmentId]: [...(prev[shipmentId] || []), ...newAttachments],
      }));
    }
  };

  const handleOpenFile = async (path) => {
    const err = await window.api.shell.openPath(path);
    if (err) alert('打开失败: ' + err);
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
      is_supplement: item.is_supplement,
    }));

    setAvailableItems(available);
    setSelectedMap({});
    setShowSelectItems(true);
  };

  const handleExportRequisition = async (shipmentId) => {
    try {
      const result = await window.api.excel.generateRequisition({ contractId, shipmentId });
      if (result) await window.api.shell.openPath(result);
    } catch (e) {
      alert('导出请购单失败: ' + (e.message || e));
    }
  };

  const handleExportConfirmation = async () => {
    const selectedIds = Object.keys(confirmSelected).filter(k => confirmSelected[k]).map(Number);
    if (selectedIds.length === 0) return;
    try {
      const result = await window.api.word.generateConfirmation({ contractId, shipmentIds: selectedIds });
      if (result) {
        setShowConfirmModal(false);
        await window.api.shell.openPath(result);
      }
    } catch (e) {
      alert('导出到货确认单失败: ' + (e.message || e));
    }
  };

  const openConfirmExport = () => {
    setConfirmSelected({});
    setShowConfirmModal(true);
  };

  if (shipments.length === 0 && !showModal && !showConfirmModal) {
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
          <button className="btn" onClick={openConfirmExport}>📋 导出到货确认单</button>
        </div>
      </div>

      {shipments.map(s => {
        const sItems = shipmentItems[s.id] || [];
        const summary = {
          itemCount: sItems.length,
          totalQty: sItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0),
        };
        return (
          <ShipmentCard
            key={s.id}
            shipment={s}
            summary={summary}
            onClick={setDetailId}
            onExportRequisition={handleExportRequisition}
          />
        );
      })}

      {showModal && renderModal()}
      {showSelectItems && renderItemSelector()}
      {showConfirmModal && renderConfirmModal()}

      {detailId !== null && (() => {
        const detailShipment = shipments.find(s => s.id === detailId);
        if (!detailShipment) return null;
        return (
          <ShipmentDetailModal
            shipment={detailShipment}
            items={shipmentItems[detailId] || []}
            attachments={attachmentsMap[detailId] || []}
            onClose={() => setDetailId(null)}
            onDelete={handleDelete}
            onEdit={handleEdit}
            onUploadPdf={handleConfirm}
            onDeletePdf={handleDeleteAttachment}
            onUploadImages={(items) => handleUploadImages(detailId, items)}
            onDeleteImage={handleDeleteAttachment}
            onOpenFile={handleOpenFile}
          />
        );
      })()}
    </div>
  );

  function renderModal() {
    return (
      <div className="modal-overlay">
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 750 }}>
          <div className="modal-header">
            <span>{editingId ? '编辑发货' : '发货录入'}</span>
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
              {editingId ? '更新' : '保存'}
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

    const filteredItems = availableItems.filter(item => {
      if (!itemSearchTerm.trim()) return true;
      const kw = itemSearchTerm.trim().toLowerCase();
      return item.name.toLowerCase().includes(kw) || (item.spec || '').toLowerCase().includes(kw);
    });

    const allSelected = filteredItems.length > 0 && filteredItems.every(item => selectedMap[item.item_id]);
    const someSelected = filteredItems.some(item => selectedMap[item.item_id]);

    const handleToggleAll = () => {
      const next = { ...selectedMap };
      const target = !allSelected;
      filteredItems.forEach(item => { next[item.item_id] = target; });
      setSelectedMap(next);
    };

    return (
      <div className="modal-overlay">
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
          <div className="modal-header">
            <span>选择合同清单项</span>
            <button className="btn btn-sm" onClick={() => { setSelectedMap({}); setItemSearchTerm(''); setShowSelectItems(false); }}>✕</button>
          </div>
          <input
            type="text"
            placeholder="搜索设备名称或规格..."
            value={itemSearchTerm}
            onChange={e => setItemSearchTerm(e.target.value)}
            style={{ width: '100%', marginBottom: 10, padding: '6px 10px', fontSize: 13, border: '1px solid #e0e0e0', borderRadius: 4, boxSizing: 'border-box' }}
          />
          <table style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ width: 40, textAlign: 'center' }}>
                  <input type="checkbox"
                    ref={el => { if (el) el.indeterminate = someSelected && !allSelected; }}
                    checked={allSelected}
                    onChange={handleToggleAll}
                    style={{ width: 'auto' }} />
                </th>
                <th>设备名称</th>
                <th>规格</th>
                <th>单位</th>
                <th style={{ textAlign: 'right' }}>合同量</th>
                <th style={{ textAlign: 'right' }}>已发货</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map(item => (
                <tr key={item.item_id} style={item.is_supplement ? { background: '#fffde7' } : undefined}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox" checked={!!selectedMap[item.item_id]}
                      style={{ width: 'auto' }}
                      onChange={e => handleCheck(item.item_id, e.target.checked)} />
                  </td>
                  <td>
                    {item.is_supplement ? <span style={{ color: '#f57f17' }}>补:</span> : null}
                    {item.name}
                  </td>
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

  function renderConfirmModal() {
    const shipmentList = shipments.map(s => {
      const sItems = shipmentItems[s.id] || [];
      const effectiveCount = sItems.filter(it => it.quantity > 0).length;
      const totalQty = sItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
      return { ...s, effectiveCount, totalQty };
    });

    const validShipments = shipmentList.filter(s => s.effectiveCount > 0);
    const allChecked = validShipments.length > 0 && validShipments.every(s => confirmSelected[s.id]);
    const someChecked = validShipments.some(s => confirmSelected[s.id]);
    const selectedCount = validShipments.filter(s => confirmSelected[s.id]).length;
    const selectedTotalQty = validShipments
      .filter(s => confirmSelected[s.id])
      .reduce((sum, s) => sum + s.totalQty, 0);

    return (
      <div className="modal-overlay" onClick={() => setShowConfirmModal(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 650 }}>
          <div className="modal-header">
            <span>选择发货记录 — 导出到货确认单</span>
            <button className="btn btn-sm" onClick={() => setShowConfirmModal(false)}>✕</button>
          </div>

          <table style={{ fontSize: 12, marginTop: 12 }}>
            <thead>
              <tr>
                <th style={{ width: 40, textAlign: 'center' }}>
                  <input type="checkbox"
                    ref={el => { if (el) el.indeterminate = someChecked && !allChecked; }}
                    checked={allChecked}
                    onChange={() => {
                      const next = { ...confirmSelected };
                      const target = !allChecked;
                      validShipments.forEach(s => { next[s.id] = target; });
                      setConfirmSelected(next);
                    }}
                    style={{ width: 'auto' }} />
                </th>
                <th>全选</th>
                <th>日期</th>
                <th>单号</th>
                <th style={{ textAlign: 'right' }}>设备项数</th>
                <th style={{ textAlign: 'right' }}>总件数</th>
                <th>确认状态</th>
              </tr>
            </thead>
            <tbody>
              {shipmentList.map(s => (
                <tr key={s.id} style={s.effectiveCount === 0 ? { opacity: 0.4 } : undefined}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox"
                      checked={!!confirmSelected[s.id]}
                      disabled={s.effectiveCount === 0}
                      onChange={e => setConfirmSelected(prev => ({ ...prev, [s.id]: e.target.checked }))}
                      style={{ width: 'auto' }} />
                  </td>
                  <td></td>
                  <td>{s.record_date}</td>
                  <td style={{ color: s.doc_no ? undefined : '#999' }}>{s.doc_no || '-'}</td>
                  <td style={{ textAlign: 'right' }}>{s.effectiveCount}</td>
                  <td style={{ textAlign: 'right' }}>{s.totalQty}</td>
                  <td>{s.customer_confirmed ? <span className="tag tag-green">已确认</span> : <span className="tag tag-yellow">待确认</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
            已选 {selectedCount} 条，共 {selectedTotalQty} 件设备
          </div>

          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowConfirmModal(false)}>取消</button>
            <button className="btn btn-primary" onClick={handleExportConfirmation}
              disabled={selectedCount === 0 || selectedTotalQty === 0}>
              生成确认单
            </button>
          </div>
        </div>
      </div>
    );
  }
}