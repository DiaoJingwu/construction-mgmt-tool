import React, { useContext, useMemo } from 'react';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TextArea } from '@astryxdesign/core/TextArea';
import { FormLayoutContext } from '@astryxdesign/core/FormLayout';

/**
 * TextField — 项目输入框（基于 astryx 官方 TextInput / TextArea）
 *
 * astryx 的输入组件自带 label / description / status 三段结构与校验态，
 * 项目原生的 <label> + <input> 组合由它接管；对外接口保持项目习惯：
 *   value / onChange(e) / placeholder / disabled / required / rows(multiline)
 *
 * 兼容点：
 *   · rows 在 multiline 分支显式透传给 astryx TextArea（astryx 默认 3 行，
 *     项目原生 textarea 用的是 2 行，不透传会被撒高）；
 *   · onChange 仍是 React 合成事件（astryx 原生是 (value, e)），
 *     这里转回 (e) 以免改动全部调用点；
 *   · required=true 时用中文惯例的红色星号（.required-mark）替代 astryx
 *     默认的英文灰色「∙ Required」后缀：通过 FormLayoutContext 的
 *     defaultOptionality='required' 抑制 astryx 内置文本后缀，同时保留底层
 *     <input>/<textarea> 的 aria-required="true" 无障碍语义；
 *   · 项目 CSS 里的 .form-group input 规则不再命中 astryx 渲染的控件
 *     （它用 .astryx-text-input-control 包裹），视觉由 astryx 负责；
 *   · 保留 className 钩子，便于定位与后续统一。
 */
export default function TextField({
  label,
  value = '',
  onChange,
  placeholder,
  disabled = false,
  required = false,
  hideLabel = false,
  multiline = false,
  rows = 2,
  className = '',
  name,
  autoFocus,
  ...rest
}) {
  const parentLayout = useContext(FormLayoutContext);
  const requiredLayout = useMemo(
    () => ({ ...parentLayout, defaultOptionality: 'required' }),
    [parentLayout]
  );

  const handleChange = (nextValue, event) => {
    if (onChange) onChange(event);
  };

  const displayLabel =
    required && label && !hideLabel ? (
      <>
        {label} <span className="required-mark" aria-hidden="true">*</span>
      </>
    ) : (
      label
    );

  const control = multiline ? (
    <TextArea
      {...rest}
      label={displayLabel}
      value={value}
      onChange={handleChange}
      placeholder={placeholder}
      isDisabled={disabled}
      isRequired={required}
      isLabelHidden={hideLabel}
      htmlName={name}
      hasAutoFocus={autoFocus}
      containerClassName={className}
      rows={rows}
    />
  ) : (
    <TextInput
      {...rest}
      label={displayLabel}
      value={value}
      onChange={handleChange}
      placeholder={placeholder}
      isDisabled={disabled}
      isRequired={required}
      isLabelHidden={hideLabel}
      htmlName={name}
      hasAutoFocus={autoFocus}
      containerClassName={className}
    />
  );

  if (required) {
    return (
      <FormLayoutContext.Provider value={requiredLayout}>
        {control}
      </FormLayoutContext.Provider>
    );
  }

  return control;
}
