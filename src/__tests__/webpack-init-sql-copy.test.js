const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO_ROOT = path.join(__dirname, '..', '..');
const SRC_INIT_SQL = path.join(REPO_ROOT, 'src', 'main', 'init.sql');

/**
 * 这个用例锁住「webpack 会把 init.sql 打进 dist/main」这件事。
 *
 * 背景：src/main/database.js 用 path.join(__dirname, 'init.sql') 读建库脚本，
 * 打包后 __dirname 就是 dist/main。三个 config 一旦丢掉复制逻辑，干净构建产出的
 * dist/main 里就没有 init.sql，安装包缺建库脚本 → 新用户首次启动直接失败。
 * 这类事故在单测里完全看不出来（测试用的是内存库），所以单独钉一条。
 *
 * 不跑真实打包：用假的 compiler / compilation 走一遍 CopyInitSqlPlugin 的两个钩子，
 * 断言它发出的 asset 名字是 init.sql、内容与 src/main/init.sql 逐字节相同。
 */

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
  const compiler = {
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
  return compiler;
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

describe('webpack 打包 init.sql', () => {
  const configs = require('../../webpack.config');
  const mainConfig = configs.find((c) => c.target === 'electron-main');

  test('三个 config 齐全，主进程产物目录是 dist/main', () => {
    expect(configs.map((c) => c.target)).toEqual(['electron-main', 'electron-preload', 'web']);
    expect(mainConfig.output.path).toBe(path.join(REPO_ROOT, 'dist', 'main'));
  });

  test('mainConfig 注册了复制 init.sql 的插件，且源文件存在', () => {
    const plugin = mainConfig.plugins.find((p) => p && p.constructor.name === 'CopyInitSqlPlugin');
    expect(plugin).toBeDefined();
    expect(plugin.from).toBe(SRC_INIT_SQL);
    expect(plugin.to).toBe('init.sql');
    expect(fs.existsSync(SRC_INIT_SQL)).toBe(true);
  });

  test('编译时把 init.sql 作为 asset 发出，内容与 src/main/init.sql 逐字节一致', () => {
    const plugin = mainConfig.plugins.find((p) => p && p.constructor.name === 'CopyInitSqlPlugin');
    const compiler = createFakeCompiler();
    const compilation = createFakeCompilation();

    plugin.apply(compiler);
    compiler.hooks.thisCompilation.call(compilation);
    compilation.hooks.processAssets.call({});

    const asset = compilation.getAsset('init.sql');
    expect(asset).toBeDefined();

    const emitted = Buffer.from(asset.source());
    const expected = fs.readFileSync(SRC_INIT_SQL);
    expect(emitted.length).toBe(expected.length);
    expect(sha256(emitted)).toBe(sha256(expected));
  });

  test('同一个 compilation 重复执行不会因为 asset 已存在而报错', () => {
    const plugin = mainConfig.plugins.find((p) => p && p.constructor.name === 'CopyInitSqlPlugin');
    const compiler = createFakeCompiler();
    const compilation = createFakeCompilation();

    plugin.apply(compiler);
    compiler.hooks.thisCompilation.call(compilation);
    compilation.hooks.processAssets.call({});
    compilation.hooks.processAssets.call({});

    expect(compilation.getAsset('init.sql')).toBeDefined();
  });
});
