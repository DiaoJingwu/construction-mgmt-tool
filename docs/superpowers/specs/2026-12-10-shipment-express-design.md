# 发货记录 · 快递单号回填与物流查询（设计文档）

> 状态：**已实施**（2026-12-10）。原型见 `docs/prototypes/shipment-express-prototype.html`，
> 真机验收截图见 `docs/screenshots/express-0*.png`（真实 Electron App 采集）。
> 实现与本文档的两处偏差见文末「§14 实施记录」。
> 日期：2026-12-10
> 范围：发货记录模块（ShipmentsTab）新增「快递单号」；合同元数据新增「联系电话」

---

## 1. 背景与目标

在**发货记录模块**里能够**回填快递单号**，并能**快速查询快递单号的快递情况**。

关键业务事实（用户明确指出）：**一个快递单号可能对应多个货物**（一箱装多台设备）。
因此数据模型必须支持 **运单 → 明细行 的一对多**，且一个明细行也可拆到多个运单。

目标：
1. 发货记录里能录快递单号，录的时候顺手勾选这一单号装了哪些货。
2. 点一下能查快递轨迹 —— 但**不接 API**，走系统浏览器打开快递公司查询页。
3. 查快递要用的**手机号后四位**来自**项目基础信息**里填写的联系电话。

## 2. 已确认的口径（用户决策）

| # | 议题 | 结论 |
|---|---|---|
| Q1 | 「返货快递单号」语义 | **不是退货单**，是在发货单里**回填快递单号**；一个单号对应多条货物明细 |
| Q2 | 轨迹查询渠道 | **不接 API**，点击后用系统浏览器打开快递公司查询页 |
| Q3 | 手机号后四位来源 | **合同元数据新增「联系电话」字段**，取其后四位 |
| Q4 | 单号与货物的挂接粒度 | **关联到发货明细行**；一个明细行可挂多个单号 |

## 3. 现状盘点（代码事实）

| 事实 | 证据 |
|---|---|
| 发货主表 `shipments` + 明细表 `shipment_items`（明细行 = 一次发货中的某个清单项 + 数量） | `src/main/init.sql:36-54` |
| **编辑发货单时明细行会被删掉重建**（DELETE + 重新 INSERT）→ **`shipment_items.id` 每次编辑都会变** | `src/main/services/shipments.js:50-70` |
| 删除发货单时明细经 FK 级联删除 | `src/main/services/shipments.js:77-85` |
| `contracts` 表**没有手机号列**（只有 `contact_person` 收货联系人姓名） | `src/main/init.sql:6-19` |
| 合同元数据字段白名单在 service 层；不改这里，`contract:update` 会被 R2 键名校验拒绝 | `src/main/services/contracts.js:26-35`、`src/main/ipc/contracts.js:74` |
| `shell:openExternal` 只允许 http/https | `src/main/ipc/files.js:64-77,189-193` |
| 归档只读闸门在 service 层，靠 `OWNER_RESOLVERS` 反查所属合同 | `src/main/services/contractGuard.js:60-71` |
| IPC 渠道清单与**总数被测试钉死**（现 53 个） | `src/__tests__/ipc-handlers-registry.test.js:33-62,79` |
| 迁移当前版本 **9**；5 个迁移测试文件把最终版本断言为 9 | `src/main/database.js:65`、`database.migration-v3/v4/v7/v8/v9.test.js` |
| 渲染层可做只读 SELECT（75 处），写必须走具名业务 API | `CLAUDE.md` 分层约定 |
| 合同详情页内不出现原生 `<select>`（用 chip / 按钮组替代） | `src/__tests__/contract-detail-tab-url.test.jsx:105-109` |
| 弹窗只能 ✕ 关闭，点蒙版不关 | `CLAUDE.md` UI 约定 |

### 3.1 已实测的快递查询页行为（本次联网核实）

- `https://www.kuaidi100.com/chaxun?nu=SF1234567890123&phone=8888` → 跳转 `/all/sf.shtml?mscomnu=SF1234567890123`（顺丰页，**单号已带入**）
- 换成中通号 `73171992731469` → 跳转 `/all/zt.shtml?mscomnu=73171992731469`（中通页，单号已带入）
- `/all/zto.shtml` 返回 **404**（中通 slug 是 `zt`）→ **不维护 per-carrier 页面字典**，统一走 `chaxun` 自动识别，避免维护一堆易失效的 URL
- `phone` 参数在跳转后的 URL 里**没有保留** → 手机号后四位在目标页不一定自动填充

