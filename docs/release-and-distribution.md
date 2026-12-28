# 打包、签名与分发 — 运维手册

> 受众：负责出包、发版、处理用户安装问题的开发者 / 运维。
> 本文讲**怎么运维**。系统结构见 [architecture.md](architecture.md)，接口见 [api-reference.md](api-reference.md)，
> 安全红线见 [`CLAUDE.md`](../CLAUDE.md)。

---

## 1. 常用命令

```bash
npm test              # 全量单测（发版前必跑）
npm run build         # 编译 main / preload / renderer
npm run start         # 构建后启动 Electron
npx electron .        # 开发启动（见下方说明，npm run dev 当前不可用）
npm run pack          # 仅打 unpacked 目录 → release/win-unpacked/
npm run dist          # NSIS 安装包 → release/智慧工地项目管理工具 Setup <version>.exe
npm run dist:signed   # 签名版安装包 → release-signed/
```

> ⚠️ **`npm run dev` 当前不可用**：脚本是 `cross-env NODE_ENV=development npm run start`，
> 但仓库**没有安装 `cross-env`** → 报 `'cross-env' is not recognized`。
> 开发启动用 `npx electron .`（根目录 `启动.bat` 同此）；它跑的是**已构建的 bundle**，
> 改完代码必须先 `npm run build` 才生效。
>
> ⚠️ **在 `.worktrees/**` 工作树里跑测试**：仓库 `jest.config.js` 的 `testPathIgnorePatterns`
> 含 `/\.worktrees/`，工作树里直接 `npm test` 会报 `No tests found`。用：
>
> ```bash
> npx jest --testPathIgnorePatterns "/node_modules/" "/dist/" --runInBand
> ```
>
> `--runInBand` 用于避开既有 scenario-11.3 的 jsdom 定时器竞态。
> 工作树的 `node_modules` 应是指向主仓库的**目录联接**（junction），
> 否则 `scenario-12.x` 会因找不到 `node_modules/sql.js/dist/sql-wasm.wasm` 而失败。

- 当前版本：**1.4.8**（`package.json` → `version`；git tag 同步，v1.4.8 已打）。
- 安装包约 **117 MB**（x64，NSIS；v1.4.8 实测 123,089,638 字节）。
- `electron` 与 `electron-builder` 在 **devDependencies**（electron-builder 26.x 的要求，运行期不需要它们）。
  ⚠️ **`electron-updater` 必须留在 `dependencies`** —— 它运行期要用，且是 webpack `externals` 条目
  （有动态 require 且会读自己的 package.json，不能被打进 bundle）。

## 1.1 打包输出被占用时的绕行

若 `release/win-unpacked` 下的 `app.asar` / `default_app.asar` 被系统进程占用
（任务管理器里看不到对应应用进程，疑似安全软件 / 索引器持有句柄），删除与覆盖都会失败：

```bash
npx electron-builder --config.directories.output=release-temp
# 再把 release-temp 里的产物搬回 release/
```

`release-*/` 已在 `.gitignore`，临时输出目录不会污染仓库。

## 2. NSIS 安装配置

`package.json` → `build.nsis`：

```json
{ "oneClick": false, "perMachine": false, "allowToChangeInstallationDirectory": true }
```

- **非静默安装**（`oneClick:false`）：用户可自选安装目录。
- **当前用户安装**（`perMachine:false`）：不需要管理员权限。
- 默认安装目录 `D:\智慧工地项目管理工具`（D 盘不存在时回退 `%USERPROFILE%\智慧工地项目管理工具`）。

### 2.1 `build/installer.nsh` —— 保住 `data/` 的关键

electron-builder 默认的卸载行为是 `RMDir /r $INSTDIR`，会把整个安装目录连同 `data/` 一起删掉，
**数据库和全部附件都会丢**。`build/installer.nsh` 自定义了 `customRemoveFiles` 把它替换掉，
让 `data/` 在升级 / 卸载后保留。

> ⚠️ **这个文件必须是带 BOM 的 UTF-8**。electron-builder 用 `!include` 注入它，
> NSIS 遇到无 BOM 的 UTF-8 会直接报 `Bad text encoding` 导致打包失败。
> 当前仓库里的文件**带 BOM**（已核对），改它的时候别把 BOM 弄丢。

> ⚠️ **升级时执行删除动作的是「旧版本」的卸载器**（`installUtil.nsh` → `ExecWait '... --updated _?=$installationDir'`）。
> 所以宏只能保护**从已经带宏的版本升上来**的升级：
> **v1.0.4 起自带该宏**；**从 v1.0.3 及更早版本升级上来仍会删掉 `data/`**，必须先手工备份 `data/`。
>
> 副作用（有意为之）：普通卸载现在会在安装目录**留下 `data/`**。

## 3. 代码签名（R7）

当前仓库**没有**代码签名证书 → `npm run dist` 出的是**未签名包**，
Windows SmartScreen 会拦，用户需点「更多信息 → 仍要运行」。

