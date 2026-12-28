# 智慧工地项目管理工具

本地桌面端 Electron + React 应用，用于管理施工合同、跟踪发货/安装进度、记录外协人工成本。数据全部存储在本地 SQLite，无需联网。

## 快速开始

```bash
# 首次安装
npm install

# 构建 + 启动
npm run start

# 或直接启动已构建的 bundle（不重新构建）
npx electron .

# 打包为可分发的桌面应用（输出在 release/）
npm run dist
```

> ⚠️ `npm run dev` 当前**不可用**：脚本依赖的 `cross-env` 不在 devDependencies 里，执行报 `'cross-env' is not recognized`。
> 开发时用 `npm run build` 重新构建后 `npx electron .` 启动（它跑的是已构建的 bundle，改源码不重新构建不生效）。
>
> 根目录的 `启动.bat` 用国内镜像源（`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`）启动 Electron，适合国内网络环境。修改源码后需先 `npm run build` 再用 `启动.bat`。

## 打包与分发

- `npm run pack` → 仅打 unpacked 目录到 `release/win-unpacked/`
- `npm run dist` → NSIS 安装包到 `release/智慧工地项目管理工具 Setup <version>.exe`（当前 1.4.8，约 117 MB / 123,089,638 字节）
- `npm run dist:signed` → **签名版**安装包到 `release-signed/`（需先设好 `$env:WIN_CERT_FILE` / `$env:WIN_CERT_PASSWORD`，详见 [`scripts/sign-release.md`](scripts/sign-release.md)）
- 安装器默认目标 `D:\智慧工地项目管理工具`（D 盘不存在时回退到用户目录）
- 安装范围为**当前用户**（无需管理员权限）
- 官方分发渠道：GitHub Release（**公开**仓库 `DiaoJingwu/construction-mgmt-tool` 的 Releases 页面）
- ⚠️ 默认包**未做代码签名**：Windows 可能弹「Windows 已保护你的电脑」，
  点「更多信息」→「仍要运行」即可继续安装。对外发布前建议按 `scripts/sign-release.md` 配置签名证书。

## 数据存储位置

应用数据与安装包**同目录**，方便整体迁移/分享：

```
<installDir>/
├── 智慧工地项目管理工具.exe
└── data/
    ├── db/construction.db
    └── files/<uuid>.<ext>     ← 图片/PDF 附件
```

- **首次启动**：如果旧版数据在 `%APPDATA%/construction-mgmt-tool/` 下，应用会自动弹模态询问是否迁移到新位置（保留旧数据 + 写迁移标记）。
- **开发模式**（`npx electron .`）：`data/` 落在仓库根目录（已 `.gitignore`）。
- 删除整个 `data/` 子目录可重置全部数据（首次启动会自动重建 schema）。

## 核心功能

- **合同管理** — 新建/编辑/删除合同，导入 Excel 清单（带补件识别），导出清单
- **发货跟踪** — 录入发货单、关联合同清单项、客户确认状态
- **安装跟踪** — 录入安装记录、自动过滤已发货清单项、超额提示
- **外协成本** — 录入外协订单（支持 Excel 导入/导出、模板下载）、费用结算确认；外协图片**不再手动上传**，改为选中关联记录后自动拉取其下全部图片（多条关联记录合并去重）；两个口径分开看：**外协总提出成本**（外协记录金额合计）与**外协总实际发生成本**（外协结算上传单据的施工金额 + 采购金额合计）
- **报表** — 发货/安装交叉表（按设备 × 日期维度）
- **Dashboard** — 合同金额、发货产值、安装产值、外协成本（取外协总实际发生成本）、进度条、最近动态
- **记录列表** — 发货 / 安装 / 外协记录与三个验收上传工作台共用同一套通用表格（列宽可拖拽并按百分比记忆）；点单行打开右侧只读抽屉看明细与附件，导出由列表勾选直接驱动
- **附件与拖拽上传** — 图片 / PDF 可拖拽或点击上传（授权 + 复制在主进程一次异步完成，拖大文件不再卡界面），附件可单个下载或勾选打包 ZIP

## 文档导航

**入口：[docs/README.md](docs/README.md)**（按角色选文档）

| 文件 | 受众 | 内容 |
|---|---|---|
| [CLAUDE.md](CLAUDE.md) | AI 助手 | 规则手册：分层约定、业务不变量、安全红线 R1–R9、踩坑警示 |
| [docs/architecture.md](docs/architecture.md) | 新人 / 开发者 | 系统怎么搭的：进程模型、R1 分层、数据目录、18 张表与迁移 v1–v16、技术债 |
| [docs/api-reference.md](docs/api-reference.md) | 开发者 | `window.api` 完整接口 + 66 个 IPC channel 注册表 + 入参校验工具 |
| [docs/release-and-distribution.md](docs/release-and-distribution.md) | 运维 / 发版人 | 打包、代码签名、发版、自动更新、用户常见问题 |
| [docs/重构说明-R1安全重构.md](docs/重构说明-R1安全重构.md) | 开发者 / 审计 | 2026-12-04 R1 安全重构的来龙去脉（分层决策、事务回滚、测试改造） |
| [docs/测试场景与成功标准.md](docs/测试场景与成功标准.md) | 测试人员 / QA | 12 模块 / 69 个测试场景 + 已知未实现清单 (B1-B10) |
| [docs/FINAL-SUMMARY-REPORT.md](docs/FINAL-SUMMARY-REPORT.md) | 项目管理者 | 2026-06-22 完整测试与修复总结（313 用例 / 7 bug 全修；**历史快照**） |
| [docs/fix-reports/](docs/fix-reports/) | 开发者 | 2026-06 那批 7 个 bug（A–G）的根因分析与修复记录（历史存档） |
| [docs/superpowers/specs/](docs/superpowers/specs/)、[plans/](docs/superpowers/plans/) | 开发者 | 各特性的设计文档与实施计划（历史存档） |

## 技术栈

- **主进程**: Electron + sql.js（纯 JS SQLite，**非** better-sqlite3）
- **渲染进程**: React + HashRouter（3 个路由：项目总览 / 项目管理 / 合同详情）
- **构建**: Webpack（3 个独立 config：main / preload / renderer）
- **测试**: Jest + @testing-library/jest-dom

## 已知限制

应用的 UI 设计本身故意保留了一些"未实现"功能（按钮可见但点击无反应），详见 `docs/测试场景与成功标准.md` 末尾 B1-B10。这些是产品待排期项，不是 bug。

## 测试

```bash
# 跑全部测试
npm test

# 单测某个文件
npx jest src/__tests__/database.test.js

# watch 模式
npm run test:watch
```

测试覆盖：**150 套件 / 1481 用例**（2026-12-28 复测全绿）。

> ⚠️ **在 `.worktrees/` 下的工作树里**跑测试：仓库 `jest.config.js` 的 `testPathIgnorePatterns` 含 `/\.worktrees/`，
> 直接 `npm test` 报 `No tests found`。改用
> `npx jest --testPathIgnorePatterns "/node_modules/" "/dist/" --runInBand`。
> ⚠️ 命令行传的忽略模式**不要再加 `\.worktrees`** —— jest 按绝对路径匹配，会把工作树自己的用例也排除掉。
> `db_version` 现为 **16**（v16 = `project_files.file_size` 文件大小 + `project_files.is_favorite` 收藏标记；v15 = 外协关联记录表 `outsource_record_links`，幂等回填旧 `installation_id`）。