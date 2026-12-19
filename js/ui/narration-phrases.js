'use strict';
// Custom narration: every phrase the screen reader can say, for Options › Screen Reader › Export Narration Phrases
// (KINarrator.exportPhrases). A community narrator records each phrase (in any language) and fills in narration.json.
//
// The arcade story text (KI1 and KI2 endings, biographies, the words over KI2's ending movies) is read at export time
// from the player's own program images (arcade/kinst_l15d.bin, arcade/kinst2_l14.bin), the same records the arcade's
// page routines draw, and spoken as the narrator says it (KIArcadeSpeech.spoken, also used by boot.js
// installArcadeNarration). So the export carries full transcripts, and nothing of the games' text is stored here: the
// sections are found by the FNV-1a key of their first page (the key ending-cards.js and the caption tables use).
(function(){
 const fnv=s=>{let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0;}return h.toString(16).padStart(8,'0');};
 // ---- a page as spoken: wrapped lines joined back into sentences (lines with a tab, a biography's NAME / HEIGHT rows,
 // stay on their own), in sentence case so the voice reads words rather than spelling capitals
 const sentence=t=>t.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g,(_,a,c)=>a+c.toUpperCase()).replace(/\bi\b/g,'I');
 let nameSet=null;
 const names=()=>nameSet||=new Set(['gargos','eyedol','ultratech','maya','tusk',...(globalThis.KIRoster?.cast||[]).map(c=>String(c.name||'').toLowerCase())]);
 const named=t=>t.replace(/[a-z][a-z.']*/g,w=>names().has(w)||names().has(w.replace(/('s)?[.']*$/,''))?w[0].toUpperCase()+w.slice(1):w);   // "jago." and "jago's" too
 // a biography's measures as said: the font draws ″ for # and " lb" for [ (6'1# = 6 foot, 1 inches; 220[ = 220 pounds)
 const measure=v=>v.replace(/^(\d+)\s*'\s*(\d+)\s*[#"]?$/,(_,ft,inch)=>ft+' foot'+(+inch?', '+inch+(+inch===1?' inch':' inches'):''))
  .replace(/^(\d+)\s*(?:\[|a|lbs?\.?)$/i,'$1 pounds');   // KI2's font has "lb" at a
 // KI2 biographies put the label and the value on lines of their own ("HEIGHT:", "6'5#"): paired up as KI1's tab rows
 const pair=l=>{const out=[];for(let k=0;k<l.length;k++){const t=l[k].trim();
  if(/^(NAME|HEIGHT|WEIGHT|AGE):$/i.test(t)&&k+1<l.length){out.push(t.slice(0,-1)+'\t'+l[k+1].trim());k++;}else out.push(l[k]);}return out;};
 const spoken=l=>{const out=[];let run=[];const flush=()=>{if(run.length)out.push(named(sentence(run.join(' '))));run=[];};
  for(const t of pair(l)){const c=t.replace(/\s+$/,'');if(!c.trim())continue;if(c.includes('\t')){flush();out.push(c.split(/\t+/).map(v=>sentence(measure(v.trim()))).join(', '));}else run.push(c.replace(/\s+/g,' ').trim());}
  flush();return out;};
 globalThis.KIArcadeSpeech={fnv,spoken};

 // ---- the pages in a program image (loaded at 0x88000000), read as the board reads them (boot.js lines())
 const B=0x88000000;
 function reader(d){const ok=a=>a>=B&&a<B+d.length,rd8=a=>ok(a)?d[a-B]:0,rd16=a=>rd8(a)|rd8(a+1)<<8,rd32=a=>(rd16(a)|rd16(a+2)<<16)>>>0;
  const text=a=>{let s='';for(let c;(c=rd8(a+s.length))&&s.length<120;)s+=String.fromCharCode(c);return s;};
  return {ok,rd8,rd32,text};}
 const printable=s=>s.length>0&&s.length<=80&&[...s].every(c=>c==='\t'||c>=' '&&c<='~');
 // KI1 page record: u16 x, u16 y (a biography's is FFFE), u32 n, n pointers to lines (font, flags, timing, text, NUL)
 function ki1Pages(d){const {ok,rd8,rd32,text}=reader(d),out=[];
  for(let o=0x3c000;o<d.length-8;o+=2){const a=B+o,x=d[o]|d[o+1]<<8,y=d[o+2]|d[o+3]<<8,n=rd32(a+4);
   if(n<1||n>16||x>=400||!(y<300||y>=0xff00))continue;
   const ptrs=Array.from({length:n},(_,k)=>rd32(a+8+4*k));if(!ptrs.every(ok))continue;
   const good=ptrs.filter(p=>rd8(p)>=1&&rd8(p)<=10&&printable(text(p+3))).length;if(good<Math.max(1,n-1))continue;
   const lines=ptrs.map(p=>text(p+3));out.push({at:a,key:fnv(lines.join('\n')),lines});o+=8+4*n-2;}
  return out;}
 // KI2 caption record: u8 n, u16 y, then n lines (font, flag: 0x3C on the last, text, NUL)
 function ki2Record(r,a,strict=true){const n=r.rd8(a);if(n<1||n>8)return null;const lines=[];let p=a+3;
  for(let k=0;k<n;k++){if(strict&&(r.rd8(p+1)===0x3C)!==(k===n-1))return null;const t=r.text(p+2);if(!printable(t)||t.length>60)return null;lines.push(t);p+=2+t.length+1;}
  return {at:a,end:p,key:fnv(lines.join('\n')),lines};}
 function ki2Pages(d){const r=reader(d),out=[],seen=new Set();
  for(let a=0x88030000;a<0x8803C000;){const rec=ki2Record(r,a);if(rec&&!/TEST LINE/.test(rec.lines.join(' '))){out.push(rec);seen.add(rec.at);a=rec.end;}else a++;}
  // the words over the ending movies: the movie table (8803B7F4, 16 bytes an entry, +8 its text record)
  const movies=[];for(let k=0;k<64;k++){const p=r.rd32(0x8803B7F4+16*k+8);if(!r.ok(p))continue;const rec=ki2Record(r,p,false);if(rec&&!movies.some(m=>m.at===p))movies.push(rec);}
  // attract biographies: a typewriter script (8803C498: a pointer per page; fd n ff x y, fc 0, fb ff ff ff, then text
  // with fe x y starting each line, up to the next page's fd)
  const bios=[];for(let k=0;k<64;k++){const p=r.rd32(0x8803C498+4*k)-3;if(p<0x8803C540||p>0x8803D400||r.rd8(p)!==0xFD)break;
   let a=-1;for(let h=p;h<p+16;h++)if(r.rd8(h)===0xFB&&r.rd8(h+1)===0xFF&&r.rd8(h+2)===0xFF&&r.rd8(h+3)===0xFF){a=h+4;break;}if(a<0)continue;
   const lines=[];let line='';for(let c;a<p+400&&(c=r.rd8(a))!==0xFD;a++){if(c===0xFE){lines.push(line);line='';a+=2;}else if(c>=32&&c<127)line+=String.fromCharCode(c);}
   lines.push(line);bios.push({at:p,key:fnv(lines.join('\n')),lines});}
  return {pages:out.filter(p=>!movies.some(m=>m.at===p.at)),movies,bios};}

 // the first page of each ending, by its key (program order: each ending runs until the next one starts). KI2's
 // endings branch on the ladder flags: every variant's pages are listed, in the order the program holds them.
 const KI1_ENDINGS={
  '11a488f9':'Eyedol and T.J. Combo','caf562cf':'T.J. Combo','e7f9b990':'Fulgore','d70cbe1e':'Glacius','c2093593':'Jago','4bb6fd64':'Cinder',
  '7be6e4d4':'B. Orchid','bff7ac33':'Riptor','cbd195c8':'Spinal','f3ae7d95':'Chief Thunder','653f0fc6':'Sabrewulf'
 };
 const KI2_ENDINGS={
  '16b5cf84':'Fulgore','2e85c10d':'T.J. Combo','a7672bb0':'B. Orchid','804e0fb8':'Jago','20830378':'Glacius','ef41da76':'Tusk','45ab5fb8':'Spinal',
  'e19da837':'Kim Wu','8462f7c3':'Sabrewulf','d4c2ab87':'Maya'
 };
 const titleCase=s=>s.toLowerCase().replace(/(^|[\s.(-])([a-z])/g,(_,a,c)=>a+c.toUpperCase());
 function sections(pages,starts,prefix,first){const out=[];let cur=null;
  for(const p of pages){const name=starts[p.key];if(name||!cur){cur={title:prefix+(name||first),pages:[]};out.push(cur);}cur.pages.push(p);}
  return out;}
 // a biography starts at its NAME row
 const bioName=p=>{for(const l of pair(p.lines)){const m=/^NAME:?\s*\t\s*(.+)$/i.exec(l.trim());if(m)return titleCase(m[1]);}return '';};
 function bioSections(pages,prefix){const out=[];let cur=null;for(const p of pages){const name=bioName(p);if(name||!cur){cur={title:prefix+(name||'?'),pages:[]};out.push(cur);}cur.pages.push(p);}return out;}

 // ---- transcripts: [{title, lines:[phrase...]}], each page as the narrator reads it, then its picture description
 function transcripts(ki1,ki2){const out=[];
  const add=(game,list)=>{for(const s of list){const lines=[];for(const p of s.pages){const said=spoken(p.lines);if(!said.length)continue;lines.push(...said);
    const look=globalThis.KIEndingCards?.['ki'+game]?.[p.key];if(look)lines.push(look);}
   if(lines.length)out.push({title:s.title,lines});}};
  if(ki1){const pages=ki1Pages(ki1),bios=pages.filter(p=>p.lines.some(l=>/^NAME\s*\t/.test(l))),rest=pages.filter(p=>!bios.includes(p));
   add(1,bioSections(bios,'KI1 biography: '));
   const plates=rest.filter(p=>p.lines.length===1&&p.lines[0].trim().split(/\s+/).length<=2);
   add(1,sections(rest.filter(p=>!plates.includes(p)),KI1_ENDINGS,'KI1 ending: ','(story)'));
   if(plates.length)add(1,[{title:'KI1 ending name plates',pages:plates}]);}
  if(ki2){const {pages,movies,bios}=ki2Pages(ki2);
   add(2,bioSections(bios,'KI2 biography: '));
   add(2,sections(pages,KI2_ENDINGS,'KI2 ending: ','(story)'));
   if(movies.length)add(2,[{title:'KI2 ending movies: the words over each movie',pages:movies}]);}
  return out;}

 // ---- the phrases the screen reader builds itself (js/ui/narrator.js, the fight HUD, the side callouts)
 const FIXED=['Killer Instinct Ultimate. Press Start','Screen reader on. F2 repeats, F3 reads the fight status, F4 reads the screen.','Screen reader off',
  'Testing, Killer Instinct','Narrator stopped. L T and X again to restart','Narrator restarted','Nothing to read','No fight in progress','Match start',
  'Character select','Stage select','Pick your fighter','Choose your fighter','Pick a colour','Pick the opponent','Player 1, pick your fighter','Player 2, pick your fighter',
  'Player 1','Player 2','Random','Classic versus fight','Training','Ultimate Ladder','Ladder cleared','Command List','Backstory','Help','Buttons','Left and right also change page',
  'Press the X button to read this page','No records on this page','Press the X button to read your match stats','Up and down scroll. B goes back.',
  'A button','B button','X button','Y button','L B','R B','Start','Select','Back','unavailable','locked','checked','not checked','Codes locked','No move data','Nothing yet',
  'Blitz code. Input a blitz code with the attack buttons.','K O','Double K O','Draw','Defeated','Humiliation','No Mercy','Ring out','Juggle','wins','loses a life bar',
  'Score','Combos','Best combo','Damage','Best damage','Time','percent','Left!','Right!','Pinned','Unpinned','Auto','Manual','Shadow','versus','Exported phrases to narration dot json'];
 // ---- everything: the narrator's own phrases, every English UI string (the translation tables' source keys), the cast,
 // stages, numbers and counts, then the arcade transcripts
 async function all(){const set=new Map(),add=t=>{t=globalThis.KINarrator?.clean?KINarrator.clean(t):String(t||'').trim();if(t&&!set.has(t.toLowerCase()))set.set(t.toLowerCase(),t);};
  FIXED.forEach(add);
  for(const d of [globalThis.KIStringsES,...Object.values(globalThis.KILocales||{}).map(l=>l?.strings)])for(const k of Object.keys(d||{}))if(/[A-Za-z]/.test(k)&&k.length<=600)add(k);
  for(const c of globalThis.KIRoster?.cast||[])add(c.name);for(const s of globalThis.KINativeStageCatalog||[])add(s.name);
  for(let n=0;n<=100;n++){add(String(n));add(n+' percent');add(n+' hits');}for(let m=2;m<=40;m++)for(let n=1;n<=m;n++)add(n+' of '+m);
  for(const n of Object.values(api.english)){add(n);add('Language, '+n);}   // the Language row, as said (options.js)
  const get=async u=>{try{const r=await fetch(u);return r.ok?new Uint8Array(await r.arrayBuffer()):null;}catch{return null;}};
  const G=globalThis.KIBoot?.GAMES,base=globalThis.KIBASE||'';
  const [ki1,ki2]=await Promise.all([get(G?.[1]?.bin||base+'arcade/kinst_l15d.bin'),get(G?.[2]?.bin||base+'arcade/kinst2_l14.bin')]);
  const story=transcripts(ki1,ki2);for(const s of story)s.lines.forEach(add);
  return {phrases:[...set.values()],transcripts:story};}
 const api=globalThis.KINarrationPhrases={all,transcripts,ki1Pages,ki2Pages,english:{en:'English',es:'Spanish',it:'Italian',fr:'French','zh-Hans':'Simplified Chinese',ja:'Japanese','pt-BR':'Brazilian Portuguese',ru:'Russian',de:'German',ko:'Korean',nl:'Dutch'}};
})();
