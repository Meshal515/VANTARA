import { readFileSync as readSourceForRollback } from 'node:fs';
import { beforeEach } from 'vitest';
import { diagnosticsUi } from '../lib/diagnostics-ui.js';
import { afterEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
const entitlement = vi.hoisted(() => ({ choosePackage: null }));
vi.mock('../lib/source-entitlement.js', async (original) => {
  const real = await original();
  entitlement.choosePackage = vi.fn(async () => {});
  return { ...real, choosePackage: (...args) => entitlement.choosePackage(...args) };
});
import { renderV7Addons } from './addons-v7.js';
import { createSourcePulse } from '../addons/source-pulse.js';
import { SHELL_HTML } from './markup.js';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const tick = async () => { for(let i=0;i<8;i++) await new Promise(resolve=>setTimeout(resolve,0)); };
const setup = () => {
  const {document,window}=parseHTML('<html><body></body></html>');
  vi.stubGlobal('document',document);
  vi.stubGlobal('window',window);
  return document;
};
const registry = (items=[]) => ({runtimeName:'apk', list:()=>items});
const installedTab = view => [...view.querySelectorAll('.v7-tab')].find(x=>x.textContent.includes('المثبتة'));
const repositoryTab = view => [...view.querySelectorAll('.v7-tab')].find(x=>x.textContent.includes('المستودعات'));
it('counts a managed CloudStream package once while keeping its canonical source in the runtime registry',async()=>{
 const d=setup(),id='addon|cs3|cs3_same|source';
 const canonical={key:`core|${id}`,sourceId:id,pkg:'cs3_same',name:'Source',bundled:true,user:true,contentTypes:['anime'],capabilities:['home']};
 const api={list:async()=>({repos:[],installed:[{pkg:'cs3_same',name:'Package',protocol:'cloudstream',installed:true,anime:true,sourceIds:[id]}]}),extensions:async()=>[]};
 const view=renderV7Addons({registry:registry([canonical]),cloudstreamRepositories:api});d.body.append(view);await tick();installedTab(view).click();
 expect(installedTab(view).querySelector('.v7-count').textContent).toBe('1');
 expect(view.querySelectorAll('.v7-body .v7-row')).toHaveLength(1);view.close();
});

it('uses the measured CloudStream store for real manager actions and keeps installed sources after unlinking its repository',async()=>{
 const d=setup();const installed=[{pkg:'cs3_package',name:'Published provider',version:1,installed:true,protocol:'cloudstream',anime:true,enabled:true,repo:'https://repo.example/repo.json',repositoryName:'Actual repository'}];
 const repo={url:'https://repo.example/repo.json',name:'Actual repository'};let linked=true;
 const api={list:vi.fn(async()=>({repos:linked?[repo]:[],installed})),extensions:vi.fn(async()=>installed),
  remove:vi.fn(async()=>{linked=false;}),enable:vi.fn(async(pkg,enabled)=>{installed[0].enabled=enabled;}),uninstall:vi.fn(async()=>installed.splice(0)),install:vi.fn()};
 const open=vi.fn();const view=renderV7Addons({registry:registry(),cloudstreamRepositories:api,onOpenNativeSource:open});d.body.append(view);await tick();
 expect(view.querySelector('.v7-body').textContent).toContain('CloudStream');
 const trash=view.querySelector('.v7-body .v7-trash');trash.click();await tick();
 expect(view.querySelector('.v7-dialog').textContent).toContain('تبقى محفوظة');
 [...view.querySelectorAll('.v7-dialog button')].find(x=>x.textContent==='إزالة').click();await tick();
 expect(api.remove).toHaveBeenCalledWith(repo.url);expect(api.uninstall).not.toHaveBeenCalled();
 installedTab(view).click();await tick();
 expect(view.querySelector('.v7-body').textContent).toContain('Published provider');
 view.querySelector('.v7-row .v7-flip').click();await tick();
 expect(open).toHaveBeenCalledWith(expect.objectContaining({pkg:'cs3_package',protocol:'cloudstream'}));
 view.querySelector('.v7-row').click();await tick();
 [...view.querySelectorAll('.v7-dialog button')].find(x=>x.textContent==='تعطيل').click();await tick();
 expect(api.enable).toHaveBeenCalledWith('cs3_package',false);
 view.close();
});

it('shows real existing direct addons and saved manga sites; starts with the saved additions without presets', async () => {
  const d=setup();
  const sites={list:vi.fn(async()=>[{id:'site-9',label:'My Manga',domain:'reader.example',engine:'madara'}]),remove:vi.fn(async()=>{})};
  const existing={key:'addon-k',name:'My Cinemeta',enabled:true,capabilities:['catalog'],contentTypes:['movie']};
  const view=renderV7Addons({registry:registry([existing]),sites});
  d.body.append(view);await tick();
  expect(view.querySelector('.v7-body').textContent).toContain('My Cinemeta');
  expect(view.querySelector('.v7-body').textContent).toContain('My Manga');
  installedTab(view).click();
  expect(view.querySelector('.v7-body').textContent).toContain('My Manga');
  expect(view.querySelector('.v7-body').textContent).toContain('My Cinemeta');
  expect(sites.list).toHaveBeenCalledOnce();
  view.close();
});

it('does not lose a known manga repository if its API fails on the next refresh',async()=>{
  const d=setup();let fail=false;
  const repositories={list:vi.fn(async()=>{if(fail)throw Error('offline');return {repos:[{url:'https://repo.example/repo.json',name:'Stored Repo'}]};}),extensions:vi.fn(async()=>[])};
  const view=renderV7Addons({registry:registry(),repositories});
  d.body.append(view);await tick();
  expect(view.querySelector('.v7-body').textContent).toContain('Stored Repo');
  fail=true;view.reload();await tick();
  expect(view.querySelector('.v7-body').textContent).toContain('Stored Repo');
  view.close();
});

it('native source shows an installed state for an update and does not reinstall it when opened',async()=>{
  const d=setup();const install=vi.fn(async()=>{});
  const api={list:vi.fn(async()=>({repos:[{url:'https://repo.example/index.min.json',name:'Mihon Repo'}]})),
    extensions:vi.fn(async()=>[{name:'MangaUpdate',pkg:'pkg.test',lang:'en',version:'1.6',update:true,installed:'1.5',nsfw:false}]),install};
  const view=renderV7Addons({registry:registry(),repositories:api});
  d.body.append(view);await tick();
  [...view.querySelectorAll('.v7-simple-btn')].find(x=>x.textContent.includes('استعراض')).click();await tick();
  expect(view.querySelector('.v7-row .v7-flip.installed')).toBeTruthy();
  expect(view.querySelector('.v7-status.visible')).toBeTruthy();
  view.querySelector('.v7-row .v7-flip').click();
  expect(install).not.toHaveBeenCalled();
  expect(view.querySelector('.v7-dialog').textContent).toContain('MangaUpdate');
  view.close();
});

it('preserves safe catalog routing and never advertises direct browsing for a stream-only addon',async()=>{
  const d=setup();const open=vi.fn();
  const items=[
    {key:'first',name:'Catalog',enabled:true,protocol:'stremio',capabilities:['catalog'],contentTypes:['anime']},
    {key:'second',name:'Torrent only',enabled:true,protocol:'stremio',capabilities:['streams'],contentTypes:['movie']}
  ];
  const view=renderV7Addons({registry:registry(items),onOpenSource:open});
  d.body.append(view);await tick();installedTab(view).click();
  const rows=[...view.querySelectorAll('.v7-row')];
  rows.find(x=>x.textContent.includes('Torrent only')).click();
  expect(view.querySelector('.v7-dialog').textContent).toContain('لا تعرض كتالوجًا');
  expect(open).not.toHaveBeenCalled();
  view.querySelector('.v7-dialog .v7-btn').click();
  const catalog=rows.find(x=>x.textContent.includes('Catalog'));
  catalog.querySelector('.v7-simple-btn').click();
  expect(open).toHaveBeenCalledWith(items[0]);
  view.close();
});

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve=ok; reject=fail; });
  return {promise,resolve,reject};
};
const browse = view => [...view.querySelectorAll('.v7-simple-btn')].find(x=>x.textContent.includes('استعراض'))?.click();

it('shows saved repositories before a slow extension index finishes and shares its in-flight request', async()=>{
  const d=setup(), index=deferred();
  const api={list:async()=>({repos:[{url:'https://repo.example/index.json',name:'Slow Repo'}]}),extensions:vi.fn(()=>index.promise)};
  const view=renderV7Addons({registry:registry(),repositories:api});d.body.append(view);await tick();
  expect(view.querySelector('.v7-body').textContent).toContain('Slow Repo');
  browse(view);view.back();browse(view);await tick();
  expect(api.extensions).toHaveBeenCalledOnce();
  index.resolve([{name:'Loaded Source',pkg:'pkg.loaded'}]);await tick();
  expect(view.querySelector('.v7-body').textContent).toContain('Loaded Source');view.close();
});

it('keeps index failure visible with retry instead of a permanent loading message', async()=>{
  const d=setup();let fail=true;
  const api={list:async()=>({repos:[{url:'https://repo.example/index.json',name:'Saved Repo'}]}),extensions:async()=>{if(fail)throw Error('index offline');return [{name:'Recovered Source',pkg:'pkg.recovered'}];}};
  const view=renderV7Addons({registry:registry(),repositories:api});d.body.append(view);await tick();browse(view);await tick();
  expect(view.querySelector('.v7-body').textContent).toContain('index offline');
  expect(view.querySelector('.v7-body').textContent).not.toContain('جارٍ تحميل المصادر');
  fail=false;[...view.querySelectorAll('button')].find(x=>x.textContent==='إعادة المحاولة').click();await tick();
  expect(view.querySelector('.v7-body').textContent).toContain('Recovered Source');view.close();
});

