// Decides which reminder (if any) is due for one person right now.
// Pure logic with no Firebase calls, so it can be tested on its own (see reminders.test.mjs).

export const MEALS = ["breakfast", "lunch", "dinner"];
const MEAL_NAMES = { breakfast: "breakfast", lunch: "lunch", dinner: "dinner" };

// Local date and hour in the person's time zone.
export function localParts(now, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz || "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

const qty = (e) => Number(e?.qty) || 1;
export function dayTotals(day) {
  let kcal = 0;
  for (const m of [...MEALS, "supper"]) for (const e of day?.[m] || []) kcal += (Number(e.kcal) || 0) * qty(e);
  return { kcal: Math.round(kcal) };
}

/**
 * @param n      notify settings: { every, from, to, meals: {breakfast, lunch, dinner}, eod, state }
 * @param day    today's log { breakfast: [], lunch: [], dinner: [], supper: [] } or undefined
 * @param local  { date, hour } in the person's time zone
 * @param now    Date
 * @param goal   daily calorie goal
 * @returns { message: {title, body, tag} | null, state }  state is what to store for next time
 */
export function decide(n, day, local, now, goal) {
  const prev = n.state || {};
  const sent = prev.date === local.date ? [...(prev.sent || [])] : [];
  let lastEvery = prev.lastEvery || null;
  const H = local.hour;
  const logged = Object.fromEntries([...MEALS, "supper"].map((m) => [m, (day?.[m] || []).length > 0]));
  const anyLogged = Object.values(logged).some(Boolean);
  const due = { eod: false, meals: [], every: false };

  // End of day: nothing logged today by the chosen hour.
  if (n.eod != null && H >= n.eod && !sent.includes("eod")) {
    sent.push("eod");
    if (!anyLogged) due.eod = true;
  }
  // Meal reminders: that meal isn't logged by the chosen hour (skipped if the job runs 3+ hours late).
  for (const m of MEALS) {
    const h = n.meals?.[m];
    if (h == null || sent.includes(m) || H < h) continue;
    if (H < h + 3) { sent.push(m); if (!logged[m]) due.meals.push(m); }
  }
  // Regular reminders: every N hours inside the waking window.
  const every = Number(n.every) || 0;
  const from = n.from ?? 9, to = n.to ?? 22;
  if (every > 0 && H >= from && H <= to) {
    const since = lastEvery ? now - new Date(lastEvery) : Infinity;
    if (since >= every * 3600e3 - 20 * 60e3) { due.every = true; lastEvery = now.toISOString(); }
  }

  let message = null;
  if (due.eod) {
    message = { title: "Nothing logged today", body: "Take a minute to add what you ate today.", tag: "gct-eod" };
  } else if (due.meals.length) {
    const names = due.meals.map((m) => MEAL_NAMES[m]);
    const list = names.length === 1 ? names[0] : names.slice(0, -1).join(", ") + " or " + names[names.length - 1];
    message = { title: `Did you have ${names[names.length - 1]}?`, body: `You haven't logged ${list} yet. Tap to add it.`, tag: "gct-meal" };
  } else if (due.every) {
    const { kcal } = dayTotals(day);
    message = { title: "Time to check in", body: kcal > 0 ? `You've logged ${kcal.toLocaleString("en-SG")} of ${Number(goal || 1800).toLocaleString("en-SG")} kcal today.` : "You haven't logged anything yet today.", tag: "gct-every" };
  }

  const state = { date: local.date, sent, lastEvery };
  return { message, state, changed: JSON.stringify(state) !== JSON.stringify({ date: prev.date, sent: prev.sent || [], lastEvery: prev.lastEvery || null }) };
}

// ---------- Period reminders ----------
// Same cycle maths as the app (app.js cycleCfg / cycleInfo): average of the last 6 logged cycles (15–60 days)
// unless a cycle length is set (28 by default); period length = average of logged period ends, else the set
// length, else 5.
const dayMs = 86400000;
const toDay = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const dayDiff = (a, b) => Math.round((toDay(b) - toDay(a)) / dayMs);
export const addDays = (s, n) => new Date(toDay(s) + n * dayMs).toISOString().slice(0, 10);
const isYmd = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const avg = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);

