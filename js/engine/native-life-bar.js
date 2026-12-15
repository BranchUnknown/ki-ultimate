// Palette/flash selection: KI1 HealthBarAnimate 8800B33C, KI2 HealthBarDraw 880136F0.
(function(){'use strict';
function palette(game,health,second,frame,danger=0,reduceFlashing=false,rulesGame=game){
 const clock=rulesGame===2&&danger>19?frame*2:frame;
 const flash=!reduceFlashing&&!!(clock&4)&&(rulesGame===1?health<=0x2000:second&&health<=0x1800);
 return {base:flash?0:second?0x3f:0x3df,step:flash?0:second?0x20:-1,flash};
}
function color(pixel){return 'rgb('+[pixel&31,(pixel>>>5)&31,(pixel>>>10)&31].map(n=>Math.round(n*255/31)).join(',')+')';}
function gradient(game,health,second,frame,danger=0,reduceFlashing=false,rulesGame=game){
 const p=palette(game,health,second,frame,danger,reduceFlashing,rulesGame),last=Math.max(0,Math.ceil(Math.min(120,health/256)/4)-1);
 // Source fills four-pixel groups along the bar, using packed RGB555 arithmetic.
 // The original blends each group 3/4 over the underlying screen; CSS uses a dark backing.
 const shade=n=>(n-((n&0x739c)>>>2))&0x7fff;
 return 'linear-gradient(90deg,'+color(shade(p.base))+','+color(shade(p.base+last*p.step))+')';
}
// KI1 8800B33C: the bar's length follows +56, which closes 1/8 of its distance to health (+54) every frame.
function lag(shown,health){return (shown-((shown-health)>>3))&0xFFFF;}
// KI1 8800B33C bar end (checked on the original routine's framebuffer writes): a full-height one-pixel column, white 7FFF,
// when the drawn (+56) length is zero: grey 4210 below 0x80 health and none at 0; the white column shows only on frames without bit 4 while the fighter is in
// Danger (+E4 >= 14) outside match end. Past the end the screen shows at half brightness (top row black).
function tip(health,shown16,frame,danger,matchEnd,reduceFlashing=false){
 if(!(shown16>>8)){if(!health)return {shown:false,pixel:0,color:'transparent'};if(health<0x80)return {shown:true,pixel:0x4210,color:color(0x4210)};}
 const shown=reduceFlashing||danger<0x14||matchEnd||!(frame&4);return {shown,pixel:0x7fff,color:color(0x7fff)};
}
// KI1 8800B570..8800B5B4 pip spark: the caller (8800147C / 88001498) loads the fighter's +BB (pips) into gp, and while
// it is not 0 the routine writes the grey (frame & 1F) * 421 - black up to white, then over again every 32 frames -
// into the pixel each side of the end column on every bar row, the pixel above it on the first row and below it on the
// last. It needs a bar end to draw at (none at 0 health with nothing drawn) and ignores the Danger blink.
function spark(pips,health,shown16,frame,reduceFlashing=false){
 if(!pips||(!(shown16>>8)&&!health))return {shown:false,pixel:0,color:'transparent'};
 const pixel=(reduceFlashing?24:frame&31)*0x421;return {shown:true,pixel,color:color(pixel)};
}
// KI2 880136F0..88013770: +56 has the same lag; signed +FA follows (drawn pixels - 48)
// by one pixel/frame, unless the OTHER fighter's +8D is set. +FA starts at 4800 for a full bar.
function lag2(shown,health){return lag(shown,health);}
function trail2(trail16,shown16,otherHits=0){
 let n=trail16<<16>>16;
 if(!otherHits)n+=Math.sign((shown16>>>8)-48-(n>>8))*256;
 const gap=((n+0x3000)>>>8)-(shown16>>>8);
 return {trail16:n&0xffff,pixels:gap<2?0:gap};
}
// KI2 row tables 88013ABC / 88013AC7, in screen order (11 rows). Last three rows are bevel insets.
const limits2=[111,114,115,116,117,118,119,120,120,120,120],insets2=[0,0,0,0,0,0,0,0,107,112,116];
function layout2(shown16,trailPixels,row=1){
 const length=shown16>>>8,inset=insets2[row],limit=limits2[row],end=Math.min(length,limit);
 const filled=Math.max(0,end-inset),empty=filled?limit-end:inset?120-inset:limit;
 // 88013890: bevel rows whose fill has not reached the inset shorten the dark trailing strip.
 const trailing=row===0?0:filled||!inset?trailPixels:Math.max(0,trailPixels+end-inset);
 return {inset,limit,filled,end:filled?end:inset,empty,trailing:Math.min(empty,trailing),capped:length<=limit};
}
// KI2 880139F8..88013A20: end replaces the LAST filled pixel, top row 5294, other rows 7FFF.
// With no drawn pixel, only non-bevel rows and health >=2 get a marker (6318 below 80).
// Danger accelerates the second-bar low-health palette clock; the end is written BLACK during that flash.
function tip2(health,shown16,frame,danger,second,reduceFlashing=false,row=1,rulesGame=2){
 const q=layout2(shown16,0,row),flash=palette(2,health,second,frame,danger,reduceFlashing,rulesGame).flash;
 const shown=q.capped&&(q.filled>0||!q.inset&&health>=2);
 const pixel=flash?0:!q.filled&&health<0x80?0x6318:row===0?0x5294:0x7fff;
 return {shown,pixel,color:shown?color(pixel):'transparent',offset:(q.filled?q.end:q.inset)-1};
}
// KI2 88013A20..88013A9C: empty pixels use quarter brightness through the +FA strip,
// its last pixel adds 4210, then half brightness (top row black). Neither strip flashes.
function empty2(background,index,layout,row=1){
 if(index<layout.trailing){const p=(background&0x739c)>>>2;return p+(index===layout.trailing-1?0x4210:0);}
 return row===0?0:(background>>>1)&0x3def;
}
globalThis.KINativeLifeBar=Object.freeze({palette,gradient,lag,tip,spark,lag2,trail2,layout2,tip2,empty2});
})();
