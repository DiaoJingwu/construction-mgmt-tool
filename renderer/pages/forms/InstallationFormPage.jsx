/**
 * InstallationFormPage —— 安装录入 / 编辑安装 整页表单（需求③ 2026-12-30）
 *
 * 从 InstallationsTab 的安装弹窗整体迁移：校验逻辑、保存链路、service 调用一字不变，
 * 只换承载形态——页头（标题 + 取消/保存，口径①④：返回钮与模式副标题已撤）→ 头部字段横排（含「引用发货记录」仅新增态）
 * → 现场图片区（口径⑤：区即拖拽靶区，子标题行只留「上传」，修①撤批量下载）
 * → 安装明细 10 列网格吃满剩余整屏（复选框/序号/说明列，表头吸顶、合计吸底，列宽百分比自适应）。
 * 引用发货记录 picker、从合同清单选择 picker 维持弹窗形态不变。
 *
 * 纯 props 组件（不碰路由）：contractId / recordId(null=新增) / items / readOnly /
 * onExit。保存成功 queueFlashId('installation', id) 后 onExit()，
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
import { IconClose, IconSearch } from '../../components/Icons';

export default function InstallationFormPage({
  contractId,
  recordId = null,
  items = [],
  readOnly = false,
  onExit,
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
  // 口径⑨（2026-12-30）：行前复选框 + 子标题行「批量删除」+ 应用内确认（对齐外协先例）
  const [selectedItemIds, setSelectedItemIds] = useState([]);
  const [confirmDelRows, setConfirmDelRows] = useState(false);
  // 口径⑤/修①：图片区即拖拽靶区，「上传」钮复用 DropZone 的选择入口
  const imgPickRef = useRef(null);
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

    // 口径③（2026-12-30）：超量保存仍硬拦截；提示文案改「#行号 名称（超出已发货量 N）」，
    //    行号与明细网格「序号」列一致（detailLines 下标 +1）
    const displayLines = formLines.filter((l) => l.item_id);
    const overflowItems = [];
    displayLines.forEach((line, idx) => {
      if (!(line.quantity > 0)) return;
      const alreadyInstalled = installedMap[line.item_id] || 0;
      const totalShipped = shippedMap[line.item_id] || 0;
      if (alreadyInstalled + line.quantity > totalShipped) {
        overflowItems.push({ seq: idx + 1, name: line.name, overflow: alreadyInstalled + line.quantity - totalShipped });
      }
    });

    if (overflowItems.length > 0) {
      const msg = overflowItems.map((it) => `#${it.seq} ${it.name}（超出已发货量 ${it.overflow}）`).join('；');
      setNotice({ type: 'danger', text: `有 ${overflowItems.length} 行超出，已阻止保存：${msg}` });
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

  /** 口径⑨：行前复选框（勾选态驱动「批量删除」）*/
  const toggleRow = (itemId) => {
    setSelectedItemIds((prev) => (prev.includes(itemId) ? prev.filter((x) => x !== itemId) : prev.concat(itemId)));
  };
  const toggleAllRows = () => {
    setSelectedItemIds((prev) => (prev.length === detailLines.length && detailLines.length > 0 ? [] : detailLines.map((l) => l.item_id)));
  };
  const removeSelectedRows = () => {
    setFormLines((prev) => prev.filter((l) => !selectedItemIds.includes(l.item_id)));
    setSelectedItemIds([]);
  };

  if (loading) {
    return (
      <div className="page-content"><div className="card loading-state">加载中...</div></div>
    );
  }

  return (
    <FullPageFormShell
      title={editingId ? '编辑安装' : '安装录入'}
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

      {/* 现场图片（口径⑤：区即拖拽靶区，无通栏虚线框；修①：子标题行只留「上传」）
          ⚠️ 附件（PDF / Word）上传入口已下线 —— 只保留图片。 */}
      <div className="pageform-zone">
        <div className="pageform-zone-head">
          <span className="lbl">现场图片</span>
          {!readOnly && (
            <div className="za">
              <Button size="sm" onClick={() => imgPickRef.current?.()}>上传</Button>
            </div>
          )}
        </div>
        {!readOnly ? (
          <DropZone
            testId="installation-image-drop-zone"
            variant="region"
            className="pf-region"
            pickRef={imgPickRef}
            label="拖拽图片到本区域即可上传，或点「上传」选择文件"
            accept={IMAGE_EXTS}
            acceptLabel="图片文件"
            invalidLabel="图片文件"
            pickType="image"
            onFiles={(files) => setPendingImages((prev) => [...prev, ...files])}
            onError={(msg) => setNotice({ type: 'danger', text: msg })}
          >
            {pendingImages.length + savedImages.length > 0 ? (
              <>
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
              </>
            ) : null}
          </DropZone>
        ) : (
          <div className="pf-region pf-region-static">
            {editingId && savedImages.length > 0 && (
              <PendingImageGrid
                images={savedImages.map((att) => ({ filePath: att.file_path, name: att.original_name }))}
                onPreview={(imgs, idx) => handleImageClick(
                  imgs.map((f) => ({ file_path: f.filePath, original_name: f.name })),
                  idx
                )}
                readOnly
              />
            )}
          </div>
        )}
      </div>

      <div className="picker-subhead pageform-subhead">
        <h3 className="picker-subhead-title">安装明细 ({detailLines.length} 项)</h3>
        {!readOnly && (
          <div className="picker-subhead-actions">
            <Button size="sm" onClick={() => setConfirmDelRows(true)} disabled={selectedItemIds.length === 0}>
              批量删除
            </Button>
          </div>
        )}
      </div>
      <div className="pageform-gridwrap">
        <table data-testid="installation-form-grid">
          <colgroup>
            {/* 口径⑧：复选框/序号定宽，其余百分比自适应（设备名称 17%，宽屏摊满免横滚），不做拖拽调宽 */}
            <col style={{ width: 36 }} />
            <col style={{ width: 44 }} />
            <col style={{ width: '17%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '5%' }} />
            <col style={{ width: '7%' }} />
            <col style={{ width: '7%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '11%' }} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th className="th-check">
                <Checkbox
                  checked={detailLines.length > 0 && selectedItemIds.length === detailLines.length}
                  indeterminate={selectedItemIds.length > 0 && selectedItemIds.length < detailLines.length}
                  onChange={toggleAllRows}
                  label="选择全部行"
                />
              </th>
              <th>序号</th>
              <th>设备名称</th>
              <th>规格</th>
              <th>单位</th>
              <th>已发货</th>
              <th>已安装</th>
              <th>本次安装</th>
              <th>安装位置</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {detailLines.map((line, i) => {
              const over = (line.installed || 0) + (line.quantity || 0) - (line.shipped || 0);
              const markerInfo = getItemMarkerInfo(line.is_supplement || 0);
              return (
                <tr
                  key={line.item_id}
                  className={over > 0 ? 'row-exceed' : undefined}
                  style={markerInfo.bgColor ? { background: markerInfo.bgColor } : undefined}
                >
                  <td className="cell-check">
                    <Checkbox
                      checked={selectedItemIds.includes(line.item_id)}
                      onChange={() => toggleRow(line.item_id)}
                      label={`选择第 ${i + 1} 行`}
                    />
                  </td>
                  <td className="cell-rownum">{i + 1}</td>
                  <td>
                    {markerInfo.prefix && <span style={{ color: markerInfo.textColor }}>{markerInfo.prefix}</span>}
                    <span title={line.name}>{line.name}</span>
                  </td>
                  <td style={{ color: 'var(--color-text-muted)' }}>{line.spec}</td>
                  <td>{line.unit}</td>
                  <td className="num">{line.shipped}</td>
                  <td className="num">{line.installed}</td>
                  <td>
                    {/* 口径⑦：行内红字「超出!」已撤（裸 hex 一并消除，见测试 T4），提示移入「说明」列 */}
                    <input
                      type="number"
                      className="cell-input num"
                      value={line.quantity || ''}
                      disabled={readOnly}
                      onChange={(e) => {
                        const qty = Number(e.target.value);
                        setFormLines((prev) => prev.map((l) => (l.item_id === line.item_id ? { ...l, quantity: qty } : l)));
                      }}
                      min={0}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      className="cell-input"
                      value={line.position || ''}
                      disabled={readOnly}
                      onChange={(e) => setFormLines((prev) => prev.map((l) => (l.item_id === line.item_id ? { ...l, position: e.target.value } : l)))}
                      placeholder="安装位置"
                    />
                  </td>
                  <td>{over > 0 && <span className="cell-note">超出已发货量 {over}</span>}</td>
                </tr>
              );
            })}
            {detailLines.length === 0 && (
              <tr>
                <td colSpan={10} style={{ color: 'var(--color-text-muted)', textAlign: 'center', height: 80 }}>
                  尚未选择设备，点上方「从合同清单选择」或「引用发货记录」添加明细
                </td>
              </tr>
            )}
          </tbody>
          {detailLines.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={7}>合计金额</td>
                <td className="sum">{formatCurrency(sumRecordValue(detailLines))}</td>
                <td></td>
                <td></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* 口径⑨：批量删除走应用内确认（取消 / ✕ / Esc 不删） */}
      {confirmDelRows && (
        <ConfirmDialog
          open
          title="删除明细行"
          message={<>确定删除选中的 <strong>{selectedItemIds.length}</strong> 行明细吗？</>}
          detail="删除后序号自动重新编号，保存后才写入数据库。"
          confirmText="删除"
          cancelText="取消"
          onConfirm={() => { setConfirmDelRows(false); removeSelectedRows(); }}
          onClose={() => setConfirmDelRows(false)}
        />
      )}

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
