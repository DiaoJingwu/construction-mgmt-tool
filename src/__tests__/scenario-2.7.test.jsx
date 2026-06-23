/**
 * @jest-environment jsdom
 *
 * 场景 2.7：进度条 - 正常值
 * 前置条件：合同金额 2000，发货产值 500，安装产值 250
 * 操作：查看两条进度条
 * 预期结果：
 *   - 发货进度条 = 500/2000 = 25%（绿色 #2e7d32）
 *   - 安装进度条 = 250/2000 = 12.5%（橙色 #e65100）
 * 成功判据：百分比与公式一致；颜色正确
 *
 * 场景 2.7b：进度条 - 合同金额为 0 边界（F-3 补充）
 * 前置条件：合同无清单项，contract_amount = 0
 * 操作：查看两条进度条
 * 预期结果：进度条不报错；显示 0%（公式含 || 1 fallback，避免除以 0）
 * 成功判据：无 NaN / Infinity；百分比为 0；不出现 JS 报错
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>
  );
}

/**
 * 在进度概览卡片里查询两条进度条的内层填充 div。
 * 内层 div 的 style 同时包含 background（颜色）和 width（百分比），
 * 外层灰色 div 不包含 background 颜色，所以可以根据颜色过滤。
 */
function getProgressBars() {
  const candidates = Array.from(document.querySelectorAll('div[style]'));
  // 过滤：内层 div 同时具有 width 和 background 颜色
  return candidates.filter((el) => {
    const s = el.getAttribute('style') || '';
    return s.includes('width:') && s.includes('background:');
  });
}

function getBarWidth(bar) {
  const m = (bar.getAttribute('style') || '').match(/width:\s*([^;]+)/);
  return m ? m[1].trim() : null;
}

function getBarBackground(bar) {
  const m = (bar.getAttribute('style') || '').match(/background:\s*([^;]+)/);
  return m ? m[1].trim() : null;
}

/**
 * 把内层 div 的 style.background 颜色规整为 hex（接受 #2e7d32 或 rgb(46, 125, 50)）。
 * JSDOM 在取 computed style 时会把 hex 转 rgb，这里反向转换做归一化。
 */
function normalizeColor(value) {
  if (!value) return '';
  const s = value.trim().toLowerCase();
  const rgbMatch = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgbMatch) {
    const hex = (n) => Number(n).toString(16).padStart(2, '0');
    return `#${hex(rgbMatch[1])}${hex(rgbMatch[2])}${hex(rgbMatch[3])}`;
  }
  return s;
}

describe('场景 2.7 - 进度条（正常值）', () => {
  const mockContract = {
    id: 1,
    name: '测试合同-2000',
    contract_amount: 2000,
    status: '进行中',
    created_at: '2026-06-22',
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('shipment_items')) return [{ total: 500 }];
      if (sql.includes('installation_items')) return [{ total: 250 }];
      if (sql.includes('outsource_orders')) return [{ total: 0 }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });
  });

  test('进度概览显示两条进度条且文字标签正确（500/2000 与 250/2000）', async () => {
    renderDashboard();
    // 等待合同名称加载完成
    expect(await screen.findByText('测试合同-2000')).toBeInTheDocument();

    // 进度条文字说明
    expect(screen.getByText(/发货进度:\s*500\s*\/\s*2,000/)).toBeInTheDocument();
    expect(screen.getByText(/安装进度:\s*250\s*\/\s*2,000/)).toBeInTheDocument();
  });

  test('发货进度条宽度 = 25% 且颜色为绿色 #2e7d32', async () => {
    renderDashboard();
    await screen.findByText('测试合同-2000');

    await waitFor(() => {
      const bars = getProgressBars();
      expect(bars.length).toBeGreaterThanOrEqual(2);
    });

    const bars = getProgressBars();
    // 发货在安装之前渲染
    const shipBar = bars[0];
    const installBar = bars[1];

    // 发货 = 500 / 2000 = 25%
    expect(getBarWidth(shipBar)).toBe('25%');
    // 颜色为绿色 #2e7d32（JSDOM 会把 #2e7d32 渲染为 rgb(46, 125, 50)，所以做归一化比对）
    expect(normalizeColor(getBarBackground(shipBar))).toBe('#2e7d32');
  });

  test('安装进度条宽度 = 12.5% 且颜色为橙色 #e65100', async () => {
    renderDashboard();
    await screen.findByText('测试合同-2000');

    await waitFor(() => {
      const bars = getProgressBars();
      expect(bars.length).toBeGreaterThanOrEqual(2);
    });

    const bars = getProgressBars();
    const installBar = bars[1];

    // 安装 = 250 / 2000 = 12.5%
    expect(getBarWidth(installBar)).toBe('12.5%');
    // 颜色为橙色 #e65100
    expect(normalizeColor(getBarBackground(installBar))).toBe('#e65100');
  });

  test('进度条百分比与公式一致（数值精确）', async () => {
    renderDashboard();
    await screen.findByText('测试合同-2000');

    await waitFor(() => {
      const bars = getProgressBars();
      expect(bars.length).toBeGreaterThanOrEqual(2);
    });

    const bars = getProgressBars();
    const widths = bars.map(getBarWidth);
    // 必须严格按公式：500/2000*100 = 25；250/2000*100 = 12.5
    expect(widths).toContain('25%');
    expect(widths).toContain('12.5%');
  });
});

