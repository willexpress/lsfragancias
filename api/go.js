import { CFG, openai, exigeAdmin, lerCorpo, responder, falha, extrairJSON } from '../lib/comum.js';
import { comVitrine } from '../lib/estatico.js';
import { listarProdutos, lerProduto, salvarProduto } from '../lib/banco.js';
import { limparProduto } from '../lib/produto.js';
import { guardarImagem } from '../lib/imagens.js';
import { erpListar, erpImportar, erpAtualizar } from '../lib/erp.js';
import { categoriaPara } from '../lib/categorias.js';
import { urlValida, parseCategoria, parseProduto, jaExiste, baixar, semAcento, HOST as HOST_GO } from '../lib/go.js';

// Importar da Franqueados Club (GO), só com senha.
// {acao:'listar', url}   -> lê a página da categoria e devolve os produtos, marcando os que já existem
// {acao:'importar', url} -> cadastra UM produto (oculto), com fotos, preço sugerido e custo
// A trava contra duplicados roda aqui no servidor: produto que já existe nunca é importado.
async function handler(req, res) {
  try {
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Use POST.' });
    if (!exigeAdmin(req, res)) return;
    const c = await lerCorpo(req);
    // ERP (Lovable): listar e importar, só leitura no ERP
    if (c.acao === 'erp-listar') return responder(res, 200, { itens: await erpListar() });
    if (c.acao === 'erp-atualizar') return responder(res, 200, await erpAtualizar(String(c.id || '')));
    if (c.acao === 'erp-importar') return responder(res, 200, await erpImportar(String(c.id || ''), { mostrar: c.mostrar !== false }));
    if (c.acao === 'custos') return responder(res, 200, await puxarCusto(String(c.k || '')));
    if (c.acao === 'fotos-web') return responder(res, 200, await fotosProduto(String(c.nome || '').slice(0, 120), String(c.marca || '').slice(0, 60)));
    if (c.acao === 'foto-baixar') return responder(res, 200, await baixarFoto(String(c.url || '')));
    if (c.acao === 'caixa') return responder(res, 200, await fotoDaCaixa(String(c.nome || ''), String(c.marca || '')));
    const url = urlValida(c.url);
    if (!url) return responder(res, 400, { erro: 'Cole um link do site franqueadosclubgo.com.br.' });
    const existentes = await listarProdutos({ todos: true });

    if (c.acao === 'listar') {
      const html = await baixar(url);
      let links = parseCategoria(html);
      if (/\/produtos\/[a-z0-9-]+\/?$/i.test(new URL(url).pathname)) links = [{ slug: new URL(url).pathname.split('/').filter(Boolean).pop(), url }];
      links = links.slice(0, 60);
      if (!links.length) return responder(res, 404, { erro: 'Não achei produtos nessa página.' });
      const itens = [];
      let i = 0;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (i < links.length) {
          const l = links[i++];
          try {
            const p = parseProduto(await baixar(l.url), l.url);
            const ja = jaExiste(p, existentes);
            itens.push({ ...p, descricao: undefined, existe: ja ? { k: ja.k, n: ja.n } : null, ordem: links.indexOf(l) });
          } catch (e) { itens.push({ slug: l.slug, url: l.url, erro: e.message, ordem: links.indexOf(l) }); }
        }
      }));
      itens.sort((a, b) => a.ordem - b.ordem);
      return responder(res, 200, { itens });
    }

    if (c.acao === 'importar') {
      const p = parseProduto(await baixar(url), url);
      if (!p.nome || !p.tamanhos.length) return responder(res, 422, { erro: 'Não consegui ler nome e tamanhos desse produto.' });
      const ja = jaExiste(p, existentes);
      if (ja) return responder(res, 409, { erro: `Já existe na loja: ${ja.n} (${ja.k}). Não foi importado.`, existe: { k: ja.k, n: ja.n } });

      // tamanhos, preço sugerido, custo e estoque
      const tams = [...p.tamanhos].sort((a, b) => a.ml - b.ml).filter((t, i, a) => i === 0 || t.ml !== a[i - 1].ml);
      const avisos = [];
      const precos = tams.map(t => {
        if (p.sugeridos[t.ml]) return p.sugeridos[t.ml];
        avisos.push(`${t.ml} ml sem preço sugerido: usei custo + 60%, confira`);
        return Math.ceil(t.custo * 1.6) - 0.1;
      });
      const sem = tams.filter(t => !t.disponivel).map(t => t.ml);

      // código único
      const base = semAcento(p.nome).replace(/ /g, '-').slice(0, 36) || 'perfume';
      let k = base, n = 2;
      while (existentes.some(x => x.k === k) || await lerProduto(k)) k = `${base}-${n++}`;

      // ficha (notas, acordes, textos) com a OpenAI; sem chave, monta o básico a partir da descrição
      const ficha = await montarFicha(p, avisos);

      // fotos: TODAS as do produto. A 1ª é a principal, a 2ª costuma ser com a caixa, o resto vai para a galeria
      const fotos = {}, extras = [];
      const baixadas = await emParalelo(p.fotos.slice(0, 15), 4, async (u, i) => {
        const { buf, tipo } = await baixar(u, 'img');
        if (!/^image\//.test(tipo)) throw new Error('não é imagem');
        return guardarImagem(`produtos/${k}/${k}-${i + 1}.${(tipo.split('/')[1] || 'webp').replace('jpeg', 'jpg')}`, buf, tipo);
      });
      baixadas.forEach((r, i) => {
        if (r.erro) { avisos.push(`Foto ${i + 1} não veio: ${r.erro}`); return; }
        if (!fotos.fr) fotos.fr = r.url; else if (!fotos.cf && i === 1) fotos.cf = r.url; else extras.push(r.url);
      });
      if (extras.length) fotos.fx = extras.slice(0, 12);

      // vídeos: vão para as bolinhas dos stories. MP4 é copiado para o seu Blob; YouTube e Vimeo ficam pelo link deles
      const st = [];
      for (const [i, vd] of (p.videos || []).entries()) {
        const t = (p.videos.length > 1 ? `Vídeo ${i + 1}` : 'Vídeo');
        if (vd.tipo !== 'arquivo') { st.push({ t, v: vd.v, i: vd.i || fotos.fr }); continue; }
        if (!seguro(vd.v)) continue;
        try {
          const { buf, tipo } = await baixar(vd.v, 'video');
          if (!/^video\/(mp4|webm|quicktime)$/.test(tipo)) throw new Error('formato ' + tipo);
          st.push({ t, v: await guardarImagem(`videos/${k}/video-${i + 1}.${tipo.split('/')[1].replace('quicktime', 'mov')}`, buf, tipo) });
        } catch (e) { st.push({ t, v: vd.v }); avisos.push(`Vídeo ${i + 1} ficou pelo link da Franqueados Club (${e.message}).`); }
      }
      if (st.length) fotos.st = st;

      const { dados } = limparProduto({
        ...ficha, k, m: p.marca || ficha.m || 'Marca', n: p.nome, s: ficha.s || p.publico, t: ficha.t || p.concentracao,
        mls: tams.map(t => t.ml), p: precos, custo: tams.map(t => t.custo), esg: sem.length === tams.length ? 1 : sem,
        go: p.slug, ...fotos,
        ...(await categoriaPara({ nome: p.nome, marca: p.marca, categoria: p.categoria, perfume: true, padrao: { g: ficha.g || 'grife' } }) || {}),
      });
      const salvo = await salvarProduto(k, dados, { novo: true, ativo: c.mostrar === true && !!dados.fr });
      return responder(res, 200, { produto: { k: salvo.k, n: salvo.n, m: salvo.m }, avisos });
    }
    return responder(res, 400, { erro: 'Ação desconhecida.' });
  } catch (e) { return falha(res, e); }
}

