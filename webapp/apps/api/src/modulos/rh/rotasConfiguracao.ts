/**
 * Abas do RH na Administração central desta parte (docs/porte-rh.md
 * RHA9, RHA31–RHA38, RHA90–RHA96): Departamentos, Cargos e "Acessos dos
 * funcionários" com o reenvio em massa da senha padrão. Rotas sob
 * {BASE_PATH}/api/rh/config.
 *
 * Portas como no PHP: a aba (departments.view, positions.view,
 * employee_access.view — o Core\AdminPanel e o gate do roteador) E a ação.
 * As abas de aniversariantes (c) e catálogo de vacinas (b) entram com as
 * suas partes.
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { gravadorDaApi } from '../../nucleo/contas';
import {
  ReenvioRecusado,
  garantirAcesso,
  planoReenvio,
  redefinirSenhaPadrao,
  reenviarSenhaPadrao,
  visaoGeral,
  type AuditoriaPendente,
} from './acessos';
import { bytesUtf8, caracteres, linhas, naoEncontrado, recusar, responderRecusa, sucesso } from './comum';
import {
  buscarFuncionario,
  conferirVinculo,
  naTransacaoDoFuncionario,
  travarFuncionario,
} from './funcionarios';
import {
  contextoDeAcesso,
  derrubarSessoes,
  emailDeVerdade,
  gravarAuditorias,
  paraAcesso,
  pode,
} from './rotasFuncionarios';

const M = RH.MENSAGENS_RH;
const ParamId = z.object({ id: z.coerce.number().int().positive().max(4294967295) });

/** Nome/título obrigatório (já conferido) e os tetos das colunas (XR13). */
function tetos(rotulo: string, nome: string, max: number, descricao: string): string[] {
  const e: string[] = [];
  if (caracteres(nome) > max) e.push(M.textoLongo(rotulo, max));
  if (bytesUtf8(descricao) > 65_535) e.push(M.textoLongo('Descrição', 65_535));
  return e;
}

