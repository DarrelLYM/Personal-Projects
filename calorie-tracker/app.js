// Grace's Calorie Tracker
// Free stack: GitHub Pages (hosting) + Firebase Authentication (login) + Cloud Firestore (data).
// Firestore layout (see firestore.rules):
//   users/{uid}                  { username, email, goals, recents[], customFoods[], createdAt }
//   users/{uid}/months/{YYYY-MM} { month, days: { "YYYY-MM-DD": { breakfast[], lunch[], dinner[], supper[] } } }
//   usernames/{lowercase name}   { uid, email }   lets people sign in with a username
// One document per user per month: 10 years is about 120 documents per person.
const firebaseConfig = self.FIREBASE_CONFIG;      // set in firebase-config.js
const VAPID_KEY = self.FIREBASE_VAPID_KEY || ""; // Web Push public key, also in firebase-config.js

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
const MEALS = [
  { id: "breakfast", name: "Breakfast" },
  { id: "lunch", name: "Lunch" },
  { id: "dinner", name: "Dinner" },
  { id: "supper", name: "Supper" },
];
const BARS = [
  { id: "kcal", short: "Cal", unit: "" },
  { id: "protein", short: "P", unit: "g" },
  { id: "carbs", short: "C", unit: "g" },
  { id: "fat", short: "F", unit: "g" },
  { id: "sugar", short: "S", unit: "g" },
];
const NUTRI = ["kcal", "protein", "carbs", "fat", "sugar", "sodium"];
const HISTORY_YEARS = 10;
const goalsFor = (kcal) => ({
  kcal, protein: Math.round((kcal * 0.25) / 4), carbs: Math.round((kcal * 0.5) / 4),
  fat: Math.round((kcal * 0.25) / 9), sugar: 40, sodium: 2000,
});

// ---------- Helpers ----------
const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const r0 = (n) => Math.round(n);
const r1 = (n) => Math.round(n * 10) / 10;
const fmt = (n) => (Math.abs(n) >= 100 ? r0(n) : r1(n)).toLocaleString("en-SG");
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseYmd = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const monthOf = (dateKey) => dateKey.slice(0, 7);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const todayKey = () => ymd(new Date());
const mealName = (id) => MEALS.find((m) => m.id === id)?.name || id;
const prettyDate = (key, opts = { weekday: "short", day: "numeric", month: "short" }) => parseYmd(key).toLocaleDateString("en-SG", opts);

function mealForNow() {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return "breakfast";
  if (h >= 11 && h < 16) return "lunch";
  if (h >= 16 && h < 22) return "dinner";
  return "supper";
}

let toastTimer;
// A short message at the bottom. With an action (e.g. Undo) it shows a button and stays a little longer.
function toast(msg, action) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("has-action", !!action);
  if (action) {
    const b = document.createElement("button");
    b.textContent = action.label;
    b.addEventListener("click", () => { t.classList.remove("show"); action.run(); }, { once: true });
    t.append(b);
  }
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), action ? 5000 : 2600);
}

const ICON = {
  scale: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 9.5a5 5 0 0 1 8 0"/><path d="M12 9.5l1.5-2"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  barcode: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M7 9v6M10 9v6M13 9v6M16 9v6"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
  star: '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
};

// ---------- State ----------
const fb = {};          // Firebase functions, loaded on boot
const state = {
  user: null,           // Firebase auth user
  profile: null,        // users/{uid} data
  profileUnsub: null,
  months: {},           // "YYYY-MM" -> { days }
  monthSubs: new Map(), // "YYYY-MM" -> unsubscribe
  selectedDate: (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })(),
  signingUp: false,
  recPlan: null,
  recList: [],
};
const goals = () => Object.assign(goalsFor(1800), state.profile?.goals || {});
const userPath = () => `users/${state.user.uid}`;
const monthPath = (month) => `${userPath()}/months/${month}`;

// ---------- Firebase boot ----------
async function loadFirebase() {
  const [app, auth, fs] = await Promise.all([
    import(FB + "firebase-app.js"), import(FB + "firebase-auth.js"), import(FB + "firebase-firestore.js"),
  ]);
  const fbApp = app.initializeApp(firebaseConfig);
  fb.auth = auth.getAuth(fbApp);
  let db;
  try {
    db = fs.initializeFirestore(fbApp, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  } catch {
    db = fs.getFirestore(fbApp);
  }
  Object.assign(fb, {
    app: fbApp, db,
    onAuthStateChanged: auth.onAuthStateChanged,
    reauth: (user, email, pw) => auth.reauthenticateWithCredential(user, auth.EmailAuthProvider.credential(email, pw)),
    verifyBeforeUpdateEmail: auth.verifyBeforeUpdateEmail,
    sendSignInLink: auth.sendSignInLinkToEmail,
    isSignInLink: auth.isSignInWithEmailLink,
    signInWithLink: auth.signInWithEmailLink,
    deleteUser: auth.deleteUser,
    listMonths: () => fs.getDocs(fs.collection(db, `${userPath()}/months`)),
    signIn: auth.signInWithEmailAndPassword,
    signUp: auth.createUserWithEmailAndPassword,
    sendReset: auth.sendPasswordResetEmail,
    signOut: auth.signOut,
    doc: (path) => fs.doc(db, path),
    getDoc: fs.getDoc, setDoc: fs.setDoc, deleteDoc: fs.deleteDoc, onSnapshot: fs.onSnapshot, deleteField: fs.deleteField,
    // Monthly summary docs (months/_s-YYYY-MM) carry "summaryOf" instead of "month", so month queries skip them.
    listSummaries: () => fs.getDocs(fs.query(fs.collection(db, `${userPath()}/months`), fs.where("summaryOf", ">=", "0000-00"))),
    monthsBetween: (from, to) => fs.getDocs(fs.query(fs.collection(db, `${userPath()}/months`), fs.where("month", ">=", from), fs.where("month", "<=", to))),
  });
}

// ---------- Writes: one at a time per document ----------
const writeChains = new Map();
function queueWrite(path, fn) {
  const prev = writeChains.get(path) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  writeChains.set(path, next);
  return next.catch((e) => {
    console.error(e);
    if (e?.code === "permission-denied") toast("You're not allowed to save this. Try signing out and in again.");
    else if (e?.code === "resource-exhausted") toast("The free database limit for today was reached. Try again tomorrow.");
    else toast("Couldn't save. Check your connection and try again.");
    throw e;
  });
}

function dayData(dateKey) {
  const d = state.months[monthOf(dateKey)]?.days?.[dateKey] || {};
  const out = {};
  for (const meal of MEALS) out[meal.id] = Array.isArray(d[meal.id]) ? d[meal.id] : [];
  for (const k of ["weight", "wAm", "wPm", "cy"]) if (d[k] !== undefined) out[k] = d[k];
  return out;
}

function writeDay(dateKey, day) {
  const month = monthOf(dateKey);
  const cached = state.months[month] || { days: {} };
  state.months[month] = { ...cached, days: { ...cached.days, [dateKey]: day } };
  renderAll();
  const path = monthPath(month);
  // merge: true deep-merges maps, so only this day is replaced inside the month document.
  return queueWrite(path, () => fb.setDoc(fb.doc(path), { month, days: { [dateKey]: day }, updatedAt: new Date().toISOString() }, { merge: true }));
}

// Saves part of the profile. Normally nested objects are deep-merged (like Firestore's merge). With
// { replace: true } each top-level field in the patch replaces the stored one entirely, so keys removed
// from it are really deleted (used for the period tracker's data).
function updateProfile(patch, { replace = false } = {}) {
  if (!state.profile) return Promise.resolve();
  const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
  const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = isObj(v) && isObj(o[k]) ? merge(o[k], v) : v; return o; };
  state.profile = replace ? { ...state.profile, ...patch } : merge(state.profile, patch);
  const path = userPath();
  return queueWrite(path, () => fb.setDoc(fb.doc(path), patch, replace ? { mergeFields: Object.keys(patch) } : { merge: true }));
}

// ---------- Subscriptions ----------
function showBanner(text) {
  const b = $("#banner");
  b.hidden = !text;
  b.textContent = text || "";
}

function subscribeProfile() {
  state.profileUnsub?.();
  const ref = fb.doc(userPath());
  state.profileUnsub = fb.onSnapshot(ref, async (snap) => {
    if (snap.exists()) {
      state.profile = snap.data();
      if ((state.profile.scheme || "purple") !== currentScheme()) applyScheme(state.profile.scheme || "purple");
      renderAll();
      if (!state.draftChecked) { state.draftChecked = true; setTimeout(restoreDraftAtStart, 0); }
      if (!snap.metadata.fromCache && !state.profileChecked) { state.profileChecked = true; afterProfileLoad(); }
      // New accounts get the app tutorial the first time they open the app.
      if (state.profile.tourDone === false && !state.tourTried) {
        state.tourTried = true;
        const uid = state.user.uid;
        // Waits until the home screen is showing (e.g. a restored unfinished screen has been closed).
        const tryStart = () => {
          if (state.user?.uid !== uid || state.profile?.tourDone !== false || tour.active) return;
          if ($("#appScreen").hidden || sheetOpen() || confirmOpen) { setTimeout(tryStart, 700); return; }
          startTour();
        };
        setTimeout(tryStart, 800);
      }
      return;
    }
    if (state.signingUp || snap.metadata.fromCache) return;
    // Signed in but no profile yet (e.g. created in the Firebase console): make a default one.
    const email = state.user.email || "";
    const profile = { username: email.split("@")[0] || "Me", email, goals: goalsFor(1800), recents: [], customFoods: [], tourDone: false, createdAt: new Date().toISOString() };
    try { await fb.setDoc(ref, profile); } catch (e) { console.error(e); }
  }, (e) => {
    console.error(e);
    showBanner("Couldn't load your profile. Check your connection, then reload the page.");
  });
}

function ensureMonthSubs() {
  if (!state.user) return;
  const start = weekStart(state.selectedDate);
  const end = new Date(start); end.setDate(start.getDate() + 6);
  const needed = new Set([monthOf(ymd(start)), monthOf(ymd(end)), monthOf(todayKey()), monthOf(shiftDay(ymd(state.selectedDate), -1))]);
  for (const [m, unsub] of state.monthSubs) if (!needed.has(m)) { unsub(); state.monthSubs.delete(m); }
  for (const m of needed) {
    if (state.monthSubs.has(m)) continue;
    const unsub = fb.onSnapshot(fb.doc(monthPath(m)), (snap) => {
      state.months[m] = { days: snap.exists() ? snap.data().days || {} : {}, fetchedAt: Date.now() };
      // Keep this month's summary in step. Skip snapshots that may be an incomplete offline copy.
      if (!snap.metadata.fromCache || snap.metadata.hasPendingWrites) saveSummary(m, state.months[m].days);
      renderAll(false);
    }, (e) => console.error(e));
    state.monthSubs.set(m, unsub);
  }
}

function stopSubscriptions() {
  endTour({ save: false });
  state.tourTried = false;
  state.profileUnsub?.(); state.profileUnsub = null;
  state.profileChecked = false;
  for (const unsub of state.monthSubs.values()) unsub();
  state.monthSubs.clear();
  state.months = {};
  state.profile = null;
}

// ---------- Monthly summaries ----------
// Year and All-time views read these small per-month totals instead of every logged entry,
// so they stay quick and light however many years of data there are.
const SUMMARY_V = 1;
const summaryPath = (m) => `${userPath()}/months/_s-${m}`;
const summaryKnown = new Map(); // month -> JSON of the summary last saved from this device
const fieldKey = (name) => String(name || "Unnamed").slice(0, 120).replace(/^__|__$/g, "_") || "Unnamed";
const round2 = (v) => Math.round(v * 100) / 100;

function summarizeMonth(month, days) {
  const s = { summaryOf: month, v: SUMMARY_V, days: 0, kcal: 0, sugar: 0, foods: {}, spend: {}, spendN: {}, sfoods: {}, unpriced: 0 };
  for (const d of Object.values(days || {})) {
    const entries = MEALS.flatMap((m) => (Array.isArray(d?.[m.id]) ? d[m.id] : []));
    if (!entries.length) continue;
    s.days++;
    const t = totalsOf(entries);
    s.kcal += t.kcal; s.sugar += t.sugar;
    for (const e of entries) {
      const k = fieldKey(e.name);
      s.foods[k] = (s.foods[k] || 0) + 1;
      if (hasPrice(e)) {
        const ty = spendType(e), p = num(e.price);
        s.spend[ty] = round2((s.spend[ty] || 0) + p);
        s.spendN[ty] = (s.spendN[ty] || 0) + 1;
        const f = s.sfoods[k] || [0, 0, ty];
        f[0] = round2(f[0] + p); f[1]++;
        s.sfoods[k] = f;
      } else s.unpriced++;
    }
  }
  s.kcal = Math.round(s.kcal); s.sugar = Math.round(s.sugar * 10) / 10;
  // Keep each month's lists short: the 30 most eaten and 20 biggest spends.
  s.foods = Object.fromEntries(Object.entries(s.foods).sort((a, b) => b[1] - a[1]).slice(0, 30));
  s.sfoods = Object.fromEntries(Object.entries(s.sfoods).sort((a, b) => b[1][0] - a[1][0]).slice(0, 20));
  return s;
}

function saveSummary(month, days) {
  if (!state.user) return Promise.resolve();
  const s = summarizeMonth(month, days);
  const json = JSON.stringify(s);
  if (summaryKnown.get(month) === json) return Promise.resolve();
  summaryKnown.set(month, json);
  const path = summaryPath(month);
  return queueWrite(path, () => fb.setDoc(fb.doc(path), s)).catch((e) => { summaryKnown.delete(month); console.error(e); });
}

// Builds every month's summary from the full log (once per account, and after restoring a backup).
let rebuilding = null;
function rebuildSummaries() {
  if (!rebuilding) {
    rebuilding = (async () => {
      const months = await allMonths();
      const out = [];
      for (const [m, doc] of months) { const sm = summarizeMonth(m, doc.days); out.push(sm); summaryKnown.delete(m); await saveSummary(m, doc.days); }
      await updateProfile({ summaryV: SUMMARY_V });
      return out;
    })().finally(() => { rebuilding = null; });
  }
  return rebuilding;
}

async function loadSummaries() {
  if (state.profile?.summaryV !== SUMMARY_V) return rebuildSummaries();
  const snap = await fb.listSummaries();
  return snap.docs.map((d) => d.data()).filter((x) => x && x.summaryOf).sort((a, b) => a.summaryOf.localeCompare(b.summaryOf));
}

