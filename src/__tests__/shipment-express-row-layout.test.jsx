/**
 * @jest-environment jsdom
 */
/**
 * 渲染层 · 发货编辑弹窗的运单行布局（回归）
 *
 * 背景：1.4.0 加「备注」字段时，global.css 里新增了
 *   .pending-upload-item { display:flex; flex-direction:column; gap }
 * 而文件后面原有的
 *   .pending-upload-list li, .pending-upload-item { ... }
 * 没有覆盖 flex-direction → 两条规则叠加后 flex-direction 变成 column，
 * 把发货编辑弹窗里复用同名 class 的运单行也一起变成竖排（单号 / 货物摘要 /
 * 三个按钮竖着排、居中），占掉一大块高度。
 *
 * 现在：运单行改用抽屉同一套 express-row 结构（一个运单一行、按钮横排），
 * 项目文件的「文件名 + 备注」竖排容器换成专属 class pending-upload-fields。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

function parseRules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  clean.split('}').forEach((chunk) => {
    const i = chunk.indexOf('{');
    if (i < 0) return;
    const selector = chunk.slice(0, i).trim();
    if (!selector) return;
    const decls = {};
    chunk.slice(i + 1).split(';').forEach((d) => {
      const j = d.indexOf(':');
      if (j < 0) return;
      decls[d.slice(0, j).trim()] = d.slice(j + 1).trim();
    });
    rules.push({ selector, decls });
  });
  return rules;
}

const RULES = parseRules(CSS);
function rule(selector) {
  const hit = RULES.find((r) => r.selector === selector);
  return hit ? hit.decls : {};
}

describe('渲染层 · 发货编辑弹窗的运单行（一行一条）', () => {
  const contractId = 1;
  const contractItems = [{ id: 1, name: '塔式起重机', spec: 'QTZ80', quantity: 10, is_supplement: 0 }];

  const setup = () => {
    jest.clearAllMocks();
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT * FROM shipments')) {
        return [{ id: 1, record_date: '2026-12-08', remark: 'SF-2026-1208', customer_confirmed: 0 }];
      }
      if (sql.includes('FROM shipment_express')) {
        return [
          { id: 10, shipment_id: 1, express_no: 'SF1234567890', carrier: '顺丰', remark: '', item_id: 1, express_qty: 2, name: '塔式起重机', spec: 'QTZ80' },
          { id: 11, shipment_id: 1, express_no: 'YT5566778899', carrier: '', remark: '', item_id: 2, express_qty: 15, name: '监控立杆', spec: '' },
        ];
      }
      if (sql.includes('SELECT * FROM contract_items WHERE id = ?')) {
        return [{ id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', quantity: 10, unit_price: 100, is_supplement: 0 }];
      }
      if (sql.includes('SUM(si.quantity) FROM shipment_items')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
        return [{ id: 1, item_id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', contract_qty: 10, quantity: 2, cumulative: 2 }];
      }
      if (sql.includes('SELECT * FROM attachments')) return [];
      if (sql.includes('SELECT contact_phone')) return [{ contact_phone: '13812345678' }];
      return [];
    });
    window.api.express.openTracking.mockResolvedValue({ url: 'https://www.kuaidi100.com/chaxun?nu=SF1234567890' });
  };

  const openEditModal = async () => {
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await screen.findByTestId('shipment-table');
    const table = screen.getByTestId('shipment-table');
    fireEvent.click(within(table).getAllByRole('button', { name: '编辑' })[0]);
    await screen.findByText('编辑发货');
    return screen.getByText('编辑发货').closest('.modal-content');
  };

  it('每个运单一行：单号 + 货物摘要 + 编辑/查物流/删除 三个按钮横排同一行', async () => {
    setup();
    const modal = await openEditModal();

    const rows = modal.querySelectorAll('.express-row');
    expect(rows.length).toBe(2);

    const first = rows[0];
    // 单号、关联货物摘要都在同一个运单行容器里
    expect(within(first).getByText('SF1234567890')).toBeInTheDocument();
    expect(within(first).getByText('塔式起重机 ×2')).toBeInTheDocument();
    // 公司（carrier）存在 → 与抽屉同一口径显示
    expect(within(first).getByText('顺丰')).toBeInTheDocument();

    // 三个按钮在同一个 express-actions 容器里横排
    const actions = first.querySelector('.express-actions');
    expect(actions).toBeTruthy();
    expect(within(actions).getByRole('button', { name: '编辑' })).toBeInTheDocument();
    expect(within(actions).getByRole('button', { name: '查物流' })).toBeInTheDocument();
    expect(within(actions).getByRole('button', { name: '删除' })).toBeInTheDocument();

    // 第二个运单同样一行
    const second = rows[1];
    expect(within(second).getByText('YT5566778899')).toBeInTheDocument();
    expect(within(second).getByText('监控立杆 ×15')).toBeInTheDocument();
    expect(second.querySelector('.express-actions')).toBeTruthy();
  });

  it('运单区不再用 pending-upload-* 竖排容器（不会再退化回竖排）', async () => {
    setup();
    const modal = await openEditModal();
    expect(modal.querySelector('.pending-upload-list')).toBeNull();
    expect(modal.querySelector('.pending-upload-item')).toBeNull();
    expect(modal.querySelectorAll('.express-row-list').length).toBe(1);
  });

  it('运单行里的「查物流」仍然走 express:openTracking', async () => {
    setup();
    const modal = await openEditModal();
    const actions = modal.querySelector('.express-row .express-actions');
    fireEvent.click(within(actions).getByRole('button', { name: '查物流' }));
    await waitFor(() => {
      expect(window.api.express.openTracking).toHaveBeenCalledWith({ id: 10 });
    });
  });
});

describe('样式契约 · 一个 class 不再承担两种布局', () => {
  it('运单行是 grid 行式布局（单号 | 公司 | 货物 | 操作）', () => {
    expect(rule('.express-row')['display']).toBe('grid');
    expect(rule('.express-row')['grid-template-columns']).toBe('168px 78px 1fr auto');
    expect(rule('.express-actions')['display']).toBe('flex');
    expect(rule('.express-row-list')['flex-direction']).toBe('column');
  });

  it('项目文件「文件名 + 备注」竖排容器用专属 class', () => {
    expect(rule('.pending-upload-fields')['flex-direction']).toBe('column');
    expect(rule('.pending-upload-fields')['gap']).toBe('var(--space-2)');
    // 旧的双语义 class 已从样式里彻底移除
    expect(RULES.find((r) => r.selector.includes('.pending-upload-item'))).toBeUndefined();
    expect(RULES.find((r) => r.selector.includes('.pending-upload-list'))).toBeUndefined();
  });
});
