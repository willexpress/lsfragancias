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
  if (!nome) nome = ent((h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '').replace(/<[^>]+>/g, '').trim();
  if (!marca) { const mb = h.match(/type:\s*"product",\s*data:\s*\{\s*product:\s*\{[\s\S]{0,300}?"brand":\s*"([^"]*)"/); if (mb) { try { marca = JSON.parse('"' + mb[1] + '"'); } catch { marca = mb[1]; } } }
  // galeria
  const fotos = [];
  for (const m of h.matchAll(/js-product-slide[^"]*"[^>]*data-image-position="(\d+)"([\s\S]*?)<\/a>/g)) {
    const im = m[2].match(/data-zoom=["']([^"']+)["']/) || m[2].match(/(?:data-srcset|srcset)=["']([^"']+)["']/) || m[2].match(/\ssrc=["'](\/\/[^"']+|https:[^"']+)["']/);
    if (im) { const u = img1024(im[1].split(',').pop()); if (!fotos.includes(u)) fotos.push(u); }
  }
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
  const publico = /feminino/i.test(titulo) ? 'Feminino' : /masculino/i.test(titulo) ? 'Masculino' : 'Unissex';
  return { url, slug: url.replace(/\/$/, '').split('/').pop(), titulo, nome: n, marca, concentracao: conc, publico, tamanhos, sugeridos, fotos, descricao };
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
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (LS Fragancias importador)', Accept: tipo === 'text' ? 'text/html' : 'image/*' }, redirect: 'follow' });
  if (!r.ok) throw Object.assign(new Error(`A Franqueados Club respondeu ${r.status} em ${url}`), { status: 502 });
  return tipo === 'text' ? r.text() : { buf: Buffer.from(await r.arrayBuffer()), tipo: (r.headers.get('content-type') || 'image/webp').split(';')[0] };
}
