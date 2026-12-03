/**
 * Contexto SEM RASTRO — reservado ao canal de denúncias do RH.
 *
 * O anonimato do denunciante é ESTRUTURAL no PHP (ComplaintController: sem
 * user_id, employee_id, IP e sem AuditLog nas ações dele). Aqui ele é
 * estrutural no servidor também: este contexto é IRMÃO do autenticado, não
 * filho, e o encapsulamento do Fastify garante que nenhum hook nem
 * decorator de lá exista aqui — não há sessão para ler, auditoria para
 * chamar ou usuário para descobrir, por mais que uma rota tente.
 *
 * Por cima do encapsulamento, três travas próprias:
 *  - logLevel 'silent' no registro do contexto: nem o log de acesso do
 *    Fastify (que traz IP e URL) é escrito para estas rotas;
 *  - onRequest apaga dos dados da requisição o que identifica quem pede
 *    (cookies, IP, cadeia de proxies, user-agent, referer) antes de qualquer
 *    código de rota rodar;
 *  - onSend remove qualquer Set-Cookie: nada daqui marca o navegador;
 *  - um curinga próprio responde 404 a qualquer URL desconhecida sob
 *    /sem-rastro. Sem ele, um endereço digitado errado (ou um método
 *    trocado) caía no 404 de um contexto vizinho, com o log comum ligado: o
 *    "incoming request" gravava o IP de quem tentava denunciar.
 * Sem limite de taxa por IP: contar por IP é guardar IP. O controle de
 * abuso do canal (ex.: bilhete de uso único emitido no contexto autenticado,
 * sem vínculo gravado com quem o pediu) é desenho da migração do RH — ver
 * docs/arquitetura.md.
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { exigirRotaPublica } from './acesso';
import { conferirOrigem } from './origem';
import type { ModuloDefinido } from '../nucleo/modulos';
import { NAO_ENCONTRADO_API } from '../tipos';

const CABECALHOS_IDENTIFICADORES = [
  'cookie',
  'x-forwarded-for',
  'x-real-ip',
  'forwarded',
  'cf-connecting-ip',
  'user-agent',
  'referer',
] as const;

export const contextoSemRastro: FastifyPluginAsyncZod<{ modulos: readonly ModuloDefinido[] }> = async (
  app,
  { modulos },
) => {
  app.addHook('onRoute', exigirRotaPublica);
  app.addHook('onRequest', conferirOrigem);
  app.addHook('onRequest', async function apagarIdentificadores(req) {
    for (const h of CABECALHOS_IDENTIFICADORES) delete req.headers[h];
    req.cookies = {};
    Object.defineProperty(req, 'ip', { value: '0.0.0.0', configurable: true });
    Object.defineProperty(req, 'ips', { value: [], configurable: true });
  });
  app.addHook('onSend', async function semCookies(_req, reply, payload) {
    reply.removeHeader('set-cookie');
    return payload;
  });

  // '/' cobre também "/sem-rastro" sem a barra final (prefixTrailingSlash
  // do Fastify); '/*', todo o resto que nenhuma rota declarada atende.
  const naoEncontrado = { config: { public: true } };
  app.all('/', naoEncontrado, (_req, reply) => reply.code(404).send(NAO_ENCONTRADO_API));
  app.all('/*', naoEncontrado, (_req, reply) => reply.code(404).send(NAO_ENCONTRADO_API));

  for (const m of modulos) {
    if (m.rotasSemRastro) {
      await app.register(
        async (escopo) => {
          escopo.addHook('onRoute', (rota) => {
            (rota.config ??= {}).modulo = m.slug;
          });
          await escopo.register(m.rotasSemRastro!);
        },
        { prefix: `/${m.slug}` },
      );
    }
  }
};
