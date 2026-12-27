const STORAGE_KEY = 'kb_match_alarms';

export const ALARM_OPTIONS = [
  { minutesBefore: 0, label: 'At start' },
  { minutesBefore: 5, label: '5 min before' },
  { minutesBefore: 15, label: '15 min before' },
  { minutesBefore: 30, label: '30 min before' },
  { minutesBefore: 60, label: '1 hour before' },
];

function getStorageKey(userId) {
  return userId ? `${STORAGE_KEY}_${userId}` : STORAGE_KEY;
}

export function loadAlarms(userId) {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveAlarms(alarms, userId) {
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(alarms));
  } catch {
    // Ignore storage quota errors
  }
}

export function computeTriggerAt(startTimeIso, minutesBefore = 15) {
  if (!startTimeIso) return null;
  const startMs = Date.parse(startTimeIso);
  if (!Number.isFinite(startMs)) return null;
  return startMs - Math.max(0, Number(minutesBefore) || 0) * 60_000;
}

export function createAlarm(match, minutesBefore = 15, nowMs = Date.now()) {
  const triggerAtMs = computeTriggerAt(match?.startTime, minutesBefore);
  return {
    matchId: match.id,
    title: match.title || `${match.teamA?.name || 'Team A'} vs ${match.teamB?.name || 'Team B'}`,
    series: match.series || '',
    startTime: match.startTime || null,
    minutesBefore: Math.max(0, Number(minutesBefore) || 0),
    triggerAtMs,
    triggered: triggerAtMs != null ? triggerAtMs <= nowMs : false,
    createdAtMs: nowMs,
  };
}

export function findDueAlarms(alarms = [], nowMs = Date.now()) {
  return alarms.filter(
    (a) => !a.triggered && typeof a.triggerAtMs === 'number' && a.triggerAtMs <= nowMs
  );
}

export function formatCountdown(targetIsoOrMs, nowMs = Date.now()) {
  const targetMs =
    typeof targetIsoOrMs === 'number' ? targetIsoOrMs : Date.parse(targetIsoOrMs || '');
  if (!Number.isFinite(targetMs)) return 'Scheduled';
  const diffSec = Math.floor((targetMs - nowMs) / 1000);
  if (diffSec <= 0) return 'Starting now';
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  if (mins > 0) return `${mins}m ${secs}s left`;
  return `${secs}s left`;
}

export function playAlarmChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch {
    // AudioContext may be blocked until user gesture
  }
}
