# 可携数据目录 + 私密 GitHub 仓 + 可分享安装包 — 设计文档

> 日期: 2026-08-05
> 状态: 待用户复核
> 范围: 数据位置重定位、附件路径策略、首次启动自动迁移、electron-builder 打包配置、GitHub 仓库初始化与 Release 流程

## 1. 概述

将智慧工地项目管理工具从"数据落在系统 APPDATA"改为"数据落在安装目录的 `data/` 子目录"——整套安装包挪到任意位置、任意机器都能读到自己数据,U 盘/网盘/邮件分享的安装包别人装上即用,无需再做数据迁移。

配套:建立私有 GitHub 仓库(代码不外泄),安装包通过 GitHub Release 分享给协作者。

**不在范围**:Windows 平台以外的打包、macOS/Linux 适配、自动更新(后续单独议题)。

## 2. 用户已确认的关键决策

| 决策点 | 选择 | 备注 |
|--------|------|------|
| 数据存放模式 | B — 安装目录同位置 | 与 .exe 同级 `data/` 子目录 |
| 默认安装路径 | `D:\智慧工地项目管理工具` | D 盘不存在时回退到 `${USERPROFILE}\智慧工地项目管理工具` |
| GitHub 仓库可见性 | 私有 | 仓库名 `construction-mgmt-tool` |
| 安装包发布渠道 | GitHub Release | 与私有仓绑定,需将"匿名下载 Release 资产"打开 |
| 旧 APPDATA 数据 | 首次启动自动迁移(弹模态确认) | 迁移完写标记文件 |

## 3. 目标与现状差异

| 维度 | 现状(2026-08-05) | 目标 |
|------|------------------|------|
| 数据库路径 | `%APPDATA%\construction-mgmt-tool\db\construction.db` | `<installDir>\data\db\construction.db` |
| 附件路径 | `%APPDATA%\construction-mgmt-tool\files\<uuid>.<ext>`(绝对) | `<installDir>\data\files\<uuid>.<ext>`,DB 里只存相对路径 `files/<uuid>.<ext>` |
| NSIS 默认安装路径 | `C:\Users\<u>\AppData\Local\Programs\...` | `D:\智慧工地项目管理工具`,允许用户改 |
| NSIS 安装范围 | `perMachine: true`(隐式,需管理员) | `perMachine: false`(当前用户) |
| 仓库 | 无 | 私有 `construction-mgmt-tool` |
| `.gitignore` | 缺失 | 新增 |
| 首次启动迁移 | 无 | 检测 APPDATA 旧库 → 弹模态 → 复制 + 路径重写 + 标记 |

## 4. 数据目录结构

```
<installDir>\
├── 智慧工地项目管理工具.exe
├── resources\
│   ├── templates\              ← electron-builder extraResources(已存在)
│   └── ...
├── (electron 内置 dll/资源)
└── data\                       ← 新增,本设计核心
    ├── db\
    │   ├── construction.db
    │   ├── construction.db-wal
    │   └── construction.db-shm
    ├── files\
    │   └── <uuid>.<ext>
    └── .migrated-from-appdata  ← 迁移标记(仅迁移过后存在,内容为来源 JSON)
```

**dev 模式**(`npm run dev` / `npm start`):`data/` 落在仓库根目录的 `data/`(已通过 `.gitignore` 排除),路径由 `app.getAppPath()` 计算的祖父目录拼出,避免污染 `src/main/`。

## 5. 模块设计

### 5.1 新增 `src/main/paths.js`

唯一负责"解析各种系统路径"的小模块。所有其他模块都从这里取路径,不再各自调 `process.env.APPDATA`。

```js
// 伪代码,展示契约,不直接当源码用
function getInstallDir() {
  // 打包后:exe 所在目录
  // dev 模式:app.getAppPath() 在 `electron .` 下返回仓库根(包含 package.json 的目录)
  if (app.isPackaged) return path.dirname(app.getPath('exe'));
  return app.getAppPath();
}

function getDataDir() {
  return path.join(getInstallDir(), 'data');
}

function getDbDir()   { return path.join(getDataDir(), 'db'); }
function getFilesDir(){ return path.join(getDataDir(), 'files'); }
function getDbPath()  { return path.join(getDbDir(), 'construction.db'); }

function isDataDirWritable() {
  // 启动时探测:能创建 .write-test 即视为可写
  try {
    fs.mkdirSync(getDataDir(), { recursive: true });
    fs.writeFileSync(path.join(getDataDir(), '.write-test'), '');
    fs.unlinkSync(path.join(getDataDir(), '.write-test'));
    return true;
  } catch { return false; }
}

function resolveAttachmentPath(relOrAbs) {
  // DB 存的是相对 data 的路径(files/xxx.jpg)
  // 兼容迁移前存的绝对路径(直接返回)
  if (path.isAbsolute(relOrAbs)) return relOrAbs;
  return path.join(getDataDir(), relOrAbs);
}
```

