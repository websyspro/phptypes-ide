'use strict';

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { CONECTORES } = require('./conectores');

const SEGURANCAS = ['nenhuma', 'tls', 'sem-conferir'];
const PAGINA = 200;
const NA_TELA = 1000; // linhas de cada resultado
const GUARDAR_LINHAS = 100_000; // as que os conectores guardam de um resultado
const GUARDADOS = 10; // abas que ainda podem exportar
const FALHAS = [
    [/ENOTFOUND|EAI_AGAIN/, 'Não achei este servidor. Confira o endereço.'],
    [/ETIMEDOUT|ETIMEOUT|timeout expired|connection timeout/i, 'O servidor não respondeu a tempo. Confira o endereço, a porta e o firewall.'],
    [/ER_ACCESS_DENIED_ERROR|28P01|28000|ELOGIN/, 'O banco recusou a entrada. Confira o usuário, a senha e o banco.'],
    [/ER_BAD_DB_ERROR|3D000/, 'Este banco de dados não existe no servidor.'],
    [/RSA public key/, 'Este servidor precisa de criptografia para receber a senha. Escolha "Com criptografia" na conexão.'],
    [/HANDSHAKE_NO_SSL_SUPPORT|does not support SSL|did not negotiate encryption/i, 'O servidor não aceita criptografia. Se ele for deste computador, escolha "Sem criptografia".'],
    [/self.signed|CERT_|certificate|altname/i, 'O certificado do servidor não é confiável. Se o servidor for seu, escolha "Sem conferir o certificado".'],
    [/ECONNREFUSED|Could not connect/, 'Nada respondeu neste servidor e nesta porta. Confira se o banco está ligado.'], // depois dos motivos mais certos
    [/not a database/, 'Este arquivo não é um banco SQLite.'],
];

/** As pastas e conexões da pessoa, iguais em todos os projetos, e as conversas com os bancos. */
class Bancos {
    /**
     * @param {() => string} caminho
     * @param {{ encryptString: (texto: string) => Buffer, decryptString: (dados: Buffer) => string, isEncryptionAvailable: () => boolean }} cofre o safeStorage
     */
    constructor(caminho, cofre) {
        Object.assign(this, { caminho, cofre });
        this.abertas = new Map(); // chave => promessa da conversa com o banco
        this.rodando = new Set(); // chaves com um comando em andamento
        this.gravando = new Set();
        this.canceladas = new Set();
        this.filas = new Map(); // chave => o último pedido dela
        this.ultimos = new Map(); // aba da tela => os resultados inteiros do que ela executou
    }

    /** @returns {object[]} pastas { id, tipo, nome, dentro } e conexões, que têm mais os dados do servidor */
    get itens() {
        if (!fs.existsSync(this.caminho())) {
            return [];
        }
        try {
            return JSON.parse(this.cofre.decryptString(Buffer.from(fs.readFileSync(this.caminho(), 'utf8'), 'base64')));
        } catch {
            throw new Error('Não consegui abrir as conexões guardadas. Elas só abrem no usuário do Windows que as salvou.');
        }
    }

    set itens(itens) {
        if (!this.cofre.isEncryptionAvailable()) {
            throw new Error('O Windows não deixou cifrar as conexões. Nada foi salvo.');
        }
        fs.writeFileSync(`${this.caminho()}.novo`, this.cofre.encryptString(JSON.stringify(itens)).toString('base64'));
        fs.renameSync(`${this.caminho()}.novo`, this.caminho());
    }

    /** O que a tela mostra. As senhas não vão para ela. */
    ler() {
        return this.itens.map(({ senha, rascunhos, salvos, ...item }) => ({ ...item, temSenha: Boolean(senha) }));
    }

    conexao(id) {
        const achada = this.itens.find((i) => i.id === id && i.tipo === 'conexao');
        if (!achada) {
            throw new Error('Esta conexão não existe mais.');
        }
        return achada;
    }

    // ---------- Pastas e conexões ----------

    /** @returns {string} o id */
    guardarPasta({ id, nome, dentro }) {
        const { itens } = this;
        const antiga = itens.find((i) => i.id === id && i.tipo === 'pasta');
        const pasta = { ...(antiga ?? { id: randomUUID(), tipo: 'pasta', dentro: pastaExistente(itens, dentro) }), nome: textoCurto(nome, 'Dê um nome para a pasta.') };
        this.itens = antiga ? itens.map((i) => (i === antiga ? pasta : i)) : [...itens, pasta];
        return pasta.id;
    }

