# FD Manager Pro

Keep a family's fixed deposit (FD) and recurring deposit (RD) records in one place: accounts, maturity dates, reminders, receipts and reports. It works on phones and computers, and offline after the first visit.

## Where the records are

There is no server or shared database. Each visitor's records are encrypted with their own password and stay in their own browser (PBKDF2 and AES-GCM).

- Sharing the link shares the app, not your records.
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

## Deployment

1. A pull request runs lint, unit tests, browser tests, a dependency audit and a security scan.
2. Merging to `main` runs them again, then deploys to GitHub Pages. A failed check stops the deployment.
3. The live site is then checked: it must serve the new commit and every file.

**Roll back:** open Actions → Check and deploy → Run workflow, and enter an earlier commit.

**Take it down:** open Settings → Pages → the "…" menu → Unpublish site. Ask people to export a backup first.
