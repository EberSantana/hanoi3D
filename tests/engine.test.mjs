// Testes unitários do motor (Engine) extraído do index.html.
// Executar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.split('/*ENGINE*/')[1].split('/*/ENGINE*/')[0];
const Engine = new Function(src + '\nreturn Engine;')();

const clone = p => p.map(s => s.slice());
const key = p => p.map(s => s.join('.')).join('|');

// Todos os estados válidos com n discos: cada disco em um dos 3 pinos, empilhados em ordem.
function allStates(n) {
  const out = [];
  for (let code = 0; code < 3 ** n; code++) {
    const p = [[], [], []];
    let c = code;
    const pos = [];
    for (let k = 1; k <= n; k++) { pos[k] = c % 3; c = Math.floor(c / 3); }
    for (let k = n; k >= 1; k--) p[pos[k]].push(k);
    out.push(p);
  }
  return out;
}
// Distância mínima de cada estado até a meta (todos em C), via BFS a partir da meta.
function bfsDist(n) {
  const goal = [[], [], Array.from({ length: n }, (_, i) => n - i)];
  const dist = new Map([[key(goal), 0]]);
  const q = [goal];
  while (q.length) {
    const p = q.shift();
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const c = clone(p);
      if (Engine.apply(c, a, b) && !dist.has(key(c))) { dist.set(key(c), dist.get(key(p)) + 1); q.push(c); }
    }
  }
  return dist;
}

test('estado inicial: todos os discos no pino A, do maior para o menor', () => {
  for (let n = 1; n <= 8; n++) {
    const p = Engine.init(n);
    assert.deepEqual(p[0], Array.from({ length: n }, (_, i) => n - i));
    assert.equal(p[1].length + p[2].length, 0);
  }
});

test('mínimo de movimentos = 2^n − 1', () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9].map(Engine.min), [7, 15, 31, 63, 127, 255, 511]);
});

test('regra de movimento: todos os 6 movimentos em todos os 3^n estados (n = 1..8)', () => {
  let checked = 0;
  for (let n = 1; n <= 8; n++) {
    for (const p of allStates(n)) {
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
        const A = p[a], B = p[b];
        const expected = a !== b && A.length > 0 && (B.length === 0 || B.at(-1) > A.at(-1));
        assert.equal(Engine.valid(p, a, b), expected, `n=${n} ${key(p)} ${a}->${b}`);
        const c = clone(p), ok = Engine.apply(c, a, b);
        assert.equal(ok, expected);
        if (ok) {
          assert.equal(c[b].at(-1), A.at(-1), 'disco movido fica no topo do destino');
          assert.equal(c[a].length, A.length - 1);
          // invariante: todas as pilhas continuam ordenadas (maior embaixo)
          for (const s of c) for (let i = 1; i < s.length; i++) assert.ok(s[i - 1] > s[i]);
        } else assert.deepEqual(c, p, 'movimento inválido não altera o estado');
        checked++;
      }
    }
  }
  assert.equal(checked, 9 * [1, 2, 3, 4, 5, 6, 7, 8].reduce((s, n) => s + 3 ** n, 0));
});

test('entradas inválidas são recusadas (índices fora do intervalo, não inteiros)', () => {
  const p = Engine.init(3);
  for (const [a, b] of [[-1, 0], [0, 3], [3, 1], [0.5, 1], ['0', '1'], [null, 1], [undefined, 2], [NaN, 1], [0, 0]])
    assert.equal(Engine.valid(p, a, b), false, `${a}->${b}`);
});

test('dica: a partir de QUALQUER estado, seguir as dicas chega à meta pelo caminho mínimo (n = 1..8)', () => {
  for (let n = 1; n <= 8; n++) {
    const dist = bfsDist(n);
    assert.equal(dist.size, 3 ** n, 'todos os estados são alcançáveis');
    for (const s of allStates(n)) {
      const p = clone(s);
      let steps = 0;
      for (;;) {
        const m = Engine.next(p, n);
        if (!m) break;
        assert.ok(Engine.valid(p, m[0], m[1]), 'dica sempre sugere movimento legal');
        Engine.apply(p, m[0], m[1]);
        steps++;
        assert.ok(steps <= 255);
      }
      assert.ok(Engine.solved(p, n));
      assert.equal(steps, dist.get(key(s)), `n=${n} estado ${key(s)}: dica não é ótima`);
    }
  }
});

test('dica no estado resolvido retorna null', () => {
  for (let n = 1; n <= 8; n++) {
    const p = [[], [], Array.from({ length: n }, (_, i) => n - i)];
    assert.equal(Engine.next(p, n), null);
    assert.ok(Engine.solved(p, n));
  }
});

