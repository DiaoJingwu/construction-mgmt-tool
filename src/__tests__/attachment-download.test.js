/**
 * 附件下载通道测试（file:downloadAttachment / file:downloadZip）
 *
 * 覆盖：
 *  - 正常路径：单个附件复制到用户选定位置；多选附件打成 zip 且条目名/内容正确
 *  - 拒绝路径：路径越出 data 目录（R3）、entries 为空、入参不是对象（R2）
 *
 * 这些通道只碰文件系统，不写数据库，因此直接 mock electron 的 dialog / ipcMain。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');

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
    showSaveDialog: jest.fn(),
  },
  shell: {
    openPath: jest.fn().mockResolvedValue(''),
    openExternal: jest.fn().mockResolvedValue(undefined),
  },
}));

// paths 指向临时目录，模拟 data 目录
const mockTmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cmt-dl-'));
const mockFilesDir = path.join(mockTmpRoot, 'files');
fs.mkdirSync(mockFilesDir, { recursive: true });

jest.mock('../main/paths', () => {
  // jest.mock 的工厂里不能引用外层变量，path 必须在工厂内部 require
  const path = require('path');
  return ({
  getDataDir: () => mockTmpRoot,
  getFilesDir: () => mockFilesDir,
  resolveAttachmentPath: (rel) => path.join(mockTmpRoot, rel),
  resolveAttachmentPathSafe: (rel) => {
    const abs = path.resolve(path.join(mockTmpRoot, rel));
    const base = path.resolve(mockTmpRoot);
    if (abs !== base && !abs.startsWith(base + path.sep)) {
      throw new Error('非法文件路径：必须位于数据目录内');
    }
    return abs;
  },
  isInsideDataDir: (abs) => {
    const base = path.resolve(mockTmpRoot);
    const p = path.resolve(abs);
    return p === base || p.startsWith(base + path.sep);
  },
  });
});

const { registerFileHandlers } = require('../main/ipc/files');
const { dialog } = require('electron');

function invoke(channel, ...args) {
  const fn = mockHandlers.get(channel);
  if (!fn) throw new Error(`handler 未注册: ${channel}`);
  return fn({}, ...args);
}

describe('附件下载通道', () => {
  beforeAll(() => {
    registerFileHandlers();
  });

  beforeEach(() => {
    dialog.showSaveDialog.mockReset();
  });

  test('file:downloadAttachment 把附件复制到用户选定的位置', async () => {
    const src = path.join(mockFilesDir, 'a.txt');
    fs.writeFileSync(src, 'hello');
    const dest = path.join(mockTmpRoot, '导出结果.txt');
    dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: dest });

    const out = await invoke('file:downloadAttachment', {
      filePath: 'files/a.txt',
      defaultName: '导出结果.txt',
    });

    expect(out).toBe(dest);
    expect(fs.readFileSync(dest, 'utf8')).toBe('hello');
    // 原件不动
    expect(fs.existsSync(src)).toBe(true);
  });

  test('file:downloadAttachment 路径越出 data 目录 → 抛错', async () => {
    await expect(
      invoke('file:downloadAttachment', { filePath: '../outside.txt' })
    ).rejects.toThrow(/非法文件路径/);
  });

  test('file:downloadAttachment 附件不存在 → 抛错', async () => {
    await expect(
      invoke('file:downloadAttachment', { filePath: 'files/missing.txt' })
    ).rejects.toThrow(/附件不存在/);
  });

  test('file:downloadZip 打出包含全部条目的 zip', async () => {
    fs.writeFileSync(path.join(mockFilesDir, 'b.txt'), 'B');
    fs.writeFileSync(path.join(mockFilesDir, 'c.txt'), 'C');
    const dest = path.join(mockTmpRoot, '附件打包.zip');
    dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: dest });

    const out = await invoke('file:downloadZip', {
      entries: [
        { filePath: 'files/b.txt', name: 'b.txt' },
        { filePath: 'files/c.txt', name: 'c.txt' },
      ],
      defaultName: '附件打包.zip',
    });

    expect(out).toBe(dest);
    const zip = new AdmZip(dest);
    expect(zip.getEntries().map(e => e.entryName).sort()).toEqual(['b.txt', 'c.txt']);
    expect(zip.readAsText('b.txt')).toBe('B');
  });

  test('file:downloadZip 同名条目自动去重，不互相覆盖', async () => {
    fs.writeFileSync(path.join(mockFilesDir, 'd1.txt'), 'one');
    fs.writeFileSync(path.join(mockFilesDir, 'd2.txt'), 'two');
    const dest = path.join(mockTmpRoot, 'dup.zip');
    dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: dest });

    await invoke('file:downloadZip', {
      entries: [
        { filePath: 'files/d1.txt', name: '报告.txt' },
        { filePath: 'files/d2.txt', name: '报告.txt' },
      ],
    });

    const zip = new AdmZip(dest);
    const names = zip.getEntries().map(e => e.entryName).sort();
    expect(names).toEqual(['报告(1).txt', '报告.txt']);
    expect(zip.readAsText('报告.txt')).toBe('one');
    expect(zip.readAsText('报告(1).txt')).toBe('two');
  });

  test('file:downloadZip entries 为空 → 抛错（R2）', async () => {
    await expect(invoke('file:downloadZip', { entries: [] })).rejects.toThrow(/不能为空数组/);
  });

  test('file:downloadZip 条目不是对象 → 抛错（R2）', async () => {
    await expect(invoke('file:downloadZip', { entries: ['files/a.txt'] })).rejects.toThrow(/必须是对象/);
  });

  test('file:downloadZip 路径越出 data 目录 → 抛错（R3）', async () => {
    await expect(
      invoke('file:downloadZip', { entries: [{ filePath: '../x.txt', name: 'x.txt' }] })
    ).rejects.toThrow(/非法文件路径/);
  });

  test('用户取消保存 → 返回 null，不写文件', async () => {
    dialog.showSaveDialog.mockResolvedValue({ canceled: true });
    const out = await invoke('file:downloadAttachment', { filePath: 'files/a.txt' });
    expect(out).toBeNull();
  });
});
