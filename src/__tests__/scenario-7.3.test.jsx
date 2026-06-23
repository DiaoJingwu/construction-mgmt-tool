/**
 * @jest-environment jsdom
 *
 * 场景 7.3 + 7.4：报表 - 导出 Excel / 报表 - 无日期列
 *
 * 场景 7.3：点击「导出Excel」
 *  - 操作：点击「导出Excel」（已实现预期为生成 xlsx 文件）
 *  - 预期结果：保存对话框
 *  - 成功判据：文件可打开，结构与表格一致
 *  - 已知未实现：ShipmentReport / InstallReport 的「导出Excel」按钮目前无 onClick
 *
 * 场景 7.4：报表 - 无日期列
 *  - 前置条件：尚无发货/安装记录
 *  - 操作：进入报表 Tab
 *  - 预期结果：仅显示基础列（无日期列），不报错
 *  - 成功判据：表格渲染正常
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ShipmentReport from '../../renderer/components/ShipmentReport';
import InstallReport from '../../renderer/components/InstallReport';

// 通用 mock 合同清单
const mockItems = [
  { id: 1, sort_order: 1, category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, remark: '' },
  { id: 2, sort_order: 2, category: '监控', name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350, remark: '' },
];

const mockInstallItems = [
  { id: 1, sort_order: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, remark: '' },
];

// 有数据场景：发货
const mockShipmentData = {
  dates: ['2026-01-15', '2026-03-15'],
  items: [
    { item_id: 1, record_date: '2026-01-15', quantity: 5 },
    { item_id: 1, record_date: '2026-03-15', quantity: 3 },
    { item_id: 2, record_date: '2026-01-15', quantity: 5 },
  ],
};

// 有数据场景：安装
const mockInstallData = {
  dates: ['2026-02-20', '2026-04-10'],
  items: [
    { item_id: 1, record_date: '2026-02-20', quantity: 4, remark: 'A栋' },
    { item_id: 1, record_date: '2026-04-10', quantity: 4, remark: 'B栋' },
  ],
};

describe('场景 7.3 - 报表导出 Excel', () => {
  describe('ShipmentReport - 导出 Excel', () => {
    beforeEach(() => {
      window.api.db.query.mockReset();
      window.api.db.run.mockReset();
      window.api.dialog.saveFile.mockReset();
      window.api.excel.generateWorkbook.mockReset();
      window.api.dialog.saveFile.mockResolvedValue('C:\\test\\export.xlsx');
      window.api.excel.generateWorkbook.mockResolvedValue('C:\\test\\export.xlsx');

      window.api.db.query.mockImplementation((sql) => {
        if (sql.includes('DISTINCT record_date')) {
          return mockShipmentData.dates.map((d) => ({ record_date: d }));
        }
        if (sql.includes('shipment_items si')) return mockShipmentData.items;
        return [];
      });
    });

    test('「导出Excel」按钮存在并可点击（已知未挂 onClick，验证不报错）', async () => {
      render(<ShipmentReport contractId={1} items={mockItems} />);

      // 等待数据加载
      await screen.findByText('2026-01-15');

      const exportBtn = screen.getByRole('button', { name: '导出Excel' });
      expect(exportBtn).toBeInTheDocument();

      // 点击按钮，组件应不抛错（因为该按钮当前未挂 onClick）
      expect(() => fireEvent.click(exportBtn)).not.toThrow();
    });

    test('点击「导出Excel」未调用任何 IPC（已知未实现）', async () => {
      render(<ShipmentReport contractId={1} items={mockItems} />);
      await screen.findByText('2026-01-15');

      const exportBtn = screen.getByRole('button', { name: '导出Excel' });
      fireEvent.click(exportBtn);

      // 由于按钮未挂 onClick，IPC 不应被调用
      expect(window.api.dialog.saveFile).not.toHaveBeenCalled();
      expect(window.api.excel.generateWorkbook).not.toHaveBeenCalled();
    });

    test('点击后表格数据仍正常显示', async () => {
      render(<ShipmentReport contractId={1} items={mockItems} />);
      await screen.findByText('2026-01-15');

      const exportBtn = screen.getByRole('button', { name: '导出Excel' });
      fireEvent.click(exportBtn);

      // 数据应仍在
      expect(screen.getByText('枪机')).toBeInTheDocument();
      expect(screen.getByText('2026-03-15')).toBeInTheDocument();
    });
  });

  describe('InstallReport - 导出 Excel', () => {
    beforeEach(() => {
      window.api.db.query.mockReset();
      window.api.db.run.mockReset();
      window.api.dialog.saveFile.mockReset();
      window.api.excel.generateWorkbook.mockReset();
      window.api.dialog.saveFile.mockResolvedValue('C:\\test\\export.xlsx');
      window.api.excel.generateWorkbook.mockResolvedValue('C:\\test\\export.xlsx');

      window.api.db.query.mockImplementation((sql) => {
        if (sql.includes('DISTINCT record_date')) {
          return mockInstallData.dates.map((d) => ({ record_date: d }));
        }
        if (sql.includes('installation_items ii')) return mockInstallData.items;
        return [];
      });
    });

    test('「导出Excel」按钮存在并可点击（已知未挂 onClick，验证不报错）', async () => {
      render(<InstallReport contractId={1} items={mockInstallItems} />);

      await screen.findByText('2026-02-20');

      const exportBtn = screen.getByRole('button', { name: '导出Excel' });
      expect(exportBtn).toBeInTheDocument();

      expect(() => fireEvent.click(exportBtn)).not.toThrow();
    });

    test('点击「导出Excel」未调用任何 IPC（已知未实现）', async () => {
      render(<InstallReport contractId={1} items={mockInstallItems} />);
      await screen.findByText('2026-02-20');

      const exportBtn = screen.getByRole('button', { name: '导出Excel' });
      fireEvent.click(exportBtn);

      expect(window.api.dialog.saveFile).not.toHaveBeenCalled();
      expect(window.api.excel.generateWorkbook).not.toHaveBeenCalled();
    });

    test('点击后表格数据仍正常显示', async () => {
      render(<InstallReport contractId={1} items={mockInstallItems} />);
      await screen.findByText('2026-02-20');

      const exportBtn = screen.getByRole('button', { name: '导出Excel' });
      fireEvent.click(exportBtn);

      expect(screen.getByText('枪机')).toBeInTheDocument();
      expect(screen.getByText('2026-04-10')).toBeInTheDocument();
    });
  });
});

describe('场景 7.4 - 报表无日期列（无数据场景）', () => {
  describe('ShipmentReport - 无发货记录', () => {
    beforeEach(() => {
      window.api.db.query.mockReset();
      window.api.db.run.mockReset();
      window.api.dialog.saveFile.mockReset();
      window.api.excel.generateWorkbook.mockReset();

      // 无任何发货记录
      window.api.db.query.mockImplementation((sql) => {
        if (sql.includes('DISTINCT record_date')) return [];
        if (sql.includes('shipment_items si')) return [];
        return [];
      });
    });

    test('渲染时不报错', () => {
      expect(() => render(<ShipmentReport contractId={1} items={mockItems} />)).not.toThrow();
    });

    test('基础列渲染正常（序号、设备名称、规格型号、单位、合同量、单价、总价、已发合计、已发产值、剩余、备注）', async () => {
      render(<ShipmentReport contractId={1} items={mockItems} />);

      // 等待表头渲染
      await waitFor(() => {
        expect(screen.getByText('序号')).toBeInTheDocument();
      });

      expect(screen.getByText('设备名称')).toBeInTheDocument();
      expect(screen.getByText('规格型号')).toBeInTheDocument();
      expect(screen.getByText('单位')).toBeInTheDocument();
      expect(screen.getByText('合同量')).toBeInTheDocument();
      expect(screen.getByText('单价')).toBeInTheDocument();
      expect(screen.getByText('总价')).toBeInTheDocument();
      expect(screen.getByText('已发合计')).toBeInTheDocument();
      expect(screen.getByText('已发产值')).toBeInTheDocument();
      expect(screen.getByText('剩余')).toBeInTheDocument();
      expect(screen.getByText('备注')).toBeInTheDocument();
    });

    test('不出现任何日期列（无 2026-01-15 等日期表头）', async () => {
      render(<ShipmentReport contractId={1} items={mockItems} />);

      await waitFor(() => {
        expect(screen.getByText('序号')).toBeInTheDocument();
      });

      // 检查 th 元素里没有日期格式的列
      const table = document.querySelector('table');
      const ths = table.querySelectorAll('thead th');
      const headerTexts = Array.from(ths).map((th) => th.textContent.trim());

      // 期望的列
      const expected = ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价',
        '已发合计', '已发产值', '剩余', '备注'];

      // 实际不应出现任何形如 2026-XX-XX 的日期列
      const datePattern = /^\d{4}-\d{2}-\d{2}$/;
      headerTexts.forEach((text) => {
        expect(text).not.toMatch(datePattern);
      });

      // 表头应只有基础列
      expect(headerTexts).toEqual(expect.arrayContaining(expected));
    });

    test('表体行渲染正常（即便数据为空）', async () => {
      render(<ShipmentReport contractId={1} items={mockItems} />);

      await waitFor(() => {
        expect(screen.getByText('枪机')).toBeInTheDocument();
      });

      expect(screen.getByText('支架')).toBeInTheDocument();
      // 合计列存在
      expect(screen.getByText('合计')).toBeInTheDocument();
    });
  });

  describe('InstallReport - 无安装记录', () => {
    beforeEach(() => {
      window.api.db.query.mockReset();
      window.api.db.run.mockReset();
      window.api.dialog.saveFile.mockReset();
      window.api.excel.generateWorkbook.mockReset();

      // 无任何安装记录
      window.api.db.query.mockImplementation((sql) => {
        if (sql.includes('DISTINCT record_date')) return [];
        if (sql.includes('installation_items ii')) return [];
        return [];
      });
    });

    test('渲染时不报错', () => {
      expect(() => render(<InstallReport contractId={1} items={mockInstallItems} />)).not.toThrow();
    });

    test('基础列渲染正常（序号、设备名称、规格型号、单位、合同量、已装合计、已装产值、安装位置、备注）', async () => {
      render(<InstallReport contractId={1} items={mockInstallItems} />);

      await waitFor(() => {
        expect(screen.getByText('序号')).toBeInTheDocument();
      });

      expect(screen.getByText('设备名称')).toBeInTheDocument();
      expect(screen.getByText('规格型号')).toBeInTheDocument();
      expect(screen.getByText('单位')).toBeInTheDocument();
      expect(screen.getByText('合同量')).toBeInTheDocument();
      expect(screen.getByText('已装合计')).toBeInTheDocument();
      expect(screen.getByText('已装产值')).toBeInTheDocument();
      expect(screen.getByText(/安装位置/)).toBeInTheDocument();
      expect(screen.getByText('备注')).toBeInTheDocument();
    });

    test('不出现任何日期列', async () => {
      render(<InstallReport contractId={1} items={mockInstallItems} />);

      await waitFor(() => {
        expect(screen.getByText('序号')).toBeInTheDocument();
      });

      const table = document.querySelector('table');
      const ths = table.querySelectorAll('thead th');
      const headerTexts = Array.from(ths).map((th) => th.textContent.trim());

      const datePattern = /^\d{4}-\d{2}-\d{2}$/;
      headerTexts.forEach((text) => {
        expect(text).not.toMatch(datePattern);
      });
    });

    test('表体行渲染正常（即便数据为空）', async () => {
      render(<InstallReport contractId={1} items={mockInstallItems} />);

      await waitFor(() => {
        expect(screen.getByText('枪机')).toBeInTheDocument();
      });

      expect(screen.getByText('合计')).toBeInTheDocument();
    });
  });
});