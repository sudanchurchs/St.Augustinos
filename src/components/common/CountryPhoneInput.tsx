import React from 'react';
import { AlertCircle, CheckCircle2, Phone } from 'lucide-react';
import {
  normalizePhoneDigitsOnly,
  PHONE_COUNTRIES,
  validateCountryPhone,
  type PhoneCountryCode,
} from '../../utils/competitionsShared';

interface CountryPhoneInputProps {
  id: string;
  label: string;
  country: PhoneCountryCode;
  digits: string;
  onCountryChange: (country: PhoneCountryCode) => void;
  onDigitsChange: (digits: string) => void;
  disabled?: boolean;
  required?: boolean;
  fieldLabel?: string;
  showValidation?: boolean;
  testIdPrefix?: string;
}

export const CountryPhoneInput: React.FC<CountryPhoneInputProps> = ({
  id,
  label,
  country,
  digits,
  onCountryChange,
  onDigitsChange,
  disabled = false,
  required = true,
  fieldLabel = 'الرقم',
  showValidation = true,
  testIdPrefix,
}) => {
  const spec = PHONE_COUNTRIES[country];
  const validation = validateCountryPhone(country, digits, fieldLabel);
  const hasInput = digits.length > 0;
  const isError = showValidation && hasInput && !validation.ok;
  const isValid = showValidation && hasInput && validation.ok;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="block text-xs font-bold text-slate-700 dark:text-slate-300"
        >
          {label}
        </label>
        <div
          role="group"
          aria-label={`اختر رمز الدولة لـ ${label}`}
          className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/80 dark:border-slate-700"
        >
          {(['EG', 'SD'] as PhoneCountryCode[]).map((code) => {
            const c = PHONE_COUNTRIES[code];
            const active = country === code;
            return (
              <button
                key={code}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                data-testid={testIdPrefix ? `${testIdPrefix}-country-${code}` : undefined}
                onClick={() => onCountryChange(code)}
                className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-[#0E2A47] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-amber-100/70 dark:hover:bg-slate-800'
                }`}
              >
                <span>{c.flag}</span>{' '}
                <span>{c.label}</span>{' '}
                <span dir="ltr" className="font-mono">
                  {c.dialCode}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        dir="ltr"
        className={`flex items-stretch rounded-xl border bg-[#FCF9F2]/60 dark:bg-slate-950 overflow-hidden transition-all ${
          isError
            ? 'border-red-400 dark:border-red-500 ring-1 ring-red-400/40'
            : isValid
            ? 'border-emerald-500 dark:border-emerald-500'
            : 'border-slate-300 dark:border-slate-700 focus-within:ring-2 focus-within:ring-[#1E3A8A] focus-within:border-[#1E3A8A]'
        } ${disabled ? 'opacity-75 bg-slate-100 dark:bg-slate-900' : ''}`}
      >
        <div
          data-testid={testIdPrefix ? `${testIdPrefix}-dialcode` : undefined}
          className="inline-flex items-center gap-1.5 px-3 bg-amber-50/90 dark:bg-slate-800 border-r border-amber-200/80 dark:border-slate-700 text-[#0E2A47] dark:text-[#F2D17B] font-mono font-bold text-sm select-none shrink-0"
        >
          <span>{spec.flag}</span>
          <span>{spec.dialCode}</span>
        </div>
        <div className="relative flex-1 min-w-0">
          <input
            id={id}
            data-testid={testIdPrefix ? `${testIdPrefix}-input` : undefined}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            disabled={disabled}
            required={required}
            value={digits}
            onChange={(e) => onDigitsChange(normalizePhoneDigitsOnly(e.target.value))}
            placeholder={spec.placeholder}
            className="w-full h-full px-3 py-2.5 text-sm font-mono text-left bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
          />
          <Phone
            className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 right-3 pointer-events-none"
            aria-hidden="true"
          />
        </div>
      </div>

      {isError && (
        <p
          role="alert"
          data-testid={testIdPrefix ? `${testIdPrefix}-error` : undefined}
          className="flex items-center gap-1.5 text-[11px] font-bold text-red-600 dark:text-red-400"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{validation.error}</span>
        </p>
      )}
      {isValid && (
        <p
          data-testid={testIdPrefix ? `${testIdPrefix}-valid` : undefined}
          className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            الرقم صحيح:{' '}
            <span dir="ltr" className="font-mono">
              {validation.fullNumber}
            </span>
          </span>
        </p>
      )}
      {!hasInput && !disabled && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {country === 'EG'
            ? 'أدخل 10 أرقام بعد رمز الدولة (+20)'
            : 'أدخل 9 أرقام بعد رمز الدولة (+249)'}
        </p>
      )}
    </div>
  );
};
