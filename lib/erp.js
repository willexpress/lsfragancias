// Importar produtos do ERP (Lovable) para a loja. Só lê o ERP; nunca escreve nele.
// Na Vercel: ERP_URL (endereço da função catalogo-loja) e ERP_API_KEY (o valor da LOJA_API_KEY do Lovable).
import { CFG } from './comum.js';
import { listarProdutos, lerProduto, salvarProduto } from './banco.js';
import { limparProduto } from './produto.js';
import { guardarImagem } from './imagens.js';
import { semAcento, jaExiste } from './go.js';
import { categoriaPara, generoDe } from './categorias.js';

const URL_PADRAO = 'https://c--0b49be43-9473-4b74-b127-8416ea4fc9c0-prod.lovable.cloud/functions/v1/catalogo-loja';
const erpUrl = () => (process.env.ERP_URL || URL_PADRAO).trim();
const chave = () => (process.env.ERP_API_KEY || process.env.LOJA_API_KEY || '').trim();
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const txt = (v, n) => String(v ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const num = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const seguro = u => { try { const x = new URL(String(u)); return x.protocol === 'https:' && !/^(localhost|[\d.]+)$/.test(x.hostname) ? x.toString() : null; } catch { return null; } };

// campos que o ERP pode mandar com nomes diferentes
const pick = (o, ks) => { for (const k of ks) { const v = o?.[k]; if (v !== undefined && v !== null && String(v).trim() !== '') return v; } return undefined; };
const descr = e => { const h = pick(e, ['descricao', 'descricao_completa', 'descricao_longa', 'descricao_html', 'description']); return String(h ?? '').replace(/<\s*(br|\/p|\/li|\/h\d)\s*\/?>/gi, '. ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/(\.\s*){2,}/g, '. ').replace(/\s+/g, ' ').trim().replace(/^\.\s*/, ''); };
const custoDe = (o, e) => num(pick(o, ['custo', 'preco_custo', 'valor_custo', 'custo_unitario']) ?? pick(e, ['custo', 'preco_custo', 'valor_custo', 'custo_unitario']));
// peso em gramas: peso_g / peso_gramas; peso_kg (kg); "peso" sozinho: até 30 = kg, acima = gramas
const pesoDe = e => { let g = num(pick(e, ['peso_g', 'peso_gramas', 'peso_bruto_g', 'peso_liquido_g'])); if (!g) { const kg = num(pick(e, ['peso_kg', 'peso_bruto_kg', 'peso_liquido_kg'])); if (kg) g = kg * 1000; } if (!g) { const p = num(pick(e, ['peso', 'peso_bruto', 'peso_liquido'])); if (p) g = p <= 30 ? p * 1000 : p; } return Math.round(Math.min(100000, Math.max(0, g))); };
// medidas em cm (altura, largura, comprimento), soltas ou dentro de "dimensoes"/"medidas"
const medidasDe = e => { const o = (typeof e.dimensoes === 'object' && e.dimensoes) || (typeof e.medidas === 'object' && e.medidas) || e; const cm = ks => { const v = num(pick(o, ks.map(k => k + '_cm').concat(ks))); return Math.min(500, Math.max(0, Math.round(v * 10) / 10)); };
  const m = [cm(['altura']), cm(['largura']), cm(['comprimento', 'profundidade'])]; return m.some(Boolean) ? m : null; };

// produtos de teste (modo MOCK, para testar sem o ERP)
const MOCK = [
  { id: 'erp-1', sku: 'BT-GL-01', nome: 'Gloss Labial Teste ERP', marca: 'Bruna Tavares', categoria: 'Lábios', descricao: 'Gloss de teste vindo do ERP. Brilho intenso.', preco: 89.9, preco_promocional: null, custo: 45, estoque: 5, ativo: true, imagens: [], video: null, variantes: [{ id: 'v1', nome: 'Rosa perolado', preco: 89.9, estoque: 3, imagem: null }, { id: 'v2', nome: 'Azul perolado', preco: 89.9, estoque: 0, imagem: null }], atualizado_em: '2026-12-19T12:00:00Z' },
  { id: 'erp-3', sku: 'P-03', nome: 'Perfume Teste ERP Eau de Parfum Feminino', marca: 'Lattafa', categoria: 'Perfumes', descricao: 'Perfume de teste.', preco: 299.9, preco_promocional: null, custo: 150, estoque: 2, ativo: true, imagens: [], video: null, variantes: [{ id: 'a', nome: '100 ml', preco: 299.9, estoque: 2 }], atualizado_em: '2026-12-19T12:00:00Z' },
  { id: 'erp-2', sku: 'X-02', nome: 'Pó Translúcido Teste ERP', marca: 'Vizzela', categoria: 'Rosto', descricao: '<p>Pó de teste.</p><p>Acabamento matte.</p>', peso_g: 35, dimensoes: { altura: 2.5, largura: 8, comprimento: 8 }, preco: 49.9, preco_promocional: 39.9, custo: 20, estoque: 0, ativo: true, imagens: [], video: null, variantes: [], atualizado_em: '2026-12-19T12:00:00Z' },
];

async function pagina(n, extra = '') {
  if (CFG.mock && !chave()) return { pagina: 1, total_paginas: 1, total: MOCK.length, produtos: MOCK };
  if (!chave()) throw err('Falta a chave do ERP. Na Vercel, em Settings → Environment Variables, crie ERP_API_KEY com o valor da LOJA_API_KEY do Lovable e faça um novo deploy.', 503);
  const u = new URL(erpUrl());
  u.searchParams.set('pagina', String(n)); u.searchParams.set('por_pagina', '100');
  if (extra) u.searchParams.set('id', extra);
  // o ERP limita pedidos por minuto (429): espera e tenta de novo, até 4 vezes
  let r;
  for (let t = 0; t < 5; t++) {
    r = await fetch(u, { headers: { 'x-api-key': chave(), Accept: 'application/json' } });
    if (r.status !== 429 || t === 4) break;
    const ra = Number(r.headers.get('retry-after')); await new Promise(ok => setTimeout(ok, Math.min(15000, (ra > 0 ? ra * 1000 : 1500 * 2 ** t))));
  }
  if (r.status === 429) throw err('O ERP pediu para esperar (limite de pedidos por minuto). Aguarde 1 minuto e tente de novo: o que já foi importado fica.', 429);
  if (r.status === 401) throw err('O ERP recusou a chave (401). Confira se ERP_API_KEY na Vercel é igual à LOJA_API_KEY do Lovable.', 502);
  if (!r.ok) throw err(`O ERP respondeu ${r.status}. Tente de novo em instantes.`, 502);
  const j = await r.json().catch(() => null);
  if (!j || !Array.isArray(j.produtos)) throw err('O ERP respondeu num formato diferente do combinado (falta "produtos").', 502);
  return j;
}

// guarda o catálogo do ERP por 10 minutos: importar vários seguidos não baixa tudo de novo a cada produto
let CACHE = null;
export async function erpTodos({ novo = false } = {}) {
  if (!novo && CACHE && Date.now() - CACHE.em < 10 * 60 * 1000) return CACHE.L;
  const p1 = await pagina(1), L = [...p1.produtos], tp = Math.min(30, Number(p1.total_paginas) || 1);
  for (let n = 2; n <= tp; n++) { await new Promise(ok => setTimeout(ok, 250)); L.push(...(await pagina(n)).produtos); }
  CACHE = { em: Date.now(), L };
  return L;
}

// produto do ERP -> formato da loja (LS Fragâncias: só perfumes, com tamanhos em ml)
const PERF = /perfum|fragr|col[ôo]nia|eau de|parfum|elixir/i;
const ARABES = /lattafa|armaf|al wataniah|maison alhambra|fragrance world|afnan|rasasi|ajmal|al haramain|french avenue|orientica|paris corner|ard al|swiss arabian|khadlaj|zimaya|emper/i;
const NACIONAIS = /ciclo|natura|botic|eudora|jequiti|avon|mahogany|phebo|granado/i;
function converte(e) {
  const c = converteBase(e), nome = `${e.nome} ${e.categoria} ${e.subcategoria}`;
  const okMl = c.perf && c.dados.mls.every(m => m > 1) && !c.dados.vl;
  const conc = (String(e.nome).match(/(Extrait de Parfum|Eau de Parfum|Eau de Toilette|Eau de Cologne|Deo Col[ôo]nia|Parfum|Elixir)/i) || [])[1] || '';
  const { vl, gn, ...resto } = c.dados;
  c.importavel = okMl;
  c.dados = { ...resto, g: ARABES.test(c.marca) ? 'arabe' : NACIONAIS.test(c.marca) ? 'nacional' : 'grife', s: generoDe(nome, e), t: conc };
  return c;
}
function converteBase(e) {
  const vs = (Array.isArray(e.variantes) ? e.variantes : []).filter(v => v && (v.nome || v.preco));
  const base = num(e.preco_promocional) > 0 && num(e.preco_promocional) < num(e.preco) ? num(e.preco_promocional) : num(e.preco);
  const perf = PERF.test(`${e.categoria} ${e.subcategoria} ${e.nome}`);
  let mls, p, vl, custo, esg;
  if (vs.length) {
    const ml = vs.map(v => parseInt(String(v.nome).match(/(\d{1,4})\s*ml/i)?.[1] || '', 10));
    const usaMl = perf && ml.every(Boolean) && new Set(ml).size === ml.length;
    mls = usaMl ? ml : vs.map((_, i) => i + 1);
    p = vs.map(v => num(v.preco) || base);
    vl = usaMl ? null : vs.map(v => txt(v.nome, 30) || 'Opção');
    custo = vs.map(v => custoDe(v, e));
    const sem = vs.map((v, i) => (Number(v.estoque) <= 0 ? mls[i] : null)).filter(x => x !== null);
    esg = sem.length === mls.length ? 1 : sem;
  } else {
    const ml = perf ? parseInt(String(e.nome).match(/(\d{1,4})\s*ml/i)?.[1] || '', 10) : 0;
    mls = [ml || 1]; p = [base]; vl = ml ? null : ['Único']; custo = [custoDe(e, e)];
    esg = Number(e.estoque) <= 0 ? 1 : [];
  }
  const cat = txt(e.subcategoria || e.categoria, 40);
  const ds = descr(e), pe = pesoDe(e), dm = medidasDe(e), frases = txt(ds, 1200).split(/(?<=[.!?])\s+/);
  return {
    erpId: String(e.id || e.sku || ''), nome: txt(e.nome, 80), marca: txt(e.marca, 60) || 'Marca', perf,
    imagens: (Array.isArray(e.imagens) ? e.imagens : []).map(seguro).filter(Boolean).slice(0, 15),
    vimg: vs.map(v => seguro(v.imagem)), video: seguro(e.video),
    dados: { m: txt(e.marca, 60) || 'Marca', n: txt(e.nome, 80), ...(perf ? { g: 'grife' } : { g: cat || 'maquiagem', gn: cat }), s: perf ? generoDe(`${e.nome} ${e.subcategoria || ''} ${e.categoria || ''}`, e) : 'Unissex', t: '',
      mls, p, ...(vl ? { vl } : {}), custo, esg, r: txt(frases[0], 150), d: txt(ds, 1200), ...(pe ? { pe } : {}), ...(dm ? { dm } : {}), erp: String(e.id || e.sku || '') },
  };
}

const existe = (c, lista) => lista.find(p => p.erp && p.erp === c.erpId) || jaExiste({ nome: c.nome, marca: c.marca, slug: '' }, lista);

export async function erpListar() {
  const [L, loja] = await Promise.all([erpTodos({ novo: true }), listarProdutos({ todos: true })]);
  return L.filter(e => e && e.ativo !== false).map(e => {
    const c = converte(e), ja = existe(c, loja), d = c.dados;
    return { id: c.erpId, nome: c.nome, marca: c.marca, categoria: txt(e.categoria, 40), foto: c.imagens[0] || c.vimg.find(Boolean) || '', fotos: c.imagens.length, video: !!c.video,
      precos: d.p, opcoes: c.importavel ? d.mls.map(m => m + ' ml') : d.mls.map(() => '—'), semEstoque: d.esg === 1, existe: ja ? { k: ja.k, n: ja.n } : null, perfume: c.perf, importavel: c.importavel };
  });
}

async function baixa(u) {
  const r = await fetch(u, { headers: { Accept: 'image/*,video/*' }, redirect: 'follow' });
  if (!r.ok) throw new Error(`não baixou (${r.status})`);
  const tipo = (r.headers.get('content-type') || '').split(';')[0];
  const tam = +r.headers.get('content-length') || 0;
  if (tam > 45e6) throw new Error('arquivo grande demais');
  return { buf: Buffer.from(await r.arrayBuffer()), tipo };
}

// produto que já está na loja: atualiza só descrição, custo, peso e medidas (não mexe em preço, fotos, estoque)
export async function erpAtualizar(id) {
  const lista = await erpTodos();
  const e = lista.find(x => String(x.id || x.sku) === String(id));
  if (!e) throw err('Produto não encontrado no ERP.', 404);
  const c = converte(e), loja = await listarProdutos({ todos: true }), ja = existe(c, loja);
  if (!ja) throw err('Esse produto ainda não está na loja.', 404);
  const p = await lerProduto(ja.k);
  if (!p) throw err('Produto não encontrado na loja.', 404);
  const { k, ativo, ordem, atualizado, ...atual } = p, d = c.dados, mudou = [];
  const novo = { ...atual };
  if (d.d && d.d !== atual.d) { novo.d = d.d; mudou.push('descrição'); if (!atual.r) novo.r = d.r; }
  if ((d.custo || []).some(Boolean) && d.custo.length === (atual.mls || []).length) { novo.custo = d.custo; mudou.push('custo'); }
  else if ((d.custo || []).some(Boolean)) mudou.push('custo não (as opções do ERP não batem com as da loja)');
  if (d.pe) { novo.pe = d.pe; mudou.push('peso'); }
  if (d.dm) { novo.dm = d.dm; mudou.push('medidas'); }
  // público (para ele/ela) e categoria: só corrige o que ficou no padrão
  if (d.s && d.s !== 'Unissex' && (!atual.s || atual.s === 'Unissex')) { novo.s = d.s; mudou.push(d.s === 'Feminino' ? 'público: para ela' : 'público: para ele'); }
  if (!atual.g || ['grife', 'maquiagem', 'outros'].includes(atual.g)) {
    const x = await categoriaPara({ nome: c.nome, marca: c.marca, categoria: e.subcategoria || e.categoria, perfume: true, padrao: null });
    if (x && x.g !== atual.g) { novo.g = x.g; if (x.gn) novo.gn = x.gn; mudou.push('categoria: ' + (x.gn || x.g)); }
  }
  if (!novo.erp && d.erp) novo.erp = d.erp;
  const { dados } = limparProduto({ ...novo, k });
  await salvarProduto(k, dados);
  return { k, mudou };
}

export async function erpImportar(id, { mostrar = false } = {}) {
  const lista = await erpTodos();
  const e = lista.find(x => String(x.id || x.sku) === String(id));
  if (!e) throw err('Produto não encontrado no ERP.', 404);
  const c = converte(e), loja = await listarProdutos({ todos: true }), ja = existe(c, loja);
  if (ja) throw err(`Já existe na loja: ${ja.n} (${ja.k}). Não foi importado.`, 409);
  if (!c.importavel) throw err('Este produto não é perfume com tamanho em ml (ex.: 100 ml) no ERP. A LS Fragâncias só recebe perfumes.', 422);
  if (!c.nome) throw err('O produto do ERP está sem nome.', 422);
  if (c.dados.p.some(x => !(x > 0))) throw err('O produto do ERP está sem preço.', 422);
  const base = semAcento(`${c.nome}`).replace(/ /g, '-').slice(0, 36) || 'produto';
  let k = base, n = 2;
  while (loja.some(x => x.k === k) || await lerProduto(k)) k = `${base}-${n++}`;
  const avisos = [], fotos = {}, extras = [];
  // fotos: a 1ª é a principal, a 2ª vira a Foto 2, as outras vão para a galeria
  for (const [i, u] of c.imagens.entries()) {
    try {
      const { buf, tipo } = await baixa(u);
      if (!/^image\//.test(tipo)) throw new Error('não é imagem');
      const url = await guardarImagem(`produtos/${k}/${k}-${i + 1}.${(tipo.split('/')[1] || 'webp').replace('jpeg', 'jpg')}`, buf, tipo);
      if (!fotos.fr) fotos.fr = url; else if (!fotos.cf) fotos.cf = url; else extras.push(url);
    } catch (x) { avisos.push(`Foto ${i + 1} não veio: ${x.message}`); }
  }
  if (extras.length) fotos.fx = extras.slice(0, 12);
  // foto de cada cor/tom
  if (c.vimg.some(Boolean)) {
    const vf = [];
    for (const [i, u] of c.vimg.entries()) {
      if (!u) { vf.push(''); continue; }
      try { const { buf, tipo } = await baixa(u); vf.push(/^image\//.test(tipo) ? await guardarImagem(`produtos/${k}/${k}-cor-${i + 1}.${(tipo.split('/')[1] || 'webp').replace('jpeg', 'jpg')}`, buf, tipo) : ''); }
      catch { vf.push(''); avisos.push(`Foto da opção ${i + 1} não veio.`); }
    }
    const v1 = vf.filter(Boolean); if (v1.length) { if (!fotos.fr) fotos.fr = v1.shift(); fotos.fx = [...(fotos.fx || []), ...v1].slice(0, 12); }
  }
  if (!fotos.fr) avisos.push('O produto veio sem foto: envie uma no editor ou use o Gerador.');
  if (c.video) {
    try { const { buf, tipo } = await baixa(c.video); if (!/^video\/(mp4|webm|quicktime)$/.test(tipo)) throw new Error('formato ' + tipo); fotos.st = [{ t: 'Vídeo', v: await guardarImagem(`videos/${k}/erp.${tipo.split('/')[1].replace('quicktime', 'mov')}`, buf, tipo) }]; }
    catch (x) { fotos.st = [{ t: 'Vídeo', v: c.video }]; avisos.push('O vídeo ficou pelo link do ERP (' + x.message + ').'); }
  }
  // categoria: liga sozinho (mesmo nome da categoria do ERP, marcas árabes/nicho/grife/nacionais, ou o tipo)
  { const x = await categoriaPara({ nome: c.nome, marca: c.marca, categoria: e.subcategoria || e.categoria, perfume: true, padrao: { g: c.dados.g } }); if (x) { c.dados.g = x.g; if (x.gn) c.dados.gn = x.gn; } }
  const { dados } = limparProduto({ ...c.dados, k, ...fotos });
  const ativo = mostrar && !!dados.fr;
  if (mostrar && !ativo) avisos.push('Ficou oculto porque veio sem foto.');
  const salvo = await salvarProduto(k, dados, { novo: true, ativo });
  return { produto: { k: salvo.k, n: salvo.n, m: salvo.m }, avisos };
}
