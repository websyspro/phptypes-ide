'use strict';

const fs = require('fs');
const path = require('path');

const ARQUIVO = path.join('.github', 'workflows', 'publicar.yml');
/** A primeira linha diz que o arquivo é da IDE: um de outra origem nunca é trocado. */
const MARCA = '# Gerado pelo PHPTypes, em Executar > Publicar projeto.';

/**
 * Grava no projeto o arquivo que o GitHub Actions segue a cada envio.
 * @param {{ ramo: string, php: string, site: string, publica: string, comTipos: boolean }} dados publica: a pasta que o navegador vê, ou vazio
 */
function gravarActions(pasta, dados) {
    const caminho = path.join(pasta, ARQUIVO);
    if (fs.existsSync(caminho) && !fs.readFileSync(caminho, 'utf8').startsWith(MARCA)) {
        throw new Error('Já existe um .github/workflows/publicar.yml que não foi feito pela IDE. Troque o nome dele e salve de novo.');
    }
    fs.mkdirSync(path.dirname(caminho), { recursive: true });
    fs.writeFileSync(caminho, escreverActions(dados));
    return caminho;
}

function escreverActions({ ramo, php, site, publica, comTipos }) {
    const enviar = comTipos ? 'dist' : '.';
    return `${MARCA}
# Para mudar, use a tela: ao salvar, ela escreve este arquivo de novo.
name: Publicar projeto

on:
  push:
    branches: ['${ramo}']
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: publicar-site
  cancel-in-progress: false

jobs:
  publicar:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v5

      - uses: shivammathur/setup-php@v2
        with:
          php-version: '${php}'
          tools: composer:v2
${comTipos ? GERAR : ''}
      - name: Composer install (produção)
        if: hashFiles('composer.json') != ''
        working-directory: ${enviar}
        run: composer install --no-dev --prefer-dist --no-interaction --no-progress --optimize-autoloader

      - name: Preparar o .env e o .htaccess
        working-directory: ${enviar}
        env:
          ENV_FILE: \${{ secrets.ENV_FILE }}
        run: |
          if [ -n "$ENV_FILE" ]; then
            printf '%s\\n' "$ENV_FILE" > .env
            chmod 600 .env
          fi
          if [ ! -e .htaccess ]; then
            cat > .htaccess <<'FIM'
${recuar(publica ? htaccessDaPublica(publica) : HTACCESS_DA_RAIZ, 10)}
          FIM
          fi

      - name: Configurar SSH
        env:
          SSH_PRIVATE_KEY: \${{ secrets.SSH_PRIVATE_KEY }}
          SSH_HOST: \${{ secrets.SSH_HOST }}
          SSH_PORT: \${{ secrets.SSH_PORT || '22' }}
          SSH_USER: \${{ secrets.SSH_USER }}
          DEPLOY_PATH: \${{ secrets.DEPLOY_PATH }}
        run: |
          for nome in SSH_PRIVATE_KEY SSH_HOST SSH_USER DEPLOY_PATH; do
            if [ -z "\${!nome}" ]; then
              echo "::error::Falta o secret $nome no GitHub, em Settings > Secrets and variables > Actions."
              exit 1
            fi
          done
          umask 077
          mkdir -p ~/.ssh
          printf '%s\\n' "$SSH_PRIVATE_KEY" | tr -d '\\r' > ~/.ssh/id_deploy
          ssh-keyscan -p "$SSH_PORT" "$SSH_HOST" > ~/.ssh/known_hosts
          printf '%s\\n' 'Host site' "HostName $SSH_HOST" "Port $SSH_PORT" "User $SSH_USER" \\
            'IdentityFile ~/.ssh/id_deploy' 'IdentitiesOnly yes' 'BatchMode yes' > ~/.ssh/config

      - name: Conferir a pasta do site
        env:
          DEPLOY_PATH: \${{ secrets.DEPLOY_PATH }}
        run: |
          ssh site "bash -s -- $(printf '%q' "$DEPLOY_PATH")" <<'FIM'
          cd -- "$1" || { echo '::error::A pasta do DEPLOY_PATH não existe na hospedagem.'; exit 1; }
          if [ "$(pwd -P)" = "$(cd ~ && pwd -P)" ]; then
            echo '::error::O DEPLOY_PATH é a pasta da conta inteira. Use a do site.'
            exit 1
          fi
          if [ ! -e .phptypes-deploy ]; then
            outros=$(ls -A | grep -vxE 'default\\.php|cgi-bin|\\.well-known|\\.ftpquota' || true)
            if [ -n "$outros" ]; then
              echo "$outros"
              echo '::error::A pasta já tem outros arquivos, e nada foi mudado. Guarde o que importa e esvazie a pasta. Ou crie nela um arquivo .phptypes-deploy: o que não for do projeto será apagado.'
              exit 1
            fi
            touch .phptypes-deploy
          fi
          FIM

      - name: Enviar arquivos (rsync)
        working-directory: ${enviar}
        env:
          DEPLOY_PATH: \${{ secrets.DEPLOY_PATH }}
        run: |
          rsync -az --delete -e ssh \\
            --exclude='.git/' --exclude='.github/' --exclude='.gitignore' --exclude='.registro.json' \\
            --exclude='Dockerfile' --exclude='docker-compose.yml' --exclude='compose.yaml' \\
            --exclude='composer.phar' --exclude='node_modules/' \\
            --filter='P .env' --filter='P .env.*' --filter='P .phptypes-deploy' \\
            --filter='P storage/' --filter='P logs/' --filter='P uploads/' \\
            --filter='P .well-known/' --filter='P cgi-bin/' \\
            ./ "site:\${DEPLOY_PATH%/}/"
${site ? conferirSite(site) : ''}`;
}

