import React, { useState, useEffect, useCallback } from 'react';
import AcceptanceUploadModal from './AcceptanceUploadModal';
import AttachmentViewerModal from './AttachmentViewerModal';
import Button from './ui/Button';
import EmptyState from './ui/EmptyState';

/**
 * AcceptanceWorkbench — 验收上传工作台
 *
 * 一个组件服务三个工作台（发货验收上传 / 安装验收上传 / 外协结算上传），
 * 按 sourceType 参数化：状态字段、金额口径、日期字段不同。
 *
 * 页面只有一列清单：上传日期 / 关联金额 / 关联日期 / 备注 / 附件 / 操作。
 * 刻意**不显示**：待处理记录区、单据条数统计、关联记录数、关联记录摘要 ——
 * 这些都在「新建上传单」弹窗里由用户按需选择。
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

export default function AcceptanceWorkbench({ contractId, sourceType, onDataChange, readOnly = false }) {
  const [uploads, setUploads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [error, setError] = useState(null);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const rows = await window.api.acceptanceUpload.list({ contractId, sourceType });
      setUploads(rows || []);
    } catch (e) {
      setError(e.message || String(e));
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

  const handleDelete = async (upload) => {
    const count = (upload.record_ids || []).length;
    const msg = count > 0
      ? `确定删除此上传单？关联的 ${count} 条记录将回退为「未确认 / 未结算」。`
      : '确定删除此上传单？';
    if (!window.confirm(msg)) return;
    try {
      await window.api.acceptanceUpload.remove({ uploadId: upload.id });
      await loadData();
      try { await onDataChange?.(); } catch { /* 统计刷新失败不阻断 */ }
    } catch (e) {
      alert('删除失败: ' + (e.message || e));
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

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-left">
          {!readOnly && (
            <Button
              variant="primary"
              onClick={() => { setEditing(null); setShowModal(true); }}
            >
              📋 新建验收上传单
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="alert-block alert-block-danger" style={{ marginBottom: 12 }}>{error}</div>
      )}

      {loading ? (
        <div className="card loading-state">加载中...</div>
      ) : uploads.length === 0 ? (
        <EmptyState
          title={readOnly ? '还没有上传单' : '还没有上传单，点击「新建验收上传单」开始'}
        />
      ) : (
        <div className="table-wrap table-wrap-scroll">
          <table className="matrix-table">
            <thead>
              <tr>
                <th>上传日期</th>
                <th className="col-right">关联金额</th>
                <th>关联日期</th>
                <th>备注</th>
                <th>附件</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {uploads.map(u => (
                <tr key={u.id}>
                  <td>{u.upload_date}</td>
                  <td className="col-right num">{formatCurrency(u.total_amount)}</td>
                  <td>{formatRange(u.date_from, u.date_to)}</td>
                  <td className="cell-muted">{u.remark || '-'}</td>
                  <td>
                    {(!u.attachments || u.attachments.length === 0) ? (
                      <span className="cell-muted">-</span>
                    ) : (
                      <span className="cell-ellipsis" title={u.attachments.map(a => a.original_name).join('、')}>
                        {u.attachments[0].original_name}
                        {u.attachments.length > 1 ? ` +${u.attachments.length - 1} 个` : ''}
                      </span>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      <Button size="sm" onClick={() => setViewing(u)}>查看附件</Button>
                      {!readOnly && (
                        <>
                          <Button size="sm" onClick={() => openEdit(u)}>编辑</Button>
                          <Button size="sm" variant="danger" onClick={() => handleDelete(u)}>删除</Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && (
        <AcceptanceUploadModal
          mode={editing ? 'edit' : 'create'}
          initial={editing}
          contractId={contractId}
          sourceType={sourceType}
          onClose={() => { setShowModal(false); setEditing(null); }}
          onSaved={handleSaved}
          readOnly={readOnly}
        />
      )}

      {viewing && (
        <AttachmentViewerModal
          uploadDate={viewing.upload_date}
          attachments={viewing.attachments}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}
