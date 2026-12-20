// Toda a configuração num lugar só. Os valores vêm do arquivo .env (veja .env.example)
// ou do ambiente; sem nenhum dos dois, valem os padrões abaixo.
const fs = require('fs');
const path = require('path');

const ENV = path.join(__dirname, '.env');
if (fs.existsSync(ENV)) process.loadEnvFile(ENV); // não sobrescreve o que já está no ambiente

const e = process.env;
const nome = e.MOEDA_NOME || 'Moeda';
const dados = path.resolve(__dirname, e.DADOS || 'dados');
fs.mkdirSync(dados, { recursive: true, mode: 0o700 });

module.exports = {
  nome,
  plural: e.MOEDA_PLURAL || nome + 's',
  simbolo: e.MOEDA_SIMBOLO || 'MSD',
  comunidade: e.COMUNIDADE || '',
  fundador: e.PRIMEIRO_CONSELHEIRO || 'Caixa (servidor)',
  piloto: e.PILOTO !== 'nao', // faixa "dinheiro de teste": só some com PILOTO=nao
  porta: Number(e.PORTA || 5700),
  escuta: e.ESCUTA || '127.0.0.1',
  rpc: e.RPC_URL || 'http://127.0.0.1:8545',
  cadeia: Number(e.CADEIA || 202600),
  dados,
  arqContrato: path.join(dados, 'contrato.json'),
  arqChave: path.join(dados, 'chave-emissor'),
  arqSenha: path.join(dados, 'senha-emissor'),
};
