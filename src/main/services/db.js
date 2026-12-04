/**
 * services/db.js — 业务层的数据库访问接缝
 *
 * 为什么需要这一层：
 *  - 业务函数（services/*）是纯函数，不直接依赖 electron，便于单测；
 *  - 但它们又必须真正落库，生产环境下最终要走 src/main/database.js；
 *  - 单测时要把"SQL 落点"换成测试自己的 mock，若直接 jest.mock('../database')
 *    会连带污染 database.test.js 等直接测真实 DB 的用例。
 *
 * 所以这里做一层薄转发：生产环境惰性加载真实 database 模块，
 * 测试通过 setImpl() 注入替身，两条路互不干扰。
 */

let impl = null;

/** 取当前生效的数据库实现（惰性加载真实模块）。 */
function target() {
  if (!impl) {
    // eslint-disable-next-line global-require
    impl = require('../database');
  }
  return impl;
}

/**
 * 注入数据库替身（仅测试使用）。
 * @param {{query:Function,run:Function,runInTransaction:Function,transaction:Function}} next
 */
function setImpl(next) {
  impl = next;
}

/** 恢复为真实数据库实现（仅测试使用）。 */
function resetImpl() {
  impl = null;
}

module.exports = {
  setImpl,
  resetImpl,
  getImpl: target,
  query: (...args) => target().query(...args),
  run: (...args) => target().run(...args),
  runInTransaction: (...args) => target().runInTransaction(...args),
  transaction: (fn) => target().transaction(fn),
};
