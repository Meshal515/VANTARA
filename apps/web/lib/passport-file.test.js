import { describe, expect, it, vi } from 'vitest';
import { describeSave, savePassportFile, sharePassportFile } from './passport-file.js';
import { MAX_BYTES } from './backup.js';

/** منتقي Android كما يتصرف SystemUiPlugin: ملف حقيقي يُكتب قطعًا، ثم يُقرأ ويُطابق. */
function androidPicker({ cancel = false, corrupt = false } = {}) {
  const files = new Map();
  let n = 0;
  const native = {
    createDocument: vi.fn(async () => { if (cancel) throw Object.assign(new Error('أُلغي الحفظ'), { code: 'CANCELLED' }); const token = `t${n++}`; files.set(token, []); return { token }; }),
    writeDocument: vi.fn(async ({ token, text }) => { files.get(token).push(text); }),
    finishDocument: vi.fn(async ({ token, sha256, bytes }) => {
      const body = new TextEncoder().encode(files.get(token).join('') + (corrupt ? 'x' : ''));
      const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', body))].map((b) => b.toString(16).padStart(2, '0')).join('');
      return { status: hex === sha256 && body.length === bytes ? 'saved' : 'failed', bytes: body.length, name: 'vantara-passport.vantara.json', uri: 'content://docs/1' };
    }),
    abortDocument: vi.fn(async ({ token }) => { files.delete(token); }),
    shareFile: vi.fn(async () => ({ status: 'share_opened' })),
  };
  return { native, files };
}

describe('saving a Passport file is a durable, verified file', () => {
  it('Android: the system picker, chunked writes, read back and matched; the saved file is exactly the content', async () => {
    const { native, files } = androidPicker();
    const content = JSON.stringify({ big: 'ب'.repeat(600_000) }); // عدة قطع
    const out = await savePassportFile({ name: 'p.json', content }, { native, isAndroid: true });
    expect(out).toMatchObject({ status: 'saved', name: 'vantara-passport.vantara.json' });
    expect(native.writeDocument.mock.calls.length).toBeGreaterThan(1);
    expect([...files.values()][0].join('')).toBe(content);
    expect(describeSave(out)).toContain('حُفظت النسخة وتحققنا منها');
  });

  it('Android: cancelling is not success; a mismatching file is reported and the partial file deleted', async () => {
    expect(await savePassportFile({ name: 'p.json', content: '{}' }, { native: androidPicker({ cancel: true }).native, isAndroid: true })).toEqual({ status: 'cancelled' });
    const bad = androidPicker({ corrupt: true });
    await expect(savePassportFile({ name: 'p.json', content: '{"a":1}' }, { native: bad.native, isAndroid: true })).rejects.toMatchObject({ code: 'VERIFY_FAILED' });
    expect(bad.native.abortDocument).toHaveBeenCalled();
    expect(bad.files.size).toBe(0);
  });

  it('Windows: the save dialog result decides; cancel and mismatch are not success', async () => {
    const desktop = { saveTextFile: vi.fn(async () => ({ status: 'saved', location: 'C:/Users/me/Documents/p.json', bytes: 7 })) };
    expect(await savePassportFile({ name: 'p.json', content: '{"a":1}' }, { isAndroid: false, desktop })).toMatchObject({ status: 'saved', location: 'C:/Users/me/Documents/p.json' });
    expect(desktop.saveTextFile.mock.calls[0][0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await savePassportFile({ name: 'p.json', content: '{}' }, { isAndroid: false, desktop: { saveTextFile: async () => ({ status: 'cancelled' }) } })).toEqual({ status: 'cancelled' });
    await expect(savePassportFile({ name: 'p.json', content: '{}' }, { isAndroid: false, desktop: { saveTextFile: async () => ({ status: 'failed' }) } })).rejects.toMatchObject({ code: 'VERIFY_FAILED' });
  });

  it('Browser: a download it cannot verify says so', async () => {
    const download = vi.fn();
    const out = await savePassportFile({ name: 'p.json', content: '{}' }, { isAndroid: false, desktop: null, download });
    expect(out.status).toBe('downloaded');
    expect(describeSave(out)).toContain('تأكد');
  });

  it('one byte limit for save and share; sharing is reported as sharing, not saving', async () => {
    const huge = 'ا'.repeat(Math.floor(MAX_BYTES / 2) + 1);
    await expect(savePassportFile({ name: 'p', content: huge }, { native: androidPicker().native, isAndroid: true })).rejects.toMatchObject({ code: 'TOO_LARGE' });
    await expect(sharePassportFile({ name: 'p', content: huge }, { native: androidPicker().native })).rejects.toMatchObject({ code: 'TOO_LARGE' });
    const shared = await sharePassportFile({ name: 'p', content: '{}' }, { native: androidPicker().native });
    expect(describeSave(shared)).toContain('المشاركة');
  });
});
