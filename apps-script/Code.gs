/**
 * Hanói 3D — servidor do campeonato (Google Apps Script + Google Sheets)
 * Prof. Eber Santana · IFS Campus Tobias Barreto
 *
 * Abas da planilha (criadas automaticamente):
 *   Config      — nome do campeonato, aberto/encerrado e senha do professor
 *   Turmas      — turmas e seus códigos de acesso (gerados pelo professor)
 *   Alunos      — lista de alunos de cada turma (importada pelo professor)
 *   Tentativas  — todas as partidas oficiais validadas (com o log de movimentos)
 *   Ranking     — melhor marca de cada aluno por fase, recalculada a cada envio
 *
 * Segurança: o servidor NÃO confia na pontuação enviada pelo navegador.
 * Ele repete a partida movimento a movimento com o mesmo motor do jogo,
 * confere se a torre foi concluída e recalcula os pontos. Nome e turma
 * vêm da planilha, nunca do navegador.
 *
 * ARQUIVO GERADO por tools/build_gas.py — edite Code.template.gs.
 */
const SHEET_ID = '1mnSHH4GPM7WLbfdL-o3YDxWqU6c1AATDqQVsGFsf4-M';
const FASES = [3, 4, 5, 6, 7, 8];
const SEG_MIN_POR_MOV = 0.3;   // tempo mínimo plausível por movimento (animação do jogo ≈ 0,4 s)
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // sem 0/O, 1/I/L
const CAB = {
  Config: ['chave', 'valor'],
  Turmas: ['ID', 'Turma', 'Código', 'Criada em'],
  Alunos: ['ID', 'ID da turma', 'Matrícula', 'Nome'],
  Tentativas: ['Data/hora', 'ID da turma', 'Turma', 'ID do aluno', 'Nome', 'Fase (discos)', 'Movimentos', 'Desfazer', 'Tempo (s)', 'Erros', 'Dicas', 'Reinícios', 'Pontos', 'Cliente', 'ID do envio', 'Log de movimentos'],
  Ranking: ['Posição', 'Nome', 'Turma', '3 discos', '4 discos', '5 discos', '6 discos', '7 discos', '8 discos', 'Total', 'Tempo somado (s)', 'Última partida']
};
// colunas (1-based) da aba Tentativas
const T = { DATA: 1, TID: 2, TURMA: 3, AID: 4, NOME: 5, N: 6, MOV: 7, UND: 8, TEMPO: 9, ERR: 10, DIC: 11, REIN: 12, PTS: 13, CLI: 14, ENVIO: 15, LOG: 16 };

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

/* ================================================================ HTTP */
function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const acao = p.acao || 'ranking';
    if (acao === 'ranking') return saida(ranking());
    if (acao === 'turmas') return saida({ ok: true, nome: config().nome, aberto: aberto(), turmas: turmas().map(function (t) { return { id: t.id, nome: t.nome }; }) });
    if (acao === 'alunos') return saida(alunosPublico(p.turma));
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
    if (b.acao === 'admin') return saida(admin(b));
    return saida({ ok: false, msg: 'Ação desconhecida.' });
  } catch (err) {
    console.error(err);
    return saida({ ok: false, retry: true, msg: 'Erro interno.' });
  }
}