## 4. 数据模型

### 4.1 新增表

```sql
-- 运单（一个快递单号 = 一行）
CREATE TABLE IF NOT EXISTS shipment_express (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  express_no TEXT NOT NULL,                    -- 快递单号
  carrier TEXT,                                -- 快递公司（展示用，可空）
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shipment_express_uniq ON shipment_express(shipment_id, express_no);
CREATE INDEX IF NOT EXISTS idx_shipment_express_contract ON shipment_express(contract_id);

-- 运单 ↔ 货物明细行（多对多）
CREATE TABLE IF NOT EXISTS shipment_express_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  express_id INTEGER NOT NULL REFERENCES shipment_express(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES contract_items(id) ON DELETE CASCADE,
  quantity REAL NOT NULL DEFAULT 0,            -- 该单号下这行货的数量
  UNIQUE(express_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_shipment_express_items_item ON shipment_express_items(item_id);
```

### 4.2 关键设计决策：为什么关联 contract_items.id 而不是 shipment_items.id

**编辑一次发货单，`shipment_items.id` 全变**（删旧建新）。若关联表外键指向 `shipment_items.id`，
用户改一次发货单，所有运单关联就会全部悬空。

因此关联表指向 **`contract_items.id`**（清单项，稳定不变），并结合 `express.shipment_id` 定位：

- 一次发货里同一清单项只有一行（选择器按 `item_id` 建 map，天然去重）→ `(express_id, item_id)` 唯一成立
- 关联**不会**被发货单编辑打断；删除清单项 / 发货单 / 合同均靠 FK 级联清理

**已知取舍**：发货单数量事后被改小时，早先记录的运单数量可能大于新的发货量 → 保存时校验拦截（§5.2），
读时界面提示，不做自动改写。

### 4.3 合同新增列

```sql
ALTER TABLE contracts ADD COLUMN contact_phone TEXT;   -- 联系电话（取后四位用于查快递）
```

### 4.4 迁移（v10）

- `src/main/init.sql`：**必须同步**（新库只跑 init.sql、不跑迁移）→ 加 `contact_phone` 列 + 两张新表 + 索引
- `src/main/database.js` 的 `runMigrations()`：新增 `if (currentVersion < 10) { ... }`，写 `INSERT INTO db_version (version) VALUES (10)`
- 5 个迁移测试文件的 `toBe(9)` 断言改为 `toBe(10)`
- 归档只读功能当初刻意保持 db_version = 9；本次因新增表/列推进到 **10**，`CLAUDE.md` 与 `docs/architecture.md` 的版本号与表数需同步（14 → 16 张表）

## 5. 业务规则与校验

### 5.1 单号合并
同一发货单内重复录入**同一个单号** → **合并**（不新增行），把新勾选的货物行并入已有运单。

### 5.2 数量校验

- 单个运单下某行的数量 ≤ 该行本次发货量
- 同一行的所有运单数量之和 ≤ 该行本次发货量
- 超限 → 主进程抛错，渲染层提示（不静默截断）

### 5.3 归档只读
归档项目的发货记录**只读**：隐藏「添加运单 / 编辑 / 删除」入口；service 层
`assertContractWritable(contractId)` + `assertEntityWritable('shipment_express', id)` 双保险
（`OWNER_RESOLVERS` 新增 `shipment_express` 解析器）。
「查物流」是**只读动作**，归档项目**保留**可用。

### 5.4 与现有不变量的关系

- **不影响**发货量累计（超量只标红不阻止）、**不影响**发货产值 90% 报警、**不影响**安装量 ≤ 发货量、**不影响**验收上传单的确认状态
- 运单数量**只是把既有发货量再切分**，不产生新的发货量

## 6. 分层落点

| 层 | 文件 | 内容 |
|---|---|---|
| 业务层（新） | `src/main/services/express.js` | 唯一持有写 SQL 的地方：list / create / update / remove / resolveTracking |
| 路由层（新） | `src/main/ipc/express.js` | 4 个 channel + R2 入参校验 |
| 预加载 | `src/main/preload.js` | 新增 `window.api.express.{create,update,remove,openTracking}` |
| 接缝 | — | 复用 `services/db.js`（生产转真库 / 测试注入替身），**不** jest.mock database |
| 守卫 | `src/main/services/contractGuard.js` | `OWNER_RESOLVERS` 增加 `shipment_express` |
| 合同 | `src/main/services/contracts.js` | `CONTRACT_METADATA_FIELDS` 增加 `contact_phone` |
| 渲染层 | `ShipmentsTab.jsx`、`ShipmentDetailModal.jsx`、新 `ShipmentExpressModal.jsx`、`ContractMetadataModal.jsx` | 只发具名 API + 只读 SELECT |
| 样式 | `renderer/styles/global.css` | `.express-*` 系列类，走既有设计令牌（不写裸 hex） |

