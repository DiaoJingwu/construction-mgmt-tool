import React from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import AppShell from './components/AppShell';
import DragDropGuard from './components/DragDropGuard';
import AppTheme from './components/ui/AppTheme';
import Dashboard from './pages/Dashboard';
import ContractDetail from './pages/ContractDetail';
import ContractsPage from './pages/ContractsPage';
import SettingsUnitsPage from './pages/SettingsUnitsPage';

export default function App() {
  return (
    <AppTheme>
      {/* document 级拖放兜底：挡掉「拖到空白处 → Chromium 导航到文件」的默认行为 */}
      <DragDropGuard />
      <HashRouter>
        <AppShell>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/contracts" element={<ContractsPage />} />
            <Route path="/settings/outsource-units" element={<SettingsUnitsPage />} />
            <Route path="/contract/:id" element={<ContractDetail />} />
          </Routes>
        </AppShell>
      </HashRouter>
    </AppTheme>
  );
}