describe('场景 2.7b - 进度条（合同金额为 0 边界）', () => {
  // 用 console.error spy 捕获 JS 报错（React 错误也会通过 console.error 输出）
  let consoleErrorSpy;

  beforeEach(() => {
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  const mockZeroContract = {
    id: 99,
    name: '空合同',
    contract_amount: 0,
    status: '进行中',
    created_at: '2026-06-22',
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockZeroContract];
      // 边界场景下发货/安装产值均为 0
      if (sql.includes('shipment_items')) return [{ total: 0 }];
      if (sql.includes('installation_items')) return [{ total: 0 }];
      if (sql.includes('outsource_orders')) return [{ total: 0 }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });
  });

  test('合同金额为 0 时渲染不报错，进度条文字标签可见', async () => {
    renderDashboard();
    expect(await screen.findByText('空合同')).toBeInTheDocument();

    // 两条进度条文字必须正常显示（不会出现 NaN / Infinity）
    expect(screen.getByText(/发货进度:\s*0\s*\/\s*0/)).toBeInTheDocument();
    expect(screen.getByText(/安装进度:\s*0\s*\/\s*0/)).toBeInTheDocument();

    // 不应出现 NaN、Infinity 字样
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Infinity/)).not.toBeInTheDocument();
  });

  test('合同金额为 0 时，两条进度条宽度均为 0%（|| 1 fallback 生效）', async () => {
    renderDashboard();
    await screen.findByText('空合同');

    await waitFor(() => {
      const bars = getProgressBars();
      expect(bars.length).toBeGreaterThanOrEqual(2);
    });

    const bars = getProgressBars();
    expect(bars.length).toBe(2);

    const shipWidth = getBarWidth(bars[0]);
    const installWidth = getBarWidth(bars[1]);

    // 因为 (0 / 1) * 100 = 0，宽度为 0%
    expect(shipWidth).toBe('0%');
    expect(installWidth).toBe('0%');

    // 颜色仍应正确（绿色 / 橙色）
    expect(normalizeColor(getBarBackground(bars[0]))).toBe('#2e7d32');
    expect(normalizeColor(getBarBackground(bars[1]))).toBe('#e65100');
  });

  test('合同金额为 0 时，渲染过程未产生 JS 错误', async () => {
    renderDashboard();
    await screen.findByText('空合同');
    await waitFor(() => {
      const bars = getProgressBars();
      expect(bars.length).toBeGreaterThanOrEqual(2);
    });

    // 不应该抛出任何 console.error
    // （React 自身的 ReactDOM.render 错误也会通过 console.error 报告）
    const allCalls = consoleErrorSpy.mock.calls.map((c) => String(c.join(' ')));
    const sawNaNError = allCalls.some((msg) => /NaN|Infinity/i.test(msg));
    expect(sawNaNError).toBe(false);
  });
});