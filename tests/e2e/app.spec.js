import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFile, cp, readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const PASSWORD = "correct horse 1";

// Any script error, or anything the security policy blocks, fails the test
test.beforeEach(async ({ page }) => {
  page.problems = [];
  page.on("pageerror", (error) => page.problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && page.problems.push(message.text()));
});
test.afterEach(async ({ page }) => expect(page.problems).toEqual([]));

const create = async (page, url = "./") => {
  await page.goto(url);
  await page.fill("#password", PASSWORD);
  await page.fill("#confirmPassword", PASSWORD);
  await page.click("#unlockBtn");
  await expect(page.locator("#page-dashboard")).toBeVisible();
};
const unlock = async (page, password) => {
  await page.fill("#password", password);
  await page.click("#unlockBtn");
};
const open = (page, name) => page.click(`[data-page=${name}]`);
const answer = async (page, text) => {
  await expect(page.locator("#askDialog")).toBeVisible();
  if (text !== undefined) await page.fill("#askInput", text);
  await page.click("#askOk");
};
const addAccount = async (page, number) => {
  await open(page, "accounts");
  await page.click("#addAccountBtn");
  await page.fill("#accNumber", number);
  await page.fill("#accBank", "Test Bank");
  await page.fill("#accSeed", "1000");
  await page.click("#accountForm [type=submit]");
  await expect(page.locator("#accountList")).toContainText(number);
};
const addDeposit = async (page, account) => {
  await open(page, "deposits");
  await page.click("#addDepositBtn");
  await page.fill("#bank", "Test Bank");
  if (account) await page.selectOption("#accountId", { label: `${account} · Test Bank (Self)` });
  await page.fill("#amount", "50000");
  await page.fill("#rate", "7");
  await page.fill("#maturity", "2099-01-01");
  await expect(page.locator("#estimate")).toContainText("Tenure");
  await page.click("#depForm [type=submit]");
  await expect(page.locator("#depositList .item")).toHaveCount(1);
};
const balance = (page, account) => page.locator("#accountList .item", { hasText: account }).locator(".amount");

test("records are encrypted, survive a lock, and need the right password", async ({ page }) => {
  await create(page);
  await addDeposit(page);
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  expect(stored).not.toContain("Test Bank");
  await page.click("#lockBtn");
  await expect(page.locator("#lockTitle")).toHaveText("Welcome back");
  await unlock(page, "wrong password");
  await expect(page.locator("#lockError")).toContainText("Incorrect password");
  await unlock(page, PASSWORD);
  await open(page, "deposits");
  await expect(page.locator("#depositList")).toContainText("Test Bank");
});

test("password rules are enforced", async ({ page }) => {
  await page.goto("./");
  await unlock(page, "short");
  await expect(page.locator("#lockError")).toContainText("at least 8");
  await page.fill("#confirmPassword", "something else");
  await unlock(page, PASSWORD);
  await expect(page.locator("#lockError")).toContainText("do not match");
});

test("balances follow a deposit through transfer, edit, break and delete", async ({ page }) => {
  await create(page);
  await addAccount(page, "A-1");
  await addAccount(page, "A-2");
  await addDeposit(page, "A-1");
  await open(page, "accounts");
  await expect(balance(page, "A-1")).toHaveText("₹51,000.00");

  await open(page, "deposits");
  await page.click("#depositList [data-action=openTransfer]");
  await page.click("#transferForm [type=submit]");
  await open(page, "accounts");
  await expect(balance(page, "A-1")).toHaveText("₹1,000.00");
  await expect(balance(page, "A-2")).toHaveText("₹51,000.00");

  await open(page, "deposits");
  await page.click("#depositList [data-action=editDeposit]");
  await page.fill("#amount", "60000");
  await page.click("#addAddition");
  await page.fill("#addAmount0", "500");
  await page.click("#depForm [type=submit]");
  await open(page, "accounts");
  await expect(balance(page, "A-2")).toHaveText("₹61,500.00");

  await open(page, "deposits");
  await page.click("#depositList [data-action=openBreak]");
  await page.selectOption("#breakReason", "Other");
  await page.click("#breakForm [type=submit]");
  await expect(page.locator("#depositList .pill")).toHaveText("Broken");
  await page.click("#depositList [data-action=removeDeposit]");
  await answer(page);
  await expect(page.locator("#depositList .item")).toHaveCount(0);
  await open(page, "accounts");
  await expect(balance(page, "A-2")).toHaveText("₹1,000.00");

  await addDeposit(page, "A-1");
  await page.click("#depositList [data-action=removeDeposit]");
  await answer(page);
  await open(page, "accounts");
  await expect(balance(page, "A-1")).toHaveText("₹1,000.00");
});