it('preserves refresh errors after drawing and redacts source URLs', async()=>{
  setup();
  const api={list:async()=>{throw Error('offline https://repo.example/private?token=secret');},extensions:async()=>[]};
  const view=renderV7Addons({registry:registry(),repositories:api});await tick();
  expect(view.querySelector('.v7-diagnostic').textContent).toContain('offline');
  expect(view.textContent).not.toContain('token=secret');view.close();
});

it('does not report a repository store the web build does not provide as a refresh failure', async()=>{
  setup();
  const api={list:async()=>{throw Object.assign(Error('list غير متاح في نسخة الويب'),{code:'UNSUPPORTED_ON_WEB'});},extensions:async()=>[]};
  const view=renderV7Addons({registry:registry(),repositories:api});await tick();
  expect(view.querySelector('.v7-diagnostic').textContent).toBe('');view.close();
});

it('removes cached installed sources only after their saved repository is actually removed', async()=>{
  setup();let saved=true;
  const api={list:async()=>({repos:saved?[{url:'https://repo.example/index.json',name:'Saved Repo'}]:[]}),extensions:async()=>[{name:'Old Source',pkg:'old',installed:true}]};
  const view=renderV7Addons({registry:registry(),repositories:api});await tick();installedTab(view).click();
  expect(view.textContent).toContain('Old Source');saved=false;view.reload();await tick();
  expect(view.querySelector('.v7-body').textContent).not.toContain('Old Source');view.close();
});

it('ignores stale discovery results after close and reload', async()=>{
  setup();const oldSites=deferred();let calls=0;
  const sites={list:()=>++calls===1?oldSites.promise:Promise.resolve([{id:'current',label:'Current Site'}])};
  const view=renderV7Addons({registry:registry(),sites});await tick();view.close();view.reload();await tick();
  oldSites.resolve([{id:'stale',label:'Stale Site'}]);await tick();installedTab(view).click();
  expect(view.querySelector('.v7-body').textContent).toContain('Current Site');
  expect(view.querySelector('.v7-body').textContent).not.toContain('Stale Site');view.close();
});

it('bounds native index discovery for many saved repositories and stops queued work on close', async()=>{
  setup();const pending=[];
  const api={list:async()=>({repos:Array.from({length:30},(_,i)=>({name:'Repo '+i,url:'https://repo.example/'+i+'.json'}))}),extensions:vi.fn(()=>{const job=deferred();pending.push(job);return job.promise;})};
  const view=renderV7Addons({registry:registry(),repositories:api});await tick();
  expect(api.extensions.mock.calls.length).toBeGreaterThan(0);
  expect(api.extensions.mock.calls.length).toBeLessThanOrEqual(4);
  view.close();const calls=api.extensions.mock.calls.length;pending.forEach(x=>x.resolve([]));await tick();
  expect(api.extensions).toHaveBeenCalledTimes(calls);
});

it('routes installed native open by its real package record and handles asynchronous routing failure', async()=>{
  const d=setup(),open=vi.fn(async()=>{throw Error('native unavailable');});
  const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json'}]}),extensions:async()=>[{name:'Installed Native',pkg:'native.pkg',installed:true}]};
  const view=renderV7Addons({registry:registry(),repositories:api,onOpenNativeSource:open});d.body.append(view);await tick();browse(view);await tick();
  view.querySelector('.v7-flip').click();await tick();
  expect(open).toHaveBeenCalledWith(expect.objectContaining({pkg:'native.pkg',_url:'https://repo.example/index.json',_store:expect.objectContaining({kind:'manga'})}));
  expect(view.querySelector('.v7-diagnostic').textContent).toContain('native unavailable');view.close();
});

it('requires confirmation before deleting an installed source', async()=>{
  setup();const remove=vi.fn(async()=>{});
  const view=renderV7Addons({registry:{...registry([{key:'saved',name:'Saved Addon'}]),remove}});await tick();installedTab(view).click();
  view.querySelector('.v7-trash').click();expect(remove).not.toHaveBeenCalled();
  view.querySelector('.v7-confirm-actions .danger').click();await tick();expect(remove).toHaveBeenCalledWith('saved');view.close();
});

it('keeps installed state when switching tabs immediately after native installation', async()=>{
  setup();const changed=vi.fn(async()=>{});
  let saved=false;const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json'}],installed:saved?[{name:'Fresh Native',pkg:'fresh.pkg',version:'1'}]:[]}),extensions:async()=>[{name:'Fresh Native',pkg:'fresh.pkg'}],install:async()=>{saved=true;}};
  const view=renderV7Addons({registry:registry(),repositories:api,onSourcesChanged:changed});await tick();browse(view);await tick();
  view.querySelector('.v7-flip').click();await tick();installedTab(view).click();
  expect(view.querySelector('.v7-body').textContent).toContain('Fresh Native');
  view.close();await new Promise(resolve=>setTimeout(resolve,420));expect(changed).not.toHaveBeenCalled();
});

it('does not revive a closed install result after reload', async()=>{
  setup();const job=deferred(),changed=vi.fn();
  const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json'}]}),extensions:async()=>[{name:'Fresh Native',pkg:'fresh.pkg'}],install:()=>job.promise};
  const view=renderV7Addons({registry:registry(),repositories:api,onSourcesChanged:changed});await tick();browse(view);await tick();
  view.querySelector('.v7-flip').click();view.close();view.reload();await tick();job.resolve();await tick();
  installedTab(view).click();expect(view.querySelector('.v7-body').textContent).not.toContain('Fresh Native');
  view.close();expect(changed).not.toHaveBeenCalled();
});

it('closes the custom type filter before navigating back and clears repository search', async()=>{
  setup();const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json'}]}),extensions:async()=>[{name:'Native Source',pkg:'native.pkg'}]};
  const view=renderV7Addons({registry:registry(),repositories:api});await tick();browse(view);await tick();
  view.querySelector('.v7-filter').click();expect(view.querySelector('.v7-menu').hidden).toBe(false);
  expect(view.back()).toBe(true);expect(view.querySelector('.v7-menu').hidden).toBe(true);
  const search=view.querySelector('[data-addon-search]');search.value='Native';search.oninput();
  expect(view.back()).toBe(true);expect(search.value).toBe('');expect(view.querySelector('.v7-body').textContent).toContain('Saved Repo');view.close();
});

it('shows saved installed native metadata even when the repository index is offline', async()=>{
  setup();const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json'}],installed:[{name:'Offline Installed',pkg:'offline.pkg',repo:'https://repo.example/index.json',version:'1.0'}]}),extensions:async()=>{throw Error('offline');}};
  const view=renderV7Addons({registry:registry(),repositories:api});await tick();installedTab(view).click();
  expect(view.querySelector('.v7-body').textContent).toContain('Offline Installed');expect(view.querySelector('.v7-flip.installed')).toBeTruthy();view.close();
});

it('prefers bounded real installed APK PNG icons and rejects other data schemes', async()=>{
  setup();const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1QAAAAASUVORK5CYII=';
  const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json',iconUrl:'https://repo.example/logo.png'}],installed:[{name:'Native Icon',pkg:'icon.pkg',repo:'https://repo.example/index.json',iconUrl:png}]}),extensions:async()=>[{name:'Native Icon',pkg:'icon.pkg',installed:true,iconUrl:'https://repo.example/old.png'}]};
  const view=renderV7Addons({registry:registry(),repositories:api});await tick();browse(view);await tick();
  expect(view.querySelector('.v7-row img').src).toBe(png);view.close();
  const unsafe=renderV7Addons({registry:registry([{key:'a',name:'Unsafe',iconUrl:'data:image/svg+xml;base64,PHN2Zz4=',logo:'data:image/png;base64,'+'A'.repeat(92161)}])});await tick();installedTab(unsafe).click();
  expect(unsafe.querySelector('.v7-row img')).toBeNull();unsafe.close();
});

it('filters native sources using their actual family and installed cinema target', async()=>{
  setup();const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json'}],installed:[{name:'Cinema Source',pkg:'cinema.pkg',repo:'https://repo.example/index.json',content:'cinema',version:'1.0'}]}),extensions:async()=>[{name:'Cinema Source',pkg:'cinema.pkg',anime:true},{name:'Anime Source',pkg:'anime.pkg',anime:true}]};
  const view=renderV7Addons({registry:registry(),animeRepositories:api});await tick();browse(view);await tick();view.querySelector('.v7-filter').click();
  const option=[...view.querySelectorAll('.v7-menu button')].find(x=>x.textContent==='سينما');expect(option).toBeTruthy();option.click();
  expect(view.querySelector('.v7-body').textContent).toContain('Cinema Source');expect(view.querySelector('.v7-body').textContent).not.toContain('Anime Source');view.close();
});

it('does not offer removal of a bundled native manga extension', async()=>{
  setup();const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json'}]}),extensions:async()=>[{name:'Bundled Manga',pkg:'builtin.pkg',builtin:true}],uninstall:vi.fn()};
  const view=renderV7Addons({registry:registry(),repositories:api});await tick();browse(view);await tick();
  expect(view.querySelector('.v7-trash')).toBeNull();view.close();expect(api.uninstall).not.toHaveBeenCalled();
});


it('reveals delete at 300ms and reports rejected source refresh at 400ms without an unhandled rejection', async()=>{
  const d=setup(),changed=vi.fn(async()=>{throw Error('source refresh failed');});
  let saved=false;const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json'}],installed:saved?[{name:'Fresh Native',pkg:'fresh.pkg',version:'1'}]:[]}),extensions:async()=>[{name:'Fresh Native',pkg:'fresh.pkg'}],install:async()=>{saved=true;}};
  const view=renderV7Addons({registry:registry(),repositories:api,onSourcesChanged:changed});d.body.append(view);await tick();browse(view);await tick();
  vi.useFakeTimers();view.querySelector('.v7-flip').click();await vi.advanceTimersByTimeAsync(0);
  const slot=view.querySelector('.v7-trash-holder');expect(slot.classList.contains('visible')).toBe(false);
  await vi.advanceTimersByTimeAsync(299);expect(slot.classList.contains('visible')).toBe(false);
  await vi.advanceTimersByTimeAsync(1);expect(slot.classList.contains('visible')).toBe(true);expect(changed).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);expect(changed).toHaveBeenCalledOnce();
  expect(view.querySelector('.v7-diagnostic').textContent).toContain('source refresh failed');
  view.close();expect(vi.getTimerCount()).toBe(0);
});

