/* ============================================================
   PLATAFORMA UNIFICADA — Editor de documentos compartilhado (Quill 2)
   Usado por Documentos, Intranet e demais módulos que editam documentos
   no papel timbrado. Restringe fontes/tamanhos aos permitidos pelo layout
   e emula a largura útil da folha.

   Uso:
     var quill = DocEditor.init('#editor', {
         fonts: ['Arial', 'Times New Roman'], sizes: ['10pt','12pt'],
         defaultFont: 'Arial', defaultSize: '12pt',
         sheetWidth: 210, marginLeft: 15, marginRight: 15,
         hiddenInput: '#contentField',   // campo sincronizado no submit
         placeholder: '...'
     });
   ============================================================ */
(function () {
    'use strict';

    function fontSlug(s) {
        return String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    }
    function sizeSlug(s) {
        return String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
    }
    function escAttr(s) {
        return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    }

    // Fonte e tamanho de nome composto também no modelo do editor (D22,
    // verificação de 09/12/2026). O Parchment do Quill 2.0.3 tira a chave de
    // cada classe cortando o último pedaço depois do hífen
    // (ClassAttributor.keys: "ql-font-times-new-roman" → "ql-font-times-new")
    // e, sem achar o formato, esquece a fonte do trecho sempre que monta um
    // trecho a partir do elemento — ao abrir (o keepClassFormats abaixo
    // completava só isso) e ao dividir um trecho na edição. Times New Roman
    // no parágrafo todo e depois cor na 1ª palavra tirava a fonte do resto do
    // parágrafo na hora, e reabrir conteúdo assim perdia a fonte ou criava
    // uma versão. Aqui ql-font-* e ql-size-* dão sempre a chave do formato
    // ("ql-font", "ql-size"); as demais classes, como antes. É o mesmo passo
    // do app novo (prepararQuill em
    // webapp/apps/web/src/componentes/editor/quill.ts).
    function keepCompoundClassKeys() {
        var ClassAttributor = Quill.import('parchment').ClassAttributor;
        if (!ClassAttributor || ClassAttributor.docEditorCompoundKeys) return;
        ClassAttributor.keys = function (node) {
            return (node.getAttribute('class') || '').split(/\s+/).map(function (name) {
                if (name.indexOf('ql-font-') === 0) return 'ql-font';
                if (name.indexOf('ql-size-') === 0) return 'ql-size';
                return name.split('-').slice(0, -1).join('-');
            });
        };
        ClassAttributor.docEditorCompoundKeys = true;
    }

    var registered = false;
    function registerFormats(fonts, sizes) {
        if (registered || !window.Quill) return;
        keepCompoundClassKeys();
        var Font = Quill.import('attributors/class/font');
        Font.whitelist = fonts.map(fontSlug);
        Quill.register(Font, true);
        var Size = Quill.import('attributors/class/size');
        Size.whitelist = sizes.map(sizeSlug);
        Quill.register(Size, true);
        registered = true;
    }

    // Nome de fonte só com letras, números, espaço e hífen: a mesma regra do
    // DocLayout::cleanFontName na gravação do layout. Uma linha gravada antes
    // dessa regra (ex.: "x}body{background:url(//terceiro)}") não fecha a
    // regra CSS do editor nem acrescenta outras.
    function cleanFontName(s) {
        return String(s).replace(/[^\p{L}\p{N} \-]/gu, '').trim();
    }

    function injectCss(fonts, sizes) {
        var css = '';
        fonts.forEach(function (f) {
            var s = fontSlug(f), name = cleanFontName(f);
            css += ".ql-font-" + s + "{font-family:'" + name + "'}\n"
                 + ".ql-snow .ql-picker.ql-font .ql-picker-label[data-value=\"" + s + "\"]::before,"
                 + ".ql-snow .ql-picker.ql-font .ql-picker-item[data-value=\"" + s + "\"]::before{content:'" + name + "';font-family:'" + name + "'}\n";
        });
        sizes.forEach(function (z) {
            var s = sizeSlug(z), val = String(z).replace(/[^0-9a-z.]/gi, '');
            css += ".ql-size-" + s + "{font-size:" + val + "}\n"
                 + ".ql-snow .ql-picker.ql-size .ql-picker-label[data-value=\"" + s + "\"]::before,"
                 + ".ql-snow .ql-picker.ql-size .ql-picker-item[data-value=\"" + s + "\"]::before{content:'" + val + "'}\n";
        });
        var st = document.createElement('style');
        st.setAttribute('data-doc-editor', '1');
        st.textContent = css;
        document.head.appendChild(st);
    }

    // Fonte e tamanho com nome composto (D22 do piloto da Intranet): o Quill 2
    // tira a chave da classe cortando o último pedaço depois do hífen
    // ("ql-font-times-new-roman" → "ql-font-times-new"), não acha o formato e
    // descarta a fonte. Reabrir um documento em Times New Roman, Courier New,
    // Segoe UI, Trebuchet MS ou num tamanho "10.5pt" e salvar sem mexer
    // perdia a fonte (e criava uma versão nova). Este passo da conversão
    // HTML → Delta lê as classes ql-font-*/ql-size-* pela lista branca do
    // layout e só acrescenta o formato que faltou — o mesmo complemento do app
    // novo (complementarFormatos em webapp/apps/web/src/componentes/editor/quill.ts).
    // Desde o keepCompoundClassKeys (acima) o Quill já lê essas classes; o
    // complemento fica como garantia e não muda nada quando elas foram lidas.
    function keepClassFormats(node, delta) {
        if (!node || !node.classList || !node.classList.length) return delta;
        var fonts = Quill.import('attributors/class/font').whitelist || [];
        var sizes = Quill.import('attributors/class/size').whitelist || [];
        var fmt = {}, has = false;
        Array.prototype.forEach.call(node.classList, function (c) {
            if (c.indexOf('ql-font-') === 0 && fonts.indexOf(c.slice(8)) !== -1) { fmt.font = c.slice(8); has = true; }
            if (c.indexOf('ql-size-') === 0 && sizes.indexOf(c.slice(8)) !== -1) { fmt.size = c.slice(8); has = true; }
        });
        if (!has) return delta;
        var Delta = Quill.import('delta');
        return delta.ops.reduce(function (novo, op) {
            if (op.insert === undefined) return novo;
            var attrs = {};
            Object.keys(op.attributes || {}).forEach(function (k) { attrs[k] = op.attributes[k]; });
            Object.keys(fmt).forEach(function (k) {
                if (attrs[k] === undefined || attrs[k] === null || attrs[k] === '') attrs[k] = fmt[k];
            });
            return novo.insert(op.insert, attrs);
        }, new Delta());
    }

    // Formatos que o Quill lê de um atributo HTML ou de uma propriedade do
    // style sem passar pelo registro (ATTRIBUTE_ATTRIBUTORS e
    // STYLE_ATTRIBUTORS de quill/modules/clipboard.js). Lidos só como
    // propriedade própria: um nome colado como "constructor" não acha nada.
    var ATTR_FORMATS = { 'align': 'align', 'dir': 'direction' };
    var STYLE_FORMATS = { 'text-align': 'align', 'direction': 'direction', 'font-family': 'font', 'font-size': 'size' };
    function ownFormat(map, key) {
        return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
    }

    // Os formatos que o elemento escreve, na ordem em que aparecem nele e na
    // sequência em que o matchAttributor do Quill os lê: atributos align/dir,
    // as classes na ordem do atributo class e as propriedades na ordem do
    // atributo style (o texto do atributo, como o StyleAttributor.keys do
    // Quill). Nomes de formato (attrName), sem repetir; ql-font-* e ql-size-*
    // contam pelo prefixo (fonte de nome composto, D22).
    // Classes antes do style mesmo quando o elemento traz o style primeiro: é
    // a ordem em que a abertura escreve o trecho. O Quill aplica a cor e o
    // fundo pelo style do elemento (CSSOM) e o Chromium (Chrome, Edge) só põe
    // o atributo style na lista do elemento quando alguém o lê; ao desenhar
    // um trecho com classe e estilo de uma vez, o class entra primeiro,
    // qualquer que seja a ordem do Delta. Quem decide a ordem do class e do
    // style no HTML gravado é o htmlToSave, abaixo (verificação de
    // 09/12/2026).
    function sourceFormatOrder(el, scroll) {
        var P = Quill.import('parchment'), order = [];
        function add(format) { if (format && order.indexOf(format) === -1) order.push(format); }
        function registered(key) {
            if (!key) return null;
            var a = scroll.query(key, P.Scope.ATTRIBUTE);
            return a instanceof P.Attributor ? a.attrName : null;
        }
        Array.prototype.forEach.call(el.attributes, function (a) { add(ownFormat(ATTR_FORMATS, a.name)); });
        Array.prototype.forEach.call(el.classList, function (c) {
            if (c.indexOf('ql-font-') === 0) add('font');
            else if (c.indexOf('ql-size-') === 0) add('size');
            else add(registered(c.split('-').slice(0, -1).join('-')));
        });
        (el.getAttribute('style') || '').split(';').forEach(function (d) {
            var prop = d.split(':')[0].trim();
            if (prop) add(registered(prop) || ownFormat(STYLE_FORMATS, prop));
        });
        return order;
    }

    // Ordem do HTML de origem (R31 do piloto da Intranet). O Quill 2.0.3
    // aplica cada formato lido de um elemento À FRENTE dos que já estavam
    // (applyFormat em quill/modules/clipboard.js) e desenha o Delta na ordem
    // dos atributos: style="background-color: …; color: …" voltava como
    // "color: …; background-color: …" e, na abertura seguinte, ao contrário;
    // o mesmo com as classes (ql-font-* ql-size-*, ql-align-* ql-indent-*).
    // Abrir e salvar sem mexer gravava uma versão nova sem ninguém ter mudado
    // nada (Intranet e Documentos) — e o colado do Google Docs
    // (background-color: transparent em todo trecho colorido) caía sempre
    // nisso. Este passo roda depois dos do Quill e do complemento acima e só
    // reordena: nos lugares que os formatos lidos DESTE elemento ocupam nos
    // atributos de cada trecho, eles entram na ordem em que aparecem no
    // elemento. Nenhum formato entra, sai ou muda de valor — quem decide o
    // que fica continua sendo o Quill e, na gravação, o sanitizador. É o mesmo
    // passo do app novo (ordemDoHtml em
    // webapp/apps/web/src/componentes/editor/quill.ts): os dois editores
    // gravam o mesmo HTML para o mesmo colar.
    function keepSourceOrder(node, delta, scroll) {
        if (!node || node.nodeType !== 1) return delta;
        var order = sourceFormatOrder(node, scroll);
        if (order.length < 2) return delta;
        var changed = false;
        var ops = delta.ops.map(function (op) {
            var attrs = op.attributes;
            if (!attrs) return op;
            var keys = Object.keys(attrs);
            var present = order.filter(function (f) { return Object.prototype.hasOwnProperty.call(attrs, f); });
            if (present.length < 2) return op;
            var i = 0;
            var novas = keys.map(function (k) { return order.indexOf(k) === -1 ? k : present[i++]; });
            if (novas.join('\u0000') === keys.join('\u0000')) return op;
            changed = true;
            var copy = {}, sorted = {};
            Object.keys(op).forEach(function (k) { copy[k] = op[k]; });
            novas.forEach(function (k) { sorted[k] = attrs[k]; });
            copy.attributes = sorted;
            return copy;
        });
        if (!changed) return delta;
        var Delta = Quill.import('delta');
        return new Delta(ops);
    }

    // O marcador de cursor do Quill (Cursor em quill/blots/cursor.js: um
    // <span class="ql-cursor"> com um U+FEFF): o Quill o põe no editor quando
    // alguém escolhe um formato (negrito, cor, tamanho...) com o cursor parado,
    // sem seleção, para guardar o formato até a próxima letra. Não é
    // conteúdo: o Delta do editor não o conta. Marcador "vazio" = só U+FEFF
    // dentro dele (se o navegador empurrou texto ou outro nó para dentro, ele
    // fica como está).
    var CURSOR_CONTENTS = '\uFEFF';
    function isCursorMarker(node) {
        return !!node && node.nodeType === 1 && node.tagName === 'SPAN' && node.classList.contains('ql-cursor')
            && node.textContent.split(CURSOR_CONTENTS).join('') === '' && !node.querySelector('*');
    }

    // O passo da conversão HTML → Delta (ao abrir e ao colar): o marcador de
    // cursor sai (verificação 2 de 09/12/2026: um documento gravado com ele
    // antes desta versão abria com um espaço comum no lugar do U+FEFF — o
    // matchText do Quill troca todo espaço em branco, U+FEFF incluído, por
    // " " —, e salvar sem mexer gravava esse espaço numa versão nova); depois,
    // o complemento das classes (D22) e, por último, a ordem do HTML de origem
    // (R31). É o mesmo passo do app novo (complementarFormatos em
    // webapp/apps/web/src/componentes/editor/quill.ts).
    function convertMatcher(node, delta, scroll) {
        if (isCursorMarker(node)) return new (Quill.import('delta'))();
        return keepSourceOrder(node, keepClassFormats(node, delta), scroll);
    }

    // O HTML do editor sem o marcador de cursor (e sem o U+FEFF dele). O
    // marcador fica no editor até a próxima letra ou o próximo clique: quem
    // escolhia um formato com o cursor parado e salvava gravava
    // <strong><span class="ql-cursor">U+FEFF</span></strong>; como o Delta do
    // editor não conta o marcador e a cópia contava, o htmlToSave caía no
    // HTML do editor, com o marcador, e a 1ª reabertura o trocava por um
    // espaço (versão nova ao salvar sem mexer). O editor não é mexido: o
    // formato escolhido continua valendo para a próxima letra.
    function withoutCursorMarker(root, html) {
        Array.prototype.forEach.call(root.querySelectorAll('span.ql-cursor'), function (span) {
            html = html.split(span.outerHTML).join(span.innerHTML.split(CURSOR_CONTENTS).join(''));
        });
        return html;
    }

    // O HTML a gravar: a forma que a próxima abertura vai montar (R31,
    // verificação de 09/12/2026). Formatar pela barra em ordens comuns e
    // salvar gravava uma forma que a 1ª reabertura trocava, e abrir e salvar
    // sem mexer criava uma versão, por dois motivos. (a) Pela barra, cada
    // clique formata o trecho numa vez e o style já está no elemento quando
    // a fonte ou o tamanho chega: cor no texto todo e depois tamanho na 1ª
    // palavra grava <span style="color: …" class="ql-size-14pt">; a abertura
    // desenha os formatos do trecho de uma vez e, no Chromium, o class entra
    // antes do style (ver sourceFormatOrder). (b) Ao desenhar o conteúdo, o
    // Quill põe o texto novo dentro do trecho à esquerda e herda os formatos
    // dele, então a ordem das classes e das propriedades do style depende do
    // vizinho: "ql-font-georgia ql-size-14pt" ao lado de um trecho só
    // "ql-size-14pt" voltava como "ql-size-14pt ql-font-georgia" (o mesmo
    // com cor e fundo). Aqui o HTML do editor passa pelo mesmo caminho da
    // abertura (o que o construtor do Quill faz com o conteúdo do elemento:
    // clipboard.convert do HTML + '<p><br></p>' e setContents), num Quill
    // fora da página com o mesmo passo de conversão, e o que se grava é o
    // resultado: abrir esse resultado monta o mesmo HTML (a forma da
    // abertura é um ponto fixo). Só quando ele tem exatamente o mesmo
    // conteúdo do editor (o mesmo Delta: texto, imagens e formatos, a ordem
    // não conta): a abertura também tira espaços do começo e do fim da linha
    // e junta espaços seguidos (piloto, §11, item 27); nesse caso grava-se o
    // HTML do editor, como antes, e nada do que foi digitado se perde ao
    // salvar. Nos dois casos, sem o marcador de cursor (withoutCursorMarker,
    // acima). É o mesmo passo do app novo (htmlParaGravar em
    // webapp/apps/web/src/componentes/editor/quill.ts).
    //
    // Uma conta por editor a cada salvar (verificação 2 de 09/12/2026): na
    // Intranet e em Documentos, o campo do DocEditor.init e a página
    // (editor.php, doc-form.js, pelo DocEditor.html) pedem o HTML no mesmo
    // submit, e cada pedido montava outra cópia do Quill — 4 por salvar, com
    // a capa; num documento de 2000 parágrafos, a página ficava parada cerca
    // de 2,5 s. Aqui o último resultado de cada editor fica guardado junto
    // com o HTML do editor de que saiu: o mesmo HTML no editor (nada mudou
    // entre um pedido e outro), o mesmo resultado, sem nova conta. O Delta
    // do editor é o do HTML dele (o Quill monta um a partir do outro), e a
    // conversão só depende dele e da lista branca, que vale a página toda.
    var savedHtml = new WeakMap();
    function htmlToSave(quill) {
        var raw = quill.root.innerHTML;
        var saved = savedHtml.get(quill);
        if (saved && saved.raw === raw) return saved.html;
        var html = withoutCursorMarker(quill.root, raw);
        var copy;
        try {
            copy = new Quill(document.createElement('div'), {
                modules: { toolbar: false, clipboard: { matchers: [[1 /* Node.ELEMENT_NODE */, convertMatcher]] } }
            });
            copy.setContents(copy.clipboard.convert({ html: html + '<p><br></p>', text: '\n' }), 'silent');
        } catch (e) {
            return html;
        }
        var result = quill.getContents().diff(copy.getContents()).ops.length === 0 ? copy.root.innerHTML : html;
        savedHtml.set(quill, { raw: raw, html: result });
        return result;
    }

    // Itens da barra. Nome acessível = o título, menos nos seletores cujo
    // título repetiria o de um campo da tela ("Fonte", "Tamanho"): os mesmos
    // nomes do app novo (montarBarra em componentes/editor/quill.ts, web-09).
    //
    // Fonte e tamanho começam por "Padrão" (sem valor, selected: a fonte e o
    // tamanho do documento). Sem ela o Quill mostrava no rótulo a primeira
    // opção ("8pt") com o texto em 11pt e, depois de um tamanho escolhido,
    // ficava nele em qualquer trecho (o Quill 2 não limpa o rótulo quando o
    // trecho não tem o formato). Escolher "Padrão" tira o formato do trecho.
    // A mesma opção no app novo (montarBarra em componentes/editor/quill.ts).
    function buildToolbar(container, fonts, sizes, full) {
        var padrao = '<option selected>Padrão</option>';
        var fontOpts = padrao + fonts.map(function (f) { return '<option value="' + escAttr(fontSlug(f)) + '">' + escAttr(f) + '</option>'; }).join('');
        var sizeOpts = padrao + sizes.map(function (z) { return '<option value="' + escAttr(sizeSlug(z)) + '">' + escAttr(z) + '</option>'; }).join('');
        function btn(cls, title, value) {
            return '<button type="button" class="' + cls + '"' + (value ? ' value="' + value + '"' : '')
                 + ' title="' + title + '" aria-label="' + title + '"></button>';
        }
        function sel(cls, title, name, options) {
            return '<select class="' + cls + '" title="' + title + '" aria-label="' + (name || title) + '">' + (options || '') + '</select>';
        }
        var html = ''
            + '<span class="ql-formats">' + sel('ql-font', 'Fonte', 'Fonte do trecho', fontOpts)
            + sel('ql-size', 'Tamanho', 'Tamanho do trecho', sizeOpts) + '</span>'
            + '<span class="ql-formats">' + sel('ql-header', 'Título', 'Nível de título', '<option value="1"></option><option value="2"></option><option value="3"></option><option value="4"></option><option selected></option>') + '</span>'
            + '<span class="ql-formats">' + btn('ql-bold', 'Negrito') + btn('ql-italic', 'Itálico')
            + btn('ql-underline', 'Sublinhado') + btn('ql-strike', 'Tachado') + '</span>'
            + '<span class="ql-formats">' + sel('ql-color', 'Cor do texto') + sel('ql-background', 'Cor de fundo') + '</span>'
            + '<span class="ql-formats">' + btn('ql-script', 'Subscrito', 'sub') + btn('ql-script', 'Sobrescrito', 'super') + '</span>'
            + '<span class="ql-formats">' + sel('ql-align', 'Alinhamento')
            + btn('ql-list', 'Lista numerada', 'ordered') + btn('ql-list', 'Lista', 'bullet')
            + btn('ql-indent', 'Diminuir recuo', '-1') + btn('ql-indent', 'Aumentar recuo', '+1') + '</span>'
            + '<span class="ql-formats">' + btn('ql-blockquote', 'Citação') + btn('ql-code-block', 'Bloco de código')
            + btn('ql-link', 'Link') + btn('ql-image', 'Imagem')
            + (full ? btn('ql-video', 'Vídeo') : '') + '</span>'
            + '<span class="ql-formats">' + btn('ql-clean', 'Limpar formatação') + '</span>';
        container.innerHTML = html;
    }

    var ALIGN_NAMES = { '': 'Alinhar à esquerda', 'center': 'Centralizar', 'right': 'Alinhar à direita', 'justify': 'Justificar' };

    // Nome em português de cada cor da paleta padrão do Quill 2.0.3 (COLORS
    // em quill/themes/base.js: a 1ª linha são as cores puras e as outras
    // quatro, os tons muito claro, claro, escuro e muito escuro de cada uma).
    // O mesmo mapa do app novo (NOMES_DAS_CORES em componentes/editor/quill.ts).
    var COLOR_NAMES = {
        '#000000': 'Preto', '#e60000': 'Vermelho', '#ff9900': 'Laranja', '#ffff00': 'Amarelo',
        '#008a00': 'Verde', '#0066cc': 'Azul', '#9933ff': 'Roxo',
        '#ffffff': 'Branco', '#facccc': 'Vermelho muito claro', '#ffebcc': 'Laranja muito claro',
        '#ffffcc': 'Amarelo muito claro', '#cce8cc': 'Verde muito claro', '#cce0f5': 'Azul muito claro',
        '#ebd6ff': 'Roxo muito claro',
        '#bbbbbb': 'Cinza claro', '#f06666': 'Vermelho claro', '#ffc266': 'Laranja claro',
        '#ffff66': 'Amarelo claro', '#66b966': 'Verde claro', '#66a3e0': 'Azul claro', '#c285ff': 'Roxo claro',
        '#888888': 'Cinza', '#a10000': 'Vermelho escuro', '#b26b00': 'Laranja escuro',
        '#b2b200': 'Amarelo escuro', '#006100': 'Verde escuro', '#0047b2': 'Azul escuro', '#6b24b2': 'Roxo escuro',
        '#444444': 'Cinza escuro', '#5c0000': 'Vermelho muito escuro', '#663d00': 'Laranja muito escuro',
        '#666600': 'Amarelo muito escuro', '#003700': 'Verde muito escuro', '#002966': 'Azul muito escuro',
        '#3d1466': 'Roxo muito escuro'
    };
    // O item sem valor é o padrão de cada seletor (o Quill deixa sem valor o
    // preto na cor do texto e o branco no fundo): escolhê-lo tira o formato.
    var DEFAULT_COLOR_NAMES = { 'ql-color': 'Padrão (preto)', 'ql-background': 'Padrão (sem fundo)' };

    // Nomes acessíveis da barra depois do new Quill() (web-09 do piloto; o
    // mesmo nomearControles do app novo). O Picker do Quill troca cada
    // <select> por <span class="ql-picker"> e copia os atributos para esse
    // span, que não tem papel; o controle de verdade (o .ql-picker-label,
    // role="button") ficava sem nome — o leitor de tela lia "Arial", "12pt",
    // "Normal" ou nada (cor, fundo, alinhamento). Aqui o nome do select vai
    // para o rótulo, cada item ganha o seu e a caixa de link ganha rótulo e
    // um exemplo em português no lugar do "https://quilljs.com". O rótulo
    // continua o botão que o Quill monta (role="button" com aria-expanded e
    // aria-controls apontando para as opções): sem aria-haspopup, que
    // anunciaria uma lista ou um menu que não existem — cada opção é um botão
    // (ui/picker.js do Quill 2.0.3). As cores têm nome em português, não o
    // código ("#e60000" → "Vermelho").
    function nameControls(toolbar, container) {
        Array.prototype.forEach.call(toolbar.querySelectorAll('.ql-picker'), function (picker) {
            var name = picker.getAttribute('aria-label') || picker.getAttribute('title') || '';
            var label = picker.querySelector('.ql-picker-label');
            if (label && name) {
                label.setAttribute('aria-label', name);
                label.title = picker.getAttribute('title') || name;
            }
            var colors = picker.classList.contains('ql-color') ? 'ql-color'
                : (picker.classList.contains('ql-background') ? 'ql-background' : '');
            Array.prototype.forEach.call(picker.querySelectorAll('.ql-picker-item'), function (item) {
                var value = item.getAttribute('data-value') || '';
                var text = item.getAttribute('data-label') || '';
                if (picker.classList.contains('ql-header')) text = value ? 'Título ' + value : 'Normal';
                else if (picker.classList.contains('ql-align')) text = ownFormat(ALIGN_NAMES, value) || value;
                else if (colors) text = value ? (ownFormat(COLOR_NAMES, value.toLowerCase()) || value) : DEFAULT_COLOR_NAMES[colors];
                if (text) item.setAttribute('aria-label', text);
            });
        });
        var linkField = container.querySelector('.ql-tooltip input[type="text"]');
        if (linkField) {
            linkField.setAttribute('aria-label', 'Endereço do link');
            linkField.setAttribute('data-link', 'https://exemplo.org.br');
            linkField.placeholder = 'https://exemplo.org.br';
        }
    }

    window.DocEditor = {
        fontSlug: fontSlug,
        sizeSlug: sizeSlug,

        init: function (selector, opts) {
            opts = opts || {};
            var el = typeof selector === 'string' ? document.querySelector(selector) : selector;
            if (!el || !window.Quill) return null;

            var fonts = (opts.fonts && opts.fonts.length) ? opts.fonts : ['Arial'];
            var sizes = (opts.sizes && opts.sizes.length) ? opts.sizes : ['12pt'];
            registerFormats(fonts, sizes);
            if (!document.querySelector('style[data-doc-editor]')) injectCss(fonts, sizes);

            var toolbar = opts.toolbar ? document.querySelector(opts.toolbar) : null;
            if (!toolbar) {
                toolbar = document.createElement('div');
                toolbar.className = 'doc-editor-toolbar';
                el.parentNode.insertBefore(toolbar, el);
            }
            buildToolbar(toolbar, fonts, sizes, !!opts.full);

            var quill = new Quill(el, {
                theme: 'snow',
                placeholder: opts.placeholder || 'Escreva o conteúdo do documento...',
                readOnly: !!opts.readOnly,
                // O complemento entra na configuração (e não por addMatcher
                // depois): o conteúdo inicial do elemento é convertido já no
                // construtor do Quill.
                modules: { toolbar: toolbar, clipboard: { matchers: [[1 /* Node.ELEMENT_NODE */, convertMatcher]] } }
            });
            nameControls(toolbar, quill.container);

            this.applyLayout(quill, opts);

            var hidden = opts.hiddenInput ? document.querySelector(opts.hiddenInput) : null;
            var form = hidden ? hidden.form : null;
            var dirty = false;
            quill.on('text-change', function (d, o, source) { if (source === 'user') dirty = true; });
            if (form) {
                form.addEventListener('submit', function () {
                    if (hidden) hidden.value = htmlToSave(quill);
                    dirty = false;
                });
            }
            if (!opts.noWarn) {
                window.addEventListener('beforeunload', function (e) {
                    if (dirty) { e.preventDefault(); e.returnValue = ''; }
                });
            }
            quill.docEditorMarkClean = function () { dirty = false; };
            quill.docEditorIsDirty = function () { return dirty; };
            return quill;
        },

        /** Aplica largura da folha/margens e fonte padrão (após trocar de layout). */
        applyLayout: function (quill, cfg) {
            if (!quill) return;
            var root = quill.root;
            var wrap = root.closest('.doc-editor-wrap');
            if (wrap && cfg.sheetWidth) {
                wrap.style.setProperty('--sheet-w', cfg.sheetWidth + 'mm');
                wrap.style.setProperty('--sheet-ml', (cfg.marginLeft || 15) + 'mm');
                wrap.style.setProperty('--sheet-mr', (cfg.marginRight || 15) + 'mm');
            }
            root.style.fontFamily = cfg.defaultFont ? "'" + String(cfg.defaultFont).replace(/'/g, '') + "'" : '';
            root.style.fontSize = cfg.defaultSize || '';
        },

        /**
         * HTML a gravar: o do editor na forma que a próxima abertura monta
         * (R31). Toda tela que copia o editor para um campo no submit usa este.
         */
        html: function (quill) { return quill ? htmlToSave(quill) : ''; }
    };
})();
