/**
 * R2 / R3 / R9 · 文件与外部链接 handler
 *
 * 覆盖：
 *  - R2 入参校验（fileType 枚举、src 绝对路径、URL 协议白名单）
 *  - R3 路径边界（readFile / deleteFile / openPath 只认 data 目录内或本会话授权路径）
 *  - R9 新增/修改的 ipcMain.handle 必须有"正常路径 + 非法入参被拒"两类用例
 */

const path = require('path');
const fs = require('fs');
const os = require('os');

const mockHandlers = new Map();
const mockOpenDialog = jest.fn();
const mockSaveDialog = jest.fn();
const mockOpenPath = jest.fn();
const mockOpenExternal = jest.fn();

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
    showOpenDialog: (...args) => mockOpenDialog(...args),
    showSaveDialog: (...args) => mockSaveDialog(...args),
  },
  shell: {
    openPath: (...args) => mockOpenPath(...args),
    openExternal: (...args) => mockOpenExternal(...args),
  },
}));

const files = require('../main/ipc/files');

const DATA_DIR = path.join('C:\\fake\\app', 'data');

/** 取出注册好的 handler 并调用。 */
function invoke(channel, ...args) {
  const fn = mockHandlers.get(channel);
  if (!fn) throw new Error(`handler 未注册: ${channel}`);
  return fn({}, ...args);
}

describe('R2/R3 · ipc/files.js', () => {
  beforeAll(() => {
    files.registerFileHandlers();
  });

  beforeEach(() => {
    files._resetAuthorizedPaths();
    mockOpenDialog.mockReset();
    mockSaveDialog.mockReset();
    mockOpenPath.mockReset();
    mockOpenExternal.mockReset();
    mockOpenPath.mockResolvedValue('');
    mockOpenExternal.mockResolvedValue(undefined);
  });

  describe('file:selectFiles（R2 枚举校验）', () => {
    test('合法 fileType → 走系统对话框并返回路径', async () => {
      mockOpenDialog.mockResolvedValue({ canceled: false, filePaths: ['C:\\pics\\a.jpg'] });
      const paths = await invoke('file:selectFiles', 'image');
      expect(mockOpenDialog).toHaveBeenCalled();
      expect(paths).toEqual(['C:\\pics\\a.jpg']);
    });

    test('非法 fileType → 拒绝', async () => {
      await expect(invoke('file:selectFiles', 'exe')).rejects.toThrow(/fileType/);
      expect(mockOpenDialog).not.toHaveBeenCalled();
    });

    test('用户取消 → 空数组', async () => {
      mockOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
      expect(await invoke('file:selectFiles', 'pdf')).toEqual([]);
    });
  });

  describe('file:saveFile（R3 授权 + 扩展名 + 存在性）', () => {
    let tmpDir;
    let tmpFile;

    beforeAll(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ipc-files-'));
      tmpFile = path.join(tmpDir, 'a.jpg');
      fs.writeFileSync(tmpFile, 'x');
    });

    afterAll(() => {
      fs.rmSync(tmpDir, { recursive: true });
    });

    test('未授权的外部路径 → 拒绝（渲染层不能凭空指定任意路径）', async () => {
      await expect(invoke('file:saveFile', tmpFile)).rejects.toThrow(/会话/);
    });

    test('非绝对路径 → 拒绝', async () => {
      await expect(invoke('file:saveFile', 'a.jpg')).rejects.toThrow(/绝对路径/);
    });

    test('已授权但扩展名不支持 → 拒绝', async () => {
      const exe = path.join(tmpDir, 'a.exe');
      fs.writeFileSync(exe, 'x');
      files.authorizePath(exe);
      await expect(invoke('file:saveFile', exe)).rejects.toThrow(/文件类型/);
    });

    test('已授权且扩展名合法 → 返回 data/files 下的相对路径', async () => {
      files.authorizePath(tmpFile);
      const rel = await invoke('file:saveFile', tmpFile);
      expect(rel).toMatch(/^files\//);
      expect(rel).toMatch(/\.jpg$/);
    });
  });

  describe('file:readFile（R3 边界）', () => {
    test('data 目录外的路径 → 拒绝', async () => {
      await expect(invoke('file:readFile', 'C:\\Windows\\System32\\config\\SAM'))
        .rejects.toThrow(/数据目录/);
    });

    test('../ 越界路径 → 拒绝', async () => {
      await expect(invoke('file:readFile', '../../secret.txt')).rejects.toThrow(/数据目录/);
    });

    test('data 目录内但文件不存在 → 返回 null（不是抛错）', async () => {
      expect(await invoke('file:readFile', 'files/not-exist.jpg')).toBeNull();
    });
  });

  describe('file:deleteFile（R3 边界）', () => {
    test('data 目录外的路径 → 拒绝（不删除）', async () => {
      const outside = path.join(os.tmpdir(), 'ipc-files-should-not-delete.txt');
      fs.writeFileSync(outside, 'keep me');
      const ok = await invoke('file:deleteFile', outside);
      expect(ok).toBe(false);
      expect(fs.existsSync(outside)).toBe(true);
      fs.rmSync(outside);
    });

    test('../ 越界路径 → 拒绝', async () => {
      expect(await invoke('file:deleteFile', '../../secret.txt')).toBe(false);
    });
  });

  describe('shell:openPath（R3 边界）', () => {
    test('data 目录外的绝对路径 → 拒绝', async () => {
      await expect(invoke('shell:openPath', 'C:\\Windows\\System32\\config\\SAM'))
        .rejects.toThrow(/非法文件路径/);
      expect(mockOpenPath).not.toHaveBeenCalled();
    });

    test('本会话授权过的导出文件 → 放行', async () => {
      const exported = path.join(os.tmpdir(), 'ipc-files-export.xlsx');
      files.authorizePath(exported);
      await invoke('shell:openPath', exported);
      expect(mockOpenPath).toHaveBeenCalledWith(exported);
    });

    test('data 目录内的相对路径 → 放行', async () => {
      await invoke('shell:openPath', 'files/a.jpg');
      expect(mockOpenPath).toHaveBeenCalledWith(path.join(DATA_DIR, 'files', 'a.jpg'));
    });
  });

  describe('shell:openExternal（R2 协议白名单）', () => {
    // 该 handler 是同步注册的，非法入参同步抛错；
    // Electron 会把同步 throw 转成渲染层拿到的 rejected promise，语义一致。
    test('http / https 放行', async () => {
      await invoke('shell:openExternal', 'https://example.com/a');
      await invoke('shell:openExternal', 'http://example.com/a');
      expect(mockOpenExternal).toHaveBeenCalledTimes(2);
    });

    test('file: / javascript: / data: / ftp: 全部拒绝', () => {
      const bad = [
        'file:///C:/Windows/System32/config/SAM',
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'ftp://example.com/x',
        'ms-msdt:/id',
      ];
      bad.forEach((url) => {
        expect(() => invoke('shell:openExternal', url)).toThrow(/http/);
      });
      expect(mockOpenExternal).not.toHaveBeenCalled();
    });

    test('非字符串 / 空串拒绝', () => {
      expect(() => invoke('shell:openExternal', null)).toThrow();
      expect(() => invoke('shell:openExternal', '')).toThrow();
    });
  });

  describe('assertSafeExternalUrl（纯函数）', () => {
    test('返回规范化后的 href', () => {
      expect(files.assertSafeExternalUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    });

    test('拒绝非 http(s)', () => {
      expect(() => files.assertSafeExternalUrl('file:///c:/x')).toThrow(/http/);
    });
  });
});
