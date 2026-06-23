import React from 'react';
import { HashRouter, Routes, Route, Link } from 'react-router-dom';
import Dashboard from './pages/Dashboard';
import ContractDetail from './pages/ContractDetail';

export default function App() {
  return (
    <HashRouter>
      <div className="app">
        <header className="app-header">
          <Link to="/" className="app-title">智慧工地项目管理工具</Link>
        </header>
        <main className="app-main">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/contract/:id" element={<ContractDetail />} />
          </Routes>
        </main>
      </div>
    </HashRouter>
  );
}
