// Servidor só para testar no seu computador (npm run teste).
// Na Vercel não é usado: lá cada arquivo de /api vira uma função sozinho e /public vira o site.
import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rotas = {};
for (const f of await readdir(path.join(raiz, 'api'))) if (f.endsWith('.js'))
  rotas['/api/' + f.slice(0, -3)] = (await import(pathToFileURL(path.join(raiz, 'api', f)))).default;
const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.mp4': 'video/mp4' };
const pub = path.join(raiz, 'public');

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (rotas[url.pathname]) return rotas[url.pathname](req, res);
  let arq = decodeURIComponent(url.pathname);
  if (arq.endsWith('/')) arq += 'index.html';
  else if (!path.extname(arq)) arq += '/index.html';
  const alvo = path.join(pub, path.normalize(arq).replace(/^(\.\.[/\\])+/, ''));
  if (!alvo.startsWith(pub)) { res.statusCode = 403; return res.end(); }
  try {
    const dados = await readFile(alvo);
    res.setHeader('Content-Type', tipos[path.extname(alvo)] || 'application/octet-stream');
    res.end(dados);
  } catch { res.statusCode = 404; res.end('Não encontrado'); }
}).listen(process.env.PORT || 3000, () => console.log('LS Fragâncias rodando em http://localhost:' + (process.env.PORT || 3000)));
