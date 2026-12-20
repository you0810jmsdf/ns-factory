// 文化財めぐりノート｜日本列島の文化財めぐり（神社めぐりの地図を土台にした姉妹アプリ。three.js・標高は国土地理院タイル由来の heightmap.png）
import * as THREE from './vendor/three.module.min.js';
import { stamps } from './stamps.js';
import { summarize } from './stampbook.js';
import { photos, shrink } from './photos.js';
import { makeShareImage, shareOrSave } from './share.js';
import { exportAll, importAll } from './backup.js';
import { track } from './analytics.js';   // アクセス計測（公開版だけ・見られた神社/神様/機能と言語だけ。現在地やスタンプは送らない）

// ---- 範囲（tools/build_heightmap.py と同じ値）----
const LON0 = 128.0, LON1 = 146.0, LAT0 = 30.0, LAT1 = 45.9;
const HMAX = 3776;            // 高さ画像の最大標高(m)
const W = 18;                 // 世界の幅（経度1度 = 1単位）
const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const MY0 = merc(LAT0), MY1 = merc(LAT1);

const $ = (id) => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isNarrow = () => innerWidth < 880;

// ---------- データ読み込み ----------
const [shrineData, deityData, staysData, specData, foodsData, hmImg, enData, selData] = await Promise.all([
  fetch('../bunkazai.json', { cache: 'no-cache' }).then((r) => r.json()),
  Promise.resolve({ deities: [], sources: [] }),   // 文化財めぐりには神様のデータが無い（土台の作りを保つため、空で渡す）
  // 宿の候補（楽天トラベル・アフィリエイト）。無くても地図は動く
  Promise.resolve(null),
  // 名産・お取り寄せ（楽天市場・アフィリエイト）。無くても地図は動く
  Promise.resolve(null),
  // 行ってみたい店（候補）。広告ではない（Googleマップの口コミを参考に選んだ）。無くても地図は動く
  Promise.resolve(null),
  new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data/heightmap.png'; }),
  // 英語版の訳文（日本語の記述の範囲だけを訳したもの）。無くても日本語で動く
  Promise.resolve(null),   // 英語版は、まだ無い
  // 「この社を選んだ理由」（掲載基準①②③の根拠と理由）。無くても地図は動く
  Promise.resolve(null),
]).catch((e) => { fail('データの読み込みに失敗しました。' + e); throw e; });

// ---- 言語（日本語／English）----
const LANG_KEY = 'bunkazai-note-lang';
let lang = 'ja';
try {
  const q = new URLSearchParams(location.search).get('lang');
  if (q === 'en' || q === 'ja') localStorage.setItem(LANG_KEY, q);
  lang = localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ja';
} catch (_) { /* 保存できない環境では日本語 */ }
if (!enData) lang = 'ja';
const EN = lang === 'en';
if (EN) { document.documentElement.lang = 'en'; document.title = enData.ui.title; }
const U = (k, ja) => (EN && enData.ui[k]) || ja;
const TX = (ja, en) => (EN ? en : ja);
const LG = () => (EN ? 'en' : 'ja');
const trunc = (t, n) => ((t || '').length > n ? (t || '').slice(0, n) + '…' : (t || ''));

const shrines = shrineData.shrines;
const deities = Object.fromEntries(deityData.deities.map((d) => [d.id, d]));
const staysMap = Object.fromEntries(((staysData && staysData.stays) || []).map((x) => [x.shrine_id, x.hotels || []]));
const specMap = Object.fromEntries(((specData && specData.specialties) || []).map((x) => [x.shrine_id, x]));
const selMap = (selData && selData.shrines) || {};
const foodsMap = Object.fromEntries(((foodsData && foodsData.foods) || []).map((x) => [x.shrine_id, x]));
const srcMap = Object.fromEntries((shrineData.sources || []).map((s) => [s.id, s]));
Object.assign(srcMap, Object.fromEntries((deityData.sources || []).map((s) => [s.id, s])));

function fail(msg) {
  const d = document.createElement('div');
  d.className = 'fail';
  d.innerHTML = `<p>${msg}<br><a href="./">読み込み直す</a></p>`;
  document.body.appendChild(d);
}

// ---------- 高さ画像をJS側にも持つ（光点の高さ合わせ）----------
const hmW = hmImg.naturalWidth, hmH = hmImg.naturalHeight;
const hmCanvas = document.createElement('canvas');
hmCanvas.width = hmW; hmCanvas.height = hmH;
const hmCtx = hmCanvas.getContext('2d', { willReadFrequently: true });
hmCtx.drawImage(hmImg, 0, 0);
const hmPix = hmCtx.getImageData(0, 0, hmW, hmH).data;
const H = (W * hmH) / hmW;           // 世界の奥行き
const HSCALE = 0.55;                  // 高さの強調（標高3776m = 0.55単位）

// 地形の頂点シェーダーと同じ求め方（符号化値を線形補間してから2乗）
function heightLin(u, vv) {
  const fx = Math.min(hmW - 1.001, Math.max(0, u * hmW - 0.5)), fy = Math.min(hmH - 1.001, Math.max(0, vv * hmH - 0.5));
  const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  const g = (x, y) => hmPix[(y * hmW + x) * 4] / 255;
  const v = (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty;
  return v * v * HSCALE;
}
function toWorld(lon, lat) {
  const x = ((lon - LON0) / (LON1 - LON0) - 0.5) * W;
  const vv = (MY1 - merc(lat)) / (MY1 - MY0); // 0=北
  return { x, z: (vv - 0.5) * H, u: (lon - LON0) / (LON1 - LON0), vv };
}
function heightAt(u, vv) {
  const px = Math.min(hmW - 1, Math.max(0, Math.round(u * (hmW - 1))));
  const py = Math.min(hmH - 1, Math.max(0, Math.round(vv * (hmH - 1))));
  const v = hmPix[(py * hmW + px) * 4] / 255;
  return v * v * HSCALE;
}
for (const s of shrines) {
  const p = toWorld(s.lon, s.lat);
  s._p = p;
  s._y = heightAt(p.u, p.vv);
}

// 同じ場所にある文化財（同じ寺の仏像と鐘など）は、押し分けられるよう小さな輪に並べる（表示だけ。位置は目安）
{
  const groups = new Map();
  shrines.forEach((s) => { const k = s.lat.toFixed(4) + ',' + s.lon.toFixed(4); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); });
  groups.forEach((g) => { if (g.length < 2) return; g.forEach((s, i) => { const a = (i / g.length) * Math.PI * 2 + 0.6; s._p = { ...s._p, x: s._p.x + Math.cos(a) * 0.0022, z: s._p.z + Math.sin(a) * 0.0022 }; }); });
}
// 地域（市町村）ごとのまとまり。全景では地域のあかりを1つ見せ、寄ると1件ずつのあかりに分かれる
const areas = (shrineData.areas || []).map((a) => { const p = toWorld(a.lon, a.lat); return { ...a, _p: p, _y: heightAt(p.u, p.vv), count: shrines.filter((x) => x.area === a.id).length }; });
const areaOf = (s) => areas.find((a) => a.id === s.area) || areas[0] || null;
const RANK = { '国宝': 4, '国指定': 3, '国選定': 3, '国選択': 2, '国登録': 2, '県指定': 1, '市指定': 0 };   // 重要なものほど大きなあかり（5段）
const DCLS = { '国宝': 'a', '国指定': 'a', '国選定': 'a', '国選択': 'a', '国登録': 'a', '県指定': 'b', '市指定': 'c' };

// ---------- three.js ----------
const canvas = $('gl');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !isNarrow(), powerPreference: 'high-performance' });
} catch (e) { fail('お使いの端末では3D表示を始められませんでした。'); throw e; }
const DPR = Math.min(devicePixelRatio || 1, isNarrow() ? 1.75 : 2);
renderer.setPixelRatio(DPR);
renderer.setClearColor(0x060810, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1, 0.004, 400);

const hmTex = new THREE.Texture(hmImg);
hmTex.needsUpdate = true;
hmTex.minFilter = THREE.LinearFilter; hmTex.magFilter = THREE.LinearFilter;
hmTex.wrapS = hmTex.wrapT = THREE.ClampToEdgeWrapping;
hmTex.generateMipmaps = false;

// ---------- 昼夜：時刻から太陽と月の位置を求める（低精度の式。見た目用で、誤差は1度ほど） ----------
const dn = (x) => ((x % 360) + 360) % 360;
function astro(date) {
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0;   // 2000年1月1日12時（J2000）からの日数
  const gmst = dn(280.46061837 + 360.98564736629 * d);
  const R = Math.PI / 180;
  const eps = (23.4393 - 0.0000004 * d) * R;
  const L = dn(280.460 + 0.9856474 * d), g = dn(357.528 + 0.9856003 * d) * R;
  const lamS = dn(L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * R;
  const raS = Math.atan2(Math.cos(eps) * Math.sin(lamS), Math.cos(lamS)), decS = Math.asin(Math.sin(eps) * Math.sin(lamS));
  const lamM = dn(218.316 + 13.176396 * d + 6.289 * Math.sin(dn(134.963 + 13.064993 * d) * R)) * R;
  const betM = 5.128 * Math.sin(dn(93.272 + 13.229350 * d) * R) * R;
  const decM = Math.asin(Math.sin(betM) * Math.cos(eps) + Math.cos(betM) * Math.sin(eps) * Math.sin(lamM));
  const raM = Math.atan2(Math.sin(lamM) * Math.cos(eps) * Math.cos(betM) - Math.sin(betM) * Math.sin(eps), Math.cos(lamM) * Math.cos(betM));
  const wrap = (x) => ((x + 540) % 360) - 180;
  return {
    sunLon: wrap(raS / R - gmst), sunDec: decS,               // 太陽が真上に来る経度と、赤緯
    moonLon: wrap(raM / R - gmst), moonDec: decM,
    illum: (1 - Math.cos(lamM - lamS)) / 2,                    // 月の満ち具合（0=新月 1=満月）
  };
}
const sky = { override: null };      // override: スライダーで選んだ時刻（分。null=いまの時刻）
function skyDate() {
  if (sky.override == null) return new Date();
  const d = new Date(); d.setHours(Math.floor(sky.override / 60), sky.override % 60, 0, 0); return d;
}
const skyU = { uSunLon: { value: 0 }, uSunDec: { value: 0 }, uMoonLon: { value: 0 }, uMoonDec: { value: 0 }, uIllum: { value: 0.5 }, uDay: { value: 0 } };
function updateSky() {
  const date = skyDate(), A = astro(date), R = Math.PI / 180;
  skyU.uSunLon.value = A.sunLon; skyU.uSunDec.value = A.sunDec; skyU.uMoonLon.value = A.moonLon; skyU.uMoonDec.value = A.moonDec; skyU.uIllum.value = A.illum;
  const la = 36 * R, H = (137 - A.sunLon) * R;                // 列島の中ほどの太陽の高さで、全体の昼の度合いを決める
  const e = Math.sin(la) * Math.sin(A.sunDec) + Math.cos(la) * Math.cos(A.sunDec) * Math.cos(H);
  const t = Math.min(1, Math.max(0, (e + 0.08) / 0.36)), k = t * t * (3 - 2 * t);
  skyU.uDay.value = k;
  renderer.setClearColor(new THREE.Color().setRGB(0.024 + (0.87 - 0.024) * k, 0.030 + (0.83 - 0.030) * k, 0.058 + (0.73 - 0.058) * k), 1);
  document.body.classList.toggle('day', k > 0.45);
  document.documentElement.style.setProperty('--day', k.toFixed(3));
  { const b = k > 0.45 ? THREE.NormalBlending : THREE.AdditiveBlending; if (markerMat.blending !== b) { markerMat.blending = b; markerMat.needsUpdate = true; } }   // 昼の紙色の地図では、あかりを朱の印として描く
  return { A, k, date, elev: e };
}

const NOISE = `
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ return vn(p)*.55 + vn(p*2.03+7.1)*.3 + vn(p*4.1+3.7)*.15; }
`;

const terrainMat = new THREE.ShaderMaterial({
  uniforms: {
    uH: { value: hmTex },
    uScale: { value: HSCALE },
    uTexel: { value: new THREE.Vector2(1 / hmW, 1 / hmH) },
    uWorld: { value: new THREE.Vector2(W, H) },
    uDetail: { value: 0 },
    uTime: { value: 0 },
    uMist: { value: reduce ? 0 : 1 },
    uSunLon: skyU.uSunLon, uSunDec: skyU.uSunDec, uMoonLon: skyU.uMoonLon, uMoonDec: skyU.uMoonDec, uIllum: skyU.uIllum, uDayK: skyU.uDay,
    uGeo: { value: new THREE.Vector4(LON0, LON1 - LON0, MY1, MY1 - MY0) },   // 谷にたまる霧（動きを減らす設定・最低画質では0）
    uSel: { value: new THREE.Vector3(0, 0, 0) },
  },
  vertexShader: `
    uniform sampler2D uH; uniform float uScale; uniform vec2 uWorld;
    varying vec2 vUv; varying float vH; varying vec3 vPos; varying float vDist;
    void main(){
      vUv = vec2(position.x/uWorld.x + 0.5, 0.5 - position.z/uWorld.y);   // 地図の外側は 0〜1 の外（高さ画像の端＝海が続く）
      float v = texture2D(uH, vUv).r;
      vH = v*v;
      vec3 p = position; p.y += vH*uScale;
      vPos = p;
      vec4 mv = modelViewMatrix*vec4(p,1.);
      vDist = -mv.z;
      gl_Position = projectionMatrix*mv;
    }`,
  fragmentShader: `
    precision highp float;
    uniform sampler2D uH; uniform float uScale, uDetail, uTime, uMist, uSunLon, uSunDec, uMoonLon, uMoonDec, uIllum, uDayK; uniform vec2 uTexel, uWorld; uniform vec3 uSel; uniform vec4 uGeo;
    varying vec2 vUv; varying float vH; varying vec3 vPos; varying float vDist;
    ${NOISE}
    float hs(vec2 uv){ float v=texture2D(uH,uv).r; return v*v; }
    float detail(vec2 w){ return fbm(w*9.0)*0.6 + fbm(w*26.0)*0.4; }
    void main(){
      vec2 dxy = uTexel*1.4;
      float hL=hs(vUv-vec2(dxy.x,0.)), hR=hs(vUv+vec2(dxy.x,0.));
      float hS=hs(vUv-vec2(0.,dxy.y)), hN=hs(vUv+vec2(0.,dxy.y));
      float wx = uWorld.x*dxy.x*2.0, wz = uWorld.y*dxy.y*2.0;
      float gx = (hR-hL)*uScale/wx, gz = (hS-hN)*uScale/wz;   // vは北が+なので南-北
      // 近景の細かい起伏（演出用）: 陸の上だけ
      float land = smoothstep(0.0, 0.0012, vH);
      vec2 w = vPos.xz;
      float e = 0.012;
      float d0=detail(w), dX=detail(w+vec2(e,0.)), dZ=detail(w+vec2(0.,e));
      float amp = uDetail*land*(0.25+sqrt(vH)*2.2)*0.9;
      gx += (dX-d0)/e*amp*0.02; gz += (dZ-d0)/e*amp*0.02;
      vec3 n = normalize(vec3(-gx, 1.0, -gz));
      // この場所の緯度・経度から、太陽と月の高さと向きを求める（東=+x、北=-z）
      float lonD = uGeo.x + (vPos.x/uWorld.x + 0.5)*uGeo.y;
      float myv = uGeo.z - (vPos.z/uWorld.y + 0.5)*uGeo.w;
      float latR = atan((exp(myv)-exp(-myv))*0.5);
      float Hs = radians(lonD - uSunLon), Hm = radians(lonD - uMoonLon);
      float sinS = sin(latR)*sin(uSunDec) + cos(latR)*cos(uSunDec)*cos(Hs);
      float sinM = sin(latR)*sin(uMoonDec) + cos(latR)*cos(uMoonDec)*cos(Hm);
      vec3 sunDir = vec3(-cos(uSunDec)*sin(Hs), max(sinS, 0.0), -(sin(uSunDec)*cos(latR) - cos(uSunDec)*sin(latR)*cos(Hs)));
      vec3 moonDir = vec3(-cos(uMoonDec)*sin(Hm), max(sinM, 0.0), -(sin(uMoonDec)*cos(latR) - cos(uMoonDec)*sin(latR)*cos(Hm)));
      float dayF = smoothstep(-0.07, 0.26, sinS);                    // この場所の昼の度合い（日の出・日没の境目が場所で少しずれる）
      float tw = exp(-pow((sinS-0.02)/0.10, 2.0));                   // 朝焼け・夕焼けの帯
      float mUp = smoothstep(-0.05, 0.22, sinM);
      vec3 L = normalize(mix(vec3(-0.55, 0.62, 0.45), moonDir + vec3(0.0,0.05,0.0), mUp));   // 夜は、月のある向きから（月が出ていなければ北西の高み）
      float dif = max(dot(n,L),0.0);
      float moonK = 0.55 + 0.45*uIllum*(0.35 + 0.65*mUp);          // 月が満ちて高いほど明るい
      float shade = 0.15 + dif*1.05*moonK;
      float difD = max(dot(n, normalize(sunDir + vec3(0.0,0.03,0.0))), 0.0);
      // 色: 低地=暗い緑青 → 高地=冷えた灰青
      float hh = clamp(sqrt(vH)*1.15, 0.0, 1.0);
      vec3 lowC = vec3(0.050,0.068,0.125), midC=vec3(0.095,0.125,0.215), hiC=vec3(0.36,0.40,0.56);
      vec3 landC = mix(mix(lowC,midC,smoothstep(0.0,0.35,hh)), hiC, smoothstep(0.45,1.0,hh));
      landC *= (0.85 + 0.3*d0*uDetail);
      vec3 col = landC*shade*1.35;
      // 昼の地図：明るい緑と山の灰色
      vec3 lowD=vec3(0.80,0.74,0.58), midD=vec3(0.72,0.63,0.45), hiD=vec3(0.56,0.46,0.34);
      vec3 landD = mix(mix(lowD,midD,smoothstep(0.0,0.35,hh)), hiD, smoothstep(0.45,1.0,hh));
      landD *= (0.92 + 0.2*d0*uDetail);
      vec3 colD = landD*(0.52 + difD*0.80) + tw*vec3(1.0,0.50,0.28)*(0.10 + difD*0.22);
      col = mix(col, colD, dayF);
      // 海: 深い紺＋月明かりのゆらぎ
      vec3 seaC = vec3(0.012,0.020,0.050);
      float rip = fbm(w*3.2 + vec2(uTime*0.02, -uTime*0.015));
      seaC += vec3(0.03,0.05,0.08)*smoothstep(0.55,0.9,rip)*0.7;
      vec3 seaD = mix(vec3(0.38,0.51,0.58), vec3(0.47,0.60,0.66), smoothstep(0.30,0.95,rip)) * (0.62 + 0.38*clamp(sinS,0.0,1.0)) + tw*vec3(0.30,0.14,0.10)*0.5;
      seaC = mix(seaC, seaD, dayF);
      // 海岸の薄い光
      float sea = 0.0;
      for (int i=0;i<4;i++){ float a=float(i)*1.5708; vec2 o=vec2(cos(a),sin(a))*uTexel*3.0; sea += step(hs(vUv+o),0.0001); }
      float coast = land*(sea>0.5?1.0:0.0);
      float seaNearLand = (1.0-land)*step(0.0001, hs(vUv+uTexel*vec2(3.,0.))+hs(vUv-uTexel*vec2(3.,0.))+hs(vUv+uTexel*vec2(0.,3.))+hs(vUv-uTexel*vec2(0.,3.)));
      vec3 foam = vec3(0.30,0.40,0.58)*(coast*0.30 + seaNearLand*0.16)*(1.0 - 0.45*dayF);
      col = mix(seaC, col, land) + foam;
      // 選んだ神社のまわりを、ごくわずかに照らす
      float dd = distance(vPos.xz, uSel.xz);
      col += vec3(0.07,0.17,0.15)*uSel.y*exp(-dd*dd*(60.0+uDetail*400.0))*0.45*(1.0 - dayF);
      // 谷や低い土地にたまる、うすい霧（ゆっくり流れる。近づくほど薄い）
      float mf = fbm(w*1.7 + vec2(uTime*0.010, uTime*0.004));
      float mist = smoothstep(0.46, 0.80, mf) * land * (1.0 - smoothstep(0.12, 0.65, hh)) * uMist * (1.0 - uDetail*0.65);
      col = mix(col, mix(vec3(0.17,0.24,0.27), vec3(0.86,0.91,0.93), dayF), mist*0.42);
      // 距離霧
      float fog = 1.0-exp(-vDist*0.012);
      col = mix(col, mix(vec3(0.026,0.032,0.058), vec3(0.87,0.83,0.73), uDayK), fog*0.55);
      // 地図の外側は海が続く。遠くへ行くほど、背景の色（夜は暗い緑、昼は空色）へなじませて、境目を見せない
      vec2 outv = max(abs(vPos.xz) - uWorld*0.5, 0.0);
      float dOut = length(outv);
      float far = smoothstep(2.0, 46.0, dOut);
      col = mix(col, mix(vec3(0.024,0.030,0.058), vec3(0.87,0.83,0.73), uDayK), far);
      gl_FragColor = vec4(col,1.0);
    }`,
});

const SEG_X = isNarrow() ? 256 : 384;
const SEG_Z = Math.round(SEG_X * (H / W));
const geo = new THREE.PlaneGeometry(W, H, SEG_X, SEG_Z);
geo.rotateX(-Math.PI / 2);
const terrain = new THREE.Mesh(geo, terrainMat);
terrain.frustumCulled = false;
scene.add(terrain);
// 地図の外側にも海を続ける（四辺に平らな面。高さ画像の外は端の値＝海になる）。遠くは背景になじむので、切れ目が見えない
{
  const M = 70, hw = W / 2, hh = H / 2;
  [[-hw - M, hw + M, -hh - M, -hh], [-hw - M, hw + M, hh, hh + M], [-hw - M, -hw, -hh, hh], [hw, hw + M, -hh, hh]].forEach(([x0, x1, z0, z1]) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 6, 6);
    g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const m = new THREE.Mesh(g, terrainMat);
    m.frustumCulled = false;
    scene.add(m);
  });
}

