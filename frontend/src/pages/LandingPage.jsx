import { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Radio, ShieldCheck, Sparkles, Target, MessageSquare, Zap, ArrowRight } from 'lucide-react';
import api from '../services/api';
import MatchCard from '../components/MatchCard';
import { deduplicateMatches, computeCounts, normalizeLegacyMatch } from '../utils/matchCategorizer';

export default function LandingPage() {
  const [matches, setMatches] = useState([]);
  const [externalApi, setExternalApi] = useState(null);

  const loadMatches = useCallback(async () => {
    try {
      let feed;
      try {
        const res = await api.get('/api/matches/feed');
        feed = res.data;
      } catch (err) {
        if (err?.response?.status === 404 || err?.response?.status === 403) {
          const legacy = await api.get('/api/matches');
          feed = { matches: (legacy.data || []).map(normalizeLegacyMatch), externalApi: null };
        } else {
          return;
        }
      }
      setMatches(deduplicateMatches(feed?.matches || []));
      setExternalApi(feed?.externalApi || null);
    } catch {
      // Non-fatal on landing page
    }
  }, []);

  useEffect(() => {
    loadMatches();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadMatches();
    }, 30000);
    return () => clearInterval(timer);
  }, [loadMatches]);

  const featured = useMemo(() => matches.find((m) => m.interactive) || matches[0] || null, [matches]);
  const counts = useMemo(() => computeCounts(matches), [matches]);
  const featuredScore = featured?.scores?.[featured.scores.length - 1] || null;
  const featuredTeamShort = useMemo(() => {
    if (!featured || !featuredScore) return '';
    const inn = String(featuredScore.inning || '').toLowerCase();
    if (featured.teamB?.name && inn.includes(featured.teamB.name.toLowerCase())) {
      return featured.teamB.shortName;
    }
    return featured.teamA?.shortName || '';
  }, [featured, featuredScore]);

  const features = [
    { icon: Radio, title: 'Sub-Second WebSocket', desc: 'Native WebSocket streaming with sequence-cursor reconnect replay so you never miss a ball.' },
    { icon: Target, title: 'Over Predictions', desc: 'Predict 0–5, 6–10, or 11+ runs before each over locks, earn 10/3/0 points, climb the leaderboard.' },
    { icon: MessageSquare, title: 'Moderated Fan Chat', desc: 'Real-time match chat protected by rolling rate limits and layered AI safety moderation.' },
    { icon: Sparkles, title: 'Grounded AI Assistant', desc: 'Ask the Match answers using verified database statistics — never invented numbers.' },
    { icon: Zap, title: 'Async AI Commentary', desc: 'Live scores never wait on LLMs. Factual commentary streams immediately, AI upgrades in place.' },
    { icon: ShieldCheck, title: 'Production Security', desc: 'JWT auth, BCrypt hashing, server-side fan/admin RBAC, and transactional MySQL persistence.' },
  ];

  return (
    <div className="space-y-12 py-4">
      <section className="grid lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-xs font-semibold border border-emerald-500/25">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            AI-Powered Real-Time Cricket Match Centre
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-tight">
            Every ball. <span className="text-emerald-500">Under a second.</span> Zero missed deliveries.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl">
            Browse live, upcoming, and completed cricket matches alongside our continuously simulated Match Centre
            with native WebSocket updates, over predictions, moderated fan chat, and grounded Gemini AI insights.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/matches"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-navy-950 font-bold transition-colors shadow-sm"
            >
              Browse All Matches <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/match/demo"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-navy-800 font-semibold transition-colors"
            >
              Open Demo Live Match
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 shadow-lg p-6 space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-500">
                {featured?.simulated ? 'Simulated Match Live' : featured?.status || 'Match Centre'}
              </span>
              <span className="text-xs font-mono text-slate-500">
                {featured?.lastSeq != null ? `seq #${featured.lastSeq}` : `${counts.all} match(es)`}
              </span>
            </div>
            <div>
              <div className="text-sm text-slate-500 dark:text-slate-400 font-medium">
                {featured?.title || 'Connecting to match feed...'}
              </div>
              <div className="mt-2 flex items-baseline gap-3">
                <span className="text-4xl font-extrabold tabular-nums">
                  {featuredScore ? `${featuredTeamShort} ${featuredScore.runs}/${featuredScore.wickets}` : '—/—'}
                </span>
                <span className="text-lg font-semibold text-slate-500 tabular-nums">
                  {featuredScore?.overs != null ? `(${featuredScore.overs} ov)` : ''}
                </span>
              </div>
              {featured?.statusText && (
                <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {featured.statusText}
                </div>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-center text-xs">
              <div className="p-2 rounded-lg bg-slate-50 dark:bg-navy-800">
                <div className="font-extrabold text-rose-500 tabular-nums">{counts.live}</div>
                <div className="text-slate-500">Live</div>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 dark:bg-navy-800">
                <div className="font-extrabold text-blue-500 tabular-nums">{counts.upcoming}</div>
                <div className="text-slate-500">Upcoming</div>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 dark:bg-navy-800">
                <div className="font-extrabold text-slate-500 dark:text-slate-300 tabular-nums">{counts.completed}</div>
                <div className="text-slate-500">Completed</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Link
                to="/matches"
                className="text-center py-2.5 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold text-sm hover:bg-emerald-500/25 transition-colors"
              >
                All Matches
              </Link>
              <Link
                to="/match/demo/predictions"
                className="text-center py-2.5 rounded-xl bg-slate-100 dark:bg-navy-800 font-semibold text-sm hover:bg-slate-200 dark:hover:bg-navy-700 transition-colors"
              >
                Make Prediction
              </Link>
            </div>
          </div>
        </div>
      </section>

      {matches.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-extrabold">Active & Scheduled Matches</h2>
              {(externalApi?.status === 'DEMO_MODE' || externalApi?.status === 'NOT_CONFIGURED') && (
                <p className="text-xs text-sky-600 dark:text-sky-300 mt-0.5">
                  Demo mode active — showing clearly labeled simulated matches. Add <code>CRICKET_API_KEY</code> on the backend for real-world feeds.
                </p>
              )}
            </div>
            <Link to="/matches" className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1">
              View all <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {matches.slice(0, 6).map((m) => (
              <MatchCard key={m.id} match={m} />
            ))}
          </div>
        </section>
      )}

      <section className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {features.map((f) => {
          const Icon = f.icon;
          return (
            <div
              key={f.title}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 p-5 space-y-2.5 hover:border-emerald-500/40 transition-colors"
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
              <h2 className="font-bold text-base">{f.title}</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{f.desc}</p>
            </div>
          );
        })}
      </section>
    </div>
  );
}
