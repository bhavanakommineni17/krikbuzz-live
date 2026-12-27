const STATUS_RANK = { LIVE: 0, UPCOMING: 1, COMPLETED: 2 };

export function normalizeMatchStatus(match) {
  const raw = String(match?.status || '').trim().toUpperCase();
  const text = String(match?.statusText || match?.resultSummary || '').toLowerCase();

  if (raw === 'COMPLETED' || raw === 'FINISHED' || raw === 'ENDED') return 'COMPLETED';
  if (raw === 'LIVE' || raw === 'IN_PROGRESS') return 'LIVE';
  if (raw === 'UPCOMING' || raw === 'SCHEDULED') return 'UPCOMING';

  if (/\b(won|tied|draw|no result|abandoned|cancelled|canceled|completed)\b/.test(text)) {
    return 'COMPLETED';
  }
  if (/\b(live|opt to|elected to|innings break|need |trail by|lead by|stumps|lunch|tea|rain delay)\b/.test(text)) {
    return 'LIVE';
  }
  return 'UPCOMING';
}

export function normalizeLegacyMatch(m) {
  const sc = m?.currentScore;
  const scores = sc
    ? [
        {
          inning: `${sc.battingTeam} Innings ${sc.inningsNumber}`,
          runs: sc.runs,
          wickets: sc.wickets,
          overs: sc.overs,
        },
      ]
    : [];
  return {
    id: m.id,
    source: 'INTERNAL',
    title: m.title,
    series: m.simulated ? 'Krikbuzz Live Simulator (Demo T20)' : 'Krikbuzz Match Centre',
    matchType: 'T20',
    category: m.simulated ? 'SIMULATED' : 'INTERNATIONAL',
    gender: 'MEN',
    status: normalizeMatchStatus(m),
    statusText:
      m.resultSummary ||
      (sc ? `${sc.battingTeamShort} ${sc.runs}/${sc.wickets} (${sc.overs} ov) • CRR ${Number(sc.currentRunRate).toFixed(2)}` : m.status),
    venue: 'Virtual Stadium (Live Engine)',
    startTime: m.updatedAt || null,
    simulated: Boolean(m.simulated),
    interactive: true,
    teamA: { name: m.teamA?.name || 'Team A', shortName: m.teamA?.shortName || 'TMA', logoUrl: null, primaryColor: m.teamA?.primaryColor || '#1D4ED8' },
    teamB: { name: m.teamB?.name || 'Team B', shortName: m.teamB?.shortName || 'TMB', logoUrl: null, primaryColor: m.teamB?.primaryColor || '#0F766E' },
    scores,
    resultSummary: m.resultSummary || null,
    lastSeq: m.lastSeq ?? null,
    updatedAt: m.updatedAt || null,
  };
}

export function deduplicateMatches(list = []) {
  const map = new Map();
  for (const raw of list) {
    if (!raw || !raw.id) continue;
    const normalized = { ...raw, status: normalizeMatchStatus(raw) };
    if (!map.has(normalized.id)) {
      map.set(normalized.id, normalized);
    } else {
      const existing = map.get(normalized.id);
      const existingScores = existing.scores?.length || 0;
      const nextScores = normalized.scores?.length || 0;
      if (nextScores > existingScores) {
        map.set(normalized.id, normalized);
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const sr = (STATUS_RANK[a.status] ?? 2) - (STATUS_RANK[b.status] ?? 2);
    if (sr !== 0) return sr;
    if (Boolean(a.interactive) !== Boolean(b.interactive)) return a.interactive ? -1 : 1;
    const ta = a.startTime || '';
    const tb = b.startTime || '';
    if (a.status === 'UPCOMING') return ta.localeCompare(tb);
    return tb.localeCompare(ta);
  });
}

export function computeCounts(matches = []) {
  const counts = { all: matches.length, live: 0, upcoming: 0, completed: 0 };
  for (const m of matches) {
    const st = normalizeMatchStatus(m);
    if (st === 'LIVE') counts.live += 1;
    else if (st === 'UPCOMING') counts.upcoming += 1;
    else counts.completed += 1;
  }
  return counts;
}

export function filterMatches(matches = [], { status = 'ALL', category = 'ALL', query = '' } = {}) {
  const q = query.trim().toLowerCase();
  return matches.filter((m) => {
    if (status !== 'ALL' && normalizeMatchStatus(m) !== status) return false;
    if (category === 'WOMEN' && m.gender !== 'WOMEN') return false;
    if (category === 'MEN' && m.gender !== 'MEN') return false;
    if (category === 'SIMULATED' && !m.simulated && m.category !== 'SIMULATED') return false;
    if (['INTERNATIONAL', 'LEAGUE', 'DOMESTIC'].includes(category) && m.category !== category) {
      return false;
    }
    if (q) {
      const hay = [
        m.title,
        m.series,
        m.venue,
        m.matchType,
        m.category,
        m.teamA?.name,
        m.teamA?.shortName,
        m.teamB?.name,
        m.teamB?.shortName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function formatMatchStart(isoString) {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}
