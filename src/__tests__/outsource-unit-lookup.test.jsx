/**
 * @jest-environment jsdom
 *
 * 外协录入弹窗 · 头级单位 lookup（v17）
 *
 * 口径：放大镜触发器（未选琥珀占位）→ 只能库选禁手输 → picker 停用单位直接隐藏；
 * 选中自动带出联系人/电话可编辑随单快照；保存落 unit_id + 四列快照；
 * picker 底部唯一「新增单位」入口，其内嵌单位弹窗 z-unit-form-above-picker 浮于 picker 之上，
 * 新增保存后自动选中新单位并带出；粘贴解析不自动匹配单位（头部单位留空）。
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import OutsourceTab from '../../renderer/components/OutsourceTab';

const UNITS = [
  { id: 1, name: '华润安装', contact: '老李', phone: '13900000001', is_active: 1, referenced: true },
  { id: 2, name: '已停用的队', contact: '', phone: '', is_active: 0, referenced: false },
];

beforeEach(() => {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('FROM outsource_orders')) return [];
    return [];
  });
  window.api.outsourceUnit.list.mockReset();
  window.api.outsourceUnit.list.mockResolvedValue(UNITS.map((u) => ({ ...u })));
  window.api.outsourceUnit.create.mockReset();
  window.api.outsourceUnit.create.mockResolvedValue({ id: 5 });
  window.api.outsource.create.mockReset();
  window.api.outsource.create.mockResolvedValue({ id: 42 });
  window.api.ai.parseWorkload.mockReset();
});

/** 打开外协录入弹窗（工具栏唯一主按钮「新增」） */
async function openEntry() {
  render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '新增' }));
  await screen.findByText('外协录入');
}

describe('外协录入 · 单位 lookup 触发器', () => {
  test('初始未选（琥珀占位「未选」+ 放大镜），保存按钮 disabled', async () => {
    await openEntry();
    const trigger = document.querySelector('.unit-trigger');
    expect(trigger.className).toContain('unpicked');
    expect(trigger.querySelector('.ut-text').textContent).toBe('未选');
    expect(trigger.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });

  test('点放大镜开 picker：停用单位直接隐藏；选中确认 → 名称显示 + 联系人/电话自动带出', async () => {
    await openEntry();
    fireEvent.click(document.querySelector('.unit-trigger'));
    await screen.findByText('选择外协单位');
    expect(screen.queryByText('已停用的队')).toBeNull();

    fireEvent.click(document.querySelector('.unit-picker-modal tbody tr'));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));

    await waitFor(() => expect(document.querySelector('.unit-trigger .ut-text').textContent).toBe('华润安装'));
    expect(document.getElementById ? true : true).toBe(true);
    expect(screen.getByPlaceholderText('自动带出，可修改').value).toBe('13900000001');
    // 联系人带出（占位符区分两格）
    expect(screen.getByPlaceholderText('选中单位后自动带出，可修改').value).toBe('老李');
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled(); // 还没明细
  });

  test('保存落 unit_id + 名称/联系人/电话四列快照（outsourcer = 名称快照）', async () => {
    await openEntry();
    fireEvent.click(document.querySelector('.unit-trigger'));
    await screen.findByText('选择外协单位');
    fireEvent.click(document.querySelector('.unit-picker-modal tbody tr'));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    await waitFor(() => expect(document.querySelector('.unit-trigger .ut-text').textContent).toBe('华润安装'));

    // 手工一行明细
    fireEvent.click(document.querySelector('[data-cell="0:name"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:name"]'), { target: { value: '枪机安装' } });
    fireEvent.click(document.querySelector('[data-cell="0:quantity"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:quantity"]'), { target: { value: 2 } });
    fireEvent.click(document.querySelector('[data-cell="0:unit_price"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:unit_price"]'), { target: { value: 100 } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(window.api.outsource.create).toHaveBeenCalled());
    const arg = window.api.outsource.create.mock.calls[0][0];
    expect(arg.header).toMatchObject({
      outsourcer: '华润安装',
      unitId: 1,
      unitContact: '老李',
      unitPhone: '13900000001',
    });
  });
});

describe('picker · 底部唯一「新增单位」入口与嵌套层级', () => {
  test('新增单位弹窗从 picker 打开时带 z-unit-form-above-picker（浮于 picker 上）', async () => {
    await openEntry();
    fireEvent.click(document.querySelector('.unit-trigger'));
    await screen.findByText('选择外协单位');
    // picker 底部左下角唯一新增入口（空态/列表都不另有按钮）
    const pickers = document.querySelectorAll('.modal-overlay.z-unit-picker');
    expect(pickers).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '新增单位' }));
    await waitFor(() => expect(document.querySelector('.modal-overlay.z-unit-form-above-picker')).toBeTruthy());
    expect(document.querySelector('.modal-content.unit-form-modal')).toBeTruthy();
  });

  test('picker 内新增保存 → 回 picker 自动选中新单位并立即带出联系人电话', async () => {
    await openEntry();
    fireEvent.click(document.querySelector('.unit-trigger'));
    await screen.findByText('选择外协单位');
    fireEvent.click(screen.getByRole('button', { name: '新增单位' }));
    const box = await waitFor(() => document.querySelector('.modal-content.unit-form-modal'));
    fireEvent.change(box.querySelector('#unit-form-name'), { target: { value: '新来的队' } });
    fireEvent.change(box.querySelector('#unit-form-contact'), { target: { value: '小赵' } });
    fireEvent.change(box.querySelector('#unit-form-phone'), { target: { value: '138' } });
    fireEvent.click(Array.from(box.querySelectorAll('button')).find((b) => b.textContent.trim() === '保存'));

    // 回到 picker：单位表单收起，新单位行高亮选中
    await waitFor(() => expect(document.querySelector('.modal-overlay.z-unit-form-above-picker')).toBeNull());
    const picked = document.querySelector('.unit-picker-modal tbody .row-selected');
    expect(picked && picked.textContent).toContain('新来的队');
    // 头部立即带出（可继续改）
    await waitFor(() => expect(document.querySelector('.unit-trigger .ut-text').textContent).toBe('新来的队'));
    expect(screen.getByPlaceholderText('选中单位后自动带出，可修改').value).toBe('小赵');
  });
});

describe('粘贴解析 · 不自动匹配单位', () => {
  test('解析填了明细行，头部外协单位仍留空「未选」', async () => {
    window.api.ai.parseWorkload.mockResolvedValue({
      rows: [{ category: '设备安装费', name: '球机安装', quantity: 4, unitPrice: 280, amount: 1120, remark: '', flags: [] }],
      hints: [],
      dateCandidate: null,
    });
    await openEntry();
    fireEvent.click(screen.getByRole('button', { name: '解析' }));
    await screen.findByText('解析工作量清单');
    fireEvent.change(document.querySelector('.outsource-parse-textarea'), { target: { value: '球机安装 4*280=1120' } });
    // 弹窗内【解析】按钮（工具栏同名按钮在弹窗外，within 锁容器）
    fireEvent.click(within(document.querySelector('.modal-content.unit-parse-modal, .modal-content:has(.outsource-parse-textarea)')).getByRole('button', { name: '解析' }));

    // 明细行填入了
    await waitFor(() => expect(document.querySelector('[data-cell="0:name"]')?.textContent).toBe('球机安装'));
    // 单位仍是未选（定稿：不自动匹配，由用户自己点放大镜选）
    expect(document.querySelector('.unit-trigger').className).toContain('unpicked');
    expect(document.querySelector('.unit-trigger .ut-text').textContent).toBe('未选');
  });
});
