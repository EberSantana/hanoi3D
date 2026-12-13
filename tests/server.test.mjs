// Testes do servidor Apps Script (Code.gs) com uma planilha simulada em memória.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mockEnv } from './gasmock.mjs';

const solucao = (E, n) => { const p = E.init(n), l = []; for (let m; (m = E.next(p, n));) { E.apply(p, m[0], m[1]); l.push('' + m[0] + m[1]); } return l.join(','); };

function comTurma(alunos = ['Ana Souza', 'Bruno Lima', 'Carla Dias']) {
  const env = mockEnv();
  const r = env.admin('criarTurma', { nome: '2º Informática', alunos: alunos.map((nome, i) => ({ nome, matricula: '00' + i })) });
  assert.equal(r.ok, true, r.msg);
  const t = r.turmas[0];
  const al = nome => t.alunos.find(a => a.nome === nome).id;
  const base = (n, nome = 'Ana Souza', extra = {}) => ({ acao: 'registrar', turma: t.id, aluno: al(nome), codigo: t.codigo, cid: 'c1', n, log: solucao(env.Engine, n), tempo: (2 ** n - 1) * 0.5, err: 0, dic: 0, rein: 0, id: 'id-' + Math.random(), ...extra });
  return { ...env, t, al, base };
}

test('setup cria as abas e uma senha de professor aleatória', () => {
  const { sheets, senha } = mockEnv();
  assert.deepEqual(Object.keys(sheets).sort(), ['Alunos', 'Aula', 'Config', 'Ranking', 'Tentativas', 'Treino', 'Turmas']);
  assert.match(senha, /^[A-Z2-9]{10}$/);
});

test('professor: senha errada é recusada e há bloqueio após 20 tentativas', () => {
  const { post, admin } = mockEnv();
  for (let i = 0; i < 20; i++) assert.equal(post({ acao: 'admin', senha: 'x', op: 'painel' }).ok, false);
  assert.match(admin('painel').msg, /Muitas tentativas/);
});

test('professor: criar turma gera código de 6 caracteres sem ambiguidades e importa alunos', () => {
  const { t } = comTurma();
  assert.match(t.codigo, /^[A-HJKMNP-Z2-9]{6}$/);
  assert.deepEqual(t.alunos.map(a => a.nome), ['Ana Souza', 'Bruno Lima', 'Carla Dias']);
  assert.equal(t.alunos[0].matricula, '000', 'matrícula com zero à esquerda preservada');
});

test('professor: duplicados e nomes curtos são ignorados; turma repetida é recusada', () => {
  const { admin, t } = comTurma();
  const r = admin('addAlunos', { turma: t.id, alunos: [{ nome: 'ana souza' }, { nome: 'Davi Reis' }, { nome: 'Davi Reis' }, { nome: 'X' }] });
  assert.match(r.msg, /1 aluno/);
  assert.equal(admin('criarTurma', { nome: '2º informática', alunos: [] }).ok, false);
});

test('público: lista turmas e alunos sem expor código nem matrícula', () => {
  const { get, t } = comTurma();
  const tl = get({ acao: 'turmas' });
  assert.deepEqual(tl.turmas, [{ id: t.id, nome: '2º Informática' }]);
  const al = get({ acao: 'alunos', turma: t.id });
  assert.deepEqual(Object.keys(al.alunos[0]).sort(), ['id', 'nome']);
  assert.ok(!JSON.stringify(tl).includes(t.codigo) && !JSON.stringify(al).includes(t.codigo));
  assert.equal(get({ acao: 'alunos', turma: 'nada' }).ok, false);
});

test('identificação: turma + nome + código (maiúsculas/minúsculas indiferente)', () => {
  const { post, t, al } = comTurma();
  assert.equal(post({ acao: 'validar', turma: t.id, aluno: al('Bruno Lima'), codigo: ' ' + t.codigo.toLowerCase() }).ok, true);
  assert.match(post({ acao: 'validar', turma: t.id, aluno: al('Bruno Lima'), codigo: 'ZZZZZZ' }).msg, /Código/);
  assert.match(post({ acao: 'validar', turma: 'x', aluno: al('Bruno Lima'), codigo: t.codigo }).msg, /Turma/);
  assert.match(post({ acao: 'validar', turma: t.id, aluno: 'x', codigo: t.codigo }).msg, /Aluno/);
});

test('código de uma turma não vale para aluno de outra turma', () => {
  const env = comTurma();
  const r2 = env.admin('criarTurma', { nome: '3º Info', alunos: [{ nome: 'Eva Melo' }] });
  const t2 = r2.turmas.find(t => t.nome === '3º Info');
  assert.match(env.post({ acao: 'validar', turma: t2.id, aluno: t2.alunos[0].id, codigo: env.t.codigo }).msg, /Código/);
  assert.match(env.post({ acao: 'validar', turma: env.t.id, aluno: t2.alunos[0].id, codigo: env.t.codigo }).msg, /Aluno/);
});

test('novo código invalida o anterior', () => {
  const { admin, post, t, al } = comTurma();
  const novo = admin('novoCodigo', { turma: t.id }).turmas[0].codigo;
  assert.notEqual(novo, t.codigo);
  assert.equal(post({ acao: 'validar', turma: t.id, aluno: al('Ana Souza'), codigo: t.codigo }).ok, false);
  assert.equal(post({ acao: 'validar', turma: t.id, aluno: al('Ana Souza'), codigo: novo }).ok, true);
});

test('registrar todas as fases: pontos recalculados; nome e turma vêm da planilha', () => {
  const { post, get, base, admin } = comTurma();
  admin('config', { modalidade: 'pontos' });
  let total = 0;
  for (const n of [3, 4, 5, 6, 7, 8]) {
    const r = post(base(n, 'Ana Souza', { pts: 999999, nome: 'Hacker' }));
    assert.equal(r.ok, true, r.msg);
    assert.equal(r.pts, 1000 * (n - 2));
    total += r.pts;
  }
  const rk = get({ acao: 'ranking' });
  assert.equal(rk.rows.length, 1);
  assert.equal(rk.rows[0].nome, 'Ana Souza');
  assert.equal(rk.rows[0].turma, '2º Informática');
  assert.equal(rk.rows[0].total, total);
});

