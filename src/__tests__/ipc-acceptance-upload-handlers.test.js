/**
 * R2 / R9 · acceptanceUpload 六个 IPC 通道
 *
 * 覆盖：正常路径（转发 service 的参数正确）+ 非法入参被拒。
 * service 与文件复制在这里都被替身掉 —— service 的行为由
 * src/__tests__/acceptance-uploads.service.test.js 单独覆盖。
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
    showOpenDialog: jest.fn(),
    showSaveDialog: jest.fn(),
  },
  shell: {
    openPath: jest.fn(),
    openExternal: jest.fn(),
  },
}));

const mockService = {
  list: jest.fn(() => Promise.resolve([])),
  actualCostTotal: jest.fn(() => Promise.resolve({ total: 0 })),
  candidates: jest.fn(() => Promise.resolve([])),
  create: jest.fn(() => Promise.resolve({ id: 1 })),
  update: jest.fn(() => Promise.resolve({ id: 1 })),
  remove: jest.fn(() => Promise.resolve({ changes: 1 })),
};

jest.mock('../main/services/acceptanceUploads', () => ({
  SOURCE_TYPES: ['shipment', 'installation', 'outsource'],
  list: (...a) => mockService.list(...a),
  actualCostTotal: (...a) => mockService.actualCostTotal(...a),
  candidates: (...a) => mockService.candidates(...a),
  create: (...a) => mockService.create(...a),
  update: (...a) => mockService.update(...a),
  remove: (...a) => mockService.remove(...a),
}));

const mockCopyIntoDataDir = jest.fn(() => ({
  filePath: 'files/x.pdf',
  fileType: 'pdf',
  originalName: '确认单.pdf',
}));
const mockRemovePhysicalFiles = jest.fn();

jest.mock('../main/services/acceptanceUploadFiles', () => ({
  copyIntoDataDir: (...a) => mockCopyIntoDataDir(...a),
  removePhysicalFiles: (...a) => mockRemovePhysicalFiles(...a),
}));

const { registerIpcHandlers } = require('../main/ipc');
const { authorizePath } = require('../main/ipc/files');

const AUTHORIZED_SRC = 'C:\\tmp\\a.pdf';

function invoke(channel, payload) {
  const fn = mockHandlers.get(channel);
  if (!fn) throw new Error(`未注册的 channel: ${channel}`);
  return fn({}, payload);
}

beforeAll(() => {
  registerIpcHandlers();
});

beforeEach(() => {
  Object.values(mockService).forEach(fn => fn.mockClear());
  mockCopyIntoDataDir.mockClear();
  mockRemovePhysicalFiles.mockClear();
  mockCopyIntoDataDir.mockReturnValue({
    filePath: 'files/x.pdf', fileType: 'pdf', originalName: '确认单.pdf',
  });
  // 模拟「用户经对话框选中了源文件」——主进程把它记进会话授权集合
  authorizePath(AUTHORIZED_SRC);
});

describe('acceptanceUpload · 通道注册', () => {
  test('六个通道都已注册', () => {
    ['acceptanceUpload:list', 'acceptanceUpload:candidates', 'acceptanceUpload:actualCostTotal',
      'acceptanceUpload:create',
      'acceptanceUpload:update', 'acceptanceUpload:remove'].forEach(ch => {
      expect(mockHandlers.has(ch)).toBe(true);
    });
  });

  test('三个旧状态通道已移除（状态只由上传单驱动）', () => {
    expect(mockHandlers.has('shipment:setConfirmed')).toBe(false);
    expect(mockHandlers.has('installation:setConfirmed')).toBe(false);
    expect(mockHandlers.has('outsource:setSettled')).toBe(false);
  });
});

describe('acceptanceUpload · 正常路径', () => {
  test('list 转发 contractId + sourceType', async () => {
    await invoke('acceptanceUpload:list', { contractId: 7, sourceType: 'shipment' });
    expect(mockService.list).toHaveBeenCalledWith(7, 'shipment');
  });

  test('actualCostTotal 转发 contractId + sourceType', async () => {
    await invoke('acceptanceUpload:actualCostTotal', { contractId: 7, sourceType: 'outsource' });
    expect(mockService.actualCostTotal).toHaveBeenCalledWith(7, 'outsource');
  });

  test('candidates 转发 uploadId', async () => {
    await invoke('acceptanceUpload:candidates', { contractId: 7, sourceType: 'installation', uploadId: 3 });
    expect(mockService.candidates).toHaveBeenCalledWith(7, 'installation', 3);
  });

  test('create 复制文件后把 filePath 交给 service', async () => {
    await invoke('acceptanceUpload:create', {
      contractId: 7,
      sourceType: 'shipment',
      uploadDate: '2026-12-08',
      remark: '备注',
      recordIds: [1, 2],
      sources: [{ path: AUTHORIZED_SRC, name: 'a.pdf' }],
    });
    expect(mockCopyIntoDataDir).toHaveBeenCalledWith(AUTHORIZED_SRC);
    const arg = mockService.create.mock.calls[0][0];
    expect(arg.contractId).toBe(7);
    expect(arg.sourceType).toBe('shipment');
    expect(arg.uploadDate).toBe('2026-12-08');
    expect(arg.remark).toBe('备注');
    expect(arg.recordIds).toEqual([1, 2]);
    expect(arg.files).toEqual([{ filePath: 'files/x.pdf', fileType: 'pdf', originalName: '确认单.pdf' }]);
  });

  test('update 转发替换语义的参数', async () => {
    await invoke('acceptanceUpload:update', {
      uploadId: 5,
      uploadDate: '2026-12-09',
      remark: '',
      recordIds: [3],
      keepAttachmentIds: [8],
      addSources: [],
    });
    const arg = mockService.update.mock.calls[0][0];
    expect(arg.uploadId).toBe(5);
    expect(arg.recordIds).toEqual([3]);
    expect(arg.keepAttachmentIds).toEqual([8]);
    expect(arg.addFiles).toEqual([]);
  });

  test('remove 转发 uploadId', async () => {
    await invoke('acceptanceUpload:remove', { uploadId: 5 });
    expect(mockService.remove).toHaveBeenCalledWith(5);
  });

  test('create 失败时把已复制的文件清掉', async () => {
    mockService.create.mockRejectedValueOnce(new Error('记录已被其它上传单关联'));
    await expect(invoke('acceptanceUpload:create', {
      contractId: 7, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [1], sources: [{ path: AUTHORIZED_SRC, name: 'a.pdf' }],
    })).rejects.toThrow(/已被其它上传单关联/);
    expect(mockRemovePhysicalFiles).toHaveBeenCalledWith(['files/x.pdf']);
  });
});

describe('acceptanceUpload · 源文件路径边界（R2/R3）', () => {
  test('未授权的外部路径 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', {
      contractId: 7, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [1], sources: [{ path: 'C:\\Windows\\System32\\config\\SAM', name: 'x.pdf' }],
    })).toThrow(/不是本次会话中选中的文件/);
  });

  test('未授权的外部路径 → 连文件都不复制', () => {
    try {
      invoke('acceptanceUpload:create', {
        contractId: 7, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
        recordIds: [1], sources: [{ path: 'C:\\secret\\a.pdf', name: 'a.pdf' }],
      });
    } catch { /* 预期抛出 */ }
    expect(mockCopyIntoDataDir).not.toHaveBeenCalled();
    expect(mockService.create).not.toHaveBeenCalled();
  });
});

