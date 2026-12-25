# Grace's Calorie Tracker

A free calorie tracker for food eaten in Singapore. It runs in any phone browser and can be added to the home screen like an app.

- **Hosting:** GitHub Pages (free) at `https://darrellym.github.io/Personal-Projects/calorie-tracker/`
- **Login and database:** Google Firebase, free Spark plan
- **Packaged food lookup:** Open Food Facts (free)
- No Claude account, subscription or paid API is needed.

## Features
- Sign in with a username or email, plus a "Forgot password?" email link
- Progress bars for Calories, Protein, Carbs, Fat and Sugar; week date strip (Mon–Sun) with dots for breakfast, lunch and dinner; a month calendar (calendar button) where you can tap a day or type a date (DD/MM/YYYY), up to 10 years back; "Back to today" when viewing another day
- 4 optional meals: Breakfast, Lunch, Dinner, Supper
- **Scan:** live barcode scanning on the phone. The camera image is never saved or uploaded; only the barcode number is looked up. Unknown products can be entered once and are recognised on the next scan.
- **Food search:** about 3,000 foods with official data (HPB's SG FoodID for hawker and everyday food, McDonald's, KFC, Subway and 7-Eleven Singapore, Ya Kun drinks), packaged products from Open Food Facts, and labelled estimates for chains that publish nothing. Understands local names ("cai fan", "kopi siew dai", "CKT") and small typos.
- **Faster logging:** quick add (just calories), portion sizes (small / regular / large / grams), favourites, recent foods, "same as yesterday's lunch", and copying a whole day
- **Edit entries:** tap any logged food to change its numbers, servings or meal; swipe it left to delete it (with Undo)
- **Picks:** local dishes and low-sugar drinks that fit the calories left today
- **Prices (optional):** type what you paid when logging, or later by tapping the entry. Nothing is filled in automatically. Prices show on each food, each meal and the day.
- **Statistics tab:** Spending and Weight. Spending: totals per day, week, month or year, with a bar chart (amount above each bar, price scale on the side; Month shows every month of the year, Year shows every year; tap a bar to open that period), a breakdown by type of food (fast food, hawker, bubble tea and drinks, café, convenience store, groceries, other) with a filter, and top spends. The type is guessed from where the food comes from and can be changed per entry. Weight: week, month and 90-day line charts with a kg scale; Change is the latest day's weight minus the first day's inside that chart (0 with fewer than two days). Weeks run Monday to Sunday.
- **Weight (optional):** a Day and a Night reading per day in kg (either can be left empty) from the card under the meals, with the change since the last day. In Statistics → Weight (week, month, 90 days), each day counts as Avg (the average of the two, or the only one logged), Low, or High; the Month chart shows a bar per week (days 1–7, 8–14, 15–21, 22–end) with the average, lowest or highest weight recorded that week. The choice is saved to the account. Stored with that day's log (older single readings count as the Day reading).
- **Panels** (search, history, statistics, profile…) close with the ✕ or by dragging them down. The phone's back button steps back through panels instead of leaving the app.
- **Works offline** once it has been opened online on that device: the app, food list, packaged foods and Firebase code are kept on the phone, past data you've viewed is cached, and anything logged offline syncs when the connection returns. Needs internet: signing in, barcode lookups, online product search, account changes, reminders, and history/statistics for periods never opened on that device.
- **Unsaved typing is kept for 2 minutes** (on that device): if a panel is closed by accident or the app is left mid-entry, reopening it (or the app) brings back what was typed. Passwords are never kept.
- **Period tracker** (calendar-with-droplet button; can be hidden in Profile): log period start dates; the app works out the average cycle length (28 days until two periods are logged; adjustable), shows today's cycle day and phase, the next expected period, and a month calendar coloured by phase (period, follicular, fertile window, predicted ovulation, luteal, PMS days; predictions lighter). Tap any day for its cycle day, common symptoms and effects on energy, mood, appetite and weight. Each logged period says whether it came early, late or on time against the usual cycle (3+ days counts), with possible reasons; while a period is overdue, those days show as late and predictions move forward from tomorrow. Periods have a start and an end: "My period ended today" during a period, or tap any day in the calendar and use the "Selected" bar under it ("Period started this day" / "Period ended this day"); logged ends give each period its real length and the app predicts with the average logged period length (5 days until ends are logged), flagging periods notably shorter or longer than usual. A daily log records flow (spotting, light, medium, heavy), symptoms and mood; it's stored on the day (`cy`) without touching that day's food. Cycle history shows average cycle and period lengths with their ranges. Period reminders (Profile → Period tracker → Remind me): choose any of 3 days / 2 days / 1 day before and on the day the period is expected, the day before and the day it's expected to end (only while no end is logged), and the time; sent by the same hourly job (`decideCycle` in `scripts/notify/reminders.mjs`, settings in `cycleNotify`). "Reset period tracker" (Profile → Period tracker) is confirmed through a link emailed to the account's address, like account deletion (`?confirm=reset-cycle`); it deletes all period data and daily period logs but keeps food, weight and preferences. Profile → Period tracker has the on/off switch and a colour for each phase (red, orange, yellow, green, teal, blue, indigo, violet, pink, grey). General information, not medical advice or contraception. Stored in the profile (`cycle`).
- **Zi char search**: searching "zi char" (or "tze char") lists HPB's zi char dishes (`ZI_CHAR` in app.js: sweet and sour pork, kung po chicken, cereal prawn, hot plate tofu, sambal kangkong, egg fuyong, hor fun…), and common local names find HPB's spellings (kung pao/gong bao → Kung po, egg foo young → Egg fuyong, har cheong gai → Prawn paste chicken, fried tofu → Tahu goreng / Hot plate tofu, kangkong belacan → Sambal kangkong; `SYNONYMS`). Dishes HPB hasn't measured (e.g. coffee pork ribs, marmite chicken, yam ring) aren't added, since there's no official figure.
- **Extras on hawker dishes**: HPB cooked dishes (rice, noodle, meat, seafood, egg, tofu and vegetable dishes, set meals) get an Extras section: 58 of them: more rice or noodles, chicken (steamed, roasted, fried chicken, cutlet, wing, drumstick, chicken chop, nuggets, seaweed chicken, sausage), duck, char siew, siew yoke, lor bak, ngoh hiang, fish ball, fishcake, otah, prawns, eggs (fried, boiled, braised, salted), tau pok, tau kwa, tempeh, vegetables, begedil, hashbrown, sambal, achar, curry and lor bak gravy, each with a − / + count per serving. The most likely extras for the dish come first (chicken rice → chicken rice, steamed chicken, egg; nasi lemak → rice, cutlet, wing, egg, ikan bilis, sambal; duck rice → rice, duck, braised egg, tau kwa; economy rice, nasi padang, lor mee and noodles have their own). Every extra is a real HPB SG FoodID record at a stated portion (`EXTRAS` in app.js); "Steamed chicken" is HPB's steamed chicken rice plate minus its rice-only plate; HPB's fried drumstick is measured without skin, so it's labelled "(skinless)". The portion list also has Upsized (1½×) and Double (2×). A dish with extras is logged as one entry ("Chicken rice + fried egg…", values per serving, extras listed on its edit screen); Recents keeps the plain dish. Drinks, desserts, plain ingredients, chains and packaged foods don't show extras.
- **App tutorial**: a guided tour that spotlights each button and screen in turn (main screen, then the food search, Statistics and Profile panels) with Back / Next / End tutorial. It starts by itself the first time a new account opens the app (`tourDone: false` is set at sign-up; accounts made before it existed don't get it automatically) and can be replayed from Profile → App tutorial. While it runs the app is locked: everything behind it is `inert`, a full-screen layer catches taps, scrolls and swipes, only the tour's keys work (Tab, arrows, Enter/Space, Esc to end), and the phone's back button goes to the previous step. Ending or finishing saves `tourDone: true` and returns to today's home screen; nothing else is changed. Steps for parts that aren't showing (e.g. period tracker turned off) are skipped.
- **Colour theme:** Purple, Baby pink or Baby blue (Profile → Colour theme), saved to the account
- **History:** search past foods (e.g. "bubble tea") over 7 days, 30 days, this month, this year or all time, or see daily totals and the most-eaten foods
- **Profile:** edit daily goals; change username (instant) or email (confirmed by a link sent to the new address); reset password; sign out
- **Notifications** (optional, per person): every 1–4 hours within chosen hours, meal reminders if a meal isn't logged by a set time, and an end-of-day reminder if nothing was logged. Sent hourly by a free GitHub Actions job.
- **Your data:** download the log as a spreadsheet (CSV; text that could act as a formula is neutralised), download a full backup (food, prices, weights, period data and daily period logs, goals, saved foods and preferences), restore from a backup
- **Delete account:** confirmed through a link emailed to the account's address; erases the login and all data

## One-time setup (about 10 minutes)

### 1. Create the Firebase project
1. Go to https://console.firebase.google.com and sign in with a Google account.
2. **Create a project.** Name it e.g. `graces-calorie-tracker`. Google Analytics isn't needed.
3. **Turn on login:** Build > **Authentication** > Get started > Sign-in method > **Email/Password** > Enable > Save.
4. **Allow the website:** Authentication > Settings > **Authorized domains** > Add domain > `darrellym.github.io`.
5. **Create the database:** Build > **Firestore Database** > Create database > choose location **asia-southeast1 (Singapore)** > Start in **production mode** > Create. The location can't be changed later.
6. **Add the security rules:** Firestore Database > **Rules** tab > replace everything with the contents of [`firestore.rules`](firestore.rules) > **Publish**.
7. **Get the settings:** Project settings (gear icon) > General > Your apps > **Web** (`</>`) > give it a nickname > Register app. Copy the `firebaseConfig` values into [`firebase-config.js`](firebase-config.js). They're safe to publish; the rules in step 6 are what protect the data.

### 2. Publish the website
1. On GitHub: repo **Settings** > General > Danger Zone > **Change visibility** > Public. Free GitHub Pages only works for public repos. Only the code becomes public; the food logs stay in Firebase.
2. Repo **Settings** > **Pages** > Source: Deploy from a branch > Branch: `main`, folder `/ (root)` > Save.
3. After a minute or two the app is live at `https://darrellym.github.io/Personal-Projects/calorie-tracker/`.

### 3. Turn on email links (needed for "Delete my account")
Authentication > **Sign-in method** > click **Email/Password** > switch on **Email link (passwordless sign-in)** > Save.

### 4. Set up notifications (optional; needed for reminders)
1. **Web Push key:** Project settings > **Cloud Messaging** tab > *Web configuration* > **Web Push certificates** > **Generate key pair**. Copy the key pair (a long string starting with `B`) into `FIREBASE_VAPID_KEY` in [`firebase-config.js`](firebase-config.js). This key is public.
2. **Service account key:** Project settings > **Service accounts** tab > **Generate new private key** > Generate key. A `.json` file downloads. **This one is secret:** never commit it, send it to anyone, or paste it into chat.
3. **Give it to GitHub:** repo **Settings** > **Secrets and variables** > **Actions** > **New repository secret**. Name: `FIREBASE_SERVICE_ACCOUNT`. Secret: open the `.json` file in a text editor and paste all of it. Click **Add secret**, then delete the downloaded file.
4. **Test it:** repo **Actions** tab > **Calorie tracker reminders** > **Run workflow**. A green tick means it worked. After that it runs every hour by itself.

### 5. Create the accounts and install on phones
1. Open the link and tap **Create an account**. Each person makes their own, with a password of at least 6 characters.
2. **iPhone:** open the link in Safari > Share > **Add to Home Screen**. **Android:** open it in Chrome > ⋮ menu > **Add to Home screen** (or **Install app**).
3. On a new phone, open the link and sign in. Everything is still there.

## Notifications: how they work
Period reminders use the same job and devices as food reminders; they can be on without the food ones.

- Each person turns them on in **Profile > Notification settings**. Their phone is registered with Firebase Cloud Messaging (free) and the settings are saved in their profile.
- `.github/workflows/notify.yml` runs every hour (free on public repos). It runs `scripts/notify/notify.mjs`, which checks each person's settings and today's log in their time zone, and sends any reminder that's due. The rules are in `scripts/notify/reminders.mjs`, with tests in `reminders.test.mjs`.
- Each kind of reminder is sent at most once per time slot. Meal and end-of-day reminders are skipped if food was already logged.
- **Limits:** GitHub doesn't guarantee the schedule: when it's busy it starts the hourly job late or skips runs (in Dec 2026 it ran only 2–3 times a day), so reminders can arrive hours late, and a meal reminder is skipped once the job is 3+ hours late. A free outside scheduler (e.g. cron-job.org starting the workflow every hour) would make them reliable. iPhones need iOS 16.4+ and the app added to the Home Screen from Safari. GitHub pauses scheduled jobs after 60 days without repo activity; the job re-enables itself each run, but if reminders ever stop, check the **Actions** tab and click **Enable workflow**.

## Where the nutrition numbers come from
Every food carries a tag shown in the app:

| Tag | Source | Refreshed |
|---|---|---|
| **Official** | HPB [SG FoodID](https://pphtpc.hpb.gov.sg/web/sgfoodid) (lab-analysed and label data for local food), [McDonald's Singapore](https://www.mcdonalds.com.sg/nutrition-calculator), [KFC Singapore](https://www.kfc.com.sg/nutritionandallergen), [Subway Singapore](https://subwayisfresh.com.sg/wp-content/uploads/2022/02/Singapore-Nutrition-Information-Webguide-Feb-2022.pdf) (Feb 2022 guide), [7-Eleven Singapore](https://www.7-eleven.com.sg/products) (7-Select meals and 7Café drinks), [Five Guys Singapore](https://www.fiveguys.sg/nutritional-allergy-information/) (per-part guide; burgers and shakes are built from the parts), [Ya Kun](https://app.yakun.com/nutritional-information) drinks | By running `scripts/foods/build.py` after updating the snapshots in `scripts/foods/sources/` |
| **Label** | [Open Food Facts](https://world.openfoodfacts.org) products sold in Singapore (nutrition labels typed in by volunteers) | Weekly, automatically (`.github/workflows/packaged-foods.yml` → `data/packaged.json`) |
| **Estimate** | Chains with no published Singapore data (Jollibee, Burger King, Old Chang Kee, Starbucks, bubble tea, Stuff'd, Potato Corner…). Texas Chicken and Guzman y Gomez use those brands' official Malaysian and Australian figures, which aren't stated to apply to Singapore. Most others are rough values from general knowledge, not a published source. LiHO drinks use the midpoint of the ranges on the unofficial fan site [lihoteasg.org](https://lihoteasg.org/liho-calories/) | Edit `scripts/foods/sources/estimates.json` / `liho-lihoteasg.json` |
| **Yours** | Manual entries, quick adds and anything you edit | — |

Licences: SG FoodID data is used under [HPB's licence](https://file.go.gov.sg/termsofuse-hpbsgfoodid.pdf), which requires the credit shown in the app under Profile → "Where the nutrition numbers come from". Open Food Facts data is under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).

To add a food permanently for everyone, add it to `scripts/foods/sources/estimates.json` (or a new source file) and run `python3 scripts/foods/build.py`.

## How the data is stored

| What | Where |
|---|---|
| Logins (email and password) | Firebase Authentication. Passwords are stored by Google in hashed form; nobody can read them, including you |
| Profile (username, goals, saved foods, notification settings and device tokens) | Firestore `users/{userId}` |
| Food log | Firestore `users/{userId}/months/{YYYY-MM}`: one document per month, so 10 years is about 120 per person |
| Monthly summaries | Firestore `users/{userId}/months/_s-{YYYY-MM}`: small per-month totals (days logged, calories, sugar, most-eaten foods, spending by type, top spends), kept up to date by the app whenever a month changes. Statistics → Month/Year and History → This year/All time read these instead of every entry, so they download a few dozen KB even after 10 years. Built once automatically for older data (and again after restoring a backup) |
| Username lookup | Firestore `usernames/{name}`, which maps a username to its email so people can sign in with either |
| App code | This repo, served by GitHub Pages |

The security rules let each signed-in person read and write **only their own** profile and log.

## Maintaining it
- **Changing the app:** edit the files and push to `main`. GitHub Pages updates in a minute or two, and phones pick up the new version the next time the app is opened.
- **Adding foods:** add rows to `foods.js` (the format is described at the top of the file).
- **Seeing or fixing data:** Firebase console > Firestore Database > Data.
- **Seeing or removing users:** Firebase console > Authentication > Users. From here you can also send a password reset or disable an account.
- **Customising the reset email:** Authentication > Templates > Password reset (sender name, subject).

## Things to watch
- **Free plan limits** (Firestore Spark): 1 GiB stored, 50,000 reads and 20,000 writes a day. A couple of people logging daily use well under 1% of this. If a limit is hit, saving pauses until the next day. Nothing is charged unless you upgrade the plan yourself.
- **Don't delete the Firebase project.** That deletes every account and log. Firestore's automatic backups are a paid feature, so use **Profile > Download a full backup** now and then.
- **Keep the service account key secret.** It can read and change all data. If it ever leaks: Google Cloud console > IAM & Admin > Service accounts > the firebase-adminsdk account > Keys > delete it, then generate a new one and update the GitHub secret.
- **Usernames reveal emails:** looking up a username returns its email address, which is how username sign-in works without a paid server. Anyone who knows a username could find its email.
- **Firebase emails** (password reset, email change, delete links) come from `noreply@<project>.firebaseapp.com` and may land in spam.
- **Open Food Facts** is run by volunteers. Some Singapore products are missing or have wrong values; enter those manually once.
- **The camera needs HTTPS** (GitHub Pages provides it) and permission in the browser. If it's blocked, use "Take a photo instead" or type the barcode number.
- **Dates follow each phone's clock and time zone.**
- **Two phones editing the same day at the same moment:** the last save wins.
- **Nutrition values are a guide.** Official values are for standard portions; hawker portions vary by stall, and estimates are only typical values.
- **Weekly packaged-food refresh** commits to `main` from GitHub Actions. Pull before pushing your own changes (`git pull`).

## Files
- `index.html`: layout and styles
- `app.js`: app logic (login, sync, scanner, picks, history)
- `data/foods.json`: the main food list (built by `scripts/foods/build.py` from `scripts/foods/sources/`)
- `data/packaged.json`: packaged products (built weekly by `scripts/packaged/build.mjs`)
- `firebase-config.js`: your Firebase project settings
- `firestore.rules`: database security rules, pasted into the Firebase console
- `manifest.json`, `sw.js`, `icons/`: home-screen app and offline support
- `vendor/zxing-browser.js`: barcode reader (`@zxing/browser` 0.1.5, bundled)
- `scripts/notify/`: hourly reminder job (`firebase-admin`), run by `.github/workflows/notify.yml`
