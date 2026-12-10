import React from 'react';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';

/**
 * Checkbox — 项目复选框（基于 astryx 官方 CheckboxInput）
 *
 * 兼容点：
 *   · astryx 的受控值叫 value（boolean | 'indeterminate'），
 *     这里对外用项目习惯的 checked / indeterminate；
 *   · astryx 的 onChange 签名是 (checked, e)，这里转回 onChange(e)，
 *     调用方读 e.target.checked 即可；
 *   · astryx 的 label 是必填 string；表格里的复选框没有可见文案，
 *     用 hideLabel 让它只留在无障碍树里（仍是 <label for>，不包住 input，
 *     所以 document.querySelector('label input[type=checkbox]') 仍然为空）；
 *   · 禁用态同时给原生 disabled 与 aria-disabled（与 ui/Button 一致），
 *     让 jest-dom 的 toBeDisabled() 断言成立。
 */
export default function Checkbox({
  checked = false,
  indeterminate = false,
  onChange,
  disabled = false,
  label = '',
  hideLabel = true,
  size = 'sm',
  className = '',
  ...rest
}) {
  const classes = ['ui-checkbox', 'ui-checkbox-' + size, className].filter(Boolean).join(' ');

  const handleChange = (nextChecked, event) => {
    if (onChange) onChange(event);
  };

  return (
    <CheckboxInput
      {...rest}
      label={label}
      value={indeterminate ? 'indeterminate' : !!checked}
      onChange={handleChange}
      isDisabled={disabled}
      isLabelHidden={hideLabel}
      size={size}
      disabled={disabled ? true : undefined}
      className={classes}
    />
  );
}
