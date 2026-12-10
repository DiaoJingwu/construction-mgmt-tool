import React from 'react';
import { Selector } from '@astryxdesign/core/Selector';

/**
 * Selector — 项目下拉选择器（基于 astryx 官方 Selector）
 *
 * astryx 的 Selector 不是原生 <select>：
 *   · 触发器是一个 role="combobox" 的按钮，标签写在按钮内；
 *   · 点开后是一个浮层选项列表，每项 role="option"；
 *   · 没有原生 select 的 <option> 子节点，也不参与表单原生序列化
 *     （需要表单名时用 htmlName，astryx 会挂一个隐藏 input）。
 *
 * 兼容点：
 *   · label 必填且用于无障碍名；表格里的下拉没有可见文案，
 *     默认 isLabelHidden 让它只留在无障碍树里；
 *   · onChange 收到的是**字符串** value（astryx 的契约），
 *     调用方需要数字时自行 Number() 转换；
 *   · 保留 className 钩子（.ui-selector）便于适配层压样式。
 */
export default function SelectorControl({
  label,
  value,
  onChange,
  options = [],
  placeholder = '请选择',
  size = 'md',
  variant = 'input',
  hideLabel = true,
  disabled = false,
  className = '',
  ...rest
}) {
  // astryx 的 Selector 是 Field 组合控件：直接传 className 会被忽略并告警，
  // 外框要走 containerClassName，控件盒要走 controlClassName。
  const classes = ['ui-selector', className].filter(Boolean).join(' ');

  return (
    <Selector
      {...rest}
      label={label}
      options={options}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      size={size}
      variant={variant}
      isLabelHidden={hideLabel}
      isDisabled={disabled}
      containerClassName={classes}
      controlClassName="ui-selector-control"
    />
  );
}
