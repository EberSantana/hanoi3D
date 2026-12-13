# Teste de integração do Modo Aula: professor abre a aula → alunos entram com código e nome →
# jogam → placar ao vivo → nada vai para a planilha → professor encerra.
# Requer o servidor local: node tools/dev_server.mjs 8787
import asyncio, json, sys, pathlib, urllib.request
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import e2e
from e2e import check, results, settle
from e2e_campeonato import nova_pagina, aba, API, BASE, SENHA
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

def post(b): return json.load(urllib.request.urlopen(urllib.request.Request(API, data=json.dumps(b).encode())))

async def abrir_aula(ctx, hash_='#aula', cod=None):
    pg, errs = await nova_pagina(ctx, hash_)
    await pg.wait_for_selector('#aulaPanel:not([hidden])')
    if cod: await pg.fill('#aCod', cod); await pg.click('#aEntrar')
    return pg, errs

async def escolher(pg, nome):
    await pg.wait_for_selector('#aStAluno:not([hidden])')
    await pg.select_option('#aAluno', label=nome); await pg.click('#aEntrar')

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=e2e.CHROME, args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        novo = lambda vp={'width': 1000, 'height': 760}: b.new_context(viewport=vp)
        r = post({'acao': 'admin', 'senha': SENHA, 'op': 'criarTurma', 'nome': 'INF-2A', 'alunos': [{'nome': n, 'matricula': str(i)} for i, n in enumerate(['Ana Clara de Souza', 'Bruno Lima', 'Carla Dias', '<img src=x>'])]})
        assert r['ok'], r
        ctxP = await novo()

        print('\n[A] Professor abre a aula da turma')
        prof, errsP = await nova_pagina(ctxP, '#professor')
        await prof.fill('#iSenha', SENHA); await prof.click('#fLogin button[type=submit]')
        await prof.wait_for_selector('#profPanel:not([hidden])')
        await aba(prof, 'aula')
        check('card Modo Aula começa fechado', (await prof.text_content('#aStatus')) == 'fechada' and not await prof.is_visible('#aFechar'))
        opts = await prof.eval_on_selector_all('#aTurma option', 'os => os.map(o=>o.textContent)')
        check('lista de turmas no Modo Aula (com opção "sem turma")', opts[0].startswith('Sem turma') and 'INF-2A' in opts, opts)
        await prof.select_option('#aTurma', label='INF-2A'); await prof.uncheck('#aFases input[value="4"]'); await prof.check('#aFases input[value="3"]'); await prof.click('#aAbrir')
        await prof.wait_for_function("document.querySelector('#aStatus').textContent==='aberta'")
        info = await prof.text_content('#aInfo')
        cod = info.split('código ')[1].split(' ')[0]
        check('aula aberta para a turma INF-2A, fase 3, código de 5 letras', len(cod) == 5 and 'INF-2A' in info and '3 discos' in info, info)

        print('\n[B] Aluno entra: código → escolhe o nome na lista')
        ctxA = await novo()
        ana, errsA = await nova_pagina(ctxA, '#aula-' + cod.lower())
        await ana.wait_for_selector('#aStAluno:not([hidden])', timeout=15000)
        check('link #aula-CÓDIGO já preenche o código e abre a lista da turma', (await ana.input_value('#aCod')) == cod)
        nomes = await ana.eval_on_selector_all('#aAluno option', 'os => os.slice(1).map(o=>o.textContent)')
        check('lista com os alunos da turma (nome com HTML como texto)', nomes == ['<img src=x>', 'Ana Clara de Souza', 'Bruno Lima', 'Carla Dias'] or sorted(nomes) == sorted(['<img src=x>', 'Ana Clara de Souza', 'Bruno Lima', 'Carla Dias']), nomes)
        segs = await ana.eval_on_selector_all('.seg a', 'as => as.map(a=>a.textContent)')
        check('modalidades Treino, Campeonato e Aula', segs == ['Treino', 'Campeonato', 'Aula'], segs)
        await ana.click('#aEntrar'); await ana.wait_for_function("document.querySelector('#aErr').textContent.length>0")
        check('sem escolher o nome não entra', 'Escolha' in await ana.text_content('#aErr'))
        await escolher(ana, 'Ana Clara de Souza')
        await ana.wait_for_selector('#gameArea:not([hidden])')
        check('entrou: cabeçalho com o nome completo e a tag Aula', (await ana.text_content('#whoNome')) == 'Ana Clara de Souza' and (await ana.text_content('#whoTag')) == 'Aula')
        off = await ana.eval_on_selector_all('.ph', 'bs => bs.filter(b=>b.disabled).map(b=>+b.dataset.n)')
        check('só a fase da aula liberada (3 discos), Demonstração escondida', off == [4, 5, 6, 7, 8, 9] and not await ana.is_visible('#bDemo') and await ana.evaluate("window.__H3D.S.n===3"), off)
        msg = await jogar3(ana)
        check('vitória entra no placar (1º de 1)', 'Novo melhor tempo seu' in msg and '1º de 1' in msg, msg)
        check('sem botão "próxima fase" na aula', not await ana.is_visible('#bWinNext'))
        await ana.click('#bWinAgain')
        msg2 = await jogar3(ana)
        check('segunda partida conta como tentativa', 'Seu melhor continua' in msg2 or 'Novo melhor tempo seu' in msg2, msg2)
        await ana.click('#bWinAgain')

        print('\n[C] Código errado e outros alunos')
        ctxB = await novo()
        bru, errsB = await abrir_aula(ctxB, cod='ZZZZZ')
        await bru.wait_for_function("document.querySelector('#aErr').textContent.includes('Código')")
        check('código errado é recusado (sem mostrar a lista)', not await bru.is_visible('#aStAluno'))
        await bru.fill('#aCod', cod); await bru.click('#aEntrar'); await escolher(bru, 'Bruno Lima')
        await bru.wait_for_selector('#gameArea:not([hidden])')
        ctxX = await novo()
        x, errsX = await abrir_aula(ctxX, cod=cod); await escolher(x, '<img src=x>')
        await x.wait_for_selector('#gameArea:not([hidden])')

        print('\n[D] Placar ao vivo no telão')
        await prof.click('#aPlacar'); await prof.wait_for_selector('#v-placar.on')
        await prof.wait_for_function("document.querySelectorAll('#plList .tl-row').length===3", timeout=15000)
        rows = await prof.eval_on_selector_all('#plList .tl-row', 'rs => rs.map(r=>r.querySelector(".nm").textContent)')
        check('placar: Ana primeiro (com tempo), depois quem ainda está jogando', rows[0] == 'Ana Clara de Souza' and set(rows[1:]) == {'Bruno Lima', '<img src=x>'}, rows)
        check('turma no subtítulo do placar', 'INF-2A' in await prof.text_content('#plSub'))
        check('medalha de ouro para o 1º do placar', await prof.evaluate("!!document.querySelector('#plList .tl-row .p svg.medal')"))
        check('código e endereço visíveis para os alunos', (await prof.text_content('#plCodV')) == cod and 'ebersantana.github.io' in await prof.text_content('#plCod'))
        check('Ana: 2 tentativas', '2 tentativas' in await prof.text_content('#plList .tl-row'))
        check('nome com HTML aparece como texto e não executa', not await prof.evaluate("!!document.querySelector('#plList img')") and not await x.evaluate("!!document.querySelector('#whoNome img')"))
        check('Telão do campeonato tem atalho para o placar da aula', await prof.evaluate("!!document.querySelector('#v-telao a[href=\"#placar\"]')"))

        print('\n[E] Planilha: aba Aula guarda tudo, Tentativas não muda')
        pl = json.load(urllib.request.urlopen(BASE + '/planilha'))
        aula = [r for r in pl['Aula'][1:] if r and any(r)]
        check('aba Aula com as 2 partidas da Ana (turma, nome, tempo final)', len(aula) == 2 and all(r[3] == 'INF-2A' and r[5] == 'Ana Clara de Souza' and r[1] == cod for r in aula), aula[:1])
        tent = [r for r in pl['Tentativas'][1:] if r and any(r)]
        check('aba Tentativas (campeonato) sem partidas da aula', not tent, len(tent))

        print('\n[F] Professor encerra a aula')
        await prof.goto(e2e.URL + '#professor'); await prof.wait_for_selector('#profPanel:not([hidden])')
        await aba(prof, 'aula')
        await prof.wait_for_function("document.querySelector('#aStatus').textContent==='aberta'")
        await prof.click('#aFechar'); await prof.wait_for_selector('#dConf[open]'); await prof.click('#cYes')
        await prof.wait_for_function("document.querySelector('#aStatus').textContent==='fechada'")
        check('aula encerrada; mensagem diz que os resultados ficam na planilha', 'planilha' in await prof.text_content('#profMsg'), await prof.text_content('#profMsg'))
        await prof.goto(e2e.URL + '#placar'); await prof.wait_for_timeout(1500)
        check('placar mostra "nenhuma aula aberta"', 'Nenhuma aula aberta' in await prof.text_content('#plList'))
        pl = json.load(urllib.request.urlopen(BASE + '/planilha'))
        check('linhas continuam na aba Aula depois de encerrar', len([r for r in pl['Aula'][1:] if r and any(r)]) == 2)
        await ana.reload(); await ana.wait_for_function('() => !!window.__H3D')
        try: await ana.wait_for_function("!document.querySelector('#aulaPanel').hidden", timeout=12000)
        except Exception: print('    estado:', await ana.evaluate("JSON.stringify({msg:localStorage.getItem('h3d-aula-msg'),sala:localStorage.getItem('h3d-aula'),err:document.querySelector('#aErr').textContent,painel:!document.querySelector('#aulaPanel').hidden,modo:window.__H3D.modo(),h:location.hash,mov:window.__H3D.S.moves})"))
        vis = await ana.is_visible('#aulaPanel'); ls = await ana.evaluate("localStorage.getItem('h3d-aula')")
        check('aluno volta para a tela de entrada quando a aula acaba', vis and ls in (None, 'null'), f'visivel={vis} sala={str(ls)[:80]}')

        print('\n[G] Aula sem turma: aluno digita o nome')
        r = post({'acao': 'admin', 'senha': SENHA, 'op': 'sala', 'abrir': True, 'fase': 3, 'nome': 'Visita'}); cod2 = r['sala']['cod']
        ctxL = await novo()
        l1, errsL = await abrir_aula(ctxL, cod=cod2)
        await l1.wait_for_selector('#aStNick:not([hidden])')
        check('sem turma: pede o nome digitado', not await l1.is_visible('#aStAluno'))
        await l1.fill('#aNick', 'A'); await l1.click('#aEntrar'); await l1.wait_for_function("document.querySelector('#aErr').textContent.length>0")
        check('nome com 1 letra recusado', 'nome' in (await l1.text_content('#aErr')).lower())
        await l1.fill('#aNick', 'Ana'); await l1.click('#aEntrar'); await l1.wait_for_selector('#gameArea:not([hidden])')
        ctxL2 = await novo()
        l2, errsL2 = await abrir_aula(ctxL2, cod=cod2); await l2.wait_for_selector('#aStNick:not([hidden])')
        await l2.fill('#aNick', 'ana'); await l2.click('#aEntrar'); await l2.wait_for_function("document.querySelector('#aErr').textContent.length>0")
        check('nome repetido recusado', 'Já tem alguém' in await l2.text_content('#aErr'))
        post({'acao': 'admin', 'senha': SENHA, 'op': 'sala', 'fechar': True})

        print('\n[I] Aula com vários desafios (3 e 4 discos)')
        r = post({'acao': 'admin', 'senha': SENHA, 'op': 'sala', 'abrir': True, 'fases': [3, 4], 'nome': 'Desafios'}); cod3 = r['sala']['cod']
        ctxV = await novo()
        v, errsV = await abrir_aula(ctxV, cod=cod3); await v.wait_for_selector('#aStNick:not([hidden])')
        await v.fill('#aNick', 'Vera'); await v.click('#aEntrar'); await v.wait_for_selector('#gameArea:not([hidden])')
        off = await v.eval_on_selector_all('.ph', 'bs => bs.filter(b=>b.disabled).map(b=>+b.dataset.n)')
        check('em sequência: só o desafio de 3 discos começa liberado', off == [4, 5, 6, 7, 8, 9], off)
        check('desafio de 4 discos aparece como bloqueado', 'bloqueado' in await v.text_content('.ph[data-n="4"]'))
        msgV = await jogar3(v)
        check('mensagem mostra desafios completos (1 de 2) e libera o de 4', '1 de 2' in msgV and '4 discos liberado' in msgV, msgV)
        off2 = await v.eval_on_selector_all('.ph', 'bs => bs.filter(b=>b.disabled).map(b=>+b.dataset.n)')
        check('depois de concluir o de 3, o de 4 fica liberado', off2 == [5, 6, 7, 8, 9], off2)
        check('botão "próxima" leva ao próximo desafio (4 discos)', await v.is_visible('#bWinNext'))
        await v.click('#bWinNext'); await settle(v)
        check('agora no desafio de 4 discos', await v.evaluate('window.__H3D.S.n===4'))
        await prof.goto(e2e.URL + '#placar')
        await prof.wait_for_function("document.querySelector('#plList .tl-row')&&document.querySelector('#plList .tl-row .tm').textContent.includes('1 de 2')", timeout=15000)
        check('placar mostra tempo por desafio e "1 de 2 desafios"', '3 discos' in await prof.text_content('#plList .tl-row .tm') and 'soma' in await prof.text_content('#plSub'))
        post({'acao': 'admin', 'senha': SENHA, 'op': 'sala', 'fechar': True})

        print('\n[J] Desempenho no painel do professor')
        await prof.goto(e2e.URL + '#professor'); await prof.wait_for_selector('#profPanel:not([hidden])')
        await aba(prof, 'desemp')
        await prof.wait_for_function("document.querySelectorAll('#dAlunos tr').length>1", timeout=15000)
        nomesD = await prof.eval_on_selector_all('#dAlunos td.nm', 'ts => ts.map(t=>t.textContent)')
        check('desempenho lista os alunos que jogaram na aula', 'Ana Clara de Souza' in nomesD and 'Vera' in nomesD, nomesD)
        f3 = await prof.text_content('#dFases tr:nth-child(2)')
        check('tabela por fase mostra as partidas de 3 discos', '3 discos' in f3 and 'Nenhuma' not in f3, f3[:80])
        check('cada aluno tem um nível', await prof.eval_on_selector_all('#dAlunos .nv', 'e=>e.length') == len(nomesD))

        print('\n[H] Celular')
        ctxM = await novo({'width': 360, 'height': 740})
        cel, errsM = await nova_pagina(ctxM, '#aula')
        await cel.wait_for_selector('#aulaPanel:not([hidden])')
        check('tela de entrada da aula sem rolagem horizontal no celular', await cel.evaluate("document.documentElement.scrollWidth<=innerWidth"))
        todos = errsP + errsA + errsB + errsX + errsL + errsL2 + errsV + errsM
        check('nenhum erro de JavaScript', not todos, todos[:3])
        await b.close()
    ok = sum(1 for r in results if r[1]); print(f'\nRESULTADO: {ok}/{len(results)} verificações passaram')
    sys.exit(0 if ok == len(results) else 1)

if __name__ == '__main__': asyncio.run(main())