describe('acceptanceUpload · 非法入参被拒', () => {
  test('list 缺 contractId → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:list', { sourceType: 'shipment' })).toThrow(/contractId/);
  });

  test('list sourceType 非法 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:list', { contractId: 1, sourceType: 'bogus' })).toThrow(/sourceType/);
  });

  test('candidates 缺 contractId → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:candidates', { sourceType: 'shipment' })).toThrow(/contractId/);
  });

  test('create 缺 contractId → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', {
      sourceType: 'shipment', uploadDate: '2026-12-08', recordIds: [1],
    })).toThrow(/contractId/);
  });

  test('create sourceType 非法 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', {
      contractId: 1, sourceType: 'bogus', uploadDate: '2026-12-08', recordIds: [1],
    })).toThrow(/sourceType/);
  });

  test('create recordIds 为空 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', {
      contractId: 1, sourceType: 'shipment', uploadDate: '2026-12-08', recordIds: [],
    })).toThrow(/recordIds/);
  });

  test('create uploadDate 非法 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', {
      contractId: 1, sourceType: 'shipment', uploadDate: '不是日期', recordIds: [1],
    })).toThrow(/uploadDate/);
  });

  test('create sources 里的 path 不是字符串 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', {
      contractId: 1, sourceType: 'shipment', uploadDate: '2026-12-08', recordIds: [1],
      sources: [{ path: 123 }],
    })).toThrow(/path/);
  });

  test('update 缺 uploadId → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:update', {
      uploadDate: '2026-12-08', recordIds: [1],
    })).toThrow(/uploadId/);
  });

  test('update recordIds 为空 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:update', {
      uploadId: 1, uploadDate: '2026-12-08', recordIds: [],
    })).toThrow(/recordIds/);
  });

  test('remove 缺 uploadId → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:remove', {})).toThrow(/uploadId/);
  });

  test('actualCostTotal 缺 contractId → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:actualCostTotal', { sourceType: 'outsource' })).toThrow(/contractId/);
  });

  test('actualCostTotal sourceType 非法 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:actualCostTotal', { contractId: 1, sourceType: 'bogus' })).toThrow(/sourceType/);
  });
});


