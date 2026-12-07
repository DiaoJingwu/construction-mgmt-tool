import React from 'react';
import { Link } from 'react-router-dom';
import { ContractProvider } from '../context/ContractContext';
import ContractSwitcher from './ContractSwitcher';
import Sidebar from './Sidebar';

/**
 * AppShell — 应用外壳
 *
 * 通栏顶栏（品牌名 + 全局项目切换器）
 *   └ 主体：深色固定侧栏（业务模块导航） + 自适应工作区
 *
 * ContractProvider 放在壳层内：顶栏切换器、侧栏、页面共用同一份合同上下文。
 */
export default function AppShell({ children }) {
  return (
    <ContractProvider>
      <div className="app">
        <header className="app-topbar">
          <Link to="/" className="app-topbar-brand">智慧工地项目管理工具</Link>
          <div className="app-topbar-actions">
            <ContractSwitcher />
          </div>
        </header>
        <div className="app-body">
          <Sidebar />
          <main className="workspace">{children}</main>
        </div>
      </div>
    </ContractProvider>
  );
}
