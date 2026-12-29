import React, { useState, useEffect, useCallback } from 'react';
import AcceptanceUploadModal from './AcceptanceUploadModal';
import DataTable, { TruncatedText } from './DataTable';
import RecordDrawer from './RecordDrawer';
import AttachmentCell, { useAttachmentSelection } from './RecordAttachments';
import ImageViewer from './ImageViewer';
import Button from './ui/Button';
import { formatCurrency as formatPlainAmount } from '../utils/recordAmounts';
import EmptyState from './ui/EmptyState';
import ConfirmDialog from './ui/ConfirmDialog';
import InlineNotice, { useNotice } from './InlineNotice';

/**
 * AcceptanceWorkbench — 验收上传工作台
 *
 * 一个组件服务三个工作台（发货验收上传 / 安装验收上传 / 外协结算上传），
 * 按 sourceType 参数化：状态字段、金额口径、日期字段不同。
 *
 * 页面只有一列清单：上传日期 / 关联金额 / 关联日期 / 备注 / 操作。
 * 刻意**不显示**：待处理记录区、单据条数统计、关联记录数、关联记录摘要 ——
 * 这些都在「新建上传单」弹窗里由用户按需选择。
 *
 * 列表用通用表格（DataTable）：左侧复选框列 + 表头全选、列宽可拖拽、吸顶表头。
 * 点单行打开右侧只读抽屉（RecordDrawer），展示单条单据的全部内容
 * （基本信息 + 附件，附件可勾选批量下载到所选文件夹——原文件直落，不打包 zip）。
 * 列表里不显示附件列，也不再有「查看附件」按钮 —— 抽屉取代了它。
 *
 * ⚠️ 本页**没有批量导出接口**（导出入口在发货 / 安装 / 外协记录页），
 * 复选框列只做选择状态与全选（工具栏不再显示条数提示），不新增任何 IPC。
 */
