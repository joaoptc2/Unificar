/**
 * QR do autenticador na tela "Senha e 2FA" (core/controllers/auth.php).
 *
 * Desenha, no próprio navegador, o QR da URI otpauth:// que a página põe em
 * data-otpauth. Nada sai da página: a biblioteca (qrcode-generator 1.4.4,
 * MIT, assets/core/vendor/qrcode-generator-1.4.4/) é servida pela mesma
 * origem. Antes a imagem vinha de api.qrserver.com, que recebia na URL o
 * segredo do TOTP e o e-mail da pessoa.
 *
 * Sem script inline, sem eval e sem data: — cabe numa CSP "script-src 'self'".
 * O QR é um SVG com um módulo por unidade, ampliado por um inteiro (bordas
 * nítidas) e com a margem branca de 4 módulos que os leitores pedem.
 */
(function () {
    'use strict';

    var alvo = document.getElementById('twofa-qr');
    if (!alvo || typeof window.qrcode !== 'function') {
        return;
    }
    var uri = alvo.getAttribute('data-otpauth') || '';
    if (uri.indexOf('otpauth://') !== 0) {
        return;
    }

    // Tipo 0 = a menor versão em que a URI cabe; nível M de correção.
    // A URI é ASCII (Core\Totp::provisioningUri codifica o resto).
    var qr = window.qrcode(0, 'M');
    qr.addData(uri);
    qr.make();

    var n = qr.getModuleCount();
    var margem = 4;
    var total = n + 2 * margem;
    var escala = Math.max(2, Math.ceil(180 / total));
    var d = '';
    for (var l = 0; l < n; l++) {
        for (var c = 0; c < n; c++) {
            if (qr.isDark(l, c)) {
                d += 'M' + (c + margem) + ' ' + (l + margem) + 'h1v1h-1z';
            }
        }
    }

    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + total + ' ' + total);
    svg.setAttribute('width', String(total * escala));
    svg.setAttribute('height', String(total * escala));
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', alvo.getAttribute('data-rotulo') || 'QR Code 2FA');
    var fundo = document.createElementNS(NS, 'rect');
    fundo.setAttribute('width', String(total));
    fundo.setAttribute('height', String(total));
    fundo.setAttribute('fill', '#ffffff');
    var modulos = document.createElementNS(NS, 'path');
    modulos.setAttribute('d', d);
    modulos.setAttribute('fill', '#000000');
    svg.appendChild(fundo);
    svg.appendChild(modulos);

    while (alvo.firstChild) {
        alvo.removeChild(alvo.firstChild);
    }
    alvo.appendChild(svg);
})();
