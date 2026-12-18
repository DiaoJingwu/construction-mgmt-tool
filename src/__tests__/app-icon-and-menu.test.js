/**
 * 应用图标 + 极简应用菜单（帮助 → 关于本软件）+ 编辑快捷键补偿
 *
 * 覆盖四件事（对应用户的诉求）：
 *   1) 图标资源真实存在、格式合法、多尺寸齐全、electron-builder 配置指向它
 *   2) 应用菜单顶部不再有 View / Edit / Window，只保留「帮助 → 关于本软件」这一个
 *      查看版本号的入口（版本来自 app.getVersion()，即 package.json 的 version，
 *      渲染界面上不新增任何版本显示）
 *   3) Edit 菜单角色快捷键不存在时编辑快捷键仍然可用：Ctrl+V 粘贴、Ctrl+C 复制、
 *      Ctrl+X 剪切、Ctrl+A 全选，且窗口级 F5 / Ctrl+R 仍然刷新
 *
 * ⚠️ 为什么这些必须有用例：菜单与快捷键都是**主进程行为**，
 *    渲染层的场景用例完全照不到，删了菜单而没补快捷键是「肉眼能发现、
 *    但测试全绿」的典型退化。
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..', '..');
const ICON_DIR = path.join(REPO_ROOT, 'build', 'icons');
const ICO_PATH = path.join(REPO_ROOT, 'build', 'icon.ico');

const REQUIRED_PNG_SIZES = [16, 24, 32, 48, 64, 128, 256];
const REQUIRED_ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

// ---------------------------------------------------------------------------
// electron 替身（顶部 jest.mock 工厂与各菜单用例共用）
// ---------------------------------------------------------------------------
const mockSetApplicationMenu = jest.fn();
const mockBuildFromTemplate = jest.fn((template) => ({ __template: template }));
const mockGetAppVersion = jest.fn(() => '1.2.3-menu-test');
const mockShowMessageBox = jest.fn();

// ---------------------------------------------------------------------------
// PNG / ICO 的二进制格式解析（不引第三方依赖，直接读文件头）
// ---------------------------------------------------------------------------

/** 读 PNG 的 IHDR，返回 { width, height }。 */
function readPngHeader(file) {
  const buf = fs.readFileSync(file);
  // PNG 签名：89 50 4E 47 0D 0A 1A 0A
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < signature.length; i += 1) {
    if (buf[i] !== signature[i]) throw new Error('PNG 签名非法：' + file);
  }
  // IHDR chunk：长度(4) + 'IHDR'(4) + 宽(4) + 高(4)
  if (buf.toString('ascii', 12, 16) !== 'IHDR') throw new Error('缺少 IHDR：' + file);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** 读 ICO 目录，返回各尺寸条目。 */
function readIcoDirectory(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt16LE(0) !== 0) throw new Error('ICO reserved 字段非法');
  if (buf.readUInt16LE(2) !== 1) throw new Error('ICO type 必须是 1（icon）');
  const count = buf.readUInt16LE(4);
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    const o = 6 + i * 16;
    entries.push({
      width: buf[o] === 0 ? 256 : buf[o],
      height: buf[o + 1] === 0 ? 256 : buf[o + 1],
      bytes: buf.readUInt32LE(o + 8),
      offset: buf.readUInt32LE(o + 12),
    });
  }
  return entries;
}