// 星（ごく控えめ）
{
  const n = isNarrow() ? 260 : 520;
  const pos = new Float32Array(n * 3), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, b = Math.acos(0.15 + Math.random() * 0.85);
    const r = 120;
    pos[i * 3] = Math.cos(a) * Math.sin(b) * r;
    pos[i * 3 + 1] = Math.cos(b) * r * 0.9 + 4;
    pos[i * 3 + 2] = Math.sin(a) * Math.sin(b) * r - 10;
    ph[i] = Math.random() * 6.28;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uDay: skyU.uDay },
    vertexShader: `attribute float aPh; uniform float uTime, uDay; varying float vA;
      void main(){ vA = (0.25+0.2*sin(uTime*0.7+aPh))*(1.0-uDay); vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=1.6; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `varying float vA; void main(){ gl_FragColor=vec4(0.85,0.88,1.0,vA); }`,
  });
  const stars = new THREE.Points(g, m);
  stars.frustumCulled = false;
  scene.add(stars);
  scene.userData.starMat = m;
}

// ---------- 神社の光 ----------
const n = shrines.length;
const NM = n + areas.length;   // 文化財のあかり＋地域のあかり
const mOn = new Float32Array(NM).fill(1);   // 区分で絞り込んだとき、0 のあかりは描かない
const mPos = new Float32Array(NM * 3), mPh = new Float32Array(NM), mSel = new Float32Array(NM), mVis = new Float32Array(NM), mRank = new Float32Array(NM), mArea = new Float32Array(NM);
shrines.forEach((s, i) => {
  mPos.set([s._p.x, s._y + 0.003, s._p.z], i * 3);
  mPh[i] = i * 1.7; mRank[i] = RANK[s.designation] || 0;
});
const mGeo = new THREE.BufferGeometry();
mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
mGeo.setAttribute('aPh', new THREE.BufferAttribute(mPh, 1));
mGeo.setAttribute('aSel', new THREE.BufferAttribute(mSel, 1));
mGeo.setAttribute('aVis', new THREE.BufferAttribute(mVis, 1));
areas.forEach((a, i) => { mPos.set([a._p.x, a._y + 0.003, a._p.z], (n + i) * 3); mArea[n + i] = 1; mPh[n + i] = i * 2.1; });
mGeo.setAttribute('aRank', new THREE.BufferAttribute(mRank, 1));
mGeo.setAttribute('aArea', new THREE.BufferAttribute(mArea, 1));
mGeo.setAttribute('aOn', new THREE.BufferAttribute(mOn, 1));
const markerMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 }, uPx: { value: DPR }, uK: { value: 1 }, uDay: skyU.uDay, uFar: { value: 1 } },
  vertexShader: `
    attribute float aPh, aSel, aVis, aRank, aArea, aOn; uniform float uTime, uPx, uK, uFar; varying float vP, vS, vV, vF, vR;
    void main(){
      vP = 0.72 + 0.28*sin(uTime*1.3 + aPh); vS = aSel; vV = aVis; vF = mix(1.0 - 0.8*uFar, uFar, aArea); vR = aRank;
      vec4 mv = modelViewMatrix*vec4(position,1.);
      float g = pow(1.6, aRank);   // 1段ごとに1.6倍（市6〜8px → 国宝39〜52px）
      float s = (5.0*g + aSel*4.0) * uK / (-mv.z) * 12.0;
      gl_PointSize = mix(clamp(s, 6.0*g, 8.0*g + aSel*28.0), 62.0 + 8.0*sin(uTime*1.6), aArea) * uPx * aOn;   // 国宝・国指定・国登録・県・市の順に大きい（引いて見ても差が残るよう、最小の大きさも段ごとに分ける）。地域のあかりは、ゆっくり脈を打つ
      gl_Position = projectionMatrix*mv;
    }`,
  fragmentShader: `
    uniform float uDay; varying float vP, vS, vV, vF, vR;
    void main(){
      vec2 c = gl_PointCoord-0.5; float r = length(c)*2.0;
      float core = exp(-r*r*8.0);   // 見える芯は点の約3割（大きい区分ほど太く見える）
      float halo = exp(-r*3.2)*(0.55 + 0.12*vR);
      float a = (core*1.1 + halo)*vP*(0.85+vS*0.5);   // 明るさの差は、芯とにじみの太さで付ける
      vec3 col = mix(vec3(0.50,0.95,0.84), vec3(0.90,1.0,0.96), core);   // 夜は、青磁色のあかり
      col = mix(col, vec3(0.80,0.20,0.10), uDay*0.92);   // 昼は、明るい地図の上で見えるよう朱色寄りに
      col = mix(col, mix(vec3(1.0,0.50,0.34), vec3(0.10,0.22,0.60), uDay), vV);   // 訪ねた所：夜は朱、昼は藍          // 参拝した神社は、朱色の光
      float seal = max(smoothstep(0.40, 0.30, r), halo*0.30) * (0.9 + 0.1*vP);   // 昼は、くっきりした朱の印
      gl_FragColor = vec4(mix(col*a*vF, col, uDay), mix(a, seal, uDay)*vF);
    }`,
});
const markers = new THREE.Points(mGeo, markerMat);
markers.frustumCulled = false;
markers.renderOrder = 10;
scene.add(markers);
function syncVisited() {
  shrines.forEach((s, i) => { const v = stamps.has(s.id); mVis[i] = v ? 1 : 0; if (s._lbl) s._lbl.classList.toggle('visited', v); });
  mGeo.attributes.aVis.needsUpdate = true;
}

// 神社の光から、金色の粒がゆっくり立ちのぼる／神社を選ぶと波紋が1度ひろがる（控えめ。動きを減らす設定では出さない）
const MOTE_N = isNarrow() ? 22 : 36;            // 1社あたりの粒の数（多くて細かいほど、煙に見える）
let moteMat = null, motes = null;
const ripples = [];
if (!reduce) {
  const cnt = n * MOTE_N, base = new Float32Array(cnt * 3), ph = new Float32Array(cnt), ang = new Float32Array(cnt), rad = new Float32Array(cnt), spd = new Float32Array(cnt);
  const fr = (x) => x - Math.floor(x);
  shrines.forEach((s, i) => {
    for (let k = 0; k < MOTE_N; k++) {
      const j = i * MOTE_N + k;
      base.set([s._p.x, s._y + 0.003, s._p.z], j * 3);
      ph[j] = fr(k * 0.618034 + i * 0.37);                       // 出発の時刻をばらす（途切れず、煙が続いて見える）
      ang[j] = fr(k * 0.7548776 + i * 0.113) * Math.PI * 2;      // 揺れの向き
      rad[j] = 0.35 + fr(k * 0.5698403 + i * 0.29) * 0.9;        // 広がり方
      spd[j] = 0.045 + fr(k * 0.3247 + i * 0.61) * 0.07;         // 上がる速さ（約9〜22秒で1周）
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3));
  g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
  g.setAttribute('aAng', new THREE.BufferAttribute(ang, 1));
  g.setAttribute('aRad', new THREE.BufferAttribute(rad, 1));
  g.setAttribute('aSpd', new THREE.BufferAttribute(spd, 1));
  moteMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPx: { value: DPR }, uK: { value: 1 }, uSel: { value: new THREE.Vector2(1e9, 1e9) }, uDay: skyU.uDay },
    vertexShader: `
      attribute float aPh, aAng, aRad, aSpd; uniform float uTime, uPx, uK, uDay; uniform vec2 uSel; varying float vA;
      void main(){
        float t = fract(uTime*aSpd + aPh);                       // 0→1：のぼって消える
        float sel = step(length(position.xz - uSel), 0.0004);     // 選んだ神社は少し強く
        vec3 p = position;
        float rise = 1.0 - pow(1.0 - t, 1.6);                    // はじめは速く、上ほどゆっくり
        p.y += rise*(0.045 + sel*0.02);
        float w = (0.0015 + 0.012*t) * aRad * (1.0 + sel*0.6);    // 上ほど横に広がる
        float a1 = aAng + uTime*0.35*(0.6 + aRad*0.5) + t*3.2;   // うねるように揺れる
        p.x += 0.006*t*t + cos(a1) * w + sin(uTime*0.5 + aAng*3.0 + t*5.0) * 0.0005 * t;
        p.z += sin(a1) * w + cos(uTime*0.45 + aAng*2.0 + t*4.0) * 0.0005 * t;
        vA = smoothstep(0.0, 0.12, t) * pow(1.0 - t, 1.3) * (0.50 + sel*0.30) * (1.0 - 0.6*uDay);
        vec4 mv = modelViewMatrix*vec4(p,1.);
        gl_PointSize = clamp((0.10 + 0.16*t) * uK / (-mv.z) * 12.0, 1.0, 4.5) * uPx;   // 細かい粒が、上がるほどわずかに大きく
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `
      varying float vA;
      void main(){
        float r = length(gl_PointCoord-0.5)*2.0;
        float a = exp(-r*r*3.0) * vA;
        gl_FragColor = vec4(vec3(0.62,0.98,0.88)*a, a);
      }`,
  });
  motes = new THREE.Points(g, moteMat);
  motes.frustumCulled = false;
  motes.renderOrder = 9;
  scene.add(motes);
}
const rippleGeo = reduce ? null : new THREE.RingGeometry(0.94, 1, 72);
function startRipple(sh) {
  if (reduce) return;
  [0, 0.45].forEach((delay, k) => {
    const m = new THREE.MeshBasicMaterial({ color: 0x9fe8d6, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(rippleGeo, m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(sh._p.x, sh._y + 0.002, sh._p.z);
    mesh.scale.setScalar(0.001);
    mesh.renderOrder = 8;
    scene.add(mesh);
    ripples.push({ mesh, t0: performance.now() + delay * 1000, D: 2.6, max: 0.02 - k * 0.006 });
  });
}
function stepRipples(now) {
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i], p = (now - r.t0) / (r.D * 1000);
    if (p < 0) continue;
    if (p >= 1) { scene.remove(r.mesh); r.mesh.material.dispose(); ripples.splice(i, 1); continue; }
    const e = 1 - Math.pow(1 - p, 2.2);
    r.mesh.scale.setScalar(Math.max(0.001, r.max * e));
    r.mesh.material.opacity = 0.5 * Math.pow(1 - p, 1.6);
  }
}

// 細い光の柱（控えめ）
{
  const seg = [], al = [];
  shrines.forEach((s) => { seg.push(s._p.x, s._y, s._p.z, s._p.x, s._y + 0.03 + (RANK[s.designation] || 0) * 0.006, s._p.z); al.push(0.5, 0); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(al, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOp: { value: 1 } },
    vertexShader: `attribute float aA; varying float vA; void main(){ vA=aA; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float uOp; varying float vA; void main(){ gl_FragColor=vec4(vec3(0.6,0.95,0.86)*vA*uOp, vA*uOp); }`,
  });
  const l = new THREE.LineSegments(g, m);
  l.frustumCulled = false;
  scene.add(l);
  scene.userData.beamMat = m;
}

// ---------- 名札 ----------
const labelsEl = $('labels');
shrines.forEach((s) => {
  const el = document.createElement('div');
  el.className = 'lbl';
  el.style.opacity = '0';   // 最初は隠す。重なりを避ける判定を終えた名前だけを、あとから出す
  el.textContent = (EN && enData.shrines[s.id] ? enData.shrines[s.id].name : s.name);
  labelsEl.appendChild(el);
  s._lbl = el;
});
// 地域が多い（全国）ときは、札を「地域名＋件数」だけの小さな形にして重なりを減らす
const AREA_COMPACT = areas.length > 6;
areas.forEach((a) => { const el = document.createElement('div'); el.className = 'lbl area'; el.style.opacity = '0'; el.innerHTML = AREA_COMPACT ? `<b>${a.short || a.name}</b><small>${a.count}件</small>` : `<b>${a.pref} ${a.name}</b><small>${a.count}件の文化財</small>`; labelsEl.appendChild(el); a._lbl = el; });

// ---------- 現在地と、最短経路の光の筋 ----------
// 現在地はこの端末の画面の中だけで使い、送信も保存もしない。経路は地図上の最短（大圏）で、道路や鉄道の経路ではない。
const D2R = Math.PI / 180;
const haversineKm = (la1, lo1, la2, lo2) => {
  const a = Math.sin(((la2 - la1) * D2R) / 2) ** 2 + Math.cos(la1 * D2R) * Math.cos(la2 * D2R) * Math.sin(((lo2 - lo1) * D2R) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
};
function greatCircle(la1, lo1, la2, lo2, n) {
  const v = (la, lo) => [Math.cos(la * D2R) * Math.cos(lo * D2R), Math.cos(la * D2R) * Math.sin(lo * D2R), Math.sin(la * D2R)];
  const A = v(la1, lo1), B = v(la2, lo2);
  const om = Math.acos(Math.min(1, Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]))) || 1e-9;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n, a = Math.sin((1 - f) * om) / Math.sin(om), b = Math.sin(f * om) / Math.sin(om);
    const x = a * A[0] + b * B[0], y = a * A[1] + b * B[1], z = a * A[2] + b * B[2];
    out.push([Math.atan2(z, Math.hypot(x, y)) / D2R, Math.atan2(y, x) / D2R]);
  }
  return out;
}
const routeMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  uniforms: { uHead: { value: 0 }, uLen: { value: 1 }, uSp: { value: 0.01 }, uPxK: { value: 600 }, uPx: { value: DPR }, uTailL: { value: reduce ? 0.07 : 0.12 }, uAfter: { value: reduce ? new THREE.Vector2(0.35, 0) : new THREE.Vector2(0.12, 0.30) } },
  vertexShader: `
    attribute float aT; uniform float uHead, uLen, uSp, uPxK, uPx, uTailL; uniform vec2 uAfter; varying float vA, vH;
    void main(){
      vec4 mv = modelViewMatrix*vec4(position,1.);
      float pxu = uPxK/(-mv.z);
      float size = clamp(max(0.0042*pxu, uSp*pxu*2.3), 3.0, 16.0);   // 細く保ちつつ、点どうしが途切れない大きさにする
      float e = clamp(uSp*pxu/size*2.2, 0.0, 1.0);           // 点の密度によらず、筋全体の明るさを一定にする
      float dw = fract(uHead - aT)*uLen;                     // 先頭からの距離（世界の長さ）
      float tail = exp(-dw/uTailL);                          // 先頭の後ろに流れる尾
      float head = exp(-dw*dw/0.00008);                      // 先頭の光
      float lit = step(aT, uHead + 0.0001);                  // 先頭が通った所だけ、うっすら残る
      vA = e*(lit*(uAfter.x + uAfter.y*exp(-dw/0.6)) + 0.9*tail + 1.7*head);   // 通った道は、ゆっくり薄れる余韻
      vH = head;
      gl_PointSize = size*uPx*(1.0 + 0.9*head);
      gl_Position = projectionMatrix*mv;
    }`,
  fragmentShader: `
    varying float vA, vH;
    void main(){ vec2 c = gl_PointCoord-0.5; float r = length(c)*2.0; float a = exp(-r*r*3.2)*vA;
      vec3 col = mix(vec3(1.0,0.88,0.62), vec3(1.0,0.99,0.92), clamp(vH*1.6,0.0,1.0));
      gl_FragColor = vec4(col*a, a); }`,
});
let route = null;
const userMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 }, uPx: { value: DPR }, uK: { value: 1 } },
  vertexShader: `uniform float uTime, uPx, uK; varying float vP;
    void main(){ vP = 0.75+0.25*sin(uTime*2.2); vec4 mv = modelViewMatrix*vec4(position,1.);
      gl_PointSize = clamp(56.0*uK/(-mv.z)*12.0, 22.0, 80.0)*uPx; gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `varying float vP; void main(){ vec2 c = gl_PointCoord-0.5; float r = length(c)*2.0;
    float core = exp(-r*r*30.0); float ring = exp(-pow((r-0.62)*7.0,2.0))*0.45; float a = (core + ring + exp(-r*3.0)*0.3)*vP;
    gl_FragColor = vec4(vec3(0.55,0.86,1.0)*a, a); }`,
});
const userGeo = new THREE.BufferGeometry();
userGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
const userPoint = new THREE.Points(userGeo, userMat);
userPoint.frustumCulled = false; userPoint.renderOrder = 11; userPoint.visible = false;
scene.add(userPoint);
const userLbl = document.createElement('div');
userLbl.className = 'lbl you'; userLbl.textContent = EN ? 'You are here' : '現在地'; userLbl.style.opacity = 0;
labelsEl.appendChild(userLbl);
let user = null;

const hudEl = document.getElementById('hud');
let hudKey = '';
function showHud(text) {
  if (text === hudKey) return;
  hudKey = text;
  if (!text) { hudEl.hidden = true; document.body.classList.remove('hasroute'); return; }
  hudEl.textContent = text; hudEl.hidden = false; document.body.classList.add('hasroute');
}
const fmtKm = (km) => (km < 10 ? km.toFixed(1) : String(Math.round(km)));
function hudFull(r) {
  const s = shrines.find((x) => x.id === r.shrineId);
  return `${s ? s.name : ''}まで　道路 ${fmtKm(r.km)} km　約${Math.max(1, Math.round(r.min))}分`;
}
function clearRoute() {
  showHud('');
  if (!route) return;
  scene.remove(route.points); route.points.geometry.dispose(); route = null;
}
// 道路の経路: OSRM 公開サーバー（無料・デモ用）。同意を得たときだけ、現在地と神社の座標を送る
// 直線は描かない（海の上を通るなど、実際には通れない線になるため）。取得できないときは、理由と「もう一度」を出す
let routeConsent = null;     // null=未回答 / 'road'
let routeTok = 0;
let routeErr = '';
async function fetchRoad(s) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${user.lon.toFixed(5)},${user.lat.toFixed(5)};${s.lon.toFixed(5)},${s.lat.toFixed(5)}?overview=full&geometries=geojson&alternatives=3`;
    const r = await fetch(url, { signal: ctl.signal, referrerPolicy: 'no-referrer' });
    if (!r.ok) throw new Error('http ' + r.status);
    const d = await r.json();
    if (d.code !== 'Ok' || !d.routes || !d.routes.length) throw new Error(d.code || 'noroute');
    // 近道：候補のうち、距離がいちばん短い経路を選ぶ（最速の経路は所要時間の目安に使う）
    const shortest = d.routes.slice().sort((a, b) => a.distance - b.distance)[0];
    const fastestMin = Math.min(...d.routes.map((x) => x.duration)) / 60;
    return { ll: shortest.geometry.coordinates.map(([lo, la]) => [la, lo]), km: shortest.distance / 1000, min: shortest.duration / 60, fastestMin, alts: d.routes.length };
  } finally { clearTimeout(timer); }
}
async function buildRoute(s) {
  const tok = ++routeTok;
  clearRoute();
  run = null;
  routeErr = '';
  if (!user || routeConsent !== 'road') return null;
  let r;
  try {
    toast(TX('道路の経路を調べています…', 'Finding a road route…'), 15000);
    r = await fetchRoad(s);
  } catch (e) {
    if (tok !== routeTok) return null;
    routeErr = '道路の経路を取得できませんでした（通信の失敗・混雑、または道路でつながらない場所）。しばらくして、もう一度お試しください。';
    toast(routeErr, 8000);
    refreshRouteBox();
    return null;
  }
  if (tok !== routeTok) return null;
  toast(TX('道路の経路が見つかりました。', 'Road route found.'), 2200);
  const ll = r.ll, km = r.km, min = r.min;
  // 世界座標へ。道路の線は点が粗いので、一定の間隔で打ち直す
  const raw = ll.map(([la, lo]) => { const p = toWorld(lo, la); return { x: p.x, z: p.z, u: p.u, vv: p.vv }; });
  let total = 0;
  const cum = raw.map((p, i) => (i ? (total += Math.hypot(p.x - raw[i - 1].x, p.z - raw[i - 1].z)) : 0));
  const N = Math.min(6000, Math.max(300, Math.round(total / 0.0012)));   // 近づいても、点が途切れない密度
  const pts = [];
  let k = 0;
  for (let i = 0; i <= N; i++) {
    const d = (total * i) / N;
    while (k < raw.length - 2 && cum[k + 1] < d) k++;
    const span = cum[k + 1] - cum[k] || 1, f = Math.min(1, Math.max(0, (d - cum[k]) / span));
    const a = raw[k], b = raw[k + 1];
    const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, u = a.u + (b.u - a.u) * f, vv = a.vv + (b.vv - a.vv) * f;
    pts.push({ x, z, y: heightLin(u, vv) });
  }
  // 山を越えるよう、近くの最大値でならす（道路は地面に沿わせる）
  const w = Math.max(1, Math.round(N / 200));
  const ys = pts.map((_, i) => { let m = 0; for (let j = Math.max(0, i - w); j <= Math.min(N, i + w); j++) m = Math.max(m, pts[j].y); return m; });
  const pos = new Float32Array((N + 1) * 3), aT = new Float32Array(N + 1);
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  pts.forEach((p, i) => {
    pos.set([p.x, ys[i] + 0.014, p.z], i * 3);
    aT[i] = i / N;
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
  const points = new THREE.Points(g, routeMat);
  points.frustumCulled = false; points.renderOrder = 9;
  scene.add(points);
  routeMat.uniforms.uSp.value = total / N;
  routeMat.uniforms.uLen.value = total;
  route = { points, pos, N, total, km, min, fastestMin: r.fastestMin, alts: r.alts, shrineId: s.id, mid: { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 }, len: Math.hypot(maxX - minX, maxZ - minZ) };
  refreshRouteBox();
  showHud(hudFull(route));
  countUps();
  return route;
}
const toastEl = document.createElement('div');
toastEl.className = 'toast'; toastEl.hidden = true;
document.body.appendChild(toastEl);
let toastTimer = 0;
function toast(msg, ms = 4800) {
  toastEl.textContent = msg; toastEl.hidden = false;
  requestAnimationFrame(() => toastEl.classList.add('on'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.classList.remove('on'); setTimeout(() => { toastEl.hidden = true; }, 500); }, ms);
}
function locate(after) {
  if (!navigator.geolocation) { toast(TX('この端末では現在地を使えません。', 'This device cannot provide your location.')); return; }
  toast(TX('現在地を確認しています。許可の画面が出たら「許可」を選んでください。', 'Checking your location. If a permission prompt appears, choose "Allow".'), 9000);
  navigator.geolocation.getCurrentPosition(
    (pos) => { if (setUser(pos.coords.latitude, pos.coords.longitude)) after && after(); },
    (err) => toast(err && err.code === 1 ? TX('現在地の使用が許可されませんでした。端末の設定で許可すると、光の筋を引けます。', 'Location access was not allowed. Allow it in your device settings to draw the light trail.') : TX('現在地を取得できませんでした。電波のよい場所でもう一度お試しください。', 'Could not get your location. Please try again where the signal is better.')),
    { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 });
}
function setUser(lat, lon) {
  if (lon < LON0 - 0.5 || lon > LON1 + 0.5 || lat < LAT0 - 0.5 || lat > LAT1 + 0.5) { toast(TX('現在地がこの地図の範囲外です（九州〜北海道の範囲です）。', 'Your location is outside this map (it covers Kyūshū to Hokkaidō).')); return false; }
  const p = toWorld(lon, lat);
  user = { lat, lon, _p: p, _y: heightAt(p.u, p.vv) };
  userGeo.attributes.position.array.set([p.x, user._y + 0.03, p.z]);
  userGeo.attributes.position.needsUpdate = true;
  userPoint.visible = true;
  return true;
}
function nearestShrine() {
  let best = null, bd = 1e9;
  for (const s of shrines) { const d = haversineKm(user.lat, user.lon, s.lat, s.lon); if (d < bd) { bd = d; best = s; } }
  return best;
}
function frameRoute(r) {
  const dist = Math.min(HOME.dist * 1.05, Math.max(2.4, r.len * 1.45 + 1.2));
  flyTo({ tx: r.mid.x, tz: r.mid.z, ty: 0, dist, el: 0.95, az: cam.az }, 4.2);
}
// 光の先頭を、カメラが後ろから追いかけて走る
let run = null;
let runZoom = 1;                       // 走行中の寄り引き（1=標準）
const runDistBase = () => (isNarrow() ? 0.72 : 0.58);   // 走行中の標準の距離（以前は 0.34／0.26。遠くから見渡す）
const RUN_EL = 0.78;                   // 走行中の見下ろしの角度（以前は 0.6）
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
function routePoint(r, f) {          // f: 0..N の小数。位置を線形補間
  const i = Math.min(r.N - 1, Math.max(0, Math.floor(f))), k = Math.min(1, Math.max(0, f - i));
  const a = i * 3, b = (i + 1) * 3, P = r.pos;
  return { x: P[a] + (P[b] - P[a]) * k, y: P[a + 1] + (P[b + 1] - P[a + 1]) * k, z: P[a + 2] + (P[b + 2] - P[a + 2]) * k };
}
function headingAt(r, f) {
  const a = routePoint(r, Math.max(0, f - r.N * 0.02)), b = routePoint(r, Math.min(r.N, f + r.N * 0.025));
  return Math.atan2(-(b.x - a.x), -(b.z - a.z));
}
function startRun() {
  if (!route) return;
  const r = route;
  run = null;
  document.body.classList.add('running');
  $('btnStop').hidden = false;
  const D = Math.min(40, Math.max(10, 8 + r.km * 0.18));   // 長い道ほど、ゆっくり走って読み込みが追いつくようにする
  const az0 = headingAt(r, 0), p0 = routePoint(r, 0);
  runZoom = 1;
  flyTo({ tx: p0.x, tz: p0.z, ty: p0.y, dist: runDistBase(), el: RUN_EL, az: az0 }, 2.4, () => {
    run = { t0: performance.now(), D, r };
  });
}
function endRun(userStopped) {
  const had = !!run || document.body.classList.contains('running');
  run = null; flight = null; clearTrail();
  if (route) showHud(hudFull(route));
  document.body.classList.remove('running');
  $('btnStop').hidden = true;
  if (!had) return;
  const s = selected || (route && shrines.find((x) => x.id === route.shrineId));
  if (!s) return;
  if (selected && selected === s) {
    sheetEl.classList.add('show'); photoEl.classList.add('show', 'compact');
    flyTo({ tx: s._p.x, tz: s._p.z, ty: s._y, dist: isNarrow() ? 1.25 : 0.95, el: isNarrow() ? 0.5 : 0.46, az: cam.az }, 3.2);
  } else { selectShrine(s.id); }
  if (!userStopped) toast(EN ? `Arrived at ${shName(s)}.` : `${s.name}に着きました。`, 3000);
}
function stepRun(now) {
  if (!run) return null;
  const r = run.r;
  const p = Math.min(1, (now - run.t0) / (run.D * 1000));
  const f = Math.min(r.N, Math.max(0, p * r.N));
  const h = routePoint(r, f);
  cam.tx += (h.x - cam.tx) * 0.14; cam.tz += (h.z - cam.tz) * 0.14; cam.ty += (h.y - cam.ty) * 0.14;
  cam.az += angDiff(cam.az, headingAt(r, f)) * 0.045;
  cam.el += (RUN_EL - cam.el) * 0.05;
  cam.dist += (runDistBase() * runZoom - cam.dist) * 0.08;
  // 光が通った周辺（先頭→後ろ）を記録。道路はこの周辺だけ浮かび上がる
  const stepN = r.N * 0.026;
  for (let i = 0; i < TRAIL_N; i++) { const ff = f - i * stepN; if (ff < 0) { trailU[i].set(0, 0, 0, 0); continue; } const q = routePoint(r, ff); trailU[i].set(q.x, q.z, Math.pow(1 - i / TRAIL_N, 1.3), 0); }
  roadAhead = [0.08, 0.16, 0.24].map((k) => routePoint(r, Math.min(r.N, f + r.N * k)));
  const hs = shrines.find((x) => x.id === r.shrineId);
  showHud(EN ? `${hs ? shName(hs) : ''}: ${fmtKm(Math.max(0, r.km * (1 - f / r.N)))} km to go (of ${fmtKm(r.km)} km)` : `${hs?.name ?? ''}まで　残り ${fmtKm(Math.max(0, r.km * (1 - f / r.N)))} km　（全 ${fmtKm(r.km)} km）`);
  if (p >= 1) endRun(false);
  return f / r.N;
}
function routeText(s) {
  if (!user || !route || route.shrineId !== s.id) return '';
  const km = route.km, kmS = km < 10 ? km.toFixed(1) : Math.round(km);
  const mins = Math.max(1, Math.round(route.min));
  if (EN) {
    const altE = route.alts > 1 ? ` (the shortest of ${route.alts} candidate routes.` : ' (';
    const fastE = route.fastestMin && route.fastestMin < route.min - 1 ? ` The fastest route takes about ${Math.round(route.fastestMin)} min.` : '';
    return `From your location to ${esc(shName(s))}: about ${kmS} km by road (car), about ${mins} min, by the shortest route${altE}${fastE} Traffic is not included). The light follows real roads.`;
  }
  const alt = route.alts > 1 ? `（${route.alts}つの候補から、距離がいちばん短い道を選びました。` : '（';
  const fast = route.fastestMin && route.fastestMin < route.min - 1 ? `最速の道なら約 ${Math.round(route.fastestMin)} 分。` : '';
  return `現在地から${esc(s.name)}まで、近道を通る最短距離で道路（車）約 ${kmS} km・約 ${mins} 分${alt}${fast}渋滞は含みません）。光は実際の道路をたどります。`;
}
function refreshRouteBox() {
  const box = document.getElementById('routeBox');
  if (!box || !selected) return;
  const s = selected;
  const has = user && route && route.shrineId === s.id;
  const pending = user && !has && routeConsent === 'road' && !routeErr;
  const big = has ? `<div class="bignum"><div><b data-count="${route.km < 10 ? route.km.toFixed(1) : Math.round(route.km)}" data-dec="${route.km < 10 ? 1 : 0}">0</b><small>km</small></div><div><b data-count="${Math.max(1, Math.round(route.min))}">0</b><small>${TX('分（車）', 'min by car')}</small></div></div>` : '';
  box.innerHTML = `<h3>${TX('現在地から', 'From your location')}</h3>${big}
    <p>${has ? routeText(s) : pending ? TX('道路の経路を調べています…', 'Finding a road route…') : routeErr ? esc(routeErr) : TX('現在地を取ると、ここまでの道路の経路（近道の最短距離）を光の筋で描きます。', 'Share your location, and the road route to this shrine (the shortest way) is drawn as a trail of light.')}</p>
    <p class="meta">${TX('現在地は、この端末の画面の中で使います。道路の経路を調べるときだけ、同意のうえで外部へ送ります（保存はしません）。', 'Your location is used only on this device. It is sent outside only to look up the road route, with your consent, and is not stored.')}</p>
    ${has ? `<button class="btn" type="button" data-route="run">${TX('光で走る', 'Run the light')}</button><button class="btn" type="button" data-route="frame">${TX('経路の全体を見る', 'See the whole route')}</button><button class="btn" type="button" data-route="near">${TX('文化財の近くへ寄る', 'Zoom in to the shrine')}</button>`
          : `<button class="btn" type="button" data-route="${user ? 'road' : 'locate'}">${routeErr ? TX('もう一度調べる', 'Try again') : user ? TX('道路の経路を調べる', 'Look up the road route') : TX('現在地から光の筋をひく', 'Draw a light trail from here')}</button>`}`;
}
// 外部へ送る前の同意
function askConsent() {
  return new Promise((resolve) => {
    const m = $('consent');
    m.hidden = false;
    const done = (v) => { m.hidden = true; m.onclick = null; resolve(v); };
    m.onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) done(b.dataset.c); };
  });
}
async function ensureConsent() {
  if (routeConsent === 'road') return true;
  if ((await askConsent()) === 'road') { routeConsent = 'road'; return true; }
  return false;
}
async function routeAction(kind) {
  const s = selected;
  track.section(LG(), 'route');   // 種類（現在地を取る・道路を調べる…）だけ。位置は送らない
  if (kind === 'locate') {
    locate(async () => {
      if (!(await ensureConsent())) return;
      const target = s || nearestShrine();
      const r = await buildRoute(target);
      if (!r) return;
      toast(EN ? `About ${Math.round(r.km)} km by road to ${shName(target)}. The light will run.` : `${target.name}まで、道路で約${Math.round(r.km)} km。光が走ります。`, 3200);
      startRun();
    });
  } else if (kind === 'road' && user) {
    if (!(await ensureConsent())) return;
    const target = s || nearestShrine();
    const r = await buildRoute(target);
    if (r) startRun();
  } else if (kind === 'run' && route) { startRun(); }
  else if (kind === 'frame' && s && route) { frameRoute(route); }
  else if (kind === 'near' && s) { flyTo({ tx: s._p.x, tz: s._p.z, ty: s._y, dist: isNarrow() ? 1.25 : 0.95, el: isNarrow() ? 0.5 : 0.46, az: cam.az }, 3.2); }
}

