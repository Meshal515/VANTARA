/** وصل «اللحظة» بالقشرة: القسمان، والمحرك، والشبكة، وما يوقفها. المنطق في moments.js، والبطاقة في card.js. */
import * as engine from '../../lib/anime-engine.js';
import { readNetwork } from '../../lib/netpolicy.js';
import { isRemovedAny } from '../../lib/removed-works.js';
import { createMoments } from './moments.js';

export function shellMoments({ anime, cinema, openAt, sources }) {
  let playing = false;
  let cellular = false;
  const box = createMoments({
    engine: {
      available: engine.available, inline: engine.momentReady, moment: engine.moment,
      pick: engine.pick, best: async (session, prefer) => engine.best(session, prefer, 8_000), on: engine.on,
    },
    prepare(m, onUpdate) {
      const clip = { startMs: m.startMs, endMs: m.endMs };
      return m.section === 'anime'
        ? anime()?.prepareMoment({ id: /^\d+$/.test(m.workId) ? Number(m.workId) : m.workId, title: m.title, cover: m.cover }, m.episode, clip, onUpdate) ?? null
        : cinema()?.prepareMoment({ id: m.workId, title: m.title, cover: m.cover }, { season: m.season, episode: m.episode }, clip, onUpdate) ?? null;
    },
    openWork: openAt, sources,
    network: () => readNetwork(),
    playing: () => playing,
    visible: () => document.visibilityState !== 'hidden',
    cellular: () => cellular,
    removed: (ref) => isRemovedAny([ref, ref.split(':').slice(0, 2).join(':'), ref.split(':')[1]]),
  });
  // تشغيل حقيقي في أي مكان: التجهّز يقف، ويعود بعده
  const offs = [
    // قسم الأنمي يستمع للحدث نفسه من إنشائه، فالجسر موجود قبله
    engine.on('playback', (p) => {
      const now = !p.final;
      if (now === playing) return;
      playing = now;
      if (playing) box.rest(); else box.resume();
    }),
  ];
  const seen = () => (document.visibilityState === 'hidden' ? box.rest() : box.resume());
  document.addEventListener('visibilitychange', seen);
  const net = () => box.resume();
  addEventListener('online', net);
  // «تسخين كامل على باقة الجوال»: اختيار المستخدم نفسه في المشغّل، لا إعداد ثانٍ
  void engine.playbackCapabilities().then((c) => { cellular = c?.warmOnMetered === true; box.resume(); });
  const destroy = box.destroy;
  return { ...box, destroy() { for (const off of offs) off?.(); document.removeEventListener('visibilitychange', seen); removeEventListener('online', net); destroy(); } };
}
