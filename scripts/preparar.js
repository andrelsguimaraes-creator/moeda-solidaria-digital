// Copia para public/lib as três bibliotecas que a carteira usa no navegador.
// Assim a página não depende de nenhum servidor de terceiros.
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const destino = path.join(raiz, 'public/lib');
fs.mkdirSync(destino, { recursive: true });
for (const arq of ['ethers/dist/ethers.umd.min.js', 'qrcode-generator/qrcode.js', 'jsqr/dist/jsQR.js']) {
  // o qrcode-generator já mudou o arquivo de lugar entre versões
  const opcoes = [arq, arq.replace('generator/', 'generator/dist/')].map((a) => path.join(raiz, 'node_modules', a));
  const origem = opcoes.find((o) => fs.existsSync(o));
  if (!origem) { console.error('não achei ' + arq + '; rode npm install'); process.exit(1); }
  fs.copyFileSync(origem, path.join(destino, path.basename(arq)));
}
console.log('bibliotecas da carteira prontas em public/lib');
