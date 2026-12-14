import { db, tem } from '../app.js';
import { imprimirHtml, baixarXlsx } from '../util.js';
import { h, num, moeda, data, chip, modal, chamar, ler, cadastros, opcoes, toast, hojeISO, pedirTexto, confirmar, distintos, filtroSel, contem, DESTINOS, PROXIMOS } from '../util.js';

let aba = 'aberto', modoRua = 'modelo';
let fFac = '', fAtraso = '', busca = '', fProd = '';
const abertosFac = new Set(); // lotes abertos (lote|romaneio)

export async function render(el) {
  const pode = tem('faccao'), sup = tem('supervisor');
  const cad = await cadastros(db);
  // em aberto: carrega tudo, em páginas de 1000 (o Supabase devolve no máximo 1000 por vez)
  let bruta = [];
  if (aba === 'aberto' || aba === 'rua' || aba === 'final') {
    for (let de = 0; ; de += 1000) {
      const pg = await ler(db.from('v_envios').select('*').eq('interna', false).is('data_retorno', null).order('previsao').order('id').range(de, de + 999));
      bruta = bruta.concat(pg); if (pg.length < 1000) break;
    }
  } else bruta = await ler(db.from('v_envios').select('*').eq('interna', false).not('data_retorno', 'is', null).order('data_retorno', { ascending: false }).limit(800));
  // Em aberto = costura; Em finalização externa = peças mandadas para uma facção finalizar
  if (aba === 'aberto') bruta = bruta.filter(x => x.etapa !== 'FINALIZAÇÃO');
  if (aba === 'final') bruta = bruta.filter(x => x.etapa === 'FINALIZAÇÃO');
  const lista = bruta.map(x => ({ ...x, produto: cad.produtos.find(p => p.id === x.produto_id)?.nome || x.produto }));
  const filtrada = lista.filter(x => (!fFac || String(x.faccao_id) === fFac) && (!fAtraso || x.atraso === fAtraso) && (!fProd || x.produto === fProd)
    && contem(x, ['lote', 'produto', 'cor', 'tamanho', 'faccao'], busca));

  el.innerHTML = `
    <div class="cab"><div><h1>3 - Gestão de Facção</h1><p>O que está nas facções externas, retornos (parciais ou totais), ocorrências e prazos. A produção interna fica em Produção.</p></div></div>
    <div class="abas">
      <button data-a="aberto" class="${aba === 'aberto' ? 'ativo' : ''}">Em aberto</button>
      <button data-a="final" class="${aba === 'final' ? 'ativo' : ''}">Em finalização externa</button>
      <button data-a="retornados" class="${aba === 'retornados' ? 'ativo' : ''}">Retornados</button>
      <button data-a="rua" class="${aba === 'rua' ? 'ativo' : ''}">Peças na rua</button>
    </div>
    <div class="filtros">
      ${aba !== 'interna' ? `<label class="campo">Facção<select id="ff">${opcoes(cad.faccoes.filter(f => !f.interna), fFac, 'nome', 'id', 'Todas')}</select></label>` : ''}
      ${filtroSel('fa', 'Prazo', aba === 'retornados' ? ['Entregue no prazo', 'Entregue com atraso'] : ['Atrasado', 'No Prazo'], fAtraso)}
      ${filtroSel('fp', 'Produto', distintos(lista, 'produto'), fProd)}
      <label class="campo">Buscar<input id="fb" value="${h(busca)}" placeholder="Sublote, cor…"></label>
    </div>
    <p class="muted peq">${num(filtrada.length)} envio(s) · ${num(filtrada.reduce((a, e) => a + e.saldo, 0))} peças pendentes · ${num(filtrada.reduce((a, e) => a + e.qtd, 0))} enviadas</p>
    <div id="lista"></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; fAtraso = ''; render(el); });
  el.querySelector('#ff')?.addEventListener('change', (e) => { fFac = e.target.value; render(el); });
  el.querySelector('#fa').onchange = (e) => { fAtraso = e.target.value; render(el); };
  el.querySelector('#fp').onchange = (e) => { fProd = e.target.value; render(el); };
  el.querySelector('#fb').onchange = (e) => { busca = e.target.value; render(el); };

  if (aba === 'rua') return pecasNaRua(el, filtrada.filter(e => e.saldo > 0));

  // facção → lotes (uma linha por lote) → variações (abre o lote)
  const loteDe = (e) => String(e.lote || '').replace(/\.\d+$/, '') || '(sem número)';
  const grupos = new Map();
  filtrada.forEach(e => {
    if (!grupos.has(e.faccao)) grupos.set(e.faccao, new Map());
    const g = grupos.get(e.faccao), k = loteDe(e) + '|' + e.remessa_id;
    if (!g.has(k)) g.set(k, []); g.get(k).push(e);
  });
  const piorPrazo = (es) => { const at = es.filter(e => /atraso|Atrasado/.test(e.atraso)); const d = Math.max(0, ...es.map(e => e.dias_atraso || 0)); return at.length ? chip(`${at[0].atraso}${d ? ` (${d}d)` : ''}`, 'erro') : chip(es[0].atraso, 'ok'); };
  const linhaVar = (e) => `<tr class="var-linha">
      <td></td><td>${h(e.lote)}</td><td>${h(e.cor)}</td><td>${h(e.tamanho)}</td>
      <td class="n">${num(e.qtd)}</td><td class="n">${num(e.qtd - e.saldo)}</td><td class="n forte">${num(e.saldo)}</td>
      <td colspan="2" class="peq">${h(e.ocorrencia || '')}</td>
      <td><div class="acoes">
        ${pode && !e.data_retorno ? `<button class="btn pri peq" data-ret="${e.id}">Retorno</button>` : ''}
        ${pode && !e.data_retorno ? `<button class="btn peq" data-oc="${e.id}">Ocorrência</button>` : ''}
        ${e.qtd - e.saldo > 0 ? `<button class="btn peq" data-hist="${e.id}">Retornos</button>` : ''}
        ${pode && !e.data_retorno && e.saldo > 0 && e.qtd - e.saldo > 0 ? `<button class="btn peq" data-fin="${e.id}">Encerrar saldo</button>` : ''}
        ${sup && e.data_retorno && e.saldo > 0 ? `<button class="btn peq" data-reab="${e.id}">Reabrir</button>` : ''}
        ${sup && e.qtd === e.saldo ? `<button class="btn peq perigo" data-del="${e.id}">🗑</button>` : ''}
      </div></td></tr>`;
  el.querySelector('#lista').innerHTML = [...grupos.entries()].map(([fac, lotes]) => {
    const todos = [...lotes.values()].flat();
    return `
    <h2 style="margin-top:14px">${h(fac)} <span class="muted peq">${num(todos.reduce((a, e) => a + e.saldo, 0))} peças pendentes · ${lotes.size} lote(s)</span></h2>
    <div class="tabela-wrap"><table><thead><tr><th>Lote</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Enviado</th><th class="n">Retornado</th><th class="n">Saldo</th>
      <th>Envio / previsão</th><th>Prazo</th><th></th></tr></thead>
    <tbody>${[...lotes.entries()].map(([k, es]) => { const x = es[0], aberto = abertosFac.has(k), abertos = es.filter(e => !e.data_retorno && e.saldo > 0);
      const cores = [...new Set(es.map(e => e.cor))], tams = [...new Set(es.map(e => e.tamanho))];
      return `<tr class="grupo lote-linha"><td class="forte" style="white-space:nowrap">${h(loteDe(x))}</td><td>${h(x.produto)}</td>
        <td class="peq">${cores.length} cor(es)</td><td class="peq">${h(tams.join(' '))}</td>
        <td class="n">${num(es.reduce((a, e) => a + e.qtd, 0))}</td><td class="n">${num(es.reduce((a, e) => a + e.qtd - e.saldo, 0))}</td><td class="n forte">${num(es.reduce((a, e) => a + e.saldo, 0))}</td>
        <td class="peq">${data(x.remessa_data)} → ${data(x.previsao)}</td><td>${piorPrazo(es)}</td>
        <td><div class="acoes"><button class="btn peq" data-abrir="${h(k)}">${aberto ? '▾ Fechar' : '▸ Variações'}</button>
          ${pode && abertos.length ? `<button class="btn pri peq" data-retlote="${h(k)}">Retorno do lote</button>` : ''}
          ${pode && abertos.length ? `<button class="btn peq" data-enclote="${h(k)}">Encerrar lote</button>` : ''}
          ${sup && x.etapa !== 'FINALIZAÇÃO' && es.every(e => !e.data_retorno && e.qtd === e.saldo) ? `<button class="btn peq perigo" data-desfaz="${h(k)}" title="Desfaz o envio: o lote volta para Aguardando distribuição">↩ Desfazer envio</button>` : ''}</div></td></tr>
        ${aberto ? `<tr class="var-cab"><th></th><th>Sublote</th><th>Cor</th><th>Tam.</th><th class="n">Enviado</th><th class="n">Retornado</th><th class="n">Saldo</th><th colspan="2">Ocorrência</th><th></th></tr>` + es.map(linhaVar).join('') : ''}`; }).join('')}</tbody></table></div>`; }).join('') || '<div class="vazio">Nada por aqui.</div>';
  const lotesPorChave = new Map(); grupos.forEach(g => g.forEach((es, k) => lotesPorChave.set(k, es)));
  el.querySelectorAll('[data-abrir]').forEach(b => b.onclick = () => { const k = b.dataset.abrir; abertosFac.has(k) ? abertosFac.delete(k) : abertosFac.add(k); render(el); });
  el.querySelectorAll('[data-retlote]').forEach(b => b.onclick = async () => {
    // busca o lote inteiro (inclusive variações já retornadas) para a grade mostrar tudo
    const base = lotesPorChave.get(b.dataset.retlote), lote = loteDe(base[0]);
    const todas = (await ler(db.from('v_envios').select('*').eq('remessa_id', base[0].remessa_id))).filter(e => loteDe(e) === lote);
    retornoLote(todas.length ? todas : base, () => render(el));
  });

  el.querySelectorAll('[data-desfaz]').forEach(b => b.onclick = async () => {
    const es = lotesPorChave.get(b.dataset.desfaz), x = es[0];
    const m = await pedirTexto(`Desfazer envio do lote ${loteDe(x)} — ${x.faccao}`,
      `O romaneio é apagado e as <b>${num(es.reduce((a, e) => a + e.qtd, 0))}</b> peças voltam para <b>Aguardando distribuição</b>. Só é possível porque ainda não houve nenhum retorno. Informe o motivo:`, { botao: 'Desfazer envio' });
    if (!m) return;
    const r = await chamar(db, 'desfazer_envio', { p_remessa_id: x.remessa_id, p_motivo: m });
    if (r) { toast(`Lote ${r.lotes} voltou para a distribuição (${num(r.qtd)} peças).`, 'ok'); render(el); }
  });

  el.querySelectorAll('[data-enclote]').forEach(b => b.onclick = async () => {
    const es = lotesPorChave.get(b.dataset.enclote).filter(e => !e.data_retorno), falta = es.reduce((a, e) => a + Math.max(0, e.saldo), 0);
    const m = await pedirTexto(`Encerrar lote ${loteDe(es[0])} — ${es[0].faccao}`,
      `Encerra as <b>${es.length}</b> variação(ões) em aberto deste lote de uma vez. ${falta ? `Ficam <b>${num(falta)}</b> peças como não devolvidas (não entram no pagamento).` : ''} Informe o motivo:`, { botao: 'Encerrar lote' });
    if (!m) return;
    let ok = 0;
    for (const e of es) if (await chamar(db, 'finalizar_envio', { p_envio_id: e.id, p_motivo: m })) ok++;
    toast(`${ok} de ${es.length} variação(ões) encerrada(s).`, ok === es.length ? 'ok' : 'erro'); render(el);
  });

  const acha = (id) => filtrada.find(x => x.id === id);
  el.querySelectorAll('[data-ret]').forEach(b => b.onclick = () => formRetorno(acha(b.dataset.ret), cad, () => render(el)));
  el.querySelectorAll('[data-oc]').forEach(b => b.onclick = async () => {
    const e = acha(b.dataset.oc);
    const t = await pedirTexto(`Ocorrência — ${e.lote}`, 'Descreva a ocorrência (deixe em branco e confirme para limpar).', { rotulo: 'Ocorrência', minimo: 0, botao: 'Salvar', classe: 'pri', valor: e.ocorrencia || '' });
    if (t !== null && await chamar(db, 'registrar_ocorrencia', { p_envio_id: e.id, p_texto: t })) { toast('Ocorrência salva.', 'ok'); render(el); }
  });
  el.querySelectorAll('[data-fin]').forEach(b => b.onclick = async () => {
    const e = acha(b.dataset.fin);
    const m = await pedirTexto(`Encerrar envio ${e.lote}`, `Ainda faltam <b>${e.saldo}</b> peças. Encerrar o envio assim mesmo (peças perdidas/não devolvidas)?`, { botao: 'Encerrar' });
    if (m && await chamar(db, 'finalizar_envio', { p_envio_id: e.id, p_motivo: m })) { toast('Envio encerrado.', 'ok'); render(el); }
  });
  el.querySelectorAll('[data-reab]').forEach(b => b.onclick = async () => {
    if (await chamar(db, 'reabrir_envio', { p_envio_id: b.dataset.reab })) { toast('Envio reaberto.', 'ok'); render(el); }
  });
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const e = acha(b.dataset.del);
    const m = await pedirTexto(`Excluir envio ${e.lote}`, `As ${e.qtd} peças voltam para "Aguardando distribuição".`, { botao: 'Excluir envio' });
    if (m && await chamar(db, 'excluir_envio', { p_envio_id: e.id, p_motivo: m })) { toast('Envio excluído.', 'ok'); render(el); }
  });
  el.querySelectorAll('[data-hist]').forEach(b => b.onclick = () => historico(acha(b.dataset.hist), () => render(el)));
}

export function formRetorno(e, cad, depois) {
  modal({
    titulo: `${e.interna ? 'Retorno da produção interna' : 'Retorno da facção'} — ${e.lote}`,
    corpo: `<p>${h(e.faccao)} · ${h(e.produto)} ${h(e.cor)} ${h(e.tamanho)} · enviado <b>${e.qtd}</b> · pendente <b>${e.saldo}</b></p>
      <form id="fr" class="grade g3">
        <label class="campo">Peças boas<input type="number" name="qtd" min="0" value="${e.saldo}" required></label>
        <label class="campo">Consertos (voltam para a facção)<input type="number" name="cons" min="0" value="0"></label>
        <label class="campo">Defeito (a descontar)<input type="number" name="def" min="0" value="0"></label>
        ${camposProximo(cad, e)}
        <label class="campo">Data do retorno<input type="date" name="data" value="${hojeISO()}" max="${hojeISO()}"></label>
        <label class="campo">Observação<input name="obs"></label>
      </form>
      <p class="muted peq">No fechamento paga-se (boas + consertos) × valor por peça; o conserto é pago junto com o lote. Defeito não tem conserto e é descontado.</p>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Registrar', classe: 'pri', acao: async (m) => {
      const f = m.querySelector('#fr'); if (!f.reportValidity()) return false;
      const qtd = +f.qtd.value || 0, cons = +f.cons.value || 0, def = +f.def.value || 0;
      if (qtd + cons + def <= 0) { toast('Informe a quantidade retornada.', 'erro'); return false; }
      if (qtd + cons + def > e.saldo && !confirm(`Voltaram ${qtd + cons + def - e.saldo} peça(s) a mais que o pendente (${e.saldo}). Registrar assim mesmo?`)) return false;
      const px = lerProximo(m); if (!px) return false;
      if (!await chamar(db, 'registrar_retorno', { p_envio_id: e.id, p_qtd: qtd, p_conserto: cons, p_defeito: def, ...px, p_data: f.data.value || null, p_obs: f.obs.value || null, p_excedente: qtd + cons + def > e.saldo })) return false;
      toast(`Retorno registrado. ${qtd} peça(s) → ${rotuloProximo(px, cad)}.`, 'ok'); depois();
    } }],
    aoAbrir: (m) => ligarProximo(m),
  });
}