// History: read every month document in a range with one query.
async function loadRange(startKey, endKey) {
  const snap = await fb.monthsBetween(monthOf(startKey), monthOf(endKey));
  const out = [];
  snap.docs.forEach((d) => {
    const days = d.data().days || {};
    for (const [date, day] of Object.entries(days)) if (date >= startKey && date <= endKey) out.push([date, day]);
  });
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

// ---------- Totals ----------
function totalsOf(entries) {
  const t = Object.fromEntries(NUTRI.map((k) => [k, 0]));
  for (const e of entries) for (const k of NUTRI) t[k] += num(e[k]) * (num(e.qty) || 1);
  return t;
}
const dayTotals = (dateKey) => totalsOf(MEALS.flatMap((m) => dayData(dateKey)[m.id]));

// ---------- Colour schemes ----------
const SCHEMES = [
  { id: "purple", name: "Purple", swatch: ["#4c1fd6", "#8b5cf6"], bar: "#4c1fd6" },
  { id: "pink", name: "Baby pink", swatch: ["#e0629a", "#f8b4cf"], bar: "#e0629a" },
  { id: "blue", name: "Baby blue", swatch: ["#3f8fdb", "#a5d3f6"], bar: "#3f8fdb" },
];
const currentScheme = () => document.documentElement.dataset.scheme || "purple";
// Applies a scheme to the page. Kept on this device too, so the app opens in the right colours before the profile loads.
function applyScheme(id) {
  const c = SCHEMES.find((x) => x.id === id) || SCHEMES[0];
  document.documentElement.dataset.scheme = c.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", c.bar);
  try { localStorage.setItem("gct-scheme", c.id); } catch {}
}

// ---------- Prices (typed in by the user; never filled in automatically) ----------
const SPEND_TYPES = [
  { id: "fast", name: "Fast food", color: "#d6457f" },
  { id: "hawker", name: "Hawker & kopitiam", color: "#12a150" },
  { id: "drinks", name: "Bubble tea & drinks", color: "#f59e0b" },
  { id: "cafe", name: "Café", color: "#9a5b34" },
  { id: "conv", name: "Convenience store", color: "#2563eb" },
  { id: "groc", name: "Groceries & packaged", color: "#7c3aed" },
  { id: "other", name: "Other", color: "#9a7586" },
];
const spendTypeName = (id) => (SPEND_TYPES.find((t) => t.id === id) || SPEND_TYPES[6]).name;
const FAST_RE = /mcdonald|kfc|subway|burger king|jollibee|texas chicken|mos burger|4fingers|pizza hut|domino|stuff'?d|potato corner|old chang kee|guzman|saladstop|popeyes|long john/i;
const DRINK_RE = /liho|koi|gong cha|chicha|mixue|bubble tea|tiger sugar|playmade|each a cup|r&b|heytea|chagee/i;
const CAFE_RE = /ya kun|toast box|starbucks|coffee bean|mr bean|kopitiam coffee/i;
const GROCERY_CATS = /fruit|vegetable|dairy|nuts|sauces|sweets|snacks/i;
// Best guess at the type of food for the spending breakdown; the user can change it per entry.
function spendType(e) {
  if (e.ptype && SPEND_TYPES.some((t) => t.id === e.ptype)) return e.ptype;
  const who = `${e.brand || ""} ${e.source || ""} ${e.name || ""}`;
  if (/7-eleven/i.test(who)) return "conv";
  if (DRINK_RE.test(who)) return "drinks";
  if (CAFE_RE.test(who)) return "cafe";
  if (FAST_RE.test(who)) return "fast";
  if (e.tier === "t" || e.barcode) return "groc";
  if (/SG FoodID|HPB/i.test(e.source || "")) return GROCERY_CATS.test(e.category || "") ? "groc" : "hawker";
  return "other";
}
const hasPrice = (e) => e.price !== null && e.price !== undefined && e.price !== "" && Number.isFinite(Number(e.price));
const money = (v) => "$" + (Math.abs(v) >= 10000 ? Math.round(v).toLocaleString("en-SG") : num(v).toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const spentOf = (entries) => entries.reduce((s, e) => s + (hasPrice(e) ? num(e.price) : 0), 0);
// Parses the price box: blank means "no price"; otherwise dollars rounded to cents.
function readPrice(v) {
  const t = String(v ?? "").replace(/[$,\s]/g, "");
  if (t === "") return null;
  const n = parseFloat(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}
const priceField = (id, val = "") => `<div class="field price-field"><label for="${id}">Price paid (optional)</label><div class="money-in"><span>$</span><input id="${id}" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" value="${esc(val ?? "")}"></div></div>`;

// ---------- Rendering ----------
// Weeks run Monday to Sunday.
function weekStart(d) { const s = new Date(d); s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); s.setHours(0, 0, 0, 0); return s; }

// A profile photo is only shown if it's a plain base64 image (nothing else can ride along in it).
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

function renderHeader() {
  const name = state.profile?.username || "";
  $("#profileInitial").textContent = name ? name.charAt(0).toUpperCase() : "·";
  const photo = state.profile?.photo;
  const btn = $("#profileBtn");
  btn.style.backgroundImage = photo && PHOTO_RE.test(photo) ? `url("${photo}")` : "";
  btn.classList.toggle("has-photo", !!btn.style.backgroundImage);
  const sel = ymd(state.selectedDate);
  $("#title").textContent = sel === todayKey()
    ? (name ? `Hi, ${name}` : "Food Log")
    : state.selectedDate.toLocaleDateString("en-SG", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  $("#todayPill").hidden = sel === todayKey();
  $("#cycleBtn").hidden = !!state.profile?.cycleHidden;
  applyCycleColors();
}

// ---------- Period tracker ----------
// Logged period start dates live in the profile (profile.cycle.starts). Everything else is worked out from them
// with the standard cycle model: ovulation about 14 days before the next period, a fertile window of the 5 days
// before ovulation plus ovulation day and the day after, and PMS in the last ~5 days. Predictions are estimates.
const CYCLE_DEFAULT = 28, PERIOD_DEFAULT = 5, CYCLE_MIN_GAP = 14;
const isYmdStr = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const dayDiff = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);

function cycleCfg() {
  const c = state.profile?.cycle || {};
  // Starts closer than 14 days to the one before can't be separate periods; keep the earlier one.
  const starts = [];
  for (const st of [...new Set((c.starts || []).filter(isYmdStr))].sort()) if (!starts.length || dayDiff(starts[starts.length - 1], st) >= CYCLE_MIN_GAP) starts.push(st);
  // Logged last days of bleeding: { start: end }, kept only when within 14 days of that start and before the next one.
  const ends = {};
  for (const [st, en] of Object.entries(c.ends || {})) {
    const i = starts.indexOf(st);
    if (i >= 0 && isYmdStr(en) && en >= st && dayDiff(st, en) <= 13 && (i === starts.length - 1 || en < starts[i + 1])) ends[st] = en;
  }
  const plens = starts.filter((st) => ends[st]).map((st) => dayDiff(st, ends[st]) + 1);
  const recentP = plens.slice(-6);
  const autoP = recentP.length ? Math.round(recentP.reduce((a, b) => a + b, 0) / recentP.length) : null;
  const manualP = num(c.period) >= 2 && num(c.period) <= 10 ? Math.round(num(c.period)) : null;
  const periodLen = Math.min(10, Math.max(2, autoP || manualP || PERIOD_DEFAULT));
  const lens = [];
  for (let i = 1; i < starts.length; i++) { const d = dayDiff(starts[i - 1], starts[i]); if (d >= 15 && d <= 60) lens.push(d); }
  const recent = lens.slice(-6);
  const auto = recent.length ? Math.round(recent.reduce((a, b) => a + b, 0) / recent.length) : null;
  const manual = num(c.cycle) >= 18 && num(c.cycle) <= 60 ? Math.round(num(c.cycle)) : null;
  return { starts, ends, periodLen, autoP, manualP, plens, lens, cycleLen: manual || auto || CYCLE_DEFAULT, auto, manual, cycles: lens.length };
}

// Where a date falls in the cycle, or null before the first logged period.
function cycleInfo(dateKey, cfg = cycleCfg()) {
  const before = cfg.starts.filter((s) => s <= dateKey);
  if (!before.length) return null;
  const L = cfg.cycleLen;
  const t = todayKey();
  const lastStart = cfg.starts[cfg.starts.length - 1];
  const overdueBy = dayDiff(shiftDay(lastStart, L), t); // > 0: the next period hasn't been logged yet and is late
  let start = before[before.length - 1];
  let day = dayDiff(start, dateKey) + 1;
  let rolled = false;
  if (start === lastStart && overdueBy > 0 && day > L) {
    if (dateKey <= t) {
      // Days past the expected start with no period logged yet: show them as late, not as a made-up new cycle.
      // The expected day itself is "due" (0 days late); lateness counts from the day after.
      return { day, L, phase: "late", start, predicted: false, lateBy: day - L - 1, phaseDay: day - L, phaseLen: overdueBy + 1, P: cfg.periodLen };
    }
    // Future days: predict as if the late period starts tomorrow.
    const base = shiftDay(t, 1), d = dayDiff(base, dateKey), k = Math.floor(d / L);
    start = shiftDay(base, k * L); day = d - k * L + 1; rolled = true;
  } else if (day > L) { const k = Math.floor((day - 1) / L); start = shiftDay(start, k * L); day -= k * L; rolled = true; }
  // A logged cycle with a logged end uses its real length; predicted cycles use the average.
  const P = Math.min(!rolled && cfg.ends[start] ? dayDiff(start, cfg.ends[start]) + 1 : cfg.periodLen, L - 10);
  const ov = Math.max(P + 3, L - 14);
  const fertile = [Math.max(P + 1, ov - 5), ov + 1];
  let phase, from, to;
  if (day <= P) { phase = "period"; from = 1; to = P; }
  else if (day === ov) { phase = "ovulation"; from = ov; to = ov; }
  else if (day >= fertile[0] && day <= fertile[1]) { phase = "fertile"; from = fertile[0]; to = fertile[1]; }
  else if (day < fertile[0]) { phase = "follicular"; from = P + 1; to = fertile[0] - 1; }
  else if (day > L - 5) { phase = "pms"; from = Math.max(fertile[1] + 1, L - 4); to = L; }
  else { phase = "luteal"; from = fertile[1] + 1; to = L - 5; }
  // A period day is only "logged" when it belongs to a start that was actually entered.
  const predicted = rolled || dateKey > todayKey();
  return { day, L, phase, start, ov, fertile, P, predicted, phaseDay: phase === "fertile" ? day - fertile[0] + 1 : day - from + 1, phaseLen: phase === "fertile" ? fertile[1] - fertile[0] + 1 : to - from + 1 };
}

// How early or late each logged period came, compared with the cycle length expected at that time
// (the average of the cycles before it, or the set/default length for the first).
function periodDeviations(cfg = cycleCfg()) {
  const out = {};
  const lens = [];
  for (let i = 1; i < cfg.starts.length; i++) {
    const len = dayDiff(cfg.starts[i - 1], cfg.starts[i]);
    if (len < 15 || len > 60) { out[cfg.starts[i]] = { len, gap: true }; continue; }
    const recent = lens.slice(-6);
    const expected = recent.length ? Math.round(recent.reduce((a, b) => a + b, 0) / recent.length) : (cfg.manual || CYCLE_DEFAULT);
    out[cfg.starts[i]] = { len, expected, dev: len - expected };
    lens.push(len);
  }
  return out;
}
const timingText = (dev) => (Math.abs(dev) <= 2 ? "on time" : `${Math.abs(dev)} days ${dev < 0 ? "early" : "late"}`);
const LATE_REASONS = ["Stress or a big change (exams, work, emotional events)", "Illness, even a bad cold or fever", "Travel, jet lag or changes in sleep", "Big changes in weight or eating; eating much less than usual can delay or stop periods", "Hard training or a sudden jump in exercise", "Starting, stopping or changing hormonal birth control or other medicines", "Hormone conditions such as PCOS or thyroid problems", "Pregnancy, if there's any chance of it: a home test is reliable from the first day of a missed period"];
const EARLY_REASONS = ["Stress or a busy, tiring stretch", "Illness", "Changes in sleep, travel or time zones", "Big changes in weight, eating or exercise", "Starting, stopping or changing hormonal birth control (including the morning-after pill)", "Spotting or mid-cycle bleeding mistaken for a period", "Natural variation: cycles often shift by a few days"];
const REASON_NOTE = "A few days early or late is normal. See a doctor if periods are often more than a week off, stop for 3 months, come less than 21 days apart, or come with very heavy bleeding or pain.";
const reasonsBox = (late, open = false) => `<details class="cy-reasons"${open ? " open" : ""}><summary>Possible reasons it came ${late ? "late" : "early"}</summary><ul>${(late ? LATE_REASONS : EARLY_REASONS).map((r) => `<li>${esc(r)}</li>`).join("")}</ul><p>${esc(REASON_NOTE)}</p></details>`;

// General information about each phase. It varies a lot from person to person.
const PHASES = {
  late: {
    name: "Period late", icon: "⏳", cls: "ph-late",
    about: "The next period was expected by now but hasn't been logged. The calendar will re-plan as soon as you log it.",
    symptoms: ["PMS-type symptoms can carry on: bloating, tender breasts, cravings, mood changes"],
    energy: "Varies.",
    mood: "Waiting can be stressful, and stress itself can delay a period further.",
    appetite: "May stay higher, like the days before a period.",
    weight: "Water weight may stay up until the period starts.",
    tips: ["If you have any chance of being pregnant, a home test is reliable from the first day of a missed period", "Log the day it starts so predictions stay accurate"],
  },
  period: {
    name: "Period", icon: "🩸", cls: "ph-period",
    about: "The lining of the uterus sheds. Oestrogen and progesterone are at their lowest.",
    symptoms: ["Cramps in the lower belly", "Lower back ache", "Tiredness, especially days 1–2", "Bloating", "Headaches", "Tender breasts (easing)"],
    energy: "Usually lowest on the first days, picking up towards the end.",
    mood: "Can feel low or flat at first; often improves as bleeding eases.",
    appetite: "Often close to normal. You lose some iron with the blood.",
    weight: "Water weight from before the period starts to drop.",
    tips: ["Iron-rich foods help: lean red meat, eggs, tofu, spinach, beans", "Warmth (heat pack) and gentle movement can ease cramps", "Drink enough water"],
  },
  follicular: {
    name: "Follicular phase", icon: "🌱", cls: "ph-follicular",
    about: "After the period, oestrogen rises as the body gets an egg ready.",
    symptoms: ["More energy day by day", "Clearer skin for many", "Fewer cravings"],
    energy: "Rising: a good time for harder workouts.",
    mood: "Often brighter, more motivated and social.",
    appetite: "Often lower than average, so sticking to a calorie goal can feel easier.",
    weight: "Usually your most stable, 'true' weight on the scale.",
    tips: ["Good days to try new or tougher exercise", "Protein with each meal supports training"],
  },
  fertile: {
    name: "Fertile window", icon: "💚", cls: "ph-fertile",
    about: "The days around ovulation when pregnancy is most likely.",
    symptoms: ["Clear, stretchy discharge", "Higher sex drive", "Mild bloating for some"],
    energy: "High: often near your peak.",
    mood: "Usually confident and upbeat.",
    appetite: "Often at its lowest of the cycle.",
    weight: "Usually steady.",
    tips: ["Predicted dates are estimates; don't rely on them as contraception"],
  },
  ovulation: {
    name: "Ovulation (predicted)", icon: "🥚", cls: "ph-ovulation",
    about: "An egg is released. Oestrogen peaks, then progesterone starts to rise.",
    symptoms: ["Possible one-sided twinge in the lower belly (lasts minutes to hours)", "Clear, stretchy discharge", "Slight rise in body temperature afterwards"],
    energy: "Peak energy and strength for many.",
    mood: "Often at its most confident and social.",
    appetite: "Often lowest around today.",
    weight: "Steady; a small bump from water is possible.",
    tips: ["This date is a prediction from your past cycles, not a confirmed ovulation"],
  },
  luteal: {
    name: "Luteal phase", icon: "🌙", cls: "ph-luteal",
    about: "After ovulation, progesterone rises. Body temperature stays slightly higher.",
    symptoms: ["Feeling calmer but sleepier", "Slightly warmer body temperature", "Bigger appetite"],
    energy: "Steady to lower; recovery may take longer.",
    mood: "Calmer for many; some feel more sensitive.",
    appetite: "Often hungrier. The body burns a little more (commonly estimated at about 100–300 kcal a day).",
    weight: "May start creeping up from water retention.",
    tips: ["Fibre and protein help you stay full", "Plan satisfying snacks so hunger doesn't take over"],
  },
  pms: {
    name: "PMS days (late luteal)", icon: "⚡", cls: "ph-pms",
    about: "Hormones drop before the next period, which can bring premenstrual symptoms.",
    symptoms: ["Bloating", "Tender breasts", "Mood swings or irritability", "Cravings (sweet or salty)", "Acne breakouts", "Tiredness or poor sleep", "Headaches"],
    energy: "Often lower.",
    mood: "Can be more up-and-down or anxious.",
    appetite: "Cravings are common; you may be hungrier.",
    weight: "Often 0.5–2 kg higher on the scale from water. It's temporary, not fat gain.",
    tips: ["Less salt and more water can ease bloating", "Gentle exercise and sleep help mood", "Compare weight with the same phase last month rather than with last week"],
  },
};

const cycleIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M12 12.2c1.6 2 2.6 3.4 2.6 4.6a2.6 2.6 0 0 1-5.2 0c0-1.2 1-2.6 2.6-4.6z" fill="#e5484d" stroke="#e5484d" stroke-width="1"/></svg>';

const cyc = { y: 0, m: 0, sel: null, logs: {} };

// Daily log, stored on the day in the month document as day.cy = { f: flow, s: [symptoms], m: [moods] }.
const CY_FLOW = [["spotting", "Spotting"], ["light", "Light"], ["medium", "Medium"], ["heavy", "Heavy"]];
const CY_SYMPTOMS = [["cramps", "Cramps"], ["headache", "Headache"], ["bloating", "Bloating"], ["breasts", "Tender breasts"], ["back", "Back pain"], ["acne", "Acne"],
  ["tired", "Tiredness"], ["cravings", "Cravings"], ["nausea", "Nausea"], ["sleep", "Poor sleep"]];
const CY_MOODS = [["happy", "Happy"], ["calm", "Calm"], ["sensitive", "Sensitive"], ["irritable", "Irritable"], ["anxious", "Anxious"], ["sad", "Sad"], ["swings", "Mood swings"]];
const cyLog = (k) => cyc.logs[k] || state.months[monthOf(k)]?.days?.[k]?.cy || null;
const hasLog = (l) => !!(l && (l.f || (l.s || []).length || (l.m || []).length));

async function loadCycleLogs(first, last) {
  try {
    const days = await loadRange(ymd(first), ymd(last));
    for (const [k, d] of days) if (d.cy) cyc.logs[k] = d.cy;
  } catch { /* offline and not cached: the calendar still works without the marks */ }
}

// Saves only the cy field of that day, so food and weight logged that day are never touched.
function saveCycleLog(k, log) {
  const clean = { f: log.f || null, s: [...new Set(log.s || [])], m: [...new Set(log.m || [])] };
  cyc.logs[k] = clean;
  const month = monthOf(k);
  const cached = state.months[month];
  if (cached?.days?.[k]) cached.days[k] = { ...cached.days[k], cy: clean };
  const path = monthPath(month);
  return queueWrite(path, () => fb.setDoc(fb.doc(path), { month, days: { [k]: { cy: clean } }, updatedAt: new Date().toISOString() }, { merge: true }));
}

// Period reminders (Profile -> Period tracker), sent by the hourly job in scripts/notify (decideCycle).
function cycleNotifySettings() {
  const c = state.profile?.cycleNotify || {};
  const days = (a, ok, def) => (Array.isArray(a) ? a.map(Number).filter((v) => ok.includes(v)) : def);
  return { enabled: !!c.enabled, start: days(c.start, [3, 2, 1, 0], [3, 2, 1, 0]), end: days(c.end, [1, 0], [1, 0]), hour: Number.isFinite(Number(c.hour)) && c.hour !== null ? Number(c.hour) : 9 };
}

// Phase colours (Profile -> Period tracker). Stored as names in profile.cycleColors.
const CY_COLORS = [["red", "Red", "#e5484d"], ["orange", "Orange", "#f97316"], ["yellow", "Yellow", "#eab308"], ["green", "Green", "#22c55e"], ["teal", "Teal", "#0d9488"],
  ["blue", "Blue", "#3b82f6"], ["indigo", "Indigo", "#6366f1"], ["violet", "Violet", "#8b5cf6"], ["pink", "Pink", "#ec4899"], ["grey", "Grey", "#8b8fa8"]];
const CY_DEFAULTS = { period: "red", follicular: "grey", fertile: "teal", ovulation: "teal", luteal: "violet", pms: "orange" };
const CY_PHASE_KEYS = ["period", "follicular", "fertile", "ovulation", "luteal", "pms"];
const cycleColors = () => ({ ...CY_DEFAULTS, ...Object.fromEntries(Object.entries(state.profile?.cycleColors || {}).filter(([k, v]) => k in CY_DEFAULTS && CY_COLORS.some(([c]) => c === v))) });
function applyCycleColors() {
  const root = document.documentElement.style;
  for (const [phase, name] of Object.entries(cycleColors())) {
    const hex = (CY_COLORS.find(([c]) => c === name) || CY_COLORS[0])[2];
    root.setProperty(`--c-${phase}`, hex);
    // Text on a solid fill: dark on light colours (yellow), white otherwise.
    root.setProperty(`--c-${phase}-ink`, name === "yellow" ? "#3b2f00" : "#fff");
  }
}

function cycleHeadline(cfg) {
  const t = todayKey();
  const i = cycleInfo(t, cfg);
  if (!i) return { html: `<p class="cy-empty">Log the first day of your last period to see your cycle, predictions and what to expect each day.</p>` };
  const ph = PHASES[i.phase];
  const next = shiftDay(i.start, i.L);
  const last = cfg.starts[cfg.starts.length - 1];
  const late = dayDiff(shiftDay(last, i.L), t);
  if (late > 0) return { html: `
    <div class="cy-today ph-late">
      <div class="cy-day">Day <b>${i.day}</b><small>expected ~${i.L}</small></div>
      <div class="cy-txt"><b>⏳ Period ${late} day${late === 1 ? "" : "s"} late</b><span>Expected ${esc(prettyDate(shiftDay(last, i.L), { weekday: "short", day: "numeric", month: "short" }))}. Log it when it starts and the calendar will adjust.</span></div>
    </div>
    ${late >= 3 ? reasonsBox(true) : `<p class="cy-next">A day or two late is common.</p>`}` };
  const nextTxt = late > 0
    ? `Your period was expected ${late === 1 ? "yesterday" : `${late} days ago`}. Log it when it starts.`
    : (() => { const n = dayDiff(t, next); return `Next period expected <b>${esc(prettyDate(next, { weekday: "short", day: "numeric", month: "short" }))}</b>${n === 0 ? " (today)" : n === 1 ? " (tomorrow)" : ` (in ${n} days)`}`; })();
  return { html: `
    <div class="cy-today ${ph.cls}">
      <div class="cy-day">Day <b>${i.day}</b><small>of ~${i.L}</small></div>
      <div class="cy-txt"><b>${ph.icon} ${esc(ph.name)}</b><span>${i.phaseLen > 1 ? `Day ${i.phaseDay} of ${i.phaseLen}` : "Today"}${late > 0 ? " · predicted" : ""}</span></div>
    </div>
    <p class="cy-next">${nextTxt}</p>` };
}

function renderCycleMonth() {
  const grid = $("#cyGrid");
  if (!grid) return;
  const cfg = cycleCfg();
  const { y, m } = cyc;
  const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
  $("#cyLabel").textContent = first.toLocaleDateString("en-SG", { month: "long", year: "numeric" });
  const lead = (first.getDay() + 6) % 7;
  const today = todayKey();
  const starts = new Set(cfg.starts);
  let html = "";
  for (let i = 0; i < lead; i++) html += "<span></span>";
  for (let n = 1; n <= last.getDate(); n++) {
    const k = ymd(new Date(y, m, n));
    const info = cycleInfo(k, cfg);
    const ph = info ? PHASES[info.phase] : null;
    const cls = ["cy-cell", ph ? ph.cls : "", info?.predicted ? "pred" : "", k === today ? "today" : "", k === cyc.sel ? "sel" : "", starts.has(k) ? "start" : ""].filter(Boolean).join(" ");
    html += `<button class="${cls}" data-cy="${k}" aria-label="${esc(prettyDate(k, { weekday: "long", day: "numeric", month: "long" }))}${info ? `, cycle day ${info.day}, ${ph.name}` : ""}"><b>${n}</b>${info ? `<small>${info.phase === "late" ? (info.lateBy ? `+${info.lateBy}` : "due") : info.day}</small>` : ""}${(() => { const l = cyLog(k); return hasLog(l) ? `<i class="cy-mark${l.f ? ` flow-${esc(l.f)}` : ""}" aria-hidden="true"></i>` : ""; })()}${cfg.ends[cfg.starts.filter((st) => st <= k).pop()] === k ? '<i class="cy-endmark" aria-hidden="true"></i>' : ""}</button>`;
  }
  grid.innerHTML = html;
  renderCycleDay();
  // Fetch the month's logs once, then redraw with their marks.
  const key = `${y}-${m}`;
  if (!cyc.loaded?.has(key)) {
    (cyc.loaded ||= new Set()).add(key);
    loadCycleLogs(first, last).then(() => { if (cyc.y === y && cyc.m === m && $("#cyGrid")) renderCycleMonth(); });
  }
}

function renderCycleDay() {
  const box = $("#cyDay");
  if (!box) return;
  const cfg = cycleCfg();
  const k = cyc.sel || todayKey();
  const info = cycleInfo(k, cfg);
  const isStart = cfg.starts.includes(k);
  const owner = cfg.starts.filter((st) => st <= k).pop();
  const isEnd = owner && cfg.ends[owner] === k;
  const canEnd = owner && !isStart && k <= todayKey() && dayDiff(owner, k) <= 13 && !isEnd;
  const title = esc(prettyDate(k, { weekday: "long", day: "numeric", month: "long" }));
  // The selected day's own buttons sit in a bar right under the calendar, worded for that exact day.
  const btns = [];
  // A day inside an already-logged period can't be a new start, so it only offers the end options.
  const ownerEnd = owner ? (cfg.ends[owner] || shiftDay(owner, cfg.periodLen - 1)) : null;
  const inPeriod = owner && !isStart && k <= ownerEnd;
  // Nor can a day within 14 days of another logged period start.
  const nextStart = cfg.starts.find((st) => st > k);
  const tooClose = !isStart && ((owner && dayDiff(owner, k) < CYCLE_MIN_GAP) || (nextStart && dayDiff(k, nextStart) < CYCLE_MIN_GAP));
  let closeNote = "";
  if (isStart) btns.push(`<button class="secondary danger" data-cyact="remove">Remove period start</button>`);
  else if (k <= todayKey() && !inPeriod && !tooClose) btns.push(`<button class="secondary" data-cyact="start">🩸 Period started this day</button>`);
  else if (k <= todayKey() && tooClose && !inPeriod) {
    const near = owner && dayDiff(owner, k) < CYCLE_MIN_GAP ? owner : nextStart;
    closeNote = `<p class="cy-sel-note">Can't be a new period: it's within 2 weeks of the one that started ${esc(prettyDate(near, { day: "numeric", month: "short" }))}. If that date was wrong, select it and remove it first.</p>`;
  }
  if (isEnd) btns.push(`<button class="secondary danger" data-cyact="unend">Remove period end</button>`);
  else if (canEnd) btns.push(`<button class="secondary" data-cyact="end">Period ended this day</button>`);
  const bar = $("#cySelBar");
  if (bar) bar.innerHTML = `<div class="cy-selbar"><div class="cy-sel-title">Selected: <b>${esc(prettyDate(k, { weekday: "short", day: "numeric", month: "short", year: k.slice(0, 4) === todayKey().slice(0, 4) ? undefined : "numeric" }))}</b>${k === todayKey() ? " (today)" : ""}</div>
    ${btns.length ? `<div class="cy-sel-btns">${btns.join("")}</div>` : ""}${closeNote}${!btns.length && !closeNote ? `<p class="cy-sel-note">${k > todayKey() ? "This day is in the future, so there's nothing to log yet." : "Nothing to log for this day."}</p>` : ""}</div>`;
  const actions = "";
  const log = cyLog(k) || {};
  const chip = (group, id, label, on) => `<button class="cy-chip${on ? " on" : ""}" data-cylog="${group}:${id}" aria-pressed="${on}">${esc(label)}</button>`;
  const editor = k > todayKey() ? "" : `<div class="cy-log">
      <div class="section-label">Your log for this day</div>
      <div class="cy-log-row"><b>Flow</b><div>${CY_FLOW.map(([id, l]) => chip("f", id, l, log.f === id)).join("")}</div></div>
      <div class="cy-log-row"><b>Symptoms</b><div>${CY_SYMPTOMS.map(([id, l]) => chip("s", id, l, (log.s || []).includes(id))).join("")}</div></div>
      <div class="cy-log-row"><b>Mood</b><div>${CY_MOODS.map(([id, l]) => chip("m", id, l, (log.m || []).includes(id))).join("")}</div></div>
    </div>`;
  if (!info) { box.innerHTML = `<div class="cy-detail"><h4>${title}</h4><p class="muted" style="text-align:left">No cycle info for this day: it's before your first logged period.</p>${actions}${editor}</div>`; return; }
  const ph = PHASES[info.phase];
  const list = (a) => `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const dv = isStart ? periodDeviations(cfg)[k] : null;
  const timing = !dv || dv.gap ? (dv?.gap ? `<p class="cy-timing">${dv.len} days since the period before, which is unusually ${dv.len < 15 ? "short" : "long"}; it isn't counted in your average. If you missed logging a period, add it.</p>` : "")
    : `<p class="cy-timing"><b>This period came ${timingText(dv.dev)}</b>: a ${dv.len}-day cycle vs ~${dv.expected} expected.</p>${Math.abs(dv.dev) >= 3 ? reasonsBox(dv.dev > 0) : ""}`;
  // How long this period lasted, once its last day is logged.
  const plen = isStart && cfg.ends[k] ? dayDiff(k, cfg.ends[k]) + 1 : null;
  const others = plen ? cfg.starts.filter((st) => st !== k && cfg.ends[st]).map((st) => dayDiff(st, cfg.ends[st]) + 1) : [];
  const usual = others.length ? Math.round(others.reduce((a, b) => a + b, 0) / others.length) : (cfg.manualP || PERIOD_DEFAULT);
  const plenNote = plen ? `<p class="cy-timing"><b>Bleeding lasted ${plen} day${plen === 1 ? "" : "s"}</b>${Math.abs(plen - usual) >= 2 ? `, ${plen < usual ? "shorter" : "longer"} than your usual ~${usual}.` : "."}</p>${Math.abs(plen - usual) >= 2 ? lengthReasons(plen < usual) : ""}` : "";
  box.innerHTML = `<div class="cy-detail ${ph.cls}">
    <h4>${title}</h4>
    <div class="cy-badge"><span>${ph.icon} ${esc(ph.name)}</span><span>${info.phase === "late" ? `Cycle day ${info.day} · ${info.lateBy ? `${info.lateBy} day${info.lateBy === 1 ? "" : "s"} past the expected start` : "the day the period was expected"}` : `Cycle day ${info.day} of ~${info.L}${info.phaseLen > 1 ? ` · ${info.phase === "period" ? "period" : "phase"} day ${info.phaseDay} of ${info.phaseLen}` : ""}${info.predicted ? " · predicted" : ""}`}</span></div>
    ${timing}${plenNote}
    <p>${esc(ph.about)}</p>
    ${info.phase === "late" && info.lateBy >= 3 ? reasonsBox(true) : ""}
    <div class="section-label">Common symptoms</div>${list(ph.symptoms)}
    <div class="cy-effects">
      <div><b>Energy</b><span>${esc(ph.energy)}</span></div>
      <div><b>Mood</b><span>${esc(ph.mood)}</span></div>
      <div><b>Appetite</b><span>${esc(ph.appetite)}</span></div>
      <div><b>Weight</b><span>${esc(ph.weight)}</span></div>
    </div>
    <div class="section-label">Tips</div>${list(ph.tips)}
    ${actions}
    ${editor}
  </div>`;
}

const lengthReasons = (short) => `<details class="cy-reasons"><summary>Why a period can be ${short ? "shorter" : "longer"}</summary><ul>${(short
  ? ["Stress, illness or poor sleep", "Big changes in weight, eating or exercise", "Hormonal birth control (often makes periods lighter and shorter)", "Natural variation from cycle to cycle"]
  : ["Stress or illness", "Starting or stopping hormonal birth control, or a copper IUD", "Hormone changes such as PCOS or thyroid problems", "Fibroids or polyps (more common later in life)", "Natural variation from cycle to cycle"]).map((r) => `<li>${esc(r)}</li>`).join("")}</ul><p>See a doctor if bleeding lasts more than 7 days, soaks a pad or tampon every hour or two, or is much heavier than usual.</p></details>`;

// Wipes all period tracker data: profile.cycle, period reminders, and every day's flow/symptom/mood log.
// Food, weight, colours and the tracker's on/off setting are kept.
async function resetCycleData() {
  await updateProfile({ cycle: {}, cycleNotify: { enabled: false } }, { replace: true });
  const months = await allMonths();
  for (const [month, doc] of months) {
    const dates = Object.entries(doc.days || {}).filter(([, d]) => d && d.cy !== undefined).map(([k]) => k);
    if (!dates.length) continue;
    const path = monthPath(month);
    const patch = { days: Object.fromEntries(dates.map((k) => [k, { cy: fb.deleteField() }])) };
    await queueWrite(path, () => fb.setDoc(fb.doc(path), patch, { merge: true }));
    const cached = state.months[month];
    if (cached?.days) for (const k of dates) if (cached.days[k]) { const { cy, ...rest } = cached.days[k]; cached.days[k] = rest; }
  }
  cyc.logs = {}; cyc.loaded = new Set();
}

async function saveCycle(patch) {
  const cfg = cycleCfg();
  const cur = state.profile?.cycle || {};
  // Always save the cleaned-up starts/ends, replacing what was stored.
  const next = { ...cur, starts: cfg.starts, ends: cfg.ends, ...patch };
  await updateProfile({ cycle: next }, { replace: true });
}

function addPeriodStart(k) {
  const cfg = cycleCfg();
  if (cfg.starts.includes(k)) { toast("Already logged"); return; }
  if (k > todayKey()) { toast("That date is in the future"); return; }
  // A new period must be at least 14 days from the logged periods before and after it.
  const prev = cfg.starts.filter((s) => s < k).pop();
  const next = cfg.starts.find((s) => s > k);
  if (prev && dayDiff(prev, k) < CYCLE_MIN_GAP) { toast(`Too close to the period that started ${prettyDate(prev)} (${dayDiff(prev, k)} days). If that date was wrong, remove it first.`); return; }
  if (next && dayDiff(k, next) < CYCLE_MIN_GAP) { toast(`Too close to the period that started ${prettyDate(next)} (${dayDiff(k, next)} days). If that date was wrong, remove it first.`); return; }
  saveCycle({ starts: [...cfg.starts, k].sort().slice(-60) }).then(() => { toast("Period start saved"); renderCycleView(); }).catch(() => {});
}
function removePeriodStart(k) {
  const cfg = cycleCfg();
  const ends = { ...cfg.ends }; delete ends[k];
  saveCycle({ starts: cfg.starts.filter((s) => s !== k), ends }).then(() => { toast("Removed"); renderCycleView(); }).catch(() => {});
}
// Marks the last day of bleeding for the period it belongs to.
function setPeriodEnd(k) {
  const cfg = cycleCfg();
  const owner = cfg.starts.filter((st) => st <= k).pop();
  if (!owner) { toast("Log when the period started first"); return; }
  if (k > todayKey()) { toast("That date is in the future"); return; }
  if (dayDiff(owner, k) > 13) { toast(`That's more than 2 weeks after the period that started ${prettyDate(owner)}. Log a new start instead?`); return; }
  const next = cfg.starts.find((s) => s > owner);
  if (next && k >= next) { toast("That's on or after the next period's start"); return; }
  saveCycle({ ends: { ...cfg.ends, [owner]: k } }).then(() => { toast(`Period end saved: ${dayDiff(owner, k) + 1} day${dayDiff(owner, k) ? "s" : ""}`); renderCycleView(); }).catch(() => {});
}
function removePeriodEnd(k) {
  const cfg = cycleCfg();
  const owner = cfg.starts.filter((st) => st <= k).pop();
  const ends = { ...cfg.ends }; delete ends[owner];
  saveCycle({ ends }).then(() => { toast("End date removed"); renderCycleView(); }).catch(() => {});
}

function renderCycleView() {
  const cfg = cycleCfg();
  const head = $("#cyHead");
  if (!head) return;
  head.innerHTML = cycleHeadline(cfg).html;
  const t = todayKey();
  // During a logged period (no end yet, within 2 weeks of its start) the main button logs its end.
  const last = cfg.starts[cfg.starts.length - 1];
  const ongoing = last && !cfg.ends[last] && last <= t && dayDiff(last, t) <= 13;
  const endedToday = last && cfg.ends[last] === t;
  $("#cyQuick").innerHTML = ongoing
    ? `<p class="cy-ongoing">🩸 Period day ${dayDiff(last, t) + 1} (started ${esc(prettyDate(last, { weekday: "short", day: "numeric", month: "short" }))})</p>
       <button class="primary" data-cyact="end-today">My period ended today</button>
       <p class="note" style="text-align:center;margin-top:6px">Started a new one instead? Use the date box below.</p>`
    : endedToday ? `<p class="note" style="text-align:center">Period end logged for today.</p>`
    : cfg.starts.includes(t) ? `<p class="note" style="text-align:center">Period start logged for today.</p>`
    : `<button class="primary" data-cyact="today">🩸 My period started today</button>`;
  $("#cySettings").innerHTML = `
    <div class="form">
      <div class="field"><label for="cyPeriod">Period length (days)</label><input id="cyPeriod" type="number" inputmode="numeric" min="2" max="10" placeholder="${cfg.autoP || PERIOD_DEFAULT}" value="${cfg.autoP ? "" : cfg.manualP || ""}"${cfg.autoP ? " disabled" : ""}></div>
      <div class="field"><label for="cyLen">Cycle length (days)</label><input id="cyLen" type="number" inputmode="numeric" min="18" max="60" placeholder="${cfg.auto || CYCLE_DEFAULT}" value="${cfg.manual || ""}"></div>
    </div>
    ${cfg.lens.length || cfg.plens.length ? `<div class="cy-hist">
      ${cfg.lens.length ? `<div><b>${cfg.auto} days</b><span>average cycle${cfg.lens.length > 1 ? ` · ${Math.min(...cfg.lens.slice(-6))}–${Math.max(...cfg.lens.slice(-6))} days` : ""}</span></div>` : ""}
      ${cfg.plens.length ? `<div><b>${cfg.autoP} days</b><span>average period${cfg.plens.length > 1 ? ` · ${Math.min(...cfg.plens.slice(-6))}–${Math.max(...cfg.plens.slice(-6))} days` : ""}</span></div>` : ""}
    </div>` : ""}
    <p class="note">${cfg.autoP ? `Period length is the average of the ${cfg.plens.length} period${cfg.plens.length === 1 ? "" : "s"} you've logged an end for. ` : "Log the last day of your periods and the app learns your own period length; until then it uses the number above (5 days by default). "}${cfg.auto ? `Your average from ${cfg.cycles} logged cycle${cfg.cycles === 1 ? "" : "s"} is <b>${cfg.auto} days</b>; it updates as you log more periods.` : "Log two or more periods and the app works out your own average cycle length. Until then it uses 28 days."} Leave cycle length empty to use the ${cfg.auto ? "average" : "default"}.</p>
    <button class="secondary" data-cyact="save-settings">Save lengths</button>
    ${cfg.starts.length ? `<div class="section-label">Logged periods</div><ul class="top-foods">${(() => { const dvs = periodDeviations(cfg); return cfg.starts.slice().reverse().slice(0, 12).map((s) => {
      const dv = dvs[s];
      const tag = !dv ? "first logged" : dv.gap ? `${dv.len}-day gap` : `${dv.len}-day cycle · <span class="${Math.abs(dv.dev) <= 2 ? "on-time" : "off-time"}">${timingText(dv.dev)}</span>`;
      const pl = cfg.ends[s] ? ` · bled ${dayDiff(s, cfg.ends[s]) + 1}d` : "";
      return `<li><span>${esc(prettyDate(s, { weekday: "short", day: "numeric", month: "short", year: "numeric" }))}</span><span>${tag}${pl}</span></li>`;
    }).join(""); })()}</ul>` : ""}`;
  renderCycleMonth();
}

// ---------- Calendar (month view, opened from the calendar button) ----------
const cal = { y: 0, m: 0 };
const calMin = () => { const d = today0(); d.setFullYear(d.getFullYear() - HISTORY_YEARS); return d; };
const calMax = () => { const d = today0(); d.setFullYear(d.getFullYear() + 1); return d; };
function goToDate(d) {
  state.selectedDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  renderAll();
}
// Reads a typed date: DD/MM/YYYY, DD/MM/YY or DD/MM (this year); also 8 or 4 digits with no separators.
function parseTypedDate(text) {
  const t = String(text || "").trim();
  let m = t.match(/^(\d{1,2})[\/\-. ](\d{1,2})(?:[\/\-. ](\d{2}|\d{4}))?$/);
  if (!m) { const dg = t.replace(/\D/g, ""); if (dg.length === 8) m = [0, dg.slice(0, 2), dg.slice(2, 4), dg.slice(4)]; else if (dg.length === 4) m = [0, dg.slice(0, 2), dg.slice(2, 4)]; }
  if (!m) return null;
  const day = +m[1], mon = +m[2];
  let y = m[3] ? +m[3] : new Date().getFullYear();
  if (y < 100) y += 2000;
  const d = new Date(y, mon - 1, day);
  return d.getDate() === day && d.getMonth() === mon - 1 ? d : null;
}

async function renderCalendarMonth() {
  const box = $("#calGrid");
  if (!box) return;
  const { y, m } = cal;
  const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
  $("#calLabel").textContent = first.toLocaleDateString("en-SG", { month: "long", year: "numeric" });
  $("#calPrev").disabled = new Date(y, m, 0) < calMin();
  $("#calNext").disabled = new Date(y, m + 1, 1) > calMax();
  const lead = (first.getDay() + 6) % 7; // weeks start on Monday
  const sel = ymd(state.selectedDate), today = todayKey();
  const paint = (days) => {
    const byDate = Object.fromEntries(days);
    let cells = "";
    for (let i = 0; i < lead; i++) cells += "<span></span>";
    for (let n = 1; n <= last.getDate(); n++) {
      const d = new Date(y, m, n), k = ymd(d);
      const day = byDate[k] || {};
      const meals = ["breakfast", "lunch", "dinner"];
      const has = MEALS.some((ml) => (day[ml.id] || []).length);
      const out = d < calMin() || d > calMax();
      cells += `<button class="cal-day${k === sel ? " sel" : ""}${k === today ? " today" : ""}${k > today ? " future" : ""}" data-cal="${k}"${out ? " disabled" : ""} aria-label="${esc(prettyDate(k, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}"><b>${n}</b>${has ? `<span class="dots">${meals.map((id) => `<i class="${(day[id] || []).length ? "on" : ""}"></i>`).join("")}</span>` : ""}</button>`;
    }
    box.innerHTML = cells;
  };
  paint([]);
  try {
    const days = await loadRange(ymd(first), ymd(last));
    if (cal.y === y && cal.m === m && $("#calGrid")) paint(days);
  } catch { /* offline and not cached: dates still work, just without dots */ }
}

function renderWeek() {
  const start = weekStart(state.selectedDate);
  const sel = ymd(state.selectedDate), today = todayKey();
  const dows = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  let html = "";
  for (let i = 0; i < 7; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const key = ymd(d);
    const day = dayData(key);
    const has = MEALS.some((m) => day[m.id].length);
    html += `<button class="day${key === sel ? " sel" : ""}${key === today ? " today" : ""}" data-date="${key}" aria-label="${d.toLocaleDateString("en-SG", { weekday: "long", day: "numeric", month: "long" })}"${key === sel ? ' aria-current="date"' : ""}>
      <span class="dow">${dows[d.getDay()]}</span><span class="dnum">${d.getDate()}</span>${has ? `<span class="dots" title="Breakfast, lunch, dinner">${["breakfast", "lunch", "dinner"].map((id) => `<i class="${day[id].length ? "on" : ""}"></i>`).join("")}</span>` : ""}</button>`;
  }
  $("#days").innerHTML = html;
}

function renderSpentLine() {
  const entries = MEALS.flatMap((m) => dayData(ymd(state.selectedDate))[m.id]);
  const el = $("#spentLine");
  el.hidden = !entries.some(hasPrice);
  el.innerHTML = el.hidden ? "" : `<b>${money(spentOf(entries))}</b> spent ${ymd(state.selectedDate) === todayKey() ? "today" : "this day"}`;
}

function renderBars() {
  const t = dayTotals(ymd(state.selectedDate));
  const g = goals();
  $("#bars").innerHTML = BARS.map((n) => {
    const goal = num(g[n.id]) || 1;
    const pct = Math.min(100, (t[n.id] / goal) * 100);
    return `<div class="bar${n.id === "kcal" ? " cal" : ""}${t[n.id] > goal ? " over" : ""}">
      <div class="track"><div class="fill" style="width:${pct}%"></div></div>
      <div class="lbl"><b>${n.short}</b> ${r0(t[n.id]).toLocaleString("en-SG")}${n.unit}</div>
      <div class="lbl goal">of ${r0(goal).toLocaleString("en-SG")}${n.unit}</div></div>`;
  }).join("");
}

function entryMeta(e) {
  const q = num(e.qty) || 1;
  const sugar = e.sugar == null ? "" : ` · S ${fmt(num(e.sugar) * q)}g`;
  const macros = num(e.protein) || num(e.carbs) || num(e.fat) ? ` · P ${fmt(num(e.protein) * q)}g · C ${fmt(num(e.carbs) * q)}g · F ${fmt(num(e.fat) * q)}g` : "";
  return `${q !== 1 ? `${r1(q)} × ` : ""}${esc(e.serving)}${macros}${macros ? sugar : ""}`;
}

const shiftDay = (key, n) => { const d = parseYmd(key); d.setDate(d.getDate() + n); return ymd(d); };
const relDay = (key) => (key === todayKey() ? "today" : key === shiftDay(todayKey(), -1) ? "yesterday" : prettyDate(key));

function renderMeals() {
  const sel = ymd(state.selectedDate);
  const day = dayData(sel);
  const now = sel === todayKey() ? mealForNow() : null;
  let html = MEALS.map((m) => {
    const entries = day[m.id];
    const kcal = totalsOf(entries).kcal;
    const spent = entries.some(hasPrice) ? ` · ${money(spentOf(entries))}` : "";
    const sub = entries.length ? `${fmt(kcal)} kcal · ${entries.length} item${entries.length > 1 ? "s" : ""}${spent}` : "Optional · tap + to log";
    return `<div class="meal">
      <div class="meal-head">
        <div class="meal-title"><h2>${m.name}${m.id === now ? '<span class="tag-now">now</span>' : ""}</h2><div class="sub">${sub}</div></div>
        <button class="add-btn" data-add="${m.id}" aria-label="Add to ${m.name}">${ICON.plus}</button>
      </div>
      ${entries.length ? `<ul class="entries">${entries.map((e) => `
        <li class="swipe-row" data-row="${m.id}:${esc(e.id)}">
          <div class="swipe-bg" aria-hidden="true"><span class="sb-label">${ICON.trash}<b class="sb-hint">Delete</b><b class="sb-go">Release to delete</b></span></div>
          <div class="entry">
            <button class="e-main e-edit" data-edit="${m.id}:${esc(e.id)}" aria-label="Edit ${esc(e.name)} (swipe left to delete)"><div class="e-name">${esc(e.name)}</div><div class="e-meta">${entryMeta(e)}</div></button>
            <div class="e-right"><div class="e-kcal">${fmt(num(e.kcal) * (num(e.qty) || 1))}</div>${hasPrice(e) ? `<div class="e-price">${money(num(e.price))}</div>` : ""}</div>
          </div>
        </li>`).join("")}</ul>` : ""}
    </div>`;
  }).join("");
  const empty = MEALS.every((m) => !day[m.id].length);
  const prevKey = shiftDay(sel, -1);
  const prev = dayData(prevKey);
  const prevCount = MEALS.reduce((n, m) => n + prev[m.id].length, 0);
  if (empty && prevCount) {
    html += `<button class="secondary copy-day" data-copyday="${prevKey}">Copy all ${prevCount} item${prevCount > 1 ? "s" : ""} from ${esc(relDay(prevKey))}</button>`;
  }
  $("#meals").innerHTML = html;
}

// ---------- Weight (optional: a day and a night reading, in kg) ----------
// Stored on the day as wAm (day) and wPm (night). Readings saved before there were two count as the day reading.
// Each day's figure for charts and comparisons depends on the chosen mode: the average of the two (or the
// only one logged), the lower, or the higher.
const WMODES = [["avg", "Avg"], ["low", "Low"], ["high", "High"]];
const WMODE_TEXT = { avg: "the average of day and night (or the only one logged)", low: "the lowest of day and night", high: "the highest of day and night" };
const weightMode = () => (WMODES.some(([k]) => k === state.profile?.weightMode) ? state.profile.weightMode : "avg");
const validW = (v) => typeof v === "number" && v > 0;
function readings(d) {
  return { am: validW(d?.wAm) ? d.wAm : validW(d?.weight) ? d.weight : null, pm: validW(d?.wPm) ? d.wPm : null };
}
function dailyWeight(d, mode = weightMode()) {
  const { am, pm } = readings(d);
  const v = [am, pm].filter((x) => x !== null);
  if (!v.length) return null;
  return mode === "low" ? Math.min(...v) : mode === "high" ? Math.max(...v) : v.reduce((a, b) => a + b, 0) / v.length;
}
const hasWeight = (d) => dailyWeight(d) !== null;
const r1w = (v) => (v === null ? null : Math.round(v * 10) / 10);
// One decimal, rounding halves up (toFixed alone shows 55.55 as 55.5).
const w1 = (v) => (Math.round(v * 10 + 1e-9) / 10).toFixed(1);
function setWeights(dateKey, am, pm) {
  const day = dayData(dateKey);
  return writeDay(dateKey, { ...day, wAm: r1w(am), wPm: r1w(pm), weight: null });
}
// Latest day before a date with a weight, from the months already loaded on this device.
function previousWeight(dateKey) {
  let best = null;
  for (const m of Object.values(state.months)) for (const [k, d] of Object.entries(m?.days || {})) {
    if (k < dateKey && hasWeight(d) && (!best || k > best[0])) best = [k, dailyWeight(d)];
  }
  return best;
}
const kg = (v) => `${w1(v)} kg`;

function renderWeight() {
  const sel = ymd(state.selectedDate);
  const d = dayData(sel);
  const prev = previousWeight(sel);
  let main, sub;
  const { am, pm } = readings(d);
  if (hasWeight(d)) {
    main = [am !== null ? `Day ${w1(am)}` : "", pm !== null ? `Night ${w1(pm)}` : ""].filter(Boolean).join(" · ") + " kg";
    const today = dailyWeight(d);
    if (prev) {
      const diff = Math.round((today - prev[1]) * 10) / 10;
      sub = diff === 0 ? `Same as ${relDay(prev[0])}` : `${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(1)} kg since ${relDay(prev[0])}`;
    } else sub = am === null ? "Add your day weight too" : pm === null ? "Add your night weight later" : "Tap to change";
  } else {
    main = sel === todayKey() ? "Log today's weight" : "Log weight for this day";
    sub = prev ? `Last: ${kg(prev[1])} (${relDay(prev[0])})` : "Optional";
  }
  $("#weight").innerHTML = `<button class="weight-card" data-act-main="weight">
    <span class="w-ico">${ICON.scale}</span>
    <span class="w-txt"><b>${esc(main)}</b><small>${esc(sub)}</small></span>
    <span class="w-go">${hasWeight(d) ? "Edit" : "Add"}</span></button>`;
}

// ---------- Recommendations ----------
// Only foods with official nutrition data are recommended.
const BREAKFAST_RE = /prata|thosai|dosa|porridge|congee|chee cheong|chwee|kaya|toast|you tiao|carrot cake|lor mee|fishball|bee hoon|nasi lemak|mee siam|mee rebus|popiah|soon kueh|png kueh|bread|bun|muffin|hotcake|pancake|egg|oat|cereal|idli|appam|putu|kueh|sandwich|breakfast|wrap|bagel|croissant/i;

function planNextMeal() {
  const sel = ymd(state.selectedDate);
  const day = dayData(sel);
  const order = MEALS.map((m) => m.id);
  const rest = order.slice(sel === todayKey() ? order.indexOf(mealForNow()) : 0);
  const next = rest.find((id) => !day[id].length) || rest[rest.length - 1];
  const t = dayTotals(sel);
  const g = goals();
  const remaining = g.kcal - t.kcal;
  const share = { breakfast: 0.3, lunch: 0.5, dinner: 0.85, supper: 1 }[next];
  return { next, remaining, budget: Math.max(0, Math.round(remaining * share)), totals: t, goals: g };
}

function recommend(plan) {
  const { next, budget, totals, goals: g } = plan;
  const sugarLeft = g.sugar - totals.sugar;
  const proteinLeft = g.protein - totals.protein;
  const min = Math.max(150, Math.min(250, budget * 0.45));
  const scored = [];
  for (const f of foodDb.items) {
    if (f.tier !== "o") continue;
    const ok = f.kind === "meal" || (next === "supper" && f.kind === "snack");
    if (!ok) continue;
    if (next === "breakfast" && !f.bf) continue;
    if (f.kcal > budget || f.kcal < min) continue;
    let score = (num(f.protein) * 4 / Math.max(f.kcal, 1)) * (proteinLeft > 0 ? 10 : 4);
    score += 1 - Math.abs(0.8 - f.kcal / Math.max(budget, 1));
    if (sugarLeft < 15 && f.sugar != null) score -= f.sugar / 10;
    if (f.sodium != null) score -= f.sodium / 3000;
    scored.push([score, f]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const perGroup = {};
  const meals = [];
  for (const [, f] of scored) {
    const k = f.brand || f.sub || f.category;
    perGroup[k] = (perGroup[k] || 0) + 1;
    if (perGroup[k] > 2) continue;
    meals.push(f);
    if (meals.length >= 8) break;
  }
  const seen = new Set();
  const drinks = foodDb.items
    .filter((f) => f.tier === "o" && f.kind === "drink" && f.sugar != null && f.kcal <= Math.max(20, Math.min(130, plan.remaining)))
    .sort((a, b) => (a.sugar - b.sugar) || (a.kcal - b.kcal))
    .filter((f) => { const k = (f.brand + " " + f.name.split(/[(,]/)[0]).trim(); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 6);
  return { meals, drinks };
}

function recCard(f, idx, budget, next) {
  const pct = budget > 0 ? Math.round((f.kcal / budget) * 100) : 0;
  return `<button class="rec" data-rec="${idx}">
    <span class="r-cat">${esc(f.brand || f.sub || f.category)}</span>
    <span class="r-name">${esc(f.name)}</span>
    <span class="r-kcal">${fmt(f.kcal)} <small>kcal · ${esc(f.serving)}</small></span>
    <span class="r-macros">P ${fmt(num(f.protein))}g · C ${fmt(num(f.carbs))}g · F ${fmt(num(f.fat))}g${f.sugar == null ? "" : ` · S ${fmt(f.sugar)}g`}</span>
    ${budget > 0 ? `<span class="r-fit">${pct}% of your ${mealName(next).toLowerCase()} budget</span>` : ""}
  </button>`;
}

function renderRecs() {
  const el = $("#recs");
  if (!foodDb.items.length) { el.innerHTML = ""; return; }
  const plan = planNextMeal();
  state.recPlan = plan;
  const { meals, drinks } = recommend(plan);
  state.recList = [...meals, ...drinks];
  const meal = mealName(plan.next).toLowerCase();
  let why;
  if (plan.remaining <= 0) {
    why = `You've reached your <b>${fmt(plan.goals.kcal)} kcal</b> goal for the day. If you're still hungry, stick to zero-sugar drinks or fruit.`;
  } else if (plan.budget < 150) {
    why = `You have <b>${fmt(plan.remaining)} kcal</b> left today, which is less than a meal. A low-sugar drink or a piece of fruit fits.`;
  } else {
    const proteinLeft = Math.max(0, plan.goals.protein - plan.totals.protein);
    why = `You have <b>${fmt(plan.remaining)} kcal</b> left. For ${meal}, aim for about <b>${fmt(plan.budget)} kcal</b>${proteinLeft > 10 ? ` and some of the <b>${fmt(proteinLeft)}g protein</b> you still need` : ""}. These picks fit, all with official nutrition data:`;
  }
  el.innerHTML = `
    <h3>Picks for ${meal}</h3>
    <p class="why">${why}</p>
    ${meals.length ? `<div class="rec-row" aria-label="Meal picks">${meals.map((f, i) => recCard(f, i, plan.budget, plan.next)).join("")}</div>` : (plan.budget >= 150 ? '<p class="muted">Nothing in the food list fits that budget. Try fruit or a light snack.</p>' : "")}
    ${drinks.length ? `<div class="sub-head">Low-sugar drinks</div><div class="rec-row" aria-label="Drink picks">${drinks.map((f, i) => recCard(f, meals.length + i, 0, plan.next)).join("")}</div>` : ""}`;
}

function renderSummary() {
  const t = dayTotals(ymd(state.selectedDate));
  const g = goals();
  const remaining = g.kcal - t.kcal;
  const cells = [
    ["Calories", fmt(t.kcal), `/ ${fmt(g.kcal)}`],
    [remaining >= 0 ? "Remaining" : "Over by", fmt(Math.abs(remaining)), "kcal"],
    ["Protein", fmt(t.protein), `/ ${fmt(g.protein)}g`],
    ["Carbs", fmt(t.carbs), `/ ${fmt(g.carbs)}g`],
    ["Fat", fmt(t.fat), `/ ${fmt(g.fat)}g`],
    ["Sugar", fmt(t.sugar), `/ ${fmt(g.sugar)}g`],
    ["Sodium", fmt(t.sodium), `/ ${fmt(g.sodium)}mg`],
  ];
  const dayEntries = MEALS.flatMap((m) => dayData(ymd(state.selectedDate))[m.id]);
  cells.push(["Spent", money(spentOf(dayEntries)), ""]);
  $("#summary").innerHTML = `<h3>Day summary</h3><div class="grid">${cells.map(([k, v, s]) => `<div class="cell"><div class="k">${k}</div><div class="v">${v} <small>${s}</small></div></div>`).join("")}</div>`;
}

function renderAll(subs = true) {
  if (!state.user) return;
  if (subs) ensureMonthSubs();
  renderHeader();
  renderWeek();
  renderBars();
  renderSpentLine();
  renderMeals();
  renderWeight();
  renderRecs();
  renderSummary();
}

// ---------- Logging ----------
// Amounts can't be negative: a typed "-40" counts as 0 so it can't lower the day's totals.
const pos = (v) => Math.max(0, num(v));
const orNull = (v, round) => (v === null || v === undefined || v === "" ? null : round(pos(v)));

function compactFood(f) {
  const out = { id: f.id || "f" + uid(), name: String(f.name), serving: String(f.serving || "1 serving"), category: String(f.category || ""),
    source: String(f.source || ""), tier: String(f.tier || "u"),
    kcal: r0(pos(f.kcal)), protein: r1(pos(f.protein)), carbs: r1(pos(f.carbs)), fat: r1(pos(f.fat)),
    sugar: orNull(f.sugar, r1), sodium: orNull(f.sodium, r0) };
  if (f.brand) out.brand = String(f.brand);
  if (f.barcode) out.barcode = String(f.barcode);
  if (f.grams) out.grams = r1(num(f.grams));
  return out;
}

// recentAs: what goes in Recents (the plain dish, when it was logged with extras).
function addEntry(mealId, food, qty, price = null, dateKey = ymd(state.selectedDate), recentAs = food) {
  const day = dayData(dateKey);
  const f = compactFood(food);
  const entry = { ...f, id: uid(), qty: num(qty) > 0 ? r1(num(qty) * 100) / 100 || 1 : 1, at: new Date().toISOString() };
  if (price !== null && price !== undefined) entry.price = price;
  if (Array.isArray(food.extras) && food.extras.length) entry.extras = food.extras;
  writeDay(dateKey, { ...day, [mealId]: [...day[mealId], entry] }).catch(() => {});
  const fr = recentAs === food ? f : compactFood(recentAs);
  const recents = [fr, ...(state.profile?.recents || []).filter((r) => !(r.name === fr.name && r.serving === fr.serving))].slice(0, 25);
  updateProfile({ recents }).catch(() => {});
}

function addEntries(mealId, entries, dateKey = ymd(state.selectedDate)) {
  const day = dayData(dateKey);
  const fresh = entries.map((e) => ({ ...e, id: uid(), at: new Date().toISOString() }));
  return writeDay(dateKey, { ...day, [mealId]: [...day[mealId], ...fresh] });
}

function removeEntry(mealId, id) {
  const dateKey = ymd(state.selectedDate);
  const day = dayData(dateKey);
  const idx = day[mealId].findIndex((e) => e.id === id);
  if (idx < 0) return;
  const removed = day[mealId][idx];
  writeDay(dateKey, { ...day, [mealId]: day[mealId].filter((e) => e.id !== id) }).catch(() => {});
  toast(`Removed ${removed.name}`, { label: "Undo", run: () => {
    const now = dayData(dateKey);
    if (now[mealId].some((e) => e.id === id)) return;
    const list = [...now[mealId]];
    list.splice(Math.min(idx, list.length), 0, removed);
    writeDay(dateKey, { ...now, [mealId]: list }).catch(() => {});
  } });
}

// Swipe a logged food to the left to delete it. A red "Delete" strip shows underneath while dragging;
// letting go past the threshold deletes (with Undo), otherwise it springs back.
function enableSwipeDelete(root) {
  let st = null;
  const THRESH = 0.38;
  const reset = (row, animate = true) => {
    const card = row.querySelector(".entry");
    card.style.transition = animate ? "" : "none";
    card.style.transform = "";
    row.classList.remove("swiping", "armed");
  };
  root.addEventListener("pointerdown", (e) => {
    const row = e.target.closest(".swipe-row");
    if (!row || (e.pointerType === "mouse" && e.button !== 0)) return;
    st = { row, card: row.querySelector(".entry"), x0: e.clientX, y0: e.clientY, dx: 0, on: false, id: e.pointerId, w: row.offsetWidth };
  });
  root.addEventListener("pointermove", (e) => {
    if (!st || e.pointerId !== st.id) return;
    const dx = e.clientX - st.x0, dy = e.clientY - st.y0;
    if (!st.on) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dy) > Math.abs(dx) || dx > 0) { st = null; return; } // a scroll or a right swipe
      st.on = true;
      st.card.style.transition = "none";
      st.row.classList.add("swiping");
      try { st.row.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    st.dx = Math.min(0, dx);
    st.card.style.transform = `translateX(${st.dx}px)`;
    st.row.classList.toggle("armed", -st.dx > st.w * THRESH);
  });
  const finish = (e) => {
    if (!st || (e && e.pointerId !== st.id)) return;
    const { row, card, dx, on, w } = st;
    st = null;
    if (!on) return;
    row.dataset.swiped = "1"; // swallow the click that follows the drag
    setTimeout(() => delete row.dataset.swiped, 350);
    if (-dx > w * THRESH) {
      card.style.transition = "transform .18s ease-in";
      card.style.transform = `translateX(${-w - 20}px)`;
      const [m, id] = row.dataset.row.split(":");
      setTimeout(() => removeEntry(m, id), 170);
    } else reset(row);
  };
  root.addEventListener("pointerup", finish);
  root.addEventListener("pointercancel", (e) => { if (st && e.pointerId === st.id) { const r = st.row; st = null; reset(r); } });
  root.addEventListener("click", (e) => {
    const row = e.target.closest(".swipe-row");
    if (row?.dataset.swiped) { e.stopPropagation(); e.preventDefault(); }
  }, true);
}

function findEntry(mealId, id) {
  return dayData(ymd(state.selectedDate))[mealId].find((e) => e.id === id) || null;
}

function saveEditedEntry(fromMeal, toMeal, id, patch) {
  const dateKey = ymd(state.selectedDate);
  const day = dayData(dateKey);
  const old = day[fromMeal].find((e) => e.id === id);
  if (!old) return Promise.resolve();
  const updated = { ...old, ...patch, edited: new Date().toISOString() };
  const next = { ...day };
  if (fromMeal === toMeal) next[fromMeal] = day[fromMeal].map((e) => (e.id === id ? updated : e));
  else { next[fromMeal] = day[fromMeal].filter((e) => e.id !== id); next[toMeal] = [...day[toMeal], updated]; }
  return writeDay(dateKey, next);
}

function copyDay(fromKey) {
  const src = dayData(fromKey);
  const toKey = ymd(state.selectedDate);
  const day = dayData(toKey);
  const next = { ...day };
  for (const m of MEALS) next[m.id] = [...day[m.id], ...src[m.id].map((e) => ({ ...e, id: uid(), at: new Date().toISOString() }))];
  // (weight belongs to its own day and isn't copied)
  return writeDay(toKey, next);
}

function isFavourite(f) {
  return (state.profile?.favorites || []).some((x) => x.name === f.name && x.serving === f.serving);
}

function toggleFavourite(f) {
  const favs = state.profile?.favorites || [];
  const on = isFavourite(f);
  const next = on ? favs.filter((x) => !(x.name === f.name && x.serving === f.serving)) : [compactFood(f), ...favs].slice(0, 100);
  updateProfile({ favorites: next }).catch(() => {});
  return !on;
}

// ---------- Sheet ----------
const sheet = { meal: mealForNow(), stack: [] };
const sheetOpen = () => $("#sheet").classList.contains("open");

// ---------- Back button ----------
// Each screen opened in the sheet adds a browser history entry, so the phone's back button
// steps back through them (and finally closes the sheet) instead of leaving the app.
let navDepth = 0;
function navPush() {
  navDepth++;
  try { history.pushState({ gctDepth: navDepth }, ""); } catch { /* ignore */ }
}
window.addEventListener("popstate", (e) => {
  if (tourOnPop()) return; // during the tutorial, back goes to the previous step
  if (confirmOpen) { confirmOpen(); return; } // back closes an open "are you sure?" pop-up only
  const d = e.state?.gctDepth || 0;
  if (d >= navDepth) { navDepth = d; return; }
  navDepth = d;
  if (!sheetOpen()) return;
  const len = d - sheet.base;
  if (len <= 0) { hideSheet(); return; }
  while (sheet.stack.length > len) sheet.stack.pop();
  const [view, arg] = sheet.stack[sheet.stack.length - 1];
  show(view, arg, false);
});

// ---------- Unsaved typing (kept for 2 minutes) ----------
const DRAFT_KEY = "gct-draft", DRAFT_MS = 2 * 60 * 1000;
const DRAFT_VIEWS = new Set(["add", "quick", "custom", "detail", "editEntry", "weight", "editUsername", "editEmail", "profile"]);
const slimArg = (arg) => (arg && typeof arg === "object" ? Object.fromEntries(Object.entries(arg).filter(([k]) => k !== "hay" && k !== "words")) : arg ?? null);
// Drafts are kept per screen (view + what it's showing), so going back to an earlier screen restores it too.
const draftKey = (view, arg) => view + ":" + JSON.stringify(slimArg(arg));
function readDrafts() {
  try {
    const all = JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}");
    const out = {};
    for (const [k, d] of Object.entries(all && typeof all === "object" && !all.view ? all : {})) {
      if (d && Date.now() - d.at <= DRAFT_MS && d.uid === state.user?.uid) out[k] = d;
    }
    return out;
  } catch { return {}; }
}
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } }
function saveDraft(view, arg) {
  if (!DRAFT_VIEWS.has(view) || !state.user) return;
  const vals = {};
  $("#sheetBody").querySelectorAll("input[id], select[id], textarea[id]").forEach((el) => {
    if (el.type === "password" || el.type === "file") return;
    vals[el.id] = el.type === "checkbox" ? el.checked : el.value;
  });
  const all = readDrafts();
  all[draftKey(view, arg)] = { uid: state.user.uid, view, arg: slimArg(arg), meal: sheet.meal, date: ymd(state.selectedDate), vals, at: Date.now() };
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(all)); } catch { /* ignore */ }
}
// Refills the screen if what was being typed on it was left less than 2 minutes ago.
function fillDraft(view, arg) {
  const d = readDrafts()[draftKey(view, arg)];
  if (!d || d.date !== ymd(state.selectedDate)) return false;
  const body = $("#sheetBody");
  let n = 0;
  for (const [id, v] of Object.entries(d.vals)) {
    const el = body.querySelector("#" + CSS.escape(id));
    if (!el) continue;
    let changed = false;
    if (el.type === "checkbox") { if (el.checked !== v && !el.disabled) { el.checked = v; changed = true; } }
    else if (el.value !== v) { el.value = v; changed = true; }
    if (changed) { n++; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }
  }
  return n > 0;
}
// On opening the app: go back to the most recent unfinished screen, if any.
function restoreDraftAtStart() {
  const d = Object.values(readDrafts()).sort((a, b) => b.at - a.at)[0];
  if (!d || sheetOpen() || !VIEWS[d.view]) return;
  state.selectedDate = parseYmd(d.date);
  renderAll();
  openSheet(d.meal, d.view, d.arg ?? undefined);
}

function openSheet(mealId, view = "add", arg) {
  if (tour.active) return; // nothing opens behind the tutorial
  sheet.meal = mealId || (ymd(state.selectedDate) === todayKey() ? mealForNow() : sheet.meal);
  sheet.stack = [];
  sheet.base = navDepth;
  $("#scrim").classList.add("open");
  $("#sheet").classList.add("open");
  show(view, arg);
}

// Drag the sheet down to close it: from the grip/title bar anywhere, or from the content when it's scrolled to the top.
function enableSheetDrag() {
  const el = $("#sheet"), body = $("#sheetBody"), scrim = $("#scrim");
  let y0 = null, x0 = 0, dy = 0, t0 = 0, decided = false, fromBody = false;
  const begin = (x, y, isBody) => { y0 = y; x0 = x; dy = 0; t0 = Date.now(); decided = !isBody; fromBody = isBody; if (!isBody) el.style.transition = "none"; };
  const reset = () => { el.style.transition = ""; el.style.transform = ""; scrim.style.opacity = ""; };
  const move = (x, y, e) => {
    if (y0 === null) return;
    if (!decided) {
      const ady = y - y0, adx = Math.abs(x - x0);
      if (Math.abs(ady) < 8 && adx < 8) return;
      // From the content: only a downward drag while already at the top closes; anything else is a normal scroll.
      if (ady <= 0 || adx > Math.abs(ady) || body.scrollTop > 0) { y0 = null; return; }
      decided = true; el.style.transition = "none";
    }
    dy = Math.max(0, y - y0);
    el.style.transform = `translateY(${dy}px)`;
    scrim.style.opacity = String(Math.max(0.2, 1 - dy / 500));
    if (e.cancelable) e.preventDefault();
  };
  const end = () => {
    if (y0 === null) return;
    y0 = null;
    const fast = dy / Math.max(1, Date.now() - t0) > 0.5 && dy > 40;
    const shut = decided && (dy > Math.min(160, el.offsetHeight * 0.25) || fast);
    reset();
    if (shut) closeSheet({ keepDraft: true });
  };
  const grabZone = (t) => t.closest(".sheet-grip, .sheet-head") && !t.closest("button, input, select");
  el.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    if (grabZone(e.target)) begin(t.clientX, t.clientY, false);
    else if (body.contains(e.target) && body.scrollTop <= 0 && !e.target.closest("video, .chips, .meal-tabs, .rec-row")) begin(t.clientX, t.clientY, true);
  }, { passive: true });
  el.addEventListener("touchmove", (e) => { const t = e.touches[0]; move(t.clientX, t.clientY, e); }, { passive: false });
  el.addEventListener("touchend", end);
  el.addEventListener("touchcancel", () => { y0 = null; reset(); });
  // Mouse: drag the grip or title bar.
  el.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || !grabZone(e.target)) return;
    begin(e.clientX, e.clientY, false);
    const mm = (ev) => move(ev.clientX, ev.clientY, ev);
    const mu = () => { window.removeEventListener("mousemove", mm); window.removeEventListener("mouseup", mu); end(); };
    window.addEventListener("mousemove", mm);
    window.addEventListener("mouseup", mu);
  });
}

// Closes the sheet. After saving, the typed-in draft is dropped; when the user just
// dismisses the sheet (✕, drag, back), it's kept for 2 minutes in case that was an accident.
function closeSheet(opts = {}) {
  if (!opts.keepDraft) clearDraft();
  if (navDepth > 0) { const n = navDepth; navDepth = 0; try { history.go(-n); } catch { /* ignore */ } }
  hideSheet();
}
function hideSheet() {
  stopCamera();
  $("#scrim").classList.remove("open");
  $("#sheet").classList.remove("open");
}

function renderMealTabs(visible) {
  const el = $("#mealTabs");
  el.hidden = !visible;
  el.innerHTML = MEALS.map((m) => `<button data-meal="${m.id}" class="${m.id === sheet.meal ? "on" : ""}">${m.name}</button>`).join("");
}

function show(view, arg, push = true) {
  stopCamera();
  if (push) { sheet.stack.push([view, arg]); navPush(); }
  $("#sheetBack").hidden = sheet.stack.length < 2;
  const body = $("#sheetBody");
  body.scrollTop = 0;
  VIEWS[view](body, arg);
  if (DRAFT_VIEWS.has(view) && fillDraft(view, arg)) toast("Restored what you were typing");
}

function back() {
  if (navDepth > sheet.base) { history.back(); return; }
  sheet.stack.pop();
  const [view, arg] = sheet.stack[sheet.stack.length - 1] || ["add"];
  show(view, arg, false);
}

// ---------- Food data ----------
// data/foods.json: HPB SG FoodID, official chain data and labelled estimates (see scripts/foods).
// data/packaged.json: packaged foods sold in Singapore from Open Food Facts (refreshed weekly).
const foodDb = { items: [], info: null, loading: null, packaged: null, packLoading: null, byBarcode: new Map() };
const TIER_LABEL = { o: "Official", t: "From the product label", e: "Estimate – not official", u: "Your entry" };

// HPB dishes that zi char (tze char) stalls cook, so searching "zi char" lists them. Names must match HPB exactly.
const ZI_CHAR = new Set([
  "Sweet and sour pork", "Sweet and sour pork cutlet", "Sweet and sour chicken", "Sweet and sour fish", "Sweet and sour prawn",
  "Sweet and sour luncheon meat", "Kung po chicken", "Lemon chicken", "Prawn paste chicken", "Paper wrapped chicken", "Ginger chicken",
  "Sesame oil chicken", "Claypot chicken", "Sambal chicken", "Salted egg pork rib", "Peking spare ribs", "Fried garlic spare ribs",
  "Steamed spare ribs", "Pork ribs with black bean sauce", "Stir fried pork with green onion", "Braised pork belly",
  "Pork belly with black fungus", "Steamed minced pork with salted fish", "Stir fried pig liver", "Beef with black bean sauce",
  "Stir fried beef with onions", "Black pepper steak", "Stir fried fish with ginger and scallion", "Steamed fish with black bean sauce",
  "Steamed pomfret in soy sauce", "Fried pomfret in soy sauce", "Cereal prawn", "Salted egg squid", "Sambal prawns", "Sambal sotong",
  "Sambal clams (la la)", "Sambal stingray", "Fried baby sotong", "Stir fried cuttlefish with chilli", "Chilli crab", "Black pepper crab",
  "Butter crab", "Steamed crab", "Drunken prawn", "Prawn rolls (hae zho)", "Ngoh hiang", "Egg fuyong", "Oyster omelette",
  "Onion omelette", "Prawn and green onion omelette", "Steamed egg with minced pork", "Steamed egg with tofu", "Hot plate tofu",
  "Mapo tofu", "Hong shao tofu", "Steamed tofu with minced pork", "Stir fried tofu with minced pork", "Fried tau kwa", "Sambal kangkong",
  "Trio eggs spinach", "Stir fried kailan", "Stir fried kailan with beef", "Stir fried broccoli", "Stir fried broccoli with prawn or scallop",
  "Stir fried asparagus with scallops", "Stir fried bean paste long beans", "Stir fried beansprouts", "Stir fried bittergourd with egg",
  "Stir fried bittergourd with pork", "Stir fried bok choy", "Stir fried brinjal", "Stir fried cabbage", "Stir fried chye sim",
  "Stir fried dou miao", "Stir fried garlic chives with prawn", "Stir fried lady's finger", "Stir fried longbeans with meat",
  "Stir fried mixed vegetables", "Stir fried nai bai", "Stir fried snow peas with prawn", "Stir fried spinach", "Sambal lady's finger",
  "Sambal sweet potato leaves", "Sambal eggplant", "Luo han cai", "Beef hor fun", "Seafood hor fun", "Sliced fish hor fun",
  "Yang chow fried rice", "Egg fried rice", "Pineapple fried rice", "Shrimp XO fried rice", "Claypot ee mee", "Seafood claypot noodles",
  "Chicken sweet corn soup", "Sze chuan hot and sour soup", "Seafood soup", "Fish maw soup",
]);
function prepFood(f) {
  f.hay = `${f.name} ${f.brand || ""} ${f.category || ""} ${f.sub || ""} ${f.desc || ""}${f.id?.startsWith("hpb-") && ZI_CHAR.has(f.name) ? " zi char tze char" : ""}`.toLowerCase();
  f.words = f.hay.split(/[^a-z0-9%]+/).filter(Boolean);
  return f;
}

function loadFoods() {
  if (!foodDb.loading) {
    foodDb.loading = fetch("data/foods.json").then((r) => { if (!r.ok) throw new Error("foods " + r.status); return r.json(); }).then((j) => {
      foodDb.info = j.info;
      const S = j.sources;
      foodDb.items = j.items.map((x) => prepFood({
        id: x.i, name: x.n, brand: x.b || "", category: x.c, sub: x.g || "", desc: x.d || "", serving: x.s, grams: x.w || 0,
        kcal: x.k, protein: x.p, carbs: x.cb, fat: x.f, sugar: x.su ?? null, sodium: x.na ?? null,
        tier: x.t, source: S[x.src].label, srcNote: x.sn || S[x.src].note || "", kind: x.kd || "", bf: !!x.bf, alt: x.alt || null,
      }));
    });
    foodDb.loading.catch(() => { foodDb.loading = null; });
  }
  return foodDb.loading;
}

function loadPackaged() {
  if (!foodDb.packLoading) {
    foodDb.packLoading = fetch("data/packaged.json").then((r) => { if (!r.ok) throw new Error("packaged " + r.status); return r.json(); }).then((j) => {
      foodDb.packagedUpdated = j.updated;
      foodDb.packaged = j.items.map(([code, name, brand, serving, sg, k, p, c, f, s, na]) => {
        const g = sg || 100;
        const x = (v) => (v == null ? null : r1((v * g) / 100));
        const food = prepFood({
          id: "off" + code, barcode: code, name, brand, category: "Packaged", serving: sg ? serving : "100 g / ml", grams: g,
          kcal: r0((k * g) / 100), protein: x(p), carbs: x(c), fat: x(f), sugar: x(s), sodium: na == null ? null : r0((na * g) / 100),
          tier: "t", source: "Open Food Facts", srcNote: "Product label values, entered by Open Food Facts volunteers",
        });
        foodDb.byBarcode.set(code, food);
        return food;
      });
    });
    foodDb.packLoading.catch(() => { foodDb.packLoading = null; });
  }
  return foodDb.packLoading;
}

const customFoods = () => (state.profile?.customFoods || []).map((f) => prepFood({ ...f, tier: f.tier || "u", category: "My foods" }));
const allFoods = () => [...customFoods(), ...foodDb.items];

// ---------- Food search ----------
let activeCategory = "All";
const SYNONYMS = {
  "cai fan": ["economic rice", "mixed rice"], "cai png": ["economic rice", "mixed rice"], "chap chye png": ["economic rice", "mixed rice"],
  "economic rice": ["mixed rice"], "kopi": ["coffee"], "teh": ["tea"], "kosong": ["sugar % 0", "no sugar", "unsweetened"],
  "siew dai": ["less sugar"], "siu dai": ["less sugar"], "peng": ["iced", "cold"], "char siew": ["char siu"], "char siu": ["char siew"],
  "kway teow": ["hor fun"], "prata": ["paratha"], "roti canai": ["prata"],
  "bubble tea": ["milk tea", "pearl"], "boba": ["pearl", "bubble tea"], "mcd": ["mcdonald"], "macs": ["mcdonald"], "mcdonalds": ["mcdonald"],
  "ckt": ["char kway teow"], "bcm": ["bak chor mee"], "ytf": ["yong tau foo"], "yong tau hu": ["yong tau foo"], "nuggets": ["mcnuggets"],
  "fries": ["french fries"], "chips": ["crisps"], "soya": ["soy"], "milo": ["malted"], "porridge": ["congee"], "congee": ["porridge"],
  "beehoon": ["bee hoon"], "mee hoon": ["bee hoon"], "laksa": ["laksa"],
  // Zi char names people type vs HPB's names
  "zichar": ["zi char"], "zhi char": ["zi char"], "cze char": ["zi char"], "tze char": ["zi char"], "zi cha": ["zi char"],
  "kung pao": ["kung po"], "gong bao": ["kung po"], "kungpao": ["kung po"], "kung pow": ["kung po"],
  "fu yong": ["fuyong"], "foo yong": ["fuyong"], "foo young": ["fuyong"], "fu yung": ["fuyong"], "egg foo": ["egg fuyong"],
  "har cheong gai": ["prawn paste chicken"], "har cheong": ["prawn paste"], "shrimp paste chicken": ["prawn paste chicken"],
  "fried tofu": ["tahu goreng", "fried tau kwa", "hot plate tofu", "agedashi tofu"], "fried beancurd": ["tahu goreng", "fried tau kwa"],
  "hotplate tofu": ["hot plate tofu"], "egg tofu": ["hot plate tofu", "tahu telur"], "japanese tofu": ["hot plate tofu"],
  "kangkong belacan": ["sambal kangkong"], "belacan kangkong": ["sambal kangkong"], "sambal belacan": ["sambal"],
  "pai gu": ["spare ribs"], "pai kut": ["spare ribs"], "pork ribs": ["spare ribs", "pork rib"], "ginger onion": ["ginger and scallion", "green onion"],
  "spring onion": ["green onion", "scallion"], "sweet sour": ["sweet and sour"], "goo lou yok": ["sweet and sour pork"], "gu lao rou": ["sweet and sour pork"],
  "ma po": ["mapo"], "hor fun": ["kway teow", "flat rice noodles", "hor fun"], "san lou hor fun": ["sliced fish hor fun"],
  "yeung chow": ["yang chow"], "yangzhou": ["yang chow"], "three egg": ["trio eggs"], "3 egg": ["trio eggs"], "fish slice": ["sliced fish"],
  "prawn roll": ["prawn rolls"], "ngor hiang": ["ngoh hiang"], "lor bak": ["lor bak", "ngoh hiang"],
};

function queryVariants(q) {
  const base = q.toLowerCase().replace(/[^a-z0-9%\s]/g, " ").replace(/\s+/g, " ").trim();
  const out = [base];
  for (const [key, alts] of Object.entries(SYNONYMS)) {
    if ((" " + base + " ").includes(" " + key + " ")) for (const a of alts) out.push(base.replace(key, a));
  }
  return [...new Set(out)].slice(0, 10);
}

function editDistance1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function scoreFood(f, tokens, phrase) {
  const name = f.name.toLowerCase();
  const base = name.replace(/\s*\(.*?\)\s*/g, " ").trim();
  let score = 0;
  if (base === phrase) score += 10;
  if (name.includes(phrase)) score += 4;
  if (name.startsWith(tokens[0])) score += 3;
  if (f.tier === "o") score += 1.5;
  if (f.tier === "u") score += 2;
  score -= base.length / 25;
  return score;
}

function searchList(list, q, limit = 60) {
  const variants = queryVariants(q).map((v) => v.split(" ").filter(Boolean)).filter((t) => t.length);
  if (!variants.length) return [];
  const hits = new Map();
  for (const f of list) {
    for (const tokens of variants) {
      if (tokens.every((t) => f.hay.includes(t))) {
        const s = scoreFood(f, tokens, tokens.join(" "));
        if (!hits.has(f) || hits.get(f) < s) hits.set(f, s);
      }
    }
  }
  if (hits.size < 3) {
    // Typo-tolerant pass: each word may be one letter off (for words of 4+ letters).
    const tokens = variants[0];
    for (const f of list) {
      if (hits.has(f)) continue;
      const fixed = [];
      const ok = tokens.every((t) => {
        if (f.hay.includes(t)) { fixed.push(t); return true; }
        if (t.length < 4) return false;
        const w = f.words.find((x) => editDistance1(t, x) || (x.length > t.length && editDistance1(t, x.slice(0, t.length))));
        if (w) fixed.push(w);
        return !!w;
      });
      // Score as if the typo had been typed correctly.
      if (ok) hits.set(f, scoreFood(f, fixed, fixed.join(" ")) - 1);
    }
  }
  return [...hits.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]).slice(0, limit);
}

function categoryList(cat) {
  if (cat === "My foods") return customFoods();
  if (cat === "Favourites") return (state.profile?.favorites || []).map((f) => prepFood({ ...f }));
  return foodDb.items.filter((f) => f.category === cat);
}

function searchFoods(q, cat = activeCategory, limit = 60) {
  const query = q.trim();
  const list = cat === "All" ? allFoods() : categoryList(cat);
  if (!query) return cat === "All" ? [] : list.slice(0, 200);
  return searchList(list, query, limit);
}

const tierTag = (f) => `<span class="tier tier-${esc(f.tier || "u")}">${esc(f.tier === "e" ? "Estimate" : f.tier === "o" ? "Official" : f.tier === "t" ? "Label" : "Yours")}</span>`;

function resultItem(f, idx) {
  return `<li><button class="result" data-pick="${idx}">
    <div class="r-main"><div class="r-name">${esc(f.name)}${f.brand && !f.name.toLowerCase().includes(f.brand.toLowerCase()) ? ` <span class="r-brand">${esc(f.brand)}</span>` : ""}</div>
    <div class="r-meta">${tierTag(f)} ${esc(f.serving)}${num(f.protein) || num(f.carbs) || num(f.fat) ? ` · P ${fmt(num(f.protein))}g · C ${fmt(num(f.carbs))}g · F ${fmt(num(f.fat))}g${f.sugar == null ? "" : ` · S ${fmt(f.sugar)}g`}` : ""}</div></div>
    <div class="r-kcal">${fmt(f.kcal)} kcal</div></button></li>`;
}

let pickList = [];
function renderResults(q) {
  const wrap = $("#resultsWrap");
  if (!wrap) return;
  const query = q.trim();
  let html = "";
  if (!foodDb.items.length) {
    wrap.innerHTML = '<div class="spinner"></div><p class="muted">Loading the food list…</p>';
    loadFoods().then(() => { if ($("#resultsWrap")) renderResults($("#q")?.value || ""); }).catch(() => {
      if ($("#resultsWrap")) $("#resultsWrap").innerHTML = '<p class="muted">Couldn\'t load the food list. Check your connection.</p>';
    });
    return;
  }
  if (!query && activeCategory === "All") {
    const favs = (state.profile?.favorites || []).slice(0, 8).map((f) => prepFood({ ...f }));
    const recents = (state.profile?.recents || []).filter((r) => !favs.some((f) => f.name === r.name && f.serving === r.serving)).slice(0, 10).map((f) => prepFood({ ...f }));
    pickList = [...favs, ...recents];
    if (favs.length) html += `<div class="section-label">Favourites</div><ul class="results">${favs.map((f, i) => resultItem(f, i)).join("")}</ul>`;
    if (recents.length) html += `<div class="section-label">Recent</div><ul class="results">${recents.map((f, i) => resultItem(f, favs.length + i)).join("")}</ul>`;
    if (!pickList.length) html = `<p class="muted">Search ${foodDb.items.length.toLocaleString("en-SG")} foods with official data (hawker dishes, drinks, McDonald's, Ya Kun and more), plus thousands of packaged products.</p>`;
    wrap.innerHTML = html;
    return;
  }
  pickList = searchFoods(query);
  html = pickList.length ? `<ul class="results">${pickList.map(resultItem).join("")}</ul>` : `<p class="muted">No match in the main food list.</p>`;
  if (query.length >= 2 && activeCategory === "All") {
    html += `<div id="packWrap"></div>`;
    html += `<button class="link-btn" id="onlineBtn">Search more packaged products online</button><div id="online"></div>`;
  }
  html += `<button class="link-btn" data-act="custom-q">Can't find it? Enter it manually</button>`;
  wrap.innerHTML = html;
  $("#onlineBtn")?.addEventListener("click", () => searchOnline(query));
  if (query.length >= 2 && activeCategory === "All") {
    const fill = () => {
      const box = $("#packWrap");
      if (!box || ($("#q")?.value || "").trim() !== query) return;
      const hits = searchList(foodDb.packaged || [], query, 25);
      if (!hits.length) return;
      const offset = pickList.length;
      pickList = pickList.concat(hits);
      box.innerHTML = `<div class="section-label">Packaged products</div><ul class="results">${hits.map((f, i) => resultItem(f, offset + i)).join("")}</ul>`;
    };
    if (foodDb.packaged) fill(); else loadPackaged().then(fill).catch(() => {});
  }
}

// ---------- Extras for hawker dishes (more rice, extra chicken, an egg…) ----------
// Every extra is a real HPB SG FoodID record at a stated portion: the numbers are read from that record,
// never typed in here. "Steamed chicken" is HPB's steamed chicken rice plate minus HPB's rice-only plate,
// i.e. the chicken (with its cucumber and sauce) exactly as HPB measured it on the plate.
const EXTRAS = [
  { id: "rice", g: "Rice & noodles", name: "Plain white rice", unit: "½ bowl (100g)", hpb: "hpb-F05090006", f: 0.5 },
  { id: "crice", g: "Rice & noodles", name: "Chicken rice (rice only)", unit: "½ plate (110g)", hpb: "hpb-F05100154", f: 0.5 },
  { id: "drice", g: "Rice & noodles", name: "Duck rice (rice only)", unit: "½ plate (128g)", hpb: "hpb-F05100155", f: 0.5 },
  { id: "nlrice", g: "Rice & noodles", name: "Nasi lemak rice", unit: "½ plate (107g)", hpb: "hpb-F05100090", f: 0.5 },
  { id: "noodle", g: "Rice & noodles", name: "Egg noodles", unit: "½ bowl (100g)", hpb: "hpb-F05070009", f: 0.5 },
  { id: "schick", g: "Chicken & duck", name: "Steamed chicken", unit: "1 chicken rice portion", hpb: "hpb-F05100133", minus: "hpb-F05100154", f: 1 },
  { id: "rchick", g: "Chicken & duck", name: "Roasted chicken breast", unit: "1 piece (90g)", hpb: "hpb-F11010005", f: 1 },
  { id: "rthigh", g: "Chicken & duck", name: "Roasted chicken thigh", unit: "1 piece (137g)", hpb: "hpb-F11010008", f: 1 },
  { id: "cutlet", g: "Chicken & duck", name: "Fried chicken cutlet", unit: "1 piece (86g)", hpb: "hpb-F11020058", f: 1 },
  { id: "fchick", g: "Chicken & duck", name: "Fried chicken", unit: "1 piece (102g)", hpb: "hpb-F11020028", f: 1 },
  { id: "wing", g: "Chicken & duck", name: "Fried chicken wing", unit: "1 piece (97g)", hpb: "hpb-F11020033", f: 1 },
  { id: "fdrum", g: "Chicken & duck", name: "Fried chicken drumstick (skinless)", unit: "1 piece (130g)", hpb: "hpb-F11010038", f: 1 },
  { id: "bdrum", g: "Chicken & duck", name: "Braised chicken drumstick", unit: "1 piece (133g)", hpb: "hpb-F11010014", f: 1 },
  { id: "chop", g: "Chicken & duck", name: "Chicken chop with sauce", unit: "1 piece (164g)", hpb: "hpb-F11020014", f: 1 },
  { id: "kfc", g: "Chicken & duck", name: "Korean fried chicken", unit: "1 piece (61g)", hpb: "hpb-F11020037", f: 1 },
  { id: "nugget", g: "Chicken & duck", name: "Chicken nugget", unit: "1 piece (20g)", hpb: "hpb-F11070003", f: 1 },
  { id: "seaweed", g: "Chicken & duck", name: "Seaweed chicken", unit: "1 piece (18g)", hpb: "hpb-F11070005", f: 1 },
  { id: "csausage", g: "Chicken & duck", name: "Chicken sausage", unit: "1 piece (40g)", hpb: "hpb-F06110007", f: 1 },
  { id: "rduck", g: "Chicken & duck", name: "Roast duck", unit: "1 portion (81g)", hpb: "hpb-F11040009", f: 1 },
  { id: "bduck", g: "Chicken & duck", name: "Braised duck", unit: "1 portion (57g)", hpb: "hpb-F11040001", f: 1 },
  { id: "charsiew", g: "Pork, beef & mutton", name: "Char siew", unit: "1 portion (66g)", hpb: "hpb-F06100012", f: 1 },
  { id: "siewyoke", g: "Pork, beef & mutton", name: "Roasted pork belly (siew yoke)", unit: "1 portion (69g)", hpb: "hpb-F06100039", f: 1 },
  { id: "lorbak", g: "Pork, beef & mutton", name: "Lor bak (braised pork belly)", unit: "1 portion (93g)", hpb: "hpb-F06100020", f: 1 },
  { id: "lunch", g: "Pork, beef & mutton", name: "Luncheon meat", unit: "1 slice (39g)", hpb: "hpb-F06110005", f: 1 },
  { id: "ngohhiang", g: "Pork, beef & mutton", name: "Ngoh hiang", unit: "1 roll (70g)", hpb: "hpb-F03020019", f: 1 },
  { id: "siewmai", g: "Pork, beef & mutton", name: "Siew mai", unit: "1 piece (30g)", hpb: "hpb-F06100041", f: 1 },
  { id: "fwanton", g: "Pork, beef & mutton", name: "Fried wanton", unit: "1 piece (20g)", hpb: "hpb-F03060014", f: 1 },
  { id: "rendang", g: "Pork, beef & mutton", name: "Beef rendang", unit: "100g", hpb: "hpb-F06040005", f: 1 },
  { id: "mcutlet", g: "Pork, beef & mutton", name: "Mutton cutlet", unit: "1 piece (100g)", hpb: "hpb-F06060013", f: 1 },
  { id: "fishball", g: "Seafood", name: "Fried fish ball", unit: "1 piece (36g)", hpb: "hpb-F03040010", f: 1 },
  { id: "fishcake", g: "Seafood", name: "Fishcake", unit: "1 piece (50g)", hpb: "hpb-F03040008", f: 1 },
  { id: "sotongball", g: "Seafood", name: "Sotong ball", unit: "1 piece (30g)", hpb: "hpb-F03040013", f: 1 },
  { id: "otah", g: "Seafood", name: "Otah", unit: "1 piece (29g)", hpb: "hpb-F03040011", f: 1 },
  { id: "prawn", g: "Seafood", name: "King prawn (cooked)", unit: "1 piece (40g)", hpb: "hpb-F03050002", f: 1 },
  { id: "ebi", g: "Seafood", name: "Ebi tempura", unit: "1 piece (28g)", hpb: "hpb-F03060007", f: 1 },
  { id: "dumpling", g: "Seafood", name: "Prawn dumpling", unit: "1 piece (49g)", hpb: "hpb-F03060018", f: 1 },
  { id: "crabstick", g: "Seafood", name: "Crab stick", unit: "1 piece (16g)", hpb: "hpb-F03040003", f: 1 },
  { id: "fegg", g: "Egg & tofu", name: "Fried egg", unit: "1 egg", hpb: "hpb-F01050005", f: 1 },
  { id: "hegg", g: "Egg & tofu", name: "Hard-boiled egg", unit: "1 egg", hpb: "hpb-F01060002", f: 1 },
  { id: "segg", g: "Egg & tofu", name: "Soft-boiled egg", unit: "1 egg", hpb: "hpb-F01060006", f: 1 },
  { id: "begg", g: "Egg & tofu", name: "Braised egg", unit: "1 egg (36g)", hpb: "hpb-F01050001", f: 1 },
  { id: "saltegg", g: "Egg & tofu", name: "Salted egg", unit: "1 egg (67g)", hpb: "hpb-F01060004", f: 1 },
  { id: "taupok", g: "Egg & tofu", name: "Braised tau pok", unit: "1 piece (56g)", hpb: "hpb-F09050003", f: 1 },
  { id: "taukwa", g: "Egg & tofu", name: "Fried tau kwa", unit: "1 piece (111g)", hpb: "hpb-F09050004", f: 1 },
  { id: "tempeh", g: "Egg & tofu", name: "Fried tempeh", unit: "1 piece (30g)", hpb: "hpb-F09050005", f: 1 },
  { id: "veg", g: "Sides & veg", name: "Stir-fried chye sim", unit: "100g", hpb: "hpb-F14080045", f: 1 },
  { id: "kailan", g: "Sides & veg", name: "Stir-fried kai lan", unit: "100g", hpb: "hpb-F14080048", f: 1 },
  { id: "kangkong", g: "Sides & veg", name: "Sambal kangkong", unit: "100g", hpb: "hpb-F14080026", f: 1 },
  { id: "begedil", g: "Sides & veg", name: "Begedil", unit: "1 piece (45g)", hpb: "hpb-F14060002", f: 1 },
  { id: "hashbrown", g: "Sides & veg", name: "Hashbrown", unit: "1 piece (50g)", hpb: "hpb-F14060009", f: 1 },
  { id: "springroll", g: "Sides & veg", name: "Fried spring roll", unit: "1 piece (78g)", hpb: "hpb-F05020048", f: 1 },
  { id: "ikan", g: "Sides & veg", name: "Ikan bilis & peanuts", unit: "1 nasi lemak portion (29g)", hpb: "hpb-F07020045", f: 1 },
  { id: "achar", g: "Sides & veg", name: "Achar", unit: "1 tablespoon (30g)", hpb: "hpb-F14080001", f: 1 },
  { id: "kimchi", g: "Sides & veg", name: "Kimchi", unit: "1 tablespoon (15g)", hpb: "hpb-F14080017", f: 1 },
  { id: "sambal", g: "Sauces & gravy", name: "Sambal chilli", unit: "1 nasi lemak portion (31g)", hpb: "hpb-F10050008", f: 1 },
  { id: "cgravy", g: "Sauces & gravy", name: "Curry gravy", unit: "1 ladle (47g)", hpb: "hpb-F10040003", f: 1 },
  { id: "pcurry", g: "Sauces & gravy", name: "Prata curry", unit: "½ bowl (127g)", hpb: "hpb-F10040013", f: 0.5 },
  { id: "lbgravy", g: "Sauces & gravy", name: "Lor bak gravy", unit: "1 ladle (51g)", hpb: "hpb-F10040009", f: 1 },
];
const EXTRA_NUTS = ["kcal", "protein", "carbs", "fat", "sugar", "sodium"];
// Which extras to show first, by what the dish is.
const EXTRA_HINTS = [
  [/chicken rice/, ["crice", "schick", "rchick", "rthigh", "fegg", "veg"]],
  [/duck/, ["drice", "rduck", "bduck", "begg", "taukwa", "veg"]],
  [/nasi lemak/, ["nlrice", "cutlet", "wing", "fegg", "ikan", "sambal"]],
  [/char siew|roast|siew yoke|roasted pork/, ["charsiew", "siewyoke", "rduck", "fegg", "rice", "veg"]],
  [/economic|economy|cai fan|mixed rice/, ["lunch", "cutlet", "fegg", "fishcake", "ngohhiang", "springroll"]],
  [/nasi padang|briyani|biryani/, ["rendang", "begedil", "cutlet", "fegg", "sambal", "achar"]],
  [/prata|murtabak|roti/, ["pcurry", "fegg"]],
  [/lor mee|kway chap|braised/, ["begg", "lorbak", "taukwa", "taupok", "fishcake", "lbgravy"]],
  [/noodle|mee|bee ?hoon|beehoon|kway teow|kuey teow|ramen|udon|laksa|ban mian|hor fun|tunghoon|mian/, ["noodle", "fishball", "fishcake", "hegg", "segg", "charsiew", "fwanton"]],
  [/curry/, ["cgravy", "rice"]],
  [/rice|porridge|congee|nasi/, ["rice", "fegg", "cutlet", "fchick", "charsiew", "veg"]],
];
// Hawker and cooked dishes from HPB get extras; plain ingredients, drinks and desserts don't.
const EXTRA_SUBS = /-based dishes$|^Set meals$|^Customisable mixed dishes$/;
let foodById = null;
function foodRecord(id) {
  if (!foodById && foodDb.items.length) foodById = new Map(foodDb.items.map((f) => [f.id, f]));
  return foodById?.get(id) || null;
}
function extrasFor(food) {
  if (!String(food?.id || "").startsWith("hpb-")) return null;
  const rec = foodRecord(food.id);
  if (!rec || !EXTRA_SUBS.test(rec.sub || "") || /Desserts|Drinks/.test(rec.category)) return null;
  const n = (food.name || "").toLowerCase();
  const first = [];
  for (const [re, ids] of EXTRA_HINTS) if (re.test(n)) for (const id of ids) if (!first.includes(id)) first.push(id);
  if (!first.length) first.push("rice", "fegg", "hegg");
  return { first: first.slice(0, 6) };
}
// One extra's numbers for one unit, from its HPB record(s). null if the data isn't loaded or is missing.
function extraValues(x) {
  const a = foodRecord(x.hpb), b = x.minus ? foodRecord(x.minus) : null;
  if (!a || (x.minus && !b)) return null;
  const out = {};
  for (const k of EXTRA_NUTS) {
    const va = a[k], vb = b ? b[k] : 0;
    out[k] = va == null || vb == null ? null : Math.max(0, (num(va) - num(vb)) * x.f);
  }
  return out;
}

// ---------- Open Food Facts (online fallback for packaged products) ----------
// Open Food Facts is edited by anyone, so every field is checked for type: a malformed product
// is skipped or tidied up instead of breaking the whole search.
const offStr = (v) => (typeof v === "string" ? v.trim().slice(0, 200) : typeof v === "number" ? String(v) : "");
function offToFood(p, code) {
  const n = p.nutriments && typeof p.nutriments === "object" ? p.nutriments : {};
  const hasServing = n["energy-kcal_serving"] != null && !!offStr(p.serving_size);
  const pick = (k) => { const v = hasServing ? n[k + "_serving"] : n[k + "_100g"]; return v == null || v === "" ? null : num(v); };
  let kcal = pick("energy-kcal");
  if (!kcal) { const kj = pick("energy"); if (kj) kcal = kj / 4.184; }
  const sodium = pick("sodium");
  return compactFood({
    id: "off" + (offStr(p.code).replace(/\D/g, "") || code || uid()), name: offStr(p.product_name) || offStr(p.product_name_en) || "Unnamed product", brand: offStr(p.brands).split(",")[0].trim(),
    serving: hasServing ? offStr(p.serving_size) : "100 g / ml", kcal, protein: pick("proteins"), carbs: pick("carbohydrates"),
    fat: pick("fat"), sugar: pick("sugars"), sodium: sodium == null ? null : sodium * 1000, category: "Packaged", source: "Open Food Facts", tier: "t",
    barcode: offStr(p.code).replace(/\D/g, "") || code,
  });
}

const OFF_FIELDS = "code,product_name,product_name_en,brands,serving_size,nutriments";
async function lookupBarcode(code) {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`);
  if (!res.ok && res.status !== 404) throw new Error("lookup failed");
  const data = await res.json();
  if (data?.status !== 1 || !data.product || typeof data.product !== "object") return null;
  const f = offToFood(data.product, code);
  return f.kcal > 0 ? f : null;
}

async function searchOnline(query) {
  const box = $("#online");
  if (!box) return;
  box.innerHTML = '<div class="spinner"></div>';
  const base = `https://world.openfoodfacts.org/cgi/search.pl?search_simple=1&action=process&json=1&page_size=25&fields=${OFF_FIELDS}&search_terms=${encodeURIComponent(query)}`;
  try {
    const list = (d) => (Array.isArray(d?.products) ? d.products.filter((x) => x && typeof x === "object") : []);
    let products = list(await (await fetch(base + "&tagtype_0=countries&tag_contains_0=contains&tag_0=singapore")).json());
    if (products.length < 5) products = products.concat(list(await (await fetch(base)).json()));
    const seen = new Set();
    const foods = products.map((p) => offToFood(p)).filter((f) => f.kcal > 0 && !seen.has(f.id) && seen.add(f.id));
    if (!$("#online")) return;
    if (!foods.length) { box.innerHTML = '<p class="muted">No online matches.</p>'; return; }
    const offset = pickList.length;
    pickList = pickList.concat(foods);
    box.innerHTML = `<div class="section-label">Online · Open Food Facts</div><ul class="results">${foods.map((f, i) => resultItem(f, offset + i)).join("")}</ul>`;
  } catch {
    if ($("#online")) box.innerHTML = '<p class="muted">Couldn\'t reach the online database. Check your connection.</p>';
  }
}

// ---------- Barcode scanner (runs on the phone; images are never stored or uploaded) ----------
const cam = { stream: null, controls: null, raf: 0, done: false };
let zxingReader = null;

async function getZxing() {
  if (!zxingReader) {
    const { BrowserMultiFormatReader } = await import("./vendor/zxing-browser.js");
    zxingReader = new BrowserMultiFormatReader();
  }
  return zxingReader;
}

function stopCamera() {
  cancelAnimationFrame(cam.raf);
  cam.raf = 0;
  try { cam.controls?.stop(); } catch { /* already stopped */ }
  cam.controls = null;
  cam.stream?.getTracks().forEach((t) => t.stop());
  cam.stream = null;
  const v = $("#scanVideo");
  if (v) v.srcObject = null;
}

async function startCamera(video, onCode) {
  cam.done = false;
  const found = (code) => { if (cam.done || !code) return; cam.done = true; stopCamera(); onCode(code); };
  const native = "BarcodeDetector" in window && (await window.BarcodeDetector.getSupportedFormats?.().catch(() => []) || []).includes("ean_13");
  if (native) {
    cam.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    video.srcObject = cam.stream;
    await video.play();
    const det = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] });
    const loop = async () => {
      if (cam.done || !cam.stream) return;
      try { const codes = await det.detect(video); if (codes.length) return found(codes[0].rawValue); } catch { /* keep trying */ }
      cam.raf = requestAnimationFrame(loop);
    };
    cam.raf = requestAnimationFrame(loop);
  } else {
    const reader = await getZxing();
    cam.controls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: "environment" } }, audio: false }, video, (result) => {
      if (result) found(result.getText());
    });
  }
}

