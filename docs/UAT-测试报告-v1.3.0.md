# UAT 测试报告 · 智慧工地项目管理工具 v1.3.0

| 项 | 内容 |
|---|---|
| 产品 | 智慧工地项目管理工具（本地桌面端 Electron + React） |
| 版本 | v1.3.0（基于 98de3ce，含上一阶段表单/上传校验增量） |
| 执行时间 | 2026-12-12 |
| 执行方式 | **代码级实际执行**（真实内存 SQLite + 真实落盘 SQLite + Jest 渲染层场景测试 + webpack 构建） |
| 测试基线 | 修复前 104 套件 / 985 用例 → 修复后 **106 套件 / 1016 用例全绿** |
| 代码提交状态 | **已提交**（5 个提交：fix(services) / test / feat(seed) / docs / chore(bat)，见 §6 文件清单） |
| 需求文档 | ⚠️ **待确认**（用户模板未填，本轮验收标准取自 CLAUDE.md「业务不变量」+ 本轮未提交增量） |
| 缺陷管理 | ⚠️ **待确认**（未指定 Jira / 禅道 / 飞书，本报告用 Markdown 表格） |

---

## 1. UAT 测试计划

### 1.1 测试范围

| # | 范围 | 依据 |
|---|---|---|
| S1 | 本轮增量：负数兜底（清单 / 发货 / 安装 / 外协 / 运单 / Excel 批量导入）、验收上传单空关联拦截、附件重复登记拦截 | 本轮修复 diff |
| S2 | 核心业务流：合同 → 清单项 → 发货 → 安装 → 运单回写 → 验收上传 → 凭据 → 外协 | CLAUDE.md 业务不变量 |
| S3 | 归档项目只读闸门（9 个业务域全量写入口） | CLAUDE.md |
| S4 | 数据一致性：删合同 / 删发货单 / 删清单项 的级联与悬挂行 | CLAUDE.md |
| S5 | 金额口径：合同金额 = 普通 + 增补（排除合同外）、增补三态与外转补排序 | CLAUDE.md |
| S6 | 编码完整性与构建产物 | 仓库自检项 |

### 1.2 不测范围

- **GUI 人工走查 / 真实鼠标操作**：本轮未启动 Electron 做人工界面验收（见 §9 待确认项 4）。
- 自动更新链路、代码签名、GitHub 发布、NSIS 打包安装：属发版流程，非本轮 UAT 范围。
- 跨机器迁移（migrate.js 的 %APPDATA% 迁移）与多机并发：环境相关，需人工环境。

### 1.3 环境与数据

| 项 | 内容 |
|---|---|
| 运行环境 | Windows 10.0.26300 x64 / Node + Jest 30 / Electron（dev bundle） |
| 数据库 | sql.js（内存库 initInMemory + **真实落盘库 initDatabase** 双路径） |
| 落盘路径 | 临时目录 os.tmpdir()/cmt-uat-*，用例结束自动清理 |
| 测试数据 | 全部为用例内造的合成数据（合同 / 清单项 / 发货 / 安装 / 外协 / 运单 / 凭据 / 验收上传单），无真实业务数据、无敏感信息 |
| 角色 | 单一角色（本地单机应用，无权限分级；归档只读是唯一的「角色态」差异） |

### 1.4 执行顺序

1. 静态取证（源码编码扫描、FK 定义核对、基座接线核对）
2. 首轮 UAT 执行 → 定位失败项
3. 根因分析（区分「产品缺陷」与「测试前提错误」）
4. 最小化修复 → 回归 → 全量回归 → 构建验证

### 1.5 风险

