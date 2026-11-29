import React from 'react';
import { Phone } from 'lucide-react';
import { buildWhatsAppUrl } from '../utils/augustineLogic';
import { WhatsAppIcon } from './WhatsAppIcon';

interface PhoneCellProps {
  phone?: string;
  memberName: string;
  showCallButton?: boolean;
  showWhatsAppButton?: boolean;
  whatsappMessage?: string;
}

/**
 * Uniform straight-line phone column cell:
 * - Fixed-width LTR track keeps numbers like "01080546577" and "+249905096857"
 *   properly formatted (+ on the left) and vertically aligned down the column.
 * - Call & official WhatsApp buttons stay locked on the exact same vertical line across all rows.
 */
export const PhoneCell: React.FC<PhoneCellProps> = React.memo(
  ({
    phone,
    memberName,
    showCallButton = true,
    showWhatsAppButton = true,
    whatsappMessage,
  }) => {
    const cleanPhone = (phone || '').trim();
    const hasPhone = Boolean(cleanPhone && cleanPhone !== '—' && cleanPhone !== '-');

    return (
      <div
        data-testid="phone-cell-track"
        className="inline-flex items-center gap-2.5 whitespace-nowrap"
      >
        <span
          dir="ltr"
          data-testid="phone-number-display"
          className={`inline-block w-[124px] shrink-0 text-left font-mono tabular-nums text-xs leading-none tracking-tight whitespace-nowrap overflow-hidden text-ellipsis ${
            hasPhone
              ? 'text-slate-700 dark:text-slate-300'
              : 'text-slate-400 dark:text-slate-500'
          }`}
          title={hasPhone ? cleanPhone : undefined}
        >
          {hasPhone ? cleanPhone : '—'}
        </span>

        {(showCallButton || showWhatsAppButton) && (
          <div
            data-testid="phone-actions-track"
            className="inline-flex items-center gap-1.5 shrink-0 min-w-[64px]"
          >
            {hasPhone && showCallButton && (
              <a
                href={`tel:${cleanPhone}`}
                aria-label={`اتصال بـ ${memberName}`}
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors shrink-0"
              >
                <Phone className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
            {hasPhone && showWhatsAppButton && (
              <a
                href={buildWhatsAppUrl(cleanPhone, whatsappMessage)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`واتساب ${memberName}`}
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#25D366]/10 dark:bg-[#25D366]/15 hover:bg-[#25D366]/20 transition-colors shrink-0"
              >
                <WhatsAppIcon className="w-5 h-5" />
              </a>
            )}
          </div>
        )}
      </div>
    );
  }
);
PhoneCell.displayName = 'PhoneCell';