describe('应用图标资源', () => {
  test('build/icons/ 下多尺寸 PNG 齐全且文件头合法', () => {
    for (const size of REQUIRED_PNG_SIZES) {
      const file = path.join(ICON_DIR, `icon-${size}.png`);
      expect(fs.existsSync(file)).toBe(true);

      const header = readPngHeader(file);
      expect(header.width).toBe(size);
      expect(header.height).toBe(size);
    }
  });

  test('build/icon.ico 存在，且含 16~256 全部尺寸条目', () => {
    expect(fs.existsSync(ICO_PATH)).toBe(true);

    const entries = readIcoDirectory(ICO_PATH);
    const sizes = entries.map((e) => e.width);
    for (const size of REQUIRED_ICO_SIZES) {
      expect(sizes).toContain(size);
    }
    // 不能只塞一张 256px
    expect(entries.length).toBeGreaterThan(1);
    // 每个条目的数据范围必须在文件内
    for (const entry of entries) {
      expect(entry.offset + entry.bytes).toBeLessThanOrEqual(fs.statSync(ICO_PATH).size);
    }
  });

  test('electron-builder 的 win.icon 指向真实存在的 .ico', () => {
    const pkg = require('../../package.json');
    expect(pkg.build.win.icon).toBe('build/icon.ico');
    expect(fs.existsSync(path.join(REPO_ROOT, pkg.build.win.icon))).toBe(true);
  });

  test('图标资源被打包进 app.asar（files 收录 build/icons）', () => {
    const pkg = require('../../package.json');
    expect(pkg.build.files).toContain('build/icons/**/*');
  });
});

describe('应用图标定位（appIcon.js）', () => {
  test('候选路径里有一条真实存在的图标文件', () => {
    const { getIconCandidates, findAppIconPath } = require('../main/appIcon');
    const candidates = getIconCandidates();
    expect(Array.isArray(candidates)).toBe(true);
    expect(candidates.length).toBeGreaterThan(0);

    const found = findAppIconPath();
    expect(found).not.toBeNull();
    expect(fs.existsSync(found)).toBe(true);
    expect(path.basename(found)).toBe('icon-256.png');
  });

  test('候选路径都是相对 __dirname / app 根推出来的，不含硬编码绝对路径', () => {
    const { getIconCandidates } = require('../main/appIcon');
    for (const candidate of getIconCandidates()) {
      expect(path.isAbsolute(candidate)).toBe(true);
      expect(candidate).toContain('icon-256.png');
    }
  });
});

describe('顶部应用菜单（极简：仅帮助）', () => {
  const mockWindowOptions = { current: null };

  class MockWebContents {
    constructor() {
      this.setWindowOpenHandler = jest.fn();
      this.openDevTools = jest.fn();
      this.getURL = jest.fn(() => 'file:///C:/app/index.html');
      this.on = jest.fn();
      this.paste = jest.fn();
      this.copy = jest.fn();
      this.cut = jest.fn();
      this.selectAll = jest.fn();
      this.reload = jest.fn();
      this.reloadIgnoringCache = jest.fn();
      this.executeJavaScript = jest.fn(() => Promise.resolve(true));
    }
  }

  class MockBrowserWindow {
    constructor(options) {
      mockWindowOptions.current = options;
      this.webContents = new MockWebContents();
      this.loadFile = jest.fn();
    }

    static getAllWindows() {
      return [];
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
      getPath: jest.fn(() => 'C:\\fake\\app.exe'),
      getVersion: mockGetAppVersion,
    },
    BrowserWindow: jest.fn((options) => new MockBrowserWindow(options)),
    Menu: { setApplicationMenu: mockSetApplicationMenu, buildFromTemplate: mockBuildFromTemplate },
    shell: { openExternal: jest.fn() },
    dialog: { showErrorBox: jest.fn(), showMessageBox: mockShowMessageBox },
  }));

  jest.mock('../main/migrate', () => ({ ensureMigrated: jest.fn().mockResolvedValue(undefined) }));
  jest.mock('../main/database', () => ({ initDatabase: jest.fn().mockResolvedValue(undefined) }));
  jest.mock('../main/updater', () => ({ initAutoUpdater: jest.fn() }));
  jest.mock('../main/ipc', () => ({ registerIpcHandlers: jest.fn() }));

  test('main.js 启动时装入极简应用菜单（顶层只有「帮助」，不再有 View / Edit / Window）', async () => {
    require('../main/main');
    mockReadyResolve();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));

    expect(mockSetApplicationMenu).toHaveBeenCalledTimes(1);
    expect(mockSetApplicationMenu).not.toHaveBeenCalledWith(null);
    const template = mockBuildFromTemplate.mock.calls[0][0];
    expect(template.map((item) => item.label)).toEqual(['帮助']);
  });

  test('setupApplicationMenu() 直接调用装入同一份极简菜单', () => {
    const { setupApplicationMenu } = require('../main/appMenu');
    mockSetApplicationMenu.mockClear();
    mockBuildFromTemplate.mockClear();
    setupApplicationMenu({ getWindow: () => null });
    expect(mockBuildFromTemplate).toHaveBeenCalledTimes(1);
    const template = mockBuildFromTemplate.mock.calls[0][0];
    expect(template.map((item) => item.label)).toEqual(['帮助']);
    expect(template[0].submenu.map((item) => item.label)).toEqual(['关于本软件']);
    expect(mockSetApplicationMenu).toHaveBeenCalledWith(
      mockBuildFromTemplate.mock.results[0].value
    );
  });

  test('窗口创建时设置了应用图标（不是 Electron 默认图标）', () => {
    const options = mockWindowOptions.current;
    expect(options).toBeTruthy();
    expect(options.icon).toBeTruthy();
    expect(String(options.icon)).toContain('icon-256.png');
  });
});

