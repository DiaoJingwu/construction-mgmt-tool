/**
 * SearchInput —— 共用搜索框
 *
 * 三处复用（账号管理 / 发货报表 / 安装报表）：框内左侧放大镜图标 +
 * 有内容时出现的清空按钮。宽度固定 300px（样式在 global.css）。
 */

import React from 'react';
import { IconSearch, IconClose } from './Icons';

export default function SearchInput({
  value = '',
  onChange,
  placeholder = '搜索...',
  label,
  className = '',
}) {
  return (
    <div className={('search-input-wrap ' + className).trim()}>
      <span className="search-input-icon">
        <IconSearch size={16} />
      </span>
      <input
        className="search-input"
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label={label || placeholder}
        onChange={(event) => onChange && onChange(event.target.value)}
      />
      {value ? (
        <button
          type="button"
          className="search-input-clear"
          aria-label="清空搜索"
          onClick={() => onChange && onChange('')}
        >
          <IconClose size={12} />
        </button>
      ) : null}
    </div>
  );
}