it('keeps verification quiet outside Add-ons and exposes the explicit in-page button',async()=>{
  const d=setup(),begin=vi.fn(async({host})=>({host,state:'verified',ok:true}));
  const verification={
    subscribe:fn=>{fn([{host:'mesh.example',sourceName:'Mesh Manga'}]);return vi.fn();},
    begin:host=>begin({host}),
  };
  const view=renderV7Addons({registry:registry(),verification});d.body.append(view);await tick();
  expect(d.querySelector('[data-source-verification]')).toBeNull();
  const entry=view.querySelector('.v7-verify-entry');
  expect(entry.textContent).toContain('تحتاج تحقق');
  expect(begin).not.toHaveBeenCalled();
  entry.click();await tick();
  expect(begin).not.toHaveBeenCalled();
  const button=[...view.querySelectorAll('.v7-verification-item button')][0];
  button.click();await tick();
  expect(begin).toHaveBeenCalledOnce();
  expect(begin).toHaveBeenCalledWith({host:'mesh.example'});
  view.close();
});

it('offers verification on matching source details without confusing it with installed status',async()=>{
  const d=setup();
  const begin=vi.fn(async()=>({ok:true}));
  const verification={subscribe:fn=>{fn([{host:'mesh.example',sourceName:'Mesh Manga'}]);return()=>{};},begin};
  const api={list:async()=>({repos:[{url:'https://repo.example/index.json',name:'Mihon'}]}),
    extensions:async()=>[{name:'Mesh Manga',pkg:'test.pkg',domain:'mesh.example',installed:true}]};
  const view=renderV7Addons({registry:registry(),repositories:api,verification});d.body.append(view);await tick();
  browse(view);await tick();
  view.querySelector('.v7-row').click();await tick();
  expect(view.querySelector('.v7-dialog').textContent).toContain('لم تُفحص');
  const verify=[...view.querySelectorAll('.v7-dialog button')].find(x=>x.textContent.includes('تحقق من المصدر'));
  expect(verify).toBeTruthy();
  expect(begin).not.toHaveBeenCalled();
  verify.click();await tick();
  expect(begin).toHaveBeenCalledWith('mesh.example');
  view.close();
});

it('a package gets its real icon from its own repository, and only the initial when nothing loads',async()=>{
  const d=setup(),api={list:async()=>({repos:[{url:'https://repo.example/index.json',name:'Repo'}]}),
    extensions:async()=>[{name:'Missing Icon',pkg:'pkg.noicon'}]};
  const view=renderV7Addons({registry:registry(),repositories:api});d.body.append(view);await tick();
  browse(view);await tick();
  const row=[...view.querySelectorAll('.v7-row')].find(r=>r.textContent.includes('Missing Icon'));
  // أيقونة الحزمة في مستودعها (icon/<pkg>.png) تُطلب، وحتى تصل يظهر الحرف الأول لا رمز عام
  expect(row.querySelector('.v7-logo img').getAttribute('src')).toBe('https://repo.example/icon/pkg.noicon.png');
  expect(row.querySelector('.v7-fallback').textContent).toBe('M');
  expect(row.querySelector('.v7-fallback svg')).toBeNull();
  view.close();
});

it('offers three counted tabs with verification sources retained in installed and no nested back controls',async()=>{
  setup();const items=[{key:'verified',name:'Needs Verify',domain:'verify.example'},{key:'normal',name:'Normal'}];
  const verification={list:()=>[{host:'verify.example'},{host:'unknown.example'}],subscribe:()=>()=>{},begin:vi.fn()};
  const view=renderV7Addons({registry:registry(items),verification});await tick();
  expect([...view.querySelectorAll('.v7-tab')].map(x=>x.textContent)).toEqual(['الإضافات2','المثبتة2','تحتاج تحقق2']);
  expect(view.querySelector('.v7-mast')).toBeNull();expect(view.querySelector('.v7-back')).toBeNull();
  installedTab(view).click();expect(view.querySelectorAll('.v7-row')).toHaveLength(2);
  [...view.querySelectorAll('.v7-tab')].find(x=>x.textContent.includes('تحتاج تحقق')).click();
  expect(view.querySelector('.v7-body').textContent).toContain('Needs Verify');
  expect(view.querySelector('.v7-body').textContent).toContain('unknown.example');
  expect(verification.begin).not.toHaveBeenCalled();expect(view.back()).toBe(false);view.close();
});

it('gates challenged source opens until explicit verification without launching automatically',async()=>{
  setup();const open=vi.fn(),begin=vi.fn();
  const item={key:'verify',name:'Verify',domain:'verify.example',protocol:'stremio',capabilities:['catalog']};
  const view=renderV7Addons({registry:registry([item]),verification:{list:()=>[{host:'verify.example'}],begin},onOpenSource:open});await tick();installedTab(view).click();
  view.querySelector('.v7-row').click();expect(open).not.toHaveBeenCalled();expect(begin).not.toHaveBeenCalled();
  expect(view.querySelector('.v7-dialog').textContent).toContain('تحقق من المصدر');view.close();
});

it('renders functional repeated evidence and confirmed failures distinctly from unknown and transient errors',async()=>{
  setup();const now=Date.now();
  const health={state:'healthy',version:'1',cacheEpoch:'v1',functionalSuccessAt:now,functionalSuccessCount:2,samples:[10,11]};
  const base={version:'1',cacheEpoch:'v1',protocol:'stremio',capabilities:['catalog']};
  const items=[{...base,key:'stable',name:'Stable',health:{catalog:health}},
    {...base,key:'one',name:'One',health:{catalog:{...health,functionalSuccessCount:1,samples:[10]}}},
    {...base,key:'unknown',name:'Unknown'},
    {...base,key:'transient',name:'Transient',health:{catalog:{state:'failed',failures:1,reason:'timeout'}}},
    {...base,key:'gone',name:'Gone',health:{catalog:{state:'failed',failures:3,reason:'HTTP_410',scope:'source'}}}];
  const view=renderV7Addons({registry:registry(items)});await tick();installedTab(view).click();
  const states=[...view.querySelectorAll('.v7-status')];
  expect(states.map(x=>x.textContent)).toEqual(['مثبتة · مستقرة · كتالوج','مثبتة · تعمل · كتالوج','مثبتة · لم تُفحص','مثبتة · تحتاج انتباه','مثبتة · غير متاحة']);
  expect(states.map(x=>x.dataset.state)).toEqual(['stable','working','untested','attention','unavailable']);view.close();
});

it('shows actual diagnostic checklist including untested and unsupported without closing details',async()=>{
  setup();const onCheck=vi.fn(async()=>({checks:[{capability:'catalog',state:'passed',message:'Catalog response'},
    {capability:'streams',state:'untested',message:'No sample identity'},{capability:'subtitles',state:'unsupported',message:'Unsupported platform'},
    {capability:'meta',state:'failed',message:'Actual request failed'}],assessment:{level:'broken',detail:'Actual assessment detail'}}));
  const view=renderV7Addons({registry:registry([{key:'check',name:'Check'}]),onCheck});await tick();installedTab(view).click();view.querySelector('.v7-row').click();
  const action=[...view.querySelectorAll('.v7-dialog button')].find(x=>x.textContent==='فحص الإضافة');expect(action).toBeTruthy();action.click();await tick();
  expect(view.querySelector('.v7-layer').hidden).toBe(false);
  expect([...view.querySelectorAll('.v7-check')].map(x=>x.dataset.state)).toEqual(['passed','untested','unsupported','failed']);
  expect(view.querySelector('.v7-dialog').textContent).toContain('Actual assessment detail');
  expect(view.querySelector('.v7-dialog').textContent).toContain('No sample identity');
  expect(view.querySelector('.v7-dialog').textContent).toContain('غير معروف');view.close();
});

it.each([{changed:true},{changed:false},{error:'Update request failed'}])('shows real stage result %j inside details',async result=>{
  setup();const stage=async()=>{if(result.error)throw Error(result.error);return result;};
  const view=renderV7Addons({registry:{...registry([{key:'update',name:'Update'}]),stage}});await tick();installedTab(view).click();view.querySelector('.v7-row').click();
  [...view.querySelectorAll('.v7-dialog button')].find(x=>x.textContent==='فحص تحديث').click();await tick();
  expect(view.querySelector('.v7-layer').hidden).toBe(false);
  expect(view.querySelector('.v7-update-result').dataset.state).toBe(result.error?'error':result.changed?'update':'noUpdate');
  if(result.error)expect(view.querySelector('.v7-update-result').textContent).toContain(result.error);view.close();
});

it('restores repository/search/type and reports a snapshot without turning tab changes into back history',async()=>{
  setup();const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json'}]}),extensions:async()=>[{name:'Native Source',pkg:'native.pkg'}]};
  const view=renderV7Addons({registry:registry(),repositories:api,initialState:{tab:'repos',openedKey:'manga:https://repo.example/index.json',search:'NaTiVe',type:'مانجا',scrollTop:42,scrollY:99}});await tick();
  expect(view.querySelector('[data-addon-search]').value).toBe('NaTiVe');expect(view.querySelector('.v7-body').textContent).toContain('Native Source');
  expect(view.snapshot()).toMatchObject({tab:'repos',openedKey:'manga:https://repo.example/index.json',search:'NaTiVe',type:'مانجا'});
  expect(view.querySelector('.v7-body .v7-back')).toBeNull();view.back();installedTab(view).click();expect(view.back()).toBe(false);view.close();
});

