import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  FileQuestion,
  Link2,
  PlayCircle,
  Search,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { CompetitionUserPublic, PublicCompetitionSummary } from '../../types/competitions';
import { competitionsApi, type PublicSeriesPayload } from '../../utils/competitionsApi';
import {
  buildCompetitionShareUrl,
  copyTextToClipboard,
  formatPercentDisplay,
  formatPointsArabic,
} from '../../utils/competitionsShared';
import { StarRating } from './StarRating';

interface CompetitionsHubViewProps {
  user: CompetitionUserPublic | null;
  refreshTick: number;
  adminConfigured: boolean;
  onOpenCompetition: (slug: string) => void;
  onRequestAuth: (mode?: 'login' | 'register' | 'setup_admin') => void;
}

export const CompetitionsHubView: React.FC<CompetitionsHubViewProps> = ({
  user,
  refreshTick,
  adminConfigured,
  onOpenCompetition,
  onRequestAuth,
}) => {
  const [seriesList, setSeriesList] = useState<PublicSeriesPayload[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin';

  const handleCopyLink = async (compId: string, slug: string) => {
    if (!isAdmin) return;
    const ok = await copyTextToClipboard(buildCompetitionShareUrl(slug));
    if (ok) {
      setCopiedId(compId);
      window.setTimeout(() => setCopiedId((prev) => (prev === compId ? null : prev)), 2000);
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    competitionsApi
      .getPublicList()
      .then((res) => {
        if (!active) return;
        setSeriesList(res.series);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'تعذر تحميل المسابقات حالياً.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick, user?.id]);

  const filteredSeries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return seriesList
      .filter((s) => selectedSeriesId === 'all' || s.id === selectedSeriesId)
      .map((s) => {
        const comps = s.competitions.filter((c) => {
          if (!q) return true;
          return (
            c.title.toLowerCase().includes(q) ||
            c.description.toLowerCase().includes(q) ||
            s.title.toLowerCase().includes(q)
          );
        });
        return { ...s, competitions: comps };
      })
      .filter((s) => s.competitions.length > 0 || (!q && selectedSeriesId === s.id));
  }, [seriesList, search, selectedSeriesId]);

  const totalPublished = useMemo(
    () =>
      seriesList.reduce(
        (acc, s) => acc + s.competitions.filter((c) => c.status === 'published').length,
        0
      ),
    [seriesList]
  );

  const renderStatusBadge = (comp: PublicCompetitionSummary) => {
    if (comp.status === 'archived') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
          مؤرشفة
        </span>
      );
    }
    if (!user) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 dark:bg-amber-950/50 text-[#8B6514] dark:text-[#F2D17B]">
          متاحة الآن
        </span>
      );
    }
    if (comp.userStatus === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
          مكتملة
        </span>
      );
    }
    if (comp.userStatus === 'in_progress') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-blue-100 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300">
          <Clock className="w-3 h-3" aria-hidden="true" />
          قيد الحل
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 dark:bg-amber-950/50 text-[#8B6514] dark:text-[#F2D17B]">
        لم تبدأ بعد
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Hero Banner matching St. Augustine Navy + Gold Palette */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-l from-[#0E2A47] via-[#153963] to-[#1E3A8A] text-white p-6 sm:p-8 shadow-lg">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-[#F2D17B]">
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>مسابقات الكتاب المقدس والدراسة الروحية</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold leading-snug">
              مسابقات أسرة القديس أغسطينوس
            </h1>
            <p className="text-sm text-blue-100/90 leading-relaxed">
              تصفّح المسابقات المنشورة حسب السلسلة والأجزاء، اختبر معلوماتك، واحصل على نتيجتك الفورية مع تقييم النجوم من 5.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="px-4 py-3 rounded-xl bg-white/10 border border-white/15 text-center min-w-[110px]">
              <div className="text-2xl font-mono font-bold text-[#F2D17B]">{totalPublished}</div>
              <div className="text-[11px] text-blue-100">مسابقة متاحة</div>
            </div>
            {!user && (
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => onRequestAuth('register')}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#C99B3B] to-[#F2D17B] text-[#0E2A47] text-xs font-bold shadow-md hover:brightness-105 cursor-pointer whitespace-nowrap"
                >
                  إنشاء حساب مشارك
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Search & Series Filter */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shadow-xs">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم السلسلة أو جزء المسابقة..."
            className="w-full ps-10 pe-3.5 py-2.5 text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
          />
        </div>

        <select
          value={selectedSeriesId}
          onChange={(e) => setSelectedSeriesId(e.target.value)}
          aria-label="تصفية حسب السلسلة"
          className="px-3.5 py-2.5 text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] sm:min-w-[200px]"
        >
          <option value="all">كل السلاسل</option>
          {seriesList.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
      </div>

      {/* Loading / Error / Content */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-10 text-center text-sm font-semibold text-slate-500">
          جاري تحميل المسابقات...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-2xl p-6 text-center text-sm font-bold text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      ) : filteredSeries.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-12 text-center space-y-2">
          <Trophy className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" aria-hidden="true" />
          <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
            لا توجد مسابقات مطابقة للبحث حالياً
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            جرّب تغيير كلمة البحث أو اختيار سلسلة أخرى.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {filteredSeries.map((series) => (
            <section key={series.id} className="space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-amber-200/80 dark:border-slate-800 pb-3">
                <div className="space-y-1">
                  <h2 className="flex items-center gap-2 text-lg sm:text-xl font-bold text-[#0E2A47] dark:text-amber-100">
                    <BookOpen className="w-5 h-5 text-[#C99B3B] shrink-0" aria-hidden="true" />
                    <span>{series.title}</span>
                  </h2>
                  {series.description && (
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                      {series.description}
                    </p>
                  )}
                </div>
                <span className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
                  {series.competitions.length} جزء
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {series.competitions.map((comp) => (
                  <article
                    key={comp.id}
                    data-testid={`competition-card-${comp.slug}`}
                    className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col shadow-sm hover:shadow-md hover:border-[#C99B3B]/80 transition-all"
                  >
                    {comp.coverImageUrl && (
                      <div className="aspect-[16/9] w-full bg-slate-200 dark:bg-slate-800 overflow-hidden border-b border-amber-200/60 dark:border-slate-800">
                        <img
                          src={comp.coverImageUrl}
                          alt={comp.title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-bold text-[#1E3A8A] dark:text-[#F2D17B]">
                          الجزء {comp.partNumber}
                        </span>
                        {renderStatusBadge(comp)}
                      </div>

                      <div>
                        <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100 leading-snug">
                          {comp.title}
                        </h3>
                        {comp.description && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 line-clamp-2 leading-relaxed">
                            {comp.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400 pt-1">
                        <span className="inline-flex items-center gap-1">
                          <FileQuestion className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                          <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                            {comp.questionCount}
                          </span>
                          <span>سؤال</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Award className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                          <span>{formatPointsArabic(comp.totalPoints)}</span>
                        </span>
                        {comp.timerMinutes && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
                            <span>{comp.timerMinutes} د</span>
                          </span>
                        )}
                      </div>

                      {/* Best User Score + Stars */}
                      {user && comp.userBestStars !== null && comp.userBestScore !== null && (
                        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              أفضل نتيجة لك
                            </div>
                            <div className="text-sm font-mono font-bold text-[#0E2A47] dark:text-amber-100">
                              {comp.userBestScore} / {comp.totalPoints} ({formatPercentDisplay(comp.userBestExactPercentage ?? undefined, comp.userBestPercentage ?? 0)})
                            </div>
                          </div>
                          <StarRating stars={comp.userBestStars} size="sm" />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenCompetition(comp.slug)}
                        className={`flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          comp.status === 'archived'
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
                            : comp.userStatus === 'completed' && !comp.userCanStart
                            ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                            : comp.userStatus === 'in_progress'
                            ? 'bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] text-[#0E2A47] hover:brightness-105'
                            : 'bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white hover:brightness-110'
                        }`}
                      >
                        <PlayCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          {comp.status === 'archived'
                            ? 'عرض التفاصيل'
                            : comp.userStatus === 'in_progress'
                            ? 'استكمال المحاولة'
                            : comp.userStatus === 'completed' && !comp.userCanStart
                            ? 'عرض نتيجتي'
                            : 'فتح المسابقة'}
                        </span>
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleCopyLink(comp.id, comp.slug)}
                          title={`نسخ رابط المسابقة (#competition/${comp.slug})`}
                          aria-label={`نسخ رابط ${comp.title}`}
                          data-testid={`hub-copy-link-${comp.slug}`}
                          className={`shrink-0 inline-flex items-center justify-center gap-1 py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                            copiedId === comp.id
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                              : 'bg-[#FCF9F2] dark:bg-slate-950 border-amber-200 dark:border-slate-700 text-[#0E2A47] dark:text-[#F2D17B] hover:border-[#C99B3B]'
                          }`}
                        >
                          {copiedId === comp.id ? (
                            <Check className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Link2 className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
