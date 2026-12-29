import test from "node:test";
import assert from "node:assert/strict";
import { b64, decryptJSON, derive, encryptJSON, newSalt, un64 } from "../../public/js/vault.js";

test("records can be read back with the right password only", async () => {
  const salt = newSalt();
  const secret = { bank: "Example Bank", note: "₹ और नमस्ते" };
  const stored = await encryptJSON(secret, await derive("correct password", salt));
  assert.ok(!JSON.stringify(stored).includes("Example"));
  assert.deepEqual(await decryptJSON(stored, await derive("correct password", salt)), secret);
  await assert.rejects(async () => decryptJSON(stored, await derive("wrong password", salt)));
  await assert.rejects(async () => decryptJSON(stored, await derive("correct password", newSalt())));
});

test("changed data is rejected, and every save uses a new IV", async () => {
  const key = await derive("correct password", newSalt());
  const [first, second] = [await encryptJSON({ a: 1 }, key), await encryptJSON({ a: 1 }, key)];
  assert.notEqual(first.iv, second.iv);
  const bytes = un64(first.cipher);
  bytes[0] ^= 1;
  await assert.rejects(decryptJSON({ ...first, cipher: b64(bytes) }, key));
});

test("base64 handles large data such as photos", () => {
  const bytes = new Uint8Array(200000).map((_, i) => i % 256);
  assert.deepEqual(un64(b64(bytes)), bytes);
});
