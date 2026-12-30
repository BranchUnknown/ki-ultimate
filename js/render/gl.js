// WebGL2 sprite renderer: every image is a GPU texture, drawn as a quad with a per-draw tint / flash / alpha and
// a blend mode (normal or additive). The CPU only fills a small vertex buffer per frame.
(function () {
  'use strict';
  const VS = `#version 300 es
  in vec2 aPos; in vec2 aUV; in vec4 aTint; in vec4 aFlash;
  uniform vec2 uView;
  out vec2 vUV; out vec4 vTint; out vec4 vFlash;
  void main() {
    vUV = aUV; vTint = aTint; vFlash = aFlash;
    gl_Position = vec4(aPos.x / uView.x * 2.0 - 1.0, 1.0 - aPos.y / uView.y * 2.0, 0.0, 1.0);
  }`;
  // tint multiplies, flash mixes towards a colour (hit flash, Shadow glow): rgb = mix(c * tint, flash.rgb, flash.a)
  // Sprite filters (uFilter), for both original and 4x art:
  //   1 smooth: edge-preserving (bilateral) 3x3 (wide taps) - irons out blotches / ringing inside a surface, keeps outlines
  //   2 soft:   the same plus a light Gaussian blur on top (closer to the original's soft pre-rendered look)
  //   3 edge smooth: filters premultiplied colour and alpha across the output pixel footprint
  const FS = `#version 300 es
  precision highp float; precision highp int;
  uniform sampler2D uTex;
  uniform sampler2D uRampTex; uniform int uRamp; uniform int uRampFade; uniform float uIndexDiv; uniform int uIndexAlpha;
  uniform int uFilter; uniform vec4 uSampleBounds; uniform vec2 uTexel; uniform float uSigma;
  uniform int uPulsePixel;
  uniform int uOrMask; uniform vec4 uOrRect; uniform vec2 uView;
  uniform ivec2 uAppearance;
  uniform int uArt;
  uniform vec4 uRecolor[16]; uniform int uRecolorN;   // Lab › Palette Studio swaps (js/data/customization.js)
  uniform float uMetalTime;
  uniform float uCrtCurve;
  uniform vec4 uHeat; uniform vec2 uHeatBounds;
  in vec2 vUV; in vec4 vTint; in vec4 vFlash;
  out vec4 o;
  // Palette Studio: the first swap that takes the colour recolours it. Hue swaps (a.w 1): the hue band (and saturation
  // floor) moves to the new hue, keeping its spread around the band; saturation / brightness scaled. Grey swaps (a.w 2):
  // pixels below a saturation ceiling within a brightness range become the new hue at a set saturation, brightness
  // scaled. Same maths as KICustomization.recolourPixel.
  vec3 hsvOf(vec3 c){float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b)),d=mx-mn,h=0.0;
    if(d>1e-6)h=mx==c.r?mod((c.g-c.b)/d+6.0,6.0):mx==c.g?(c.b-c.r)/d+2.0:(c.r-c.g)/d+4.0;
    return vec3(h/6.0,mx>0.0?d/mx:0.0,mx);}
  vec3 rgbOf(vec3 c){vec3 k=clamp(abs(mod(fract(c.x)*6.0+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0);return c.z*mix(vec3(1.0),k,c.y);}
  vec3 recolour(vec3 q){vec3 c=hsvOf(q);
    for(int i=0;i<8;i++){if(i>=uRecolorN)break;vec4 a=uRecolor[i*2],b=uRecolor[i*2+1];
      if(a.w>1.5){float g=smoothstep(a.x-.03,a.x,c.z)*(1.0-smoothstep(a.y,a.y+.03,c.z))*(1.0-smoothstep(a.z-.02,a.z+.06,c.y));
        if(g<=0.0)continue;return mix(q,rgbOf(vec3(b.x,b.y,min(1.0,c.z*b.z))),g);}
      float d=c.x-a.x;d-=floor(d+.5);float w=(1.0-smoothstep(a.y,a.y+.04,abs(d)))*smoothstep(a.z-.06,a.z+.02,c.y);
      if(w<=0.0)continue;return mix(q,rgbOf(vec3(b.x+d,min(1.0,c.y*b.y),min(1.0,c.z*b.z))),w);}
    return q;}
  // Transform source texels before filtering to keep red fabric out of the gold trim.
  vec4 outfit(vec4 c) {
    if (c.a <= 0.0) return c;
    vec3 q=c.rgb/c.a;
    if (uAppearance.x == 5) {
      float cloth=smoothstep(.015,.08,min(q.r,q.b)-q.g);
      q=mix(q,min(vec3(1.0),vec3(q.g*.7+.025,q.r*.85+.025,q.b*1.12+.025)),cloth);
    }
    if (uAppearance.x == 6) {
      float cloth=smoothstep(.008,.05,min(q.r,q.b)-q.g);
      q=mix(q,vec3(q.g*.8,q.b*.95,q.r*.6),cloth);
    }
    if (uAppearance.x == 7) {
      float cloth=smoothstep(.06,.2,q.b-max(q.r,q.g));
      q=mix(q,vec3(q.r,q.b*.9,q.g*.65),cloth);
    }
    return vec4(q*c.a,c.a);
  }
  vec4 indexed(ivec2 p) {
    ivec2 size = textureSize(uTex, 0);
    vec4 s = texelFetch(uTex, clamp(p, ivec2(0), size-1), 0);
    int index = int(round(s.r * 255.0 / uIndexDiv)) + 31 - uRampFade;
    float alpha = uIndexAlpha == 1 ? s.g : s.a;
    return vec4(texelFetch(uRampTex, ivec2(index, uRamp), 0).rgb * alpha, alpha);
  }
  vec4 outfitTexel(ivec2 p) {
    ivec2 size=textureSize(uTex,0);
    return outfit(uRamp < 0 ? texelFetch(uTex,clamp(p,ivec2(0),size-1),0) : indexed(p));
  }
  vec4 sprite(vec2 uv) {
    if (uAppearance.x >= 5 && uAppearance.x <= 7) {
      vec2 p=clamp(uv,uSampleBounds.xy,uSampleBounds.zw)*vec2(textureSize(uTex,0))-0.5;
      ivec2 i=ivec2(floor(p));
      vec2 f=fract(p);
      return mix(mix(outfitTexel(i),outfitTexel(i+ivec2(1,0)),f.x),
        mix(outfitTexel(i+ivec2(0,1)),outfitTexel(i+ivec2(1,1)),f.x),f.y);
    }
    if (uRamp < 0) return texture(uTex, clamp(uv,uSampleBounds.xy,uSampleBounds.zw));
    // Interpolate colours after palette lookup; interpolating indices invents ramp entries.
    vec2 p = uv * vec2(textureSize(uTex, 0)) - 0.5, f = fract(p);
    ivec2 i = ivec2(floor(p));
    return mix(mix(indexed(i), indexed(i+ivec2(1,0)), f.x),
      mix(indexed(i+ivec2(0,1)), indexed(i+ivec2(1,1)), f.x), f.y);
  }
  vec4 bilateral(vec2 uv, float rad) {
    vec4 c0 = sprite(uv), sum = vec4(0.0); float ws = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {      // 3x3 taps spread 1.5 texels: cheap
      vec2 d = vec2(float(x), float(y)) * 1.5;
      vec4 s = sprite(uv + d * uTexel * rad);
      vec3 dc = s.rgb - c0.rgb; float da = s.a - c0.a;
      float w = exp(-dot(d, d) / 4.5) * exp(-(dot(dc, dc) + da * da) / (2.0 * uSigma * uSigma));
      sum += s * w; ws += w;
    }
    return sum / ws;
  }
  void main() {
    if (uCrtCurve > 0.0) {
      vec2 p = vUV * 2.0 - 1.0;
      vec2 curved = p * (1.0 + uCrtCurve * p.yx * p.yx);
      vec2 edge = 1.0 - abs(curved);
      vec2 coverage = smoothstep(-fwidth(curved), fwidth(curved), edge);
      vec2 uv = mix(uSampleBounds.xy, uSampleBounds.zw, curved * 0.5 + 0.5);
      o = vec4(texture(uTex, uv).rgb * coverage.x * coverage.y, 1.0);
      return;
    }
    if (uHeat.y > 0.0) {
      // Refract the already-drawn background horizontally; actors and HUD follow this pass.
      float row = (1.0-vUV.y)*uView.y;
      float height = clamp((row-uHeat.z)/uHeat.w,0.0,1.0);
      float wave = sin(row*.055-uHeat.x*1.7) + .45*sin(row*.113+uHeat.x);
      vec2 uv = vec2(clamp(vUV.x+wave*uHeat.y*(.2+.8*height)/uView.x,uHeatBounds.x,uHeatBounds.y),vUV.y);
      o = texture(uTex,uv); return;
    }
    if (uOrMask != 0) {
      vec4 base = texture(uTex, vUV);
      vec2 uv = (vec2(vUV.x, 1.0-vUV.y)*uView-uOrRect.xy)/uOrRect.zw;
      ivec2 size = textureSize(uRampTex, 0), at = clamp(ivec2(floor(uv*vec2(size))), ivec2(0), size-1);
      ivec3 mask = ivec3(round(texelFetch(uRampTex, at, 0).rgb*31.0));
      if (all(equal(mask, ivec3(0)))) { o=base; return; }
      ivec3 source = ivec3(round(base.rgb*31.0));
      vec3 masked = vec3(source | mask)/31.0;
      o=vec4(uArt != 0 ? vec3(dot(masked, vec3(.299,.587,.114))) : masked, 1.0); return;
    }
    if (uPulsePixel >= 0) {
      ivec3 q = ivec3(round(texture(uTex, vUV).rgb * 31.0));
      int source = q.r | (q.g << 5) | (q.b << 10);
      if (uArt != 0) {
        vec3 colour = vec3(uPulsePixel & 31, (uPulsePixel >> 5) & 31, (uPulsePixel >> 10) & 31)/31.0;
        o = vec4(min(vec3(1.0), vec3(q)/31.0 + dot(colour, vec3(.299,.587,.114))), 1.0);
        return;
      }
      int sum = source + uPulsePixel;
      int carry = (source ^ uPulsePixel ^ sum) & 33824;
      int pixel = sum | (carry - (carry >> 5));
      o = vec4(vec3(pixel & 31, (pixel >> 5) & 31, (pixel >> 10) & 31) / 31.0, 1.0);
      return;
    }
    vec4 c;
    if (uFilter == 1) c = bilateral(vUV, 1.0);
    else if (uFilter == 2) c = mix(bilateral(vUV, 1.5), (sprite(vUV + vec2(uTexel.x, 0.0)) + sprite(vUV - vec2(uTexel.x, 0.0)) +
      sprite(vUV + vec2(0.0, uTexel.y)) + sprite(vUV - vec2(0.0, uTexel.y))) * 0.25, 0.35);
    else if (uFilter == 3) {
      // Smooth premultiplied colour and alpha across the output pixel footprint.
      vec2 d = max(uTexel * 1.25, fwidth(vUV) * 0.85);
      vec4 avg = sprite(vUV) * 4.0;
      avg += (sprite(vUV+vec2(d.x,0.0))+sprite(vUV-vec2(d.x,0.0)) + sprite(vUV+vec2(0.0,d.y))+sprite(vUV-vec2(0.0,d.y))) * 2.0;
      avg += sprite(vUV+d)+sprite(vUV-d)+sprite(vUV+vec2(d.x,-d.y))+sprite(vUV+vec2(-d.x,d.y));
      c = mix(bilateral(vUV,1.0),avg / 16.0,0.85);
    }
    else c = sprite(vUV);                        // premultiplied
    // flash.r < 0: greyscale (KI1 Spinal's morph draws the opponent through the grey palette 67)
    vec3 base = vFlash.r < -0.5 && vFlash.r > -1.5 ? vec3(dot(c.rgb, vec3(0.299, 0.587, 0.114))) : c.rgb;
    // Ultimate cosmetic palette maps. Operate on unpremultiplied sprite
    // colours, then restore alpha; source palettes/ramp lookup happen first.
    if (c.a > 0.0 && (uAppearance.x != 0 || uAppearance.y != 0)) {
      vec3 q = base / c.a; vec3 sourceColour=q;
      float l = clamp(dot(q, vec3(.299,.587,.114)), 0.0, 1.0);
      if (uAppearance.x == 1 || uAppearance.x == 2) {
        // Preserve the opaque shaded body, with most reflection at the silhouette
        // and hard changes in the source shading. Broad moving bands cross the metal.
        vec2 d = uTexel*2.0;
        vec4 a = sprite(vUV-vec2(d.x,0)), b = sprite(vUV+vec2(d.x,0));
        vec4 c0 = sprite(vUV-vec2(0,d.y)), e = sprite(vUV+vec2(0,d.y));
        vec3 lum = vec3(.299,.587,.114);
        vec2 slope = vec2(dot(b.rgb/max(b.a,.001)-a.rgb/max(a.a,.001),lum),
                          dot(e.rgb/max(e.a,.001)-c0.rgb/max(c0.a,.001),lum));
        float rim = 1.0-min(min(a.a,b.a),min(c0.a,e.a));
        float edge = clamp(rim*.9+length(slope)*1.3,0.0,1.0);
        float band = vUV.y*8.0+vUV.x*2.3+l*.5-uMetalTime*.014;
        float sweep = pow(.5+.5*sin(band),16.0);
        float metal = clamp(.12+.45*l+.33*edge,0.0,1.0);
        metal = mix(metal,.94+.06*l,sweep*.94);
        q = uAppearance.x == 1 ? vec3(metal) : metal*vec3(1.0,.75,.24);
      }
      if (uAppearance.x == 3 && sourceColour.g > sourceColour.r*.9 && sourceColour.g > sourceColour.b*1.4) {
        // SNES v1.1 ROM file offset 0x2369, CGRAM 9 in
        // logs/ppu/eyedol_mirror_match.cgram. Resample its skin ramp over
        // the arcade olive costume's shading; this is a palette adaptation.
        const vec3 green[7] = vec3[7](vec3(0,0,0),vec3(0,3,0),vec3(5,9,3),vec3(8,14,6),vec3(13,19,9),vec3(16,22,11),vec3(18,24,13));
        float ramp = clamp(l*8.0,0.0,6.0); int slot = min(5,int(floor(ramp)));
        q = mix(green[slot],green[slot+1],ramp-float(slot))/31.0;
      }
      if (uAppearance.x == 4) {
        // Ultimate Ladder rival projectiles: the shot's own shading on a green ramp; the brightest cores stay near white.
        q = vec3(l*.42, min(1.0, l*1.3+.06), l*.3);
        q = mix(q, vec3(.86,1.0,.84), smoothstep(.78,1.0,l)*.7);
      }
      if (uAppearance.y == 1) q = 1.0-q;
      if (uAppearance.y == 4) {
        // Toxic shadow (Ultimate Ladder boss Eyedol): the body's shading on a glowing green ramp, the brightest cores near white.
        q = vec3(l*.30, min(1.0, l*1.55+.10), l*.22);
        q = mix(q, vec3(.82,1.0,.78), smoothstep(.72,1.0,l)*.6);
      }
      if (uAppearance.y == 5) {
        // its aura: the baked purple shadow-aura atlas re-lit green from its own brightness
        q = vec3(.22,1.0,.30) * max(q.r, max(q.g, q.b));
      }
      if (uAppearance.y == 3) {
        // Ultimate Ladder boss stages (toneRect / forceTone): the stage art, not inverted, contrast pushed hard onto a
        // purple / green scale: shadows near black, the dark bulk deep purple, highlights and light sources toxic green,
        // so the cyan Rift Storm reads on top.
        float v = dot(q, vec3(.299,.587,.114)), t = clamp((v-.3)*2.6+.5, 0.0, 1.0);
        vec3 tone = t < .5 ? mix(vec3(.02,0.0,.05), vec3(.33,.05,.53), t*2.0) : mix(vec3(.33,.05,.53), vec3(.35,.95,.30), smoothstep(.5,1.0,t));
        q = clamp(mix(tone, q*tone*1.6, .15), 0.0, 1.0);
      }
      if (uAppearance.y == 2) {
        // Warm source skin tones become purple; clothing stays charcoal.
        float skin = smoothstep(.015,.12,sourceColour.r-sourceColour.b) * smoothstep(-.02,.1,sourceColour.r-sourceColour.g);
        q = mix(vec3(l*.28),vec3(.48,.12,.68)*(.25+.75*l),skin);
      }
      base = q*c.a;
    }
    if (uRecolorN > 0 && c.a > 0.0) base = recolour(base / c.a) * c.a;
    // flash.r < -1.5: Finisher editor "Iced over" (native-launch.js frost): flash.g is the frost front, the fraction of
    // the sprite from its bottom edge that is ice. Shading maps onto a deep-blue to white ice ramp, with a bright rim
    // at the front while it climbs.
    if (vFlash.r < -1.5 && c.a > 0.0) {
      float l = clamp(dot(base / c.a, vec3(.299,.587,.114)), 0.0, 1.0), up = 1.0 - vUV.y, front = vFlash.g * 1.08;
      float frozen = 1.0 - smoothstep(front - .06, front, up);
      vec3 ice = mix(vec3(.13,.22,.36), vec3(.84,.93,1.0), smoothstep(.0, .5, l)) + vec3(.16,.14,.1) * pow(l, 2.5);
      float rim = vFlash.g < 1.0 ? (1.0 - smoothstep(0.0, .05, abs(up - front + .03))) * .6 : 0.0;
      base = mix(base, (min(ice, 1.0) + rim) * c.a, frozen);
    }
    vec3 rgb = mix(base * vTint.rgb, max(vFlash.rgb, 0.0) * c.a, vFlash.a);
    // Only red pixels sourced from the blood effect retain their colour.
    if (uArt != 0 && !(uArt == 2 && rgb.r > rgb.g * 1.25 && rgb.r > rgb.b * 1.25))
      rgb = vec3(dot(rgb, vec3(.299,.587,.114)));
    o = vec4(rgb, c.a) * vTint.a;
  }`;
  const WHITE_TINT=[1,1,1,1],NO_FLASH=[0,0,0,0],GRAY_FLASH=[-1,0,0,0];
  function vertex(d,i,x,y,u,v,t,f){d[i++]=x;d[i++]=y;d[i++]=u;d[i++]=v;d[i++]=t[0];d[i++]=t[1];d[i++]=t[2];d[i++]=t[3];d[i++]=f[0];d[i++]=f[1];d[i++]=f[2];d[i++]=f[3];return i;}
  const FLOATS = 12;          // x y u v r g b a fr fg fb fa
  const MAXQ = 4096;

  class GL {
    constructor(canvas) {
      // high-performance asks a laptop for its discrete GPU; antialias (MSAA on the quad edges) is the Hardware Settings toggle
      const gl = canvas.getContext('webgl2', { alpha: false, antialias: GL.msaa(), premultipliedAlpha: true, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 is not available in this browser');
      this.gl = gl; this.canvas = canvas;
      const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
      const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      this.prog = p; gl.useProgram(p);
      this.uPulsePixel=gl.getUniformLocation(p,'uPulsePixel');gl.uniform1i(this.uPulsePixel,-1);
      this.uOrMask=gl.getUniformLocation(p,'uOrMask');this.uOrRect=gl.getUniformLocation(p,'uOrRect');gl.uniform1i(this.uOrMask,0);
      this.uHeat=gl.getUniformLocation(p,'uHeat');this.uHeatBounds=gl.getUniformLocation(p,'uHeatBounds');gl.uniform4f(this.uHeat,0,0,0,1);
      this.uSampleBounds=gl.getUniformLocation(p,'uSampleBounds');gl.uniform4f(this.uSampleBounds,0,0,1,1);this.sampleBounds=null;
      this.uMetalTime=gl.getUniformLocation(p,'uMetalTime');
      this.uCrtCurve=gl.getUniformLocation(p,'uCrtCurve');
      this.uArt=gl.getUniformLocation(p,'uArt');
      this.uAppearance=gl.getUniformLocation(p,'uAppearance');this.uRecolor=gl.getUniformLocation(p,'uRecolor');this.uRecolorN=gl.getUniformLocation(p,'uRecolorN');this.recolor=null;this.finish=0;this.skin=0;
      this.uView = gl.getUniformLocation(p, 'uView');
      this.uRampTex=gl.getUniformLocation(p,'uRampTex');this.uRamp=gl.getUniformLocation(p,'uRamp');this.uRampFade=gl.getUniformLocation(p,'uRampFade');this.uIndexAlpha=gl.getUniformLocation(p,'uIndexAlpha');gl.uniform1i(this.uIndexAlpha,0);this.indexAlpha=0;this.uIndexDiv=gl.getUniformLocation(p,'uIndexDiv');gl.uniform1f(this.uIndexDiv,8);this.indexDiv=8;gl.uniform1i(this.uRampTex,1);gl.uniform1i(this.uRamp,-1);this.palette=null;this.ramp=-1;this.fade=0;
      this.uFilter = gl.getUniformLocation(p, 'uFilter'); this.uTexel = gl.getUniformLocation(p, 'uTexel'); this.uSigma = gl.getUniformLocation(p, 'uSigma');
      this.filter = 0;          // draws with { filter: true }: 0 off, 1 smooth, 2 soft, 3 edge smooth
      this.fl = 0;
      this.data = new Float32Array(MAXQ * 6 * FLOATS); this.n = 0; this.tex = null; this.add = false;
      this.vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
      const at = (name, size, off) => { const l = gl.getAttribLocation(p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, FLOATS * 4, off * 4); };
      at('aPos', 2, 0); at('aUV', 2, 2); at('aTint', 4, 4); at('aFlash', 4, 8);
      gl.enable(gl.BLEND);
      this.white = this.texture(new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1));
      this.w = canvas.width; this.h = canvas.height;
      // which GPU drives WebGL (a software renderer like SwiftShader makes the sprites very slow)
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      this.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      this.software = /swiftshader|software|llvmpipe|basic render/i.test(this.renderer || '');
      this.api = 'WebGL 2'; this.msaa = !!gl.getContextAttributes()?.antialias; this.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      this.vendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
      this.api = 'WebGL 2'; this.msaa = !!gl.getContextAttributes()?.antialias; this.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      this.vendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    }
    texture(src, o = {}) {
      const gl = this.gl, t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !o.premultiplied);   // o.premultiplied: the data already is (additive texels keep colour at alpha 0)   // canvases / ImageData; ImageBitmaps come premultiplied
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);if (o.premultiplied) gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return { t, w: src.width, h: src.height };
    }
    roundParticle() {
      if (!this.particleDisc) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 32;
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.beginPath();
        context.arc(16, 16, 15, 0, Math.PI * 2);
        context.fill();
        this.particleDisc = this.texture(canvas);
      }
      return this.particleDisc;
    }
    updateTexture(tex,src,o={}) {
      this.flush();const gl=this.gl;gl.bindTexture(gl.TEXTURE_2D,tex.t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!o.premultiplied);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,src);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    }
    free(tex) { if (tex && tex.t) this.gl.deleteTexture(tex.t); }
    resize(w, h) { if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h;if(this.pulseTex)this.preparePulse(); } this.w = w; this.h = h; }
    preparePulse() {
      const gl=this.gl,w=this.canvas.width,h=this.canvas.height;if(this.pulseTex?.w===w&&this.pulseTex?.h===h)return;
      this.flush();if(!this.pulseTex)this.pulseTex={t:gl.createTexture()};const tex=this.pulseTex;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex.t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB8,w,h,0,gl.RGB,gl.UNSIGNED_BYTE,null);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);tex.w=w;tex.h=h;
    }
    // Ultimate Ladder boss stages (the shadow lords' lairs): recolour what is already on screen in a rectangle (the stage,
    // the knock-off movie picture) through the appearance shader's boss tone (skin 3), on the preloaded copy surface.
    toneRect(x,y,w,h) {
      const tex=this.pulseTex;if(!tex)return;
      this.flush();const gl=this.gl;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex.t);gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,tex.w,tex.h);
      const force=this.forceTone;this.forceTone=false;
      this.draw(tex,x,y,w,h,{sx:x/this.view[0]*tex.w,sy:(this.view[1]-y-h)/this.view[1]*tex.h,sw:w/this.view[0]*tex.w,sh:h/this.view[1]*tex.h,flipY:true,add:false,skin:'boss-tone'});
      this.flush();this.tex=null;this.forceTone=force;
    }
    pulseRect(x,y,w,h,pulse) {
      if(!pulse.add){this.mode(false);this.rect(x,y,w,h,pulse.color);return;}
      const tex=this.pulseTex;if(!tex||tex.w!==this.canvas.width||tex.h!==this.canvas.height)throw Error('Screen pulse surface was not preloaded');
      this.flush();const gl=this.gl;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex.t);gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,tex.w,tex.h);gl.uniform1i(this.uPulsePixel,pulse.pixel);
      this.draw(tex,x,y,w,h,{sx:x/this.view[0]*tex.w,sy:(this.view[1]-y-h)/this.view[1]*tex.h,sw:w/this.view[0]*tex.w,sh:h/this.view[1]*tex.h,flipY:true,add:false});this.flush();gl.uniform1i(this.uPulsePixel,-1);this.tex=null;
    }
    heatRect(x,y,w,h,phase,amplitude) {
      const tex=this.pulseTex;if(!tex||!amplitude)return;
      this.flush();const gl=this.gl;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex.t);
      gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,tex.w,tex.h);
      gl.uniform4f(this.uHeat,phase,amplitude,y,h);gl.uniform2f(this.uHeatBounds,(x+.5)/this.view[0],(x+w-.5)/this.view[0]);
      this.draw(tex,x,y,w,h,{sx:x/this.view[0]*tex.w,sy:(this.view[1]-y-h)/this.view[1]*tex.h,sw:w/this.view[0]*tex.w,sh:h/this.view[1]*tex.h,flipY:true,add:false});
      this.flush();gl.uniform4f(this.uHeat,0,0,0,1);this.tex=null;
    }
    // KI2 weather 8800F5BC/F63C sets RGB555 bits in the existing scene.
    // Reuse the preloaded full-canvas copy surface; one resident mask texture.
    orOverlay(mask,x,y,w,h){
      const tex=this.pulseTex;if(!tex||tex.w!==this.canvas.width||tex.h!==this.canvas.height)throw Error('OR overlay surface was not preloaded');
      this.flush();const gl=this.gl;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex.t);gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,tex.w,tex.h);gl.uniform4f(this.uOrRect,x,y,w,h);gl.uniform1i(this.uOrMask,1);
      this.draw(tex,x,y,w,h,{sx:x/this.view[0]*tex.w,sy:(this.view[1]-y-h)/this.view[1]*tex.h,sw:w/this.view[0]*tex.w,sh:h/this.view[1]*tex.h,flipY:true,add:false,palette:mask,ramp:-1});this.flush();gl.uniform1i(this.uOrMask,0);this.tex=null;
    }
    begin(view, clock=0, art=false) {           // view = logical size the coordinates use (e.g. 1920 x 1080)
      const gl = this.gl;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.prog); gl.bindVertexArray(this.vao);
      gl.uniform2f(this.uView, view[0], view[1]); this.view = view;
      gl.uniform1f(this.uMetalTime,clock);
      gl.disable(gl.SCISSOR_TEST);
      this.n = 0; this.tex = null; this.art=art; this.artMode=0; this.mode(false);
    }
    mode(add) {
      if (this.add === add && this.n) return;
      this.flush(); this.add = add;
      const gl = this.gl;
      if (add) gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    flush() {
      if (!this.n) return;
      this.flushes = (this.flushes || 0) + 1;     // draw calls since the last perf readout (main.js)
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex.t);
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,(this.palette||this.white).t);gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(this.uRamp,this.ramp);gl.uniform1i(this.uRampFade,this.fade);gl.uniform1f(this.uIndexDiv,this.indexDiv);gl.uniform1i(this.uIndexAlpha,this.indexAlpha);
      gl.uniform2i(this.uAppearance,this.finish,this.skin);gl.uniform1i(this.uArt,this.artMode);
      gl.uniform1i(this.uRecolorN,this.recolor?.count||0);if(this.recolor?.count)gl.uniform4fv(this.uRecolor,this.recolor);
      const bounds=this.sampleBounds;gl.uniform4f(this.uSampleBounds,bounds?.[0]??0,bounds?.[1]??0,bounds?.[2]??1,bounds?.[3]??1);
      gl.uniform1i(this.uFilter, this.fl); gl.uniform2f(this.uTexel, 1 / this.tex.w, 1 / this.tex.h); gl.uniform1f(this.uSigma, 0.14);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.n * 6 * FLOATS);
      gl.drawArrays(gl.TRIANGLES, 0, this.n * 6);
      this.n = 0;
    }
    // draw tex (or a sub-rectangle sx,sy,sw,sh of it) into the box x,y,w,h; flip = mirror horizontally
    draw(tex, x, y, w, h, o) {
      o = o || {};
      if (o.add !== undefined && o.add !== this.add) this.mode(o.add);
      const fl = o.filter ? this.filter : 0;
      const artMode=this.art?(o.blood?2:1):0;
      if(artMode!==this.artMode){this.flush();this.artMode=artMode;}
      const recolor=o.recolor||null,sampleBounds=o.sampleBounds||null,palette=o.palette||null,ramp=palette?o.ramp:-1,fade=palette?(o.fade&62)>>>1:0,indexDiv=palette&&o.indexDiv?o.indexDiv:8,indexAlpha=palette&&o.indexAlpha?1:0;
      const finish=o.finish==='silver'?1:o.finish==='gold'?2:o.finish==='snes-green'?3:o.finish==='rival-green'?4:o.finish==='jago-blue'?5:o.finish==='orchid-green'?6:o.finish==='maya-green'?7:0,skin=o.skin==='inverted'?1:o.skin==='purple'?2:o.skin==='toxic'?4:o.skin==='toxic-aura'?5:o.skin==='boss-tone'||this.forceTone&&!o.skin&&!(o.add??this.add)?3:0;   // forceTone: stage props on a toned boss stage (not additive glows)
      if (this.tex !== tex || this.fl !== fl || this.palette!==palette || this.ramp!==ramp || this.fade!==fade || this.finish!==finish || this.skin!==skin || this.recolor!==recolor || this.indexDiv!==indexDiv || this.indexAlpha!==indexAlpha || this.sampleBounds!==sampleBounds || this.n >= MAXQ) { this.flush(); this.tex = tex; this.fl = fl;this.palette=palette;this.ramp=ramp;this.fade=fade;this.finish=finish;this.skin=skin;this.recolor=recolor;this.indexDiv=indexDiv;this.indexAlpha=indexAlpha;this.sampleBounds=sampleBounds; }
      const sx = o.sx || 0, sy = o.sy || 0, sw = o.sw || tex.w, sh = o.sh || tex.h;
      let u0 = sx / tex.w, u1 = (sx + sw) / tex.w, v0 = sy / tex.h, v1 = (sy + sh) / tex.h;
      if (o.flip) { const t = u0; u0 = u1; u1 = t; }
      if (o.flipY) { const t = v0; v0 = v1; v1 = t; }
      const t = o.tint || WHITE_TINT, f = o.frost > 0 ? [-2, o.frost, 0, 0] : o.flash || (o.gray ? GRAY_FLASH : NO_FLASH);
      const d = this.data; let i = this.n * 6 * FLOATS;
      if (o.rotation) {
        const cosine = Math.cos(o.rotation), sine = Math.sin(o.rotation);
        const px = o.pivotX ?? x + w / 2, py = o.pivotY ?? y + h / 2;
        // corner offsets from the pivot (left / right, top / bottom), rotated; two triangles sharing two corners
        const l = x - px, r = x + w - px, tp = y - py, bt = y + h - py;
        i = vertex(d, i, px + l * cosine - tp * sine, py + l * sine + tp * cosine, u0, v0, t, f);
        i = vertex(d, i, px + r * cosine - tp * sine, py + r * sine + tp * cosine, u1, v0, t, f);
        i = vertex(d, i, px + l * cosine - bt * sine, py + l * sine + bt * cosine, u0, v1, t, f);
        i = vertex(d, i, px + r * cosine - tp * sine, py + r * sine + tp * cosine, u1, v0, t, f);
        i = vertex(d, i, px + r * cosine - bt * sine, py + r * sine + bt * cosine, u1, v1, t, f);
        i = vertex(d, i, px + l * cosine - bt * sine, py + l * sine + bt * cosine, u0, v1, t, f);
        this.n++;
        return;
      }
      const top=o.shearTop||0,bottom=o.shearBottom||0;
      i=vertex(d,i,x+top,y,u0,v0,t,f);i=vertex(d,i,x+w+top,y,u1,v0,t,f);i=vertex(d,i,x+bottom,y+h,u0,v1,t,f);
      i=vertex(d,i,x+w+top,y,u1,v0,t,f);i=vertex(d,i,x+w+bottom,y+h,u1,v1,t,f);vertex(d,i,x+bottom,y+h,u0,v1,t,f);
      this.n++;
    }
    drawCrtPicture(texture, x, y, width, height, sampleBounds) {
      this.flush();
      this.gl.uniform1f(this.uCrtCurve, 0.032);
      this.draw(texture, x, y, width, height, {sampleBounds});
      this.flush();
      this.gl.uniform1f(this.uCrtCurve, 0);
    }
    // clip to a rectangle given in view coordinates (null = no clipping)
    clip(r) {
      const gl = this.gl; this.flush();
      if (!r) { gl.disable(gl.SCISSOR_TEST); return; }
      const kx = this.canvas.width / this.view[0], ky = this.canvas.height / this.view[1];
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.round(r[0] * kx), Math.round(this.canvas.height - (r[1] + r[3]) * ky), Math.round(r[2] * kx), Math.round(r[3] * ky));
    }
    rect(x, y, w, h, rgba) { this.draw(this.white, x, y, w, h, { tint: rgba }); }
    subtractRect(x,y,w,h,rgba) {
      this.mode(false);this.flush();const gl=this.gl;
      gl.blendFunc(gl.ONE,gl.ONE);gl.blendEquationSeparate(gl.FUNC_REVERSE_SUBTRACT,gl.FUNC_ADD);
      this.rect(x,y,w,h,rgba);this.flush();
      gl.blendEquation(gl.FUNC_ADD);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    }
    // Alpha-aware multiply: transparent texels leave the scene untouched; color only darkens it.
    darkenDraw(tex,x,y,w,h,o={}){
      this.mode(false);this.flush();const gl=this.gl;
      gl.blendFunc(gl.DST_COLOR,gl.ONE_MINUS_SRC_ALPHA);
      this.draw(tex,x,y,w,h,{...o,add:false});this.flush();
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    }
    // dst *= texel, per channel (blend ZERO, SRC_COLOR): screen-share masks such as the announcer overlays
    multiplyDraw(tex,x,y,w,h,o={}){
      this.mode(false);this.flush();const gl=this.gl;gl.blendFunc(gl.ZERO,gl.SRC_COLOR);
      this.draw(tex,x,y,w,h,{...o,add:false});this.flush();gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    }
    end() { this.flush(); }
  }

  // MSAA (kiu.msaa, default on): only the edges of rotated quads benefit, so turning it off saves a resolve pass per frame
  GL.msaa = () => { try { return localStorage.getItem('kiu.msaa') !== 'off'; } catch { return true; } };
  GL.setMsaa = on => { try { localStorage.setItem('kiu.msaa', on ? 'on' : 'off'); } catch {} };
  // the GPU name without ANGLE's wrapper: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 3070 · Direct3D11"
  GL.shortName = full => { const m = /^ANGLE \((.*)\)$/.exec(full || ''); if (!m) return full || 'unknown'; const parts = m[1].split(', '); if (parts.length < 2) return m[1]; const card = parts[1].replace(/\s*\(0x[0-9a-f]+\)/i, '').replace(/\s+(Direct3D\d+|OpenGL|Vulkan).*$/i, ''), backend = /Direct3D\d+/i.exec(parts[1])?.[0] || parts[2] || ''; return card + (backend ? ' · ' + backend : ''); };
  // MSAA (kiu.msaa, default on): only the edges of rotated quads benefit, so turning it off saves a resolve pass per frame
  GL.msaa = () => { try { return localStorage.getItem('kiu.msaa') !== 'off'; } catch { return true; } };
  GL.setMsaa = on => { try { localStorage.setItem('kiu.msaa', on ? 'on' : 'off'); } catch {} };
  // the GPU name without ANGLE's wrapper: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 3070 · Direct3D11"
  GL.shortName = full => { const m = /^ANGLE \((.*)\)$/.exec(full || ''); if (!m) return full || 'unknown'; const parts = m[1].split(', '); if (parts.length < 2) return m[1]; const card = parts[1].replace(/\s*\(0x[0-9a-f]+\)/i, '').replace(/\s+(Direct3D\d+|OpenGL|Vulkan).*$/i, ''), backend = /Direct3D\d+/i.exec(parts[1])?.[0] || parts[2] || ''; return card + (backend ? ' · ' + backend : ''); };
  // Effects animated while drawing (menu smoke, backdrops) must not advance once per picture: a 144 Hz display draws 2.4x
  // as many as a 60 Hz one, and a browser drawing without the graphics card far fewer. GL.steps(state) says how many
  // steps of real time (60 a second unless rate says otherwise) are due since the last call on that state (1 on the first
  // call); run the effect's update that many times, then draw. A step up to 2 ms early is taken (display timing jitters),
  // so a 60 Hz display gets exactly one 60 Hz step per picture. After a stall or a hidden tab at most a quarter second is
  // caught up.
  GL.steps = (state, now = performance.now(), rate = 60) => {
    const STEP = 1000 / rate;
    if (state.stepAt === undefined) { state.stepAt = now; state.stepDebt = 0; return 1; }
    state.stepDebt += Math.min(250, Math.max(0, now - state.stepAt)); state.stepAt = now;
    const n = Math.floor((state.stepDebt + 2) / STEP); state.stepDebt -= n * STEP; return n;
  };
  // the same in sixtieths of a second, fractional, for effects that move smoothly by an amount (n * speed)
  GL.ticks = (state, now = performance.now()) => {
    const k = state.tickAt === undefined ? 1 : Math.min(15, Math.max(0, now - state.tickAt) * .06); state.tickAt = now; return k;
  };
  globalThis.KIGL = GL;
})();




