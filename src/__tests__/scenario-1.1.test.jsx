/**
 * @jest-environment jsdom
 *
 * 测试场景 1.1：首次打开应用（无任何合同）
 *
 * 前置条件：删除 %APPDATA%/construction-mgmt-tool/db/construction.db 后启动
 * 预期结果：
 *   - 顶部显示「智慧工地项目管理工具」
 *   - Dashboard 中央显示空状态卡片，文案「暂无项目，点击新建」
 *   - 顶部「合同」下拉框为空或仅有占位项
 *   - 不报错，无红色错误提示
 *
 * 这里通过 mock window.api.db.query 返回空合同列表，
 * 模拟"刚启动时数据库内无任何合同"的场景。
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import App from '../../renderer/App';

// App 内部已使用 HashRouter 包裹，因此这里直接渲染即可，
// 不需要再嵌套 MemoryRouter，否则会触发
// "You cannot render a <Router> inside another <Router>"。
function renderApp() {
  return render(<App />);
}

describe('场景 1.1：首次打开应用（无任何合同）', () => {
  beforeEach(() => {
    // 重置 mock，确保相互隔离
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockReturnValue([]);
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
  });

  test('顶部应显示「智慧工地项目管理工具」标题', async () => {
    renderApp();
    expect(
      await screen.findByText('智慧工地项目管理工具')
    ).toBeInTheDocument();
  });

  test('Dashboard 中央显示空状态卡片，文案「暂无项目，点击新建」', async () => {
    renderApp();
    // 文案精确匹配
    const emptyText = await screen.findByText('暂无项目，点击新建');
    expect(emptyText).toBeInTheDocument();

    // 卡片上同时存在「新建项目」按钮
    expect(screen.getByRole('button', { name: '新建项目' })).toBeInTheDocument();
  });

  test('空状态下无「合同」下拉框（select 元素）', async () => {
    renderApp();
    // 等待 Dashboard 完成首屏渲染
    await screen.findByText('暂无项目，点击新建');

    // 空状态时 Dashboard 不渲染顶部下拉框（参考 Dashboard.jsx 第 203-213 行）
    // 整个 app 中应当没有任何 select 元素
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  test('空状态下不出现「数据库异常」红色错误提示', async () => {
    renderApp();
    await screen.findByText('暂无项目，点击新建');

    // 不应出现数据库异常 / 重试按钮
    expect(screen.queryByText(/数据库异常/)).toBeNull();
    expect(screen.queryByText(/重试/)).toBeNull();
  });

  test('数据库查询返回空数组时，不抛出异常', async () => {
    // 即使 db.query 被多次调用（loadData 会调用 SELECT * FROM contracts）
    // 也不应当抛出错误，且能完成渲染
    window.api.db.query.mockImplementation(async (sql) => {
      // 模拟空 DB：所有 SELECT 都返回空数组
      return [];
    });

    renderApp();

    await waitFor(() => {
      expect(screen.getByText('暂无项目，点击新建')).toBeInTheDocument();
    });

    // 应被调用至少一次（contracts 查询）
    expect(window.api.db.query).toHaveBeenCalled();
    const calledSql = window.api.db.query.mock.calls.map(c => c[0]).join('\n');
    expect(calledSql).toMatch(/SELECT \* FROM contracts/);
  });
});