async function decodePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    if ("BarcodeDetector" in window) {
      try {
        const bmp = await createImageBitmap(file);
        const codes = await new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] }).detect(bmp);
        bmp.close?.();
        if (codes.length) return codes[0].rawValue;
      } catch { /* fall back to ZXing */ }
    }
    const reader = await getZxing();
    const result = await reader.decodeFromImageUrl(url);
    return result?.getText() || null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url); // the photo is discarded straight away
  }
}

async function handleCode(code) {
  code = String(code).replace(/\D/g, "");
  if (code.length < 6) { toast("That doesn't look like a barcode number"); return; }
  const mine = (state.profile?.customFoods || []).find((f) => f.barcode === code);
  if (mine) { show("detail", { ...mine, tier: mine.tier || "u" }); return; }
  const body = $("#sheetBody");
  try { await loadPackaged(); } catch { /* fall back to the online lookup */ }
  const local = foodDb.byBarcode.get(code);
  if (local) { show("detail", local); return; }
  body.innerHTML = `<div class="spinner"></div><p class="scan-status">Barcode ${esc(code)} found. Looking it up…</p>`;
  try {
    const food = await lookupBarcode(code);
    if (food) show("detail", food);
    else show("notFound", code);
  } catch {
    show("notFound", { code, offline: true });
  }
}