### 5.2 `src/main/database.js` 改造

- 删除现有 `getDbPath()` 中关于 `process.env.APPDATA` 的分支
- 改为 `const { getDbPath, isDataDirWritable } = require('./paths');`
- `initDatabase()` 在写 db 前先调 `isDataDirWritable()`,失败抛明确错误(不再回退到 APPDATA)
- 导出新增 `getDbPath` 给 IPC 层用(目前 ipc-handlers.js 没用到,但保留备用)

### 5.3 `src/main/ipc-handlers.js` 改造

- `file:saveFile` 改为写到 `getFilesDir()`(uuid 文件名逻辑不变),**返回值改为相对路径** `files/<uuid>.<ext>`(原来返回绝对路径,renderer 端把这个值存到 `attachments.file_path`)。需要同步检查 renderer 端:`attachments` 行的写入逻辑是否依赖绝对路径,如果是,改为存相对路径(新代码)或两边都接受(兼容层)。
- `file:readFile` / `file:deleteFile` 在接到路径时先调 `resolveAttachmentPath()`,避免调用方传相对路径的歧义
- 不需要新增 IPC:迁移在 main 启动时自动跑,不暴露给 renderer

### 5.4 附件路径存储策略

| 阶段 | `attachments.file_path` 形式 | 解析方式 |
|------|------------------------------|----------|
| 迁移前(legacy) | 绝对路径 `C:\Users\...\files\xxx.jpg` | `resolveAttachmentPath` 识别为绝对,直接返回 |
| 迁移后 | 相对路径 `files/xxx.jpg` | `path.join(getDataDir(), 'files/xxx.jpg')` |

迁移程序负责把 legacy 绝对路径统一改写为相对路径(替换前缀),改写后所有新写入的文件都用相对路径。

### 5.5 首次启动 + 自动迁移

执行点:`src/main/main.js` 的 `app.whenReady` 里,`initDatabase()` 之前。

```
const { ensureMigrated } = require('./migrate');

app.whenReady().then(async () => {
  await ensureMigrated();          // 弹模态 + 复制 + 改写
  await initDatabase();
  registerIpcHandlers();
  await createWindow();
});
```

新增 `src/main/migrate.js`:

```js
// 伪代码
async function ensureMigrated() {
  const newDbPath = getDbPath();
  if (fs.existsSync(newDbPath)) return { migrated: false };

  // 探查旧路径
  const oldDir = path.join(process.env.APPDATA, 'construction-mgmt-tool');
  const oldDbPath = path.join(oldDir, 'db', 'construction.db');
  if (!fs.existsSync(oldDbPath)) return { migrated: false }; // 全新安装

  // 弹模态
  const { response } = await dialog.showMessageBox({
    type: 'question',
    buttons: ['迁移', '跳过'],
    defaultId: 0,
    cancelId: 1,
    title: '检测到旧数据',
    message: `检测到 APPDATA 下的旧数据(${oldDir}),是否迁移到新位置?`,
    detail: '迁移会复制数据库和图片到当前安装目录的 data/ 子目录,完成后旧数据保留可手动删除。',
  });
  if (response !== 0) return { migrated: false };

  // 复制 db
  fs.mkdirSync(getDbDir(), { recursive: true });
  fs.cpSync(path.join(oldDir, 'db'), getDbDir(), { recursive: true });

  // 复制 files
  const oldFilesDir = path.join(oldDir, 'files');
  if (fs.existsSync(oldFilesDir)) {
    fs.mkdirSync(getFilesDir(), { recursive: true });
    fs.cpSync(oldFilesDir, getFilesDir(), { recursive: true });
  }

  // 改写 attachments.file_path 绝对 → 相对
  // 注:此操作发生在 initDatabase() 之前,直接用 sql.js 重新打开复制过来的 db,
  // 批量 UPDATE 后 export() + fs.writeFileSync 写回。绕开 database.js 的 run() 封装,
  // 因此不受 "lastInsertRowid 在 export() 后被重置" 的影响(那是 run() 路径的陷阱)。
  await rewriteAttachmentPathsToRelative(oldDir);

  // 写标记文件
  fs.writeFileSync(
    path.join(getDataDir(), '.migrated-from-appdata'),
    JSON.stringify({ from: oldDir, at: new Date().toISOString() })
  );

  // 弹完成
  const stats = { /* 复制的图片数、记录数 */ };
  await dialog.showMessageBox({
    type: 'info',
    title: '迁移完成',
    message: `已将旧数据迁移到新位置。${stats.imageCount} 张图片,${stats.recordCount} 条记录。`,
  });

  return { migrated: true, ...stats };
}
```

