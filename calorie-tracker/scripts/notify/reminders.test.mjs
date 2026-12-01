// Run with: node --test reminders.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, localParts } from "./reminders.mjs";

const at = (iso) => new Date(iso);
const base = { every: 0, from: 9, to: 22, meals: { breakfast: null, lunch: 14, dinner: null }, eod: 21 };
const meal = (kcal = 500) => [{ name: "x", kcal, qty: 1 }];

test("local time uses the person's time zone", () => {
  assert.deepEqual(localParts(at("2026-11-25T13:30:00Z"), "Asia/Singapore"), { date: "2026-11-25", hour: 21 });
  assert.deepEqual(localParts(at("2026-11-25T16:30:00Z"), "Asia/Singapore"), { date: "2026-11-26", hour: 0 });
});

test("lunch reminder only if lunch not logged, only once", () => {
  const r1 = decide(base, {}, { date: "2026-11-25", hour: 14 }, at("2026-11-25T06:05:00Z"), 1800);
  assert.match(r1.message.body, /lunch/);
  const r2 = decide({ ...base, state: r1.state }, {}, { date: "2026-11-25", hour: 15 }, at("2026-11-25T07:05:00Z"), 1800);
  assert.equal(r2.message, null);
  const r3 = decide(base, { lunch: meal() }, { date: "2026-11-25", hour: 14 }, at("2026-11-25T06:05:00Z"), 1800);
  assert.equal(r3.message, null);
});

test("late job still sends within 3 hours, skips after", () => {
  assert.ok(decide(base, {}, { date: "d", hour: 16 }, at("2026-11-25T08:05:00Z"), 1800).message);
  assert.equal(decide({ ...base, eod: null }, {}, { date: "d", hour: 17 }, at("2026-11-25T09:05:00Z"), 1800).message, null);
});

test("end of day beats other reminders and only fires when nothing logged", () => {
  const r = decide({ ...base, every: 1 }, {}, { date: "d", hour: 21 }, at("2026-11-25T13:05:00Z"), 1800);
  assert.equal(r.message.tag, "gct-eod");
  assert.equal(decide(base, { supper: meal() }, { date: "d", hour: 21 }, at("2026-11-25T13:05:00Z"), 1800).message, null);
});

test("every 2 hours inside the window, with totals", () => {
  const n = { ...base, every: 2, meals: {}, eod: null };
  const r1 = decide(n, { breakfast: meal(450) }, { date: "d", hour: 9 }, at("2026-11-25T01:07:00Z"), 1600);
  assert.equal(r1.message.body, "You've logged 450 of 1,600 kcal today.");
  const r2 = decide({ ...n, state: r1.state }, {}, { date: "d", hour: 10 }, at("2026-11-25T02:07:00Z"), 1600);
  assert.equal(r2.message, null);
  const r3 = decide({ ...n, state: r1.state }, {}, { date: "d", hour: 11 }, at("2026-11-25T03:01:00Z"), 1600);
  assert.ok(r3.message, "a slightly early run still counts");
  assert.equal(decide(n, {}, { date: "d", hour: 23 }, at("2026-11-25T15:07:00Z"), 1600).message, null, "outside window");
});

test("new day resets what was sent", () => {
  const r = decide({ ...base, state: { date: "2026-11-24", sent: ["lunch", "eod"] } }, {}, { date: "2026-11-25", hour: 14 }, at("2026-11-25T06:05:00Z"), 1800);
  assert.ok(r.message);
});

test("nothing chosen means nothing sent", () => {
  assert.equal(decide({ every: 0, meals: {}, eod: null }, {}, { date: "d", hour: 21 }, at("2026-11-25T13:05:00Z"), 1800).message, null);
});

import { decideCycle, cycleNumbers } from "./reminders.mjs";
const cyc = { starts: ["2026-10-05", "2026-11-02"], ends: { "2026-10-05": "2026-10-09", "2026-11-02": "2026-11-06" } }; // 28-day cycle, 5-day periods
const cn = { enabled: true, start: [3, 2, 1, 0], end: [1, 0], hour: 9 };

test("cycle numbers match the app's averages", () => {
  const n = cycleNumbers(cyc);
  assert.equal(n.cycleLen, 28); assert.equal(n.periodLen, 5);
  assert.equal(cycleNumbers({ starts: ["2026-11-02"] }).cycleLen, 28);
  assert.equal(cycleNumbers({ starts: ["2026-11-02"], cycle: 31, period: 6 }).cycleLen, 31);
});

test("start reminders 3, 2, 1 days before and on the day, once each", () => {
  // next period expected 2026-11-30
  assert.match(decideCycle(cn, cyc, { date: "2026-11-27", hour: 9 }).message.title, /in 3 days/);
  assert.match(decideCycle(cn, cyc, { date: "2026-11-28", hour: 10 }).message.title, /in 2 days/);
  assert.match(decideCycle(cn, cyc, { date: "2026-11-29", hour: 9 }).message.title, /tomorrow/);
  const r = decideCycle(cn, cyc, { date: "2026-11-30", hour: 9 });
  assert.match(r.message.title, /expected today/);
  assert.equal(decideCycle({ ...cn, state: r.state }, cyc, { date: "2026-11-30", hour: 11 }).message, null);
  assert.equal(decideCycle(cn, cyc, { date: "2026-11-26", hour: 9 }).message, null); // 4 days before: not chosen
});

test("only the chosen days, and not before the chosen hour", () => {
  const only1 = { ...cn, start: [1] };
  assert.equal(decideCycle(only1, cyc, { date: "2026-11-27", hour: 9 }).message, null);
  assert.ok(decideCycle(only1, cyc, { date: "2026-11-29", hour: 9 }).message);
  assert.equal(decideCycle(cn, cyc, { date: "2026-11-29", hour: 8 }).message, null);
  assert.equal(decideCycle({ ...cn, enabled: false }, cyc, { date: "2026-11-29", hour: 9 }).message, null);
});

test("end reminders the day before and the day itself, only while no end is logged", () => {
  const ongoing = { starts: [...cyc.starts, "2026-11-30"], ends: cyc.ends }; // started 30 Nov, usual 5 days -> ends 4 Dec
  assert.match(decideCycle(cn, ongoing, { date: "2026-12-03", hour: 9 }).message.title, /end tomorrow/);
  assert.match(decideCycle(cn, ongoing, { date: "2026-12-04", hour: 9 }).message.title, /end today/);
  assert.equal(decideCycle(cn, ongoing, { date: "2026-12-02", hour: 9 }).message, null);
  const ended = { ...ongoing, ends: { ...ongoing.ends, "2026-11-30": "2026-12-02" } };
  assert.equal(decideCycle(cn, ended, { date: "2026-12-03", hour: 9 }).message, null);
  assert.equal(decideCycle({ ...cn, end: [] }, ongoing, { date: "2026-12-04", hour: 9 }).message, null);
});

test("no 'expected' reminders once the period is late or with no history", () => {
  assert.equal(decideCycle(cn, cyc, { date: "2026-12-02", hour: 9 }).message, null);
  assert.equal(decideCycle(cn, { starts: [] }, { date: "2026-12-02", hour: 9 }).message, null);
});

test("impossible data is cleaned the same way as the app", () => {
  const n = cycleNumbers({ starts: ["2026-11-03", "2026-11-05", "2026-11-09", "2026-11-20"], ends: { "2026-11-03": "2026-11-21", "2026-11-20": "2026-11-23" } });
  assert.deepEqual(n.starts, ["2026-11-03", "2026-11-20"]);
  assert.deepEqual(n.ends, { "2026-11-20": "2026-11-23" });
});
