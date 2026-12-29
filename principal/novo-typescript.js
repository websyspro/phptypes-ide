'use strict';

const fs = require('fs');
const path = require('path');
const { rodaTs } = require('./node');
const { camposDoComposer, camposDoServidor } = require('./projeto');
const { conferirLugar, montar, gravarJson, PASTA_MODELOS } = require('./novo');

const NOME = /^[a-z0-9][a-z0-9._-]*$/;
const TYPESCRIPT = { typescript: '^6.0.3' }; // o mesmo do editor da IDE
const DO_VITE = {
    scripts: { dev: 'vite', build: 'tsc && vite build', preview: 'vite preview' },
    opcoes: { module: 'esnext', moduleResolution: 'bundler', lib: ['es2023', 'dom', 'dom.iterable'], types: ['vite/client'], noEmit: true },
    include: ['src', 'vite.config.ts'],
    porta: 'vite.config.ts',
};
/** Cada um tem em modelos/ o código; aqui fica o que vai para o package.json e o tsconfig.json. */
const MODELOS = {
    site: { ...DO_VITE, devDependencies: { ...TYPESCRIPT, vite: '^8.4.0' }, abrir: 'src/main.ts' },
    react: {
        ...DO_VITE,
        opcoes: { ...DO_VITE.opcoes, jsx: 'react-jsx' },
        dependencies: { react: '^19.3.0', 'react-dom': '^19.3.0' },
        devDependencies: { '@types/react': '^19.3.0', '@types/react-dom': '^19.3.0', '@vitejs/plugin-react': '^6.4.0', ...TYPESCRIPT, vite: '^8.4.0' },
        abrir: 'src/App.tsx',
    },
    api: {
        scripts: { dev: 'node --watch src/index.ts', build: 'tsc', start: 'node dist/index.js' },
        // Os imports terminam em .ts, para o Node.js rodar sem compilar; o build troca por .js.
        opcoes: { module: 'nodenext', lib: ['es2023'], types: ['node'], rootDir: 'src', outDir: 'dist', rewriteRelativeImportExtensions: true, erasableSyntaxOnly: true },
        include: ['src'],
        porta: 'src/index.ts',
        devDependencies: { '@types/node': '^24.0.0', ...TYPESCRIPT },
        abrir: 'src/index.ts',
    },
};

/**
 * @param {{ onde: string, modelo: 'site'|'react'|'api', nome: string, descricao: string, autor: string, licenca: string, porta: number, repositorio: string }} pedido
 * @param {{ npm: import('./npm').Npm, node: { caminho: ?string, versao: ?string }, git: ?string, etapa: (texto: string) => void }} meios
 * @returns {Promise<?{ pasta: string, abrir: string }>} null se a pessoa cancelou
 */
async function criarProjetoTypescript(pedido, { npm, node, git, etapa }) {
    const { nome, descricao, autor, licenca, porta } = pedido;
    if (!Object.hasOwn(MODELOS, pedido.modelo)) {
        throw new Error('Escolha Site, React ou API.');
    }
    if (!NOME.test(nome)) {
        throw new Error('Use no nome letras minúsculas sem acento, números e hífen. Exemplo: minha-loja');
    }
    camposDoComposer({ autor });
    camposDoServidor({ porta });
    if (!node.versao || !rodaTs(node.versao)) {
        throw new Error(`Este projeto precisa do Node.js 22.18 ou mais novo${node.versao ? `, e o desta máquina é o ${node.versao}` : ''}. Instale pelo site nodejs.org e abra a IDE de novo.`);
    }
    const pasta = conferirLugar(pedido, nome, git);
    const m = MODELOS[pedido.modelo];
    const terminou = await montar(pasta, pedido, git, async () => {
        fs.cpSync(path.join(PASTA_MODELOS, `typescript-${pedido.modelo}`), pasta, { recursive: true, errorOnExist: true });
        gravarJson(path.join(pasta, 'package.json'), {
            name: nome, version: '0.1.0', private: true, ...(descricao && { description: descricao }), ...(autor && { author: autor }),
            license: licenca === 'proprietary' ? 'UNLICENSED' : licenca, type: 'module', scripts: m.scripts, dependencies: m.dependencies, devDependencies: m.devDependencies,
        });
        gravarJson(path.join(pasta, 'tsconfig.json'), {
            compilerOptions: { target: 'es2023', ...m.opcoes, strict: true, noUnusedLocals: true, noUnusedParameters: true, verbatimModuleSyntax: true, skipLibCheck: true },
            include: m.include,
        });
        const comPorta = path.join(pasta, m.porta);
        fs.writeFileSync(comPorta, fs.readFileSync(comPorta, 'utf8').replace(/\b8000\b/, String(porta)));
        fs.writeFileSync(path.join(pasta, '.gitignore'), 'node_modules/\ndist/\n.env\n.env.*\n!.env.example\n');
        etapa('Instalando os pacotes…');
        return npm.mudar(node.caminho, pasta, ['install']);
    });
    return terminou ? { pasta, abrir: path.join(pasta, m.abrir) } : null;
}

module.exports = { criarProjetoTypescript };
