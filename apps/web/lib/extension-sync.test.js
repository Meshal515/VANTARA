import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncTarget } from './extension-engine.js';
import { EXT_PREFIX, REPO_PREFIX, fieldFor, fieldKey, planSync, readAccount, startExtensionSync } from './extension-sync.js';

// المرحلة 3: قائمة الإضافات في حسابك. الكود على الجهاز، والحساب يحفظ القائمة فقط.
const REPO = 'https://raw.githubusercontent.com/keiyoushi/extensions/repo';
const KEY = '9add655a78e96c4ec7a53ef89dccb557cb5d767489fac5e785d671a5a75d4da2';
const MILLION = 'eu.kanade.tachiyomi.extension.all.mangamillion';
const TEAMX = 'eu.kanade.tachiyomi.extension.ar.teamx';
const repoField = (on, at, extra = {}) => ({ [fieldKey(REPO_PREFIX, REPO)]: { url: REPO, name: 'Keiyoushi', fingerprint: KEY, on, at, ...extra } });
const extField = (pkg, on, at) => ({ [fieldKey(EXT_PREFIX, pkg)]: { pkg, repo: REPO, on, at } });

describe('the list format', () => {
  it('field names are short, stable and valid settings keys', () => {
    const key = fieldKey(EXT_PREFIX, MILLION);
    expect(key).toBe(fieldKey(EXT_PREFIX, MILLION));
    expect(key).not.toBe(fieldKey(EXT_PREFIX, TEAMX));
    expect(key).toMatch(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
    expect(fieldKey(REPO_PREFIX, `${REPO}/${'x'.repeat(500)}`)).toMatch(/^extrepo_[0-9a-f]{16}$/);
  });

  it('reads only well-formed entries whose name matches their content (a forged or edited entry is ignored)', () => {
    const data = {
      ...repoField(true, 5), ...extField(MILLION, true, 6),
      [fieldKey(EXT_PREFIX, TEAMX)]: { pkg: MILLION, repo: REPO, on: true, at: 7 }, // اسم لا يطابق المحتوى
      [fieldKey(REPO_PREFIX, 'http://insecure.example/repo')]: { url: 'http://insecure.example/repo', on: true, at: 1 },
      readerMode: 'webtoon', srcpkg_x: { pkg: 'x', on: true },
    };
    const { repos, exts } = readAccount(JSON.stringify(data));
    expect([...repos.values()].map((r) => r.url)).toEqual([REPO]);
    expect([...exts.values()].map((x) => x.pkg)).toEqual([MILLION]);
  });

  it('a change made by hand becomes exactly one field', () => {
    expect(fieldFor({ type: 'ext', on: false, pkg: MILLION }, 9)).toEqual([fieldKey(EXT_PREFIX, MILLION), { pkg: MILLION, repo: null, on: false, at: 9 }]);
    expect(fieldFor({ type: 'repo', on: true, url: REPO, name: 'K', fingerprint: KEY }, 9)[1]).toMatchObject({ url: REPO, fingerprint: KEY, on: true });
    expect(fieldFor({ type: 'ext', on: true, pkg: '../evil' }, 9)).toBeNull();
    expect(fieldFor({ type: 'repo', on: true, url: 'file:///etc' }, 9)).toBeNull();
  });
});

describe('the plan', () => {
  const empty = { repos: [], installed: [] };

  it('a new device installs what the account lists, with the repository and its signing key first', () => {
    const plan = planSync({ account: readAccount({ ...repoField(true, 1), ...extField(MILLION, true, 2) }), local: empty });
    expect(plan.addRepos).toEqual([{ url: REPO, fingerprint: KEY }]);
    expect(plan.installs).toEqual([{ pkg: MILLION, repo: REPO, fingerprint: KEY }]);
    expect(plan.uninstalls).toEqual([]);
  });

  it('removed on another device: removed here too', () => {
    const local = { repos: [{ url: REPO }], installed: [{ pkg: MILLION, repo: REPO }] };
    const plan = planSync({ account: readAccount({ ...repoField(false, 3), ...extField(MILLION, false, 3) }), local, mine: () => true });
    expect(plan.uninstalls).toEqual([MILLION]);
    expect(plan.removeRepos).toEqual([REPO]);
  });

  it('removed here while offline: the not-yet-synced removal wins, the account does not reinstall it', () => {
    const plan = planSync({ account: readAccount(extField(MILLION, true, 2)), ledger: extField(MILLION, false, 5), local: empty });
    expect(plan.installs).toEqual([]);
    // والعكس: سجل محلي أقدم مما في الحساب لا يغلبه
    const older = planSync({ account: readAccount({ ...repoField(true, 1), ...extField(MILLION, true, 9) }), ledger: extField(MILLION, false, 5), local: empty });
    expect(older.installs).toEqual([{ pkg: MILLION, repo: REPO, fingerprint: KEY }]);
  });

  it('first time for this account on this device: what is here is added to the account; later, nothing outside the account is touched', () => {
    const local = { repos: [{ url: REPO, name: 'Keiyoushi', fingerprint: KEY }], installed: [{ pkg: TEAMX, repo: REPO }] };
    const first = planSync({ account: readAccount({}), local, adopt: true, now: 42 });
    expect(Object.values(first.push).map((v) => v.pkg ?? v.url).sort()).toEqual([TEAMX, REPO].sort());
    expect(Object.values(first.push).every((v) => v.on === true && v.at === 42)).toBe(true);
    const later = planSync({ account: readAccount({}), local, adopt: false });
    expect(later.push).toEqual({});
    expect(later.uninstalls).toEqual([]);
  });

  it('an entry without its repository is not installed blindly', () => {
    const data = { [fieldKey(EXT_PREFIX, MILLION)]: { pkg: MILLION, repo: null, on: true, at: 1 } };
    expect(planSync({ account: readAccount(data), local: empty }).installs).toEqual([]);
  });
});

describe('the driver', () => {
  function harness({ data = {}, local = { repos: [], installed: [] }, user = 'u1', serverId = 'srv-1', memory = new Map() } = {}) {
    const storage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
    const written = [];
    const pending = [];
    const sync = {
      serverId,
      user: user ? { userId: user } : null,
      row: (table, id) => (table === 'settings' && id === sync.user?.userId ? { data } : null),
      enqueue: vi.fn(async (kind, payload, opts) => { written.push({ kind, fields: payload.fields, opts }); }),
    };
    const target = {
      list: vi.fn(async () => local),
      addRepo: vi.fn(async ({ url, fingerprint }) => { local.repos.push({ url, fingerprint }); }), // المحرك يحفظ البصمة
      removeRepo: vi.fn(async ({ url }) => { local.repos = local.repos.filter((r) => r.url !== url); }),
      install: vi.fn(async ({ pkg, repo }) => { local.installed.push({ pkg, repo }); }),
      uninstall: vi.fn(async ({ pkg }) => { local.installed = local.installed.filter((x) => x.pkg !== pkg); }),
    };
    let clock = 1000;
    const driver = startExtensionSync({ sync, target, storage, now: () => clock, onPending: (list) => pending.push(list) });
    return { driver, sync, target, written, local, memory, pending, tick: (ms) => { clock += ms; } };
  }

  it('what you do by hand is written to your account at once and durably', async () => {
    const h = harness();
    await h.driver.onLocal({ type: 'ext', on: true, pkg: MILLION, repo: REPO });
    expect(h.written).toEqual([{ kind: 'settings.patch', fields: extField(MILLION, true, 1000), opts: { requireDurable: true } }]);
  });

  it('a device signing in installs your list: repository with its key, then the extension', async () => {
    const h = harness({ data: { ...repoField(true, 1), ...extField(MILLION, true, 2) } });
    await h.driver.reconcile();
    expect(h.target.addRepo).toHaveBeenCalledWith({ url: REPO, fingerprint: KEY });
    expect(h.target.install).toHaveBeenCalledWith({ pkg: MILLION, repo: REPO, fingerprint: KEY });
    // ما طبّقته المزامنة لا يُعاد كتابته
    expect(h.written.flatMap((w) => Object.keys(w.fields))).not.toContain(fieldKey(EXT_PREFIX, MILLION));
  });

  it('a failing install is retried later, not on every account change', async () => {
    const h = harness({ data: { ...repoField(true, 1), ...extField(MILLION, true, 2) } });
    h.target.install.mockRejectedValue(new Error('network'));
    await h.driver.reconcile();
    await h.driver.reconcile();
    expect(h.target.install).toHaveBeenCalledTimes(1);
    h.tick(11 * 60_000);
    await h.driver.reconcile();
    expect(h.target.install).toHaveBeenCalledTimes(2);
  });

  it('adopts this device once per account, and nothing without an account', async () => {
    const h = harness({ local: { repos: [{ url: REPO, name: 'Keiyoushi', fingerprint: KEY }], installed: [{ pkg: TEAMX, repo: REPO }] } });
    await h.driver.reconcile();
    expect(h.written).toHaveLength(1);
    await h.driver.reconcile();
    expect(h.written).toHaveLength(1);
    const none = harness({ user: null, local: { repos: [{ url: REPO }], installed: [{ pkg: TEAMX, repo: REPO }] } });
    await none.driver.reconcile();
    await none.driver.onLocal({ type: 'ext', on: true, pkg: MILLION, repo: REPO });
    expect(none.written).toEqual([]);
    expect(none.target.list).not.toHaveBeenCalled();
  });

  it('an account switch in the middle stops applying the previous account', async () => {
    const h = harness({ data: { ...repoField(true, 1), ...extField(MILLION, true, 2), ...extField(TEAMX, true, 2) } });
    h.target.addRepo.mockImplementation(async ({ url }) => { h.local.repos.push({ url }); h.sync.user = { userId: 'someone-else' }; });
    await h.driver.reconcile();
    expect(h.target.install).not.toHaveBeenCalled();
  });

  // قرار المالك (30 ديسمبر): القائمة يحفظها الخادم فهي اقتراح؛ مستودع لا يعرفه الجهاز ينتظر ضغطة واحدة
  describe('a repository this device does not know', () => {
    const OTHER = 'https://repo.example/manga', PRINT = 'ab'.repeat(32), PKG = 'org.example.extension.one', PKG2 = 'org.example.extension.two';
    const repo = (over = {}) => ({ [fieldKey(REPO_PREFIX, over.url ?? OTHER)]: { url: OTHER, name: 'Example', fingerprint: PRINT, on: true, at: 1, ...over } });
    const ext = (pkg, on = true, at = 2, from = OTHER) => ({ [fieldKey(EXT_PREFIX, pkg)]: { pkg, repo: from, on, at } });
    const untouched = (h) => { expect(h.target.addRepo).not.toHaveBeenCalled(); expect(h.target.install).not.toHaveBeenCalled(); };

    it('waits for one tap for the whole repository, then its extensions arrive without another question', async () => {
      const h = harness({ data: { ...repo(), ...ext(PKG), ...ext(PKG2) } });
      await h.driver.reconcile();
      untouched(h);
      expect(h.pending).toEqual([[{ url: OTHER, name: 'Example', fingerprint: PRINT, count: 2 }]]);
      await h.driver.decide(h.pending[0][0], true);
      expect(h.target.addRepo).toHaveBeenCalledWith({ url: OTHER, fingerprint: PRINT });
      expect(h.local.installed.map((x) => x.pkg).sort()).toEqual([PKG, PKG2]);
      expect(h.pending.at(-1)).toEqual([]);
    });

    it('«لا» is kept on this device, is not asked again after a restart, and leaves the account as it is', async () => {
      const data = { ...repo(), ...ext(PKG) };
      const h = harness({ data });
      await h.driver.reconcile();
      await h.driver.decide(h.pending[0][0], false);
      untouched(h);
      expect(h.pending.at(-1)).toEqual([]);
      expect(h.written).toEqual([]);
      const restarted = harness({ data, memory: h.memory });
      await restarted.driver.reconcile();
      untouched(restarted);
      expect(restarted.pending).toEqual([]);
    });

    it('the answer belongs to this server, this account and this key: anything else asks again', async () => {
      const h = harness({ data: { ...repo(), ...ext(PKG) } });
      await h.driver.reconcile();
      await h.driver.decide(h.pending[0][0], true);
      const otherServer = harness({ data: { ...repo(), ...ext(PKG) }, memory: h.memory, serverId: 'srv-2' });
      await otherServer.driver.reconcile();
      untouched(otherServer);
      expect(otherServer.pending).toHaveLength(1);
      const newKey = harness({ data: { ...repo({ fingerprint: 'cd'.repeat(32) }), ...ext(PKG) }, memory: h.memory });
      await newKey.driver.reconcile();
      untouched(newKey);
      expect(newKey.pending).toHaveLength(1);
    });

    it('a repository already on the device with the same key syncs without a question; with another key nothing happens', async () => {
      const known = () => ({ repos: [{ url: OTHER, name: 'Example', fingerprint: PRINT }], installed: [] });
      const h = harness({ data: { ...repo(), ...ext(PKG) }, local: known() });
      await h.driver.reconcile();
      expect(h.target.install).toHaveBeenCalledWith({ pkg: PKG, repo: OTHER, fingerprint: PRINT });
      expect(h.pending).toEqual([]);
      const changed = harness({ data: { ...repo({ fingerprint: 'cd'.repeat(32) }), ...ext(PKG) }, local: known() });
      await changed.driver.reconcile();
      untouched(changed);
      expect(changed.pending).toEqual([]);
    });

    it('the official address with another key, or a repository without a key, is neither added nor offered', async () => {
      const h = harness({ data: { ...repo({ url: REPO }), ...ext(PKG, true, 2, REPO), ...repo({ fingerprint: null }), ...ext(PKG2) } });
      await h.driver.reconcile();
      untouched(h);
      expect(h.pending).toEqual([]);
    });

    it('an account removes only what was added through it; the device keeps the rest', async () => {
      const off = { ...repo({ on: false, at: 9 }), ...ext(PKG, false, 9), ...ext(PKG2, false, 9) };
      const stranger = harness({ data: off, local: { repos: [{ url: OTHER, fingerprint: PRINT }], installed: [{ pkg: PKG, repo: OTHER }] } });
      await stranger.driver.reconcile();
      expect(stranger.target.uninstall).not.toHaveBeenCalled();
      expect(stranger.target.removeRepo).not.toHaveBeenCalled();
      // أُضيفت بهذا الحساب: الحذف من جهاز آخر يصل هنا كما كان
      const h = harness({ data: { ...repo(), ...ext(PKG2) } });
      await h.driver.reconcile();
      await h.driver.decide(h.pending[0][0], true);
      const later = harness({ data: off, memory: h.memory, local: h.local });
      await later.driver.reconcile();
      expect(later.target.uninstall).toHaveBeenCalledWith({ pkg: PKG2 });
      expect(later.target.removeRepo).toHaveBeenCalledWith({ url: OTHER });
    });

    it('updating the app keeps the removal link for what the active account already listed', async () => {
      const memory = new Map([['vantara.extensionSync.v1', JSON.stringify({ u1: { adopted: true, fields: {} } })]]);
      const local = { repos: [{ url: OTHER, fingerprint: PRINT }], installed: [{ pkg: PKG, repo: OTHER }] };
      await harness({ data: { ...repo(), ...ext(PKG) }, memory, local }).driver.reconcile();
      const later = harness({ data: { ...repo(), ...ext(PKG, false, 9) }, memory, local });
      await later.driver.reconcile();
      expect(later.target.uninstall).toHaveBeenCalledWith({ pkg: PKG });
      expect(later.written).toEqual([]);
    });

    it('removing the repository by hand ends the earlier approval', async () => {
      const h = harness({ data: { ...repo(), ...ext(PKG) } });
      await h.driver.reconcile();
      await h.driver.decide(h.pending[0][0], true);
      await h.driver.onLocal({ type: 'repo', on: false, url: OTHER });
      const again = harness({ data: { ...repo({ at: 5000 }) }, memory: h.memory });
      await again.driver.reconcile();
      untouched(again);
      expect(again.pending).toHaveLength(1);
    });

    it('leaving the server closes the question', async () => {
      const h = harness({ data: { ...repo(), ...ext(PKG) } });
      await h.driver.reconcile();
      h.driver.stop();
      expect(h.pending.at(-1)).toEqual([]);
      await h.driver.decide(h.pending[0][0], true);
      untouched(h);
    });
  });
});

describe('the engine side of the sync', () => {
  const OTHER = 'https://repo.example/manga', PRINT = 'ab'.repeat(32), PKG = 'org.example.extension.one';
  function engineWith(repos) {
    const plugin = { repos: vi.fn(async () => ({ repos, installed: [] })), addRepo: vi.fn(async () => ({})), installExtension: vi.fn(async () => ({})), removeRepo: vi.fn(), uninstallExtension: vi.fn() };
    vi.stubGlobal('Capacitor', { Plugins: { ExtensionEngine: plugin } });
    return plugin;
  }
  afterEach(() => vi.unstubAllGlobals());

  it('checks the repository key again at the moment of adding and of installing', async () => {
    const plugin = engineWith([{ url: OTHER, fingerprint: 'cd'.repeat(32) }]);
    const target = syncTarget();
    const refused = async (run) => { await expect((async () => run())()).rejects.toMatchObject({ code: 'REPOSITORY_IDENTITY' }); };
    await refused(() => target.addRepo({ url: OTHER }));
    await refused(() => target.addRepo({ url: REPO, fingerprint: PRINT }));
    await refused(() => target.install({ pkg: PKG, repo: OTHER, fingerprint: PRINT }));
    expect(plugin.addRepo).not.toHaveBeenCalled();
    expect(plugin.installExtension).not.toHaveBeenCalled();
    engineWith([{ url: OTHER, fingerprint: PRINT }]);
    await expect(syncTarget().install({ pkg: PKG, repo: OTHER, fingerprint: PRINT })).resolves.toBeDefined();
  });
});
