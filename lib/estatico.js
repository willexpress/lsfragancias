// Vitrine estática: uma cópia pronta do que a loja lê (produtos, configurações e avaliações)
// fica guardada no Vercel Blob. As visitas leem essa cópia e não acordam o banco (Neon).
// A cópia é refeita sozinha sempre que algo muda (painel, ERP, pedido novo, avaliação aprovada).
import { put, head } from '@vercel/blob';
import { readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { listarProdutos, lerConfig, avaliacoesAprovadas, VITRINE } from './banco.js';
import { maisVendidos } from './vitrine.js';

const NOMES = ['produtos', 'config', 'avaliacoes'];
const temBlob = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const local = () => !temBlob() && process.env.IMAGENS_LOCAL !== undefined;
const arqLocal = n => path.join(os.tmpdir(), `vitrine-${path.basename(process.cwd())}-${n}.json`);

/* ---------- o que a loja recebe ---------- */
export async function produtosPub() {
  const lista = await listarProdutos();
  const mv = await maisVendidos();
  return { produtos: lista.map(({ ativo, ordem, atualizado, custo, ...p }) => (mv.get(p.k) ? { ...p, mv: mv.get(p.k) } : p)) };
}
export async function configPub() {
  const cfg = await lerConfig();
  // a loja só vê os cupons marcados para aparecer no site (os outros ficam em segredo)
  const rc = String(cfg.recupera?.cupom || '').toUpperCase();
  return { config: { ...cfg, zap: undefined, cupons: (cfg.cupons || []).filter(x => x.ativo && (x.vitrine || (cfg.recupera?.ativo !== false && rc && x.codigo === rc))).map(({ codigo, tipo, valor, minimo, primeira, vitrine }) => ({ codigo, tipo, valor, minimo, primeira, vitrine: !!vitrine })) } };
}
export async function avaliacoesPub() { return { avaliacoes: await avaliacoesAprovadas() }; }
const MONTA = { produtos: produtosPub, config: configPub, avaliacoes: avaliacoesPub };

/* ---------- gravar a cópia ---------- */
async function gravar(n, texto) {
  if (local()) return writeFile(arqLocal(n), texto);
  if (!temBlob()) return;
  await put(`vitrine/${n}.json`, texto, { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json; charset=utf-8', cacheControlMaxAge: 60 });
  URL_[n] = null; MEM[n] = null;
}
export async function publicarVitrine(quais = NOMES) {
  const out = {};
  for (const n of quais) {
    try { out[n] = JSON.stringify(await MONTA[n]()); await gravar(n, out[n]); }
    catch (e) { console.error('vitrine', n, e?.message || e); }
  }
  return out;
}

/* ---------- ler a cópia (sem tocar no banco) ---------- */
const URL_ = {}, MEM = {};
export async function lerVitrine(n) {
  try {
    if (local()) return await readFile(arqLocal(n), 'utf8');
    if (!temBlob()) return null;
    if (!URL_[n]) URL_[n] = (await head(`vitrine/${n}.json`)).url;
    // pergunta ao Blob se mudou; se não mudou ele responde vazio (304) e usamos a que já está na memória
    const h = MEM[n]?.etag ? { 'If-None-Match': MEM[n].etag } : {};
    const r = await fetch(`${URL_[n]}?v=${Date.now()}`, { headers: h, cache: 'no-store' });
    if (r.status === 304 && MEM[n]) return MEM[n].texto;
    if (!r.ok) return null;
    const texto = await r.text();
    MEM[n] = { etag: r.headers.get('etag'), texto };
    return texto;
  } catch { return null; }
}

// lê a cópia; se ainda não existe, monta pelo banco e já guarda para as próximas visitas
export async function vitrine(n) {
  const t = await lerVitrine(n);
  if (t) return t;
  return (await publicarVitrine([n]))[n] || JSON.stringify(await MONTA[n]());
}

// envolve uma rota do painel: se ela mudou algo que a loja mostra, refaz a cópia antes de responder
export function comVitrine(handler) {
  return async (req, res) => {
    VITRINE.mudou = new Set();
    const fim = res.end.bind(res);
    let feito = false, espera = null;
    res.end = (...a) => {
      if (feito || !VITRINE.mudou.size) { feito = true; return fim(...a); }
      feito = true;
      const quais = [...VITRINE.mudou]; VITRINE.mudou = new Set();
      espera = publicarVitrine(quais).finally(() => fim(...a));
      return res;
    };
    await handler(req, res);
    if (espera) await espera;
  };
}
