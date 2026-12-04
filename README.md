# 智慧工地项目管理工具

本地桌面端 Electron + React 应用，用于管理施工合同、跟踪发货/安装进度、记录外协人工成本。数据全部存储在本地 SQLite，无需联网。

## 快速开始

```bash
# 首次安装
npm install

# 启动应用（开发模式会自动打开 DevTools）
npm run dev

# 或生产模式启动
npm run start

# 打包为可分发的桌面应用（输出在 release/）
npm run dist
```

> 根目录的 `启动.bat` 用国内镜像源（`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`）启动 Electron，适合国内网络环境。修改源码后需先 `npm run build` 再用 `启动.bat`。

## 打包与分发

- `npm run pack` → 仅打 unpacked 目录到 `release/win-unpacked/`
- `npm run dist` → NSIS 安装包到 `release/智慧工地项目管理工具 Setup 1.0.0.exe`（约 113 MB）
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
- **开发模式**（`npm run dev`）：`data/` 落在仓库根目录（已 `.gitignore`）。
- 删除整个 `data/` 子目录可重置全部数据（首次启动会自动重建 schema）。

## 核心功能

- **合同管理** — 新建/编辑/删除合同，导入 Excel 清单（带补件识别），导出清单
- **发货跟踪** — 录入发货单、关联合同清单项、客户确认状态
- **安装跟踪** — 录入安装记录、自动过滤已发货清单项、超额提示
- **外协成本** — 录入外协订单（支持 Excel 导入/导出、模板下载）、图片/PDF 附件上传、费用结算确认
- **报表** — 发货/安装交叉表（按设备 × 日期维度）
- **Dashboard** — 合同金额、发货产值、安装产值、外协成本、进度条、最近动态

## 文档导航

| 文件 | 受众 | 内容 |
|---|---|---|
| [CLAUDE.md](CLAUDE.md) | AI 助手 | 项目结构、命令速查、`window.api` 接口、stub 功能清单 |
| [docs/测试场景与成功标准.md](docs/测试场景与成功标准.md) | 测试人员 / QA | 12 模块 / 69 个测试场景 + 已知未实现清单 (B1-B10) |
| [docs/FINAL-SUMMARY-REPORT.md](docs/FINAL-SUMMARY-REPORT.md) | 项目管理者 | 2026-06-22 完整测试与修复总结（313 用例 / 7 bug 全修；历史快照） |
| [docs/fix-reports/](docs/fix-reports/) | 开发者 | 7 个 bug 的根因分析与修复记录 |
| [docs/superpowers/specs/](docs/superpowers/specs/) | 开发者 | 各特性的设计文档（含 2026-08-05 可携数据+Release 设计） |
| [docs/superpowers/plans/](docs/superpowers/plans/) | 开发者 | 各特性的实施计划 |

## 技术栈

- **主进程**: Electron + sql.js（纯 JS SQLite，**非** better-sqlite3）
- **渲染进程**: React + HashRouter（2 个路由）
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

测试覆盖：63 套件 / 485 用例（截止 2026-08-06）。