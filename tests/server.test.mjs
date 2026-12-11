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
  assert.deepEqual(Object.keys(sheets).sort(), ['Alunos', 'Config', 'Ranking', 'Tentativas', 'Turmas']);
  assert.match(senha, /^[A-Z2-9]{10}$/);
});

test('professor: senha errada é recusada e há bloqueio após 10 tentativas', () => {
  const { post, admin } = mockEnv();
  for (let i = 0; i < 10; i++) assert.equal(post({ acao: 'admin', senha: 'x', op: 'painel' }).ok, false);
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
  const { post, get, base } = comTurma();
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

test('ranking: melhor marca por fase, desempate por tempo, aba Ranking preenchida', () => {
  const { post, get, sheets, base } = comTurma();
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
