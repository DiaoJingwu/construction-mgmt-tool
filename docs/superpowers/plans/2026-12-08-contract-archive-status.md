# 项目归档状态（进行中 / 归档）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给项目加「进行中 / 归档」两种状态：归档项目从右上角切换栏消失、项目内全部增删改被拒（只剩查看与导出），项目管理列表可筛选与一键归档/恢复。

**Architecture:** 双层闸门。渲染层用 `readOnly` 隐藏所有写入口（体验层）；主进程 service 层用新的 `contractGuard` 模块拒绝一切写入（真正的闸门）。`contracts.status` 列早已存在（DEFAULT `'进行中'`），**无需数据库迁移**，`db_version` 保持 9。

**Tech Stack:** Electron 42 + React 18 + sql.js（纯 JS SQLite）+ Jest（jsdom / node 双环境）+ webpack。

## Global Constraints

- **R1**：渲染层 0 处写 SQL；写 SQL 只在 `src/main/services/`。新查询走主进程具名业务函数。
- **R2**：新增 / 修改 `ipcMain.handle` 必须在主进程校验入参，并补「非法入参被拒」测试用例。
- **R3**：涉及 `fs.*` / `shell.openPath` 的路径必须先过 `paths.resolveAttachmentPathSafe()`（本功能不新增文件读写路径）。
- **R9**：新增 IPC channel 必须同步更新 `docs/api-reference.md` 的 channel 表（50 → 51），并补测试。
- **样式唯一来源** `renderer/styles/global.css`，新增样式必须走 `:root` 的语义令牌，不写裸 hex。
- **弹窗关闭规则**：`.modal-overlay` 不挂 `onClick`；唯一关闭入口是头部 ✕（`.modal-close`）。
- **按钮入口收敛**：同一功能全站只保留一个主入口；每区最多一个 `btn-primary`。
- **测试位置**：测试文件在 `src/__tests__/`，**不与源码同目录**。
- **被测试钉死**：`tag-green` / `tag-orange` / `tag-gray` 类名必须保留（颜色可改）；带 emoji 的按钮文案不要动。
- **归档判定规则**：仅 `'归档'` 视为已归档；其余（含历史遗留 `'已完成'`）一律视为进行中。
- **归档项目唯一放行的写操作**：`contract.setStatus`（双向）。

---

## 文件结构

| 文件 | 动作 | 职责 |
|---|---|---|
| `src/main/services/contractGuard.js` | 新建 | 归档判定 + 写入闸门 + 记录→合同归属解析 |
| `src/main/services/contracts.js` | 改 | 新增 `setStatus`；`updateMetadata` / `remove` / `recalcAmount` 进守卫 |
| `src/main/services/contractItems.js` | 改 | 7 个写函数进守卫 |
| `src/main/services/shipments.js` | 改 | 4 个写函数进守卫 |
| `src/main/services/installations.js` | 改 | 4 个写函数进守卫 |
| `src/main/services/outsource.js` | 改 | 3 个写函数进守卫 |
| `src/main/services/credentials.js` | 改 | 5 个写函数进守卫 |
| `src/main/services/acceptanceUploads.js` | 改 | 3 个写函数进守卫 |
| `src/main/services/attachments.js` | 改 | 3 个写函数进守卫（多态归属解析） |
| `src/main/ipc/contracts.js` | 改 | 新增 `contract:setStatus` handler |
| `src/main/preload.js` | 改 | 暴露 `contract.setStatus` |
| `jest-setup.js` | 改 | `contract.setStatus` 接到真实 service |
| `renderer/context/ContractContext.jsx` | 改 | 派生 `activeContracts`；默认选中优先进行中 |
| `renderer/components/ContractSwitcher.jsx` | 改 | 只列进行中项目 + 灰色归档项 |
| `renderer/components/ContractStatusModal.jsx` | 新建 | 归档 / 恢复确认弹窗 |
| `renderer/pages/ContractsPage.jsx` | 改 | 状态筛选 + 归档/恢复按钮 + 归档行置灰 |
| `renderer/pages/ContractDetail.jsx` | 改 | 只读提示条 + `readOnly` 下传 |
| `renderer/pages/Dashboard.jsx` | 改 | 默认选中优先进行中项目 |
| `renderer/components/ShipmentsTab.jsx` 等 9 个组件 | 改 | `readOnly` 时隐藏写入口 |
| `renderer/styles/global.css` | 改 | `.readonly-banner` + 归档行置灰样式 |

---

### Task 1: service 层归档闸门（contractGuard）+ contracts 域

**Files:**
- Create: `src/main/services/contractGuard.js`
- Modify: `src/main/services/contracts.js`
- Test: `src/__tests__/contract-archive.service.test.js`

**Interfaces:**
- Consumes: `src/main/services/db.js` 的 `query(sql, params)`。
- Produces:
  - `contractGuard.ARCHIVED` = `'归档'`，`contractGuard.ACTIVE` = `'进行中'`，`contractGuard.VALID_STATUSES` = `['进行中','归档']`
  - `contractGuard.isArchived(status) → boolean`
  - `contractGuard.assertContractWritable(contractId) → Promise<void>`（归档时 throw `Error('项目已归档，不可修改')`）
  - `contractGuard.assertEntityWritable(entity, id) → Promise<void>`，`entity ∈ {'shipment','installation','outsource_order','contract_item','credential_platform','credential_account','acceptance_upload'}`
  - `contractGuard.assertAttachmentWritable(sourceType, sourceId) → Promise<void>`
  - `contracts.setStatus(id, status) → Promise<{changes:number}>`

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/contract-archive.service.test.js`：

```js
/**
 * 项目归档状态 —— service 层只读闸门
 *
 * 跑在真实的内存 SQLite 上（与 acceptance-uploads.service.test.js 同一套路）。
 */

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => 'C:\\fake\\app'),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
}));

const db = require('../main/services/db');
const database = require('../main/database');
const contracts = require('../main/services/contracts');
const contractItems = require('../main/services/contractItems');
const shipments = require('../main/services/shipments');
const installations = require('../main/services/installations');
const outsource = require('../main/services/outsource');
const credentials = require('../main/services/credentials');
const attachments = require('../main/services/attachments');

