// Moeda Solidária Digital — porta de entrada da carteira e do painel do emissor.
// Por padrão escuta só em 127.0.0.1; um servidor web com HTTPS repassa o domínio para cá.
// A carteira assina no celular; aqui só se confere e se entrega à rede.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ethers } = require('ethers');

const cfg = require('./config');

const PUB = path.join(__dirname, 'public');
if (!fs.existsSync(cfg.arqContrato)) { console.error('A moeda ainda não foi criada. Rode antes: npm run implantar'); process.exit(1); }

const C = JSON.parse(fs.readFileSync(cfg.arqContrato, 'utf8'));
const SENHA = fs.readFileSync(cfg.arqSenha, 'utf8').trim();
const SEGREDO = crypto.createHash('sha256').update('sessao:' + fs.readFileSync(cfg.arqChave, 'utf8')).digest();
const rede = new ethers.JsonRpcProvider(cfg.rpc, C.cadeia, { staticNetwork: true });
const emissor = new ethers.NonceManager(new ethers.Wallet(fs.readFileSync(cfg.arqChave, 'utf8').trim(), rede));
const moeda = new ethers.Contract(C.endereco, C.abi, emissor);
const SEM_TAXA = { type: 0, gasPrice: 0, gasLimit: 400000 };
const ZERO = ethers.ZeroAddress;

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

