import { CFG, openai, exigeAdmin, lerCorpo, responder, falha, extrairJSON } from '../lib/comum.js';
import { listarProdutos, lerProduto, salvarProduto } from '../lib/banco.js';
import { limparProduto } from '../lib/produto.js';
import { guardarImagem } from '../lib/imagens.js';
import { urlValida, parseCategoria, parseProduto, jaExiste, baixar, semAcento } from '../lib/go.js';

// Importar da Franqueados Club (GO), só com senha.
// {acao:'listar', url}   -> lê a página da categoria e devolve os produtos, marcando os que já existem
// {acao:'importar', url} -> cadastra UM produto (oculto), com fotos, preço sugerido e custo
// A trava contra duplicados roda aqui no servidor: produto que já existe nunca é importado.
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Use POST.' });
    if (!exigeAdmin(req, res)) return;
    const c = await lerCorpo(req);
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

      // fotos: a 1ª é o frasco, a 2ª costuma ser com a caixa
      const fotos = {};
      for (const [campo, u] of [['fr', p.fotos[0]], ['cf', p.fotos[1]]]) {
        if (!u) continue;
        try { const { buf, tipo } = await baixar(u, 'img'); fotos[campo] = await guardarImagem(`produtos/${k}/${campo}.${tipo.split('/')[1] || 'webp'}`, buf, tipo); }
        catch (e) { avisos.push(`Foto ${campo === 'fr' ? 'principal' : 'com a caixa'} não veio: ${e.message}`); }
      }

      const { dados } = limparProduto({
        ...ficha, k, m: p.marca || ficha.m || 'Marca', n: p.nome, s: ficha.s || p.publico, t: ficha.t || p.concentracao,
        mls: tams.map(t => t.ml), p: precos, custo: tams.map(t => t.custo), esg: sem.length === tams.length ? 1 : sem,
        go: p.slug, ...fotos,
      });
      const salvo = await salvarProduto(k, dados, { novo: true, ativo: false });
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