let contractId;

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
  const c = database.run("INSERT INTO contracts (name, contract_amount) VALUES ('测试合同', 1000)");
  contractId = c.lastInsertRowid;
});

afterEach(() => {
  database.close();
});

/** 把当前合同置为归档。 */
function archiveCurrent() {
  database.run('UPDATE contracts SET status = ? WHERE id = ?', ['归档', contractId]);
}

describe('归档项目只读闸门', () => {
  test('setStatus 双向切换生效', async () => {
    const r1 = await contracts.setStatus(contractId, '归档');
    expect(r1.changes).toBe(1);
    const rows = database.query('SELECT status FROM contracts WHERE id = ?', [contractId]);
    expect(rows[0].status).toBe('归档');

    await contracts.setStatus(contractId, '进行中');
    const rows2 = database.query('SELECT status FROM contracts WHERE id = ?', [contractId]);
    expect(rows2.status).toBe('进行中');
  });

  test('归档后合同元数据不可改、不可删', async () => {
    archiveCurrent();
    await expect(contracts.updateMetadata(contractId, { name: '改名' })).rejects.toThrow('项目已归档，不可修改');
    await expect(contracts.remove(contractId)).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后清单项不可增删改', async () => {
    archiveCurrent();
    await expect(contractItems.create(contractId, {
      name: '塔吊', quantity: 1, unit_price: 100, is_supplement: 0,
    })).rejects.toThrow('项目已归档，不可修改');
    await expect(contractItems.bulkImport(contractId, [
      { name: '塔吊', quantity: 1, unit_price: 100, is_supplement: 0 },
    ])).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后发货 / 安装 / 外协不可写', async () => {
    archiveCurrent();
    await expect(shipments.create(contractId, { record_date: '2026-12-01' }, [])).rejects.toThrow('项目已归档，不可修改');
    await expect(installations.create(contractId, { record_date: '2026-12-01' }, [])).rejects.toThrow('项目已归档，不可修改');
    await expect(outsource.create(contractId, { outsourcer: '甲', order_date: '2026-12-01' }, [])).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后凭据平台不可写', async () => {
    archiveCurrent();
    await expect(credentials.createPlatform(contractId, { name: '平台' }, [])).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后附件不可挂 / 不可删', async () => {
    archiveCurrent();
    await expect(
      attachments.create('shipment', 999, 'image', 'files/a.png', 'a.png')
    ).rejects.toThrow('项目已归档，不可修改');
  });

  test('进行中的项目一切照常', async () => {
    const res = await contractItems.create(contractId, {
      name: '塔吊', quantity: 1, unit_price: 100, is_supplement: 0,
    });
    expect(res.id).toBeGreaterThan(0);
    await expect(contracts.updateMetadata(contractId, { name: '改名' })).resolves.toBeTruthy();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx jest src/__tests__/contract-archive.service.test.js`
Expected: FAIL —— `contracts.setStatus is not a function`

- [ ] **Step 3: 新建 `src/main/services/contractGuard.js`**

```js
/**
 * services/contractGuard.js — 归档项目只读闸门
 *
 * 背景：项目有「进行中」与「归档」两种状态。归档后项目内的一切写入都必须被拒，
 *      唯一放行的是「变更状态」本身（归档 ↔ 恢复）。
 *
 * 为什么落在 service 层：渲染层隐藏按钮只是体验层。本项目 8 个业务域、约 26 处
 *      写调用点，UI 漏一个入口就会往归档项目写脏数据。service 层是唯一持有
 *      写 SQL 的地方（R1），闸门放这里才是真正可靠的那一层。
 */

const { query } = require('./db');

/** 归档状态字面量。 */
const ARCHIVED = '归档';
/** 进行中状态字面量。 */
const ACTIVE = '进行中';
/** 合法状态集合（ipc 层 requireEnum 用同一份）。 */
const VALID_STATUSES = [ACTIVE, ARCHIVED];

/**
 * 判定状态值是否代表「已归档」。
 *
 * 规则：仅 '归档' 视为归档；其余（含历史遗留 '已完成'、空串、null）一律视为进行中。
 * 这样存量数据零改动，不需要 v10 迁移去归一化历史值。
 */
function isArchived(status) {
  return String(status == null ? '' : status).trim() === ARCHIVED;
}

/** 取查询结果里的第一行第一个字段，没有则返回 null。 */
function first(rows) {
  return rows && rows.length ? rows[0] : null;
}

/**
 * 断言某合同可写。归档 → 抛错。
 *
 * 合同不存在时**放行**：交由后续逻辑按「记录不存在」处理，不改变既有错误语义。
 */
async function assertContractWritable(contractId) {
  if (contractId === undefined || contractId === null) return;
  const rows = await query('SELECT status FROM contracts WHERE id = ?', [contractId]);
  const row = first(rows);
  if (!row) return;
  if (isArchived(row.status)) {
    throw new Error('项目已归档，不可修改');
  }
}

/**
 * 实体 → 其所属合同 id 的解析器。
 *
 * ⚠️ 这些表名与列名是**服务层固定字面量**，不是渲染层输入，
 *    所以不违反 R2（键名/表名不得拼进用户可控的 SQL）。
 */
const OWNER_RESOLVERS = {
  shipment: (id) => query('SELECT contract_id FROM shipments WHERE id = ?', [id]),
  installation: (id) => query('SELECT contract_id FROM installations WHERE id = ?', [id]),
  outsource_order: (id) => query('SELECT contract_id FROM outsource_orders WHERE id = ?', [id]),
  contract_item: (id) => query('SELECT contract_id FROM contract_items WHERE id = ?', [id]),
  credential_platform: (id) => query('SELECT contract_id FROM credential_platforms WHERE id = ?', [id]),
  credential_account: (id) => query(
    'SELECT cp.contract_id FROM credential_accounts ca JOIN credential_platforms cp ON ca.platform_id = cp.id WHERE ca.id = ?',
    [id]
  ),
  acceptance_upload: (id) => query('SELECT contract_id FROM acceptance_uploads WHERE id = ?', [id]),
};

/**
 * 断言某条业务记录可写（按记录反查所属合同）。
 *
 * 覆盖「update / remove 只传记录 id、不传 contractId」的接口形态。
 * 记录不存在时放行（交给后续逻辑报错）。
 */
async function assertEntityWritable(entity, id) {
  const resolver = OWNER_RESOLVERS[entity];
  if (!resolver) throw new Error(`未知的业务实体类型: ${entity}`);
  if (id === undefined || id === null) return;
  const row = first(await resolver(id));
  if (!row) return;
  await assertContractWritable(row.contract_id);
}

/**
 * 附件多态来源 → 实体类型。
 * attachments.source_type 指向发货单 / 安装单 / 外协单 / 凭据平台 / 验收上传单。
 */
const ATTACHMENT_SOURCE_ENTITIES = {
  shipment: 'shipment',
  installation: 'installation',
  outsource: 'outsource_order',
  credential_platform: 'credential_platform',
  acceptance_upload: 'acceptance_upload',
};

/** 断言某附件所属记录可写（上传 / 删除附件前调用）。 */
async function assertAttachmentWritable(sourceType, sourceId) {
  const entity = ATTACHMENT_SOURCE_ENTITIES[sourceType];
  if (!entity) return; // 未知来源类型由 attachments.create 自己报错
  await assertEntityWritable(entity, sourceId);
}

module.exports = {
  ARCHIVED,
  ACTIVE,
  VALID_STATUSES,
  isArchived,
  assertContractWritable,
  assertEntityWritable,
  assertAttachmentWritable,
};
```

- [ ] **Step 4: 改 `src/main/services/contracts.js`**

在文件顶部加：

```js
const { query, runInTransaction, transaction } = require('./db');
const { assertContractWritable, VALID_STATUSES } = require('./contractGuard');
```

新增 `setStatus`：

```js
/**
 * 变更项目状态（进行中 ↔ 归档）。
 *
 * 这是归档项目**唯一**放行的写操作：归档后项目内一切写入都被守卫拦住，
 * 但「恢复为进行中」必须能通过。
 */
async function setStatus(id, status) {
  if (!VALID_STATUSES.includes(status)) {
    throw new Error(`非法的项目状态: ${status}`);
  }
  return transaction(async () => {
    const result = await runInTransaction(
      'UPDATE contracts SET status = ? WHERE id = ?',
      [status, id]
    );
    return { changes: result.changes };
  });
}
```

给 `updateMetadata` / `remove` / `recalcAmount` 加守卫（在函数体第一行）：

```js
async function remove(id) {
  await assertContractWritable(id);
  return transaction(async () => { /* 原实现 */ });
}

async function recalcAmount(contractId) {
  await assertContractWritable(contractId);
  return transaction(async () => ({ amount: await recalcAmountInTx(contractId) }));
}

async function updateMetadata(id, fields) {
  await assertContractWritable(id);
  /* 原实现 */
}
```

并把 `setStatus` 加入 `module.exports`。

- [ ] **Step 5: 运行测试确认通过**

Run: `npx jest src/__tests__/contract-archive.service.test.js`
Expected: PASS（7 个用例）

- [ ] **Step 6: 提交**

```bash
git add src/main/services/contractGuard.js src/main/services/contracts.js src/__tests__/contract-archive.service.test.js
git commit -m "feat: 归档项目只读闸门 —— contractGuard + contracts.setStatus"
```

---

### Task 2: 其余 7 个业务域接入守卫

**Files:**
- Modify: `src/main/services/contractItems.js` `shipments.js` `installations.js` `outsource.js` `credentials.js` `acceptanceUploads.js` `attachments.js`
- Test: `src/__tests__/contract-archive.service.test.js`

**Interfaces:**
- Consumes: `contractGuard.assertContractWritable(contractId)`、`contractGuard.assertEntityWritable(entity, id)`、`contractGuard.assertAttachmentWritable(sourceType, sourceId)`（Task 1 产出）
- Produces: 各 service 写函数在归档项目上 reject `Error('项目已归档，不可修改')`。

- [ ] **Step 1: 写失败测试**（追加到 Task 1 的测试文件）

```js
  test('归档后发货记录按记录 id 写也被拒（update / remove 不带 contractId）', async () => {
    const s = database.run(
      'INSERT INTO shipments (contract_id, record_date, doc_no) VALUES (?, ?, ?)',
      [contractId, '2026-12-01', 'A']
    );
    const sid = s.lastInsertRowid;
    archiveCurrent();
    await expect(shipments.update(sid, { record_date: '2026-12-02' }, [])).rejects.toThrow('项目已归档，不可修改');
    await expect(shipments.remove(sid)).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后验收上传单不可建 / 不可删', async () => {
    const acceptanceUploads = require('../main/services/acceptanceUploads');
    archiveCurrent();
    await expect(acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-01', remark: '', recordIds: [], files: [],
    })).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后凭据账号不可删', async () => {
    const p = database.run(
      'INSERT INTO credential_platforms (contract_id, name) VALUES (?, ?)',
      [contractId, '平台']
    );
    const a = database.run(
      'INSERT INTO credential_accounts (platform_id, account, password) VALUES (?, ?, ?)',
      [p.lastInsertRowid, 'admin', 'x']
    );
    archiveCurrent();
    await expect(credentials.removeAccount(a.lastInsertRowid)).rejects.toThrow('项目已归档，不可修改');
  });
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx jest src/__tests__/contract-archive.service.test.js`
Expected: FAIL —— 部分用例未抛错

- [ ] **Step 3: 接入守卫**

对每个 service，在文件顶部加 import，并给写函数加守卫：

`contractItems.js`（7 个，全部带 contractId）：

```js
const { assertContractWritable } = require('./contractGuard');
// create / update / remove / bulkDelete / bulkMarkSupplement / reorder / bulkImport
// 每个函数体第一行：
await assertContractWritable(contractId);
```

`shipments.js`（4 个）：

```js
// create(contractId, ...) / batchImport(contractId, ...) → await assertContractWritable(contractId);
// update(shipmentId, ...) / remove(shipmentId) → await assertEntityWritable('shipment', shipmentId);
```

`installations.js`（4 个）：

```js
// create(contractId, ...) / batchImport(contractId, ...) → await assertContractWritable(contractId);
// update(recordId, ...) / remove(recordId) → await assertEntityWritable('installation', recordId);
```

`outsource.js`（3 个）：

```js
// create(contractId, ...) → await assertContractWritable(contractId);
// update(orderId, ...) / remove(orderId) → await assertEntityWritable('outsource_order', orderId);
```

`credentials.js`（5 个）：

```js
// createPlatform(contractId, ...) / bulkImport(contractId, ...) → await assertContractWritable(contractId);
// updatePlatform(platformId, ...) / removePlatform(platformId) → await assertEntityWritable('credential_platform', platformId);
// removeAccount(accountId) → await assertEntityWritable('credential_account', accountId);
```

`acceptanceUploads.js`（3 个）：

```js
// create({contractId, ...}) → await assertContractWritable(contractId);
// update({uploadId, ...}) → await assertEntityWritable('acceptance_upload', uploadId);
// remove(uploadId) → await assertEntityWritable('acceptance_upload', uploadId);
```

`attachments.js`（3 个）：

```js
// create(sourceType, sourceId, ...) → await assertAttachmentWritable(sourceType, sourceId);
// removeByPath(sourceType, sourceId, filePath) → await assertAttachmentWritable(sourceType, sourceId);
// remove(id) → 先查归属再判定：
//   const row = first(await query('SELECT source_type, source_id FROM attachments WHERE id = ?', [id]));
//   if (row) await assertAttachmentWritable(row.source_type, row.source_id);
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npx jest src/__tests__/contract-archive.service.test.js`
Expected: PASS（10 个用例）

- [ ] **Step 5: 跑全量回归**

Run: `npm test`
Expected: 全绿（既有 733 用例 + 新增用例）。若既有 service 单测因守卫新增的 SELECT 而失败，调整 mock 的 `db.query` 返回值即可，**不得**削弱断言。

- [ ] **Step 6: 提交**

```bash
git add src/main/services/ src/__tests__/contract-archive.service.test.js
git commit -m "feat: 7 个业务域 service 接入归档只读闸门"
```

---

### Task 3: IPC 通道 + preload

**Files:**
- Modify: `src/main/ipc/contracts.js` `src/main/preload.js` `jest-setup.js`
- Test: `src/__tests__/ipc-handlers-registry.test.js`（改）+ `src/__tests__/ipc-handlers.test.js`（改）

**Interfaces:**
- Consumes: `contracts.setStatus(id, status)`（Task 1）、`validate.requireEnum`（既有）
- Produces: IPC channel `contract:setStatus`；`window.api.contract.setStatus(opts)`

- [ ] **Step 1: 写失败测试**

在 `src/__tests__/ipc-handlers-registry.test.js` 的 channel 清单里加 `'contract:setStatus'`，并把期望的 channel 总数从 50 改成 51。

在 `src/__tests__/ipc-handlers.test.js` 增加：

```js
  test('contract:setStatus 接受合法状态', async () => {
    const handler = registered.get('contract:setStatus');
    await expect(handler({}, { id: 1, status: '归档' })).resolves.toBeTruthy();
  });

  test('contract:setStatus 拒绝非法状态', async () => {
    const handler = registered.get('contract:setStatus');
    await expect(handler({}, { id: 1, status: '作废' })).rejects.toThrow();
  });

  test('contract:setStatus 拒绝非整数 id', async () => {
    const handler = registered.get('contract:setStatus');
    await expect(handler({}, { id: 'abc', status: '归档' })).rejects.toThrow();
  });
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx jest src/__tests__/ipc-handlers-registry.test.js src/__tests__/ipc-handlers.test.js`
Expected: FAIL —— channel 未注册

- [ ] **Step 3: 注册 handler**

`src/main/ipc/contracts.js`：

```js
  ipcMain.handle('contract:setStatus', (_event, { id, status }) => {
    requireInt(id, 'id');
    const s = requireEnum(status, 'status', contractService.VALID_STATUSES);
    return contractService.setStatus(id, s);
  });
```

并在 `src/main/services/contracts.js` 的 `module.exports` 里补 `VALID_STATUSES`（从 contractGuard 转发）。

`src/main/preload.js`：

```js
  contract: {
    list: () => ipcRenderer.invoke('contract:list'),
    create: (opts) => ipcRenderer.invoke('contract:create', opts),
    remove: (opts) => ipcRenderer.invoke('contract:remove', opts),
    recalcAmount: (opts) => ipcRenderer.invoke('contract:recalcAmount', opts),
    update: (opts) => ipcRenderer.invoke('contract:update', opts),
    setStatus: (opts) => ipcRenderer.invoke('contract:setStatus', opts),
  },
```

`jest-setup.js`：`WRITE_API_IMPLS` 加

```js
  'contract.setStatus': (o) => contracts.setStatus(o.id, o.status),
```

`WRITE_API_DEFAULTS` 加 `'contract.setStatus': { changes: 1 },`

- [ ] **Step 4: 运行测试确认通过**

Run: `npx jest src/__tests__/ipc-handlers-registry.test.js src/__tests__/ipc-handlers.test.js`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/main/ipc/contracts.js src/main/preload.js src/main/services/contracts.js jest-setup.js src/__tests__/
git commit -m "feat: contract:setStatus IPC 通道 + preload 暴露"
```

---

### Task 4: 合同上下文 + 切换栏

**Files:**
- Modify: `renderer/context/ContractContext.jsx` `renderer/components/ContractSwitcher.jsx`
- Test: `src/__tests__/contract-switcher-archive.test.jsx`（新建）

**Interfaces:**
- Consumes: `window.api.contract.list()`（既有）、`window.api.contract.setStatus`（Task 3）
- Produces: `useContractScope()` 额外返回 `activeContracts`（非归档合同数组）与 `archivedContracts`

- [ ] **Step 1: 写失败测试**

新建 `src/__tests__/contract-switcher-archive.test.jsx`：

```jsx
/**
 * 归档项目在顶栏切换栏里的呈现
 */
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppShell from '../../renderer/components/AppShell';

const CONTRACTS = [
  { id: 1, name: '进行中项目', status: '进行中' },
  { id: 2, name: '归档项目', status: '归档' },
];

function setup() {
  window.api.db.query.mockReset();
  window.api.contract.list.mockReset();
  window.api.contract.list.mockResolvedValue(CONTRACTS);
}

function renderApp(initialEntries = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AppShell>
        <div>页面</div>
      </AppShell>
    </MemoryRouter>
  );
}

describe('切换栏 · 归档项目', () => {
  beforeEach(setup);

  test('归档项目不出现在下拉选项里', async () => {
    renderApp();
    const select = await screen.findByRole('combobox');
    const options = within(select).getAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(['进行中项目']);
  });

  test('全部项目都归档时显示「暂无进行中项目」', async () => {
    window.api.contract.list.mockResolvedValue([{ id: 2, name: '归档项目', status: '归档' }]);
    renderApp();
    expect(await screen.findByText('暂无进行中项目')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx jest src/__tests__/contract-switcher-archive.test.jsx`
Expected: FAIL —— 归档项目仍在下拉里

- [ ] **Step 3: 改 `ContractContext.jsx`**

在 `useContractScopeCore` 里加派生：

```js
  // 进行中 / 已归档拆分：切换栏只列进行中；项目管理页列全部
  const activeContracts = useMemo(
    () => contracts.filter(c => c.status !== '归档'),
    [contracts]
  );
  const archivedContracts = useMemo(
    () => contracts.filter(c => c.status === '归档'),
    [contracts]
  );
```

把「列表就绪后当前选中无效 → 落到列表第一个」的逻辑改成**优先落到第一个进行中项目**：

```js
  useEffect(() => {
    if (!enabled || contracts.length === 0) return;
    setSelectedIdState(prev => {
      if (prev !== null && contracts.some(c => c.id === prev)) return prev;
      const active = contracts.find(c => c.status !== '归档');
      return (active || contracts[0]).id;
    });
  }, [contracts, enabled]);
```

并在返回值里补 `activeContracts`、`archivedContracts`（同时加进 `useMemo` 依赖）。

- [ ] **Step 4: 改 `ContractSwitcher.jsx`**

```jsx
export default function ContractSwitcher() {
  const { activeContracts, archivedContracts, selectedId, setSelectedId, loading, error } = useContractScope();

  // 当前选中的是归档项目 → 用灰色不可选项承接（看得到在翻哪个，但选不了）
  const selectedArchived = archivedContracts.find(c => c.id === selectedId);

  if (activeContracts.length === 0 && !selectedArchived) {
    return (
      <span className="switcher-empty">
        {error ? '项目加载失败' : (loading ? '加载中…' : '暂无进行中项目')}
      </span>
    );
  }

  return (
    <div className="switcher">
      <label className="switcher-label" htmlFor="contract-switcher">项目名称</label>
      <select
        id="contract-switcher"
        className="switcher-select"
        value={selectedId || ''}
        onChange={e => setSelectedId(e.target.value)}
      >
        {selectedArchived && (
          <option value={selectedArchived.id} disabled>
            {selectedArchived.name}（已归档）
          </option>
        )}
        {activeContracts.map(c => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select>
    </div>
  );
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `npx jest src/__tests__/contract-switcher-archive.test.jsx`
Expected: PASS

- [ ] **Step 6: 跑回归**

Run: `npm test`
Expected: 全绿。`scenario-1.1`（断言全应用无 combobox）与 `scenario-6.4`（断言 combobox 数量为 2）必须仍然通过。

- [ ] **Step 7: 提交**

```bash
git add renderer/context/ContractContext.jsx renderer/components/ContractSwitcher.jsx src/__tests__/contract-switcher-archive.test.jsx
git commit -m "feat: 切换栏只列进行中项目 + 归档项灰字不可选"
```

---

### Task 5: 项目管理页（状态筛选 + 归档/恢复）

**Files:**
- Create: `renderer/components/ContractStatusModal.jsx`
- Modify: `renderer/pages/ContractsPage.jsx`
- Test: `src/__tests__/contracts-page.test.jsx`（追加）

**Interfaces:**
- Consumes: `window.api.contract.setStatus({ id, status })`（Task 3）、`useContractScope()` 的 `reloadContracts`
- Produces: `ContractStatusModal({ contract, mode: 'archive' | 'restore', onClose, onDone })`

- [ ] **Step 1: 写失败测试**

在 `src/__tests__/contracts-page.test.jsx` 追加：

```jsx
  test('归档行只剩「恢复」，进行中行有「归档」', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('阳光花园项目')).toBeInTheDocument();
    });
    const archivedRow = table().getByText('阳光花园项目').closest('tr');
    expect(within(archivedRow).getByText('恢复')).toBeInTheDocument();
    expect(within(archivedRow).queryByText('编辑')).toBeNull();
    expect(within(archivedRow).queryByText('删除')).toBeNull();

    const activeRow = table().getByText('先锋监理项目').closest('tr');
    expect(within(activeRow).getByText('归档')).toBeInTheDocument();
  });

  test('点「归档」调用 contract.setStatus 并刷新列表', async () => {
    window.api.contract.setStatus.mockClear();
    renderPage();
    await waitFor(() => {
      expect(table().getByText('先锋监理项目')).toBeInTheDocument();
    });
    fireEvent.click(within(table().getByText('先锋监理项目').closest('tr')).getByText('归档'));
    fireEvent.click(screen.getByText('确认归档'));
    await waitFor(() => {
      expect(window.api.contract.setStatus).toHaveBeenCalledWith({ id: 1, status: '归档' });
    });
  });
