# Club Assessment Platform (prototype)

A working prototype that replaces the Excel and SharePoint club development assessment process. It covers club submission, evidence review, blind double scoring by tick criteria, third assessments, club leads (CDAs) and their feedback, phases with deadlines, an admin-only leaderboard, the gated results release, and an audit log. All clubs, people and evidence are fictional.

## Run it

Requires Node 22. Locally there is no database server to install: it uses PGlite, a full Postgres engine running inside Node. Set `DATABASE_URL` to use a Postgres server instead (as on Render plus Neon); the schema, row level security and triggers are identical.

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000/dev. Emails are not sent; the demo mailbox stands in for email. Send a sign-in link to any demo user, open it, confirm the email address, then copy the 6 digit code from the mailbox.

```bash
npm run reset
```

Wipes the database (stop the app first). The next start re-seeds it. On a running site, use **Reset demo data** on `/dev` instead.

## Demo state

Six fictional clubs, eight assessors, one data officer and one admin. Each club has a lead.

| Phase | State |
|---|---|
| Planning | Finished and closed. Its leaderboard is visible to the admin |
| Staff Qualifications | Scored by one assessor per club, all final. Ready for the admin to close |
| Non-negotiables | All final except Riverside NN9, where the two assessors differ and a third assessor is needed |
| Delivery | Submission period: clubs uploading, assessors can review evidence. Scoring opens after the deadline |
| Outcomes | Submission period |

Suggested walkthrough:

