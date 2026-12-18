import { exigeAdmin, lerCorpo, responder, falha } from '../lib/comum.js';
import { lerConfig, salvarConfig } from '../lib/banco.js';

// GET público (a loja lê WhatsApp, frete e textos do topo); POST só com senha
export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=10');
      return responder(res, 200, { config: await lerConfig() }, true);
    }
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Método não aceito.' });
    if (!exigeAdmin(req, res)) return;
    const c = (await lerCorpo(req)).config || {};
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
        tam: Math.min(160, Math.max(60, Math.round(Number(b?.tam) || 100))), tamM: Math.min(160, Math.max(60, Math.round(Number(b?.tamM) || 100))), tom: b?.tom === 'escuro' ? 'escuro' : 'claro', ativo: b?.ativo !== false,
      })).filter(b => b.d);
    }
    for (const ch of ['logoClaro', 'logoEscuro']) if (ch in c) { const s = String(c[ch] || '').trim(); limpo[ch] = /^(https:\/\/|\/)[^\s"'<>]+$/.test(s) ? s.slice(0, 600) : ''; }
    if ('instagram' in c) limpo.instagram = String(c.instagram || '').replace(/[^a-zA-Z0-9._]/g, '').slice(0, 30);
    return responder(res, 200, { config: await salvarConfig(limpo) });
  } catch (e) { return falha(res, e); }
}