// ---------- 近づくと、実際の道路がうっすら見える ----------
// 国土地理院「最適化ベクトルタイル」（experimental_bvmap）の道路の線を、近くのタイルだけ読み込んで地形に重ねる
const ROAD_Z = 14;
function parseMVTRoads(buf) {
  const u8 = new Uint8Array(buf);
  const rd = (s, e) => {
    let i = s;
    const varint = () => { let r = 0, m = 1, c; do { c = u8[i++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r; };
    return { get i() { return i; }, set i(v) { i = v; }, varint, end: e, u8 };
  };
  const readMsg = (s, e, onField) => {
    const r = rd(s, e);
    while (r.i < e) {
      const key = r.varint(), f = key >> 3, wt = key & 7;
      if (wt === 0) onField(f, r.varint(), r.i, r.i, 0);
      else if (wt === 2) { const l = r.varint(), st = r.i; r.i += l; onField(f, null, st, r.i, 2); }
      else if (wt === 5) { r.i += 4; } else if (wt === 1) { r.i += 8; } else break;
    }
  };
  const out = [];
  readMsg(0, u8.length, (f, _v, st, en, wt) => {
    if (f !== 3 || wt !== 2) return;
    let name = '', extent = 4096; const keys = [], vals = [], feats = [];
    readMsg(st, en, (f2, v2, s2, e2, w2) => {
      if (f2 === 1) name = new TextDecoder().decode(u8.subarray(s2, e2));
      else if (f2 === 3) keys.push(new TextDecoder().decode(u8.subarray(s2, e2)));
      else if (f2 === 4) { let val = 0; readMsg(s2, e2, (f3, v3, s3, e3, w3) => { if (w3 === 0) val = v3; }); vals.push(val); }
      else if (f2 === 5) extent = v2;
      else if (f2 === 2) feats.push([s2, e2]);
    });
    if (name !== 'road') return;
    for (const [fs, fe] of feats) {
      let type = 0, tags = [], geo = [];
      const rr = rd(0, 0);
      readMsg(fs, fe, (f4, v4, s4, e4, w4) => {
        if (f4 === 3) type = v4;
        else if (f4 === 2 && w4 === 2) { const q = rd(s4, e4); while (q.i < e4) tags.push(q.varint()); }
        else if (f4 === 4 && w4 === 2) { const q = rd(s4, e4); while (q.i < e4) geo.push(q.varint()); }
      });
      if (type !== 2) continue;                          // 線のみ
      const at = {}; for (let j = 0; j + 1 < tags.length; j += 2) at[keys[tags[j]]] = vals[tags[j + 1]];
      const lines = []; let cur = null, x = 0, y = 0;
      for (let j = 0; j < geo.length;) {
        const ci = geo[j++], id = ci & 7, cnt = ci >> 3;
        if (id === 7) continue;
        for (let c = 0; c < cnt; c++) {
          const dx = geo[j++], dy = geo[j++];
          x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1);
          if (id === 1) { cur = [[x, y]]; lines.push(cur); } else if (cur) cur.push([x, y]);
        }
      }
      out.push({ rank: at.rnkWidth ?? 0, motorway: at.motorway, lines, extent });
    }
  });
  return out;
}
const TRAIL_N = 12;
const trailU = Array.from({ length: TRAIL_N }, () => new THREE.Vector4(0, 0, 0, 0));   // 光の通った場所（先頭→後ろ）x, z, 強さ
const roadMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
  uniforms: { uOp: { value: 0 }, uRev: { value: 0 }, uR: { value: 0.046 }, uTrail: { value: trailU } },
  vertexShader: `
    attribute float aA; uniform float uOp, uRev, uR; uniform vec4 uTrail[${TRAIL_N}]; varying float vA;
    void main(){
      float rv = 0.0;
      for (int i = 0; i < ${TRAIL_N}; i++) { vec2 d = position.xz - uTrail[i].xy; rv = max(rv, exp(-dot(d,d)/(uR*uR))*uTrail[i].z); }
      vA = aA*(uOp + rv*uRev);
      vec3 p = position; p.y += rv*0.012;                    // 浮かび上がる
      gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,
  fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(vec3(0.62,0.80,0.98)*vA, vA); }`,
});
const roadTiles = new Map();         // "x,y" → { mesh } か 読み込み中(null)
let roadBusy = 0, roadCheckAt = 0;
function buildRoadTile(x, y, roads) {
  const n2 = 2 ** ROAD_Z, pos = [], al = [];
  for (const rd of roads) {
    if (rd.rank < 1) continue;                                   // 幅3m未満の小道は省く（見やすさ優先）
    const a = rd.motorway !== 9 ? 0.85 : [0, 0.3, 0.42, 0.56, 0.7][Math.min(4, rd.rank)];
    for (const ln of rd.lines) {
      let prev = null;
      for (const [px, py] of ln) {
        const lon = ((x + px / rd.extent) / n2) * 360 - 180;
        const my = Math.PI * (1 - (2 * (y + py / rd.extent)) / n2);
        const u = (lon - LON0) / (LON1 - LON0), vv = (MY1 - my) / (MY1 - MY0);
        const q = [(u - 0.5) * W, heightLin(u, vv) + 0.012, (vv - 0.5) * H];
        if (prev) { pos.push(...prev, ...q); al.push(a, a); }
        prev = q;
      }
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(al, 1));
  const m = new THREE.LineSegments(g, roadMat);
  m.frustumCulled = false; m.renderOrder = 5;
  scene.add(m);
  return m;
}
async function loadRoadTile(x, y) {
  const key = x + ',' + y;
  if (roadTiles.has(key)) return;
  roadTiles.set(key, null);
  roadBusy++;
  try {
    const r = await fetch(`https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/${ROAD_Z}/${x}/${y}.pbf`);
    if (!r.ok) throw new Error('http ' + r.status);
    const mesh = buildRoadTile(x, y, parseMVTRoads(await r.arrayBuffer()));
    roadTiles.set(key, { mesh });
  } catch (_) { roadTiles.set(key, { mesh: null, failedAt: performance.now() }); }
  finally { roadBusy--; }
}
let roadAhead = null;           // 走行中の「少し先」の位置（先読み用）
function tileOfWorld(x, z) {
  const lon = LON0 + (x / W + 0.5) * (LON1 - LON0), vv = z / H + 0.5, my = MY1 - vv * (MY1 - MY0);
  const n2 = 2 ** ROAD_Z;
  return [Math.floor(((lon + 180) / 360) * n2), Math.floor(((1 - my / Math.PI) / 2) * n2)];
}
function clearTrail() { trailU.forEach((v) => v.set(0, 0, 0, 0)); roadAhead = null; roadMat.uniforms.uRev.value = 0; }
function updateRoads(now) {
  const running = !!run;
  // 近づくほど見える（遠いときは見せない）。普段はごく薄く、光が通る周辺だけ強く浮かび上がる
  const op = Math.min(1, Math.max(0, (3.2 - cam.dist) / 1.4));
  roadMat.uniforms.uOp.value = op * (running ? 0.035 : 0.22);
  roadMat.uniforms.uRev.value = running ? 1.0 : 0;
  if (op <= 0 || now - roadCheckAt < 200 || roadBusy >= 8) return;
  roadCheckAt = now;
  const foci = [tileOfWorld(cam.tx, cam.tz)];
  if (running && roadAhead) roadAhead.forEach((q) => foci.push(tileOfWorld(q.x, q.z)));   // 先の道のタイルを先読み
  const R = running ? 1 : cam.dist < 1.2 ? 2 : 1;
  for (const [cx, cy] of foci) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { if (roadBusy < 8) loadRoadTile(cx + dx, cy + dy); }
  // 離れたタイルは捨てる
  if (roadTiles.size > 70) {
    const [cx, cy] = foci[0];
    for (const [key, v] of roadTiles) {
      const [kx, ky] = key.split(',').map(Number);
      if (v && Math.max(Math.abs(kx - cx), Math.abs(ky - cy)) > 5) { if (v.mesh) { scene.remove(v.mesh); v.mesh.geometry.dispose(); } roadTiles.delete(key); }
    }
  }
}

// ---------- うんと近づくと、建物が立体で並ぶ（街並み） ----------
// 同じ「最適化ベクトルタイル」の building 層（z16 が細かい）を、寄ったときだけ近くのタイルを読み込む。高さのデータは無いので、広さに応じた低い箱にする
const BLD_Z = 16;
function parseMVTBuildings(buf) {
  const u8 = new Uint8Array(buf); let i = 0;
  const vi = () => { let v = 0, m = 1, c; do { c = u8[i++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; };
  const each = (s, e, fn) => { const sv = i; i = s; while (i < e) { const k = vi(), f = k >> 3, w = k & 7; if (w === 2) { const l = vi(), st = i; i += l; fn(f, st, i, 2, 0); } else if (w === 0) fn(f, 0, 0, 0, vi()); else if (w === 5) i += 4; else if (w === 1) i += 8; else break; } i = sv; };
  const out = [];
  each(0, u8.length, (f, st, en, w) => {
    if (f !== 3 || w !== 2) return;
    let name = '', extent = 4096; const feats = [];
    each(st, en, (f2, s2, e2, w2, v2) => { if (f2 === 1) name = new TextDecoder().decode(u8.subarray(s2, e2)); else if (f2 === 5) extent = v2; else if (f2 === 2) feats.push([s2, e2]); });
    if (name !== 'building') return;
    for (const [fs, fe] of feats) {
      let type = 0; const geo = [];
      each(fs, fe, (f4, s4, e4, w4, v4) => { if (f4 === 3) type = v4; else if (f4 === 4 && w4 === 2) { const sv = i; i = s4; while (i < e4) geo.push(vi()); i = sv; } });
      if (type !== 3) continue;                          // 面のみ
      const rings = []; let cur = null, x = 0, y = 0;
      for (let j = 0; j < geo.length;) {
        const ci = geo[j++], id = ci & 7, cnt = ci >> 3;
        if (id === 7) continue;
        for (let c = 0; c < cnt; c++) {
          const dx = geo[j++], dy = geo[j++];
          x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1);
          if (id === 1) { cur = [[x, y]]; rings.push(cur); } else if (cur) cur.push([x, y]);
        }
      }
      out.push({ rings, extent });
    }
  });
  return out;
}
const bldWallMat = new THREE.MeshBasicMaterial({ color: 0x1c2a44, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
const bldRoofMat = new THREE.MeshBasicMaterial({ color: 0x2a3b5c, transparent: true, opacity: 0, depthWrite: false });
const bldEdgeMat = new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
// 読み込む範囲（中心から3区画）の端で四角く切れて見えないよう、中心から遠い建物ほど薄くする
const BLD_TILE_W = 360 / 2 ** BLD_Z;  // 1区画の幅（世界単位）
const bldFade = { uC: { value: new THREE.Vector2() }, uIn: { value: BLD_TILE_W * 1.8 }, uOut: { value: BLD_TILE_W * 2.9 } };
for (const m of [bldWallMat, bldRoofMat, bldEdgeMat]) m.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, bldFade);
  sh.vertexShader = 'varying vec2 vBldW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vBldW = (modelMatrix * vec4(transformed, 1.0)).xz;');
  sh.fragmentShader = 'varying vec2 vBldW;\nuniform vec2 uC;\nuniform float uIn, uOut;\n' + sh.fragmentShader.replace('#include <premultiplied_alpha_fragment>', 'gl_FragColor.a *= 1.0 - smoothstep(uIn, uOut, distance(vBldW, uC));\n #include <premultiplied_alpha_fragment>');
};
const bldTiles = new Map();          // "x,y" → { group } か 読み込み中(null)
let bldBusy = 0, bldCheckAt = 0;
function buildBldTile(x, y, blds) {
  const n2 = 2 ** BLD_Z, wall = [], roof = [], edge = [];
  for (const b of blds) {
    const ext = b.rings[0]; if (!ext || ext.length < 4) continue;
    const ll = ext.map(([px, py]) => { const lon = ((x + px / b.extent) / n2) * 360 - 180, my = Math.PI * (1 - (2 * (y + py / b.extent)) / n2); return [(lon - LON0) / (LON1 - LON0), (MY1 - my) / (MY1 - MY0)]; });
    let cu = 0, cv = 0; ll.forEach(([u, v]) => { cu += u; cv += v; }); cu /= ll.length; cv /= ll.length;
    const pts = ll.map(([u, v]) => [(u - 0.5) * W, (v - 0.5) * H]);
    let area = 0; for (let k = 0; k + 1 < pts.length; k++) area += pts[k][0] * pts[k + 1][1] - pts[k + 1][0] * pts[k][1];
    area = Math.abs(area) / 2;                           // 世界単位の広さ（1単位 ≒ 90km）
    const base = heightLin(cu, cv) + 0.0115;             // 道路の線（+0.012）とほぼ同じ高さに置く
    const h = Math.min(0.00022, Math.max(0.00004, Math.sqrt(area) * 0.45));   // 大きい建物ほど少し高く（見た目用・幅の半分ほど）
    const top = base + h;
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
      wall.push(ax, base, az, bx, base, bz, bx, top, bz, ax, base, az, bx, top, bz, ax, top, az);
      edge.push(ax, top, az, bx, top, bz);
    }
    const ring = pts.slice(0, -1).map(([px, pz]) => new THREE.Vector2(px, pz));
    if (ring.length >= 3) for (const [a, b2, c] of THREE.ShapeUtils.triangulateShape(ring, [])) roof.push(ring[a].x, top, ring[a].y, ring[b2].x, top, ring[b2].y, ring[c].x, top, ring[c].y);
  }
  if (!wall.length) return null;
  const gp = new THREE.Group();
  const mk = (arr, Cls, mat) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); const m = new Cls(g, mat); m.frustumCulled = false; m.renderOrder = 4; gp.add(m); };
  mk(wall, THREE.Mesh, bldWallMat); if (roof.length) mk(roof, THREE.Mesh, bldRoofMat); mk(edge, THREE.LineSegments, bldEdgeMat);
  scene.add(gp);
  return gp;
}
async function loadBldTile(x, y) {
  const key = x + ',' + y;
  if (bldTiles.has(key)) return;
  bldTiles.set(key, null);
  bldBusy++;
  try {
    const r = await fetch(`https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/${BLD_Z}/${x}/${y}.pbf`);
    if (!r.ok) throw new Error('http ' + r.status);
    bldTiles.set(key, { group: buildBldTile(x, y, parseMVTBuildings(await r.arrayBuffer())) });
  } catch (_) { bldTiles.set(key, { group: null }); }
  finally { bldBusy--; }
}
function updateBuildings(now) {
  const op = Math.min(1, Math.max(0, (0.15 - cam.dist) / 0.07));   // dist 0.15 から見え始め、0.08 でくっきり（読み込む範囲より遠くでは見せない）
  bldWallMat.opacity = op * 0.55; bldRoofMat.opacity = op * 0.75; bldEdgeMat.opacity = op * 0.5;
  bldFade.uC.value.set(cam.tx, cam.tz);
  if (op <= 0 || run || now - bldCheckAt < 250 || bldBusy >= 6) return;
  bldCheckAt = now;
  const lon = LON0 + (cam.tx / W + 0.5) * (LON1 - LON0), my = MY1 - (cam.tz / H + 0.5) * (MY1 - MY0), n2 = 2 ** BLD_Z;
  const cx = Math.floor(((lon + 180) / 360) * n2), cy = Math.floor(((1 - my / Math.PI) / 2) * n2);
  const R = 3;
  for (let d = 0; d <= R; d++) for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) {   // 近い順に読む
    if (Math.max(Math.abs(dx), Math.abs(dy)) === d && bldBusy < 6) loadBldTile(cx + dx, cy + dy);
  }
  if (bldTiles.size > 90) {
    for (const [key, v] of bldTiles) {
      const [kx, ky] = key.split(',').map(Number);
      if (v && Math.max(Math.abs(kx - cx), Math.abs(ky - cy)) > 6) { if (v.group) { scene.remove(v.group); v.group.children.forEach((m) => m.geometry.dispose()); } bldTiles.delete(key); }
    }
  }
}

// ---------- カメラ ----------
const cam ={ tx: 0, ty: 0, tz: 0, dist: 24, az: 0, el: 0.66 };
const deg = Math.PI / 180;
function homeState() {
  const aspect = innerWidth / innerHeight;
  const vf = camera.fov * deg;
  const hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
  // 日本列島の幅(約16単位)が画面幅に収まる距離
  const distW = (W * 0.5 * 0.92) / Math.tan(hf / 2) / Math.cos(0.4);
  const distH = (H * 0.46) / Math.tan(vf / 2);
  const c = toWorld(137.2, 37.3);
  if (aspect < 0.8) {
    // スマホ縦: 列島の長い向き（南西→北東）を画面の縦に近づけ、真上寄りから大きく見せる
    // 掲載している地域が画面の外に出ないよう、中心を地域の広がりの真ん中へ寄せる
    const xs = areas.map((a) => a._p.x), zs = areas.map((a) => a._p.z), wide = areas.length > 6, k = areas.length ? (wide ? 1 : 0.5) : 0;
    let ax = areas.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : c.x, az = areas.length ? (Math.min(...zs) + Math.max(...zs)) / 2 : c.z;
    // 全国に地域があるときは、下の案内文に九州が隠れないよう、中心を南西へずらして（地図を上へ寄せて）少し遠くから見る
    // 右上のボタンの列に東北・関東が隠れないよう、東へもずらす（地図が左へ寄る）
    if (wide) { ax += (Math.max(...xs) - ax) * 0.25; az += (Math.max(...zs) - az) * 0.6; }
    return { tx: c.x + (ax - c.x) * k, ty: 0, tz: c.z + (az - c.z) * k, dist: Math.max(15, distH * 0.62) * (wide ? 2.3 : 1), az: -0.62, el: 0.98 };
  }
  return { tx: c.x, ty: 0, tz: c.z, dist: Math.max(20, Math.min(distW, distH * 1.6)) * 1.18, az: 0, el: 0.7 };
}
let HOME = homeState();
Object.assign(cam, HOME);
let curArea = null;                 // いま見ている地域（全国を見ているときは null）
const FAR_DIST = 2.2;               // これより遠いと、地域のあかりだけを見せる
// 地方のように広い地域を見ているときは、その地域の寄った距離より少し遠くまでを「近い」とみなす
const isFar = () => !selected && cam.dist > (curArea ? Math.max(FAR_DIST, areaState(curArea).dist * 1.3) : FAR_DIST);
const HINT_FAR = 'あかりをタップすると、その地域へ近づきます', HINT_NEAR = 'あかりをタップすると、その文化財が開きます';
function areaState(a) {
  const narrow = innerWidth / innerHeight < 0.8;
  return { tx: a._p.x, ty: a._y, tz: a._p.z + (narrow ? 0.012 : 0), dist: (a.view || 0.34) * (narrow ? 1.7 : 1), az: 0, el: narrow ? 1.05 : 0.85 };
}
function syncBack() {
  const b = $('btnBack');
  if (selected) { b.hidden = false; b.textContent = '← ' + (curArea ? (curArea.short || curArea.name) + 'の一覧へ' : '全国へ'); }
  else if (curArea) { b.hidden = false; b.textContent = '← 全国を見る'; }
  else b.hidden = true;
}
function enterArea(a, dur = 4.2) {
  curArea = a; touched = false; hint.classList.add('off');
  flyTo(areaState(a), dur, () => { hint.textContent = HINT_NEAR; hint.classList.remove('off'); syncBack(); });
}

function applyCamera() {
  // 何かの拍子に数値が壊れたら、全景の位置へ戻す（地図が真っ黒のまま動かなくなるのを防ぐ）
  if (![cam.tx, cam.ty, cam.tz, cam.dist, cam.az, cam.el].every(Number.isFinite)) { flight = null; run = null; Object.assign(cam, homeState()); }
  const ce = Math.cos(cam.el), se = Math.sin(cam.el);
  camera.position.set(
    cam.tx + cam.dist * ce * Math.sin(cam.az),
    cam.ty + cam.dist * se,
    cam.tz + cam.dist * ce * Math.cos(cam.az));
  camera.lookAt(cam.tx, cam.ty, cam.tz);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  if (!w || !h) return;                       // 画面の大きさが一瞬0になるときは、何もしない
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w / h < 0.8 ? 50 : 42;
  camera.updateProjectionMatrix();
  markerMat.uniforms.uK.value = Math.max(0.8, Math.min(1.4, h / 800));
  if (moteMat) moteMat.uniforms.uK.value = markerMat.uniforms.uK.value;
  userMat.uniforms.uK.value = markerMat.uniforms.uK.value;
  routeMat.uniforms.uPxK.value = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
  if (!selected && !flight) { HOME = homeState(); if (!touched) Object.assign(cam, curArea ? areaState(curArea) : HOME); }
}
addEventListener('resize', resize);

