// Design Lab only. Reuses VANTARA's actual shell and the existing UI QA fixtures.
// No application startup, authentication, service worker, real API or native playback.
const LAB_ORIGIN = 'https://design-lab.invalid';
const BOOKS = ['Chainsaw Man','Solo Leveling','Berserk','Vagabond','Vinland Saga','Kingdom','Blue Lock','Dandadan','One Piece','Monster','Frieren','Sakamoto Days'];
const ANIME = ['Frieren','Attack on Titan','Hunter × Hunter','Vinland Saga','Mob Psycho 100','Steins;Gate','Jujutsu Kaisen','Death Note','Cowboy Bebop','Demon Slayer','Bleach','Fullmetal Alchemist'];
const CINEMA = ['The Dark Knight','Interstellar','Arrival','Severance','Breaking Bad','Dune','The Prestige','Inception','The Batman','The Martian','Chernobyl','Whiplash'];
const xml = x => String(x).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function picture(title, id, wide=false) {
  const w=wide?1280:460, h=wide?720:690, i=Math.abs(Number(String(id).replace(/\D/g,''))||0);
  const a=(i*53+202)%360,b=(a+75)%360;
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl('+a+' 65% 28%)"/><stop offset="1" stop-color="hsl('+b+' 60% 12%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="'+w*.70+'" cy="'+h*.28+'" r="'+Math.min(w,h)*.24+'" fill="hsl('+b+' 72% 65%)" opacity=".8"/><path d="M0 '+h*.78+' L'+w*.46+' '+h*.20+' L'+w+' '+h*.86+'V'+h+'H0Z" fill="#09090b" opacity=".7"/><text x="8%" y="86%" fill="#fff" font-family="sans-serif" font-weight="bold" font-size="'+(wide?40:23)+'">'+xml(title.slice(0,30))+'</text><text x="8%" y="93%" fill="#aaa" font-family="sans-serif" font-size="14">DESIGN LAB · FIXTURE</text></svg>';
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}
const labelOf=(list,id)=>list[(Math.abs(Number(String(id).replace(/\D/g,''))||0))%list.length];
const realRows = (kind) => globalThis.__LAB_META?.[kind] ?? [];
const realPick = (kind,id) => { const rows=realRows(kind); return rows.length ? rows[(Math.abs(Number(String(id).replace(/\D/g,''))||0))%rows.length] : null; };
function decorateMedia(obj,manga) {
  if(!obj||typeof obj!=='object')return;
  if(Array.isArray(obj)){obj.forEach(x=>decorateMedia(x,manga));return;}
  if(obj.title && typeof obj.title==='object' && obj.coverImage && obj.id) {
    const real=realPick(manga?'manga':'anime',obj.id);
    if(real){const fixtureId=obj.id;Object.assign(obj,real,{id:fixtureId,type:manga?'MANGA':'ANIME'});obj.episodes??=24;obj.chapters??=201;return;}
    const title=labelOf(manga?BOOKS:ANIME,obj.id);
    obj.title={english:title,romaji:title,native:title};
    obj.type=manga?'MANGA':'ANIME'; if(manga){obj.format='MANGA';obj.chapters=201;}
    const cover=picture(title,obj.id);
    obj.coverImage={...obj.coverImage,large:cover,extraLarge:cover,medium:cover};
    obj.bannerImage=picture(title,obj.id,true);
    obj.description='بيانات تصميم تجريبية لقياس شكل صفحة العمل وطول الوصف والتفاف النص. لا تتصل هذه المعاينة بأي مصدر فعلي.';
  } else if(obj.poster && obj.name && obj.id) {
    const real=realPick(obj.type==='series'?'series':'movie',obj.id);
    if(real){const fixtureId=obj.id;Object.assign(obj,real,{id:fixtureId,logo:null});return;}
    obj.name=labelOf(CINEMA,obj.id);obj.poster=picture(obj.name,obj.id);obj.background=picture(obj.name,obj.id,true);
    obj.logo=null;
  }
  for(const [k,v] of Object.entries(obj)) {
    if(typeof v==='string'&&v.includes('/__art/')) obj[k]=picture('VANTARA',3,/banner|wide|still/.test(v));
    else if(v&&typeof v==='object')decorateMedia(v,manga);
  }
}
function labManga(n=1) {
  const real=realRows('manga')[(n-1)%Math.max(1,realRows('manga').length)];
  const title=real?.title?.english||real?.title?.romaji||BOOKS[(n-1)%BOOKS.length],cover=real?.coverImage?.large||picture(title,n);
  return {id:'ext:fixture work '+n,title:{english:title,romaji:title},coverImage:{large:cover,extraLarge:cover},bannerImage:cover,wideBanner:real?.bannerImage||cover,genres:real?.genres||['Action','Adventure'],status:real?.status||(n%3?'RELEASING':'FINISHED'),averageScore:real?.averageScore||84,startDate:{year:2020},staff:{edges:[]},chapters:201,_work:{key:'fixture work '+n,title,thumbnailUrl:cover,editions:[{sourceId:'teamx',label:'Design Lab',manga:{url:'/m'}}]}};
}
globalThis.__labBrowse = ({page=1,query=''}={}) => {
  const items=Array.from({length:12},(_,i)=>labManga(i+1)).filter(x=>!query||x.title.english.toLowerCase().includes(String(query).toLowerCase()));
  return {items:page===1?items:[],hasNextPage:false,page};
};
// In-memory local/session storage: no real account or browser data is read or written.
function memoryStorage(){const m=new Map();return {get length(){return m.size;},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(String(k))??null,setItem:(k,v)=>m.set(String(k),String(v)),removeItem:k=>m.delete(String(k)),clear:()=>m.clear()};}
for(const k of ['localStorage','sessionStorage']) Object.defineProperty(window,k,{configurable:true,value:memoryStorage()});
function jsonResponse(value,status=200){return new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});}
const localFetch=globalThis.fetch.bind(globalThis);
globalThis.fetch=async(input,init={})=>{
  const raw=typeof input==='string'?input:input instanceof URL?input.href:input?.url;
  const url=new URL(raw||'/',LAB_ORIGIN);
  if(url.hostname==='graphql.anilist.co'){
    const body=init.body??(input instanceof Request?await input.clone().text():'{}');
    const value=anilistFixture(body,LAB_ORIGIN);
    decorateMedia(value,/MANGA/.test(String(body)));
    return jsonResponse(value);
  }
  if(url.hostname.includes('cinemeta')&&url.hostname.endsWith('strem.io')){
    const value=cinemetaFixture(url.href,LAB_ORIGIN);decorateMedia(value,false);return jsonResponse(value);
  }
  // The portable bundle embeds data resources. The HTTP preview only reads local static JSON.
  const data=globalThis.__LAB_JSON?.[url.pathname];
  if(data!==undefined)return new Response(data,{headers:{'content-type':'application/json'}});
  if(!globalThis.__LAB_PORTABLE&&url.origin===location.origin&&url.pathname.endsWith('.json')&&!url.pathname.startsWith('/v1/'))return localFetch(input,init);
  return jsonResponse({error:'design_lab_offline',data:null},404);
};
function showLabError(error){const el=document.getElementById('lab-status');if(el)el.textContent='تعذّر تشغيل المعاينة: '+String(error?.message??error);console.error(error);}
window.addEventListener('error',e=>showLabError(e.error??e.message));
window.addEventListener('unhandledrejection',e=>console.warn('Design Lab blocked or unsupported path',e.reason));

