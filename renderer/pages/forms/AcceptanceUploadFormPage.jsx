/**
 * AcceptanceUploadFormPage —— 新增 / 编辑验收上传单 整页表单（需求③ 2026-12-30）
 *
 * 从 AcceptanceUploadModal 整体迁移：校验逻辑、保存链路、service 调用一字不变，
 * 只换承载形态——页头（← 返回 + 取消/保存）→ 头部字段横排（外协来源另加金额三项）→
 * 主区两栏卡片（关联记录区｜上传确认单文件区，各自内滚）。
 * 选择关联记录 picker（RecordPickerModal）维持弹窗不变。
 *
 * 新建与编辑共用一个页面（recordId 为空 = 新增）：
 *   上传日期（新建默认当天）+ 备注 + 关联记录（引用弹窗选）+ 文件（拖拽移入）
 *   施工金额 / 采购金额 / 实际结算金额 —— ⚠️ 仅外协结算来源（sourceType === 'outsource'）
 *   出现；发货 / 安装来源不渲染、不校验、保存入参也不带这两项（后端缺省按 0）。
 *
 * 编辑回填：mount 时按 recordId 调 acceptanceUpload.list 找对应行作为 initial
 * （record_ids / attachments / 金额回填同原弹窗），找不到 → Toast danger + 返回。
 * 保存成功 → onExit()（工作台列表重挂载自动刷新）；失败 → Toast，留在页面。
 *
 * ⚠️ 拖拽 / 点击选中的文件在**主进程一次异步完成**「授权 + 复制进 data/files」，
 *    页面里拿到的已经是 data/files 下的相对路径（filePath），保存时直接引用，
 *    不再二次复制 —— 旧的同步授权通道（sendSync）会卡死渲染进程。
 *
 * 「上传确认单文件」区（实机反馈口径，随迁移原样保留）：
 *   · 每个文件一行、左边一个复选框；
 *   · 区头右侧一个红色「批量删除」按钮：没勾选时置灰禁用，勾选后可点；
 *   · 批量删除**真删**（附件行 + data/files 里的物理文件），不是「前端消失」；
 *   · ⚠️ **行末的「×」移除按钮已下线**，区头也没有「N 个文件」计数 ——
 *     删「刚拖进来还没保存」的文件统一走「勾选 + 批量删除」，
 *     该路径会调 `file:deleteFile` 删掉 data/files 里的物理文件并从待上传列表移除；
 *   · 「已有附件」四个字已下线。
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import FullPageFormShell from './FullPageFormShell';
import RecordPickerModal from '../../components/RecordPickerModal';
import Button from '../../components/ui/Button';
import Checkbox from '../../components/ui/Checkbox';
import DropZone, { DOCUMENT_EXTS } from '../../components/DropZone';
import { useNotice } from '../../components/Toast';
import { formatCurrency } from '../../utils/recordAmounts';

/** 附件类型小字（attachments.file_type 枚举 → 中文标签）。 */
const TYPE_LABEL = { image: '图片', pdf: 'PDF', word: 'Word' };

/**
 * 金额输入的解析：空串 → 0；非数字 / 负数 / 超过两位小数 → null（非法）。
 *
 * 口径与主进程 services/acceptanceUploads.js 的 normalizeAmount 一致：
 * 非负、最多两位小数（按分四舍五入）。
 */
