import React, { useEffect, useState } from 'react';

/**
 * ContractDeleteModal — 删除项目二次确认弹窗（合同详情页 / 项目管理页共用）
 *
 * DOM 语义保持不变（被既有测试钉死）：
 *   标题「⚠️ 删除项目」、danger-list 5 条级联说明、
 *   输入框 placeholder「请输入「<项目名>」」、按钮「取消」「确认删除」。
 *
 * 两层确认：必须键入完整项目名，「确认删除」才可点。
 * 删除成功后由调用方决定跳转（onDeleted 回调）。
 */
export default function ContractDeleteModal({ contract, onClose, onDeleted }) {
  const [confirmInput, setConfirmInput] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setConfirmInput('');
  }, [contract]);

  if (!contract) return null;

  const confirmed = confirmInput === contract.name;

  const handleConfirmDelete = async () => {
    if (!confirmed || deleting) return;
    setDeleting(true);
    try {
      await window.api.contract.remove({ id: contract.id });
      if (onDeleted) onDeleted(contract);
    } catch (e) {
      alert('删除失败: ' + (e.message || e));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content modal-sm" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>⚠️ 删除项目</span>
          <button className="modal-close" onClick={() => { setConfirmInput(''); onClose(); }}>✕</button>
        </div>
        <div className="modal-body">
          <p className="danger-text" style={{ marginBottom: 'var(--space-2)' }}>
            此操作不可恢复！删除项目将同时删除：
          </p>
          <ul className="danger-list">
            <li>所有合同清单项</li>
            <li>所有发货记录及附件</li>
            <li>所有安装记录及附件</li>
            <li>所有外协记录及附件</li>
            <li>所有账号密码记录及附件</li>
          </ul>
          <p style={{ marginBottom: 'var(--space-2)' }}>
            请输入项目名称 <strong className="danger-strong">{contract.name}</strong> 以确认删除：
          </p>
          <input
            className="confirm-input"
            placeholder={`请输入「${contract.name}」`}
            value={confirmInput}
            onChange={e => setConfirmInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && confirmed) handleConfirmDelete(); }}
            autoFocus
          />
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={() => { setConfirmInput(''); onClose(); }}>取消</button>
          <button
            className="btn btn-danger"
            disabled={!confirmed}
            onClick={handleConfirmDelete}
          >
            确认删除
          </button>
        </div>
      </div>
    </div>
  );
}
