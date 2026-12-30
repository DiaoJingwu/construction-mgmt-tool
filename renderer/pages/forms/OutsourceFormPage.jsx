/**
 * OutsourceFormPage —— 外协录入 / 编辑外协 整页表单（需求③ 2026-12-30）
 *
 * 从 OutsourceTab 的 795px 三段式弹窗整体迁移：校验逻辑、保存链路、service 调用一字不变，
 * 只换承载形态——页头（← 返回 + 取消/保存）→ 头部字段两行横排（单位放大镜 / 关联记录 chips）
 * → 费用明细 10 列网格吃满剩余整屏（表头吸顶、合计吸底；复选框36/行号32/类别100/
 * 数量·单价·金额 65 右对齐，名称/规格/单位/备注不设宽吸收剩余）。
 * 「现场图片」由独立两段 form-group 收进子标题行右侧展开条（条内含只读合并图 +
 * 编辑态历史手动图，批量下载走 file:downloadToDirectory）。
 * 单位 picker、关联记录选择器、解析 460px 小弹窗、覆盖确认 维持弹窗形态不变。
 *
 * 纯 props 组件（不碰路由）：contractId / recordId(null=新增) / readOnly / onExit / backLabel。
 * 保存成功 queueFlashId('outsource', id) 后 onExit()，列表重挂载时自动滚动定位并高亮。
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import FullPageFormShell from './FullPageFormShell';
import PendingImageGrid from '../../components/PendingImageGrid';
import ImageViewer from '../../components/ImageViewer';
import UnitPickerModal from '../../components/UnitPickerModal';
import Modal from '../../components/ui/Modal';
import Button from '../../components/ui/Button';
import SelectorControl from '../../components/ui/Selector';
import Checkbox from '../../components/ui/Checkbox';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { useNotice } from '../../components/Toast';
import { IconClose, IconSearch } from '../../components/Icons';
import { lineTotal, parseRowsToLines } from '../../utils/outsourceLines';
import { formatCurrency } from '../../utils/recordAmounts';
import { queueFlashId } from '../../hooks/useRecordFlash';
import { downloadImagesToDirectory } from '../../utils/batchDownload';

/**
 * 费用类别枚举。
 * ⚠️ 第三个值「其他费用」是外协粘贴填充加的 —— 主进程解析器
 *    src/main/services/outsourceTextParser.js 里有一份同名常量，取值必须一致。
 */
const CATEGORIES = ['设备安装费', '安装辅材费', '其他费用'];

function emptyLine() {
  // amount / flags 是外协粘贴填充带来的两个字段：手工新增的行为 0 / 空数组
  return { category: '设备安装费', name: '', spec: '', unit: '', quantity: 0, unit_price: 0, amount: 0, total_price: 0, remark: '', flags: [] };
}

