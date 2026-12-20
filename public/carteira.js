// Carteira da moeda solidária. A chave nasce e fica neste aparelho; o servidor
// só recebe transações já assinadas.
(() => {
  'use strict';
  const E = window.ethers;
  const $ = (id) => document.getElementById(id);
  const GUARDA = 'moeda.carteira.frase';
  const abi = new E.Interface(['function transfer(address to,uint256 value)', 'function resgatar(uint256 valor,string referencia)']);
  let info = null, carteira = null, saldo = 0n, destino = null, fluxo = null, lendo = false;

  // ---------- pequenas utilidades ----------
  const dinheiro = (c) => {
    const n = BigInt(c), i = n / 100n, d = (n % 100n).toString().padStart(2, '0');
    return i.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + d;
  };
  const centavos = (txt) => {
    let s = String(txt || '').trim();
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
    const [i, d = ''] = s.split('.');
    const n = BigInt(i) * 100n + BigInt((d + '00').slice(0, 2));
    return n > 0n ? n : null;
  };
  // "1,00 Moeda", "20,00 Moedas"
  const unidade = (c) => (BigInt(c) === 100n ? info.nome : info.plural);
  const moedas = (c) => dinheiro(c) + ' ' + unidade(c);
  const curto = (e) => e.slice(0, 8) + '…' + e.slice(-6);
  const quando = (t) => new Date(t * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const endereco = (t) => { try { return E.getAddress(String(t).trim().toLowerCase()); } catch { return null; } };
  let relogio;
  function avisar(texto, tipo = 'ok', fica = false) {
    const a = $('aviso'); a.textContent = texto; a.className = 'aviso ' + tipo; a.hidden = false;
    clearTimeout(relogio); if (!fica) relogio = setTimeout(() => { a.hidden = true; }, 7000);
    a.scrollIntoView({ block: 'nearest' });
  }
  async function api(caminho, corpo) {
    const r = await fetch(caminho, corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : undefined);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.erro || 'Não deu certo. Tente de novo.');
    return d;
  }
  function elemento(tag, texto, classe) { const e = document.createElement(tag); if (texto != null) e.textContent = texto; if (classe) e.className = classe; return e; }

  // ---------- carteira ----------
  function abrirCarteira() {
    let frase = localStorage.getItem(GUARDA);
    if (!frase) { frase = E.Wallet.createRandom().mnemonic.phrase; localStorage.setItem(GUARDA, frase); }
    carteira = E.Wallet.fromPhrase(frase);
  }

  async function assinarEEnviar(dados, extra) {
    const c = await api('/api/conta?e=' + carteira.address);
    const raw = await carteira.signTransaction({ type: 0, chainId: info.cadeia, nonce: c.nonce, gasPrice: 0n, gasLimit: 200000n, to: info.contrato, value: 0n, data: dados });
    return api('/api/enviar', { raw, ...extra });
  }

  // ---------- início ----------
  async function atualizar() {
    try {
      const c = await api('/api/conta?e=' + carteira.address);
      saldo = BigInt(c.saldo);
      $('saldo').textContent = dinheiro(saldo); $('simbolo').textContent = unidade(saldo);
      const x = await api('/api/extrato?e=' + carteira.address);
      const ul = $('extrato'); ul.replaceChildren();
      if (!x.linhas.length) ul.append(elemento('li', 'Nada por aqui ainda. Quando você receber ou pagar, aparece aqui.', 'fraco'));
      const rotulo = { emissao: 'Entrada pelo coletivo', resgate: 'Troca por reais', entrada: 'Recebido de ', saida: 'Pago a ', taxa: 'Sua parte para o fundo solidário', dofundo: 'Recebido do fundo solidário' };
      for (const l of x.linhas) {
        const li = elemento('li'), esq = elemento('div');
        esq.append(elemento('strong', rotulo[l.tipo] + (l.outro ? (l.nome || curto(l.outro)) : '')), elemento('small', quando(l.hora)));
        const mais = l.tipo === 'emissao' || l.tipo === 'entrada' || l.tipo === 'dofundo';
        li.append(esq, elemento('div', (mais ? '+ ' : '− ') + dinheiro(l.valor), 'v ' + (mais ? 'mais' : 'menos')));
        ul.append(li);
      }
    } catch (e) { avisar('Sem conexão com a rede da moeda. ' + e.message, 'erro'); }
  }

  // ---------- pagar ----------
  async function escolherDestino(e, valor) {
    if (e === carteira.address) return avisar('Este é o seu próprio endereço.', 'erro');
    pararCamera();
    destino = e;
    $('pg-leitor').hidden = true; $('pg-dados').hidden = false;
    $('pg-para').textContent = e; $('pg-nome').textContent = 'Carteira pessoal';
    $('pg-saldo').textContent = 'Você tem ' + moedas(saldo);
    $('pg-valor').value = valor ? dinheiro(valor) : '';
    if (!valor) $('pg-valor').focus();
    try { const c = await api('/api/conta?e=' + e); if (c.comercio) $('pg-nome').replaceChildren(c.comercio + ' ', elemento('span', 'comércio cadastrado', 'selo')); } catch { /* segue sem o nome */ }
  }
  function lerCodigo(texto) {
    let e = endereco(texto), v = null;
    if (!e) {
      try { const u = new URL(texto); e = endereco(u.searchParams.get('p')); v = u.searchParams.get('v'); } catch { /* não é link */ }
    }
    if (!e) return false;
    escolherDestino(e, v && /^\d{1,11}$/.test(v) ? BigInt(v) : null);
    return true;
  }
  async function ligarCamera() {
    $('pg-leitor').hidden = false; $('pg-dados').hidden = true; destino = null;
    if (!navigator.mediaDevices || !window.jsQR) return;
    try {
      fluxo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (destino || $('t-pagar').hidden) return pararCamera(); // já escolheu ou saiu da tela enquanto a câmera abria
      const v = $('video'); v.srcObject = fluxo; await v.play();
      const tela = document.createElement('canvas'), ctx = tela.getContext('2d', { willReadFrequently: true });
      lendo = true;
      const quadro = () => {
        if (!lendo) return;
        if (v.videoWidth) {
          const lado = Math.min(v.videoWidth, v.videoHeight, 480);
          tela.width = tela.height = lado;
          ctx.drawImage(v, (v.videoWidth - lado) / 2, (v.videoHeight - lado) / 2, lado, lado, 0, 0, lado, lado);
          const achou = window.jsQR(ctx.getImageData(0, 0, lado, lado).data, lado, lado, { inversionAttempts: 'dontInvert' });
          if (achou && lerCodigo(achou.data)) return;
        }
        setTimeout(quadro, 180);
      };
      quadro();
    } catch { $('video').hidden = true; if (!destino) avisar('Sem acesso à câmera. Cole o endereço de quem vai receber.', 'nota'); }
  }
  function pararCamera() { lendo = false; if (fluxo) { fluxo.getTracks().forEach((t) => t.stop()); fluxo = null; } }

  async function pagar() {
    const v = centavos($('pg-valor').value);
    if (!v) return avisar('Digite o valor, por exemplo 12,50.', 'erro');
    if (v > saldo) return avisar('Saldo insuficiente: você tem ' + dinheiro(saldo) + '.', 'erro');
    const b = $('pg-confirmar'); b.disabled = true; b.textContent = 'Enviando…';
    try {
      await assinarEEnviar(abi.encodeFunctionData('transfer', [destino, v]));
      mostrar('inicio'); avisar('Pagamento de ' + moedas(v) + ' feito.');
    } catch (e) { avisar(e.message, 'erro'); }
    b.disabled = false; b.textContent = 'Confirmar pagamento';
  }

  // ---------- receber ----------
  function desenharQR() {
    const v = centavos($('rc-valor').value);
    const link = location.origin + '/?p=' + carteira.address + (v ? '&v=' + v : '');
    const q = window.qrcode(0, 'M'); q.addData(link); q.make();
    const svg = new DOMParser().parseFromString(q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }), 'image/svg+xml').documentElement;
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Código para receber');
    $('qr').replaceChildren(svg);
  }

  // ---------- carteira (mais) ----------
  async function listarComercios() {
    const ul = $('comercios');
    try {
      const d = await api('/api/comercios'); ul.replaceChildren();
      if (!d.comercios.length) ul.append(elemento('li', 'Nenhum comércio cadastrado ainda.', 'fraco'));
      for (const c of d.comercios) { const li = elemento('li'), div = elemento('div'); div.append(elemento('strong', c.nome), elemento('small', curto(c.endereco))); li.append(div); ul.append(li); }
    } catch { ul.replaceChildren(elemento('li', 'Não foi possível carregar.', 'fraco')); }
  }
  async function resgatar() {
    const v = centavos($('rs-valor').value), pix = $('rs-pix').value.trim();
    if (!v) return avisar('Digite o valor que quer trocar.', 'erro');
    if (v > saldo) return avisar('Saldo insuficiente: você tem ' + dinheiro(saldo) + '.', 'erro');
    if (pix.length < 5) return avisar('Informe sua chave Pix.', 'erro');
    const parte = v * BigInt(info.taxa) / 10000n;
    if (!confirm('Trocar ' + moedas(v) + ' por reais?\n\nVocê recebe R$ ' + dinheiro(v - parte) + ' por Pix.' + (parte ? '\nR$ ' + dinheiro(parte) + ' ficam no fundo solidário da comunidade.' : '') + '\n\nA moeda sai da carteira agora.')) return;
    const b = $('rs-enviar'); b.disabled = true;
    try {
      await assinarEEnviar(abi.encodeFunctionData('resgatar', [v, '']), { pix });
      $('rs-valor').value = ''; avisar('Pedido de troca registrado. O coletivo faz o Pix para a sua chave.'); atualizar();
    } catch (e) { avisar(e.message, 'erro'); }
    b.disabled = false;
  }
  function restaurar() {
    const frase = $('rt-palavras').value.trim().toLowerCase().split(/\s+/).join(' ');
    try { E.Wallet.fromPhrase(frase); } catch { return avisar('As palavras não conferem. Veja se são 12 e se estão na ordem.', 'erro'); }
    if (!confirm('Substituir a carteira deste aparelho? Sem as 12 palavras da carteira atual, o saldo dela se perde.')) return;
    localStorage.setItem(GUARDA, frase); location.href = '/';
  }

  // ---------- navegação ----------
  function mostrar(tela) {
    pararCamera();
    for (const t of ['inicio', 'pagar', 'receber', 'mais']) $('t-' + t).hidden = t !== tela;
    document.querySelectorAll('nav.base button').forEach((b) => (b.dataset.tela === tela ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    $('palavras').hidden = true;
    if (tela === 'inicio') atualizar();
    if (tela === 'pagar') ligarCamera();
    if (tela === 'receber') { $('rc-endereco').textContent = carteira.address; desenharQR(); }
    if (tela === 'mais') listarComercios();
    window.scrollTo(0, 0);
  }

  async function iniciar() {
    abrirCarteira();
    document.querySelectorAll('nav.base button').forEach((b) => b.addEventListener('click', () => mostrar(b.dataset.tela)));
    $('b-pagar').onclick = () => mostrar('pagar');
    $('b-receber').onclick = () => mostrar('receber');
    $('pg-usar').onclick = () => { if (!lerCodigo($('pg-colar').value)) avisar('Endereço inválido. Ele começa com 0x e tem 42 caracteres.', 'erro'); };
    $('pg-confirmar').onclick = pagar;
    $('pg-outro').onclick = ligarCamera;
    $('rc-valor').oninput = desenharQR;
    $('rc-copiar').onclick = async () => { try { await navigator.clipboard.writeText(carteira.address); avisar('Endereço copiado.'); } catch { avisar('Selecione e copie o endereço acima.', 'nota'); } };
    $('b-palavras').onclick = () => {
      const ol = $('palavras');
      if (ol.hidden) { ol.replaceChildren(...carteira.mnemonic.phrase.split(' ').map((p) => elemento('li', p))); ol.hidden = false; } else ol.hidden = true;
    };
    $('rs-enviar').onclick = resgatar;
    $('rt-enviar').onclick = restaurar;
    document.addEventListener('visibilitychange', () => { if (document.hidden) pararCamera(); else if (!$('t-inicio').hidden) atualizar(); });

    try {
      info = await api('/api/info');
      $('marca-nome').textContent = info.nome; $('simbolo').textContent = info.plural;
      if (info.comunidade) $('marca-comunidade').textContent = 'moeda solidária · ' + info.comunidade;
      if (!info.piloto) $('faixa').hidden = true;
      if (info.pausada) avisar('A moeda está pausada pelo coletivo. Pagamentos voltam em breve.', 'nota', true);
    } catch (e) { return avisar('Sem conexão com a rede da moeda. ' + e.message, 'erro', true); }

    const q = new URLSearchParams(location.search);
    if (q.get('p')) {
      await atualizar(); history.replaceState(null, '', '/');
      mostrar('pagar'); if (!lerCodigo(location.origin + '/?' + q.toString())) avisar('Código de pagamento inválido.', 'erro');
    } else atualizar();
    setInterval(() => { if (!document.hidden && !$('t-inicio').hidden) atualizar(); }, 15000);
  }
  iniciar();
})();