### 6.1 新增 IPC channel（4 个，总数 53 → 57）

| channel | 入参校验（R2） | 说明 |
|---|---|---|
| `express:create` | contractId(int)、shipmentId(int)、expressNo(string≤64)、carrier(string≤20 可空)、items(array≤200，每项 item_id:int / quantity:number≥0) | 同单号已存在 → 合并 |
| `express:update` | id(int) + 同上可选字段 | |
| `express:remove` | id(int) | 级联删关联行 |
| `express:openTracking` | id(int) | 主进程查库 → 构造 URL → 复制后四位到剪贴板 → shell.openExternal |

**读取**走 `window.api.db.query` 的只读 SELECT（与项目现有 75 处一致），**不新增读 channel**。
**注意**：URL 必须在主进程构造（渲染层只传 id）→ 单号用 `encodeURIComponent` 编码，杜绝参数注入；
`shell:openExternal` 本身只放行 http/https。

## 7. 物流查询方案

- 目标页：`https://www.kuaidi100.com/chaxun?nu=<单号>&phone=<后四位>&type=auto`
  → 服务端按单号特征自动识别快递公司并跳转，**单号自动带入**（已实测）
- 手机号后四位：主进程从 `contracts.contact_phone` 取末 4 位
- **后四位的落地方式**：目标页不保留 phone 参数（已实测）→ 主进程在打开浏览器前把后四位写入系统剪贴板，
  用户在查询页粘贴即可
- 「快递公司」字段仅用于**界面展示**，不参与 URL 构造
- 归档项目也允许「查物流」（只读动作）

## 8. UI 设计

原型：`docs/prototypes/shipment-express-prototype.html`（直接复用真实 global.css，4 个视图可切换）。
**真机验收截图**：`docs/screenshots/`（真实 Electron App 采集，非原型渲染）——
`express-01-list` 列表卡片运单摘要 · `express-02-detail-filled` 详情弹窗「快递与物流」区块
· `express-03-add-modal` 添加运单弹窗 · `express-04-contract-meta` 项目信息「联系电话」

| 视图 | 位置 | 内容 |
|---|---|---|
| ① 列表 | 发货记录 Tab | 卡片副标题下新增一行：2 个运单 · SF1234567890 / ZTO9988776655；无运单时显示「未回填快递单号」 |
| ② 详情弹窗 | `ShipmentDetailModal` | 新增「快递与物流」区块：每个运单一行 = 单号 + 公司标签 + 关联货物摘要 + 查物流 / 编辑 / 删除；底部提示条说明后四位已自动复制；末尾「+ 添加运单」 |
| ③ 添加运单弹窗 | 新组件 `ShipmentExpressModal` | 单号输入 + 快递公司 chip 组（**不用原生 select**）+ 关联货物多选表（勾选 + 本单号数量）+ 后四位提示 |
| ④ 项目信息 | `ContractMetadataModal` | 「收货联系人」后新增「联系电话」，带后四位提示 |

### 8.1 交互细节

- **一对多怎么表达**：添加运单时勾选「关联货物」多行 → 一个单号对应多条货物；同一行可被多个运单覆盖（拆分数量）
- **录入入口**：放在**发货详情弹窗**内（符合「回填」语义：发货时通常还不知道单号）
- **弹窗层级**：「添加运单」弹窗渲染在详情弹窗**之后**（DOM 顺序），避免 z-index 冲突；两个弹窗各自 ✕ 关闭
- **归档态**：详情弹窗里隐藏添加/编辑/删除，只留「查物流」
- **数量编辑**：勾选行才可填数量；未勾选行数量输入禁用
- **同单号合并**：再次录入同一单号 → 提示「该运单已存在，已合并」

## 9. 测试计划