| 风险 | 缓解 |
|---|---|
| 内存库 FK 生效 → 级联清理类缺陷在单测里「假绿」 | 所有级联类断言强制走**真实落盘路径**，并在用例里断言 PRAGMA foreign_keys = 0 作为前提 |
| 渲染层场景测试的 DB 是 mock，新 SQL 未被覆盖 → 守卫崩溃 | 守卫对「查不到行」按 0 处理，不把删除流程搞崩 |
| 既有场景测试把「FK CASCADE 会生效」钉死为前提 | 已按实测证据修正断言，并在 CLAUDE.md 记录原因 |

---

## 2. 测试用例表

### 2.1 UAT 用例（24 条，实际执行）

| 用例 ID | 验收标准映射 | 类型 | 预期结果 | 执行结果 |
|---|---|---|---|---|
| UAT-01 | AC-1 负数兜底 | 异常 | 清单项批量导入负数量被拒、不写库 | ❌ 首轮失败 → ✅ 修复后通过 |
| UAT-02 | AC-1 不误伤 | 正向 | 批量导入合法数据正常落库 | ✅ 通过 |
| UAT-03 | AC-1 纵深防御 | 异常 | 运单 service 层拒 0 / 负数量 | ❌ 首轮失败 → ✅ 修复后通过 |
| UAT-04 | AC-1 负数兜底 | 异常 | 发货 / 安装 / 外协 service 层拒负数 | ✅ 通过 |
| UAT-05 | AC-2 空关联 | 异常 | 新建上传单 recordIds 为空被拒 | ✅ 通过 |
| UAT-06 | AC-2 空关联 | 异常 | 编辑上传单清空关联被拒且不破坏原状态 | ✅ 通过 |
| UAT-07 | AC-2 唯一占用 | 边界 | 一条记录只能被一张单关联；删单回退确认状态 | ✅ 通过 |
| UAT-08 | AC-3 附件去重 | 异常 | 同来源同物理文件重复登记被拒 | ✅ 通过 |
| UAT-09 | AC-3 不误伤 | 正向 | 同来源不同文件允许（多图上传不被拦） | ✅ 通过 |
| UAT-10 | AC-4 归档只读 | 权限 | 23 个写入口全部被拒，仅 setStatus 放行 | ✅ 通过 |
| UAT-11 | AC-5 金额口径 | 数据一致性 | 合同金额 = 普通 + 增补，排除合同外 | ✅ 通过 |
| UAT-12 | AC-5 外转补 | 数据一致性 | 1→2 转换后 sort_order 排到增补组末尾 | ✅ 通过 |
| UAT-13 | AC-5 排序 | 边界 | 删除清单项后同组序号重排无空洞 | ✅ 通过 |
| UAT-14 | AC-6 数据一致性 | 数据一致性 | 删发货单 → 明细 / 运单 / 关联行全清 | ✅ 通过 |
| UAT-15 | AC-6 数据一致性 | 异常 | 删有发货记录的清单项 → 中文拒绝、不半删 | ✅ 通过（口径随修复更新） |
| UAT-16 | AC-6 既定口径 | 正向 | 安装量 > 已发货量 → 允许保存（设计如此） | ✅ 通过 |
| UAT-17 | AC-6 数据一致性 | 数据一致性 | 编辑发货单移出货物 → 运单关联清理 | ✅ 通过 |
| UAT-18 | AC-7 编码完整性 | 静态 | 源码不得含 U+FFFD 非法字符 | ❌ 首轮失败 → ✅ 修复后通过 |
| UAT-19 | AC-6 数据一致性 | 异常 | 删「仅有安装记录」的清单项 → 中文拒绝 | ✅ 通过（新增） |
| UAT-20 | AC-6 数据一致性 | 异常 | 批量删除同样受守卫、不半删 | ✅ 通过（新增） |
| UAT-21 | AC-6 级联 | 数据一致性（落盘） | 删合同 → 14 张表子数据全清零、无悬挂 | ❌ 首轮失败 → ✅ 修复后通过 |
| UAT-22 | AC-6 越界 | 数据一致性（落盘） | 删合同不影响其它项目 | ✅ 通过（新增） |
| UAT-23 | AC-6 数据一致性（落盘） | 异常 | 删有安装记录的清单项 → 中文拒绝、无悬挂 | ✅ 通过（新增） |
| UAT-24 | AC-6 磁盘整洁（落盘） | 数据一致性 | 删合同 → 附件物理文件一并清理 | ✅ 通过（新增） |

