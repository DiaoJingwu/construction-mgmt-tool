/**
 * R1 / R4 · 渲染层不得拥有写入通道
 *
 * 三道防线：
 *  1. preload 不再暴露 db.run（渲染层拿不到任何通用写通道）；
 *  2. 渲染层源码里不出现 api.db.run（防止绕过业务 API 直接写库）；
 *  3. 测试基座的 db.run 落点带守卫：调用栈里出现 renderer/ 且没有 services/ 就抛错。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

jest.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (key, api) => { global.__exposedApi = api; },
  },
  ipcRenderer: { invoke: jest.fn(), sendSync: jest.fn() },
  webUtils: { getPathForFile: jest.fn(() => 'C:\\x\\a.jpg') },
}));

const ROOT = path.join(__dirname, '..', '..');

/** 递归收集目录下的源码文件。 */
function collect(dir, exts, acc = []) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full, exts, acc);
    else if (exts.some((e) => entry.name.endsWith(e))) acc.push(full);
  });
  return acc;
}

describe('R1 · 渲染层写入通道', () => {
  test('preload 暴露的 db 桥里没有 run（只有受限只读 query）', () => {
    require('../main/preload');
    const api = global.__exposedApi;
    expect(api.db).toBeDefined();
    expect(api.db.run).toBeUndefined();
    expect(typeof api.db.query).toBe('function');
  });

  test('preload 暴露了七组具名业务域写 API', () => {
    const api = global.__exposedApi;
    ['contract', 'contractItems', 'shipment', 'installation', 'outsource', 'credential', 'attachment']
      .forEach((domain) => {
        expect(api[domain]).toBeDefined();
        Object.values(api[domain]).forEach((fn) => expect(typeof fn).toBe('function'));
      });
  });

  test('preload 没有暴露通用 channel 转发（R4）', () => {
    const api = global.__exposedApi;
    const flat = [];
    Object.values(api).forEach((group) => {
      Object.values(group).forEach((fn) => {
        if (typeof fn === 'function') flat.push(fn);
      });
    });
    // 只允许具名方法：没有一个方法接受任意 channel 名
    flat.forEach((fn) => {
      const src = fn.toString();
      expect(src).not.toMatch(/invoke\(\s*(channel|ch|name)\b/);
      expect(src).not.toMatch(/\bsend\b\s*\(/);
      expect(src).not.toMatch(/invoke\(\s*`/);
    });
  });

  test('渲染层源码里不存在 api.db.run 调用', () => {
    const files = collect(path.join(ROOT, 'renderer'), ['.js', '.jsx']);
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.filter((f) => /api\.db\.run\s*\(/.test(fs.readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  test('渲染层源码里不存在 db:run / db.run 之类的直连通道', () => {
    const files = collect(path.join(ROOT, 'renderer'), ['.js', '.jsx']);
    const offenders = files.filter((f) => /['"`]db:run['"`]/.test(fs.readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe('R1 · 测试基座的写落点守卫', () => {
  let probeDir;
  let probe;

  beforeAll(() => {
    // 造一个路径里带 renderer/ 段的探针模块，用来模拟"渲染层直连写落点"
    probeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'r1-guard-'));
    const rendererDir = path.join(probeDir, 'renderer');
    fs.mkdirSync(rendererDir, { recursive: true });
    const file = path.join(rendererDir, 'probe.js');
    fs.writeFileSync(file, 'module.exports = (fn) => fn();\n');
    probe = require(file);
  });

  afterAll(() => {
    fs.rmSync(probeDir, { recursive: true });
  });

  test('渲染层直连 db.run 会被守卫拦下', () => {
    expect(() => probe(() => window.api.db.run('INSERT INTO contracts (name) VALUES (?)', ['x'])))
      .toThrow(/R1/);
  });

  test('主进程 services 层走同一条路不会被拦（正常路径）', () => {
    // services 通过 db.js 接缝调用，落点守卫允许
    const db = require('../main/services/db');
    expect(() => db.run('SELECT 1', [])).not.toThrow();
  });
});