签名脚手架已就位：`build/electron-builder.signed.cjs` + `npm run dist:signed`，
证书经 `$env:WIN_CERT_FILE` / `$env:WIN_CERT_PASSWORD` 注入（不落盘、不进 git 历史），
产物在 `release-signed\`。完整操作步骤见 **[`scripts/sign-release.md`](../scripts/sign-release.md)**。

> ⚠️ **证书不能写进 `package.json` 的 `build.win.certificateFile`**：
> electron-builder 的 `${env.X}` 宏在变量缺失时会直接抛 `InvalidConfigurationError`，
> 会让「没证书也要能出包」的默认流程挂掉。签名配置只放在 `build/electron-builder.signed.cjs` 里。

验证签名是否生效：

```powershell
Get-AuthenticodeSignature 'release-signed\智慧工地项目管理工具 Setup 1.2.0.exe' |
  Select-Object Status, StatusMessage, SignerCertificate
```

## 4. 发版到 GitHub Release

发布目标（`package.json` → `build.publish`）：GitHub / owner `DiaoJingwu` / repo `construction-mgmt-tool`，
`releaseType: "release"`（直接发布而非草稿——electron-updater 会忽略草稿）。

仓库地址：https://github.com/DiaoJingwu/construction-mgmt-tool

```bash
npm version patch --no-git-tag-version     # 或直接改 package.json 的 version
npm test && npm run build
$env:GH_TOKEN = '<token>'
npm run dist -- --publish always
```

electron-builder 会把 `Setup <version>.exe`、它的 `.blockmap` 和 `latest.yml`
（自动更新器轮询的文件）一起传到该 release。

> `scripts/publish.sh` 是本地便利脚本（走国内镜像），**已 gitignore**，不随仓库分发。
> 它运行时经 `git credential fill` 从 Windows 凭据管理器取 GitHub token（见本文 §7），**脚本内不存任何明文 token**。

### 4.1 R8：更新源必须可匿名下载

仓库是 **public**，electron-updater 匿名即可拉取 release 资产。
若将来转私有，必须去 `Settings → General → Features` 勾选
「Allow users to download release assets without a GitHub account」，
否则自动更新会静默失败。

**改动更新链路前先人工核实一次仓库可见性**（GitHub API 返回 `"private": false`），
不要凭文档推断。

## 5. 自动更新（electron-updater）

客户端 `src/main/updater.js`，在 `main.js` 创建窗口后接线。

- **仅打包后才生效**（`app.isPackaged`），开发模式是 no-op。
- 流程：启动检查 → `update-available` → 询问用户 → `downloadUpdate()` →
  任务栏显示进度 → `update-downloaded` → 询问用户 → `quitAndInstall(true, true)`。
- **错误只记日志，不弹窗**：离线、GitHub 不可达都不能阻塞用户继续用应用。
- 回归用例：`src/__tests__/updater.test.js`。

## 6. 用户常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| 安装时弹「Windows 已保护你的电脑」 | 包未签名 | 点「更多信息 → 仍要运行」；或改用签名包 |
| 新装环境启动后缺表 / 报读不到 schema | **`src/main/init.sql` 没有被打进产物**（webpack 只打包 `dist/**/*`），新库走 `initDatabase()` 的 isNew 分支时找不到 DDL 文件 | 已知未修缺陷，见 architecture.md §7.1；在修复前可从源码目录手动把 `init.sql` 放到 `dist/main/` 后再打包 |
| 升级后数据没了 | 从 v1.0.3 及更早版本升级，旧卸载器删了 `data/` | 找回备份；后续版本已修 |
| 装在 `C:\Program Files\` 下启动即报错 | 安装目录只读，`data/` 写不进去 | 改装到用户目录 |
| 自动更新一直不提示 | 仓库转私有 / 网络不通 / 版本号没变 | 查 `latest.yml` 是否可匿名访问 |
| 中文路径图片不显示 | 渲染层直接拼了 `file:///` 绝对路径 | 用 `AttachmentImage.jsx`（走 base64） |
| 导出到货确认单 / 项目验收单 / 请购单报「模板文件缺失」 | **模板定位路径错位**（按 `__dirname` 数目录层级，打包与跑 bundle 时深度不同） | 已修：定位改走 `src/main/templatePath.js`（列候选试存在性）+ `CopyTemplatesPlugin` 把模板复制进 `dist/main/templates`；打包后确认 `dist/main/templates/` 三个模板都在 |

## 7. 安全提示

- `scripts/publish.sh` **不含任何明文 token**（2026-12-28 起改为运行时经 `git credential fill` 从 Windows 凭据管理器取，
  取不到直接中文报错并 `exit 1`）。旧版脚本曾硬编码一个 PAT——该文件始终 gitignored、**没有**进仓库历史，
  且那个旧 PAT 已失效（2026-12-11 实测 Bad credentials），现改用凭据管理器里的 OAuth 凭据。
- 仓库公开前已核验：git 历史里没有数据库、附件、凭据，Word / Excel 模板是空表单，文档无 PII。
- 发版时**绝不能**把证书、token 写进 `package.json`、`.env` 或提交进 git。
