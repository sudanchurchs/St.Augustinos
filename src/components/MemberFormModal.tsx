import React, { useEffect, useState } from 'react';
import { AlertCircle, Calendar, CheckCircle2, Phone, UserPlus, X } from 'lucide-react';
import type { Gender, Member } from '../types/app';
import {
  calculateMemberAge,
  normalizePhoneDigits,
  parsePhoneToCountryAndLocal,
  PHONE_COUNTRY_CONFIG,
  type PhoneCountryCode,
  validateCountryPhone,
  validateMemberBirthDate,
  validateMemberGender,
  validateTripartiteName,
} from '../utils/augustineLogic';

export interface MemberFormSubmission {
  fullName: string;
  phone: string;
  birthDate: string;
  gender: Gender;
  stage: string;
}

interface MemberFormModalProps {
  open: boolean;
  editingMember?: Member | null;
  /** When set (e.g. for male/female servants), locks the member's sector to this gender */
  lockGender?: Gender;
  /** Shows optional college/graduate stage input (used in Master Database) */
  showStage?: boolean;
  onClose: () => void;
  onSubmit: (data: MemberFormSubmission) => { ok: true } | { ok: false; error: string };
}

export const MemberFormModal: React.FC<MemberFormModalProps> = ({
  open,
  editingMember = null,
  lockGender,
  showStage = false,
  onClose,
  onSubmit,
}) => {
  const [fullName, setFullName] = useState('');
  const [country, setCountry] = useState<PhoneCountryCode>('EG');
  const [localDigits, setLocalDigits] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState<Gender | ''>(lockGender ?? '');
  const [stage, setStage] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingMember) {
      setFullName(editingMember.fullName);
      const parsedPhone = parsePhoneToCountryAndLocal(editingMember.phone);
      setCountry(parsedPhone.country);
      setLocalDigits(parsedPhone.localDigits);
      setBirthDate(editingMember.birthDate || '');
      setGender(lockGender ?? editingMember.gender);
      setStage(editingMember.stage || '');
    } else {
      setFullName('');
      setCountry('EG');
      setLocalDigits('');
      setBirthDate('');
      setGender(lockGender ?? '');
      setStage('');
    }
    setFormError('');
  }, [open, editingMember, lockGender]);

  if (!open) return null;

  const countryCfg = PHONE_COUNTRY_CONFIG[country];
  const cleanDigits = normalizePhoneDigits(localDigits);
  const digitCount = cleanDigits.length;
  const computedAge = calculateMemberAge(birthDate);

  let livePhoneHint: { tone: 'neutral' | 'error' | 'ok'; text: string } = {
    tone: 'neutral',
    text: `مطلوب ${countryCfg.requiredDigits} أرقام بعد رمز ${countryCfg.label} (${countryCfg.dialCode})`,
  };
  if (digitCount > 0) {
    if (digitCount < countryCfg.requiredDigits) {
      livePhoneHint = {
        tone: 'error',
        text: `خطأ الرقم ناقص (${digitCount} / ${countryCfg.requiredDigits} أرقام)`,
      };
    } else if (digitCount > countryCfg.requiredDigits) {
      livePhoneHint = {
        tone: 'error',
        text: `خطأ الرقم زايد (${digitCount} / ${countryCfg.requiredDigits} أرقام)`,
      };
    } else {
      livePhoneHint = {
        tone: 'ok',
        text: `رقم ${countryCfg.label} صحيح (${countryCfg.dialCode}${cleanDigits})`,
      };
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const nameCheck = validateTripartiteName(fullName);
    if (!nameCheck.ok) {
      setFormError(nameCheck.error);
      return;
    }

    const phoneCheck = validateCountryPhone(country, localDigits);
    if (!phoneCheck.ok) {
      setFormError(phoneCheck.error);
      return;
    }

    let finalBirthDate = birthDate.trim();
    if (!editingMember || finalBirthDate) {
      const birthCheck = validateMemberBirthDate(finalBirthDate);
      if (!birthCheck.ok) {
        setFormError(birthCheck.error);
        return;
      }
      finalBirthDate = birthCheck.cleanBirthDate;
    }

    const genderCheck = validateMemberGender(lockGender ?? gender);
    if (!genderCheck.ok) {
      setFormError(genderCheck.error);
      return;
    }

    const res = onSubmit({
      fullName: nameCheck.cleanName,
      phone: phoneCheck.formatted,
      birthDate: finalBirthDate,
      gender: genderCheck.gender,
      stage: stage.trim(),
    });

    if (!res.ok) {
      setFormError(res.error);
      return;
    }

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-slate-950/65"
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-form-modal-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/50 text-[#0E2A47] dark:text-[#F2D17B] flex items-center justify-center">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="member-form-modal-title"
                className="text-base font-bold text-[#0E2A47] dark:text-slate-100"
              >
                {editingMember ? 'تعديل بيانات المخدوم' : 'إضافة مخدوم جديد'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                يُضاف المخدوم تلقائياً بالترتيب الأبجدي ويُحفظ في قاعدة البيانات بدون تكرار
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {/* Tripartite Name */}
          <div>
            <label
              htmlFor="member-form-fullname"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              الاسم الثلاثي <span className="text-red-600">*</span>
            </label>
            <input
              id="member-form-fullname"
              type="text"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (formError) setFormError('');
              }}
              placeholder="مثال: مينا جرجس حبيب"
              className="w-full px-3.5 py-2.5 text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
            />
          </div>

          {/* Country Code Selector + Split Dial Code & Digits Box */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="member-form-phone-local"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
              >
                <Phone className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                <span>
                  رقم التليفون <span className="text-red-600">*</span>
                </span>
              </label>

              {/* Country selector */}
              <div
                className="inline-flex items-center gap-1 p-0.5 bg-amber-50 dark:bg-slate-800 border border-amber-200/80 dark:border-slate-700 rounded-xl"
                role="group"
                aria-label="اختيار رمز الدولة"
              >
                {(['EG', 'SD'] as const).map((code) => {
                  const cfg = PHONE_COUNTRY_CONFIG[code];
                  const active = country === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => {
                        setCountry(code);
                        if (formError) setFormError('');
                      }}
                      aria-pressed={active}
                      className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                        active
                          ? 'bg-[#0E2A47] text-[#F2D17B] shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47] dark:hover:text-white'
                      }`}
                    >
                      {cfg.label} ({cfg.dialCode})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dedicated dial code box next to local phone digits box (LTR layout so dial code sits cleanly on the left of digits) */}
            <div dir="ltr" className="flex items-stretch gap-2">
              <input
                type="text"
                readOnly
                tabIndex={-1}
                aria-label="رمز الدولة"
                data-testid="member-dial-code-box"
                value={countryCfg.dialCode}
                className="w-20 shrink-0 text-center px-2.5 py-2.5 text-sm font-mono font-extrabold bg-amber-50 dark:bg-slate-800 border-2 border-amber-300/90 dark:border-slate-600 rounded-xl text-[#0E2A47] dark:text-[#F2D17B] select-none"
              />
              <input
                id="member-form-phone-local"
                type="tel"
                inputMode="numeric"
                value={localDigits}
                onChange={(e) => {
                  setLocalDigits(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder={countryCfg.placeholder}
                aria-label={`أرقام التليفون بعد ${countryCfg.dialCode}`}
                className={`flex-1 px-3.5 py-2.5 text-sm font-mono bg-[#FCF9F2]/70 dark:bg-slate-950 border rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 ${
                  livePhoneHint.tone === 'error'
                    ? 'border-red-400 focus:ring-red-500'
                    : livePhoneHint.tone === 'ok'
                    ? 'border-emerald-400 focus:ring-emerald-600'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-[#1E3A8A]'
                }`}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span
                data-testid="member-phone-live-hint"
                className={`font-semibold flex items-center gap-1 ${
                  livePhoneHint.tone === 'error'
                    ? 'text-red-600 dark:text-red-400'
                    : livePhoneHint.tone === 'ok'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {livePhoneHint.tone === 'ok' && (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                {livePhoneHint.tone === 'error' && (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{livePhoneHint.text}</span>
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {digitCount} / {countryCfg.requiredDigits}
              </span>
            </div>
          </div>

          {/* Birth Date & Gender */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="member-form-bday"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between gap-1"
              >
                <span className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                  <span>
                    تاريخ الميلاد {!editingMember && <span className="text-red-600">*</span>}
                  </span>
                </span>
                {computedAge !== null && (
                  <span
                    data-testid="member-form-live-age"
                    className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400"
                  >
                    العمر: {computedAge} سنة
                  </span>
                )}
              </label>
              <input
                id="member-form-bday"
                type="date"
                required={!editingMember}
                value={birthDate}
                onChange={(e) => {
                  setBirthDate(e.target.value);
                  if (formError) setFormError('');
                }}
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>

            <div>
              <label
                htmlFor="member-form-gender"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                الجنس <span className="text-red-600">*</span>
              </label>
              {lockGender ? (
                <div
                  id="member-form-gender"
                  className={`w-full px-3.5 py-2.5 text-sm font-bold rounded-xl border ${
                    lockGender === 'male'
                      ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200 border-indigo-200 dark:border-indigo-900'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-900'
                  }`}
                >
                  {lockGender === 'male' ? 'شباب (ذكر)' : 'شابات (أنثى)'}
                </div>
              ) : (
                <select
                  id="member-form-gender"
                  required
                  value={gender}
                  onChange={(e) => {
                    setGender(e.target.value as Gender | '');
                    if (formError) setFormError('');
                  }}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                >
                  <option value="">-- اختر الجنس --</option>
                  <option value="male">شباب (ذكر)</option>
                  <option value="female">شابات (أنثى)</option>
                </select>
              )}
            </div>
          </div>

          {showStage && (
            <div>
              <label
                htmlFor="member-form-stage"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                الكلية / الخريجين (اختياري)
              </label>
              <input
                id="member-form-stage"
                type="text"
                value={stage}
                onChange={(e) => setStage(e.target.value)}
                placeholder="مثال: هندسة - الفرقة الثالثة أو خريج"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs font-bold text-red-700 dark:text-red-300 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] hover:brightness-110 text-white rounded-xl shadow-xs cursor-pointer"
            >
              {editingMember ? 'حفظ التعديلات' : 'إضافة المخدوم'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
