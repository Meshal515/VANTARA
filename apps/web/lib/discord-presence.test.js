import { expect, it, vi } from 'vitest';
import { DISCORD_APP_ID, DISCORD_ON, createDiscordPublisher, discordActivity, discordAvailable, readDiscord, writeDiscord } from './discord-presence.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)) }; };
const on = { on: true, titles: true };
const reading = { seriesId: 'ext:x', seriesTitle: 'رماد', chapterLabel: '31' };
const APP = '123456789012345678';

it('مطفأ حتى يُفعَّل، ولا يُعرض بلا رقم تطبيق أو خارج ويندوز', () => {
  expect(readDiscord(memory())).toEqual({ on: false, titles: true });
  expect(discordActivity({ reading, prefs: readDiscord(memory()) })).toBeNull();
  expect(discordAvailable({ appId: '', bridge: () => {}, shipped: true })).toBe(false);
  expect(discordAvailable({ appId: APP, bridge: null, shipped: true })).toBe(false);
  expect(discordAvailable({ appId: APP, bridge: () => {}, shipped: true })).toBe(true);
  expect(DISCORD_APP_ID === '' || /^\d{17,20}$/.test(DISCORD_APP_ID)).toBe(true);
});

it('مؤجّل بقرار المالك: لا يظهر ولا يُرسل شيئًا، ولو كان مفعّلًا على الجهاز من قبل', () => {
  const storage = memory(); const bridge = vi.fn(async () => ({}));
  writeDiscord({ on: true }, storage);
  createDiscordPublisher({ get: () => ({ reading }), bridge: () => bridge, storage }).update();
  expect([DISCORD_ON, discordAvailable({ bridge: () => {} }), bridge.mock.calls.length]).toEqual([false, false, 0]);
});

it('الاسم والوحدة والغلاف العام؛ وغلاف من خادمك أو مصدرك لا يخرج', () => {
  expect(discordActivity({ reading, prefs: on, cover: 'https://s4.anilist.co/c.jpg', startedAt: 9000 })).toEqual({ watching: false, details: 'رماد', state: 'الفصل 31', image: 'https://s4.anilist.co/c.jpg', imageText: 'رماد', startedAt: 9 });
  for (const cover of ['https://my-server.workers.dev/v1/media/abc', 'https://s4.anilist.co/c.jpg?t=1', 'http://s4.anilist.co/c.jpg', null]) expect(discordActivity({ reading, prefs: on, cover }).image).toBeNull();
  expect(discordActivity({ reading: { ...reading, watching: true, chapterLabel: 'الحلقة 4' }, prefs: on })).toMatchObject({ watching: true, state: 'الحلقة 4' });
});

it('الخصوصية تسبق: وضع الإخفاء لا ينشر شيئًا، ومن أخفى ما يتابعه أو أطفأ الأسماء لا يُسمّى عمله', () => {
  for (const hide of [{ privacy: { privateAll: true } }, { privacy: { incognitoUntil: Date.now() + 9e5 } }, { shares: false }, { reading: null }]) expect(discordActivity({ reading, prefs: on, ...hide })).toBeNull();
  for (const quiet of [{ privacy: { shareCurrent: false }, prefs: on }, { prefs: { on: true, titles: false } }]) expect(JSON.stringify(discordActivity({ reading, cover: 'https://s4.anilist.co/c.jpg', ...quiet }))).not.toMatch(/رماد|31|anilist/);
});

it('يرسل ما تغيّر وحده، والإطفاء يمسح فورًا، وعمل جديد يبدأ عدّه من جديد', async () => {
  const storage = memory(); const bridge = vi.fn(async () => ({})); let now = 1000; let state = { reading };
  const p = createDiscordPublisher({ get: () => state, appId: APP, shipped: true, bridge: () => bridge, storage, now: () => now });
  p.update(); expect(bridge).not.toHaveBeenCalled();
  writeDiscord({ on: true }, storage); p.update(); p.update();
  expect(bridge).toHaveBeenCalledTimes(1);
  now = 60_000; state = { reading: { ...reading, chapterLabel: '32' } }; p.update();
  expect(bridge.mock.lastCall[0]).toMatchObject({ clientId: APP, activity: { state: 'الفصل 32', startedAt: 1 } });
  state = { reading: { ...reading, seriesId: 'ext:y', seriesTitle: 'مدى' } }; p.update();
  expect(bridge.mock.lastCall[0].activity.startedAt).toBe(60);
  writeDiscord({ on: false }, storage); p.update();
  expect(bridge.mock.lastCall[0].activity).toBeNull();
});
