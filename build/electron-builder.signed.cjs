/**
 * build/electron-builder.signed.cjs — 签名版打包配置（R7 脚手架）
 *
 * 默认的 `npm run dist` **不签名**：没有证书时也能正常出包（只是会被
 * Windows SmartScreen 拦一下，用户需「更多信息 → 仍要运行」）。
 *
 * 需要发布正式版本、且手里有代码签名证书（.pfx）时，用：
 *
 *   $env:WIN_CERT_FILE = 'D:\certs\company.pfx'
 *   $env:WIN_CERT_PASSWORD = '证书密码'
 *   npm run dist:signed
 *
 * 这里不把 certificateFile 写死进 package.json，是因为 electron-builder 的
 * `${env.X}` 宏在环境变量缺失时会直接抛错（InvalidConfigurationError），
 * 那样会让"没有证书也要能出包"的默认流程直接挂掉。
 * 所以：默认配置不带证书 → 签名配置单独一个文件，按需启用。
 *
 * R7 红线：对外发布前必须配置签名证书；确未配置时必须在发布说明中
 * 明确告知用户需手动放行 SmartScreen，不得默认「先发了再说」。
 */

const pkg = require('../package.json');

module.exports = (request) => {
  const config = JSON.parse(JSON.stringify(pkg.build));

  // 证书文件（.pfx / .p12）—— 必须通过环境变量传入，不入库、不进版本历史
  config.win = config.win || {};
  config.win.certificateFile = '${env.WIN_CERT_FILE}';

  // 证书密码：未设置时不写 password 字段（宏在变量缺失时会抛错）
  if (process.env.WIN_CERT_PASSWORD) {
    config.win.signtoolOptions = {
      ...(config.win.signtoolOptions || {}),
      password: '${env.WIN_CERT_PASSWORD}',
    };
  }

  // 签名包单独输出目录，避免和未签名包混在一起
  config.directories = {
    ...(config.directories || {}),
    output: 'release-signed',
  };

  return config;
};
