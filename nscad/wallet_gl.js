// 財布の立体を描く（WebGL2）。革の写真の質感・シボの凹凸（写真の明るさから）・影（シャドウマップ）・つや。
// 形の計算は wallet_bifold.js。ここは描くだけ。
const VS = `#version 300 es
in vec3 aP; in vec3 aN; in vec2 aU;
uniform mat4 uVP; uniform mat4 uLVP;
out vec3 vP; out vec3 vN; out vec2 vU; out vec4 vL;
void main(){ vP=aP; vN=aN; vU=aU; vL=uLVP*vec4(aP,1.0); gl_Position=uVP*vec4(aP,1.0); }`;
const FS = `#version 300 es
precision highp float;
in vec3 vP; in vec3 vN; in vec2 vU; in vec4 vL;
uniform sampler2D uTex; uniform highp sampler2DShadow uSh;
uniform int uUseTex; uniform vec3 uTint; uniform float uMm; uniform float uBump; uniform float uSpec; uniform float uGloss;
uniform vec3 uLight; uniform vec3 uCam; uniform float uShTexel; uniform float uGround; uniform float uHi;
out vec4 o;
float shadowAt(vec3 n){
  vec3 c=vL.xyz/vL.w*0.5+0.5; if(c.x<0.0||c.x>1.0||c.y<0.0||c.y>1.0) return 1.0;
  float bias=0.0006+0.0015*(1.0-max(dot(n,uLight),0.0)); float s=0.0;
  for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++) s+=texture(uSh, vec3(c.xy+vec2(x,y)*uShTexel, c.z-bias));
  return s/25.0;
}
void main(){
  vec3 N=normalize(vN); vec3 V=normalize(uCam-vP); if(dot(N,V)<0.0) N=-N;
  vec3 base=uTint;
  if(uUseTex==1){
    vec2 tc=vU/uMm; vec3 t1=texture(uTex,tc).rgb; vec2 tc2=mat2(0.8,-0.6,0.6,0.8)*tc*0.43+vec2(0.37,0.71); vec3 t2=texture(uTex,tc2).rgb; vec3 t=mix(t1,t2,0.4);
    float macro=dot(texture(uTex,tc*0.071+vec2(0.13,0.29)).rgb,vec3(0.33))-dot(texture(uTex,vec2(0.5)).rgb,vec3(0.33)); /* 大きなむら（繰り返しを目立たせない） */
    base=pow(t,vec3(2.2))*uTint*(1.0+macro*1.2);
    float h=dot(t1,vec3(0.3,0.59,0.11))*0.6+dot(t2,vec3(0.3,0.59,0.11))*0.4;
    vec3 dpx=dFdx(vP), dpy=dFdy(vP); float dhx=dFdx(h), dhy=dFdy(h);
    vec3 r1=cross(dpy,N), r2=cross(N,dpx); float det=dot(dpx,r1);
    vec3 g=sign(det)*(dhx*r1+dhy*r2); N=normalize(abs(det)*N-uBump*g);
  }
  if(uGround>0.5){ float s=shadowAt(vec3(0,0,1)); o=vec4(pow(uTint*(0.55+0.45*s),vec3(1.0/2.2)),1.0); return; }
  float sh=shadowAt(N);
  float ndl=max(dot(N,uLight),0.0);
  vec3 H=normalize(uLight+V); float sp=pow(max(dot(N,H),0.0),uGloss)*uSpec*(uGloss+8.0)/40.0;
  float fres=pow(1.0-max(dot(N,V),0.0),4.0)*0.12*uSpec;
  vec3 sky=mix(vec3(0.07,0.07,0.08),vec3(0.30,0.29,0.28),clamp(N.z*0.5+0.5,0.0,1.0));
  vec3 fillL=normalize(vec3(0.7,0.5,0.35)); float fill=max(dot(N,fillL),0.0)*0.22;
  vec3 col=base*(sky+vec3(fill)+vec3(1.15,1.08,1.0)*ndl*sh)+vec3(sp*sh+fres);
  col=mix(col,col*1.18+vec3(0.035,0.028,0.008),uHi); /* 選んだパーツを明るく */
  col=col/(col+vec3(0.85))*1.55;
  o=vec4(pow(col,vec3(1.0/2.2)),1.0);
}`;
const SVS = `#version 300 es
in vec3 aP; uniform mat4 uLVP; void main(){ gl_Position=uLVP*vec4(aP,1.0); }`;
const SFS = `#version 300 es
precision mediump float; uniform vec4 uId; out vec4 o; void main(){ o=uId; }`;

