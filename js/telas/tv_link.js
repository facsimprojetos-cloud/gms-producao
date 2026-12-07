import { db, tem } from '../app.js';
import { h, chamar, toast } from '../util.js';

// Link do PAINEL PRODUÇÃO GMS para abrir na TV (sem login, só código do operador)
export async function render(el) {
  const chave = await chamar(db, 'painel_tv_chave', { p_nova: false });
  const link = chave ? `${location.origin}${location.pathname.replace(/[^/]*$/, '')}tv.html?k=${chave}` : '';
  el.innerHTML = `<div class="cab"><div><h1>Painel da TV</h1><p>PAINEL PRODUÇÃO GMS — abra este link no navegador da TV e aperte F11 para tela cheia.</p></div></div>
    <div class="card">${link ? `<p><input class="inp" readonly value="${h(link)}" style="width:100%" id="lk"></p>
      <div class="acoes"><button class="btn pri" id="cp">Copiar link</button><button class="btn" id="ab">Abrir</button>
        ${tem('supervisor') ? '<button class="btn" id="novo">Gerar link novo</button>' : ''}</div>
      <p class="peq muted" style="margin-top:10px">A TV mostra ONTEM (dia útil anterior), HOJE e MÊS, só com o código de cada operador. Os botões no topo fixam uma tela; AUTO volta a alternar.</p>`
      : '<div class="vazio">Sem acesso ao link do painel.</div>'}</div>`;
  el.querySelector('#lk')?.addEventListener('click', (e) => e.target.select());
  el.querySelector('#cp')?.addEventListener('click', () => { navigator.clipboard?.writeText(link); toast('Link copiado.', 'ok'); });
  el.querySelector('#ab')?.addEventListener('click', () => window.open(link, '_blank'));
  el.querySelector('#novo')?.addEventListener('click', async () => { if (await chamar(db, 'painel_tv_chave', { p_nova: true })) { toast('Link novo gerado. Atualize o link na TV.', 'ok'); render(el); } });
}
