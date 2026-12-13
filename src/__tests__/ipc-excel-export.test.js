/**
 * R2 / R9 · Excel 导出 handler（excel:generateRequisition / excel:generateOutsourceDetail）
 *
 * 覆盖：
 *  - **正常路径**：请购单（模板驱动）真的产出 .xlsx；外协明细（不依赖模板）也产出 .xlsx。
 *  - **模板定位**：请购单用的是仓库里真实的模板文件（src/templates/请购单模板.xlsx），
 *    覆盖「模板文件缺失」这个 bug。
 *  - **非法入参被拒**：contractId / shipmentId / orderIds 不合法 → 拒绝。
 *
 * 顺带钉住一件事：**外协明细导出不依赖任何模板文件**（代码里没有 getTemplatePath 调用），
 * 所以它不受模板定位问题影响 —— 回归时别把它误判成同源问题。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const mockHandlers = new Map();
const mockSaveDialog = jest.fn();
const mockOpenPath = jest.fn();

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => 'C:\\fake\\app'),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
  ipcMain: {
    handle: jest.fn((channel, fn) => { mockHandlers.set(channel, fn); }),
    on: jest.fn(),
  },
  dialog: {
    showOpenDialog: jest.fn(),
    showSaveDialog: (...args) => mockSaveDialog(...args),
  },
  shell: {
    openPath: (...args) => mockOpenPath(...args),
    openExternal: jest.fn(),
  },
}));

const mockQuery = jest.fn();
jest.mock('../main/database', () => ({
  query: (...args) => mockQuery(...args),
  run: jest.fn(() => ({ changes: 0, lastInsertRowid: 0 })),
}));

const { registerExcelHandlers } = require('../main/ipc/excel');

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'excel-ipc-'));

function seedQuery(sql) {
  if (sql.includes('FROM contracts WHERE id')) {
    return [{
      id: 1, name: '测试项目', contract_no: 'HT-2026-001', signing_org: '乙方单位',
      delivery_address: '项目地址', contact_person: '张三', our_rep: '李四',
    }];
  }
  if (sql.includes('FROM shipments WHERE id')) {
    return [{
      id: 100, record_date: '2026-12-13', delivery_date: '2026-12-14', service_entry_date: null,
    }];
  }
  if (sql.includes('FROM shipment_items si')) {
    return [{
      ship_qty: 5, id: 10, item_id: 10, name: '交换机', spec: '8口', unit: '台',
      unit_price: 208, is_supplement: 0, sort_order: 1, category: '设备',
    }];
  }
  if (sql.includes('SELECT name FROM contracts')) {
    return [{ name: '测试项目' }];
  }
  if (sql.includes('FROM outsource_items oi')) {
    return [{
      id: 1, order_id: 300, outsourcer: '某外协单位', order_date: '2026-12-01',
      order_remark: '备注', category: '安装', name: '设备安装', quantity: 2,
      unit_price: 50, spec: '', unit: '台',
    }];
  }
  return [];
}

function invoke(channel, payload) {
  const fn = mockHandlers.get(channel);
  if (!fn) throw new Error('未注册的 channel: ' + channel);
  return fn({}, payload);
}

beforeAll(() => {
  registerExcelHandlers();
});

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockImplementation((sql) => seedQuery(sql));
  mockSaveDialog.mockReset();
  mockOpenPath.mockReset();
  mockOpenPath.mockResolvedValue('');
});

describe('R2 / R9 · ipc/excel.js 导出 handler', () => {
  describe('excel:generateRequisition（请购单 · 模板驱动）', () => {
    test('正常路径：产出 xlsx（模板定位生效，不再报「模板文件缺失」）', async () => {
      const out = path.join(TMP_DIR, '请购单.xlsx');
      mockSaveDialog.mockResolvedValue({ canceled: false, filePath: out });

      const result = await invoke('excel:generateRequisition', { contractId: 1, shipmentId: 100 });

      expect(result).toBe(out);
      expect(fs.existsSync(out)).toBe(true);
      expect(fs.statSync(out).size).toBeGreaterThan(0);
      expect(mockOpenPath).toHaveBeenCalledWith(out);
    });

    test('非法 contractId → 拒绝', async () => {
      await expect(
        invoke('excel:generateRequisition', { contractId: 0, shipmentId: 100 })
      ).rejects.toThrow(/contractId/);
      expect(mockSaveDialog).not.toHaveBeenCalled();
    });

    test('非法 shipmentId → 拒绝', async () => {
      await expect(
        invoke('excel:generateRequisition', { contractId: 1, shipmentId: -1 })
      ).rejects.toThrow(/shipmentId/);
      expect(mockSaveDialog).not.toHaveBeenCalled();
    });
  });

  describe('excel:generateOutsourceDetail（外协明细 · 不依赖模板）', () => {
    test('正常路径：产出 xlsx', async () => {
      const out = path.join(TMP_DIR, '外协明细.xlsx');
      mockSaveDialog.mockResolvedValue({ canceled: false, filePath: out });

      const result = await invoke('excel:generateOutsourceDetail', { contractId: 1, orderIds: [300] });

      expect(result).toBe(out);
      expect(fs.existsSync(out)).toBe(true);
      expect(fs.statSync(out).size).toBeGreaterThan(0);
    });

    test('外协明细导出路径里没有模板依赖（不受模板定位问题影响）', () => {
      const src = fs.readFileSync(path.join(__dirname, '..', 'main', 'ipc', 'excel.js'), 'utf-8');
      const handlerBody = src.slice(src.indexOf('excel:generateOutsourceDetail'));
      expect(handlerBody).not.toContain('getTemplatePath');
      expect(handlerBody).not.toContain('模板');
    });

    test('非法 orderIds（空数组）→ 拒绝', async () => {
      await expect(
        invoke('excel:generateOutsourceDetail', { contractId: 1, orderIds: [] })
      ).rejects.toThrow(/orderIds/);
      expect(mockSaveDialog).not.toHaveBeenCalled();
    });
  });
});
