import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { IconAlert, IconClose, IconInfo } from './Icons';

/**
 * Toast — 悬浮提醒（全站操作反馈的**唯一**形态，2026-12-29 用户定稿，ADR-0007）
 *
 * 口径（取代旧「内联提示条 InlineNotice / 弹窗顶部框 ModalNotice」，两套形态已删除）：
 *  · 顶部居中悬浮、非模态、无遮罩，不锁页面；层级压过一切元素——存在打开的
 *    原生 <dialog> 时，浮层容器整体搬进最上层 dialog（top layer），否则 z-index
 *    再高也会被 top layer 盖住（同「ImageViewer 必须是原生 dialog」的教训）；
 *  · info / danger 统一 3 秒自动淡出（TOAST_AUTO_DISMISS_MS），淡出动画 TOAST_FADE_MS；
 *    3 秒内可点「关闭」钮提前收起；
 *  · 同时只显示 1 条：新提醒替换旧提醒并重新计时；同类（type+text 全等）在
 *    当前这条展示期内重复触发只弹一次，不叠加；
 *  · 路由 / 模块切换（hashchange）立即清除；
 *  · 触发方式 = 全局状态（本模块单例 store），任意页面 / 弹窗经 useNotice() 调用；
 *    自动关闭定时器由 ToastHost 独管，卸载时清理；发起方组件卸载时自己那条
 *    提醒一并释放（弹窗关了不留残条），避免内存泄漏与卸载后 setState；
 *  · 原生 <dialog> 内依旧禁 window.alert()——Toast 非阻塞，与该约束一致。
 *
 * 豁免（不走 Toast，维持常驻 .alert-block 手写形态，见 CLAUDE.md）：
 *  · 发货 / 安装「预览导入数据」picker 的常驻派生校验块（超量明细 / 名称不匹配 / 摘要）；
 *  · 验收上传弹窗金额格式的常显派生校验提示（等价预览摘要，不是操作反馈）。
 */

/** 展示时长：info / danger 统一（含 danger 不再保留至手动关）。 */
export const TOAST_AUTO_DISMISS_MS = 3000;
/** 淡出动画时长，与 global.css 的 toast-out keyframes 保持同值。 */
export const TOAST_FADE_MS = 200;

// ---------------------------------------------------------------------------
// 全局 store：单槽位（同时只 1 条）。current = { id, ownerId, type, text } | null
// ---------------------------------------------------------------------------

let current = null;
let seq = 0;
const listeners = new Set();

function notify() {
  for (const fn of listeners) fn();
}

/** 任意模块可用的全局触发入口（不属于任何组件生命周期，随 3 秒窗口自然消失）。
 *  组件内反馈优先走 useNotice()：发起方卸载时可一并释放自己那条。 */
export function showToast(n) { pushToast(0, n); }

function pushToast(ownerId, { type = 'info', text = '' } = {}) {
  const clean = String(text == null ? '' : text);
  if (!clean) return;
  const kind = type === 'danger' ? 'danger' : 'info';
  // 同类去重：当前正展示的这条 type+text 完全相同 → 不重复弹、不叠加、不重计时
  if (current && current.type === kind && current.text === clean) return;
  current = { id: ++seq, ownerId, type: kind, text: clean };
  notify();
}

/** 全局清除（路由切换用），无论归属。 */
export function clearToast() {
  if (!current) return;
  current = null;
  notify();
}

/** 仅当提醒由 ownerId 发起时才清除（useNotice 的 setNotice(null) / 发起方卸载释放）。 */
function clearToastIfOwnedBy(ownerId) {
  if (current && current.ownerId === ownerId) {
    current = null;
    notify();
  }
}

/** 淡出结束后删除指定那条；期间被新提醒替换过则什么都不做。 */
function removeToastById(id) {
  if (current && current.id === id) {
    current = null;
    notify();
  }
}

