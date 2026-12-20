// Painel do emissor: emitir contra reais recebidos, cadastrar comércio,
// acompanhar o lastro e marcar as trocas por reais já pagas.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let pausada = false, simbolo = '';
  const dinheiro = (c) => {
    const n = BigInt(c), i = n / 100n, d = (n % 100n).toString().padStart(2, '0');
    return i.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + d;
  };
  const curto = (e) => e.slice(0, 8) + '…' + e.slice(-6);
  const quando = (t) => new Date(t * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const el = (tag, texto, classe) => { const e = document.createElement(tag); if (texto != null) e.textContent = texto; if (classe) e.className = classe; return e; };
  let relogio;
  function avisar(texto, tipo = 'ok') {
    const a = $('aviso'); a.textContent = texto; a.className = 'aviso ' + tipo; a.hidden = false;
    clearTimeout(relogio); relogio = setTimeout(() => { a.hidden = true; }, 8000); a.scrollIntoView({ block: 'nearest' });
  }
  async function api(caminho, corpo) {
    const r = await fetch(caminho, corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : undefined);
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && caminho !== '/api/emissor/entrar') { $('painel').hidden = true; $('entrada').hidden = false; }
    if (!r.ok) throw new Error(d.erro || 'Não deu certo.');
    return d;
  }

  async function carregar() {
    let d;
    try { d = await api('/api/emissor/resumo'); } catch { return; }
    $('entrada').hidden = true; $('painel').hidden = false;
    simbolo = d.plural; pausada = d.pausada;
    $('marca-nome').textContent = d.nome; $('faixa').hidden = !d.piloto;
    $('n-total').textContent = dinheiro(d.total); $('n-emitido').textContent = dinheiro(d.emitido);
    $('n-resgatado').textContent = dinheiro(d.resgatado); $('n-girado').textContent = dinheiro(d.girado);
    $('n-pagamentos').textContent = d.pagamentos; $('n-contas').textContent = d.contas;
    $('rede').textContent = 'Rede no bloco ' + d.bloco + ' · contrato ' + curto(d.contrato) + '.';
    $('b-pausar').textContent = pausada ? 'Propor ao conselho liberar a moeda' : 'Pausar a moeda';
    $('n-fundo').textContent = dinheiro(d.fundo);
    $('taxa').textContent = (d.taxa / 100).toLocaleString('pt-BR') + '%';

    const uc = $('conselho'); uc.replaceChildren();
    for (const c of d.conselho) { const li = el('li'), div = el('div'); div.append(el('strong', c.nome || 'Sem nome'), el('small', c.endereco)); li.append(div); uc.append(li); }
    const abertas = d.propostas.filter((p) => p.estado === 0 && !p.votos.some((v) => v.quem === d.caixa));
    const ua = $('abertas'); ua.replaceChildren();
    const TIPOS = ['', 'Incluir no conselho: ', 'Retirar do conselho: ', 'Caixa (emissor): ', 'Mudar taxa de saída', 'Usar o fundo: ', 'Pausar ou liberar a moeda', 'Recuperar carteira perdida '];
    for (const p of abertas) {
      const li = el('li'), div = el('div'), bs = el('div');
      div.append(el('strong', 'Nº ' + (p.id + 1) + ' · ' + TIPOS[p.tipo] + (p.texto || p.nomeAlvo || '')), el('small', 'Sim ' + p.sim + ' · Não ' + p.nao + ' · detalhes na página de transparência'));
      for (const [rotulo, favor] of [['Sim', true], ['Não', false]]) {
        const b = el('button', rotulo, favor ? '' : 'claro'); b.style.cssText = 'width:auto;min-height:40px;padding:8px 14px;display:inline-block;margin-left:6px';
        b.onclick = async () => { try { await api('/api/emissor/votar', { id: p.id, favor }); avisar('Voto do caixa registrado.'); carregar(); } catch (e) { avisar(e.message, 'erro'); } };
        bs.append(b);
      }
      li.append(div, bs); ua.append(li);
    }
    $('tem-abertas').hidden = !abertas.length;

    const ul = $('comercios'); ul.replaceChildren();
    for (const c of d.comercios) { const li = el('li'), div = el('div'); div.append(el('strong', c.nome), el('small', c.endereco)); li.append(div); ul.append(li); }

    const tb = $('movimentos'); tb.replaceChildren();
    if (!d.movimentos.length) { const tr = el('tr'), td = el('td', 'Nenhuma emissão ainda.', 'fraco'); td.colSpan = 6; tr.append(td); tb.append(tr); }
    for (const m of d.movimentos) {
      const tr = el('tr'), resg = m.tipo === 'resgate';
      const conta = el('td', curto(m.conta)); conta.title = m.conta;
      tr.append(el('td', quando(m.hora)), el('td', resg ? 'Troca por reais' : 'Emissão'), conta,
        el('td', resg ? (m.pix || '(sem chave informada)') : m.referencia), el('td', dinheiro(m.valor), 'n'));
      const acao = el('td');
      if (resg) {
        const b = el('button', m.pago ? 'Pago ✓' : 'Marcar como pago', m.pago ? 'texto' : 'claro');
        b.style.minHeight = '40px'; b.style.padding = '8px 12px';
        b.onclick = async () => { try { await api('/api/emissor/pago', { hash: m.hash, pago: !m.pago }); carregar(); } catch (e) { avisar(e.message, 'erro'); } };
        acao.append(b);
      }
      tr.append(acao); tb.append(tr);
    }
  }

  function formulario(id, montar, pronto) {
    $(id).addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const b = ev.target.querySelector('button'), antes = b.textContent;
      b.disabled = true; b.textContent = 'Gravando na rede…';
      try { const [caminho, corpo] = montar(); await api(caminho, corpo); avisar(pronto(corpo)); ev.target.reset(); await carregar(); }
      catch (e) { avisar(e.message, 'erro'); }
      b.disabled = false; b.textContent = antes;
    });
  }

  $('f-entrar').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try { await api('/api/emissor/entrar', { senha: $('senha').value }); $('senha').value = ''; carregar(); } catch (e) { avisar(e.message, 'erro'); }
  });
  formulario('f-emitir', () => ['/api/emissor/emitir', { para: $('em-para').value, valor: $('em-valor').value, referencia: $('em-ref').value }],
    (c) => 'Emitido: ' + c.valor + ' ' + simbolo + '.');
  formulario('f-comercio', () => ['/api/emissor/comercio', { endereco: $('co-end').value, nome: $('co-nome').value }],
    (c) => (c.nome ? 'Comércio cadastrado: ' + c.nome + '.' : 'Comércio retirado da lista.'));
  $('b-pausar').onclick = async () => {
    if (!confirm(pausada ? 'Propor ao conselho a liberação da moeda?' : 'Pausar a moeda? Ninguém consegue pagar até o conselho votar para liberar.')) return;
    try {
      if (pausada) await api('/api/emissor/propor', { tipo: 6, valor: 0 }); else await api('/api/emissor/pausar', {});
      avisar(pausada ? 'Proposta de liberação registrada.' : 'Moeda pausada.'); carregar();
    } catch (e) { avisar(e.message, 'erro'); }
  };
  formulario('f-conselho', () => ['/api/emissor/propor', { tipo: 1, alvo: $('cs-end').value, texto: $('cs-nome').value }],
    (c) => 'Proposta registrada: incluir ' + c.texto + ' no conselho.');

  $('entrada').hidden = false;
  carregar();
})();
