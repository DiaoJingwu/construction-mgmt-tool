/**
 * ProjectFilesTab —— 项目文件管理
 *
 * 一个项目（合同）下挂若干「项目文件」（PDF / Word / Excel / PPT）。
 * 记录留三样东西：**文件名称 + 备注 + 日期**（上传日期）。文件本体在 data/files。
 *
 * 功能：
 *   · 顶部工具栏（内容区左上角一处）：批量导出 / 批量删除 / 搜索框 / 新增
 *   · 列表：文件名称、日期、备注、操作（查看、删除）；行前复选框、表头全选；默认按日期倒序
 *   · 查看：用**系统默认程序**打开该文件（main 走 shell.openPath → 装了 WPS 的机器上
 *     PDF / Word / Excel / PPT 就是 WPS 打开，路径不写死）
 *   · 删除：删物理文件 + 删记录（二次确认）
 *   · 新增：弹窗里点选或拖拽上传，文件名默认取原文件名（可改），可填备注（非必填），日期取上传日期
 *   · 页面本身也是拖拽区：直接把文件拖到列表区域即上传
 *
 * ⚠️ 归档项目（readOnly）只保留查看与导出：新增 / 删除入口下线（写操作另在主进程被守卫拦）。
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import DataTable, { TruncatedText } from './DataTable';
import SearchInput from './SearchInput';
import DropZone from './DropZone';
import Modal from './ui/Modal';
import Button from './ui/Button';
import useDropImport from '../hooks/useDropImport';

/** 允许上传的扩展名（PDF / Word / Excel / PPT）。 */
const PROJECT_EXTS = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx'];

const ACCEPT_LABEL = 'PDF / Word / Excel / PPT 文件';

/** 上传日期（created_at 的日期部分）。 */
function formatDate(createdAt) {
  return String(createdAt || '').slice(0, 10) || '—';
}

