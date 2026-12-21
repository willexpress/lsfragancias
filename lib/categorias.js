// Liga cada produto importado (ERP ou Franqueados Club GO) a uma categoria da loja, sozinho.
// Ordem: 1) categoria do painel com o mesmo nome da categoria de origem; 2) palavras/marcas de cada categoria
// (com busca automática para árabe, nicho, grife, nacional e perfume); 3) a própria categoria de origem.
import { lerConfig } from './banco.js';

const PRE = {arabe:'arab,lattafa,armaf,al wataniah,maison alhambra,fragrance world,afnan,rasasi,ajmal,al haramain,french avenue,orientica,paris corner,swiss arabian,zimaya,ard al zaafaran,khadlaj,emper,arabiyat,asdaaf,nabeel,al rehab,riiffs,gulf orchid,maison asrar,fakhar,khamrah,club de nuit,hawas,bade\'e al oud,yara',nicho:'nicho,niche,xerjoff,creed,parfums de marly,kurkdjian,initio,kilian,amouage,nishane,roja,byredo,le labo,mancera,montale,tiziana terenzi,nasomatto,memo paris,frederic malle,maison margiela,replica,diptyque,penhaligon,clive christian,bond no,ormonde jayne,serge lutens,orto parisi,sospiro,boadicea,electimuss,matiere premiere,juliette has a gun,ex nihilo,louis vuitton,atelier cologne',grife:'dior,chanel,armani,yves saint laurent,ysl,carolina herrera,paco rabanne,rabanne,prada,versace,dolce,gabbana,valentino,lancome,givenchy,hugo boss,boss,azzaro,jean paul gaultier,gaultier,calvin klein,montblanc,burberry,gucci,bvlgari,bulgari,hermes,cartier,tommy hilfiger,ralph lauren,lacoste,mugler,thierry mugler,kenzo,davidoff,narciso rodriguez,marc jacobs,viktor,coach,jimmy choo,ferragamo,moschino,diesel,antonio banderas,banderas,britney,ariana grande,nina ricci,issey miyake,guerlain,tom ford,mercedes',nacional:'natura,boticario,o boticario,eudora,ciclo,jequiti,avon,mahogany,phebo,granado,quem disse berenice,lojas rede,água de cheiro,agua de cheiro,hinode,racco,mary kay,up essencia,inspira',perfume:'perfume,eau de parfum,eau de toilette,eau de cologne,parfum,edp,edt,elixir,colonia,body splash,extrait'};
const sa = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slug = s => sa(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
const tipoDe = y => { const s = sa(y.n + ' ' + (y.pal || '')); const k = ['arabe', 'nicho', 'grife', 'nacion'].find(k => s.includes(k)) || (s.includes('perfum') ? 'perfume' : ''); return k === 'nacion' ? 'nacional' : k; };
export const palavrasDe = y => { const k = tipoDe(y); return [...String(y.pal || '').split(','), ...(k ? PRE[k].split(',') : [])].map(w => sa(w).trim()).filter(w => w.length > 1); };
const ehPerfumeCat = y => !!tipoDe(y);

export async function categoriaPara({ nome = '', marca = '', categoria = '', perfume = false, padrao = null }) {
  let cats = [];
  try { cats = ((await lerConfig()).cats || []).filter(y => !y.off || true); } catch { cats = []; }
  const nm = sa(nome + ' ' + marca), cs = sa(categoria).trim(), cg = slug(categoria);
  // 1) mesmo nome (ou código) da categoria de origem
  let geral = null;
  if (cs) { const y = cats.find(y => sa(y.n).trim() === cs || y.h === cg); if (y && perfume && tipoDe(y) === 'perfume') geral = y; else if (y && (!perfume || ehPerfumeCat(y))) return { g: y.h, gn: y.n }; }
  // 2) palavras e marcas (perfume só vai para categoria de perfume; maquiagem nunca vai para categoria de perfume)
  const ok = y => (perfume ? ehPerfumeCat(y) : !ehPerfumeCat(y) || String(y.pal || '').trim()) && palavrasDe(y).some(w => nm.includes(w));
  const esp = cats.filter(y => tipoDe(y) && tipoDe(y) !== 'perfume'), ger = cats.filter(y => !esp.includes(y));
  const y = (perfume ? [...esp, ...ger] : cats).find(ok);
  if (y) return { g: y.h, gn: y.n };
  if (geral) return { g: geral.h, gn: geral.n };
  // 3) a categoria de origem vira a categoria (aparece sozinha no painel e na loja)
  if (padrao) return padrao;
  if (cs && !perfume) return { g: cg, gn: String(categoria).trim().slice(0, 40) };
  return null;
}

// público do perfume pelo campo do ERP ou pelo nome (feminino/fem/lady/pour femme… ; masculino/masc/homme/for men…)
export function generoDe(texto = '', e = {}) {
  const f0 = String(e?.genero || e?.publico || e?.sexo || e?.gender || '').toLowerCase();
  if (/fem|mulher|women|woman|her/.test(f0)) return 'Feminino';
  if (/masc|homem|men|man|him/.test(f0)) return 'Masculino';
  if (/uni/.test(f0)) return 'Unissex';
  const t = ' ' + String(texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ') + ' ';
  const fem = / (feminino|feminina|fem|femme|pour femme|woman|women|for her|her|lady|ladies|girl|mulher|ela) /.test(t);
  const mas = / (masculino|masculina|masc|homme|pour homme|men|man|for him|him|mr|boy|homem|ele|gentleman) /.test(t);
  if (/ unissex | unisex /.test(t) || (fem && mas)) return 'Unissex';
  return fem ? 'Feminino' : mas ? 'Masculino' : 'Unissex';
}