it('does not infer repeated functional success from timing samples or require observing timestamps inside the manager',async()=>{
  setup();const now=Date.now();
  const h={state:'healthy',version:'1',cacheEpoch:'v1',functionalSuccessAt:now-100,samples:[20,30]};
  const item={key:'observed',name:'Observed',version:'1',cacheEpoch:'v1',protocol:'stremio',capabilities:['catalog','streams'],health:{catalog:h}};
  const view=renderV7Addons({registry:registry([item])});await tick();installedTab(view).click();
  expect(view.querySelector('.v7-status').dataset.state).toBe('working');
  h.functionalSuccessCount=2;view.reload();await tick();
  expect(view.querySelector('.v7-status').dataset.state).toBe('stable');
  view.querySelector('.v7-row').click();expect(view.querySelector('.v7-evidence-detail').textContent).toContain('روابط التشغيل');
  h.cacheEpoch='v2';item.cacheEpoch='v3';view.reload();await tick();
  expect(view.querySelector('.v7-status').dataset.state).toBe('untested');view.close();
});

it('keeps native configuration inside VANTARA and refreshes the manager after Install',async()=>{
  const d=setup(),changed=vi.fn();
  const configure=vi.fn(async()=>({url:'https://addon.example/configured/manifest.json'}));
  vi.stubGlobal('Capacitor',{isNativePlatform:()=>true,Plugins:{AddonEngine:{configure}}});
  const preview={manifest:{key:'configured',name:'Configured Addon'}};
  const install=vi.fn(async()=>preview),inspect=vi.fn(async()=>preview);
  const view=renderV7Addons({registry:{...registry([{key:'configured',name:'Configured Addon',configuration:{configurable:true}}]),configurationUrl:()=> 'https://addon.example/configure',inspect,install},onSourcesChanged:changed});
  d.body.append(view);await tick();installedTab(view).click();view.querySelector('.v7-row').click();view.querySelector('[data-configure]').click();await tick();
  expect(configure).toHaveBeenCalledWith({url:'https://addon.example/configure'});
  expect(inspect).toHaveBeenCalledWith('https://addon.example/configured/manifest.json');
  expect(install).toHaveBeenCalledWith(preview);expect(changed).toHaveBeenCalledOnce();view.close();
});

it('retains one verification subscription after reload and releases it on close',async()=>{
  setup();const listeners=new Set();
  const subscribe=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
  const view=renderV7Addons({registry:registry(),verification:{subscribe}});await tick();
  view.reload();await tick();view.close();expect(listeners.size).toBe(0);
});

it('checks installed native addons using the actual diagnostic result with Arabic capability names and omitted capabilities untested',async()=>{
  setup();const onCheck=vi.fn(async()=>({checks:[{capability:'home',state:'passed',message:'Native catalog responded'}]}));
  const api={list:async()=>({repos:[{name:'Native Repo',url:'https://repo.example/index.json'}]}),extensions:async()=>[{name:'Native Check',pkg:'native.check',installed:true,capabilities:['home','search']}]};
  const view=renderV7Addons({registry:registry(),repositories:api,onCheck});await tick();browse(view);view.querySelector('.v7-row').click();
  const check=[...view.querySelectorAll('.v7-dialog button')].find(x=>x.textContent==='فحص الإضافة');expect(check).toBeTruthy();check.click();await tick();
  expect(onCheck).toHaveBeenCalledWith(expect.objectContaining({pkg:'native.check'}),expect.objectContaining({signal:expect.any(AbortSignal)}));
  expect([...view.querySelectorAll('.v7-check')].map(x=>x.dataset.state)).toEqual(['passed','untested']);
  expect(view.querySelector('.v7-checks').textContent).toContain('آخر التحديثات');expect(view.querySelector('.v7-checks').textContent).toContain('بحث');view.close();
});

it('aborts the actual diagnostic when details are dismissed and ignores late results',async()=>{
  setup();const pending=deferred();let signal;
  const view=renderV7Addons({registry:registry([{key:'abort',name:'Abort'}]),onCheck:(_a,options)=>{signal=options.signal;return pending.promise;}});await tick();installedTab(view).click();view.querySelector('.v7-row').click();
  [...view.querySelectorAll('.v7-dialog button')].find(x=>x.textContent==='فحص الإضافة').click();
  expect(view.back()).toBe(true);expect(signal.aborted).toBe(true);expect(view.querySelector('.v7-layer').hidden).toBe(true);
  pending.resolve({checks:[{capability:'catalog',state:'passed',message:'Late result'}]});await tick();
  expect(view.textContent).not.toContain('Late result');expect(view.querySelector('.v7-diagnostic').textContent).toBe('');view.close();
});

it('never routes a native package to a different addon sharing its display name',async()=>{
  setup();const open=vi.fn();
  const api={list:async()=>({repos:[{name:'Repo',url:'https://repo.example/index.json'}]}),extensions:async()=>[{name:'Same Name',pkg:'native.actual',installed:true}]};
  const view=renderV7Addons({registry:registry([{key:'remote.unrelated',name:'Same Name',protocol:'stremio',capabilities:['catalog']}]),repositories:api,onOpenSource:open});await tick();browse(view);view.querySelector('.v7-row').click();
  [...view.querySelectorAll('.v7-dialog button')].find(x=>x.textContent==='فتح في VANTARA').click();
  expect(open).not.toHaveBeenCalled();expect(view.querySelector('.v7-diagnostic').textContent).toContain('المحرك الأصلي');view.close();
});


it('shows direct manifest additions and sites on the root tab with accurate counts, kinds and search',async()=>{
  setup();const items=[{key:'direct',name:'Direct Manifest',contentTypes:['movie']},{key:'builtin',name:'Core',bundled:true}];
  const view=renderV7Addons({registry:registry(items),sites:{list:async()=>[{id:'site',label:'Saved Site',domain:'reader.example'}]}});await tick();
  expect(view.querySelector('.v7-tab').textContent).toBe('الإضافات2');
  expect(view.querySelector('.v7-body').textContent).toContain('Direct Manifest');expect(view.querySelector('.v7-body').textContent).toContain('Saved Site');
  expect(view.querySelector('.v7-body').textContent).not.toContain('Core');expect(view.querySelector('.v7-filter-wrap').hidden).toBe(false);
  view.querySelector('.v7-filter').click();[...view.querySelectorAll('.v7-menu button')].find(x=>x.textContent==='سينما').click();
  expect(view.querySelectorAll('.v7-row')).toHaveLength(1);expect(view.querySelector('.v7-body').textContent).toContain('Direct Manifest');
  const search=view.querySelector('[data-addon-search]');search.value='missing';search.oninput();expect(view.querySelectorAll('.v7-row')).toHaveLength(0);view.close();
});

it.each(['remote','native'])('renders one challenged %s source card with Verify instead of Open',async mode=>{
  setup();const begin=vi.fn(async()=>({ok:true})),open=vi.fn();
  const item={name:'Challenged',key:'challenge',pkg:'native.challenge',installed:true,domain:'verify.example',protocol:'stremio',capabilities:['catalog']};
  const api={list:async()=>({repos:[{name:'Repo',url:'https://repo.example/index.json'}]}),extensions:async()=>[item]};
  const view=renderV7Addons({registry:registry(mode==='remote'?[item]:[]),repositories:mode==='native'?api:null,verification:{list:()=>[{host:'verify.example'}],begin},onOpenSource:open,onOpenNativeSource:open});await tick();
  [...view.querySelectorAll('.v7-tab')].find(x=>x.textContent.includes('تحتاج تحقق')).click();
  expect(view.querySelectorAll('.v7-row')).toHaveLength(1);expect(view.querySelectorAll('.v7-verification-item')).toHaveLength(0);
  const buttons=[...view.querySelectorAll('.v7-row button')];expect(buttons.some(x=>x.textContent.includes('فتح'))).toBe(false);
  const verify=buttons.find(x=>x.textContent==='تحقق');expect(verify).toBeTruthy();expect(begin).not.toHaveBeenCalled();verify.click();await tick();
  expect(begin).toHaveBeenCalledWith('verify.example');expect(open).not.toHaveBeenCalled();view.close();
});


it('uses only the actual shell heading and keeps the manager add action',async()=>{
 const d=setup();d.body.innerHTML='<div class="v35">'+SHELL_HTML+'</div>';d.querySelector('#utilityTitle').textContent='الإضافات';
 const view=renderV7Addons({registry:registry()});d.querySelector('#utilityBody').append(view);await tick();
 expect([...d.querySelectorAll('#utility h1,#utility h2')].filter(x=>x.textContent==='الإضافات').length).toBe(1);
 expect(view.querySelector('h2')).toBeNull();expect(view.querySelector('.v7-plus').textContent).toBe('أضف');view.close();
});

it('keeps unknown and unsupported sources neutral while actual errors, configuration and verification need attention',async()=>{
 setup();const items=[{key:'unknown',name:'Unknown'},{key:'unsupported',name:'Unsupported',assessment:{level:'unsupported',detail:'Unavailable platform'}},
 {key:'disabled',name:'Disabled',enabled:false},{key:'config',name:'Config',configuration:{required:true,configured:false}},
 {key:'error',name:'Error',loadError:'Actual runtime error'},{key:'verify',name:'Verify',domain:'verify.example'}];
 const view=renderV7Addons({registry:registry(items),verification:{list:()=>[{host:'verify.example'}]}});await tick();installedTab(view).click();
 expect([...view.querySelectorAll('.v7-status')].map(x=>x.dataset.state)).toEqual(['untested','untested','attention','attention','attention','attention']);view.close();
});

