// Emite dinheiro de TESTE pelo mesmo caminho do painel. Só para o piloto.
// Uso: npm run emitir-teste -- <carteira> <valor> [referência]
const fs = require('fs');
const cfg = require('../config');
const BASE = `http://127.0.0.1:${cfg.porta}`;
(async () => {
  const [para, valor, referencia = 'teste do piloto'] = process.argv.slice(2);
  const senha = fs.readFileSync(cfg.arqSenha, 'utf8').trim();
  const e = await fetch(BASE + '/api/emissor/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha }) });
  const cookie = (e.headers.get('set-cookie') || '').split(';')[0];
  const r = await fetch(BASE + '/api/emissor/emitir', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ para, valor, referencia }) });
  console.log(r.status, await r.text());
})();
