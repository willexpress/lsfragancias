// Avisos no celular do dono (Web Push), sem serviço pago e sem biblioteca extra.
// As chaves (VAPID) são criadas sozinhas na primeira vez e ficam no banco, na tabela avisos_push.
// Cada aparelho que ativar os avisos no painel fica guardado lá também.
import crypto from 'node:crypto';
import { pushLer, pushGravar, pushListar, pushApagar, abandonadosNovos } from './banco.js';

const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const idDe = endpoint => 'sub:' + crypto.createHash('sha256').update(String(endpoint)).digest('hex').slice(0, 32);

let VAP = null;
export async function chaves() {
  if (VAP) return VAP;
  let v = await pushLer('vapid');
  if (!v?.jwk?.d) {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const jwk = privateKey.export({ format: 'jwk' });
    v = { jwk };
    await pushGravar('vapid', v);
    v = (await pushLer('vapid')) || v; // se dois pedidos criarem juntos, vale a que ficou gravada
  }
  const jwk = v.jwk;
  VAP = { jwk, publica: b64u(Buffer.concat([Buffer.from([4]), deB64u(jwk.x), deB64u(jwk.y)])), chave: crypto.createPrivateKey({ key: jwk, format: 'jwk' }) };
  return VAP;
}

export async function assinar(sub, site) {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('Aparelho inválido.');
  await pushGravar(idDe(sub.endpoint), { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, site: String(site || '').slice(0, 120) });
  return true;
}
export async function sair(endpoint) { if (endpoint) await pushApagar(idDe(endpoint)); return true; }
export async function quantos() { return (await pushListar('sub:')).length; }

function jwt(endpoint, site) {
  const aud = new URL(endpoint).origin;
  const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const p = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: /^https:\/\//.test(site) ? site : 'mailto:avisos@lesantinne.com' }));
  const sig = crypto.sign('sha256', Buffer.from(h + '.' + p), { key: VAP.chave, dsaEncoding: 'ieee-p1363' });
  return `${h}.${p}.${b64u(sig)}`;
}

// criptografia do aviso (RFC 8291, aes128gcm)
function cifra(sub, texto) {
  const ua = deB64u(sub.keys.p256dh), auth = deB64u(sub.keys.auth);
  const ec = crypto.createECDH('prime256v1'); ec.generateKeys();
  const as = ec.getPublicKey(), seg = ec.computeSecret(ua), sal = crypto.randomBytes(16);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', seg, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const non = Buffer.from(crypto.hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, non);
  const corpo = Buffer.concat([c.update(Buffer.concat([Buffer.from(texto), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([sal, rs, Buffer.from([as.length]), as, corpo]);
}

async function manda(id, sub, texto) {
  try {
    const r = await fetch(sub.endpoint, { method: 'POST', headers: { TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${jwt(sub.endpoint, sub.site)}, k=${VAP.publica}` }, body: cifra(sub, texto), signal: AbortSignal.timeout(5000) });
    if (r.status === 404 || r.status === 410) await pushApagar(id); // aparelho desativado: tira da lista
    return r.ok;
  } catch (e) { console.error('aviso', e?.message || e); return false; }
}

// manda o aviso para todos os aparelhos ativados. Nunca quebra quem chamou.
export async function avisar({ titulo, texto = '', url = '/admin/', tag = '' }) {
  try {
    const L = await pushListar('sub:');
    if (!L.length) return 0;
    await chaves();
    const msg = JSON.stringify({ titulo: String(titulo).slice(0, 80), texto: String(texto).slice(0, 180), url, tag });
    const r = await Promise.all(L.map(x => manda(x.id, x.dados, msg)));
    return r.filter(Boolean).length;
  } catch (e) { console.error('avisar', e?.message || e); return 0; }
}

const R = v => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
// cestas paradas há mais de 30 minutos (cliente deixou o WhatsApp e não fechou): avisa uma vez cada
export async function checaAbandonados() {
  try {
    if (!(await pushListar('sub:')).length) return 0;
    const L = await abandonadosNovos();
    let n = 0;
    for (const c of L) {
      const id = `cart:${c.fone}:${new Date(c.atualizado).getTime()}`;
      if (await pushLer(id)) continue;
      await pushGravar(id, { em: Date.now() });
      await avisar({ titulo: 'Cesta parada', texto: `${c.nome || 'Cliente'} montou uma cesta de ${R(c.total)} e não finalizou.`, url: '/admin/#cestas', tag: 'cesta-' + c.fone });
      n++;
    }
    return n;
  } catch (e) { console.error('abandonados', e?.message || e); return 0; }
}
export { R as reais };