test("each action shows its own banner, and dialogs say what they do", async ({ page }) => {
  const shows = async (kind, text) => {
    await expect(page.locator("#banner")).toHaveClass(new RegExp(`show ${kind}`));
    await expect(page.locator("#banner")).toContainText(text);
  };
  await create(page);
  await addDeposit(page);
  await shows("created", "Deposit added");
  await page.click("#banner button");
  await expect(page.locator("#banner")).toBeHidden();

  await page.click("#depositList [data-action=details]");
  await expect(page.locator("#depositDetailDialog")).toHaveAttribute("data-mode", "read");
  await expect(page.locator("#depDetailBody")).toContainText("₹50,000.00");
  await page.click("[data-close=depositDetailDialog]");

  await page.click("#depositList [data-action=editDeposit]");
  await expect(page.locator("#depositDialog")).toHaveAttribute("data-mode", "update");
  await page.click("#depForm [type=submit]");
  await shows("updated", "Deposit updated");
  await page.click("#depositList [data-action=removeDeposit]");
  await answer(page);
  await shows("deleted", "Deposit deleted");
});

test("notifications can be enabled and disabled", async ({ page }) => {
  // Headless Chromium always reports notifications as blocked, so stand in for a visitor who allows them
  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Notification.requestPermission = async () => "granted";
  });
  await create(page);
  await open(page, "settings");
  await expect(page.locator("#remindersSwitch")).toBeChecked();
  await page.uncheck("#remindersSwitch");
  await expect(page.locator("#banner")).toContainText("Notifications disabled");
  await page.reload();
  await expect(page.locator("#remindersSwitch")).not.toBeChecked();
  await page.check("#remindersSwitch");
  await expect(page.locator("#banner")).toContainText("Notifications enabled");
});

test("dashboard totals open the matching records", async ({ page }) => {
  await create(page);
  await page.click("#sampleBtn");
  await expect(page.locator("#todayLabel")).toContainText(String(new Date().getFullYear()));
  await page.click(".stat:has(#statSoon)");
  await expect(page.locator("#page-deposits")).toBeVisible();
  await expect(page.locator("#depositList .item")).toHaveCount(1);
  await open(page, "dashboard");
  await page.click(".stat:has(#statPrincipal)");
  await expect(page.locator("#depositList .item")).toHaveCount(3);
});

test("a receipt photo can be added, viewed and removed", async ({ page }) => {
  await create(page);
  await addDeposit(page);
  await page.click("#depositList [data-action=editDeposit]");
  await page.setInputFiles("#receiptPhoto", "public/icon-192.png");
  await expect(page.locator("#photoPreview")).toBeVisible();
  await page.click("#depForm [type=submit]");
  await page.click("#depositList [data-action=viewPhoto]");
  await expect(page.locator("#photoFull")).toBeVisible();
  await page.click("[data-close=photoDialog]");
  await page.click("#depositList [data-action=editDeposit]");
  await page.click("#clearPhoto");
  await page.click("#depForm [type=submit]");
  await expect(page.locator("#depositList [data-action=viewPhoto]")).toHaveCount(0);
});

test("backup, delete all data, restore", async ({ page }) => {
  await create(page);
  await addDeposit(page);
  await open(page, "settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#exportBtn")]);
  const file = await download.path();
  expect(await readFile(file, "utf8")).not.toContain("Test Bank");

  await page.click("#clearAllHistoryBtn");
  await expect(page.locator("#askInput")).toHaveAttribute("type", "password");
  await answer(page, PASSWORD);
  await expect(page.locator("#askMessage")).toContainText("DELETE ALL");
  await answer(page, "DELETE ALL");
  await expect(page.locator("#statActive")).toHaveText("0");

  await open(page, "settings");
  const upload = { name: "backup.json", mimeType: "application/json", buffer: await readFile(file) };
  await page.setInputFiles("#backupFile", upload);
  await answer(page, "not the password");
  await expect(page.locator("#askMessage")).toContainText("Restore failed");
  await answer(page);
  await page.setInputFiles("#backupFile", upload);
  await answer(page, PASSWORD);
  await expect(page.locator("#askMessage")).toContainText("replace the current records");
  await answer(page);
  await open(page, "deposits");
  await expect(page.locator("#depositList")).toContainText("Test Bank");
});

test("changing the password locks out the old one", async ({ page }) => {
  await create(page);
  await addDeposit(page);
  await open(page, "settings");
  await page.click("#changePassword");
  await answer(page, PASSWORD);
  await expect(page.locator("#askMessage")).toContainText("at least 8");
  await answer(page, "a new password");
  await expect(page.locator("#askMessage")).toContainText("again");
  await answer(page, "a new password");
  await expect(page.locator("#banner")).toContainText("Password changed");
  await page.click("#lockBtn");
  await unlock(page, PASSWORD);
  await expect(page.locator("#lockError")).toContainText("Incorrect");
  await unlock(page, "a new password");
  await open(page, "deposits");
  await expect(page.locator("#depositList")).toContainText("Test Bank");
});

