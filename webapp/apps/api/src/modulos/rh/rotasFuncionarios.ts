/**
 * Funcionários — lista, CSV, cadastro, ficha, edição, exclusão,
 * anonimização, impressão, foto e o acesso ao portal pela ficha
 * (docs/porte-rh.md RHA23–RHA72, RHA97–RHA99; §3.1). Rotas sob
 * {BASE_PATH}/api/rh.
 *
 * Cada rota repete as portas do PHP (RHA2, RHA10): a do roteador
 * (`employees.view` para a página employees) E a da ação (core_require no
 * método) — `{ todas: [...] }`.
 */
import { Readable } from 'node:stream';
import multipart from '@fastify/multipart';
import { sql, type SQL } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { gravadorDaApi } from '../../nucleo/contas';
import { diasAte } from '../../nucleo/datas';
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
import { nomeDaMarca } from '../../nucleo/marca';
import { liberarNoFim, Lotado, PorChave, Vagas, type Liberar } from '../../nucleo/documentos/carga';
import { epocaDaSenha } from '../../nucleo/autenticacao';
import {
  ativarContaVinculada,
  contaVinculada,
  contasLivres,
  garantirAcesso,
  redefinirSenhaPadrao,
  sincronizarDepartamento,
  sincronizarLogin,
  vincularContaExistente,
  DOMINIO_SEM_EMAIL,
  type AuditoriaPendente,
  type ContextoAcesso,
  type FuncionarioParaAcesso,
} from './acessos';
import { anonimizarFuncionario } from './anonimizacao';
import {
  EXTENSOES_FOTO,
  MENSAGENS_ENVIO_RH,
  SUBPASTAS_RH,
  TETO_PEDIDO_RH,
  apagarArquivoRh,
  desfazerEnvio,
  gravarArquivoRh,
  lerFormularioRh,
  veioArquivo,
  type ResultadoEnvio,
} from './arquivos';
import { agoraSaoPaulo } from '../../nucleo/datas';
import { consultarCep } from './cep';
import {
  camposAlterados,
  camposPreenchidos,
  detalhesU2,
  esquecerPainel,
  falhou,
  formatarDataPhp,
  historicoSemCid,
  hoje,
  likeContendo,
  linhas,
  naoEncontrado,
  paginar,
  recusar,
  sucesso,
} from './comum';
import {
  buscarFuncionario,
  celulaSegura,
  criarVencimentosAutomaticos,
  detectarAlteracoes,
  linhaCsv,
  registrar,
  tipoDaMudancaDeSituacao,
  validarFuncionario,
  valoresDoFuncionario,
  type LinhaFuncionario,
} from './funcionarios';

const M = RH.MENSAGENS_RH;

/** Os campos do formulário do funcionário (getFormData) aceitos no multipart. */
const CAMPOS_FUNCIONARIO: ReadonlySet<string> = new Set(Object.keys(RH.FuncionarioEntrada.shape));

/** O que o acesso ao portal precisa da linha do funcionário. */
export function paraAcesso(f: LinhaFuncionario): FuncionarioParaAcesso {
  return {
    id: f.id,
    cpf: f.cpf,
    birthDate: f.birth_date,
    email: f.email,
    fullName: f.full_name,
    departmentId: f.department_id,
  };
}

/** A pessoa tem a chave do RH? (as portas que o config.perm não exprime sozinho). */
export async function pode(req: FastifyRequest, chave: string): Promise<boolean> {
  const ctx = autenticado(req);
  return ctx.permissoes.pode(ctx.usuario.id, 'rh', chave);
}

/** 403 com o texto do núcleo. */
export function semPermissao(reply: FastifyReply): FastifyReply {
  return reply.code(403).send({
    erro: 'permissao',
    mensagem: 'Você não tem permissão para esta ação. Solicite ao administrador.',
  });
}

/** O contexto do acesso ao portal; as auditorias vão para `pendentes` (gravadas depois do commit). */
export function contextoDeAcesso(
  req: FastifyRequest,
  db: Db,
  pendentes: AuditoriaPendente[],
): ContextoAcesso {
  const ctx = autenticado(req);
  return {
    db,
    gravador: gravadorDaApi(req.server.deps.config),
    por: ctx.usuario.id,
    auditar: (a) => {
      pendentes.push(a);
    },
  };
}

/** Grava as auditorias juntadas (na ordem). */
export async function gravarAuditorias(
  req: FastifyRequest,
  pendentes: readonly AuditoriaPendente[],
): Promise<void> {
  const ctx = autenticado(req);
  for (const a of pendentes) await ctx.auditar(a.acao, a.entidade, a.id, a.detalhes);
}

/**
 * Senha redefinida: as sessões da conta caem (a época da senha); se for a
 * conta de quem agiu, a própria sessão fica com a época nova (o
 * refreshOwnPwdEpoch do PHP).
 */
export async function derrubarSessoes(req: FastifyRequest, contas: readonly number[]): Promise<void> {
  const ctx = autenticado(req);
  const { sessoes, banco } = req.server.deps;
  for (const id of contas) {
    if (id === ctx.usuario.id) {
      ctx.sessao.pwdEpoch = await epocaDaSenha(banco.db, id);
      await sessoes.gravar(ctx.idSessao, ctx.sessao);
      await sessoes.destruirTodasDoUsuario(id, ctx.idSessao);
    } else {
      await sessoes.destruirTodasDoUsuario(id);
    }
  }
}

const dataHora = (coluna: string, alias: string) =>
  sql.raw(`DATE_FORMAT(${coluna}, '%Y-%m-%d %H:%i:%s') AS ${alias}`);
const data = (coluna: string, alias: string) => sql.raw(`DATE_FORMAT(${coluna}, '%Y-%m-%d') AS ${alias}`);