it('uses persisted actual bundled browsing evidence without claiming untested playback functions work',async()=>{
 setup();const memory=new Map();const storage={getItem:key=>memory.get(key)||null,setItem:(key,value)=>memory.set(key,value)};
 const pulse=createSourcePulse({storage});const identity={version:'1',cacheEpoch:'core:1',capability:'home'};
 await pulse.measure('core|actual',async()=>({items:[{url:'/work',title:'Work'}]}),identity);
 await pulse.measure('core|actual',async()=>({items:[{url:'/work',title:'Work'}]}),identity);
 const restored=createSourcePulse({storage});const addon={key:'core|actual',name:'Actual',bundled:true,version:'1',capabilities:['home','search','streams']};
 const view=renderV7Addons({registry:registry([addon]),pulse:restored});await tick();installedTab(view).click();
 expect(view.querySelector('.v7-status').textContent).toBe('مثبتة · مستقرة · آخر التحديثات');
 view.querySelector('.v7-row').click();expect(view.querySelector('.v7-evidence-detail').textContent).toContain('روابط التشغيل');
 restored.record('core|actual','failed',{error:'Actual timeout',...identity});expect(view.querySelector('.v7-status').dataset.state).toBe('attention');
 view.close();restored.record('core|actual','ok',{items:1,...identity});expect(view.querySelector('.v7-layer').hidden).toBe(true);
});

it('maps installed native package status through actual package identity rather than display name',async()=>{
 setup();const pulse=createSourcePulse({storage:null});const identity={version:'1',cacheEpoch:'core:1',capability:'catalog'};
 pulse.record('core|real','ok',{items:2,...identity});pulse.record('core|real','ok',{items:2,...identity});
 const records=[{key:'core|real',name:'Real source',pkg:'native.actual',bundled:true,version:'1',capabilities:['home']},{key:'core|wrong',name:'Native package',pkg:'different',bundled:true,version:'1'}];
 const api={list:async()=>({repos:[],installed:[{name:'Native package',pkg:'native.actual',version:'1'}]}),extensions:async()=>[]};
 const view=renderV7Addons({registry:registry(records),repositories:api,pulse});await tick();installedTab(view).click();
 const row=[...view.querySelectorAll('.v7-row')].find(x=>x.querySelector('.v7-native-actions')&&x.querySelector('.v7-name').textContent==='Native package');expect(row.querySelector('.v7-status').textContent).toBe('مثبتة · مستقرة · كتالوج');view.close();
});

it('shows the recorded verification failure only inside source management',async()=>{
 const d=setup();const message='توقفت صفحة التحقق. يمكنك إعادة المحاولة بنفسك.';
 const verification={list:()=>[{host:'mesh.example',message}],subscribe:()=>()=>{},begin:vi.fn()};
 const view=renderV7Addons({registry:registry(),verification});d.body.append(view);await tick();
 expect(view.querySelector('.v7-verification-item')).toBeNull();
 view.querySelector('.v7-verify-entry').click();await tick();
 expect(view.querySelector('.v7-verification-item').textContent).toContain(message);
 expect(verification.begin).not.toHaveBeenCalled();view.close();
});

it('keeps an installed Aniyomi Cinema extension in Cinema when updating from its repository',async()=>{
 const d=setup(),install=vi.fn(async()=>{});
 const url='https://repo.example/cinema',pkg='eu.kanade.tachiyomi.animeextension.ar.cinemafixture';
 const api={list:async()=>({repos:[{url,name:'Saved Cinema Repo'}],installed:[{pkg,name:'Cinema Fixture',version:'1.0',content:'cinema',repo:url}]}),
   extensions:async()=>[{pkg,name:'Cinema Fixture',version:'2.0',installed:'1.0',update:true,anime:true}],install};
 const view=renderV7Addons({registry:registry(),animeRepositories:api});d.body.append(view);await tick();
 installedTab(view).click();view.querySelector('.v7-row').click();await tick();
 const update=[...view.querySelectorAll('.v7-dialog button')].find(b=>b.textContent==='تحديث');
 expect(update).toBeTruthy();update.click();await tick();
 expect(install).toHaveBeenCalledWith(url,pkg,'cinema');view.close();
});

it.each(['stremio://addon.example/configured/manifest.json','https://addon.example/configured/manifest.json/','https://addon.example/configured'])('keeps the Stable manual manifest import path for %s',async input=>{
 const d=setup(),preview={manifest:{key:'configured',name:'Configured Manifest'}},inspect=vi.fn(async()=>preview),install=vi.fn(async()=>{});
 const sites={list:async()=>[],add:vi.fn(async()=>({label:'Wrong website route'}))};
 const view=renderV7Addons({registry:{...registry(),inspect,install},sites});d.body.append(view);await tick();
 view.querySelector('.v7-plus').click();const field=view.querySelector('.v7-add-input');field.value=input;
 let add=[...view.querySelectorAll('.v7-dialog button')].find(b=>b.textContent==='أضف');add.click();await tick();
 if(add.textContent==='أثق به، أضفه'){add.click();await tick();}
 expect(inspect).toHaveBeenCalledOnce();expect(sites.add).not.toHaveBeenCalled();
 expect(view.querySelector('.v7-dialog').textContent).toContain('Configured Manifest');
 const confirm=[...view.querySelectorAll('.v7-dialog button')].find(b=>b.textContent==='تأكيد التثبيت');expect(confirm).toBeTruthy();confirm.click();await tick();
 expect(install).toHaveBeenCalledWith(preview);view.close();
});

it('removes a saved native repository only after explicitly warning about its installed extensions',async()=>{
 const d=setup();let saved=true;
 const remove=vi.fn(async()=>{saved=false;});const url='https://repo.example/saved';
 const api={list:async()=>({repos:saved?[{url,name:'Saved Repo'}]:[]}),extensions:async()=>[],remove};
 const view=renderV7Addons({registry:registry(),repositories:api});d.body.append(view);await tick();
 const action=view.querySelector('[data-remove-repo]');expect(action).toBeTruthy();action.click();await tick();
 expect(view.querySelector('.v7-dialog').textContent).toContain('إضافاته المثبتة');expect(remove).not.toHaveBeenCalled();
 [...view.querySelectorAll('.v7-dialog button')].find(b=>b.textContent==='رجوع').click();expect(remove).not.toHaveBeenCalled();
 view.querySelector('[data-remove-repo]').click();[...view.querySelectorAll('.v7-dialog button')].find(b=>b.textContent==='إزالة').click();await tick();
 expect(remove).toHaveBeenCalledOnce();expect(remove).toHaveBeenCalledWith(url);
 expect(view.querySelector('.v7-body').textContent).not.toContain('Saved Repo');view.close();
});

it.each([
 'https://github.com/keiyoushi/extensions/raw/repo/index.pb',
 'https://github.com/yuzono/manga-repo/raw/repo/index.pb',
])('routes the owner manga index %s to the repository engine instead of a manga website',async url=>{
 const d=setup();let registered=false;
 const api={list:async()=>({repos:registered?[{url,name:'External manga repo'}]:[]}),extensions:async()=>[],
  add:vi.fn(async()=>{registered=true;return {repo:{name:'External manga repo'}};})};
 const sites={list:async()=>[],add:vi.fn()};
 const view=renderV7Addons({registry:registry(),repositories:api,sites});d.body.append(view);await tick();
 view.querySelector('.v7-plus').click();view.querySelector('.v7-add-input').value=url;
 const add=[...view.querySelectorAll('.v7-dialog button')].find(b=>b.textContent==='أضف');
 add.click();await tick();add.click();await tick();
 expect(api.add).toHaveBeenCalledWith(url);expect(sites.add).not.toHaveBeenCalled();
 expect(view.querySelector('.v7-body').textContent).toContain('External manga repo');view.close();
});

it('keeps repository-removal errors in the confirmation and preserves the saved repository',async()=>{
 const d=setup(),remove=vi.fn(async()=>{throw Error('تعذرت إزالة المستودع');});
 const api={list:async()=>({repos:[{url:'https://repo.example/saved',name:'Saved Repo'}]}),extensions:async()=>[],remove};
 const view=renderV7Addons({registry:registry(),repositories:api});d.body.append(view);await tick();
 view.querySelector('[data-remove-repo]').click();const confirm=[...view.querySelectorAll('.v7-dialog button')].find(b=>b.textContent==='إزالة');confirm.click();await tick();
 expect(view.querySelector('.v7-dialog').textContent).toContain('تعذرت إزالة المستودع');expect(confirm.disabled).toBe(false);
 expect(view.querySelector('.v7-body').textContent).toContain('Saved Repo');view.close();
});

it('names the failed source and clears its message on another tab', async()=>{
  setup();
  const api={list:async()=>({repos:[{name:'Saved Repo',url:'https://repo.example/index.json'}]}),extensions:async()=>[{name:'Manga Starz',pkg:'starz.pkg'}],
    install:async()=>{throw Object.assign(Error('الموقع رفض الطلب (403)'),{code:'SITE_HTTP_403'});}};
  const view=renderV7Addons({registry:registry(),repositories:api});await tick();browse(view);await tick();
  view.querySelector('.v7-flip').click();await tick();
  expect(view.querySelector('.v7-diagnostic').textContent).toBe('Manga Starz: الموقع رفض الطلب (403)');
  expect(view.querySelector('.v7-flip.installed')).toBeNull();
  installedTab(view).click();
  expect(view.querySelector('.v7-diagnostic').textContent).toBe('');
  view.close();
});

it('a separated former built-in is one ordinary extension with delete, never a second “bundled” row',async()=>{
 const d=setup(),pkg='eu.kanade.tachiyomi.extension.ar.azora';
 const core={key:`core|${pkg}`,sourceId:pkg,pkg,name:'Azora',bundled:true,contentTypes:['manga'],capabilities:['home']};
 const uninstall=vi.fn(async()=>{});
 const ready={list:async()=>({repos:[{url:'vantara:ready-sources',name:'مصادر جاهزة'}],installed:[{pkg,name:'Azora',installed:'1.6.74',formerlyBundled:true,repo:'vantara:ready-sources'}]}),extensions:async()=>[{pkg,name:'Azora',installed:'1.6.74',formerlyBundled:true}],uninstall};
 const view=renderV7Addons({registry:registry([core]),readySources:ready});d.body.append(view);await tick();installedTab(view).click();await tick();
 const rows=[...view.querySelectorAll('.v7-body .v7-row')];
 expect(rows).toHaveLength(1);
 expect(rows[0].querySelector('.v7-trash')).not.toBeNull();
 view.close();
});

