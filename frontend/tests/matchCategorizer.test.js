import { describe, it, expect } from 'vitest';
import {
  normalizeMatchStatus,
  deduplicateMatches,
  computeCounts,
  filterMatches,
} from '../src/utils/matchCategorizer';

describe('matchCategorizer', () => {
  it('categorizes LIVE, UPCOMING, and COMPLETED from status and statusText', () => {
    expect(normalizeMatchStatus({ status: 'LIVE' })).toBe('LIVE');
    expect(normalizeMatchStatus({ status: '', statusText: 'England won by 5 wickets' })).toBe('COMPLETED');
    expect(normalizeMatchStatus({ status: '', statusText: 'Match not started' })).toBe('UPCOMING');
    expect(normalizeMatchStatus({ status: '', statusText: 'India opt to bat' })).toBe('LIVE');
  });

  it('deduplicates matches by id and sorts LIVE before UPCOMING before COMPLETED', () => {
    const raw = [
      { id: 'c1', status: 'COMPLETED', title: 'NZ vs PAK', startTime: '2026-12-26T10:00:00Z', scores: [] },
      { id: 'u1', status: 'UPCOMING', title: 'MI vs CSK', startTime: '2027-01-01T14:00:00Z', scores: [] },
      { id: 'l1', status: 'LIVE', title: 'ENG vs SA', startTime: '2026-12-27T10:00:00Z', scores: [] },
      { id: 'l1', status: 'LIVE', title: 'ENG vs SA', startTime: '2026-12-27T10:00:00Z', scores: [{ inning: 'ENG', runs: 120, wickets: 2, overs: 14.2 }] },
    ];
    const res = deduplicateMatches(raw);
    expect(res).toHaveLength(3);
    expect(res.map((m) => m.id)).toEqual(['l1', 'u1', 'c1']);
    expect(res[0].scores).toHaveLength(1);
    expect(computeCounts(res)).toEqual({ all: 3, live: 1, upcoming: 1, completed: 1 });
  });

  it('filters by status, gender/category, and search query without restricting to IND/AUS', () => {
    const list = [
      { id: '1', status: 'LIVE', category: 'INTERNATIONAL', gender: 'WOMEN', title: 'England Women vs South Africa Women', teamA: { name: 'England Women', shortName: 'ENGW' }, teamB: { name: 'South Africa Women', shortName: 'SAW' } },
      { id: '2', status: 'UPCOMING', category: 'LEAGUE', gender: 'MEN', title: 'Sydney Sixers vs Perth Scorchers', teamA: { name: 'Sydney Sixers', shortName: 'SIX' }, teamB: { name: 'Perth Scorchers', shortName: 'SCO' } },
      { id: '3', status: 'COMPLETED', category: 'DOMESTIC', gender: 'MEN', title: 'Mumbai vs Karnataka', teamA: { name: 'Mumbai', shortName: 'MUM' }, teamB: { name: 'Karnataka', shortName: 'KAR' } },
    ];
    expect(filterMatches(list, { category: 'WOMEN' }).map((m) => m.id)).toEqual(['1']);
    expect(filterMatches(list, { category: 'LEAGUE' }).map((m) => m.id)).toEqual(['2']);
    expect(filterMatches(list, { status: 'COMPLETED', query: 'karnataka' }).map((m) => m.id)).toEqual(['3']);
  });
});
