import { CFG, openai, autorizado, dentroDoLimite, lerCorpo, responder, extrairJSON, registrar, erroAmigavel } from '../lib/comum.js';
import { IDENTIFICAR, preencher } from '../lib/prompts.js';

// Passo 1: identifica o perfume na foto e busca as notas oficiais na internet.
export default async function handler(req, res) {
  if (req.method !== 'POST') return responder(res, 405, { erro: 'Use POST.' });
  if (!autorizado(req)) return responder(res, 401, { erro: 'Senha incorreta.' });
  try {
    const { foto, marca = '', nome = '' } = await lerCorpo(req);
    if (!foto) return responder(res, 400, { erro: 'Envie a foto do perfume.' });
    if (!dentroDoLimite(1)) return responder(res, 429, { erro: 'Limite de chamadas por hora atingido.' });

    if (CFG.mock) {
      return responder(res, 200, { info: {
        marca: marca || 'Marca Teste', nome: nome || 'Perfume Teste', versao: '', concentracao: 'Eau de Parfum',
        volume_ml: 100, confianca: 0.9, foto_mostra_caixa: true, frasco_descricao: 'test', caixa_descricao: 'test',
        notas: { topo: ['Laranja'], coracao: ['Rosa'], fundo: ['Baunilha'] },
        escolhidas: [{ pt: 'Laranja', en: 'Orange', camada: 'topo', tipo: 'fruta' }, { pt: 'Rosa', en: 'Rose', camada: 'coracao', tipo: 'flor' }, { pt: 'Baunilha', en: 'Vanilla', camada: 'fundo', tipo: 'especiaria' }],
        fontes: [], alertas: ['Modo de teste: nada foi enviado à OpenAI.'] } });
    }

    const dica = marca || nome ? `The shop says it is: ${[marca, nome].filter(Boolean).join(' ')}. Verify this.` : '';
    const r = await openai().responses.create({
      model: CFG.visao,
      tools: [{ type: 'web_search' }],
      input: [{ role: 'user', content: [
        { type: 'input_text', text: preencher(IDENTIFICAR, {}, { dica }) },
        { type: 'input_image', image_url: foto },
      ] }],
    });
    const info = extrairJSON(r.output_text || '');
    info.alertas ||= [];
    if ((info.confianca ?? 0) < 0.7) info.alertas.unshift('A IA não tem certeza de qual perfume é. Confira marca, nome e versão antes de gerar.');
    if (!(info.escolhidas || []).length) info.alertas.unshift('As notas oficiais não foram confirmadas. A aquarela e as notas ficam bloqueadas até você conferir.');
    registrar('identificar', { perfume: `${info.marca} ${info.nome}`, confianca: info.confianca });
    return responder(res, 200, { info });
  } catch (e) {
    registrar('erro_identificar', { msg: e.message });
    return responder(res, 500, { erro: erroAmigavel(e) });
  }
}
