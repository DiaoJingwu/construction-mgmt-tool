const path = require('path');
const { initInMemory, query, run, close, setInitSqlPath, runMigrations } = require('../main/database');

beforeAll(() => {
  setInitSqlPath(path.join(__dirname, '..', 'main', 'init.sql'));
});

beforeEach(async () => {
  await initInMemory();
});

afterEach(() => {
  close();
});

describe('Migration v3 — contract metadata columns', () => {
  const V3_COLUMNS = [
    'contract_no', 'client_name', 'signing_org',
    'delivery_address', 'contact_person', 'our_rep', 'project_overview',
  ];

  test('adds all 7 metadata columns when migrating from v2', () => {
    // Simulate v2 state: set version to 2
    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (2)');

    // Run the migration
    runMigrations();

    // Verify version bumped to 9 (v3 → v4 → v5 → v6 → v7 → v8 → v9 migrations also run)
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(9);

    // Verify all 7 columns exist
    const tableInfo = query('PRAGMA table_info(contracts)');
    const columnNames = tableInfo.map(r => r.name);
    for (const col of V3_COLUMNS) {
      expect(columnNames).toContain(col);
    }
  });

  test('is idempotent — does not fail when run multiple times', () => {
    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (2)');

    // Run twice
    runMigrations();
    runMigrations();

    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(9);
  });

  test('new columns default to NULL', () => {
    run('INSERT INTO contracts (name) VALUES (?)', ['测试合同']);

    // Run migration to ensure columns exist
    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (2)');
    runMigrations();

    const contract = query('SELECT * FROM contracts WHERE id = 1');
    expect(contract).toHaveLength(1);
    for (const col of V3_COLUMNS) {
      expect(contract[0][col]).toBeNull();
    }
  });
});
