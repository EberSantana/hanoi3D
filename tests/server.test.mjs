// Testes do servidor Apps Script (Code.gs) com uma planilha simulada em memória.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');

function mockEnv() {
  const sheets = {};
  class Range {
    constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
    setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { (this.sh.d[this.r - 1 + i] ||= [])[this.c - 1 + j] = x; })); return this; }
    getValues() { return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => (this.sh.d[this.r - 1 + i] || [])[this.c - 1 + j] ?? '')); }
    clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) if (this.sh.d[this.r - 1 + i]) this.sh.d[this.r - 1 + i][this.c - 1 + j] = ''; return this; }
    createTextFinder(t) { const vals = this.getValues(); return { matchEntireCell() { return this; }, findNext() { return vals.some(r => r.some(x => String(x) === t)) ? {} : null; } }; }
  }
  class Sheet {
    constructor(name) { this.name = name; this.d = []; }
    getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
    getLastRow() { let l = 0; this.d.forEach((row, i) => { if (row && row.some(x => x !== '' && x != null)) l = i + 1; }); return l; }
    appendRow(v) { this.d[this.getLastRow()] = v.slice(); }
    setFrozenRows() {}
  }
  const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet(n)) };
  const store = {};
  const ctx = {
    console, Date, JSON, Math, Number, String, Object, Array, isFinite, RegExp,
    SpreadsheetApp: { openById: () => ss, flush() {} },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ s, setMimeType() { return JSON.parse(s); } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: k => store[k] ?? null, put: (k, v) => { store[k] = v; }, remove: k => { delete store[k]; }, removeAll: ks => ks.forEach(k => delete store[k]) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(code + '\nthis.API={doGet,doPost,setup,Engine};', ctx);
  const post = b => ctx.API.doPost({ postData: { contents: JSON.stringify(b) } });
  const get = p => ctx.API.doGet({ parameter: p || {} });
  return { ctx, sheets, post, get, Engine: ctx.API.Engine };
}

const solucao = (E, n) => { const p = E.init(n), l = []; for (let m; (m = E.next(p, n));) { E.apply(p, m[0], m[1]); l.push('' + m[0] + m[1]); } return l.join(','); };
const base = (E, n, extra = {}) => ({ acao: 'registrar', codigo: 'HANOI2027', nome: 'Ana Souza', turma: '2º Info', cid: 'c1', n, log: solucao(E, n), tempo: 2 ** n, err: 0, dic: 0, rein: 0, id: 'id-' + Math.random(), ...extra });

test('setup cria as abas Config, Tentativas e Ranking', () => {
  const { ctx, sheets } = mockEnv();
  assert.equal(ctx.API.setup(), 'Planilha pronta.');
  assert.deepEqual(Object.keys(sheets).sort(), ['Config', 'Ranking', 'Tentativas']);
  assert.equal(sheets.Config.d[1][0], 'codigo');
});

test('validar código: correto (sem diferenciar maiúsculas/espaços) e incorreto', () => {
  const { post } = mockEnv();
  assert.equal(post({ acao: 'validar', codigo: ' hanoi2027 ' }).ok, true);
  assert.equal(post({ acao: 'validar', codigo: 'HANOI2026' }).ok, false);
  assert.equal(post({ acao: 'validar', codigo: '' }).ok, false);
});

test('registrar partida perfeita em todas as fases: pontos recalculados no servidor', () => {
  const { post, get, Engine } = mockEnv();
  let total = 0;
  for (const n of [3, 4, 5, 6, 7, 8]) {
    const r = post(base(Engine, n, { tempo: (2 ** n - 1) * 0.4 }));
    assert.equal(r.ok, true, r.msg);
    assert.equal(r.pts, 1000 * (n - 2));
    assert.equal(r.recorde, true);
    total += r.pts;
  }
  const rk = get({ acao: 'ranking' });
  assert.equal(rk.rows.length, 1);
  assert.equal(rk.rows[0].total, total);
});

test('pontuação enviada pelo navegador é ignorada', () => {
  const { post, Engine } = mockEnv();
  const r = post({ ...base(Engine, 3, { tempo: 30 }), pts: 999999 });
  assert.equal(r.pts, Engine.pts(3, 7, 30, 0, 0, 0));
});

