// ==UserScript==
// @name         ELO 22 | Deferir e indeferir justificativa
// @namespace    https://cad-elo22.tse.jus.br/
// @version      1.3.1
// @description  Abre o modal de deferimento ou indeferimento da justificativa e preenche o fundamento e a data da decisão. Deixa o foco no "Sim", mas nunca o aciona. Opcionalmente, volta à listagem depois de salvar.
// @author       Ramon Machado
// @license      MIT
// @match        https://cad-elo22.tse.jus.br/*
// @run-at       document-idle
// @noframes
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(function () {
    'use strict';

    // =====================================================================
    // CONFIGURAÇÃO
    // =====================================================================

    const CONFIG = {
        // Data padrão da decisão (AAAA-MM-DD). A data e os textos podem ser
        // trocados no menu "Configurar", sem mexer no código.
        dataDecisao: '2026-11-18',

        // O script só atua na tela de uma justificativa específica.
        rota: /^#\/main\/eleitor\/atendimento\/eleitor\/[^/]+\/justificativas\/[^/?]+/,

        tempoMaximoModal: 8000,     // espera pela abertura do modal (ms)
        intervaloBusca: 100,        // intervalo entre as buscas pelo modal (ms)
        esperaConferencia: 300,     // espera antes de conferir os campos (ms)
        tempoMaximoSim: 2000,       // espera pela liberação do "Sim" (ms)
        tempoMaximoSalvar: 20000,   // espera pela gravação da decisão (ms)
        estabilidadeSalvar: 1000,   // tempo em que os sinais de gravação devem se manter (ms)
        esperaVoltar: 2500,         // espera pela troca de tela após "Voltar" (ms)
        intervaloTela: 500,         // verificação da tela atual (ms)
        duracaoAviso: 6000          // duração do aviso na tela (ms)
    };

    // Os fundamentos abaixo são os textos padrão.
    const DECISOES = {
        deferir: {
            nome: 'deferir',
            rotulo: '✔ Deferir justificativa',
            situacaoFinal: 'DEFERIDA',
            seletorBotao: 'button[aria-label="Deferir justificativa"]',
            textoModal: /deseja\s+deferir\s+a\s+solicita/i,
            fundamento: 'DEFIRO o requerimento de justificativa de ausência às eleições, tendo em vista que os elementos apresentados são suficientes para justificar o não comparecimento à votação.'
        },
        indeferir: {
            nome: 'indeferir',
            rotulo: '✖ Indeferir justificativa',
            situacaoFinal: 'INDEFERIDA',
            seletorBotao: 'button[aria-label="Indeferir justificativa"]',
            textoModal: /deseja\s+indeferir\s+a\s+solicita/i,
            fundamento: 'INDEFIRO o requerimento de justificativa de ausência às eleições, uma vez que os elementos apresentados, por si só, não demonstram impedimento ao comparecimento à votação nem à apresentação da justificativa no dia do pleito, a qual poderia ter sido realizada presencialmente em qualquer local de votação ou por meio do aplicativo e-Título.'
        }
    };

    const SELETOR_FUNDAMENTO = 'textarea[formcontrolname="fundamentos"]';
    const SELETOR_DATA = 'input[formcontrolname="dataDecisao"]';
    const SELETOR_VOLTAR = 'button[aria-label^="Voltar a listagem"]';
    const CHAVE_VOLTAR = 'voltarAposSalvar';
    const CHAVE_CONFIGURACAO = 'elo-decisao-configuracao'; // localStorage
    const ID_PAINEL = 'elo-decisao-painel';
    const ID_AVISO = 'elo-decisao-aviso';
    const CLASSE_FOCO = 'elo-decisao-foco';

    let emExecucao = false;
    let aguardandoGravacao = false;
    let temporizadorAviso = null;

    // =====================================================================
    // UTILITÁRIOS
    // =====================================================================

    const aguardar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

    const estaVisivel = (elemento) => elemento.getClientRects().length > 0;

    const estaNaTelaDeJustificativa = () => CONFIG.rota.test(location.hash);

    // Opção "Voltar após salvar" (ligada por padrão; fica salva no Tampermonkey).
    const voltarEstaLigado = () => GM_getValue(CHAVE_VOLTAR, true) === true;

    function mostrarAviso(mensagem, tipo) {
        let aviso = document.getElementById(ID_AVISO);
        if (!aviso) {
            aviso = document.createElement('div');
            aviso.id = ID_AVISO;
            aviso.setAttribute('role', 'status');
            document.body.appendChild(aviso);
        }
        aviso.textContent = mensagem;
        aviso.className = tipo;
        clearTimeout(temporizadorAviso);
        temporizadorAviso = setTimeout(() => aviso.remove(), CONFIG.duracaoAviso);
    }

    // Texto do botão sem o nome do ícone (ex.: "check Sim" vira "Sim").
    function obterTextoDoBotao(botao) {
        const copia = botao.cloneNode(true);
        copia.querySelectorAll('mat-icon').forEach((icone) => icone.remove());
        return copia.textContent.replace(/\s+/g, ' ').trim();
    }

    // Escreve pelo setter nativo e dispara os eventos que o Angular escuta.
    function preencherCampo(campo, valor) {
        const prototipo = campo instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototipo, 'value').set.call(campo, valor);
        campo.dispatchEvent(new Event('input', { bubbles: true }));
        campo.dispatchEvent(new Event('change', { bubbles: true }));
        campo.dispatchEvent(new Event('blur'));
    }

    // =====================================================================
    // DATA E TEXTOS CONFIGURÁVEIS (localStorage)
    // =====================================================================

    const obterConfiguracaoPadrao = () => ({
        dataDecisao: CONFIG.dataDecisao,
        deferir: DECISOES.deferir.fundamento,
        indeferir: DECISOES.indeferir.fundamento
    });

    // Aceita só datas que existem no calendário, no formato AAAA-MM-DD.
    function dataEhValida(texto) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
        const data = new Date(`${texto}T00:00:00Z`);
        return !Number.isNaN(data.getTime()) && data.toISOString().startsWith(texto);
    }

    // Campo ausente ou inválido volta para o valor padrão.
    function obterConfiguracao() {
        const configuracao = obterConfiguracaoPadrao();
        try {
            const salva = JSON.parse(localStorage.getItem(CHAVE_CONFIGURACAO)) || {};
            if (dataEhValida(salva.dataDecisao)) configuracao.dataDecisao = salva.dataDecisao;
            for (const nome of Object.keys(DECISOES)) {
                if (typeof salva[nome] === 'string' && salva[nome].trim()) configuracao[nome] = salva[nome];
            }
        } catch (erro) {
            console.warn('[ELO decisão] Configuração ilegível; usando os valores padrão.', erro);
        }
        return configuracao;
    }

    // =====================================================================
    // LOCALIZADORES
    // =====================================================================

    const ehBotaoSim = (botao) => /^sim$/i.test(obterTextoDoBotao(botao));

    // Botão original da página (Deferir ou Indeferir). O "Sim" do modal usa o
    // mesmo aria-label, por isso é descartado: o script nunca pode clicar nele.
    function localizarBotaoDaPagina(decisao) {
        return [...document.querySelectorAll(decisao.seletorBotao)]
            .find((botao) => estaVisivel(botao) && !ehBotaoSim(botao)) || null;
    }

    // Botão "Sim" do modal da decisão.
    function localizarBotaoSim(decisao) {
        return [...document.querySelectorAll(decisao.seletorBotao)]
            .find((botao) => estaVisivel(botao) && ehBotaoSim(botao)) || null;
    }

    // Devolve os modais de decisão abertos. Sobe a partir do campo de
    // fundamento até o elemento que também contém a data e a pergunta.
    function localizarModaisAbertos() {
        const modais = [];
        for (const fundamento of document.querySelectorAll(SELETOR_FUNDAMENTO)) {
            if (!estaVisivel(fundamento)) continue;
            let raiz = fundamento.parentElement;
            while (raiz && raiz !== document.body) {
                const data = raiz.querySelector(SELETOR_DATA);
                const decisao = Object.values(DECISOES)
                    .find((item) => item.textoModal.test(raiz.textContent));
                if (data && decisao) {
                    modais.push({ raiz, fundamento, data, decisao });
                    break;
                }
                raiz = raiz.parentElement;
            }
        }
        return modais;
    }

    // Situação exibida no topo da justificativa (ex.: RECEBIDA, DEFERIDA).
    function situacaoComecaCom(situacao) {
        const achado = document.body.textContent.match(/Situação\s*:\s*([A-ZÀ-Ú]+)/i);
        return Boolean(achado) && achado[1].toUpperCase().startsWith(situacao);
    }

    async function esperarModal(decisao, telaInicial) {
        const limite = Date.now() + CONFIG.tempoMaximoModal;
        while (Date.now() < limite) {
            if (location.hash !== telaInicial) {
                throw new Error('A tela mudou antes do preenchimento. Nada foi preenchido.');
            }
            const modal = localizarModaisAbertos().find((item) => item.decisao === decisao);
            if (modal) return modal;
            await aguardar(CONFIG.intervaloBusca);
        }
        throw new Error('O modal não abriu a tempo. Nada foi preenchido.');
    }

    // =====================================================================
    // FLUXO PRINCIPAL
    // =====================================================================

    // Espera o "Sim" ser liberado e coloca o foco nele, sem acioná-lo.
    async function focarBotaoSim(modal) {
        const limite = Date.now() + CONFIG.tempoMaximoSim;
        while (Date.now() < limite) {
            const sim = localizarBotaoSim(modal.decisao);
            if (sim && !sim.disabled) {
                sim.classList.add(CLASSE_FOCO);
                sim.focus();
                // O ELO pode mover o foco ao terminar de abrir o modal.
                await aguardar(CONFIG.intervaloBusca * 2);
                if (document.activeElement === sim) return true;
                // O usuário já está editando um dos campos: não atrapalha.
                if ([modal.fundamento, modal.data].includes(document.activeElement)) return false;
            }
            await aguardar(CONFIG.intervaloBusca);
        }
        return false;
    }

    // Abre o modal e preenche os campos. NÃO confirma: acionar o "Sim"
    // (Enter ou clique) é sempre ato do usuário, depois da conferência.
    async function prepararDecisao(decisao) {
        if (emExecucao) return;
        emExecucao = true;
        atualizarPainel();

        try {
            const telaInicial = location.hash;
            const abertos = localizarModaisAbertos();

            if (abertos.some((item) => item.decisao !== decisao)) {
                throw new Error('O modal da outra decisão está aberto. Feche-o antes de continuar.');
            }

            if (abertos.length === 0) {
                const botao = localizarBotaoDaPagina(decisao);
                if (!botao) throw new Error('O botão original não foi encontrado nesta página.');
                if (botao.disabled) throw new Error('O ELO não permite esta decisão na situação atual da justificativa.');
                botao.click();
            }

            const modal = await esperarModal(decisao, telaInicial);
            const configuracao = obterConfiguracao();
            const fundamento = configuracao[decisao.nome];
            preencherCampo(modal.fundamento, fundamento);
            preencherCampo(modal.data, configuracao.dataDecisao);

            // Confere se o ELO manteve os valores.
            await aguardar(CONFIG.esperaConferencia);
            if (!modal.fundamento.isConnected
                || modal.fundamento.value !== fundamento
                || modal.data.value !== configuracao.dataDecisao) {
                throw new Error('O ELO não manteve os valores preenchidos. Confira os campos.');
            }

            const focado = await focarBotaoSim(modal);
            mostrarAviso(focado
                ? 'Campos preenchidos. Confira e tecle Enter para salvar.'
                : 'Campos preenchidos. Confira e clique em "Sim" para salvar.', 'sucesso');
        } catch (erro) {
            console.warn('[ELO decisão]', erro);
            mostrarAviso(erro.message, 'erro');
        } finally {
            emExecucao = false;
            atualizarPainel();
        }
    }

    // =====================================================================
    // VOLTAR APÓS SALVAR
    // =====================================================================

    // A decisão foi gravada quando o modal fechou e o ELO mostra a nova
    // situação ou deixa de oferecer o botão da decisão.
    function decisaoFoiGravada(decisao) {
        if (localizarModaisAbertos().length > 0) return false;
        if (situacaoComecaCom(decisao.situacaoFinal)) return true;
        const original = localizarBotaoDaPagina(decisao);
        const voltar = [...document.querySelectorAll(SELETOR_VOLTAR)].find(estaVisivel);
        return Boolean(voltar) && (!original || original.disabled);
    }

    // Só observa o acionamento do "Sim" pelo usuário (clique ou Enter); nunca o provoca.
    function aoClicarNaPagina(evento) {
        if (!evento.isTrusted || aguardandoGravacao || !voltarEstaLigado()) return;
        if (!estaNaTelaDeJustificativa() || !(evento.target instanceof Element)) return;
        const botao = evento.target.closest('button');
        if (!botao || botao.disabled || !ehBotaoSim(botao)) return;
        const modal = localizarModaisAbertos()[0];
        if (modal) voltarDepoisDeSalvar(modal.decisao);
    }

    async function voltarDepoisDeSalvar(decisao) {
        aguardandoGravacao = true;
        const telaInicial = location.hash;
        try {
            const limite = Date.now() + CONFIG.tempoMaximoSalvar;
            let gravadaDesde = null;
            while (gravadaDesde === null || Date.now() - gravadaDesde < CONFIG.estabilidadeSalvar) {
                if (location.hash !== telaInicial) return; // a tela já mudou
                if (Date.now() > limite) {
                    throw new Error('Não foi possível confirmar a gravação. Confira a situação e volte manualmente.');
                }
                if (!decisaoFoiGravada(decisao)) gravadaDesde = null;
                else if (gravadaDesde === null) gravadaDesde = Date.now();
                await aguardar(CONFIG.intervaloBusca);
            }

            // Permite desligar a opção enquanto o ELO grava.
            if (!voltarEstaLigado()) return;

            // Tenta de novo uma vez se o primeiro clique não trocar a tela.
            for (let tentativa = 1; tentativa <= 2; tentativa++) {
                const voltar = [...document.querySelectorAll(SELETOR_VOLTAR)].find(estaVisivel);
                if (voltar && !voltar.disabled) voltar.click();
                const limiteVoltar = Date.now() + CONFIG.esperaVoltar;
                while (Date.now() < limiteVoltar) {
                    if (location.hash !== telaInicial) return;
                    await aguardar(CONFIG.intervaloBusca);
                }
            }
            throw new Error('A decisão foi salva, mas a tela não voltou. Clique em "Voltar".');
        } catch (erro) {
            console.warn('[ELO decisão]', erro);
            mostrarAviso(erro.message, 'erro');
        } finally {
            aguardandoGravacao = false;
        }
    }

    // =====================================================================
    // INTERFACE
    // =====================================================================

    function criarPainel() {
        const painel = document.createElement('div');
        painel.id = ID_PAINEL;
        painel.append(...criarMenuConfiguracao());
        for (const [nome, decisao] of Object.entries(DECISOES)) {
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.dataset.decisao = nome;
            botao.textContent = decisao.rotulo;
            botao.addEventListener('click', () => prepararDecisao(decisao));
            painel.appendChild(botao);
        }
        painel.appendChild(criarOpcaoVoltar());
        document.body.appendChild(painel);
        return painel;
    }

    function criarCampo(rotulo, campo) {
        const grupo = document.createElement('label');
        grupo.append(rotulo, campo);
        return grupo;
    }

    function criarBotaoDoMenu(texto, aoClicar) {
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.textContent = texto;
        botao.addEventListener('click', aoClicar);
        return botao;
    }

    // Menu recolhível com a data e os textos. Fica acima dos botões, para
    // que eles não mudem de lugar ao abrir. Devolve [menu, botão "Configurar"].
    function criarMenuConfiguracao() {
        const menu = document.createElement('div');
        menu.id = 'elo-decisao-menu';
        menu.hidden = true;

        const data = document.createElement('input');
        data.type = 'date';
        const deferir = document.createElement('textarea');
        const indeferir = document.createElement('textarea');
        deferir.rows = 4;
        indeferir.rows = 7;

        const mostrarValores = (valores) => {
            data.value = valores.dataDecisao;
            deferir.value = valores.deferir;
            indeferir.value = valores.indeferir;
        };

        const alternar = criarBotaoDoMenu('', () => definirAberto(menu.hidden));
        alternar.dataset.menu = 'alternar';
        alternar.setAttribute('aria-controls', menu.id);

        // Ao abrir, mostra sempre o que está salvo; ao recolher sem salvar, descarta.
        function definirAberto(aberto) {
            if (aberto) mostrarValores(obterConfiguracao());
            menu.hidden = !aberto;
            alternar.textContent = aberto ? '▾ Recolher' : '⚙ Configurar';
            alternar.setAttribute('aria-expanded', String(aberto));
        }

        const salvar = criarBotaoDoMenu('Salvar', () => {
            if (!dataEhValida(data.value)) {
                mostrarAviso('Informe uma data de decisão válida.', 'erro');
                data.focus();
                return;
            }
            const vazio = [deferir, indeferir].find((campo) => !campo.value.trim());
            if (vazio) {
                mostrarAviso('O texto da decisão não pode ficar vazio.', 'erro');
                vazio.focus();
                return;
            }
            try {
                localStorage.setItem(CHAVE_CONFIGURACAO, JSON.stringify({
                    dataDecisao: data.value,
                    deferir: deferir.value.trim(),
                    indeferir: indeferir.value.trim()
                }));
            } catch (erro) {
                console.warn('[ELO decisão]', erro);
                mostrarAviso('O navegador não permitiu salvar a configuração.', 'erro');
                return;
            }
            definirAberto(false);
            mostrarAviso('Configuração salva neste navegador.', 'sucesso');
        });
        salvar.dataset.menu = 'salvar';

        // Só preenche os campos; a troca vale depois de "Salvar".
        const restaurar = criarBotaoDoMenu('Restaurar padrão', () => {
            mostrarValores(obterConfiguracaoPadrao());
            mostrarAviso('Valores padrão carregados. Clique em "Salvar" para aplicar.', 'sucesso');
        });

        const acoes = document.createElement('div');
        acoes.append(restaurar, salvar);
        menu.append(
            criarCampo('Data da decisão', data),
            criarCampo('Texto para deferir', deferir),
            criarCampo('Texto para indeferir', indeferir),
            acoes
        );
        definirAberto(false);
        return [menu, alternar];
    }

    function criarOpcaoVoltar() {
        const opcao = document.createElement('label');
        const caixa = document.createElement('input');
        caixa.type = 'checkbox';
        caixa.checked = voltarEstaLigado();
        caixa.addEventListener('change', () => GM_setValue(CHAVE_VOLTAR, caixa.checked));
        opcao.append(caixa, 'Voltar após salvar');
        return opcao;
    }

    // Mostra o painel só na tela da justificativa e libera cada botão
    // apenas quando o botão equivalente do ELO está disponível.
    function atualizarPainel() {
        let painel = document.getElementById(ID_PAINEL);
        if (!estaNaTelaDeJustificativa()) {
            if (painel) painel.remove();
            return;
        }
        if (!painel) painel = criarPainel();
        for (const botao of painel.querySelectorAll('button[data-decisao]')) {
            const original = localizarBotaoDaPagina(DECISOES[botao.dataset.decisao]);
            const bloqueado = emExecucao || !original || original.disabled;
            if (botao.disabled !== bloqueado) botao.disabled = bloqueado;
        }
    }

    GM_addStyle(`
        /* Mesma largura, altura e alinhamento do botão flutuante
           "Receber justificativa", que fica logo abaixo. */
        #${ID_PAINEL} {
            position: fixed; right: 20px; bottom: 86px; z-index: 9999;
            display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
        }
        #${ID_PAINEL} > button, #${ID_PAINEL} > label { box-sizing: border-box; width: 181px; height: 43px; white-space: nowrap; }
        #${ID_PAINEL} > button {
            padding: 0 8px; border: 1px solid; border-radius: 5px;
            font: 600 13px Roboto, Arial, sans-serif; color: #fff; cursor: pointer;
            box-shadow: 0 2px 6px rgba(0, 0, 0, .3);
        }
        #${ID_PAINEL} button[data-decisao="deferir"] { background: #00796b; border-color: #00594f; }
        #${ID_PAINEL} button[data-decisao="indeferir"] { background: #b3261e; border-color: #8c1d18; }
        #${ID_PAINEL} button:hover:not(:disabled) { filter: brightness(1.15); }
        #${ID_PAINEL} button:disabled { background: #d5d5d5; border-color: #bbb; color: #666; cursor: not-allowed; }
        #${ID_PAINEL} > label {
            display: flex; align-items: center; justify-content: center; gap: 8px; margin: 0; padding: 0 8px;
            border: 1px solid #bbb; border-radius: 5px; background: #fff; color: #222;
            font: 600 13px Roboto, Arial, sans-serif; cursor: pointer;
            box-shadow: 0 2px 6px rgba(0, 0, 0, .3);
        }
        #${ID_PAINEL} > label input { width: 16px; height: 16px; margin: 0; accent-color: #00796b; cursor: pointer; }
        #${ID_PAINEL} > button[data-menu] { background: #455a64; border-color: #2f3e45; }
        #elo-decisao-menu {
            box-sizing: border-box; width: 380px; max-width: calc(100vw - 40px); align-self: flex-end;
            max-height: calc(100vh - 320px); overflow-y: auto; padding: 14px;
            border: 1px solid #bbb; border-radius: 5px; background: #fff; color: #222;
            box-shadow: 0 2px 8px rgba(0, 0, 0, .35); font: 13px Roboto, Arial, sans-serif;
        }
        #elo-decisao-menu[hidden] { display: none; }
        #elo-decisao-menu label { display: block; margin: 0 0 12px; font-weight: 600; }
        #elo-decisao-menu input, #elo-decisao-menu textarea {
            box-sizing: border-box; display: block; width: 100%; margin-top: 4px; padding: 7px 8px;
            border: 1px solid #888; border-radius: 4px; background: #fff; color: #222;
            font: 13px/1.4 Roboto, Arial, sans-serif; resize: vertical;
        }
        #elo-decisao-menu input { width: 160px; }
        #elo-decisao-menu > div { display: flex; justify-content: flex-end; gap: 8px; }
        #elo-decisao-menu button {
            padding: 9px 14px; border: 1px solid #888; border-radius: 4px; background: #fff; color: #222;
            font: 600 13px Roboto, Arial, sans-serif; cursor: pointer;
        }
        #elo-decisao-menu button[data-menu="salvar"] { background: #00796b; border-color: #00594f; color: #fff; }
        #elo-decisao-menu button:hover { filter: brightness(.93); }
        .${CLASSE_FOCO}:focus { outline: 3px solid #ff8c00 !important; outline-offset: 2px; }
        #${ID_AVISO} {
            position: fixed; top: 20px; left: 50%; transform: translateX(-50%); z-index: 10000;
            max-width: 90vw; padding: 12px 20px; border-radius: 5px; color: #fff;
            font: 600 14px Roboto, Arial, sans-serif; box-shadow: 0 2px 8px rgba(0, 0, 0, .35);
        }
        #${ID_AVISO}.sucesso { background: #00594f; }
        #${ID_AVISO}.erro { background: #8c1d18; }
    `);

    // =====================================================================
    // INICIALIZAÇÃO
    // =====================================================================

    // O ELO troca de tela sem recarregar a página, por isso a verificação periódica.
    document.addEventListener('click', aoClicarNaPagina, true);
    atualizarPainel();
    setInterval(atualizarPainel, CONFIG.intervaloTela);
})();