async function historico(e, depois) {
  const rets = await ler(db.from('v_retornos').select('*').eq('envio_id', e.id).order('criado_em'));
  const sup = tem('supervisor');
  const m = modal({ titulo: `Retornos de ${e.lote}`, largo: true, corpo: `<div class="tabela-wrap"><table>
    <thead><tr><th>Data</th><th class="n">Boas</th><th class="n">Consertos</th><th class="n">Defeito</th><th>Destino</th><th class="n">Valor</th><th>Pago</th><th>Obs.</th><th></th></tr></thead>
    <tbody>${rets.map(r => `<tr><td>${data(r.data_retorno)}</td><td class="n">${num(r.qtd)}</td><td class="n">${num(r.qtd_conserto)}</td><td class="n">${num(r.qtd_defeito)}</td><td>${h(DESTINOS[r.proximo] || r.proximo)}</td>
      <td class="n">${moeda(r.valor_a_pagar)}</td><td>${r.pago ? chip('Pago', 'ok') : chip('A pagar', 'info')}</td><td class="peq">${h(r.obs || '')}</td>
      <td>${sup && !r.pago ? `<button class="btn peq perigo" data-x="${r.id}">🗑</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` });
  m.el.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => {
    const mt = await pedirTexto('Excluir retorno', 'As peças voltam a ficar pendentes na facção. Só é possível se a etapa seguinte não começou.', { botao: 'Excluir retorno' });
    if (mt && await chamar(db, 'excluir_retorno', { p_retorno_id: b.dataset.x, p_motivo: mt })) { toast('Retorno excluído.', 'ok'); m.fechar(); depois(); }
  });
}