| Sign in as | Try |
|---|---|
| `td@riverside-rovers.example` (club) | Planning is locked after its deadline; upload Delivery evidence; fix the returned D3 |
| `admin@fq-assess.example` | Reconciliation > Riverside > Non-negotiables: assign a third assessor to NN9. Phases: move the Delivery deadline to yesterday to open scoring |
| The third assessor | My work > Third assessments: see both scores and comments, decide |
| An assessor with Delivery items | My work > club: mark criteria Yes, Partial or No, save, lock |
| `sam.reid@fq-assess.example` (Riverside's lead) | Clubs you lead: final scores per reconciled section, write feedback |
| Admin | Close Non-negotiables, see the Planning leaderboard and the assessor statistics |

To show the release without scoring everything by hand, use **Fast-forward to release** on `/dev`. It completes the open phases with dummy data. Then release as the admin and view the club's results.

## Put it online for free (Render plus Neon)

The free setup is a Render web service for the app and a Neon Postgres database for the data. `render.yaml` describes the Render side.

1. **Neon (database)**
   - Sign up at neon.tech and create a project. Region: **AWS Asia Pacific (Singapore)**.
   - On the project dashboard, open **Connect** and turn **Connection pooling off**, so you get the *direct* string.
   - Copy the connection string. It looks like `postgresql://neondb_owner:...@ep-...ap-southeast-1.aws.neon.tech/neondb?sslmode=require`.
2. **Render (app)**
   - Sign up at render.com with GitHub.
   - Choose **New**, then **Blueprint**, then the `Assessment-Project` repository. Render reads `render.yaml`: free plan, Singapore, branch `claude/compassionate-wright-4yxte6`.
   - When asked, paste the Neon string into `DATABASE_URL` and choose a `SITE_PASSWORD`.
3. Wait for the first deploy, which builds the demo data in Neon. Then open the `https://club-assessment-....onrender.com` address, enter the site password, and go to `/dev`.

Good to know:
- **First load is slow after a quiet spell.** The free Render service sleeps after about 15 minutes without visitors, so the first visit afterwards takes 30 to 60 seconds. Data is safe in Neon.
- **No Render disk is needed.** Everything is in Neon, including the OneDrive connection, if used.
- **Keep both services in Singapore.** A database in another region makes every page slow, because each page runs many queries.
- **Optional variables** carry over unchanged: `RESEND_API_KEY` and `MIRROR_TO` for the Power Automate copy, and the `MS_*` variables for a direct OneDrive connection. Set `BASE_URL` only if you use your own domain; Render's address is picked up automatically.
- **Copies wait while the service sleeps.** The OneDrive copy queue runs only while the service is awake, so copies queued during sleep are sent when it wakes.

Locally, the app still uses the built-in database (no setup). To run it against any Postgres, set `DATABASE_URL`.

## OneDrive copy through Power Automate (no Azure needed)

The platform keeps every file. It also emails a copy of each new upload to your mailbox, and a Power Automate flow saves the attachment into the matching OneDrive folder.

- The email subject carries the folder, for example `[ClubAssessment] Club Assessment 2027/Riverside Rovers FC/Delivery/D5 Return To Play Process`.
- File names get the platform number added, for example `plan (412).pdf`, so nothing is overwritten.

To switch it on:
1. Set `MIRROR_TO` (your work email).
2. Set up an email service:
   - **Resend:** `RESEND_API_KEY`. This works on hosts that block email ports.
   - **Or SMTP:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM`.
   - Optional: `MIRROR_MAX_MB`, the largest file to copy (default 20).
3. Build the flow, following Admin, then Storage, then "Step-by-step":
   - trigger: Outlook "When a new email arrives (V3)" with Subject Filter `[ClubAssessment]`
   - a variable with the folder path taken from the subject
   - "Apply to each" attachment, using OneDrive "Create file"
4. On the Storage page, use **Send test email**, then **Copy all existing files**.

Notes:
- The copy is one-way: removals and edits are not copied.
- Sends retry up to five times. Failed or too-large files are listed on the Storage page.

## Document storage: direct OneDrive connection (needs Azure)

Uploaded evidence is stored in the database until OneDrive is connected. After that, new uploads go to OneDrive, and existing files can be moved across. The database keeps each file's record, so access rules stay in the platform: people always open documents through it, never by a OneDrive link.

Folders are created automatically:

```
Club Assessment 2027 / Riverside Rovers FC / Delivery / D4 Sport Science Monitoring, Support & Athletic Development / file.pdf
Club Assessment 2027 / Riverside Rovers FC / Staff Qualifications / Certificates - <person> / certificate.pdf
```

Setup (once). The admin **Storage** page shows these steps with the exact redirect address:

1. In the Azure portal, go to Microsoft Entra ID, then App registrations, then New registration.
   - Choose "Accounts in this organizational directory only".
   - Add a Web redirect URI: `https://<your-site>/admin/storage/callback`.
2. Create a client secret on the app's Certificates & secrets page.
3. Add the Microsoft Graph delegated permissions `User.Read`, `offline_access` and `Files.ReadWrite.AppFolder`.
4. Set these hosting variables: `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_TENANT` (Directory ID) and `SECRET_KEY` (any long random text).
5. Open Admin, then Storage, then **Connect OneDrive**, and sign in with the work account. Then use **Test upload**, and optionally **Move existing files to OneDrive**.

Notes:
- By default the platform can only see its own app folder (`OneDrive > Apps > ...`). If your organisation's OneDrive does not support app folders, set `ONEDRIVE_ACCESS=folder` and grant `Files.ReadWrite` instead. Files then go to `OneDrive > Club Assessment` (or `ONEDRIVE_FOLDER`).
- The sign-in token is encrypted and kept on the volume, next to the database, so demo resets don't disconnect OneDrive. Resetting the demo does not delete files already in OneDrive.
- Removed files go to the OneDrive recycle bin, where they can be recovered for 93 days.
- For real club data, use an FQ-owned SharePoint site rather than a personal OneDrive. The storage code is the same; only the drive it points to changes.

## How it works

**Framework file.** All FQ-specific content lives in `data/frameworks/fq-tier1-2027.json`: line items, weightings, score ranges, tick criteria, outcome bands, thresholds, phases, the partial-planning rule and the O8/O12 rule. The code has no FQ item codes in it. Point `FRAMEWORK_FILE` at a file outside the repo to keep FQ material out of the codebase.

The tick criteria in that file are **placeholders** drafted from the 2027 descriptors, until FQ supplies the final 2027 criteria. The criteria counts follow 2026. Outcome bands come from the 2027 descriptors for O10, O11, O13 and O15, and from the 2026 workbooks for O1 to O7.

**Scoring** (computed by the database, not the browser):
- Tick items: Yes = 1, Partial = 0.5, No = 0. Score = criteria met ÷ number of criteria × item maximum, to one decimal. This is the proportional method, chosen deliberately.
- Outcome value items: the assessor enters the number (players, %, NPS) and the band gives the score.
- Staff items: direct score entry. Non-negotiables: Met or Not met.
- One assessor: Outcomes (data based), Staff Qualifications (calculated, one assessor per club confirms) and compliance non-negotiables NN1-NN6 (yes/no document checks). Two assessors: Planning, Delivery and the shield thresholds NN7-NN9.
- Points = score × weighting. 2027 thresholds: Tier 1 Gold 75%, Silver 60%, Bronze 45%, Development Committed 55% (per FQ; ratings are checked top down, so Tier 1 clubs scoring 45-59% rate Bronze and Development Committed is not reached); Tier 2 Development Committed 55%. Failing a non-negotiable caps the rating at the current shield.

**Assignment.** One row per club × item × slot. There are no fixed pairs. Bulk tools assign one item across a pool (evidence items) or several items at one club (a visit). The database blocks the same person holding both slots on an item, and blocks a second slot on single-assessor items. A club's lead may score their own club.

**Reconciliation.**
- An assessor locks a phase at a club once all their items there are scored.
- When both assessors on an item have locked, equal scores become final automatically.
- Any difference needs a third assessor, who can be anyone except the two who scored the item. The third assessor sees both scores, both comments and the criteria marks, checks the evidence, and their score is final.
- Items with equal scores but different criteria marks are flagged to the admin.
- The admin can override with a reason. The admin never scores.

**Phases.** Each section is a phase with its own submission deadline. After the deadline, club uploads lock unless the admin grants an extension (per club and phase) or reopens an item with upload allowed for 7 days. The admin closes a phase once every item at every club is final.

**Staff qualifications.**
- Clubs pick each person's qualification and years held from FQ's lists.
- The platform calculates a suggested score for each Technical Staff item, using FQ's lookup tables and the automatic rules (`src/staffCalc.js`, tables in the framework file). Age groups average over the coaches listed, so no "case" number is needed.
- Assessors see the suggestion with its working, already filled in, and confirm or adjust it.
- Head of Sports Science and Medicine: the club types the actual qualification and attaches the certificate; the assessor chooses the category (University Degree 3, TAFE/Similar 2, Conditioning training course 1, none 0). This matches how the 2026 rubric was used. The judgement rules, such as "Other" qualifications and heads coaching in their own phase, remain with them.
- The admin sees the calculated total on the club's Staff tab.
- Checked against the 2026 rubric workbooks: Brisbane Strikers 188 (FQ 188), Brisbane City 204.1 (FQ 203.67), once the sports science category is entered.

**Rolling average (Pools A and C).** Planning items assessed this year score the average of this year and last year. Items not chosen keep last year's score. The report shows both figures.

**Ratings.**
- Non-negotiables NN1 to NN6 are Yes/No compliance items and do not change the rating.
- NN7 to NN9 are shield thresholds. Being on notice for the same one two years running, or for more than one in a year, lowers the shield by one level.
- The admin can override any club's rating on the Release page, with a reason that is shown to the club.

**Reviews.** Review requests and outcomes are handled by FQ's official email. After release and before confirmation, the admin applies each agreed outcome on the Reconciliation page with a note. The club's preliminary report updates, and the item shows "Changed after review (+n)". "Confirm ratings" then makes the ratings final, skipping any club with non-negotiable documents outstanding.

**Top 5 lists.** Suggested automatically: strengths are items at full marks, highest weighting first; areas to improve are those with the most points missed. The lead can replace either list with their own choice on their club page.

**Leads (CDAs).**
- A lead sees their clubs' submission progress, and final scores once a section is reconciled.
- A lead never sees individual assessors' scores.
- A lead writes one comment per section once that section is reconciled, plus an overall comment once everything is reconciled.
- Clubs see the comments only after release.

**Leaderboard and statistics (admin only).**
- A phase's ranking appears once the phase is closed. The full ranking appears when every phase is closed.
- Only final items count.
- Assessor statistics show each assessor's average score, their bias against the final scores on the same items, how often their items went to a third assessor, and their tick differences.

**Release.** One action releases results to every club. It is blocked until the internal deadline has passed, every phase is closed, and every lead comment is written. Clubs see the rating and badge first, then the overall comment, then each section with its comment and line-item table. The page prints to PDF.

**Access control is in the database** (`src/schema.sql`):
- Each request runs as `app_club`, `app_assessor` or `app_admin`, with row level security and column grants.
- Clubs have no access to criteria, assignments, scores, leads, resolutions or the audit log.
- Assessors see only their own slots and scores, and evidence only for items they hold.
- Third assessors see the first and second scores for their item only after both have locked.
- The admin sees score values only on locked items. Score entries in the audit log are sealed the same way.
- Triggers compute scores, enforce deadlines and locks, create final scores, and write the audit log.

**Sign-in.**
- A magic link plus a code emailed to the confirmed address, so a forwarded link alone is not enough.
- Only hashed tokens are stored. A new link revokes the old one.
- Club sessions last 7 days; assessor and admin sessions last 8 hours.

## Tests

```bash
npm test
```

Database tests run as each role (plus unit tests for the scoring engine and the staff calculator), with no UI involved: access, blind scoring, tick and value scoring maths, assignment rules, the lock and third-assessor flow, deadlines and extensions, lead visibility, comment and phase-close gates.

```bash
npm run reset && npm start
```

```bash
BASE=http://localhost:3000 npm run e2e
```

Browser walkthrough of the whole cycle through to release, using Playwright.

## Production notes

- **Postgres is supported.** Set `DATABASE_URL` and the app runs on any Postgres 15+ server: Neon, Supabase, Azure Database for PostgreSQL or RDS. It's tested on Postgres 16 with a non-superuser owner account.
- **How access control works on a server.** The owner connection creates the `app_club`, `app_assessor` and `app_admin` roles and joins them. Each request runs `set local role`, so row level security applies even though the app connects as the owner.
- **Use a direct connection string,** not a transaction-pooled one.
- **Evidence storage:** documents live in the database by default. They can go to OneDrive or SharePoint (direct connection), and can also be copied to OneDrive through Power Automate.
- **Before real data:**
  - turn off the demo auto-rebuild and `/dev` (`DEMO_MODE=0`)
  - add proper migrations instead
  - connect a real email provider for sign-in links

## Open items

- **2027 criteria:** replace the placeholder criteria and confirm the O1 to O7 bands when FQ finalises them.
- **Real past club check:** needs one club's final 2026 report, including Staff Qualifications and Non-negotiables.
- **Not built:** the review and appeal process, Tier 2, and the CDA club visit tracker.
- **Leaderboard and results layouts:** waiting on FQ's reference templates.

## Layout

```
data/frameworks/       framework file: items, criteria, bands, thresholds, rules
src/schema.sql         roles, grants, RLS policies, scoring and workflow triggers, audit
src/db.js              PGlite setup and the per-request role switch (asUser)
src/auth.js            magic link + emailed code
src/catalog.js         framework loader
src/scoring.js         points, percentage, rating
src/model.js           shared queries (progress, reconciliation, leaderboard, statistics)
src/seed.js            fictional demo data and the fast-forward helper
src/routes/*.js        club, assessor (incl. third and lead), admin, shared review
test/                  database tests and browser walkthrough
```