test('recusa: código errado, fase inválida, torre incompleta, movimento ilegal, desfazer forjado', () => {
  const { post, Engine } = mockEnv();
  assert.match(post(base(Engine, 3, { codigo: 'X' })).msg, /Código/);
  for (const n of [2, 9, 0, -1, 3.5, 'x', null, 1e9]) assert.equal(post(base(Engine, 3, { n })).ok, false, `n=${n}`);
  assert.match(post(base(Engine, 3, { log: '02,01' })).msg, /não foi concluída/);
  assert.match(post(base(Engine, 3, { log: '01,01,' + solucao(Engine, 3) })).msg, /inválida/);
  assert.match(post(base(Engine, 3, { log: 'u20,' + solucao(Engine, 3) })).msg, /inválida/);
});

test('recusa: tempo impossível ou absurdo e telemetria negativa', () => {
  const { post, Engine } = mockEnv();
  assert.match(post(base(Engine, 8, { tempo: 10 })).msg, /Tempo/, '255 movimentos em 10 s');
  assert.match(post(base(Engine, 3, { tempo: -1 })).msg, /Tempo/);
  assert.match(post(base(Engine, 3, { tempo: 'abc' })).msg, /Tempo/);
  assert.match(post(base(Engine, 3, { tempo: 99999 })).msg, /Tempo/);
  assert.match(post(base(Engine, 3, { err: -5 })).msg, /Telemetria/);
  assert.match(post(base(Engine, 3, { dic: 1.5 })).msg, /Telemetria/);
});

test('nome curto recusado; fórmulas e controles no nome são neutralizados na planilha', () => {
  const { post, sheets, get, Engine } = mockEnv();
  assert.equal(post(base(Engine, 3, { nome: 'Al' })).ok, false);
  const r = post(base(Engine, 3, { nome: '=IMPORTXML("http://x")', turma: '+1\n\tA' }));
  assert.equal(r.ok, true);
  const row = sheets.Tentativas.d[1];
  assert.ok(String(row[2]).startsWith("'="), 'nome vira texto');
  assert.ok(String(row[3]).startsWith("'+"), 'turma vira texto');
  assert.ok(String(row[14]).startsWith("'"), 'log salvo como texto');
  assert.equal(get().rows[0].nome, '=IMPORTXML("http://x")', 'ranking devolve o nome original sem apóstrofo');
});

test('envio repetido (mesmo id) não duplica a linha', () => {
  const { post, sheets, Engine } = mockEnv();
  const b = base(Engine, 4, { id: 'fixo' });
  post(b); const r2 = post(b);
  assert.equal(r2.duplicado, true);
  assert.equal(sheets.Tentativas.getLastRow(), 2);
});

test('ranking: melhor marca por fase, soma total, mesma pessoa agrupada, desempate por tempo', () => {
  const { post, get, sheets, Engine } = mockEnv();
  post(base(Engine, 3, { tempo: 60 }));                          // pior
  const r = post(base(Engine, 3, { tempo: 5, nome: '  ana  SOUZA ' })); // mesma pessoa, melhor
  assert.equal(r.recorde, true);
  const r3 = post(base(Engine, 3, { tempo: 90 }));
  assert.equal(r3.recorde, false);
  assert.equal(r3.melhor, 1000);
  post(base(Engine, 3, { nome: 'Bruno Lima', tempo: 5 }));
  post(base(Engine, 3, { nome: 'Carla Dias', tempo: 6 }));
  const rows = get().rows;
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(r => r.total), [1000, 1000, 1000]);
  assert.equal(rows[2].nome, 'Carla Dias', 'empate: quem fez em menos tempo fica à frente');
  assert.equal(sheets.Ranking.d[1][0], 1, 'aba Ranking preenchida');
  assert.equal(sheets.Ranking.getLastRow(), 4);
});

test('campeonato encerrado recusa novos envios', () => {
  const { post, ctx, sheets, Engine } = mockEnv();
  ctx.API.setup();
  sheets.Config.d[3][1] = 'NÃO';
  ctx.CacheService.getScriptCache().removeAll(['config']);
  assert.match(post(base(Engine, 3)).msg, /encerrado/);
});

test('requisições malformadas não quebram o servidor', () => {
  const { ctx, get } = mockEnv();
  assert.equal(ctx.API.doPost({ postData: { contents: '{x' } }).ok, false);
  assert.equal(ctx.API.doPost({ postData: { contents: '{"acao":"apagar"}' } }).ok, false);
  assert.equal(get({ acao: 'qualquer' }).ok, false);
  assert.equal(get({ acao: 'ping' }).ok, true);
  assert.deepEqual(get().rows, []);
});

test('motor do servidor é idêntico ao do jogo', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const eng = html.split('/*ENGINE*/')[1].split('/*/ENGINE*/')[0].trim();
  assert.ok(code.includes(eng));
});
