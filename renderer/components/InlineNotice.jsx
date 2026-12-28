import React, { useEffect, useState } from 'react';
import { IconClose } from './Icons';

/** info 级提示的自动收起时长（毫秒）—— 与 ShipmentsTab 运单提示同口径（aced19a）。 */
export const NOTICE_AUTO_DISMISS_MS = 5000;

/**
 * 内联提示条状态：{ type: 'info' | 'danger', text: string } | null。
 *
 * info 提示 NOTICE_AUTO_DISMISS_MS 后自动收起；danger 保留至手动关闭或被新提示覆盖。
 * 原生 <dialog> 内禁用 window.alert()（Windows Electron 焦点丢失 → 应用假死），
 * 一律用本 hook + <InlineNotice /> 做非阻塞反馈。
 */
export function useNotice() {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    if (!notice || notice.type !== 'info') return;
    const timer = setTimeout(() => setNotice(null), NOTICE_AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  return [notice, setNotice];
}

/**
 * 渲染一条可关闭的内联提示条（样式沿用 global.css 的 .alert-block 系列，无新裸 hex）。
 *
 * DOM 与 ShipmentsTab 原 renderExpressNotice 完全一致：
 * .alert-block.alert-block-dismissible + .alert-block-danger/-info，
 * 关闭按钮用 IconClose 且带 aria-label="关闭提示"；danger → role="alert"，info → role="status"。
 */
/**
 * 弹窗顶部固定提示框：挂在 .modal-header 内部，绝对定位贴标题栏下沿。
 *
 * 为什么用绝对定位而不是预留区域：提示出现/收起完全不占文档流，
 * 弹窗外框尺寸恒定（用户既有口径「弹窗尺寸固定、不随内容变」）；
 * 超量明细等多行提示高度不定，预留固定区域反而要常驻大片空白。
 *
 * 校验失败 / 保存失败 / 超量等一切弹窗内提示，一律走本组件显示在弹窗顶部，
 * 不得塞进表单中间、字段旁边或底部操作条附近。
 */
export function ModalNotice({ notice, onClose, dismissible = true }) {
  if (!notice) return null;
  // dismissible=false：常显校验提示（如金额格式），复用 .alert-block-danger 既有形态，
  // 只是不渲染关闭钮 —— 关掉也不会消失的按钮没有意义。
  return (
    <div className="modal-alert-slot">
      {dismissible ? (
        <InlineNotice notice={notice} onClose={onClose} />
      ) : (
        <div className={'alert-block ' + (notice.type === 'info' ? 'alert-block-info' : 'alert-block-danger')}
             role={notice.type === 'info' ? 'status' : 'alert'}>
          <span className="alert-block-text">{notice.text}</span>
        </div>
      )}
    </div>
  );
}

export default function InlineNotice({ notice, onClose }) {
  if (!notice) return null;
  const isDanger = notice.type === 'danger';
  return (
    <div
      className={`alert-block alert-block-dismissible ${isDanger ? 'alert-block-danger' : 'alert-block-info'}`}
      role={isDanger ? 'alert' : 'status'}
    >
      <span className="alert-block-text">{notice.text}</span>
      <button
        type="button"
        className="alert-block-close"
        aria-label="关闭提示"
        onClick={onClose}
      >
        <IconClose size={14} />
      </button>
    </div>
  );
}
