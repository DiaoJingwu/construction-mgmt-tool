/**
 * @jest-environment jsdom
 *
 * 记录列表验收用例 —— 2026-12-12 界面改版
 *
 * 覆盖本轮的目标：
 *   1. 发货 / 安装 / 外协记录用通用表格（DataTable）展示，每行一条记录；
 *   2. 列宽按比例（colgroup 百分比 + table-layout: fixed），容器伸缩不溢出；
 *   3. 长文本（尤其备注）省略号截断，悬停浮层显示完整内容；
 *   4. 行内图片可点击进入大图预览；预览是原生 dialog（top layer），不会被弹窗盖住；
 *   5. 附件不在列表里显示（附件列下线），改在只读抽屉里看：
 *      单个下载 + 勾选打包 zip 下载；上传入口在新增/编辑弹窗里。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import InstallationsTab from '../../renderer/components/InstallationsTab';
import OutsourceTab from '../../renderer/components/OutsourceTab';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

/** 去掉注释后按规则块切分（与 modal-action-bar.test.jsx 同法）。 */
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

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
];

const LONG_REMARK = '首批到货说明：外包装有破损，配件缺失两件，已现场与供货方电话确认并登记';

const mockShipments = [
  { id: 1, contract_id: 1, record_date: '2026-01-15', customer_confirmed: 1, remark: LONG_REMARK, created_at: '2026-01-15 10:00' },
  { id: 2, contract_id: 1, record_date: '2026-03-15', customer_confirmed: 0, remark: '', created_at: '2026-03-15 14:00' },
];

const mockShipmentItems = {
  1: [{ id: 1, item_id: 1, quantity: 5, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 5 }],
  2: [{ id: 2, item_id: 1, quantity: 3, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 3 }],
};

const mockAttachments = {
  1: [
    { id: 11, source_type: 'shipment', source_id: 1, file_type: 'image', file_path: 'files/photo.jpg', original_name: '现场照片.jpg' },
    { id: 12, source_type: 'shipment', source_id: 1, file_type: 'pdf', file_path: 'files/confirm.pdf', original_name: '到货确认单.pdf' },
  ],
  2: [],
};

function mockShipmentQueries() {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments;
    if (sql.includes('FROM shipment_items si')) return mockShipmentItems[params?.[0]] || [];
    if (sql.includes('FROM attachments')) return mockAttachments[params?.[0]] || [];
    if (sql.includes('shipment_express')) return [];
    if (sql.includes('contact_phone')) return [{ contact_phone: '13800001234' }];
    return [];
  });
}

