// Página pública de prestação de contas. Quem é do conselho (carteira neste
// aparelho) também propõe e vota por aqui; o voto é assinado no celular.
(() => {
  'use strict';
  const E = window.ethers;
  const $ = (id) => document.getElementById(id);
  const abi = new E.Interface([
    'function propor(uint8 tipo,address alvo,address destino,uint256 valor,string texto)',
    'function votar(uint256 id,bool favor)', 'function executar(uint256 id)', 'function contestar(uint256 id)', 'function pausarEmergencia()',
  ]);
  let d = null, carteira = null, souConselho = false;
  try { const f = localStorage.getItem('moeda.carteira.frase'); if (f) carteira = E.Wallet.fromPhrase(f); } catch { /* sem carteira neste aparelho */ }

  const dinheiro = (c) => {
    const n = BigInt(c), i = n / 100n, x = (n % 100n).toString().padStart(2, '0');
    return i.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + x;
  };
  const centavos = (txt) => {
    let s = String(txt || '').trim();
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
    const [i, x = ''] = s.split('.');
    return BigInt(i) * 100n + BigInt((x + '00').slice(0, 2));
  };
  const pct = (t) => (t / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
  const curto = (e) => e.slice(0, 8) + '…' + e.slice(-6);
  const dia = (t) => new Date(t * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  const endereco = (t) => { try { return E.getAddress(String(t).trim().toLowerCase()); } catch { return null; } };
  const el = (tag, texto, classe) => { const e = document.createElement(tag); if (texto != null) e.textContent = texto; if (classe) e.className = classe; return e; };
  let relogio;
  function avisar(texto, tipo = 'ok') {
    const a = $('aviso'); a.textContent = texto; a.className = 'aviso ' + tipo; a.hidden = false;
    clearTimeout(relogio); relogio = setTimeout(() => { a.hidden = true; }, 8000); a.scrollIntoView({ block: 'nearest' });
  }
  async function api(caminho, corpo) {
    const r = await fetch(caminho, corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Não deu certo.');
    return j;
  }
  async function assinar(dados) {
    const c = await api('/api/conta?e=' + carteira.address);
    const info = await api('/api/info');
    const raw = await carteira.signTransaction({ type: 0, chainId: info.cadeia, nonce: c.nonce, gasPrice: 0n, gasLimit: 400000n, to: info.contrato, value: 0n, data: dados });
    return api('/api/enviar', { raw });
  }

  const quem = (e, nome) => (nome ? nome : curto(e));
  function titulo(p) {
    const alvo = quem(p.alvo, p.nomeAlvo);
    switch (p.tipo) {
      case 1: return 'Incluir ' + p.texto + ' no conselho';
      case 2: return 'Retirar ' + alvo + ' do conselho';
      case 3: return (p.valor === '1' ? 'Autorizar ' : 'Desautorizar ') + alvo + ' como caixa (emissor)';
      case 4: return 'Taxa de saída para ' + pct(Number(p.valor));
      case 5: return 'Usar ' + dinheiro(p.valor) + ' ' + d.plural + ' do fundo: ' + p.texto;
      case 6: return p.valor === '1' ? 'Pausar a moeda' : 'Liberar a moeda';
      case 7: return 'Recuperar carteira perdida ' + curto(p.alvo);
      default: return 'Proposta';
    }
  }
  const ESTADO = [['Em votação', 'espera'], ['Aprovada', ''], ['Rejeitada', 'nao'], ['Aprovada, aguardando prazo de contestação', 'espera'], ['Cancelada pelo dono da carteira', 'nao'], ['Vencida sem maioria', 'nao']];

  function desenhar() {
    $('marca-nome').textContent = d.nome; $('faixa').hidden = !d.piloto;
    $('n-total').textContent = dinheiro(d.total); $('n-lastro').textContent = 'R$ ' + dinheiro(d.total);
    $('n-fundo').textContent = dinheiro(d.fundo); $('n-taxa').textContent = pct(d.taxa);
    $('n-pagamentos').textContent = d.pagamentos; $('n-girado').textContent = dinheiro(d.girado);
    $('rede').textContent = 'Já foram emitidas ' + dinheiro(d.emitido) + ' ' + d.plural + ' e ' + dinheiro(d.resgatado) + ' voltaram a ser reais. Rede no bloco ' + d.bloco + ', contrato ' + d.contrato + '.' + (d.pausada ? ' A MOEDA ESTÁ PAUSADA.' : '');

    const nomes = new Map(d.conselho.map((c) => [c.endereco, c.nome]));
    const uc = $('conselho'); uc.replaceChildren();
    for (const c of d.conselho) { const li = el('li'), div = el('div'); div.append(el('strong', c.nome || 'Sem nome'), el('small', c.endereco)); li.append(div); uc.append(li); }
    const ul = $('comercios'); ul.replaceChildren();
    if (!d.comercios.length) ul.append(el('li', 'Nenhum comércio cadastrado ainda.', 'fraco'));
    for (const c of d.comercios) { const li = el('li'), div = el('div'); div.append(el('strong', c.nome), el('small', c.endereco)); li.append(div); ul.append(li); }

    souConselho = !!carteira && nomes.has(carteira.address);
    $('sou-conselho').hidden = !souConselho;

    const caixa = $('propostas'); caixa.replaceChildren();
    if (!d.propostas.length) caixa.append(el('p', 'Nenhuma proposta ainda.', 'fraco'));
    const agora = Date.now() / 1000;
    for (const p of d.propostas) {
      const c = el('div', null, 'cartao proposta');
      c.append(el('h3', titulo(p)));
      const [rotulo, cor] = ESTADO[p.estado];
      const linha1 = el('div'); linha1.append(el('span', rotulo, 'selo ' + cor)); c.append(linha1);
      c.append(el('p', 'Proposta nº ' + (p.id + 1) + ', de ' + quem(p.autor, p.nomeAutor) + ', em ' + dia(p.criada) + '.', 'fraco'));
      if (p.tipo === 7) c.append(el('p', 'Saldo vai para ' + p.destino + (p.estado === 3 ? '. Pode ser concluída a partir de ' + dia(p.liberaEm) + '; até lá o dono da carteira antiga pode cancelar.' : '.'), 'fraco'));
      else if (p.alvo !== E.ZeroAddress && p.tipo !== 1) c.append(el('p', 'Carteira: ' + p.alvo, 'fraco'));
      const sim = p.votos.filter((v) => v.favor).map((v) => quem(v.quem, nomes.get(v.quem))), nao = p.votos.filter((v) => !v.favor).map((v) => quem(v.quem, nomes.get(v.quem)));
      c.append(el('p', 'Sim (' + p.sim + '): ' + (sim.join(', ') || 'ninguém') + '. Não (' + p.nao + '): ' + (nao.join(', ') || 'ninguém') + '.'));
      const linha = el('div', null, 'linha');
      const acao = (texto, classe, dados, pronto) => {
        const b = el('button', texto, classe);
        b.onclick = async () => { b.disabled = true; try { await assinar(dados); avisar(pronto); await carregar(); } catch (e) { avisar(e.message, 'erro'); b.disabled = false; } };
        linha.append(b);
      };
      if (p.estado === 0 && souConselho && !p.votos.some((v) => v.quem === carteira.address)) {
        acao('Votar sim', '', abi.encodeFunctionData('votar', [p.id, true]), 'Voto registrado.');
        acao('Votar não', 'claro', abi.encodeFunctionData('votar', [p.id, false]), 'Voto registrado.');
      }
      if (p.estado === 3 && carteira && carteira.address === p.alvo) acao('Esta carteira é minha: cancelar', 'perigo', abi.encodeFunctionData('contestar', [p.id]), 'Recuperação cancelada.');
      if (p.estado === 3 && carteira && agora >= p.liberaEm) acao('Concluir a recuperação', '', abi.encodeFunctionData('executar', [p.id]), 'Saldo transferido.');
      if (linha.children.length) c.append(linha);
      caixa.append(c);
    }
  }

  // campos do formulário conforme o tipo de proposta
  const CAMPOS = {
    1: { alvo: 'Carteira da pessoa', texto: 'Nome da pessoa (fica público)' },
    2: { alvo: 'Carteira da pessoa' },
    3: { alvo: 'Carteira do caixa', simnao: 'Pode emitir?' },
    4: { valor: 'Nova taxa em % (de 0 a 5)' },
    5: { alvo: 'Carteira que recebe', valor: 'Valor', texto: 'Para quê (fica público)' },
    6: { simnao: 'Pausar a moeda?' },
    7: { alvo: 'Carteira perdida', destino: true, texto: 'Observação (não coloque nome nem documento)' },
  };
  function ajustarFormulario() {
    const c = CAMPOS[$('pr-tipo').value];
    for (const k of ['alvo', 'destino', 'valor', 'simnao', 'texto']) { $('c-' + k).hidden = !c[k]; if (c[k] && k !== 'destino') $('r-' + k).textContent = c[k]; }
  }
  async function propor(ev) {
    ev.preventDefault();
    const tipo = Number($('pr-tipo').value), c = CAMPOS[tipo];
    const alvo = c.alvo ? endereco($('pr-alvo').value) : E.ZeroAddress, destino = c.destino ? endereco($('pr-destino').value) : E.ZeroAddress;
    if (!alvo || !destino) return avisar('Confira a carteira: começa com 0x e tem 42 caracteres.', 'erro');
    let valor = 0n;
    if (tipo === 4) { const n = Number($('pr-valor').value.replace(',', '.')); if (!(n >= 0 && n <= 5)) return avisar('A taxa vai de 0 a 5%.', 'erro'); valor = BigInt(Math.round(n * 100)); }
    if (tipo === 5) { valor = centavos($('pr-valor').value); if (!valor) return avisar('Digite o valor, por exemplo 50,00.', 'erro'); }
    if (c.simnao) valor = BigInt($('pr-simnao').value);
    const texto = c.texto ? $('pr-texto').value.trim() : '';
    if ((tipo === 1 || tipo === 5) && !texto) return avisar('Preencha a explicação.', 'erro');
    const b = ev.target.querySelector('button'); b.disabled = true;
    try { await assinar(abi.encodeFunctionData('propor', [tipo, alvo, destino, valor, texto])); ev.target.reset(); ajustarFormulario(); avisar('Proposta registrada com o seu voto.'); await carregar(); }
    catch (e) { avisar(e.message, 'erro'); }
    b.disabled = false;
  }

  async function carregar() {
    try { d = await api('/api/transparencia'); desenhar(); } catch (e) { avisar('Sem conexão com a rede da moeda. ' + e.message, 'erro'); }
  }
  $('pr-tipo').onchange = ajustarFormulario;
  $('f-propor').addEventListener('submit', propor);
  $('b-pausar').onclick = async () => {
    if (!confirm('Pausar a moeda agora? Ninguém consegue pagar até o conselho votar para liberar.')) return;
    try { await assinar(abi.encodeFunctionData('pausarEmergencia', [])); avisar('Moeda pausada.'); carregar(); } catch (e) { avisar(e.message, 'erro'); }
  };
  ajustarFormulario();
  carregar();
})();
