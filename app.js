'use strict';
/* Colheita Shimeji — PWA offline com sincronização via Google Apps Script. */

const META = 0.20;
const CHAVE_LS = 'shimeji_v1';
const ESQUEMA = {
  Lotes:     ['codigo_lote', 'data_aquisicao', 'fornecedor', 'tipo', 'quantidade', 'unidade', 'observacoes'],
  Shiitake:  ['codigo_lote', 'data_aquisicao', 'fornecedor', 'tipo', 'quantidade', 'unidade', 'observacoes', 'data_choque_termico'],
  Colheitas: ['id', 'data', 'hora', 'codigo_lote', 'tipo', 'peso_g', 'pesado_por', 'observacoes'],
};
const LISTAS_PADRAO = {
  tipos: ['Shimeji branco', 'Shimeji Cinza', 'Shimeji Salmão', 'Shiitake'],
  pessoas: ['Ricardo', 'Tomoko', 'Adilson'],
};
const REMOVIDO = 'removido';

/* ---------- estado ---------- */
function estadoVazio() {
  return { Lotes: [], Shiitake: [], Colheitas: [], listas: {}, cfg: { url: '', chave: '', pessoa: '', pesoSaco: 8, pesoBloco: 2 }, ultimaSync: null, dispositivo: Math.random().toString(36).slice(2, 6) };
}
let E = carregar();
function carregar() {
  try {
    const s = JSON.parse(localStorage.getItem(CHAVE_LS));
    if (s && s.Colheitas) { const e = Object.assign(estadoVazio(), s); e.cfg = Object.assign(estadoVazio().cfg, s.cfg); return e; }
  } catch (e) { /* ignora */ }
  return estadoVazio();
}
function salvar() { localStorage.setItem(CHAVE_LS, JSON.stringify(E)); }

const chave = (aba, r) => aba === 'Colheitas' ? String(r.id) : `${r.codigo_lote}|${r.tipo}`;
const SHIITAKE = 'Shiitake';
const ehShiitake = (tipo) => String(tipo).trim().toLowerCase() === 'shiitake';
const abaDe = (tipo) => ehShiitake(tipo) ? 'Shiitake' : 'Lotes';
const ehAdmin = () => E.papel === 'admin';
const todosLotes = () => [...E.Lotes, ...E.Shiitake];
const listas = (n) => (E.listas[n] && E.listas[n].length ? E.listas[n] : LISTAS_PADRAO[n]);
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const pad = (n) => String(n).padStart(2, '0');
function agora() { const d = new Date(); return { data: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, hora: `${pad(d.getHours())}:${pad(d.getMinutes())}` }; }
function novoId(p) { const d = new Date(); return `${p}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${E.dispositivo}${Math.random().toString(36).slice(2, 5)}`; }
const fmtKg = (kg) => kg.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kg';
const fmtG = (g) => g.toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' g';
const fmtPct = (x) => (x * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
const fmtData = (s) => s ? s.split('-').reverse().join('/') : '';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

function gravar(aba, reg) {
  reg._pend = true;
  const k = chave(aba, reg);
  const i = E[aba].findIndex((r) => chave(aba, r) === k);
  if (i >= 0) E[aba][i] = reg; else E[aba].push(reg);
}
const pesoSaco = () => num(E.cfg.pesoSaco) || 8;
function normData(v) {
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  return s;
}
const pesoBloco = () => num(E.cfg.pesoBloco) || 2;
function cestas() {
  if (!Array.isArray(E.cfg.cestas)) E.cfg.cestas = num(E.cfg.tara) > 0 ? [{ nome: 'Cesta', g: num(E.cfg.tara) }] : [];
  return E.cfg.cestas.filter((c) => c.nome && num(c.g) > 0);
}
function cestaEscolhida() { const i = $('#c-cesta').value; return i === '' ? null : cestas()[+i] || null; }
const pendentes = () => ['Lotes', 'Shiitake', 'Colheitas'].reduce((s, a) => s + E[a].filter((r) => r._pend).length, 0);

function toast(msg, erro) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast visivel' + (erro ? ' erro' : '');
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = 'toast'), 2800);
}

/* ---------- navegação ---------- */
$$('.abas button').forEach((b) => b.addEventListener('click', () => irPara(b.dataset.tela)));
function irPara(tela) {
  $$('.abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.tela === tela));
  $$('.tela').forEach((s) => s.classList.toggle('ativa', s.id === 'tela-' + tela));
  renderTudo();
  window.scrollTo(0, 0);
}

/* ---------- lotes: consultas ---------- */
function lotesAgrupados() {
  const m = new Map();
  for (const l of todosLotes()) {
    if (!m.has(l.codigo_lote)) m.set(l.codigo_lote, { codigo: l.codigo_lote, data: l.data_aquisicao, fornecedor: l.fornecedor, obs: l.observacoes, choque: l.data_choque_termico || '', tipos: [] });
    m.get(l.codigo_lote).tipos.push(l);
  }
  return [...m.values()].sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.codigo).localeCompare(String(a.codigo)));
}
function compostoKg(l) {
  const u = String(l.unidade).toLowerCase();
  if (u === 'kg') return num(l.quantidade);
  if (u === 'blocos' || ehShiitake(l.tipo)) return num(l.quantidade) * pesoBloco();
  return num(l.quantidade) * pesoSaco();
}
const colhidoG = (cod, tipo) => E.Colheitas.filter((c) => c.codigo_lote === cod && (!tipo || c.tipo === tipo)).reduce((s, c) => s + num(c.peso_g), 0);

