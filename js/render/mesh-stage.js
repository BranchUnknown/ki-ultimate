/* Textured scene meshes projected into the same viewport as Ultimate's fighters. */
(function(){
'use strict';
const WIDTH=1440, HEIGHT=1080, LEFT=240;
// Keep z=0 on Ultimate's fighting lane while matching the recovered platform scale.
const DISTANCE=750, EYE_HEIGHT=240, MODEL_UNITS=1.32, NEAR=12, FAR=16000;
const GOLD_DOJO='ultimate:training-dojo', GOLD_CLOUDS='801735c0.png';
const vertexSource=`#version 300 es
layout(location=0) in vec3 aPosition;
layout(location=1) in vec2 aUV;
layout(location=2) in vec4 aColor;
uniform vec4 uCamera;
uniform bool uSky;
out vec3 vPosition;
out vec2 vUV;
out vec4 vColor;
void main(){
 if(uSky){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(p*2.0-1.0,1.0,1.0);
  return;
 }
 float depth=${DISTANCE}.0-aPosition.z;
 float focal=uCamera.z;
 vec2 clip=vec2((aPosition.x-uCamera.x)*focal/720.0,
   (aPosition.y-${EYE_HEIGHT}.0)*focal/540.0+uCamera.y*depth);
 gl_Position=vec4(clip,depth*uCamera.w-${2*FAR*NEAR/(FAR-NEAR)},depth);
 vPosition=aPosition;
 vUV=aUV;
 vColor=aColor;
}`;
const fragmentSource=`#version 300 es
precision highp float;
uniform sampler2D uTexture;
uniform sampler2D uClouds;
uniform vec4 uCamera;
uniform bool uSky;
uniform bool uReflect;
uniform float uCloudScroll;
uniform bool uIntensity;
uniform bool uSnowBase;
uniform bool uFlame;
uniform float uTime;
in vec3 vPosition;
in vec2 vUV;
in vec4 vColor;
out vec4 oColor;

vec3 skyColor(vec3 direction){
 // Gold's stage initializer supplies black and burnt orange for the I8 cloud pass.
 float elevation=max(0.0,direction.y+0.19);
 vec2 uv=vec2(direction.x*1.05,elevation*2.2)+vec2(uCloudScroll,0.12);
 float cloud=texture(uClouds,uv).r;
 vec3 shade=mix(vec3(0.04,0.022,0.035),vec3(0.24,0.075,0.034),exp(-3.8*elevation));
 vec3 light=mix(vec3(0.54,0.18,0.065),vec3(0.92,0.37,0.12),exp(-3.5*elevation));
 return mix(shade,light,smoothstep(0.08,0.92,cloud));
}
void main(){
 if(uFlame){
  float h=1.0-vUV.y;
  float phase=uTime+vPosition.x*.027;
  float sway=sin(phase*4.2+h*8.0)*.055*h+sin(phase*7.1-h*13.0)*.025;
  float x=abs(vUV.x-.5-sway);
  float ripple=sin(h*31.0-phase*12.0)*.018+sin(h*57.0+phase*9.0)*.01;
  float width=.34*pow(max(0.0,1.0-h),.78)+ripple;
  float edge=1.0-smoothstep(width-.055,width+.025,x);
  float height=.82+.09*sin(phase*6.7)+.045*sin(phase*11.3);
  float alpha=edge*(1.0-smoothstep(height-.08,height,h))*smoothstep(0.0,.06,h);
  if(alpha<.015)discard;
  float core=1.0-smoothstep(.025,.18,x+h*.12);
  vec3 fire=mix(vec3(1.0,.13,.012),vec3(1.0,.63,.055),core);
  fire=mix(fire,vec3(1.0,.94,.48),core*(1.0-h)*.7);
  oColor=vec4(fire,alpha*.88);
  return;
 }
 if(uSky){
  vec2 ndc=gl_FragCoord.xy/vec2(960.0,720.0)*2.0-1.0;
  vec3 ray=normalize(vec3(ndc.x*720.0,(ndc.y-uCamera.y)*540.0,-uCamera.z));
  oColor=vec4(skyColor(ray),1.0);
  return;
 }
 vec4 texel=texture(uTexture,vUV);
 if(uIntensity)texel.a=1.0;
 if(texel.a<0.5)discard;
 vec3 color=texel.rgb*vColor.rgb;
 // Blend a panorama’s foothills into the surrounding pale snow.
 if(uSnowBase)color=mix(color,vec3(0.84,0.92,0.99),smoothstep(0.75,1.0,vUV.y));
 vec3 normal=cross(dFdx(vPosition),dFdy(vPosition));
 // Only the fight platform catches this sheen. Keep railings and scenery matte.
 if(uReflect&&abs(normal.y)>0.99*length(normal)&&abs(vPosition.y)<0.1&&
    all(lessThan(abs(vPosition.xz),vec2(451.0)))){
  vec3 ray=normalize(vPosition-vec3(uCamera.x,${EYE_HEIGHT}.0,${DISTANCE}.0));
  vec3 reflected=reflect(ray,vec3(0.0,1.0,0.0));
  float sheen=mix(0.09,0.26,pow(1.0-reflected.y,3.0));
  color=mix(color,skyColor(reflected),sheen);
 }
 oColor=vec4(color,1.0);
}`;

function shader(gl,type,source){
 const handle=gl.createShader(type);
 gl.shaderSource(handle,source);
 gl.compileShader(handle);
 if(!gl.getShaderParameter(handle,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(handle));
 return handle;
}
function texture(gl,source,batch){
 const wrap=[gl.REPEAT,gl.MIRRORED_REPEAT,gl.CLAMP_TO_EDGE,gl.CLAMP_TO_EDGE];
 const handle=gl.createTexture();
 gl.bindTexture(gl.TEXTURE_2D,handle);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap[batch.wrapS]);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,wrap[batch.wrapT]);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.generateMipmap(gl.TEXTURE_2D);
 return handle;
}

class MeshStage extends KIVideoStage{
 async load(){
  try{
   const modelUrl=new URL(encodeURI(this.definition.model),document.baseURI);
   const response=await fetch(modelUrl,{signal:this.controller.signal});
   if(!response.ok)throw Error('Stage model HTTP '+response.status);
   const data=await response.json();
   if(data.version!==1||!Array.isArray(data.batches)||!data.batches.length)throw Error('Invalid stage model');
   const images=new Map();
   try{
    const names=new Set(data.batches.map(batch=>batch.texture).filter(Boolean));
    for(const name of names)if(!/^[\w-]+\.png$/i.test(name))throw Error('Invalid stage material path');
    const results=await Promise.allSettled([...names].map(async name=>{
     const r=await fetch(new URL(name,modelUrl),{signal:this.controller.signal});
     if(!r.ok)throw Error('Stage material HTTP '+r.status);
     images.set(name,await createImageBitmap(await r.blob()));
    }));
    const failure=results.find(result=>result.status==='rejected');
    if(failure)throw failure.reason;
    if(!this.disposed)this.build(data.batches,images);
   }finally{for(const image of images.values())image.close();}
  }catch(error){
   this.freeModel();
   if(!this.disposed){
    console.warn('Stage model unavailable for '+this.definition.name,error);
    await super.load();
   }
  }
  return this;
 }
 build(batches,images){
  // Widescreen (native-stage.js widescreen): the same camera drawn 16:9 (1280 x 720 into the full 1920-wide view), so
  // the model shows more of the room either side
  this.wide=!!globalThis.KINativeStage?.widescreen?.();
  this.canvas=Object.assign(document.createElement('canvas'),{width:this.wide?1280:960,height:720});
  const gl=this.meshGL=this.canvas.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:true});
  if(!gl)throw Error('WebGL2 is required for stage meshes');
  const program=gl.createProgram();
  const vs=shader(gl,gl.VERTEX_SHADER,this.wide?vertexSource.replace('focal/720.0','focal/960.0'):vertexSource),fs=shader(gl,gl.FRAGMENT_SHADER,fragmentSource);
  gl.attachShader(program,vs);
  gl.attachShader(program,fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  this.cameraUniform=gl.getUniformLocation(program,'uCamera');
  this.intensityUniform=gl.getUniformLocation(program,'uIntensity');
  this.snowBaseUniform=gl.getUniformLocation(program,'uSnowBase');
  this.flameUniform=gl.getUniformLocation(program,'uFlame');
  this.timeUniform=gl.getUniformLocation(program,'uTime');
  this.skyUniform=gl.getUniformLocation(program,'uSky');
  this.reflectUniform=gl.getUniformLocation(program,'uReflect');
  this.scrollUniform=gl.getUniformLocation(program,'uCloudScroll');
  this.clouds=this.definition.id===GOLD_DOJO&&images.get(GOLD_CLOUDS)
   ?texture(gl,images.get(GOLD_CLOUDS),{wrapS:0,wrapT:0}):null;
  gl.uniform1i(gl.getUniformLocation(program,'uClouds'),this.clouds?1:0);
  gl.uniform1i(this.reflectUniform,this.clouds?1:0);
  if(this.clouds){
   gl.activeTexture(gl.TEXTURE1);
   gl.bindTexture(gl.TEXTURE_2D,this.clouds);
   gl.activeTexture(gl.TEXTURE0);
  }

  const data=new Float32Array(batches.reduce((size,batch)=>size+batch.vertices.length,0));
  const white=new ImageData(new Uint8ClampedArray([255,255,255,255]),1,1);
  let offset=0;
  this.batches=batches.map(batch=>{
   if(batch.vertices.length%27||!batch.vertices.every(Number.isFinite))throw Error('Invalid stage vertices');
   const start=offset/9;
   data.set(batch.vertices,offset);
   for(let i=offset;i<offset+batch.vertices.length;i+=9){
    for(let c=5;c<9;c++)data[i+c]/=255;
   }
   offset+=batch.vertices.length;
   return {start,count:batch.vertices.length/9,texture:texture(gl,images.get(batch.texture)||white,batch),intensity:batch.intensity,snowBase:batch.snowBase===true,flame:batch.effect==='flame'};
  });
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
  for(const [location,size,offset] of [[0,3,0],[1,2,12],[2,4,20]]){
   gl.enableVertexAttribArray(location);
   gl.vertexAttribPointer(location,size,gl.FLOAT,false,36,offset);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.clearColor(.23,.28,.34,1);
  this.output=Object.assign(document.createElement('canvas'),{width:this.canvas.width,height:this.canvas.height});
  this.outputContext=this.output.getContext('2d');
 }
 view(){
  const view=super.view();
  if(!this.meshGL)return view;
  view.point=(x,y,z)=>this.point(view,x,y,z);
  view.project=i=>{
   const a=this.actors?.[i];
   if(!a)return null;
   const pos=this.point(view,a.read(4,4)|0,a.read(12,4)|0,a.read(8,4)|0);
   return {...pos,floor:this.point(view,a.read(4,4)|0,0,a.read(8,4)|0).y};
  };
  return view;
 }
 point(view,x,y,z){
  const depth=DISTANCE-z/256*MODEL_UNITS;
  const scale=view.scale*DISTANCE/Math.max(NEAR,depth);
  const eye=EYE_HEIGHT/MODEL_UNITS;
  return {x:960+(x/256-view.center)*scale,
   y:view.floor+eye*(scale-view.scale)-y/256*scale,scale};
 }
 reset(actors,frame){this.actors=actors;return super.reset(actors,frame);}
 advance(actors,frame){this.actors=actors;return super.advance(actors,frame);}
 prepare(gl){if(this.meshGL)this.draw(gl);else super.prepare(gl);}
 draw(gl){
  if(!this.meshGL)return super.draw(gl);
  const view=this.view();
  const focal=view.scale*DISTANCE/MODEL_UNITS;
  const scroll=this.clouds?(Math.floor((this.clock||0)/8)*8*.00024+view.center*.00045)%1:0;
  const fire=this.batches.some(batch=>batch.flame)?(this.clock||0):0;
  const key=[view.center,view.floor,focal,scroll,fire].join(',');
  if(key!==this.drawKey){
   const mesh=this.meshGL;
   mesh.clear(mesh.COLOR_BUFFER_BIT|mesh.DEPTH_BUFFER_BIT);
   mesh.uniform1f(this.timeUniform,(this.clock||0)/60);
   mesh.uniform4f(this.cameraUniform,view.center*MODEL_UNITS,
    (540-view.floor+EYE_HEIGHT*focal/DISTANCE)/540,focal,(FAR+NEAR)/(FAR-NEAR));
   if(this.clouds){
    mesh.uniform1f(this.scrollUniform,scroll);
    mesh.uniform1i(this.skyUniform,1);
    mesh.depthMask(false);
    mesh.drawArrays(mesh.TRIANGLES,0,3);
    mesh.depthMask(true);
    mesh.uniform1i(this.skyUniform,0);
   }
   for(const batch of this.batches){
    mesh.uniform1i(this.flameUniform,batch.flame?1:0);
    if(batch.flame){mesh.enable(mesh.BLEND);mesh.blendFunc(mesh.SRC_ALPHA,mesh.ONE_MINUS_SRC_ALPHA);mesh.depthMask(false);}
    mesh.bindTexture(mesh.TEXTURE_2D,batch.texture);
    mesh.uniform1i(this.intensityUniform,batch.intensity?1:0);
    mesh.uniform1i(this.snowBaseUniform,batch.snowBase?1:0);
    mesh.drawArrays(mesh.TRIANGLES,batch.start,batch.count);
    if(batch.flame){mesh.disable(mesh.BLEND);mesh.depthMask(true);}
   }
   mesh.uniform1i(this.flameUniform,0);
   this.outputContext.drawImage(this.canvas,0,0);
   if(this.texture)gl.updateTexture(this.texture,this.output);
   else{this.texture=gl.texture(this.output);this.gl=gl;}
   this.drawKey=key;
  }
  if(this.wide)gl.draw(this.texture,0,this.shakeY||0,1920,HEIGHT,{add:false,filter:true});else gl.draw(this.texture,LEFT,this.shakeY||0,WIDTH,HEIGHT,{add:false,filter:true});
  return view;
 }
 // Widescreen: the model fills the 16:9 view itself (draw), nothing more to add
 hasSides(){return !!(this.meshGL&&this.wide);}
 drawSides(){}
 freeModel(){
  this.meshGL?.getExtension('WEBGL_lose_context')?.loseContext();
  this.canvas=this.meshGL=this.output=this.outputContext=this.batches=this.clouds=null;
 }
 release(){if(this.disposed)return;super.release();this.freeModel();this.actors=null;}
}
globalThis.KIMeshStage=MeshStage;
})();
