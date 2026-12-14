/**
 * @jest-environment jsdom
 *
 * 项目账号管理：扁平列表（一行一个账号）+ 复制 + 导入导出字段同步
 *
 * 覆盖：
 *   · 列表渲染为 5 列（平台 / 网址 / 账号 / 密码 / 备注）+ 操作列，不再有平台分组卡片
 *   · 操作列是 编辑 / 删除 / 复制 三个文字按钮，容器与其他模块一致（.row-actions）
 *   · 复制打开「新增」弹窗，预填平台 / 网址 / 账号，密码留空，复制本身不落库
 *   · 新增 / 编辑弹窗含 5 个字段，标题为「新增」/「编辑」
 *   · 导出 / 下载模板表头与新字段一致，导入按账号行处理
 *   · 删除只删这一行账号，确认逻辑与原账号删除一致
 */
import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import CredentialsTab from '../../renderer/components/CredentialsTab';

const PLATFORMS = [
  { id: 1, name: '阿里云', url: 'https://aliyun.com', remark: '云平台' },
  { id: 2, name: 'GitHub', url: 'https://github.com', remark: '' },
];

const ACCOUNTS = [
  {
    account_id: 11, platform_id: 1, account: 'admin', password: 'p-1', account_remark: '主账号',
    platform_name: '阿里云', platform_url: 'https://aliyun.com', platform_remark: '云平台',
  },
  {
    account_id: 12, platform_id: 1, account: 'ops', password: 'p-2', account_remark: '',
    platform_name: '阿里云', platform_url: 'https://aliyun.com', platform_remark: '云平台',
  },
  {
    account_id: 13, platform_id: 2, account: 'dev', password: 'p-3', account_remark: '研发',
    platform_name: 'GitHub', platform_url: 'https://github.com', platform_remark: '',
  },
];

beforeEach(() => {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('JOIN credential_platforms')) return Promise.resolve(ACCOUNTS);
    if (sql.includes('FROM credential_platforms')) return Promise.resolve(PLATFORMS);
    if (sql.includes('FROM contracts')) return Promise.resolve([{ name: '测试项目' }]);
    return Promise.resolve([]);
  });
  global.resetWriteMocks();
  window.api.excel.generateWorkbook.mockClear();
  window.api.excel.parseWorkbook.mockClear();
  window.alert = jest.fn();
});

/** 表体行（去掉表头行） */
function bodyRows(table) {
  return within(table).getAllByRole('row').slice(1);
}

/** 弹窗（astryx Dialog 渲染成原生 dialog，挂在 body 下） */
function modal() {
  return document.querySelector('.modal-content');
}

/** 等弹窗出现 */
async function waitModal() {
  await waitFor(() => expect(modal()).toBeTruthy());
  return modal();
}

/** 弹窗标题（.modal-header 里的第一个 span） */
function modalTitle() {
  const span = document.querySelector('.modal-header span');
  return span ? span.textContent.trim() : '';
}

describe('账号管理 · 扁平列表', () => {
  test('渲染为一张表：平台 / 网址 / 账号 / 密码 / 备注（+ 操作列），一行一个账号', async () => {
    render(<CredentialsTab contractId={1} />);
    const table = await screen.findByTestId('credentials-table');

    const headers = within(table).getAllByRole('columnheader').map((th) => th.textContent.trim());
    expect(headers).toEqual(['平台', '网址', '账号', '密码', '备注', '操作']);

    const rows = bodyRows(table);
    expect(rows).toHaveLength(3);

    // 第一行：平台名取平台表、网址取平台表、账号 / 密码 / 备注取账号行
    const first = rows[0];
    expect(within(first).getByText('阿里云')).toBeInTheDocument();
    expect(within(first).getByText('https://aliyun.com')).toBeInTheDocument();
    expect(within(first).getByText('admin')).toBeInTheDocument();
    expect(within(first).getByText('p-1')).toBeInTheDocument();
    expect(within(first).getByText('主账号')).toBeInTheDocument();

    // 不再有平台分组卡片，也没有「N 个账号」小标签
    expect(document.querySelector('.platform-row')).toBeNull();
    expect(document.querySelector('.tag-accounts')).toBeNull();
    expect(screen.queryByText(/个账号/)).toBeNull();
  });

  test('操作列是 编辑 / 删除 / 复制 三个文字按钮，容器与其他模块一致', async () => {
    render(<CredentialsTab contractId={1} />);
    const table = await screen.findByTestId('credentials-table');

    const actions = bodyRows(table)[0].querySelector('.row-actions');
    expect(actions).toBeTruthy();

    const buttons = within(actions).getAllByRole('button');
    expect(buttons.map((b) => b.textContent.trim())).toEqual(['编辑', '删除', '复制']);
    // 文字按钮（项目 Button 的 .btn 类），不是自造的图标按钮
    buttons.forEach((b) => expect(b.getAttribute('class')).toContain('btn'));
  });

  test('工具栏「新增单个」，不再叫「新增平台」', async () => {
    render(<CredentialsTab contractId={1} />);
    await screen.findByTestId('credentials-table');
    expect(screen.getByText('新增单个')).toBeInTheDocument();
    expect(screen.queryByText('新增平台')).toBeNull();
  });
});

