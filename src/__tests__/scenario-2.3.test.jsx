/**
 * @jest-environment jsdom
 */
/**
 * 场景 2.3 「导出项目报表」按钮
 * 前置条件：合同有清单/发货/安装/外协数据
 * 操作：点击「导出项目报表」
 * 预期结果：弹出系统保存对话框，文件名 `测试项目A_项目报表.xlsx`
 * 成功判据：生成的 xlsx 文件包含 5 个 sheet（项目概览、合同清单、发货记录、安装记录、外协记录）
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as XLSX from 'xlsx';
import Dashboard from '../../renderer/pages/Dashboard';

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>
  );
}

describe('场景 2.3 导出项目报表', () => {
  let tmpDir;
  let generatedFilePath;

  const mockContract = {
    id: 1,
    name: '测试项目A',
    contract_amount: 5000,
    status: '进行中',
    created_at: '2026-01-15',
  };
  const mockItems = [
    {
      id: 11, contract_id: 1, sort_order: 1, is_supplement: 0,
      category: '空调', name: '风机盘管', spec: 'FP-300', unit: '台',
      quantity: 100, unit_price: 10, total_price: 1000, remark: '',
    },
    {
      id: 12, contract_id: 1, sort_order: 2, is_supplement: 0,
      category: '电气', name: '控制箱', spec: 'KX-1', unit: '台',
      quantity: 50, unit_price: 20, total_price: 1000, remark: '',
    },
  ];
  const mockShipments = [
    {
      id: 21, contract_id: 1, record_date: '2026-02-01', doc_no: 'SH-001',
      item_id: 11, quantity: 60, name: '风机盘管', spec: 'FP-300', unit: '台', unit_price: 10,
    },
    {
      id: 22, contract_id: 1, record_date: '2026-02-05', doc_no: 'SH-002',
      item_id: 12, quantity: 20, name: '控制箱', spec: 'KX-1', unit: '台', unit_price: 20,
    },
  ];
  const mockInstalls = [
    {
      id: 31, contract_id: 1, record_date: '2026-03-01',
      item_id: 11, quantity: 30, remark: 'A区1楼', name: '风机盘管', spec: 'FP-300', unit: '台', unit_price: 10,
    },
  ];
  const mockOutsources = [
    {
      id: 41, contract_id: 1, order_date: '2026-03-10', outsourcer: 'XX公司', total_amount: 800,
      category: '安装', name: '辅材', spec: '通用', unit: '套', quantity: 10, unit_price: 80,
    },
  ];

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'export-test-'));
  });

  afterAll(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.excel.generateWorkbook.mockReset();

    // Mock DB query dispatcher based on SQL
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM contracts') && sql.includes('WHERE id =')) {
        return [mockContract];
      }
      if (sql.includes('SELECT * FROM contracts')) {
        return [mockContract];
      }
      if (sql.includes('FROM contract_items')) {
        return mockItems;
      }
      if (sql.includes('FROM shipments s')) {
        return mockShipments;
      }
      if (sql.includes('FROM installations i')) {
        return mockInstalls;
      }
      if (sql.includes('FROM outsource_orders o')) {
        return mockOutsources;
      }
      if (sql.includes('shipment_items')) return [{ total: 1000 }];
      if (sql.includes('installation_items')) return [{ total: 300 }];
      if (sql.includes('outsource_orders')) return [{ total: 800 }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });

    // Replace generateWorkbook with a real implementation that actually
    // produces a valid xlsx and writes it to disk (simulating the IPC handler)
    window.api.excel.generateWorkbook.mockImplementation(async ({ sheets, defaultName }) => {
      const wb = XLSX.utils.book_new();
      for (const s of sheets) {
        const ws = XLSX.utils.aoa_to_sheet(s.rows);
        if (s.widths) ws['!cols'] = s.widths;
        XLSX.utils.book_append_sheet(wb, ws, s.name);
      }
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      // Simulate the save dialog by using the defaultName as the file path
      const dest = path.join(tmpDir, defaultName);
      fs.writeFileSync(dest, buf);
      generatedFilePath = dest;
      return dest;
    });
  });

  test('点击「导出项目报表」应生成包含 5 个 sheet 的 xlsx 文件，文件名 `测试项目A_项目报表.xlsx`', async () => {
    // 1) Alert 弹窗可能弹出，mock 以免测试挂起
    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

    // 2) 渲染 Dashboard
    renderDashboard();
    await screen.findByText('测试项目A');

    // 3) 找到「导出项目报表」按钮并点击
    const exportBtn = screen.getByText('导出项目报表');
    fireEvent.click(exportBtn);

    // 4) 等待 generateWorkbook 被调用
    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalledTimes(1);
    });

    // 5) 验证 generateWorkbook 接收到的 defaultName 为 "测试项目A_项目报表.xlsx"
    const callArg = window.api.excel.generateWorkbook.mock.calls[0][0];
    expect(callArg.defaultName).toBe('测试项目A_项目报表.xlsx');

    // 6) 验证 sheets 数量为 5
    expect(callArg.sheets).toHaveLength(5);

    // 7) 验证 xlsx 文件实际写盘
    expect(generatedFilePath).toBeDefined();
    expect(fs.existsSync(generatedFilePath)).toBe(true);
    expect(path.basename(generatedFilePath)).toBe('测试项目A_项目报表.xlsx');

    // 8) 读取文件并验证 sheet 数量与名称
    const fileBuf = fs.readFileSync(generatedFilePath);
    const wb = XLSX.read(fileBuf, { type: 'buffer' });
    expect(wb.SheetNames).toHaveLength(5);
    expect(wb.SheetNames).toEqual([
      '项目概览',
      '合同清单',
      '发货记录',
      '安装记录',
      '外协记录',
    ]);

    // 9) 验证成功 alert 已被调用
    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(expect.stringContaining('报表已导出'));
    });

    alertSpy.mockRestore();
  });
});
