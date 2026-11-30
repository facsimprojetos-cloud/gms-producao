import { db } from '../app.js';
import { h, num, data, hojeISO, imprimirHtml, toast, msgErro } from '../util.js';

// Relatório de produção do dia: o que saiu da travete (todas as operadoras).
// Conjuntos (mais de um travete no roteiro, ex. sutiã + calcinha) contam pelo menor lançado entre as partes.
let dia = '';

export async function render(el) {
  if (!dia) dia = hojeISO();
  el.innerHTML = `
    <div class="cab"><div><h1>Relatório de produção do dia</h1>
      <p>Peças que saíram da travete no dia, por produto, cor e tamanho, de todas as operadoras. Nos conjuntos conta o menor lançado entre as partes (ex.: 20 sutiãs e 50 calcinhas = 20 conjuntos).</p></div>
      <div class="acoes"><button class="btn" id="imp">🖨 Imprimir</button></div></div>
    <div class="filtros"><label class="campo">Data de produção<input type="date" id="dia" value="${h(dia)}"></label></div>
    <div id="corpo"><div class="vazio">Carregando…</div></div>`;
  // não redesenha a tela inteira ao digitar (perdia o foco no meio da data); só recarrega o conteúdo
  let tmr;
  el.querySelector('#dia').addEventListener('input', (e) => {
    clearTimeout(tmr);
    const v = e.target.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '2020-01-01') return;
    tmr = setTimeout(() => { dia = v; carregar(el); }, 700);
  });
  await carregar(el);
}

let seq = 0;
async function carregar(el) {
  const meu = ++seq;
  el.querySelector('#corpo').innerHTML = '<div class="vazio">Carregando…</div>';

  const [{ data: linhas, error }, { data: ops }] = await Promise.all([
    db.rpc('relatorio_travete', { p_data: dia }), db.rpc('relatorio_travete_operadores', { p_data: dia })]);
  if (meu !== seq) return;
  if (error) { el.querySelector('#corpo').innerHTML = `<div class="vazio">${h(msgErro(error))}</div>`; return; }
  const lista = (linhas || []).sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), 'pt-BR', { numeric: true })
    || String(a.cor).localeCompare(String(b.cor), 'pt-BR') || (a.tamanho_ordem ?? 99) - (b.tamanho_ordem ?? 99));

  const prods = new Map();
  lista.forEach(l => { const k = l.produto_id; if (!prods.has(k)) prods.set(k, []); prods.get(k).push(l); });
  const total = lista.reduce((s, l) => s + l.total, 0);
  const tConj = lista.filter(l => l.conjunto).reduce((s, l) => s + l.total, 0);
  const sobra = (l) => l.conjunto ? Object.entries(l.partes).filter(([, q]) => q > l.total).map(([p, q]) => `${p.replace(/^TRAVET(AR|E)\s*/i, '').toLowerCase()} +${q - l.total}`).join(', ') : '';
  const partesTxt = (l) => Object.entries(l.partes).map(([p, q]) => `${p.replace(/^TRAVET(AR|E)\s*/i, '') || 'TRAVETE'}: ${num(q)}`).join(' · ');

  const tabela = (imp) => [...prods.values()].map(ls => {
    const x = ls[0], conj = ls.some(l => l.conjunto), sub = ls.reduce((s, l) => s + l.total, 0);
    return `
    <h2 style="margin-top:14px">${h(x.codigo ? x.codigo + ' | ' : '')}${h(x.produto)} <span class="muted peq">${num(sub)} ${conj ? 'conjunto(s)' : 'peça(s)'}</span></h2>
    <div class="tabela-wrap"><table><thead><tr><th>Cor</th><th>Tam.</th><th class="n">${conj ? 'Conjuntos' : 'Peças'}</th>${conj ? '<th>Partes travetadas</th><th>Sobra (parte sem par)</th>' : imp ? '<th></th>' : ''}</tr></thead>
    <tbody>${ls.map(l => `<tr><td>${h(l.cor || '—')}</td><td>${h(l.tamanho || '—')}</td><td class="n forte">${num(l.total)}</td>
      ${conj ? `<td class="peq">${h(partesTxt(l))}</td><td class="peq">${sobra(l) ? (imp ? h(sobra(l)) : `<span class="chip alerta">${h(sobra(l))}</span>`) : ''}</td>` : imp ? '<td></td>' : ''}</tr>`).join('')}
      <tr class="grupo"><td colspan="2">Total</td><td class="n forte">${num(sub)}</td>${conj ? '<td colspan="2"></td>' : imp ? '<td></td>' : ''}</tr></tbody></table></div>`;
  }).join('');

  const resumo = `<div class="card" style="display:flex;gap:24px;flex-wrap:wrap;align-items:baseline">
      <div><span class="muted peq">Data</span><div class="forte" style="font-size:1.2rem">${data(dia)}</div></div>
      <div><span class="muted peq">Total (peças + conjuntos)</span><div class="forte" style="font-size:1.2rem">${num(total)}</div></div>
      ${tConj ? `<div><span class="muted peq">Conjuntos</span><div class="forte" style="font-size:1.2rem">${num(tConj)}</div></div>
      <div><span class="muted peq">Peças avulsas</span><div class="forte" style="font-size:1.2rem">${num(total - tConj)}</div></div>` : ''}
      <div><span class="muted peq">Produtos</span><div class="forte" style="font-size:1.2rem">${prods.size}</div></div>
      <div><span class="muted peq">Variações</span><div class="forte" style="font-size:1.2rem">${lista.length}</div></div>
      <div><span class="muted peq">Operadores na travete</span><div class="forte" style="font-size:1.2rem">${(ops || []).length}</div></div></div>
    ${(ops || []).length ? `<h2 style="margin-top:14px">Travete por operador <span class="muted peq">peças lançadas, cada parte do conjunto conta separada</span></h2>
    <div class="tabela-wrap"><table class="rel-ops"><thead><tr><th>Operador</th><th class="n">Peças</th><th class="n">Linhas</th><th>Por processo</th></tr></thead>
    <tbody>${ops.map(o => `<tr><td>${h(o.operador)}</td><td class="n forte">${num(o.pecas)}</td><td class="n">${num(o.linhas)}</td>
      <td class="peq">${h(Object.entries(o.partes).map(([p, q]) => `${p.toLowerCase()}: ${num(q)}`).join(' · '))}</td></tr>`).join('')}
      <tr class="grupo"><td>Total</td><td class="n forte">${num(ops.reduce((a, o) => a + o.pecas, 0))}</td><td class="n">${num(ops.reduce((a, o) => a + o.linhas, 0))}</td><td></td></tr></tbody></table></div>` : ''}`;

  el.querySelector('#corpo').innerHTML = lista.length ? resumo + tabela(false) : `<div class="vazio">Nada lançado na travete em ${data(dia)}.</div>`;
  el.querySelector('#imp').onclick = () => {
    if (!lista.length) { toast('Nada para imprimir neste dia.', 'erro'); return; }
    imprimirHtml(`<div class="rel-dia"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
      <h1 style="margin:0;font-size:16px">Produção do dia — travete — ${data(dia)}</h1><img src="img/logo-gms-pb.png" style="height:28px"></div>${resumo}${tabela(true)}</div>`);
  };
}
