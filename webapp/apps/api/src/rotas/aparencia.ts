/**
 * Administração › Aparência (docs/porte-aparencia.md §3.1; porte de
 * core/controllers/admin_appearance.php): a tela inteira, a gravação, as
 * imagens, restaurar, exportar e importar, os temas salvos, a identidade por
 * unidade e a galeria de superfícies.
 *
 * Toda rota exige o ADMINISTRADOR GLOBAL (users.is_admin, o
 * Auth::requireGlobalAdmin do PHP, AP32/AP64) e audita com o módulo `admin`
 * (XA7). O CSRF, a origem e a sessão vêm do contexto autenticado. Os textos
 * das respostas são os do PHP (Aparencia.MENSAGENS_APARENCIA).
 *
 * Nada aqui grava notificação, manda e-mail ou cria rotina: a área não tem
 * nenhuma no PHP (AP66). O log não leva nome de pessoa nem conteúdo.
 */
import multipart from '@fastify/multipart';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { Aparencia, ErroApi, OkResposta } from '@unificar/shared';
import { autenticado } from '../contextos/autenticado';
import {
  PedidoRecusado,
  contarBytesDoPedido,
  criarPastaCompartilhada,
  lerFormularioEmFluxo,
  pedidoGrandeDemais,
} from '../nucleo/arquivos';
import { tabelaAusente } from '../nucleo/errosBanco';
import { fontesDeImagem } from '../nucleo/documentos/pagina';
import { baseAbsolutaDosUploads, baseDosUploads } from '../nucleo/uploads';
import { cssLivre } from '../nucleo/aparencia/folhas';
import {
  FILTROS,
  GravacaoRecusada,
  arquivoExportado,
  avisosDeContraste,
  avisosDeCor,
  avisosDoCss,
  comTravaDaMarca,
  dePara,
  deParaQueCabe,
  gravarChave,
  muralComImagemDeFora,
  restaurar,
  salvarValores,
  valoresDoArquivoDeTema,
  type DePara,
} from '../nucleo/aparencia/gravacao';
import {
  apagarImagem,
  apagarTemporariosEsquecidos,
  gravarImagem,
  pastaDasImagens,
} from '../nucleo/aparencia/imagens';
import { lerMarca, multiUnidade, nomeDe, urlDaImagem } from '../nucleo/aparencia/marca';
import {
  aplicarTema,
  excluirTema,
  listarTemas,
  salvarTema,
  semearTemasProntos,
  temaEmUsoDe,
  temasDisponiveis,
  valoresParaAmostra,
} from '../nucleo/aparencia/temas';
import { listaDeUnidades, salvarUnidade, unidadeAtiva } from '../nucleo/aparencia/unidades';
import { ADMIN_GLOBAL } from '../tipos';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;

const daAparencia = { perm: ADMIN_GLOBAL, modulo: 'admin' } as const;
const erros = { 400: ErroApi, 403: ErroApi, 404: ErroApi, 413: ErroApi, 422: ErroApi, 503: ErroApi } as const;

const ParamCampo = z.object({ campo: z.string().max(40) });

/** O teto de um envio de imagem: o arquivo (2 MB) e folga para o envelope multipart. */
const TETO_PEDIDO_IMAGEM = A.LIMITES.imagemBytes + 64 * 1024;
/** O teto do arquivo de tema (256 KB) e a folga do envelope. */
const TETO_PEDIDO_TEMA = A.LIMITES.arquivoTemaBytes + 64 * 1024;

/** O limite de envio que a tela mostra (AP35): o teto do app, com uma casa e vírgula. */
const LIMITE_DE_ENVIO = `${A.umaCasaComVirgula(A.LIMITES.imagemBytes / 1048576)} MB`;

/** O teto do formulário da Aparência, como a mensagem o mostra (fid1-01). */
const LIMITE_DO_FORMULARIO = `${A.umaCasaComVirgula(A.LIMITES.corpoGravacaoBytes / 1048576)} MB`;

function recusa(reply: FastifyReply, status: number, mensagem: string, erro = 'validacao') {
  return reply.code(status).send({ erro, mensagem });
}