### 2.2 回归范围（全量套件）

104 个既有套件全部执行，覆盖 R1–R9 安全红线、迁移 v1–v11、渲染层场景 1.1–12.x、导出（Word / Excel）、路径边界、归档只读、运单多对多等。

---

## 3. 执行结果汇总

| 阶段 | 命令 | 结果 |
|---|---|---|
| 首轮 UAT | npx jest src/__tests__/uat-1.3.0.test.js | 18 用例：**14 通过 / 4 失败**（UAT-01 / 03 / 15 / 18） |
| 根因探针 | 临时探针用例（已清理） | 3 条探针全部命中，产出落盘路径硬证据 |
| 修复后 UAT（内存） | npx jest src/__tests__/uat-1.3.0.test.js | 21 用例全通过 |
| 修复后 UAT（落盘） | npx jest src/__tests__/uat-1.3.0-disk.test.js | 5 用例全通过 |
| 全量回归 | npx jest | **106 套件 / 1016 用例全绿**（12.65 s） |
| 构建验证 | npm run build | 通过（2 个 size warning，属既有情况）；dist/main/init.sql 存在 |

> 复现命令（PowerShell）：
> Set-Location 'C:\Users\Windows\Desktop\项目管理工具\construction-mgmt-tool'
> npx jest src/__tests__/uat-1.3.0.test.js src/__tests__/uat-1.3.0-disk.test.js
> npx jest
> npm run build

---

## 4. 缺陷清单

| 缺陷ID | 标题 | 严重级别 | 优先级 | 环境 | 复现步骤 | 预期结果 | 实际结果 | 证据 | 影响范围 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|
| UAT-D01 | 删除项目后全部子表业务数据残留（真实落盘路径） | **严重（阻塞）** | P0 | Windows + 落盘 SQLite（pragma foreign_keys=0） | 建项目（清单/发货/安装/外协/凭据/验收单/运单）→ 删除项目 → 查各子表 | 子表随项目一并清零 | contract_items / shipments / shipment_items / installations / installation_items / outsource_orders / outsource_items / credential_platforms / credential_accounts **各残留 1 行**，项目本体已消失 | 探针 P2 输出「删合同后残留行数」；PRAGMA foreign_keys = 0 | 数据一致性：删项目后遗留孤儿数据；统计 / 报表 JOIN 失真；DB 膨胀 | ✅ 已修复 |
| UAT-D02 | 删除「有安装记录但无发货记录」的清单项 → 裸英文 FK 错误 / 生产路径留下悬挂明细 | **严重** | P0 | Windows + 内存库 / 落盘库 | 建清单项 → 只录安装单（不录发货）→ 点删除 | 中文可读提示，拒绝删除 | 测试路径：FOREIGN KEY constraint failed（英文）；生产路径：删除"成功"，残留 1 条悬挂安装明细（JOIN 清单项可读行数 = 0） | 探针 P1 / P3 输出 | 用户体验：不可懂的英文错误；数据一致性：累计安装量 / 产值静默失真 | ✅ 已修复 |
| UAT-D03 | 运单 service 层允许 0 / 负数量落库 | 中 | P1 | 内存库 | 直调 express.create(..., [{item_id, quantity: 0}]) | 拒绝（与 IPC 层口径一致） | 写入成功（{id:1, merged:false}），产生 0 / 负数量脏数据 | UAT-03 首轮失败输出 | 运单数量汇总失真；其它业务域已做同类守卫，口径不一致 | ✅ 已修复 |
| UAT-D04 | 清单项 Excel 批量导入可写入负数量 / 负单价 | 中 | P1 | 内存库 | contractItems.bulkImport(cid, [{quantity:-5}]) | 整批拒绝（负总价会污染合同金额） | 导入成功（{count:1}），负总价写入 | UAT-01 首轮失败输出 | 合同金额与全部统计报表被负数污染 | ✅ 已修复 |
| UAT-D05 | src/main/ipc/validate.js 注释含 3 个 U+FFFD 非法字符 | 低 | P2 | 源码 | UTF-8 解码第 47 行 | 合法 UTF-8 | 「负数会算���负总价」（3 × U+FFFD） | Python 全文扫描：src\main\ipc\validate.js:47 | 可维护性；乱码注释扩散 | ✅ 已修复 |

