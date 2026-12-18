// Servidor simples para rodar no seu computador ou em Railway/Render.
// Na Vercel não é usado: lá cada arquivo de /api vira uma função sozinho.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import identificar from './api/identificar.js';
import imagem from './api/imagem.js';
import validar from './api/validar.js';

const raiz = path.dirname(fileURLToPath(import.meta.url));
const rotas = { '/api/identificar': identificar, '/api/imagem': imagem, '/api/validar': validar };
const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (rotas[url.pathname]) return rotas[url.pathname](req, res);
  const arq = url.pathname === '/' ? '/index.html' : url.pathname;
  const alvo = path.join(raiz, 'public', path.normalize(arq).replace(/^(\.\.[/\\])+/, ''));
  if (!alvo.startsWith(path.join(raiz, 'public'))) { res.statusCode = 403; return res.end(); }
  try {
    const dados = await readFile(alvo);
    res.setHeader('Content-Type', tipos[path.extname(alvo)] || 'application/octet-stream');
    res.end(dados);
  } catch { res.statusCode = 404; res.end('Não encontrado'); }
}).listen(process.env.PORT || 3000, () => console.log('Gerador rodando na porta', process.env.PORT || 3000));
