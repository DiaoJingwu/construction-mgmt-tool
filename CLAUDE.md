# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

智慧工地项目管理工具 — a local desktop Electron + React app for managing construction contracts, tracking shipment/installation progress, and recording outsourced labor costs. All data is stored locally in SQLite with no cloud dependency.

## Commands

```bash
# Build all targets (main process, preload, renderer)
npm run build

# Start the app (builds then launches Electron)
npm run start

# Development mode (sets NODE_ENV=development, opens DevTools)
npm run dev

# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Package for distribution
npm run pack
npm run dist
```

To run a single test file: `npx jest src/__tests__/database.test.js`

## Architecture

### Process Model

```
┌──────────────────────────────────────────────────────┐
│ Main Process (src/main/)                             │
│  main.js        → Electron app lifecycle, window mgmt│
│  preload.js     → contextBridge API (window.api)     │
│  ipc-handlers.js → IPC handler registration          │
│  database.js    → SQLite via sql.js (not native)     │
│  init.sql       → Schema DDL                         │
├──────────────────────────────────────────────────────┤
│ Renderer Process (renderer/)                         │
│  index.js       → React entry point                  │
│  App.jsx        → HashRouter, 2 routes               │
│  pages/          → Dashboard, ContractDetail         │
│  components/    → Tabs & reports                     │
│  styles/global.css → All UI styles (single CSS file) │
└──────────────────────────────────────────────────────┘
```

**Security**: `contextIsolation: true`, `nodeIntegration: false`. The renderer can only access `window.api.{db, file, dialog}` exposed via preload.

### Routes

| Path | Component | Description |
|------|-----------|-------------|
| `#/` | Dashboard | Project overview with stats, progress bars, recent activity |
| `#/contract/:id` | ContractDetail | 6-tab contract detail page |

### Database (sql.js — NOT better-sqlite3)

The design doc references `better-sqlite3`, but the implementation uses **sql.js** (pure JS SQLite via Emscripten). This means:
- No native module rebuilding needed — `sql.js` is declared as `externals` in webpack main config
- The DB file lives at `%APPDATA%/construction-mgmt-tool/db/construction.db`
- WAL mode enabled; PRAGMA foreign_keys = ON
- Tests use `initInMemory()` to avoid touching disk

⚠️ **sql.js gotcha**: `db.export()` resets **both** `last_insert_rowid()` and `getRowsModified()` to 0. In `run()`, capture these values **before** calling `saveDb()`. InMemory tests never catch this because `saveDb()` is a no-op — write tests against `initDatabase()` with a temp APPDATA dir to exercise the real saveDb path.

### Data Model (9 tables)

```
contracts ──→ contract_items
contracts ──→ shipments ──→ shipment_items ──→ contract_items
contracts ──→ installations ──→ installation_items ──→ contract_items
contracts ──→ outsource_orders (is_settled) ──→ outsource_items (remark)
attachments (polymorphic: source_type + source_id, used by shipments/installations/outsource)
db_version (migration tracking)
```

Key invariants:
- **Install ≤ Ship**: Installation quantity cannot exceed shipped quantity (warning on violation)
- **Cascade delete**: Deleting a contract cascades to all child records via FK
- **contract_amount** is auto-calculated as Σ(contract_items.total_price)
- **Item markers** (is_supplement) are three-state: 0=regular, 1=outside-contract (合同外, blue bg `#e3f2fd`, "外:" prefix), 2=supplement (增补, yellow bg `#fffde7`, "补:" prefix). Always grouped in `ORDER BY CASE is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, sort_order, id` (regular first, supplement second, outside-contract last). sort_order is per-group (regular 1..N, supplement 1..M, outside-contract 1..K). Display uses `idx+1` for consecutive numbering across the flat list. When is_supplement changes from 1→2 (外转补), sort_order is recalculated to go after existing supplement items.

### Database Migrations

