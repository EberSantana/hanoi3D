/**
 * Hanói 3D — servidor do campeonato (Google Apps Script + Google Sheets)
 * Prof. Eber Santana · IFS Campus Tobias Barreto
 *
 * Abas da planilha (criadas automaticamente):
 *   Config      — nome, aberto/encerrado, modalidade (PONTOS/TEMPO), senha e Grande Final
 *   Turmas      — turmas e seus códigos de acesso (gerados pelo professor)
 *   Alunos      — lista de alunos de cada turma (importada pelo professor)
 *   Tentativas  — todas as partidas oficiais validadas (com o log de movimentos)
 *   Ranking     — classificação recalculada a cada envio
 *
 * Segurança: o servidor NÃO confia na pontuação enviada pelo navegador.
 * Ele repete a partida movimento a movimento com o mesmo motor do jogo,
 * confere se a torre foi concluída e recalcula pontos e tempo final.
 * Nome e turma vêm da planilha, nunca do navegador.
 *
 * ARQUIVO GERADO por tools/build_gas.py — edite Code.template.gs.
 */
const SHEET_ID = '1mnSHH4GPM7WLbfdL-o3YDxWqU6c1AATDqQVsGFsf4-M';
const FASES = [3, 4, 5, 6, 7, 8, 9];
const FASES_TEMPO_PADRAO = [3, 4, 5, 6];   // fases que valem na modalidade Tempo (o professor pode mudar)
const AO_VIVO_TTL = 120;                  // segundos que o estado ao vivo de um finalista fica guardado
const SEG_MIN_POR_MOV = 0.3;        // tempo mínimo plausível por movimento (animação do jogo ≈ 0,4 s)
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // sem 0/O, 1/I/L
const CAB = {
  Config: ['chave', 'valor'],
  Turmas: ['ID', 'Turma', 'Código', 'Criada em'],
  Alunos: ['ID', 'ID da turma', 'Matrícula', 'Nome'],
  Tentativas: ['Data/hora', 'ID da turma', 'Turma', 'ID do aluno', 'Nome', 'Fase (discos)', 'Movimentos', 'Desfazer', 'Tempo (s)', 'Erros', 'Dicas', 'Reinícios', 'Pontos', 'Cliente', 'ID do envio', 'Log de movimentos', 'Grande Final', 'Tempo final (s)'],
  Aula: ['Data/hora', 'Código da aula', 'Nome da aula', 'Turma', 'Fase (discos)', 'Aluno', 'ID do aluno', 'Aparelho', 'Tempo (s)', 'Penalidades (s)', 'Tempo final (s)', 'Movimentos', 'Erros', 'Dicas', 'Desfazer', 'ID do envio', 'Log de movimentos'],
  Treino: ['Data/hora', 'Aparelho', 'ID da turma', 'Turma', 'ID do aluno', 'Aluno', 'Fase (discos)', 'Mínimo', 'Movimentos', 'Eficiência (%)', 'Tempo (s)', 'Tempo final (s)', 'Erros', 'Dicas', 'Desfazer', 'Reinícios', 'ID do envio', 'Log de movimentos'],
  Ranking: ['Posição', 'Nome', 'Turma', '3 discos', '4 discos', '5 discos', '6 discos', '7 discos', '8 discos', '9 discos', 'Total', 'Desempate', 'Última partida']
};
// colunas (1-based) da aba Tentativas
// colunas (1-based) da aba Treino
const TR = { DATA: 1, TOK: 2, TID: 3, TURMA: 4, AID: 5, NOME: 6, N: 7, MIN: 8, MOV: 9, EF: 10, TEMPO: 11, TF: 12, ERR: 13, DIC: 14, UND: 15, REIN: 16, ENVIO: 17, LOG: 18 };
// colunas (1-based) da aba Aula
const AU = { DATA: 1, COD: 2, NOME: 3, TURMA: 4, N: 5, NICK: 6, AID: 7, TOK: 8, TEMPO: 9, PEN: 10, TF: 11, MOV: 12, ERR: 13, DIC: 14, UND: 15, ENVIO: 16, LOG: 17 };
const T = { DATA: 1, TID: 2, TURMA: 3, AID: 4, NOME: 5, N: 6, MOV: 7, UND: 8, TEMPO: 9, ERR: 10, DIC: 11, REIN: 12, PTS: 13, CLI: 14, ENVIO: 15, LOG: 16, FINAL: 17, TF: 18 };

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
 /* modalidade Tempo: tempo real + penalidades (segundos) */
 const PEN={mov:2,dic:10,und:3,err:5};
 const penal=(n,mov,err,dic,und)=>PEN.mov*Math.max(0,mov-min(n))+PEN.dic*dic+PEN.und*und+PEN.err*err;
 const tempoFinal=(n,mov,t,err,dic,und)=>Math.round((Math.max(0,t)+penal(n,mov,err,dic,und))*10)/10;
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
 return{min,init,valid,apply,next,solved,pts,replay,where,PEN,penal,tempoFinal};
})();

/* ================================================================ HTTP */
function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const acao = p.acao || 'ranking';
    if (acao === 'ranking') return saida(ranking());
    if (acao === 'aovivo') return saida(aoVivo());
    if (acao === 'turmas') return saida({ ok: true, nome: config().nome, aberto: aberto(), modalidade: modalidade(), fasesTempo: fasesTempo(), turmas: turmas().map(function (t) { return { id: t.id, nome: t.nome }; }) });
    if (acao === 'alunos') return saida(alunosPublico(p.turma));
    if (acao === 'sala') return saida(salaPublica(salaLer()));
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
    if (b.acao === 'aovivo') return saida(enviarAoVivo(b));
    if (b.acao === 'treino') return saida(registrarTreino(b));
    if (b.acao === 'salaEntrar') return saida(salaEntrar(b));
    if (b.acao === 'salaEnviar') return saida(salaEnviar(b));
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

/** Garante que o cabeçalho tenha todas as colunas atuais (planilhas criadas por versões anteriores). */
function atualizarCabecalho(nome) {
  const sh = aba(nome), cab = CAB[nome];
  const atual = sh.getRange(1, 1, 1, cab.length).getValues()[0];
  if (atual.join('|') !== cab.join('|')) sh.getRange(1, 1, 1, cab.length).setValues([cab]);
  return sh;
}

function linhas(nome, ncol) {
  const sh = aba(nome), last = sh.getLastRow();
  return last < 2 ? [] : sh.getRange(2, 1, last - 1, ncol || CAB[nome].length).getValues();
}

function cache() { return CacheService.getScriptCache(); }
function limparCache() { cache().removeAll(['config', 'ranking', 'turmas', 'alunos']); }

