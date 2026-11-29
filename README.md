# wiki-scripts

Scripts de usuário simples, de um arquivo só, para a **Wikipédia em português**. Cada arquivo de `scripts/` é publicado como está em `Usuário:Hyperxzy/Scripts/<arquivo>`, automaticamente, pelo GitHub Actions.

| Script | O que faz |
|---|---|
| [DireitoAoVoto.js](scripts/DireitoAoVoto.js) — documentação: [Usuário:Hyperxzy/Direito ao Voto](https://pt.wikipedia.org/wiki/Usuário:Hyperxzy/Direito_ao_Voto) ([fonte](docs/DireitoAoVoto.wiki)) | Nas páginas de votação, confere o [direito ao voto](https://pt.wikipedia.org/wiki/Wikipédia:Direito_a_voto) de cada voto e põe **[anular]** ao lado dos que não cumprem as regras |

## DireitoAoVoto

Em cada página de votação, o script lê o wikitexto, acha os votos (itens `# …` assinados, fora das seções de comentários) e confere, para cada assinatura, as regras de [WP:DV](https://pt.wikipedia.org/wiki/Wikipédia:Direito_a_voto):

| Regra | Como é conferida |
|---|---|
| 1. Usuário registrado | Assinatura de IP ou de conta temporária não vale |
| 2. Primeira contribuição há mais de 90 dias antes do início da votação | Primeira edição da conta (`list=usercontribs`) |
| 3. Mais de 300 edições no domínio principal antes do início da votação | Edições no domínio principal até o início (para de contar em 301) |
| 4. Robôs não votam | Conta no grupo `bot` (contas sockpuppets não são detectadas) |

Os votos que não cumprem alguma regra ganham uma marca ao lado, por exemplo **⚠ sem direito ao voto (regra 3: 120 edições no domínio principal) [anular]**. Ao clicar em **[anular]**, o script pede a confirmação do motivo (já preenchido) e faz a edição no formato de WP:DV:

```
#:<s>voto original 19h52min de 14 de novembro de 2026 (UTC)</s> {{subst:direito ao voto|motivo}} ~~~~
```

(com `::` em vez de `#:` quando o voto é o primeiro da lista, como a política pede). Antes de gravar, o script lê de novo a versão atual da página e acha o voto pela assinatura (usuário e data). A edição usa detecção de conflito de edição, e só aquela linha é alterada.

No topo da página aparece um resumo: início considerado para a votação, quantos votos têm direito, quantos não têm e quantos não puderam ser conferidos (ex.: conta renomeada).

**Onde roda sozinho:** subpáginas de `Wikipédia:Votações/`, `Wikipédia:Administradores/Pedidos de aprovação/`, `Wikipédia:Eliminadores/Pedidos de aprovação/`, `Wikipédia:Burocratas/Pedidos de aprovação/`, `Wikipédia:Verificadores de contas/Candidaturas/` (e `CheckUser/Candidaturas/`) e `Wikipédia:Supressores/Candidaturas/` (e `Oversight/Candidaturas/`). Em qualquer outra página do domínio Wikipédia, use **Ferramentas › Conferir direito ao voto**.

**Início da votação**, nesta ordem: o parâmetro `início` (ou o 1.º) de `{{Wikipédia/Votação}}`; um aviso como "Esta votação iniciou-se às 19h39min de 14 de novembro de 2026"; a data de criação da página. A fonte aparece no resumo, e **[alterar]** permite informar outra data.

**Votação encerrada** (`{{Wikipédia/Votação encerrada}}` ou cabeçalho de "Concluídos"): a verificação aparece, mas sem o [anular].

### Instalação

Em [Especial:Minha página/common.js](https://pt.wikipedia.org/wiki/Especial:Minha_página/common.js):

```js
importScript( 'Usuário:Hyperxzy/Scripts/DireitoAoVoto.js' );
```

Opções (antes da linha acima, todas opcionais):

```js
window.direitoAoVotoConfig = {
	simular: true,         // não grava nada: a edição que seria feita aparece no console
	mostrarValidos: true,  // marca também os votos válidos com ✓
	prefixos: [ 'Votações/' ] // subpáginas do domínio Wikipédia onde roda sozinho
};
```

Também dá para mudar `dias` (90) e `edicoes` (300), se a política mudar, e `secoesIgnoradas` (expressão regular dos títulos de seção cujas listas não são votos).

### Limites

- "Edições válidas": o script conta as edições que existem hoje (edições apagadas não aparecem na API) e não julga se cada uma é "válida".
- Sockpuppets (regra 4) e as restrições individuais da regra 4.2 não são conferidos.
- Conta renomeada depois do voto aparece como "não verificado".
- Um voto que não é achado na página renderizada (ex.: um gadget que muda o formato das datas) aparece listado no resumo do topo, com o seu [anular].
- Os resultados de cada conta ficam guardados no navegador por um dia (só para votações que já começaram).

## Publicação automática na wiki

O workflow [`.github/workflows/publicar.yml`](.github/workflows/publicar.yml):

| Quando | O que faz |
|---|---|
| Push em qualquer ramo ou pull request | Roda os testes (`npm test`) |
| Push no ramo padrão (`main`) | Testa e, se passar, publica cada arquivo de `scripts/` e a sua documentação, só as páginas cujo conteúdo mudou |
| *Run workflow* (aba Actions) | Publica sob demanda; com **Só simular**, só mostra o que mudaria; dá para escolher os arquivos |

| Origem | Página |
|---|---|
| `scripts/<nome>.js` | `Usuário:Hyperxzy/Scripts/<nome>.js` |
| `docs/<nome>.wiki` | a página da linha `// Documentação: [[…]]` do cabeçalho do script (ex.: `Usuário:Hyperxzy/Direito ao Voto`), com o campo `versão` da infobox preenchido com a `VERSAO` do script |

**Edições feitas na wiki:** a documentação só é substituída se a última edição dela foi da própria publicação (resumo "Atualização de…"). Se alguém a editou na wiki, ela é pulada com um aviso no Actions: leve a mudança para `docs/<nome>.wiki` e rode o workflow com **Substituir a documentação mesmo se editada na wiki**. O código é sempre substituído (o repositório é a fonte).

Para ligar:

1. Em [Especial:BotPasswords](https://pt.wikipedia.org/wiki/Especial:BotPasswords), crie uma senha de robô (ex.: `wiki-scripts`) com as permissões **Editar páginas existentes**, **Criar, editar e mover páginas** e **Editar o seu CSS/JSON/JavaScript de usuário**.
2. Em *Settings › Secrets and variables › Actions*, crie os segredos `WIKI_BOT_USER` (ex.: `Hyperxzy@wiki-scripts`) e `WIKI_BOT_PASSWORD`. Sem eles, a publicação é pulada com um aviso.
3. Opcional: em *Settings › Environments*, abra o ambiente `wiki` (criado na primeira execução) e marque **Required reviewers** para aprovar cada publicação.

Para desligar a publicação automática sem apagar os segredos, crie a variável do repositório `PUBLICAR_NA_WIKI` com o valor `nao`.

O resumo das edições é "Atualização de DireitoAoVoto 1.0.0 (GitHub abc1234: mensagem do commit)"; a versão vem da constante `VERSAO` do script.

No computador:

```sh
WIKI_BOT_USER=… WIKI_BOT_PASSWORD=… DRY_RUN=true npm run publicar
```

## Desenvolver

```sh
npm test    # Node.js 18 ou mais novo; sem dependências
```

Os testes (em `tests/`) cobrem a leitura dos votos, das datas e do início da votação, as regras e a linha anulada, e conferem que o arquivo pode ser salvo na wiki sem que nada seja expandido (sem assinatura nem `subst:` literais fora de strings partidas, tudo dentro de `//<nowiki>`).

Para testar na wiki sem publicar: abra uma página de votação, defina `window.direitoAoVotoConfig = { simular: true };` no console e cole o conteúdo de `scripts/DireitoAoVoto.js`.

### Novo script

Ponha o arquivo em `scripts/` com o mesmo formato: cabeçalho em comentários (com a ligação para a página na wiki e a linha `// Documentação: [[…]]`), o código entre `//<nowiki>` e `//</nowiki>`, e uma constante `VERSAO`. Escreva a documentação em `docs/<nome>.wiki`, com a infobox `{{Info/Script de usuário}}` (o campo `versão` é preenchido na publicação). A próxima publicação cria as duas páginas.

## Créditos

Estrutura e publicação seguem o [EADtools](https://github.com/eduardogott/EADtools) e o [AjustesPlus](https://github.com/eduardogott/AjustesPlus). Desenvolvimento: [Hyperxzy](https://pt.wikipedia.org/wiki/Usuário:Hyperxzy).
