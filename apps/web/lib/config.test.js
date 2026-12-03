import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { endpoints, syncConfigured } from './config.js';

beforeEach(() => {
  const map = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

describe('no server is built into the app', () => {
  it('an unbaked build starts with no sync server and no legacy server', () => {
    expect(endpoints()).toMatchObject({ sync: '', legacySync: '' });
    expect(syncConfigured()).toBe(false);
  });

  it('the server the user chooses still wins', () => {
    localStorage.setItem('vantara.endpoints', JSON.stringify({ sync: 'https://my-sync.example.test/' }));
    expect(endpoints().sync).toBe('https://my-sync.example.test');
  });

  it('no sync server address is written in the client code', () => {
    for (const file of ['./config.js', '../desktop/first-party.js']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/https:\/\/[a-z0-9.-]+\.workers\.dev/i);
    }
  });
});
