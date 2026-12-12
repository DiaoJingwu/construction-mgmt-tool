/**
 * P0 拖拽卡死修复 · 主进程侧回归
 *
 * 覆盖任务要求的四条：
 *  1. preload 拖拽路径**不再有同步 IPC**（sendSync 全量消失）
 *  2. 拖拽保存走**异步**通道 file:importFiles，且被拒路径仍然被拒
 *  3. zip 打包走**从磁盘添加文件**（addLocalFileAsync），不把附件整读进内存
 *  4. 主进程里不再有 file:authorizeDropped 这类同步授权通道
 */

const path = require('path');
const fs = require('fs');
const os = require('os');
const AdmZip = require('adm-zip');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'import-files-'));
const mockHandlers = new Map();
const mockSaveDialog = jest.fn();
const mockOpenDialog = jest.fn();

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => process.env.IMPORT_TEST_APP_PATH),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
  ipcMain: {
    handle: jest.fn((channel, fn) => { mockHandlers.set(channel, fn); }),
    on: jest.fn(),
  },
  dialog: {
    showOpenDialog: (...a) => mockOpenDialog(...a),
    showSaveDialog: (...a) => mockSaveDialog(...a),
  },
  shell: { openPath: jest.fn(), openExternal: jest.fn() },
}));

process.env.IMPORT_TEST_APP_PATH = TMP_ROOT;

const files = require('../main/ipc/files');
const { getFilesDir } = require('../main/paths');

function invoke(channel, ...args) {
  const fn = mockHandlers.get(channel);
  if (!fn) throw new Error(`handler 未注册: ${channel}`);
  return fn({}, ...args);
}

beforeAll(() => {
  files.registerFileHandlers();
});

beforeEach(() => {
  files._resetAuthorizedPaths();
  files._resetImportedFiles();
  mockSaveDialog.mockReset();
  mockOpenDialog.mockReset();
});

describe('file:importFiles（拖拽 / 选中的文件一次性异步导入）', () => {
  test('通道已注册（取代旧的同步授权通道）', () => {
    expect(mockHandlers.has('file:importFiles')).toBe(true);
  });

  test('入参不是数组 → 同步拒绝', () => {
    expect(() => invoke('file:importFiles', 'not-an-array')).toThrow(/entries/);
    expect(() => invoke('file:importFiles', [])).toThrow(/entries/);
  });

  test('source 非法 → 同步拒绝', () => {
    expect(() => invoke('file:importFiles', [
      { path: 'C:\\pics\\a.jpg', name: 'a.jpg', source: 'evil' },
    ])).toThrow(/source/);
  });

  test('source=dialog 但路径未经本会话授权 → 同步拒绝（渲染层不能凭空指定路径）', () => {
    expect(() => invoke('file:importFiles', [
      { path: 'C:\\secret\\a.jpg', name: 'a.jpg', source: 'dialog' },
    ])).toThrow(/会话/);
  });

  test('拖拽文件 → 复制进 data/files 并返回相对路径', async () => {
    const src = path.join(TMP_ROOT, '外置照片.jpg');
    fs.writeFileSync(src, 'x');
    const res = await invoke('file:importFiles', [
      { path: src, name: '外置照片.jpg', source: 'drop' },
    ]);
    expect(res.failed).toEqual([]);
    expect(res.files).toHaveLength(1);
    expect(res.files[0].filePath.startsWith('files/')).toBe(true);
    expect(res.files[0].filePath.endsWith('.jpg')).toBe(true);
    expect(res.files[0].name).toBe('外置照片.jpg');
    expect(res.files[0].fileType).toBe('image');

    const abs = path.join(getFilesDir(), path.basename(res.files[0].filePath));
    expect(fs.existsSync(abs)).toBe(true);
    expect(fs.readFileSync(abs, 'utf-8')).toBe('x');
  });

  test('不支持的扩展名 → 进 failed（可见原因），不抛错也不写库', async () => {
    const src = path.join(TMP_ROOT, '木马.exe');
    fs.writeFileSync(src, 'x');
    const res = await invoke('file:importFiles', [
      { path: src, name: '木马.exe', source: 'drop' },
    ]);
    expect(res.files).toEqual([]);
    expect(res.failed).toHaveLength(1);
    expect(res.failed[0].reason).toMatch(/文件类型/);
  });

  test('源文件不存在 → 进 failed，不影响其它文件', async () => {
    const ok = path.join(TMP_ROOT, '在的.png');
    fs.writeFileSync(ok, 'x');
    const res = await invoke('file:importFiles', [
      { path: path.join(TMP_ROOT, '不在的.png'), name: '不在的.png', source: 'drop' },
      { path: ok, name: '在的.png', source: 'drop' },
    ]);
    expect(res.files).toHaveLength(1);
    expect(res.failed).toHaveLength(1);
    expect(res.failed[0].reason).toMatch(/不存在/);
  });

  test('导入登记表：只有本次导入的文件可被引用', async () => {
    const src = path.join(TMP_ROOT, '登记.pdf');
    fs.writeFileSync(src, 'x');
    const res = await invoke('file:importFiles', [
      { path: src, name: '登记.pdf', source: 'drop' },
    ]);
    expect(files.isImportedFile(res.files[0].filePath)).toBe(true);
    expect(files.isImportedFile('files/别人家的.pdf')).toBe(false);
  });
});

