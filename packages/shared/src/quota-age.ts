const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** 超过该时长的余额读数按过期展示 */
export const QUOTA_STALE_MS = HOUR;

/** 余额只在页面露出时才能读到，需要让用户看出读数有多旧 */
export function describeQuotaAge(updatedAt: number, now = Date.now()) {
  const age = Math.max(0, now - updatedAt);
  const stale = age >= QUOTA_STALE_MS;
  if (age < 10 * MINUTE) return { stale, label: '' };
  if (age < HOUR) return { stale, label: `${Math.floor(age / MINUTE)} 分钟前` };
  if (age < DAY) return { stale, label: `${Math.floor(age / HOUR)} 小时前` };
  return { stale, label: `${Math.floor(age / DAY)} 天前` };
}