/* 行列（列優先） */
const m4mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], vn = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); }, vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function lookAt(eye, at, up) { const z = vn(vsub(eye, at)), x = vn(vcross(up, z)), y = vcross(z, x); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -vdot(x, eye), -vdot(y, eye), -vdot(z, eye), 1]; }
export function perspective(fovy, aspect, near, far) { const f = 1 / Math.tan(fovy / 2); return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]; }
export function ortho(l, r, b, t, n, f) { return [2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]; }

/** 材料の見え方。leather の色・質感は呼ぶ側が渡す（tex＝画像、tint＝色をかける）。 */
export const WALLET_MATERIALS = {
  thread: { tint: [0.80, 0.76, 0.66], spec: 0.25, gloss: 18 },
  metal: { tint: [0.78, 0.78, 0.80], spec: 2.2, gloss: 90 },
};

export function createWalletRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const prog = (vs, fs) => { const mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; }; const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
  const P = prog(VS, FS), S = prog(SVS, SFS);
  const SH = 2048, shTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SH, SH);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shTex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const textures = new Map();
  const white = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, white); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255])); /* 質感なしの材料でも 0 番に普通の画像を置く（影の画像が残っていると描けない） */
  const texFor = img => { if (!img) return null; if (textures.has(img)) return textures.get(img); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8); textures.set(img, t); return t; };
  let draws = [], ground = null, bounds = null, lastVP = null, highlight = null;
  let pickFb = null, pickW = 0, pickH = 0;
  const ensurePick = (w, h) => { if (pickFb && pickW === w && pickH === h) return; pickW = w; pickH = h; pickFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, pickFb); const c = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, c); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c); const d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d); gl.bindFramebuffer(gl.FRAMEBUFFER, null); };
  const upload = (Pa, Na, Ua) => { const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const buf = (arr, loc, size, prg) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW); const l = gl.getAttribLocation(prg, loc); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0); } return b; }; buf(Pa, 'aP', 3, P); buf(Na, 'aN', 3, P); buf(Ua, 'aU', 2, P); gl.bindVertexArray(null); const svao = gl.createVertexArray(); gl.bindVertexArray(svao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(Pa), gl.STATIC_DRAW); const l = gl.getAttribLocation(S, 'aP'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); return { vao, svao, count: Pa.length / 3 }; };

  /** mesh：bifoldMesh の戻り値。looks：mat 名 → { img, tint, mm, bump, spec, gloss } */
  function setScene(mesh, looks) {
    for (const d of draws) { gl.deleteVertexArray(d.vao); gl.deleteVertexArray(d.svao); }
    draws = mesh.groups.map(g => ({ ...upload(g.P, g.N, g.U), mat: g.mat, look: looks[g.mat] || (g.mat.startsWith('edge:') ? looks.edge : null) || looks.default }));
    bounds = mesh.bounds;
    const z = bounds.min[2] - 0.15, cx = (bounds.min[0] + bounds.max[0]) / 2, cy = (bounds.min[1] + bounds.max[1]) / 2, r = 4000;
    const gp = [cx - r, cy - r, z, cx + r, cy - r, z, cx + r, cy + r, z, cx - r, cy - r, z, cx + r, cy + r, z, cx - r, cy + r, z];
    ground = upload(gp, new Array(18).fill(0).map((_, i) => i % 3 === 2 ? 1 : 0), new Array(12).fill(0));
  }
  /** cam：{ yaw, pitch, dist, target:[x,y,z], fov }。bg：背景色、groundTint：床の色（null で床なし） */
  function render(cam, { bg = [0.105, 0.11, 0.125], groundTint = [0.016, 0.017, 0.021], light = [-0.45, -0.35, 1.0] } = {}) {
    const W = canvas.width, H = canvas.height; if (!bounds) return;
    const L = vn(light), ctr = cam.target;
    const span = Math.max(bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]) * 0.75 + 20;
    const lv = lookAt([ctr[0] + L[0] * 500, ctr[1] + L[1] * 500, ctr[2] + L[2] * 500], ctr, Math.abs(L[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1]);
    const LVP = m4mul(ortho(-span, span, -span, span, 100, 1000), lv);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, SH, SH); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(S); gl.uniform4f(gl.getUniformLocation(S, 'uId'), 1, 1, 1, 1); gl.uniformMatrix4fv(gl.getUniformLocation(S, 'uLVP'), false, LVP); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
    for (const d of draws) { gl.bindVertexArray(d.svao); gl.drawArrays(gl.TRIANGLES, 0, d.count); }
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H); gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const eye = [ctr[0] + cam.dist * cp * sy, ctr[1] - cam.dist * cp * cy, ctr[2] + cam.dist * sp];
    const VP = m4mul(perspective(cam.fov || 0.5, W / H, 5, 5000), lookAt(eye, ctr, [0, 0, 1])); lastVP = VP;
    gl.useProgram(P); const u = n => gl.getUniformLocation(P, n);
    gl.uniformMatrix4fv(u('uVP'), false, VP); gl.uniformMatrix4fv(u('uLVP'), false, LVP); gl.uniform3fv(u('uLight'), L); gl.uniform3fv(u('uCam'), eye); gl.uniform1f(u('uShTexel'), 1 / SH);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, shTex); gl.uniform1i(u('uSh'), 1); gl.uniform1i(u('uTex'), 0);
    const drawOne = (d, look, isGround) => { const t = look.img ? texFor(look.img) : null; gl.uniform1i(u('uUseTex'), t ? 1 : 0); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t || white); gl.uniform3fv(u('uTint'), look.tint || [1, 1, 1]); gl.uniform1f(u('uMm'), look.mm || 30); gl.uniform1f(u('uBump'), look.bump || 0); gl.uniform1f(u('uSpec'), look.spec ?? 0.2); gl.uniform1f(u('uGloss'), look.gloss || 20); gl.uniform1f(u('uGround'), isGround ? 1 : 0); gl.uniform1f(u('uHi'), !isGround && highlight && (d.mat === highlight || d.mat === 'edge:' + highlight) ? 1 : 0); gl.bindVertexArray(d.vao); gl.drawArrays(gl.TRIANGLES, 0, d.count); };
    if (groundTint && ground) drawOne(ground, { tint: groundTint }, true);
    for (const d of draws) drawOne(d, d.look, false);
    gl.bindVertexArray(null);
    return { eye };
  }
  /** 画面の点（canvas の画素・左上が原点）にあるパーツの材料の名前（無ければ null）。直前の render と同じ見え方で調べる */
  function pick(px, py) {
    if (!lastVP || !draws.length) return null; const W = canvas.width, H = canvas.height; ensurePick(W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pickFb); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    gl.useProgram(S); gl.uniformMatrix4fv(gl.getUniformLocation(S, 'uLVP'), false, lastVP); const uid = gl.getUniformLocation(S, 'uId');
    draws.forEach((d, i) => { const n = i + 1; gl.uniform4f(uid, (n & 255) / 255, ((n >> 8) & 255) / 255, 0, 1); gl.bindVertexArray(d.svao); gl.drawArrays(gl.TRIANGLES, 0, d.count); });
    const px4 = new Uint8Array(4); gl.readPixels(Math.round(px), Math.round(H - 1 - py), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null);
    const n = px4[0] + px4[1] * 256; return n ? draws[n - 1].mat : null;
  }
  const setHighlight = key => { highlight = key || null; };
  /** 世界の点 → 画面の画素（直前の render の向きで）。後ろ側なら null。PNG に寸法の字を書くのに使う */
  const project = p => { if (!lastVP) return null; const M = lastVP, c = [0, 1, 2, 3].map(i => M[i] * p[0] + M[4 + i] * p[1] + M[8 + i] * p[2] + M[12 + i]); if (c[3] <= 0) return null; return [(c[0] / c[3] * 0.5 + 0.5) * canvas.width, (0.5 - c[1] / c[3] * 0.5) * canvas.height]; };
  return { gl, setScene, render, pick, setHighlight, project };
}
