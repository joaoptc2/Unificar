/**
 * Brindes e resgates por pontos, parte (d) (docs/porte-rh-parte-d.md
 * RHD29-RHD37; C/RewardController.php, M/Reward.php, M/RewardRedemption.php):
 * a tela de gestão (resgates e catálogo), o formulário do brinde com a
 * imagem na subpasta pública `rewards/` (DR311), a exclusão (com resgates só
 * desativa), o catálogo do portal, o resgate pelo funcionário e a resposta do
 * RH (aprovar lança os pontos negativos e baixa o estoque; rejeitar ou
 * cancelar um aprovado devolve os dois). Rotas sob {BASE_PATH}/api/rh.
 *
 * Corridas (DR306, DR307; XR301-XR303, PDR301-PDR304): o resgate e a
 * resposta rodam numa transação READ COMMITTED que trava, NESTA ORDEM, a
 * linha do funcionário, a do brinde e (na resposta) a do resgate — a mesma
 * ordem nos dois caminhos, para não haver impasse — e recalcula o saldo e o
 * estoque com as linhas travadas: pedidos simultâneos nunca deixam o saldo
 * disponível nem o estoque disponível negativos, a segunda resposta ao
 * mesmo resgate dá 409 e a baixa do estoque confere as linhas afetadas.
 *
 * Nada aqui loga nome, observação ou resposta: só ids.
 */
