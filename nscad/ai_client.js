// AI サーバー（Cloudflare Worker）との通信と、自分の鍵での 絵を描く AI への通信。外部通信はここだけ（ユーザーが URL か 自分の鍵を設定したときに限る）。
/** POST {url}/ai/chat。戻り値 {reply, actions, usage, yen} または throw。transport は fetch 互換（テストで差し替え）。 */
export async function postChat(url, key, body, { transport = globalThis.fetch, timeoutMs = 120000 } = {}) {
  if (!url) throw new Error('no-url');
  if (typeof transport !== 'function') throw new Error('no-fetch');
  const controller = typeof AbortController === 'function' ? new AbortController() : null, timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await transport(url.replace(/\/$/, '') + '/ai/chat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ai-key': key || '' }, body: JSON.stringify(body), signal: controller?.signal });
    const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch { /* 本文が JSON でない */ }
    if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
    if (!data || typeof data.reply !== 'string') throw new Error('bad-response');
    return data;
  } finally { if (timer) clearTimeout(timer); }
}
/** POST {url}/ai/image（カービングの図案を、画像を作る AI に描かせる）。body：{ frame:{type,data}, ref:{type,data}|null, wish, aspect }。
 *  戻り値 {image:{type,data}, usage, yen}。だめなら throw（message は AI サーバーの error：key・rate・month-cap・no-image-key・no-image など）。 */
export async function postImage(url, key, body, { transport = globalThis.fetch, timeoutMs = 180000 } = {}) {
  if (!url) throw new Error('no-url');
  if (typeof transport !== 'function') throw new Error('no-fetch');
  const controller = typeof AbortController === 'function' ? new AbortController() : null, timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await transport(url.replace(/\/$/, '') + '/ai/image', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ai-key': key || '' }, body: JSON.stringify(body), signal: controller?.signal });
    const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch { /* 本文が JSON でない */ }
    if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
    if (!data || !data.image || typeof data.image.data !== 'string' || !data.image.data) throw new Error('bad-response');
    return data;
  } finally { if (timer) clearTimeout(timer); }
}
/** 自分の鍵で、絵を描く AI（Google の Gemini）に直接たのむ。AI サーバーは通らない（鍵と絵は、使う人のブラウザから Google へだけ送る。鍵は URL に入れない）。
 *  body：{ prompt, frame:{type,data}, ref:{type,data}|null, aspect }。戻り値は postImage と同じ形 {image:{type,data}, usage, yen}。
 *  だめなら throw（no-key＝鍵が空・own-key＝鍵がちがう・own-rate＝回数か契約の上限・no-image＝絵が返らない・ほかは image-api: 〜）。料金の見積もりは AI サーバーと同じ式。 */
export const IMAGE_DIRECT_MODEL = 'gemini-3.1-flash-lite-image', IMAGE_DIRECT_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/', IMAGE_DIRECT_ASPECTS = ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16', '5:4', '4:5'];
const IMAGE_YEN_PER_MTOK_IN = 230, IMAGE_YEN_PER_MTOK_OUT = 4600, IMAGE_YEN_FLAT = 7;
export async function postImageDirect(apiKey, body, { transport = globalThis.fetch, timeoutMs = 180000 } = {}) {
  const key = String(apiKey || '').trim(); if (!key) throw new Error('no-key');
  if (typeof transport !== 'function') throw new Error('no-fetch');
  if (!body || typeof body.prompt !== 'string' || !body.prompt || !body.frame || typeof body.frame.data !== 'string' || !body.frame.data) throw new Error('bad-request');
  const parts = [{ text: body.prompt }, { inlineData: { mimeType: body.frame.type || 'image/png', data: body.frame.data } }]; if (body.ref && typeof body.ref.data === 'string' && body.ref.data) parts.push({ inlineData: { mimeType: body.ref.type || 'image/jpeg', data: body.ref.data } });
  const req = { contents: [{ parts }] }; if (IMAGE_DIRECT_ASPECTS.includes(body.aspect)) req.generationConfig = { imageConfig: { aspectRatio: body.aspect } };
  const controller = typeof AbortController === 'function' ? new AbortController() : null, timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await transport(IMAGE_DIRECT_BASE + IMAGE_DIRECT_MODEL + ':generateContent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(req), signal: controller?.signal });
    const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch { /* 本文が JSON でない */ }
    if (!res.ok) {
      const msg = String((data && data.error && data.error.message) || '').split(key).join('***');   /* 鍵を、知らせの文に出さない */
      if (res.status === 401 || res.status === 403 || /API key/i.test(msg)) throw new Error('own-key');
      if (res.status === 429) throw new Error('own-rate');
      throw new Error('image-api: ' + (msg || 'HTTP ' + res.status).slice(0, 100));
    }
    const usage = { input_tokens: Number(data?.usageMetadata?.promptTokenCount) || 0, output_tokens: Number(data?.usageMetadata?.candidatesTokenCount) || 0, model: IMAGE_DIRECT_MODEL };
    const yen = usage.input_tokens + usage.output_tokens > 0 ? (usage.input_tokens * IMAGE_YEN_PER_MTOK_IN + usage.output_tokens * IMAGE_YEN_PER_MTOK_OUT) / 1e6 : IMAGE_YEN_FLAT;
    const part = (data?.candidates?.[0]?.content?.parts || []).find(p => p && (p.inlineData || p.inline_data)), img = part && (part.inlineData || part.inline_data);
    if (!img || typeof img.data !== 'string' || !img.data) throw new Error('no-image');
    return { image: { type: img.mimeType || img.mime_type || 'image/png', data: img.data }, usage, yen };
  } finally { if (timer) clearTimeout(timer); }
}
