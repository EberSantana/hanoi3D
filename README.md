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

## Ranking
- **Versão no Claude (artifact):** ranking oficial compartilhado e Telão ao vivo, com código do campeonato.
- **Versão no GitHub Pages:** funciona em modo Treino — os recordes ficam salvos no navegador do jogador.

## Publicar no GitHub Pages
Settings → Pages → Source: *Deploy from a branch* → Branch `main` / pasta `/ (root)`.

---
Prof. Eber Santana · [@prof.ebersantana](https://instagram.com/prof.ebersantana) · IFS Campus Tobias Barreto

Inspirado na “Torre de Hanói – Server Edition” do Prof. Me. Vagner Simões Santos (IFPR Campus Assis Chateaubriand) — https://torre-hanoi-if.vercel.app/