import { stat } from 'node:fs/promises';
import multipart from '@fastify/multipart';
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '@unificar/db';
import { Manutencao, RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { cacheProprioNaApi } from '../../nucleo/cacheDaApi';
import {
  PERFIL_RH,
  PedidoRecusado,
  apagarSemErro,
  caminhoDoToken,
  enviarArquivoDoDisco,
  mimeReal,
  opcoesDoMultipart,
  pedidoGrandeDemais,
  raizesDaConfig,
} from '../../nucleo/arquivos';
import {
  MENSAGENS_ENVIO_RH,
  TETO_PEDIDO_RH,
  apagarArquivoRh,
  desfazerEnvio,
  gravarArquivoRh,
  lerFormularioRh,
  veioArquivo,
  type ResultadoEnvio,
} from './arquivos';
import {
  RecusaNaTransacao,
  afetadas,
  falhou,
  idInserido,
  linhas,
  naoEncontrado,
  recusar,
  responderRecusa,
  sucesso,
} from './comum';
import { ParamId, funcionarioDoUsuario, lerFuncionario, tetoTexto, usuarioDoFuncionario } from './parteB';
import { avisar, coletar, ouNulo, vazioPhp, type RotulosDosCampos } from './parteD';
import { pode, semPermissao } from './rotasFuncionarios';
import { usuariosComChaveRh } from './vacinas/servico';

const D = RH.MENSAGENS_RH_D;
const M = RH.MENSAGENS_RH;
const L = RH.LINKS_AVISOS_RH_D;
const T = RH.TETOS_BRINDES;

/** A subpasta pública das imagens (Upload::handle('image', 'rewards'); H/Upload.php:297-302). */
export const SUBPASTA_BRINDES = 'rewards';
/** JPEG ou PNG de verdade, casado com a extensão (XR315, como a foto do funcionário, XR21). */
const OPCOES_IMAGEM = { extensoes: RH.EXTENSOES_IMAGEM_BRINDE, soImagens: true } as const;
/** Isolamento das transações do resgate e da resposta: cada leitura vê o último gravado (DR306). */
const ISOLAMENTO = { isolationLevel: 'read committed' } as const;
/**
 * seg1-01 (revisão 1): a página 'rewards' do PHP tem a porta rewards.view
 * (R/index.php:113, core_require antes do despacho), cobrada antes da chave
 * de cada ação. Sem ela, a conta com só rewards.respond (ou com rewards.view
 * negado e a ação vinda de um grupo) aprovava resgates pela API.
 */
const PERM_EDITAR = { todas: ['rh:rewards.view', 'rh:rewards.edit'] } as const;
const PERM_CADASTRAR = { todas: ['rh:rewards.view', 'rh:rewards.create'] } as const;
const PERM_EXCLUIR = { todas: ['rh:rewards.view', 'rh:rewards.delete'] } as const;
const PERM_RESPONDER = { todas: ['rh:rewards.view', 'rh:rewards.respond'] } as const;
/**
 * O pedido condicional ainda vale (RFC 9110 §13.1): If-None-Match manda quando
 * veio; sem ele, If-Modified-Since igual ou depois da data do arquivo.
 */
export function aindaValido(
  seNenhum: string | string[] | undefined,
  seModificado: string | undefined,
  etag: string,
  modificado: Date,
): boolean {
  if (seNenhum !== undefined) {
    const lista = (Array.isArray(seNenhum) ? seNenhum.join(',') : seNenhum).split(',').map((t) => t.trim());
    return lista.some((t) => t === '*' || t.replace(/^W\//, '') === etag);
  }
  if (!seModificado) return false;
  const desde = Date.parse(seModificado);
  return Number.isFinite(desde) && modificado.getTime() <= desde;
}
/** Teto das colunas inteiras do brinde (points_cost INT UNSIGNED, stock INT): acima, 422 (XR321). */
const MAX_CUSTO = 4_294_967_295;
const MAX_ESTOQUE = 2_147_483_647;

const ROTULOS_BRINDE: RotulosDosCampos = {
  nome: { rotulo: 'Nome', teto: T.nome },
  custo: { rotulo: 'Custo em pontos' },
  descricao: { rotulo: 'Descrição' },
  estoque: { rotulo: 'Estoque' },
  ativo: { rotulo: 'Ativo' },
  removerImagem: { rotulo: 'Remover imagem atual' },
};
const ROTULOS_RESPOSTA: RotulosDosCampos = {
  acao: { rotulo: 'Ação' },
  resposta: { rotulo: 'Resposta', teto: T.resposta },
};
const CAMPOS_BRINDE: ReadonlySet<string> = new Set(Object.keys(RH.BrindeEntrada.shape));

// ---------------------------------------------------------------------------
// Leituras (Reward, RewardRedemption, EmployeeScore)
// ---------------------------------------------------------------------------

/** EmployeeScore::totalFor e RewardRedemption::reservedFor: o saldo do funcionário (DR314, sem cache). */
export async function pontosDoFuncionario(db: Db, funcionarioId: number): Promise<RH.SaldoPontos> {
  const [l] = linhas<{ total: string | number; reservado: string | number }>(
    await db.execute(sql`
      SELECT (SELECT COALESCE(SUM(points), 0) FROM rh_employee_scores WHERE employee_id = ${funcionarioId}) AS total,
             (SELECT COALESCE(SUM(points_spent), 0) FROM rh_reward_redemptions
               WHERE employee_id = ${funcionarioId} AND status = 'pendente') AS reservado`),
  );
  const total = Number(l?.total ?? 0);
  const reservado = Number(l?.reservado ?? 0);
  return { total, reservado, disponivel: RH.saldoDisponivel(total, reservado) };
}

/** Reward::catalog: os ativos com estoque disponível (estoque − pendentes; NULL = ilimitado), por custo e nome. */
export async function catalogoDoPortal(db: Db): Promise<RH.LinhaCatalogo[]> {
  const l = linhas<{
    id: number;
    name: string;
    description: string | null;
    points_cost: number;
    stock: number | null;
    available_stock: number | string | null;
    tem_imagem: number;
  }>(
    await db.execute(sql`
      SELECT r.id, r.name, r.description, r.points_cost, r.stock, r.image_path IS NOT NULL AND r.image_path <> '' AS tem_imagem,
             CASE WHEN r.stock IS NULL THEN NULL ELSE GREATEST(0, r.stock - (SELECT COUNT(*) FROM rh_reward_redemptions d2
                   WHERE d2.reward_id = r.id AND d2.status = 'pendente')) END AS available_stock
        FROM rh_rewards r
       WHERE r.active = 1
      HAVING available_stock IS NULL OR available_stock > 0
       ORDER BY r.points_cost ASC, r.name`),
  );
  return l.map((r) => ({
    id: Number(r.id),
    nome: r.name,
    // V/my/index.php:391: mb_substr(description, 0, 120) — só o que a tela mostra.
    descricao: r.description ? [...r.description].slice(0, T.descricaoNoCatalogo).join('') : null,
    custo: Number(r.points_cost),
    estoque: r.stock === null ? null : Number(r.stock),
    disponivel: r.available_stock === null ? null : Number(r.available_stock),
    temImagem: Number(r.tem_imagem) === 1,
  }));
}

/** RewardRedemption::forEmployee: os resgates do funcionário, mais recentes primeiro. */
export async function resgatesDoFuncionario(db: Db, funcionarioId: number): Promise<RH.LinhaResgatePortal[]> {
  const l = linhas<{
    id: number;
    reward_name: string;
    points_spent: number;
    status: RH.StatusResgate;
    response: string | null;
    created_at: string;
  }>(
    await db.execute(sql`
      SELECT d.id, r.name AS reward_name, d.points_spent, d.status, d.response, d.created_at
        FROM rh_reward_redemptions d JOIN rh_rewards r ON r.id = d.reward_id
       WHERE d.employee_id = ${funcionarioId}
       ORDER BY d.created_at DESC`),
  );
  return l.map((d) => ({
    id: Number(d.id),
    brinde: d.reward_name,
    pontos: Number(d.points_spent),
    status: d.status,
    resposta: d.response,
    criadoEm: d.created_at,
  }));
}

/** RewardRedemption::listAll: o filtro como veio (fora da lista, nenhuma linha), a ordem e o teto do PHP. */
export async function listarResgates(db: Db, status: string): Promise<RH.LinhaResgate[]> {
  const onde = vazioPhp(status) ? sql`` : sql`WHERE d.status = ${status}`;
  const l = linhas<{
    id: number;
    reward_id: number;
    employee_id: number;
    points_spent: number;
    status: RH.StatusResgate;
    notes: string | null;
    response: string | null;
    responded_at: string | null;
    created_at: string;
    reward_name: string;
    employee_name: string;
    responded_by_name: string | null;
  }>(
    await db.execute(sql`
      SELECT d.id, d.reward_id, d.employee_id, d.points_spent, d.status, d.notes, d.response, d.responded_at,
             d.created_at, r.name AS reward_name, e.full_name AS employee_name, u.name AS responded_by_name
        FROM rh_reward_redemptions d
        JOIN rh_rewards r ON r.id = d.reward_id
        JOIN rh_employees e ON e.id = d.employee_id
        LEFT JOIN users u ON u.id = d.responded_by
       ${onde}
       ORDER BY FIELD(d.status, 'pendente', 'aprovada', 'entregue', 'rejeitada', 'cancelada'), d.created_at DESC
       LIMIT ${T.listaResgates}`),
  );
  return l.map((d) => ({
    id: Number(d.id),
    brindeId: Number(d.reward_id),
    brinde: d.reward_name,
    pontos: Number(d.points_spent),
    status: d.status,
    resposta: d.response,
    observacao: d.notes,
    criadoEm: d.created_at,
    funcionario: { id: Number(d.employee_id), nome: d.employee_name },
    respondidoPor: d.responded_by_name,
    respondidoEm: d.responded_at,
  }));
}

/** Reward::listAll: o catálogo inteiro com resgatados (aprovada + entregue) e pendentes; ativo, custo, nome. */
export async function listarBrindes(db: Db): Promise<RH.LinhaBrindeGestao[]> {
  const l = linhas<{
    id: number;
    name: string;
    description: string | null;
    points_cost: number;
    stock: number | null;
    active: number;
    tem_imagem: number;
    redeemed: number | string;
    pending: number | string;
  }>(
    await db.execute(sql`
      SELECT r.id, r.name, r.description, r.points_cost, r.stock, r.active,
             r.image_path IS NOT NULL AND r.image_path <> '' AS tem_imagem,
             (SELECT COUNT(*) FROM rh_reward_redemptions d WHERE d.reward_id = r.id AND d.status IN ('aprovada', 'entregue')) AS redeemed,
             (SELECT COUNT(*) FROM rh_reward_redemptions d WHERE d.reward_id = r.id AND d.status = 'pendente') AS pending
        FROM rh_rewards r ORDER BY r.active DESC, r.points_cost ASC, r.name`),
  );
  return l.map((r) => ({
    id: Number(r.id),
    nome: r.name,
    // V/rewards/index.php:85: mb_strimwidth(description, 0, 90, '…').
    descricao: r.description ? Manutencao.cortarComoMbStrimwidth(r.description, 90, '…') : null,
    custo: Number(r.points_cost),
    estoque: r.stock === null ? null : Number(r.stock),
    resgatados: Number(r.redeemed),
    pendentes: Number(r.pending),
    ativo: Number(r.active) === 1,
    temImagem: Number(r.tem_imagem) === 1,
  }));
}

interface LinhaBrinde {
  id: number;
  name: string;
  description: string | null;
  points_cost: number;
  stock: number | null;
  image_path: string | null;
  active: number;
}

async function lerBrinde(db: Db, id: number, travar = false): Promise<LinhaBrinde | null> {
  const [l] = linhas<LinhaBrinde>(
    await db.execute(sql`
      SELECT id, name, description, points_cost, stock, image_path, active
        FROM rh_rewards WHERE id = ${id} LIMIT 1${travar ? sql` FOR UPDATE` : sql``}`),
  );
  return l
    ? {
        ...l,
        id: Number(l.id),
        points_cost: Number(l.points_cost),
        stock: l.stock === null ? null : Number(l.stock),
        active: Number(l.active),
      }
    : null;
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------

export const rotasDosBrindes: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;
  const raizes = raizesDaConfig(config);
  await app.register(multipart, opcoesDoMultipart(PERFIL_RH, { quantos: 8, bytesPorCampo: 128 * 1024 }));

  /**
   * O formulário do brinde (multipart; formData do PHP): as recusas na ordem
   * do PHP — nome e custo, o teto do nome, depois a imagem ("Imagem: {erro}").
   * A imagem fica num temporário até a gravação.
   */
  async function lerFormulario(req: FastifyRequest, reply: FastifyReply) {
    if (pedidoGrandeDemais(req, TETO_PEDIDO_RH)) {
      reply.header('connection', 'close');
      return {
        resposta: reply.code(413).send({ erro: 'grande', mensagem: MENSAGENS_ENVIO_RH.pedidoGrande }),
      } as const;
    }
    let form;
    try {
      form = await lerFormularioRh(req, config, CAMPOS_BRINDE, 'imagem', SUBPASTA_BRINDES);
    } catch (e) {
      if (e instanceof PedidoRecusado)
        return { resposta: reply.code(e.status).send({ erro: e.codigo, mensagem: e.message }) } as const;
      throw e;
    }
    const descartar = () => apagarSemErro(form.arquivo?.temporario);
    if (form.cortados.size > 0) {
      await descartar();
      return { resposta: recusar(reply, M.dadosInvalidos) } as const;
    }
    const c = coletar(reply, RH.BrindeEntrada, form.campos, ROTULOS_BRINDE);
    if ('resposta' in c) {
      await descartar();
      return c;
    }
    const d = c.dados;
    const recusas = [
      d.custo > MAX_CUSTO ? M.valorInvalido('Custo em pontos') : null,
      d.estoque !== null && d.estoque > MAX_ESTOQUE ? M.valorInvalido('Estoque') : null,
      tetoTexto('Descrição', d.descricao),
    ].filter((x): x is string => x !== null);
    if (recusas.length > 0) {
      await descartar();
      return { resposta: recusar(reply, recusas) } as const;
    }
    return { dados: d, form } as const;
  }

  // ---------------------------------------------------------------- gestão (RHD29, RHD30)
  app.get(
    '/brindes',
    { config: { perm: 'rh:rewards.view' }, schema: { querystring: RH.FiltroResgates } },
    async (req, reply) => {
      const [responder, criar, editar, excluir, minhaArea] = await Promise.all(
        ['rewards.respond', 'rewards.create', 'rewards.edit', 'rewards.delete', 'my.view'].map((c) =>
          pode(req, c),
        ),
      );
      // Quem não responde, não cria nem edita usa o portal (o PHP redirecionava para a Minha Área).
      if (!responder && !criar && !editar) return semPermissao(reply);
      return {
        resgates: await listarResgates(db, req.query.status),
        brindes: await listarBrindes(db),
        pode: {
          responder: !!responder,
          criar: !!criar,
          editar: !!editar,
          excluir: !!excluir,
          minhaArea: !!minhaArea,
        },
      } satisfies RH.GestaoBrindesResposta;
    },
  );

  app.get(
    '/brindes/:id',
    { config: { perm: PERM_EDITAR }, schema: { params: ParamId } },
    async (req, reply) => {
      const b = await lerBrinde(db, req.params.id);
      if (!b) return naoEncontrado(reply, D.brindeNaoEncontrado);
      return {
        id: b.id,
        nome: b.name,
        descricao: b.description,
        custo: b.points_cost,
        estoque: b.stock,
        ativo: b.active === 1,
        temImagem: !!b.image_path,
      } satisfies RH.BrindeParaEditar;
    },
  );

  // ---------------------------------------------------------------- cadastrar (RHD31)
  app.post('/brindes', { config: { perm: PERM_CADASTRAR } }, async (req, reply) => {
    const lido = await lerFormulario(req, reply);
    if ('resposta' in lido) return lido.resposta;
    const { dados: d, form } = lido;
    let img: ResultadoEnvio | null = null;
    if (veioArquivo(form)) {
      img = await gravarArquivoRh(config, form, SUBPASTA_BRINDES, OPCOES_IMAGEM);
      if (!img.ok) return recusar(reply, RH.erroDaImagem(img.erro), 422, ['imagem']);
    }
    const ctx = autenticado(req);
    let id: number;
    try {
      const r = await db.execute(sql`
        INSERT INTO rh_rewards (name, description, points_cost, stock, active, image_path, created_by)
        VALUES (${d.nome}, ${ouNulo(d.descricao)}, ${d.custo}, ${d.estoque}, ${d.ativo ? 1 : 0},
                ${img?.ok ? img.token : null}, ${ctx.usuario.id})`);
      id = idInserido(r);
    } catch (err) {
      await desfazerEnvio(img);
      return falhou(reply, D.falhaGenerica, req, err);
    }
    await ctx.auditar('create', 'rewards', id, null);
    return sucesso(D.brindeCadastrado, { id });
  });

  // ---------------------------------------------------------------- editar (RHD31; DR321)
  app.put(
    '/brindes/:id',
    { config: { perm: PERM_EDITAR }, schema: { params: ParamId } },
    async (req, reply) => {
      const antigo = await lerBrinde(db, req.params.id);
      if (!antigo) {
        // O corpo ainda não foi lido: fecha a conexão para não receber o arquivo à toa.
        if (req.isMultipart()) reply.header('connection', 'close');
        return naoEncontrado(reply, D.brindeNaoEncontrado);
      }
      const lido = await lerFormulario(req, reply);
      if ('resposta' in lido) return lido.resposta;
      const { dados: d, form } = lido;
      let img: ResultadoEnvio | null = null;
      if (veioArquivo(form)) {
        img = await gravarArquivoRh(config, form, SUBPASTA_BRINDES, OPCOES_IMAGEM);
        if (!img.ok) return recusar(reply, RH.erroDaImagem(img.erro), 422, ['imagem']);
      }
      // Imagem nova troca a antiga; "Remover imagem atual" (só sem imagem nova) a tira; senão, fica.
      const remover = !img && d.removerImagem && !!antigo.image_path;
      const novaImagem = img?.ok ? img.token : remover ? null : antigo.image_path;
      try {
        await db.execute(sql`
          UPDATE rh_rewards SET name = ${d.nome}, description = ${ouNulo(d.descricao)}, points_cost = ${d.custo},
                 stock = ${d.estoque}, active = ${d.ativo ? 1 : 0}, image_path = ${novaImagem}
           WHERE id = ${antigo.id}`);
      } catch (err) {
        await desfazerEnvio(img);
        return falhou(reply, D.falhaGenerica, req, err);
      }
      // DR321 (PDR312): a imagem antiga só sai depois de gravado.
      if (antigo.image_path && novaImagem !== antigo.image_path)
        await apagarArquivoRh(config, antigo.image_path);
      await autenticado(req).auditar('update', 'rewards', antigo.id, null);
      return sucesso(D.brindeAtualizado);
    },
  );

  // ---------------------------------------------------------------- excluir (RHD32; XR317, DR320)
  app.delete(
    '/brindes/:id',
    { config: { perm: PERM_EXCLUIR }, schema: { params: ParamId } },
    async (req, reply) => {
      const id = req.params.id;
      let r: { desativado: boolean; imagem: string | null };
      try {
        r = await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          // A trava do brinde espera um resgate em andamento (que trava a mesma linha, DR306).
          const b = await lerBrinde(t, id, true);
          if (!b) throw new RecusaNaTransacao(404, D.brindeNaoEncontrado);
          const [c] = linhas<{ n: number }>(
            await t.execute(sql`SELECT COUNT(*) AS n FROM rh_reward_redemptions WHERE reward_id = ${id}`),
          );
          if (Number(c?.n ?? 0) > 0) {
            await t.execute(sql`UPDATE rh_rewards SET active = 0 WHERE id = ${id}`);
            return { desativado: true, imagem: null };
          }
          await t.execute(sql`DELETE FROM rh_rewards WHERE id = ${id}`);
          return { desativado: false, imagem: b.image_path };
        });
      } catch (err) {
        return responderRecusa(reply, err) ?? falhou(reply, D.falhaGenerica, req, err);
      }
      const ctx = autenticado(req);
      if (r.desativado) {
        // DR320 (PDR311): a auditoria diz o que aconteceu (só a flag, U2).
        await ctx.auditar('update', 'rewards', id, { new: { active: 0 } });
        return { mensagem: D.brindeDesativado, tipo: 'aviso' as const, desativado: true };
      }
      if (r.imagem) await apagarArquivoRh(config, r.imagem);
      await ctx.auditar('delete', 'rewards', id, null);
      return sucesso(D.brindeExcluido, { desativado: false });
    },
  );

  // ---------------------------------------------------------------- imagem (RHD37; DR311, XR315, XR319)
  app.get(
    '/brindes/:id/imagem',
    { config: { perm: 'rh:rewards.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const b = await lerBrinde(db, req.params.id);
      if (!b?.image_path)
        return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoNaoEncontrado);
      const real = await caminhoDoToken(PERFIL_RH, raizes, b.image_path);
      if (!real) return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoIndisponivel);
      const mime = await mimeReal(real);
      // Só imagem de verdade sai (o PHP a servia pelo Nginx como estivesse no disco).
      if (mime !== 'image/png' && mime !== 'image/jpeg')
        return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoIndisponivel);
      // carga1-02 (revisão 1, XR319 revisto): a imagem do catálogo não é dado pessoal. Sai com
      // `private, no-cache` e os validadores do arquivo (tamanho e data); a segunda abertura
      // revalida e recebe 304 sem corpo, em vez de baixar de novo até 5 MB (o PHP: expires 30d).
      let info;
      try {
        info = await stat(real);
      } catch {
        return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoIndisponivel);
      }
      const etag = `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
      const modificado = new Date(Math.floor(info.mtimeMs / 1000) * 1000);
      cacheProprioNaApi(reply, 'private, no-cache');
      reply.header('etag', etag).header('last-modified', modificado.toUTCString());
      if (aindaValido(req.headers['if-none-match'], req.headers['if-modified-since'], etag, modificado))
        return reply.code(304).send();
      return enviarArquivoDoDisco(reply, real, {
        nome: `brinde-${b.id}.${mime === 'image/png' ? 'png' : 'jpg'}`,
        mime,
        disposicao: 'inline',
        naoAcessivel: M.arquivoIndisponivel,
      });
    },
  );

  // ---------------------------------------------------------------- resgatar (RHD34; DR306, XR301, XR318)
  app.post(
    '/brindes/:id/resgate',
    { config: { perm: 'rh:rewards.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const c = coletar(reply, RH.ResgateEntrada, req.body, {});
      if ('resposta' in c) return c.resposta;
      const ctx = autenticado(req);
      const emp = await funcionarioDoUsuario(db, ctx.usuario.id);
      if (!emp) return recusar(reply, D.semVinculoNaAcao);
      let r: { id: number; custo: number };
      try {
        r = await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          // DR306: a linha do funcionário serializa os resgates dele; a do brinde, o estoque.
          const f = await lerFuncionario(t, emp, true);
          const b = await lerBrinde(t, req.params.id, true);
          if (!b || b.active !== 1) throw new RecusaNaTransacao(404, D.brindeIndisponivel);
          if (b.stock !== null) {
            const [p] = linhas<{ n: number }>(
              await t.execute(
                sql`SELECT COUNT(*) AS n FROM rh_reward_redemptions WHERE reward_id = ${b.id} AND status = 'pendente'`,
              ),
            );
            if (Math.max(0, b.stock - Number(p?.n ?? 0)) <= 0)
              throw new RecusaNaTransacao(409, b.stock > 0 ? D.esgotadoReservado : D.esgotado);
          }
          const saldo = await pontosDoFuncionario(t, emp);
          if (saldo.disponivel < b.points_cost)
            throw new RecusaNaTransacao(409, RH.saldoInsuficiente(saldo.disponivel, b.points_cost));
          const ins = await t.execute(sql`
            INSERT INTO rh_reward_redemptions (reward_id, employee_id, points_spent, status)
            VALUES (${b.id}, ${emp}, ${b.points_cost}, 'pendente')`);
          await avisar(t, await usuariosComChaveRh(t, 'rewards.respond'), {
            tipo: 'info',
            titulo: RH.tituloResgate(b.name),
            mensagem: RH.mensagemResgate(f?.nome ?? 'Funcionário', b.name, b.points_cost),
            link: L.resgatesPendentes,
          });
          return { id: idInserido(ins), custo: b.points_cost };
        }, ISOLAMENTO);
      } catch (err) {
        return responderRecusa(reply, err) ?? falhou(reply, D.falhaGenerica, req, err);
      }
      await ctx.auditar('redeem', 'reward_redemptions', r.id, {
        new: { reward_id: req.params.id, points: r.custo },
      });
      return sucesso(RH.resgateSolicitado(r.custo), { id: r.id });
    },
  );

  // ---------------------------------------------------------------- responder o resgate (RHD35; DR307)
  app.post(
    '/brindes/resgates/:id/resposta',
    { config: { perm: PERM_RESPONDER }, schema: { params: ParamId } },
    async (req, reply) => {
      const c = coletar(reply, RH.RespostaResgateEntrada, req.body, ROTULOS_RESPOSTA);
      if ('resposta' in c) return c.resposta;
      const { acao, resposta } = c.dados;
      const id = req.params.id;
      const ctx = autenticado(req);
      // O funcionário e o brinde, lidos antes, para travar na ordem do resgate (funcionário → brinde → resgate).
      const [antes] = linhas<{ employee_id: number; reward_id: number }>(
        await db.execute(
          sql`SELECT employee_id, reward_id FROM rh_reward_redemptions WHERE id = ${id} LIMIT 1`,
        ),
      );
      if (!antes) return naoEncontrado(reply, D.resgateNaoEncontrado);
      let r: { antigo: string; novo: RH.StatusResgate };
      try {
        r = await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          await lerFuncionario(t, Number(antes.employee_id), true);
          const b = await lerBrinde(t, Number(antes.reward_id), true);
          const [red] = linhas<{
            employee_id: number;
            points_spent: number;
            status: string;
            score_id: number | null;
          }>(
            await t.execute(sql`
              SELECT employee_id, points_spent, status, score_id
                FROM rh_reward_redemptions WHERE id = ${id} LIMIT 1 FOR UPDATE`),
          );
          if (!red || !b) throw new RecusaNaTransacao(404, D.resgateNaoEncontrado);
          // A transição com o status travado: a segunda resposta simultânea dá 409 (XR303).
          const novo = RH.proximoStatusDoResgate(red.status, acao);
          if (!novo) throw new RecusaNaTransacao(409, D.acaoInvalida);
          let scoreId = red.score_id ? Number(red.score_id) : null;
          const emp = Number(red.employee_id);
          if (novo === 'aprovada') {
            if (b.stock !== null) {
              // XR302: a baixa confere as linhas afetadas; sem estoque, nada é gravado.
              const baixa = await t.execute(
                sql`UPDATE rh_rewards SET stock = stock - 1 WHERE id = ${b.id} AND stock > 0`,
              );
              if (afetadas(baixa) === 0) throw new RecusaNaTransacao(409, D.semEstoqueParaAprovar);
            }
            const s = await t.execute(sql`
              INSERT INTO rh_employee_scores (employee_id, points, reason, category, created_by)
              VALUES (${emp}, ${-Number(red.points_spent)}, ${`Resgate: ${b.name}`}, 'brinde', ${ctx.usuario.id})`);
            scoreId = idInserido(s);
          } else if ((novo === 'rejeitada' || novo === 'cancelada') && red.status === 'aprovada') {
            // Devolve os pontos e o estoque já lançados.
            if (scoreId) {
              await t.execute(sql`DELETE FROM rh_employee_scores WHERE id = ${scoreId}`);
              scoreId = null;
            }
            if (b.stock !== null)
              await t.execute(sql`UPDATE rh_rewards SET stock = stock + 1 WHERE id = ${b.id}`);
          }
          await t.execute(sql`
            UPDATE rh_reward_redemptions SET status = ${novo}, response = ${ouNulo(resposta)}, score_id = ${scoreId},
                   responded_by = ${ctx.usuario.id}, responded_at = NOW()
             WHERE id = ${id}`);
          const usuario = await usuarioDoFuncionario(t, emp);
          if (usuario) {
            await avisar(t, [usuario], {
              tipo: novo === 'aprovada' || novo === 'entregue' ? 'success' : 'warning',
              titulo: RH.tituloBrindeRespondido(novo as keyof typeof RH.SITUACAO_DO_AVISO_DE_RESGATE, b.name),
              mensagem: vazioPhp(resposta)
                ? RH.mensagemBrindeRespondido(novo as keyof typeof RH.SITUACAO_DO_AVISO_DE_RESGATE)
                : resposta,
              link: L.meusBrindes,
            });
          }
          return { antigo: red.status, novo };
        }, ISOLAMENTO);
      } catch (err) {
        return responderRecusa(reply, err) ?? falhou(reply, D.falhaGenerica, req, err);
      }
      await ctx.auditar('respond', 'reward_redemptions', id, {
        old: { status: r.antigo },
        new: { status: r.novo },
      });
      return sucesso(RH.resgateRespondido(r.novo));
    },
  );
};
