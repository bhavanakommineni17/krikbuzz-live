import { Link } from 'react-router-dom';
import { Calendar, MapPin, ArrowRight, Radio, CheckCircle2, Clock } from 'lucide-react';
import { formatMatchStart } from '../utils/matchCategorizer';

function statusStyle(status) {
  if (status === 'LIVE') {
    return {
      label: 'LIVE',
      Icon: Radio,
      badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
      dot: 'bg-rose-500 animate-pulse',
    };
  }
  if (status === 'UPCOMING') {
    return {
      label: 'UPCOMING',
      Icon: Clock,
      badge: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30',
      dot: 'bg-blue-500',
    };
  }
  return {
    label: 'COMPLETED',
    Icon: CheckCircle2,
    badge: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
    dot: 'bg-slate-400',
  };
}

function categoryBadge(match) {
  const parts = [];
  if (match.matchType && match.matchType !== 'MATCH') parts.push(match.matchType);
  if (match.gender === 'WOMEN') parts.push("Women's");
  if (match.category === 'SIMULATED') parts.push('Simulated');
  else if (match.category === 'INTERNATIONAL') parts.push('International');
  else if (match.category === 'LEAGUE') parts.push('League');
  else if (match.category === 'DOMESTIC') parts.push('Domestic');
  return parts;
}

export default function MatchCard({ match, onSelect }) {
  const st = statusStyle(match.status);
  const tags = categoryBadge(match);
  const scores = Array.isArray(match.scores) ? match.scores : [];

  const body = (
    <div className="h-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 p-5 flex flex-col gap-4 hover:border-emerald-500/50 transition-colors shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${st.badge}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
            {st.label}
          </span>
          {tags.map((t) => (
            <span
              key={t}
              className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-navy-800 text-slate-600 dark:text-slate-300"
            >
              {t}
            </span>
          ))}
        </div>
        {match.interactive && match.lastSeq != null && (
          <span className="text-[11px] font-mono text-slate-400 shrink-0">seq #{match.lastSeq}</span>
        )}
      </div>

      <div className="space-y-2.5 flex-1">
        {match.series && (
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
            {match.series}
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {match.teamA?.logoUrl ? (
                <img src={match.teamA.logoUrl} alt="" className="w-6 h-6 rounded-full object-cover shrink-0" />
              ) : (
                <span
                  className="w-6 h-6 rounded-full text-[10px] font-bold text-white flex items-center justify-center shrink-0"
                  style={{ backgroundColor: match.teamA?.primaryColor || '#1D4ED8' }}
                >
                  {(match.teamA?.shortName || 'A').slice(0, 3)}
                </span>
              )}
              <span className="font-bold text-sm truncate">{match.teamA?.name || 'Team A'}</span>
            </div>
            {scores[0] && (
              <span className="font-extrabold text-sm tabular-nums shrink-0">
                {scores[0].runs ?? 0}/{scores[0].wickets ?? 0}
                {scores[0].overs != null && (
                  <span className="text-xs font-medium text-slate-500 ml-1">({scores[0].overs})</span>
                )}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {match.teamB?.logoUrl ? (
                <img src={match.teamB.logoUrl} alt="" className="w-6 h-6 rounded-full object-cover shrink-0" />
              ) : (
                <span
                  className="w-6 h-6 rounded-full text-[10px] font-bold text-white flex items-center justify-center shrink-0"
                  style={{ backgroundColor: match.teamB?.primaryColor || '#0F766E' }}
                >
                  {(match.teamB?.shortName || 'B').slice(0, 3)}
                </span>
              )}
              <span className="font-bold text-sm truncate">{match.teamB?.name || 'Team B'}</span>
            </div>
            {scores[1] && (
              <span className="font-extrabold text-sm tabular-nums shrink-0">
                {scores[1].runs ?? 0}/{scores[1].wickets ?? 0}
                {scores[1].overs != null && (
                  <span className="text-xs font-medium text-slate-500 ml-1">({scores[1].overs})</span>
                )}
              </span>
            )}
          </div>
        </div>

        <div className="pt-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          {match.resultSummary || match.statusText || match.status}
        </div>
      </div>

      <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex flex-col gap-0.5 min-w-0">
          {match.venue && (
            <span className="inline-flex items-center gap-1 truncate">
              <MapPin className="w-3 h-3 shrink-0" /> {match.venue}
            </span>
          )}
          {match.startTime && match.status === 'UPCOMING' && (
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3 h-3 shrink-0" /> {formatMatchStart(match.startTime)}
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
          {match.interactive ? 'Live Centre' : 'Details'} <ArrowRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </div>
  );

  if (match.interactive) {
    return (
      <Link to={`/match/${match.id}`} className="block h-full focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded-2xl">
        {body}
      </Link>
    );
  }

  if (!onSelect) {
    return (
      <Link
        to={`/matches?matchId=${encodeURIComponent(match.id)}`}
        className="block h-full focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded-2xl"
      >
        {body}
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(match)}
      className="block w-full h-full text-left focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded-2xl"
    >
      {body}
    </button>
  );
}
