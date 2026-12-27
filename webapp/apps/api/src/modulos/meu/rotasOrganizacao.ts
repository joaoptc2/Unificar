/**
 * Rotas do Hoje, da agenda, das notas, das tarefas, das solicitações e dos
 * formulários (docs/porte-meu-espaco.md §3.1). Permissões por ação (MS8):
 * GET exige o `view` do assunto; gravar exige o `manage`; pedir e enviar
 * formulário exigem `solicitacoes.enviar`; responder exige
 * `solicitacoes.responder`. O CSRF e a origem são do contexto autenticado
 * do núcleo (MS9). Toda consulta filtra por quem está logado (MS3).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ErroApi, Meu } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { QUALQUER_CHAVE_DO_MEU, agoraDe, euDe, hojeDe, idDe, recusar, type Relogio } from './comum';
import * as F from './formularios';
import * as O from './organizacao';
import * as S from './solicitacoes';

const M = Meu.MENSAGENS_MEU;
const erros = { 400: ErroApi, 403: ErroApi, 404: ErroApi, 409: ErroApi, 422: ErroApi };
const Gravacao = Meu.GravacaoMeuResposta;
const ParamId = Meu.ParamId;

const ConsultaEditar = z.object({ editar: z.string().max(20).optional() });
const SalvoFormulario = Gravacao.extend({ congelado: z.boolean() });

export function rotasDaOrganizacao(relogio: Relogio): FastifyPluginAsyncZod {
  return async (app) => {
    const { db } = app.deps.banco;

    // ------------------------------------------------------------ Hoje
    app.get(
      '/hoje',
      { config: { perm: QUALQUER_CHAVE_DO_MEU }, schema: { response: { 200: Meu.HojeResposta, ...erros } } },
      async (req) => {
        const eu = euDe(req);
        const p = autenticado(req).permissoes;
        const pode = async (chave: string) => p.pode(eu.id, 'meu', chave);
        const dataHora = agoraDe(relogio);
        return O.hoje(
          db,
          eu,
          {
            agenda: await pode('agenda.view'),
            tarefas: await pode('tarefas.view'),
            notas: await pode('notas.view'),
            solicitacoes: await pode('solicitacoes.view'),
          },
          { dia: dataHora.slice(0, 10), hora: Number(dataHora.slice(11, 13)), dataHora },
        );
      },
    );

    // ------------------------------------------------------------ agenda
    app.get(
      '/agenda',
      {
        config: { perm: 'meu:agenda.view' },
        schema: { querystring: Meu.ConsultaAgenda, response: { 200: Meu.AgendaResposta, ...erros } },
      },
      async (req) => O.agenda(db, euDe(req).id, req.query, hojeDe(relogio)),
    );
    app.get(
      '/agenda/eventos/:id',
      {
        config: { perm: 'meu:agenda.view' },
        schema: { params: ParamId, response: { 200: Meu.EventoResposta, ...erros } },
      },
      async (req, reply) => {
        try {
          return await O.evento(db, euDe(req).id, idDe(req.params));
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.post(
      '/agenda/eventos',
      {
        config: { perm: { todas: ['meu:agenda.view', 'meu:agenda.manage'] } },
        schema: { body: Meu.EventoEntrada, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          const id = await O.criarEvento(db, euDe(req).id, req.body);
          return { id, mensagem: M.compromissoCriado, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.put(
      '/agenda/eventos/:id',
      {
        config: { perm: { todas: ['meu:agenda.view', 'meu:agenda.manage'] } },
        schema: { params: ParamId, body: Meu.EventoEntrada, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          await O.editarEvento(db, euDe(req).id, idDe(req.params), req.body);
          return { id: idDe(req.params), mensagem: M.compromissoAtualizado, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.delete(
      '/agenda/eventos/:id',
      {
        config: { perm: { todas: ['meu:agenda.view', 'meu:agenda.manage'] } },
        schema: { params: ParamId, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          await O.excluirEvento(db, euDe(req).id, idDe(req.params));
          return { mensagem: M.compromissoExcluido, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );

    // ------------------------------------------------------------ notas
    app.get(
      '/notas',
      {
        config: { perm: 'meu:notas.view' },
        schema: { querystring: Meu.ConsultaNotas, response: { 200: Meu.ListaNotasResposta, ...erros } },
      },
      // `!empty($_GET['arquivadas'])`: qualquer valor não vazio e diferente de "0".
      // Em páginas por orçamento de bytes (revisão 1, carga1-05 estendido).
      async (req) =>
        O.listaDeNotas(
          db,
          euDe(req).id,
          !Meu.vazioPhp(req.query.arquivadas ?? ''),
          Meu.inicioDaLista(req.query.inicio),
        ),
    );
    app.get(
      '/notas/:id',
      {
        config: { perm: 'meu:notas.view' },
        schema: { params: ParamId, response: { 200: Meu.NotaResposta, ...erros } },
      },
      async (req, reply) => {
        try {
          return await O.nota(db, euDe(req).id, idDe(req.params));
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.post(
      '/notas',
      {
        config: { perm: { todas: ['meu:notas.view', 'meu:notas.manage'] } },
        schema: { body: Meu.NotaEntrada, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          const id = await O.criarNota(db, euDe(req).id, req.body);
          return { id, mensagem: M.notaCriada, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.put(
      '/notas/:id',
      {
        config: { perm: { todas: ['meu:notas.view', 'meu:notas.manage'] } },
        schema: { params: ParamId, body: Meu.NotaEntrada, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          await O.editarNota(db, euDe(req).id, idDe(req.params), req.body);
          return { id: idDe(req.params), mensagem: M.notaSalva, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    for (const [acao, campo] of [
      ['fixar', 'fixada'],
      ['arquivar', 'arquivada'],
    ] as const) {
      app.post(
        `/notas/:id/${acao}`,
        {
          config: { perm: { todas: ['meu:notas.view', 'meu:notas.manage'] } },
          schema: { params: ParamId, response: { 200: Meu.NotaResposta, ...erros } },
        },
        async (req, reply) => {
          try {
            const eu = euDe(req).id;
            await O.alternarNota(db, eu, idDe(req.params), campo);
            return await O.nota(db, eu, idDe(req.params));
          } catch (e) {
            return recusar(reply, e);
          }
        },
      );
    }
    app.delete(
      '/notas/:id',
      {
        config: { perm: { todas: ['meu:notas.view', 'meu:notas.manage'] } },
        schema: { params: ParamId, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          await O.excluirNota(db, euDe(req).id, idDe(req.params));
          return { mensagem: M.notaExcluida, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );

    // ------------------------------------------------------------ tarefas
    app.get(
      '/tarefas',
      {
        config: { perm: 'meu:tarefas.view' },
        schema: { querystring: Meu.ConsultaTarefas, response: { 200: Meu.ListaTarefasResposta, ...erros } },
      },
      // As abertas em páginas por orçamento de bytes (revisão 1, carga1-05 estendido).
      async (req) => O.listaDeTarefas(db, euDe(req).id, Meu.inicioDaLista(req.query.inicio)),
    );
    app.get(
      '/tarefas/:id',
      {
        config: { perm: 'meu:tarefas.view' },
        schema: { params: ParamId, response: { 200: Meu.TarefaResposta, ...erros } },
      },
      async (req, reply) => {
        try {
          return await O.tarefa(db, euDe(req).id, idDe(req.params));
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.post(
      '/tarefas',
      {
        config: { perm: { todas: ['meu:tarefas.view', 'meu:tarefas.manage'] } },
        schema: { body: Meu.TarefaEntrada, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          const id = await O.criarTarefa(db, euDe(req).id, req.body);
          return { id, mensagem: M.tarefaCriada, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.put(
      '/tarefas/:id',
      {
        config: { perm: { todas: ['meu:tarefas.view', 'meu:tarefas.manage'] } },
        schema: { params: ParamId, body: Meu.TarefaEntrada, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          await O.editarTarefa(db, euDe(req).id, idDe(req.params), req.body);
          return { id: idDe(req.params), mensagem: M.tarefaAtualizada, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.put(
      '/tarefas/:id/situacao',
      {
        config: { perm: { todas: ['meu:tarefas.view', 'meu:tarefas.manage'] } },
        schema: {
          params: ParamId,
          body: Meu.SituacaoTarefaEntrada,
          response: { 200: Meu.TarefaResposta, ...erros },
        },
      },
      async (req, reply) => {
        try {
          const eu = euDe(req).id;
          await O.mudarSituacao(db, eu, idDe(req.params), req.body.situacao, agoraDe(relogio));
          return await O.tarefa(db, eu, idDe(req.params));
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.delete(
      '/tarefas/:id',
      {
        config: { perm: { todas: ['meu:tarefas.view', 'meu:tarefas.manage'] } },
        schema: { params: ParamId, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          await O.excluirTarefa(db, euDe(req).id, idDe(req.params));
          return { mensagem: M.tarefaExcluida, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );

    // ------------------------------------------------------------ solicitações
    app.get(
      '/solicitacoes',
      {
        config: { perm: 'meu:solicitacoes.view' },
        schema: {
          querystring: Meu.ConsultaSolicitacoes,
          response: { 200: Meu.ListaSolicitacoesResposta, ...erros },
        },
      },
      async (req) => {
        const eu = euDe(req).id;
        const aba: Meu.AbaSolicitacoes = req.query.aba === 'enviadas' ? 'enviadas' : 'recebidas';
        const todas = !Meu.vazioPhp(req.query.todas ?? '');
        const pagina = Meu.paginaDaLista(req.query.pagina);
        const { itens, temMais } = await S.listar(db, eu, aba, todas, pagina);
        return {
          aba,
          todas,
          pendentesRecebidas: await O.pendentesRecebidas(db, eu),
          pagina,
          temMais,
          itens,
        };
      },
    );
    app.get(
      '/solicitacoes/:id',
      {
        config: { perm: 'meu:solicitacoes.view' },
        schema: { params: ParamId, response: { 200: Meu.SolicitacaoResposta, ...erros } },
      },
      async (req, reply) => {
        try {
          return await S.detalhe(db, euDe(req).id, idDe(req.params));
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.get(
      '/pessoas',
      {
        config: { perm: { todas: ['meu:solicitacoes.view', 'meu:solicitacoes.enviar'] } },
        schema: {
          querystring: Meu.ConsultaPessoas,
          response: { 200: z.array(Meu.PessoaResposta), ...erros },
        },
      },
      async (req) => S.pessoas(db, euDe(req).id, req.query.q ?? ''),
    );
    app.post(
      '/solicitacoes',
      {
        config: { perm: { todas: ['meu:solicitacoes.view', 'meu:solicitacoes.enviar'] } },
        schema: { body: Meu.SolicitacaoEntrada, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          const r = await S.enviar(db, euDe(req), req.body);
          return { ...r, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.post(
      '/solicitacoes/:id/resposta',
      {
        config: { perm: { todas: ['meu:solicitacoes.view', 'meu:solicitacoes.responder'] } },
        schema: { params: ParamId, body: Meu.RespostaEntrada, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          const id = idDe(req.params);
          const r = await S.responder(db, euDe(req), id, req.body, agoraDe(relogio));
          await autenticado(req).auditar('meu.solicitacao.responder', 'meu_solicitacoes', String(id), r);
          return { id, mensagem: M.respostaRegistrada, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.post(
      '/solicitacoes/:id/cancelar',
      {
        config: { perm: { todas: ['meu:solicitacoes.view', 'meu:solicitacoes.enviar'] } },
        schema: { params: ParamId, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          const id = idDe(req.params);
          const r = await S.cancelar(db, euDe(req).id, id);
          await autenticado(req).auditar('meu.solicitacao.cancelar', 'meu_solicitacoes', String(id), r);
          return { id, mensagem: M.solicitacaoCancelada, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );

    // ------------------------------------------------------------ formulários
    app.get(
      '/formularios',
      {
        config: { perm: 'meu:formularios.view' },
        schema: { response: { 200: Meu.ListaFormulariosResposta, ...erros } },
      },
      async (req) => F.listar(db, euDe(req)),
    );
    app.get(
      '/formularios/:id',
      {
        config: { perm: 'meu:formularios.view' },
        schema: {
          params: ParamId,
          querystring: ConsultaEditar,
          response: { 200: Meu.FormularioResposta, ...erros },
        },
      },
      async (req, reply) => {
        try {
          return await F.meu(db, euDe(req).id, idDe(req.params));
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.post(
      '/formularios',
      {
        config: { perm: { todas: ['meu:formularios.view', 'meu:formularios.manage'] } },
        schema: { body: Meu.FormularioEntrada, response: { 200: SalvoFormulario, ...erros } },
      },
      async (req, reply) => {
        try {
          const r = await F.salvar(db, euDe(req).id, null, req.body);
          return { ...r, mensagem: M.formularioSalvo, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.put(
      '/formularios/:id',
      {
        config: { perm: { todas: ['meu:formularios.view', 'meu:formularios.manage'] } },
        schema: {
          params: ParamId,
          body: Meu.FormularioEntrada,
          response: { 200: SalvoFormulario, ...erros },
        },
      },
      async (req, reply) => {
        try {
          const r = await F.salvar(db, euDe(req).id, idDe(req.params), req.body);
          return { ...r, mensagem: M.formularioSalvo, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.delete(
      '/formularios/:id',
      {
        config: { perm: { todas: ['meu:formularios.view', 'meu:formularios.manage'] } },
        schema: { params: ParamId, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          await F.excluir(db, euDe(req).id, idDe(req.params));
          return { mensagem: M.formularioExcluido, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.get(
      '/formularios/:id/responder',
      {
        config: { perm: 'meu:formularios.view' },
        schema: { params: ParamId, response: { 200: Meu.FormularioResposta, ...erros } },
      },
      async (req, reply) => {
        try {
          return await F.paraResponder(db, euDe(req).id, idDe(req.params));
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
    app.post(
      '/formularios/:id/envios',
      {
        // formulario.php: core_require('formularios.view') na entrada e 'solicitacoes.enviar' no POST.
        config: { perm: { todas: ['meu:formularios.view', 'meu:solicitacoes.enviar'] } },
        schema: { params: ParamId, body: Meu.EnvioFormularioEntrada, response: { 200: Gravacao, ...erros } },
      },
      async (req, reply) => {
        try {
          const r = await F.enviar(db, euDe(req), idDe(req.params), req.body);
          return { ...r, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
  };
}
