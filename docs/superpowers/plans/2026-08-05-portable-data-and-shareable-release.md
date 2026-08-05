# 可携数据目录 + 私密 GitHub 仓 + 可分享安装包 — 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把工具的数据从 `%APPDATA%` 迁移到安装目录旁的 `data/` 子目录,附件用相对路径存储,首次启动自动迁移旧数据;新增 NSIS 打包配置(默认装到 `D:\智慧工地项目管理工具`),创建私有 GitHub 仓 `construction-mgmt-tool`,安装包通过 GitHub Release 分发。

**Architecture:** 引入 `src/main/paths.js` 作为系统路径单一来源(dev 走 `app.getAppPath()`、打包后走 `path.dirname(app.getPath('exe'))`),所有需要写盘/读盘的模块从这里取路径。`src/main/migrate.js` 在 `initDatabase()` 之前检查旧库并按需复制+改写路径。`database.js` / `ipc-handlers.js` / `main.js` 改为消费 `paths.js`。`package.json` 的 `build` 字段补 NSIS 默认安装路径与 GitHub publish 配置。

**Tech Stack:** Electron + electron-builder + NSIS + sql.js + Node.js `fs` + Jest

**Spec:** `docs/superpowers/specs/2026-08-05-portable-data-and-shareable-release-design.md`(commit `61877ca`)

## File Structure(实施前地图)

| 文件 | 状态 | 职责 |
|------|------|------|
| `.gitignore` | Modify | 增加 `data/` 行,排除开发期数据 |
| `src/main/paths.js` | Create | 系统路径解析:dataDir / dbPath / filesPath / resolveAttachmentPath / isDataDirWritable |
| `src/main/migrate.js` | Create | 首次启动检测 APPDATA 旧库,弹模态,复制+改写路径+标记文件 |
| `src/main/database.js` | Modify | 删除 APPDATA 分支,改用 `paths.getDbPath()`;启动时 `isDataDirWritable` 探测 |
| `src/main/ipc-handlers.js` | Modify | `file:saveFile` 返回相对路径;`file:readFile` / `file:deleteFile` 用 `resolveAttachmentPath` 解析 |
| `src/main/main.js` | Modify | `app.whenReady` 里 `ensureMigrated()` 在 `initDatabase()` 之前 |
| `package.json` | Modify | `build.nsis.defaultInstallDir` / `perMachine` / `publish` provider |
| `src/__tests__/paths.test.js` | Create | 单元测试 paths.js 全部导出函数 |
| `src/__tests__/migrate.test.js` | Create | 集成测试 ensureMigrated 全分支 |

文件依赖顺序:`paths.js` → `migrate.js` / `database.js` / `ipc-handlers.js` → `main.js`。

## Global Constraints

- **Node 版本**:项目当前 Electron 42.x,Node 内置 API 即可,无需新依赖。
- **平台**:仅 Windows(NSIS + `process.env.APPDATA`)。
- **路径分隔符**:Windows 用 `path.join`,绝不在字符串里手写 `\`;`resolveAttachmentPath` 兼容绝对/相对。
- **测试 mock**:Jest 单元测试用 `jest.mock('electron', () => ({ app: {...}, dialog: {...} }))`。
- **commit 风格**:沿用项目历史,中文一句话 prefix(feat/fix/chore/refactor/test)。
- **运行入口**:`npm test` 跑全量;`npm run start` 跑 dev;`npm run dist` 打包。

---

## Task 1: 在 .gitignore 增加 data/ 行

**Files:**
- Modify: `.gitignore`(末尾追加一行)

- [ ] **Step 1: 追加 data/ 行**

读现有 `.gitignore`,末尾追加:

```
# Dev data
data/
```

完整新文件末尾两行(原文件其余内容不动):

```
# Tool caches
.codegraph/
.superpowers/

# Dev data
data/
```

- [ ] **Step 2: 验证未误改其他规则**

```bash
git diff .gitignore
```

确认 diff 只包含末尾两行新增,没有删除任何原行。

- [ ] **Step 3: 提交**

```bash
git add .gitignore
git commit -m "chore: ignore dev-time data/ directory"
```

---

## Task 2: 创建 src/main/paths.js (含 TDD)

**Files:**
- Create: `src/main/paths.js`
- Create: `src/__tests__/paths.test.js`

**Interfaces(下游消费契约,所有任务都按这个签名对接):**

```js
// src/main/paths.js
function getInstallDir(): string          // 安装目录(打包后 exe 所在;dev 仓库根)
function getDataDir(): string             // <installDir>/data
function getDbDir(): string               // <dataDir>/db
function getFilesDir(): string            // <dataDir>/files
function getDbPath(): string              // <dataDir>/db/construction.db
function resolveAttachmentPath(p: string): string   // 相对→绝对;绝对→原样
function isDataDirWritable(): boolean     // 探测能否写入 data 目录
```

- [ ] **Step 1: 写失败测试**

写入 `src/__tests__/paths.test.js`:

```js
// Mock electron before requiring paths module
jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => 'C:\\fake\\app'),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
}));

const path = require('path');
const fs = require('fs');
const os = require('os');

const { getInstallDir, getDataDir, getDbDir, getFilesDir, getDbPath,
        resolveAttachmentPath, isDataDirWritable } = require('../main/paths');

