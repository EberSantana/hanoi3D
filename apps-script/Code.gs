/**
 * Hanói 3D — servidor do campeonato (Google Apps Script + Google Sheets)
 * Prof. Eber Santana · IFS Campus Tobias Barreto
 *
 * Abas criadas automaticamente na planilha:
 *   Config      — código do campeonato, nome e se está aberto
 *   Tentativas  — todas as partidas oficiais validadas (com o log de movimentos)
 *   Ranking     — melhor marca de cada competidor por fase, recalculada a cada envio
 *
 * Segurança: o servidor NÃO confia na pontuação enviada pelo navegador.
 * Ele repete a partida movimento a movimento com o mesmo motor do jogo,
 * confere se a torre foi concluída e recalcula os pontos.
 *
 * ARQUIVO GERADO por tools/build_gas.py — edite Code.template.gs.
 */
const SHEET_ID = '1mnSHH4GPM7WLbfdL-o3YDxWqU6c1AATDqQVsGFsf4-M';
const FASES = [3, 4, 5, 6, 7, 8];
const SEG_MIN_POR_MOV = 0.3;   // tempo mínimo plausível por movimento (animação do jogo ≈ 0,4 s)
const CAB_TENT = ['Data/hora', 'Chave do jogador', 'Nome', 'Turma', 'Fase (discos)', 'Movimentos', 'Desfazer', 'Tempo (s)', 'Erros', 'Dicas', 'Reinícios', 'Pontos', 'Cliente', 'ID do envio', 'Log de movimentos'];
const CAB_RANK = ['Posição', 'Nome', 'Turma', '3 discos', '4 discos', '5 discos', '6 discos', '7 discos', '8 discos', 'Total', 'Tempo somado (s)', 'Última partida'];
const CONFIG_PADRAO = [['codigo', 'HANOI2027'], ['nome', 'Campeonato de Torre de Hanói 2027 · IFS Tobias Barreto'], ['aberto', 'SIM']];

/* ---- motor do jogo (copiado de index.html) ---- */
const Engine=(()=>{
 const min=n=>2**n-1;
 const init=n=>{const p=[[],[],[]];for(let k=n;k>=1;k--)p[0].push(k);return p};
 const top=s=>s[s.length-1];
 const valid=(p,a,b)=>Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&a<3&&b>=0&&b<3&&a!==b&&p[a].length>0&&(p[b].length===0||top(p[b])>top(p[a]));
 const apply=(p,a,b)=>{if(!valid(p,a,b))return false;p[b].push(p[a].pop());return true};
 const where=(p,k)=>p.findIndex(s=>s.includes(k));
 const nx=(p,k,t)=>{for(;k>=1;k--){const w=where(p,k);if(w!==t)return nx(p,k-1,3-w-t)||[w,t]}return null};
 const next=(p,n)=>nx(p,n,2);
 const solved=(p,n)=>p[2].length===n&&p[0].length===0&&p[1].length===0;
 const pts=(n,mov,t,err,dic,und)=>{
  const m=min(n),ef=mov>0?Math.min(1,m/mov):1,alvo=m*1.5+5,tb=Math.min(1,alvo/Math.max(t,0.1));
  return Math.max(0,Math.round((ef*700+tb*300-(dic*40+und*15+err*10))*(n-2)));
 };
 /* log: tokens "ab" (movimento) ou "uab" (desfazer) separados por vírgula */
 const replay=(n,log)=>{
  if(!Number.isInteger(n)||n<1||n>12)return{ok:false,erro:'n inválido'};
  const toks=String(log||'').split(',').filter(Boolean);
  if(toks.length>20000)return{ok:false,erro:'log longo demais'};
  const p=init(n),st=[];let und=0;
  for(let i=0;i<toks.length;i++){
   const m=/^(u?)([0-2])([0-2])$/.exec(toks[i]);if(!m)return{ok:false,erro:'token inválido na posição '+(i+1)};
   const a=+m[2],b=+m[3];
   if(m[1]){const l=st.pop();if(!l||l[0]!==b||l[1]!==a)return{ok:false,erro:'desfazer inconsistente na posição '+(i+1)};und++}
   if(!apply(p,a,b))return{ok:false,erro:'movimento ilegal na posição '+(i+1)};
   if(!m[1])st.push([a,b]);
  }
  return{ok:true,mov:toks.length,und,solved:solved(p,n)};
 };
 return{min,init,valid,apply,next,solved,pts,replay,where};
})();

