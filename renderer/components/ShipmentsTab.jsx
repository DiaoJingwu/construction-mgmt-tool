import React, { useState, useEffect, useRef } from 'react';
import DataTable, { TruncatedText } from './DataTable';
import RecordDrawer from './RecordDrawer';
import DropZone from './DropZone';
import { IMAGE_EXTS } from '../hooks/useDropImport';
import RecordThumbnails from './RecordThumbnails';
import PendingImageGrid from './PendingImageGrid';
import ShipmentExpressModal from './ShipmentExpressModal';
import ImageViewer from './ImageViewer';
import { MARKER, getItemMarkerInfo, getMarkerGroupOrder } from '../utils/marker';
import { sumRecordValue, formatCurrency } from '../utils/recordAmounts';
import DeviceDetailCell from './DeviceDetailCell';
import { IconAlert, IconClose, IconInfo, IconSearch, IconTrash } from './Icons';
import Modal from './ui/Modal';
import Button from './ui/Button';
import Checkbox from './ui/Checkbox';
import ConfirmDialog from './ui/ConfirmDialog';

/** 保存后目标记录的高亮时长（毫秒）——够看清，又不至于一直挂着。 */
const FLASH_DURATION = 1800;

/** 明细摘要：最多列 3 项，超出用「...等 N 项」收尾（单元格内还会再截断一次）。 */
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
export default function ShipmentsTab({ contractId, items, onDataChange, readOnly = false }) {
  const [shipments, setShipments] = useState([]);
  const [shipmentItems, setShipmentItems] = useState({});
  const [attachmentsMap, setAttachments] = useState({});
  const [expressMap, setExpressMap] = useState({});
  // 详情抽屉：点单行打开（只读）
  const [drawerId, setDrawerId] = useState(null);
  // 列表勾选：驱动批量导出
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  // 回填快递单的目标发货单（操作列按钮直接用，不再依赖抽屉）
  const [expressTargetId, setExpressTargetId] = useState(null);
  // 新增/编辑弹窗里待上传的图片（保存后挂到这条记录上）
  // ⚠️ 附件（PDF / Word）上传入口已下线：发货 / 安装 / 外协三个模块只保留图片。
  const [pendingImages, setPendingImages] = useState([]);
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
  const [formDeliveryDate, setFormDeliveryDate] = useState('');
  const [formServiceEntryDate, setFormServiceEntryDate] = useState('');


  // Batch import state
  const [showImportPreview, setShowImportPreview] = useState(false);
  const [importPreview, setImportPreview] = useState(null);

  // 运单（快递单号）弹窗状态：null=关闭；{express} 为编辑态，{} 为新增态
  const [expressModal, setExpressModal] = useState(null);
  // 运单相关非阻塞提示（替代会冻结 <dialog> 焦点的 window.alert）：{ type: 'info' | 'danger', text: string } | null
  const [expressNotice, setExpressNotice] = useState(null);
  // 项目联系电话（查快递取其后四位）
  const [contactPhone, setContactPhone] = useState('');

  // 保存后需要滚动定位并短暂高亮的发货单 id
  // 初值取模块级备份 —— 重挂后仍知道要定位哪一条
  const [flashShipmentId, setFlashShipmentId] = useState(pendingFlashId);
  // 发货记录列表容器（保存后定位用）
  const listRef = useRef(null);

  // Image viewer state
  const [imageViewer, setImageViewer] = useState({ visible: false, images: [], startIndex: 0 });

  // 删除确认弹窗的目标（应用内确认弹窗，替代浏览器原生确认框）
  // kind: 'record' | 'attachment' | 'express'
  const [deleteTarget, setDeleteTarget] = useState(null);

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
  const drawerShipment = shipments.find((s) => s.id === drawerId) || null;
  const drawerItems = drawerShipment ? (shipmentItems[drawerShipment.id] || []) : [];
  const drawerAttachments = drawerShipment ? (attachmentsMap[drawerShipment.id] || []) : [];
  const drawerImages = drawerAttachments.filter((a) => a.file_type === 'image');
  // 这条记录的合计金额（与弹窗合计、列表金额列同一个取值函数）
  const drawerAmount = sumRecordValue(drawerShipment ? (shipmentItems[drawerShipment.id] || []) : []);
  const drawerExpresses = drawerShipment ? (expressMap[drawerShipment.id] || []) : [];

  const handleImageClick = (imageAttachments, startIndex) => {
    setImageViewer({
      visible: true,
      images: (imageAttachments || []).map(a => ({ path: a.file_path, name: a.original_name })),
      startIndex: startIndex || 0,
    });
  };

  // 弹窗里待上传图片的大图预览（点缩略图本体）
  const handlePendingImageClick = (images, startIndex) => {
    setImageViewer({
      visible: true,
      images: (images || []).map(f => ({ path: f.filePath, name: f.name })),
      startIndex: startIndex || 0,
    });
  };

  const loadData = async () => {
    const data = await window.api.db.query(
      'SELECT * FROM shipments WHERE contract_id = ? ORDER BY record_date DESC, created_at DESC',
      [contractId]
    );
    setShipments(data);

    const itemsMap = {};
    for (const s of data) {
      const rows = await window.api.db.query(
        `SELECT si.*, ci.name, ci.spec, ci.unit, ci.quantity as contract_qty, ci.unit_price,
                (SELECT SUM(si2.quantity) FROM shipment_items si2
                 JOIN shipments s2 ON si2.shipment_id = s2.id
                 WHERE s2.contract_id = s.contract_id AND si2.item_id = si.item_id) as cumulative,
                (SELECT SUM(ii2.quantity) FROM installation_items ii2
                 JOIN installations i2 ON ii2.installation_id = i2.id
                 WHERE i2.contract_id = s.contract_id AND ii2.item_id = si.item_id) as cumulative_installed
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

    // 运单（快递单号）：一条 SELECT 取回运单 + 关联货物明细，按 shipment_id 归组
    const expressRows = await window.api.db.query(
      `SELECT e.id, e.shipment_id, e.express_no, e.carrier, e.remark,
              ei.item_id, ei.quantity AS express_qty,
              ci.name, ci.spec
       FROM shipment_express e
       LEFT JOIN shipment_express_items ei ON ei.express_id = e.id
       LEFT JOIN contract_items ci ON ci.id = ei.item_id
       WHERE e.contract_id = ?
       ORDER BY e.id, ei.id`,
      [contractId]
    );
    const byShipment = {};
    for (const row of expressRows) {
      if (!byShipment[row.shipment_id]) {
        byShipment[row.shipment_id] = [];
      }
      const list = byShipment[row.shipment_id];
      let target = list.find(e => e.id === row.id);
      if (!target) {
        target = {
          id: row.id,
          express_no: row.express_no,
          carrier: row.carrier,
          remark: row.remark,
          items: [],
          goodsSummary: '',
        };
        list.push(target);
      }
      if (row.item_id != null) {
        target.items.push({
          item_id: row.item_id,
          quantity: row.express_qty,
          name: row.name,
          spec: row.spec,
        });
      }
    }
    for (const list of Object.values(byShipment)) {
      for (const ex of list) {
        ex.goodsSummary = ex.items
          .map(it => `${it.name} ×${it.quantity}`)
          .join('、');
      }
    }
    setExpressMap(byShipment);

    // 项目联系电话：查快递需要手机号后四位（取自项目基础信息）
    const contractRows = await window.api.db.query(
      'SELECT contact_phone FROM contracts WHERE id = ?',
      [contractId]
    );
    setContactPhone(contractRows[0]?.contact_phone || '');
  };

  useEffect(() => { loadData(); }, [contractId]);

  // info 类运单提示 5 秒后自动收起；danger 类保留至用户关闭或下次操作
  useEffect(() => {
    if (!expressNotice || expressNotice.type !== 'info') return;
    const timer = setTimeout(() => setExpressNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [expressNotice]);

  // 保存后把目标发货单滚动进视野并短暂高亮 —— 用户不必再手动滑回去找。
  // 滚动容器是 AppShell 的 .workspace（由 scrollRecordIntoView 定位）。
  useEffect(() => {
    if (!flashShipmentId) return;
    const root = listRef.current;
    const el = root ? root.querySelector(`[data-record-id="${flashShipmentId}"]`) : null;
    // 列表还没渲染出来（刚重挂 / 数据还在路上）→ 什么都不做，
    // 等 shipments 变化后这个 effect 会再跑一次。
    if (!el) return;
    scrollRecordIntoView(el);
    // 已定位过，模块级备份可以撤了（避免下次进来又闪一次）
    pendingFlashId = null;
    const timer = setTimeout(() => setFlashShipmentId(null), FLASH_DURATION);
    return () => clearTimeout(timer);
  }, [shipments, flashShipmentId]);

  const handleSave = async () => {
    if (!formDate) return;
    const validLines = formLines.filter(l => l.item_id && l.quantity > 0);
    if (validLines.length === 0) return;

    // Blocking validation: shipped qty must not exceed contract qty
    const uniqueItemIds = [...new Set(validLines.map(l => l.item_id))];
    const placeholders = uniqueItemIds.map(() => '?').join(',');
    const excludeClause = editingId ? 'AND s2.id != ?' : '';
    const params = editingId
      ? [contractId, ...uniqueItemIds, editingId]
      : [contractId, ...uniqueItemIds];

    const shippedMap = {};
    if (uniqueItemIds.length > 0) {
      const rows = await window.api.db.query(
        `SELECT si2.item_id, COALESCE(SUM(si2.quantity), 0) as total
         FROM shipment_items si2
         JOIN shipments s2 ON si2.shipment_id = s2.id
         WHERE s2.contract_id = ? AND si2.item_id IN (${placeholders})
         ${excludeClause}
         GROUP BY si2.item_id`,
        params
      );
      rows.forEach(r => { shippedMap[r.item_id] = r.total; });
    }

    const overflowItems = [];
    for (const line of validLines) {
      const alreadyShipped = shippedMap[line.item_id] || 0;
      const contractQty = items.find(it => it.id === line.item_id)?.quantity || 0;
      if (alreadyShipped + line.quantity > contractQty) {
        overflowItems.push({
          name: line.name,
          shipped: alreadyShipped,
          adding: line.quantity,
          contractQty,
          overflow: alreadyShipped + line.quantity - contractQty,
        });
      }
    }

    if (overflowItems.length > 0) {
      const msg = overflowItems.map(it =>
        `${it.name}：合同量 ${it.contractQty}，已发 ${it.shipped}，本次 ${it.adding}，超出 ${it.overflow}`
      ).join('\n');
      alert(`以下设备发货量超出合同量，请修改数量后重试：\n\n${msg}`);
      return; // BLOCK save
    }

    // 主表 + 明细在主进程同一事务内落库（替换明细不再有中间态）
    // ⚠️ header 不带 customerConfirmed —— 确认状态只由验收上传单驱动
    const header = {
      recordDate: formDate,
      remark: formRemark,
      deliveryDate: formDeliveryDate,
      serviceEntryDate: formServiceEntryDate,
    };
    const lines = validLines.map(l => ({ item_id: l.item_id, quantity: l.quantity }));

    // 保存后要定位到这条记录 —— 先记住它的 id（编辑时就是被编辑的那条）
    let targetShipmentId = null;
    if (editingId) {
      await window.api.shipment.update({ shipmentId: editingId, header, items: lines });
      targetShipmentId = editingId;
    } else {
      const created = await window.api.shipment.create({ contractId, header, items: lines });
      targetShipmentId = created && created.id ? created.id : null;
    }
    // 保存成功后，把弹窗里待上传的图片 / 附件挂到这条记录上
    if (targetShipmentId) {
      await uploadPendingFiles(targetShipmentId, pendingImages);
    }

    // 模块级先备份一份：父组件随后刷新会把本组件卸载重挂，组件 state 会丢
    pendingFlashId = targetShipmentId;

    setShowModal(false);
    resetForm();

    try {
      await Promise.all([loadData(), onDataChange?.()]);
    } catch (e) {
      alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
    }
    // 等列表刷新完再定位（否则新卡片还没渲染，滚不到）
    setFlashShipmentId(targetShipmentId);
  };

  const resetForm = () => {
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormRemark('');
    setFormLines([]);
    setEditingId(null);
    setFormDeliveryDate('');
    setFormServiceEntryDate('');
    setPendingImages([]);
  };

  const handleEdit = async (shipmentId) => {
    const shipment = shipments.find(s => s.id === shipmentId);
    if (!shipment) return;

    const sItems = shipmentItems[shipmentId] || [];

    // Pre-fill form state
    setFormDate(shipment.record_date);
    setFormRemark(shipment.remark || '');
    setFormDeliveryDate(shipment.delivery_date || '');
    setFormServiceEntryDate(shipment.service_entry_date || '');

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
          unit_price: contractItem.unit_price || 0,
          quantity: si.quantity,
        });
      }
    }

    setFormLines(lines);
    setEditingId(shipmentId);
    setDrawerId(null);
    setShowModal(true);
  };

  /** 删除发货记录（真正的删除动作）：二次确认由应用内确认弹窗完成。 */
  const handleDelete = async (shipmentId) => {
    const atts = await window.api.db.query(
      `SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?`,
      [shipmentId]
    );
    for (const att of atts) {
      await window.api.file.deleteFile(att.file_path);
      await window.api.attachment.remove({ id: att.id });
    }

    await window.api.shipment.remove({ shipmentId });

    setDrawerId(null);
    try {
      await Promise.all([loadData(), onDataChange?.()]);
    } catch (e) {
      alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
    }
  };

  /** 点「删除」→ 弹应用内确认弹窗（取消 / 关闭 / 遮罩 / Esc 一律不删）。 */
  const requestDeleteRecord = (shipmentId) => {
    setDeleteTarget({ kind: 'record', id: shipmentId });
  };

  /** 真正删掉一条已保存的图片：物理文件 + 附件行照旧真删。 */
  const doDeleteAttachment = async (attachment) => {
    try {
      await window.api.file.deleteFile(attachment.file_path);
    } catch {}

    await window.api.attachment.remove({ id: attachment.id });

    setAttachments(prev => ({
      ...prev,
      [attachment.source_id]: (prev[attachment.source_id] || []).filter(a => a.id !== attachment.id),
    }));
  };

  /**
   * 删掉一条**已保存的图片**附件（编辑弹窗「已有图片」区右上角那个叉叉）。
   *
   * ⚠️ **默认不做二次确认** —— 用户口径是「点图片右上角直接取消，不需要再去确认」。
   *    只有调用方显式传 confirm: true 时才走应用内确认弹窗。
   *    ⚠️ 整条记录删除、运单删除的确认弹窗与此无关，不要一起拿掉。
   */
  const handleDeleteAttachment = async (attachment, { confirm = false } = {}) => {
    if (!confirm) {
      await doDeleteAttachment(attachment);
      return;
    }
    setDeleteTarget({ kind: 'attachment', attachment });
  };


  /**
   * 把弹窗里待上传的图片挂到刚保存的记录上。
   * filePath 已经是 data/files 下的相对路径（file.importFiles 一次异步完成
   * 「授权 + 复制」），这里直接建附件记录，不再走 file.saveFile 二次复制。
   * ⚠️ 只挂图片：附件（PDF / Word）上传入口已下线。
   */
  const uploadPendingFiles = async (shipmentId, images) => {
    const pending = (images || []).map((f) => ({ ...f, fileType: 'image' }));
    for (const file of pending) {
      try {
        await window.api.attachment.create({
          sourceType: 'shipment',
          sourceId: shipmentId,
          fileType: file.fileType,
          filePath: file.filePath,
          originalName: file.name,
        });
      } catch (e) {
        alert('上传 ' + file.name + ' 失败: ' + (e.message || e));
      }
    }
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
      unit_price: item.unit_price,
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
    const shipmentIds = Array.from(selectedIds);
    if (shipmentIds.length === 0) return;
    try {
      const result = await window.api.word.generateConfirmation({ contractId, shipmentIds });
      if (result) await window.api.shell.openPath(result);
    } catch (e) {
      alert('导出到货确认单失败: ' + (e.message || e));
    }
  };

  // --- 运单（快递单号）相关 ---

  /** 当前详情弹窗对应的发货单 id（运单操作都作用在它上面）。 */
  const expressTargetShipmentId = expressTargetId;

  /** 其他运单已占用的数量：{ [item_id]: 已占用数量 }，用于填「本单号数量」默认值。 */
  const getUsedQty = (shipmentId, excludeExpressId) => {
    const used = {};
    for (const ex of (expressMap[shipmentId] || [])) {
      if (excludeExpressId && ex.id === excludeExpressId) continue;
      for (const link of ex.items) {
        used[link.item_id] = (used[link.item_id] || 0) + (Number(link.quantity) || 0);
      }
    }
    return used;
  };

  /** 项目联系电话的后四位（查快递用）。 */
  const getPhoneTail = () => {
    const digits = String(contactPhone || '').replace(/\D/g, '');
    return digits.length >= 4 ? digits.slice(-4) : '';
  };

  const handleSaveExpress = async (payload) => {
    setExpressNotice(null);
    const editing = expressModal && expressModal.express;
    if (editing) {
      await window.api.express.update({
        id: editing.id,
        expressNo: payload.expressNo,
        carrier: payload.carrier,
        remark: payload.remark,
        items: payload.items,
      });
    } else {
      const result = await window.api.express.create({
        contractId,
        shipmentId: expressTargetShipmentId,
        expressNo: payload.expressNo,
        carrier: payload.carrier,
        remark: payload.remark,
        items: payload.items,
      });
      if (result && result.merged) {
        setExpressNotice({ type: 'info', text: '该运单号已存在，已合并到原运单。' });
      }
    }
    setExpressModal(null);
    await loadData();
  };

  /** 删除运单（真正的删除动作）：二次确认由应用内确认弹窗完成。 */
  const handleRemoveExpress = async (ex) => {
    setExpressNotice(null);
    try {
      await window.api.express.remove({ id: ex.id });
      await loadData();
    } catch (e) {
      setExpressNotice({ type: 'danger', text: '删除运单失败: ' + (e.message || e) });
    }
  };

  /** 点「删除运单」→ 弹应用内确认弹窗（取消 / 关闭 / 遮罩 / Esc 一律不删）。 */
  const requestDeleteExpress = (ex) => {
    setDeleteTarget({ kind: 'express', express: ex });
  };

  const handleTrackExpress = async (ex) => {
    setExpressNotice(null);
    try {
      const res = await window.api.express.openTracking({ id: ex.id });
      if (res && res.phoneTail) {
        setExpressNotice({
          type: 'info',
          text: `已打开快递查询页，手机号后四位 ${res.phoneTail} 已复制到剪贴板，请在查询页粘贴。`,
        });
      }
    } catch (e) {
      setExpressNotice({ type: 'danger', text: '打开快递查询页失败: ' + (e.message || e) });
    }
  };

  /** 渲染运单非阻塞提示条（主视图 / 详情抽屉 / 编辑弹窗共用）。 */
  const renderExpressNotice = () => {
    if (!expressNotice) return null;
    const isDanger = expressNotice.type === 'danger';
    return (
      <div
        className={`alert-block alert-block-dismissible ${isDanger ? 'alert-block-danger' : 'alert-block-info'}`}
        role={isDanger ? 'alert' : 'status'}
      >
        <span className="alert-block-text">{expressNotice.text}</span>
        <button
          type="button"
          className="alert-block-close"
          aria-label="关闭提示"
          onClick={() => setExpressNotice(null)}
        >
          <IconClose size={14} />
        </button>
      </div>
    );
  };

  // --- Batch import functions ---

  // Sort items same as report: by is_supplement, sort_order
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
    // Build template: 7 fixed ref cols + 2 placeholder date cols
    const header = ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', 'YYYY-__-__', 'YYYY-__-__'];
    const rows = [header];
    for (let i = 0; i < sorted.length; i++) {
      const item = sorted[i];
      const name = getItemMarkerInfo(item.is_supplement).prefix + item.name;
      rows.push([
        i + 1,
        name,
        item.spec || '',
        item.unit || '',
        item.quantity,
        item.unit_price,
        item.total_price,
        '', // placeholder for date col 1
        '', // placeholder for date col 2
      ]);
    }

    const [contractRow] = await window.api.db.query(
      'SELECT name FROM contracts WHERE id = ?', [contractId]
    );
    const defaultName = (contractRow?.name || '未命名合同') + '-发货导入模板.xlsx';
    const result = await window.api.excel.generateWorkbook({
      sheets: [{ name: '发货导入', rows }],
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

    // Parse header row: find date columns (col index >= 7, match date pattern or Excel serial)
    const headerRow = rows[0];
    const dateCols = [];
    const excelEpochMs = Date.UTC(1899, 11, 30); // Excel 日期纪元 UTC 毫秒数 (1899-12-30)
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
        normalized = d.toISOString().slice(0, 10); // YYYY-MM-DD
      }

      if (normalized) {
        dateCols.push({ colIndex: c, date: normalized });
      }
    }

    if (dateCols.length === 0) {
      alert('未在表头中找到日期列，请确认模板格式（日期列标题需为 YYYY-MM-DD 或 YYYY/MM/DD 格式）');
      return;
    }

    // Parse data rows: match by row index to sorted items
    const sorted = getSortedItems();
    const warnings = [];

    // Build per-date item lists
    const dateItems = dateCols.map(dc => ({ date: dc.date, items: [] }));

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const itemIndex = r - 1; // 0-based into sorted items
      if (itemIndex >= sorted.length) break; // more rows than items, ignore extras

      const item = sorted[itemIndex];

      // Validate name+spec match
      const expectedName = getItemMarkerInfo(item.is_supplement).prefix + item.name;
      const rowName = String(row[1] || '').trim();
      const rowSpec = String(row[3] || '').trim();
      if (rowName && rowName !== expectedName) {
        warnings.push({ row: r + 1, itemName: expectedName, rowName, type: 'name_mismatch' });
      }

      // Extract quantities for each date column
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

    // Calculate overflow warnings: cumulative shipped + import > contract_qty
    const shippedMap = {};
    (await window.api.db.query(
      `SELECT si.item_id, SUM(si.quantity) as total FROM shipment_items si
       JOIN shipments s ON si.shipment_id = s.id WHERE s.contract_id = ? GROUP BY si.item_id`,
      [contractId]
    )).forEach(r => { shippedMap[r.item_id] = r.total; });

    // Calculate overflow warnings: use accumulated map across all dates
    const accumulatedMap = { ...shippedMap };
    for (const di of dateItems) {
      for (const diItem of di.items) {
        accumulatedMap[diItem.item_id] = (accumulatedMap[diItem.item_id] || 0) + diItem.quantity;
        if (accumulatedMap[diItem.item_id] > diItem.contract_qty) {
          warnings.push({
            date: di.date,
            itemName: diItem.name,
            shipped: shippedMap[diItem.item_id] || 0,
            importing: accumulatedMap[diItem.item_id] - (shippedMap[diItem.item_id] || 0),
            contractQty: diItem.contract_qty,
            accumulated: accumulatedMap[diItem.item_id],
            type: 'ship_overflow',
          });
        }
      }
    }

    // Filter out dates with zero items
    const filteredDateItems = dateItems.filter(di => di.items.length > 0);

    if (filteredDateItems.length === 0) {
      alert('未找到任何有效的发货数据（所有日期列的数量均为空或0）');
      return;
    }

    setImportPreview({ dateItems: filteredDateItems, warnings });
    setShowImportPreview(true);
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;

    // Build imports payload
    const imports = importPreview.dateItems.map(di => ({
      date: di.date,
      items: di.items.map(it => ({ item_id: it.item_id, quantity: it.quantity })),
    }));

    try {
      const result = await window.api.shipment.batchImport({ contractId, imports });
      setShowImportPreview(false);
      setImportPreview(null);
      alert(`成功导入 ${result.count} 条发货记录`);
      try {
        await Promise.all([loadData(), onDataChange?.()]);
      } catch (e) {
        alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
      }
    } catch (e) {
      alert('导入失败: ' + (e.message || e));
    }
  };

  if (shipments.length === 0 && !showModal && !showImportPreview) {
    return (
      <div>
        <div className="toolbar toolbar-sticky">
          <div className="toolbar-left">
            {!readOnly && <Button variant="primary" onClick={() => { resetForm(); setShowModal(true); }}>新增</Button>}
            <Button onClick={handleDownloadTemplate}>下载模板</Button>
            {!readOnly && <Button onClick={handleImportExcel}>导入</Button>}
          </div>
        </div>
        <div className="empty-state"><p>暂无发货记录</p></div>
      </div>
    );
  }

  /**
   * 发货记录列定义。
   * 宽度是百分比：可拖拽列合计 81%，剩下 19% 留给 DataTable 自动加的
   * 复选框列（4%，固定不可拖）与操作列（15%，固定不可拖）。
   * 备注列固定放在操作列前一格；附件列、数量列已下线。
   * 设备明细之后是「发货金额」列（口径见 utils/recordAmounts.js，与安装记录页同一套）。
   */
  const shipmentColumns = [
    {
      key: 'date',
      title: '日期',
      width: 9,
      render: (s) => <TruncatedText text={s.record_date} />,
    },
    {
      key: 'items',
      title: '设备明细',
      width: 22,
      render: (s) => <DeviceDetailCell rows={shipmentItems[s.id] || []} opposite="installed" />,
    },
    {
      key: 'shipment_value',
      title: '发货金额',
      width: 10,
      align: 'right',
      render: (s) => formatCurrency(sumRecordValue(shipmentItems[s.id] || [])),
    },
    {
      key: 'express',
      title: '运单',
      width: 13,
      render: (s) => {
        const list = expressMap[s.id] || [];
        // 只显示运单号本身（不再拼「X 个运单 ·」前缀）
        const text = list.length > 0
          ? list.map((e) => e.express_no).join(' / ')
          : '未回填快递单号';
        return <TruncatedText text={text} className={list.length ? '' : 'cell-muted'} />;
      },
    },
    {
      key: 'images',
      title: '图片',
      width: 8,
      render: (s) => (
        <RecordThumbnails
          images={(attachmentsMap[s.id] || []).filter((a) => a.file_type === 'image')}
          onImageClick={handleImageClick}
        />
      ),
    },
    {
      key: 'status',
      title: '状态',
      width: 6,
      render: (s) => (s.customer_confirmed
        ? <span className="tag tag-green">已确认</span>
        : <span className="tag tag-yellow">待确认</span>),
    },
    {
      key: 'remark',
      title: '备注',
      width: 13,
      render: (s) => <TruncatedText text={s.remark} />,
    },
    {
      key: 'ops',
      title: '操作',
      width: 15,
      resizable: false,
      render: (s) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          {!readOnly && <Button size="sm" onClick={() => handleEdit(s.id)}>编辑</Button>}
          {!readOnly && <Button size="sm" variant="danger" onClick={() => requestDeleteRecord(s.id)}>删除</Button>}
          {!readOnly && (
            <Button size="sm" onClick={() => { setExpressTargetId(s.id); setExpressModal({ express: null }); }}>
              回填快递单
            </Button>
          )}
          <button className="btn btn-sm" onClick={() => handleExportRequisition(s.id)}>请购单</button>
        </div>
      ),
    },
  ];

  // 「发货验收上传」是独立模块（?tab=shipment-accept），这里只看全部发货记录。
  return (
    <div ref={listRef}>
      <div className="toolbar toolbar-sticky">
        <div className="toolbar-left">
          {!readOnly && <Button variant="primary" onClick={() => { resetForm(); setShowModal(true); }}>新增</Button>}
          <Button onClick={handleExportConfirmation} disabled={selectedIds.size === 0}>
            导出到货确认单
          </Button>
          <Button onClick={handleDownloadTemplate}>下载模板</Button>
          {!readOnly && <Button onClick={handleImportExcel}>导入</Button>}
        </div>
      </div>

      {/* 当抽屉或含运单区的编辑弹窗未打开时，在主视图工具栏下方展示运单非阻塞提示 */}
      {!drawerShipment && !(showModal && editingId && (expressMap[editingId] || []).length > 0) && renderExpressNotice()}


      {/* 记录列表：通用表格（可拖拽列宽 / 复选框勾选）· 每行一条记录 */}
      <DataTable
        tableId="shipments"
        columns={shipmentColumns}
        rows={shipments}
        rowKey="id"
        selectable
        selection={selection}
        onRowClick={(s) => setDrawerId(s.id)}
        rowClassName={(s) => (s.id === flashShipmentId ? 'row-flash' : undefined)}
        testId="shipment-table"
      />

      {showModal && renderModal()}
      {showSelectItems && renderItemSelector()}
      {showImportPreview && renderImportPreviewModal()}

      {/* 删除确认弹窗：记录 / 已保存图片 / 运单 共用一套（取消 / 关闭 / 遮罩 / Esc 都只是取消） */}
      {deleteTarget && (
        <ConfirmDialog
          open
          title={deleteTarget.kind === 'express' ? '删除运单' : deleteTarget.kind === 'attachment' ? '删除图片' : '删除发货记录'}
          message={
            deleteTarget.kind === 'express'
              ? <>确定删除 <strong>运单 {deleteTarget.express.express_no}</strong> 吗？</>
              : deleteTarget.kind === 'attachment'
                ? <>确定删除 <strong>{deleteTarget.attachment.original_name}</strong> 吗？</>
                : <>确定删除 <strong>此发货记录</strong> 吗？</>
          }
          detail={
            deleteTarget.kind === 'record'
              ? '所有附件（PDF 和图片）将一并删除，此操作不可恢复。'
              : '文件会一并从本地数据目录删除，此操作不可恢复。'
          }
          confirmText="确认删除"
          onConfirm={() => {
            const target = deleteTarget;
            setDeleteTarget(null);
            if (target.kind === 'record') handleDelete(target.id);
            else if (target.kind === 'attachment') doDeleteAttachment(target.attachment);
            else handleRemoveExpress(target.express);
          }}
          onClose={() => setDeleteTarget(null)}
        />
      )}


      {drawerShipment && (
        <RecordDrawer
          open
          title="发货详情"
          onClose={() => setDrawerId(null)}
        >
          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">基本信息</h4>
            <table className="detail-table">
              <tbody>
                <tr><td>发货日期</td><td>{drawerShipment.record_date}</td></tr>
                <tr><td>到货日期</td><td>{drawerShipment.delivery_date || '-'}</td></tr>
                <tr><td>进场日期</td><td>{drawerShipment.service_entry_date || '-'}</td></tr>
                <tr><td>备注</td><td>{drawerShipment.remark || '-'}</td></tr>
                <tr><td>合计金额</td><td>{formatCurrency(drawerAmount)}</td></tr>
                <tr>
                  <td>确认状态</td>
                  <td>{drawerShipment.customer_confirmed ? '已确认' : '待确认'}</td>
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
                  <th style={{ textAlign: 'right' }}>合同量</th>
                  <th style={{ textAlign: 'right' }}>累计已发</th>
                  <th style={{ textAlign: 'right' }}>本次</th>
                </tr>
              </thead>
              <tbody>
                {drawerItems.map((it) => (
                  <tr key={it.id}>
                    <td className="cell-ellipsis" title={it.name}>{it.name}</td>
                    <td className="cell-muted cell-ellipsis" title={it.spec || ''}>{it.spec || ''}</td>
                    <td className="col-right num">{it.contract_qty ?? '-'}</td>
                    <td className="col-right num">{it.cumulative ?? '-'}</td>
                    <td className="col-right num cell-strong">{it.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">快递与物流 ({drawerExpresses.length} 个运单)</h4>
            {renderExpressNotice()}
            {drawerExpresses.length > 0 ? (
              <div className="express-row-list">
                {drawerExpresses.map((ex) => (
                  <div className="express-row" key={ex.id}>
                    <span className="express-no">{ex.express_no}</span>
                    {ex.carrier
                      ? <span className="tag tag-blue">{ex.carrier}</span>
                      : <span className="tag tag-gray">自动识别</span>}
                    <span className="express-goods" title={ex.goodsSummary}>
                      {ex.goodsSummary || '未关联货物'}
                    </span>
                    <Button
                      size="sm"
                      onClick={() => handleTrackExpress(ex)}
                      title="用系统浏览器打开快递查询页"
                    >
                      查物流
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="cell-muted">未回填快递单号</div>
            )}
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">图片</h4>
            <RecordThumbnails images={drawerImages} onImageClick={handleImageClick} max={6} />
          </section>

        </RecordDrawer>
      )}

      {expressModal !== null && (
        <ShipmentExpressModal
          express={expressModal.express}
          items={shipmentItems[expressTargetShipmentId] || []}
          usedQty={getUsedQty(expressTargetShipmentId, expressModal.express?.id)}
          phoneTail={getPhoneTail()}
          onClose={() => setExpressModal(null)}
          onSave={handleSaveExpress}
        />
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
        title={editingId ? '编辑发货' : '发货录入'}
        onClose={() => setShowModal(false)}
        footer={
            <div className="form-actions">
            <Button onClick={() => setShowModal(false)}>取消</Button>
            <Button variant="primary" onClick={handleSave} disabled={!formDate || formLines.filter(l => l.item_id && l.quantity > 0).length === 0}>
              保存
            </Button>
            </div>
        }
      >

          <div className="form-row">
            <div className="form-group">
              <label>发货日期 *</label>
              <input type="date" value={formDate} onChange={e => setFormDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label>备注</label>
              <input value={formRemark} onChange={e => setFormRemark(e.target.value)} placeholder="可选" />
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>设备材料到货日期</label>
              <input type="date" value={formDeliveryDate}
                onChange={e => setFormDeliveryDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label>施工服务进场日期</label>
              <input type="date" value={formServiceEntryDate}
                onChange={e => setFormServiceEntryDate(e.target.value)} />
            </div>
          </div>
          <div className="picker-inline-actions">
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
                    <th style={{ textAlign: 'right' }}>合同量</th>
                    <th style={{ textAlign: 'right' }}>已发货</th>
                    <th style={{ textAlign: 'right' }}>本次数量</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {formLines.filter(l => l.item_id).map((line, i) => {
                    const exceed = (line.shipped || 0) + (line.quantity || 0) > (line.contract_qty || 0);
                    return (
                    <tr key={line.item_id} style={getItemMarkerInfo(line.is_supplement || 0).bgColor ? { background: getItemMarkerInfo(line.is_supplement || 0).bgColor } : undefined}>
                      <td>
                        {getItemMarkerInfo(line.is_supplement || 0).prefix && <span style={{ color: getItemMarkerInfo(line.is_supplement || 0).textColor }}>{getItemMarkerInfo(line.is_supplement || 0).prefix}</span>}
                        {line.name}
                      </td>
                      <td style={{ color: 'var(--color-text-muted)' }}>{line.spec}</td>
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
                        {exceed && <span style={{ color: '#c62828', marginLeft: 4 }}>超出</span>}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label="移除该行"
                          onClick={() => setFormLines(prev => prev.filter((_, idx) => idx !== i))}
                        >
                          <IconTrash size={14} />
                        </button>
                      </td>
                    </tr>
                  );})}
                </tbody>
              </table>
              <div className="record-amount-total">
                合计金额：<strong>{formatCurrency(sumRecordValue(formLines.filter((l) => l.item_id)))}</strong>
              </div>
            </div>
          )}


          {/* 上传入口：新增/编辑弹窗是唯一的图片上传入口（抽屉只读）
              ⚠️ 附件（PDF / Word）上传入口已下线 —— 发货 / 安装 / 外协只保留图片。 */}
          <div className="form-group">
            <label>现场图片</label>
            <DropZone
              testId="shipment-image-drop-zone"
              label="拖拽图片到此处或点击上传"
              accept={IMAGE_EXTS}
              acceptLabel="图片文件"
              invalidLabel="图片文件"
              pickType="image"
              onFiles={(files) => setPendingImages((prev) => [...prev, ...files])}
              onError={(msg) => alert(msg)}
            />
            {/* 拖进来的图片直接以缩略图方块显示：右上角小叉一点即移除（无二次确认），
                点缩略图本体放大预览 */}
            <PendingImageGrid
              images={pendingImages}
              onRemove={(idx) => setPendingImages((prev) => prev.filter((_, i) => i !== idx))}
              onPreview={handlePendingImageClick}
            />
          </div>

              {/* 已有图片：只列图片。附件区已下线，但库里的历史附件数据仍保留不动。 */}
          {editingId && (attachmentsMap[editingId] || []).some((att) => att.file_type === 'image') && (
            <div className="form-group">
              <label>已有图片</label>
              <PendingImageGrid
                images={(attachmentsMap[editingId] || [])
                  .filter((att) => att.file_type === 'image')
                  .map((att) => ({ filePath: att.file_path, name: att.original_name }))}
                onRemove={(idx) => {
                  const images = (attachmentsMap[editingId] || []).filter((att) => att.file_type === 'image');
                  handleDeleteAttachment(images[idx]);
                }}
                onPreview={(imgs, idx) => handleImageClick(
                  imgs.map((f) => ({ file_path: f.filePath, original_name: f.name })),
                  idx
                )}
              />
            </div>
          )}

          {editingId && (expressMap[editingId] || []).length > 0 && (
            <div className="form-group">
              <label>运单（快递单号）</label>
              {renderExpressNotice()}
              {/* 运单行：复用抽屉同一套 express-row 结构（单号 | 公司 | 货物 | 操作），
                  一张运单一行、三个按钮横排，不再竖排 */}
              <div className="express-row-list">
                {(expressMap[editingId] || []).map((ex) => (
                  <div key={ex.id} className="express-row">
                    <span className="express-no" title={ex.express_no}>{ex.express_no}</span>
                    {ex.carrier
                      ? <span className="tag tag-blue">{ex.carrier}</span>
                      : <span className="tag tag-gray">自动识别</span>}
                    <span className="express-goods" title={ex.goodsSummary || ''}>
                      {ex.goodsSummary || '未关联货物'}
                    </span>
                    <span className="express-actions">
                      <Button size="sm" onClick={() => { setExpressTargetId(editingId); setExpressModal({ express: ex }); }}>
                        编辑
                      </Button>
                      <Button size="sm" onClick={() => handleTrackExpress(ex)}>查物流</Button>
                      <Button size="sm" variant="danger" onClick={() => requestDeleteExpress(ex)}>删除</Button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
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
          contract_qty: a.contract_qty,
          shipped: a.shipped,
          unit_price: a.unit_price,
          quantity: 0,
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
        title="选择合同清单项"
        onClose={() => { setSelectedMap({}); setItemSearchTerm(''); setShowSelectItems(false); }}
        footer={
            <div className="form-actions">
            <Button variant="primary" onClick={handleConfirm}>确认</Button>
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
                  <th style={{ textAlign: 'right' }}>合同量</th>
                  <th style={{ textAlign: 'right' }}>已发货</th>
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
                    <td style={{ textAlign: 'right' }}>{item.contract_qty}</td>
                    <td style={{ textAlign: 'right' }}>{item.shipped}</td>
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
    const overflowWarnings = warnings.filter(w => w.type === 'ship_overflow');
    const nameWarnings = warnings.filter(w => w.type === 'name_mismatch');

    return (
      <Modal
        variant="picker"
        size="md"
        title="预览导入数据 — 发货记录"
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
              将创建 <strong>{dateItems.length}</strong> 条发货记录，共 <strong>{totalItems}</strong> 项物料、<strong>{totalQty}</strong> 件
            </div>

            {overflowWarnings.length > 0 && (
              <div className="alert-block alert-block-danger">
                <div className="alert-block-title">
                  <span className="icon icon-sm"><IconAlert /></span>
                  超合同量（以下记录将被拒绝导入）：
                </div>
                {overflowWarnings.map((w, i) => (
                  <div key={i} style={{ marginBottom: 2 }}>
                    {w.date} — <strong>{w.itemName}</strong>：已发 {w.shipped}，本次导入 {w.importing}，
                    合同量 {w.contractQty}，超出 {w.accumulated - w.contractQty}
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