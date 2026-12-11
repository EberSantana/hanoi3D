// Ambiente simulado do Google Apps Script (SpreadsheetApp, CacheService etc.) para testes.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function mockEnv() {
  const code = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
  const sheets = {};
  class Range {
    constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
    setValues(v) {
      if (v.length !== this.nr || v.some(row => row.length !== this.nc)) throw new Error('setValues: dimensões não conferem');
      v.forEach((row, i) => row.forEach((x, j) => { (this.sh.d[this.r - 1 + i] ||= [])[this.c - 1 + j] = x; })); return this;
    }
    setValue(x) { return this.setValues([[x]]); }
    getValues() {
      if (this.nr < 1) throw new Error('getRange: número de linhas deve ser ≥ 1');
      return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => (this.sh.d[this.r - 1 + i] || [])[this.c - 1 + j] ?? ''));
    }
    clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) if (this.sh.d[this.r - 1 + i]) this.sh.d[this.r - 1 + i][this.c - 1 + j] = ''; return this; }
    createTextFinder(t) { const vals = this.getValues(); return { matchEntireCell() { return this; }, findNext() { return vals.some(r => r.some(x => String(x) === t)) ? {} : null; } }; }
  }
  class Sheet {
    constructor(name) { this.name = name; this.d = []; }
    getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
    getLastRow() { let l = 0; this.d.forEach((row, i) => { if (row && row.some(x => x !== '' && x != null)) l = i + 1; }); return l; }
    appendRow(v) { this.d[this.getLastRow()] = v.slice(); }
    deleteRow(r) { this.d.splice(r - 1, 1); }
    setFrozenRows() {}
  }
  const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet(n)) };
  const store = {};
  const ctx = {
    console, Date, JSON, Math, Number, String, Object, Array, isFinite, RegExp,
    SpreadsheetApp: { openById: () => ss, flush() {} },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ s, setMimeType() { return JSON.parse(s); } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: k => store[k] ?? null, getAll: ks => Object.fromEntries(ks.filter(k => k in store).map(k => [k, store[k]])), put: (k, v) => { store[k] = v; }, remove: k => { delete store[k]; }, removeAll: ks => ks.forEach(k => delete store[k]) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(code + '\nthis.API={doGet,doPost,setup,Engine,config};', ctx);
  ctx.API.setup();
  const senha = ctx.API.config().senha_professor;
  const post = b => ctx.API.doPost({ postData: { contents: JSON.stringify(b) } });
  const get = p => ctx.API.doGet({ parameter: p || {} });
  const admin = (op, extra = {}) => post({ acao: 'admin', senha, op, ...extra });
  return { ctx, sheets, post, get, admin, senha, store, Engine: ctx.API.Engine };
}