| 范围 | 用例 |
|---|---|
| service | 新建/合并/编辑/删除；同单号合并；数量超限被拒；归档项目写入被拒；删发货单/删清单项/删合同 → 级联清理 |
| IPC（R9/R2） | 4 个 channel 注册；**非法入参被拒**（缺 expressNo、items 越界、quantity 为负、id 非整数）；channel 总数 53→57 |
| 迁移 | v10：加 contact_phone + 两张表；幂等（重复跑不报错）；新列默认 NULL |
| 渲染层 | 详情弹窗渲染运单；添加运单弹窗可勾选；「查物流」调用 `express:openTracking`；归档态隐藏写入口 |
| 回归 | 全量 `npm test` 保持全绿（当前基线 100 套件 / 908 用例） |

## 10. 文档同步清单（实现时同步）

- `docs/api-reference.md`：channel 清单 53 → 57 + 新增 express 域说明
- `docs/architecture.md`：表结构新增 2 张表、表数 14 → 16、db_version 9 → 10
- `CLAUDE.md`：业务域 8 → 9、db_version 9 → 10、表数 16、归档闸门覆盖 express 域、UI 约定补 express 区块
- `docs/测试场景与成功标准.md`：补发货记录快递单号场景

## 11. 已知取舍与风险

1. **不接 API**：查轨迹必须跳浏览器、可能要人工粘贴后四位、拿不到轨迹历史。好处是零配置、零密钥、零成本。
2. **快递公司不参与 URL 构造**：以快100自动识别为准，个别冷门快递可能识别不准 → 界面展示公司标签供人工核对。
3. **运单数量与发货量可能失配**：发货单数量事后被改小时会失配（校验拦截 + 界面提示），不自动改写历史。
4. **明细行稳定性**：靠「不引用 shipment_items.id」规避编辑即失联（§4.2），这是本设计最容易做错的地方。
5. **Excel 导入/导出模板暂不包含快递单号**（本次不做，发货录入模板结构未变）。

## 12. 实施步骤（确认后执行）

1. **迁移与表结构**：init.sql + database.js v10 + 迁移测试
2. **合同联系电话**：DDL + CONTRACT_METADATA_FIELDS + ContractMetadataModal + 测试
3. **业务层**：services/express.js（含合并、数量校验、归档守卫）
4. **路由层 + 预加载**：ipc/express.js（4 channel + R2 校验）+ preload.js + ipc/index.js
5. **渲染层**：ShipmentExpressModal 新组件 → ShipmentDetailModal 接入 → ShipmentsTab 卡片摘要与数据加载 → global.css 样式
6. **测试**：service / IPC / 迁移 / 渲染层用例，补全后跑全量 `npm test`
7. **文档**：api-reference / architecture / CLAUDE.md / 测试场景文档同步
8. **验收**：启动真实 App 截图核对（列表、详情、添加运单、项目信息四屏）

## 13. 待确认项

- **T1** 发货「记录发货」弹窗里是否**也**要能直接录入运单（当前方案：只在详情弹窗回填）
- **T2** 运单是否保留**按单号拆分数量**（当前方案：保留，勾选行可填本单号数量）
- **T3** 「查物流」是否接受**自动写入剪贴板**（当前方案：接受，覆盖剪贴板以省一次粘贴；界面另给「复制后四位」按钮）

---

## 14. 实施记录（2026-12-10）

### 14.1 用户确认的调整
- **项目信息里的手机号下方小字「查快递时使用本机号的后四位（5678）。」不展示** —— 已移除
  （`ContractMetadataModal` 只加字段不加提示；原型第④屏同步去掉）。
- 其余按本文档与原型实施。

### 14.2 与本文档的偏差

| # | 文档原写法 | 实际实现 | 原因 |
|---|---|---|---|
| 1 | 运单关联行靠 `ON DELETE CASCADE` 清理 | 改为 **service 层显式清理**（`removeByShipment` / `removeByContract` / `removeItemLinks`） | **实测发现 sql.js 的 `db.export()` 会把 `PRAGMA foreign_keys` 重置为 OFF**，而 `saveDb()` 每次写库都会 export → 真实 App 里外键级联全程不生效（内存库不 export，故 807 个单测全绿也掩盖了它）。真实库实测有 355 处外键违例。详见 `docs/architecture.md` §5.4 |
| 2 | `shipment_express_items` 指向 `contract_items` | 不变（仍是 `contract_items`） | 编辑发货单会重建 `shipment_items` 行、id 每次都变；指向清单项才不会被编辑打断 |
| 3 | 迁移 v10 只写 `CREATE TABLE IF NOT EXISTS` | 增加 `src/main/database/express-schema.js` **结构对账**（缺表则建、旧结构则重建并搬数据） | 库里存在上一轮遗留的旧结构运单表（`tracking_no`、无 `contract_id`），`IF NOT EXISTS` 会静默跳过 → 运行时才炸「no such column: express_no」 |
| 4 | 卡片摘要用 🚚 emoji | 改为内联 SVG `IconTruck` | 项目约定：不用 emoji 当结构性图标 |

