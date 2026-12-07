/**
 * R9 · IPC handler 注册表与入参校验
 *
 * 每次新增/修改 ipcMain.handle 都要同步补测试：
 *  - 正常路径（channel 确实注册了）
 *  - 非法入参被拒路径（不信任渲染层，R2）
 */

const mockHandlers = new Map();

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
    showOpenDialog: jest.fn().mockResolvedValue({ canceled: true, filePaths: [] }),
    showSaveDialog: jest.fn().mockResolvedValue({ canceled: true }),
  },
  shell: {
    openPath: jest.fn().mockResolvedValue(''),
    openExternal: jest.fn().mockResolvedValue(undefined),
  },
}));

const { registerIpcHandlers } = require('../main/ipc');

const EXPECTED_CHANNELS = [
  // 读
  'db:query',
  // 文件 / 对话框
  'file:selectFiles', 'file:saveFile', 'file:readFile', 'file:deleteFile',
  'dialog:selectExcel', 'dialog:saveFile',
  // Excel / Word 导出
  'excel:generateWorkbook', 'excel:parseWorkbook',
  'excel:generateRequisition', 'excel:generateOutsourceDetail',
  'word:generateConfirmation', 'word:generateAcceptance',
  // 业务域写
  'contract:list',
  'contract:create', 'contract:remove', 'contract:recalcAmount', 'contract:update',
  'contractItem:create', 'contractItem:update', 'contractItem:remove',
  'contractItem:bulkDelete', 'contractItem:bulkMarkSupplement',
  'contractItem:reorder', 'contractItem:bulkImport',
  'shipment:create', 'shipment:update', 'shipment:remove',
  'shipment:setConfirmed', 'shipment:batchImport',
  'installation:create', 'installation:update', 'installation:remove',
  'installation:setConfirmed', 'installation:batchImport',
  'outsource:create', 'outsource:update', 'outsource:remove', 'outsource:setSettled',
  'credential:createPlatform', 'credential:updatePlatform',
  'credential:removePlatform', 'credential:removeAccount', 'credential:bulkImport',
  'attachment:create', 'attachment:remove', 'attachment:removeByPath', 'attachment:listBySource',
  // 外部链接
  'shell:openPath', 'shell:openExternal',
];

function invoke(channel, ...args) {
  const fn = mockHandlers.get(channel);
  if (!fn) throw new Error(`handler 未注册: ${channel}`);
  return fn({}, ...args);
}

describe('R9 · IPC handler 注册表', () => {
  beforeAll(() => {
    registerIpcHandlers();
  });

  test('所有预期 channel 都注册了', () => {
    const missing = EXPECTED_CHANNELS.filter((c) => !mockHandlers.has(c));
    expect(missing).toEqual([]);
    // channel 总数被钉死：新增 handler 要同步更新这个数字与上面的清单
    expect(mockHandlers.size).toBe(EXPECTED_CHANNELS.length);
  });

  test('没有 db:run 通道（渲染层拿不到写通道）', () => {
    expect(mockHandlers.has('db:run')).toBe(false);
  });

  test('contract:list 返回合同列表（只读，无入参）', async () => {
    const rows = await invoke('contract:list');
    expect(Array.isArray(rows)).toBe(true);
  });

  describe('非法入参被拒（R2）', () => {
    test('contract:create 缺 name → 拒绝', () => {
      expect(() => invoke('contract:create', {})).toThrow(/name/);
    });

    test('contract:remove 非正整数 id → 拒绝', () => {
      expect(() => invoke('contract:remove', { id: 0 })).toThrow(/id/);
      expect(() => invoke('contract:remove', { id: 'x' })).toThrow(/id/);
    });

    test('contract:update 字段不在白名单 → 拒绝', () => {
      expect(() => invoke('contract:update', { id: 1, fields: { evil: 1 } })).toThrow(/字段/);
    });

    test('contractItem:create item 含白名单外字段 → 拒绝', () => {
      expect(() =>
        invoke('contractItem:create', { contractId: 1, item: { name: 'x', evil: 1 } })
      ).toThrow(/字段/);
    });

    test('contractItem:create is_supplement 非法值 → 拒绝', () => {
      expect(() =>
        invoke('contractItem:create', {
          contractId: 1,
          item: { name: 'x', quantity: 1, unit_price: 1, is_supplement: 9 },
        })
      ).toThrow(/is_supplement/);
    });

    test('contractItem:bulkDelete ids 为空 → 拒绝', () => {
      expect(() => invoke('contractItem:bulkDelete', { ids: [], contractId: 1 })).toThrow(/ids/);
    });

    test('shipment:create 缺 recordDate → 拒绝', () => {
      expect(() => invoke('shipment:create', { contractId: 1, header: {}, items: [] })).toThrow(/recordDate/);
    });

    test('shipment:setConfirmed 缺 shipmentId → 拒绝', () => {
      expect(() => invoke('shipment:setConfirmed', { confirmed: true })).toThrow(/shipmentId/);
    });

    test('outsource:setSettled 缺 orderId → 拒绝', () => {
      expect(() => invoke('outsource:setSettled', { settled: true })).toThrow(/orderId/);
    });

    test('credential:bulkImport groups 为空 → 拒绝', () => {
      expect(() => invoke('credential:bulkImport', { contractId: 1, groups: [] })).toThrow(/groups/);
    });

    test('attachment:create sourceType 非法 → 拒绝', () => {
      expect(() =>
        invoke('attachment:create', {
          sourceType: 'evil', sourceId: 1, fileType: 'pdf', filePath: 'files/a.pdf', originalName: 'a.pdf',
        })
      ).toThrow(/sourceType/);
    });
  });
});