it('confirms native installation from durable metadata and repaints only that row including its APK icon',async()=>{
 const d=setup(),job=deferred(),url='https://durable.example/index.json',png='data:image/png;base64,iVBORw0KGgo=';let installed=[];
 const api={list:async()=>({repos:[{url,name:'Durable Repo'}],installed}),extensions:async()=>[{pkg:'durable.pkg',name:'Manhatok'},{pkg:'other.pkg',name:'Manha Other'}],install:async()=>{await job.promise;installed=[{pkg:'durable.pkg',name:'Manhatok',version:'1.0',repo:url,iconUrl:png}];}};
 const changed=vi.fn(),open=vi.fn(),view=renderV7Addons({registry:registry(),repositories:api,onSourcesChanged:changed,onOpenNativeSource:open});d.body.append(view);await tick();browse(view);await tick();
 const search=view.querySelector('[data-addon-search]');search.value='Manha';search.oninput();view.scrollTop=180;
 const row=view.querySelector('.v7-row'),other=view.querySelectorAll('.v7-row')[1],flip=row.querySelector('.v7-flip');flip.focus();flip.click();await tick();
 expect(flip.classList.contains('installed')).toBe(false);expect(other.querySelector('.v7-flip').disabled).toBe(false);
 job.resolve();await tick();
 expect(view.querySelector('.v7-row')).toBe(row);expect(view.querySelectorAll('.v7-row')[1]).toBe(other);expect(search.value).toBe('Manha');expect(view.scrollTop).toBe(180);
 expect(row.querySelector('.v7-flip')).toBe(flip);expect(flip.classList.contains('installed')).toBe(true);expect(row.querySelector('img').src).toBe(png);
 expect(installedTab(view).querySelector('.v7-count').textContent).toBe('1');expect(open).not.toHaveBeenCalled();
 await new Promise(resolve=>setTimeout(resolve,420));expect(changed).toHaveBeenCalledWith(expect.objectContaining({preserveAddonsView:true,reason:'native-install',pkg:'durable.pkg'}));view.close();
});

it('does not label a resolved but unconfirmed native install as installed',async()=>{
 const d=setup(),url='https://unconfirmed.example/index.json';
 const api={list:async()=>({repos:[{url,name:'Unconfirmed Repo'}],installed:[]}),extensions:async()=>[{pkg:'unconfirmed.pkg',name:'Unconfirmed'}],install:async()=>({ok:true})};
 const view=renderV7Addons({registry:registry(),repositories:api});d.body.append(view);await tick();browse(view);await tick();view.querySelector('.v7-flip').click();await tick();
 expect(view.querySelector('.v7-flip').classList.contains('installed')).toBe(false);expect(installedTab(view).querySelector('.v7-count').textContent).toBe('0');expect(view.querySelector('.v7-diagnostic').textContent).not.toBe('');view.close();
});

it('deduplicates an in-flight package install across search redraws while other packages stay interactive',async()=>{
 const d=setup(),job=deferred(),url='https://dedup.example/index.json';let installed=[];
 const api={list:async()=>({repos:[{url,name:'Dedup Repo'}],installed}),extensions:async()=>[{pkg:'dedup.pkg',name:'Dedup One'},{pkg:'other.pkg',name:'Dedup Two'}],install:vi.fn(async()=>{await job.promise;installed=[{pkg:'dedup.pkg',name:'Dedup One',repo:url,version:'1'}];})};
 const view=renderV7Addons({registry:registry(),repositories:api});d.body.append(view);await tick();browse(view);await tick();view.querySelector('.v7-flip').click();
 const search=view.querySelector('[data-addon-search]');search.value='Dedup';search.oninput();view.querySelector('.v7-flip').click();await tick();
 expect(api.install).toHaveBeenCalledOnce();expect(view.querySelectorAll('.v7-flip')[1].disabled).toBe(false);job.resolve();await tick();expect(view.querySelector('.v7-flip').classList.contains('installed')).toBe(true);expect(installedTab(view).querySelector('.v7-count').textContent).toBe('1');view.close();
});

it('keeps packages from different native families distinct even when their package labels match',async()=>{
 setup();const record={pkg:'same.pkg',name:'Same Package',version:'1'};
 const manga={list:async()=>({repos:[],installed:[record]}),extensions:async()=>[]},cloudstream={list:async()=>({repos:[],installed:[{...record,protocol:'cloudstream'}]}),extensions:async()=>[]};
 const view=renderV7Addons({registry:registry(),repositories:manga,cloudstreamRepositories:cloudstream});await tick();installedTab(view).click();expect(installedTab(view).querySelector('.v7-count').textContent).toBe('2');expect(view.querySelectorAll('.v7-body .v7-row')).toHaveLength(2);view.close();
});

it('does not expose cached installed packages to another store instance while discovery is pending',async()=>{
 setup();const url='https://profile-cache.example/index.json',list=deferred();
 const first=renderV7Addons({registry:registry(),repositories:{list:async()=>({repos:[{url,name:'Profile Repo'}]}),extensions:async()=>[{pkg:'private.pkg',name:'Private installed package',installed:true}]}});await tick();first.close();
 const second=renderV7Addons({registry:registry(),repositories:{list:()=>list.promise,extensions:async()=>[]}});installedTab(second).click();expect(second.querySelector('.v7-body').textContent).not.toContain('Private installed package');list.resolve({repos:[],installed:[]});await tick();second.close();
});

it('matches installed packageName metadata and keeps the repository icon when local icon metadata is unsafe',async()=>{
 setup();const url='https://identity.example/index.json';
 const api={list:async()=>({repos:[{url,name:'Identity Repo'}],installed:[{packageName:'identity.pkg',name:'Identity',version:'1',iconUrl:'javascript:unsafe'}]}),extensions:async()=>[{pkg:'identity.pkg',name:'Identity',iconUrl:'https://identity.example/real.png'}]};
 const view=renderV7Addons({registry:registry(),repositories:api});await tick();browse(view);await tick();expect(view.querySelector('.v7-flip.installed')).toBeTruthy();expect(view.querySelector('.v7-row img').src).toBe('https://identity.example/real.png');view.close();
});

it('keeps an open repository row when unrelated discovery and source pulse finish during installation',async()=>{
 const d=setup(),index=deferred(),job=deferred(),url='https://background.example/one.json';let installed=[],changed;
 const api={list:async()=>({repos:[{url,name:'One'},{url:'https://background.example/two.json',name:'Two'}],installed}),extensions:async requested=>requested===url?[{pkg:'background.pkg',name:'Background Source'}]:index.promise,install:async()=>{await job.promise;installed=[{pkg:'background.pkg',name:'Background Source',version:'1'}];}};
 const view=renderV7Addons({registry:registry(),repositories:api,pulse:{onChange:fn=>{changed=fn;return ()=>{};}}});d.body.append(view);await tick();browse(view);await tick();const row=view.querySelector('.v7-row');view.scrollTop=240;row.querySelector('.v7-flip').click();
 index.resolve([]);await tick();expect(view.scrollTop).toBe(240);expect(view.querySelector('.v7-row')).toBe(row);changed();expect(view.querySelector('.v7-row')).toBe(row);job.resolve();await tick();expect(view.querySelector('.v7-row')).toBe(row);expect(row.querySelector('.v7-flip.installed')).toBeTruthy();view.close();
});

it('cancels removed logo callbacks so a late failed image cannot keep fetching fallbacks',async()=>{
 const d=setup(),url='https://abort-icon.example/index.json';
 const api={list:async()=>({repos:[{url,name:'Logo Repo'}],installed:[]}),extensions:async()=>[{pkg:'abort.icon',name:'Abort Icon',iconUrl:'https://abort-icon.example/icon.png'}]};
 const view=renderV7Addons({registry:registry(),repositories:api});d.body.append(view);await tick();browse(view);await tick();const oldLogo=view.querySelector('.v7-row .v7-logo'),oldImage=oldLogo.querySelector('img'),lateError=oldImage.onerror;
 const search=view.querySelector('[data-addon-search]');search.value='does not match';search.oninput();lateError();expect(oldLogo.querySelectorAll('img')).toHaveLength(1);expect(oldImage.onerror).toBeNull();view.close();
});

it('tries a package icon from a protobuf repository before the repository branding',async()=>{
 setup();const url='https://pb-icons.example/repo/index.pb';
 const api={list:async()=>({repos:[{url,name:'PB Repo',iconUrl:'https://pb-icons.example/repo-logo.png'}],installed:[]}),extensions:async()=>[{pkg:'pb.icon',name:'PB Icon'}]};
 const view=renderV7Addons({registry:registry(),repositories:api});await tick();browse(view);await tick();expect(view.querySelector('.v7-row img').src).toBe('https://pb-icons.example/repo/icon/pb.icon.png');view.close();
});

it('counts a native multisource APK once when canonical records only carry source IDs',async()=>{
 setup();const pkg='org.native.multisource';
 const core=[{key:`core|${pkg}#1`,sourceId:`${pkg}#1`,name:'First provider',bundled:true,contentTypes:['manga']},{key:`core|${pkg}#2`,sourceId:`${pkg}#2`,name:'Second provider',bundled:true,contentTypes:['manga']}];
 const api={list:async()=>({repos:[],installed:[{sourceId:`${pkg}#1`,sourceIds:[`${pkg}#1`,`${pkg}#2`],name:'Multi Package',version:'1'}]}),extensions:async()=>[]};
 const view=renderV7Addons({registry:registry(core),repositories:api});await tick();installedTab(view).click();expect(installedTab(view).querySelector('.v7-count').textContent).toBe('1');expect(view.querySelectorAll('.v7-body .v7-row')).toHaveLength(1);view.close();
});

it('finishes initial empty discovery without leaving the repository loader visible',async()=>{
 setup();const view=renderV7Addons({registry:registry(),repositories:{list:async()=>({repos:[],installed:[]}),extensions:async()=>[]}});await tick();expect(view.querySelector('.v7-body').textContent).toContain('ابدأ بإضافة مصدر لك');expect(view.querySelector('.v7-body').textContent).not.toContain('جارٍ تحميل');view.close();
});

