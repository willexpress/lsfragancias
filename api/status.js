import { exigeAdmin, responder, CFG } from '../lib/comum.js';
import { temBanco, contarProdutos, resumoPedidos } from '../lib/banco.js';
import { temImagens } from '../lib/imagens.js';

// O painel usa para mostrar o que já está ligado. Nunca devolve chaves.
export default async function handler(req, res) {
  if (!exigeAdmin(req, res)) return;
  const s = { banco: temBanco(), imagens: temImagens(), openai: !!process.env.OPENAI_API_KEY || CFG.mock, produtos: null, pedidos: null, erroBanco: null };
  if (s.banco) {
    try { s.produtos = await contarProdutos(); s.pedidos = await resumoPedidos(); }
    catch (e) { s.erroBanco = e.message; }
  }
  return responder(res, 200, s);
}
