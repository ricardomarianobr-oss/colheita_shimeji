/**
 * Sincronização do app "Colheita Shimeji" com a planilha "Controle de Produção Shimeji".
 *
 * Como instalar (uma vez só, pelo computador):
 *  1. Abra a planilha > Extensões > Apps Script.
 *  2. Apague o conteúdo do arquivo Código.gs e cole este arquivo inteiro.
 *  3. Troque as duas senhas abaixo:
 *       CHAVE_ADMIN = senha do Ricardo (cadastra e edita lotes)
 *       CHAVE       = senha da Tomoko e do Adilson (só colheitas e resumo)
 *  4. Implantar > Nova implantação > tipo "App da Web".
 *       Executar como: Eu  |  Quem pode acessar: Qualquer pessoa
 *  5. Autorize, copie a URL que termina em /exec e cole no app (aba Ajustes).
 *
 * Não renomeie os cabeçalhos das abas: o app depende deles.
 */

var CHAVE_ADMIN = 'troque-senha-admin';
var CHAVE = 'troque-senha-equipe';
var ABAS_ADMIN = ['Lotes', 'Shiitake']; // só a senha de administrador grava nessas abas

var ESQUEMA = {
  Lotes:     ['codigo_lote', 'data_aquisicao', 'fornecedor', 'tipo', 'quantidade', 'unidade', 'observacoes'],
  Shiitake:  ['codigo_lote', 'data_aquisicao', 'fornecedor', 'tipo', 'quantidade', 'unidade', 'observacoes', 'data_choque_termico'],
  Colheitas: ['id', 'data', 'hora', 'codigo_lote', 'tipo', 'peso_g', 'pesado_por', 'observacoes']
};

// Colunas guardadas como texto puro (evita o Sheets converter datas/horas).
var TEXTO = ['codigo_lote', 'hora', 'id', 'tipo', 'fornecedor', 'unidade', 'pesado_por', 'observacoes'];
// Colunas de data ficam como data de verdade (as fórmulas do Painel e da Conversao dependem disso).
var DATAS = ['data_aquisicao', 'data_choque_termico', 'data'];

function chaveDe(aba, reg) {
  if (aba !== 'Colheitas') return String(reg.codigo_lote) + '|' + String(reg.tipo);
  return String(reg.id);
}

function doGet(e) {
  return responder_(processar_({ chave: e.parameter.chave, acao: 'ler' }));
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return responder_({ ok: false, erro: 'JSON inválido' }); }
  return responder_(processar_(req));
}

function processar_(req) {
  var papel = !req ? null : req.chave === CHAVE_ADMIN ? 'admin' : req.chave === CHAVE ? 'equipe' : null;
  if (!papel) return { ok: false, erro: 'Senha incorreta' };
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var gravados = {};
    Object.keys(ESQUEMA).forEach(function (aba) {
      var sh = garantirAba_(ss, aba);
      var novos = (req.dados && req.dados[aba]) || [];
      if (papel !== 'admin' && ABAS_ADMIN.indexOf(aba) >= 0) novos = [];
      gravados[aba] = novos.length ? gravar_(sh, aba, novos) : 0;
    });
    var dados = {};
    Object.keys(ESQUEMA).forEach(function (aba) { dados[aba] = ler_(ss.getSheetByName(aba)); });
    dados.Listas = lerListas_(ss);
    dados.Lousa = lerLousa_(ss);
    return { ok: true, papel: papel, gravados: gravados, dados: dados, servidor_em: new Date().toISOString() };
  } finally {
    lock.releaseLock();
  }
}

function garantirAba_(ss, aba) {
  var sh = ss.getSheetByName(aba) || ss.insertSheet(aba);
  var cab = ESQUEMA[aba];
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var atuais = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  if (atuais.join('') === '') {
    sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
    sh.setFrozenRows(1);
    atuais = cab.slice();
  }
  // Acrescenta no fim qualquer cabeçalho que esteja faltando (nunca renomeia nem apaga).
  cab.forEach(function (c) {
    if (atuais.indexOf(c) < 0) {
      atuais.push(c);
      sh.getRange(1, atuais.length).setValue(c).setFontWeight('bold');
    }
  });
  if (sh.getMaxRows() < 2) sh.insertRowsAfter(1, 999);
  atuais.forEach(function (c, i) {
    if (TEXTO.indexOf(c) >= 0) sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
    if (DATAS.indexOf(c) >= 0) sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('dd/mm/yyyy');
  });
  return sh;
}

function cabecalhos_(sh) {
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
}

function gravar_(sh, aba, registros) {
  var cab = cabecalhos_(sh);
  var existentes = {};
  var n = sh.getLastRow();
  if (n > 1) {
    var vals = sh.getRange(2, 1, n - 1, cab.length).getValues();
    vals.forEach(function (linha, i) {
      var obj = {};
      cab.forEach(function (c, j) { obj[c] = linha[j]; });
      existentes[chaveDe(aba, obj)] = i + 2;
    });
  }
  var anexar = [];
  registros.forEach(function (r) {
    var linha = cab.map(function (c) {
      var v = r[c] === undefined || r[c] === null ? '' : r[c];
      if (DATAS.indexOf(c) >= 0) v = paraData_(v);
      return v;
    });
    var k = chaveDe(aba, r);
    if (existentes[k]) {
      sh.getRange(existentes[k], 1, 1, cab.length).setValues([linha]);
    } else {
      anexar.push(linha);
      existentes[k] = -1;
    }
  });
  if (anexar.length) sh.getRange(sh.getLastRow() + 1, 1, anexar.length, cab.length).setValues(anexar);
  return registros.length;
}

function ler_(sh) {
  var n = sh.getLastRow();
  if (n < 2) return [];
  var cab = cabecalhos_(sh);
  var tz = sh.getParent().getSpreadsheetTimeZone();
  return sh.getRange(2, 1, n - 1, cab.length).getValues()
    .filter(function (l) { return l.join('') !== ''; })
    .map(function (l) {
      var o = {};
      cab.forEach(function (c, j) {
        var v = l[j];
        if (v instanceof Date) {
          v = (c === 'hora') ? Utilities.formatDate(v, tz, 'HH:mm') : Utilities.formatDate(v, tz, 'yyyy-MM-dd');
        }
        o[c] = v;
      });
      return o;
    });
}

function lerListas_(ss) {
  var sh = ss.getSheetByName('Listas');
  var out = {};
  if (!sh || sh.getLastRow() < 1) return out;
  var vals = sh.getDataRange().getValues();
  var cab = vals[0].map(String);
  cab.forEach(function (c, j) {
    if (!c) return;
    out[c] = vals.slice(1).map(function (l) { return String(l[j]).trim(); }).filter(String);
  });
  // Linhas completas (mantém o alinhamento tipo x dias_ate_colheita x dias_producao).
  out._linhas = vals.slice(1).filter(function (l) { return String(l[0]).trim(); }).map(function (l) {
    var o = {};
    cab.forEach(function (c, j) { if (c) o[c] = String(l[j]).trim(); });
    return o;
  });
  return out;
}

// "2026-12-19" -> Date ao meio-dia (evita troca de dia por fuso). Outros valores passam direto.
function paraData_(v) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : v;
}

// Histórico da lousa (só leitura): data, tipo, peso_g.
function lerLousa_(ss) {
  var sh = ss.getSheetByName('Lousa');
  if (!sh) return [];
  return ler_(sh).map(function (r) { return { data: r.data, tipo: r.tipo, peso_g: r.peso_g }; })
    .filter(function (r) { return r.data && r.tipo; });
}

function responder_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
