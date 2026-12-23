import { generoDe } from './categorias.js';
// Leitura das páginas da Franqueados Club (GO). Só lê o que está público no site deles.
export const HOST = 'franqueadosclubgo.com.br';

const ent = s => String(s || '')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const texto = html => ent(String(html || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
export const semAcento = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function urlValida(u) {
  try {
    const x = new URL(String(u).trim());
    if (x.protocol !== 'https:' || x.hostname.replace(/^www\./, '') !== HOST) return null;
    // página da categoria: a GO usa /categoria/page/2/. Aceita também /categoria/2, ?page=2 e ?pagina=2
    const pg = x.searchParams.get('page') || x.searchParams.get('pagina');
    if (!/^\/produtos\//.test(x.pathname)) {
      const m = x.pathname.match(/^(\/.+?)\/(?:page\/)?(\d{1,3})\/?$/);
      if (m) x.pathname = +m[2] > 1 ? `${m[1]}/page/${+m[2]}/` : `${m[1]}/`;
      else if (pg && +pg > 1) x.pathname = x.pathname.replace(/\/?$/, '/') + `page/${+pg}/`;
      x.searchParams.delete('page'); x.searchParams.delete('pagina');
    }
    return x.toString();
  } catch { return null; }
}

// links de produtos de uma página de categoria
export function parseCategoria(html) {
  const vistos = new Set(), lista = [];
  for (const m of String(html).matchAll(/href="(?:https?:\/\/[^"/]+)?(\/produtos\/([a-z0-9-]+)\/?)(?:\?[^"]*)?"/gi)) {
    const slug = m[2].toLowerCase();
    if (!slug || vistos.has(slug)) continue;
    vistos.add(slug); lista.push({ slug, url: `https://${HOST}/produtos/${slug}/` });
  }
  return lista;
}

const img1024 = u => {
  let s = ent(u).trim().split(/\s+/)[0];
  if (s.startsWith('//')) s = 'https:' + s;
  return s.replace(/-\d+-\d+\.(webp|jpg|jpeg|png)(\?.*)?$/i, '-1024-1024.$1');
};

// dados de uma página de produto
export function parseProduto(html, url) {
  const h = String(html);
  // variantes (tamanhos, custo, estoque): o primeiro data-variants da página é o do produto
  let variantes = [];
  const mv = h.match(/data-variants="([^"]*)"/) || h.match(/data-variants='([^']*)'/);
  if (mv) { try { variantes = JSON.parse(ent(mv[1])); } catch { variantes = []; } }
  const tamanhos = variantes.map(v => ({ ml: parseInt(String(v.option0 || '').replace(/\D/g, ''), 10) || null, custo: Number(v.price_number) || 0, disponivel: !!v.available, imagem: v.image_url ? img1024(v.image_url) : null }))
    .filter(t => t.ml);
  // JSON-LD do produto desta página (a página tem outros, de produtos relacionados)
  let nome = '', marca = '';
  for (const m of h.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      if (j['@type'] === 'Product' && (!j.mainEntityOfPage?.['@id'] || j.mainEntityOfPage['@id'].replace(/\/$/, '') === url.replace(/\/$/, ''))) { nome = j.name || nome; marca = j.brand?.name || marca; break; }
    } catch { /* ignora */ }
  }
  // categoria do produto na Franqueados Club (trilha "Início > Categoria > Produto")
  let categoria = '';
  for (const m of h.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try { const j = JSON.parse(m[1]); const L = (j['@type'] === 'BreadcrumbList' ? j.itemListElement : null) || []; const ns = L.map(x => String(x?.name || x?.item?.name || '').trim()).filter(Boolean).filter(x => !/^(in[íi]cio|home|loja)$/i.test(x)); if (ns.length > 1) { categoria = ns[ns.length - 2]; break; } if (ns.length === 1 && ns[0] !== nome) { categoria = ns[0]; break; } } catch { /* ignora */ }
  }
  if (!categoria) { const cr = [...h.matchAll(/class="[^"]*crumb[^"]*"[^>]*>([\s\S]*?)<\/(?:a|span)>/g)].map(m => ent(m[1].replace(/<[^>]+>/g, '')).trim()).filter(x => x && !/^(in[íi]cio|home)$/i.test(x)); if (cr.length > 1) categoria = cr[cr.length - 2]; }
  if (!nome) nome = ent((h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '').replace(/<[^>]+>/g, '').trim();
  if (!marca) { const mb = h.match(/type:\s*"product",\s*data:\s*\{\s*product:\s*\{[\s\S]{0,300}?"brand":\s*"([^"]*)"/); if (mb) { try { marca = JSON.parse('"' + mb[1] + '"'); } catch { marca = mb[1]; } } }
  // galeria
  const fotos = [];
  for (const m of h.matchAll(/js-product-slide[^"]*"[^>]*data-image-position="(\d+)"([\s\S]*?)<\/a>/g)) {
    const im = m[2].match(/data-zoom=["']([^"']+)["']/) || m[2].match(/(?:data-srcset|srcset)=["']([^"']+)["']/) || m[2].match(/\ssrc=["'](\/\/[^"']+|https:[^"']+)["']/);
    if (im) { const u = img1024(im[1].split(',').pop()); if (!fotos.includes(u)) fotos.push(u); }
  }
  // as fotos das variantes (tamanhos) também entram, e as vazias ficam de fora
  for (const t of tamanhos) if (t.imagem && !fotos.includes(t.imagem)) fotos.push(t.imagem);
  if (!fotos.length) { const og = h.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i); if (og) fotos.push(img1024(og[1])); }
  const fotosOk = fotos.filter(u => /^https:\/\//.test(u) && !/placeholder|no-photo|sem-foto/i.test(u)).slice(0, 15);
  fotos.length = 0; fotos.push(...fotosOk);
  // vídeos do produto (só da parte de cima da página, antes dos produtos relacionados)
  const fimProduto = h.search(/js-related|related-products|produtos relacionados|voc[êe] tamb[ée]m pode gostar/i);
  const area = fimProduto > 0 ? h.slice(0, fimProduto) : h;
  const videos = [];
  const pV = v => { if (v && !videos.some(x => x.v === v.v)) videos.push(v); };
  for (const m of area.matchAll(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|shorts\/|v\/)|youtu\.be\/)([\w-]{11})/gi)) pV({ tipo: 'youtube', v: `https://www.youtube.com/embed/${m[1]}`, i: `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg` });
  for (const m of area.matchAll(/(?:player\.vimeo\.com\/video\/|vimeo\.com\/)(\d{6,12})/gi)) pV({ tipo: 'vimeo', v: `https://player.vimeo.com/video/${m[1]}` });
  for (const m of area.matchAll(/(?:https?:)?\/\/[^"'\s<>()]+?\.(?:mp4|webm|mov)(?:\?[^"'\s<>()]*)?/gi)) pV({ tipo: 'arquivo', v: (m[0].startsWith('//') ? 'https:' : '') + ent(m[0]).replace(/^http:/, 'https:') });
  // descrição e preços sugeridos
  const i = h.indexOf('product-description');
  const desc = i >= 0 ? texto(h.slice(h.indexOf('>', i) + 1, i + 30000)) : '';
  const sugeridos = {};
  const blocoSug = (desc.match(/Pre[çc]o Sugerido([\s\S]*?)Descri[çc][ãa]o/i) || [])[1] || desc;
  for (const m of blocoSug.matchAll(/(\d+)\s*ml\s*R\$\s*([\d.]+,\d{2})/gi)) sugeridos[+m[1]] = Number(m[2].replace(/\./g, '').replace(',', '.'));
  let descricao = (desc.split(/Descri[çc][ãa]o\s*\n?/i)[1] || desc).split(/\n(Notas|Ficha|Informa[çc][õo]es|Dúvidas)/i)[0].trim().slice(0, 1800);
  // nome limpo, concentração e público a partir do título
  const titulo = nome;
  const base = titulo.split(/\s+-\s+/)[0];
  const conc = (base.match(/(Extrait de Parfum|Eau de Parfum|Eau de Toilette|Eau de Cologne|Deo Col[ôo]nia|Parfum|Elixir)/i) || [])[1] || '';
  let n = base;
  if (marca) n = n.replace(new RegExp('\\s*' + marca.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i'), ' ');
  if (conc) n = n.replace(new RegExp('\\s*' + conc + '.*$', 'i'), '');
  n = n.replace(/\s+/g, ' ').trim() || base;
  const publico = generoDe(titulo);
  return { categoria: categoria.slice(0, 60), url, slug: url.replace(/\/$/, '').split('/').pop(), titulo, nome: n, marca, concentracao: conc, publico, tamanhos, sugeridos, fotos, videos: videos.slice(0, 6), descricao };
}

// encontra um produto já cadastrado que seja o mesmo
export function jaExiste(item, produtos) {
  const porGo = produtos.find(p => p.go && p.go === item.slug);
  if (porGo) return porGo;
  const n = semAcento(item.nome), m = semAcento(item.marca);
  if (!n) return null;
  const mesmaMarca = p => !m || !p.m || semAcento(p.m) === m || semAcento(p.m).includes(m) || m.includes(semAcento(p.m));
  const iguais = produtos.filter(p => mesmaMarca(p) && semAcento(p.n) === n);
  if (iguais.length) return iguais[0];
  const parecidos = produtos.filter(p => mesmaMarca(p) && (semAcento(p.n).startsWith(n + ' ') || n.startsWith(semAcento(p.n) + ' ')));
  // "Fakhar Gold" x "Fakhar Gold Extrait": só conta se a diferença for concentração/versão
  const extra = /^(extrait|parfum|edp|edt|intense|elixir|eau de parfum|eau de toilette)$/;
  return parecidos.find(p => { const a = semAcento(p.n), b = n, d = (a.length > b.length ? a.slice(b.length) : b.slice(a.length)).trim(); return extra.test(d); }) || null;
}

export async function baixar(url, tipo = 'text') {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (LS Fragancias importador)', Accept: tipo === 'text' ? 'text/html' : tipo === 'video' ? 'video/*' : 'image/*' }, redirect: 'follow' });
  if (!r.ok) throw Object.assign(new Error(`A Franqueados Club respondeu ${r.status} em ${url}`), { status: 502 });
  if (tipo === 'text') return r.text();
  const tam = +r.headers.get('content-length') || 0;
  if (tipo === 'video' && tam > 45e6) throw Object.assign(new Error('vídeo grande demais para copiar'), { status: 413 });
  const buf = Buffer.from(await r.arrayBuffer());
  return { buf, tipo: (r.headers.get('content-type') || (tipo === 'video' ? 'video/mp4' : 'image/webp')).split(';')[0] };
}