// ---------- History ----------
const hist = { range: "30", query: "" };
const RANGES = [["7", "7 days"], ["30", "30 days"], ["month", "This month"], ["year", "This year"], ["all", "All time"]];

function rangeDates(r) {
  const end = new Date(); const start = new Date();
  if (r === "month") start.setDate(1);
  else if (r === "year") { start.setMonth(0); start.setDate(1); }
  else if (r === "all") start.setFullYear(start.getFullYear() - HISTORY_YEARS);
  else start.setDate(start.getDate() - (Number(r) - 1));
  return [ymd(start), ymd(end)];
}

async function runHistory() {
  const out = $("#histOut");
  if (!out) return;
  out.innerHTML = '<div class="spinner"></div>';
  const [start, end] = rangeDates(hist.range);
  const q = hist.query.trim().toLowerCase();
  // Long ranges without a search use the monthly summaries for the totals, plus the last
  // few months in full for the day-by-day list. Searching still has to read every entry.
  const useSums = !q && daysBetween(parseYmd(start), parseYmd(end)) > 92;
  let days, sums = null;
  try {
    if (useSums) {
      const t = new Date();
      const recent = ymd(new Date(t.getFullYear(), t.getMonth() - 2, 1));
      [days, sums] = await Promise.all([loadRange(recent > start ? recent : start, end), loadSummaries()]);
      sums = sums.filter((sm) => sm.summaryOf >= monthOf(start) && sm.summaryOf <= monthOf(end));
    } else days = await loadRange(start, end);
  } catch (e) { console.error(e); out.innerHTML = '<p class="muted">Couldn\'t load your history. Check your connection.</p>'; return; }
  if (!$("#histOut")) return;
  const logged = days.filter(([, d]) => MEALS.some((m) => (d[m.id] || []).length));
  if (q) {
    const words = q.split(/\s+/);
    const hits = [];
    for (const [date, d] of logged) for (const m of MEALS) for (const e of d[m.id] || []) {
      const name = String(e.name).toLowerCase();
      if (words.every((w) => name.includes(w))) hits.push({ date, meal: m.id, e });
    }
    const t = totalsOf(hits.map((h) => h.e));
    const byDay = new Map();
    for (const h of hits) { if (!byDay.has(h.date)) byDay.set(h.date, []); byDay.get(h.date).push(h); }
    out.innerHTML = `
      <div class="stat-row">
        <div class="stat"><div class="k">Times</div><div class="v">${hits.length}</div></div>
        <div class="stat"><div class="k">Calories</div><div class="v">${fmt(t.kcal)} <small>kcal</small></div></div>
        <div class="stat"><div class="k">Sugar</div><div class="v">${fmt(t.sugar)} <small>g</small></div></div>
      </div>
      ${hits.length ? [...byDay.entries()].reverse().map(([date, list]) => `
        <div class="hist-day"><div class="hd">${esc(prettyDate(date, { weekday: "short", day: "numeric", month: "short", year: "numeric" }))}<span>${fmt(totalsOf(list.map((h) => h.e)).kcal)} kcal</span></div>
          <ul>${list.map((h) => `<li><span>${esc(mealName(h.meal))}: ${esc(h.e.name)}${num(h.e.qty) !== 1 ? ` × ${r1(num(h.e.qty))}` : ""}</span><span>${fmt(h.e.kcal * (num(h.e.qty) || 1))}</span></li>`).join("")}</ul></div>`).join("")
        : `<p class="muted">No foods matching “${esc(hist.query)}” in this period.</p>`}`;
    return;
  }
  const sumDays = sums ? sums.reduce((n, sm) => n + (sm.days || 0), 0) : 0;
  if (!logged.length && !sumDays) { out.innerHTML = '<p class="muted">Nothing logged in this period yet.</p>'; return; }
  const totals = logged.map(([date, d]) => [date, totalsOf(MEALS.flatMap((m) => d[m.id] || []))]);
  const nDays = sums ? sumDays : totals.length;
  const avg = (k) => (sums ? sums.reduce((s, sm) => s + (sm[k] || 0), 0) / Math.max(1, sumDays) : totals.reduce((s, [, t]) => s + t[k], 0) / totals.length);
  const g = goals();
  const counts = new Map();
  if (sums) { for (const sm of sums) for (const [name, n] of Object.entries(sm.foods || {})) counts.set(name, (counts.get(name) || 0) + n); }
  else for (const [, d] of logged) for (const m of MEALS) for (const e of d[m.id] || []) counts.set(e.name, (counts.get(e.name) || 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const showBars = !sums && totals.length > 1 && totals.length <= 92;
  const maxK = Math.max(g.kcal, ...totals.map(([, t]) => t.kcal));
  out.innerHTML = `
    <div class="stat-row">
      <div class="stat"><div class="k">Days logged</div><div class="v">${nDays}</div></div>
      <div class="stat"><div class="k">Avg calories</div><div class="v">${fmt(avg("kcal"))}</div></div>
      <div class="stat"><div class="k">Avg sugar</div><div class="v">${fmt(avg("sugar"))}<small>g</small></div></div>
    </div>
    ${showBars ? `<div class="daybars" aria-label="Calories per logged day">${totals.map(([date, t]) => `<i class="${t.kcal > g.kcal ? "over" : ""}" style="height:${Math.max(3, (t.kcal / maxK) * 100)}%" title="${esc(prettyDate(date))}: ${fmt(t.kcal)} kcal"></i>`).join("")}</div>
      <p class="note">Each bar is a logged day. Red bars went over your ${fmt(g.kcal)} kcal goal.</p>` : ""}
    <div class="section-label">Most eaten</div>
    <ul class="top-foods">${top.map(([name, n]) => `<li><span>${esc(name)}</span><span>${n}×</span></li>`).join("")}</ul>
    <div class="section-label">Day by day</div>
    ${totals.slice().reverse().slice(0, 60).map(([date, t]) => {
      const d = logged.find(([k]) => k === date)[1];
      return `<div class="hist-day"><div class="hd">${esc(prettyDate(date, { weekday: "short", day: "numeric", month: "short", year: "numeric" }))}<span>${fmt(t.kcal)} kcal · S ${fmt(t.sugar)}g</span></div>
        <ul>${MEALS.filter((m) => (d[m.id] || []).length).map((m) => `<li><span>${esc(m.name)}: ${esc(d[m.id].map((e) => e.name).join(", "))}</span><span>${fmt(totalsOf(d[m.id]).kcal)}</span></li>`).join("")}</ul></div>`;
    }).join("")}`;
}

// ---------- Statistics: spending and weight ----------
const stats = { tab: "spend" };
const spend = { period: "week", offset: 0, filter: "all" };
const wstat = { period: "week", offset: 0 };
const PERIODS = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"]];
const WPERIODS = [["week", "Week"], ["month", "Month"], ["90", "90 days"]];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const today0 = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
const daysBetween = (a, b) => Math.round((b - a) / 86400000);

// The selected period for a given offset (0 = the current one).
function periodRange(period, o) {
  const t = today0();
  if (period === "day") { const d = new Date(t); d.setDate(d.getDate() + o); return [d, d]; }
  if (period === "week") { const a = weekStart(t); a.setDate(a.getDate() + 7 * o); const b = new Date(a); b.setDate(a.getDate() + 6); return [a, b]; }
  if (period === "month") { const a = new Date(t.getFullYear(), t.getMonth() + o, 1); return [a, new Date(a.getFullYear(), a.getMonth() + 1, 0)]; }
  if (period === "90") { const b = new Date(t); b.setDate(b.getDate() + 90 * o); const a = new Date(b); a.setDate(b.getDate() - 89); return [a, b]; }
  const y = t.getFullYear() + o; return [new Date(y, 0, 1), new Date(y, 11, 31)];
}

function periodLabel(period, o, [a, b]) {
  const yr = (d) => (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "");
  if (period === "day") return o === 0 ? "Today" : o === -1 ? "Yesterday" : a.toLocaleDateString("en-SG", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  if (period === "week") return o === 0 ? "This week" : `${a.getDate()} ${MON[a.getMonth()]} – ${b.getDate()} ${MON[b.getMonth()]}${yr(b)}`;
  if (period === "month") return `${a.toLocaleDateString("en-SG", { month: "long" })} ${a.getFullYear()}`;
  if (period === "90") return o === 0 ? "Last 90 days" : `${a.getDate()} ${MON[a.getMonth()]}${yr(a)} – ${b.getDate()} ${MON[b.getMonth()]}${yr(b)}`;
  return String(a.getFullYear());
}

// A round number at or above v, for chart scales (1, 2, 2.5 or 5 × a power of ten).
function niceCeil(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v - 1e-9) return m * p;
  return 10 * p;
}
// Short money for chart labels: $7.90 → "$7.9", $12.40 → "$12", $1,250 → "$1.3k".
const moneyShort = (v) => (v >= 1000 ? `$${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : v >= 10 || Number.isInteger(v) ? `$${Math.round(v)}` : `$${v.toFixed(1)}`);

// Vertical bar chart with a price scale on the left and the amount above each bar.
function barChart(buckets, color) {
  const max = Math.max(0, ...buckets.map((b) => b.v));
  const top = niceCeil(max);
  const ticks = [0, top / 2, top];
  return `<div class="vchart">
    <div class="yaxis">${ticks.map((t) => `<span style="bottom:${(t / top) * 100}%">${moneyShort(t)}</span>`).join("")}</div>
    <div class="plot">
      ${ticks.map((t) => `<i class="grid" style="bottom:${(t / top) * 100}%"></i>`).join("")}
      <div class="cols">${buckets.map((b) => {
        const h = (b.v / top) * 100;
        const tag = b.jump ? "button" : "div";
        return `<${tag} class="col${b.on ? " on" : ""}"${b.jump ? ` data-jump="${b.jump}"` : ""} title="${esc(b.title || b.label)}: ${money(b.v)}">
          ${b.v > 0 ? `<em style="bottom:calc(${h}% + 2px)">${moneyShort(b.v)}</em>` : ""}
          <i style="height:${b.v > 0 ? Math.max(1.5, h) : 0}%;${color ? "background:" + color : ""}"></i>
          <span class="xl">${esc(b.label)}</span></${tag}>`;
      }).join("")}</div>
    </div>
  </div>`;
}

// Month view of weight: four bars (days 1–7, 8–14, 15–21, 22–end). Each bar uses every weight recorded
// that week: Average = the average of them all, Lowest = the lowest, Highest = the highest.
// The kg scale starts near the lowest value so small changes are visible.
function weightWeekBars(pts, a, b, mode) {
  const end = b.getDate();
  const weeks = [[1, 7], [8, 14], [15, 21], [22, end]].map(([d0, d1]) => {
    const all = pts.filter(([k]) => { const n = +k.slice(8, 10); return n >= d0 && n <= d1; })
      .flatMap(([, , r]) => [r.am, r.pm].filter((x) => x !== null));
    const vals = !all.length ? [] : mode === "low" ? [Math.min(...all)] : mode === "high" ? [Math.max(...all)] : all;
    const mid = new Date(a.getFullYear(), a.getMonth(), Math.min(d0 + 3, d1));
    const o = Math.round((weekStart(mid) - weekStart(today0())) / (7 * 86400000));
    return { label: `${d0}–${d1}`, v: vals.length ? vals.reduce((x, y) => x + y, 0) / vals.length : null, n: all.length, jump: mid <= today0() ? o : null };
  });
  const have = weeks.filter((w) => w.v !== null).map((w) => w.v);
  let lo = Math.min(...have), hi = Math.max(...have);
  if (hi - lo < 1) { const m = (hi + lo) / 2; lo = m - 0.5; hi = m + 0.5; }
  const step = [0.5, 1, 2, 5, 10, 20].find((st) => (hi - lo) / st <= 2) || 20;
  lo = Math.floor(lo / step) * step - step; hi = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let t = lo; t <= hi + 1e-9; t += step) ticks.push(Math.round(t * 10) / 10);
  const pct = (v) => ((v - lo) / (hi - lo)) * 100;
  return `<div class="vchart">
    <div class="yaxis">${ticks.map((t) => `<span style="bottom:${pct(t)}%">${t % 1 ? t.toFixed(1) : t}</span>`).join("")}</div>
    <div class="plot">
      ${ticks.map((t) => `<i class="grid" style="bottom:${pct(t)}%"></i>`).join("")}
      <div class="cols">${weeks.map((w) => {
        const tag = w.jump !== null ? "button" : "div";
        const h = w.v === null ? 0 : Math.max(2, pct(w.v));
        return `<${tag} class="col"${w.jump !== null ? ` data-wjump="${w.jump}"` : ""} title="${esc(w.label)}: ${w.v === null ? "no weight" : w1(w.v) + " kg, from " + w.n + " reading" + (w.n === 1 ? "" : "s")}">
          ${w.v !== null ? `<em style="bottom:calc(${h}% + 2px)">${w1(w.v)}</em>` : ""}
          <i style="height:${h}%"></i>
          <span class="xl">${esc(w.label)}</span></${tag}>`;
      }).join("")}</div>
    </div>
  </div>`;
}

async function runSpending() {
  const out = $("#spendOut");
  if (!out) return;
  const range = periodRange(spend.period, spend.offset);
  const [a, b] = range;
  const aKey = ymd(a), bKey = ymd(b);
  const isYear = spend.period === "year", isMonth = spend.period === "month";
  $("#spendLabel").textContent = periodLabel(spend.period, spend.offset, range);
  $("#spendNext").disabled = spend.offset >= 0;
  out.innerHTML = '<div class="spinner"></div>';
  // Day, Week and Month details read that period's entries. The Month and Year charts, and the
  // Year details, use the small monthly summaries instead of downloading every entry.
  let days = [], sums = [];
  try {
    [days, sums] = await Promise.all([isYear ? [] : loadRange(aKey, bKey), isYear || isMonth ? loadSummaries() : []]);
  } catch (e) { console.error(e); out.innerHTML = '<p class="muted">Couldn\'t load your spending. Check your connection.</p>'; return; }
  if (!$("#spendOut")) return;
  const passes = (ty) => spend.filter === "all" || ty === spend.filter;

  // Period totals: by type (all types), top foods and count (filtered), unpriced.
  const byTypeMap = {}, countMap = {}, foodMap = new Map();
  let unpriced = 0;
  const addFood = (name, v, n, ty) => { if (!passes(ty)) return; const f = foodMap.get(name) || { name, v: 0, n: 0 }; f.v += v; f.n += n; foodMap.set(name, f); };
  const entries = [];
  if (isYear) {
    for (const sm of sums) {
      if (sm.summaryOf.slice(0, 4) !== String(a.getFullYear())) continue;
      unpriced += sm.unpriced || 0;
      for (const [ty, v] of Object.entries(sm.spend || {})) { byTypeMap[ty] = (byTypeMap[ty] || 0) + v; countMap[ty] = (countMap[ty] || 0) + (sm.spendN?.[ty] || 0); }
      for (const [name, [v, n, ty]] of Object.entries(sm.sfoods || {})) addFood(name, v, n, ty);
    }
  } else {
    for (const [date, d] of days) for (const m of MEALS) for (const e of d[m.id] || []) {
      if (!hasPrice(e)) { unpriced++; continue; }
      const ty = spendType(e), p = num(e.price);
      byTypeMap[ty] = (byTypeMap[ty] || 0) + p; countMap[ty] = (countMap[ty] || 0) + 1;
      addFood(e.name, p, 1, ty);
      entries.push({ date, meal: m.id, price: p, type: ty });
    }
  }
  const byType = SPEND_TYPES.map((ty) => ({ ...ty, v: byTypeMap[ty.id] || 0, n: countMap[ty.id] || 0 })).filter((ty) => ty.v > 0).sort((p, q) => q.v - p.v);
  const allTotal = byType.reduce((s, ty) => s + ty.v, 0);
  const shown = byType.filter((ty) => passes(ty.id));
  const total = shown.reduce((s, ty) => s + ty.v, 0);
  const count = shown.reduce((s, ty) => s + ty.n, 0);
  const top = [...foodMap.values()].sort((p, q) => q.v - p.v).slice(0, 8);

  // Chart buckets
  const sumEntries = (pred) => entries.filter((x) => passes(x.type) && pred(x)).reduce((s, x) => s + x.price, 0);
  const sumMonths = (pred) => sums.filter((sm) => pred(sm.summaryOf)).reduce((s, sm) => s + Object.entries(sm.spend || {}).reduce((t, [ty, v]) => t + (passes(ty) ? v : 0), 0), 0);
  let buckets, chartTitle, avg = "";
  const t = today0(), todayK = todayKey();
  if (spend.period === "day") {
    chartTitle = "By meal";
    buckets = MEALS.map((m) => ({ label: m.name, v: sumEntries((x) => x.meal === m.id) }));
  } else if (spend.period === "week") {
    chartTitle = "By day";
    buckets = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(a); d.setDate(a.getDate() + i);
      const k = ymd(d);
      buckets.push({ label: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()], title: prettyDate(k), v: sumEntries((x) => x.date === k), on: k === todayK,
        jump: d <= t ? `day:${daysBetween(t, d)}` : "" });
    }
    avg = `avg ${money(total / 7)} a day`;
  } else if (isMonth) {
    const y = a.getFullYear();
    chartTitle = `Every month of ${y}`;
    buckets = MON.map((label, i) => {
      const key = `${y}-${String(i + 1).padStart(2, "0")}`;
      const o = (y - t.getFullYear()) * 12 + (i - t.getMonth());
      // The selected month's bar uses its full entries, so it always matches the total above.
      const v = i === a.getMonth() ? total : sumMonths((m) => m === key);
      return { label: label.charAt(0), title: `${label} ${y}`, v, on: i === a.getMonth(), jump: o <= 0 ? `month:${o}` : "" };
    });
    const ytd = buckets.filter((bk, i) => new Date(y, i, 1) <= t);
    if (ytd.length) avg = `avg ${money(ytd.reduce((s, bk) => s + bk.v, 0) / ytd.length)} a month`;
  } else {
    chartTitle = "Every year";
    const years = sums.map((sm) => +sm.summaryOf.slice(0, 4));
    const cur = t.getFullYear();
    let y0 = Math.min(cur - 2, a.getFullYear(), ...years);
    y0 = Math.max(y0, cur - 9);
    buckets = [];
    for (let y = y0; y <= cur; y++) buckets.push({ label: String(y), title: String(y), v: sumMonths((m) => m.startsWith(y + "-")), on: y === a.getFullYear(), jump: `year:${y - cur}` });
  }
  const filterColor = spend.filter === "all" ? "" : SPEND_TYPES.find((x) => x.id === spend.filter).color;
  const hasChart = buckets.some((bk) => bk.v > 0);

  $("#spendTotal").textContent = money(total);
  $("#spendSub").textContent = `${spend.filter === "all" ? "" : spendTypeName(spend.filter) + " · "}${count} item${count === 1 ? "" : "s"} with a price`;
  out.innerHTML = `
    ${hasChart ? `<div class="card-box"><div class="box-head"><span>${esc(chartTitle)}</span><small>${esc(avg)}</small></div>${barChart(buckets, filterColor)}
      ${buckets.some((bk) => bk.jump) ? '<p class="chart-hint">Tap a bar to open that ' + (spend.period === "week" ? "day" : spend.period) + ".</p>" : ""}</div>` : ""}
    ${!byType.length ? `<p class="muted">No prices logged ${spend.period === "day" ? "on this day" : "in this period"}. Add a price when you log food, or tap a logged food to add one.</p>` : `
    <div class="card-box">
      <div class="box-head"><span>By type of food</span><small>tap to filter</small></div>
      <div class="type-stack">${byType.map((ty) => `<i style="flex:${ty.v};background:${ty.color};opacity:${passes(ty.id) ? 1 : 0.25}"></i>`).join("")}</div>
      <div class="type-list">${byType.map((ty) => `<button data-type="${ty.id}" class="${passes(ty.id) ? "" : "dim"}">
        <span class="tn"><i style="background:${ty.color}"></i>${esc(ty.name)}</span><span class="tv">${money(ty.v)}</span>
        <span class="tt"><i style="width:${(ty.v / allTotal) * 100}%;background:${ty.color}"></i></span>
        <span class="ts">${Math.round((ty.v / allTotal) * 100)}% · ${ty.n} item${ty.n === 1 ? "" : "s"}</span></button>`).join("")}</div>
    </div>
    <div class="section-label">Top spends</div>
    ${top.length ? `<ul class="top-foods">${top.map((f) => `<li><span>${esc(f.name)}${f.n > 1 ? ` <small>× ${f.n}</small>` : ""}</span><span>${money(f.v)}</span></li>`).join("")}</ul>` : '<p class="muted">Nothing of this type in this period.</p>'}`}
    ${unpriced ? `<p class="note">${unpriced} logged item${unpriced === 1 ? "" : "s"} in this period ha${unpriced === 1 ? "s" : "ve"} no price and ${unpriced === 1 ? "isn't" : "aren't"} counted. Tap a food on the main screen to add its price.</p>` : ""}
    ${byType.length ? '<p class="note">The type of food is guessed from where the food comes from. To change it, tap the food on the main screen and pick a different type.</p>' : ""}`;
}

// Weight line chart with a kg scale on the left.
function weightChart(pts, a, b, period) {
  const W = 340, H = 170, L = 40, R = 10, T = 18, B = 22;
  const vals = pts.flatMap((p) => [p[1], ...(p[2] ? [p[2].am, p[2].pm].filter((v) => v !== null) : [])]);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 2) { const mid = (hi + lo) / 2; lo = mid - 1; hi = mid + 1; }
  const step = [0.5, 1, 2, 5, 10, 20].find((s) => (hi - lo) / s <= 4) || 20;
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const span = Math.max(1, daysBetween(a, b));
  const x = (k) => L + (daysBetween(a, parseYmd(k)) / span) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [];
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 10) / 10);
  const xl = [];
  if (period === "week") for (let i = 0; i < 7; i++) { const d = new Date(a); d.setDate(a.getDate() + i); xl.push([ymd(d), ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]]); }
  else if (period === "month") for (const n of [1, 8, 15, 22, 29]) { const d = new Date(a.getFullYear(), a.getMonth(), n); if (d <= b) xl.push([ymd(d), String(n)]); }
  else { const d = new Date(a.getFullYear(), a.getMonth() + 1, 1); for (; d <= b; d.setMonth(d.getMonth() + 1)) xl.push([ymd(d), MON[d.getMonth()]]); }
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(" ");
  return `<svg class="w-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight chart">
    ${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)" stroke-width="1"/><text x="${L - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end" class="ax">${v % 1 ? v.toFixed(1) : v}</text>`).join("")}
    ${xl.map(([k, l]) => `<text x="${x(k).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="ax">${l}</text>`).join("")}
    ${pts.flatMap((p) => (p[2] && p[2].am !== null && p[2].pm !== null ? [p[2].am, p[2].pm] : []).map((v) => `<circle cx="${x(p[0]).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.5" fill="var(--purple-2)" opacity=".45"/>`)).join("")}
    ${pts.length > 1 ? `<path d="${line}" fill="none" stroke="var(--purple)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>` : ""}
    ${pts.map((p) => `<circle cx="${x(p[0]).toFixed(1)}" cy="${y(p[1]).toFixed(1)}" r="${period === "90" ? 3 : 4}" fill="var(--card)" stroke="var(--purple)" stroke-width="2"><title>${esc(prettyDate(p[0]))}: ${w1(p[1])} kg</title></circle>`).join("")}
    ${period === "week" ? pts.map((p) => `<text x="${x(p[0]).toFixed(1)}" y="${(y(p[1]) - 9).toFixed(1)}" text-anchor="middle" class="pv">${w1(p[1])}</text>`).join("") : ""}
  </svg>`;
}

async function runWeightStats() {
  const out = $("#wsOut");
  if (!out) return;
  const range = periodRange(wstat.period, wstat.offset);
  const [a, b] = range;
  $("#wsLabel").textContent = periodLabel(wstat.period, wstat.offset, range);
  $("#wsNext").disabled = wstat.offset >= 0;
  out.innerHTML = '<div class="spinner"></div>';
  let days;
  try { days = await loadRange(ymd(a), ymd(b)); } catch (e) { console.error(e); out.innerHTML = '<p class="muted">Couldn\'t load your readings. Check your connection.</p>'; return; }
  if (!$("#wsOut")) return;
  const mode = weightMode();
  const pts = days.filter(([, d]) => hasWeight(d)).map(([k, d]) => [k, dailyWeight(d, mode), readings(d)]);
  // Change only uses readings inside this chart: latest minus first. With none or one reading it's 0.
  const first = pts[0], last = pts[pts.length - 1];
  const change = pts.length > 1 ? Math.round((last[1] - first[1]) * 10) / 10 : 0;
  const dm = (k) => prettyDate(k, { day: "numeric", month: "short" });
  const changeFrom = pts.length > 1 ? `${dm(first[0])} → ${last[0] === todayKey() ? "today" : dm(last[0])}` : pts.length ? "Only one reading" : "No readings yet";
  const avgW = pts.length ? pts.reduce((s, p) => s + p[1], 0) / pts.length : 0;
  out.innerHTML = `
    <div class="stat-row">
      <div class="stat"><div class="k">Latest</div><div class="v">${pts.length ? `${w1(last[1])}<small>kg</small>` : "–"}</div></div>
      <div class="stat"><div class="k">Change</div><div class="v">${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change).toFixed(1)}<small>kg</small></div><div class="k2">${esc(changeFrom)}</div></div>
      <div class="stat"><div class="k">Average</div><div class="v">${pts.length ? `${w1(avgW)}<small>kg</small>` : "–"}</div></div>
    </div>
    ${!pts.length ? `<p class="muted">No weight logged ${wstat.period === "week" ? "this week" : "in this period"} yet. Log it from the Weight card on the main screen.</p>` : `
    ${wstat.period === "month"
      ? `<div class="card-box"><div class="box-head"><span>${{ avg: "Average weight each week", low: "Lowest weight each week", high: "Highest weight each week" }[mode]}</span><small>kg</small></div>${weightWeekBars(pts, a, b, mode)}<p class="chart-hint">Tap a bar to open that week.</p></div>`
      : `<div class="card-box">${weightChart(pts, a, b, wstat.period)}</div>`}
    <ul class="top-foods w-list" style="margin-top:12px">${pts.slice().reverse().slice(0, 14).map(([k, v, r]) => `<li><span>${esc(prettyDate(k, { weekday: "short", day: "numeric", month: "short" }))}<small>${r.am !== null ? `Day ${w1(r.am)}` : ""}${r.am !== null && r.pm !== null ? " · " : ""}${r.pm !== null ? `Night ${w1(r.pm)}` : ""}</small></span><span>${w1(v)} kg</span></li>`).join("")}</ul>
    <p class="note">${pts.length} day${pts.length === 1 ? "" : "s"} with a weight in this period. Each day counts as ${WMODE_TEXT[mode]}. Change compares the first and latest day in this chart.</p>`}`;
}

function renderStatTab(body) {
  body.querySelectorAll("#statTabs button").forEach((x) => x.classList.toggle("on", x.dataset.tab === stats.tab));
  const box = $("#statBody", body);
  const seg = (list, cur, id) => `<div class="seg" id="${id}" style="grid-template-columns:repeat(${list.length},1fr)">${list.map(([k, l]) => `<button data-period="${k}" class="${k === cur ? "on" : ""}">${l}</button>`).join("")}</div>`;
  if (stats.tab === "weight") {
    box.innerHTML = `
      ${seg(WPERIODS, wstat.period, "wsPeriod")}
      <div class="chips w-modes" id="wsMode"><span>Each day counts as:</span>${WMODES.map(([k, l]) => `<button data-mode="${k}" class="${k === weightMode() ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="spend-hero"><div class="spend-nav"><button id="wsPrev" aria-label="Previous">‹</button><span id="wsLabel"></span><button id="wsNext" aria-label="Next">›</button></div></div>
      <div id="wsOut"></div>`;
    $("#wsPeriod", box).addEventListener("click", (e) => {
      const b = e.target.closest("[data-period]");
      if (!b) return;
      wstat.period = b.dataset.period; wstat.offset = 0;
      box.querySelectorAll("#wsPeriod button").forEach((x) => x.classList.toggle("on", x === b));
      runWeightStats();
    });
    $("#wsMode", box).addEventListener("click", (e) => {
      const b = e.target.closest("[data-mode]");
      if (!b || b.dataset.mode === weightMode()) return;
      box.querySelectorAll("#wsMode button").forEach((x) => x.classList.toggle("on", x === b));
      updateProfile({ weightMode: b.dataset.mode }).catch(() => {});
      if (state.profile) state.profile.weightMode = b.dataset.mode;
      runWeightStats();
      renderWeight();
    });
    $("#wsOut", box).addEventListener("click", (e) => {
      const j = e.target.closest("[data-wjump]");
      if (!j) return;
      wstat.period = "week"; wstat.offset = +j.dataset.wjump;
      box.querySelectorAll("#wsPeriod button").forEach((x) => x.classList.toggle("on", x.dataset.period === "week"));
      runWeightStats();
    });
    $("#wsPrev", box).addEventListener("click", () => { wstat.offset--; runWeightStats(); });
    $("#wsNext", box).addEventListener("click", () => { if (wstat.offset < 0) { wstat.offset++; runWeightStats(); } });
    runWeightStats();
    return;
  }
  box.innerHTML = `
    ${seg(PERIODS, spend.period, "spendPeriod")}
    <div class="spend-hero">
      <div class="spend-nav"><button id="spendPrev" aria-label="Previous">‹</button><span id="spendLabel"></span><button id="spendNext" aria-label="Next">›</button></div>
      <div class="spend-total" id="spendTotal">$0.00</div>
      <div class="spend-sub" id="spendSub"></div>
    </div>
    <div class="chips" id="spendFilter">${[{ id: "all", name: "All" }, ...SPEND_TYPES].map((ty) => `<button data-type="${ty.id}" class="${ty.id === spend.filter ? "on" : ""}">${esc(ty.name)}</button>`).join("")}</div>
    <div id="spendOut"></div>`;
  const setFilter = (id) => {
    spend.filter = spend.filter === id && id !== "all" ? "all" : id;
    box.querySelectorAll("#spendFilter button").forEach((x) => x.classList.toggle("on", x.dataset.type === spend.filter));
    runSpending();
  };
  const setPeriod = (p, o) => {
    spend.period = p; spend.offset = o;
    box.querySelectorAll("#spendPeriod button").forEach((x) => x.classList.toggle("on", x.dataset.period === p));
    runSpending();
  };
  $("#spendPeriod", box).addEventListener("click", (e) => { const b = e.target.closest("[data-period]"); if (b) setPeriod(b.dataset.period, 0); });
  $("#spendPrev", box).addEventListener("click", () => { spend.offset--; runSpending(); });
  $("#spendNext", box).addEventListener("click", () => { if (spend.offset < 0) { spend.offset++; runSpending(); } });
  $("#spendFilter", box).addEventListener("click", (e) => { const b = e.target.closest("[data-type]"); if (b) setFilter(b.dataset.type); });
  $("#spendOut", box).addEventListener("click", (e) => {
    const j = e.target.closest("[data-jump]");
    if (j) { const [p, o] = j.dataset.jump.split(":"); setPeriod(p, +o); return; }
    const b = e.target.closest("[data-type]");
    if (b) setFilter(b.dataset.type);
  });
  runSpending();
}

// ---------- Views (bottom sheet) ----------
const VIEWS = {
  add(body) {
    $("#sheetTitle").textContent = "Log a meal";
    renderMealTabs(true);
    const order = foodDb.info?.categories || [...new Set(foodDb.items.map((f) => f.category))];
    const cats = ["All"];
    if ((state.profile?.favorites || []).length) cats.push("Favourites");
    if ((state.profile?.customFoods || []).length) cats.push("My foods");
    cats.push(...order);
    if (!cats.includes(activeCategory)) activeCategory = "All";
    const prevKey = shiftDay(ymd(state.selectedDate), -1);
    const prevMeal = dayData(prevKey)[sheet.meal];
    const repeat = prevMeal.length
      ? `<button class="repeat" data-act="repeat" data-from="${prevKey}">${ICON.repeat}<span><b>Same as ${esc(relDay(prevKey) === "today" || relDay(prevKey) === "yesterday" ? relDay(prevKey) + "'s" : prettyDate(prevKey))} ${esc(mealName(sheet.meal).toLowerCase())}</b><small>${prevMeal.length} item${prevMeal.length > 1 ? "s" : ""} · ${fmt(totalsOf(prevMeal).kcal)} kcal · ${esc(prevMeal.map((e) => e.name).join(", ").slice(0, 70))}</small></span></button>`
      : "";
    body.innerHTML = `
      <div class="modes modes-3">
        <button class="mode" data-act="scan">${ICON.barcode}<b>Scan</b><span>Barcode</span></button>
        <button class="mode" data-act="quick">${ICON.bolt}<b>Quick add</b><span>Just calories</span></button>
        <button class="mode" data-act="custom">${ICON.pen}<b>Manual</b><span>Full details</span></button>
      </div>
      ${repeat}
      <div class="search">${ICON.search}<input id="q" type="search" placeholder="Search food, drinks, brands" autocomplete="off" enterkeyhint="search" aria-label="Search foods"></div>
      <div class="chips" id="chips">${cats.map((c) => `<button data-cat="${esc(c)}" class="${c === activeCategory ? "on" : ""}">${esc(c)}</button>`).join("")}</div>
      <div id="resultsWrap"></div>`;
    const input = $("#q", body);
    let t;
    const update = () => renderResults(input.value);
    input.addEventListener("input", () => { clearTimeout(t); t = setTimeout(update, 120); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { input.blur(); update(); } });
    $("#chips", body).addEventListener("click", (e) => {
      const b = e.target.closest("[data-cat]");
      if (!b) return;
      activeCategory = b.dataset.cat;
      body.querySelectorAll("#chips button").forEach((x) => x.classList.toggle("on", x === b));
      update();
    });
    update();
  },

  quick(body) {
    $("#sheetTitle").textContent = "Quick add";
    renderMealTabs(true);
    body.innerHTML = `
      <div class="form">
        <div class="field full"><label for="qaKcal">Calories (kcal)</label><input id="qaKcal" type="number" inputmode="decimal" min="0" step="any" placeholder="e.g. 450"></div>
        <div class="field full"><label for="qaName">What was it? (optional)</label><input id="qaName" type="text" autocomplete="off" placeholder="e.g. Office snacks"></div>
        <div class="field"><label for="qaP">Protein g (optional)</label><input id="qaP" type="number" inputmode="decimal" min="0" step="any"></div>
        <div class="field"><label for="qaC">Carbs g (optional)</label><input id="qaC" type="number" inputmode="decimal" min="0" step="any"></div>
        <div class="field"><label for="qaF">Fat g (optional)</label><input id="qaF" type="number" inputmode="decimal" min="0" step="any"></div>
        <div class="field"><label for="qaS">Sugar g (optional)</label><input id="qaS" type="number" inputmode="decimal" min="0" step="any"></div>
        ${priceField("qaPrice")}
      </div>
      <button class="primary" id="qaAdd">Add to ${mealName(sheet.meal)}</button>`;
    setTimeout(() => $("#qaKcal")?.focus(), 250);
    $("#qaAdd", body).addEventListener("click", () => {
      const v = (id) => $("#" + id, body).value.trim();
      if (v("qaKcal") === "" || num(v("qaKcal")) <= 0) return toast("Enter the calories");
      const price = readPrice(v("qaPrice"));
      if (price === undefined) return toast("Check the price");
      addEntry(sheet.meal, { name: v("qaName") || "Quick add", serving: "1 serving", category: "Quick add", source: "Your entry", tier: "u",
        kcal: v("qaKcal"), protein: v("qaP"), carbs: v("qaC"), fat: v("qaF"), sugar: v("qaS") === "" ? null : v("qaS"), sodium: null }, 1, price);
      closeSheet();
      toast(`Added to ${mealName(sheet.meal)}`);
    });
  },

  scan(body) {
    $("#sheetTitle").textContent = "Scan a barcode";
    renderMealTabs(true);
    body.innerHTML = `
      <div class="scanner"><video id="scanVideo" playsinline muted></video><div class="frame"></div></div>
      <p class="scan-status" id="scanStatus">Starting the camera…</p>
      <div class="row2">
        <button class="secondary" data-act="photo">Take a photo instead</button>
        <button class="secondary" data-act="custom">Enter manually</button>
      </div>
      <form class="barcode-form" id="codeForm"><input id="codeInput" inputmode="numeric" autocomplete="off" placeholder="Or type the barcode number" aria-label="Barcode number"><button type="submit">Look up</button></form>
      <p class="note">The camera picture stays on your phone and is never saved. Only the barcode number is sent to Open Food Facts to look up the product.</p>`;
    $("#codeForm", body).addEventListener("submit", (e) => { e.preventDefault(); stopCamera(); handleCode($("#codeInput", body).value); });
    if (!navigator.mediaDevices?.getUserMedia) {
      $("#scanStatus", body).textContent = "This browser can't open the camera here. Take a photo of the barcode or type its number.";
      return;
    }
    startCamera($("#scanVideo", body), handleCode).then(() => {
      if ($("#scanStatus")) $("#scanStatus").textContent = "Point the camera at the barcode.";
    }).catch((e) => {
      console.error(e);
      if ($("#scanStatus")) $("#scanStatus").textContent = e?.name === "NotAllowedError"
        ? "Camera access is blocked. Allow camera access for this site in your browser settings, or take a photo instead."
        : "Couldn't start the camera. Take a photo of the barcode or type its number.";
    });
  },

  notFound(body, arg) {
    const code = typeof arg === "string" ? arg : arg.code;
    $("#sheetTitle").textContent = "Product not found";
    renderMealTabs(true);
    body.innerHTML = `
      <p class="scan-status">${arg.offline ? "Couldn't reach the product database. Check your connection." : `Barcode <b>${esc(code)}</b> isn't in the free product database yet.`}</p>
      <p class="note" style="text-align:center">Enter it once from the nutrition label and it's saved to My foods. Next time you scan this barcode it fills in by itself.</p>
      <button class="primary" data-act="custom-barcode" data-code="${esc(code)}">Enter it from the label</button>
      <button class="secondary" data-act="scan">Scan again</button>`;
  },

  detail(body, food) {
    $("#sheetTitle").textContent = "Add to " + mealName(sheet.meal);
    renderMealTabs(true);
    const portions = [{ label: food.serving, q: 1 }];
    if (food.grams && Array.isArray(food.alt)) for (const [label, g] of food.alt) if (g > 0) portions.push({ label, q: g / food.grams });
    portions.push({ label: "Small (¾ portion)", q: 0.75 }, { label: "Upsized / large (1½ portions)", q: 1.5 }, { label: "Double portion (2×)", q: 2 });
    if (food.grams) portions.push({ label: "Custom amount in grams / ml", q: "custom" });
    const fav = isFavourite(food);
    const tier = food.tier || "u";
    body.innerHTML = `
      <div class="detail-card">
        <div class="d-head"><h4>${esc(food.name)}</h4>
          <button class="star${fav ? " on" : ""}" id="favBtn" aria-pressed="${fav}" aria-label="${fav ? "Remove from" : "Add to"} favourites">${ICON.star}</button></div>
        ${food.brand && !food.name.toLowerCase().includes(food.brand.toLowerCase()) ? `<div class="src">${esc(food.brand)}</div>` : ""}
        <div class="srcline"><span class="tier tier-${esc(tier)}">${esc(TIER_LABEL[tier] || "")}</span> <span>${esc(food.source || "")}${food.srcNote ? " · " + esc(food.srcNote) : ""}</span></div>
        <div class="big-kcal"><span id="dk">${fmt(food.kcal)}</span> <small>kcal</small></div>
        <div class="macro-row" id="dm"></div>
        <div class="field" style="margin-top:14px"><label for="portion">Portion</label>
          <select id="portion" class="sel">${portions.map((p, i) => `<option value="${i}">${esc(p.label)}</option>`).join("")}</select></div>
        <div class="field" id="gramsWrap" hidden style="margin-top:10px"><label for="grams">Amount (g / ml)</label><input id="grams" type="number" inputmode="decimal" min="1" step="any" value="${esc(food.grams || "")}"></div>
        <div class="qty">
          <span class="q-label">Servings</span>
          <div class="stepper">
            <button data-step="-0.5" aria-label="Fewer servings">−</button>
            <input id="qty" type="number" inputmode="decimal" min="0.1" step="0.5" value="1" aria-label="Servings">
            <button data-step="0.5" aria-label="More servings">+</button>
          </div>
        </div>
        <div id="exBox"></div>
        <div style="margin-top:12px">${priceField("dPrice")}</div>
        <button class="primary" id="addBtn">Add to ${mealName(sheet.meal)}</button>
      </div>
      ${tier === "e" ? `<p class="note">There's no official nutrition data for this item, so these numbers are an estimate. You can change them after logging by tapping the entry.</p>` : ""}
      ${tier === "t" ? `<p class="note">From the product's nutrition label, entered by Open Food Facts volunteers. If anything looks off, check the pack and edit the entry after logging.</p>` : ""}
      ${food.sugar == null && tier !== "u" ? `<p class="note">Sugar isn't published by this source, so it isn't counted in your sugar total.</p>` : ""}
      <button class="link-btn" data-act="about-data">About the food data</button>`;
    const qty = $("#qty", body), sel = $("#portion", body), gramsIn = $("#grams", body);
    const portionQ = () => { const p = portions[+sel.value]; return p.q === "custom" ? num(gramsIn.value) / (food.grams || 1) : p.q; };
    const mult = () => portionQ() * num(qty.value);
    // Extras chosen for this dish: { extraId: count }, per serving.
    const exCount = {};
    const chosen = () => EXTRAS.filter((x) => exCount[x.id] > 0).map((x) => ({ x, n: exCount[x.id], v: extraValues(x) })).filter((c) => c.v);
    // Nutrition of one serving of the dish as chosen (portion + extras). A value stays unknown ("–")
    // only if the dish itself doesn't publish it.
    const perServing = () => {
      const q = portionQ(), out = {};
      for (const k of EXTRA_NUTS) {
        if (food[k] == null) { out[k] = null; continue; }
        out[k] = num(food[k]) * q + chosen().reduce((s, c) => s + (c.v[k] == null ? 0 : c.v[k] * c.n), 0);
      }
      return out;
    };
    const paint = () => {
      $("#gramsWrap", body).hidden = portions[+sel.value].q !== "custom";
      const n = num(qty.value), v = perServing();
      $("#dk", body).textContent = fmt(v.kcal * n);
      $("#dm", body).innerHTML = [["Protein", "protein", "g"], ["Carbs", "carbs", "g"], ["Fat", "fat", "g"], ["Sugar", "sugar", "g"], ["Sodium", "sodium", "mg"]]
        .map(([k, key, u]) => `<div><div class="k">${k}</div><div class="v">${v[key] == null ? "–" : fmt(v[key] * n) + (u === "g" ? "g" : "")}</div></div>`).join("");
    };
    const exInfo = extrasFor(food);
    const exRow = (x) => {
      const v = extraValues(x);
      if (!v) return "";
      const c = exCount[x.id] || 0;
      return `<div class="ex-row${c ? " on" : ""}" data-ex="${x.id}">
        <div class="ex-name"><b>${esc(x.name)}</b><small>${esc(x.unit)} · ${fmt(v.kcal)} kcal</small></div>
        <div class="ex-step"><button data-exstep="-1" aria-label="One less ${esc(x.name)}"${c ? "" : " disabled"}>−</button><span aria-live="polite">${c}</span><button data-exstep="1" aria-label="Add ${esc(x.name)}"${c >= 9 ? " disabled" : ""}>+</button></div></div>`;
    };
    const renderExtras = () => {
      const box = $("#exBox", body);
      if (!box || !exInfo) return;
      const open = box.querySelector("#exAll") ? !box.querySelector("#exAll").hidden : false;
      const first = exInfo.first.map((id) => EXTRAS.find((x) => x.id === id)).filter(Boolean);
      const rest = EXTRAS.filter((x) => !exInfo.first.includes(x.id));
      const groups = [...new Set(rest.map((x) => x.g))];
      const picked = chosen();
      box.innerHTML = `<div class="extras">
        <div class="ex-head"><b>Extras</b><span>${picked.length ? `+${fmt(picked.reduce((s, c) => s + c.v.kcal * c.n, 0))} kcal per serving` : "Added more rice, an egg…? Add it here"}</span></div>
        ${first.map(exRow).join("")}
        <button class="ex-more" id="exMore" aria-expanded="${open}" aria-controls="exAll"><span>${open ? "Show fewer extras" : `More extras <small>${rest.filter((x) => extraValues(x)).length} more</small>`}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
        <div id="exAll"${open ? "" : " hidden"}>${groups.map((g) => `<div class="ex-group">${esc(g)}</div>${rest.filter((x) => x.g === g).map(exRow).join("")}`).join("")}</div>
        <p class="note" style="margin-top:8px">Each extra uses HPB's own figures for that item.</p></div>`;
    };
    if (exInfo) {
      $("#exBox", body).addEventListener("click", (e) => {
        if (e.target.closest("#exMore")) { const all = $("#exAll", body); all.hidden = !all.hidden; renderExtras(); return; }
        const b = e.target.closest("[data-exstep]");
        if (!b) return;
        const id = b.closest("[data-ex]").dataset.ex;
        if (!EXTRAS.some((x) => x.id === id)) return;
        exCount[id] = Math.min(9, Math.max(0, (exCount[id] || 0) + Number(b.dataset.exstep)));
        renderExtras(); paint();
      });
      renderExtras();
    }
    body.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => { qty.value = Math.max(0.5, r1(num(qty.value) + num(b.dataset.step))); paint(); }));
    qty.addEventListener("input", paint);
    sel.addEventListener("change", paint);
    gramsIn.addEventListener("input", paint);
    $("#favBtn", body).addEventListener("click", (e) => {
      const on = toggleFavourite(food);
      e.currentTarget.classList.toggle("on", on);
      e.currentTarget.setAttribute("aria-pressed", on);
      toast(on ? "Added to favourites" : "Removed from favourites");
    });
    $("#addBtn", body).addEventListener("click", () => {
      const m = mult();
      if (!(m > 0)) return toast("Enter how much you had");
      const price = readPrice($("#dPrice", body).value);
      if (price === undefined) return toast("Check the price");
      const picked = chosen();
      if (picked.length) {
        // Logged as one entry: a serving is the dish at the chosen portion plus its extras.
        const v = perServing(), p = portions[+sel.value];
        const portionLabel = p.q === "custom" ? `${fmt(num(gramsIn.value))}g` : p.label;
        const list = picked.map((c) => (c.n > 1 ? `${c.n}× ` : "") + c.x.name.toLowerCase()).join(", ");
        const withExtras = { ...food, ...v, name: `${food.name} + ${list}`.slice(0, 200), serving: `${portionLabel} + extras`.slice(0, 120),
          extras: picked.map((c) => ({ id: c.x.id, name: c.x.name, unit: c.x.unit, n: c.n })) };
        addEntry(sheet.meal, withExtras, num(qty.value), price, undefined, food);
      } else addEntry(sheet.meal, food, m, price);
      closeSheet();
      toast(`Added to ${mealName(sheet.meal)}`);
    });
    paint();
  },

  editEntry(body, ref) {
    const [mealId, id] = ref.split(":");
    const e = findEntry(mealId, id);
    if (!e) { closeSheet(); return; }
    $("#sheetTitle").textContent = "Edit entry";
    renderMealTabs(true);
    const f = (fid, label, val, cls = "", text = false) => `<div class="field ${cls}"><label for="${fid}">${label}</label><input id="${fid}" ${text ? 'type="text"' : 'type="number" inputmode="decimal" min="0" step="any"'} value="${esc(val ?? "")}"></div>`;
    body.innerHTML = `
      <p class="note" style="margin-top:0">Tap a meal above to move this entry. Values are for one serving${Array.isArray(e.extras) && e.extras.length ? ", including the extras" : ""}.</p>
      ${Array.isArray(e.extras) && e.extras.length ? `<p class="note ex-incl">Extras in each serving: ${e.extras.map((x) => `${num(x.n) > 1 ? num(x.n) + "× " : ""}${esc(String(x.name || ""))} (${esc(String(x.unit || ""))})`).join(", ")}</p>` : ""}
      <div class="form">
        ${f("eName", "Name", e.name, "full", true)}
        ${f("eServing", "Serving", e.serving, "full", true)}
        ${f("eQty", "Servings", e.qty || 1)}
        ${f("eKcal", "Calories (kcal)", e.kcal)}
        ${f("eP", "Protein (g)", e.protein)}
        ${f("eC", "Carbs (g)", e.carbs)}
        ${f("eF", "Fat (g)", e.fat)}
        ${f("eS", "Sugar (g)", e.sugar)}
        ${f("eNa", "Sodium (mg)", e.sodium)}
        ${priceField("ePrice", hasPrice(e) ? num(e.price).toFixed(2) : "")}
        <div class="field"><label for="eType">Type of food</label><select id="eType" class="sel">${SPEND_TYPES.map((t) => `<option value="${t.id}"${t.id === spendType(e) ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select></div>
      </div>
      <p class="note">${esc(TIER_LABEL[e.tier] || "")}${e.source ? " · " + esc(e.source) : ""}. Changing the numbers marks this entry as edited by you.</p>
      <button class="primary" id="eSave">Save changes</button>
      <button class="secondary danger" id="eDel">Remove entry</button>`;
    const vals = () => {
      const v = (fid) => $("#" + fid, body).value.trim();
      return { name: v("eName") || e.name, serving: v("eServing") || e.serving, qty: num(v("eQty")) > 0 ? num(v("eQty")) : 1, kcal: r0(pos(v("eKcal"))),
        protein: r1(pos(v("eP"))), carbs: r1(pos(v("eC"))), fat: r1(pos(v("eF"))),
        sugar: v("eS") === "" ? null : r1(pos(v("eS"))), sodium: v("eNa") === "" ? null : r0(pos(v("eNa"))) };
    };
    $("#eSave", body).addEventListener("click", () => {
      const nv = vals();
      const price = readPrice($("#ePrice", body).value);
      if (price === undefined) return toast("Check the price");
      nv.price = price;
      const type = $("#eType", body).value;
      const guessed = spendType({ ...e, ptype: undefined });
      nv.ptype = type === guessed ? null : type;
      const changed = ["kcal", "protein", "carbs", "fat", "sugar", "sodium"].some((k) => (nv[k] ?? null) !== (e[k] ?? null));
      if (changed) nv.tier = "u";
      saveEditedEntry(mealId, sheet.meal, id, nv).then(() => toast("Saved")).catch(() => {});
      closeSheet();
    });
    $("#eDel", body).addEventListener("click", () => { removeEntry(mealId, id); closeSheet(); });
  },

  aboutData(body) {
    $("#sheetTitle").textContent = "About the food data";
    renderMealTabs(false);
    const info = foodDb.info || {};
    const counts = info.counts || {};
    body.innerHTML = `
      <div class="about">
        <p>Every food shows where its numbers come from:</p>
        <ul class="tiers">
          <li><span class="tier tier-o">Official</span> Published by the Health Promotion Board or by the brand itself.</li>
          <li><span class="tier tier-t">Label</span> Copied from the product's nutrition label by Open Food Facts volunteers.</li>
          <li><span class="tier tier-e">Estimate</span> No official data exists. Typical values; check and edit if you can.</li>
          <li><span class="tier tier-u">Yours</span> Entered or edited by you.</li>
        </ul>
        <h4>Sources</h4>
        <p><b>Singapore Food Insights Database (SG FoodID), Health Promotion Board</b>${counts.hpb ? ` · ${counts.hpb.toLocaleString("en-SG")} foods` : ""}<br>
        Contains information from Singapore Food Insights Database (SG FoodID) accessed on ${esc(info.hpbAccessed || "")} from Health Promotion Board which is made available under the terms found at
        <a href="https://pphtpc.hpb.gov.sg/web/sgfoodid" target="_blank" rel="noopener">pphtpc.hpb.gov.sg/web/sgfoodid</a>
        (<a href="https://file.go.gov.sg/termsofuse-hpbsgfoodid.pdf" target="_blank" rel="noopener">licence</a>).
        The information contained within this dataset is provided on an "as-is" basis. The data, including but not limited to nutritional information, is subject to inherent limitations. No warranty or representation is made as to the accuracy or completeness of the data contained herein.
        This app is not endorsed by the Health Promotion Board.</p>
        <p><b>McDonald's Singapore</b>${counts.mcd ? ` · ${counts.mcd} items` : ""}: nutrition facts published on <a href="https://www.mcdonalds.com.sg/nutrition-calculator" target="_blank" rel="noopener">mcdonalds.com.sg</a> (current as of ${esc(info.mcdAsOf || "Dec 2023")}). McDonald's doesn't publish sugar.</p>
        <p><b>Ya Kun Kaya Toast</b>${counts.yakun ? ` · ${counts.yakun} drinks` : ""}: official Nutrition Information Panel on <a href="https://app.yakun.com/nutritional-information" target="_blank" rel="noopener">yakun.com</a>, per 100ml, converted to each cup size.</p>
        <p><b>KFC Singapore</b>${counts.kfc ? ` · ${counts.kfc} items` : ""}: official <a href="https://www.kfc.com.sg/nutritionandallergen" target="_blank" rel="noopener">Nutrition &amp; Allergen page</a>. KFC doesn't publish sugar for food items.</p>
        <p><b>Subway Singapore</b>${counts.subway ? ` · ${counts.subway} items` : ""}: official <a href="https://subwayisfresh.com.sg/wp-content/uploads/2022/02/Singapore-Nutrition-Information-Webguide-Feb-2022.pdf" target="_blank" rel="noopener">nutrition guide (Feb 2022)</a>. Subs, wraps, flatbreads and salads exclude sauce and cheese: add those separately (they're listed as add-ons). A footlong is double a 6-inch.</p>
        <p><b>7-Eleven Singapore</b>${counts["7e"] ? ` · ${counts["7e"]} items` : ""}: nutrition tables on <a href="https://www.7-eleven.com.sg/products" target="_blank" rel="noopener">7-eleven.com.sg/products</a> (7-Select meals, burgers, sandwiches, wraps and 7Café drinks). 7Café drinks are listed per 100ml and converted to M (236ml) and L (354ml) cups. 7-Eleven doesn't publish sugar for food items, and its onigiri pages have no nutrition table.</p>
        <p><b>Five Guys Singapore</b>${counts.fg ? ` · ${counts.fg} items` : ""}: official <a href="https://www.fiveguys.sg/nutritional-allergy-information/" target="_blank" rel="noopener">Singapore nutrition guide</a>. Five Guys lists each part separately (patty, bun, cheese, bacon, toppings, shake base and mix-ins), so burgers, hot dogs and shakes are added up from those parts the way Five Guys builds them (e.g. a Hamburger is 2 patties and a bun). Toppings are separate add-ons.</p>
        <p><b>Texas Chicken</b>${counts.tx ? ` · ${counts.tx} items` : ""} and <b>Guzman y Gomez</b>${counts.gyg ? ` · ${counts.gyg} items` : ""}: their Singapore outlets don't publish nutrition data. These items use the brands' own official figures from <a href="https://malaysia.texaschicken.com/nutritionalinformation.pdf" target="_blank" rel="noopener">Texas Chicken Malaysia</a> and <a href="https://www.guzmanygomez.com.au/nutrition/" target="_blank" rel="noopener">Guzman y Gomez Australia</a> (Dec 2025), which don't say they apply to Singapore, so they're tagged Estimate.</p>
        <p><b>LiHO</b>${counts.liho ? ` · ${counts.liho} drinks and toppings` : ""}: LiHO doesn't publish nutrition data. These calories come from <a href="https://lihoteasg.org/liho-calories/" target="_blank" rel="noopener">lihoteasg.org</a>, an unofficial fan site that gives ranges (e.g. 150–250 kcal) for a regular cup. The app uses the middle of each range and tags them Estimate. Calories only; sugar level isn't stated.</p>
        <p><b>Open Food Facts</b>${foodDb.packaged ? ` · ${foodDb.packaged.length.toLocaleString("en-SG")} packaged products` : ""}: data from <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener">openfoodfacts.org</a>, available under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">Open Database License</a>. Refreshed weekly.</p>
        ${counts.est ? `<p><b>Estimates</b> · ${counts.est} items from chains that don't publish nutrition data (e.g. Jollibee, Burger King, bubble tea shops), shown with an Estimate tag. Most are rough values from general knowledge, written by the AI assistant that built this app, not from a published source. Two (Stuff'd, Potato Corner) come from third-party sites, named on the item. Treat them as a starting point and edit them after logging if you know better.</p>` : ""}
        <p class="note">Nutrition varies with portion size, recipe and preparation. Use these numbers as a guide, not medical advice.</p>
      </div>`;
  },

  custom(body, prefill = {}) {
    $("#sheetTitle").textContent = "Manual entry";
    renderMealTabs(true);
    const f = (id, label, val, cls = "", text = false) => `<div class="field ${cls}"><label for="${id}">${label}</label><input id="${id}" ${text ? 'type="text"' : 'type="number" inputmode="decimal" min="0" step="any"'} value="${esc(val ?? "")}"></div>`;
    body.innerHTML = `
      <div class="form">
        ${f("cName", "Food name", prefill.name, "full", true)}
        ${f("cServing", "Serving (e.g. 1 plate)", prefill.serving || "1 serving", "full", true)}
        ${f("cKcal", "Calories (kcal)", prefill.kcal)}
        ${f("cProtein", "Protein (g)", prefill.protein)}
        ${f("cCarbs", "Carbs (g)", prefill.carbs)}
        ${f("cFat", "Fat (g)", prefill.fat)}
        ${f("cSugar", "Sugar (g)", prefill.sugar)}
        ${f("cSodium", "Sodium (mg)", prefill.sodium)}
        ${priceField("cPrice")}
      </div>
      ${prefill.barcode ? `<p class="note">Barcode ${esc(prefill.barcode)} will be linked to this food.</p>` : ""}
      <label class="check"><input type="checkbox" id="cSave" checked${prefill.barcode ? " disabled" : ""}> Save to My foods for next time</label>
      <button class="primary" id="cAdd">Add to ${mealName(sheet.meal)}</button>`;
    $("#cAdd", body).addEventListener("click", () => {
      const v = (id) => $("#" + id, body).value.trim();
      const name = v("cName");
      if (!name) return toast("Give the food a name");
      if (v("cKcal") === "") return toast("Enter the calories");
      const price = readPrice(v("cPrice"));
      if (price === undefined) return toast("Check the price");
      const food = compactFood({ name, serving: v("cServing") || "1 serving", category: "My foods", source: "My foods", tier: "u", barcode: prefill.barcode,
        kcal: v("cKcal"), protein: v("cProtein"), carbs: v("cCarbs"), fat: v("cFat"), sugar: v("cSugar"), sodium: v("cSodium") });
      if ($("#cSave", body).checked) {
        const customFoods = [food, ...(state.profile?.customFoods || []).filter((c) => c.name.toLowerCase() !== name.toLowerCase() && (!food.barcode || c.barcode !== food.barcode))].slice(0, 300);
        updateProfile({ customFoods }).catch(() => {});
      }
      addEntry(sheet.meal, food, 1, price);
      closeSheet();
      toast(`Added to ${mealName(sheet.meal)}`);
    });
  },

  stats(body, tab) {
    $("#sheetTitle").textContent = "Statistics";
    renderMealTabs(false);
    if (tab) stats.tab = tab;
    spend.offset = 0; wstat.offset = 0;
    body.innerHTML = `
      <div class="stat-tabs" id="statTabs"><button data-tab="spend">Spending</button><button data-tab="weight">Weight</button></div>
      <div id="statBody"></div>`;
    $("#statTabs", body).addEventListener("click", (e) => {
      const b = e.target.closest("[data-tab]");
      if (!b || b.dataset.tab === stats.tab) return;
      stats.tab = b.dataset.tab;
      renderStatTab(body);
    });
    renderStatTab(body);
  },

  weight(body) {
    const sel = ymd(state.selectedDate);
    const d = dayData(sel);
    const { am, pm } = readings(d);
    $("#sheetTitle").textContent = "Weight";
    renderMealTabs(false);
    const prev = previousWeight(sel);
    const ph = prev ? esc(w1(prev[1])) : "e.g. 55.0";
    body.innerHTML = `
      <p class="note" style="margin-top:0">${esc(sel === todayKey() ? "Today" : prettyDate(sel, { weekday: "short", day: "numeric", month: "short", year: "numeric" }))}. Log one or both; leave a box empty if you only weighed once.</p>
      <div class="form">
        <div class="field"><label for="wAm">Day (kg)</label><input id="wAm" type="number" inputmode="decimal" min="20" max="400" step="0.1" placeholder="${ph}" value="${am !== null ? esc(am.toFixed(1)) : ""}"></div>
        <div class="field"><label for="wPm">Night (kg)</label><input id="wPm" type="number" inputmode="decimal" min="20" max="400" step="0.1" placeholder="${ph}" value="${pm !== null ? esc(pm.toFixed(1)) : ""}"></div>
      </div>
      ${prev ? `<p class="note">Last weight: ${esc(kg(prev[1]))} on ${esc(prettyDate(prev[0]))}.</p>` : ""}
      <button class="primary" id="wSave">Save weight</button>
      ${am !== null || pm !== null ? '<button class="secondary danger" id="wDel">Remove both readings</button>' : ""}
      <button class="secondary" data-act="weight-stats">See weight charts</button>`;
    setTimeout(() => $(new Date().getHours() >= 17 && sel === todayKey() ? "#wPm" : "#wAm")?.focus(), 250);
    $("#wSave", body).addEventListener("click", () => {
      const read = (id) => { const t = $("#" + id, body).value.trim(); if (t === "") return null; const v = num(t); return v >= 20 && v <= 400 ? v : undefined; };
      const a = read("wAm"), p = read("wPm");
      if (a === undefined || p === undefined) return toast("Enter your weight in kg (20–400)");
      if (a === null && p === null && am === null && pm === null) return toast("Enter your weight");
      setWeights(sel, a, p).catch(() => {});
      closeSheet();
      toast(a === null && p === null ? "Removed" : "Weight saved");
    });
    $("#wDel", body)?.addEventListener("click", () => { setWeights(sel, null, null).catch(() => {}); closeSheet(); toast("Removed"); });
  },

  cycle(body) {
    $("#sheetTitle").textContent = "Period tracker";
    renderMealTabs(false);
    const t = today0();
    cyc.y = t.getFullYear(); cyc.m = t.getMonth(); cyc.sel = todayKey(); cyc.loaded = new Set();
    // Clean up impossible entries saved before the checks existed (starts under 14 days apart, stray ends).
    { const raw = state.profile?.cycle || {}, cfg = cycleCfg();
      const rawStarts = [...new Set((raw.starts || []).filter(isYmdStr))].sort();
      if (rawStarts.length !== cfg.starts.length || Object.keys(raw.ends || {}).length !== Object.keys(cfg.ends).length) saveCycle({}).catch(() => {}); }
    body.innerHTML = `<div id="cyRoot">
      <div id="cyHead"></div>
      <div id="cyQuick"></div>
      <div class="cal-head">
        <button class="round" data-cyact="prev" aria-label="Previous month">‹</button>
        <b id="cyLabel"></b>
        <button class="round" data-cyact="next" aria-label="Next month">›</button>
      </div>
      <div class="cal-dow">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<span>${d}</span>`).join("")}</div>
      <div class="cal-grid" id="cyGrid"></div>
      <div class="cy-legend">${["period", "follicular", "fertile", "ovulation", "luteal", "pms", "late"].map((p) => `<span class="${PHASES[p].cls}"><i></i>${esc(PHASES[p].name.replace(" (predicted)", "").replace(" (late luteal)", ""))}</span>`).join("")}<span class="pred-key"><i></i>Lighter = predicted</span></div>
      <p class="chart-hint">Small number = day of your cycle. Tap a day to select it: log its start or end just below, and see what to expect.</p>
      <div id="cySelBar"></div>
      <div id="cyDay"></div>
      <div class="section-label">Your cycle</div>
      <div id="cySettings"></div>
      <p class="note">This is general information based on a typical cycle; bodies vary a lot. Predicted dates are estimates and aren't reliable as contraception. See a doctor if periods are very painful, very heavy, stop, or become very irregular.</p></div>`;
    // Listen on this view's own wrapper (rebuilt each time), not on the shared sheet body, so taps never run twice.
    $("#cyRoot", body).addEventListener("click", (e) => {
      const lg = e.target.closest("[data-cylog]");
      if (lg) {
        const [g, id] = lg.dataset.cylog.split(":");
        const k = cyc.sel || todayKey();
        const cur = { f: null, s: [], m: [], ...(cyLog(k) || {}) };
        if (g === "f") cur.f = cur.f === id ? null : id;
        else cur[g] = (cur[g] || []).includes(id) ? cur[g].filter((x) => x !== id) : [...(cur[g] || []), id];
        saveCycleLog(k, cur).catch(() => toast("Couldn't save. Check your connection."));
        renderCycleMonth();
        return;
      }
      const day = e.target.closest("[data-cy]");
      if (day) { cyc.sel = day.dataset.cy; renderCycleMonth(); $("#cySelBar")?.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
      const b = e.target.closest("[data-cyact]");
      if (!b) return;
      const act = b.dataset.cyact;
      // Saving actions on the same day pause briefly after each tap, so a quick double tap can't log and then undo.
      const saving = ["today", "start", "end", "end-today", "remove", "unend"].includes(act);
      if (saving && cyc.busyDay === cyc.sel && Date.now() < (cyc.busyUntil || 0)) return;
      // Removing asks first in a small pop-up.
      if (act === "remove" || act === "unend") {
        const k = cyc.sel, day = prettyDate(k, { weekday: "short", day: "numeric", month: "short" });
        const cfg = cycleCfg(), hasEnd = act === "remove" && cfg.ends[k];
        confirmDialog(act === "remove" ? "Remove this period start?" : "Remove this period end?",
          act === "remove" ? `${day} will no longer count as the start of a period${hasEnd ? ", and its end date goes too" : ""}. The calendar and predictions will re-plan.`
            : `${day} will no longer be the last day of this period. Its length goes back to your usual estimate.`,
          "Remove").then((ok) => {
          if (!ok) return;
          cyc.busyUntil = Date.now() + 900; cyc.busyDay = cyc.sel;
          if (act === "remove") removePeriodStart(k); else removePeriodEnd(k);
        });
        return;
      }
      if (saving) { cyc.busyUntil = Date.now() + 900; cyc.busyDay = cyc.sel; }
      if (act === "prev") { cyc.m--; if (cyc.m < 0) { cyc.m = 11; cyc.y--; } renderCycleMonth(); }
      else if (act === "next") { cyc.m++; if (cyc.m > 11) { cyc.m = 0; cyc.y++; } renderCycleMonth(); }
      else if (act === "today") addPeriodStart(todayKey());
      else if (act === "end-today") setPeriodEnd(todayKey());
      else if (act === "end") setPeriodEnd(cyc.sel);
      else if (act === "start") addPeriodStart(cyc.sel);

      else if (act === "save-settings") {
        const pIn = $("#cyPeriod", body), pTxt = pIn.disabled ? "" : pIn.value.trim();
        const p = pTxt === "" ? null : Math.round(num(pTxt)), lenTxt = $("#cyLen", body).value.trim(), len = Math.round(num(lenTxt));
        if (p !== null && !(p >= 2 && p <= 10)) return toast("Period length: 2–10 days");
        if (lenTxt !== "" && !(len >= 18 && len <= 60)) return toast("Cycle length: 18–60 days");
        saveCycle({ ...(pIn.disabled ? {} : { period: p }), cycle: lenTxt === "" ? null : len }).then(() => { toast("Saved"); renderCycleView(); }).catch(() => {});
      }
    });
    renderCycleView();
  },

  calendar(body) {
    $("#sheetTitle").textContent = "Go to a date";
    renderMealTabs(false);
    cal.y = state.selectedDate.getFullYear(); cal.m = state.selectedDate.getMonth();
    body.innerHTML = `
      <form class="cal-type" id="calForm">
        <input id="calInput" inputmode="numeric" autocomplete="off" placeholder="Type a date: DD/MM/YYYY" aria-label="Type a date, day month year" maxlength="10">
        <button type="submit" class="cal-go">Go</button>
      </form>
      <p class="form-msg err" id="calMsg" hidden></p>
      <div class="cal-head">
        <button class="round" id="calPrev" aria-label="Previous month">‹</button>
        <b id="calLabel"></b>
        <button class="round" id="calNext" aria-label="Next month">›</button>
      </div>
      <div class="cal-dow">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<span>${d}</span>`).join("")}</div>
      <div class="cal-grid" id="calGrid"></div>
      <div class="cal-foot">
        <span class="cal-key"><span class="dots"><i class="on"></i><i></i><i class="on"></i></span> Breakfast · Lunch · Dinner</span>
        <button class="chip-btn" id="calToday">Today</button>
      </div>`;
    const input = $("#calInput", body), msg = $("#calMsg", body);
    // Adds the slashes while typing digits (phone number pads have no "/").
    input.addEventListener("input", () => {
      const dg = input.value.replace(/\D/g, "").slice(0, 8);
      input.value = dg.length > 4 ? `${dg.slice(0, 2)}/${dg.slice(2, 4)}/${dg.slice(4)}` : dg.length > 2 ? `${dg.slice(0, 2)}/${dg.slice(2)}` : dg;
      msg.hidden = true;
    });
    $("#calForm", body).addEventListener("submit", (e) => {
      e.preventDefault();
      const d = parseTypedDate(input.value);
      if (!d) { msg.textContent = "Type the date as day/month/year, e.g. 25/11/2026."; msg.hidden = false; return; }
      if (d < calMin() || d > calMax()) { const full = (d) => prettyDate(ymd(d), { day: "numeric", month: "short", year: "numeric" }); msg.textContent = `Pick a date between ${full(calMin())} and ${full(calMax())}.`; msg.hidden = false; return; }
      goToDate(d); closeSheet();
    });
    $("#calPrev", body).addEventListener("click", () => { cal.m--; if (cal.m < 0) { cal.m = 11; cal.y--; } renderCalendarMonth(); });
    $("#calNext", body).addEventListener("click", () => { cal.m++; if (cal.m > 11) { cal.m = 0; cal.y++; } renderCalendarMonth(); });
    $("#calGrid", body).addEventListener("click", (e) => { const b = e.target.closest("[data-cal]"); if (b) { goToDate(parseYmd(b.dataset.cal)); closeSheet(); } });
    $("#calToday", body).addEventListener("click", () => { goToDate(today0()); closeSheet(); });
    renderCalendarMonth();
  },

  history(body) {
    $("#sheetTitle").textContent = "History";
    renderMealTabs(false);
    body.innerHTML = `
      <form class="search" id="histForm">${ICON.search}<input id="histQ" type="search" placeholder="Search a food, e.g. bubble tea" autocomplete="off" enterkeyhint="search" value="${esc(hist.query)}" aria-label="Search your history"></form>
      <div class="chips" id="histRange">${RANGES.map(([k, label]) => `<button data-range="${k}" class="${k === hist.range ? "on" : ""}">${label}</button>`).join("")}</div>
      <div id="histOut"></div>`;
    const input = $("#histQ", body);
    let t;
    input.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { hist.query = input.value; runHistory(); }, 300); });
    $("#histForm", body).addEventListener("submit", (e) => { e.preventDefault(); input.blur(); hist.query = input.value; runHistory(); });
    $("#histRange", body).addEventListener("click", (e) => {
      const b = e.target.closest("[data-range]");
      if (!b) return;
      hist.range = b.dataset.range;
      body.querySelectorAll("#histRange button").forEach((x) => x.classList.toggle("on", x === b));
      runHistory();
    });
    runHistory();
  },

  profile(body) {
    const p = state.profile || {};
    $("#sheetTitle").textContent = "Profile";
    renderMealTabs(false);
    const g = goals();
    const f = (id, label, val) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="number" inputmode="decimal" min="0" value="${esc(val)}"></div>`;
    const hasPhoto = !!p.photo && PHOTO_RE.test(p.photo);
    body.innerHTML = `
      <div class="photo-row">
        <div class="avatar-lg"${hasPhoto ? ` style="background-image:url('${esc(p.photo)}')"` : ""}>${hasPhoto ? "" : esc((p.username || "?").charAt(0).toUpperCase())}</div>
        <div class="photo-btns">
          <button class="secondary" style="margin:0" id="photoPick">${hasPhoto ? "Change photo" : "Add profile photo"}</button>
          ${hasPhoto ? '<button class="link-btn danger" style="padding:6px 0;text-align:left" id="photoRemove">Remove photo</button>' : ""}
        </div>
        <input type="file" id="photoFile" accept="image/*" hidden>
      </div>
      <div class="kv">
        <div><span>Username</span><b>${esc(p.username || "")}</b></div>
        <div><span>Email</span><b>${esc(state.user?.email || p.email || "")}</b></div>
      </div>
      <div class="row2">
        <button class="secondary" data-act="edit-username">Change username</button>
        <button class="secondary" data-act="edit-email">Change email</button>
      </div>
      <div class="section-label">Period tracker</div>
      <div class="cy-settings">
        <label class="cy-switch"><span><b>Period tracker</b><small>Shows the 🩸 calendar button at the top</small></span><input type="checkbox" id="cycleOn" role="switch"${p.cycleHidden ? "" : " checked"}><i></i></label>
        <div id="cyColorBox"${p.cycleHidden ? " hidden" : ""}>
          ${(() => { const cn = cycleNotifySettings(); const chip = (attr, v, label, on) => `<button class="cy-chip${on ? " on" : ""}" data-${attr}="${v}" aria-pressed="${on}">${label}</button>`; return `
          <div class="cy-colors-head"><b>Period reminders</b></div>
          <label class="cy-switch"><span><b>Remind me</b><small>Notifications before your period and as it's ending</small></span><input type="checkbox" id="cnOn" role="switch"${cn.enabled ? " checked" : ""}><i></i></label>
          <div id="cnOpts"${cn.enabled ? "" : " hidden"}>
            <div class="cy-log-row"><b>Before it starts</b><div>${[[3, "3 days before"], [2, "2 days before"], [1, "1 day before"], [0, "On the day"]].map(([v, l]) => chip("cnstart", v, l, cn.start.includes(v))).join("")}</div></div>
            <div class="cy-log-row"><b>As it ends</b><div>${[[1, "The day before"], [0, "On the day"]].map(([v, l]) => chip("cnend", v, l, cn.end.includes(v))).join("")}</div></div>
            <div class="field" style="margin-top:10px"><label for="cnHour">Time</label><select id="cnHour" class="sel">${Array.from({ length: 18 }, (_, i) => i + 6).map((h) => `<option value="${h}"${h === cn.hour ? " selected" : ""}>${hourLabel(h)}</option>`).join("")}</select></div>
            <p class="note" id="cnMsg">Based on your logged cycles, so they get more accurate as you log. "As it ends" only comes during a period you haven't logged an end for.</p>
          </div>`; })()}
          <div class="cy-colors-head"><b>Phase colours</b><button class="link-btn" id="cyColorReset">Reset</button></div>
          ${(() => { const cur = cycleColors(); return CY_PHASE_KEYS.map((ph) => `<div class="cy-color-row"><span class="${PHASES[ph].cls}"><i></i>${esc(PHASES[ph].name.replace(" (predicted)", "").replace(" (late luteal)", ""))}</span>
            <div class="cy-swatches">${CY_COLORS.map(([c, label, hex]) => `<button data-phcolor="${ph}:${c}" class="${cur[ph] === c ? "on" : ""}" style="--sw:${hex}" aria-label="${esc(label)} for ${esc(PHASES[ph].name)}" title="${esc(label)}"></button>`).join("")}</div></div>`).join(""); })()}
          <div class="cy-colors-head"><b>Your period data</b></div>
          <button class="secondary danger" style="margin-top:0" id="cyResetAll">Reset period tracker</button>
          <p class="note">Deletes all logged periods, lengths, daily flow/symptom/mood logs and reminder settings. Food, weight and everything else stay. Confirmed through a link sent to your email.</p>
        </div>
      </div>
      <div class="section-label">Colour theme</div>
      <div class="schemes" id="schemes">${SCHEMES.map((c) => `<button data-scheme="${c.id}" class="${c.id === currentScheme() ? "on" : ""}" aria-pressed="${c.id === currentScheme()}"><i style="background:linear-gradient(135deg, ${c.swatch[0]}, ${c.swatch[1]})"></i>${c.name}</button>`).join("")}</div>
      <div class="section-label">Daily goals</div>
      <div class="form" id="tgGoals">
        ${f("gKcal", "Calories (kcal)", g.kcal)}
        ${f("gProtein", "Protein (g)", g.protein)}
        ${f("gCarbs", "Carbs (g)", g.carbs)}
        ${f("gFat", "Fat (g)", g.fat)}
        ${f("gSugar", "Sugar (g)", g.sugar)}
        ${f("gSodium", "Sodium (mg)", g.sodium)}
      </div>
      <button class="secondary" id="autoGoals">Set protein, carbs and fat from my calorie goal</button>
      <p class="note">HPB's guide for adults is under about 40–50g of added sugar and under 2,000mg of sodium a day.</p>
      <button class="primary" id="saveGoals">Save goals</button>
      <div class="section-label">Notifications</div>
      <div class="kv"><div><span>Reminders</span><b>${esc(notifySummary())}</b></div></div>
      <button class="secondary" data-act="notifications">Notification settings</button>
      <div class="section-label">App tutorial</div>
      <button class="secondary" style="margin-top:0" id="tourStart">Start the tutorial</button>
      <p class="note">A quick walk-through of every button and where everything is. Nothing can be changed while it runs.</p>
      <div class="section-label">Your data</div>
      <button class="secondary" style="margin-top:0" id="exportCsv">Download my log as a spreadsheet (CSV)</button>
      <button class="secondary" id="backupJson">Download a full backup</button>
      <button class="secondary" data-act="restore">Restore from a backup</button>
      <div class="section-label">Password</div>
      <button class="secondary" style="margin-top:0" id="resetPw">Email me a link to change my password</button>
      <div class="section-label">Food data</div>
      <button class="secondary" style="margin-top:0" data-act="about-data">Where the nutrition numbers come from</button>
      <button class="secondary" id="signOutBtn" style="margin-top:22px">Sign out</button>
      <button class="secondary danger" data-act="delete-account">Delete my account</button>
      <p class="note">Nutrition data from HPB SG FoodID, McDonald's, KFC, Subway, 7-Eleven and Five Guys Singapore, Ya Kun and Open Food Facts, with estimates for chains that publish no Singapore figures. Tap "Where the nutrition numbers come from" for details and credits.</p>`;
    $("#tourStart", body).addEventListener("click", () => startTour());
    $("#autoGoals", body).addEventListener("click", () => {
      const a = goalsFor(num($("#gKcal", body).value) || 1800);
      $("#gProtein", body).value = a.protein; $("#gCarbs", body).value = a.carbs; $("#gFat", body).value = a.fat;
    });
    $("#saveGoals", body).addEventListener("click", async () => {
      const v = (id) => num($("#" + id, body).value);
      const goalsNew = { kcal: v("gKcal") || 1800, protein: v("gProtein"), carbs: v("gCarbs"), fat: v("gFat"), sugar: v("gSugar"), sodium: v("gSodium") };
      try { await updateProfile({ goals: goalsNew }); renderAll(); closeSheet(); toast("Goals saved"); } catch { /* toast shown */ }
    });
    $("#cycleOn", body).addEventListener("change", (e) => {
      const hide = !e.currentTarget.checked;
      updateProfile({ cycleHidden: hide }).catch(() => {});
      if (state.profile) state.profile.cycleHidden = hide;
      $("#cyColorBox", body).hidden = hide;
      renderHeader();
      toast(hide ? "Period tracker turned off" : "Period tracker turned on");
    });
    const setColors = (next) => {
      updateProfile({ cycleColors: next }).catch(() => {});
      if (state.profile) state.profile.cycleColors = next;
      applyCycleColors();
      body.querySelectorAll("[data-phcolor]").forEach((b) => { const [ph, c] = b.dataset.phcolor.split(":"); b.classList.toggle("on", cycleColors()[ph] === c); });
    };
    $("#cyColorBox", body).addEventListener("click", (e) => {
      const b = e.target.closest("[data-phcolor]");
      if (!b) return;
      const [ph, c] = b.dataset.phcolor.split(":");
      setColors({ ...cycleColors(), [ph]: c });
    });
    $("#cyColorReset", body).addEventListener("click", () => { setColors({ ...CY_DEFAULTS }); toast("Colours reset"); });
    $("#cyResetAll", body).addEventListener("click", () => show("resetCycle"));
    // Period reminders
    const saveCn = (patch) => {
      const next = { ...cycleNotifySettings(), ...patch, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Singapore" };
      delete next.state;
      updateProfile({ cycleNotify: next }).catch(() => {});
      if (state.profile) state.profile.cycleNotify = { ...(state.profile.cycleNotify || {}), ...next };
    };
    $("#cnOn", body).addEventListener("change", async (e) => {
      const box = e.currentTarget;
      if (box.checked) {
        box.disabled = true;
        try {
          await registerThisDevice();
          saveCn({ enabled: true });
          $("#cnOpts", body).hidden = false;
          toast("Period reminders on");
        } catch (err) {
          box.checked = false;
          $("#cnMsg", body).textContent = err.message;
          $("#cnOpts", body).hidden = false;
          toast("Couldn't turn on reminders");
        } finally { box.disabled = false; }
      } else {
        saveCn({ enabled: false });
        $("#cnOpts", body).hidden = true;
        toast("Period reminders off");
      }
    });
    $("#cnOpts", body).addEventListener("click", (e) => {
      const b = e.target.closest("[data-cnstart], [data-cnend]");
      if (!b) return;
      const group = b.dataset.cnstart !== undefined ? "start" : "end";
      const v = Number(b.dataset.cnstart ?? b.dataset.cnend);
      const cur = cycleNotifySettings()[group];
      const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v].sort((a, z) => z - a);
      saveCn({ [group]: next });
      b.classList.toggle("on", next.includes(v)); b.setAttribute("aria-pressed", next.includes(v));
    });
    $("#cnHour", body).addEventListener("change", (e) => { saveCn({ hour: Number(e.currentTarget.value) }); toast(`Reminders at ${hourLabel(Number(e.currentTarget.value))}`); });
    $("#schemes", body).addEventListener("click", (e) => {
      const b = e.target.closest("[data-scheme]");
      if (!b) return;
      applyScheme(b.dataset.scheme);
      body.querySelectorAll("#schemes button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
      updateProfile({ scheme: b.dataset.scheme }).catch(() => {});
    });
    $("#photoPick", body).addEventListener("click", () => $("#photoFile", body).click());
    $("#photoFile", body).addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        const photo = await makeProfilePhoto(file);
        await updateProfile({ photo });
        renderAll(false);
        show("profile", null, false);
        toast("Photo updated");
      } catch (err) { console.error(err); toast(err.message || "Couldn't use that photo. Try another one."); }
    });
    $("#photoRemove", body)?.addEventListener("click", async () => {
      try { await updateProfile({ photo: null }); renderAll(false); show("profile", null, false); toast("Photo removed"); } catch { /* toast shown */ }
    });
    $("#exportCsv", body).addEventListener("click", (e) => withBusy(e.target, exportCsv));
    $("#backupJson", body).addEventListener("click", (e) => withBusy(e.target, downloadBackup));
    $("#resetPw", body).addEventListener("click", async (e) => {
      e.target.disabled = true;
      try { await sendReset(state.user.email); toast(`Link sent to ${state.user.email}`); } catch { toast("Couldn't send the email. Try again later."); e.target.disabled = false; }
    });
    $("#signOutBtn", body).addEventListener("click", async () => { closeSheet(); await fb.signOut(fb.auth); });
  },

  editUsername(body) {
    $("#sheetTitle").textContent = "Change username";
    renderMealTabs(false);
    body.innerHTML = `
      <div class="field"><label for="nuName">New username</label><input id="nuName" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(state.profile?.username || "")}"><div class="hint">3–20 letters, numbers, dots, dashes or underscores. It can't already be used by someone else.</div></div>
      <button class="primary" id="nuSave">Save username</button>
      <p class="form-msg err" id="nuMsg" hidden></p>`;
    $("#nuSave", body).addEventListener("click", async (e) => {
      const msg = $("#nuMsg", body);
      msg.hidden = true;
      e.target.disabled = true;
      try { await changeUsername($("#nuName", body).value.trim()); closeSheet(); toast("Username changed"); }
      catch (err) { msg.textContent = err.message || "Couldn't change the username. Try again."; msg.hidden = false; e.target.disabled = false; }
    });
  },

  editEmail(body) {
    $("#sheetTitle").textContent = "Change email";
    renderMealTabs(false);
    body.innerHTML = `
      <p class="note" style="margin-top:0">We'll send a confirmation link to your <b>new</b> email. Your email only changes after you open that link. Your current email also gets a message with a way to undo it.</p>
      <div class="field" style="margin-top:12px"><label for="neEmail">New email</label><input id="neEmail" type="email" autocomplete="email" autocapitalize="none" spellcheck="false"></div>
      <div class="field" style="margin-top:12px"><label for="nePw">Current password</label><input id="nePw" type="password" autocomplete="current-password"><div class="hint">Needed to confirm it's you.</div></div>
      <button class="primary" id="neSend">Send confirmation link</button>
      <p class="form-msg" id="neMsg" hidden></p>`;
    $("#neSend", body).addEventListener("click", async (e) => {
      const msg = $("#neMsg", body);
      msg.hidden = true;
      e.target.disabled = true;
      try {
        const to = await requestEmailChange($("#neEmail", body).value.trim(), $("#nePw", body).value);
        msg.className = "form-msg ok";
        msg.textContent = `Confirmation link sent to ${to}. Open it to finish the change (check spam too). After that, sign in with your new email once, then your username works again as usual.`;
      } catch (err) {
        msg.className = "form-msg err";
        msg.textContent = err.message || authError(err);
        e.target.disabled = false;
      }
      msg.hidden = false;
    });
  },

  resetCycle(body) {
    $("#sheetTitle").textContent = "Reset period tracker";
    renderMealTabs(false);
    const email = state.user?.email || "";
    const starts = cycleCfg().starts.length;
    body.innerHTML = `
      <p class="note" style="margin-top:0;font-size:14px;color:var(--ink-2)">Resetting deletes ${starts ? `all ${starts} logged period${starts === 1 ? "" : "s"}` : "all logged periods"} (starts and ends), cycle and period lengths, daily flow, symptom and mood logs, and period reminder settings. Your food, weight and other data stay. It can't be undone.</p>
      <p class="note" style="font-size:14px;color:var(--ink-2)">To make sure it's really you, we'll email a confirmation link to <b>${esc(email)}</b>. Open it to finish resetting. If you don't open it, nothing happens.</p>
      <button class="secondary" id="rsBackup">Download a backup first</button>
      <button class="primary" id="rsSend" style="background:var(--over)">Email me the reset link</button>
      <p class="form-msg" id="rsMsg" hidden></p>`;
    $("#rsBackup", body).addEventListener("click", (e) => withBusy(e.target, downloadBackup));
    $("#rsSend", body).addEventListener("click", async (e) => {
      const msg = $("#rsMsg", body);
      e.target.disabled = true;
      try {
        await requestCycleResetLink(email);
        msg.className = "form-msg ok";
        msg.textContent = `Link sent to ${email}. Open it on any device to confirm. Check your spam folder if you don't see it.`;
      } catch (err) {
        msg.className = "form-msg err";
        msg.textContent = err?.code === "auth/operation-not-allowed"
          ? "Email links aren't turned on in Firebase yet (Authentication > Sign-in method > Email/Password > Email link). See the README."
          : authError(err);
        e.target.disabled = false;
      }
      msg.hidden = false;
    });
  },

  deleteAccount(body) {
    $("#sheetTitle").textContent = "Delete my account";
    renderMealTabs(false);
    const email = state.user?.email || "";
    body.innerHTML = `
      <p class="note" style="margin-top:0;font-size:14px;color:var(--ink-2)">Deleting your account erases your login, profile, goals, saved foods and your whole food log. It can't be undone.</p>
      <p class="note" style="font-size:14px;color:var(--ink-2)">To make sure it's really you, we'll email a confirmation link to <b>${esc(email)}</b>. Open it to finish deleting. If you don't open it, nothing happens.</p>
      <button class="secondary" id="delBackup">Download a backup first</button>
      <button class="primary" id="delSend" style="background:var(--over)">Email me the delete link</button>
      <p class="form-msg" id="delMsg" hidden></p>`;
    $("#delBackup", body).addEventListener("click", (e) => withBusy(e.target, downloadBackup));
    $("#delSend", body).addEventListener("click", async (e) => {
      const msg = $("#delMsg", body);
      e.target.disabled = true;
      try {
        await requestDeletionLink(email);
        msg.className = "form-msg ok";
        msg.textContent = `Link sent to ${email}. Open it on any device to confirm. Check your spam folder if you don't see it.`;
      } catch (err) {
        msg.className = "form-msg err";
        msg.textContent = err?.code === "auth/operation-not-allowed"
          ? "Email links aren't turned on in Firebase yet (Authentication > Sign-in method > Email/Password > Email link). See the README."
          : authError(err);
        e.target.disabled = false;
      }
      msg.hidden = false;
    });
  },

  restore(body) {
    $("#sheetTitle").textContent = "Restore from a backup";
    renderMealTabs(false);
    body.innerHTML = `
      <p class="note" style="margin-top:0;font-size:14px;color:var(--ink-2)">Pick a backup file you downloaded from this app. Days in the backup replace the same days in your log. Days that aren't in the backup are left alone. Your goals and saved foods are restored too.</p>
      <input type="file" id="restoreFile" accept="application/json,.json" hidden>
      <button class="primary" id="restorePick">Choose backup file</button>
      <div id="restoreOut"></div>`;
    const input = $("#restoreFile", body);
    $("#restorePick", body).addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      const out = $("#restoreOut", body);
      let backup;
      try { backup = parseBackup(await file.text()); }
      catch (err) { out.innerHTML = `<p class="form-msg err">${esc(err.message)}</p>`; return; }
      const months = Object.keys(backup.months);
      const days = months.reduce((n, m) => n + Object.keys(backup.months[m].days || {}).length, 0);
      out.innerHTML = `<p class="form-msg ok">Backup of <b>${esc(backup.profile?.username || "an account")}</b> from ${esc(new Date(backup.exportedAt).toLocaleString("en-SG"))}: ${days} logged day${days === 1 ? "" : "s"} across ${months.length} month${months.length === 1 ? "" : "s"}.</p>
        <button class="primary" id="restoreGo">Restore this backup</button>`;
      armButton($("#restoreGo", body), "Tap again to restore", async () => {
        out.innerHTML = '<div class="spinner"></div><p class="scan-status">Restoring…</p>';
        try { await restoreBackup(backup); closeSheet(); toast("Backup restored"); }
        catch (err) { console.error(err); out.innerHTML = '<p class="form-msg err">Couldn\'t finish restoring. Check your connection and try again; it\'s safe to run it again.</p>'; }
      });
    });
  },

  notifications(body) {
    $("#sheetTitle").textContent = "Notifications";
    renderMealTabs(false);
    const n = notifySettings();
    const hourOpts = (sel, from = 0, to = 23) => Array.from({ length: to - from + 1 }, (_, i) => i + from)
      .map((h) => `<option value="${h}"${h === sel ? " selected" : ""}>${hourLabel(h)}</option>`).join("");
    const support = pushSupport();
    body.innerHTML = `
      ${support.ok ? "" : `<p class="form-msg err" style="margin-top:0">${esc(support.why)}</p>`}
      <div class="chips" id="nOnOff" style="margin-top:0">
        <button data-on="0" class="${n.enabled ? "" : "on"}">Off</button>
        <button data-on="1" class="${n.enabled ? "on" : ""}">On</button>
      </div>
      <div id="nOpts"${n.enabled ? "" : " hidden"}>
        <div class="section-label">Regular reminders</div>
        <div class="form">
          <div class="field full"><label for="nEvery">Remind me</label><select id="nEvery" class="sel">
            ${[[0, "Never"], [1, "Every hour"], [2, "Every 2 hours"], [3, "Every 3 hours"], [4, "Every 4 hours"]].map(([v, l]) => `<option value="${v}"${v === n.every ? " selected" : ""}>${l}</option>`).join("")}
          </select></div>
          <div class="field"><label for="nFrom">From</label><select id="nFrom" class="sel">${hourOpts(n.from, 5, 14)}</select></div>
          <div class="field"><label for="nTo">Until</label><select id="nTo" class="sel">${hourOpts(n.to, 15, 23)}</select></div>
        </div>
        <div class="section-label">Meal reminders</div>
        <p class="note" style="margin-top:0">Only sent if that meal hasn't been logged yet.</p>
        ${["breakfast", "lunch", "dinner"].map((m) => `
          <div class="nrow"><label class="check" style="margin:0"><input type="checkbox" id="nm_${m}"${n.meals[m] != null ? " checked" : ""}> ${mealName(m)} not logged by</label>
          <select id="nmh_${m}" class="sel sel-sm">${hourOpts(n.meals[m] ?? { breakfast: 10, lunch: 14, dinner: 20 }[m], { breakfast: 6, lunch: 11, dinner: 17 }[m], { breakfast: 12, lunch: 16, dinner: 23 }[m])}</select></div>`).join("")}
        <div class="section-label">End of day</div>
        <div class="nrow"><label class="check" style="margin:0"><input type="checkbox" id="nEod"${n.eod != null ? " checked" : ""}> Nothing logged today by</label>
          <select id="nEodH" class="sel sel-sm">${hourOpts(n.eod ?? 21, 17, 23)}</select></div>
        <p class="note">Reminders are checked once an hour, so they can arrive up to about an hour after the time you pick. They use this phone's time zone (${esc(localTz())}).</p>
      </div>
      <button class="primary" id="nSave">Save</button>
      <button class="secondary" id="nTest"${n.enabled && support.ok ? "" : " hidden"}>Send a test notification to this device</button>
      <p class="form-msg" id="nMsg" hidden></p>`;
    let enabled = n.enabled;
    $("#nOnOff", body).addEventListener("click", (e) => {
      const b = e.target.closest("[data-on]");
      if (!b) return;
      enabled = b.dataset.on === "1";
      body.querySelectorAll("#nOnOff button").forEach((x) => x.classList.toggle("on", x === b));
      $("#nOpts", body).hidden = !enabled;
    });
    $("#nTest", body).addEventListener("click", async () => {
      try { await showLocalNotification("Test from Calorie Tracker", "Notifications are working on this device."); }
      catch { toast("Couldn't show a notification. Check the app's notification permission in your phone settings."); }
    });
    $("#nSave", body).addEventListener("click", async (e) => {
      const msg = $("#nMsg", body);
      msg.hidden = true;
      const pick = (id) => Number($("#" + id, body).value);
      const next = {
        enabled, tz: localTz(), every: pick("nEvery"), from: pick("nFrom"), to: pick("nTo"),
        meals: Object.fromEntries(["breakfast", "lunch", "dinner"].map((m) => [m, $("#nm_" + m, body).checked ? pick("nmh_" + m) : null])),
        eod: $("#nEod", body).checked ? pick("nEodH") : null,
      };
      e.target.disabled = true;
      try {
        if (enabled) await registerThisDevice();
        await updateProfile({ notify: next });
        closeSheet();
        toast(enabled ? "Notifications on" : "Notifications off");
      } catch (err) {
        console.error(err);
        msg.className = "form-msg err";
        msg.textContent = err.message || "Couldn't turn on notifications. Try again.";
        msg.hidden = false;
        e.target.disabled = false;
      }
    });
  },
};

