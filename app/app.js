'use strict';

/* ================= Estado e armazenamento local ================= */
const LS = { items: 'fin.items', queue: 'fin.queue', settings: 'fin.settings' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

let items = load(LS.items, []);
let queue = load(LS.queue, []);
let settings = load(LS.settings, { url: '', token: '' });
let syncState = 'idle'; // idle | busy | error
let lastError = '';
let viewMonth = monthKey(todayStr());
let editing = null;

/* ================= Utilitários ================= */
const $ = s => document.querySelector(s);
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const money = v => brl.format(v || 0);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function monthKey(dateStr) { return String(dateStr).slice(0, 7); }
function addMonths(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(y, m - 1 + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d, last));
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
}
function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  const s = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function fmtDate(s) { const [y, m, d] = s.split('-'); return `${d}/${m}`; }
function parseMoney(s) {
  s = String(s).replace(/[R$\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const v = Number(s);
  return isFinite(v) ? Math.round(v * 100) / 100 : NaN;
}
function round2(v) { return Math.round(v * 100) / 100; }
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
}

/* ================= Operações (fila offline) ================= */
function applyOp(list, op) {
  if (op.op === 'upsert') {
    const i = list.findIndex(x => x.id === op.item.id);
    if (i >= 0) list[i] = op.item; else list.push(op.item);
  } else if (op.op === 'delete') {
    const i = list.findIndex(x => x.id === op.id);
    if (i >= 0) list.splice(i, 1);
  }
  return list;
}
function commit(ops) {
  ops.forEach(op => { applyOp(items, op); queue.push(op); });
  save(LS.items, items); save(LS.queue, queue);
  render();
  sync();
}

/* ================= Sincronização com Google Sheets ================= */
async function api(payload) {
  const res = await fetch(settings.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // evita preflight CORS
    body: JSON.stringify({ token: settings.token, ...payload }),
    redirect: 'follow'
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Erro no servidor');
  return data;
}

async function sync() {
  if (!settings.url || syncState === 'busy') return;
  syncState = 'busy'; updateSyncUi();
  const sent = queue.length;
  try {
    const data = await api({ action: 'sync', ops: queue.slice(0, sent) });
    queue = queue.slice(sent);
    // reaplica o que foi feito enquanto a requisição estava em andamento
    items = queue.reduce(applyOp, data.items || []);
    save(LS.items, items); save(LS.queue, queue);
    syncState = 'idle'; lastError = '';
    render();
    if (queue.length) setTimeout(sync, 0);
  } catch (e) {
    syncState = 'error'; lastError = e.message || String(e);
  }
  updateSyncUi();
}

function updateSyncUi() {
  const dot = $('#syncDot');
  dot.className = '';
  if (syncState === 'busy') dot.classList.add('busy');
  if (!settings.url || queue.length) dot.classList.add('pending');
  if (syncState === 'error') dot.classList.add('error');
  let txt;
  if (!settings.url) txt = 'Planilha não conectada — dados só neste aparelho.';
  else if (syncState === 'busy') txt = 'Sincronizando…';
  else if (syncState === 'error') txt = `Erro ao sincronizar: ${lastError}`;
  else txt = queue.length ? `${queue.length} alteração(ões) aguardando envio.` : 'Tudo sincronizado com a planilha.';
  $('#statusText').textContent = txt;
}

/* ================= Renderização ================= */
function itemRow(it) {
  const today = todayStr();
  const isIn = it.tipo === 'receita';
  const done = it.status === 'pago';
  const late = !done && it.data < today;
  const parc = it.totalParcelas > 1 ? ` · ${it.parcela}/${it.totalParcelas}` : '';
  const st = done ? (isIn ? 'recebido' : 'pago') : (late ? 'atrasado' : (isIn ? 'a receber' : 'a pagar'));
  return `<li class="${done ? 'done' : ''} ${late ? 'late' : ''}" data-id="${esc(it.id)}">
    <button class="paid ${done ? 'on' : ''}" data-toggle="${esc(it.id)}" aria-label="Marcar como ${isIn ? 'recebido' : 'pago'}">${done ? '✓' : ''}</button>
    <div class="info"><div class="d">${esc(it.descricao)}</div>
      <small>${fmtDate(it.data)}${it.categoria ? ' · ' + esc(it.categoria) : ''}${parc} · <span class="st">${st}</span></small></div>
    <div class="v ${isIn ? 'in' : 'out'}">${isIn ? '+' : '−'} ${money(it.valor)}</div>
  </li>`;
}

function renderMonth() {
  $('#monthLabel').textContent = monthLabel(viewMonth);
  const list = items.filter(x => monthKey(x.data) === viewMonth)
    .sort((a, b) => a.data.localeCompare(b.data) || a.descricao.localeCompare(b.descricao));
  const sum = (arr) => round2(arr.reduce((s, x) => s + (Number(x.valor) || 0), 0));
  const ins = list.filter(x => x.tipo === 'receita'), outs = list.filter(x => x.tipo === 'despesa');
  const inT = sum(ins), outT = sum(outs);
  const inPaid = sum(ins.filter(x => x.status === 'pago')), outPaid = sum(outs.filter(x => x.status === 'pago'));
  $('#sumIn').textContent = money(inT);
  $('#sumInPend').textContent = `a receber: ${money(inT - inPaid)}`;
  $('#sumOut').textContent = money(outT);
  $('#sumOutPend').textContent = `a pagar: ${money(outT - outPaid)}`;
  const bal = round2(inT - outT);
  $('#sumBal').textContent = money(bal);
  $('#sumBal').className = bal < 0 ? 'neg' : 'pos';
  $('#sumBalReal').textContent = `já realizado (recebido − pago): ${money(inPaid - outPaid)}`;

  renderFlowChart();
  renderCategoryChart(outs, outT);

  $('#monthList').innerHTML = list.map(it => itemRow(it)).join('');
}

/* ---------- Gráfico: entradas x saídas (6 meses até o mês exibido) ---------- */
function monthTotals(key) {
  let inT = 0, outT = 0;
  items.forEach(x => {
    if (monthKey(x.data) !== key) return;
    if (x.tipo === 'receita') inT += Number(x.valor) || 0; else outT += Number(x.valor) || 0;
  });
  return { key, inT: round2(inT), outT: round2(outT) };
}
function shortMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '') + '/' + String(y).slice(2);
}
function compact(v) {
  if (v >= 1e6) return (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi';
  if (v >= 1e3) return (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil';
  return String(Math.round(v));
}
function niceMax(v) {
  if (v <= 0) return 100;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const f of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (f * p >= v) return f * p;
  return 10 * p;
}
function barPath(x, y, w, h) { // barra com topo arredondado (4px) apoiada na base
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function renderFlowChart() {
  const months = [];
  for (let i = 5; i >= 0; i--) months.push(monthTotals(monthKey(addMonths(viewMonth + '-01', -i))));
  const W = 340, H = 170, L = 44, R = 6, T = 8, B = 22;
  const pw = W - L - R, ph = H - T - B;
  const max = niceMax(Math.max(...months.map(m => Math.max(m.inT, m.outT))));
  const y = v => T + ph - (v / max) * ph;
  const slot = pw / months.length, bw = Math.min(16, (slot - 14) / 2);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Entradas e saídas dos últimos 6 meses">`;
  [0, 0.5, 1].forEach(f => {
    const yy = y(max * f);
    svg += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="grid${f === 0 ? ' base' : ''}"/>`;
    svg += `<text x="${L - 6}" y="${yy + 4}" text-anchor="end" class="tick">${compact(max * f)}</text>`;
  });
  months.forEach((m, i) => {
    const cx = L + slot * i + slot / 2;
    const sel = m.key === viewMonth;
    svg += `<g class="mgrp${sel ? ' sel' : ''}" data-month="${m.key}">`;
    svg += `<rect x="${L + slot * i}" y="${T}" width="${slot}" height="${ph + B}" class="hit"/>`;
    svg += `<path d="${barPath(cx - bw - 1, y(m.inT), bw, T + ph - y(m.inT))}" class="b-in"/>`;
    svg += `<path d="${barPath(cx + 1, y(m.outT), bw, T + ph - y(m.outT))}" class="b-out"/>`;
    svg += `<text x="${cx}" y="${H - 6}" text-anchor="middle" class="tick${sel ? ' strong' : ''}">${shortMonth(m.key)}</text>`;
    svg += `<title>${shortMonth(m.key)}: entradas ${money(m.inT)}, saídas ${money(m.outT)}</title></g>`;
  });
  svg += '</svg>';
  $('#flowChart').innerHTML = svg;
  const cur = months[months.length - 1];
  const bal = round2(cur.inT - cur.outT);
  $('#flowInfo').innerHTML = `${esc(monthLabel(cur.key))}: entradas <b>${money(cur.inT)}</b> · saídas <b>${money(cur.outT)}</b> · saldo <b class="${bal < 0 ? 'neg' : 'pos'}">${money(bal)}</b><br>Toque em um mês do gráfico para ver o resumo dele.`;
}

/* ---------- Gráfico: gastos por categoria ---------- */
function renderCategoryChart(outs, outT) {
  const cats = {};
  outs.forEach(x => { const c = x.categoria || 'Sem categoria'; cats[c] = (cats[c] || 0) + Number(x.valor); });
  let entries = Object.entries(cats).sort((a, b) => b[1] - a[1]);
  if (entries.length > 7) {
    const rest = entries.slice(6).reduce((s, e) => s + e[1], 0);
    entries = entries.slice(0, 6).concat([['Outras', rest]]);
  }
  const top = entries.length ? entries[0][1] : 0;
  $('#catBox').innerHTML = entries.length ? '<div class="chart-head"><b>Gastos por categoria</b><span class="hint">% das despesas do mês</span></div>' +
    entries.map(([c, v]) => {
      const pct = outT ? v / outT * 100 : 0;
      return `<div class="bar"><div class="lbl"><span>${esc(c)}</span><span>${money(v)} <small>${pct.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%</small></span></div>
      <div class="track"><div class="fill" style="width:${top ? (v / top * 100).toFixed(1) : 0}%"></div></div></div>`;
    }).join('') : '';
}

function renderFuture() {
  const today = todayStr();
  const startMonth = monthKey(today);
  const pend = items.filter(x => x.tipo === 'despesa' && x.status !== 'pago')
    .sort((a, b) => a.data.localeCompare(b.data));
  $('#futTotal').textContent = money(pend.reduce((s, x) => s + Number(x.valor), 0));

  // parcelamentos em aberto
  const groups = {};
  items.filter(x => x.grupo && x.totalParcelas > 1 && x.tipo === 'despesa').forEach(x => {
    const g = groups[x.grupo] ||= { descricao: x.descricao, total: x.totalParcelas, abertas: 0, restante: 0, prox: null };
    if (x.status !== 'pago') {
      g.abertas++; g.restante += Number(x.valor);
      if (!g.prox || x.data < g.prox) g.prox = x.data;
    }
  });
  const open = Object.values(groups).filter(g => g.abertas > 0).sort((a, b) => a.prox.localeCompare(b.prox));
  $('#parcList').innerHTML = open.map(g => `<li><div class="info"><div class="d">${esc(g.descricao)}</div>
    <small>${g.abertas} de ${g.total} em aberto · próxima ${fmtDate(g.prox)}</small></div>
    <div class="v out">${money(g.restante)}</div></li>`).join('');

  const byMonth = {};
  pend.forEach(x => {
    const k = monthKey(x.data) < startMonth ? 'atrasadas' : monthKey(x.data);
    (byMonth[k] ||= []).push(x);
  });
  const keys = Object.keys(byMonth).sort((a, b) => a === 'atrasadas' ? -1 : b === 'atrasadas' ? 1 : a.localeCompare(b));
  $('#futMonths').innerHTML = keys.length ? keys.map(k => `<div class="month-block">
    <h3><span>${k === 'atrasadas' ? '⚠️ Atrasadas' : monthLabel(k)}</span><span class="neg">${money(byMonth[k].reduce((s, x) => s + Number(x.valor), 0))}</span></h3>
    <ul class="list">${byMonth[k].map(it => itemRow(it)).join('')}</ul></div>`).join('')
    : '<ul class="list"></ul>';
}

function renderCategories() {
  const cats = [...new Set(items.map(x => x.categoria).filter(Boolean))].sort();
  $('#catList').innerHTML = cats.map(c => `<option value="${esc(c)}">`).join('');
}

function render() {
  renderMonth(); renderFuture(); renderCategories(); updateSyncUi();
}

/* ================= Navegação ================= */
const titles = { mes: 'Resumo do mês', futuro: 'Dívidas futuras', ajustes: 'Ajustes' };
document.querySelectorAll('.tabbar button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.tabbar button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + b.dataset.view));
  $('#title').textContent = titles[b.dataset.view];
  $('#fab').hidden = b.dataset.view === 'ajustes';
  window.scrollTo(0, 0);
}));
$('#prevMonth').onclick = () => { viewMonth = monthKey(addMonths(viewMonth + '-01', -1)); renderMonth(); };
$('#nextMonth').onclick = () => { viewMonth = monthKey(addMonths(viewMonth + '-01', 1)); renderMonth(); };
$('#syncBtn').onclick = () => { if (!settings.url) toast('Conecte a planilha em Ajustes.'); sync(); };
$('#syncNow').onclick = () => sync();
$('#flowChart').addEventListener('click', e => {
  const g = e.target.closest('[data-month]');
  if (g && g.dataset.month !== viewMonth) { viewMonth = g.dataset.month; renderMonth(); }
});

/* ================= Lista: marcar pago / editar ================= */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-toggle]');
  if (t) {
    const it = items.find(x => x.id === t.dataset.toggle);
    if (it) commit([{ op: 'upsert', item: { ...it, status: it.status === 'pago' ? 'pendente' : 'pago' } }]);
    return;
  }
  const li = e.target.closest('li[data-id]');
  if (li) { const it = items.find(x => x.id === li.dataset.id); if (it) openEntry(it); }
});

/* ================= Formulário de lançamento ================= */
const dlg = $('#entryDialog'), form = $('#entryForm');

function updateFormHints() {
  const rep = form.repeticao.value, n = Number(form.qtd.value) || 0, v = parseMoney(form.valor.value);
  $('#qtdBox').hidden = rep === 'unica';
  const isIn = form.tipo.value === 'receita';
  $('#pagoLabel').textContent = isIn ? 'Já recebi' : 'Já está pago';
  let hint = '';
  if (rep === 'parcelada' && n >= 2 && v > 0) hint = `${n}x de ${money(v / n)} (total ${money(v)}). Só a 1ª parcela será marcada como paga.`;
  if (rep === 'mensal' && n >= 2 && v > 0) hint = `${money(v)} por mês durante ${n} meses (total ${money(v * n)}). Só o 1º mês será marcado como pago.`;
  $('#repeatHint').textContent = hint;
}
form.addEventListener('input', updateFormHints);

function openEntry(it = null) {
  editing = it;
  form.reset();
  $('#entryTitle').textContent = it ? 'Editar lançamento' : 'Novo lançamento';
  $('#deleteBtn').hidden = !it;
  $('#repeatBox').hidden = !!it;
  if (it) {
    form.tipo.value = it.tipo;
    form.descricao.value = it.descricao;
    form.valor.value = String(it.valor).replace('.', ',');
    form.data.value = it.data;
    form.categoria.value = it.categoria || '';
    form.pago.checked = it.status === 'pago';
  } else {
    const t = todayStr();
    form.data.value = monthKey(t) === viewMonth ? t : viewMonth + '-01';
  }
  updateFormHints();
  dlg.showModal();
  if (!it) setTimeout(() => form.descricao.focus(), 50);
}
$('#fab').onclick = () => openEntry();
$('#cancelBtn').onclick = () => dlg.close();

form.addEventListener('submit', e => {
  e.preventDefault();
  const valor = parseMoney(form.valor.value);
  if (!(valor > 0)) { toast('Informe um valor válido.'); return; }
  const base = {
    tipo: form.tipo.value,
    descricao: form.descricao.value.trim(),
    categoria: form.categoria.value.trim(),
    data: form.data.value,
    status: form.pago.checked ? 'pago' : 'pendente'
  };
  if (editing) {
    commit([{ op: 'upsert', item: { ...editing, ...base, valor } }]);
  } else {
    const rep = form.repeticao.value;
    const n = rep === 'unica' ? 1 : Math.max(2, Math.min(120, Number(form.qtd.value) || 2));
    const grupo = n > 1 ? uid() : '';
    const cents = Math.round(valor * 100);
    const ops = [];
    for (let i = 0; i < n; i++) {
      let v = valor;
      if (rep === 'parcelada') v = (Math.floor(cents / n) + (i === 0 ? cents % n : 0)) / 100;
      ops.push({ op: 'upsert', item: {
        id: uid(), ...base, valor: v, data: addMonths(base.data, i),
        status: i === 0 ? base.status : 'pendente',
        parcela: n > 1 ? i + 1 : '', totalParcelas: n > 1 ? n : '', grupo,
        criadoEm: new Date().toISOString()
      }});
    }
    commit(ops);
    toast(n > 1 ? `${n} lançamentos criados.` : 'Lançamento salvo.');
  }
  dlg.close();
});

$('#deleteBtn').onclick = () => {
  const it = editing;
  if (!it) return;
  if (!it.grupo) {
    if (confirm(`Excluir "${it.descricao}"?`)) { commit([{ op: 'delete', id: it.id }]); dlg.close(); }
    return;
  }
  const dd = $('#deleteDialog');
  dd.returnValue = '';
  dd.onclose = () => {
    const mode = dd.returnValue;
    if (!['one', 'future', 'all'].includes(mode)) return;
    const series = items.filter(x => x.grupo === it.grupo);
    const del = mode === 'one' ? [it] : mode === 'future' ? series.filter(x => x.data >= it.data) : series;
    commit(del.map(x => ({ op: 'delete', id: x.id })));
    dlg.close();
    toast(`${del.length} lançamento(s) excluído(s).`);
  };
  dd.showModal();
};

/* ================= Ajustes ================= */
$('#setUrl').value = settings.url;
$('#setToken').value = settings.token;
$('#settingsForm').addEventListener('submit', async e => {
  e.preventDefault();
  const url = $('#setUrl').value.trim(), token = $('#setToken').value;
  const msg = $('#setMsg');
  if (url && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) {
    msg.textContent = 'A URL deve começar com https://script.google.com/ e terminar em /exec.'; return;
  }
  settings = { url, token }; save(LS.settings, settings);
  if (!url) { msg.textContent = 'Desconectado. Os dados ficam só neste aparelho.'; updateSyncUi(); return; }
  msg.textContent = 'Testando conexão…';
  try {
    await api({ action: 'ping' });
    msg.textContent = '✅ Conectado! Sincronizando…';
    syncState = 'idle';
    await sync();
    msg.textContent = syncState === 'error' ? `❌ ${lastError}` : '✅ Conectado e sincronizado.';
  } catch (err) {
    msg.textContent = `❌ Não foi possível conectar: ${err.message}`;
  }
});

$('#exportCsv').onclick = () => {
  const cols = ['data', 'tipo', 'descricao', 'categoria', 'valor', 'status', 'parcela', 'totalParcelas'];
  const rows = [cols.join(';')].concat([...items].sort((a, b) => a.data.localeCompare(b.data))
    .map(x => cols.map(c => `"${String(c === 'valor' ? String(x[c]).replace('.', ',') : x[c] ?? '').replace(/"/g, '""')}"`).join(';')));
  const blob = new Blob(['﻿' + rows.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `financas-${todayStr()}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/* ================= Início ================= */
render();
sync();
window.addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