`rewriteAttachmentPathsToRelative` 流程:用 sql.js 打开刚复制过来的 db,`SELECT file_path FROM attachments`,对每条把 `oldDir + '\\files\\'` 或 `oldDir + '/files/'` 前缀替换为 `files/`,然后 `UPDATE`。注意**必须**在 `saveDb()` 之前抓 `lastInsertRowid`/`getRowsModified`(沿用 `database.js` 现有的 `run()` 封装,但这是 db 重写场景,可以直接用 `db.exec` 批量执行)。

### 5.6 electron-builder 配置(`package.json`)

```jsonc
"build": {
  "appId": "com.construction-mgmt-tool",
  "productName": "智慧工地项目管理工具",
  "files": [
    "dist/**/*",
    "node_modules/**/*",
    "package.json"
  ],
  "directories": { "output": "release" },
  "win": {
    "target": [{ "target": "nsis", "arch": ["x64"] }],
    "icon": null
  },
  "extraResources": [
    { "from": "src/templates", "to": "templates" }
  ],
  "nsis": {
    "oneClick": false,
    "perMachine": false,                      // 关键:不需管理员
    "allowToChangeInstallationDirectory": true,
    "defaultInstallDir": "D:\\智慧工地项目管理工具",  // 关键
    // D 盘不存在 → electron-builder 不原生支持 fallback,见 §7
  },
  "publish": [
    { "provider": "github", "owner": "<OWNER>", "repo": "construction-mgmt-tool" }
  ]
}
```

- `<OWNER>` 在 commit 前由 `npm pkg set build.publish[0].owner=<github-user>` 注入,本设计文档用占位符。
- `publish` 字段仅当 `electron-builder --publish` 被调用时生效;手动 `gh release` 不需要。

### 5.7 `.gitignore`(新增,仓库根)

```
node_modules/
dist/
release/
data/
.env
.env.*
.DS_Store
.vscode/
.idea/
*.log
```

`data/` 必须忽略——开发期每次跑会重建;`.migrated-from-appdata` 也在这个目录下,顺带忽略。

## 6. GitHub 仓库 & Release 流程

### 6.1 仓库初始化(本地 + 远端)

```bash
# 1) 本地:补 .gitignore,commit 当前 WIP
git add .gitignore
git commit -m "chore: add .gitignore (ignore build outputs and dev data)"

# 2) 配发布 owner
npm pkg set build.publish[0].owner=<github-user>
git add package.json
git commit -m "chore: set electron-builder publish owner"

# 3) 远端:在 GitHub 上手动建私有仓 construction-mgmt-tool
gh repo create construction-mgmt-tool --private --source=. --remote=origin --push
#  或手动:git remote add origin git@github.com:<user>/construction-mgmt-tool.git && git push -u origin main
```

### 6.2 Release 发布流程

```bash
# 1) 升版本(在 package.json 改 version 字段)
# 2) 构建
npm run dist
# 产物: release/智慧工地项目管理工具 Setup x.y.z.exe

# 3) 推 tag
git tag v<x.y.z>
git push origin v<x.y.z>

# 4) 发 Release
gh release create v<x.y.z> "release/智慧工地项目管理工具 Setup x.y.z.exe" \
  --repo <user>/construction-mgmt-tool \
  --title "v<x.y.z>" \
  --notes "## 更新内容\n- ..."
```

### 6.3 私密仓 + 分享给别人的限制(必须告知用户)

| 设置 | 行为 |
|------|------|
| 仓库私有 + Release 资产默认 | 仅协作者可见可下载 |
| 仓库私有 + "Allow download of release assets by anyone" 打开 | 任何持有 Release URL 的人可下载(无需账号) |
| 仓库公开 | 所有人都能浏览代码、下载 Release |

**推荐配置**:
- 仓库保持私有
- 仓库设置 → General → "Allow users to download release assets without a GitHub account" 打开
- 分享时把 Release 的 release URL 发给对方即可,对方点链接直接下,不用 GitHub 账号、看不到源码

## 7. 风险与兜底

