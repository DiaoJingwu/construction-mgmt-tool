const path = require('path');
const { initInMemory, query, close, setInitSqlPath, runMigrations } = require('../main/database');

beforeAll(() => {
  setInitSqlPath(path.join(__dirname, '..', 'main', 'init.sql'));
});

beforeEach(async () => {
  await initInMemory();
});

afterEach(() => {
  close();
});

describe('Migration v7 — shipments delivery_date / service_entry_date', () => {
  const V7_COLUMNS = ['delivery_date', 'service_entry_date'];

  test('adds two date columns when migrating from v6', () => {
    // Simulate v6 state
    query('DELETE FROM db_version');
    const inserted = query('INSERT INTO db_version (version) VALUES (6) RETURNING version');
    expect(inserted).toBeDefined();

    runMigrations();

    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(10);

    const tableInfo = query('PRAGMA table_info(shipments)');
    const columnNames = tableInfo.map(r => r.name);
    for (const col of V7_COLUMNS) {
      expect(columnNames).toContain(col);
    }
  });

  test('is idempotent — does not fail when run multiple times', () => {
    query('DELETE FROM db_version');
    query('INSERT INTO db_version (version) VALUES (6)');

    runMigrations();
    runMigrations();

    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(10);
  });

  test('new columns default to NULL on existing rows', () => {
    query("INSERT INTO contracts (name) VALUES ('测试合同')");
    query(`INSERT INTO shipments (contract_id, record_date) VALUES (1, '2026-01-15')`);

    query('DELETE FROM db_version');
    query('INSERT INTO db_version (version) VALUES (6)');
    runMigrations();

    const row = query('SELECT * FROM shipments WHERE id = 1');
    expect(row).toHaveLength(1);
    expect(row[0].delivery_date).toBeNull();
    expect(row[0].service_entry_date).toBeNull();
  });
});