describe('账号管理 · 新增 / 编辑弹窗', () => {
  test('新增弹窗含 5 个字段：平台名称 / 网址 / 账号 / 密码 / 备注，标题为「新增」', async () => {
    render(<CredentialsTab contractId={1} />);
    await screen.findByTestId('credentials-table');

    fireEvent.click(screen.getByText('新增单个'));
    const box = await waitModal();
    expect(modalTitle()).toBe('新增');

    ['平台名称', '网址', '账号', '密码', '备注'].forEach((name) => {
      expect(within(box).getByLabelText(name)).toBeInTheDocument();
    });
  });

  test('编辑弹窗标题为「编辑」，并回填这一行的 5 个字段', async () => {
    render(<CredentialsTab contractId={1} />);
    const table = await screen.findByTestId('credentials-table');

    fireEvent.click(within(bodyRows(table)[0]).getByText('编辑'));
    const box = await waitModal();
    expect(modalTitle()).toBe('编辑');

    expect(within(box).getByLabelText('平台名称')).toHaveValue('阿里云');
    expect(within(box).getByLabelText('网址')).toHaveValue('https://aliyun.com');
    expect(within(box).getByLabelText('账号')).toHaveValue('admin');
    expect(within(box).getByLabelText('密码')).toHaveValue('p-1');
    expect(within(box).getByLabelText('备注')).toHaveValue('主账号');
  });

  test('复制打开「新增」弹窗，预填平台 / 网址 / 账号，密码留空，且不落库', async () => {
    render(<CredentialsTab contractId={1} />);
    const table = await screen.findByTestId('credentials-table');

    fireEvent.click(within(bodyRows(table)[0]).getByText('复制'));
    const box = await waitModal();
    expect(modalTitle()).toBe('新增');

    expect(within(box).getByLabelText('平台名称')).toHaveValue('阿里云');
    expect(within(box).getByLabelText('网址')).toHaveValue('https://aliyun.com');
    expect(within(box).getByLabelText('账号')).toHaveValue('admin');
    expect(within(box).getByLabelText('密码')).toHaveValue('');

    // 复制本身不写库
    expect(global.writeApiMock('credential.createPlatform')).not.toHaveBeenCalled();
    expect(global.writeApiMock('credential.updatePlatform')).not.toHaveBeenCalled();
    expect(global.writeApiMock('credential.removeAccount')).not.toHaveBeenCalled();
  });

  test('新增：同名同网址的平台复用（不新建平台），账号挂到该平台', async () => {
    render(<CredentialsTab contractId={1} />);
    await screen.findByTestId('credentials-table');

    fireEvent.click(screen.getByText('新增单个'));
    const box = await waitModal();
    fireEvent.change(within(box).getByLabelText('平台名称'), { target: { value: '阿里云' } });
    fireEvent.change(within(box).getByLabelText('网址'), { target: { value: 'https://aliyun.com' } });
    fireEvent.change(within(box).getByLabelText('账号'), { target: { value: 'new-user' } });
    fireEvent.change(within(box).getByLabelText('密码'), { target: { value: 'p-new' } });
    fireEvent.click(within(box).getByText('保存'));

    await waitFor(() => expect(global.writeApiMock('credential.updatePlatform')).toHaveBeenCalled());
    const payload = global.writeApiMock('credential.updatePlatform').mock.calls[0][0];
    expect(payload.platformId).toBe(1);
    expect(payload.accounts.map((a) => a.account)).toEqual(['admin', 'ops', 'new-user']);
    expect(global.writeApiMock('credential.createPlatform')).not.toHaveBeenCalled();
  });

  test('新增：平台不存在时新建平台，账号信息写在账号行上', async () => {
    render(<CredentialsTab contractId={1} />);
    await screen.findByTestId('credentials-table');

    fireEvent.click(screen.getByText('新增单个'));
    const box = await waitModal();
    fireEvent.change(within(box).getByLabelText('平台名称'), { target: { value: '百度云' } });
    fireEvent.change(within(box).getByLabelText('网址'), { target: { value: 'https://cloud.baidu.com' } });
    fireEvent.change(within(box).getByLabelText('账号'), { target: { value: 'b-admin' } });
    fireEvent.change(within(box).getByLabelText('密码'), { target: { value: 'p-b' } });
    fireEvent.change(within(box).getByLabelText('备注'), { target: { value: '备份' } });
    fireEvent.click(within(box).getByText('保存'));

    await waitFor(() => expect(global.writeApiMock('credential.createPlatform')).toHaveBeenCalled());
    const payload = global.writeApiMock('credential.createPlatform').mock.calls[0][0];
    expect(payload.contractId).toBe(1);
    expect(payload.platform).toEqual({ name: '百度云', url: 'https://cloud.baidu.com', remark: '' });
    expect(payload.accounts).toEqual([{ account: 'b-admin', password: 'p-b', remark: '备份' }]);
  });

  test('编辑：平台下只有这一条账号 → 直接改平台记录', async () => {
    render(<CredentialsTab contractId={1} />);
    const table = await screen.findByTestId('credentials-table');

    // GitHub 平台下只有 dev 这一条
    fireEvent.click(within(bodyRows(table)[2]).getByText('编辑'));
    const box = await waitModal();
    fireEvent.change(within(box).getByLabelText('平台名称'), { target: { value: 'GitHub企业版' } });
    fireEvent.click(within(box).getByText('保存'));

    await waitFor(() => expect(global.writeApiMock('credential.updatePlatform')).toHaveBeenCalled());
    const payload = global.writeApiMock('credential.updatePlatform').mock.calls[0][0];
    expect(payload.platformId).toBe(2);
    expect(payload.platform.name).toBe('GitHub企业版');
    expect(payload.accounts).toHaveLength(1);
    expect(global.writeApiMock('credential.createPlatform')).not.toHaveBeenCalled();
    expect(global.writeApiMock('credential.removeAccount')).not.toHaveBeenCalled();
  });

  test('编辑：平台下还有别的账号 → 这一条迁到独立的新平台，别的行不动', async () => {
    render(<CredentialsTab contractId={1} />);
    const table = await screen.findByTestId('credentials-table');

    // 阿里云平台下有 admin / ops 两条
    fireEvent.click(within(bodyRows(table)[0]).getByText('编辑'));
    const box = await waitModal();
    fireEvent.change(within(box).getByLabelText('平台名称'), { target: { value: '阿里云国际' } });
    fireEvent.click(within(box).getByText('保存'));

    await waitFor(() => expect(global.writeApiMock('credential.createPlatform')).toHaveBeenCalled());
    const createPayload = global.writeApiMock('credential.createPlatform').mock.calls[0][0];
    expect(createPayload.platform.name).toBe('阿里云国际');
    expect(createPayload.accounts).toHaveLength(1);
    expect(createPayload.accounts[0].account).toBe('admin');

    // 旧的那条被迁走
    await waitFor(() =>
      expect(global.writeApiMock('credential.removeAccount')).toHaveBeenCalledWith({ accountId: 11 }));
    // 别的账号所在的平台没被动过
    expect(global.writeApiMock('credential.updatePlatform')).not.toHaveBeenCalled();
  });
});

