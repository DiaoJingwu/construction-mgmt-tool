import React, { useState } from 'react';
import Modal from './ui/Modal';
import Button from './ui/Button';

/**
 * ContractStatusModal — 归档 / 恢复确认弹窗
 *
 * 归档是项目级的状态变更，误操作代价高（归档后项目内不能增删改），
 * 所以两种操作都要走一次确认。
 *
 * 弹窗关闭规则（CLAUDE.md）：只有头部 ✕ 一个关闭入口，蒙版/空白区域一律不关闭
 * —— 由 astryx Dialog 的 purpose="required"（禁 Esc、禁蒙版点击）保证。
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
    <Modal
      title={isArchive ? '归档项目' : '恢复项目'}
      size="md"
      onClose={onClose}
      footer={
        <div className="form-actions">
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" onClick={handleConfirm} loading={busy}>
            {isArchive ? '确认归档' : '确认恢复'}
          </Button>
        </div>
      }
    >
      <p>
        {isArchive
          ? `确认将项目「${contract.name}」置为归档？归档后该项目不再出现在右上角切换栏，项目内不能新增、修改、删除数据，只能查看与导出。`
          : `确认将项目「${contract.name}」恢复为进行中？恢复后可继续编辑项目数据，并重新出现在右上角切换栏。`}
      </p>
      {error && <p className="card-error-text">{error}</p>}
    </Modal>
  );
}
