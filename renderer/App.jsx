import React from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import AppShell from './components/AppShell';
import AppTheme from './components/ui/AppTheme';
import Dashboard from './pages/Dashboard';
import ContractDetail from './pages/ContractDetail';
import ContractsPage from './pages/ContractsPage';

export default function App() {
  return (
    <AppTheme>
      <HashRouter>
        <AppShell>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/contracts" element={<ContractsPage />} />
            <Route path="/contract/:id" element={<ContractDetail />} />
          </Routes>
        </AppShell>
      </HashRouter>
    </AppTheme>
  );
}