/** Rode pelo editor: cria/atualiza as abas e define a senha inicial do professor. */
function setup() {
  const sh = aba('Config');
  const atual = {};
  linhas('Config', 2).forEach(function (r) { const k = String(r[0]).trim().toLowerCase(); if (k && !(k in atual)) atual[k] = r[1]; });
  const tem = function (k) { return Object.prototype.hasOwnProperty.call(atual, k); };
  const add = [];
  if (!tem('nome')) add.push(['nome', 'Campeonato de Torre de Hanói 2027 · IFS Tobias Barreto']);
  if (!tem('aberto')) add.push(['aberto', 'SIM']);
  if (!tem('senha_professor')) add.push(['senha_professor', gerarCodigo(10)]);
  if (!tem('modalidade')) add.push(['modalidade', 'TEMPO']);
  if (!tem('final_status')) add.push(['final_status', 'NAO']);
  if (!tem('final_fase')) add.push(['final_fase', '5']);
  if (!tem('final_tentativas')) add.push(['final_tentativas', '1']);
  if (!tem('final_alunos')) add.push(['final_alunos', '']);
  if (!tem('nomes_publicos')) add.push(['nomes_publicos', 'COMPLETO']);
  if (!tem('fases_tempo')) add.push(['fases_tempo', FASES_TEMPO_PADRAO.join(',')]);
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 2).setValues(add);
  removerDuplicadasConfig();
  ['Turmas', 'Alunos', 'Ranking', 'Aula', 'Treino'].forEach(aba);
  atualizarCabecalho('Tentativas');
  atualizarCabecalho('Ranking');
  limparCache();
  return 'Planilha pronta. A senha do professor está na aba Config.';
}

function config() {
  const c = cache().get('config');
  if (c) return JSON.parse(c);
  const cfg = { nome: 'Campeonato de Torre de Hanói', aberto: 'SIM', senha_professor: '', modalidade: 'PONTOS', final_status: 'NAO', final_fase: '5', final_tentativas: '1', final_alunos: '', fases_tempo: FASES_TEMPO_PADRAO.join(','), nomes_publicos: 'COMPLETO', aula_status: 'NAO', aula_cod: '', aula_nome: '', aula_fase: '4', aula_criada: '', aula_turma: '', aula_seq: 'SIM', treino_registro: 'SIM' };
  const vistos = {};
  linhas('Config', 2).forEach(function (r) {
    const k = String(r[0]).trim().toLowerCase();
    if (k && !vistos[k]) { vistos[k] = 1; cfg[k] = String(r[1] == null ? '' : r[1]).trim(); }   // vale a primeira linha de cada chave
  });
  cache().put('config', JSON.stringify(cfg), 60);
  return cfg;
}
function setConfig(k, v) {
  const sh = aba('Config'), rows = linhas('Config', 2);
  for (let i = 0; i < rows.length; i++) if (String(rows[i][0]).trim().toLowerCase() === k) { sh.getRange(i + 2, 2).setValue(v); cache().remove('config'); return; }
  sh.appendRow([k, v]); cache().remove('config');
}
/** Remove linhas repetidas da aba Config (mantém a primeira de cada chave). */
function removerDuplicadasConfig() {
  const sh = aba('Config'), rows = linhas('Config', 1), vistos = {};
  for (let i = 0; i < rows.length; i++) {
    const k = String(rows[i][0]).trim().toLowerCase();
    if (k) { if (vistos[k]) vistos[k].push(i + 2); else vistos[k] = []; }
  }
  const apagar = [];
  Object.keys(vistos).forEach(function (k) { apagar.push.apply(apagar, vistos[k]); });
  apagar.sort(function (a, b) { return b - a; }).forEach(function (l) { sh.deleteRow(l); });
  if (apagar.length) cache().remove('config');
  return apagar.length;
}
/** LGPD: no Ranking/Telão o professor pode exibir só o primeiro nome + iniciais (ex.: "Ana C. S."). */
function abreviar() { return /^abrev/i.test(String(config().nomes_publicos || '')); }
function nomePublico(nome) {
  if (!abreviar()) return nome;
  const p = String(nome).split(' ').filter(String), part = ['da', 'de', 'do', 'das', 'dos', 'e'];
  return p.length < 2 ? nome : p[0] + ' ' + p.slice(1).filter(function (x) { return part.indexOf(x.toLowerCase()) < 0; }).map(function (x) { return x.charAt(0).toUpperCase() + '.'; }).join(' ');
}
function aberto() { return !/^(n|nao|não|false|0|encerrado|fechado)$/i.test(String(config().aberto || '').trim()); }
function modalidade() { return /^tempo$/i.test(String(config().modalidade || '').trim()) ? 'tempo' : 'pontos'; }
function fasesTempo() {
  const v = String(config().fases_tempo || '').split(',').map(function (x) { return inteiro(x.trim()); }).filter(function (n) { return FASES.indexOf(n) >= 0; });
  const u = v.filter(function (n, i) { return v.indexOf(n) === i; }).sort(function (a, b) { return a - b; });
  return u.length ? u : FASES_TEMPO_PADRAO.slice();
}
function finalCfg() {
  const c = config();
  const st = String(c.final_status || '').trim().toUpperCase();
  return {
    status: st === 'ABERTA' ? 'aberta' : st === 'ENCERRADA' ? 'encerrada' : 'nao',
    fase: Math.min(9, Math.max(3, inteiro(c.final_fase) || 5)),
    tentativas: Math.min(5, Math.max(1, inteiro(c.final_tentativas) || 1)),
    alunos: String(c.final_alunos || '').split(',').map(function (x) { return x.trim(); }).filter(String)
  };
}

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
  const id = identificar(b);
  if (id.erro) return { ok: false, msg: id.erro };
  const fc = finalCfg();
  const finalista = fc.status === 'aberta' && fc.alunos.indexOf(id.aluno.id) >= 0;
  if (!aberto() && !finalista) return { ok: false, msg: 'O campeonato está encerrado.' };
  return { ok: true, nome: id.aluno.nome, turma: id.turma.nome, campeonato: config().nome, modalidade: modalidade(), fasesTempo: fasesTempo() };
}