describe('版本查看入口（帮助 → 关于本软件）', () => {
  beforeEach(() => {
    mockGetAppVersion.mockClear();
    mockGetAppVersion.mockReturnValue('1.2.3-menu-test');
    mockShowMessageBox.mockClear();
  });

  test('菜单模板：顶层只有「帮助」，子菜单只有「关于本软件」且可点击', () => {
    const { buildMenuTemplate } = require('../main/appMenu');
    const template = buildMenuTemplate();
    expect(template.map((item) => item.label)).toEqual(['帮助']);
    const about = template[0].submenu[0];
    expect(about.label).toBe('关于本软件');
    expect(typeof about.click).toBe('function');
  });

  test('已是最新：弹窗显示版本号与「当前已是最新版本」，不提供立即更新', async () => {
    const startUpdate = jest.fn();
    const { buildMenuTemplate } = require('../main/appMenu');
    mockShowMessageBox.mockResolvedValue({ response: 0 });
    const click = buildMenuTemplate({
      checkRelease: async () => ({ status: 'up-to-date', current: '1.2.3-menu-test', latest: '1.2.3-menu-test' }),
      startUpdate,
    })[0].submenu[0].click;
    await click();
    expect(mockGetAppVersion).toHaveBeenCalled();
    expect(mockShowMessageBox).toHaveBeenCalledTimes(1);
    const options = mockShowMessageBox.mock.calls[0][0];
    expect(options.type).toBe('info');
    expect(options.message).toContain('智慧工地项目管理工具');
    expect(options.detail).toContain('版本：1.2.3-menu-test');
    expect(options.detail).toContain('当前已是最新版本');
    expect(options.buttons).toEqual(['关闭']);
    expect(startUpdate).not.toHaveBeenCalled();
  });

  test('发现新版本：提示「发现新版本 vX.Y.Z」+「立即更新」按钮，点击触发更新', async () => {
    const startUpdate = jest.fn().mockResolvedValue({ ok: true, mode: 'auto' });
    const { buildMenuTemplate } = require('../main/appMenu');
    mockShowMessageBox.mockResolvedValue({ response: 0 });
    const click = buildMenuTemplate({
      checkRelease: async () => ({ status: 'available', current: '1.2.3-menu-test', latest: '9.9.9' }),
      startUpdate,
    })[0].submenu[0].click;
    await click();
    const options = mockShowMessageBox.mock.calls[0][0];
    expect(options.detail).toContain('版本：1.2.3-menu-test');
    expect(options.detail).toContain('发现新版本 9.9.9');
    expect(options.buttons).toEqual(['立即更新', '关闭']);
    expect(startUpdate).toHaveBeenCalledTimes(1);
    expect(typeof startUpdate.mock.calls[0][0].getWindow).toBe('function');
  });

  test('新版本弹窗里选「关闭」→ 不触发更新', async () => {
    const startUpdate = jest.fn();
    const { buildMenuTemplate } = require('../main/appMenu');
    mockShowMessageBox.mockResolvedValue({ response: 1 });
    const click = buildMenuTemplate({
      checkRelease: async () => ({ status: 'available', current: '1.2.3-menu-test', latest: '9.9.9' }),
      startUpdate,
    })[0].submenu[0].click;
    await click();
    expect(startUpdate).not.toHaveBeenCalled();
  });

  test('更新检查失败：版本号照常显示 + 温和提示，不抛异常、不给更新按钮', async () => {
    const startUpdate = jest.fn();
    const { buildMenuTemplate } = require('../main/appMenu');
    mockShowMessageBox.mockResolvedValue({ response: 0 });
    const click = buildMenuTemplate({
      checkRelease: async () => { throw new Error('getaddrinfo ENOTFOUND api.github.com'); },
      startUpdate,
    })[0].submenu[0].click;
    await expect(click()).resolves.toBeUndefined();
    expect(mockShowMessageBox).toHaveBeenCalledTimes(1);
    const options = mockShowMessageBox.mock.calls[0][0];
    expect(options.detail).toContain('版本：1.2.3-menu-test');
    expect(options.detail).toContain('未能检查更新');
    expect(options.buttons).toEqual(['关闭']);
    expect(startUpdate).not.toHaveBeenCalled();
  });

  test('checkRelease 返回畸形结果按检查失败处理，弹窗仍出、版本仍显示', async () => {
    const { buildMenuTemplate } = require('../main/appMenu');
    mockShowMessageBox.mockResolvedValue({ response: 0 });
    const click = buildMenuTemplate({
      checkRelease: async () => null,
      startUpdate: jest.fn(),
    })[0].submenu[0].click;
    await click();
    const options = mockShowMessageBox.mock.calls[0][0];
    expect(options.detail).toContain('版本：1.2.3-menu-test');
    expect(options.detail).toContain('未能检查更新');
  });

  test('拿不到 app.getVersion 时回落「未知」且不抛错', () => {
    const electronMock = require('electron');
    const { getAppVersion } = require('../main/appMenu');
    const previous = electronMock.app.getVersion;
    delete electronMock.app.getVersion;
    try {
      expect(getAppVersion()).toBe('未知');
    } finally {
      electronMock.app.getVersion = previous;
    }
  });

  test('appMenu.js 源码不写死版本号（唯一来源是 app.getVersion）', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/main/appMenu.js'), 'utf8');
    expect(src).not.toMatch(/\b\d+\.\d+\.\d+\b/);
  });

  test('package.json 版本为合法 semver（app.getVersion 的真实来源）', () => {
    const pkg = require('../../package.json');
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('编辑快捷键补偿（appMenu.js）', () => {
  /** 造一个可观测的 webContents 替身。 */
  function makeWebContents(overrides) {
    return Object.assign(
      {
        paste: jest.fn(),
        copy: jest.fn(),
        cut: jest.fn(),
        selectAll: jest.fn(),
        reload: jest.fn(),
        reloadIgnoringCache: jest.fn(),
        executeJavaScript: jest.fn(() => Promise.resolve(true)),
      },
      overrides || {}
    );
  }

  function press(input) {
    const event = { preventDefault: jest.fn() };
    const webContents = makeWebContents();
    const { handleBeforeInput } = require('../main/appMenu');
    const consumed = handleBeforeInput(event, input, webContents);
    return { event, webContents, consumed };
  }

  test('Ctrl+V 触发粘贴并落到 webContents（当前聚焦的输入框）', () => {
    const { event, webContents, consumed } = press({
      type: 'keyDown', key: 'v', control: true, meta: false, shift: false, alt: false,
    });
    expect(consumed).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(webContents.paste).toHaveBeenCalled();
  });

  test('Ctrl+C 触发复制', () => {
    const { event, webContents, consumed } = press({
      type: 'keyDown', key: 'c', control: true, meta: false, shift: false, alt: false,
    });
    expect(consumed).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(webContents.copy).toHaveBeenCalled();
  });

  test('Ctrl+X 触发剪切', () => {
    const { event, webContents, consumed } = press({
      type: 'keyDown', key: 'x', control: true, meta: false, shift: false, alt: false,
    });
    expect(consumed).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(webContents.cut).toHaveBeenCalled();
  });

  test('Ctrl+A 全选：焦点在可编辑元素时选该元素，否则退回整页全选', async () => {
    const { event, webContents, consumed } = press({
      type: 'keyDown', key: 'a', control: true, meta: false, shift: false, alt: false,
    });
    expect(consumed).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    // 替身返回 true 表示已选中聚焦元素 → 不应再整页全选
    await Promise.resolve();
    await Promise.resolve();
    expect(webContents.executeJavaScript).toHaveBeenCalled();
    expect(webContents.selectAll).not.toHaveBeenCalled();
  });

  test('没有聚焦的可编辑元素时，Ctrl+A 退回整页全选', async () => {
    const webContents = makeWebContents({ executeJavaScript: jest.fn(() => Promise.resolve(false)) });
    const event = { preventDefault: jest.fn() };
    const { handleBeforeInput } = require('../main/appMenu');
    handleBeforeInput(event, { type: 'keyDown', key: 'a', control: true }, webContents);
    await Promise.resolve();
    await Promise.resolve();
    expect(webContents.selectAll).toHaveBeenCalled();
  });

  test('窗口级快捷键保留：F5 刷新、Ctrl+R 重载', () => {
    const f5 = press({ type: 'keyDown', key: 'F5', control: false });
    expect(f5.consumed).toBe(true);
    expect(f5.event.preventDefault).toHaveBeenCalled();
    expect(f5.webContents.reload).toHaveBeenCalled();

    const ctrlR = press({ type: 'keyDown', key: 'r', control: true, shift: false });
    expect(ctrlR.consumed).toBe(true);
    expect(ctrlR.event.preventDefault).toHaveBeenCalled();
    expect(ctrlR.webContents.reload).toHaveBeenCalled();

    const hardReload = press({ type: 'keyDown', key: 'r', control: true, shift: true });
    expect(hardReload.consumed).toBe(true);
    expect(hardReload.webContents.reloadIgnoringCache).toHaveBeenCalled();
  });

  test('registerWindowShortcuts 挂上 before-input-event 监听', () => {
    const { registerWindowShortcuts } = require('../main/appMenu');
    const handlers = {};
    const webContents = Object.assign(makeWebContents(), {
      on: jest.fn((event, handler) => {
        handlers[event] = handler;
      }),
    });
    registerWindowShortcuts(webContents);
    expect(typeof handlers['before-input-event']).toBe('function');

    // 真的驱动一次：Ctrl+V → paste
    const event = { preventDefault: jest.fn() };
    handlers['before-input-event'](event, { type: 'keyDown', key: 'v', control: true });
    expect(event.preventDefault).toHaveBeenCalled();
    expect(webContents.paste).toHaveBeenCalled();
  });

  test('普通按键不被误吞（不消费、不 preventDefault）', () => {
    const { event, webContents, consumed } = press({ type: 'keyDown', key: 'a', control: false });
    expect(consumed).toBe(false);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(webContents.paste).not.toHaveBeenCalled();
  });
});
