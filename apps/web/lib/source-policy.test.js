import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { ARABIC, BLOCKED, FOREIGN, MIXED, _resetSourceTiers, buildsLibrary, enrichOnly, noteSourceTiers, searchable, sourceTier, tierFromId, tierOf } from './source-policy.js';

const P = 'eu.kanade.tachiyomi.extension';
beforeEach(() => _resetSourceTiers());

describe('سياسة المصادر (قرار المالك، 22 نوفمبر)', () => {
  it('classifies sources from the engine manifest: Arabic safe, foreign safe, mixed, adult', () => {
    expect(sourceTier({ id: `${P}.ar.teamx`, lang: 'ar', warning: 'SAFE' })).toBe(ARABIC);
    expect(sourceTier({ id: `${P}.all.mangafire@en`, lang: 'en', filler: true, user: true, warning: 'SAFE' })).toBe(FOREIGN);
    expect(sourceTier({ id: `${P}.all.mangadex`, lang: 'ar', warning: 'MIXED' })).toBe(MIXED);
    expect(sourceTier({ id: `${P}.ar.mixedsite#9`, lang: 'ar', user: true, warning: 'MIXED' })).toBe(MIXED);
    expect(sourceTier({ id: `${P}.all.nhentai#1`, lang: 'en', user: true, warning: 'SAFE' })).toBe(BLOCKED);
    // مثبّت بلا تصنيف معلن: مجهول = مختلط حتى يُعرف
    expect(sourceTier({ id: `${P}.en.unrated#1`, lang: 'en', user: true })).toBe(MIXED);
  });

  it('without the manifest (another device, the server) only built-in Arabic ids are Arabic', () => {
    expect(tierFromId(`${P}.ar.mangalek`)).toBe(ARABIC);
    expect(tierFromId('teamx')).toBe(ARABIC);
    expect(tierFromId(`${P}.all.mangafire@en`)).toBe(MIXED);
    expect(tierFromId(`${P}.all.mangadex@ar`)).toBe(MIXED);
    expect(tierFromId(`${P}.ar.hizomanga#4177563748162518441`)).toBe(ARABIC);
    expect(tierFromId(`${P}.all.mangadex`)).toBe(MIXED);
    expect(tierFromId(`${P}.en.toonily`)).toBe(BLOCKED);
    expect(tierFromId('')).toBe(MIXED);
  });

  it('the device manifest wins over the id rule, and roles follow the tier', () => {
    noteSourceTiers([{ id: `${P}.ar.hizomanga#1`, lang: 'ar', user: true, warning: 'SAFE' }, { id: `${P}.all.mangadex`, lang: 'ar', warning: 'MIXED' }]);
    expect(tierOf(`${P}.ar.hizomanga#1`)).toBe(ARABIC);
    expect(buildsLibrary(`${P}.ar.hizomanga#1`)).toBe(true);
    expect(tierOf(`${P}.all.mangadex`)).toBe(MIXED);
    expect(enrichOnly(`${P}.all.mangadex`)).toBe(true);
    expect(searchable(`${P}.all.mangadex`)).toBe(false);
    expect(searchable(`${P}.all.mangafire@en`)).toBe(false);
    noteSourceTiers([{ id: `${P}.all.mangafire@en`, lang: 'en', filler: true, user: true, warning: 'SAFE' }]);
    expect(searchable(`${P}.all.mangafire@en`)).toBe(true);
    expect(buildsLibrary(`${P}.all.mangafire@en`)).toBe(false);
  });
});

describe('BL and GL sources are removed, safe English ones are never held back (owner, 2 Jan 2027)', () => {
  const source = (pkg, name, host, o = {}) => ({ id: `${P}.${pkg}#1`, pkg: `${P}.${pkg}`, label: name, name, baseUrl: `https://${host}`, lang: 'en', user: true, warning: 'SAFE', ...o });
  // الأسماء والنطاقات من فهرس Keiyoushi نفسه: الكلمة مدموجة في أغلبها، فكانت تمر بحدود الكلمات
  it.each([['en.yaoiscan', 'YaoiScan', 'yaoiscan.com'], ['en.yurivan', 'Yurivan', 'www.yurivan.com'], ['en.lgbtoon', 'LGBToon', 'lgbtoon.com'], ['ar.peachbl', 'Peach BL', 'peach-bl.com'], ['id.blkomik', 'DokiBL', 'dokibl.com/id'],
    ['ar.empirewebtoon', 'Empire Webtoon', 'webtoonempire-bl.com'], ['en.dynasty', 'Dynasty Scans', 'dynasty-scans.com'], ['en.lilymanga', 'Lily Manga', 'lilymanga.net'], ['zh.boylove', 'BoyLove', 'boylove.cc'], ['vi.lavibitwindroom', 'LavibitWindroom', 'lavibitwindroomgl.fun']])('%s is gone whatever its repository says', (pkg, name, host) => {
    for (const warning of ['SAFE', 'MIXED']) expect(sourceTier(source(pkg, name, host, { warning }))).toBe(BLOCKED);
  });
  it.each([['en.asurascans', 'Asura Scans', 'asurascans.com'], ['en.manhuaplus', 'Manhua Plus', 'manhuaplus.com'], ['all.mangaomega', 'Manga Omega', 'mangaomega.com'], ['en.thegirlfromrandomchattingmangaonline', 'The Girl from Random Chatting Manga Online', 'thegirlfromrandomchatting.com'],
    ['en.blackclover', 'Read Black Clover Manga Online', 'blackclovermanga.com'], ['en.blulock', 'Read Blue Lock Manga Online', 'bluelock.online'], ['en.lovesjanescans', 'Lovesjane Scans', 'lovesjanescans.com'], ['all.webtoons', 'Webtoons.com', 'www.webtoons.com']])('%s is safe and stays usable', (pkg, name, host) => {
    expect(sourceTier(source(pkg, name, host))).toBe(FOREIGN);
  });
  it('the Galician copy of a source is a language, not a genre', () => expect(sourceTier({ id: `${P}.all.mangadex@gl`, lang: 'gl', filler: true, warning: 'SAFE', name: 'Webtoons' })).toBe(FOREIGN));
  it('the phone and the computer refuse exactly what the app refuses', () => {
    const at = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
    const web = /const LOVE_SOURCE = \/(.*)\/iu;/.exec(at('./adult-filter.js'))[1];
    expect(/LOVE_PATTERN = Regex\(\s*"""([\s\S]*?)"""/.exec(at('../../../android/app/src/main/kotlin/com/vantara/plugins/UserExtensions.kt'))[1]).toBe(web);
    expect(/LOVE_EXT_RE = \/(.*)\/iu;/.exec(at('../../desktop/suwayomi-engine.cjs'))[1]).toBe(web);
  });
});