describe('记录列表 · 表格化', () => {
  beforeEach(() => {
    window.api.file.readFile.mockReset();
    window.api.file.readFile.mockResolvedValue({ data: 'AAAA', ext: '.jpg' });
    window.api.file.selectFiles.mockReset();
    window.api.file.importFiles.mockClear();
    window.api.file.downloadAttachment.mockClear();
    window.api.file.downloadZip.mockClear();
    global.resetWriteMocks();
  });

  test('发货记录以表格展示，每行一条记录，不再是单据卡片', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    const table = await screen.findByTestId('shipment-table');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(
      Array.from(table.querySelectorAll('tbody tr')).map((tr) => tr.getAttribute('data-record-id'))
    ).toEqual(['1', '2']);
    // 表头：关键字段列都在；数量列与附件列已下线
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent);
    expect(headers).toEqual(expect.arrayContaining(['日期', '备注', '设备明细', '运单', '图片', '状态', '操作']));
    expect(headers).not.toContain('数量');
    expect(headers).not.toContain('附件');
    // 旧的单据卡片不再出现
    expect(document.querySelector('.record-card')).toBeNull();
  });

  test('安装记录以表格展示', async () => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) {
        return [
          { id: 1, contract_id: 1, record_date: '2026-02-20', customer_confirmed: 1, remark: '一期', created_at: '2026-02-20 10:00' },
          { id: 2, contract_id: 1, record_date: '2026-04-10', customer_confirmed: 0, remark: '', created_at: '2026-04-10 14:00' },
        ];
      }
      if (sql.includes('FROM installation_items ii')) return [];
      if (sql.includes('FROM attachments')) return [];
      return [];
    });

    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('installation-table');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(document.querySelector('.record-card')).toBeNull();
  });

  test('外协记录以表格展示', async () => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, is_settled: 0, created_at: '' },
        ];
      }
      if (sql.includes('outsource_items WHERE')) return [];
      if (sql.includes('FROM attachments')) return [];
      return [];
    });

    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('outsource-table');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(document.querySelector('.record-card')).toBeNull();
  });

  test('列宽按比例设置（百分比、合计 100%），表格布局固定', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    const widths = Array.from(table.querySelectorAll('colgroup col')).map((c) => c.style.width);
    expect(widths.length).toBeGreaterThan(3);
    expect(widths.every((w) => /^[\d.]+%$/.test(w))).toBe(true);
    const sum = widths.reduce((s, w) => s + parseFloat(w), 0);
    expect(sum).toBeCloseTo(100);

    // 样式契约：固定列宽 + 单行省略号 + 统一行高
    expect(rule('.datatable')['table-layout']).toBe('fixed');
    expect(rule('.datatable .cell-text')['text-overflow']).toBe('ellipsis');
    expect(rule('.datatable .cell-text')['white-space']).toBe('nowrap');
    expect(rule('.datatable .cell-text')['overflow']).toBe('hidden');
    expect(rule('.datatable td')['height']).toBe('44px');
  });

  test('长文本（备注）以省略号截断，悬停浮层显示完整内容', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const cell = await screen.findByText(LONG_REMARK);
    expect(cell.className).toContain('cell-text');

    fireEvent.mouseEnter(cell);
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent(LONG_REMARK);

    fireEvent.mouseLeave(cell);
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  });

  test('行内图片可点击进入大图预览，预览是原生 dialog（top layer，不会被弹窗盖住）', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByTestId('shipment-table');

    const thumb = document.querySelector('.record-thumb');
    expect(thumb).toBeTruthy();
    fireEvent.click(thumb);

    const viewer = document.querySelector('.image-viewer-overlay');
    expect(viewer).toBeTruthy();
    expect(viewer.tagName).toBe('DIALOG');
    expect(viewer.hasAttribute('open')).toBe(true);
  });

  test('列表里没有附件列，上传入口只在新增/编辑弹窗里', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByTestId('shipment-table');

    // 列表里没有行内附件区
    expect(document.querySelector('.record-attachments')).toBeNull();
    expect(screen.queryByLabelText('上传附件')).toBeNull();

    // 新增弹窗里有拖拽上传区（图片 + 附件）
    fireEvent.click(screen.getByText(/记录发货/));
    await screen.findByText(/发货录入/);
    expect(screen.getByTestId('shipment-image-drop-zone')).toBeInTheDocument();
    expect(screen.getByTestId('shipment-file-drop-zone')).toBeInTheDocument();
  });

  test('抽屉里可单个下载附件（列表不再有附件列）', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[0]);
    const drawer = await screen.findByText(/发货详情/);
    const panel = drawer.closest('.record-drawer-panel');

    fireEvent.click(within(panel).getByLabelText('下载 到货确认单.pdf'));
    await waitFor(() => {
      expect(window.api.file.downloadAttachment).toHaveBeenCalledWith({
        filePath: 'files/confirm.pdf',
        defaultName: '到货确认单.pdf',
      });
    });
    // 抽屉是只读的：没有上传入口
    expect(within(panel).queryByLabelText('上传附件')).toBeNull();
  });

  test('抽屉里附件可多选并打包成 zip 一次下载', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[0]);
    const drawer = await screen.findByText(/发货详情/);
    const panel = drawer.closest('.record-drawer-panel');

    const boxes = within(panel).getAllByRole('checkbox').filter((b) => b.getAttribute('aria-label') !== '全选该表记录');
    expect(boxes.length).toBe(2);
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);

    fireEvent.click(within(panel).getByText(/打包下载/));
    await waitFor(() => {
      expect(window.api.file.downloadZip).toHaveBeenCalledWith({
        entries: expect.arrayContaining([
          expect.objectContaining({ filePath: 'files/photo.jpg', name: '现场照片.jpg' }),
          expect.objectContaining({ filePath: 'files/confirm.pdf', name: '到货确认单.pdf' }),
        ]),
        defaultName: '附件打包.zip',
      });
    });
  });
});