// Two-step confirm for destructive buttons.
function armButton(btn, armedText, action) {
  const label = btn.textContent;
  let timer;
  btn.addEventListener("click", () => {
    if (!btn.classList.contains("armed")) {
      btn.classList.add("armed"); btn.textContent = armedText;
      timer = setTimeout(() => { btn.classList.remove("armed"); btn.textContent = label; }, 4000);
      return;
    }
    clearTimeout(timer);
    btn.disabled = true;
    action();
  });
}

// A small "are you sure?" pop-up. Resolves true only if the confirm button is tapped.
let confirmOpen = null;
function confirmDialog(title, text, confirmLabel = "Remove") {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "confirm-wrap";
    wrap.innerHTML = `<div class="confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="cfT" aria-describedby="cfX">
      <h4 id="cfT">${esc(title)}</h4><p id="cfX">${esc(text)}</p>
      <div class="confirm-btns"><button class="secondary" data-cf="no">Cancel</button><button class="primary danger-fill" data-cf="yes">${esc(confirmLabel)}</button></div></div>`;
    let done = false;
    const finish = (ok) => {
      if (done) return; done = true;
      document.removeEventListener("keydown", onKey, true);
      confirmOpen = null;
      wrap.classList.remove("show");
      setTimeout(() => wrap.remove(), 180);
      resolve(ok);
    };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); finish(false); } };
    // The phone's back button closes just this pop-up (see the popstate handler, which checks confirmOpen).
    const before = history.state;
    confirmOpen = () => { history.pushState(before, ""); finish(false); };
    wrap.addEventListener("click", (e) => {
      const b = e.target.closest("[data-cf]");
      if (b) finish(b.dataset.cf === "yes");
      else if (e.target === wrap) finish(false);
    });
    document.addEventListener("keydown", onKey, true);
    document.body.append(wrap);
    requestAnimationFrame(() => { wrap.classList.add("show"); wrap.querySelector('[data-cf="no"]').focus(); });
  });
}

