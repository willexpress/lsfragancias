// Envio automático de WhatsApp pelo sistema de atendimento do lojista (Lovable / Supabase).
// A chave fica só na Vercel (ENVIO_API_KEY). O endereço pode ser trocado por ENVIO_URL.
// Nunca derruba o pedido: se o envio falhar, só devolve { ok: false }.
import { reais } from './avisos.js';

const URL_PADRAO = 'https://lxoclgcjjtjzitghurez.supabase.co/functions/v1/enviar-mensagem';
export const LOJA = "LS Fragâncias";

const so = v => String(v || '').replace(/\D/g, '');
const intl = v => { const n = so(v).replace(/^0+/, ''); if (n.length === 10 || n.length === 11) return '55' + n; return n.length >= 12 ? n : ''; };
const nomeCurto = n => String(n || '').trim().split(/\s+/)[0] || '';
const foneBonito = v => { const n = so(v).replace(/^55(?=\d{10,11}$)/, ''); return n.length >= 10 ? `(${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}` : n; };

export const zapLigado = cfg => !!(cfg && cfg.zap && cfg.zap.ativo && intl(cfg.zap.origem) && process.env.ENVIO_API_KEY);

export async function enviarZap(cfg, para, texto) {
  try {
    if (!zapLigado(cfg)) return { ok: false, erro: 'Envio automático desligado ou sem chave na Vercel.' };
    const to = intl(para);
    if (!to) return { ok: false, erro: 'Número do cliente inválido.' };
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetch(process.env.ENVIO_URL || URL_PADRAO, {
        method: 'POST', signal: ac.signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.ENVIO_API_KEY },
        body: JSON.stringify({ numero_origem: intl(cfg.zap.origem), para: to, texto: String(texto).slice(0, 4000) }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) return { ok: true, id: j.id || '' };
      return { ok: false, erro: j.erro || (r.status === 401 ? 'Chave recusada pelo sistema de atendimento.' : r.status === 429 ? 'Limite de envios por minuto atingido.' : 'Erro ' + r.status) };
    } finally { clearTimeout(t); }
  } catch (e) { return { ok: false, erro: e?.name === 'AbortError' ? 'O sistema de atendimento demorou para responder.' : String(e?.message || e) }; }
}

// nome de cada item como aparece na mensagem
function nomeItem(x) {
  const v = x.v && x.v !== 'Único' ? x.v : '';
  if (x.decant) return `${x.n}, decant ${x.ml} ml`;
  if (v) return `${x.n}, ${v}`;
  return x.ml > 1 ? `${x.n} ${x.ml} ml` : x.n;
}
function linhas(L) {
  const g = new Map();
  for (const x of L) { const n = nomeItem(x), o = g.get(n) || { q: 0, v: 0 }; o.q++; o.v += Number(x.preco) || 0; g.set(n, o); }
  return [...g].map(([n, o]) => `• ${o.q}x ${n}\n   ${reais(o.v)}`).join('\n');
}
function freteTxt(r) {
  return r.receber === 'retirada' ? 'Retirada na loja: sem frete' : r.frete === 'grátis' ? 'Frete: grátis' : r.frete === 'tabela' ? `Frete (${r.regiao}): ${reais(r.freteValor)}` : 'Frete: a combinar';
}
function endereco(c) {
  return [[c.endereco, c.complemento].filter(Boolean).join(', '), [c.bairro, c.cidade ? c.cidade + (c.uf ? ' - ' + c.uf : '') : ''].filter(Boolean).join(', ')].filter(Boolean).join('\n');
}

// resumo do pedido (para o cliente e para o aviso da loja)
export function resumoPedido(p) {
  const IT = p.itens || [], r = p.resumo || {}, c = p.cliente || {}, o = [];
  const dec = IT.filter(x => x.decant), sac = IT.filter(x => !x.decant && x.cor), av = IT.filter(x => !x.decant && !x.cor);
  const ix = [...new Set(sac.map(x => x.sacola ?? 0))].sort((a, b) => a - b);
  ix.forEach((s, n) => { const L = sac.filter(x => (x.sacola ?? 0) === s); o.push(`🎁 *Sacola ${n + 1} (${L[0].cor})*\n${linhas(L)}`); });
  if (av.length) o.push(`🛍️ *${ix.length ? 'Sem sacola' : 'Produtos'}*\n${linhas(av)}`);
  if (dec.length) o.push(`🧪 *Decants*\n${linhas(dec)}`);
  const sub = IT.reduce((a, x) => a + (Number(x.preco) || 0), 0), sp = (r.sacolasPagas || 0) * (r.precoSacola || 0);
  o.push(`💰 *Valores*\nProdutos: ${reais(sub)}${sp ? `\nSacola de presente${r.sacolasPagas > 1 ? ' ×' + r.sacolasPagas : ''}: ${reais(sp)}` : ''}\n${freteTxt(r)}${r.descontoKits ? `\nDesconto do kit: − ${reais(r.descontoKits)}` : ''}${r.descontoCupom ? `\nCupom ${r.cupom}: − ${reais(r.descontoCupom)}` : ''}\n*TOTAL: ${reais(p.total)}*`);
  o.push(`👤 *Cliente*\n${c.nome || ''}${c.fone ? '\n' + foneBonito(c.fone) : ''}`);
  o.push(r.receber === 'retirada' || c.receber === 'retirada' ? '📍 *Retirada na loja*' : `📍 *Entrega*\n${endereco(c)}`);
  if (c.obs) o.push(`📝 *Observação*\n${c.obs}`);
  return o.join('\n\n');
}

export function msgPedidoCliente(p, site) {
  return `Oi, ${nomeCurto(p.cliente?.nome)}! 🛍️\n\nRecebemos seu *pedido nº ${p.codigo}* na ${LOJA}. Confira:\n\n${resumoPedido(p)}\n\nJá já confirmamos com você por aqui. Você também pode pagar e acompanhar em ${site}/#conta/${p.codigo}`;
}
export function msgPedidoLoja(p, site) {
  return `🔔 *PEDIDO NOVO Nº ${p.codigo}*\n\n${resumoPedido(p)}\n\nAbrir no painel: ${site}/admin/#pedidos`;
}

// mensagem de cada status (null = esse status não manda nada)
export function msgStatus(p, status, site) {
  const c = p.cliente || {}, pn = nomeCurto(c.nome), ret = (p.resumo?.receber || c.receber) === 'retirada', end = endereco(c);
  if (status === 'enviado') return ret
    ? `Oi, ${pn}! 🛍️\n\nSeu pedido *nº ${p.codigo}* da ${LOJA} está *pronto para retirada*.\n\n💰 Total: ${reais(p.total)}\n\nQualquer dúvida é só chamar aqui. 😊`
    : `Oi, ${pn}! 🚚\n\nSeu pedido *nº ${p.codigo}* da ${LOJA} *saiu para entrega* e já está a caminho.\n\n💰 Total: ${reais(p.total)}${end ? `\n📍 Entrega:\n${end}` : ''}\n\nPor favor, deixe alguém para receber. Qualquer dúvida é só chamar aqui. 😊`;
  if (status === 'entregue') return `Oi, ${pn}! ✅\n\nSeu pedido *nº ${p.codigo}* da ${LOJA} foi *${ret ? 'retirado' : 'entregue'}*. Muito obrigada pela compra! 💛\n\n⭐ Se puder, conta pra gente o que achou:\n${site}/#avaliar/${p.codigo}`;
  return null;
}

export const siteDe = req => 'https://' + String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