// ---------- 飛行（全景 → 神社のすぐ近くへ、徐々に）----------
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
let flight = null;
function flyTo(goal, dur, onDone) {
  const from = { ...cam };
  const travel = Math.hypot(goal.tx - from.tx, goal.tz - from.tz);
  const arc = Math.min(2.4, 1 + travel * 0.07);          // 近い移動では高く上がらない
  let dAz = goal.az - from.az;
  dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
  const T = reduce ? 0.01 : dur;
  flight = { from, goal, t0: performance.now(), T: T * 1000, arc, dAz, onDone };
}
function stepFlight(now) {
  if (!flight) return;
  const f = flight;
  const t = Math.min(1, (now - f.t0) / f.T);
  const pos = ease(smooth(0, 0.82, t));                   // 位置は先に寄せる
  const zoom = ease(t);                                   // 距離はゆっくり詰める
  cam.tx = f.from.tx + (f.goal.tx - f.from.tx) * pos;
  cam.tz = f.from.tz + (f.goal.tz - f.from.tz) * pos;
  cam.ty = f.from.ty + (f.goal.ty - f.from.ty) * pos;
  const ld = Math.log(f.from.dist) + (Math.log(f.goal.dist) - Math.log(f.from.dist)) * zoom;
  cam.dist = Math.exp(ld + Math.sin(Math.PI * t) * Math.log(f.arc));
  cam.el = f.from.el + (f.goal.el - f.from.el) * ease(smooth(0.1, 1, t));
  cam.az = f.from.az + f.dAz * ease(smooth(0.05, 0.95, t));
  if (t >= 1) { const cb = f.onDone; flight = null; cb && cb(); }
}

// ---------- 入力 ----------
// PC: 左ドラッグ=3Dで回す（向き・傾き）／右ドラッグ（Shift+左ドラッグも可）=列島を動かす／ホイール=寄り引き
// スマホ: 1本指=3Dで回す／2本指=ドラッグで列島を動かす・ピンチで寄り引き・ひねりで向き
const ptrs = new Map();
let drag = null, gesture = null, tapCandidate = null, dragMode = 'pan', touched = false;
const gestureOf = () => { const [a, b] = [...ptrs.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; };
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* 擬似イベントでは取れない */ }
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 1) {
    drag = { x: e.clientX, y: e.clientY };
    tapCandidate = { x: e.clientX, y: e.clientY, t: performance.now() };
    dragMode = (e.button === 2 || e.shiftKey) ? 'pan' : 'orbit';
    canvas.style.cursor = 'grabbing';
  }
  if (ptrs.size === 2) { gesture = gestureOf(); tapCandidate = null; }
});
canvas.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) { hoverCheck(e); return; }
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (flight) return;
  if (run) {                                   // 走行中は、ピンチで寄り引きだけ
    if (ptrs.size === 2 && gesture) { const g = gestureOf(); if (g.d > 1 && gesture.d > 1) runZoom = Math.min(3, Math.max(0.35, runZoom * (gesture.d / g.d))); gesture = g; }
    return;
  }
  if (ptrs.size === 1 && drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (tapCandidate && Math.hypot(e.clientX - tapCandidate.x, e.clientY - tapCandidate.y) > 8) tapCandidate = null;
    if (!tapCandidate) {
      if (dragMode === 'orbit') { cam.az -= dx * 0.005; cam.el = Math.min(1.25, Math.max(0.28, cam.el + dy * 0.004)); touched = true; }
      else panBy(dx, dy);
    }
    drag = { x: e.clientX, y: e.clientY };
  } else if (ptrs.size === 2 && gesture) {
    const g = gestureOf();
    if (g.d > 1 && gesture.d > 1) zoomBy(gesture.d / g.d);
    let da = g.ang - gesture.ang; da = Math.atan2(Math.sin(da), Math.cos(da));
    cam.az += da;
    panBy(g.cx - gesture.cx, g.cy - gesture.cy);
    touched = true;
    gesture = g;
  }
});
const endPtr = (e) => {
  const was = ptrs.has(e.pointerId);
  ptrs.delete(e.pointerId);
  if (was && ptrs.size === 0) {
    if (tapCandidate && performance.now() - tapCandidate.t < 600) pickAt(e.clientX, e.clientY);
    drag = null; gesture = null; tapCandidate = null; canvas.style.cursor = 'grab';
  } else if (ptrs.size === 1) { drag = { ...[...ptrs.values()][0] }; gesture = null; tapCandidate = null; }
};
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const k = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0012));      // ctrl付き=タッチパッドのピンチ
  if (run) runZoom = Math.min(3, Math.max(0.35, runZoom * k));
  else if (!flight) zoomBy(k);
}, { passive: false });
function zoomBy(k) {
  const lim = selected ? [0.03, Math.max(3.2, HOME.dist * 1.1)] : [0.05, HOME.dist * 1.15];
  cam.dist = Math.min(lim[1], Math.max(lim[0], cam.dist * k));
  touched = true;
}
// 地図をつかんで動かす（画面の動きに合わせて、注目点を地面の上で動かす）
function panBy(dx, dy) {
  touched = true;
  const s = (2 * cam.dist * Math.tan((camera.fov * deg) / 2)) / innerHeight;   // 画面1pxあたりの世界の長さ
  const rx = Math.cos(cam.az), rz = -Math.sin(cam.az);                           // 画面の右向き
  const fx = -Math.sin(cam.az), fz = -Math.cos(cam.az);                          // 画面の奥向き
  const k = s / Math.max(Math.sin(cam.el), 0.35);
  cam.tx = Math.min(W / 2, Math.max(-W / 2, cam.tx - dx * s * rx + dy * k * fx));
  cam.tz = Math.min(H / 2, Math.max(-H / 2, cam.tz - dx * s * rz + dy * k * fz));
}

