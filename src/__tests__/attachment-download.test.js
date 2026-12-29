/**
 * 附件下载通道测试（file:downloadAttachment / file:downloadToDirectory）
 *
 * 覆盖：
 *  - 正常路径：单个附件复制到用户选定位置；多选附件选目录后**原文件直落**（无 zip，
 *    同名自动加 (1)(2) 不覆盖）
 *  - 拒绝路径：路径越出 data 目录（R3）、entries 为空、入参不是对象（R2）
 *
 * 这些通道只碰文件系统，不写数据库，因此直接 mock electron 的 dialog / ipcMain。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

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

  test('file:downloadToDirectory 把勾选文件原样落进所选目录（无 zip 产物）', async () => {
    fs.writeFileSync(path.join(mockFilesDir, 'b.txt'), 'B');
    fs.writeFileSync(path.join(mockFilesDir, 'c.txt'), 'C');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmt-dldir-'));
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [dir] });

    const out = await invoke('file:downloadToDirectory', {
      entries: [
        { filePath: 'files/b.txt', name: 'b.txt' },
        { filePath: 'files/c.txt', name: 'c.txt' },
      ],
    });

    expect(out.dir).toBe(dir);
    expect(out.saved.map((s) => s.name)).toEqual(['b.txt', 'c.txt']);
    expect(fs.readFileSync(path.join(dir, 'b.txt'), 'utf8')).toBe('B');
    expect(fs.readFileSync(path.join(dir, 'c.txt'), 'utf8')).toBe('C');
    // 原件不动
    expect(fs.existsSync(path.join(mockFilesDir, 'b.txt'))).toBe(true);
  });

  test('file:downloadToDirectory 同名自动加 (1)(2)，不覆盖不报错', async () => {
    fs.writeFileSync(path.join(mockFilesDir, 'd1.txt'), 'one');
    fs.writeFileSync(path.join(mockFilesDir, 'd2.txt'), 'two');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmt-dldir-'));
    fs.writeFileSync(path.join(dir, '报告.txt'), '目录已有');
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [dir] });

    const out = await invoke('file:downloadToDirectory', {
      entries: [
        { filePath: 'files/d1.txt', name: '报告.txt' },
        { filePath: 'files/d2.txt', name: '报告.txt' },
      ],
    });

    expect(out.saved.map((s) => s.name)).toEqual(['报告(1).txt', '报告(2).txt']);
    expect(fs.readFileSync(path.join(dir, '报告.txt'), 'utf8')).toBe('目录已有');
    expect(fs.readFileSync(path.join(dir, '报告(1).txt'), 'utf8')).toBe('one');
    expect(fs.readFileSync(path.join(dir, '报告(2).txt'), 'utf8')).toBe('two');
  });

  test('file:downloadToDirectory entries 为空 → 抛错（R2，选目录前同步校验）', async () => {
    await expect(invoke('file:downloadToDirectory', { entries: [] })).rejects.toThrow(/不能为空数组/);
  });

  test('file:downloadToDirectory 条目不是对象 → 抛错（R2）', async () => {
    await expect(invoke('file:downloadToDirectory', { entries: ['files/a.txt'] })).rejects.toThrow(/必须是对象/);
  });

  test('file:downloadToDirectory 路径越出 data 目录 → 抛错（R3）', async () => {
    await expect(
      invoke('file:downloadToDirectory', { entries: [{ filePath: '../x.txt', name: 'x.txt' }] })
    ).rejects.toThrow(/非法文件路径/);
  });

  test('file:downloadToDirectory 用户取消选目录 → 返回 null，不落任何文件', async () => {
    // 默认 mock 即 canceled
    const out = await invoke('file:downloadToDirectory', {
      entries: [{ filePath: 'files/b.txt', name: 'b.txt' }],
    });
    expect(out).toBeNull();
  });

  test('批量下载不再有 512MB 总量上限（原文件直写，不再全量进内存）', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'main', 'ipc', 'files.js'), 'utf8');
    expect(src).not.toMatch(/512 \* 1024 \* 1024/);
  });

  test('用户取消保存 → 返回 null，不写文件', async () => {
    dialog.showSaveDialog.mockResolvedValue({ canceled: true });
    const out = await invoke('file:downloadAttachment', { filePath: 'files/a.txt' });
    expect(out).toBeNull();
  });
});