/* ------------------------------------------------------------------ HTTP */
function doGet(e) {
  try {
    const acao = (e && e.parameter && e.parameter.acao) || 'ranking';
    if (acao === 'ranking') return saida(ranking());
    if (acao === 'ping') return saida({ ok: true });
    return saida({ ok: false, msg: 'Ação desconhecida.' });
  } catch (err) {
    console.error(err);
    return saida({ ok: false, retry: true, msg: 'Erro interno.' });
  }
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (_) { return saida({ ok: false, msg: 'Requisição inválida.' }); }
  try {
    if (b.acao === 'validar') return saida(validar(b));
    if (b.acao === 'registrar') return saida(registrar(b));
    return saida({ ok: false, msg: 'Ação desconhecida.' });
  } catch (err) {
    console.error(err);
    return saida({ ok: false, retry: true, msg: 'Erro interno.' });
  }
}

function saida(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------- planilha */
function planilha() { return SpreadsheetApp.openById(SHEET_ID); }

function aba(nome, cab) {
  const ss = planilha();
  let sh = ss.getSheetByName(nome);
  if (!sh) {
    sh = ss.insertSheet(nome);
    if (cab) { sh.getRange(1, 1, 1, cab.length).setValues([cab]); sh.setFrozenRows(1); }
  }
  return sh;
}

/** Rode uma vez pelo editor para criar as abas. */
function setup() {
  const sh = aba('Config', ['chave', 'valor']);
  if (sh.getLastRow() < 2) sh.getRange(2, 1, CONFIG_PADRAO.length, 2).setValues(CONFIG_PADRAO);
  aba('Tentativas', CAB_TENT);
  aba('Ranking', CAB_RANK);
  CacheService.getScriptCache().removeAll(['config', 'ranking']);
  return 'Planilha pronta.';
}

function config() {
  const cache = CacheService.getScriptCache();
  const c = cache.get('config');
  if (c) return JSON.parse(c);
  const cfg = {};
  CONFIG_PADRAO.forEach(function (r) { cfg[r[0]] = r[1]; });
  const sh = aba('Config', ['chave', 'valor']);
  if (sh.getLastRow() < 2) sh.getRange(2, 1, CONFIG_PADRAO.length, 2).setValues(CONFIG_PADRAO);
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    const k = String(r[0]).trim().toLowerCase();
    if (k) cfg[k] = String(r[1]).trim();
  });
  cache.put('config', JSON.stringify(cfg), 60);
  return cfg;
}