// 画面上の位置から一番近い光を探す（指で押しやすいよう半径は大きめ）
const tmpV = new THREE.Vector3();
function screenOf(s) {
  tmpV.set(s._p.x, s._y + 0.003, s._p.z).project(camera);
  return { x: (tmpV.x * 0.5 + 0.5) * innerWidth, y: (-tmpV.y * 0.5 + 0.5) * innerHeight, z: tmpV.z };
}
function nearest(px, py, r) {
  let best = null, bd = r;
  for (const s of shrines) {
    if (s._off) continue;   // 区分で隠した文化財は、タップでも選ばない
    const q = screenOf(s);
    if (q.z > 1) continue;
    const d = Math.hypot(q.x - px, q.y - py);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
function pickAt(x, y) {
  if (isFar()) {   // 全景：地域のあかりを選ぶ
    let best = null, bd = 64;
    for (const a of areas) { const q = screenOf(a); if (q.z > 1) continue; const d = Math.hypot(q.x - x, q.y - y); if (d < bd) { bd = d; best = a; } }
    if (best) enterArea(best);
    return;
  }
  const s = nearest(x, y, isNarrow() ? 38 : 28);
  if (s) selectShrine(s.id);
}
function hoverCheck(e) { canvas.style.cursor = nearest(e.clientX, e.clientY, 24) ? 'pointer' : 'grab'; }

// ---------- 画面表示（写真 → 項目リスト）----------
let selected = null, seq = 0;
const photoEl = $('photo'), sheetEl = $('sheet'), bodyEl = $('sheetBody');
const hint = $('hint');
const chipsEl = $('chips');

shrines.forEach((s) => {
  const b = document.createElement('button');
  b.className = 'chip'; b.type = 'button'; b.textContent = (EN && enData.shrines[s.id] ? enData.shrines[s.id].name : s.name); b.dataset.id = s.id;
  b.addEventListener('click', () => selectShrine(s.id));
  chipsEl.appendChild(b);
});

// 区分で絞り込む（すべて／国宝／国指定／国選定（重伝建）／国選択（記録選択の無形）／国登録／県指定／市指定）。選んだ区分は、この端末に覚えておく
const FILTER_KEY = 'bunkazai-note-filter';
const DESIGS = ['国宝', '国指定', '国選定', '国選択', '国登録', '県指定', '市指定'].filter((d) => shrines.some((s) => s.designation === d));
// 置き場所は下の一覧の左端（スマホでは画面の下が混んでいるので、帯を増やさない）
const filterEl = document.createElement('label');
filterEl.className = 'dsel'; filterEl.id = 'dfilter';
filterEl.innerHTML = `<span>区分</span><select aria-label="区分で絞り込む">${['', ...DESIGS].map((d) => `<option value="${d}">${d || 'すべて'}（${d ? shrines.filter((s) => s.designation === d).length : shrines.length}）</option>`).join('')}</select>`;
chipsEl.prepend(filterEl);
const filterSel = filterEl.querySelector('select');
let curFilter = '';
function applyFilter(d) {
  if (d && !DESIGS.includes(d)) d = '';
  curFilter = d;
  shrines.forEach((s, i) => { const on = !d || s.designation === d; s._off = !on; mOn[i] = on ? 1 : 0; });
  mGeo.attributes.aOn.needsUpdate = true;
  const off = new Set(shrines.filter((s) => s._off).map((s) => s.id));
  chipsEl.querySelectorAll('.chip[data-id]').forEach((b) => { b.hidden = off.has(b.dataset.id); });
  filterSel.value = d; filterEl.classList.toggle('on', !!d);
  chipsEl.scrollLeft = 0;
  try { localStorage.setItem(FILTER_KEY, d); } catch (e) { /* 保存できなくても絞り込みは効く */ }
}
filterSel.addEventListener('change', () => applyFilter(filterSel.value));
{
  let d0 = '';
  try { d0 = localStorage.getItem(FILTER_KEY) || ''; } catch (e) { d0 = ''; }
  const linked = shrines.find((s) => s.id === new URLSearchParams(location.search).get('s'));
  if (linked && d0 && linked.designation !== d0) d0 = '';   // 直接リンクで開いた文化財が隠れないように
  applyFilter(d0);
}

// 指定・登録された時期で並べ替える（下の一覧と探す窓）。和暦（昭和47年など）を西暦に直して比べる。選んだ並びは、この端末に覚えておく
const SORT_KEY = 'bunkazai-note-sort';
const ERA0 = { '明治': 1867, '大正': 1911, '昭和': 1925, '平成': 1988, '令和': 2018 };
function desigYear(s) {
  const m = /(明治|大正|昭和|平成|令和)(元|\d+)年/.exec(s.designated || '');
  return m ? ERA0[m[1]] + (m[2] === '元' ? 1 : Number(m[2])) : null;
}
shrines.forEach((s, i) => { s._dy = desigYear(s); s._ord = i; });
const shrineById = new Map(shrines.map((s) => [s.id, s]));   // 2万件あるので、1件ずつ全件から探さない
chipsEl.querySelectorAll('.chip[data-id]').forEach((b) => {
  const s = shrineById.get(b.dataset.id);
  if (s && s.designated) { const y = document.createElement('small'); y.className = 'yr'; y.textContent = s.designated; b.appendChild(y); }
});
const SORTS = [['', 'いつもの順'], ['new', '指定が新しい順'], ['old', '指定が古い順']];
const sortEl = document.createElement('label');
sortEl.className = 'dsel'; sortEl.id = 'dsort';
sortEl.innerHTML = `<span>並び</span><select aria-label="指定・登録された時期で並べ替える">${SORTS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>`;
filterEl.after(sortEl);
const sortSel = sortEl.querySelector('select');
let curSort = '';
function sortList(list) {   // 年の分からない物は最後に。同じ年は、いつもの順
  if (!curSort) return list;
  const k = curSort === 'new' ? -1 : 1;
  return list.slice().sort((a, b) => (a._dy == null) - (b._dy == null) || k * ((a._dy || 0) - (b._dy || 0)) || a._ord - b._ord);
}
function applySort(v) {
  if (!SORTS.some(([x]) => x === v)) v = '';
  curSort = v;
  const byId = new Map([...chipsEl.querySelectorAll('.chip[data-id]')].map((b) => [b.dataset.id, b]));
  sortList(shrines).forEach((s) => { const b = byId.get(s.id); if (b) chipsEl.appendChild(b); });   // 区分と並びの選択欄は先頭のまま
  chipsEl.classList.toggle('by-year', !!v);
  sortSel.value = v; sortEl.classList.toggle('on', !!v);
  chipsEl.scrollLeft = 0;
  if (!$('finder').hidden) renderFinder();
  try { localStorage.setItem(SORT_KEY, v); } catch (e) { /* 保存できなくても並べ替えは効く */ }
}
sortSel.addEventListener('change', () => applySort(sortSel.value));
{
  let v0 = '';
  try { v0 = localStorage.getItem(SORT_KEY) || ''; } catch (e) { v0 = ''; }
  applySort(v0);
}

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function refs(ids) {
  if (!ids || !ids.length) return '';
  return ids.map((id) => `<a class="sup" href="#src-${esc(id)}" data-src="${esc(id)}">[${esc(srcMap[id]?.label ?? id)}]</a>`).join('');
}
const TYPE = { fact: ['fact', U('wasFact', '事実')], tradition: ['trad', U('wasTradition', '伝承')], guess: ['guess', U('wasGuess', '推測')], todo: ['todo', U('toConfirm', '要確認')] };
function stBadge(status) { return status && status !== 'verified' ? `<span class="badge todo">${U('toConfirm', '要確認')}</span>` : ''; }
function item(f) {
  if (!f) return `<p><span class="badge todo">${U('toConfirm', '要確認')}</span></p>`;
  if (typeof f === 'string') return `<p>${esc(f)}</p>`;
  const t = f.type && TYPE[f.type] ? `<span class="badge ${TYPE[f.type][0]}">${TYPE[f.type][1]}</span>` : '';
  return `<p>${t}${esc(f.text)}${refs(f.src)}${stBadge(f.status)}</p>`;
}
function sourceList(ids) {
  const used = [...new Set(ids)].filter((id) => srcMap[id]);
  if (!used.length) return '';
  return `<h3>${U('sources', '出典')}</h3><ul class="src">` + used.map((id) => {
    const s = srcMap[id];
    // url_hijacked：公式サイトの該当ページが乗っ取られている出典は、リンクにせず理由だけ示す（tools/check_source_urls.py --mark が付ける）
    const url = s.url_hijacked ? ` ${TX('（URLは非掲載。公式サイトの該当ページが現在乗っ取られているため）', '(URL not shown: the official page is currently hijacked)')}`
      : s.url ? ` <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a>` : '';
    return `<li id="src-${esc(id)}"><b>[${esc(s.label ?? id)}]</b> ${esc(s.title)}${s.publisher ? TX('（', ' (') + esc(s.publisher) + TX('）', ')') : ''}${url}${s.accessed ? TX('（閲覧 ', ' (viewed ') + esc(s.accessed) + TX('）', ')') : ''}</li>`;
  }).join('') + `</ul>`;
}

// 写真（権利確認済みのもの・AI生成画像・プレースホルダー）
function photoHTML(s) {
  const p = s.photo || { kind: 'placeholder' };
  if (p.kind === 'photo' && p.src) {
    return `<div class="ph-frame"><img src="${esc(p.src)}" alt="${esc(s.name)}" loading="lazy"></div>
      <figcaption>${TX('写真：', 'Photo: ')}${esc(p.credit || '')}${TX('／', ' / ')}${esc(p.license || '')}${p.source_url ? TX('／', ' / ') + '<a href="' + esc(p.source_url) + '" target="_blank" rel="noopener">' + TX('出典', 'source') + '</a>' : ''}</figcaption>`;
  }
  if (p.kind === 'ai' && p.src) {
    return `<div class="ph-frame"><img src="${esc(p.src)}" alt="${esc(s.name)}"><div class="ph-tag ai" title="${TX('AIによるイメージ図です。実物の写真ではありません。', 'An AI-made illustration. It does not show the real shrine buildings or sacred object.')}">${TX('AIイメージ図', 'AI illustration')}</div></div>
      <figcaption>${TX('AIによるイメージ図です。実物の写真ではありません。', 'An AI-made illustration. It does not show the real object.')}${(() => { const n = EN ? (p.note_en || '') : (p.note || ''); return n && !/実物|real/.test(n) ? ' ' + esc(n) : ''; })()}</figcaption>`;
  }
  return `<div class="ph-frame">${toriiSVG()}<div class="ph-tag">${TX('絵は準備中です（AIによるイメージ図を、順に掲載します）', 'Photo coming soon (we add photos as their rights are confirmed)')}</div></div>
    <figcaption>${esc((EN && enData.shrines[s.id] ? enData.shrines[s.id].name : s.name))}</figcaption>`;
}
function toriiSVG() {   // 仮の絵：月の下の、お堂の影
  return `<svg viewBox="0 0 400 300" role="img" aria-label="お堂のシルエット（仮の絵）"><defs>
    <radialGradient id="mg" cx="70%" cy="22%" r="60%"><stop offset="0" stop-color="#bfe9df" stop-opacity=".5"/><stop offset="1" stop-color="#0c0f1e" stop-opacity="0"/></radialGradient></defs>
    <rect width="400" height="300" fill="url(#mg)"/>
    <circle cx="286" cy="62" r="17" fill="#dff5ef" opacity=".85"/>
    <path d="M0 244 Q120 214 220 232 T400 220 V300 H0Z" fill="#090b16"/>
    <g fill="#161c34" stroke="#2f3c69" stroke-width="1"><path d="M84 150 Q140 138 200 96 Q260 138 316 150 L324 164 H76Z"/><rect x="112" y="164" width="176" height="14"/>
    <rect x="122" y="178" width="156" height="66"/><path d="M186 244 V200 H214 V244" fill="#0c0f1e"/></g></svg>`;
}

function setSheet(html, book = false) {
  sheetEl.classList.toggle('book', book);
  bodyEl.innerHTML = html; bodyEl.scrollTop = 0;
  if (book) initBook();
}

// 宿の候補（PR）。解説とは見出しで分け、先頭に広告表記・リンクは rel="sponsored"。金額は載せない（条件なしの金額は規約で禁止）
const STAY_HOST = 'https://hb.afl.rakuten.co.jp/';
function staysHTML(id) {
  const head = `<h3 class="chh sub">${TX('宿', 'Stays nearby')} <span class="badge pr">${TX('PR・広告', 'PR / ads')}</span></h3>`;
  const list = (staysMap[id] || []).filter((h) => h && h.url && String(h.url).startsWith(STAY_HOST));
  if (!list.length) {
    return `${head}<div class="prbox">${id in staysMap ? TX('周辺に宿泊施設が少ないため、候補はありません。', 'There are few places to stay nearby, so no candidates are listed.') : TX('宿の候補は、準備中です。未訪問の宿は「候補」として表記します。', 'Stay candidates are being prepared. Places we have not visited are marked as "candidate".')}</div>`;
  }
  const at = staysData.fetched_at ? `${TX('（', ' (as of ')}${esc(staysData.fetched_at)}${TX(' 時点）', ')')}` : '';
  return `${head}<div class="prbox stays">
    <ul class="staylist">${list.map((h) => `<li><a href="${esc(h.url)}" target="_blank" rel="sponsored noopener">${esc(h.name)}</a><small><span class="badge cand">${TX('候補', 'candidate')}</span>${esc(h.area || '')}${TX('｜評価 ', ' | rating ')}${esc(h.review_average)}${TX('（', ' (')}${esc(h.review_count)}${TX('件）', ' reviews)')}</small></li>`).join('')}</ul>
    <p class="meta">${TX('PR・広告を含みます（楽天トラベルのアフィリエイトリンク）。評価・件数は楽天トラベル', 'Contains PR / advertising (Rakuten Travel affiliate links; Japanese site). Ratings and review counts are from Rakuten Travel')}${at}${TX('。料金・空室は変動します。最新は楽天トラベルで確認してください。未訪問のため「おすすめ」ではなく「候補」として載せています。', '. Prices and availability change; check Rakuten Travel for the latest. We have not stayed at these places, so they are listed as candidates, not recommendations.')}</p></div>`;
}

// 行ってみたい店（候補）。広告ではない（アフィリエイトではない）。Googleマップの口コミを参考に選んだ候補で、評価の数字・住所・口コミの原文は載せない（Google Maps Platform の規約で、保存して再掲載できるのは place_id だけ）。
// 載せるのは、店名・ジャンル・店自身のサイトまたはSNS等のリンク・place_id から作る「Googleマップで見る」リンク。データが無い神社には何も出さない
const FOOD_KIND = { official: ['公式サイト', 'Official site'], sns: ['店のSNS', 'Shop social media'], portal: ['紹介ページ', 'Info page'] };
function foodsHTML(id) {
  const x = foodsMap[id];
  const items = ((x && x.items) || []).filter((h) => h && h.name && h.place_id);
  if (!items.length) return '';
  const at = x.fetched ? `${TX('（', ' (as of ')}${esc(x.fetched)}${TX(' 時点）', ')')}` : '';
  const gmap = (h) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(h.name)}&query_place_id=${encodeURIComponent(h.place_id)}`;
  // food / fk は押下の計測用（どの神社・何語・何番目の店のどの種類のリンクか。店名は送らない）
  const link = (u, ja, en, food, fk) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer" data-food="${food}" data-fk="${fk}">${TX(ja, en)}</a>`;
  return `<h3 class="chh sub">${TX('行ってみたい店（候補）', 'Places to try nearby (candidates)')}</h3>
    <div class="prbox stays">
    <ul class="foodlist">${items.map((h, i) => {
      const kind = FOOD_KIND[h.url_kind] ? h.url_kind : 'official', k = FOOD_KIND[kind];
      const shop = /^https:\/\//i.test(h.url || '') || /^http:\/\//i.test(h.url || '') ? link(h.url, k[0], k[1], 'link', `${kind}_p${i + 1}`) : '';
      return `<li><span class="fname">${esc(h.name)}</span><small><span class="badge cand">${esc(h.genre ? TX(h.genre.ja, h.genre.en) : '')}</span>${link(gmap(h), 'Googleマップで見る', 'View on Google Maps', 'gmap', `p${i + 1}`)}${shop}</small></li>`;
    }).join('')}</ul>
    <p class="meta">${TX('神社の近くにある店の候補です。Googleマップの口コミ評価を参考に選びました' + at + '。私たちは実際には訪れていません。営業日・時間・料金は、各店のサイトやGoogleマップでご確認ください。広告・アフィリエイトではありません。', 'Candidate places to eat near the shrine, chosen with reference to Google Maps reviews' + at + '. We have not visited them ourselves. Please check opening days, hours and prices on each shop page or on Google Maps. This is not advertising or an affiliate link.')}</p></div>`;
}
// 名産・お取り寄せ（楽天市場のアフィリエイト）。「行ってみたい店（候補）」の枠（foodsHTML・広告ではない）とは別枠。金額・画像は載せない。データが無い神社には何も出さない
const SPEC_HOST = 'https://hb.afl.rakuten.co.jp/';
// 「この社を選んだ理由」：掲載基準①②③ごとの根拠と、選んだ理由・確かめきれていない点（selection.json。台帳が正本）
function selectionHTML(id) {
  const x = selMap[id];
  if (!x) return '';
  const o = EN ? x.en : null;
  if (EN && !o) return '';
  const crit = [['A1', TX('① 参拝の体制', '① Visiting arrangements')], ['A2', TX('② 公的な裏づけのある由緒', '② History backed by public records')], ['A3', TX('③ 古事記・日本書紀とのつながり', '③ Link to the Kojiki and Nihon Shoki')]];
  const open = (EN ? o.open : x.open) || [];
  return `<h3 class="chh sub">${TX('この社を選んだ理由', 'Why this shrine is listed')}</h3>
    <div class="selbox">
      <p class="selreason">${esc(EN ? o.reason : x.reason)}</p>
      <dl>${crit.map(([k, lab]) => `<dt>${lab}</dt><dd>${esc(EN ? o[k] : x[k].text)}${refs(x[k].src)}</dd>`).join('')}</dl>
      ${open.length ? `<details><summary>${TX('確かめきれていない点（' + open.length + '件）', 'Not yet confirmed (' + open.length + ')')}</summary><ul>${open.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></details>` : ''}
      <p class="meta">${TX('3つの基準の説明は', 'About the three criteria: ')}<a href="${EN ? '../criteria-en.html' : '../criteria.html'}">${TX('掲載基準', 'Listing criteria')}</a>${TX('。社格は目安であり、神社の優劣を示すものではありません。', '. Shrine rank is only a guide; it does not rank shrines against each other.')}</p>
    </div>`;
}

function specialtiesHTML(id) {
  const x = specMap[id];
  const list = ((x && x.items) || []).filter((h) => h && h.url && String(h.url).startsWith(SPEC_HOST));
  if (!list.length) return '';
  const at = specData.fetched_at ? `${TX('（', ' (as of ')}${esc(specData.fetched_at)}${TX(' 時点）', ')')}` : '';
  return `<h3 class="chh sub">${EN ? 'Local specialties to order' : esc(x.pref) + 'の名産・お取り寄せ'} <span class="badge pr">${TX('PR・広告', 'PR / ads')}</span></h3>
    <div class="prbox stays">
    <ul class="staylist">${list.map((h) => `<li><a href="${esc(h.url)}" target="_blank" rel="sponsored noopener">${esc(h.name)}</a><small>${esc(h.shop || '')}${TX('｜評価 ', ' | rating ')}${esc(h.review_average)}${TX('（', ' (')}${esc(h.review_count)}${TX('件）', ' reviews)')}</small></li>`).join('')}</ul>
    <p class="meta">${EN ? 'Contains PR / advertising (Rakuten Ichiba affiliate links; Japanese site). These are specialties of the prefecture, not of this shrine alone. Ratings and review counts are from Rakuten Ichiba' : 'PR・広告を含みます（楽天市場のアフィリエイトリンク）。この神社だけでなく、' + esc(x.pref) + 'の名産として紹介しています。評価・件数は楽天市場'}${at}${TX('。価格・在庫は変動します。最新は楽天市場で確認してください。', '. Prices and stock change; check Rakuten for the latest.')}</p></div>`;
}

// 神社めぐりの商品（Amazonアソシエイト・2026-11-20 申請。ID nsfactory0a-22）。商品を推薦せず、検索結果ページへのリンクだけにする。金額・画像は載せない
const AMZ_TAG = 'nsfactory0a-22';
const AMZ_ITEMS = [
  { ja: '御朱印帳', en: 'Goshuin books (shrine stamp books)', q: '御朱印帳' },
  { ja: '御朱印帳のケース・カバー', en: 'Goshuin book cases and covers', q: '御朱印帳 ケース' },
  { ja: '神社めぐりのガイドブック（英語）', en: 'Guidebooks to Japan\'s shrines (English)', q: 'Japan shrines guidebook' },
];
const amzUrl = (q) => `https://www.amazon.co.jp/s?k=${encodeURIComponent(q)}&language=en_US&tag=${AMZ_TAG}`;
function amazonHTML() {
  return `<h3 class="chh sub">${TX('神社めぐりの道具・本', 'Goods and books for shrine visits')} <span class="badge pr">${TX('PR・広告', 'PR / ads')}</span></h3>
    <div class="prbox stays">
    <ul class="staylist">${AMZ_ITEMS.map((a) => `<li><a href="${esc(amzUrl(a.q))}" target="_blank" rel="sponsored noopener">${esc(TX(a.ja, a.en))}</a></li>`).join('')}</ul>
    <p class="meta">${TX('PR・広告を含みます（Amazonアソシエイトのリンク）。Amazonのアソシエイトとして、神社巡りノートは適格販売により収入を得ています。特定の商品をすすめるものではなく、Amazon.co.jp の検索結果ページへのリンクです。価格・在庫は変動します。', 'Contains PR / advertising (Amazon Associates links; Amazon.co.jp). As an Amazon Associate, Shrine Note earns from qualifying purchases. These are links to search result pages, not recommendations of specific products. Prices and stock change; please check Amazon.co.jp.')}</p></div>`;
}

const CHAPTERS = ['はじまり', 'あらまし', '時代', '見どころ', '行き方'];
const rvs = (html, i = 0) => `<div class="rv" style="--i:${i}">${html}</div>`;
function visitBoxHTML(s) {
  const v = stamps.get(s.id), total = shrines.length;
  const V = EN
    ? { btn: 'I visited', done: (d) => `Visited (${d})`, count: (n, m) => `Visited ${n} / ${m} shrines ・ Your record stays on this device only.`, undo: 'Undo', add: 'Add a goshuin photo', share: 'Make a shareable image', change: 'Change photo', del: 'Delete photo', note: 'Please follow the rules of each shrine on photography and posting. Photos stay on this device only.' }
    : { btn: 'ここを訪ねた', done: (d) => `訪問ずみ（${d}）`, count: (n, m) => `訪問 ${n}／${m}件 ・ 記録はこの端末の中だけに残ります。`, undo: '取り消す', add: '訪ねた日の写真を残す', share: '共有用の画像を作る', change: '写真を変える', del: '写真を消す', note: '撮影できない場所・ものがあります。現地の案内に従ってください。写真はこの端末の中だけに保存されます。' };
  const msg = v ? `<b class="vdone">${esc(V.done(v.visitedAt))}</b>` : `<button class="btn vbtn" type="button" data-visit="${esc(s.id)}">${V.btn}</button>`;
  const photo = !v ? '' : (v.photoId
    ? `<div class="vphoto"><img class="vthumb" data-photo="${esc(v.photoId)}" alt="${esc(shName(s))}"><span><button class="btn" type="button" data-pshare="${esc(s.id)}">${V.share}</button><button class="lnk" type="button" data-ppick="${esc(s.id)}">${V.change}</button><button class="lnk" type="button" data-pdel="${esc(s.id)}">${V.del}</button></span></div>`
    : `<div class="vphoto"><button class="btn" type="button" data-ppick="${esc(s.id)}">${V.add}</button></div>`);
  const note = v ? `<small class="pnote">${V.note}</small>` : '';
  return `<div class="visitbox" data-visitbox="${esc(s.id)}">${msg}<small>${V.count(stamps.count(), total)}${v ? ` <button class="lnk" type="button" data-unvisit="${esc(s.id)}">${V.undo}</button>` : ''}</small>${photo}${note}</div>`;
}
// 御朱印の写真（端末内）
const thumbURLs = new Map();
async function hydratePhotos(root) {
  for (const img of (root || document).querySelectorAll('img[data-photo]:not([src])')) {
    const id = img.dataset.photo;
    try {
      let u = thumbURLs.get(id);
      if (!u) { const b = await photos.get(id); if (!b) continue; u = URL.createObjectURL(b); thumbURLs.set(id, u); }
      img.src = u;
    } catch (_) { /* 写真が読めなくても、他は動く */ }
  }
}
new MutationObserver(() => hydratePhotos()).observe(document.body, { childList: true, subtree: true });
let pickFor = null;
$('photoIn').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0], id = pickFor; e.target.value = '';
  if (!f || !id) return;
  try {
    const blob = await shrink(f), pid = await photos.put(blob), v = stamps.get(id);
    if (v && v.photoId) { photos.del(v.photoId).catch(() => {}); thumbURLs.delete(v.photoId); }
    stamps.setPhoto(id, pid);
    toast(EN ? 'Photo saved on this device' : '写真を、この端末に保存しました');
  } catch (_) { toast(EN ? 'Could not load that photo. Please try another.' : '写真を読み込めませんでした。別の写真でお試しください'); }
});
async function shareStamp(id) {
  const s = shrines.find((x) => x.id === id), v = stamps.get(id);
  if (!s || !v || !v.photoId) return;
  try {
    const b = await photos.get(v.photoId);
    const img = await makeShareImage(b, s.name, v.visitedAt, '文化財めぐりノート');
    const r = await shareOrSave(img, s.name);
    if (r === 'saved') toast(EN ? 'Image saved. When you post it, please follow the shrine\u2019s rules.' : '画像を保存しました。SNSに投稿するときは、現地の案内に従ってください');
  } catch (_) { toast(EN ? 'Could not make the shareable image' : '共有用の画像を作れませんでした'); }
}
// 英語版：訳文があれば差し替える（出典・状態・種類はそのまま引き継ぐ）。無ければ日本語のまま
function locShrine(s) {
  if (!EN) return s;
  const o = enData.shrines[s.id];
  if (!o) return { ...s, _pending: true };
  const f = (v, txt) => (txt && v ? { ...v, text: txt } : v);
  const arr = (a, tx) => (a || []).map((h, i) => (tx && tx[i] ? { ...h, text: tx[i] } : h));
  return {
    ...s, name: o.name, reading: '', pref: '', city: o.place,
    summary: f(s.summary, o.summary), deity_note: f(s.deity_note, o.deity_note),
    history: arr(s.history, o.history), highlights: arr(s.highlights, o.highlights),
    address: f(s.address, o.address), access: f(s.access, o.access), hours: f(s.hours, o.hours), parking: f(s.parking, o.parking), goshuin: f(s.goshuin, o.goshuin),
  };
}
const shName = (s) => (EN && enData.shrines[s.id] ? enData.shrines[s.id].name : s.name);
const dName = (d) => (EN && enData.deities[d.id] && enData.deities[d.id].name) || d.name;
// ひとくちクイズ（答えの並びは、文化財ごとに決まった順）
const qHash = (t) => { let h = 7; for (const c of t) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
function quizHTML(s) {
  const opts = [s.quiz.a, ...s.quiz.wrong].map((t, i) => [t, i === 0]).sort((a, b) => qHash(s.id + a[0]) - qHash(s.id + b[0]));
  return `<div class="quiz" data-quizbox="1"><p class="quiz-q"><span class="badge fact">ひとくちクイズ</span>${esc(s.quiz.q)}</p><div class="quiz-o">${opts.map(([t, ok]) => `<button class="btn" type="button" data-quiz="${ok ? 1 : 0}">${esc(t)}</button>`).join('')}</div><p class="quiz-r" aria-live="polite"></p></div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-quiz]');
  if (!b) return;
  const box = b.closest('[data-quizbox]'), ok = b.dataset.quiz === '1';
  box.querySelectorAll('[data-quiz]').forEach((x) => { x.classList.toggle('ok', x.dataset.quiz === '1'); x.classList.toggle('ng', x === b && !ok); x.disabled = true; });
  box.querySelector('.quiz-r').textContent = ok ? '正解です。' : '正解は、色のついた答えです。';
});
function shrineHTML(s0) {
  const s = locShrine(s0);
  const used = [];
  const take = (...fs) => fs.forEach((f) => f && f.src && used.push(...f.src));
  (s.history || []).forEach((h) => take(h));
  (s.highlights || []).forEach((h) => take(h));
  take(s.summary, s.address, s.access, s.hours, s.parking, s.goshuin);
  (s.deity_refs || []).forEach((r) => used.push(...(r.src || [])));
  if (selMap[s.id]) ['A1', 'A2', 'A3'].forEach((k) => used.push(...((selMap[s.id][k] || {}).src || [])));
  const ds =s.deity_ids.map((id) => deities[id]).filter(Boolean);
  // 1 はじまり
  const nameSpans = (() => { let k = 0; return s.name.split(' ').map((w) => { const inner = [...w].map((ch) => `<span style="--k:${k++}">${esc(ch)}</span>`).join(''); k++; return EN ? `<span class="wd" style="display:inline-block;white-space:nowrap">${inner}</span>` : inner; }).join(EN ? ' ' : ''); })();   // 英語の名前は、単語ごとにまとめて、単語の間だけで折り返す（空白も保つ）
  const c1 = `<h2 class="nm" aria-label="${esc(s.name)}">${nameSpans}</h2>
    ${rvs(EN ? `<p class="rd">${esc(s.city || '')}${s._pending ? ' ｜ ' + esc(U('pendingTranslation', '')) : ''}</p>` : `<p class="rd">${esc(s.reading)}｜${esc(s.pref)}${esc(s.city || '')}</p><p class="tags"><span class="tag d-${DCLS[s.designation] || 'c'}">${esc(s.designation)}</span><span class="tag">${esc(s.kind)}</span>${s.era ? `<span class="tag">${esc(s.era)}</span>` : ''}</p>`, 5)}
    ${rvs(`<div class="lead">${item(s.summary)}</div>`, 7)}
    ${rvs(visitBoxHTML(s), 8)}
    ${rvs(`<p class="hintnext">${U('readMore', '上へなぞって、続きを読む')}<span class="arw" aria-hidden="true">⌃</span></p>`, 10)}`;
  // 2 御祭神
  const dlab = s.kind === '寺社が所蔵する美術工芸品' ? '国宝・重要文化財（美術工芸品）（寺社ごとの所蔵品をまとめた点）' : s.kind === '美術工芸品の保管施設' ? '国宝・重要文化財（美術工芸品）を保管する施設（施設そのものは指定文化財ではありません）' : s.designation === '国選択' ? '国選択' + (s.kind || '') + '（記録作成等の措置を講ずべき' + (s.kind === '無形文化財' ? '無形文化財' : '無形の民俗文化財') + '）' : s.designation === '国選定' ? (s.kind === '選定保存技術' ? '国選定の選定保存技術（文化財を守るのに欠かせない技術）' : s.kind === '重要文化的景観' ? '国選定文化財（重要文化的景観）' : '重要伝統的建造物群保存地区') : s.designation === '国登録' ? (/^登録(記念物|有形民俗|無形)/.test(s.kind || '') ? '国' + s.kind : '国登録有形文化財') :s.designation === '国宝' ? '国宝' : s.designation + '文化財';
  const frow = (k, v) => (v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '');
  const c2 = `<h3 class="chh">あらまし</h3>` + rvs(`<dl class="row">${frow('区分', dlab)}${frow('種別', s.kind)}${frow('時代', s.era)}${frow('指定・登録', s.designated)}${frow('ある場所', s.facility)}${frow('所在地', s.address && s.address.text)}</dl>`, 1)
    + rvs(`<p class="meta">区分は、国・県・市のどこが「守り伝える」と決めたかを表します。${refs(String(s.id).startsWith('kuni-') ? s.summary.src : ['list'])}</p>`, 2);
  // 3 由緒（時間の線）
  const hist = (s.history || []);
  const c3 = `<h3 class="chh">時代をたどる</h3><div class="tl">` + (hist.length ? hist.map((h, k) => {
    const ty = h.type && TYPE[h.type] ? h.type : 'fact';
    return rvs(`<div class="tli ${ty}">${item(h)}</div>`, k + 1);
  }).join('') : rvs(item(null), 1)) + `</div>` + rvs(`<button class="btn" type="button" data-emaki="1">${U('emaki', '絵巻で見る ›')}</button>`, hist.length + 2);
  // 4 見どころ
  const hl = (s.highlights || []);
  const near = shrines.filter((o) => o.id !== s.id).map((o) => [o, Math.hypot(o.lat - s.lat, (o.lon - s.lon) * 0.81) * 111]).sort((a, b) => a[1] - b[1]).slice(0, 5);
  const kmTxt = (km) => (km < 0.05 ? '同じ場所' : '約' + (km < 1 ? Math.max(50, Math.round((km * 1000) / 50) * 50) + 'm' : km.toFixed(1) + 'km'));
  const c4 = `<h3 class="chh">見どころ</h3>` + hl.map((h, k) => rvs(`<div class="spot">${item(h)}</div>`, k + 1)).join('')
    + (s.quiz ? rvs(quizHTML(s), hl.length + 1) : '')
    + rvs(`<h3 class="chh sub">近くの文化財へ</h3><ul class="linklist">` + near.map(([o, km]) => `<li><button type="button" data-shrine="${esc(o.id)}">${esc(o.name)}<small>${esc(o.designation)}・${esc(o.kind)}｜${kmTxt(km)}</small></button></li>`).join('') + `</ul>`, hl.length + 2);
  // 5 行き方
  const row = (k, f) => f ? `<dt>${k}</dt><dd>${typeof f === 'string' ? esc(f) : esc(f.text) + refs(f.src) + stBadge(f.status)}</dd>` : `<dt>${k}</dt><dd><span class="badge todo">${U('toConfirm', '要確認')}</span></dd>`;
  const sumSrc = srcMap[((s.summary && s.summary.src) || [])[0]] || {}, cityUrl = sumSrc.url;
  const kuni = /文化庁/.test(sumSrc.publisher || '');   // 文化庁のデータベースから取った件（都県の国宝・重文）
  const cityName = kuni ? '文化庁データベース' : ((areaOf(s) || {}).name || '市');
  const askName = kuni ? (s.city || '市区町村') : cityName;
  const c5 = `<h3 class="chh">行き方・見学</h3>
    <div id="routeBox" class="routebox"></div>
    <p class="meta">地図の位置は目安です。</p>
    <dl class="row">${row('所在地', s.address)}${s.facility ? `<dt>ある場所</dt><dd>${esc(s.facility)}</dd>` : ''}<dt>見学</dt><dd>仏像・工芸品・古文書などは、ふだん公開していないものがあります。獅子舞や神楽は、行われる日が決まっています。出かける前に、${esc(askName)}や所有者の案内でご確認ください。</dd></dl>
    ${cityUrl ? `<p><a class="btn" data-art="ja" href="${esc(cityUrl)}" target="_blank" rel="noopener">${esc(cityName)}の解説ページを開く</a></p>` : ''}
    ${sourceList(used)}
    <p class="meta">情報確認日：${esc(s.checked || '未確認')}／文化財は地域の宝物です。私有地や建物の中へは無断で入らず、現地の表示と所有者の案内に従ってください。</p>`;
  const cs = [c1, c2, c3, c4, c5];
  return `<div class="chapters" id="chapters">${cs.map((c, i) => `<section class="ch" data-ch="${i}" aria-label="${CHAPTERS[i]}">${c}</section>`).join('')}</div>
    <nav class="dots" aria-label="章">${CHAPTERS.map((n, i) => `<button type="button" data-goto="${i}" aria-label="${n}"><span>${n}</span></button>`).join('')}</nav>`;
}

// 章めくり: 入った章の行が順に現れる／数字が増える／背景の地図のカメラが動く
let bookObs = null, lastCh = -1;
function initBook() {
  const box = document.getElementById('chapters');
  if (!box) return;
  if (bookObs) bookObs.disconnect();
  lastCh = -1;
  const secs = [...box.querySelectorAll('.ch')];
  const fit = () => box.style.setProperty('--chh', box.clientHeight + 'px');
  fit(); addEventListener('resize', fit);
  new ResizeObserver(fit).observe(box);
  const dots = [...bodyEl.querySelectorAll('.dots button')];
  const setActive = (i) => {
    dots.forEach((d, k) => d.classList.toggle('on', k === i));
    if (i !== lastCh) { const first = lastCh < 0; lastCh = i; if (!first) chapterCam(i); }
  };
  bookObs = new IntersectionObserver((es) => {
    es.forEach((e) => { e.target.classList.toggle('in', e.isIntersecting); });
    countUps();
  }, { root: box, threshold: 0.2 });
  secs.forEach((el) => bookObs.observe(el));
  let raf = 0;
  box.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const top = box.scrollTop + box.clientHeight * 0.35;
      let idx = 0;
      secs.forEach((el, i) => { if (el.offsetTop <= top) idx = i; });
      setActive(idx);
    });
  }, { passive: true });
  dots.forEach((d) => d.addEventListener('click', () => secs[+d.dataset.goto].scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })));
  setActive(0);
  requestAnimationFrame(() => secs[0].classList.add('in'));
}
// 章に合わせて、背景の地図のカメラを動かす（神社に寄ったまま、向き・高さ・寄りを変える）
function chapterCam(i) {
  const s = selected;
  if (!s || run || flight || !sheetEl.classList.contains('show')) return;
  const base = 0.35;
  const P = [{ d: 0.95, e: 0.46, a: 0 }, { d: 0.7, e: 0.52, a: 0.35 }, { d: 0.5, e: 0.34, a: 0.7 }, { d: 0.85, e: 0.62, a: 0.25 }, { d: 1.5, e: 0.8, a: 0 }][i];
  flyTo({ tx: s._p.x, tz: s._p.z, ty: s._y, dist: (isNarrow() ? 1.3 : 1) * P.d * 0.16, el: P.e, az: base + P.a }, 1.8);
}
// 大きな数字のカウントアップ
function countUps() {
  bodyEl.querySelectorAll('.ch.in [data-count]:not(.done)').forEach((el) => {
    el.classList.add('done');
    const to = parseFloat(el.dataset.count), dec = +el.dataset.dec || 0, t0 = performance.now();
    if (reduce) { el.textContent = to.toFixed(dec); return; }
    const tick = (now) => { const p = Math.min(1, (now - t0) / 1100), e = 1 - Math.pow(1 - p, 3); el.textContent = (to * e).toFixed(dec); if (p < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
}

function locDeity(d) {
  if (!EN) return d;
  const o = enData.deities[d.id];
  if (!o) return d;
  const sc = (d.scenes || []).map((x, i) => (o.scenes && o.scenes[i] ? { ...x, title: o.scenes[i].title || x.title, where: o.scenes[i].where || x.where, text: o.scenes[i].text || x.text } : x));
  return { ...d, _ja: d.name, name: o.name || d.name, reading: '', aliases: o.aliases && o.aliases.length ? o.aliases : (d.aliases || []),
    kojiki_name: o.kojiki_name || d.kojiki_name, kojiki_where: o.kojiki_where || d.kojiki_where,
    nihonshoki_name: o.nihonshoki_name || d.nihonshoki_name, nihonshoki_where: o.nihonshoki_where || d.nihonshoki_where,
    scenes: sc, virtues: o.virtues && o.virtues.length ? o.virtues : (d.virtues || []), note: o.note_full || d.note };
}
function deityHTML(d0, fromShrine) {
  const d = locDeity(d0);
  const used = [...(d.src || [])];
  const rel = d.relations || {};
  const linkTo = (ids, label) => ids && ids.length ? `<dt>${label}</dt><dd>${ids.map((id) => deities[id] ? `<a href="#" data-deity="${esc(id)}">${esc(dName(deities[id]))}</a>` : esc(id)).join(TX('、', ', '))}</dd>` : '';
  const others = shrines.filter((o) => o.deity_ids.includes(d.id) && (!fromShrine || o.id !== fromShrine.id));
  (d.scenes || []).forEach((sc) => used.push(...(sc.src || [])));
  const none = TX('記載なし／要確認', 'Not recorded / to be confirmed');
  return `
    <button class="crumb" type="button" data-back="1">← ${fromShrine ? (EN ? 'Back to ' + esc(shName(fromShrine)) : esc(fromShrine.name) + 'へ戻る') : TX('戻る', 'Back')}</button>
    <h2>${esc(d.name)}<small>${EN ? esc(d._ja || '') : esc(d.reading)}${d.aliases && d.aliases.length ? TX('｜別名：', ' | Also: ') + esc(d.aliases.join(TX('、', '; '))) : ''}</small></h2>
    <p class="meta">${TX('※ 古事記・日本書紀の記述をもとにした整理です。解釈が分かれる点は「諸説あり」と添えています。', 'Based on the Kojiki and the Nihon Shoki. Points where interpretations differ are marked "disputed".')}</p>
    <dl class="row">
      <dt>${TX('古事記', 'Kojiki')}</dt><dd>${esc(d.kojiki_name || none)}${d.kojiki_where ? TX('（', ' (') + esc(d.kojiki_where) + TX('）', ')') : ''}</dd>
      <dt>${TX('日本書紀', 'Nihon Shoki')}</dt><dd>${esc(d.nihonshoki_name || none)}${d.nihonshoki_where ? TX('（', ' (') + esc(d.nihonshoki_where) + TX('）', ')') : ''}</dd>
      ${linkTo(rel.parents, TX('親', 'Parents'))}${linkTo(rel.spouses, TX('配偶', 'Spouse'))}${linkTo(rel.children, TX('子', 'Children'))}
    </dl>
    <p class="meta"><a href="#" data-kiki="1">${TX('古事記と日本書紀は、どう違う？ ›', 'How do the Kojiki and the Nihon Shoki differ? ›')}</a></p>
    ${geneSVG(d0)}
    <h3>${TX('神話の場面', 'Myth scenes')}</h3>
    ${(d.scenes || []).map((sc) => `<div class="scene"><b>${esc(sc.title)}</b>${sc.where ? `<span class="meta">${TX('（', ' (')}${esc(sc.where)}${TX('）', ')')}</span>` : ''}<p>${esc(sc.text)}${refs(sc.src)}${sc.disputed ? ` <span class="badge guess">${TX('諸説あり', 'Disputed')}</span>` : ''}</p></div>`).join('')}
    <h3>${TX('神徳（と信じられているもの）', 'Virtues (as believed)')}</h3>
    <p>${d.virtues && d.virtues.length ? esc(d.virtues.join(TX('、', '; '))) : `<span class="badge todo">${U('toConfirm', '要確認')}</span>`}</p>
    ${d.note ? `<p class="meta">${esc(d.note)}</p>` : ''}
    ${others.length ? `<h3>${TX('この神様を祀る、ほかの神社', 'Other shrines of this deity')}</h3><ul class="linklist">${others.map((o) => `<li><button type="button" data-shrine="${esc(o.id)}">${esc(shName(o))}<small>${EN && enData.shrines[o.id] ? esc(enData.shrines[o.id].place) : esc(o.pref) + ' ' + esc(o.city || '')}</small></button></li>`).join('')}</ul>` : ''}
    ${sourceList(used)}`;
}

// ---- 系譜図（親・配偶・子）----
function layout(ids, deityMap) {
  // 世代 = 親からの最長距離
  const gen = {};
  const memo = (id, seen = new Set()) => {
    if (gen[id] != null) return gen[id];
    if (seen.has(id)) return 0;
    seen.add(id);
    const ps = (deityMap[id]?.relations?.parents || []).filter((p) => deityMap[p]);
    gen[id] = ps.length ? 1 + Math.max(...ps.map((p) => memo(p, seen))) : 0;
    return gen[id];
  };
  ids.forEach((id) => memo(id));
  // 夫婦は同じ世代にそろえる
  for (let k = 0; k < 3; k++) ids.forEach((id) => (deityMap[id]?.relations?.spouses || []).forEach((sp) => { if (gen[sp] != null) { const m = Math.max(gen[id], gen[sp]); gen[id] = gen[sp] = m; } }));
  const levels = {};
  ids.forEach((id) => (levels[gen[id]] = levels[gen[id]] || []).push(id));
  return { gen, levels };
}
function svgTree(ids, meId, opts = {}) {
  const map = deities;
  const { gen, levels } = layout(ids, map);
  const keys = Object.keys(levels).map(Number).sort((a, b) => a - b);
  const NW = opts.nw || 118, NH = 40, GX = 18, GY = 58;
  const maxN = Math.max(...keys.map((k) => levels[k].length));
  const wTot = Math.max(opts.minW || 340, maxN * (NW + GX) + GX);
  const pos = {};
  keys.forEach((k) => {
    // 夫婦を隣り合わせに並べる
    const arr = [];
    levels[k].forEach((id) => { if (arr.includes(id)) return; arr.push(id); (map[id].relations?.spouses || []).forEach((sp) => { if (levels[k].includes(sp) && !arr.includes(sp)) arr.push(sp); }); });
    const tot = arr.length * (NW + GX) - GX;
    arr.forEach((id, i) => { pos[id] = { x: (wTot - tot) / 2 + i * (NW + GX), y: 10 + keys.indexOf(k) * (NH + GY) }; });
  });
  const hTot = 20 + keys.length * (NH + GY) - GY + NH * 0;
  let edges = '', nodes = '';
  ids.forEach((id) => {
    const rel = map[id].relations || {};
    (rel.children || []).forEach((c) => {
      if (!pos[c]) return;
      const a = pos[id], b = pos[c];
      const x1 = a.x + NW / 2, y1 = a.y + NH, x2 = b.x + NW / 2, y2 = b.y;
      edges += `<path class="ed" d="M${x1} ${y1} C${x1} ${y1 + 26} ${x2} ${y2 - 26} ${x2} ${y2}"/>`;
    });
    (rel.spouses || []).forEach((sp) => {
      if (!pos[sp] || sp < id) return;
      const a = pos[id], b = pos[sp];
      if (a.y !== b.y) return;
      const [l, r] = a.x < b.x ? [a, b] : [b, a];
      edges += `<path class="ed sp" d="M${l.x + NW} ${l.y + NH / 2} H${r.x}"/>`;
    });
  });
  const enshrined = new Set(shrines.flatMap((s) => s.deity_ids));
  ids.forEach((id) => {
    const p = pos[id], d = map[id];
    const cls = ['nd', enshrined.has(id) ? 'en' : '', id === meId ? 'me' : ''].join(' ');
    nodes += `<g class="${cls}" data-deity="${esc(id)}" tabindex="0" role="button" aria-label="${esc(dName(d))}"><rect x="${p.x}" y="${p.y}" width="${NW}" height="${NH}" rx="7"/>
      <text x="${p.x + NW / 2}" y="${p.y + 18}" text-anchor="middle" font-size="${EN ? 10 : 12.5}">${esc(EN ? trunc(dName(d), 21) : trunc(d.name, 9))}</text>
      <text x="${p.x + NW / 2}" y="${p.y + 33}" text-anchor="middle" font-size="9" style="fill:#a9aa93">${esc(EN ? trunc(d.name, 11) : trunc(d.reading, 14))}</text></g>`;
  });
  return `<svg class="gene" viewBox="0 0 ${wTot} ${hTot + NH}" role="img" aria-label="${TX('系譜図', 'Family tree')}">${edges}${nodes}</svg>`;
}
// 全体の系譜図: 世代を左→右の列にし、各列は縦に並べる（横に長くならないように）
function svgTreeLR(ids, focusId) {
  const map = deities;
  const { gen, levels } = layout(ids, map);
  const keys = Object.keys(levels).map(Number).sort((a, b) => a - b);
  const NW = 112, NH = 44, GX = 44, GY = 12;
  const parentsOf = (id) => (map[id].relations?.parents || []).filter((p) => ids.includes(p));
  const childrenOf = (id) => (map[id].relations?.children || []).filter((c) => ids.includes(c));
  const spousesOf = (id) => (map[id].relations?.spouses || []).filter((s) => ids.includes(s));
  const order = {};   // id -> 列内の順番（小数）
  const cols = {};
  keys.forEach((k) => { cols[k] = levels[k].slice(); cols[k].forEach((id, i) => { order[id] = i; }); });
  const place = (k) => {   // 夫婦を隣り合わせにして、順番を振り直す
    const arr = [];
    cols[k].forEach((id) => { if (arr.includes(id)) return; arr.push(id); spousesOf(id).forEach((sp) => { if (cols[k].includes(sp) && !arr.includes(sp)) arr.push(sp); }); });
    cols[k] = arr; arr.forEach((id, i) => { order[id] = i; });
  };
  const bary = (id, f) => { const v = f(id).map((x) => order[x]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  for (let it = 0; it < 4; it++) {          // 親の位置の平均／子の位置の平均で並べ替えて、線の交差を減らす
    keys.slice(1).forEach((k) => { cols[k].sort((a, b) => (bary(a, parentsOf) ?? order[a]) - (bary(b, parentsOf) ?? order[b])); place(k); });
    keys.slice().reverse().slice(1).forEach((k) => { cols[k].sort((a, b) => (bary(a, childrenOf) ?? order[a]) - (bary(b, childrenOf) ?? order[b])); place(k); });
  }
  const maxN = Math.max(...keys.map((k) => cols[k].length));
  const pos = {};
  keys.forEach((k, ci) => { cols[k].forEach((id, i) => { pos[id] = { x: 10 + ci * (NW + GX), y: 10 + i * (NH + GY), c: ci }; }); });
  const W = 20 + keys.length * (NW + GX) - GX, Hh = 20 + maxN * (NH + GY) - GY;
  let edges = '', nodes = '';
  ids.forEach((id) => {
    childrenOf(id).forEach((c) => {
      const a = pos[id], b = pos[c];
      const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2, mx = (x1 + x2) / 2;
      edges += `<path class="ed" pathLength="1" style="--c:${a.c}" d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/>`;
    });
    spousesOf(id).forEach((sp) => {
      if (sp < id) return;
      const a = pos[id], b = pos[sp];
      if (a.x !== b.x) return;
      const [u, l] = a.y < b.y ? [a, b] : [b, a];
      edges += `<path class="ed sp" style="--c:${a.c}" d="M${u.x + NW / 2} ${u.y + NH} V${l.y}"/>`;
    });
  });
  const enshrined = new Set(shrines.flatMap((s) => s.deity_ids));
  ids.forEach((id) => {
    const p = pos[id], d = map[id];
    const cls = ['nd', enshrined.has(id) ? 'en' : '', id === focusId ? 'me' : ''].join(' ');
    nodes += `<g class="${cls}" style="--c:${p.c};--r:${Math.round(p.y / (NH + GY))}" data-deity="${esc(id)}" tabindex="0" role="button" aria-label="${esc(dName(d))}"><rect x="${p.x}" y="${p.y}" width="${NW}" height="${NH}" rx="7"/>
      <text x="${p.x + NW / 2}" y="${p.y + 19}" text-anchor="middle" font-size="${EN ? 10 : 12.5}">${esc(EN ? trunc(dName(d), 21) : trunc(d.name, 8))}</text>
      <text x="${p.x + NW / 2}" y="${p.y + 34}" text-anchor="middle" font-size="8.5" style="fill:#a9aa93">${esc(EN ? trunc(d.name, 10) : trunc(d.reading, 13))}</text></g>`;
  });
  return `<svg class="gene" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${TX('神々の系譜図', 'Family tree of the gods')}">${edges}${nodes}</svg>`;
}
function geneSVG(d) {
  const rel = d.relations || {};
  const set = new Set([d.id]);
  (rel.parents || []).forEach((p) => deities[p] && set.add(p));
  (rel.spouses || []).forEach((p) => deities[p] && set.add(p));
  (rel.children || []).forEach((p) => deities[p] && set.add(p));
  // 親の配偶（もう片方の親）も出す
  (rel.parents || []).forEach((p) => (deities[p]?.relations?.spouses || []).forEach((q) => deities[q] && set.add(q)));
  if (set.size < 2) return '';
  return `<h3>${TX('系譜', 'Family tree')}</h3>${svgTree([...set], d.id, { nw: 112, minW: 330 })}<p class="meta">${TX('実線＝親子／点線＝夫婦。金の枠＝特集した神社の御祭神。', 'Solid line = parent and child. Dotted line = spouses. Gold frame = enshrined at a featured shrine.')}</p>`;
}

// ---- 選択・遷移 ----
let current = null;
function setMarkerSel(id) {
  shrines.forEach((s, i) => { mSel[i] = s.id === id ? 1 : 0; s._lbl.classList.toggle('sel', s.id === id); });
  mGeo.attributes.aSel.needsUpdate = true;
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.id === id));
}
function selectShrine(id) {
  const s = shrines.find((x) => x.id === id);
  if (!s) return;
  const my = ++seq;
  const wasOpen = !!selected;
  selected = s; curArea = areaOf(s); current = { shrine: s };
  track.shrine(LG(), s.id);
  document.body.classList.add('open');
  hint.classList.add('off');
  syncBack();
  setMarkerSel(id);
  // 写真・リストをいったん下げる
  photoEl.classList.remove('show', 'compact'); sheetEl.classList.remove('show');
  if (user && routeConsent === 'road') buildRoute(s);
  const goal = { tx: s._p.x, tz: s._p.z, ty: s._y, dist: isNarrow() ? 0.2 : 0.15, el: isNarrow() ? 0.62 : 0.52, az: 0.35 };
  const dur = wasOpen ? 2.4 : (cam.dist > FAR_DIST ? 5.2 : 3.0);
  flyTo(goal, dur, () => { if (my === seq) arrive(s, my); });
  // 到着の少し前から、光の柱をやわらげる
}
function arrive(s, my) {
  startRipple(s);
  photoEl.innerHTML = photoHTML(s);
  photoEl.hidden = false;
  setSheet(shrineHTML(s), true);
  refreshRouteBox();
  sheetEl.hidden = false;
  const d1 = reduce ? 0 : 250, d2 = reduce ? 0 : 2600;
  setTimeout(() => { if (my === seq) photoEl.classList.add('show'); }, d1);       // まず写真が夜空に浮かぶ
  setTimeout(() => { if (my === seq) { sheetEl.classList.add('show'); photoEl.classList.add('compact'); } }, d2); // 続いて項目リスト（写真は脇へ）
}
function showDeity(id) {
  const d = deities[id];
  if (!d) return;
  current = { ...current, deity: d };
  track.deity(LG(), d.id);
  setSheet(deityHTML(d, current.shrine));
  openTree(false);
}
function backToShrine() {
  if (current && current.shrine) { setSheet(shrineHTML(current.shrine), true); refreshRouteBox(); }
}
function goHome(toJapan) {
  seq++;
  touched = false;
  run = null; clearTrail(); document.body.classList.remove('running'); $('btnStop').hidden = true;
  clearRoute();
  selected = null; current = null;
  photoEl.classList.remove('show', 'compact'); sheetEl.classList.remove('show');
  document.body.classList.remove('open');
  $('btnBack').hidden = true;
  setMarkerSel(null);
  terrainMat.uniforms.uSel.value.y = 0;
  HOME = homeState();
  if (curArea && toJapan !== true) flyTo(areaState(curArea), 2.6, () => { hint.textContent = HINT_NEAR; hint.classList.remove('off'); syncBack(); });
  else { curArea = null; flyTo({ ...HOME }, 3.6, () => { hint.textContent = HINT_FAR; hint.classList.remove('off'); syncBack(); }); }
}
$('btnBack').addEventListener('click', () => (selected ? goHome() : goHome(true)));