// ---------- App tutorial ----------
// A guided tour that spotlights each part of the app in turn. While it runs, everything behind
// it is locked: the app is made inert, a full-screen layer catches every tap, scroll and swipe,
// and only the tour's own Back / Next / End buttons (and their keys) respond. The tour never
// saves anything except "tutorial done" on the profile.
const TOUR_STEPS = [
  { title: "Welcome! 👋", text: "This quick tour shows what every button does and where everything happens. Tap Next to go on, or End tutorial at any time to skip the rest. Nothing can be changed while the tour is running." },
  { sel: ".week", title: "Pick a day", text: "Tap a day to see and log that day. The arrows move a week back or forward (weeks start on Monday). The three dots under each day are breakfast, lunch and dinner: filled when logged, a ring when not." },
  { sel: "#calBtn", title: "Calendar", text: "Opens a month calendar so you can jump to any date. You can also type a date in. When you're on another day, a “Back to today” button appears under the title." },
  { sel: "#cycleBtn", title: "Period tracker", text: "Log when a period starts and ends, plus daily flow, symptoms and mood. It predicts your next period and shows each phase of your cycle in colour. Turn it off in Profile if you don't need it." },
  { sel: "#profileBtn", title: "Profile and settings", text: "Your photo, username, email, daily goals, colour theme, reminders, backups and this tutorial. We'll look inside in a moment." },
  { sel: "#bars", title: "Today's totals", text: "Calories, protein, carbs, fat and sugar for the selected day, compared with your goals. The bars fill up as you log food and turn red if you go over." },
  { sel: "#meals", title: "Your meals", text: "Breakfast, lunch, dinner and supper. Tap + on a meal to add food to it. Tap a logged item to edit it, or swipe it left to delete (you can Undo straight after)." },
  { sel: "#weight", title: "Weight", text: "Tap to log your weight for the day, once in the day and once at night. The graphs are in Statistics." },
  { sel: "#recs", title: "Ideas for your next meal", text: "Suggestions that fit the calories and protein you have left today. Tap one to log it." },
  { sel: "#summary", title: "Day summary", text: "Everything for the selected day at a glance: calories left, sugar, sodium and how much you spent." },
  { sel: "#fabScan", title: "Scan", text: "Scan a barcode on packaged food with your camera, or pick a photo of one, to log it with its label nutrition." },
  { sel: "#fabManual", title: "Manual", text: "Opens food search to log anything: hawker food, chains, drinks and packaged products." },
  { sel: "#fabHistory", title: "History", text: "Your past days and how they compared with your goals." },
  { sel: "#fabStats", title: "Statistics", text: "Charts of your spending and weight over a week, month, year and more." },
  { view: ["add"], sel: ".sheet-head", title: "Panels", text: "Screens like this slide up from the bottom. Close one with ✕, by dragging it down, or with your phone's back button. Anything you were typing is kept for 2 minutes in case you closed it by accident." },
  { view: ["add"], sel: "#mealTabs", title: "Which meal", text: "Choose the meal you're logging into. It starts on the meal for the time of day." },
  { view: ["add"], sel: ".modes", title: "Other ways to log", text: "Scan a barcode, Quick add (just calories, with an optional price), or Manual for full nutrition details of your own food." },
  { view: ["add"], sel: ".search", title: "Search", text: "Type a food, drink or brand. Each result shows where its numbers come from: Official, From the product label, or Estimate." },
  { view: ["add"], sel: "#chips", title: "Categories", text: "Browse by category, your Favourites and your own saved foods." },
  { view: ["stats", "spend"], sel: "#statTabs", title: "Spending and weight", text: "Switch between your spending and your weight." },
  { view: ["stats", "spend"], sel: "#statBody", title: "Charts", text: "Pick Day, Week, Month or Year, filter spending by food type, and use the arrows to look further back. Weight shows Avg, Low or High of your day and night readings." },
  { view: ["profile"], sel: ".photo-row", title: "Your profile", text: "Add a photo, and change your username or email underneath." },
  { view: ["profile"], sel: ".cy-settings", title: "Period tracker settings", text: "Turn the tracker on or off, set reminders before and on your expected period, pick the colour of each phase, or reset it (confirmed by email)." },
  { view: ["profile"], sel: "#schemes", title: "Colour theme", text: "Purple, baby pink or baby blue." },
  { view: ["profile"], sel: "#tgGoals", title: "Daily goals", text: "Set your calorie and nutrient goals. The button below can work out protein, carbs and fat from your calories." },
  { view: ["profile"], sel: '[data-act="notifications"]', title: "Reminders", text: "Get a reminder at mealtimes if you haven't logged yet." },
  { view: ["profile"], sel: "#exportCsv", title: "Your data", text: "Download your log as a spreadsheet, make a full backup, or restore one." },
  { view: ["profile"], sel: "#tourStart", title: "Replay this tutorial", text: "Start the tutorial again from here whenever you like." },
  { title: "You're all set! 🎉", text: "Start by tapping + on a meal or the Manual button. Enjoy!" },
];
const tour = { active: false, i: 0, order: [], el: null, timer: null, swallow: false, view: null, focusBefore: null };
const LOCK_IDS = ["appScreen", "scrim", "sheet", "toast", "authScreen"];

