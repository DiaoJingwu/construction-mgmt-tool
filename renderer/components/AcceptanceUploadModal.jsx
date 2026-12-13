import React, { useState, useEffect } from 'react';
import RecordPickerModal from './RecordPickerModal';
import Modal from './ui/Modal';
import Button from './ui/Button';
import TextField from './ui/TextField';
import Checkbox from './ui/Checkbox';
import DropZone, { DOCUMENT_EXTS } from './DropZone';
import { IconClose } from './Icons';

/**
 * AcceptanceUploadModal — 新建 / 编辑验收上传单
 *
 * 新建与编辑共用一个弹窗：
 *   上传日期（新建默认当天）+ 备注 + 关联记录（引用弹窗选）+ 文件（拖拽移入）
 *
 * 编辑态：已有附件用「保留」勾选框控制，新文件走拖拽区追加。
 *
 * ⚠️ 拖拽 / 点击选中的文件在**主进程一次异步完成**「授权 + 复制进 data/files」，
 *    弹窗里拿到的已经是 data/files 下的相对路径（filePath），保存时直接引用，
 *    不再二次复制 —— 旧的同步授权通道（sendSync）会卡死渲染进程。
 */

export default function AcceptanceUploadModal({
  mode,
  initial,
  contractId,
  sourceType,
  onClose,
  onSaved,
  readOnly = false,
}) {
  const isEdit = mode === 'edit';

  const [uploadDate, setUploadDate] = useState(() => {
    if (isEdit && initial) return initial.upload_date;
    return new Date().toISOString().slice(0, 10);
  });
  const [remark, setRemark] = useState(() => (isEdit && initial ? (initial.remark || '') : ''));
  const [recordIds, setRecordIds] = useState(() => (isEdit && initial ? (initial.record_ids || []) : []));
  const [newFiles, setNewFiles] = useState([]);
  const [keepIds, setKeepIds] = useState(
    () => new Set((isEdit && initial && initial.attachments ? initial.attachments.map(a => a.id) : []))
  );
  const [candidates, setCandidates] = useState([]);
  const [showPicker, setShowPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    window.api.acceptanceUpload.candidates({
      contractId,
      sourceType,
      uploadId: isEdit && initial ? initial.id : undefined,
    }).then(rows => {
      if (!cancelled) setCandidates(rows || []);
    }).catch(e => {
      if (!cancelled) setError(e.message || String(e));
    });
    return () => { cancelled = true; };
  }, [contractId, sourceType, isEdit, initial]);

  // 拖拽 / 点击选中的文件已由主进程导入 data/files，这里只登记待上传列表。
  const addImported = (files) => {
    if (!files || files.length === 0) return;
    setNewFiles(prev => [
      ...prev,
      ...files.map(f => ({ filePath: f.filePath, name: f.name, fileType: f.fileType })),
    ]);
  };

  const existingAttachments = (isEdit && initial && initial.attachments) ? initial.attachments : [];
  const keptCount = existingAttachments.filter(a => keepIds.has(a.id)).length;
  const totalFiles = keptCount + newFiles.length;
  const canSave = recordIds.length > 0 && totalFiles > 0;

  const handleSave = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (isEdit) {
        await window.api.acceptanceUpload.update({
          uploadId: initial.id,
          uploadDate,
          remark,
          recordIds,
          keepAttachmentIds: existingAttachments.filter(a => keepIds.has(a.id)).map(a => a.id),
          addFiles: newFiles.map(f => ({ filePath: f.filePath })),
        });
      } else {
        await window.api.acceptanceUpload.create({
          contractId,
          sourceType,
          uploadDate,
          remark,
          recordIds,
          files: newFiles.map(f => ({ filePath: f.filePath })),
        });
      }
      onSaved();
    } catch (e) {
      setError(e.message || String(e));
      setSaving(false);
    }
  };

  const labelOf = (id) => {
    const c = candidates.find(x => x.id === id);
    if (!c) return `记录 #${id}`;
    return `${c.record_date} ${c.label || ''}`.trim();
  };

  return (
    <>
      <Modal
        title={isEdit ? '编辑验收上传单' : '新建验收上传单'}
        size="lg"
        onClose={onClose}
        footer={
          <div className="form-actions">
            <Button onClick={onClose}>取消</Button>
            {!readOnly && (
              <Button variant="primary" onClick={handleSave} disabled={!canSave || saving}>
                {saving ? '保存中...' : '确定'}
              </Button>
            )}
          </div>
        }
      >
          <div className="form-row">
            <div className="form-group">
              <label>上传日期 *</label>
              <input type="date" value={uploadDate} onChange={e => setUploadDate(e.target.value)} />
            </div>
            <div className="form-group">
              <TextField
                label="备注"
                value={remark}
                onChange={e => setRemark(e.target.value)}
                placeholder="可选"
              />
            </div>
          </div>

          <section className="modal-section">
            <div className="modal-section-title">
              <h4>关联记录</h4>
              {!readOnly && <Button size="sm" onClick={() => setShowPicker(true)}>🔗 选择记录</Button>}
            </div>
            {recordIds.length === 0 ? (
              <div className="cell-muted">尚未选择关联记录</div>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {recordIds.map(id => (
                  <li key={id} className="file-chip" style={{ marginBottom: 4 }}>
                    <span>{labelOf(id)}</span>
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
          </section>

          <hr className="modal-divider" />

          <section className="modal-section">
            <h4 className="modal-section-title">上传确认单文件</h4>

            {existingAttachments.length > 0 && (
              <div style={{ marginBottom: 'var(--space-2)' }}>
                <div className="record-card-meta" style={{ marginBottom: 'var(--space-1)' }}>已有附件</div>
                {existingAttachments.map(a => (
                  <div key={a.id} className="file-chip" style={{ marginBottom: 4 }}>
                    <Checkbox
                      checked={keepIds.has(a.id)}
                      onChange={e => {
                        const next = new Set(keepIds);
                        if (e.target.checked) next.add(a.id);
                        else next.delete(a.id);
                        setKeepIds(next);
                      }}
                      label={`保留 ${a.original_name}`}
                      className="file-chip-check"
                    />
                    <span>{a.original_name}</span>
                    <span className="cell-muted">（取消勾选即删除）</span>
                  </div>
                ))}
              </div>
            )}

            {!readOnly && (
              <DropZone
                testId="acc-drop-zone"
                label="拖拽文件到此处，或点击选择"
                accept={DOCUMENT_EXTS}
                acceptLabel="PDF / Word / 图片"
                invalidLabel="文件"
                pickType="document"
                onFiles={addImported}
                onError={setError}
              />
            )}

            {newFiles.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', marginTop: 'var(--space-2)' }}>
                {newFiles.map((f, i) => (
                  <div key={`${f.filePath}-${i}`} className="file-chip">
                    <span className="pending-upload-name">{f.name}</span>
                    <button
                      type="button"
                      className="pending-upload-remove"
                      aria-label={`移除文件 ${f.name}`}
                      title={`移除 ${f.name}`}
                      onClick={() => setNewFiles(prev => prev.filter((_, idx) => idx !== i))}
                    >
                      <IconClose size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {error && (
            <div className="alert-block alert-block-danger" style={{ marginTop: 12 }}>{error}</div>
          )}
      </Modal>

      {showPicker && (
        <RecordPickerModal
          title="选择要关联的记录"
          candidates={candidates}
          selected={recordIds}
          onConfirm={(ids) => { setRecordIds(ids); setShowPicker(false); }}
          onClose={() => setShowPicker(false)}
        />
      )}
    </>
  );
}
