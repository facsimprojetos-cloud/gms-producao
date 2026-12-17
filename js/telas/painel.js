import { db, tem } from '../app.js';
import { h, num, moeda, data, chip, ler, chamar, hojeISO, toast, modal } from '../util.js';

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
      <div class="card" style="margin-top:14px"><h2>Produção finalizada por modelo</h2>${ranking(p.por_modelo, 'm', 'q', 20)}</div>
      ${tem('supervisor') ? foraExpediente(r.fora) : ''}
      <div class="card" style="margin-top:14px" id="ef-hoje"><h2>Eficiência de hoje por operador</h2><div class="vazio">Carregando…</div></div>
      <div class="card" style="margin-top:14px" id="ef-per"><h2>Eficiência no período por operador</h2><div class="vazio">Carregando…</div></div>`;
    eficienciaOperadores(alvo);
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

// ---------------- Eficiência por operador (mesma tela da TV, com nome) — clique abre os lançamentos ----------------
const corEf = (v) => v == null ? '' : v >= 1 ? 'ok' : v >= .8 ? 'alerta' : 'erro';
async function eficienciaOperadores(alvo) {
  const hoje = hojeISO();
  const [{ data: dia }, { data: per }, horarios] = await Promise.all([
    db.rpc('indicador_periodo', { p_ini: hoje, p_fim: hoje }),
    db.rpc('indicador_periodo', { p_ini: de, p_fim: ate }),
    ler(db.from('horarios').select('hora, desde, ate').order('ordem')),
  ]);
  const fx = faixasVig(horarios, hoje);
  const rot = (o) => `<b>${h(o.codigo || '—')}</b> <span class="muted">${h(o.operador)}</span>`;
  // HOJE: grade por faixa de hora
  const ds = (dia || []).slice().sort((a, b) => (b.media ?? -1) - (a.media ?? -1));
  alvo.querySelector('#ef-hoje').innerHTML = `<h2>Eficiência de hoje por operador <span class="muted peq">${data(hoje)} · clique no operador para ver os lançamentos</span></h2>
    ${ds.length ? `<div class="tabela-wrap"><table class="ef-grade"><thead><tr><th>Operador</th>${fx.map(f => `<th class="n">${f.replace(':00', 'h').replace(':', 'h')}</th>`).join('')}<th class="n">Média</th></tr></thead>
    <tbody>${ds.map(o => `<tr class="clic" data-op="${o.operador_id}" data-de="${hoje}" data-ate="${hoje}" data-nome="${h(o.operador)}"><td>${rot(o)}${o.falta ? ' ' + chip('falta', 'erro') : ''}</td>
      ${fx.map(f => { const v = o.faixas ? o.faixas[f] : null; return `<td class="n">${v == null ? '<span class="muted">–</span>' : `<span class="chip ${corEf(v)}">${num(v * 100, 0)}%</span>`}</td>`; }).join('')}
      <td class="n">${chip(pct(o.media), corEf(o.media))}</td></tr>`).join('')}</tbody></table></div>` : '<div class="vazio">Ainda não há apontamentos hoje.</div>'}`;
  // PERÍODO: ranking como na TV (média sem falta = soma das faixas ÷ 9 h seg–qui (9,5 h até 15/12) / 6 h sex)
  const ops = new Map();
  (per || []).forEach(l => {
    if (!ops.has(l.operador_id)) ops.set(l.operador_id, { id: l.operador_id, operador: l.operador, codigo: l.codigo, dias: 0, faltas: 0, vals: [], real: 0 });
    const o = ops.get(l.operador_id); o.real += Number(l.realizado || 0);
    if (l.media_t == null) return; // fim de semana
    if (l.falta) o.faltas++; else o.dias++;
    o.vals.push(Number(l.media_t)); // falta integral entra como 0%
  });
  const ls = [...ops.values()].map(o => ({ ...o, media: o.vals.length ? o.vals.reduce((a, b) => a + b, 0) / o.vals.length : null }))
    .filter(o => o.media != null || o.faltas).sort((a, b) => (b.media ?? -1) - (a.media ?? -1));
  const max = Math.max(1.2, ...ls.map(o => o.media || 0));
  alvo.querySelector('#ef-per').innerHTML = `<h2>Eficiência no período por operador <span class="muted peq">${data(de)} a ${data(ate)} · clique para ver os lançamentos</span></h2>
    ${ls.length ? `<div class="pg-rank">${ls.map(o => `<div class="pg-lin ef-lin clic" data-op="${o.id}" data-de="${de}" data-ate="${ate}" data-nome="${h(o.operador)}">
        <span class="pg-nome">${rot(o)}</span>
        <div class="pg-trilho" style="position:relative"><div class="pg-fill ef-${corEf(o.media)}" style="width:${(o.media || 0) / max * 100}%"></div><span class="ef-meta" style="left:${100 / max}%"></span></div>
        <b>${pct(o.media)}</b><span class="peq muted pg-ext">${o.dias} dia(s)${o.faltas ? ` · <span style="color:#b91c1c">${o.faltas} falta(s)</span>` : ''}</span></div>`).join('')}</div>
      <p class="peq muted">Risco escuro na barra = 100%. Média = soma das faixas do dia ÷ 9 h (seg–qui; 9,5 h até 15/12) ou ÷ 6 h (sex), falta integral conta 0%; produção fora do expediente (depois das 17h04 seg–qui (17h30 até 15/12), depois das 13h na sexta, fim de semana) não entra — mesma conta da TV.</p>`
      : '<div class="vazio">Sem apontamentos no período.</div>'}`;
  alvo.querySelectorAll('[data-op]').forEach(x => x.onclick = () => lancamentosOperador(x.dataset.op, x.dataset.nome, x.dataset.de, x.dataset.ate));
}

async function lancamentosOperador(opId, nome, ini, fim) {
  const [ls, ind] = await Promise.all([
    ler(db.from('v_apontamentos_hora').select('*').eq('operador_id', +opId).gte('data', ini).lte('data', fim).order('data', { ascending: false }).order('inicio').limit(3000)),
    db.rpc('indicador_periodo', { p_ini: ini, p_fim: fim }),
  ]);
  const dias = new Map(((ind.data) || []).filter(d => String(d.operador_id) === String(opId)).map(d => [d.data, d]));
  const porDia = new Map(); ls.forEach(a => { if (!porDia.has(a.data)) porDia.set(a.data, []); porDia.get(a.data).push(a); });
  const efc = (v) => v == null ? '' : chip(num(v * 100, 1) + '%', corEf(v));
  // fora do expediente: começou depois das 17h04 (seg–qui; 17h30 até 15/12), 13h (sex) ou fim de semana — não entra no indicador
  const extra = (a) => { const dw = new Date(a.data + 'T12:00:00').getDay(), ini = (a.inicio || '').slice(0, 5);
    return dw === 0 || dw === 6 || (ini && (dw === 5 ? ini >= '13:00' : ini >= (a.data >= '2026-12-16' ? '17:04' : '17:30'))); };
  modal({ titulo: `Lançamentos — ${nome}`, largo: true,
    corpo: `<p class="muted peq">${data(ini)}${ini !== fim ? ` a ${data(fim)}` : ''} · ${num(ls.length)} lançamento(s) · ${num(ls.reduce((a, x) => a + x.realizado, 0))} peças</p>
      ${[...porDia.entries()].map(([d, as]) => { const i = dias.get(d) || {};
        return `<h3 style="margin:14px 0 4px">${data(d)} <span class="muted peq">média do dia ${i.media != null ? num(i.media * 100, 1) + '%' : '—'} · relatório mensal ${i.media_t != null ? num(i.media_t * 100, 1) + '%' : '—'}${i.falta ? ' · FALTA INTEGRAL' : ''}</span></h3>
        <div class="tabela-wrap"><table><thead><tr><th>Início–fim</th><th>Lote</th><th>Produto</th><th>Processo</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th class="n">Min</th><th class="n">Meta/h</th><th class="n">Meta</th><th class="n">Efic.</th><th>Obs.</th></tr></thead>
        <tbody>${as.map(a => `<tr${extra(a) ? ' style="opacity:.6"' : ''}><td class="peq">${h((a.inicio || '').slice(0, 5))}–${h((a.fim || '').slice(0, 5))}${extra(a) ? ' ' + chip('fora do expediente', 'alerta') : ''}</td><td>${h(a.lote || '')}</td><td>${h(a.produto)}</td><td>${h(a.funcao || '')}</td>
          <td>${h(a.cor || '')}</td><td>${h(a.tamanho || '')}</td><td class="n forte">${num(a.realizado)}</td><td class="n">${num(a.tempo_apontado)}</td><td class="n">${a.meta ?? ''}</td>
          <td class="n">${a.nova_meta != null ? num(a.nova_meta) : ''}</td><td class="n">${efc(a.eficiencia)}</td><td class="peq">${h(a.obs || '')}</td></tr>`).join('')}</tbody></table></div>`; }).join('') || '<div class="vazio">Sem lançamentos.</div>'}`,
    botoes: [{ texto: 'Fechar' }] });
}

// ---------------- Produção fora do expediente (avaliar se compensa) ----------------
function foraExpediente(f) {
  if (!f) return '';
  const cor = (v) => v == null ? '' : v >= 1 ? 'ok' : v >= .8 ? 'alerta' : 'erro';
  return `<div class="card" style="margin-top:14px"><h2>Produção fora do expediente <span class="muted peq">depois das 17h04 (seg–qui; 17h30 até 15/12), depois das 13h (sex) e sábado/domingo — não entra no indicador nem na produção acima</span></h2>
    ${f.lancamentos ? `<div class="grade g4" style="margin-top:8px">${kpi('Peças finalizadas', num(f.finalizada), '', 'saíram da travete fora do expediente')}
      ${kpi('Horas trabalhadas', num(f.horas, 1) + ' h', '', `${f.dias} dia(s) · ${num(f.lancamentos)} lançamento(s)`)}
      ${kpi('Peças por hora', num(f.horas ? f.finalizada / f.horas : 0, 1), '', 'finalizadas ÷ horas fora do expediente')}
      ${kpi('Eficiência', pct(f.eficiencia), cor(f.eficiencia), 'realizado ÷ meta do tempo fora do expediente')}</div>
    <div class="grade g2" style="margin-top:12px"><div><h3>Finalizadas por dia</h3>${barrasDia(f.por_dia)}</div>
      <div><h3>Por operador</h3><div class="tabela-wrap"><table><thead><tr><th>Operador</th><th class="n">Dias</th><th class="n">Horas</th><th class="n">Peças (todas as operações)</th><th class="n">Eficiência</th></tr></thead>
      <tbody>${f.por_operador.map(o => `<tr class="clic" data-op="${o.id}" data-de="${de}" data-ate="${ate}" data-nome="${h(o.op)}"><td><b>${h(o.codigo || '')}</b> ${h(o.op)}</td><td class="n">${o.dias}</td><td class="n">${num(o.horas, 1)}</td><td class="n">${num(o.pecas)}</td>
        <td class="n">${o.ef == null ? '' : chip(pct(o.ef), cor(o.ef))}</td></tr>`).join('')}</tbody></table></div></div></div>` : '<div class="vazio">Nenhum lançamento fora do expediente no período.</div>'}</div>`;
}

// faixas de hora vigentes num período (a partir de 16/12/2026 são horas inteiras)
const faixasVig = (hs, ini, fim = ini) => hs.filter(x => (!x.desde || (fim || '9999') >= x.desde) && (!x.ate || (ini || '0000') <= x.ate)).map(x => x.hora.slice(0, 5));