test('recusa: fase inválida, torre incompleta, movimento ilegal, desfazer forjado, tempo e telemetria', () => {
  const { post, base, Engine } = comTurma();
  for (const n of [2, 9, 0, -1, 3.5, 'x', null, 1e9]) assert.equal(post(base(3, 'Ana Souza', { n })).ok, false, `n=${n}`);
  assert.match(post(base(3, 'Ana Souza', { log: '02,01' })).msg, /não foi concluída/);
  assert.match(post(base(3, 'Ana Souza', { log: '01,01,' + solucao(Engine, 3) })).msg, /inválida/);
  assert.match(post(base(3, 'Ana Souza', { log: 'u20,' + solucao(Engine, 3) })).msg, /inválida/);
  assert.match(post(base(8, 'Ana Souza', { tempo: 10 })).msg, /Tempo/);
  for (const tempo of [-1, 'abc', 99999]) assert.match(post(base(3, 'Ana Souza', { tempo })).msg, /Tempo/);
  assert.match(post(base(3, 'Ana Souza', { err: -5 })).msg, /Telemetria/);
  assert.match(post(base(3, 'Ana Souza', { dic: 1.5 })).msg, /Telemetria/);
  assert.match(post(base(3, 'Ana Souza', { codigo: 'ERRADO' })).msg, /Código/);
});

test('envio repetido (mesmo id) não duplica', () => {
  const { post, sheets, base } = comTurma();
  const b = base(4, 'Ana Souza', { id: 'fixo' });
  post(b); assert.equal(post(b).duplicado, true);
  assert.equal(sheets.Tentativas.getLastRow(), 2);
});

test('modalidade PONTOS: melhor marca por fase, desempate por tempo, aba Ranking preenchida', () => {
  const { post, get, sheets, base, admin } = comTurma();
  admin('config', { modalidade: 'pontos' });
  post(base(3, 'Ana Souza', { tempo: 60 }));
  assert.equal(post(base(3, 'Ana Souza', { tempo: 4 })).recorde, true);
  const r3 = post(base(3, 'Ana Souza', { tempo: 90 }));
  assert.equal(r3.recorde, false); assert.equal(r3.melhor, 1000);
  post(base(3, 'Bruno Lima', { tempo: 4 }));
  post(base(3, 'Carla Dias', { tempo: 5 }));
  const rows = get().rows;
  assert.deepEqual(rows.map(r => r.total), [1000, 1000, 1000]);
  assert.equal(rows[2].nome, 'Carla Dias');
  assert.equal(sheets.Ranking.getLastRow(), 4);
});

test('nomes com fórmula são neutralizados na planilha e exibidos como texto', () => {
  const env = mockEnv();
  const t = env.admin('criarTurma', { nome: '=SOMA(1)', alunos: [{ nome: '=IMPORTXML("x")', matricula: '+55' }] }).turmas[0];
  assert.equal(t.nome, '=SOMA(1)');
  assert.equal(String(env.sheets.Turmas.d[1][1]), "'=SOMA(1)");
  assert.equal(String(env.sheets.Alunos.d[1][3]), "'=IMPORTXML(\"x\")");
  assert.equal(t.alunos[0].matricula, '+55');
});

test('remover aluno e excluir turma tiram do ranking mas preservam as tentativas', () => {
  const { admin, post, get, sheets, base, t, al } = comTurma();
  post(base(3, 'Ana Souza')); post(base(3, 'Bruno Lima'));
  admin('removerAluno', { aluno: al('Bruno Lima') });
  assert.deepEqual(get().rows.map(r => r.nome), ['Ana Souza']);
  admin('excluirTurma', { turma: t.id });
  assert.deepEqual(get().rows, []);
  assert.equal(sheets.Tentativas.getLastRow(), 3);
  assert.equal(get({ acao: 'turmas' }).turmas.length, 0);
});

test('setup usa a modalidade TEMPO por padrão', () => {
  const { get } = mockEnv();
  assert.equal(get().modalidade, 'tempo');
});

test('renomear turma reflete no ranking', () => {
  const { admin, post, get, base, t } = comTurma();
  post(base(3));
  admin('renomearTurma', { turma: t.id, nome: '2º Info A' });
  assert.equal(get().rows[0].turma, '2º Info A');
});

test('configurações: encerrar campeonato bloqueia envios; trocar senha', () => {
  const env = comTurma();
  env.admin('config', { aberto: false, nome: 'Copa Hanói' });
  assert.match(env.post(env.base(3)).msg, /encerrado/);
  assert.equal(env.get({ acao: 'turmas' }).aberto, false);
  assert.equal(env.get().nome, 'Copa Hanói');
  assert.equal(env.admin('config', { novaSenha: '123' }).ok, false);
  assert.equal(env.admin('config', { novaSenha: 'segredo123' }).ok, true);
  assert.equal(env.admin('painel').ok, false, 'senha antiga deixa de valer');
  assert.equal(env.post({ acao: 'admin', senha: 'segredo123', op: 'painel' }).ok, true);
});

test('requisições malformadas não quebram o servidor', () => {
  const { ctx, get, admin } = mockEnv();
  assert.equal(ctx.API.doPost({ postData: { contents: '{x' } }).ok, false);
  assert.equal(ctx.API.doPost({ postData: { contents: '{"acao":"apagar"}' } }).ok, false);
  assert.equal(get({ acao: 'qualquer' }).ok, false);
  assert.equal(get({ acao: 'ping' }).ok, true);
  assert.deepEqual(get().rows, []);
  assert.equal(admin('hackear').ok, false);
  assert.equal(admin('addAlunos', { turma: 'x', alunos: 'lixo' }).ok, false);
  assert.equal(admin('criarTurma', { nome: '', alunos: null }).ok, false);
});

test('motor do servidor é idêntico ao do jogo', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const code = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
  assert.ok(code.includes(html.split('/*ENGINE*/')[1].split('/*/ENGINE*/')[0].trim()));
});

/* ======================== modalidade TEMPO ======================== */
const tf = (E, n, tempo, extra = {}) => E.tempoFinal(n, extra.mov ?? 2 ** n - 1, tempo, extra.err || 0, extra.dic || 0, extra.und || 0);

test('tempo final = tempo + penalidades (2 s/mov extra, 10 s/dica, 3 s/desfazer, 5 s/erro)', () => {
  const { Engine: E } = mockEnv();
  assert.equal(E.tempoFinal(3, 7, 10, 0, 0, 0), 10);
  assert.equal(E.tempoFinal(3, 9, 10, 0, 0, 0), 14);
  assert.equal(E.tempoFinal(3, 7, 10, 1, 1, 1), 28);
  assert.equal(E.tempoFinal(3, 7, 10.04, 0, 0, 0), 10);
  assert.equal(E.penal(4, 15, 0, 0, 0), 0);
});

