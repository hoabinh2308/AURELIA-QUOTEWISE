'use client';

import { useState } from 'react';
import { formatNumberWithCommas } from '@/lib/number-format';
import { parseLocaleNumber } from '@/lib/parse-locale-number';

export interface MoneyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
  value: string | number | null | undefined;
  onValueChange: (rawNumeric: string) => void;
  allowDecimal?: boolean;
  allowNegative?: boolean;
}

/**
 * Ô nhập số tiền / số lượng tự động định dạng phân cách hàng nghìn khi rời ô
 * và đọc đúng cả định dạng dấu chấm / dấu phẩy (ví dụ: 3,550, 3.550, 18.5, 3,5) qua parseLocaleNumber.
 */
export default function MoneyInput({
  value,
  onValueChange,
  allowDecimal = true,
  allowNegative = false,
  className = 'input num',
  inputMode,
  onFocus,
  onBlur,
  ...rest
}: MoneyInputProps) {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const formatted = formatNumberWithCommas(value, { allowDecimal, allowNegative });

  function handleFocus(e: React.FocusEvent<HTMLInputElement>) {
    setIsFocused(true);
    if (value === null || value === undefined || String(value).trim() === '') {
      setDraft('');
    } else {
      const parsed = parseLocaleNumber(value);
      setDraft(parsed !== null ? String(parsed) : String(value));
    }
    onFocus?.(e);
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const rawTyped = e.target.value;
    const cleaned = allowNegative
      ? rawTyped.replace(/[^0-9.,\s-]/g, '')
      : rawTyped.replace(/[^0-9.,\s]/g, '');
    setDraft(cleaned);
    onValueChange(cleaned);
  }

  function handleBlur(e: React.FocusEvent<HTMLInputElement>) {
    setIsFocused(false);
    const trimmed = draft.trim();
    if (trimmed === '') {
      onValueChange('');
    } else {
      const parsed = parseLocaleNumber(trimmed);
      if (parsed !== null) {
        let normalized = parsed;
        if (!allowNegative && normalized < 0) normalized = Math.abs(normalized);
        if (!allowDecimal) normalized = Math.trunc(normalized);
        onValueChange(String(normalized));
      } else {
        onValueChange('');
      }
    }
    onBlur?.(e);
  }

  return (
    <input
      {...rest}
      type="text"
      inputMode={inputMode ?? (allowDecimal ? 'decimal' : 'numeric')}
      autoComplete="off"
      className={className}
      value={isFocused ? draft : formatted}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
    />
  );
}