describe('paths.js (dev mode, isPackaged=false)', () => {
  test('getInstallDir returns app.getAppPath()', () => {
    expect(getInstallDir()).toBe('C:\\fake\\app');
  });

  test('getDataDir returns <installDir>/data', () => {
    expect(getDataDir()).toBe(path.join('C:\\fake\\app', 'data'));
  });

  test('getDbDir returns <dataDir>/db', () => {
    expect(getDbDir()).toBe(path.join('C:\\fake\\app', 'data', 'db'));
  });

  test('getFilesDir returns <dataDir>/files', () => {
    expect(getFilesDir()).toBe(path.join('C:\\fake\\app', 'data', 'files'));
  });

  test('getDbPath returns <dataDir>/db/construction.db', () => {
    expect(getDbPath()).toBe(path.join('C:\\fake\\app', 'data', 'db', 'construction.db'));
  });

  test('resolveAttachmentPath turns relative into absolute under data', () => {
    expect(resolveAttachmentPath('files/abc.jpg'))
      .toBe(path.join('C:\\fake\\app', 'data', 'files', 'abc.jpg'));
  });

  test('resolveAttachmentPath returns absolute path unchanged', () => {
    const abs = 'C:\\Users\\foo\\AppData\\files\\legacy.jpg';
    expect(resolveAttachmentPath(abs)).toBe(abs);
  });

  test('isDataDirWritable returns true for a writable temp dir', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'paths-test-'));
    // Point getDataDir() at our tmp via installDir override
    jest.spyOn(require('electron').app, 'getAppPath').mockReturnValue(tmp);
    expect(isDataDirWritable()).toBe(true);
    fs.rmdirSync(tmp);
  });
});
```

- [ ] **Step 2: 跑测试,确认失败**

```bash
npx jest src/__tests__/paths.test.js
```

Expected: FAIL(`Cannot find module '../main/paths'` 或类似)。

- [ ] **Step 3: 实现 paths.js**

写入 `src/main/paths.js`:

```js
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

function getInstallDir() {
  if (app.isPackaged) return path.dirname(app.getPath('exe'));
  return app.getAppPath();
}

function getDataDir() {
  return path.join(getInstallDir(), 'data');
}

function getDbDir() {
  return path.join(getDataDir(), 'db');
}

function getFilesDir() {
  return path.join(getDataDir(), 'files');
}

function getDbPath() {
  return path.join(getDbDir(), 'construction.db');
}

function resolveAttachmentPath(relOrAbs) {
  if (path.isAbsolute(relOrAbs)) return relOrAbs;
  return path.join(getDataDir(), relOrAbs);
}

function isDataDirWritable() {
  try {
    fs.mkdirSync(getDataDir(), { recursive: true });
    const probe = path.join(getDataDir(), '.write-test');
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  getInstallDir,
  getDataDir,
  getDbDir,
  getFilesDir,
  getDbPath,
  resolveAttachmentPath,
  isDataDirWritable,
};
```

- [ ] **Step 4: 跑测试确认通过**

```bash
npx jest src/__tests__/paths.test.js
```

Expected: 全部 PASS(8 个测试)。

- [ ] **Step 5: 提交**

```bash
git add src/main/paths.js src/__tests__/paths.test.js
git commit -m "feat: add paths.js as single source of system paths"
```

---

## Task 3: 重构 src/main/database.js 使用 paths.js

**Files:**
- Modify: `src/main/database.js:11-16`(删 APPDATA 分支,改用 `paths.getDbPath`)

**Interfaces:**
- Consumes: `paths.getDbPath()`(Task 2)、`paths.isDataDirWritable()`(Task 2)
- Produces: 既有 `getDbPath` / `initDatabase` / `initInMemory` 等导出签名不变

- [ ] **Step 1: 改写 database.js 顶部**

读现有 `src/main/database.js` 第 1-16 行,改为:

```js
const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');
const { getDbPath, isDataDirWritable } = require('./paths');

let db = null;
let inMemory = false;
let initSqlPath = path.join(__dirname, 'init.sql');

function setInitSqlPath(p) { initSqlPath = p; }

// getDbPath() is now imported from ./paths. Re-export for IPC layer compatibility.
module.exports.getDbPath = getDbPath;
// (full module.exports updated in Step 4)
```

删掉原文件第 11-16 行的本地 `getDbPath` 函数。

- [ ] **Step 2: 给 initDatabase() 加写权限探测**

读现有 `initDatabase`(第 28-57 行),在 `const dbPath = getDbPath();` 之后、`fs.existsSync(dir)` 之前插入:

```js
if (!isDataDirWritable()) {
  throw new Error(
    `数据目录不可写: ${require('./paths').getDataDir()}\n` +
    `请检查安装目录权限,或重新安装到非系统目录(推荐 D:\\智慧工地项目管理工具\\)。`
  );
}
```

- [ ] **Step 3: 验证既有数据库测试仍通过**

```bash
npx jest src/__tests__/database src/__tests__/database.migration
```

Expected: 全部 PASS(`initInMemory` 路径不受 paths.js 影响,因为 inMemory 跳过 saveDb)。

- [ ] **Step 4: 验证 module.exports 末尾**

原文件末尾(第 240 行)的 `module.exports` 是:

```js
module.exports = { initDatabase, initInMemory, query, run, runInTransaction, transaction, close, saveDb, setInitSqlPath, runMigrations };
```

其中**没有** `getDbPath`——这是正确的,不要改动原 `module.exports` 行。我们刚才在顶部用 `module.exports.getDbPath = getDbPath;` 是单独新增导出,跟末尾的 `module.exports = { ... }` 不冲突(因为后者是整体赋值,新加的 `.getDbPath` 属性会被清掉)。

**因此 Step 1 改为:在顶部导入 paths 之后,不要立刻 `module.exports.getDbPath = ...`,改成在末尾的 module.exports 数组里追加 `getDbPath`**:

```js
module.exports = { initDatabase, initInMemory, query, run, runInTransaction, transaction, close, saveDb, setInitSqlPath, runMigrations, getDbPath };
```

把原文件第 240 行最后的 `runMigrations` 后加 `, getDbPath` 即可。

- [ ] **Step 5: 跑全量测试**

```bash
npm test
```

Expected: 全部 PASS(没有 inMemory 之外的回归)。

- [ ] **Step 6: 提交**

```bash
git add src/main/database.js
git commit -m "refactor(database): use paths.js for db location, probe writability on init"
```

---

## Task 4: 创建 src/main/migrate.js (含 TDD)

**Files:**
- Create: `src/main/migrate.js`
- Create: `src/__tests__/migrate.test.js`

**Interfaces:**

```js
// src/main/migrate.js
async function ensureMigrated(): Promise<{
  migrated: boolean,       // true 表示实际执行了迁移
  imageCount?: number,     // 迁移的图片数(migrated=true 时存在)
  recordCount?: number,    // 改写的 attachment 行数
  skipped?: 'user_choice' | 'no_legacy',  // migrated=false 时存在
}>
```

- [ ] **Step 1: 写失败测试**

写入 `src/__tests__/migrate.test.js`:

```js
const path = require('path');
const fs = require('fs');
const os = require('os');

// Mock electron: app.isPackaged=false, dialog.showMessageBox returns 0
let dialogResponse = 0;
jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(),
    getPath: jest.fn(),
  },
  dialog: {
    showMessageBox: jest.fn(async () => ({ response: 0 })),
  },
}));