export const rotasDaAparencia: FastifyPluginAsyncZod = async (app) => {
  const { config, banco } = app.deps;
  const { db } = banco;

  // Um arquivo por pedido (imagem até 2 MB ou tema até 256 KB); acima, descartado.
  await app.register(multipart, {
    throwFileSizeLimit: false,
    limits: { fileSize: A.LIMITES.imagemBytes + 1, files: 1, fields: 4, fieldSize: 1024, parts: 6 },
  });

  // carga1-07 e carga2-04: as sobras de envio de um processo que morreu saem
  // ao subir, todas — antes do listen nenhum envio está em andamento.
  app.addHook('onReady', async () => {
    await apagarTemporariosEsquecidos(config, Date.now(), true);
  });

  /** Auditoria do de/para (branding.save), já cortado para caber (XA8). */
  async function auditarDePara(req: FastifyRequest, d: DePara | null, textoSemMudanca: string) {
    const ctx = autenticado(req);
    await ctx.auditar('branding.save', 'settings', null, d ? { ...deParaQueCabe(d) } : textoSemMudanca);
  }

  /** O tratamento comum das recusas das gravações. */
  async function gravando<T>(reply: FastifyReply, fazer: () => Promise<T>): Promise<T | FastifyReply> {
    try {
      return await fazer();
    } catch (e) {
      if (e instanceof GravacaoRecusada) return recusa(reply, e.status, e.message);
      throw e;
    }
  }

  // ---------------------------------------------------------------------
  // A tela (CA:202-894): valores do PORTAL (XA9), imagens, avisos
  // ---------------------------------------------------------------------
  app.get('/', { config: daAparencia, schema: { response: { 200: A.TelaAparencia } } }, async () => {
    const { valores, orgName } = await lerMarca(db, null);
    const imagem = (k: Aparencia.CampoImagemMarca) => {
      const url = urlDaImagem(config, valores[k]);
      return url ? { caminho: valores[k], url } : null;
    };
    return {
      valores,
      nomeResolvido: nomeDe(valores, orgName, config.APP_NAME),
      imagens: {
        logo: imagem('logo'),
        logo_light: imagem('logo_light'),
        favicon: imagem('favicon'),
        login_bg: imagem('login_bg'),
      },
      limiteDeEnvio: LIMITE_DE_ENVIO,
      avisosDeContraste: avisosDeContraste(valores),
      cssFiltradoAoServir: cssLivre(valores.custom_css).filtradoAoServir,
      multiUnidade: await multiUnidade(db),
      baseUploads: baseDosUploads(config),
    };
  });

  // ---------------------------------------------------------------------
  // Salvar (op=save, CA:124-160)
  // ---------------------------------------------------------------------
  /** As pastas de onde a CSP deixa carregar imagem (servidor.ts): o mural fora delas avisa (seg1-03). */
  const imagensPermitidas = [
    ...fontesDeImagem(config),
    `${baseAbsolutaDosUploads(config)}/branding/`,
    `${config.origem}${config.BASE_PATH}/icones/`,
    `${config.origem}${config.BASE_PATH}/assets/`,
  ];
  const paginaDoInicio = `${config.origem}${config.BASE_PATH}/`;

  app.put(
    '/',
    {
      config: daAparencia,
      bodyLimit: A.LIMITES.corpoGravacaoBytes,
      // fid1-01: acima do teto, a recusa diz por quê (o padrão dizia só
      // "Requisição inválida."); o PHP cortava o CSS e o mural e gravava o
      // resto, o que o app também faz até 1 MB.
      onRequest: async (req, reply) => {
        if (pedidoGrandeDemais(req, A.LIMITES.corpoGravacaoBytes)) {
          return recusa(reply, 413, M.formularioGrande(LIMITE_DO_FORMULARIO), 'grande');
        }
      },
      schema: { body: A.GravarAparencia, response: { 200: A.ResultadoGravacao, ...erros } },
    },
    async (req, reply) =>
      gravando(reply, async () => {
        const entrada = req.body as Record<string, string | undefined>;
        const { antes, depois } = await comTravaDaMarca(banco, (tx) => salvarValores(tx, config, entrada));
        await auditarDePara(req, dePara(antes, depois), M.semAlteracoes);
        const avisos = [
          ...avisosDoCss(entrada.custom_css, depois.custom_css),
          ...avisosDeCor(entrada),
          ...(entrada.home_message !== undefined &&
          muralComImagemDeFora(depois.home_message, imagensPermitidas, paginaDoInicio)
            ? [M.muralImagemDeFora]
            : []),
        ];
        return { avisos, mensagem: avisos.length ? M.salvaMas(avisos) : M.salva };
      }),
  );

  // ---------------------------------------------------------------------
  // Imagens (envio e remoção, CA:105-122; Branding::uploadImage/deleteImage)
  // ---------------------------------------------------------------------
  const campoValido = (c: string): c is Aparencia.CampoImagemMarca =>
    (A.CAMPOS_IMAGEM as readonly string[]).includes(c);

  app.post(
    '/imagens/:campo',
    {
      config: daAparencia,
      bodyLimit: TETO_PEDIDO_IMAGEM,
      schema: { params: ParamCampo, response: { 200: A.ResultadoImagem, ...erros } },
    },
    async (req, reply) => {
      const { campo } = req.params;
      if (!campoValido(campo)) return recusa(reply, 422, M.imagemCampoDesconhecido);
      if (!req.isMultipart()) return recusa(reply, 400, M.imagemFalhou);
      // fid1-04: acima do teto do pedido o arquivo passa de 2 MB com certeza
      // (o envelope multipart é pequeno): o texto do PHP de produção, que
      // recebe o arquivo (post_max_size de 55 MB) e recusa no uploadImage.
      if (pedidoGrandeDemais(req, TETO_PEDIDO_IMAGEM)) {
        return recusa(reply, 413, M.imagemGrande, 'grande');
      }
      contarBytesDoPedido(req, TETO_PEDIDO_IMAGEM);
      const pasta = pastaDasImagens(config);
      if (!pasta) return recusa(reply, 500, M.pastaImagens, 'sem_pasta');
      try {
        await criarPastaCompartilhada(pasta);
      } catch {
        return recusa(reply, 500, M.pastaImagens, 'sem_pasta');
      }
      await apagarTemporariosEsquecidos(config);
      let form;
      try {
        form = await lerFormularioEmFluxo(req, pasta, {
          campoArquivo: 'arquivo',
          camposAceitos: new Set(),
          mensagens: { semPasta: M.pastaImagens, pedidoGrande: M.imagemGrande },
        });
      } catch (e) {
        if (e instanceof PedidoRecusado) return recusa(reply, e.status, e.message, e.codigo);
        throw e;
      }
      // Acima do teto do arquivo: o parser descartou (o UPLOAD_ERR_INI_SIZE do PHP).
      if (form.descartado) return recusa(reply, 413, M.imagemGrande, 'grande');
      // Sem arquivo: nada a fazer (UPLOAD_ERR_NO_FILE no PHP devolve "ok").
      if (!form.arquivo) {
        const { valores } = await lerMarca(db, null);
        const url = urlDaImagem(config, valores[campo]);
        return { campo, imagem: url ? { caminho: valores[campo], url } : null };
      }
      const gravada = await gravarImagem(config, campo, form.arquivo.temporario, form.arquivo.bytes);
      if (!gravada.ok) return recusa(reply, gravada.status, gravada.mensagem);
      let anterior: string;
      try {
        anterior = await comTravaDaMarca(banco, async (tx) => {
          const { gravadas } = await lerMarca(tx, null);
          const antes = gravadas.get(`${A.SETTINGS_MARCA.prefixo}${campo}`) ?? '';
          await gravarChave(tx, config, `${A.SETTINGS_MARCA.prefixo}${campo}`, gravada.caminho);
          return antes;
        });
      } catch (e) {
        await apagarImagem(config, gravada.caminho);
        throw e;
      }
      // A anterior só sai depois do commit (o PHP apagava antes de gravar a chave).
      if (anterior !== gravada.caminho) await apagarImagem(config, anterior);
      // XA20: o envio é um pedido próprio, auditado como branding.save com o
      // de/para da imagem (no PHP o "antes" era lido depois do envio e a linha
      // dizia "sem alterações").
      await auditarDePara(
        req,
        { alterados: [campo], valores: { [campo]: { de: anterior, para: gravada.caminho } } },
        M.semAlteracoes,
      );
      return { campo, imagem: { caminho: gravada.caminho, url: urlDaImagem(config, gravada.caminho) ?? '' } };
    },
  );

  app.delete(
    '/imagens/:campo',
    { config: daAparencia, schema: { params: ParamCampo, response: { 200: A.ResultadoImagem, ...erros } } },
    async (req, reply) => {
      const { campo } = req.params;
      if (!campoValido(campo)) return recusa(reply, 422, M.imagemCampoDesconhecido);
      const anterior = await comTravaDaMarca(banco, async (tx) => {
        const { gravadas } = await lerMarca(tx, null);
        const antes = gravadas.get(`${A.SETTINGS_MARCA.prefixo}${campo}`) ?? '';
        await gravarChave(tx, config, `${A.SETTINGS_MARCA.prefixo}${campo}`, null);
        return antes;
      });
      await apagarImagem(config, anterior);
      // XA20: a remoção também é auditada com o de/para.
      if (anterior !== '') {
        await auditarDePara(
          req,
          { alterados: [campo], valores: { [campo]: { de: anterior, para: '' } } },
          M.semAlteracoes,
        );
      }
      return { campo, imagem: null };
    },
  );

  // ---------------------------------------------------------------------
  // Restaurar (op=reset, CA:93-98)
  // ---------------------------------------------------------------------
  app.post(
    '/restaurar',
    { config: daAparencia, schema: { body: A.RestaurarAparencia, response: { 200: OkResposta, ...erros } } },
    async (req, reply) =>
      gravando(reply, async () => {
        const manter = req.body.manterImagens;
        const { apagar } = await comTravaDaMarca(banco, (tx) => restaurar(tx, config, manter));
        for (const nome of apagar) await apagarImagem(config, `${A.PASTA_IMAGENS}/${nome}`);
        await autenticado(req).auditar('branding.reset', 'settings', null, M.restauradaAuditoria);
        return { ok: true as const };
      }),
  );

  // ---------------------------------------------------------------------
  // Exportar (appearance_export, CA:942-960)
  // ---------------------------------------------------------------------
  app.get('/exportar', { config: daAparencia }, async (_req, reply) => {
    const { valores, orgName } = await lerMarca(db, null);
    const arquivo = arquivoExportado(valores, orgName, config.APP_NAME);
    return reply
      .type('application/json; charset=utf-8')
      .header('content-disposition', `attachment; filename="${arquivo.nome}"`)
      .send(arquivo.conteudo);
  });

  // ---------------------------------------------------------------------
  // Importar (op=import, CA:170-199)
  // ---------------------------------------------------------------------
  app.post(
    '/importar',
    { config: daAparencia, bodyLimit: TETO_PEDIDO_TEMA, schema: { response: { 200: OkResposta, ...erros } } },
    async (req, reply) => {
      if (!req.isMultipart()) return recusa(reply, 400, M.importarSemArquivo);
      if (pedidoGrandeDemais(req, TETO_PEDIDO_TEMA)) return recusa(reply, 413, M.importarInvalido, 'grande');
      let conteudo: Buffer | null = null;
      let grande = false;
      try {
        for await (const parte of req.parts()) {
          if (parte.type !== 'file') continue;
          const b = await parte.toBuffer();
          if (parte.fieldname !== 'theme_file' || conteudo !== null) continue;
          if (parte.file.truncated || b.length > A.LIMITES.arquivoTemaBytes) grande = true;
          else if ((parte.filename ?? '') !== '') conteudo = b;
        }
      } catch (e) {
        const codigo = (e as { code?: string }).code;
        if (
          codigo === 'FST_REQ_FILE_TOO_LARGE' ||
          codigo === 'FST_FILES_LIMIT' ||
          codigo === 'FST_PARTS_LIMIT'
        ) {
          return recusa(reply, 413, M.importarInvalido, 'grande');
        }
        throw e;
      }
      if (grande) return recusa(reply, 422, M.importarInvalido);
      if (conteudo === null) return recusa(reply, 422, M.importarSemArquivo);
      const valores = valoresDoArquivoDeTema(conteudo);
      if (!valores) return recusa(reply, 422, M.importarNaoJson);
      return gravando(reply, async () => {
        await comTravaDaMarca(banco, (tx) => salvarValores(tx, config, valores));
        await autenticado(req).auditar('branding.import', 'settings', null, M.importadoAuditoria);
        return { ok: true as const };
      });
    },
  );

  // ---------------------------------------------------------------------
  // Temas salvos (AP48–AP54)
  // ---------------------------------------------------------------------
  app.get('/temas', { config: daAparencia, schema: { response: { 200: A.ListaTemas } } }, async () => {
    if (!(await temasDisponiveis(db))) return { disponivel: false, proprios: [], retornos: [] };
    await semearTemasProntos(db);
    const { gravadas } = await lerMarca(db, null);
    return listarTemas(db, temaEmUsoDe(gravadas));
  });

  app.post(
    '/temas',
    { config: daAparencia, schema: { body: A.NovoTema, response: { 200: A.TemaCriado, ...erros } } },
    async (req, reply) => {
      if (!(await temasDisponiveis(db))) return recusa(reply, 422, M.temaNaoSalvo);
      const { valores } = await lerMarca(db, null);
      const r = await salvarTema(db, {
        nome: req.body.nome,
        descricao: req.body.descricao ?? '',
        retorno: false,
        autor: autenticado(req).usuario.id,
        valores,
      });
      if (r.id === 0) return recusa(reply, 422, M.temaNaoSalvo);
      return { id: r.id, nome: r.nome };
    },
  );

  app.post(
    '/temas/:id/aplicar',
    {
      config: daAparencia,
      schema: { params: A.ParamIdTema, response: { 200: A.TemaAplicado, ...erros } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      if (!(await temasDisponiveis(db))) return recusa(reply, 404, M.temaNaoEncontrado, 'nao_encontrado');
      const r = await gravando(reply, () =>
        comTravaDaMarca(banco, (tx) => aplicarTema(tx, config, req.params.id, ctx.usuario.id)),
      );
      if (!('ok' in r)) return r;
      if (!r.ok) {
        return r.erro === 'nao_encontrado'
          ? recusa(reply, 404, M.temaNaoEncontrado, 'nao_encontrado')
          : recusa(reply, 422, M.temaVazio);
      }
      await ctx.auditar('appearance.theme_apply', 'brand_themes', String(req.params.id), { tema: r.nome });
      return { retornoId: r.retornoId };
    },
  );

  app.delete(
    '/temas/:id',
    { config: daAparencia, schema: { params: A.ParamIdTema, response: { 200: OkResposta, ...erros } } },
    async (req, reply) => {
      let apagou = false;
      try {
        apagou = await excluirTema(db, req.params.id);
      } catch (e) {
        if (!tabelaAusente(e)) throw e;
      }
      if (!apagou) return recusa(reply, 404, M.temaNaoEncontrado, 'nao_encontrado');
      await autenticado(req).auditar('appearance.theme_delete', 'brand_themes', String(req.params.id));
      return { ok: true as const };
    },
  );

  app.get(
    '/temas/:id/valores',
    { config: daAparencia, schema: { params: A.ParamIdTema, response: { 200: A.ValoresTema, ...erros } } },
    async (req, reply) => {
      const { valores } = await lerMarca(db, null);
      let tema: Awaited<ReturnType<typeof valoresParaAmostra>> = null;
      try {
        tema = await valoresParaAmostra(db, req.params.id, valores, FILTROS);
      } catch (e) {
        if (!tabelaAusente(e)) throw e;
      }
      // XA10: o PHP dava 500 (PDA3); aqui, 404 com o texto que ele pretendia.
      if (!tema) return recusa(reply, 404, M.temaNaoEncontrado, 'nao_encontrado');
      return tema;
    },
  );

  // ---------------------------------------------------------------------
  // Identidade por unidade (AP60, AP61)
  // ---------------------------------------------------------------------
  app.get('/unidades', { config: daAparencia, schema: { response: { 200: A.ListaUnidades } } }, async () =>
    listaDeUnidades(db),
  );

  app.put(
    '/unidades/:id',
    {
      config: daAparencia,
      schema: { params: A.ParamIdUnidade, body: A.GravarUnidade, response: { 200: OkResposta, ...erros } },
    },
    async (req, reply) => {
      // XA12: unidade que não está ativa não grava chaves órfãs (PDA7).
      if (!(await unidadeAtiva(db, req.params.id))) {
        return recusa(reply, 404, M.unidadeInvalida, 'nao_encontrado');
      }
      return gravando(reply, async () => {
        await comTravaDaMarca(banco, (tx) => salvarUnidade(tx, config, req.params.id, req.body));
        await autenticado(req).auditar('appearance.unit_save', 'doc_hospitals', String(req.params.id));
        return { ok: true as const };
      });
    },
  );

  // ---------------------------------------------------------------------
  // Galeria de superfícies (surfaces, AP62): as cores em uso e o contraste.
  // fid1-05: com a sobreposição da unidade da SESSÃO, a mesma do
  // marca-sessao.css que pinta a página (V/surfaces.php usa Branding::get,
  // que já vem com a unidade); antes o cartão mostrava a cor do portal e os
  // botões, a da unidade. A galeria só lê: XA9 (o portal) é das gravações.
  // ---------------------------------------------------------------------
  app.get('/galeria', { config: daAparencia, schema: { response: { 200: A.Galeria } } }, async (req) => {
    const { valores } = await lerMarca(db, autenticado(req).sessao.hospitalId);
    const rotulos = {
      primary: 'Primária',
      accent: 'Destaque',
      success: 'Sucesso',
      warning: 'Alerta',
      danger: 'Erro',
      info: 'Informação',
    } as const;
    return {
      cores: (Object.keys(rotulos) as (keyof typeof rotulos)[]).map((chave) => {
        const cor = A.cor(valores[chave], '#cccccc');
        const textoSobre = A.corDeTexto(cor);
        return {
          chave,
          rotulo: rotulos[chave],
          cor,
          textoSobre,
          sobreEla: A.relatorioDeContraste(textoSobre, cor),
          noFundo: A.relatorioDeContraste(cor, valores.body_bg),
        };
      }),
    };
  });
};