describe('acceptanceUpload · 金额入参（施工金额 / 采购金额）', () => {
  test('create 把两个金额透传给 service', async () => {
    await invoke('acceptanceUpload:create', {
      contractId: 7, sourceType: 'outsource', uploadDate: '2026-12-08', remark: '',
      recordIds: [1], constructionAmount: 1200.5, purchaseAmount: 300,
    });
    const arg = mockService.create.mock.calls[0][0];
    expect(arg.constructionAmount).toBe(1200.5);
    expect(arg.purchaseAmount).toBe(300);
  });

  test('create 不传金额时按 0 透传（存量单兼容）', async () => {
    await invoke('acceptanceUpload:create', {
      contractId: 7, sourceType: 'outsource', uploadDate: '2026-12-08', remark: '',
      recordIds: [1],
    });
    const arg = mockService.create.mock.calls[0][0];
    expect(arg.constructionAmount).toBe(0);
    expect(arg.purchaseAmount).toBe(0);
  });

  test('create 金额为负数 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', {
      contractId: 7, sourceType: 'outsource', uploadDate: '2026-12-08', remark: '',
      recordIds: [1], constructionAmount: -1,
    })).toThrow(/constructionAmount/);
  });

  test('create 金额不是数字 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', {
      contractId: 7, sourceType: 'outsource', uploadDate: '2026-12-08', remark: '',
      recordIds: [1], purchaseAmount: '一千',
    })).toThrow(/purchaseAmount/);
  });

  test('update 把两个金额透传给 service', async () => {
    await invoke('acceptanceUpload:update', {
      uploadId: 5, uploadDate: '2026-12-09', remark: '', recordIds: [3],
      keepAttachmentIds: [8], constructionAmount: 88.5, purchaseAmount: 11.5,
    });
    const arg = mockService.update.mock.calls[0][0];
    expect(arg.constructionAmount).toBe(88.5);
    expect(arg.purchaseAmount).toBe(11.5);
  });

  test('update 金额为负数 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:update', {
      uploadId: 5, uploadDate: '2026-12-09', remark: '', recordIds: [3],
      constructionAmount: -0.5,
    })).toThrow(/constructionAmount/);
  });

  test('update 金额不是数字 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:update', {
      uploadId: 5, uploadDate: '2026-12-09', remark: '', recordIds: [3],
      purchaseAmount: {},
    })).toThrow(/purchaseAmount/);
  });
});
