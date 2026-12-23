/**
 * 场景 1.3：新增项目引导
 *
 * 前置条件：场景 1.1 之后（无任何合同）
 * 操作：点击空状态卡片中的「新增项目」按钮
 * 预期结果：弹出新增项目弹窗，焦点自动落在「项目名称」输入框
 * 成功判据：
 *   - 弹窗可见，输入框可输入
 *   - 点「取消」按钮可关闭弹窗
 *   - 点遮罩（弹窗外灰色区域）不关闭弹窗
 *   - 点弹窗右上角 ✕ 可关闭
 *   - 按 Esc 无效（已知行为，未监听 keydown）
 *
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>
  );
}

// 打开弹窗的公共流程：等到空状态出现，点击「新增项目」按钮，验证弹窗可见
async function openNewProjectModal() {
  renderDashboard();
  // 等待空状态出现（数据为空）
  await screen.findByText(/暂无项目/);
  // 点击空状态中的「新增项目」按钮
  const newBtn = screen.getByRole('button', { name: /新增项目/ });
  fireEvent.click(newBtn);
  // 等待弹窗可见（请输入项目名称标签）
  await screen.findByText(/请输入项目名称/);
}

describe('场景 1.3：新增项目引导', () => {
  beforeEach(() => {
    // 数据库为空：所有 query 返回 []
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('1.3.1 空状态下渲染 Dashboard：显示「暂无项目」与「新增项目」按钮', async () => {
    renderDashboard();
    expect(await screen.findByText(/暂无项目/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /新增项目/ })).toBeInTheDocument();
  });

  test('1.3.2 点击「新增项目」按钮弹出新增项目弹窗', async () => {
    renderDashboard();
    await screen.findByText(/暂无项目/);
    fireEvent.click(screen.getByRole('button', { name: /新增项目/ }));
    // 弹窗可见：含「请输入项目名称」标签与项目名称输入框
    expect(await screen.findByText(/请输入项目名称/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/项目名称/)).toBeInTheDocument();
    // 弹窗标题「新增项目」span 出现在 .modal-header 内
    const headerSpans = document.querySelectorAll('.modal-header span');
    const headerTitle = Array.from(headerSpans).find(s => s.textContent === '新增项目');
    expect(headerTitle).toBeTruthy();
  });

  test('1.3.3 弹窗打开后「项目名称」输入框获得焦点（autoFocus）', async () => {
    await openNewProjectModal();
    const input = screen.getByPlaceholderText(/项目名称/);
    // jsdom 中 autoFocus 触发后 document.activeElement 即为该 input
    expect(document.activeElement).toBe(input);
  });

  test('1.3.4 项目名称输入框可输入', async () => {
    await openNewProjectModal();
    const input = screen.getByPlaceholderText(/项目名称/);
    fireEvent.change(input, { target: { value: '测试项目A' } });
    expect(input.value).toBe('测试项目A');
  });

  test('1.3.5 点「取消」按钮可关闭弹窗', async () => {
    await openNewProjectModal();
    // 弹窗可见
    expect(screen.getByText(/请输入项目名称/)).toBeInTheDocument();
    // 点击「取消」按钮
    fireEvent.click(screen.getByRole('button', { name: /取消/ }));
    // 弹窗消失
    expect(screen.queryByText(/请输入项目名称/)).not.toBeInTheDocument();
    // 项目名称输入框也不再存在
    expect(screen.queryByPlaceholderText(/项目名称/)).not.toBeInTheDocument();
  });

  test('1.3.6 点遮罩（modal-overlay）不关闭弹窗', async () => {
    await openNewProjectModal();
    // 确认弹窗可见
    expect(screen.getByText(/请输入项目名称/)).toBeInTheDocument();
    // 点击 modal-overlay（弹窗外层）
    const overlay = document.querySelector('.modal-overlay');
    expect(overlay).toBeTruthy();
    fireEvent.click(overlay);
    // 弹窗仍在：遮罩点击不再触发关闭，只有 ✕ 可关
    expect(screen.getByText(/请输入项目名称/)).toBeInTheDocument();
    expect(document.querySelector('.modal-overlay')).toBeTruthy();
  });

  test('1.3.7 点击 modal-content 内部不会关闭弹窗（事件 stopPropagation）', async () => {
    await openNewProjectModal();
    expect(screen.getByText(/请输入项目名称/)).toBeInTheDocument();
    // 点击弹窗内容本身（不应该冒泡触发遮罩关闭）
    const content = document.querySelector('.modal-content');
    expect(content).toBeTruthy();
    fireEvent.click(content);
    // 弹窗仍然可见
    expect(screen.getByText(/请输入项目名称/)).toBeInTheDocument();
  });

  test('1.3.8 点弹窗右上角 ✕ 按钮可关闭弹窗', async () => {
    await openNewProjectModal();
    expect(screen.getByText(/请输入项目名称/)).toBeInTheDocument();
    // 关闭按钮是 .modal-header 内的 ✕
    // 整个 DOM 中应有「✕」文本
    const closeBtn = screen.getByRole('button', { name: '关闭' });
    fireEvent.click(closeBtn);
    // 弹窗消失
    expect(screen.queryByText(/请输入项目名称/)).not.toBeInTheDocument();
  });

  test('1.3.9 按 Esc 不会关闭弹窗（已知行为：未监听 keydown）', async () => {
    await openNewProjectModal();
    // 确认弹窗先可见
    expect(screen.getByText(/请输入项目名称/)).toBeInTheDocument();
    // 在文档上触发 Escape
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    // 弹窗仍可见（这是已知行为）
    expect(screen.getByText(/请输入项目名称/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/项目名称/)).toBeInTheDocument();
  });

  test('1.3.10 端到端：空状态 → 点击 → 弹窗 → 取消 → 回到空状态', async () => {
    renderDashboard();
    // 初始空状态
    expect(await screen.findByText(/暂无项目/)).toBeInTheDocument();
    expect(screen.queryByText(/请输入项目名称/)).not.toBeInTheDocument();

    // 点击「新增项目」
    fireEvent.click(screen.getByRole('button', { name: /新增项目/ }));
    expect(await screen.findByText(/请输入项目名称/)).toBeInTheDocument();
    // 焦点自动落在项目名称输入框
    expect(document.activeElement).toBe(screen.getByPlaceholderText(/项目名称/));

    // 点「取消」关闭
    fireEvent.click(screen.getByRole('button', { name: /取消/ }));
    expect(screen.queryByText(/请输入项目名称/)).not.toBeInTheDocument();

    // 仍处于空状态
    expect(screen.getByText(/暂无项目/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /新增项目/ })).toBeInTheDocument();
  });
});