    /** @returns {string} o id */
    guardarConexao(pedido) {
        const { itens } = this;
        const antiga = itens.find((i) => i.id === pedido.id && i.tipo === 'conexao');
        const conexao = {
            id: antiga?.id ?? randomUUID(), tipo: 'conexao', nome: textoCurto(pedido.nome, 'Dê um nome para a conexão.'), dentro: pastaExistente(itens, pedido.dentro),
            ...conferir(pedido, antiga), rascunhos: antiga?.rascunhos ?? {}, salvos: antiga?.salvos ?? [],
        };
        this.itens = antiga ? itens.map((i) => (i === antiga ? conexao : i)) : [...itens, conexao];
        this.desconectar(conexao.id);
        return conexao.id;
    }

    mover(id, dentro) {
        const { itens } = this;
        for (let p = dentro; p; p = itens.find((i) => i.id === p)?.dentro) {
            if (p === id) {
                throw new Error('Uma pasta não pode ir para dentro dela mesma.');
            }
        }
        this.itens = itens.map((i) => (i.id === id ? { ...i, dentro: pastaExistente(itens, dentro) } : i));
    }

    /** O que estava dentro da pasta sobe para onde ela estava. */
    excluir(id) {
        const { itens } = this;
        const { dentro } = itens.find((i) => i.id === id) ?? {};
        this.itens = itens.filter((i) => i.id !== id).map((i) => (i.dentro === id ? { ...i, dentro } : i));
        this.desconectar(id);
    }

    lerSql(id, base) {
        return this.conexao(id).rascunhos[base ?? ''] ?? '';
    }

    guardarSql(id, base, texto) {
        this.itens = this.itens.map((i) => (i.id === id && i.tipo === 'conexao' ? { ...i, rascunhos: { ...i.rascunhos, [base ?? '']: String(texto) } } : i));
    }

    // ---------- SQLs salvos ----------

    /** Os de uma tabela. Os que não têm tabela aparecem em todas, para não sumirem. */
    lerSalvos(id, base, tabela) {
        return (this.conexao(id).salvos ?? []).filter((s) => s.base === (base ?? '') && (s.tabela ?? tabela) === tabela).sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR', { numeric: true }));
    }

    /** Sem salvo.id, é um novo. @returns {object} como ficou guardado */
    guardarSalvo(id, base, { id: qual, tabela, titulo, sql }) {
        const salvos = this.conexao(id).salvos ?? [];
        const antigo = salvos.find((s) => s.id === qual);
        if (qual && !antigo) {
            throw new Error('Este SQL salvo não existe mais.');
        }
        const salvo = {
            id: antigo?.id ?? randomUUID(), base: base ?? '', tabela: antigo ? antigo.tabela : tabela, titulo: textoCurto(titulo, 'Dê um título para o SQL.'),
            sql: String(sql ?? ''),
        };
        if (salvo.sql.trim() === '') {
            throw new Error('Não há SQL para salvar.');
        }
        this.guardarSalvos(id, antigo ? salvos.map((s) => (s === antigo ? salvo : s)) : [...salvos, salvo]);
        return salvo;
    }

    excluirSalvo(id, qual) {
        this.guardarSalvos(id, (this.conexao(id).salvos ?? []).filter((s) => s.id !== qual));
    }

    guardarSalvos(id, salvos) {
        this.itens = this.itens.map((i) => (i.id === id && i.tipo === 'conexao' ? { ...i, salvos } : i));
    }

    // ---------- Conversa com os bancos ----------

    async testar(pedido) {
        const antiga = pedido.id ? this.conexao(pedido.id) : undefined;
        const dados = conferir(pedido, antiga);
        const conversa = await CONECTORES[dados.banco].abrir(dados, dados.base, () => {}).catch(explicar);
        conversa.fechar();
    }

    /** @returns {Promise<?string[]>} null quando o banco é um arquivo só */
    async bases(id) {
        const { banco, base } = this.conexao(id);
        if (!CONECTORES[banco].bases) {
            return null;
        }
        const [{ linhas }] = await this.rodarEm(id, base, 'arvore', CONECTORES[banco].bases);
        return linhas.map(([nome]) => nome).filter((nome) => base === '' || nome === base);
    }

    async tabelas(id, base) {
        const [{ linhas }] = await this.rodarEm(id, base, 'arvore', this.conector(id).tabelas(base));
        return linhas.map(([esquema, nome, tipo]) => ({ esquema, nome, tipo }));
    }

    async colunas(id, base, { esquema, nome }) {
        const [{ linhas }] = await this.rodarEm(id, base, 'arvore', this.conector(id).colunas({ base, esquema, nome }));
        return linhas.map(([coluna, tipo, nulo, chave]) => ({ nome: coluna, tipo, nulo: ehSim(nulo), chave: ehSim(chave) }));
    }

    /** @returns {Promise<{ nome: string, colunas: string[], unico: boolean, chave: boolean }[]>} */
    async indices(id, base, tabela) {
        const linhas = await this.lerDaTabela(id, base, tabela, 'indices');
        return porNome(linhas, ([, , unico, chave]) => ({ unico: ehSim(unico), chave: ehSim(chave) }));
    }

