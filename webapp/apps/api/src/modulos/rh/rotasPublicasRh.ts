/**
 * Rotas públicas do RH — {BASE_PATH}/api/publico/rh (docs/porte-rh-parte-c.md
 * §3.2; RHC60–RHC65, RHC70, XR216, XR217, XR226, XR228, DR215, DR220): as
 * vagas abertas, a candidatura (isca, carimbo, teto por IP, aceite LGPD com
 * hora e IP, CPF, currículo), o acompanhamento e a exclusão pelo token (só
 * POST, token no corpo) e a política de privacidade.
 *
 * Sem sessão: o contexto público já conta pedidos por IP e confere a origem
 * (o Csrf::check do PHP). Nada daqui loga nome, e-mail, CPF ou o token.
 */
import multipart from '@fastify/multipart';
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { Nucleo, RH } from '@unificar/shared';
import {
  PERFIL_RH,
  PedidoRecusado,
  apagarSemErro,
  opcoesDoMultipart,
  pedidoGrandeDemais,
} from '../../nucleo/arquivos';
import { ipDoCliente, registrarAuditoria } from '../../nucleo/auditoria';
import { configDoEmail } from '../../nucleo/email/config';
import { nomeDaMarca } from '../../nucleo/marca';
import { apagarArquivoRh, lerFormularioRh } from './arquivos';
import { gravarArquivoParteC } from './arquivosParteC';
import { linhas, recusar, sucesso } from './comum';
import {
  MENSAGENS_RECRUTAMENTO as MR,
  acompanharCandidatura,
  buscarVaga,
  enviosNaHora,
  gerarTokenCandidatura,
  jaCandidatou,
  naFilaDaCandidatura,
  vagaPublica,
  vagasAbertas,
} from './recrutamento';

const M = RH.MENSAGENS_RH_PARTE_C;
const L = RH.LIMITES_RH_PARTE_C;
const PUBLICA = { public: true } as const;
const CAMPOS = new Set([
  'vagaId',
  'nome',
  'email',
  'telefone',
  'cpf',
  'area',
  'experiencia',
  'aceite',
  'site',
  'carimbo',
]);
/** O carimbo do formulário precisa de pelo menos 3 s (PublicRecruitmentController::submit). */
const SEGUNDOS_MINIMOS = 3;

