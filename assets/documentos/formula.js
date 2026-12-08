/**
 * Fórmulas dos indicadores no navegador: a MESMA regra de
 * modules/documentos/includes/formula.php (tokenização → shunting-yard →
 * avaliação, sem eval), para a prévia da tela de lançamento e o testador do
 * cadastro mostrarem o que o servidor vai gravar. Antes cada tela trocava os
 * nomes por Math.* e rodava o texto como JavaScript: "a ^ 2" virava XOR (7 em
 * vez de 25), "3,14" virava dois argumentos e round(-2,5) dava -2.
 * Mudou a regra lá, muda aqui (e vice-versa).
 *
 *   UnificarFormula.avaliar(expr, vars)  → número; lança Error com a mesma
 *                                          mensagem do formula_evaluate
 *   UnificarFormula.validar(expr, nomes) → null ou a mensagem do formula_validate
 *   UnificarFormula.lerNumero(texto)     → número ou null, como o servidor lê
 *                                          um valor digitado (_indicators_parse_decimal)
 *   UnificarFormula.ambiguo(texto)       → true se for recusado pelo ponto de milhar
 *   UnificarFormula.trimPhp(texto)       → o trim() do PHP (o testador tira do texto o mesmo que o servidor)
 *
 * round() segue o PHP 8.4 da produção (meio para longe do zero, sem o
 * pré-arredondamento do 8.3). Potências podem diferir do servidor no último
 * dígito binário (bibliotecas de matemática diferentes), invisível com as
 * casas decimais da tela.
 */
