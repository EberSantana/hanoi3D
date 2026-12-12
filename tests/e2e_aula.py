# Teste de integração do Modo Aula: professor abre a aula → alunos entram com código e nome →
# jogam → placar ao vivo → nada vai para a planilha → professor encerra.
# Requer o servidor local: node tools/dev_server.mjs 8787
import asyncio, json, sys, pathlib, urllib.request
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import e2e
from e2e import check, results, settle
from e2e_campeonato import nova_pagina, API, BASE, SENHA
from playwright.async_api import async_playwright

SOL3 = [(1, 3), (1, 2), (3, 2), (1, 3), (2, 1), (2, 3), (1, 3)]

async def jogar3(pg):
    await pg.evaluate("window.__H3D.speed(1)"); await settle(pg)
    for a, c in SOL3:
        await pg.keyboard.press(str(a)); await pg.keyboard.press(str(c))
    await settle(pg)
    await pg.wait_for_selector('#dWin[open]')
    await pg.wait_for_function("!document.querySelector('#wMsg').textContent.includes('Registrando')", timeout=15000)
    return await pg.text_content('#wMsg')

async def entrar(ctx, nick, hash_='#aula', cod=None):
    pg, errs = await nova_pagina(ctx, hash_)
    await pg.wait_for_selector('#aulaPanel:not([hidden])')
    if cod: await pg.fill('#aCod', cod)
    await pg.fill('#aNick', nick); await pg.click('#aEntrar')
    return pg, errs

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=e2e.CHROME, args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        novo = lambda vp={'width': 1000, 'height': 760}: b.new_context(viewport=vp)
        ctxP = await novo()

        print('\n[A] Professor abre a aula')
        prof, errsP = await nova_pagina(ctxP, '#professor')
        await prof.fill('#iSenha', SENHA); await prof.click('#fLogin button[type=submit]')
        await prof.wait_for_selector('#profPanel:not([hidden])')
        check('card Modo Aula começa fechado', (await prof.text_content('#aStatus')) == 'fechada' and not await prof.is_visible('#aFechar'))
        await prof.fill('#aNome', 'Lógica · 2º A'); await prof.select_option('#aFase', '3'); await prof.click('#aAbrir')
        await prof.wait_for_function("document.querySelector('#aStatus').textContent==='aberta'")
        info = await prof.text_content('#aInfo')
        cod = info.split('código ')[1].split(' ')[0]
        check('aula aberta com código de 5 letras, fase 3 e botões placar/encerrar', len(cod) == 5 and '3 discos' in info and await prof.is_visible('#aPlacar') and await prof.is_visible('#aFechar'), info)

        print('\n[B] Aluno entra pela aba Aula (link com código)')
        ctxA = await novo()
        ana, errsA = await nova_pagina(ctxA, '#aula-' + cod.lower())
        await ana.wait_for_selector('#aulaPanel:not([hidden])')
        check('link #aula-CÓDIGO já preenche o código', (await ana.input_value('#aCod')) == cod)
        check('jogo escondido até entrar', not await ana.is_visible('#gameArea'))
        segs = await ana.eval_on_selector_all('.seg a', 'as => as.map(a=>a.textContent)')
        check('modalidades Treino, Campeonato e Aula', segs == ['Treino', 'Campeonato', 'Aula'], segs)
        await ana.fill('#aNick', 'A'); await ana.click('#aEntrar')
        await ana.wait_for_function("document.querySelector('#aErr').textContent.length>0")
        check('nome com 1 letra recusado', 'nome' in (await ana.text_content('#aErr')).lower())
        await ana.fill('#aNick', 'Ana'); await ana.click('#aEntrar')
        await ana.wait_for_selector('#gameArea:not([hidden])')
        check('entrou: cabeçalho mostra o nome e a tag Aula', (await ana.text_content('#whoNome')) == 'Ana' and (await ana.text_content('#whoTag')) == 'Aula')
        off = await ana.eval_on_selector_all('.ph', 'bs => bs.filter(b=>b.disabled).map(b=>+b.dataset.n)')
        check('só a fase da aula liberada (3 discos), Demonstração escondida', off == [4, 5, 6, 7, 8] and not await ana.is_visible('#bDemo') and await ana.evaluate("window.__H3D.S.n===3"), off)
        msg = await jogar3(ana)
        check('vitória entra no placar (1º de 1)', 'Novo melhor tempo seu' in msg and '1º de 1' in msg, msg)
        check('sem botão "próxima fase" na aula', not await ana.is_visible('#bWinNext'))
        await ana.click('#bWinAgain')
        msg2 = await jogar3(ana)
        check('segunda partida conta como tentativa', 'Seu melhor continua' in msg2 or 'Novo melhor tempo seu' in msg2, msg2)
        await ana.click('#bWinAgain')

        print('\n[C] Segundo aluno, nome repetido e nome malicioso')
        ctxB = await novo()
        bru, errsB = await entrar(ctxB, 'ana', cod=cod)
        await bru.wait_for_function("document.querySelector('#aErr').textContent.length>0")
        check('nome repetido (sem diferenciar maiúsculas) é recusado', 'Já tem alguém' in await bru.text_content('#aErr'))
        await bru.fill('#aCod', 'ZZZZZ'); await bru.fill('#aNick', 'Bruno'); await bru.click('#aEntrar')
        await bru.wait_for_function("document.querySelector('#aErr').textContent.includes('Código')")
        check('código errado é recusado', True)
        await bru.fill('#aCod', cod); await bru.click('#aEntrar')
        await bru.wait_for_selector('#gameArea:not([hidden])')
        await bru.evaluate("window.__H3D.speed(1)"); await settle(bru)
        await bru.click('#bDica'); await settle(bru)
        ctxX = await novo()
        x, errsX = await entrar(ctxX, '<img src=x>', cod=cod)
        await x.wait_for_selector('#gameArea:not([hidden])')

        print('\n[D] Placar ao vivo no telão')
        await prof.click('#aPlacar'); await prof.wait_for_selector('#v-placar.on')
        await prof.wait_for_function("document.querySelectorAll('#plList .tl-row').length===3", timeout=15000)
        rows = await prof.eval_on_selector_all('#plList .tl-row', 'rs => rs.map(r=>r.querySelector(".nm").textContent)')
        check('placar: Ana primeiro (com tempo), depois quem ainda está jogando', rows[0] == 'Ana' and set(rows[1:]) == {'Bruno', '<img src=x>'}, rows)
        check('medalha de ouro para o 1º do placar', await prof.evaluate("!!document.querySelector('#plList .tl-row .p svg.medal')"))
        check('código e endereço visíveis para os alunos', (await prof.text_content('#plCodV')) == cod and 'ebersantana.github.io' in await prof.text_content('#plCod'))
        check('Ana: 2 tentativas', '2 tentativas' in await prof.text_content('#plList .tl-row'))
        check('nome com HTML aparece como texto e não executa', not await prof.evaluate("!!document.querySelector('#plList img')") and (await x.text_content('#whoNome')) == '<img src=x>')
        check('Telão do campeonato tem atalho para o placar da aula', await prof.evaluate("!!document.querySelector('#v-telao a[href=\"#placar\"]')"))

        print('\n[E] Nada vai para a planilha do campeonato')
        planilha = json.load(urllib.request.urlopen(BASE + '/planilha'))
        linhas = [r for r in planilha['Tentativas'][1:] if r and any(r)]
        check('aba Tentativas sem partidas da aula', all('Ana' != (r[4] if len(r) > 4 else '') for r in linhas), len(linhas))

        print('\n[F] Professor encerra a aula')
        await prof.goto(e2e.URL + '#professor'); await prof.wait_for_selector('#profPanel:not([hidden])')
        await prof.wait_for_function("document.querySelector('#aStatus').textContent==='aberta'")
        await prof.click('#aFechar'); await prof.wait_for_selector('#dConf[open]'); await prof.click('#cYes')
        await prof.wait_for_function("document.querySelector('#aStatus').textContent==='fechada'")
        check('aula encerrada no painel', not await prof.is_visible('#aFechar'))
        await prof.goto(e2e.URL + '#placar'); await prof.wait_for_timeout(1500)
        check('placar mostra "nenhuma aula aberta"', 'Nenhuma aula aberta' in await prof.text_content('#plList'))
        await ana.reload(); await ana.wait_for_function('() => !!window.__H3D')
        try: await ana.wait_for_function("!document.querySelector('#aulaPanel').hidden", timeout=12000)
        except Exception: print('    estado:', await ana.evaluate("JSON.stringify({sala:localStorage.getItem('h3d-aula'),err:document.querySelector('#aErr').textContent,modo:window.__H3D.modo(),h:location.hash})"))
        check('aluno volta para a tela de entrada quando a aula acaba', await ana.is_visible('#aulaPanel') and 'encerrada' in await ana.text_content('#aErr'))

        print('\n[G] Celular')
        ctxM = await novo({'width': 360, 'height': 740})
        cel, errsM = await nova_pagina(ctxM, '#aula')
        await cel.wait_for_selector('#aulaPanel:not([hidden])')
        check('tela de entrada da aula sem rolagem horizontal no celular', await cel.evaluate("document.documentElement.scrollWidth<=innerWidth"))
        todos = errsP + errsA + errsB + errsX + errsM
        check('nenhum erro de JavaScript', not todos, todos[:3])
        await b.close()
    ok = sum(1 for r in results if r[1]); print(f'\nRESULTADO: {ok}/{len(results)} verificações passaram')
    sys.exit(0 if ok == len(results) else 1)

if __name__ == '__main__': asyncio.run(main())
