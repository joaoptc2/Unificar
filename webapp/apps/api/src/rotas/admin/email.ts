/**
 * Rotas de Administração > E-mail (contexto autenticado, ADMIN_GLOBAL;
 * docs/porte-administracao.md AD65–AD92). A auditoria segue o PHP:
 * mail.config.* e mail.test sem módulo; layout e recebimento com 'admin'.
 */
import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { Administracao, ErroApi, Nucleo } from '@unificar/shared';
import {
  configuracaoDaCaixa,
  esquecerSenhaDaCaixa,
  gravarCaixa,
  telaDaCaixa,
  testarCaixa,
} from '../../admin/email/caixa';
import {
  detalheDoTeste,
  devolverAoArquivo,
  estadoDoTeste,
  executarTeste,
  gravarConfiguracaoEmail,
  gravarLayout,
  historicoDeTestes,
  previaDoLayout,
  restaurarLayout,
  telaDaConfiguracao,
  telaDaFila,
  telaDoLayout,
} from '../../admin/email/configuracao';
import { diagnostico, verificarDns, verificarPortas } from '../../admin/email/diagnostico';
import { autenticado } from '../../contextos/autenticado';
import { procedenciaDoPedido } from '../../contextos/origem';
import { ipDoCliente } from '../../nucleo/auditoria';
import { agoraSaoPaulo } from '../../nucleo/datas';
import { processarFila, reenfileirarFalhas } from '../../nucleo/email/fila';
import { conferidorDeDestino } from '../../nucleo/email/redeSegura';
import { tabelaDeConfiguracoes } from '../../nucleo/settings';
import { pegarTrava, soltarTrava } from '../../nucleo/tarefas/executor';
import { ADMIN_GLOBAL } from '../../tipos';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;
/** mail.config.* e mail.test: o PHP audita sem módulo (C/admin_mail.php:95,124,141). */
const semModulo = { perm: ADMIN_GLOBAL } as const;
const doAdmin = { perm: ADMIN_GLOBAL, modulo: 'admin' } as const;

/** XA23: a prévia não lê a origem do app (sem allow-same-origin). */
function cspDaPrevia(origem: string): string {
  return `default-src 'none'; img-src data: ${origem}; style-src 'unsafe-inline'; sandbox`;
}

export interface OpcoesRotasEmail {
  /** Só nos testes: a autoridade do certificado do SMTP/IMAP de teste. */
  caDeTeste?: string | Buffer;
}