/* ---------- tela colheita ---------- */
function preencherSelect(sel, opcoes, atual, vazio) {
  sel.innerHTML = (vazio ? `<option value="">${esc(vazio)}</option>` : '') + opcoes.map((o) => {
    const [v, t] = Array.isArray(o) ? o : [o, o];
    return `<option value="${esc(v)}">${esc(t)}</option>`;
  }).join('');
  if (atual && opcoes.some((o) => (Array.isArray(o) ? o[0] : o) === atual)) sel.value = atual;
}
function renderColheita() {
  const lotes = lotesAgrupados();
  const selL = $('#c-lote');
  // nenhum lote vem marcado: quem pesa precisa tocar no lote (evita gravar no lote errado)
  preencherSelect(selL, lotes.map((l) => [l.codigo, l.codigo]), selL.value, '—');
  renderBotoesLote();
  renderTiposColheita();
  preencherSelect($('#c-pessoa'), listas('pessoas'), $('#c-pessoa').value || E.cfg.pessoa);
  const cs = cestas();
  $('#c-tara-box').classList.toggle('oculto', !cs.length);
  const ult = $('#c-cesta').value !== '' ? $('#c-cesta').value : (localStorage.getItem('ultimaCesta') ?? (cs.length ? '0' : ''));
  preencherSelect($('#c-cesta'), [['', 'Sem recipiente (peso direto)'], ...cs.map((c, i) => [String(i), `${c.nome} (${fmtG(num(c.g))})`])], ult);
  atualizarLiquido();

  const hoje = agora().data;
  const doDia = E.Colheitas.filter((c) => c.data === hoje).sort((a, b) => String(b.hora).localeCompare(String(a.hora)));
  const total = doDia.reduce((s, c) => s + num(c.peso_g), 0);
  $('#hoje-total').textContent = doDia.length ? fmtKg(total / 1000) : '';
  const porTipo = {};
  doDia.forEach((c) => { porTipo[c.tipo] = (porTipo[c.tipo] || 0) + num(c.peso_g); });
  $('#hoje-tipos').innerHTML = Object.entries(porTipo).map(([t, g]) => `<span class="lote-btn ${classeTipo(t)}" style="min-height:0;padding:4px 8px;border-width:1px">${esc(nomeCurto(t))}: ${fmtKg(g / 1000)}</span>`).join('');
  $('#hoje-sync').innerHTML = E.ultimoErro ? `<span class="sync-erro">⚠ Não sincronizou: ${esc(E.ultimoErro)}</span>`
    : E.ultimaSync ? `Atualizado com a planilha às ${new Date(E.ultimaSync).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. Mostra as pesagens de todos os celulares.` : '';
  $('#lista-hoje').innerHTML = doDia.length ? `<table class="linhas-hoje"><tbody>${doDia.map((c) => `
    <tr><td><b>${esc(c.hora)}</b></td>
      <td><span class="marca ${classeTipo(c.tipo)}"></span><b>${esc(nomeCurto(c.tipo))}</b><small>${esc(c.codigo_lote)}</small></td>
      <td>${esc(c.pesado_por)}${c._pend ? `<small class="pend">aguardando envio · <button class="link" data-apagar="${esc(c.id)}">apagar</button></small>` : ''}</td>
      <td class="peso">${fmtG(num(c.peso_g))}</td></tr>`).join('')}</tbody></table>` : '<p class="vazio">Nenhuma colheita registrada hoje.</p>';
}
function renderTiposColheita() {
  const cod = $('#c-lote').value;
  const tipos = todosLotes().filter((l) => l.codigo_lote === cod && l.observacoes !== REMOVIDO).map((l) => l.tipo);
  preencherSelect($('#c-tipo'), tipos, $('#c-tipo').value || localStorage.getItem('ultimoTipo'));
  $('#c-tipo-box').classList.toggle('oculto', tipos.length <= 1); // lote com um tipo só: não pergunta
}
let verTodosLotes = false;
function classeTipo(t) {
  t = String(t).toLowerCase();
  return /shiitake/.test(t) ? 't-shiitake' : /cinza/.test(t) ? 't-cinza' : /salm/.test(t) ? 't-salmao' : /branco/.test(t) ? 't-branco' : 't-outro';
}
const nomeCurto = (t) => String(t).replace(/^shimeji\s+/i, '');
// lote "produzindo": desde (aquisição + dias até colheita − 5) até o descarte previsto; sem data ou sem ciclo = sempre aparece
function produzindo(l) {
  const aq = paraDia(l.data_aquisicao), c = cicloTipo(l.tipo);
  if (aq == null || !c) return true;
  const hoje = paraDia(agora().data);
  return hoje >= aq + (c.dac - 5) * DIA && hoje < aq + (c.dac + c.dp) * DIA;
}
function renderBotoesLote() {
  const todas = todosLotes().filter((l) => l.codigo_lote && l.observacoes !== REMOVIDO)
    .sort((a, b) => (/^M999/i.test(a.codigo_lote) - /^M999/i.test(b.codigo_lote)) || String(b.data_aquisicao).localeCompare(String(a.data_aquisicao)) || String(a.codigo_lote).localeCompare(String(b.codigo_lote)));
  const hojeTxt = agora().data;
  const diasAntes = [...new Set(E.Colheitas.map((c) => c.data).filter((d) => d && d < hojeTxt))].sort();
  const ultimoDia = diasAntes[diasAntes.length - 1];
  const recentes = new Set(E.Colheitas.filter((c) => c.data === ultimoDia || c.data === hojeTxt).map((c) => c.codigo_lote));
  const ativos = recentes.size ? todas.filter((l) => recentes.has(l.codigo_lote)) : todas.filter(produzindo);
  const lista = verTodosLotes ? todas : ativos;
  const sel = $('#c-lote').value;
  const vistos = new Set();
  $('#c-lotes').innerHTML = lista.length ? lista.filter((l) => !vistos.has(l.codigo_lote) && vistos.add(l.codigo_lote)).map((l) =>
    `<button type="button" role="radio" aria-checked="${l.codigo_lote === sel}" class="lote-btn ${classeTipo(l.tipo)}" data-lote="${esc(l.codigo_lote)}"><b>${esc(l.codigo_lote)}</b><span>${esc(nomeCurto(l.tipo))}</span></button>`).join('')
    : '<p class="vazio">Nenhum lote cadastrado.</p>';
  const escondidos = todas.length - ativos.length;
  $('#c-ver-todos').classList.toggle('oculto', !escondidos);
  $('#c-ver-todos').textContent = verTodosLotes ? 'mostrar só os lotes de ontem' : `ver todos os lotes (+${escondidos})`;
}
$('#c-lotes').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-lote]'); if (!b) return;
  $('#c-lote').value = b.dataset.lote; $('#c-tipo').value = '';
  renderBotoesLote(); renderTiposColheita();
});
$('#c-ver-todos').addEventListener('click', () => { verTodosLotes = !verTodosLotes; renderBotoesLote(); });
function confirmar(peso, cod, tipo) {
  $('#confirma-peso').textContent = fmtG(peso);
  $('#confirma-lote').textContent = `${cod} · ${nomeCurto(tipo).toUpperCase()}`;
  $('#confirma').classList.remove('oculto');
  clearTimeout(confirmar._t); confirmar._t = setTimeout(() => $('#confirma').classList.add('oculto'), 3000);
}
$('#confirma').addEventListener('click', () => $('#confirma').classList.add('oculto'));
function aplicarLetra() { document.documentElement.classList.toggle('letra-grande', !!E.cfg.letraGrande); }
$('#c-lote').addEventListener('change', renderTiposColheita);
function atualizarLiquido() {
  const c = cestaEscolhida();
  $('#c-peso-rotulo').textContent = c ? `Peso na balança, com ${c.nome} (gramas)` : 'Peso colhido (gramas)';
  const b = num($('#c-peso').value);
  $('#c-liquido').textContent = c && b ? (b - num(c.g) > 0 ? `Cogumelo (sem ${c.nome}): ${fmtG(b - num(c.g))}` : `Peso menor que a tara de ${c.nome}.`) : '';
}
$('#c-peso').addEventListener('input', atualizarLiquido);
$('#c-cesta').addEventListener('change', () => { localStorage.setItem('ultimaCesta', $('#c-cesta').value); atualizarLiquido(); });
$('#lista-hoje').addEventListener('click', (ev) => {
  const id = ev.target.dataset.apagar;
  if (!id) return;
  if (!confirm('Apagar esta colheita?')) return;
  E.Colheitas = E.Colheitas.filter((c) => !(c.id === id && c._pend));
  salvar(); renderColheita(); toast('Colheita apagada');
});
$('#form-colheita').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const bruto = num($('#c-peso').value);
  const cesta = cestaEscolhida();
  const t = cesta ? num(cesta.g) : 0;
  const peso = bruto - t;
  if (t && peso <= 0) return toast(`O peso é menor que a tara de ${cesta.nome}`, true);
  if (peso <= 0) return toast('Informe o peso em gramas', true);
  if (peso > 50000 && !confirm(`${fmtG(peso)} é muito. O peso está mesmo em gramas?`)) return;
  const a = agora();
  const reg = {
    id: novoId('C'), data: $('#c-data').value || a.data, hora: $('#c-hora').value || a.hora,
    codigo_lote: $('#c-lote').value, tipo: $('#c-tipo').value, peso_g: peso,
    pesado_por: $('#c-pessoa').value,
    observacoes: [$('#c-obs').value.trim(), t ? `tara ${cesta.nome} ${t} g descontada (balança ${bruto} g)` : ''].filter(Boolean).join(' · '),
  };
  if (!reg.codigo_lote || !reg.tipo) return toast('Toque no lote antes de salvar', true);
  gravar('Colheitas', reg); salvar();
  localStorage.setItem('ultimoLote', reg.codigo_lote); localStorage.setItem('ultimoTipo', reg.tipo);
  $('#c-lote').value = ''; $('#c-tipo').value = '';
  $('#c-peso').value = ''; $('#c-obs').value = ''; $('#c-data').value = ''; $('#c-hora').value = '';
  confirmar(peso, reg.codigo_lote, reg.tipo);
  renderColheita(); atualizarSync(); sincronizar();
});

