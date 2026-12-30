import { describe, expect, it } from 'vitest';
import { RELEASE, releaseNotesFor, unseenRelease } from './release.js';
import { supportedList, supports } from './capabilities.js';

const release = {
  ...RELEASE,
  features: { manga: ['apk', 'pwa'], rafiq: ['apk'], webSources: ['pwa'] },
  flags: {
    pwaCinema: { enabled: true, platforms: ['pwa'] },
    killed: { enabled: false },
  },
};

describe('capabilities', () => {
  it('shared features exist on both platforms, exclusive ones on their platform only', () => {
    expect(supports('manga', { platform: 'apk', release })).toBe(true);
    expect(supports('manga', { platform: 'pwa', release })).toBe(true);
    expect(supports('rafiq', { platform: 'apk', release, debug: true, keyedServer: true })).toBe(true);
    expect(supports('rafiq', { platform: 'pwa', release, debug: true, keyedServer: true })).toBe(false);
    expect(supports('webSources', { platform: 'apk', release })).toBe(false);
    expect(supports('unknown', { platform: 'pwa', release })).toBe(false);
  });

  it('flags target a platform or switch off everywhere', () => {
    expect(supports('pwaCinema', { platform: 'pwa', release })).toBe(true);
    expect(supports('pwaCinema', { platform: 'apk', release })).toBe(false);
    expect(supports('killed', { platform: 'pwa', release })).toBe(false);
  });

  it('lists what a platform supports', () => {
    expect(supportedList({ platform: 'pwa', release })).toEqual(['manga', 'pwaCinema', 'webSources']);
  });

  it('release notes show shared items plus the platform own', () => {
    const notes = releaseNotesFor('pwa', [{ version: '1', items: [{ text: 'a', platforms: ['shared'] }, { text: 'b', platforms: ['apk'] }, { text: 'c', platforms: ['pwa'] }] }, { version: '0', items: [{ text: 'd', platforms: ['apk'] }] }]);
    expect(notes).toEqual([{ version: '1', items: [{ text: 'a', platforms: ['shared'] }, { text: 'c', platforms: ['pwa'] }] }]);
  });

  it('the real manifest keeps Rafiq and translation APK-only, and the three sections on both', () => {
    expect(RELEASE.features.manga).toEqual(['apk', 'pwa', 'desktop']);
    for (const f of ['anime', 'cinema', 'social', 'library', 'progress']) expect(RELEASE.features[f]).toEqual(['apk', 'pwa', 'desktop']);
    for (const f of ['rafiq', 'translation', 'autoTranslation']) expect(RELEASE.features[f]).toEqual(['apk']);
    for (const f of ['webSources', 'webInstall', 'webUpdate']) expect(RELEASE.features[f]).toEqual(['pwa']);
    for (const r of RELEASE.releases) for (const it of r.items) expect(it.platforms.every((p) => ['shared', 'apk', 'pwa'].includes(p))).toBe(true);
  });
});

describe('translation and Rafiq (paid keys): Debug only (owner, 5 Dec 2026)', () => {
  const release = { features: { translation: ['apk', 'pwa', 'desktop'], rafiq: ['apk', 'pwa', 'desktop'] }, flags: {} };
  it('never in Stable, on any server', () => {
    for (const name of ['translation', 'rafiq']) {
      expect(supports(name, { platform: 'apk', release, debug: false, keyedServer: true })).toBe(false);
      expect(supports(name, { platform: 'apk', release, debug: false, keyedServer: false })).toBe(false);
    }
  });
  it('in Debug, Rafiq only on the server that holds its key', () => {
    expect(supports('rafiq', { platform: 'apk', release, debug: true, keyedServer: true })).toBe(true);
    expect(supports('rafiq', { platform: 'apk', release, debug: true, keyedServer: false })).toBe(false);
  });
  // قرار أحدث (المالك، 30 ديسمبر 2026): المفتاح يضعه الشخص من التطبيق على جهازه أو خادمه، فلا خادم بعينه للترجمة
  it('in Debug, translation on any server: the person brings the key', () => {
    for (const keyedServer of [true, false]) expect(supports('translation', { platform: 'apk', release, debug: true, keyedServer })).toBe(true);
  });
});

describe('«ما الجديد» لا يتكرر مع كل تحديث', () => {
  const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
  it('الإصدار الحالي عُرض من قبل: لا يظهر مرة أخرى مهما تكرر التحديث', () => {
    const storage = memory();
    expect([1, 2, 3].map(() => unseenRelease(storage))).toEqual([false, false, false]);
  });
  it('إصدار جديد يظهر مرة واحدة فقط', () => {
    const storage = memory();
    const next = [{ version: '9.0.0', items: [] }];
    expect([unseenRelease(storage, next), unseenRelease(storage, next)]).toEqual([true, false]);
  });
});