export const rotasDeEmailAdmin: FastifyPluginAsyncZod<OpcoesRotasEmail> = async (app, opcoes) => {
  const { config, banco } = app.deps;
  const { db } = banco;
  const tabela = tabelaDeConfiguracoes(config);
  const ca = opcoes.caDeTeste;
  const conexao = async () => {
    const c = await banco.pool.getConnection();
    return { query: (s: string, p?: unknown[]) => c.query(s, p), release: () => c.release() };
  };

  // ── Configuração (AD66–AD68) ─────────────────────────────────────────
  app.get(
    '/configuracao',
    { config: semModulo, schema: { response: { 200: A.ConfiguracaoEmailTela } } },
    async () => telaDaConfiguracao(db, config),
  );

  app.put(
    '/configuracao',
    {
      config: semModulo,
      schema: {
        body: A.GravacaoEmail,
        response: { 200: A.ResultadoGravacaoEmail, 400: ErroApi, 409: ErroApi },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const r = await gravarConfiguracaoEmail(db, config, tabela, req.body);
      if (!r.ok) return reply.code(r.status).send({ erro: r.erro, mensagem: r.mensagem });
      await ctx.auditar(
        'mail.config.save',
        'settings',
        null,
        `Configuração de e-mail atualizada (servidor: ${r.host || 'sem SMTP'})`,
      );
      return { mensagem: r.mensagem };
    },
  );

  app.post(
    '/configuracao/devolver-ao-arquivo',
    { config: semModulo, schema: { response: { 200: A.RespostaComAviso, 400: ErroApi, 409: ErroApi } } },
    async (req, reply) => {
      const ctx = autenticado(req);
      const r = await devolverAoArquivo(db, config, tabela);
      if (!r.ok) return reply.code(r.status).send({ erro: r.erro, mensagem: r.mensagem });
      await ctx.auditar('mail.config.reset', 'settings', null, 'Configuração de e-mail devolvida ao arquivo');
      return { ok: true as const, mensagem: r.mensagem };
    },
  );

  // ── Teste de entrega e histórico (AD69–AD74) ─────────────────────────
  app.get('/teste', { config: semModulo, schema: { response: { 200: A.EstadoTesteEntrega } } }, async (req) =>
    estadoDoTeste(db, autenticado(req).usuario.email),
  );

  app.post(
    '/teste',
    { config: semModulo, schema: { body: A.PedidoTesteEntrega, response: { 200: A.ResultadoTesteEntrega } } },
    async (req) => {
      const ctx = autenticado(req);
      const r = await executarTeste(
        db,
        config,
        {
          para: req.body.para,
          caminho: req.body.caminho ?? 'smtp',
          usuario: { id: ctx.usuario.id, nome: ctx.usuario.name },
          ip: ipDoCliente(req.ip),
          ...(ca ? { ca } : {}),
        },
        conexao,
      );
      // XA18: só o id do teste e o resultado; o endereço fica em mail_tests.
      await ctx.auditar('mail.test', 'mail_tests', r.id, { resultado: r.ok ? 'aceito' : 'falhou' });
      return r;
    },
  );

  app.get('/testes', { config: semModulo, schema: { response: { 200: A.HistoricoTestes } } }, async () =>
    historicoDeTestes(db),
  );

  app.get(
    '/testes/:id',
    {
      config: semModulo,
      schema: { params: A.ParamIdUsuario, response: { 200: A.DetalheTeste, 404: ErroApi } },
    },
    async (req, reply) => {
      const d = await detalheDoTeste(db, req.params.id);
      if (!d) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Teste não encontrado.' });
      return d;
    },
  );

  // ── Fila (AD75–AD78; XA20) ───────────────────────────────────────────
  app.get('/fila', { config: doAdmin, schema: { response: { 200: A.TelaFila } } }, async () =>
    telaDaFila(db),
  );

  app.post(
    '/fila/processar',
    { config: doAdmin, schema: { response: { 200: Nucleo.ResultadoProcessamento, 409: ErroApi } } },
    async (req, reply) => {
      // A mesma trava da tarefa fila-email (plano §8.5): nunca dois processadores.
      const trava = await pegarTrava(banco, 'fila-email');
      if (!trava) {
        return reply
          .code(409)
          .send({ erro: 'ocupado', mensagem: Nucleo.MENSAGENS_NUCLEO.tarefaEmAndamento('fila-email') });
      }
      try {
        return await processarFila(db, config, 200, {
          log: req.log,
          conferirDestino: conferidorDeDestino(config),
          tetoMs: A.PROCESSAR_AGORA_TETO_S * 1000,
          // XA32: o teto de bytes da rodada é só do botão (a tarefa manda o lote inteiro, rev3-03).
          tetoBytes: Nucleo.FILA_EMAIL.bytesPorRodada,
          // XN31: sem ignorarEspera — o botão respeita a espera entre as tentativas (porte-nucleo.md §21.5).
          ...(ca ? { ca } : {}),
        });
      } finally {
        await soltarTrava(trava, 'fila-email');
      }
    },
  );

  app.post(
    '/fila/reenfileirar',
    { config: doAdmin, schema: { response: { 200: A.RespostaComAviso } } },
    async () => {
      const n = await reenfileirarFalhas(db);
      return { ok: true as const, mensagem: M.reenfileirados(n) };
    },
  );

  // ── Diagnóstico (AD79–AD83; XA21) ────────────────────────────────────
  app.get('/diagnostico', { config: semModulo, schema: { response: { 200: A.Diagnostico } } }, async () =>
    diagnostico(db, config),
  );

  app.post(
    '/diagnostico/:verificacao',
    { config: semModulo, schema: { params: A.ParamVerificacao, response: { 200: A.ItensDiagnostico } } },
    async (req) => {
      const itens =
        req.params.verificacao === 'dns' ? await verificarDns(db, config) : await verificarPortas(db, config);
      return { itens, verificadoEm: agoraSaoPaulo() };
    },
  );

  // ── Recebimento (AD84–AD89; XA22) ────────────────────────────────────
  app.get(
    '/recebimento',
    { config: doAdmin, schema: { response: { 200: A.ConfiguracaoCaixaTela } } },
    async () => telaDaCaixa(db, config),
  );

  app.put(
    '/recebimento',
    {
      config: doAdmin,
      schema: { body: A.GravacaoCaixa, response: { 200: A.RespostaComAviso, 400: ErroApi } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const r = await gravarCaixa(db, config, tabela, req.body);
      if (!r.ok) return reply.code(r.status).send({ erro: r.erro, mensagem: r.mensagem });
      await ctx.auditar('mail.inbox.save', 'settings', null);
      return { ok: true as const, mensagem: M.caixaSalva };
    },
  );

  app.post(
    '/recebimento/esquecer-senha',
    { config: doAdmin, schema: { response: { 200: A.RespostaComAviso } } },
    async (req) => {
      const ctx = autenticado(req);
      await esquecerSenhaDaCaixa(db, tabela);
      await ctx.auditar('mail.inbox.save', 'settings', null);
      return { ok: true as const, mensagem: M.senhaDaCaixaRemovida };
    },
  );

  app.post(
    '/recebimento/teste',
    { config: doAdmin, schema: { body: A.PedidoTesteCaixa, response: { 200: A.ResultadoTesteCaixa } } },
    async (req) => {
      const ctx = autenticado(req);
      const caixa = await configuracaoDaCaixa(db, config);
      const ciclo = req.body.ciclo ?? true;
      let codigo = '';
      if (ciclo) {
        codigo = A.PREFIXO_CODIGO_CICLO + randomBytes(3).toString('hex').toUpperCase();
        const msg = A.mensagemDoCiclo(codigo);
        const para = (req.body.para ?? '').trim() || caixa.valores.user;
        // XA22: o envio do ciclo conta no mesmo limite de 12 por hora (uma linha em mail_tests).
        const envio = await executarTeste(
          db,
          config,
          {
            para,
            caminho: 'smtp',
            usuario: { id: ctx.usuario.id, nome: ctx.usuario.name },
            ip: ipDoCliente(req.ip),
            mensagem: msg,
            ...(ca ? { ca } : {}),
          },
          conexao,
        );
        if (!envio.ok) {
          const r: Administracao.ResultadoTesteCaixa = {
            ok: false,
            codigo: 'ENVIO',
            mensagem: envio.mensagem,
            dica: A.DICAS_CAIXA.ENVIO ?? '',
            ms: 0,
            total: null,
            codigoProcurado: codigo,
            encontrada: null,
            dataDaEncontrada: null,
            transcricao: [],
          };
          await ctx.auditar('mail.inbox.test', 'settings', null, { ok: false, code: 'ENVIO', ciclo });
          return r;
        }
        await new Promise((ok) => setTimeout(ok, A.ESPERA_CICLO_S * 1000));
      }
      const r = await testarCaixa(
        config,
        { valores: caixa.valores, senha: caixa.senha, ...(ca ? { ca } : {}) },
        codigo,
      );
      await ctx.auditar('mail.inbox.test', 'settings', null, { ok: r.ok, code: r.codigo ?? '', ciclo });
      return r;
    },
  );

  // ── Layout (AD90–AD92; XA23) ─────────────────────────────────────────
  app.get('/layout', { config: doAdmin, schema: { response: { 200: A.LayoutEmailTela } } }, async () =>
    telaDoLayout(db, config),
  );

  app.put(
    '/layout',
    { config: doAdmin, schema: { body: A.GravacaoLayoutEmail, response: { 200: A.ResultadoLayoutEmail } } },
    async (req) => {
      const ctx = autenticado(req);
      const r = await gravarLayout(db, config, tabela, req.body);
      await ctx.auditar('mail.layout.save', 'settings', null);
      return r;
    },
  );

  app.post(
    '/layout/restaurar',
    { config: doAdmin, schema: { response: { 200: A.RespostaComAviso } } },
    async (req) => {
      const ctx = autenticado(req);
      await restaurarLayout(db, tabela);
      await ctx.auditar('mail.layout.reset', 'settings', null);
      return { ok: true as const, mensagem: M.layoutRestaurado };
    },
  );

  // A tela do app abre a prévia num quadro (GET), com os valores do formulário
  // ainda não salvos no endereço: um quadro não manda o POST com o cabeçalho do
  // CSRF, e a resposta precisa da CSP própria (XA23) — num srcdoc ela herdaria
  // a do app, que recusa o estilo embutido do e-mail. Sem `valores`, os salvos
  // (o GET do PHP, C/admin_mail.php:819-850). Só lê: nada é gravado.
  //
  // seg1-04: os valores do endereço só valem quando o pedido prova que parte
  // do próprio app (procedenciaDoPedido: Sec-Fetch-Site same-origin, ou, sem
  // ele, Origin/Referer da origem do app — o quadro da tela manda o Referer
  // com referrerPolicy="same-origin"). Um link vindo de outro site, aberto
  // por um admin logado (o cookie Lax vai na navegação de nível superior),
  // mostraria rodapé e link do atacante sob a origem do hospital — o PHP só
  // aceitava valores não salvos por POST com CSRF (AD92). Prova contrária →
  // 403; nenhuma prova (navegador sem Fetch Metadata que cortou o Referer,
  // proxy) → os valores são ignorados e sai a prévia do que está salvo
  // (correção das correções). Sem valores, a prévia do que está salvo, como o
  // PHP.
  app.get(
    '/layout/previa',
    {
      config: doAdmin,
      schema: {
        querystring: z.object({
          valores: z.string().max(16_000).optional(),
          n: z.string().max(20).optional(),
        }),
      },
    },
    async (req, reply) => {
      let corpo: Administracao.GravacaoLayoutEmail | null = null;
      const procedencia =
        req.query.valores === undefined ? 'sem-prova' : procedenciaDoPedido(req, config.origem);
      if (procedencia === 'de-fora') {
        return reply
          .code(403)
          .send({ erro: 'origem', mensagem: 'Pedido recusado: ele não partiu desta aplicação.' });
      }
      if (req.query.valores !== undefined && procedencia === 'do-app') {
        let cru: unknown = null;
        try {
          cru = JSON.parse(req.query.valores);
        } catch {
          // JSON inválido: a prévia dos valores salvos
        }
        const lido = A.GravacaoLayoutEmail.safeParse({ valores: cru });
        if (lido.success) corpo = lido.data;
      }
      const html = await previaDoLayout(db, config, corpo);
      return reply
        .header('content-security-policy', cspDaPrevia(config.origem))
        .header('cache-control', 'no-store')
        .type('text/html; charset=utf-8')
        .send(html);
    },
  );

  app.post(
    '/layout/previa',
    { config: doAdmin, schema: { body: A.GravacaoLayoutEmail.partial() } },
    async (req, reply) => {
      const corpo = req.body as Administracao.GravacaoLayoutEmail | undefined;
      const html = await previaDoLayout(db, config, corpo?.valores ? corpo : null);
      return reply
        .header('content-security-policy', cspDaPrevia(config.origem))
        .type('text/html; charset=utf-8')
        .send(html);
    },
  );
};