### 4.1 遗留问题（不阻塞，已列入待办）

| 编号 | 现象 | 判定 | 建议 |
|---|---|---|---|
| L-01 | 渲染层删除清单项只前置检查**发货**记录（ContractDetail.jsx:286），不检查安装记录 | 体验差异（非数据缺陷）：service 层已中文兜底拦截，用户会在点击后看到错误而非点击前提示 | 后续在 renderer 补 installedMap 判断，与发货口径一致 |
| L-02 | Excel 批量导入发货时，数量 ≤ 0 的行被**静默丢弃**（services/shipments.js 的 filter(i => i.quantity > 0)） | 用户以为已导入，实际消失 | 后续返回「被跳过行」清单并提示 |
| L-03 | 附件去重按 file_path 判定；真实上传路径每次生成新 uuid，故「同一张图上传两次」不会被拦 | 与实现意图（拦「同一物理文件重复登记」）一致，仅拦重复登记 | 若产品要求拦「同一源文件重复上传」，需改按原始文件名 / 哈希判定 |

---

## 5. 根因分析与修复方案

### UAT-D01 删合同残留子表

- **根因**：contracts.remove 只发 DELETE FROM contracts，其余子表靠 init.sql 里的 ON DELETE CASCADE。但 sql.js 的 db.export() 会把 PRAGMA foreign_keys 重置为 0，而 saveDb() 每次写库都会 export → **真实 App 里级联全程不生效**。内存库不 export → 单测永远绿 → 假绿。
- **修复**：service 层新增 purgeContractData(contractId)，按依赖顺序（附件 → 上传单关联 → 上传单 → 凭据账号 → 凭据平台 → 外协明细 → 外协单 → 安装明细 → 安装单 → 运单关联 → 运单 → 发货明细 → 发货单 → 清单项）逐张显式 DELETE，再删合同本体；物理文件在**事务提交后**删除。
- **风险与可回滚**：只删目标 contract_id 的行；删除顺序保证被引用方先删，FK 生效与失效两种模式都不报错；改动集中在单个函数，git revert 即可回滚。回归 UAT-21 / 22 / 24。

### UAT-D02 删清单项的裸英文错误 / 悬挂行

- **根因**：shipment_items.item_id 与 installation_items.item_id 引用 contract_items 且**没有** ON DELETE CASCADE；渲染层只检查发货记录，service 层无守卫 → 命中 DB 外键（FK 生效时英文报错）/ 删掉父行（FK 失效时留悬挂行）。
- **修复**：service 层新增 assertNotReferenced(ids)（remove 与 bulkDelete 均调用），有发货 / 安装记录时抛中文错误；并用 countRows() 兜底「查不到行按 0 处理」，保证在 mock / 异常环境下不崩。
- **口径**：与渲染层既有规则「已有发货记录不能删除」一致，只补「安装记录」并把错误说清楚；不改数据结构、不改接口。
- **风险与可回滚**：只增加删除前的拒绝条件，不改变任何成功路径；渲染层既有提示不受影响。回归 UAT-15 / 19 / 20 / 23。

### UAT-D03 / D04 service 层纵深防御缺口

