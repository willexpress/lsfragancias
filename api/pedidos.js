import { exigeAdmin, lerCorpo, responder, parametros, falha, dataUrlParaBuffer } from '../lib/comum.js';
import { avisar, checaAbandonados, reais } from '../lib/avisos.js';
import { vitrine, comVitrine } from '../lib/estatico.js';
import { listarProdutos, criarPedido, listarPedidos, atualizarPedido, lerConfig, pedidosDoCliente, linkPagamento, criarAvaliacao, avaliacoesAprovadas, criarAvise, salvarCarrinho, carrinhoConvertido, contarPedidosFone } from '../lib/banco.js';
import { guardarImagem } from '../lib/imagens.js';
import { enviarZap, zapLigado, msgPedidoCliente, msgPedidoLoja, msgStatus, siteDe } from '../lib/zap.js';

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
const publico = p => ({ codigo: p.codigo, status: p.status, criado: p.criado, total: p.total, itens: (p.itens || []).map(i => ({ m: i.m, n: i.n, k: i.k, ml: i.ml, preco: i.preco, sacola: i.sacola, cor: i.cor, decant: !!i.decant, bump: !!i.bump })), frete: p.resumo?.frete || 'a combinar', pagamento: p.resumo?.pagamento || '', sacolasPagas: p.resumo?.sacolasPagas || 0, precoSacola: p.resumo?.precoSacola || 0, entrega: p.cliente?.receber === 'retirada' ? 'Retirada na loja' : [p.cliente?.endereco, p.cliente?.complemento, p.cliente?.bairro, p.cliente?.cidade, p.cliente?.uf].filter(Boolean).join(', ') });
// limite por IP para as ações públicas (avaliar, avise-me, cesta, cupom)
const usos = new Map();
function pode(req, tipo, max) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim(), ch = tipo + ip;
  const agora = Date.now(), l = (usos.get(ch) || []).filter(t => agora - t < 3600e3);
  if (l.length >= max) return false;
  l.push(agora); usos.set(ch, l);
  if (usos.size > 8000) usos.clear();
  return true;
}
const foneOk = v => { const f = String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return /^\d{10,11}$/.test(f) ? f : ''; };
// cupom: confere no servidor (ativo, valor mínimo, só primeira compra)
async function confereCupom(cfg, cod, fone, base) {
  const c = (cfg.cupons || []).find(x => x.ativo && x.codigo === String(cod || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
  if (!c) return { erro: 'Cupom não encontrado ou expirado.' };
  if (c.minimo && base < c.minimo) return { erro: `Esse cupom vale para compras a partir de R$ ${c.minimo.toFixed(2).replace('.', ',')}.` };
  if (c.primeira) { if (!fone) return { erro: 'Escreva seu WhatsApp para usar o cupom de primeira compra.' }; if (await contarPedidosFone(fone)) return { erro: 'Esse cupom é só para a primeira compra.' }; }
  const d = Math.round(Math.min(base, c.tipo === 'R$' ? c.valor : base * c.valor / 100) * 100) / 100;
  return { cupom: c.codigo, desconto: d, texto: c.tipo === 'R$' ? `R$ ${c.valor.toFixed(2).replace('.', ',')} de desconto` : `${c.valor}% de desconto` };
}
// kits: desconto nos itens marcados com o kit, quando o kit está completo
function descontoKits(cfg, itens) {
  let d = 0; const usados = [];
  for (const kit of (cfg.kits || []).filter(x => x.ativo !== false && x.desc > 0)) {
    const doKit = itens.filter(x => x.kit === kit.id && !x.decant);
    const sets = Math.min(...kit.itens.map(y => doKit.filter(x => x.k === y.k && x.ml === y.ml).length));
    if (!sets || !Number.isFinite(sets)) continue;
    const soma = kit.itens.reduce((s, y) => s + (doKit.find(x => x.k === y.k && x.ml === y.ml)?.preco || 0), 0);
    const v = Math.round(soma * sets * kit.desc) / 100; d += v; usados.push({ id: kit.id, nome: kit.nome, desc: kit.desc, valor: v, vezes: sets });
  }
  return { valor: Math.round(d * 100) / 100, kits: usados };
}

const codigo = () => 'LS' + Date.now().toString(36).slice(-5).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();

// POST público: a loja grava o pedido antes de abrir o WhatsApp.
// Preços e estoque são conferidos aqui, no servidor, com o que está no banco.
// GET e POST {acao} com senha: o painel lista e muda o status.
async function handler(req, res) {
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
    // avaliações aprovadas (público)
    if (c.acao === 'avaliacoes') { res.statusCode = 200; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); return res.end(await vitrine('avaliacoes')); }
    // conferir cupom antes de fechar
    if (c.acao === 'cupom') {
      if (!pode(req, 'cp', 40)) return responder(res, 429, { erro: 'Muitas tentativas. Tente mais tarde.' });
      const r = await confereCupom(await lerConfig(), c.codigo, foneOk(c.fone), Math.max(0, Number(c.subtotal) || 0));
      return responder(res, r.erro ? 400 : 200, r);
    }
    // avaliação nova: fica pendente até você aprovar no painel
    if (c.acao === 'avaliar') {
      if (!pode(req, 'av', 6)) return responder(res, 429, { erro: 'Muitas avaliações seguidas. Tente mais tarde.' });
      const nome = txt(c.nome, 60), texto = String(c.texto ?? '').replace(/[<>]/g, '').trim().slice(0, 800), nota = Math.round(Number(c.nota));
      if (nome.length < 2 || texto.length < 3 || !(nota >= 1 && nota <= 5)) return responder(res, 400, { erro: 'Escreva seu nome, a nota e o que achou.' });
      const fone = foneOk(c.fone), cod = String(c.codigo || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
      const compra = !!(fone && cod && await pedidosDoCliente(fone, cod));
      let foto = '';
      if (c.foto) {
        const { tipo, buf } = dataUrlParaBuffer(String(c.foto));
        if (!/^image\/(jpeg|png|webp)$/.test(tipo) || buf.length > 2.5e6) return responder(res, 400, { erro: 'A foto precisa ser JPG, PNG ou WEBP de até 2,5 MB.' });
        foto = await guardarImagem(`avaliacoes/${Date.now().toString(36)}.${tipo.split('/')[1].replace('jpeg', 'jpg')}`, buf, tipo);
      }
      await criarAvaliacao({ nome, nota, texto, foto, fone, codigo: compra ? cod : '', compra });
      await avisar({ titulo: 'Avaliação nova para aprovar', texto: `${nome} deu ${nota} ${nota == 1 ? 'estrela' : 'estrelas'}: ${texto.slice(0, 90)}`, url: '/admin/#avaliacoes' });
      return responder(res, 200, { ok: true, compra });
    }
    // avise-me quando chegar
    if (c.acao === 'avise') {
      if (!pode(req, 'ap', 15)) return responder(res, 429, { erro: 'Muitos pedidos seguidos. Tente mais tarde.' });
      const fone = foneOk(c.fone), k = String(c.k || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 80);
      if (!fone || !k) return responder(res, 400, { erro: 'Escreva seu WhatsApp com DDD.' });
      const r = await criarAvise({ k, ml: Math.round(Number(c.ml) || 0), nome: txt(c.nome, 60), fone });
      if (!r.repetido) await avisar({ titulo: 'Avise-me', texto: `${txt(c.nome, 60) || 'Um cliente'} quer saber quando chegar: ${k.replace(/-/g, ' ')}`, url: '/admin/#avise' });
      return responder(res, 200, { ok: true, repetido: !!r.repetido });
    }
    // cesta em andamento: o cliente escreveu o WhatsApp no checkout e ainda não fechou
    if (c.acao === 'carrinho') {
      if (!pode(req, 'cr', 30)) return responder(res, 200, { ok: true });
      const fone = foneOk(c.fone);
      if (!fone) return responder(res, 400, { erro: 'WhatsApp inválido.' });
      const itens = (Array.isArray(c.itens) ? c.itens : []).slice(0, 40).map(x => ({ k: String(x?.k || '').slice(0, 80), n: txt(x?.n, 80), ml: Math.round(Number(x?.ml) || 0), v: txt(x?.v, 30) })).filter(x => x.k);
      if (!itens.length) return responder(res, 200, { ok: true });
      await salvarCarrinho({ fone, nome: txt(c.nome, 60), itens, total: Math.max(0, Math.round((Number(c.total) || 0) * 100) / 100) });
      await checaAbandonados(); // aproveita para avisar das cestas de outros clientes paradas há mais de 30 min
      return responder(res, 200, { ok: true });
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
      if (!p) return responder(res, 404, { erro: 'Pedido não encontrado.' });
      // mudou o status: manda sozinho a mensagem do status pelo WhatsApp (se estiver ligado no painel)
      let zap = null;
      if (mud.status && c.antes !== mud.status) {
        const cfg = await lerConfig(), tx = msgStatus(p, mud.status, siteDe(req));
        if (tx && zapLigado(cfg) && cfg.zap.status !== false) zap = await enviarZap(cfg, p.cliente?.fone, tx);
      }
      return responder(res, 200, { pedido: p, zap });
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
      if (it.bump) {
        // order bump: só vale a oferta ativa do painel, para o mesmo produto e tamanho; nunca mais caro que o preço normal
        const bp = (Array.isArray(cfg.bumps) ? cfg.bumps : []).find(b => b.ativo !== false && b.id === String(it.bump));
        if (!bp || bp.k !== p.k || Number(bp.ml) !== ml || p.esg === 1 || (Array.isArray(p.esg) && p.esg.includes(ml))) { faltam.push(`${p.n} (oferta)`); continue; }
        itens.push({ k: p.k, m: p.m, n: p.n, ml, preco: Math.min(Number(bp.preco) || p.p[i], p.p[i]), sacola: null, cor: null, bump: bp.id });
        continue;
      }
      if (p.esg === 1 || (Array.isArray(p.esg) && p.esg.includes(ml))) { faltam.push(`${p.n} ${ml} ml`); continue; }
      itens.push({ k: p.k, m: p.m, n: p.n, ml, preco: p.p[i], sacola: Number.isInteger(it.sacola) ? it.sacola : null, cor: txt(it.cor, 20) || null, ...(it.kit ? { kit: String(it.kit).replace(/[^a-z0-9-]/g, '').slice(0, 30) } : {}) });
    }
    if (faltam.length) return responder(res, 409, { erro: 'Alguns itens não estão mais disponíveis: ' + faltam.join(', ') + '. Atualize a página e confira a sacola.' });
    const perfumes = Math.round(itens.reduce((s, x) => s + x.preco, 0) * 100) / 100;
    // sacola: grátis com 3 perfumes; sacola incompleta só entra se o cliente pediu (cor marcada), pelo preço do painel
    const grupos = {};
    itens.filter(x => !x.decant && !x.bump).forEach(x => { const g = x.sacola ?? -1; (grupos[g] = grupos[g] || []).push(x); });
    const precoSacola = Number(cfg.sacolaPreco ?? 12) || 0;
    // sacola grátis com 3 perfumes OU quando o pedido passa do valor do painel (padrão R$ 599)
    const sgv = Number(cfg.sacolaGratisValor ?? 599) || 0, ganhouV = sgv > 0 && perfumes >= sgv;
    const sacolasPagas = ganhouV ? 0 : Object.values(grupos).filter(g => g.length < 3 && g.some(x => x.cor)).length;
    const dk = descontoKits(cfg, itens);
    let cup = null;
    if (c.cupom) { cup = await confereCupom(cfg, c.cupom, fone, perfumes - dk.valor); if (cup.erro) return responder(res, 400, { erro: cup.erro }); }
    // frete pela região escolhida (tabela do painel); grátis acima do valor; retirada sem frete
    const regs = Array.isArray(cfg.fretes) ? cfg.fretes : [], ri = Number.isInteger(cl.regiao) ? cl.regiao : -1, reg = cliente.receber === 'entrega' && ri >= 0 ? regs[ri] : null;
    const gratis = cfg.freteGratis && perfumes >= cfg.freteGratis;
    const freteValor = cliente.receber === 'retirada' || gratis || !reg ? 0 : Number(reg.valor) || 0;
    if (reg) cliente.regiao = reg.nome;
    const total = Math.max(0, Math.round((perfumes - dk.valor - (cup?.desconto || 0) + sacolasPagas * precoSacola + freteValor) * 100) / 100);
    const resumo = { frete: cliente.receber === 'retirada' ? 'retirada' : gratis ? 'grátis' : reg ? 'tabela' : 'a combinar', freteValor, regiao: reg?.nome || '', descontoKits: dk.valor, kits: dk.kits, cupom: cup?.cupom || '', descontoCupom: cup?.desconto || 0, receber: cliente.receber, sacolas: Number(c.sacolas) || 0, sacolasPagas, precoSacola: sacolasPagas ? precoSacola : 0, perfumes };
    const p = await criarPedido({ codigo: codigo(), cliente, itens, resumo, total });
    carrinhoConvertido(fone).catch(() => {});
    await avisar({ titulo: 'Pedido novo ' + p.codigo, texto: `${cliente.nome || 'Cliente'} · ${itens.length} ${itens.length == 1 ? 'item' : 'itens'} · ${reais(p.total)}`, url: '/admin/#pedidos', tag: 'pedido-' + p.codigo });
    // WhatsApp automático: resumo para o cliente e aviso para a loja (não trava o pedido se falhar)
    let zap = null;
    if (zapLigado(cfg) && cfg.zap.pedido !== false) {
      const site = siteDe(req), pp = { ...p, codigo: p.codigo, cliente, itens, resumo, total: p.total };
      const [a] = await Promise.all([enviarZap(cfg, fone, msgPedidoCliente(pp, site)), cfg.zap.aviso ? enviarZap(cfg, cfg.zap.aviso, msgPedidoLoja(pp, site)) : null]);
      zap = !!a?.ok;
    }
    return responder(res, 200, { pedido: { codigo: p.codigo, total: p.total, itens, resumo }, whatsapp: cfg.whatsapp, fone, zap });
  } catch (e) { return falha(res, e); }
}
export default comVitrine(handler);
