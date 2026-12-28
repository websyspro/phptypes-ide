# PHPTypes

IDE para PHP com tipos, em Electron. Os tipos, erros e sugestões (inclusive as do próprio PHP; em `.php`, sugestões e erros de sintaxe) vêm do `php-type-server`,
da biblioteca [websyspro/phptypes](https://github.com/websyspro/phptypes), o mesmo usado pela extensão do VS Code.

## Instalar

No Windows, com o [Node.js](https://nodejs.org) e o [Git](https://git-scm.com):

```
git clone https://github.com/websyspro/phptypes-ide.git
cd phptypes-ide
npm install
node node_modules/electron/install.js
```

O PHP pode ser baixado pela própria IDE.

## Montar o .exe

`npm run exe` cria o instalador do Windows em `instalador/`. A versão é a do `package.json`.

## Usar

Dê dois cliques em `PHPTypes.cmd`. Para conhecer, abra a pasta `exemplo` e aperte F5.

Uma pasta com `tsconfig.json` ou `package.json`, e nada de PHP, abre como projeto TypeScript: usa o Node.js e o npm da máquina, e o F5 roda o script `dev` ou `start`, ou o `index.ts`. Os tipos, erros e sugestões vêm do TypeScript que acompanha a IDE.

| Tecla | O que faz |
|---|---|
| F5 | Salva, compila, sobe o `php -S` e mostra a página no painel ao lado |
| Shift+F5 | Para o servidor |
| Shift+Alt+F | Formata HTML, CSS, JavaScript e JSON |
| Ctrl+S / Ctrl+W | Salva / fecha o arquivo |
| Ctrl+O / Ctrl+N | Abre pasta / cria arquivo |
| Ctrl+Shift+N | Novo projeto |
| Ctrl+Tab | Troca de aba |
| F2 / Delete | Na lista: renomeia / manda para a Lixeira. O botão direito mostra o resto |
| Botão direito | Na lista, na aba e dentro do arquivo: ações só dele, como **Ver o PHP gerado** |
| Mouse em cima de um nome | Mostra a assinatura da classe, do método ou da função |
| Ctrl + clique, ou F12 | Em cima de uma classe, um método, uma propriedade ou uma função: abre onde ela é declarada |
| Clique em **3 referências** | Acima de classes, interfaces, enums, casos, métodos, propriedades, constantes e funções: lista onde o projeto usa. **Possíveis** são chamadas em que não dá para saber a classe |
| Ctrl+P | Pesquisa arquivos; `Cliente.php:20` abre na linha 20 |
| Ctrl+B | Mostra ou esconde os arquivos |
| Ctrl+= / Ctrl+- / Ctrl+0 | Aumenta, diminui ou volta a letra ao normal |
| Alt | Abre os menus |
| Minimapa | A miniatura do arquivo, à direita: um clique leva àquela parte. Liga e desliga em **Exibir** |
| Ctrl+J | Mostra ou esconde o painel de baixo |

Em um projeto PHP Types, os tipos ficam nos próprios `.php` e no PHP dos `.html`. O F5 roda uma cópia dele, na pasta `.phptypes`, com o PHP comum gerado, o CSS, as imagens e o `vendor`. Assim os
gerados não se misturam ao seu código. A pasta não aparece na lista nem vai para o Git. O que o site grava com `__DIR__`, como uploads, fica
nessa cópia, e a IDE não apaga. Os scripts do Composer também rodam nela. Um projeto PHP Padrão roda direto da pasta dele.

Com o servidor ligado, salvar compila só o arquivo que mudou e o navegador se atualiza sozinho (hot reload). Se só o CSS mudou,
a página nem recarrega; se há erro, ele aparece sobre a página. Para isso a IDE fica entre o navegador e o `php -S` e põe um script nas páginas
na hora de mostrar: o projeto não muda. A única diferença para o PHP é `$_SERVER['SERVER_PORT']`, que traz a porta interna; `HTTP_HOST` traz
a certa. Desliga em **Executar > Desligar hot reload**.

No `composer.json`, o botão direito tem **Scripts**, com um submenu dos scripts dele (também no menu Executar). A IDE
salva, compila o projeto e roda `composer run-script` com o PHP do projeto. O que está rodando fica no rodapé, com o botão de parar.
Ao lado, **Composer** traz os comandos principais: install, update, require, dump-autoload, show, outdated, audit e validate.

Os arquivos `.tphp`, dos projetos de antes, continuam funcionando. O `.php` gerado por um deles não aparece na lista nem na pesquisa. Para ver, use **Exibir > Mostrar .php gerados**.

Se um arquivo tem o nome da classe, renomear pela IDE
também troca a classe em todo o projeto: no `use`, nos tipos e no PHPDoc. O F2 em cima de uma classe, no código, faz
o mesmo. Nomes dentro de textos, como `'App\\Produto'`, não mudam.

### O painel da página

O F5 mostra o site à direita do editor, com voltar, avançar, recarregar, o endereço, fechar e abrir no navegador. Fechar o painel para o
servidor. Ele tem 1024 px quando ainda sobra espaço para o editor, e 40% da janela nas outras; a borda pode ser arrastada, e dois cliques
nela voltam ao tamanho de costume. O botão de celular, no canto, mostra a
página em um aparelho, com o tamanho, o toque e a identificação dele: dá para escolher o modelo, a largura e a altura, o zoom e girar. Com a página em foco, F12 abre as ferramentas do desenvolvedor. O painel guarda os seus próprios cookies,
separados do navegador.

### HTML, CSS e JavaScript

Nos `.html`, `.css` e `.js`, e também dentro dos `.php`: sugestões, explicação ao passar o mouse, parâmetros, cores, erros em
Problemas, F2 e Ctrl + clique. Em `class=""` aparecem as classes dos `.css` do projeto, em `href=""` e `src=""` os arquivos, e as funções dos
`.js` valem em todas as páginas. As tags se fecham sozinhas. O F2 de uma função usada em vários arquivos muda os `.js` e as páginas abertas:
uma página fechada não é alterada.

Um `.html` com `<?php` ou `<?=` dentro é tratado como um `.php`: tem as cores, as sugestões e os erros do PHP, e o F5 o executa. Em um
projeto PHP Types, ele também pode ter tipos. Na hospedagem isso depende dela: a maioria só executa os `.php`.

## Configurar o projeto

`phptypes.json`, na pasta do projeto. **Novo projeto** já o cria:

```json
{ "tipos": true, "servidor": { "porta": 8000, "pasta": "public", "tipo": "ui" } }
```

Com `"tipos": true`, é um projeto PHP Types; sem isso, é PHP Padrão e nada é compilado. O nome antigo, `tphp.json`, ainda vale para o servidor.

Com `"tipo": "api"`, o F5 não abre o painel. Os acessos, os erros e os avisos do hot reload aparecem só na Saída.

Sem ele, usa a porta 8000 e a pasta `public`, se existir.

## Novo projeto

**Novo projeto** abre uma aba, com dois tipos:

- **PHP Types**: `.php` com tipos conferidos, com o `websyspro/phptypes` instalado e o atalho `composer build`, que monta a `dist`.
- **PHP Padrão**: PHP comum, com hot reload.

Cada um pode ser um **Project** (site ou sistema, com a pasta `public`) ou uma **Library** (pacote, só com `src`). A aba também pede o nome,
a descrição, o namespace, o autor e a licença do `composer.json`, se é UI ou API, a versão do PHP e a porta, e o endereço de um
repositório, opcional: com ele, a IDE faz o `git init` e o `git remote add origin`, sem enviar nada. A pasta leva o
nome que vem depois da barra: `websyspro/minha-loja` fica em `minha-loja`. Se algo falhar ou for cancelado, ela é apagada.

**Arquivo > Configurações do projeto** abre a mesma aba para mudar depois. Só o que você mudar é escrito no `composer.json` e no `phptypes.json`.
O namespace não muda por ali, porque está em todas as classes.

## Vários projetos na mesma janela

**Arquivo > Adicionar pasta à janela** junta outro projeto aos que já estão abertos. Um projeto novo também entra assim.

- Cada projeto tem o seu servidor: o botão na linha dele liga e para, e mostra a porta. Vários podem rodar ao mesmo tempo, em portas diferentes.
- O F5, o Composer e a versão do PHP valem para o projeto do arquivo aberto.
- Cada um tem a sua Saída. A lista ao lado da aba escolhe qual aparece.
- **Fechar projeto** só o tira da janela, sem apagar nada. **Abrir pasta** fecha todos e abre outro.

Ao abrir, a IDE volta com os projetos da última vez, com os servidores parados.

## Barra de ferramentas

Os ícones à esquerda trocam o painel ao lado do editor. Clicar no que já está aberto esconde o painel.

- **Arquivos** (`Ctrl+Shift+E`): os projetos e seus arquivos.
- **Pesquisar** (`Ctrl+Shift+F`): procura um texto dentro dos arquivos de todos os projetos, inclusive no que ainda não foi salvo.
  A seta ao lado do campo abre o **Substituir** (`Ctrl+Shift+H`): mostra como fica cada linha e troca tudo, um arquivo ou um lugar só.
  O **Desfazer** volta tudo, menos os arquivos que você mudou depois.
  Ficam de fora o `vendor`, o `node_modules`, a `dist`, os `.php` gerados e os arquivos com mais de 1 MB.

## Versões do PHP

A versão do projeto aparece ao lado do botão Rodar. A lista e a escolha de cada projeto ficam em
`%APPDATA%\PHPTypes\preferencias.json`. Ao abrir uma pasta, a IDE procura no PATH e em pastas
comuns: `D:\php-8.4`, `C:\php\8.4`, XAMPP, WampServer e Laragon.

**Baixar outra versão…** busca no site oficial (downloads.php.net), confere a soma SHA-256 e instala em
`%LOCALAPPDATA%\PHPTypes\php\<versão>`, com um `php.ini` que já liga as extensões mais usadas.

O tphp precisa do PHP 8.1 ou mais novo. Em um projeto com PHP mais antigo, a página usa a versão
escolhida, e o tphp usa a mais nova da lista.

## Pacotes do Composer

**Composer**, na barra, mostra os pacotes do projeto, as atualizações e as falhas de segurança conhecidas,
e permite procurar, instalar, atualizar e remover. Usa o `composer.phar` do PATH; sem ele, a IDE baixa um
em `%LOCALAPPDATA%\PHPTypes\composer`.

As consultas rodam sem plugins nem scripts. Instalar, atualizar e remover executam os do projeto, como no terminal.

## Gerar a dist

**Executar > Gerar dist** roda o `php-type --build`, que compila tudo e monta a pasta `dist`, pronta para enviar: os `.php`, os `composer.*`, o CSS e as imagens. Ficam de
fora o `phptypes.json`, os arquivos com senhas, como `.env`, e os de ferramentas, como `.github`. Com erro de tipo, nada muda.

O `vendor` também fica de fora. Em um site, rode `composer install --no-dev` no servidor; em um pacote, quem instala baixa as dependências.

A `dist` não vai para o Git, e o que você puser nela não é apagado. Se já existe uma `dist` de outra ferramenta, a IDE avisa e não mexe.

## Publicar um projeto

**Executar > Publicar projeto** prepara o GitHub Actions para mandar o site à hospedagem, por SSH, a cada envio ao Git.

1. Preencha os dados do **Acesso SSH** da hospedagem e o PHP que ela usa.
2. **Gerar certificado** cria um par de chaves. A pública vai no painel da hospedagem; a privada, só no GitHub.
3. Confira as variáveis do `.env` da hospedagem. A chave privada aparece na lista, mas nunca vai no `.env`.
4. **Salvar** grava `.github/workflows/publicar.yml`, sem senhas nem dados do servidor.
5. **Salvar e publicar** mostra o que vai, grava os secrets no GitHub, faz o commit e envia, com o login que o Git já tem. Para fazer à mão, os
   links copiam cada valor.

Ao salvar, o `.gitignore` ganha `.env` e `.env.*`, menos o `.env.example`. Se um `.env` já está no Git, nada é enviado.

O que você preenche fica em `%APPDATA%\PHPTypes\sites.json`, cifrado pelo Windows, fora do projeto. O PHP não lê o `.env` sozinho: o projeto precisa de uma
biblioteca, como a `vlucas/phpdotenv`.

A publicação deixa a pasta do site igual ao projeto e apaga o resto, menos `.env`, `storage`, `logs`, `uploads`, `.well-known` e `cgi-bin`. Por isso, na
primeira vez, ela para se a pasta já tem outros arquivos. O `.htaccess`, se o projeto não tem um, leva os acessos à pasta `public` e fecha o resto.

## Publicar um pacote

**Publicar pacote**, no menu Executar, ou **Publicar…**, no painel do Composer, abre uma aba. Ela compila tudo, grava nome e descrição no
`composer.json` e publica. Com erro de tipo, nada é publicado.

- **Packagist**: guarda as mudanças em um commit, cria a tag da versão e envia as duas coisas ao GitHub. O ramo, como `main`, leva só o que
  você escreveu; a tag guarda a `dist`, com os `.php`, e é dela que o Composer instala. Por isso, instale por versão, e não por `dev-main`. Só na primeira vez, é preciso cadastrar o repositório no site do Packagist.
- **Pasta de pacotes**: gera a `dist` e cria um zip dela por versão, sem Git. Quem usa aponta o Composer para a pasta.

Os `.php` gerados que estiverem ao lado dos `.tphp` saem do Git, mas continuam na sua pasta. Arquivos como `.env`, `auth.json` e chaves
não saem da máquina: no zip ficam de fora e, no Git, a publicação para e avisa.

## Desenvolver

- `principal/`: janela, arquivos, servidor do tphp e F5 (Node)
- `tela/`: o que aparece na janela (HTML, CSS e o editor Monaco)
- `modelos/`: arquivos do modelo "PHP com tipos"
- Para mudar a biblioteca junto com a IDE, clone as duas lado a lado e rode `npm install --no-save ../phptypes`
- `npm test` abre a IDE em um projeto temporário e usa teclado e cliques
- `npm run test:recarga` testa o hot reload com um navegador
- `npm run test:baixar` baixa um PHP de verdade (uns 40 MB)
- `npm run test:composer` usa o painel com pacotes de verdade
- `npm run test:publicar` publica em uma pasta e em um repositório local, e instala em outro projeto
- `npm run test:varios` abre vários projetos e roda dois ao mesmo tempo
- `npm run test:novo` cria projetos dos dois tipos e muda as configurações; precisa de internet
- `npm run test:site` confere a aba Publicar projeto, as chaves e os passos do GitHub Actions, sem uma hospedagem
- `npm run test:navegador` confere o painel da página: endereço, voltar, tamanho e fechar
- `npm run test:tipos` confere os tipos em `.php` e `.html`, com o `phptypes.json`
- `npm run test:web` confere HTML, CSS e JavaScript, nos arquivos deles e dentro do PHP
- `npm run test:dicas` confere a assinatura, as referências, o Ctrl + clique e o minimapa

## Licença

[MIT](LICENSE)