```

> 弹窗内确认按钮文案固定为「确认归档」/「确认恢复」。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx jest src/__tests__/contracts-page.test.jsx`
Expected: FAIL —— 没有「归档」按钮

- [ ] **Step 3: 新建 `renderer/components/ContractStatusModal.jsx`**

```jsx
import React from 'react';

/**
 * ContractStatusModal — 归档 / 恢复确认弹窗
 *
 * 弹窗关闭规则（CLAUDE.md）：只有头部 ✕ 一个关闭入口，
 * .modal-overlay 不挂 onClick，点蒙版不关闭。
 */
export default function ContractStatusModal({ contract, mode = 'archive', onClose, onDone }) {
  const isArchive = mode === 'archive';
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);

  const target = isArchive ? '归档' : '进行中';

  const handleConfirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await window.api.contract.setStatus({ id: contract.id, status: target });
      onDone(contract);
    } catch (e) {
      setError(e.message || '状态变更失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content modal-md" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>{isArchive ? '归档项目' : '恢复项目'}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <p>
            {isArchive
              ? `确认将项目「${contract.name}」置为归档？归档后该项目不再出现在右上角切换栏，且项目内不能新增、修改、删除数据，只能查看与导出。`
              : `确认将项目「${contract.name}」恢复为进行中？恢复后可继续编辑项目数据。`}
          </p>
          {error && <p className="card-error-text">{error}</p>}
        </div>
        <div className="form-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn btn-primary" onClick={handleConfirm} disabled={busy}>
            {isArchive ? '确认归档' : '确认恢复'}
          </button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: 改 `ContractsPage.jsx`**

加状态筛选 + 归档/恢复：

```jsx
import ContractStatusModal from '../components/ContractStatusModal';

