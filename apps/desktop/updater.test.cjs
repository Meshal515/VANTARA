'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validUpdate, downloadUpdate, installCommand, attemptFailed } = require('./updater.cjs');

const bytes = Buffer.from('VANTARA installer bytes '.repeat(5000));
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
const url = 'https://github.com/Meshal515/VANTARA/releases/download/windows-v0.2.5/VANTARA-0.2.5-Windows-x64-Setup.exe';
const update = { version: '0.2.5', url, sha256, size: bytes.length };
const fetchOf = (body, status = 200) => async () => new Response(body, { status });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vantara-update-'));

test('only the official published installer is accepted', () => {
  assert.equal(validUpdate(update).url, url);
  // الحساب غيّر اسمه (1 يناير 2027): الملف يُقبل بالاسمين، والبصمة من بيان الاسم الجديد
  assert.equal(validUpdate({ ...update, url: url.replace('Meshal515', 'vu1a') }).url, url.replace('Meshal515', 'vu1a'));
  for (const { manifestUrl } of Object.values(require('./channel.cjs').CHANNELS ?? {})) assert.match(manifestUrl, /^https:\/\/github\.com\/vu1a\/VANTARA\//);
  for (const bad of [url.replace('github.com', 'evil.com'), url + '?x=1', url.replace('Meshal515', 'other'), url.replace('Meshal515', 'vu1a-x'), url.replace('Setup.exe', 'Setup.msi'), 'http://github.com/Meshal515/VANTARA/releases/download/windows-v0.2.5/VANTARA-0.2.5-Windows-x64-Setup.exe'])
    assert.throws(() => validUpdate({ ...update, url: bad }));
  assert.throws(() => validUpdate({ ...update, sha256: 'x' }));
  assert.throws(() => validUpdate({ ...update, size: 0 }));
});

test('downloads, verifies the hash, reports progress and reuses a verified file', async () => {
  const dir = tmp();
  const progress = [];
  const file = await downloadUpdate({ update, dir, fetch: fetchOf(bytes), onProgress: (p) => progress.push(p) });
  assert.deepEqual(fs.readFileSync(file), bytes);
  assert.deepEqual(progress.at(-1), { received: bytes.length, total: bytes.length });
  let fetched = false;
  assert.equal(await downloadUpdate({ update, dir, fetch: async () => { fetched = true; throw new Error('no'); } }), file);
  assert.equal(fetched, false);
});

test('a tampered or truncated download is rejected and leaves nothing runnable', async () => {
  const dir = tmp();
  const tampered = Buffer.from(bytes); tampered[10] ^= 1;
  await assert.rejects(downloadUpdate({ update, dir, fetch: fetchOf(tampered) }), /بصمة/);
  await assert.rejects(downloadUpdate({ update, dir, fetch: fetchOf(bytes.subarray(0, 100)) }), /ناقص/);
  await assert.rejects(downloadUpdate({ update, dir, fetch: fetchOf(Buffer.concat([bytes, bytes])) }), /أكبر/);
  await assert.rejects(downloadUpdate({ update, dir, fetch: fetchOf('', 404) }), /404/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('install command runs the NSIS installer itself (no PowerShell) over the running folder, relaunching only when asked', () => {
  const exe = 'C:\\Users\\مشعل\\AppData\\Local\\Programs\\VANTARA\\VANTARA.exe';
  const installer = "C:\\Users\\O'Neil Smith\\AppData\\Roaming\\VANTARA\\updates\\VANTARA-0.2.5-Setup.exe";
  const now = installCommand({ installer, exe, relaunch: true });
  assert.equal(now.file, installer);
  assert.deepEqual(now.args, ['/S /UPDATE /RELAUNCH /D=C:\\Users\\مشعل\\AppData\\Local\\Programs\\VANTARA']);
  assert.equal(now.options.windowsVerbatimArguments, true);
  assert.equal(now.options.argv0, `"${installer}"`);
  assert.equal(now.options.detached, true);
  assert.doesNotMatch(JSON.stringify(now), /powershell|EncodedCommand|Bypass/i);
  assert.deepEqual(installCommand({ installer, exe, relaunch: false }).args, ['/S /UPDATE /D=C:\\Users\\مشعل\\AppData\\Local\\Programs\\VANTARA']);
  assert.deepEqual(installCommand({ installer, exe, relaunch: true, interactive: true }).args, ['/UPDATE /RELAUNCH /D=C:\\Users\\مشعل\\AppData\\Local\\Programs\\VANTARA']);
  assert.throws(() => installCommand({ installer, exe: 'C:\\bad"dir\\VANTARA.exe', relaunch: true }));
});

test('an update that did not take effect is detected, so the next attempt is visible instead of looping silently', () => {
  assert.equal(attemptFailed({ version: '0.3.0' }, '0.2.9'), true);
  assert.equal(attemptFailed({ version: '0.3.0' }, '0.3.0'), false);
  assert.equal(attemptFailed({ version: '0.3.0' }, '0.3.1'), false);
  assert.equal(attemptFailed(null, '0.2.9'), false);
  assert.equal(attemptFailed({ version: 7 }, '0.2.9'), false);
});

test('a new download keeps the attempt record that drives the visible retry', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'attempt.json'), '{"version":"0.2.5"}');
  fs.writeFileSync(path.join(dir, 'VANTARA-0.2.4-Setup.exe'), 'old');
  await downloadUpdate({ update, dir, fetch: fetchOf(bytes) });
  assert.deepEqual(fs.readdirSync(dir).sort(), ['VANTARA-0.2.5-Setup.exe', 'attempt.json']);
});

test('Debug accepts only a newer Debug build from its own channel and never downgrades', () => {
  const { acceptableUpdate, officialInstallerUrl } = require('./updater.cjs');
  const sha256 = 'a'.repeat(64);
  const debug = build => ({ version: `0.4.${build}`, build, sha256, size: 1000, url: `https://github.com/Meshal515/VANTARA/releases/download/windows-debug-${build}/VANTARA-Debug-0.4.${build}-Windows-x64-Setup.exe` });
  const installed = { channel: 'debug', version: '0.4.12', build: 12 };
  assert.equal(acceptableUpdate(debug(13), installed).build, 13);
  for (const old of [12, 11, 3]) assert.throws(() => acceptableUpdate(debug(old), installed), /ليس أحدث/);
  // مثبّت Stable لا يُقبل في Debug، ولا مثبّت Debug في Stable
  assert.throws(() => acceptableUpdate({ ...debug(13), url: 'https://github.com/Meshal515/VANTARA/releases/download/stable-300/VANTARA-0.0.300-Windows-x64-Setup.exe' }, installed), /لنفس القناة/);
  assert.throws(() => officialInstallerUrl(debug(13).url, 'stable'), /لنفس القناة/);
  // الوسم ورقم البناء في الاسم يجب أن يتطابقا
  assert.throws(() => officialInstallerUrl('https://github.com/Meshal515/VANTARA/releases/download/windows-debug-14/VANTARA-Debug-0.4.13-Windows-x64-Setup.exe', 'debug'), /لا يطابق/);
  assert.throws(() => acceptableUpdate({ ...debug(13), build: undefined }, installed), /بلا رقم بناء/);
});

test('Stable rejects the stale 0.3.x channel when it is not newer by build number', () => {
  const { acceptableUpdate } = require('./updater.cjs');
  const update = { version: '0.0.216', build: 216, sha256: 'b'.repeat(64), size: 10, url: 'https://github.com/Meshal515/VANTARA/releases/download/stable-216/VANTARA-0.0.216-Windows-x64-Setup.exe' };
  assert.equal(acceptableUpdate(update, { channel: 'stable', version: '0.0.215', build: 215 }).version, '0.0.216');
  assert.throws(() => acceptableUpdate({ ...update, version: '0.0.214', build: 214, url: update.url.replaceAll('216', '214') }, { channel: 'stable', version: '0.0.215', build: 215 }), /ليس أحدث/);
});

test('a full disk while downloading is an error the app can show, not a crash or a wait without end', async (t) => {
  const { Writable } = require('node:stream');
  const dir = tmp();
  const full = () => Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
  // قرص يمتلئ أثناء الكتابة، بكل مسار كتابة ممكن (تيار أو مقبض ملف)
  t.mock.method(fs, 'createWriteStream', () => new Writable({ highWaterMark: 1, write(_chunk, _encoding, done) { setImmediate(done, full()); } }));
  const open = fs.promises.open;
  t.mock.method(fs.promises, 'open', async (...args) => { const handle = await open(...args); handle.write = async () => { throw full(); }; return handle; });
  await assert.rejects(downloadUpdate({ update, dir, fetch: fetchOf(bytes) }), /المساحة/);
  t.mock.restoreAll();
  assert.deepEqual(fs.readdirSync(dir), []);
  // بعد أن يحرر المستخدم مساحة: المحاولة نفسها تنجح
  assert.deepEqual(fs.readFileSync(await downloadUpdate({ update, dir, fetch: fetchOf(bytes) })), bytes);
});

test('a connection that goes silent ends the download so the user can try again', { timeout: 10000 }, async () => {
  const dir = tmp();
  let cancelled = false;
  const silent = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(bytes.subarray(0, 1000))); }, cancel() { cancelled = true; } }));
  await assert.rejects(downloadUpdate({ update, dir, fetch: silent, idleMs: 200 }), /انقطع/);
  assert.equal(cancelled, true);
  assert.deepEqual(fs.readdirSync(dir), []);
});