const electron = require('electron');

describe('migrate.ensureMigrated', () => {
  let tmpRoot;
  let appDataDir;
  let oldDbDir;
  let oldFilesDir;

  beforeEach(() => {
    dialogResponse = 0;
    electron.dialog.showMessageBox.mockImplementation(async () => ({ response: dialogResponse }));

    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-test-'));
    appDataDir = path.join(tmpRoot, 'appdata', 'construction-mgmt-tool');
    oldDbDir = path.join(appDataDir, 'db');
    oldFilesDir = path.join(appDataDir, 'files');
    fs.mkdirSync(oldDbDir, { recursive: true });
    fs.mkdirSync(oldFilesDir, { recursive: true });

    // Point installDir at tmpRoot/install
    const installDir = path.join(tmpRoot, 'install');
    fs.mkdirSync(installDir, { recursive: true });
    electron.app.getAppPath.mockReturnValue(installDir);

    // Override APPDATA for this test
    process.env.APPDATA = appDataDir;
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    delete process.env.APPDATA;
  });

  function seedLegacyDb() {
    // Minimal sql.js bootstrap to create a legacy db with attachments
    // containing absolute paths under oldFilesDir.
    const initSqlJs = require('sql.js');
    return initSqlJs().then((SQL) => {
      const db = new SQL.Database();
      db.run(`CREATE TABLE attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_type TEXT NOT NULL,
        source_id INTEGER NOT NULL,
        file_path TEXT NOT NULL,
        original_name TEXT
      )`);
      db.run(`CREATE TABLE shipments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_id INTEGER,
        record_date TEXT
      )`);
      db.run(`CREATE TABLE contract_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_id INTEGER,
        name TEXT,
        quantity INTEGER,
        unit_price REAL,
        total_price REAL,
        is_supplement INTEGER DEFAULT 0,
        sort_order INTEGER DEFAULT 0
      )`);
      const abs1 = path.join(oldFilesDir, 'uuid-1.jpg');
      const abs2 = path.join(oldFilesDir, 'uuid-2.png');
      fs.writeFileSync(abs1, 'fake-jpg');
      fs.writeFileSync(abs2, 'fake-png');
      db.run(`INSERT INTO attachments (source_type, source_id, file_path, original_name)
              VALUES ('shipment', 1, ?, 'pic1.jpg')`, [abs1]);
      db.run(`INSERT INTO attachments (source_type, source_id, file_path, original_name)
              VALUES ('shipment', 1, ?, 'pic2.png')`, [abs2]);

      const buf = Buffer.from(db.export());
      fs.writeFileSync(path.join(oldDbDir, 'construction.db'), buf);
      db.close();
    });
  }

  test('skips when no legacy db exists', async () => {
    const { ensureMigrated } = require('../main/migrate');
    const result = await ensureMigrated();
    expect(result.migrated).toBe(false);
    expect(result.skipped).toBe('no_legacy');
    expect(electron.dialog.showMessageBox).not.toHaveBeenCalled();
  });

  test('migrates db + files + rewrites paths to relative on user confirm', async () => {
    await seedLegacyDb();
    const { ensureMigrated } = require('../main/migrate');

    const result = await ensureMigrated();
    expect(result.migrated).toBe(true);
    expect(result.imageCount).toBe(2);
    expect(result.recordCount).toBe(2);

    // Verify new db exists
    const newDbPath = path.join(tmpRoot, 'install', 'data', 'db', 'construction.db');
    expect(fs.existsSync(newDbPath)).toBe(true);

    // Verify files copied
    const newFilesDir = path.join(tmpRoot, 'install', 'data', 'files');
    expect(fs.readdirSync(newFilesDir).sort()).toEqual(['uuid-1.jpg', 'uuid-2.png']);

    // Verify paths rewritten to relative
    const initSqlJs = require('sql.js');
    const SQL = await initSqlJs();
    const newDb = new SQL.Database(fs.readFileSync(newDbPath));
    const attRows = [];
    const stmt = newDb.prepare('SELECT file_path FROM attachments ORDER BY id');
    while (stmt.step()) attRows.push(stmt.getAsObject());
    stmt.free();
    newDb.close();
    expect(attRows.map(r => r.file_path).sort()).toEqual(['files/uuid-1.jpg', 'files/uuid-2.png']);

    // Verify marker file exists with JSON containing 'from'
    const markerPath = path.join(tmpRoot, 'install', 'data', '.migrated-from-appdata');
    expect(fs.existsSync(markerPath)).toBe(true);
    const marker = JSON.parse(fs.readFileSync(markerPath, 'utf-8'));
    expect(marker.from).toBe(appDataDir);
  });

  test('skips migration when user dismisses dialog', async () => {
    await seedLegacyDb();
    dialogResponse = 1; // dismiss
    const { ensureMigrated } = require('../main/migrate');

    const result = await ensureMigrated();
    expect(result.migrated).toBe(false);
    expect(result.skipped).toBe('user_choice');
    const newDbPath = path.join(tmpRoot, 'install', 'data', 'db', 'construction.db');
    expect(fs.existsSync(newDbPath)).toBe(false);
  });

  test('does not prompt when new db already exists', async () => {
    await seedLegacyDb();
    // Pre-create new db so ensureMigrated returns early
    const newDbDir = path.join(tmpRoot, 'install', 'data', 'db');
    fs.mkdirSync(newDbDir, { recursive: true });
    fs.writeFileSync(path.join(newDbDir, 'construction.db'), Buffer.from([]));

    const { ensureMigrated } = require('../main/migrate');
    const result = await ensureMigrated();
    expect(result.migrated).toBe(false);
    expect(electron.dialog.showMessageBox).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 跑测试,确认失败**

```bash
npx jest src/__tests__/migrate.test.js
```

Expected: FAIL(`Cannot find module '../main/migrate'`)。

- [ ] **Step 3: 实现 migrate.js**

写入 `src/main/migrate.js`:

```js
const fs = require('fs');
const path = require('path');
const { app, dialog } = require('electron');
const initSqlJs = require('sql.js');
const { getDataDir, getDbDir, getFilesDir, getDbPath } = require('./paths');

function getLegacyBaseDir() {
  if (!process.env.APPDATA) return null;
  return path.join(process.env.APPDATA, 'construction-mgmt-tool');
}

function getLegacyDbPath() {
  const base = getLegacyBaseDir();
  return base ? path.join(base, 'db', 'construction.db') : null;
}

function getLegacyFilesDir() {
  const base = getLegacyBaseDir();
  return base ? path.join(base, 'files') : null;
}

async function rewriteAttachmentPathsToRelative(newDbPath, legacyBaseDir) {
  const SQL = await initSqlJs();
  const buf = fs.readFileSync(newDbPath);
  const db = new SQL.Database(buf);
  try {
    const rows = [];
    const stmt = db.prepare('SELECT id, file_path FROM attachments');
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();

    let updated = 0;
    const lcBase = legacyBaseDir.toLowerCase().replace(/\\/g, '/');
    const fileSeg = '/files/';
    for (const row of rows) {
      const fp = String(row.file_path || '');
      const lcFp = fp.toLowerCase().replace(/\\/g, '/');
      const idx = lcFp.lastIndexOf(fileSeg);
      if (idx >= 0 && lcFp.startsWith(lcBase)) {
        const rel = fp.substring(idx + 1); // "files/<uuid>.<ext>"
        db.run('UPDATE attachments SET file_path = ? WHERE id = ?', [rel, row.id]);
        updated++;
      }
    }
    if (updated > 0) {
      fs.writeFileSync(newDbPath, Buffer.from(db.export()));
    }
    return updated;
  } finally {
    db.close();
  }
}

async function countFilesIn(dir) {
  if (!fs.existsSync(dir)) return 0;
  return fs.readdirSync(dir).filter(f => !f.startsWith('.')).length;
}

async function ensureMigrated() {
  // 1) Already migrated? new db exists → no-op
  const newDbPath = getDbPath();
  if (fs.existsSync(newDbPath)) {
    return { migrated: false, skipped: 'already_present' };
  }

  // 2) Legacy db present?
  const legacyDbPath = getLegacyDbPath();
  const legacyBaseDir = getLegacyBaseDir();
  if (!legacyDbPath || !legacyBaseDir || !fs.existsSync(legacyDbPath)) {
    return { migrated: false, skipped: 'no_legacy' };
  }

  // 3) Ask user
  const { response } = await dialog.showMessageBox({
    type: 'question',
    buttons: ['迁移', '跳过'],
    defaultId: 0,
    cancelId: 1,
    title: '检测到旧数据',
    message: '检测到旧版本数据',
    detail: `在 APPDATA 目录下发现旧数据(${legacyBaseDir})。\n是否将其迁移到新位置(${getDataDir()})?\n迁移会复制数据库和图片,完成后旧数据保留可手动删除。`,
  });

  if (response !== 0) {
    return { migrated: false, skipped: 'user_choice' };
  }

  // 4) Do the migration, with rollback on failure
  try {
    fs.mkdirSync(getDbDir(), { recursive: true });
    fs.cpSync(path.dirname(legacyDbPath), getDbDir(), { recursive: true });

    const legacyFiles = getLegacyFilesDir();
    let imageCount = 0;
    if (legacyFiles && fs.existsSync(legacyFiles)) {
      fs.mkdirSync(getFilesDir(), { recursive: true });
      fs.cpSync(legacyFiles, getFilesDir(), { recursive: true });
      imageCount = await countFilesIn(getFilesDir());
    }

    const recordCount = await rewriteAttachmentPathsToRelative(newDbPath, legacyBaseDir);

    fs.writeFileSync(
      path.join(getDataDir(), '.migrated-from-appdata'),
      JSON.stringify({ from: legacyBaseDir, at: new Date().toISOString() }, null, 2)
    );

    await dialog.showMessageBox({
      type: 'info',
      title: '迁移完成',
      message: `已将旧数据迁移到新位置。\n${imageCount} 张图片,${recordCount} 条附件记录。`,
    });

    return { migrated: true, imageCount, recordCount };
  } catch (err) {
    // Rollback: remove any partially-created data/
    try {
      fs.rmSync(getDataDir(), { recursive: true, force: true });
      fs.mkdirSync(getDataDir(), { recursive: true });
    } catch (_) { /* best effort */ }
    throw err;
  }
}

module.exports = { ensureMigrated };
```

- [ ] **Step 4: 跑测试确认通过**

```bash
npx jest src/__tests__/migrate.test.js
```

Expected: 4 个测试全部 PASS。

- [ ] **Step 5: 跑全量测试**

```bash
npm test
```

Expected: 全部 PASS(确保 migrate.js 的引入没破坏现有 suite)。

- [ ] **Step 6: 提交**

```bash
git add src/main/migrate.js src/__tests__/migrate.test.js
git commit -m "feat: add migrate.js for first-run APPDATA → installDir/data migration"
```

---

## Task 5: 改造 src/main/ipc-handlers.js(相对路径 + 解析)

**Files:**
- Modify: `src/main/ipc-handlers.js:37-64`(`file:saveFile` / `readFile` / `deleteFile` 三处)
- Modify: `src/main/ipc-handlers.js:1`(顶部加 `require('./paths')`)

**Interfaces:**
- Consumes: `paths.getFilesDir()` / `paths.resolveAttachmentPath()`
- Produces: `file:saveFile` 返回值从"绝对路径"改为"相对路径 `files/<uuid>.<ext>`";`readFile` / `deleteFile` 接受绝对或相对,内部都解析

- [ ] **Step 1: 顶部加 paths 引用**

读 `src/main/ipc-handlers.js` 第 1-7 行,在 `const { ... } = require('./database');` 之后加一行:

```js
const { getFilesDir, resolveAttachmentPath } = require('./paths');
```

- [ ] **Step 2: 改写 file:saveFile**

读 `ipcMain.handle('file:saveFile', ...)`(第 37-49 行),替换为:

```js
ipcMain.handle('file:saveFile', async (_event, src) => {
  const filesDir = getFilesDir();
  if (!fs.existsSync(filesDir)) {
    fs.mkdirSync(filesDir, { recursive: true });
  }
  const ext = path.extname(src);
  const filename = crypto.randomUUID() + ext;
  const destAbs = path.join(filesDir, filename);
  fs.copyFileSync(src, destAbs);
  // Return relative path so attachments.file_path is portable across machines.
  return path.posix.join('files', filename);
});
```

- [ ] **Step 3: 改写 file:readFile**

读 `ipcMain.handle('file:readFile', ...)`(第 51-55 行),替换为:

```js
ipcMain.handle('file:readFile', async (_event, filePath) => {
  const abs = resolveAttachmentPath(filePath);
  if (!fs.existsSync(abs)) return null;
  const data = fs.readFileSync(abs);
  return { data: data.toString('base64'), ext: path.extname(abs) };
});
```

- [ ] **Step 4: 改写 file:deleteFile**

读 `ipcMain.handle('file:deleteFile', ...)`(第 57-64 行),替换为:

```js
ipcMain.handle('file:deleteFile', async (_event, filePath) => {
  try {
    const abs = resolveAttachmentPath(filePath);
    if (fs.existsSync(abs)) fs.unlinkSync(abs);
    return true;
  } catch {
    return false;
  }
});
```

- [ ] **Step 5: 跑现有测试**

```bash
npm test
```

Expected: 全部 PASS(`ipc-handlers.test.js` 只测 `escapeXml`,不受影响;`scenario-*.test.jsx` 通过 `window.api.file.*` mock,行为不变)。

- [ ] **Step 6: 手动验证**

```bash
npm run start
```

打开应用,新建一个合同 + 发货记录,上传一张图片,关闭应用。

- [ ] **Step 7: 检查 db 里的 file_path 是相对路径**

```bash
sqlite3 ./data/db/construction.db "SELECT file_path FROM attachments;"
```

(macOS/Linux 用 `sqlite3`;Windows 上如未装 sqlite3,可下载 GUI 工具或用 Node 脚本 `node -e "const {initDatabase,query}=require('./src/main/database');initDatabase().then(()=>console.log(query('SELECT file_path FROM attachments')))"`。)

Expected: 类似 `files/<uuid>.jpg`,**不**是绝对路径。

- [ ] **Step 8: 关闭后重启,图片仍能显示**

```bash
# 应用还在跑的话先关掉,再启动
npm run start
```

打开刚才的合同 + 发货记录,缩略图应正常显示。

- [ ] **Step 9: 提交**

```bash
git add src/main/ipc-handlers.js
git commit -m "refactor(ipc): file:saveFile returns relative path; read/delete resolve via paths.js"
```

---

## Task 6: 在 src/main/main.js 启动流程插入 ensureMigrated

**Files:**
- Modify: `src/main/main.js:1-4`(顶部加 require)、`29-44`(`app.whenReady` 流程)

- [ ] **Step 1: 顶部加 migrate require**

读 `src/main/main.js` 第 1-4 行,改为:

```js
const { app, BrowserWindow } = require('electron');
const path = require('path');
const { initDatabase } = require('./database');
const { registerIpcHandlers } = require('./ipc-handlers');
const { ensureMigrated } = require('./migrate');
```

- [ ] **Step 2: 在 initDatabase 之前调 ensureMigrated**

读 `app.whenReady().then(async () => {...})`(第 29-44 行),改为:

```js
app.whenReady().then(async () => {
  try {
    await ensureMigrated();
  } catch (err) {
    console.error('Migration failed:', err);
    const { dialog } = require('electron');
    dialog.showErrorBox('数据迁移失败', err.message + '\n请重新启动或联系开发者。');
    app.quit();
    return;
  }

  try {
    await initDatabase();
  } catch (err) {
    console.error('Database init failed:', err);
  }

  registerIpcHandlers();
  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});
```

- [ ] **Step 3: 跑测试**

```bash
npm test
```

Expected: 全部 PASS。

- [ ] **Step 4: 手动冒烟(模拟旧数据迁移)**

```bash
# 准备一个伪造的 APPDATA 旧库
node -e "
const fs = require('fs');
const path = require('path');
const dir = path.join(process.env.APPDATA, 'construction-mgmt-tool', 'db');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'construction.db'), Buffer.from([]));
console.log('seeded legacy db at', dir);
"
```

```bash
npm run start
```

Expected:
- 弹模态"检测到旧数据,是否迁移"
- 点"迁移" → 弹完成提示 → data/db/construction.db 存在
- 点"跳过" → data/ 为空,后续按全新库创建

测完清理伪造数据:`rm -rf "$APPDATA/construction-mgmt-tool"`(Windows PowerShell:`Remove-Item -Recurse "$env:APPDATA\construction-mgmt-tool"`)。

- [ ] **Step 5: 提交**

```bash
git add src/main/main.js
git commit -m "feat(main): call ensureMigrated before initDatabase on startup"
```

---

## Task 7: 改 package.json 的 build 配置(NSIS + publish)

**Files:**
- Modify: `package.json`(改 `build.nsis`、`build.win`、`build.publish`)

- [ ] **Step 1: 修改 NSIS 配置**

读 `package.json` 第 28-42 行的 `"build"`,替换为:

```jsonc
"build": {
  "appId": "com.construction-mgmt-tool",
  "productName": "智慧工地项目管理工具",
  "files": [
    "dist/**/*",
    "node_modules/**/*",
    "package.json"
  ],
  "directories": {
    "output": "release"
  },
  "win": {
    "target": [{ "target": "nsis", "arch": ["x64"] }],
    "icon": null
  },
  "extraResources": [
    {
      "from": "src/templates",
      "to": "templates"
    }
  ],
  "nsis": {
    "oneClick": false,
    "perMachine": false,
    "allowToChangeInstallationDirectory": true,
    "defaultInstallDir": "D:\\智慧工地项目管理工具"
  },
  "publish": [
    {
      "provider": "github",
      "owner": "REPLACE_WITH_GITHUB_USERNAME",
      "repo": "construction-mgmt-tool"
    }
  ]
}
```

- [ ] **Step 2: 把 owner 替换成实际 GitHub 用户名**

```bash
npm pkg set build.publish[0].owner=<your-github-username>
```

(把 `<your-github-username>` 换成实际用户名;不带尖括号。)

- [ ] **Step 3: 验证 package.json**

```bash
cat package.json | grep -A 20 '"build"'
```

确认:
- `nsis.defaultInstallDir` = `"D:\\智慧工地项目管理工具"`
- `nsis.perMachine` = `false`
- `nsis.oneClick` = `false`
- `nsis.allowToChangeInstallationDirectory` = `true`
- `publish[0].provider` = `"github"`
- `publish[0].owner` = 你的 GitHub 用户名(不是 `REPLACE_WITH_GITHUB_USERNAME`)
- `publish[0].repo` = `"construction-mgmt-tool"`

- [ ] **Step 4: 提交**

```bash
git add package.json package-lock.json  # 如果 npm pkg set 触发了 lock 变更,两个都加
git diff --staged package.json package-lock.json  # 检查改动合理
git commit -m "build(nsis): default install to D:\\智慧工地项目管理工具, perMachine=false, add GitHub publish"
```

---

## Task 8: 全量测试 + 手动冒烟(全流程)

**Files:**
- 不改文件,只跑测试和手动步骤

- [ ] **Step 1: 跑 Jest 全量**

```bash
npm test
```

Expected: 全部 PASS。如果有 failure,先修代码再继续。

- [ ] **Step 2: dev 模式启动,验证 data 在仓库根**

```bash
rm -rf ./data  # 干净启动
npm run start
```

确认:
- 应用正常打开
- 文件夹 `./data/db/construction.db` 已被创建
- 文件夹 `./data/files/` 已存在(空)

新建一个合同 + 上传 1 张图,确认能保存,关闭应用。

- [ ] **Step 3: 重启,验证数据持久**

```bash
npm run start
```

确认之前的合同和图片仍在。

- [ ] **Step 4: 跑打包**

```bash
npm run dist
```

Expected: `release/` 下产出 `智慧工地项目管理工具 Setup <version>.exe`(NSIS 安装包)。

- [ ] **Step 5: 本地试装(默认 D: 路径)**

(把 Step 4 产出的 .exe 双击或命令行安装,选默认路径 `D:\智慧工地项目管理工具\`。)

启动应用,确认:
- `D:\智慧工地项目管理工具\data\db\construction.db` 存在
- `D:\智慧工地项目管理工具\data\files\` 存在
- 应用读写正常

- [ ] **Step 6: 测试"D 盘不存在"回退**

(把安装好的目录拷到 `C:\Users\<你>\智慧工地项目管理工具\`,或临时卸了再装时手动改路径。)

启动应用,确认 data 落在 C 盘用户目录下,无写权限错误。

- [ ] **Step 7: 测试迁移(模拟旧数据)**

```bash
# 准备伪造旧数据
mkdir -p "$APPDATA/construction-mgmt-tool/db"
mkdir -p "$APPDATA/construction-mgmt-tool/files"
# 拷一个 dev 时期的 db 当 legacy(简单复制)
cp ./data/db/construction.db "$APPDATA/construction-mgmt-tool/db/construction.db"
# 清掉新位置,模拟全新安装
rm -rf "D:\智慧工地项目管理工具\data"
# 启动
"D:\智慧工地项目管理工具\智慧工地项目管理工具.exe"
```

确认:
- 弹模态"检测到旧数据"
- 点迁移 → data/ 被填,弹完成提示
- 应用的合同和图片都在
- 检查 `D:\智慧工地项目管理工具\data\db\construction.db` 用 sqlite 工具打开,attachments.file_path 是相对路径

测完清理:`rm -rf "$APPDATA/construction-mgmt-tool"`。

- [ ] **Step 8: 测试整包可携带性**

```bash
# 把整个安装目录拷贝到另一台机器(或另一目录)
cp -r "D:\智慧工地项目管理工具" "E:\test-portable"
# 在新位置启动
"E:\test-portable\智慧工地项目管理工具.exe"
```

确认应用读写正常(数据在 E: 盘的 data/ 下)。

---

## Task 9: 创建 GitHub 私有仓 + 首次 push

**Files:**
- 创建远端仓库(浏览器操作)
- 修改本地 git remote

- [ ] **Step 1: 浏览器创建私有仓**

打开 `https://github.com/new`,填写:
- Repository name: `construction-mgmt-tool`
- Description: 智慧工地项目管理工具 — local desktop app for construction contract management
- 选择 **Private**
- **不要**勾选 "Initialize with README"(因为本地已有)
- 点击 Create repository

- [ ] **Step 2: 配本地 remote + 推送**

**注意:当前分支是 `feat/word-labels-and-dynamic-page-footer`,不是 `main`。** 直接 `git push -u origin main` 会失败。两种处理方式任选一种:

**方式 A(推荐):从当前 HEAD 派生 main 并推送 main,作为默认分支**

```bash
# 1) 添加远端
git remote add origin git@github.com:<your-github-username>/construction-mgmt-tool.git
# 或 HTTPS:
# git remote add origin https://github.com/<your-github-username>/construction-mgmt-tool.git

# 2) 在本地创建 main 分支(从当前 HEAD 切出,带历史)
git branch main

# 3) 推送 main
git push -u origin main
```

后续在 GitHub 仓库 Settings → Branches → Default branch 把 `main` 设为默认。当前 feature 分支保留不动。

**方式 B:把当前 feature 分支直接推到 origin**

```bash
git remote add origin git@github.com:<your-github-username>/construction-mgmt-tool.git
git push -u origin feat/word-labels-and-dynamic-page-footer
```

GitHub 会把 `feat/word-labels-and-dynamic-page-footer` 设为默认分支。如果用户希望默认叫 `main`,用方式 A。

Expected: 推送成功,GitHub 页面能看到 commit 历史(包括本次实施的所有 commit)。

- [ ] **Step 3: 验证 .gitignore 生效**

GitHub 页面 → 仓库根,确认:
- 没有 `node_modules/`、`dist/`、`release/`、`data/`、`*.log`
- 有 `src/`、`package.json`、`README.md`(如存在)

如果有 `data/` 误提交,补救:

```bash
git rm -r --cached data/
echo "data/" >> .gitignore
git add .gitignore
git commit -m "chore: untrack accidentally committed data/"
git push
```

- [ ] **Step 4: 仓库设置:允许匿名下载 Release 资产**

打开 GitHub 仓库页面 → Settings → General → 滚动到底部 "Downloads" 区域:
- 勾选 **"Allow users to download release assets without a GitHub account"**
- Save

(这一步让私密仓也能通过直链分享安装包给别人。)

- [ ] **Step 5: 提交(无代码改动,可能只是 docs/README 更新)**

如果 Step 3 触发了 untrack,那次 commit 已包含。无则无需提交。

---

## Task 10: 发首个 GitHub Release

**Files:**
- 在 GitHub Release 页面操作

- [ ] **Step 1: 确认 package.json 版本号**

```bash
grep '"version"' package.json
```

若是首次发布,记录当前版本(如 `1.0.0`)。

- [ ] **Step 2: 打 tag**

```bash
git tag v1.0.0
git push origin v1.0.0
```

- [ ] **Step 3: 用 gh CLI 发 Release**

```bash
gh release create v1.0.0 \
  "release/智慧工地项目管理工具 Setup 1.0.0.exe" \
  --repo <your-github-username>/construction-mgmt-tool \
  --title "v1.0.0" \
  --notes "## 首个正式版

包含便携数据目录(数据随安装包走)、GitHub 私有仓、Release 分享。"
```

(把 `<your-github-username>` 换成你的用户名,文件名按 Step 1 的实际版本调整。)

如果 `gh` 没登录:

```bash
gh auth login
```

按提示走完认证再重试。

- [ ] **Step 4: 验证 Release 可下载**

打开 `https://github.com/<your-github-username>/construction-mgmt-tool/releases/tag/v1.0.0`,确认:
- Release 存在
- Assets 区有 .exe 文件
- 用无痕窗口/不同浏览器打开 .exe 下载链接(无 GitHub 登录),能下载(因为 Step 9.4 已开"匿名下载")

- [ ] **Step 5: 提交(可能不需要)**

如果 `gh release create` 触发了远端 tag 同步,本地无改动可提交。

---

## Self-Review(写完后扫一遍)

**Spec 覆盖检查**(对照 spec 章节):

| Spec 章节 | 对应 Task |
|-----------|-----------|
| §2 关键决策 | Task 7(NSIS)、Task 9(GitHub 私有)、Task 6(migration) |
| §4 数据目录结构 | Task 2(`getDataDir` 契约)、Task 6(`main.js` 启动) |
| §5.1 paths.js | Task 2 |
| §5.2 database.js 改造 | Task 3 |
| §5.3 ipc-handlers.js 改造 | Task 5 |
| §5.4 附件路径策略 | Task 5(`saveFile` 返回相对) |
| §5.5 首次启动 + 迁移 | Task 4 + Task 6 |
| §5.6 electron-builder 配置 | Task 7 |
| §5.7 .gitignore | Task 1 |
| §6.1 仓库初始化 | Task 9 |
| §6.2 Release 流程 | Task 10 |
| §6.3 私密仓 + 匿名下载 | Task 9.4 |
| §7 风险兜底(D 盘、Program Files、迁移回滚) | Task 4.3(rollback try/catch)、Task 6.2(写权限探测 + dialog.showErrorBox)、Task 8.5-8.6(手工验收) |
| §8.1 paths.test.js | Task 2 |
| §8.2 migrate.test.js | Task 4 |
| §8.3 现有测试不动 | Task 3.3 / Task 4.5 / Task 5.5 / Task 6.3 全程 `npm test` |
| §8.4 手工验收 | Task 8 全部 step |

无空白。✅

**占位符扫描**:
- 无 "TBD" / "TODO" / "implement later" / "类似 Task N"
- 所有代码块都是完整可贴的
- 类型/签名一致:`ensureMigrated()` 4 个测试都按同一签名调用;`getDataDir` 等在 paths.js、migrate.js、ipc-handlers.js 三处用法一致

**类型一致性**:
- `resolveAttachmentPath` 在 Task 2 定义、Task 5 消费,签名一致
- `ensureMigrated` 返回 `{ migrated, skipped?, imageCount?, recordCount? }` 在 Task 4 定义、Task 6 消费(忽略返回值只用错误信号)
- `paths.getDataDir / getDbDir / getFilesDir / getDbPath` 在 Task 2 定义,Task 3 / 4 / 5 消费,签名一致

无不一致。✅
