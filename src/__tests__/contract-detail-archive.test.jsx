/**
 * @jest-environment jsdom
 *
 * 归档项目的合同详情页 —— 只读降级
 *
 *  - 顶部有只读提示条
 *  - 合同清单 Tab：没有「新增清单项」/「导入」，保留「导出」
 *  - 发货 Tab：没有「记录发货」/「导入」
 *  - 验收上传工作台：没有「新增验收上传单」
 *  - 进行中的项目照常显示全部写入口
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

const ARCHIVED_CONTRACT = {
  id: 1, name: '归档项目', contract_no: 'XM-001', client_name: '某建设单位',
  contract_amount: 1000, status: '归档', created_at: '2026-01-15',
};
const ACTIVE_CONTRACT = { ...ARCHIVED_CONTRACT, name: '进行中项目', status: '进行中' };

function setupMocks(contract) {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return [contract];
    if (sql.includes('FROM contract_items')) return [
      { id: 10, contract_id: 1, category: '监控', name: '摄像机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, sort_order: 1, remark: '' },
    ];
    return [];
  });
}

function renderDetail(query = '') {
  return render(
    <MemoryRouter initialEntries={[`/contract/1${query}`]}>
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('归档项目 · 合同详情页只读', () => {
  afterEach(() => { window.api.db.query.mockReset(); });

  test('显示只读提示条', async () => {
    setupMocks(ARCHIVED_CONTRACT);
    renderDetail();
    expect(await screen.findByText('该项目已归档，仅可查看与导出数据。新增、修改、删除操作已停用。')).toBeInTheDocument();
  });

  test('合同清单 Tab 没有写入口，保留导出', async () => {
    setupMocks(ARCHIVED_CONTRACT);
    renderDetail();
    await screen.findByText('该项目已归档，仅可查看与导出数据。新增、修改、删除操作已停用。');

    expect(screen.queryByText('新增清单项')).toBeNull();
    expect(screen.queryByText('导入')).toBeNull();
    expect(screen.queryByText('批量更改标记')).toBeNull();
    expect(screen.getByText('导出')).toBeInTheDocument();
  });

  test('清单行没有编辑 / 删除按钮', async () => {
    setupMocks(ARCHIVED_CONTRACT);
    renderDetail();
    await screen.findByText('该项目已归档，仅可查看与导出数据。新增、修改、删除操作已停用。');

    expect(screen.getByText('摄像机')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull();
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull();
  });

  test('发货 Tab 没有写入口', async () => {
    setupMocks(ARCHIVED_CONTRACT);
    renderDetail('?tab=shipments');
    await screen.findByText('该项目已归档，仅可查看与导出数据。新增、修改、删除操作已停用。');

    expect(screen.queryByText('新增')).toBeNull();
    expect(screen.queryByText('导入')).toBeNull();
  });

  test('验收上传工作台没有写入口', async () => {
    setupMocks(ARCHIVED_CONTRACT);
    renderDetail('?tab=shipment-accept');
    await screen.findByText('该项目已归档，仅可查看与导出数据。新增、修改、删除操作已停用。');

    expect(screen.queryByText('新增验收上传单')).toBeNull();
  });

  test('进行中的项目照常显示写入口，且无只读提示条', async () => {
    setupMocks(ACTIVE_CONTRACT);
    renderDetail();
    await waitFor(() => {
      expect(screen.getByText('新增清单项')).toBeInTheDocument();
    });
    expect(screen.queryByText('该项目已归档，仅可查看与导出数据。新增、修改、删除操作已停用。')).toBeNull();
    expect(screen.getByRole('button', { name: '编辑' })).toBeInTheDocument();
    // ⑦：行级「删除」已下线 —— 删除收进工具栏「批量删除」（作用于勾选行，应用内确认）
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull();
    expect(screen.getByRole('button', { name: /批量删除/ })).toBeInTheDocument();
  });
});
