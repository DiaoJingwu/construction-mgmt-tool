import React, { useState, useEffect } from 'react';
import RecordPickerModal from './RecordPickerModal';

/**
 * AcceptanceUploadModal — 新建 / 编辑验收上传单
 *
 * 新建与编辑共用一个弹窗：
 *   上传日期（新建默认当天）+ 备注 + 关联记录（引用弹窗选）+ 文件（拖拽移入）
 *
 * 编辑态：已有附件用「保留」勾选框控制，新文件走拖拽区追加。
 * 拖拽取真实路径沿用 window.api.webUtils.getPathForFile（preload 内部同步授权）。
 */
const ACCEPTED_EXT = ['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'];

function extOf(name) {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i).toLowerCase();
}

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
  const [isDragOver, setIsDragOver] = useState(false);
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

  const addPaths = (paths) => {
    const accepted = [];
    const rejected = [];
    for (const p of paths) {
      const name = p.split(/[\\/]/).pop();
      if (!ACCEPTED_EXT.includes(extOf(name))) rejected.push(name);
      else accepted.push({ path: p, name });
    }
    if (accepted.length > 0) setNewFiles(prev => [...prev, ...accepted]);
    if (rejected.length > 0) {
      setError(`不支持的文件类型：${rejected.join('、')}（只支持 PDF / Word / 图片）`);
    }
  };

  const handlePickFiles = async () => {
    const paths = await window.api.file.selectFiles('document');
    if (paths && paths.length) addPaths(paths);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files || []);
    const paths = files
      .map(f => window.api.webUtils.getPathForFile(f))
      .filter(Boolean);
    if (paths.length === 0) {
      setError('请拖入有效的文件');
      return;
    }
    addPaths(paths);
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
          addSources: newFiles.map(f => ({ path: f.path, name: f.name })),
        });
      } else {
        await window.api.acceptanceUpload.create({
          contractId,
          sourceType,
          uploadDate,
          remark,
          recordIds,
          sources: newFiles.map(f => ({ path: f.path, name: f.name })),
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
    <div className="modal-overlay">
      <div className="modal-content modal-lg" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>{isEdit ? '编辑验收上传单' : '新建验收上传单'}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        <div className="modal-body">
          <div className="form-row">
            <div className="form-group">
              <label>上传日期 *</label>
              <input type="date" value={uploadDate} onChange={e => setUploadDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label>备注</label>
              <input value={remark} onChange={e => setRemark(e.target.value)} placeholder="可选" />
            </div>
          </div>

          <section className="modal-section">
            <div className="modal-section-title">
              <h4>关联记录</h4>
              {!readOnly && <button className="btn btn-sm" onClick={() => setShowPicker(true)}>🔗 选择记录</button>}
            </div>
            {recordIds.length === 0 ? (
              <div className="cell-muted">尚未选择关联记录</div>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {recordIds.map(id => (
                  <li key={id} className="file-chip" style={{ marginBottom: 4 }}>
                    <span>{labelOf(id)}</span>
                    <button
                      className="btn btn-sm"
                      onClick={() => setRecordIds(prev => prev.filter(x => x !== id))}
                    >
                      移除
                    </button>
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
                    <input
                      type="checkbox"
                      checked={keepIds.has(a.id)}
                      onChange={e => {
                        const next = new Set(keepIds);
                        if (e.target.checked) next.add(a.id);
                        else next.delete(a.id);
                        setKeepIds(next);
                      }}
                      style={{ width: 'auto', marginRight: 6 }}
                    />
                    <span>{a.original_name}</span>
                    <span className="cell-muted">（取消勾选即删除）</span>
                  </div>
                ))}
              </div>
            )}

            {!readOnly && (<div
              data-testid="acc-drop-zone"
              role="button"
              tabIndex={0}
              onClick={handlePickFiles}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handlePickFiles();
                }
              }}
              onDrop={handleDrop}
              onDragOver={e => { e.preventDefault(); e.stopPropagation(); setIsDragOver(true); }}
              onDragLeave={e => { e.preventDefault(); e.stopPropagation(); setIsDragOver(false); }}
              className={`drop-zone${isDragOver ? ' is-over' : ''}`}
            >
                拖拽文件到此处，或点击选择
            </div>)}

            {newFiles.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', marginTop: 'var(--space-2)' }}>
                {newFiles.map((f, i) => (
                  <div key={`${f.path}-${i}`} className="file-chip">
                    <span>{f.name}</span>
                    <button
                      className="btn btn-sm"
                      onClick={() => setNewFiles(prev => prev.filter((_, idx) => idx !== i))}
                    >
                      移除
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {error && (
            <div className="alert-block alert-block-danger" style={{ marginTop: 12 }}>{error}</div>
          )}
        </div>

        <div className="form-actions">
          <button className="btn" onClick={onClose}>取消</button>
          {!readOnly && <button className="btn btn-primary" onClick={handleSave} disabled={!canSave || saving}>
            {saving ? '保存中...' : '确定'}
          </button>}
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
      </div>
    </div>
  );
}
