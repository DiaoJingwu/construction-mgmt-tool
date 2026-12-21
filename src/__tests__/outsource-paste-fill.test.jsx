/**
 * @jest-environment jsdom
 *
 * 外协记录粘贴填充（渲染层）
 *
 * 覆盖：解析后明细行数正确、日期候选写进施工日期、提示显示在文本框下方、
 *       重新解析覆盖前提示一次、既有编辑 / 删除 / 保存流程不受影响。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import OutsourceTab from '../../renderer/components/OutsourceTab';

const PARSED = {
  rows: [
    { category: '设备安装费', name: '球机安装', quantity: 2, unitPrice: 300, amount: 600, remark: '', flags: [] },
    { category: '安装辅材费', name: '网线', quantity: null, unitPrice: null, amount: 150, remark: '含税', flags: [] },
  ],
  hints: [{ level: 'info', text: '解析完成：填入 2 行明细' }],
  dateCandidate: { month: 12, day: 15 },
};

const PARSED_ONE = {
  rows: [
    { category: '设备安装费', name: '枪机安装', quantity: 1, unitPrice: 400, amount: 400, remark: '', flags: [] },
  ],
  hints: [{ level: 'info', text: '解析完成：填入 1 行明细' }],
  dateCandidate: null,
};

function openModal() {
  render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
  fireEvent.click(screen.getByText(/记录外协/));
  screen.getByText(/外协录入/);
}

/** 明细表当前行数（Excel 式网格默认纯文本，没有输入框，按行节点数）*/
function rowCount() {
  return document.querySelectorAll('.outsource-grid tbody tr').length;
}

/** 文本态单元格 / 编辑态输入框 */
function cell(rowIndex, field) {
  return document.querySelector('[data-cell="' + rowIndex + ':' + field + '"]');
}
function editor(rowIndex, field) {
  return document.querySelector('[data-cell-input="' + rowIndex + ':' + field + '"]');
}

/** 粘贴区的【解析】按钮（工具条也有一个同名【解析】占位 → 按 DOM 顺序取第一个）*/
function pasteParseButton() {
  return screen.getAllByRole('button', { name: '解析' })[0];
}

async function paste(text) {
  const area = screen.getByPlaceholderText('把外协单位发来的工作量粘贴到这里');
  fireEvent.change(area, { target: { value: text } });
  fireEvent.click(pasteParseButton());
}

describe('外协记录 · 粘贴填充', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
    window.api.ai.parseWorkload.mockReset();
    window.api.ai.parseWorkload.mockResolvedValue(PARSED);
    window.api.outsource.create.mockClear();
  });

  test('解析后明细行数正确、金额与合计按解析结果算', async () => {
    openModal();
    await paste('球机安装 2*300=600\r\n网线 150');

    await waitFor(() => {
      expect(rowCount()).toBe(2);
    });
    expect(screen.getByText('600')).toBeInTheDocument();
    expect(screen.getByText('150')).toBeInTheDocument();
    // 合计 = 2×300 + 150
    expect(screen.getByText('750')).toBeInTheDocument();
  });

  test('日期候选写进既有【施工日期】字段', async () => {
    openModal();
    await paste('上电工作量 12.15');

    await waitFor(() => {
      expect(document.querySelector('input[type="date"]').value).toBe('2026-12-15');
    });
  });

  test('提示显示在文本框下方', async () => {
    openModal();
    await paste('球机安装 2*300=600');

    await waitFor(() => {
      expect(screen.getByText('解析完成：填入 2 行明细')).toBeInTheDocument();
    });
    expect(screen.getByText(/解析只读这段文字，不会自己保存/)).toBeInTheDocument();
  });

  test('重新解析覆盖前提示一次，确认后明细被覆盖', async () => {
    openModal();
    await paste('球机安装 2*300=600\r\n网线 150');
    await waitFor(() => expect(rowCount()).toBe(2));

    window.api.ai.parseWorkload.mockResolvedValue(PARSED_ONE);
    // 旧【重新解析】按钮已随工具条改版下线；再点粘贴区的【解析】同样走「覆盖前确认」
    fireEvent.click(pasteParseButton());

    // 覆盖确认弹窗出现，点「覆盖」才真的覆盖
    await waitFor(() => expect(screen.getByText('重新解析并覆盖明细')).toBeInTheDocument());
    expect(rowCount()).toBe(2);

    fireEvent.click(screen.getByRole('button', { name: '覆盖' }));

    await waitFor(() => {
      expect(rowCount()).toBe(1);
    });
    // 网格默认是文本态，解析进来的名称直接渲染在单元格里
    expect(cell(0, 'name').textContent).toBe('枪机安装');
  });

  test('文本为空时提示「请先粘贴内容」，不调解析接口', async () => {
    openModal();
    fireEvent.click(pasteParseButton());

    await waitFor(() => expect(screen.getByText('请先粘贴内容')).toBeInTheDocument());
    expect(window.api.ai.parseWorkload).not.toHaveBeenCalled();
  });

  test('既有编辑 / 保存流程不受影响：改完名称点保存照常入账', async () => {
    openModal();
    await paste('球机安装 2*300=600\r\n网线 150');
    await waitFor(() => expect(rowCount()).toBe(2));

    fireEvent.change(screen.getByPlaceholderText('单位名称'), { target: { value: '华润安装' } });
    // 单格编辑：先点第 0 行「项目名称」格，出现输入框再改
    fireEvent.click(cell(0, 'name'));
    fireEvent.change(editor(0, 'name'), { target: { value: '球机安装（含调试）' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(window.api.outsource.create).toHaveBeenCalled();
    });
    const call = window.api.outsource.create.mock.calls[0][0];
    expect(call.items).toHaveLength(2);
    expect(call.items[0].name).toBe('球机安装（含调试）');
    expect(call.items[1].amount).toBe(150);
  });

  test('解析出来的行可以删掉', async () => {
    openModal();
    await paste('球机安装 2*300=600\r\n网线 150');
    await waitFor(() => expect(rowCount()).toBe(2));

    // Task 6 起：行尾 ✕ 下线，改为勾选 + 【批量删除】
    fireEvent.click(screen.getByRole('checkbox', { name: '选择第 2 行' }));
    fireEvent.click(screen.getByRole('button', { name: '批量删除' }));

    await waitFor(() => {
      expect(rowCount()).toBe(1);
    });
  });
});