describe('账号管理 · 导出 / 导入 / 下载模板', () => {
  test('导出 Excel：表头是新 5 列，一行一个账号（不再按平台分组）', async () => {
    render(<CredentialsTab contractId={1} />);
    await screen.findByTestId('credentials-table');

    fireEvent.click(screen.getByText('导出Excel'));
    await waitFor(() => expect(window.api.excel.generateWorkbook).toHaveBeenCalled());

    const payload = window.api.excel.generateWorkbook.mock.calls[0][0];
    const rows = payload.sheets[0].rows;
    expect(rows[0]).toEqual(['平台', '网址', '账号', '密码', '备注']);
    expect(rows).toHaveLength(4);
    expect(rows[1]).toEqual(['阿里云', 'https://aliyun.com', 'admin', 'p-1', '主账号']);
    expect(rows[2]).toEqual(['阿里云', 'https://aliyun.com', 'ops', 'p-2', '']);
    expect(rows[3]).toEqual(['GitHub', 'https://github.com', 'dev', 'p-3', '研发']);
  });

  test('下载模板：表头与导入能认的表头一致', async () => {
    render(<CredentialsTab contractId={1} />);
    await screen.findByTestId('credentials-table');

    fireEvent.click(screen.getByText('下载模板'));
    await waitFor(() => expect(window.api.excel.generateWorkbook).toHaveBeenCalled());

    const payload = window.api.excel.generateWorkbook.mock.calls[0][0];
    expect(payload.sheets[0].rows[0]).toEqual(['平台', '网址', '账号', '密码', '备注']);
    expect(payload.sheets[0].rows).toHaveLength(1);
  });

  test('导入按账号行处理：同名同网址的平台合到一组，一行一个账号', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\账号.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['平台', '网址', '账号', '密码', '备注'],
      ['阿里云', 'https://aliyun.com', 'admin', 'p1', '主账号'],
      ['阿里云', 'https://aliyun.com', 'ops', 'p2', ''],
      ['GitHub', 'https://github.com', 'dev', 'p3', '研发'],
    ]);

    render(<CredentialsTab contractId={1} />);
    await screen.findByTestId('credentials-table');

    fireEvent.click(screen.getByText('导入Excel'));
    await waitFor(() => expect(global.writeApiMock('credential.bulkImport')).toHaveBeenCalled());

    const payload = global.writeApiMock('credential.bulkImport').mock.calls[0][0];
    expect(payload.contractId).toBe(1);
    expect(payload.groups).toHaveLength(2);
    expect(payload.groups[0]).toEqual({
      name: '阿里云',
      url: 'https://aliyun.com',
      remark: '',
      accounts: [
        { account: 'admin', password: 'p1', remark: '主账号' },
        { account: 'ops', password: 'p2', remark: '' },
      ],
    });
    expect(payload.groups[1].name).toBe('GitHub');
    expect(payload.groups[1].accounts).toHaveLength(1);
  });
});

