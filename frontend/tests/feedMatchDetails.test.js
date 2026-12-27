import { describe, it, expect } from 'vitest';
import {
  oversToLegalBalls,
  legalBallsToOvers,
  buildFeedScorecard,
  buildSimulatedLiveFeed,
} from '../src/utils/feedMatchDetails';

describe('feedMatchDetails', () => {
  it('converts base-6 overs to legal balls and back accurately', () => {
    expect(oversToLegalBalls(15.3)).toBe(93);
    expect(legalBallsToOvers(93)).toBe('15.3');
    expect(oversToLegalBalls(20.0)).toBe(120);
  });

  it('builds consistent simulated batting and bowling totals matching match score', () => {
    const match = {
      id: 'sim-live-eng-sa',
      source: 'SIMULATED_DEMO',
      status: 'LIVE',
      simulated: true,
      teamA: { name: 'England', shortName: 'ENG' },
      teamB: { name: 'South Africa', shortName: 'SA' },
      scores: [{ inning: 'England Innings 2', runs: 204, wickets: 4, overs: 34.2 }],
    };
    const sc = buildFeedScorecard(match);
    const inn = sc.innings[0];
    expect(inn.hasDetailedPlayers).toBe(true);
    expect(inn.battingTeam).toBe('England');
    const batSum = inn.batting.reduce((s, b) => s + b.runs, 0) + inn.extras.total;
    const bowlRunsSum = inn.bowling.reduce((s, bw) => s + bw.runs, 0);
    const bowlWktsSum = inn.bowling.reduce((s, bw) => s + bw.wickets, 0);
    const bowlBallsSum = inn.bowling.reduce((s, bw) => s + bw.legalBalls, 0);
    expect(batSum).toBe(204);
    expect(bowlRunsSum).toBe(204);
    expect(bowlWktsSum).toBe(4);
    expect(bowlBallsSum).toBe(oversToLegalBalls(34.2));
    expect(buildSimulatedLiveFeed(match).length).toBeGreaterThan(0);
  });

  it('never fabricates player rows for external API matches', () => {
    const match = {
      id: 'ext-99',
      source: 'EXTERNAL_API',
      status: 'LIVE',
      simulated: false,
      teamA: { name: 'Sri Lanka', shortName: 'SL' },
      teamB: { name: 'Nepal', shortName: 'NEP' },
      scores: [{ inning: 'Sri Lanka Inning 1', runs: 140, wickets: 3, overs: 16.0 }],
    };
    const sc = buildFeedScorecard(match);
    expect(sc.innings[0].hasDetailedPlayers).toBe(false);
    expect(sc.innings[0].batting).toEqual([]);
    expect(sc.innings[0].bowling).toEqual([]);
  });
});
