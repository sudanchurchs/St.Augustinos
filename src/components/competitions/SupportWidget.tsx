import React, { useState } from 'react';
import { CheckCircle2, HelpCircle, MessageCircle, Send, X } from 'lucide-react';
import type { CompetitionUserPublic, SupportTicketType } from '../../types/competitions';
import { competitionsApi } from '../../utils/competitionsApi';
import { SUPPORT_TYPE_LABELS } from '../../utils/competitionsShared';
import { WhatsAppIcon } from '../WhatsAppIcon';

interface SupportWidgetProps {
  currentUser: CompetitionUserPublic | null;
  whatsAppNumber: string;
  welcomeText: string;
}

export const SupportWidget: React.FC<SupportWidgetProps> = ({
  currentUser,
  whatsAppNumber,
  welcomeText,
}) => {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [type, setType] = useState<SupportTicketType>('forgot_password');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const openModal = () => {
    setFullName(currentUser?.fullName || '');
    setPhone(currentUser?.rawPhone || '');
    setError('');
    setSent(false);
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      await competitionsApi.submitSupport({ fullName, phone, type, message });
      setSent(true);
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال طلب الدعم.');
    } finally {
      setSubmitting(false);
    }
  };

  const cleanWa = String(whatsAppNumber ?? '').replace(/\D/g, '');

  return (
    <>
      {/* Fixed floating support trigger button (compact icon on mobile to never overlap buttons) */}
      <button
        type="button"
        onClick={openModal}
        data-testid="competitions-support-fab"
        aria-label="تحتاج مساعدة؟"
        title="تحتاج مساعدة؟"
        className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] start-3 sm:bottom-[calc(1rem+env(safe-area-inset-bottom))] sm:start-4 z-40 inline-flex items-center justify-center gap-2 w-10 h-10 sm:w-auto sm:h-auto sm:px-4 sm:py-2.5 rounded-full bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white border-2 border-[#C99B3B]/80 shadow-lg hover:brightness-110 transition-all text-xs font-bold cursor-pointer"
      >
        <HelpCircle className="w-5 h-5 sm:w-4 sm:h-4 text-[#F2D17B] shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">تحتاج مساعدة؟</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-slate-950/65"
          role="dialog"
          aria-modal="true"
          aria-labelledby="support-modal-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
            <div className="bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <MessageCircle className="w-5 h-5 text-[#F2D17B] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <h3 id="support-modal-title" className="text-sm font-bold">
                    التواصل والدعم الفني — المسابقات
                  </h3>
                  <p className="text-[11px] text-blue-100/85 truncate">
                    أرسل مشكلتك وسيتابعها مسؤول المسابقات
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="إغلاق نافذة الدعم"
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {welcomeText && (
                <p className="text-xs text-slate-600 dark:text-slate-300 bg-amber-50/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 rounded-xl p-3 leading-relaxed">
                  {welcomeText}
                </p>
              )}

              {cleanWa && (
                <a
                  href={`https://wa.me/${cleanWa}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/40 text-[#0E2A47] dark:text-emerald-200 text-xs font-bold transition-colors"
                >
                  <WhatsAppIcon className="w-5 h-5 shrink-0" />
                  <span>التواصل المباشر عبر واتساب الدعم</span>
                </a>
              )}

              {sent ? (
                <div className="py-6 px-4 text-center space-y-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-xl">
                  <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" aria-hidden="true" />
                  <h4 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    تم إرسال طلب الدعم بنجاح
                  </h4>
                  <p className="text-xs text-emerald-800/90 dark:text-emerald-300 leading-relaxed">
                    وصلت رسالتك إلى لوحة مسؤول المسابقات وسيتم التواصل معك على رقم التليفون المسجل.
                  </p>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="px-5 py-2 text-xs font-bold rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
                  <div>
                    <label htmlFor="sup-name" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      الاسم
                    </label>
                    <input
                      id="sup-name"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="اسمك بالكامل"
                      required
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                    />
                  </div>

                  <div>
                    <label htmlFor="sup-phone" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      رقم التليفون
                    </label>
                    <input
                      id="sup-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01XXXXXXXXX أو +2499XXXXXXXX"
                      required
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                    />
                  </div>

                  <div>
                    <label htmlFor="sup-type" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      نوع المشكلة
                    </label>
                    <select
                      id="sup-type"
                      value={type}
                      onChange={(e) => setType(e.target.value as SupportTicketType)}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                    >
                      {(Object.keys(SUPPORT_TYPE_LABELS) as SupportTicketType[]).map((k) => (
                        <option key={k} value={k}>
                          {SUPPORT_TYPE_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="sup-msg" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      شرح المشكلة
                    </label>
                    <textarea
                      id="sup-msg"
                      rows={3}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="اكتب تفاصيل المشكلة بوضوح..."
                      required
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                    />
                  </div>

                  {error && (
                    <p role="alert" className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] hover:brightness-110 text-white text-sm font-bold shadow-sm cursor-pointer disabled:opacity-60"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>{submitting ? 'جاري الإرسال...' : 'إرسال طلب الدعم'}</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
