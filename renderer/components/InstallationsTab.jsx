import React, { useState, useEffect } from 'react';
import DataTable, { TruncatedText } from './DataTable';
import RecordDrawer from './RecordDrawer';
import RecordThumbnails from './RecordThumbnails';
import ImageViewer from './ImageViewer';
import { MARKER, getItemMarkerInfo, getMarkerGroupOrder } from '../utils/marker';
import { sumRecordValue, formatCurrency } from '../utils/recordAmounts';
import DeviceDetailCell from './DeviceDetailCell';
import { IconAlert, IconInfo } from './Icons';
import Modal from './ui/Modal';
import Button from './ui/Button';
import ConfirmDialog from './ui/ConfirmDialog';
import { useNotice } from './Toast';
import { downloadImagesToDirectory } from '../utils/batchDownload';

import { useRecordFlash } from '../hooks/useRecordFlash';
import { formatDeviceLine } from '../utils/formatDeviceLine';
/**
 * 安装记录列表页。
 * 需求③（2026-12-30）：新增 / 编辑安装都改走整页表单路由（onOpenForm 由 ContractDetail 注入），
 * 本页只保留列表、只读抽屉与导入导出；录入表单见 pages/forms/InstallationFormPage。
 */
export default function InstallationsTab({ contractId, items, onDataChange, readOnly = false, onOpenForm }) {
  const [records, setRecords] = useState([]);
  const [recordItems, setRecordItems] = useState({});
  const [attachmentsMap, setAttachments] = useState({});
  // 详情抽屉：点单行打开（只读）
  const [drawerId, setDrawerId] = useState(null);
  // 列表勾选：驱动批量导出
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  // Batch import state
  const [showImportPreview, setShowImportPreview] = useState(false);
  const [importPreview, setImportPreview] = useState(null);

  // Image viewer state
  const [imageViewer, setImageViewer] = useState({ visible: false, images: [], startIndex: 0 });

  // 删除确认弹窗的目标（应用内确认弹窗，替代浏览器原生确认框）
  // kind: 'record'（图片删除已随整页表单迁走）
  const [deleteTarget, setDeleteTarget] = useState(null);

  // 非阻塞悬浮提醒（替代会冻结 <dialog> 焦点的 window.alert）：{ type: 'info' | 'danger', text: string }
  // 顶部居中、统一 3 秒自动淡出（含 danger）—— 形态与实现见 components/Toast.jsx
  const [notice, setNotice] = useNotice();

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
  // 这条记录的合计金额（与整页表单合计、列表金额列同一个取值函数）
  const drawerAmount = sumRecordValue(drawerRecord ? (recordItems[drawerRecord.id] || []) : []);


  // 保存后需要滚动定位并短暂高亮的安装记录 id + 列表容器（整页表单 queueFlashId 备份，
  // 返回列表重挂载时从这里取回定位目标；三页共用实现，见 hooks/useRecordFlash.js）
  const { listRef, flashId: flashRecordId } = useRecordFlash('installation', records);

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

  /** 删除安装记录（真正的删除动作）：二次确认由应用内确认弹窗完成。 */
  const handleDelete = async (recordId) => {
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
      setNotice({ type: 'danger', text: '刷新数据失败，请手动刷新页面: ' + (e.message || e) });
    }
  };

  /** 点「删除」→ 弹应用内确认弹窗（取消 / 关闭 / 遮罩 / Esc 一律不删）。 */
  const requestDeleteRecord = (recordId) => {
    setDeleteTarget({ kind: 'record', id: recordId });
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
      setNotice({ type: 'danger', text: '导出项目验收单失败: ' + (e.message || e) });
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
      setNotice({ type: 'danger', text: 'Excel文件为空或格式不正确' });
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
      setNotice({ type: 'danger', text: '未在表头中找到日期列，请确认模板格式（日期列标题需为 YYYY-MM-DD 或 YYYY/MM/DD 格式）' });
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
      setNotice({ type: 'danger', text: '未找到任何有效的安装数据（所有日期列的数量均为空或0）' });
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
      setNotice({ type: 'info', text: `成功导入 ${result.count} 条安装记录` });
      try {
        await Promise.all([loadData(), onDataChange?.()]);
      } catch (e) {
        setNotice({ type: 'danger', text: '刷新数据失败，请手动刷新页面: ' + (e.message || e) });
      }
    } catch (e) {
      setNotice({ type: 'danger', text: '导入失败: ' + (e.message || e) });
    }
  };


  if (records.length === 0 && !showImportPreview) {
    return (
      <div>
        <div className="toolbar toolbar-sticky">
          <div className="toolbar-left">
            {!readOnly && <Button variant="primary" onClick={() => onOpenForm && onOpenForm()}>新增</Button>}
            <Button onClick={handleDownloadTemplate}>下载模板</Button>
            {!readOnly && <Button onClick={handleImportExcel}>导入</Button>}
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
          {!readOnly && <Button size="sm" onClick={() => onOpenForm && onOpenForm(r.id)}>编辑</Button>}
          {!readOnly && <Button size="sm" variant="danger" onClick={() => requestDeleteRecord(r.id)}>删除</Button>}
        </div>
      ),
    },
  ];

  // 「安装验收上传」是独立模块（?tab=installation-accept），这里只看全部安装记录。
  return (
    <div ref={listRef}>
      <div className="toolbar toolbar-sticky">
        <div className="toolbar-left">
          {!readOnly && <Button variant="primary" onClick={() => onOpenForm && onOpenForm()}>新增</Button>}
          <Button onClick={handleExportAcceptance} disabled={selectedIds.size === 0}>
            导出项目验收单
          </Button>
          <Button onClick={handleDownloadTemplate}>下载模板</Button>
          {!readOnly && <Button onClick={handleImportExcel}>导入</Button>}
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
        onRowClick={(r) => setDrawerId(r.id)}
        rowClassName={(r) => (r.id === flashRecordId ? 'row-flash' : undefined)}
        testId="installation-table"
      />

      {showImportPreview && renderImportPreviewModal()}

      {/* 删除确认弹窗：整条安装记录（取消 / 关闭 / 遮罩 / Esc 都只是取消） */}
      {deleteTarget && (
        <ConfirmDialog
          open
          title="删除安装记录"
          message={<>确定删除 <strong>此安装记录</strong> 吗？</>}
          detail="所有附件（PDF 和图片）将一并删除，此操作不可恢复。"
          confirmText="确认删除"
          onConfirm={() => {
            const target = deleteTarget;
            setDeleteTarget(null);
            handleDelete(target.id);
          }}
          onClose={() => setDeleteTarget(null)}
        />
      )}


      {drawerRecord && (
        <RecordDrawer
          open
          title="安装详情"
          onClose={() => setDrawerId(null)}
        >
          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">基本信息</h4>
            <table className="detail-table">
              <tbody>
                <tr><td>安装日期</td><td>{drawerRecord.record_date}</td></tr>
                <tr><td>备注</td><td>{drawerRecord.remark || '-'}</td></tr>
                <tr><td>合计金额</td><td>{formatCurrency(drawerAmount)}</td></tr>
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