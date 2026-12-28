<?php
// Posto pela PHPTypes no "php -S", que só executa os .php: aqui, um .html com PHP dentro também é executado.
// Vale para PHP antigo, e não deixa nada seu na página além desta variável.
$phptypesPagina = call_user_func(function () {
    $raiz = rtrim(str_replace('\\', '/', $_SERVER['DOCUMENT_ROOT']), '/');
    $caminho = rawurldecode((string) strtok($_SERVER['REQUEST_URI'], '?'));
    if (strpos($caminho, "\0") !== false || preg_match('~(^|[\\\\/])\.\.([\\\\/]|$)~', $caminho)) {
        return null;
    }
    $caminho = trim($caminho, '/');
    // Como o php -S: sem o arquivo, vale o index da pasta, ou o da pasta de cima.
    while (!is_file("$raiz/$caminho")) {
        $pasta = rtrim("$raiz/$caminho", '/');
        if (is_dir($pasta)) {
            if (is_file("$pasta/index.php")) {
                return null;
            }
            if (is_file("$pasta/index.html")) {
                $caminho = ltrim("$caminho/index.html", '/');
                break;
            }
        } elseif (strpos(basename($caminho), '.') !== false) {
            return null;
        }
        if ($caminho === '') {
            return null;
        }
        $caminho = trim(str_replace('\\', '/', dirname("/$caminho")), '/');
    }
    if (!preg_match('/\.html?$/i', $caminho) || !preg_match('/<\?(php\b|=)/i', (string) file_get_contents("$raiz/$caminho"))) {
        return null;
    }
    $_SERVER['SCRIPT_NAME'] = $_SERVER['PHP_SELF'] = "/$caminho";

    return $_SERVER['SCRIPT_FILENAME'] = str_replace('/', DIRECTORY_SEPARATOR, "$raiz/$caminho");
});
if ($phptypesPagina === null) {
    unset($phptypesPagina);

    return false; // o php -S cuida
}
chdir(dirname($phptypesPagina));
require $phptypesPagina;
