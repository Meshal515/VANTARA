import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { featureSource } from '../test-support/feature-source.js';
import { chapterFact, detailMarkup, genreNames, MANGA_LOOKS, teamName } from './manga-work.js';
import { renderLook } from './work-looks.js';
import { paintWorkInsights } from './work-insights.js';
import { createMarkChapters } from './shell/mark-chapters.js';
import { createCinemaStory } from './cinema/story.js';

// صفحة العمل: ترتيب ما يُقرأ فيها (اختيار المالك، 22 ديسمبر 2026، البنود ٦–١٤)
afterEach(() => vi.unstubAllGlobals());

const dom = (body) => {
  const { window, document } = parseHTML(`<html><body>${body}</body></html>`);
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', window);
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('getComputedStyle', () => ({ direction: 'rtl' }));
  return document;
};
const css = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

it('«إذا عجبك هذا» في «شاشة السينما» بحاشية واحدة: جسم الصفحة يحشّي، والقسم لا يزيد عليه', () => {
  expect(css('./anime.css')).not.toMatch(/\.wl-screen \.wl-body > \.wl-s-recs\s*\{\s*padding-inline/);
});

it('اسم الحلقة الإنجليزي وسطر «شاهدت» كلٌّ معزول: لا يقلب الاسمُ اتجاه العدد', () => {
  const host = dom('<div id="h"></div>').getElementById('h');
  renderLook('screen', host, {
    m: { id: 1, title: 'T', recommendations: [], relations: [] }, glyph: () => '<svg></svg>', meta: [], genres: [], facts: [], characters: [],
    point: { episode: 1, resume: true }, label: 'تابع الحلقة 1', total: 12, progressText: 'شاهدت 0 من 12', seenRatio: 0, lineDone: '0',
    epTitle: () => 'I Was Still a Third-Year Student', epOverview: () => null, still: () => ({ src: '', still: true, fallbacks: [] }),
    seen: () => false, minutes: () => '24 د',
  });
  const line = host.querySelector('.wl-go small');
  expect([...line.querySelectorAll('bdi')].map((b) => b.textContent)).toEqual(['I Was Still a Third-Year Student', 'شاهدت 0 من 12']);
  expect(line.hasAttribute('dir')).toBe(false);
});

describe('صفحة المانجا', () => {
  it('رقم «262.5» يُعلَّم طويلًا إن لم يتسع، و«official» لا تُكتب فريقًا', () => {
    dom('');
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const section = createMarkChapters({ el, state: {}, chapterNumberText: (r) => String(r.number), plainChapterName: () => false, deps: {} });
    const row = (number, scanlator) => section.chapterRow({ id: 1 }, { number, chapter: { name: `الفصل ${number}`, scanlator } }, false, false);
    expect(row(1000.5, 'official').querySelector('.n').classList.contains('long')).toBe(true);
    expect(row(262.5, 'official').querySelector('.n').classList.contains('long')).toBe(false);
    expect(row(262.5, 'Official').textContent).not.toMatch(/official/i);
    expect(row(262.5, '3asq').textContent).toContain('3asq');
    expect(teamName('  official ')).toBe('');
    // العمود نفسه يتسع لـ«262.5» بحجمه
    expect(css('./manga.css')).toMatch(/#detail \.mw-ch-open \{[^}]*grid-template-columns: 56px/);
  });

  it('التصنيف بإملاء التطبيق بلا تكرار، وما لا نعرفه كما جاء', () => {
    expect(genreNames(['اكشن', 'المدرسيه', 'قتاليه', 'كوميدى', 'الحياة المدرسية', 'سينين'])).toEqual(['أكشن', 'مدرسي', 'فنون قتالية', 'كوميديا', 'سينين']);
  });

  it('«الفصول» في المعلومات يوافق الرأس: الصحيحة + الجانبية', () => {
    expect(chapterFact(475, 275)).toBe('275 + 200 جانبي');
    expect(chapterFact(12, 12)).toBe('12');
  });

  it('زر «اقرأ مع أصدقائك» في الشريط فقط للنمط الذي ليس في صفحته', () => {
    const inPage = MANGA_LOOKS.filter((look) => detailMarkup(look, { glyph: () => '', iconButton: () => '' }).includes('id="togetherBtn"'));
    expect(inPage).toEqual(['page', 'gallery', 'resume', 'webtoon']);
    expect(featureSource(new URL('./shell.js', import.meta.url))).toMatch(/q\('togetherBtn'\) \? \[\] : \[tool\('users', 'اقرأ مع أصدقائك'/);
  });
});

it('الساعة تقول ما هي: «قرأت هنا» لك، و«قراءة» بعد اسم صديقك', async () => {
  const document = dom('<div id="h" data-ref="9"></div>');
  const host = document.getElementById('h');
  const sync = {
    user: { userId: 'me' },
    rows: (table) => (table === 'accounts' ? [{ user_id: 'me' }, { user_id: 'f', username: 'سعد' }] : []),
    insights: async () => ({ timeShared: true, content: [{ seriesRef: '9', section: 'manga', activeMs: 60000 }] }),
  };
  await paintWorkInsights(host, { sync, ref: '9', openProfile() {} });
  const [mine, friend] = host.querySelectorAll('.work-insights-line');
  expect(mine.textContent).toContain('قرأت هنا');
  expect(friend.textContent).toContain('قراءة');
  expect(friend.textContent).not.toContain('قرأت هنا');
});

it('حين يصل العربي يعود السطر يمينًا بعد الأصل الإنجليزي', async () => {
  const document = dom('<div id="cinema"><span class="cn-ep-over cn-pending" data-overview="tt:1:1" dir="ltr">A girl wakes up.</span></div>');
  const story = createCinemaStory({
    OVERVIEW_KEY: 'k', writeJson() {}, q: (id) => document.getElementById(id), overviews: {}, state: { detail: { id: 'tt' } },
    deps: { sync: { translation: async () => ({ status: 200, body: { overviews: { 'tt:1:1': 'تستيقظ فتاة.' } } }) } },
  });
  await story.arabize({ id: 'tt', seasons: [{ n: 1, episodes: [{ n: 1, overview: 'A girl wakes up.' }] }] }, 1);
  const over = document.querySelector('.cn-ep-over');
  expect([over.textContent, over.dir, over.classList.contains('cn-pending')]).toEqual(['تستيقظ فتاة.', 'rtl', false]);
});

it('اسم حلقة السينما سطران لا سطر مقصوص', () => {
  expect(css('./cinema.css')).toMatch(/\.cn-ep-title \{[^}]*-webkit-line-clamp: 2/);
});