    /** @returns {Promise<{ nome: string, colunas: string[], alvo: string, colunasDoAlvo: string[] }[]>} */
    async estrangeiras(id, base, tabela) {
        const linhas = await this.lerDaTabela(id, base, tabela, 'estrangeiras');
        const chaves = porNome(linhas, ([, , alvo], grupo) => ({ alvo, colunasDoAlvo: grupo.map((l) => l[3]) }));
        if (this.conexao(id).banco !== 'sqlite' || chaves.length === 0) {
            return chaves;
        }
        return Promise.all(chaves.map(async (c) => ({ ...c, nome: await this.nomeNoSqlite(id, base, tabela.nome, c, c.alvo) })));
    }

    /** O SQLite só devolve um número: o nome está no CREATE TABLE, quando a chave tem um. */
    async nomeNoSqlite(id, base, tabela, { colunas, colunasDoAlvo }, alvo) {
        const [{ linhas }] = await this.rodarEm(id, base, 'arvore', CONECTORES.sqlite.declaracao({ nome: tabela }));
        return nomesDasEstrangeiras(linhas[0]?.[0]).get(colunas.join(',').toLowerCase()) ?? ['FK', tabela, ...colunas, alvo, ...colunasDoAlvo].join('_');
    }

    /**
     * As chaves estrangeiras de outras tabelas que apontam para esta. O nome de uma se repete entre tabelas: agrupa pelas duas coisas.
     * @returns {Promise<{ nome: string, tabela: string, colunas: string[], colunasDoAlvo: string[] }[]>}
     */
    async referencias(id, base, tabela) {
        const linhas = await this.lerDaTabela(id, base, tabela, 'referencias');
        const chaves = porNome(linhas.map(([nome, coluna, de, alvo]) => [JSON.stringify([de, nome]), coluna, de, alvo]), ([, , de], grupo) => ({ tabela: de, colunasDoAlvo: grupo.map((l) => l[3]) }))
            .map(({ nome, ...resto }) => ({ nome: String(JSON.parse(nome)[1]), ...resto }));
        if (this.conexao(id).banco !== 'sqlite') {
            return chaves;
        }
        return Promise.all(chaves.map(async (c) => ({ ...c, nome: await this.nomeNoSqlite(id, base, c.tabela, c, tabela.nome) })));
    }

    /** @returns {Promise<{ nome: string, quando: string }[]>} */
    async gatilhos(id, base, tabela) {
        return (await this.lerDaTabela(id, base, tabela, 'gatilhos')).map(([nome, quando]) => ({ nome, quando }));
    }

    async lerDaTabela(id, base, { esquema, nome }, consulta) {
        const [{ linhas }] = await this.rodarEm(id, base, 'arvore', this.conector(id)[consulta]({ base, esquema, nome }));
        return linhas;
    }

