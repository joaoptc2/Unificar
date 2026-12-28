/**
 * Montagem do servidor: a árvore de contextos (plugins encapsulados).
 *
 *   raiz ── helmet (CSP estrita), cookies, trustProxy só loopback,
 *   │       negação por padrão (onRoute), erros em JSON, log sem dados
 *   ├── {BASE_PATH}/api   no-store em TODA resposta, 404 em JSON
 *   │   ├── PÚBLICO       rate limit, origem; sem sessão
 *   │   ├── AUTENTICADO   origem, sessão, CSRF, troca de senha, permissão,
 *   │   │                 auditoria — conta e módulos se registram aqui
 *   │   └── SEM RASTRO    /sem-rastro: sem sessão, sem auditoria, sem log
 *   └── {BASE_PATH}       ESTÁTICO: shell do PWA e manifesto
 *
 * Os três contextos da API são IRMÃOS: hooks e decorators de um não existem
 * nos outros (encapsulamento do Fastify). É isso que torna o "sem rastro"
 * uma garantia estrutural, e não uma convenção.
 */
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { HtmlPesadoDemais, sanitizarHtml } from '@unificar/documentos';
import { MENSAGENS_INTRANET } from '@unificar/shared';
import { exigirDeclaracaoDeAcesso } from './contextos/acesso';
import { contextoAutenticado } from './contextos/autenticado';
import { contextoEstatico } from './contextos/estatico';
import { contextoPublico } from './contextos/publico';
import { contextoDosEnderecosAntigos } from './rotas/enderecosAntigos';
import { contextoSemRastro } from './contextos/semRastro';
import { CargaDeDocumentos, opcoesDaCarga } from './nucleo/documentos/carga';
import { cacheDaRespostaDaApi } from './nucleo/cacheDaApi';
import { fontesDeImagem } from './nucleo/documentos/pagina';
import { MotorPdf, opcoesDoMotorPdf } from './nucleo/documentos/pdf/motor';
import { CAMINHOS_OCULTOS_NO_LOG, serializadoresDeLog } from './nucleo/logSeguro';
import { baseAbsolutaDosUploads } from './nucleo/uploads';
import type { ModuloDefinido } from './nucleo/modulos';
import { erroDoParserMultipart, pedidoInterrompidoPeloCliente } from './nucleo/pedidoInterrompido';
import { fontesDeImagemDoChat } from './modulos/chat/anexos';
import { NAO_ENCONTRADO_API, type Dependencias } from './tipos';

export interface OpcoesApp {
  modulos: readonly ModuloDefinido[];
  logger?: FastifyServerOptions['logger'];
}

