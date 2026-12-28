/**
 * @jest-environment jsdom
 */
/**
 * 场景 3.8 导出 Excel 清单
 *
 * 前置条件：清单有数行（3 行）。
 * 操作：点击「导出」按钮。
 * 预期结果：保存对话框，文件名含合同名，导出 xlsx。
 * 成功判据：文件可打开，行数一致（表头 1 行 + 数据行 N 行 = N+1 行）。
 *
 * 实现说明：
 * ContractDetail.handleExportItems 构造一个 sheet「合同清单」，
 * 通过 window.api.excel.generateWorkbook 调用 IPC 主进程，
 * 主进程用 xlsx 库生成 buffer、写盘、并弹出系统保存对话框。
 * 本测试 mock 住 generateWorkbook，真实地使用 xlsx 库生成文件，
 * 然后反向 XLSX.read 解析，校验 sheet 名与行数。
 *
 * 列序（12 列）：[序号, 系统分类, 设备名称, 规格型号, 单位, 合同数量, 单价, 总价, 已发货, 已安装, 增补, 备注]
 * 增补列（index 10）：is_supplement=2 时导出「是」，否则为空字符串。无「补:」前缀。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import fs from 'fs';
import path from 'path';
import os from 'os';
import * as XLSX from 'xlsx';
import ContractDetail from '../../renderer/pages/ContractDetail';

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

const mockContract = {
  id: 1,
  name: '海怡英济项目',
  contract_amount: 6500,
  status: '进行中',
};

const mockItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
  { id: 2, contract_id: 1, sort_order: 2, category: '监控', name: '枪机支架', spec: 'DS-1212ZJ', unit: '个', quantity: 10, unit_price: 35, total_price: 350, is_supplement: 0, remark: '' },
  { id: 3, contract_id: 1, sort_order: 3, category: '线缆', name: '电源线2*1.5', spec: 'RVV2*1.5', unit: '米', quantity: 1000, unit_price: 2.9, total_price: 2900, is_supplement: 0, remark: '' },
];

describe('场景 3.8 导出 Excel 清单', () => {
  let tmpDir;
  let writtenPath;

  beforeEach(() => {
    // 给 fs 的真实落盘准备一个临时目录，模拟主进程的写盘行为
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scenario-3.8-'));
    writtenPath = null;

    window.api.db.query.mockReset();
    window.api.db.run.mockReset();

    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return mockItems;
      if (sql.includes('shipment_items')) return [{ item_id: 1, total: 10 }];
      if (sql.includes('installation_items')) return [{ item_id: 1, total: 8 }];
      return [];
    });

    // 真实地模拟 IPC 主进程 excel:generateWorkbook 的行为：
    // 用 xlsx 库生成 buffer，按 defaultName 写盘，返回目标路径
    window.api.excel.generateWorkbook.mockImplementation(async ({ sheets, defaultName }) => {
      const wb = XLSX.utils.book_new();
      for (const s of sheets) {
        const ws = XLSX.utils.aoa_to_sheet(s.rows);
        if (s.widths) ws['!cols'] = s.widths;
        XLSX.utils.book_append_sheet(wb, ws, s.name);
      }
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      const dest = path.join(tmpDir, defaultName || 'export.xlsx');
      fs.writeFileSync(dest, buf);
      writtenPath = dest;
      return dest;
    });

    // 静默 alert
    window.alert = jest.fn();
  });

  afterEach(() => {
    cleanup();
    if (tmpDir && fs.existsSync(tmpDir)) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch (e) {
        // ignore
      }
    }
  });

  test('清单有数行 → 点击「导出」→ 弹出保存对话框、文件名含合同名、xlsx 行数与表格一致（12 列布局）', async () => {
    renderContractDetail();

    // 等合同名 / 清单数据渲染完毕
    await screen.findByText('200万POE枪机');
    await screen.findByText('枪机支架');
    await screen.findByText('电源线2*1.5');

    // 找到「导出」按钮（清单 Tab 工具栏上的那个）
    const exportBtn = screen.getByText('导出');
    expect(exportBtn).toBeInTheDocument();

    // 模拟真人点击
    fireEvent.click(exportBtn);

    // 1. 保存对话框（IPC 调用）被触发
    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalledTimes(1);
    });

    // 2. 文件名包含合同名（且为 .xlsx）
    const callArg = window.api.excel.generateWorkbook.mock.calls[0][0];
    expect(callArg.defaultName).toBe('海怡英济项目_合同清单.xlsx');
    expect(callArg.defaultName).toContain(mockContract.name);
    expect(callArg.defaultName).toMatch(/\.xlsx$/);

    // 3. sheets 包含一个名为「合同清单」的工作表
    expect(callArg.sheets).toHaveLength(1);
    expect(callArg.sheets[0].name).toBe('合同清单');

    // 4. 行数：表头 1 行 + 数据 3 行 = 4 行；与表格行数（3 条清单项）一致
    expect(callArg.sheets[0].rows).toHaveLength(mockItems.length + 1);

    // 5. 表头内容（12 列布局，index 10 是「标记(0普通/1合同外/2增补)」、index 11 是「备注」）
    const header = callArg.sheets[0].rows[0];
    expect(header).toEqual([
      '序号', '系统分类', '设备名称', '规格型号', '单位',
      '合同数量', '单价', '总价', '已发货', '已安装', '标记(0普通/1合同外/2增补)', '备注',
    ]);
    expect(header[10]).toBe('标记(0普通/1合同外/2增补)');  // 标记列在 index 10
    expect(header[11]).toBe('备注');  // 备注列在 index 11

    // 6. 数据行第 1 行对应「200万POE枪机」
    // row layout: [序号, 系统分类, 设备名称, 规格型号, 单位, 合同数量, 单价, 总价, 已发货, 已安装, 增补, 备注]
    const firstDataRow = callArg.sheets[0].rows[1];
    expect(firstDataRow[2]).toBe('200万POE枪机');
    expect(firstDataRow[3]).toBe('DS-2CD2T47');
    expect(firstDataRow[4]).toBe('台');
    expect(firstDataRow[5]).toBe(10);
    // 非增补项（is_supplement=0）：row[10] 应为「普通」
    expect(firstDataRow[10]).toBe('普通');

    // 7. 文件实际写到磁盘，可打开（IPC 主进程层）
    expect(writtenPath).not.toBeNull();
    expect(fs.existsSync(writtenPath)).toBe(true);
    expect(path.basename(writtenPath)).toBe('海怡英济项目_合同清单.xlsx');

    // 8. 反向解析写盘后的 xlsx，校验内容
    const fileBuf = fs.readFileSync(writtenPath);
    const wb = XLSX.read(fileBuf, { type: 'buffer' });
    expect(wb.SheetNames).toEqual(['合同清单']);

    const ws = wb.Sheets['合同清单'];
    const parsedRows = XLSX.utils.sheet_to_json(ws, { header: 1 });
    // 行数 = 表头 + 清单项数
    expect(parsedRows.length).toBe(mockItems.length + 1);
    expect(parsedRows[0][2]).toBe('设备名称'); // 表头
    expect(parsedRows[1][2]).toBe('200万POE枪机');
    expect(parsedRows[2][2]).toBe('枪机支架');
    expect(parsedRows[3][2]).toBe('电源线2*1.5');
    // 反向解析后：所有 3 条都是非增补（is_supplement=0 → '普通'）
    expect(parsedRows[1][10]).toBe('普通');
    expect(parsedRows[2][10]).toBe('普通');
    expect(parsedRows[3][10]).toBe('普通');

    // 9. 成功后出现 info 内联提示条（.alert-block-info[role=status]），告知已导出；
    //    不再调用阻塞式 alert。（按类名+role 精确定位，绕开 astryx 内部同名 role=status 节点）
    let ok;
    await waitFor(() => {
      ok = document.querySelector('.alert-block.alert-block-info[role="status"]');
      expect(ok).not.toBeNull();
    });
    expect(ok).toHaveClass('alert-block-dismissible');
    expect(ok.textContent).toMatch(/已导出/);
    expect(ok.textContent).toContain(writtenPath);
    expect(window.alert).not.toHaveBeenCalled();
  });
});
