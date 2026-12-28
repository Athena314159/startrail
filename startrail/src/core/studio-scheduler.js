import { channels } from './research-options.js';

// A single browser profile per platform is shared across all markets. The
// account centre sends only platform names to the project, never credentials.
export const accountCenter = () => process.env.STARTRAIL_ACCOUNT_CENTER === '1';

// Only retain a controlled category. Free-form device output can contain private text.
export function mobileFailure(value){
  return ['镜像断连','黑屏','输入失败','翻页失败','链接未同步','需要登录','需要验证'].find(
    label=>typeof value==='string' && value.trim().startsWith(label)
  ) || '手机检索受阻';
}

export function checkpointMatches(a, b) {
  return (
    a?.platform === b.platform &&
    a.market === b.market &&
    a.query === b.query &&
    a.cursor === b.cursor
  );
}

export function suspendPlatform(p, job) {
  (p.authPending ??= []).push(job.platform);
  const { market, platform, query, cursor } = job;
  p.authCheckpoints = (p.authCheckpoints || []).filter((c) => !checkpointMatches(c, job));
  p.authCheckpoints.push({ market, platform, query, cursor });
  delete p.inFlight;
  // Page count stays unchanged. Invalidate the stale pre-login receipt anyway.
  p.attempt = (p.attempt || 0) + 1;
}

export function waitingFor(p, platform) {
  return (
    channels.includes(platform) &&
    (p.authPending?.includes(platform) ||
      (p.pauseReason === 'blocked' && p.blocked?.platform === platform))
  );
}

// After a login event, finish the already issued sheet before reprioritising
// recovered work. A new sheet or a completed page releases this reservation.
export function restorePlatform(p, platform, current) {
  if (current) p.inFlight = current;
  if (p.mobileFailures) delete p.mobileFailures[platform];
  if (p.unavailable) p.unavailable = p.unavailable.filter((name) => name !== platform);
  p.authPending = (p.authPending || []).filter((name) => name !== platform);
  if (p.pauseReason === 'blocked' && p.blocked?.platform === platform) {
    delete p.blocked;
    delete p.pauseReason;
    p.paused = false;
  }
}

export function finishCheckpoint(p, job) {
  delete p.inFlight;
  if (p.authCheckpoints)
    p.authCheckpoints = p.authCheckpoints.filter((c) => !checkpointMatches(c, job));
}

// Re-evaluate after changes in market, quantity, or queue availability. Never
// lift an explicit pause, including quota exhaustion, in response to login.
export function updateAuthPause(p, queue) {
  if (p.pauseReason === 'auth') {
    delete p.pauseReason;
    p.paused = false;
  }
  if (!p.authPending?.length || p.paused || p.locked || p.demo) return;
  if (queue(p).next || p.trends.filter((t) => t.state === '入选').length >= p.goal) return;
  // A waiting platform outside the current market must not mask exhaustion.
  if (queue({ ...p, authPending: [] }).next) {
    p.paused = true;
    p.pauseReason = 'auth';
  }
}
