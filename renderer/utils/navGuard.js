/**
 * navGuard —— 整页表单的路由级未保存守卫（六表单重设计 grill 口径②，2026-12-30）
 *
 * 背景：记录录入 / 验收上传是整页路由，未保存时点左侧导航、顶栏切项目或品牌首页
 * 会静默卸载页面丢内容。本工具把「导航意图」收口成一个入口：dirty 时先弹壳内同款
 * 「尚未保存」ConfirmDialog，确认才执行导航（数据源 = 各页现成 dirty 快照法，
 * 由 FullPageFormShell 注册上抬，纯渲染层，零新增 IPC 通道）。
 *
 * 口径边界：
 *  · 只管应用内导航入口（Sidebar / ContractSwitcher / 品牌首页 / 壳「取消」走各自路径）；
 *    浏览器前进后退（popstate）不在本轮范围（与原型一致）。
 *  · 错误态 / 归档态的兜底「返回」在 RecordFormPage 直挂路由前，不经过表单壳，天然放行。
 */

let getDirty = null;
let pending = null; // { run: () => void }
const listeners = new Set();

/** 表单壳挂载时注册 dirty provider；返回注销函数（后注册者覆盖前者，路由上恒只一个壳）。 */
export function registerFormDirty(fn) {
  getDirty = fn;
  return () => { if (getDirty === fn) getDirty = null; };
}

/** 宿主（壳内确认框）订阅待发意图变化。 */
export function subscribeNavGuard(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** 是否有被拦下的导航意图。 */
export function hasPendingIntent() {
  return pending != null;
}

/**
 * 导航意图入口：dirty → 暂存并通知宿主弹窗（返回 true = 已拦截）；
 * 非 dirty / 没挂表单 → 立即执行（返回 false = 放行）。
 */
export function requestNavigate(run) {
  if (getDirty && getDirty()) {
    pending = { run };
    listeners.forEach((l) => l());
    return true;
  }
  run();
  return false;
}

/** 确认框出口：leave=true 执行暂存导航，leave=false（继续编辑 / ✕ / Esc）丢弃。 */
export function resolvePendingIntent(leave) {
  const p = pending;
  pending = null;
  listeners.forEach((l) => l());
  if (leave && p) p.run();
}
