/**
 * Cadastro de layouts de documentos (papel timbrado) — porte de
 * core/controllers/admin_layouts.php (docs/piloto-intranet.md, §3.2, R89-R98).
 *
 * Os layouts são do NÚCLEO: estas rotas ficam em {BASE_PATH}/api/layouts,
 * fora do prefixo de um módulo, e aceitam layouts.<ação> de QUALQUER módulo
 * que declare o recurso 'layouts' (hoje Intranet e Documentos), além do
 * admin global — a regra de AdminPanel::canManageLayouts, inclusive com o
 * módulo desativado. A recusa usa o texto próprio do PHP e a auditoria vai
 * com o módulo 'admin', como lá.
 *
 * A gravação é multipart (logo e imagens de fundo junto, como o formulário
 * do PHP). O CSS adicional é gravado já filtrado (e filtrado de novo na
 * renderização), os nomes de fonte só com letras, números, espaço e hífen,
 * e o formulário recebe cssSeraFiltrado para as linhas antigas — como no PHP
 * desde a correção das divergências D3 e D4. Divergências: PUT de layout
 * inexistente é 404 (no PHP, o mesmo POST com um id inexistente criava um
 * layout novo); imagens só são gravadas depois de as três passarem na
 * conferência (no PHP, um erro no fundo deixava o logo já gravado no disco).
 */
