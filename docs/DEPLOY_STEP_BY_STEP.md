# Deploy the update - step by step (website + API)

This update adds (1) **Phone control (QR)**: every generated conveyor gets its own QR code (edit and view versions, downloadable, printable, shareable); scan it on a phone to watch and change the conveyor live, and (2) a **Conveyor type** row in Step 1 (Automatic, Belt, Plastic modular, Inclined, Roller, Slat chain, Bucket elevator, Screw conveyor) plus **roller conveyors drawn in 3D and in the drawings**. Part 2 is website-only; Part 1 needs **two uploads**, in this order:

1. **API first** (GitHub repo `ultraplast-planner-api` -> Vercel project `ultraplast-planner-api`)
2. **Website second** (GitHub repo `ultraplast-conveyor-planner-Product` -> Vercel project `ultraplast-conveyor-planner`)

Nothing else changes. Existing login, approvals, settings, drawings and examples keep working. Do not change any Vercel Environment Variables.

You need: the GitHub login that owns both repositories, and the files from the zips:
- `ultraplast-BACKEND-update.zip` (5 files, for the API repo (schema, lib/app.js, lib/store.js, lib/crypto.js, test))
- `ultraplast-UPDATE-only.zip` (17 files, for the website repo)

---

## PART A - Update the API (do this first)

### A1. Unzip
Unzip `ultraplast-BACKEND-update.zip` on your computer. You get:
```
schema.sql
lib/app.js
lib/store.js
lib/crypto.js
test/backend.test.js
```

### A2. Upload to GitHub
1. Open https://github.com/ultraplastindia/ultraplast-planner-api (log in).
2. Press **Add file** -> **Upload files**.
3. Drag the **unzipped items** into the page: `schema.sql` and the two folders `lib` and `test`. (Dragging the folders keeps the paths, so the files replace the old ones.)
4. Scroll down. Commit message: `Add live phone control sessions`. Choose **Commit directly to the main branch**. Press **Commit changes**.
5. Open the `lib` folder in GitHub and check that `app.js`, `store.js`, `crypto.js` now show "Add live phone control sessions" as the latest commit.

### A3. Wait for Vercel to redeploy
1. Open https://vercel.com -> project **ultraplast-planner-api** -> **Deployments**.
2. A new deployment starts by itself. Wait until it says **Ready** (about 1 minute).

### A4. Check the API
1. Open `https://ultraplast-planner-api.vercel.app/api/health` in the browser. You must see `"ok": true` and `"db": true`.
2. The new database table (`live_sessions`) is created automatically on the first request. If you want to be sure: log in on the website as admin -> **Settings** -> **Database** -> **Run database setup**.
3. Environment variables stay as they are (`DATABASE_URL`, `AUTH_SECRET`, `SETTINGS_KEY`, `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`, `ALLOWED_ORIGIN`). `ALLOWED_ORIGIN` must be exactly `https://ultraplast-conveyor-planner.vercel.app` (no slash at the end). The phone opens the same website address, so no new address is needed.

---

## PART B - Update the website

### B1. Unzip
Unzip `ultraplast-UPDATE-only.zip`. You get these files (same folder layout as the repository):
```
live.js          (new - phone control)
qr.js            (new - QR code maker)
index.html
app.js
auth.js
calculations.js
cad.js
conveyor3d.js
optional-fields.js
styles.css
config.js        (see the warning below)
HOW_TO_USE.md
docs/Ultraplast-Conveyor-Planner-Guide-v2.pdf
docs/DEPLOY_STEP_BY_STEP.md   (this guide, new)
examples/roller-conveyor.json          (new)
examples/gravity-roller-conveyor.json  (new)
tests/roller.test.js                   (new)
```

> **config.js warning.** The `config.js` in the zip is your repository's file with ONE line changed: the login address is set to
> `auth: { endpoint: 'https://ultraplast-planner-api.vercel.app/api', timeoutMs: 20000 }`.
> If your live website already has this line, the file is the same as yours. If you have changed other lines in your own `config.js` (enquiry address, upload address, costing), keep your own file and only make sure the `auth` line above is the one in it. Phone control cannot work while `auth.endpoint` is empty.

### B2. Upload to GitHub
1. Open the website repository on GitHub (`ultraplast-conveyor-planner-Product`).
2. **Add file** -> **Upload files**.
3. Drag the unzipped files in. For the files inside `docs`, `examples` and `tests`, drag those folders themselves so the paths stay `docs/...`, `examples/...`, `tests/...`.
4. Commit message: `Add phone control by QR code`. Commit directly to **main**.

### B3. Wait for Vercel
1. Vercel -> project **ultraplast-conveyor-planner** -> **Deployments** -> wait for **Ready**.
2. If the browser still shows the old page, press **Ctrl + Shift + R** (hard refresh) once.

---

## PART C - Test it (5 minutes)

**Conveyor types:** on Step 1 you should see a **Conveyor type** row with 8 cards above Layout. Click **Roller**, go to Step 5: the 3D view and the drawings show rollers. Load `examples/roller-conveyor.json` to see one at once.

**Phone control:**

1. Open https://ultraplast-conveyor-planner.vercel.app on the PC and log in.
2. Load an example (**Load JSON**, e.g. `incline-to-filler.json`).
3. Go to Step 5 (results). A **Phone monitoring & remote editing** card with a QR code appears by itself (the header button **Phone control (QR)** opens it too). Try the **Download PNG** button.
4. On the phone, open the camera and scan the QR code, then tap the link. The planner opens with the same conveyor, 3D on top, and a dark bar at the bottom: **LIVE - Connected | Save | Parts | Exit**.
5. On the phone go to **Step 4** and change a segment length. On the PC the value changes within about a second. Change it on the PC; the phone follows.
6. On the results page, move the movable-conveyor sliders on the phone: the 3D conveyor on the PC moves.
7. Press **Reset** on the PC: a **new QR code** appears; the phone shows "session ended".
8. Scan the **View** QR on a second phone: it shows **VIEW - View only** and cannot change anything.
9. Press **Stop phone control** when done.

### If something does not work
| What you see | What to do |
|---|---|
| Button says "needs the Ultraplast backend" | `config.js` has no `auth.endpoint`. Fix the line in B1 and upload again. |
| "Please log in first" | You are not logged in on the PC. Log in, then press the button again. |
| Phone shows the login screen instead of the conveyor | The link/QR is old or ended. Make a new QR on the PC. Also check the phone has internet. |
| "Network error" | `ALLOWED_ORIGIN` on Vercel (API project) must exactly match the website address. After changing it, redeploy the API. |
| `/api/health` shows `db: false` | Re-copy `DATABASE_URL` in Vercel, redeploy, then Settings -> Database -> Run database setup. |
| Changes on the other device are slow | The phone must keep the page open on screen; background tabs pause syncing and catch up when reopened. |

### Good to know
- Only the conveyor inputs go to the server (never contact details, results or prices). Nothing is stored in the browser's localStorage.
- Anyone with the **Edit** link can change that conveyor; the **View** link is read-only. The project link is kept for 30 days after the last change, until **Stop**, or until you start a new project. Same-time edits to different values are merged; to the same value the latest wins with a message.
- Each device keeps its own 3D camera angle and its own current step.
- This was tested with a local copy of the API and a simulated phone. It has not been run against your real Vercel / Neon deployment or a real phone; do Part C once after deploying and tell us if anything differs.

### Going back (rollback)
In Vercel -> the project -> **Deployments**, open the previous deployment -> **...** -> **Promote to Production**. Do this for the website and/or the API. The new database table is harmless if left in place.