// 記事ボタンの押下（どの神社の・何語の記事か）
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-art]');
  if (a && selected) track.event('bunkazai_article', { shrine: selected.id, lang: LG(), kind: a.dataset.art });
});

// 食の欄（行ってみたい店）のリンクの押下。gmap＝Googleマップ／link＝店自身のリンク。kind は p1〜p5（並び順）と、リンクの種類だけ。店名は送らない。中ボタン（新しいタブで開く）も数える
function trackFood(e) {
  const a = e.target.closest('a[data-food]');
  if (a && selected && (e.type === 'click' || e.button === 1)) track.event('bunkazai_food_' + a.dataset.food, { shrine: selected.id, lang: LG(), kind: a.dataset.fk });
}
document.addEventListener('click', trackFood);
document.addEventListener('auxclick', trackFood);

// クリックの委譲（神様・神社・戻る・出典）
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-deity],[data-shrine],[data-back],[data-route],[data-emaki],[data-visit],[data-unvisit],[data-ppick],[data-pshare],[data-pdel],[data-kiki]');
  if (!t) return;
  if (t.dataset.kiki) { e.preventDefault(); track.section(LG(), 'kiki'); openKiki(true); return; }
  if (t.dataset.deity) { e.preventDefault(); if (!selected) { current = { shrine: null }; sheetEl.hidden = false; sheetEl.classList.add('show'); } showDeity(t.dataset.deity); }
  else if (t.dataset.shrine) { selectShrine(t.dataset.shrine); }
  else if (t.dataset.back) { backToShrine(); }
  else if (t.dataset.route) { routeAction(t.dataset.route); }
  else if (t.dataset.emaki) { openEmaki(selected); }
  else if (t.dataset.visit) { stamps.add(t.dataset.visit); setTimeout(ofuseNudge, 1800); }
  else if (t.dataset.unvisit) { const v = stamps.get(t.dataset.unvisit); if (v && v.photoId) { photos.del(v.photoId).catch(() => {}); thumbURLs.delete(v.photoId); } stamps.remove(t.dataset.unvisit); }
  else if (t.dataset.ppick) { pickFor = t.dataset.ppick; $('photoIn').click(); }
  else if (t.dataset.pshare) { shareStamp(t.dataset.pshare); }
  else if (t.dataset.pdel) { const v = stamps.get(t.dataset.pdel); if (v && v.photoId) { photos.del(v.photoId).catch(() => {}); thumbURLs.delete(v.photoId); stamps.setPhoto(t.dataset.pdel, null); } }
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('g[data-deity]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  if (e.key === 'Escape') { if (!emakiEl.hidden) closeEmaki(); else if (!$('feedback').hidden) openFeedback(false); else if (!$('finder').hidden) openFinder(false); else if (!$('kiki').hidden) openKiki(false); else if (!$('book').hidden) openBook(false); else if (!$('tree').hidden) openTree(false); else if (selected) goHome(); }
});


// ---------- 絵巻（年表）: 横になぞる。時代の言葉が大きく現れ、金の墨線が伸びていく ----------
const emakiEl = document.getElementById('emaki'), emakiTrack = document.getElementById('emakiTrack');
function emakiHTML(s) {
  const ds = s.deity_ids.map((id) => deities[id]).filter(Boolean);
  const L = locShrine(s);
  const head = `<article class="sp sp0"><h2 class="vt">${esc(L.name)}</h2><p class="vr">${esc(EN ? (L.city || '') : s.reading)}</p><p class="vh">${TX('横になぞって、時をたどる', 'Swipe sideways to follow the years')} <span aria-hidden="true">›››</span></p></article>`;
  const mid = (L.history || []).map((h, i) => {
    const ty = h.type && TYPE[h.type] ? h.type : 'fact';
    return `<article class="sp ${ty}"><div class="when rv2" style="--i:0">${EN ? '' : esc(h.when || '')}</div><div class="rv2 body" style="--i:2">${item(h)}</div></article>`;
  }).join('');
  const km = user && route && route.shrineId === s.id ? route : null;
  const tail = `<article class="sp spE"><div class="rv2" style="--i:0"><p class="when s">区分</p><p class="gods">${esc(s.designation)}<br>${esc(s.kind)}</p></div>
    ${km ? `<div class="rv2 bignum" style="--i:3"><div><b>${km.km < 10 ? km.km.toFixed(1) : Math.round(km.km)}</b><small>km</small></div><div><b>${Math.max(1, Math.round(km.min))}</b><small>${TX('分（車）', 'min by car')}</small></div></div>` : ''}
    <button class="btn rv2" style="--i:4" type="button" data-emakiclose="1">${TX('カードへもどる', 'Back')}</button></article>`;
  return head + mid + tail;
}
let emakiRaf = 0;
function openEmaki(s) {
  if (!s) return;
  emakiTrack.innerHTML = `<svg class="ink" aria-hidden="true"><path id="inkPath" /><circle id="inkDot" r="6" /></svg>` + emakiHTML(s);
  emakiEl.hidden = false;
  document.body.classList.add('emaki-open');
  emakiTrack.scrollLeft = 0;
  requestAnimationFrame(layoutEmaki);
  emakiTrack.onscroll = () => { if (!emakiRaf) emakiRaf = requestAnimationFrame(() => { emakiRaf = 0; updateEmaki(); }); };
}
function closeEmaki() { emakiEl.hidden = true; document.body.classList.remove('emaki-open'); emakiTrack.onscroll = null; }
function layoutEmaki() {
  const svg = emakiTrack.querySelector('.ink');
  const w = emakiTrack.scrollWidth, h = emakiTrack.clientHeight;
  svg.setAttribute('width', w); svg.setAttribute('height', h); svg.style.width = w + 'px'; svg.style.height = h + 'px';
  // 波打つ墨線（パネルごとにゆるくうねる）
  const n = emakiTrack.querySelectorAll('.sp').length, step = w / n;
  let d = `M 0 ${h * 0.5}`;
  for (let i = 0; i < n; i++) { const x0 = i * step, y = h * (0.5 + (i % 2 ? 0.07 : -0.07)); d += ` C ${x0 + step * 0.35} ${h * 0.5 + (i % 2 ? -0.1 : 0.1) * h}, ${x0 + step * 0.65} ${y}, ${x0 + step} ${h * 0.5}`; }
  const path = svg.querySelector('#inkPath');
  path.setAttribute('d', d);
  const len = path.getTotalLength();
  path.style.strokeDasharray = len; path.dataset.len = len;
  updateEmaki();
}
function updateEmaki() {
  const svg = emakiTrack.querySelector('.ink'); if (!svg) return;
  const path = svg.querySelector('#inkPath'), dot = svg.querySelector('#inkDot'), len = +path.dataset.len || 1;
  const prog = Math.min(1, (emakiTrack.scrollLeft + emakiTrack.clientWidth * 0.78) / emakiTrack.scrollWidth);
  path.style.strokeDashoffset = reduce ? 0 : len * (1 - prog);
  const pt = path.getPointAtLength(len * (reduce ? 1 : prog));
  dot.setAttribute('cx', pt.x); dot.setAttribute('cy', pt.y);
  // 画面に入ったパネルの文字を現す
  const L = emakiTrack.scrollLeft, R = L + emakiTrack.clientWidth;
  emakiTrack.querySelectorAll('.sp').forEach((el) => { const x0 = el.offsetLeft, x1 = x0 + el.offsetWidth; el.classList.toggle('in', x1 > L + 40 && x0 < R - 60); });
}
$('emakiClose').addEventListener('click', closeEmaki);
emakiEl.addEventListener('click', (e) => { if (e.target.closest('[data-emakiclose]')) closeEmaki(); });
addEventListener('resize', () => { if (!emakiEl.hidden) layoutEmaki(); });

// 神々の系譜図（全体）
let treeFocusMode = false, treeFocus = null;
function kinOf(id) {   // 選んだ神様の祖先・子孫・夫婦
  const keep = new Set([id]);
  const walk = (x, key) => (deities[x]?.relations?.[key] || []).forEach((y) => { if (deities[y] && !keep.has(y)) { keep.add(y); walk(y, key); } });
  walk(id, 'parents'); walk(id, 'children');
  (deities[id]?.relations?.spouses || []).forEach((y) => deities[y] && keep.add(y));
  return [...keep];
}
function renderTree() {
  const all = deityData.deities.map((d) => d.id);
  const ids = treeFocus ? kinOf(treeFocus) : all;
  $('treeBody').innerHTML = svgTreeLR(ids, treeFocus);
  const sv = $('treeBody').querySelector('svg');
  sv.style.width = sv.viewBox.baseVal.width + 'px'; sv.style.minWidth = '0';   // 原寸で、縦にスクロール
  if (!reduce) sv.classList.add('anim');
  $('treeBody').scrollTop = 0; $('treeBody').scrollLeft = 0;
  $('btnTreeFocus').classList.toggle('on', treeFocusMode);
  $('btnTreeFocus').textContent = treeFocusMode ? TX('しぼりこみ：入', 'Filter: on') : TX('しぼりこみ', 'Filter');
  const bar = $('treeFocusBar');
  bar.hidden = !treeFocus;
  if (treeFocus) {
    $('treeFocusName').textContent = EN ? dName(deities[treeFocus]) + ' and the deities connected to it (' + ids.length + ')' : deities[treeFocus].name + ' につながる神々（' + ids.length + '柱）';
  }
}
// ---- ご意見・ご要望（作者へ） ----
const FEEDBACK_URL = 'https://script.google.com/macros/s/AKfycbxVjMD91cS1dDRlHo1jnuKLNChPZnJ1cT7-xhqsgBf28q5v7kMCGkWZ77fHBy-SUEyF9g/exec';
const FB = EN
  ? { title: 'Feedback', close: 'Close', lead: 'This goes straight to the author. Requests, bug reports and words of support are all welcome.', kinds: ['Request', 'Bug', 'Cheer'], msgL: 'Message', ph: 'Anything is fine, even a short note', contactL: 'If you want a reply (optional)', contactPh: 'Email etc. You can send without it', note: 'No name or address is needed. Please do not write personal information. Your device type, screen size and the shrine you have open are sent along. Only the author reads it.', send: 'Send', sending: 'Sending…', ok: 'Thank you! Your message has been sent.', short: 'Please write a little more.', long: 'That is too long. Please keep it within 400 characters.', links: 'Too many links. Please remove some.', busy: 'Many messages are arriving right now. Please try again later.', net: 'Could not send. Please check your connection and press Send again.' }
  : { title: 'ご意見・ご要望', close: '閉じる', lead: '作者に、直接届きます。要望・不具合・応援、どれでも歓迎です。', kinds: ['要望', '不具合', '応援'], msgL: '内容', ph: 'どんなことでも、短くて大丈夫です', contactL: '返信がほしいとき（任意）', contactPh: 'メールアドレスなど。書かなくても送れます', note: '名前や住所は不要です。個人情報は書かないでください。端末の種類・画面の大きさ・開いている文化財だけを、一緒に送ります。内容は作者だけが読みます。', send: '送る', sending: '送っています…', ok: 'ありがとうございます。送りました。', short: 'もう少し書いてください。', long: '長すぎます。400文字以内でお願いします。', links: 'リンクが多すぎます。減らしてください。', busy: 'いま届く数が多くなっています。しばらくしてからお試しください。', net: '送れませんでした。通信を確かめて、もう一度「送る」を押してください。' };
