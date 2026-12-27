// Helpers to compute base-6 cricket math and build consistent Scorecard / Live commentary
// views for feed matches (/api/matches/feed). For SIMULATED_DEMO matches only, generates
// deterministic simulated batting/bowling rows whose totals strictly match the score line.
// For real EXTERNAL_API matches, never fabricates player stats.

export function oversToLegalBalls(overs) {
  if (overs == null || !Number.isFinite(Number(overs))) return 0;
  const num = Number(overs);
  const whole = Math.floor(num);
  const frac = Math.round((num - whole) * 10);
  return Math.max(0, whole * 6 + Math.min(5, Math.max(0, frac)));
}

export function legalBallsToOvers(legalBalls) {
  const b = Math.max(0, Math.floor(legalBalls));
  return `${Math.floor(b / 6)}.${b % 6}`;
}

export function calcRunRate(runs, legalBalls) {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < String(str || '').length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function teamMatchesInning(team, inningLabel = '') {
  const tName = (team?.name || '').toLowerCase();
  const tShort = (team?.shortName || '').toLowerCase();
  const inn = String(inningLabel || '').toLowerCase();
  return (tName && inn.includes(tName)) || (tShort && inn.startsWith(`${tShort} `));
}

export function buildSimulatedInningsBreakdown(match, scoreObj, idx) {
  const totalRuns = Math.max(0, Number(scoreObj?.runs) || 0);
  const wickets = Math.min(10, Math.max(0, Number(scoreObj?.wickets) || 0));
  const legalBalls = oversToLegalBalls(scoreObj?.overs);
  const oversStr = legalBallsToOvers(legalBalls);
  const crr = calcRunRate(totalRuns, legalBalls);

  const isTeamABatting = teamMatchesInning(match.teamA, scoreObj?.inning) ||
    (!teamMatchesInning(match.teamB, scoreObj?.inning) && idx === 0);
  const batTeam = isTeamABatting ? match.teamA : match.teamB;
  const bowlTeam = isTeamABatting ? match.teamB : match.teamA;

  const extrasTotal = totalRuns >= 20 ? Math.min(14, Math.max(3, Math.floor(totalRuns * 0.05))) : Math.min(totalRuns, 1);
  const batRunsPool = Math.max(0, totalRuns - extrasTotal);
  const batterCount = Math.min(11, Math.max(2, wickets + 2));

  // Distribute batter runs and balls deterministically so sums match totalRuns and legalBalls exactly
  const seed = hashSeed(`${match.id}-${idx}`);
  const weights = Array.from({ length: batterCount }, (_, i) => Math.max(1, ((seed >> (i % 16)) % 7) + (i < 4 ? 5 : 2)));
  const weightSum = weights.reduce((a, b) => a + b, 0);

  let remRuns = batRunsPool;
  let remBalls = legalBalls;
  const batting = [];
  for (let i = 0; i < batterCount; i++) {
    const isLast = i === batterCount - 1;
    const runs = isLast ? remRuns : Math.min(remRuns, Math.round((batRunsPool * weights[i]) / weightSum));
    const balls = isLast
      ? remBalls
      : Math.max(runs > 0 ? 1 : 0, Math.min(remBalls, Math.round((legalBalls * weights[i]) / weightSum)));
    remRuns -= runs;
    remBalls -= balls;

    const sixes = runs >= 12 ? Math.min(Math.floor(runs / 18), Math.floor(balls / 4)) : 0;
    const fours = Math.min(Math.floor((runs - sixes * 6) / 4), Math.max(0, balls - sixes));
    const isOut = i < wickets;
    const sr = balls > 0 ? Number(((runs * 100) / balls).toFixed(1)) : 0;
    batting.push({
      player: `${batTeam?.shortName || 'BAT'} Batter ${i + 1}`,
      runs,
      balls,
      fours,
      sixes,
      strikeRate: sr,
      dismissal: isOut ? (i % 2 === 0 ? `c field b ${bowlTeam?.shortName || 'BWL'} Bowler ${(i % 4) + 1}` : `b ${bowlTeam?.shortName || 'BWL'} Bowler ${(i % 4) + 1}`) : 'not out',
      batting: !isOut && match.status === 'LIVE',
    });
  }

  // Distribute bowling overs, runs, and wickets so totals match exactly
  const bowlerCount = Math.min(5, Math.max(2, Math.ceil(legalBalls / 12)));
  const maxFullOvers = Math.floor(legalBalls / 6);
  const partialBalls = legalBalls % 6;
  const bowling = [];
  let remWkts = wickets;
  let remBowlRuns = totalRuns;
  let remOvers = maxFullOvers;

  for (let i = 0; i < bowlerCount; i++) {
    const isLast = i === bowlerCount - 1;
    const shareOvers = isLast ? remOvers : Math.max(0, Math.min(remOvers, Math.ceil(remOvers / (bowlerCount - i))));
    remOvers -= shareOvers;
    const bBalls = shareOvers * 6 + (isLast ? partialBalls : 0);
    const bWkts = isLast ? remWkts : Math.min(remWkts, Math.floor((wickets + i) / bowlerCount));
    remWkts -= bWkts;
    const bRuns = isLast ? remBowlRuns : Math.min(remBowlRuns, legalBalls > 0 ? Math.round((totalRuns * bBalls) / legalBalls) : 0);
    remBowlRuns -= bRuns;
    bowling.push({
      player: `${bowlTeam?.shortName || 'BWL'} Bowler ${i + 1}`,
      legalBalls: bBalls,
      overs: legalBallsToOvers(bBalls),
      maidens: 0,
      runs: bRuns,
      wickets: bWkts,
      economy: calcRunRate(bRuns, bBalls),
      wides: 0,
      noBalls: 0,
    });
  }

  return {
    inningsId: idx + 1,
    inningsNumber: idx + 1,
    battingTeam: batTeam?.name || 'Team A',
    battingTeamShort: batTeam?.shortName || 'TMA',
    bowlingTeam: bowlTeam?.name || 'Team B',
    bowlingTeamShort: bowlTeam?.shortName || 'TMB',
    totalRuns,
    wickets,
    legalBalls,
    overs: oversStr,
    currentRunRate: crr,
    extras: {
      total: extrasTotal,
      wides: Math.ceil(extrasTotal * 0.5),
      noBalls: Math.floor(extrasTotal * 0.2),
      byes: Math.floor(extrasTotal * 0.15),
      legByes: Math.max(0, extrasTotal - Math.ceil(extrasTotal * 0.5) - Math.floor(extrasTotal * 0.2) - Math.floor(extrasTotal * 0.15)),
    },
    batting,
    bowling,
    hasDetailedPlayers: true,
    simulatedBreakdown: true,
  };
}

export function buildFeedScorecard(match) {
  const scores = Array.isArray(match?.scores) ? match.scores : [];
  const isSimulatedDemo = match?.source === 'SIMULATED_DEMO';

  const innings = scores.map((sc, idx) => {
    if (isSimulatedDemo) {
      return buildSimulatedInningsBreakdown(match, sc, idx);
    }
    const totalRuns = Math.max(0, Number(sc?.runs) || 0);
    const wickets = Math.min(10, Math.max(0, Number(sc?.wickets) || 0));
    const legalBalls = oversToLegalBalls(sc?.overs);
    const isTeamABatting = teamMatchesInning(match.teamA, sc?.inning) ||
      (!teamMatchesInning(match.teamB, sc?.inning) && idx === 0);
    const batTeam = isTeamABatting ? match.teamA : match.teamB;
    const bowlTeam = isTeamABatting ? match.teamB : match.teamA;
    return {
      inningsId: idx + 1,
      inningsNumber: idx + 1,
      battingTeam: batTeam?.name || sc?.inning || 'Innings',
      battingTeamShort: batTeam?.shortName || 'INN',
      bowlingTeam: bowlTeam?.name || '',
      bowlingTeamShort: bowlTeam?.shortName || '',
      totalRuns,
      wickets,
      legalBalls,
      overs: legalBallsToOvers(legalBalls),
      currentRunRate: calcRunRate(totalRuns, legalBalls),
      extras: null,
      batting: [],
      bowling: [],
      hasDetailedPlayers: false,
      simulatedBreakdown: false,
    };
  });

  return {
    matchId: match.id,
    title: match.title,
    status: match.status,
    statusText: match.statusText,
    resultSummary: match.resultSummary,
    simulated: Boolean(match.simulated),
    source: match.source,
    series: match.series,
    venue: match.venue,
    innings,
  };
}

export function buildSimulatedLiveFeed(match) {
  const scores = Array.isArray(match?.scores) ? match.scores : [];
  const activeScore = scores[scores.length - 1];
  if (!activeScore) return [];

  const totalBalls = oversToLegalBalls(activeScore.overs);
  const count = Math.min(8, totalBalls);
  const isTeamABatting = teamMatchesInning(match.teamA, activeScore.inning) ||
    (!teamMatchesInning(match.teamB, activeScore.inning) && scores.length === 1);
  const batShort = isTeamABatting ? match.teamA?.shortName : match.teamB?.shortName;
  const bowlShort = isTeamABatting ? match.teamB?.shortName : match.teamA?.shortName;
  const seed = hashSeed(`${match.id}-${totalBalls}`);
  const outcomes = [0, 1, 1, 4, 2, 0, 6, 1];

  const feed = [];
  for (let i = 0; i < count; i++) {
    const ballIdx = totalBalls - i;
    const overStr = legalBallsToOvers(ballIdx);
    const runs = outcomes[(seed + i * 3) % outcomes.length];
    const line =
      runs === 6
        ? `SIX! Lofted cleanly over the boundary by ${batShort} batter (Simulated feed).`
        : runs === 4
          ? `FOUR! Timed through the gap off ${bowlShort} bowler (Simulated feed).`
          : runs === 0
            ? `Dot ball, tight line from ${bowlShort} bowler (Simulated feed).`
            : `${runs} run(s) taken by ${batShort} (Simulated feed).`;
    feed.push({
      seq: ballIdx,
      overDisplay: overStr,
      runs,
      batterRuns: runs,
      wicket: false,
      commentary: line,
      commentarySource: 'FALLBACK',
      striker: `${batShort} Batter`,
      bowler: `${bowlShort} Bowler`,
    });
  }
  return feed;
}
