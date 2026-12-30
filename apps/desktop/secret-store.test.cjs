const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSecretStore } = require('./secret-store.cjs');

const FAKE = 'cf-fake-token-for-tests-only-0000';
const xor = (buf) => Buffer.from(buf.map((b) => b ^ 0x5a));
const storage = (on = true) => ({ isEncryptionAvailable: () => on, encryptString: (s) => xor(Buffer.from(s)), decryptString: (b) => xor(b).toString() });
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vantara-secret-'));

test('a secret comes back whole, and the disk holds neither it nor its name', () => {
  const dir = fresh();
  const call = createSecretStore({ dir, safeStorage: storage() });
  assert.deepEqual(call({ op: 'put', name: 'server:abc', value: FAKE }), { ok: true });
  assert.deepEqual(call({ op: 'get', name: 'server:abc' }), { value: FAKE });
  const [name] = fs.readdirSync(dir);
  assert.ok(!name.includes('abc') && !fs.readFileSync(path.join(dir, name)).includes(FAKE));
  call({ op: 'remove', name: 'server:abc' });
  assert.deepEqual(call({ op: 'get', name: 'server:abc' }), {});
});

test('without Windows encryption nothing is written', () => {
  const dir = fresh();
  const call = createSecretStore({ dir, safeStorage: storage(false) });
  assert.deepEqual(call({ op: 'available' }), { ok: false });
  assert.deepEqual(call({ op: 'put', name: 'a', value: FAKE }), { ok: false });
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a file moved to another name does not open, and names from the page are checked', () => {
  const dir = fresh();
  const call = createSecretStore({ dir, safeStorage: storage() });
  call({ op: 'put', name: 'a', value: FAKE });
  const [a] = fs.readdirSync(dir);
  call({ op: 'put', name: 'b', value: 'other' });
  const b = fs.readdirSync(dir).find((f) => f !== a);
  fs.copyFileSync(path.join(dir, a), path.join(dir, b));
  assert.deepEqual(call({ op: 'get', name: 'b' }), {});
  for (const name of ['', '../x', 'a b', 'x'.repeat(161), 7]) assert.throws(() => call({ op: 'get', name }), /bad_name/);
  assert.throws(() => call({ op: 'put', name: 'a', value: 'x'.repeat(5000) }), /bad_value/);
  assert.throws(() => call({ op: 'list', name: 'a' }), /bad_op/);
});
