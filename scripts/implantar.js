// Compila o contrato e o coloca na rede. Roda UMA vez: se contrato.json já
// existe, recusa (outra implantação criaria uma segunda moeda).
// Nome, símbolo e primeiro conselheiro vêm do .env. Uso: npm run implantar
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const solc = require('solc');
const { ethers } = require('ethers');

const cfg = require('../config');

const ARQ = cfg.arqContrato, CHAVE = cfg.arqChave, SENHA = cfg.arqSenha;

(async () => {
  if (fs.existsSync(ARQ)) { console.log('contrato.json já existe:', JSON.parse(fs.readFileSync(ARQ)).endereco); return; }
  const { nome, simbolo } = cfg;

  const fonte = fs.readFileSync(path.join(__dirname, '../contrato/MoedaSolidaria.sol'), 'utf8');
  const saida = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity',
    sources: { 'MoedaSolidaria.sol': { content: fonte } },
    settings: { evmVersion: 'london', optimizer: { enabled: true, runs: 200 },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
  })));
  const erros = (saida.errors || []).filter(e => e.severity === 'error');
  if (erros.length) { console.error(erros.map(e => e.formattedMessage).join('\n')); process.exit(1); }
  const c = saida.contracts['MoedaSolidaria.sol'].MoedaSolidaria;

  if (!fs.existsSync(CHAVE)) fs.writeFileSync(CHAVE, ethers.Wallet.createRandom().privateKey, { mode: 0o600 });
  if (!fs.existsSync(SENHA)) fs.writeFileSync(SENHA, crypto.randomBytes(9).toString('base64url'), { mode: 0o600 });

  const rede = new ethers.JsonRpcProvider(cfg.rpc, cfg.cadeia, { staticNetwork: true });
  const carteira = new ethers.Wallet(fs.readFileSync(CHAVE, 'utf8').trim(), rede);
  const fabrica = new ethers.ContractFactory(c.abi, c.evm.bytecode.object, carteira);
  const contrato = await fabrica.deploy(nome, simbolo, cfg.fundador, { type: 0, gasPrice: 0, gasLimit: 8000000 });
  const recibo = await contrato.deploymentTransaction().wait();
  fs.writeFileSync(ARQ, JSON.stringify({
    endereco: await contrato.getAddress(), bloco: recibo.blockNumber, cadeia: cfg.cadeia,
    gestor: carteira.address, solc: solc.version(), abi: c.abi,
  }, null, 1));
  console.log('moeda', nome, simbolo, 'em', await contrato.getAddress(), 'bloco', recibo.blockNumber);
  console.log('senha do painel do emissor guardada em', SENHA);
})().catch(e => { console.error(e); process.exit(1); });