describe('file:downloadZip（从磁盘添加文件，不整读进内存）', () => {
  test('走 addLocalFileAsync，且不把附件整读进内存', async () => {
    const dataFiles = getFilesDir();
    fs.mkdirSync(dataFiles, { recursive: true });
    fs.writeFileSync(path.join(dataFiles, 'a.pdf'), 'pdf-body');
    fs.writeFileSync(path.join(dataFiles, 'b.pdf'), 'pdf-body-2');

    const readSyncSpy = jest.spyOn(fs, 'readFileSync');
    const readAsyncSpy = jest.spyOn(fs, 'readFile');
    const outPath = path.join(TMP_ROOT, 'out.zip');
    mockSaveDialog.mockResolvedValue({ canceled: false, filePath: outPath });

    const out = await invoke('file:downloadZip', {
      entries: [
        { filePath: 'files/a.pdf', name: 'a.pdf' },
        { filePath: 'files/b.pdf', name: 'a.pdf' },
      ],
      defaultName: '附件打包.zip',
    });

    // ⚠️ 关键：不再用 fs.readFileSync 把附件整读进内存（改走 adm-zip 的异步磁盘读取）
    expect(readSyncSpy).not.toHaveBeenCalled();
    expect(readAsyncSpy).toHaveBeenCalled();
    expect(fs.existsSync(out)).toBe(true);
    expect(fs.statSync(out).size).toBeGreaterThan(0);

    // zip 内容确实来自磁盘上的附件；同名条目自动加序号，不互相覆盖
    const entries = new AdmZip(out).getEntries().map((e) => e.entryName);
    expect(entries).toEqual(['a.pdf', 'a(1).pdf']);

    readSyncSpy.mockRestore();
    readAsyncSpy.mockRestore();
  });

  test('越界路径 → 拒绝（R3 边界不变）', async () => {
    await expect(invoke('file:downloadZip', {
      entries: [{ filePath: '../../secret.txt', name: 'x.txt' }],
      defaultName: 'x.zip',
    })).rejects.toThrow(/数据目录/);
  });
});

describe('主进程不再有同步授权通道', () => {
  test('ipc/files.js 里没有 file:authorizeDropped', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'main', 'ipc', 'files.js'), 'utf8');
    expect(src).not.toMatch(/file:authorizeDropped/);
  });

  test('ipc/files.js 里没有 copyFileSync / readFileSync（复制与读取都走异步 API）', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'main', 'ipc', 'files.js'), 'utf8');
    expect(src).not.toMatch(/\.copyFileSync\s*\(/);
    expect(src).not.toMatch(/\.readFileSync\s*\(/);
  });

  test('services/acceptanceUploadFiles.js 里没有 copyFileSync', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', 'main', 'services', 'acceptanceUploadFiles.js'), 'utf8'
    );
    expect(src).not.toMatch(/\.copyFileSync\s*\(/);
  });
});
