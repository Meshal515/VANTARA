import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { adoptLayout, homeRows, layoutPayload, layoutScope, layoutTouched, patchHomeLayout, readHomeLayout, setLayoutScope } from '../../lib/home-layout.js';
import { readAddonRows, writeAddonRows } from '../../lib/addon-rows.js';
import { popupPatch, popupSettings } from '../../lib/notifications.js';
import { patchAppearance } from '../appearance.js';
import { setUnifyContent, readStructure, writeStructure } from '../experience.js';
import { writeTranslateSettings } from '../../lib/translate-settings.js';
import { devicePresenceOn, setDevicePresence } from '../../lib/device-presence.js';
import { SCOPES, scopeOf } from './scope.js';
import { device, realServer } from '../../test-support/real-sync.js';

const memory = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) }; };
const shell = readFileSync(new URL('../shell.js', import.meta.url), 'utf8');

it('«هذا الجهاز» يُكتب على الجهاز وحده: المظهر والتوحيد والترجمة وحضور الجهاز', () => {
  const s = memory();
  patchAppearance(() => ({ pureBlack: true, home: 'calm', motion: false }), s);
  writeStructure(setUnifyContent(readStructure(s), true), s);
  writeTranslateSettings({ enabled: true }, s);
  setDevicePresence(false, s);
  expect([...s.m.keys()].sort()).toEqual(['vantara.appearance.v1', 'vantara.experience.v1', 'vantara.presence.device.v1', 'vantara.translate.settings']);
  expect(devicePresenceOn(s)).toBe(false);
});

it('«هذا الحساب» يعبر المزامنة: الإشعارات والخصوصية حقول في إعدادات الحساب', () => {
  const next = { enabled: false, phone: false, lockPreview: true, kinds: { MESSAGE: false } };
  expect(popupSettings({ data: JSON.stringify(popupPatch(next)) })).toMatchObject({ enabled: false, phone: false, lockPreview: true, kinds: { MESSAGE: false } });
  for (const [label, scope] of [['ما يصلك', 'account'], ['نشاطك من هنا', 'device'], ['ما تراه أنت', 'account'], ['حماية الحساب والاسترداد', 'account'], ['التنقل والحسابات', 'device'], ['إدارة الخادم والأجهزة', 'server']]) {
    const at = shell.indexOf(`'${label}'`);
    expect(shell.slice(at).match(/scope: '(\w+)'/)?.[1], label).toBe(scope);
  }
  // حساب محلي بلا خادم: لا يُقال له «يتبعك لكل جهاز»
  expect(SCOPES[scopeOf('account', { localMode: true })].label).toBe('هذا الجهاز');
});

it('جهازان على حساب واحد: الكمبيوتر المُطفأ لا يمسح ما يرسله الجوال، وتشغيله لا يغيّر الجوال', async () => {
  const server = await realServer();
  const sara = await server.account('sara');
  const phone = await (await device(server, 'device-phone-0001', [sara])).launch();
  const pc = await (await device(server, 'device-pc-000001', [sara])).launch();
  for (const d of [phone, pc]) await d.sync.signIn(sara);
  const row = () => server.one('SELECT status, series_title, beat_at FROM presence WHERE user_id = ?', sara);
  setDevicePresence(false, pc.storage);
  await phone.sync.beat({ status: 'READING', screen: 'READER', seriesId: 'ext:x', seriesTitle: 'رماد', chapterLabel: '31' });
  await pc.sync.beat({ status: 'ONLINE', screen: 'home' });
  await pc.sync.beat({ status: 'READING', screen: 'ANIME', seriesId: 'anime:1', seriesTitle: 'سر الكمبيوتر' });
  expect(row()).toMatchObject({ status: 'READING', series_title: 'رماد' });
  expect(await pc.sync.playerPresence()).toBeNull();
  expect(await phone.sync.playerPresence()).toMatchObject({ userId: sara });
  setDevicePresence(true, pc.storage);
  await pc.sync.beat({ status: 'READING', screen: 'ANIME', seriesId: 'anime:1', seriesTitle: 'مدى' });
  expect(row()).toMatchObject({ series_title: 'مدى' });
  expect(devicePresenceOn(phone.storage)).toBe(true);
});

