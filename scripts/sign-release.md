# 发布与代码签名指南（R7）

本项目当前**没有**代码签名证书。因此：

- `npm run dist` 产出的是**未签名**安装包 → Windows SmartScreen 会拦一下，
  用户需要点「更多信息 → 仍要运行」。
- 正式对外发布前，建议按本文件配置签名证书。

---

## 一、拿到证书

三种常见来源：

| 来源 | 说明 | 产物 |
|---|---|---|
| 自签名证书 | 自己生成，用于内部试用 / 免 SmartScreen 提示 | `.pfx` + 密码 |
| OV 证书（组织验证） | 付费购买，1~3 年有效期，需企业主体 | `.pfx` + 密码 |
| EV 证书（扩展验证） | 付费购买，硬件令牌（UKey）保管私钥 | 通常由签名服务商代签 |

自签名证书可以用 electron-builder 自带的命令生成（Windows 上需管理员权限）：

```powershell
npx electron-builder create-self-signed-cert --publisherName "公司名"
```

生成的文件默认在 `%LOCALAPPDATA%\electron-builder\certs\`，
包含 `*.pfx` 与 `*.cer`。**私钥密码请自行保管，不要提交进仓库。**

---

## 二、配置环境变量

PowerShell（当前会话）：

```powershell
$env:WIN_CERT_FILE = 'C:\Users\<你>\AppData\Local\electron-builder\certs\xxx.pfx'
$env:WIN_CERT_PASSWORD = '你的证书密码'
```

> ⚠️ 环境变量只在当前 PowerShell 会话有效；关掉窗口就没了。
> 这是有意为之：避免密码落进 `package.json`、`.env` 或 git 历史。

---

## 三、打包

```powershell
npm test              # 先跑全量测试
npm run build         # 编译主进程 / preload / renderer
npm run dist:signed   # 签名打包，产物在 release-signed\
```

`dist:signed` 使用 `build/electron-builder.signed.cjs`，它会：

1. 读取 `package.json` 的 `build` 段作为基础配置（appId / NSIS / publish 等都不变）；
2. 注入 `win.certificateFile = ${env.WIN_CERT_FILE}`；
3. 若设置了 `WIN_CERT_PASSWORD`，再注入 `win.signtoolOptions.password`；
4. 把输出目录切到 `release-signed\`，避免和未签名包混在一起。

---

## 四、验证签名是否生效

```powershell
Get-AuthenticodeSignature 'release-signed\智慧工地项目管理工具 Setup 1.0.5.exe' |
  Select-Object Status, StatusMessage, SignerCertificate
```

`Status` 应为 `Valid`（自签名证书会显示 `UnknownError`/不受信任，
但证书主体和指纹是对的 —— 内部试用可接受，对外分发请用 OV/EV 证书）。

---

## 五、发版到 GitHub Release

```powershell
npm version patch --no-git-tag-version
npm test && npm run build
$env:GH_TOKEN = '<你的 GitHub token>'
npm run dist -- --publish always
```

> 自动更新（electron-updater）从 GitHub Release 拉取安装包，
> **不校验签名**，所以未签名的包也能正常自动更新；
> 签名主要是为了让首次安装时用户少看到一次 SmartScreen 拦截。

---

## 六、没证书也能发的兜底话术（发布说明里必须写）

> 本安装包未做代码签名，Windows 可能弹出「Windows 已保护你的电脑」提示。
> 请点击「更多信息」→「仍要运行」即可继续安装。

**不得**在没签名的情况下悄悄发版而不告知用户。