const GLIFOS = 'cit (cítricos), flor (flores), fru (frutas), baga (bagas/cassis), pim (pimentas/açafrão), pau (canela/cravo), folha (folhas/ervas/patchouli/chá), ramo (raízes/vetiver/íris), anis (anis/estrela), cubo (açúcar/caramelo), vag (baunilha/fava), gota (resinas/âmbar/mel/bebidas), grao (café/cacau/amêndoa/tonka), tam (tâmara), mad (madeiras/couro/oud), nuv (almíscar/aldeídos/notas limpas)';
const ARABES = /lattafa|armaf|al wataniah|maison alhambra|fragrance world|afnan|rasasi|ajmal|al haramain|french avenue|orientica|paris corner|ard al|swiss arabian|khadlaj|zimaya|emper/i;
const NACIONAIS = /ciclo|natura|botic|eudora|o boticario|jequiti|avon|mahogany|phebo|granado/i;

async function montarFicha(p, avisos) {
  const tipo = ARABES.test(p.marca) ? 'arabe' : NACIONAIS.test(p.marca) ? 'nacional' : null;
  const basico = fichaSimples(p, tipo);
  if (CFG.mock || !process.env.OPENAI_API_KEY) { avisos.push('Ficha montada sem a OpenAI: confira notas e textos.'); return basico; }
  try {
    const prompt = `Você monta a ficha de um perfume para uma loja brasileira. Perfume: ${p.marca} ${p.nome} (${p.concentracao || 'perfume'}), público ${p.publico}.
Descrição do distribuidor (use SÓ estas notas, não invente outras):
"""${p.descricao.slice(0, 1600)}"""
Responda SÓ com um JSON neste formato:
{"t":"concentração e ano se souber, ex: Eau de Parfum, 2021","s":"Feminino|Masculino|Unissex","g":"grife|arabe|nacional","c":"#hex da cor principal do frasco","mono":true|false (true se o frasco for escuro),
"r":"resumo curto: 3 notas e 2-3 adjetivos, até 90 caracteres","d":"descrição em 1-2 frases, com suas palavras","q":"Para quem ... (uma frase)",
"a":[["acorde",0-100],...4 a 5 itens],"x":[["nota de topo","glifo","#hex"],...até 3],"y":[["nota de coração","glifo","#hex"]],"z":[["nota de fundo","glifo","#hex"]],
"u":{"Dia":0-5,"Noite":0-5,"Calor":0-5,"Frio":0-5},"v":{"Fixação":0-5,"Projeção":0-5}}
Glifos permitidos: ${GLIFOS}. Notas em português. Escreva os textos com suas palavras, sem copiar frases da descrição.${tipo ? ` O tipo é "${tipo}".` : ''}`;
    const content = [{ type: 'input_text', text: prompt }];
    if (p.fotos[0]) content.push({ type: 'input_image', image_url: p.fotos[0] });
    const r = await openai().responses.create({ model: CFG.visao, input: [{ role: 'user', content }] });
    const j = extrairJSON(r.output_text || '');
    if (!j || !Array.isArray(j.x)) throw new Error('resposta sem notas');
    return { ...basico, ...j, g: tipo || j.g || basico.g, mono: j.mono ? 1 : 0 };
  } catch (e) {
    avisos.push('A OpenAI não montou a ficha (' + e.message + '): ficou a versão básica, confira notas e textos.');
    return basico;
  }
}

