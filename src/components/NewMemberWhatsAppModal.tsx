import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, Send, X } from 'lucide-react';
import { useToasts } from '../context/AppContext';
import { TELEGRAM_BOT_URL, TELEGRAM_BOT_USERNAME } from '../utils/augustineLogic';
import { WhatsAppIcon } from './WhatsAppIcon';

/**
 * Isolated WhatsApp dispatch modal shown immediately whenever a new member is added
 * (from either قاعدة البيانات or تسجيل الحضور, by either a servant or an admin).
 * Subscribes only to ToastContext so opening/closing never re-renders tables.
 */
export const NewMemberWhatsAppModal: React.FC = React.memo(() => {
  const { pendingWhatsAppNotification, dismissWhatsAppNotification } = useToasts();
  const [sentPhones, setSentPhones] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSentPhones({});
    setCopied(false);
  }, [pendingWhatsAppNotification?.id]);

  if (!pendingWhatsAppNotification) return null;

  const {
    memberName,
    phone,
    birthDate,
    ageYears,
    gender,
    addedByName,
    addedByRole,
    addedByGender,
    source,
    message,
    targets,
    telegramDelivered,
    whatsappDelivered,
    whatsappConfigured,
    telegramError,
    whatsappError,
  } = pendingWhatsAppNotification;

  const sentCount = targets.filter((t) => sentPhones[t.phone]).length;
  const allSent = sentCount === targets.length;
  const genderLabel = gender === 'male' ? 'ذكر (شباب)' : 'أنثى (شابات)';
  const roleLabel =
    addedByRole === 'admin' ? 'مسؤول' : addedByGender === 'female' ? 'خادمة' : 'خادم';
  const sourceLabel = source === 'database' ? 'قاعدة البيانات' : 'تسجيل الحضور';

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-slate-950/65 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-member-whatsapp-title"
      data-testid="new-member-whatsapp-modal"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-l from-[#0E2A47] via-[#134E4A] to-[#15803D] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <WhatsAppIcon className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h3
                id="new-member-whatsapp-title"
                className="text-sm sm:text-base font-bold truncate"
              >
                إرسال بيانات المخدوم الجديد عبر واتساب
              </h3>
              <p className="text-[11px] text-emerald-100/90 mt-0.5">
                {telegramDelivered
                  ? 'تم الحفظ وإرسال تليجرام تلقائياً · أرسل واتساب بضغطة واحدة الآن'
                  : 'تم الحفظ بنجاح · اضغط لإرسال الرسالة الجاهزة عبر واتساب فوراً'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismissWhatsAppNotification}
            aria-label="إغلاق نافذة إشعار واتساب"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Live Per-Channel Delivery Status */}
          {(telegramDelivered || telegramError || whatsappError || whatsappConfigured === false) && (
            <div
              data-testid="notification-channel-status"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5 text-[11px] font-semibold"
            >
              {telegramDelivered ? (
                <p className="text-emerald-700 dark:text-emerald-400">
                  ✅ تم إرسال إشعار المخدوم تلقائياً إلى التليجرام (<span dir="ltr" className="font-mono">{TELEGRAM_BOT_USERNAME}</span>) بنجاح.
                </p>
              ) : (
                <p className="text-amber-800 dark:text-amber-300">
                  ⚠️ لم يصل الإشعار التلقائي إلى التليجرام{telegramError ? ` (${telegramError})` : ''} — تأكد من إضافة البوت للقناة وتفعيل /start.
                </p>
              )}
              {!whatsappDelivered && whatsappConfigured === false ? (
                <p className="text-amber-800 dark:text-amber-300">
                  ⚠️ الإرسال التلقائي للواتساب غير مُعدّ بعد في Apps Script (محتاج بيانات GREEN-API أو CallMeBot أو UltraMsg) — اضغط الزر بالأسفل لإرساله يدوياً الآن.
                </p>
              ) : !whatsappDelivered && whatsappError ? (
                <p className="text-red-700 dark:text-red-300">
                  ⚠️ تعذر الإرسال التلقائي للواتساب ({whatsappError}) — اضغط الزر بالأسفل لإرساله فوراً.
                </p>
              ) : null}
            </div>
          )}

          {/* Member Summary Card */}
          <div className="bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/80 dark:border-slate-800 rounded-xl p-3.5 space-y-2 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <span className="text-slate-500 dark:text-slate-400">الاسم: </span>
                <strong className="text-[#0E2A47] dark:text-slate-100">{memberName}</strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">رقم التليفون: </span>
                <strong dir="ltr" className="inline-block font-mono text-[#0E2A47] dark:text-slate-100">
                  {phone || 'غير مسجل'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">العمر: </span>
                <strong className="text-[#0E2A47] dark:text-slate-100">
                  {ageYears !== null ? (
                    <>
                      {ageYears} سنة
                      {birthDate ? (
                        <>
                          {' '}
                          <span dir="ltr" className="inline-block font-mono">
                            ({birthDate})
                          </span>
                        </>
                      ) : null}
                    </>
                  ) : birthDate ? (
                    <span dir="ltr" className="inline-block font-mono">
                      {birthDate}
                    </span>
                  ) : (
                    'غير مسجل'
                  )}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">الجنس: </span>
                <strong className="text-[#0E2A47] dark:text-slate-100">{genderLabel}</strong>
              </div>
            </div>
            <div className="pt-2 border-t border-amber-200/60 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
              <span>
                بواسطة: <strong className="text-[#0E2A47] dark:text-amber-300">{addedByName}</strong> ({roleLabel})
              </span>
              <span>
                المصدر: <strong className="text-[#0E2A47] dark:text-amber-300">{sourceLabel}</strong>
              </span>
            </div>
          </div>

          {/* Direct WhatsApp Send Buttons for Both Numbers */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#0E2A47] dark:text-slate-200">
                رقم الواتساب المستقبِل
              </p>
              <button
                type="button"
                onClick={handleCopyMessage}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    <span className="text-emerald-700 dark:text-emerald-400">تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>نسخ نص الرسالة</span>
                  </>
                )}
              </button>
            </div>

            {targets.map((target, index) => {
              const isSent = Boolean(sentPhones[target.phone]);
              return (
                <a
                  key={target.phone}
                  href={target.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`whatsapp-notify-link-${index}`}
                  onClick={() =>
                    setSentPhones((prev) => ({
                      ...prev,
                      [target.phone]: true,
                    }))
                  }
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border transition-colors ${
                    isSent
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : 'bg-[#25D366]/10 hover:bg-[#25D366]/20 border-[#25D366]/40 text-[#0E2A47] dark:text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <WhatsAppIcon className="w-6 h-6 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-xs font-bold">
                        إرسال رسالة واتساب
                      </span>
                      <span
                        dir="ltr"
                        className="inline-block font-mono tabular-nums text-xs font-semibold text-slate-600 dark:text-slate-300"
                      >
                        {target.phone}
                      </span>
                    </span>
                  </span>

                  {isSent ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>تم الفتح</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#16A34A] text-white text-xs font-bold shrink-0">
                      <span>إرسال الآن</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  )}
                </a>
              );
            })}

            {/* Direct Telegram Bot Link */}
            <a
              href={TELEGRAM_BOT_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="telegram-bot-link"
              className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border bg-sky-50/80 dark:bg-sky-950/30 hover:bg-sky-100/80 dark:hover:bg-sky-900/40 border-sky-300/70 dark:border-sky-800 text-[#0E2A47] dark:text-sky-100 transition-colors"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-7 h-7 rounded-full bg-[#229ED9] text-white flex items-center justify-center shrink-0">
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold">
                    بوت التليجرام التلقائي (
                    <span dir="ltr" className="inline-block font-mono">
                      {TELEGRAM_BOT_USERNAME}
                    </span>
                    )
                  </span>
                  <span className="block text-[11px] text-slate-600 dark:text-slate-400">
                    {telegramDelivered
                      ? 'تم الإرسال للبوت والقنوات المربوطة بنجاح — أضف البوت كأدمن في القناة لتصلها الإشعارات'
                      : 'فعّل التوكن وأضف البوت كأدمن في القناة ليصل الإشعار تلقائياً'}
                  </span>
                </span>
              </span>
              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#229ED9] text-white text-xs font-bold shrink-0">
                <span>فتح البوت</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </a>
          </div>

          {/* Exact Message Preview */}
          <details className="text-xs">
            <summary className="cursor-pointer font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0E2A47] dark:hover:text-slate-200 select-none">
              معاينة نص الرسالة الكامل
            </summary>
            <pre
              data-testid="whatsapp-message-preview"
              className="mt-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap font-sans leading-relaxed"
            >
              {message}
            </pre>
          </details>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={dismissWhatsAppNotification}
            className={`px-5 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer ${
              allSent
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-[#0E2A47] hover:bg-[#1E3A8A] text-white'
            }`}
          >
            {allSent ? 'تم الإرسال · إغلاق' : 'إغلاق'}
          </button>
        </div>
      </div>
    </div>
  );
});
NewMemberWhatsAppModal.displayName = 'NewMemberWhatsAppModal';
