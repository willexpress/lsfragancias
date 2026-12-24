// Acesso ao banco de dados (Postgres da Neon, ligado pela Vercel).
// Aqui ficam só DADOS: produtos, pedidos e configurações da loja.
// O código nunca apaga nem reescreve dados sozinho: tabelas novas são criadas
// com "IF NOT EXISTS" e nada mais muda sem uma ação sua no painel.
import { neon } from '@neondatabase/serverless';

const url = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
export const temBanco = () => !!url() || process.env.BANCO_LOCAL !== undefined;

let consulta, pronto;
async function conectar() {
  if (consulta) return consulta;
  if (!url() && process.env.BANCO_LOCAL !== undefined) {
    // só para testar no computador: Postgres embutido (pacote pglite), sem servidor
    const mod = process.env.PGLITE_MOD || '@electric-sql/pglite';
    const { PGlite } = await import(mod);
    const db = new PGlite(process.env.BANCO_LOCAL || undefined);
    consulta = async (t, p) => (await db.query(t, p)).rows;
  } else {
    if (!url()) throw Object.assign(new Error('O banco de dados ainda não foi ligado na Vercel (falta DATABASE_URL).'), { status: 503 });
    const sql = neon(url());
    consulta = (t, p) => sql.query(t, p);
  }
  return consulta;
}

// marca o que mudou, para refazer a cópia da vitrine no Blob (lib/estatico.js)
export const VITRINE = { mudou: new Set() };
const MUDA = [[/\b(INTO|UPDATE|FROM)\s+produtos\b/i, 'produtos'], [/\b(INTO|UPDATE)\s+config\b/i, 'config'], [/\bUPDATE\s+avaliacoes\b/i, 'avaliacoes'], [/\bDELETE\s+FROM\s+avaliacoes\b/i, 'avaliacoes']];
async function q(texto, params = []) {
  if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(texto)) for (const [re, n] of MUDA) if (re.test(texto)) VITRINE.mudou.add(n);
  const c = await conectar();
  if (!pronto) pronto = criarTabelas(c).catch(e => { pronto = null; throw e; });
  await pronto;
  return c(texto, params);
}

async function criarTabelas(c) {
  await c(`CREATE TABLE IF NOT EXISTS produtos (
    k text PRIMARY KEY,
    dados jsonb NOT NULL,
    ordem integer NOT NULL DEFAULT 0,
    ativo boolean NOT NULL DEFAULT true,
    criado timestamptz NOT NULL DEFAULT now(),
    atualizado timestamptz NOT NULL DEFAULT now())`, []);
  await c(`CREATE TABLE IF NOT EXISTS pedidos (
    id bigserial PRIMARY KEY,
    codigo text UNIQUE NOT NULL,
    status text NOT NULL DEFAULT 'novo',
    cliente jsonb NOT NULL,
    itens jsonb NOT NULL,
    resumo jsonb NOT NULL DEFAULT '{}'::jsonb,
    total numeric(10,2) NOT NULL,
    obs text NOT NULL DEFAULT '',
    criado timestamptz NOT NULL DEFAULT now(),
    atualizado timestamptz NOT NULL DEFAULT now())`, []);
  await c(`CREATE TABLE IF NOT EXISTS config (
    chave text PRIMARY KEY,
    valor jsonb NOT NULL)`, []);
  // tabelas novas (só são criadas se ainda não existirem; nada existente muda)
  await c(`CREATE TABLE IF NOT EXISTS avaliacoes (
    id bigserial PRIMARY KEY, nome text NOT NULL, nota integer NOT NULL, texto text NOT NULL,
    foto text NOT NULL DEFAULT '', fone text NOT NULL DEFAULT '', codigo text NOT NULL DEFAULT '',
    compra boolean NOT NULL DEFAULT false, status text NOT NULL DEFAULT 'pendente',
    criado timestamptz NOT NULL DEFAULT now())`, []);
  await c(`CREATE TABLE IF NOT EXISTS avise (
    id bigserial PRIMARY KEY, k text NOT NULL, ml integer NOT NULL DEFAULT 0, nome text NOT NULL DEFAULT '',
    fone text NOT NULL, avisado boolean NOT NULL DEFAULT false, criado timestamptz NOT NULL DEFAULT now())`, []);
  await c(`CREATE TABLE IF NOT EXISTS avisos_push (
    id text PRIMARY KEY, dados jsonb NOT NULL, criado timestamptz NOT NULL DEFAULT now())`, []);
  await c(`CREATE TABLE IF NOT EXISTS carrinhos (
    fone text PRIMARY KEY, nome text NOT NULL DEFAULT '', itens jsonb NOT NULL, total numeric(10,2) NOT NULL DEFAULT 0,
    convertido boolean NOT NULL DEFAULT false, contatado boolean NOT NULL DEFAULT false,
    atualizado timestamptz NOT NULL DEFAULT now())`, []);
}