// versão sem IA: tira as notas da frase "abre com ..., revela um coração de ... e termina em um fundo de ..."
function fichaSimples(p, tipo) {
  const d = p.descricao || '';
  const lista = t => String(t || '').split(/,| e /).map(x => x.trim().replace(/\.$/, '')).filter(x => x && x.length < 40).slice(0, 4);
  const topo = lista((d.match(/abre com ([^.]*?)(?:,\s*revela|\.|;)/i) || [])[1]);
  const cor = lista((d.match(/cora[çc][ãa]o de ([^.]*?)(?:\s+e termina|\.|;)/i) || [])[1]);
  const fundo = lista((d.match(/fundo (?:\w+ )?de ([^.]*?)(?:\.|;)/i) || [])[1]);
  const nt = (l, g, c) => l.map(n => [n.charAt(0).toUpperCase() + n.slice(1), g, c]);
  const frases = d.split(/(?<=\.)\s+/).filter(Boolean);
  return {
    t: p.concentracao, s: p.publico, g: tipo || 'grife', c: '#7a5a5f',
    r: [...topo, ...cor, ...fundo].slice(0, 3).join(', ') + '.',
    d: frases.slice(0, 2).join(' ').slice(0, 600), q: '',
    a: [['Perfume', 60]], x: nt(topo, 'cit', '#e6d24a'), y: nt(cor, 'flor', '#f4c6d6'), z: nt(fundo, 'mad', '#a8794a'),
    u: { Dia: 3, Noite: 3, Calor: 3, Frio: 3 }, v: { 'Fixação': 3, 'Projeção': 3 },
  };
}

