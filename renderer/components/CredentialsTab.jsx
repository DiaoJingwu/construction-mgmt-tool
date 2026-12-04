import React, { useState, useEffect, useCallback } from 'react';
import { IconSearch, IconPlus, IconPencil, IconTrash, IconCopy, IconPaperclip, IconDownload, IconUpload, IconChevronRight } from './Icons';

export default function CredentialsTab({ contractId, onDataChange }) {
  const [platforms, setPlatforms] = useState([]);
  const [accountsMap, setAccountsMap] = useState({});
  const [attachmentsMap, setAttachmentsMap] = useState({});
  const [expandedSet, setExpandedSet] = useState(new Set());
  const [searchText, setSearchText] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingPlatform, setEditingPlatform] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);

  const [formName, setFormName] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formRemark, setFormRemark] = useState('');
  const [formAccounts, setFormAccounts] = useState([]);
  const [formAttachments, setFormAttachments] = useState([]);
  const [formNewAttachments, setFormNewAttachments] = useState([]);
  const [formDeletedAttachmentIds, setFormDeletedAttachmentIds] = useState([]);

  const loadData = useCallback(async () => {
    const data = await window.api.db.query(
      'SELECT * FROM credential_platforms WHERE contract_id = ? ORDER BY id',
      [contractId]
    );
    setPlatforms(data);

    const accMap = {};
    const attMap = {};
    for (const p of data) {
      const accounts = await window.api.db.query(
        'SELECT * FROM credential_accounts WHERE platform_id = ? ORDER BY id',
        [p.id]
      );
      accMap[p.id] = accounts;
      const atts = await window.api.db.query(
        "SELECT * FROM attachments WHERE source_type = 'credential_platform' AND source_id = ?",
        [p.id]
      );
      attMap[p.id] = atts;
    }
    setAccountsMap(accMap);
    setAttachmentsMap(attMap);
    // Initialize expanded set with all platform IDs
    setExpandedSet(new Set(data.map(p => p.id)));
  }, [contractId]);

  useEffect(() => { loadData(); }, [loadData]);

  // --- Search / Filter ---
  const searchLower = searchText.toLowerCase();
  const filteredPlatforms = platforms.filter(p => {
    if (!searchLower) return true;
    const accs = accountsMap[p.id] || [];
    return (
      (p.name || '').toLowerCase().includes(searchLower) ||
      (p.url || '').toLowerCase().includes(searchLower) ||
      (p.remark || '').toLowerCase().includes(searchLower) ||
      accs.some(a =>
        (a.account || '').toLowerCase().includes(searchLower) ||
        (a.remark || '').toLowerCase().includes(searchLower)
      )
    );
  });
  const totalAccountCount = Object.values(accountsMap).reduce((sum, accs) => sum + accs.length, 0);

  // --- Expand / Collapse ---
  const toggleExpand = (platformId) => {
    setExpandedSet(prev => {
      const next = new Set(prev);
      if (next.has(platformId)) next.delete(platformId);
      else next.add(platformId);
      return next;
    });
  };

  // --- Password copy ---
  const handleCopyPwd = async (e, password) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(password);
    } catch {
      // Fallback for environments where clipboard API is unavailable
      const textarea = document.createElement('textarea');
      textarea.value = password;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
  };

  // --- Modal helpers ---
  const resetForm = () => {
    setFormName('');
    setFormUrl('');
    setFormRemark('');
    setFormAccounts([]);
    setFormAttachments([]);
    setFormNewAttachments([]);
    setFormDeletedAttachmentIds([]);
  };

  const openAddModal = () => {
    resetForm();
    setEditingPlatform(null);
    setShowModal(true);
  };

  const openEditModal = (platform) => {
    setEditingPlatform(platform);
    setFormName(platform.name);
    setFormUrl(platform.url || '');
    setFormRemark(platform.remark || '');
    setFormAccounts((accountsMap[platform.id] || []).map(a => ({ account: a.account, password: a.password, remark: a.remark || '' })));
    setFormAttachments(attachmentsMap[platform.id] || []);
    setFormNewAttachments([]);
    setFormDeletedAttachmentIds([]);
    setShowModal(true);
  };

  const addAccountRow = () => {
    setFormAccounts(prev => [...prev, { account: '', password: '', remark: '' }]);
  };

  const removeAccountRow = (index) => {
    setFormAccounts(prev => prev.filter((_, i) => i !== index));
  };

  const updateAccountRow = (index, field, value) => {
    setFormAccounts(prev => prev.map((a, i) => i === index ? { ...a, [field]: value } : a));
  };

  // --- Attachment handlers ---
  const handleUploadAttachment = async () => {
    const files = await window.api.file.selectFiles('all');
    if (!files || files.length === 0) return;
    for (const src of files) {
      const dest = await window.api.file.saveFile(src);
      const ext = (src.split('.').pop() || '').toLowerCase();
      const fileType = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'].includes(ext) ? 'image' : 'pdf';
      const originalName = src.split(/[\\/]/).pop();
      setFormNewAttachments(prev => [...prev, { file_path: dest, file_type: fileType, original_name: originalName }]);
    }
  };

  const handleDeleteExistingAttachment = (attId) => {
    setFormDeletedAttachmentIds(prev => [...prev, attId]);
    setFormAttachments(prev => prev.filter(a => a.id !== attId));
  };

  const handleRemoveNewAttachment = (index) => {
    setFormNewAttachments(prev => prev.filter((_, i) => i !== index));
  };

  // --- Save ---
  const handleSave = async () => {
    const trimmedName = formName.trim();
    if (!trimmedName) return;

    const validAccounts = formAccounts.filter(a => a.account.trim());

    // Check duplicate accounts within the same platform
    const accountNames = validAccounts.map(a => a.account.trim());
    if (new Set(accountNames).size !== accountNames.length) {
      alert('同一平台下存在重复的账号，请检查。');
      return;
    }

    if (editingPlatform) {
      // Edit mode
      await window.api.db.run(
        'UPDATE credential_platforms SET name = ?, url = ?, remark = ? WHERE id = ?',
        [trimmedName, formUrl.trim(), formRemark.trim(), editingPlatform.id]
      );
      // Replace accounts
      await window.api.db.run('DELETE FROM credential_accounts WHERE platform_id = ?', [editingPlatform.id]);
      for (const a of validAccounts) {
        await window.api.db.run(
          'INSERT INTO credential_accounts (platform_id, account, password, remark) VALUES (?, ?, ?, ?)',
          [editingPlatform.id, a.account.trim(), a.password, a.remark.trim()]
        );
      }
      // Delete removed attachments
      for (const attId of formDeletedAttachmentIds) {
        const att = attachmentsMap[editingPlatform.id]?.find(a => a.id === attId);
        if (att) {
          await window.api.file.deleteFile(att.file_path);
          await window.api.db.run('DELETE FROM attachments WHERE id = ?', [attId]);
        }
      }
      // Insert new attachments
      for (const att of formNewAttachments) {
        await window.api.db.run(
          "INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('credential_platform', ?, ?, ?, ?)",
          [editingPlatform.id, att.file_type, att.file_path, att.original_name]
        );
      }
    } else {
      // Add mode
      const result = await window.api.db.run(
        'INSERT INTO credential_platforms (contract_id, name, url, remark) VALUES (?, ?, ?, ?)',
        [contractId, trimmedName, formUrl.trim(), formRemark.trim()]
      );
      const platformId = result.lastInsertRowid;
      for (const a of validAccounts) {
        await window.api.db.run(
          'INSERT INTO credential_accounts (platform_id, account, password, remark) VALUES (?, ?, ?, ?)',
          [platformId, a.account.trim(), a.password, a.remark.trim()]
        );
      }
      // Insert new attachments
      for (const att of formNewAttachments) {
        await window.api.db.run(
          "INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('credential_platform', ?, ?, ?, ?)",
          [platformId, att.file_type, att.file_path, att.original_name]
        );
      }
    }

    setShowModal(false);
    resetForm();
    await loadData();
    onDataChange?.();
  };

  // --- Delete ---
  const handleDelete = async (platformId) => {
    const atts = attachmentsMap[platformId] || [];
    for (const att of atts) {
      await window.api.file.deleteFile(att.file_path);
      await window.api.db.run('DELETE FROM attachments WHERE id = ?', [att.id]);
    }
    await window.api.db.run('DELETE FROM credential_platforms WHERE id = ?', [platformId]);
    setDeleteConfirm(null);
    await loadData();
    onDataChange?.();
  };

  // --- Excel Export ---
  const handleExport = async () => {
    const rows = [['平台名称', '网址', '平台备注', '账号', '密码', '账号备注']];
    for (const p of platforms) {
      const accs = accountsMap[p.id] || [];
      if (accs.length === 0) {
        rows.push([p.name, p.url || '', p.remark || '', '', '', '']);
      } else {
        accs.forEach((a, i) => {
          rows.push([
            i === 0 ? p.name : '',
            i === 0 ? (p.url || '') : '',
            i === 0 ? (p.remark || '') : '',
            a.account,
            a.password,
            a.remark || '',
          ]);
        });
      }
    }
    const [contract] = await window.api.db.query('SELECT name FROM contracts WHERE id = ?', [contractId]);
    const projectName = contract ? contract.name : '未知项目';
    await window.api.excel.generateWorkbook({ sheets: [{ name: '账号密码', rows }], defaultName: `账号密码-${projectName}.xlsx` });
  };

  // --- Download Template ---
  const handleDownloadTemplate = async () => {
    const rows = [['平台名称', '网址', '平台备注', '账号', '密码', '账号备注']];
    await window.api.excel.generateWorkbook({ sheets: [{ name: '账号密码模板', rows }], defaultName: '账号密码导入模板' });
  };

  // --- Excel Import ---
  const handleImport = async () => {
    const filePath = await window.api.dialog.selectExcel();
    if (!filePath) return;
    const data = await window.api.excel.parseWorkbook(filePath);
    if (!data || data.length < 2) {
      alert('文件格式不正确或无数据。');
      return;
    }

    // Parse: header is row 0, data starts from row 1
    const header = data[0];
    const nameIdx = header.findIndex(h => h && String(h).includes('平台名称'));
    const urlIdx = header.findIndex(h => h && String(h).includes('网址'));
    const pRemarkIdx = header.findIndex(h => h && String(h).includes('平台备注'));
    const accIdx = header.findIndex(h => h && String(h).includes('账号'));
    const pwdIdx = header.findIndex(h => h && String(h).includes('密码'));
    const aRemarkIdx = header.findIndex(h => h && String(h).includes('账号备注'));

    if (nameIdx === -1 || accIdx === -1) {
      alert('文件格式不正确：缺少"平台名称"或"账号"列。');
      return;
    }

    // Parse rows into platform groups
    const groups = [];
    let currentGroup = null;
    let skippedCount = 0;

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const platformName = (row[nameIdx] || '').trim();
      const account = (row[accIdx] || '').trim();

      if (platformName) {
        // New platform
        currentGroup = {
          name: platformName,
          url: (row[urlIdx] || '').trim(),
          remark: (row[pRemarkIdx] || '').trim(),
          accounts: [],
        };
        groups.push(currentGroup);
        if (account) {
          currentGroup.accounts.push({
            account,
            password: (row[pwdIdx] || '').trim(),
            remark: (row[aRemarkIdx] || '').trim(),
          });
        }
      } else if (currentGroup) {
        // Append account to previous platform
        if (account) {
          currentGroup.accounts.push({
            account,
            password: (row[pwdIdx] || '').trim(),
            remark: (row[aRemarkIdx] || '').trim(),
          });
        } else {
          skippedCount++;
        }
      } else {
        // Platform name empty and no previous platform
        skippedCount++;
      }
    }

    if (groups.length === 0) {
      alert('没有解析到有效数据。');
      return;
    }

    // Clear existing data and import
    await window.api.db.run('DELETE FROM credential_platforms WHERE contract_id = ?', [contractId]);

    for (const g of groups) {
      const result = await window.api.db.run(
        'INSERT INTO credential_platforms (contract_id, name, url, remark) VALUES (?, ?, ?, ?)',
        [contractId, g.name, g.url, g.remark]
      );
      const platformId = result.lastInsertRowid;

      // Deduplicate accounts (keep last occurrence)
      const seen = new Set();
      const uniqueAccounts = [];
      for (let i = g.accounts.length - 1; i >= 0; i--) {
        const a = g.accounts[i];
        if (!seen.has(a.account)) {
          seen.add(a.account);
          uniqueAccounts.unshift(g.accounts[i]);
        }
      }

      for (const a of uniqueAccounts) {
        await window.api.db.run(
          'INSERT INTO credential_accounts (platform_id, account, password, remark) VALUES (?, ?, ?, ?)',
          [platformId, a.account, a.password, a.remark]
        );
      }
    }

    await loadData();
    onDataChange?.();

    let msg = `成功导入 ${groups.length} 个平台`;
    if (skippedCount > 0) msg += `，跳过 ${skippedCount} 行无效数据`;
    alert(msg);
  };

  // --- Open file ---
  const handleOpenFile = async (filePath) => {
    await window.api.shell.openPath(filePath);
  };

  // --- Render modal ---
  const renderModal = () => {
    if (!showModal) return null;
    const allDisplayAttachments = [...formAttachments, ...formNewAttachments];

    return (
      <div className="modal-overlay">
        <div className="modal-content credential-modal" onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h3>{editingPlatform ? '编辑平台' : '新增平台'}</h3>
            <button className="modal-close" onClick={() => { setShowModal(false); resetForm(); }}>✕</button>
          </div>
          <div className="modal-body">
            <div className="form-group">
              <label>平台名称 <span className="required-mark">*</span></label>
              <input
                type="text"
                className="form-input"
                value={formName}
                onChange={e => setFormName(e.target.value)}
                placeholder="如：阿里云、GitHub"
              />
            </div>
            <div className="form-group">
              <label>网址</label>
              <input
                type="text"
                className="form-input"
                value={formUrl}
                onChange={e => setFormUrl(e.target.value)}
                placeholder="如：https://aliyun.com"
              />
            </div>
            <div className="form-group">
              <label>平台备注</label>
              <input
                type="text"
                className="form-input"
                value={formRemark}
                onChange={e => setFormRemark(e.target.value)}
                placeholder="平台相关的备注信息"
              />
            </div>

            {/* Attachments */}
            <div className="form-group">
              <label>附件</label>
              <div className="attachment-list">
                <button type="button" className="btn btn-sm" onClick={handleUploadAttachment}>
                  <span className="icon icon-sm"><IconPaperclip /></span>上传文件
                </button>
                {allDisplayAttachments.map((att, idx) => {
                  const isNew = idx >= formAttachments.length;
                  const fileId = isNew ? `new-${idx - formAttachments.length}` : att.id;
                  return (
                    <span key={fileId} className="attachment-tag">
                      <span
                        className="attachment-name"
                        onClick={() => handleOpenFile(att.file_path)}
                        title={att.original_name || att.file_path}
                      >
                        {att.original_name || att.file_path.split(/[\\/]/).pop()}
                      </span>
                      <button
                        className="attachment-remove"
                        onClick={() => isNew ? handleRemoveNewAttachment(idx - formAttachments.length) : handleDeleteExistingAttachment(att.id)}
                      >✕</button>
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Account list */}
            <div className="form-group">
              <div className="form-label-row">
                <label className="form-label-plain">账号列表</label>
                <button type="button" className="btn btn-sm btn-primary" onClick={addAccountRow}>
                  <span className="icon icon-sm"><IconPlus /></span>添加账号
                </button>
              </div>
              {formAccounts.length === 0 ? (
                <p className="empty-inline">暂无账号，点击"添加账号"</p>
              ) : (
                <div className="credential-account-list">
                  {formAccounts.map((a, idx) => (
                    <div key={idx} className="credential-account-row">
                      <div className="credential-account-fields">
                        <input
                          type="text"
                          className="form-input"
                          placeholder="账号"
                          value={a.account}
                          onChange={e => updateAccountRow(idx, 'account', e.target.value)}
                        />
                        <input
                          type="text"
                          className="form-input"
                          placeholder="密码"
                          value={a.password}
                          onChange={e => updateAccountRow(idx, 'password', e.target.value)}
                        />
                        <input
                          type="text"
                          className="form-input"
                          placeholder="账号备注"
                          value={a.remark}
                          onChange={e => updateAccountRow(idx, 'remark', e.target.value)}
                        />
                      </div>
                      <button
                        className="btn btn-sm credential-account-remove"
                        onClick={() => removeAccountRow(idx)}
                        title="删除此账号"
                      >✕</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button className="btn" onClick={() => { setShowModal(false); resetForm(); }}>取消</button>
            <button className="btn btn-primary" onClick={handleSave}>保存</button>
          </div>
        </div>
      </div>
    );
  };

  // --- Delete confirmation ---
  const renderDeleteConfirm = () => {
    if (!deleteConfirm) return null;
    const accs = accountsMap[deleteConfirm.id] || [];
    return (
      <div className="modal-overlay">
        <div className="modal-content modal-sm" onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h3>确认删除</h3>
            <button className="modal-close" onClick={() => setDeleteConfirm(null)}>✕</button>
          </div>
          <div className="modal-body">
            <p>确定删除平台 <strong>"{deleteConfirm.name}"</strong> 及其下的 <strong>{accs.length}</strong> 个账号和相关附件吗？</p>
            <p className="danger-text">此操作不可恢复。</p>
          </div>
          <div className="modal-footer">
            <button className="btn" onClick={() => setDeleteConfirm(null)}>取消</button>
            <button className="btn btn-danger" onClick={() => handleDelete(deleteConfirm.id)}>确认删除</button>
          </div>
        </div>
      </div>
    );
  };

  // --- Render ---
  if (platforms.length === 0 && !showModal) {
    return (
      <div>
        <div className="credential-toolbar">
          <div className="credential-search-wrap">
            <span className="credential-search-icon"><IconSearch size={15} /></span>
            <input
              className="credential-search-input"
              type="text"
              placeholder="搜索平台/网址/账号/备注..."
              value={searchText}
              onChange={e => setSearchText(e.target.value)}
            />
          </div>
          <span className="credential-count">共 0 个平台 · 0 个账号</span>
          <div className="toolbar-spacer" />
          <button className="btn" onClick={handleDownloadTemplate}>
            <span className="icon icon-sm"><IconDownload /></span>下载模板
          </button>
          <button className="btn" onClick={handleImport}>
            <span className="icon icon-sm"><IconUpload /></span>导入Excel
          </button>
          <button className="btn" onClick={handleExport}>
            <span className="icon icon-sm"><IconDownload /></span>导出Excel
          </button>
        </div>
        <div className="empty-state">
          <p>暂无账号密码记录</p>
        </div>
        {renderModal()}
        {renderDeleteConfirm()}
      </div>
    );
  }

  return (
    <div>
      {/* Toolbar */}
      <div className="credential-toolbar">
        <div className="credential-search-wrap">
          <span className="credential-search-icon"><IconSearch size={15} /></span>
          <input
            className="credential-search-input"
            type="text"
            placeholder="搜索平台/网址/账号/备注..."
            value={searchText}
            onChange={e => setSearchText(e.target.value)}
          />
        </div>
        <span className="credential-count">共 {platforms.length} 个平台 · {totalAccountCount} 个账号</span>
        <div className="toolbar-spacer" />
        <button className="btn" onClick={handleDownloadTemplate}>
            <span className="icon icon-sm"><IconDownload /></span>下载模板
          </button>
        <button className="btn" onClick={handleImport}>
            <span className="icon icon-sm"><IconUpload /></span>导入Excel
          </button>
        <button className="btn" onClick={handleExport}>
            <span className="icon icon-sm"><IconDownload /></span>导出Excel
          </button>
        <button className="btn btn-primary" onClick={openAddModal}>
          <span className="icon icon-sm"><IconPlus /></span>新增平台
        </button>
      </div>

      {/* Table */}
      {filteredPlatforms.length === 0 ? (
        <div className="empty-state">
          <p>{searchText ? '没有匹配的平台或账号' : '暂无账号密码记录'}</p>
        </div>
      ) : (
        <div className="credential-table-wrap">
          <table className="credential-table">
            <thead>
              <tr>
                <th style={{ width: '18%' }}>平台 / 账号</th>
                <th style={{ width: '18%' }}>网址</th>
                <th style={{ width: '14%' }}>账号</th>
                <th style={{ width: '12%' }}>密码</th>
                <th style={{ width: '18%' }}>备注</th>
                <th style={{ width: '6%' }}>附件</th>
                <th style={{ width: '14%' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filteredPlatforms.map(p => {
                const accs = accountsMap[p.id] || [];
                const atts = attachmentsMap[p.id] || [];
                const isExpanded = expandedSet.has(p.id);
                return (
                  <React.Fragment key={p.id}>
                    {/* Platform row */}
                    <tr className="platform-row" onClick={() => toggleExpand(p.id)}>
                      <td>
                        <span className={`expand-icon${isExpanded ? ' expanded' : ''}`}>
                          <IconChevronRight size={12} />
                        </span>
                        <span className="platform-name">{p.name}</span>
                        <span className="tag tag-accounts">{accs.length} 个账号</span>
                      </td>
                      <td>
                        {p.url ? (
                          <a
                            className="credential-url"
                            title={p.url}
                            onClick={e => {
                              e.stopPropagation();
                              let url = p.url;
                              if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
                              window.api.shell.openExternal(url);
                            }}
                          >{p.url}</a>
                        ) : <span className="cell-placeholder">—</span>}
                      </td>
                      <td className="cell-placeholder">—</td>
                      <td className="cell-placeholder">—</td>
                      <td>
                        <span className="remark-cell" title={p.remark || ''}>
                          {p.remark || <span className="cell-placeholder">—</span>}
                        </span>
                      </td>
                      <td>
                        {atts.length > 0 ? (
                          <span className="att-badge" onClick={e => e.stopPropagation()}>
                            <span className="icon icon-sm"><IconPaperclip /></span><span className="att-count">{atts.length}</span>
                          </span>
                        ) : <span className="cell-placeholder">—</span>}
                      </td>
                      <td onClick={e => e.stopPropagation()}>
                        <div className="table-actions">
                          <button className="action-btn" onClick={() => openEditModal(p)} title="编辑平台" aria-label="编辑平台">
                            <span className="icon icon-sm"><IconPencil /></span>
                          </button>
                          <button className="action-btn" onClick={() => openEditModal(p)} title="添加账号" aria-label="添加账号">
                            <span className="icon icon-sm"><IconPlus /></span>
                          </button>
                          <button className="action-btn danger" onClick={() => setDeleteConfirm(p)} title="删除" aria-label="删除">
                            <span className="icon icon-sm"><IconTrash /></span>
                          </button>
                        </div>
                      </td>
                    </tr>
                    {/* Account rows */}
                    {isExpanded && accs.map(a => (
                      <tr key={a.id} className="account-row">
                        <td>
                          <span className="indent-line"></span>
                          {a.account}
                        </td>
                        <td className="cell-placeholder">—</td>
                        <td>
                          <div className="pwd-cell">
                            <span>{a.account}</span>
                            <button className="copy-btn" onClick={e => handleCopyPwd(e, a.account)} title="复制账号" aria-label="复制账号">
                              <span className="icon icon-sm"><IconCopy /></span>
                            </button>
                          </div>
                        </td>
                        <td>
                          <div className="pwd-cell">
                            <span>{a.password}</span>
                            <button className="copy-btn" onClick={e => handleCopyPwd(e, a.password)} title="复制密码" aria-label="复制密码">
                              <span className="icon icon-sm"><IconCopy /></span>
                            </button>
                          </div>
                        </td>
                        <td>
                          <span className="remark-cell" title={a.remark || ''}>
                            {a.remark || <span className="cell-placeholder">—</span>}
                          </span>
                        </td>
                        <td className="cell-placeholder">—</td>
                        <td>
                          <div className="table-actions">
                            <button className="action-btn" onClick={() => {
                              // Edit single account: open platform edit modal and focus
                              openEditModal(p);
                            }} title="编辑账号" aria-label="编辑账号">
                              <span className="icon icon-sm"><IconPencil /></span>
                            </button>
                            <button
                              className="action-btn danger"
                              onClick={async () => {
                                if (!confirm(`确定删除账号 "${a.account}" 吗？`)) return;
                                await window.api.db.run('DELETE FROM credential_accounts WHERE id = ?', [a.id]);
                                await loadData();
                                onDataChange?.();
                              }}
                              title="删除账号"
                              aria-label="删除账号"
                            ><span className="icon icon-sm"><IconTrash /></span></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {renderModal()}
      {renderDeleteConfirm()}
    </div>
  );
}
