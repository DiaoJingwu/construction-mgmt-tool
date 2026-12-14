import React, { useEffect } from 'react';
import Modal from './Modal';
import Button from './Button';

/**
 * ConfirmDialog —— 应用内统一确认弹窗
 *
 * 为什么不用浏览器原生确认框：它无法套用项目视觉（系统灰底、
 * 按钮在右下角、与应用其它弹窗完全不搭），在 Electron 里还是阻塞式同步调用，
 * 体验割裂。全站删除 / 危险操作的二次确认统一走这个组件。
 *
 * 视觉参照：项目文件管理模块的「删除项目文件」弹窗（ProjectFilesTab.jsx）——
 *   标题 → 正文（涉及对象名加粗）→ 一行危险提示 → 底部「取消」+ 红色「确认删除」。
 *
 * 关闭语义（以下入口一律视为「取消」，绝不触发原操作）：
 *   · 点「取消」按钮
 *   · 点头部 ✕
 *   · 点遮罩（purpose='info' → astryx 允许遮罩关闭）
 *   · 按 Esc（purpose='info' + 组件内兜底监听，jsdom 与真机行为一致）
 */
export default function ConfirmDialog({
  open = false,
  title = '确认操作',
  message = '',
  detail = '',
  confirmText = '确认删除',
  cancelText = '取消',
  danger = true,
  onConfirm,
  onClose,
}) {
  // Esc 兜底：astryx 自己的 layer stack 也会处理 Esc，这里再兜一层，
  // 保证 jsdom 测试与真机行为一致（关闭即取消，不触发原操作）。
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (event) => {
      if (event.key === 'Escape' && onClose) onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <Modal
      title={title}
      size="sm"
      purpose="info"
      onClose={onClose}
      footer={
        <div className="modal-footer">
          <Button onClick={onClose}>{cancelText}</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {confirmText}
          </Button>
        </div>
      }
    >
      {typeof message === 'string' ? <p>{message}</p> : message}
      {detail ? (
        <p className={danger ? 'danger-text' : 'warning-text'}>{detail}</p>
      ) : null}
    </Modal>
  );
}
