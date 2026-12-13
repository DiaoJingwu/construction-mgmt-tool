import React, { useState, useEffect, useRef } from 'react';
import DataTable, { TruncatedText } from './DataTable';
import RecordDrawer from './RecordDrawer';
import DropZone from './DropZone';
import { IMAGE_EXTS, DOCUMENT_EXTS } from '../hooks/useDropImport';
import RecordThumbnails from './RecordThumbnails';
import AttachmentCell, { useAttachmentSelection } from './RecordAttachments';
import ImageViewer from './ImageViewer';
import { MARKER, getItemMarkerInfo, getMarkerGroupOrder } from '../utils/marker';
import { sumRecordValue, formatCurrency } from '../utils/recordAmounts';
import DeviceDetailCell from './DeviceDetailCell';
import { IconAlert, IconClose, IconInfo, IconSearch } from './Icons';
import Modal from './ui/Modal';
import Button from './ui/Button';
import Checkbox from './ui/Checkbox';

/** 保存后目标记录的高亮时长（毫秒）——够看清，又不至于一直挂着。 */
const FLASH_DURATION = 1800;

/** 明细摘要：最多列 3 项，超出用「...等 N 项」收尾。 */
function formatDeviceLine(items, maxShow = 3) {
  if (!items || items.length === 0) return '暂无明细';
  const shown = items.slice(0, maxShow);
  const text = shown.map(it => `${it.name} ×${it.quantity}`).join('、');
  if (items.length > maxShow) {
    return `${text} ...等${items.length}项`;
  }
  return text;
}

/**
 * 待定位的记录 id —— 放在模块级而不是组件 state。
 *
 * 保存成功后父组件会重新加载数据，而 ContractDetail 的 loading 分支会把整页
 * （含本组件）卸载再重挂；组件 state 会跟着一起丢，"刚保存的那条"就定位不到了。
 * 模块级变量能跨这次重挂把定位目标带过去。
 */
let pendingFlashId = null;

/** 找到目标元素最近的纵向滚动容器（AppShell 的 .workspace）。 */
function findScrollContainer(el) {
  let node = el.parentElement;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY || style.overflow || '';
    if (/(auto|scroll|overlay)/.test(overflowY)) return node;
    node = node.parentElement;
  }
  return null;
}

/**
 * 把目标记录滚到滚动容器的可视区中部。
 *
 * ⚠️ 不用 el.scrollIntoView({ behavior: 'smooth' })：Electron 窗口未激活时
 * 平滑滚动动画不会执行（实测 scrollTop 纹丝不动），定位会失效。
 * 这里直接算出目标 scrollTop 再赋值 —— 行为确定，且目标落在视口中部，
 * 不会被吸顶工具栏压住；没有动画也天然符合「减动效」设置。
 */
function scrollRecordIntoView(el) {
  const container = findScrollContainer(el);
  if (!container) {
    // 找不到滚动容器（异常兜底）→ 退回浏览器原生行为
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
    return;
  }
  const cRect = container.getBoundingClientRect();
  const eRect = el.getBoundingClientRect();
  const offset = eRect.top - cRect.top;
  const target = container.scrollTop + offset - (container.clientHeight - eRect.height) / 2;
  const max = Math.max(0, container.scrollHeight - container.clientHeight);
  container.scrollTop = Math.max(0, Math.min(target, max));
}

