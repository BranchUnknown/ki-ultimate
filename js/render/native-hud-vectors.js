// Scalable HUD geometry. Life-bar timing/row layout comes from KI2 880136F0;
// meter tier thresholds/flash follow 88014860 (96 units per tier, 192 maximum).
(function(){'use strict';
function health(shown,trail,raw,frame,danger,second,reduce,id=0,rulesGame=2,framed=true){
 const L=KINativeLifeBar,rows=[];
 for(let y=0;y<11;y++){
  const q=L.layout2(shown,trail,y),tip=L.tip2(raw,shown,frame,danger,second,reduce,y,rulesGame);
  if(q.filled)rows.push('<rect x="'+q.inset+'" y="'+y+'" width="'+q.filled+'" height="1" fill="url(#health-fill-'+id+')"/>');
  if(q.trailing)rows.push('<rect x="'+(q.end+q.trailing-1)+'" y="'+y+'" width="1" height="1" fill="#848484"/>');
  if(tip.shown)rows.push('<rect x="'+Math.max(0,tip.offset)+'" y="'+y+'" width="1" height="1" fill="'+tip.color+'"/>');
 }
 const colors=L.gradient(2,raw,second,frame,danger,reduce,rulesGame).match(/rgb\([^)]+\)/g);
 const frameId='health-frame-'+id;
 const outline='M0 0H111L120 7V11H116L107 8H0Z';
 return '<svg class="nt-health-vector" viewBox="'+(framed?'-1 -1 122 13':'0 0 120 11')+'" preserveAspectRatio="none" aria-hidden="true"><defs>'+
  '<linearGradient id="health-fill-'+id+'"><stop stop-color="'+colors[0]+'"/><stop offset="1" stop-color="'+colors[1]+'"/></linearGradient>'+
  '<linearGradient id="'+frameId+'" x1="0" y1="0" x2="0" y2="11" gradientUnits="userSpaceOnUse">'+
  '<stop stop-color="#f4fcff"/><stop offset=".2" stop-color="#adc6db"/><stop offset=".45" stop-color="#44556d"/>'+
  '<stop offset=".55" stop-color="#e2eff7"/><stop offset=".8" stop-color="#8ca6be"/><stop offset="1" stop-color="#253247"/></linearGradient></defs>'+
  (framed?'<path d="'+outline+'" fill="rgba(0,0,0,.88)"/>':'')+rows.join('')+
  (framed?'<path class="nt-health-frame" d="'+outline+'" fill="none" stroke="url(#'+frameId+')" stroke-width=".85" stroke-linejoin="round"/>'+
  '<path d="M.5 .5H110.8L119.4 7.2" fill="none" stroke="#f5fcff" stroke-width=".18" opacity=".85"/>':'')+'</svg>';

}
function meter(value,frame,reduce=false,id=0){
 value=Math.max(0,Math.min(192,value|0));
 const second=value>=96,flash=!reduce&&!!(frame&4),count=second?6:Math.ceil(value/16),amount=second?(value===192&&flash?0:value-96):value;
 const key='ki2-meter-'+id,outer='M10.65 .6H4.65C2.13 .6 .65 2.2 .65 4.85S2.13 9.1 4.65 9.1H10.65L9.05 7.3V2.4Z',inner='M9.15 2.05H4.8C3.15 2.05 2.2 3.15 2.2 4.85S3.15 7.65 4.8 7.65H9.15L7.8 6.15V3.55Z';
 const gradient=(name,stops)=>'<linearGradient id="'+key+'-'+name+'" x1="0" y1="0" x2="0" y2="10" gradientUnits="userSpaceOnUse">'+stops.map(([offset,color])=>'<stop offset="'+offset+'" stop-color="'+color+'"/>').join('')+'</linearGradient>';
 const paint=name=>'url(#'+key+'-'+name+')',partial=(amount%16)/16;
 let svg='<svg class="nt-super-arcade nt-super-vector" viewBox="0 0 57 11" role="img" aria-label="Super meter '+Math.floor(value/192*100)+' percent" data-tier="'+(second?2:1)+'" data-flash="'+(second&&flash)+'"><defs>'+
  gradient('chrome',[[0,'#f9feff'],[.12,'#d4f9ff'],[.3,'#91bafa'],[.47,'#486bb8'],[.62,'#6093ec'],[.8,'#a8d2ff'],[.92,'#3b68c1'],[1,'#071326']])+
  gradient('dark',[[0,'#162b50'],[.35,'#070e20'],[.75,'#030812'],[1,'#1c345c']])+
  gradient('red',[[0,'#ff88d4'],[.2,'#ff215f'],[.5,'#ff0829'],[.8,'#e60025'],[1,'#ff3766']])+
  gradient('gold',[[0,'#ffffb0'],[.25,'#ffff61'],[.55,'#fff721'],[.85,'#ffe42b'],[1,'#fff9a0']])+
  '<clipPath id="'+key+'-partial"><rect x="'+(11*(1-partial))+'" y="0" width="11" height="11"/></clipPath></defs>';
 for(let i=6-count;i<6;i++){
  const filled=Math.max(0,Math.min(16,amount-(5-i)*16)),base=second&&flash?'red':'dark';
  svg+='<g data-cell="'+i+'" transform="translate('+i*9+' 0)"><path d="'+outer+'" transform="translate(.25 .65)" fill="#030916"/>'+
   '<path d="'+outer+'" fill="'+paint('chrome')+'"/><path d="'+inner+'" fill="'+paint(base)+'"/>';
  if(filled)svg+='<path data-charge="'+filled+'" d="'+inner+'" fill="'+paint(second?'gold':'red')+'"'+(filled<16?' clip-path="url(#'+key+'-partial)"':'')+'/>';
  svg+='<path d="M9.85 1H4.75C2.55 1 1.15 2.45 1.15 4.65" fill="none" stroke="#f5ffff" stroke-width=".45" stroke-linecap="round"/>'+
   '<path d="M1.65 6.85C2.3 8.15 3.4 8.6 4.8 8.6H9.6" fill="none" stroke="#a8d6ff" stroke-width=".35" stroke-linecap="round"/></g>';
 }
 return svg+'</svg>';
}
// An imported fighter's meter spent in chunks (Shadow Jago's surges in KI 2013: five to a full meter), one bar per chunk.
function chunks(value,count,frame,reduce=false,id=0,name='Super'){
 value=Math.max(0,Math.min(192,value|0));
 const key='surge-meter-'+id,width=54/count,full=value===192&&!reduce&&!!(frame&8);
 let svg='<svg class="nt-super-arcade nt-super-vector nt-super-chunks" viewBox="0 0 57 11" role="img" aria-label="'+String(name).replace(/[^\w ]/g,'')+' meter '+Math.floor(value/192*100)+' percent"><defs>'+
  '<linearGradient id="'+key+'-on" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3d9ff"/><stop offset=".3" stop-color="#c25bff"/><stop offset=".65" stop-color="#8a1fe0"/><stop offset="1" stop-color="#c78bff"/></linearGradient>'+
  '<linearGradient id="'+key+'-filling" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8d6aa8"/><stop offset="1" stop-color="#4b2a68"/></linearGradient></defs>';
 // fills from the clock end, like the KI2 meter
 for(let i=0;i<count;i++){
  const share=Math.max(0,Math.min(1,value/192*count-(count-1-i))),x=1.5+i*width,w=width-1.4,shape=x0=>'M'+(x0+1.6)+' 1H'+(x+w)+'L'+(x+w-1.6)+' 9H'+x0+'Z';
  svg+='<path d="'+shape(x)+'" fill="#0a0413" stroke="#d9c2ee" stroke-width=".7" stroke-linejoin="round"/>';
  if(share>0.02)svg+='<path data-charge="'+Math.round(share*100)+'" d="'+shape(x+w*(1-share)*.8)+'" fill="'+(full?'#ffffff':'url(#'+key+(share===1?'-on':'-filling')+')')+'"/>';
 }
 return svg+'</svg>';
}
globalThis.KINativeHUDVectors=Object.freeze({health,meter,chunks});
})();