/** Opções de departamento/cargo: os ativos e, na edição, o gravado inativo marcado (XR1). */
async function opcoes(
  db: Db,
  tabela: 'rh_departments' | 'rh_job_positions',
  gravado: number | null,
): Promise<RH.OpcaoRh[]> {
  const rotulo = tabela === 'rh_departments' ? sql.raw('name') : sql.raw('title');
  const l = linhas<{ id: number; rotulo: string; active: number }>(
    await db.execute(sql`
      SELECT id, ${rotulo} AS rotulo, active FROM ${sql.identifier(tabela)}
       WHERE active = 1 OR id = ${gravado ?? 0}
       ORDER BY ${rotulo}, id`),
  );
  return l.map((o) => ({ id: Number(o.id), rotulo: o.rotulo, inativo: Number(o.active) !== 1 }));
}

/** EmployeeAccess::isPlaceholderEmail: vazio ou o substituto `@sem-email.local` não é e-mail de verdade. */
export function emailDeVerdade(email: string | null): string | null {
  if (!email || email.toLowerCase().endsWith(DOMINIO_SEM_EMAIL)) return null;
  return email;
}

/** Situação de um vencimento na ficha (DR6: data sem hora — vencido só depois do dia). */
function situacaoDoVencimento(vence: string, alerta: number): 'valido' | 'proximo' | 'vencido' {
  const dias = diasAte(vence) ?? 0;
  if (dias < 0) return 'vencido';
  if (dias <= alerta) return 'proximo';
  return 'valido';
}

