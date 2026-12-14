import { db, tem } from '../app.js';
import { h, moeda, chip, modal, ler, toast, msgErro, limparCache, formDados, confirmar } from '../util.js';

const TABELAS = {
  produtos: { nome: 'Produtos', ordem: 'codigo', campos: [
    { k: 'nome', r: 'Produto', req: true }, { k: 'codigo', r: 'Código' },
    { k: 'valor_faccao', r: 'Valor pago à facção por peça (R$)', tipo: 'number' }, { k: 'preco', r: 'Preço de venda (R$)', tipo: 'number' },
    { k: 'obs', r: 'Observação' },
  ], colunas: (x) => [h(x.codigo || ''), h(x.nome), x.valor_faccao != null ? moeda(x.valor_faccao) : '—', x.preco != null ? moeda(x.preco) : '—'],
    cab: ['Código', 'Produto', 'R$ facção (sugestão no fechamento)', 'Preço'] },
  faccoes: { nome: 'Facções', ordem: 'nome', campos: [
    { k: 'nome', r: 'Nome', req: true }, { k: 'apelido', r: 'Apelido' }, { k: 'numero', r: 'Nº', tipo: 'number' }, { k: 'telefone', r: 'Contato' },
    { k: 'endereco', r: 'Endereço' }, { k: 'bairro', r: 'Bairro' }, { k: 'maquinas', r: 'Máquinas' },
    { k: 'status_servico', r: 'Status', tipo: 'select', opcoes: [['', '—'], ['EM SERVIÇO', 'Em serviço'], ['LIVRE', 'Livre']] },
    { k: 'pix', r: 'PIX' }, { k: 'capacidade', r: 'Capacidade (peças)', tipo: 'number' },
    { k: 'interna', r: 'É a produção interna', tipo: 'bool' },
  ], colunas: (x) => [x.numero ?? '', h(x.nome) + (x.apelido ? ` <span class="muted peq">(${h(x.apelido)})</span>` : ''), h(x.bairro || ''), h(x.telefone || ''), h(x.maquinas || ''),
      x.status_servico ? chip(x.status_servico === 'LIVRE' ? 'Livre' : 'Em serviço', x.status_servico === 'LIVRE' ? 'ok' : 'info') : '', h(x.pix || ''),
      ...(x._banco !== undefined ? [h(x._banco?.cpf_cnpj || ''), h(x._banco?.banco || ''), h(x._banco?.agencia || ''), h(x._banco?.conta || '')] : []),
      x.interna ? chip('Interna', 'info') : ''],
    cab: ['Nº', 'Nome', 'Bairro', 'Contato', 'Máquinas', 'Status', 'PIX', '…banco', ''] },
  cores: { nome: 'Cores', ordem: 'nome', campos: [{ k: 'nome', r: 'Cor', req: true }], colunas: (x) => [h(x.nome)], cab: ['Cor'] },
  tamanhos: { nome: 'Tamanhos', ordem: 'ordem', campos: [{ k: 'nome', r: 'Tamanho', req: true }, { k: 'ordem', r: 'Ordem de exibição', tipo: 'number' }],
    colunas: (x) => [h(x.nome), x.ordem], cab: ['Tamanho', 'Ordem'] },
  operadores: { nome: 'Operadores internos', ordem: 'nome', campos: [{ k: 'nome', r: 'Nome', req: true },
    { k: 'codigo', r: 'Código (aparece no painel da TV no lugar do nome)', req: true },
    { k: 'grupo_almoco', r: 'Horário de almoço', tipo: 'select', opcoes: [['3', '12h00 às 13h00 (padrão)'], ['0', 'Sem horário de almoço'], ['1', 'Antigo grupo 1 — 11h30 às 12h30'], ['2', 'Antigo grupo 2 — 12h30 às 13h30']], num: true },
    { k: 'foto_url', r: 'Link da foto' }],
    colunas: (x) => [h(x.codigo || ''), h(x.nome), x.grupo_almoco === 3 ? '12h00–13h00' : x.grupo_almoco === 1 ? 'Antigo grupo 1 (11h30–12h30)' : x.grupo_almoco === 2 ? 'Antigo grupo 2 (12h30–13h30)' : 'Sem almoço'], cab: ['Código', 'Nome', 'Almoço'] },
  processos: { nome: 'Operações', ordem: 'nome', campos: [{ k: 'nome', r: 'Operação', req: true }], colunas: (x) => [h(x.nome)], cab: ['Operação'] },
  motivos_parada: { nome: 'Motivos de parada', ordem: 'nome', campos: [{ k: 'nome', r: 'Motivo', req: true }, { k: 'duracao_min', r: 'Duração prevista (min)', tipo: 'number' },
    { k: 'produtiva', r: 'Conta como tempo produtivo', tipo: 'bool' }], colunas: (x) => [h(x.nome), x.duracao_min ?? '—', x.produtiva ? 'Sim' : 'Não'], cab: ['Motivo', 'Duração (min)', 'Produtiva'] },
  materias_primas: { nome: 'Matéria-prima', ordem: 'nome', campos: [
    { k: 'nome', r: 'Matéria-prima', req: true }, { k: 'tipo', r: 'Categoria (tecido sai no corte; as demais na folha de aviamentos)', tipo: 'select', opcoes: ['TECIDO', 'AVIAMENTO', 'ACESSÓRIO', 'EMBALAGEM', 'ALMOXARIFADO', 'OUTRO'] },
    { k: 'unidade', r: 'Unidade', tipo: 'select', opcoes: ['KG', 'METRO', 'UNIDADE', 'ROLO', 'PACOTE', 'CONE', 'PAR'] }, { k: 'valor', r: 'Valor por unidade (R$)', tipo: 'number' },
    { k: 'rendimento', r: 'Rendimento', tipo: 'number' }, { k: 'largura', r: 'Largura (m)', tipo: 'number' }, { k: 'gramatura', r: 'Gramatura', tipo: 'number' }, { k: 'fornecedor', r: 'Fornecedor' },
  ], colunas: (x) => [h(x.nome), h(x.tipo), h(x.unidade), moeda(x.valor), h(x.fornecedor || '')], cab: ['Matéria-prima', 'Categoria', 'Unid.', 'Valor', 'Fornecedor'] },
};
let aba = 'produtos';
const t_perfil = (a) => TABELAS[a].perfil;
let mostrarInativos = false;