const art = (w, h, fill, mark = '#ffffff') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${fill}"/>` +
  `<circle cx="${w / 2}" cy="${h * 0.4}" r="${Math.min(w, h) * 0.22}" fill="${mark}" fill-opacity="0.55"/>` +
  `<rect x="${w * 0.12}" y="${h * 0.78}" width="${w * 0.76}" height="${h * 0.06}" fill="${mark}" fill-opacity="0.35"/></svg>`;
const IMAGES = {
  '/__art/cover.svg': art(460, 690, '#5b3a8f'),
  '/__art/cover-07.svg': art(483, 690, '#5b3a8f'), // نسبة 0.7: غلاف حقيقي ليس 2:3 تمامًا (cold-gate)
  '/__art/banner.svg': art(1900, 600, '#2a3550'),
  '/__art/wide.svg': art(1920, 1080, '#3a2a2a'),
  '/__art/still.svg': art(640, 360, '#24463a'),
  '/__art/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200" viewBox="0 0 600 200"><rect x="20" y="60" width="560" height="80" rx="12" fill="#fff"/></svg>',
};

/** مصدر مانجا بديل يُحقن مكان loadWork: 201 فصلًا من مصدرين، تصل بعد `delay`. */
const fakeLoadWork = (delay) => `export async function loadWork(v, { onUpdate = () => {} } = {}) {
  const day = 86400000, now = Date.now();
  const total = Number(v.__chapters ?? 201);
  const rows = Array.from({ length: total }, (_, i) => { const n = total - i; return { sourceId: 'teamx', number: n, lang: 'ar', chapter: { name: 'الفصل ' + n, url: '/c/' + n, chapterNumber: n, dateUpload: now - (i * 7 + 3) * day, scanlator: 'Team X' } }; });
  const srcs = [['teamx', 'Team X', total], ['azora', 'Azora', Math.max(1, total - 3)]];
  const editions = srcs.map(([id, label, c]) => ({ sourceId: id, label, manga: { url: '/m' }, chapters: rows.filter((r) => r.number <= c).map((r) => ({ ...r.chapter, sourceId: id })) }));
  const full = { ...v, description: 'In a world where awakened beings called Hunters must battle deadly monsters to protect humanity, the weakest hunter of all mankind finds himself in a constant struggle for survival. One day he is chosen by a mysterious program and everything changes.', staff: { edges: [{ role: 'Story', node: { name: { full: 'Writer A' } } }] }, status: 'RELEASING', genres: ['Action', 'Fantasy', 'Adventure'], _chapters: rows, chapters: total, _editions: editions, _sources: srcs.map(([sourceId, label, count]) => ({ sourceId, label, count, lang: 'ar' })), _failedSources: [] };
  await new Promise((r) => setTimeout(r, ${delay}));
  onUpdate(full, { settled: true });
  return full;
}
async function __realLoadWork(`;

