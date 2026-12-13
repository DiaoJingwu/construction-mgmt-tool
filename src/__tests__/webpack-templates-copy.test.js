/**
 * 这个用例锁住「webpack 会把 src/templates 复制进产物」这件事。
 *
 * 背景：Word / Excel 导出读的是仓库里的模板文件（到货确认单 / 项目验收单 / 请购单）。
 * 开发态跑的是**已构建的 bundle**（dist/main/main.js），__dirname = dist/main，
 * 只靠仓库里的 src/templates 副本，路径会错位一级 → 导出报「模板文件缺失」。
 * 所以模板必须像 init.sql 一样被复制进产物目录（dist/main/templates）。
 *
 * 不跑真实打包：用假的 compiler / compilation 走一遍 CopyTemplatesPlugin 的钩子，
 * 断言它发出的 asset 名字与内容都正确（二进制逐字节相同）。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO_ROOT = path.join(__dirname, '..', '..');
const SRC_TEMPLATES_DIR = path.join(REPO_ROOT, 'src', 'templates');
const TEMPLATE_FILES = ['到货确认单模板.docx', '项目验收单模板.docx', '请购单模板.xlsx'];

class FakeHook {
  constructor() {
    this.taps = [];
  }

  tap(options, fn) {
    this.taps.push(fn);
  }

  call(...args) {
    this.taps.forEach((fn) => fn(...args));
  }
}

function createFakeCompiler() {
  return {
    hooks: { thisCompilation: new FakeHook() },
    webpack: {
      Compilation: { PROCESS_ASSETS_STAGE_ADDITIONAL: 0 },
      sources: {
        RawSource: class RawSource {
          constructor(buffer) {
            this.buffer = buffer;
          }

          source() {
            return this.buffer;
          }
        },
      },
    },
  };
}

function createFakeCompilation() {
  const assets = new Map();
  return {
    assets,
    hooks: { processAssets: new FakeHook() },
    getAsset(name) {
      return assets.get(name);
    },
    emitAsset(name, source) {
      assets.set(name, source);
    },
    updateAsset(name, source) {
      assets.set(name, source);
    },
  };
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

describe('webpack 打包导出模板', () => {
  const configs = require('../../webpack.config');
  const mainConfig = configs.find((c) => c.target === 'electron-main');

  test('mainConfig 注册了复制模板的插件，且源文件都存在', () => {
    const plugin = mainConfig.plugins.find((p) => p && p.constructor.name === 'CopyTemplatesPlugin');
    expect(plugin).toBeDefined();
    expect(plugin.fromDir).toBe(SRC_TEMPLATES_DIR);
    expect(plugin.toDir).toBe('templates');
    expect(plugin.files).toEqual(TEMPLATE_FILES);
    for (const name of TEMPLATE_FILES) {
      expect(fs.existsSync(path.join(SRC_TEMPLATES_DIR, name))).toBe(true);
    }
  });

  test('编译时把每个模板作为 templates/<name> asset 发出，内容逐字节一致', () => {
    const plugin = mainConfig.plugins.find((p) => p && p.constructor.name === 'CopyTemplatesPlugin');
    const compiler = createFakeCompiler();
    const compilation = createFakeCompilation();

    plugin.apply(compiler);
    compiler.hooks.thisCompilation.call(compilation);
    compilation.hooks.processAssets.call({});

    for (const name of TEMPLATE_FILES) {
      const asset = compilation.getAsset(path.posix.join('templates', name));
      expect(asset).toBeDefined();

      const emitted = Buffer.from(asset.source());
      const expected = fs.readFileSync(path.join(SRC_TEMPLATES_DIR, name));
      expect(emitted.length).toBe(expected.length);
      expect(sha256(emitted)).toBe(sha256(expected));
    }
  });

  test('同一个 compilation 重复执行不会因为 asset 已存在而报错', () => {
    const plugin = mainConfig.plugins.find((p) => p && p.constructor.name === 'CopyTemplatesPlugin');
    const compiler = createFakeCompiler();
    const compilation = createFakeCompilation();

    plugin.apply(compiler);
    compiler.hooks.thisCompilation.call(compilation);
    compilation.hooks.processAssets.call({});
    compilation.hooks.processAssets.call({});

    for (const name of TEMPLATE_FILES) {
      expect(compilation.getAsset(path.posix.join('templates', name))).toBeDefined();
    }
  });
});