`database.js` has a `runMigrations()` function called on existing DBs (new DBs get full `init.sql`). Migrations are version-tracked via `db_version` table and guarded by `PRAGMA table_info` column-exists checks. Current version: 5 (v2 adds `outsource_items.remark` + `outsource_orders.is_settled`; v3 adds 7 contract metadata columns: `contract_no`, `party_a`, `party_b`, `signing_date`, `start_date`, `end_date`, `acceptance_standard`; v4 converts is_supplement=1→2 to free value 1 for "合同外" marker; v5 adds `outsource_orders.installation_id` FK with UNIQUE INDEX, linking outsource orders to installations with `ON DELETE SET NULL`).

### Preload API (`window.api`)

```js
window.api.db.query(sql, params)          // SELECT → rows array
window.api.db.run(sql, params)            // INSERT/UPDATE/DELETE → { changes, lastInsertRowid }
window.api.file.selectFiles(type)         // 'image' | 'pdf' | 'document' | 'all' → file paths
window.api.file.saveFile(src)             // copy to app data → dest path
window.api.file.readFile(path)            // → { data: base64, ext }
window.api.file.deleteFile(path)
window.api.dialog.selectExcel()           // → file path or null
window.api.excel.generateWorkbook(opts)   // { sheets, defaultName } → saved path
window.api.excel.parseWorkbook(filePath)  // → 2D array
window.api.excel.generateRequisition(opts)// { shipmentId, contractId } → saved path (请购单)
window.api.word.generateConfirmation(opts)// { shipmentIds, contractId } → saved path (到货确认单)
window.api.word.generateAcceptance(opts)  // { installationIds, contractId } → saved path (项目验收单)
window.api.contract.update(opts)          // partial update contract metadata
window.api.shell.openPath(filePath)       // open file with OS default app
```

### Webpack Config

Single `webpack.config.js` exports an array of **3 configs**:
1. **mainConfig** — target `electron-main`, entry `src/main/main.js`
2. **preloadConfig** — target `electron-preload`, entry `src/main/preload.js`
3. **rendererConfig** — target `web`, entry `renderer/index.js`, outputs to `dist/renderer/`

### Testing

- Jest with `testEnvironment: 'node'`
- `jest-setup.js` mocks the entire `window.api` bridge with Jest fns
- `@testing-library/jest-dom` set up in `setupFilesAfterEnv`
- CSS imports mapped via `identity-obj-proxy`
- Test files live in `src/__tests__/` (NOT colocated)

### State Management

No Redux or external state library. Each component manages its own state via `useState`/`useCallback`. Parent-child communication uses prop callbacks (`onDataChange`) to trigger parent reloads.

### Feature Implementation Status

Working:
- Contract item list — Excel import (scenario 3.7) and Excel export (scenario 3.8)
- ShipmentsTab — cards show device names×quantities (e.g. 摄像头×4、交换机×2) and up to 4 image thumbnails; detail-modal with in-app ImageViewer (replaces OS viewer for images), PDF upload, customer confirmation; per-card 请购单 (Excel) export; toolbar 导出到货确认单 (Word) with multi-select
- InstallationsTab — same card device names + thumbnails + in-app ImageViewer pattern as ShipmentsTab; toolbar 导出项目验收单 (Word) with multi-select
- ImageViewer component — reusable lightbox loads images as base64 via `readFile`, supports arrow key nav, preloads adjacent, Escape/backdrop close
- OutsourceTab — card+detail-modal with image gallery (click & drag-drop), PDF upload, settlement toggle, Excel import/export from detail modal; optional installation record linking (one-to-one via UNIQUE INDEX) with device summary in card and detail modal, install selector modal for picking unlinked installations
- Contract metadata editing — 7-field modal (contract_no, party_a, party_b, signing_date, start_date, end_date, acceptance_standard)
- Two-layer delete confirmation — requires typing full contract name to delete
- Database migrations — `runMigrations()` in database.js handles schema evolution (current v5)

Stub (button exists, no `onClick` — see `docs/测试场景与成功标准.md` §"已知的「未实现」清单"):
- ShipmentReport / InstallReport "导出Excel" buttons (B4, B5)
- Date range filtering on records (B9)
- Contract status switching (进行中/已完成) — UI entirely missing (B7)

Design choice (not a bug):
- Installation > Shipped quantity: shows red "超出!" label but does **not** block save (B10 — needs product confirmation)
