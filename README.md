# Hanói 3D — Campeonato de Torre de Hanói

Plataforma web para campeonatos escolares de **Torre de Hanói em 3D**, com modo de treino, competição oficial por turmas, ranking ao vivo para projeção e área de gestão do professor. Os dados ficam numa planilha Google e cada partida é validada no servidor.

**Acesse:** https://ebersantana.github.io/hanoi3D/

---

## Sumário
- [Funcionalidades](#funcionalidades)
- [Como funciona o campeonato](#como-funciona-o-campeonato)
- [Pontuação](#pontuação)
- [Arquitetura](#arquitetura)
- [Segurança e integridade](#segurança-e-integridade)
- [Instalação e implantação](#instalação-e-implantação)
- [Testes](#testes)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Autor](#autor)

---

## Funcionalidades

| Área | Recursos |
|---|---|
| **Jogo** | Cena 3D (Three.js) com câmera girável, discos animados e destaque dos pinos permitidos e proibidos; 7 fases, de 3 a 9 discos (9 = Lenda, 511 movimentos); jogo por clique, toque ou teclado |
| **Telemetria** | Cronômetro, movimentos, eficiência, erros de regra, dicas, desfazer e reinícios |
| **Ajudas** | Dica com o próximo movimento ótimo a partir de qualquer posição, desfazer e demonstração automática da solução (só no Treino) |
| **Treino** | Jogo livre; o recorde fica salvo no navegador |
| **Aula** | Disputa rápida em sala, fora do campeonato: o professor abre a aula de uma turma (código de 5 letras e uma fase), os alunos escolhem o nome na lista e o placar aparece ao vivo no telão. Cada partida fica na aba `Aula` da planilha, separada do campeonato |
| **Campeonato** | Identificação em 3 passos (Turma → Nome → Código); marcas enviadas e validadas no servidor |
| **Ranking** | Melhor marca de cada fase, total, filtro por turma e busca por nome |
| **Telão** | Top 10 ao vivo para projetor, com modo tela cheia |
| **Professor** | Criação de turmas, importação de alunos (SUAP, planilha, .csv ou .txt), códigos por turma, abertura e encerramento do campeonato, exportação do ranking e troca de senha |

### Atalhos de teclado
| Tecla | Ação |
|---|---|
| `1` `2` `3` ou `A` `B` `C` | Selecionar pino |
| `Esc` | Cancelar seleção |
| `Z` | Desfazer |
| `H` | Dica |
| `R` | Reiniciar |

---

## Desempenho (painel do professor)

Tempo médio, mediana, movimentos, eficiência e erros por fase, e o **nível de cada aluno** (1 Inicial · 2 Em desenvolvimento · 3 Proficiente · 4 Avançado), calculados a partir das partidas do campeonato e do Modo Aula. Filtros por fonte e turma; a tabela pode ser copiada para planilha. Critérios: 4 = 7+ discos com eficiência ≥ 90% sem dicas; 3 = 5+ discos com ≥ 85% sem dicas; 2 = 4+ discos com ≥ 60%; 1 = demais. Indicadores pedagógicos, não um teste padronizado.

## Dados para pesquisa (treino registrado)

As partidas do **Treino** também são gravadas na aba `Treino` da planilha (data, aparelho, fase, mínimo, movimentos, eficiência, tempo, erros, dicas, desfazer, reinícios e o log de movimentos). Ficam **anônimas** (identificadas só por um código do aparelho), a não ser que o aluno já tenha se identificado no campeonato naquele aparelho. Não entram no ranking. O professor liga ou desliga o registro em *Campeonato → Registrar partidas do treino* (chave `treino_registro`).

Em *Desempenho → Dados para pesquisa* o professor baixa um CSV (ou copia para planilha) com **uma linha por partida** de todas as fontes (campeonato, Modo Aula e treino). Com *Anonimizar*, os nomes viram P001, P002…, e o mesmo aluno mantém o mesmo código. O arquivo abre direto no Excel, R, Python ou SPSS.

> Para publicar resultados com dados de alunos, a pesquisa normalmente precisa de aprovação do Comitê de Ética (CEP/Plataforma Brasil) e de TCLE/TALE.

## Modo Aula

1. **Professor → Modo Aula:** escolhe a **turma**, marca um ou mais **desafios** (3 a 9 discos) e, se quiser, dá um nome para a aula. Clica em **Abrir aula** e recebe um código de 5 letras.
2. **Professor → Abrir placar no telão:** projeta o placar ao vivo, com o código e o endereço do site em destaque.
3. **Alunos → aba Aula:** digitam o código e **escolhem o próprio nome na lista da turma**. O link `…/hanoi3D/#aula-CÓDIGO` já preenche o código. Em aula sem turma, o aluno digita o primeiro nome (nomes repetidos são recusados).
4. Com **Liberar em sequência** (padrão), o aluno só abre o próximo desafio depois de concluir o anterior (o servidor também confere). Cada aluno joga quantas vezes quiser; vale o **melhor tempo final** (relógio + penalidades) em cada desafio, validado no servidor como no campeonato. Com vários desafios, o placar soma os melhores tempos e coloca à frente quem completou mais desafios.
5. **Toda partida fica gravada na aba `Aula` da planilha** (data, código, nome da aula, turma, aluno, tempos, penalidades, movimentos, log), separada das `Tentativas` do campeonato. Não entra no ranking oficial.
6. **Encerrar aula** tira o placar do telão; as linhas continuam na planilha. Se o cache do Google se perder com a aula aberta, o placar é refeito a partir da planilha.

## Como funciona o campeonato

**Professor (aba Professor)**
1. Entra com a senha. A senha inicial fica na aba `Config` da planilha.
2. Cria a turma e cola a lista de alunos, por exemplo `Matrícula;Nome` exportado do SUAP. Cabeçalhos e nomes repetidos são ignorados, e nomes em MAIÚSCULAS são convertidos para Nomes Próprios.
3. Recebe um **código de 6 caracteres** para a turma, sem os caracteres que se confundem (0/O e 1/I/L), e o repassa aos alunos.
4. Pode gerar um novo código a qualquer momento; o anterior deixa de valer na hora.

**Aluno (aba Campeonato)**
1. Escolhe a **Turma / Matrícula**.
2. Escolhe o **Nome completo**.
3. Digita o **código do campeonato** (o código da turma).

Cada fase concluída é enviada ao servidor e aparece no Ranking e no Telão.

---

## Pontuação

```
Pontos = (700 × eficiência + 300 × bônus de tempo − penalidades) × (n − 2)
```

| Elemento | Regra |
|---|---|
| Eficiência | mínimo de movimentos (2ⁿ − 1) ÷ movimentos realizados |
| Bônus de tempo | integral até 1,5 s por movimento mínimo + 5 s |
| Penalidades | dica 40 · desfazer 15 · erro de regra 10 |
| Peso da fase | 3 discos: até 1.000 pts · 8 discos: até 6.000 pts |
| Classificação | soma das melhores marcas das 6 fases; empate decidido pelo menor tempo somado |

---

## Arquitetura

```
Navegador (GitHub Pages)                    Google Apps Script (Web App)         Google Sheets
┌─────────────────────────┐   HTTPS/JSON   ┌──────────────────────────┐        ┌──────────────┐
│ index.html              │ ─────────────▶ │ Code.gs                  │ ─────▶ │ Config       │
│  • Three.js (cena 3D)   │                │  • mesmo motor do jogo   │        │ Turmas       │
│  • Engine (regras)      │ ◀───────────── │  • valida e recalcula    │        │ Alunos       │
│  • Treino / Campeonato  │                │  • ranking + cache       │        │ Tentativas   │
│  • Professor            │                │  • área do professor     │        │ Ranking      │
└─────────────────────────┘                └──────────────────────────┘        └──────────────┘
```

- **Front-end:** um único `index.html`, sem build. O Three.js r128 fica no próprio repositório (`vendor/`), e o site é um **PWA**: pode ser instalado no celular ou computador e o Treino abre mesmo sem internet (`sw.js` guarda o jogo; o servidor do campeonato nunca é guardado em cache).
- **Motor do jogo (`Engine`):** regras, solução ótima, pontuação e verificação de partidas. O mesmo código roda no navegador e no servidor.
- **Back-end:** Google Apps Script publicado como Web App, com `LockService` para escrita concorrente e `CacheService` para leitura rápida do ranking.

---

## Segurança e integridade

- **Validação no servidor:** cada partida é enviada com o registro de movimentos e o servidor a repete movimento a movimento. Ele recusa movimentos ilegais, torres incompletas e "desfazer" forjado, e recalcula os pontos. A pontuação enviada pelo navegador é ignorada.
- **Tempo plausível:** partidas concluídas em tempo humanamente impossível são recusadas.
- **Identidade:** o nome e a turma gravados vêm da planilha, nunca do navegador; o código vale só para a sua turma.
- **Planilha protegida:** nomes iniciados por `=`, `+`, `-` ou `@` são gravados como texto, o que impede a injeção de fórmulas.
- **Interface:** todo texto vindo de dados é escapado, o que impede XSS.
- **Professor:** acesso por senha, com bloqueio temporário após 10 tentativas erradas.
- **Envios:** envios repetidos não duplicam registros. Sem internet, a marca fica guardada no navegador e é reenviada depois.
- **Dados expostos:** turmas e nomes são públicos para permitir a identificação; códigos e matrículas só aparecem na área do professor.

> **Limitação conhecida:** o tempo é medido no navegador. O servidor recusa valores impossíveis, mas não consegue comprovar o tempo exato.

---

## Instalação e implantação

### 1. Site (GitHub Pages)
*Settings → Pages → Deploy from a branch → `main` / `(root)`*.

### 2. Planilha e servidor (Apps Script)
1. Crie uma planilha Google e um projeto Apps Script.
2. Em `apps-script/Code.template.gs`, ajuste `SHEET_ID` com o ID da planilha e gere o servidor:
   ```bash
   python3 tools/build_gas.py
   ```
3. Cole `apps-script/Code.gs` no editor do Apps Script e execute a função **`setup`**. Ela cria as abas e a senha inicial do professor.
4. Publique em *Implantar → Nova implantação → App da Web*, com *Executar como: Eu* e *Quem pode acessar: Qualquer pessoa*.
5. Copie a URL `/exec` para a constante `GAS_URL` em `index.html`.

**Atualizar o servidor:** cole o novo `Code.gs` e use *Implantar → Gerenciar implantações → Editar → Nova versão*. A URL não muda.

### Configurações (aba `Config`)
| Chave | Valor |
|---|---|
| `nome` | Nome exibido no site e no Telão |
| `aberto` | `SIM` aceita partidas oficiais · `NÃO` encerra o campeonato |
| `treino_registro` | `SIM` grava as partidas do treino na aba `Treino` (pesquisa) · `NAO` não grava |
| `senha_professor` | Senha da área do professor (pode ser trocada pelo painel) |

---

## Testes

O projeto tem testes automatizados em três níveis:

```bash
npm test                               # motor + servidor (Node.js)
python3 tests/e2e.py                   # jogo no navegador (Playwright)
node tools/dev_server.mjs 8787 &       # servidor local com planilha simulada
python3 tests/e2e_campeonato.py        # fluxo completo professor → aluno → ranking
python3 tests/e2e_aula.py              # Modo Aula: abrir aula → alunos → placar → encerrar
python3 tests/e2e_treino.py            # treino registrado → Desempenho → exportação para pesquisa
```

| Suíte | Cobertura |
|---|---|
| `engine.test.mjs` | Os 6 movimentos em **todos os estados possíveis** de 1 a 8 discos (88.569 combinações); dica sempre ótima, comparada com busca em largura (BFS); pontuação; verificação de partidas válidas e adulteradas; 20.000 sequências aleatórias |
| `server.test.mjs` | Turmas, alunos, códigos, identificação, registro, recusa de trapaças, duplicidade, ranking, área do professor, injeção de fórmulas e requisições malformadas |
| `e2e.py` | As 6 fases resolvidas pelo teclado; erros, desfazer, dica, demonstração, cronômetro, cliques rápidos, clique 3D, 1.500 ações aleatórias, celular e tablet |
| `e2e_aula.py` | Professor abre a aula → alunos entram com código e nome → jogam → placar ao vivo, nome repetido, código errado, XSS, nada na planilha, encerramento e celular |
| `e2e_treino.py` | Treino anônimo gravado na aba Treino, filtro "Só treino" no Desempenho, exportação anonimizada (CSV) e registro desligado pelo professor |
| `e2e_campeonato.py` | Professor cria e edita a turma → aluno entra (Turma → Nome → Código) → joga → planilha, Ranking e Telão; troca de código, campeonato encerrado, XSS e celular |

---

## Estrutura do repositório

```
├── index.html                 # aplicação completa (jogo, campeonato, professor)
├── sw.js                      # service worker: jogo disponível offline
├── manifest.webmanifest       # instalação como app (PWA)
├── icons/                     # ícone do site e do app
├── vendor/three.min.js        # Three.js r128 (licença MIT em vendor/three.LICENSE)
├── apps-script/
│   ├── Code.template.gs       # fonte do servidor (edite este)
│   └── Code.gs                # gerado: servidor + motor do jogo
├── tools/
│   ├── build_gas.py           # injeta o motor do jogo no servidor
│   └── dev_server.mjs         # servidor local para testes
├── tests/
│   ├── engine.test.mjs
│   ├── server.test.mjs
│   ├── gasmock.mjs            # simulação de SpreadsheetApp/CacheService
│   ├── e2e.py
│   ├── e2e_aula.py
│   ├── e2e_campeonato.py
│   └── e2e_treino.py
└── package.json
```

---

## Autor

**Prof. Me. Eber Santana**
Instituto Federal de Sergipe — Campus Tobias Barreto
Instagram: [@prof.ebersantana](https://instagram.com/prof.ebersantana)