function registrar(b) {
  const id = identificar(b);
  if (id.erro) return { ok: false, msg: id.erro };
  const final = b.final === true;
  const fc = finalCfg();
  if (final) {
    if (fc.status !== 'aberta') return { ok: false, msg: 'A Grande Final não está aberta.' };
    if (fc.alunos.indexOf(id.aluno.id) < 0) return { ok: false, msg: 'Você não está entre os finalistas.' };
    if (inteiro(b.n) !== fc.fase) return { ok: false, msg: 'Na final vale apenas a fase de ' + fc.fase + ' discos.' };
  } else if (!aberto()) return { ok: false, msg: 'O campeonato está encerrado.' };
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
  const tf = Engine.tempoFinal(n, r.mov, tempo, err, dic, r.und);
  const porTempo = final || modalidade() === 'tempo';

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, retry: true, msg: 'Servidor ocupado.' };
  try {
    const sh = atualizarCabecalho('Tentativas');
    const resposta = function (antes, recorde, extra) {
      const o = { ok: true, modalidade: porTempo ? 'tempo' : 'pontos', pts: pts, tf: tf, pen: Math.round((tf - tempo) * 10) / 10, final: final, recorde: recorde };
      o.melhor = porTempo ? (antes == null ? tf : Math.min(antes, tf)) : Math.max(antes || 0, pts);
      for (const k in extra) o[k] = extra[k];
      return o;
    };
    if (envio && sh.getLastRow() > 1 && sh.getRange(2, T.ENVIO, sh.getLastRow() - 1, 1).createTextFinder(envio).matchEntireCell(true).findNext()) {
      return resposta(melhorAtual(id.aluno.id, n, final), false, { duplicado: true });
    }
    if (final && contarFinal(id.aluno.id) >= fc.tentativas) {
      return { ok: false, msg: 'Você já usou ' + (fc.tentativas === 1 ? 'a sua tentativa' : 'as suas ' + fc.tentativas + ' tentativas') + ' na Grande Final.' };
    }
    const antes = melhorAtual(id.aluno.id, n, final);
    sh.appendRow([new Date(), id.turma.id, celula(id.turma.nome), id.aluno.id, celula(id.aluno.nome), n, r.mov, r.und, tempo, err, dic, rein, pts, cli, envio, "'" + String(b.log), final ? 'SIM' : '', tf]);
    SpreadsheetApp.flush();
    cache().remove('ranking');
    escreverRanking(classificacao(agregar()));
    const recorde = antes == null ? true : porTempo ? tf < antes : pts > antes;
    return resposta(antes, recorde, final ? { tentativa: contarFinal(id.aluno.id), de: fc.tentativas } : {});
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Modo Aula ----------
 * Disputa rápida em sala, fora do campeonato. Com turma escolhida pelo professor, o aluno digita o
 * código da aula e escolhe o próprio nome na lista da turma; sem turma, digita um apelido.
 * Cada partida é gravada na aba Aula da planilha (separada das Tentativas oficiais). O placar ao vivo
 * fica no cache para ser rápido e, se o cache se perder, é refeito a partir da planilha.
 * Ao encerrar, o placar sai do telão e as linhas continuam na planilha. */
const SALA_TTL = 21600;          // 6 horas (máximo do CacheService); depois disso o placar é refeito da planilha
const SALA_MAX = 80;             // participantes por aula
function fasesDe(v) {
  const l = (Array.isArray(v) ? v : String(v == null ? '' : v).split(',')).map(inteiro).filter(function (n) { return FASES.indexOf(n) >= 0; });
  return l.filter(function (n, i) { return l.indexOf(n) === i; }).sort(function (a, b) { return a - b; });
}
/** Aulas gravadas antes dos desafios múltiplos têm só s.fase. */
function salaFases(s) { return s.fases && s.fases.length ? s.fases : [s.fase]; }
function salaGravar(s) { cache().put('sala', JSON.stringify(s), SALA_TTL); }
function nickChave(n) { return n.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function salaLer() {
  const c = cache().get('sala');
  if (c) { try { return JSON.parse(c); } catch (e) { /* refaz abaixo */ } }
  const cfg = config();
  if (cfg.aula_status !== 'ABERTA' || !cfg.aula_cod) return null;
  return salaRefazer(cfg);
}
/** Recria o placar da aula aberta a partir da aba Aula (quando o cache do Google expira ou se perde). */
function salaRefazer(cfg) {
  const t = turmas().filter(function (x) { return x.id === cfg.aula_turma; })[0];
  const fs = fasesDe(cfg.aula_fases || cfg.aula_fase);
  const s = { cod: cfg.aula_cod, nome: cfg.aula_nome || 'Aula', fases: fs, fase: fs[0], seq: cfg.aula_seq !== 'NAO', criada: Number(cfg.aula_criada) || Date.now(), turma: t ? { id: t.id, nome: t.nome } : null, j: {} };
  linhas('Aula').forEach(function (v) {
    if (String(v[AU.COD - 1]) !== s.cod) return;
    const aid = String(v[AU.AID - 1] || ''), key = aid ? 'a:' + aid : String(v[AU.TOK - 1]);
    const nome = semApostrofo(v[AU.NICK - 1]), tf = Number(v[AU.TF - 1]), em = new Date(v[AU.DATA - 1]).getTime() || 0;
    const j = s.j[key] || (s.j[key] = { nick: aid ? nomePublico(nome) : nome, nome: nome, aid: aid, f: {}, tent: 0, em: em, ult: '' });
    const n = Number(v[AU.N - 1]), b = j.f[n];
    j.tent++; j.ult = String(v[AU.ENVIO - 1]);
    if (!b || tf < b.tf) { j.f[n] = { tf: tf, tempo: Number(v[AU.TEMPO - 1]), pen: Number(v[AU.PEN - 1]) }; j.em = em; }
  });
  salaGravar(s);
  return s;
}

/** Resumo de um participante: melhor tempo em cada desafio, quantos completou e a soma. */
function salaResumo(s, j) {
  const fs = salaFases(s), f = j.f || (j.tf != null ? (function () { const o = {}; o[s.fase] = { tf: j.tf, tempo: j.tempo, pen: j.pen }; return o; })() : {});
  let total = 0, pen = 0, feitos = 0;
  const por = {};
  fs.forEach(function (n) { if (f[n]) { por[n] = f[n].tf; total += f[n].tf; pen += f[n].pen; feitos++; } });
  return { nick: j.nick, fases: por, feitos: feitos, total: feitos ? Math.round(total * 10) / 10 : null, pen: Math.round(pen * 10) / 10, tent: j.tent, em: j.em,
    tf: feitos ? Math.round(total * 10) / 10 : null };
}
function salaPublica(s) {
  if (!s) return { ok: true, aberta: false };
  const placar = Object.keys(s.j).map(function (k) { return salaResumo(s, s.j[k]); }).sort(function (a, b) {
    return b.feitos - a.feitos || (a.total == null ? 0 : a.total - b.total) || a.pen - b.pen || a.em - b.em;
  });
  const fs = salaFases(s);
  return { ok: true, aberta: true, cod: s.cod, nome: s.nome, fases: fs, fase: fs[0], seq: s.seq !== false, turma: s.turma ? s.turma.nome : '', criada: s.criada, placar: placar };
}

function salvarSala(b) {
  if (b.fechar) { setConfig('aula_status', 'NAO'); cache().remove('sala'); return { ok: true, msg: 'Aula encerrada. O placar saiu do telão; os resultados ficam na aba Aula da planilha.' }; }
  const fs = fasesDe(b.fases != null ? b.fases : b.fase);
  if (!fs.length || (b.fase != null && b.fases == null && FASES.indexOf(inteiro(b.fase)) < 0)) return { ok: false, msg: 'Fase da aula inválida: escolha pelo menos um desafio (3 a 9 discos).' };
  let turma = null;
  if (b.turma) {
    const t = turmas().filter(function (x) { return x.id === String(b.turma); })[0];
    if (!t) return { ok: false, msg: 'Turma não encontrada.' };
    turma = { id: t.id, nome: t.nome };
  }
  const antes = salaLer();
  let cod;
  do { cod = gerarCodigo(5); } while (antes && antes.cod === cod);
  const s = { cod: cod, nome: texto(b.nome, 60) || (turma ? 'Aula · ' + turma.nome : 'Aula'), fases: fs, fase: fs[0], seq: b.seq !== false, criada: Date.now(), turma: turma, j: {} };
  setConfig('aula_cod', cod); setConfig('aula_nome', s.nome); setConfig('aula_fases', fs.join(',')); setConfig('aula_seq', s.seq ? 'SIM' : 'NAO'); setConfig('aula_turma', turma ? turma.id : '');
  setConfig('aula_criada', String(s.criada)); setConfig('aula_status', 'ABERTA');
  aba('Aula');
  salaGravar(s);
  return { ok: true, msg: 'Aula aberta! Código ' + cod + '.' };
}

/** Confere código e token; devolve { s, tok } ou { erro }. */
function salaConferir(b) {
  const s = salaLer();
  if (!s) return { erro: { ok: false, fechada: true, msg: 'Não há aula aberta agora. Peça ao professor para abrir a aula.' } };
  if (String(b.cod || '').trim().toUpperCase() !== s.cod) return { erro: { ok: false, fechada: true, msg: 'Código da aula incorreto. Confira no quadro.' } };
  const tok = texto(b.tok, 40);
  if (tok.length < 8) return { erro: { ok: false, msg: 'Aparelho não identificado. Recarregue a página.' } };
  return { s: s, tok: tok };
}

/** Encontra (ou cria) o participante: pelo aluno da turma ou, em aula sem turma, pelo aparelho + apelido. */
function salaParticipante(s, b, tok) {
  let key, novo;
  if (s.turma) {
    const aid = texto(b.aluno, 40);
    const al = alunos().filter(function (a) { return a.id === aid && a.turma === s.turma.id; })[0];
    if (!al) return { erro: 'Escolha o seu nome na lista da turma.' };
    key = 'a:' + aid; novo = { nick: nomePublico(al.nome), nome: al.nome, aid: aid };
  } else {
    if (s.j[tok] && !b.nick) return { j: s.j[tok] };
    const nick = texto(b.nick, 18);
    if (nick.replace(/[^A-Za-zÀ-ÿ0-9]/g, '').length < 2) return { erro: 'Digite o seu nome (pelo menos 2 letras).' };
    const ch = nickChave(nick);
    if (Object.keys(s.j).some(function (k) { return k !== tok && nickChave(s.j[k].nick) === ch; })) return { erro: 'Já tem alguém com esse nome na aula. Acrescente a inicial do sobrenome (ex.: ' + nick.split(' ')[0] + ' S.).' };
    key = tok; novo = { nick: nick, nome: nick, aid: '' };
  }
  let j = s.j[key];
  if (!j) {
    if (Object.keys(s.j).length >= SALA_MAX) return { erro: 'A aula já está com ' + SALA_MAX + ' participantes.' };
    j = s.j[key] = { nick: novo.nick, nome: novo.nome, aid: novo.aid, f: {}, tent: 0, em: Date.now(), ult: '' };
  } else if (!s.turma) { j.nick = novo.nick; j.nome = novo.nome; }
  return { j: j };
}

function salaEntrar(b) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, retry: true, msg: 'Servidor ocupado. Tente de novo.' };
  try {
    const c = salaConferir(b);
    if (c.erro) return c.erro;
    const s = c.s, sala = { cod: s.cod, nome: s.nome, fases: salaFases(s), fase: salaFases(s)[0], seq: s.seq !== false, turma: s.turma ? s.turma.nome : '' };
    if (s.turma && !b.aluno) {
      const lista = alunos().filter(function (a) { return a.turma === s.turma.id; }).map(function (a) { return { id: a.id, nome: a.nome }; });
      return { ok: true, escolher: true, sala: sala, alunos: lista };
    }
    if (!s.turma && !b.nick) return { ok: true, pedirNome: true, sala: sala };
    const p = salaParticipante(s, b, c.tok);
    if (p.erro) return { ok: false, msg: p.erro };
    salaGravar(s);
    const r0 = salaResumo(s, p.j);
    return { ok: true, nick: p.j.nick, aluno: p.j.aid, melhores: r0.fases, melhor: r0.total, sala: sala };
  } finally { lock.releaseLock(); }
}

