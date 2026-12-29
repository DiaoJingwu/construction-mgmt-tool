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
  'file:downloadAttachment', 'file:downloadToDirectory', 'file:importFiles',
  'dialog:selectExcel', 'dialog:saveFile',
  // Excel / Word 导出
  'excel:generateWorkbook', 'excel:parseWorkbook',
  'excel:generateRequisition', 'excel:generateOutsourceDetail',
  'word:generateConfirmation', 'word:generateAcceptance',
  // 业务域写
  'contract:list',
  'contract:create', 'contract:remove', 'contract:recalcAmount', 'contract:update',
  'contract:setStatus',
  'contractItem:create', 'contractItem:update', 'contractItem:remove',
  'contractItem:bulkDelete', 'contractItem:bulkMarkSupplement',
  'contractItem:reorder', 'contractItem:bulkImport',
  'shipment:create', 'shipment:update', 'shipment:remove',
  'shipment:batchImport',
  'express:create', 'express:update', 'express:remove', 'express:openTracking',
  'installation:create', 'installation:update', 'installation:remove',
  'installation:batchImport',
  'outsource:create', 'outsource:update', 'outsource:remove',
  // v17 外协单位库（全局数据，无 contractId）
  'outsourceUnit:list', 'outsourceUnit:create', 'outsourceUnit:update',
  'outsourceUnit:remove', 'outsourceUnit:setStatus',
  // AI / 文本解析（只读，纯函数）
  'ai:parseWorkload',
  'acceptanceUpload:list', 'acceptanceUpload:candidates', 'acceptanceUpload:actualCostTotal',
  'acceptanceUpload:create',
  'acceptanceUpload:update', 'acceptanceUpload:remove',
  'credential:createPlatform', 'credential:updatePlatform',
  'credential:removePlatform', 'credential:removeAccount', 'credential:bulkImport',
  'projectFile:create', 'projectFile:setFavorite', 'projectFile:export', 'projectFile:remove',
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

    test('contract:setStatus 非法状态 → 拒绝', () => {
      expect(() => invoke('contract:setStatus', { id: 1, status: '作废' })).toThrow(/status/);
      expect(() => invoke('contract:setStatus', { id: 1, status: '' })).toThrow(/status/);
      expect(() => invoke('contract:setStatus', { id: 1 })).toThrow(/status/);
    });

    test('contract:setStatus 非正整数 id → 拒绝', () => {
      expect(() => invoke('contract:setStatus', { id: 0, status: '归档' })).toThrow(/id/);
      expect(() => invoke('contract:setStatus', { id: 'x', status: '归档' })).toThrow(/id/);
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

    test('shipment:create header.remark 非字符串 → 拒绝（发货「备注」字段入参校验）', () => {
      expect(() => invoke('shipment:create', {
        contractId: 1, header: { recordDate: '2026-12-01', remark: 123 }, items: [],
      })).toThrow(/remark/);
    });

    test('shipment:create header.remark 超长（>1000）→ 拒绝', () => {
      expect(() => invoke('shipment:create', {
        contractId: 1, header: { recordDate: '2026-12-01', remark: 'x'.repeat(1001) }, items: [],
      })).toThrow(/remark/);
    });

    test('shipment:update header.remark 非字符串 → 拒绝', () => {
      expect(() => invoke('shipment:update', {
        shipmentId: 1, header: { recordDate: '2026-12-01', remark: {} }, items: [],
      })).toThrow(/remark/);
    });

    test('express:create 缺 expressNo → 拒绝', () => {
      expect(() => invoke('express:create', {
        contractId: 1, shipmentId: 1, items: [{ item_id: 1, quantity: 1 }],
      })).toThrow(/expressNo/);
    });

    test('express:create contractId 非正整数 → 拒绝', () => {
      expect(() => invoke('express:create', {
        contractId: 0, shipmentId: 1, expressNo: 'SF1', items: [],
      })).toThrow(/contractId/);
    });

    test('express:create items 含负数量 → 拒绝', () => {
      expect(() => invoke('express:create', {
        contractId: 1, shipmentId: 1, expressNo: 'SF1', items: [{ item_id: 1, quantity: -1 }],
      })).toThrow(/quantity/);
    });

    test('express:create items 的 item_id 非正整数 → 拒绝', () => {
      expect(() => invoke('express:create', {
        contractId: 1, shipmentId: 1, expressNo: 'SF1', items: [{ item_id: 'x', quantity: 1 }],
      })).toThrow(/item_id/);
    });

    test('express:update 缺 id → 拒绝', () => {
      expect(() => invoke('express:update', { expressNo: 'SF1', items: [] })).toThrow(/id/);
    });

    test('express:remove 缺 id → 拒绝', () => {
      expect(() => invoke('express:remove', {})).toThrow(/id/);
    });

    test('express:openTracking 缺 id → 拒绝', () => {
      expect(() => invoke('express:openTracking', {})).toThrow(/id/);
    });

    test('acceptanceUpload:create 缺 contractId → 拒绝', () => {
      expect(() => invoke('acceptanceUpload:create', {
        sourceType: 'shipment', uploadDate: '2026-12-08', recordIds: [1],
      })).toThrow(/contractId/);
    });

    test('acceptanceUpload:create recordIds 为空 → 拒绝', () => {
      expect(() => invoke('acceptanceUpload:create', {
        contractId: 1, sourceType: 'shipment', uploadDate: '2026-12-08', recordIds: [],
      })).toThrow(/recordIds/);
    });

    test('acceptanceUpload:remove 缺 uploadId → 拒绝', () => {
      expect(() => invoke('acceptanceUpload:remove', {})).toThrow(/uploadId/);
    });

    test('credential:bulkImport groups 为空 → 拒绝', () => {
      expect(() => invoke('credential:bulkImport', { contractId: 1, groups: [] })).toThrow(/groups/);
    });

    test('file:importFiles 入参不是数组 → 拒绝', () => {
      expect(() => invoke('file:importFiles', 'not-an-array')).toThrow(/entries/);
    });

    test('file:importFiles 未授权的对话框路径 → 拒绝', () => {
      expect(() => invoke('file:importFiles', [
        { path: 'C:\\pics\\a.jpg', name: 'a.jpg', source: 'dialog' },
      ])).toThrow(/会话/);
    });

    test('file:importFiles source 非法 → 拒绝', () => {
      expect(() => invoke('file:importFiles', [
        { path: 'C:\\pics\\a.jpg', name: 'a.jpg', source: 'evil' },
      ])).toThrow(/source/);
    });

    test('attachment:create sourceType 非法 → 拒绝', () => {
      expect(() =>
        invoke('attachment:create', {
          sourceType: 'evil', sourceId: 1, fileType: 'pdf', filePath: 'files/a.pdf', originalName: 'a.pdf',
        })
      ).toThrow(/sourceType/);
    });

    test('projectFile:create 缺 contractId → 拒绝', () => {
      expect(() =>
        invoke('projectFile:create', { fileName: '合同.pdf', filePath: 'files/a.pdf' })
      ).toThrow(/contractId/);
    });

    test('projectFile:create 缺 fileName → 拒绝', () => {
      expect(() =>
        invoke('projectFile:create', { contractId: 1, filePath: 'files/a.pdf' })
      ).toThrow(/fileName/);
    });

    test('projectFile:create filePath 非字符串 → 拒绝', () => {
      expect(() =>
        invoke('projectFile:create', { contractId: 1, fileName: '合同.pdf', filePath: 123 })
      ).toThrow(/filePath/);
    });

    test('projectFile:create fileSize 非数字 → 拒绝', () => {
      expect(() =>
        invoke('projectFile:create', { contractId: 1, fileName: '合同.pdf', filePath: 'files/a.pdf', fileSize: 'big' })
      ).toThrow(/fileSize/);
    });

    test('projectFile:create fileSize 为负数 → 拒绝', () => {
      expect(() =>
        invoke('projectFile:create', {
          contractId: 1,
          fileName: '合同.pdf',
          filePath: 'files/a.pdf',
          fileSize: -1,
        })
      ).toThrow(/fileSize/);
    });

    test('projectFile:create fileSize 缺省 → 通过（落 NULL，界面显示「—」）', () => {
      expect(() =>
        invoke('projectFile:create', {
          contractId: 1,
          fileName: '合同.pdf',
          filePath: 'files/a.pdf',
        })
      ).not.toThrow();
    });

    test('projectFile:create fileSize 为 0 → 通过（空文件）', () => {
      expect(() =>
        invoke('projectFile:create', {
          contractId: 1,
          fileName: '合同.pdf',
          filePath: 'files/a.pdf',
          fileSize: 0,
        })
      ).not.toThrow();
    });

    test('projectFile:remove ids 为空 → 拒绝', () => {
      expect(() => invoke('projectFile:remove', { ids: [] })).toThrow(/ids/);
    });

    test('projectFile:remove ids 含非正整数 → 拒绝', () => {
      expect(() => invoke('projectFile:remove', { ids: [1, 'x'] })).toThrow(/ids/);
    });

    test('ai:parseWorkload 缺 text → 拒绝', () => {
      expect(() => invoke('ai:parseWorkload', {})).toThrow(/text/);
    });

    test('ai:parseWorkload text 非字符串 → 拒绝', () => {
      expect(() => invoke('ai:parseWorkload', { text: 123 })).toThrow(/text/);
    });

    test('ai:parseWorkload 返回 rows / hints / dateCandidate', () => {
      const r = invoke('ai:parseWorkload', { text: '球机安装 2*300=600' });
      expect(Array.isArray(r.rows)).toBe(true);
      expect(Array.isArray(r.hints)).toBe(true);
      expect(r.rows).toHaveLength(1);
      expect(r.rows[0].name).toBe('球机安装');
      expect(r.dateCandidate).toBeNull();
    });
  });
});
