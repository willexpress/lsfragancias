import { exigeAdmin, responder, falha } from '../lib/comum.js';
import { comVitrine } from '../lib/estatico.js';
import { importarCatalogo } from '../lib/banco.js';
import catalogo from '../lib/catalogo-inicial.js';

// Botão "Importar catálogo inicial": só funciona com o banco VAZIO.
// Se já houver qualquer produto, não faz nada.
async function handler(req, res) {
  try {
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Use POST.' });
    if (!exigeAdmin(req, res)) return;
    const n = await importarCatalogo(catalogo);
    return responder(res, 200, { importados: n });
  } catch (e) { return falha(res, e); }
}
export default comVitrine(handler);
