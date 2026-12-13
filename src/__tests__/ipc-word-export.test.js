/**
 * R2 / R9 · Word 导出 handler（word:generateConfirmation / word:generateAcceptance）
 *
 * 覆盖：
 *  - **正常路径**：勾选记录 → 导出到货确认单 / 项目验收单，
 *    真的产出 .docx（内容里能看到合同字段与清单行）。
 *  - **模板定位**：用的是仓库里真实的模板文件（src/templates/*.docx），
 *    覆盖「模板文件缺失」这个 bug —— 修好后不再抛「模板文件缺失」。
 *  - **非法入参被拒**：contractId 非正整数 / shipmentIds 非数组 / 空数组 → 拒绝。
 *
 * 依赖真实模板 + 真实 adm-zip：docx 是 zip 容器，改模板结构会当场炸，
 * 因此本用例同时充当「模板文件没坏」的回归。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');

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

// 主进程读通道的替身：按 SQL 关键字返回固定数据
const mockQuery = jest.fn();
jest.mock('../main/database', () => ({
  query: (...args) => mockQuery(...args),
  run: jest.fn(() => ({ changes: 0, lastInsertRowid: 0 })),
}));

const { registerWordHandlers } = require('../main/ipc/word');

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'word-ipc-'));

/** 合同 + 清单 + 发货明细（够 handler 跑通模板替换与表格重建）。 */
function seedQuery(sql) {
  if (sql.includes('FROM contracts WHERE id')) {
    return [{
      id: 1,
      name: '测试项目',
      client_name: '甲方单位',
      contact_person: '张三',
      our_rep: '李四',
      contract_no: 'HT-2026-001',
      delivery_address: '项目地址',
      project_overview: '项目概况',
    }];
  }
  if (sql.includes('FROM shipment_items si') && sql.includes('ship_qty')) {
    return [{
      ship_qty: 5, id: 10, item_id: 10, name: '交换机', spec: '8口',
      unit: '台', unit_price: 208, is_supplement: 0, sort_order: 1,
    }];
  }
  if (sql.includes('FROM shipment_items si')) {
    return [{
      shipment_id: 100, quantity: 5, name: '交换机', spec: '8口',
      unit: '台', is_supplement: 0, sort_order: 1, shipment_remark: '备注一',
    }];
  }
  if (sql.includes('FROM installation_items ii') && sql.includes('inst_qty')) {
    return [{
      inst_qty: 3, id: 11, item_id: 11, name: '摄像头', spec: '400万',
      unit: '个', unit_price: 100, is_supplement: 0, sort_order: 1,
    }];
  }
  if (sql.includes('FROM installation_items ii')) {
    return [{
      installation_id: 200, quantity: 3, name: '摄像头', spec: '400万',
      unit: '个', is_supplement: 0, sort_order: 1, install_remark: '备注二',
    }];
  }
  // 附件查询（buildImageAppendix）→ 空，不进附录
  return [];
}

function invoke(channel, payload) {
  const fn = mockHandlers.get(channel);
  if (!fn) throw new Error('未注册的 channel: ' + channel);
  return fn({}, payload);
}

/** 读回导出的 docx 里 word/document.xml 的纯文本。 */
function readDocxText(filePath) {
  const zip = new AdmZip(filePath);
  const xml = zip.readAsText('word/document.xml');
  return [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('|');
}

beforeAll(() => {
  registerWordHandlers();
});

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockImplementation((sql) => seedQuery(sql));
  mockSaveDialog.mockReset();
  mockOpenPath.mockReset();
  mockOpenPath.mockResolvedValue('');
});

describe('R2 / R9 · ipc/word.js 导出 handler', () => {
  describe('word:generateConfirmation（到货确认单）', () => {
    test('正常路径：产出 docx，含合同字段与清单行（模板定位生效）', async () => {
      const out = path.join(TMP_DIR, '到货确认单.docx');
      mockSaveDialog.mockResolvedValue({ canceled: false, filePath: out });

      const result = await invoke('word:generateConfirmation', { contractId: 1, shipmentIds: [100] });

      expect(result).toBe(out);
      expect(fs.existsSync(out)).toBe(true);
      expect(mockOpenPath).toHaveBeenCalledWith(out);

      const text = readDocxText(out);
      expect(text).toContain('甲方单位');      // 合同字段已写入模板
      expect(text).toContain('HT-2026-001');   // 合同编号
      expect(text).toContain('交换机');        // 清单行（替换了模板示例行）
      expect(text).not.toContain('8路网络交换机'); // 模板示例行已被替换
    });

    test('模板文件缺失的报错不再出现（修好后导出走通）', async () => {
      const out = path.join(TMP_DIR, '到货确认单2.docx');
      mockSaveDialog.mockResolvedValue({ canceled: false, filePath: out });

      await expect(
        invoke('word:generateConfirmation', { contractId: 1, shipmentIds: [100] })
      ).resolves.toBe(out);
    });

    test('非法 contractId（非正整数）→ 拒绝', async () => {
      await expect(
        invoke('word:generateConfirmation', { contractId: 0, shipmentIds: [100] })
      ).rejects.toThrow(/contractId/);
      expect(mockSaveDialog).not.toHaveBeenCalled();
    });

    test('非法 shipmentIds（非数组）→ 拒绝', async () => {
      await expect(
        invoke('word:generateConfirmation', { contractId: 1, shipmentIds: 'not-an-array' })
      ).rejects.toThrow(/shipmentIds/);
      expect(mockSaveDialog).not.toHaveBeenCalled();
    });

    test('非法 shipmentIds（空数组）→ 拒绝', async () => {
      await expect(
        invoke('word:generateConfirmation', { contractId: 1, shipmentIds: [] })
      ).rejects.toThrow(/shipmentIds/);
      expect(mockSaveDialog).not.toHaveBeenCalled();
    });

    test('shipmentIds 含非正整数 → 拒绝', async () => {
      await expect(
        invoke('word:generateConfirmation', { contractId: 1, shipmentIds: [100, -3] })
      ).rejects.toThrow(/shipmentIds/);
    });

    test('用户取消保存 → 返回 null，不写文件', async () => {
      mockSaveDialog.mockResolvedValue({ canceled: true });
      const result = await invoke('word:generateConfirmation', { contractId: 1, shipmentIds: [100] });
      expect(result).toBeNull();
    });
  });

  describe('word:generateAcceptance（项目验收单）', () => {
    test('正常路径：产出 docx，含合同字段与清单行', async () => {
      const out = path.join(TMP_DIR, '项目验收单.docx');
      mockSaveDialog.mockResolvedValue({ canceled: false, filePath: out });

      const result = await invoke('word:generateAcceptance', { contractId: 1, installationIds: [200] });

      expect(result).toBe(out);
      expect(fs.existsSync(out)).toBe(true);

      const text = readDocxText(out);
      expect(text).toContain('甲方单位');
      expect(text).toContain('摄像头');
    });

    test('非法 contractId → 拒绝', async () => {
      await expect(
        invoke('word:generateAcceptance', { contractId: 'x', installationIds: [200] })
      ).rejects.toThrow(/contractId/);
      expect(mockSaveDialog).not.toHaveBeenCalled();
    });

    test('非法 installationIds（空数组）→ 拒绝', async () => {
      await expect(
        invoke('word:generateAcceptance', { contractId: 1, installationIds: [] })
      ).rejects.toThrow(/installationIds/);
    });
  });
});