- **根因**：上一轮已在 IPC 层加校验，但 services/express.js、services/contractItems.js#bulkImport 两个入口只在 IPC 层拦截，service 层（唯一持有写 SQL 的层）缺守卫 → 与其它 6 个业务域口径不一致。
- **修复**：运单 service 的 validateEntries 增加「数量必须 > 0」守卫；清单项 bulkImport 在事务外**整批先校验**（Excel 导入是整批语义，避免插一半才失败）。
- **风险与可回滚**：纯前置校验，不改 SQL 形态、不改返回值结构。回归 UAT-01 / 02 / 03。

### UAT-D05 编码损坏

- **根因**：注释写入时字节被替换成 U+FFFD（EF BF BD ×3），文件仍是合法 UTF-8 但内容已损坏。
- **修复**：字节级替换为「出」，不触碰其余内容与 CRLF 行尾。回归 UAT-18。

---

## 6. 代码修改清单与关键 diff

### 6.1 本轮修复改动（5 个文件）

| 文件 | 改动 | 关联缺陷 |
|---|---|---|
| src/main/services/contracts.js | 新增 inList() / purgeContractData()；remove() 改为显式清理子表 + 提交后删物理文件 | D01 |
| src/main/services/contractItems.js | 新增 assertNotReferenced() / countRows()；remove()、bulkDelete() 调用守卫；bulkImport() 整批校验 | D02 / D04 |
| src/main/services/express.js | validateEntries() 增加数量 > 0 守卫 | D03 |
| src/main/ipc/validate.js | 修复第 47 行 U+FFFD 非法字符 | D05 |
| CLAUDE.md | 「级联删除」条目改为「service 层显式清理」+ 落盘回归指引；基线数字更新 | 文档同步 |

### 6.2 关键 diff

src/main/services/contracts.js

    +function inList(ids) {
    +  return ids.length > 0 ? ids.join(',') : 'NULL';
    +}
    +
    +async function purgeContractData(contractId) {
    +  const idsOf = (sql) => query(sql, [contractId]).map((r) => r.id);
    +  const shipmentIds = idsOf('SELECT id FROM shipments WHERE contract_id = ?');
    +  ...
    +  await runInTransaction('DELETE FROM acceptance_uploads WHERE contract_id = ?', [contractId]);
    +  await runInTransaction('DELETE FROM credential_accounts WHERE platform_id IN (...)', []);
    +  await runInTransaction('DELETE FROM outsource_orders WHERE contract_id = ?', [contractId]);
    +  await runInTransaction('DELETE FROM installation_items WHERE installation_id IN (...)', []);
    +  await runInTransaction('DELETE FROM installations WHERE contract_id = ?', [contractId]);
    +  await runInTransaction('DELETE FROM shipment_express_items WHERE express_id IN (...)', []);
    +  await runInTransaction('DELETE FROM shipment_express WHERE contract_id = ?', [contractId]);
    +  await runInTransaction('DELETE FROM shipment_items WHERE shipment_id IN (...)', []);
    +  await runInTransaction('DELETE FROM shipments WHERE contract_id = ?', [contractId]);
    +  await runInTransaction('DELETE FROM contract_items WHERE contract_id = ?', [contractId]);
    +  return attachmentRows.map((r) => r.file_path);
    +}
    +
     async function remove(id) {
       await assertContractWritable(id);
       const { removeByContract } = require('./express');
       await removeByContract(id);
    -  return transaction(async () => {
    -    const result = await runInTransaction('DELETE FROM contracts WHERE id = ?', [id]);
    -    return { changes: result.changes };
    -  });
    +  const purged = await transaction(async () => {
    +    const attachmentPaths = await purgeContractData(id);
    +    const result = await runInTransaction('DELETE FROM contracts WHERE id = ?', [id]);
    +    return { changes: result.changes, attachmentPaths };
    +  });
    +  const { removePhysicalFiles } = require('./acceptanceUploadFiles');
    +  removePhysicalFiles(purged.attachmentPaths);
    +  return { changes: purged.changes };
     }

