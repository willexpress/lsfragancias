import { issueSignedToken } from '@vercel/blob';
import { handleUploadPresigned } from '@vercel/blob/client';
import { exigeAdmin, lerCorpo, responder, falha } from '../lib/comum.js';
import { guardarImagem } from '../lib/imagens.js';

// Envio de vídeos (stories dos produtos e vídeos da home).
// Na Vercel o vídeo vai direto do navegador para o Blob, com uma permissão de envio
// que vale 30 minutos e só para aquele arquivo. Assim não esbarra no limite de 4,5 MB.
// Não muda nenhum produto: quem grava o endereço é o botão Salvar do painel.
const TIPOS = ['video/mp4', 'video/webm', 'video/quicktime'];
const MAX = 200 * 1024 * 1024;
const local = () => process.env.IMAGENS_LOCAL !== undefined && !process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID;

export default async function handler(req, res) {
  try {
    if (!exigeAdmin(req, res)) return;
    if (req.method === 'GET') return responder(res, 200, { modo: local() ? 'local' : 'blob', max: MAX });
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Use POST.' });
    const corpo = await lerCorpo(req);
    if (corpo.local) {
      // só para testar no computador
      const m = /^data:(video\/[a-z0-9.+-]+);base64,(.+)$/.exec(String(corpo.video || ''));
      const tipo = m ? m[1] : '', buf = m ? Buffer.from(m[2], 'base64') : null;
      if (!TIPOS.includes(tipo)) return responder(res, 400, { erro: 'Envie um vídeo MP4, WebM ou MOV.' });
      const pasta = String(corpo.pasta || 'loja').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'loja';
      return responder(res, 200, { url: await guardarImagem(`videos/${pasta}/video.${tipo.split('/')[1].replace('quicktime', 'mov')}`, buf, tipo) });
    }
    const r = await handleUploadPresigned({
      body: corpo,
      request: req,
      webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY || 'sem-aviso-de-fim',
      getSignedToken: async (pathname) => {
        if (!/^videos\/[a-z0-9-]{1,40}\/[a-z0-9-]{1,60}\.(mp4|webm|mov)$/.test(pathname)) throw Object.assign(new Error('Nome de vídeo inválido.'), { status: 400 });
        const validUntil = Date.now() + 30 * 60 * 1000;
        const token = await issueSignedToken({ pathname, operations: ['put'], validUntil, allowedContentTypes: TIPOS, maximumSizeInBytes: MAX });
        return { token, urlOptions: { validUntil, allowedContentTypes: TIPOS, maximumSizeInBytes: MAX, addRandomSuffix: true } };
      },
    });
    return responder(res, 200, r);
  } catch (e) { return falha(res, e); }
}
