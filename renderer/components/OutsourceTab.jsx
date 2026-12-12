import React, { useState, useEffect, useRef } from 'react';
import OutsourceDetailModal from './OutsourceDetailModal';
import ImageViewer from './ImageViewer';
import { RecordTable, TruncatedText } from './RecordTable';
import RecordThumbnails from './RecordThumbnails';
import AttachmentCell, { AttachmentZipButton, useAttachmentSelection } from './RecordAttachments';
import Modal from './ui/Modal';
import Button from './ui/Button';
import Checkbox from './ui/Checkbox';
import SelectorControl from './ui/Selector';

/**
 * 外协记录表格的列定义（宽度百分比，合计 100%）。
 */
const OUTSOURCE_COLUMNS = [
  { key: 'date', title: '日期', width: '9%' },
  { key: 'outsourcer', title: '外协单位', width: '13%' },
  { key: 'items', title: '明细', width: '11%', align: 'right' },
  { key: 'amount', title: '金额', width: '11%', align: 'right' },
  { key: 'installation', title: '关联安装', width: '12%' },
  { key: 'remark', title: '备注', width: '15%' },
  { key: 'images', title: '图片', width: '9%' },
  { key: 'files', title: '附件', width: '12%' },
  { key: 'status', title: '状态', width: '8%' },
];

/** 保存后目标记录的高亮时长（毫秒）——够看清，又不至于一直挂着。 */
const FLASH_DURATION = 1800;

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

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

const CATEGORIES = ['设备安装费', '安装辅材费'];

function emptyLine() {
  return { category: '设备安装费', name: '', spec: '', unit: '', quantity: 0, unit_price: 0, total_price: 0, remark: '' };
}

