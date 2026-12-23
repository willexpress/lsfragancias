import { exigeAdmin, lerCorpo, responder, parametros, falha } from '../lib/comum.js';
import { comVitrine } from '../lib/estatico.js';
import { chaves, assinar, sair, avisar, quantos, checaAbandonados } from '../lib/avisos.js';
import { listarClientes, salvarEtiquetas, listarAvaliacoes, mudarAvaliacao, listarAvise, marcarAvisado, listarCarrinhos, marcarContatado } from '../lib/banco.js';

// Clientes saem dos pedidos (agrupados pelo WhatsApp). Só com senha.
// GET ?tipo=avaliacoes | avise | carrinhos: as listas do painel.
// POST {fone, etiquetas: [..]} grava as etiquetas; {acao: 'avaliacao' | 'avisado' | 'contatado'} muda os outros.
async function handler(req, res) {
  try {
    if (!exigeAdmin(req, res)) return;
    if (req.method === 'POST') {
      const c = await lerCorpo(req);
      if (c.acao === 'avaliacao') {
        if (!['aprovada', 'recusada', 'pendente'].includes(c.status)) return responder(res, 400, { erro: 'Situação inválida.' });
        const a = await mudarAvaliacao(Number(c.id), c.status);
        return a ? responder(res, 200, { avaliacao: a }) : responder(res, 404, { erro: 'Avaliação não encontrada.' });
      }
      // avisos no celular
      if (c.acao === 'push-chave') return responder(res, 200, { chave: (await chaves()).publica, aparelhos: await quantos() });
      if (c.acao === 'push-assinar') { await assinar(c.sub, 'https://' + String(req.headers.host || '')); return responder(res, 200, { ok: true, aparelhos: await quantos() }); }
      if (c.acao === 'push-sair') { await sair(c.endpoint); return responder(res, 200, { ok: true, aparelhos: await quantos() }); }
      if (c.acao === 'push-teste') return responder(res, 200, { enviados: await avisar({ titulo: 'Avisos ligados ✓', texto: 'É assim que vão chegar os pedidos novos e os outros avisos da loja.', url: '/admin/' }) });
      if (c.acao === 'push-checa') return responder(res, 200, { avisados: await checaAbandonados() });
      if (c.acao === 'avisado') return responder(res, 200, { ok: await marcarAvisado(Number(c.id)) });
      if (c.acao === 'contatado') { await marcarContatado(String(c.fone || '').replace(/\D/g, '')); return responder(res, 200, { ok: true }); }
      const fone = String(c.fone || '').replace(/\D/g, '');
      if (!/^\d{10,11}$/.test(fone)) return responder(res, 400, { erro: 'Cliente inválido.' });
      const et = [...new Set((Array.isArray(c.etiquetas) ? c.etiquetas : []).map(t => String(t).replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24)).filter(Boolean))].slice(0, 10);
      return responder(res, 200, { etiquetas: await salvarEtiquetas(fone, et) });
    }
    const tipo = parametros(req).get('tipo');
    if (tipo === 'avaliacoes') return responder(res, 200, { avaliacoes: await listarAvaliacoes() });
    if (tipo === 'avise') return responder(res, 200, { avise: await listarAvise() });
    if (tipo === 'carrinhos') return responder(res, 200, { carrinhos: await listarCarrinhos() });
    return responder(res, 200, { clientes: await listarClientes() });
  } catch (e) { return falha(res, e); }
}
export default comVitrine(handler);
