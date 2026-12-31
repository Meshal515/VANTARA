// «اللحظة» داخل APK الحقيقي (30 ديسمبر): بطاقة المحادثة وآلتها كما هما، ومحرك أندرويد نفسه (prepare وappendAddonStreams)،
// والمشغّل الصغير (MomentPlayer.kt) ثم المشغّل الكامل (PlayerActivity). الفيديو ملف الاختبار المملوك للمشروع من مستودعه العام:
// سياسة الروابط في التطبيق تمنع العناوين المحلية، ولا تُخفَّف هنا.

/** يُركّب محادثة فيها لحظة واحدة من صديق. `video`: رابط https لملف الاختبار، أو null = بلا سيرفر. */
export async function mountMoment({ video, startMs = 2_000, endMs = 8_000 }) {
  const [{ createMessages }, { createMoments }, engine, time] = await Promise.all([import('/v35/messages/hub.js'), import('/v35/moment/moments.js'), import('/lib/anime-engine.js'), import('/lib/moment-time.js')]);
  document.getElementById('momentStage')?.remove();
  const el = (t, c) => { const n = document.createElement(t); if (c) n.className = c; return n; };
  const stage = el('div', 'v35');
  stage.id = 'momentStage';
  stage.dir = 'rtl';
  stage.dataset.section = 'anime';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  stage.innerHTML = '<section class="page active" id="moPage" style="display:block"><button class="ms-new" type="button"></button><div class="page-body social-friends" id="moList"></div><div id="moActivity"></div></section>';
  document.body.append(stage);
  const plugin = globalThis.Capacitor.Plugins.AnimeEngine;
  const now = Date.now();
  const tables = {
    accounts: ['me', 'a'].map((user_id) => ({ user_id })), profiles: [{ user_id: 'me', display_name: 'أنا' }, { user_id: 'a', display_name: 'نواف' }],
    majlis_messages: [], recommendations: [{ id: 'mo1', from_id: 'a', to_id: 'me', series_ref: 'anime:21', series_title: 'Journey Anime', cover_url: null, message: '★★★★★ شف هذا المشهد', chapter_label: `الحلقة 5 · ${time.clock(startMs)}–${time.clock(endMs)}`, chapter_number: 5, hidden_json: '[]', created_at: now - 60_000, deleted: 0, state: 'SENT' }],
    majlis_meta: [{ id: 'main', name: 'المجلس' }], majlis_reads: [{ user_id: 'me', read_at: now - 120_000 }], majlis_reactions: [], majlis_hidden: [], together_invites: [], frames: [], majlis_receipts: [], majlis_message_receipts: [], works: [], activity: [],
  };
  const sync = { user: { userId: 'me' }, rows: (t, p) => (tables[t] ?? []).filter(p ?? (() => true)), row: () => null, enqueue: () => {} };
  const log = [];
  const at = (name, extra) => log.push({ name, ms: Math.round(performance.now()), ...extra });
  const moments = createMoments({
    engine: { available: engine.available, inline: engine.momentReady, moment: engine.moment, pick: engine.pick, best: (s, p) => engine.best(s, p, 8_000), on: engine.on },
    prepare(m, onUpdate) {
      let session = null, stopped = false;
      void (async () => {
        const id = `journey-${now}-${m.id.replace(/\W/g, '')}`, generation = `g${now}`;
        const out = await plugin.prepare({ session: id, episode: m.episode, copies: [], addonSources: ['addon|journey'], addonGeneration: generation });
        session = out.session;
        if (stopped) return void engine.closeSession(session);
        await plugin.appendAddonStreams({ session, sourceId: 'addon|journey', name: 'ملف الاختبار', addonGeneration: generation, streams: video ? [{ id: 'proof', url: video, type: 'mp4', title: '1080p' }] : [] });
        await plugin.finishAddonBatch({ session, sourceId: 'addon|journey', addonGeneration: generation }).catch(() => {});
        let routes = [];
        for (let i = 0; i < 40 && !routes.length && video; i++) { routes = (await plugin.routes({ session })).routes ?? []; if (!routes.length) await new Promise((r) => setTimeout(r, 100)); }
        if (stopped) return;
        const launch = (candidate, code, { moment }) => plugin.play({ session, candidate, title: m.title, animeId: '21', episode: m.episode, total: 12, clipStart: m.startMs, clipEnd: m.endMs, presenceUserId: 'me', friends: [{ userId: 'a', displayName: 'نواف' }], ...moment });
        onUpdate({ sheet: { session, routes, done: true }, top: routes[0] ?? null, prefer: null, launch });
      })().catch((e) => { at('prepare-failed', { error: String(e?.message ?? e) }); onUpdate({ sheet: { session: null, routes: [], done: true, prepareError: true }, top: null, launch: null }); });
      return () => { stopped = true; if (session) void engine.closeSession(session); };
    },
    openWork: () => at('open-work'), sources: async () => (video ? 1 : 0), network: () => ({ online: true, kind: 'unmetered' }), playing: () => false, visible: () => document.visibilityState !== 'hidden', cellular: () => true, removed: () => false,
  });
  moments.subscribe((id, s) => at('state', { phase: s.phase, position: s.position ?? null }));
  const hub = createMessages({
    sync, presence: async () => [], host: stage.querySelector('#moList'), activityHost: stage.querySelector('#moActivity'), page: stage.querySelector('#moPage'), mount: stage,
    tab: () => 'friends', active: () => true, avatarNode: () => el('i'), mountImage: async () => {}, workFromRef: (id) => ({ id }), mediaUrl: String,
    openSheet: () => {}, closeSheet: () => {}, toast() {}, preview() {}, openAt() {}, library: () => [], roomStatus: async () => null, addSource: () => at('add-source'), markSeen() {},
    describeNotice: (r) => ({ text: r.body }), noticeIcon: () => 'bell', noticesVisible: () => true, goChats() {}, together: { session: null, openInvite() {} },
    moments, placeMoment: (rect) => void engine.moment('Place', rect),
  });
  window.__moment = { hub, moments, log, at };
  hub.show();
  await new Promise((r) => setTimeout(r, 600));
}

