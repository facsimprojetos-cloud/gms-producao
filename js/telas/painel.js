import { db, tem } from '../app.js';
import { h, num, moeda, data, chip, ler, chamar, hojeISO, toast } from '../util.js';

// Painel de gestão: Agora · Corte · Facção · Entregas · Produção interna (+ link do painel da TV)
let aba = 'agora';
let de = hojeISO().slice(0, 8) + '01', ate = hojeISO();

const pct = (v, d = 1) => v == null ? '—' : num(v * 100, d) + '%';
const kpi = (rot, val, tipo = '', sub = '') => `<div class="kpi ${tipo}"><div class="rot">${h(rot)}</div><div class="val">${val}</div>${sub ? `<div class="peq muted">${sub}</div>` : ''}</div>`;
const dm = (d) => { const [, m, dd] = String(d).slice(0, 10).split('-'); return `${dd}/${m}`; };

// barras verticais por dia (com o número em cima)
function barrasDia(lista, chave = 'q', extra = null) {
  if (!lista.length) return '<div class="vazio">Sem dados no período.</div>';
  const max = Math.max(...lista.map(x => Number(x[chave]) || 0), 1);
  return `<div class="pg-colunas">${lista.map(x => { const v = Number(x[chave]) || 0, e = extra ? Number(x[extra]) || 0 : 0;
    return `<div class="pg-col" title="${dm(x.d)}: ${num(v)}${extra ? ` · travete ${num(e)}` : ''}"><div class="pg-area">
      <div class="pg-bar" style="height:${v / max * 100}%"><span class="pg-num">${num(v)}</span>${extra && e ? `<i style="height:${e / v * 100}%"></i>` : ''}</div></div><span class="pg-rot">${dm(x.d)}</span></div>`; }).join('')}</div>`;
}
// barras horizontais (ranking)
function ranking(lista, rot, val, limite = 15, extra = null, extraRot = '') {
  if (!lista.length) return '<div class="vazio">Sem dados.</div>';
  const ls = lista.slice(0, limite), max = Math.max(...ls.map(x => Number(x[val]) || 0), 1);
  return `<div class="pg-rank">${ls.map(x => { const v = Number(x[val]) || 0, e = extra ? Number(x[extra]) || 0 : 0;
    return `<div class="pg-lin"><span class="pg-nome" title="${h(x[rot])}">${h(x[rot])}</span>
      <div class="pg-trilho"><div class="pg-fill" style="width:${v / max * 100}%">${e ? `<i style="width:${e / v * 100}%"></i>` : ''}</div></div>
      <b>${num(v)}</b>${extra ? `<span class="peq muted pg-ext">${e ? `${num(e)} ${extraRot}` : ''}</span>` : ''}</div>`; }).join('')}
    ${lista.length > limite ? `<p class="muted peq">+ ${lista.length - limite} outros</p>` : ''}</div>`;
}

