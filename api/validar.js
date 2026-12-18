import { CFG, openai, autorizado, dentroDoLimite, lerCorpo, responder, extrairJSON, erroAmigavel } from '../lib/comum.js';
import { PROMPTS, preencher } from '../lib/prompts.js';

// Passo 3: confere uma imagem gerada contra a foto real. É um auxílio, não uma garantia.
export default async function handler(req, res) {
  if (req.method !== 'POST') return responder(res, 405, { erro: 'Use POST.' });
  if (!autorizado(req)) return responder(res, 401, { erro: 'Senha incorreta.' });
  try {
    const { tipo, foto, imagem, info = {} } = await lerCorpo(req);
    if (!foto || !imagem) return responder(res, 400, { erro: 'Faltam imagens para validar.' });
    if (CFG.mock) return responder(res, 200, { ok: true, problemas: [] });
    if (!dentroDoLimite(1)) return responder(res, 429, { erro: 'Limite de chamadas por hora atingido.' });
    const r = await openai().responses.create({
      model: CFG.visao,
      input: [{ role: 'user', content: [
        { type: 'input_text', text: preencher(PROMPTS.validar, info, { tipo }) },
        { type: 'input_image', image_url: foto },
        { type: 'input_image', image_url: imagem },
      ] }],
    });
    const v = extrairJSON(r.output_text || '');
    return responder(res, 200, { ok: !!v.ok, problemas: v.problemas || [] });
  } catch (e) {
    return responder(res, 500, { erro: erroAmigavel(e) });
  }
}
