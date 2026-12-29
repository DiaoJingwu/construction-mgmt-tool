/**
 * @jest-environment jsdom
 *
 * 报表模块改造（feat/ui-report-filter）：
 *  1. 按设备名称筛选 —— 输入即过滤、可清空、空输入显示全部、匹配带「外:/补:」前缀的显示名；
 *  2. 横向滚动时「序号 / 设备名称」两列固定在左侧，表头固定在顶部；
 *  3. 界面合计行跟随当前筛选；⚠️ 报表导出恒全量、不跟随筛选（2026-12-30 用户定稿口径）。
 *
 * 断言一律落在真实 DOM 行为上（行数、单元格文本、内联定位样式），
 * 而不是只断言类名存在。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ShipmentReport from '../../renderer/components/ShipmentReport';
import InstallReport from '../../renderer/components/InstallReport';

const items = [
  { id: 1, sort_order: 1, category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, remark: '', is_supplement: 0 },
  { id: 2, sort_order: 2, category: '监控', name: '支架', spec: 'DS-1212', unit: '个', quantity: 20, unit_price: 35, total_price: 700, remark: '', is_supplement: 0 },
  { id: 3, sort_order: 3, category: '网络', name: '网线', spec: 'CAT6', unit: '米', quantity: 100, unit_price: 5, total_price: 500, remark: '', is_supplement: 1 },
];

const shipmentData = {
  dates: ['2026-01-15'],
  rows: [
    { item_id: 1, record_date: '2026-01-15', quantity: 4 },
    { item_id: 2, record_date: '2026-01-15', quantity: 10 },
  ],
};

const installData = {
  dates: ['2026-02-20'],
  rows: [
    { item_id: 1, record_date: '2026-02-20', quantity: 4 },
    { item_id: 2, record_date: '2026-02-20', quantity: 10 },
  ],
};

function mockShipmentQuery(sql) {
  if (sql.includes('DISTINCT record_date')) return shipmentData.dates.map(d => ({ record_date: d }));
  if (sql.includes('shipment_items si')) return shipmentData.rows;
  if (sql.includes('FROM contracts')) return [{ name: '测试合同' }];
  return [];
}

function mockInstallQuery(sql) {
  if (sql.includes('DISTINCT record_date')) return installData.dates.map(d => ({ record_date: d }));
  if (sql.includes('installation_items ii')) return installData.rows;
  if (sql.includes('FROM contracts')) return [{ name: '测试合同' }];
  return [];
}

function bodyRows(container) {
  return Array.from(container.querySelectorAll('tbody tr'));
}

function rowNames(container) {
  return bodyRows(container).map(tr => {
    const cells = tr.querySelectorAll('td');
    return cells.length > 1 ? cells[1].textContent : '';
  });
}

function footerCells(container) {
  const foot = container.querySelector('tfoot tr');
  return Array.from(foot.querySelectorAll('td'));
}

describe('报表按设备名称筛选 + 冻结列 / 表头固定', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.excel.generateWorkbook.mockReset();
    window.api.shell.openPath.mockReset();
    window.api.excel.generateWorkbook.mockResolvedValue('C:\\test\\report.xlsx');
    window.api.shell.openPath.mockResolvedValue(null);
  });

  // ==========================================================
  // 发货报表
  // ==========================================================
  describe('ShipmentReport', () => {
    beforeEach(() => {
      window.api.db.query.mockImplementation(mockShipmentQuery);
    });

    test('默认显示全部行，合计行与全量一致', async () => {
      const { container } = render(<ShipmentReport contractId={1} items={items} />);
      await screen.findByText('2026-01-15');

      expect(rowNames(container)).toEqual(['枪机', '支架', '外:网线']);
      // 合计行：合同量合计 = 10 + 20 + 100 = 130
      expect(footerCells(container)[1].textContent).toBe('130');
    });

    test('输入设备名称即过滤：行数减少且只剩匹配行', async () => {
      const { container } = render(<ShipmentReport contractId={1} items={items} />);
      await screen.findByText('2026-01-15');
      expect(bodyRows(container)).toHaveLength(3);

      const input = screen.getByLabelText('按设备名称筛选');
      fireEvent.change(input, { target: { value: '枪' } });

      expect(bodyRows(container)).toHaveLength(1);
      expect(rowNames(container)).toEqual(['枪机']);
      // 合计行跟随筛选：合同量合计 = 10
      expect(footerCells(container)[1].textContent).toBe('10');
    });

    test('筛选匹配带「外:」前缀的显示名（输入「网线」命中「外:网线」）', async () => {
      const { container } = render(<ShipmentReport contractId={1} items={items} />);
      await screen.findByText('2026-01-15');

      const input = screen.getByLabelText('按设备名称筛选');
      fireEvent.change(input, { target: { value: '网线' } });

      expect(bodyRows(container)).toHaveLength(1);
      expect(rowNames(container)).toEqual(['外:网线']);
    });

    test('输入「外:」只筛出合同外项', async () => {
      const { container } = render(<ShipmentReport contractId={1} items={items} />);
      await screen.findByText('2026-01-15');

      const input = screen.getByLabelText('按设备名称筛选');
      fireEvent.change(input, { target: { value: '外:' } });

      expect(rowNames(container)).toEqual(['外:网线']);
    });

    test('搜索框内的清空按钮恢复全部行', async () => {
      const { container } = render(<ShipmentReport contractId={1} items={items} />);
      await screen.findByText('2026-01-15');

      const input = screen.getByLabelText('按设备名称筛选');
      fireEvent.change(input, { target: { value: '枪机' } });
      expect(bodyRows(container)).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: '清空搜索' }));

      expect(bodyRows(container)).toHaveLength(3);
      expect(input.value).toBe('');
      expect(footerCells(container)[1].textContent).toBe('130');
    });

    test('无匹配项时给出空态提示而不是报错', async () => {
      const { container } = render(<ShipmentReport contractId={1} items={items} />);
      await screen.findByText('2026-01-15');

      const input = screen.getByLabelText('按设备名称筛选');
      fireEvent.change(input, { target: { value: '不存在的设备' } });

      expect(screen.getByText('没有匹配的设备')).toBeInTheDocument();
      expect(bodyRows(container)).toHaveLength(1);
    });

    test('表头固定 + 序号 / 设备名称两列固定在左侧（内联定位样式）', async () => {
      const { container } = render(<ShipmentReport contractId={1} items={items} />);
      await screen.findByText('2026-01-15');

      const headerCells = Array.from(container.querySelectorAll('thead th'));
      // 表头整体固定在顶部
      headerCells.forEach(th => {
        expect(th.style.position).toBe('sticky');
        expect(th.style.top).toBe('0px');
      });
      // 第 1 列（序号）贴在最左，第 2 列（设备名称）左偏移 = 序号列宽度
      expect(headerCells[0].style.left).toBe('0px');
      expect(parseInt(headerCells[1].style.left, 10)).toBeGreaterThan(0);
      expect(headerCells[1].className).toContain('matrix-col-name');

      // 表体前两列同样固定
      const firstRowCells = Array.from(bodyRows(container)[0].querySelectorAll('td'));
      expect(firstRowCells[0].style.position).toBe('sticky');
      expect(firstRowCells[0].style.left).toBe('0px');
      expect(firstRowCells[1].style.position).toBe('sticky');
      expect(parseInt(firstRowCells[1].style.left, 10)).toBeGreaterThan(0);
    });

    test('报表导出恒全量：筛选后导出仍含全部行与全量合计', async () => {
      const { container } = render(<ShipmentReport contractId={1} items={items} />);
      await screen.findByText('2026-01-15');

      const input = screen.getByLabelText('按设备名称筛选');
      fireEvent.change(input, { target: { value: '枪机' } });
      // 界面仍只显筛选后的 1 行（屏幕合计跟随筛选，不受本口径影响）
      expect(bodyRows(container)).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: '导出' }));
      await waitFor(() => {
        expect(window.api.excel.generateWorkbook).toHaveBeenCalledTimes(1);
      });

      const rows = window.api.excel.generateWorkbook.mock.calls[0][0].sheets[0].rows;
      // 导出仍为：表头 + 全部 3 条明细 + 合计（2026-12-30 定稿：恒全量，不跟随筛选）
      expect(rows).toHaveLength(5);
      expect(rows[1][1]).toBe('枪机');
      expect(rows[2][1]).toBe('支架');
      expect(rows[3][1]).toBe('外:网线');
      // 合计行为全量口径：合同量 130 / 总价 4450
      expect(rows[4][4]).toBe(130);
      expect(rows[4][6]).toBe(4450);
    });

    test('无筛选时导出与全量一致（恒全量口径的平凡场景）', async () => {
      render(<ShipmentReport contractId={1} items={items} />);
      await screen.findByText('2026-01-15');

      fireEvent.click(screen.getByRole('button', { name: '导出' }));
      await waitFor(() => {
        expect(window.api.excel.generateWorkbook).toHaveBeenCalledTimes(1);
      });

      const rows = window.api.excel.generateWorkbook.mock.calls[0][0].sheets[0].rows;
      // 表头 + 3 条明细 + 合计
      expect(rows).toHaveLength(5);
      expect(rows[3][1]).toBe('外:网线');
      expect(rows[4][4]).toBe(130);
      expect(rows[4][6]).toBe(4450);
    });
  });

  // ==========================================================
  // 安装报表
  // ==========================================================
  describe('InstallReport', () => {
    beforeEach(() => {
      window.api.db.query.mockImplementation(mockInstallQuery);
    });

    test('输入设备名称即过滤，清空后恢复全部', async () => {
      const { container } = render(<InstallReport contractId={1} items={items} />);
      await screen.findByText('2026-02-20');
      expect(bodyRows(container)).toHaveLength(3);

      const input = screen.getByLabelText('按设备名称筛选');
      fireEvent.change(input, { target: { value: '支架' } });
      expect(bodyRows(container)).toHaveLength(1);
      expect(rowNames(container)).toEqual(['支架']);
      expect(footerCells(container)[1].textContent).toBe('20');

      fireEvent.click(screen.getByRole('button', { name: '清空搜索' }));
      expect(bodyRows(container)).toHaveLength(3);
    });

    test('表头固定 + 序号 / 设备名称两列固定在左侧', async () => {
      const { container } = render(<InstallReport contractId={1} items={items} />);
      await screen.findByText('2026-02-20');

      const headerCells = Array.from(container.querySelectorAll('thead th'));
      headerCells.forEach(th => {
        expect(th.style.position).toBe('sticky');
        expect(th.style.top).toBe('0px');
      });
      expect(headerCells[0].style.left).toBe('0px');
      expect(parseInt(headerCells[1].style.left, 10)).toBeGreaterThan(0);

      const firstRowCells = Array.from(bodyRows(container)[0].querySelectorAll('td'));
      expect(firstRowCells[0].style.position).toBe('sticky');
      expect(firstRowCells[0].style.left).toBe('0px');
      expect(firstRowCells[1].style.position).toBe('sticky');
    });

    test('报表导出恒全量：筛选后导出仍含全部行与全量合计', async () => {
      const { container } = render(<InstallReport contractId={1} items={items} />);
      await screen.findByText('2026-02-20');

      const input = screen.getByLabelText('按设备名称筛选');
      fireEvent.change(input, { target: { value: '枪机' } });
      // 界面仍只显筛选后的 1 行
      expect(bodyRows(container)).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: '导出' }));
      await waitFor(() => {
        expect(window.api.excel.generateWorkbook).toHaveBeenCalledTimes(1);
      });

      const rows = window.api.excel.generateWorkbook.mock.calls[0][0].sheets[0].rows;
      // 导出仍为：表头 + 全部 3 条明细 + 合计（恒全量，不跟随筛选）
      expect(rows).toHaveLength(5);
      expect(rows[1][1]).toBe('枪机');
      expect(rows[2][1]).toBe('支架');
      expect(rows[3][1]).toBe('外:网线');
      // 合计行为全量口径：合同量 130
      expect(rows[4][4]).toBe(130);
    });
  });

  // ==========================================================
  // CSS 契约：滚动容器 / 冻结列作用域
  // ==========================================================
  describe('global.css 报表区块契约', () => {
    let cssText = '';

    beforeAll(() => {
      cssText = require('fs').readFileSync('renderer/styles/global.css', 'utf8');
    });

    function ruleFor(selector) {
      const re = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}');
      const m = cssText.match(re);
      return m ? m[1] : null;
    }

    test('报表容器双向滚动且高度受控（横向滚动条常驻在表格区底部）', () => {
      const body = ruleFor('.matrix-wrap');
      expect(body).not.toBeNull();
      expect(body).toMatch(/overflow:\s*auto/);
      // 限高写法不限具体形式：数字值（60vh / 700px）或 calc（按视口扣掉顶栏与工具条）都算，
      // 断言的语义是「容器高度受控」
      expect(body).toMatch(/max-height:\s*(?:calc\(|\d)/);
    });

    test('冻结列作用域限定在 .matrix-wrap 内（不影响其他复用 .matrix-table 的组件）', () => {
      // border-collapse: separate 只在 .matrix-wrap 内改写
      expect(cssText).toMatch(/\.matrix-wrap \.matrix-table\s*\{[^}]*border-collapse:\s*separate/);
      // 表头 sticky 规则带 .matrix-wrap 前缀
      expect(cssText).toMatch(/\.matrix-wrap \.matrix-table thead th\s*\{[^}]*top:\s*0/);
      // 全局 table 规则不被改写
      const globalTable = cssText.match(/^table\s*\{([^}]*)\}/m);
      expect(globalTable).not.toBeNull();
      expect(globalTable[1]).not.toMatch(/border-collapse:\s*separate/);
    });
  });
});
