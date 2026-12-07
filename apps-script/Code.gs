/**
 * Backend do App Financeiro — Google Apps Script
 *
 * Cole este arquivo inteiro em Extensões > Apps Script da sua planilha.
 * Depois TROQUE o TOKEN abaixo por uma senha só sua (a mesma que você vai
 * digitar nos Ajustes do app). Veja o README do repositório para o passo a passo.
 */

const TOKEN = 'TROQUE-ESTA-SENHA';

const SHEET_NAME = 'Lancamentos';
const HEADERS = ['id', 'tipo', 'descricao', 'categoria', 'valor', 'data',
                 'status', 'parcela', 'totalParcelas', 'grupo', 'criadoEm'];

function doGet(e) {
  return handle_((e && e.parameter) || {});
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { /* corpo inválido */ }
  return handle_(body);
}

function handle_(req) {
  try {
    if (TOKEN === 'TROQUE-ESTA-SENHA') {
      return json_({ ok: false, error: 'Troque o TOKEN no código do Apps Script antes de usar.' });
    }
    if (String(req.token || '') !== TOKEN) {
      return json_({ ok: false, error: 'Senha (token) inválida.' });
    }
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const sh = sheet_();
      if (req.action === 'ping') return json_({ ok: true });
      if (req.action === 'list') return json_({ ok: true, items: readAll_(sh) });
      if (req.action === 'sync') {
        applyOps_(sh, req.ops || []);
        return json_({ ok: true, items: readAll_(sh) });
      }
      return json_({ ok: false, error: 'Ação desconhecida.' });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // coluna "data" como texto, para não virar data com fuso horário
    sh.getRange('F:F').setNumberFormat('@');
    sh.getRange('E:E').setNumberFormat('#,##0.00');
  }
  return sh;
}

function readAll_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  const tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  const values = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  return values
    .filter(r => r[0] !== '')
    .map(r => {
      const o = {};
      HEADERS.forEach((h, i) => {
        let v = r[i];
        if (v instanceof Date) v = Utilities.formatDate(v, tz, h === 'criadoEm' ? "yyyy-MM-dd'T'HH:mm:ss" : 'yyyy-MM-dd');
        o[h] = v;
      });
      o.valor = Number(o.valor) || 0;
      o.parcela = Number(o.parcela) || 0;
      o.totalParcelas = Number(o.totalParcelas) || 0;
      o.id = String(o.id);
      o.data = String(o.data);
      return o;
    });
}

function applyOps_(sh, ops) {
  if (!ops.length) return;
  const last = sh.getLastRow();
  const ids = last >= 2 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0])) : [];
  const rowOf = {};
  ids.forEach((id, i) => { rowOf[id] = i + 2; });

  const toAppend = [];
  const appendIdx = {};
  const toDelete = {};

  ops.forEach(op => {
    if (op.op === 'upsert' && op.item && op.item.id) {
      const id = String(op.item.id);
      const row = HEADERS.map(h => op.item[h] === undefined || op.item[h] === null ? '' : op.item[h]);
      delete toDelete[id];
      if (rowOf[id]) {
        sh.getRange(rowOf[id], 1, 1, HEADERS.length).setValues([row]);
      } else if (appendIdx[id] !== undefined) {
        toAppend[appendIdx[id]] = row;
      } else {
        appendIdx[id] = toAppend.length;
        toAppend.push(row);
      }
    } else if (op.op === 'delete' && op.id) {
      const id = String(op.id);
      if (appendIdx[id] !== undefined) { toAppend[appendIdx[id]] = null; delete appendIdx[id]; }
      if (rowOf[id]) toDelete[id] = rowOf[id];
    }
  });

  const rows = toAppend.filter(Boolean);
  if (rows.length) {
    const start = sh.getLastRow() + 1;
    sh.getRange(start, 6, rows.length, 1).setNumberFormat('@');
    sh.getRange(start, 1, rows.length, HEADERS.length).setValues(rows);
  }
  Object.keys(toDelete).map(k => toDelete[k]).sort((a, b) => b - a)
    .forEach(r => sh.deleteRow(r));
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/** Rode esta função uma vez pelo editor para criar a aba e autorizar o script. */
function setup() {
  sheet_();
}