function formatCurrency(n) {
  return '¥' + Number(n || 0).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatRange(from, to) {
  if (!from) return '-';
  if (!to || from === to) return from;
  return `${from}~${to}`;
}

/**
 * 实际结算金额 = 施工金额 + 采购金额（与上传单弹窗里那个只读字段同口径）。
 * 不入库 —— 列表与抽屉都现算，避免第三个值与两个输入不一致。
 */
function settledAmount(upload) {
  if (!upload) return 0;
  return (Number(upload.construction_amount) || 0) + (Number(upload.purchase_amount) || 0);
}

/**
 * 验收上传单列定义。
 * 附件列下线（附件在抽屉里看）；备注列固定放在操作列前一格。
 * 宽度是百分比：可拖拽列合计 80%，剩下 20% 留给 DataTable 自动加的
 * 复选框列（4%，固定不可拖）与操作列（16%，固定不可拖）。
 *
 * 施工金额 / 采购金额 / 实际结算金额 三列**只在外协结算上传出现** ——
 * 发货 / 安装验收上传没有「施工 / 采购金额」这个概念，加三列 ¥0.00 只是噪音。
 * 三列插在「关联日期」之后、「备注」之前。
 */
const UPLOAD_COLUMNS_BASE = [
  {
    key: 'upload_date',
    title: '上传日期',
    width: 16,
    render: (u) => u.upload_date,
  },
  {
    key: 'total_amount',
    title: '关联金额',
    width: 16,
    align: 'right',
    render: (u) => <span className="num">{formatCurrency(u.total_amount)}</span>,
  },
  {
    key: 'date_range',
    title: '关联日期',
    width: 20,
    render: (u) => formatRange(u.date_from, u.date_to),
  },
];

/** 施工 / 采购 / 实际结算三个金额列（外协来源专有）。 */
const UPLOAD_AMOUNT_COLUMNS = [
  {
    key: 'construction_amount',
    title: '施工金额',
    width: 11,
    align: 'right',
    render: (u) => <TruncatedText text={formatCurrency(u.construction_amount)} />,
  },
  {
    key: 'purchase_amount',
    title: '采购金额',
    width: 11,
    align: 'right',
    render: (u) => <TruncatedText text={formatCurrency(u.purchase_amount)} />,
  },
  {
    key: 'settled_amount',
    title: '实际结算金额',
    width: 11,
    align: 'right',
    render: (u) => <TruncatedText text={formatCurrency(settledAmount(u))} />,
  },
];

/** 备注列（两种来源都要，宽度不同）。 */
const UPLOAD_REMARK_COLUMN = (width) => ({
  key: 'remark',
  title: '备注',
  width,
  render: (u) => <TruncatedText text={u.remark} />,
});

/**
 * 按来源拼列：外协 → 上传日期 | 关联金额 | 关联日期 | 施工金额 | 采购金额 | 实际结算金额 | 备注
 * 发货 / 安装 → 上传日期 | 关联金额 | 关联日期 | 备注（保持原样，不加噪音列）
 *
 * 可拖拽列合计恒为 80%（复选框 4% + 操作 16% 为固定列）。
 */
export function buildUploadColumns(sourceType) {
  if (sourceType === 'outsource') {
    return [
      { ...UPLOAD_COLUMNS_BASE[0], width: 12 },
      { ...UPLOAD_COLUMNS_BASE[1], width: 11 },
      { ...UPLOAD_COLUMNS_BASE[2], width: 12 },
      ...UPLOAD_AMOUNT_COLUMNS,
      UPLOAD_REMARK_COLUMN(12),
    ];
  }
  return [...UPLOAD_COLUMNS_BASE, UPLOAD_REMARK_COLUMN(28)];
}

export default function AcceptanceWorkbench({ contractId, sourceType, onDataChange, readOnly = false }) {
  const [uploads, setUploads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  // 详情抽屉（点单行打开，只读）
  const [drawerUploadId, setDrawerUploadId] = useState(null);
  // 列表勾选（只做选择状态与全选；本页没有批量导出接口）
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  // 外协总实际发生成本：该项目全部外协结算上传单据的「施工金额 + 采购金额」总额
  // （实际结算金额是派生值，不入库；这里由主进程按现存单据实时求和）
  const [actualCostTotal, setActualCostTotal] = useState(0);

  // 删除确认弹窗的目标（应用内确认弹窗，替代浏览器原生确认框）
  const [deleteTarget, setDeleteTarget] = useState(null);
  // 非阻塞内联提示条（替代会冻结 <dialog> 焦点的 window.alert）—— 见 components/InlineNotice.jsx
  const [notice, setNotice] = useNotice();
  const renderNotice = () => <InlineNotice notice={notice} onClose={() => setNotice(null)} />;
  // 大图预览（抽屉里点附件名看图片）
  const [imageViewer, setImageViewer] = useState({ visible: false, images: [], startIndex: 0 });

  // 多选附件（打包 zip 下载）的选择状态
  const attachmentSelection = useAttachmentSelection();

  // DataTable 用的勾选状态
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
  const drawerUpload = uploads.find((u) => u.id === drawerUploadId) || null;
  const drawerAttachments = drawerUpload ? (drawerUpload.attachments || []) : [];
  const drawerImages = drawerAttachments.filter((a) => a.file_type === 'image');
  // 抽屉附件点击查看：图片复用大图预览，其余（PDF / Word）交给系统默认程序打开
  // （shell.openPath 走既有通道，主进程仍按 data 目录边界校验路径）
  const handlePreviewAttachment = (attachment) => {
    if (!attachment) return;
    if (attachment.file_type === 'image') {
      const index = Math.max(0, drawerImages.findIndex((a) => a.id === attachment.id));
      setImageViewer({
        visible: true,
        images: drawerImages.map((a) => ({ path: a.file_path, name: a.original_name })),
        startIndex: index,
      });
      return;
    }
    Promise.resolve(window.api.shell.openPath(attachment.file_path)).catch((e) => {
      setNotice({ type: 'danger', text: '打开附件失败: ' + (e.message || e) });
    });
  };



  const loadData = useCallback(async () => {
    try {
      setNotice(null);
      const rows = await window.api.acceptanceUpload.list({ contractId, sourceType });
      setUploads(rows || []);
      // 外协来源才需要「外协总实际发生成本」（发货 / 安装验收上传不参与）
      if (sourceType === 'outsource') {
        const total = await window.api.acceptanceUpload.actualCostTotal({ contractId, sourceType });
        setActualCostTotal(Number(total && total.total) || 0);
      } else {
        setActualCostTotal(0);
      }
    } catch (e) {
      setNotice({ type: 'danger', text: e.message || String(e) });
    } finally {
      setLoading(false);
    }
  }, [contractId, sourceType]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleSaved = async () => {
    setShowModal(false);
    setEditing(null);
    await loadData();
    try { await onDataChange?.(); } catch { /* 统计刷新失败不阻断 */ }
  };

  /** 删除验收上传单（真正的删除动作）：二次确认由应用内确认弹窗完成。 */
  const handleDelete = async (upload) => {
    try {
      await window.api.acceptanceUpload.remove({ uploadId: upload.id });
      await loadData();
      try { await onDataChange?.(); } catch { /* 统计刷新失败不阻断 */ }
    } catch (e) {
      setNotice({ type: 'danger', text: '删除失败: ' + (e.message || e) });
    }
  };

  /** 点「删除」→ 弹应用内确认弹窗（取消 / 关闭 / 遮罩 / Esc 一律不删）。 */
  const requestDeleteUpload = (upload) => {
    const count = (upload.record_ids || []).length;
    setDeleteTarget({ upload, count });
  };

  // 附件变化后刷新列表（抽屉只读，这里只是兜底刷新）
  const handleAttachmentChanged = () => { loadData(); };

  // 批量下载：每次弹系统目录选择框，勾选的附件原文件直落进所选文件夹（不打包 zip）
  const handleBatchDownload = async () => {
    const entries = attachmentSelection.entries;
    if (entries.length === 0) return;
    try {
      const out = await window.api.file.downloadToDirectory({ entries });
      if (out) {
        const count = (out.saved || []).length;
        attachmentSelection.clear();
        setNotice({ type: 'info', text: `已下载 ${count} 个文件到所选文件夹` });
      }
    } catch (e) {
      setNotice({ type: 'danger', text: '批量下载失败: ' + (e.message || e) });
    }
  };

  const openEdit = (upload) => {
    setEditing({
      ...upload,
      record_ids: upload.record_ids || [],
      attachments: upload.attachments || [],
    });
    setShowModal(true);
  };

  /** 列定义里的操作列要在最后，且不可拖拽（固定宽度）。 */
  const uploadColumns = [
    ...buildUploadColumns(sourceType),
    {
      key: 'ops',
      title: '操作',
      width: 16,
      resizable: false,
      render: (u) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          {!readOnly && <Button size="sm" onClick={() => openEdit(u)}>编辑</Button>}
          {!readOnly && <Button size="sm" variant="danger" onClick={() => requestDeleteUpload(u)}>删除</Button>}
        </div>
      ),
    },
  ];

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-left">
          {!readOnly && (
            <Button
              variant="primary"
              onClick={() => { setEditing(null); setShowModal(true); }}
            >
              新增验收上传单
            </Button>
          )}
          {sourceType === 'outsource' && (
            <span style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>
              外协总实际发生成本: <strong style={{ color: '#e65100' }}>{formatPlainAmount(actualCostTotal)}</strong>
            </span>
          )}
        </div>
      </div>

      {!drawerUpload && renderNotice()}

      {loading ? (
        <div className="card loading-state">加载中...</div>
      ) : uploads.length === 0 ? (
        <EmptyState
          title={readOnly ? '还没有上传单' : '还没有上传单，点击「新增验收上传单」开始'}
        />
      ) : (
        /* 记录列表：通用表格（可拖拽列宽 / 复选框勾选）· 点单行打开只读抽屉 */
        <DataTable
          tableId={`acceptance-uploads-${sourceType}`}
          columns={uploadColumns}
          rows={uploads}
          rowKey="id"
          selectable
          selection={selection}
          onRowClick={(u) => { attachmentSelection.clear(); setDrawerUploadId(u.id); }}
          testId="acceptance-table"
        />
      )}

      {showModal && (
        <AcceptanceUploadModal
          mode={editing ? 'edit' : 'create'}
          initial={editing}
          contractId={contractId}
          sourceType={sourceType}
          onClose={() => { setShowModal(false); setEditing(null); }}
          onSaved={handleSaved}
          onAttachmentsChanged={handleAttachmentChanged}
          readOnly={readOnly}
        />
      )}

      {drawerUpload && (
        <RecordDrawer
          open
          title="验收单详情"
          onClose={() => setDrawerUploadId(null)}
        >
          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">基本信息</h4>
            <table className="detail-table">
              <tbody>
                <tr><td>上传日期</td><td>{drawerUpload.upload_date}</td></tr>
                <tr><td>关联金额</td><td>{formatCurrency(drawerUpload.total_amount)}</td></tr>
                <tr><td>关联日期</td><td>{formatRange(drawerUpload.date_from, drawerUpload.date_to)}</td></tr>
                {/* 施工 / 采购 / 实际结算金额：只在外协结算上传有这三个概念 */}
                {sourceType === 'outsource' && (
                  <>
                    <tr><td>施工金额</td><td>{formatCurrency(drawerUpload.construction_amount)}</td></tr>
                    <tr><td>采购金额</td><td>{formatCurrency(drawerUpload.purchase_amount)}</td></tr>
                    <tr><td>实际结算金额</td><td>{formatCurrency(settledAmount(drawerUpload))}</td></tr>
                  </>
                )}
                <tr><td>备注</td><td>{drawerUpload.remark || '-'}</td></tr>
                <tr>
                  <td>关联记录</td>
                  <td>{(drawerUpload.record_ids || []).length} 条</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <div className="record-drawer-section-head">
              <h4 className="record-drawer-section-title">附件</h4>
              <Button size="sm" disabled={attachmentSelection.count === 0} onClick={handleBatchDownload}>
                批量下载 ({attachmentSelection.count})
              </Button>
            </div>
            {renderNotice()}
            <AttachmentCell
              attachments={drawerAttachments}
              sourceType="acceptance_upload"
              onPreview={handlePreviewAttachment}
              sourceId={drawerUpload.id}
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
          onClose={() => setImageViewer((prev) => ({ ...prev, visible: false }))}
        />
      )}

      {/* 删除确认弹窗：取消 / 关闭 / 遮罩 / Esc 一律视为取消，不删数据 */}
      {deleteTarget && (
        <ConfirmDialog
          open
          title="删除验收上传单"
          message={<>确定删除 <strong>此上传单</strong> 吗？</>}
          detail={
            deleteTarget.count > 0
              ? `关联的 ${deleteTarget.count} 条记录将回退为「未确认 / 未结算」，此操作不可恢复。`
              : '此操作不可恢复。'
          }
          confirmText="确认删除"
          onConfirm={() => {
            const upload = deleteTarget.upload;
            setDeleteTarget(null);
            handleDelete(upload);
          }}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
