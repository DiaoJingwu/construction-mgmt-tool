/**
 * useRecordFlash —— 保存后「滚动定位 + 短暂高亮」（发货 / 安装 / 外协三个记录页共用）。
 *
 * 原为三份逐字相同的模块级实现（pendingFlashId / findScrollContainer /
 * scrollRecordIntoView），2026-12-28 冗余清理时收敛到这一处。
 * 行为口径一字未改，关键点：
 *  · 待定位 id 备份在模块级（按页面 scope 分槽，等价于原来每文件一个
 *    let pendingFlashId）：保存后父组件刷新会把本页卸载重挂，组件 state 会丢，
 *    新实例初始化时从备份里取回定位目标。
 *  · 保存流程保持原时序：先 queueFlash（备份），列表刷新完再 flashNow（置 state）。
 *  · ⚠️ 不用 el.scrollIntoView({ behavior: 'smooth' })：Electron 窗口未激活时
 *    平滑滚动动画不会执行（实测 scrollTop 纹丝不动），定位会失效。这里直接算出
 *    目标 scrollTop 再赋值 —— 行为确定，且目标落在视口中部，不会被吸顶工具栏
 *    压住；没有动画也天然符合「减动效」设置。
 */
import { useState, useEffect, useRef, useCallback } from 'react';

/** 保存后目标记录的高亮时长（毫秒）——够看清，又不至于一直挂着。 */
const FLASH_DURATION = 1800;

/** 待定位的记录 id：按页面 scope 分槽，互不串台（等价于原来每模块一份变量）。 */
const pendingFlashIds = new Map();

/**
 * 跨页备份「待定位记录 id」：整页表单保存成功后调用（此时列表页还没挂载），
 * 返回列表重新挂载时，useRecordFlash 从模块级备份取回定位目标（初值同源）。
 */
export function queueFlashId(scope, id) {
  if (id != null) pendingFlashIds.set(scope, id);
}

/** 找到目标元素最近的纵向滚动容器（AppShell 的 .workspace）。 */
function findScrollContainer(el) {
  let node = el.parentElement;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY || style.overflow || '';
    if (/(auto|scroll|overlay)/.test(overflowY)) return node;
    node = node.parentElement;
  }
  return null;
}

/** 把目标记录滚到滚动容器的可视区中部（口径见文件头 ⚠️）。 */
function scrollRecordIntoView(el) {
  const container = findScrollContainer(el);
  if (!container) {
    // 找不到滚动容器（异常兜底）→ 退回浏览器原生行为
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
    return;
  }
  const cRect = container.getBoundingClientRect();
  const eRect = el.getBoundingClientRect();
  const offset = eRect.top - cRect.top;
  const target = container.scrollTop + offset - (container.clientHeight - eRect.height) / 2;
  const max = Math.max(0, container.scrollHeight - container.clientHeight);
  container.scrollTop = Math.max(0, Math.min(target, max));
}

/**
 * @param {string} scope 页面标识（'shipment' / 'installation' / 'outsource'）
 * @param {Array} rows 当前列表数据（行还没渲染时等 rows 变化重试）
 * @returns {{ listRef: object, flashId: number|null, queueFlash: Function, flashNow: Function }}
 *   listRef 挂在列表容器上；queueFlash(id) 在保存成功、刷新之前调用；
 *   flashNow(id) 在列表刷新完成后调用；flashId 用于 rowClassName 高亮。
 */
export function useRecordFlash(scope, rows) {
  // 初值取模块级备份 —— 重挂后仍知道要定位哪一条
  const [flashId, setFlashId] = useState(() => (pendingFlashIds.has(scope) ? pendingFlashIds.get(scope) : null));
  // 记录列表容器（保存后定位用）
  const listRef = useRef(null);

  useEffect(() => {
    if (!flashId) return;
    const root = listRef.current;
    const el = root ? root.querySelector(`[data-record-id="${flashId}"]`) : null;
    // 列表还没渲染出来（刚重挂 / 数据还在路上）→ 什么都不做，等 rows 变化后这个 effect 会再跑一次。
    if (!el) return;
    scrollRecordIntoView(el);
    // 已定位过，模块级备份可以撤了（避免下次进来又闪一次）
    pendingFlashIds.delete(scope);
    const timer = setTimeout(() => setFlashId(null), FLASH_DURATION);
    return () => clearTimeout(timer);
  }, [rows, flashId, scope]);

  /** 保存成功后、列表刷新前调用：只备份（跨卸载重挂存活）。 */
  const queueFlash = useCallback((id) => {
    pendingFlashIds.set(scope, id);
  }, [scope]);

  /** 列表刷新完成后调用：真正触发滚动定位与高亮。 */
  const flashNow = useCallback((id) => {
    setFlashId(id);
  }, []);

  return { listRef, flashId, queueFlash, flashNow };
}

export { scrollRecordIntoView };
