import { describe, it, expect } from 'vitest';
import {
  computeTriggerAt,
  createAlarm,
  findDueAlarms,
  formatCountdown,
} from '../src/utils/matchAlarms';

describe('matchAlarms', () => {
  it('computes trigger time accurately before match start', () => {
    const startIso = '2026-12-27T14:00:00Z';
    const startMs = Date.parse(startIso);
    expect(computeTriggerAt(startIso, 15)).toBe(startMs - 15 * 60_000);
    expect(computeTriggerAt(startIso, 0)).toBe(startMs);
    expect(computeTriggerAt(null, 15)).toBeNull();
  });

  it('creates an alarm and detects due alarms only when not yet triggered', () => {
    const startIso = '2026-12-27T14:00:00Z';
    const now = Date.parse('2026-12-27T13:00:00Z');
    const alarm = createAlarm({ id: 'm1', title: 'ENG vs SA', startTime: startIso }, 30, now);
    expect(alarm.triggered).toBe(false);
    expect(findDueAlarms([alarm], Date.parse('2026-12-27T13:29:00Z'))).toHaveLength(0);
    expect(findDueAlarms([alarm], Date.parse('2026-12-27T13:30:00Z'))).toHaveLength(1);
    expect(findDueAlarms([{ ...alarm, triggered: true }], Date.parse('2026-12-27T13:45:00Z'))).toHaveLength(0);
  });

  it('formats countdowns cleanly across days, hours, minutes, and seconds', () => {
    const now = Date.parse('2026-12-27T12:00:00Z');
    expect(formatCountdown(now + 2 * 86400_000 + 3 * 3600_000, now)).toBe('2d 3h left');
    expect(formatCountdown(now + 2 * 3600_000 + 15 * 60_000, now)).toBe('2h 15m left');
    expect(formatCountdown(now + 5 * 60_000 + 12_000, now)).toBe('5m 12s left');
    expect(formatCountdown(now - 5000, now)).toBe('Starting now');
  });
});