/* ---------- produtos ---------- */
const prod = r => ({ ...r.dados, k: r.k, ativo: r.ativo, ordem: r.ordem, atualizado: r.atualizado });

export async function listarProdutos({ todos = false } = {}) {
  const rows = await q(`SELECT k, dados, ordem, ativo, atualizado FROM produtos ${todos ? '' : 'WHERE ativo'} ORDER BY ordem, criado`);
  return rows.map(prod);
}
export async function lerProduto(k) {
  const rows = await q('SELECT k, dados, ordem, ativo, atualizado FROM produtos WHERE k = $1', [k]);
  return rows[0] ? prod(rows[0]) : null;
}
export async function contarProdutos() {
  return Number((await q('SELECT count(*)::int AS n FROM produtos'))[0].n);
}
export async function salvarProduto(k, dados, { novo = false, antigo = null, ativo } = {}) {
  if (novo || (antigo && antigo !== k)) {
    const ja = await lerProduto(k);
    if (ja) throw Object.assign(new Error(`Já existe um produto com o código "${k}".`), { status: 409 });
  }
  if (antigo && antigo !== k) {
    await q(`INSERT INTO produtos (k, dados, ordem, ativo, criado)
             SELECT $1, $2::jsonb, ordem, COALESCE($3, ativo), criado FROM produtos WHERE k = $4`, [k, JSON.stringify(dados), ativo ?? null, antigo]);
    await q('DELETE FROM produtos WHERE k = $1', [antigo]);
    return lerProduto(k);
  }
  await q(`INSERT INTO produtos (k, dados, ordem, ativo)
           VALUES ($1, $2::jsonb, COALESCE((SELECT max(ordem) + 1 FROM produtos), 0), COALESCE($3, true))
           ON CONFLICT (k) DO UPDATE SET dados = EXCLUDED.dados, ativo = COALESCE($3, produtos.ativo), atualizado = now()`,
    [k, JSON.stringify(dados), ativo ?? null]);
  return lerProduto(k);
}
export async function ativarProduto(k, ativo) {
  await q('UPDATE produtos SET ativo = $2, atualizado = now() WHERE k = $1', [k, !!ativo]);
}
export async function excluirProduto(k) {
  await q('DELETE FROM produtos WHERE k = $1', [k]);
}
export async function ordenarProdutos(ks) {
  for (let i = 0; i < ks.length; i++) await q('UPDATE produtos SET ordem = $2 WHERE k = $1', [ks[i], i]);
}
export async function importarCatalogo(lista) {
  if (await contarProdutos()) throw Object.assign(new Error('O banco já tem produtos. Nada foi importado.'), { status: 409 });
  for (let i = 0; i < lista.length; i++) {
    const { k, ...dados } = lista[i];
    await q('INSERT INTO produtos (k, dados, ordem, ativo) VALUES ($1, $2::jsonb, $3, true) ON CONFLICT (k) DO NOTHING', [k, JSON.stringify(dados), i]);
  }
  return lista.length;
}

