const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TIMEOUT_MS = 2_147_483_647; // Max 32-bit signed integer for Node setTimeout
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Pure helper: compute the UTC epoch milliseconds of the next weekly JST schedule slot.
 * Defaults to Monday 03:30 JST (dayOfWeek = 1, hourJst = 3, minuteJst = 30).
 *
 * @param {number|Date} [nowMs=Date.now()] - Reference timestamp in UTC ms
 * @param {object} [options]
 * @param {number} [options.dayOfWeek=1] - 0 (Sun) .. 6 (Sat) in JST
 * @param {number} [options.hourJst=3] - 0..23 in JST
 * @param {number} [options.minuteJst=30] - 0..59 in JST
 * @returns {number} UTC epoch milliseconds of the next scheduled run
 */
export function computeNextWeeklyJstRun(
  nowMs = Date.now(),
  { dayOfWeek = 1, hourJst = 3, minuteJst = 30 } = {}
) {
  const refMs = Number(nowMs);
  if (!Number.isFinite(refMs)) {
    throw new RangeError('computeNextWeeklyJstRun requires a valid timestamp');
  }

  const targetDow = ((Math.trunc(dayOfWeek) % 7) + 7) % 7;
  const jstNow = new Date(refMs + JST_OFFSET_MS);
  const currentDow = jstNow.getUTCDay();
  const daysAhead = (targetDow - currentDow + 7) % 7;

  let candidateUtcMs =
    Date.UTC(
      jstNow.getUTCFullYear(),
      jstNow.getUTCMonth(),
      jstNow.getUTCDate() + daysAhead,
      hourJst,
      minuteJst,
      0,
      0
    ) - JST_OFFSET_MS;

  if (candidateUtcMs <= refMs) {
    candidateUtcMs += WEEK_MS;
  }

  return candidateUtcMs;
}

function formatScheduleLabel(dayOfWeek, hourJst, minuteJst) {
  const dowName = DAY_NAMES[((Math.trunc(dayOfWeek) % 7) + 7) % 7];
  const hh = String(hourJst).padStart(2, '0');
  const mm = String(minuteJst).padStart(2, '0');
  return `${dowName} ${hh}:${mm} JST`;
}

/**
 * Start a weekly automated static transit refresh scheduler anchored to JST.
 * Uses a single unref'd setTimeout so it never keeps the event loop alive on shutdown.
 *
 * @param {object} options
 * @param {(opts: { force: boolean }) => Promise<any>} options.runRefresh
 * @param {boolean} [options.enabled=true]
 * @param {number} [options.dayOfWeek=1]
 * @param {number} [options.hourJst=3]
 * @param {number} [options.minuteJst=30]
 */
export function startWeeklyRefreshScheduler({
  runRefresh,
  enabled = true,
  dayOfWeek = 1,
  hourJst = 3,
  minuteJst = 30,
} = {}) {
  const scheduleLabel = formatScheduleLabel(dayOfWeek, hourJst, minuteJst);
  let stopped = !enabled;
  let timer = null;
  let targetRunMs = null;

  const state = {
    enabled: Boolean(enabled),
    schedule: scheduleLabel,
    nextRunAt: null,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    runCount: 0,
  };

  function scheduleFor(nextMs) {
    if (stopped) return;
    targetRunMs = nextMs;
    state.nextRunAt = new Date(nextMs).toISOString();

    const remainingMs = Math.max(0, nextMs - Date.now());
    const delayMs = Math.min(remainingMs, MAX_TIMEOUT_MS);

    timer = setTimeout(async () => {
      timer = null;
      if (stopped) return;

      // If delay was clamped due to MAX_TIMEOUT_MS, wait the remaining interval
      if (targetRunMs - Date.now() > 1000) {
        scheduleFor(targetRunMs);
        return;
      }

      const startedAt = new Date().toISOString();
      try {
        const result = await runRefresh({ force: true });
        state.lastRunAt = startedAt;
        if (result && result.skipped) {
          state.lastStatus = 'skipped';
          state.lastError = result.error || 'Refresh already in progress';
        } else if (result && result.ok === false) {
          state.lastStatus = 'error';
          state.lastError = result.error || 'Refresh failed';
        } else {
          state.lastStatus = 'ok';
          state.lastError = null;
          state.runCount += 1;
        }
      } catch (err) {
        state.lastRunAt = startedAt;
        state.lastStatus = 'error';
        state.lastError = err?.message || String(err);
      }

      if (!stopped) {
        const nextWeekMs = computeNextWeeklyJstRun(Date.now() + 1000, {
          dayOfWeek,
          hourJst,
          minuteJst,
        });
        scheduleFor(nextWeekMs);
      }
    }, delayMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  if (enabled) {
    const firstRunMs = computeNextWeeklyJstRun(Date.now(), {
      dayOfWeek,
      hourJst,
      minuteJst,
    });
    scheduleFor(firstRunMs);
  }

  return {
    getStatus() {
      return {
        ...state,
        enabled: Boolean(enabled) && !stopped,
      };
    },
    stop() {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      targetRunMs = null;
      state.nextRunAt = null;
    },
  };
}