    /**
     * Um comando pronto para a pessoa completar. Os valores ficam como :nome, que nenhum banco executa sem querer.
     * @param {'select'|'insert'|'update'|'delete'|'merge'|'create'} qual
     */
    async script(id, base, { esquema, nome, tipo }, qual) {
        const c = this.conector(id);
        const alvo = { base, esquema, nome, tipo: tipo === 'visao' ? 'visao' : 'tabela' };
        if (qual === 'create') {
            const ler = async (sql) => (await this.rodarEm(id, base, 'arvore', sql))[0].linhas;
            return `${umCampoPorLinha((await c.criacao(alvo, ler)).trim().replace(/;$/, ''))};`;
        }
        const colunas = await this.colunas(id, base, alvo);
        const chaves = colunas.filter((coluna) => coluna.chave);
        const valor = (coluna) => `:${coluna.nome.replace(/[^\p{L}\p{N}_]/gu, '_')}`;
        const igual = (coluna) => `${c.nome(coluna.nome)} = ${valor(coluna)}`;
        const tabela = c.tabela(alvo);
        const lista = (itens) => `\n    ${itens.join(',\n    ')}`; // um por linha, recuado
        const nomes = colunas.map((coluna) => c.nome(coluna.nome));
        const incluir = `INSERT INTO ${tabela} (${lista(nomes)}\n) VALUES (${lista(colunas.map(valor))}\n)`;
        const onde = `WHERE ${(chaves.length > 0 ? chaves : colunas).map(igual).join('\n  AND ')};`;
        const mudaveis = colunas.filter((coluna) => !coluna.chave);
        // cada banco junta "inclui ou atualiza" do seu jeito
        const merge = () => {
            if (chaves.length === 0) {
                throw new Error('Para o MERGE a tabela precisa de chave primária.');
            }
            const banco = this.conexao(id).banco;
            const mudar = (escrever) => lista(mudaveis.map((coluna) => escrever(c.nome(coluna.nome))));
            const chave = chaves.map((coluna) => c.nome(coluna.nome)).join(', ');
            if (banco === 'mysql') {
                return `${incluir}\nON DUPLICATE KEY UPDATE${mudaveis.length > 0 ? mudar((n) => `${n} = VALUES(${n})`) : lista([`${chave} = ${chave}`])};`;
            }
            if (banco === 'sqlite') {
                return `${incluir}\nON CONFLICT (${chave}) DO ${mudaveis.length > 0 ? `UPDATE SET${mudar((n) => `${n} = excluded.${n}`)}` : 'NOTHING'};`;
            }
            return [`MERGE INTO ${tabela} AS destino`,
                `USING (\n    SELECT${colunas.map((coluna) => `\n        ${valor(coluna)} AS ${c.nome(coluna.nome)}`).join(',')}\n) AS origem`,
                `ON ${chaves.map((coluna) => `destino.${c.nome(coluna.nome)} = origem.${c.nome(coluna.nome)}`).join(' AND ')}`,
                ...(mudaveis.length > 0 ? [`WHEN MATCHED THEN UPDATE SET${mudar((n) => `${n} = origem.${n}`)}`] : []),
                `WHEN NOT MATCHED THEN INSERT (${lista(nomes)}\n) VALUES (${lista(nomes.map((n) => `origem.${n}`))}\n);`].join('\n');
        };
        return {
            merge,
            select: () => (c.ordem ? `SELECT TOP 100${lista(nomes)}\nFROM ${tabela};` : `SELECT${lista(nomes)}\nFROM ${tabela}\nLIMIT 100;`),
            insert: () => `${incluir};`,
            update: () => `UPDATE ${tabela}\nSET${lista((mudaveis.length > 0 ? mudaveis : colunas).map(igual))}\n${onde}`,
            delete: () => `DELETE FROM ${tabela}\n${onde}`,
        }[qual]();
    }

    /** @param {'funcao'|'procedimento'} tipo @returns {Promise<{ esquema: string, nome: string, tipo: string, numero: string, detalhe: string }[]>} */
    async rotinas(id, base, tipo) {
        const [{ linhas }] = await this.rodarEm(id, base, 'arvore', this.conector(id).rotinas(base, tipo));
        return linhas.map(([esquema, nome, numero, detalhe]) => ({ esquema, nome, tipo, numero, detalhe }));
    }

    /** @returns {Promise<{ nome: string, tipo: string, modo: string }[]>} modo: IN, OUT, INOUT, COLUNA ou RETORNO */
    async parametros(id, base, rotina) {
        const [{ linhas }] = await this.rodarEm(id, base, 'arvore', this.conector(id).parametros(rotinaDe(base, rotina)));
        return linhas.map(([nome, tipo, modo]) => ({ nome, tipo, modo }));
    }

    /** @param {'codigo'|'chamada'} qual */
    async scriptDaRotina(id, base, pedido, qual) {
        const c = this.conector(id);
        const rotina = rotinaDe(base, pedido);
        if (qual === 'chamada') {
            return c.chamada(rotina, (await this.parametros(id, base, rotina)).filter(({ modo }) => modo !== 'RETORNO'));
        }
        const texto = await c.codigo(rotina, async (sql) => (await this.rodarEm(id, base, 'arvore', sql))[0].linhas);
        if (!texto) {
            throw new Error('O banco não deixa este usuário ver o código.');
        }
        return texto.trim();
    }

    /** Uma página da tabela, na ordem da chave. */
    async linhas(id, base, { esquema, nome }, pagina, quantas = PAGINA, por = null, filtro = '') {
        const c = this.conector(id);
        const colunas = await this.colunas(id, base, { esquema, nome });
        if (por && !colunas.some((coluna) => coluna.nome === por.coluna)) {
            throw new Error('A tabela mudou desde que foi lida. Atualize e tente de novo.');
        }
        // a coluna escolhida vem primeiro; a chave desempata, para as páginas não se repetirem
        const chaves = colunas.filter((coluna) => coluna.chave && coluna.nome !== por?.coluna).map((coluna) => c.nome(coluna.nome));
        const ordem = [...(por ? [`${c.nome(por.coluna)}${por.desc ? ' DESC' : ''}`] : []), ...chaves].join(', ') || c.ordem;
        const pular = Math.max(0, Math.trunc(Number(pagina))) * quantas;
        const [resultado] = await this.rodarEm(id, base, 'dados', `SELECT * FROM ${c.tabela({ base, esquema, nome })} ${condicaoDe(filtro)}${ordem ? `ORDER BY ${ordem} ` : ''}${c.pagina(quantas + 1, pular)}`);
        return { colunas: resultado.colunas, linhas: resultado.linhas.slice(0, quantas), pular, temMais: resultado.linhas.length > quantas };
    }

