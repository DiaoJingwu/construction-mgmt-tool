import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { MARKER, getItemMarkerInfo } from '../utils/marker';
import { SHIPMENT_ALARM_THRESHOLD } from '../utils/threshold';
import ShipmentsTab from '../components/ShipmentsTab';
import InstallationsTab from '../components/InstallationsTab';
import OutsourceTab from '../components/OutsourceTab';
import ShipmentReport from '../components/ShipmentReport';
import InstallReport from '../components/InstallReport';
import CredentialsTab from '../components/CredentialsTab';
import ProjectFilesTab from '../components/ProjectFilesTab';
import AcceptanceWorkbench from '../components/AcceptanceWorkbench';
import Button from '../components/ui/Button';
import Checkbox from '../components/ui/Checkbox';
import EmptyState from '../components/ui/EmptyState';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { IconClose, IconGauge, IconListView, IconChevronRight } from '../components/Icons';
import { useNotice } from '../components/Toast';
import { TruncatedText } from '../components/DataTable';
import useFloatingPosition from '../hooks/useFloatingPosition';
import useColumnWidths from '../hooks/useColumnWidths';
import { formatCurrency } from '../utils/recordAmounts';
import {
  ITEMS_SEGMENT_ALL, ITEMS_SEGMENT_PENDING,
  readItemsSegment, writeItemsSegment,
} from '../utils/viewPreference';

/** 清单项「标记类型」浮层选项（值与 is_supplement 三态一一对应；序号格 ghost 下拉用，非原生 select / 非 combobox）。 */
const MK_OPTIONS = [
  { value: 0, label: '普通' },
  { value: 1, label: '合同外' },
  { value: 2, label: '增补' },
];

/** 序号格 ghost 触发器的短标签（普通 / 外 / 补）。 */
const MK_SHORT_LABEL = { 0: '普通', 1: '外', 2: '补' };

/**
 * items-grid 列宽（2026-12-30 定稿，推翻「13 列 px 写死合计 1562px」）：
 * 现状 px ÷ 1562 等比换算为百分比，合计 100%，各列相对比例不变；
 * 复选框列与操作列固定不可拖，其余可拖拽并按 datatable.columns.contract-items
 * 持久化百分比（机制同 DataTable/useColumnWidths）。对齐口径：复选框居中，
 * 文字列（序号/系统分类/设备名称/规格型号/单位/备注/操作）左，数量与金额列右。
 */
const ITEMS_GRID_COLUMNS = [
  { key: 'chk', title: '复选框', width: 3, resizable: false },
  { key: 'no', title: '序号', width: 4.2 },
  { key: 'cat', title: '系统分类', width: 7 },
  { key: 'name', title: '设备名称', width: 16.7 },
  { key: 'spec', title: '规格型号', width: 11.5 },
  { key: 'unit', title: '单位', width: 3.8 },
  { key: 'qty', title: '合同数量', width: 6.2 },
  { key: 'price', title: '单价', width: 6.4 },
  { key: 'total', title: '总价', width: 7 },
  { key: 'ship', title: '已发货', width: 5 },
  { key: 'inst', title: '已安装', width: 5 },
  { key: 'remark', title: '备注', width: 14.7 },
  { key: 'ops', title: '操作', width: 9.5, resizable: false },
];
const IG = Object.fromEntries(ITEMS_GRID_COLUMNS.map((c) => [c.key, c]));

/** 行内录入的草稿初值（新增行）。 */
const EMPTY_DRAFT = {
  category: '', name: '', spec: '', unit: '', quantity: 0,
  unit_price: 0, remark: '', is_supplement: 0,
};

const TABS = [
  { key: 'items', label: '合同清单' },
  { key: 'shipments', label: '发货记录' },
  { key: 'installations', label: '安装记录' },
  { key: 'outsource', label: '外协记录' },
  { key: 'credentials', label: '账号密码' },
  { key: 'project-files', label: '项目文件管理' },
  { key: 'shipment-report', label: '发货报表' },
  { key: 'install-report', label: '安装报表' },
  { key: 'shipment-accept', label: '发货验收上传' },
  { key: 'installation-accept', label: '安装验收上传' },
  { key: 'outsource-accept', label: '外协结算上传' },
];

/** 保存后目标行的高亮时长（毫秒）——够看清，又不至于一直挂着。 */
const FLASH_DURATION = 1800;

/**
 * ⑦ 标记类型 ghost 浮层：portal 到 body + position:fixed，
 * 锚点旁默认向下、放不下翻转（与卡片「…」菜单共用 useFloatingPosition 规则）。
 * 面板自身 mousedown 阻止冒泡，外部点击 / Esc / 选中即关。
 */
function MarkerMenu({ anchor, onPick, onClose }) {
  const { panelRef, position } = useFloatingPosition(true, anchor, 'start');
  return createPortal(
    <div
      ref={panelRef}
      className="marker-menu"
      role="menu"
      aria-label="标记类型"
      style={position ? { top: position.top, left: position.left } : { visibility: 'hidden' }}
      onMouseDown={e => e.stopPropagation()}
    >
      {MK_OPTIONS.map(opt => (
        <button type="button" key={opt.value} role="menuitem" onClick={() => onPick(opt.value)}>
          {opt.label}
        </button>
      ))}
    </div>,
    document.body
  );
}

/** 尊重系统「减动效」设置：开启时不做平滑滚动。 */
function scrollBehavior() {
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return 'auto';
    }
  } catch (e) {
    // jsdom / 老环境没有 matchMedia —— 退回即时滚动
  }
  return 'smooth';
}

