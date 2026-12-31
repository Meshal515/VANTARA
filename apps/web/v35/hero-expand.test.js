import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createExpandBanner, expandLayout, expandState, panelFrame } from './hero-expand.js';

const at = (s) => Number(/translate3d\((-?[\d.]+)px/.exec(s)[1]);

describe('هندسة البنر المتوسّع', () => {
  it('الشاشة الواسعة: ما يظهر يملأ العرض تمامًا بلا فراغ ولا شريحة مبتورة، أيًا كان المفتوح', () => {
    for (const [w, h] of [[1116, 900], [788, 1180], [1844, 1080], [926, 720]]) for (const n of [2, 3, 5, 12, 50]) {
      const layout = expandLayout(w, h, n);
      for (let open = 0; open < n; open++) {
        const s = expandState(layout, n, open).filter((x) => x.right + x.win > 0.01 && x.right < w - 0.01);
        expect(s[0].right).toBeCloseTo(0, 3);
        expect(s.at(-1).right + s.at(-1).win).toBeCloseTo(w, 3);
        expect(s.filter((x) => x.win === layout.full)).toHaveLength(1);
      }
    }
  });

  // بلاغ المالك (30 ديسمبر 2026): «مرة صغير في البي سي… خل حجم ثابت، عادي لو 50 حلقة نزلت في نفس اليوم»
  it('حجم البنر من الشاشة لا من عدد الحلقات: خمس أو خمسون سواء، وكبير', () => {
    for (const [w, h] of [[926, 720], [1116, 900], [1518, 1080]]) {
      const five = expandLayout(w, h, 5);
      expect(expandLayout(w, h, 50)).toEqual(five);
      expect(expandLayout(w, h, 2).height).toBe(five.height);
      expect(five.full / w).toBeGreaterThan(0.75);
      expect(five.height / h).toBeGreaterThan(0.5);
    }
  });

  it('الجوال: المفتوح داخل الشاشة كاملًا، والجار يطل من طرفها', () => {
    const layout = expandLayout(360, 740, 5);
    for (let open = 0; open < 5; open++) {
      const s = expandState(layout, 5, open);
      expect(s[open].right).toBeGreaterThanOrEqual(16);
      expect(360 - s[open].right - s[open].win).toBeGreaterThanOrEqual(16);
      if (open < 4) expect(s[open + 1].right).toBeLessThan(360);
      if (open > 0) expect(s[open - 1].right + s[open - 1].win).toBeGreaterThan(0);
    }
  });

  it('الصورة لا تتحرك داخل لوحتها ولا تتمدد: إزاحات النافذتين والصورة تلغي بعضها عند كل عرض', () => {
    const layout = expandLayout(1116, 900, 5);
    for (const win of [layout.slim, 200, 512.5, layout.full]) {
      const f = panelFrame({ right: 0, win, on: 0 }, layout);
      expect(at(f.end) + at(f.start) + at(f.art)).toBeCloseTo(0, 2);
      const left = at(f.end) + at(f.start), right = at(f.end) + layout.full;
      expect(right - left).toBeCloseTo(win, 2);
    }
  });
});

describe('البنر المتوسّع كما يستعمله الناس', () => {
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  beforeEach(() => {
    vi.useFakeTimers();
    const { document } = parseHTML('<html><body></body></html>');
    vi.stubGlobal('document', document);
    vi.stubGlobal('Image', class { constructor() { return document.createElement('img'); } });
    vi.stubGlobal('ResizeObserver', class { constructor(fn) { this.fn = fn; } observe(n) { Object.defineProperty(n, 'clientWidth', { value: 1116, configurable: true }); this.fn(); } disconnect() {} });
    vi.stubGlobal('innerHeight', 900);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  const make = () => {
    const seen = { opened: [], picked: [] };
    const items = ['A', 'B', 'C'].map((label) => ({ label, load: async () => ({ src: `https://x/${label}.jpg` }), info: () => [el('p', '', label)], open: () => seen.opened.push(label) }));
    const banner = createExpandBanner({ el, items, label: 'x', onSelect: (i, user) => seen.picked.push([i, user]) });
    document.body.append(banner.node);
    return { seen, banner, panels: [...banner.node.querySelectorAll('.xb-panel')] };
  };

  // مقطع المالك (31 ديسمبر 2026): «ضغطت على شاهد وما راح شيء… لأنه شفاف داخليا». زر العمل الجديد كان معطّلًا حتى تهدأ القلبة
  it('زر العمل الجديد يُلمس والقلبة جارية، وزر القديم لا يُلمس', async () => {
    const { banner } = make(), proto = Object.getPrototypeOf(Object.getPrototypeOf(banner.node));
    proto.animate = () => ({ cancel() {}, effect: { getComputedTiming: () => ({ progress: 0.3 }) } });
    try {
      await Promise.resolve();
      banner.select(1, true);
      const rows = [...banner.node.querySelectorAll('.xb-lines')], can = (r) => !r.inert && !r.querySelector('.xb-acts').classList.contains('flow-off');
      const by = Object.fromEntries(rows.map((r) => [r.textContent, can(r)]));
      expect(banner.node.querySelector('.flowing')).toBeTruthy(); // ما زالت تمشي
      expect([by.A, by.B]).toEqual([false, true]);
    } finally { delete proto.animate; }
  });

  it('الضغط على شريحة يفتحها ولا يفتح العمل، والضغط على المفتوح يفتح عمله', () => {
    const { seen, panels } = make();
    panels[2].onclick();
    expect(seen).toEqual({ opened: [], picked: [[2, true]] });
    expect(panels.map((p) => p.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true']);
    panels[2].onclick();
    expect(seen.opened).toEqual(['C']);
  });

  it('معلومات العمل المختار وحده تبقى، ولو قُلب مرتين قبل أن تصل', async () => {
    const { banner } = make();
    banner.select(1, true); banner.select(2, true);
    await vi.advanceTimersByTimeAsync(10);
    // جاره مبني قبله ومخفي (قرار 30 ديسمبر: لا يُبنى شيء وأنت تقلّب): ما تراه العين كلام المختار وحده
    const lines = [...banner.node.querySelectorAll('.xb-lines')];
    expect(lines.filter((n) => !n.inert).map((n) => n.textContent)).toEqual(['C']);
    for (const n of lines) expect([...n.children].every((c) => c.classList.contains('flow-off'))).toBe(n.inert);
  });
});
