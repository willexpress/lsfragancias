import { exigeAdmin, lerCorpo, responder, parametros, falha } from '../lib/comum.js';
import { listarProdutos, criarPedido, listarPedidos, atualizarPedido, lerConfig, pedidosDoCliente, linkPagamento } from '../lib/banco.js';

export const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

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
const consultas = new Map();
function podeConsultar(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const agora = Date.now(), l = (consultas.get(ip) || []).filter(t => agora - t < 3600e3);
  if (l.length >= 30) return false;
  l.push(agora); consultas.set(ip, l);
  if (consultas.size > 5000) consultas.clear();
  return true;
}
// o que o cliente vê do próprio pedido (sem anotação interna)
const publico = p => ({ codigo: p.codigo, status: p.status, criado: p.criado, total: p.total, itens: (p.itens || []).map(i => ({ m: i.m, n: i.n, k: i.k, ml: i.ml, preco: i.preco, sacola: i.sacola, cor: i.cor, decant: !!i.decant })), frete: p.resumo?.frete || 'a combinar', pagamento: p.resumo?.pagamento || '', sacolasPagas: p.resumo?.sacolasPagas || 0, precoSacola: p.resumo?.precoSacola || 0, entrega: p.cliente?.receber === 'retirada' ? 'Retirada na loja' : [p.cliente?.endereco, p.cliente?.complemento, p.cliente?.bairro, p.cliente?.cidade, p.cliente?.uf].filter(Boolean).join(', ') });
const codigo = () => 'LS' + Date.now().toString(36).slice(-5).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();