### 14.3 验收结果
- **单测**：88 套件 / 807 用例全绿（新增 `express-service` 14 例、`express-schema` 3 例、`shipment-express-render` 5 例、IPC 拒绝路径 8 例）
- **真机**：启动真实 Electron App，走**真实 UI 路径**录入（详情弹窗 → 添加运单 → 填单号 → 勾选两行货物 → 填数量 → 保存），
  回库核对：单号 `SF6873233163` 正确关联两行货物（数量 2 / 1）→ **一对多成立**
- **联系电话**：DOM 探针确认有值且**无小字提示**（`hasHint: false`）
- **测试数据**：验收造的合同/运单/孤儿行已清理；用户历史遗留的 12 条 `outsource_items` 孤儿**未动**

### 14.4 验收后修复（2026-12-10 复审）

复审发现**删除路径会漏关联行**，已修复：

| 问题 | 原因 | 修复 |
|---|---|---|
| `express.remove()` / `removeByShipment()` / `removeByContract()` 只删父行，关联行 `shipment_express_items` 残留 | 这三个函数仍依赖 `ON DELETE CASCADE`，而真实 App 里 FK 被 `export()` 关掉了 | 三处均改为**先显式删关联行**，再删父行 |
| 详情弹窗缺少原型②的静态说明条 | 实现改成了点击后弹 `alert` | 恢复静态说明条（`express-hint-box`），`alert` 保留作为点击后的补充提示。措辞也改准确了：原文写「已自动复制」，实际是**点「查物流」时**才复制 |
| 生产库残留 4 行孤儿关联行 + 合同 id=5 的 `contact_phone` 被写成 `''` | 上一轮清理只删了 `shipment_express` 父行；手机号是被某次 `contract.update` 写入的空串 | 已清理；合同 id=5 的 `contact_phone` 还原为 `NULL`（迁移新增列的默认值） |

**新增回归测试** `src/__tests__/express-delete-cascade.test.js`（4 例）：
用临时 `dataDir` 走 `initDatabase()` **真实落盘路径**，并断言 `PRAGMA foreign_keys` 确实为 0
（即复现真实 App 的级联失效状态），再验证删运单 / 删发货单 / 删合同后**均无悬空关联行**。
用内存库测是假绿 —— 内存库不 export，FK 始终为 ON，级联会替我们把关联行删掉，缺陷被掩盖。

**真实 App 复验**（CDP 走真实 UI 路径）：删运单 → 删发货单 → 删合同，每步回库核对，
孤儿关联行均为 0，关联表与运单表均清空。

**变异测试**（证明新用例不是假绿）：把三处修复临时回退 → 新用例 **3 例失败**（孤儿数正好是 4 / 6，
与生产库当时的残留形态一致）→ 还原修复 → 全绿。

### 14.4.1 复审时顺带修掉的两个问题

| 问题 | 修复 |
|---|---|
| 编辑运单时把单号改成同发货单已有的单号 → 抛裸的 `UNIQUE constraint failed` | 改号前先查重，冲突时抛中文「运单号 X 在本发货单中已存在」；事务整体回滚，关联行不受影响 |
| 静态说明条写「已自动复制 5678」，但实际是点击时才复制 | 改为「点「查物流」时会自动把 5678 复制到剪贴板」 |

### 14.5 用户历史数据里的孤儿行（本次未处理）

复审时全表扫描发现**用户历史数据里早就存在**的孤儿行（非本次造成）：

| 表 | 孤儿行数 | 说明 |
|---|---|---|
| `shipment_items` | 245 | 父发货单早已被删，明细残留（父 id 集中在 12–51、75，均为老发货单） |
| `installation_items` | 85 | 同上 |
| `outsource_items` | 12 | 父外协单已被删 |

这些是 **FK 级联长期失效**的历史积累（父记录 id 全部落在本功能上线之前的老区间，
与本次改动无关）。修 `saveDb()` 后**不会再新增**，但存量需单独清理 ——
涉及删除用户历史数据，需用户确认后再做，已另开卡片。

> 说明：本功能自身的表（`shipment_express` / `shipment_express_items`）当前**孤儿数为 0**，
> 删除路径已全部改为显式清理并有回归测试覆盖（§14.4）。