function salaEnviar(b) {
  const pre = salaConferir(b);
  if (pre.erro) return pre.erro;
  const n = inteiro(b.n), fs = salaFases(pre.s);
  if (fs.indexOf(n) < 0) return { ok: false, msg: 'Nesta aula valem apenas os desafios de ' + fs.join(', ') + ' discos.' };
  const r = Engine.replay(n, String(b.log || ''));
  if (!r.ok) return { ok: false, msg: 'Partida inválida (' + r.erro + ').' };
  if (!r.solved) return { ok: false, msg: 'A torre não foi concluída.' };
  const tempo = Math.round(Number(b.tempo) * 10) / 10;
  if (!isFinite(tempo) || tempo < (r.mov - 1) * SEG_MIN_POR_MOV || tempo > 4 * 3600) return { ok: false, msg: 'Tempo inválido.' };
  const err = inteiro(b.err), dic = inteiro(b.dic);
  if ([err, dic].some(function (x) { return !(x >= 0 && x <= 100000); })) return { ok: false, msg: 'Telemetria inválida.' };
  const tf = Engine.tempoFinal(n, r.mov, tempo, err, dic, r.und), envio = texto(b.id, 80), pen = Math.round((tf - tempo) * 10) / 10;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, retry: true, msg: 'Servidor ocupado.' };
  try {
    const c = salaConferir(b);
    if (c.erro) return c.erro;
    const s = c.s, p = salaParticipante(s, b, c.tok);
    if (p.erro) return { ok: false, sair: true, msg: 'Entre na aula de novo. ' + p.erro };
    const j = p.j;
    if (!j.f) j.f = {};
    const idx = fs.indexOf(n);
    if (s.seq !== false && idx > 0 && !j.f[fs[idx - 1]]) return { ok: false, bloqueado: true, msg: 'Conclua primeiro o desafio de ' + fs[idx - 1] + ' discos para liberar o de ' + n + '.' };
    const resp = function (extra) {
      const pub = salaPublica(s).placar, pos = pub.findIndex(function (x) { return x.nick === j.nick; }) + 1, eu = pub[pos - 1];
      const o = { ok: true, n: n, tf: tf, pen: pen, melhor: j.f[n] ? j.f[n].tf : tf, melhores: eu.fases, feitos: eu.feitos, nfases: salaFases(s).length, soma: eu.total, pos: pos, total: pub.length, tent: j.tent };
      for (const k in extra) o[k] = extra[k];
      return o;
    };
    const sh = aba('Aula');
    if (envio && (envio === j.ult || (sh.getLastRow() > 1 && sh.getRange(2, AU.ENVIO, sh.getLastRow() - 1, 1).createTextFinder(envio).matchEntireCell(true).findNext()))) return resp({ duplicado: true, recorde: false });
    sh.appendRow([new Date(), s.cod, celula(s.nome), celula(s.turma ? s.turma.nome : ''), n, celula(j.nome || j.nick), j.aid, c.tok, tempo, pen, tf, r.mov, err, dic, r.und, envio, "'" + String(b.log)]);
    const recorde = !j.f[n] || tf < j.f[n].tf;
    if (recorde) { j.f[n] = { tf: tf, tempo: tempo, pen: pen }; j.em = Date.now(); }
    j.tent++; j.ult = envio;
    salaGravar(s);
    return resp({ recorde: recorde });
  } finally { lock.releaseLock(); }
}

