# Teste de integração: professor cria turma → aluno entra (Turma → Nome → Código) → joga → ranking/telão/planilha.
# Requer o servidor local: node tools/dev_server.mjs 8787
import asyncio, json, os, sys, pathlib, urllib.request
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import e2e
from e2e import check, results, settle, CONSISTENT
from playwright.async_api import async_playwright

API = os.environ.get('GAS_TESTE', 'http://127.0.0.1:8787/exec')
BASE = API.rsplit('/', 1)[0]
SENHA = json.load(urllib.request.urlopen(BASE + '/senha'))['senha']

LISTA_SUAP = """Matrícula;Nome;Situação
2025101001;ANA CLARA DE SOUZA;Matriculado
2025101002;BRUNO LIMA DOS SANTOS;Matriculado
2025101003;carla dias;Matriculado
2025101003;carla dias;Matriculado
"""

async def nova_pagina(ctx, hash_=''):
    pg = await ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: (m.type == 'error' or m.text.startswith('turmas') or m.text.startswith('FETCH')) and 'Failed to load resource' not in m.text and errs.append(m.text))
    await pg.route('**/three.min.js', lambda r: r.fulfill(path=e2e.THREE, content_type='application/javascript'))
    await pg.route('https://fonts.**', lambda r: r.abort())
    await pg.add_init_script(f"try{{localStorage.setItem('h3d-gas-teste', JSON.stringify('{API}'))}}catch(e){{}}")
    if os.environ.get('DEBUG'): await pg.add_init_script("const of=window.fetch;window.fetch=(u,o)=>{const t0=performance.now();console.log('FETCH> '+String(u).slice(22,60));return of(u,o).then(r=>{console.log('FETCH< '+String(u).slice(22,60)+' '+Math.round(performance.now()-t0));return r},e=>{console.log('FETCHX '+e.message+' '+Math.round(performance.now()-t0));throw e})}")
    await pg.goto(e2e.URL + hash_)
    await pg.wait_for_function('() => !!window.__H3D')
    await pg.wait_for_timeout(600)
    await pg.evaluate("window.__H3D.speed(60)")
    return pg, errs

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=e2e.CHROME, args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width': 1000, 'height': 760})

        print('\n[A] Navegação e modalidades')
        pg, errs = await nova_pagina(ctx)
        check('abre no Treino por padrão', await pg.evaluate("window.__H3D.modo()==='treino'") and await pg.is_visible('#gameArea'))
        check('backend do campeonato ativo', await pg.evaluate("window.__H3D.backend()==='gas'"))
        nav = await pg.eval_on_selector_all('nav a', 'as => as.map(a=>a.textContent)')
        check('abas Treino, Campeonato, Ranking, Telão, Regras, Professor', nav == ['Treino', 'Campeonato', 'Ranking', 'Telão', 'Regras', 'Professor'], nav)
        check('Demonstração disponível no Treino', await pg.is_visible('#bDemo'))

        print('\n[B] Área do professor')
        await pg.click('nav a[data-v="professor"]')
        await pg.fill('#iSenha', 'errada'); await pg.click('#fLogin button[type=submit]')
        await pg.wait_for_function("document.querySelector('#loginErr').textContent.includes('incorreta')")
        check('senha errada recusada', not await pg.is_visible('#profPanel'))
        await pg.fill('#iSenha', SENHA); await pg.click('#fLogin button[type=submit]')
        await pg.wait_for_selector('#profPanel:not([hidden])')
        check('senha certa abre o painel', await pg.is_visible('#turmasList'))
        check('formulário de login some após entrar', not await pg.is_visible('#fLogin'))
        await pg.fill('#tNome', '2º Informática')
        await pg.fill('#tLista', LISTA_SUAP)
        prev = await pg.text_content('#tPrev')
        check('pré-visualização reconhece 3 alunos da exportação do SUAP (ignora cabeçalho e duplicado)', prev.startswith('3 alunos'), prev)
        check('nomes em MAIÚSCULAS convertidos para Nome Próprio', 'Ana Clara de Souza' in prev and 'Bruno Lima dos Santos' in prev, prev)
        await pg.click('#fNovaTurma button[type=submit]')
        await pg.wait_for_function("document.querySelector('#profMsg').textContent.includes('criada')")
        cod = (await pg.text_content('.tc .cod')).strip()
        check('turma criada com código de 6 caracteres', len(cod) == 6 and cod.isalnum(), cod)
        planilha = json.load(urllib.request.urlopen(BASE + '/planilha'))
        check('alunos gravados na planilha com matrícula', planilha['Alunos'][1][2] == "'2025101001" and planilha['Alunos'][1][3] == 'Ana Clara de Souza', planilha['Alunos'][1])
        await pg.click('.tc summary')
        await pg.fill('.tc [data-add]', 'Davi Reis\nEva Melo')
        await pg.click('.tc button[data-a="add"]')
        await pg.wait_for_function("document.querySelectorAll('.tc .al li').length===5")
        check('adicionar alunos a turma existente', True)
        await pg.click('.tc .al li:last-child button[data-a="remover"]'); await pg.wait_for_selector('#dConf[open]'); await pg.click('#cYes')
        await pg.wait_for_function("document.querySelectorAll('.tc .al li').length===4")
        check('remover aluno (com confirmação)', True)
        await pg.click('.tc button[data-a="renomear"]'); await pg.wait_for_selector('#dConf[open]')
        await pg.fill('#cInp', '2º Info A'); await pg.click('#cYes')
        await pg.wait_for_function("document.querySelector('.tc-h b').textContent==='2º Info A'")
        check('renomear turma', True)

        print('\n[C] Aluno entra no Campeonato: Turma → Nome → Código')
        aluno, errs2 = await nova_pagina(ctx, '#campeonato')
        check('Campeonato sem identificação mostra o formulário e esconde o jogo', await aluno.is_visible('#idPanel') and not await aluno.is_visible('#gameArea'))
        check('Demonstração some no Campeonato', not await aluno.is_visible('#bDemo'))
        await aluno.wait_for_function("document.querySelectorAll('#selTurma option').length===2")
        check('passo 2 e 3 bloqueados antes da turma', await aluno.is_disabled('#selAluno') and await aluno.is_disabled('#iCodigo') and await aluno.is_disabled('#bEntrar'))
        ordem = await aluno.eval_on_selector_all('#idPanel .step label', 'ls => ls.map(l=>l.textContent)')
        check('ordem: 1 Turma / Matrícula, 2 Nome completo, 3 Código do campeonato', ordem == ['1Turma / Matrícula', '2Nome completo', '3Código do campeonato'], ordem)
        await aluno.select_option('#selTurma', label='2º Info A')
        await aluno.wait_for_function("document.querySelectorAll('#selAluno option').length===5")
        nomes = await aluno.eval_on_selector_all('#selAluno option', 'os => os.slice(1).map(o=>o.textContent)')
        check('lista de nomes da turma em ordem alfabética', nomes == ['Ana Clara de Souza', 'Bruno Lima dos Santos', 'Carla Dias', 'Davi Reis'], nomes)
        tmp, _ = await nova_pagina(ctx, '#treino')
        await tmp.evaluate("window.__H3D.speed(60)")
        await tmp.close()
        await aluno.select_option('#selAluno', label='Bruno Lima dos Santos')
        await aluno.fill('#iCodigo', 'xxxxxx'); await aluno.click('#bEntrar')
        await aluno.wait_for_function("document.querySelector('#idErr').textContent.includes('Código')")
        check('código errado recusado com mensagem clara', not await aluno.is_visible('#gameArea'))
        await aluno.fill('#iCodigo', cod.lower()); await aluno.click('#bEntrar')
        await aluno.wait_for_selector('#gameArea:not([hidden])')
        check('código certo (digitado em minúsculas) libera o jogo', await aluno.evaluate("window.__H3D.P().nome==='Bruno Lima dos Santos'"))
        check('formulário de identificação some após entrar', not await aluno.is_visible('#idPanel'))
        check('cabeçalho mostra nome e turma', (await aluno.text_content('#whoNome')) == 'Bruno Lima dos Santos' and (await aluno.text_content('#whoTag')) == '2º Info A')

        print('\n[D] Partida oficial vai para o ranking')
        await aluno.evaluate("window.__H3D.speed(1);window.__H3D.setFase(3)"); await settle(aluno)
        for a, c in [(1, 3), (1, 2), (3, 2), (1, 3), (2, 1), (2, 3), (1, 3)]:
            await aluno.keyboard.press(str(a)); await aluno.keyboard.press(str(c))
        await settle(aluno)
        await aluno.wait_for_selector('#dWin[open]')
        await aluno.wait_for_function("!document.querySelector('#wMsg').textContent.includes('Registrando')", timeout=15000)
        msg = await aluno.text_content('#wMsg')
        check('vitória registrada como nova marca oficial', 'Nova marca oficial' in msg, msg)
        planilha = json.load(urllib.request.urlopen(BASE + '/planilha'))
        linha = planilha['Tentativas'][1]
        check('planilha Tentativas: nome/turma do servidor, 7 movimentos, log salvo', linha[4] == 'Bruno Lima dos Santos' and linha[2] == '2º Info A' and linha[6] == 7 and str(linha[15]).startswith("'02"), linha)
        await aluno.evaluate("document.querySelector('#dWin').close()")
        await aluno.goto(e2e.URL + '#ranking'); await aluno.wait_for_function("document.querySelectorAll('#rkBody tr.me').length===1", timeout=10000)
        row = await aluno.eval_on_selector('#rkBody tr.me', 'tr => [...tr.cells].map(c=>c.textContent)')
        check('ranking mostra o aluno destacado com os pontos da fase 3', row[1] == 'Bruno Lima dos Santos' and row[3] != '—', row)
        await aluno.goto(e2e.URL + '#telao'); await aluno.wait_for_function("document.querySelectorAll('.tl-row').length===1", timeout=10000)
        check('Telão mostra o competidor', 'Bruno Lima dos Santos' in await aluno.text_content('#tlList'))

        print('\n[E] Treino não envia nada')
        await aluno.goto(e2e.URL + '#treino'); await aluno.wait_for_timeout(500); await aluno.evaluate("window.__H3D.speed(60)")
        await aluno.evaluate("window.__H3D.speed(1);window.__H3D.setFase(3)"); await settle(aluno)
        for a, c in [(1, 3), (1, 2), (3, 2), (1, 3), (2, 1), (2, 3), (1, 3)]:
            await aluno.keyboard.press(str(a)); await aluno.keyboard.press(str(c))
        await settle(aluno); await aluno.wait_for_selector('#dWin[open]')
        await aluno.wait_for_timeout(400)
        check('mensagem de treino', 'Treino' in await aluno.text_content('#wMsg'))
        planilha = json.load(urllib.request.urlopen(BASE + '/planilha'))
        check('nenhuma linha nova na planilha', len([r for r in planilha['Tentativas'] if r]) == 2)
        await aluno.evaluate("document.querySelector('#dWin').close()")

        print('\n[F] Trocar de modalidade no meio da partida pede confirmação')
        await aluno.evaluate("window.__H3D.newRound(false)")
        await aluno.keyboard.press('1'); await aluno.keyboard.press('3'); await settle(aluno)
        await aluno.click('.seg a[data-m="campeonato"]'); await aluno.wait_for_selector('#dConf[open]'); await aluno.click('#cNo')
        check('cancelar mantém o Treino e a partida', await aluno.evaluate("window.__H3D.modo()==='treino'&&window.__H3D.S.moves===1"))
        await aluno.click('.seg a[data-m="campeonato"]'); await aluno.wait_for_selector('#dConf[open]'); await aluno.click('#cYes')
        await aluno.wait_for_timeout(300)
        check('confirmar vai para o Campeonato já identificado', await aluno.evaluate("window.__H3D.modo()==='campeonato'&&window.__H3D.S.moves===0") and await aluno.is_visible('#gameArea'))

        print('\n[G] Professor troca o código: aluno é avisado e volta à identificação')
        await pg.click('.tc button[data-a="novo"]'); await pg.wait_for_selector('#dConf[open]'); await pg.click('#cYes')
        await pg.wait_for_function(f"document.querySelector('.tc .cod').textContent!=='{cod}'")
        await aluno.evaluate("window.__H3D.speed(1);window.__H3D.setFase(3)"); await settle(aluno)
        for a, c in [(1, 3), (1, 2), (3, 2), (1, 3), (2, 1), (2, 3), (1, 3)]:
            await aluno.keyboard.press(str(a)); await aluno.keyboard.press(str(c))
        await settle(aluno); await aluno.wait_for_selector('#dWin[open]')
        await aluno.wait_for_function("!document.querySelector('#wMsg').textContent.includes('Registrando')", timeout=15000)
        check('envio com código antigo é recusado e explicado', 'código atualizado' in (await aluno.text_content('#wMsg')))
        await aluno.evaluate("document.querySelector('#dWin').close()"); await aluno.wait_for_timeout(2800)
        check('aluno volta para a tela de identificação', await aluno.is_visible('#idPanel'))

        print('\n[H] Encerrar campeonato')
        await pg.uncheck('#cAberto'); await pg.click('#bCfg'); await pg.wait_for_function("document.querySelector('#profMsg').textContent.includes('salvas')")
        await aluno.reload(); await aluno.wait_for_timeout(1200)
        check('aluno vê aviso de campeonato encerrado', 'encerrado' in (await aluno.text_content('#idErr')))

        print('\n[I] Celular')
        cel, errs3 = await nova_pagina(ctx, '#campeonato')
        await cel.set_viewport_size({'width': 390, 'height': 844}); await cel.wait_for_timeout(500)
        ov = await cel.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
        check('formulário do campeonato sem rolagem horizontal no celular', ov <= 0, ov)
        await cel.screenshot(path=str(e2e.OUT / 'campeonato-celular.png'), full_page=True)
        await pg.screenshot(path=str(e2e.OUT / 'professor.png'), full_page=True)
        await cel.goto(e2e.URL + '#professor'); await cel.wait_for_timeout(500)
        ov = await cel.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
        check('área do professor sem rolagem horizontal no celular', ov <= 0, ov)

        print('\n[J] Nome malicioso não executa código (XSS)')
        await pg.click('.tc summary') if not await pg.is_visible('.tc [data-add]') else None
        await pg.fill('.tc [data-add]', '<img src=x onerror="window.__xss=1"> Hacker da Silva')
        await pg.click('.tc button[data-a="add"]'); await pg.wait_for_timeout(1500)
        x, errs4 = await nova_pagina(ctx, '#campeonato')
        await pg.click('#cAberto'); await pg.click('#bCfg'); await pg.wait_for_timeout(800)
        await x.reload(); await x.wait_for_function("document.querySelectorAll('#selTurma option').length===2")
        await x.select_option('#selTurma', label='2º Info A'); await x.wait_for_timeout(1500)
        nomes = await x.eval_on_selector_all('#selAluno option', 'os => os.map(o=>o.textContent)')
        check('nome com HTML aparece como texto e não executa', any('<img' in n for n in nomes) and not await x.evaluate('window.__xss') and not await pg.evaluate('window.__xss'), nomes)
        check('nenhum erro de JavaScript (professor, aluno, celular)', not (errs + errs2 + errs3), (errs + errs2 + errs3)[:3])
        await b.close()
    ok = sum(1 for r in results if r[1]); print(f'\nRESULTADO: {ok}/{len(results)} verificações passaram')
    sys.exit(0 if ok == len(results) else 1)

asyncio.run(main())