export function parseAmountInput(text) {
  const s = String(text === undefined || text === null ? '' : text).trim();
  if (s === '') return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export default function AcceptanceUploadFormPage({
  contractId,
  recordId = null,
  sourceType,
  readOnly = false,
  onExit,
  backLabel = '返回',
}) {
  const isEdit = !!recordId;
  // 金额三项只属于外协结算来源（与 AcceptanceWorkbench 的列 / 抽屉分支同一判定）
  const isOutsource = sourceType === 'outsource';

  const [uploadDate, setUploadDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [remark, setRemark] = useState('');
  // 施工金额 / 采购金额（手填，存字符串以便输入中间态；保存时转数字）—— 编辑回填
  const [constructionText, setConstructionText] = useState('');
  const [purchaseText, setPurchaseText] = useState('');
  const [recordIds, setRecordIds] = useState([]);
  // 已入库的确认单文件（编辑态才有）
  const [existingFiles, setExistingFiles] = useState([]);
  // 本次新拖入、尚未保存的文件
  const [newFiles, setNewFiles] = useState([]);
  // 勾选待删除的文件：已入库的用 'a<附件id>'，新拖入的用 'n<序号>'
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [candidates, setCandidates] = useState([]);
  const [showPicker, setShowPicker] = useState(false);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  // 页内操作反馈走全局悬浮 Toast
  const [, setNotice] = useNotice();

  // 编辑回填：从 acceptanceUpload.list 找目标行（形态与原弹窗 initial 一致）
  useEffect(() => {
    if (!recordId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const rows = await window.api.acceptanceUpload.list({ contractId, sourceType });
        if (cancelled) return;
        const row = (rows || []).find((r) => r.id === recordId);
        if (!row) {
          setNotice({ type: 'danger', text: '未找到该验收上传单' });
          onExit?.();
          return;
        }
        setUploadDate(row.upload_date);
        setRemark(row.remark || '');
        setConstructionText(row.construction_amount ? String(row.construction_amount) : '');
        setPurchaseText(row.purchase_amount ? String(row.purchase_amount) : '');
        setRecordIds(row.record_ids || []);
        setExistingFiles(row.attachments || []);
        setLoading(false);
      } catch (e) {
        if (!cancelled) {
          setNotice({ type: 'danger', text: e.message || String(e) });
          setLoading(false);
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordId, contractId, sourceType]);

  useEffect(() => {
    let cancelled = false;
    window.api.acceptanceUpload.candidates({
      contractId,
      sourceType,
      uploadId: recordId || undefined,
    }).then(rows => {
      if (!cancelled) setCandidates(rows || []);
    }).catch(e => {
      if (!cancelled) setNotice({ type: 'danger', text: e.message || String(e) });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contractId, sourceType, recordId]);

  // 未保存拦截基线：数据装载完成后记一次快照，内容变化即 dirty（照 ShipmentFormPage 快照法）
  const baselineRef = useRef(null);

  const snapshotOf = useCallback(() => JSON.stringify({
    uploadDate,
    remark,
    constructionText,
    purchaseText,
    recordIds,
    newFiles: newFiles.map((f) => f.filePath),
    existing: existingFiles.map((a) => a.id),
  }), [uploadDate, remark, constructionText, purchaseText, recordIds, newFiles, existingFiles]);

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

  // 拖拽 / 点击选中的文件已由主进程导入 data/files，这里只登记待上传列表。
  const addImported = (files) => {
    if (!files || files.length === 0) return;
    setNewFiles(prev => [
      ...prev,
      ...files.map(f => ({ filePath: f.filePath, name: f.name, fileType: f.fileType })),
    ]);
  };

  const totalFiles = existingFiles.length + newFiles.length;
  // 两个手填金额的解析结果（null = 非法）；实际结算金额 = 两者之和，**不入库**
  // —— 仅外协来源参与解析与校验；发货 / 安装来源没有金额框，恒通过
  const constructionValue = isOutsource ? parseAmountInput(constructionText) : 0;
  const purchaseValue = isOutsource ? parseAmountInput(purchaseText) : 0;
  const amountsValid = !isOutsource || (constructionValue !== null && purchaseValue !== null);
  const settledTotal = (constructionValue || 0) + (purchaseValue || 0);
  const canSave = recordIds.length > 0 && totalFiles > 0 && amountsValid;

  /** 勾选 / 取消勾选一个待删除文件。 */
  const toggleSelected = (key) => {
    setSelectedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /**
   * 批量删除勾选的文件：
   *   · 已入库的确认单文件 → 附件行 + 物理文件一起删（走既有附件删除通道）；
   *   · 新拖入还没保存的 → 物理文件已被复制进 data/files，一并删掉不留孤儿。
   * 没勾选任何文件时**不执行任何删除**。
   */
  const handleBatchDelete = async () => {
    if (selectedKeys.size === 0) return;
    const keys = [...selectedKeys];
    setSelectedKeys(new Set());

    const dropExisting = existingFiles.filter(a => keys.includes('a' + a.id));
    const dropNewIndexes = keys
      .filter(k => k.startsWith('n'))
      .map(k => Number(k.slice(1)))
      .filter(i => Number.isInteger(i) && i >= 0 && i < newFiles.length);
    const dropNew = dropNewIndexes.map(i => newFiles[i]).filter(Boolean);

    for (const att of dropExisting) {
      try {
        await window.api.file.deleteFile(att.file_path);
      } catch {
        // 物理文件可能已不在（不影响删除附件行）
      }
      try {
        await window.api.attachment.remove({ id: att.id });
      } catch (e) {
        setNotice({ type: 'danger', text: '删除失败: ' + (e.message || e) });
      }
    }

    for (const f of dropNew) {
      try {
        await window.api.file.deleteFile(f.filePath);
      } catch {
        // 忽略：文件已不在
      }
    }

    setExistingFiles(prev => prev.filter(a => !dropExisting.some(d => d.id === a.id)));
    setNewFiles(prev => prev.filter((_, idx) => !dropNewIndexes.includes(idx)));
  };

  const handleSave = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    setNotice(null); // 重试保存 = 清掉上一条失败提醒
    try {
      if (isEdit) {
        await window.api.acceptanceUpload.update({
          uploadId: recordId,
          uploadDate,
          remark,
          // 仅外协来源提交金额；其他来源不传，由后端缺省按 0
          ...(isOutsource ? { constructionAmount: constructionValue, purchaseAmount: purchaseValue } : {}),
          recordIds,
          keepAttachmentIds: existingFiles.map(a => a.id),
          addFiles: newFiles.map(f => ({ filePath: f.filePath })),
        });
      } else {
        await window.api.acceptanceUpload.create({
          contractId,
          sourceType,
          uploadDate,
          remark,
          ...(isOutsource ? { constructionAmount: constructionValue, purchaseAmount: purchaseValue } : {}),
          recordIds,
          files: newFiles.map(f => ({ filePath: f.filePath })),
        });
      }
      onExit?.();
    } catch (e) {
      setNotice({ type: 'danger', text: e.message || String(e) });
      setSaving(false);
    }
  };

  const labelOf = (id) => {
    const c = candidates.find(x => x.id === id);
    if (!c) return `记录 #${id}`;
    return `${c.record_date} ${c.label || ''}`.trim();
  };

  /** 该条关联记录的金额（外协单取单金额，发货 / 安装取明细合计）。 */
  const amountOf = (id) => {
    const c = candidates.find(x => x.id === id);
    if (!c) return '-';
    return formatCurrency(c.amount);
  };

  if (loading) {
    return (
      <div className="page-content"><div className="card loading-state">加载中...</div></div>
    );
  }

  return (
    <FullPageFormShell
      title={isEdit ? '编辑验收上传单' : '新增验收上传单'}
      backLabel={backLabel}
      dirty={dirty}
      onExit={onExit}
      onSave={handleSave}
      saveDisabled={!canSave || readOnly}
      saving={saving}
    >
      <div className="pageform-fields">
        <div className="ff-grid">
          <div className="form-group">
            <label>上传日期 *</label>
            <input type="date" value={uploadDate} disabled={readOnly} onChange={e => setUploadDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label>备注</label>
            <input value={remark} disabled={readOnly} onChange={e => setRemark(e.target.value)} placeholder="可选" />
          </div>

          {/* 金额：施工金额 / 采购金额手填，「实际结算金额」= 两者之和（只读、不入库） */}
          {/* ⚠️ 只在外协结算上传出现；发货 / 安装来源整块（含非法值提示）不渲染 */}
          {isOutsource && (
            <>
              <div className="form-group">
                <label>施工金额</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={constructionText}
                  onChange={e => setConstructionText(e.target.value)}
                  disabled={readOnly}
                  placeholder="0.00"
                  aria-label="施工金额"
                />
              </div>
              <div className="form-group">
                <label>采购金额</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={purchaseText}
                  onChange={e => setPurchaseText(e.target.value)}
                  disabled={readOnly}
                  placeholder="0.00"
                  aria-label="采购金额"
                />
              </div>
              <div className="form-group">
                <label>实际结算金额</label>
                <input
                  type="text"
                  className="input-readonly"
                  value={formatCurrency(settledTotal)}
                  readOnly
                  aria-readonly="true"
                  aria-label="实际结算金额"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* 常显派生校验提示（金额格式非法）：常驻校验内容、不是操作反馈提示，维持手写 .alert-block
          形态（豁免口径同导入预览校验块，见 CLAUDE.md / ADR-0007；操作反馈一律走悬浮 Toast）。
          整页表单无 .alert-block 的水平留白样式，临时行内 padding 对齐字段区栏宽。 */}
      {isOutsource && !amountsValid && (
        <div style={{ padding: '0 var(--space-5)' }}>
          <div className="alert-block alert-block-danger" role="alert">
            <span className="alert-block-text">金额必须是不小于 0 的数字，最多两位小数</span>
          </div>
        </div>
      )}

      {/* 主区两栏：关联记录（引用记录走 picker 弹窗，形态不变）｜确认单文件（拖拽 + 勾选批量删除） */}
      <div className="pageform-accept">
        <section className="pageform-accept-section">
          <div className="pageform-accept-head">
            <span>关联记录</span>
            {!readOnly && <Button size="sm" onClick={() => setShowPicker(true)}>选择记录</Button>}
          </div>
          <div className="pageform-accept-body">
            {recordIds.length === 0 ? (
              <div className="cell-muted">尚未选择关联记录</div>
            ) : (
              <ul
                style={{ listStyle: 'none', paddingLeft: 0, margin: 0 }}
              >
                {recordIds.map(id => (
                  <li key={id} className="file-chip">
                    <span className="acc-record-label">{labelOf(id)}</span>
                    <span className="acc-record-amount num">{amountOf(id)}</span>
                    <Button
                      size="sm"
                      onClick={() => setRecordIds(prev => prev.filter(x => x !== id))}
                    >
                      移除
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="pageform-accept-section">
          {/* 区头：左边标题，右边红色「批量删除」按钮（不显示文件计数） */}
          <div className="pageform-accept-head">
            <span>上传确认单文件</span>
            <Button
              size="sm"
              variant="danger"
              disabled={selectedKeys.size === 0}
              onClick={handleBatchDelete}
            >
              批量删除
            </Button>
          </div>
          <div className="pageform-accept-body">
            {totalFiles > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                {existingFiles.map(a => (
                  <div key={a.id} className="file-chip">
                    <Checkbox
                      checked={selectedKeys.has('a' + a.id)}
                      onChange={() => toggleSelected('a' + a.id)}
                      label={`选择删除 ${a.original_name}`}
                    />
                    <span className="pending-upload-name">{a.original_name}</span>
                    <span className="cell-muted">{TYPE_LABEL[a.file_type] || '文件'}</span>
                  </div>
                ))}
                {newFiles.map((f, i) => (
                  <div key={`${f.filePath}-${i}`} className="file-chip">
                    <Checkbox
                      checked={selectedKeys.has('n' + i)}
                      onChange={() => toggleSelected('n' + i)}
                      label={`选择删除 ${f.name}`}
                    />
                    <span className="pending-upload-name">{f.name}</span>
                  </div>
                ))}
              </div>
            )}

            {!readOnly && (
              <div style={{ marginTop: totalFiles > 0 ? 'var(--space-2)' : 0 }}>
                <DropZone
                  testId="acc-drop-zone"
                  label="拖拽文件到此处，或点击选择"
                  accept={DOCUMENT_EXTS}
                  acceptLabel="PDF / Word / Excel / 图片"
                  invalidLabel="文件"
                  pickType="document"
                  onFiles={addImported}
                  onError={(msg) => setNotice({ type: 'danger', text: msg })}
                />
              </div>
            )}
          </div>
        </section>
      </div>

      {showPicker && (
        <RecordPickerModal
          title="选择要关联的记录"
          candidates={candidates}
          selected={recordIds}
          onConfirm={(ids) => { setRecordIds(ids); setShowPicker(false); }}
          onClose={() => setShowPicker(false)}
        />
      )}
    </FullPageFormShell>
  );
}
