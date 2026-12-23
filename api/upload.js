import { exigeAdmin, lerCorpo, responder, falha, dataUrlParaBuffer } from '../lib/comum.js';
import { guardarImagem } from '../lib/imagens.js';
import { lerProduto } from '../lib/banco.js';
import { semAcento } from '../lib/go.js';

// nome do arquivo com o nome do produto (palavras-chave para o Google Imagens)
const ROT = { fr: 'foto', cf: 'com-caixa', cxi: 'caixa', desenho: 'ilustracao', ocd: 'como-usar', ocm: 'como-usar-celular', camp: 'campanha', extra: 'foto-extra', rc: 'recorte', beneficio: 'beneficios', poster: 'poster' };
const slugN = s => semAcento(String(s || '')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);

const CAMPOS = ['fr', 'cf', 'cxi', 'desenho', 'ocd', 'ocm', 'camp', 'banner', 'logo', 'extra', 'categoria', 'poster'];
// Recebe uma imagem já reduzida pelo navegador e devolve o endereço dela.
// Não muda nenhum produto: quem grava o endereço no produto é o botão Salvar.
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Use POST.' });
    if (!exigeAdmin(req, res)) return;
    const { k, campo, imagem } = await lerCorpo(req);
    const kk = String(k || 'novo').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'novo';
    const cc = CAMPOS.includes(campo) ? campo : 'extra';
    const { tipo, buf } = dataUrlParaBuffer(imagem);
    if (!/^image\/(webp|png|jpeg)$/.test(tipo)) return responder(res, 400, { erro: 'Envie WebP, PNG ou JPG.' });
    if (buf.length > 4e6) return responder(res, 413, { erro: 'Imagem grande demais (máx. 4 MB).' });
    const ext = tipo.split('/')[1].replace('jpeg', 'jpg');
    let nomeArq = cc;
    if (ROT[cc] && kk !== 'novo' && kk !== 'loja') {
      let base = kk; try { const p = await lerProduto(kk); if (p && p.n) base = slugN(`${p.n} ${p.m || ''}`) || kk; } catch {}
      nomeArq = `${base}-${ROT[cc]}`;
    } else if (ROT[cc] && kk === 'novo' && k) nomeArq = `${slugN(k) || 'produto'}-${ROT[cc]}`;
    return responder(res, 200, { url: await guardarImagem(`produtos/${kk}/${nomeArq}.${ext}`, buf, tipo) });
  } catch (e) { return falha(res, e); }
}