export async function render(el) {
  el.innerHTML = `
    <div class="cab"><div><h1>Painel</h1><p>Indicadores da produção. Os números de período usam as datas escolhidas abaixo.</p></div>
      ${tem('supervisor') ? '<div class="acoes"><button class="btn" id="tv">📺 Painel da TV</button></div>' : ''}</div>
    <div class="abas">
      ${[['agora', 'Agora'], ['corte', 'Corte'], ['faccao', 'Facção'], ['entregue', 'Entregas'], ['interna', 'Produção interna']]
        .map(([k, n]) => `<button data-a="${k}" class="${aba === k ? 'ativo' : ''}">${n}</button>`).join('')}
    </div>
    ${aba !== 'agora' && aba !== 'faccao' ? `<div class="filtros"><label class="campo">De<input type="date" id="pde" value="${de}"></label><label class="campo">Até<input type="date" id="pate" value="${ate}"></label>
      <div class="acoes" style="align-self:end">${[['Este mês', 'mes'], ['Mês passado', 'ant'], ['30 dias', '30'], ['90 dias', '90']].map(([n, k]) => `<button class="btn peq" data-per="${k}">${n}</button>`).join('')}</div></div>` : ''}
    <div id="pg"><div class="vazio">Carregando…</div></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; render(el); });
  const iso = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  el.querySelectorAll('[data-per]').forEach(b => b.onclick = () => {
    const hoje = new Date(); const k = b.dataset.per;
    if (k === 'mes') { de = hojeISO().slice(0, 8) + '01'; ate = hojeISO(); }
    else if (k === 'ant') { const i = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1), f = new Date(hoje.getFullYear(), hoje.getMonth(), 0); de = iso(i); ate = iso(f); }
    else { const i = new Date(); i.setDate(i.getDate() - Number(k) + 1); de = iso(i); ate = hojeISO(); }
    render(el);
  });
  const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2020-01-01';
  let tmr;
  el.querySelector('#pde')?.addEventListener('input', (e) => { clearTimeout(tmr); if (ok(e.target.value)) tmr = setTimeout(() => { de = e.target.value; carregar(el); }, 800); });
  el.querySelector('#pate')?.addEventListener('input', (e) => { clearTimeout(tmr); if (ok(e.target.value)) tmr = setTimeout(() => { ate = e.target.value; carregar(el); }, 800); });
  el.querySelector('#tv')?.addEventListener('click', () => linkTv());
  carregar(el);
}

async function carregar(el) {
  const alvo = el.querySelector('#pg');
  alvo.innerHTML = '<div class="vazio">Carregando…</div>';
  if (aba === 'agora') return agora(alvo);
  const { data: r, error } = await db.rpc('painel_gestao', { p_ini: de, p_fim: ate });
  if (error) { alvo.innerHTML = `<div class="vazio">${h(error.message)}</div>`; return; }

  if (aba === 'corte') {
    const c = r.corte;
    alvo.innerHTML = `<div class="grade g4">${kpi('Peças cortadas', num(c.total))}${kpi('Média por dia de corte', num(c.dias ? Math.round(c.total / c.dias) : 0), '', `${c.dias} dia(s) com corte`)}
        ${kpi('Lotes cortados', num(c.lotes))}${kpi('Peças por lote', num(c.lotes ? Math.round(c.total / c.lotes) : 0))}</div>
      <div class="card" style="margin-top:14px"><h2>Peças cortadas por dia</h2>${barrasDia(c.por_dia)}</div>
      <div class="card" style="margin-top:14px"><h2>Peças cortadas por modelo</h2>${ranking(c.por_modelo, 'm', 'q', 20)}</div>`;
  }
  if (aba === 'faccao') {
    const f = r.faccao;
    alvo.innerHTML = `<div class="grade g4">${kpi('Peças em aberto nas facções', num(f.aberto))}${kpi('Atrasadas', num(f.atrasado), f.atrasado ? 'erro' : 'ok', pct(f.aberto ? f.atrasado / f.aberto : 0) + ' do total')}
        ${kpi('No prazo', num(f.no_prazo), 'ok')}${kpi('Lotes na rua', num(f.lotes), '', `${f.faccoes} facção(ões)`)}</div>
      <p class="muted peq" style="margin-top:8px">Situação de agora (não depende do período). Vermelho na barra = parte atrasada.</p>
      <div class="grade g2" style="margin-top:8px">
        <div class="card"><h2>Em aberto por modelo</h2>${ranking(f.por_modelo, 'm', 'q', 20, 'at', 'atras.')}</div>
        <div class="card"><h2>Em aberto por facção</h2>${ranking(f.por_faccao, 'f', 'q', 20, 'at', 'atras.')}</div></div>`;
  }
  if (aba === 'entregue') {
    const e = r.entregue;
    alvo.innerHTML = `<div class="grade g4">${kpi('Peças entregues', num(e.total), '', `${e.lotes} lote(s)`)}${kpi('Entregues no prazo', pct(e.no_prazo_pct), e.no_prazo_pct >= .9 ? 'ok' : e.no_prazo_pct >= .7 ? 'alerta' : 'erro', 'das variações devolvidas')}
        ${kpi('Lead time real', e.lead_real == null ? '—' : num(e.lead_real, 1) + ' dias', '', `previsto ${e.lead_previsto == null ? '—' : num(e.lead_previsto, 1) + ' dias'}`)}
        ${kpi('Defeito / conserto', `${num(e.defeito)} / ${num(e.conserto)}`, e.defeito ? 'alerta' : '', pct(e.total ? e.defeito / (e.total + e.defeito) : 0) + ' de defeito')}</div>
      <div class="card" style="margin-top:14px"><h2>Peças entregues por dia</h2>${barrasDia(e.por_dia)}</div>
      <div class="card" style="margin-top:14px"><h2>Por facção</h2><div class="tabela-wrap"><table><thead><tr><th>Facção</th><th class="n">Entregue</th><th class="n">Lead time (dias)</th><th class="n">No prazo</th><th class="n">Defeito</th></tr></thead>
        <tbody>${e.por_faccao.map(x => `<tr><td>${h(x.f)}</td><td class="n forte">${num(x.q)}</td><td class="n">${x.lead == null ? '' : num(x.lead, 1)}</td>
          <td class="n">${x.pct == null ? '' : chip(pct(x.pct, 0), x.pct >= .9 ? 'ok' : x.pct >= .7 ? 'alerta' : 'erro')}</td><td class="n">${x.def ? num(x.def) : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="vazio">Sem entregas.</td></tr>'}</tbody></table></div></div>`;
  }
  if (aba === 'interna') {
    const p = r.interna;
    alvo.innerHTML = `<div class="grade g4">${kpi('Produção finalizada', num(p.total), '', 'peças que saíram da travete')}${kpi('Conjuntos', num(p.conjuntos), '', 'contados pelo menor lançado entre as partes')}
        ${kpi('Média por dia', num(p.dias ? Math.round(p.total / p.dias) : 0), '', `${p.dias} dia(s)`)}${kpi('Eficiência média', pct(p.eficiencia), p.eficiencia >= 1 ? 'ok' : p.eficiencia >= .8 ? 'alerta' : 'erro', 'mesma conta do relatório mensal')}</div>
      <p class="muted peq" style="margin-top:8px">Mesma conta do Relatório de produção do dia: só conta o que saiu da travete; nos conjuntos vale o menor número entre as partes (ex.: 20 sutiãs e 50 calcinhas = 20 conjuntos).</p>
      <div class="card" style="margin-top:8px"><h2>Produção finalizada por dia</h2>${barrasDia(p.por_dia)}</div>
      <div class="card" style="margin-top:14px"><h2>Produção finalizada por modelo</h2>${ranking(p.por_modelo, 'm', 'q', 20)}</div>`;
  }

}

async function agora(alvo) {
  const [p, atrasados] = await Promise.all([
    chamar(db, 'painel', {}),
    ler(db.from('v_envios').select('faccao,lote,produto,cor,tamanho,saldo,previsao,dias_atraso').eq('atraso', 'Atrasado').eq('interna', false).order('previsao').limit(15)),
  ]);
  if (!p) return;
  const et = p.etapas || {};
  const k = (rot, val, link, tipo = '') => `<a class="kpi ${tipo}" href="${link}"><div class="rot">${h(rot)}</div><div class="val">${val}</div></a>`;
  alvo.innerHTML = `<div class="grade g4">
      ${k('Cortes programados', num(p.cortes_programados), '#/corte')}
      ${k('Peças aguardando distribuição', num(p.pecas_aguardando_distribuicao), '#/lotes', p.pecas_aguardando_distribuicao ? 'alerta' : '')}
      ${k('Peças em facção', num(p.pecas_em_faccao), '#/faccao')}
      ${k('Envios atrasados', num(p.envios_atrasados), '#/faccao', p.envios_atrasados ? 'erro' : 'ok')}
      ${k('Em conserto', num(p.em_conserto), '#/consertos', p.em_conserto ? 'alerta' : '')}
      ${k('Na finalização', num(et['FINALIZAÇÃO'] || 0), '#/producao')}
      ${k('Na revisão e embalagem', num(et['REVISÃO'] || 0), '#/producao')}
      ${tem('financeiro') ? k('A pagar às facções', moeda(p.a_pagar), '#/fechamento') : ''}
    </div>
    <div class="card" style="margin-top:16px"><h2>Envios mais atrasados</h2>
      <div class="tabela-wrap"><table><thead><tr><th>Facção</th><th>Sublote</th><th>Produto</th><th class="n">Saldo</th><th>Previsão</th></tr></thead>
      <tbody>${atrasados.map(e => `<tr><td>${h(e.faccao)}</td><td>${h(e.lote)}</td><td>${h(e.produto)} ${h(e.cor)} ${h(e.tamanho)}</td>
        <td class="n">${num(e.saldo)}</td><td>${data(e.previsao)} ${chip(e.dias_atraso + 'd', 'erro')}</td></tr>`).join('') || '<tr><td colspan="5" class="vazio">Nenhum envio atrasado.</td></tr>'}</tbody></table></div></div>`;
}

async function linkTv() {
  const chave = await chamar(db, 'painel_tv_chave', { p_nova: false });
  if (!chave) return;
  const link = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}tv.html?k=${chave}`;
  const { modal } = await import('../util.js');
  modal({ titulo: 'Painel da TV — PAINEL PRODUÇÃO GMS', corpo: `<p>Abra este link no navegador da TV (tela cheia: F11). Ele não pede login e mostra só o <b>código</b> dos operadores, nunca o nome.</p>
    <p><input class="inp" readonly value="${h(link)}" style="width:100%" onclick="this.select()"></p>
    <p class="peq muted">Alterna entre HOJE e MÊS a cada 30 segundos e atualiza sozinho a cada minuto. Para fixar uma tela, acrescente <code>&vista=dia</code> ou <code>&vista=mes</code> no fim do link.<br>
    Se o link vazar, gere um novo: o antigo para de funcionar na hora.</p>`,
    botoes: [{ texto: 'Fechar' }, { texto: 'Abrir', acao: () => { window.open(link, '_blank'); return false; } },
      { texto: 'Copiar link', classe: 'pri', acao: () => { navigator.clipboard?.writeText(link); toast('Link copiado.', 'ok'); return false; } },
      { texto: 'Gerar link novo', acao: async () => { if (await chamar(db, 'painel_tv_chave', { p_nova: true })) { toast('Link novo gerado. Atualize o link na TV.', 'ok'); setTimeout(linkTv, 300); } } }] });
}
