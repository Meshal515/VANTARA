import { describe, expect, it } from 'vitest';
import {
  PASSPORT_FORMAT,
  PASSPORT_VERSION,
  collectPassport,
  encryptPassport,
  parsePassport,
  restorePassport,
} from './backup.js';

function fakeSync({ userId = 'u1', localMode = false, library = [], views = [], progress = [], marks = [] } = {}) {
  const queued = [];
  const rowsByTable = {
    library: library.map((x) => ({ user_id: userId, ...x })),
    progress: progress.map((x) => ({ user_id: userId, ...x })),
    chapter_marks: marks.map((x) => ({ user_id: userId, ...x })),
    collections: [],
    completions: [],
    ratings: [],
    playback_positions: [],
    works: [],
    settings: [{ user_id: userId, data: JSON.stringify({ theme: 'obsidian' }) }],
    work_views: views.map((x) => ({ user_id: userId, ...x })),
  };
  return {
    user: { userId, displayName: 'مشعل' },
    localMode,
    pendingWrites: 0,
    queued,
    rows(table, pred = () => true) {
      return (rowsByTable[table] ?? []).filter(pred);
    },
    row(table, key) {
      return (rowsByTable[table] ?? []).find((r) => r.user_id === key) ?? null;
    },
    enqueue(kind, payload) {
      queued.push([kind, payload]);
    },
    async push() {
      return { ok: true };
    },
  };
}

describe('VANTARA Passport v2 — Plain, Encrypted (AES-256-GCM) & SHA-256 Integrity', () => {
  it('collects, parses, and restores a plain Passport v2 into a local account without network calls', async () => {
    const sourceSync = fakeSync({
      userId: 'u-cloud',
      library: [{ series_ref: 'manga:one-piece', series_title: 'One Piece', added_at: 100 }],
      progress: [{ series_ref: 'manga:one-piece', chapter_key: 'ch-1000', page: 12, ratio: 0.75, updated_at: 200 }],
      marks: [{ series_ref: 'manga:one-piece', chapter_key: 'ch-1000', read: 1, updated_at: 200 }],
      views: [{ series_ref: 'manga:one-piece', viewed_at: 300 }],
    });

    const passport = await collectPassport({
      sync: sourceSync,
      latestEntries: [{ ref: 'manga:one-piece', seenAt: 350 }],
      platform: 'android',
    });
    expect(passport.format).toBe(PASSPORT_FORMAT);
    expect(passport.version).toBe(PASSPORT_VERSION);
    expect(passport.encrypted).toBe(false);
    expect(passport.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(passport.data.views).toHaveLength(1);
    expect(passport.data.latest).toHaveLength(1);

    const parsed = await parsePassport(JSON.stringify(passport));
    expect(parsed.data.library).toHaveLength(1);
    expect(parsed.data.progress).toHaveLength(1);
    expect(parsed.data.marks).toHaveLength(1);

    const targetLocalSync = fakeSync({ userId: 'local:abc', localMode: true });
    const res = await restorePassport(parsed, targetLocalSync, { spaceKey: 'local:abc' });
    expect(res.restored).toBeGreaterThan(0);
    expect(targetLocalSync.queued.some(([k]) => k === 'library.add')).toBe(true);
    expect(targetLocalSync.queued.some(([k]) => k === 'progress.set')).toBe(true);
  });

  it('encrypts with AES-256-GCM, requires passphrase, rejects wrong passphrase, and decrypts cleanly with correct passphrase', async () => {
    const sourceSync = fakeSync({
      library: [{ series_ref: 'anime:frieren', series_title: 'Frieren', added_at: 500 }],
    });
    const plain = await collectPassport({ sync: sourceSync, platform: 'windows' });
    const encrypted = await encryptPassport(plain, 'vantara-secret-2026');
    expect(encrypted.encrypted).toBe(true);
    expect(encrypted.cipher.name).toBe('AES-GCM');
    expect(encrypted.kdf.name).toBe('PBKDF2-SHA256');
    expect(JSON.stringify(encrypted)).not.toContain('Frieren');

    const raw = JSON.stringify(encrypted);
    await expect(parsePassport(raw, '')).rejects.toMatchObject({ code: 'PASSPORT_ENCRYPTED' });
    await expect(parsePassport(raw, 'wrong-password')).rejects.toThrow();

    const decrypted = await parsePassport(raw, 'vantara-secret-2026');
    expect(decrypted.data.library[0].title).toBe('Frieren');
  });

  it('detects tampering via SHA-256 integrity verification', async () => {
    const sourceSync = fakeSync({
      library: [{ series_ref: 'manga:berserk', status: 'READING', title: 'Berserk', updated_at: 10 }],
    });
    const plain = await collectPassport({ sync: sourceSync });
    plain.data.library[0].title = 'Tampered Title';
    await expect(parsePassport(JSON.stringify(plain))).rejects.toThrow();
  });

  it('maintains backward compatibility with legacy v1 vantara.backup files', async () => {
    const legacy = {
      format: 'vantara.backup',
      version: 1,
      exportedAt: Date.now(),
      platform: 'android',
      data: {
        library: [{ seriesRef: 'manga:vagabond', status: 'READING', title: 'Vagabond' }],
        chapters: [],
        positions: [],
        notes: [],
        settings: null,
        profile: null,
      },
    };
    const parsed = await parsePassport(JSON.stringify(legacy));
    expect(parsed.version).toBe(1);
    expect(parsed.data.library[0].seriesRef).toBe('manga:vagabond');
  });
});

describe('backup encryption strength', () => {
  it('a new encrypted backup needs a password of at least 8 characters', async () => {
    await expect(encryptPassport({ v: 2 }, '1234567')).rejects.toThrow();
    await expect(encryptPassport({ v: 2 }, '12345678')).resolves.toBeTruthy();
  });
});