export default function OutsourceFormPage({
  contractId,
  recordId = null,
  readOnly = false,
  onExit,
  backLabel = '返回外协记录',
}) {
  const editingId = recordId || null;

  // 表单状态（与原弹窗逐字段对应）
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formOutsourcer, setFormOutsourcer] = useState('');
  // v17 外协单位 = 单位库 picker（禁手输）：outsourcer = 名称快照，另存 unit_id + 联系人 / 电话快照
  const [formUnitId, setFormUnitId] = useState(null);
  const [formUnitContact, setFormUnitContact] = useState('');
  const [formUnitPhone, setFormUnitPhone] = useState('');
  const [showUnitPicker, setShowUnitPicker] = useState(false);
  const [formRemark, setFormRemark] = useState('');
  const [formLines, setFormLines] = useState([emptyLine()]);

  // 外协粘贴填充：只解析这段文字，结果写进下面的费用明细表（不落库）
  const [parsing, setParsing] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  // 行首复选框选中的行下标（驱动【批量删除】）
  const [selectedRows, setSelectedRows] = useState([]);

  // Excel 式网格：当前编辑中的单元格 { rowIndex, field }；null = 没有单元格在编辑
  const [activeCell, setActiveCell] = useState(null);
  // 进入编辑态时的原值快照（Esc 用它还原）
  const [editOrigin, setEditOrigin] = useState(null);

  // 关联记录（安装记录）选择器：一条外协单可关联**多条**
  // ⚠️ 表单里没有图片上传控件 —— 选中关联记录后自动把那些记录下面的图片拉过来
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [availableInstallations, setAvailableInstallations] = useState([]);
  const [linkPickerChecked, setLinkPickerChecked] = useState([]);
  const [linkedRecords, setLinkedRecords] = useState([]);
  const [linkedImages, setLinkedImages] = useState([]);
  // 编辑态：该外协单已保存的附件行（历史手动图片从这里拆出来，删图 = 真删物理文件 + 附件行）
  const [savedAttachments, setSavedAttachments] = useState([]);

  // 「现场图片」展开条开合（默认收起，点按钮 toggle .pageform-imgbar.open）
  const [imagesOpen, setImagesOpen] = useState(false);

  const [loading, setLoading] = useState(!!editingId);
  const [saving, setSaving] = useState(false);
  const [imageViewer, setImageViewer] = useState({ visible: false, images: [], startIndex: 0 });

  // 非阻塞悬浮提醒：顶部居中、3 秒自动淡出 —— 形态与实现见 components/Toast.jsx
  const [, setNotice] = useNotice();

  /**
   * 编辑态历史手动上传图片（展开条里可删）。
   *
   * ⚠️ 自动从关联记录复制过来的图片（文件名形如 files/outsource_<orderId>_<来源附件id>.jpg）
   *    不算「历史图片」—— 现场图片以关联记录本身的图为准，这里只留真正手动上传过的那些。
   */
  const legacySavedImages = (() => {
    if (!editingId) return [];
    const prefix = `files/outsource_${editingId}_`;
    return savedAttachments
      .filter((att) => att.file_type === 'image' && !att.file_path.startsWith(prefix))
      // ⚠️ 保留原始附件行（file_path / id）—— 删除动作要用它去删物理文件
      .map((att) => ({ ...att, filePath: att.file_path, name: att.original_name }));
  })();

  // 展开条按钮计数 + 批量下载目标：linkedImages + legacy 手动图总数
  const allSiteImages = [
    ...linkedImages,
    ...legacySavedImages.map((att) => ({ file_path: att.file_path, original_name: att.original_name })),
  ];

  // 未保存拦截基线：数据装载完成后记一次快照，内容变化即 dirty（同 ShipmentFormPage 口径）
  const baselineRef = useRef(null);

  const snapshotOf = useCallback(() => JSON.stringify({
    formDate, formOutsourcer, formUnitId, formUnitContact, formUnitPhone, formRemark,
    lines: formLines.map((l) => [l.category, l.name, l.spec, l.unit, l.quantity, l.unit_price, l.amount, l.remark]),
    linked: linkedRecords.map((r) => r.id),
    saved: savedAttachments.filter((a) => a.file_type === 'image').map((a) => a.id),
  }), [formDate, formOutsourcer, formUnitId, formUnitContact, formUnitPhone, formRemark, formLines, linkedRecords, savedAttachments]);

  useEffect(() => {
    // 加载完成后（含编辑回填）把当前快照立为基线；后续任何改动都会与它不同
    if (loading) return;
    if (baselineRef.current === null) {
      baselineRef.current = snapshotOf();
    }
  }, [loading, snapshotOf]);

  const dirty = baselineRef.current !== null && snapshotOf() !== baselineRef.current;

  const handleImageClick = (imageAttachments, startIndex) => {
    setImageViewer({
      visible: true,
      images: (imageAttachments || []).map((a) => ({ path: a.file_path, name: a.original_name })),
      startIndex: startIndex || 0,
    });
  };

  // 图片缩略图的大图预览（点缩略图本体；参数为 { filePath, name } 形态）
  const handlePendingImageClick = (images, startIndex) => {
    setImageViewer({
      visible: true,
      images: (images || []).map((f) => ({ path: f.filePath, name: f.name })),
      startIndex: startIndex || 0,
    });
  };

  // 现场图片批量下载：关联记录合并图 + 历史手动图一并直落所选目录（复用 file:downloadToDirectory）
  const handleBatchDownload = () => {
    downloadImagesToDirectory(
      [...linkedImages, ...legacySavedImages],
      (n) => setNotice({ type: 'info', text: `已下载 ${n} 张图片到所选文件夹` }),
      (e) => setNotice({ type: 'danger', text: '批量下载失败: ' + (e.message || e) })
    );
  };

  /** 删掉一条**已保存的历史图片**：物理文件 + 附件行照旧真删（原口径无二次确认）。 */
  const handleDeleteAttachment = async (attachment) => {
    try {
      await window.api.file.deleteFile(attachment.file_path);
    } catch {}
    await window.api.attachment.remove({ id: attachment.id });
    setSavedAttachments((prev) => prev.filter((a) => a.id !== attachment.id));
  };

  /**
   * 自动拉取关联记录下面的全部图片：按关联顺序合并，同一文件路径只留一份。
   * 图片直接读 data/files 下的相对路径（file:readFile 由主进程解析）。
   */
  const loadLinkedImages = async (records) => {
    const merged = [];
    const seen = new Set();
    for (const rec of records || []) {
      const imgs = await window.api.db.query(
        `SELECT file_path, original_name FROM attachments
         WHERE source_type = 'installation' AND source_id = ? AND file_type = 'image'
         ORDER BY id`,
        [rec.id]
      );
      for (const img of imgs) {
        if (seen.has(img.file_path)) continue;
        seen.add(img.file_path);
        merged.push({ filePath: img.file_path, name: img.original_name || '图片' });
      }
    }
    setLinkedImages(merged);
  };

  /** 取一批安装记录的设备明细摘要（关联记录 chips 显示）。 */
  const fetchRecordSummaries = async (ids) => {
    const out = {};
    for (const id of ids || []) {
      const items = await window.api.db.query(
        `SELECT ci.name, ii.quantity
         FROM installation_items ii
         JOIN contract_items ci ON ii.item_id = ci.id
         WHERE ii.installation_id = ?`,
        [id]
      );
      out[id] = items.map((it) => `${it.name} ×${it.quantity}`).join('、') || '无明细';
    }
    return out;
  };

  /**
   * 打开关联记录选择器：列出本项目**还没被其它外协单占用**的安装记录。
   * 编辑态要把本单自己已关联的记录也列出来（否则改不动）。
   */
  const openLinkPicker = async () => {
    const rows = await window.api.db.query(
      `SELECT i.id, i.record_date, i.customer_confirmed
       FROM installations i
       WHERE i.contract_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM outsource_orders o
           WHERE o.installation_id = i.id AND o.id != ?
         )
         AND NOT EXISTS (
           SELECT 1 FROM outsource_record_links l
           WHERE l.source_type = 'installation' AND l.source_id = i.id AND l.order_id != ?
         )
       ORDER BY i.record_date DESC, i.id DESC`,
      [contractId, editingId || 0, editingId || 0]
    );

    const withSummary = [];
    for (const inst of rows) {
      const items = await window.api.db.query(
        `SELECT ci.name, ii.quantity
         FROM installation_items ii
         JOIN contract_items ci ON ii.item_id = ci.id
         WHERE ii.installation_id = ?`,
        [inst.id]
      );
      const summary = items.map((it) => `${it.name} ×${it.quantity}`).join('、') || '无明细';
      const imgs = await window.api.db.query(
        `SELECT id FROM attachments
         WHERE source_type = 'installation' AND source_id = ? AND file_type = 'image'`,
        [inst.id]
      );
      withSummary.push({ ...inst, deviceSummary: summary, imageCount: imgs.length });
    }

    setAvailableInstallations(withSummary);
    // 选择器默认勾选当前已关联的记录
    setLinkPickerChecked(linkedRecords.map((r) => r.id));
    setShowLinkPicker(true);
  };

  /** 勾选 / 取消勾选一条候选记录。 */
  const toggleLink = (id) => {
    setLinkPickerChecked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  /**
   * 确认关联记录 → 写回表单状态，并自动把这些记录下面的图片拉过来。
   * 顺序 = 勾选顺序（决定图片的合并顺序）。
   */
  const handleConfirmLinks = async (ids) => {
    const picked = ids || [];
    const next = picked.map((id) => {
      const known = linkedRecords.find((r) => r.id === id);
      const cand = availableInstallations.find((r) => r.id === id);
      return known || cand || { id, record_date: '', deviceSummary: '' };
    });
    setLinkedRecords(next);
    setShowLinkPicker(false);
    await loadLinkedImages(next);
  };

  /** 取消关联一条记录 → 图片重新合并。 */
  const removeLinkedRecord = async (id) => {
    const next = linkedRecords.filter((r) => r.id !== id);
    setLinkedRecords(next);
    await loadLinkedImages(next);
  };

  // 编辑回填：外协单行 + 明细 + 关联记录（v15 兜底 installation_id）+ 附件图片（口径同原 handleEdit）
  useEffect(() => {
    if (!editingId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const [order] = await window.api.db.query(
          `SELECT o.*, i.record_date as installation_date
           FROM outsource_orders o
           LEFT JOIN installations i ON o.installation_id = i.id
           WHERE o.id = ?`,
          [editingId]
        );
        if (cancelled) return;
        if (!order) { setLoading(false); return; }
        const oItems = await window.api.db.query(
          'SELECT * FROM outsource_items WHERE order_id = ?',
          [editingId]
        );
        const atts = await window.api.db.query(
          `SELECT * FROM attachments WHERE source_type = 'outsource' AND source_id = ?`,
          [editingId]
        );

        // 关联记录：读 outsource_record_links（存量数据由 v15 迁移回填过 installation_id）
        const linkRows = await window.api.db.query(
          `SELECT l.source_id, i.record_date, i.customer_confirmed
           FROM outsource_record_links l
           JOIN installations i ON i.id = l.source_id
           WHERE l.order_id = ? AND l.source_type = 'installation'
           ORDER BY l.sort_order, l.id`,
          [editingId]
        );
        let recs = linkRows.map((r) => ({
          id: r.source_id,
          record_date: r.record_date,
          customer_confirmed: r.customer_confirmed,
          deviceSummary: '',
        }));
        if (recs.length === 0 && order.installation_id) {
          recs = [{
            id: order.installation_id,
            record_date: order.installation_date || '',
            customer_confirmed: 0,
            deviceSummary: '',
          }];
        }
        const summaries = await fetchRecordSummaries(recs.map((r) => r.id));
        recs = recs.map((r) => ({ ...r, deviceSummary: summaries[r.id] || '' }));
        if (cancelled) return;

        // 历史自由文本单（unit_id NULL）：头部按名称快照显示；picker 重选单位后回填 unitId 并覆盖三列快照
        setFormDate(order.order_date);
        setFormOutsourcer(order.outsourcer || '');
        setFormUnitId(order.unit_id ?? null);
        setFormUnitContact(order.unit_contact || '');
        setFormUnitPhone(order.unit_phone || '');
        setFormRemark(order.remark || '');
        const lines = oItems.map((it) => ({
          category: it.category || '设备安装费',
          name: it.name || '',
          spec: it.spec || '',
          unit: it.unit || '',
          quantity: it.quantity || 0,
          unit_price: it.unit_price || 0,
          remark: it.remark || '',
        }));
        setFormLines(lines.length > 0 ? lines : [emptyLine()]);
        setSavedAttachments(atts);
        setLinkedRecords(recs);
        await loadLinkedImages(recs);
        setLoading(false);
      } catch (e) {
        if (!cancelled) {
          setNotice({ type: 'danger', text: '加载外协记录失败: ' + (e.message || e) });
          setLoading(false);
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId, contractId]);

  // 明细合计：金额口径与明细表金额列一致（lineTotal），否则只有金额的行会被算成 0
  const totalAmount = formLines.reduce((s, l) => s + lineTotal(l), 0);

  const handleSave = async () => {
    if (!formDate || !formOutsourcer.trim() || saving) return;
    // 有名称、且「有数量」或「有金额」的行才算数
    // ⚠️ 既有口径是 quantity > 0（单价为 0 也照收），只**追加**「只有金额」的行，
    //    不能收紧成 lineTotal > 0 —— 那会把「数量>0、单价 0」的既有行悄悄丢掉。
    const validLines = formLines.filter((l) => l.name.trim() && ((Number(l.quantity) || 0) > 0 || lineTotal(l) > 0));
    if (validLines.length === 0) return;

    // 主表 + 明细在主进程同一事务内落库（is_settled 由结算开关单独维护，此处不碰）
    const header = {
      // 名称快照（picker 选定的单位名）+ unit_id + 联系人 / 电话快照（单位库以后改动不影响本单）
      outsourcer: formOutsourcer.trim(),
      unitId: formUnitId,
      unitContact: formUnitContact.trim(),
      unitPhone: formUnitPhone.trim(),
      orderDate: formDate,
      remark: formRemark,
      totalAmount,
      // 关联记录（可多条）：主进程写 outsource_record_links，
      // 并把关联记录下面的图片自动复制到这条外协单上
      installationId: linkedRecords.length ? linkedRecords[0].id : null,
      linkedRecordIds: linkedRecords.map((r) => r.id),
    };
    const lines = validLines.map((l) => ({
      category: l.category,
      name: l.name,
      spec: l.spec || '',
      unit: l.unit || '',
      quantity: l.quantity,
      unit_price: l.unit_price,
      // 数量为 0 的行靠 amount 落库（主进程 total_price 取 quantity>0 ? 数量×单价 : amount）
      amount: lineTotal(l),
      remark: l.remark || '',
    }));

    // 保存后要定位到这条记录 —— 先记住它的 id（编辑时就是被编辑的那条）
    let targetOrderId = null;
    let sync = null;
    setSaving(true);
    try {
      if (editingId) {
        const updated = await window.api.outsource.update({ orderId: editingId, header, items: lines });
        targetOrderId = editingId;
        sync = updated && updated.imageSync;
      } else {
        const created = await window.api.outsource.create({ contractId, header, items: lines });
        targetOrderId = created && created.id ? created.id : null;
        sync = created && created.imageSync;
      }
      // 关联记录的图片由主进程自动复制过来；个别失败时提示一下
      if (sync && sync.failed && sync.failed.length > 0) {
        setNotice({ type: 'danger', text: '有 ' + sync.failed.length + ' 张图片没能复制过来: ' + sync.failed.join('、') });
      }
      // 返回列表后自动滚动定位 + 高亮（模块级备份跨路由存活）
      queueFlashId('outsource', targetOrderId);
      onExit?.();
    } catch (e) {
      setNotice({ type: 'danger', text: '保存失败: ' + (e.message || e) });
      setSaving(false);
    }
  };

  const addLine = () => setFormLines((prev) => [...prev, emptyLine()]);

  /** 勾选 / 取消勾选某一行 */
  const toggleRow = (rowIndex) => {
    setSelectedRows((prev) => (
      prev.includes(rowIndex) ? prev.filter((i) => i !== rowIndex) : prev.concat(rowIndex)
    ));
  };

  /** 表头全选：全选 → 清空 */
  const toggleAllRows = () => {
    setSelectedRows((prev) => (prev.length === formLines.length ? [] : formLines.map((_, i) => i)));
  };

  /** 批量删除：只删被勾选的行，删完清空选择 */
  const removeSelectedRows = () => {
    if (selectedRows.length === 0) return;
    setFormLines((prev) => prev.filter((_, i) => !selectedRows.includes(i)));
    setSelectedRows([]);
    setActiveCell(null);
    setEditOrigin(null);
  };

  /** 可编辑字段的顺序（Tab / ↑↓ 在这些列之间走）*/
  const EDITABLE_FIELDS = ['name', 'quantity', 'unit_price', 'spec', 'unit', 'remark'];

  /** 点单元格 → 进入编辑态（记下原值，供 Esc 还原）*/
  const startEdit = (rowIndex, field) => {
    const line = formLines[rowIndex];
    if (!line) return;
    setEditOrigin({ rowIndex, field, value: line[field] });
    setActiveCell({ rowIndex, field });
  };

  /** 退出编辑态 */
  const stopEdit = () => {
    setActiveCell(null);
    setEditOrigin(null);
  };

  /** 单格改动即时写回 formLines（点【保存】才落库，零后端改动）*/
  const setCellValue = (rowIndex, field, value) => {
    setFormLines((prev) => prev.map((l, i) => (i === rowIndex ? { ...l, [field]: value } : l)));
  };

  /** 键盘：Enter 下一行同列 / Tab 下一格 / Esc 还原并退出 / ↑↓ 上下行同列 */
  const handleCellKeyDown = (e, rowIndex, field) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const nextRow = rowIndex + 1;
      if (nextRow < formLines.length) startEdit(nextRow, field);
      else stopEdit();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const idx = EDITABLE_FIELDS.indexOf(field);
      const nextField = EDITABLE_FIELDS[idx + 1];
      if (nextField) {
        startEdit(rowIndex, nextField);
        return;
      }
      const nextRow = rowIndex + 1;
      if (nextRow < formLines.length) startEdit(nextRow, EDITABLE_FIELDS[0]);
      else stopEdit();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (editOrigin) setCellValue(editOrigin.rowIndex, editOrigin.field, editOrigin.value);
      stopEdit();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const nextRow = rowIndex + (e.key === 'ArrowDown' ? 1 : -1);
      if (nextRow >= 0 && nextRow < formLines.length) startEdit(nextRow, field);
    }
  };

  /** 一个可编辑单元格：默认纯文本，单击才渲染输入框 */
  const renderCell = (line, rowIndex, field) => {
    const isEditing = !!activeCell && activeCell.rowIndex === rowIndex && activeCell.field === field;
    const isNumber = field === 'quantity' || field === 'unit_price';
    const isWrap = field === 'remark';
    const display = isNumber ? (line[field] ? String(line[field]) : '') : (line[field] || '');

    if (!isEditing) {
      const className = 'cell' + (isNumber ? ' cell-num' : '') + (isWrap ? ' cell-wrap' : '');
      return (
        <div
          className={className}
          data-cell={rowIndex + ':' + field}
          onClick={() => startEdit(rowIndex, field)}
        >
          {display}
        </div>
      );
    }

    const common = {
      className: 'cell-input',
      'data-cell-input': rowIndex + ':' + field,
      value: isNumber && !line[field] ? '' : (line[field] == null ? '' : line[field]),
      autoFocus: true,
      onChange: (ev) => {
        const raw = ev.target.value;
        setCellValue(rowIndex, field, isNumber ? (raw === '' ? 0 : Number(raw)) : raw);
      },
      onKeyDown: (ev) => handleCellKeyDown(ev, rowIndex, field),
    };

    if (isWrap) {
      return <textarea {...common} />;
    }
    return <input {...common} type={isNumber ? 'number' : 'text'} min={isNumber ? 0 : undefined} />;
  };

  /**
   * 真正解析：把文本交给主进程解析器，结果写进费用明细表。
   * ⚠️ 解析本身**不写数据库** —— 入账仍然只由表单原有的【保存】完成。
   * ⚠️ 定稿口径：界面上**不显示任何提示 / 说明 / 统计文字**，hints 一律丢弃。
   */
  const runParse = async (text) => {
    setParsing(true);
    try {
      const result = await window.api.ai.parseWorkload(String(text || '').trim());
      const rows = (result && result.rows) || [];
      const date = result && result.dateCandidate;

      // 一行都没读懂 → 明细表保持不变（静默）
      if (rows.length === 0) return;

      // 覆盖整表前先退出正在编辑的格子 —— 否则旧编辑态会挂在被替换的单元格上
      stopEdit();
      setFormLines(parseRowsToLines(rows));

      // 日期候选 → 既有【施工日期】字段（年份取当前年，解析器给的是 { month, day }，
      //    不用 new Date('12.15') 解析 —— 那会得到 2001-12-15）
      if (date) {
        const year = new Date().getFullYear();
        const mm = String(date.month).padStart(2, '0');
        const dd = String(date.day).padStart(2, '0');
        setFormDate(year + '-' + mm + '-' + dd);
      }
    } catch (e) {
      // 解析异常：明细表保持不变，不提示
    } finally {
      setParsing(false);
    }
  };

  // 【解析】独立小弹窗（维持弹窗形态）：工具条【解析】只开弹窗，点弹窗内【解析】才执行
  const [parseDialogOpen, setParseDialogOpen] = useState(false);
  const [parseText, setParseText] = useState('');

  const openParseDialog = () => {
    setParseText('');
    setParseDialogOpen(true);
  };

  /** 弹窗内【解析】：已有明细先问一次，确认后才覆盖 */
  const requestParse = () => {
    const hasExisting = formLines.some((l) => String(l.name || '').trim());
    if (hasExisting) {
      setConfirmOverwrite(true);
      return;
    }
    setParseDialogOpen(false);
    runParse(parseText);
  };

  // 下载模板 / Excel 导入（原样迁移，仍作用于费用明细表）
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
          formulae: `"${CATEGORIES.join(',')}`,
        }],
      });
      if (savedPath) setNotice({ type: 'info', text: '模板已下载: ' + savedPath });
    } catch (e) {
      setNotice({ type: 'danger', text: '下载模板失败: ' + (e.message || e) });
    }
  };

  const handleImportExcel = async () => {
    try {
      const filePath = await window.api.dialog.selectExcel();
      if (!filePath) return;

      const rows = await window.api.excel.parseWorkbook(filePath);

      if (rows.length < 2) {
        setNotice({ type: 'danger', text: 'Excel文件为空或格式不正确' });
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
        setNotice({ type: 'danger', text: '没有找到有效数据' });
        return;
      }

      setFormLines((prev) => [...prev, ...toInsert]);
      setNotice({ type: 'info', text: `成功导入 ${toInsert.length} 行数据` });
    } catch (e) {
      setNotice({ type: 'danger', text: '导入失败: ' + (e.message || e) });
    }
  };

  const validLinesCount = formLines.filter((l) => l.name.trim() && ((Number(l.quantity) || 0) > 0 || lineTotal(l) > 0)).length;
  const saveDisabled = !formDate || !formOutsourcer.trim() || validLinesCount === 0;

  if (loading) {
    return (
      <div className="page-content"><div className="card loading-state">加载中...</div></div>
    );
  }

  return (
    <FullPageFormShell
      title={editingId ? '编辑外协' : '外协录入'}
      modeHint={editingId ? '编辑现有外协记录' : '新建 · 录入后即建一条外协记录'}
      backLabel={backLabel}
      dirty={dirty}
      onExit={onExit}
      onSave={handleSave}
      saveDisabled={saveDisabled || readOnly}
      saving={saving}
    >
      <div className="pageform-fields">
        <div className="ff-grid">
          <div className="form-group">
            <label>施工日期 *</label>
            <input type="date" value={formDate} disabled={readOnly} onChange={(e) => setFormDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label>外协单位 *</label>
            {/* v17 lookup：已选单位名 / 未选占位 + 右侧放大镜（IconSearch 复用），点击只调 picker 弹窗，禁手输 */}
            <button
              type="button"
              className={`unit-trigger${formOutsourcer ? '' : ' unpicked'}`}
              disabled={readOnly}
              onClick={() => setShowUnitPicker(true)}
            >
              <span className="ut-text">{formOutsourcer || '未选'}</span>
              <span className="unit-trigger-icon"><IconSearch size={15} /></span>
            </button>
          </div>
          <div className="form-group">
            <label>联系人名称</label>
            <input value={formUnitContact} disabled={readOnly} onChange={(e) => setFormUnitContact(e.target.value)} placeholder="选中单位后自动带出，可修改" />
          </div>
          <div className="form-group">
            <label>联系电话</label>
            <input value={formUnitPhone} disabled={readOnly} onChange={(e) => setFormUnitPhone(e.target.value)} placeholder="自动带出，可修改" />
          </div>
          <div className="form-group">
            <label>备注</label>
            <textarea value={formRemark} disabled={readOnly} onChange={(e) => setFormRemark(e.target.value)} />
          </div>
        </div>

        {/* 关联记录行：选择记录按钮 + chips（取消关联即重合并图片） */}
        <div className="form-group">
          <label>关联记录（安装记录，可多选）</label>
          <div className="picker-inline-actions">
            <Button size="sm" type="button" disabled={readOnly} onClick={openLinkPicker}>
              选择记录
            </Button>
            <span style={{ color: linkedRecords.length ? 'var(--color-text-secondary)' : 'var(--color-text-muted)' }}>
              {linkedRecords.length ? `已关联 ${linkedRecords.length} 条` : '未选择'}
            </span>
          </div>
          {linkedRecords.length > 0 && (
            <div className="linked-records">
              {linkedRecords.map((rec) => (
                <span key={rec.id} className="linked-record-chip">
                  <span className="linked-record-text" title={rec.deviceSummary || ''}>
                    {rec.record_date || '安装记录'} · {rec.deviceSummary || '无明细'}
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      className="linked-record-remove"
                      aria-label={`取消关联 ${rec.record_date || rec.id}`}
                      title="取消关联"
                      onClick={() => removeLinkedRecord(rec.id)}
                    >
                      <IconClose size={12} />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 费用明细子标题行：右侧 = 现场图片展开条按钮 + 批量下载（文字按钮，无图置灰） */}
      <div className="picker-subhead pageform-subhead">
        <h3 className="picker-subhead-title">费用明细</h3>
        <div className="picker-subhead-actions">
          <Button size="sm" onClick={handleDownloadTemplate}>下载模板</Button>
          {!readOnly && <Button size="sm" onClick={handleImportExcel}>导入</Button>}
          <Button size="sm" onClick={addLine}>添加一行</Button>
          <Button size="sm" onClick={removeSelectedRows} disabled={selectedRows.length === 0}>批量删除</Button>
          <Button size="sm" onClick={openParseDialog}>解析</Button>
        </div>
        <div
          className="pageform-subhead-right"
          style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}
        >
          <Button size="sm" onClick={() => setImagesOpen((open) => !open)}>
            {`现场图片（${linkedImages.length + legacySavedImages.length}）▾`}
          </Button>
          <Button size="sm" disabled={readOnly || allSiteImages.length === 0} onClick={handleBatchDownload}>
            批量下载
          </Button>
        </div>
      </div>

      {/* 现场图片展开条：关联记录合并图（只读）+ 编辑态历史手动图（可删，删=真删物理+附件行） */}
      <div className={'pageform-imgbar' + (imagesOpen ? ' open' : '')}>
        {linkedImages.length === 0 && legacySavedImages.length === 0 ? (
          <p className="cell-muted linked-images-empty">
            {linkedRecords.length === 0 ? '未关联安装记录' : '关联记录下暂无图片'}
          </p>
        ) : (
          <>
            <PendingImageGrid
              images={linkedImages}
              onPreview={handlePendingImageClick}
              readOnly
            />
            {legacySavedImages.length > 0 && (
              <PendingImageGrid
                images={legacySavedImages}
                onRemove={(idx) => handleDeleteAttachment(legacySavedImages[idx])}
                onPreview={(imgs, idx) => handleImageClick(
                  imgs.map((f) => ({ file_path: f.filePath, original_name: f.name })),
                  idx
                )}
                readOnly={readOnly}
              />
            )}
          </>
        )}
        <span className="hint">图片自动拉自关联记录</span>
      </div>

      {/* 费用明细网格：吃满剩余整屏，表头吸顶、合计吸底（10 列口径照现有 outsource-grid） */}
      <div className="pageform-gridwrap">
        <table className="outsource-grid">
          <colgroup>
            <col className="g-check" />
            <col className="g-rowno" />
            <col className="g-category" />
            {/* 项目名称不设宽：吸收剩余宽度 */}
            <col />
            <col className="g-num" />
            <col className="g-num" />
            <col className="g-num" />
            {/* 规格 / 单位 / 备注不设宽：与名称一起吸收剩余宽度 */}
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th className="th-check">
                <Checkbox
                  checked={selectedRows.length > 0 && selectedRows.length === formLines.length}
                  indeterminate={selectedRows.length > 0 && selectedRows.length < formLines.length}
                  onChange={toggleAllRows}
                  label="选择全部行"
                />
              </th>
              <th className="th-rownum">行号</th>
              <th>类别</th>
              <th>项目名称</th>
              <th className="th-num">数量</th>
              <th className="th-num">单价</th>
              <th className="th-num">金额</th>
              <th>规格型号</th>
              <th>单位</th>
              <th>备注</th>
            </tr>
          </thead>
          <tbody>
            {formLines.map((line, i) => (
              <tr
                key={i}
                className={
                  line.flags && line.flags.includes('category-out-of-range')
                    ? 'outsource-item-row-error'
                    : (line.flags && line.flags.includes('amount-mismatch')
                      ? 'outsource-item-row-warn'
                      : undefined)
                }
              >
                <td className="cell-check">
                  <Checkbox
                    checked={selectedRows.includes(i)}
                    onChange={() => toggleRow(i)}
                    label={'选择第 ' + (i + 1) + ' 行'}
                  />
                </td>
                <td className="cell cell-rownum">{i + 1}</td>
                <td className="cell-category">
                  <SelectorControl
                    label="费用类别"
                    size="sm"
                    variant="ghost"
                    value={line.category}
                    options={CATEGORIES}
                    onChange={(v) => {
                      setFormLines((prev) => prev.map((l, idx) => idx === i ? { ...l, category: v } : l));
                    }}
                  />
                </td>
                <td>{renderCell(line, i, 'name')}</td>
                <td>{renderCell(line, i, 'quantity')}</td>
                <td>{renderCell(line, i, 'unit_price')}</td>
                <td className="cell cell-num">{formatCurrency(lineTotal(line))}</td>
                <td>{renderCell(line, i, 'spec')}</td>
                <td>{renderCell(line, i, 'unit')}</td>
                <td>{renderCell(line, i, 'remark')}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={6} style={{ textAlign: 'right' }}>合计</td>
              <td className="sum">{formatCurrency(totalAmount)}</td>
              <td colSpan={3}></td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* 解析结果覆盖明细表前的确认（点蒙版 / Esc = 取消，不覆盖） */}
      {confirmOverwrite && (
        <ConfirmDialog
          open
          title="解析结果将覆盖明细"
          message={<>确定用解析结果覆盖当前的 <strong>{formLines.filter((l) => String(l.name || '').trim()).length}</strong> 行费用明细吗？</>}
          detail="当前明细里手工改过的内容会丢失。"
          confirmText="覆盖"
          onConfirm={() => {
            setConfirmOverwrite(false);
            setParseDialogOpen(false);
            runParse(parseText);
          }}
          onClose={() => setConfirmOverwrite(false)}
        />
      )}

      {/* 【解析】独立小弹窗：总宽 460px（.modal-sm），文本框 432×170 固定尺寸（维持弹窗形态） */}
      {parseDialogOpen && (
        <Modal
          size="sm"
          contentClassName="outsource-parse-modal"
          title="解析工作量清单"
          onClose={() => setParseDialogOpen(false)}
          footer={
            <div className="form-actions">
              <Button onClick={() => setParseDialogOpen(false)}>取消</Button>
              <Button variant="primary" onClick={requestParse} disabled={parsing || !parseText.trim()}>解析</Button>
            </div>
          }
        >
          <textarea
            className="outsource-parse-textarea"
            value={parseText}
            onChange={(e) => setParseText(e.target.value)}
            placeholder="把外协单位发来的工作量粘贴到这里"
          />
        </Modal>
      )}

      {/* 关联记录选择器（可多选）—— 维持弹窗形态（原型 §一定稿） */}
      {showLinkPicker && renderLinkPicker()}

      {/* v17 选择外协单位 picker：停用单位隐藏；从 picker 新增的单位弹窗浮于其上（z-unit-* 层级） */}
      {showUnitPicker && (
        <UnitPickerModal
          initialUnitId={formUnitId}
          onClose={() => setShowUnitPicker(false)}
          onPicked={(u) => {
            setFormUnitId(u.id);
            setFormOutsourcer(u.name);
            setFormUnitContact(u.contact || '');
            setFormUnitPhone(u.phone || '');
          }}
        />
      )}

      {imageViewer.visible && (
        <ImageViewer
          images={imageViewer.images}
          startIndex={imageViewer.startIndex}
          visible={imageViewer.visible}
          onClose={() => setImageViewer((prev) => ({ ...prev, visible: false }))}
        />
      )}
    </FullPageFormShell>
  );

  /**
   * 关联记录选择器（可多选）。
   * 勾选后点「确认」→ 关联记录写回表单，图片自动拉取合并。
   */
  function renderLinkPicker() {
    return (
      <Modal
        variant="picker"
        size="md"
        title="选择关联记录（可多选）"
        onClose={() => setShowLinkPicker(false)}
        footer={
          <div className="form-actions">
            <Button onClick={() => setShowLinkPicker(false)}>取消</Button>
            <Button
              variant="primary"
              onClick={() => handleConfirmLinks(linkPickerChecked)}
              disabled={linkPickerChecked.length === 0}
            >
              确认
            </Button>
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
                  <th className="col-check">选择</th>
                  <th>日期</th>
                  <th>设备明细</th>
                  <th>确认状态</th>
                  <th>图片</th>
                </tr>
              </thead>
              <tbody>
                {availableInstallations.map((inst) => {
                  const checked = linkPickerChecked.includes(inst.id);
                  return (
                    <tr
                      key={inst.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => toggleLink(inst.id)}
                      className={checked ? 'row-selected' : undefined}
                    >
                      <td className="col-check" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={checked}
                          onChange={() => toggleLink(inst.id)}
                          label={`选择 ${inst.record_date || inst.id}`}
                        />
                      </td>
                      <td>{inst.record_date}</td>
                      <td style={{ color: 'var(--color-text-secondary)' }}>{inst.deviceSummary}</td>
                      <td>{inst.customer_confirmed ? <span className="tag tag-green">已确认</span> : <span className="tag tag-yellow">待确认</span>}</td>
                      <td>{inst.imageCount || 0} 张</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    );
  }
}