test('TEMPO: servidor responde com tempo final e recorde = menor tempo', () => {
  const { post, base } = comTurma();
  const r1 = post(base(3, 'Ana Souza', { tempo: 9 }));
  assert.equal(r1.modalidade, 'tempo'); assert.equal(r1.tf, 9); assert.equal(r1.recorde, true);
  const r2 = post(base(3, 'Ana Souza', { tempo: 12 }));
  assert.equal(r2.recorde, false); assert.equal(r2.melhor, 9);
  const r3 = post(base(3, 'Ana Souza', { tempo: 6, dic: 1 }));
  assert.equal(r3.tf, 16); assert.equal(r3.pen, 10); assert.equal(r3.recorde, false);
  const r4 = post(base(3, 'Ana Souza', { tempo: 5 }));
  assert.equal(r4.recorde, true); assert.equal(r4.melhor, 5);
});

test('TEMPO: só quem completou as 4 fases (3–6) disputa o pódio; menor soma vence', () => {
  const { post, get, base } = comTurma();
  const joga = (nome, tempos) => [3, 4, 5, 6].forEach((n, i) => tempos[i] != null && post(base(n, nome, { tempo: tempos[i] })));
  joga('Ana Souza', [5, 10, 20, 40]);      // 75
  joga('Bruno Lima', [4, 9, 19, 38]);      // 70
  joga('Carla Dias', [3, 8, 18, null]);    // incompleta, mesmo sendo mais rápida
  post(base(8, 'Carla Dias', { tempo: 200 }));   // fase de honra não conta
  const rows = get().rows;
  assert.deepEqual(rows.map(r => r.nome), ['Bruno Lima', 'Ana Souza', 'Carla Dias']);
  assert.equal(rows[0].totalTempo, 70); assert.equal(rows[0].completas, 4);
  assert.equal(rows[2].completas, 3);
  assert.equal(rows[2].tfases[8], undefined);
});

test('TEMPO: desempate 1) menos penalidades 2) melhor tempo na fase de 6 3) quem concluiu primeiro', () => {
  const { post, get, base } = comTurma(['Ana Souza', 'Bruno Lima', 'Carla Dias', 'Davi Reis']);
  const joga = (nome, n3, extra3 = {}, n6 = 40) => { post(base(3, nome, { tempo: n3, ...extra3 })); post(base(4, nome, { tempo: 10 })); post(base(5, nome, { tempo: 20 })); post(base(6, nome, { tempo: n6 })); };
  joga('Ana Souza', 0, { dic: 1 }, 40);    // 3 discos: tempo 0? inválido → usa 10 + dica = 20
  joga('Bruno Lima', 20, {}, 40);          // total igual (sem penalidade)
  const rows = get().rows.filter(r => ['Ana Souza', 'Bruno Lima'].includes(r.nome));
  // Ana: o envio com tempo 0 é recusado; refaz com tempo 10 + 1 dica = 20
  assert.equal(rows.find(r => r.nome === 'Ana Souza').completas, 3);
  post(base(3, 'Ana Souza', { tempo: 10, dic: 1 }));
  let r = get().rows;
  const ana = r.find(x => x.nome === 'Ana Souza'), bru = r.find(x => x.nome === 'Bruno Lima');
  assert.equal(ana.totalTempo, bru.totalTempo);
  assert.ok(r.indexOf(bru) < r.indexOf(ana), 'menos penalidades vence');
  // critério 2: mesma soma e mesmas penalidades, melhor tempo na fase de 6
  post(base(3, 'Carla Dias', { tempo: 25 })); post(base(4, 'Carla Dias', { tempo: 10 })); post(base(5, 'Carla Dias', { tempo: 20 })); post(base(6, 'Carla Dias', { tempo: 35 }));
  r = get().rows;
  assert.equal(r[0].nome, 'Carla Dias', 'mesma soma (90) e 0 penalidade, mas 6 discos mais rápido');
  // critério 3: tudo igual → quem concluiu primeiro (Bruno concluiu antes de Davi)
  post(base(3, 'Davi Reis', { tempo: 20 })); post(base(4, 'Davi Reis', { tempo: 10 })); post(base(5, 'Davi Reis', { tempo: 20 })); post(base(6, 'Davi Reis', { tempo: 40 }));
  r = get().rows.map(x => x.nome);
  assert.ok(r.indexOf('Bruno Lima') < r.indexOf('Davi Reis'), 'empate total: vence quem concluiu primeiro');
});

test('TEMPO: aba Ranking mostra tempos e "incompleto (x/4)"', () => {
  const { post, sheets, base } = comTurma();
  post(base(3, 'Ana Souza', { tempo: 5 }));
  const linha = sheets.Ranking.d[1];
  assert.equal(linha[3], 5);
  assert.equal(linha[10], 'incompleto (1/4)');
  assert.match(String(linha[11]), /penalidades/);
});

/* ========================== Grande Final ========================== */
function comFinal() {
  const env = comTurma(['Ana Souza', 'Bruno Lima', 'Carla Dias', 'Davi Reis']);
  const ids = ['Ana Souza', 'Bruno Lima', 'Carla Dias'].map(env.al);
  return { ...env, ids };
}