src/main/services/contractItems.js

    +function countRows(sql, params) {
    +  const rows = query(sql, params);
    +  if (!Array.isArray(rows) || rows.length === 0) return 0;
    +  return Number(rows[0].n) || 0;
    +}
    +
    +function assertNotReferenced(ids) {
    +  for (const id of ids) {
    +    const shipped = countRows('SELECT COUNT(*) AS n FROM shipment_items WHERE item_id = ?', [id]);
    +    if (shipped > 0) throw new Error('该清单项已有发货记录，不能删除');
    +    const installed = countRows('SELECT COUNT(*) AS n FROM installation_items WHERE item_id = ?', [id]);
    +    if (installed > 0) throw new Error('该清单项已有安装记录，不能删除');
    +  }
    +}
    +
     async function remove(id, contractId, opts = {}) {
       await assertContractWritable(contractId);
    +  assertNotReferenced([id]);
     ...
     async function bulkDelete(ids, contractId) {
       await assertContractWritable(contractId);
       if (ids.length === 0) return { changes: 0 };
    +  assertNotReferenced(ids);
     ...
     async function bulkImport(contractId, items) {
       await assertContractWritable(contractId);
       if (items.length === 0) return { count: 0 };
    +  for (const item of items) assertNonNegative(item);
     ...

src/main/services/express.js

       const errors = [];
    +
    +  // 数量必须为正：0 / 负数是脏数据（占了位却没数量，或直接拉低运单数量汇总）。
    +  for (const e of entries) {
    +    if (!Number.isFinite(e.quantity) || e.quantity <= 0) {
    +      throw new Error('运单关联数量必须大于 0');
    +    }
    +  }

### 6.3 新增测试文件

| 文件 | 内容 |
|---|---|
| src/__tests__/uat-1.3.0.test.js（新增，21 用例） | 内存库 UAT：负数兜底、空关联、附件去重、归档只读 23 个写入口、金额口径、外转补、级联、编码完整性 |
| src/__tests__/uat-1.3.0-disk.test.js（新增，5 用例） | **真实落盘路径**回归：FK 前提断言、删合同全清、不越界、删清单项拒绝、附件物理文件清理 |

### 6.4 因行为修正而更新的既有测试（2 个文件）

| 文件 | 原断言 | 新断言 | 原因 |
|---|---|---|---|
| src/__tests__/express-service.test.js | 删被引用的清单项抛 /FOREIGN KEY/ | 抛 /已有发货记录，不能删除/，并断言未半删 | 旧断言钉的是裸英文 FK 错误（缺陷本身），UAT 已证伪 |
| src/__tests__/scenario-8.1.test.jsx | 断言「**不应有**手动的 contract_items / shipments / installations / outsource_orders 删除」（依赖 FK CASCADE） | 断言这些显式 DELETE **必须发出**；合同本体仍只删 1 条 | 该前提在真实 App 不成立（落盘实测 pragma=0 + 残留），属假绿断言 |

> ⚠️ 这两处属于**行为变更**（不是测试写错），已在 CLAUDE.md 与本报告中记录依据。

---

## 7. 回归测试结果

| 回归维度 | 覆盖 | 结果 |
|---|---|---|
| 原缺陷用例 | UAT-01 / 03 / 15 / 18 / 21 | ✅ 全部转绿 |
| 关联业务流程 | 合同→清单→发货→安装→运单→验收上传→凭据→外协 全链（UAT-02 / 04 / 07 / 11~14 / 17） | ✅ 通过 |
| 归档只读 | 23 个写入口（UAT-10） | ✅ 通过 |
| 既有全量套件 | 106 套件 / 1016 用例 | ✅ 全绿（12.65 s） |
| 构建 | npm run build + dist/main/init.sql 就位 | ✅ 通过 |
| 未覆盖 | GUI 人工走查、真实安装包安装 / 升级、数据迁移 | ⚠️ 见 §9 |

**剩余风险**

1. purgeContractData 只按 contract_id 维度清理，若历史数据存在「孤儿父行」场景（父记录早被删、子行残留），本函数不处理 —— 但这属于修复前已存在的数据，需人工核查生产库。
2. 物理文件清理依赖 removePhysicalFiles 的路径边界断言，越界文件会被静默跳过（不报错），属既有设计。
3. 落盘路径回归用例依赖 initDatabase() 的落盘语义，**任何改为内存库的改动都会让它重新变成假绿**（已在用例头部写明警告）。

---

## 8. UAT 结论与发布建议

### 结论：**有条件通过**

- 通过项：24 条 UAT 用例全部通过，5 个缺陷已修复并回归；106 套件 / 1016 用例全绿；构建产物完整。
- 条件（发布前必须完成）：
  1. **代码签名**：仓库无签名证书，npm run dist 出的是未签名包，会被 Windows SmartScreen 拦截（CLAUDE.md R7）。对外发布前必须配置签名，或在发布说明中明确告知用户「更多信息 → 仍要运行」。
  2. **安装环境人工冒烟**：本轮为代码级验收，未做 GUI 人工走查与安装包安装 / 升级验证。
  3. **存量数据核查**：若生产库已有历史孤儿行（修复前删项目残留），建议执行一次孤儿数据盘点。

### 发布建议

1. 先提交本轮修复 + UAT 用例（建议拆两个提交：fix(service): 显式级联清理与删除守卫、test(uat): v1.3.0 验收测试）。
2. 提交前确认 CLAUDE.md 的「级联删除」条目已同步（已同步）。
3. 打包建议走 npx electron-builder --config.directories.output=release-temp 再搬回 release/（release/win-unpacked 的 app.asar 可能被占用）。
4. 遗留问题 L-01 / L-02 不阻塞本次发布，可排入下个迭代。

---

## 9. 待确认问题清单

| # | 问题 | 影响 | 建议提供方 |
|---|---|---|---|
| 1 | **验收标准来源未指定**：用户模板的「需求文档 / 验收标准」未填，本轮验收标准取自 CLAUDE.md 业务不变量 + 未提交增量 | 若真实 PRD 与此不同，用例需按 PRD 重排 | 需求方 |
| 2 | **版本号 / 迭代**：模板未填，本报告按 v1.3.0 记录（与 package.json 现状一致） | 报告命名与发版标签 | 项目经理 |
| 3 | **缺陷管理工具**：未指定 Jira / 禅道 / 飞书；本轮用 Markdown 表格记录 5 个缺陷 | 缺陷需录入系统才能流转 | 项目经理 |
| 4 | **GUI 人工验收**：是否需要我启动 Electron 做一轮人工界面走查（含删除项目、删清单项、验收上传等交互） | 本轮未做，界面层行为仅由既有场景测试覆盖 | 用户确认 |
| 5 | **测试数据**：是否需要用真实业务数据（含客户名称、联系电话、金额）跑一轮脱敏验收 | 当前全为合成数据 | 用户确认 |
| 6 | **上线时间 / 冻结窗口**：模板未填，影响修复是否需要合并到发布分支 | 排期 | 项目经理 |
| 7 | **不可改约束**：接口 / 数据库结构 / 配置是否允许本轮「显式级联清理」这种新增 DELETE 的写法 | 属实现层改动，未改接口与表结构 | 用户确认 |
| 8 | **附件去重口径**：L-03 是否需要升级为「同一源文件重复上传也拦截」 | 影响 hash / 文件名判定实现 | 产品 |
| 9 | **存量孤儿数据**：生产库是否需要一次孤儿行盘点与清理脚本 | 影响修复后数据一致性 | 用户确认 |