/* ---------- Desempenho: tempo médio por fase e nível de cada aluno ----------
 * Lê as partidas do campeonato (Tentativas) e do Modo Aula (Aula). Os níveis são indicadores
 * pedagógicos (não um teste padronizado):
 *   4 Avançado        concluiu 7+ discos com eficiência ≥ 90% e sem dicas
 *   3 Proficiente     concluiu 5+ discos com eficiência ≥ 85% e sem dicas
 *   2 Em desenvolvimento  concluiu 4+ discos com eficiência ≥ 60%
 *   1 Inicial         demais casos (já concluiu ao menos uma fase)
 * Eficiência = mínimo de movimentos ÷ movimentos feitos. */
function nivelDe(ps) {
  const tem = function (nmin, ef, semDica) { return ps.some(function (p) { return p.n >= nmin && p.ef >= ef && (!semDica || p.dic === 0); }); };
  return tem(7, 90, true) ? 4 : tem(5, 85, true) ? 3 : tem(4, 60, false) ? 2 : 1;
}
/** Todas as partidas concluídas (campeonato, Modo Aula e treino), num formato comum. */
function partidas(fonte, ft, tnome) {
  const ps = [];
  const num = function (v) { return Number(String(v).replace(',', '.')) || 0; };
  const quando = function (v) { return new Date(v).getTime() || 0; };
  if (fonte === 'todos' || fonte === 'campeonato') linhas('Tentativas').forEach(function (v) {
    if (ft && String(v[T.TID - 1]) !== ft) return;
    ps.push({ chave: 'a:' + v[T.AID - 1], nome: semApostrofo(v[T.NOME - 1]), turma: semApostrofo(v[T.TURMA - 1]), n: inteiro(v[T.N - 1]), mov: inteiro(v[T.MOV - 1]),
      tempo: num(v[T.TEMPO - 1]), tf: num(v[T.TF - 1]), err: inteiro(v[T.ERR - 1]), dic: inteiro(v[T.DIC - 1]), und: inteiro(v[T.UND - 1]), rein: inteiro(v[T.REIN - 1]),
      quando: quando(v[T.DATA - 1]), fonte: 'campeonato' });
  });
  if (fonte === 'todos' || fonte === 'aula') linhas('Aula').forEach(function (v) {
    const turma = semApostrofo(v[AU.TURMA - 1]);
    if (ft && turma !== tnome[ft]) return;
    const aid = String(v[AU.AID - 1] || ''), nome = semApostrofo(v[AU.NICK - 1]);
    ps.push({ chave: aid ? 'a:' + aid : 'n:' + nickChave(nome) + '|' + v[AU.COD - 1], nome: nome, turma: turma, n: inteiro(v[AU.N - 1]), mov: inteiro(v[AU.MOV - 1]),
      tempo: num(v[AU.TEMPO - 1]), tf: num(v[AU.TF - 1]), err: inteiro(v[AU.ERR - 1]), dic: inteiro(v[AU.DIC - 1]), und: inteiro(v[AU.UND - 1]), rein: 0,
      quando: quando(v[AU.DATA - 1]), fonte: 'aula' });
  });
  if (fonte === 'todos' || fonte === 'treino') linhas('Treino').forEach(function (v) {
    const tid = String(v[TR.TID - 1] || '');
    if (ft && tid !== ft) return;
    const aid = String(v[TR.AID - 1] || ''), tok = String(v[TR.TOK - 1] || '');
    ps.push({ chave: aid ? 'a:' + aid : 'd:' + tok, nome: aid ? semApostrofo(v[TR.NOME - 1]) : 'Anônimo · aparelho ' + tok.slice(-4).toUpperCase(), anonimo: !aid,
      turma: semApostrofo(v[TR.TURMA - 1]), n: inteiro(v[TR.N - 1]), mov: inteiro(v[TR.MOV - 1]), tempo: num(v[TR.TEMPO - 1]), tf: num(v[TR.TF - 1]),
      err: inteiro(v[TR.ERR - 1]), dic: inteiro(v[TR.DIC - 1]), und: inteiro(v[TR.UND - 1]), rein: inteiro(v[TR.REIN - 1]), quando: quando(v[TR.DATA - 1]), fonte: 'treino' });
  });
  ps.forEach(function (p) { p.ef = p.mov > 0 ? Math.min(100, Engine.min(p.n) / p.mov * 100) : 0; });
  return ps;
}

function desempenho(b) {
  const fonte = ['campeonato', 'aula', 'treino'].indexOf(b.fonte) >= 0 ? b.fonte : 'todos';
  const tnome = {}; turmas().forEach(function (t) { tnome[t.id] = t.nome; });
  const ft = b.turma ? String(b.turma) : '';
  const ps = partidas(fonte, ft, tnome);
  const r1 = function (x) { return Math.round(x * 10) / 10; };
  const media = function (l) { return l.length ? l.reduce(function (a, b) { return a + b; }, 0) / l.length : null; };
  const mediana = function (l) { if (!l.length) return null; const o = l.slice().sort(function (a, b) { return a - b; }), m = Math.floor(o.length / 2); return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };
  const porFase = FASES.map(function (n) {
    const l = ps.filter(function (p) { return p.n === n; }), t = l.map(function (p) { return p.tempo; });
    const al = {}; l.forEach(function (p) { al[p.chave] = 1; });
    return { n: n, minimo: Engine.min(n), partidas: l.length, alunos: Object.keys(al).length,
      tempoMedio: l.length ? r1(media(t)) : null, tempoMediano: l.length ? r1(mediana(t)) : null,
      movMedio: l.length ? r1(media(l.map(function (p) { return p.mov; }))) : null,
      eficiencia: l.length ? Math.round(media(l.map(function (p) { return p.ef; }))) : null,
      errosMedio: l.length ? r1(media(l.map(function (p) { return p.err; }))) : null,
      semDica: l.length ? Math.round(l.filter(function (p) { return p.dic === 0; }).length / l.length * 100) : null };
  });
  const grupos = {};
  ps.forEach(function (p) { (grupos[p.chave] = grupos[p.chave] || []).push(p); });
  const alunosOut = Object.keys(grupos).map(function (k) {
    const l = grupos[k], ult = l.reduce(function (a, b) { return b.quando > a.quando ? b : a; });
    const maior = Math.max.apply(null, l.map(function (p) { return p.n; }));
    const naMaior = l.filter(function (p) { return p.n === maior; });
    return { nome: ult.nome, turma: ult.turma, partidas: l.length, maiorFase: maior,
      eficiencia: Math.round(Math.max.apply(null, naMaior.map(function (p) { return p.ef; }))),
      melhorTempo: r1(Math.min.apply(null, naMaior.map(function (p) { return p.tempo; }))),
      dicas: l.reduce(function (a, p) { return a + p.dic; }, 0), erros: l.reduce(function (a, p) { return a + p.err; }, 0),
      nivel: nivelDe(l), ultima: ult.quando, fontes: Object.keys(l.reduce(function (o, p) { o[p.fonte] = 1; return o; }, {})) };
  }).sort(function (a, b) { return b.nivel - a.nivel || b.maiorFase - a.maiorFase || b.eficiencia - a.eficiencia || a.nome.localeCompare(b.nome, 'pt-BR'); });
  const niveis = { 1: 0, 2: 0, 3: 0, 4: 0 };
  alunosOut.forEach(function (a) { niveis[a.nivel]++; });
  return { ok: true, fonte: fonte, turma: ft, total: ps.length, porFase: porFase, alunos: alunosOut, niveis: niveis };
}