test('final: exige pelo menos 2 finalistas e parâmetros válidos', () => {
  const { admin, ids } = comFinal();
  assert.equal(admin('final', { status: 'aberta', fase: 5, tentativas: 1, alunos: [ids[0]] }).ok, false);
  assert.equal(admin('final', { status: 'aberta', fase: 10, tentativas: 1, alunos: ids }).ok, false);
  assert.equal(admin('final', { status: 'aberta', fase: 5, tentativas: 9, alunos: ids }).ok, false);
  assert.equal(admin('final', { status: 'xx', fase: 5, tentativas: 1, alunos: ids }).ok, false);
  const r = admin('final', { status: 'aberta', fase: 5, tentativas: 1, alunos: [...ids, 'inexistente', ids[0]] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.final.alunos, ids, 'ids inválidos e repetidos removidos');
});

test('final: só finalistas, só a fase escolhida, limite de tentativas; separada da classificatória', () => {
  const { admin, post, get, base, ids } = comFinal();
  assert.match(post(base(5, 'Ana Souza', { final: true })).msg, /não está aberta/);
  admin('final', { status: 'aberta', fase: 5, tentativas: 2, alunos: ids });
  assert.match(post(base(5, 'Davi Reis', { final: true })).msg, /finalistas/);
  assert.match(post(base(4, 'Ana Souza', { final: true })).msg, /5 discos/);
  const r1 = post(base(5, 'Ana Souza', { final: true, tempo: 30 }));
  assert.equal(r1.ok, true); assert.equal(r1.final, true); assert.equal(r1.tentativa, 1); assert.equal(r1.de, 2);
  const r2 = post(base(5, 'Ana Souza', { final: true, tempo: 25 }));
  assert.equal(r2.recorde, true); assert.equal(r2.tentativa, 2);
  assert.match(post(base(5, 'Ana Souza', { final: true, tempo: 20 })).msg, /já usou/);
  assert.deepEqual(get().rows, [], 'tentativas da final não entram na classificatória');
  const fr = get().final;
  assert.equal(fr.status, 'aberta');
  assert.equal(fr.resultado[0].nome, 'Ana Souza'); assert.equal(fr.resultado[0].tf, 25); assert.equal(fr.resultado[0].usadas, 2);
});

test('final: pódio por menor tempo final; empate decidido pela classificatória; quem não jogou fica no fim', () => {
  const { admin, post, get, base, ids } = comFinal();
  // classificatória: Bruno à frente de Carla
  [3, 4, 5, 6].forEach(n => { post(base(n, 'Bruno Lima', { tempo: 10 * (n - 2) })); post(base(n, 'Carla Dias', { tempo: 11 * (n - 2) })); });
  admin('final', { status: 'aberta', fase: 5, tentativas: 1, alunos: ids });
  post(base(5, 'Carla Dias', { final: true, tempo: 20 }));
  post(base(5, 'Bruno Lima', { final: true, tempo: 20 }));
  admin('final', { status: 'encerrada', fase: 5, tentativas: 1, alunos: ids });
  const res = get().final.resultado;
  assert.deepEqual(res.map(r => r.nome), ['Bruno Lima', 'Carla Dias', 'Ana Souza']);
  assert.equal(res[2].tf, null);
  assert.match(post(base(5, 'Ana Souza', { final: true })).msg, /não está aberta/, 'final encerrada não aceita envios');
});

test('final aberta permite finalista entrar mesmo com a classificatória encerrada', () => {
  const { admin, post, t, al, ids } = comFinal();
  admin('config', { aberto: false });
  admin('final', { status: 'aberta', fase: 5, tentativas: 1, alunos: ids });
  assert.equal(post({ acao: 'validar', turma: t.id, aluno: al('Ana Souza'), codigo: t.codigo }).ok, true);
  assert.match(post({ acao: 'validar', turma: t.id, aluno: al('Davi Reis'), codigo: t.codigo }).msg, /encerrado/);
});

test('planilha antiga (sem colunas novas) é atualizada e continua funcionando', () => {
  const env = comTurma();
  env.post(env.base(3, 'Ana Souza', { tempo: 9 }));
  env.sheets.Tentativas.d[0] = env.sheets.Tentativas.d[0].slice(0, 16);
  env.sheets.Tentativas.d[1] = env.sheets.Tentativas.d[1].slice(0, 16);   // linha antiga sem "Tempo final"
  env.store.ranking && delete env.store.ranking;
  assert.equal(env.get().rows[0].tfases[3].tf, 9, 'tempo final recalculado quando a coluna não existe');
  env.post(env.base(4, 'Ana Souza', { tempo: 15 }));
  assert.equal(env.sheets.Tentativas.d[0][17], 'Tempo final (s)');
});

/* ===================== fases escolhidas pelo professor ===================== */
test('professor escolhe as fases que valem (ex.: 3, 4 e 5); total, completas e desempate seguem a escolha', () => {
  const { admin, post, get, sheets, base } = comTurma();
  assert.equal(admin('config', { fases: [] }).ok, false);
  assert.equal(admin('config', { fases: [10, 'x'] }).ok, false);
  const r = admin('config', { fases: [5, 3, 4, 4] });
  assert.deepEqual(r.config.fases, [3, 4, 5]);
  assert.deepEqual(get().fasesTempo, [3, 4, 5]);
  [3, 4, 5].forEach(n => post(base(n, 'Ana Souza', { tempo: 10 * (n - 2) })));
  post(base(6, 'Ana Souza', { tempo: 99 }));
  const row = get().rows[0];
  assert.equal(row.completas, 3); assert.equal(row.totalTempo, 60);
  assert.equal(row.tfases[6], undefined, 'fase não escolhida não entra');
  post(base(3, 'Bruno Lima', { tempo: 10 }));
  assert.equal(sheets.Ranking.d[2][10], 'incompleto (1/3)');
});

test('desempate usa a fase mais difícil escolhida', () => {
  const { admin, post, get, base } = comTurma();
  admin('config', { fases: [3, 4] });
  post(base(3, 'Ana Souza', { tempo: 8 })); post(base(4, 'Ana Souza', { tempo: 12 }));
  post(base(3, 'Bruno Lima', { tempo: 10 })); post(base(4, 'Bruno Lima', { tempo: 10 }));
  assert.equal(get().rows[0].nome, 'Bruno Lima', 'mesma soma (20), sem penalidades: menor tempo nos 4 discos vence');
});

/* ============================== Telão ao vivo ============================== */
test('ao vivo: só finalista com a final aberta; estado validado; Telão recebe todos os finalistas', () => {
  const { admin, post, get, t, al } = comTurma();
  const ids = ['Ana Souza', 'Bruno Lima'].map(al);
  const viv = (nome, extra = {}) => post({ acao: 'aovivo', turma: t.id, aluno: al(nome), codigo: t.codigo, pegs: [[3, 2], [], [1]], mov: 1, t: 1.5, ...extra });
  assert.match(viv('Ana Souza').msg, /não está aberta/);
  admin('final', { status: 'aberta', fase: 3, tentativas: 1, alunos: ids });
  assert.match(viv('Carla Dias').msg, /finalistas/);
  assert.match(viv('Ana Souza', { codigo: 'X' }).msg, /Código/);
  assert.match(viv('Ana Souza', { pegs: [[3], [], []] }).msg, /inválido/, 'faltando discos');
  assert.match(viv('Ana Souza', { pegs: [[9, 2], [], [1]] }).msg, /inválido/, 'disco inexistente');
  assert.equal(viv('Ana Souza', { mov: -5, t: 'x' }).ok, true);
  const v = get({ acao: 'aovivo' });
  assert.equal(v.status, 'aberta'); assert.equal(v.fase, 3);
  assert.deepEqual(v.jogadores.map(j => j.nome), ['Ana Souza', 'Bruno Lima']);
  assert.deepEqual(v.jogadores[0].estado.pegs, [[3, 2], [], [1]]);
  assert.equal(v.jogadores[0].estado.mov, 0); assert.equal(v.jogadores[0].estado.t, 0);
  assert.equal(v.jogadores[1].estado, null, 'quem ainda não começou aparece sem estado');
});

test('ao vivo: final fechada devolve lista vazia', () => {
  const { get } = mockEnv();
  assert.deepEqual(get({ acao: 'aovivo' }).jogadores, []);
});

/* ============== regressão: Config com chaves repetidas ============== */
test('setup rodado várias vezes não duplica chaves vazias (ex.: final_alunos)', () => {
  const { ctx, sheets } = mockEnv();
  ctx.API.setup(); ctx.API.setup(); ctx.API.setup();
  const chaves = sheets.Config.d.slice(1).filter(Boolean).map(r => r[0]);
  assert.equal(chaves.length, new Set(chaves).size, 'nenhuma chave repetida: ' + chaves.join(','));
});

test('planilha que já tem chave repetida: setup limpa e a final funciona (vale a primeira linha)', () => {
  const env = comTurma();
  env.sheets.Config.d.push(['final_alunos', '']);          // situação real encontrada na planilha
  env.store.config && delete env.store.config;
  const ids = ['Ana Souza', 'Bruno Lima'].map(env.al);
  const r = env.admin('final', { status: 'aberta', fase: 3, tentativas: 1, alunos: ids });
  assert.equal(r.ok, true);
  assert.deepEqual(r.final.alunos, ids, 'finalistas lidos da primeira linha, mesmo com duplicada vazia');
  assert.equal(env.get({ acao: 'aovivo' }).jogadores.length, 2);
  env.ctx.API.setup();
  const chaves = env.sheets.Config.d.slice(1).filter(Boolean).map(x => x[0]);
  assert.equal(chaves.filter(k => k === 'final_alunos').length, 1, 'setup remove a duplicada');
  assert.deepEqual(env.get().final.alunos, ids);
});

test('LGPD: professor pode abreviar nomes no Ranking/Telão/ao vivo; identificação continua com nome completo', () => {
  const { admin, post, get, base, t, al } = comTurma(['Ana Clara de Souza', 'Bruno Lima']);
  post(base(3, 'Ana Clara de Souza'));
  assert.equal(get().rows[0].nome, 'Ana Clara de Souza');
  const r = admin('config', { abreviar: true });
  assert.equal(r.config.abreviar, true);
  assert.equal(get().rows[0].nome, 'Ana C. S.');
  admin('final', { status: 'aberta', fase: 3, tentativas: 1, alunos: [al('Ana Clara de Souza'), al('Bruno Lima')] });
  assert.deepEqual(get({ acao: 'aovivo' }).jogadores.map(j => j.nome), ['Ana C. S.', 'Bruno L.']);
  assert.deepEqual(get().final.resultado.map(j => j.nome).sort(), ['Ana C. S.', 'Bruno L.']);
  assert.ok(get({ acao: 'alunos', turma: t.id }).alunos.some(a => a.nome === 'Ana Clara de Souza'), 'lista para o aluno se identificar continua completa');
  admin('config', { abreviar: false });
  assert.equal(get().rows[0].nome, 'Ana Clara de Souza');
});

/* ---------- Modo Aula ---------- */
function comAula(fase = 4) {
  const env = mockEnv();
  const r = env.admin('sala', { abrir: true, fase, nome: 'Aula de Lógica' });
  assert.equal(r.ok, true, r.msg);
  const cod = r.sala.cod;
  const entrar = (tok, nick, c = cod) => env.post({ acao: 'salaEntrar', cod: c, tok, nick });
  const enviar = (tok, extra = {}) => env.post({ acao: 'salaEnviar', cod, tok, n: fase, log: solucao(env.Engine, fase), tempo: (2 ** fase - 1) * 0.5, err: 0, dic: 0, id: 'e-' + Math.random(), ...extra });
  return { ...env, cod, entrar, enviar, fase };
}

test('aula: professor abre sala com código e fase; placar público começa vazio', () => {
  const { get, cod } = comAula(4);
  assert.match(cod, /^[A-Z2-9]{5}$/);
  const p = get({ acao: 'sala' });
  assert.equal(p.ok, true); assert.equal(p.aberta, true); assert.equal(p.fase, 4); assert.equal(p.nome, 'Aula de Lógica'); assert.equal(p.cod, cod);
  assert.deepEqual(p.placar, []);
});

test('aula: entrar exige código certo, nome de 2+ letras e nome não repetido', () => {
  const { entrar, cod } = comAula();
  assert.match(entrar('tok-aaaaaaaa', 'Ana', 'ZZZZZ').msg, /Código/);
  assert.match(entrar('tok-aaaaaaaa', 'A').msg, /nome/i);
  const r = entrar('tok-aaaaaaaa', '  Ana   C. ');
  assert.equal(r.ok, true); assert.equal(r.nick, 'Ana C.'); assert.equal(r.sala.fase, 4);
  assert.match(entrar('tok-bbbbbbbb', 'ana c.').msg, /Já tem alguém/);
  assert.equal(entrar('tok-aaaaaaaa', 'Ana C.').ok, true, 'o mesmo aparelho pode entrar de novo');
  assert.equal(entrar('tok-aaaaaaaa', 'ana c.', cod.toLowerCase()).ok, true, 'código em minúsculas é aceito');
});

test('aula: partida validada no servidor, vale o melhor tempo final e o placar ordena', () => {
  const { entrar, enviar, get } = comAula(3);
  entrar('tok-aaaaaaaa', 'Ana'); entrar('tok-bbbbbbbb', 'Bruno'); entrar('tok-cccccccc', 'Carla');
  let r = enviar('tok-aaaaaaaa', { tempo: 10 });
  assert.equal(r.ok, true, r.msg); assert.equal(r.tf, 10); assert.equal(r.recorde, true); assert.equal(r.pos, 1);
  r = enviar('tok-aaaaaaaa', { tempo: 12 }); assert.equal(r.recorde, false); assert.equal(r.melhor, 10);
  r = enviar('tok-bbbbbbbb', { tempo: 6, dic: 1 }); assert.equal(r.tf, 16); assert.equal(r.pen, 10);
  const p = get({ acao: 'sala' }).placar;
  assert.deepEqual(p.map(x => x.nick), ['Ana', 'Bruno', 'Carla']);
  assert.equal(p[0].tent, 2); assert.equal(p[2].tf, null);
});

test('aula: recusa fase errada, torre incompleta, tempo impossível e envio repetido', () => {
  const { entrar, enviar, Engine } = comAula(4);
  entrar('tok-aaaaaaaa', 'Ana');
  assert.match(enviar('tok-aaaaaaaa', { n: 3, log: solucao(Engine, 3) }).msg, /4 discos/);
  assert.match(enviar('tok-aaaaaaaa', { log: '02,01' }).msg, /não foi concluída/);
  assert.match(enviar('tok-aaaaaaaa', { tempo: 1 }).msg, /Tempo inválido/);
  assert.match(enviar('tok-zzzzzzzz').msg, /Entre na aula/);
  const a = enviar('tok-aaaaaaaa', { id: 'mesmo', tempo: 20 }), b = enviar('tok-aaaaaaaa', { id: 'mesmo', tempo: 20 });
  assert.equal(a.ok && b.ok, true); assert.equal(b.duplicado, true);
});

test('aula: nada vai para a planilha do campeonato; encerrar tira o placar do telão', () => {
  const { entrar, enviar, sheets, admin, get, post, cod } = comAula(3);
  entrar('tok-aaaaaaaa', 'Ana'); enviar('tok-aaaaaaaa');
  assert.equal(sheets.Tentativas.getLastRow(), 1);
  assert.equal(admin('painel').sala.placar.length, 1);
  const r = admin('sala', { fechar: true });
  assert.equal(r.ok, true); assert.equal(r.sala.aberta, false);
  assert.equal(get({ acao: 'sala' }).aberta, false);
  const e = post({ acao: 'salaEntrar', cod, tok: 'tok-aaaaaaaa', nick: 'Ana' });
  assert.equal(e.ok, false); assert.equal(e.fechada, true);
});

test('aula: nova sala troca o código e zera o placar; nome com HTML volta como texto', () => {
  const { entrar, enviar, admin, cod, get } = comAula(3);
  entrar('tok-aaaaaaaa', '<b>Ana</b>'); enviar('tok-aaaaaaaa');
  assert.equal(get({ acao: 'sala' }).placar[0].nick, '<b>Ana</b>');
  const r = admin('sala', { abrir: true, fase: 5, nome: 'Outra' });
  assert.notEqual(r.sala.cod, cod); assert.deepEqual(r.sala.placar, []); assert.equal(r.sala.fase, 5);
  assert.match(admin('sala', { abrir: true, fase: 10 }).msg, /Fase/);
});

test('aula: cada partida fica guardada na aba Aula (e continua lá depois de encerrar)', () => {
  const { entrar, enviar, sheets, admin, cod } = comAula(3);
  entrar('tok-aaaaaaaa', 'Ana'); enviar('tok-aaaaaaaa', { tempo: 10 }); enviar('tok-aaaaaaaa', { tempo: 8, dic: 1 });
  const rows = sheets.Aula.d.slice(1).filter(r => r && r.length);
  assert.equal(rows.length, 2);
  assert.equal(sheets.Aula.d[0][0], 'Data/hora');
  const [r] = rows;
  assert.equal(r[1], cod); assert.equal(r[2], 'Aula de Lógica'); assert.equal(r[3], ''); assert.equal(r[4], 3); assert.equal(r[5], 'Ana');
  assert.equal(r[8], 10); assert.equal(r[10], 10); assert.equal(rows[1][9], 10); assert.equal(rows[1][10], 18);
  admin('sala', { fechar: true });
  assert.equal(sheets.Aula.d.slice(1).filter(x => x && x.length).length, 2);
});

test('aula: se o cache do Google se perder, a aula e o placar voltam a partir da planilha', () => {
  const { entrar, enviar, store, get, cod, post } = comAula(3);
  entrar('tok-aaaaaaaa', 'Ana'); enviar('tok-aaaaaaaa', { tempo: 10 });
  entrar('tok-bbbbbbbb', 'Bruno'); enviar('tok-bbbbbbbb', { tempo: 7 });
  for (const k of Object.keys(store)) delete store[k];
  const p = get({ acao: 'sala' });
  assert.equal(p.aberta, true); assert.equal(p.cod, cod);
  assert.deepEqual(p.placar.map(x => [x.nick, x.tf]), [['Bruno', 7], ['Ana', 10]]);
  assert.match(entrar('tok-cccccccc', 'ana').msg, /Já tem alguém/, 'nomes continuam únicos depois da recuperação');
  const r = post({ acao: 'salaEnviar', cod, tok: 'tok-dddddddd', nick: 'Davi', n: 3, log: '02,01,21,02,10,12,02', tempo: 9, err: 0, dic: 0, id: 'z1' });
  assert.equal(r.ok, true, 'aparelho que perdeu a entrada volta a valer pelo nome enviado junto');
});

test('aula: nome com "=" não vira fórmula na aba Aula', () => {
  const { entrar, enviar, sheets } = comAula(3);
  entrar('tok-aaaaaaaa', '=HYPERLINK(1)'); enviar('tok-aaaaaaaa');
  assert.equal(String(sheets.Aula.d[1][5]).startsWith("'"), true);
});

test('aula por turma: aluno digita o código, recebe a lista da turma e escolhe o nome', () => {
  const env = comTurma();
  const ab = env.admin('sala', { abrir: true, fase: 3, turma: env.t.id });
  assert.equal(ab.ok, true, ab.msg); assert.equal(ab.sala.turma, '2º Informática'); assert.match(ab.sala.nome, /2º Informática/);
  const cod = ab.sala.cod, tok = 'tok-aaaaaaaa';
  const passo1 = env.post({ acao: 'salaEntrar', cod, tok });
  assert.equal(passo1.ok, true); assert.equal(passo1.escolher, true);
  assert.deepEqual(passo1.alunos.map(a => a.nome), ['Ana Souza', 'Bruno Lima', 'Carla Dias']);
  assert.equal(env.post({ acao: 'salaEntrar', cod: 'ZZZZZ', tok }).ok, false, 'lista só com o código certo');
  assert.match(env.post({ acao: 'salaEntrar', cod, tok, aluno: 'outro' }).msg, /lista da turma/);
  const ana = env.al('Ana Souza');
  const e = env.post({ acao: 'salaEntrar', cod, tok, aluno: ana });
  assert.equal(e.ok, true); assert.equal(e.nick, 'Ana Souza'); assert.equal(e.aluno, ana);
  const r = env.post({ acao: 'salaEnviar', cod, tok, aluno: ana, n: 3, log: solucao(env.Engine, 3), tempo: 9, err: 0, dic: 0, id: 'p1' });
  assert.equal(r.ok, true, r.msg);
  const row = env.sheets.Aula.d[1];
  assert.equal(row[3], '2º Informática'); assert.equal(row[5], 'Ana Souza'); assert.equal(row[6], ana);
  assert.equal(env.sheets.Tentativas.getLastRow(), 1, 'nada nas Tentativas oficiais');
  for (const k of Object.keys(env.store)) delete env.store[k];
  const p = env.get({ acao: 'sala' });
  assert.equal(p.turma, '2º Informática'); assert.deepEqual(p.placar.map(x => [x.nick, x.tf]), [['Ana Souza', 9]]);
  assert.match(env.admin('sala', { abrir: true, fase: 3, turma: 'nao-existe' }).msg, /Turma não encontrada/);
});

test('aula com vários desafios: aluno escolhe a fase; placar soma os melhores tempos e prioriza quem completou mais', () => {
  const env = mockEnv();
  const ab = env.admin('sala', { abrir: true, fases: [5, 3, 3, 10, 4] });
  assert.equal(ab.ok, true, ab.msg); assert.deepEqual(ab.sala.fases, [3, 4, 5]);
  const cod = ab.sala.cod;
  const entrar = (tok, nick) => env.post({ acao: 'salaEntrar', cod, tok, nick });
  const enviar = (tok, n, tempo, extra = {}) => env.post({ acao: 'salaEnviar', cod, tok, n, log: solucao(env.Engine, n), tempo, err: 0, dic: 0, id: 'e-' + Math.random(), ...extra });
  assert.deepEqual(entrar('tok-aaaaaaaa', 'Ana').sala.fases, [3, 4, 5]);
  entrar('tok-bbbbbbbb', 'Bruno');
  assert.match(env.post({ acao: 'salaEnviar', cod, tok: 'tok-aaaaaaaa', n: 6, log: solucao(env.Engine, 6), tempo: 60, err: 0, dic: 0, id: 'x' }).msg, /3, 4, 5 discos/);
  let r = enviar('tok-aaaaaaaa', 3, 10); assert.equal(r.feitos, 1); assert.equal(r.nfases, 3); assert.equal(r.soma, 10);
  enviar('tok-aaaaaaaa', 4, 20); r = enviar('tok-aaaaaaaa', 5, 40);
  assert.equal(r.feitos, 3); assert.equal(r.soma, 70); assert.deepEqual(r.melhores, { 3: 10, 4: 20, 5: 40 });
  r = enviar('tok-aaaaaaaa', 3, 8); assert.equal(r.recorde, true); assert.equal(r.soma, 68);
  enviar('tok-bbbbbbbb', 3, 5); enviar('tok-bbbbbbbb', 4, 9);
  const p = env.get({ acao: 'sala' });
  assert.deepEqual(p.placar.map(x => [x.nick, x.feitos, x.total]), [['Ana', 3, 68], ['Bruno', 2, 14]], 'quem completou os 3 desafios fica na frente');
  for (const k of Object.keys(env.store)) delete env.store[k];
  const p2 = env.get({ acao: 'sala' });
  assert.deepEqual(p2.fases, [3, 4, 5]);
  assert.deepEqual(p2.placar.map(x => [x.nick, x.total]), [['Ana', 68], ['Bruno', 14]], 'refeito da planilha com os desafios');
  assert.match(env.admin('sala', { abrir: true, fases: [] }).msg, /pelo menos um desafio/);
});

test('aula em sequência (padrão): só libera o próximo desafio depois de concluir o anterior', () => {
  const env = mockEnv();
  const ab = env.admin('sala', { abrir: true, fases: [3, 4, 5] });
  assert.equal(ab.sala.seq, true, 'sequência ligada por padrão');
  const cod = ab.sala.cod;
  env.post({ acao: 'salaEntrar', cod, tok: 'tok-aaaaaaaa', nick: 'Ana' });
  const enviar = (n, id) => env.post({ acao: 'salaEnviar', cod, tok: 'tok-aaaaaaaa', n, log: solucao(env.Engine, n), tempo: 60, err: 0, dic: 0, id });
  const r4 = enviar(4, 'a'); assert.equal(r4.ok, false); assert.match(r4.msg, /Conclua primeiro o desafio de 3 discos/);
  assert.equal(enviar(3, 'b').ok, true);
  assert.match(enviar(5, 'c').msg, /4 discos/, 'não pula o de 4');
  assert.equal(enviar(4, 'd').ok, true);
  assert.equal(enviar(5, 'e').ok, true);
  for (const k of Object.keys(env.store)) delete env.store[k];
  assert.equal(env.get({ acao: 'sala' }).seq, true, 'sequência continua depois de refazer da planilha');
});

test('aula sem sequência: qualquer desafio marcado pode ser jogado em qualquer ordem', () => {
  const env = mockEnv();
  const ab = env.admin('sala', { abrir: true, fases: [3, 4, 5], seq: false });
  assert.equal(ab.sala.seq, false);
  env.post({ acao: 'salaEntrar', cod: ab.sala.cod, tok: 'tok-aaaaaaaa', nick: 'Ana' });
  const r = env.post({ acao: 'salaEnviar', cod: ab.sala.cod, tok: 'tok-aaaaaaaa', n: 5, log: solucao(env.Engine, 5), tempo: 60, err: 0, dic: 0, id: 'x' });
  assert.equal(r.ok, true, r.msg);
});

/* ---------- Desempenho (tempo médio por fase e nível de cada aluno) ---------- */
const comVoltas = (E, n, k) => Array(k).fill('01,10').concat(solucao(E, n)).join(',');

test('desempenho: exige senha do professor', () => {
  const env = mockEnv();
  assert.equal(env.post({ acao: 'admin', senha: 'errada', op: 'desempenho' }).ok, false);
});

test('desempenho: tempo médio, mediana, movimentos e eficiência por fase', () => {
  const env = comTurma();
  env.post(env.base(3, 'Ana Souza', { tempo: 10 }));
  env.post(env.base(3, 'Ana Souza', { tempo: 20 }));
  env.post(env.base(3, 'Bruno Lima', { tempo: 30, log: comVoltas(env.Engine, 3, 2) }));
  const d = env.admin('desempenho', {});
  assert.equal(d.ok, true, d.msg);
  const f3 = d.porFase.find(f => f.n === 3);
  assert.equal(f3.partidas, 3); assert.equal(f3.alunos, 2);
  assert.equal(f3.tempoMedio, 20); assert.equal(f3.tempoMediano, 20);
  assert.equal(f3.movMedio, 8.3); assert.equal(f3.minimo, 7);
  assert.equal(f3.eficiencia, 88);              // (100 + 100 + 64) / 3
  assert.equal(d.porFase.find(f => f.n === 4).partidas, 0);
});

test('desempenho: níveis 1 a 4 conforme maior fase, eficiência e dicas', () => {
  const env = comTurma(['Ana Souza', 'Bruno Lima', 'Carla Dias', 'Davi Melo']);
  [3, 4, 5].forEach(n => env.post(env.base(n, 'Ana Souza')));                       // 5 discos, 100%, sem dica → 3
  env.post(env.base(3, 'Bruno Lima', { log: comVoltas(env.Engine, 3, 2) }));          // só 3 discos → 1
  env.post(env.base(4, 'Carla Dias', { log: comVoltas(env.Engine, 4, 1) }));          // 4 discos, 88% → 2
  env.post(env.base(5, 'Carla Dias', { dic: 1 }));                                    // 5 discos com dica → continua 2
  env.post(env.base(7, 'Davi Melo'));                                                 // 7 discos, 100%, sem dica → 4
  const d = env.admin('desempenho', {});
  const nivel = nome => d.alunos.find(a => a.nome === nome).nivel;
  assert.equal(nivel('Ana Souza'), 3); assert.equal(nivel('Bruno Lima'), 1);
  assert.equal(nivel('Carla Dias'), 2); assert.equal(nivel('Davi Melo'), 4);
  assert.deepEqual(d.niveis, { 1: 1, 2: 1, 3: 1, 4: 1 });
  const ana = d.alunos.find(a => a.nome === 'Ana Souza');
  assert.equal(ana.maiorFase, 5); assert.equal(ana.partidas, 3); assert.equal(ana.turma, '2º Informática');
  assert.equal(d.alunos[0].nome, 'Davi Melo', 'ordenado do nível mais alto para o mais baixo');
});

test('desempenho: inclui o Modo Aula e filtra por fonte e por turma', () => {
  const env = comTurma();
  env.post(env.base(3, 'Ana Souza', { tempo: 10 }));
  const ab = env.admin('sala', { abrir: true, fases: [3, 4], turma: env.t.id });
  const ana = env.al('Ana Souza');
  env.post({ acao: 'salaEntrar', cod: ab.sala.cod, tok: 'tok-aaaaaaaa', aluno: ana });
  env.post({ acao: 'salaEnviar', cod: ab.sala.cod, tok: 'tok-aaaaaaaa', aluno: ana, n: 3, log: solucao(env.Engine, 3), tempo: 30, err: 0, dic: 0, id: 'a1' });
  env.post({ acao: 'salaEnviar', cod: ab.sala.cod, tok: 'tok-aaaaaaaa', aluno: ana, n: 4, log: solucao(env.Engine, 4), tempo: 40, err: 0, dic: 0, id: 'a2' });
  let d = env.admin('desempenho', {});
  assert.equal(d.porFase.find(f => f.n === 3).partidas, 2);
  assert.equal(d.alunos.length, 1, 'mesmo aluno no campeonato e na aula conta uma vez');
  assert.equal(d.alunos[0].maiorFase, 4); assert.equal(d.alunos[0].nivel, 2);
  d = env.admin('desempenho', { fonte: 'campeonato' });
  assert.equal(d.porFase.find(f => f.n === 3).partidas, 1); assert.equal(d.alunos[0].maiorFase, 3);
  d = env.admin('desempenho', { fonte: 'aula' });
  assert.equal(d.porFase.find(f => f.n === 3).tempoMedio, 30);
  d = env.admin('desempenho', { turma: 'outra' });
  assert.equal(d.alunos.length, 0);
});

/* ---------- Registro do Treino (pesquisa) ---------- */
const treino = (env, n, extra = {}) => env.post({ acao: 'treino', tok: 'tok-aparelho1', n, log: solucao(env.Engine, n), tempo: (2 ** n - 1) * 0.8, err: 0, dic: 0, und: 0, rein: 0, id: 'tr-' + Math.random(), ...extra });

test('treino: partida anônima validada é gravada na aba Treino (fora do ranking)', () => {
  const env = mockEnv();
  const r = treino(env, 3, { tempo: 12 });
  assert.equal(r.ok, true, r.msg); assert.equal(r.anonimo, true);
  const row = env.sheets.Treino.d[1];
  assert.equal(row[1], 'tok-aparelho1'); assert.equal(row[5], ''); assert.equal(row[6], 3);
  assert.equal(row[7], 7); assert.equal(row[8], 7); assert.equal(row[9], 100); assert.equal(row[10], 12);
  assert.equal(env.sheets.Tentativas.getLastRow(), 1, 'nada nas Tentativas');
  assert.equal(env.get().rows.length, 0, 'nada no ranking');
});

test('treino: recusa torre incompleta, tempo impossível, envio repetido; desligado pelo professor não grava', () => {
  const env = mockEnv();
  assert.match(treino(env, 3, { log: '02,01' }).msg, /não foi concluída/);
  assert.match(treino(env, 3, { tempo: 0.5 }).msg, /Tempo inválido/);
  const a = treino(env, 3, { id: 'mesmo' }), b = treino(env, 3, { id: 'mesmo' });
  assert.equal(a.ok && b.ok, true); assert.equal(b.duplicado, true);
  assert.equal(env.sheets.Treino.d.filter(r => r && r.length).length, 2);
  env.admin('config', { treino: false });
  const c = treino(env, 3);
  assert.equal(c.ok, true); assert.equal(c.gravado, false);
  assert.equal(env.sheets.Treino.d.filter(r => r && r.length).length, 2);
  assert.equal(env.get().treinoRegistro, false);
});

test('treino: aluno identificado no aparelho (turma + código certos) fica com nome; código errado vira anônimo', () => {
  const env = comTurma();
  const ana = env.al('Ana Souza');
  let r = treino(env, 4, { turma: env.t.id, aluno: ana, codigo: env.t.codigo });
  assert.equal(r.anonimo, false);
  assert.equal(env.sheets.Treino.d[1][5], 'Ana Souza'); assert.equal(env.sheets.Treino.d[1][3], '2º Informática');
  r = treino(env, 4, { turma: env.t.id, aluno: ana, codigo: 'ERRADO' });
  assert.equal(r.anonimo, true);
});

test('desempenho inclui o treino (anônimos por aparelho) e a exportação para pesquisa anonimiza', () => {
  const env = comTurma();
  env.post(env.base(3, 'Ana Souza'));
  treino(env, 5, { turma: env.t.id, aluno: env.al('Ana Souza'), codigo: env.t.codigo });
  treino(env, 3, { tok: 'tok-aparelho9' });
  let d = env.admin('desempenho', {});
  assert.equal(d.total, 3);
  assert.equal(d.alunos.length, 2);
  assert.equal(d.alunos.find(a => a.nome === 'Ana Souza').maiorFase, 5);
  assert.match(d.alunos.find(a => a.nome !== 'Ana Souza').nome, /^Anônimo/);
  d = env.admin('desempenho', { fonte: 'treino' });
  assert.equal(d.total, 2);
  const x = env.admin('pesquisa', { anonimo: true });
  assert.equal(x.ok, true); assert.equal(x.linhas.length, 3);
  assert.deepEqual(Object.keys(x.linhas[0]).slice(0, 4), ['fonte', 'data', 'turma', 'participante']);
  assert.equal(x.linhas.some(l => /Ana/.test(l.participante)), false, 'sem nomes na versão anônima');
  assert.equal(new Set(x.linhas.filter(l => l.fonte !== 'treino' || l.turma).map(l => l.participante)).size, 1, 'mesmo aluno = mesmo código');
  const y = env.admin('pesquisa', { anonimo: false });
  assert.equal(y.linhas.some(l => l.participante === 'Ana Souza'), true);
});
