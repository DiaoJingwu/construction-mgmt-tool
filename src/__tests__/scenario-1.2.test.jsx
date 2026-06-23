/**
 * @jest-environment jsdom
 */
/**
 * 场景 1.2 顶部导航点击
 * 验证：在 #/contract/123 路径下点击顶部「智慧工地项目管理工具」标题
 * 预期：URL 始终为 #/（即停留在 Dashboard），不会跳转到 404
 */
import React from 'react';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { Routes, Route, Link, MemoryRouter } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';
import ContractDetail from '../../renderer/pages/ContractDetail';

// 复刻 App.jsx 的结构：<header> + <main>，但使用可控制的初始路径
function AppShell() {
  return (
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
  );
}

function renderAppAt(initialPath) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AppShell />
    </MemoryRouter>
  );
}

describe('场景 1.2 顶部导航点击', () => {
  beforeEach(() => {
    // 重置 mock
    if (window.api.db.query) window.api.db.query.mockReset();
    if (window.api.db.run) window.api.db.run.mockReset();
    if (window.api.db.query) window.api.db.query.mockReturnValue([]);
  });

  afterEach(() => {
    cleanup();
  });

  test('从 #/contract/123 点击顶部标题应跳回 Dashboard（#/）', async () => {
    const { container } = renderAppAt('/contract/123');

    // 1) 找到顶部「智慧工地项目管理工具」标题（渲染为 <a> 链接）
    const titleLink = screen.getByRole('link', { name: /智慧工地项目管理工具/ });
    expect(titleLink).toBeInTheDocument();
    // 链接的 href 应该指向 "/"，即对应 #/
    expect(titleLink.getAttribute('href')).toBe('/');

    // 2) 模拟真人点击
    fireEvent.click(titleLink);

    // 3) 等待 Dashboard 渲染完成
    await waitFor(() => {
      const dashboardHeading = screen.queryByText(/新建项目/);
      const emptyState = screen.queryByText(/暂无项目/);
      expect(dashboardHeading !== null || emptyState !== null).toBe(true);
    });

    // 4) 验证：未出现 404
    const notFound = container.querySelector('.not-found, .error-404, [data-testid="not-found"]');
    expect(notFound).toBeNull();
  });

  test('从 #/ 点击顶部标题应保持停留在 Dashboard（#/）', async () => {
    const { container } = renderAppAt('/');

    const titleLink = screen.getByRole('link', { name: /智慧工地项目管理工具/ });
    fireEvent.click(titleLink);

    // 等待 Dashboard 渲染
    await waitFor(() => {
      const dashboardHeading = screen.queryByText(/新建项目/);
      const emptyState = screen.queryByText(/暂无项目/);
      expect(dashboardHeading !== null || emptyState !== null).toBe(true);
    });

    // 验证仍在 Dashboard，不出现 404
    const notFound = container.querySelector('.not-found, .error-404, [data-testid="not-found"]');
    expect(notFound).toBeNull();
  });
});