// Procura o perfume na Franqueados Club (site do seu distribuidor, cujas fotos você pode usar)
// e devolve a foto em que aparece a caixa original, para servir de referência ao gerador.
async function fotoDaCaixa(nome, marca) {
  const go = await fotoGO(nome, marca).catch(e => ({ achou: false, motivo: e.message }));
  if (go.achou) return go;
  const web = await fotoWeb(nome, marca).catch(e => ({ achou: false, motivo: 'Busca na internet falhou: ' + e.message }));
  if (web.achou) return web;
  return { achou: false, motivo: `${go.motivo} ${web.motivo}`.trim() };
}

async function fotoGO(nome, marca) {
  if (!nome.trim()) return { achou: false, motivo: 'Sem o nome do perfume.' };
  const busca = await baixar(`https://${HOST_GO}/search/?q=${encodeURIComponent((nome + ' ' + marca).trim())}`);
  const alvo = [{ k: 'alvo', n: nome, m: marca }];
  let produto = null;
  for (const l of parseCategoria(busca).slice(0, 8)) {
    if (/decant|hidratante|body|pasta|kit|miniatura|sabonete|creme/i.test(l.slug)) continue;
    try { const p = parseProduto(await baixar(l.url), l.url); if (jaExiste(p, alvo)) { produto = p; break; } } catch { /* tenta o próximo */ }
  }
  if (!produto) return { achou: false, motivo: 'Não achei esse perfume na Franqueados Club.' };
  const fotos = produto.fotos.slice(0, 6);
  if (!fotos.length) return { achou: false, motivo: 'O produto na Franqueados Club não tem fotos.' };
  let indice = fotos.length > 1 ? 1 : -1;
  if (!CFG.mock && process.env.OPENAI_API_KEY) {
    try {
      const content = [{ type: 'input_text', text: `These are product photos of the perfume "${marca} ${nome}". Which photo shows its original retail BOX most clearly, with the front of the box visible (alone or next to the bottle)? Ignore lifestyle photos where the box is small or hidden. Answer ONLY with JSON: {"indice": number from 0 to ${fotos.length - 1}, or -1 if none shows the box}` },
        ...fotos.map(u => ({ type: 'input_image', image_url: u }))];
      const r = await openai().responses.create({ model: CFG.visao, input: [{ role: 'user', content }] });
      const j = extrairJSON(r.output_text || '');
      if (Number.isInteger(j?.indice)) indice = j.indice;
    } catch { /* fica com o palpite */ }
  }
  if (indice < 0 || !fotos[indice]) return { achou: false, motivo: 'Na Franqueados Club não tem uma foto com a caixa desse perfume.' };
  const { buf, tipo } = await baixar(fotos[indice], 'img');
  return { achou: true, fonte: produto.url, imagem: `data:${tipo};base64,${buf.toString('base64')}` };
}

