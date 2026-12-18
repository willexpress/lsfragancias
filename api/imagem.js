import { CFG, openai, autorizado, negar, dentroDoLimite, lerCorpo, responder, arquivo, registrar, erroAmigavel, dataUrlParaBuffer } from '../lib/comum.js';
import { PROMPTS, TAMANHOS, preencher } from '../lib/prompts.js';

// Passo 2: gera UMA imagem (original, caixa, aquarela, notas ou sensory_campaign). A página chama uma vez por imagem,
// assim cada uma pode ser refeita sozinha e uma falha não apaga as outras.
export default async function handler(req, res) {
  if (req.method !== 'POST') return responder(res, 405, { erro: 'Use POST.' });
  if (!autorizado(req)) return negar(res);
  try {
    const { tipo, foto, fotoCaixa, info = {} } = await lerCorpo(req);
    if (!PROMPTS[tipo] || tipo === 'validar') return responder(res, 400, { erro: 'Tipo de imagem desconhecido.' });
    if (!foto) return responder(res, 400, { erro: 'Envie a foto do perfume.' });
    if ((tipo === 'caixa' || tipo === 'caixa_sozinha') && !info.foto_mostra_caixa && !fotoCaixa)
      return responder(res, 422, { erro: 'A foto não mostra a caixa. Clique em "Enviar foto da caixa" e mande uma foto da caixa original: o sistema não inventa embalagem.' });
    if ((tipo === 'aquarela' || tipo === 'notas' || tipo === 'sensory_campaign') && (info.escolhidas || []).length < 3)
      return responder(res, 422, { erro: 'Faltam as 3 notas confirmadas. Preencha as notas antes de gerar esta imagem.' });
    if (!dentroDoLimite(1)) return responder(res, 429, { erro: 'Limite de imagens por hora atingido.' });

    const tamanho = TAMANHOS[tipo];
    if (CFG.mock) {
      const { buf } = dataUrlParaBuffer(foto);
      await new Promise(r => setTimeout(r, 600));
      return responder(res, 200, { tipo, tamanho, imagem: `data:image/jpeg;base64,${buf.toString('base64')}`, mock: true });
    }

    const prompt = preencher(PROMPTS[tipo], info);
    const comum = { model: CFG.imagem, prompt, size: tamanho, quality: CFG.qualidade, output_format: 'webp', output_compression: 92, n: 1 };
    let r;
    if (tipo === 'notas') {
      r = await openai().images.generate(comum);
    } else {
      const refs = [await arquivo(foto, 'perfume.png')];
      if ((tipo === 'caixa' || tipo === 'caixa_sozinha') && fotoCaixa) refs.push(await arquivo(fotoCaixa, 'caixa.png'));
      r = await openai().images.edit({ ...comum, image: refs });
    }
    const b64 = r.data?.[0]?.b64_json;
    if (!b64) throw new Error('A OpenAI não devolveu a imagem. Tente de novo.');
    registrar('imagem', { tipo, perfume: `${info.marca || ''} ${info.nome || ''}`.trim(), tamanho, uso: r.usage || null });
    return responder(res, 200, { tipo, tamanho, imagem: `data:image/webp;base64,${b64}`, uso: r.usage || null });
  } catch (e) {
    registrar('erro_imagem', { msg: e.message });
    return responder(res, 500, { erro: erroAmigavel(e) });
  }
}