function tourTarget(step) {
  if (!step.sel) return null;
  const el = document.querySelector(step.sel);
  if (!el || el.closest("[hidden]") || !el.getClientRects().length) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

// Opens a sheet screen for the tour without touching history or saved typing.
function tourSheet(view) {
  const key = view ? view.join(":") : null;
  if (key === tour.view) return;
  tour.view = key;
  stopCamera();
  sheet.stack = [];
  if (!view) { hideSheet(); return; }
  sheet.meal = ymd(state.selectedDate) === todayKey() ? mealForNow() : sheet.meal;
  $("#scrim").classList.add("open");
  $("#sheet").classList.add("open");
  $("#sheetBack").hidden = true;
  const body = $("#sheetBody");
  body.scrollTop = 0;
  VIEWS[view[0]](body, view[1]);
}

function tourGo(dir) {
  if (!tour.active) return;
  let i = tour.i + dir;
  while (i >= 0 && i < TOUR_STEPS.length) {
    const s = TOUR_STEPS[i];
    tourSheet(s.view || null);
    if (!s.sel || tourTarget(s)) break; // skip steps whose part isn't on screen (e.g. tracker turned off)
    i += dir;
  }
  if (i < 0) return;
  if (i >= TOUR_STEPS.length) { endTour(); return; }
  tour.i = i;
  const s = TOUR_STEPS[i], target = tourTarget(s);
  // Tall sections scroll so their top shows; others are centred.
  if (target) target.scrollIntoView({ block: target.getBoundingClientRect().height > window.innerHeight * 0.6 ? "start" : "center", inline: "nearest", behavior: "instant" });
  const pos = tour.order.indexOf(i);
  const last = i === TOUR_STEPS.length - 1;
  const card = tour.el.querySelector(".tour-card");
  card.innerHTML = `<div class="tour-count">${pos < 0 ? "" : `${pos + 1} of ${tour.order.length}`}</div>
    <h4 id="tourT">${esc(s.title)}</h4><p id="tourX">${esc(s.text)}</p>
    <div class="tour-btns">
      ${last ? "<span></span>" : '<button class="tour-end" data-tour="end">End tutorial</button>'}
      <span class="tour-nav">${i > 0 ? '<button class="secondary" data-tour="back">Back</button>' : ""}<button class="primary" data-tour="next">${last ? "Finish" : "Next"}</button></span>
    </div>`;
  tourPlace();
  setTimeout(tourPlace, 320); // again once a panel has finished sliding up
  card.querySelector('[data-tour="next"]').focus({ preventScroll: true });
}

// Draws the spotlight around the current target and puts the card next to it.
function tourPlace() {
  if (!tour.active) return;
  const s = TOUR_STEPS[tour.i], target = tourTarget(s);
  const hole = tour.el.querySelector(".tour-hole"), card = tour.el.querySelector(".tour-card");
  const vw = window.innerWidth, vh = window.innerHeight, pad = 6, m = 8;
  let r = null;
  if (target) {
    const b = target.getBoundingClientRect();
    r = { top: Math.max(m, b.top - pad), left: Math.max(m, b.left - pad), right: Math.min(vw - m, b.right + pad), bottom: Math.min(vh - m, b.bottom + pad) };
    if (r.bottom <= r.top || r.right <= r.left) r = null;
  }
  if (r) Object.assign(hole.style, { top: r.top + "px", left: r.left + "px", width: r.right - r.left + "px", height: r.bottom - r.top + "px", opacity: "1" });
  else Object.assign(hole.style, { top: vh / 2 + "px", left: vw / 2 + "px", width: "0px", height: "0px", opacity: "1" });
  const w = Math.min(380, vw - 24), h = card.offsetHeight;
  let top;
  if (!r) top = (vh - h) / 2;
  else if (vh - r.bottom >= h + 24) top = r.bottom + 12;
  else if (r.top >= h + 24) top = r.top - h - 12;
  else top = (r.top + r.bottom) / 2 > vh / 2 && r.bottom - r.top < vh * 0.6 ? 12 : vh - h - 12; // tall sections: card at the bottom, so their top shows
  Object.assign(card.style, { width: w + "px", left: (vw - w) / 2 + "px", top: Math.max(12, Math.min(vh - h - 12, top)) + "px" });
}

function tourKey(e) {
  if (!tour.active) return;
  const card = tour.el.querySelector(".tour-card");
  const btns = [...card.querySelectorAll("button")];
  if (e.key === "Tab") {
    const k = btns.indexOf(document.activeElement);
    const n = (k + (e.shiftKey ? -1 : 1) + btns.length) % btns.length;
    btns[k < 0 ? 0 : n]?.focus();
  } else if (e.key === "ArrowRight") tourGo(1);
  else if (e.key === "ArrowLeft") { if (tour.i > 0) tourGo(-1); }
  else if (e.key === "Escape") endTour();
  else if ((e.key === "Enter" || e.key === " ") && card.contains(document.activeElement) && !e.repeat) document.activeElement.click();
  e.preventDefault();
  e.stopImmediatePropagation();
}
function tourKeyUp(e) { if (tour.active) { e.preventDefault(); e.stopImmediatePropagation(); } }
const tourBlock = (e) => { if (tour.active && e.cancelable) e.preventDefault(); };

async function startTour() {
  if (tour.active || !state.user || $("#appScreen").hidden) return;
  if (confirmOpen) return;
  tour.active = true; // claim it now so a second tap can't start two
  if (sheetOpen()) { closeSheet({ keepDraft: true }); await new Promise((r) => setTimeout(r, 400)); }
  if (!state.user) { tour.active = false; return; }
  state.selectedDate = new Date(); renderAll();
  window.scrollTo(0, 0);
  // Steps on the main screen whose part is showing, plus every panel step: used for "3 of 25".
  tour.order = TOUR_STEPS.map((s, k) => (!s.sel || s.view || tourTarget(s) ? k : -1)).filter((k) => k >= 0);
  tour.focusBefore = document.activeElement;
  tour.view = null; tour.i = -1;
  const el = document.createElement("div");
  el.className = "tour";
  el.innerHTML = `<div class="tour-hole"></div><div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tourT" aria-describedby="tourX" aria-live="polite"></div>`;
  tour.el = el;
  for (const id of LOCK_IDS) document.getElementById(id)?.setAttribute("inert", "");
  document.body.append(el);
  document.documentElement.classList.add("touring");
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tour]");
    if (!b) return;
    const a = b.dataset.tour;
    if (a === "next") tourGo(1);
    else if (a === "back") tourGo(-1);
    else endTour();
  });
  for (const t of ["wheel", "touchmove"]) el.addEventListener(t, tourBlock, { passive: false });
  el.addEventListener("contextmenu", tourBlock);
  window.addEventListener("keydown", tourKey, true);
  window.addEventListener("keyup", tourKeyUp, true);
  window.addEventListener("resize", tourPlace);
  tour.timer = setInterval(tourPlace, 250); // follows anything that moves (e.g. data arriving)
  // The phone's back button goes to the previous step (see the popstate handler).
  try { history.pushState(history.state, ""); } catch { /* ignore */ }
  tourGo(1);
  requestAnimationFrame(() => el.classList.add("show"));
}

// Called from the popstate handler. Returns true when the tour handled the back press.
function tourOnPop() {
  if (tour.swallow) { tour.swallow = false; return true; }
  if (!tour.active || !tour.el) return false;
  try { history.pushState(history.state, ""); } catch { /* ignore */ }
  if (tour.i > 0) tourGo(-1);
  return true;
}

// Ends the tour and goes back to the home screen. save=false when signing out.
function endTour({ save = true } = {}) {
  if (!tour.active) return;
  tour.active = false;
  clearInterval(tour.timer);
  window.removeEventListener("keydown", tourKey, true);
  window.removeEventListener("keyup", tourKeyUp, true);
  window.removeEventListener("resize", tourPlace);
  const el = tour.el; tour.el = null;
  el.classList.remove("show");
  setTimeout(() => el.remove(), 200);
  document.documentElement.classList.remove("touring");
  for (const id of LOCK_IDS) document.getElementById(id)?.removeAttribute("inert");
  stopCamera();
  sheet.stack = [];
  hideSheet();
  tour.view = null;
  tour.swallow = true;
  try { history.back(); } catch { tour.swallow = false; }
  setTimeout(() => { tour.swallow = false; }, 1000);
  if (save && state.user) {
    if (state.profile) state.profile.tourDone = true;
    state.selectedDate = new Date();
    renderAll();
    window.scrollTo(0, 0);
    updateProfile({ tourDone: true }).catch(() => {});
  }
  try { tour.focusBefore?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
}

// ---------- Sign in / sign up / forgot password ----------
const AUTH_ERRORS = {
  "auth/invalid-credential": "That username or password is wrong.",
  "auth/wrong-password": "That username or password is wrong.",
  "auth/user-not-found": "That username or password is wrong.",
  "auth/invalid-email": "That email address doesn't look right.",
  "auth/email-already-in-use": "An account already uses that email. Sign in instead, or reset the password.",
  "auth/weak-password": "Use a password of at least 6 characters.",
  "auth/too-many-requests": "Too many tries. Wait a few minutes, or reset your password.",
  "auth/network-request-failed": "No internet connection. Check your connection and try again.",
  "auth/operation-not-allowed": "Email sign-in isn't turned on yet in Firebase. See the setup steps in the README.",
  "auth/admin-restricted-operation": "New accounts are switched off for this app. Ask the person who runs it to create one for you.",
};
const authError = (e) => AUTH_ERRORS[e?.code] || e?.message || "Something went wrong. Try again.";

async function resolveEmail(login) {
  const v = login.trim();
  if (v.includes("@")) return v;
  const snap = await fb.getDoc(fb.doc(`usernames/${v.toLowerCase()}`));
  return snap.exists() ? snap.data().email : null;
}

async function sendReset(email) {
  const url = location.href.split("#")[0].split("?")[0];
  try { await fb.sendReset(fb.auth, email, { url }); }
  catch (e) { if (String(e?.code).includes("continue-uri") || e?.code === "auth/unauthorized-domain") await fb.sendReset(fb.auth, email); else throw e; }
}

// Re-renders a sign-in screen. What was typed (except passwords) is kept, so an error message
// doesn't wipe the username; the username/email also carries over between Sign in and Forgot password.
function authView(view, msg) {
  const typed = {};
  $("#authCard")?.querySelectorAll("input[id]").forEach((el) => { if (el.type !== "password") typed[el.id] = el.value; });
  const login = typed.aLogin ?? typed.fLogin;
  if (login !== undefined) { typed.aLogin ??= login; typed.fLogin ??= login; }
  renderAuthView(view, msg);
  for (const [id, v] of Object.entries(typed)) { const el = $("#" + id); if (el && !el.value && v) el.value = v; }
}

function renderAuthView(view, msg) {
  const card = $("#authCard");
  const message = msg ? `<p class="form-msg ${msg.ok ? "ok" : "err"}">${esc(msg.text)}</p>` : "";
  if (view === "signin") {
    card.innerHTML = `
      <h2>Sign in</h2>
      <p class="lead">Use your username or email.</p>
      <form id="authForm" class="stack" novalidate>
        <div class="field"><label for="aLogin">Username or email</label><input id="aLogin" autocomplete="username" autocapitalize="none" spellcheck="false" required></div>
        <div class="field"><label for="aPw">Password</label><input id="aPw" type="password" autocomplete="current-password" required></div>
        <button class="primary" type="submit" id="aSubmit" style="margin-top:4px">Sign in</button>
      </form>
      ${message}
      <div class="auth-links"><button data-auth="forgot">Forgot password?</button><button data-auth="signup">Create an account</button></div>`;
    $("#authForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const login = $("#aLogin").value, pw = $("#aPw").value;
      if (!login.trim() || !pw) return authView("signin", { text: "Enter your username or email and your password." });
      $("#aSubmit").disabled = true;
      try {
        const email = await resolveEmail(login);
        if (!email) return authView("signin", { text: "That username or password is wrong." });
        await fb.signIn(fb.auth, email, pw);
      } catch (err) { authView("signin", { text: authError(err) }); }
    });
  } else if (view === "signup") {
    card.innerHTML = `
      <h2>Create an account</h2>
      <p class="lead">Your log syncs to any phone you sign in on.</p>
      <form id="authForm" class="stack" novalidate>
        <div class="field"><label for="sUser">Username</label><input id="sUser" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="e.g. Grace"><div class="hint">3–20 letters, numbers, dots, dashes or underscores.</div></div>
        <div class="field"><label for="sEmail">Email</label><input id="sEmail" type="email" autocomplete="email" autocapitalize="none" spellcheck="false"><div class="hint">Used to reset your password if you forget it.</div></div>
        <div class="field"><label for="sPw">Password</label><input id="sPw" type="password" autocomplete="new-password"><div class="hint">At least 6 characters.</div></div>
        <div class="field"><label for="sKcal">Daily calorie goal (kcal)</label><input id="sKcal" type="number" inputmode="numeric" value="1800" min="800" max="6000"></div>
        <button class="primary" type="submit" id="aSubmit" style="margin-top:4px">Create account</button>
      </form>
      ${message}
      <div class="auth-links"><button data-auth="signin">I already have an account</button></div>`;
    $("#authForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = $("#sUser").value.trim(), email = $("#sEmail").value.trim(), pw = $("#sPw").value;
      const kcal = Math.min(6000, Math.max(800, num($("#sKcal").value) || 1800));
      if (!/^[A-Za-z0-9_.-]{3,20}$/.test(username)) return authView("signup", { text: "Usernames are 3–20 letters, numbers, dots, dashes or underscores." });
      if (!email.includes("@")) return authView("signup", { text: "Enter your email address." });
      if (pw.length < 6) return authView("signup", { text: "Use a password of at least 6 characters." });
      $("#aSubmit").disabled = true;
      state.signingUp = true;
      try {
        const taken = await fb.getDoc(fb.doc(`usernames/${username.toLowerCase()}`));
        if (taken.exists()) { state.signingUp = false; return authView("signup", { text: "That username is taken. Pick another one." }); }
        const cred = await fb.signUp(fb.auth, email, pw);
        const u = cred.user.uid;
        await fb.setDoc(fb.doc(`usernames/${username.toLowerCase()}`), { uid: u, email });
        await fb.setDoc(fb.doc(`users/${u}`), { username, email, goals: goalsFor(kcal), recents: [], customFoods: [], tourDone: false, createdAt: new Date().toISOString() });
      } catch (err) {
        authView("signup", { text: authError(err) });
      } finally {
        state.signingUp = false;
      }
    });
  } else if (view === "forgot") {
    card.innerHTML = `
      <h2>Reset your password</h2>
      <p class="lead">Enter your username or email. We'll email you a link to choose a new password.</p>
      <form id="authForm" class="stack" novalidate>
        <div class="field"><label for="fLogin">Username or email</label><input id="fLogin" autocomplete="username" autocapitalize="none" spellcheck="false"></div>
        <button class="primary" type="submit" id="aSubmit" style="margin-top:4px">Send reset link</button>
      </form>
      ${message}
      <div class="auth-links"><button data-auth="signin">Back to sign in</button></div>`;
    $("#authForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const login = $("#fLogin").value;
      if (!login.trim()) return authView("forgot", { text: "Enter your username or email." });
      $("#aSubmit").disabled = true;
      try {
        const email = await resolveEmail(login);
        if (email) await sendReset(email);
        authView("signin", { ok: true, text: "If that account exists, a reset link is on its way to its email. Check your spam folder too." });
      } catch (err) { authView("forgot", { text: authError(err) }); }
    });
  }
}