| 风险 | 触发场景 | 兜底 |
|------|----------|------|
| D 盘不存在 | 接收方机器只有 C 盘 | electron-builder NSIS `defaultInstallDir` 不原生支持运行时探测。我们用两层处理:(a) 安装向导首页文案写"推荐 D 盘根目录,如不存在可改为 C:\Users\<你>\智慧工地项目管理工具";(b) `paths.js` 在启动时再 `isDataDirWritable()` 探测,失败时主进程 `dialog.showErrorBox` 弹明确错误让用户重装或改路径。 |
| 安装到 Program Files(管理员路径) | 用户手动改成 Program Files | `perMachine: false` + `isDataDirWritable()` 探测,失败报错,不静默写 APPDATA。 |
| 旧数据存在但用户点跳过 | 用户在新位置想从零开始 | 跳过则按全新库创建,旧 APPDATA 数据保留不动,用户可后续从"设置"手动导入(本设计**不实现**设置导入 UI,留待后续) |
| 迁移中复制失败 | 磁盘满 / 权限 | `ensureMigrated` 用 `try/catch` 包住三步(复制 db / 复制 files / 改写路径),任一步抛错则:删 `data/`(已建的全部)、重新 `mkdirSync` 空目录、抛错给 `main.js` 弹 `dialog.showErrorBox`,主进程不退出,等用户重试或选择跳过(走"全新安装"分支)。 |
| 附件路径改写后部分行匹配不上 | 路径格式因编码/分隔符不一致 | `rewriteAttachmentPathsToRelative` 用 `path.normalize` + `toLowerCase` 兼容,日志输出未匹配的 row id 供排查。 |
| 私密仓 Release 默认不可下载 | 别人拿不到安装包 | §6.3 表格里写明,实施时开"匿名下载 Release 资产"。 |
| GitHub 账号/凭证未配 | 首次 push 失败 | 文档里写明 `gh auth login` 步骤,不在本设计里跑。 |
| electron 资源目录冲突 | 打包后 `path.dirname(app.getPath('exe'))` 不一定是 installDir 顶端(可能有 ProgramData 子目录) | 实测后调整 `getInstallDir()`;必要的话加 `if (app.isPackaged) walk up until find resources/`,最简情况 `path.dirname` 已够。 |

## 8. 测试

### 8.1 单元测试 `src/__tests__/paths.test.js`(新增)

- `getInstallDir()` 在 `app.isPackaged=true` 时返回 `path.dirname(app.getPath('exe'))`
- `getInstallDir()` 在 `app.isPackaged=false` 时返回 `app.getAppPath()` 的祖父目录
- `getDataDir()` = `getInstallDir() + 'data'`
- `resolveAttachmentPath('files/x.jpg')` → 绝对路径且以 data 结尾
- `resolveAttachmentPath('C:/abs/x.jpg')` → 原样返回
- `isDataDirWritable()` 在临时目录 + 临时目录不存在 / 已存在 两种情况下行为

### 8.2 迁移集成测试 `src/__tests__/migrate.test.js`(新增)

- setup:伪造 APPDATA 目录 + db + 3 张图 + attachments 表有 2 条绝对路径
- act:调 `ensureMigrated()`(在测试中 mock `dialog.showMessageBox` 总是返回 0)
- assert:
  - `data/db/construction.db` 存在,内容与旧库一致
  - `data/files/` 包含原 3 张图
  - 2 条 attachment 的 file_path 都被改成 `files/xxx.jpg` 形式
  - `.migrated-from-appdata` 存在,JSON 包含 from 字段
- 反向测试:无旧库时 `migrated: false`,新位置保持空

### 8.3 现有测试

- `database.migration-v*.test.js` 不动(只测 sql 迁移,跟存储路径无关)
- `ContractDetail.test.jsx`、`scenario-*.test.jsx` 不动
- Jest 跑全量验证: `npm test`

### 8.4 手工验收清单

- [ ] dev 模式启动 → data/ 出现在仓库根 → 写一条合同 → 重启数据在
- [ ] `npm run dist` → 安装包生成在 release/
- [ ] 安装到 `D:\智慧工地项目管理工具\`(模拟 D 盘存在)→ 启动 → data/ 在 D: 下
- [ ] 安装到 `C:\Users\<u>\智慧工地项目管理工具\`(模拟 D 盘不存在)→ 启动 → data/ 在用户目录下 → 写数据成功
- [ ] 复制一份已安装目录到另一台机器 → 运行 → 数据完整
- [ ] 准备一个含旧库的环境 → 启动 → 弹模态 → 确认迁移 → 新位置数据完整
- [ ] 推 GitHub 远端 → 验证 .gitignore 没误提交 node_modules / dist / data
- [ ] `gh release create` → 验证 Release 资产可下载

## 9. 实施拆分(交给 writing-plans 阶段细化)

1. 新增 `src/main/paths.js` + `src/main/migrate.js` + 改造 `database.js` / `ipc-handlers.js` / `main.js`
2. 新增 `.gitignore`
3. 改造 `package.json` 的 `build` 字段(NSIS + publish)
4. 新增 `src/__tests__/paths.test.js` + `migrate.test.js`
5. 配 GitHub 远端 + 首次 push(commit 当前 WIP)
6. 跑 `npm run dist` 生成安装包
7. `gh release create` 推 Release

## 10. 不在范围(后续议题)

- 自动更新(应用内检测新版本)
- 跨平台打包(macOS / Linux)
- macOS `~/Library/Application Support` 适配
- 多用户/多工作区
- 把现有 WIP 拆成多个原子 commit(可在 §6.1 之前手动做)