export const rotasDosFuncionarios: FastifyPluginAsyncZod = async (app) => {
  const { config, redis } = app.deps;
  const { db } = app.deps.banco;
  const raizes = raizesDaConfig(config);

  await app.register(multipart, opcoesDoMultipart(PERFIL_RH, { quantos: 40, bytesPorCampo: 128 * 1024 }));

  /** 413 antes de ler o corpo: o Content-Length acima do teto do pedido. */
  function grandeDemais(req: FastifyRequest, reply: FastifyReply): FastifyReply | null {
    if (!pedidoGrandeDemais(req, TETO_PEDIDO_RH)) return null;
    reply.header('connection', 'close');
    return reply.code(413).send({ erro: 'grande', mensagem: MENSAGENS_ENVIO_RH.pedidoGrande });
  }

  /** Lê e coleta o formulário do funcionário (com a foto, se veio). */
  async function lerFuncionario(
    req: FastifyRequest,
    reply: FastifyReply,
  ): Promise<
    | { resposta: FastifyReply }
    | { dados: RH.FuncionarioEntrada; form: Awaited<ReturnType<typeof lerFormularioRh>> }
  > {
    let form;
    try {
      form = await lerFormularioRh(req, config, CAMPOS_FUNCIONARIO, 'photo', SUBPASTAS_RH.foto);
    } catch (e) {
      if (e instanceof PedidoRecusado) {
        return { resposta: reply.code(e.status).send({ erro: e.codigo, mensagem: e.message }) };
      }
      throw e;
    }
    const lido = RH.FuncionarioEntrada.safeParse(form.campos);
    if (!lido.success || form.cortados.size > 0) {
      await apagarSemErro(form.arquivo?.temporario);
      return { resposta: recusar(reply, M.dadosInvalidos) };
    }
    return { dados: lido.data, form };
  }

  // ---------------------------------------------------------------- lista
  app.get(
    '/funcionarios',
    { config: { perm: 'rh:employees.view' }, schema: { querystring: RH.FiltroFuncionarios } },
    async (req) => {
      const f = req.query;
      const cond = filtroDaLista(f);
      const [c] = linhas<{ n: number }>(
        await db.execute(sql`SELECT COUNT(*) AS n FROM rh_employees e ${cond}`),
      );
      const p = paginar(Number(c?.n ?? 0), f.p);
      const itens = linhas<{
        id: number;
        full_name: string;
        cpf: string;
        position_title: string | null;
        department_name: string | null;
        contract_type: RH.Contrato;
        status: RH.StatusFuncionario;
        admission_date: string | null;
        photo: string | null;
        email: string | null;
      }>(
        await db.execute(sql`
          SELECT e.id, e.full_name, e.email, e.cpf, j.title AS position_title, d.name AS department_name,
                 e.contract_type, e.status, ${data('e.admission_date', 'admission_date')}, e.photo
            FROM rh_employees e
            LEFT JOIN rh_departments d ON e.department_id = d.id
            LEFT JOIN rh_job_positions j ON e.job_position_id = j.id
            ${cond}
           ORDER BY e.full_name ASC, e.id ASC
           LIMIT ${p.porPagina} OFFSET ${p.deslocamento}`),
      );
      const departamentos = linhas<{ id: number; name: string }>(
        await db.execute(sql`SELECT id, name FROM rh_departments WHERE active = 1 ORDER BY name, id`),
      );
      return {
        itens: itens.map((e) => ({
          id: Number(e.id),
          nome: e.full_name,
          email: e.email === '' ? null : e.email,
          // XR7 (DR8): o CPF sai mascarado na lista.
          cpfMascarado: RH.mascararCpf(e.cpf),
          cargo: e.position_title,
          departamento: e.department_name,
          contrato: e.contract_type,
          status: e.status,
          admissao: e.admission_date,
          temFoto: Boolean(e.photo),
        })),
        paginacao: { total: p.total, pagina: p.pagina, paginas: p.paginas, porPagina: p.porPagina },
        departamentos: departamentos.map((x) => ({ id: Number(x.id), rotulo: x.name, inativo: false })),
        podeCriar: await pode(req, 'employees.create'),
        podeExportar: await pode(req, 'employees.export'),
      };
    },
  );

  /** O WHERE da lista e do CSV (RHA24, RHA25; XR11: o CSV respeita situação e departamento). */
  function filtroDaLista(f: RH.FiltroFuncionarios) {
    const partes = partesDoFiltro(f);
    return partes.length > 0 ? sql`WHERE ${sql.join(partes, sql` AND `)}` : sql``;
  }

  function partesDoFiltro(f: RH.FiltroFuncionarios): SQL[] {
    const partes: SQL[] = [];
    if (f.busca !== '') {
      const digitos = f.busca.replace(/\D+/g, '');
      const l = likeContendo(f.busca);
      partes.push(
        digitos.length >= RH.LIMITES_RH.digitosBuscaCpf
          ? sql`(e.full_name LIKE ${l} OR e.cpf LIKE ${l} OR e.email LIKE ${l} OR REPLACE(REPLACE(e.cpf, '.', ''), '-', '') LIKE ${likeContendo(digitos)})`
          : sql`(e.full_name LIKE ${l} OR e.cpf LIKE ${l} OR e.email LIKE ${l})`,
      );
    }
    // `if ($status)` do PHP: '' e '0' não filtram; o resto vai cru para o `=`
    // (valor fora da lista não acha ninguém; a collation iguala a caixa, fid1-04).
    if (f.status !== '' && f.status !== '0') partes.push(sql`e.status = ${f.status}`);
    if (f.departamento) partes.push(sql`e.department_id = ${f.departamento}`);
    if (f.contrato !== '' && f.contrato !== '0') partes.push(sql`e.contract_type = ${f.contrato}`);
    return partes;
  }

  // ---------------------------------------------------------------- CSV (RHA27–RHA29)
  /**
   * carga1-01 da revisão 1 (XR36): o CSV sai em fluxo, lido em lotes pela
   * chave da ordenação (nome, id), com no máximo LOTE_CSV linhas na memória;
   * antes ia inteiro para a memória (até 20 mil linhas, várias vezes copiadas)
   * e 60 pedidos ao mesmo tempo derrubavam o processo. E só entra quem tem
   * vaga: um por pessoa (o segundo recebe 429) e RH_CSV_SIMULTANEOS no
   * processo, com fila curta (lotado ou espera demais: 503), como as
   * exportações dos Documentos (carga-01 da etapa de Documentos).
   */
  const csvPorPessoa = new PorChave(config.RH_CSV_POR_PESSOA);
  const csvVagas = new Vagas(config.RH_CSV_SIMULTANEOS, config.RH_CSV_FILA, config.RH_CSV_ESPERA_MS);

  async function vagaDoCsv(req: FastifyRequest, reply: FastifyReply): Promise<Liberar | null> {
    const daPessoa = csvPorPessoa.tentar(`pessoa:${autenticado(req).usuario.id}`);
    if (!daPessoa) {
      await reply.code(429).header('retry-after', '5').send({ erro: 'ocupado', mensagem: M.csvOcupado });
      return null;
    }
    let vaga: Liberar;
    try {
      vaga = await csvVagas.entrar();
    } catch (e) {
      daPessoa();
      if (!(e instanceof Lotado)) throw e;
      req.log.warn({ ...csvVagas.estado() }, 'rh: exportação recusada (lotado)');
      await reply.code(503).header('retry-after', '5').send({ erro: 'ocupado', mensagem: M.csvOcupado });
      return null;
    }
    return liberarNoFim(reply.raw, () => {
      vaga();
      daPessoa();
    });
  }

  app.get(
    '/funcionarios/exportar.csv',
    {
      config: { perm: { todas: ['rh:employees.view', 'rh:employees.export'] } },
      schema: { querystring: RH.FiltroFuncionarios },
    },
    async (req, reply) => {
      const trabalhoFeito = await vagaDoCsv(req, reply);
      if (!trabalhoFeito) return reply;
      let entregue = false;
      try {
        // Desistiu enquanto esperava a vaga: nada a consultar.
        if (reply.raw.destroyed) return reply;
        // O CSV do PHP filtra só pela situação e pelo departamento.
        const partes = partesDoFiltro({ ...req.query, busca: '', contrato: '' });
        const [c] = linhas<{ n: number }>(
          await db.execute(sql`SELECT COUNT(*) AS n FROM rh_employees e ${onde(partes)}`),
        );
        const teto = config.RH_CSV_MAX_LINHAS;
        if (Number(c?.n ?? 0) > teto) return recusar(reply, M.csvGrande(teto), 413);
        await autenticado(req).auditar('export', 'employees', null);
        const corpo = Readable.from(linhasDoCsv(partes, teto, trabalhoFeito, req));
        entregue = true;
        return reply
          .type('text/csv; charset=utf-8')
          .header('content-disposition', `attachment; filename="funcionarios_${hoje()}.csv"`)
          .header('cache-control', 'no-store')
          .header('x-content-type-options', 'nosniff')
          .send(corpo);
      } finally {
        // Com o fluxo entregue, quem solta o trabalho é o fim do gerador.
        if (!entregue) trabalhoFeito();
      }
    },
  );

  /**
   * As linhas do CSV em lotes (keyset por nome e id, a mesma ordem do PHP:
   * ORDER BY full_name, id); o BOM e o cabeçalho primeiro. O teto continua
   * valendo (o COUNT acima recusa antes; aqui é só a garantia).
   */
  async function* linhasDoCsv(
    partes: SQL[],
    teto: number,
    trabalhoFeito: Liberar,
    req: FastifyRequest,
  ): AsyncGenerator<string> {
    try {
      yield `\uFEFF${linhaCsv(CABECALHO_CSV)}\n`;
      let ultimo: { nome: string; id: number } | null = null;
      let enviadas = 0;
      while (enviadas < teto) {
        const depois: SQL[] = ultimo
          ? [sql`(e.full_name > ${ultimo.nome} OR (e.full_name = ${ultimo.nome} AND e.id > ${ultimo.id}))`]
          : [];
        const lote: LinhaCsv[] = linhas<LinhaCsv>(
          await db.execute(sql`
            SELECT e.id, e.full_name, e.cpf, ${data('e.birth_date', 'birth_date')}, e.gender, e.phone, e.email,
                   j.title AS position_title, d.name AS department_name, ${data('e.admission_date', 'admission_date')},
                   e.contract_type, e.status
              FROM rh_employees e
              LEFT JOIN rh_departments d ON e.department_id = d.id
              LEFT JOIN rh_job_positions j ON e.job_position_id = j.id
              ${onde([...partes, ...depois])}
             ORDER BY e.full_name, e.id
             LIMIT ${Math.min(LOTE_CSV, teto - enviadas)}`),
        );
        if (lote.length === 0) break;
        enviadas += lote.length;
        const fim: LinhaCsv = lote[lote.length - 1]!;
        ultimo = { nome: fim.full_name, id: Number(fim.id) };
        yield `${lote.map(linhaDoFuncionario).join('\n')}\n`;
        if (lote.length < LOTE_CSV) break;
      }
    } catch (e) {
      const x = e as { name?: string; code?: string };
      req.log.error({ tipo: x?.name ?? 'Error', codigo: x?.code ?? null }, 'rh: exportação falhou no meio');
      throw e;
    } finally {
      trabalhoFeito();
    }
  }

  // ---------------------------------------------------------------- opções do formulário
  app.get(
    '/funcionarios/opcoes',
    {
      config: { perm: ['rh:employees.create', 'rh:employees.edit'] },
      schema: {
        querystring: z.object({ id: z.coerce.number().int().nonnegative().max(4294967295).default(0) }),
      },
    },
    async (req, reply) => {
      if (!(await pode(req, 'employees.view'))) return semPermissao(reply);
      let gravado: LinhaFuncionario | null = null;
      if (req.query.id > 0) {
        if (!(await pode(req, 'employees.edit'))) return semPermissao(reply);
        gravado = await buscarFuncionario(db, req.query.id);
        if (!gravado) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      }
      return {
        departamentos: await opcoes(db, 'rh_departments', gravado?.department_id ?? null),
        cargos: await opcoes(db, 'rh_job_positions', gravado?.job_position_id ?? null),
        conselhos: [...RH.CONSELHOS],
      };
    },
  );

  // ---------------------------------------------------------------- cadastro (RHA39–RHA50)
  app.post(
    '/funcionarios',
    { config: { perm: { todas: ['rh:employees.view', 'rh:employees.create'] } } },
    async (req, reply) => {
      const grande = grandeDemais(req, reply);
      if (grande) return grande;
      const lido = await lerFuncionario(req, reply);
      if ('resposta' in lido) return lido.resposta;
      const { dados, form } = lido;
      const v = await validarFuncionario(db, dados);
      if (v.erros.length > 0) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, v.erros, 422, v.campos);
      }
      let foto: ResultadoEnvio | null = null;
      if (veioArquivo(form)) {
        foto = await gravarArquivoRh(config, form, SUBPASTAS_RH.foto, { extensoes: EXTENSOES_FOTO });
        // XR5: a falha da foto é erro e nada é gravado (o PHP ignorava e gravava sem foto).
        if (!foto.ok) return recusar(reply, M.falhaNoEnvio(foto.erro), 422, ['photo']);
      }
      const ctx = autenticado(req);
      const pendentes: AuditoriaPendente[] = [];
      let id: number;
      let acesso: Awaited<ReturnType<typeof garantirAcesso>>;
      try {
        ({ id, acesso } = await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          const val = valoresDoFuncionario(dados);
          const r = await t.execute(sql`
            INSERT INTO rh_employees (full_name, cpf, birth_date, gender, phone, email,
                address_street, address_number, address_complement, address_neighborhood,
                address_city, address_state, address_zip, job_position_id, department_id,
                admission_date, contract_type, status, termination_date, leave_date, return_date,
                regional_council, council_number, council_expiry, aso_admissional_date, aso_next_date,
                photo, notes, created_by)
            VALUES (${val.full_name}, ${val.cpf}, ${val.birth_date}, ${val.gender}, ${val.phone}, ${val.email},
                ${val.address_street}, ${val.address_number}, ${val.address_complement}, ${val.address_neighborhood},
                ${val.address_city}, ${val.address_state}, ${val.address_zip}, ${val.job_position_id}, ${val.department_id},
                ${val.admission_date}, ${val.contract_type}, ${val.status}, ${val.termination_date}, ${val.leave_date},
                ${val.return_date}, ${val.regional_council}, ${val.council_number}, ${val.council_expiry},
                ${val.aso_admissional_date}, ${val.aso_next_date}, ${foto?.ok ? foto.token : null}, ${val.notes},
                ${ctx.usuario.id})`);
          const novo = Number((r as unknown as [{ insertId: number }])[0].insertId);
          await registrar(t, novo, 'admissao', M.registroAdmissao, val.admission_date!, ctx.usuario.id);
          await criarVencimentosAutomaticos(t, novo, dados, ctx.usuario.id);
          const a = await garantirAcesso(contextoDeAcesso(req, t, pendentes), {
            id: novo,
            cpf: dados.cpf,
            birthDate: dados.birth_date,
            email: dados.email,
            fullName: dados.full_name,
            departmentId: val.department_id,
          });
          return { id: novo, acesso: a };
        }));
      } catch (e) {
        await desfazerEnvio(foto);
        return falhou(reply, M.falhaCadastro, req, e);
      }
      await gravarAuditorias(req, pendentes);
      // U2: só os NOMES dos campos preenchidos.
      await ctx.auditar(
        'create',
        'employees',
        id,
        detalhesU2([...camposPreenchidos(dados), ...(foto?.ok ? ['photo'] : [])]),
      );
      await esquecerPainel(redis, req);
      const avisos: string[] = [];
      let mensagem: string = M.cadastrado;
      if (acesso.status === 'error') avisos.push(M.acessoNaoCriado(acesso.mensagem));
      else mensagem += ` ${acesso.mensagem}`;
      return {
        id,
        mensagem,
        tipo: 'sucesso' as const,
        acesso: { status: acesso.status, mensagem: acesso.mensagem },
        avisos,
      };
    },
  );

  // ---------------------------------------------------------------- ficha (RHA57–RHA66)
  app.get(
    '/funcionarios/:id',
    { config: { perm: 'rh:employees.view' }, schema: { params: RH.ParamFuncionario } },
    async (req, reply) => {
      const f = await buscarFuncionario(db, req.params.id);
      if (!f) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      return montarFicha(req, f);
    },
  );

  /** A ficha: só as colunas que a tela mostra; CID e arquivo do atestado com certificates.view (XR4). */
  async function montarFicha(req: FastifyRequest, f: LinhaFuncionario) {
    const id = f.id;
    const docs = linhas<{
      id: number;
      doc_type: string;
      title: string;
      created_at: string;
      file_path: string | null;
    }>(
      await db.execute(sql`
        SELECT id, doc_type, title, ${dataHora('created_at', 'created_at')}, file_path
          FROM rh_employee_documents WHERE employee_id = ${id} ORDER BY created_at DESC, id DESC`),
    );
    const paraDoc = (d: (typeof docs)[number]) => ({
      id: Number(d.id),
      tipo: d.doc_type,
      titulo: d.title,
      enviadoEm: d.created_at,
      temArquivo: Boolean(d.file_path),
    });
    const historico = linhas<{
      id: number;
      record_type: RH.TipoRegistro;
      description: string;
      record_date: string;
      user_name: string | null;
    }>(
      await db.execute(sql`
        SELECT r.id, r.record_type, r.description, ${data('r.record_date', 'record_date')}, u.name AS user_name
          FROM rh_employee_records r LEFT JOIN users u ON r.created_by = u.id
         WHERE r.employee_id = ${id} ORDER BY r.record_date DESC, r.created_at DESC, r.id DESC`),
    );
    const venc = linhas<{
      id: number;
      type: string;
      title: string;
      issue_date: string | null;
      expiry_date: string;
      alert_days: number;
    }>(
      await db.execute(sql`
        SELECT id, type, title, ${data('issue_date', 'issue_date')}, ${data('expiry_date', 'expiry_date')}, alert_days
          FROM rh_expirations WHERE employee_id = ${id} ORDER BY expiry_date ASC, id ASC`),
    );
    const veAtestado = await pode(req, 'certificates.view');
    const atest = linhas<{
      id: number;
      issue_date: string;
      days: number;
      cid: string | null;
      doctor_name: string | null;
      doctor_crm: string | null;
      file_path: string | null;
    }>(
      await db.execute(sql`
        SELECT id, ${data('issue_date', 'issue_date')}, days, cid, doctor_name, doctor_crm, file_path
          FROM rh_medical_certificates WHERE employee_id = ${id} ORDER BY issue_date DESC, id DESC`),
    );
    const pontos = linhas<{
      id: number;
      points: number;
      category: string | null;
      reason: string;
      created_by_name: string | null;
      created_at: string;
    }>(
      await db.execute(sql`
        SELECT s.id, s.points, s.category, s.reason, u.name AS created_by_name, ${dataHora('s.created_at', 'created_at')}
          FROM rh_employee_scores s LEFT JOIN users u ON s.created_by = u.id
         WHERE s.employee_id = ${id} ORDER BY s.created_at DESC, s.id DESC`),
    );
    const elogios = linhas<{
      id: number;
      message: string;
      compliment_from: string | null;
      created_by_name: string | null;
      created_at: string;
    }>(
      await db.execute(sql`
        SELECT c.id, c.message, c.compliment_from, u.name AS created_by_name, ${dataHora('c.created_at', 'created_at')}
          FROM rh_employee_compliments c LEFT JOIN users u ON c.created_by = u.id
         WHERE c.employee_id = ${id} ORDER BY c.created_at DESC, c.id DESC`),
    );
    let salario: RH.FichaResposta['salario'] = null;
    if (
      (await pode(req, 'salary_history.view')) ||
      (await pode(req, 'salary_history.create')) ||
      (await pode(req, 'salary_history.delete'))
    ) {
      const itens = linhas<{
        id: number;
        salary: string;
        effective_date: string;
        reason: string | null;
        created_by_name: string | null;
      }>(
        await db.execute(sql`
          SELECT s.id, s.salary, ${data('s.effective_date', 'effective_date')}, s.reason, u.name AS created_by_name
            FROM rh_salary_history s LEFT JOIN users u ON s.created_by = u.id
           WHERE s.employee_id = ${id} ORDER BY s.effective_date DESC, s.id DESC`),
      );
      const dia = hoje();
      salario = {
        atual: itens.find((s) => s.effective_date <= dia)?.salary ?? null,
        itens: itens.map((s) => ({
          id: Number(s.id),
          valor: String(s.salary),
          vigencia: s.effective_date,
          motivo: s.reason,
          autor: s.created_by_name,
        })),
      };
    }
    const conta = await contaVinculada(db, id);
    const ligado = (vid: number | null, nome: string | null, ativo: number | null) =>
      vid ? { id: vid, nome: nome ?? '', inativo: Number(ativo ?? 1) !== 1 } : null;
    return {
      funcionario: {
        id,
        nome: f.full_name,
        cpf: RH.formatarCpf(f.cpf),
        nascimento: f.birth_date,
        sexo: (RH.GENEROS as readonly string[]).includes(f.gender) ? (f.gender as RH.Genero) : null,
        telefone: f.phone,
        email: f.email,
        endereco: {
          cep: f.address_zip,
          rua: f.address_street,
          numero: f.address_number,
          complemento: f.address_complement,
          bairro: f.address_neighborhood,
          cidade: f.address_city,
          uf: f.address_state,
        },
        departamento: ligado(f.department_id, f.department_name, f.department_active),
        cargo: ligado(f.job_position_id, f.position_title, f.position_active),
        admissao: f.admission_date,
        contrato: f.contract_type as RH.Contrato,
        status: f.status as RH.StatusFuncionario,
        desligamento: f.termination_date,
        afastamento: f.leave_date,
        retorno: f.return_date,
        conselho: {
          // NULL (cadastro antigo) fica '' e não vira 'N/A': o print.php esconde a
          // linha do conselho só quando a coluna é falsa (NULL, '' ou '0'); 'N/A'
          // gravado pelo formulário aparece. A ficha esconde os dois (show.php).
          sigla: f.regional_council ?? '',
          numero: f.council_number,
          validade: f.council_expiry,
        },
        aso: { ultimo: f.aso_admissional_date, proximo: f.aso_next_date },
        observacoes: f.notes,
        temFoto: Boolean(f.photo),
        anonimizado: f.anonymized_at !== null,
        anonimizadoEm: f.anonymized_at,
      },
      documentos: docs.filter((x) => x.doc_type !== 'Treinamento' && x.doc_type !== 'EPI').map(paraDoc),
      // DR4: a aba Treinamentos mostra os documentos de tipo Treinamento (paridade).
      treinamentos: docs.filter((x) => x.doc_type === 'Treinamento').map(paraDoc),
      epis: docs.filter((x) => x.doc_type === 'EPI').map(paraDoc),
      vencimentos: venc.map((x) => ({
        id: Number(x.id),
        tipo: x.type,
        titulo: x.title,
        emissao: x.issue_date,
        vence: x.expiry_date,
        situacao: situacaoDoVencimento(x.expiry_date, Number(x.alert_days)),
      })),
      atestados: atest.map((x) => ({
        id: Number(x.id),
        emissao: x.issue_date,
        dias: Number(x.days),
        retorno: somarDias(x.issue_date, Number(x.days)),
        ...(veAtestado
          ? { cid: x.cid, medico: x.doctor_name, crm: x.doctor_crm, temArquivo: Boolean(x.file_path) }
          : {}),
      })),
      pontos: {
        total: pontos.reduce((s, x) => s + Number(x.points), 0),
        itens: pontos.map((x) => ({
          id: Number(x.id),
          pontos: Number(x.points),
          categoria: x.category === '' ? null : x.category,
          motivo: x.reason,
          autor: x.created_by_name,
          data: x.created_at,
        })),
      },
      elogios: elogios.map((x) => ({
        id: Number(x.id),
        mensagem: x.message,
        de: x.compliment_from === '' ? null : x.compliment_from,
        autor: x.created_by_name,
        data: x.created_at,
      })),
      historico: historico.map((x) => ({
        id: Number(x.id),
        tipo: x.record_type,
        // XR29: o CID que o PHP gravava no registro de afastamento não sai.
        descricao: historicoSemCid(x.record_type, x.description),
        data: x.record_date,
        autor: x.user_name,
      })),
      salario,
      // XR6: o painel do acesso nunca traz a senha.
      acesso: conta
        ? {
            id: conta.id,
            login: conta.username,
            nome: conta.name,
            // EmployeeAccess::isPlaceholderEmail: o substituto vira "— (sem e-mail)" na tela.
            email: emailDeVerdade(conta.email),
            ativo: conta.active,
            ultimoAcesso: conta.lastLoginAt,
            trocaObrigatoria: conta.forcePasswordChange,
            admin: conta.isAdmin,
          }
        : null,
    } satisfies RH.FichaResposta;
  }

  // ---------------------------------------------------------------- edição (RHA52–RHA54, XR1, XR19)
  app.put(
    '/funcionarios/:id',
    {
      config: { perm: { todas: ['rh:employees.view', 'rh:employees.edit'] } },
      schema: { params: RH.ParamFuncionario },
    },
    async (req, reply) => {
      const grande = grandeDemais(req, reply);
      if (grande) return grande;
      const antigo = await buscarFuncionario(db, req.params.id);
      if (!antigo) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      // XR31 (seg1-04): o anonimizado não volta a receber nome e CPF nem
      // reativa a conta anon_* (o PHP deixava editar e reativava).
      if (antigo.anonymized_at) {
        reply.header('connection', 'close');
        return recusar(reply, M.anonimizadoNaoEdita, 409);
      }
      const lido = await lerFuncionario(req, reply);
      if ('resposta' in lido) return lido.resposta;
      const { dados, form } = lido;
      const v = await validarFuncionario(db, dados, antigo.id, antigo);
      if (v.erros.length > 0) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, v.erros, 422, v.campos);
      }
      let foto: ResultadoEnvio | null = null;
      if (veioArquivo(form)) {
        foto = await gravarArquivoRh(config, form, SUBPASTAS_RH.foto, { extensoes: EXTENSOES_FOTO });
        if (!foto.ok) return recusar(reply, M.falhaNoEnvio(foto.erro), 422, ['photo']);
      }
      const ctx = autenticado(req);
      const pendentes: AuditoriaPendente[] = [];
      const novaFoto = foto?.ok ? foto.token : antigo.photo;
      let notas: string[];
      try {
        notas = await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          const val = valoresDoFuncionario(dados);
          await t.execute(sql`
            UPDATE rh_employees SET full_name = ${val.full_name}, cpf = ${val.cpf}, birth_date = ${val.birth_date},
                gender = ${val.gender}, phone = ${val.phone}, email = ${val.email},
                address_street = ${val.address_street}, address_number = ${val.address_number},
                address_complement = ${val.address_complement}, address_neighborhood = ${val.address_neighborhood},
                address_city = ${val.address_city}, address_state = ${val.address_state}, address_zip = ${val.address_zip},
                job_position_id = ${val.job_position_id}, department_id = ${val.department_id},
                admission_date = ${val.admission_date}, contract_type = ${val.contract_type}, status = ${val.status},
                termination_date = ${val.termination_date}, leave_date = ${val.leave_date}, return_date = ${val.return_date},
                regional_council = ${val.regional_council}, council_number = ${val.council_number},
                council_expiry = ${val.council_expiry}, aso_admissional_date = ${val.aso_admissional_date},
                aso_next_date = ${val.aso_next_date}, photo = ${novaFoto}, notes = ${val.notes}
             WHERE id = ${antigo.id}`);
          const dia = hoje();
          const mudancas = detectarAlteracoes(antigo, dados);
          if (mudancas !== '') await registrar(t, antigo.id, 'alteracao', mudancas, dia, ctx.usuario.id);
          if (antigo.status !== dados.status) {
            await registrar(
              t,
              antigo.id,
              tipoDaMudancaDeSituacao(dados.status),
              M.registroStatus(antigo.status, dados.status),
              dia,
              ctx.usuario.id,
            );
          }
          if (Number(antigo.department_id ?? 0) !== Number(dados.department_id)) {
            await sincronizarDepartamento(t, antigo.id, val.department_id);
          }
          const ca = contextoDeAcesso(req, t, pendentes);
          const n: (string | null)[] = [];
          if (antigo.status !== dados.status) {
            if (dados.status === 'desligado') n.push(await ativarContaVinculada(ca, antigo.id, false));
            else if (antigo.status === 'desligado') n.push(await ativarContaVinculada(ca, antigo.id, true));
          }
          n.push(await sincronizarLogin(ca, antigo.id, antigo.cpf, dados.cpf));
          return n.filter((x): x is string => typeof x === 'string' && x !== '');
        });
      } catch (e) {
        await desfazerEnvio(foto);
        return falhou(reply, M.falhaCadastro, req, e);
      }
      // XR19: a foto antiga só sai depois do COMMIT.
      if (foto?.ok && antigo.photo) await apagarArquivoRh(config, antigo.photo);
      await gravarAuditorias(req, pendentes);
      const campos = camposAlterados(antigo as unknown as Record<string, unknown>, { ...dados });
      if (String(novaFoto ?? '') !== String(antigo.photo ?? '')) campos.push('photo');
      await ctx.auditar('update', 'employees', antigo.id, detalhesU2(campos));
      await esquecerPainel(redis, req);
      return sucesso(`${M.atualizado}${notas.length > 0 ? ` ${notas.join(' ')}` : ''}`, {
        id: antigo.id,
        avisos: notas,
      });
    },
  );

  // ---------------------------------------------------------------- exclusão (RHA99)
  app.delete(
    '/funcionarios/:id',
    {
      config: { perm: { todas: ['rh:employees.view', 'rh:employees.delete'] } },
      schema: { params: RH.ParamFuncionario },
    },
    async (req, reply) => {
      const f = await buscarFuncionario(db, req.params.id);
      if (!f) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      await db.execute(sql`DELETE FROM rh_employees WHERE id = ${f.id}`);
      if (f.photo) await apagarArquivoRh(config, f.photo);
      await autenticado(req).auditar('delete', 'employees', f.id, null);
      await esquecerPainel(redis, req);
      return sucesso(M.excluido);
    },
  );

  // ---------------------------------------------------------------- anonimização (RHA97, RHA98, XR9)
  app.post(
    '/funcionarios/:id/anonimizar',
    {
      config: { perm: { todas: ['rh:employees.view', 'rh:employees.delete'] } },
      schema: { params: RH.ParamFuncionario },
    },
    async (req, reply) => {
      const f = await buscarFuncionario(db, req.params.id);
      if (!f) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      if (f.status !== 'desligado') return recusar(reply, M.soDesligados);
      if (f.anonymized_at) return recusar(reply, M.jaAnonimizado);
      let r;
      try {
        r = await anonimizarFuncionario(db, config, gravadorDaApi(config), f.id);
      } catch (e) {
        return falhou(reply, M.falhaAnonimizar, req, e);
      }
      if (!r.ok) return falhou(reply, M.falhaAnonimizar, req, new Error('anonimização'));
      await gravarAuditorias(req, r.auditorias);
      if (r.contaAnonimizada !== null) await derrubarSessoes(req, [r.contaAnonimizada]);
      await esquecerPainel(redis, req);
      return sucesso(M.anonimizado);
    },
  );

  // ---------------------------------------------------------------- impressão (RHA30)
  app.get(
    '/funcionarios/:id/impressao',
    { config: { perm: 'rh:employees.view' }, schema: { params: RH.ParamFuncionario } },
    async (req, reply) => {
      const f = await buscarFuncionario(db, req.params.id);
      if (!f) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      const ficha = await montarFicha(req, f);
      const ctx = autenticado(req);
      await ctx.auditar('print', 'employees', f.id, null);
      return {
        ...ficha,
        // print.php: todos os documentos numa lista só.
        documentos: [...ficha.documentos, ...ficha.treinamentos, ...ficha.epis].sort((a, b) =>
          a.enviadoEm < b.enviadoEm ? 1 : a.enviadoEm > b.enviadoEm ? -1 : b.id - a.id,
        ),
        instituicao: await nomeDaMarca(db, config.APP_NAME, ctx.sessao.hospitalId),
        // print.php: date('d/m/Y H:i') no cabeçalho e 'H:i:s' no rodapé.
        geradoEm: agoraSaoPaulo(),
      };
    },
  );

  // ---------------------------------------------------------------- foto (DR5)
  app.get(
    '/funcionarios/:id/foto',
    { config: { perm: 'rh:employees.view' }, schema: { params: RH.ParamFuncionario } },
    async (req, reply) => {
      const [l] = linhas<{ photo: string | null }>(
        await db.execute(sql`SELECT photo FROM rh_employees WHERE id = ${req.params.id} LIMIT 1`),
      );
      if (!l?.photo) return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoNaoEncontrado);
      const real = await caminhoDoToken(PERFIL_RH, raizes, l.photo);
      if (!real) return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoIndisponivel);
      const mime = await mimeReal(real);
      if (!mime.startsWith('image/'))
        return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoIndisponivel);
      return enviarArquivoDoDisco(reply, real, {
        nome: `foto-${req.params.id}.${mime === 'image/png' ? 'png' : 'jpg'}`,
        mime,
        disposicao: 'inline',
        naoAcessivel: M.arquivoIndisponivel,
      });
    },
  );

  // ---------------------------------------------------------------- acesso ao portal pela ficha (RHA71)
  const permAcessoFicha = { todas: ['rh:employees.view', 'rh:employees.edit'] } as const;

  app.post(
    '/funcionarios/:id/acesso',
    { config: { perm: permAcessoFicha }, schema: { params: RH.ParamFuncionario } },
    async (req, reply) => {
      const f = await buscarFuncionario(db, req.params.id);
      if (!f) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      if (f.anonymized_at) return recusar(reply, M.anonimizadoSemAcesso);
      const pendentes: AuditoriaPendente[] = [];
      const r = await db.transaction(async (tx) =>
        garantirAcesso(contextoDeAcesso(req, tx as unknown as Db, pendentes), paraAcesso(f)),
      );
      await gravarAuditorias(req, pendentes);
      if (r.status === 'error') return recusar(reply, r.mensagem);
      return sucesso(r.mensagem, { acesso: { status: r.status, mensagem: r.mensagem } });
    },
  );

  app.post(
    '/funcionarios/:id/acesso/redefinir',
    { config: { perm: permAcessoFicha }, schema: { params: RH.ParamFuncionario } },
    async (req, reply) => {
      const f = await buscarFuncionario(db, req.params.id);
      if (!f) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      // XR31: anonimizado não tem a senha redefinida (o PHP gravava 01011900 e reativava a conta).
      if (f.anonymized_at) return recusar(reply, M.anonimizadoSemRedefinir, 409);
      const pendentes: AuditoriaPendente[] = [];
      const r = await redefinirSenhaPadrao(contextoDeAcesso(req, db, pendentes), paraAcesso(f));
      await gravarAuditorias(req, pendentes);
      if (!r.ok) {
        if (r.motivo === 'admin') return recusar(reply, M.contaAdministrador, 403);
        if (r.motivo === 'permissoes') return recusar(reply, M.contaComPermissoesAlem, 403);
        return recusar(reply, M.semAcessoAinda);
      }
      await derrubarSessoes(req, [r.userId]);
      return sucesso(M.senhaRedefinida);
    },
  );

  app.get(
    '/funcionarios/:id/acesso/contas-livres',
    { config: { perm: permAcessoFicha }, schema: { params: RH.ParamFuncionario } },
    async (req, reply) => {
      const f = await buscarFuncionario(db, req.params.id);
      if (!f) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      const podeConfirmar = await pode(req, 'employee_access.manage');
      if (f.anonymized_at || (await contaVinculada(db, f.id))) return { contas: [], podeConfirmar };
      return { contas: await contasLivres(db, podeConfirmar), podeConfirmar } satisfies RH.ContasLivres;
    },
  );

  app.post(
    '/funcionarios/:id/acesso/vincular',
    {
      config: { perm: permAcessoFicha },
      schema: { params: RH.ParamFuncionario, body: RH.VincularUsuarioEntrada },
    },
    async (req, reply) => {
      const f = await buscarFuncionario(db, req.params.id);
      if (!f) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      if (f.anonymized_at) return recusar(reply, M.anonimizadoSemRedefinir, 409);
      const opcoes = {
        podeConfirmar: await pode(req, 'employee_access.manage'),
        confirmado: req.body.confirmar,
      };
      const pendentes: AuditoriaPendente[] = [];
      const r = await db.transaction(async (tx) =>
        vincularContaExistente(
          contextoDeAcesso(req, tx as unknown as Db, pendentes),
          paraAcesso(f),
          req.body.user_id,
          opcoes,
        ),
      );
      await gravarAuditorias(req, pendentes);
      if (!r.ok) {
        if (r.exigeConfirmacao) {
          return reply.code(409).send({
            erro: 'confirmar',
            mensagem: r.mensagem,
            erros: [r.mensagem],
            exigeConfirmacao: true,
          });
        }
        return recusar(reply, r.mensagem, r.status);
      }
      return sucesso(r.mensagem);
    },
  );

  // ---------------------------------------------------------------- CEP (DR1)
  app.get(
    // O CEP vai na query string, nunca no caminho: o log do pedido grava só o
    // caminho (logSeguro.caminhoSemQuery), e o CEP não pode parar no log (DR1).
    '/cep',
    {
      config: { perm: ['rh:employees.create', 'rh:employees.edit'] },
      schema: { querystring: z.object({ cep: z.string().max(20).default('') }) },
    },
    async (req, reply) => {
      if (!(await pode(req, 'employees.view'))) return semPermissao(reply);
      const r = await consultarCep(req, req.query.cep);
      if (!r.ok) return recusar(reply, r.mensagem, r.status);
      return r.endereco;
    },
  );
};

