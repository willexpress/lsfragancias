import { exigeAdmin, lerCorpo, responder, parametros, falha } from '../lib/comum.js';
import { listarProdutos, criarPedido, listarPedidos, atualizarPedido, lerConfig } from '../lib/banco.js';

export const STATUS = ['novo', 'confirmado', 'pago', 'enviado', 'entregue', 'cancelado'];
const txt = (v, max) => String(v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

// limite simples por IP (por instância): evita alguém encher o banco de pedidos falsos
const ips = new Map();
function podeCriar(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const agora = Date.now(), l = (ips.get(ip) || []).filter(t => agora - t < 3600e3);
  if (l.length >= 8) return false;
  l.push(agora); ips.set(ip, l);
  if (ips.size > 5000) ips.clear();
  return true;
}
const codigo = () => 'LS' + Date.now().toString(36).slice(-5).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();

// POST público: a loja grava o pedido antes de abrir o WhatsApp.
// Preços e estoque são conferidos aqui, no servidor, com o que está no banco.
// GET e POST {acao} com senha: o painel lista e muda o status.
export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      if (!exigeAdmin(req, res)) return;
      const st = parametros(req).get('status');
      return responder(res, 200, { pedidos: await listarPedidos({ status: STATUS.includes(st) ? st : null }) });
    }
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Método não aceito.' });
    const c = await lerCorpo(req);

    if (c.acao) {
      if (!exigeAdmin(req, res)) return;
      const id = Number(c.id);
      if (!Number.isInteger(id)) return responder(res, 400, { erro: 'Pedido inválido.' });
      const mud = {};
      if (c.status !== undefined) { if (!STATUS.includes(c.status)) return responder(res, 400, { erro: 'Status inválido.' }); mud.status = c.status; }
      if (c.obs !== undefined) mud.obs = txt(c.obs, 1000);
      const p = await atualizarPedido(id, mud);
      return p ? responder(res, 200, { pedido: p }) : responder(res, 404, { erro: 'Pedido não encontrado.' });
    }

    // ---- novo pedido vindo da loja ----
    const cl = c.cliente || {};
    const fone = String(cl.fone || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    const cliente = { nome: txt(cl.nome, 80), fone, endereco: txt(cl.endereco, 160), bairro: txt(cl.bairro, 60), cidade: txt(cl.cidade, 60), complemento: txt(cl.complemento, 80), obs: txt(cl.obs, 300) };
    if (cliente.nome.length < 2) return responder(res, 400, { erro: 'Escreva seu nome.' });
    if (!/^\d{10,11}$/.test(fone)) return responder(res, 400, { erro: 'Escreva um WhatsApp com DDD, só números.' });
    if (cliente.endereco.length < 4) return responder(res, 400, { erro: 'Escreva o endereço de entrega.' });
    const pedidos = Array.isArray(c.itens) ? c.itens.slice(0, 40) : [];
    if (!pedidos.length) return responder(res, 400, { erro: 'A sacola está vazia.' });
    if (!podeCriar(req)) return responder(res, 429, { erro: 'Muitos pedidos seguidos. Tente de novo mais tarde ou fale no WhatsApp.' });

    const P = Object.fromEntries((await listarProdutos()).map(p => [p.k, p]));
    const itens = [], faltam = [];
    for (const it of pedidos) {
      const p = P[String(it.k)], ml = Number(it.ml), i = p ? p.mls.indexOf(ml) : -1;
      if (!p || i < 0) { faltam.push(String(it.k)); continue; }
      if (p.esg === 1 || (Array.isArray(p.esg) && p.esg.includes(ml))) { faltam.push(`${p.n} ${ml} ml`); continue; }
      itens.push({ k: p.k, m: p.m, n: p.n, ml, preco: p.p[i], sacola: Number.isInteger(it.sacola) ? it.sacola : null, cor: txt(it.cor, 20) || null });
    }
    if (faltam.length) return responder(res, 409, { erro: 'Alguns itens não estão mais disponíveis: ' + faltam.join(', ') + '. Atualize a página e confira a sacola.' });
    const total = Math.round(itens.reduce((s, x) => s + x.preco, 0) * 100) / 100;
    const cfg = await lerConfig();
    const resumo = { frete: cfg.freteGratis && total >= cfg.freteGratis ? 'grátis' : 'a combinar', sacolas: Number(c.sacolas) || 0 };
    const p = await criarPedido({ codigo: codigo(), cliente, itens, resumo, total });
    return responder(res, 200, { pedido: { codigo: p.codigo, total: p.total, itens, resumo }, whatsapp: cfg.whatsapp });
  } catch (e) { return falha(res, e); }
}