export async function render(el, rota) {
  const soOper = rota && rota.hash === '#/operadores';   // tela própria do apontador: só operadores internos
  if (soOper) aba = 'operadores';
  const t = TABELAS[aba], admin = tem('cadastros') || (soOper && tem('apontador')) || (t_perfil(aba) && tem(t_perfil(aba)));
  let q = db.from(aba).select('*').order(t.ordem);
  if (!mostrarInativos) q = q.eq('ativo', true);
  const lista = await ler(q);
  const verBanco = aba === 'faccoes' && tem('financeiro');
  if (verBanco) {
    const dados = await ler(db.from('faccao_dados').select('*'));
    lista.forEach(x => { x._banco = dados.find(d => d.faccao_id === x.id) || null; });
  }
  const cab = aba === 'faccoes' ? t.cab.flatMap(c => c === '…banco' ? (verBanco ? ['CPF/CNPJ', 'Banco', 'AG', 'C/C'] : []) : [c]) : t.cab;
  el.innerHTML = `
    <div class="cab"><div><h1>${soOper ? 'Operadores internos' : 'Cadastros'}</h1><p>${admin ? 'Você pode incluir e alterar cadastros.' : 'Consulta (sem permissão de edição).'}</p></div>
      ${admin ? `<button class="btn acento" id="novo">+ Novo</button>` : ''}</div>
    <div class="abas" style="flex-wrap:wrap;${soOper ? 'display:none' : ''}">${Object.entries(TABELAS).map(([k, v]) => `<button data-a="${k}" class="${aba === k ? 'ativo' : ''}">${v.nome}</button>`).join('')}</div>
    <label class="peq"><input type="checkbox" id="inat" ${mostrarInativos ? 'checked' : ''}> mostrar inativos</label>
    <div class="tabela-wrap" style="margin-top:8px"><table><thead><tr>${cab.map(c => `<th>${c}</th>`).join('')}<th>${aba === 'faccoes' ? 'Ativo/Inativo' : 'Status'}</th>${admin ? '<th></th>' : ''}</tr></thead>
      <tbody>${lista.map(x => `<tr>${t.colunas(x).map(c => `<td>${c}</td>`).join('')}<td>${x.ativo ? chip('Ativo', 'ok') : chip('Inativo', 'erro')}</td>
        ${admin ? `<td><div class="acoes"><button class="btn peq" data-ed="${x.id}">Editar</button>${soOper && !tem('cadastros') ? '' : `<button class="btn peq perigo" data-del="${x.id}">🗑</button>`}</div></td>` : ''}</tr>`).join('') || '<tr><td colspan="9" class="vazio">Nenhum registro.</td></tr>'}</tbody></table></div>`;
  const re = () => render(el, rota);
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; re(); });
  el.querySelector('#inat').onchange = (e) => { mostrarInativos = e.target.checked; re(); };
  el.querySelector('#novo')?.addEventListener('click', () => form(null, re));
  el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => form(lista.find(x => String(x.id) === b.dataset.ed), re));
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const x = lista.find(r => String(r.id) === b.dataset.del);
    if (!await confirmar('Excluir cadastro', `Excluir <b>${h(x.nome)}</b> de ${t.nome}?`, 'Excluir', 'perigo')) return;
    const { error } = await db.from(aba).delete().eq('id', x.id);
    if (error) {
      if (/foreign key|violates/i.test(error.message)) toast(`"${x.nome}" já foi usado em lançamentos e não pode ser excluído. Edite e desmarque "Ativo" para escondê-lo.`, 'erro');
      else toast(msgErro(error), 'erro');
      return;
    }
    limparCache(); toast('Excluído.', 'ok'); render(el);
  });
}

