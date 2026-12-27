import { useEffect, useState, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw, Search, Info, AlertTriangle, X, MapPin, Calendar, Trophy } from 'lucide-react';
import api, { extractErrorMessage } from '../services/api';
import MatchCard from '../components/MatchCard';
import {
  deduplicateMatches,
  computeCounts,
  filterMatches,
  normalizeLegacyMatch,
  formatMatchStart,
} from '../utils/matchCategorizer';

const STATUS_TABS = [
  { key: 'ALL', label: 'All Matches' },
  { key: 'LIVE', label: 'Live' },
  { key: 'UPCOMING', label: 'Upcoming' },
  { key: 'COMPLETED', label: 'Completed' },
];

const CATEGORY_FILTERS = [
  { key: 'ALL', label: 'All Formats' },
  { key: 'INTERNATIONAL', label: 'International' },
  { key: 'LEAGUE', label: 'Leagues / T20' },
  { key: 'DOMESTIC', label: 'Domestic' },
  { key: 'MEN', label: "Men's" },
  { key: 'WOMEN', label: "Women's" },
  { key: 'SIMULATED', label: 'Simulated' },
];

export default function MatchesPage() {
  const [matches, setMatches] = useState([]);
  const [externalApi, setExternalApi] = useState(null);
  const [statusTab, setStatusTab] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);
  const [selectedMatch, setSelectedMatch] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const fetchMatches = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      setError('');
      let feedData;
      try {
        const res = await api.get('/api/matches/feed');
        feedData = res.data;
      } catch (feedErr) {
        // Backwards-compatible fallback if talking to an older backend without /feed
        if (feedErr?.response?.status === 404 || feedErr?.response?.status === 403) {
          const legacyRes = await api.get('/api/matches');
          const list = Array.isArray(legacyRes.data) ? legacyRes.data.map(normalizeLegacyMatch) : [];
          feedData = {
            matches: list,
            externalApi: {
              configured: false,
              status: 'NOT_CONFIGURED',
              message: 'The running backend does not yet expose /api/matches/feed. Only internal simulated match(es) are returned.',
            },
          };
        } else {
          throw feedErr;
        }
      }
      const deduped = deduplicateMatches(feedData?.matches || []);
      setMatches(deduped);
      setExternalApi(feedData?.externalApi || null);
      setLastUpdated(new Date());
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to fetch cricket matches. Please try again.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchMatches({ silent: false });
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchMatches({ silent: true });
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [fetchMatches]);

  useEffect(() => {
    const requestedId = searchParams.get('matchId');
    if (requestedId && matches.length > 0 && !selectedMatch) {
      const found = matches.find((m) => m.id === requestedId && !m.interactive);
      if (found) setSelectedMatch(found);
    }
  }, [searchParams, matches, selectedMatch]);

  const closeModal = () => {
    setSelectedMatch(null);
    if (searchParams.has('matchId')) {
      const next = new URLSearchParams(searchParams);
      next.delete('matchId');
      setSearchParams(next, { replace: true });
    }
  };

  const counts = useMemo(() => computeCounts(matches), [matches]);
  const filtered = useMemo(
    () => filterMatches(matches, { status: statusTab, category: categoryFilter, query }),
    [matches, statusTab, categoryFilter, query]
  );

  const grouped = useMemo(
    () => ({
      LIVE: filtered.filter((m) => m.status === 'LIVE'),
      UPCOMING: filtered.filter((m) => m.status === 'UPCOMING'),
      COMPLETED: filtered.filter((m) => m.status === 'COMPLETED'),
    }),
    [filtered]
  );

  const tabCount = (key) => {
    if (key === 'LIVE') return counts.live;
    if (key === 'UPCOMING') return counts.upcoming;
    if (key === 'COMPLETED') return counts.completed;
    return counts.all;
  };

  const showApiNotice =
    externalApi && (externalApi.status === 'NOT_CONFIGURED' || externalApi.status === 'RATE_LIMITED' || externalApi.status === 'ERROR' || externalApi.status === 'DISABLED');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Cricket Matches</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Live, upcoming, and completed fixtures auto-refreshing every 30 seconds.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {lastUpdated && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Updated {lastUpdated.toLocaleTimeString()}
            </span>
          )}
          <button
            type="button"
            onClick={() => fetchMatches({ silent: true })}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-navy-800 text-sm font-semibold transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-sm flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => fetchMatches({ silent: false })} className="font-semibold underline shrink-0">
            Retry
          </button>
        </div>
      )}

      {showApiNotice && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs sm:text-sm flex items-start gap-2.5">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold">
              External Cricket API Status: {externalApi.status}
              {externalApi.provider ? ` (${externalApi.provider})` : ''}
            </div>
            <p className="opacity-90 leading-relaxed">
              {externalApi.message}{' '}
              {externalApi.status === 'NOT_CONFIGURED' && (
                <>To display real-world international, domestic, league, men&apos;s and women&apos;s matches, set <code>CRICKET_API_KEY</code> on the backend server (never in frontend code).</>
              )}
            </p>
          </div>
        </div>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {STATUS_TABS.map((tab) => {
            const active = statusTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusTab(tab.key)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors inline-flex items-center gap-2 ${
                  active
                    ? 'bg-emerald-500 text-navy-950 shadow-sm'
                    : 'bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-navy-800'
                }`}
              >
                {tab.label}
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                    active ? 'bg-navy-950/15 text-navy-950' : 'bg-slate-100 dark:bg-navy-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {tabCount(tab.key)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
            {CATEGORY_FILTERS.map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={() => setCategoryFilter(cat.key)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-colors ${
                  categoryFilter === cat.key
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-navy-950'
                    : 'bg-slate-100 dark:bg-navy-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-navy-700'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search team, series, venue..."
              aria-label="Search matches"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-navy-900 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-52 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 animate-pulse p-5" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 p-10 text-center space-y-2">
          <Trophy className="w-8 h-8 mx-auto text-slate-400" />
          <h2 className="font-bold text-base">No matches found for this filter</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {statusTab !== 'ALL' || categoryFilter !== 'ALL' || query
              ? 'Try clearing your filters or search query to view all available matches.'
              : 'No matches were returned by the backend or external cricket API.'}
          </p>
        </div>
      ) : statusTab === 'ALL' ? (
        <div className="space-y-8">
          {['LIVE', 'UPCOMING', 'COMPLETED'].map((section) => {
            const list = grouped[section];
            if (!list.length) return null;
            const heading = section === 'LIVE' ? 'Live Matches' : section === 'UPCOMING' ? 'Upcoming Matches' : 'Completed Matches';
            return (
              <section key={section} className="space-y-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-extrabold">{heading}</h2>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-navy-800 text-slate-600 dark:text-slate-300 tabular-nums">
                    {list.length}
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {list.map((m) => (
                    <MatchCard key={m.id} match={m} onSelect={setSelectedMatch} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((m) => (
            <MatchCard key={m.id} match={m} onSelect={setSelectedMatch} />
          ))}
        </div>
      )}

      {selectedMatch && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeModal}
        >
          <div
            className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-navy-900 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  {selectedMatch.status} • {selectedMatch.matchType} • {selectedMatch.category}
                  {selectedMatch.gender === 'WOMEN' ? " • Women's" : ''}
                </div>
                <h2 className="text-lg font-extrabold mt-1">{selectedMatch.title}</h2>
              </div>
              <button
                type="button"
                aria-label="Close match details"
                onClick={closeModal}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-navy-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedMatch.scores?.length > 0 ? (
              <div className="space-y-2">
                {selectedMatch.scores.map((s, idx) => (
                  <div key={idx} className="flex items-center justify-between p-3 rounded-xl bg-slate-100 dark:bg-navy-800 text-sm">
                    <span className="font-medium truncate mr-2">{s.inning}</span>
                    <span className="font-extrabold tabular-nums shrink-0">
                      {s.runs ?? 0}/{s.wickets ?? 0} ({s.overs ?? 0} ov)
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-navy-800 text-sm text-slate-600 dark:text-slate-300">
                No scorecard figures posted by the API yet.
              </div>
            )}

            <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              {selectedMatch.resultSummary || selectedMatch.statusText}
            </div>

            <div className="space-y-1 text-xs text-slate-500 dark:text-slate-400">
              {selectedMatch.series && <div>Series: {selectedMatch.series}</div>}
              {selectedMatch.venue && (
                <div className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> {selectedMatch.venue}
                </div>
              )}
              {selectedMatch.startTime && (
                <div className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" /> {formatMatchStart(selectedMatch.startTime)}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
