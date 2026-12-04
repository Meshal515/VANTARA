// Download public artwork/metadata once at build time. No service keys, account data or runtime network.
// Fail closed when a category is missing, rather than silently supplying landscape placeholders.
import fs from 'node:fs/promises';
import path from 'node:path';
import {DIR} from './layout.mjs';
const request=async(url,init={})=>{let error;for(let i=0;i<3;i++){try{const r=await fetch(url,{...init,signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error('HTTP '+r.status+' '+url);return r;}catch(e){error=e;await new Promise(r=>setTimeout(r,500*(i+1)));}}throw error;};
async function image(url){if(!url||!/^https:\/\//.test(url))return null;try{const r=await request(url),mime=r.headers.get('content-type')?.split(';')[0];if(!['image/jpeg','image/png','image/webp'].includes(mime))return null;const b=Buffer.from(await r.arrayBuffer());if(!b.length||b.length>1200000)return null;return 'data:'+mime+';base64,'+b.toString('base64');}catch{return null;}}
async function ani(type){
 const query='query($type:MediaType){Page(page:1,perPage:16){media(type:$type,sort:POPULARITY_DESC,isAdult:false,format_not:NOVEL){id title{english romaji native} coverImage{large extraLarge} bannerImage genres averageScore status episodes chapters description(asHtml:false) startDate{year}}}}';
 let rows;
 try{const r=await request('https://graphql.anilist.co',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query,variables:{type}})});rows=(await r.json()).data?.Page?.media;if(!rows?.length)throw Error('empty');}
 catch{const r=await request('https://api.jikan.moe/v4/top/'+type.toLowerCase()+'?filter=bypopularity&limit=16&sfw=true');rows=(await r.json()).data.map(x=>({id:x.mal_id,title:{english:x.title_english,romaji:x.title,native:x.title_japanese},coverImage:{large:x.images?.jpg?.large_image_url},genres:x.genres?.map(g=>g.name),averageScore:Math.round((x.score||0)*10),status:x.status,episodes:x.episodes,chapters:x.chapters,description:x.synopsis,startDate:{year:x.year||x.published?.prop?.from?.year}}));}
 const result=await Promise.all(rows.map(async m=>{const cover=await image(m.coverImage?.large||m.coverImage?.extraLarge);if(!cover)return null;const banner=await image(m.bannerImage);return {...m,coverImage:{large:cover,extraLarge:cover,medium:cover},bannerImage:banner||cover};}));
 return result.filter(Boolean).slice(0,12);
}
async function cinema(type){const r=await request('https://v3-cinemeta.strem.io/catalog/'+type+'/top.json');const rows=(await r.json()).metas??[];const result=await Promise.all(rows.slice(0,16).map(async m=>{const poster=await image(m.poster);if(!poster)return null;const background=await image(m.background);return {id:m.id,type,name:m.name,poster,background:background||poster,genres:m.genres,imdbRating:m.imdbRating,releaseInfo:m.releaseInfo,description:m.description};}));return result.filter(Boolean).slice(0,12);}
const [manga,anime,movie,series]=await Promise.all([ani('MANGA'),ani('ANIME'),cinema('movie'),cinema('series')]);
const data={manga,anime,movie,series};
for(const [key,rows] of Object.entries(data)){console.log(key,rows.length,'real covers');if(rows.length<6)throw Error('Missing real metadata/artwork: '+key);}
await fs.writeFile(path.join(DIR,'metadata.generated.json'),JSON.stringify(data));