// Retorno do lote inteiro: uma linha por variação (boas / consertos / defeito), mesmo próximo processo e data
function retornoLote(es, depois) {
  // grade cor × tamanho: para cada cor, uma linha com o pendente e outra com boa / conserto / defeito por tamanho
  const lote = String(es[0].lote || '').replace(/\.\d+$/, '');
  const tams = [...new Map(es.map(e => [e.tamanho, e.tamanho_ordem ?? 0])).entries()].sort((a, b) => a[1] - b[1]).map(x => x[0]);
  const cores = [...new Set(es.map(e => e.cor))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR'));
  const cel = new Map(); // cor|tam -> envios
  es.forEach(e => { const k = e.cor + '|' + e.tamanho; if (!cel.has(k)) cel.set(k, []); cel.get(k).push(e); });
  const aberto = (e) => !e.data_retorno && e.saldo > 0;
  const pend = (k) => (cel.get(k) || []).filter(aberto).reduce((a, e) => a + e.saldo, 0);
  const env = (k) => (cel.get(k) || []).reduce((a, e) => a + e.qtd, 0);
  const cab = (k) => { if (!cel.has(k)) return '<span class="muted">—</span>'; const p = pend(k), q = env(k);
    if (p <= 0) return `<span class="chip ok" title="Enviado ${q}">✓ retornado</span>`;
    return `${num(p)}${p < q ? `<small class="muted" style="display:block;font-weight:400">de ${num(q)}</small>` : ''}`; };
  const inp = (k, c, rot) => `<label class="rl-in"><span>${rot}</span><input class="inp num" type="number" min="0" inputmode="numeric" data-k="${h(k)}" data-c="${c}" placeholder="0"></label>`;
  modal({ titulo: `Retorno do lote ${lote} — ${es[0].faccao}`, largo: true,
    corpo: `<p class="muted peq">Digite em cada cor e tamanho quantas voltaram <b>boas</b>, quantas em <b>conserto</b> (voltam para a facção, pagas junto com o lote) e com <b>defeito</b> (a descontar). Em branco = 0.</p>
      <div class="acoes" style="margin-bottom:8px"><button class="btn peq" id="tudoboa">Preencher tudo como peça boa</button><button class="btn peq" id="limpa">Limpar</button></div>
      <div class="tabela-wrap"><table class="ret-lote"><thead><tr><th></th>${tams.map(t => `<th class="c">${h(t)}</th>`).join('')}<th class="c">Total</th></tr></thead>
      <tbody>${cores.map(cor => `
        <tr class="rl-qtd"><th>Pendente ${h(cor)}</th>${tams.map(t => { const k = cor + '|' + t; return `<td class="c forte">${cab(k)}</td>`; }).join('')}
          <td class="c forte">${num(tams.reduce((a, t) => a + pend(cor + '|' + t), 0))}</td></tr>
        <tr class="rl-ret"><th>Retorno ${h(cor)}</th>${tams.map(t => { const k = cor + '|' + t; return `<td>${cel.has(k) && pend(k) > 0 ? `<div class="rl-cel" data-cel="${h(k)}">${inp(k, 'b', 'Boa')}${inp(k, 'c', 'Cons.')}${inp(k, 'd', 'Def.')}</div>` : ''}</td>`; }).join('')}
          <td class="c peq" data-totcor="${h(cor)}"></td></tr>`).join('')}</tbody></table></div>
      <p class="peq" id="rl-tot" style="margin-top:6px"></p><div id="rl-aviso"></div>
      <div class="grade g3" style="margin-top:10px">
        ${camposProximo(null, es[0])}
        <label class="campo">Data do retorno<input type="date" id="dt" value="${hojeISO()}" max="${hojeISO()}"></label>
        <label class="campo">Observação<input id="obs"></label></div>`,
    aoAbrir: (m) => {
      ligarProximo(m);
      const v = (k, c) => +(m.querySelector(`[data-k="${CSS.escape(k)}"][data-c=${c}]`)?.value) || 0;
      const tot = () => {
        let tb = 0, tc = 0, td = 0;
        m.querySelectorAll('[data-cel]').forEach(d => { const k = d.dataset.cel, s = v(k, 'b') + v(k, 'c') + v(k, 'd'); tb += v(k, 'b'); tc += v(k, 'c'); td += v(k, 'd'); d.classList.toggle('erro', s > pend(k)); d.title = s > pend(k) ? `Voltaram ${s - pend(k)} a mais que o pendente` : ''; });
        cores.forEach(cor => { const x = tams.reduce((a, t) => { const k = cor + '|' + t; return a + v(k, 'b') + v(k, 'c') + v(k, 'd'); }, 0); const c = m.querySelector(`[data-totcor="${CSS.escape(cor)}"]`); if (c) c.textContent = x ? num(x) : ''; });
        m.querySelector('#rl-tot').innerHTML = `Boas <b>${num(tb)}</b> · Consertos <b>${num(tc)}</b> · Defeito <b>${num(td)}</b> · Total <b>${num(tb + tc + td)}</b> de ${num(es.filter(aberto).reduce((a, e) => a + e.saldo, 0))} pendentes`;
      };
      m.addEventListener('input', tot); tot();
      m.querySelector('#tudoboa').onclick = () => { m.querySelectorAll('[data-c=b]').forEach(i => { i.value = pend(i.dataset.k); }); m.querySelectorAll('[data-c=c],[data-c=d]').forEach(i => { i.value = ''; }); tot(); };
      m.querySelector('#limpa').onclick = () => { m.querySelectorAll('[data-c]').forEach(i => { i.value = ''; }); tot(); };
      m.querySelector('[data-c=b]')?.focus();
    },
    botoes: [{ texto: 'Cancelar' }, { texto: 'Registrar retorno', classe: 'pri', acao: async (m) => {
      const v = (k, c) => Math.max(0, +(m.querySelector(`[data-k="${CSS.escape(k)}"][data-c=${c}]`)?.value) || 0);
      const regs = [], excessos = [];
      for (const [k, envs] of cel) {
        let b = v(k, 'b'), c = v(k, 'c'), d = v(k, 'd');
        if (b + c + d === 0) continue;
        const abertos = envs.filter(aberto);
        if (!abertos.length) continue;
        if (b + c + d > pend(k)) excessos.push(`${k.replace('|', ' ')}: +${b + c + d - pend(k)}`);
        // distribui pelas variações (normalmente só uma por cor/tamanho); o que passar fica na última
        abertos.forEach((e, i) => {
          const ult = i === abertos.length - 1;
          let livre = ult ? Infinity : e.saldo; const tb = Math.min(b, livre); livre -= tb; const tc = Math.min(c, livre); livre -= tc; const tdd = Math.min(d, livre);
          b -= tb; c -= tc; d -= tdd;
          if (tb + tc + tdd > 0) regs.push({ id: e.id, b: tb, c: tc, d: tdd, exc: ult && tb + tc + tdd > e.saldo });
        });
      }
      if (excessos.length && !m.dataset.excOk) {
        m.dataset.excOk = '1';
        m.querySelector('#rl-aviso').innerHTML = `<div class="card" style="background:#fff7ed;border-left:3px solid #f59e0b;margin-top:6px">
          <b>Voltaram peças a mais que o pendente:</b> ${h(excessos.join(' · '))}.<br>Confira a contagem. Se estiver certo, clique em <b>Registrar retorno</b> de novo: o excedente fica registrado na observação do retorno.</div>`;
        return false;
      }
      if (!regs.length) { toast('Nada para registrar.', 'erro'); return false; }
      const px = lerProximo(m); if (!px) return false;
      const dt = m.querySelector('#dt').value || null, obs = m.querySelector('#obs').value || null;
      let ok = 0;
      for (const l of regs) { if (await chamar(db, 'registrar_retorno', { p_envio_id: l.id, p_qtd: l.b, p_conserto: l.c, p_defeito: l.d, ...px, p_data: dt, p_obs: obs, p_excedente: !!l.exc })) ok++; else break; }
      toast(`Retorno registrado em ${ok} de ${regs.length} variação(ões).`, ok === regs.length ? 'ok' : 'erro'); depois();
    } }] });
}

// ---------------- Peças na rua: facção → modelo → grade cor × tamanho (abre ao clicar); PDF e Excel ----------------
const ruaAbertos = new Set();
function pecasNaRua(el, lista) {
  const loteDe = (e) => String(e.lote || '').replace(/\.\d+$/, '');
  const agrupa = (es, f) => { const m = new Map(); es.forEach(e => { const k = f(e); if (!m.has(k)) m.set(k, []); m.get(k).push(e); }); return m; };
  const soma = (es) => es.reduce((a, e) => a + e.saldo, 0);
  const ord = (m) => [...m.entries()].sort((a, b) => soma(b[1]) - soma(a[1]));
  const tamsDe = (es) => [...new Map(es.map(e => [e.tamanho, e.tamanho_ordem ?? 0])).entries()].sort((a, b) => a[1] - b[1]).map(x => x[0]);
  const coresDe = (es) => [...new Set(es.map(e => e.cor))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR'));
  const q = (es, c, t) => es.filter(e => e.cor === c && e.tamanho === t).reduce((a, e) => a + e.saldo, 0);
  const n1De = (e) => modoRua === 'modelo' ? e.produto : e.faccao, n2De = (e) => modoRua === 'modelo' ? e.faccao : e.produto;
  const estrutura = () => ord(agrupa(lista, n1De)).map(([n1, es1]) => ({ n1, es1, filhos: ord(agrupa(es1, n2De)).map(([n2, es2]) => ({ n2, es2 })) }));
  const info = (es) => { const ls = [...new Set(es.map(loteDe))]; const at = es.some(e => /atras/i.test(e.atraso || '')); return { lotes: ls.join(', '), atraso: at }; };
  const grade = (es) => { const tams = tamsDe(es), cores = coresDe(es);
    return `<table class="grade-rua"><thead><tr><th>Cor</th>${tams.map(t => `<th class="n">${h(t)}</th>`).join('')}<th class="n">Total</th></tr></thead>
      <tbody>${cores.map(c => `<tr><td>${h(c)}</td>${tams.map(t => `<td class="n">${q(es, c, t) ? num(q(es, c, t)) : '<span class="muted">–</span>'}</td>`).join('')}<td class="n forte">${num(tams.reduce((a, t) => a + q(es, c, t), 0))}</td></tr>`).join('')}
      <tr class="grupo"><td>Total</td>${tams.map(t => `<td class="n">${num(cores.reduce((a, c) => a + q(es, c, t), 0))}</td>`).join('')}<td class="n forte">${num(soma(es))}</td></tr></tbody></table>`; };
  const est = estrutura();
  const resumo = `<b>${num(soma(lista))}</b> peças na rua · ${new Set(lista.map(e => e.faccao)).size} facção(ões) · ${new Set(lista.map(e => e.produto)).size} modelo(s) · ${new Set(lista.map(loteDe)).size} lote(s)`;
  const rot2 = modoRua === 'modelo' ? 'facção(ões)' : 'modelo(s)';

  el.querySelector('#lista').innerHTML = `
    <div class="acoes" style="margin:6px 0 10px;flex-wrap:wrap"><div class="abas" style="margin:0">
      <button data-modo="modelo" class="${modoRua === 'modelo' ? 'ativo' : ''}">Por modelo</button>
      <button data-modo="faccao" class="${modoRua === 'faccao' ? 'ativo' : ''}">Por facção</button></div>
      <button class="btn peq" id="rua-abrir">Abrir tudo</button><button class="btn peq" id="rua-fechar">Fechar tudo</button>
      <button class="btn" id="rua-pdf">📄 PDF</button><button class="btn" id="rua-xlsx">📊 Excel</button></div>
    <p class="peq">${resumo}</p>
    <div class="rua-arv">${est.map(({ n1, es1, filhos }) => { const k1 = modoRua + '|' + n1, ab1 = ruaAbertos.has(k1);
      return `<div class="rua-n1 ${ab1 ? 'aberto' : ''}"><button class="rua-cab" data-k="${h(k1)}"><span class="seta">${ab1 ? '▾' : '▸'}</span><b>${h(n1)}</b><span class="muted peq">${num(soma(es1))} peças · ${filhos.length} ${rot2}</span></button>
        ${ab1 ? `<div class="rua-filhos">${filhos.map(({ n2, es2 }) => { const k2 = k1 + '|' + n2, ab2 = ruaAbertos.has(k2), inf = info(es2);
          return `<div class="rua-n2 ${ab2 ? 'aberto' : ''}"><button class="rua-cab" data-k="${h(k2)}"><span class="seta">${ab2 ? '▾' : '▸'}</span><b>${h(n2)}</b>
            <span class="muted peq">${num(soma(es2))} peças · lote(s) ${h(inf.lotes)}${inf.atraso ? ' · <b style="color:#b91c1c">com atraso</b>' : ''}</span></button>
            ${ab2 ? `<div class="rua-grade">${grade(es2)}</div>` : ''}</div>`; }).join('')}</div>` : ''}</div>`; }).join('') || '<div class="vazio">Nada na rua com esses filtros.</div>'}</div>`;

  const re = () => pecasNaRua(el, lista);
  el.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { modoRua = b.dataset.modo; re(); });
  el.querySelectorAll('.rua-cab').forEach(b => b.onclick = () => { const k = b.dataset.k; ruaAbertos.has(k) ? ruaAbertos.delete(k) : ruaAbertos.add(k); re(); });
  el.querySelector('#rua-abrir').onclick = () => { est.forEach(({ n1, filhos }) => { const k1 = modoRua + '|' + n1; ruaAbertos.add(k1); filhos.forEach(f => ruaAbertos.add(k1 + '|' + f.n2)); }); re(); };
  el.querySelector('#rua-fechar').onclick = () => { ruaAbertos.clear(); re(); };

  // PDF: tudo aberto, na hierarquia facção (modelo) → grade
  el.querySelector('#rua-pdf').onclick = () => imprimirHtml(`<div class="rel-rua"><div class="rr-topo"><div><h1>Peças na rua — ${modoRua === 'modelo' ? 'por modelo' : 'por facção'}</h1><div>${data(hojeISO())} · ${resumo}</div></div><img src="img/logo-gms-pb.png"></div>
    ${est.map(({ n1, es1, filhos }) => `<section class="rr-n1"><h2>${h(n1)} <span>${num(soma(es1))} peças</span></h2>
      ${filhos.map(({ n2, es2 }) => { const inf = info(es2); return `<div class="rr-n2"><h3>${h(n2)} <span>${num(soma(es2))} peças · lote(s) ${h(inf.lotes)}${inf.atraso ? ' · com atraso' : ''}</span></h3>${grade(es2)}</div>`; }).join('')}</section>`).join('')}</div>`);

  // Excel: uma linha por cor, colunas de tamanho
  el.querySelector('#rua-xlsx').onclick = async () => {
    const tams = tamsDe(lista);
    const cab = [modoRua === 'modelo' ? 'Modelo' : 'Facção', modoRua === 'modelo' ? 'Facção' : 'Modelo', 'Lotes', 'Atraso', 'Cor', ...tams, 'Total'];
    const linhas = [cab];
    est.forEach(({ n1, filhos }) => filhos.forEach(({ n2, es2 }) => { const inf = info(es2);
      coresDe(es2).forEach(c => { const vals = tams.map(t => q(es2, c, t) || null); linhas.push([n1, n2, inf.lotes, inf.atraso ? 'sim' : '', c, ...vals, vals.reduce((a, v) => a + (v || 0), 0)]); }); }));
    try { await baixarXlsx(`pecas-na-rua-${modoRua}-${hojeISO()}.xlsx`, [{ nome: 'Peças na rua', linhas, larguras: [34, 34, 28, 7, 16, ...tams.map(() => 7), 8] }]); }
    catch (e) { toast(e.message, 'erro'); }
  };
}

// ---------- Próximo processo (com finalização externa: escolhe a facção que vai finalizar) ----------
let _facs = [];
cadastros(db).then(c => { _facs = c.faccoes.filter(f => !f.interna && f.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')); });
function camposProximo(cad, e) {
  const facs = cad ? cad.faccoes.filter(f => !f.interna && f.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')) : _facs;
  const ops = [...PROXIMOS.map(k => [k, DESTINOS[k]]), ['FINALIZAÇÃO EXTERNA', 'Finalização externa (facção)']];
  const prev = new Date(); prev.setDate(prev.getDate() + 7);
  return `<label class="campo">Próximo processo<select name="prox" data-prox>${ops.map(([k, r]) => `<option value="${k}" ${e?.etapa === 'FINALIZAÇÃO' && k === 'REVISÃO' ? 'selected' : ''}>${h(r)}</option>`).join('')}</select></label>
    <label class="campo" data-ext hidden>Facção que vai finalizar<select data-facfinal><option value="">Selecione…</option>${facs.map(f => `<option value="${f.id}">${h(f.nome)}</option>`).join('')}</select></label>
    <label class="campo" data-ext hidden>Previsão de volta da finalização<input type="date" data-prevfinal value="${prev.toLocaleDateString('en-CA')}"></label>`;
}
function ligarProximo(m) {
  const sel = m.querySelector('[data-prox]'); if (!sel) return;
  const at = () => m.querySelectorAll('[data-ext]').forEach(x => { x.hidden = sel.value !== 'FINALIZAÇÃO EXTERNA'; });
  sel.addEventListener('change', at); at();
}
function lerProximo(m) {
  const p = m.querySelector('[data-prox]').value;
  if (p !== 'FINALIZAÇÃO EXTERNA') return { p_proximo: p };
  const f = m.querySelector('[data-facfinal]').value;
  if (!f) { toast('Escolha a facção que vai fazer a finalização.', 'erro'); return null; }
  return { p_proximo: p, p_faccao_final: +f, p_previsao_final: m.querySelector('[data-prevfinal]').value || null };
}
function rotuloProximo(px, cad) {
  if (px.p_proximo !== 'FINALIZAÇÃO EXTERNA') return DESTINOS[px.p_proximo];
  const f = (cad ? cad.faccoes : _facs).find(x => x.id === px.p_faccao_final);
  return `finalização externa${f ? ' — ' + f.nome : ''}`;
}
