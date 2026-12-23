/**
 * Rotas públicas do núcleo: saúde do serviço e a marca (a tela de login
 * precisa do nome e das cores antes de haver sessão).
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { MarcaPublica, SaudeResposta } from '@unificar/shared';
import { conferirPastasDosDocumentos } from '../modulos/documentos/arquivos';
import { ErroPdf } from '../nucleo/documentos/pdf/erros';
import { marcaDaTela } from '../nucleo/aparencia/folhas';
import { entradaDaMarca, lerMarca, marcaDoShell } from '../nucleo/aparencia/marca';

/** Só quem fala direto com o Node na própria máquina (o publicar e o smoke), nunca pelo Nginx. */
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const SaudePdf = z.object({
  ok: z.boolean(),
  paginas: z.number().int().optional(),
  ms: z.number().int().optional(),
  erro: z.string().optional(),
});

const SaudeDocumentos = z.object({
  ok: z.boolean(),
  pastas: z.number().int().optional(),
  erro: z.string().optional(),
  pasta: z.string().optional(),
});

/** Um papel mínimo, com a mesma CSP do PDF dos documentos: o motor inteiro, sem banco. */
const AMOSTRA_PDF =
  '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:">' +
  '<style>@page { size: 210mm 297mm; margin: 0; } body { font-family: Arial, sans-serif; }</style>' +
  '</head><body><p>Conferência do gerador de PDF.</p></body></html>';

export const rotasPublicasDoNucleo: FastifyPluginAsyncZod = async (app) => {
  const { banco, redis, config } = app.deps;

  /** Banco e Redis respondendo? 503 quando não — é o que o monitor e o Nginx consultam. */
  app.get(
    '/healthz',
    { config: { public: true }, schema: { response: { 200: SaudeResposta, 503: SaudeResposta } } },
    async (_req, reply) => {
      const [bancoOk, redisOk] = await Promise.all([
        banco.db.execute(sql`SELECT 1`).then(
          () => true,
          () => false,
        ),
        redis.ping().then(
          (r) => r === 'PONG',
          () => false,
        ),
      ]);
      const ok = bancoOk && redisOk;
      return reply.code(ok ? 200 : 503).send({ ok, banco: bancoOk, redis: redisOk });
    },
  );

  /**
   * O gerador de PDF funciona? Abre o Chromium (com o sandbox da produção) e
   * gera uma página de amostra (achado pdf-07: o /healthz só olha banco e
   * Redis, e uma versão com o Chromium quebrado — sandbox, AppArmor,
   * bibliotecas — era publicada como saudável). Só pelo loopback, sem
   * X-Forwarded-For de outro IP: o Nginx também nega o caminho
   * (unificar-app.conf). Usado pelo publicar.sh (7b) e pelo smoke-test --app.
   */
  app.get(
    '/healthz/pdf',
    { config: { public: true }, schema: { response: { 200: SaudePdf, 404: SaudePdf, 503: SaudePdf } } },
    async (req, reply) => {
      if (!LOOPBACK.has(req.ip)) return reply.code(404).send({ ok: false, erro: 'nao_encontrado' });
      try {
        // vaga própria, fora da fila dos documentos (pdf2-05)
        const r = await app.motorPdf.gerar(
          { html: AMOSTRA_PDF, promover: '', titulo: 'saude', criador: 'Unificar' },
          { saude: true },
        );
        const ok = Buffer.from(r.pdf.subarray(0, 5)).toString('latin1') === '%PDF-' && r.paginas === 1;
        return reply.code(ok ? 200 : 503).send({ ok, paginas: r.paginas, ms: r.ms });
      } catch (e) {
        const motivo = e instanceof ErroPdf ? e.motivo : 'falha';
        return reply.code(503).send({ ok: false, erro: `pdf_${motivo}` });
      }
    },
  );

  /**
   * A pasta dos arquivos dos Documentos aceita gravação? (porte da parte 1:
   * modulos/documentos/arquivos.ts, conferirPastasDosDocumentos). Só pelo
   * loopback, como a do PDF; o Nginx também nega o caminho. Usado pelo
   * publicar.sh (7b) e pelo smoke-test --app-porta.
   */
  app.get(
    '/healthz/documentos',
    {
      config: { public: true },
      schema: { response: { 200: SaudeDocumentos, 404: SaudeDocumentos, 503: SaudeDocumentos } },
    },
    async (req, reply) => {
      if (!LOOPBACK.has(req.ip)) return reply.code(404).send({ ok: false, erro: 'nao_encontrado' });
      const r = await conferirPastasDosDocumentos(config);
      return reply.code(r.ok ? 200 : 503).send(r);
    },
  );

  // A marca da entrada: sempre a do PORTAL (sem sessão, como o PHP; AP25).
  app.get('/marca', { config: { public: true }, schema: { response: { 200: MarcaPublica } } }, async () => {
    const lida = await lerMarca(banco.db, null);
    return {
      marca: marcaDoShell(lida, config.APP_NAME),
      tela: marcaDaTela(config, lida),
      entrada: entradaDaMarca(config, lida.valores),
      moodle: config.MOODLE_ENABLED,
    };
  });
};