export default function ContractDetail() {
  const { id } = useParams();
  const contractId = Number(id);
  // Tab 与 URL 双向同步：?tab= 指向当前 Tab。
  // 左侧菜单可直接深链到某个 Tab（如 /contract/12?tab=shipment-accept）。
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  // 需求③：六处新增/编辑走整页表单路由（?record= 缺省 = 新增）
  const openForm = (kind, recordId) => navigate(
    `/contract/${contractId}/form/${kind}${recordId ? `?record=${recordId}` : ''}`
  );
  const tabParam = searchParams.get('tab');
  const [contract, setContract] = useState(null);
  const [items, setItems] = useState([]);
  const [shippedMap, setShippedMap] = useState({});
  const [installedMap, setInstalledMap] = useState({});
  const [outsideSubtotal, setOutsideSubtotal] = useState(0);
  const [outsideShippedValue, setOutsideShippedValue] = useState(0);
  const [outsideInstalledValue, setOutsideInstalledValue] = useState(0);
  const [activeTab, setActiveTab] = useState(
    () => (TABS.some(x => x.key === tabParam) ? tabParam : 'items')
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // 需求⑦：清单项录入不再走弹窗，表尾 / 表内行内编辑（Excel 式网格，同一形态承接新增与编辑）。
  // rowEdit: { mode: 'new' | 'edit', id } —— 同时只允许一行处于编辑态。
  const [rowEdit, setRowEdit] = useState(null);
  const [rowDraft, setRowDraft] = useState(EMPTY_DRAFT);
  // 保存校验失败的格（红内描边）：'name' | 'quantity'
  const [invalidCell, setInvalidCell] = useState(null);
  // 标记类型 ghost 下拉锚点（rect 快照；portal 到 body 的浮层）
  const [markerAnchor, setMarkerAnchor] = useState(null);
  const [showBatchMarkerModal, setShowBatchMarkerModal] = useState(false);
  const [batchMarkerSelected, setBatchMarkerSelected] = useState({});
  const [batchDeleteSelected, setBatchDeleteSelected] = useState({});
  const [showBatchDeleteModal, setShowBatchDeleteModal] = useState(false);

  // 需求⑥：清单「全部 / 未完成」分段（导航类分段按钮组，非下拉，不新增 combobox）。
  // 选择记忆到 localStorage（viewPreference 同一套读写，非法值静默回落「全部」）。
  const [segment, setSegment] = useState(() => readItemsSegment());
  const handleSegmentChange = (next) => {
    setSegment(next);
    writeItemsSegment(next);
  };

  // 二次确认弹窗的目标（应用内确认弹窗，替代浏览器原生确认框）
  // kind: 'marker'（更改标记）。行级删除按钮已收进工具栏「批量删除」，单条删除路径下线。
  const [confirmTarget, setConfirmTarget] = useState(null);

  // 非阻塞悬浮提醒（替代会冻结 <dialog> 焦点的 window.alert）：{ type: 'info' | 'danger', text: string }
  // 顶部居中、统一 3 秒自动淡出（含 danger）—— 形态与实现见 components/Toast.jsx
  const [notice, setNotice] = useNotice();

  // 清单表格容器（吸顶工具栏 + 定位高亮用）
  const itemTableRef = useRef(null);
  // items-grid 百分比列宽（2026-12-30 定稿）：拖拽换算需要 table 元素自身宽度
  const gridTableRef = useRef(null);
  const {
    widths: gridWidths,
    resizingKey: gridResizingKey,
    startResize: startGridResize,
  } = useColumnWidths({
    tableId: 'contract-items',
    columns: ITEMS_GRID_COLUMNS,
    tableRef: gridTableRef,
    // 本表默认列最窄 3.8%（单位）——下限取 3.5，避免「默认低于全局 min → 一拖就跳宽」；
    // 其余表格沿用默认 6%（见 hooks/useColumnWidths.js）
    minPercent: 3.5,
  });
  /** 列的当前宽度百分比：固定列直接用定义值，可拖列优先取存储/拖拽值 */
  const gridColWidth = (col) => (col.resizable === false
    ? col.width
    : (typeof gridWidths[col.key] === 'number' ? gridWidths[col.key] : col.width));
  /** 表头拖拽手柄（形态同 DataTable，样式沿用 .datatable-resize-handle） */
  const gridResizeHandle = (col) => (
    <span
      className={`datatable-resize-handle${gridResizingKey === col.key ? ' is-resizing' : ''}`}
      data-testid={`resize-${col.key}`}
      role="separator"
      aria-label={`调整 ${col.title} 列宽`}
      onMouseDown={(event) => startGridResize(col.key, event)}
    />
  );
  // 保存后需要滚动定位并短暂高亮的清单项 id
  const [flashItemId, setFlashItemId] = useState(null);

  // ⑦：标记 ghost 浮层的点外即关（面板自身 mousedown 已阻止冒泡）
  useEffect(() => {
    if (!markerAnchor) return undefined;
    const close = () => setMarkerAnchor(null);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [markerAnchor]);

  // 编辑目标的原记录（供保存链路读取 is_supplement / sort_order 旧值）
  const editSrc = rowEdit && rowEdit.mode === 'edit'
    ? items.find(it => it.id === rowEdit.id) || null
    : null;

  // URL 里的 ?tab= 变化时同步到 Tab（左侧菜单深链进来即生效）
  useEffect(() => {
    if (tabParam && TABS.some(t => t.key === tabParam)) setActiveTab(tabParam);
  }, [tabParam]);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      setLoading(true);

      const contractData = await window.api.db.query('SELECT * FROM contracts WHERE id = ?', [contractId]);
      if (contractData.length === 0) {
        setError('合同不存在');
        setLoading(false);
        return;
      }
      setContract(contractData[0]);

      const itemsData = await window.api.db.query(
        'SELECT * FROM contract_items WHERE contract_id = ? ORDER BY CASE is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, sort_order, id',
        [contractId]
      );
      setItems(itemsData);

      // Load shipped quantities
      const shipped = await window.api.db.query(
        `SELECT si.item_id, SUM(si.quantity) as total
         FROM shipment_items si JOIN shipments s ON si.shipment_id = s.id
         WHERE s.contract_id = ? GROUP BY si.item_id`, [contractId]
      );
      const sMap = {};
      shipped.forEach(r => { sMap[r.item_id] = r.total; });
      setShippedMap(sMap);

      // Load installed quantities
      const installed = await window.api.db.query(
        `SELECT ii.item_id, SUM(ii.quantity) as total
         FROM installation_items ii JOIN installations i ON ii.installation_id = i.id
         WHERE i.contract_id = ? GROUP BY ii.item_id`, [contractId]
      );
      const iMap = {};
      installed.forEach(r => { iMap[r.item_id] = r.total; });
      setInstalledMap(iMap);

      // 合同外小计 (is_supplement = 1)
      const outsideResult = await window.api.db.query(
        'SELECT COALESCE(SUM(total_price), 0) AS total FROM contract_items WHERE contract_id = ? AND is_supplement = 1',
        [contractId]
      );
      setOutsideSubtotal(outsideResult[0]?.total || 0);

      // 合同外的已发货产值
      const outsideShippedResult = await window.api.db.query(
        `SELECT COALESCE(SUM(si.quantity * ci.unit_price), 0) AS total
         FROM shipment_items si
         JOIN contract_items ci ON si.item_id = ci.id
         JOIN shipments s ON si.shipment_id = s.id
         WHERE s.contract_id = ? AND ci.is_supplement = 1`,
        [contractId]
      );
      setOutsideShippedValue(outsideShippedResult[0]?.total || 0);

      // 合同外的已安装产值
      const outsideInstalledResult = await window.api.db.query(
        `SELECT COALESCE(SUM(ii.quantity * ci.unit_price), 0) AS total
         FROM installation_items ii
         JOIN contract_items ci ON ii.item_id = ci.id
         JOIN installations i ON ii.installation_id = i.id
         WHERE i.contract_id = ? AND ci.is_supplement = 1`,
        [contractId]
      );
      setOutsideInstalledValue(outsideInstalledResult[0]?.total || 0);

      setLoading(false);
    } catch (e) {
      setError(e.message);
      setLoading(false);
    }
  }, [contractId]);

  useEffect(() => { loadData(); }, [loadData]);

  // 保存后把目标行滚动进视野并短暂高亮 —— 用户不必再手动滑回去找。
  // 滚动容器是 AppShell 的 .workspace；scrollIntoView 会自动作用到它。
  useEffect(() => {
    if (!flashItemId) return;
    const root = itemTableRef.current;
    const el = root ? root.querySelector(`tr[data-item-id="${flashItemId}"]`) : null;
    if (el && typeof el.scrollIntoView === 'function') {
      // block: 'center' —— 目标行落在视口中部，不会被吸顶工具栏压住
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: scrollBehavior() });
    }
    const timer = setTimeout(() => setFlashItemId(null), FLASH_DURATION);
    return () => clearTimeout(timer);
  }, [items, flashItemId]);

  const recalcContractAmount = async () => {
    // 合同金额 = 普通 + 增补项之和（is_supplement != 1，排除合同外）。
    // 重算逻辑在主进程（services/contracts.recalcAmount），渲染层只发一次请求。
    await window.api.contract.recalcAmount({ contractId });
  };

  /** ⑦ 行内录入保存：整行填完点【保存】才落库（不逐格失焦即存、Enter 不提交）。
   *  必填沿用原弹窗口径（设备名称）；失败 = 主视图共用提示条 + 具体格红内描边（行高不跳动）。
   *  已发货行限制沿用现状：合同数量不可改到小于已发量（保存拦截 + 红格提示）。 */
  const saveRowEdit = async () => {
    const f = rowDraft;
    const name = String(f.name || '').trim();
    setInvalidCell(null);
    // 校验失败时退出输入焦点，红格描边不被淡紫聚焦环盖位
    const failFast = (cell, text) => {
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      if (cell) setInvalidCell(cell);
      setNotice({ type: 'danger', text });
    };
    if (!name) {
      failFast('name', '设备名称不能为空');
      return;
    }
    // Bug B 修复保留：负数输入校验（onChange 已钳制，这里是保存时兜底拦截）
    if (!Number.isFinite(f.quantity) || f.quantity < 0) {
      failFast('quantity', '数量不能为负数');
      return;
    }
    if (!Number.isFinite(f.unit_price) || f.unit_price < 0) {
      failFast(null, '单价不能为负数');
      return;
    }
    if (rowEdit && rowEdit.mode === 'edit') {
      const src = editSrc;
      const shipped = src ? (shippedMap[src.id] || 0) : 0;
      if (src && shipped > 0 && f.quantity < shipped) {
        failFast('quantity', `「${name}」已有发货记录，合同数量不能小于已发数量（${shipped}）`);
        return;
      }
    }
    // total_price 由主进程按 quantity × unit_price 计算，渲染层不再自行落库

    // 保存后要把这条记录滚动进视野并高亮 —— 先记住它的 id
    let targetItemId = null;

    try {
      if (rowEdit && rowEdit.mode === 'edit') {
        const src = editSrc;
        if (!src) { cancelRowEdit(); return; }
        // 外转补：sort_order 排到现有增补项后面（渲染层已有完整清单，直接算好传入）
        let newSortOrder = undefined;
        if (src.is_supplement === MARKER.OUTSIDE_CONTRACT && f.is_supplement === MARKER.SUPPLEMENT) {
          const existingSupplements = items.filter(i => i.is_supplement === MARKER.SUPPLEMENT);
          newSortOrder = existingSupplements.length > 0
            ? Math.max(...existingSupplements.map(i => i.sort_order || 0)) + 1
            : 1;
        }

        // 更新 + 外转补的 sort_order 处理都在主进程同一事务内完成
        await window.api.contractItems.update({
          id: src.id,
          contractId,
          fields: {
            category: f.category,
            name: f.name,
            spec: f.spec,
            unit: f.unit,
            quantity: f.quantity,
            unit_price: f.unit_price,
            remark: f.remark,
            is_supplement: f.is_supplement,
            sort_order: newSortOrder,
          },
        });
        targetItemId = src.id;
      } else {
        // 按 is_supplement 分组计算 sort_order，增补项排在普通项之后
        const sameGroup = items.filter(it => it.is_supplement === f.is_supplement);
        const maxOrder = sameGroup.length > 0 ? Math.max(...sameGroup.map(it => it.sort_order || 0)) : 0;
        const created = await window.api.contractItems.create({
          contractId,
          item: {
            category: f.category,
            name: f.name,
            spec: f.spec,
            unit: f.unit,
            quantity: f.quantity,
            unit_price: f.unit_price,
            remark: f.remark,
            is_supplement: f.is_supplement,
            sort_order: maxOrder + 1,
          },
        });
        targetItemId = created && created.id ? created.id : null;
      }

      await recalcContractAmount();
      cancelRowEdit();
      // 等清单刷新完再定位（否则新行还没渲染，滚不到）
      await loadData();
      setFlashItemId(targetItemId);
      setNotice({ type: 'info', text: `已保存「${name}」，合同金额已重新计算` });
    } catch (e) {
      // 保存失败：行保持编辑态可直接重试，原因进共用提示条（不静默、不原生 alert）
      setNotice({ type: 'danger', text: '保存失败: ' + (e.message || e) });
    }
  };

  /** 点「新增清单项」：清单表尾追加一行可编辑行；已有编辑行时先内联提示（同一动作单入口）。 */
  const startNewItem = () => {
    if (rowEdit) {
      setNotice({ type: 'danger', text: '请先保存或取消当前编辑行' });
      return;
    }
    setInvalidCell(null);
    setMarkerAnchor(null);
    setRowDraft(EMPTY_DRAFT);
    setRowEdit({ mode: 'new' });
  };

  /** 行级「编辑」：该行切进行内形态（与新增完全同形），草稿从原记录填充。 */
  const startEditItem = (item) => {
    if (rowEdit) {
      setNotice({ type: 'danger', text: '请先保存或取消当前编辑行' });
      return;
    }
    setInvalidCell(null);
    setMarkerAnchor(null);
    setRowDraft({
      category: item.category || '',
      name: item.name,
      spec: item.spec || '',
      unit: item.unit || '',
      quantity: item.quantity,
      unit_price: item.unit_price,
      remark: item.remark || '',
      is_supplement: item.is_supplement,
    });
    setRowEdit({ mode: 'edit', id: item.id });
    if (shippedMap[item.id]) {
      setNotice({ type: 'info', text: '该行已有发货记录：合同数量不能改到小于已发量；更改标记类型需确认' });
    }
  };

  /** 「取消」：草稿直接丢弃（新增行消失、编辑行还原），不落任何库。 */
  const cancelRowEdit = () => {
    setRowEdit(null);
    setRowDraft(EMPTY_DRAFT);
    setInvalidCell(null);
    setMarkerAnchor(null);
  };

  /** 单格改动写回草稿（失焦不保存——只有行尾【保存】才落库）。数字格沿用 onChange 钳制负数。 */
  const setDraftField = (key, value) => {
    if (invalidCell && ((key === 'name' && invalidCell === 'name') || (key === 'quantity' && invalidCell === 'quantity'))) {
      setInvalidCell(null);
    }
    if (key === 'quantity' || key === 'unit_price') {
      setRowDraft(p => ({ ...p, [key]: Math.max(0, Number(value) || 0) }));
      return;
    }
    setRowDraft(p => ({ ...p, [key]: value }));
  };

  /** 序号格 ghost 下拉选标记：有发货/安装记录的已有行 → 应用内确认弹窗后再改。 */
  const pickMarker = (value) => {
    setMarkerAnchor(null);
    const src = editSrc;
    if (rowEdit && rowEdit.mode === 'edit' && src && (shippedMap[src.id] || installedMap[src.id])) {
      setConfirmTarget({ kind: 'marker', value });
      return;
    }
    setRowDraft(p => ({ ...p, is_supplement: value }));
  };

  /** 编辑行键盘：Enter / Tab 逐格前进（Enter 不提交保存）；Esc 只收标记菜单，不退出编辑。 */
  const handleGridKeyDown = (event) => {
    if (event.key === 'Escape') {
      setMarkerAnchor(null);
      return;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      const tr = event.currentTarget.closest('tr');
      const inputs = tr ? Array.from(tr.querySelectorAll('.grid-input')) : [];
      const i = inputs.indexOf(event.currentTarget);
      const next = (event.key === 'Tab' && event.shiftKey) ? inputs[i - 1] : inputs[i + 1];
      if (next) {
        next.focus();
        if (typeof next.select === 'function') next.select();
      } else {
        event.currentTarget.blur();
      }
    }
  };

  const handleBatchDeleteItems = useCallback(async () => {
    const deletableIds = Object.keys(batchDeleteSelected)
      .filter(id => batchDeleteSelected[id] && !shippedMap[parseInt(id)])
      .map(id => parseInt(id));

    if (deletableIds.length === 0) {
      setNotice({ type: 'danger', text: '所选设备均已有发货记录，无法删除' });
      return;
    }

    const skippedCount = Object.keys(batchDeleteSelected).filter(id => batchDeleteSelected[id] && shippedMap[parseInt(id)]).length;

    // 批量删除 + 各 is_supplement 分组 sort_order 重排，主进程一个事务
    await window.api.contractItems.bulkDelete({ ids: deletableIds, contractId });

    await recalcContractAmount();
    setBatchDeleteSelected({});
    setShowBatchDeleteModal(false);
    loadData();
    setNotice({ type: 'info', text: `已删除 ${deletableIds.length} 项，合同金额已重新计算` });
  }, [batchDeleteSelected, shippedMap, contractId, recalcContractAmount, loadData]);

  const handleExportItems = async () => {
    try {
      const rows = [
        ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '标记(0普通/1合同外/2增补)', '备注'],
        ...items.map((item, idx) => [
          idx + 1,
          item.category || '',
          item.name, item.spec || '', item.unit || '',
          item.quantity, item.unit_price, item.total_price,
          shippedMap[item.id] || 0, installedMap[item.id] || 0,
          ({ 0: '普通', 1: '合同外', 2: '增补' })[item.is_supplement],
          item.remark || '',
        ]),
      ];
      const savedPath = await window.api.excel.generateWorkbook({
        sheets: [{ name: '合同清单', rows, widths: [
          { wch: 6 }, { wch: 10 }, { wch: 18 }, { wch: 14 }, { wch: 6 },
          { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 8 }, { wch: 8 },
          { wch: 8 }, { wch: 20 }
        ] }],
        defaultName: `${contract.name}_合同清单.xlsx`,
      });
      if (savedPath) setNotice({ type: 'info', text: '已导出: ' + savedPath });
    } catch (e) {
      setNotice({ type: 'danger', text: '导出失败: ' + (e.message || e) });
    }
  };

  const handleImportItems = async () => {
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
        if (!row || !row[2]) continue;
        const name = String(row[2] || '').trim();
        if (!name) continue;
        const supplementRaw = String(row[10] || '').trim().toLowerCase();
        const markerMap = {
          '普通': 0, 'regular': 0, 'normal': 0, '0': 0,
          '合同外': 1, '外': 1, 'outside': 1, '1': 1,
          '增补': 2, '补': 2, 'supplement': 2, '是': 2, 'yes': 2, 'true': 2, '2': 2,
        };
        toInsert.push({
          category: String(row[1] || '').trim(),
          name,
          spec: String(row[3] || ''),
          unit: String(row[4] || ''),
          quantity: Number(row[5]) || 0,
          unit_price: Number(row[6]) || 0,
          remark: String(row[11] || ''),
          is_supplement: markerMap[supplementRaw] ?? 0,
        });
      }

      if (toInsert.length === 0) {
        setNotice({ type: 'danger', text: '没有找到有效数据' });
        return;
      }

      // 按 is_supplement 分组计算起始 sort_order（三组：普通=0, 合同外=1, 增补=2）
      const regularItems = items.filter(it => it.is_supplement === 0);
      const outsideItems = items.filter(it => it.is_supplement === 1);
      const suppItems = items.filter(it => it.is_supplement === 2);
      let regularOrder = (regularItems.length > 0 ? Math.max(...regularItems.map(it => it.sort_order || 0)) : 0) + 1;
      let outsideOrder = (outsideItems.length > 0 ? Math.max(...outsideItems.map(it => it.sort_order || 0)) : 0) + 1;
      let supplementOrder = (suppItems.length > 0 ? Math.max(...suppItems.map(it => it.sort_order || 0)) : 0) + 1;

      for (let i = 0; i < toInsert.length; i++) {
        const item = toInsert[i];
        const sortOrder = item.is_supplement === 1 ? outsideOrder++ : item.is_supplement === 2 ? supplementOrder++ : regularOrder++;
        item.sort_order = sortOrder;
      }

      // 批量入库（主进程一个事务），导入后自动重算合同金额
      await window.api.contractItems.bulkImport({ contractId, items: toInsert });

      await recalcContractAmount();
      loadData();
      setNotice({ type: 'info', text: `成功导入 ${toInsert.length} 项设备` });
    } catch (e) {
      setNotice({ type: 'danger', text: '导入失败: ' + (e.message || e) });
    }
  };

  if (error) {
    return (
      <div className="page-content">
        <div className="card card-danger mt-8">
          <p className="card-error-text">{error}</p>
          <button className="btn btn-primary mt-8" onClick={loadData}>重试</button>
        </div>
      </div>
    );
  }

  if (loading || !contract) {
    return <div className="page-content"><div className="card loading-state">加载中...</div></div>;
  }

  /** 需求⑥：未完成 = 已发 < 合同数量 或 已装 < 合同数量（发完且装完的行不出现）。
   *  判定数据全部现成（shippedMap / installedMap / item.quantity），纯渲染层过滤；
   *  合同外 / 增补项（is_supplement）一并纳入判定。 */
  const isPendingItem = (item) => {
    const shipped = shippedMap[item.id] || 0;
    const installed = installedMap[item.id] || 0;
    const qty = item.quantity || 0;
    return shipped < qty || installed < qty;
  };

  // 归档项目只读：status === '归档' 时禁止一切新增 / 修改 / 删除，只保留查看与导出。
  // 判定规则与主进程 contractGuard 一致（仅 '归档' 视为归档）。
  const readOnly = contract?.status === '归档';

  // 合同内 (普通 + 增补) 已发货/已安装产值 — 只统计 is_supplement !== 1 的项
  const totalShippedValue = items
    .filter(item => item.is_supplement !== 1)
    .reduce((sum, item) => sum + (shippedMap[item.id] || 0) * item.unit_price, 0);
  const totalInstalledValue = items
    .filter(item => item.is_supplement !== 1)
    .reduce((sum, item) => sum + (installedMap[item.id] || 0) * item.unit_price, 0);
  const contractShipmentAlarm = !!(
    contract.contract_amount > 0 &&
    totalShippedValue / contract.contract_amount >= SHIPMENT_ALARM_THRESHOLD
  );

  return (
    <div className="page-content">
      {readOnly && (
        <div className="readonly-banner" role="status">
          该项目已归档，仅可查看与导出数据。新增、修改、删除操作已停用。
        </div>
      )}
      {activeTab === 'items' && renderItemsTab()}
      {activeTab === 'shipments' && (
        <ShipmentsTab onOpenForm={(rid) => openForm('shipment', rid)} contractId={contractId} items={items} onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'installations' && (
        <InstallationsTab onOpenForm={(rid) => openForm('installation', rid)} contractId={contractId} items={items} onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'outsource' && (
        <OutsourceTab onOpenForm={(rid) => openForm('outsource', rid)} contractId={contractId} onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'credentials' && (
        <CredentialsTab contractId={contractId} onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'project-files' && (
        <ProjectFilesTab contractId={contractId} onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'shipment-report' && (
        <ShipmentReport contractId={contractId} items={items} />
      )}
      {activeTab === 'install-report' && (
        <InstallReport contractId={contractId} items={items} />
      )}
      {activeTab === 'shipment-accept' && (
        <AcceptanceWorkbench onOpenForm={(rid) => openForm('accept-shipment', rid)} contractId={contractId} sourceType="shipment" onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'installation-accept' && (
        <AcceptanceWorkbench onOpenForm={(rid) => openForm('accept-installation', rid)} contractId={contractId} sourceType="installation" onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'outsource-accept' && (
        <AcceptanceWorkbench onOpenForm={(rid) => openForm('accept-outsource', rid)} contractId={contractId} sourceType="outsource" onDataChange={loadData} readOnly={readOnly} />
      )}
      {!TABS.some(t => t.key === activeTab) && (
        <div className="card empty-state">
          功能开发中...
        </div>
      )}

      {renderBatchMarkerModal()}
      {renderBatchDeleteConfirmModal()}

      {/* 标记类型 ghost 浮层（序号格，非 combobox）；已有发货/安装记录的改标记走应用内确认弹窗 */}
      {markerAnchor && (
        <MarkerMenu anchor={markerAnchor} onPick={pickMarker} onClose={() => setMarkerAnchor(null)} />
      )}
      {confirmTarget && (
        <ConfirmDialog
          open
          title="更改标记"
          message="该设备已有发货/安装记录，更改标记可能影响报表分类，确定继续？"
          detail="继续后该设备会按新标记重新归类，报表分类随之变化。"
          danger={false}
          confirmText="继续"
          onConfirm={() => {
            const target = confirmTarget;
            setConfirmTarget(null);
            if (target.kind === 'marker') setRowDraft(p => ({ ...p, is_supplement: target.value }));
          }}
          onClose={() => setConfirmTarget(null)}
        />
      )}
    </div>
  );

  function renderItemsTab() {
    const hasItems = items.length > 0;

    // 需求⑥：未完成段与全部段【完全相同的列与表头】，只是行过滤；
    // 序号沿用原始清单序号（idx 取过滤前的位置）。
    const showPendingOnly = segment === ITEMS_SEGMENT_PENDING;
    // 编辑中的行永远保留在可见集合里（未完成段中把数量改到"完成"也不该编辑到一半丢行）
    const editingRowId = rowEdit && rowEdit.mode === 'edit' ? rowEdit.id : null;
    const isEditingNew = !!(rowEdit && rowEdit.mode === 'new');
    const visibleRows = items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => !showPendingOnly || isPendingItem(item) || item.id === editingRowId);
    const pendingAllDone = hasItems && visibleRows.length === 0 && !isEditingNew;
    const showGrid = hasItems || isEditingNew;

    // 批量删除选中状态
    const selectableItems = items.filter(i => !shippedMap[i.id]);
    const allSelectableChecked = selectableItems.length > 0 && selectableItems.every(i => batchDeleteSelected[i.id]);
    const someSelectableChecked = selectableItems.some(i => batchDeleteSelected[i.id]);
    const selectedCount = selectableItems.filter(i => batchDeleteSelected[i.id]).length;

    const handleToggleSelectAll = () => {
      const next = { ...batchDeleteSelected };
      const target = !allSelectableChecked;
      selectableItems.forEach(i => { next[i.id] = target; });
      setBatchDeleteSelected(next);
    };

    return (
      <div>
        <div className="toolbar toolbar-sticky">
          <div className="toolbar-left">
            {!readOnly && (
              <>
                {/* ⑦：编辑期间禁用「新增」（同一动作单入口，避免表尾同时挂两条编辑行） */}
                <Button variant="primary" disabled={!!rowEdit} onClick={startNewItem}>新增清单项</Button>
                {items.some(i => i.is_supplement === MARKER.OUTSIDE_CONTRACT) && (
                  <Button onClick={() => { setBatchMarkerSelected({}); setShowBatchMarkerModal(true); }}>批量更改标记</Button>
                )}
                <Button onClick={handleImportItems}>导入</Button>
              </>
            )}
            <Button onClick={handleExportItems}>导出</Button>
            {!readOnly && (
              <Button
                variant="danger"
                disabled={selectedCount === 0}
                onClick={() => setShowBatchDeleteModal(true)}
              >
                {'批量删除' + (selectedCount > 0 ? ` (${selectedCount})` : '')}
              </Button>
            )}
          </div>
          {/* 需求⑥：清单分段 = 导航类控件（button 分段组，带图标+文字，非下拉：
              不新增页内 combobox）。「未完成」仅行过滤，列与表头与「全部」完全一致。 */}
          <div className="toolbar-right">
            <div className="segmented" role="group" aria-label="清单分段">
              <button
                type="button"
                className={'segmented-item segmented-item-icon' + (segment === ITEMS_SEGMENT_ALL ? ' active' : '')}
                aria-pressed={segment === ITEMS_SEGMENT_ALL}
                onClick={() => handleSegmentChange(ITEMS_SEGMENT_ALL)}
              >
                <IconListView size={14} />
                <span>全部</span>
              </button>
              <button
                type="button"
                className={'segmented-item segmented-item-icon' + (segment === ITEMS_SEGMENT_PENDING ? ' active' : '')}
                aria-pressed={segment === ITEMS_SEGMENT_PENDING}
                onClick={() => handleSegmentChange(ITEMS_SEGMENT_PENDING)}
              >
                <IconGauge size={14} />
                <span>未完成</span>
              </button>
            </div>
          </div>
        </div>

        {/* 操作反馈（行内录入校验 / 成功提示 / 批量弹窗失败）统一走全局悬浮 Toast，见 components/Toast.jsx */}

        {!showGrid ? (
          <EmptyState title="暂无清单项，点击导入或手动添加" />
        ) : pendingAllDone ? (
          <EmptyState title="全部清单项已发完且已装完" description="「未完成」分段下暂无需要跟进的设备" />
        ) : (
          <div className="table-wrap table-wrap-scroll" ref={itemTableRef}>
            <table className="item-table items-grid" ref={gridTableRef}>
              {/* 列宽 = colgroup 百分比合计 100% + table-layout:fixed（global.css）——
                  宽屏摊满免横滚、窄屏按比例缩；复选框/操作列固定，其余可拖持久化 */}
              <colgroup>
                {ITEMS_GRID_COLUMNS.map((col) => (
                  <col key={col.key} style={{ width: gridColWidth(col) + '%' }} />
                ))}
              </colgroup>
              <thead>
                {/* 对齐（2026-12-30 11:52 定稿）：复选框居中；序号/单位由居中改左；
                    数量与金额列右；表头随单元格同向；超宽 … 截断 + 悬停全文（TruncatedText） */}
                <tr>
                  <th className="col-check">
                    <Checkbox
                      checked={allSelectableChecked}
                      indeterminate={someSelectableChecked && !allSelectableChecked}
                      disabled={readOnly}
                      label="全选可删除的清单项"
                      title={readOnly ? '项目已归档，不可修改' : undefined}
                      onChange={handleToggleSelectAll}
                    />
                  </th>
                  <th><TruncatedText text="序号" />{gridResizeHandle(IG.no)}</th>
                  <th><TruncatedText text="系统分类" />{gridResizeHandle(IG.cat)}</th>
                  <th><TruncatedText text="设备名称" />{gridResizeHandle(IG.name)}</th>
                  <th><TruncatedText text="规格型号" />{gridResizeHandle(IG.spec)}</th>
                  <th><TruncatedText text="单位" />{gridResizeHandle(IG.unit)}</th>
                  <th className="col-right"><TruncatedText text="合同数量" />{gridResizeHandle(IG.qty)}</th>
                  <th className="col-right"><TruncatedText text="单价" />{gridResizeHandle(IG.price)}</th>
                  <th className="col-right"><TruncatedText text="总价" />{gridResizeHandle(IG.total)}</th>
                  <th className="col-right"><TruncatedText text="已发货" />{gridResizeHandle(IG.ship)}</th>
                  <th className="col-right"><TruncatedText text="已安装" />{gridResizeHandle(IG.inst)}</th>
                  <th><TruncatedText text="备注" />{gridResizeHandle(IG.remark)}</th>
                  <th className="col-actions"><TruncatedText text="操作" /></th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map(({ item, idx }) => {
                  const shipped = shippedMap[item.id] || 0;
                  const installed = installedMap[item.id] || 0;
                  if (item.id === editingRowId) {
                    return renderEditingRow(item, idx);
                  }
                  const markerInfo = getItemMarkerInfo(item.is_supplement);
                  return (
                    <tr
                      key={item.id}
                      data-item-id={item.id}
                      className={item.id === flashItemId ? 'row-flash' : undefined}
                      style={{
                        ...(markerInfo.bgColor ? { background: markerInfo.bgColor } : undefined),
                        ...(batchDeleteSelected[item.id] ? { background: '#ffebee' } : undefined),
                      }}>
                      <td className="col-check">
                        <div className="cell c">
                          {shipped > 0 || readOnly ? (
                            <Checkbox
                              disabled
                              checked={false}
                              label={'选择清单项 ' + item.name}
                              title={readOnly ? '项目已归档，不可修改' : '该设备已有发货记录，不能删除'}
                            />
                          ) : (
                            <Checkbox
                              checked={!!batchDeleteSelected[item.id]}
                              label={'选择清单项 ' + item.name}
                              onChange={e => setBatchDeleteSelected(prev => ({ ...prev, [item.id]: e.target.checked }))} />
                          )}
                        </div>
                      </td>
                      <td><div className="cell"><TruncatedText text={String(idx + 1)} /></div></td>
                      <td>
                        <div className="cell">
                          {markerInfo.prefix && <span style={{ color: markerInfo.textColor }}>{markerInfo.prefix}</span>}
                          <TruncatedText text={item.category || ''} placeholder="" />
                        </div>
                      </td>
                      <td><div className="cell"><TruncatedText text={item.name || ''} className="cell-strong" placeholder="" /></div></td>
                      <td><div className="cell"><TruncatedText text={item.spec || ''} className="cell-muted" placeholder="" /></div></td>
                      <td><div className="cell"><TruncatedText text={item.unit || ''} placeholder="" /></div></td>
                      <td className="col-right"><div className="cell r"><TruncatedText text={String(item.quantity == null ? '' : item.quantity)} /></div></td>
                      <td className="col-right"><div className="cell r"><TruncatedText text={formatCurrency(item.unit_price)} /></div></td>
                      <td className="col-right"><div className="cell r"><TruncatedText text={formatCurrency(item.total_price)} /></div></td>
                      <td className="col-right"><div className="cell r"><TruncatedText text={shipped || '-'} /></div></td>
                      <td className="col-right"><div className="cell r"><TruncatedText text={installed || '-'} /></div></td>
                      <td><div className="cell"><TruncatedText text={item.remark || ''} className="cell-muted" placeholder="" /></div></td>
                      <td>
                        {/* ⑦：行内只留「编辑」；「删除」收进工具栏「批量删除」（已发货行复选框禁用天然过滤） */}
                        {!readOnly && (
                          <div className="row-actions">
                            <Button size="sm" onClick={() => startEditItem(item)}>编辑</Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {isEditingNew && renderEditingRow(null, items.length)}
              </tbody>
              {/* 合计 / 产值汇总反映整个合同，只在「全部」段呈现；未完成段为纯行过滤视图 */}
              {segment === ITEMS_SEGMENT_ALL && (
              <tfoot>
                {/* 行 1: 合同内小计 (普通 + 增补) */}
                <tr className="footer-row footer-row-inside">
                  <td colSpan={6} className="col-right">合同内小计 (普通 + 增补)</td>
                  <td className="col-right num">{items.filter(i => i.is_supplement !== 1).reduce((s, i) => s + i.quantity, 0)}</td>
                  <td></td>
                  <td className="col-right num">{formatCurrency(contract.contract_amount)}</td>
                  <td className="col-right num" style={{
                    color: contractShipmentAlarm ? '#c62828' : '#2e7d32',
                  }}>
                    {contractShipmentAlarm && '⚠️ '}
                    {formatCurrency(totalShippedValue)}
                  </td>
                  <td className="col-right num" style={{ color: '#e65100' }}>{formatCurrency(totalInstalledValue)}</td>
                  <td></td>
                  <td></td>
                </tr>
                {/* 行 2: 合同外小计 */}
                <tr className="footer-row footer-row-outside">
                  <td colSpan={6} className="col-right">合同外小计</td>
                  <td className="col-right num">{items.filter(i => i.is_supplement === 1).reduce((s, i) => s + i.quantity, 0)}</td>
                  <td></td>
                  <td className="col-right num">{formatCurrency(outsideSubtotal)}</td>
                  <td className="col-right num">{formatCurrency(outsideShippedValue)}</td>
                  <td className="col-right num">{formatCurrency(outsideInstalledValue)}</td>
                  <td></td>
                  <td></td>
                </tr>
                {/* 行 3: 总计 (含合同外) */}
                <tr className="footer-row footer-row-total">
                  <td colSpan={6} className="col-right">总计 (含合同外)</td>
                  <td className="col-right num">{items.reduce((s, i) => s + i.quantity, 0)}</td>
                  <td></td>
                  <td className="col-right num">{formatCurrency((contract.contract_amount || 0) + (outsideSubtotal || 0))}</td>
                  <td className="col-right num">{formatCurrency(totalShippedValue + outsideShippedValue)}</td>
                  <td className="col-right num">{formatCurrency(totalInstalledValue + outsideInstalledValue)}</td>
                  <td></td>
                  <td></td>
                </tr>
              </tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    );
  }

  /**
   * ⑦ 行内编辑行（新增 / 编辑同一形态）：逐格点击输入，格线上无常驻输入框边框；
   * 整行填完点行尾【保存】才落库，中途【取消】即放弃；Enter/Tab 逐格前进，失焦不保存。
   * src=null 表示表尾新增行。列宽为百分比自适应（colgroup + useColumnWidths 持久化），
   * 行高由 .items-grid 写死，不因提示跳动。
   */
  function renderEditingRow(src, seqIdx) {
    const d = rowDraft;
    const isNew = !src;
    const shipped = src ? (shippedMap[src.id] || 0) : 0;
    const installed = src ? (installedMap[src.id] || 0) : 0;
    const autoTotal = (Number(d.quantity) || 0) * (Number(d.unit_price) || 0);
    const tdCls = (field, extra) => {
      const parts = ['items-td-' + field];
      if (extra) parts.push(extra);
      if (invalidCell === field) parts.push('cell-invalid');
      return parts.join(' ');
    };
    const textInput = (field, cls, opts) => (
      <input
        type="text"
        className={cls ? 'grid-input ' + cls : 'grid-input'}
        data-cell-input={field}
        value={d[field] == null ? '' : d[field]}
        aria-label={opts.label}
        autoFocus={opts.focus ? true : undefined}
        onChange={e => setDraftField(field, e.target.value)}
        onKeyDown={handleGridKeyDown}
      />
    );
    const numInput = (field, step, label) => (
      <input
        type="number"
        min="0"
        step={step}
        className="grid-input num"
        data-cell-input={field}
        value={d[field] == null ? '' : d[field]}
        aria-label={label}
        onChange={e => setDraftField(field, e.target.value)}
        onKeyDown={handleGridKeyDown}
      />
    );
    return (
      <tr
        key={isNew ? '__new__' : src.id}
        data-item-id={isNew ? undefined : src.id}
        className="editing">
        <td className="col-check">
          <div className="cell c">
            {isNew || shipped > 0 || readOnly ? (
              <Checkbox
                disabled
                checked={false}
                label={'选择清单项 ' + (d.name || '新行')}
                title={isNew ? '保存后可选择删除' : readOnly ? '项目已归档，不可修改' : '该设备已有发货记录，不能删除'}
              />
            ) : (
              <Checkbox
                checked={!!batchDeleteSelected[src.id]}
                label={'选择清单项 ' + (d.name || '')}
                onChange={e => setBatchDeleteSelected(prev => ({ ...prev, [src.id]: e.target.checked }))} />
            )}
          </div>
        </td>
        {/* 标记类型收进序号格 ghost 下拉（非原生 select；有发货/安装记录的已有行改标记走应用内确认）；
            序号格随读态改左对齐（2026-12-30 对齐口径） */}
        <td>
          <div className="cell">
            <button
              type="button"
              className="marker-ghost"
              aria-label="标记类型"
              title="标记类型"
              onClick={e => { e.stopPropagation(); setMarkerAnchor(e.currentTarget.getBoundingClientRect()); }}
            >
              <span>{MK_SHORT_LABEL[d.is_supplement] ?? '普通'}</span>
              <span className="caret"><IconChevronRight size={12} /></span>
            </button>
          </div>
        </td>
        <td className={tdCls('category', 'editable')}>{textInput('category', '', { label: '系统分类', focus: false })}</td>
        <td className={tdCls('name', 'editable')}>{textInput('name', '', { label: '设备名称', focus: true })}</td>
        <td className={tdCls('spec', 'editable')}>{textInput('spec', '', { label: '规格型号', focus: false })}</td>
        <td className={tdCls('unit')}>{textInput('unit', '', { label: '单位', focus: false })}</td>
        <td className={tdCls('quantity', 'col-right')}>{numInput('quantity', '0.0001', '合同数量')}</td>
        <td className={tdCls('unit_price', 'col-right')}>{numInput('unit_price', '0.01', '单价')}</td>
        {/* 总价灰底只读：数量 × 单价 自动联动 */}
        <td className="col-right"><div className="cell r ro-total">{formatCurrency(autoTotal)}</div></td>
        <td className="col-right"><div className="cell r">{isNew ? '—' : (shipped || '-')}</div></td>
        <td className="col-right"><div className="cell r">{isNew ? '—' : (installed || '-')}</div></td>
        <td className={tdCls('remark', 'editable')}>{textInput('remark', '', { label: '备注', focus: false })}</td>
        <td>
          <div className="row-actions">
            <Button size="sm" variant="primary" onClick={saveRowEdit}>保存</Button>
            <Button size="sm" onClick={cancelRowEdit}>取消</Button>
          </div>
        </td>
      </tr>
    );
  }

  function renderBatchMarkerModal() {
    if (!showBatchMarkerModal) return null;
    const outsideItems = items.filter(i => i.is_supplement === MARKER.OUTSIDE_CONTRACT);

    const allChecked = outsideItems.length > 0 && outsideItems.every(i => batchMarkerSelected[i.id]);
    const someChecked = outsideItems.some(i => batchMarkerSelected[i.id]);
    const selectedCount = outsideItems.filter(i => batchMarkerSelected[i.id]).length;

    const handleToggleAll = () => {
      const next = { ...batchMarkerSelected };
      const target = !allChecked;
      outsideItems.forEach(i => { next[i.id] = target; });
      setBatchMarkerSelected(next);
    };

    const handleBatchConfirm = async () => {
      const ids = outsideItems.filter(i => batchMarkerSelected[i.id]).map(i => i.id);
      if (ids.length === 0) return;

      // 外转补：sort_order 排在现有增补项后面（渲染层算好起始值传入）
      const existingSupplements = items.filter(i => i.is_supplement === MARKER.SUPPLEMENT);
      const startSortOrder = existingSupplements.length > 0
        ? Math.max(...existingSupplements.map(i => i.sort_order || 0)) + 1
        : 1;

      try {
        // 外转补标记 + sort_order 落库，主进程一个事务
        await window.api.contractItems.bulkMarkSupplement({ ids, contractId, startSortOrder });

        // 外→补后合同金额会变化（合同外→增补），必须重算合同金额。
        await recalcContractAmount();

        setShowBatchMarkerModal(false);
        setBatchMarkerSelected({});
        loadData();
      } catch (e) {
        // 失败不再静默：原因进弹窗顶部固定提示框（本弹窗是手写 overlay，挂载点照清单项弹窗的做法放 .modal-header 内）
        setNotice({ type: 'danger', text: '批量标记失败: ' + (e.message || e) });
      }
    };

    return (
      <div className="modal-overlay">
        <div className="modal-content modal-md" onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <span>批量更改标记 — 合同外 → 增补</span>
            <button className="modal-close" onClick={() => setShowBatchMarkerModal(false)} aria-label="关闭">
              <IconClose size={16} />
            </button>
          </div>
          <div className="modal-body">
          <table className="mini-table">
            <thead>
              <tr>
                <th className="col-check">
                  <input type="checkbox"
                    ref={el => { if (el) el.indeterminate = someChecked && !allChecked; }}
                    checked={allChecked}
                    onChange={handleToggleAll}
                    style={{ width: 'auto' }} />
                </th>
                <th>设备名称</th>
                <th>规格</th>
                <th className="col-right">数量</th>
              </tr>
            </thead>
            <tbody>
              {outsideItems.map(item => (
                <tr key={item.id}>
                  <td className="col-check">
                    <input type="checkbox" checked={!!batchMarkerSelected[item.id]}
                      style={{ width: 'auto' }}
                      onChange={e => setBatchMarkerSelected(prev => ({ ...prev, [item.id]: e.target.checked }))} />
                  </td>
                  <td>{item.name}</td>
                  <td className="cell-muted">{item.spec}</td>
                  <td className="col-right num">{item.quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {outsideItems.length === 0 && <p className="empty-inline">暂无合同外设备</p>}
          <div className="modal-hint">
            已选 {selectedCount} 项
          </div>
          </div>
          <div className="modal-footer">
            <button className="btn" onClick={() => setShowBatchMarkerModal(false)}>取消</button>
            <button className="btn btn-primary" onClick={handleBatchConfirm} disabled={selectedCount === 0}>确认</button>
          </div>
        </div>
      </div>
    );
  }

  function renderBatchDeleteConfirmModal() {
    if (!showBatchDeleteModal) return null;

    const deletableItems = items.filter(i => batchDeleteSelected[i.id] && !shippedMap[i.id]);
    const skippedItems = items.filter(i => batchDeleteSelected[i.id] && shippedMap[i.id]);

    return (
      <Modal
        title="批量删除清单项"
        size="md"
        onClose={() => setShowBatchDeleteModal(false)}
        footer={
          <div className="modal-footer">
            <Button onClick={() => setShowBatchDeleteModal(false)}>取消</Button>
            <Button
              variant="danger"
              onClick={handleBatchDeleteItems}
              disabled={deletableItems.length === 0}
            >
              确认删除 ({deletableItems.length})
            </Button>
          </div>
        }
      >
        <p className="danger-text" style={{ marginBottom: 'var(--space-2)' }}>
          确定要删除以下 {deletableItems.length} 项设备吗？此操作不可恢复。
        </p>

        {skippedItems.length > 0 && (
          <p className="warning-text" style={{ marginBottom: 'var(--space-2)' }}>
            以下 {skippedItems.length} 项已有发货记录，将被自动跳过：{skippedItems.map(i => i.name).join('、')}
          </p>
        )}

        <table className="mini-table">
          <thead>
            <tr>
              <th>设备名称</th>
              <th>规格</th>
              <th className="col-right">数量</th>
              <th className="col-right">总价</th>
            </tr>
          </thead>
          <tbody>
            {deletableItems.map(item => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td className="cell-muted">{item.spec || '-'}</td>
                <td className="col-right num">{item.quantity}</td>
                <td className="col-right num">{formatCurrency(item.total_price)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {deletableItems.length === 0 && (
          <p className="empty-inline">
            没有可删除的项目（所选项目均已有发货记录）
          </p>
        )}
      </Modal>
    );
  }
}