export default function OutsourceTab({ contractId, onDataChange, readOnly = false }) {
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

  // 多选附件（打包 zip 下载）的选择状态
  const attachmentSelection = useAttachmentSelection();
  const [showBatchExportModal, setShowBatchExportModal] = useState(false);
  const [batchExportSelected, setBatchExportSelected] = useState({});

  // 保存后需要滚动定位并短暂高亮的外协单 id
  // 初值取模块级备份 —— 父组件刷新导致本组件重挂后仍知道要定位哪一条
  const [flashOrderId, setFlashOrderId] = useState(pendingFlashId);
  // 外协记录列表容器（保存后定位用）
  const listRef = useRef(null);

  const handleImageClick = (imageAttachments, startIndex) => {
    setImageViewer({
      visible: true,
      images: (imageAttachments || []).map(a => ({ path: a.file_path, name: a.original_name })),
      startIndex: startIndex || 0,
    });
  };

  // 行内上传附件成功后，把新附件挂到对应记录上
  const handleAttachmentAdded = (sourceId, attachment) => {
    setAttachments(prev => ({ ...prev, [sourceId]: [...(prev[sourceId] || []), attachment] }));
  };

  // 多选附件打包成 zip 一次下载
  const handleDownloadZip = async () => {
    const entries = attachmentSelection.entries;
    if (entries.length === 0) return;
    try {
      const out = await window.api.file.downloadZip({ entries, defaultName: '附件打包.zip' });
      if (out) attachmentSelection.clear();
    } catch (e) {
      alert('打包下载失败: ' + (e.message || e));
    }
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

  // 保存后把目标外协单滚动进视野并短暂高亮 —— 用户不必再手动滑回去找。
  // 滚动容器是 AppShell 的 .workspace（由 scrollRecordIntoView 定位）。
  useEffect(() => {
    if (!flashOrderId) return;
    const root = listRef.current;
    const el = root ? root.querySelector(`[data-record-id="${flashOrderId}"]`) : null;
    // 列表还没渲染出来（刚重挂 / 数据还在路上）→ 等 orders 变化后再跑一次
    if (!el) return;
    scrollRecordIntoView(el);
    // 已定位过，模块级备份可以撤了（避免下次进来又闪一次）
    pendingFlashId = null;
    const timer = setTimeout(() => setFlashOrderId(null), FLASH_DURATION);
    return () => clearTimeout(timer);
  }, [orders, flashOrderId]);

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

    // 主表 + 明细在主进程同一事务内落库（is_settled 由结算开关单独维护，此处不碰）
    const header = {
      outsourcer: formOutsourcer.trim(),
      orderDate: formDate,
      remark: formRemark,
      totalAmount,
      installationId: selectedInstallationId || null,
    };
    const lines = validLines.map(l => ({
      category: l.category,
      name: l.name,
      spec: l.spec || '',
      unit: l.unit || '',
      quantity: l.quantity,
      unit_price: l.unit_price,
      remark: l.remark || '',
    }));

    // 保存后要定位到这条记录 —— 先记住它的 id（编辑时就是被编辑的那条）
    let targetOrderId = null;
    if (editingId) {
      await window.api.outsource.update({ orderId: editingId, header, items: lines });
      targetOrderId = editingId;
    } else {
      const created = await window.api.outsource.create({ contractId, header, items: lines });
      targetOrderId = created && created.id ? created.id : null;
    }
    // 模块级先备份一份：父组件随后刷新会把本组件卸载重挂，组件 state 会丢
    pendingFlashId = targetOrderId;

    setShowModal(false);
    resetForm();

    try {
      await Promise.all([loadData(), onDataChange?.()]);
    } catch (e) {
      alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
    }
    // 等列表刷新完再定位（否则新卡片还没渲染，滚不到）
    setFlashOrderId(targetOrderId);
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
  const handleUploadImages = async (orderId, items) => {
    const newAttachments = [];
    for (const item of items) {
      try {
        // 文件已由主进程导入 data/files（file:importFiles，一次异步完成
        // 「授权 + 复制」），这里直接建附件记录，不再二次复制。
        const result = await window.api.attachment.create({
          sourceType: 'outsource',
          sourceId: orderId,
          fileType: item.fileType || 'image',
          filePath: item.filePath,
          originalName: item.name,
        });
        newAttachments.push({
          id: result.id,
          source_type: 'outsource',
          source_id: orderId,
          file_type: item.fileType || 'image',
          file_path: item.filePath,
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

    await window.api.attachment.remove({ id: attachment.id });

    setAttachments(prev => ({
      ...prev,
      [attachment.source_id]: (prev[attachment.source_id] || []).filter(a => a.id !== attachment.id),
    }));
  };

  const handleOpenFile = async (path) => {
    const err = await window.api.shell.openPath(path);
    if (err) alert('打开失败: ' + err);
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
      await window.api.attachment.remove({ id: att.id });
    }

    await window.api.outsource.remove({ orderId });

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
        <div className="toolbar toolbar-sticky">
          <div className="toolbar-left">
            {!readOnly && <Button variant="primary" onClick={() => { resetForm(); setShowModal(true); }}>记录外协</Button>}
          </div>
        </div>
        <div className="empty-state"><p>暂无外协记录</p></div>
      </div>
    );
  }

  // 「外协结算上传」是独立模块（?tab=outsource-accept），这里只看全部外协记录。
  return (
    <div ref={listRef}>
      <div className="toolbar toolbar-sticky">
        <div className="toolbar-left">
          {!readOnly && <Button variant="primary" onClick={() => { resetForm(); setShowModal(true); }}>记录外协</Button>}
        </div>
        <div className="toolbar-right">
          <Button onClick={() => { setBatchExportSelected({}); setShowBatchExportModal(true); }}
            style={{ marginRight: 8 }}>
            导出外协明细表
          </Button>
          <span style={{ fontSize: 13, color: 'var(--color-text-muted)', marginRight: 8 }}>
            外协总成本: <strong style={{ color: '#e65100' }}>{formatCurrency(orders.reduce((s, o) => s + o.total_amount, 0))}</strong>
          </span>
          <AttachmentZipButton count={attachmentSelection.count} onClick={handleDownloadZip} />
</div>
      </div>

      {/* 记录列表：表格（比例列宽）· 每行一条记录 · 长文本省略号截断 */}
      <RecordTable columns={OUTSOURCE_COLUMNS} testId="outsource-table">
        {orders.map(o => {
          const oItems = orderItems[o.id] || [];
          const atts = attachmentsMap[o.id] || [];
          const imageAtts = atts.filter(a => a.file_type === 'image');
          return (
            <tr
              key={o.id}
              data-record-id={o.id}
              className={o.id === flashOrderId ? 'row-flash' : undefined}
              onClick={() => setDetailId(o.id)}
              tabIndex={0}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setDetailId(o.id);
                }
              }}
            >
              <td><TruncatedText text={o.order_date} /></td>
              <td><TruncatedText text={o.outsourcer} className="cell-strong" /></td>
              <td className="col-right num">{oItems.length} 项</td>
              <td className="col-right num">¥{formatCurrency(o.total_amount)}</td>
              <td>
                <TruncatedText
                  text={o.installation_date || ''}
                  className={o.installation_date ? '' : 'cell-muted'}
                />
              </td>
              <td><TruncatedText text={o.remark} /></td>
              <td>
                <RecordThumbnails images={imageAtts} onImageClick={handleImageClick} />
              </td>
              <td>
                <AttachmentCell
                  attachments={atts}
                  sourceType="outsource"
                  sourceId={o.id}
                  readOnly={readOnly}
                  selection={attachmentSelection}
                  onChanged={(att) => handleAttachmentAdded(o.id, att)}
                />
              </td>
              <td>
                {o.is_settled
                  ? <span className="tag tag-green">已结算</span>
                  : <span className="tag tag-yellow">未结算</span>}
              </td>
            </tr>
          );
        })}
      </RecordTable>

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
            onDeleteAttachment={handleDeleteAttachment}
            onUploadImages={(items) => handleUploadImages(detailId, items)}
            onDeleteImage={handleDeleteAttachment}
            onOpenFile={handleOpenFile}
            onImageClick={handleImageClick}
            onExportItems={() => handleExportItems(detailId)}
            readOnly={readOnly}
          />
        );
      })()}
    </div>
  );

  function renderModal() {
    return (
      <Modal
        variant="picker"
        size="lg"
        title={editingId ? '编辑外协' : '外协录入'}
        onClose={() => setShowModal(false)}
        footer={
            <div className="form-actions">
            <Button onClick={() => setShowModal(false)}>取消</Button>
            <Button variant="primary" onClick={handleSave} disabled={!formDate || !formOutsourcer.trim() || formLines.filter(l => l.name.trim() && l.quantity > 0).length === 0}>
              {editingId ? '更新' : '保存'}
            </Button>
            </div>
        }
      >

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
            <div className="picker-inline-actions">
              <span style={{ color: selectedInstallationId ? 'var(--color-text-secondary)' : 'var(--color-text-muted)' }}>
                {selectedInstallationId ? selectedInstallationDate : '未选择'}
              </span>
              <Button size="sm" type="button" onClick={openInstallSelector}>
                选择安装记录
              </Button>
              {selectedInstallationId && (
                <Button size="sm" type="button" onClick={() => { setSelectedInstallationId(null); setSelectedInstallationDate(''); }}>
                  ✕
                </Button>
              )}
            </div>
          </div>

          <div className="picker-subhead">
            <h3 className="picker-subhead-title">费用明细</h3>
            <div className="picker-subhead-actions">
              <Button size="sm" onClick={handleDownloadTemplate}>下载模板</Button>
              {!readOnly && <Button size="sm" onClick={handleImportExcel}>从Excel导入</Button>}
            </div>
          </div>
          <div className="modal-picker-list">
            <table>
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
                      <SelectorControl
                        label="费用类别"
                        size="sm"
                        value={line.category}
                        options={CATEGORIES}
                        onChange={v => {
                          setFormLines(prev => prev.map((l, idx) => idx === i ? { ...l, category: v } : l));
                        }}
                      />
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
                      <Button size="sm" onClick={() => removeLine(i)}
                        disabled={formLines.length <= 1}>✕</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ fontWeight: 600, background: 'var(--color-warning-soft)' }}>
                  <td colSpan={4} style={{ textAlign: 'right' }}>合计</td>
                  <td style={{ textAlign: 'right', color: 'var(--color-accent-orange-text)' }}>{formatCurrency(totalAmount)}</td>
                  <td colSpan={4}></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="picker-inline-actions">
            <Button size="sm" onClick={addLine}>+ 添加一行</Button>
          </div>

      </Modal>
    );
  }

  function renderInstallSelector() {
    return (
      <Modal
        variant="picker"
        size="md"
        title="选择安装记录"
        onClose={() => setShowInstallSelector(false)}
        footer={
            <div className="form-actions">
            <Button onClick={() => setShowInstallSelector(false)}>取消</Button>
            </div>
        }
      >
          {availableInstallations.length === 0 ? (
            <p className="picker-empty">暂无可选的安装记录</p>
          ) : (
            <div className="modal-picker-list">
              <table>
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
                      <td style={{ color: 'var(--color-text-secondary)' }}>{inst.deviceSummary}</td>
                      <td>{inst.customer_confirmed ? <span className="tag tag-green">已确认</span> : <span className="tag tag-yellow">待确认</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Modal>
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
      <Modal
        variant="picker"
        size="lg"
        title="选择外协记录 — 导出外协明细表"
        onClose={() => setShowBatchExportModal(false)}
        footer={
            <div className="form-actions">
            <span className="form-actions-info">已选 {selectedCount} 条，共 {selectedTotalItems} 项外协明细</span>
            <Button onClick={() => setShowBatchExportModal(false)}>取消</Button>
            <Button variant="primary" onClick={handleBatchExport} disabled={selectedCount === 0}>
              导出明细表
            </Button>
            </div>
        }
      >

          <div className="modal-picker-list">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 40, textAlign: 'center' }}>
                    <Checkbox checked={allChecked} indeterminate={someChecked && !allChecked} onChange={() => {
                        const next = { ...batchExportSelected };
                        const target = !allChecked;
                        validOrders.forEach(o => { next[o.id] = target; });
                        setBatchExportSelected(next);
                      }} label="选择该行" />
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
                      <Checkbox checked={!!batchExportSelected[o.id]} disabled={o.effectiveCount === 0} onChange={e => setBatchExportSelected(prev => ({ ...prev, [o.id]: e.target.checked }))} label="选择该行" />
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
          </div>

      </Modal>
    );
  }
}