/** Num projeto PHP Types, o Git só tem o código com tipos. */
const GERAR = `
      - name: Gerar os .php
        run: |
          composer install --prefer-dist --no-interaction --no-progress
          php vendor/bin/php-type --build
`;

/** O endereço pode ainda não apontar para a hospedagem: isso só avisa. Um .env aberto para todos, não. */
const conferirSite = (site) => `
      - name: Conferir o site
        env:
          SITE: '${site}'
          ENV_FILE: \${{ secrets.ENV_FILE }}
          DEPLOY_PATH: \${{ secrets.DEPLOY_PATH }}
        run: |
          primeira=$(printf '%s\\n' "$ENV_FILE" | head -n 1 | tr -d '\\r')
          if [ -n "$primeira" ] && curl -sSL --max-time 30 "$SITE/.env" | grep -qF -- "$primeira"; then
            ssh site "rm -f -- $(printf '%q' "\${DEPLOY_PATH%/}/.env")"
            echo '::error::O .env estava aberto no navegador e foi tirado do servidor. Confira o .htaccess do projeto e troque as senhas.'
            exit 1
          fi
          codigo=$(curl -sSL -o /dev/null -w '%{http_code}' --max-time 30 "$SITE/" || true)
          echo "$SITE respondeu $codigo"
          case "$codigo" in
            2*) ;;
            *) echo "::warning::Os arquivos foram enviados, mas $SITE respondeu $codigo." ;;
          esac
`;

/** Leva os acessos à pasta pública, como o servidor da IDE. O resto, como o .env e o vendor, fica fora do alcance do navegador. */
const htaccessDaPublica = (publica) => {
    const padrao = publica.replace(/\./g, '\\.');
    return `RewriteEngine On
RewriteRule ^\\.well-known/ - [L]
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteCond %{REQUEST_URI} !\\.[^/]*$
RewriteRule ^${padrao}/ ${publica}/index.php [L]
RewriteRule ^${padrao}/ - [L]
RewriteRule ^(.*)$ ${publica}/$1 [L]`;
};

/** Sem pasta pública, o site inteiro está à vista: fecha o que não é página. */
const HTACCESS_DA_RAIZ = `RewriteEngine On
RewriteRule ^\\.well-known/ - [L]
RewriteRule (^|/)\\. - [F]
RewriteRule ^(vendor|storage|logs)/ - [F]
RewriteRule ^(composer\\.(json|lock)|(phptypes|tphp)\\.json)$ - [F]`;

const recuar = (texto, espacos) => texto.replace(/^/gm, ' '.repeat(espacos));

module.exports = { ARQUIVO, gravarActions, escreverActions };
