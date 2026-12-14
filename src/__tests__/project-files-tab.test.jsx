/**
 * @jest-environment jsdom
 *
 * 项目文件管理（ProjectFilesTab）—— 渲染层行为测试
 *
 * 覆盖：
 *  · 列表三列（文件名称 / 日期 / 备注）与行内「查看 / 删除」；备注为空显示「—」
 *  · 新增弹窗每个文件可填备注（非必填），备注随记录存库并显示在列表
 *  · 勾选联动：未勾选批量按钮置灰，勾选后解除置灰，批量导出打包 zip
 *  · 查看走系统默认程序（shell.openPath，不写死 WPS 路径）
 *  · 删除二次确认 → 走 projectFile.remove（记录 + 物理文件一起删）
 *  · 搜索框按文件名称过滤
 *  · 新增弹窗（点选 / 拖拽）→ projectFile.create
 *  · 页面级拖拽上传入口存在；不支持的类型有明确提示
 *  · 归档项目（readOnly）下新增 / 删除 / 批量删除入口下线，查看与导出仍可用
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ProjectFilesTab from '../../renderer/components/ProjectFilesTab';

const ROWS = [
  {
    id: 1,
    contract_id: 1,
    file_name: '施工合同.pdf',
    file_path: 'files/a.pdf',
    file_type: 'pdf',
    remark: '甲方签字版',
    created_at: '2026-03-02 10:00:00',
  },
  {
    id: 2,
    contract_id: 1,
    file_name: '工程量清单.xlsx',
    file_path: 'files/b.xlsx',
    file_type: 'excel',
    remark: '',
    created_at: '2026-03-01 09:00:00',
  },
];

function mockRows(rows) {
  window.api.db.query.mockImplementation((sql) => {
    if (String(sql).includes('FROM project_files')) return rows;
    return [];
  });
}

beforeEach(() => {
  mockRows(ROWS);
  window.api.projectFile.create = jest.fn().mockResolvedValue({ id: 11 });
  window.api.projectFile.remove = jest.fn().mockResolvedValue({ changes: 1 });
  window.api.shell.openPath = jest.fn().mockResolvedValue('');
  window.api.file.downloadZip = jest.fn().mockResolvedValue('C:\\test\\项目文件.zip');
  window.api.file.selectFiles = jest.fn().mockResolvedValue([]);
  window.api.file.importFiles = jest.fn().mockResolvedValue({ files: [], failed: [] });
  window.api.file.deleteFile = jest.fn().mockResolvedValue(true);
  window.api.webUtils.getPathForFile = jest.fn((file) => file?.path || '');
});

describe('项目文件管理 · 列表', () => {
  test('表头含「文件名称」「日期」「备注」「操作」，备注在日期之后、操作之前', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');

    expect(within(table).getByText('文件名称')).toBeInTheDocument();
    expect(within(table).getByText('日期')).toBeInTheDocument();
    expect(within(table).getByText('备注')).toBeInTheDocument();
    expect(within(table).getByText('施工合同.pdf')).toBeInTheDocument();
    expect(within(table).getByText('2026-03-02')).toBeInTheDocument();
    expect(within(table).getByText('工程量清单.xlsx')).toBeInTheDocument();

    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent.trim());
    expect(headers.indexOf('备注')).toBeGreaterThan(headers.indexOf('日期'));
    expect(headers.indexOf('备注')).toBeLessThan(headers.indexOf('操作'));
  });

  test('备注列显示记录的备注；备注为空时显示占位符「—」', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const rows = table.querySelectorAll('tbody tr');

    expect(within(rows[0]).getByText('甲方签字版')).toBeInTheDocument();
    // 第二行 remark 为空 → 与其它列一致的占位符
    expect(within(rows[1]).getByText('—')).toBeInTheDocument();
  });

  test('行内有「查看」「删除」两个操作按钮', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    expect(within(row).getByRole('button', { name: '查看' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: '删除' })).toBeInTheDocument();
  });

  test('「查看」用系统默认程序打开该文件（不写死 WPS 路径）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    fireEvent.click(within(row).getByRole('button', { name: '查看' }));

    await waitFor(() => {
      expect(window.api.shell.openPath).toHaveBeenCalledWith('files/a.pdf');
    });
  });
});

describe('项目文件管理 · 勾选与批量操作', () => {
  test('未勾选时「批量导出」「批量删除」置灰', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    expect(screen.getByRole('button', { name: '批量导出' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '批量删除' })).toBeDisabled();
  });

  test('勾选一行后批量按钮解除置灰，批量导出把勾选文件打包成 zip', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    fireEvent.click(within(row).getByRole('checkbox'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '批量导出' })).not.toBeDisabled();
      expect(screen.getByRole('button', { name: '批量删除' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: '批量导出' }));

    await waitFor(() => {
      expect(window.api.file.downloadZip).toHaveBeenCalled();
    });
    const payload = window.api.file.downloadZip.mock.calls[0][0];
    expect(payload.entries).toEqual([{ filePath: 'files/a.pdf', name: '施工合同.pdf' }]);
  });

  test('表头全选可一次勾选全部记录', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');

    fireEvent.click(within(table).getAllByRole('checkbox')[0]);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '批量导出' })).not.toBeDisabled();
    });
    const rows = table.querySelectorAll('tbody tr');
    expect(within(rows[0]).getByRole('checkbox')).toBeChecked();
    expect(within(rows[1]).getByRole('checkbox')).toBeChecked();
  });
});

describe('项目文件管理 · 搜索', () => {
  test('搜索框按文件名称过滤列表', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    fireEvent.change(screen.getByLabelText('按文件名称搜索'), { target: { value: '清单' } });

    await waitFor(() => {
      expect(screen.queryByText('施工合同.pdf')).toBeNull();
    });
    expect(screen.getByText('工程量清单.xlsx')).toBeInTheDocument();
  });
});

describe('项目文件管理 · 新增与删除', () => {
  test('「新增」弹窗里可点选文件并上传，生成一条项目文件记录', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    fireEvent.click(screen.getByRole('button', { name: '新增' }));

    const zone = await screen.findByTestId('project-files-drop-zone');
    window.api.file.selectFiles.mockResolvedValue(['C:\\docs\\施工合同.pdf']);
    window.api.file.importFiles.mockResolvedValue({
      files: [{ name: '施工合同.pdf', filePath: 'files/abc.pdf', fileType: 'pdf', ext: '.pdf' }],
      failed: [],
    });

    fireEvent.click(zone);

    await waitFor(() => {
      expect(screen.getByDisplayValue('施工合同.pdf')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '上传' }));

    await waitFor(() => {
      expect(window.api.projectFile.create).toHaveBeenCalledWith({
        contractId: 1,
        fileName: '施工合同.pdf',
        filePath: 'files/abc.pdf',
        remark: '',
      });
    });
  });

  test('新增弹窗每个文件有备注输入框，填写的备注随记录保存', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    fireEvent.click(screen.getByRole('button', { name: '新增' }));

    const zone = await screen.findByTestId('project-files-drop-zone');
    window.api.file.selectFiles.mockResolvedValue(['C:\\docs\\施工合同.pdf']);
    window.api.file.importFiles.mockResolvedValue({
      files: [{ name: '施工合同.pdf', filePath: 'files/abc.pdf', fileType: 'pdf', ext: '.pdf' }],
      failed: [],
    });

    fireEvent.click(zone);

    const remarkInput = await screen.findByLabelText('备注 1');
    expect(remarkInput).toBeInTheDocument();
    fireEvent.change(remarkInput, { target: { value: '甲方签字版' } });

    fireEvent.click(screen.getByRole('button', { name: '上传' }));

    await waitFor(() => {
      expect(window.api.projectFile.create).toHaveBeenCalledWith({
        contractId: 1,
        fileName: '施工合同.pdf',
        filePath: 'files/abc.pdf',
        remark: '甲方签字版',
      });
    });
  });

  test('删除要二次确认，确认后走 projectFile.remove（记录 + 物理文件）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    fireEvent.click(within(row).getByRole('button', { name: '删除' }));

    await screen.findByText('删除项目文件');
    expect(window.api.projectFile.remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

    await waitFor(() => {
      expect(window.api.projectFile.remove).toHaveBeenCalledWith({ ids: [1] });
    });
  });
});

describe('项目文件管理 · 拖拽上传', () => {
  test('列表区域本身就是拖拽上传区', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');
    expect(screen.getByTestId('project-files-drop-area')).toBeInTheDocument();
  });

  test('拖入不支持的类型给出明确提示（不静默丢弃）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    fireEvent.drop(screen.getByTestId('project-files-drop-area'), {
      dataTransfer: { files: [{ name: '图纸.txt', path: 'C:\\docs\\图纸.txt' }] },
    });

    await waitFor(() => {
      expect(screen.getByText(/不支持的文件类型/)).toBeInTheDocument();
    });
    expect(window.api.projectFile.create).not.toHaveBeenCalled();
  });

  test('拖入支持的类型直接上传生成记录', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    window.api.file.importFiles.mockResolvedValue({
      files: [{ name: '验收单.pdf', filePath: 'files/xyz.pdf', fileType: 'pdf', ext: '.pdf' }],
      failed: [],
    });

    fireEvent.drop(screen.getByTestId('project-files-drop-area'), {
      dataTransfer: { files: [{ name: '验收单.pdf', path: 'C:\\docs\\验收单.pdf' }] },
    });

    await waitFor(() => {
      expect(window.api.projectFile.create).toHaveBeenCalledWith({
        contractId: 1,
        fileName: '验收单.pdf',
        filePath: 'files/xyz.pdf',
      });
    });
  });
});

describe('项目文件管理 · 归档项目只读', () => {
  test('readOnly 时不显示「新增」与行内「删除」', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} readOnly />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    expect(screen.queryByRole('button', { name: '新增' })).toBeNull();
    expect(within(row).queryByRole('button', { name: '删除' })).toBeNull();
    // 查看仍然保留
    expect(within(row).getByRole('button', { name: '查看' })).toBeInTheDocument();
  });

  test('readOnly 时工具栏不渲染「批量删除」（与行内「删除」一致）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} readOnly />);
    await screen.findByTestId('project-files-table');

    // 归档项目下勾选后点批量删除会被主进程 contractGuard 拦下 → 入口整体下线
    expect(screen.queryByRole('button', { name: '批量删除' })).toBeNull();
  });

  test('readOnly 时查看 / 批量导出 / 搜索仍然可用', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} readOnly />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    // 查看：用系统默认程序打开
    fireEvent.click(within(row).getByRole('button', { name: '查看' }));
    await waitFor(() => {
      expect(window.api.shell.openPath).toHaveBeenCalledWith('files/a.pdf');
    });

    // 批量导出：勾选后打包 zip
    fireEvent.click(within(row).getByRole('checkbox'));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '批量导出' })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole('button', { name: '批量导出' }));
    await waitFor(() => {
      expect(window.api.file.downloadZip).toHaveBeenCalled();
    });

    // 搜索：按文件名称过滤
    fireEvent.change(screen.getByLabelText('按文件名称搜索'), { target: { value: '清单' } });
    await waitFor(() => {
      expect(screen.queryByText('施工合同.pdf')).toBeNull();
    });
    expect(screen.getByText('工程量清单.xlsx')).toBeInTheDocument();
  });
});

describe('项目文件管理 · 模块可寻址', () => {
  test('?tab=project-files → 直接落在项目文件管理模块', async () => {
    const { MemoryRouter, Routes, Route } = require('react-router-dom');
    const ModuleNav = require('../../jest-module-nav').default;
    const ContractDetail = require('../../renderer/pages/ContractDetail').default;

    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('SELECT * FROM contracts')) {
        return [{ id: 1, name: '测试项目', contract_amount: 100, status: '进行中', created_at: '2026-06-22' }];
      }
      if (String(sql).includes('SELECT * FROM contract_items')) return [];
      if (String(sql).includes('FROM project_files')) return [];
      return [];
    });

    render(
      <MemoryRouter initialEntries={['/contract/1?tab=project-files']}>
        <ModuleNav />
        <Routes>
          <Route path="/contract/:id" element={<ContractDetail />} />
        </Routes>
      </MemoryRouter>
    );

    await screen.findByTestId('project-files-table');
    expect(screen.getByRole('button', { name: '新增' })).toBeInTheDocument();
  });
});
