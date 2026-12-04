/**
 * R5 · 窗口导航与新开窗口管控
 *
 * main.js 创建窗口后必须：
 *  - setWindowOpenHandler：新窗口一律 deny；http/https 交给系统浏览器
 *  - will-navigate：只允许当前同源地址，其余 preventDefault
 */

const mockShellOpenExternal = jest.fn();
const mockWindowOpenHandler = jest.fn();
const mockWillNavigateHandlers = [];

class MockWebContents {
  constructor() {
    this.setWindowOpenHandler = mockWindowOpenHandler;
    this.openDevTools = jest.fn();
    this.getURL = jest.fn(() => 'file:///C:/app/index.html');
  }

  on(event, handler) {
    if (event === 'will-navigate') mockWillNavigateHandlers.push(handler);
  }
}

class MockBrowserWindow {
  constructor(options) {
    MockBrowserWindow.lastOptions = options;
    this.webContents = new MockWebContents();
    this.loadFile = jest.fn();
  }

  static getAllWindows() {
    return [new MockBrowserWindow()];
  }
}

let mockReadyResolve;
const mockReadyPromise = new Promise((resolve) => { mockReadyResolve = resolve; });

jest.mock('electron', () => ({
  app: {
    whenReady: jest.fn(() => mockReadyPromise),
    on: jest.fn(),
    quit: jest.fn(),
    isPackaged: false,
    getAppPath: jest.fn(() => 'C:\\fake\\app'),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
  BrowserWindow: jest.fn((options) => new MockBrowserWindow(options)),
  shell: { openExternal: mockShellOpenExternal },
  dialog: { showErrorBox: jest.fn() },
}));

jest.mock('../main/migrate', () => ({ ensureMigrated: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../main/database', () => ({ initDatabase: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../main/updater', () => ({ initAutoUpdater: jest.fn() }));
jest.mock('../main/ipc', () => ({ registerIpcHandlers: jest.fn() }));

const { BrowserWindow } = require('electron');

describe('R5 · main.js 窗口管控', () => {
  beforeAll(async () => {
    require('../main/main');
    mockReadyResolve();
    // 等 app.whenReady().then(...) 里的异步链跑完
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  });

  test('webPreferences 保持 contextIsolation / nodeIntegration 不变（R4）', () => {
    const opts = BrowserWindow.lastOptions || MockBrowserWindow.lastOptions;
    expect(opts.webPreferences.contextIsolation).toBe(true);
    expect(opts.webPreferences.nodeIntegration).toBe(false);
  });

  test('注册了 setWindowOpenHandler 与 will-navigate（R5）', () => {
    expect(mockWindowOpenHandler).toHaveBeenCalled();
    expect(mockWillNavigateHandlers.length).toBeGreaterThan(0);
  });

  test('新窗口一律 deny', () => {
    const handler = mockWindowOpenHandler.mock.calls[0][0];
    expect(handler({ url: 'https://example.com/a' }).action).toBe('deny');
    expect(handler({ url: 'file:///C:/evil.html' }).action).toBe('deny');
  });

  test('http/https 链接交给系统浏览器打开', () => {
    const handler = mockWindowOpenHandler.mock.calls[0][0];
    handler({ url: 'https://example.com/a' });
    handler({ url: 'http://example.com/b' });
    expect(mockShellOpenExternal).toHaveBeenCalledWith('https://example.com/a');
    expect(mockShellOpenExternal).toHaveBeenCalledWith('http://example.com/b');
  });

  test('非 http(s) 链接不交给系统浏览器', () => {
    mockShellOpenExternal.mockClear();
    const handler = mockWindowOpenHandler.mock.calls[0][0];
    handler({ url: 'file:///C:/evil.html' });
    handler({ url: 'javascript:alert(1)' });
    expect(mockShellOpenExternal).not.toHaveBeenCalled();
  });

  test('will-navigate：跳到别的地址被拦下', () => {
    const handler = mockWillNavigateHandlers[0];
    const event = { preventDefault: jest.fn() };
    handler(event, 'https://evil.example.com/');
    expect(event.preventDefault).toHaveBeenCalled();
  });

  test('will-navigate：当前同源地址放行', () => {
    const handler = mockWillNavigateHandlers[0];
    const event = { preventDefault: jest.fn() };
    handler(event, 'file:///C:/app/index.html');
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});
