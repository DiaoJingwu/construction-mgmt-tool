/**
 * InstallationFormPage —— 安装录入 / 编辑安装 整页表单（需求③ 2026-12-30）
 *
 * 从 InstallationsTab 的安装弹窗整体迁移：校验逻辑、保存链路、service 调用一字不变，
 * 只换承载形态——页头（← 返回 + 取消/保存）→ 头部字段横排（含「引用发货记录」仅新增态）
 * → 现场图片一条（DropZone + 缩略图 + 批量下载）→ 安装明细 8 列网格吃满剩余整屏
 * （表头吸顶、合计吸底，设备名称列吸收剩余宽度）。
 * 引用发货记录 picker、从合同清单选择 picker 维持弹窗形态不变。
 *
 * 纯 props 组件（不碰路由）：contractId / recordId(null=新增) / items / readOnly /
 * onExit / backLabel。保存成功 queueFlashId('installation', id) 后 onExit()，
 * 列表重挂载时自动滚动定位并高亮这条记录。
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import FullPageFormShell from './FullPageFormShell';
import DropZone from '../../components/DropZone';
import { IMAGE_EXTS } from '../../hooks/useDropImport';
import PendingImageGrid from '../../components/PendingImageGrid';
import ImageViewer from '../../components/ImageViewer';
import Modal from '../../components/ui/Modal';
import Button from '../../components/ui/Button';
import Checkbox from '../../components/ui/Checkbox';
import { useNotice } from '../../components/Toast';
import { getItemMarkerInfo } from '../../utils/marker';
import { sumRecordValue, formatCurrency } from '../../utils/recordAmounts';
import { queueFlashId } from '../../hooks/useRecordFlash';
import { downloadImagesToDirectory } from '../../utils/batchDownload';
import { IconClose, IconSearch, IconTrash } from '../../components/Icons';

export default function InstallationFormPage({
  contractId,
  recordId = null,
  items = [],
  readOnly = false,
  onExit,
  backLabel = '返回安装记录',
}) {
  const editingId = recordId || null;

  // Form state（与原弹窗逐字段对应）
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formRemark, setFormRemark] = useState('');
  const [formLines, setFormLines] = useState([]);
  // 待上传图片（保存后挂到这条记录上）；⚠️ 附件（PDF / Word）入口已下线，只保留图片
  const [pendingImages, setPendingImages] = useState([]);
  // 编辑态：该记录已保存的图片附件（删图 = 真删物理文件 + 附件行，沿用原口径）
  const [savedImages, setSavedImages] = useState([]);

  const [loading, setLoading] = useState(!!editingId);
  const [saving, setSaving] = useState(false);

  // 清单选择 picker（维持弹窗形态）
  const [showSelectItems, setShowSelectItems] = useState(false);
  const [availableItems, setAvailableItems] = useState([]);
  const [selectedMap, setSelectedMap] = useState({});
  const [itemSearchTerm, setItemSearchTerm] = useState('');

  // 引用发货记录 picker（维持弹窗形态，仅新增态入口）
  const [showShipmentSelector, setShowShipmentSelector] = useState(false);
  const [availableShipments, setAvailableShipments] = useState([]);
  const [selectedShipmentIds, setSelectedShipmentIds] = useState({});

  const [imageViewer, setImageViewer] = useState({ visible: false, images: [], startIndex: 0 });
  const [, setNotice] = useNotice();

  // 未保存拦截基线：数据装载完成后记一次快照，内容变化即 dirty（法与 ShipmentFormPage 相同）
  const baselineRef = useRef(null);

  const snapshotOf = useCallback(() => JSON.stringify({
    formDate,
    formRemark,
    lines: formLines.map((l) => [l.item_id, l.quantity, l.position]),
    pending: pendingImages.map((f) => f.filePath),
    saved: savedImages.map((a) => a.id),
  }), [formDate, formRemark, formLines, pendingImages, savedImages]);

  useEffect(() => {
    // 加载完成后（含编辑回填）把当前快照立为基线；后续任何改动都会与它不同
    if (loading) return;
    if (baselineRef.current === null) {
      baselineRef.current = snapshotOf();
      return;
    }
    // 用户在输入过程中的变化不动基线
  }, [loading, snapshotOf]);

  const dirty = baselineRef.current !== null && snapshotOf() !== baselineRef.current;

  // 编辑态数据回填（口径与原 handleEdit 一致，逐行子查询合并成带子查询的批查询）
  useEffect(() => {
    if (!editingId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const [installation] = await window.api.db.query(
          'SELECT * FROM installations WHERE id = ?', [editingId]
        );
        if (!installation) { if (!cancelled) setLoading(false); return; }
        const lines = await window.api.db.query(
          `SELECT ii.*, ci.name, ci.spec, ci.unit, ci.unit_price, ci.is_supplement,
                  (SELECT COALESCE(SUM(si2.quantity), 0) FROM shipment_items si2
                   JOIN shipments s2 ON si2.shipment_id = s2.id
                   WHERE s2.contract_id = ? AND si2.item_id = ii.item_id) AS shipped,
                  (SELECT COALESCE(SUM(ii2.quantity), 0) FROM installation_items ii2
                   JOIN installations i2 ON ii2.installation_id = i2.id
                   WHERE i2.contract_id = ? AND ii2.item_id = ii.item_id AND i2.id != ?) AS installed
           FROM installation_items ii
           JOIN installations i ON ii.installation_id = i.id
           JOIN contract_items ci ON ii.item_id = ci.id
           WHERE ii.installation_id = ?`,
          [contractId, contractId, editingId, editingId]
        );
        const atts = await window.api.db.query(
          `SELECT * FROM attachments WHERE source_type = 'installation' AND source_id = ?`,
          [editingId]
        );
        if (cancelled) return;
        setFormDate(installation.record_date);
        setFormRemark(installation.remark || '');
        setFormLines(lines.map((ri) => ({
          item_id: ri.item_id,
          name: ri.name,
          spec: ri.spec || '',
          unit: ri.unit || '',
          shipped: ri.shipped || 0,
          installed: ri.installed || 0,
          unit_price: ri.unit_price || 0,
          quantity: ri.quantity,
          position: ri.remark || '',
          is_supplement: ri.is_supplement,
        })));
        setSavedImages(atts.filter((a) => a.file_type === 'image'));
        setLoading(false);
      } catch (e) {
        if (!cancelled) {
          setNotice({ type: 'danger', text: '加载安装记录失败: ' + (e.message || e) });
          setLoading(false);
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId, contractId]);

  const handleImageClick = (imageAttachments, startIndex) => {
    setImageViewer({
      visible: true,
      images: (imageAttachments || []).map((a) => ({ path: a.file_path, name: a.original_name })),
      startIndex: startIndex || 0,
    });
  };

  const handlePendingImageClick = (images, startIndex) => {
    setImageViewer({
      visible: true,
      images: (images || []).map((f) => ({ path: f.filePath, name: f.name })),
      startIndex: startIndex || 0,
    });
  };

  // 图片区批量下载：本次待上传 + 已保存的图片一并直落所选目录（复用 file:downloadToDirectory）
  const allImages = [
    ...pendingImages.map((f) => ({ file_path: f.filePath, original_name: f.name })),
    ...savedImages,
  ];
  const handleBatchDownload = () => {
    downloadImagesToDirectory(
      allImages,
      (n) => setNotice({ type: 'info', text: `已下载 ${n} 张图片到所选文件夹` }),
      (e) => setNotice({ type: 'danger', text: '批量下载失败: ' + (e.message || e) })
    );
  };

  // 从合同清单选择：仅显示已发货设备（SQL 与原 openSelectItems 一致）
  const openSelectItems = async () => {
    const shippedMap = {};
    (await window.api.db.query(
      `SELECT si.item_id, SUM(si.quantity) as total FROM shipment_items si
       JOIN shipments s ON si.shipment_id = s.id WHERE s.contract_id = ? GROUP BY si.item_id`,
      [contractId]
    )).forEach((r) => { shippedMap[r.item_id] = r.total; });

    const installedMap = {};
    (await window.api.db.query(
      `SELECT ii.item_id, SUM(ii.quantity) as total FROM installation_items ii
       JOIN installations i ON ii.installation_id = i.id WHERE i.contract_id = ? GROUP BY ii.item_id`,
      [contractId]
    )).forEach((r) => { installedMap[r.item_id] = r.total; });

    const available = items
      .filter((item) => (shippedMap[item.id] || 0) > 0)
      .map((item) => ({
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

  // 引用发货记录（仅新增态有入口，SQL 与原弹窗一致）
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
    const selectedIds = Object.keys(selectedShipmentIds).filter((k) => selectedShipmentIds[k]);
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
    )).forEach((r) => { installedMap[r.item_id] = r.total; });

    // Query total shipped quantities for this contract (for display)
    const shippedMap = {};
    (await window.api.db.query(
      `SELECT si.item_id, SUM(si.quantity) as total FROM shipment_items si
       JOIN shipments s ON si.shipment_id = s.id WHERE s.contract_id = ? GROUP BY si.item_id`,
      [contractId]
    )).forEach((r) => { shippedMap[r.item_id] = r.total; });

    const newLines = rows.map((r) => ({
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

  /** 删除一条已保存的图片（无二次确认，沿用原弹窗口径）。 */
  const handleDeleteSavedImage = async (attachment) => {
    try {
      await window.api.file.deleteFile(attachment.file_path);
    } catch {}
    await window.api.attachment.remove({ id: attachment.id });
    setSavedImages((prev) => prev.filter((a) => a.id !== attachment.id));
  };

  /**
   * 把待上传的图片挂到刚保存的记录上。
   * filePath 已经是 data/files 下的相对路径（file.importFiles 一次异步完成
   * 「授权 + 复制」），这里直接建附件记录，不再走 file.saveFile 二次复制。
   */
  const uploadPendingFiles = async (recordId2, images) => {
    for (const file of images || []) {
      try {
        await window.api.attachment.create({
          sourceType: 'installation',
          sourceId: recordId2,
          fileType: 'image',
          filePath: file.filePath,
          originalName: file.name,
        });
      } catch (e) {
        setNotice({ type: 'danger', text: '上传 ' + file.name + ' 失败: ' + (e.message || e) });
      }
    }
  };

  const handleSave = async () => {
    if (!formDate || saving) return;
    const validLines = formLines.filter((l) => l.item_id && l.quantity > 0);
    if (validLines.length === 0) return;

    // Blocking validation: installed qty must not exceed shipped qty（口径与原弹窗一字不变）
    const uniqueItemIds = [...new Set(validLines.map((l) => l.item_id))];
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
      shipRows.forEach((r) => { shippedMap[r.item_id] = r.total; });

      const instRows = await window.api.db.query(
        `SELECT ii2.item_id, COALESCE(SUM(ii2.quantity), 0) as total
         FROM installation_items ii2
         JOIN installations i2 ON ii2.installation_id = i2.id
         WHERE i2.contract_id = ? AND ii2.item_id IN (${placeholders})
         ${excludeClause}
         GROUP BY ii2.item_id`,
        params
      );
      instRows.forEach((r) => { installedMap[r.item_id] = r.total; });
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
      const msg = overflowItems.map((it) =>
        `${it.name}：已发货 ${it.shipped}，已安装 ${it.installed}，本次 ${it.adding}，超出 ${it.overflow}`
      ).join('\n');
      setNotice({ type: 'danger', text: `以下设备安装量超出已发货量，请修改数量后重试：\n\n${msg}` });
      return; // BLOCK save
    }

    // 主表 + 明细在主进程同一事务内落库（替换明细不再有中间态）
    // ⚠️ header 不带 customerConfirmed —— 确认状态只由验收上传单驱动
    const header = {
      recordDate: formDate,
      remark: formRemark,
    };
    const lines = validLines.map((l) => ({
      item_id: l.item_id,
      quantity: l.quantity,
      position: l.position || '',
    }));

    setSaving(true);
    try {
      let targetRecordId = null;
      if (editingId) {
        await window.api.installation.update({ recordId: editingId, header, items: lines });
        targetRecordId = editingId;
      } else {
        const created = await window.api.installation.create({ contractId, header, items: lines });
        targetRecordId = created && created.id ? created.id : null;
      }
      if (targetRecordId) {
        await uploadPendingFiles(targetRecordId, pendingImages);
      }
      // 返回列表后自动滚动定位 + 高亮（模块级备份跨路由存活）
      queueFlashId('installation', targetRecordId);
      onExit?.();
    } catch (e) {
      setNotice({ type: 'danger', text: '保存失败: ' + (e.message || e) });
      setSaving(false);
    }
  };

  const saveDisabled = !formDate || formLines.filter((l) => l.item_id && l.quantity > 0).length === 0;
  const detailLines = formLines.filter((l) => l.item_id);

  if (loading) {
    return (
      <div className="page-content"><div className="card loading-state">加载中...</div></div>
    );
  }

  return (
    <FullPageFormShell
      title={editingId ? '编辑安装' : '安装录入'}
      modeHint={editingId ? '编辑现有安装记录' : '新建 · 保存后即建一条安装记录'}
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
            <label>安装日期 *</label>
            <input type="date" value={formDate} disabled={readOnly} onChange={(e) => setFormDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label>备注</label>
            <input value={formRemark} disabled={readOnly} onChange={(e) => setFormRemark(e.target.value)} placeholder="可选" />
          </div>
          {!readOnly && (
            <div className="form-group">
              <label>&nbsp;</label>
              <div className="picker-inline-actions">
                {!editingId && <Button size="sm" onClick={openShipmentSelector}>引用发货记录</Button>}
                <Button size="sm" onClick={openSelectItems}>从合同清单选择</Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 现场图片：待上传 + 已保存图片共用一条区，右侧「批量下载」文字按钮（无图 disabled）
          ⚠️ 附件（PDF / Word）上传入口已下线 —— 只保留图片。 */}
      <div className="pageform-images">
        <div className="pageform-images-head">
          <span className="lbl">现场图片</span>
          <Button size="sm" disabled={allImages.length === 0} onClick={handleBatchDownload}>批量下载</Button>
        </div>
        {!readOnly && (
          <DropZone
            testId="installation-image-drop-zone"
            label="拖拽图片到此处或点击上传"
            accept={IMAGE_EXTS}
            acceptLabel="图片文件"
            invalidLabel="图片文件"
            pickType="image"
            onFiles={(files) => setPendingImages((prev) => [...prev, ...files])}
            onError={(msg) => setNotice({ type: 'danger', text: msg })}
          />
        )}
        <PendingImageGrid
          images={pendingImages}
          onRemove={(idx) => setPendingImages((prev) => prev.filter((_, i) => i !== idx))}
          onPreview={handlePendingImageClick}
        />
        {editingId && savedImages.length > 0 && (
          <PendingImageGrid
            images={savedImages.map((att) => ({ filePath: att.file_path, name: att.original_name }))}
            onRemove={(idx) => handleDeleteSavedImage(savedImages[idx])}
            onPreview={(imgs, idx) => handleImageClick(
              imgs.map((f) => ({ file_path: f.filePath, original_name: f.name })),
              idx
            )}
            readOnly={readOnly}
          />
        )}
      </div>

      <div className="picker-subhead pageform-subhead">
        <h3 className="picker-subhead-title">安装明细 ({detailLines.length} 项)</h3>
      </div>
      <div className="pageform-gridwrap">
        <table data-testid="installation-form-grid">
          <colgroup>
            {/* 设备名称不设宽：吸收剩余宽度摊满整屏；其余列固定 */}
            <col />
            <col style={{ width: 140 }} />
            <col style={{ width: 64 }} />
            <col style={{ width: 84 }} className="th-num" />
            <col style={{ width: 84 }} className="th-num" />
            <col style={{ width: 110 }} className="th-num" />
            <col style={{ width: 110 }} />
            <col style={{ width: 44 }} />
          </colgroup>
          <thead>
            <tr>
              <th>设备名称</th>
              <th>规格</th>
              <th>单位</th>
              <th className="th-num">已发货</th>
              <th className="th-num">已安装</th>
              <th className="th-num">本次安装</th>
              <th>安装位置</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {detailLines.map((line) => {
              const exceed = line.quantity + line.installed > line.shipped;
              const markerInfo = getItemMarkerInfo(line.is_supplement || 0);
              return (
                <tr
                  key={line.item_id}
                  style={markerInfo.bgColor ? { background: markerInfo.bgColor } : undefined}
                >
                  <td>
                    {markerInfo.prefix && <span style={{ color: markerInfo.textColor }}>{markerInfo.prefix}</span>}
                    <span title={line.name}>{line.name}</span>
                  </td>
                  <td style={{ color: 'var(--color-text-muted)' }}>{line.spec}</td>
                  <td>{line.unit}</td>
                  <td className="num">{line.shipped}</td>
                  <td className="num">{line.installed}</td>
                  <td>
                    {/* 数量输入 + 「超出!」标记锁进单行容器（照原弹窗，global.css .qty-inline） */}
                    <div className="qty-inline">
                      <input
                        type="number"
                        className="cell-input num"
                        style={{ width: 70 }}
                        value={line.quantity || ''}
                        disabled={readOnly}
                        onChange={(e) => {
                          const qty = Number(e.target.value);
                          setFormLines((prev) => prev.map((l) => (l.item_id === line.item_id ? { ...l, quantity: qty } : l)));
                        }}
                        min={0}
                      />
                      {exceed && <span style={{ color: '#c62828', marginLeft: 4 }}>超出!</span>}
                    </div>
                  </td>
                  <td>
                    <input
                      type="text"
                      className="cell-input"
                      style={{ width: 100 }}
                      value={line.position || ''}
                      disabled={readOnly}
                      onChange={(e) => setFormLines((prev) => prev.map((l) => (l.item_id === line.item_id ? { ...l, position: e.target.value } : l)))}
                      placeholder="安装位置"
                    />
                  </td>
                  <td>
                    {!readOnly && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label="移除该行"
                        onClick={() => setFormLines((prev) => prev.filter((l) => l.item_id !== line.item_id))}
                      >
                        <IconTrash size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {detailLines.length === 0 && (
              <tr>
                <td colSpan={8} style={{ color: 'var(--color-text-muted)', textAlign: 'center', height: 80 }}>
                  尚未选择设备，点上方「从合同清单选择」或「引用发货记录」添加明细
                </td>
              </tr>
            )}
          </tbody>
          {detailLines.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={5}>合计金额</td>
                <td className="sum">{formatCurrency(sumRecordValue(detailLines))}</td>
                <td></td>
                <td></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {showSelectItems && renderItemSelector()}
      {showShipmentSelector && renderShipmentSelector()}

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

  /** 引用发货记录 picker —— 维持弹窗形态（代码原样迁自 InstallationsTab）。 */
  function renderShipmentSelector() {
    const handleCheck = (shipmentId, checked) => {
      setSelectedShipmentIds((prev) => ({ ...prev, [shipmentId]: checked }));
    };

    const selectedCount = Object.values(selectedShipmentIds).filter(Boolean).length;
    const allSelected = availableShipments.length > 0 && availableShipments.every((s) => selectedShipmentIds[s.id]);
    const someSelected = availableShipments.some((s) => selectedShipmentIds[s.id]);

    const handleToggleAll = () => {
      const next = { ...selectedShipmentIds };
      const target = !allSelected;
      availableShipments.forEach((s) => { next[s.id] = target; });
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
            <Button variant="primary" onClick={handleConfirmShipmentSelect} disabled={selectedCount === 0}>确认</Button>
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
                {availableShipments.map((s) => (
                  <tr key={s.id}>
                    <td style={{ textAlign: 'center' }}>
                      <Checkbox checked={!!selectedShipmentIds[s.id]} onChange={(e) => handleCheck(s.id, e.target.checked)} label="选择该行" />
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

  /** 从合同清单选择 picker —— 维持弹窗形态（仅显示已发货设备，代码原样迁自 InstallationsTab）。 */
  function renderItemSelector() {
    const handleCheck = (itemId, checked) => {
      setSelectedMap((prev) => ({ ...prev, [itemId]: checked }));
    };

    const handleConfirm = () => {
      const newLines = availableItems
        .filter((a) => selectedMap[a.item_id])
        .map((a) => ({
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
      setFormLines((prev) => {
        const existingIds = new Set(prev.map((l) => l.item_id));
        const merged = [...prev];
        newLines.forEach((line) => {
          if (!existingIds.has(line.item_id)) merged.push(line);
        });
        return merged;
      });
      setSelectedMap({});
      setShowSelectItems(false);
    };

    const filteredItems = availableItems.filter((item) => {
      if (!itemSearchTerm.trim()) return true;
      const kw = itemSearchTerm.trim().toLowerCase();
      return item.name.toLowerCase().includes(kw) || (item.spec || '').toLowerCase().includes(kw);
    });

    const allSelected = filteredItems.length > 0 && filteredItems.every((item) => selectedMap[item.item_id]);
    const someSelected = filteredItems.some((item) => selectedMap[item.item_id]);

    const handleToggleAll = () => {
      const next = { ...selectedMap };
      const target = !allSelected;
      filteredItems.forEach((item) => { next[item.item_id] = target; });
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
              onChange={(e) => setItemSearchTerm(e.target.value)}
            />
            {itemSearchTerm ? (
              <button
                type="button"
                className="search-input-clear"
                aria-label="清空搜索"
                onClick={() => setItemSearchTerm('')}
              >
                <IconClose size={12} />
              </button>
            ) : null}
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
              {filteredItems.map((item) => {
                const marker = getItemMarkerInfo(item.is_supplement);
                return (
                  <tr key={item.item_id} style={marker.bgColor ? { background: marker.bgColor } : undefined}>
                    <td style={{ textAlign: 'center' }}>
                      <Checkbox checked={!!selectedMap[item.item_id]} onChange={(e) => handleCheck(item.item_id, e.target.checked)} label="选择该行" />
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
}
