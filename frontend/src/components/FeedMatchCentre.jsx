import { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, ArrowLeft, Radio, ClipboardList, MapPin, Calendar } from 'lucide-react';
import api, { extractErrorMessage } from '../services/api';
import { deduplicateMatches, formatMatchStart } from '../utils/matchCategorizer';
import { buildFeedScorecard, buildSimulatedLiveFeed } from '../utils/feedMatchDetails';
import { getDeliveryBadge } from '../utils/formatters';

export default function FeedMatchCentre({ matchId, initialTab = 'live' }) {
  const [match, setMatch] = useState(null);
  const [tab, setTab] = useState(initialTab);
  const [selectedInnings, setSelectedInnings] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, matchId]);

  const loadMatch = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      setError('');
      const res = await api.get('/api/matches/feed');
      const all = deduplicateMatches(res.data?.matches || []);
      const found = all.find((m) => m.id === matchId);
      if (!found) {
        setError('Match not found in the current live/schedule feed.');
        setMatch(null);
      } else {
        setMatch(found);
        setLastUpdated(new Date());
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load match details.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [matchId]);

  useEffect(() => {
    loadMatch({ silent: false });
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadMatch({ silent: true });
    }, 30000);
    return () => clearInterval(timer);
  }, [loadMatch]);

  const scorecard = useMemo(() => (match ? buildFeedScorecard(match) : null), [match]);
  const liveFeed = useMemo(() => (match && match.source === 'SIMULATED_DEMO' ? buildSimulatedLiveFeed(match) : []), [match]);

  useEffect(() => {
    if (scorecard?.innings?.length > 0 && selectedInnings >= scorecard.innings.length) {
      setSelectedInnings(scorecard.innings.length - 1);
    }
  }, [scorecard, selectedInnings]);

  if (loading && !match) {
    return (
      <div className="space-y-4">
        <div className="h-44 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 animate-pulse" />
        <div className="h-64 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 animate-pulse" />
      </div>
    );
  }

  if (!match) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 p-8 text-center space-y-4">
        <div className="text-base font-bold">{error || 'Match not available'}</div>
        <Link to="/matches" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 text-navy-950 font-bold text-sm">
          <ArrowLeft className="w-4 h-4" /> Back to All Matches
        </Link>
      </div>
    );
  }

  const inningsList = scorecard?.innings || [];
  const activeInn = inningsList[selectedInnings] || inningsList[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/matches"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-500"
        >
          <ArrowLeft className="w-4 h-4" /> All Matches
        </Link>
        <div className="flex items-center gap-3">
          {lastUpdated && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Updated {lastUpdated.toLocaleTimeString()}
            </span>
          )}
          <button
            type="button"
            onClick={() => loadMatch({ silent: true })}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-100 dark:hover:bg-navy-800 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {/* Match Header Hero */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 overflow-hidden shadow-sm">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-navy-800/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                match.status === 'LIVE'
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  : match.status === 'COMPLETED'
                    ? 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                    : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
              }`}
            >
              {match.status === 'LIVE' && <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />}
              {match.status}
            </span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-200/70 dark:bg-navy-700 text-slate-600 dark:text-slate-300">
              {match.matchType}
            </span>
            {match.gender === 'WOMEN' && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded bg-purple-500/15 text-purple-600 dark:text-purple-300">
                Women&apos;s
              </span>
            )}
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300">
              {match.simulated ? 'Simulated' : 'External API'}
            </span>
          </div>
          {match.series && <span className="text-xs text-slate-500 dark:text-slate-400">{match.series}</span>}
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <h1 className="text-xl sm:text-2xl font-extrabold">{match.title}</h1>

          <div className="grid sm:grid-cols-2 gap-3">
            {inningsList.length > 0 ? (
              inningsList.map((inn) => (
                <div
                  key={inn.inningsId}
                  className="rounded-xl border border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-navy-800/60 p-4 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                      Innings {inn.inningsNumber}
                    </div>
                    <div className="font-bold text-base mt-0.5">{inn.battingTeam}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-extrabold tabular-nums">
                      {inn.totalRuns}/{inn.wickets}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      ({inn.overs} ov • RR {Number(inn.currentRunRate).toFixed(2)})
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="sm:col-span-2 p-4 rounded-xl bg-slate-50 dark:bg-navy-800/60 text-sm text-slate-500">
                No innings score posted yet.
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              {match.resultSummary || match.statusText}
            </span>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              {match.venue && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> {match.venue}
                </span>
              )}
              {match.startTime && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" /> {formatMatchStart(match.startTime)}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Live / Scorecard Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setTab('live')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-colors ${
            tab === 'live'
              ? 'bg-emerald-500 text-navy-950'
              : 'bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-navy-800'
          }`}
        >
          <Radio className="w-4 h-4" /> Live
        </button>
        <button
          type="button"
          onClick={() => setTab('scorecard')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-colors ${
            tab === 'scorecard'
              ? 'bg-emerald-500 text-navy-950'
              : 'bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-navy-800'
          }`}
        >
          <ClipboardList className="w-4 h-4" /> Scorecard
        </button>
      </div>

      {tab === 'live' ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h2 className="font-bold text-base">Live Updates & Commentary</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Auto-refreshes every 30s</span>
          </div>
          {liveFeed.length > 0 ? (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {liveFeed.map((b) => {
                const badge = getDeliveryBadge(b);
                return (
                  <li key={b.seq} className="px-5 py-3.5 flex items-start gap-3.5">
                    <div className="w-12 text-center shrink-0">
                      <div className="text-xs font-bold tabular-nums text-slate-600 dark:text-slate-300">
                        {b.overDisplay}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">#{b.seq}</div>
                    </div>
                    <span
                      className={`min-w-[34px] h-8 px-2 rounded-full border text-xs font-bold flex items-center justify-center shrink-0 ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    <div className="text-sm leading-relaxed flex-1">{b.commentary}</div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="p-6 text-sm text-slate-600 dark:text-slate-300 space-y-2">
              <div className="font-semibold">{match.resultSummary || match.statusText}</div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time ball-by-ball commentary depends on the external API provider&apos;s plan; live scores refresh automatically every 30 seconds.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {inningsList.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {inningsList.map((i, idx) => (
                <button
                  key={i.inningsId}
                  type="button"
                  onClick={() => setSelectedInnings(idx)}
                  className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
                    selectedInnings === idx
                      ? 'bg-emerald-500 text-navy-950'
                      : 'bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-navy-800'
                  }`}
                >
                  {i.battingTeamShort} ({i.totalRuns}/{i.wickets})
                </button>
              ))}
            </div>
          )}

          {!activeInn ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 p-8 text-center text-sm text-slate-500">
              No scorecard data available yet.
            </div>
          ) : activeInn.hasDetailedPlayers ? (
            <>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap justify-between items-center gap-2 bg-slate-50 dark:bg-navy-800/60">
                  <h2 className="font-bold">
                    {activeInn.battingTeam} Batting{' '}
                    <span className="text-xs font-normal text-slate-500">(Simulated Breakdown)</span>
                  </h2>
                  <span className="font-extrabold tabular-nums">
                    {activeInn.totalRuns}/{activeInn.wickets} ({activeInn.overs} ov, RR {Number(activeInn.currentRunRate).toFixed(2)})
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-5 py-3">Batter</th>
                        <th className="px-3 py-3 text-right">R</th>
                        <th className="px-3 py-3 text-right">B</th>
                        <th className="px-3 py-3 text-right">4s</th>
                        <th className="px-3 py-3 text-right">6s</th>
                        <th className="px-5 py-3 text-right">SR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {activeInn.batting.map((b) => (
                        <tr key={b.player} className="hover:bg-slate-50 dark:hover:bg-navy-800/40">
                          <td className="px-5 py-3">
                            <div className="font-semibold">
                              {b.player}
                              {b.batting ? ' *' : ''}
                            </div>
                            <div className="text-xs text-slate-500">{b.dismissal}</div>
                          </td>
                          <td className="px-3 py-3 text-right font-bold tabular-nums">{b.runs}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-slate-500">{b.balls}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{b.fours}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{b.sixes}</td>
                          <td className="px-5 py-3 text-right tabular-nums">{Number(b.strikeRate).toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {activeInn.extras && (
                  <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 text-sm flex flex-wrap justify-between gap-2 bg-slate-50/70 dark:bg-navy-800/30">
                    <span>
                      <strong>Extras:</strong> {activeInn.extras.total} (wd {activeInn.extras.wides}, nb {activeInn.extras.noBalls}, b {activeInn.extras.byes}, lb {activeInn.extras.legByes})
                    </span>
                    <span>
                      <strong>Total:</strong> {activeInn.totalRuns}/{activeInn.wickets} ({activeInn.overs} ov)
                    </span>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-navy-800/60">
                  <h2 className="font-bold">
                    {activeInn.bowlingTeam} Bowling{' '}
                    <span className="text-xs font-normal text-slate-500">(Simulated Breakdown)</span>
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-5 py-3">Bowler</th>
                        <th className="px-3 py-3 text-right">O</th>
                        <th className="px-3 py-3 text-right">M</th>
                        <th className="px-3 py-3 text-right">R</th>
                        <th className="px-3 py-3 text-right">W</th>
                        <th className="px-5 py-3 text-right">Econ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {activeInn.bowling.map((bw) => (
                        <tr key={bw.player}>
                          <td className="px-5 py-3 font-semibold">{bw.player}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{bw.overs}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{bw.maidens}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{bw.runs}</td>
                          <td className="px-3 py-3 text-right font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {bw.wickets}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums">{Number(bw.economy).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 p-6 space-y-2 text-sm">
              <div className="font-bold">
                {activeInn.battingTeam}: {activeInn.totalRuns}/{activeInn.wickets} ({activeInn.overs} ov, RR {Number(activeInn.currentRunRate).toFixed(2)})
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Full batter-by-batter scorecard tables for external API matches require the provider&apos;s detailed scorecard endpoint.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
