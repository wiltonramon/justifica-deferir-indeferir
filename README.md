# ELO 22 | Deferir e indeferir justificativa

Userscript para servidores da Justiça Eleitoral que analisam requerimentos de justificativa no **ELO 22** (`cad-elo22.tse.jus.br`). Ele adiciona dois botões flutuantes à tela da justificativa, que abrem o modal da decisão e preenchem o fundamento e a data.

**O script nunca aciona o "Sim".** Ele só deixa o foco nesse botão. A conferência e a confirmação da decisão são sempre manuais.

## O que o script faz

- Adiciona os botões **Deferir justificativa** (verde) e **Indeferir justificativa** (vermelho).
- Abre o modal correspondente do ELO.
- Preenche os campos **Fundamento** e **Data da decisão**.
- Confere se o ELO manteve os valores e mostra um aviso com o resultado.
- Permite configurar a data e os textos em um menu recolhível, sem editar o código.
- Coloca o foco no botão **Sim**, destacado em laranja, para você confirmar com a tecla **Enter**.
- Volta à listagem de justificativas do eleitor depois que você salva a decisão (opcional).

## Antes de usar: configure a data e os textos

O script vem com a data **18/11/2026**. Troque-a pela data da decisão da sua zona eleitoral antes do primeiro uso:

1. Na tela de uma justificativa, clique em **Configurar**, acima dos botões.
2. Altere a data e, se quiser, os textos para deferir e indeferir.
3. Clique em **Salvar**.

O botão **Restaurar padrão** recoloca os valores originais nos campos. A troca só vale depois de **Salvar**. Recolher o menu sem salvar descarta as alterações.

Os textos padrão são:

**Deferimento**

> DEFIRO o requerimento de justificativa de ausência às eleições, tendo em vista que os elementos apresentados são suficientes para justificar o não comparecimento à votação.

**Indeferimento**

> INDEFIRO o requerimento de justificativa de ausência às eleições, uma vez que os elementos apresentados, por si só, não demonstram impedimento ao comparecimento à votação nem à apresentação da justificativa no dia do pleito, a qual poderia ter sido realizada presencialmente em qualquer local de votação ou por meio do aplicativo e-Título.

A configuração fica no `localStorage` do navegador e é mantida nas atualizações do script. Ela não acompanha você em outro navegador ou computador, e volta ao padrão se os dados do site do ELO forem apagados. Por isso, confira sempre a data no modal.

## Como usar

1. Instale a extensão [Tampermonkey](https://www.tampermonkey.net/) e, depois, [este script](https://github.com/wiltonramon/justifica-deferir-indeferir/raw/main/justifica-deferir-indeferir.user.js).
2. Entre no ELO 22 e abra a justificativa de um eleitor.
3. Clique em **Deferir justificativa** ou **Indeferir justificativa**.
4. Confira o fundamento e a data no modal.
5. Tecle **Enter** ou clique em **Sim** para salvar. Para cancelar, clique em **Não**.

## Voltar após salvar

Abaixo dos botões há a caixa **Voltar após salvar**, que liga ou desliga o retorno automático. Ela vem **ligada**, e a sua escolha fica guardada para os próximos acessos.

Com a opção ligada, depois que você confirma no **Sim**, o script espera o ELO gravar a decisão e só então clica em **Voltar**. Se não conseguir confirmar a gravação em 20 segundos, ele permanece na tela e mostra um aviso.

## Proteções

- Os botões só aparecem na tela de uma justificativa específica.
- Um botão fica cinza quando a opção equivalente não está disponível no ELO.
- Se o modal da outra decisão estiver aberto, o script avisa e não preenche nada.
- Se a tela mudar antes de o modal abrir, o preenchimento é cancelado.

## Privacidade

O script funciona apenas no navegador. Ele não coleta, não armazena e não envia dados de eleitores, e não faz requisições a outros sites.

Permissões e armazenamento usados:

- `GM_addStyle`: aparência dos botões e dos avisos.
- `localStorage` do site do ELO: guardar a data e os textos configurados.
- `GM_getValue` e `GM_setValue`: guardar, no próprio navegador, se a opção **Voltar após salvar** está ligada.

## Observações

- Script independente, sem vínculo oficial com o TSE ou com os Tribunais Regionais Eleitorais.
- O acesso ao ELO 22 é restrito a usuários autorizados.
- Mudanças na página do ELO podem exigir atualização do script.
- A responsabilidade pela decisão registrada é de quem a confirma no sistema.

## Autor e licença

Ramon Machado. Distribuído sob a [licença MIT](https://github.com/wiltonramon/justifica-deferir-indeferir/blob/main/LICENSE).
