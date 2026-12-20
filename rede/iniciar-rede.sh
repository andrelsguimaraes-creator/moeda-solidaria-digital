#!/bin/sh
# Liga o nó da rede. Fica em primeiro plano; em produção, use deploy/moeda-rede.service.
# O RPC e o P2P escutam só nesta máquina: quem fala com a rede é o servidor da carteira.
# Uso: npm run rede
set -e
cd "$(dirname "$0")/.."
[ -f .env ] && { set -a; . ./.env; set +a; }
REDE="$(pwd)/dados/rede"
[ -s "$REDE/genesis.json" ] || { echo "crie a rede antes: npm run rede:criar"; exit 1; }
export BESU_OPTS="${BESU_OPTS:--Xmx512m}"
exec "${BESU:-besu}" \
  --data-path="$REDE/no" \
  --genesis-file="$REDE/genesis.json" \
  --rpc-http-enabled=true \
  --rpc-http-host=127.0.0.1 \
  --rpc-http-port="${RPC_PORTA:-8545}" \
  --rpc-http-api=ETH,NET,WEB3,QBFT \
  --host-allowlist=localhost,127.0.0.1 \
  --p2p-host=127.0.0.1 \
  --p2p-interface=127.0.0.1 \
  --p2p-port="${P2P_PORTA:-30303}" \
  --discovery-enabled=false \
  --min-gas-price=0 \
  --logging=INFO