it('«رئيسيتي»: ترتيبك يتبع حسابك بلا أن تختار، والجهاز الذي اختار «هذا الجهاز» لا يتغير', () => {
  const [phone, pc, tv] = [memory(), memory(), memory()];
  const K = '["k","movie","a"]';
  patchHomeLayout('cinema', 'me', () => ({ order: ['topMovies', K], names: { [K]: 'سهرة' }, hero: K }), phone);
  writeAddonRows('me', [K], phone);
  const sent = JSON.parse(JSON.stringify(layoutPayload('me', phone)));
  setLayoutScope('me', 'device', tv);
  const before = [...tv.m];
  expect(adoptLayout('me', sent, tv)).toEqual({ changed: false, push: false });
  expect([...tv.m]).toEqual(before);
  expect(layoutScope('me', pc)).toBe('account');
  expect(adoptLayout('me', sent, pc)).toEqual({ changed: true, push: false });
  expect(readAddonRows('me', pc)).toEqual([K]);
  const choices = [{ key: K, addonKey: 'k', addonName: 'Atlas', type: 'movie', id: 'a', title: 'أ' }];
  expect(homeRows('cinema', 'me', { choices, storage: pc }).map((r) => r.name)).toEqual(homeRows('cinema', 'me', { choices, storage: phone }).map((r) => r.name));
  // نفسه مرة ثانية لا يعيد رسم شيء، ومحفوظ غريب لا يمسح ترتيبًا
  expect(adoptLayout('me', sent, pc).changed).toBe(false);
  expect(adoptLayout('me', { sections: 'x' }, pc).changed).toBe(false);
});

it('جهاز اختار كتالوجاته قبل هذا التحديث: أول لقاء بحسابه يجمع الاختيارين، وبعده الحذف حذف', () => {
  const old = memory();
  const [A, B] = ['["k","movie","a"]', '["k","movie","b"]'];
  writeAddonRows('me', [A], old);
  expect(layoutTouched('me', old)).toBe(true);
  expect(layoutTouched('me', memory())).toBe(false);
  expect(adoptLayout('me', { sections: {}, rows: { cinema: [B] } }, old)).toEqual({ changed: true, push: true });
  expect(readAddonRows('me', old)).toEqual([B, A]);
  expect(adoptLayout('me', { sections: {}, rows: { cinema: [B] } }, old)).toEqual({ changed: true, push: false });
  expect(readAddonRows('me', old)).toEqual([B]);
});

it('ترتيب الجوال يصل الكمبيوتر عبر الخادم الحقيقي، ويبقى بعد إغلاق التطبيق وفتحه، ولا يراه صديق', async () => {
  const server = await realServer();
  const [sara, noura] = [await server.account('sara'), await server.account('noura')];
  const phoneDevice = await device(server, 'device-phone-0001', [sara]);
  const pcDevice = await device(server, 'device-pc-000001', [sara]);
  const phone = await phoneDevice.launch();
  const pc = await pcDevice.launch();
  const friend = await (await device(server, 'device-friend-001', [noura])).launch();
  await phone.sync.signIn(sara); await pc.sync.signIn(sara); await friend.sync.signIn(noura);
  patchHomeLayout('anime', sara, () => ({ order: ['top', 'season'], hero: 'top' }), phone.storage);
  await phone.sync.enqueue('settings.patch', { fields: { homeLayout: layoutPayload(sara, phone.storage) } });
  await phone.sync.push(); await pc.sync.pull(); await friend.sync.pull();
  const seen = JSON.parse(pc.sync.row('settings', sara)?.data ?? '{}').homeLayout;
  expect(adoptLayout(sara, seen, pc.storage).changed).toBe(true);
  expect(readHomeLayout('anime', sara, pc.storage)).toMatchObject({ order: ['top', 'season'], hero: 'top' });
  const again = await pcDevice.launch();
  expect(readHomeLayout('anime', sara, again.storage).hero).toBe('top');
  expect(JSON.stringify(friend.sync.rows('settings'))).not.toContain('homeLayout');
});
