import React, { useState } from 'react';

/**
 * ContractStatusModal — 归档 / 恢复确认弹窗
 *
 * 归档是项目级的状态变更，误操作代价高（归档后项目内不能增删改），
 * 所以两种操作都要走一次确认。
 *
 * 弹窗关闭规则（CLAUDE.md）：只有头部 ✕ 一个关闭入口，
 * .modal-overlay 不挂 onClick —— 点蒙版/空白区域一律不关闭。
 */
export default function ContractStatusModal({ contract, mode = 'archive', onClose, onDone }) {
  const isArchive = mode === 'archive';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const targetStatus = isArchive ? '归档' : '进行中';

  const handleConfirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await window.api.contract.setStatus({ id: contract.id, status: targetStatus });
      onDone(contract);
    } catch (e) {
      setError(e.message || '状态变更失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content modal-md" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>{isArchive ? '归档项目' : '恢复项目'}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <p>
            {isArchive
              ? `确认将项目「${contract.name}」置为归档？归档后该项目不再出现在右上角切换栏，项目内不能新增、修改、删除数据，只能查看与导出。`
              : `确认将项目「${contract.name}」恢复为进行中？恢复后可继续编辑项目数据，并重新出现在右上角切换栏。`}
          </p>
          {error && <p className="card-error-text">{error}</p>}
        </div>
        <div className="form-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn btn-primary" onClick={handleConfirm} disabled={busy}>
            {isArchive ? '确认归档' : '确认恢复'}
          </button>
        </div>
      </div>
    </div>
  );
}
