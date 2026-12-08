module.exports = {
  testEnvironment: 'node',
  moduleNameMapper: {
    '\\.css$': 'identity-obj-proxy',
  },
  transform: {
    '^.+\\.jsx?$': 'babel-jest',
  },
  setupFiles: ['./jest-setup.js'],
  setupFilesAfterEnv: ['@testing-library/jest-dom'],
  // ⚠️ `.worktrees/` 必须排除：git worktree 目录嵌套在仓库内，
  //    否则 jest 会把工作树里的同名测试也扫进来，与主仓的
  //    jest-setup / mock 基座交叉污染（表现为主仓测试莫名失败）。
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/\\.worktrees/'],
};