const ep = (n, o) => ({ title: `Episode ${n} - Story ${n}`, thumbnail: `${o}/__art/still.svg`, url: null, site: 'x' });
/** ردّ AniList ثابت لأي استعلام: عمل واحد بمعرّف الطلب، ولصفحات القوائم 12 عملًا. */
export function anilistFixture(body, o) {
  let vars = {};
  let query = '';
  try { const j = JSON.parse(body ?? '{}'); vars = j.variables ?? {}; query = j.query ?? ''; } catch { /* */ }
  const media = (id) => ({
    id, idMal: id, type: 'ANIME', format: 'TV', status: 'FINISHED', episodes: 24, duration: 24, season: 'FALL', seasonYear: 2024,
    averageScore: 84, meanScore: 84, popularity: 90000, favourites: 1000, isAdult: false, countryOfOrigin: 'JP', source: 'MANGA',
    title: { romaji: `Fixture Anime ${id}`, english: `Fixture Anime ${id}`, native: `フィクスチャ ${id}` }, synonyms: [],
    coverImage: { large: `${o}/__art/cover.svg`, extraLarge: `${o}/__art/cover.svg`, medium: `${o}/__art/cover.svg`, color: '#5b3a8f' },
    bannerImage: `${o}/__art/banner.svg`, description: 'A fixture synopsis used by the UI rig. '.repeat(6), genres: ['Action', 'Drama'], tags: [],
    startDate: { year: 2024, month: 10, day: 1 }, endDate: { year: 2025, month: 3, day: 1 }, studios: { nodes: [{ name: 'Fixture Studio', isAnimationStudio: true }], edges: [] },
    nextAiringEpisode: null, trailer: null, externalLinks: [], streamingEpisodes: Array.from({ length: 24 }, (_, i) => ep(i + 1, o)),
    relations: { edges: [] }, characters: { edges: [], nodes: [] }, recommendations: { nodes: [] }, staff: { edges: [] }, rankings: [], airingSchedule: { nodes: [] },
  });
  const list = Array.from({ length: 12 }, (_, i) => media(1000 + i));
  const data = {};
  if (/\bMedia\s*\(/.test(query)) data.Media = media(Number(vars.id) || 21);
  const page = { pageInfo: { hasNextPage: false, currentPage: 1, total: 12 }, media: list, airingSchedules: [], recommendations: [], mediaTrends: [] };
  // الاستعلامات تسمّي صفحاتها بأسماء مستعارة مختلفة: كل اسم مستعار قبل Page يأخذ الصفحة نفسها
  for (const m of query.matchAll(/(\w+)\s*:\s*Page\s*\(/g)) data[m[1]] = page;
  if (/(^|[\s{])Page\s*\(/.test(query)) data.Page = page;
  return { data };
}
function cinemetaFixture(url, o) {
  const u = new URL(url);
  const meta = (id, type) => ({
    id, type, name: `Fixture ${type === 'series' ? 'Series' : 'Movie'} ${id}`, poster: `${o}/__art/cover.svg`, background: `${o}/__art/wide.svg`, logo: `${o}/__art/logo.svg`,
    description: 'A fixture overview used by the UI rig. '.repeat(5), runtime: '48 min', genres: ['Drama', 'Crime'], releaseInfo: '2019–2024', year: '2019', imdbRating: '8.7',
    cast: ['Actor One', 'Actor Two', 'Actor Three'], director: ['Director One'], writer: ['Writer One'], country: 'US',
    videos: type === 'series' ? [1, 2, 3, 4].flatMap((s) => Array.from({ length: s === 4 ? 6 : 10 }, (_, i) => ({ id: `${id}:${s}:${i + 1}`, season: s, episode: i + 1, number: i + 1, name: `Episode ${i + 1}`, title: `Episode ${i + 1}`, released: new Date(Date.UTC(2018 + s, 0, 1 + i * 7)).toISOString(), firstAired: new Date(Date.UTC(2018 + s, 0, 1 + i * 7)).toISOString(), thumbnail: `${o}/__art/still.svg`, overview: 'Episode overview.' }))) : [],
  });
  const m = /\/meta\/(movie|series)\/([^/.]+)\.json/.exec(u.pathname);
  if (m) return { meta: meta(m[2], m[1]) };
  const c = /\/catalog\/(movie|series)\//.exec(u.pathname);
  if (c) return { metas: Array.from({ length: 20 }, (_, i) => meta(`tt${String(9000000 + i + (c[1] === 'series' ? 100 : 0))}`, c[1])) };
  return {};
}

async function bootLab({unified=false,section='manga',rows={},appearance={pureBlack:true}}={}){
localStorage.setItem('vantara.experience.v1', JSON.stringify({ v: 2, unifyContent: unified }));
    localStorage.setItem('vantara.section', section);
    if (appearance) localStorage.setItem('vantara.appearance.v1', JSON.stringify({ style: {}, accent: {}, pureBlack: false, ...appearance }));
    const tables = { work_views: [], library: [], progress: [], collections: [], completions: [], ratings: [], notifications: [], chapter_marks: [], settings: [], accounts: [{ user_id: 'qa', display_name: 'QA', created_at: 1 }], ...rows };
    const listeners = new Set();
    const ops = [];
    const emit = (t) => { for (const fn of listeners) { try { fn(t); } catch (e) { console.error('onChange', e); } } };
    const sync = {
      user: { userId: 'qa', displayName: 'QA' }, ready: Promise.resolve(),
      rows: (t, p) => (tables[t] ?? []).filter(p || (() => true)),
      row: (t, id) => (tables[t] ?? []).find((r) => r.id === id || r.user_id === id) ?? null,
      onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
      enqueue: (kind, payload) => { ops.push({ kind, payload, at: Date.now() }); return Promise.resolve(); },
      translation: async () => ({ status: 200, body: { rows: [], groups: [] } }),
      latestSnapshots: async () => ({ sources: [] }), presence: async () => [], stats: async () => ({}), insights: async () => ({}),
      topWorks: async () => [], pendingDevices: async () => [], privacyCapability: async () => ({}), authorizationHeader: null,
      refreshSession: async () => {}, attachNativeLinkBridge: () => {},
    };
    window.__ops = ops; window.__tables = tables; window.__emit = emit;
    const { mountV35 } = await import('/v35/shell.js');
    window.__shell = mountV35({ sync, mount: (n) => document.getElementById('root').replaceChildren(n), go: async (r) => { window.__go = r; }, friends: () => [], presence: async () => [], version: 'qa', switchAccount: () => {}, openReader: (...a) => { window.__reader = a; } }, { page: 'home' });
    const o = LAB_ORIGIN;
    window.__manga = (n = 1, extra = {}) => ({ id: `ext:fixture work ${n}`, title: { english: `Fixture Work ${n}` }, coverImage: { large: `${o}/__art/cover.svg`, extraLarge: `${o}/__art/cover.svg` }, bannerImage: `${o}/__art/cover.svg`, wideBanner: `${o}/__art/banner.svg`, genres: ['Action'], status: 'RELEASING', averageScore: 84, startDate: { year: 2018 }, staff: { edges: [] }, chapters: 201, _work: { key: `fixture work ${n}`, title: `Fixture Work ${n}`, thumbnailUrl: `${o}/__art/cover.svg`, editions: [{ sourceId: 'teamx', label: 'Team X', manga: { url: '/m' } }] }, ...extra });
    window.__manga = labManga;
    window.__open = (kind, n = 1) => kind === 'manga' ? window.__shell.openWork(window.__manga(n))
      : kind === 'anime' ? window.__shell.openAnimeRef(`anime:${20 + n}`, { title: `Fixture Anime ${20 + n}` })
      : window.__shell.openCinemaRef(`cinema:tt09037${String(n).padStart(2, '0')}`, { title: 'Fixture', type: kind === 'movie' ? 'movie' : 'series' });
}

async function run(){
  const params=new URLSearchParams(location.search);
  const section=['manga','anime','cinema'].includes(params.get('section'))?params.get('section'):'manga';
  const rows={
    profiles:[{user_id:'qa',display_name:'حساب تجريبي',avatar_key:null}],
    accounts:[{user_id:'qa',display_name:'حساب تجريبي',created_at:1}],
    library:[],notifications:[]
  };
  await bootLab({section,rows});
  document.getElementById('lab-status').textContent='معاينة محلية · بيانات تجريبية';
  const panel=document.getElementById('lab-panel');
  document.getElementById('lab-toggle').addEventListener('click',()=>panel.hidden=!panel.hidden);
  panel.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.page)window.__shell.showPage(b.dataset.page);
    if(b.dataset.work)void window.__open(b.dataset.work,1);
    if(b.dataset.section){const option=document.querySelector('.drawer-section[data-arg="'+b.dataset.section+'"]');if(option)option.click();else {const u=new URL(location.href);u.searchParams.set('section',b.dataset.section);location.href=u.href;}}
    panel.hidden=true;
  });
  document.documentElement.dataset.labReady='true';
}
run().catch(showLabError);
