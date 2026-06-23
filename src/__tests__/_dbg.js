/**
 * @jest-environment jsdom
 */
import fs from 'fs';
import path from 'path';

beforeAll(async () => {
  const initSqlJs = require('sql.js');
  const wasmPath = path.join(
    __dirname, '..', '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'
  );
  const wasmBinary = fs.readFileSync(wasmPath);
  const SQL = await initSqlJs({ wasmBinary });
  global.__SQL__ = SQL;
});

test('debug lastInsertRowid', () => {
  const SQL = global.__SQL__;
  const db = new SQL.Database();
  db.run('CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)');
  db.run('INSERT INTO t (name) VALUES (?)', ['hello']);
  console.log('last_insert_rowid (after insert):', db.exec('SELECT last_insert_rowid() as id'));

  // Use prepare/stmt
  const stmt = db.prepare('SELECT last_insert_rowid() as id');
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  console.log('rows via prepare:', rows);

  // db.run(sql, params) returns void in sql.js
  console.log('db.run returns:', db.run('INSERT INTO t (name) VALUES (?)', ['world']));

  // getRowsModified
  console.log('getRowsModified:', db.getRowsModified());

  // Try again
  const rows2 = [];
  const stmt2 = db.prepare('SELECT last_insert_rowid() as id');
  while (stmt2.step()) rows2.push(stmt2.getAsObject());
  stmt2.free();
  console.log('rows via prepare after 2nd insert:', rows2);
  db.close();
});