const STATUS_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'active', label: '进行中' },
  { key: 'archived', label: '归档' },
];
```

state：`const [statusFilter, setStatusFilter] = useState('all');`
`const [statusTarget, setStatusTarget] = useState(null);`（`{contract, mode}`）

筛选：

```jsx
  const filtered = contracts.filter(c => {
    if (statusFilter === 'active') return c.status !== '归档';
    if (statusFilter === 'archived') return c.status === '归档';
    return true;
  });
```

工具条（筛选控件放 `toolbar-right`，「新建项目」仍是唯一 `btn-primary`）：

```jsx
        <div className="toolbar">
          <div className="toolbar-left">
            <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>新建项目</button>
          </div>
          <div className="toolbar-right">
            <div className="segmented" role="group" aria-label="状态筛选">
              {STATUS_FILTERS.map(f => (
                <button
                  key={f.key}
                  type="button"
                  className={`segmented-item${statusFilter === f.key ? ' active' : ''}`}
                  aria-pressed={statusFilter === f.key}
                  onClick={() => setStatusFilter(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>
```

行内操作（`isArchived` 判断）：

```jsx
                  <td>
                    <div className="row-actions" onClick={e => e.stopPropagation()}>
                      {isArchived ? (
                        <button className="btn btn-sm" onClick={() => setStatusTarget({ contract: c, mode: 'restore' })}>恢复</button>
                      ) : (
                        <>
                          <button className="btn btn-sm" onClick={() => setEditingContract(c)}>编辑</button>
                          <button className="btn btn-sm" onClick={() => setStatusTarget({ contract: c, mode: 'archive' })}>归档</button>
                          <button className="btn btn-sm btn-danger" onClick={() => setDeletingContract(c)}>删除</button>
                        </>
                      )}
                    </div>
                  </td>
```

归档行整行置灰：`<tr className={isArchived ? 'row-archived' : undefined} ...>`

弹窗挂载：

```jsx
      {statusTarget && (
        <ContractStatusModal
          contract={statusTarget.contract}
          mode={statusTarget.mode}
          onClose={() => setStatusTarget(null)}
          onDone={async () => {
            setStatusTarget(null);
            await reloadContracts();
          }}
        />
      )}
```

- [ ] **Step 5: 加样式 `renderer/styles/global.css`**

在 `:root` 令牌区（`--color-warning-text` 附近）补一个缺省令牌：

```css
  --color-warning-border: #fde68a;      /* 黄底描边 */
```

并在文件末尾加：

```css
/* 归档项目：整行置灰，只读 */
.row-archived td { color: var(--color-text-muted); background: var(--color-surface-muted); }
.row-archived td .cell-strong { color: var(--color-text-muted); }

/* 状态筛选分段控件 */
.segmented { display: inline-flex; border: 1px solid var(--color-border); border-radius: var(--radius-md); overflow: hidden; }
.segmented-item { padding: 6px 14px; border: 0; background: var(--color-surface); color: var(--color-text-muted); cursor: pointer; font-size: 13px; }
.segmented-item + .segmented-item { border-left: 1px solid var(--color-border); }
.segmented-item.active { background: var(--color-primary); color: #ffffff; }
.segmented-item:focus-visible { outline: 2px solid var(--color-ring); outline-offset: -2px; }
```

> 已核实的现有令牌：`--color-primary` `--color-surface` `--color-surface-muted` `--color-text-muted`
> `--color-border` `--color-radius-md`→实为 `--radius-md` `--color-ring` `--color-warning-soft`
> `--color-warning-text`。**不要**新造重复令牌。

- [ ] **Step 6: 运行测试确认通过**

Run: `npx jest src/__tests__/contracts-page.test.jsx`
Expected: PASS

- [ ] **Step 7: 提交**

```bash
git add renderer/components/ContractStatusModal.jsx renderer/pages/ContractsPage.jsx renderer/styles/global.css src/__tests__/contracts-page.test.jsx
git commit -m "feat: 项目管理页支持状态筛选与归档/恢复"
```

---

### Task 6: 合同详情页只读横幅 + readOnly 下传

**Files:**
- Modify: `renderer/pages/ContractDetail.jsx` `renderer/styles/global.css`
- Test: `src/__tests__/contract-detail-archive.test.jsx`（新建）

**Interfaces:**
- Consumes: `contract.status`（详情页已有 `SELECT * FROM contracts WHERE id = ?`）
- Produces: `readOnly` 布尔量下传给 `ShipmentsTab` / `InstallationsTab` / `OutsourceTab` / `CredentialsTab` / `AcceptanceWorkbench`

- [ ] **Step 1: 写失败测试**

新建 `src/__tests__/contract-detail-archive.test.jsx`：渲染 `ContractDetail`（contractId=1），`db.query` 对 `SELECT * FROM contracts` 返回 `{ id: 1, name: '归档项目', status: '归档', contract_amount: 0 }`，断言：

```jsx
expect(await screen.findByText('该项目已归档，仅可查看与导出数据')).toBeInTheDocument();
```

并断言页内不出现「新增清单项」按钮。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx jest src/__tests__/contract-detail-archive.test.jsx`
Expected: FAIL —— 没有只读提示

- [ ] **Step 3: 改 `ContractDetail.jsx`**

```jsx
  const isArchived = contract?.status === '归档';
  const readOnly = !!isArchived;
```

在页面最上方（有 `contract` 之后）渲染提示条：

```jsx
      {readOnly && (
        <div className="readonly-banner" role="status">
          该项目已归档，仅可查看与导出数据。新增、修改、删除操作已停用。
        </div>
      )}
```

把 `readOnly` 传给子组件：

```jsx
      {activeTab === 'items' && renderItemsTab()}
      {activeTab === 'shipments' && (
        <ShipmentsTab contractId={contractId} items={items} onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'installations' && (
        <InstallationsTab contractId={contractId} items={items} onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'outsource' && (
        <OutsourceTab contractId={contractId} onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'credentials' && (
        <CredentialsTab contractId={contractId} onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'shipment-accept' && (
        <AcceptanceWorkbench contractId={contractId} sourceType="shipment" onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'installation-accept' && (
        <AcceptanceWorkbench contractId={contractId} sourceType="installation" onDataChange={loadData} readOnly={readOnly} />
      )}
      {activeTab === 'outsource-accept' && (
        <AcceptanceWorkbench contractId={contractId} sourceType="outsource" onDataChange={loadData} readOnly={readOnly} />
      )}
```

合同清单 Tab 内的写入口也要收起（`renderItemsTab`）：

```jsx
          <div className="toolbar">
            <div className="toolbar-left">
              {!readOnly && (
                <>
                  <button className="btn btn-primary" onClick={() => openNewItemModal(MARKER.REGULAR)}>新增清单项</button>
                  {items.some(i => i.is_supplement === MARKER.OUTSIDE_CONTRACT) && (
                    <button className="btn" onClick={() => { setBatchMarkerSelected({}); setShowBatchMarkerModal(true); }}>批量更改标记</button>
                  )}
                  <button className="btn" onClick={handleImportItems}>导入Excel</button>
                </>
              )}
              <button className="btn" onClick={handleExportItems}>导出Excel</button>
              {!readOnly && selectedCount > 0 && (
                <button className="btn btn-danger" onClick={() => setShowBatchDeleteModal(true)}>
                  批量删除 ({selectedCount})
                </button>
              )}
            </div>
          </div>
```

行内「编辑 / 删除」按钮与行内复选框同样受 `readOnly` 控制（`disabled` + 不渲染）。

- [ ] **Step 4: 加样式**

```css
/* 归档项目只读提示条 */
.readonly-banner {
  margin-bottom: 16px;
  padding: 10px 14px;
  border: 1px solid var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border-radius: var(--radius-md);
  font-size: 13px;
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `npx jest src/__tests__/contract-detail-archive.test.jsx`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add renderer/pages/ContractDetail.jsx renderer/styles/global.css src/__tests__/contract-detail-archive.test.jsx
git commit -m "feat: 合同详情页归档只读提示条 + readOnly 下传"
```

---

### Task 7: 各 Tab 与验收工作台只读降级

**Files:**
- Modify: `renderer/components/ShipmentsTab.jsx` `InstallationsTab.jsx` `OutsourceTab.jsx` `CredentialsTab.jsx` `AcceptanceWorkbench.jsx` `ShipmentDetailModal.jsx` `InstallationDetailModal.jsx` `OutsourceDetailModal.jsx` `AcceptanceUploadModal.jsx`
- Test: `src/__tests__/contract-detail-archive.test.jsx`（追加用例）

**Interfaces:**
- Consumes: `readOnly` prop（Task 6 下传）
- Produces: 各组件在 `readOnly` 为 true 时不渲染任何写入口

- [ ] **Step 1: 写失败测试**

在 Task 6 的测试文件追加（归档项目、分别切到发货 Tab 与发货验收上传 Tab）：

```jsx
  test('归档项目下发货 Tab 没有写入口', async () => {
    renderArchivedDetail('?tab=shipments');
    await screen.findByText('该项目已归档，仅可查看与导出数据');
    expect(screen.queryByText('记录发货')).toBeNull();
    expect(screen.queryByText('📤 从Excel导入')).toBeNull();
  });

  test('归档项目下验收工作台没有写入口', async () => {
    renderArchivedDetail('?tab=shipment-accept');
    await screen.findByText('该项目已归档，仅可查看与导出数据');
    expect(screen.queryByText('📋 新建验收上传单')).toBeNull();
  });
```

> `renderArchivedDetail(tab)` 是 Task 6 测试文件里的辅助函数：用 `MemoryRouter initialEntries={['/contract/1' + tab]}`
> 渲染 `ContractDetail`，并让 `window.api.db.query` 对 `SELECT * FROM contracts` 返回 `{ id: 1, name: '归档项目', status: '归档', contract_amount: 0 }`，
> 对 `acceptance_uploads` / `shipments` 等表返回空数组。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx jest src/__tests__/contract-detail-archive.test.jsx`
Expected: FAIL —— 写按钮仍在

- [ ] **Step 3: 逐组件降级**

统一模式：组件签名加 `readOnly = false`，写入口条件渲染。**保留全部导出与查看**。

`ShipmentsTab.jsx`：
- 签名 `export default function ShipmentsTab({ contractId, items, onDataChange, readOnly = false })`
- 「记录发货」两处（`ShipmentsTab.jsx:527` 有数据分支、`:544` 空状态分支）：`{!readOnly && <button ...>记录发货</button>}`
- 「📤 从Excel导入」两处（`:531`、`:548`）：`{!readOnly && ...}`
- 保留：「📥 下载模板」「📋 导出到货确认单」「📋 请购单」「查看」

`InstallationsTab.jsx`：
- 签名加 `readOnly = false`
- 「记录安装」两处（`:607`、`:624`）：`{!readOnly && ...}`
- 「📤 从Excel导入」两处（`:611`、`:628`）：`{!readOnly && ...}`
- 保留：「📥 下载模板」「📋 导出项目验收单」「生成验收单」

`OutsourceTab.jsx`：
- 签名加 `readOnly = false`
- 「记录外协」两处（`:441`、`:454`）：`{!readOnly && ...}`
- 「从Excel导入」（`:562`）：`{!readOnly && ...}`
- 保留：「下载模板」「导出明细表」「导出Excel」

`CredentialsTab.jsx`：
- 签名加 `readOnly = false`
- 「新增平台」三处（`:526` 工具条、`:533` 空状态、`:568` 列表头）：`{!readOnly && ...}`
- 平台行内「编辑」「删除」、账号行内「删除」：`{!readOnly && ...}`
- 保留：「导出Excel」

`AcceptanceWorkbench.jsx`：
- 签名加 `readOnly = false`
- 「📋 新建验收上传单」（`:89`）：`{!readOnly && ...}`
- 行内「编辑」（`:135`）「删除」（`:136`）：`{!readOnly && ...}`
- 保留：「查看附件」（`:134`）
- 空状态文案「还没有上传单，点击「新建验收上传单」开始」（`:101`）：归档时改为「还没有上传单」

`ShipmentDetailModal.jsx` / `InstallationDetailModal.jsx` / `OutsourceDetailModal.jsx`：
- 各加 `readOnly = false` prop
- 「拖拽图片到此处或点击上传」`.drop-zone`：归档时不渲染（整块隐藏）
- 「编辑」「删除发货记录 / 删除安装记录 / 删除外协记录」：`{!readOnly && ...}`
- 保留：图片查看、导出

`AcceptanceUploadModal.jsx`：
- 加 `readOnly = false` prop
- 拖拽区（`:221` `.drop-zone`）与「🔗 选择记录」（`:158`）：归档时不渲染
- 「确定」（`:250`）：归档时不渲染（弹窗变纯查看）

- [ ] **Step 4: 运行测试确认通过**

Run: `npx jest src/__tests__/contract-detail-archive.test.jsx src/__tests__/ShipmentsTab.test.jsx src/__tests__/InstallationsTab.test.jsx src/__tests__/OutsourceTab.test.jsx src/__tests__/acceptance-workbench.test.jsx`
Expected: PASS（既有用例不受影响 —— 新增 prop 有默认值）

- [ ] **Step 5: 提交**

```bash
git add renderer/components/
git commit -m "feat: 归档项目各 Tab 与验收工作台降级为只读"
```

---

### Task 8: Dashboard 默认选中

**Files:**
- Modify: `renderer/pages/Dashboard.jsx`
- Test: `src/__tests__/Dashboard.test.jsx`（追加）

- [ ] **Step 1: 写失败测试**

归档项目排在前、进行中项目排在后时，Dashboard 默认显示进行中项目。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx jest src/__tests__/Dashboard.test.jsx`
Expected: FAIL

- [ ] **Step 3: 改 `Dashboard.jsx`**

```jsx
      let cid = urlContractId;
      if (!cid || !contractsData.some(c => c.id === cid)) {
        const active = contractsData.find(c => c.status !== '归档');
        cid = (active || contractsData[0])?.id ?? null;
      }
      setSelectedIdState(cid);
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npx jest src/__tests__/Dashboard.test.jsx`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add renderer/pages/Dashboard.jsx src/__tests__/Dashboard.test.jsx
git commit -m "feat: Dashboard 默认选中进行中项目"
```

---

### Task 9: 文档同步 + 全量回归 + 真实验收

**Files:**
- Modify: `docs/api-reference.md` `CLAUDE.md` `docs/architecture.md`

- [ ] **Step 1: 更新 `docs/api-reference.md`**

在 channel 表加一行：

```
| `contract:setStatus` | `{ id: int, status: '进行中' \| '归档' }` | 变更项目状态 | `{ changes }` |
```

并把「50 个 channel」改成 51。

- [ ] **Step 2: 更新 `CLAUDE.md`**

在「业务不变量」段加：

```markdown
- **归档项目只读**：`contracts.status = '归档'` 的项目，一切写入被 `src/main/services/contractGuard.js` 拒绝
  （渲染层隐藏入口只是体验层，闸门在 service 层）。唯一放行的是 `contract.setStatus`（归档 ↔ 恢复）。
  归档判定：**仅 `'归档'` 视为归档**，其余取值一律视为进行中（存量数据零改动，`db_version` 保持 9）。
  顶栏切换栏只列进行中项目；查看归档项目时切换栏用灰色「XXX（已归档）」不可选项承接。
```

并把「仍未实现的空白项」里的「合同状态切换（B7，UI 完全缺失）」删掉。

- [ ] **Step 3: 更新 `docs/architecture.md`**

补「归档项目只读闸门」小节，说明 `contractGuard` 的职责与接入点。

- [ ] **Step 4: 全量回归**

Run: `npm test`
Expected: 全绿。记录套件数与用例数。

- [ ] **Step 5: 构建 + 真实验收**

Run: `npm run build`
Expected: 编译通过。

启动 App，手工验收：
1. 项目管理页出现「归档」按钮与状态筛选
2. 归档后该行置灰、只剩「恢复」，编辑/删除消失
3. 右上角切换栏里该归档项目消失
4. 归档项目详情页出现只读提示条，无任何写按钮，导出仍可用
5. 点「恢复」后一切恢复正常

- [ ] **Step 6: 提交**

```bash
git add docs/ CLAUDE.md
git commit -m "docs: 归档状态功能文档同步"
```

---

## 合并回主线

- [ ] **Step 1: 确认工作树分支干净**

```bash
git status
git log --oneline main..HEAD
```

- [ ] **Step 2: 主线仓库合并**

在 `D:\Desktop\智慧工地项目管理小工具`：

```bash
git checkout main
git merge --ff-only feat/auto-20261208-7af4f443
git checkout feat/word-labels-and-dynamic-page-footer
```

- [ ] **Step 3: 验证**

```bash
git log --oneline -3
git branch -vv
```

**不推送远端**（除非用户明确要求）。