function treinoRegistro() { return String(config().treino_registro || 'SIM').toUpperCase() !== 'NAO'; }

/** Partida do modo Treino: não entra no ranking; fica na aba Treino para pesquisa e acompanhamento.
 *  Anônima (só o aparelho), a não ser que o aparelho já esteja identificado no campeonato com turma e código válidos. */
function registrarTreino(b) {
  const n = inteiro(b.n);
  if (FASES.indexOf(n) < 0) return { ok: false, msg: 'Fase inválida.' };
  const r = Engine.replay(n, String(b.log || ''));
  if (!r.ok) return { ok: false, msg: 'Partida inválida (' + r.erro + ').' };
  if (!r.solved) return { ok: false, msg: 'A torre não foi concluída.' };
  const tempo = Math.round(Number(b.tempo) * 10) / 10;
  if (!isFinite(tempo) || tempo < (r.mov - 1) * SEG_MIN_POR_MOV || tempo > 4 * 3600) return { ok: false, msg: 'Tempo inválido.' };
  const err = inteiro(b.err), dic = inteiro(b.dic), rein = inteiro(b.rein);
  if ([err, dic, rein].some(function (x) { return !(x >= 0 && x <= 100000); })) return { ok: false, msg: 'Telemetria inválida.' };
  const tok = texto(b.tok, 40);
  if (tok.length < 8) return { ok: false, msg: 'Aparelho não identificado.' };
  if (!treinoRegistro()) return { ok: true, gravado: false };
  let turma = null, aluno = null;
  if (b.turma && b.aluno) { const id = identificar(b); if (!id.erro) { turma = id.turma; aluno = id.aluno; } }
  const envio = texto(b.id, 80), tf = Engine.tempoFinal(n, r.mov, tempo, err, dic, r.und);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, retry: true, msg: 'Servidor ocupado.' };
  try {
    const sh = aba('Treino');
    if (envio && sh.getLastRow() > 1 && sh.getRange(2, TR.ENVIO, sh.getLastRow() - 1, 1).createTextFinder(envio).matchEntireCell(true).findNext())
      return { ok: true, gravado: true, duplicado: true, anonimo: !aluno };
    const min = Engine.min(n);
    sh.appendRow([new Date(), tok, turma ? turma.id : '', turma ? celula(turma.nome) : '', aluno ? aluno.id : '', aluno ? celula(aluno.nome) : '', n, min, r.mov,
      Math.round(Math.min(1, min / r.mov) * 100), tempo, tf, err, dic, r.und, rein, envio, "'" + String(b.log)]);
    return { ok: true, gravado: true, anonimo: !aluno };
  } finally { lock.releaseLock(); }
}

/** Exportação para pesquisa: uma linha por partida (todas as fontes). Com anonimo=true, nomes viram códigos P001, P002…
 *  (o mesmo participante recebe sempre o mesmo código) e o aparelho não aparece. */
function pesquisa(b) {
  const tnome = {}; turmas().forEach(function (t) { tnome[t.id] = t.nome; });
  const ps = partidas('todos', b.turma ? String(b.turma) : '', tnome).sort(function (a, c) { return a.quando - c.quando; });
  const anon = b.anonimo !== false, cod = {}; let k = 0;
  const niveis = {}, grupos = {};
  ps.forEach(function (p) { (grupos[p.chave] = grupos[p.chave] || []).push(p); });
  Object.keys(grupos).forEach(function (c) { niveis[c] = nivelDe(grupos[c]); });
  const linhasOut = ps.map(function (p) {
    if (!cod[p.chave]) cod[p.chave] = 'P' + String(++k).padStart(3, '0');
    return { fonte: p.fonte, data: p.quando ? new Date(p.quando).toISOString() : '', turma: p.turma || '', participante: anon ? cod[p.chave] : p.nome,
      identificado: !p.anonimo, fase: p.n, minimo: Engine.min(p.n), movimentos: p.mov, eficiencia: Math.round(p.ef), tempo: p.tempo, tempoFinal: p.tf || '',
      erros: p.err, dicas: p.dic, desfazer: p.und, reinicios: p.rein, nivelParticipante: niveis[p.chave] };
  });
  return { ok: true, anonimo: anon, linhas: linhasOut };
}

function contarFinal(aid) {
  const fc = finalCfg();
  return linhas('Tentativas', T.FINAL).filter(function (v) { return String(v[T.AID - 1]) === aid && String(v[T.FINAL - 1]) === 'SIM' && Number(v[T.N - 1]) === fc.fase; }).length;
}

/** Melhor marca atual do aluno na fase (pontos ou tempo final, conforme a modalidade). null = sem marca. */
function melhorAtual(aid, n, final) {
  if (final) {
    const f = resultadoFinal().filter(function (x) { return x.id === aid; })[0];
    return f && f.tf != null ? f.tf : null;
  }
  const rows = agregar();
  for (let i = 0; i < rows.length; i++) if (rows[i].id === aid) {
    if (modalidade() === 'tempo') return rows[i].tfases[n] ? rows[i].tfases[n].tf : null;
    return rows[i].fases[n] ? rows[i].fases[n].pts : null;
  }
  return null;
}

/* ============================================================= ranking */
function tempoFinalDaLinha(v) {
  const tf = Number(v[T.TF - 1]);
  if (v[T.TF - 1] !== '' && v[T.TF - 1] != null && isFinite(tf)) return tf;
  return Engine.tempoFinal(Number(v[T.N - 1]), Number(v[T.MOV - 1]), Number(v[T.TEMPO - 1]), Number(v[T.ERR - 1]), Number(v[T.DIC - 1]), Number(v[T.UND - 1]));
}

