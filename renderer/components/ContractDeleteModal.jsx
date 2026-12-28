import React, { useEffect, useState } from 'react';
import Modal from './ui/Modal';
import Button from './ui/Button';
import { ModalNotice } from './InlineNotice';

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
  // 弹窗内内联错误（重输即清，替代会冻结 <dialog> 焦点的 window.alert）
  const [error, setError] = useState(null);

  useEffect(() => {
    setConfirmInput('');
    setError(null);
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
      setError('删除失败: ' + (e.message || e));
    } finally {
      setDeleting(false);
    }
  };

  const handleClose = () => { setConfirmInput(''); onClose(); };

  return (
    <Modal
      title="⚠️ 删除项目"
      size="sm"
      onClose={handleClose}
      topNotice={<ModalNotice notice={error ? { type: 'danger', text: error } : null} onClose={() => setError(null)} />}
      footer={
        <div className="modal-footer">
          <Button onClick={handleClose}>取消</Button>
          <Button variant="danger" disabled={!confirmed} onClick={handleConfirmDelete}>
            确认删除
          </Button>
        </div>
      }
    >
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
        onChange={e => { setConfirmInput(e.target.value); setError(null); }}
        onKeyDown={e => { if (e.key === 'Enter' && confirmed) handleConfirmDelete(); }}
        autoFocus
      />
    </Modal>
  );
}
