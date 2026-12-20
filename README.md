# Moeda Solidária Digital

Modelo aberto para uma comunidade criar e governar a própria moeda social digital, lastreada em real.

Serve para bairros, associações, cooperativas, feiras e bancos comunitários. O código é livre (licença MIT): copie, troque o nome e adapte.

> **Comece como piloto.** O contrato não passou por auditoria independente. Teste com dinheiro de mentira, resolva as regras com a comunidade e só depois coloque reais. Veja [Antes de valer dinheiro](#antes-de-valer-dinheiro).

## Como funciona

1. A pessoa entrega reais ao caixa da comunidade e recebe o mesmo valor em moeda (1 para 1).
2. Ela paga no comércio local pelo celular, com QR Code. Pagar e receber não tem taxa.
3. Quem precisa de reais pede a troca. Uma parte pequena (2% no início, com teto de 5%) fica no fundo solidário.
4. O conselho decide o uso do fundo: uma pessoa, um voto, maioria simples.
5. As contas, as propostas e os votos ficam numa página pública.

## O que vem pronto

| Parte | Endereço | Para quem |
|---|---|---|
| Carteira no celular, sem loja de aplicativos | `/` | Moradores e comércios |
| Painel do emissor, com senha | `/emissor` | Quem cuida do caixa |
| Transparência, propostas e votação | `/transparencia` | Todo mundo |
| Contrato da moeda | `contrato/MoedaSolidaria.sol` | Regras e governança |
| Rede própria, sem taxa por transação | `rede/` | Hyperledger Besu (QBFT) |

O conselho pode incluir ou retirar conselheiros, autorizar caixas, mudar a taxa de saída, usar o fundo, pausar ou liberar a moeda e recuperar carteira perdida. A recuperação espera 7 dias, e nesse prazo o dono da carteira pode cancelar.

## Instalação

Você precisa de um computador ou servidor Linux com:

- [Node.js](https://nodejs.org) 20.12 ou mais novo;
- [Hyperledger Besu](https://github.com/besu-eth/besu/releases) e a versão do Java que ele pede;
- cerca de 2 GB de memória livre.

```sh
git clone <endereço deste repositório>
cd moeda-solidaria-digital
npm install
cp .env.example .env      # ajuste o nome da moeda, a comunidade e o caminho do besu
npm run rede:criar        # só na primeira vez
npm run rede              # deixe rodando
```

Em outro terminal:

```sh
npm run implantar         # cria a moeda na rede, só na primeira vez
npm start                 # abre em http://localhost:5700
```

A senha do painel do emissor fica em `dados/senha-emissor`.

Para ensaiar o caminho completo (emitir, pagar, trocar por reais, propor, votar e contestar), rode `npm test` com a rede e o servidor ligados. O ensaio grava movimentos na rede, então use **só no piloto**.

### Colocar na internet

Em `deploy/` há exemplos de serviços do systemd e de configuração do Nginx. O HTTPS é obrigatório: sem ele o celular não libera a câmera.

## Personalizar

- **Nome, plural, símbolo e comunidade:** no `.env`, antes do `npm run implantar`. O nome e o símbolo ficam gravados no contrato.
- **Cores:** nas primeiras linhas de `public/estilo.css`.
- **Ícone:** `public/icone.svg`.
- **Regras:** em `contrato/MoedaSolidaria.sol`. Mudar o contrato depois de implantado exige criar outra moeda.

## Segurança

- A pasta `dados/` guarda a chave do caixa, a senha e a rede. **Nunca publique** e mantenha cópia protegida fora do servidor. Sem ela, a moeda se perde.
- A carteira de cada pessoa mora no navegador do celular dela, sem criptografia extra. Quem tem as 12 palavras tem o saldo; quem perde as palavras depende da recuperação pelo conselho.
- Tudo o que entra na rede é público e permanente. Não grave nome completo, CPF nem telefone. A chave Pix das trocas fica fora da rede, em `dados/`.

## Limites deste modelo

- **Um só validador.** A rede começa num único servidor: se ele parar, a moeda para, e quem controla o servidor controla a rede. Para dividir esse poder, acrescente validadores de outras organizações ([documentação do Besu](https://besu.hyperledger.org)).
- **O sistema não guarda os reais.** Ele mostra quanto deveria estar guardado; conferir o dinheiro é tarefa da comunidade.
- **O caixa emite sozinho.** O conselho pode desautorizá-lo, mas cada emissão não passa por votação.
- **O Pix das trocas é feito à mão** por quem cuida do caixa.

## Antes de valer dinheiro

- [ ] A comunidade decidiu em assembleia o nome, as regras e a taxa de saída.
- [ ] Está definido quem guarda os reais, em que conta e quem confere.
- [ ] O conselho tem pessoas de verdade, e não só o caixa do servidor.
- [ ] Há comércios dispostos a aceitar a moeda.
- [ ] Alguém com formação jurídica avaliou a situação da entidade, as regras sobre moeda social e pagamentos e a proteção de dados.
- [ ] Alguém de fora revisou o contrato e o servidor.
- [ ] Existe cópia de segurança de `dados/`, e a restauração foi testada.
- [ ] A moeda do piloto foi descartada e uma nova foi criada, com `PILOTO=nao`.

## Contribuir

Abra uma *issue* para relatar problema ou sugerir melhoria, ou mande um *pull request*. Não inclua dados de pessoas nem arquivos da pasta `dados/`.

## Créditos

Desenvolvido por **André Guimarães**, Agente de Economia Popular e Solidária no Paraná, do Programa de Formação Paul Singer.

Site: [andreguimaraes.online](https://andreguimaraes.online) · E-mail: [contato@andreguimaraes.online](mailto:contato@andreguimaraes.online)

## Licença

[MIT](LICENSE). Use, copie, modifique e distribua. O software é oferecido sem garantia.