    /**
     * O que se pode escolher numa chave estrangeira: o código da tabela apontada e uma descrição dele.
     * @returns {Promise<{ opcoes: [string, ?string][], temMais: boolean }>}
     */
    async opcoes(id, base, { esquema, nome }, chave, busca = '') {
        const c = this.conector(id);
        const colunas = await this.colunas(id, base, { esquema, nome });
        if (!colunas.some((coluna) => coluna.nome === chave)) {
            throw new Error('A tabela apontada mudou. Atualize e tente de novo.');
        }
        const descricao = colunaDescritiva(colunas.filter((coluna) => coluna.nome !== chave));
        const campos = [chave, ...(descricao ? [descricao] : [])].map((campo) => c.nome(campo));
        const procurado = String(busca).trim();
        const igual = c.texto(`%${procurado.toLowerCase()}%`);
        const onde = procurado ? `WHERE ${campos.map((campo) => `LOWER(${c.comoTexto(campo)}) LIKE ${igual}`).join(' OR ')} ` : '';
        const ordem = [...campos].reverse().join(', '); // pela descrição, e o código desempata
        const [{ linhas }] = await this.rodarEm(id, base, 'arvore', `SELECT ${campos.join(', ')} FROM ${c.tabela({ base, esquema, nome })} ${onde}ORDER BY ${ordem} ${c.pagina(OPCOES + 1, 0)}`);
        return { opcoes: linhas.slice(0, OPCOES).map(([valor, texto = null]) => [String(valor), texto === null ? null : String(texto)]), temMais: linhas.length > OPCOES };
    }

    /** A tabela toda para exportar, até onde vai um resultado guardado, e não só a página da tela. */
    tudoDaTabela(id, base, tabela, por = null, filtro = '') {
        return this.linhas(id, base, tabela, 0, GUARDAR_LINHAS, por, filtro);
    }

    /** Os comandos do que mudou no Grid: cada linha é achada pela chave primária. */
    async comandosDaEdicao(id, base, { esquema, nome, tipo }, mudancas) {
        const c = this.conector(id);
        const alvo = { base, esquema, nome };
        const colunas = await this.colunas(id, base, alvo);
        const existem = new Set(colunas.map((coluna) => coluna.nome));
        const chaves = colunas.filter((coluna) => coluna.chave).map((coluna) => coluna.nome);
        if (tipo === 'visao' || chaves.length === 0) {
            throw new Error('Só dá para editar uma tabela com chave primária.');
        }
        const literal = (valor) => (valor === null ? 'NULL' : c.texto(String(valor)));
        const tabela = c.tabela(alvo);
        const onde = (chave) => {
            if (!chaves.every((n) => typeof chave?.[n] === 'string')) {
                throw new Error('A tabela mudou desde que foi lida. Atualize e tente de novo.');
            }
            return chaves.map((n) => `${c.nome(n)} = ${literal(chave[n])}`).join(' AND ');
        };
        const comando = ({ tipo, chave, valores = {} }) => {
            if (tipo === 'excluir') {
                return `DELETE FROM ${tabela} WHERE ${onde(chave)}`;
            }
            const mudadas = Object.keys(valores);
            if (!mudadas.every((n) => existem.has(n)) || (tipo === 'mudar' && mudadas.length === 0)) {
                throw new Error('A tabela mudou desde que foi lida. Atualize e tente de novo.');
            }
            if (tipo === 'mudar') {
                return `UPDATE ${tabela} SET ${mudadas.map((n) => `${c.nome(n)} = ${literal(valores[n])}`).join(', ')} WHERE ${onde(chave)}`;
            }
            if (mudadas.length === 0) { // tudo com o valor padrão do banco
                return `INSERT INTO ${tabela} ${this.conexao(id).banco === 'mysql' ? '() VALUES ()' : 'DEFAULT VALUES'}`;
            }
            return `INSERT INTO ${tabela} (${mudadas.map(c.nome).join(', ')}) VALUES (${mudadas.map((n) => literal(valores[n])).join(', ')})`;
        };
        // excluir vem antes: uma linha nova pode reaproveitar o que a excluída ocupava
        return ['excluir', 'mudar', 'incluir'].flatMap((tipo) => mudancas.filter((m) => m.tipo === tipo).map(comando));
    }

    /** @returns {Promise<string>} quantas linhas a tabela tem */
    async contar(id, base, { esquema, nome }, filtro = '') {
        const [{ linhas }] = await this.rodarEm(id, base, 'dados', `SELECT COUNT(*) FROM ${this.conector(id).tabela({ base, esquema, nome })} ${condicaoDe(filtro)}`);
        return String(linhas[0][0]);
    }

