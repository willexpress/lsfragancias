// "Mais vendidos" da vitrine da home: conta as unidades vendidas por produto nos últimos 90 dias
// (pedidos cancelados não contam). Guarda o resultado por 10 minutos.
import { listarPedidos } from './banco.js';

let CACHE = null;
export async function maisVendidos() {
  if (CACHE && Date.now() - CACHE.em < 10 * 60 * 1000) return CACHE.m;
  const m = new Map();
  try {
    const d = n => new Date(Date.now() - n * 864e5 - 3 * 36e5).toISOString().slice(0, 10);
    const L = await listarPedidos({ de: d(90), ate: d(0) });
    for (const p of L) {
      if (/cancel/i.test(String(p.status || ''))) continue;
      for (const it of p.itens || []) if (it && it.k && !it.bump && !it.decant) m.set(it.k, (m.get(it.k) || 0) + (Number(it.q) > 0 ? Number(it.q) : 1));
    }
  } catch { /* sem pedidos ainda */ }
  CACHE = { em: Date.now(), m };
  return m;
}