test('discos todos no pino B NÃO contam como vitória', () => {
  for (let n = 1; n <= 8; n++) assert.equal(Engine.solved([[], Array.from({ length: n }, (_, i) => n - i), []], n), false);
});

test('pontuação: limites, penalidades e monotonicidade', () => {
  for (const n of [3, 4, 5, 6, 7, 8, 9]) {
    const m = Engine.min(n);
    assert.equal(Engine.pts(n, m, 0.5, 0, 0, 0), 1000 * (n - 2), 'perfeito = máximo');
    assert.ok(Engine.pts(n, m + 2, 1, 0, 0, 0) < Engine.pts(n, m, 1, 0, 0, 0), 'mais movimentos → menos pontos');
    assert.ok(Engine.pts(n, m, 9999, 0, 0, 0) < Engine.pts(n, m, 1, 0, 0, 0), 'mais tempo → menos pontos');
    assert.equal(Engine.pts(n, m, 1, 0, 1, 0), (1000 - 40) * (n - 2), 'dica custa 40 × (n−2)');
    assert.equal(Engine.pts(n, m, 1, 0, 0, 1), (1000 - 15) * (n - 2), 'desfazer custa 15 × (n−2)');
    assert.equal(Engine.pts(n, m, 1, 1, 0, 0), (1000 - 10) * (n - 2), 'erro custa 10 × (n−2)');
    assert.equal(Engine.pts(n, m, 1, 0, 999, 0), 0, 'nunca negativo');
    for (let t = 0; t < 500; t += 7) assert.ok(Number.isInteger(Engine.pts(n, m + 3, t, 1, 0, 0)));
  }
});

test('replay: solução ótima de cada fase é aceita e resolve a torre', () => {
  for (let n = 1; n <= 8; n++) {
    const p = Engine.init(n), log = [];
    for (let m; (m = Engine.next(p, n));) { Engine.apply(p, m[0], m[1]); log.push('' + m[0] + m[1]); }
    const r = Engine.replay(n, log.join(','));
    assert.deepEqual(r, { ok: true, mov: 2 ** n - 1, und: 0, solved: true });
  }
});

test('replay: desfazer válido é aceito e contado; inválido é recusado', () => {
  assert.deepEqual(Engine.replay(3, '02,u20,02'), { ok: true, mov: 3, und: 1, solved: false });
  assert.equal(Engine.replay(3, 'u20').ok, false, 'desfazer sem movimento anterior');
  assert.equal(Engine.replay(3, '02,u21').ok, false, 'desfazer que não inverte o último movimento');
  assert.equal(Engine.replay(3, '02,01,u20').ok, false, 'desfazer fora de ordem');
  assert.deepEqual(Engine.replay(3, '02,01,u10,u20'), { ok: true, mov: 4, und: 2, solved: false });
});

test('replay: logs adulterados são recusados', () => {
  assert.equal(Engine.replay(3, '01,01').ok, false, 'disco maior sobre menor');
  assert.equal(Engine.replay(3, '10').ok, false, 'pino vazio');
  assert.equal(Engine.replay(3, '00').ok, false, 'mesmo pino');
  assert.equal(Engine.replay(3, '03').ok, false, 'pino inexistente');
  assert.equal(Engine.replay(3, '0;2').ok, false, 'lixo');
  assert.equal(Engine.replay(3, '02,=HYPERLINK()').ok, false, 'injeção');
  assert.equal(Engine.replay(0, '').ok, false);
  assert.equal(Engine.replay(3.5, '').ok, false);
  assert.equal(Engine.replay(3, Array(20001).fill('02').join(',')).ok, false, 'log gigante');
  assert.equal(Engine.replay(3, '').solved, false, 'log vazio não resolve');
});

test('fuzz: 20.000 sequências aleatórias — replay concorda com a simulação passo a passo', () => {
  let seed = 42; const rnd = k => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % k;
  for (let it = 0; it < 20000; it++) {
    const n = 1 + rnd(8), p = Engine.init(n), st = [], log = []; let und = 0;
    const len = rnd(60);
    for (let i = 0; i < len; i++) {
      if (st.length && rnd(5) === 0) { const [a, b] = st.pop(); Engine.apply(p, b, a); log.push('u' + b + a); und++; continue; }
      const a = rnd(3), b = rnd(3);
      if (Engine.apply(p, a, b)) { st.push([a, b]); log.push('' + a + b); }
    }
    const r = Engine.replay(n, log.join(','));
    assert.deepEqual(r, { ok: true, mov: log.length, und, solved: Engine.solved(p, n) });
  }
});