    /** O filtro que acha a linha apontada por uma chave estrangeira, escrito como este banco pede. */
    filtroDaChave(id, pares) {
        const c = this.conector(id);
        return pares.map(([coluna, valor, numero]) => `${c.nome(coluna)} = ${numero && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(valor) ? valor : c.texto(String(valor))}`).join(' AND ');
    }

    /** O SELECT do que o Grid está mostrando, para continuar no editor. */
    sqlDaTabela(id, base, { esquema, nome }, por = null, filtro = '') {
        const c = this.conector(id);
        const condicao = String(filtro ?? '').trim();
        return [`SELECT * FROM ${c.tabela({ base, esquema, nome })}`, ...(condicao ? [`WHERE ${condicao}`] : []),
            ...(por ? [`ORDER BY ${c.nome(por.coluna)}${por.desc ? ' DESC' : ''}`] : [])].join('\n');
    }

    /** Tudo ou nada: se um comando falha, ou não acha exatamente uma linha, nenhum fica. @returns {Promise<number>} linhas gravadas */
    async salvarEdicao(id, base, tabela, mudancas) {
        const comandos = await this.comandosDaEdicao(id, base, tabela, mudancas);
        const chave = chaveDe(id, base, 'gravar');
        if (this.gravando.has(chave)) {
            throw new Error('A gravação anterior ainda não terminou.');
        }
        this.gravando.add(chave);
        const rodar = (sql) => this.rodarEm(id, base, 'gravar', sql);
        const sqlServer = this.conexao(id).banco === 'sqlserver';
        try {
            await rodar(sqlServer ? 'BEGIN TRANSACTION' : 'BEGIN');
            try {
                for (const comando of comandos) {
                    // no SQL Server um gatilho soma contagens: o @@ROWCOUNT é só a do UPDATE
                    const resultados = await rodar(sqlServer ? `${comando};\nSELECT @@ROWCOUNT` : comando); // INSERT, UPDATE ou DELETE: sempre uma linha
                    const achadas = sqlServer ? Number(resultados.at(-1).linhas[0][0]) : resultados[0].afetadas;
                    if (achadas !== 1) {
                        throw new Error('Nada foi gravado: uma das linhas mudou ou não existe mais. Atualize a tabela.');
                    }
                }
                await rodar('COMMIT');
            } catch (e) {
                await rodar('ROLLBACK').catch(() => {});
                throw e;
            }
            return comandos.length;
        } finally {
            this.gravando.delete(chave);
        }
    }

    /** @returns {Promise<{ cancelado: true }|{ resultados: object[], tempo: number }>} */
    async rodarSql(id, base, sql, aba = '', quantas = NA_TELA) {
        const chave = chaveDe(id, base, 'sql');
        const inicio = performance.now();
        try {
            const resultados = await this.rodarEm(id, base, 'sql', sql);
            this.ultimos.delete(aba);
            this.ultimos.set(aba, resultados);
            this.ultimos.size > GUARDADOS && this.ultimos.delete(this.ultimos.keys().next().value);
            return { resultados: resultados.map((r) => (r.linhas ? { ...r, linhas: r.linhas.slice(0, porVez(quantas)), temMais: r.linhas.length > porVez(quantas) } : r)), tempo: Math.round(performance.now() - inicio) };
        } catch (e) {
            if (this.canceladas.has(chave)) {
                return { cancelado: true };
            }
            throw e;
        } finally {
            this.canceladas.delete(chave);
        }
    }

    /** O pedaço seguinte de um resultado guardado, para o Grid que chegou ao fim. */
    maisDoResultado(aba, qual, de, quantas = NA_TELA) {
        const { linhas } = this.resultado(aba, qual);
        const inicio = Math.max(0, Math.trunc(Number(de)) || 0);
        const fim = inicio + porVez(quantas);
        return { linhas: linhas.slice(inicio, fim), temMais: linhas.length > fim };
    }

    /** Ordena o resultado guardado, inteiro, e devolve o começo dele. NULL vem primeiro; número se compara como número. */
    ordenarResultado(aba, qual, coluna, desc, quantas = NA_TELA) {
        const resultado = this.resultado(aba, qual);
        const c = Math.max(0, Math.trunc(Number(coluna)) || 0);
        const numeros = resultado.linhas.every((l) => l[c] === null || (l[c].trim() !== '' && Number.isFinite(Number(l[c]))));
        const { compare } = new Intl.Collator('pt-BR', { numeric: true });
        const comparar = (a, b) => (a === null || b === null ? (b === null) - (a === null) : numeros ? a - b : compare(a, b));
        resultado.linhas = [...resultado.linhas].sort((a, b) => (desc ? -1 : 1) * comparar(a[c], b[c]));
        return this.maisDoResultado(aba, qual, 0, quantas);
    }

