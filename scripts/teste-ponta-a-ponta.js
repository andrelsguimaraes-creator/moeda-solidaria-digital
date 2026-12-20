// Ensaio completo pelo mesmo caminho da carteira, do painel e do conselho.
// Uso: npm test   (mexe na rede: use só enquanto for piloto)
const fs = require('fs');
const { ethers } = require('ethers');
const cfg = require('../config');
const BASE = `http://127.0.0.1:${cfg.porta}`;
const abi = new ethers.Interface([
  'function transfer(address,uint256)', 'function resgatar(uint256,string)', 'function emitir(address,uint256,string)',
  'function propor(uint8,address,address,uint256,string)', 'function votar(uint256,bool)', 'function contestar(uint256)', 'function executar(uint256)',
]);
const ZERO = ethers.ZeroAddress;
let cookie = '';

async function api(caminho, corpo) {
  const r = await fetch(BASE + caminho, corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(corpo) } : { headers: { Cookie: cookie } });
  const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
  return { status: r.status, ...(await r.json()) };
}
async function enviar(carteira, info, dados, extra) {
  const c = await api('/api/conta?e=' + carteira.address);
  const raw = await carteira.signTransaction({ type: 0, chainId: info.cadeia, nonce: c.nonce, gasPrice: 0n, gasLimit: 400000n, to: info.contrato, value: 0n, data: dados });
  return api('/api/enviar', { raw, ...extra });
}
let falhas = 0;
const confere = (nome, ok, detalhe = '') => { console.log((ok ? 'ok    ' : 'FALHA ') + nome + (detalhe ? '  ' + detalhe : '')); if (!ok) falhas++; };
const ultima = async () => (await api('/api/transparencia')).propostas[0];

