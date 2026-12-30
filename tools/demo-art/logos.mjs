// شعارات مرسومة حرفًا حرفًا بخط هندسي (كوفي مربّع)، من اليمين إلى اليسار
const W=26;
const L={ // كل حرف: مسارات بالنسبة إلى يمينه x، وعرضه
 r:(x)=>[`M${x} 60V104Q${x} 150 ${x-58} 150`,62], R:(x)=>[`M${x} 60V118L${x-48} 150`,54],
 m:(x)=>[`M${x-W/2} 100H${x-50}V56H${x-W/2+0}V100M${x-50} 100H${x-74}`,74],
 mf:(x)=>[`M${x} 100H${x-20}M${x-20} 100V56H${x-58}V100H${x-20}`,58],
 a:(x)=>[`M${x-13} 0V100`,26], aj:(x)=>[`M${x} 100H${x-22}M${x-22} 100V0`,35],
 d:(x)=>[`M${x-54} 48H${x}V100H${x-62}`,64], dj:(x)=>[`M${x+2} 100H${x-62}M${x-8} 100V48H${x-52}`,64],
 n:(x)=>[`M${x+2} 100H${x-46}M${x-14} 100V54M${x-14} 27V29`,46],
 y:(x)=>[`M${x-6} 60H${x-52}V96H${x}V150H${x-108}V112`,112],
};
const word=(seq,gap)=>{let x=700;const d=[];let min=x;for(const [k,g=0] of seq){x-=g;const [p,w]=L[k](x);d.push(p);x-=w;min=x;}return {d:d.join(''),x0:min-20,x1:720};};
const RAMAD=word([['r'],['m',26],['aj',0],['d',44]]), MADA=word([['m'],['dj',0],['y',34]]), MANAR=word([['m'],['n',0],['aj',0],['r',40]]);
export const LOGOS=[
 {name:'ramad-logo',w:RAMAD,cap:'miter',sub:'RAMAD',fill:'#fff',rough:7,sw:28},
 {name:'mada-logo',w:MADA,cap:'round',sub:'M A D A',fill:'#fff',rough:0,sw:22},
 {name:'manar-logo',w:MANAR,cap:'square',sub:'M A N A R',fill:'#f4ead2',rough:0,sw:15},
];