test("sample data fills every page, CSV downloads, and nothing overflows", async ({ page }) => {
  await create(page);
  await page.click("#sampleBtn");
  await expect(page.locator("#maturityAlerts")).toContainText("3 days");
  await expect(page.locator("#samplePanel")).toBeHidden();
  for (const name of ["dashboard", "accounts", "deposits", "family", "documents", "reports", "settings"]) {
    await open(page, name);
    await expect(page.locator(`#page-${name}`)).toBeVisible();
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(extra, `${name} is wider than the screen`).toBeLessThanOrEqual(0);
  }
  await open(page, "reports");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#csvBtn")]);
  expect((await readFile(await download.path(), "utf8")).split("\n")).toHaveLength(4);
});

test("text from records is never run as code", async ({ page }) => {
  await create(page);
  await open(page, "family");
  await page.click("#addMember");
  await page.fill("#memberName", `<img src=x onerror="window.hacked=1">`);
  await page.click("#memberForm button:not([type=button])");
  await expect(page.locator("#familyList")).toContainText("<img src=x");
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test("a refresh keeps the app unlocked and on the same page", async ({ page, context }) => {
  await create(page);
  await addDeposit(page);
  await page.reload();
  await expect(page.locator("#page-deposits")).toBeVisible();
  await expect(page.locator("#depositList")).toContainText("Test Bank");
  await expect(page.locator("#lockscreen")).toBeHidden();
  expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain(PASSWORD);

  // A new tab still needs the password, and locking survives a refresh
  const other = await context.newPage();
  await other.goto("./");
  await expect(other.locator("#lockscreen")).toBeVisible();
  await page.click("#lockBtn");
  await expect(page.locator("#lockscreen")).toBeVisible();
  await page.reload();
  await expect(page.locator("#lockscreen")).toBeVisible();
});

test("a refresh after 10 idle minutes asks for the password", async ({ page }) => {
  await create(page);
  await page.evaluate(() => sessionStorage.setItem("fdmpro.active.v1", Date.now() - 11 * 60 * 1000));
  await page.reload();
  await expect(page.locator("#lockscreen")).toBeVisible();
  await unlock(page, PASSWORD);
  await expect(page.locator("#page-dashboard")).toBeVisible();
});

test("a second tab saving updates the first, and a new password locks it", async ({ page, context }) => {
  await create(page);
  const other = await context.newPage();
  await other.goto("./");
  await unlock(other, PASSWORD);
  await other.click("#sampleBtn");
  await expect(page.locator("#statActive")).toHaveText("2");

  await open(other, "settings");
  await other.click("#changePassword");
  await answer(other, PASSWORD);
  await expect(other.locator("#askMessage")).toContainText("at least 8");
  await answer(other, "a new password");
  await expect(other.locator("#askMessage")).toContainText("again");
  await answer(other, "a new password");
  await expect(page.locator("#lockscreen")).toBeVisible();
  await expect(other.locator("#banner")).toContainText("Password changed");
  await other.reload();
  await expect(other.locator("#page-settings")).toBeVisible();
});

test("an idle session locks itself", async ({ page }) => {
  await page.clock.install();
  await create(page);
  await page.clock.fastForward("11:00");
  await expect(page.locator("#lockscreen")).toBeVisible();
});

test("works offline after the first visit", async ({ page, context }) => {
  await create(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.click("#lockBtn");
  await unlock(page, PASSWORD);
  await expect(page.locator("#page-dashboard")).toBeVisible();
});

test("a new release is offered while unlocked, applied while locked, and keeps records", async ({ page }, testInfo) => {
  // Use a separate copy of the site, so its files can change the way a deployment changes them
  const site = testInfo.outputPath("site");
  await cp("dist", site, { recursive: true });
  const port = 4300 + testInfo.workerIndex;
  const server = spawn("node", ["scripts/serve.js"], { env: { ...process.env, PORT: port, SITE_FOLDER: site } });
  const deploy = (release) => appendFile(`${site}/sw.js`, `\n// release ${release}`);
  const url = `http://localhost:${port}/fd-manager-pro/`;
  try {
    await once(server.stdout, "data");
    await create(page, url);
    await addDeposit(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await deploy(2);
    await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration()).update());
    await Promise.all([page.waitForEvent("load"), page.click("#updateBtn")]);
    await expect(page.locator("#depositList")).toContainText("Test Bank");
    await page.click("#lockBtn");
    await expect(page.locator("#lockscreen")).toBeVisible();

    await deploy(3);
    await page.reload();
    await page.waitForEvent("load", { timeout: 15_000 });
    await unlock(page, PASSWORD);
    await open(page, "deposits");
    await expect(page.locator("#depositList")).toContainText("Test Bank");
    await expect(page.locator("#updateBtn")).toBeHidden();
  } finally {
    server.kill();
  }
});
