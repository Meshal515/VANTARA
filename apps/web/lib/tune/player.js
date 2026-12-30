/** ما يستلمه المشغّل من الضبط مع كل تشغيل، وما يرجع منه حين يختار الشخص من داخله. على أندرويد وويندوز الشكل نفسه. */
import { pref, setPref } from '../prefs.js';
import { language, languageOf } from '../languages.js';
import { FILE, ORIGINAL } from './languages.js';
import { playerSettings, setFromPlayer } from './watching.js';

const SPOKEN = Object.freeze({
  JP: 'ja', KR: 'ko', CN: 'zh', TW: 'zh', HK: 'zh', Japan: 'ja', 'South Korea': 'ko', China: 'zh', Taiwan: 'zh', 'Hong Kong': 'zh', 'United States': 'en', USA: 'en', 'United Kingdom': 'en', UK: 'en',
  Ireland: 'en', Australia: 'en', 'New Zealand': 'en', France: 'fr', Germany: 'de', 'West Germany': 'de', Austria: 'de', Spain: 'es', Mexico: 'es', Argentina: 'es', Colombia: 'es', Chile: 'es', Italy: 'it', Brazil: 'pt',
  Portugal: 'pt', Turkey: 'tr', 'Türkiye': 'tr', Russia: 'ru', 'Soviet Union': 'ru', Sweden: 'sv', Denmark: 'da', Norway: 'no', Finland: 'fi', Iceland: 'is', Netherlands: 'nl', Poland: 'pl', Thailand: 'th', Vietnam: 'vi',
  Indonesia: 'id', Iran: 'fa', Israel: 'he', Greece: 'el', Hungary: 'hu', Romania: 'ro', 'Czech Republic': 'cs', Ukraine: 'uk', Egypt: 'ar', 'Saudi Arabia': 'ar', 'United Arab Emirates': 'ar', Lebanon: 'ar', Jordan: 'ar', Syria: 'ar', Kuwait: 'ar', Iraq: 'ar', Tunisia: 'ar', Algeria: 'ar', Morocco: 'ar',
});
/** لغة العمل من بلده (AniList برمزه، وCinemeta باسمه والأول منه). بلد بأكثر من لغة ← null: لا تخمين. */
export const spokenIn = (country) => SPOKEN[String(country ?? '').split(',')[0].trim()] ?? null;

/** المسار الذي كُتب عليه «أصلي» بلا لغة. */
const SAYS_ORIGINAL = Object.freeze(['original', 'originale', 'оригинал', 'أصلي', 'الأصلي', 'أصلية', 'الأصلية']);
const wish = (id) => {
  const l = language(id);
  return l && { id, codes: l.codes, names: [...new Set([l.en, l.native, l.name, l.name.replace(/^ال/, ''), l.name.replace(/^ال/, '').replace(/ية$/, 'ي'), ...l.codes.filter((c) => c.length > 2)].map((n) => n.toLowerCase()))] };
};
const originalWish = (id) => { const w = wish(id); return { id: id ?? ORIGINAL, codes: w?.codes ?? [], names: [...(w?.names ?? []), ...SAYS_ORIGINAL] }; };

/** العمل كله لا موسمه: `cinema:tt0903747:2` ← `cinema:tt0903747`. */
export const workOf = (section, id) => (id ? `${section === 'cinema' ? 'cinema' : 'anime'}:${String(id).split(':')[0]}` : null);

/**
 * @param {{ section?: string, animeId?: string|number, country?: string|null, spoken?: string|null }} args وسائط فتح المشغّل
 * @returns {{ work: string|null, section: string, spoken: string|null, audio: object, subs: object }}
 */
export function playerTune({ section, animeId, country = null, spoken = null } = {}) {
  const side = section === 'cinema' ? 'cinema' : 'anime';
  const work = workOf(side, animeId);
  const original = spoken ?? spokenIn(country) ?? (side === 'anime' ? 'ja' : null);
  const list = pref(`audio.${side}`, { work });
  return {
    work, section: side, spoken: original,
    audio: {
      order: list.map((id) => (id === FILE ? { id, file: true } : id === ORIGINAL ? originalWish(original) : wish(id))),
      original: originalWish(original),
      // لغة العمل في قائمته ولا نعرف ما هي: لا نقول إن المسار خارجها
      ask: pref('audio.ask', { work }) && list.length > 0 && !(list.includes(ORIGINAL) && !original),
    },
    subs: { order: pref('subs.langs', { work }).map(wish), when: pref('subs.when', { work }) },
    player: playerSettings(),
  };
}

/** الضبط نفسه بعد أن غيّره الشخص في وسط الجلسة: الحلقة التالية تأخذه. */
export const freshTune = (tune) => playerTune({ section: tune.section, animeId: tune.work?.split(':')[1], spoken: tune.spoken });

const lead = (list, id) => [id, ...list.filter((x) => x !== id)];
/**
 * اختيار من قائمتي الصوت والترجمة داخل المشغّل. `scope`: «لهذا العمل» أو «دائمًا»، بالقيمة نفسها التي في الإعدادات.
 * و`{ kind: 'set', id, value }` من صفحات الضبط داخل المشغّل.
 * @param {{ kind: 'audio'|'subs'|'set', lang?: string|null, off?: boolean, last?: boolean, scope: 'work'|'always', work?: string|null, section?: string, title?: string }} e
 *   last: جواب «اسألني»: يُقبل لهذا العمل بعد لغات الشخص لا قبلها
 * @returns {boolean} حُفظ
 */
export function heardFromPlayer(e) {
  if (e?.kind === 'set') return setFromPlayer(e.id, e.value);
  const to = e?.scope === 'always' ? {} : e?.work ? { work: e.work, title: e.title ?? null } : null;
  if (!to) return false;
  if (e.kind === 'subs' && e.off === true) return setPref('subs.when', 'never', to);
  const id = languageOf(e.lang);
  if (!id) return false;
  if (e.kind === 'audio') {
    const key = `audio.${e.section === 'cinema' ? 'cinema' : 'anime'}`, now = pref(key, to);
    return setPref(key, e.last ? [...now.filter((x) => x !== id && x !== FILE), id] : lead(now, id), to);
  }
  if (e.kind !== 'subs') return false;
  if (pref('subs.when', to) !== 'always') setPref('subs.when', 'always', to);
  return setPref('subs.langs', lead(pref('subs.langs', to), id), to);
}
