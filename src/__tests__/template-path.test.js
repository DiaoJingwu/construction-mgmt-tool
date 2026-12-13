/**
 * R9 · 模板定位（src/main/templatePath.js）
 *
 * 背景（本用例锁住的就是这个 bug）：
 * 「📋 导出到货确认单」报「模板文件缺失，请联系管理员」。
 * 根因不是仓库里没有模板文件 —— src/templates/*.docx 一直都在，
 * 而是 R1 重构把 handler 从 src/main/ 移到 src/main/ipc/ 后，
 * 模板定位写死成三级 '..'（只对「直跑源码」成立）：
 *
 *   __dirname = <repo>/src/main/ipc  →  三级 '..' → <repo>        ✅ 源码直跑
 *   __dirname = <repo>/dist/main     →  三级 '..' → <repo>/..     ❌ 跑 bundle 时错位
 *
 * 开发态启动（启动.bat → electron . → dist/main/main.js）走的正是后者，
 * 于是 fs.existsSync 为 false → 抛「模板文件缺失」。
 *
 * 修法：不再数目录层级，改为列出候选路径逐个试存在性（templatePath.js），
 * 并由 webpack CopyTemplatesPlugin 把模板复制进 dist/main/templates。
 */

const fs = require('fs');
const path = require('path');

const mockAppPath = 'C:\\fake\\app';

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => mockAppPath),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  dialog: { showOpenDialog: jest.fn(), showSaveDialog: jest.fn() },
  shell: { openPath: jest.fn(), openExternal: jest.fn() },
}));

const { app } = require('electron');
const {
  TEMPLATE_FILES,
  getTemplateCandidates,
  findTemplatePath,
  requireTemplatePath,
} = require('../main/templatePath');

const REPO_ROOT = path.join(__dirname, '..', '..');

describe('R9 · 模板定位 templatePath.js', () => {
  beforeEach(() => {
    app.isPackaged = false;
    app.getAppPath.mockReturnValue(mockAppPath);
  });

  test('受管模板清单覆盖三个导出模板', () => {
    expect(TEMPLATE_FILES).toEqual(
      expect.arrayContaining(['到货确认单模板.docx', '项目验收单模板.docx', '请购单模板.xlsx'])
    );
  });

  test('仓库里三个模板文件都真实存在（模板本身没丢）', () => {
    for (const name of TEMPLATE_FILES) {
      expect(fs.existsSync(path.join(REPO_ROOT, 'src', 'templates', name))).toBe(true);
    }
  });

  test('findTemplatePath 能定位到真实存在的模板文件', () => {
    const found = findTemplatePath('到货确认单模板.docx');
    expect(found).toBeTruthy();
    expect(fs.existsSync(found)).toBe(true);
    expect(path.basename(found)).toBe('到货确认单模板.docx');
  });

  test('候选路径里包含 app 根目录下的 src/templates —— 这条对「跑 bundle」成立', () => {
    // 复现根因：开发态跑 dist/main/main.js 时 __dirname 在 dist/main 下，
    // 三级 '..' 会跑到仓库外面；只有 app 根目录这条候选是稳的。
    app.getAppPath.mockReturnValue(REPO_ROOT);
    const candidates = getTemplateCandidates('到货确认单模板.docx');
    expect(candidates).toContain(path.join(REPO_ROOT, 'src', 'templates', '到货确认单模板.docx'));
    expect(findTemplatePath('到货确认单模板.docx')).toBe(
      path.join(REPO_ROOT, 'src', 'templates', '到货确认单模板.docx')
    );
  });

  test('候选路径里包含 __dirname/templates —— webpack 复制后的产物位置', () => {
    const candidates = getTemplateCandidates('到货确认单模板.docx');
    expect(candidates).toContain(
      path.join(path.dirname(require.resolve('../main/templatePath')), 'templates', '到货确认单模板.docx')
    );
  });

  test('打包态优先用 resourcesPath/templates', () => {
    // process.resourcesPath 只在 Electron 运行时存在，jest 里手动补上
    const prevResourcesPath = process.resourcesPath;
    process.resourcesPath = 'C:\\fake\\resources';
    app.isPackaged = true;
    try {
      const candidates = getTemplateCandidates('项目验收单模板.docx');
      expect(candidates[0]).toBe(
        path.join('C:\\fake\\resources', 'templates', '项目验收单模板.docx')
      );
    } finally {
      app.isPackaged = false;
      if (prevResourcesPath === undefined) delete process.resourcesPath;
      else process.resourcesPath = prevResourcesPath;
    }
  });

  test('模板不存在时 findTemplatePath 返回 null', () => {
    expect(findTemplatePath('不存在的模板.docx')).toBeNull();
  });

  test('模板不存在时 requireTemplatePath 抛错，且错误信息带上已查找的候选', () => {
    expect(() => requireTemplatePath('不存在的模板.docx')).toThrow(/模板文件缺失/);
    expect(() => requireTemplatePath('不存在的模板.docx')).toThrow(/已查找/);
  });

  test('requireTemplatePath 对真实模板返回可读路径', () => {
    const p = requireTemplatePath('到货确认单模板.docx');
    expect(fs.statSync(p).size).toBeGreaterThan(0);
  });
});
