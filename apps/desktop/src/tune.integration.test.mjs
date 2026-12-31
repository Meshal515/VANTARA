// لغات الشخص من طرف لطرف على ويندوز: يغيّر ترتيبه في الإعدادات (prefs نفسها)، وmpv الحقيقي يشغّل المسار المطابق من ملف أوله روسي.
//   VANTARA_MPV_LINUX=/usr/bin/mpv xvfb-run -a node --test apps/desktop/src/tune.integration.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDesktopServices } from './services.mjs';

const mpv = process.env.VANTARA_MPV_LINUX;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15_000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await wait(40); } throw new Error('انتهت المهلة'); }

test('mpv الحقيقي: الترتيب في الإعدادات هو ما يُسمع وما يُقرأ', { skip: !mpv, timeout: 90_000 }, async (t) => {
  const disk = new Map();
  globalThis.localStorage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) };
  const { setPref } = await import('../../web/lib/prefs.js');
  const { heardFromPlayer, playerTune } = await import('../../web/lib/tune/player.js');

  const dir = await mkdtemp(join(tmpdir(), 'vantara-tune-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const srt = async (lang) => { const f = join(dir, `${lang}.srt`); await writeFile(f, `1\n00:00:00,000 --> 00:00:20,000\n${lang}\n`); return f; };
  const video = join(dir, 'owned.mkv'), subs = [await srt('rus'), await srt('eng'), await srt('ara')];
  const sound = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=20'];
  const make = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=12:duration=20', ...sound, ...sound, ...sound, ...sound, ...subs.flatMap((f) => ['-i', f]),
    '-map', '0:v', '-map', '1:a', '-map', '2:a', '-map', '3:a', '-map', '4:a', '-map', '5:s', '-map', '6:s', '-map', '7:s', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:s', 'srt',
    '-metadata:s:a:0', 'language=rus', '-metadata:s:a:1', 'language=jpn', '-metadata:s:a:2', 'language=eng', '-metadata:s:a:3', 'title=Korean', '-disposition:a:0', 'default', '-disposition:a:1', '0', '-disposition:a:2', '0', '-disposition:a:3', '0',
    '-metadata:s:s:0', 'language=rus', '-metadata:s:s:1', 'language=eng', '-metadata:s:s:2', 'language=ara', '-disposition:s:0', 'default', '-disposition:s:1', '0', '-disposition:s:2', '0', video], { stdio: 'inherit' });
  assert.equal(await new Promise((r) => make.once('exit', r)), 0);
  const bytes = await readFile(video);
  const source = http.createServer((req, res) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ''); const from = m ? Number(m[1]) : 0, to = m && m[2] ? Math.min(Number(m[2]), bytes.length - 1) : bytes.length - 1;
    res.writeHead(m ? 206 : 200, { 'content-type': 'video/x-matroska', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(m ? { 'content-range': `bytes ${from}-${to}/${bytes.length}` } : {}) });
    res.end(bytes.subarray(from, to + 1));
  });
  await new Promise((r) => source.listen(0, '127.0.0.1', r)); t.after(() => { source.closeAllConnections(); source.close(); });
  const { default: https } = await import('node:https'), { default: dns } = await import('node:dns/promises');
  t.mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  t.mock.method(https, 'request', (url, options, cb) => http.request(`http://127.0.0.1:${source.address().port}${url.pathname}`, { ...options, lookup: undefined }, cb));
  // جهاز الاختبار بلا مخرج صوت: بلا هذا يترك mpv كل المسارات
  const log = join(dir, 'mpv.log'), quiet = join(dir, 'mpv'); await writeFile(quiet, `#!/bin/sh\nexec ${mpv} --ao=null --log-file=${log} "$@"\n`); await chmod(quiet, 0o755);
  const events = [];
  const services = createDesktopServices({ userData: dir, binaries: { rqbit: '/not-used', mpv: quiet }, onEvent: (e) => events.push(e) }); t.after(() => services.close());

  let n = 0;
  /** ما يعمل فعلًا بعد أن يستقر: مسار الصوت والترجمة المختاران داخل mpv. */
  const plays = async (tune) => {
    const session = `s${++n}`; events.length = 0;
    await services.startPlayback({ session, candidate: { url: 'https://fixture.example.com/owned.mkv' }, title: 'لغات', pause: true, ...(tune ? { tune } : {}) });
    await until(() => events.some((e) => e.type === 'playback/ready'));
    await wait(700);
    const last = (type) => events.filter((e) => e.type === type).at(-1);
    const audio = last('playback/audio'), sub = last('playback/subtitles');
    const on = audio.tracks.find((x) => x.selected);
    return { audio: on.lang === 'und' ? on.label : on.lang, why: audio.why, sub: sub.tracks.find((x) => x.selected)?.lang ?? null };
  };
  const tune = (args = {}) => playerTune({ section: 'anime', animeId: 21, ...args });

  assert.equal((await plays(null)).audio, 'rus', 'بلا قائمة: ما جعله الملف أولًا، وهذا هو البلاغ');
  assert.deepEqual(await plays(tune()), { audio: 'jpn', why: 'order', sub: 'ar' });
  setPref('audio.anime', ['en', 'ja']);
  setPref('subs.langs', ['en']);
  assert.deepEqual(await plays(tune()), { audio: 'en', why: 'order', sub: 'en' });
  setPref('audio.anime', ['ko', 'ja']);
  assert.deepEqual(await plays(tune()), { audio: 'Korean', why: 'order', sub: 'en' }, 'مسار بلا وسم لغة، ولغته في اسمه');
  setPref('audio.anime', ['ru']);
  assert.equal((await plays(tune())).audio, 'rus', 'من يريد الروسية يسمعها');
  setPref('audio.anime', ['fr']);
  assert.equal((await plays(tune())).why, 'original', 'ليست في الملف: لغة العمل لا الموسوم أولًا');
  setPref('subs.langs', ['ar', 'en']); setPref('subs.when', 'other'); setPref('audio.anime', ['en']);
  assert.deepEqual(await plays(tune()), { audio: 'en', why: 'order', sub: null }, 'صوته بلغة يفهمها: بلا ترجمة');
  setPref('subs.when', 'never'); setPref('audio.anime', ['ja']);
  assert.equal((await plays(tune())).sub, null);
  heardFromPlayer({ kind: 'audio', lang: 'eng', scope: 'work', work: 'anime:21', section: 'anime' });
  assert.equal((await plays(tune())).audio, 'en', '«لهذا العمل» من داخل المشغّل');
  assert.equal((await plays(tune({ animeId: 22 }))).audio, 'jpn', 'ولا يمس غيره');

  globalThis.VantaraDesktop = { platform: 'windows' }; // «شكلي بدل شكل الملف» لويندوز وحده
  // شكل الترجمة: القيم التي في الإعدادات يقبلها mpv نفسه، والخط ملف نسخته نحن لا خط الجهاز
  setPref('subs.font', 'rubik'); setPref('subs.size', 150); setPref('subs.color', 'ffe45c'); setPref('subs.pos', 19); setPref('subs.edge', 'outline'); setPref('subs.force', true);
  setPref('subs.when', 'always'); setPref('subs.langs', ['ar']);
  await writeFile(log, '');
  await plays(tune());
  assert.doesNotMatch(await readFile(log, 'utf8'), /Set property: sub-ass-style-overrides/, 'ترجمة srt: الاتجاه من سطرها، بلا إعادة بناء');
  assert.match(await readFile(log, 'utf8'), /'--sub-ass-style-overrides=Encoding=-1'/);
  await writeFile(log, '');
  await services.playbackCommand({ session: `s${n}`, command: 'subtitle-style', value: tune().player.subs });
  const set = await until(async () => { const text = await readFile(log, 'utf8'); return /sub-ass-override=/.test(text) && text; });
  const got = Object.fromEntries([...set.matchAll(/Set property: ([a-z-]+)=(.*?) -> (-?\d+)/g)].map(([, k, v, ok]) => [k, [v.replace(/"/g, ''), Number(ok) > 0]]));
  assert.deepEqual([got['sub-font'], got['sub-ass-override']], [['VT rubik', true], ['force', true]]);
  assert.equal(got['sub-color'][1] && /ffe45c/i.test(got['sub-color'][0]), true, 'اللون');
  assert.equal(Number(got['sub-font-size'][0]), 60);
  assert.equal(Number(got['sub-pos'][0]), 84);
  assert.equal(Number(got['sub-border-size'][0]) > 3 && got['sub-border-size'][1], true);
  // تكبير الخط والفيديو متوقف: خاصية الحجم وحدها، فلا يختفي السطر الظاهر
  await writeFile(log, ''); setPref('subs.size', 160);
  await services.playbackCommand({ session: `s${n}`, command: 'subtitle-style', value: tune().player.subs });
  await until(async () => /sub-font-size=/.test(await readFile(log, 'utf8')));
  assert.deepEqual([...(await readFile(log, 'utf8')).matchAll(/Set property: (sub-[a-z-]+)=/g)].map((m) => m[1]), ['sub-font-size']);
});