/** Agrega as tentativas da classificatória: melhor por pontos (fases) e melhor por tempo final (tfases). */
function agregar() {
  const tmap = {}, amap = {};
  turmas().forEach(function (t) { tmap[t.id] = t; });
  alunos().forEach(function (a) { amap[a.id] = a; });
  const mapa = {};
  linhas('Tentativas', T.TF).forEach(function (v) {
    if (String(v[T.FINAL - 1]) === 'SIM') return;                 // tentativas da final ficam à parte
    const aid = String(v[T.AID - 1]), al = amap[aid];
    if (!al || !tmap[al.turma]) return;                           // aluno ou turma excluídos
    const n = Number(v[T.N - 1]); if (FASES.indexOf(n) < 0) return;
    const quando = v[0] instanceof Date ? v[0].getTime() : Date.parse(v[0]) || 0;
    const j = mapa[aid] || (mapa[aid] = { id: aid, nome: al.nome, turma: tmap[al.turma].nome, fases: {}, tfases: {}, atualizado: 0 });
    if (quando > j.atualizado) j.atualizado = quando;
    const mov = Number(v[T.MOV - 1]), und = Number(v[T.UND - 1]), tempo = Number(v[T.TEMPO - 1]), err = Number(v[T.ERR - 1]), dic = Number(v[T.DIC - 1]);
    const f = { pts: Number(v[T.PTS - 1]), mov: mov, und: und, tempo: tempo, err: err, dic: dic };
    const a = j.fases[n];
    if (!a || f.pts > a.pts || (f.pts === a.pts && f.tempo < a.tempo)) j.fases[n] = f;
    const tf = tempoFinalDaLinha(v);
    const g = { tf: tf, tempo: tempo, pen: Math.round((tf - tempo) * 10) / 10, mov: mov, quando: quando };
    const b = j.tfases[n];
    if (!b || tf < b.tf || (tf === b.tf && quando < b.quando)) j.tfases[n] = g;
  });
  return Object.keys(mapa).map(function (k) { return mapa[k]; });
}

/** Ordena conforme a modalidade e calcula total e desempates. */
function classificacao(rows) {
  const porTempo = modalidade() === 'tempo';
  rows.forEach(function (j) {
    j.totalPts = Object.keys(j.fases).reduce(function (s, n) { return s + j.fases[n].pts; }, 0);
    j.tempoSomado = Math.round(Object.keys(j.fases).reduce(function (s, n) { return s + j.fases[n].tempo; }, 0) * 10) / 10;
    const tf = fasesTempo().filter(function (n) { return j.tfases[n]; });
    j.completas = tf.length;
    j.totalTempo = Math.round(tf.reduce(function (s, n) { return s + j.tfases[n].tf; }, 0) * 10) / 10;
    j.penTotal = Math.round(tf.reduce(function (s, n) { return s + j.tfases[n].pen; }, 0) * 10) / 10;
    const maior = fasesTempo()[fasesTempo().length - 1];
    j.tfMaior = j.tfases[maior] ? j.tfases[maior].tf : Infinity;
    j.concluiu = j.completas === fasesTempo().length ? Math.max.apply(null, tf.map(function (n) { return j.tfases[n].quando; })) : Infinity;
  });
  if (porTempo) {
    rows.sort(function (a, b) {
      return b.completas - a.completas || a.totalTempo - b.totalTempo || a.penTotal - b.penTotal || a.tfMaior - b.tfMaior || a.concluiu - b.concluiu || a.nome.localeCompare(b.nome, 'pt-BR');
    });
  } else {
    rows.sort(function (a, b) { return b.totalPts - a.totalPts || a.tempoSomado - b.tempoSomado || a.nome.localeCompare(b.nome, 'pt-BR'); });
  }
  return rows;
}

function escreverRanking(rows) {
  const sh = atualizarCabecalho('Ranking');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, CAB.Ranking.length).clearContent();
  if (!rows.length) return;
  const porTempo = modalidade() === 'tempo';
  const dados = rows.map(function (j, i) {
    const cels = FASES.map(function (n) {
      if (porTempo) return fasesTempo().indexOf(n) >= 0 && j.tfases[n] ? j.tfases[n].tf : '';
      return j.fases[n] ? j.fases[n].pts : '';
    });
    const total = porTempo ? (j.completas === fasesTempo().length ? j.totalTempo : 'incompleto (' + j.completas + '/' + fasesTempo().length + ')') : j.totalPts;
    const desemp = porTempo ? 'penalidades ' + j.penTotal + ' s' : 'tempo somado ' + j.tempoSomado + ' s';
    return [i + 1, celula(j.nome), celula(j.turma)].concat(cels).concat([total, desemp, new Date(j.atualizado)]);
  });
  sh.getRange(2, 1, dados.length, CAB.Ranking.length).setValues(dados);
}

/** Resultado da Grande Final: melhor tempo final de cada finalista, em ordem. */
function resultadoFinal() {
  const fc = finalCfg();
  if (!fc.alunos.length) return [];
  const classif = classificacao(agregar()), pos = {};
  classif.forEach(function (j, i) { pos[j.id] = i + 1; });
  const tmap = {}, amap = {};
  turmas().forEach(function (t) { tmap[t.id] = t; });
  alunos().forEach(function (a) { amap[a.id] = a; });
  const res = {};
  fc.alunos.forEach(function (aid) {
    const al = amap[aid]; if (!al) return;
    res[aid] = { id: aid, nome: nomePublico(al.nome), turma: tmap[al.turma] ? tmap[al.turma].nome : '', tf: null, tempo: null, pen: null, usadas: 0, classif: pos[aid] || 9999 };
  });
  linhas('Tentativas', T.TF).forEach(function (v) {
    if (String(v[T.FINAL - 1]) !== 'SIM' || Number(v[T.N - 1]) !== fc.fase) return;
    const r = res[String(v[T.AID - 1])]; if (!r) return;
    r.usadas++;
    const tf = tempoFinalDaLinha(v), tempo = Number(v[T.TEMPO - 1]);
    if (r.tf == null || tf < r.tf) { r.tf = tf; r.tempo = tempo; r.pen = Math.round((tf - tempo) * 10) / 10; }
  });
  return Object.keys(res).map(function (k) { return res[k]; }).sort(function (a, b) {
    if (a.tf == null && b.tf == null) return a.classif - b.classif;
    if (a.tf == null) return 1;
    if (b.tf == null) return -1;
    return a.tf - b.tf || a.classif - b.classif;
  });
}

function ranking() {
  const c = cache().get('ranking');
  if (c) return JSON.parse(c);
  const rows = classificacao(agregar()).map(function (j) {
    const tf = {};
    fasesTempo().forEach(function (n) { if (j.tfases[n]) tf[n] = { tf: j.tfases[n].tf, tempo: j.tfases[n].tempo, pen: j.tfases[n].pen }; });
    return { id: j.id, nome: nomePublico(j.nome), turma: j.turma, fases: j.fases, total: j.totalPts, tfases: tf, completas: j.completas, totalTempo: j.totalTempo, penTotal: j.penTotal, atualizado: j.atualizado };
  });
  const fc = finalCfg();
  const res = {
    ok: true, nome: config().nome, aberto: aberto(), modalidade: modalidade(), fasesTempo: fasesTempo(), pen: Engine.PEN, rows: rows, treinoRegistro: treinoRegistro(),
    final: { status: fc.status, fase: fc.fase, tentativas: fc.tentativas, alunos: fc.alunos, resultado: fc.status === 'nao' ? [] : resultadoFinal() }
  };
  const s = JSON.stringify(res);
  if (s.length < 90000) cache().put('ranking', s, 10);
  return res;
}

