#!/bin/sh
# Cria a rede da moeda: uma blockchain própria (Hyperledger Besu, consenso QBFT),
# sem taxa por transação e com um validador. Roda UMA vez: se a rede já existe, recusa.
# Uso: npm run rede:criar
set -e
cd "$(dirname "$0")/.."
[ -f .env ] && { set -a; . ./.env; set +a; }
BESU=${BESU:-besu}
REDE="$(pwd)/dados/rede"

if [ -s "$REDE/genesis.json" ]; then
  echo "a rede já existe em dados/rede: não crio de novo (apagaria a moeda)"
  exit 0
fi
command -v "$BESU" >/dev/null || { echo "não achei o Besu ($BESU). Instale e informe o caminho em BESU no .env"; exit 1; }

mkdir -p "$REDE/no"
chmod 700 dados "$REDE"
cat > "$REDE/config-genesis.json" <<EOF
{
 "genesis": {
  "config": {
   "chainId": ${CADEIA:-202600},
   "berlinBlock": 0,
   "londonBlock": 0,
   "zeroBaseFee": true,
   "qbft": { "blockperiodseconds": 3, "xemptyblockperiodseconds": 60, "epochlength": 30000, "requesttimeoutseconds": 10 }
  },
  "nonce": "0x0",
  "timestamp": "0x0",
  "gasLimit": "0x1C9C380",
  "difficulty": "0x1",
  "mixHash": "0x63746963616c2062797a616e74696e65206661756c7420746f6c6572616e6365",
  "coinbase": "0x0000000000000000000000000000000000000000",
  "alloc": {}
 },
 "blockchain": { "nodes": { "generate": true, "count": 1 } }
}
EOF
"$BESU" operator generate-blockchain-config --config-file="$REDE/config-genesis.json" --to="$REDE/gerado" --private-key-file-name=key
V=$(ls "$REDE/gerado/keys")
cp "$REDE/gerado/keys/$V/key" "$REDE/gerado/keys/$V/key.pub" "$REDE/no/"
chmod 600 "$REDE/no/key"
cp "$REDE/gerado/genesis.json" "$REDE/genesis.json"
rm -rf "$REDE/gerado"
echo "rede criada. Validador: $V"
echo "guarde cópia de dados/ fora deste servidor: sem ela, a moeda se perde"
