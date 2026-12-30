import React, { useState, useEffect } from 'react';
import ImageViewer from './ImageViewer';
import DataTable, { TruncatedText } from './DataTable';
import RecordDrawer from './RecordDrawer';
import RecordThumbnails from './RecordThumbnails';
import Button from './ui/Button';
import ConfirmDialog from './ui/ConfirmDialog';
import { useNotice } from './Toast';
import { formatCurrency } from '../utils/recordAmounts';
import { downloadImagesToDirectory } from '../utils/batchDownload';


import { useRecordFlash } from '../hooks/useRecordFlash';

/**
 * 外协记录列表页。
 * 需求③（2026-12-30）：新增 / 编辑外协改走整页表单路由（onOpenForm 由 ContractDetail 注入），
 * 本页只保留列表、只读抽屉、导出与删除；录入表单见 pages/forms/OutsourceFormPage。
 */
export default function OutsourceTab({ contractId, onDataChange, readOnly = false, onOpenForm }) {
  const [orders, setOrders] = useState([]);
  const [orderItems, setOrderItems] = useState({});
  const [attachmentsMap, setAttachments] = useState({});
  // 详情抽屉：点单行打开（只读）
  const [drawerId, setDrawerId] = useState(null);
  // 列表勾选：驱动批量导出
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [imageViewer, setImageViewer] = useState({ visible: false, images: [], startIndex: 0 });

  // 删除确认弹窗的目标（应用内确认弹窗，替代浏览器原生确认框）
  // 图片删除已随整页表单迁走，这里只剩整条记录删除
  const [deleteTargetId, setDeleteTargetId] = useState(null);

  // 非阻塞悬浮提醒（替代会冻结 <dialog> 焦点的 window.alert）：{ type: 'info' | 'danger', text: string }
  // 顶部居中、统一 3 秒自动淡出（含 danger）—— 形态与实现见 components/Toast.jsx
  const [, setNotice] = useNotice();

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

  const [linksMap, setLinksMap] = useState({});

  // 抽屉取数（只读展示用）
  const drawerOrder = orders.find((o) => o.id === drawerId) || null;
  const drawerItems = drawerOrder ? (orderItems[drawerOrder.id] || []) : [];
  const drawerAttachments = drawerOrder ? (attachmentsMap[drawerOrder.id] || []) : [];
  const drawerImages = drawerAttachments.filter((a) => a.file_type === 'image');
  const drawerLinks = drawerOrder ? (linksMap[drawerOrder.id] || []) : [];

  // 保存后需要滚动定位并短暂高亮的外协单 id + 列表容器（三页共用实现，见 hooks/useRecordFlash.js）
  const { listRef, flashId: flashOrderId } = useRecordFlash('outsource', orders);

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

    // 关联记录（外协单 ↔ 安装记录）：列表「关联安装」列与详情抽屉都要用
    const linkRows = await window.api.db.query(
      `SELECT l.order_id, l.source_id, l.sort_order, i.record_date,
              (SELECT COUNT(*) FROM installation_items ii WHERE ii.installation_id = i.id) AS item_count
       FROM outsource_record_links l
       JOIN installations i ON i.id = l.source_id
       WHERE l.source_type = 'installation'
         AND l.order_id IN (SELECT id FROM outsource_orders WHERE contract_id = ?)
       ORDER BY l.order_id, l.sort_order, l.id`,
      [contractId]
    );
    const linkMap = {};
    for (const row of linkRows) {
      if (!linkMap[row.order_id]) linkMap[row.order_id] = [];
      linkMap[row.order_id].push(row);
    }
    setLinksMap(linkMap);
  };

  useEffect(() => { loadData(); }, [contractId]);

  // Batch export handler
  const handleBatchExport = async () => {
    const orderIds = Array.from(selectedIds);
    if (orderIds.length === 0) return;
    try {
      await window.api.excel.generateOutsourceDetail({
        contractId,
        orderIds,
      });
    } catch (e) {
      setNotice({ type: 'danger', text: '导出外协明细失败: ' + (e.message || e) });
    }
  };

  // Delete with attachment cleanup
  /** 删除外协记录（真正的删除动作）：二次确认由应用内确认弹窗完成。 */
  const handleDelete = async (orderId) => {
    const atts = await window.api.db.query(
      `SELECT * FROM attachments WHERE source_type = 'outsource' AND source_id = ?`,
      [orderId]
    );
    for (const att of atts) {
      await window.api.file.deleteFile(att.file_path);
      await window.api.attachment.remove({ id: att.id });
    }

    await window.api.outsource.remove({ orderId });

    setDrawerId(null);
    try {
      await Promise.all([loadData(), onDataChange?.()]);
    } catch (e) {
      setNotice({ type: 'danger', text: '刷新数据失败，请手动刷新页面: ' + (e.message || e) });
    }
  };

  /** 点「删除」→ 弹应用内确认弹窗（取消 / 关闭 / 遮罩 / Esc 一律不删）。 */
  const requestDeleteRecord = (orderId) => {
    setDeleteTargetId(orderId);
  };

  if (orders.length === 0) {
    return (
      <div>
        <div className="toolbar toolbar-sticky">
          <div className="toolbar-left">
            {!readOnly && <Button variant="primary" onClick={() => onOpenForm && onOpenForm()}>新增</Button>}
          </div>
        </div>
        <div className="empty-state"><p>暂无外协记录</p></div>
      </div>
    );
  }

  /**
   * 外协记录列定义。
   * 附件列下线；备注列固定放在操作列前一格。
   * 可拖拽列合计 81%，剩下 19% 留给 DataTable 自动加的复选框列（4%）与操作列（15%）。
   */
  const outsourceColumns = [
    {
      key: 'date',
      title: '日期',
      width: 9,
      render: (o) => <TruncatedText text={o.order_date} />,
    },
    {
      key: 'outsourcer',
      title: '外协单位',
      width: 12,
      render: (o) => <TruncatedText text={o.outsourcer} className="cell-strong" />,
    },
    {
      key: 'amount',
      title: '金额',
      width: 10,
      align: 'right',
      render: (o) => '¥' + formatCurrency(o.total_amount),
    },
    {
      key: 'installation',
      title: '关联安装',
      width: 11,
      render: (o) => {
        const links = linksMap[o.id] || [];
        const text = links.length
          ? links.map((l) => l.record_date).join('、')
          : (o.installation_date || '');
        return (
          <TruncatedText
            text={text}
            className={text ? '' : 'cell-muted'}
          />
        );
      },
    },
    {
      key: 'images',
      title: '图片',
      width: 8,
      render: (o) => (
        <RecordThumbnails
          images={(attachmentsMap[o.id] || []).filter((a) => a.file_type === 'image')}
          onImageClick={handleImageClick}
        />
      ),
    },
    {
      key: 'status',
      title: '状态',
      width: 7,
      render: (o) => (o.is_settled
        ? <span className="tag tag-green">已结算</span>
        : <span className="tag tag-yellow">未结算</span>),
    },
    {
      key: 'remark',
      title: '备注',
      width: 16,
      render: (o) => <TruncatedText text={o.remark} />,
    },
    {
      key: 'ops',
      title: '操作',
      width: 15,
      resizable: false,
      render: (o) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          {!readOnly && <Button size="sm" onClick={() => onOpenForm && onOpenForm(o.id)}>编辑</Button>}
          {!readOnly && <Button size="sm" variant="danger" onClick={() => requestDeleteRecord(o.id)}>删除</Button>}
        </div>
      ),
    },
  ];

  // 「外协结算上传」是独立模块（?tab=outsource-accept），这里只看全部外协记录。
  return (
    <div ref={listRef}>
      <div className="toolbar toolbar-sticky">
        <div className="toolbar-left">
          {!readOnly && <Button variant="primary" onClick={() => onOpenForm && onOpenForm()}>新增</Button>}
          <Button onClick={handleBatchExport} disabled={selectedIds.size === 0}>
            导出外协明细表
          </Button>
          <span style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>
            外协总提出成本: <strong style={{ color: '#e65100' }}>{formatCurrency(orders.reduce((s, o) => s + o.total_amount, 0))}</strong>
          </span>
</div>
      </div>

      {/* 记录列表：通用表格（可拖拽列宽 / 复选框勾选）· 每行一条记录 */}
      <DataTable
        tableId="outsource"
        columns={outsourceColumns}
        rows={orders}
        rowKey="id"
        selectable
        selection={selection}
        onRowClick={(o) => setDrawerId(o.id)}
        rowClassName={(o) => (o.id === flashOrderId ? 'row-flash' : undefined)}
        testId="outsource-table"
      />

      {/* 删除确认弹窗：整条外协记录（取消 / 关闭 / 遮罩 / Esc 都只是取消） */}
      {deleteTargetId != null && (
        <ConfirmDialog
          open
          title="删除外协记录"
          message={<><strong>此外协记录</strong> 确定删除吗？</>}
          detail="所有附件（PDF 和图片）将一并删除，此操作不可恢复。"
          confirmText="确认删除"
          onConfirm={() => {
            const id = deleteTargetId;
            setDeleteTargetId(null);
            handleDelete(id);
          }}
          onClose={() => setDeleteTargetId(null)}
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


      {drawerOrder && (
        <RecordDrawer
          open
          title="外协详情"
          onClose={() => setDrawerId(null)}
        >
          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">基本信息</h4>
            <table className="detail-table">
              <tbody>
                <tr><td>施工日期</td><td>{drawerOrder.order_date}</td></tr>
                <tr><td>外协单位</td><td>{drawerOrder.outsourcer}</td></tr>
                <tr><td>金额</td><td>¥{formatCurrency(drawerOrder.total_amount)}</td></tr>
                <tr><td>备注</td><td>{drawerOrder.remark || '-'}</td></tr>
                <tr>
                  <td>结算状态</td>
                  <td>{drawerOrder.is_settled ? '已结算' : '未结算'}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">设备明细 ({drawerItems.length} 项)</h4>
            <table className="detail-table">
              <thead>
                <tr>
                  <th>类别</th>
                  <th style={{ textAlign: 'left' }}>设备</th>
                  <th>规格</th>
                  <th style={{ textAlign: 'right' }}>数量</th>
                  <th style={{ textAlign: 'right' }}>单价</th>
                  <th>备注</th>
                </tr>
              </thead>
              <tbody>
                {drawerItems.map((it) => (
                  <tr key={it.id}>
                    <td><span className="tag tag-gray">{it.category}</span></td>
                    <td className="cell-ellipsis" title={it.name}>{it.name}</td>
                    <td className="cell-muted cell-ellipsis" title={it.spec || ''}>{it.spec || ''}</td>
                    <td className="col-right num">{it.quantity}</td>
                    <td className="col-right num">{formatCurrency(it.unit_price)}</td>
                    <td className="cell-muted cell-ellipsis" title={it.remark || ''}>{it.remark || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {drawerLinks.length > 0 && (
            <section className="record-drawer-section">
              <h4 className="record-drawer-section-title">关联安装记录 ({drawerLinks.length})</h4>
              <table className="detail-table">
                <tbody>
                  {drawerLinks.map((l) => (
                    <tr key={l.source_id}>
                      <td>安装日期</td>
                      <td>{l.record_date || '-'}</td>
                      <td>{l.item_count || 0} 项</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section className="record-drawer-section">
            <div className="record-drawer-section-head">
              <h4 className="record-drawer-section-title">图片</h4>
              {/* 批量下载：文字按钮、无图置灰；走 file:downloadToDirectory 原文件直落所选文件夹 */}
              <Button
                size="sm"
                disabled={drawerImages.length === 0}
                onClick={() => downloadImagesToDirectory(
                  drawerImages,
                  (n) => setNotice({ type: 'info', text: `已下载 ${n} 张图片到所选文件夹` }),
                  (e) => setNotice({ type: 'danger', text: '批量下载失败: ' + (e.message || e) })
                )}
              >
                批量下载
              </Button>
            </div>
            <RecordThumbnails images={drawerImages} onImageClick={handleImageClick} max={6} />
          </section>

        </RecordDrawer>
      )}
    </div>
  );
}
