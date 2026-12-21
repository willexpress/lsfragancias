import { exigeAdmin, lerCorpo, responder, falha, dataUrlParaBuffer } from '../lib/comum.js';
import { guardarImagem } from '../lib/imagens.js';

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
    return responder(res, 200, { url: await guardarImagem(`produtos/${kk}/${cc}.${ext}`, buf, tipo) });
  } catch (e) { return falha(res, e); }
}
