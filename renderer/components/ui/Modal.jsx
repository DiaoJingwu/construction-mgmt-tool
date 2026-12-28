import React from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { IconClose } from '../Icons';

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
  // contentClassName：直接挂到 .modal-content 上的额外类名（外协弹窗用它定宽 795px）
  contentClassName = '',
  variant = 'default',
  // purpose 决定 astryx 的关闭策略：
  //   'required'（默认）→ 禁 Esc 与点蒙版关闭（项目既有表单弹窗的约定）
  //   'info'             → 允许 Esc 与点蒙版关闭（确认类弹窗用：这两种都算「取消」）
  purpose = 'required',
  // topNotice：弹窗顶部固定提示框（渲染在 .modal-header 内、绝对定位贴标题栏下沿，
  //   不占文档流 → 弹窗外框尺寸不随提示出现/收起而变）。传 <ModalNotice … /> 使用；
  //   弹窗内的一切校验失败 / 保存失败 / 超量提示一律走这里，不得塞进正文。
  topNotice = null,
}) {
  // narrow = 520px：给内容窄、表单单列的弹窗用（如回填快递单号）
  const sizeClass =
    size === 'sm' ? 'modal-sm'
      : size === 'lg' ? 'modal-lg'
        : size === 'narrow' ? 'modal-narrow'
          : 'modal-md';

  // variant='picker'：选择器 / 列表类弹窗。
  //   这类弹窗的项目契约与普通弹窗不同（modal-picker-scroll.test.jsx 锁定）：
  //     .modal-content.modal-picker 自身不滚，
  //     .modal-picker-list 是唯一滚动容器（纵向记录 + 横向宽表），
  //     .modal-header 与 .form-actions 是 .modal-content 的直接子元素 → 常驻可见可点。
  //   因此这里**不套 .modal-body**（套了会让 .modal-content:not(:has(> .modal-body))
  //   的「整体滚动」分支与 .modal-picker 的 flex 列布局打架），
  //   children 直接摊在 .modal-content 下，footer 仍由调用方给 .form-actions。
  const isPicker = variant === 'picker';
  const contentClass = 'modal-content ' + sizeClass
    + (isPicker ? ' modal-picker' : '')
    + (contentClassName ? ' ' + contentClassName : '');
  const body = isPicker
    ? children
    : <div className={`modal-body ${bodyClassName}`}>{children}</div>;

  return (
    <Dialog
      isOpen={true}
      onOpenChange={(next) => { if (!next && onClose) onClose(); }}
      purpose={purpose}
      aria-label={title}
      className={`modal-overlay ${className}`}
    >
      <div className={contentClass}>
        <div className="modal-header">
          <span>{title}</span>
          <button className="modal-close" onClick={onClose} aria-label="关闭">
            <IconClose size={16} />
          </button>
          {topNotice}
        </div>
        {body}
        {footer}
      </div>
    </Dialog>
  );
}
