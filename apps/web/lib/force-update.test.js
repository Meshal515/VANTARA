import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { _resetForceUpdateForTests, isForceUpdateActive, showForceUpdate } from './force-update.js';
import { desktopUpdateFromManifest } from '../desktop/update-check.js';

function makeDom() {
  const dom = parseHTML('<!doctype html><html><body><main id="app">App</main></body></html>');
  return dom.document;
}

describe('Forced Update UI (Android & Windows)', () => {
  afterEach(() => {
    _resetForceUpdateForTests();
    vi.unstubAllGlobals();
  });

  it('renders minimalist obsidian screen with zero explanation clutter and blocks dismissal', () => {
    const doc = makeDom();
    const overlay = showForceUpdate({ version: '0.0.232', doc });
    expect(overlay).toBeTruthy();
    expect(isForceUpdateActive()).toBe(true);
    expect(overlay.querySelector('.vfu__title')?.textContent).toBe('حدّث VANTARA');
    expect(overlay.querySelector('.vfu__ver')?.textContent).toBe('0.0.232');
    expect(overlay.querySelector('.vfu__btn')?.textContent).toBe('تحديث');
    expect(overlay.querySelector('.vfu__preview-close')).toBeNull();
    expect(doc.getElementById('app')?.hasAttribute('inert')).toBe(true);
    expect(doc.documentElement.style.overflow).toBe('hidden');
  });

  it('allows closing only in explicit Debug preview mode', () => {
    const doc = makeDom();
    const overlay = showForceUpdate({ version: '0.0.232', preview: true, doc });
    const closeBtn = overlay.querySelector('.vfu__preview-close');
    expect(closeBtn).toBeTruthy();
    closeBtn.click();
    expect(isForceUpdateActive()).toBe(false);
    expect(doc.getElementById('app')?.hasAttribute('inert')).toBe(false);
  });

  it('transitions cleanly into the smooth progress bar on Windows download and calls applyUpdate', async () => {
    const doc = makeDom();
    let emitEvent;
    const applyUpdate = vi.fn().mockResolvedValue(undefined);
    const downloadUpdate = vi.fn().mockImplementation(async () => {
      emitEvent?.({ type: 'update/progress', received: 50, total: 100 });
      return { ready: true };
    });
    vi.stubGlobal('VantaraDesktop', {
      requestResource: vi.fn(),
      onEvent: (fn) => { emitEvent = fn; return () => {}; },
      downloadUpdate,
      applyUpdate,
      openUpdatePage: vi.fn(),
    });
    const desktop = { version: '0.0.232', url: 'https://github.com/Meshal515/VANTARA/releases/download/stable-232/VANTARA-0.0.232-Windows-x64-Setup.exe', sha256: 'a'.repeat(64), size: 100 };
    const overlay = showForceUpdate({ version: '0.0.232', desktop, doc });
    const btn = overlay.querySelector('.vfu__btn');
    btn.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(downloadUpdate).toHaveBeenCalledWith(desktop);
    expect(applyUpdate).toHaveBeenCalledTimes(1);
    expect(overlay.querySelector('.vfu__prog')?.hidden).toBe(false);
    expect(overlay.querySelector('.vfu__prog-fill')?.style.width).toBe('100%');
  });

  it('marks Windows Stable manifest updates as required when minimumSupportedVersionCode exceeds installed build', () => {
    const manifest = {
      format: 2,
      versionName: '0.0.232',
      versionCode: 232,
      minimumSupportedVersionCode: 232,
      desktop: {
        platform: 'win32-x64',
        installer: 'nsis',
        version: '0.0.232',
        url: 'https://github.com/Meshal515/VANTARA/releases/download/stable-232/VANTARA-0.0.232-Windows-x64-Setup.exe',
        sha256: 'a'.repeat(64),
        size: 10_000_000,
      },
    };
    const oldStable = desktopUpdateFromManifest(manifest, { version: '0.0.230', channel: 'stable', build: 230 });
    expect(oldStable?.required).toBe(true);
    const currentStable = desktopUpdateFromManifest(manifest, { version: '0.0.232', channel: 'stable', build: 232 });
    expect(currentStable).toBeNull();
  });
});
