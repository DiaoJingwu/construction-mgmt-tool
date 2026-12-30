import React from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import AppShell from './components/AppShell';
import DragDropGuard from './components/DragDropGuard';
import ToastHost from './components/Toast';
import ToastRouteClear from './components/ToastRouteClear';
import AppTheme from './components/ui/AppTheme';
import Dashboard from './pages/Dashboard';
import ContractDetail from './pages/ContractDetail';
import RecordFormPage from './pages/forms/RecordFormPage';
import ContractsPage from './pages/ContractsPage';
import SettingsUnitsPage from './pages/SettingsUnitsPage';

export default function App() {
  return (
    <AppTheme>
      {/* document 级拖放兜底：挡掉「拖到空白处 → Chromium 导航到文件」的默认行为 */}
      <DragDropGuard />
      <HashRouter>
        {/* 悬浮提醒唯一宿主（全局单槽 store，见 components/Toast.jsx） */}
        <ToastHost />
        {/* 路由 / 模块切换立即清除 Toast：Router 内挂位置观察器（navigate 走 pushState，不触发 hashchange） */}
        <ToastRouteClear />
        <AppShell>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/contracts" element={<ContractsPage />} />
            <Route path="/settings/outsource-units" element={<SettingsUnitsPage />} />
            <Route path="/contract/:id" element={<ContractDetail />} />
            {/* 需求③：六处新增/编辑整页表单（?record= 缺省=新增） */}
            <Route path="/contract/:id/form/:kind" element={<RecordFormPage />} />
          </Routes>
        </AppShell>
      </HashRouter>
    </AppTheme>
  );
}
