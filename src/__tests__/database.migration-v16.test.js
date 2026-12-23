/**
 * Migration v16 — 项目文件加「文件大小」列
 *
 * 迁移内容：project_files.file_size（ALTER TABLE ADD COLUMN INTEGER，可空）
 *          + project_files.is_favorite（ALTER TABLE ADD COLUMN INTEGER NOT NULL DEFAULT 0）。
 *  - 表已发布（v12 建表），改列只能走 ALTER —— 改 v12 的建表语句对老库无效
 *    （CREATE TABLE IF NOT EXISTS 在表已存在时静默跳过）
 *  - 新库走 init.sql（已带 file_size 列）→ 迁移判到列存在就跳过，两边结构一致
 *  - 列可空：存量记录没有大小 → NULL，界面显示「—」
 *  - 幂等：重复跑迁移不重复加列、不重复写版本行
 */
const path = require('path');
const { initInMemory, query, run, close, setInitSqlPath, runMigrations } = require('../main/database');

beforeAll(() => {
  setInitSqlPath(path.join(__dirname, '..', 'main', 'init.sql'));
});

beforeEach(async () => {
  await initInMemory();
  run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
});

afterEach(() => {
  close();
});

/** 造一个「已经是 v15」（project_files 表存在但没有 file_size 列）的状态，再跑迁移。 */
function simulateV15() {
  run('DELETE FROM db_version');
  run('INSERT INTO db_version (version) VALUES (15)');
  run('DROP TABLE project_files');
  run(`CREATE TABLE project_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_id INTEGER NOT NULL,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_type TEXT NOT NULL,
    remark TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  )`);
  run("INSERT INTO project_files (contract_id, file_name, file_path, file_type) VALUES (1, '旧文件.pdf', 'files/old.pdf', 'pdf')");
}

describe('Migration v16 — 项目文件大小列', () => {
  test('版本号升到 16', () => {
    simulateV15();
    runMigrations();
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(16);
  });

  test('project_files 多出 file_size 与 is_favorite 列', () => {
    simulateV15();
    runMigrations();
    const cols = query('PRAGMA table_info(project_files)').map((c) => c.name);
    expect(cols).toContain('file_size');
    expect(cols).toContain('is_favorite');
  });

  test('存量记录升级后 is_favorite = 0（未收藏）', () => {
    simulateV15();
    runMigrations();
    const row = query('SELECT * FROM project_files WHERE id = 1')[0];
    expect(Number(row.is_favorite)).toBe(0);
  });

  test('升级后可以写入并读回收藏标记', () => {
    simulateV15();
    runMigrations();
    run("UPDATE project_files SET is_favorite = 1 WHERE id = 1");
    const row = query('SELECT is_favorite FROM project_files WHERE id = 1')[0];
    expect(Number(row.is_favorite)).toBe(1);
  });

  test('存量记录升级后 file_size 为 NULL（界面显示「—」）', () => {
    simulateV15();
    runMigrations();
    const row = query('SELECT * FROM project_files WHERE id = 1')[0];
    expect(row.file_name).toBe('旧文件.pdf');
    expect(row.file_size === null || row.file_size === undefined).toBe(true);
  });

  test('升级后可以写入并读回文件大小', () => {
    simulateV15();
    runMigrations();
    run("INSERT INTO project_files (contract_id, file_name, file_path, file_type, file_size) VALUES (1, '新文件.pdf', 'files/new.pdf', 'pdf', 4096)");
    const row = query('SELECT file_size FROM project_files WHERE file_name = \'新文件.pdf\'')[0];
    expect(row.file_size).toBe(4096);
  });

  test('幂等：重复跑迁移不报错、不重复写版本行', () => {
    simulateV15();
    runMigrations();
    runMigrations();
    const cols = query('PRAGMA table_info(project_files)').map((c) => c.name);
    expect(cols.filter((n) => n === 'file_size').length).toBe(1);
    expect(cols.filter((n) => n === 'is_favorite').length).toBe(1);
    const row = query('SELECT COUNT(*) as c FROM db_version WHERE version = 16')[0];
    expect(row.c).toBe(1);
  });

  test('新库（init.sql 建表）本身已带 file_size 列，迁移不重复加列', () => {
    runMigrations();
    const cols = query('PRAGMA table_info(project_files)').map((c) => c.name);
    expect(cols).toContain('file_size');
    expect(cols).toContain('is_favorite');
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(16);
  });
});
