// Guarda as fotos dos produtos no Vercel Blob (público, para a loja mostrar).
import { put } from '@vercel/blob';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export const temImagens = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) || process.env.IMAGENS_LOCAL !== undefined;

export async function guardarImagem(nome, buf, tipo) {
  if (process.env.IMAGENS_LOCAL !== undefined && !process.env.BLOB_READ_WRITE_TOKEN) {
    // só para testar no computador: salva em public/uploads
    const pasta = path.resolve('public/uploads');
    await mkdir(path.join(pasta, path.dirname(nome)), { recursive: true });
    const final = nome.replace(/(\.\w+)$/, `-${Date.now().toString(36)}$1`);
    await writeFile(path.join(pasta, final), buf);
    return '/uploads/' + final;
  }
  if (!temImagens()) throw Object.assign(new Error('O armazenamento de imagens ainda não foi ligado na Vercel (Storage → Blob).'), { status: 503 });
  const r = await put(nome, buf, { access: 'public', addRandomSuffix: true, contentType: tipo });
  return r.url;
}