export const rotasDaConfiguracao: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;

  // ================================================================ departamentos
  app.get('/departamentos', { config: { perm: 'rh:departments.view' } }, async (req) => {
    const l = linhas<{
      id: number;
      name: string;
      description: string | null;
      active: number;
      employee_count: number;
    }>(
      await db.execute(sql`
        SELECT d.id, d.name, d.description, d.active,
               (SELECT COUNT(*) FROM rh_employees e WHERE e.department_id = d.id AND e.status = 'ativo') AS employee_count
          FROM rh_departments d ORDER BY d.name, d.id`),
    );
    return {
      itens: l.map((d) => ({
        id: Number(d.id),
        nome: d.name,
        descricao: d.description,
        ativo: Number(d.active) === 1,
        funcionarios: Number(d.employee_count),
      })),
      podeCriar: await pode(req, 'departments.create'),
      podeEditar: await pode(req, 'departments.edit'),
      podeExcluir: await pode(req, 'departments.delete'),
    };
  });

  app.get(
    '/departamentos/:id',
    {
      config: { perm: { todas: ['rh:departments.view', 'rh:departments.edit'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const [d] = linhas<{ id: number; name: string; description: string | null; active: number }>(
        await db.execute(
          sql`SELECT id, name, description, active FROM rh_departments WHERE id = ${req.params.id} LIMIT 1`,
        ),
      );
      if (!d) return naoEncontrado(reply, M.departamentoNaoEncontrado);
      return { id: Number(d.id), nome: d.name, descricao: d.description, ativo: Number(d.active) === 1 };
    },
  );

  /** DepartmentController::nomeEmUso (na collation do banco, como a chave única). */
  async function nomeEmUso(nome: string, exceto: number): Promise<boolean> {
    const [l] = linhas<{ n: number }>(
      await db.execute(
        sql`SELECT COUNT(*) AS n FROM rh_departments WHERE name = ${nome} AND id <> ${exceto}`,
      ),
    );
    return Number(l?.n ?? 0) > 0;
  }

  app.post(
    '/departamentos',
    {
      config: { perm: { todas: ['rh:departments.view', 'rh:departments.create'] } },
      schema: { body: RH.DepartamentoEntrada },
    },
    async (req, reply) => {
      const d = req.body;
      if (d.name === '' || d.name === '0') return recusar(reply, M.nomeObrigatorioDepto);
      if (await nomeEmUso(d.name, 0)) return recusar(reply, M.departamentoDuplicado);
      const ruins = tetos('Nome', d.name, 150, d.description);
      if (ruins.length > 0) return recusar(reply, ruins);
      const r = await db.execute(
        sql`INSERT INTO rh_departments (name, description, active) VALUES (${d.name}, ${d.description}, ${d.active ? 1 : 0})`,
      );
      const id = Number((r as unknown as [{ insertId: number }])[0].insertId);
      await autenticado(req).auditar('create', 'departments', id, null);
      return sucesso(M.departamentoCriado, { id });
    },
  );

  app.put(
    '/departamentos/:id',
    {
      config: { perm: { todas: ['rh:departments.view', 'rh:departments.edit'] } },
      schema: { params: ParamId, body: RH.DepartamentoEntrada },
    },
    async (req, reply) => {
      const d = req.body;
      const id = req.params.id;
      if (d.name === '' || d.name === '0') return recusar(reply, M.nomeObrigatorioDepto);
      // XR15: id inexistente é 404 (o PHP respondia "atualizado", PDR8).
      const [existe] = linhas<{ id: number }>(
        await db.execute(sql`SELECT id FROM rh_departments WHERE id = ${id} LIMIT 1`),
      );
      if (!existe) return naoEncontrado(reply, M.departamentoNaoEncontrado);
      if (await nomeEmUso(d.name, id)) return recusar(reply, M.departamentoDuplicado);
      const ruins = tetos('Nome', d.name, 150, d.description);
      if (ruins.length > 0) return recusar(reply, ruins);
      await db.execute(
        sql`UPDATE rh_departments SET name = ${d.name}, description = ${d.description}, active = ${d.active ? 1 : 0} WHERE id = ${id}`,
      );
      await autenticado(req).auditar('update', 'departments', id, null);
      return sucesso(M.departamentoAtualizado);
    },
  );

  app.delete(
    '/departamentos/:id',
    {
      config: { perm: { todas: ['rh:departments.view', 'rh:departments.delete'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const id = req.params.id;
      const [n] = linhas<{ n: number }>(
        await db.execute(sql`SELECT COUNT(*) AS n FROM rh_employees WHERE department_id = ${id}`),
      );
      if (Number(n?.n ?? 0) > 0) return recusar(reply, M.comFuncionarios, 409);
      const r = await db.execute(sql`DELETE FROM rh_departments WHERE id = ${id}`);
      if ((r as unknown as [{ affectedRows: number }])[0].affectedRows === 0) {
        return naoEncontrado(reply, M.departamentoNaoEncontrado);
      }
      await autenticado(req).auditar('delete', 'departments', id, null);
      return sucesso(M.departamentoExcluido);
    },
  );

  // ================================================================ cargos
  /** Os departamentos do select do cargo: os ativos e o gravado inativo, marcado (XR1). */
  async function departamentosDoSelect(gravado: number | null): Promise<RH.OpcaoRh[]> {
    return linhas<{ id: number; name: string; active: number }>(
      await db.execute(sql`
        SELECT id, name, active FROM rh_departments WHERE active = 1 OR id = ${gravado ?? 0} ORDER BY name, id`),
    ).map((d) => ({ id: Number(d.id), rotulo: d.name, inativo: Number(d.active) !== 1 }));
  }

  app.get('/cargos', { config: { perm: 'rh:positions.view' } }, async (req) => {
    const l = linhas<{
      id: number;
      title: string;
      department_name: string | null;
      department_active: number | null;
      description: string | null;
      active: number;
      employee_count: number;
    }>(
      await db.execute(sql`
        SELECT j.id, j.title, d.name AS department_name, d.active AS department_active, j.description, j.active,
               (SELECT COUNT(*) FROM rh_employees e WHERE e.job_position_id = j.id AND e.status = 'ativo') AS employee_count
          FROM rh_job_positions j LEFT JOIN rh_departments d ON j.department_id = d.id
         ORDER BY j.title, j.id`),
    );
    return {
      itens: l.map((c) => ({
        id: Number(c.id),
        titulo: c.title,
        departamento: c.department_name,
        departamentoInativo: c.department_active !== null && Number(c.department_active) !== 1,
        descricao: c.description,
        ativo: Number(c.active) === 1,
        funcionarios: Number(c.employee_count),
      })),
      departamentos: await departamentosDoSelect(null),
      podeCriar: await pode(req, 'positions.create'),
      podeEditar: await pode(req, 'positions.edit'),
      podeExcluir: await pode(req, 'positions.delete'),
    };
  });

  app.get(
    '/cargos/:id',
    { config: { perm: { todas: ['rh:positions.view', 'rh:positions.edit'] } }, schema: { params: ParamId } },
    async (req, reply) => {
      const [c] = linhas<{
        id: number;
        title: string;
        department_id: number | null;
        description: string | null;
        active: number;
      }>(
        await db.execute(
          sql`SELECT id, title, department_id, description, active FROM rh_job_positions WHERE id = ${req.params.id} LIMIT 1`,
        ),
      );
      if (!c) return naoEncontrado(reply, M.cargoNaoEncontrado);
      const dep = c.department_id === null ? null : Number(c.department_id);
      return {
        id: Number(c.id),
        titulo: c.title,
        departamentoId: dep,
        descricao: c.description,
        ativo: Number(c.active) === 1,
        departamentos: await departamentosDoSelect(dep),
      };
    },
  );

  /** Título (XR15: obrigatório no app), tetos e o departamento (XR1). */
  async function conferirCargo(d: RH.CargoEntrada, gravado: number | null): Promise<string[]> {
    if (d.title === '' || d.title === '0') return [M.tituloObrigatorio];
    const e = tetos('Título', d.title, 150, d.description);
    const dep = await conferirVinculo(db, 'rh_departments', d.department_id, gravado);
    if (dep) e.push(dep);
    return e;
  }

  app.post(
    '/cargos',
    {
      config: { perm: { todas: ['rh:positions.view', 'rh:positions.create'] } },
      schema: { body: RH.CargoEntrada },
    },
    async (req, reply) => {
      const d = req.body;
      const ruins = await conferirCargo(d, null);
      if (ruins.length > 0) return recusar(reply, ruins);
      const r = await db.execute(sql`
        INSERT INTO rh_job_positions (title, department_id, description, active)
        VALUES (${d.title}, ${d.department_id > 0 ? d.department_id : null}, ${d.description}, ${d.active ? 1 : 0})`);
      const id = Number((r as unknown as [{ insertId: number }])[0].insertId);
      await autenticado(req).auditar('create', 'job_positions', id, null);
      return sucesso(M.cargoCriado, { id });
    },
  );

  app.put(
    '/cargos/:id',
    {
      config: { perm: { todas: ['rh:positions.view', 'rh:positions.edit'] } },
      schema: { params: ParamId, body: RH.CargoEntrada },
    },
    async (req, reply) => {
      const d = req.body;
      const id = req.params.id;
      const [c] = linhas<{ department_id: number | null }>(
        await db.execute(sql`SELECT department_id FROM rh_job_positions WHERE id = ${id} LIMIT 1`),
      );
      if (!c) return naoEncontrado(reply, M.cargoNaoEncontrado);
      const ruins = await conferirCargo(d, c.department_id === null ? null : Number(c.department_id));
      if (ruins.length > 0) return recusar(reply, ruins);
      await db.execute(sql`
        UPDATE rh_job_positions SET title = ${d.title}, department_id = ${d.department_id > 0 ? d.department_id : null},
               description = ${d.description}, active = ${d.active ? 1 : 0}
         WHERE id = ${id}`);
      await autenticado(req).auditar('update', 'job_positions', id, null);
      return sucesso(M.cargoAtualizado);
    },
  );

  app.delete(
    '/cargos/:id',
    {
      config: { perm: { todas: ['rh:positions.view', 'rh:positions.delete'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const id = req.params.id;
      const [n] = linhas<{ n: number }>(
        await db.execute(sql`SELECT COUNT(*) AS n FROM rh_employees WHERE job_position_id = ${id}`),
      );
      if (Number(n?.n ?? 0) > 0) return recusar(reply, M.comFuncionarios, 409);
      const r = await db.execute(sql`DELETE FROM rh_job_positions WHERE id = ${id}`);
      if ((r as unknown as [{ affectedRows: number }])[0].affectedRows === 0)
        return naoEncontrado(reply, M.cargoNaoEncontrado);
      await autenticado(req).auditar('delete', 'job_positions', id, null);
      return sucesso(M.cargoExcluido);
    },
  );

  // ================================================================ acessos dos funcionários
  const permGerenciar = { todas: ['rh:employee_access.view', 'rh:employee_access.manage'] } as const;

  app.get('/acessos', { config: { perm: 'rh:employee_access.view' } }, async (req) => {
    const l = await visaoGeral(db);
    let com = 0;
    for (const r of l) if (r.user_id) com++;
    return {
      linhas: l.map((r) => ({
        funcionarioId: Number(r.id),
        nome: r.full_name,
        email: emailDeVerdade(r.user_email),
        departamento: r.department_name,
        // seg1-06 (DR16): o login criado pelo RH é o CPF; o que é igual ao CPF
        // do funcionário sai mascarado como o CPF da lista (XR7). O login
        // inteiro continua na ficha.
        login:
          r.username !== null && r.username === RH.cpfDigitos(r.cpf)
            ? RH.mascararCpf(r.username)
            : r.username,
        contaAtiva: r.user_active === null ? null : Number(r.user_active) === 1,
        ultimoAcesso: r.last_login_at,
        trocaObrigatoria: r.force_password_change === null ? null : Number(r.force_password_change) === 1,
      })),
      comAcesso: com,
      semAcesso: l.length - com,
      podeGerenciar: await pode(req, 'employee_access.manage'),
    } satisfies RH.VisaoGeralAcessos;
  });

  /**
   * Criar para todos (RHA92), com as correções da revisão 1:
   *  - trava GET_LOCK própria (carga1-03): o segundo pedido, de outra aba ou
   *    de outra pessoa, recebe 409 em vez de disputar os mesmos funcionários e
   *    morrer com ER_DUP_ENTRY;
   *  - a auditoria de cada conta vai logo depois do COMMIT daquele
   *    funcionário, e a de create_all num finally com as contagens parciais
   *    (seg1-05/carga1-02: antes, uma falha no meio descartava as auditorias
   *    das contas já criadas; o PHP audita cada uma);
   *  - a falha de um funcionário conta em "Falhas" e o laço segue (só a
   *    classe e o código do erro vão para o log).
   */
  app.post('/acessos/criar-todos', { config: { perm: permGerenciar } }, async (req, reply) => {
    const conexao = await req.server.deps.banco.pool.getConnection();
    const nomeTrava = "CONCAT('unificar.rh_criar_acessos.', MD5(DATABASE()))";
    try {
      const [l] = await conexao.query(`SELECT GET_LOCK(${nomeTrava}, 0) AS ok`);
      if (Number((l as { ok: number | null }[])[0]?.ok) !== 1) {
        return recusar(reply, M.criarTodosEmAndamento, 409);
      }
      let criados = 0;
      let vinculados = 0;
      let falhas = 0;
      const mensagens: string[] = [];
      try {
        // Lida dentro da trava: quem já ganhou conta num pedido anterior fica de fora.
        for (const r of await visaoGeral(db)) {
          if (r.user_id) continue;
          const pendentes: AuditoriaPendente[] = [];
          let res;
          try {
            // seg2-01 (revisão 2): a linha é relida travada dentro da transação
            // deste funcionário; se foi anonimizada, desligada ou apagada depois
            // da visão geral, fica de fora (a conta nunca sai com o CPF de antes).
            res = await db.transaction(async (tx) => {
              const t = tx as unknown as Db;
              const atual = await travarFuncionario(t, Number(r.id));
              if (!atual || atual.anonymized_at || atual.status !== 'ativo') return null;
              return garantirAcesso(contextoDeAcesso(req, t, pendentes), paraAcesso(atual));
            });
          } catch (e) {
            const x = e as { name?: string; code?: string; errno?: number };
            req.log.error(
              { tipo: x?.name ?? 'Error', codigo: x?.code ?? null, errno: x?.errno ?? null },
              'rh: criar acesso falhou',
            );
            falhas++;
            if (mensagens.length < 5) mensagens.push(`${r.full_name}: ${M.criarTodosFalhaGravar}`);
            continue;
          }
          if (res === null) continue;
          // DR13: depois do COMMIT deste funcionário, não do laço inteiro.
          await gravarAuditorias(req, pendentes);
          if (res.status === 'created') criados++;
          else if (res.status === 'linked') vinculados++;
          else if (res.status === 'error') {
            falhas++;
            if (mensagens.length < 5) mensagens.push(`${r.full_name}: ${res.mensagem}`);
          }
        }
      } finally {
        // Só as contagens (o PHP gravava em details.new), também quando o laço quebra.
        await autenticado(req).auditar('employee_access.create_all', 'users', null, {
          new: { created: criados, linked: vinculados, errors: falhas },
        });
      }
      let mensagem = `Acessos criados: ${criados}. Usuários existentes vinculados: ${vinculados}.`;
      if (falhas) mensagem += ` Falhas: ${falhas}.`;
      if (criados) mensagem += M.criarTodosSenha;
      return {
        ...sucesso(mensagem),
        resultado: { criados, vinculados, falhas, mensagens } satisfies RH.ResultadoCriarTodos,
      };
    } finally {
      try {
        await conexao.query(`SELECT RELEASE_LOCK(${nomeTrava})`);
      } catch {
        // conexão perdida: o banco solta a trava junto com a conexão
      }
      conexao.release();
    }
  });

  app.post(
    '/acessos/:id',
    { config: { perm: permGerenciar }, schema: { params: ParamId } },
    async (req, reply) => {
      const f = await buscarFuncionario(db, req.params.id);
      if (!f || f.anonymized_at) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      const pendentes: AuditoriaPendente[] = [];
      let r;
      try {
        // seg2-01: o CPF, o nome e o nascimento vêm da linha travada.
        r = await naTransacaoDoFuncionario(
          db,
          f.id,
          { status: 404, mensagem: M.funcionarioNaoEncontrado },
          (t, atual) => garantirAcesso(contextoDeAcesso(req, t, pendentes), paraAcesso(atual)),
        );
      } catch (e) {
        const recusa = responderRecusa(reply, e);
        if (recusa) return recusa;
        throw e;
      }
      await gravarAuditorias(req, pendentes);
      if (r.status === 'error') return recusar(reply, r.mensagem);
      return sucesso(r.mensagem, { acesso: { status: r.status, mensagem: r.mensagem } });
    },
  );

  app.post(
    '/acessos/:id/redefinir',
    { config: { perm: permGerenciar }, schema: { params: ParamId } },
    async (req, reply) => {
      const f = await buscarFuncionario(db, req.params.id);
      if (!f) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      // XR31: anonimizado não tem a senha redefinida (o PHP gravava 01011900 e reativava a conta).
      if (f.anonymized_at) return recusar(reply, M.anonimizadoSemRedefinir, 409);
      const pendentes: AuditoriaPendente[] = [];
      let r;
      try {
        r = await naTransacaoDoFuncionario(
          db,
          f.id,
          { status: 409, mensagem: M.anonimizadoSemRedefinir },
          (t, atual) => redefinirSenhaPadrao(contextoDeAcesso(req, t, pendentes), paraAcesso(atual)),
        );
      } catch (e) {
        const recusa = responderRecusa(reply, e);
        if (recusa) return recusa;
        throw e;
      }
      await gravarAuditorias(req, pendentes);
      if (!r.ok) {
        if (r.motivo === 'admin') return recusar(reply, M.contaAdministrador, 403);
        if (r.motivo === 'permissoes') return recusar(reply, M.contaComPermissoesAlem, 403);
        return recusar(reply, M.semAcessoCrieAntes);
      }
      await derrubarSessoes(req, [r.userId]);
      return sucesso(M.senhaRedefinida(r.regra));
    },
  );

  // ---------------------------------------------------------------- reenvio em massa (RHA93–RHA96)
  app.get(
    '/acessos/reenvio',
    {
      config: { perm: 'rh:employee_access.view' },
      schema: { querystring: z.object({ escopo: z.string().max(20).optional() }) },
    },
    async (req) => {
      const todos = req.query.escopo === 'todos';
      const eu = autenticado(req).usuario.id;
      const plano = await planoReenvio(db, todos, false, eu);
      const gerencia = await pode(req, 'employee_access.manage');
      // Os nomes (para avisar as pessoas) só para quem pode executar, como a tela do PHP.
      const pessoa = (c: { employee_id: number; full_name: string }) => ({
        funcionarioId: c.employee_id,
        nome: gerencia ? c.full_name : '',
      });
      return {
        escopo: todos ? 'todos' : 'padrao',
        // web1-04: sem o login (o CPF); a própria conta vem calculada pela sessão.
        seraoRedefinidas: plano.redefinir.map((c) => ({ ...pessoa(c), propriaConta: c.user_id === eu })),
        fora: RH.MOTIVOS_DA_PREVIA.filter((m) => (plano.fora[m]?.length ?? 0) > 0).map((m) => ({
          motivo: m,
          texto: RH.TEXTOS_DA_PREVIA[m],
          pessoas: (plano.fora[m] ?? []).map(pessoa),
        })),
        semVinculoFormatoAntigo: plano.semVinculoFormatoAntigo,
        limiteTela: RH.LIMITES_RH.reenvioLimiteTela,
        podeGerenciar: gerencia,
      } satisfies RH.PreviaReenvio;
    },
  );

  app.post(
    '/acessos/reenvio',
    { config: { perm: permGerenciar }, schema: { body: RH.ReenvioEntrada } },
    async (req, reply) => {
      const { escopo, confirmacao, esperado } = req.body;
      if (confirmacao.trim().toUpperCase() !== RH.CONFIRMACAO_REENVIO)
        return recusar(reply, M.reenvioConfirmacaoErrada);
      if (esperado > RH.LIMITES_RH.reenvioLimiteTela) return recusar(reply, M.reenvioDemais);
      const ctx = autenticado(req);
      let saida;
      try {
        saida = await reenviarSenhaPadrao(
          req.server.deps.banco,
          gravadorDaApi(config),
          escopo === 'todos',
          ctx.usuario.id,
          esperado,
          'tela',
        );
      } catch (e) {
        if (e instanceof ReenvioRecusado) {
          return recusar(reply, e.motivo === 'em_andamento' ? M.reenvioEmAndamento : M.reenvioMudou, 409);
        }
        // Só a classe e o código: a mensagem do banco pode trazer valores da linha.
        const x = e as { name?: string; code?: string; errno?: number };
        req.log.error(
          { tipo: x?.name ?? 'Error', codigo: x?.code ?? null, errno: x?.errno ?? null },
          'rh: reenvio falhou',
        );
        return reply.code(500).send({ erro: 'falha', mensagem: M.reenvioFalha, erros: [M.reenvioFalha] });
      }
      await gravarAuditorias(req, saida.auditorias);
      await derrubarSessoes(req, saida.resultado.contas);
      const fora = Object.values(saida.resultado.fora).reduce((s, n) => s + (n ?? 0), 0);
      const mensagem = M.reenvioFeito(saida.resultado.redefinidas, fora, saida.resultado.propriaConta);
      return {
        redefinidas: saida.resultado.redefinidas,
        fora,
        propriaConta: saida.resultado.propriaConta,
        mensagem,
      } satisfies RH.ReenvioResposta;
    },
  );
};
