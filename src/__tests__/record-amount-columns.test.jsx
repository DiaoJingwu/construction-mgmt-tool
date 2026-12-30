/**
 * @jest-environment jsdom
 *
 * 记录金额：列表金额列 / 弹窗实时合计 / 抽屉合计金额
 *
 * 口径（renderer/utils/recordAmounts.js）：金额 = Σ(明细数量 × contract_items.unit_price)
 * 三处显示的是同一个数，走同一个取值函数。
 *
 * 覆盖：有货物 / 无货物 / 数量为 0 / 改数量后金额跟着变
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import InstallationsTab from '../../renderer/components/InstallationsTab';
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';
import InstallationFormPage from '../../renderer/pages/forms/InstallationFormPage';

const UNIT_PRICE = 325;

const mockContractItem = {
  id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: UNIT_PRICE,
};

const mockShipments = [
  { id: 1, contract_id: 1, record_date: '2026-01-15', customer_confirmed: 1, remark: '有货物', created_at: '2026-01-15 10:00' },
  { id: 2, contract_id: 1, record_date: '2026-02-15', customer_confirmed: 0, remark: '无货物', created_at: '2026-02-15 10:00' },
  { id: 3, contract_id: 1, record_date: '2026-03-15', customer_confirmed: 0, remark: '数量为0', created_at: '2026-03-15 10:00' },
];

// 1 = 有货物；2 = 无货物；3 = 数量为 0
const mockShipmentItems = {
  1: [{ id: 1, shipment_id: 1, item_id: 1, quantity: 5, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 5, cumulative_installed: 2, unit_price: UNIT_PRICE }],
  2: [],
  3: [{ id: 3, shipment_id: 3, item_id: 1, quantity: 0, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 0, cumulative_installed: 0, unit_price: UNIT_PRICE }],
};

const mockInstallations = [
  { id: 1, contract_id: 1, record_date: '2026-01-20', customer_confirmed: 1, remark: '有货物', created_at: '2026-01-20 10:00' },
  { id: 2, contract_id: 1, record_date: '2026-02-20', customer_confirmed: 0, remark: '无货物', created_at: '2026-02-20 10:00' },
  { id: 3, contract_id: 1, record_date: '2026-03-20', customer_confirmed: 0, remark: '数量为0', created_at: '2026-03-20 10:00' },
];

const mockInstallationItems = {
  1: [{ id: 1, installation_id: 1, item_id: 1, quantity: 2, name: '枪机', spec: 'DS-2CD', unit: '台', shipped_qty: 5, cumulative_installed: 2, unit_price: UNIT_PRICE }],
  2: [],
  3: [{ id: 3, installation_id: 3, item_id: 1, quantity: 0, name: '枪机', spec: 'DS-2CD', unit: '台', shipped_qty: 0, cumulative_installed: 0, unit_price: UNIT_PRICE }],
};

function mockQueries() {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments;
    if (sql.includes('SELECT * FROM installations WHERE')) return mockInstallations;
    // 明细行查询（带自己的 WHERE，si2 / ii2 的子查询别名不能抢匹配）
    if (sql.includes('WHERE si.shipment_id = ?')) return mockShipmentItems[params?.[0]] || [];
    if (sql.includes('WHERE ii.installation_id = ?')) return mockInstallationItems[params?.[0]] || [];
    if (sql.includes('FROM contract_items WHERE id')) return [mockContractItem];
    // 编辑态的「累计已发 / 累计已装（排除本记录）」
    if (sql.includes('FROM shipment_items si2')) return [{ total: 0 }];
    if (sql.includes('FROM installation_items ii2')) return [{ total: 0 }];
    if (sql.includes('FROM attachments')) return [];
    if (sql.includes('shipment_express')) return [];
    if (sql.includes('contact_phone')) return [{ contact_phone: '13800001234' }];
    return [];
  });
}

function headersOf(table) {
  return Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent);
}

function rowOf(table, index) {
  return table.querySelectorAll('tbody tr')[index];
}

function cellsOfRow(table, index) {
  return Array.from(rowOf(table, index).querySelectorAll('td'));
}

beforeEach(() => {
  global.resetWriteMocks();
  mockQueries();
  window.api.shell.openPath.mockClear();
});

test('发货记录列表：设备明细后紧跟「发货金额」列，取值 = 本次数量 × 单价', async () => {
  render(<ShipmentsTab contractId={1} items={[mockContractItem]} onDataChange={() => {}} />);
  const table = await screen.findByTestId('shipment-table');

  const headers = headersOf(table);
  expect(headers).toContain('发货金额');
  expect(headers.indexOf('设备明细')).toBe(headers.indexOf('发货金额') - 1);
  // 不再有第二列金额
  expect(headers.filter((h) => h.includes('金额')).length).toBe(1);

  // 有货物：5 × 325 = 1,625
  const row1 = cellsOfRow(table, 0);
  expect(row1[headers.indexOf('发货金额')].textContent).toBe('1,625');
  // 设备明细：主文本是本次数量；⚠️ 对侧累计小字（「已装 2」）已下线
  expect(row1[headers.indexOf('设备明细')].textContent).toContain('枪机 ×5');
  expect(row1[headers.indexOf('设备明细')].textContent).not.toContain('已装');

  // 无货物 / 数量为 0：金额都是 0
  expect(cellsOfRow(table, 1)[headers.indexOf('发货金额')].textContent).toBe('0');
  expect(cellsOfRow(table, 2)[headers.indexOf('发货金额')].textContent).toBe('0');
});

test('安装记录列表：设备明细后紧跟「安装金额」列，取值 = 本次数量 × 单价', async () => {
  render(<InstallationsTab contractId={1} items={[mockContractItem]} onDataChange={() => {}} />);
  const table = await screen.findByTestId('installation-table');

  const headers = headersOf(table);
  expect(headers).toContain('安装金额');
  expect(headers.indexOf('设备明细')).toBe(headers.indexOf('安装金额') - 1);
  expect(headers.filter((h) => h.includes('金额')).length).toBe(1);

  // 有货物：2 × 325 = 650
  const row1 = cellsOfRow(table, 0);
  expect(row1[headers.indexOf('安装金额')].textContent).toBe('650');
  // 设备明细：主文本是本次数量；⚠️ 对侧累计小字（「已发 5」）已下线
  expect(row1[headers.indexOf('设备明细')].textContent).toContain('枪机 ×2');
  expect(row1[headers.indexOf('设备明细')].textContent).not.toContain('已发');

  expect(cellsOfRow(table, 1)[headers.indexOf('安装金额')].textContent).toBe('0');
  expect(cellsOfRow(table, 2)[headers.indexOf('安装金额')].textContent).toBe('0');
});

// 需求③：编辑发货改整页表单——合计金额在明细网格 tfoot（吸底），口径仍是 Σ(数量×单价)
test('发货整页表单：合计金额吸底实时显示，改数量金额跟着变', async () => {
  render(<ShipmentFormPage contractId={1} recordId={1} items={[mockContractItem]} onExit={() => {}} />);

  const totalCell = () => document.querySelector('.pageform-gridwrap tfoot td.sum');

  // 预填的数量 5 → 合计 5 × 325 = 1,625
  await waitFor(() => expect(totalCell()).toBeTruthy());
  expect(totalCell().textContent).toBe('1,625');

  // 改数量为 2 → 合计变成 650
  const qtyInput = document.querySelector('.pageform-gridwrap input[type="number"]');
  fireEvent.change(qtyInput, { target: { value: '2' } });
  await waitFor(() => expect(totalCell().textContent).toBe('650'));

  // 数量改成 0 → 合计 0
  fireEvent.change(qtyInput, { target: { value: '0' } });
  await waitFor(() => expect(totalCell().textContent).toBe('0'));
});

test('发货抽屉：显示这条记录的合计金额', async () => {
  render(<ShipmentsTab contractId={1} items={[mockContractItem]} onDataChange={() => {}} />);
  const table = await screen.findByTestId('shipment-table');

  fireEvent.click(table.querySelectorAll('tbody tr')[0]);
  const drawer = await screen.findByText(/发货详情/);
  const panel = drawer.closest('.record-drawer-panel');

  expect(within(panel).getByText('合计金额')).toBeInTheDocument();
  expect(within(panel).getByText('1,625')).toBeInTheDocument();
});

// 需求③：编辑安装同样整页化——整页合计与只读抽屉合计必须同源
test('安装整页表单与安装抽屉：合计金额同源', async () => {
  render(<InstallationFormPage contractId={1} recordId={1} items={[mockContractItem]} onExit={() => {}} />);
  await waitFor(() => expect(document.querySelector('.pageform-gridwrap tfoot td.sum')).toBeTruthy());
  expect(document.querySelector('.pageform-gridwrap tfoot td.sum').textContent).toBe('650');

  // 抽屉同源断言走列表页（点行打开只读抽屉）
  cleanup();
  mockQueries();
  render(<InstallationsTab contractId={1} items={[mockContractItem]} onDataChange={() => {}} />);
  const table = await screen.findByTestId('installation-table');
  fireEvent.click(table.querySelectorAll('tbody tr')[0]);
  const drawer = await screen.findByText(/安装详情/);
  const panel = drawer.closest('.record-drawer-panel');
  expect(within(panel).getByText('合计金额')).toBeInTheDocument();
  expect(within(panel).getByText('650')).toBeInTheDocument();
});
