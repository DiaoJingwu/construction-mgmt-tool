import React, { useState, useEffect } from 'react';
import OutsourceCard from './OutsourceCard';
import OutsourceDetailModal from './OutsourceDetailModal';
import ImageViewer from './ImageViewer';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

const CATEGORIES = ['设备安装费', '安装辅材费'];

function emptyLine() {
  return { category: '设备安装费', name: '', spec: '', unit: '', quantity: 0, unit_price: 0, total_price: 0, remark: '' };
}

export default function OutsourceTab({ contractId, onDataChange }) {
  const [orders, setOrders] = useState([]);
  const [orderItems, setOrderItems] = useState({});
  const [attachmentsMap, setAttachments] = useState({});
  const [detailId, setDetailId] = useState(null);
  const [showModal, setShowModal] = useState(false);

  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formOutsourcer, setFormOutsourcer] = useState('');
  const [formRemark, setFormRemark] = useState('');
  const [formLines, setFormLines] = useState([emptyLine()]);
  const [editingId, setEditingId] = useState(null);

  // Install selector state
  const [showInstallSelector, setShowInstallSelector] = useState(false);
  const [availableInstallations, setAvailableInstallations] = useState([]);
  const [selectedInstallationId, setSelectedInstallationId] = useState(null);
  const [selectedInstallationDate, setSelectedInstallationDate] = useState('');
  const [linkedInstallDetail, setLinkedInstallDetail] = useState(null);
  const [imageViewer, setImageViewer] = useState({ visible: false, images: [], startIndex: 0 });
  const [showBatchExportModal, setShowBatchExportModal] = useState(false);
  const [batchExportSelected, setBatchExportSelected] = useState({});

  const handleImageClick = (imageAttachments, startIndex) => {
    setImageViewer({
      visible: true,
      images: (imageAttachments || []).map(a => ({ path: a.file_path, name: a.original_name })),
      startIndex: startIndex || 0,
    });
  };

  const loadData = async () => {
    const data = await window.api.db.query(
      `SELECT o.*, i.record_date as installation_date
       FROM outsource_orders o
       LEFT JOIN installations i ON o.installation_id = i.id
       WHERE o.contract_id = ?
       ORDER BY o.order_date DESC, o.created_at DESC`,
      [contractId]
    );
    setOrders(data);

    const itemsMap = {};
    for (const o of data) {
      const rows = await window.api.db.query(
        'SELECT * FROM outsource_items WHERE order_id = ?', [o.id]
      );
      itemsMap[o.id] = rows;
    }
    setOrderItems(itemsMap);

    const attMap = {};
    for (const o of data) {
      const atts = await window.api.db.query(
        `SELECT * FROM attachments WHERE source_type = 'outsource' AND source_id = ?`,
        [o.id]
      );
      attMap[o.id] = atts;
    }
    setAttachments(attMap);
  };

  useEffect(() => { loadData(); }, [contractId]);

  // Load linked installation detail when detailId changes
  useEffect(() => {
    if (detailId === null) {
      setLinkedInstallDetail(null);
      return;
    }
    const order = orders.find(o => o.id === detailId);
    if (order?.installation_id) {
      Promise.all([
        window.api.db.query(
          `SELECT ci.name, ii.quantity
           FROM installation_items ii
           JOIN contract_items ci ON ii.item_id = ci.id
           WHERE ii.installation_id = ?`,
          [order.installation_id]
        ),
        window.api.db.query(
          `SELECT * FROM attachments WHERE source_type = 'installation' AND source_id = ? AND file_type = 'image'`,
          [order.installation_id]
        ),
      ]).then(([items, images]) => {
        setLinkedInstallDetail({
          record_date: order.installation_date,
          items,
          images,
        });
      });
    } else {
      setLinkedInstallDetail(null);
    }
  }, [detailId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Install selector
  const openInstallSelector = async () => {
    let sql, params;
    if (editingId && selectedInstallationId) {
      sql = `SELECT i.id, i.record_date, i.customer_confirmed
             FROM installations i
             WHERE i.contract_id = ?
               AND (i.id NOT IN (
                 SELECT o.installation_id FROM outsource_orders o
                 WHERE o.installation_id IS NOT NULL AND o.id != ?
               ))
             ORDER BY i.record_date DESC`;
      params = [contractId, editingId];
    } else {
      sql = `SELECT i.id, i.record_date, i.customer_confirmed
             FROM installations i
             WHERE i.contract_id = ?
               AND i.id NOT IN (
                 SELECT o.installation_id FROM outsource_orders o
                 WHERE o.installation_id IS NOT NULL
               )
             ORDER BY i.record_date DESC`;
      params = [contractId];
    }

    const rows = await window.api.db.query(sql, params);

    const withSummary = [];
    for (const inst of rows) {
      const items = await window.api.db.query(
        `SELECT ci.name, ii.quantity
         FROM installation_items ii
         JOIN contract_items ci ON ii.item_id = ci.id
         WHERE ii.installation_id = ?`,
        [inst.id]
      );
      const summary = items.map(it => `${it.name} ×${it.quantity}`).join('、') || '无明细';
      withSummary.push({ ...inst, deviceSummary: summary });
    }

    setAvailableInstallations(withSummary);
    setShowInstallSelector(true);
  };

  const handleConfirmInstallSelect = (inst) => {
    setSelectedInstallationId(inst.id);
    setSelectedInstallationDate(inst.record_date);
    setShowInstallSelector(false);
  };

  const totalAmount = formLines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_price) || 0), 0);

  const handleSave = async () => {
    if (!formDate || !formOutsourcer.trim()) return;
    const validLines = formLines.filter(l => l.name.trim() && l.quantity > 0);
    if (validLines.length === 0) return;

    if (editingId) {
      // UPDATE existing record (do NOT touch is_settled)
      await window.api.db.run(
        `UPDATE outsource_orders SET outsourcer = ?, order_date = ?, remark = ?, total_amount = ?,
         installation_id = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
        [formOutsourcer.trim(), formDate, formRemark, totalAmount, selectedInstallationId || null, editingId]
      );

      // Replace child items: DELETE old, INSERT new
      await window.api.db.run(
        'DELETE FROM outsource_items WHERE order_id = ?', [editingId]
      );

      for (const line of validLines) {
        const tp = line.quantity * line.unit_price;
        await window.api.db.run(
          'INSERT INTO outsource_items (order_id, category, name, spec, unit, quantity, unit_price, total_price, remark) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [editingId, line.category, line.name, line.spec || '', line.unit || '', line.quantity, line.unit_price, tp, line.remark || '']
        );
      }
    } else {
      // INSERT new record
      const result = await window.api.db.run(
        'INSERT INTO outsource_orders (contract_id, outsourcer, order_date, remark, total_amount, installation_id) VALUES (?, ?, ?, ?, ?, ?)',
        [contractId, formOutsourcer.trim(), formDate, formRemark, totalAmount, selectedInstallationId || null]
      );
      const orderId = result.lastInsertRowid;

      for (const line of validLines) {
        const tp = line.quantity * line.unit_price;
        await window.api.db.run(
          'INSERT INTO outsource_items (order_id, category, name, spec, unit, quantity, unit_price, total_price, remark) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [orderId, line.category, line.name, line.spec || '', line.unit || '', line.quantity, line.unit_price, tp, line.remark || '']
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
    setFormOutsourcer('');
    setFormRemark('');
    setFormLines([emptyLine()]);
    setEditingId(null);
    setSelectedInstallationId(null);
    setSelectedInstallationDate('');
  };

  const addLine = () => setFormLines(prev => [...prev, emptyLine()]);
  const removeLine = (idx) => setFormLines(prev => prev.filter((_, i) => i !== idx));

  const handleEdit = async (orderId) => {
    const order = orders.find(o => o.id === orderId);
    if (!order) return;

    const oItems = orderItems[orderId] || [];

    // Pre-fill form state
    setFormDate(order.order_date);
    setFormOutsourcer(order.outsourcer || '');
    setFormRemark(order.remark || '');

    // Map outsource_items directly to formLines (free-form, no contract_item link)
    const lines = oItems.map(it => ({
      category: it.category || '设备安装费',
      name: it.name || '',
      spec: it.spec || '',
      unit: it.unit || '',
      quantity: it.quantity || 0,
      unit_price: it.unit_price || 0,
      remark: it.remark || '',
    }));

    setFormLines(lines.length > 0 ? lines : [emptyLine()]);
    setEditingId(orderId);
    setDetailId(null);
    setSelectedInstallationId(order.installation_id || null);
    setSelectedInstallationDate(order.installation_date || '');
    setShowModal(true);
  };

  // Download Excel template
  const handleDownloadTemplate = async () => {
    try {
      const rows = [
        ['类别', '项目名称', '数量', '单价', '金额', '规格型号', '单位', '备注'],
      ];
      const savedPath = await window.api.excel.generateWorkbook({
        sheets: [{ name: '外协明细', rows, widths: [
          { wch: 12 }, { wch: 18 }, { wch: 10 }, { wch: 10 },
          { wch: 12 }, { wch: 14 }, { wch: 6 }, { wch: 20 }
        ] }],
        defaultName: '外协费用明细模板.xlsx',
        validations: [{
          sheet: '外协明细',
          range: 'A2:A100',
          allowBlank: true,
          formulae: '"安装辅材费,设备安装费"',
        }],
      });
      if (savedPath) alert('模板已下载: ' + savedPath);
    } catch (e) {
      alert('下载模板失败: ' + (e.message || e));
    }
  };

  // Excel import into entry modal
  const handleImportExcel = async () => {
    try {
      const filePath = await window.api.dialog.selectExcel();
      if (!filePath) return;

      const rows = await window.api.excel.parseWorkbook(filePath);

      if (rows.length < 2) {
        alert('Excel文件为空或格式不正确');
        return;
      }

      const toInsert = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || !row[1]) continue;
        const name = String(row[1] || '').trim();
        if (!name) continue;
        toInsert.push({
          category: String(row[0] || '').trim() || '设备安装费',
          name,
          quantity: Number(row[2]) || 0,
          unit_price: Number(row[3]) || 0,
          spec: String(row[5] || ''),
          unit: String(row[6] || ''),
          remark: String(row[7] || ''),
        });
      }

      if (toInsert.length === 0) {
        alert('没有找到有效数据');
        return;
      }

      setFormLines(prev => [...prev, ...toInsert]);
      alert(`成功导入 ${toInsert.length} 行数据`);
    } catch (e) {
      alert('导入失败: ' + (e.message || e));
    }
  };

  // Excel export from detail modal
  const handleExportItems = async (orderId) => {
    try {
      const items = orderItems[orderId] || [];
      const order = orders.find(o => o.id === orderId);
      if (!order) return;

      const rows = [
        ['类别', '项目名称', '数量', '单价', '金额', '规格型号', '单位', '备注'],
        ...items.map((it) => [
          it.category,
          it.name,
          it.quantity, it.unit_price, it.total_price,
          it.spec || '', it.unit || '',
          it.remark || '',
        ]),
      ];
      const savedPath = await window.api.excel.generateWorkbook({
        sheets: [{ name: '外协明细', rows, widths: [
          { wch: 12 }, { wch: 18 }, { wch: 10 }, { wch: 10 },
          { wch: 12 }, { wch: 14 }, { wch: 6 }, { wch: 20 }
        ] }],
        defaultName: `${order.outsourcer}_${order.order_date}_外协明细.xlsx`,
      });
      if (savedPath) alert('已导出: ' + savedPath);
    } catch (e) {
      alert('导出失败: ' + (e.message || e));
    }
  };

  // Batch export handler
  const handleBatchExport = async () => {
    const selectedIds = Object.keys(batchExportSelected)
      .filter(k => batchExportSelected[k])
      .map(Number);
    if (selectedIds.length === 0) return;
    try {
      const result = await window.api.excel.generateOutsourceDetail({
        contractId,
        orderIds: selectedIds,
      });
      if (result) setShowBatchExportModal(false);
    } catch (e) {
      alert('导出外协明细失败: ' + (e.message || e));
    }
  };

  // Attachment handlers
  const handleUploadConfirmation = async (orderId) => {
    const files = await window.api.file.selectFiles('document');
    if (!files || files.length === 0) return;

    const newAttachments = [];
    for (const src of files) {
      const originalName = src.split(/[\\/]/).pop();
      try {
        const dest = await window.api.file.saveFile(src);
        const ext = originalName.split('.').pop().toLowerCase();
        let fileType;
        if (ext === 'pdf') {
          fileType = 'pdf';
        } else if (ext === 'doc' || ext === 'docx') {
          fileType = 'word';
        } else {
          fileType = 'image';
        }
        const result = await window.api.db.run(
          `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
           VALUES (?, ?, ?, ?, ?)`,
          ['outsource', orderId, fileType, dest, originalName]
        );
        newAttachments.push({
          id: result.lastInsertRowid,
          source_type: 'outsource',
          source_id: orderId,
          file_type: fileType,
          file_path: dest,
          original_name: originalName,
        });
      } catch (e) {
        alert(`上传 ${originalName} 失败: ${e.message || e}`);
      }
    }
    if (newAttachments.length > 0) {
      setAttachments(prev => ({
        ...prev,
        [orderId]: [...(prev[orderId] || []), ...newAttachments],
      }));
    }
  };

  const handleUploadImages = async (orderId, items) => {
    const newAttachments = [];
    for (const item of items) {
      try {
        const dest = await window.api.file.saveFile(item.path);
        const result = await window.api.db.run(
          `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
           VALUES (?, ?, 'image', ?, ?)`,
          ['outsource', orderId, dest, item.name]
        );
        newAttachments.push({
          id: result.lastInsertRowid,
          source_type: 'outsource',
          source_id: orderId,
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
        [orderId]: [...(prev[orderId] || []), ...newAttachments],
      }));
    }
  };

  const handleDeleteAttachment = async (attachment) => {
    if (!window.confirm(`确定删除 ${attachment.original_name}？`)) return;

    try {
      await window.api.file.deleteFile(attachment.file_path);
    } catch {}

    await window.api.db.run('DELETE FROM attachments WHERE id = ?', [attachment.id]);

    setAttachments(prev => ({
      ...prev,
      [attachment.source_id]: (prev[attachment.source_id] || []).filter(a => a.id !== attachment.id),
    }));
  };

  const handleOpenFile = async (path) => {
    const err = await window.api.shell.openPath(path);
    if (err) alert('打开失败: ' + err);
  };

  // Settlement toggle
  const handleToggleSettlement = async (orderId, current) => {
    const newVal = current ? 0 : 1;
    await window.api.db.run(
      `UPDATE outsource_orders SET is_settled = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
      [newVal, orderId]
    );
    loadData();
  };

  // Delete with attachment cleanup
  const handleDelete = async (orderId) => {
    if (!window.confirm('确定删除此外协记录？所有附件（PDF 和图片）将一并删除。')) return;

    const atts = await window.api.db.query(
      `SELECT * FROM attachments WHERE source_type = 'outsource' AND source_id = ?`,
      [orderId]
    );
    for (const att of atts) {
      await window.api.file.deleteFile(att.file_path);
      await window.api.db.run('DELETE FROM attachments WHERE id = ?', [att.id]);
    }

    await window.api.db.run('DELETE FROM outsource_orders WHERE id = ?', [orderId]);

    setDetailId(null);
    try {
      await Promise.all([loadData(), onDataChange?.()]);
    } catch (e) {
      alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
    }
  };

  if (orders.length === 0 && !showModal) {
    return (
      <div>
        <div className="toolbar">
          <div className="toolbar-left">
            <button className="btn btn-primary" onClick={() => { resetForm(); setShowModal(true); }}>记录外协</button>
          </div>
          <div className="toolbar-right">
            <button className="btn" disabled style={{ marginRight: 8 }}>导出外协明细表</button>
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
          <button className="btn" onClick={() => { setBatchExportSelected({}); setShowBatchExportModal(true); }}
            style={{ marginRight: 8 }}>
            导出外协明细表
          </button>
          <span style={{ fontSize: 13, color: '#888', marginRight: 8 }}>
            外协总成本: <strong style={{ color: '#e65100' }}>{formatCurrency(orders.reduce((s, o) => s + o.total_amount, 0))}</strong>
          </span>
</div>
      </div>

      {orders.map(o => {
        const oItems = orderItems[o.id] || [];
        return (
          <OutsourceCard
            key={o.id}
            order={o}
            summary={{ itemCount: oItems.length }}
            onClick={setDetailId}
          />
        );
      })}

      {showModal && renderModal()}
      {showInstallSelector && renderInstallSelector()}
      {showBatchExportModal && renderBatchExportModal()}

      {imageViewer.visible && (
        <ImageViewer
          images={imageViewer.images}
          startIndex={imageViewer.startIndex}
          visible={imageViewer.visible}
          onClose={() => setImageViewer(prev => ({ ...prev, visible: false }))}
        />
      )}

      {detailId !== null && (() => {
        const detailOrder = orders.find(o => o.id === detailId);
        if (!detailOrder) return null;
        return (
          <OutsourceDetailModal
            order={detailOrder}
            items={orderItems[detailId] || []}
            attachments={attachmentsMap[detailId] || []}
            linkedInstallation={linkedInstallDetail}
            onClose={() => setDetailId(null)}
            onDelete={handleDelete}
            onEdit={handleEdit}
            onUploadConfirmation={handleUploadConfirmation}
            onDeleteAttachment={handleDeleteAttachment}
            onUploadImages={(items) => handleUploadImages(detailId, items)}
            onDeleteImage={handleDeleteAttachment}
            onOpenFile={handleOpenFile}
            onImageClick={handleImageClick}
            onToggleSettlement={handleToggleSettlement}
            onExportItems={() => handleExportItems(detailId)}
          />
        );
      })()}
    </div>
  );

  function renderModal() {
    return (
      <div className="modal-overlay">
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 900 }}>
          <div className="modal-header">
            <span>{editingId ? '编辑外协' : '外协录入'}</span>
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

          <div className="form-group">
            <label>关联安装</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, color: selectedInstallationId ? '#333' : '#999' }}>
                {selectedInstallationId ? selectedInstallationDate : '未选择'}
              </span>
              <button type="button" className="btn btn-sm" onClick={openInstallSelector}>
                选择安装记录
              </button>
              {selectedInstallationId && (
                <button type="button" className="btn btn-sm"
                  onClick={() => { setSelectedInstallationId(null); setSelectedInstallationDate(''); }}>
                  ✕
                </button>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h3 style={{ fontSize: 14, margin: 0 }}>费用明细</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn btn-sm" onClick={handleDownloadTemplate}>下载模板</button>
              <button className="btn btn-sm" onClick={handleImportExcel}>从Excel导入</button>
            </div>
          </div>
          <div style={{ overflowX: 'auto', marginBottom: 8 }}>
            <table style={{ fontSize: 12 }}>
              <thead>
                <tr>
                  <th style={{ width: 110 }}>类别</th>
                  <th>项目名称</th>
                  <th style={{ width: 60, textAlign: 'right' }}>数量</th>
                  <th style={{ width: 70, textAlign: 'right' }}>单价</th>
                  <th style={{ width: 80, textAlign: 'right' }}>金额</th>
                  <th>规格型号</th>
                  <th style={{ width: 50 }}>单位</th>
                  <th style={{ width: 100 }}>备注</th>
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
                    <td><input type="number" value={line.quantity || ''} onChange={e => {
                      const q = Number(e.target.value);
                      setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, quantity: q } : l));
                    }} style={{ width: 60, textAlign: 'right' }} min={0} /></td>
                    <td><input type="number" value={line.unit_price || ''} onChange={e => {
                      const p = Number(e.target.value);
                      setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, unit_price: p } : l));
                    }} style={{ width: 65, textAlign: 'right' }} min={0} /></td>
                    <td style={{ textAlign: 'right' }}>{formatCurrency(line.quantity * line.unit_price)}</td>
                    <td><input type="text" value={line.spec} onChange={e => {
                      setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, spec: e.target.value } : l));
                    }} placeholder="规格" /></td>
                    <td><input type="text" value={line.unit} onChange={e => {
                      setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, unit: e.target.value } : l));
                    }} placeholder="单位" /></td>
                    <td><input type="text" value={line.remark || ''} onChange={e => {
                      setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, remark: e.target.value } : l));
                    }} placeholder="备注" style={{ width: 90 }} /></td>
                    <td>
                      <button className="btn btn-sm" onClick={() => removeLine(i)}
                        disabled={formLines.length <= 1}>✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ fontWeight: 600, background: '#fff8e1' }}>
                  <td colSpan={4} style={{ textAlign: 'right' }}>合计</td>
                  <td style={{ textAlign: 'right', color: '#e65100' }}>{formatCurrency(totalAmount)}</td>
                  <td colSpan={4}></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <button className="btn btn-sm" onClick={addLine}>+ 添加一行</button>

          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowModal(false)}>取消</button>
            <button className="btn btn-primary" onClick={handleSave}
              disabled={!formDate || !formOutsourcer.trim() || formLines.filter(l => l.name.trim() && l.quantity > 0).length === 0}>
              {editingId ? '更新' : '保存'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  function renderInstallSelector() {
    return (
      <div className="modal-overlay" onClick={() => setShowInstallSelector(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 650 }}>
          <div className="modal-header">
            <span>选择安装记录</span>
            <button className="btn btn-sm" onClick={() => setShowInstallSelector(false)}>✕</button>
          </div>
          {availableInstallations.length === 0 ? (
            <p style={{ textAlign: 'center', color: '#999', padding: 20, fontSize: 13 }}>
              暂无可选的安装记录
            </p>
          ) : (
            <table style={{ fontSize: 12 }}>
              <thead>
                <tr>
                  <th>日期</th>
                  <th>设备明细</th>
                  <th>确认状态</th>
                </tr>
              </thead>
              <tbody>
                {availableInstallations.map(inst => (
                  <tr key={inst.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => handleConfirmInstallSelect(inst)}>
                    <td>{inst.record_date}</td>
                    <td style={{ fontSize: 11, color: '#666' }}>{inst.deviceSummary}</td>
                    <td>{inst.customer_confirmed ? <span className="tag tag-green">已确认</span> : <span className="tag tag-yellow">待确认</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div style={{ textAlign: 'right', marginTop: 12 }}>
            <button className="btn" onClick={() => setShowInstallSelector(false)}>取消</button>
          </div>
        </div>
      </div>
    );
  }

  function renderBatchExportModal() {
    const orderList = orders.map(o => {
      const oItems = orderItems[o.id] || [];
      const effectiveCount = oItems.filter(it => it.quantity > 0).length;
      const totalAmount = oItems.reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);
      return { ...o, effectiveCount, totalAmount };
    });

    const validOrders = orderList.filter(o => o.effectiveCount > 0);
    const allChecked = validOrders.length > 0 && validOrders.every(o => batchExportSelected[o.id]);
    const someChecked = validOrders.some(o => batchExportSelected[o.id]);
    const selectedCount = validOrders.filter(o => batchExportSelected[o.id]).length;
    const selectedTotalItems = validOrders
      .filter(o => batchExportSelected[o.id])
      .reduce((sum, o) => sum + o.effectiveCount, 0);

    return (
      <div className="modal-overlay" onClick={() => setShowBatchExportModal(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 700 }}>
          <div className="modal-header">
            <span>选择外协记录 — 导出外协明细表</span>
            <button className="btn btn-sm" onClick={() => setShowBatchExportModal(false)}>✕</button>
          </div>

          <table style={{ fontSize: 12, marginTop: 12 }}>
            <thead>
              <tr>
                <th style={{ width: 40, textAlign: 'center' }}>
                  <input type="checkbox"
                    ref={el => { if (el) el.indeterminate = someChecked && !allChecked; }}
                    checked={allChecked}
                    onChange={() => {
                      const next = { ...batchExportSelected };
                      const target = !allChecked;
                      validOrders.forEach(o => { next[o.id] = target; });
                      setBatchExportSelected(next);
                    }}
                    style={{ width: 'auto' }} />
                </th>
                <th>外协单位</th>
                <th>日期</th>
                <th style={{ textAlign: 'right' }}>明细项数</th>
                <th style={{ textAlign: 'right' }}>金额</th>
                <th>结算状态</th>
              </tr>
            </thead>
            <tbody>
              {orderList.map(o => (
                <tr key={o.id} style={o.effectiveCount === 0 ? { opacity: 0.4 } : undefined}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox"
                      checked={!!batchExportSelected[o.id]}
                      disabled={o.effectiveCount === 0}
                      onChange={e => setBatchExportSelected(prev => ({ ...prev, [o.id]: e.target.checked }))}
                      style={{ width: 'auto' }} />
                  </td>
                  <td>{o.outsourcer}</td>
                  <td>{o.order_date}</td>
                  <td style={{ textAlign: 'right' }}>{o.effectiveCount}</td>
                  <td style={{ textAlign: 'right' }}>{formatCurrency(o.totalAmount)}</td>
                  <td>{o.is_settled ? <span className="tag tag-green">已结算</span> : <span className="tag tag-yellow">未结算</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
            已选 {selectedCount} 条，共 {selectedTotalItems} 项外协明细
          </div>

          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowBatchExportModal(false)}>取消</button>
            <button className="btn btn-primary" onClick={handleBatchExport}
              disabled={selectedCount === 0}>
              导出明细表
            </button>
          </div>
        </div>
      </div>
    );
  }
}
