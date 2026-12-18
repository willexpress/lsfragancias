import OpenAI, { toFile } from 'openai';

export const CFG = {
  imagem: process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-sunburst',
  visao: process.env.OPENAI_VISION_MODEL || 'gpt-6.3-astra',
  qualidade: process.env.OPENAI_IMAGE_QUALITY || 'high',
  mock: process.env.MOCK === '1',
  limiteHora: Number(process.env.LIMITE_IMAGENS_HORA || 40),
};

let cliente;
export const openai = () => (cliente ||= new OpenAI({ apiKey: process.env.OPENAI_API_KEY }));

// senha do administrador (variável ADMIN_PASSWORD), conferida em toda chamada
export function autorizado(req) {
  const senha = String(process.env.ADMIN_PASSWORD || '').trim();
  if (!senha) return false;
  const dada = String(req.headers['x-senha'] || '').trim();
  if (dada.length !== senha.length) return false;
  let d = 0;
  for (let i = 0; i < senha.length; i++) d |= dada.charCodeAt(i) ^ senha.charCodeAt(i);
  return d === 0;
}

// responde com o motivo certo quando a senha não confere
export function negar(res) {
  if (!String(process.env.ADMIN_PASSWORD || '').trim())
    return responder(res, 503, { erro: 'O servidor está sem senha. Cadastre ADMIN_PASSWORD nas variáveis de ambiente e faça o deploy de novo.' });
  return responder(res, 401, { erro: 'Senha incorreta.' });
}

// limite simples de chamadas por hora (por instância do servidor)
const usos = [];
export function dentroDoLimite(peso = 1) {
  const agora = Date.now();
  while (usos.length && agora - usos[0] > 3600e3) usos.shift();
  if (usos.length + peso > CFG.limiteHora) return false;
  for (let i = 0; i < peso; i++) usos.push(agora);
  return true;
}

export async function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const partes = [];
  for await (const p of req) partes.push(p);
  const txt = Buffer.concat(partes).toString('utf8');
  return txt ? JSON.parse(txt) : {};
}

export function responder(res, status, dados, cache = false) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!cache || status !== 200) res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(dados));
}

export function dataUrlParaBuffer(url) {
  const m = /^data:(image\/[a-z+.-]+);base64,(.+)$/i.exec(url || '');
  if (!m) throw new Error('Imagem inválida. Envie JPG, PNG ou WebP.');
  return { tipo: m[1], buf: Buffer.from(m[2], 'base64') };
}

export async function arquivo(url, nome) {
  const { tipo, buf } = dataUrlParaBuffer(url);
  return toFile(buf, nome, { type: tipo });
}

// tira o JSON de uma resposta de texto, mesmo com texto em volta
export function extrairJSON(txt) {
  const a = txt.indexOf('{'), b = txt.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('A IA não devolveu um resultado legível. Tente de novo.');
  return JSON.parse(txt.slice(a, b + 1));
}

export function registrar(evento, dados) {
  console.log(JSON.stringify({ quando: new Date().toISOString(), evento, ...dados }));
}

export function erroAmigavel(e) {
  const s = e?.status || e?.response?.status;
  if (/connection/i.test(e?.message || '') || e?.name === 'APIConnectionError') return 'Não consegui falar com a OpenAI. Confira a internet do servidor e tente de novo.';
  if (s === 401) return 'A chave da OpenAI foi recusada. Confira OPENAI_API_KEY.';
  if (s === 429) return 'A OpenAI pediu para esperar (limite ou saldo). Tente em alguns minutos.';
  if (s === 400) return 'A OpenAI recusou o pedido: ' + (e?.error?.message || e.message);
  return e?.message || 'Erro desconhecido.';
}

// confere a senha; se não bater, já responde e devolve false
export function exigeAdmin(req, res) {
  if (autorizado(req)) return true;
  negar(res);
  return false;
}
export const parametros = req => new URL(req.url, 'http://x').searchParams;
export function falha(res, e) {
  const st = e?.status && e.status >= 400 && e.status < 600 ? e.status : 500;
  if (st === 500) console.error(e);
  return responder(res, st, { erro: st === 500 ? 'Erro no servidor: ' + (e?.message || 'desconhecido') : e.message });
}