/* -------------------------------------------------------------- regras */
function texto(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
/** Impede que um nome como "=IMPORTXML(...)" vire fórmula na planilha. */
function celula(s) { return /^[=+\-@]/.test(s) ? "'" + s : s; }
function chave(nome, turma) {
  return (nome + '|' + turma).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
function inteiro(v) { const x = Number(v); return Number.isInteger(x) ? x : NaN; }
function codigoOk(c) {
  const cod = String(config().codigo || '').trim().toUpperCase();
  return cod !== '' && String(c || '').trim().toUpperCase() === cod;
}
function aberto() { return !/^(n|nao|não|false|0|encerrado|fechado)$/i.test(String(config().aberto || '').trim()); }

function validar(b) {
  if (!codigoOk(b.codigo)) return { ok: false, msg: 'Código do campeonato inválido.' };
  if (!aberto()) return { ok: false, msg: 'O campeonato está encerrado.' };
  return { ok: true, nome: config().nome };
}

function registrar(b) {
  if (!codigoOk(b.codigo)) return { ok: false, msg: 'Código do campeonato inválido.' };
  if (!aberto()) return { ok: false, msg: 'O campeonato está encerrado.' };
  const nome = texto(b.nome, 60), turma = texto(b.turma, 40);
  if (nome.length < 3) return { ok: false, msg: 'Nome inválido.' };
  const n = inteiro(b.n);
  if (FASES.indexOf(n) < 0) return { ok: false, msg: 'Fase inválida.' };
  const r = Engine.replay(n, String(b.log || ''));
  if (!r.ok) return { ok: false, msg: 'Partida inválida (' + r.erro + ').' };
  if (!r.solved) return { ok: false, msg: 'A torre não foi concluída.' };
  const tempo = Math.round(Number(b.tempo) * 10) / 10;
  if (!isFinite(tempo) || tempo < (r.mov - 1) * SEG_MIN_POR_MOV || tempo > 4 * 3600) return { ok: false, msg: 'Tempo inválido.' };
  const err = inteiro(b.err), dic = inteiro(b.dic), rein = inteiro(b.rein);
  if ([err, dic, rein].some(function (x) { return !(x >= 0 && x <= 100000); })) return { ok: false, msg: 'Telemetria inválida.' };
  const id = texto(b.id, 80), cli = texto(b.cid, 60);
  const pts = Engine.pts(n, r.mov, tempo, err, dic, r.und);
  const k = chave(nome, turma);

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, retry: true, msg: 'Servidor ocupado.' };
  try {
    const sh = aba('Tentativas', CAB_TENT);
    if (id && sh.getLastRow() > 1 && sh.getRange(2, 14, sh.getLastRow() - 1, 1).createTextFinder(id).matchEntireCell(true).findNext()) {
      const melhor = melhorMarca(agregar(), k, n);
      return { ok: true, duplicado: true, pts: pts, melhor: melhor, recorde: false };
    }
    const antes = melhorMarca(agregar(), k, n);
    sh.appendRow([new Date(), k, celula(nome), celula(turma), n, r.mov, r.und, tempo, err, dic, rein, pts, cli, id, "'" + String(b.log)]);
    SpreadsheetApp.flush();
    CacheService.getScriptCache().remove('ranking');
    escreverRanking(agregar());
    return { ok: true, pts: pts, melhor: Math.max(antes, pts), recorde: pts > antes };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------- ranking */
function semApostrofo(s) { s = String(s == null ? '' : s); return s.charAt(0) === "'" ? s.slice(1) : s; }

function agregar() {
  const sh = aba('Tentativas', CAB_TENT);
  const last = sh.getLastRow();
  const mapa = {};
  if (last < 2) return [];
  sh.getRange(2, 1, last - 1, 12).getValues().forEach(function (v) {
    const k = String(v[1]); if (!k) return;
    const n = Number(v[4]); if (FASES.indexOf(n) < 0) return;
    const quando = v[0] instanceof Date ? v[0].getTime() : Date.parse(v[0]) || 0;
    const j = mapa[k] || (mapa[k] = { id: k, nome: '', turma: '', fases: {}, total: 0, atualizado: 0 });
    if (quando >= j.atualizado) { j.atualizado = quando; j.nome = semApostrofo(v[2]); j.turma = semApostrofo(v[3]); }
    const f = { pts: Number(v[11]), mov: Number(v[5]), und: Number(v[6]), tempo: Number(v[7]), err: Number(v[8]), dic: Number(v[9]) };
    const atual = j.fases[n];
    if (!atual || f.pts > atual.pts || (f.pts === atual.pts && f.tempo < atual.tempo)) j.fases[n] = f;
  });
  return Object.keys(mapa).map(function (k) {
    const j = mapa[k];
    j.total = Object.keys(j.fases).reduce(function (s, n) { return s + j.fases[n].pts; }, 0);
    j.tempoTotal = Math.round(Object.keys(j.fases).reduce(function (s, n) { return s + j.fases[n].tempo; }, 0) * 10) / 10;
    return j;
  }).sort(function (a, b) { return b.total - a.total || a.tempoTotal - b.tempoTotal || a.nome.localeCompare(b.nome); });
}

function melhorMarca(rows, k, n) {
  for (let i = 0; i < rows.length; i++) if (rows[i].id === k) return rows[i].fases[n] ? rows[i].fases[n].pts : 0;
  return 0;
}

function escreverRanking(rows) {
  const sh = aba('Ranking', CAB_RANK);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, CAB_RANK.length).clearContent();
  if (!rows.length) return;
  const dados = rows.map(function (j, i) {
    return [i + 1, celula(j.nome), celula(j.turma)].concat(FASES.map(function (n) { return j.fases[n] ? j.fases[n].pts : ''; }))
      .concat([j.total, j.tempoTotal, new Date(j.atualizado)]);
  });
  sh.getRange(2, 1, dados.length, CAB_RANK.length).setValues(dados);
}

function ranking() {
  const cache = CacheService.getScriptCache();
  const c = cache.get('ranking');
  if (c) return JSON.parse(c);
  const rows = agregar().map(function (j) {
    return { id: j.id, nome: j.nome, turma: j.turma, fases: j.fases, total: j.total, atualizado: j.atualizado };
  });
  const res = { ok: true, nome: config().nome, rows: rows };
  const s = JSON.stringify(res);
  if (s.length < 90000) cache.put('ranking', s, 10);
  return res;
}