(function (global) {
    'use strict';

    var FUNCOES    = { abs: 1, min: 2, max: 2, round: 1, sqrt: 1 };
    var NAO_FINITO = 'Resultado inválido: a conta não dá um número finito.';
    var DICA_NOME  = ' (nomes de variáveis só com letras sem acento, números e _).';
    var tem        = Object.prototype.hasOwnProperty;

    function digito(c) { return c >= '0' && c <= '9'; }
    function letra(c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'); }
    // ctype_space do PHP: espaço, \t, \n, \v, \f, \r (só ASCII)
    function espaco(c) { return c === ' ' || (c >= '\t' && c <= '\r'); }
    // trim() do PHP: espaço, \t, \n, \r, \0, \v (não \f)
    function trimPhp(s) { return String(s).replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, ''); }
    function falha(msg) { return new Error(msg); }

    // round() do PHP 8.4 com 0 casas: meio para longe do zero, sobre o double exato.
    function roundPhp(x) {
        var i = Math.trunc(x);
        return Math.abs(x - i) >= 0.5 ? i + Math.sign(x) : i;
    }
    // min()/max() do PHP com dois números: empate (e NaN) devolve o primeiro.
    function minPhp(a, b) { return b < a ? b : a; }
    function maxPhp(a, b) { return b > a ? b : a; }

    function tokenizar(expressao, vars) {
        var original = trimPhp(expressao);
        // Vírgula entre dígitos é decimal; a troca tem o mesmo tamanho, então
        // as posições valem para o texto original.
        var expr = original.replace(/(\d),(\d)/g, '$1.$2');
        var len = expr.length, tokens = [], i = 0, ch, m;
        while (i < len) {
            ch = expr.charAt(i);
            if (espaco(ch)) { i++; continue; }

            if (digito(ch) || (ch === '.' && i + 1 < len && digito(expr.charAt(i + 1)))) {
                var inicio = i, num = '';
                while (i < len && (digito(expr.charAt(i)) || expr.charAt(i) === '.')) num += expr.charAt(i++);
                if (num.split('.').length > 2) {
                    throw falha("Número inválido na fórmula: '" + original.slice(inicio, i) + "' (não use separador de milhar).");
                }
                tokens.push({ type: 'num', value: parseFloat(num) });
                continue;
            }

            if (letra(ch) || ch === '_') {
                var id = '';
                while (i < len && (letra(expr.charAt(i)) || digito(expr.charAt(i)) || expr.charAt(i) === '_')) id += expr.charAt(i++);
                if (i < len && (m = /^\p{L}/u.exec(String.fromCodePoint(expr.codePointAt(i))))) {
                    throw falha("Caractere inválido na fórmula: '" + m[0] + "'" + DICA_NOME);
                }
                if (tem.call(FUNCOES, id)) {
                    tokens.push({ type: 'fn', value: id, argc: FUNCOES[id] });
                } else {
                    if (!vars || !tem.call(vars, id)) throw falha("Variável '" + id + "' não definida.");
                    tokens.push({ type: 'num', value: +vars[id] });
                }
                continue;
            }

            if ('+-*/^(),'.indexOf(ch) !== -1) {
                tokens.push({ type: 'op', value: ch });
                i++;
                continue;
            }

            if (ch.charCodeAt(0) >= 0x80) {
                ch = String.fromCodePoint(expr.codePointAt(i));
                if (/^\p{L}$/u.test(ch)) throw falha("Caractere inválido na fórmula: '" + ch + "'" + DICA_NOME);
            }
            // Espaço especial ou caractere invisível: a mensagem traz o código (como no PHP).
            if (/^[\p{Z}\p{C}]$/u.test(ch)) {
                var cp = ch.codePointAt(0).toString(16).toUpperCase();
                throw falha("Caractere inválido na fórmula: '" + ch + "' (U+" + ('0000' + cp).slice(-Math.max(4, cp.length))
                    + ', espaço especial ou caractere invisível — apague e digite de novo).');
            }
            throw falha("Caractere inválido na fórmula: '" + ch + "'");
        }
        return tokens;
    }

    function paraRpn(tokens) {
        var prec = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 3 };
        var output = [], stack = [], prev = null, depoisDeValor = false, nArgs = {};
        function topo() { return stack[stack.length - 1]; }
        for (var t = 0; t < tokens.length; t++) {
            var tok = tokens[t];
            if (prev !== null && prev.type === 'fn' && !(tok.type === 'op' && tok.value === '(')) {
                throw falha('Use parênteses depois de ' + prev.value + ': ' + prev.value + '(...).');
            }
            var comecaValor = tok.type === 'num' || tok.type === 'fn' || (tok.type === 'op' && tok.value === '(');
            if (comecaValor && depoisDeValor) throw falha('Falta um operador entre dois valores.');
            depoisDeValor = tok.type === 'num' || (tok.type === 'op' && tok.value === ')');

            if (tok.type === 'num') {
                output.push(tok);
            } else if (tok.type === 'fn') {
                stack.push(tok);
            } else if (tok.value === ',') {
                while (stack.length && topo().value !== '(') output.push(stack.pop());
                if (!stack.length) throw falha('Vírgula fora de função.');
                nArgs[stack.length - 1] = (nArgs[stack.length - 1] || 1) + 1;
            } else if ('+-*/^'.indexOf(tok.value) !== -1) {
                var unario = prev === null || (prev.type === 'op' && '+-*/^(,'.indexOf(prev.value) !== -1);
                if (unario && (tok.value === '-' || tok.value === '+')) {
                    if (tok.value === '-') {
                        output.push({ type: 'num', value: 0 });        // negação = (0 - x)
                        stack.push({ type: 'op', value: '-', unary: true });
                    }
                    prev = tok;
                    continue;
                }
                var op = tok.value;
                while (stack.length) {
                    var top = topo();
                    // menos unário: abaixo de ^ e acima de * e /
                    var pTopo = top.unary ? 2.5 : (tem.call(prec, top.value) ? prec[top.value] : null);
                    if (top.type === 'op' && top.value !== '(' && pTopo !== null
                        && (pTopo > prec[op] || (pTopo === prec[op] && op !== '^'))) {
                        output.push(stack.pop());
                    } else if (top.type === 'fn') {
                        output.push(stack.pop());
                    } else {
                        break;
                    }
                }
                stack.push(tok);
            } else if (tok.value === '(') {
                stack.push(tok);
                nArgs[stack.length - 1] = 1;
            } else if (tok.value === ')') {
                while (stack.length && topo().value !== '(') output.push(stack.pop());
                if (!stack.length) throw falha('Parênteses desbalanceados.');
                var n = nArgs[stack.length - 1] || 1;
                delete nArgs[stack.length - 1];
                stack.pop();
                if (stack.length && topo().type === 'fn') {
                    if (n > topo().argc) throw falha('Argumentos demais para ' + topo().value + '().');
                    output.push(stack.pop());
                }
            }
            prev = tok;
        }
        if (prev !== null && prev.type === 'fn') {
            throw falha('Use parênteses depois de ' + prev.value + ': ' + prev.value + '(...).');
        }
        while (stack.length) {
            var resto = stack.pop();
            if (resto.value === '(' || resto.value === ')') throw falha('Parênteses desbalanceados.');
            output.push(resto);
        }
        return output;
    }

    function avaliarRpn(rpn, conferir) {
        var stack = [], a, b, r;
        function ultimo() {
            if (conferir && !isFinite(stack[stack.length - 1])) throw falha(NAO_FINITO);
        }
        for (var t = 0; t < rpn.length; t++) {
            var tok = rpn[t];
            if (tok.type === 'num') {
                if (conferir && !isFinite(tok.value)) throw falha(NAO_FINITO);
                stack.push(tok.value);
            } else if (tok.type === 'op') {
                if (stack.length < 2) throw falha('Expressão inválida.');
                b = stack.pop();
                a = stack.pop();
                switch (tok.value) {
                    case '+': r = a + b; break;
                    case '-': r = a - b; break;
                    case '*': r = a * b; break;
                    case '/':
                        if (b === 0 && conferir) throw falha('Divisão por zero.');
                        r = a / b; break;
                    case '^': r = Math.pow(a, b); break;
                }
                stack.push(r);
                ultimo();
            } else if (tok.type === 'fn') {
                if (stack.length < tok.argc) throw falha('Argumentos insuficientes para ' + tok.value + '().');
                var args = stack.splice(stack.length - tok.argc, tok.argc);
                switch (tok.value) {
                    case 'abs':   r = Math.abs(args[0]); break;
                    case 'sqrt':
                        if (conferir && args[0] < 0) throw falha('Raiz quadrada de número negativo.');
                        r = Math.sqrt(args[0]); break;
                    case 'round': r = roundPhp(args[0]); break;
                    case 'min':   r = minPhp(args[0], args[1]); break;
                    case 'max':   r = maxPhp(args[0], args[1]); break;
                }
                stack.push(r);
                ultimo();
            }
        }
        if (stack.length !== 1) throw falha('Expressão inválida.');
        if (conferir && !isFinite(stack[0])) throw falha(NAO_FINITO);
        return stack[0];
    }

    function numeroAmbiguoNaFormula(expr) {
        var m = /(^|[^\d.])([1-9]\d{0,2}(?:[.,]000)+)(?![\d.])/.exec(expr);
        if (m) return "O número '" + m[2] + "' parece ter separador de milhar; escreva sem separador (ex.: 1000).";
        var pilha = [];
        for (var i = 0; i < expr.length; i++) {
            var ch = expr.charAt(i);
            if (ch === '(') {
                pilha.push(/(^|[^A-Za-z0-9_])(?:abs|min|max|round|sqrt)[ \t\n\x0B\f\r]*$/.test(expr.slice(0, i)));
            } else if (ch === ')') {
                pilha.pop();
            } else if (ch === ',' && pilha.length && pilha[pilha.length - 1] && i > 0 && i + 1 < expr.length
                       && digito(expr.charAt(i - 1)) && digito(expr.charAt(i + 1))) {
                return 'Vírgula entre números dentro de função é ambígua: use ponto para decimais (1.5) '
                     + 'e vírgula seguida de espaço para separar argumentos (max(a, 5)). round() aceita um argumento só.';
            }
        }
        return null;
    }

    function avaliar(expr, vars) {
        return avaliarRpn(paraRpn(tokenizar(expr, vars)), true);
    }

    function validar(expr, nomes) {
        expr = expr == null ? '' : String(expr);
        if (trimPhp(expr) === '') return null;
        var amb = numeroAmbiguoNaFormula(expr);
        if (amb !== null) return amb;
        var falsos = {};
        for (var k = 0; k < (nomes || []).length; k++) falsos[nomes[k]] = 1;
        try {
            avaliarRpn(paraRpn(tokenizar(expr, falsos)), false);
            return null;
        } catch (e) {
            return e.message;
        }
    }

    function analisarNumero(texto) {
        if (typeof texto === 'number') return { valor: isFinite(texto) ? texto : null, ambiguo: false };
        if (typeof texto !== 'string') return { valor: null, ambiguo: false };
        var s = trimPhp(texto);
        if (/^[-+]?\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) {
            s = s.replace(/\./g, '');
        } else if (/^[-+]?[1-9]\d{0,2}(?:\.\d{3})+$/.test(s)) {
            return { valor: null, ambiguo: true };
        }
        s = s.replace(/,/g, '.');
        // is_numeric() do PHP 8 (espaço antes e depois aceito)
        if (!/^[ \t\n\r\x0B\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?[ \t\n\r\x0B\f]*$/.test(s)) {
            return { valor: null, ambiguo: false };
        }
        var n = parseFloat(s.replace(/^[ \t\n\r\x0B\f]+/, ''));
        return { valor: isFinite(n) ? n : null, ambiguo: false };
    }

    global.UnificarFormula = {
        avaliar: avaliar,
        validar: validar,
        lerNumero: function (texto) { return analisarNumero(texto).valor; },
        ambiguo: function (texto) { return analisarNumero(texto).ambiguo; },
        // trim() do PHP (só espaço, \t, \n, \r, \0, \v): o String.trim() do
        // JavaScript tira também espaço sem quebra e BOM, que o servidor recusa.
        trimPhp: trimPhp
    };
})(typeof window !== 'undefined' ? window : globalThis);
