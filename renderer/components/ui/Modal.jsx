import React from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';

/**
 * Modal — 项目弹窗容器（基于 astryx 官方 Dialog）
 *
 * 为什么「用 astryx Dialog，但保留项目 DOM 骨架」：
 *   - astryx Dialog 提供模态语义层：原生 <dialog> 顶层展示、aria-modal、
 *     焦点陷阱、背景 inert、滚动锁，以及 purpose 控制的关闭策略；
 *   - 但项目的弹窗契约（CLAUDE.md「弹窗底部操作条」一节 + modal-action-bar 用例）
 *     锁定了三段式 DOM：.modal-header / .modal-body / .form-actions，
 *     且底部操作条必须常驻可见 —— astryx 自带的 Layout 形态不提供这种「常驻底栏」，
 *     整套换掉会同时破坏视觉契约与既有断言。
 *   - 因此让 astryx Dialog 承担外壳与行为，项目 CSS 继续负责三段式与常驻底栏；
 *     astryx 在 children 外套的那层 div 由 styles/astryx-theme.css 用
 *     display:contents 摊平，.modal-content 仍是弹窗的直接内容盒。
 *
 * 关闭策略：purpose='required' → 禁掉 Esc 与点击蒙版关闭，
 *   满足项目规则「弹窗只能通过 ✕ 关闭，点击蒙版/空白不关闭」。
 */
export default function Modal({
  title,
  size = 'md',
  onClose,
  children,
  footer,
  className = '',
  bodyClassName = '',
}) {
  const sizeClass = size === 'sm' ? 'modal-sm' : size === 'lg' ? 'modal-lg' : 'modal-md';
  return (
    <Dialog
      isOpen={true}
      onOpenChange={(next) => { if (!next && onClose) onClose(); }}
      purpose="required"
      aria-label={title}
      className={`modal-overlay ${className}`}
    >
      <div className={`modal-content ${sizeClass}`}>
        <div className="modal-header">
          <span>{title}</span>
          <button className="modal-close" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className={`modal-body ${bodyClassName}`}>{children}</div>
        {footer}
      </div>
    </Dialog>
  );
}
