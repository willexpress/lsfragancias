// Confere e limpa um produto antes de gravar no banco.
const txt = (v, max = 400) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);
const url = v => { const s = String(v || '').trim(); return /^(https:\/\/|\/)[^\s"'<>]+$/.test(s) ? s.slice(0, 600) : ''; };
const num = (v, min = 0, max = 1e6) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0; };
const cor = v => /^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v) : '#7a5a5f';
const GLIFOS = ['cit', 'flor', 'baga', 'pim', 'pau', 'folha', 'ramo', 'anis', 'cubo', 'vag', 'gota', 'grao', 'tam', 'mad', 'fru', 'nuv'];
const notas = a => (Array.isArray(a) ? a : []).slice(0, 8).map(n => [txt(n?.[0], 40), GLIFOS.includes(n?.[1]) ? n[1] : 'gota', cor(n?.[2])]).filter(n => n[0]);
export const GENEROS = ['Feminino', 'Masculino', 'Unissex'];
export const TIPOS = ['grife', 'arabe', 'nacional'];

export function limparProduto(p = {}) {
  const k = String(p.k || '').toLowerCase().trim();
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(k)) throw Object.assign(new Error('Código do produto inválido: use só letras minúsculas, números e traço (ex.: yara-candy).'), { status: 400 });
  const m = txt(p.m, 60), n = txt(p.n, 80);
  if (!m || !n) throw Object.assign(new Error('Preencha a marca e o nome.'), { status: 400 });
  const mls = (Array.isArray(p.mls) ? p.mls : []).map(x => Math.round(num(x, 1, 1000))).filter(Boolean);
  const pr = (Array.isArray(p.p) ? p.p : []).map(x => Math.round(num(x, 0, 100000) * 100) / 100);
  if (!mls.length || mls.length !== pr.length || pr.some(x => !x)) throw Object.assign(new Error('Cada tamanho precisa de um preço.'), { status: 400 });
  if (new Set(mls).size !== mls.length) throw Object.assign(new Error('Há tamanhos repetidos.'), { status: 400 });
  // ordena por tamanho, levando o preço junto
  const par = mls.map((ml, i) => [ml, pr[i]]).sort((a, b) => a[0] - b[0]);
  const custo = Array.isArray(p.custo) ? p.custo.slice(0, mls.length).map(x => Math.round(num(x, 0, 100000) * 100) / 100) : undefined;
  let esg = p.esg === 1 || p.esg === true ? 1 : (Array.isArray(p.esg) ? p.esg.map(Number).filter(x => mls.includes(x)) : []);
  if (Array.isArray(esg) && esg.length === mls.length) esg = 1;
  const dados = {
    m, n, c: cor(p.c), g: String(p.g || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'grife', ...(String(p.gn || '').trim() ? { gn: String(p.gn).replace(/[<>]/g, '').trim().slice(0, 40) } : {}), s: GENEROS.includes(p.s) ? p.s : 'Unissex',
    t: txt(p.t, 80), mls: par.map(x => x[0]), p: par.map(x => x[1]),
    r: txt(p.r, 160), d: txt(p.d, 1200), q: txt(p.q, 300),
    a: (Array.isArray(p.a) ? p.a : []).slice(0, 6).map(x => [txt(x?.[0], 30), Math.round(num(x?.[1], 0, 100))]).filter(x => x[0]),
    x: notas(p.x), y: notas(p.y), z: notas(p.z),
    u: Object.fromEntries(['Dia', 'Noite', 'Calor', 'Frio'].map(c => [c, Math.round(num(p.u?.[c], 0, 5))])),
    v: Object.fromEntries(['Fixação', 'Projeção'].map(c => [c, Math.round(num(p.v?.[c], 0, 5))])),
  };
  if (esg === 1 || esg.length) dados.esg = esg;
  if (custo && custo.some(Boolean)) dados.custo = custo;
  // peso (gramas) e medidas da embalagem [altura, largura, comprimento] em cm, para o frete
  const pe = Math.round(num(p.pe, 0, 100000)); if (pe) dados.pe = pe;
  // altura real do frasco/produto em cm (sem caixa): deixa a vitrine da home na proporção real
  const hf = Math.round(num(p.hf, 0, 60) * 10) / 10; if (hf) dados.hf = hf;
  if (Array.isArray(p.dm)) { const dm = [0, 1, 2].map(i => Math.round(num(p.dm[i], 0, 500) * 10) / 10); if (dm.some(Boolean)) dados.dm = dm; }
  for (const f of ['fr', 'cf', 'cxi', 'desenho', 'ocd', 'ocm', 'camp']) { const u = url(p[f]); if (u) dados[f] = u; }
  // mais fotos do produto (as importadas da GO), na galeria da página
  const fx = (Array.isArray(p.fx) ? p.fx : []).map(url).filter(Boolean).slice(0, 12);
  if (fx.length) dados.fx = fx;
  // stories: vídeos (ou fotos) que o dono sobe; stOff: stories automáticos que ele tirou
  const st = (Array.isArray(p.st) ? p.st : []).slice(0, 12).map(x => { const v = url(x?.v), i = url(x?.i); return v || i ? { t: txt(x?.t, 40) || 'Vídeo', ...(v ? { v } : {}), ...(i ? { i } : {}) } : null; }).filter(Boolean);
  if (st.length) dados.st = st;
  const off = (Array.isArray(p.stOff) ? p.stOff : []).map(x => String(x).replace(/[^a-z0-9-]/gi, '').slice(0, 40)).filter(Boolean).slice(0, 40);
  if (off.length) dados.stOff = [...new Set(off)];
  // decant: dc = [preço 5 ml, preço 10 ml] (0 = usa o padrão das Configurações); dcOff = não vende decant
  if (Array.isArray(p.dc)) { const dc = [0, 1].map(i => Math.round(num(p.dc[i], 0, 100000) * 100) / 100); if (dc.some(Boolean)) dados.dc = dc; }
  if (p.dcOff) dados.dcOff = 1;
  if (p.mono) dados.mono = 1;
  if (p.go) dados.go = txt(p.go, 120);
  if (p.erp) dados.erp = txt(p.erp, 80);
  if (!dados.a.length) dados.a = [['Perfume', 60]];
  return { k, dados };
}
