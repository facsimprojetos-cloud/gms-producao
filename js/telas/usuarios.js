import { db, ctx } from '../app.js';
import { h, dataHora, chip, modal, ler, toast, msgErro, chamar } from '../util.js';

const PERFIS = [
  ['admin', 'Administrador (tudo)'], ['supervisor', 'Supervisor (estornar e excluir lançamentos)'], ['cadastros', 'Cadastros e ficha técnica'],
  ['comercial', 'Comercial (pedidos e clientes)'], ['corte', 'Corte'], ['faccao', 'Facção / envios / retornos / consertos'],
  ['producao', 'Produção interna (apontamentos)'], ['estamparia', 'Estamparia'], ['qualidade', 'Finalização e inspeção'],
  ['estoque', 'Estoque e expedição'], ['financeiro', 'Financeiro (fechamento)'],
  ['apontador', 'Apontador (só lança apontamento; sem eficiência e sem outras telas — use sozinho)'],
];

export async function render(el) {
  const [usuarios, pendentes] = await Promise.all([
    ler(db.from('usuarios').select('*').order('nome')),
    chamar(db, 'contas_pendentes', {}).then(r => r || []),
  ]);
  el.innerHTML = `
    <div class="cab"><div><h1>Usuários</h1><p>Crie o usuário aqui (login simples, sem e-mail, ou com e-mail). Quem cria conta na tela de login aparece em "Aguardando liberação".</p></div>
      <button class="btn acento" id="novo">+ Novo usuário</button></div>
    ${pendentes.length ? `<div class="card"><h2>Aguardando liberação</h2>
      <div class="tabela-wrap"><table><thead><tr><th>E-mail</th><th>Criada em</th><th></th></tr></thead>
      <tbody>${pendentes.map(p => `<tr><td>${h(p.email)}</td><td>${dataHora(p.criado_em)}</td><td><button class="btn pri peq" data-lib="${p.id}">Liberar</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}
    <div class="tabela-wrap"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Perfis</th><th>Status</th><th></th></tr></thead>
      <tbody>${usuarios.map(u => `<tr><td class="forte">${h(u.nome)}</td><td>${h(u.email || '')}</td><td>${u.perfis.map(p => chip(p, p === 'admin' ? 'acento' : 'info')).join(' ')}</td>
        <td>${u.ativo ? chip('Ativo', 'ok') : chip('Inativo', 'erro')}</td><td><button class="btn peq" data-ed="${u.id}">Editar</button></td></tr>`).join('')}</tbody></table></div>`;
  el.querySelector('#novo').onclick = () => novo(() => render(el));
  el.querySelectorAll('[data-lib]').forEach(b => b.onclick = () => form(null, pendentes.find(p => p.id === b.dataset.lib), () => render(el)));
  el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => form(usuarios.find(u => u.id === b.dataset.ed), null, () => render(el)));
}

function form(u, pend, depois) {
  const perfis = u?.perfis || [];
  modal({
    titulo: u ? `Editar ${u.nome}` : `Liberar ${pend.email}`,
    corpo: `<form id="fu" class="grade">
      <label class="campo">Nome<input name="nome" value="${h(u?.nome || '')}" required></label>
      <div><b>Perfis</b>${PERFIS.map(([k, r]) => `<label style="display:block;margin:6px 0"><input type="checkbox" name="perfil" value="${k}" ${perfis.includes(k) ? 'checked' : ''}> ${r}</label>`).join('')}</div>
      ${u ? `<label><input type="checkbox" name="ativo" ${u.ativo ? 'checked' : ''}> Acesso ativo</label>
        ${/@gms\.app$/i.test(u.email || '') ? `<label class="campo">Nova senha provisória <span class="muted peq">(em branco mantém; a pessoa troca no próximo acesso)</span><input name="senha" type="text" autocomplete="new-password" minlength="6"></label>` : ''}` : ''}
    </form>`,
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Salvar', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#fu'); if (!f.reportValidity()) return false;
        const sel = [...f.querySelectorAll('[name=perfil]:checked')].map(i => i.value);
        if (u && u.id === ctx.usuario.id && (!sel.includes('admin') || !f.ativo.checked)) { toast('Você não pode remover o seu próprio acesso de administrador.', 'erro'); return false; }
        if (!await chamar(db, 'salvar_usuario', { p_id: u ? u.id : pend.id, p_nome: f.nome.value.trim(), p_perfis: sel, p_ativo: u ? f.ativo.checked : true })) return false;
        if (f.senha && f.senha.value.trim() && !await chamar(db, 'redefinir_senha', { p_id: u.id, p_senha: f.senha.value.trim() })) return false;
        toast('Usuário salvo.', 'ok'); depois();
      }
    }]
  });
}

function novo(depois) {
  modal({
    titulo: 'Novo usuário',
    corpo: `<form id="fn" class="grade">
      <label class="campo">Nome<input name="nome" required></label>
      <label class="campo">Usuário ou e-mail<input name="login" required autocomplete="off" placeholder="ex.: maria (entra só com 'maria') ou maria@email.com"></label>
      <label class="campo">Senha provisória (mínimo 6)<input name="senha" type="text" autocomplete="new-password" minlength="6" required></label>
      <div><b>Perfis</b>${PERFIS.map(([k, r]) => `<label style="display:block;margin:6px 0"><input type="checkbox" name="perfil" value="${k}"> ${r}</label>`).join('')}</div>
      <p class="muted peq">Usuário sem @ entra na tela de login digitando só o nome de usuário. Passe o usuário e esta senha provisória para a pessoa: no primeiro acesso o app pede para ela criar a própria senha.</p>
    </form>`,
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Criar usuário', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#fn'); if (!f.reportValidity()) return false;
        const sel = [...f.querySelectorAll('[name=perfil]:checked')].map(i => i.value);
        if (!sel.length) { toast('Marque pelo menos um perfil.', 'erro'); return false; }
        const r = await chamar(db, 'criar_usuario', { p_login: f.login.value.trim(), p_senha: f.senha.value, p_nome: f.nome.value.trim(), p_perfis: sel });
        if (!r) return false;
        toast(r.conta_existente ? `Esse e-mail já tinha conta: liberado na GMS com a senha que a pessoa já usa.` : `Usuário criado: ${r.email.replace(/@gms\.app$/, '')}`, 'ok');
        depois();
      }
    }]
  });
}