export const rotasPublicasDoRh: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;

  await app.register(
    multipart,
    opcoesDoMultipart(PERFIL_RH, { quantos: CAMPOS.size + 2, bytesPorCampo: 32 * 1024 }),
  );

  // ------------------------------------------------------------------ vagas (RHC60, RHC61)
  app.get('/vagas', { config: PUBLICA }, async () => ({
    instituicao: await nomeDaMarca(db, config.APP_NAME, null),
    itens: await vagasAbertas(db),
  }));

  app.get(
    '/vagas/:id',
    {
      config: PUBLICA,
      schema: { params: z.object({ id: z.coerce.number().int().positive().max(4294967295) }) },
    },
    async (req, reply) => {
      const v = await buscarVaga(db, req.params.id);
      if (!v || v.status !== 'aberta') return recusar(reply, MR.vagaEncerrada, 404);
      return { vaga: vagaPublica(v), instituicao: await nomeDaMarca(db, config.APP_NAME, null) };
    },
  );

  // ------------------------------------------------------------------ candidatura (RHC62, RHC63, XR216)
  app.post('/candidaturas', { config: PUBLICA }, async (req, reply) => {
    if (pedidoGrandeDemais(req, PERFIL_RH.tetos.pedido)) {
      return recusar(reply, 'O envio passou do tamanho máximo. Escolha arquivos menores.', 413);
    }
    let form;
    try {
      form = await lerFormularioRh(req, config, CAMPOS, 'curriculo', 'resumes');
    } catch (e) {
      if (e instanceof PedidoRecusado) return recusar(reply, e.message, e.status);
      throw e;
    }
    const temporario = form.arquivo?.temporario ?? null;
    try {
      const p = RH.CandidaturaPublica.safeParse(form.campos);
      if (!p.success) return recusar(reply, Nucleo.MENSAGENS_NUCLEO.requisicaoInvalida, 400);
      const f = p.data;
      // Isca preenchida: "recebida", sem gravar nada.
      if (f.site !== '') return sucesso(MR.iscaRecebida);
      const carimbo = Math.trunc(Number(f.carimbo));
      if (!(carimbo > 0) || Math.floor(Date.now() / 1000) - carimbo < SEGUNDOS_MINIMOS) {
        return recusar(reply, MR.comCalma);
      }
      const ip = ipDoCliente(req.ip);
      const teto = config.RH_CANDIDATURAS_POR_HORA;
      if (teto > 0 && (await enviosNaHora(db, ip)) >= teto) return recusar(reply, MR.limiteDeEnvios, 429);
      if (!f.aceite) return recusar(reply, MR.semAceite);
      // `empty()` do PHP: o nome "0" conta como vazio (revisão 1, fid1-04).
      if (f.nome === '' || f.nome === '0' || f.email === '') return recusar(reply, MR.nomeEEmail);
      if (f.cpf !== '' && !RH.cpfValido(f.cpf)) return recusar(reply, M.cpfInvalido);
      if (
        Array.from(f.nome).length > L.caracteresNomeCandidato ||
        Array.from(f.experiencia).length > L.caracteresExperiencia
      ) {
        return recusar(reply, MR.extensos);
      }
      // Revisão 1 (seg1-05, XR234): a vaga e o currículo são conferidos ANTES
      // da duplicidade. No PHP (PDR228) a mensagem "já se candidatou" vinha
      // antes de conferir a vaga: com uma vaga encerrada, ela dizia se um
      // e-mail qualquer já se candidatara, sem passar por mais nada.
      const vaga = await buscarVaga(db, f.vagaId);
      if (!vaga || vaga.status !== 'aberta') return recusar(reply, MR.vagaEncerrada, 404);

      let curriculo: string | null = null;
      let caminho: string | null = null;
      if (form.arquivo || form.descartado) {
        const r = await gravarArquivoParteC(config, form.arquivo, form.descartado, 'resumes');
        if (!r.ok) return recusar(reply, MR.erroNoCurriculo + r.erro);
        curriculo = r.token;
        caminho = r.caminho;
      }
      const email200 = Array.from(f.email).slice(0, 200).join('');
      const token = gerarTokenCandidatura();
      let desfecho: 'gravada' | 'teto' | 'duplicada';
      try {
        // carga1-01 (XR235): o teto e a duplicidade são conferidos de novo, e
        // a linha gravada, numa fila só — sem corrida entre envios simultâneos.
        desfecho = await naFilaDaCandidatura(async () => {
          if (teto > 0 && (await enviosNaHora(db, ip)) >= teto) return 'teto';
          if (await jaCandidatou(db, f.vagaId, f.email)) {
            // A tentativa repetida conta no teto por IP (seg1-05): a pergunta
            // "este e-mail já se candidatou?" custa um envio, como os outros.
            await db.execute(sql`
              INSERT INTO rh_public_submissions (ip_address, job_id, email)
              VALUES (${ip.slice(0, 45)}, ${f.vagaId}, ${email200})`);
            return 'duplicada';
          }
          await db.transaction(async (tx) => {
            await tx.execute(sql`
              INSERT INTO rh_candidates
                (job_id, full_name, email, phone, cpf, area, experience, resume_path, access_token, status,
                 lgpd_consent_at, lgpd_consent_ip)
              VALUES (${f.vagaId}, ${f.nome}, ${f.email}, ${f.telefone}, ${f.cpf}, ${f.area}, ${f.experiencia},
                      ${curriculo}, ${token}, 'inscrito', NOW(), ${ip.slice(0, 45)})`);
            await tx.execute(sql`
              INSERT INTO rh_public_submissions (ip_address, job_id, email)
              VALUES (${ip.slice(0, 45)}, ${f.vagaId}, ${email200})`);
          });
          return 'gravada';
        });
      } catch (e) {
        await apagarSemErro(caminho);
        const err = e as { name?: string; code?: string };
        req.log.error({ tipo: err?.name ?? 'Error', codigo: err?.code ?? null }, 'rh: candidatura falhou');
        return recusar(reply, 'Não foi possível registrar a candidatura. Tente novamente.', 500);
      }
      if (desfecho !== 'gravada') {
        await apagarSemErro(caminho);
        return desfecho === 'teto'
          ? recusar(reply, MR.limiteDeEnvios, 429)
          : recusar(reply, MR.jaCandidatou, 409);
      }
      return reply.code(201).send({
        ...sucesso(MR.inscricaoRealizada + token),
        token,
        aviso: MR.guardeOCodigo,
      });
    } finally {
      await apagarSemErro(temporario);
    }
  });

  // ------------------------------------------------------------------ acompanhar (RHC64, XR216, XR228)
  app.post(
    '/candidaturas/consulta',
    { config: PUBLICA, schema: { body: RH.TokenCandidatura } },
    async (req, reply) => {
      const c = await acompanharCandidatura(db, req.body.token.trim().toLowerCase());
      if (!c) return recusar(reply, MR.candidaturaNaoEncontrada, 404);
      return c;
    },
  );

  // ------------------------------------------------------------------ excluir (RHC65, XR217)
  app.post(
    '/candidaturas/exclusao',
    { config: PUBLICA, schema: { body: RH.TokenCandidatura } },
    async (req, reply) => {
      const token = req.body.token.trim().toLowerCase();
      if (!RH.TOKEN_CANDIDATURA.test(token)) return recusar(reply, MR.tokenInvalido);
      const [c] = linhas<{ id: number; resume_path: string | null; email: string; job_id: number | null }>(
        await db.execute(
          sql`SELECT id, resume_path, email, job_id FROM rh_candidates WHERE access_token = ${token} LIMIT 1`,
        ),
      );
      if (!c) return recusar(reply, MR.candidaturaNaoLocalizada, 404);
      await db.transaction(async (tx) => {
        await tx.execute(sql`DELETE FROM rh_candidates WHERE id = ${c.id}`);
        // XR217: as linhas de controle de envio do mesmo e-mail (e da mesma vaga) saem junto.
        await tx.execute(sql`
          DELETE FROM rh_public_submissions
           WHERE email = ${Array.from(c.email).slice(0, 200).join('')}
             ${c.job_id === null ? sql`` : sql`AND (job_id = ${c.job_id} OR job_id IS NULL)`}`);
      });
      await apagarArquivoRh(config, c.resume_path);
      await registrarAuditoria(
        db,
        {
          acao: 'lgpd_delete_candidate',
          entidade: 'candidates',
          entidadeId: Number(c.id),
          usuarioId: null,
          modulo: 'rh',
          ip: ipDoCliente(req.ip),
        },
        req.log,
      );
      return sucesso(MR.candidaturaRemovida);
    },
  );

  // ------------------------------------------------------------------ política (RHC70, DR215, XR226)
  app.get('/privacidade', { config: PUBLICA }, async () => {
    const email = await configDoEmail(db, config);
    const contato =
      email.remetente !== '' && email.remetente !== Nucleo.EMAIL_DERIVADOS.remetentePadrao
        ? email.remetente
        : null;
    return {
      instituicao: await nomeDaMarca(db, config.APP_NAME, null),
      atualizadaEm: config.RH_POLITICA_ATUALIZADA_EM,
      contato,
      contatoReserva: 'o setor de Recursos Humanos',
    };
  });
};
