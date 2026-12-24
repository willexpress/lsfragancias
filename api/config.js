import { exigeAdmin, autorizado, lerCorpo, responder, falha } from '../lib/comum.js';
import { lerConfig, salvarConfig } from '../lib/banco.js';
import { vitrine, comVitrine } from '../lib/estatico.js';
import { enviarZap, zapLigado, LOJA } from '../lib/zap.js';

// GET público (a loja lê WhatsApp, frete e textos do topo); POST só com senha
async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      if (autorizado(req)) return responder(res, 200, { config: await lerConfig() });
      // loja: lê a cópia pronta do Blob (não acorda o banco)
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=86400');
      return res.end(await vitrine('config'));
    }
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Método não aceito.' });
    if (!exigeAdmin(req, res)) return;
    const corpo = await lerCorpo(req);
    // teste do WhatsApp automático: manda uma mensagem para o número de avisos (ou para o próprio número da loja)
    if (corpo.zapTeste) {
      const cfg = await lerConfig();
      if (!process.env.ENVIO_API_KEY) return responder(res, 400, { erro: 'Falta colocar a chave ENVIO_API_KEY nas variáveis da Vercel (e fazer Redeploy).' });
      if (!zapLigado(cfg)) return responder(res, 400, { erro: 'Ligue o envio automático e salve o número de origem antes de testar.' });
      const r = await enviarZap(cfg, cfg.zap.aviso || cfg.zap.origem, `✅ Teste do envio automático da ${LOJA}. Se chegou, está tudo certo!`);
      return r.ok ? responder(res, 200, { ok: true }) : responder(res, 400, { erro: 'Não foi: ' + r.erro });
    }
    const c = corpo.config || {};
    const limpo = {};
    if ('whatsapp' in c) limpo.whatsapp = String(c.whatsapp || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11);
    if ('freteGratis' in c) limpo.freteGratis = Math.max(0, Math.round(Number(c.freteGratis) || 0));
    if ('topo' in c) limpo.topo = (Array.isArray(c.topo) ? c.topo : []).map(t => String(t).replace(/[<>]/g, '').trim().slice(0, 90)).filter(Boolean).slice(0, 6);
    if ('banners' in c) {
      const url = v => { const s = String(v || '').trim(); return /^(https:\/\/|\/)[^\s"'<>]+$/.test(s) ? s.slice(0, 600) : ''; };
      const t = (v, n) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, n);
      const link = v => { const s = String(v || '').trim(); return /^(#[\w\/-]*|\/[^\s"'<>]*|https:\/\/[^\s"'<>]+)$/.test(s) ? s.slice(0, 300) : '#perfumes'; };
      limpo.banners = (Array.isArray(c.banners) ? c.banners : []).slice(0, 8).map(b => ({
        d: url(b?.d), m: url(b?.m) || url(b?.d), ey: t(b?.ey, 40), t: t(b?.t, 90), sub: t(b?.sub, 180), bt: t(b?.bt, 30), href: link(b?.href),
        lado: ['esq', 'dir', 'centro'].includes(b?.lado) ? b.lado : 'esq', posM: ['topo', 'meio', 'base'].includes(b?.posM) ? b.posM : 'base', alM: ['esq', 'dir', 'centro'].includes(b?.alM) ? b.alM : 'esq',
        tam: Math.min(160, Math.max(60, Math.round(Number(b?.tam) || 100))), tamM: Math.min(160, Math.max(60, Math.round(Number(b?.tamM) || 100))),
        oy: Math.min(45, Math.max(-45, Math.round(Number(b?.oy) || 0))), oyM: Math.min(45, Math.max(-45, Math.round(Number(b?.oyM) || 0))), tom: b?.tom === 'escuro' ? 'escuro' : 'claro', ativo: b?.ativo !== false,
      })).filter(b => b.d);
    }
    for (const ch of ['logoClaro', 'logoEscuro', 'fotoLoja']) if (ch in c) { const s = String(c[ch] || '').trim(); limpo[ch] = /^(https:\/\/|\/)[^\s"'<>]+$/.test(s) ? s.slice(0, 600) : ''; }
    if ('decantOn' in c) limpo.decantOn = !!c.decantOn;
    for (const ch of ['decant5', 'decant10']) if (ch in c) limpo[ch] = Math.max(0, Math.round((Number(c[ch]) || 0) * 100) / 100);
    if ('sacolaGratisValor' in c) limpo.sacolaGratisValor = Math.max(0, Math.round((Number(c.sacolaGratisValor) || 0) * 100) / 100);
    if ('sacolaVira' in c) limpo.sacolaVira = Number(c.sacolaVira) === 2 ? 2 : 3;
    if ('sacolaPreco' in c) limpo.sacolaPreco = Math.max(0, Math.round((Number(c.sacolaPreco) || 0) * 100) / 100);
    const urlOk = v => { const s = String(v || '').trim(); return /^(https:\/\/|\/)[^\s"'<>]+$/.test(s) ? s.slice(0, 600) : ''; };
    const slugOk = v => String(v || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
    if ('videosHome' in c) limpo.videosHome = (Array.isArray(c.videosHome) ? c.videosHome : []).slice(0, 30).map(x => ({ k: slugOk(x?.k), v: urlOk(x?.v), t: String(x?.t || '').replace(/[<>]/g, '').trim().slice(0, 40) })).filter(x => x.k && x.v);
    if ('videosHomeOn' in c) limpo.videosHomeOn = [...new Set((Array.isArray(c.videosHomeOn) ? c.videosHomeOn : []).map(slugOk).filter(Boolean))].slice(0, 40);
    if ('videosHomeOff' in c) limpo.videosHomeOff = [...new Set((Array.isArray(c.videosHomeOff) ? c.videosHomeOff : []).map(slugOk).filter(Boolean))].slice(0, 400);
    if ('pixDesc' in c) limpo.pixDesc = Math.max(0, Math.min(30, Math.round((Number(c.pixDesc) || 0) * 10) / 10));
    if ('parcelas' in c) limpo.parcelas = Math.max(0, Math.min(24, Math.round(Number(c.parcelas) || 0)));
    if ('parcelaMin' in c) limpo.parcelaMin = Math.max(0, Math.min(10000, Math.round((Number(c.parcelaMin) || 0) * 100) / 100));
    if ('pixChave' in c) limpo.pixChave = String(c.pixChave || '').replace(/[<>"'\s]/g, '').slice(0, 77);
    const asc = (v, n) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9 .-]/g, '').trim().toUpperCase().slice(0, n);
    if ('pixNome' in c) limpo.pixNome = asc(c.pixNome, 25);
    if ('pixCidade' in c) limpo.pixCidade = asc(c.pixCidade, 15);
    const din = v => Math.max(0, Math.round((Number(v) || 0) * 100) / 100);
    const tx = (v, n) => String(v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
    if ('pixConfirmacao' in c) limpo.pixConfirmacao = c.pixConfirmacao !== false;
    if ('fretes' in c) limpo.fretes = (Array.isArray(c.fretes) ? c.fretes : []).slice(0, 80).map(f => ({ nome: tx(f?.nome, 50), valor: din(f?.valor), ceps: String(f?.ceps || '').replace(/[^0-9*,\-\s]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300), prazo: Math.max(0, Math.min(60, Math.round(Number(f?.prazo) || 0))) })).filter(f => f.nome);
    if ('selos' in c) limpo.selos = (Array.isArray(c.selos) ? c.selos : []).slice(0, 4).map(x => ({ t: tx(x?.t, 34), s: tx(x?.s, 70) })).filter(x => x.t);
    if ('cupons' in c) limpo.cupons = (Array.isArray(c.cupons) ? c.cupons : []).slice(0, 40).map(x => ({ codigo: String(x?.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20), tipo: x?.tipo === 'R$' ? 'R$' : '%', valor: Math.min(x?.tipo === 'R$' ? 100000 : 90, din(x?.valor)), minimo: din(x?.minimo), primeira: !!x?.primeira, ativo: x?.ativo !== false, vitrine: !!x?.vitrine })).filter(x => x.codigo.length >= 3 && x.valor > 0);
    // upsell no carrinho e order bumps no checkout
    if ('upsell' in c) { const u = c.upsell || {}; limpo.upsell = { ativo: u.ativo !== false, titulo: tx(u.titulo, 50) || 'Você também pode gostar', itens: (Array.isArray(u.itens) ? u.itens : []).slice(0, 12).map(y => ({ k: String(y?.k || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 80), ml: Math.round(Number(y?.ml) || 0) })).filter(y => y.k && y.ml) }; }
    if ('recupera' in c) { const r = c.recupera || {}; limpo.recupera = { ativo: r.ativo !== false, saida: r.saida !== false, parado: r.parado !== false, segundos: Math.min(300, Math.max(10, Math.round(Number(r.segundos) || 30))), titulo: tx(r.titulo, 60), texto: tx(r.texto, 160), cupom: String(r.cupom || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20), foto: /^(https:\/\/|\/)[^\s"'<>]+$/.test(String(r.foto || '')) ? String(r.foto).slice(0, 600) : '', itens: (Array.isArray(r.itens) ? r.itens : []).slice(0, 6).map(y => String(y?.k || y || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 80)).filter(Boolean) }; }
    if ('bumps' in c) limpo.bumps = (Array.isArray(c.bumps) ? c.bumps : []).slice(0, 3).map((x, i) => ({ id: String(x?.id || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30) || 'bump' + (i + 1), k: String(x?.k || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 80), ml: Math.round(Number(x?.ml) || 0), preco: Math.max(0, Math.round((Number(x?.preco) || 0) * 100) / 100), titulo: tx(x?.titulo, 60), texto: tx(x?.texto, 140), ativo: x?.ativo !== false })).filter(x => x.k && x.ml && x.preco > 0);
    if ('empresa' in c) { const e = c.empresa || {}, n = String(e.cnpj || '').replace(/\D/g, '');
      const ok = n.length === 14 && !/^(\d)\1+$/.test(n) && [12, 13].every(t => { let s = 0, p = t - 7; for (let i = 0; i < t; i++) { s += +n[i] * p--; if (p < 2) p = 9; } const r = s % 11 < 2 ? 0 : 11 - (s % 11); return r === +n[t]; });
      if (n && !ok) throw Object.assign(new Error('CNPJ inválido: confira os 14 números.'), { status: 400 });
      limpo.empresa = { razao: tx(e.razao, 90), cnpj: ok ? n.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : '', endereco: tx(e.endereco, 160) }; }
    if ('cats' in c) { const vistos = new Set(); limpo.cats = (Array.isArray(c.cats) ? c.cats : []).slice(0, 100).map(x => { const h = String(x?.h || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30); const n = String(x?.n || '').replace(/[<>]/g, '').trim().slice(0, 40); if (!h || !n || vistos.has(h)) return null; vistos.add(h); const pai = String(x?.pai || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30); return { h, n, pal: String(x?.pal || '').replace(/[<>]/g, '').trim().slice(0, 300), img: urlOk(x?.img), off: !!x?.off, home: !!x?.home, ...(pai && pai !== h ? { pai } : {}) }; }).filter(Boolean); }
    if ('vitrine' in c) {
      const v = c.vitrine && typeof c.vitrine === 'object' ? c.vitrine : {}, ks = a => (Array.isArray(a) ? a : []).map(x => String(x || '').replace(/[^a-z0-9-]/g, '').slice(0, 80)).filter(Boolean).slice(0, 24);
      const t = (s, n) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n), h = s => String(s || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
      const cor = x => /^#[0-9a-f]{6}$/i.test(x || '') ? x.toLowerCase() : '';
      limpo.vitrine = {
        maq: { ativo: v.maq?.ativo !== false, titulo: t(v.maq?.titulo, 60), fundo: cor(v.maq?.fundo), prat: cor(v.maq?.prat), prateleiras: (Array.isArray(v.maq?.prateleiras) ? v.maq.prateleiras : []).slice(0, 4).map(x => ({ n: t(x?.n, 40), h: h(x?.h), ks: ks(x?.ks) })).filter(x => x.n || x.ks.length) },
        perf: { ativo: v.perf?.ativo !== false, titulo: t(v.perf?.titulo, 60), fundo: cor(v.perf?.fundo), prat: cor(v.perf?.prat), gondolas: (Array.isArray(v.perf?.gondolas) ? v.perf.gondolas : []).slice(0, 8).map(x => ({ n: t(x?.n, 40), poster: urlOk(x?.poster), ks: ks(x?.ks).slice(0, 6) })).filter(x => x.n) },
      };
    }
    if ('tema' in c) { const t = c.tema && typeof c.tema === 'object' ? c.tema : {}, hx = v => /^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : ''; limpo.tema = { cor: hx(t.cor), fundo: hx(t.fundo), fundoHome: hx(t.fundoHome), fundoProd: hx(t.fundoProd), sacola: hx(t.sacola), sacolaNome: String(t.sacolaNome || '').replace(/[<>]/g, '').trim().slice(0, 20), sacolaClara: hx(t.sacolaClara), sacolaClaraNome: String(t.sacolaClaraNome || '').replace(/[<>]/g, '').trim().slice(0, 20) }; }
    if ('catImg' in c) { const o = {}; const ci = c.catImg && typeof c.catImg === 'object' ? c.catImg : {}; for (const [k, v] of Object.entries(ci).slice(0, 60)) { const kk = String(k).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60); const u = urlOk(v); if (kk && u) o[kk] = u; } limpo.catImg = o; }
    if ('kits' in c) limpo.kits = (Array.isArray(c.kits) ? c.kits : []).slice(0, 16).map((x, i) => ({ id: String(x?.id || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30) || 'kit' + (i + 1), nome: tx(x?.nome, 50), texto: tx(x?.texto, 140), desc: Math.min(50, Math.max(0, Math.round(Number(x?.desc) || 0))), ativo: x?.ativo !== false, itens: (Array.isArray(x?.itens) ? x.itens : []).slice(0, 6).map(y => ({ k: String(y?.k || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 80), ml: Math.round(Number(y?.ml) || 0) })).filter(y => y.k && y.ml) })).filter(x => x.nome && x.itens.length >= 2);
    // link para o cliente avaliar a loja no Google (Perfil da Empresa)
    if ('googleAval' in c) { const s = String(c.googleAval || '').trim(); limpo.googleAval = /^https:\/\/(g\.page|maps\.app\.goo\.gl|goo\.gl|search\.google\.com|www\.google\.com|google\.com|g\.co|maps\.google\.com)\/[^\s"'<>]*$/.test(s) ? s.slice(0, 400) : ''; }
    if ('zap' in c) { const z = c.zap || {}, n = v => String(v || '').replace(/\D/g, '').slice(0, 13); limpo.zap = { ativo: !!z.ativo, origem: n(z.origem), aviso: n(z.aviso), pedido: z.pedido !== false, status: z.status !== false }; }
    if ('instagram' in c) limpo.instagram = String(c.instagram || '').replace(/[^a-zA-Z0-9._]/g, '').slice(0, 30);
    return responder(res, 200, { config: await salvarConfig(limpo) });
  } catch (e) { return falha(res, e); }
}
export default comVitrine(handler);