export default function ProjectFilesTab({ contractId, onDataChange, readOnly = false }) {
  const [files, setFiles] = useState([]);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [searchText, setSearchText] = useState('');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [pending, setPending] = useState([]);   // 弹窗里待上传的文件（可改名）
  const [uploadError, setUploadError] = useState('');
  const [pageError, setPageError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null); // { ids: number[], title: string }
  const [dragOver, setDragOver] = useState(false);
  const listRef = useRef(null);

  const loadData = useCallback(async () => {
    const rows = await window.api.db.query(
      'SELECT * FROM project_files WHERE contract_id = ? ORDER BY created_at DESC, id DESC',
      [contractId]
    );
    setFiles(rows || []);
  }, [contractId]);

  useEffect(() => { loadData(); }, [loadData]);

  // 搜索：按文件名称过滤（大小写不敏感）
  const keyword = searchText.trim().toLowerCase();
  const visibleFiles = keyword
    ? files.filter((f) => String(f.file_name || '').toLowerCase().includes(keyword))
    : files;

  const selection = {
    checked: selectedIds,
    toggle: (key, checked) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (checked) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    toggleAll: (keys) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const allOn = keys.length > 0 && keys.every((k) => next.has(k));
        keys.forEach((k) => {
          if (allOn) next.delete(k);
          else next.add(k);
        });
        return next;
      });
    },
  };

  const selectedFiles = files.filter((f) => selectedIds.has(f.id));

  // --- 查看：用系统默认程序打开（主进程 shell.openPath） ---
  const handleView = async (file) => {
    try {
      const err = await window.api.shell.openPath(file.file_path);
      if (err) alert('打开失败: ' + err);
    } catch (e) {
      alert('打开失败: ' + (e.message || e));
    }
  };

  // --- 删除：物理文件 + 记录（主进程同一个入口一起做） ---
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const ids = deleteTarget.ids;
    setDeleteTarget(null);
    try {
      await window.api.projectFile.remove({ ids });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      await loadData();
      onDataChange?.();
    } catch (e) {
      alert('删除失败: ' + (e.message || e));
    }
  };

  // --- 批量导出：勾选的文件打包成 zip 下载 ---
  const handleBatchExport = async () => {
    if (selectedFiles.length === 0) return;
    try {
      await window.api.file.downloadZip({
        entries: selectedFiles.map((f) => ({ filePath: f.file_path, name: f.file_name })),
        defaultName: '项目文件.zip',
      });
    } catch (e) {
      alert('批量导出失败: ' + (e.message || e));
    }
  };

  // --- 新增弹窗：选文件 / 拖文件 ---
  const openUploadModal = () => {
    setPending([]);
    setUploadError('');
    setShowUploadModal(true);
  };

  const addPendingFiles = (imported) => {
    setUploadError('');
    setPending((prev) => [
      ...prev,
      ...imported.map((f) => ({ filePath: f.filePath, name: f.name || '', remark: '' })),
    ]);
  };

  const removePending = (index) => {
    setPending((prev) => prev.filter((_, i) => i !== index));
  };

  const renamePending = (index, name) => {
    setPending((prev) => prev.map((p, i) => (i === index ? { ...p, name } : p)));
  };

  /** 备注：非必填，留空即空字符串 */
  const setPendingRemark = (index, remark) => {
    setPending((prev) => prev.map((p, i) => (i === index ? { ...p, remark } : p)));
  };

  /** 关闭弹窗且未上传：把已复制进 data/files 的物理文件清掉（不留孤儿文件）。 */
  const closeUploadModal = async () => {
    const orphans = pending;
    setShowUploadModal(false);
    setPending([]);
    setUploadError('');
    for (const p of orphans) {
      try {
        await window.api.file.deleteFile(p.filePath);
      } catch {
        // 文件本来就不存在 → 忽略
      }
    }
  };

  const handleUpload = async () => {
    const items = pending.filter((p) => (p.name || '').trim() !== '');
    if (items.length === 0) {
      setUploadError('请至少填写一个文件名称');
      return;
    }
    try {
      for (const item of items) {
        await window.api.projectFile.create({
          contractId,
          fileName: item.name.trim(),
          filePath: item.filePath,
          remark: (item.remark || '').trim(),
        });
      }
      setShowUploadModal(false);
      setPending([]);
      setUploadError('');
      await loadData();
      onDataChange?.();
    } catch (e) {
      setUploadError('上传失败: ' + (e.message || e));
    }
  };

  // --- 页面级拖拽上传：拖到列表区域直接上传 ---
  const pageDrop = useDropImport({
    accept: PROJECT_EXTS,
    acceptLabel: ACCEPT_LABEL,
    invalidLabel: ACCEPT_LABEL,
    onFiles: async (imported) => {
      setPageError('');
      try {
        for (const f of imported) {
          await window.api.projectFile.create({
            contractId,
            fileName: f.name || '',
            filePath: f.filePath,
          });
        }
        await loadData();
        onDataChange?.();
      } catch (e) {
        setPageError('上传失败: ' + (e.message || e));
      }
    },
    onError: setPageError,
  });

  const columns = [
    {
      key: 'file_name',
      title: '文件名称',
      width: 55,
      render: (f) => <TruncatedText text={f.file_name} className="cell-strong" />,
    },
    {
      key: 'created_at',
      title: '日期',
      width: 15,
      render: (f) => <TruncatedText text={formatDate(f.created_at)} />,
    },
    {
      // 备注列：位于「日期」之后、「操作」之前；为空时按其它列惯例显示占位符「—」
      key: 'remark',
      title: '备注',
      width: 20,
      render: (f) => <TruncatedText text={f.remark} />,
    },
    {
      key: 'ops',
      title: '操作',
      width: 15,
      resizable: false,
      render: (f) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" onClick={() => handleView(f)}>查看</Button>
          {!readOnly && (
            <Button size="sm" variant="danger" onClick={() => setDeleteTarget({ ids: [f.id], title: f.file_name })}>
              删除
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="project-files-tab">
      {/* 工具栏：所有顶部操作按钮集中在内容区左上角一处 */}
      <div className="toolbar toolbar-sticky">
        <div className="toolbar-left">
          <Button onClick={handleBatchExport} disabled={selectedFiles.length === 0}>
            批量导出
          </Button>
          {/* 归档项目（readOnly）只保留查看与导出：批量删除入口一并下线，
              与行内「删除」保持一致（写操作另在主进程被守卫拦） */}
          {!readOnly && (
            <Button
              variant="danger"
              onClick={() => setDeleteTarget({
                ids: selectedFiles.map((f) => f.id),
                title: `选中的 ${selectedFiles.length} 个文件`,
              })}
              disabled={selectedFiles.length === 0}
            >
              批量删除
            </Button>
          )}
          <SearchInput
            value={searchText}
            onChange={setSearchText}
            placeholder="按文件名称搜索..."
            label="按文件名称搜索"
          />
          {!readOnly && (
            <Button variant="primary" onClick={openUploadModal}>
              新增
            </Button>
          )}
        </div>
      </div>

      {pageError && (
        <div className="alert-block alert-block-danger" role="alert">{pageError}</div>
      )}

      {/* 列表区域同时是拖拽上传区：文件直接拖到这里即上传 */}
      <div
        ref={listRef}
        data-testid="project-files-drop-area"
        onDrop={pageDrop.handleDrop}
        onDragOver={(e) => { pageDrop.handleDragOver(e); setDragOver(true); }}
        onDragLeave={(e) => { pageDrop.handleDragLeave(e); setDragOver(false); }}
      >
        {dragOver && (
          <div className="alert-block alert-block-info" role="status">
            松开鼠标即可上传文件（支持 PDF / Word / Excel / PPT）
          </div>
        )}
        <DataTable
          tableId="project-files"
          columns={columns}
          rows={visibleFiles}
          rowKey="id"
          selectable
          selection={selection}
          emptyText="暂无项目文件"
          testId="project-files-table"
        />
      </div>

      {showUploadModal && (
        <Modal
          title="新增项目文件"
          onClose={closeUploadModal}
          footer={
            <div className="modal-footer">
              <Button onClick={closeUploadModal}>取消</Button>
              <Button variant="primary" onClick={handleUpload} disabled={pending.length === 0}>
                上传
              </Button>
            </div>
          }
        >
          <DropZone
            testId="project-files-drop-zone"
            label="拖拽文件到此处，或点击选择（支持 PDF / Word / Excel / PPT）"
            accept={PROJECT_EXTS}
            acceptLabel={ACCEPT_LABEL}
            invalidLabel={ACCEPT_LABEL}
            pickType="project"
            onFiles={addPendingFiles}
            onError={setUploadError}
          />

          {pending.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
              {pending.map((item, index) => (
                <div key={item.filePath + index} className="pending-upload-fields">
                  <div className="file-chip">
                    <input
                      className="form-input"
                      value={item.name}
                      aria-label={`文件名称 ${index + 1}`}
                      placeholder="文件名称"
                      onChange={(e) => renamePending(index, e.target.value)}
                    />
                    <button
                      type="button"
                      className="pending-upload-remove"
                      aria-label={`移除文件 ${item.name}`}
                      title={`移除 ${item.name}`}
                      onClick={() => removePending(index)}
                    >
                      ✕
                    </button>
                  </div>
                  <input
                    className="form-input"
                    value={item.remark}
                    aria-label={`备注 ${index + 1}`}
                    placeholder="备注（选填）"
                    onChange={(e) => setPendingRemark(index, e.target.value)}
                  />
                </div>
              ))}
            </div>
          )}

          {uploadError && (
            <div className="alert-block alert-block-danger" style={{ marginTop: 12 }}>{uploadError}</div>
          )}
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          title="删除项目文件"
          size="sm"
          onClose={() => setDeleteTarget(null)}
          footer={
            <div className="modal-footer">
              <Button onClick={() => setDeleteTarget(null)}>取消</Button>
              <Button variant="danger" onClick={handleConfirmDelete}>确认删除</Button>
            </div>
          }
        >
          <p>
            确定删除 <strong>{deleteTarget.title}</strong> 吗？
          </p>
          <p className="danger-text">文件会一并从本地数据目录删除，此操作不可恢复。</p>
        </Modal>
      )}
    </div>
  );
}