export function readMoment() {
  const card = document.querySelector('#momentStage .mo');
  const stage = card?.querySelector('.mo-stage');
  const r = stage?.getBoundingClientRect();
  const still = card?.querySelector('.mo-still');
  const hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const row = document.querySelector('#momentStage .ms-row')?.getBoundingClientRect();
  return {
    dpr: devicePixelRatio, inset: Math.max(0, screen.height - innerHeight), row: row && { x: row.left + row.width / 2, y: row.top + row.height / 2 },
    phase: card?.dataset.momentState ?? null, text: card?.textContent.trim().replace(/\s+/g, ' ') ?? null, stars: card?.querySelectorAll('.mo-stars .on').length ?? 0,
    stage: r && { x: r.left, y: r.top, width: r.width, height: r.height }, seen: Boolean(hit && stage.contains(hit)),
    still: Boolean(still?.classList.contains('is-on') && still.naturalWidth > 0), acts: [...(card?.querySelectorAll('.mo-act') ?? [])].map((b) => b.textContent), log: window.__moment.log,
  };
}

export function closeMoment() {
  window.__moment.moments.destroy();
  window.__moment.hub.hide?.();
  document.getElementById('momentStage').remove();
}

/** ألوان داخل مستطيل على الشاشة نفسها (لقطة الجهاز): الفيديو ظاهر = ليس سوادًا ولا لونًا واحدًا. */
export async function pixels(png, box, step = 12) {
  const { inflateSync } = await import('node:zlib');
  let at = 8, width = 0, height = 0, channels = 4;
  const parts = [];
  while (at < png.length) { const len = png.readUInt32BE(at), type = png.toString('ascii', at + 4, at + 8), data = png.subarray(at + 8, at + 8 + len); if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); channels = data[9] === 6 ? 4 : 3; } if (type === 'IDAT') parts.push(data); at += 12 + len; }
  const raw = inflateSync(Buffer.concat(parts)), stride = width * channels, out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = y && x >= channels ? out[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      out[y * stride + x] = (line[x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]) & 255;
    }
  }
  const colors = new Set(); let light = 0, n = 0;
  for (let y = Math.max(0, Math.round(box.y)); y < Math.min(height, box.y + box.height); y += step) for (let x = Math.max(0, Math.round(box.x)); x < Math.min(width, box.x + box.width); x += step) { const i = y * stride + x * channels; const v = [out[i], out[i + 1], out[i + 2]]; colors.add(v.map((q) => q >> 5).join()); if (Math.max(...v) > 40) light++; n++; }
  return { width, height, colors: colors.size, light: n ? light / n : 0 };
}