it('restores a pending selected package in place without counting its missing APK as installed',async()=>{
 const d=setup(),url='vantara:ready-sources',pkg='org.pending.restore';let installed=[];
 const pending={pkg,name:'Pending Source',selected:true,pendingRestore:true,installed:null,repo:url};
 const api={list:async()=>({repos:[{url,name:'Ready Choices'}],installed,pending:installed.length?[]:[pending]}),extensions:async()=>[pending],install:async()=>{installed=[{pkg,name:'Pending Source',version:'1',repo:url}];},uninstall:vi.fn()};
 const view=renderV7Addons({registry:registry(),readySources:api});d.body.append(view);await tick();browse(view);await tick();const row=view.querySelector('.v7-row');
 expect(installedTab(view).querySelector('.v7-count').textContent).toBe('0');expect(row.querySelector('.v7-front').textContent).toBe('استعادة');expect(row.querySelector('.v7-trash-holder').classList.contains('visible')).toBe(true);expect(row.textContent).toContain('بانتظار الاستعادة');
 row.querySelector('.v7-flip').click();await tick();expect(view.querySelector('.v7-row')).toBe(row);expect(row.querySelector('.v7-flip.installed')).toBeTruthy();expect(row.textContent).not.toContain('بانتظار الاستعادة');expect(installedTab(view).querySelector('.v7-count').textContent).toBe('1');view.close();
});

it('keeps an offline pending restore choice reviewable and lets its owner explicitly remove the choice',async()=>{
 const d=setup(),url='vantara:ready-sources',pkg='org.pending.offline';let selected=true;
 const api={list:async()=>({repos:[{url,name:'Ready Choices'}],installed:[],pending:selected?[{pkg,name:'Offline Choice',selected:true,pendingRestore:true,installed:null,repo:url}]:[]}),extensions:async()=>{throw Error('offline index');},install:vi.fn(),uninstall:vi.fn(async()=>{selected=false;})};
 const view=renderV7Addons({registry:registry(),readySources:api});d.body.append(view);await tick();browse(view);await tick();const row=view.querySelector('.v7-row');expect(row).toBeTruthy();expect(row.querySelector('.v7-front').textContent).toBe('استعادة');expect(installedTab(view).querySelector('.v7-count').textContent).toBe('0');
 row.querySelector('.v7-trash').click();expect(view.querySelector('.v7-dialog').textContent).toContain('اختيار');expect(api.uninstall).not.toHaveBeenCalled();view.querySelector('.v7-confirm-actions .danger').click();await tick();expect(api.uninstall).toHaveBeenCalledWith(pkg);expect(api.install).not.toHaveBeenCalled();expect(view.querySelector('.v7-body').textContent).not.toContain('Offline Choice');view.close();
});


it('counts native cinema packages once when their canonical movie/series source appears after reload', async () => {
  const document = setup();
  const manga = { pkg: 'eu.kanade.tachiyomi.extension.ar.manhatok', name: 'Manhatok', version: '1' };
  const anime = { pkg: 'eu.kanade.tachiyomi.animeextension.ar.asia2tv', name: 'asia2tv', version: '1', content: 'cinema' };
  const cloud = { pkg: 'cs3_witcher', name: 'AnimeWitcher', version: 1, installed: true, protocol: 'cloudstream' };
  const items = [
    { key: 'core|manga', sourceId: manga.pkg+'#1', pkg: manga.pkg, name: manga.name, bundled: true, user: true, contentTypes: ['manga'] },
    { key: 'core|cloud', sourceId: 'addon|cs3|cs3_witcher|provider|ulocal', pkg: cloud.pkg, name: cloud.name, bundled: true, user: true, contentTypes: ['anime'] },
  ];
  const api = record => ({ list: async () => ({ repos: [], installed: [record] }), extensions: async () => [] });
  const view = renderV7Addons({ registry: registry(items), repositories: api(manga), animeRepositories: api(anime), cloudstreamRepositories: api(cloud) });
  document.body.append(view); await tick();
  expect(installedTab(view).querySelector('.v7-count').textContent).toBe('3');
  items.push({ key: 'core|user-asia', sourceId: 'user-'+anime.pkg, pkg: anime.pkg, name: 'Asia2TV', bundled: true, user: true, contentTypes: ['movie', 'series'] });
  installedTab(view).click();
  expect(installedTab(view).querySelector('.v7-count').textContent).toBe('3');
  expect(view.querySelectorAll('.v7-body .v7-row')).toHaveLength(3);
  expect([...view.querySelectorAll('.v7-name')].map(node => node.textContent)).toEqual(expect.arrayContaining(['Manhatok', 'asia2tv', 'AnimeWitcher']));
  view.close();
});

it('keeps a canonical CloudStream source visible when only the independent Aniyomi store is available', async () => {
  const document = setup(), sourceId = 'addon|cs3|cs3_actual|provider|ulocal';
  const canonical = { key: 'core|'+sourceId, sourceId, pkg: 'cs3_actual', name: 'Actual CloudStream source', bundled: true, user: true, contentTypes: ['anime'] };
  const animeRepositories = { list: async () => ({ repos: [], installed: [] }), extensions: async () => [] };
  const view = renderV7Addons({ registry: registry([canonical]), animeRepositories });
  document.body.append(view); await tick(); installedTab(view).click();
  expect(installedTab(view).querySelector('.v7-count').textContent).toBe('1');
  expect(view.querySelector('.v7-name')?.textContent).toBe('Actual CloudStream source');
  view.close();
});

beforeEach(() => { vi.spyOn(diagnosticsUi, 'visible').mockReturnValue(true); });

it('omits diagnostic tools while retaining installed addon actions when the shared gate is off', async () => {
  setup(); vi.spyOn(diagnosticsUi, 'visible').mockReturnValue(false);
  const onCheck = vi.fn();
  const view = renderV7Addons({ registry: registry([{ key: 'hidden-check', name: 'Check' }]), onCheck });
  await tick(); installedTab(view).click(); view.querySelector('.v7-row').click();
  expect([...view.querySelectorAll('button')].some(b => b.textContent === 'فحص الإضافة')).toBe(false);
  expect(view.querySelector('.v7-checks')).toBeNull();
  expect(onCheck).not.toHaveBeenCalled(); view.close();
});

// #323 U-35: صفوف مستودع CloudStream تحمل tvTypes؛ التثبيت السريع يضع كل إضافة في قسمها
it('quick install of a CloudStream repository row follows its declared tvTypes (movies go to cinema)', async()=>{
  setup();const install=vi.fn(async()=>{});
  const api={list:async()=>({repos:[{name:'Arabic Repo',url:'https://repo.example/repo.json'}],installed:[]}),
    extensions:async()=>[{name:'Aflaam',pkg:'cs3_aflaam',tvTypes:['Movie','TvSeries']},{name:'Anime4up',pkg:'cs3_anime4up',tvTypes:['Anime','AnimeMovie','OVA']}],install};
  const view=renderV7Addons({registry:registry(),cloudstreamRepositories:api});await tick();browse(view);await tick();
  const rows=[...view.querySelectorAll('.v7-row')];
  const row=name=>rows.find(r=>r.querySelector('.v7-name')?.textContent===name);
  expect(row('Aflaam').querySelector('.v7-meta').textContent).toContain('سينما');
  expect(row('Anime4up').querySelector('.v7-meta').textContent).toContain('أنمي');
  row('Aflaam').querySelector('.v7-flip').click();await tick();
  row('Anime4up').querySelector('.v7-flip').click();await tick();
  expect(install).toHaveBeenCalledWith('https://repo.example/repo.json','cs3_aflaam','cinema');
  expect(install).toHaveBeenCalledWith('https://repo.example/repo.json','cs3_anime4up','anime');
  view.close();
});

// #323 U-35 (حالة حدّية): موقع أفلام عام يعلن Anime بين أنواعه (Mycima/Egydead) ليس إضافة أنمي
it('a mixed general site that also lists Anime installs to cinema; a mostly-anime site stays anime', async()=>{
  setup();const install=vi.fn(async()=>{});
  const api={list:async()=>({repos:[{name:'Arabic Repo',url:'https://repo.example/repo.json'}],installed:[]}),
    extensions:async()=>[{name:'Mycima',pkg:'cs3_mycima',tvTypes:['Movie','TvSeries','Anime','AsianDrama']},{name:'AnimeSite',pkg:'cs3_animesite',tvTypes:['Anime','AnimeMovie','OVA','Movie']}],install};
  const view=renderV7Addons({registry:registry(),cloudstreamRepositories:api});await tick();browse(view);await tick();
  const rows=[...view.querySelectorAll('.v7-row')];
  const row=name=>rows.find(r=>r.querySelector('.v7-name')?.textContent===name);
  row('Mycima').querySelector('.v7-flip').click();await tick();
  row('AnimeSite').querySelector('.v7-flip').click();await tick();
  expect(install).toHaveBeenCalledWith('https://repo.example/repo.json','cs3_mycima','cinema');
  expect(install).toHaveBeenCalledWith('https://repo.example/repo.json','cs3_animesite','anime');
  view.close();
});

it('الويب: مصدر مانجا مدمج سابقًا يُحذف من الصف (اختيار في الحساب كما في الـAPK)، وغيره المدمج يبقى بلا حذف',async()=>{
 const d=setup(),pkg='eu.kanade.tachiyomi.extension.ar.lonertranslations';
 const former={key:`core|${pkg}`,sourceId:pkg,name:'Loner Translations',bundled:true,contentTypes:['manga'],capabilities:['home']};
 const official={key:'core|akwam',sourceId:'akwam',name:'Akwam',bundled:true,contentTypes:['movie','series'],capabilities:['home']};
 const view=renderV7Addons({registry:{runtimeName:'pwa',list:()=>[former,official]}});d.body.append(view);await tick();installedTab(view).click();await tick();
 const rows=[...view.querySelectorAll('.v7-body .v7-row')];
 const row=rows.find(r=>r.textContent.includes('Loner Translations')),other=rows.find(r=>r.textContent.includes('Akwam'));
 expect(row.querySelector('.v7-trash')).not.toBeNull();
 expect(other?.querySelector('.v7-trash') ?? null).toBeNull();
 row.querySelector('.v7-trash').click();await tick();
 [...d.querySelectorAll('.v7-btn.danger')].find(b=>b.textContent==='حذف').click();await tick();
 expect(entitlement.choosePackage).toHaveBeenCalledWith(pkg,false);
 view.close();
});

