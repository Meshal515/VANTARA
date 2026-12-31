/** ربط الضبط بالقشرة: قيم الحساب من المزامنة، وما يختاره الشخص داخل المشغّل، وصفحات الضبط. */
import { bindAccount, prefDefs } from '../../lib/prefs.js';
import { accountPrefs } from '../../lib/account-prefs.js';
import { heardFromPlayer } from '../../lib/tune/player.js';
import { isTune } from '../../lib/tune/index.js';
import { moveOldReader } from '../../lib/tune/reading.js';
import { moveOldPlayer } from '../../lib/tune/watching.js';
import { installTorrentRules } from '../../lib/tune/torrent.js';
import { loadSettings } from '../reader-core.js';
import { on as onEngine, playbackCapabilities } from '../../lib/anime-engine.js';
import { renderTune } from '../settings/tune.js';

export function createTune(ctx) {
  const { el, glyph, toast, sync } = ctx;
  function bind() {
    const id = sync.localMode ? null : sync.user?.userId ?? null;
    bindAccount(id ? accountPrefs({ id, ids: prefDefs().map((d) => d.id), row: () => sync.row('settings', id), patch: (fields) => ctx.setMySettings(fields) }) : null);
  }
  bind();
  const off = onEngine('tune', heardFromPlayer);
  moveOldReader(loadSettings());
  const offTorrents = installTorrentRules(playbackCapabilities);
  void moveOldPlayer(playbackCapabilities).catch(() => {});
  return {
    isTune,
    /** إعدادات الحساب وصلت من جهاز آخر، أو تبدّل الحساب: كل من يستعمل ضبطًا يعرف. */
    refresh: bind,
    render: (body, page, { wide, openRow = null }) => renderTune(body, { openRow, openPage: (id) => ctx.openPage(id), el, glyph, toast, openSheet: ctx.openSheet, closeSheet: ctx.closeSheet, wide, page, localMode: Boolean(sync.localMode), section: ctx.section(), art: ctx.art() }),
    destroy() { off(); offTorrents(); bindAccount(null); },
  };
}
