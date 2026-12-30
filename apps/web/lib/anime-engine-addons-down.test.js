// نظام الإضافات تعذّر (إقلاعه، أو APK أقدم منه): المصدر الذي وُجد العمل عنده يُجهَّز. كانت الورقة تقول «تعذّر الوصول إلى المصادر».
import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../addons/runtime.js', () => ({ getAddonRuntime: async () => { throw new Error('يتطلب تحديث APK الذي يدعم الإضافات'); } }));
afterEach(() => vi.unstubAllGlobals());

const identity = { kind: 'movie', externalIds: { imdb: 'tt1' }, season: null, episode: 1 };
async function engine() {
  const prepare = vi.fn(async (a) => ({ session: a.session, routes: [] }));
  vi.stubGlobal('Capacitor', { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { AnimeEngine: { configure: async () => ({ ok: true }), prepare, closeSession: async () => ({}), addListener: async () => ({ remove() {} }) } } });
  vi.stubGlobal('fetch', async () => ({ json: async () => ({ sources: [] }) }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return { api: await import('./anime-engine.js'), prepare };
}

it('الفيلم يُجهَّز من مصدره', async () => {
  const { api, prepare } = await engine();
  const out = await api.prepare({ copies: [{ sourceId: 'site', url: '/m/1' }], identity, episode: -1, session: 's' });
  expect(out.session).toBe('s');
  expect(prepare.mock.calls[0][0].copies).toEqual([{ sourceId: 'site', url: '/m/1' }]);
});

it('ولا مصدر عنده: السبب الحقيقي يُقال ولا يبدأ تجهيز فارغ', async () => {
  const { api, prepare } = await engine();
  await expect(api.prepare({ copies: [], identity, episode: -1, session: 's' })).rejects.toThrow('يتطلب تحديث APK');
  expect(prepare).not.toHaveBeenCalled();
});
