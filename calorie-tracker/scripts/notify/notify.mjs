// Sends due reminders. Run hourly by .github/workflows/notify.yml.
// Needs the FIREBASE_SERVICE_ACCOUNT secret (the JSON key from Firebase > Project settings > Service accounts).
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { decide, decideCycle, localParts } from "./reminders.mjs";

const APP_URL = process.env.APP_URL || "https://darrellym.github.io/Personal-Projects/calorie-tracker/";
const DRY_RUN = process.env.DRY_RUN === "1";
const BAD_TOKEN = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token", "messaging/invalid-argument"]);

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.log("FIREBASE_SERVICE_ACCOUNT is not set; nothing to do."); process.exit(0); }
initializeApp({ credential: cert(JSON.parse(raw)) });
const db = getFirestore();
const messaging = getMessaging();

const now = new Date();
// People with food reminders and/or period reminders on (both use the devices saved in notify.tokens).
const [food, period] = await Promise.all([
  db.collection("users").where("notify.enabled", "==", true).get(),
  db.collection("users").where("cycleNotify.enabled", "==", true).get(),
]);
const docs = new Map([...food.docs, ...period.docs].map((d) => [d.id, d]));
let sentCount = 0, checked = 0;

for (const doc of docs.values()) {
  checked++;
  const data = doc.data();
  const n = data.notify || {};
  const tokens = Array.isArray(n.tokens) ? n.tokens : [];
  if (!tokens.length) continue;
  const local = localParts(now, n.tz || data.cycleNotify?.tz);
  const update = {};
  const messages = [];
  if (n.enabled) {
    const month = await db.doc(`users/${doc.id}/months/${local.date.slice(0, 7)}`).get();
    const day = month.exists ? month.get("days")?.[local.date] : undefined;
    const r = decide(n, day, local, now, data.goals?.kcal);
    if (r.changed) update["notify.state"] = r.state;
    if (r.message) messages.push(r.message);
  }
  if (data.cycleNotify?.enabled) {
    const r = decideCycle(data.cycleNotify, data.cycle, local);
    if (r.changed) update["cycleNotify.state"] = r.state;
    if (r.message) messages.push(r.message);
  }

  let live = tokens;
  for (const message of messages) {
    if (DRY_RUN) {
      console.log(`[dry run] would send "${message.title}" to ${tokens.length} device(s)`);
    } else {
      const res = await messaging.sendEachForMulticast({
        tokens: live,
        data: { title: message.title, body: message.body, tag: message.tag, url: APP_URL },
        webpush: { headers: { Urgency: "high", TTL: "3600" } },
      });
      sentCount += res.successCount;
      const keep = live.filter((_, i) => !(res.responses[i].error && BAD_TOKEN.has(res.responses[i].error.code)));
      res.responses.forEach((r) => { if (r.error && !BAD_TOKEN.has(r.error.code)) console.warn("send failed:", r.error.code); });
      if (keep.length !== live.length) { update["notify.tokens"] = keep; live = keep; }
      if (!live.length) break;
    }
  }
  if (Object.keys(update).length && !DRY_RUN) await doc.ref.update(update);
}
console.log(`Checked ${checked} account(s) with food or period reminders on; delivered ${sentCount} notification(s).`);