function campo(c, v) {
  const val = v?.[c.k];
  if (c.tipo === 'select') return `<label class="campo">${c.r}<select name="${c.k}">${c.opcoes.map(o => { const [v, r] = Array.isArray(o) ? o : [o, o];
    return `<option value="${h(v)}" ${String(val ?? '') === String(v) ? 'selected' : ''}>${h(r)}</option>`; }).join('')}</select></label>`;
  if (c.tipo === 'bool') return `<label class="campo"><input type="checkbox" name="${c.k}" ${val ? 'checked' : ''} style="width:auto;min-height:0"> ${c.r}</label>`;
  return `<label class="campo">${c.r}<input name="${c.k}" ${c.tipo === 'number' ? 'type="number" step="any"' : ''} value="${h(val ?? '')}" ${c.req ? 'required' : ''}></label>`;
}

function form(reg, depois) {
  const t = TABELAS[aba];
  modal({
    titulo: `${reg ? 'Editar' : 'Novo'} — ${t.nome}`,
    corpo: `<form id="fcad" class="grade">${t.campos.map(c => campo(c, reg)).join('')}
      ${aba === 'faccoes' && tem('financeiro') ? `<h3 style="grid-column:1/-1;margin:8px 0 0">Dados para pagamento <span class="muted peq">(só financeiro e administração veem)</span></h3>
        ${[['cpf_cnpj', 'CPF/CNPJ'], ['banco', 'Banco'], ['agencia', 'AG'], ['conta', 'C/C']].map(([k, r]) => `<label class="campo">${r}<input name="b_${k}" value="${h(reg?._banco?.[k] ?? '')}"></label>`).join('')}` : ''}
      ${reg ? `<label class="campo"><input type="checkbox" name="ativo" ${reg.ativo ? 'checked' : ''} style="width:auto;min-height:0"> Ativo</label>` : ''}</form>`,
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Salvar', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#fcad'); if (!f.reportValidity()) return false;
        const d = formDados(f), dados = {};
        t.campos.forEach(c => {
          if (c.tipo === 'bool') dados[c.k] = f[c.k].checked;
          else if (c.tipo === 'number') dados[c.k] = d[c.k] === '' ? null : Number(d[c.k]);
          else if (c.num) dados[c.k] = d[c.k] === '' ? null : Number(d[c.k]);
          else dados[c.k] = d[c.k] === '' ? null : d[c.k];
        });
        if (reg) dados.ativo = f.ativo.checked;
        if (aba === 'operadores' && dados.codigo) {
          const rep = (await ler(db.from('operadores').select('id,nome').eq('codigo', dados.codigo).eq('ativo', true))).filter(x => !reg || x.id !== reg.id);
          if (rep.length) { toast(`O código ${dados.codigo} já é de ${rep.map(x => x.nome).join(', ')}. Use outro código.`, 'erro'); return false; }
        }
        const { data: salvo, error } = reg ? await db.from(aba).update(dados).eq('id', reg.id).select('id') : await db.from(aba).insert(dados).select('id');
        if (error) { toast(msgErro(error), 'erro'); return false; }
        if (aba === 'faccoes' && tem('financeiro')) {
          const b = { faccao_id: reg ? reg.id : salvo?.[0]?.id, atualizado_em: new Date().toISOString() };
          ['cpf_cnpj', 'banco', 'agencia', 'conta'].forEach(k => { b[k] = (d['b_' + k] || '').trim() || null; });
          if (b.faccao_id) { const { error: e2 } = await db.from('faccao_dados').upsert(b); if (e2) { toast('Facção salva, mas os dados bancários não: ' + msgErro(e2), 'erro'); return false; } }
        }
        limparCache(); toast('Salvo.', 'ok'); depois();
      }
    }]
  });
}
