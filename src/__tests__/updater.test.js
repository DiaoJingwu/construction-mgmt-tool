/**
 * Unit tests for src/main/updater.js
 *
 * electron 和 electron-updater 都被 mock 掉,测的是我们自己的接线逻辑:
 * 开发模式跳过、事件挂载、用户选择分支、错误不外泄。
 */

const mockDialog = { showMessageBox: jest.fn() };
const mockApp = { isPackaged: true, getVersion: () => '1.0.1' };

jest.mock('electron', () => ({
  get app() { return mockApp; },
  get dialog() { return mockDialog; },
}), { virtual: true });

const { initAutoUpdater, _setAutoUpdater, _reset } = require('../main/updater');

/** 最小 autoUpdater 替身:记录事件处理器,可手动触发 */
function makeFakeUpdater() {
  const handlers = {};
  return {
    autoDownload: true,
    autoInstallOnAppQuit: false,
    handlers,
    on: jest.fn((evt, fn) => { handlers[evt] = fn; }),
    emit: (evt, ...args) => handlers[evt] && handlers[evt](...args),
    checkForUpdates: jest.fn().mockResolvedValue({}),
    downloadUpdate: jest.fn().mockResolvedValue([]),
    quitAndInstall: jest.fn(),
  };
}

function makeFakeWindow() {
  return {
    isDestroyed: () => false,
    setProgressBar: jest.fn(),
    setTitle: jest.fn(),
  };
}

let fake;

beforeEach(() => {
  _reset();
  fake = makeFakeUpdater();
  _setAutoUpdater(fake);
  mockApp.isPackaged = true;
  mockDialog.showMessageBox.mockReset();
  mockDialog.showMessageBox.mockResolvedValue({ response: 1 });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  console.error.mockRestore();
});

describe('initAutoUpdater', () => {
  test('开发模式下不检查更新', () => {
    mockApp.isPackaged = false;
    const started = initAutoUpdater();
    expect(started).toBe(false);
    expect(fake.checkForUpdates).not.toHaveBeenCalled();
  });

  test('打包后会发起检查,并关掉自动下载', () => {
    const started = initAutoUpdater();
    expect(started).toBe(true);
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(fake.autoDownload).toBe(false);
    expect(fake.autoInstallOnAppQuit).toBe(true);
  });

  test('重复调用不会重复挂事件', () => {
    initAutoUpdater();
    const onCallsAfterFirst = fake.on.mock.calls.length;
    initAutoUpdater();
    expect(fake.on.mock.calls.length).toBe(onCallsAfterFirst);
  });
});

describe('发现新版本', () => {
  test('用户点「现在更新」→ 开始下载', async () => {
    mockDialog.showMessageBox.mockResolvedValue({ response: 0 });
    initAutoUpdater();

    await fake.emit('update-available', { version: '1.0.2' });

    expect(mockDialog.showMessageBox).toHaveBeenCalledTimes(1);
    const arg = mockDialog.showMessageBox.mock.calls[0][0];
    expect(arg.message).toContain('1.0.2');
    expect(fake.downloadUpdate).toHaveBeenCalledTimes(1);
  });

  test('用户点「以后再说」→ 不下载', async () => {
    mockDialog.showMessageBox.mockResolvedValue({ response: 1 });
    initAutoUpdater();

    await fake.emit('update-available', { version: '1.0.2' });

    expect(fake.downloadUpdate).not.toHaveBeenCalled();
  });
});

describe('下载与安装', () => {
  test('下载进度写到窗口进度条', () => {
    const win = makeFakeWindow();
    initAutoUpdater({ getWindow: () => win });

    fake.emit('download-progress', { percent: 42.7 });

    expect(win.setProgressBar).toHaveBeenCalledTimes(1);
    expect(win.setProgressBar.mock.calls[0][0]).toBeCloseTo(0.427, 5);
    expect(win.setTitle).toHaveBeenCalledWith(expect.stringContaining('43%'));
  });

  test('下载完成后用户点「立即重启安装」→ quitAndInstall', async () => {
    mockDialog.showMessageBox.mockResolvedValue({ response: 0 });
    const win = makeFakeWindow();
    initAutoUpdater({ getWindow: () => win });

    await fake.emit('update-downloaded', { version: '1.0.2' });

    expect(fake.quitAndInstall).toHaveBeenCalledWith(true, true);
    expect(win.setProgressBar).toHaveBeenCalledWith(-1);
  });

  test('下载完成后用户选「下次启动时安装」→ 不立刻重启', async () => {
    mockDialog.showMessageBox.mockResolvedValue({ response: 1 });
    initAutoUpdater({ getWindow: () => makeFakeWindow() });

    await fake.emit('update-downloaded', { version: '1.0.2' });

    expect(fake.quitAndInstall).not.toHaveBeenCalled();
  });
});

describe('出错时不打扰用户', () => {
  test('error 事件只记日志,不弹窗', () => {
    initAutoUpdater({ getWindow: () => makeFakeWindow() });

    fake.emit('error', new Error('getaddrinfo ENOTFOUND github.com'));

    expect(mockDialog.showMessageBox).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  test('checkForUpdates 直接 reject 也不会抛出去', () => {
    _reset();
    const boom = makeFakeUpdater();
    boom.checkForUpdates = jest.fn().mockRejectedValue(new Error('offline'));
    _setAutoUpdater(boom);

    expect(() => initAutoUpdater()).not.toThrow();
  });
});