describe('账号管理 · 删除与只读', () => {
  test('删除只删这一行账号：应用内确认弹窗点「确认删除」才真删', async () => {
    render(<CredentialsTab contractId={1} />);
    const table = await screen.findByTestId('credentials-table');

    fireEvent.click(within(bodyRows(table)[0]).getByText('删除'));

    // 应用内确认弹窗出现（不再用浏览器原生确认框）
    const box = await global.waitForConfirmDialog();
    expect(box.textContent).toContain('确定删除');
    expect(box.textContent).toContain('admin');
    // 还没点确认 → 不能删
    expect(global.writeApiMock('credential.removeAccount')).not.toHaveBeenCalled();

    // 点「确认删除」才真的删
    await global.clickConfirmDialog('确认删除');

    await waitFor(() =>
      expect(global.writeApiMock('credential.removeAccount')).toHaveBeenCalledWith({ accountId: 11 }));
    expect(global.writeApiMock('credential.removePlatform')).not.toHaveBeenCalled();
    expect(global.writeApiMock('credential.updatePlatform')).not.toHaveBeenCalled();
  });

  test('删除确认点「取消」→ 不删数据', async () => {
    render(<CredentialsTab contractId={1} />);
    const table = await screen.findByTestId('credentials-table');

    fireEvent.click(within(bodyRows(table)[0]).getByText('删除'));
    await global.waitForConfirmDialog();
    await global.clickConfirmDialog('取消');

    await new Promise((r) => setTimeout(r, 50));
    expect(global.writeApiMock('credential.removeAccount')).not.toHaveBeenCalled();
    expect(global.writeApiMock('credential.removePlatform')).not.toHaveBeenCalled();
  });

  test('readOnly 时不显示新增 / 编辑 / 删除按钮', async () => {
    render(<CredentialsTab contractId={1} readOnly />);
    const table = await screen.findByTestId('credentials-table');

    expect(screen.queryByText('新增单个')).toBeNull();
    expect(within(table).queryByText('编辑')).toBeNull();
    expect(within(table).queryByText('删除')).toBeNull();
    expect(within(table).queryByText('复制')).toBeNull();
  });
});
