import React, { useState, useEffect } from 'react';
import InstallationCard from './InstallationCard';
import InstallationDetailModal from './InstallationDetailModal';

export default function InstallationsTab({ contractId, items, onDataChange }) {
  const [records, setRecords] = useState([]);
  const [recordItems, setRecordItems] = useState({});
  const [attachmentsMap, setAttachments] = useState({});
  const [detailId, setDetailId] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [showSelectItems, setShowSelectItems] = useState(false);
  const [availableItems, setAvailableItems] = useState([]);
  const [selectedMap, setSelectedMap] = useState({});

  // Form state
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
    for (const r of data) {
      const rows = await window.api.db.query(
        `SELECT ii.*, ci.name, ci.spec, ci.unit,
                (SELECT SUM(si2.quantity) FROM shipment_items si2
                 JOIN shipments s2 ON si2.shipment_id = s2.id
                 WHERE s2.contract_id = i.contract_id AND si2.item_id = ii.item_id) as shipped_qty,
                (SELECT SUM(ii2.quantity) FROM installation_items ii2
                 JOIN installations i2 ON ii2.installation_id = i2.id
                 WHERE i2.contract_id = i.contract_id AND ii2.item_id = ii.item_id) as cumulative_installed
         FROM installation_items ii
         JOIN installations i ON ii.installation_id = i.id
         JOIN contract_items ci ON ii.item_id = ci.id
         WHERE ii.installation_id = ?`, [r.id]
      );
      itemsMap[r.id] = rows;
    }
    setRecordItems(itemsMap);

    const attMap = {};
    for (const r of data) {
      const atts = await window.api.db.query(
        `SELECT * FROM attachments WHERE source_type = 'installation' AND source_id = ?`,
        [r.id]
      );
      attMap[r.id] = atts;
    }
    setAttachments(attMap);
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

    for (const line of validLines) {
      await window.api.db.run(
        'INSERT INTO installation_items (installation_id, item_id, quantity, remark) VALUES (?, ?, ?, ?)',
        [recordId, line.item_id, line.quantity, line.position || '']
      );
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
    setFormRemark('');
    setFormConfirmed(false);
    setFormLines([]);
  };

  const handleConfirm = async (recordId) => {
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
        ['installation', recordId, dest, originalName]
      );
      await window.api.db.run(
        'UPDATE installations SET customer_confirmed = 1 WHERE id = ?',
        [recordId]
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
          `DELETE FROM attachments WHERE source_type = 'installation' AND source_id = ? AND file_path = ?`,
          [recordId, dest]
        );
      } catch {}
      alert('上传失败: ' + (e.message || e));
    }
  };

  const handleDelete = async (recordId) => {
    if (!window.confirm('确定删除此安装记录？所有附件（PDF 和图片）将一并删除。')) return;

    const atts = await window.api.db.query(
      `SELECT * FROM attachments WHERE source_type = 'installation' AND source_id = ?`,
      [recordId]
    );
    for (const att of atts) {
      await window.api.file.deleteFile(att.file_path);
      await window.api.db.run('DELETE FROM attachments WHERE id = ?', [att.id]);
    }

    await window.api.db.run('DELETE FROM installations WHERE id = ?', [recordId]);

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
        'UPDATE installations SET customer_confirmed = 0 WHERE id = ?',
        [attachment.source_id]
      );
      const data = await window.api.db.query(
        'SELECT * FROM installations WHERE contract_id = ? ORDER BY record_date DESC, created_at DESC',
        [contractId]
      );
      setRecords(data);
    }

    setAttachments(prev => ({
      ...prev,
      [attachment.source_id]: (prev[attachment.source_id] || []).filter(a => a.id !== attachment.id),
    }));
  };

  const handleUploadImages = async (recordId, items) => {
    const newAttachments = [];
    for (const item of items) {
      try {
        const dest = await window.api.file.saveFile(item.path);
        const result = await window.api.db.run(
          `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
           VALUES (?, ?, 'image', ?, ?)`,
          ['installation', recordId, dest, item.name]
        );
        newAttachments.push({
          id: result.lastInsertRowid,
          source_type: 'installation',
          source_id: recordId,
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
        [recordId]: [...(prev[recordId] || []), ...newAttachments],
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
      }));

    setAvailableItems(available);
    setSelectedMap({});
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
        const summary = {
          itemCount: rItems.length,
          totalQty: rItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0),
        };
        return (
          <InstallationCard
            key={r.id}
            installation={r}
            summary={summary}
            onClick={setDetailId}
          />
        );
      })}

      {showModal && renderModal()}
      {showSelectItems && renderItemSelector()}

      {detailId !== null && (() => {
        const detailRecord = records.find(r => r.id === detailId);
        if (!detailRecord) return null;
        return (
          <InstallationDetailModal
            installation={detailRecord}
            items={recordItems[detailId] || []}
            attachments={attachmentsMap[detailId] || []}
            onClose={() => setDetailId(null)}
            onDelete={handleDelete}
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
            <div className="form-group">
              <label>备注</label>
              <input value={formRemark} onChange={e => setFormRemark(e.target.value)} placeholder="可选" />
            </div>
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
          shipped: a.shipped,
          installed: a.installed,
          quantity: 0,
          position: '',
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
            <span>选择合同清单项（仅显示已发货设备）</span>
            <button className="btn btn-sm" onClick={() => { setSelectedMap({}); setShowSelectItems(false); }}>✕</button>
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
                  <td style={{ textAlign: 'right' }}>{item.shipped}</td>
                  <td style={{ textAlign: 'right' }}>{item.installed}</td>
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
