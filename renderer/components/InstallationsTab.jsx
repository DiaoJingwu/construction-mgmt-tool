import React, { useState, useEffect } from 'react';
import InstallationCard from './InstallationCard';
import InstallationDetailModal from './InstallationDetailModal';
import ImageViewer from './ImageViewer';
import { MARKER, getItemMarkerInfo, getMarkerGroupOrder } from '../utils/marker';

export default function InstallationsTab({ contractId, items, onDataChange }) {
  const [records, setRecords] = useState([]);
  const [recordItems, setRecordItems] = useState({});
  const [attachmentsMap, setAttachments] = useState({});
  const [detailId, setDetailId] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [showSelectItems, setShowSelectItems] = useState(false);
  const [availableItems, setAvailableItems] = useState([]);
  const [selectedMap, setSelectedMap] = useState({});
  const [itemSearchTerm, setItemSearchTerm] = useState('');

  // Acceptance export state
  const [showAcceptanceModal, setShowAcceptanceModal] = useState(false);
  const [acceptanceSelected, setAcceptanceSelected] = useState({});

  // Form state
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formRemark, setFormRemark] = useState('');
  const [formConfirmed, setFormConfirmed] = useState(false);
  const [formLines, setFormLines] = useState([]);
  const [editingId, setEditingId] = useState(null);

  // Shipment reference state
  const [showShipmentSelector, setShowShipmentSelector] = useState(false);
  const [availableShipments, setAvailableShipments] = useState([]);
  const [selectedShipmentIds, setSelectedShipmentIds] = useState({});

  // Batch import state
  const [showImportPreview, setShowImportPreview] = useState(false);
  const [importPreview, setImportPreview] = useState(null);

  // Image viewer state
  const [imageViewer, setImageViewer] = useState({ visible: false, images: [], startIndex: 0 });

  const handleImageClick = (imageAttachments, startIndex) => {
    setImageViewer({
      visible: true,
      images: (imageAttachments || []).map(a => ({ path: a.file_path, name: a.original_name })),
      startIndex: startIndex || 0,
    });
  };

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

    // Blocking validation: installed qty must not exceed shipped qty
    const uniqueItemIds = [...new Set(validLines.map(l => l.item_id))];
    const placeholders = uniqueItemIds.map(() => '?').join(',');
    const excludeClause = editingId ? 'AND i2.id != ?' : '';
    const params = editingId
      ? [contractId, ...uniqueItemIds, editingId]
      : [contractId, ...uniqueItemIds];

    const shippedMap = {};
    const installedMap = {};
    if (uniqueItemIds.length > 0) {
      const shipRows = await window.api.db.query(
        `SELECT si.item_id, COALESCE(SUM(si.quantity), 0) as total
         FROM shipment_items si
         JOIN shipments s ON si.shipment_id = s.id
         WHERE s.contract_id = ? AND si.item_id IN (${placeholders})
         GROUP BY si.item_id`,
        [contractId, ...uniqueItemIds]
      );
      shipRows.forEach(r => { shippedMap[r.item_id] = r.total; });

      const instRows = await window.api.db.query(
        `SELECT ii2.item_id, COALESCE(SUM(ii2.quantity), 0) as total
         FROM installation_items ii2
         JOIN installations i2 ON ii2.installation_id = i2.id
         WHERE i2.contract_id = ? AND ii2.item_id IN (${placeholders})
         ${excludeClause}
         GROUP BY ii2.item_id`,
        params
      );
      instRows.forEach(r => { installedMap[r.item_id] = r.total; });
    }

    const overflowItems = [];
    for (const line of validLines) {
      const alreadyInstalled = installedMap[line.item_id] || 0;
      const totalShipped = shippedMap[line.item_id] || 0;
      if (alreadyInstalled + line.quantity > totalShipped) {
        overflowItems.push({
          name: line.name,
          installed: alreadyInstalled,
          adding: line.quantity,
          shipped: totalShipped,
          overflow: alreadyInstalled + line.quantity - totalShipped,
        });
      }
    }

    if (overflowItems.length > 0) {
      const msg = overflowItems.map(it =>
        `${it.name}：已发货 ${it.shipped}，已安装 ${it.installed}，本次 ${it.adding}，超出 ${it.overflow}`
      ).join('\n');
      alert(`以下设备安装量超出已发货量，请修改数量后重试：\n\n${msg}`);
      return; // BLOCK save
    }

    if (editingId) {
      // UPDATE existing record
      await window.api.db.run(
        `UPDATE installations SET record_date = ?, customer_confirmed = ?, remark = ?,
         updated_at = datetime('now','localtime') WHERE id = ?`,
        [formDate, formConfirmed ? 1 : 0, formRemark, editingId]
      );

      // Replace child items: DELETE old, INSERT new
      await window.api.db.run(
        'DELETE FROM installation_items WHERE installation_id = ?', [editingId]
      );

      for (const line of validLines) {
        await window.api.db.run(
          'INSERT INTO installation_items (installation_id, item_id, quantity, remark) VALUES (?, ?, ?, ?)',
          [editingId, line.item_id, line.quantity, line.position || '']
        );
      }
    } else {
      // INSERT new record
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
    setEditingId(null);
  };

  const handleEdit = async (recordId) => {
    const record = records.find(r => r.id === recordId);
    if (!record) return;

    const rItems = recordItems[recordId] || [];

    // Pre-fill form state
    setFormDate(record.record_date);
    setFormRemark(record.remark || '');
    setFormConfirmed(!!record.customer_confirmed);

    // Build formLines with shipped & cumulative installed excluding current record
    const lines = [];
    for (const ri of rItems) {
      const [contractItem] = await window.api.db.query(
        'SELECT * FROM contract_items WHERE id = ?', [ri.item_id]
      );
      if (!contractItem) continue;

      // Shipped quantity
      const [shipResult] = await window.api.db.query(
        `SELECT COALESCE(SUM(si2.quantity), 0) as total FROM shipment_items si2
         JOIN shipments s2 ON si2.shipment_id = s2.id
         WHERE s2.contract_id = ? AND si2.item_id = ?`,
        [contractId, ri.item_id]
      );

      // Cumulative installed EXCLUDING current record
      const [instResult] = await window.api.db.query(
        `SELECT COALESCE(SUM(ii2.quantity), 0) as total FROM installation_items ii2
         JOIN installations i2 ON ii2.installation_id = i2.id
         WHERE i2.contract_id = ? AND ii2.item_id = ? AND i2.id != ?`,
        [contractId, ri.item_id, recordId]
      );

      lines.push({
        item_id: ri.item_id,
        name: contractItem.name,
        spec: contractItem.spec || '',
        unit: contractItem.unit || '',
        shipped: shipResult?.total || 0,
        installed: instResult?.total || 0,
        quantity: ri.quantity,
        position: ri.remark || '',
        is_supplement: contractItem.is_supplement,
      });
    }

    setFormLines(lines);
    setEditingId(recordId);
    setDetailId(null);
    setShowModal(true);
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

  const openAcceptanceExport = () => {
    setAcceptanceSelected({});
    setShowAcceptanceModal(true);
  };

  const handleExportAcceptance = async () => {
    const selectedIds = Object.keys(acceptanceSelected)
      .filter(k => acceptanceSelected[k])
      .map(Number);
    if (selectedIds.length === 0) return;
    try {
      const result = await window.api.word.generateAcceptance({
        contractId,
        installationIds: selectedIds,
      });
      if (result) {
        setShowAcceptanceModal(false);
        await window.api.shell.openPath(result);
      }
    } catch (e) {
      alert('导出项目验收单失败: ' + (e.message || e));
    }
  };

  // --- Batch import functions ---

  const getSortedItems = () => {
    return [...items].sort((a, b) => {
      const ga = getMarkerGroupOrder(a.is_supplement);
      const gb = getMarkerGroupOrder(b.is_supplement);
      if (ga !== gb) return ga - gb;
      return (a.sort_order || 0) - (b.sort_order || 0);
    });
  };

  const handleDownloadTemplate = async () => {
    const sorted = getSortedItems();
    const header = ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', 'YYYY-__-__', 'YYYY-__-__'];
    const templateRows = [header];
    for (let i = 0; i < sorted.length; i++) {
      const item = sorted[i];
      const name = getItemMarkerInfo(item.is_supplement).prefix + item.name;
      templateRows.push([
        i + 1, name, item.spec || '', item.unit || '',
        item.quantity, item.unit_price, item.total_price, '', '',
      ]);
    }
    const [contractRow] = await window.api.db.query(
      'SELECT name FROM contracts WHERE id = ?', [contractId]
    );
    const defaultName = (contractRow?.name || '未命名合同') + '-安装导入模板.xlsx';
    const result = await window.api.excel.generateWorkbook({
      sheets: [{ name: '安装导入', rows: templateRows }],
      defaultName,
    });
    if (result) await window.api.shell.openPath(result);
  };

  const handleImportExcel = async () => {
    const filePath = await window.api.dialog.selectExcel();
    if (!filePath) return;

    const rows = await window.api.excel.parseWorkbook(filePath);
    if (!rows || rows.length < 2) {
      alert('Excel文件为空或格式不正确');
      return;
    }

    const headerRow = rows[0];
    const dateCols = [];
    const excelEpochMs = Date.UTC(1899, 11, 30);
    for (let c = 7; c < headerRow.length; c++) {
      const rawVal = headerRow[c];
      const strVal = String(rawVal || '').trim();
      let normalized = null;

      // Try ISO date string: YYYY-MM-DD or YYYY/MM/DD
      if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(strVal)) {
        const parts = strVal.split(/[-/]/);
        normalized = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
      }
      // Try Excel serial date number (5-digit integer roughly 40000-60000 for years ~2010-2060)
      else if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 40000 && rawVal < 60000 && rawVal === Math.floor(rawVal)) {
        // Excel 1900 闰年 bug: 序列号 > 60 时需减 1 天(Excel 包含了不存在的 1900-02-29)
        const adjustedSerial = rawVal > 60 ? rawVal - 1 : rawVal;
        const d = new Date(excelEpochMs + adjustedSerial * 86400000);
        normalized = d.toISOString().slice(0, 10);
      }

      if (normalized) {
        dateCols.push({ colIndex: c, date: normalized });
      }
    }

    if (dateCols.length === 0) {
      alert('未在表头中找到日期列，请确认模板格式（日期列标题需为 YYYY-MM-DD 或 YYYY/MM/DD 格式）');
      return;
    }

    const sorted = getSortedItems();
    const warnings = [];
    const dateItems = dateCols.map(dc => ({ date: dc.date, items: [] }));

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const itemIndex = r - 1;
      if (itemIndex >= sorted.length) break;

      const item = sorted[itemIndex];
      const expectedName = getItemMarkerInfo(item.is_supplement).prefix + item.name;
      const rowName = String(row[1] || '').trim();
      if (rowName && rowName !== expectedName) {
        warnings.push({ row: r + 1, itemName: expectedName, rowName, type: 'name_mismatch' });
      }

      for (let d = 0; d < dateCols.length; d++) {
        const dc = dateCols[d];
        const qty = Number(row[dc.colIndex]) || 0;
        if (qty > 0) {
          dateItems[d].items.push({
            item_id: item.id,
            name: item.name,
            spec: item.spec || '',
            unit: item.unit || '',
            contract_qty: item.quantity,
            quantity: qty,
          });
        }
      }
    }

    // Load shipped & installed maps for validation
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

    // Calculate overflow warnings: use accumulated map across all dates
    const accumulatedInstalledMap = { ...installedMap };
    for (const di of dateItems) {
      for (const diItem of di.items) {
        accumulatedInstalledMap[diItem.item_id] = (accumulatedInstalledMap[diItem.item_id] || 0) + diItem.quantity;
        if (accumulatedInstalledMap[diItem.item_id] > (shippedMap[diItem.item_id] || 0)) {
          warnings.push({
            date: di.date,
            itemName: diItem.name,
            installed: installedMap[diItem.item_id] || 0,
            importing: accumulatedInstalledMap[diItem.item_id] - (installedMap[diItem.item_id] || 0),
            shipped: shippedMap[diItem.item_id] || 0,
            accumulated: accumulatedInstalledMap[diItem.item_id],
            type: 'install_overflow',
          });
        }
      }
    }

    const filteredDateItems = dateItems.filter(di => di.items.length > 0);
    if (filteredDateItems.length === 0) {
      alert('未找到任何有效的安装数据（所有日期列的数量均为空或0）');
      return;
    }

    setImportPreview({ dateItems: filteredDateItems, warnings });
    setShowImportPreview(true);
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    const imports = importPreview.dateItems.map(di => ({
      date: di.date,
      items: di.items.map(it => ({ item_id: it.item_id, quantity: it.quantity })),
    }));

    try {
      const result = await window.api.installation.batchImport({ contractId, imports });
      setShowImportPreview(false);
      setImportPreview(null);
      alert(`成功导入 ${result.count} 条安装记录`);
      try {
        await Promise.all([loadData(), onDataChange?.()]);
      } catch (e) {
        alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
      }
    } catch (e) {
      alert('导入失败: ' + (e.message || e));
    }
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
        is_supplement: item.is_supplement,
      }));

    setAvailableItems(available);
    setSelectedMap({});
    setShowSelectItems(true);
  };

  const openShipmentSelector = async () => {
    const shipments = await window.api.db.query(
      `SELECT s.*, (SELECT COUNT(*) FROM shipment_items si WHERE si.shipment_id = s.id) as item_count
       FROM shipments s WHERE s.contract_id = ? ORDER BY s.record_date DESC, s.created_at DESC`,
      [contractId]
    );
    setAvailableShipments(shipments);
    setSelectedShipmentIds({});
    setShowShipmentSelector(true);
  };

  const handleConfirmShipmentSelect = async () => {
    const selectedIds = Object.keys(selectedShipmentIds).filter(k => selectedShipmentIds[k]);
    if (selectedIds.length === 0) return;

    const placeholders = selectedIds.map(() => '?').join(',');

    // Get all shipment_items for selected shipments, grouped by item_id
    const rows = await window.api.db.query(
      `SELECT si.item_id, SUM(si.quantity) as total_shipped,
              ci.name, ci.spec, ci.unit, ci.is_supplement
       FROM shipment_items si
       JOIN contract_items ci ON si.item_id = ci.id
       WHERE si.shipment_id IN (${placeholders})
       GROUP BY si.item_id`,
      selectedIds
    );

    // Query already-installed quantities for this contract
    const installedMap = {};
    (await window.api.db.query(
      `SELECT ii.item_id, SUM(ii.quantity) as total FROM installation_items ii
       JOIN installations i ON ii.installation_id = i.id WHERE i.contract_id = ? GROUP BY ii.item_id`,
      [contractId]
    )).forEach(r => { installedMap[r.item_id] = r.total; });

    // Query total shipped quantities for this contract (for display)
    const shippedMap = {};
    (await window.api.db.query(
      `SELECT si.item_id, SUM(si.quantity) as total FROM shipment_items si
       JOIN shipments s ON si.shipment_id = s.id WHERE s.contract_id = ? GROUP BY si.item_id`,
      [contractId]
    )).forEach(r => { shippedMap[r.item_id] = r.total; });

    const newLines = rows.map(r => ({
      item_id: r.item_id,
      name: r.name,
      spec: r.spec || '',
      unit: r.unit || '',
      shipped: shippedMap[r.item_id] || 0,
      installed: installedMap[r.item_id] || 0,
      quantity: r.total_shipped,
      position: '',
      is_supplement: r.is_supplement,
    }));

    setFormLines(newLines);
    setSelectedShipmentIds({});
    setShowShipmentSelector(false);
  };

  if (records.length === 0 && !showModal && !showImportPreview) {
    return (
      <div>
        <div className="toolbar">
          <div className="toolbar-left">
            <button className="btn btn-primary" onClick={() => { resetForm(); setShowModal(true); }}>记录安装</button>
          </div>
          <div className="toolbar-right">
            <button className="btn" onClick={handleDownloadTemplate}>📥 下载模板</button>
            <button className="btn" onClick={handleImportExcel}>📤 从Excel导入</button>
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
          <button className="btn" onClick={handleDownloadTemplate}>📥 下载模板</button>
          <button className="btn" onClick={handleImportExcel}>📤 从Excel导入</button>
          <button className="btn" onClick={openAcceptanceExport}>📋 导出项目验收单</button>
        </div>
      </div>

      {records.map(r => {
        const rItems = recordItems[r.id] || [];
        const atts = attachmentsMap[r.id] || [];
        const imageAtts = atts.filter(a => a.file_type === 'image');
        const summary = {
          itemCount: rItems.length,
          totalQty: rItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0),
        };
        return (
          <InstallationCard
            key={r.id}
            installation={r}
            summary={summary}
            items={rItems}
            imageAttachments={imageAtts}
            onClick={setDetailId}
            onImageClick={handleImageClick}
          />
        );
      })}

      {showModal && renderModal()}
      {showSelectItems && renderItemSelector()}
      {showShipmentSelector && renderShipmentSelector()}
      {showAcceptanceModal && renderAcceptanceModal()}
      {showImportPreview && renderImportPreviewModal()}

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
            onEdit={handleEdit}
            onUploadPdf={handleConfirm}
            onDeletePdf={handleDeleteAttachment}
            onUploadImages={(imgs) => handleUploadImages(detailId, imgs)}
            onDeleteImage={handleDeleteAttachment}
            onOpenFile={handleOpenFile}
            onImageClick={handleImageClick}
          />
        );
      })()}

      {imageViewer.visible && (
        <ImageViewer
          images={imageViewer.images}
          startIndex={imageViewer.startIndex}
          visible={imageViewer.visible}
          onClose={() => setImageViewer(prev => ({ ...prev, visible: false }))}
        />
      )}
    </div>
  );

  function renderAcceptanceModal() {
    const instList = records.map(r => {
      const rItems = recordItems[r.id] || [];
      const effectiveCount = rItems.filter(it => it.quantity > 0).length;
      const totalQty = rItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
      return { ...r, effectiveCount, totalQty };
    });

    const validInsts = instList.filter(r => r.effectiveCount > 0);
    const allChecked = validInsts.length > 0 && validInsts.every(r => acceptanceSelected[r.id]);
    const someChecked = validInsts.some(r => acceptanceSelected[r.id]);
    const selectedCount = validInsts.filter(r => acceptanceSelected[r.id]).length;
    const selectedTotalQty = validInsts
      .filter(r => acceptanceSelected[r.id])
      .reduce((sum, r) => sum + r.totalQty, 0);

    return (
      <div className="modal-overlay" onClick={() => setShowAcceptanceModal(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 650 }}>
          <div className="modal-header">
            <span>选择安装记录 — 导出项目验收单</span>
            <button className="btn btn-sm" onClick={() => setShowAcceptanceModal(false)}>✕</button>
          </div>

          <table style={{ fontSize: 12, marginTop: 12 }}>
            <thead>
              <tr>
                <th style={{ width: 40, textAlign: 'center' }}>
                  <input type="checkbox"
                    ref={el => { if (el) el.indeterminate = someChecked && !allChecked; }}
                    checked={allChecked}
                    onChange={() => {
                      const next = { ...acceptanceSelected };
                      const target = !allChecked;
                      validInsts.forEach(r => { next[r.id] = target; });
                      setAcceptanceSelected(next);
                    }}
                    style={{ width: 'auto' }} />
                </th>
                <th>日期</th>
                <th>备注</th>
                <th style={{ textAlign: 'right' }}>设备项数</th>
                <th style={{ textAlign: 'right' }}>总件数</th>
                <th>确认状态</th>
              </tr>
            </thead>
            <tbody>
              {instList.map(r => (
                <tr key={r.id} style={r.effectiveCount === 0 ? { opacity: 0.4 } : undefined}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox"
                      checked={!!acceptanceSelected[r.id]}
                      disabled={r.effectiveCount === 0}
                      onChange={e => setAcceptanceSelected(prev => ({ ...prev, [r.id]: e.target.checked }))}
                      style={{ width: 'auto' }} />
                  </td>
                  <td>{r.record_date}</td>
                  <td style={{ color: r.remark ? undefined : '#999' }}>{r.remark || '-'}</td>
                  <td style={{ textAlign: 'right' }}>{r.effectiveCount}</td>
                  <td style={{ textAlign: 'right' }}>{r.totalQty}</td>
                  <td>{r.customer_confirmed ? <span className="tag tag-green">已确认</span> : <span className="tag tag-yellow">待确认</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
            已选 {selectedCount} 条，共 {selectedTotalQty} 件设备
          </div>

          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowAcceptanceModal(false)}>取消</button>
            <button className="btn btn-primary" onClick={handleExportAcceptance}
              disabled={selectedCount === 0 || selectedTotalQty === 0}>
              生成验收单
            </button>
          </div>
        </div>
      </div>
    );
  }

  function renderModal() {
    return (
      <div className="modal-overlay">
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 750 }}>
          <div className="modal-header">
            <span>{editingId ? '编辑安装' : '安装录入'}</span>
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
            {!editingId && (
              <button className="btn btn-sm" onClick={openShipmentSelector} style={{ marginRight: 8 }}>引用发货记录</button>
            )}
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
                    const marker = getItemMarkerInfo(line.is_supplement || 0);
                    return (
                      <tr key={line.item_id} style={marker.bgColor ? { background: marker.bgColor } : undefined}>
                        <td>
                          {marker.prefix && <span style={{ color: marker.textColor }}>{marker.prefix}</span>}
                          {line.name}
                        </td>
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
              {editingId ? '更新' : '保存'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  function renderShipmentSelector() {
    const handleCheck = (shipmentId, checked) => {
      setSelectedShipmentIds(prev => ({ ...prev, [shipmentId]: checked }));
    };

    const selectedCount = Object.values(selectedShipmentIds).filter(Boolean).length;
    const allSelected = availableShipments.length > 0 && availableShipments.every(s => selectedShipmentIds[s.id]);
    const someSelected = availableShipments.some(s => selectedShipmentIds[s.id]);

    const handleToggleAll = () => {
      const next = { ...selectedShipmentIds };
      const target = !allSelected;
      availableShipments.forEach(s => { next[s.id] = target; });
      setSelectedShipmentIds(next);
    };

    return (
      <div className="modal-overlay">
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
          <div className="modal-header">
            <span>引用发货记录</span>
            <button className="btn btn-sm" onClick={() => { setSelectedShipmentIds({}); setShowShipmentSelector(false); }}>✕</button>
          </div>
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
                <th>发货日期</th>
                <th>单号</th>
                <th style={{ textAlign: 'right' }}>货物项数</th>
              </tr>
            </thead>
            <tbody>
              {availableShipments.map(s => (
                <tr key={s.id}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox" checked={!!selectedShipmentIds[s.id]}
                      style={{ width: 'auto' }}
                      onChange={e => handleCheck(s.id, e.target.checked)} />
                  </td>
                  <td>{s.record_date}</td>
                  <td>{s.doc_no || '-'}</td>
                  <td style={{ textAlign: 'right' }}>{s.item_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {availableShipments.length === 0 && (
            <p style={{ textAlign: 'center', color: '#999', padding: 20, fontSize: 13 }}>暂无发货记录</p>
          )}
          <div style={{ textAlign: 'right', marginTop: 12 }}>
            <button className="btn" onClick={() => { setSelectedShipmentIds({}); setShowShipmentSelector(false); }} style={{ marginRight: 8 }}>取消</button>
            <button className="btn btn-primary" onClick={handleConfirmShipmentSelect}
              disabled={selectedCount === 0}>确定</button>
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
          is_supplement: a.is_supplement,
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
            <span>选择合同清单项（仅显示已发货设备）</span>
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
                <th style={{ textAlign: 'right' }}>已发货</th>
                <th style={{ textAlign: 'right' }}>已安装</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map(item => {
                const marker = getItemMarkerInfo(item.is_supplement);
                return (
                <tr key={item.item_id} style={marker.bgColor ? { background: marker.bgColor } : undefined}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox" checked={!!selectedMap[item.item_id]}
                      style={{ width: 'auto' }}
                      onChange={e => handleCheck(item.item_id, e.target.checked)} />
                  </td>
                  <td>
                    {marker.prefix && <span style={{ color: marker.textColor }}>{marker.prefix}</span>}
                    {item.name}
                  </td>
                  <td style={{ color: '#888' }}>{item.spec}</td>
                  <td>{item.unit}</td>
                  <td style={{ textAlign: 'right' }}>{item.shipped}</td>
                  <td style={{ textAlign: 'right' }}>{item.installed}</td>
                </tr>
              );
              })}
            </tbody>
          </table>
          <div style={{ textAlign: 'right', marginTop: 12 }}>
            <button className="btn btn-primary" onClick={handleConfirm}>确定</button>
          </div>
        </div>
      </div>
    );
  }

  function renderImportPreviewModal() {
    if (!importPreview) return null;
    const { dateItems, warnings } = importPreview;
    const totalItems = dateItems.reduce((s, di) => s + di.items.length, 0);
    const totalQty = dateItems.reduce((s, di) => s + di.items.reduce((ss, it) => ss + it.quantity, 0), 0);
    const overflowWarnings = warnings.filter(w => w.type === 'install_overflow');
    const nameWarnings = warnings.filter(w => w.type === 'name_mismatch');

    return (
      <div className="modal-overlay" onClick={() => setShowImportPreview(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 680 }}>
          <div className="modal-header">
            <span>预览导入数据 — 安装记录</span>
            <button className="btn btn-sm" onClick={() => setShowImportPreview(false)}>✕</button>
          </div>

          <div style={{ marginBottom: 12, fontSize: 13 }}>
            将创建 <strong>{dateItems.length}</strong> 条安装记录，共 <strong>{totalItems}</strong> 项物料、<strong>{totalQty}</strong> 件
          </div>

          {overflowWarnings.length > 0 && (
            <div style={{ marginBottom: 12, padding: '8px 12px', background: '#ffebee', border: '1px solid #ef5350', borderRadius: 4, fontSize: 12 }}>
              <div style={{ fontWeight: 600, color: '#c62828', marginBottom: 4 }}>🔴 超已发量（以下记录将被拒绝导入）：</div>
              {overflowWarnings.map((w, i) => (
                <div key={i} style={{ marginBottom: 2 }}>
                  {w.date} — <strong>{w.itemName}</strong>：已装 {w.installed}，本次导入 {w.importing}，
                  已发量 {w.shipped}，超出 {w.accumulated - w.shipped}
                </div>
              ))}
            </div>
          )}

          {nameWarnings.length > 0 && (
            <div style={{ marginBottom: 12, padding: '8px 12px', background: '#e3f2fd', border: '1px solid #2196f3', borderRadius: 4, fontSize: 12 }}>
              <div style={{ fontWeight: 600, color: '#1565c0', marginBottom: 4 }}>ℹ️ 物料名称不匹配（不阻塞导入）：</div>
              {nameWarnings.map((w, i) => (
                <div key={i}>第 {w.row} 行：预期「{w.itemName}」，Excel 中为「{w.rowName}」</div>
              ))}
            </div>
          )}

          <div style={{ maxHeight: 300, overflowY: 'auto' }}>
            <table style={{ fontSize: 12 }}>
              <thead>
                <tr style={{ background: '#e3f2fd' }}>
                  <th>日期</th>
                  <th style={{ textAlign: 'right' }}>物料数</th>
                  <th style={{ textAlign: 'right' }}>总件数</th>
                  <th>包含物料</th>
                </tr>
              </thead>
              <tbody>
                {dateItems.map((di, idx) => (
                  <tr key={idx} style={idx % 2 === 0 ? { background: '#f9f9f9' } : undefined}>
                    <td><strong>{di.date}</strong></td>
                    <td style={{ textAlign: 'right' }}>{di.items.length}</td>
                    <td style={{ textAlign: 'right' }}>{di.items.reduce((s, it) => s + it.quantity, 0)}</td>
                    <td style={{ fontSize: 11, color: '#666' }}>
                      {di.items.map(it => `${it.name}×${it.quantity}`).join('、')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowImportPreview(false)}>取消</button>
            {overflowWarnings.length === 0 && (
            <button className="btn btn-primary" onClick={handleConfirmImport}>确认导入</button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