    /** O resultado inteiro, como veio do banco. */
    resultado(aba, qual) {
        const resultado = this.ultimos.get(aba)?.[qual];
        if (!resultado?.colunas) {
            throw new Error('Esse resultado não está mais guardado. Execute de novo.');
        }
        return resultado;
    }

    async cancelarSql(id, base) {
        const chave = chaveDe(id, base, 'sql');
        if (this.rodando.has(chave)) {
            this.canceladas.add(chave);
            await (await this.abertas.get(chave))?.cancelar();
        }
    }

    conector(id) {
        return CONECTORES[this.conexao(id).banco];
    }

    /** Cada uso tem a sua conversa: uma consulta demorada, ou um USE, não atrapalha a árvore. */
    async rodarEm(id, base, uso, sql) {
        const chave = chaveDe(id, base, uso);
        if (uso === 'sql' && this.rodando.has(chave)) {
            throw new Error('O comando anterior ainda não terminou.');
        }
        this.rodando.add(chave);
        try {
            return await this.naFila(chave, async () => (await this.abrir(id, base, chave)).rodar(sql));
        } catch (e) {
            return explicar(e);
        } finally {
            this.rodando.delete(chave);
        }
    }

    /** Uma conversa atende um pedido por vez. */
    naFila(chave, fazer) {
        const pedido = (this.filas.get(chave) ?? Promise.resolve()).then(fazer);
        const fim = pedido.catch(() => {}).then(() => this.filas.get(chave) === fim && this.filas.delete(chave));
        this.filas.set(chave, fim);
        return pedido;
    }

    abrir(id, base, chave) {
        if (!this.abertas.has(chave)) {
            const conexao = this.conexao(id);
            const esquecer = () => this.abertas.get(chave) === conversa && this.abertas.delete(chave);
            const conversa = CONECTORES[conexao.banco].abrir(conexao, base, esquecer);
            this.abertas.set(chave, conversa);
            conversa.catch(esquecer);
        }
        return this.abertas.get(chave);
    }

    desconectar(id) {
        for (const [chave, conversa] of this.abertas) {
            if (JSON.parse(chave)[0] === id) {
                this.abertas.delete(chave);
                conversa.then((c) => c.fechar(), () => {});
            }
        }
    }

    /** Ao sair da IDE. */
    fechar() {
        this.abertas.forEach((conversa) => conversa.then((c) => c.fechar(), () => {}));
        this.abertas.clear();
    }
}

function rotinaDe(base, { esquema, nome, tipo, numero }) {
    if (!['funcao', 'procedimento'].includes(tipo) || !/^\d*$/.test(numero)) {
        throw new Error('Function ou procedure desconhecida.');
    }
    return { base, esquema, nome, tipo, numero };
}

const OPCOES = 50;
/** O tamanho da página que a tela pediu, sem passar do que ela aguenta. */
const porVez = (quantas) => Math.min(Math.max(Math.trunc(Number(quantas)) || NA_TELA, 1), NA_TELA);

/** A coluna que diz o que é cada linha: a de nome conhecido ou, na falta, a primeira de texto. */
function colunaDescritiva(colunas) {
    const conhecidas = ['name', 'nome', 'title', 'titulo', 'título', 'description', 'descricao', 'descrição'];
    const achada = conhecidas.map((n) => colunas.find((coluna) => coluna.nome.toLowerCase() === n)).find(Boolean);
    return (achada ?? colunas.find((coluna) => /char|text|clob/i.test(coluna.tipo)))?.nome;
}

/** Um CREATE TABLE escrito numa linha só (o SQLite guarda como foi digitado) sai com um campo por linha. */
function umCampoPorLinha(criacao) {
    const abre = /^(?:--[^\n]*\n)*\s*CREATE\s+TABLE\b[^(]*\(/i.exec(criacao)?.[0].length;
    if (!abre) {
        return criacao;
    }
    const partes = [];
    let [nivel, inicio] = [0, abre];
    // textos entre aspas passam inteiros: vírgula e parêntese dentro deles não contam
    for (const m of criacao.slice(abre).matchAll(/'(?:[^']|'')*'|"[^"]*"|`[^`]*`|\[[^\]]*\]|[(),]/g)) {
        const onde = abre + m.index;
        if (m[0] === '(') {
            nivel++;
        } else if (m[0] === ')' && nivel > 0) {
            nivel--;
        } else if (m[0] === ',' && nivel === 0) {
            partes.push(criacao.slice(inicio, onde));
            inicio = onde + 1;
        } else if (m[0] === ')') {
            partes.push(criacao.slice(inicio, onde));
            return partes.join('').includes('\n') ? criacao // já veio arrumado
                : `${criacao.slice(0, abre)}\n    ${partes.map((p) => p.trim()).join(',\n    ')}\n${criacao.slice(onde)}`;
        }
    }
    return criacao;
}

/** O filtro rápido é uma condição só: um ";" fora de texto abriria um segundo comando. */
function condicaoDe(filtro) {
    const condicao = String(filtro ?? '').trim();
    if (condicao.replace(/'(?:[^'\\]|''|\\.)*'|"[^"]*"|`[^`]*`|--[^\n]*|\/\*[^]*?\*\//g, ' ').includes(';')) {
        throw new Error('O filtro é uma condição só, sem ";".');
    }
    return condicao ? `WHERE (${condicao}\n) ` : '';
}

