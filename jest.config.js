const path = require('path');

/** 把路径转成安全的正则片段（Windows 路径里的反斜杠在正则里是转义符）。 */
function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 只忽略「rootDir 之下」的嵌套工作树目录。
 *
 * ⚠️ 原来写死 '/\\.worktrees/'：jest 会把忽略模式按平台归一化成反斜杠再当正则用，
 * 于是**工作树自身**的绝对路径（…\\.worktrees\\ui-sticky-contract\\…）也被命中，
 * 在工作树里跑 jest 会得到「No tests found」。
 * 改成以 rootDir（配置文件所在目录 = jest.config.js 所在目录）锚定：
 *   · 在主仓跑 → 命中的正是主仓下的 .worktrees\\*（原意不变）
 *   · 在工作树跑 → 命中的是工作树里（不存在）的嵌套 .worktrees，自己的用例照常被发现
 */
const nestedWorktreesPattern = escapeRegExp(path.join(__dirname, '.worktrees')) + '[\\\\/]';

module.exports = {
  testEnvironment: 'node',
  moduleNameMapper: {
    '\\.css$': 'identity-obj-proxy',
  },
  moduleFileExtensions: ['js', 'jsx', 'mjs', 'json', 'node'],
  transform: {
    '^.+\\.(jsx?|mjs)$': 'babel-jest',
  },
  // astryx 以 ESM 分发（package type: module），默认不转译 node_modules 会解析失败
  transformIgnorePatterns: [
    '/node_modules/(?!(@astryxdesign|@stylexjs|lucide-react|intl-messageformat|@formatjs)/)',
  ],
  setupFiles: ['./jest-setup.js'],
  setupFilesAfterEnv: ['@testing-library/jest-dom'],
  // ⚠️ `.worktrees/` 必须排除：git worktree 目录嵌套在仓库内，
  //    否则 jest 会把工作树里的同名测试也扫进来，与主仓的
  //    jest-setup / mock 基座交叉污染（表现为主仓测试莫名失败）。
  testPathIgnorePatterns: ['/node_modules/', '/dist/', nestedWorktreesPattern],
};
