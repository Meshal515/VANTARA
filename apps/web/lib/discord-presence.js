/**
 * «نشاطي على Discord»: ما تشاهده أو تقرؤه الآن يظهر في ملفك على Discord. مطفأ حتى تفعّله، ولهذا الجهاز وحده.
 *
 * يعمل على ويندوز (apps/desktop/discord-rpc.cjs). على أندرويد يحتاج Discord Social SDK (1.10 فأحدث) في التطبيق الأصلي، ولا يعمل
 * في المتصفح. لا يُرسل شيء إلى Discord إلا اسم العمل ووحدته وغلافه العام، ولا شيء حين تخفي نشاطك عن أصدقائك.
 */
import { adultTitle } from './adult-filter.js';

/** رقم تطبيق VANTARA في Discord Developer Portal (تطبيق المالك). ليس سرًا. فارغ: الميزة لا تظهر، فلا زر لا يعمل. */
export const DISCORD_APP_ID = '1587912797319331985';
/**
 * قرار المالك (30 ديسمبر 2026): «خل ميزة ديسكورد موجودة بالكود بس ما هي في التطبيق». false: لا خيار يظهر ولا شيء يُرسل، ولو
 * كان مفعّلًا على الجهاز من قبل. للتفعيل لاحقًا: اقلبه وجرّبه مع تطبيق Discord الحقيقي على ويندوز.
 */
export const DISCORD_ON = false;

const KEY = 'vantara.discord.v1';
export function readDiscord(storage = globalThis.localStorage) {
  try { const v = JSON.parse(storage?.getItem(KEY) ?? '{}'); return { on: v?.on === true, titles: v?.titles !== false }; } catch { return { on: false, titles: true }; }
}
/** يعيد false إن رفض الجهاز الحفظ. */
export function writeDiscord(change, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, JSON.stringify({ ...readDiscord(storage), ...change })); return true; } catch { return false; }
}
const bridgeOf = () => globalThis.VantaraDesktop?.discordPresence ?? null;
export const discordAvailable = ({ appId = DISCORD_APP_ID, bridge = bridgeOf(), shipped = DISCORD_ON } = {}) => shipped && /^\d{17,20}$/.test(appId) && typeof bridge === 'function';

// أغلفة عامة يعرفها أي أحد. غلاف من خادم المستخدم أو مصدره لا يُرسل: رابطه يقول من أين يقرأ
const PUBLIC_ART = new Set(['s4.anilist.co', 'images.metahub.space', 'media.kitsu.app', 'media.kitsu.io', 'cdn.myanimelist.net', 'm.media-amazon.com', 'live.metahub.space']);
const publicArt = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && !u.search && PUBLIC_ART.has(u.hostname) ? u.href : null; } catch { return null; } };

/**
 * ما يُرسل لـDiscord، أو null إن لم يكن هناك ما يُرسل. `privacy` إعدادات خصوصية الحساب: من أخفى نشاطه عن أصدقائه لا ينشره
 * للعموم، ومن أخفى «ما يتابعه الآن» يظهر «في فانتارا» بلا اسم.
 */
export function discordActivity({ reading, cover = null, startedAt = null, prefs, privacy = {}, shares = true, now = Date.now() }) {
  if (!prefs?.on || !reading || !shares || privacy.privateAll === true || Number(privacy.incognitoUntil) > now) return null;
  const watching = Boolean(reading.watching);
  const start = startedAt ? Math.floor(startedAt / 1000) : null;
  const named = prefs.titles && privacy.shareCurrent !== false && reading.seriesTitle && !adultTitle(reading.seriesTitle);
  if (!named) return { watching, details: watching ? 'يشاهد في فانتارا' : 'يقرأ في فانتارا', startedAt: start };
  return { watching, details: reading.seriesTitle, state: reading.chapterLabel ? (/^\d/.test(reading.chapterLabel) ? `الفصل ${reading.chapterLabel}` : reading.chapterLabel) : null, image: publicArt(cover), imageText: reading.seriesTitle, startedAt: start };
}

/** يرسل ما تغيّر فقط. `get()` يعطي الحال الآن؛ يُنادى مع كل فتح وإغلاق لعمل، ومع تغيّر الإعدادات. */
export function createDiscordPublisher({ get, appId = DISCORD_APP_ID, shipped = DISCORD_ON, bridge = bridgeOf, storage = globalThis.localStorage, now = Date.now }) {
  let last = 'null';
  let ref = null;
  let startedAt = null;
  return {
    update() {
      const send = bridge();
      if (!discordAvailable({ appId, bridge: send, shipped })) return;
      const s = get();
      const id = s.reading?.seriesId ?? null;
      if (id !== ref) { ref = id; startedAt = id ? now() : null; }
      const activity = discordActivity({ ...s, startedAt, prefs: readDiscord(storage), now: now() });
      const body = JSON.stringify(activity);
      if (body === last) return;
      last = body;
      void Promise.resolve(send({ clientId: appId, activity })).catch(() => { last = null; });
    },
  };
}
