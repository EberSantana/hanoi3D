# Hanói 3D — Campeonato de Torre de Hanói 2027

Plataforma do campeonato de Torre de Hanói em 3D, feita com [Three.js](https://threejs.org/) num único arquivo `index.html` — sem build e sem dependências locais.

**Jogar:** https://ebersantana.github.io/hanoi3D/ (após ativar o GitHub Pages)

## Funcionalidades
- Cena 3D com câmera girável (arrastar) e zoom (roda do mouse)
- 6 fases: de 3 a 8 discos (mínimo de 2ⁿ − 1 movimentos)
- Jogo por clique, pelos botões A/B/C ou pelas teclas 1, 2 e 3 (Z desfaz, H dica, R reinicia)
- Telemetria: tempo, movimentos, eficiência, erros de regra, dicas, desfazer e reinícios
- Dica com o próximo movimento ideal a partir de qualquer posição
- Demonstração automática da solução ótima (não pontua)
- Ranking, modo Telão para projetor e página de regras

## Pontuação por fase
```
Pontos = (700 × eficiência + 300 × bônus de tempo − penalidades) × (n − 2)
```
- Eficiência = mínimo ÷ movimentos feitos
- Bônus de tempo cheio até 1,5 s por movimento mínimo + 5 s
- Penalidades: dica 40, desfazer 15, erro de regra 10

## Campeonato (Treino × Campeonato × Professor)
- **Treino:** jogo livre com demonstração; recorde salvo só no navegador.
- **Campeonato:** o aluno escolhe 1) Turma / Matrícula, 2) Nome completo e 3) digita o código da turma.
- **Professor:** com a senha (aba *Config* da planilha), cria turmas, importa a lista de alunos (colar do SUAP/planilha ou arquivo .csv/.txt), gera/troca o código de cada turma, abre/encerra o campeonato e baixa o ranking.

## Banco de dados (Google Sheets + Apps Script)
- Planilha `hanoi3D` com as abas Config, Turmas, Alunos, Tentativas e Ranking.
- `apps-script/Code.gs` é gerado por `python3 tools/build_gas.py` e usa **o mesmo motor do jogo**: cada partida é repetida no servidor movimento a movimento, a pontuação é recalculada e tempos impossíveis são recusados.
- Depois de alterar o servidor: cole o novo `Code.gs` no editor do Apps Script e use *Implantar → Gerenciar implantações → Editar → Nova versão* (a URL continua a mesma).

## Testes
```
npm test                      # motor (todos os estados de 1 a 8 discos) + servidor
python3 tests/e2e.py          # jogo no navegador (fases, erros, desfazer, fuzz, celular)
node tools/dev_server.mjs 8787 & python3 tests/e2e_campeonato.py   # fluxo professor → aluno → ranking
```

## Publicar no GitHub Pages
Settings → Pages → Source: *Deploy from a branch* → Branch `main` / pasta `/ (root)`.

---
Prof. Eber Santana · [@prof.ebersantana](https://instagram.com/prof.ebersantana) · IFS Campus Tobias Barreto

Inspirado na “Torre de Hanói – Server Edition” do Prof. Me. Vagner Simões Santos (IFPR Campus Assis Chateaubriand) — https://torre-hanoi-if.vercel.app/
