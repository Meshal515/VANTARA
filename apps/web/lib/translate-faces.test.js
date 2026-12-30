import { afterEach, expect, it, vi } from 'vitest';
import { facePlan, pageThumbnail, rememberPageFile } from './translate.js';

afterEach(() => vi.unstubAllGlobals());

it('the picture Luna sees is small: 540 wide, and a long strip keeps a bounded size', () => {
  expect(facePlan(1080, 1600)).toEqual({ width: 540, height: 800 });
  const strip = facePlan(800, 15_000);
  expect(strip.width * strip.height).toBeLessThanOrEqual(905_000);
  expect(facePlan(400, 600)).toEqual({ width: 400, height: 600 });
});

it('a page never opened, one without text, or a failing engine gives nothing and throws nothing', async () => {
  const quickPage = vi.fn(async () => ({ thumbnail: '' }));
  vi.stubGlobal('Capacitor', { Plugins: { Translation: { quickPage } } });
  expect(await pageThumbnail('never')).toBe(null);
  expect(quickPage).not.toHaveBeenCalled();
  rememberPageFile('h1', { path: '/p/1.jpg', chapterKey: 'c', pageIndex: 1 });
  expect(await pageThumbnail('h1')).toBe(null);
  expect(quickPage).toHaveBeenCalledWith(expect.objectContaining({ path: '/p/1.jpg', pageHash: 'h1', thumbnail: true }));
  quickPage.mockRejectedValue(new Error('boom'));
  expect(await pageThumbnail('h1')).toBe(null);
});

it('an opened page is sent as a small jpeg', async () => {
  vi.stubGlobal('Capacitor', { Plugins: { Translation: { quickPage: async () => ({ thumbnail: 'QUJD' }) } } });
  vi.stubGlobal('Image', class { set src(_) { this.naturalWidth = 1080; this.naturalHeight = 2316; setTimeout(() => this.onload()); } });
  const canvas = { getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,SMALL' };
  vi.stubGlobal('document', { createElement: () => canvas });
  rememberPageFile('h2', { path: '/p/2.jpg', chapterKey: 'c', pageIndex: 2 });
  expect(await pageThumbnail('h2')).toEqual({ mediaType: 'image/jpeg', data: 'SMALL' });
  expect(canvas.width).toBe(540);
});