/* ---------- pedidos ---------- */
const ped = r => ({ ...r, total: Number(r.total) });
export async function criarPedido({ codigo, cliente, itens, resumo, total }) {
  const rows = await q(`INSERT INTO pedidos (codigo, cliente, itens, resumo, total) VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5)
                        RETURNING id`, [codigo, JSON.stringify(cliente), JSON.stringify(itens), JSON.stringify(resumo), total]);
  // número do pedido fácil de ler: 1001, 1002... (só no pedido que acabou de ser criado)
  const num = await q(`UPDATE pedidos SET codigo = (1000 + id)::text WHERE id = $1
                       AND NOT EXISTS (SELECT 1 FROM pedidos WHERE codigo = (1000 + $1)::text) RETURNING *`, [rows[0].id]);
  return ped(num[0] || (await q('SELECT * FROM pedidos WHERE id = $1', [rows[0].id]))[0]);
}
export async function listarPedidos({ status, limite = 300, de, ate } = {}) {
  // período em dias do horário de Brasília (o painel de vendas usa)
  if (de && ate) {
    return (await q(`SELECT * FROM pedidos WHERE criado >= ($1::date::timestamp AT TIME ZONE 'America/Sao_Paulo')
                     AND criado < (($2::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo') ORDER BY criado DESC LIMIT $3`, [de, ate, 5000])).map(ped);
  }
  const rows = status
    ? await q('SELECT * FROM pedidos WHERE status = $1 ORDER BY criado DESC LIMIT $2', [status, limite])
    : await q('SELECT * FROM pedidos ORDER BY criado DESC LIMIT $1', [limite]);
  return rows.map(ped);
}
// área do cliente: pedidos de um WhatsApp, só se ele souber o número de um pedido dele
export async function pedidosDoCliente(fone, codigo) {
  const ok = await q(`SELECT 1 FROM pedidos WHERE upper(codigo) = upper($1) AND cliente->>'fone' = $2`, [codigo, fone]);
  if (!ok.length) return null;
  return (await q(`SELECT * FROM pedidos WHERE cliente->>'fone' = $1 ORDER BY criado DESC LIMIT 50`, [fone])).map(ped);
}
export async function linkPagamento(id, link) {
  const rows = await q(`UPDATE pedidos SET resumo = resumo || jsonb_build_object('pagamento', $2::text), atualizado = now()
                        WHERE id = $1 RETURNING *`, [id, link]);
  return rows[0] ? ped(rows[0]) : null;
}
export async function atualizarPedido(id, { status, obs }) {
  const rows = await q(`UPDATE pedidos SET status = COALESCE($2, status), obs = COALESCE($3, obs), atualizado = now()
                        WHERE id = $1 RETURNING *`, [id, status ?? null, obs ?? null]);
  return rows[0] ? ped(rows[0]) : null;
}
export async function resumoPedidos() {
  const r = (await q(`SELECT
      count(*) FILTER (WHERE status = 'novo')::int AS novos,
      count(*) FILTER (WHERE status NOT IN ('cancelado'))::int AS validos,
      COALESCE(sum(total) FILTER (WHERE status NOT IN ('cancelado','novo') AND criado > now() - interval '30 days'), 0) AS vendido30,
      count(*) FILTER (WHERE criado > now() - interval '30 days')::int AS pedidos30
    FROM pedidos`))[0];
  return { novos: r.novos, validos: r.validos, vendido30: Number(r.vendido30), pedidos30: r.pedidos30 };
}
export async function listarClientes() {
  const rows = await q(`SELECT cliente->>'fone' AS fone,
      (array_agg(cliente ORDER BY criado DESC))[1] AS ultimo,
      count(*)::int AS pedidos,
      COALESCE(sum(total) FILTER (WHERE status <> 'cancelado'), 0) AS gasto,
      max(criado) AS ultimo_pedido, min(criado) AS primeiro_pedido,
      count(*) FILTER (WHERE status IN ('pago','enviado','entregue'))::int AS pagos,
      count(*) FILTER (WHERE status IN ('novo','confirmado'))::int AS pendentes,
      COALESCE(sum(total) FILTER (WHERE status IN ('novo','confirmado')), 0) AS a_receber,
      count(*) FILTER (WHERE status IN ('pago','enviado'))::int AS a_caminho,
      count(*) FILTER (WHERE status = 'entregue')::int AS entregues,
      count(*) FILTER (WHERE status = 'cancelado')::int AS cancelados,
      (array_agg(status ORDER BY criado DESC))[1] AS ultimo_status,
      (array_agg(codigo ORDER BY criado DESC))[1] AS ultimo_codigo
    FROM pedidos GROUP BY cliente->>'fone' ORDER BY max(criado) DESC`);
  const tags = Object.fromEntries((await q(`SELECT chave, valor FROM config WHERE chave LIKE 'cli:%'`)).map(r => [r.chave.slice(4), r.valor]));
  return rows.map(r => ({ ...r, gasto: Number(r.gasto), a_receber: Number(r.a_receber), etiquetas: Array.isArray(tags[r.fone]) ? tags[r.fone] : [] }));
}
// etiquetas que o dono põe no cliente (ficam na tabela config, com a chave "cli:<whatsapp>")
export async function salvarEtiquetas(fone, etiquetas) {
  if (!etiquetas.length) { await q('DELETE FROM config WHERE chave = $1', ['cli:' + fone]); return []; }
  await q('INSERT INTO config (chave, valor) VALUES ($1, $2::jsonb) ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor', ['cli:' + fone, JSON.stringify(etiquetas)]);
  return etiquetas;
}