import multipart from '@fastify/multipart';
import { eq, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { intraLayouts, type Db } from '@unificar/db';
import {
  CORPO_MINIMO_MM,
  HtmlPesadoDemais,
  cssDoLayoutSeraFiltrado,
  faixasDoPapel,
  fontesDo,
  minusculasAscii,
  nomeDeFonteLimpo,
  sanitizarCssDoLayout,
  sanitizarHtml,
  tamanhosDo,
  trimPhp,
} from '@unificar/documentos';
import {
  BYTES_MAX_MEDIUMTEXT,
  CATALOGO,
  ErroApi,
  ExclusaoLayoutResposta,
  IMAGENS_LAYOUT,
  LIMITES_LAYOUT,
  LayoutParaEdicao,
  ListaLayoutsResposta,
  MENSAGENS_LAYOUTS,
  ParamId,
  ResumoLayout,
  SLUGS,
  SalvarLayoutCampos,
  SalvarLayoutResposta,
  TAMANHOS_PAGINA,
  inteiroPhp,
  marcadoPhp,
  type ImagemLayout,
  type PermKey,
} from '@unificar/shared';
import { autenticado } from '../contextos/autenticado';
import { jsonComoPhp } from '../nucleo/auditoria';
import {
  gravarImagemLayout,
  tipoPelosBytes,
  urlDoLegado,
  type TipoImagem,
} from '../nucleo/documentos/arquivos';
import { grupoDoLayout, layoutComPartesSanitizadas } from '../nucleo/documentos/carga';
import {
  acharLayout,
  acharLayoutLeve,
  bytesDasPartes,
  listaDeLayouts,
  temModeloDeCapa,
} from '../nucleo/documentos/layouts';
import { tabelaAusente } from '../nucleo/errosBanco';
import { ambienteDoPapel, enviarPapel, novoNonce } from '../nucleo/documentos/pagina';
import {
  Recusa,
  amostraDaAdministracao,
  papelDaTela,
  reservarCarga,
  reservarGravacaoGrande,
} from '../modulos/intranet/papel';

type Acao = 'view' | 'create' | 'edit' | 'delete';

/** <slug>:layouts.<ação> de todo módulo do catálogo que declara o recurso 'layouts'. */
/**
 * D26: as margens e as faixas fixas deixam menos que os 40 mm de corpo que o
 * papel supõe. Desde a correção do pdf-05 nos dois lados, a faixa acima de ¼
 * da página vai para o padding clonado da célula e o texto não sobe mais por
 * cima do cabeçalho; só nesse layout degenerado o papel fica como antes
 * (faixasNaCelula), e a capa também (a mesma conta com o layout de capa,
 * R68: o conteúdo da capa ficaria com altura 0 entre o cabeçalho e o rodapé).
 * Com corpo abaixo do piso, alguma faixa passa de ¼ (com as duas até ¼, sobra
 * ao menos metade da página). Aviso, não recusa: a linha gravada é a mesma do
 * PHP, que aceita esses valores.
 */
function avisosDeFaixaDo(l: Parameters<typeof faixasDoPapel>[0]): string[] {
  const f = faixasDoPapel(l);
  return f.corpo < CORPO_MINIMO_MM ? [MENSAGENS_LAYOUTS.faixaGrandeDemais(f.corpo)] : [];
}

export function permissoesDeLayouts(acao: Acao): PermKey[] {
  return SLUGS.filter((s) => 'layouts' in CATALOGO[s].permissoes).map(
    (s) => `${s}:layouts.${acao}` as PermKey,
  );
}

const configDe = (acao: Acao) => ({
  perm: permissoesDeLayouts(acao),
  modulo: 'admin' as const,
  mensagemPermissao: MENSAGENS_LAYOUTS.semPermissao,
});

const erros = { 400: ErroApi, 403: ErroApi, 404: ErroApi, 422: ErroApi } as const;

const naoEncontrado = (reply: FastifyReply) =>
  reply.code(404).send({ erro: 'nao_encontrado', mensagem: MENSAGENS_LAYOUTS.naoEncontrado });

/** (float) do PHP sobre o tamanho já filtrado ("10.5pt" → 10.5, "pt" → 0). */
function floatPhp(v: string): number {
  const m = /^[ \t\n\r\v\f]*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(v);
  return m ? Number(m[1]) : 0;
}

/** Campo de imagem do formulário → nome do campo no PHP (aparece nas mensagens). */
const CAMPOS_IMAGEM: ImagemLayout[] = ['logo', 'fundo', 'fundoCapa'];
const COLUNA_IMAGEM = {
  logo: 'logoPath',
  fundo: 'backgroundPath',
  fundoCapa: 'coverBackgroundPath',
} as const;
const REMOVER_IMAGEM = { logo: 'removerLogo', fundo: 'removerFundo', fundoCapa: 'removerFundoCapa' } as const;
const BYTES_MAX_ARQUIVO = Math.max(...Object.values(IMAGENS_LAYOUT).map((i) => i.bytesMax));

/** Os HTMLs do layout (MEDIUMTEXT) e o nome de cada um nas mensagens. */
const CAMPOS_HTML = [
  ['cabecalhoHtml', 'cabeçalho'],
  ['rodapeHtml', 'rodapé'],
  ['modeloCapaHtml', 'modelo de capa'],
] as const;
type CampoHtml = (typeof CAMPOS_HTML)[number][0];

/**
 * Teto de cada campo de texto do multipart: cabe um HTML do tamanho da
 * coluna (o PHP grava até o post_max_size, e a coluna aceita 16 MB) e um
 * byte a mais, para o servidor dizer "passa de 16 MB" em vez de gravar um
 * campo cortado (fid-08: com 4 MiB, um campo maior chegava cortado e só o
 * teto do Zod escondia isso).
 */
const BYTES_MAX_CAMPO = BYTES_MAX_MEDIUMTEXT + 1;
/** Soma dos campos de texto: os três HTMLs cheios e folga para o resto. */
const BYTES_MAX_CAMPOS = 3 * BYTES_MAX_CAMPO + 1024 * 1024;

/** O que o pacote do INSERT/UPDATE leva além dos valores (SQL, nomes das colunas, protocolo). */
const FOLGA_DO_PACOTE = 64 * 1024;

/** O max_allowed_packet da conexão (bytes): o maior pacote que o banco aceita numa consulta. */
async function maxAllowedPacket(db: Db): Promise<number> {
  // db.execute() do drizzle/mysql2 devolve [linhas, campos]
  const [linhas] = (await db.execute(sql`SELECT @@max_allowed_packet AS m`)) as unknown as [{ m: unknown }[]];
  const linha = linhas[0];
  const m = Number(linha?.m);
  return Number.isFinite(m) && m > 0 ? m : Number.MAX_SAFE_INTEGER;
}

interface FormularioLayout {
  campos: Record<string, string | string[]>;
  arquivos: Partial<Record<ImagemLayout, { bytes: Buffer; truncado: boolean }>>;
  /** Campos que passaram de BYTES_MAX_CAMPO (chegaram cortados). */
  cortados: Set<string>;
}

async function lerFormulario(req: FastifyRequest): Promise<FormularioLayout | null> {
  if (!req.isMultipart()) return null;
  const campos: Record<string, string | string[]> = {};
  const arquivos: FormularioLayout['arquivos'] = {};
  const cortados = new Set<string>();
  let bytesDosCampos = 0;
  for await (const parte of req.parts()) {
    if (parte.type === 'file') {
      const bytes = await parte.toBuffer();
      const campo = parte.fieldname as ImagemLayout;
      // Campo de arquivo vazio (nada escolhido) = não enviado, como o tmp_name vazio do PHP.
      if (CAMPOS_IMAGEM.includes(campo) && bytes.length > 0) {
        arquivos[campo] = { bytes, truncado: parte.file.truncated };
      }
    } else {
      const nome = parte.fieldname.replace(/\[\]$/, '');
      const valor = String(parte.value);
      if (parte.valueTruncated) cortados.add(nome);
      bytesDosCampos += Buffer.byteLength(valor);
      if (bytesDosCampos > BYTES_MAX_CAMPOS) return null;
      const atual = campos[nome];
      campos[nome] = atual === undefined ? valor : Array.isArray(atual) ? [...atual, valor] : [atual, valor];
    }
  }
  return { campos, arquivos, cortados };
}

export const rotasDeLayouts: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;

  await app.register(multipart, {
    throwFileSizeLimit: false,
    limits: {
      fileSize: BYTES_MAX_ARQUIVO + 1,
      files: 3,
      fields: 200,
      fieldSize: BYTES_MAX_CAMPO,
      parts: 210,
    },
  });

  // ---------------------------------------------------------------------
  // Lista (a=layouts)
  // ---------------------------------------------------------------------
  app.get(
    '/',
    { config: configDe('view'), schema: { response: { 200: ListaLayoutsResposta } } },
    async () => {
      // Sem os HTMLs e o CSS de cada layout (até 16 MB cada): só o que a tabela mostra.
      const linhas = await listaDeLayouts(db);
      return {
        itens: linhas.map((l) => ({
          id: l.id,
          nome: l.name,
          descricao: l.description,
          uso: l.kind,
          tamanhoPagina: l.pageSize,
          orientacao: l.orientation,
          margens: {
            superior: l.marginTop,
            direita: l.marginRight,
            inferior: l.marginBottom,
            esquerda: l.marginLeft,
          },
          padrao: l.isDefault,
          ativo: l.active,
          temFundo: !['', '0'].includes(l.backgroundPath ?? ''),
          temModeloCapa: temModeloDeCapa(l),
          documentos: Number(l.documentos),
        })),
      };
    },
  );

  app.get(
    '/:id/resumo',
    { config: configDe('view'), schema: { params: ParamId, response: { 200: ResumoLayout, ...erros } } },
    async (req, reply) => {
      // só o id e o nome: sem as partes HTML (até 16 MB cada, §21.6)
      const l = await acharLayoutLeve(db, req.params.id);
      return l ? { id: l.id, nome: l.name } : naoEncontrado(reply);
    },
  );

  // Pré-visualização da Administração (a=layout_preview, R97).
  app.get('/:id/previa', { config: configDe('view'), schema: { params: ParamId } }, async (req, reply) => {
    // §21.6: os tamanhos das partes antes da vaga; o layout inteiro só depois dela
    const leve = await acharLayoutLeve(db, req.params.id);
    if (!leve) return naoEncontrado(reply);
    const ctx = autenticado(req);
    const nonce = novoNonce();
    const chave = `pessoa:${ctx.usuario.id}`;
    try {
      // v3-carga_pdf-03: as partes do layout (até 16 MB cada) disputam a vaga de documento grande.
      const reservado = await reservarCarga(req, reply, chave, bytesDasPartes(leve));
      const l = await acharLayout(db, leve.id);
      if (!l) return naoEncontrado(reply);
      const amb = await ambienteDoPapel(app.deps, ctx.sessao.hospitalId, { nonce });
      // item 26: as partes HTML do layout pelo cache de sanitizados
      const comPartes = await layoutComPartesSanitizadas(app.cargaDocumentos.cache, l);
      const opcoes = amostraDaAdministracao(comPartes, ctx.usuario.name);
      // Medido antes de montar, com as variáveis do layout (v3-carga_pdf-01).
      return enviarPapel(reply, config, await papelDaTela(req, reply, chave, opcoes, amb, reservado), nonce);
    } catch (e) {
      if (e instanceof Recusa) return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
      throw e;
    }
  });

  // ---------------------------------------------------------------------
  // Formulário (a=layout_form&id)
  // ---------------------------------------------------------------------
  app.get(
    '/:id',
    { config: configDe('edit'), schema: { params: ParamId, response: { 200: LayoutParaEdicao, ...erros } } },
    async (req, reply) => {
      const l = await acharLayout(db, req.params.id);
      if (!l) return naoEncontrado(reply);
      const url = (c: string | null) => (c && c !== '0' ? urlDoLegado(config, c) : null);
      return {
        id: l.id,
        nome: l.name,
        descricao: l.description ?? '',
        uso: l.kind,
        tamanhoPagina: l.pageSize,
        orientacao: l.orientation,
        margemSuperior: l.marginTop,
        margemDireita: l.marginRight,
        margemInferior: l.marginBottom,
        margemEsquerda: l.marginLeft,
        cabecalhoHtml: l.headerHtml ?? '',
        rodapeHtml: l.footerHtml ?? '',
        alturaCabecalho: l.headerHeight,
        alturaRodape: l.footerHeight,
        modeloCapaHtml: l.coverHtml ?? '',
        cssAdicional: l.customCss ?? '',
        fontes: fontesDo(l),
        tamanhosFonte: tamanhosDo(l),
        fontePadrao: l.defaultFont ?? '',
        tamanhoFontePadrao: l.defaultFontSize ?? '',
        logoUrl: url(l.logoPath),
        fundoUrl: url(l.backgroundPath),
        fundoCapaUrl: url(l.coverBackgroundPath),
        padrao: l.isDefault,
        ativo: l.active,
        cssSeraFiltrado: cssDoLayoutSeraFiltrado(l.customCss ?? ''),
        avisosDeFaixa: avisosDeFaixaDo(await layoutComPartesSanitizadas(app.cargaDocumentos.cache, l)),
      };
    },
  );

  // ---------------------------------------------------------------------
  // Gravação (a=layout_save) — normalização de admin_layouts.php:365-454
  // ---------------------------------------------------------------------
  async function gravar(req: FastifyRequest, reply: FastifyReply, id: number | null) {
    const ctx = autenticado(req);
    const form = await lerFormulario(req);
    // fid-08: um HTML maior que a coluna chega cortado pelo multipart; nunca
    // gravar o campo cortado — a recusa diz qual campo passou.
    for (const [campo, rotulo] of CAMPOS_HTML) {
      if (form?.cortados.has(campo)) {
        return reply.code(422).send({ erro: 'validacao', mensagem: MENSAGENS_LAYOUTS.htmlGrande(rotulo) });
      }
    }
    const lidos = form ? SalvarLayoutCampos.safeParse(form.campos) : null;
    if (!form || !lidos?.success) {
      return reply.code(400).send({ erro: 'validacao', mensagem: 'Dados inválidos na requisição.' });
    }
    const c = lidos.data;

    const nome = trimPhp(c.nome ?? '');
    if (nome === '')
      return reply.code(422).send({ erro: 'validacao', mensagem: MENSAGENS_LAYOUTS.informeNome });
    if (id !== null && !(await acharLayout(db, id))) return naoEncontrado(reply);

    // fonts[] e "outras fontes": só letras, números, espaço e hífen, aparadas,
    // sem vazias nem "0" (array_filter), únicas (DocLayout::cleanFontName).
    const fontes = [
      ...new Set(c.fontes.map((f) => nomeDeFonteLimpo(f)).filter((f) => f !== '' && f !== '0')),
    ];
    for (const bruta of (c.fontesExtras ?? '').split(',')) {
      const f = nomeDeFonteLimpo(bruta);
      if (f !== '' && !fontes.includes(f)) fontes.push(f);
    }
    // font_sizes[]: [0-9a-z.] em minúsculas, sem vazios nem "0", únicos, em ordem numérica
    const tamanhos = [
      ...new Set(
        c.tamanhosFonte
          .map((t) => minusculasAscii(trimPhp(t)).replace(/[^0-9a-z.]/g, ''))
          .filter((t) => t !== '' && t !== '0'),
      ),
    ].sort((a, b) => floatPhp(a) - floatPhp(b));

    // CSS adicional: gravado já filtrado (o papel filtra de novo na saída).
    const cssDigitado = trimPhp(c.cssAdicional ?? '');
    const cssLimpo = sanitizarCssDoLayout(cssDigitado);

    // Cabeçalho, rodapé e modelo de capa: sanitizados (com o teto de nós,
    // seg-08) e conferidos em bytes contra a coluna (fid-08), com mensagem.
    const htmls = {} as Record<CampoHtml, string>;
    for (const [campo, rotulo] of CAMPOS_HTML) {
      try {
        htmls[campo] = sanitizarHtml(c[campo] ?? '');
      } catch (erro) {
        if (!(erro instanceof HtmlPesadoDemais)) throw erro;
        return reply
          .code(422)
          .send({ erro: 'validacao', mensagem: MENSAGENS_LAYOUTS.htmlDenso(rotulo, erro.teto) });
      }
      if (Buffer.byteLength(htmls[campo]) > BYTES_MAX_MEDIUMTEXT) {
        return reply.code(422).send({ erro: 'validacao', mensagem: MENSAGENS_LAYOUTS.htmlGrande(rotulo) });
      }
    }

    const opcional = (v: string) => (v !== '' && v !== '0' ? v : null); // o "?:" do PHP
    const margem = (v: string | undefined, padrao: number) =>
      Math.max(0, Math.min(LIMITES_LAYOUT.margemMaxMm, v === undefined ? padrao : inteiroPhp(v)));
    const altura = (v: string | undefined) =>
      Math.max(0, Math.min(LIMITES_LAYOUT.alturaCabecalhoRodapeMaxMm, v === undefined ? 0 : inteiroPhp(v)));
    const p = LIMITES_LAYOUT.margensPadrao;
    const dados = {
      name: nome,
      description: opcional(trimPhp(c.descricao ?? '')),
      kind: (['both', 'page', 'cover'] as const).find((k) => k === c.uso) ?? 'both',
      // Object.hasOwn, e não o operador "in": o "in" percorre o protótipo, e
      // "toString", "valueOf" ou "__proto__" iam para o banco como vieram (o
      // PHP grava A4: in_array estrito sobre as chaves de pageSizes()).
      pageSize:
        c.tamanhoPagina !== undefined && Object.hasOwn(TAMANHOS_PAGINA, c.tamanhoPagina)
          ? c.tamanhoPagina
          : 'A4',
      orientation: c.orientacao === 'landscape' ? ('landscape' as const) : ('portrait' as const),
      marginTop: margem(c.margemSuperior, p.superior),
      marginRight: margem(c.margemDireita, p.direita),
      marginBottom: margem(c.margemInferior, p.inferior),
      marginLeft: margem(c.margemEsquerda, p.esquerda),
      headerHtml: opcional(htmls.cabecalhoHtml),
      footerHtml: opcional(htmls.rodapeHtml),
      headerHeight: altura(c.alturaCabecalho),
      footerHeight: altura(c.alturaRodape),
      coverHtml: opcional(htmls.modeloCapaHtml),
      customCss: opcional(cssLimpo),
      fonts: fontes.length ? jsonComoPhp(fontes) : null,
      fontSizes: tamanhos.length ? jsonComoPhp(tamanhos) : null,
      defaultFont: opcional(nomeDeFonteLimpo(c.fontePadrao ?? '')),
      defaultFontSize: opcional(
        minusculasAscii(trimPhp(c.tamanhoFontePadrao ?? '')).replace(/[^0-9a-z.]/g, ''),
      ),
      isDefault: marcadoPhp(c.padrao),
      active: marcadoPhp(c.ativo),
    };

    // §21.6, sondas ao vivo: a linha inteira vai ao banco num pacote só; acima
    // do max_allowed_packet (16 MB no MariaDB local, 64 MB no VPS) a conexão
    // caía no meio da transação e a gravação dava 500. Recusa antes, com
    // mensagem, sem gravar imagem nenhuma.
    let bytesDaLinha = 0;
    for (const v of Object.values(dados))
      bytesDaLinha += typeof v === 'string' ? Buffer.byteLength(v, 'utf8') : 8;
    const pacoteMax = await maxAllowedPacket(db);
    if (bytesDaLinha + FOLGA_DO_PACOTE > pacoteMax) {
      req.log.warn({ bytes: bytesDaLinha, pacoteMax }, 'layout recusado: maior que o pacote do banco');
      return reply.code(422).send({
        erro: 'validacao',
        mensagem: MENSAGENS_LAYOUTS.layoutGrandeParaOBanco(Math.floor(pacoteMax / 1048576)),
      });
    }

    // Imagens: logo → fundo → fundo da capa; para no primeiro erro (tipo pelo conteúdo, depois tamanho).
    const aceitas: Partial<Record<ImagemLayout, TipoImagem>> = {};
    for (const campo of CAMPOS_IMAGEM) {
      const arq = form.arquivos[campo];
      if (!arq) continue;
      const regra = IMAGENS_LAYOUT[campo];
      const tipo = tipoPelosBytes(arq.bytes);
      if (!tipo || !(regra.tipos as readonly string[]).includes(tipo)) {
        const tipos = [...new Set(regra.tipos.map((t) => t.toUpperCase()))].join('/');
        return reply
          .code(422)
          .send({ erro: 'validacao', mensagem: MENSAGENS_LAYOUTS.imagemInvalida(regra.campoPhp, tipos) });
      }
      if (arq.truncado || arq.bytes.length > regra.bytesMax) {
        return reply.code(422).send({
          erro: 'validacao',
          mensagem: MENSAGENS_LAYOUTS.imagemGrande(regra.campoPhp, Math.round(regra.bytesMax / 1048576)),
        });
      }
      aceitas[campo] = tipo;
    }
    const caminhos: Partial<Record<'logoPath' | 'backgroundPath' | 'coverBackgroundPath', string | null>> =
      {};
    for (const campo of CAMPOS_IMAGEM) {
      const tipo = aceitas[campo];
      let caminho: string | null = null;
      if (tipo) {
        try {
          caminho = await gravarImagemLayout(
            config,
            IMAGENS_LAYOUT[campo].campoPhp,
            tipo,
            form.arquivos[campo]!.bytes,
          );
        } catch (erro) {
          req.log.error({ err: erro }, 'falha ao gravar imagem do layout');
          return reply.code(422).send({ erro: 'validacao', mensagem: MENSAGENS_LAYOUTS.falhaAoSalvarImagem });
        }
      }
      // "remover" grava NULL; o arquivo antigo não é apagado (como no PHP).
      if (caminho !== null || marcadoPhp(c[REMOVER_IMAGEM[campo]])) caminhos[COLUNA_IMAGEM[campo]] = caminho;
    }

    const novoId = await db.transaction(async (tx) => {
      // Padrão único (R94).
      if (dados.isDefault) await tx.update(intraLayouts).set({ isDefault: false });
      if (id !== null) {
        await tx
          .update(intraLayouts)
          .set({ ...dados, ...caminhos })
          .where(eq(intraLayouts.id, id));
        return id;
      }
      const [r] = await tx.insert(intraLayouts).values({ ...dados, ...caminhos, createdBy: ctx.usuario.id });
      return r.insertId;
    });
    // item 26: as partes sanitizadas guardadas deste layout saem do cache e a
    // geração troca (uma sanitização da versão anterior ainda em curso fica
    // numa chave que ninguém mais pede); a chave também tem um resumo do texto
    // cru, que pega a gravação pelo PHP no mesmo segundo (layoutComPartesSanitizadas)
    app.cargaDocumentos.cache.esquecer(grupoDoLayout(novoId));
    await ctx.auditar(id !== null ? 'layout.update' : 'layout.create', 'intra_layouts', novoId, {
      name: nome,
    });
    const cssFiltrado = cssLimpo !== cssDigitado;
    // as partes acabaram de ser sanitizadas acima: a conta da faixa não sanitiza de novo
    const avisosDeFaixa = avisosDeFaixaDo({
      ...dados,
      partesSanitizadas: {
        headerHtml: dados.headerHtml ?? '',
        footerHtml: dados.footerHtml ?? '',
        coverHtml: dados.coverHtml ?? '',
      },
    });
    const mensagem = cssFiltrado ? MENSAGENS_LAYOUTS.salvoComCssFiltrado : MENSAGENS_LAYOUTS.salvo;
    return {
      id: novoId,
      // D26: o PHP grava sem aviso; aqui a gravação é a mesma e o aviso (layout
      // sem os 40 mm de corpo) vai junto.
      mensagem: [mensagem, ...avisosDeFaixa].join(' '),
      cssFiltrado,
      avisosDeFaixa,
    };
  }

  app.post(
    '/',
    {
      config: configDe('create'),
      // vaga de documento grande antes de ler o corpo (seg-08)
      onRequest: reservarGravacaoGrande,
      schema: { response: { 200: SalvarLayoutResposta, ...erros } },
    },
    async (req, reply) => gravar(req, reply, null),
  );

  app.put(
    '/:id',
    {
      config: configDe('edit'),
      onRequest: reservarGravacaoGrande,
      schema: { params: ParamId, response: { 200: SalvarLayoutResposta, ...erros } },
    },
    async (req, reply) => gravar(req, reply, req.params.id),
  );

  // ---------------------------------------------------------------------
  // Exclusão (a=layout_delete) — em uso nas páginas → desativa
  // ---------------------------------------------------------------------
  app.delete(
    '/:id',
    {
      config: configDe('delete'),
      schema: { params: ParamId, response: { 200: ExclusaoLayoutResposta, ...erros } },
    },
    async (req) => {
      const id = req.params.id;
      let usados = 0;
      for (const tabela of ['intra_documents', 'doc_documents']) {
        try {
          const [linhas] = (await db.execute(
            sql`SELECT COUNT(*) AS n FROM ${sql.identifier(tabela)} WHERE layout_id = ${id}`,
          )) as unknown as [{ n: number }[]];
          usados += Number(linhas[0]?.n ?? 0);
        } catch (erro) {
          // Tabela ausente (módulo não instalado): ignorada, como no PHP. Só
          // ela: permissão negada não pode virar "ninguém usa" e apagar um
          // layout em uso (nucleo/errosBanco.ts).
          if (!tabelaAusente(erro)) throw erro;
        }
      }
      let r: { resultado: 'excluido' | 'desativado'; mensagem: string };
      if (usados > 0) {
        await db.update(intraLayouts).set({ active: false, isDefault: false }).where(eq(intraLayouts.id, id));
        r = { resultado: 'desativado', mensagem: MENSAGENS_LAYOUTS.desativadoEmUso };
      } else {
        // Também quando o id não existia: o PHP responde "Layout excluído." do mesmo jeito.
        await db.delete(intraLayouts).where(eq(intraLayouts.id, id));
        r = { resultado: 'excluido', mensagem: MENSAGENS_LAYOUTS.excluido };
      }
      app.cargaDocumentos.cache.esquecer(grupoDoLayout(id));
      await autenticado(req).auditar('layout.delete', 'intra_layouts', id, null);
      return r;
    },
  );
};