export default function InstallationsTab({ contractId, items, onDataChange, readOnly = false }) {
  const [records, setRecords] = useState([]);
  const [recordItems, setRecordItems] = useState({});
  const [attachmentsMap, setAttachments] = useState({});
  // 详情抽屉：点单行打开（只读）
  const [drawerId, setDrawerId] = useState(null);
  // 列表勾选：驱动批量导出
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  // 新增/编辑弹窗里待上传的图片与附件（保存后挂到这条记录上）
  const [pendingImages, setPendingImages] = useState([]);
  const [pendingFiles, setPendingFiles] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [showSelectItems, setShowSelectItems] = useState(false);
  const [availableItems, setAvailableItems] = useState([]);
  const [selectedMap, setSelectedMap] = useState({});
  const [itemSearchTerm, setItemSearchTerm] = useState('');

  // Form state
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formRemark, setFormRemark] = useState('');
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

  // 多选附件（打包 zip 下载）的选择状态
  const attachmentSelection = useAttachmentSelection();

  // DataTable 用的勾选状态：列表勾选直接驱动批量导出
  const selection = {
    checked: selectedIds,
    toggle: (key, checked) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (checked) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    toggleAll: (keys) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const allOn = keys.length > 0 && keys.every((key) => next.has(key));
        keys.forEach((key) => {
          if (allOn) next.delete(key);
          else next.add(key);
        });
        return next;
      });
    },
  };

  // 抽屉取数（只读展示用）
  const drawerRecord = records.find((r) => r.id === drawerId) || null;
  const drawerItems = drawerRecord ? (recordItems[drawerRecord.id] || []) : [];
  const drawerAttachments = drawerRecord ? (attachmentsMap[drawerRecord.id] || []) : [];
  const drawerImages = drawerAttachments.filter((a) => a.file_type === 'image');
  // 这条记录的合计金额（与弹窗合计、列表金额列同一个取值函数）
  const drawerAmount = sumRecordValue(drawerRecord ? (recordItems[drawerRecord.id] || []) : []);


  // 保存后需要滚动定位并短暂高亮的安装记录 id
  // 初值取模块级备份 —— 父组件刷新导致本组件重挂后仍知道要定位哪一条
  const [flashRecordId, setFlashRecordId] = useState(pendingFlashId);
  // 安装记录列表容器（保存后定位用）
  const listRef = useRef(null);

  const handleImageClick = (imageAttachments, startIndex) => {
    setImageViewer({
      visible: true,
      images: (imageAttachments || []).map(a => ({ path: a.file_path, name: a.original_name })),
      startIndex: startIndex || 0,
    });
  };

  // 抽屉附件点击查看：图片复用大图预览，其余（PDF / Word）交给系统默认程序打开
  // （shell.openPath 走既有通道，主进程仍按 data 目录边界校验路径）
  const handlePreviewAttachment = (attachment) => {
    if (!attachment) return;
    if (attachment.file_type === 'image') {
      const index = Math.max(0, drawerImages.findIndex((a) => a.id === attachment.id));
      handleImageClick(drawerImages, index);
      return;
    }
    Promise.resolve(window.api.shell.openPath(attachment.file_path)).catch((e) => {
      alert('打开附件失败: ' + (e.message || e));
    });
  };

  // 多选附件打包成 zip 一次下载
  const handleDownloadZip = async () => {
    const entries = attachmentSelection.entries;
    if (entries.length === 0) return;
    try {
      const out = await window.api.file.downloadZip({ entries, defaultName: '附件打包.zip' });
      if (out) attachmentSelection.clear();
    } catch (e) {
      alert('批量下载失败: ' + (e.message || e));
    }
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
        `SELECT ii.*, ci.name, ci.spec, ci.unit, ci.unit_price,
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

  // 保存后把目标安装记录滚动进视野并短暂高亮 —— 用户不必再手动滑回去找。
  // 滚动容器是 AppShell 的 .workspace（由 scrollRecordIntoView 定位）。
  useEffect(() => {
    if (!flashRecordId) return;
    const root = listRef.current;
    const el = root ? root.querySelector(`[data-record-id="${flashRecordId}"]`) : null;
    // 列表还没渲染出来（刚重挂 / 数据还在路上）→ 等 shipments 变化后再跑一次
    if (!el) return;
    scrollRecordIntoView(el);
    // 已定位过，模块级备份可以撤了（避免下次进来又闪一次）
    pendingFlashId = null;
    const timer = setTimeout(() => setFlashRecordId(null), FLASH_DURATION);
    return () => clearTimeout(timer);
  }, [records, flashRecordId]);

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

    // 主表 + 明细在主进程同一事务内落库（替换明细不再有中间态）
    // ⚠️ header 不带 customerConfirmed —— 确认状态只由验收上传单驱动
    const header = {
      recordDate: formDate,
      remark: formRemark,
    };
    const lines = validLines.map(l => ({
      item_id: l.item_id,
      quantity: l.quantity,
      position: l.position || '',
    }));

    // 保存后要定位到这条记录 —— 先记住它的 id（编辑时就是被编辑的那条）
    let targetRecordId = null;
    if (editingId) {
      await window.api.installation.update({ recordId: editingId, header, items: lines });
      targetRecordId = editingId;
    } else {
      const created = await window.api.installation.create({ contractId, header, items: lines });
      targetRecordId = created && created.id ? created.id : null;
    }
    // 保存成功后，把弹窗里待上传的图片 / 附件挂到这条记录上
    if (targetRecordId) {
      await uploadPendingFiles(targetRecordId, pendingImages, pendingFiles);
    }

    // 模块级先备份一份：父组件随后刷新会把本组件卸载重挂，组件 state 会丢
    pendingFlashId = targetRecordId;

    setShowModal(false);
    resetForm();

    try {
      await Promise.all([loadData(), onDataChange?.()]);
    } catch (e) {
      alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
    }
    // 等列表刷新完再定位（否则新卡片还没渲染，滚不到）
    setFlashRecordId(targetRecordId);
  };

  const resetForm = () => {
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormRemark('');
    setFormLines([]);
    setEditingId(null);
    setPendingImages([]);
    setPendingFiles([]);
  };

  const handleEdit = async (recordId) => {
    const record = records.find(r => r.id === recordId);
    if (!record) return;

    const rItems = recordItems[recordId] || [];

    // Pre-fill form state
    setFormDate(record.record_date);
    setFormRemark(record.remark || '');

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
        unit_price: contractItem.unit_price || 0,
        quantity: ri.quantity,
        position: ri.remark || '',
        is_supplement: contractItem.is_supplement,
      });
    }

    setFormLines(lines);
    setEditingId(recordId);
    setDrawerId(null);
    setShowModal(true);
  };

  const handleDelete = async (recordId) => {
    if (!window.confirm('确定删除此安装记录？所有附件（PDF 和图片）将一并删除。')) return;

    const atts = await window.api.db.query(
      `SELECT * FROM attachments WHERE source_type = 'installation' AND source_id = ?`,
      [recordId]
    );
    for (const att of atts) {
      await window.api.file.deleteFile(att.file_path);
      await window.api.attachment.remove({ id: att.id });
    }

    await window.api.installation.remove({ recordId });

    setDrawerId(null);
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

    await window.api.attachment.remove({ id: attachment.id });

    setAttachments(prev => ({
      ...prev,
      [attachment.source_id]: (prev[attachment.source_id] || []).filter(a => a.id !== attachment.id),
    }));
  };

  const handleExportAcceptance = async () => {
    const installationIds = Array.from(selectedIds);
    if (installationIds.length === 0) return;
    try {
      const result = await window.api.word.generateAcceptance({
        contractId,
        installationIds,
      });
      if (result) await window.api.shell.openPath(result);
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


  /** 附件类型（与 attachments.file_type 枚举一致：image / pdf / word） */
  function guessFileType(name) {
    const ext = (name || '').split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) return 'image';
    if (ext === 'pdf') return 'pdf';
    return 'word';
  }

  /**
   * 把弹窗里待上传的文件挂到刚保存的记录上。
   * filePath 已经是 data/files 下的相对路径（file.importFiles 一次异步完成
   * 「授权 + 复制」），这里直接建附件记录，不再走 file.saveFile 二次复制。
   */
  const uploadPendingFiles = async (recordId, images, files) => {
    const pending = [
      ...images.map((f) => ({ ...f, fileType: 'image' })),
      ...files.map((f) => ({ ...f, fileType: guessFileType(f.name) })),
    ];
    for (const file of pending) {
      try {
        await window.api.attachment.create({
          sourceType: 'installation',
          sourceId: recordId,
          fileType: file.fileType,
          filePath: file.filePath,
          originalName: file.name,
        });
      } catch (e) {
        alert('上传 ' + file.name + ' 失败: ' + (e.message || e));
      }
    }
  };

  // 抽屉里的附件变化（当前只读，保留回调以便后续扩展）
  const handleAttachmentChanged = async (attachment) => {
    if (!attachment) return;
    const atts = await window.api.db.query(
      "SELECT * FROM attachments WHERE source_type = 'installation' AND source_id = ?",
      [attachment.source_id]
    );
    setAttachments(prev => ({ ...prev, [attachment.source_id]: atts }));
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
        unit_price: item.unit_price,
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
        <div className="toolbar toolbar-sticky">
          <div className="toolbar-left">
            {!readOnly && <Button variant="primary" onClick={() => { resetForm(); setShowModal(true); }}>记录安装</Button>}
            <Button onClick={handleDownloadTemplate}>📥 下载模板</Button>
            {!readOnly && <Button onClick={handleImportExcel}>📤 从Excel导入</Button>}
          </div>
        </div>
        <div className="empty-state"><p>暂无安装记录</p></div>
      </div>
    );
  }

  /**
   * 安装记录列定义。
   * 数量列与附件列均已下线；备注列固定放在操作列前一格。
   * 设备明细之后是「安装金额」列（口径见 utils/recordAmounts.js，与发货记录页同一套）。
   * 可拖拽列合计 80%，剩下 20% 留给复选框列（4%）与操作列（16%）。
   */
  const installationColumns = [
    {
      key: 'date',
      title: '日期',
      width: 9,
      render: (r) => <TruncatedText text={r.record_date} />,
    },
    {
      key: 'items',
      title: '设备明细',
      width: 26,
      render: (r) => <DeviceDetailCell rows={recordItems[r.id] || []} opposite="shipped" />,
    },
    {
      key: 'install_value',
      title: '安装金额',
      width: 10,
      align: 'right',
      render: (r) => formatCurrency(sumRecordValue(recordItems[r.id] || [])),
    },
    {
      key: 'images',
      title: '图片',
      width: 8,
      render: (r) => (
        <RecordThumbnails
          images={(attachmentsMap[r.id] || []).filter((a) => a.file_type === 'image')}
          onImageClick={handleImageClick}
        />
      ),
    },
    {
      key: 'status',
      title: '状态',
      width: 6,
      render: (r) => (r.customer_confirmed
        ? <span className="tag tag-green">已确认</span>
        : <span className="tag tag-yellow">待确认</span>),
    },
    {
      key: 'remark',
      title: '备注',
      width: 21,
      render: (r) => <TruncatedText text={r.remark} />,
    },
    {
      key: 'ops',
      title: '操作',
      width: 16,
      resizable: false,
      render: (r) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          {!readOnly && <Button size="sm" onClick={() => handleEdit(r.id)}>编辑</Button>}
          {!readOnly && <Button size="sm" variant="danger" onClick={() => handleDelete(r.id)}>删除</Button>}
        </div>
      ),
    },
  ];

  // 「安装验收上传」是独立模块（?tab=installation-accept），这里只看全部安装记录。
  return (
    <div ref={listRef}>
      <div className="toolbar toolbar-sticky">
        <div className="toolbar-left">
          {!readOnly && <Button variant="primary" onClick={() => { resetForm(); setShowModal(true); }}>记录安装</Button>}
          <Button onClick={handleExportAcceptance} disabled={selectedIds.size === 0}>
            📋 导出项目验收单
          </Button>
          <Button onClick={handleDownloadTemplate}>📥 下载模板</Button>
          {!readOnly && <Button onClick={handleImportExcel}>📤 从Excel导入</Button>}
        </div>
      </div>


      {/* 记录列表：通用表格（可拖拽列宽 / 复选框勾选）· 每行一条记录 */}
      <DataTable
        tableId="installations"
        columns={installationColumns}
        rows={records}
        rowKey="id"
        selectable
        selection={selection}
        onRowClick={(r) => { attachmentSelection.clear(); setDrawerId(r.id); }}
        rowClassName={(r) => (r.id === flashRecordId ? 'row-flash' : undefined)}
        testId="installation-table"
      />

      {showModal && renderModal()}
      {showSelectItems && renderItemSelector()}
      {showShipmentSelector && renderShipmentSelector()}
      {showImportPreview && renderImportPreviewModal()}


      {drawerRecord && (
        <RecordDrawer
          open
          title={
            '安装详情 · ' + drawerRecord.record_date +
            (drawerRecord.remark ? ' · ' + drawerRecord.remark : '')
          }
          onClose={() => setDrawerId(null)}
        >
          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">基本信息</h4>
            <table className="detail-table">
              <tbody>
                <tr><td>安装日期</td><td>{drawerRecord.record_date}</td></tr>
                <tr><td>备注</td><td>{drawerRecord.remark || '-'}</td></tr>
                <tr><td>合计金额</td><td className="col-right num">{formatCurrency(drawerAmount)}</td></tr>
                <tr>
                  <td>确认状态</td>
                  <td>{drawerRecord.customer_confirmed ? '已确认' : '待确认'}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">设备明细 ({drawerItems.length} 项)</h4>
            <table className="detail-table">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>设备</th>
                  <th>规格</th>
                  <th style={{ textAlign: 'right' }}>已发货</th>
                  <th style={{ textAlign: 'right' }}>累计已装</th>
                  <th style={{ textAlign: 'right' }}>本次</th>
                  <th>安装位置</th>
                </tr>
              </thead>
              <tbody>
                {drawerItems.map((it) => (
                  <tr key={it.id}>
                    <td className="cell-ellipsis" title={it.name}>{it.name}</td>
                    <td className="cell-muted cell-ellipsis" title={it.spec || ''}>{it.spec || ''}</td>
                    <td className="col-right num">{it.shipped_qty ?? '-'}</td>
                    <td className="col-right num">{it.cumulative_installed ?? '-'}</td>
                    <td className="col-right num cell-strong">{it.quantity}</td>
                    <td className="cell-muted cell-ellipsis" title={it.remark || ''}>{it.remark || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">图片</h4>
            <RecordThumbnails images={drawerImages} onImageClick={handleImageClick} max={6} />
          </section>

          <section className="record-drawer-section">
            <div className="record-drawer-section-head">
              <h4 className="record-drawer-section-title">附件</h4>
              <Button size="sm" disabled={attachmentSelection.count === 0} onClick={handleDownloadZip}>
                批量下载 ({attachmentSelection.count})
              </Button>
            </div>
            <AttachmentCell
              attachments={drawerAttachments}
              sourceType="installation"
              onPreview={handlePreviewAttachment}
              sourceId={drawerRecord.id}
              readOnly
              selection={attachmentSelection}
              onChanged={handleAttachmentChanged}
            />
          </section>
        </RecordDrawer>
      )}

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

  function renderModal() {
    return (
      <Modal
        variant="picker"
        size="lg"
        title={editingId ? '编辑安装' : '安装录入'}
        onClose={() => setShowModal(false)}
        footer={
            <div className="form-actions">
            <Button onClick={() => setShowModal(false)}>取消</Button>
            <Button variant="primary" onClick={handleSave} disabled={!formDate || formLines.filter(l => l.item_id && l.quantity > 0).length === 0}>
              {editingId ? '更新' : '保存'}
            </Button>
            </div>
        }
      >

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

          <div className="picker-inline-actions">
            {!editingId && (
              <Button size="sm" onClick={openShipmentSelector}>引用发货记录</Button>
            )}
            <Button size="sm" onClick={openSelectItems}>从合同清单选择</Button>
          </div>

          {formLines.filter(l => l.item_id).length > 0 && (
            <div className="modal-picker-list">
              <table>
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
                        <td style={{ color: 'var(--color-text-muted)' }}>{line.spec}</td>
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
                          {exceed && <span style={{ color: '#c62828', marginLeft: 4 }}>超出!</span>}
                        </td>
                        <td>
                          <input type="text" style={{ width: 80 }}
                            value={line.position || ''}
                            onChange={e => setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, position: e.target.value } : l))}
                            placeholder="安装位置" />
                        </td>
                        <td>
                          <Button size="sm" onClick={() => setFormLines(prev => prev.filter((_, idx) => idx !== i))}>✕</Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="record-amount-total">
                合计金额：<strong>{formatCurrency(sumRecordValue(formLines.filter((l) => l.item_id)))}</strong>
              </div>
            </div>
          )}


          {/* 上传入口：新增/编辑弹窗是唯一的图片与附件上传入口（抽屉只读） */}
          <div className="form-row">
            <div className="form-group">
              <label>现场图片</label>
              <DropZone
                testId="installation-image-drop-zone"
                label="拖拽图片到此处或点击上传"
                accept={IMAGE_EXTS}
                acceptLabel="图片文件"
                invalidLabel="图片文件"
                pickType="image"
                onFiles={(files) => setPendingImages((prev) => [...prev, ...files])}
                onError={(msg) => alert(msg)}
              />
              {pendingImages.length > 0 && (
                <ul className="pending-upload-list">
                  {pendingImages.map((f, i) => (
                    <li key={f.filePath + i}>
                      <span className="pending-upload-name">{f.name}</span>
                      <button
                        type="button"
                        className="pending-upload-remove"
                        aria-label={`移除图片 ${f.name}`}
                        title={`移除 ${f.name}`}
                        onClick={() => setPendingImages((prev) => prev.filter((_, idx) => idx !== i))}
                      >
                        <IconClose size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="form-group">
              <label>附件</label>
              <DropZone
                testId="installation-file-drop-zone"
                label="拖拽文件到此处或点击上传"
                accept={DOCUMENT_EXTS}
                acceptLabel="文档文件"
                invalidLabel="文档文件"
                pickType="document"
                onFiles={(files) => setPendingFiles((prev) => [...prev, ...files])}
                onError={(msg) => alert(msg)}
              />
              {pendingFiles.length > 0 && (
                <ul className="pending-upload-list">
                  {pendingFiles.map((f, i) => (
                    <li key={f.filePath + i}>
                      <span className="pending-upload-name">{f.name}</span>
                      <button
                        type="button"
                        className="pending-upload-remove"
                        aria-label={`移除附件 ${f.name}`}
                        title={`移除 ${f.name}`}
                        onClick={() => setPendingFiles((prev) => prev.filter((_, idx) => idx !== i))}
                      >
                        <IconClose size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {editingId && (attachmentsMap[editingId] || []).length > 0 && (
            <div className="form-group">
              <label>已有图片与附件</label>
              <div className="pending-upload-list">
                {(attachmentsMap[editingId] || []).map((att) => (
                  <div key={att.id} className="pending-upload-item">
                    <span>{att.original_name}</span>
                    <Button size="sm" variant="danger" onClick={() => handleDeleteAttachment(att)}>
                      移除
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
      </Modal>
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
      <Modal
        variant="picker"
        size="md"
        title="引用发货记录"
        onClose={() => { setSelectedShipmentIds({}); setShowShipmentSelector(false); }}
        footer={
            <div className="form-actions">
            <Button onClick={() => { setSelectedShipmentIds({}); setShowShipmentSelector(false); }}>取消</Button>
            <Button variant="primary" onClick={handleConfirmShipmentSelect} disabled={selectedCount === 0}>确定</Button>
            </div>
        }
      >
          {availableShipments.length > 0 ? (
            <div className="modal-picker-list">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 40, textAlign: 'center' }}>
                      <Checkbox checked={allSelected} indeterminate={someSelected && !allSelected} onChange={handleToggleAll} label="选择该行" />
                    </th>
                    <th>发货日期</th>
                    <th>备注</th>
                    <th style={{ textAlign: 'right' }}>货物项数</th>
                  </tr>
                </thead>
                <tbody>
                  {availableShipments.map(s => (
                    <tr key={s.id}>
                      <td style={{ textAlign: 'center' }}>
                        <Checkbox checked={!!selectedShipmentIds[s.id]} onChange={e => handleCheck(s.id, e.target.checked)} label="选择该行" />
                      </td>
                      <td>{s.record_date}</td>
                      <td>{s.remark || '-'}</td>
                      <td style={{ textAlign: 'right' }}>{s.item_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="picker-empty">暂无发货记录</p>
          )}
      </Modal>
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
          unit_price: a.unit_price,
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
      <Modal
        variant="picker"
        size="md"
        title="选择合同清单项（仅显示已发货设备）"
        onClose={() => { setSelectedMap({}); setItemSearchTerm(''); setShowSelectItems(false); }}
        footer={
            <div className="form-actions">
            <Button variant="primary" onClick={handleConfirm}>确定</Button>
            </div>
        }
      >
          <div className="picker-toolbar">
            <div className="modal-search">
              <span className="icon"><IconSearch /></span>
              <input
                type="text"
                placeholder="搜索设备名称或规格..."
                aria-label="搜索设备名称或规格"
                value={itemSearchTerm}
                onChange={e => setItemSearchTerm(e.target.value)}
              />
            </div>
            <span className="picker-toolbar-meta">共 {filteredItems.length} 项</span>
          </div>
          <div className="modal-picker-list">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 40, textAlign: 'center' }}>
                    <Checkbox checked={allSelected} indeterminate={someSelected && !allSelected} onChange={handleToggleAll} label="选择该行" />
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
                      <Checkbox checked={!!selectedMap[item.item_id]} onChange={e => handleCheck(item.item_id, e.target.checked)} label="选择该行" />
                    </td>
                    <td>
                      {marker.prefix && <span style={{ color: marker.textColor }}>{marker.prefix}</span>}
                      {item.name}
                    </td>
                    <td style={{ color: 'var(--color-text-muted)' }}>{item.spec}</td>
                    <td>{item.unit}</td>
                    <td style={{ textAlign: 'right' }}>{item.shipped}</td>
                    <td style={{ textAlign: 'right' }}>{item.installed}</td>
                  </tr>
                );
                })}
              </tbody>
            </table>
          </div>
      </Modal>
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
      <Modal
        variant="picker"
        size="md"
        title="预览导入数据 — 安装记录"
        onClose={() => setShowImportPreview(false)}
        footer={
            <div className="form-actions">
            <Button onClick={() => setShowImportPreview(false)}>取消</Button>
            {overflowWarnings.length === 0 && (
            <Button variant="primary" onClick={handleConfirmImport}>确认导入</Button>
            )}
            </div>
        }
      >

          <div className="modal-picker-notice">
            <div className="picker-notice-summary">
              将创建 <strong>{dateItems.length}</strong> 条安装记录，共 <strong>{totalItems}</strong> 项物料、<strong>{totalQty}</strong> 件
            </div>

            {overflowWarnings.length > 0 && (
              <div className="alert-block alert-block-danger">
                <div className="alert-block-title">
                  <span className="icon icon-sm"><IconAlert /></span>
                  超已发量（以下记录将被拒绝导入）：
                </div>
                {overflowWarnings.map((w, i) => (
                  <div key={i} style={{ marginBottom: 2 }}>
                    {w.date} — <strong>{w.itemName}</strong>：已装 {w.installed}，本次导入 {w.importing}，
                    已发量 {w.shipped}，超出 {w.accumulated - w.shipped}
                  </div>
                ))}
              </div>
            )}

            {nameWarnings.length > 0 && (
              <div className="alert-block alert-block-info">
                <div className="alert-block-title">
                  <span className="icon icon-sm"><IconInfo /></span>
                  物料名称不匹配（不阻塞导入）：
                </div>
                {nameWarnings.map((w, i) => (
                  <div key={i}>第 {w.row} 行：预期「{w.itemName}」，Excel 中为「{w.rowName}」</div>
                ))}
              </div>
            )}
          </div>

          <div className="modal-picker-list">
            <table className="picker-table-summary">
              <thead>
                <tr>
                  <th>日期</th>
                  <th style={{ textAlign: 'right' }}>物料数</th>
                  <th style={{ textAlign: 'right' }}>总件数</th>
                  <th>包含物料</th>
                </tr>
              </thead>
              <tbody>
                {dateItems.map((di, idx) => (
                  <tr key={idx}>
                    <td><strong>{di.date}</strong></td>
                    <td style={{ textAlign: 'right' }}>{di.items.length}</td>
                    <td style={{ textAlign: 'right' }}>{di.items.reduce((s, it) => s + it.quantity, 0)}</td>
                    <td style={{ color: 'var(--color-text-secondary)' }}>
                      {di.items.map(it => `${it.name}×${it.quantity}`).join('、')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

      </Modal>
    );
  }
}
