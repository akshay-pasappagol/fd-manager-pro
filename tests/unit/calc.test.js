import test from "node:test";
import assert from "node:assert/strict";
import { accountBalance, csvCell, esc, estimate, normalise, principal, progress, status, tenureLabel, todayISO } from "../../public/js/calc.js";

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} is not ${expected}`);
const inDays = (n) => {
  const date = new Date();
  date.setDate(date.getDate() + n);
  return todayISO(date);
};

test("an FD compounds at the chosen frequency", () => {
  // Four years including one leap day is exactly 4 x 365.25 days
  const fd = { type: "FD", amount: 100000, rate: 8, frequency: 4, opened: "2024-01-01", maturity: "2028-01-01" };
  near(estimate(fd), 100000 * 1.02 ** 16);
  near(estimate({ ...fd, frequency: 1 }), 100000 * 1.08 ** 4);
});

test("an FD without interest or time returns the amount kept, with top-ups", () => {
  const fd = { type: "FD", amount: 1000, rate: 0, opened: "2025-01-01", maturity: "2026-01-01", additions: [{ amount: 250 }] };
  assert.equal(principal(fd), 1250);
  assert.equal(estimate(fd), 1250);
  assert.equal(estimate({ ...fd, rate: 7, maturity: fd.opened }), 1250);
});

test("an RD adds interest to each monthly instalment", () => {
  const rd = { type: "RD", amount: 1000, rate: 12, opened: "2025-01-01", maturity: "2026-01-01" };
  let expected = 0;
  for (let month = 0; month < 12; month++) expected = (expected + 1000) * 1.01;
  near(estimate(rd), expected);
  assert.equal(estimate({ ...rd, rate: 0 }), 12000);
});

test("status follows the maturity date, and broken deposits stay broken", () => {
  assert.equal(status({ maturity: inDays(-1) }), "Matured");
  assert.equal(status({ maturity: inDays(0) }), "Maturing soon");
  assert.equal(status({ maturity: inDays(30) }), "Maturing soon");
  assert.equal(status({ maturity: inDays(31) }), "Active");
  assert.equal(status({ maturity: inDays(31), status: "Broken" }), "Broken");
});

test("account balance is the opening balance plus its history", () => {
  assert.equal(accountBalance({ seedBalance: 100, history: [{ amount: 50 }, { amount: -30 }] }), 120);
  assert.equal(accountBalance(null), 0);
});

test("today is the local date", () => {
  assert.equal(todayISO(new Date(2026, 0, 5, 0, 30)), "2026-01-05");
});

test("tenure reads naturally", () => {
  assert.equal(tenureLabel({ opened: "2024-01-01", maturity: "2028-01-01" }), "4 years");
});

test("text is made safe for the page and for spreadsheets", () => {
  assert.equal(esc(`<img src=x onerror="a('b')">`), "&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;");
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell("=1+1"), `"'=1+1"`);
  assert.equal(csvCell(-5), '"-5"');
});

test("restored records are cleaned up", () => {
  assert.throws(() => normalise({ hello: 1 }), /does not contain/);
  const data = normalise({ deposits: [null, { type: "<b>", status: "Transferred", receiptPhoto: "javascript:alert(1)" }] });
  assert.deepEqual(data.deposits, [{ type: "FD", status: undefined, receiptPhoto: null }]);
  assert.equal(data.members[0].id, "self");
  assert.deepEqual(data.accounts, []);
});

test("progress runs from 0 to 100 over the term", () => {
  const fd = { opened: "2025-01-01", maturity: "2025-01-11" };
  assert.equal(progress(fd, new Date(2024, 0, 1)), 0);
  assert.equal(progress(fd, new Date(2025, 0, 6)), 50);
  assert.equal(progress(fd, new Date(2026, 0, 1)), 100);
  assert.equal(progress({ opened: "2025-01-01", maturity: "2025-01-01" }), 100);
});