/* ---------- configurações ---------- */
export const CONFIG_PADRAO = {
  whatsapp: '',
  freteGratis: 499,
  topo: ['Frete grátis nas compras acima de R$ 499', 'Natal LS Fragâncias: seu presente já vai na sacola', 'Perfumes 100% originais, lacrados e com nota fiscal', 'Monte sua sacola com até 3 perfumes'],
  instagram: '',
  googleAval: '',
  banners: [],
  logoClaro: '',
  logoEscuro: '',
  fotoLoja: '',
  sacolaPreco: 12,
  decantOn: true,
  decant5: 59,
  decant10: 99,
  videosHome: [],
  videosHomeOff: [],
  videosHomeOn: null, // produtos com foto no "Veja de perto" (null = ainda não escolhidos)
  pixChave: '',
  zap: { ativo: false, origem: '', aviso: '', pedido: true, status: true }, // WhatsApp automático pelo sistema de atendimento
  pixDesc: 5, // % de desconto no Pix mostrado no site (0 = não mostra)
  parcelas: 3, // parcelas sem juros mostradas nos cards
  parcelaMin: 10, // valor mínimo de cada parcela
  pixNome: '',
  pixCidade: '',
  pixConfirmacao: true,
  fretes: [],
  kits: [],
  upsell: { ativo: true, titulo: 'Você também pode gostar', itens: [] },
  bumps: [],
  empresa: { razao: '', cnpj: '', endereco: '' },
  sacolaVira: 3,
  sacolaGratisValor: 599,
  catImg: {},
  tema: { cor: '', fundo: '', fundoHome: '', fundoProd: '', sacola: '', sacolaNome: '', sacolaClara: '', sacolaClaraNome: '' },
  vitrine: { maq: { ativo: false, titulo: '', prateleiras: [] }, perf: { ativo: true, titulo: '', gondolas: [] } },
  cats: [],
  recupera: { ativo: true, saida: true, parado: true, segundos: 30, titulo: '', texto: '', cupom: '', foto: '' },
  cupons: [],
  selos: [],
};
export async function lerConfig() {
  const rows = await q('SELECT chave, valor FROM config');
  const c = { ...CONFIG_PADRAO };
  for (const r of rows) if (r.chave in CONFIG_PADRAO) c[r.chave] = r.valor;
  return c;
}
export async function salvarConfig(novo) {
  for (const [k, v] of Object.entries(novo)) {
    if (!(k in CONFIG_PADRAO)) continue;
    await q('INSERT INTO config (chave, valor) VALUES ($1, $2::jsonb) ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor', [k, JSON.stringify(v)]);
  }
  return lerConfig();
}

