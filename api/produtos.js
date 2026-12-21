import { autorizado, exigeAdmin, lerCorpo, responder, parametros, falha } from '../lib/comum.js';
import { listarProdutos, salvarProduto, excluirProduto, ativarProduto, ordenarProdutos } from '../lib/banco.js';
import { limparProduto } from '../lib/produto.js';
import { maisVendidos } from '../lib/vitrine.js';

// GET  /api/produtos           -> produtos ativos (loja, público)
// GET  /api/produtos?todos=1   -> todos, inclusive ocultos (painel, com senha)
// POST /api/produtos           -> salvar / ocultar / excluir / ordenar (painel, com senha)
export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const todos = parametros(req).get('todos') === '1';
      if (todos && !exigeAdmin(req, res)) return;
      const lista = await listarProdutos({ todos });
      if (!todos) res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=10');
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      // loja: junta quantas unidades cada produto vendeu (90 dias), para a vitrine dos mais vendidos
      const mv = todos ? null : await maisVendidos();
      return res.end(JSON.stringify({ produtos: todos ? lista : lista.map(({ ativo, ordem, atualizado, custo, ...p }) => (mv && mv.get(p.k) ? { ...p, mv: mv.get(p.k) } : p)) }));
    }
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Método não aceito.' });
    if (!exigeAdmin(req, res)) return;
    const c = await lerCorpo(req);
    if (c.acao === 'salvar') {
      const { k, dados } = limparProduto(c.produto);
      const p = await salvarProduto(k, dados, { novo: !!c.novo, antigo: c.antigo || null, ativo: typeof c.produto?.ativo === 'boolean' ? c.produto.ativo : undefined });
      return responder(res, 200, { produto: p });
    }
    if (c.acao === 'ativo') { await ativarProduto(String(c.k), !!c.ativo); return responder(res, 200, { ok: true }); }
    if (c.acao === 'excluir') { await excluirProduto(String(c.k)); return responder(res, 200, { ok: true }); }
    if (c.acao === 'categoria') {
      const mudas = (Array.isArray(c.mudas) ? c.mudas : []).slice(0, 2000), todos = new Map((await listarProdutos({ todos: true })).map(p => [p.k, p]));
      let n = 0;
      for (const m of mudas) {
        const p = todos.get(String(m?.k || '')); if (!p) continue;
        const { k: _k, ativo, ordem, atualizado, ...atual } = p;
        const { k, dados } = limparProduto({ ...atual, k: p.k, g: String(m.g || ''), gn: String(m.gn || '') });
        await salvarProduto(k, dados); n++;
      }
      return responder(res, 200, { ok: true, n });
    }
    if (c.acao === 'ordem') { await ordenarProdutos((c.ks || []).map(String).slice(0, 2000)); return responder(res, 200, { ok: true }); }
    return responder(res, 400, { erro: 'Ação desconhecida.' });
  } catch (e) { return falha(res, e); }
}
