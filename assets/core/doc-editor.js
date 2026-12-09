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

    var registered = false;
    function registerFormats(fonts, sizes) {
        if (registered || !window.Quill) return;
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

    // O passo da conversão HTML → Delta (ao abrir e ao colar): o complemento
    // das classes (D22) e, por último, a ordem do HTML de origem (R31).
    function convertMatcher(node, delta, scroll) {
        return keepSourceOrder(node, keepClassFormats(node, delta), scroll);
    }

    // Itens da barra. Nome acessível = o título, menos nos seletores cujo
    // título repetiria o de um campo da tela ("Fonte", "Tamanho"): os mesmos
    // nomes do app novo (montarBarra em componentes/editor/quill.ts, web-09).
    function buildToolbar(container, fonts, sizes, full) {
        var fontOpts = fonts.map(function (f) { return '<option value="' + escAttr(fontSlug(f)) + '">' + escAttr(f) + '</option>'; }).join('');
        var sizeOpts = sizes.map(function (z) { return '<option value="' + escAttr(sizeSlug(z)) + '">' + escAttr(z) + '</option>'; }).join('');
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

    // Nomes acessíveis da barra depois do new Quill() (web-09 do piloto; o
    // mesmo nomearControles do app novo). O Picker do Quill troca cada
    // <select> por <span class="ql-picker"> e copia os atributos para esse
    // span, que não tem papel; o controle de verdade (o .ql-picker-label,
    // role="button") ficava sem nome — o leitor de tela lia "Arial", "12pt",
    // "Normal" ou nada (cor, fundo, alinhamento). Aqui o nome do select vai
    // para o rótulo, cada item ganha o seu e a caixa de link ganha rótulo e
    // um exemplo em português no lugar do "https://quilljs.com".
    function nameControls(toolbar, container) {
        Array.prototype.forEach.call(toolbar.querySelectorAll('.ql-picker'), function (picker) {
            var name = picker.getAttribute('aria-label') || picker.getAttribute('title') || '';
            var label = picker.querySelector('.ql-picker-label');
            if (label && name) {
                label.setAttribute('aria-label', name);
                label.setAttribute('aria-haspopup', 'listbox');
                label.title = picker.getAttribute('title') || name;
            }
            Array.prototype.forEach.call(picker.querySelectorAll('.ql-picker-item'), function (item) {
                var value = item.getAttribute('data-value') || '';
                var text = item.getAttribute('data-label') || '';
                if (picker.classList.contains('ql-header')) text = value ? 'Título ' + value : 'Normal';
                else if (picker.classList.contains('ql-align')) text = ownFormat(ALIGN_NAMES, value) || value;
                else if (picker.classList.contains('ql-color') || picker.classList.contains('ql-background')) text = value || 'Padrão';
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
                    if (hidden) hidden.value = quill.root.innerHTML;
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

        /** HTML atual do editor. */
        html: function (quill) { return quill ? quill.root.innerHTML : ''; }
    };
})();
