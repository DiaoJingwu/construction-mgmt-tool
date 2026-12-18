/**
 * Unit tests for src/main/updater.js
 *
 * electron 和 electron-updater 都被 mock 掉,测的是我们自己的接线逻辑:
 * 开发模式跳过、事件挂载、用户选择分支、错误不外泄。
 */

const mockDialog = { showMessageBox: jest.fn() };
const mockApp = { isPackaged: true, getVersion: () => '1.0.1' };
const mockShell = { openExternal: jest.fn() };

jest.mock('electron', () => ({
  get app() { return mockApp; },
  get dialog() { return mockDialog; },
  get shell() { return mockShell; },
}), { virtual: true });

const {
  initAutoUpdater,
  _setAutoUpdater,
  _reset,
  getGithubFeed,
  getReleasePageUrl,
  normalizeTag,
  compareVersions,
  checkLatestRelease,
  startManualUpdate,
} = require('../main/updater');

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
  mockApp.getVersion = () => '1.0.1';
  mockShell.openExternal.mockClear();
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

describe('发布仓库定位与版本比较', () => {
  test('getGithubFeed 与 package.json build.publish 同源', () => {
    const pkg = require('../../package.json');
    const feed = getGithubFeed();
    expect(feed.owner).toBe(pkg.build.publish[0].owner);
    expect(feed.repo).toBe(pkg.build.publish[0].repo);
  });

  test('getReleasePageUrl 指向 releases/latest', () => {
    const feed = getGithubFeed();
    expect(getReleasePageUrl()).toBe(
      'https://github.com/' + feed.owner + '/' + feed.repo + '/releases/latest'
    );
  });

  test('normalizeTag 去掉 v 前缀并去空白', () => {
    expect(normalizeTag('v1.4.3')).toBe('1.4.3');
    expect(normalizeTag(' V2.0.1 ')).toBe('2.0.1');
    expect(normalizeTag(null)).toBe('');
  });

  test('compareVersions 逐段数值比较', () => {
    expect(compareVersions('1.5.0', '1.4.2')).toBe(1);
    expect(compareVersions('1.4.2', '1.4.2')).toBe(0);
    expect(compareVersions('1.4.10', '1.4.9')).toBe(1);
    expect(compareVersions('2.0.0', '10.0.0')).toBe(-1);
    expect(compareVersions('1.4', '1.4.0')).toBe(0);
  });
});

describe('checkLatestRelease（关于弹窗用的发布检查）', () => {
  test('tag 高于当前 → available', async () => {
    const res = await checkLatestRelease({ fetchJson: async () => ({ tag_name: 'v9.9.9' }) });
    expect(res).toEqual({ status: 'available', current: '1.0.1', latest: '9.9.9' });
  });

  test('tag 等于或低于当前 → up-to-date', async () => {
    const eq = await checkLatestRelease({ fetchJson: async () => ({ tag_name: 'v1.0.1' }) });
    expect(eq.status).toBe('up-to-date');
    const old = await checkLatestRelease({ fetchJson: async () => ({ tag_name: 'v0.9.0' }) });
    expect(old.status).toBe('up-to-date');
  });

  test('网络失败 → error，不抛出，current 照常给出', async () => {
    const res = await checkLatestRelease({
      fetchJson: async () => { throw new Error('getaddrinfo ENOTFOUND api.github.com'); },
    });
    expect(res.status).toBe('error');
    expect(res.current).toBe('1.0.1');
    expect(res.latest).toBeUndefined();
  });

  test('接口数据畸形 → error', async () => {
    const res = await checkLatestRelease({ fetchJson: async () => ({}) });
    expect(res.status).toBe('error');
  });

  test('当前版本取不到 → error（不误报有更新）', async () => {
    mockApp.getVersion = () => '';
    const res = await checkLatestRelease({ fetchJson: async () => ({ tag_name: 'v9.9.9' }) });
    expect(res.status).toBe('error');
  });
});

describe('startManualUpdate（「立即更新」按钮）', () => {
  test('打包态：接线后 checkForUpdates → downloadUpdate 全自动，期间不弹全局更新窗', async () => {
    fake.checkForUpdates = jest.fn(async () => {
      fake.emit('update-available', { version: '2.0.0' });
      return { updateInfo: { version: '2.0.0' } };
    });
    const res = await startManualUpdate();
    expect(res).toEqual({ ok: true, mode: 'auto' });
    expect(fake.autoDownload).toBe(false); // 手动流程也绝不自作主张下载
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(fake.downloadUpdate).toHaveBeenCalledTimes(1);
    // 全局「发现新版本」弹窗保持安静：关于弹窗已经带了「立即更新」按钮
    expect(mockDialog.showMessageBox).not.toHaveBeenCalled();
  });

  test('打包态发现无更新：不下载，并恢复启动式弹窗', async () => {
    fake.checkForUpdates = jest.fn(async () => {
      fake.emit('update-not-available');
      return { updateInfo: null };
    });
    const res = await startManualUpdate();
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('not-available');
    expect(fake.downloadUpdate).not.toHaveBeenCalled();

    await fake.emit('update-available', { version: '2.0.0' });
    expect(mockDialog.showMessageBox).toHaveBeenCalled();
  });

  test('手动流程出错：温和弹窗一次，不静默', async () => {
    mockDialog.showMessageBox.mockResolvedValue({ response: 0 });
    fake.checkForUpdates = jest.fn(async () => {
      fake.emit('error', new Error('404 Not Found'));
      return Promise.reject(new Error('404 Not Found'));
    });
    const res = await startManualUpdate();
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('error');
    expect(fake.downloadUpdate).not.toHaveBeenCalled();
    const arg = mockDialog.showMessageBox.mock.calls[0][0];
    expect(arg.type).toBe('error');
    expect(arg.detail).toContain('你的项目数据不受影响');
  });

  test('开发态：不碰 autoUpdater，打开发布页 + 温和提示（半自动兜底）', async () => {
    mockApp.isPackaged = false;
    const res = await startManualUpdate();
    expect(res.mode).toBe('page');
    expect(res.ok).toBe(false);
    expect(mockShell.openExternal).toHaveBeenCalledWith(getReleasePageUrl());
    expect(fake.checkForUpdates).not.toHaveBeenCalled();
    expect(fake.downloadUpdate).not.toHaveBeenCalled();
    const arg = mockDialog.showMessageBox.mock.calls[0][0];
    expect(arg.type).toBe('info');
  });
});