function saida(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ============================================================ planilha */
function planilha() { return SpreadsheetApp.openById(SHEET_ID); }

function aba(nome) {
  const ss = planilha();
  let sh = ss.getSheetByName(nome);
  if (!sh) {
    sh = ss.insertSheet(nome);
    sh.getRange(1, 1, 1, CAB[nome].length).setValues([CAB[nome]]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function linhas(nome, ncol) {
  const sh = aba(nome), last = sh.getLastRow();
  return last < 2 ? [] : sh.getRange(2, 1, last - 1, ncol || CAB[nome].length).getValues();
}

function cache() { return CacheService.getScriptCache(); }
function limparCache() { cache().removeAll(['config', 'ranking', 'turmas', 'alunos']); }

/** Rode uma vez pelo editor: cria as abas e define a senha inicial do professor. */
function setup() {
  const sh = aba('Config');
  const atual = {};
  linhas('Config', 2).forEach(function (r) { atual[String(r[0]).trim()] = r[1]; });
  const add = [];
  if (!atual.nome) add.push(['nome', 'Campeonato de Torre de Hanói 2027 · IFS Tobias Barreto']);
  if (!atual.aberto) add.push(['aberto', 'SIM']);
  if (!atual.senha_professor) add.push(['senha_professor', gerarCodigo(10)]);
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 2).setValues(add);
  ['Turmas', 'Alunos', 'Tentativas', 'Ranking'].forEach(aba);
  limparCache();
  return 'Planilha pronta. A senha do professor está na aba Config.';
}

function config() {
  const c = cache().get('config');
  if (c) return JSON.parse(c);
  const cfg = { nome: 'Campeonato de Torre de Hanói', aberto: 'SIM', senha_professor: '' };
  linhas('Config', 2).forEach(function (r) {
    const k = String(r[0]).trim().toLowerCase();
    if (k) cfg[k] = String(r[1]).trim();
  });
  cache().put('config', JSON.stringify(cfg), 60);
  return cfg;
}
function setConfig(k, v) {
  const sh = aba('Config'), rows = linhas('Config', 2);
  for (let i = 0; i < rows.length; i++) if (String(rows[i][0]).trim().toLowerCase() === k) { sh.getRange(i + 2, 2).setValue(v); cache().remove('config'); return; }
  sh.appendRow([k, v]); cache().remove('config');
}
function aberto() { return !/^(n|nao|não|false|0|encerrado|fechado)$/i.test(String(config().aberto || '').trim()); }

function turmas() {
  const c = cache().get('turmas');
  if (c) return JSON.parse(c);
  const t = linhas('Turmas', 4).filter(function (r) { return r[0]; }).map(function (r) {
    return { id: String(r[0]), nome: semApostrofo(r[1]), codigo: String(r[2]).toUpperCase(), criada: r[3] instanceof Date ? r[3].getTime() : 0 };
  }).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });
  cache().put('turmas', JSON.stringify(t), 60);
  return t;
}
function alunos() {
  const c = cache().get('alunos');
  if (c) return JSON.parse(c);
  const a = linhas('Alunos', 4).filter(function (r) { return r[0]; }).map(function (r) {
    return { id: String(r[0]), turma: String(r[1]), matricula: semApostrofo(r[2]), nome: semApostrofo(r[3]) };
  }).sort(function (x, y) { return x.nome.localeCompare(y.nome, 'pt-BR'); });
  const s = JSON.stringify(a);
  if (s.length < 90000) cache().put('alunos', s, 60);
  return a;
}
function turmaPorId(id) { const t = turmas(); for (let i = 0; i < t.length; i++) if (t[i].id === String(id)) return t[i]; return null; }
function alunoPorId(id) { const a = alunos(); for (let i = 0; i < a.length; i++) if (a[i].id === String(id)) return a[i]; return null; }

function alunosPublico(turmaId) {
  const t = turmaPorId(turmaId);
  if (!t) return { ok: false, msg: 'Turma não encontrada.' };
  return { ok: true, turma: t.nome, alunos: alunos().filter(function (a) { return a.turma === t.id; }).map(function (a) { return { id: a.id, nome: a.nome }; }) };
}

/* ============================================================== regras */
function texto(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
/** Impede que um nome como "=IMPORTXML(...)" vire fórmula na planilha. */
function celula(s) { return /^[=+\-@]/.test(s) ? "'" + s : s; }
function semApostrofo(s) { s = String(s == null ? '' : s); return s.charAt(0) === "'" ? s.slice(1) : s; }
function inteiro(v) { const x = Number(v); return Number.isInteger(x) ? x : NaN; }
function gerarCodigo(len) {
  let s = '';
  for (let i = 0; i < len; i++) s += ALFABETO.charAt(Math.floor(Math.random() * ALFABETO.length));
  return s;
}
function novoId(prefixo) { return prefixo + Date.now().toString(36) + gerarCodigo(4).toLowerCase(); }

/** Confere turma + aluno + código. Retorna {turma, aluno} ou {erro}. */
function identificar(b) {
  const t = turmaPorId(b.turma);
  if (!t) return { erro: 'Turma não encontrada.' };
  const a = alunoPorId(b.aluno);
  if (!a || a.turma !== t.id) return { erro: 'Aluno não encontrado nesta turma.' };
  if (!t.codigo || String(b.codigo || '').trim().toUpperCase() !== t.codigo) return { erro: 'Código da turma inválido.' };
  return { turma: t, aluno: a };
}

function validar(b) {
  if (!aberto()) return { ok: false, msg: 'O campeonato está encerrado.' };
  const id = identificar(b);
  if (id.erro) return { ok: false, msg: id.erro };
  return { ok: true, nome: id.aluno.nome, turma: id.turma.nome, campeonato: config().nome };
}

function registrar(b) {
  if (!aberto()) return { ok: false, msg: 'O campeonato está encerrado.' };
  const id = identificar(b);
  if (id.erro) return { ok: false, msg: id.erro };
  const n = inteiro(b.n);
  if (FASES.indexOf(n) < 0) return { ok: false, msg: 'Fase inválida.' };
  const r = Engine.replay(n, String(b.log || ''));
  if (!r.ok) return { ok: false, msg: 'Partida inválida (' + r.erro + ').' };
  if (!r.solved) return { ok: false, msg: 'A torre não foi concluída.' };
  const tempo = Math.round(Number(b.tempo) * 10) / 10;
  if (!isFinite(tempo) || tempo < (r.mov - 1) * SEG_MIN_POR_MOV || tempo > 4 * 3600) return { ok: false, msg: 'Tempo inválido.' };
  const err = inteiro(b.err), dic = inteiro(b.dic), rein = inteiro(b.rein);
  if ([err, dic, rein].some(function (x) { return !(x >= 0 && x <= 100000); })) return { ok: false, msg: 'Telemetria inválida.' };
  const envio = texto(b.id, 80), cli = texto(b.cid, 60);
  const pts = Engine.pts(n, r.mov, tempo, err, dic, r.und);

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, retry: true, msg: 'Servidor ocupado.' };
  try {
    const sh = aba('Tentativas');
    if (envio && sh.getLastRow() > 1 && sh.getRange(2, T.ENVIO, sh.getLastRow() - 1, 1).createTextFinder(envio).matchEntireCell(true).findNext()) {
      return { ok: true, duplicado: true, pts: pts, melhor: melhorMarca(agregar(), id.aluno.id, n), recorde: false };
    }
    const antes = melhorMarca(agregar(), id.aluno.id, n);
    sh.appendRow([new Date(), id.turma.id, celula(id.turma.nome), id.aluno.id, celula(id.aluno.nome), n, r.mov, r.und, tempo, err, dic, rein, pts, cli, envio, "'" + String(b.log)]);
    SpreadsheetApp.flush();
    cache().remove('ranking');
    escreverRanking(agregar());
    return { ok: true, pts: pts, melhor: Math.max(antes, pts), recorde: pts > antes };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================= ranking */
function agregar() {
  const tmap = {}, amap = {};
  turmas().forEach(function (t) { tmap[t.id] = t; });
  alunos().forEach(function (a) { amap[a.id] = a; });
  const mapa = {};
  linhas('Tentativas', T.PTS).forEach(function (v) {
    const aid = String(v[T.AID - 1]), al = amap[aid];
    if (!al || !tmap[al.turma]) return;                 // aluno ou turma excluídos
    const n = Number(v[T.N - 1]); if (FASES.indexOf(n) < 0) return;
    const quando = v[0] instanceof Date ? v[0].getTime() : Date.parse(v[0]) || 0;
    const j = mapa[aid] || (mapa[aid] = { id: aid, nome: al.nome, turma: tmap[al.turma].nome, fases: {}, total: 0, atualizado: 0 });
    if (quando > j.atualizado) j.atualizado = quando;
    const f = { pts: Number(v[T.PTS - 1]), mov: Number(v[T.MOV - 1]), und: Number(v[T.UND - 1]), tempo: Number(v[T.TEMPO - 1]), err: Number(v[T.ERR - 1]), dic: Number(v[T.DIC - 1]) };
    const atual = j.fases[n];
    if (!atual || f.pts > atual.pts || (f.pts === atual.pts && f.tempo < atual.tempo)) j.fases[n] = f;
  });
  return Object.keys(mapa).map(function (k) {
    const j = mapa[k];
    j.total = Object.keys(j.fases).reduce(function (s, n) { return s + j.fases[n].pts; }, 0);
    j.tempoTotal = Math.round(Object.keys(j.fases).reduce(function (s, n) { return s + j.fases[n].tempo; }, 0) * 10) / 10;
    return j;
  }).sort(function (a, b) { return b.total - a.total || a.tempoTotal - b.tempoTotal || a.nome.localeCompare(b.nome, 'pt-BR'); });
}

function melhorMarca(rows, aid, n) {
  for (let i = 0; i < rows.length; i++) if (rows[i].id === aid) return rows[i].fases[n] ? rows[i].fases[n].pts : 0;
  return 0;
}

function escreverRanking(rows) {
  const sh = aba('Ranking');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, CAB.Ranking.length).clearContent();
  if (!rows.length) return;
  const dados = rows.map(function (j, i) {
    return [i + 1, celula(j.nome), celula(j.turma)].concat(FASES.map(function (n) { return j.fases[n] ? j.fases[n].pts : ''; }))
      .concat([j.total, j.tempoTotal, new Date(j.atualizado)]);
  });
  sh.getRange(2, 1, dados.length, CAB.Ranking.length).setValues(dados);
}

function ranking() {
  const c = cache().get('ranking');
  if (c) return JSON.parse(c);
  const rows = agregar().map(function (j) {
    return { id: j.id, nome: j.nome, turma: j.turma, fases: j.fases, total: j.total, atualizado: j.atualizado };
  });
  const res = { ok: true, nome: config().nome, aberto: aberto(), rows: rows };
  const s = JSON.stringify(res);
  if (s.length < 90000) cache().put('ranking', s, 10);
  return res;
}

/* ===================================================== área do professor */
function admin(b) {
  const c = cache();
  const falhas = Number(c.get('falhas') || 0);
  if (falhas >= 10) return { ok: false, msg: 'Muitas tentativas de senha. Aguarde 10 minutos.' };
  const senha = String(config().senha_professor || '');
  if (!senha || String(b.senha || '') !== senha) {
    c.put('falhas', String(falhas + 1), 600);
    return { ok: false, auth: false, msg: 'Senha do professor incorreta.' };
  }
  const op = b.op;
  if (op === 'painel') return painel();

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, retry: true, msg: 'Servidor ocupado.' };
  try {
    let r;
    if (op === 'criarTurma') r = criarTurma(b);
    else if (op === 'addAlunos') r = addAlunos(b.turma, b.alunos);
    else if (op === 'removerAluno') r = removerLinha('Alunos', b.aluno);
    else if (op === 'novoCodigo') r = novoCodigoTurma(b.turma);
    else if (op === 'renomearTurma') r = renomearTurma(b.turma, b.nome);
    else if (op === 'excluirTurma') r = excluirTurma(b.turma);
    else if (op === 'config') r = salvarConfig(b);
    else return { ok: false, msg: 'Operação desconhecida.' };
    limparCache();
    if (r.ok && ['removerAluno', 'excluirTurma', 'renomearTurma'].indexOf(op) >= 0) escreverRanking(agregar());
    if (!r.ok) return r;
    const p = painel(); p.msg = r.msg; return p;
  } finally {
    lock.releaseLock();
  }
}

function painel() {
  const a = alunos();
  return {
    ok: true,
    config: { nome: config().nome, aberto: aberto() },
    turmas: turmas().map(function (t) {
      return { id: t.id, nome: t.nome, codigo: t.codigo, alunos: a.filter(function (x) { return x.turma === t.id; }).map(function (x) { return { id: x.id, nome: x.nome, matricula: x.matricula }; }) };
    })
  };
}

function limparAlunos(lista) {
  if (!Array.isArray(lista)) return [];
  const vistos = {}, out = [];
  lista.slice(0, 500).forEach(function (x) {
    const nome = texto(x && x.nome, 80), mat = texto(x && x.matricula, 30);
    const k = nome.toLowerCase();
    if (nome.length >= 3 && !vistos[k]) { vistos[k] = 1; out.push({ nome: nome, matricula: mat }); }
  });
  return out;
}

function criarTurma(b) {
  const nome = texto(b.nome, 60);
  if (nome.length < 2) return { ok: false, msg: 'Informe o nome da turma.' };
  if (turmas().some(function (t) { return t.nome.toLowerCase() === nome.toLowerCase(); })) return { ok: false, msg: 'Já existe uma turma com esse nome.' };
  const id = novoId('t'), codigo = codigoUnico();
  aba('Turmas').appendRow([id, celula(nome), codigo, new Date()]);
  cache().remove('turmas');
  const r = addAlunos(id, b.alunos);
  return { ok: true, turma: id, msg: 'Turma "' + nome + '" criada com código ' + codigo + (r.inseridos ? ' e ' + r.inseridos + (r.inseridos === 1 ? ' aluno.' : ' alunos.') : '.') };
}

function codigoUnico() {
  const usados = turmas().map(function (t) { return t.codigo; });
  let c;
  do { c = gerarCodigo(6); } while (usados.indexOf(c) >= 0);
  return c;
}

function addAlunos(turmaId, lista) {
  cache().remove('turmas');
  const t = turmaPorId(turmaId);
  if (!t) return { ok: false, msg: 'Turma não encontrada.' };
  const existentes = {};
  alunos().forEach(function (a) { if (a.turma === t.id) existentes[a.nome.toLowerCase()] = 1; });
  const novos = limparAlunos(lista).filter(function (x) { return !existentes[x.nome.toLowerCase()]; });
  if (novos.length) {
    const sh = aba('Alunos');
    sh.getRange(sh.getLastRow() + 1, 1, novos.length, 4).setValues(novos.map(function (x) { return [novoId('a'), t.id, x.matricula ? "'" + x.matricula : '', celula(x.nome)]; }));
  }
  cache().remove('alunos');
  return { ok: true, inseridos: novos.length, msg: novos.length + ' aluno(s) adicionado(s) à turma ' + t.nome + '.' };
}

function acharLinha(nomeAba, id) {
  const rows = linhas(nomeAba, 1);
  for (let i = 0; i < rows.length; i++) if (String(rows[i][0]) === String(id)) return i + 2;
  return 0;
}

function removerLinha(nomeAba, id) {
  const l = acharLinha(nomeAba, id);
  if (!l) return { ok: false, msg: 'Registro não encontrado.' };
  aba(nomeAba).deleteRow(l);
  return { ok: true, msg: 'Removido.' };
}

function novoCodigoTurma(turmaId) {
  const l = acharLinha('Turmas', turmaId);
  if (!l) return { ok: false, msg: 'Turma não encontrada.' };
  const c = codigoUnico();
  aba('Turmas').getRange(l, 3).setValue(c);
  return { ok: true, msg: 'Novo código gerado: ' + c + '. O código anterior deixou de valer.' };
}

function renomearTurma(turmaId, nome) {
  nome = texto(nome, 60);
  if (nome.length < 2) return { ok: false, msg: 'Nome inválido.' };
  const l = acharLinha('Turmas', turmaId);
  if (!l) return { ok: false, msg: 'Turma não encontrada.' };
  aba('Turmas').getRange(l, 2).setValue(celula(nome));
  return { ok: true, msg: 'Turma renomeada.' };
}

function excluirTurma(turmaId) {
  const l = acharLinha('Turmas', turmaId);
  if (!l) return { ok: false, msg: 'Turma não encontrada.' };
  const sh = aba('Alunos'), rows = linhas('Alunos', 2);
  for (let i = rows.length - 1; i >= 0; i--) if (String(rows[i][1]) === String(turmaId)) sh.deleteRow(i + 2);
  aba('Turmas').deleteRow(l);
  return { ok: true, msg: 'Turma excluída. As partidas continuam guardadas na aba Tentativas.' };
}

function salvarConfig(b) {
  if (b.nome != null) { const n = texto(b.nome, 80); if (n.length < 3) return { ok: false, msg: 'Nome do campeonato inválido.' }; setConfig('nome', celula(n)); }
  if (b.aberto != null) setConfig('aberto', b.aberto ? 'SIM' : 'NÃO');
  if (b.novaSenha != null) {
    const s = String(b.novaSenha);
    if (s.length < 6) return { ok: false, msg: 'A nova senha precisa ter pelo menos 6 caracteres.' };
    setConfig('senha_professor', s);
  }
  return { ok: true, msg: 'Configurações salvas.' };
}