/* ---------- tela lotes ---------- */
let editando = null;
function addBlocoTipo(tipo, qtdInicial) {
  const f = $('#tpl-tipo').content.firstElementChild.cloneNode(true);
  preencherSelect($('.t-tipo', f), listas('tipos'), tipo);
  const qtd = $('.t-qtd', f);
  const totalTipo = () => {
    const shii = ehShiitake($('.t-tipo', f).value);
    $('.t-qtd-rotulo', f).textContent = shii ? 'Nº de blocos' : 'Nº de sacos';
    const tot = num(qtd.value) * (shii ? pesoBloco() : pesoSaco());
    $('.t-total', f).textContent = tot ? `Substrato: ${fmtKg(tot)} · meta 20% = ${fmtKg(tot * META)} de cogumelo` : '';
    atualizarChoque();
  };
  qtd.addEventListener('input', totalTipo);
  $('.t-tipo', f).addEventListener('change', totalTipo);
  $('.t-remover', f).addEventListener('click', () => { f.remove(); atualizarChoque(); });
  $('#l-tipos').append(f);
  if (qtdInicial) qtd.value = qtdInicial;
  totalTipo();
}
function atualizarChoque() {
  const tem = $$('.bloco-tipo .t-tipo').some((s) => ehShiitake(s.value));
  $('#l-choque-box').classList.toggle('oculto', !tem);
}
$('#btn-add-tipo').addEventListener('click', () => addBlocoTipo());
$('#btn-cancelar-lote').addEventListener('click', limparFormLote);
function limparFormLote() {
  editando = null;
  $('#form-lote').reset();
  $('#l-codigo').readOnly = false;
  $('#l-tipos').innerHTML = '';
  $('#l-data').value = agora().data;
  $('#titulo-form-lote').textContent = 'Cadastrar lote';
  $('#btn-cancelar-lote').classList.add('oculto');
  addBlocoTipo();
}
function editarLote(cod) {
  const g = lotesAgrupados().find((l) => l.codigo === cod);
  if (!g) return;
  editando = cod;
  $('#l-codigo').value = g.codigo; $('#l-codigo').readOnly = true;
  $('#l-data').value = g.data; $('#l-fornecedor').value = g.fornecedor; $('#l-obs').value = g.obs === REMOVIDO ? '' : (g.obs || '');
  $('#l-choque').value = g.choque || '';
  $('#l-tipos').innerHTML = '';
  g.tipos.filter((t) => t.observacoes !== REMOVIDO).forEach((t) => addBlocoTipo(t.tipo, t.quantidade));
  $('#titulo-form-lote').textContent = `Editar lote ${cod}`;
  $('#btn-cancelar-lote').classList.remove('oculto');
  window.scrollTo(0, 0);
}
$('#form-lote').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const cod = $('#l-codigo').value.trim();
  if (!editando && todosLotes().some((l) => l.codigo_lote === cod)) return toast('Já existe um lote com esse código', true);
  const blocos = $$('.bloco-tipo');
  if (!blocos.length) return toast('Adicione pelo menos um tipo', true);
  const tipos = blocos.map((b) => $('.t-tipo', b).value);
  if (new Set(tipos).size !== tipos.length) return toast('O mesmo tipo aparece duas vezes', true);
  if (tipos.some(ehShiitake) && tipos.length > 1) return toast('Lote de Shiitake não pode ter outros tipos', true);
  const base = { codigo_lote: cod, data_aquisicao: $('#l-data').value, fornecedor: $('#l-fornecedor').value.trim(), observacoes: $('#l-obs').value.trim() };
  for (const b of blocos) {
    const tipo = $('.t-tipo', b).value;
    const qtd = parseInt($('.t-qtd', b).value, 10) || 0;
    if (ehShiitake(tipo)) gravar('Shiitake', { ...base, tipo, quantidade: qtd, unidade: 'blocos', data_choque_termico: $('#l-choque').value });
    else gravar('Lotes', { ...base, tipo, quantidade: qtd, unidade: 'sacos' });
  }
  if (editando) {
    // tipos retirados na edição: zera a quantidade (a linha continua na planilha)
    todosLotes().filter((l) => l.codigo_lote === cod && !tipos.includes(l.tipo) && num(l.quantidade) > 0).forEach((l) => {
      gravar(abaDe(l.tipo), { ...l, quantidade: 0, observacoes: REMOVIDO });
    });
  }
  salvar();
  toast(editando ? 'Lote atualizado' : 'Lote cadastrado');
  localStorage.setItem('ultimoLote', cod);
  limparFormLote(); renderLotes(); atualizarSync(); sincronizar();
});
function renderLotes() {
  $('#form-lote').classList.toggle('oculto', !ehAdmin());
  $('#aviso-lotes').classList.toggle('oculto', ehAdmin());
  $('#fornecedores').innerHTML = [...new Set(todosLotes().map((l) => l.fornecedor).filter(Boolean))].map((f) => `<option value="${esc(f)}">`).join('');
  const lotes = lotesAgrupados();
  $('#lista-lotes').innerHTML = lotes.length ? lotes.map((g) => `
    <div class="lote">
      <div class="lote-cab"><b>${esc(g.codigo)}</b><span>${[fmtData(g.data), esc(g.fornecedor)].filter(Boolean).join(' · ')}${g.choque ? ' · choque térmico ' + fmtData(g.choque) : ''}</span>
        ${ehAdmin() ? `<button class="link" data-editar="${esc(g.codigo)}">editar</button>` : ''}</div>
      ${g.tipos.filter((t) => t.observacoes !== REMOVIDO).map((t) =>
        `<div class="lote-tipo">${esc(t.tipo)}: ${t.quantidade === '' || t.quantidade == null ? 'quantidade a definir' : `${esc(t.quantidade)} ${esc(t.unidade)} · ${fmtKg(compostoKg(t))} de substrato`}</div>`).join('')}
      ${g.tipos.some((t) => t._pend) ? '<small class="pend">aguardando sincronizar</small>' : ''}
    </div>`).join('') : '<p class="vazio">Nenhum lote cadastrado.</p>';
}
$('#lista-lotes').addEventListener('click', (ev) => { if (ev.target.dataset.editar) editarLote(ev.target.dataset.editar); });