function subscribeToast(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const getToastSnapshot = () => current;

// ---------------------------------------------------------------------------
// 调用侧 hook：与旧 useNotice 返回值形态兼容 [notice, setNotice]，
// 唯一区别是 UI 不再渲染在调用点，notice 恒为 null（形态统一由 ToastHost 承载）。
// ---------------------------------------------------------------------------

let ownerSeq = 0;

export function useNotice() {
  const ownerIdRef = useRef(0);
  if (!ownerIdRef.current) ownerIdRef.current = ++ownerSeq;
  const setNotice = useCallback((n) => {
    if (!n) clearToastIfOwnedBy(ownerIdRef.current);
    else pushToast(ownerIdRef.current, n);
  }, []);
  // 发起方组件卸载 → 自己那条提醒一并释放：已关闭弹窗不留残条，也避免悬挂引用
  useEffect(() => () => clearToastIfOwnedBy(ownerIdRef.current), []);
  return [null, setNotice];
}

// ---------------------------------------------------------------------------
// 渲染侧：全局唯一的 ToastHost（App 根挂载一次；jsdom 测试基座再挂一次，
// 单例认领保证双挂载只渲染一份）。
// ---------------------------------------------------------------------------

let hostClaimed = false;

export function ToastHost() {
  const [isHost] = useState(() => {
    if (typeof document === 'undefined' || !document.body) return false;
    if (hostClaimed) return false;
    hostClaimed = true;
    return true;
  });
  useEffect(() => () => { if (isHost) hostClaimed = false; }, [isHost]);

  // 容器 div 由本组件命令式管理（React 从不 removeChild 它，只往里 createPortal），
  // 「搬进最上层 dialog」的移动对 React 完全不可见，不会触发 NotFoundError。
  const [hostEl] = useState(() =>
    typeof document !== 'undefined' ? Object.assign(document.createElement('div'), {
      className: 'toast-host-root',
    }) : null
  );
  useEffect(() => {
    if (!isHost || !hostEl) return undefined;
    if (!hostEl.isConnected) document.body.appendChild(hostEl);
    return () => { hostEl.remove(); };
  }, [isHost, hostEl]);

  const toast = useSyncExternalStore(
    subscribeToast,
    () => (isHost ? getToastSnapshot() : null),
    () => null
  );
  const [leaving, setLeaving] = useState(false);
  const toastId = toast ? toast.id : 0;

  // 3 秒自动收起：任何一条新提醒都重新计时；到期先进入淡出态。卸载即清定时器。
  useEffect(() => {
    if (!toastId) return undefined;
    setLeaving(false);
    const t = setTimeout(() => setLeaving(true), TOAST_AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, [toastId]);
  // 淡出动画走完 → 从 store 移除这条（若已被新提醒替换则不动新的）。
  useEffect(() => {
    if (!toastId || !leaving) return undefined;
    const t = setTimeout(() => {
      removeToastById(toastId);
      setLeaving(false);
    }, TOAST_FADE_MS);
    return () => clearTimeout(t);
  }, [toastId, leaving]);

  // 路由 / 模块切换（HashRouter 换 hash）立即清除当前提醒，不等淡出。
  useEffect(() => {
    if (!isHost) return undefined;
    window.addEventListener('hashchange', clearToast);
    return () => window.removeEventListener('hashchange', clearToast);
  }, [isHost]);

  // top layer 跟随：提醒展示期间，把容器挂到「最后打开且仍打开」的 <dialog> 内
  // （top layer 绘制在普通文档流之上，body 里的 fixed 浮层会被原生弹窗盖住）；
  // dialog 开 / 关 / 增删时重挂。无 dialog 时回 body。
  useEffect(() => {
    if (!isHost || !hostEl || !toast) return undefined;
    let openOrder = [];
    const sync = () => {
      const now = [...document.querySelectorAll('dialog[open]')];
      openOrder = openOrder.filter((d) => now.includes(d));
      for (const d of now) if (!openOrder.includes(d)) openOrder.push(d);
      const target = openOrder.length ? openOrder[openOrder.length - 1] : document.body;
      if (hostEl.parentNode !== target) target.appendChild(hostEl);
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    return () => mo.disconnect();
  }, [isHost, hostEl, toast]);

  if (!isHost || !hostEl || !toast) return null;
  const isDanger = toast.type === 'danger';
  return createPortal(
    <div
      className={`toast toast-${toast.type}${leaving ? ' toast-leaving' : ''}`}
      role={isDanger ? 'alert' : 'status'}
    >
      <span className="icon icon-sm toast-icon" aria-hidden="true">
        {isDanger ? <IconAlert /> : <IconInfo />}
      </span>
      <span className="toast-text">{toast.text}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="关闭提示"
        onClick={() => setLeaving(true)}
      >
        <IconClose size={14} />
      </button>
    </div>,
    hostEl
  );
}

export default ToastHost;