const chaveDe = (id, base, uso) => JSON.stringify([id, base ?? '', uso]);
/** Uma linha por coluna => um item por índice ou chave. */
const porNome = (linhas, resto) => [...Map.groupBy(linhas, ([nome]) => nome)].map(([nome, grupo]) => ({ nome, colunas: grupo.map((l) => l[1] ?? '(expressão)'), ...resto(grupo[0], grupo) }));
/** @returns {Map<string, string>} colunas, em minúsculas → nome dado em CONSTRAINT nome FOREIGN KEY (colunas) */
const nomesDasEstrangeiras = (criacao) => new Map([...String(criacao).matchAll(/\bCONSTRAINT\s+["`[]?([^"`[\]\s]+)["`\]]?\s+FOREIGN\s+KEY\s*\(([^)]*)\)/gi)]
    .map(([, nome, colunas]) => [colunas.replace(/["`[\]\s]/g, '').toLowerCase(), nome]));
const ehSim = (valor) => ['1', 't', 'true'].includes(valor);
const pastaExistente = (itens, id) => (itens.some((i) => i.id === id && i.tipo === 'pasta') ? id : null);

function textoCurto(texto, recusa) {
    const limpo = String(texto ?? '').trim().slice(0, 120);
    if (limpo === '') {
        throw new Error(recusa);
    }
    return limpo;
}

/** Os dados do servidor. Sem senha nova, vale a guardada, mas só para o mesmo servidor e usuário. */
function conferir({ banco, servidor, porta, usuario, senha, base, seguranca, arquivo }, antiga) {
    if (!Object.hasOwn(CONECTORES, banco)) {
        throw new Error('Banco desconhecido.');
    }
    if (banco === 'sqlite') {
        const caminho = String(arquivo ?? '').trim();
        if (!path.isAbsolute(caminho) || !fs.existsSync(caminho)) {
            throw new Error('Escolha o arquivo do banco SQLite.');
        }
        return { banco, arquivo: caminho, base: '' };
    }
    const dados = { banco, servidor: String(servidor ?? '').trim(), porta: Number(porta), usuario: String(usuario ?? '').trim(), base: String(base ?? '').trim(), seguranca };
    if (dados.servidor === '' || /[\s/]/.test(dados.servidor)) {
        throw new Error('Escreva só o endereço do servidor, como localhost ou banco.exemplo.com.');
    }
    if (!Number.isInteger(dados.porta) || dados.porta < 1 || dados.porta > 65535 || !SEGURANCAS.includes(seguranca)) {
        throw new Error('A porta precisa ser um número de 1 a 65535.');
    }
    const mesmo = antiga && ['banco', 'servidor', 'porta', 'usuario'].every((c) => antiga[c] === dados[c]);
    if (!senha && antiga?.senha && !mesmo) {
        throw new Error('O servidor ou o usuário mudou. Escreva a senha de novo.');
    }
    return { ...dados, senha: senha ? String(senha) : (antiga?.senha ?? '') };
}

/** Os erros de SQL ficam como o banco escreveu. @returns {never} */
function explicar(e) {
    const texto = [e.code, e.cause?.code, e.message, ...(e.errors ?? []).map((x) => x.code ?? x.message)].filter(Boolean).join(' ');
    throw new Error(FALHAS.find(([padrao]) => padrao.test(texto))?.[1] ?? e.message);
}

/** @returns {?string} o que o comando apaga ou muda sem volta, para perguntar antes */
function perigoDe(sql) {
    const limpo = sql.replace(/--[^\n]*|\/\*[^]*?\*\/|'(?:[^'\\]|''|\\.)*'|"[^"]*"|`[^`]*`/g, ' ');
    const comandos = limpo.split(/;|^\s*GO\s*$/im).map((c) => c.trim());
    if (comandos.some((c) => /^(drop|truncate)\b/i.test(c))) {
        return 'O comando apaga uma tabela, um banco ou todas as linhas.';
    }
    return comandos.some((c) => /^(delete|update)\b/i.test(c) && !/\bwhere\b/i.test(c)) ? 'O comando não tem WHERE, e muda todas as linhas da tabela.' : null;
}

module.exports = { Bancos, perigoDe };