// POST público: a loja grava o pedido antes de abrir o WhatsApp.
// Preços e estoque são conferidos aqui, no servidor, com o que está no banco.
// GET e POST {acao} com senha: o painel lista e muda o status.
export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      if (!exigeAdmin(req, res)) return;
      const pr = parametros(req), st = pr.get('status'), dia = /^\d{4}-\d{2}-\d{2}$/;
      const de = pr.get('de'), ate = pr.get('ate');
      if (dia.test(de || '') && dia.test(ate || '')) return responder(res, 200, { pedidos: await listarPedidos({ de, ate }) });
      return responder(res, 200, { pedidos: await listarPedidos({ status: STATUS.includes(st) ? st : null }) });
    }
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Método não aceito.' });
    const c = await lerCorpo(req);

    // área do cliente: WhatsApp + número de um pedido dele
    if (c.acao === 'meus') {
      if (!podeConsultar(req)) return responder(res, 429, { erro: 'Muitas tentativas. Tente de novo mais tarde.' });
      const fone = String(c.fone || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
      const cod = String(c.codigo || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
      if (!/^\d{10,11}$/.test(fone) || !cod) return responder(res, 400, { erro: 'Escreva o WhatsApp com DDD e o número do pedido.' });
      const L = await pedidosDoCliente(fone, cod);
      if (!L) return responder(res, 404, { erro: 'Não achei um pedido com esse número e esse WhatsApp. Confira os dois.' });
      const cfg = await lerConfig();
      return responder(res, 200, { pedidos: L.map(publico), nome: L[0]?.cliente?.nome || '', whatsapp: cfg.whatsapp });
    }
    if (c.acao) {
      if (!exigeAdmin(req, res)) return;
      const id = Number(c.id);
      if (!Number.isInteger(id)) return responder(res, 400, { erro: 'Pedido inválido.' });
      const mud = {};
      if (c.status !== undefined) { if (!STATUS.includes(c.status)) return responder(res, 400, { erro: 'Status inválido.' }); mud.status = c.status; }
      if (c.obs !== undefined) mud.obs = txt(c.obs, 1000);
      if (c.pagamento !== undefined) {
        const l = String(c.pagamento || '').trim();
        if (l && !/^https:\/\/[^\s"'<>]{4,500}$/.test(l)) return responder(res, 400, { erro: 'O link de pagamento tem que começar com https://' });
        const p = await linkPagamento(id, l);
        return p ? responder(res, 200, { pedido: p }) : responder(res, 404, { erro: 'Pedido não encontrado.' });
      }
      const p = await atualizarPedido(id, mud);
      return p ? responder(res, 200, { pedido: p }) : responder(res, 404, { erro: 'Pedido não encontrado.' });
    }

    // ---- novo pedido vindo da loja ----
    const cl = c.cliente || {};
    const fone = String(cl.fone || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    const cliente = { nome: txt(cl.nome, 80), fone, endereco: txt(cl.endereco, 160), bairro: txt(cl.bairro, 60), cidade: txt(cl.cidade, 60), uf: UFS.includes(String(cl.uf || '').toUpperCase()) ? String(cl.uf).toUpperCase() : '', complemento: txt(cl.complemento, 80), obs: txt(cl.obs, 300), receber: cl.receber === 'retirada' ? 'retirada' : 'entrega' };
    if (cliente.nome.length < 2) return responder(res, 400, { erro: 'Escreva seu nome.' });
    if (!/^\d{10,11}$/.test(fone)) return responder(res, 400, { erro: 'Escreva um WhatsApp com DDD, só números.' });
    // retirada na loja: não precisa de endereço
    if (cliente.receber === 'retirada') { cliente.endereco = ''; cliente.bairro = ''; cliente.complemento = ''; }
    else {
      if (cliente.endereco.length < 4) return responder(res, 400, { erro: 'Escreva o endereço de entrega.' });
      if (cliente.cidade.length < 2) return responder(res, 400, { erro: 'Escreva a cidade.' });
      if (!cliente.uf) return responder(res, 400, { erro: 'Escolha o estado.' });
    }
    const pedidos = Array.isArray(c.itens) ? c.itens.slice(0, 40) : [];
    if (!pedidos.length) return responder(res, 400, { erro: 'A sacola está vazia.' });
    if (!podeCriar(req)) return responder(res, 429, { erro: 'Muitos pedidos seguidos. Tente de novo mais tarde ou fale no WhatsApp.' });

    const P = Object.fromEntries((await listarProdutos()).map(p => [p.k, p]));
    const itens = [], faltam = [];
    const cfg = await lerConfig();
    for (const it of pedidos) {
      if (it.decant) {
        // decant: 5 ou 10 ml, preço do perfume ou o padrão das Configurações; vai à parte da sacola de presente
        const p = P[String(it.k)], ml = Number(it.ml), j = [5, 10].indexOf(ml);
        const preco = p && j >= 0 ? (Number(p.dc?.[j]) || Number(j ? cfg.decant10 : cfg.decant5) || 0) : 0;
        if (!p || j < 0 || cfg.decantOn === false || p.dcOff || !preco) { faltam.push(p ? `${p.n} decant ${ml} ml` : String(it.k)); continue; }
        itens.push({ k: p.k, m: p.m, n: p.n, ml, preco, decant: true, sacola: null, cor: null });
        continue;
      }
      const p = P[String(it.k)], ml = Number(it.ml), i = p ? p.mls.indexOf(ml) : -1;
      if (!p || i < 0) { faltam.push(String(it.k)); continue; }
      if (p.esg === 1 || (Array.isArray(p.esg) && p.esg.includes(ml))) { faltam.push(`${p.n} ${ml} ml`); continue; }
      itens.push({ k: p.k, m: p.m, n: p.n, ml, preco: p.p[i], sacola: Number.isInteger(it.sacola) ? it.sacola : null, cor: txt(it.cor, 20) || null });
    }
    if (faltam.length) return responder(res, 409, { erro: 'Alguns itens não estão mais disponíveis: ' + faltam.join(', ') + '. Atualize a página e confira a sacola.' });
    const perfumes = Math.round(itens.reduce((s, x) => s + x.preco, 0) * 100) / 100;
    // sacola: grátis com 3 perfumes; sacola incompleta só entra se o cliente pediu (cor marcada), pelo preço do painel
    const grupos = {};
    itens.filter(x => !x.decant).forEach(x => { const g = x.sacola ?? -1; (grupos[g] = grupos[g] || []).push(x); });
    const precoSacola = Number(cfg.sacolaPreco ?? 12) || 0;
    const sacolasPagas = Object.values(grupos).filter(g => g.length < 3 && g.some(x => x.cor)).length;
    const total = Math.round((perfumes + sacolasPagas * precoSacola) * 100) / 100;
    const resumo = { frete: cliente.receber === 'retirada' ? 'retirada' : cfg.freteGratis && perfumes >= cfg.freteGratis ? 'grátis' : 'a combinar', receber: cliente.receber, sacolas: Number(c.sacolas) || 0, sacolasPagas, precoSacola: sacolasPagas ? precoSacola : 0, perfumes };
    const p = await criarPedido({ codigo: codigo(), cliente, itens, resumo, total });
    return responder(res, 200, { pedido: { codigo: p.codigo, total: p.total, itens, resumo }, whatsapp: cfg.whatsapp, fone });
  } catch (e) { return falha(res, e); }
}