/* ---------- avaliações de clientes (só aparecem na loja depois de aprovadas no painel) ---------- */
const aval = r => ({ id: Number(r.id), nome: r.nome, nota: Number(r.nota), texto: r.texto, foto: r.foto, fone: r.fone, codigo: r.codigo, compra: r.compra, status: r.status, criado: r.criado });
export async function criarAvaliacao(a) {
  const r = await q(`INSERT INTO avaliacoes (nome, nota, texto, foto, fone, codigo, compra) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [a.nome, a.nota, a.texto, a.foto || '', a.fone || '', a.codigo || '', !!a.compra]);
  return aval(r[0]);
}
export async function listarAvaliacoes() {
  return (await q(`SELECT * FROM avaliacoes ORDER BY criado DESC LIMIT 300`)).map(aval);
}
export async function avaliacoesAprovadas() {
  return (await q(`SELECT nome, nota, texto, foto, compra, criado FROM avaliacoes WHERE status = 'aprovada' ORDER BY criado DESC LIMIT 80`)).map(r => ({ nome: r.nome, nota: Number(r.nota), texto: r.texto, foto: r.foto, compra: r.compra, criado: r.criado }));
}
export async function mudarAvaliacao(id, status) {
  const r = await q(`UPDATE avaliacoes SET status = $2 WHERE id = $1 RETURNING *`, [id, status]);
  return r[0] ? aval(r[0]) : null;
}

/* ---------- avise-me quando chegar ---------- */
export async function criarAvise({ k, ml, nome, fone }) {
  const ja = await q(`SELECT id FROM avise WHERE k = $1 AND ml = $2 AND fone = $3 AND avisado = false`, [k, ml, fone]);
  if (ja.length) return { id: Number(ja[0].id), repetido: true };
  const r = await q(`INSERT INTO avise (k, ml, nome, fone) VALUES ($1,$2,$3,$4) RETURNING id`, [k, ml, nome, fone]);
  return { id: Number(r[0].id) };
}
export async function listarAvise() {
  return (await q(`SELECT * FROM avise ORDER BY avisado, criado DESC LIMIT 500`)).map(r => ({ ...r, id: Number(r.id), ml: Number(r.ml) }));
}
export async function marcarAvisado(id) {
  const r = await q(`UPDATE avise SET avisado = true WHERE id = $1 RETURNING id`, [id]);
  return !!r.length;
}

/* ---------- cestas que não viraram pedido (o cliente deixou o WhatsApp no checkout) ---------- */
export async function salvarCarrinho({ fone, nome, itens, total }) {
  await q(`INSERT INTO carrinhos (fone, nome, itens, total, convertido, contatado, atualizado) VALUES ($1,$2,$3::jsonb,$4,false,false,now())
    ON CONFLICT (fone) DO UPDATE SET nome = EXCLUDED.nome, itens = EXCLUDED.itens, total = EXCLUDED.total, convertido = false, contatado = false, atualizado = now()`, [fone, nome, JSON.stringify(itens), total]);
}
export async function carrinhoConvertido(fone) {
  await q(`UPDATE carrinhos SET convertido = true WHERE fone = $1`, [fone]);
}
export async function listarCarrinhos() {
  return (await q(`SELECT * FROM carrinhos WHERE convertido = false AND atualizado > now() - interval '45 days' ORDER BY atualizado DESC LIMIT 300`)).map(r => ({ ...r, total: Number(r.total) }));
}
/* ---------- avisos no celular (lib/avisos.js) ---------- */
export async function pushLer(id) { const r = await q(`SELECT dados FROM avisos_push WHERE id = $1`, [id]); return r[0]?.dados || null; }
export async function pushGravar(id, dados) { await q(`INSERT INTO avisos_push (id, dados) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING`, [id, JSON.stringify(dados)]); if (String(id).startsWith('sub:')) await q(`UPDATE avisos_push SET dados = $2::jsonb WHERE id = $1`, [id, JSON.stringify(dados)]); }
export async function pushListar(prefixo) { return (await q(`SELECT id, dados FROM avisos_push WHERE id LIKE $1 ORDER BY criado LIMIT 50`, [prefixo + '%'])); }
export async function pushApagar(id) { await q(`DELETE FROM avisos_push WHERE id = $1`, [id]); }
// cestas paradas há mais de 30 min (até 2 dias), ainda sem pedido e sem contato
export async function abandonadosNovos() {
  return (await q(`SELECT fone, nome, total, atualizado FROM carrinhos WHERE convertido = false AND contatado = false AND atualizado < now() - interval '30 minutes' AND atualizado > now() - interval '2 days' ORDER BY atualizado LIMIT 10`)).map(r => ({ ...r, total: Number(r.total) }));
}
export async function marcarContatado(fone) {
  await q(`UPDATE carrinhos SET contatado = true WHERE fone = $1`, [fone]);
}
export async function contarPedidosFone(fone) {
  const r = await q(`SELECT count(*)::int AS n FROM pedidos WHERE cliente->>'fone' = $1 AND status <> 'cancelado'`, [fone]);
  return Number(r[0]?.n || 0);
}