it('audit §14 AV7 + owner rule: a 1000-extension repository paints with one registry snapshot, Arabic first, specialized adult sources gone', async () => {
  setup();
  const items = Array.from({ length: 1000 }, (_, i) => ({ name: `Source ${i}`, pkg: `eu.kanade.tachiyomi.extension.en.s${i}`, lang: 'en', version: '1.0' }));
  items.splice(500, 0, { name: 'Team X', pkg: 'eu.kanade.tachiyomi.extension.ar.teamx', lang: 'ar', version: '1.0' });
  items.splice(10, 0, { name: 'NHentai', pkg: 'eu.kanade.tachiyomi.extension.all.nhentai', lang: 'all', nsfw: 1 });
  items.splice(20, 0, { name: 'MangaDex', pkg: 'eu.kanade.tachiyomi.extension.all.mangadex', lang: 'all', nsfw: 1 });
  const installed = Array.from({ length: 47 }, (_, i) => ({ key: `k${i}`, pkg: `p${i}`, name: `I${i}` }));
  let calls = 0;
  const reg = { runtimeName: 'apk', list: () => { calls++; return installed; } };
  const api = { list: async () => ({ repos: [{ name: 'Keiyoushi', url: 'https://repo.example/index.min.json' }] }), extensions: async () => items };
  const view = renderV7Addons({ registry: reg, repositories: api }); await tick(); browse(view); await tick();
  const names = [...view.querySelectorAll('.v7-body .v7-row')].map((r) => r.textContent);
  expect(names[0]).toContain('Team X');
  expect(names[1]).toContain('MangaDex');
  expect(names.some((t) => t.includes('NHentai'))).toBe(false);
  calls = 0;
  view.querySelector('.v7-search, input[type="search"], input')?.dispatchEvent(new window.Event('input'));
  await tick();
  // كان: نداءان لكل صف (أكثر من 2000)؛ الآن لقطة واحدة لكل رسمة
  expect(calls).toBeLessThan(10);
  view.close();
});

it('audit §13 RS1: «استعادة» on a formerly bundled source restores it instead of opening a missing package', async () => {
  setup();
  const install = vi.fn(async () => {}); const open = vi.fn();
  const item = { pkg: 'eu.kanade.tachiyomi.extension.all.mangafire', name: 'MangaFire', lang: 'all', version: '1.4', builtin: true, formerlyBundled: true, selected: true, pendingRestore: true, installed: null };
  const api = { list: async () => ({ repos: [{ name: 'مصادر جاهزة', url: 'vantara:ready-sources' }], installed: [], pending: [item] }), extensions: async () => [item], install };
  const view = renderV7Addons({ registry: registry(), repositories: api, onOpenNativeSource: open }); await tick(); browse(view); await tick();
  const flip = [...view.querySelectorAll('.v7-body .v7-flip')].find((b) => (b.getAttribute('aria-label') || '').includes('MangaFire'));
  expect(flip.getAttribute('aria-label')).toContain('استعادة');
  flip.click(); await tick();
  expect(open).not.toHaveBeenCalled();
  expect(install).toHaveBeenCalled();
  view.close();
});

// قرار المالك (20 نوفمبر): رجوع للإصدار السابق، وسطر يقول ما فعله التحديث التلقائي
it('safe self-update: rollback only when a previous version is kept, and the last automatic check is explained', () => {
  const ui = readSourceForRollback(new URL('./addons-v7.js', import.meta.url), 'utf8');
  const engine = readSourceForRollback(new URL('../lib/extension-engine.js', import.meta.url), 'utf8');
    // الرجوع يبلّغ صفحات الأعمال بتغيّر المصادر بعد نجاحه (changing)
    expect(engine).toContain("rollback: typeof plugin.rollbackExtension === 'function' ? changing((pkg) => plugin.rollbackExtension({ pkg })) : null");
    expect(engine).toContain("updateState: typeof plugin.updateState === 'function' ? (pkg) => plugin.updateState({ pkg }) : null");
    const part = ui.slice(ui.indexOf('async function renderUpdateState'), ui.indexOf('function canOpenRemote'));
    expect(part).toContain('if(!st.previous)return;');
    expect(part).toContain('ارجع للإصدار السابق');
    expect(part).toMatch(/SKIP_REJECTED:`الإصدار \$\{st\.lastVersion\} لم يعمل في الفحص، فبقي الحالي`/);
});

// طلب المالك (20 نوفمبر): «إضافاتي» — تصدير، ثم لصق على جهاز آخر، فقائمة بحالة كل إضافة وزر تثبيت
it('exports my extensions and imports them on another device: list, one trust confirmation, install all', async () => {
  const d = setup();
  const repo = { url: 'https://repo.example/index.min.json', name: 'Repo' };
  const source = { list: vi.fn(async () => ({ repos: [repo], installed: [{ pkg: 'eu.kanade.tachiyomi.extension.ar.one', name: 'One', version: '1.4', repo: repo.url }, { pkg: 'eu.kanade.tachiyomi.extension.ar.two', name: 'Two', version: '2.0', repo: repo.url }] })), extensions: vi.fn(async () => []) };
  const view = renderV7Addons({ registry: registry(), repositories: source });
  d.body.append(view); await tick();
  view.querySelector('.v7-tabs .v7-plus').click(); await tick();
  view.querySelector('.v7-export').click(); await tick();
  expect(view.querySelector('.v7-dialog').textContent).toContain('2 إضافتان جاهزة');
  let copied = '';
  vi.stubGlobal('navigator', { clipboard: { writeText: async (t) => { copied = t; } } });
  [...view.querySelectorAll('.v7-dialog button')].find((b) => b.textContent === 'انسخ النص').click(); await tick();
  expect(JSON.parse(copied)).toMatchObject({ format: 'vantara.extensions', native: { manga: { extensions: [{ pkg: 'eu.kanade.tachiyomi.extension.ar.one' }, { pkg: 'eu.kanade.tachiyomi.extension.ar.two' }] } } });
  view.close();

  // جهاز آخر: لا مستودع ولا إضافة
  const state = { repos: [], installed: [] };
  const target = { list: vi.fn(async () => structuredClone(state)), extensions: vi.fn(async () => []), add: vi.fn(async (url) => { state.repos.push({ url }); }), install: vi.fn(async (r, pkg) => { state.installed.push({ pkg, repo: r }); }) };
  const other = renderV7Addons({ registry: registry(), repositories: target });
  d.body.append(other); await tick();
  other.querySelector('.v7-tabs .v7-plus').click(); await tick();
  const input = other.querySelector('.v7-add-input'); input.value = copied;
  [...other.querySelectorAll('.v7-dialog button')].find((b) => b.textContent === 'أضف').click(); await tick();
  expect(other.querySelector('.v7-dialog h3').textContent).toBe('استيراد إضافاتي');
  expect(other.querySelectorAll('.v7-transfer-row')).toHaveLength(2);
  const all = [...other.querySelectorAll('.v7-dialog button')].find((b) => b.textContent === 'ثبّت الكل');
  all.click(); await tick();
  expect(target.install).not.toHaveBeenCalled(); // موافقة الثقة أولًا
  expect(all.textContent).toContain('أثق');
  all.click(); await tick(); await tick();
  expect(target.add).toHaveBeenCalledTimes(1);
  expect(target.install).toHaveBeenCalledTimes(2);
  expect([...other.querySelectorAll('.v7-transfer-row')].every((r) => r.dataset.status === 'installed')).toBe(true);
  expect(other.querySelector('.v7-dialog .v7-notice').textContent).toContain('2 مثبّتة');
  other.close();
});

it('UX05: لكل تبويب بحثه؛ الرجوع إلى تبويب يعيد ما كُتب فيه بدل مسحه',async()=>{
 const d=setup();
 const view=renderV7Addons({registry:registry([])});d.body.append(view);await tick();
 const input=view.querySelector('input');
 const tabs=()=>[...view.querySelectorAll('.v7-tab')];
 input.value='anime';input.oninput();
 tabs()[1].click();await tick();
 expect(input.value).toBe('');
 input.value='manga';input.oninput();
 tabs()[0].click();await tick();
 expect(input.value).toBe('anime');
 tabs()[1].click();await tick();
 expect(input.value).toBe('manga');
});

it('UX04: الرجوع أثناء إزالة جارية يرد بوضوح ولا يقطعها، والنجاح يغلق النافذة وحده',async()=>{
 const d=setup();let finish;const remove=vi.fn(()=>new Promise(resolve=>{finish=resolve;}));
 const api={list:async()=>({repos:[{url:'https://repo.example/saved',name:'Saved Repo'}]}),extensions:async()=>[],remove};
 const view=renderV7Addons({registry:registry(),repositories:api});d.body.append(view);await tick();
 view.querySelector('[data-remove-repo]').click();[...view.querySelectorAll('.v7-dialog button')].find(b=>b.textContent==='إزالة').click();await tick();
 expect(view.back()).toBe(true);
 const layer=view.querySelector('.v7-dialog').parentElement;
 expect(layer.hidden).toBe(false);
 expect(view.querySelector('.v7-busy-note').textContent).toContain('جارٍ التنفيذ');
 expect(view.querySelector('.v7-busy-note').getAttribute('role')).toBe('status');
 finish();await tick();
 expect(remove).toHaveBeenCalledTimes(1);
 expect(view.querySelector('.v7-busy-note')).toBe(null);
 view.close();
});