// Sem a caixa na Franqueados Club: a OpenAI procura na internet (site da marca primeiro, depois outras lojas)
// uma foto da caixa original. A foto serve só de referência para o gerador; ela não é publicada na loja.
async function fotoWeb(nome, marca, oque = 'perfume') {
  if (CFG.mock || !process.env.OPENAI_API_KEY) return { achou: false, motivo: 'Sem a chave da OpenAI para buscar na internet.' };
  // 1) a IA pesquisa as PÁGINAS onde a caixa aparece (links diretos de imagem que ela inventa costumam não existir)
  const r = await openai().responses.create({
    model: CFG.visao, tools: [{ type: 'web_search' }],
    input: `Search the web for pages that show the ORIGINAL RETAIL BOX (packaging) of the ${oque} "${marca} ${nome}".
Prefer the brand's official website product page, then big retailers (Sephora, Beleza na Web, Época Cosméticos, Amazon, Mercado Livre, etc.).
Answer ONLY with JSON: {"paginas":[{"pagina":"https URL of the product page you actually found","imagem":"direct https image URL if you saw one, else empty"}]} with up to 6 items, best first.`,
  });
  const j = extrairJSON(r.output_text || '') || {};
  const seg = u => (u && seguro(u) ? new URL(String(u)).toString() : '');
  const L = (j.paginas || j.imagens || []).map(x => ({ pagina: seg(x?.pagina), imagem: seg(x?.imagem || x?.url) })).filter(x => x.pagina || x.imagem).slice(0, 6);
  if (!L.length) return { achou: false, motivo: 'Não achei nenhuma página com a caixa deste produto na internet.' };
  // 2) junta candidatos: a imagem indicada e as imagens de destaque de cada página (og:image, JSON-LD, imagens grandes)
  const H = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36', 'Accept-Language': 'pt-BR,pt;q=0.9' };
  const cand = [];
  const poe = (u, pagina) => { const x = seg(u); if (x && !cand.some(c => c.url === x) && !/sprite|logo|icon|banner|placeholder|\.svg|\.gif/i.test(x)) cand.push({ url: x, pagina }); };
  await Promise.all(L.map(async x => {
    if (x.imagem) poe(x.imagem, x.pagina || x.imagem);
    if (!x.pagina) return;
    try {
      const ctl = AbortSignal.timeout(12000);
      const p = await fetch(x.pagina, { headers: { ...H, Accept: 'text/html' }, redirect: 'follow', signal: ctl });
      if (!p.ok) return;
      const h = (await p.text()).slice(0, 800000), base = p.url || x.pagina;
      const abs = u => { try { return new URL(String(u).replace(/&amp;/g, '&').trim(), base).toString(); } catch { return ''; } };
      for (const m of h.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*content=["']([^"']+)["']/gi)) poe(abs(m[1]), x.pagina);
      for (const m of h.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/gi)) poe(abs(m[1]), x.pagina);
      for (const m of h.matchAll(/"image"\s*:\s*(\[[^\]]{0,2000}\]|"[^"]+")/g)) { try { [].concat(JSON.parse(m[1])).slice(0, 4).forEach(u => poe(abs(typeof u === 'string' ? u : u?.url), x.pagina)); } catch {} }
      let n = 0; for (const m of h.matchAll(/<img[^>]+(?:data-zoom-image|data-large|data-src|src)=["']([^"']+\.(?:jpe?g|png|webp)(?:\?[^"']*)?)["']/gi)) { if (n++ > 8) break; poe(abs(m[1]), x.pagina); }
    } catch { /* página fora do ar ou bloqueada: segue */ }
  }));
  if (!cand.length) return { achou: false, motivo: 'Achei páginas com o produto, mas não consegui ler as fotos delas.' };
  // 3) baixa as primeiras que forem imagem de verdade
  const baixadas = [];
  for (const c of cand.slice(0, 16)) {
    try {
      const x = await fetch(c.url, { headers: { ...H, Accept: 'image/avif,image/webp,image/*', Referer: c.pagina || c.url }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
      const tipo = (x.headers.get('content-type') || '').split(';')[0];
      if (!x.ok || !/^image\/(jpeg|png|webp)$/.test(tipo)) continue;
      const buf = Buffer.from(await x.arrayBuffer());
      if (buf.length < 8000 || buf.length > 3.5e6) continue;
      baixadas.push({ ...c, tipo, buf, dataUrl: `data:${tipo};base64,${buf.toString('base64')}` });
      if (baixadas.length >= 5) break;
    } catch { /* tenta a próxima */ }
  }
  if (!baixadas.length) return { achou: false, motivo: 'Achei fotos da caixa, mas os sites não deixaram baixar.' };
  // 4) a IA confere qual foto mostra mesmo a caixa DESTE produto
  let indice = 0;
  try {
    const content = [{ type: 'input_text', text: `Which photo shows the original retail box (packaging) of "${marca} ${nome}" most clearly, front visible? It must be this exact product. Answer ONLY with JSON: {"indice": number from 0 to ${baixadas.length - 1}, or -1 if none shows the box}` },
      ...baixadas.map(b => ({ type: 'input_image', image_url: b.dataUrl }))];
    const v = await openai().responses.create({ model: CFG.visao, input: [{ role: 'user', content }] });
    const jj = extrairJSON(v.output_text || '');
    if (Number.isInteger(jj?.indice)) indice = jj.indice;
  } catch { /* fica com a primeira */ }
  if (indice < 0 || !baixadas[indice]) return { achou: false, motivo: 'As fotos que achei na internet não mostravam a caixa deste produto.' };
  // 5) guarda no armazenamento da loja e devolve só o link (resposta pequena; o painel baixa de lá)
  const b = baixadas[indice];
  let url = '';
  try { url = await guardarImagem(`caixas/${semAcento(`${marca} ${nome}`).replace(/ /g, '-').slice(0, 60) || 'caixa'}-${Date.now()}.${b.tipo.split('/')[1].replace('jpeg', 'jpg')}`, b.buf, b.tipo); } catch { /* sem armazenamento: manda a imagem direto */ }
  return { achou: true, fonte: b.pagina || b.url, url, ...(url ? {} : { imagem: b.dataUrl }) };
}

// ===== fotos do produto na internet (para o gerador): o máximo possível sem IA =====
// 1) Franqueados Club (grátis, sem IA); 2) se faltar, UMA busca curta na web (pouco texto, contexto baixo);
// 3) as fotos saem das páginas encontradas (og:image / JSON-LD), sem conferir com IA: você escolhe na tela.
const FWC = new Map();
async function fotosProduto(nome, marca) {
  const chaveC = semAcento(`${marca} ${nome}`); if (FWC.has(chaveC)) return FWC.get(chaveC);
  const H = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36', 'Accept-Language': 'pt-BR,pt;q=0.9' };
  const seg = u => (u && seguro(u) ? new URL(String(u)).toString() : '');
  const out = []; const poe = (u, pagina, fonte) => { const x = seg(u); if (x && out.length < 12 && !out.some(c => c.url === x) && !/sprite|logo|icon|banner|placeholder|avatar|\.svg|\.gif/i.test(x)) out.push({ url: x, pagina, fonte }); };
  // 1) Franqueados Club
  try {
    const busca = await baixar(`https://${HOST_GO}/search/?q=${encodeURIComponent(`${nome} ${marca}`.trim())}`), alvo = [{ k: 'alvo', n: nome, m: marca }];
    for (const l of parseCategoria(busca).slice(0, 5)) { try { const p = parseProduto(await baixar(l.url), l.url); if (jaExiste(p, alvo)) { p.fotos.slice(0, 6).forEach(u => poe(u, l.url, 'Franqueados Club')); break; } } catch { /* próximo */ } }
  } catch { /* GO fora do ar */ }
  let paginas = [];
  if (out.length < 3 && !CFG.mock && process.env.OPENAI_API_KEY) {
    const pede = extra => openai().responses.create({ model: process.env.OPENAI_SEARCH_MODEL || CFG.visao, tools: [{ type: 'web_search', ...extra }], max_output_tokens: 350,
      input: `Find up to 5 product pages (official brand site or big retailers) for "${marca} ${nome}". Reply only JSON: {"p":["https://..."]}` });
    let r; try { r = await pede({ search_context_size: 'low' }); } catch { r = await pede({}); }
    const j = extrairJSON(r.output_text || '') || {};
    paginas = [].concat(j.p || j.paginas || []).map(x => seg(typeof x === 'string' ? x : x?.pagina)).filter(Boolean).slice(0, 5);
  }
  await Promise.all(paginas.map(async pg => {
    try {
      const p = await fetch(pg, { headers: { ...H, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(10000) }); if (!p.ok) return;
      const h = (await p.text()).slice(0, 800000), base = p.url || pg, fonte = new URL(base).hostname.replace(/^www\./, '');
      const abs = u => { try { return new URL(String(u).replace(/&amp;/g, '&').trim(), base).toString(); } catch { return ''; } };
      for (const m of h.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*content=["']([^"']+)["']/gi)) poe(abs(m[1]), pg, fonte);
      for (const m of h.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/gi)) poe(abs(m[1]), pg, fonte);
      for (const m of h.matchAll(/"image"\s*:\s*(\[[^\]]{0,2000}\]|"[^"]+")/g)) { try { [].concat(JSON.parse(m[1])).slice(0, 4).forEach(u => poe(abs(typeof u === 'string' ? u : u?.url), pg, fonte)); } catch {} }
    } catch { /* página bloqueada */ }
  }));
  const res = out.length ? { achou: true, fotos: out } : { achou: false, motivo: paginas.length ? 'Achei páginas do produto, mas elas não deixam ler as fotos.' : 'Não achei fotos deste produto. Confira a marca e o nome.' };
  if (out.length) { FWC.set(chaveC, res); if (FWC.size > 200) FWC.delete(FWC.keys().next().value); }
  return res;
}
// baixa a foto escolhida (só https e só imagem) e devolve para o gerador
async function baixarFoto(u) {
  const x = seguro(u) ? String(u) : ''; if (!x) throw Object.assign(new Error('Link de foto inválido.'), { status: 400 });
  const r = await fetch(x, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36', Accept: 'image/avif,image/webp,image/*', Referer: new URL(x).origin + '/' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
  const tipo = (r.headers.get('content-type') || '').split(';')[0];
  if (!r.ok || !/^image\/(jpeg|png|webp|avif)$/.test(tipo)) throw Object.assign(new Error('O site não deixou baixar essa foto. Escolha outra.'), { status: 422 });
  const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 3e6) throw Object.assign(new Error('Foto grande demais. Escolha outra.'), { status: 422 });
  return { imagem: `data:${tipo};base64,${buf.toString('base64')}` };
}

// roda as tarefas com no máximo n ao mesmo tempo, guardando a ordem
async function emParalelo(lista, n, fn) {
  const saida = new Array(lista.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (i < lista.length) { const j = i++; try { saida[j] = { url: await fn(lista[j], j) }; } catch (e) { saida[j] = { erro: e.message }; } }
  }));
  return saida;
}

// só links https de sites públicos (nada de endereços internos)
function seguro(u) {
  try {
    const x = new URL(String(u));
    if (x.protocol !== 'https:') return false;
    const h = x.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^[\d.]+$/.test(h) || h.includes(':')) return false;
    return true;
  } catch { return false; }
}

// Preenche SÓ o custo de um produto já cadastrado, com os valores da Franqueados Club.
// Não mexe em preço, fotos, textos nem estoque. Roda só quando o dono clica no botão do painel.
async function puxarCusto(k) {
  const lido = await lerProduto(k);
  if (!lido) return { ok: false, motivo: 'Produto não encontrado.' };
  const { ativo, ordem, atualizado, ...atual } = lido;
  let tamanhos = null, fonte = '';
  if (CFG.mock) { tamanhos = (atual.mls || []).map((ml, i) => ({ ml, custo: Math.round((atual.p?.[i] || 0) * 0.62 * 100) / 100 })); fonte = 'mock'; }
  else {
    const busca = await baixar(`https://${HOST_GO}/search/?q=${encodeURIComponent((atual.n + ' ' + (atual.m || '')).trim())}`);
    const links = parseCategoria(busca).filter(l => !/decant|hidratante|body|pasta|kit|miniatura|sabonete|creme|refil/i.test(l.slug)).slice(0, 8);
    links.sort((a, b) => (b.slug === atual.go) - (a.slug === atual.go));
    for (const l of links) {
      try {
        const p = parseProduto(await baixar(l.url), l.url);
        if (p.tamanhos.length && (l.slug === atual.go || jaExiste(p, [atual]))) { tamanhos = p.tamanhos; fonte = p.url; break; }
      } catch { /* tenta o próximo */ }
    }
  }
  if (!tamanhos) return { ok: false, motivo: 'Não achei esse perfume na Franqueados Club.' };
  const custo = (atual.mls || []).map(ml => (tamanhos.find(t => t.ml === ml) || {}).custo || 0);
  if (!custo.some(Boolean)) return { ok: false, motivo: 'Achei o perfume, mas nenhum tamanho bate com os da loja.', fonte };
  const { dados } = limparProduto({ ...atual, custo });
  await salvarProduto(k, dados);
  return { ok: true, custo, fonte, faltou: (atual.mls || []).filter((m, i) => !custo[i]) };
}
export default comVitrine(handler);