let fbKind = 'idea', fbRid = '';
const newRid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
function openFeedback(show) {
  if (!show) { $('feedback').hidden = true; return; }
  $('fbTitle').textContent = FB.title; $('btnFbClose').textContent = FB.close; $('fbLead').textContent = FB.lead;
  document.querySelectorAll('#fbKinds .fbk').forEach((b, i) => { b.textContent = FB.kinds[i]; });
  $('fbMsgL').textContent = FB.msgL; $('fbMsg').placeholder = FB.ph; $('fbContactL').textContent = FB.contactL; $('fbContact').placeholder = FB.contactPh;
  $('fbNote').textContent = FB.note; $('fbSend').textContent = FB.send;
  $('fbStatus').textContent = ''; $('fbStatus').className = 'fb-status';
  if (!fbRid) fbRid = newRid();
  $('feedback').hidden = false;
  setTimeout(() => $('fbMsg').focus(), 50);
}
$('btnFeedback').addEventListener('click', () => { $('setGroup').hidden = true; openFeedback(true); });
$('btnFbClose').addEventListener('click', () => openFeedback(false));
$('fbKinds').addEventListener('click', (e) => {
  const b = e.target.closest('.fbk'); if (!b) return;
  fbKind = b.dataset.kind;
  document.querySelectorAll('#fbKinds .fbk').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
});
$('fbMsg').addEventListener('input', () => { $('fbCount').textContent = `${$('fbMsg').value.length} / 400`; });
$('fbForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const st = $('fbStatus'), btn = $('fbSend');
  const msg = $('fbMsg').value.trim();
  const fail = (m) => { st.textContent = m; st.className = 'fb-status ng'; };
  if (msg.length < 3) return fail(FB.short);
  if (msg.length > 400) return fail(FB.long);
  btn.disabled = true; st.className = 'fb-status'; st.textContent = FB.sending;
  const dev = /Mobi|Android|iPhone/i.test(navigator.userAgent) ? 'mobile' : 'pc';
  const q = new URLSearchParams({ action: 'send', kind: fbKind, msg, contact: $('fbContact').value.trim(), lang: EN ? 'en' : 'ja', ver: `bunkazai ${dev} ${innerWidth}x${innerHeight} s=${selected ? selected.id : '-'}`, rid: fbRid, hp: $('fbHp').value });
  try {
    const r = await fetch(FEEDBACK_URL + '?' + q.toString(), { method: 'GET' });
    const j = await r.json();
    if (j && j.ok) {
      st.textContent = FB.ok; st.className = 'fb-status ok';
      $('fbMsg').value = ''; $('fbContact').value = ''; $('fbCount').textContent = '0 / 400'; fbRid = newRid();
    } else {
      const m = { short: FB.short, long: FB.long, links: FB.links, busy: FB.busy }[j && j.error];
      fail(m || FB.net);
    }
  } catch (_) { fail(FB.net); }
  finally { btn.disabled = false; }
});
// ---- 神社を探す ----
// 比べる前に、全角半角・大文字小文字・カタカナ／ひらがなをそろえる
const normQ = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[\s・･\-ー—–‐'’.,、。]/g, '');
// 読み（ひらがな）→ ローマ字。英語の人が、訳のない社も打って探せるようにする（長音は区別しない）
const KANA = { 'あ':'a','い':'i','う':'u','え':'e','お':'o','か':'ka','き':'ki','く':'ku','け':'ke','こ':'ko','さ':'sa','し':'shi','す':'su','せ':'se','そ':'so','た':'ta','ち':'chi','つ':'tsu','て':'te','と':'to','な':'na','に':'ni','ぬ':'nu','ね':'ne','の':'no','は':'ha','ひ':'hi','ふ':'fu','へ':'he','ほ':'ho','ま':'ma','み':'mi','む':'mu','め':'me','も':'mo','や':'ya','ゆ':'yu','よ':'yo','ら':'ra','り':'ri','る':'ru','れ':'re','ろ':'ro','わ':'wa','を':'o','ん':'n','が':'ga','ぎ':'gi','ぐ':'gu','げ':'ge','ご':'go','ざ':'za','じ':'ji','ず':'zu','ぜ':'ze','ぞ':'zo','だ':'da','ぢ':'ji','づ':'zu','で':'de','ど':'do','ば':'ba','び':'bi','ぶ':'bu','べ':'be','ぼ':'bo','ぱ':'pa','ぴ':'pi','ぷ':'pu','ぺ':'pe','ぽ':'po','ゔ':'vu' };
const SMALL = { 'ゃ':'a','ゅ':'u','ょ':'o' };
function toRomaji(reading) {
  const k = String(reading || '').normalize('NFKC').replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  let out = '';
  for (let i = 0; i < k.length; i++) {
    const c = k[i], n = k[i + 1];
    if (c === 'っ') { const r = KANA[n] || ''; out += r ? r[0] : ''; continue; }
    if (SMALL[n] && KANA[c]) { const b = KANA[c].replace(/i$/, ''); const v = SMALL[n]; out += (b === 'sh' || b === 'ch' || b === 'j') ? b + v : b + 'y' + v; i++; continue; }
    out += KANA[c] || '';
  }
  return out;
}
// ローマ字どうしは、長音の書き方の違い（ou/oo/o）を無視して比べる
const collapseRomaji = (s) => String(s).replace(/ou/g, 'o').replace(/([aiueo])\1+/g, '$1');
const finderIdx = shrines.map((s) => {
  const en = enData && enData.shrines[s.id] ? enData.shrines[s.id] : null;
  const dn = (s.deity_ids || []).map((id) => (deities[id] ? deities[id].name + ' ' + (deities[id].reading || '') + ' ' + ((enData && enData.deities[id] && enData.deities[id].name) || '') : '')).join(' ');
  const ro = toRomaji(s.reading);
  return { s, key: normQ([s.name, s.reading, s.pref, s.city, s.designation, s.kind, s.era, s.facility, dn, en ? en.name + ' ' + en.place : '', ro].join(' ')), nameKey: normQ([s.name, s.reading, en ? en.name : '', ro].join(' ')), roKey: collapseRomaji(ro) };
});
function finderMatch(q) {
  const nq = normQ(q);
  if (!nq) return finderIdx.map((x) => x.s);
  const parts = String(q).normalize('NFKC').split(/\s+/).map(normQ).filter(Boolean);
  const hit = finderIdx.filter((x) => parts.every((p) => x.key.includes(p) || (/^[a-z]+$/.test(p) && x.roKey.includes(collapseRomaji(p)))));
  // 名前に当たったものを先に、そのあとは名前の前方一致を優先
  return hit.sort((a, b) => (b.nameKey.startsWith(nq) - a.nameKey.startsWith(nq)) || (b.nameKey.includes(nq) - a.nameKey.includes(nq))).map((x) => x.s);
}
function renderFinder() {
  const q = $('finderIn').value;
  const list = sortList(finderMatch(q).filter((s) => !s._off));   // 区分で絞り込んでいるときは、その区分だけ。並びは一覧と同じ
  const visited = new Set(stamps.all().map((v) => v.shrineId));
  const nm = (s) => shName(s);
  $('finderCount').textContent = EN ? `${list.length} of ${shrines.length} shrines` : `${list.length}／${shrines.length}件${curFilter ? `（${curFilter}だけを表示中。一覧の左端の「区分」で切り替え）` : ''}`;
  $('finderList').innerHTML = list.length ? list.map((s) => {
    const en = EN && enData.shrines[s.id];
    const place = en ? en.place : `${s.pref} ${s.city || ''}`;
    const sub = `${esc(s.designation)}・${esc(s.kind)}${curSort && s.designated ? '｜' + esc(s.designated) + 'に指定・登録' : s.era ? '｜' + esc(s.era) : ''}`;
    return `<li><button type="button" data-shrine="${esc(s.id)}" data-finderpick="1"><b>${esc(nm(s))}${visited.has(s.id) ? `<span class="vis">${EN ? 'visited' : '訪問ずみ'}</span>` : ''}</b><small>${sub}</small></button></li>`;
  }).join('') : `<li><small>${EN ? 'No shrine found. Try another word (e.g. a prefecture or a deity).' : '見つかりませんでした。別の言葉（「仏像」「獅子舞」「鎌倉」など）でお試しください。'}</small></li>`;
}
function openFinder(show) {
  if (show) {
    if (EN) { $('finderTitle').textContent = 'Find a shrine'; $('btnFindClose').textContent = 'Close'; $('finderIn').placeholder = 'Shrine name, prefecture or deity'; }
    $('finder').hidden = false; $('finderIn').value = ''; renderFinder();
    setTimeout(() => $('finderIn').focus(), 50);
  } else $('finder').hidden = true;
}
track.pageview(LG());
$('btnFind').textContent = '文化財を探す';
if (EN) {   // index.html の静的な日本語を、英語表示のときだけ差し替える（要素が無ければ何もしない）
  const setT = (id, t) => { const el = $(id); if (el) el.textContent = t; };
  const h1 = document.querySelector('h1'); if (h1) h1.innerHTML = 'Shrine Note <small>Shrines of the Japanese Archipelago</small>';
  setT('btnGps', 'Light trail from here'); setT('btnTree', 'Family tree of the gods'); setT('btnSky', 'Time: now'); setT('btnFeedback', 'Feedback');
  setT('hint', 'Tap a light to fly to that shrine'); setT('btnBack', '← Back to all of Japan'); setT('btnStop', 'Stop the run'); setT('emakiClose', 'Close');
  setT('btnTreeFocus', 'Filter'); setT('btnTreeClose', 'Close'); setT('btnTreeOpen', 'Deity page'); setT('btnTreeAll', 'Show all'); setT('skyNow', 'now');
  const th = document.querySelector('#tree h2'); if (th) th.innerHTML = 'Family tree of the gods <small>Based on the Kojiki</small>';
  const tn = document.querySelector('#tree .tree-note'); if (tn) tn.textContent = 'Gold frames mark deities enshrined at the featured shrines. Tap a deity to open its page (turn on "Filter" to keep only the lineage connected to the deity you tap). Solid lines are parent and child; dotted lines are spouses.';
  setT('consentTitle', 'Look up a road route?');
  const cp = document.querySelector('#consent p'); if (cp) cp.innerHTML = 'To draw a light trail along real roads, <b>your location and the shrine position (coordinates)</b> are sent to the external routing service <b>OSRM</b> (router.project-osrm.org, a free public server).';
  const clt = ['This feature does not store the location you send.', 'How the service handles it is governed by that service\u2019s terms.', 'Road (car) routes only: the shortest of several candidates is chosen. Trains and buses are not included.'];
  document.querySelectorAll('#consent li').forEach((li, i) => { if (clt[i]) li.textContent = clt[i]; });
  const cb = document.querySelector('#consent [data-c="road"]'); if (cb) cb.textContent = 'Agree and look up the road route';
  const cc = document.querySelector('#consent [data-c="cancel"]'); if (cc) cc.textContent = 'Cancel';
  const sl = document.querySelector('#skyPanel label'); if (sl) sl.textContent = 'Time';
  const chips = $('chips'); if (chips) chips.setAttribute('aria-label', 'List of shrines');
  const fsp = document.querySelectorAll('footer.credit > span');
  if (fsp[0] && fsp[0].firstChild && fsp[0].lastChild) { const a = fsp[0].querySelector('a'); if (a) a.textContent = 'Geospatial Information Authority of Japan'; fsp[0].firstChild.textContent = 'Terrain and roads: '; fsp[0].lastChild.textContent = ' (elevation tiles, optimized vector tiles), processed. Heights are exaggerated; fine relief in the foreground is decorative.'; }
  if (fsp[1]) fsp[1].textContent = '3D: three.js (MIT)';
  setT('gaNote', 'We count only visits and how often each shrine and feature is viewed, anonymously. Your location, stamp records and photos are never sent.');
  if (fsp[3]) { const a = fsp[3].querySelector('a'); if (a) { a.textContent = 'Listing criteria'; a.href = '../criteria-en.html'; } }
  if (fsp[4]) { const a = fsp[4].querySelector('a'); if (a) { a.textContent = 'Shrine lore'; a.href = '../uncha-en.html'; } }
  if (fsp[5]) { const a = fsp[5].querySelector('a'); if (a) a.textContent = 'Feedback'; }
  if (fsp[6] && fsp[6].firstChild) fsp[6].firstChild.textContent = 'Music: ';
}
$('btnFind').addEventListener('click', () => { track.section(LG(), 'find'); openFinder(true); });
$('btnFindClose').addEventListener('click', () => openFinder(false));
$('finderIn').addEventListener('input', renderFinder);
$('finderIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = $('finderList').querySelector('[data-finderpick]'); if (b) b.click(); } });
$('finder').addEventListener('click', (e) => { if (e.target.closest('[data-finderpick]')) openFinder(false); });
// ---- 御朱印スタンプ帳 ----
function renderBook() {
  const visited = new Set(stamps.all().map((v) => v.shrineId));
  const S = summarize(shrines, visited, EN);
  const pct = S.total ? Math.round((S.done / S.total) * 100) : 0;
  const next = EN
    ? (S.next ? `${S.next.remain} more to the next badge (${esc(S.next.label)})` : 'You have every badge')
    : (S.next ? `次のバッジまで あと${S.next.remain}件（${esc(S.next.label)}）` : 'すべてのバッジをそろえました');
  const grid = shrines.map((s) => {
    const v = visited.has(s.id);
    const nm = shName(s);
    const short = s.name.replace(/（.*?）/g, '');
    const ico = ({ '国宝': '宝', '国指定': '国', '国選定': '選', '国選択': '択', '国登録': '国', '県指定': '県', '市指定': '市' })[s.designation] + (s.kind || '').slice(0, 1);   // しるしの字：区分と種別の頭文字（例：国建・県彫・市史）
    return `<button type="button" class="stp${v ? ' on' : ''}" data-shrine="${esc(s.id)}" data-bookgo="1" aria-label="${esc(nm)}${v ? (EN ? ' (visited)' : '（訪問ずみ）') : ''}"><i>${esc(ico)}</i><small>${esc(short)}</small></button>`;
  }).join('');
  const regs = S.regions.filter((r) => r.total > 0).map((r) => `<li><span>${esc(r.label)}</span><b>${r.done}${EN ? ' / ' : '／'}${r.total}</b><u style="--w:${Math.round((r.done / r.total) * 100)}%"></u></li>`).join('');
  const bds = S.badges.map((b) => `<span class="bdg${b.got ? ' got' : ''}">${esc(b.label)}${b.got ? ' ✓' : b.sub ? ' ' + esc(b.sub) : (EN ? ' ' + b.remain + ' to go' : ' あと' + b.remain)}</span>`).join('');
  const X = EN
    ? { n: ' shrines', stamps: 'Stamps', regions: 'By region', badges: 'Badges', move: 'Moving to a new phone',
        moveTxt: 'When you change phones, export your record and import it on the new device (photos included). Importing only adds to the current record; it never deletes.',
        exp: 'Export my record', imp: 'Import a record',
        how: 'Record each visit with the "I visited" button on a shrine card. Your record stays on this device and is never sent to a server.' }
    : { n: '件', stamps: 'しるし', regions: '区分ごと', badges: 'バッジ', move: '記録の引っ越し',
        moveTxt: 'スマホを替えるときは、記録を書き出して、新しい端末で読み込みます（写真も含みます）。読み込みは、いまの記録に足すだけで、消しません。',
        exp: '記録を書き出す', imp: '記録を読み込む',
        how: '訪ねた記録は、文化財のカードの「ここを訪ねた」ボタンで付けます。記録はこの端末の中だけに残り、サーバーへは送りません。' };
  $('bookBody').innerHTML = `<div class="bk-top"><b class="bk-n">${S.done}<small>${EN ? ' / ' : '／'}${S.total}${X.n}</small></b><div class="bk-bar"><u style="--w:${pct}%"></u></div><p>${next}</p></div>`
    + `<h3 class="chh">${X.stamps}</h3><div class="stpgrid">${grid}</div>`
    + `<h3 class="chh">${X.regions}</h3><ul class="regs">${regs}</ul>`
    + `<h3 class="chh">${X.badges}</h3><div class="bdgs">${bds}</div>`
    + `<h3 class="chh">${X.move}</h3><p class="meta">${X.moveTxt}</p><div class="bk-acts"><button class="btn" type="button" data-bkexport="1">${X.exp}</button><button class="btn" type="button" data-bkimport="1">${X.imp}</button></div>`
    + `<p class="meta">${X.how}</p>`;
}
function openBook(show) {
  if (show) { if (EN) { document.querySelector('#book h2').innerHTML = 'Goshuin Stamp Book <small>Stored on this device only</small>'; $('btnBookClose').textContent = 'Close'; } renderBook(); }
  $('book').hidden = !show;
}
$('btnBook').addEventListener('click', () => { track.section(LG(), 'book'); openBook(true); });
$('btnBookClose').addEventListener('click', () => openBook(false));
$('book').addEventListener('click', async (e) => {
  if (e.target.closest('[data-bookgo]')) openBook(false);
  else if (e.target.closest('[data-bkexport]')) {
    if (!stamps.count()) { toast(EN ? 'There is no record to export yet' : '書き出す記録が、まだありません'); return; }
    try { const r = await exportAll(); toast(EN ? `Exported ${r.count} shrines (${r.photos} photos) to a file` : `${r.count}件の記録（写真${r.photos}枚）を、ファイルに書き出しました`); } catch (_) { toast(EN ? 'Could not export' : '書き出せませんでした'); }
  } else if (e.target.closest('[data-bkimport]')) $('importIn').click();
});
$('importIn').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { const r = await importAll(f, new Set(shrines.map((s) => s.id))); toast(EN ? `Imported ${r.added} shrines${r.skipped ? ` (${r.skipped} were already there or not applicable)` : ''}` : `${r.added}件を読み込みました${r.skipped ? `（${r.skipped}件は、すでにある・対象外のため、そのままにしました）` : ''}`); }
  catch (err) { toast(EN ? 'Could not read this file. Please choose a file exported from this app.' : (err.message || '読み込めませんでした')); }
});
function syncBookBtn() { $('btnBook').textContent = 'めぐり手帳' + (stamps.count() ? ' ' + stamps.count() : ''); }
$('btnLang').hidden = !enData;
$('btnFeedback').textContent = EN ? 'Feedback' : 'ご意見・ご要望';
$('fbLink').textContent = EN ? 'Feedback' : 'ご意見・ご要望';
$('fbLink').addEventListener('click', (e) => { e.preventDefault(); openFeedback(true); });
{ /* スマホ幅で、出典の文と「光をタップすると…」の案内が重ならないように、出典の文の高さを CSS に渡す（map.css の --credit-h） */
  const cr = document.querySelector('footer.credit');
  if (cr) { const syncCreditH = () => { const h = cr.offsetHeight; if (h) document.documentElement.style.setProperty('--credit-h', h + 'px'); }; syncCreditH(); if (typeof ResizeObserver === 'function') new ResizeObserver(syncCreditH).observe(cr); else addEventListener('resize', syncCreditH); }
}
/* 応援（OFUSE）の案内：スタンプを押した直後に、この端末で1回だけ出す。×か「応援する」で閉じ、二度と出さない（2026-12-04 事業主決定A） */
const OFUSE_NUDGE_KEY = 'bunkazaiMap.ofuseNudge.v1';
function ofuseNudge() {
  try { if (localStorage.getItem(OFUSE_NUDGE_KEY)) return; } catch (_) { return; }
  if (document.querySelector('.ofuse-nudge')) return;
  const done = () => { try { localStorage.setItem(OFUSE_NUDGE_KEY, String(Date.now())); } catch (_) {} };
  const box = document.createElement('div');
  box.className = 'ofuse-nudge'; box.setAttribute('role', 'status');
  const p = document.createElement('div');
  p.textContent = TX('訪問の記録、おつかれさまでした。この特集は無料で公開しています。役に立ったら、応援メッセージをいただけると励みになります（任意）。', 'Nice visit! This feature is free. If it helped, a message of support on OFUSE would mean a lot (optional; the page is in Japanese).');
  const a = document.createElement('a');
  a.href = 'https://ofuse.me/e8c38b87'; a.target = '_blank'; a.rel = 'noopener';
  a.textContent = TX('♡ OFUSE で応援する', '♡ Support on OFUSE');
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', TX('閉じる', 'Close'));
  const close = () => { done(); box.remove(); };
  a.addEventListener('click', () => setTimeout(close, 0)); x.addEventListener('click', close);
  box.append(p, a, x); document.body.appendChild(box);
  done();
}
if (EN && $('btnOfuse')) { $('btnOfuse').textContent = '♡ Support'; $('btnOfuse').title = 'This feature is free. If it helped, you can send a message of support on OFUSE (message only or with a tip; optional). The OFUSE page is in Japanese.'; }
if (EN && $('ofuseLink')) { $('ofuseLink').textContent = 'Support on OFUSE'; $('ofuseLink').title = 'This page is free. If it helped, you can send a message of support on OFUSE (message only or with a tip; optional). The OFUSE page is in Japanese.'; }
$('btnLang').textContent = EN ? U('langToggle', '日本語') : 'English';
$('btnLang').addEventListener('click', () => {
  track.event('bunkazai_lang', { shrine: selected ? selected.id : '', lang: LG(), kind: EN ? 'to_ja' : 'to_en' });
  try { localStorage.setItem(LANG_KEY, EN ? 'ja' : 'en'); } catch (_) { /* 保存できなくても切り替える */ }
  const u = new URL(location.href); u.searchParams.delete('lang'); if (selected) u.searchParams.set('s', selected.id);
  location.href = u.toString();
});
function openTree(show) {
  const el = $('tree');
  if (show) { treeFocusMode = false; treeFocus = null; renderTree(); }
  el.hidden = !show;
}
$('btnTreeFocus').addEventListener('click', () => {
  treeFocusMode = !treeFocusMode;
  if (!treeFocusMode) treeFocus = null;
  renderTree();
});
$('btnTreeAll').addEventListener('click', () => { treeFocus = null; renderTree(); });
$('btnTreeOpen').addEventListener('click', () => { if (treeFocus) openDeityFromTree(treeFocus); });
$('btnTree').addEventListener('click', () => { track.section(LG(), 'tree'); openTree(true); });
$('btnGps').addEventListener('click', () => routeAction('locate'));
$('btnStop').addEventListener('click', () => endRun(true));
$('btnTreeClose').addEventListener('click', () => openTree(false));
$('tree').addEventListener('click', (e) => {
  const t = e.target.closest('[data-deity]');
  if (!t) return;
  e.preventDefault();
  if (treeFocusMode) { e.stopPropagation(); treeFocus = t.dataset.deity; renderTree(); return; }   // しぼりこみ中は、タップで選び直す
  openDeityFromTree(t.dataset.deity);
});
function openDeityFromTree(id) {
  if (!selected) { /* 神社未選択のときは神様ページだけ開く */
    current = { shrine: null };
    sheetEl.hidden = false; document.body.classList.add('open'); $('btnBack').hidden = false;
    requestAnimationFrame(() => sheetEl.classList.add('show'));
  }
  showDeity(id);
}

