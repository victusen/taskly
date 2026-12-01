const FREE_PLAN_BANNER_DELAY_MONTHS = 3;

function addCalendarMonths(date, months) {
  const result = new Date(date);
  const dayOfMonth = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDayOfMonth = new Date(Date.UTC(
    result.getUTCFullYear(),
    result.getUTCMonth() + 1,
    0,
  )).getUTCDate();
  result.setUTCDate(Math.min(dayOfMonth, lastDayOfMonth));
  return result;
}

export function shouldShowFreePlanBanner(plan, accountCreatedAt, now = new Date()) {
  if (String(plan || "").toLowerCase() !== "free") return false;
  if (typeof accountCreatedAt !== "string" || !accountCreatedAt.trim()) return false;

  const createdAt = new Date(accountCreatedAt);
  const currentTime = new Date(now);
  if (!Number.isFinite(createdAt.getTime()) || !Number.isFinite(currentTime.getTime())) {
    return false;
  }

  const eligibleAt = addCalendarMonths(createdAt, FREE_PLAN_BANNER_DELAY_MONTHS);
  return currentTime >= eligibleAt;
}
