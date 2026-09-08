'use client';

import * as React from 'react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/**
 * A money input that speaks the way the store owner types.
 *
 * "199,90", "199.90", "R$ 199,90" and "1.299,00" all mean the same amount here.
 * The API takes a JSON number, so the string has to be turned into one exactly
 * once — `parseMoney` is that one place, and every screen that accepts an
 * amount goes through it.
 */

/**
 * `null` means "not a number I can trust" — an empty field, a stray letter, a
 * negative sign. The caller decides whether that is an error or simply absent,
 * because a blank desconto is fine and a blank valor is not.
 */
export function parseMoney(input: string): number | null {
  const cleaned = input.replace(/[R$\s ]/gi, '');
  if (cleaned === '') return null;

  // Brazilian typing puts the dot in thousands and the comma on the cents;
  // a value pasted from elsewhere does the opposite. The last separator in the
  // string is normally the decimal one, whichever character it happens to be —
  // "1.299,00" and "1299.00" both land on 1299.
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  const decimalAt = Math.max(lastComma, lastDot);
  const tail = decimalAt === -1 ? '' : cleaned.slice(decimalAt + 1);

  // The one exception, and it is the dangerous one: "1.299" typed here means
  // one thousand two hundred and ninety-nine, not one real and thirty cents.
  // A lone dot followed by exactly three digits is a thousands separator.
  // The mirror case is deliberately NOT applied to the comma — in pt-BR the
  // comma is the decimal mark, so "1,299" stays 1,30 rather than becoming
  // R$ 1.299,00 and overstating a sale a thousandfold.
  const groupingDot = lastComma === -1 && decimalAt === lastDot && /^\d{3}$/.test(tail);

  const normalized =
    decimalAt === -1 || groupingDot
      ? cleaned.replace(/[.,]/g, '')
      : `${cleaned.slice(0, decimalAt).replace(/[.,]/g, '')}.${tail}`;

  if (!/^\d*\.?\d*$/.test(normalized) || normalized === '' || normalized === '.') {
    return null;
  }

  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return null;

  // Two decimals is what the column stores; rounding here means the number in
  // the summary panel is the number the server will keep.
  return Math.round(value * 100) / 100;
}

/** A blank field is a legitimate zero for desconto and frete. */
export function parseMoneyOrZero(input: string): number | null {
  return input.trim() === '' ? 0 : parseMoney(input);
}

interface MoneyFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  inputClassName?: string;
}

export function MoneyField({
  id,
  label,
  value,
  onChange,
  hint,
  placeholder = '0,00',
  disabled,
  invalid,
  className,
  inputClassName,
}: MoneyFieldProps) {
  return (
    <div className={cn('space-y-2', className)}>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <span
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground"
          aria-hidden
        >
          R$
        </span>
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={invalid}
          className={cn('tabular pl-9', inputClassName)}
        />
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