// ---------- Events ----------
function bindEvents() {
  $("#authCard").addEventListener("click", (e) => { const b = e.target.closest("[data-auth]"); if (b) authView(b.dataset.auth); });
  $("#days").addEventListener("click", (e) => {
    const b = e.target.closest("[data-date]");
    if (!b) return;
    state.selectedDate = parseYmd(b.dataset.date);
    renderAll();
  });
  $("#prevWeek").addEventListener("click", () => { state.selectedDate.setDate(state.selectedDate.getDate() - 7); renderAll(); });
  $("#nextWeek").addEventListener("click", () => { state.selectedDate.setDate(state.selectedDate.getDate() + 7); renderAll(); });
  $("#calBtn").addEventListener("click", () => openSheet(null, "calendar"));
  $("#cycleBtn").addEventListener("click", () => openSheet(null, "cycle"));
  $("#todayPill").addEventListener("click", () => goToDate(today0()));
  $("#profileBtn").addEventListener("click", () => openSheet(null, "profile"));

  $("#weight").addEventListener("click", (e) => { if (e.target.closest("[data-act-main=weight]")) openSheet(null, "weight"); });
  enableSheetDrag();
  enableSwipeDelete($("#meals"));
  $("#meals").addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    if (add) return openSheet(add.dataset.add, "add");
    const edit = e.target.closest("[data-edit]");
    if (edit) { openSheet(edit.dataset.edit.split(":")[0], "editEntry", edit.dataset.edit); return; }
    const cp = e.target.closest("[data-copyday]");
    if (cp) { cp.disabled = true; copyDay(cp.dataset.copyday).then(() => toast("Copied")).catch(() => {}); }
  });
  $("#recs").addEventListener("click", (e) => {
    const r = e.target.closest("[data-rec]");
    if (r) openSheet(state.recPlan?.next, "detail", state.recList[+r.dataset.rec]);
  });

  $("#fabScan").addEventListener("click", () => openSheet(null, "scan"));
  $("#fabManual").addEventListener("click", () => openSheet(null, "add"));
  $("#fabHistory").addEventListener("click", () => openSheet(null, "history"));
  $("#fabStats").addEventListener("click", () => openSheet(null, "stats", "spend"));
  $("#photoInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // drop the reference to the photo
    if (!file) return;
    if (!sheetOpen()) openSheet(null, "scan");
    $("#sheetBody").innerHTML = '<div class="spinner"></div><p class="scan-status">Reading the barcode…</p>';
    const code = await decodePhoto(file);
    if (code) handleCode(code);
    else { show("scan", null, false); toast("No barcode found in that photo. Try again closer up."); }
  });

  $("#scrim").addEventListener("click", () => closeSheet({ keepDraft: true }));
  $("#sheetClose").addEventListener("click", () => closeSheet({ keepDraft: true }));
  // Remember which screen the typing happened on: by the time the save runs, another screen may be showing.
  const queueDraft = () => {
    const top = sheet.stack[sheet.stack.length - 1];
    if (!top) return;
    saveDraft(top[0], top[1]);
  };
  $("#sheetBody").addEventListener("input", (e) => { if (e.isTrusted) queueDraft(); });
  $("#sheetBody").addEventListener("change", (e) => { if (e.isTrusted) queueDraft(); });
  window.addEventListener("pagehide", () => { const top = sheet.stack[sheet.stack.length - 1]; if (sheetOpen() && top) saveDraft(top[0], top[1]); });
  $("#sheetBack").addEventListener("click", back);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sheetOpen()) closeSheet({ keepDraft: true }); });
  // Left open (or in the background) past midnight: move from yesterday to the new day, but only if "today" was
  // showing and nothing is open, so food added next morning lands on the right day.
  let lastToday = todayKey();
  const rollDay = () => {
    const t = todayKey();
    if (t === lastToday || sheetOpen() || tour.active) return;
    if (state.user && ymd(state.selectedDate) === lastToday) { state.selectedDate = parseYmd(t); renderAll(); }
    lastToday = t;
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopCamera(); else rollDay(); });
  window.addEventListener("focus", rollDay);
  setInterval(rollDay, 60000);

  $("#mealTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-meal]");
    if (!b) return;
    sheet.meal = b.dataset.meal;
    $("#mealTabs").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    const top = sheet.stack[sheet.stack.length - 1];
    // Only the "Log a meal" list depends on the meal; elsewhere keep what's been typed and just relabel.
    if (top && top[0] === "add") show("add", null, false);
    else {
      document.querySelectorAll("#addBtn, #qaAdd, #cAdd").forEach((x) => { x.textContent = `Add to ${mealName(sheet.meal)}`; });
      if (top && top[0] === "detail") $("#sheetTitle").textContent = "Add to " + mealName(sheet.meal);
    }
  });

  $("#sheetBody").addEventListener("click", (e) => {
    const pick = e.target.closest("[data-pick]");
    if (pick) return show("detail", pickList[+pick.dataset.pick]);
    const actEl = e.target.closest("[data-act]");
    if (!actEl) return;
    const act = actEl.dataset.act;
    if (act === "scan") show("scan");
    else if (act === "photo") { stopCamera(); $("#photoInput").click(); }
    else if (act === "custom") show("custom", {});
    else if (act === "custom-q") show("custom", { name: $("#q")?.value || "" });
    else if (act === "custom-barcode") show("custom", { barcode: actEl.dataset.code });
    else if (act === "quick") show("quick");
    else if (act === "weight-stats") show("stats", "weight");
    else if (act === "about-data") show("aboutData");
    else if (act === "repeat") {
      const items = dayData(actEl.dataset.from)[sheet.meal];
      addEntries(sheet.meal, items).then(() => toast(`Added ${items.length} item${items.length > 1 ? "s" : ""} to ${mealName(sheet.meal)}`)).catch(() => {});
      closeSheet();
    }
    else if (act === "edit-username") show("editUsername");
    else if (act === "edit-email") show("editEmail");
    else if (act === "notifications") show("notifications");
    else if (act === "restore") show("restore");
    else if (act === "delete-account") show("deleteAccount");
  });
}

// ---------- Boot ----------
function showSetupNeeded() {
  $("#authScreen").hidden = false;
  $("#authCard").innerHTML = `<div class="setup"><h2>Almost ready</h2>
    <p>This copy of the app isn't connected to its database yet. Paste your Firebase settings into <b>firebase-config.js</b>, following the setup steps in the README, then reload.</p></div>`;
}

async function boot() {
  bindEvents();
  loadFoods().then(() => renderAll(false)).catch((e) => console.warn("food list", e));
  if (!firebaseConfig?.apiKey || /PASTE/i.test(firebaseConfig.apiKey)) { showSetupNeeded(); return; }
  try { await loadFirebase(); }
  catch (e) {
    console.error(e);
    $("#authScreen").hidden = false;
    $("#authCard").innerHTML = '<div class="setup"><h2>Can\'t connect</h2><p>The app couldn\'t load. Check your internet connection and reload.</p></div>';
    return;
  }
  if (fb.isSignInLink(fb.auth, location.href)) {
    state.deleteFlow = true; // an emailed confirmation link: account deletion or period tracker reset
    state.linkIntent = new URL(location.href).searchParams.get("confirm") === "reset-cycle" ? "reset-cycle" : "delete";
  }
  fb.onAuthStateChanged(fb.auth, (user) => {
    stopSubscriptions();
    state.user = user;
    if (state.deleteFlow) {
      closeSheet();
      $("#appScreen").hidden = true;
      $("#authScreen").hidden = false;
      if (!state.deleteStarted) { state.deleteStarted = true; if (state.linkIntent === "reset-cycle") cycleResetFlowStart(); else deleteFlowStart(); }
      return;
    }
    if (!user) {
      closeSheet();
      $("#appScreen").hidden = true;
      $("#authScreen").hidden = false;
      authView("signin");
      return;
    }
    $("#authScreen").hidden = true;
    $("#appScreen").hidden = false;
    state.selectedDate = parseYmd(todayKey());
    subscribeProfile();
    renderAll();
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}

// ---------- After sign-in housekeeping ----------
async function afterProfileLoad() {
  // One-time: build the monthly summaries for data logged before they existed.
  if (state.profile?.summaryV !== SUMMARY_V) rebuildSummaries().catch((e) => console.error(e));
  // Email changed through a confirmation link: keep the profile and username lookup in step.
  const email = state.user?.email;
  const p = state.profile;
  if (email && p && p.email !== email) {
    try {
      await updateProfile({ email });
      if (p.username) await fb.setDoc(fb.doc(`usernames/${p.username.toLowerCase()}`), { uid: state.user.uid, email }, { merge: true });
    } catch (e) { console.error(e); }
  }
  // Username sign-in needs the email on the username record. A short-lived version removed it,
  // so put it back if it's missing or out of date.
  if (email && p?.username) {
    try {
      const ref = fb.doc(`usernames/${p.username.toLowerCase()}`);
      const snap = await fb.getDoc(ref);
      if (snap.exists() && snap.data().uid === state.user.uid && snap.data().email !== email) await fb.setDoc(ref, { uid: state.user.uid, email });
    } catch (e) { console.warn("username record repair", e); }
  }
  // Keep this device's notification token fresh.
  if ((notifySettings().enabled || cycleNotifySettings().enabled) && typeof Notification !== "undefined" && Notification.permission === "granted") {
    registerThisDevice({ quiet: true }).catch((e) => console.warn("push refresh", e));
  }
}

const appUrl = () => location.href.split("#")[0].split("?")[0];

async function withBusy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { console.error(e); toast("Something went wrong. Check your connection and try again."); }
  finally { btn.disabled = false; }
}

// ---------- Username and email changes ----------
async function changeUsername(name) {
  if (!/^[A-Za-z0-9_.-]{3,20}$/.test(name)) throw new Error("Usernames are 3–20 letters, numbers, dots, dashes or underscores.");
  const old = state.profile?.username || "";
  if (name === old) return;
  const uidNow = state.user.uid, email = state.user.email;
  const newKey = name.toLowerCase(), oldKey = old.toLowerCase();
  if (newKey !== oldKey) {
    const taken = await fb.getDoc(fb.doc(`usernames/${newKey}`));
    if (taken.exists()) throw new Error("That username is taken. Pick another one.");
    await fb.setDoc(fb.doc(`usernames/${newKey}`), { uid: uidNow, email });
    if (oldKey) await fb.deleteDoc(fb.doc(`usernames/${oldKey}`)).catch((e) => console.warn(e));
  }
  await updateProfile({ username: name });
  renderAll();
}

async function requestEmailChange(newEmail, password) {
  const current = state.user.email;
  if (!newEmail.includes("@")) throw new Error("Enter your new email address.");
  if (newEmail.toLowerCase() === String(current).toLowerCase()) throw new Error("That's already your email.");
  if (!password) throw new Error("Enter your current password.");
  try { await fb.reauth(state.user, current, password); }
  catch (e) { throw new Error(["auth/invalid-credential", "auth/wrong-password"].includes(e?.code) ? "That password is wrong." : authError(e)); }
  try { await fb.verifyBeforeUpdateEmail(state.user, newEmail, { url: appUrl() }); }
  catch (e) {
    if (String(e?.code).includes("continue-uri") || e?.code === "auth/unauthorized-domain") await fb.verifyBeforeUpdateEmail(state.user, newEmail);
    else throw new Error(authError(e));
  }
  return newEmail;
}

// ---------- Account deletion (confirmed through an emailed link) ----------
async function requestDeletionLink(email) {
  try { localStorage.setItem("gct.deleteEmail", email); } catch { /* optional */ }
  await fb.sendSignInLink(fb.auth, email, { url: appUrl() + "?confirm=delete&u=" + encodeURIComponent(state.user?.uid || ""), handleCodeInApp: true });
}

// Second safeguard for emailed delete/reset links: the link names the account it was requested for, and only
// that account can complete it (Firebase also only accepts the email address the link was sent to).
function linkIsForThisAccount(user) {
  const want = new URL(location.href).searchParams.get("u");
  return !want || (user && user.uid === want);
}
function wrongAccountCard(what) {
  deleteCard(`<h2>This link is for a different account</h2>
    <p class="lead">This ${what} link was requested by another account, so nothing has been changed. Sign in to that account and request a new link if you need one.</p>
    <button class="primary" id="waDone">Back to the app</button>`);
  $("#waDone").addEventListener("click", cancelDeleteFlow);
}

// ---------- Period tracker reset, confirmed by an emailed link (like account deletion) ----------
async function requestCycleResetLink(email) {
  try { localStorage.setItem("gct.resetEmail", email); } catch { /* optional */ }
  await fb.sendSignInLink(fb.auth, email, { url: appUrl() + "?confirm=reset-cycle&u=" + encodeURIComponent(state.user?.uid || ""), handleCodeInApp: true });
}

function cycleResetFlowStart() {
  let saved = "";
  try { saved = localStorage.getItem("gct.resetEmail") || ""; } catch { /* optional */ }
  deleteCard(`
    <h2>Confirm period tracker reset</h2>
    <p class="lead">Enter the email of the account whose period tracker you want to reset.</p>
    <form id="rfForm" class="stack" novalidate>
      <div class="field"><label for="rfEmail">Email</label><input id="rfEmail" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" value="${esc(saved)}"></div>
      <button class="primary" type="submit" id="rfGo" style="margin-top:4px">Continue</button>
    </form>
    <p class="form-msg err" id="rfMsg" hidden></p>
    <div class="auth-links"><button id="rfCancel">Keep my period data</button></div>`);
  $("#rfCancel").addEventListener("click", cancelDeleteFlow);
  $("#rfForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#rfEmail").value.trim();
    $("#rfGo").disabled = true;
    try {
      await fb.signInWithLink(fb.auth, email, location.href);
      cycleResetConfirmStep();
    } catch (err) {
      $("#rfMsg").textContent = err?.code === "auth/invalid-action-code" || err?.code === "auth/expired-action-code"
        ? "This reset link has expired or was already used. Request a new one from Profile > Period tracker > Reset period tracker."
        : err?.code === "auth/invalid-email" ? "That email doesn't match the link. Use the email the link was sent to." : authError(err);
      $("#rfMsg").hidden = false;
      $("#rfGo").disabled = false;
    }
  });
}

async function cycleResetConfirmStep() {
  const user = fb.auth.currentUser;
  state.user = user;
  if (!linkIsForThisAccount(user)) { wrongAccountCard("reset"); return; }
  try { state.profile = (await fb.getDoc(fb.doc(`users/${user.uid}`))).data() || {}; } catch { state.profile = state.profile || {}; }
  const name = state.profile?.username || user.email;
  const starts = (state.profile?.cycle?.starts || []).length;
  deleteCard(`
    <h2>Reset the period tracker?</h2>
    <p class="lead">For <b>${esc(name)}</b>: this deletes ${starts ? `all ${starts} logged period${starts === 1 ? "" : "s"}` : "all logged periods"} (starts and ends), cycle and period lengths, daily flow, symptom and mood logs, and period reminder settings. Food, weight and everything else stay. It can't be undone.</p>
    <button class="primary" id="rcGo" style="background:var(--over)">Reset period tracker</button>
    <p class="form-msg err" id="rcMsg" hidden></p>
    <div class="auth-links"><button id="rcCancel">Keep my period data</button></div>`);
  $("#rcCancel").addEventListener("click", cancelDeleteFlow);
  $("#rcGo").addEventListener("click", async (e) => {
    const ok = await confirmDialog("Are you sure?", "All period tracker data for this account will be deleted.", "Reset");
    if (!ok) return;
    e.target.disabled = true; e.target.textContent = "Resetting…";
    try {
      await resetCycleData();
      try { localStorage.removeItem("gct.resetEmail"); } catch { /* optional */ }
      history.replaceState(null, "", appUrl());
      deleteCard(`<h2>Period tracker reset</h2><p class="lead">All period data for ${esc(name)} has been deleted. Everything else is as it was.</p>
        <button class="primary" id="rcDone">Open the app</button>`);
      $("#rcDone").addEventListener("click", () => location.replace(appUrl()));
    } catch (err) {
      console.error(err);
      $("#rcMsg").textContent = "Couldn't finish resetting. Check your connection and open the link again, or request a new one.";
      $("#rcMsg").hidden = false;
      e.target.disabled = false; e.target.textContent = "Reset period tracker";
    }
  });
}

function deleteCard(html) {
  $("#authCard").innerHTML = html;
}

function deleteFlowStart() {
  let saved = "";
  try { saved = localStorage.getItem("gct.deleteEmail") || ""; } catch { /* optional */ }
  deleteCard(`
    <h2>Confirm account deletion</h2>
    <p class="lead">Enter the email of the account you want to delete.</p>
    <form id="dfForm" class="stack" novalidate>
      <div class="field"><label for="dfEmail">Email</label><input id="dfEmail" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" value="${esc(saved)}"></div>
      <button class="primary" type="submit" id="dfGo" style="margin-top:4px">Continue</button>
    </form>
    <p class="form-msg err" id="dfMsg" hidden></p>
    <div class="auth-links"><button id="dfCancel">Keep my account</button></div>`);
  $("#dfCancel").addEventListener("click", cancelDeleteFlow);
  $("#dfForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#dfEmail").value.trim();
    $("#dfGo").disabled = true;
    try {
      await fb.signInWithLink(fb.auth, email, location.href);
      deleteConfirmStep();
    } catch (err) {
      $("#dfMsg").textContent = err?.code === "auth/invalid-action-code" || err?.code === "auth/expired-action-code"
        ? "This delete link has expired or was already used. Request a new one from Profile > Delete my account."
        : err?.code === "auth/invalid-email" ? "That email doesn't match the link. Use the email the link was sent to." : authError(err);
      $("#dfMsg").hidden = false;
      $("#dfGo").disabled = false;
    }
  });
}

async function deleteConfirmStep() {
  const user = fb.auth.currentUser;
  state.user = user;
  if (!linkIsForThisAccount(user)) { wrongAccountCard("delete"); return; }
  let username = "";
  try { const snap = await fb.getDoc(fb.doc(`users/${user.uid}`)); username = snap.exists() ? snap.data().username || "" : ""; } catch { /* shown below */ }
  deleteCard(`
    <h2>Delete ${esc(username || user.email)}?</h2>
    <p class="lead">This erases the login for <b>${esc(user.email)}</b>, the profile, goals, saved foods and the whole food log. It can't be undone.</p>
    <button class="secondary" id="dcBackup">Download a backup first</button>
    <button class="primary" id="dcDelete" style="background:var(--over)">Delete forever</button>
    <p class="form-msg err" id="dcMsg" hidden></p>
    <div class="auth-links"><button id="dcCancel">Keep my account</button></div>`);
  $("#dcCancel").addEventListener("click", cancelDeleteFlow);
  $("#dcBackup").addEventListener("click", (e) => withBusy(e.target, async () => { state.profile = (await fb.getDoc(fb.doc(`users/${user.uid}`))).data() || {}; await downloadBackup(); }));
  armButton($("#dcDelete"), "Tap again to delete forever", async () => {
    try {
      await deleteEverything(user, username);
      try { localStorage.removeItem("gct.deleteEmail"); } catch { /* optional */ }
      history.replaceState(null, "", appUrl());
      deleteCard(`<h2>Account deleted</h2><p class="lead">Everything for ${esc(user.email)} has been erased.</p>
        <button class="primary" id="dcDone">Back to sign in</button>`);
      $("#dcDone").addEventListener("click", () => location.replace(appUrl()));
    } catch (err) {
      console.error(err);
      $("#dcMsg").textContent = "Couldn't finish deleting. Check your connection and open the link again, or request a new one.";
      $("#dcMsg").hidden = false;
    }
  });
}

async function deleteEverything(user, username) {
  const months = await fb.listMonths();
  for (const d of months.docs) await fb.deleteDoc(fb.doc(`users/${user.uid}/months/${d.id}`));
  if (username) {
    const key = username.toLowerCase();
    const snap = await fb.getDoc(fb.doc(`usernames/${key}`));
    if (snap.exists() && snap.data().uid === user.uid) await fb.deleteDoc(fb.doc(`usernames/${key}`));
  }
  await fb.deleteDoc(fb.doc(`users/${user.uid}`));
  await fb.deleteUser(user);
}

function cancelDeleteFlow() {
  state.deleteFlow = false;
  history.replaceState(null, "", appUrl());
  location.replace(appUrl());
}

// ---------- Profile photo ----------
// Stored as a small JPEG inside the profile document (Firebase file storage needs a paid plan).
async function makeProfilePhoto(file) {
  if (!/^image\//.test(file.type)) throw new Error("Pick an image file.");
  if (file.size > 25 * 1024 * 1024) throw new Error("That photo is too large. Pick one under 25 MB.");
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch {
    const url = URL.createObjectURL(file);
    try { const img = new Image(); img.src = url; await img.decode(); bmp = img; } finally { URL.revokeObjectURL(url); }
  }
  const w = bmp.width, h = bmp.height, side = Math.min(w, h);
  const canvas = document.createElement("canvas");
  for (const [size, q] of [[256, 0.82], [200, 0.75], [160, 0.7]]) {
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, size, size);
    ctx.drawImage(bmp, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length < 60000) { bmp.close?.(); return url; }
  }
  bmp.close?.();
  throw new Error("Couldn't shrink that photo enough. Try another one.");
}

// ---------- Export, backup and restore ----------
function saveFile(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function allMonths() {
  const snap = await fb.listMonths();
  return snap.docs.filter((d) => /^\d{4}-\d{2}$/.test(d.id)).map((d) => [d.id, d.data()]).sort((a, b) => a[0].localeCompare(b[0]));
}

async function exportCsv() {
  const months = await allMonths();
  // Text starting with = + - @ (or a tab/CR) could run as a formula in Excel/Sheets, so it gets a leading apostrophe.
  const cell = (v) => { let s = String(v ?? ""); if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [["Date", "Meal", "Food", "Serving", "Servings", "Calories (kcal)", "Protein (g)", "Carbs (g)", "Fat (g)", "Sugar (g)", "Sodium (mg)", "Price paid ($)", "Type of food", "Source"]];
  for (const [, m] of months) {
    for (const date of Object.keys(m.days || {}).sort()) {
      const d = m.days[date] || {};
      for (const meal of MEALS) for (const e of d[meal.id] || []) {
        const q = num(e.qty) || 1;
        const opt = (v, f) => (v == null ? "" : f(num(v) * q));
        rows.push([date, meal.name, e.name, e.serving, r1(q), r0(num(e.kcal) * q), r1(num(e.protein) * q), r1(num(e.carbs) * q), r1(num(e.fat) * q), opt(e.sugar, r1), opt(e.sodium, r0), hasPrice(e) ? num(e.price).toFixed(2) : "", spendTypeName(spendType(e)), e.source]);
      }
    }
  }
  if (rows.length === 1) { toast("Nothing logged yet"); return; }
  saveFile(`food-log-${(state.profile?.username || "me").toLowerCase()}-${todayKey()}.csv`, "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n"), "text/csv");
  toast(`Downloaded ${rows.length - 1} entries`);
}

async function downloadBackup() {
  const months = await allMonths();
  const p = state.profile || {};
  const backup = {
    app: "graces-calorie-tracker", version: 1, exportedAt: new Date().toISOString(),
    profile: { username: p.username || "", goals: p.goals || null, customFoods: p.customFoods || [], recents: p.recents || [],
      cycle: p.cycle || null, cycleColors: p.cycleColors || null, cycleHidden: !!p.cycleHidden, weightMode: p.weightMode || null, scheme: p.scheme || null },
    months: Object.fromEntries(months.map(([id, m]) => [id, { days: m.days || {} }])),
  };
  saveFile(`calorie-tracker-backup-${(p.username || "me").toLowerCase()}-${todayKey()}.json`, JSON.stringify(backup), "application/json");
  toast("Backup downloaded");
}

function parseBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { throw new Error("That file isn't a backup from this app."); }
  if (!b || b.app !== "graces-calorie-tracker" || typeof b.months !== "object") throw new Error("That file isn't a backup from this app.");
  for (const [m, v] of Object.entries(b.months)) {
    if (!/^\d{4}-\d{2}$/.test(m) || typeof v?.days !== "object") throw new Error("This backup file is damaged.");
    for (const d of Object.keys(v.days)) if (!d.startsWith(m + "-")) throw new Error("This backup file is damaged.");
  }
  return b;
}

async function restoreBackup(b) {
  for (const [month, v] of Object.entries(b.months)) {
    const days = {};
    for (const [date, day] of Object.entries(v.days)) {
      // Only real food entries come back: anything else in a hand-edited or damaged file is dropped.
      const entries = (a) => (Array.isArray(a) ? a.filter((e) => e && typeof e === "object" && !Array.isArray(e) && typeof e.name === "string").map((e) => ({ ...e, id: typeof e.id === "string" ? e.id : uid() })) : []);
      days[date] = Object.fromEntries(MEALS.map((m) => [m.id, entries(day?.[m.id])]));
      for (const k of ["weight", "wAm", "wPm"]) if (typeof day?.[k] === "number" && day[k] > 0) days[date][k] = day[k];
      if (day?.cy && typeof day.cy === "object") days[date].cy = day.cy;
    }
    const path = monthPath(month);
    await queueWrite(path, () => fb.setDoc(fb.doc(path), { month, days, updatedAt: new Date().toISOString() }, { merge: true }));
  }
  const patch = {};
  if (b.profile?.goals && typeof b.profile.goals === "object") patch.goals = Object.fromEntries(Object.entries(b.profile.goals).filter(([k, v]) => ["kcal", "protein", "carbs", "fat", "sugar", "sodium"].includes(k) && Number.isFinite(v) && v >= 0));
  if (Array.isArray(b.profile?.customFoods)) {
    const mine = state.profile?.customFoods || [];
    const names = new Set(b.profile.customFoods.map((f) => String(f?.name).toLowerCase()));
    patch.customFoods = [...b.profile.customFoods.filter((f) => f && typeof f === "object" && typeof f.name === "string"), ...mine.filter((f) => !names.has(String(f.name).toLowerCase()))].slice(0, 300);
  }
  if (Object.keys(patch).length) await updateProfile(patch);
  // Preferences and period data from the backup.
  const bp = b.profile || {};
  const prefs = {};
  if (bp.weightMode && ["avg", "low", "high"].includes(bp.weightMode)) prefs.weightMode = bp.weightMode;
  if (bp.scheme && SCHEMES.some((x) => x.id === bp.scheme)) { prefs.scheme = bp.scheme; applyScheme(bp.scheme); }
  if (bp.cycleColors && typeof bp.cycleColors === "object") prefs.cycleColors = bp.cycleColors;
  if (typeof bp.cycleHidden === "boolean") prefs.cycleHidden = bp.cycleHidden;
  if (Object.keys(prefs).length) await updateProfile(prefs);
  if (bp.cycle && typeof bp.cycle === "object") {
    // Add the backup's periods to any already logged here (the clean-up rules drop overlaps).
    const cur = state.profile?.cycle || {};
    const strs = (a) => (Array.isArray(a) ? a.filter(isYmdStr) : []);
    const ends = {};
    for (const src of [cur.ends, bp.cycle.ends]) for (const [k, v] of Object.entries(src && typeof src === "object" ? src : {})) if (isYmdStr(k) && isYmdStr(v)) ends[k] = v;
    const merged = { ...bp.cycle, ...cur, starts: [...new Set([...strs(cur.starts), ...strs(bp.cycle.starts)])].sort(), ends };
    await updateProfile({ cycle: merged }, { replace: true });
    await saveCycle({});
  }
  state.months = {};
  for (const unsub of state.monthSubs.values()) unsub();
  state.monthSubs.clear();
  renderAll();
  rebuildSummaries().catch((e) => console.error(e));
}

// ---------- Notifications ----------
const localTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Singapore"; } catch { return "Asia/Singapore"; } };
const hourLabel = (h) => (h === 0 ? "12am" : h < 12 ? `${h}am` : h === 12 ? "12pm" : `${h - 12}pm`);

function notifySettings() {
  const n = state.profile?.notify || {};
  return {
    enabled: !!n.enabled, every: num(n.every), from: n.from ?? 9, to: n.to ?? 22,
    meals: { breakfast: n.meals?.breakfast ?? null, lunch: n.meals?.lunch ?? null, dinner: n.meals?.dinner ?? null },
    eod: n.eod === undefined ? 21 : n.eod, tokens: Array.isArray(n.tokens) ? n.tokens : [],
  };
}

function notifySummary() {
  const n = notifySettings();
  if (!n.enabled) return "Off";
  const parts = [];
  if (n.every) parts.push(n.every === 1 ? "hourly" : `every ${n.every}h`);
  const meals = Object.values(n.meals).filter((v) => v != null).length;
  if (meals) parts.push(`${meals} meal${meals > 1 ? "s" : ""}`);
  if (n.eod != null) parts.push(`end of day ${hourLabel(n.eod)}`);
  return parts.length ? "On: " + parts.join(", ") : "On";
}

const isStandalone = () => window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function pushSupport() {
  if (!VAPID_KEY || /PASTE/i.test(VAPID_KEY)) return { ok: false, why: "Notifications aren't set up yet: the Web Push key is missing from firebase-config.js. See the README." };
  if (isIos() && !isStandalone()) return { ok: false, why: "On iPhone, notifications only work in the app added to your Home Screen (iOS 16.4 or newer). Add it from Safari's Share menu, open it from the icon, then turn notifications on there." };
  if (!("serviceWorker" in navigator) || typeof Notification === "undefined" || !("PushManager" in window)) return { ok: false, why: "This browser doesn't support notifications. Try Chrome on Android, or the Home Screen app on iPhone." };
  if (Notification.permission === "denied") return { ok: false, why: "Notifications are blocked for this app. Allow them in your phone or browser settings, then come back here." };
  return { ok: true };
}

let messagingMod = null, messagingInst = null;
async function getMessaging() {
  if (!messagingMod) messagingMod = await import(FB + "firebase-messaging.js");
  if (!(await messagingMod.isSupported())) throw new Error("This browser doesn't support notifications.");
  if (!messagingInst) {
    messagingInst = messagingMod.getMessaging(fb.app);
    messagingMod.onMessage(messagingInst, (payload) => {
      const d = payload?.data || payload?.notification || {};
      if (d.title || d.body) toast(d.body || d.title);
    });
  }
  return messagingInst;
}

async function registerThisDevice({ quiet = false } = {}) {
  const support = pushSupport();
  if (!support.ok) throw new Error(support.why);
  if (!quiet && Notification.permission !== "granted") {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw new Error("Notifications weren't allowed. Allow them in your phone or browser settings to get reminders.");
  }
  if (Notification.permission !== "granted") return;
  const messaging = await getMessaging();
  const reg = await navigator.serviceWorker.register("sw.js");
  await navigator.serviceWorker.ready;
  const token = await messagingMod.getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) throw new Error("Couldn't register this device for notifications. Try again.");
  const tokens = notifySettings().tokens;
  if (!tokens.includes(token)) await updateProfile({ notify: { tokens: [token, ...tokens].slice(0, 10) } });
}

async function showLocalNotification(title, body) {
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification(title, { body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "gct-test" });
}

boot();