/* ===================================================== área do professor */
function admin(b) {
  const c = cache();
  const falhas = Number(c.get('falhas') || 0);
  if (falhas >= 20) return { ok: false, msg: 'Muitas tentativas de senha. Aguarde 5 minutos.' };
  const senha = String(config().senha_professor || '');
  if (!senha || String(b.senha || '') !== senha) {
    c.put('falhas', String(falhas + 1), 300);
    return { ok: false, auth: false, msg: 'Senha do professor incorreta.' };
  }
  const op = b.op;
  if (op === 'painel') return painel();
  if (op === 'desempenho') return desempenho(b);
  if (op === 'pesquisa') return pesquisa(b);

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
    else if (op === 'final') r = salvarFinal(b);
    else if (op === 'sala') r = salvarSala(b);
    else return { ok: false, msg: 'Operação desconhecida.' };
    limparCache();
    if (r.ok && ['removerAluno', 'excluirTurma', 'renomearTurma', 'config'].indexOf(op) >= 0) escreverRanking(classificacao(agregar()));
    if (!r.ok) return r;
    const p = painel(); p.msg = r.msg; return p;
  } finally {
    lock.releaseLock();
  }
}

function painel() {
  const a = alunos(), fc = finalCfg();
  return {
    ok: true,
    config: { nome: config().nome, aberto: aberto(), modalidade: modalidade(), fases: fasesTempo(), abreviar: abreviar(), treino: treinoRegistro() },
    final: { status: fc.status, fase: fc.fase, tentativas: fc.tentativas, alunos: fc.alunos },
    sala: salaPublica(salaLer()),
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
  return { ok: true, inseridos: novos.length, msg: novos.length + (novos.length === 1 ? ' aluno adicionado' : ' alunos adicionados') + ' à turma ' + t.nome + '.' };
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
  if (b.abreviar != null) setConfig('nomes_publicos', b.abreviar ? 'ABREVIADO' : 'COMPLETO');
  if (b.treino != null) setConfig('treino_registro', b.treino ? 'SIM' : 'NAO');
  if (b.modalidade != null) {
    if (['pontos', 'tempo'].indexOf(b.modalidade) < 0) return { ok: false, msg: 'Modalidade inválida.' };
    setConfig('modalidade', b.modalidade.toUpperCase());
  }
  if (b.fases != null) {
    const f = Array.isArray(b.fases) ? b.fases.map(inteiro).filter(function (n, i, a) { return FASES.indexOf(n) >= 0 && a.indexOf(n) === i; }).sort(function (x, y) { return x - y; }) : [];
    if (!f.length) return { ok: false, msg: 'Escolha pelo menos uma fase.' };
    setConfig('fases_tempo', f.join(','));
  }
  if (b.novaSenha != null) {
    const s = String(b.novaSenha);
    if (s.length < 6) return { ok: false, msg: 'A nova senha precisa ter pelo menos 6 caracteres.' };
    setConfig('senha_professor', s);
  }
  return { ok: true, msg: 'Configurações salvas.' };
}

function salvarFinal(b) {
  const status = String(b.status || '');
  if (['nao', 'aberta', 'encerrada'].indexOf(status) < 0) return { ok: false, msg: 'Situação da final inválida.' };
  const fase = inteiro(b.fase), tent = inteiro(b.tentativas);
  if (FASES.indexOf(fase) < 0) return { ok: false, msg: 'Fase da final inválida.' };
  if (!(tent >= 1 && tent <= 5)) return { ok: false, msg: 'Número de tentativas inválido (1 a 5).' };
  const ids = Array.isArray(b.alunos) ? b.alunos.map(String) : [];
  const validos = {};
  alunos().forEach(function (a) { validos[a.id] = 1; });
  const lista = ids.filter(function (x, i) { return validos[x] && ids.indexOf(x) === i; }).slice(0, 30);
  if (status !== 'nao' && lista.length < 2) return { ok: false, msg: 'Escolha pelo menos 2 finalistas.' };
  setConfig('final_status', status === 'aberta' ? 'ABERTA' : status === 'encerrada' ? 'ENCERRADA' : 'NAO');
  setConfig('final_fase', String(fase));
  setConfig('final_tentativas', String(tent));
  setConfig('final_alunos', lista.join(','));
  const msgs = { nao: 'Grande Final salva (ainda fechada).', aberta: 'Grande Final ABERTA para ' + lista.length + ' finalistas.', encerrada: 'Grande Final encerrada. O pódio está no Telão.' };
  return { ok: true, msg: msgs[status] };
}

/* ====================================================== Telão ao vivo */
/** Finalista envia o estado do tabuleiro durante a Grande Final (guardado só no cache, não na planilha). */
function enviarAoVivo(b) {
  const fc = finalCfg();
  if (fc.status !== 'aberta') return { ok: false, msg: 'A Grande Final não está aberta.' };
  const id = identificar(b);
  if (id.erro) return { ok: false, msg: id.erro };
  if (fc.alunos.indexOf(id.aluno.id) < 0) return { ok: false, msg: 'Você não está entre os finalistas.' };
  const n = fc.fase;
  const pegs = Array.isArray(b.pegs) && b.pegs.length === 3 ? b.pegs.map(function (st) {
    return Array.isArray(st) ? st.map(inteiro).filter(function (k) { return k >= 1 && k <= n; }).slice(0, n) : [];
  }) : [[], [], []];
  const total = pegs[0].length + pegs[1].length + pegs[2].length;
  if (total !== n) return { ok: false, msg: 'Estado inválido.' };
  const num = function (v, max) { v = Number(v); return isFinite(v) && v >= 0 ? Math.min(v, max) : 0; };
  const estado = {
    id: id.aluno.id, pegs: pegs, mov: num(b.mov, 100000), t: Math.round(num(b.t, 14400) * 10) / 10,
    err: num(b.err, 100000), dic: num(b.dic, 100000), und: num(b.und, 100000), fim: b.fim === true, em: Date.now()
  };
  cache().put('aovivo:' + id.aluno.id, JSON.stringify(estado), AO_VIVO_TTL);
  return { ok: true };
}

/** Estado ao vivo de todos os finalistas, para o Telão. */
function aoVivo() {
  const fc = finalCfg();
  if (fc.status === 'nao') return { ok: true, status: 'nao', jogadores: [] };
  const got = cache().getAll(fc.alunos.map(function (a) { return 'aovivo:' + a; })) || {};
  const amap = {}, tmap = {};
  alunos().forEach(function (a) { amap[a.id] = a; });
  turmas().forEach(function (t) { tmap[t.id] = t; });
  const jogadores = fc.alunos.filter(function (a) { return amap[a]; }).map(function (aid) {
    const al = amap[aid], raw = got['aovivo:' + aid];
    const e = raw ? JSON.parse(raw) : null;
    return { id: aid, nome: nomePublico(al.nome), turma: tmap[al.turma] ? tmap[al.turma].nome : '', estado: e };
  });
  return { ok: true, status: fc.status, fase: fc.fase, tentativas: fc.tentativas, agora: Date.now(), jogadores: jogadores };
}