// ---------- 古事記と日本書紀（二つの書を比べる）----------
// 事実は原文（古事記の序・続日本紀・日本書紀）で確かめたものだけ。神様の比べは deities.json の記録から自動で数える
const KIKI_SRC = ['kjs', 'k', 'k3', 'shoku8', 'ns1', 'ns30'];
const kikiHas = (s) => !!(s && String(s).trim() && !/^[（(—\-]/.test(String(s).trim()));
function kikiGroups() {
  const g = { diff: [], same: [], konly: [], nonly: [], none: [] };
  deityData.deities.forEach((d) => {
    const k = kikiHas(d.kojiki_name), n = kikiHas(d.nihonshoki_name);
    g[k && n ? (d.kojiki_name.trim() === d.nihonshoki_name.trim() ? 'same' : 'diff') : k ? 'konly' : n ? 'nonly' : 'none'].push(d);
  });
  return g;
}
const KIKI_TABS = [
  ['diff', '両方に出る・表記が違う', 'In both, written differently'],
  ['same', '両方に出る・同じ表記', 'In both, written the same'],
  ['konly', '古事記だけ', 'Kojiki only'],
  ['nonly', '日本書紀だけ', 'Nihon Shoki only'],
  ['none', 'どちらにも見えない・確認中', 'In neither / being checked'],
];
let kikiTab = 'diff';
function kikiListHTML(list) {
  return `<ul class="finder-list kiki-list">${list.map((d0) => {
    const d = locDeity(d0);
    const kn = d.kojiki_name || TX('記載なし', 'not recorded'), nn = d.nihonshoki_name || TX('記載なし', 'not recorded');
    return `<li><button type="button" data-deity="${esc(d0.id)}"><b>${esc(EN ? dName(d0) : d0.name)}</b><small>${TX('古事記：', 'Kojiki: ')}${esc(kn)}</small><small>${TX('日本書紀：', 'Nihon Shoki: ')}${esc(nn)}</small></button></li>`;
  }).join('')}</ul>`;
}
function renderKiki() {
  const g = kikiGroups();
  const total = deityData.deities.length;
  const dl = (id, label) => (deities[id] ? `<a href="#" data-deity="${esc(id)}">${esc(label)}</a>` : esc(label));
  const row = (h, kj, ns) => `<tr><th scope="row">${h}</th><td data-l="${TX('古事記', 'Kojiki')}">${kj}</td><td data-l="${TX('日本書紀', 'Nihon Shoki')}">${ns}</td></tr>`;
  const tabs = KIKI_TABS.map(([k, ja, en]) => `<button type="button" class="fbk${k === kikiTab ? ' on' : ''}" data-kikitab="${k}" role="tab" aria-selected="${k === kikiTab}">${TX(ja, en)} <b>${g[k].length}</b></button>`).join('');
  $('kikiBody').innerHTML = `
  <div class="kiki-in">
    <p>${TX('古事記と日本書紀は、どちらも8世紀のはじめにまとめられ、神々の時代から天皇の時代までを記す書です（あわせて「記紀」と呼ばれます）。この特集の神様のページは、二つの書の名前と場面を並べて書いています。ここでは二つの書の違いを、原文で確かめられることだけで並べます。',
      'The Kojiki and the Nihon Shoki were both compiled at the beginning of the 8th century, and both record events from the age of the gods to the reigns of the emperors (together they are called "Kiki"). The deity pages of this feature set the names and scenes of the two books side by side. Here the differences between the two books are set out using only what can be confirmed in the original texts.')}</p>

    <h3>${TX('二つの書を並べる', 'The two books side by side')}</h3>
    <div class="kiki-tw"><table class="kiki-t">
      <thead><tr><th></th><th>${TX('古事記', 'Kojiki')}</th><th>${TX('日本書紀', 'Nihon Shoki')}</th></tr></thead>
      <tbody>
      ${row(TX('できた年', 'Completed'),
        TX('和銅5年（712）正月28日、太安万侶が献上した（序の日付）', 'Presented by Ō no Yasumaro on the 28th day of the 1st month of Wadō 5 (712), the date of the preface') + refs(['kjs']),
        TX('養老4年（720）5月、舎人親王が勅を受けて修め、奏上した', 'Compiled by Prince Toneri by imperial order and presented in the 5th month of Yōrō 4 (720)') + refs(['shoku8']))}
      ${row(TX('作られ方', 'How it was made'),
        TX('天皇の命で稗田阿礼（28歳）が誦み習った「帝皇日継」と「先代旧辞」を、和銅4年（711）9月18日の詔により太安万侶が書き記した（序）', 'Hieda no Are (aged 28) had been ordered by the emperor to learn by heart the "imperial succession" and the "old words of earlier ages"; by an edict of the 18th day of the 9th month of Wadō 4 (711), Ō no Yasumaro wrote them down (preface)') + refs(['kjs']),
        TX('続日本紀は「紀30巻・系図1巻」を奏上したと記す。続日本紀はこの書を「日本紀」と書いている', 'The Shoku Nihongi records that "30 volumes of annals and 1 volume of genealogy" were presented. It calls the book "Nihongi"') + refs(['shoku8']))}
      ${row(TX('巻と範囲', 'Volumes and span'),
        TX('3巻。上巻は天之御中主神から鵜草葺不合尊まで、中巻は神倭伊波礼毘古命（神武天皇）から品陀（応神天皇）の世まで、下巻は大雀（仁徳天皇）から小治田（推古天皇）の世まで（序）。下巻の本文も推古天皇の条で終わる', '3 volumes. Part 1 runs from Ame-no-Minakanushi-no-Kami to Ugayafukiaezu-no-Mikoto, Part 2 from Kamuyamato-Iwarebiko-no-Mikoto (Emperor Jinmu) to the reign of Homuda (Emperor Ōjin), and Part 3 from Ōsazaki (Emperor Nintoku) to the reign at Owarida (Empress Suiko) (preface). The text of Part 3 also ends with Empress Suiko') + refs(['kjs', 'k3']),
        TX('30巻。巻第一・巻第二が神代（神々の時代）。最後の巻第三十は持統天皇', '30 volumes. Books 1 and 2 are the Age of the Gods. The last, Book 30, is Empress Jitō') + refs(['ns1', 'ns30', 'shoku8']))}
      ${row(TX('書き方', 'How it is written'),
        TX('序に、一つの句の中で音（字の音で読ませる）と訓（字の意味で読ませる）を交えて用い、あるいは一つの事を訓だけで記した、とある', 'The preface says that within one phrase it mixes "on" (characters used for their sound) and "kun" (characters used for their meaning), or writes one matter entirely in "kun"') + refs(['kjs']),
        TX('天皇ごとの巻で、出来事を年・月と干支の日付で記す（例：巻第三十「九月戊戌朔丙午」）', 'Each reign has its own volume, and events are dated by year, month and a sexagenary-cycle day (e.g. Book 30, "九月戊戌朔丙午")') + refs(['ns30']))}
      ${row(TX('別の伝え', 'Other versions'),
        TX('「一書曰」の形の並記は無い（上・中・下巻の本文を検索して0件）。別の名は「亦名（またのな）」で添える', 'There are no parallel versions in the "一書曰" form (0 hits searching Parts 1–3). Other names are added as "亦名" (also called)') + refs(['k']),
        TX('本文のあとに「一書曰（あるふみにいわく）」として別の伝えを並べる。巻第一だけで40か所あまり（中文維基文庫の本文で数えた）', 'After the main text, other versions are set out as "一書曰" ("a certain book says"). There are more than 40 in Book 1 alone (counted in the Chinese Wikisource text)') + refs(['ns1']))}
      </tbody>
    </table></div>

    <h3>${TX('書き出しを比べる', 'How each book begins')}</h3>
    <div class="scene"><b>${TX('古事記', 'Kojiki')}</b><p>${TX('天と地が初めて現れたとき、高天原に成った神の名は', 'When heaven and earth first appeared, the name of the deity who came into being in Takamagahara was ')}${dl('amenominakanushi', EN ? dName(deities.amenominakanushi || { id: 'amenominakanushi', name: '天之御中主神' }) : '天之御中主神')}${TX('。国之常立神は、そのあとに成った神として出る。', '. Kuni-no-Tokotachi-no-Kami appears as a deity who came into being after that.')}<br><span class="meta">「天地初發之時，於高天原成神名，天之御中主神」</span>${refs(['k'])}</p></div>
    <div class="scene"><b>${TX('日本書紀（本文）', 'Nihon Shoki (main text)')}</b><p>${TX('天と地が分かれる前の混沌から天と地が分かれ、その中に生まれた最初の神を', 'Out of the chaos before heaven and earth were divided, heaven and earth separated, and the first deity born between them is ')}${dl('kunitokotachi', EN ? dName(deities.kunitokotachi || { id: 'kunitokotachi', name: '国常立尊' }) : '国常立尊')}${TX('とする。', '.')}<br><span class="meta">「天地之中生一物，狀如葦牙，便化爲神，號國常立尊」</span>${refs(['ns1'])}</p></div>

    <h3>${TX('「尊」と「命」', '"尊" and "命" (both read "mikoto")')}</h3>
    <p>${TX('日本書紀は巻第一の注で、いちばん尊い神を「尊」、それ以外を「命」と書き、どちらも「みこと」と読む、と説明しています。同じ神でも、古事記と日本書紀で字が違うのはこのためです（例：', 'In a note in Book 1, the Nihon Shoki explains that the most exalted deities are written 尊 and the others 命, and that both are read "mikoto". This is one reason why the same deity is written with different characters in the two books (e.g. ')}${dl('izanagi', TX('伊邪那岐命／伊弉諾尊', '伊邪那岐命 in the Kojiki / 伊弉諾尊 in the Nihon Shoki'))}${TX('）。', ').')}<br><span class="meta">「至貴曰尊，自餘曰命，並訓美擧等也」</span>${refs(['ns1'])}</p>

    <h3>${TX('この特集の神様で比べる', 'Comparing the deities of this feature')}</h3>
    <p class="meta">${TX(`神様${total}柱の記録を、二つの書に名前が出るかで分けました。「出る・出ない」は、この特集が取得した本文の範囲での確認です（日本書紀は取得していない巻があり、要確認を含みます）。タップすると神様のページへ移ります。`, `The records of ${total} deities are grouped by whether their names appear in each book. "Appears" means confirmed within the texts this feature has obtained (some volumes of the Nihon Shoki have not been obtained, so some entries are still to be confirmed). Tap a deity to open its page.`)}</p>
    <div class="fb-kinds kiki-tabs" role="tablist">${tabs}</div>
    <div id="kikiList">${kikiListHTML(g[kikiTab])}</div>
    ${sourceList(KIKI_SRC)}
  </div>`;
}
function openKiki(show) {
  if (show) { renderKiki(); $('kikiBody').scrollTop = 0; }
  $('kiki').hidden = !show;
}
$('btnKiki').addEventListener('click', () => { track.section(LG(), 'kiki'); openKiki(true); });
$('btnKikiClose').addEventListener('click', () => openKiki(false));
$('kiki').addEventListener('click', (e) => {
  const tb = e.target.closest('[data-kikitab]');
  if (tb) { kikiTab = tb.dataset.kikitab; const y = $('kikiBody').scrollTop; renderKiki(); $('kikiBody').scrollTop = y; return; }
  if (e.target.closest('[data-deity]')) openKiki(false);   // 神様のページは下の画面に開く（全体のクリック処理が開く）
});
if (EN) { $('btnKiki').textContent = 'Kojiki & Nihon Shoki'; $('kikiTitle').innerHTML = 'Kojiki &amp; Nihon Shoki <small>Reading the two books side by side</small>'; $('btnKikiClose').textContent = 'Close'; }

// ---------- BGM（初期は入。ブラウザの決まりで、音は最初のタップから） ----------
const BGM_KEY = 'bunkazai-note-bgm', BGM_TRACK_KEY = 'bunkazai-note-bgm-track1', BGM_VOL = 0.5;   // 曲の一覧を変えたので、保存の名前も新しくした（古い番号を読まない）
// 曲の一覧。2曲以上にすると、画面に「曲：」の切り替えボタンが自動で出る。1曲目が初期の曲。オーケストラ2曲は聴き比べ用の試し追加（事業主の指示・2026-10-12）。
// 他の曲を戻すときの手順と曲の一覧は、shrine-note/HANDOVER.md の「BGMを増やすとき」を見る。
const BGM_TRACKS = [   // 音楽：このアプリのために計算で作った自作の曲（tools/make_bgm.py。他の人の素材は使っていない）
  { file: 'audio/bgm_kura_no_akari.mp3', label: '蔵のあかり', title: '（自作「蔵のあかり」）' },
];
let bgmOn = true, bgmEl = null, bgmFade = 0, bgmTrack = 0;
try {
  if (localStorage.getItem(BGM_KEY) === 'off') bgmOn = false;   // 保存できない環境では毎回「入」
  const t = +localStorage.getItem(BGM_TRACK_KEY); if (t >= 0 && t < BGM_TRACKS.length) bgmTrack = t;
} catch (_) { /* 保存できなくても動く */ }
function bgmFadeTo(v, done) {
  if (!bgmEl) return;
  cancelAnimationFrame(bgmFade);
  const from = bgmEl.volume, t0 = performance.now(), D = reduce ? 1 : 900;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / D);
    bgmEl.volume = Math.max(0, Math.min(1, from + (v - from) * k));
    if (k < 1) bgmFade = requestAnimationFrame(step); else if (done) done();
  };
  bgmFade = requestAnimationFrame(step);
}
function bgmPlay() {
  if (!bgmOn || document.hidden) return;
  if (!bgmEl) { bgmEl = new Audio(BGM_TRACKS[bgmTrack].file); bgmEl.loop = true; bgmEl.preload = 'auto'; bgmEl.volume = 0; }
  const p = bgmEl.play();
  if (p && p.then) p.then(() => bgmFadeTo(BGM_VOL)).catch(() => { /* 再生が許されなかった：次のタップでもう一度 */ });
}
function bgmPause() { if (bgmEl && !bgmEl.paused) bgmFadeTo(0, () => bgmEl.pause()); }
function bgmButton() {
  const b = $('btnBgm');
  b.textContent = bgmOn ? TX('♪ BGM：入', '♪ BGM: on') : TX('♪ BGM：切', '♪ BGM: off');
  b.setAttribute('aria-pressed', String(bgmOn));
  b.classList.toggle('on', bgmOn);
  const bs = $('btnSet'); if (bs) bs.textContent = TX('設定', 'Settings') + (bgmOn ? ' ♪' : '') + ' ▾';   // 音が出ているかを、閉じていても分かるように
  const tr = BGM_TRACKS[bgmTrack];
  $('btnBgmNext').textContent = TX('曲：', 'Track: ') + tr.label;
  $('btnBgmNext').hidden = BGM_TRACKS.length < 2;   // 曲が1つだけのときは、切り替えボタンを出さない
  $('bgmTitle').textContent = tr.title;
}
{
  const set = $('btnSet'), grp = $('setGroup');
  const close = () => { grp.hidden = true; set.setAttribute('aria-expanded', 'false'); };
  set.addEventListener('click', (e) => { e.stopPropagation(); grp.hidden = !grp.hidden; set.setAttribute('aria-expanded', String(!grp.hidden)); });
  document.addEventListener('click', (e) => { if (!grp.hidden && !e.target.closest('#setGroup, #btnSet, #skyPanel')) close(); });
}
$('btnBgmNext').addEventListener('click', (e) => {
  e.stopPropagation();
  bgmTrack = (bgmTrack + 1) % BGM_TRACKS.length;
  try { localStorage.setItem(BGM_TRACK_KEY, String(bgmTrack)); } catch (_) { /* 保存できなくても動く */ }
  bgmButton();
  if (bgmEl) { cancelAnimationFrame(bgmFade); bgmEl.pause(); bgmEl.src = BGM_TRACKS[bgmTrack].file; bgmEl.volume = 0; bgmEl.currentTime = 0; }
  if (bgmOn) bgmPlay();   // 切のときは、曲だけ選んでおく
});
$('btnBgm').addEventListener('click', (e) => {
  e.stopPropagation();
  bgmOn = !bgmOn;
  try { localStorage.setItem(BGM_KEY, bgmOn ? 'on' : 'off'); } catch (_) { /* 保存できなくても動く */ }
  bgmButton();
  if (bgmOn) bgmPlay(); else bgmPause();
});
const bgmFirstGesture = (e) => {
  if (e.target.closest && e.target.closest('#btnBgm, #btnBgmNext')) return;   // ボタン自体の操作は、上の処理に任せる
  if (bgmOn) bgmPlay();
  if (bgmEl && !bgmEl.paused) { removeEventListener('pointerdown', bgmFirstGesture, true); removeEventListener('keydown', bgmFirstGesture, true); }
};
addEventListener('pointerdown', bgmFirstGesture, true);
addEventListener('keydown', bgmFirstGesture, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (bgmEl) bgmEl.pause(); } else if (bgmOn && bgmEl && bgmEl.paused && bgmEl.currentTime > 0) bgmPlay(); });
bgmButton();

// ---------- 時刻の操作：スライダーで昼夜の移り変わりを見る（「いま」で端末の時刻に戻る） ----------
{
  const range = $('skyRange'), out = $('skyOut'), panel = $('skyPanel'), btn = $('btnSky');
  const fmt = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const label = () => {
    const d = skyDate(), m = d.getHours() * 60 + d.getMinutes();
    range.value = String(m); out.textContent = (sky.override == null ? 'いま ' : '') + fmt(m);
    btn.textContent = TX('時刻：', 'Time: ') + (sky.override == null ? TX('いま', 'now') : fmt(m));
    btn.classList.toggle('on', sky.override != null);
  };
  range.addEventListener('input', () => { sky.override = +range.value; updateSky(); label(); });
  $('skyNow').addEventListener('click', () => { sky.override = null; updateSky(); label(); });
  btn.addEventListener('click', (e) => { e.stopPropagation(); panel.hidden = !panel.hidden; btn.setAttribute('aria-expanded', String(!panel.hidden)); });
  setInterval(() => { if (sky.override == null) label(); }, 30000);
  label();
}

// ---------- 描画ループ ----------
resize();
applyCamera();
const clock0 = performance.now();
const lblPos = new THREE.Vector3();
let visible = true;
document.addEventListener('visibilitychange', () => { visible = !document.hidden; if (visible) requestAnimationFrame(loop); });
let driftT = 0;
const vo = { x: 0, y: 0 };
// 重い端末では、画質を段階的に下げる（解像度 → 近景の細かな起伏）
let qual = 2, accDt = 0, nDt = 0, prevT = 0;
function setQuality(q) {
  qual = q;
  if (!reduce) terrainMat.uniforms.uMist.value = q > 0 ? 1 : 0;
  const pr = q >= 2 ? DPR : q === 1 ? Math.min(DPR, 1.25) : 1;
  renderer.setPixelRatio(pr);
  [markerMat, routeMat, userMat, moteMat].forEach((m) => { if (m) m.uniforms.uPx.value = pr; });
  resize();
}
function watchFrame(now) {
  if (document.visibilityState !== 'visible' || flight === undefined) { prevT = now; return; }
  const dt = now - prevT; prevT = now;
  if (dt > 400 || dt <= 0) return;
  accDt += dt; nDt++;
  if (nDt >= 50) { if (accDt / nDt > 40 && qual > 0) setQuality(qual - 1); accDt = 0; nDt = 0; }
}
updateSky();
setInterval(() => { if (sky.override == null) updateSky(); }, 60000);   // いまの時刻のときは、1分ごとに空を更新
function loop(now) {
  if (!visible) return;
  requestAnimationFrame(loop);
  watchFrame(now);
  updateRoads(now);
  updateBuildings(now);
  const t = (now - clock0) / 1000;
  stepFlight(now);
  // 待機中は、全景をゆっくり漂わせる
  if (!selected && !flight && !run && !drag && !touched) { driftT += 0.0006; cam.az = (curArea ? 0 : HOME.az) + Math.sin(driftT * 6) * (curArea ? 0.05 : 0.07); }
  // ズームの深さに応じて、近景の細かな起伏を効かせる
  const dTarget = Math.min(1, Math.max(0, 1 - (cam.dist - 0.8) / 7));
  terrainMat.uniforms.uDetail.value = qual > 0 ? dTarget : 0;
  terrainMat.uniforms.uTime.value = t;
  markerMat.uniforms.uTime.value = t;
  userMat.uniforms.uTime.value = t;
  if (moteMat) { moteMat.uniforms.uTime.value = t; motes.visible = qual > 0; moteMat.uniforms.uSel.value.set(selected ? selected._p.x : 1e9, selected ? selected._p.z : 1e9); }
  stepRipples(now);
  { const rp = stepRun(now); routeMat.uniforms.uHead.value = rp != null ? rp : (t * 0.3) % 1; }
  scene.userData.starMat.uniforms.uTime.value = t;
  if (selected) { terrainMat.uniforms.uSel.value.set(selected._p.x, 1, selected._p.z); }
  scene.userData.beamMat.uniforms.uOp.value = (selected ? 0.5 : 1) * (1 - 0.35 * skyU.uDay.value);
  // 選択中は、写真・リストに隠れない側へ見どころをずらす（PC=左へ／スマホ=上へ）
  const vt = (!selected || run || document.body.classList.contains('running')) ? { x: 0, y: 0 } : isNarrow() ? { x: 0, y: 0.2 } : { x: 0.19, y: 0 };
  vo.x += (vt.x - vo.x) * 0.05; vo.y += (vt.y - vo.y) * 0.05;
  if (Math.abs(vo.x) + Math.abs(vo.y) > 0.002) camera.setViewOffset(innerWidth, innerHeight, vo.x * innerWidth, vo.y * innerHeight, innerWidth, innerHeight);
  else if (camera.view && camera.view.enabled) camera.clearViewOffset();
  applyCamera();
  camera.updateMatrixWorld();
  // 名札（重なるものは隠す）
  const far = isFar();
  markerMat.uniforms.uFar.value += ((far ? 1 : 0) - markerMat.uniforms.uFar.value) * 0.08;
  const taken = [];
  // 全景（カメラが遠い）では、名前を出す数を絞る。近づくほど増える（配列の先頭＝よく知られた社を優先）
  const lblMax = selected ? 99 : cam.dist > 6 ? 18 : cam.dist > 3.5 ? 34 : cam.dist > 1.8 ? 60 : 999;
  let lblShown = 0;
  for (const s of shrines) {
    lblPos.set(s._p.x, s._y + 0.003, s._p.z).project(camera);
    const x = (lblPos.x * 0.5 + 0.5) * innerWidth, y = (-lblPos.y * 0.5 + 0.5) * innerHeight;
    let show = !far && !s._off && lblPos.z < 1 && (!selected || selected === s) && x > -20 && x < innerWidth - 40;
    const w = s.name.length * 13 + 14;
    if (show) {
      const r = { x0: x + 8, x1: x + 8 + w, y0: y - 10, y1: y + 6 };
      if (selected !== s && (lblShown >= lblMax || taken.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0))) show = false;
      else { taken.push(r); lblShown++; }
    }
    if (!show && !s._lblOn) continue;   // 隠れたままの札は触らない（2万件の札を毎コマ動かすと重いため）
    s._lblOn = show;
    s._lbl.style.opacity = show ? (selected === s ? 0.95 : 0.8) : 0;
    s._lbl.style.transform = `translate3d(${(x + 10).toFixed(1)}px, ${(y - 8).toFixed(1)}px, 0)`;
  }
  if (user) {
    lblPos.set(user._p.x, user._y + 0.03, user._p.z).project(camera);
    const ux = (lblPos.x * 0.5 + 0.5) * innerWidth, uy = (-lblPos.y * 0.5 + 0.5) * innerHeight;
    userLbl.style.opacity = lblPos.z < 1 && ux > -20 && ux < innerWidth - 40 ? 0.85 : 0;
    userLbl.style.transform = `translate3d(${(ux + 12).toFixed(1)}px, ${(uy - 8).toFixed(1)}px, 0)`;
  }
  const placed = [];   // 地域が近く並ぶと札が重なるので、先に置いた札の下へずらす
  for (const a of areas) {
    lblPos.set(a._p.x, a._y + 0.003, a._p.z).project(camera);
    const ax = (lblPos.x * 0.5 + 0.5) * innerWidth, ay = (-lblPos.y * 0.5 + 0.5) * innerHeight;
    a._lbl.style.opacity = far && lblPos.z < 1 ? 0.96 : 0;
    const lw = a._lbl.offsetWidth || 150, lh = a._lbl.offsetHeight || 34;
    if (AREA_COMPACT) {   // 札が多いときは、あかりの右・左・下・上の空いている所に置く。どこも空いていなければ出さない（あかりから離れた所へずらさない）
      const hit = (x, y) => x < 8 || x + lw > innerWidth - 8 || placed.some((p) => x < p.x + p.w + 2 && p.x < x + lw + 2 && y < p.y + p.h + 2 && p.y < y + lh + 2);
      const spot = [[ax + 16, ay - lh / 2], [ax - 16 - lw, ay - lh / 2], [ax - lw / 2, ay + 12], [ax - lw / 2, ay - lh - 12]].find(([x, y]) => !hit(x, y));
      if (!spot) { a._lbl.style.opacity = 0; continue; }
      placed.push({ x: spot[0], y: spot[1], w: lw, h: lh });
      a._lbl.style.transform = `translate3d(${spot[0].toFixed(1)}px, ${spot[1].toFixed(1)}px, 0)`;
      continue;
    }
    const lx = Math.max(8, ax + 22 + lw > innerWidth - 8 ? ax - 22 - lw : ax + 22);   // 画面の右にはみ出すときは、あかりの左に出す
    let ly = ay - 22;
    for (let k = 0; k < placed.length; k++) {
      const p = placed[k];
      if (lx < p.x + p.w && p.x < lx + lw && ly < p.y + p.h + 2 && p.y < ly + lh + 2) { ly = p.y + p.h + 4; k = -1; }
    }
    placed.push({ x: lx, y: ly, w: lw, h: lh });
    a._lbl.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);

// 試験・確認用に最小限の窓口を出す
stamps.onChange(() => {
  syncVisited(); syncBookBtn(); if (!$('book').hidden) renderBook(); if (!$('finder').hidden) renderFinder();
  document.querySelectorAll('[data-visitbox]').forEach((el) => { const s = shrines.find((x) => x.id === el.dataset.visitbox); if (s) el.outerHTML = visitBoxHTML(s); });
});
syncVisited(); syncBookBtn();
window.__shrineMap = { stamps, getQual: () => qual, setSkyMinutes: (m) => { $('skyRange').value = String(m); $('skyRange').dispatchEvent(new Event('input')); }, skyInfo: () => ({ day: skyU.uDay.value, sunLon: skyU.uSunLon.value, sunDec: skyU.uSunDec.value, moonLon: skyU.uMoonLon.value, illum: skyU.uIllum.value }), cam, selectShrine, goHome, shrines, isFlying: () => !!flight, setUserForTest: (la, lo) => setUser(la, lo), routeAction, getRoute: () => route, routeMat, isRunning: () => !!run, startRun,
  // 1フレームの描画時間(ms)を、GPUの完了まで待って測る（確認用）
  benchmark: (n = 40) => { const gl = renderer.getContext(); applyCamera(); camera.updateMatrixWorld(); renderer.render(scene, camera); gl.finish(); const t0 = performance.now(); for (let i = 0; i < n; i++) { renderer.render(scene, camera); gl.finish(); } return (performance.now() - t0) / n; } };
// ?s=katori のように開くと、その神社へ直接飛ぶ
const q = new URLSearchParams(location.search).get('s');
if (!q) setTimeout(() => { if (!selected && !touched && !flight && areas.length === 1) enterArea(areas[0], 5.4); }, 1500);   // 地域が1つの間は、全国を見せてから、その地域へ自動で近づく
if (q) {
  // 背景タブ（描画の枠が動かないタブ）では、飛行が終わらず詳細パネルが出ない。
  // 少し後に、描画が1コマも動いていなければ、飛行を省いてその場で到着させる（前面で動いているときは何もしない）
  let framed = false;
  requestAnimationFrame(() => { framed = true; });
  setTimeout(() => selectShrine(q), 600);
  setTimeout(() => {
    if (framed || !flight) return;
    const f = flight; Object.assign(cam, f.goal); flight = null; f.onDone && f.onDone();
  }, 1800);
}
// ?d=amaterasu のように開くと、その神様のページを直接開く（古事記アーカイブからのリンク）
const dq = new URLSearchParams(location.search).get('d');
if (dq && deities[dq] && !q) setTimeout(() => openDeityFromTree(dq), 600);
if (new URLSearchParams(location.search).get('book') === '1') openBook(true);
if (new URLSearchParams(location.search).get('kiki') === '1') { track.section(LG(), 'kiki'); openKiki(true); }   // 古事記と日本書紀の画面を直接開くリンク（?kiki=1）
