import { db, tem, soApontador } from '../app.js';
import { h, num, data, chip, chamar, ler, cadastros, toast, hojeISO, pedirTexto, distintos, filtroSel, contem, msgErro, previaImpressao } from '../util.js';

// Apontador por hora (substitui o APONTADOR GMS do AppSheet).
// Regras no banco (gms.salvar_apontamento_hora): meta da hora = arredondar(META/HORA × tempo ÷ 60);
// tempo = fim − início, menos 60 min se atravessar a hora inteira do almoço do grupo do operador;
// eficiência = realizado ÷ meta da hora; saldo = realizado − meta da hora. Travete com produção vai para Peças prontas.

let aba = 'folha';
let fData = hojeISO(), fAte = hojeISO(), fOper = '', busca = '', fProd = '', fCor = '';
let mes = hojeISO().slice(0, 7);
let abaHist = 'hist', limiteAud = 130; // Histórico: abas Histórico / Auditoria (auditoria só administrativo)
let ultimo = {}; // mantém operador/produto/lote entre lançamentos seguidos

export async function render(el, rota) {
  const apont = soApontador();
  // Histórico (tela própria no menu, abaixo de Apontador)
  if (rota && rota.hash === '#/apontamentos') {
    const aud = !apont && tem('supervisor');
    if (!aud) abaHist = 'hist';
    el.innerHTML = `<div class="cab"><div><h1>Histórico de apontamentos</h1><p>${apont ? 'Todos os apontamentos, inclusive o histórico do AppSheet.' : 'Todos os lançamentos do apontador, com meta e eficiência.'}</p></div></div>
      ${aud ? `<div class="abas"><button data-h="hist" class="${abaHist === 'hist' ? 'ativo' : ''}">Histórico</button><button data-h="aud" class="${abaHist === 'aud' ? 'ativo' : ''}">Auditoria</button></div>` : ''}
      <div id="alvo"></div>`;
    el.querySelectorAll('[data-h]').forEach(b => b.onclick = () => {
      abaHist = b.dataset.h;
      // auditoria abre olhando os últimos 30 dias (o histórico abre só no dia)
      if (abaHist === 'aud' && fData === fAte) { const d = new Date(); d.setDate(d.getDate() - 30); fData = d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); }
      render(el, rota); });
    return abaHist === 'aud' ? auditoria(el.querySelector('#alvo'), el) : lista(el.querySelector('#alvo'), el);
  }
  if (!['folha', 'hoje', 'edicao', 'indicador', 'mensal', 'relatorio'].includes(aba) || (apont && !['folha', 'hoje', 'edicao'].includes(aba))) aba = 'folha';
  el.innerHTML = `
    <div class="cab"><div><h1>${apont ? 'Apontamento' : 'Apontador'}</h1><p>Folha de produção diária: escolha a data e o operador e preencha uma linha por apontamento.</p></div></div>
    <div class="abas">
      <button data-a="folha" class="${aba === 'folha' ? 'ativo' : ''}">Apontamento</button>
      <button data-a="hoje" class="${aba === 'hoje' ? 'ativo' : ''}">Lançados hoje</button>
      <button data-a="edicao" class="${aba === 'edicao' ? 'ativo' : ''}">Edição</button>
      ${apont ? '' : `<button data-a="indicador" class="${aba === 'indicador' ? 'ativo' : ''}">Indicador</button>
      <button data-a="mensal" class="${aba === 'mensal' ? 'ativo' : ''}">Mensal</button>
      <button data-a="relatorio" class="${aba === 'relatorio' ? 'ativo' : ''}">Relatório</button>`}
    </div>
    <div id="alvo"></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; render(el, rota); });
  const alvo = el.querySelector('#alvo');
  if (aba === 'hoje') return lancadosDia(alvo, el);
  if (aba === 'edicao') return edicaoDia(alvo, el);
  if (aba === 'indicador') return indicador(alvo, el);
  if (aba === 'mensal') return mensal(alvo, el);
  if (aba === 'relatorio') return relatorioPct(alvo, el);
  if (!(apont || tem('producao'))) { alvo.innerHTML = '<div class="card">Lançar apontamento exige o perfil Produção.</div>'; return; }
  return folha(alvo, el);
}

// ---------------- Folha de produção diária (lançar várias linhas) ----------------
let folhaEstado = null; // { data, operador, linhas: [...] } — mantém o que foi digitado ao trocar de aba
const linhaVazia = (base = {}) => ({ inicio: '', fim: '', lote: '', produto: '', funcao: '', cor: '', tamanho: '', qtd: '', obs: '', ...base, ok: false, erro: '' });

async function folha(alvo, el) {
  const { cad, horarios, roteiro, lotes } = await dadosLancamento();
  const comRoteiro = new Set(roteiro.map(r => r.produto_id));
  const produtos = cad.produtos.filter(p => p.ativo !== false && (comRoteiro.has(p.id) || p.apelido))
    .map(p => ({ id: p.id, nome: p.cod ? `${p.cod} | ${p.apelido || p.nome_base}` : (p.apelido || p.nome_base) }));
  const operadores = cad.operadores.filter(o => o.ativo !== false);
  const cores = cad.cores.filter(c => c.ativo !== false), tams = cad.tamanhos.filter(t => t.ativo !== false);
  if (!folhaEstado) folhaEstado = { data: hojeISO(), operador: '', linhas: Array.from({ length: 8 }, () => linhaVazia()) };
  const E = folhaEstado;
  const faixaDe = (ini) => { const faixas = faixasVig(horarios, E.data); return faixas.filter(f => f <= ini).pop() || faixas[0]; };   // faixa da hora = última faixa que começa até o início
  const opt = (lista, atual, vazio = '') => `<option value="">${vazio}</option>` + lista.map(x => `<option value="${x.id}" ${String(x.id) === String(atual ?? '') ? 'selected' : ''}>${h(x.nome)}</option>`).join('');
  const funcsDe = (pid, atual) => {
    const funcs = roteiro.filter(r => r.produto_id === Number(pid)).map(r => ({ id: r.processo_id, nome: (cad.processos.find(p => p.id === r.processo_id) || {}).nome || '?' }));
    // produto com roteiro: só os processos cadastrados nele; sem roteiro (ex.: FALTA): todos
    if (funcs.length) return '<option value=""></option>' + funcs.map(x => `<option value="${x.id}" ${String(x.id) === String(atual) ? 'selected' : ''}>${h(x.nome)}</option>`).join('');
    const outras = cad.processos.filter(p => p.ativo !== false);
    return '<option value=""></option>' + outras.map(x => `<option value="${x.id}" ${String(x.id) === String(atual) ? 'selected' : ''}>${h(x.nome)}</option>`).join('');
  };
  const preenchida = (l) => ['inicio', 'fim', 'lote', 'produto', 'funcao', 'qtd'].some(k => String(l[k] ?? '') !== '');
  const linhaHtml = (l, i) => `<tr data-i="${i}" class="${l.ok ? 'fl-ok' : l.erro ? 'fl-erro' : ''}">
      <td class="n muted">${i + 1}</td>
      <td><input type="time" class="inp" data-k="inicio" value="${h(l.inicio)}" ${l.ok ? 'disabled' : ''}></td>
      <td><input type="time" class="inp" data-k="fim" value="${h(l.fim)}" ${l.ok ? 'disabled' : ''}></td>
      <td><input class="inp" data-k="lote" list="dl-lotes" value="${h(l.lote)}" placeholder="ex.: 38-11 2026" ${l.ok ? 'disabled' : ''}></td>
      <td class="fl-prod"><select data-k="produto" ${l.ok ? 'disabled' : ''}>${opt(produtos, l.produto)}</select></td>
      <td class="fl-proc"><select data-k="funcao" ${l.ok ? 'disabled' : ''}>${funcsDe(l.produto, l.funcao)}</select></td>
      <td class="fl-cor"><select data-k="cor" ${l.ok ? 'disabled' : ''}>${opt(cores, l.cor)}</select></td>
      <td><select data-k="tamanho" data-nobusca ${l.ok ? 'disabled' : ''}>${opt(tams, l.tamanho)}</select></td>
      <td><input type="number" class="inp num" data-k="qtd" min="0" step="1" value="${h(l.qtd)}" ${l.ok ? 'disabled' : ''}></td>
      <td class="fl-obs"><input class="inp" data-k="obs" value="${h(l.obs || '')}" placeholder="Obs." ${l.ok ? 'disabled' : ''}></td>
      <td class="fl-acoes">${l.ok ? '<span class="chip ok">✓ lançado</span>' : `<button class="btn peq" data-dup="${i}" title="Duplicar: repete lote, produto, cor e tamanho">⧉</button><button class="btn peq" data-del="${i}" title="Limpar a linha">✕</button>`}
        ${l.erro ? `<div class="fl-msg">${h(l.erro)}</div>` : ''}</td></tr>`;
  alvo.innerHTML = `
    <div class="card">
      <div class="grade g3">
        <label class="campo">Data<input type="date" id="f-data" value="${h(E.data)}" max="${hojeISO()}"></label>
        <label class="campo">Operador<select id="f-op">${opt(operadores, E.operador, 'Selecione…')}</select></label>
        <div class="campo"><span>&nbsp;</span><span class="muted peq" id="f-resumo"></span></div>
      </div>
      <datalist id="dl-lotes">${lotes.map(l => `<option value="${h(l.lote)}">`).join('')}</datalist>
      <div class="tabela-wrap" style="margin-top:10px"><table class="folha-ap"><thead><tr><th>#</th><th>Início</th><th>Fim</th><th>Lote</th><th>Produto</th><th>Processo</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th>Observação</th><th></th></tr></thead>
        <tbody>${E.linhas.map(linhaHtml).join('')}</tbody></table></div>
      <div class="acoes" style="margin-top:10px;justify-content:space-between">
        <div class="acoes"><button class="btn" id="f-mais">+ Linha em branco</button><button class="btn" id="f-nova">Nova folha</button></div>
        <button class="btn pri" id="f-salvar">Lançar linhas preenchidas</button></div>
    </div>`;
  const tb = alvo.querySelector('tbody');
  const resumo = () => {
    const pend = E.linhas.filter(l => !l.ok && preenchida(l)), ok = E.linhas.filter(l => l.ok);
    alvo.querySelector('#f-resumo').textContent = `${pend.length} linha(s) para lançar · ${ok.length} lançada(s) nesta folha`;
  };
  const redesenhar = () => folha(alvo, el);
  alvo.querySelector('#f-data').onchange = (e) => { E.data = e.target.value; };
  alvo.querySelector('#f-op').onchange = (e) => { E.operador = e.target.value; };
  tb.addEventListener('input', (e) => { const k = e.target.dataset.k; if (!k) return; const i = +e.target.closest('tr').dataset.i; E.linhas[i][k] = e.target.value; E.linhas[i].erro = ''; resumo(); });
  tb.addEventListener('change', (e) => {
    const k = e.target.dataset.k; if (!k) return;
    const tr = e.target.closest('tr'), i = +tr.dataset.i, l = E.linhas[i];
    l[k] = e.target.value;
    if (k === 'lote' && l.lote) { // lote conhecido: o produto vem do corte
      const c = lotes.find(x => x.lote.toLowerCase() === l.lote.trim().toLowerCase());
      if (c && String(l.produto) !== String(c.produto_id) && produtos.some(p => p.id === c.produto_id)) { l.produto = String(c.produto_id); l.funcao = ''; return redesenhar(); }
    }
    if (k === 'produto') { l.funcao = ''; tr.querySelector('[data-k=funcao]').innerHTML = funcsDe(l.produto, ''); }
    resumo();
  });
  tb.querySelectorAll('[data-dup]').forEach(b => b.onclick = () => {
    const i = +b.dataset.dup, l = E.linhas[i];
    const nova = linhaVazia({ inicio: l.fim || '', lote: l.lote, produto: l.produto, cor: l.cor, tamanho: l.tamanho });
    const vazia = E.linhas.findIndex((x, j) => j > i && !x.ok && !preenchida(x));
    if (vazia >= 0) E.linhas[vazia] = nova; else E.linhas.splice(i + 1, 0, nova);
    redesenhar();
  });
  tb.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { E.linhas[+b.dataset.del] = linhaVazia(); redesenhar(); });
  alvo.querySelector('#f-mais').onclick = () => { E.linhas.push(linhaVazia()); redesenhar(); };
  alvo.querySelector('#f-nova').onclick = () => { folhaEstado = { data: E.data, operador: '', linhas: Array.from({ length: 8 }, () => linhaVazia()) }; redesenhar(); };
  alvo.querySelector('#f-salvar').onclick = async (ev) => {
    if (!E.data || !E.operador) return toast('Escolha a data e o operador.', 'erro');
    const pend = E.linhas.filter(l => !l.ok && preenchida(l));
    if (!pend.length) return toast('Nenhuma linha preenchida para lançar.', 'erro');
    for (const l of pend) {
      l.erro = !l.inicio || !l.fim ? 'Preencha início e fim.' : l.fim <= l.inicio ? 'O fim tem que ser depois do início.'
        : !l.produto ? 'Escolha o produto.' : !l.funcao ? 'Escolha o processo.' : l.qtd === '' || +l.qtd < 0 ? 'Informe a quantidade.' : '';
    }
    if (pend.some(l => l.erro)) { toast('Corrija as linhas marcadas em vermelho.', 'erro'); return redesenhar(); }
    ev.target.disabled = true;
    let ok = 0;
    for (const l of pend) {
      const { data: r, error } = await db.rpc('salvar_apontamento_hora', {
        p_id: null, p_data: E.data, p_hora: faixaDe(l.inicio), p_operador_id: +E.operador, p_produto_id: +l.produto,
        p_cor_id: l.cor ? +l.cor : null, p_tamanho_id: l.tamanho ? +l.tamanho : null, p_processo_id: +l.funcao, p_lote: l.lote.trim() || null,
        p_inicio: l.inicio, p_fim: l.fim, p_realizado: +l.qtd, p_obs: (l.obs || '').trim() || null });
      if (error) l.erro = msgErro(error); else { l.ok = true; l.erro = ''; ok++; }
    }
    toast(`${ok} de ${pend.length} linha(s) lançada(s).`, ok === pend.length ? 'ok' : 'erro');
    redesenhar();
  };
  resumo();
}

// ---------------- Lançados no dia, agrupados por operador ----------------
async function lancadosDia(alvo, el) {
  const fDia = hojeISO();
  const apont = soApontador();
  // "lançados hoje" = lançados no sistema hoje (data de lançamento), mesmo que a produção seja de outro dia
  const ini = new Date(fDia + 'T00:00:00').toISOString();
  const dados = await ler(db.from(apont ? 'v_apontamentos_lancados' : 'v_apontamentos_hora').select('*').gte('criado_em', ini).order('operador').order('data').order('inicio').limit(3000));
  const retro = dados.filter(a => a.data !== fDia).length;
  const grupos = new Map();
  dados.forEach(a => { if (!grupos.has(a.operador)) grupos.set(a.operador, []); grupos.get(a.operador).push(a); });
  alvo.innerHTML = `
    <div class="card" style="display:flex;gap:24px;flex-wrap:wrap;align-items:baseline"><div><span class="muted peq">Lançados em</span><div class="forte" style="font-size:1.2rem">${data(fDia)}</div></div>
      <div><span class="muted peq">Linhas lançadas</span><div class="forte" style="font-size:1.2rem">${num(dados.length)}</div></div>
      <div><span class="muted peq">Peças</span><div class="forte" style="font-size:1.2rem">${num(dados.reduce((s, a) => s + a.realizado, 0))}</div></div>
      <div><span class="muted peq">Operadores</span><div class="forte" style="font-size:1.2rem">${grupos.size}</div></div>
      ${retro ? `<div><span class="muted peq">Retroativos</span><div class="forte" style="font-size:1.2rem">${num(retro)}</div></div>` : ''}</div>
    ${[...grupos.entries()].map(([op, ls]) => `
      <h2 style="margin-top:14px">${h(op)} <span class="muted peq">${num(ls.reduce((s, a) => s + a.realizado, 0))} peças · ${ls.length} lançamento(s)</span></h2>
      <div class="tabela-wrap"><table><thead><tr><th>Produção</th><th>Início–fim</th><th>Lote</th><th>Produto</th><th>Processo</th><th>Cor</th><th>Tam.</th><th class="n">Peças</th>${apont ? '' : '<th class="n">Meta</th><th class="n">Efic.</th>'}</tr></thead>
      <tbody>${ls.map(a => `<tr><td>${a.data !== fDia ? chip(data(a.data), 'alerta') : data(a.data)}</td><td>${h((a.inicio || '').slice(0, 5))}–${h((a.fim || '').slice(0, 5))}</td><td>${h(a.lote || '')}</td><td>${h(a.produto)}</td><td>${h(a.funcao)}</td>
        <td>${h(a.cor || '')}</td><td>${h(a.tamanho || '')}</td><td class="n forte">${num(a.realizado)}</td>
        ${apont ? '' : `<td class="n">${a.nova_meta != null ? num(a.nova_meta) : ''}</td><td class="n">${a.eficiencia != null ? chip(num(a.eficiencia * 100, 1) + '%', a.eficiencia >= 1 ? 'ok' : a.eficiencia >= 0.8 ? 'alerta' : 'erro') : ''}</td>`}</tr>`).join('')}</tbody></table></div>`).join('')
      || '<div class="vazio">Nenhum lançamento feito hoje.</div>'}`;
}

// ---------------- Lançar ----------------
async function dadosLancamento() {
  const [cad, horarios, roteiro, lotes] = await Promise.all([
    cadastros(db),
    ler(db.from('horarios').select('*').order('ordem')),
    ler(db.from('produto_processos').select('produto_id, processo_id, meta_hora, sequencia').order('sequencia')),
    ler(db.from('cortes').select('lote, produto_id').order('data', { ascending: false }).limit(300)),
  ]);
  return { cad, horarios, roteiro, lotes };
}

function faixaAtual(horarios) {
  horarios = horarios.filter(x => faixasVig([x], hojeISO()).length);
  const agora = new Date().toTimeString().slice(0, 5);
  const f = horarios.find(x => x.hora.slice(0, 5) >= agora) || horarios[horarios.length - 1];
  return f ? f.hora.slice(0, 5) : '';
}

async function lancar(alvo, el, edicao = null) {
  const d = await dadosLancamento();
  const { cad, horarios, roteiro, lotes } = d;
  const comRoteiro = new Set(roteiro.map(r => r.produto_id));
  const produtos = cad.produtos.filter(p => p.ativo !== false && (comRoteiro.has(p.id) || p.apelido))
    .map(p => ({ id: p.id, nome: p.cod ? `${p.cod} | ${p.apelido || p.nome_base}` : (p.apelido || p.nome_base), codigo: p.codigo }));
  const v = edicao || { data: hojeISO(), hora: faixaAtual(horarios), ...ultimo };
  const opt = (lista, atual, rot = 'nome') => '<option value="">Selecione…</option>' + lista.map(x => `<option value="${x.id}" ${String(x.id) === String(atual ?? '') ? 'selected' : ''}>${h(x[rot])}</option>`).join('');
  alvo.innerHTML = `
    <div class="card">
      ${edicao ? `<div class="aviso-box">${edicao.id ? 'Alterando um lançamento.' : 'Incluindo um lançamento que ficou faltando neste dia.'}</div>` : ''}
      <form id="fa" class="grade g2">
        <label class="campo">Data<input type="date" name="data" value="${h(v.data)}" required></label>
        <label class="campo">Hora (faixa)<select name="hora" required>${horarios.filter(x => faixasVig([x], v.data).length || x.hora.slice(0, 5) === String(v.hora || '').slice(0, 5)).map(x => `<option ${x.hora.slice(0, 5) === String(v.hora || '').slice(0, 5) ? 'selected' : ''}>${x.hora.slice(0, 5)}</option>`).join('')}</select></label>
        <label class="campo">Operador<select name="operador" required>${opt(cad.operadores.filter(o => o.ativo || String(o.id) === String(v.operador)), v.operador)}</select></label>
        <label class="campo">Produto<select name="produto" required>${opt(produtos, v.produto)}</select></label>
        <label class="campo">Função<select name="funcao" required></select></label>
        <label class="campo">Lote<input name="lote" list="dl-lotes" value="${h(v.lote || '')}" placeholder="ex.: 75-11 2026"><datalist id="dl-lotes">${lotes.map(l => `<option value="${h(l.lote)}">`).join('')}</datalist></label>
        <label class="campo">Cor<select name="cor">${opt(cad.cores.filter(c => c.ativo !== false || String(c.id) === String(v.cor)), v.cor)}</select></label>
        <label class="campo">Tamanho<select name="tamanho">${opt(cad.tamanhos.filter(t => t.ativo !== false || String(t.id) === String(v.tamanho)), v.tamanho)}</select></label>
        <label class="campo">Início<input type="time" name="inicio" value="${h((v.inicio || '').slice(0, 5))}" required></label>
        <label class="campo">Fim<input type="time" name="fim" value="${h((v.fim || '').slice(0, 5))}" required></label>
        <label class="campo">Realizado (peças)<input type="number" name="realizado" min="0" step="1" value="${h(v.realizado ?? '')}" required></label>
        <label class="campo">Observação<input name="obs" value="${h(v.obs || '')}"></label>
      </form>
      <div id="previa" class="muted" style="margin:10px 0"></div>
      <div class="acoes"><button class="btn pri" id="salvar">${edicao?.id ? 'Salvar alteração' : 'Lançar'}</button>${edicao ? '<button class="btn" id="cancelar">Cancelar</button>' : ''}</div>
    </div>
    ${edicao ? '' : '<h3 style="margin-top:18px">Lançados hoje</h3><div id="hoje"></div>'}`;
  const f = alvo.querySelector('#fa');
  const selFunc = f.elements.funcao;
  const montarFuncoes = () => {
    const pid = Number(f.elements.produto.value);
    const funcs = roteiro.filter(r => r.produto_id === pid).map(r => ({ ...r, nome: (cad.processos.find(p => p.id === r.processo_id) || {}).nome || '?' }));
    // produto com roteiro: só os processos dele (mais o já gravado, se for uma edição antiga); sem roteiro: todos
    const atual = cad.processos.find(p => String(p.id) === String(v.funcao ?? ''));
    const extra = funcs.length && atual && !funcs.some(x => x.processo_id === atual.id) && pid === Number(v.produto) ? [atual] : [];
    const outras = funcs.length ? extra : cad.processos.filter(p => p.ativo !== false);
    selFunc.innerHTML = '<option value="">Selecione…</option>' +
      funcs.map(x => `<option value="${x.processo_id}" ${String(x.processo_id) === String(v.funcao ?? '') ? 'selected' : ''}>${h(x.nome)}${soApontador() ? '' : x.meta_hora ? ` · ${x.meta_hora}/h` : ' · sem meta'}</option>`).join('') +
      outras.map(p => `<option value="${p.id}" ${String(p.id) === String(v.funcao ?? '') ? 'selected' : ''}>${h(p.nome)}${funcs.length ? ' (fora do roteiro)' : ''}</option>`).join('');
  };
  const previa = () => {
    const o = Object.fromEntries(new FormData(f));
    const op = cad.operadores.find(x => String(x.id) === o.operador);
    const r = roteiro.find(x => String(x.produto_id) === o.produto && String(x.processo_id) === o.funcao);
    if (!o.inicio || !o.fim || o.fim <= o.inicio) { alvo.querySelector('#previa').innerHTML = ''; return; }
    const min = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
    let tempo = min(o.fim) - min(o.inicio);
    const alm = op && op.grupo_almoco === 1 ? ['11:30', '12:30'] : op && op.grupo_almoco === 2 ? ['12:30', '13:30'] : null;
    if (alm && o.inicio <= alm[0] && o.fim > alm[1]) tempo -= 60;
    const metaH = r?.meta_hora;
    const meta = metaH ? Math.round(metaH * tempo / 60) : 0;
    const real = Number(o.realizado || 0);
    if (soApontador()) { alvo.querySelector('#previa').innerHTML = `Tempo ${tempo} min`; return; }
    alvo.querySelector('#previa').innerHTML = metaH
      ? `Tempo ${tempo} min · meta da hora <b>${meta}</b> (${metaH}/h) · eficiência <b>${meta ? num(real / meta * 100, 2) : '—'}%</b> · saldo ${num(real - meta)}`
      : `Tempo ${tempo} min · <span class="alerta">esta função não tem meta cadastrada para o produto; a eficiência fica em branco.</span>`;
  };
  montarFuncoes();
  f.elements.produto.onchange = () => { montarFuncoes(); previa(); };
  f.oninput = previa; previa();
  // a faixa de hora acompanha o horário de início (última faixa que começa até o início)
  f.elements.inicio.addEventListener('change', () => { const ini = f.elements.inicio.value; if (!ini) return;
    const fx = faixasVig(horarios, f.elements.data.value || hojeISO()).filter(x => x <= ini).pop(); if (fx) f.elements.hora.value = fx; });
  alvo.querySelector('#cancelar')?.addEventListener('click', () => edicao && edicao._voltar ? edicao._voltar() : render(el, { hash: '#/apontamentos' }));
  alvo.querySelector('#salvar').onclick = async () => {
    if (!f.reportValidity()) return;
    const o = Object.fromEntries(new FormData(f));
    const r = await chamar(db, 'salvar_apontamento_hora', {
      p_id: edicao?.id || null, p_data: o.data, p_hora: o.hora, p_operador_id: +o.operador, p_produto_id: +o.produto,
      p_cor_id: o.cor ? +o.cor : null, p_tamanho_id: o.tamanho ? +o.tamanho : null, p_processo_id: +o.funcao, p_lote: o.lote || null,
      p_inicio: o.inicio, p_fim: o.fim, p_realizado: +o.realizado, p_obs: o.obs || null });
    if (!r) return;
    if (soApontador()) toast(`Lançado: ${num(+o.realizado)} peça(s).${r.pronto_criado ? ' Enviado para Peças prontas.' : ''}`, 'ok'); else
    toast(`Lançado: meta ${r.meta}, eficiência ${r.eficiencia != null ? num(r.eficiencia * 100, 2) + '%' : '—'}${r.pronto_criado ? ' · enviado para Peças prontas' : ''}`, 'ok');
    if (edicao) { if (edicao._voltar) return edicao._voltar(); location.hash = '#/apontamentos'; return render(el, { hash: '#/apontamentos' }); }
    ultimo = { data: o.data, hora: o.hora, operador: o.operador, produto: o.produto, funcao: o.funcao, lote: o.lote, cor: o.cor, tamanho: o.tamanho, inicio: o.fim };
    render(el);
  };
  if (!edicao) {
    const hoje = await ler(db.from('v_apontamentos_hora').select('*').eq('data', hojeISO()).order('criado_em', { ascending: false }).limit(200));
    alvo.querySelector('#hoje').innerHTML = soApontador() ? tabelaSimples(hoje) : tabela(hoje, false);
  }
}

// lançamentos do dia para o login do apontador (sem meta e eficiência)
// linha excluída: continua no histórico (sem riscar), com data, quem excluiu e o motivo
const marcaExcl = (a) => a.excluido ? `<div class="excl-info">${chip('Excluído', 'erro')} ${new Date(a.excluido_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}${a.excluido_por ? ` · ${h(a.excluido_por)}` : ''} — <b>${h(a.motivo || '')}</b></div>` : '';
const clsExcl = (a) => a.excluido ? ' class="linha-excl"' : '';
function tabelaSimples(lista, comData = false) {
  // ordem: data, operador, início–fim, lote, produto, processo, cor, tamanho, qtd, observação
  return `<div class="tabela-wrap"><table><thead><tr>${comData ? '<th>Data</th>' : ''}<th>Operador</th><th>Início–fim</th><th>Lote</th><th>Produto</th><th>Processo</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th>Observação</th></tr></thead>
    <tbody>${lista.map(a => `<tr${clsExcl(a)}>${comData ? `<td>${data(a.data)}</td>` : ''}<td>${h(a.operador)}</td><td class="peq">${h((a.inicio || '').slice(0, 5))}–${h((a.fim || '').slice(0, 5))}</td>
      <td>${h(a.lote || '')}</td><td>${h(a.produto)}</td><td>${h(a.funcao || '')}</td><td>${h(a.cor || '')}</td><td>${h(a.tamanho || '')}</td>
      <td class="n forte">${num(a.realizado)}</td><td class="peq">${h(a.obs || '')}${marcaExcl(a)}</td></tr>`).join('') || `<tr><td colspan="${comData ? 10 : 9}" class="vazio">${comData ? 'Nenhum lançamento no período.' : 'Nenhum lançamento hoje.'}</td></tr>`}</tbody></table></div>`;
}

// ---------------- Lista ----------------
function tabela(lista, acoes) {
  // mesma ordem do apontamento (data na frente); depois as colunas de meta e eficiência
  return `<div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Operador</th><th>Início–fim</th><th>Lote</th><th>Produto</th><th>Processo</th><th>Cor</th><th>Tam.</th>
    <th class="n">Qtd</th><th>Observação</th><th class="n">Min</th><th class="n">Meta/h</th><th class="n">Meta</th><th class="n">Efic.</th><th>Origem</th>${acoes ? '<th></th>' : ''}</tr></thead>
    <tbody>${lista.map(a => `<tr${clsExcl(a)}><td>${data(a.data)}</td><td>${h(a.operador)}</td><td class="peq">${h((a.inicio || '').slice(0, 5))}–${h((a.fim || '').slice(0, 5))}</td>
      <td>${h(a.lote || '')}</td><td>${h(a.produto)}</td><td>${h(a.funcao)}</td><td>${h(a.cor || '')}</td><td>${h(a.tamanho || '')}</td>
      <td class="n forte">${num(a.realizado)}</td><td class="peq">${h(a.obs || '')}${marcaExcl(a)}</td>
      <td class="n">${num(a.tempo_apontado)}</td><td class="n">${a.meta ?? ''}</td><td class="n">${a.nova_meta != null ? num(a.nova_meta) : ''}</td>
      <td class="n">${a.eficiencia != null ? chip(num(a.eficiencia * 100, 1) + '%', a.eficiencia >= 1 ? 'ok' : a.eficiencia >= 0.8 ? 'alerta' : 'erro') : ''}</td>
      <td class="peq">${h(a.origem || '')}</td>
      ${acoes ? `<td><div class="acoes">${tem('supervisor') && !a.excluido ? `<button class="btn peq" data-ed="${a.id}">✏️</button><button class="btn peq perigo" data-ex="${a.id}">🗑</button>` : ''}</div></td>` : ''}</tr>`).join('')
      || `<tr><td colspan="${acoes ? 16 : 15}" class="vazio">Nenhum lançamento.</td></tr>`}</tbody></table></div>`;
}

async function lista(alvo, el) {
  // login do apontador lê a view só com as colunas apontadas (sem meta, tempo e eficiência)
  const dados = await ler(db.from(soApontador() ? 'v_apontamentos_lancados' : 'v_apontamentos_hora').select('*').gte('data', fData).lte('data', fAte)
    .order('data', { ascending: false }).order('hora', { ascending: false }).limit(3000));
  const excl = await ler(db.from('v_apontamentos_excluidos').select('*').gte('data', fData).lte('data', fAte).limit(1000));
  dados.push(...excl);
  dados.sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.inicio || b.hora || '').localeCompare(String(a.inicio || a.hora || '')));
  const filtrada = dados.filter(a => (!fOper || a.operador === fOper) && (!fProd || a.produto === fProd) && (!fCor || a.cor === fCor)
    && contem(a, ['produto', 'funcao', 'lote', 'cor', 'origem', 'obs'], busca));
  const tot = filtrada.filter(a => !a.excluido).reduce((s, a) => ({ r: s.r + a.realizado, m: s.m + Number(a.nova_meta || 0) }), { r: 0, m: 0 });
  const nEx = filtrada.filter(a => a.excluido).length;
  alvo.innerHTML = `
    <div class="filtros"><label class="campo">De<input type="date" id="fde" value="${fData}"></label><label class="campo">Até<input type="date" id="fate" value="${fAte}"></label>
      ${filtroSel('fop', 'Operador', distintos(dados, 'operador'), fOper)}${filtroSel('fpr', 'Produto', distintos(dados, 'produto'), fProd)}${filtroSel('fco', 'Cor', distintos(dados, 'cor'), fCor)}
      <label class="campo">Buscar<input id="fb" value="${h(busca)}" placeholder="Lote, processo, obs…"></label></div>
    <p class="muted peq">${num(filtrada.length - nEx)} lançamentos · realizado ${num(tot.r)}${soApontador() ? '' : ` · meta ${num(tot.m)}`}${nEx ? ` · ${nEx} excluído(s) (não entram na conta)` : ''}</p>
    ${soApontador() ? tabelaSimples(filtrada, true) : tabela(filtrada, true)}`;
  // recarrega só a lista (render(el) sem a rota voltava para a tela de apontamento);
  // a data só é aplicada quando estiver completa, para não atrapalhar a digitação
  const dataOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2020-01-01';
  let tmr;
  const aoDigitarData = (campo) => (e) => { clearTimeout(tmr); const v = e.target.value; if (!dataOk(v)) return;
    tmr = setTimeout(() => { if (campo === 'de') fData = v; else fAte = v; lista(alvo, el); }, 800); };
  alvo.querySelector('#fde').addEventListener('input', aoDigitarData('de'));
  alvo.querySelector('#fate').addEventListener('input', aoDigitarData('ate'));
  alvo.querySelector('#fop').onchange = (e) => { fOper = e.target.value; lista(alvo, el); };
  alvo.querySelector('#fpr').onchange = (e) => { fProd = e.target.value; lista(alvo, el); };
  alvo.querySelector('#fco').onchange = (e) => { fCor = e.target.value; lista(alvo, el); };
  alvo.querySelector('#fb').onchange = (e) => { busca = e.target.value; lista(alvo, el); };
  alvo.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => {
    const a = filtrada.find(x => x.id === b.dataset.ed);
    lancar(alvo, el, { id: a.id, data: a.data, hora: a.hora, operador: a.operador_id, produto: a.produto_id, funcao: a.processo_id, lote: a.lote,
      cor: a.cor_id, tamanho: a.tamanho_id, inicio: a.inicio, fim: a.fim, realizado: a.realizado, obs: a.obs });
  });
  alvo.querySelectorAll('[data-ex]').forEach(b => b.onclick = async () => {
    const motivo = await pedirTexto('Excluir lançamento', 'O lançamento sai da produção e da eficiência, mas continua no histórico com a data e o motivo da exclusão. Informe o motivo:');
    if (motivo && await chamar(db, 'excluir_apontamento_hora', { p_id: b.dataset.ex, p_motivo: motivo })) { toast('Excluído.', 'ok'); lista(alvo, el); }
  });
}

// ---------------- Indicador (aba INDICADOR da planilha) ----------------
async function indicador(alvo, el) {
  // mesma conta da planilha (gms._indicador): média das faixas com vazio = 0, sem as faixas de almoço do grupo
  const [{ data: linhas, error }, horarios] = await Promise.all([
    db.rpc('indicador_periodo', { p_ini: iDe, p_fim: iAte > hojeISO() ? hojeISO() : iAte }),
    ler(db.from('horarios').select('*').order('ordem')),
  ]);
  if (error) { alvo.innerHTML = `<div class="vazio">${h(msgErro(error))}</div>`; return; }
  const faixas = faixasVig(horarios, iDe, iAte > hojeISO() ? hojeISO() : iAte);
  const cor = (v) => v == null ? '' : v >= 1 ? 'ok' : v >= 0.8 ? 'alerta' : 'erro';
  const linhasTab = (linhas || []).filter(r => !fOper || r.operador === fOper);
  alvo.innerHTML = `
    <div class="filtros"><label class="campo">De<input type="date" id="ide" value="${iDe}"></label><label class="campo">Até<input type="date" id="iate" value="${iAte}"></label>
      <div class="acoes" style="align-self:end"><button class="btn peq" data-ic="0">Fechamento atual</button><button class="btn peq" data-ic="-1">Fechamento anterior</button></div>
      ${filtroSel('fop', 'Operador', distintos(linhas || [], 'operador'), fOper)}
      <div class="acoes" style="align-self:end"><button class="btn" id="impind" ${linhasTab.length ? '' : 'disabled'}>🖨 Imprimir indicador</button></div></div>
    <p class="muted peq">Eficiência de cada faixa = média dos lançamentos da faixa. Média do dia = média das faixas (faixa sem lançamento conta 0), sem as faixas de almoço do grupo do operador. Falta integral = 0%. Produção fora do expediente não entra.</p>
    <div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Cód.</th><th>Operador</th>${faixas.map(f => `<th class="n">${f}</th>`).join('')}<th class="n">Média</th></tr></thead>
    <tbody>${linhasTab.map(r => `<tr><td>${data(r.data)}</td><td>${h(r.codigo || '')}</td><td>${h(r.operador)}${r.falta ? ' ' + chip('falta', 'erro') : ''}</td>
      ${faixas.map(f => { const v = r.faixas ? r.faixas[f] : null; return `<td class="n">${v != null ? `<span class="chip ${cor(v)}">${num(v * 100, 0)}%</span>` : ''}</td>`; }).join('')}
      <td class="n forte">${r.media != null ? num(r.media * 100, 1) + '%' : ''}</td></tr>`).join('') || `<tr><td colspan="${faixas.length + 4}" class="vazio">Sem lançamentos no período.</td></tr>`}</tbody></table></div>`;
  alvo.querySelectorAll('[data-ic]').forEach(b => b.onclick = () => { [iDe, iAte] = cicloFechamento(Number(b.dataset.ic)); render(el); });
  let ti; const okI = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2020-01-01';
  alvo.querySelector('#ide').addEventListener('input', (e) => { clearTimeout(ti); if (okI(e.target.value)) ti = setTimeout(() => { iDe = e.target.value; render(el); }, 800); });
  alvo.querySelector('#iate').addEventListener('input', (e) => { clearTimeout(ti); if (okI(e.target.value)) ti = setTimeout(() => { iAte = e.target.value; render(el); }, 800); });
  alvo.querySelector('#fop').onchange = (e) => { fOper = e.target.value; render(el); };
  alvo.querySelector('#impind').onclick = () => {
    const nomeMes = `período de ${data(iDe)} a ${data(iAte)}`;
    previaImpressao(`<div class="rel-mensal rel-ind"><div class="rm-topo"><div><h1>Indicador de eficiência por faixa de hora</h1><div>${h(nomeMes)}${fOper ? ' · ' + h(fOper) : ''} · emitido em ${data(hojeISO())}</div></div><img src="img/logo-gms-pb.png"></div>
      <table><thead><tr><th>Data</th><th>Cód.</th><th>Operador</th>${faixas.map(f => `<th class="n">${f.replace(':00', 'h').replace(':', 'h')}</th>`).join('')}<th class="n">Média</th></tr></thead>
      <tbody>${linhasTab.map(r => `<tr><td>${data(r.data)}</td><td>${h(r.codigo || '')}</td><td>${h(r.operador)}${r.falta ? ' (falta)' : ''}</td>
        ${faixas.map(f => { const v = r.faixas ? r.faixas[f] : null; return `<td class="n">${v != null ? num(v * 100, 0) + '%' : ''}</td>`; }).join('')}
        <td class="n"><b>${r.media != null ? num(r.media * 100, 1) + '%' : ''}</b></td></tr>`).join('')}</tbody></table>
      <p class="rm-nota">Faixa = média das eficiências dos lançamentos da faixa. Média do dia = média das faixas (vazia conta 0), sem as faixas de almoço. Falta integral = 0%. Fora do expediente não entra.</p></div>`, `Indicador — ${nomeMes}`);
  };
}

// ---------------- Mensal por operador ----------------
// período de fechamento da GMS: do dia 26 de um mês ao dia 25 do seguinte
const isoD = (d) => d.toLocaleDateString('en-CA');
function cicloFechamento(desloc = 0) {
  const h0 = new Date(hojeISO() + 'T12:00:00');
  let ano = h0.getFullYear(), m = h0.getMonth() + (h0.getDate() > 25 ? 1 : 0) + desloc; // mês em que o ciclo termina
  return [isoD(new Date(ano, m - 1, 26, 12)), isoD(new Date(ano, m, 25, 12))];
}
let [mDe, mAte] = cicloFechamento(0);
async function mensal(alvo, el) {
  // RELATÓRIO MENSAL da planilha: média do dia = soma das faixas ÷ 9 (seg–qui; 9,5 até 15/12) ou ÷ 6 (sex); média do período = média desses dias
  const ini = mDe, ate = new Date((mAte > hojeISO() ? hojeISO() : mAte) + 'T12:00:00');
  const { data: linhas, error } = await db.rpc('indicador_periodo', { p_ini: ini, p_fim: ate.toLocaleDateString('en-CA') });
  if (error) { alvo.innerHTML = `<div class="vazio">${h(msgErro(error))}</div>`; return; }
  const ops = new Map();
  (linhas || []).forEach(l => {
    if (!ops.has(l.operador)) ops.set(l.operador, { operador: l.operador, codigo: l.codigo, dias: 0, faltas: 0, sem: [], com: [], real: 0 });
    const o = ops.get(l.operador); o.real += Number(l.realizado || 0);
    if (l.media_t == null) return; // sábado/domingo
    if (l.falta) o.faltas++; else o.dias++;
    o.com.push(Number(l.media_t)); if (!l.falta) o.sem.push(Number(l.media_t));
  });
  const med = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const lista = [...ops.values()].map(o => ({ ...o, mSem: med(o.sem), mCom: med(o.com) })).sort((a, b) => (b.mCom ?? -1) - (a.mCom ?? -1));
  const c = (v) => v == null ? '' : chip(num(v * 100, 1) + '%', v >= 1 ? 'ok' : v >= 0.8 ? 'alerta' : 'erro');
  alvo.innerHTML = `
    <div class="filtros"><label class="campo">De<input type="date" id="mde" value="${mDe}"></label><label class="campo">Até<input type="date" id="mate" value="${mAte}"></label>
      <div class="acoes" style="align-self:end"><button class="btn peq" data-ciclo="0">Fechamento atual</button><button class="btn peq" data-ciclo="-1">Fechamento anterior</button></div>
      <div class="acoes" style="align-self:end"><button class="btn" id="impmes" ${lista.length ? '' : 'disabled'}>🖨 Imprimir relatório mensal</button></div>
      <label class="campo">Lançamentos do operador<select id="opimp"><option value="">Escolha o operador…</option>${lista.slice().sort((a, b) => a.operador.localeCompare(b.operador, 'pt-BR')).map(o => `<option value="${h(o.operador)}">${h((o.codigo ? o.codigo + ' — ' : '') + o.operador)}</option>`).join('')}</select></label>
      <div class="acoes" style="align-self:end"><button class="btn" id="impop" disabled>🖨 Imprimir lançamentos</button></div></div>
    <p class="muted peq">Média do dia = soma das faixas ÷ 9 h (segunda a quinta; 9,5 h até 15/12) ou ÷ 6 h (sexta). <b>Falta integral conta 0%</b> na média do mês. Produção fora do expediente não entra.</p>
    <div class="tabela-wrap"><table><thead><tr><th>Cód.</th><th>Operador</th><th class="n">Dias trabalhados</th><th class="n">Faltas</th><th class="n">Média (falta = 0%)</th><th class="n">Média só dos dias trabalhados</th><th class="n">Qtd realizada</th></tr></thead>
    <tbody>${lista.map(o => `<tr><td>${h(o.codigo || '')}</td><td>${h(o.operador)}</td><td class="n">${o.dias}</td><td class="n">${o.faltas || ''}</td>
      <td class="n forte">${c(o.mCom)}</td><td class="n">${c(o.mSem)}</td><td class="n">${num(o.real)}</td></tr>`).join('')
      || '<tr><td colspan="7" class="vazio">Sem lançamentos no período.</td></tr>'}</tbody></table></div>`;
  alvo.querySelectorAll('[data-ciclo]').forEach(b => b.onclick = () => { [mDe, mAte] = cicloFechamento(Number(b.dataset.ciclo)); render(el); });
  let tmrM;
  const dataOkM = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2020-01-01';
  alvo.querySelector('#mde').addEventListener('input', (e) => { clearTimeout(tmrM); if (dataOkM(e.target.value)) tmrM = setTimeout(() => { mDe = e.target.value; render(el); }, 800); });
  alvo.querySelector('#mate').addEventListener('input', (e) => { clearTimeout(tmrM); if (dataOkM(e.target.value)) tmrM = setTimeout(() => { mAte = e.target.value; render(el); }, 800); });
  const selOp = alvo.querySelector('#opimp'), btOp = alvo.querySelector('#impop');
  selOp.onchange = () => { btOp.disabled = !selOp.value; };
  btOp.onclick = () => imprimirOperadorMes(selOp.value, ini, ate.toLocaleDateString('en-CA'), (linhas || []).filter(l => l.operador === selOp.value), lista.find(o => o.operador === selOp.value));
  alvo.querySelector('#impmes').onclick = () => {
    const nomeMes = `período de ${data(mDe)} a ${data(mAte)}`;
    const pc = (v) => v == null ? '—' : num(v * 100, 1) + '%';
    const geral = (k) => { const v = lista.map(o => o[k]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    previaImpressao(`<div class="rel-mensal"><div class="rm-topo"><div><h1>Relatório de fechamento da produção</h1><div>${h(nomeMes)} · ${lista.length} operador(es) · emitido em ${data(hojeISO())}</div></div><img src="img/logo-gms-pb.png"></div>
      <div class="rm-kpis"><div><span>Média do período (falta = 0%)</span><b>${pc(geral('mCom'))}</b></div><div><span>Média só dos dias trabalhados</span><b>${pc(geral('mSem'))}</b></div>
        <div><span>Faltas no período</span><b>${num(lista.reduce((a, o) => a + o.faltas, 0))}</b></div><div><span>Quantidade realizada</span><b>${num(lista.reduce((a, o) => a + o.real, 0))}</b></div></div>
      <table><thead><tr><th>Cód.</th><th>Operador</th><th class="n">Dias trabalhados</th><th class="n">Faltas</th><th class="n">Média (falta = 0%)</th><th class="n">Média dias trabalhados</th><th class="n">Qtd realizada</th></tr></thead>
      <tbody>${lista.map(o => `<tr><td>${h(o.codigo || '')}</td><td>${h(o.operador)}</td><td class="n">${o.dias}</td><td class="n">${o.faltas || ''}</td>
        <td class="n"><b>${pc(o.mCom)}</b></td><td class="n">${pc(o.mSem)}</td><td class="n">${num(o.real)}</td></tr>`).join('')}</tbody></table>
      <p class="rm-nota">Eficiência do dia = soma das faixas de hora ÷ 9 h (segunda a quinta; 9,5 h até 15/12) ou ÷ 6 h (sexta). Falta integral conta 0%. Produção fora do expediente não entra.</p></div>`, `Relatório mensal — ${nomeMes}`);
  };
}

function limitesMes(m) {
  const [a, b] = m.split('-').map(Number);
  const prox = b === 12 ? `${a + 1}-01` : `${a}-${String(b + 1).padStart(2, '0')}`;
  return [`${m}-01`, `${prox}-01`];
}

// ---------------- Auditoria (administrativo): eficiência fora do normal pode indicar tempo/meta errado ----------------
async function auditoria(alvo, el) {
  alvo.innerHTML = '<div class="vazio">Carregando…</div>';
  let dados = [];
  for (let de = 0; ; de += 1000) {
    const pg = await ler(db.from('v_apontamentos_hora').select('*').gte('data', fData).lte('data', fAte).order('data').order('id').range(de, de + 999));
    dados = dados.concat(pg); if (pg.length < 1000 || dados.length >= 20000) break;
  }
  const lim = (Number(limiteAud) || 130) / 100;
  const base = dados.filter(a => (!fOper || a.operador === fOper) && (!fProd || a.produto === fProd) && a.eficiencia != null && Number(a.nova_meta) > 0);
  const altos = base.filter(a => a.eficiencia >= lim).sort((x, y) => y.eficiencia - x.eficiencia);
  // por produto + processo: eficiência ponderada (realizado ÷ nova meta) — se a maioria passa muito de 100%, o tempo da ficha pode estar folgado
  const grupos = new Map();
  base.forEach(a => { const k = a.produto_id + '|' + a.processo_id; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(a); });
  const resumo = [...grupos.values()].map(ls => {
    const r = ls.reduce((s, a) => s + a.realizado, 0), m = ls.reduce((s, a) => s + Number(a.nova_meta), 0);
    const ops = new Set(ls.map(a => a.operador)), acima = ls.filter(a => a.eficiencia >= lim);
    return { produto: ls[0].produto, funcao: ls[0].funcao, meta: ls[0].meta, n: ls.length, ops: ops.size, acima: acima.length, opsAcima: new Set(acima.map(a => a.operador)).size,
      efic: m ? r / m : null, max: Math.max(...ls.map(a => a.eficiencia)) };
  }).filter(g => g.acima > 0).sort((x, y) => (y.acima / y.n) - (x.acima / x.n) || y.efic - x.efic);
  const pct = (v) => v == null ? '' : num(v * 100, 1) + '%';
  const cor = (v) => v >= lim ? 'erro' : v >= 1 ? 'ok' : 'alerta';
  alvo.innerHTML = `
    <div class="filtros"><label class="campo">De<input type="date" id="fde" value="${fData}"></label><label class="campo">Até<input type="date" id="fate" value="${fAte}"></label>
      ${filtroSel('fop', 'Operador', distintos(dados, 'operador'), fOper)}${filtroSel('fpr', 'Produto', distintos(dados, 'produto'), fProd)}
      <label class="campo">Eficiência a partir de (%)<input type="number" id="flim" min="100" step="5" value="${h(limiteAud)}" style="max-width:110px"></label></div>
    <p class="muted peq">Eficiência = realizado ÷ nova meta (meta por hora da ficha × minutos apontados ÷ 60). Eficiência muito alta costuma indicar <b>tempo/meta folgado na ficha</b>, horário de início/fim lançado errado ou quantidade digitada errada.</p>
    <div class="card" style="display:flex;gap:24px;flex-wrap:wrap;align-items:baseline">
      <div><span class="muted peq">Lançamentos no período</span><div class="forte" style="font-size:1.2rem">${num(base.length)}</div></div>
      <div><span class="muted peq">Acima de ${num(lim * 100)}%</span><div class="forte" style="font-size:1.2rem;color:#b91c1c">${num(altos.length)}</div></div>
      <div><span class="muted peq">Processos com alerta</span><div class="forte" style="font-size:1.2rem">${num(resumo.length)}</div></div></div>
    <h2 style="margin-top:14px">Processos para revisar o tempo <span class="muted peq">produto + processo com lançamentos acima do limite</span></h2>
    <div class="tabela-wrap"><table><thead><tr><th>Produto</th><th>Processo</th><th class="n">Meta/h</th><th class="n">Lançamentos</th><th class="n">Acima</th><th class="n">Operadores (acima)</th><th class="n">Efic. ponderada</th><th class="n">Maior</th><th>Leitura</th></tr></thead>
      <tbody>${resumo.map(g => `<tr><td>${h(g.produto)}</td><td>${h(g.funcao)}</td><td class="n">${g.meta ?? ''}</td><td class="n">${num(g.n)}</td>
        <td class="n forte">${num(g.acima)} <span class="muted peq">(${num(g.acima / g.n * 100, 0)}%)</span></td><td class="n">${num(g.ops)} (${num(g.opsAcima)})</td>
        <td class="n">${chip(pct(g.efic), cor(g.efic))}</td><td class="n">${pct(g.max)}</td>
        <td class="peq">${g.efic >= lim && g.opsAcima >= 2 ? '<b>Provável tempo folgado</b> (vários operadores acima)' : g.efic >= lim ? 'Tempo pode estar folgado' : g.opsAcima === 1 ? 'Casos isolados de um operador: conferir lançamento' : 'Casos isolados: conferir lançamento'}</td></tr>`).join('')
        || '<tr><td colspan="9" class="vazio">Nenhum processo acima do limite no período.</td></tr>'}</tbody></table></div>
    <h2 style="margin-top:14px">Lançamentos acima de ${num(lim * 100)}%</h2>
    ${tabela(altos.slice(0, 500), true)}
    ${altos.length > 500 ? `<p class="muted peq">Mostrando os 500 maiores de ${num(altos.length)}.</p>` : ''}`;
  const dataOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2020-01-01';
  let tmr;
  const aoDigitar = (campo) => (e) => { clearTimeout(tmr); const v = e.target.value; if (!dataOk(v)) return;
    tmr = setTimeout(() => { if (campo === 'de') fData = v; else fAte = v; auditoria(alvo, el); }, 800); };
  alvo.querySelector('#fde').addEventListener('input', aoDigitar('de'));
  alvo.querySelector('#fate').addEventListener('input', aoDigitar('ate'));
  alvo.querySelector('#fop').onchange = (e) => { fOper = e.target.value; auditoria(alvo, el); };
  alvo.querySelector('#fpr').onchange = (e) => { fProd = e.target.value; auditoria(alvo, el); };
  alvo.querySelector('#flim').onchange = (e) => { limiteAud = Math.max(100, Number(e.target.value) || 130); auditoria(alvo, el); };
  alvo.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => {
    const a = altos.find(x => x.id === b.dataset.ed);
    lancar(alvo, el, { id: a.id, data: a.data, hora: a.hora, operador: a.operador_id, produto: a.produto_id, funcao: a.processo_id, lote: a.lote,
      cor: a.cor_id, tamanho: a.tamanho_id, inicio: a.inicio, fim: a.fim, realizado: a.realizado, obs: a.obs });
  });
  alvo.querySelectorAll('[data-ex]').forEach(b => b.onclick = async () => {
    const motivo = await pedirTexto('Excluir lançamento', 'O lançamento sai da produção e da eficiência, mas continua no histórico com a data e o motivo da exclusão. Informe o motivo:');
    if (motivo && await chamar(db, 'excluir_apontamento_hora', { p_id: b.dataset.ex, p_motivo: motivo })) { toast('Excluído.', 'ok'); auditoria(alvo, el); }
  });
}

// ---------------- Edição: busca dia + operador e edita linha a linha ----------------
let edDia = '', edOper = '';
async function edicaoDia(alvo, el) {
  if (!edDia) edDia = hojeISO();
  const apont = soApontador(), sup = tem('supervisor');
  const cad = await cadastros(db);
  const ops = cad.operadores.filter(o => o.ativo !== false || String(o.id) === String(edOper));
  alvo.innerHTML = `<div class="card"><div class="grade g3">
      <label class="campo">Data<input type="date" id="ed-dia" value="${h(edDia)}" max="${hojeISO()}"></label>
      <label class="campo">Operador<select id="ed-op"><option value="">Selecione…</option>${ops.map(o => `<option value="${o.id}" ${String(o.id) === String(edOper) ? 'selected' : ''}>${h(o.nome)}</option>`).join('')}</select></label>
      <div class="campo"><span>&nbsp;</span><button class="btn pri" id="ed-add" ${edOper ? '' : 'disabled'}>+ Adicionar linha</button></div>
    </div></div><div id="ed-lista"></div>`;
  // inclui um lançamento esquecido neste dia, para este operador
  alvo.querySelector('#ed-add').onclick = () => { if (!edOper) return toast('Escolha o operador.', 'erro');
    lancar(alvo, el, { data: edDia, operador: edOper, _voltar: () => edicaoDia(alvo, el) }); };
  const carregar = async () => {
    const box = alvo.querySelector('#ed-lista');
    if (!edOper) { box.innerHTML = '<div class="vazio">Escolha a data e o operador.</div>'; return; }
    box.innerHTML = '<div class="vazio">Carregando…</div>';
    const ls = await ler(db.from('v_apontamentos_lancados').select('*').eq('data', edDia).eq('operador_id', +edOper).order('inicio').order('hora'));
    const ex = await ler(db.from('v_apontamentos_excluidos').select('*').eq('data', edDia).eq('operador_id', +edOper));
    ls.push(...ex); ls.sort((a, b) => String(a.inicio || '').localeCompare(String(b.inicio || '')));
    const podeEditar = (a) => sup || !a.importado;
    const vivos = ls.filter(a => !a.excluido);
    box.innerHTML = `<p class="muted peq">${num(vivos.length)} lançamento(s) · ${num(vivos.reduce((s, a) => s + a.realizado, 0))} peças${ls.length > vivos.length ? ` · ${ls.length - vivos.length} excluído(s)` : ''}</p>
      <div class="tabela-wrap"><table><thead><tr><th>Início–fim</th><th>Lote</th><th>Produto</th><th>Processo</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th>Observação</th><th></th></tr></thead>
      <tbody>${ls.map(a => `<tr${clsExcl(a)}><td>${h((a.inicio || '').slice(0, 5))}–${h((a.fim || '').slice(0, 5))}</td><td>${h(a.lote || '')}</td><td>${h(a.produto)}</td><td>${h(a.funcao || '')}</td>
        <td>${h(a.cor || '')}</td><td>${h(a.tamanho || '')}</td><td class="n forte">${num(a.realizado)}</td><td class="peq">${h(a.obs || '')}${marcaExcl(a)}</td>
        <td>${a.excluido ? '' : podeEditar(a) ? `<div class="acoes"><button class="btn peq" data-ed="${a.id}">✏️ Editar</button><button class="btn peq perigo" data-exc="${a.id}">🗑 Excluir</button></div>` : '<span class="muted peq" title="Importado do AppSheet: só a supervisão altera">AppSheet</span>'}</td></tr>`).join('')
        || '<tr><td colspan="9" class="vazio">Nenhum lançamento deste operador neste dia.</td></tr>'}</tbody></table></div>`;
    box.querySelectorAll('[data-exc]').forEach(b => b.onclick = async () => {
      const a = ls.find(x => x.id === b.dataset.exc);
      const motivo = await pedirTexto(`Excluir lançamento — ${(a.inicio || '').slice(0, 5)} ${a.produto} (${a.realizado} peças)`,
        'O lançamento sai da produção e da eficiência, mas continua aparecendo no histórico com a data e o motivo da exclusão. Informe o motivo:', { botao: 'Excluir' });
      if (motivo && await chamar(db, 'excluir_apontamento_hora', { p_id: a.id, p_motivo: motivo })) { toast('Lançamento excluído.', 'ok'); carregar(); }
    });
    box.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => {
      const a = ls.find(x => x.id === b.dataset.ed);
      lancar(alvo, el, { id: a.id, data: a.data, hora: a.hora, operador: a.operador_id, produto: a.produto_id, funcao: a.processo_id, lote: a.lote,
        cor: a.cor_id, tamanho: a.tamanho_id, inicio: a.inicio, fim: a.fim, realizado: a.realizado, obs: a.obs, _voltar: () => edicaoDia(alvo, el) });
    });
  };
  let tmr;
  alvo.querySelector('#ed-dia').addEventListener('input', (e) => { clearTimeout(tmr); const v = e.target.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '2020-01-01') return; tmr = setTimeout(() => { edDia = v; carregar(); }, 700); });
  alvo.querySelector('#ed-op').onchange = (e) => { edOper = e.target.value; alvo.querySelector('#ed-add').disabled = !edOper; carregar(); };
  carregar();
}

// Relatório mensal de um operador: todos os lançamentos do mês, dia a dia, com a média de cada dia
async function imprimirOperadorMes(nome, ini, fim, dias, resumo) {
  const opId = dias[0]?.operador_id;
  if (!opId) return toast('Operador sem lançamentos no período.', 'erro');
  const ls = await ler(db.from('v_apontamentos_hora').select('*').eq('operador_id', opId).gte('data', ini).lte('data', fim).order('data').order('inicio').limit(3000));
  const nomeMes = `período de ${data(mDe)} a ${data(mAte)}`;
  const pc = (v) => v == null ? '—' : num(v * 100, 1) + '%';
  const fora = (a) => { const dw = new Date(a.data + 'T12:00:00').getDay(), i = (a.inicio || '').slice(0, 5); return dw === 0 || dw === 6 || (i && (dw === 5 ? i >= '13:00' : i >= (a.data >= '2026-12-16' ? '17:04' : '17:30'))); };
  const porDia = new Map(); ls.forEach(a => { if (!porDia.has(a.data)) porDia.set(a.data, []); porDia.get(a.data).push(a); });
  const info = new Map(dias.map(d => [d.data, d]));
  const todasDatas = [...new Set([...porDia.keys(), ...dias.map(d => d.data)])].sort();
  previaImpressao(`<div class="rel-mensal"><div class="rm-topo"><div><h1>Lançamentos do período — ${h(nome)}${resumo?.codigo ? ` (cód. ${h(resumo.codigo)})` : ''}</h1><div>${h(nomeMes)} · emitido em ${data(hojeISO())}</div></div><img src="img/logo-gms-pb.png"></div>
    <div class="rm-kpis"><div><span>Média do período (falta = 0%)</span><b>${pc(resumo?.mCom)}</b></div><div><span>Média dos dias trabalhados</span><b>${pc(resumo?.mSem)}</b></div>
      <div><span>Dias trabalhados / faltas</span><b>${resumo?.dias ?? 0} / ${resumo?.faltas ?? 0}</b></div><div><span>Quantidade realizada</span><b>${num(ls.filter(a => !fora(a)).reduce((s, a) => s + a.realizado, 0))}</b></div></div>
    ${todasDatas.map(d => { const as = porDia.get(d) || [], i = info.get(d) || {};
      return `<h3 class="rm-dia">${new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })}
        <span>${i.falta ? 'FALTA INTEGRAL' : `média do dia ${pc(i.media)} · mensal ${pc(i.media_t)}`}</span></h3>
      ${as.length ? `<table><thead><tr><th>Início–fim</th><th>Lote</th><th>Produto</th><th>Processo</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th class="n">Min</th><th class="n">Meta</th><th class="n">Efic.</th><th>Obs.</th></tr></thead>
      <tbody>${as.map(a => `<tr${fora(a) ? ' class="rm-fora"' : ''}><td>${h((a.inicio || '').slice(0, 5))}–${h((a.fim || '').slice(0, 5))}${fora(a) ? ' *' : ''}</td><td>${h(a.lote || '')}</td><td>${h(a.produto)}</td><td>${h(a.funcao || '')}</td>
        <td>${h(a.cor || '')}</td><td>${h(a.tamanho || '')}</td><td class="n"><b>${num(a.realizado)}</b></td><td class="n">${num(a.tempo_apontado)}</td><td class="n">${a.nova_meta != null ? num(a.nova_meta) : ''}</td>
        <td class="n">${a.eficiencia != null ? pc(a.eficiencia) : ''}</td><td>${h(a.obs || '')}</td></tr>`).join('')}</tbody></table>` : ''}`; }).join('')}
    <p class="rm-nota">* Fora do expediente (depois das 17h04 de seg a qui (17h30 até 15/12), depois das 13h na sexta, fim de semana): aparece na lista, mas não entra na eficiência nem na quantidade realizada. Falta integral conta 0% na média do mês.</p></div>`,
    `Lançamentos — ${nome}`);
}

// ---------------- Relatório de % por operador (período livre, gráfico de barras, imprimível) ----------------
let [rDe, rAte] = cicloFechamento(0);
let rBase = 'com';   // com = falta conta 0% · sem = só dias trabalhados
async function relatorioPct(alvo, el) {
  alvo.innerHTML = '<div class="vazio">Carregando…</div>';
  const ateReal = rAte > hojeISO() ? hojeISO() : rAte;
  const { data: linhas, error } = await db.rpc('indicador_periodo', { p_ini: rDe, p_fim: ateReal });
  if (error) { alvo.innerHTML = `<div class="vazio">${h(msgErro(error))}</div>`; return; }
  const ops = new Map();
  (linhas || []).forEach(l => {
    if (!ops.has(l.operador_id)) ops.set(l.operador_id, { operador: l.operador, codigo: l.codigo, dias: 0, faltas: 0, com: [], sem: [] });
    const o = ops.get(l.operador_id); if (l.media_t == null) return;
    if (l.falta) o.faltas++; else o.dias++;
    o.com.push(Number(l.media_t)); if (!l.falta) o.sem.push(Number(l.media_t));
  });
  const med = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const ls = [...ops.values()].map(o => ({ ...o, v: med(rBase === 'com' ? o.com : o.sem) })).filter(o => o.v != null).sort((a, b) => b.v - a.v);
  const geral = med(ls.map(o => o.v));
  const max = Math.max(1.2, ...ls.map(o => o.v));
  const cor = (v) => v >= 1 ? '#16a34a' : v >= 0.8 ? '#f59e0b' : '#dc2626';
  const grafico = (imp) => `<div class="rp-barras${imp ? ' imp' : ''}">${ls.map(o => `<div class="rp-lin"><span class="rp-nome"><b>${h(o.codigo || '')}</b> ${h(o.operador)}</span>
      <div class="rp-trilho"><i style="width:${Math.min(100, o.v / max * 100)}%;background:${cor(o.v)}"></i><span class="rp-100" style="left:${100 / max}%"></span></div>
      <span class="rp-val"><b>${num(o.v * 100, 1)}%</b><small>${o.dias} dia(s)${o.faltas ? ` · ${o.faltas} falta(s)` : ''}</small></span></div>`).join('')}</div>`;
  const periodo = `${data(rDe)} a ${data(rAte)}`;
  alvo.innerHTML = `
    <div class="filtros"><label class="campo">De<input type="date" id="rde" value="${rDe}"></label><label class="campo">Até<input type="date" id="rate" value="${rAte}"></label>
      <div class="acoes" style="align-self:end"><button class="btn peq" data-rc="0">Fechamento atual</button><button class="btn peq" data-rc="-1">Fechamento anterior</button></div>
      <label class="campo">Cálculo<select id="rbase"><option value="com" ${rBase === 'com' ? 'selected' : ''}>Falta conta 0%</option><option value="sem" ${rBase === 'sem' ? 'selected' : ''}>Só dias trabalhados</option></select></label>
      <div class="acoes" style="align-self:end"><button class="btn" id="rimp" ${ls.length ? '' : 'disabled'}>🖨 Imprimir</button></div></div>
    <div class="card"><h2>Eficiência por operador <span class="muted peq">${periodo} · média geral ${geral == null ? '—' : num(geral * 100, 1) + '%'} · risco escuro = 100%</span></h2>
      ${ls.length ? grafico(false) : '<div class="vazio">Sem apontamentos no período.</div>'}</div>`;
  alvo.querySelectorAll('[data-rc]').forEach(b => b.onclick = () => { [rDe, rAte] = cicloFechamento(Number(b.dataset.rc)); relatorioPct(alvo, el); });
  alvo.querySelector('#rbase').onchange = (e) => { rBase = e.target.value; relatorioPct(alvo, el); };
  let t;
  const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2020-01-01';
  alvo.querySelector('#rde').addEventListener('input', (e) => { clearTimeout(t); if (ok(e.target.value)) t = setTimeout(() => { rDe = e.target.value; relatorioPct(alvo, el); }, 800); });
  alvo.querySelector('#rate').addEventListener('input', (e) => { clearTimeout(t); if (ok(e.target.value)) t = setTimeout(() => { rAte = e.target.value; relatorioPct(alvo, el); }, 800); });
  alvo.querySelector('#rimp').onclick = () => previaImpressao(`<div class="rel-mensal"><div class="rm-topo"><div><h1>Relatório de eficiência por operador</h1>
      <div>${periodo} · ${rBase === 'com' ? 'falta conta 0%' : 'só dias trabalhados'} · média geral ${geral == null ? '—' : num(geral * 100, 1) + '%'} · emitido em ${data(hojeISO())}</div></div><img src="img/logo-gms-pb.png"></div>
    ${grafico(true)}<p class="rm-nota">Eficiência do dia = soma das faixas de hora ÷ 9 h (seg–qui; 9,5 h até 15/12) ou ÷ 6 h (sex). Fora do expediente não entra. Risco = 100%.</p></div>`, 'Relatório de eficiência');
}

// período do Indicador (precisa ficar depois de cicloFechamento/isoD)
let [iDe, iAte] = cicloFechamento(0);

// faixas de hora vigentes num período (a partir de 16/12/2026 são horas inteiras)
const faixasVig = (hs, ini, fim = ini) => hs.filter(x => (!x.desde || (fim || '9999') >= x.desde) && (!x.ate || (ini || '0000') <= x.ate)).map(x => x.hora.slice(0, 5));
