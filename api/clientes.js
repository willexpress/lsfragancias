import { exigeAdmin, responder, falha } from '../lib/comum.js';
import { listarClientes } from '../lib/banco.js';

// Clientes saem dos pedidos (agrupados pelo WhatsApp). Só com senha.
export default async function handler(req, res) {
  try {
    if (!exigeAdmin(req, res)) return;
    return responder(res, 200, { clientes: await listarClientes() });
  } catch (e) { return falha(res, e); }
}
