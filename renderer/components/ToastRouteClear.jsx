import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { clearToast } from './Toast';

/**
 * ToastRouteClear —— 路由 / 模块切换立即清除悬浮 Toast（挂在 Router 内渲染一次）。
 *
 * 为什么单独一个组件：React Router 的 navigate / <Link> 走 pushState，
 * **不会触发 window hashchange**，必须用路由器自己的位置信号（location.key
 * 每次导航都是新值）；Toast.jsx 本体保持对 react-router 零依赖
 * （jest-setup 在测试框架装载前挂宿主，那时 import react-router 会直接崩）。
 */
export default function ToastRouteClear() {
  const location = useLocation();
  useEffect(() => {
    clearToast();
  }, [location.key]);
  return null;
}
