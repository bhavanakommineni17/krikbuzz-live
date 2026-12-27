import { Link } from 'react-router-dom';
import { Calendar, MapPin, ArrowRight, Radio, CheckCircle2, Clock, Bell, BellRing } from 'lucide-react';
import { formatMatchStart } from '../utils/matchCategorizer';
import { formatCountdown } from '../utils/matchAlarms';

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
  if (match.category === 'INTERNATIONAL') parts.push('International');
  else if (match.category === 'LEAGUE') parts.push('League');
  else if (match.category === 'DOMESTIC') parts.push('Domestic');
  if (match.simulated || match.category === 'SIMULATED') parts.push('Simulated');
  return parts;
}

export default function MatchCard({ match, onSelect, alarm, onOpenAlarm, nowMs }) {
  const st = statusStyle(match.status);
  const tags = categoryBadge(match);
  const scores = Array.isArray(match.scores) ? match.scores : [];
  const isUpcoming = match.status === 'UPCOMING';

  const scoreForTeam = (team, fallbackIdx) => {
    const tName = (team?.name || '').toLowerCase();
    const tShort = (team?.shortName || '').toLowerCase();
    const matched = scores.filter((s) => {
      const inn = (s?.inning || '').toLowerCase();
      return (tName && inn.includes(tName)) || (tShort && inn.startsWith(tShort + ' '));
    });
    if (matched.length > 0) return matched[matched.length - 1];
    // Only fall back by index when no score string names either team
    const anyNamed = scores.some((s) => {
      const inn = (s?.inning || '').toLowerCase();
      const aName = (match.teamA?.name || '').toLowerCase();
      const bName = (match.teamB?.name || '').toLowerCase();
      return (aName && inn.includes(aName)) || (bName && inn.includes(bName));
    });
    return anyNamed ? null : scores[fallbackIdx] || null;
  };
  const teamAScore = scoreForTeam(match.teamA, 0);
  const teamBScore = scoreForTeam(match.teamB, 1);

  const handleAlarmClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onOpenAlarm?.(match);
  };

  const innerContent = (
    <>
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
            {teamAScore && (
              <span className="font-extrabold text-sm tabular-nums shrink-0">
                {teamAScore.runs ?? 0}/{teamAScore.wickets ?? 0}
                {teamAScore.overs != null && (
                  <span className="text-xs font-medium text-slate-500 ml-1">({teamAScore.overs})</span>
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
            {teamBScore && (
              <span className="font-extrabold text-sm tabular-nums shrink-0">
                {teamBScore.runs ?? 0}/{teamBScore.wickets ?? 0}
                {teamBScore.overs != null && (
                  <span className="text-xs font-medium text-slate-500 ml-1">({teamBScore.overs})</span>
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
          {match.startTime && isUpcoming && (
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3 h-3 shrink-0" /> {formatMatchStart(match.startTime)}
              {nowMs ? ` • ${formatCountdown(match.startTime, nowMs)}` : ''}
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
          {match.status === 'LIVE' ? 'Live & Scorecard' : match.status === 'COMPLETED' ? 'Scorecard' : 'Details'} <ArrowRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </>
  );

  const primaryHref =
    match.interactive || match.status === 'LIVE'
      ? `/match/${encodeURIComponent(match.id)}`
      : match.status === 'COMPLETED'
        ? `/match/${encodeURIComponent(match.id)}/scorecard`
        : null;

  return (
    <div className="h-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 flex flex-col hover:border-emerald-500/50 transition-colors shadow-sm overflow-hidden">
      {primaryHref ? (
        <Link
          to={primaryHref}
          className="flex-1 p-5 flex flex-col gap-4 focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded-t-2xl"
        >
          {innerContent}
        </Link>
      ) : onSelect ? (
        <button
          type="button"
          onClick={() => onSelect(match)}
          className="flex-1 w-full p-5 flex flex-col gap-4 text-left focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded-t-2xl"
        >
          {innerContent}
        </button>
      ) : (
        <Link
          to={`/matches?matchId=${encodeURIComponent(match.id)}`}
          className="flex-1 p-5 flex flex-col gap-4 focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded-t-2xl"
        >
          {innerContent}
        </Link>
      )}

      {isUpcoming && onOpenAlarm && (
        <div className="px-5 py-2.5 bg-slate-50 dark:bg-navy-800/60 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {alarm
              ? alarm.minutesBefore === 0
                ? 'Alarm set for match start'
                : `Alarm set • ${alarm.minutesBefore}m before`
              : 'Get notified before start'}
          </span>
          <button
            type="button"
            onClick={handleAlarmClick}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors shrink-0 ${
              alarm
                ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/30'
                : 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 hover:bg-blue-500/25'
            }`}
          >
            {alarm ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            {alarm ? 'Alarm Set' : 'Set Alarm'}
          </button>
        </div>
      )}
    </div>
  );
}
