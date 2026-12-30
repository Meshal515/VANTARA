import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { openAddAccount } from './add-account.js';

afterEach(() => {
  vi.useRealTimers();
  delete globalThis.document;
  delete globalThis.requestAnimationFrame;
});

describe('new account on a device without owner rights', () => {
  for (const [status, error] of [[401, 'unauthorized'], [403, 'owner_only']]) {
    it(`explains that only the owner creates accounts (${error}) and never asks for a device code`, async () => {
      const { document } = parseHTML('<html><body></body></html>');
      globalThis.document = document;
      globalThis.requestAnimationFrame = (cb) => cb(0);
      const sync = {
        createAccount: vi.fn().mockResolvedValue({ ok: false, status, data: { error } }),
        signIn: vi.fn(),
      };
      openAddAccount({ sync, mount: document.body, onCreated: vi.fn() });
      const fields = document.querySelectorAll('.vacct__input');
      fields[0].value = 'جديد';
      fields[1].value = 'newuser';
      await document.querySelector('form').onsubmit({ preventDefault() {} });
      expect(sync.createAccount).toHaveBeenCalledTimes(1);
      expect(sync.signIn).not.toHaveBeenCalled();
      expect(document.querySelector('.vacct__approval')).toBeNull();
      expect(document.querySelector('.vacct__error').textContent).toContain('لمالكه فقط');
    });
  }
});

it('a new account whose PIN could not be set says so before going in, never a silent unprotected account', async () => {
  const { document } = parseHTML('<html><body></body></html>');
  globalThis.document = document;
  globalThis.requestAnimationFrame = (cb) => cb(0);
  const onCreated = vi.fn();
  const sync = {
    createAccount: vi.fn().mockResolvedValue({ ok: true, data: { account: { userId: 'u1' } } }),
    signIn: vi.fn().mockResolvedValue({ userId: 'u1' }),
    enqueue: vi.fn(),
    setPin: vi.fn().mockResolvedValue({ ok: false, status: 500, data: null }),
  };
  openAddAccount({ sync, mount: document.body, onCreated });
  const fields = document.querySelectorAll('.vacct__input');
  fields[0].value = 'جديد';
  fields[1].value = 'newuser';
  const [, pinCheck] = document.querySelectorAll('input[type="checkbox"]');
  pinCheck.checked = true;
  pinCheck.onchange();
  const pin = [...document.querySelectorAll('input')].find((i) => i.inputMode === 'numeric' || i.getAttribute('inputmode') === 'numeric');
  pin.value = '2468';
  pin.oninput();
  const form = document.querySelector('form');
  await form.onsubmit({ preventDefault() {} });
  expect(sync.setPin).toHaveBeenCalledWith('2468');
  expect(document.querySelector('.vacct__error').textContent).toContain('الرمز');
  expect(onCreated).not.toHaveBeenCalled();
  await form.onsubmit({ preventDefault() {} }); // «متابعة»
  expect(onCreated).toHaveBeenCalledWith({ userId: 'u1' });
  expect(sync.createAccount).toHaveBeenCalledTimes(1);
});