export async function construirApp(deps: Dependencias, opcoes: OpcoesApp) {
  const { config } = deps;
  // Os serializadores que tiram query string e valores de consulta do log
  // (nucleo/logSeguro.ts) valem também quando o teste troca o destino ou o
  // nível: as opções dele se somam a estas, não as substituem.
  const logger: FastifyServerOptions['logger'] =
    opcoes.logger === false
      ? false
      : {
          level: config.LOG_LEVEL,
          redact: CAMINHOS_OCULTOS_NO_LOG,
          serializers: serializadoresDeLog,
          ...(typeof opcoes.logger === 'object' ? opcoes.logger : {}),
        };
  const app = Fastify({
    logger,
    // Só o Nginx da própria máquina pode dizer qual é o IP do cliente. De
    // qualquer outra origem o X-Forwarded-For é ignorado: senão o contador
    // de força bruta por IP nunca acumularia (o defeito que Audit::ip() do
    // PHP já corrigiu) e a auditoria gravaria IPs inventados. 'loopback' =
    // 127.0.0.0/8 e ::1: com só 127.0.0.1, um Nginx que chegasse por ::1
    // (upstream "localhost") faria TODOS os clientes parecerem um IP só — e
    // cinco falhas de qualquer pessoa bloqueariam o login do hospital inteiro.
    trustProxy: 'loopback',
    // As rotas são todas declaradas; o HEAD automático de cada GET não
    // acrescenta nada e dobraria as entradas na checagem de declaração.
    exposeHeadRoutes: false,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('deps', deps);
  // Um gerador de PDF por processo: o Chromium só abre no primeiro PDF.
  const motorPdf = new MotorPdf(opcoesDoMotorPdf(config), app.log);
  app.decorate('motorPdf', motorPdf);
  app.addHook('onClose', async () => motorPdf.encerrar());
  app.decorate('cargaDocumentos', new CargaDeDocumentos(opcoesDaCarga(config), sanitizarHtml));

  // Antes de qualquer register: o hook vale para as rotas de todos os filhos.
  app.addHook('onRoute', exigirDeclaracaoDeAcesso);

  await app.register(helmet, {
    // CSP estrita, sem CDN: tudo vem do próprio app (Bootstrap e ícones são
    // empacotados pelo Vite; as fontes da marca, de {BASE}/fontes/). As cores
    // da marca e o CSS livre do administrador são folhas do próprio app
    // ({BASE}/marca.css, marca-sessao.css, css-livre.css; XA2 e XA5 de
    // docs/porte-aparencia.md), sob style-src 'self'.
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        // seg-01: sem 'self' — o Quill do formulário mostra o conteúdo do
        // documento na própria tela, e um <img> relativo nele fazia o
        // navegador pedir, com o cookie de quem edita, rotas que auditam (do
        // app e do PHP). Só data:, as imagens dos layouts e as do próprio app.
        imgSrc: [
          ...fontesDeImagem(config),
          // Logo, logo claro, favicon e fundo da marca (docs/porte-aparencia.md
          // §3.7, XA4): da base dos uploads — UPLOADS_URL, que depois da
          // virada é o próprio domínio, sem o endereço do PHP.
          `${baseAbsolutaDosUploads(config)}/branding/`,
          `${config.origem}${config.BASE_PATH}/icones/`,
          `${config.origem}${config.BASE_PATH}/assets/`,
          // Comunicação (docs/porte-chat.md §13): os emojis e a prévia dos anexos.
          ...fontesDeImagemDoChat(config),
        ],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
        ...(config.cookieSeguro ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    // HSTS só faz sentido servido por https (o Nginx também o envia).
    strictTransportSecurity: config.cookieSeguro ? { maxAge: 15552000, includeSubDomains: false } : false,
    crossOriginEmbedderPolicy: false,
  });
  await app.register(cookie);

  app.setErrorHandler((erro: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(erro)) {
      return reply.code(400).send({ erro: 'validacao', mensagem: 'Dados inválidos na requisição.' });
    }
    // seg-08: HTML com nós demais (lido do banco, gravado por outro caminho):
    // a montagem parou no teto e a resposta é uma recusa, não um 500 — e,
    // sobretudo, não a queda do processo com todos os pedidos em andamento.
    const qualquer: unknown = erro;
    if (qualquer instanceof HtmlPesadoDemais) {
      req.log.warn({ teto: qualquer.teto }, 'html recusado: nós demais');
      return reply
        .code(422)
        .send({ erro: 'html_pesado', mensagem: MENSAGENS_INTRANET.documentoDenso(qualquer.teto) });
    }
    if (erro.statusCode === 429) {
      return reply.code(429).send({
        erro: 'muitas_requisicoes',
        mensagem: 'Muitas requisições. Aguarde um minuto e tente novamente.',
      });
    }
    if (erro.statusCode && erro.statusCode >= 400 && erro.statusCode < 500) {
      return reply.code(erro.statusCode).send({ erro: 'requisicao', mensagem: 'Requisição inválida.' });
    }
    // v3-lgpd_logs-02: corpo malformado ou cortado pelo cliente (qualquer rota
    // com multipart, como a de layouts) não é erro do servidor.
    if (pedidoInterrompidoPeloCliente(req, erro)) {
      req.log.info('pedido interrompido pelo cliente');
      return reply.code(400).send({ erro: 'requisicao', mensagem: 'Requisição inválida.' });
    }
    if (erroDoParserMultipart(erro)) {
      return reply.code(400).send({ erro: 'requisicao', mensagem: 'Requisição inválida.' });
    }
    req.log.error({ err: erro }, 'erro não tratado');
    return reply.code(500).send({
      erro: 'interno',
      mensagem: 'Ocorreu um erro inesperado. O ocorrido foi registrado para o suporte de TI.',
    });
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.code(404).type('text/plain; charset=utf-8').send('Não encontrado.'),
  );

  await app.register(
    async (api) => {
      // Resposta de API nunca vai para cache (navegador, proxy ou service
      // worker): ela traz dados pessoais e de saúde. O hook mora no escopo da
      // API, e não na raiz comparando req.url com o prefixo: o roteador
      // decodifica a URL e "/app/%61pi/auth/me" chega à rota /api/auth/me,
      // mas req.url continua cru — a comparação por texto deixava essa
      // resposta (com o token CSRF) sair sem no-store.
      api.addHook('onSend', async function semCacheNaApi(_req, reply, payload) {
        // A única exceção é marcada pela própria rota (cacheProprioNaApi: arquivo sem dado pessoal).
        reply.header('cache-control', cacheDaRespostaDaApi(reply));
        return payload;
      });
      // API desconhecida: 404 em JSON, com no-store. É uma rota curinga, e
      // não um setNotFoundHandler, porque em produção o curinga do shell
      // (/app/*, contexto estático) casaria antes de qualquer 404 — e o
      // pedido cairia num contexto sem as garantias da API. As rotas
      // declaradas sempre vencem o curinga (estático > parâmetro > curinga).
      api.all('/*', { config: { public: true } }, (_req, reply) => reply.code(404).send(NAO_ENCONTRADO_API));
      await api.register(contextoPublico, { modulos: opcoes.modulos });
      // Os endereços antigos do PHP (/index.php?... pelo Nginx sem PHP; etapa 11, virada.md V26).
      await api.register(contextoDosEnderecosAntigos, { modulos: opcoes.modulos });
      await api.register(contextoAutenticado, { modulos: opcoes.modulos });
      await api.register(contextoSemRastro, {
        prefix: '/sem-rastro',
        logLevel: 'silent',
        modulos: opcoes.modulos,
      });
    },
    { prefix: `${config.BASE_PATH}/api` },
  );
  // Sem log nenhum (etapa 11, webapp/docs/virada.md V17): os arquivos do app
  // e as folhas da marca, que a tela do canal de denúncias carrega junto.
  await app.register(contextoEstatico, { prefix: config.BASE_PATH, logLevel: 'silent' });

  return app;
}

export type App = Awaited<ReturnType<typeof construirApp>>;