(async () => {
  const info = await api('/api/info');
  const A = ethers.Wallet.createRandom(), B = ethers.Wallet.createRandom(), C = ethers.Wallet.createRandom();
  confere('painel recusa sem senha', (await fetch(BASE + '/api/emissor/resumo')).status === 401);
  await api('/api/emissor/entrar', { senha: fs.readFileSync(cfg.arqSenha, 'utf8').trim() });
  const antes = await api('/api/emissor/resumo');
  if (antes.taxa !== 200 || antes.conselho.length !== 1) { console.log('o ensaio espera taxa de 2% e conselho só com o caixa; não rodei'); process.exit(1); }

  // ---- dia a dia ----
  confere('emitir 50,00 para A', (await api('/api/emissor/emitir', { para: A.address, valor: '50,00', referencia: 'ensaio' })).ok === true);
  confere('cadastrar B como comércio', (await api('/api/emissor/comercio', { endereco: B.address, nome: 'Mercearia de ensaio' })).ok === true);
  confere('A paga 12,50 a B', (await enviar(A, info, abi.encodeFunctionData('transfer', [B.address, 1250n]))).ok === true);
  const cb = await api('/api/conta?e=' + B.address);
  confere('saldo de B = 1250 e nome do comércio', cb.saldo === '1250' && cb.comercio === 'Mercearia de ensaio');
  const semSaldo = await enviar(B, info, abi.encodeFunctionData('transfer', [A.address, 999999n]));
  confere('pagamento sem saldo é recusado', semSaldo.status === 400, semSaldo.erro);
  const falsa = await enviar(A, info, abi.encodeFunctionData('emitir', [A.address, 100000n, 'golpe']));
  confere('carteira comum não consegue emitir', falsa.status === 400, falsa.erro);

  // ---- troca por reais e fundo solidário ----
  confere('B troca 10,00 por reais', (await enviar(B, info, abi.encodeFunctionData('resgatar', [1000n, '']), { pix: 'chave-de-ensaio' })).ok === true);
  let r = await api('/api/emissor/resumo');
  confere('2% da troca (0,20) foi para o fundo', BigInt(r.fundo) - BigInt(antes.fundo) === 20n, 'fundo ' + r.fundo);
  confere('circulação subiu 40,20 (50 emitidos − 9,80 pagos em reais)', BigInt(r.total) - BigInt(antes.total) === 4020n);
  confere('painel manda pagar 9,80 e mostra o Pix', r.movimentos.some((m) => m.tipo === 'resgate' && m.pix === 'chave-de-ensaio' && m.valor === '980'));

  // ---- conselho: uma pessoa, um voto ----
  const fora = await enviar(A, info, abi.encodeFunctionData('propor', [4, ZERO, ZERO, 0n, '']));
  confere('quem não é do conselho não propõe', fora.status === 400, fora.erro);
  confere('caixa (único conselheiro) inclui C no conselho', (await api('/api/emissor/propor', { tipo: 1, alvo: C.address, texto: 'Conselheira de ensaio' })).ok === true);
  confere('C aparece no conselho', (await api('/api/conta?e=' + C.address)).conselheiro === true);
  confere('C propõe taxa de 3%', (await enviar(C, info, abi.encodeFunctionData('propor', [4, ZERO, ZERO, 300n, '']))).ok === true);
  let p = await ultima();
  const meio = await api('/api/info');
  confere('com 1 voto de 2 a proposta fica em votação e a taxa não muda', p.estado === 0 && p.sim === 1 && meio.taxa === 200,
    meio.erro || `estado ${p.estado}, sim ${p.sim}, taxa ${meio.taxa}`);
  const repetido = await enviar(C, info, abi.encodeFunctionData('votar', [p.id, true]));
  confere('ninguém vota duas vezes', repetido.status === 400, repetido.erro);
  confere('caixa vota sim', (await api('/api/emissor/votar', { id: p.id, favor: true })).ok === true);
  confere('com maioria a taxa vira 3%', (await api('/api/info')).taxa === 300 && (await ultima()).estado === 1);
  await enviar(C, info, abi.encodeFunctionData('propor', [5, A.address, ZERO, 20n, 'ensaio: devolver ao morador']));
  p = await ultima();
  confere('uso do fundo espera maioria', p.estado === 0 && (await api('/api/conta?e=' + A.address)).saldo === '3750');
  await api('/api/emissor/votar', { id: p.id, favor: false });
  confere('com 1 não de 2 a proposta é rejeitada e o fundo fica', (await ultima()).estado === 2 && (await api('/api/emissor/resumo')).fundo === r.fundo);

  // ---- recuperação de carteira com prazo de contestação ----
  await enviar(C, info, abi.encodeFunctionData('propor', [7, B.address, A.address, 0n, 'ensaio']));
  p = await ultima();
  await api('/api/emissor/votar', { id: p.id, favor: true });
  confere('recuperação aprovada fica aguardando 7 dias', (await ultima()).estado === 3);
  const cedo = await enviar(A, info, abi.encodeFunctionData('executar', [p.id]));
  confere('não dá para concluir antes do prazo', cedo.status === 400, cedo.erro);
  confere('dono da carteira cancela', (await enviar(B, info, abi.encodeFunctionData('contestar', [p.id]))).ok === true && (await ultima()).estado === 4);

  // ---- arrumação: volta a taxa, tira C e o comércio de ensaio ----
  await enviar(C, info, abi.encodeFunctionData('propor', [4, ZERO, ZERO, 200n, '']));
  await api('/api/emissor/votar', { id: (await ultima()).id, favor: true });
  await enviar(C, info, abi.encodeFunctionData('propor', [2, C.address, ZERO, 0n, '']));
  await api('/api/emissor/votar', { id: (await ultima()).id, favor: true });
  await api('/api/emissor/comercio', { endereco: B.address, nome: '' });
  r = await api('/api/transparencia');
  confere('arrumação: taxa 2%, conselho só com o caixa, sem comércio de ensaio', r.taxa === 200 && r.conselho.length === 1 && !r.comercios.some((c) => c.endereco === B.address));
  console.log(falhas ? falhas + ' falha(s)' : 'tudo certo');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
