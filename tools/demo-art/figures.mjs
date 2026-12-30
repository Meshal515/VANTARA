// رؤوس أصغر وأجسام أطول: نسبة 1 إلى 8، وشعر ووشاح يحركهما الهواء
export const FIG = {
 blade: (c='#0b0a0c', red='#c3261d') => `<g fill="${c}">
  <path d="M30 330 L214 196 L217 200 L36 336Z"/><path d="M52 302l14 21-5 4-15-21Z"/>
  <ellipse cx="103" cy="66" rx="15" ry="19"/><path d="M97 80h13l3 18H94Z"/>
  <path d="M103 44c-15 0-23 10-22 24 1 14 6 20 2 36-6 20-28 30-56 26 14 12 36 12 50 2-6 14-22 26-40 32 26 4 46-6 58-28 4 16-4 38-16 52 24-12 36-34 36-60 0-18 4-28 8-44 3-22-4-40-20-40Z"/>
  <path d="M92 96c-20 4-32 12-37 30l-16 62 13 6 18-44 2 30c-4 46-20 104-44 160 10 4 16-4 26 2 8 5 14-3 24 1 8 3 14-4 22-1l2 40-9 15h23l3-54 8-2 5 38-4 18h23l-7-14-4-46c10 3 16-4 26-1-14-52-24-108-28-158l0-28 14 26 16 34 11-7-13-36c-6-26-14-38-30-44-10-3-18-6-22-9Z"/></g>
  <path fill="${red}" d="M88 92c10 6 26 6 36-1l4 11c-13 8-31 8-43 1Z"/><path fill="${red}" d="M87 98c-22 2-40 18-66 12-10-2-16-8-27-5 14 13 34 21 54 18 18-3 28-13 42-13Z"/>`,
 scarf: (c='#0c1c33', red='#ff5f43') => `<g fill="${c}">
  <path d="M92 296l-5 92-10 12h23l4-102ZM108 296l7 92-4 12h24l-11-12-3-92Z"/>
  <path d="M84 196c-6 34-22 70-34 98 16 2 22 12 40 9 14-3 20 6 36 1 10-3 16 3 26-4-8-36-22-70-28-104Z"/>
  <path d="M90 106c-15 4-22 12-25 28l-13 64 11 4 17-46 1 44c14 5 30 5 44 0l-2-44 20 40 10-6-17-46c-6-22-13-34-28-38Z"/>
  <ellipse cx="104" cy="70" rx="15" ry="19"/><path d="M98 84h13l2 24H95Z"/>
  <path d="M104 46c-17 0-25 13-23 30 1 14 0 24-16 34-10 6-24 6-36 0 6 14 22 20 36 16-4 10-14 16-24 18 22 6 42-4 48-24 10-2 28-2 34-2 5-10 5-22 4-36 0-22-7-36-23-36Z"/></g>
  <path fill="${red}" d="M86 100c12 7 30 7 40-1l4 13c-15 9-34 9-47 2Z"/><path fill="${red}" d="M86 108c-26-2-42 14-68 10-12-2-20-10-34-8 16 16 38 26 60 22 20-4 30-14 44-16Z"/><path fill="${red}" d="M84 112c-18 8-26 24-46 30-10 3-18 0-28 5 18 10 38 10 54-1 14-9 18-22 26-28Z" opacity=".72"/>`,
 lamp: (c='#03070d') => `<g fill="${c}">
  <ellipse cx="103" cy="72" rx="15" ry="18"/><path d="M76 66c14-7 42-7 56 0 4 2 4 6 0 6H76c-4 0-4-4 0-6Z"/><path d="M86 64c0-16 6-24 18-24s18 8 18 24Z"/>
  <path d="M92 88c-19 5-29 14-34 34l-17 78 13 5 17-46 0 40c-3 40-8 76-16 112 12 7 22 3 32 6l6 70-11 13h26l2-84 8 0 7 84 24 0-9-13 2-72c10 1 18-1 28-7-10-38-16-74-18-112l0-36 18 38 22 24 7-7-17-26-17-44c-6-20-14-29-31-35Z"/></g>
  <path stroke="${c}" stroke-width="3" fill="none" d="M185 196v18"/><rect x="176" y="214" width="18" height="25" rx="3" fill="#ffdf9e"/><path fill="${c}" d="M174 211h22v5h-22zM174 238h22v5h-22z"/>`,
};
export const grass=(pts,c,n,h,seed=1)=>{let o='';const r=i=>{const v=Math.sin(i*91.7+seed*13)*43758.5;return v-Math.floor(v);};for(let i=0;i<n;i++){const t=i/n*(pts.length-1);const k=Math.floor(t);const [a,b]=[pts[k],pts[Math.min(k+1,pts.length-1)]];const f=t-k;const x=a[0]+(b[0]-a[0])*f,y=a[1]+(b[1]-a[1])*f+3;const l=h*(.4+.9*r(i)),d=-h*.35*(r(i+7)+.3);o+=`M${x} ${y}q${d*.2} ${-l*.6} ${d} ${-l}q${-d*.3} ${l*.5} ${-d+3} ${l}Z`;}return `<path d="${o}" fill="${c}"/>`;};
export const place=(f,x,y,h,flip)=>`<g transform="translate(${x} ${y}) scale(${flip?-h/400:h/400} ${h/400}) translate(-100 -400)">${f}</g>`;
export const glow=(x,y,r,c='#ffd99a',a=.55)=>`<defs><radialGradient id="g${x|0}"><stop offset="0" stop-color="${c}" stop-opacity="${a}"/><stop offset=".35" stop-color="${c}" stop-opacity="${a*.35}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs><circle cx="${x}" cy="${y}" r="${r}" fill="url(#g${x|0})"/>`;
export const birds=(x,y,s,c,n=7)=>Array.from({length:n},(_,i)=>{const a=x+Math.sin(i*2.4)*s*6+i*s*2.2,b=y+Math.cos(i*3.1)*s*2.4-i*s*.8,k=s*(.6+.4*Math.sin(i*5));return `<path d="M${a-k} ${b-k*.35}q${k*.5} ${-k*.3} ${k} ${k*.35}q${k*.5} ${-k*.65} ${k} ${-k*.35}" fill="none" stroke="${c}" stroke-width="${Math.max(1.2,s*.13)}" stroke-linecap="round"/>`;}).join('');