export function cycleNumbers(c = {}) {
  // Same clean-up as the app: starts at least 14 days apart (keeping the earlier), ends before the next start.
  const starts = [];
  for (const st of [...new Set((c.starts || []).filter(isYmd))].sort()) if (!starts.length || dayDiff(starts[starts.length - 1], st) >= 14) starts.push(st);
  const ends = {};
  for (const [st, en] of Object.entries(c.ends || {})) {
    const i = starts.indexOf(st);
    if (i >= 0 && isYmd(en) && en >= st && dayDiff(st, en) <= 13 && (i === starts.length - 1 || en < starts[i + 1])) ends[st] = en;
  }
  const plens = starts.filter((st) => ends[st]).map((st) => dayDiff(st, ends[st]) + 1).slice(-6);
  const manualP = Number(c.period) >= 2 && Number(c.period) <= 10 ? Math.round(Number(c.period)) : null;
  const periodLen = Math.min(10, Math.max(2, (plens.length ? avg(plens) : null) || manualP || 5));
  const lens = [];
  for (let i = 1; i < starts.length; i++) { const d = dayDiff(starts[i - 1], starts[i]); if (d >= 15 && d <= 60) lens.push(d); }
  const manual = Number(c.cycle) >= 18 && Number(c.cycle) <= 60 ? Math.round(Number(c.cycle)) : null;
  const cycleLen = manual || (lens.length ? avg(lens.slice(-6)) : null) || 28;
  return { starts, ends, periodLen, cycleLen };
}

const prettyDay = (s) => new Date(toDay(s)).toLocaleDateString("en-SG", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/**
 * @param cn     period reminder settings: { enabled, start: [3,2,1,0] days before, end: [1,0], hour, state }
 * @param cycle  profile.cycle { starts, ends, period, cycle }
 * @param local  { date, hour } in the person's time zone
 * @returns { message | null, state, changed }
 */
export function decideCycle(cn, cycle, local) {
  const prev = cn?.state || {};
  const sent = prev.date === local.date ? [...(prev.sent || [])] : [];
  const out = (message) => {
    const state = { date: local.date, sent };
    return { message, state, changed: JSON.stringify(state) !== JSON.stringify({ date: prev.date, sent: prev.sent || [] }) };
  };
  const hour = Number.isFinite(Number(cn?.hour)) ? Number(cn.hour) : 9;
  if (!cn?.enabled || local.hour < hour) return out(null);
  const { starts, ends, periodLen, cycleLen } = cycleNumbers(cycle);
  if (!starts.length) return out(null);
  const t = local.date;
  const last = starts[starts.length - 1];
  const startDays = (cn.start || []).map(Number);
  const endDays = (cn.end || []).map(Number);

  // During a period with no end logged yet: remind the day before / the day it's expected to end.
  const dayOfPeriod = dayDiff(last, t) + 1;
  if (last <= t && !ends[last] && dayOfPeriod <= 14) {
    const expEnd = addDays(last, periodLen - 1);
    const until = dayDiff(t, expEnd);
    const key = `end${until}`;
    if (endDays.includes(until) && !sent.includes(key)) {
      sent.push(key);
      return out(until === 0
        ? { title: "Your period may end today", body: `Day ${dayOfPeriod}, based on your usual ${periodLen}-day period. Log the last day when it stops.`, tag: "gct-cycle" }
        : { title: "Your period may end tomorrow", body: `Day ${dayOfPeriod} today, based on your usual ${periodLen}-day period. Log the last day when it stops.`, tag: "gct-cycle" });
    }
    if (dayOfPeriod <= periodLen) return out(null); // no "starting soon" while bleeding
  }

  // Before the next expected period.
  const next = addDays(last, cycleLen);
  const until = dayDiff(t, next);
  const key = `start${until}`;
  if (until >= 0 && startDays.includes(until) && !sent.includes(key)) {
    sent.push(key);
    const when = prettyDay(next);
    const message = until === 0
      ? { title: "Your period is expected today", body: "Based on your logged cycles. Tap to log it when it starts.", tag: "gct-cycle" }
      : { title: `Your period is expected ${until === 1 ? "tomorrow" : `in ${until} days`}`, body: `Around ${when}, based on your ${cycleLen}-day cycle. Log it in the app when it starts.`, tag: "gct-cycle" };
    return out(message);
  }
  return out(null);
}
