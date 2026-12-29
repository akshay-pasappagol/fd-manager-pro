# FD Manager Pro

Keep a family's fixed deposit (FD) and recurring deposit (RD) records in one place: accounts, maturity dates, reminders, receipts and reports. It works on phones and computers, and offline after the first visit.

## Where the records are

There is no server or shared database. Each visitor's records are encrypted with their own password and stay in their own browser (PBKDF2 and AES-GCM).

- Sharing the link shares the app, not your records.
- The app stays unlocked when the page is refreshed. It locks with "Lock app", when the tab is closed, or after 10 minutes without activity.
- To move records to another device, export a backup and restore it there.
- A forgotten password cannot be reset, and clearing the browser's site data deletes the records. Export backups regularly.
- Reminders appear while the app is open. Reminders with the app closed need a push server, which is not included.
- Calculated maturity values are estimates. Use the bank's own figure when you have it.

## Run it

Needs Node.js 22 or later.

```bash
npm ci
npm start
```

| Command | What it does |
| --- | --- |
| `npm run lint` | Checks the code style |
| `npm test` | Tests the calculations and encryption |
| `npm run test:e2e` | Builds the app and tests it in a desktop and a phone browser (first run `npx playwright install chromium`) |
| `npm run build` | Writes the site to `dist/` |

## Code

| Path | Contents |
| --- | --- |
| `public/js/calc.js` | Interest, dates, formatting and clean-up of restored data |
| `public/js/vault.js` | Encryption |
| `public/js/app.js` | Pages, forms and storage |
| `public/sw.js` | Offline use and updates |

## Releases

Merging to `main` runs every check but does not change the live site. A version tag does.

**Release a new version:** open Actions → Check and release → Run workflow, and enter the next version, such as `v1.3.0`. Or push a tag:

```bash
git tag v1.3.0 origin/main && git push origin v1.3.0
```

1. The checks run on that version.
2. Its built site is saved under Releases, next to every older version.
3. It goes online, and the live site is checked.
4. The release is marked "Latest", which always means the version that is online. If the live check fails, the previous version is put back.

**Go back to an older version:** run the same workflow with the older version, such as `v1.1.0`. It puts the saved copy back online without rebuilding it.

**Release an older commit:** enter its ID as well. Otherwise a new version is made from the newest commit on `main`.

**Save without releasing:** tick "Only save a copy" to keep a version under Releases without putting it online.

**Take the site down:** open Settings → Pages → the "…" menu → Unpublish site. Ask people to export a backup first.