/** date('Y-m-d', strtotime("$emissao +$dias days")). */
/** O WHERE de uma lista de condições (nenhuma: sem WHERE). */
function onde(partes: SQL[]): SQL {
  return partes.length > 0 ? sql`WHERE ${sql.join(partes, sql` AND `)}` : sql``;
}

/** Linhas do CSV por consulta (XR36): o que fica na memória por exportação. */
export const LOTE_CSV = 500;

const CABECALHO_CSV = [
  'Nome',
  'CPF',
  'Nascimento',
  'Sexo',
  'Telefone',
  'E-mail',
  'Cargo',
  'Departamento',
  'Admissão',
  'Contrato',
  'Status',
];

interface LinhaCsv {
  id: number;
  full_name: string;
  cpf: string;
  birth_date: string | null;
  gender: string;
  phone: string | null;
  email: string | null;
  position_title: string | null;
  department_name: string | null;
  admission_date: string | null;
  contract_type: string;
  status: string;
}

/** Uma linha do CSV como o export() do PHP (CPF formatado, datas d/m/Y, '-' sem cargo/departamento). */
function linhaDoFuncionario(e: LinhaCsv): string {
  return linhaCsv(
    [
      e.full_name,
      RH.formatarCpf(e.cpf),
      formatarDataPhp(e.birth_date),
      e.gender,
      e.phone,
      e.email,
      e.position_title ?? '-',
      e.department_name ?? '-',
      formatarDataPhp(e.admission_date),
      e.contract_type,
      e.status,
    ].map((v) => (v === null ? null : celulaSegura(v))),
  );
}

export function somarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  const t = Date.UTC(a, m - 1, d) + dias * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
