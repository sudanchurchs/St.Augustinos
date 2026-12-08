import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Cake,
  CalendarClock,
  CalendarDays,
  History,
  Phone,
  Search,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Gender } from '../types/app';
import {
  type BirthdayEntryUTC,
  buildWhatsAppUrl,
  getBirthdaysBreakdownUTC,
  getTrueUTCDate,
  getVisibleMembersForUser,
  matchesMemberSearch,
} from '../utils/augustineLogic';
import { WhatsAppIcon } from './WhatsAppIcon';

type BirthdayFilterTab = 'all' | 'today' | 'upcoming_week' | 'previous_week' | 'within_30_days';

function formatBirthdayRelativeBadge(entry: BirthdayEntryUTC): {
  label: string;
  className: string;
} {
  if (entry.dayOffset === 0) {
    return {
      label: 'عيد ميلاده اليوم!',
      className:
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    };
  }
  if (entry.dayOffset === 1) {
    return {
      label: 'غداً (بعد يوم)',
      className:
        'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    };
  }
  if (entry.dayOffset === 2) {
    return {
      label: 'بعد يومين',
      className:
        'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
    };
  }
  if (entry.dayOffset > 2) {
    return {
      label: `بعد ${entry.dayOffset} ${entry.dayOffset <= 10 ? 'أيام' : 'يوماً'}`,
      className:
        'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
    };
  }
  if (entry.dayOffset === -1) {
    return {
      label: 'أمس (منذ يوم)',
      className:
        'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    };
  }
  if (entry.dayOffset === -2) {
    return {
      label: 'منذ يومين',
      className:
        'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    };
  }
  return {
    label: `منذ ${entry.absDays} أيام`,
    className:
      'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  };
}

export const BirthdaysView: React.FC = () => {
  const { currentUser, members, pushToast } = useApp();
  const [activeFilter, setActiveFilter] = useState<BirthdayFilterTab>('all');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [adminGenderFilter, setAdminGenderFilter] = useState<'all' | Gender>('all');
  const [utcToday, setUtcToday] = useState<string>(() => getTrueUTCDate());

  useEffect(() => {
    const syncDate = () => {
      if (document.visibilityState !== 'visible') return;
      const fresh = getTrueUTCDate();
      setUtcToday((prev) => (prev === fresh ? prev : fresh));
    };
    const timer = window.setInterval(syncDate, 30000);
    document.addEventListener('visibilitychange', syncDate);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncDate);
    };
  }, []);

  const visibleMembers = useMemo(
    () => (currentUser ? getVisibleMembersForUser(members, currentUser, adminGenderFilter) : []),
    [members, currentUser, adminGenderFilter]
  );

  const searchedMembers = useMemo(
    () => visibleMembers.filter((m) => matchesMemberSearch(m, deferredSearch)),
    [visibleMembers, deferredSearch]
  );

  const breakdown = useMemo(
    () => getBirthdaysBreakdownUTC(searchedMembers, utcToday),
    [searchedMembers, utcToday]
  );

  if (!currentUser) return null;

  const isAdmin = currentUser.role === 'admin';

  const renderSection = (params: {
    id: string;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    entries: BirthdayEntryUTC[];
    emptyText: string;
    accentBorder: string;
  }) => {
    const { id, title, subtitle, icon, entries, emptyText, accentBorder } = params;

    return (
      <section
        key={id}
        data-testid={`birthdays-section-${id}`}
        className={`bg-white dark:bg-slate-900 border ${accentBorder} rounded-2xl shadow-sm overflow-hidden`}
      >
        <div className="px-5 py-3.5 border-b border-amber-200/60 dark:border-slate-800 bg-amber-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {icon}
            <div>
              <h3 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                {title}{' '}
                <span className="font-mono tabular-nums text-[#C99B3B]">({entries.length})</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
            </div>
          </div>
        </div>

        {entries.length === 0 ? (
          <p className="py-8 px-5 text-center text-xs text-slate-500 dark:text-slate-400">
            {emptyText}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {entries.map((entry) => {
              const { member } = entry;
              const badge = formatBirthdayRelativeBadge(entry);
              const firstName = member.fullName.split(' ')[0];
              const hasValidPhone = Boolean(member.phone && member.phone.trim() && member.phone !== '—');
              const greeting =
                entry.dayOffset < 0
                  ? `كل سنة وأنت طيب يا ${firstName}! أسرة القديس أغسطينوس بتتمنالك سنة جديدة مليانة فرح وبركة.`
                  : `كل سنة وأنت طيب يا ${firstName}! أسرة القديس أغسطينوس بتتمنالك عيد ميلاد سعيد وسنة جديدة مليانة فرح وبركة.`;

              return (
                <li
                  key={`${id}-${member.id}`}
                  className="px-4 sm:px-5 py-3.5 flex flex-col gap-2.5 hover:bg-amber-50/30 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p
                        data-testid={`birthday-member-name-${member.id}`}
                        className="font-bold text-sm text-[#0E2A47] dark:text-slate-100"
                      >
                        {member.fullName}
                      </p>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          member.gender === 'male'
                            ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}
                      >
                        {member.gender === 'male' ? 'شباب' : 'شابات'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        تاريخ الميلاد:{' '}
                        <strong dir="ltr" className="inline-block font-mono text-slate-700 dark:text-slate-300">
                          {member.birthDate}
                        </strong>
                      </span>
                      <span>
                        موعد الاحتفال (UTC):{' '}
                        <strong dir="ltr" className="inline-block font-mono text-[#0E2A47] dark:text-amber-300">
                          {entry.celebrationDateUTC}
                        </strong>
                      </span>
                      {hasValidPhone && (
                        <span dir="ltr" className="inline-block font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {member.phone}
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    data-testid={`birthday-member-actions-${member.id}`}
                    className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100/80 dark:border-slate-800/80"
                  >
                    {hasValidPhone ? (
                      <>
                        <a
                          href={`tel:${member.phone}`}
                          aria-label={`اتصال بـ ${member.fullName}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-bold transition-colors whitespace-nowrap"
                        >
                          <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>اتصال</span>
                        </a>
                        <a
                          href={buildWhatsAppUrl(member.phone, greeting)}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`تهنئة واتساب لـ ${member.fullName}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366]/15 dark:bg-[#25D366]/20 text-[#128C7E] dark:text-[#4ADE80] hover:bg-[#25D366]/25 text-xs font-bold transition-colors whitespace-nowrap"
                        >
                          <WhatsAppIcon className="w-4 h-4 shrink-0" />
                          <span>تهنئة واتساب</span>
                        </a>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          pushToast(`لا يوجد رقم تليفون مسجل للمخدوم ${member.fullName}`, 'warning')
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>بدون رقم</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-l from-[#0E2A47] via-[#163B6B] to-[#1E3A8A] text-white rounded-2xl p-5 sm:p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#C99B3B]/20 border border-[#F2D17B]/40 flex items-center justify-center shrink-0">
            <Cake className="w-6 h-6 text-[#F2D17B]" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-bold">أعياد الميلاد</h2>
            <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
              متابعة أعياد ميلاد اليوم الحالي والأسبوع القادم والأسبوع السابق وخلال 30 يوم بالتوقيت
              العالمي (UTC)
            </p>
          </div>
        </div>

        <div className="px-4 py-2 rounded-xl bg-white/10 border border-white/20 text-xs flex items-center gap-2 whitespace-nowrap">
          <CalendarDays className="w-4 h-4 text-[#F2D17B]" aria-hidden="true" />
          <span className="text-blue-100">التاريخ العالمي (UTC):</span>
          <strong dir="ltr" data-testid="birthdays-utc-date" className="font-mono text-[#F2D17B]">
            {utcToday}
          </strong>
        </div>
      </div>

      {/* 4 Interactive KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {(
          [
            {
              key: 'today' as const,
              label: 'أعياد ميلاد اليوم (UTC)',
              count: breakdown.today.length,
              icon: Sparkles,
              tone: 'emerald',
            },
            {
              key: 'upcoming_week' as const,
              label: 'الأسبوع القادم (+7 أيام)',
              count: breakdown.upcomingWeek.length,
              icon: CalendarClock,
              tone: 'amber',
            },
            {
              key: 'previous_week' as const,
              label: 'الأسبوع السابق (-7 أيام)',
              count: breakdown.previousWeek.length,
              icon: History,
              tone: 'slate',
            },
            {
              key: 'within_30_days' as const,
              label: 'خلال 30 يوم',
              count: breakdown.within30Days.length,
              icon: Cake,
              tone: 'indigo',
            },
          ] as const
        ).map((card) => {
          const Icon = card.icon;
          const isSelected = activeFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setActiveFilter(isSelected ? 'all' : card.key)}
              aria-pressed={isSelected}
              className={`text-start p-4 rounded-2xl border transition-colors cursor-pointer shadow-xs ${
                isSelected
                  ? 'bg-[#0E2A47] text-white border-[#C99B3B] ring-2 ring-[#C99B3B]/40'
                  : 'bg-white dark:bg-slate-900 border-amber-200/70 dark:border-slate-800 hover:border-[#C99B3B]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span
                  className={`text-xs font-bold ${
                    isSelected ? 'text-[#F2D17B]' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {card.label}
                </span>
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isSelected ? 'text-[#F2D17B]' : 'text-[#C99B3B]'
                  }`}
                  aria-hidden="true"
                />
              </div>
              <p
                className={`text-2xl font-extrabold font-mono tabular-nums ${
                  isSelected ? 'text-white' : 'text-[#0E2A47] dark:text-white'
                }`}
              >
                {card.count}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filter Tabs + Search + Admin Sector Filter */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-3.5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="تصفية أعياد الميلاد">
            {(
              [
                ['all', 'عرض الكل'],
                ['today', `اليوم (${breakdown.today.length})`],
                ['upcoming_week', `الأسبوع القادم (${breakdown.upcomingWeek.length})`],
                ['previous_week', `الأسبوع السابق (${breakdown.previousWeek.length})`],
                ['within_30_days', `خلال 30 يوم (${breakdown.within30Days.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeFilter === key}
                onClick={() => setActiveFilter(key)}
                className={`px-3.5 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
                  activeFilter === key
                    ? 'bg-[#0E2A47] text-[#F2D17B] shadow-xs'
                    : 'bg-amber-50/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-amber-100 dark:hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {isAdmin && (
            <div className="flex items-center gap-1 p-1 bg-amber-50 dark:bg-slate-800 rounded-xl border border-amber-200/70 dark:border-slate-700">
              {(
                [
                  ['all', 'الكل'],
                  ['male', 'شباب'],
                  ['female', 'شابات'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setAdminGenderFilter(val)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    adminGenderFilter === val
                      ? 'bg-[#0E2A47] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47] dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث فوري بالاسم أو رقم التليفون داخل أعياد الميلاد..."
            aria-label="بحث في أعياد الميلاد"
            className="w-full ps-10 pe-3.5 py-2.5 text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
          />
        </div>
      </div>

      {/* Sections */}
      <div className="space-y-5">
        {(activeFilter === 'all' || activeFilter === 'today') &&
          renderSection({
            id: 'today',
            title: 'أعياد ميلاد اليوم الحالي (بالتوقيت العالمي UTC)',
            subtitle: `المخدومون الذين يوافق عيد ميلادهم اليوم ${utcToday} بالتوقيت العالمي`,
            icon: <Sparkles className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />,
            entries: breakdown.today,
            emptyText: 'لا توجد أعياد ميلاد مسجلة لليوم الحالي بالتوقيت العالمي.',
            accentBorder: 'border-emerald-300/80 dark:border-emerald-900/60',
          })}

        {(activeFilter === 'all' || activeFilter === 'upcoming_week') &&
          renderSection({
            id: 'upcoming_week',
            title: 'أعياد الميلاد القادمة (خلال الأسبوع القادم)',
            subtitle: 'جميع أعياد الميلاد في الأيام السبعة القادمة بدءاً من غد بالتوقيت العالمي',
            icon: <CalendarClock className="w-5 h-5 text-[#C99B3B] shrink-0" aria-hidden="true" />,
            entries: breakdown.upcomingWeek,
            emptyText: 'لا توجد أعياد ميلاد خلال الأسبوع القادم.',
            accentBorder: 'border-amber-200/80 dark:border-slate-800',
          })}

        {(activeFilter === 'all' || activeFilter === 'previous_week') &&
          renderSection({
            id: 'previous_week',
            title: 'أعياد الميلاد السابقة (الأسبوع السابق)',
            subtitle: 'جميع أعياد الميلاد التي مرّت خلال الأيام السبعة السابقة بالتوقيت العالمي',
            icon: <History className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />,
            entries: breakdown.previousWeek,
            emptyText: 'لا توجد أعياد ميلاد خلال الأسبوع السابق.',
            accentBorder: 'border-slate-200 dark:border-slate-800',
          })}

        {(activeFilter === 'all' || activeFilter === 'within_30_days') &&
          renderSection({
            id: 'within_30_days',
            title: 'أعياد الميلاد خلال 30 يوم',
            subtitle: 'جميع أعياد الميلاد اليوم والقادمة خلال الثلاثين يوماً المقبلة بالتوقيت العالمي',
            icon: <Cake className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />,
            entries: breakdown.within30Days,
            emptyText: 'لا توجد أعياد ميلاد خلال الثلاثين يوماً القادمة.',
            accentBorder: 'border-indigo-200/80 dark:border-slate-800',
          })}
      </div>
    </div>
  );
};
