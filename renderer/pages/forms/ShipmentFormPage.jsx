/**
 * ShipmentFormPage —— 发货录入 / 编辑发货 整页表单（需求③ 2026-12-30）
 *
 * 从 ShipmentsTab 的 960px 弹窗整体迁移：校验逻辑、保存链路、service 调用一字不变，
 * 只换承载形态——页头（标题 + 取消/保存，口径①④：返回钮与模式副标题已撤）→ 头部字段横排 →
 * 现场图片区（口径⑤：区即拖拽靶区，子标题行只留「上传」）→ 发货明细 9 列网格吃满剩余整屏
 * （复选框/序号/说明列，表头吸顶、合计吸底，列宽百分比自适应）。
 * 从合同清单选择 picker（弹窗）、运单弹窗（ShipmentExpressModal）维持弹窗不变。
 *
 * 纯 props 组件（不碰路由）：contractId / recordId(null=新增) / items / readOnly /
 * onExit。保存成功 queueFlashId('shipment', id) 后 onExit()，
 * 列表重挂载时自动滚动定位并高亮这条记录。
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import FullPageFormShell from './FullPageFormShell';
import DropZone from '../../components/DropZone';
import { IMAGE_EXTS } from '../../hooks/useDropImport';
import PendingImageGrid from '../../components/PendingImageGrid';
import ImageViewer from '../../components/ImageViewer';
import ShipmentExpressModal from '../../components/ShipmentExpressModal';
import Modal from '../../components/ui/Modal';
import Button from '../../components/ui/Button';
import Checkbox from '../../components/ui/Checkbox';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { useNotice } from '../../components/Toast';
import { getItemMarkerInfo } from '../../utils/marker';
import { sumRecordValue, formatCurrency } from '../../utils/recordAmounts';
import { queueFlashId } from '../../hooks/useRecordFlash';
import { IconClose, IconSearch } from '../../components/Icons';

export default function ShipmentFormPage({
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
  const [formDeliveryDate, setFormDeliveryDate] = useState('');
  const [formServiceEntryDate, setFormServiceEntryDate] = useState('');
  const [pendingImages, setPendingImages] = useState([]);
  // 编辑态：该记录已保存的图片附件（删图 = 真删物理文件 + 附件行，沿用原口径）
  const [savedImages, setSavedImages] = useState([]);
  // 编辑态：该记录的运单（快递单号）列表
  const [expressList, setExpressList] = useState([]);
  const [expressModal, setExpressModal] = useState(null);
  const [deleteExpressTarget, setDeleteExpressTarget] = useState(null);
  const [contactPhone, setContactPhone] = useState('');

  const [loading, setLoading] = useState(!!editingId);
  const [saving, setSaving] = useState(false);

  // 清单选择 picker（维持弹窗形态）
  const [showSelectItems, setShowSelectItems] = useState(false);
  const [availableItems, setAvailableItems] = useState([]);
  const [selectedMap, setSelectedMap] = useState({});
  const [itemSearchTerm, setItemSearchTerm] = useState('');

  const [imageViewer, setImageViewer] = useState({ visible: false, images: [], startIndex: 0 });
  // 口径⑨（2026-12-30）：行前复选框（按 item_id，行唯一）+ 子标题行「批量删除」+ 应用内确认
  const [selectedItemIds, setSelectedItemIds] = useState([]);
  const [confirmDelRows, setConfirmDelRows] = useState(false);
  // 口径⑤/修①：图片区即拖拽靶区，「上传」钮复用 DropZone 的选择入口
  const imgPickRef = useRef(null);
  const [, setNotice] = useNotice();

  // 未保存拦截基线：数据装载完成后记一次快照，内容变化即 dirty
  const baselineRef = useRef(null);

  const snapshotOf = useCallback(() => JSON.stringify({
    formDate, formRemark, formDeliveryDate, formServiceEntryDate,
    lines: formLines.map((l) => [l.item_id, l.quantity]),
    pending: pendingImages.map((f) => f.filePath),
    saved: savedImages.map((a) => a.id),
    express: expressList.map((e) => e.id),
  }), [formDate, formRemark, formDeliveryDate, formServiceEntryDate, formLines, pendingImages, savedImages, expressList]);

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

  const loadExpress = useCallback(async () => {
    if (!editingId) return;
    const expressRows = await window.api.db.query(
      `SELECT e.id, e.express_no, e.carrier, e.remark,
              ei.item_id, ei.quantity AS express_qty,
              ci.name, ci.spec
       FROM shipment_express e
       LEFT JOIN shipment_express_items ei ON ei.express_id = e.id
       LEFT JOIN contract_items ci ON ci.id = ei.item_id
       WHERE e.shipment_id = ?
       ORDER BY e.id, ei.id`,
      [editingId]
    );
    const list = [];
    for (const row of expressRows) {
      let target = list.find((e) => e.id === row.id);
      if (!target) {
        target = { id: row.id, express_no: row.express_no, carrier: row.carrier, remark: row.remark, items: [], goodsSummary: '' };
        list.push(target);
      }
      if (row.item_id != null) {
        target.items.push({ item_id: row.item_id, quantity: row.express_qty, name: row.name, spec: row.spec });
      }
    }
    for (const ex of list) {
      ex.goodsSummary = ex.items.map((it) => `${it.name} ×${it.quantity}`).join('、');
    }
    setExpressList(list);
  }, [editingId]);

  // 编辑态数据回填（口径与原 handleEdit 一致）
  useEffect(() => {
    if (!editingId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const [shipment] = await window.api.db.query('SELECT * FROM shipments WHERE id = ?', [editingId]);
        if (!shipment) { if (!cancelled) setLoading(false); return; }
        const lines = await window.api.db.query(
          `SELECT si.*, ci.name, ci.spec, ci.unit, ci.quantity AS contract_qty, ci.unit_price, ci.is_supplement,
                  (SELECT COALESCE(SUM(si2.quantity), 0) FROM shipment_items si2
                   JOIN shipments s2 ON si2.shipment_id = s2.id
                   WHERE s2.contract_id = ? AND si2.item_id = si.item_id AND s2.id != ?) AS shipped
           FROM shipment_items si
           JOIN shipments s ON si.shipment_id = s.id
           JOIN contract_items ci ON si.item_id = ci.id
           WHERE si.shipment_id = ?`,
          [contractId, editingId, editingId]
        );
        const atts = await window.api.db.query(
          `SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?`,
          [editingId]
        );
        const [contractRow] = await window.api.db.query(
          'SELECT contact_phone FROM contracts WHERE id = ?', [contractId]
        );
        if (cancelled) return;
        setFormDate(shipment.record_date);
        setFormRemark(shipment.remark || '');
        setFormDeliveryDate(shipment.delivery_date || '');
        setFormServiceEntryDate(shipment.service_entry_date || '');
        setFormLines(lines.map((si) => ({
          item_id: si.item_id,
          name: si.name,
          spec: si.spec || '',
          unit: si.unit || '',
          contract_qty: si.contract_qty || 0,
          shipped: si.shipped || 0,
          unit_price: si.unit_price || 0,
          quantity: si.quantity,
          is_supplement: si.is_supplement,
        })));
        setSavedImages(atts.filter((a) => a.file_type === 'image'));
        setContactPhone(contractRow?.contact_phone || '');
        await loadExpress();
        setLoading(false);
      } catch (e) {
        if (!cancelled) {
          setNotice({ type: 'danger', text: '加载发货记录失败: ' + (e.message || e) });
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

  const openSelectItems = async () => {
    const shippedMap = {};
    (await window.api.db.query(
      `SELECT si.item_id, SUM(si.quantity) as total FROM shipment_items si
       JOIN shipments s ON si.shipment_id = s.id WHERE s.contract_id = ? GROUP BY si.item_id`,
      [contractId]
    )).forEach((r) => { shippedMap[r.item_id] = r.total; });

    const available = items.map((item) => ({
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

  /** 删除一条已保存的图片（无二次确认，沿用原口径）。 */
  const handleDeleteSavedImage = async (attachment) => {
    try {
      await window.api.file.deleteFile(attachment.file_path);
    } catch {}
    await window.api.attachment.remove({ id: attachment.id });
    setSavedImages((prev) => prev.filter((a) => a.id !== attachment.id));
  };

  /** 把待上传图片挂到记录上（filePath 已在 data/files，直接建附件行）。 */
  const uploadPendingFiles = async (shipmentId, images) => {
    for (const file of images || []) {
      try {
        await window.api.attachment.create({
          sourceType: 'shipment',
          sourceId: shipmentId,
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

    // Blocking validation: shipped qty must not exceed contract qty（口径不变）
    const uniqueItemIds = [...new Set(validLines.map((l) => l.item_id))];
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
      rows.forEach((r) => { shippedMap[r.item_id] = r.total; });
    }

    // 口径③（2026-12-30）：超量保存仍硬拦截；提示文案改「#行号 名称（超出合同量 N）」，
    //    行号与明细网格「序号」列一致（detailLines 下标 +1）
    const displayLines = formLines.filter((l) => l.item_id);
    const overflowItems = [];
    displayLines.forEach((line, idx) => {
      if (!(line.quantity > 0)) return;
      const alreadyShipped = shippedMap[line.item_id] || 0;
      const contractQty = items.find((it) => it.id === line.item_id)?.quantity || 0;
      if (alreadyShipped + line.quantity > contractQty) {
        overflowItems.push({ seq: idx + 1, name: line.name, overflow: alreadyShipped + line.quantity - contractQty });
      }
    });

    if (overflowItems.length > 0) {
      const msg = overflowItems.map((it) => `#${it.seq} ${it.name}（超出合同量 ${it.overflow}）`).join('；');
      setNotice({ type: 'danger', text: `有 ${overflowItems.length} 行超出，已阻止保存：${msg}` });
      return; // BLOCK save
    }

    // ⚠️ header 不带 customerConfirmed —— 确认状态只由验收上传单驱动
    const header = {
      recordDate: formDate,
      remark: formRemark,
      deliveryDate: formDeliveryDate,
      serviceEntryDate: formServiceEntryDate,
    };
    const lines = validLines.map((l) => ({ item_id: l.item_id, quantity: l.quantity }));

    setSaving(true);
    try {
      let targetShipmentId = null;
      if (editingId) {
        await window.api.shipment.update({ shipmentId: editingId, header, items: lines });
        targetShipmentId = editingId;
      } else {
        const created = await window.api.shipment.create({ contractId, header, items: lines });
        targetShipmentId = created && created.id ? created.id : null;
      }
      if (targetShipmentId) {
        await uploadPendingFiles(targetShipmentId, pendingImages);
      }
      // 返回列表后自动滚动定位 + 高亮（模块级备份跨路由存活）
      queueFlashId('shipment', targetShipmentId);
      onExit?.();
    } catch (e) {
      setNotice({ type: 'danger', text: '保存失败: ' + (e.message || e) });
      setSaving(false);
    }
  };

  // --- 运单（编辑态，逻辑与原弹窗一致） ---

  const getUsedQty = (excludeExpressId) => {
    const used = {};
    for (const ex of expressList) {
      if (excludeExpressId && ex.id === excludeExpressId) continue;
      for (const link of ex.items) {
        used[link.item_id] = (used[link.item_id] || 0) + (Number(link.quantity) || 0);
      }
    }
    return used;
  };

  const getPhoneTail = () => {
    const digits = String(contactPhone || '').replace(/\D/g, '');
    return digits.length >= 4 ? digits.slice(-4) : '';
  };

  const handleSaveExpress = async (payload) => {
    setNotice(null);
    const editing = expressModal && expressModal.express;
    try {
      if (editing) {
        await window.api.express.update({
          id: editing.id,
          expressNo: payload.expressNo,
          carrier: payload.carrier,
          remark: payload.remark,
          items: payload.items,
        });
      } else {
        await window.api.express.create({
          contractId,
          shipmentId: editingId,
          expressNo: payload.expressNo,
          carrier: payload.carrier,
          remark: payload.remark,
          items: payload.items,
        });
      }
      setExpressModal(null);
      await loadExpress();
    } catch (e) {
      setNotice({ type: 'danger', text: '保存运单失败: ' + (e.message || e) });
    }
  };

  const handleRemoveExpress = async (ex) => {
    setNotice(null);
    try {
      await window.api.express.remove({ id: ex.id });
      await loadExpress();
    } catch (e) {
      setNotice({ type: 'danger', text: '删除运单失败: ' + (e.message || e) });
    }
  };

  const handleTrackExpress = async (ex) => {
    setNotice(null);
    try {
      const res = await window.api.express.openTracking({ id: ex.id });
      if (res && res.phoneTail) {
        setNotice({
          type: 'info',
          text: `已打开快递查询页，手机号后四位 ${res.phoneTail} 已复制到剪贴板，请在查询页粘贴。`,
        });
      }
    } catch (e) {
      setNotice({ type: 'danger', text: '打开快递查询页失败: ' + (e.message || e) });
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
      title={editingId ? '编辑发货' : '发货录入'}
      dirty={dirty}
      onExit={onExit}
      onSave={handleSave}
      saveDisabled={saveDisabled || readOnly}
      saving={saving}
    >
      <div className="pageform-fields">
        <div className="ff-grid">
          <div className="form-group">
            <label>发货日期 *</label>
            <input type="date" value={formDate} disabled={readOnly} onChange={(e) => setFormDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label>备注</label>
            <input value={formRemark} disabled={readOnly} onChange={(e) => setFormRemark(e.target.value)} placeholder="可选" />
          </div>
          <div className="form-group">
            <label>设备材料到货日期</label>
            <input type="date" value={formDeliveryDate} disabled={readOnly} onChange={(e) => setFormDeliveryDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label>施工服务进场日期</label>
            <input type="date" value={formServiceEntryDate} disabled={readOnly} onChange={(e) => setFormServiceEntryDate(e.target.value)} />
          </div>
          {!readOnly && (
            <div className="form-group">
              <label>&nbsp;</label>
              <div><Button size="sm" onClick={openSelectItems}>从合同清单选择</Button></div>
            </div>
          )}
        </div>
      </div>

      {/* 现场图片（口径⑤：区即拖拽靶区，无通栏虚线框；修①：子标题行只留「上传」） */}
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
            testId="shipment-image-drop-zone"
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
        <h3 className="picker-subhead-title">发货明细 ({detailLines.length} 项)</h3>
        {!readOnly && (
          <div className="picker-subhead-actions">
            <Button size="sm" onClick={() => setConfirmDelRows(true)} disabled={selectedItemIds.length === 0}>
              批量删除
            </Button>
          </div>
        )}
      </div>
      <div className="pageform-gridwrap">
        <table data-testid="shipment-form-grid">
          <colgroup>
            {/* 口径⑧：复选框/序号定宽，其余百分比自适应（设备名称 22%，宽屏摊满免横滚），不做拖拽调宽 */}
            <col style={{ width: 36 }} />
            <col style={{ width: 44 }} />
            <col style={{ width: '22%' }} />
            <col style={{ width: '13%' }} />
            <col style={{ width: '6%' }} />
            <col style={{ width: '8%' }} />
            <col style={{ width: '8%' }} />
            <col style={{ width: '12%' }} />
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
              <th>合同量</th>
              <th>已发货</th>
              <th>本次数量</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {detailLines.map((line, i) => {
              const over = (line.shipped || 0) + (line.quantity || 0) - (line.contract_qty || 0);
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
                  <td className="num">{line.contract_qty}</td>
                  <td className="num">{line.shipped}</td>
                  <td>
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
                  <td>{over > 0 && <span className="cell-note">超出合同量 {over}</span>}</td>
                </tr>
              );
            })}
            {detailLines.length === 0 && (
              <tr>
                <td colSpan={9} style={{ color: 'var(--color-text-muted)', textAlign: 'center', height: 80 }}>
                  尚未选择设备，点上方「从合同清单选择」添加明细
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
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* 运单（快递单号）：编辑态且有运单才显示；新增态在列表「回填快递单」录入 */}
      {editingId && expressList.length > 0 && (
        <div className="pageform-zone">
          <div className="pageform-zone-head">
            <span className="lbl">运单（快递单号）</span>
          </div>
          <div className="express-row-list">
            {expressList.map((ex) => (
              <div key={ex.id} className="express-row">
                <span className="express-no" title={ex.express_no}>{ex.express_no}</span>
                {ex.carrier
                  ? <span className="tag tag-blue">{ex.carrier}</span>
                  : <span className="tag tag-gray">自动识别</span>}
                <span className="express-goods" title={ex.goodsSummary || ''}>{ex.goodsSummary || '未关联货物'}</span>
                {!readOnly && (
                  <span className="express-actions">
                    <Button size="sm" onClick={() => setExpressModal({ express: ex })}>编辑</Button>
                    <Button size="sm" onClick={() => handleTrackExpress(ex)}>查物流</Button>
                    <Button size="sm" variant="danger" onClick={() => setDeleteExpressTarget(ex)}>删除</Button>
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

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

      {expressModal !== null && (
        <ShipmentExpressModal
          express={expressModal.express}
          items={formLines.filter((l) => l.item_id)}
          usedQty={getUsedQty(expressModal.express?.id)}
          phoneTail={getPhoneTail()}
          onClose={() => setExpressModal(null)}
          onSave={handleSaveExpress}
        />
      )}

      {deleteExpressTarget && (
        <ConfirmDialog
          open
          title="删除运单"
          message={<>确定删除 <strong>运单 {deleteExpressTarget.express_no}</strong> 吗？</>}
          detail="运单与货物的关联将一并删除，此操作不可恢复。"
          confirmText="确认删除"
          onConfirm={() => {
            const target = deleteExpressTarget;
            setDeleteExpressTarget(null);
            handleRemoveExpress(target);
          }}
          onClose={() => setDeleteExpressTarget(null)}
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

  /** 清单选择 picker —— 维持弹窗形态（原型 §一定稿）。 */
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
          contract_qty: a.contract_qty,
          shipped: a.shipped,
          unit_price: a.unit_price,
          quantity: 0,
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
                <th style={{ textAlign: 'right' }}>合同量</th>
                <th style={{ textAlign: 'right' }}>已发货</th>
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
}