// ---------- utilidades ----------
const responder = (res, codigo, obj, extra = {}) => {
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
  res.end(JSON.stringify(obj));
};
const corpo = (req) => new Promise((ok, falha) => {
  let t = '';
  req.on('data', (p) => { t += p; if (t.length > 20000) { falha(new Error('grande demais')); req.destroy(); } });
  req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch { falha(new Error('json inválido')); } });
});
const endereco = (e) => { try { return ethers.getAddress(String(e || '').trim().toLowerCase()); } catch { return null; } };
// "12,50" ou "12.50" -> 1250 (centavos). Nulo se não for um valor válido.
const centavos = (v) => {
  const s = String(v ?? '').trim().replace(/\./g, (m, i, t) => (t.includes(',') ? '' : m)).replace(',', '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [i, d = ''] = s.split('.');
  const n = BigInt(i) * 100n + BigInt((d + '00').slice(0, 2));
  return n > 0n ? n : null;
};
const motivo = (e) => (e && (e.reason || e.shortMessage || e.message) || 'falhou').toString().slice(0, 200);

const horas = new Map();
async function horaDoBloco(n) {
  if (!horas.has(n)) { const b = await rede.getBlock(n); horas.set(n, b ? Number(b.timestamp) : 0); if (horas.size > 5000) horas.clear(); }
  return horas.get(n);
}

// ---------- sessão do emissor ----------
const assinar = (t) => crypto.createHmac('sha256', SEGREDO).update(t).digest('base64url');
function logado(req) {
  const m = /(?:^|;\s*)em=(\d+)\.([\w-]+)/.exec(req.headers.cookie || '');
  if (!m || Number(m[1]) < Date.now()) return false;
  const a = Buffer.from(assinar(m[1])), b = Buffer.from(m[2]);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
let tentativas = [];
function podeTentar() {
  const agora = Date.now();
  tentativas = tentativas.filter((t) => agora - t < 600000);
  if (tentativas.length >= 8) return false;
  tentativas.push(agora);
  return true;
}

// ---------- leituras da rede ----------
async function conta(e) {
  const [saldo, nonce, nome, cons] = await Promise.all([moeda.balanceOf(e), rede.getTransactionCount(e, 'pending'), moeda.comercio(e), moeda.conselheiro(e)]);
  return { endereco: e, saldo: saldo.toString(), nonce, comercio: nome, conselheiro: cons };
}

async function extrato(e) {
  const f1 = moeda.filters.Transfer(e, null), f2 = moeda.filters.Transfer(null, e);
  const [sai, entra] = await Promise.all([moeda.queryFilter(f1, C.bloco), moeda.queryFilter(f2, C.bloco)]);
  const todos = [...sai, ...entra].sort((a, b) => b.blockNumber - a.blockNumber || b.index - a.index).slice(0, 60);
  const nomes = new Map();
  const linhas = [];
  for (const l of todos) {
    const saiu = l.args.from === e;
    const outro = saiu ? l.args.to : l.args.from;
    if (outro !== ZERO && !nomes.has(outro)) nomes.set(outro, await moeda.comercio(outro));
    const doFundo = outro === C.endereco;
    linhas.push({
      tipo: outro === ZERO ? (saiu ? 'resgate' : 'emissao') : doFundo ? (saiu ? 'taxa' : 'dofundo') : (saiu ? 'saida' : 'entrada'),
      outro: outro === ZERO || doFundo ? '' : outro, nome: nomes.get(outro) || '',
      valor: l.args.value.toString(), hora: await horaDoBloco(l.blockNumber), hash: l.transactionHash,
    });
  }
  return linhas;
}

async function comercios() {
  const logs = await moeda.queryFilter(moeda.filters.ComercioCadastrado(), C.bloco);
  const mapa = new Map();
  for (const l of logs) { if (l.args.nome) mapa.set(l.args.conta, l.args.nome); else mapa.delete(l.args.conta); }
  return [...mapa].map(([endereco, nome]) => ({ endereco, nome }));
}

// Conselho, propostas e votos: tudo público, é a prestação de contas da moeda.
async function governanca() {
  const [lista, n, votos] = await Promise.all([moeda.conselho(), moeda.totalPropostas(), moeda.queryFilter(moeda.filters.Voto(), C.bloco)]);
  const conselho = [];
  for (const e of lista) conselho.push({ endereco: e, nome: await moeda.nomeConselheiro(e) });
  const nomeDe = async (e) => (await moeda.nomeConselheiro(e)) || (await moeda.comercio(e)) || '';
  const propostas = [];
  for (let id = Number(n) - 1; id >= 0 && propostas.length < 40; id--) {
    const p = await moeda.proposta(id);
    propostas.push({
      id, tipo: Number(p.tipo), estado: Number(p.estado), autor: p.autor, nomeAutor: await moeda.nomeConselheiro(p.autor),
      alvo: p.alvo, nomeAlvo: p.alvo === ZERO ? '' : await nomeDe(p.alvo), destino: p.destino, valor: p.valor.toString(), texto: p.texto,
      sim: Number(p.sim), nao: Number(p.nao), criada: Number(p.criada), liberaEm: Number(p.liberaEm),
      votos: votos.filter((v) => Number(v.args.id) === id).map((v) => ({ quem: v.args.quem, favor: v.args.favor })),
    });
  }
  return { conselho, propostas };
}

async function publico() {
  const [nome, simbolo, total, pausada, bloco, em, rs, tr, lojas, fundo, taxa, gov] = await Promise.all([
    moeda.name(), moeda.symbol(), moeda.totalSupply(), moeda.pausada(), rede.getBlockNumber(),
    moeda.queryFilter(moeda.filters.Emissao(), C.bloco), moeda.queryFilter(moeda.filters.Resgate(), C.bloco),
    moeda.queryFilter(moeda.filters.Transfer(), C.bloco), comercios(), moeda.fundo(), moeda.taxaSaida(), governanca(),
  ]);
  const soma = (ls) => ls.reduce((s, l) => s + l.args.valor, 0n).toString();
  const pagamentos = tr.filter((l) => l.args.from !== ZERO && l.args.to !== ZERO && l.args.from !== C.endereco && l.args.to !== C.endereco);
  const contas = new Set(); tr.forEach((l) => { contas.add(l.args.from); contas.add(l.args.to); }); contas.delete(ZERO); contas.delete(C.endereco);
  return { dados: { nome, plural: cfg.plural, comunidade: cfg.comunidade, piloto: cfg.piloto, simbolo, total: total.toString(), pausada, bloco, emitido: soma(em), resgatado: soma(rs),
    fundo: fundo.toString(), taxa: Number(taxa), pagamentos: pagamentos.length, girado: pagamentos.reduce((s, l) => s + l.args.value, 0n).toString(),
    contas: contas.size, comercios: lojas, contrato: C.endereco, caixa: C.gestor, ...gov }, em, rs };
}

async function resumo() {
  const { dados, em, rs } = await publico();
  const pix = lerPix();
  const linha = async (l, tipo) => ({ tipo, conta: l.args[0], valor: l.args.valor.toString(), referencia: l.args.referencia,
    hora: await horaDoBloco(l.blockNumber), hash: l.transactionHash, ...(tipo === 'resgate' ? (pix[l.transactionHash] || {}) : {}) });
  const mov = [];
  for (const l of em.slice(-40)) mov.push(await linha(l, 'emissao'));
  for (const l of rs.slice(-40)) mov.push(await linha(l, 'resgate'));
  mov.sort((a, b) => b.hora - a.hora);
  return { ...dados, movimentos: mov };
}

// Chave Pix do resgate fica AQUI, fora da rede: o que entra na blockchain não sai mais.
const ARQ_PIX = path.join(cfg.dados, 'resgates.json');
const lerPix = () => { try { return JSON.parse(fs.readFileSync(ARQ_PIX, 'utf8')); } catch { return {}; } };
const gravarPix = (p) => { fs.writeFileSync(ARQ_PIX + '.tmp', JSON.stringify(p, null, 1), { mode: 0o600 }); fs.renameSync(ARQ_PIX + '.tmp', ARQ_PIX); };

// ---------- rotas ----------
async function api(req, res, url) {
  const rota = req.method + ' ' + url.pathname;

  if (rota === 'GET /api/info') {
    const [nome, simbolo, pausada, taxa] = await Promise.all([moeda.name(), moeda.symbol(), moeda.pausada(), moeda.taxaSaida()]);
    return responder(res, 200, { nome, plural: cfg.plural, comunidade: cfg.comunidade, simbolo, pausada, taxa: Number(taxa), contrato: C.endereco, cadeia: C.cadeia, piloto: cfg.piloto });
  }
  if (rota === 'GET /api/conta') {
    const e = endereco(url.searchParams.get('e'));
    if (!e) return responder(res, 400, { erro: 'endereço inválido' });
    return responder(res, 200, await conta(e));
  }
  if (rota === 'GET /api/extrato') {
    const e = endereco(url.searchParams.get('e'));
    if (!e) return responder(res, 400, { erro: 'endereço inválido' });
    return responder(res, 200, { linhas: await extrato(e) });
  }
  if (rota === 'GET /api/transparencia') return responder(res, 200, (await publico()).dados);
  if (rota === 'GET /api/comercios') return responder(res, 200, { comercios: await comercios() });

  // A carteira manda a transação já assinada. Só passa o que fala com a moeda:
  // numa rede sem taxa, aceitar qualquer coisa seria abrir a porta para lixo.
  if (rota === 'POST /api/enviar') {
    const d = await corpo(req);
    let tx;
    try { tx = ethers.Transaction.from(String(d.raw || '')); } catch { return responder(res, 400, { erro: 'transação ilegível' }); }
    if (!tx.from || !tx.to || ethers.getAddress(tx.to) !== C.endereco) return responder(res, 400, { erro: 'transação fora da moeda' });
    if (tx.chainId !== BigInt(C.cadeia)) return responder(res, 400, { erro: 'rede errada' });
    if (tx.value !== 0n || tx.gasLimit > 400000n) return responder(res, 400, { erro: 'transação recusada' });
    const sel = tx.data.slice(0, 10);
    const permitidas = ['transfer', 'resgatar', 'propor', 'votar', 'executar', 'contestar', 'pausarEmergencia'].map((n) => moeda.interface.getFunction(n).selector);
    if (!permitidas.includes(sel)) return responder(res, 400, { erro: 'operação não permitida' });
    try {
      await rede.call({ from: tx.from, to: tx.to, data: tx.data }); // ensaio: pega saldo insuficiente antes de gravar
      const env = await rede.broadcastTransaction(tx.serialized);
      const rec = await env.wait(1, 30000);
      if (!rec || rec.status !== 1) return responder(res, 400, { erro: 'a rede recusou' });
      if (sel === permitidas[1] && d.pix) {
        const p = lerPix(); p[rec.hash] = { pix: String(d.pix).slice(0, 120), pago: false }; gravarPix(p);
      }
      return responder(res, 200, { ok: true, hash: rec.hash, bloco: rec.blockNumber });
    } catch (e) { return responder(res, 400, { erro: motivo(e) }); }
  }

  // ----- emissor -----
  if (rota === 'POST /api/emissor/entrar') {
    if (!podeTentar()) return responder(res, 429, { erro: 'muitas tentativas, espere 10 minutos' });
    const d = await corpo(req);
    const a = crypto.createHash('sha256').update(String(d.senha || '')).digest(), b = crypto.createHash('sha256').update(SENHA).digest();
    if (!crypto.timingSafeEqual(a, b)) return responder(res, 401, { erro: 'senha errada' });
    const ate = String(Date.now() + 8 * 3600 * 1000);
    return responder(res, 200, { ok: true }, { 'Set-Cookie': `em=${ate}.${assinar(ate)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800` });
  }
  if (url.pathname.startsWith('/api/emissor/')) {
    if (!logado(req)) return responder(res, 401, { erro: 'entre com a senha' });
    if (rota === 'GET /api/emissor/resumo') return responder(res, 200, await resumo());
    if (req.method !== 'POST') return responder(res, 404, { erro: 'não existe' });
    const d = await corpo(req);
    try {
      let tx;
      if (rota === 'POST /api/emissor/emitir') {
        const e = endereco(d.para), v = centavos(d.valor), ref = String(d.referencia || '').trim().slice(0, 80);
        if (!e || !v) return responder(res, 400, { erro: 'confira a carteira e o valor' });
        if (!ref) return responder(res, 400, { erro: 'informe de onde veio o real (ex.: Pix 10/03, feira)' });
        tx = await moeda.emitir(e, v, ref, SEM_TAXA);
      } else if (rota === 'POST /api/emissor/comercio') {
        const e = endereco(d.endereco), nome = String(d.nome || '').trim().slice(0, 60);
        if (!e) return responder(res, 400, { erro: 'carteira inválida' });
        tx = await moeda.cadastrarComercio(e, nome, SEM_TAXA);
      } else if (rota === 'POST /api/emissor/pausar') {
        tx = await moeda.pausarEmergencia(SEM_TAXA);
      } else if (rota === 'POST /api/emissor/propor') {
        // o caixa também é conselheiro (fundador); enquanto o conselho não o retirar, propõe e vota como qualquer outro
        const tipo = Number(d.tipo), alvo = d.alvo ? endereco(d.alvo) : ZERO, destino = d.destino ? endereco(d.destino) : ZERO;
        if (!alvo || !destino) return responder(res, 400, { erro: 'carteira inválida' });
        const valor = tipo === 5 ? centavos(d.valor) : BigInt(Number(d.valor) || 0);
        if (valor === null) return responder(res, 400, { erro: 'valor inválido' });
        tx = await moeda.propor(tipo, alvo, destino, valor, String(d.texto || '').trim().slice(0, 140), { ...SEM_TAXA, gasLimit: 600000 });
      } else if (rota === 'POST /api/emissor/votar') {
        tx = await moeda.votar(Number(d.id), !!d.favor, SEM_TAXA);
      } else if (rota === 'POST /api/emissor/pago') {
        const p = lerPix(); const h = String(d.hash || '');
        p[h] = { ...(p[h] || {}), pago: !!d.pago }; gravarPix(p);
        return responder(res, 200, { ok: true });
      } else return responder(res, 404, { erro: 'não existe' });
      const rec = await tx.wait(1, 30000);
      return responder(res, 200, { ok: rec.status === 1, hash: rec.hash });
    } catch (e) { emissor.reset(); return responder(res, 400, { erro: motivo(e) }); }
  }
  return responder(res, 404, { erro: 'não existe' });
}

function estatico(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (p === '/emissor') p = '/emissor.html';
  if (p === '/transparencia') p = '/transparencia.html';
  if (p === '/app.webmanifest') { // nome do aplicativo vem da configuração
    res.writeHead(200, { 'Content-Type': TIPOS['.webmanifest'], 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify({ name: cfg.nome + (cfg.comunidade ? ' · ' + cfg.comunidade : ''), short_name: cfg.nome, start_url: '/', display: 'standalone',
      background_color: '#f6f1e7', theme_color: '#14532d', lang: 'pt-BR', icons: [{ src: '/icone.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }] }));
  }
  const arq = path.normalize(path.join(PUB, p));
  if (!arq.startsWith(PUB + path.sep) || !fs.existsSync(arq) || !fs.statSync(arq).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado');
  }
  const ext = path.extname(arq);
  res.writeHead(200, {
    'Content-Type': TIPOS[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'",
    'Permissions-Policy': 'camera=(self)',
  });
  fs.createReadStream(arq).pipe(res);
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) {
    // leitura que falha (ex.: bem na troca de bloco) é repetida uma vez; gravação, nunca
    const tentar = () => api(req, res, url);
    tentar().catch((e) => {
      if (req.method !== 'GET' || res.headersSent) throw e;
      return new Promise((ok) => setTimeout(ok, 500)).then(tentar);
    }).catch((e) => {
      console.error(req.method, url.pathname, motivo(e));
      if (!res.headersSent) responder(res, 500, { erro: motivo(e) });
    });
  } else if (req.method === 'GET' || req.method === 'HEAD') estatico(req, res, url);
  else { res.writeHead(405); res.end(); }
}).listen(cfg.porta, cfg.escuta, () => console.log(`${cfg.nome} em http://${cfg.escuta}:${cfg.porta} · contrato ${C.endereco}`));