/* ---------- tela resumo (mesmas regras da aba Painel da planilha) ---------- */
const TIPOS_PAINEL = [['Shimeji branco', '#D9D9D9'], ['Shimeji Cinza', '#666666'], ['Shimeji Salmão', '#F4998C'], ['Shiitake', '#8C6133']];
const DIA = 86400000;
const paraDia = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
const diaTxt = (t) => new Date(t).toISOString().slice(0, 10);
const mesmoTipo = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
function segundaDe(t) { const d = new Date(t).getUTCDay(); return t - ((d + 6) % 7) * DIA; }
function cicloTipo(tipo) {
  const l = (E.listas._linhas || []).find((x) => mesmoTipo(x.tipos, tipo));
  const padrao = /salm/i.test(tipo) ? 15 : /shiitake/i.test(tipo) ? null : 16;
  const dac = l && l.dias_ate_colheita !== '' ? num(l.dias_ate_colheita) : padrao;
  const dp = l && l.dias_producao !== '' ? num(l.dias_producao) : (padrao == null ? null : 70);
  return dac == null || dp == null || (!dac && !dp) ? null : { dac, dp };
}
function pesagens() {
  return [...(E.Lousa || []), ...E.Colheitas].map((r) => ({ t: paraDia(r.data), tipo: r.tipo, kg: num(r.peso_g) / 1000, cod: r.codigo_lote }))
    .filter((r) => r.t != null);
}
function calcularPainel() {
  const hoje = paraDia(agora().data);
  const lotes = todosLotes().filter((l) => l.codigo_lote && l.observacoes !== REMOVIDO).map((l) => {
    const aq = paraDia(l.data_aquisicao), c = cicloTipo(l.tipo);
    const ini = aq != null && c ? aq + c.dac * DIA : null;
    return { l, cod: l.codigo_lote, tipo: l.tipo, qtd: num(l.quantidade), comp: compostoKg(l), ini, fim: ini != null ? ini + c.dp * DIA : null, real: 0, est: 0 };
  });
  for (const c of E.Colheitas) { const x = lotes.find((y) => y.cod === c.codigo_lote); if (x) x.real += num(c.peso_g) / 1000; }
  // estimativa: cada pesagem da lousa vai para os lotes do tipo que produziam no dia, proporcional à quantidade
  for (const r of (E.Lousa || [])) {
    const t = paraDia(r.data); if (t == null) continue;
    const ativos = lotes.filter((x) => mesmoTipo(x.tipo, r.tipo) && x.ini != null && t >= x.ini && t < x.fim && x.qtd > 0);
    const soma = ativos.reduce((s, x) => s + x.qtd, 0);
    ativos.forEach((x) => { x.est += (num(r.peso_g) / 1000) * x.qtd / soma; });
  }
  lotes.forEach((x) => {
    x.conv = x.comp > 0 ? (x.real + x.est) / x.comp : null;
    x.status = /^M999/i.test(x.cod) ? 'sacos antigos' : !(x.comp > 0) ? 'sem composto' : x.conv >= META ? 'atingiu a meta' : 'abaixo da meta';
    x.descarte = x.fim;
  });
  const ps = pesagens();
  const shimejiKg = ps.filter((p) => !mesmoTipo(p.tipo, SHIITAKE)).reduce((s, p) => s + p.kg, 0);
  const shiitakeKg = ps.filter((p) => mesmoTipo(p.tipo, SHIITAKE)).reduce((s, p) => s + p.kg, 0);
  const validos = lotes.filter((x) => x.status !== 'sacos antigos' && x.status !== 'sem composto');
  const acima = validos.filter((x) => x.status === 'atingiu a meta').length;
  const futuros = lotes.map((x) => x.descarte).filter((d) => d != null && d >= hoje);
  const proxDesc = futuros.length ? Math.min(...futuros) : null;
  const ultima = ps.length ? Math.max(...ps.map((p) => p.t)) : null;
  // semanas (começam na segunda), da primeira pesagem até a última, só as que têm pesagem
  const semanas = new Map();
  for (const p of ps) {
    const k = segundaDe(p.t);
    if (!semanas.has(k)) semanas.set(k, Object.fromEntries(TIPOS_PAINEL.map(([t]) => [t, 0])));
    const tipo = TIPOS_PAINEL.find(([t]) => mesmoTipo(t, p.tipo));
    if (tipo) semanas.get(k)[tipo[0]] += p.kg;
  }
  return { lotes, shimejiKg, shiitakeKg, acima, total: validos.length, proxDesc, ultima,
    semanas: [...semanas.entries()].sort((a, b) => a[0] - b[0]) };
}
const fmtDia = (t) => t == null ? '—' : fmtData(diaTxt(t));
const kg1 = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
let diaPainel = null;
function renderDiaPainel() {
  const ps = pesagens();
  const dias = [...new Set(ps.map((p) => p.t))].sort((a, b) => a - b);
  const hoje = paraDia(agora().data);
  if (diaPainel == null) diaPainel = hoje;
  const v = Object.fromEntries(TIPOS_PAINEL.map(([t]) => [t, 0]));
  ps.filter((p) => p.t === diaPainel).forEach((p) => { const t = TIPOS_PAINEL.find(([x]) => mesmoTipo(x, p.tipo)); if (t) v[t[0]] += p.kg; });
  const max = Math.max(0.001, ...Object.values(v));
  const tot = Object.values(v).reduce((s, x) => s + x, 0);
  $('#dia-txt').textContent = `${diaPainel === hoje ? 'Hoje, ' : ''}${fmtDia(diaPainel)} · ${kg1(tot)} kg`;
  $('#painel-dia').innerHTML = TIPOS_PAINEL.map(([t, c]) => `<div class="coluna"><span class="val">${v[t] ? kg1(v[t]) + ' kg' : ''}</span><div class="bar" style="height:${(v[t] / max) * 100}%;background:${c}" title="${esc(t)}"></div></div>`).join('');
  let rot = $('#painel-dia-rot');
  if (!rot) { $('#painel-dia').insertAdjacentHTML('afterend', '<div id="painel-dia-rot" class="colunas-rot"></div>'); rot = $('#painel-dia-rot'); }
  rot.innerHTML = TIPOS_PAINEL.map(([t]) => `<span>${esc(nomeCurto(t))}</span>`).join('');
  const ant = dias.filter((d) => d < diaPainel).pop(), prox = dias.find((d) => d > diaPainel);
  $('#dia-ant').disabled = ant == null; $('#dia-prox').disabled = prox == null && diaPainel >= hoje;
  $('#dia-ant').onclick = () => { if (ant != null) { diaPainel = ant; renderDiaPainel(); } };
  $('#dia-prox').onclick = () => { diaPainel = prox != null ? prox : hoje; renderDiaPainel(); };
}
function renderResumo() {
  renderDiaPainel();
  const P = calcularPainel();
  $('#meta-txt').textContent = fmtPct(META).replace(',0', '');
  $('#painel-kpis').innerHTML = `
    <div class="kpi"><small>Shimeji colhido</small><b>${kg1(P.shimejiKg)}</b> kg</div>
    <div class="kpi"><small>Shiitake colhido</small><b>${kg1(P.shiitakeKg)}</b> kg</div>
    <div class="kpi"><small>Lotes acima da meta</small><b>${P.acima} de ${P.total}</b></div>
    <div class="kpi"><small>Próximo descarte</small><b>${fmtDia(P.proxDesc)}</b></div>
    <div class="kpi largo"><small>Última pesagem</small><b>${fmtDia(P.ultima)}</b></div>`;
  $('#painel-legenda').innerHTML = TIPOS_PAINEL.map(([t, c]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join('');
  const maxSem = Math.max(1, ...P.semanas.map(([, v]) => Object.values(v).reduce((s, x) => s + x, 0)));
  $('#painel-semanas').innerHTML = P.semanas.length ? P.semanas.map(([k, v]) => {
    const tot = Object.values(v).reduce((s, x) => s + x, 0);
    return `<div class="sem"><span>${fmtDia(k).slice(0, 5)}</span><div class="sem-barra" style="width:${(tot / maxSem) * 100}%">${
      TIPOS_PAINEL.map(([t, c]) => v[t] ? `<span style="width:${(v[t] / tot) * 100}%;background:${c}" title="${esc(t)}: ${kg1(v[t])} kg"></span>` : '').join('')
    }</div><span class="tot">${kg1(tot)}</span></div>`;
  }).join('') + `<details><summary>Ver números por tipo</summary><table class="tabela"><thead><tr><th>Semana</th>${TIPOS_PAINEL.map(([t]) => `<th>${esc(t.replace('Shimeji ', ''))}</th>`).join('')}<th>Total</th></tr></thead><tbody>${
      P.semanas.map(([k, v]) => `<tr><td>${fmtDia(k).slice(0, 5)}</td>${TIPOS_PAINEL.map(([t]) => `<td>${kg1(v[t])}</td>`).join('')}<td><b>${kg1(Object.values(v).reduce((s, x) => s + x, 0))}</b></td></tr>`).join('')
    }</tbody></table></details>` : '<p class="vazio">Sem pesagens ainda.</p>';
  const conv = P.lotes.filter((x) => x.comp > 0);
  const escala = Math.max(META * 1.5, ...conv.map((x) => x.conv || 0));
  $('#painel-conversao').innerHTML = conv.length ? conv.map((x) => `
    <div class="conv ${x.conv >= META ? 'ok' : ''}"><span><b>${esc(x.cod)}</b></span>
      <div class="conv-barra"><span style="width:${Math.min(100, (x.conv / escala) * 100)}%"></span><i class="meta" style="left:${(META / escala) * 100}%"></i></div>
      <span class="pct">${fmtPct(x.conv)}</span></div>`).join('') : '<p class="vazio">Nenhum lote com composto.</p>';
  $('#painel-rodape').textContent = `Calculado no celular com os dados da última sincronização${E.ultimaSync ? ' (' + new Date(E.ultimaSync).toLocaleString('pt-BR') + ')' : ''}. Histórico até 13/12 vem da lousa.`;
}

/* ---------- ajustes ---------- */
function renderAjustes() {
  $('#a-url').value = E.cfg.url; $('#a-chave').value = E.cfg.chave; $('#a-peso-saco').value = pesoSaco(); $('#a-peso-bloco').value = pesoBloco(); renderCestasAjustes(); $('#a-letra').checked = !!E.cfg.letraGrande;
  preencherSelect($('#a-pessoa'), listas('pessoas'), E.cfg.pessoa, 'Escolha…');
  $('#a-status').textContent = (E.ultimaSync ? `Última sincronização: ${new Date(E.ultimaSync).toLocaleString('pt-BR')}` : 'Ainda não sincronizou.') + (E.ultimoErro ? ` Último erro: ${E.ultimoErro}` : '');
  $('#a-info').textContent = `${E.Lotes.length} lotes de Shimeji, ${E.Shiitake.length} de Shiitake, ${E.Colheitas.length} colheitas. ${pendentes()} aguardando envio. Perfil: ${E.papel === 'admin' ? 'administrador' : E.papel === 'equipe' ? 'equipe (só colheitas)' : 'ainda não sincronizou'}. Versão ${VERSAO}.`;
}
function linhaCesta(c = { nome: '', g: '' }) {
  const d = document.createElement('div'); d.className = 'cesta-linha';
  d.innerHTML = `<label>Nome<input class="cn" type="text" maxlength="30" placeholder="balde verde"></label>
    <label>Gramas<input class="cg" type="number" inputmode="numeric" min="1" step="1" placeholder="370"></label>
    <button type="button" title="remover">✕</button>`;
  $('.cn', d).value = c.nome; $('.cg', d).value = c.g;
  $('button', d).addEventListener('click', () => d.remove());
  $('#a-cestas').append(d);
}
function renderCestasAjustes() { $('#a-cestas').innerHTML = ''; cestas().forEach((c) => linhaCesta(c)); }
function lerCestasAjustes() {
  return $$('#a-cestas .cesta-linha').map((d) => ({ nome: $('.cn', d).value.trim(), g: Math.round(num($('.cg', d).value)) }))
    .filter((c) => c.nome && c.g > 0);
}
$('#btn-add-cesta').addEventListener('click', () => linhaCesta());
$('#form-ajustes').addEventListener('submit', (ev) => {
  ev.preventDefault();
  E.cfg = { url: $('#a-url').value.trim(), chave: $('#a-chave').value, pessoa: $('#a-pessoa').value, pesoSaco: num($('#a-peso-saco').value) || 8, pesoBloco: num($('#a-peso-bloco').value) || 2, cestas: lerCestasAjustes(), letraGrande: $('#a-letra').checked };
  aplicarLetra();
  salvar(); toast('Ajustes salvos'); sincronizar(true);
});
$('#btn-reset').addEventListener('click', () => {
  const p = pendentes();
  if (!confirm(p ? `ATENÇÃO: ${p} registros ainda não foram para a planilha e serão perdidos. Apagar mesmo?` : 'Apagar os dados deste celular?')) return;
  const cfg = E.cfg; E = estadoVazio(); E.cfg = cfg; salvar(); renderTudo(); sincronizar();
});

/* ---------- CSV ---------- */
function paraCSV(aba) {
  const cab = ESQUEMA[aba];
  const q = (v) => { const s = String(v ?? ''); return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '\ufeff' + [cab.join(','), ...E[aba].map((r) => cab.map((c) => q(r[c])).join(','))].join('\r\n');
}
$$('[data-exportar]').forEach((b) => b.addEventListener('click', () => {
  const aba = b.dataset.exportar;
  const blob = new Blob([paraCSV(aba)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `${aba.toLowerCase()}_${agora().data}.csv`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}));
function lerCSV(txt) {
  txt = txt.replace(/^\ufeff/, '');
  const prim = txt.split(/\r?\n/)[0];
  const sep = (prim.match(/;/g) || []).length > (prim.match(/,/g) || []).length ? ';' : ',';
  const linhas = []; let campo = '', linha = [], aspas = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (aspas) { if (ch === '"') { if (txt[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch; }
    else if (ch === '"') aspas = true;
    else if (ch === sep) { linha.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; linha.push(campo); linhas.push(linha); linha = []; campo = ''; }
    else campo += ch;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas.filter((l) => l.some((c) => c.trim() !== ''));
}
$('#a-importar').addEventListener('change', async (ev) => {
  const f = ev.target.files[0];
  if (!f) return;
  const linhas = lerCSV(await f.text());
  const cab = (linhas[0] || []).map((c) => c.trim());
  const aba = Object.keys(ESQUEMA).sort((a, b) => ESQUEMA[b].length - ESQUEMA[a].length).find((a) => ESQUEMA[a].every((c) => cab.includes(c)));
  const st = $('#a-importar-status');
  if (!aba) { st.textContent = 'Cabeçalhos não reconhecidos. Use os mesmos nomes de coluna da planilha.'; ev.target.value = ''; return; }
  if (aba !== 'Colheitas' && !ehAdmin()) { st.textContent = 'Só o administrador pode importar lotes.'; ev.target.value = ''; return; }
  let n = 0;
  for (const l of linhas.slice(1)) {
    const r = {}; ESQUEMA[aba].forEach((c) => { r[c] = (l[cab.indexOf(c)] ?? '').trim(); });
    if (aba === 'Colheitas' && !r.id) continue;
    if (aba !== 'Colheitas' && (!r.codigo_lote || !r.tipo)) continue;
    ['peso_g', 'quantidade'].forEach((c) => { if (c in r && r[c] !== '') r[c] = num(r[c]); });
    gravar(aba, r); n++;
  }
  salvar(); st.textContent = `${n} registros importados em ${aba}. Serão enviados à planilha na próxima sincronização.`;
  ev.target.value = ''; renderTudo(); sincronizar();
});

/* ---------- sincronização ---------- */
let sincronizando = false;
function atualizarSync(estado) {
  const p = pendentes();
  if (!estado && E.ultimoErro) estado = 'erro';
  const b = $('#btn-sync');
  b.className = 'sync ' + (estado || (p ? 'pend' : (E.ultimaSync ? 'ok' : '')));
  $('#sync-texto').textContent = estado === 'girando' ? 'enviando…' : estado === 'erro' ? (p ? `${p} pendente${p > 1 ? 's' : ''}` : (/chave|senha/i.test(E.ultimoErro || '') ? 'senha errada' : 'sem conexão')) : p ? `${p} pendente${p > 1 ? 's' : ''}` : E.cfg.url ? 'em dia' : 'configurar';
}
async function sincronizar(avisar) {
  if (sincronizando) return;
  if (!E.cfg.url) { atualizarSync(); if (avisar) toast('Configure o endereço do script em Ajustes', true); return; }
  if (!navigator.onLine) { atualizarSync('erro'); if (avisar) toast('Sem internet. Os dados ficam guardados no celular.', true); return; }
  sincronizando = true; atualizarSync('girando');
  const enviados = {}; const dados = {};
  for (const aba of Object.keys(ESQUEMA)) {
    const pend = E[aba].filter((r) => r._pend);
    enviados[aba] = new Map(pend.map((r) => [chave(aba, r), JSON.stringify(r)]));
    dados[aba] = pend.map((r) => { const o = {}; ESQUEMA[aba].forEach((c) => (o[c] = r[c] ?? '')); return o; });
  }
  try {
    const ctrl = new AbortController(); const to = setTimeout(() => ctrl.abort(), 45000);
    const resp = await fetch(E.cfg.url, { method: 'POST', body: JSON.stringify({ chave: E.cfg.chave, dados }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctrl.signal, redirect: 'follow' });
    clearTimeout(to);
    const txt = await resp.text();
    let j;
    try { j = JSON.parse(txt); } catch (x) {
      throw new Error(/accounts\.google|ServiceLogin|signin/i.test(txt) ? 'o script pediu login. Na implantação, "Quem pode acessar" deve ser "Qualquer pessoa"'
        : `resposta inesperada do script (HTTP ${resp.status}). Confira se a URL termina em /exec`);
    }
    if (!j.ok) throw new Error(j.erro || 'erro no servidor');
    E.papel = j.papel || 'admin'; // script antigo, sem perfis: tudo liberado
    // Planilha é a referência; mantém só o que foi criado/alterado durante o envio.
    for (const aba of Object.keys(ESQUEMA)) {
      const novos = E[aba].filter((r) => r._pend && enviados[aba].get(chave(aba, r)) !== JSON.stringify(r));
      const srv = (j.dados[aba] || []).map((r) => {
        ['data', 'data_aquisicao', 'data_choque_termico'].forEach((c) => { if (c in r) r[c] = normData(r[c]); });
        ['peso_g', 'quantidade'].forEach((c) => { if (c in r && r[c] !== '') r[c] = num(r[c]); });
        Object.keys(r).forEach((c) => { if (typeof r[c] !== 'number') r[c] = String(r[c]); });
        return r;
      });
      const mapa = new Map(srv.map((r) => [chave(aba, r), r]));
      novos.forEach((r) => mapa.set(chave(aba, r), r));
      E[aba] = [...mapa.values()];
    }
    if (j.dados.Listas) {
      E.listas = {};
      ['tipos', 'pessoas'].forEach((n) => { if (j.dados.Listas[n] && j.dados.Listas[n].length) E.listas[n] = j.dados.Listas[n]; });
      E.listas._linhas = j.dados.Listas._linhas || [];
    }
    if (Array.isArray(j.dados.Lousa)) E.Lousa = j.dados.Lousa.map((r) => ({ ...r, data: normData(r.data) }));
    E.ultimaSync = new Date().toISOString(); E.ultimoErro = '';
    salvar(); atualizarSync();
    if (avisar) toast('Sincronizado com a planilha ✓');
    if (pendentes()) setTimeout(() => sincronizar(), 500); // algo foi salvo durante o envio
  } catch (e) {
    atualizarSync('erro');
    const msg = e.name === 'AbortError' ? 'rede lenta' : e.name === 'TypeError' ? 'o script não respondeu (confira a URL /exec e o acesso "Qualquer pessoa")' : e.message;
    E.ultimoErro = msg; salvar();
    if (avisar) toast('Não sincronizou: ' + msg, true);
  } finally {
    sincronizando = false;
    renderTudo(true);
  }
}
$('#btn-sync').addEventListener('click', () => sincronizar(true));
window.addEventListener('online', () => sincronizar());
setInterval(() => { if (pendentes()) sincronizar(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });

/* ---------- inicialização ---------- */
const VERSAO = '1.7.0';
function renderTudo(semForm) {
  const ativa = $('.tela.ativa').id;
  if (ativa === 'tela-colheita') renderColheita();
  if (ativa === 'tela-lotes') renderLotes();
  if (ativa === 'tela-resumo') renderResumo();
  if (ativa === 'tela-ajustes' && !semForm) renderAjustes();
  if (ativa === 'tela-ajustes' && semForm) $('#a-status').textContent = E.ultimaSync ? `Última sincronização: ${new Date(E.ultimaSync).toLocaleString('pt-BR')}` : '';
  atualizarSync();
}
aplicarLetra();
limparFormLote();
if (!E.cfg.url) irPara('ajustes'); else renderTudo();
sincronizar();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
