/**
 * Rotas do canal de denúncias no contexto SEM RASTRO —
 * {BASE_PATH}/api/sem-rastro/rh/denuncias (docs/porte-rh-parte-c.md §3.3;
 * RHC11–RHC16, RHC21–RHC23, DR201–DR203, XR201–XR207).
 *
 * O contexto já apaga cookie, IP, cadeia de proxies, user-agent e referer,
 * tira o Set-Cookie, não loga e responde 404 a qualquer outro caminho ou
 * método (o GET da consulta incluso: XR205). Aqui:
 *  - a abertura gasta o bilhete (GETDEL) ANTES de olhar o formulário: sem
 *    bilhete válido, 403 e nada gravado; o recibo (protocolo e chave) sai
 *    uma vez, na resposta 201 (XR201) — nunca em sessão, cookie ou Redis;
 *  - o anexo (opcional) passa pelo envio do RH, vai para a pasta
 *    `complaints/` da raiz privada com nome aleatório e `anexo.<ext>` como
 *    nome guardado; o arquivo e a pasta ficam com o mtime da hora cheia;
 *  - a consulta e a resposta levam protocolo e chave no CORPO (XR205); as
 *    falhas contam por um HMAC do endereço que o Nginx entrega num cabeçalho
 *    próprio, descartado na hora (DR203, XR204).
 * Nenhuma ação daqui audita, loga ou notifica: o aviso da comissão é da
 * tarefa da hora cheia (XR203).
 */
import { utimes } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import multipart from '@fastify/multipart';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { Nucleo, RH } from '@unificar/shared';
import {
  PERFIL_RH,
  PedidoRecusado,
  apagarSemErro,
  destinoDoEnvio,
  gravarAtomico,
  opcoesDoMultipart,
  pedidoGrandeDemais,
  raizesDaConfig,
} from '../../nucleo/arquivos';
import { lerFormularioRh, veioArquivo } from './arquivos';
import {
  abrirDenuncia,
  contarFalha,
  encerrada,
  esperaDaFalha,
  falhasDoEndereco,
  gastarBilhete,
  gravarMensagem,
  mensagensDaDenuncia,
  procurarPorCredenciais,
  type DenunciaPelaChave,
} from './canal';

const MC = RH.MENSAGENS_RH_PARTE_C;
const MN = Nucleo.MENSAGENS_NUCLEO;

/** Corpo acima do teto da abertura (texto do app). */
export const MENSAGEM_ABERTURA_GRANDE = 'O envio passou do tamanho máximo (6 MB). Escolha um anexo menor.';

/** O cabeçalho que o Nginx põe (só nas rotas de consulta e resposta) com o $remote_addr (DR203). */
export const CABECALHO_ORIGEM_CANAL = 'x-unificar-canal-origem';

/** Teto do pedido da abertura: o anexo de 5 MB e os campos (XR207; o Nginx usa 6m só nesta rota). */
export const TETO_PEDIDO_ABERTURA = 6 * 1024 * 1024;

/** Subpasta do anexo (Upload::handle('attachment', 'complaints')). */
const SUB_DENUNCIAS = 'complaints';

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Início da hora cheia atual, em segundos (o @touch do PHP: floor(time()/3600)*3600). */
const inicioDaHora = () => Math.floor(Date.now() / 1000 / 3600) * 3600;

/** O endereço que o Nginx entregou (só para o HMAC), apagado do pedido na hora. */
function tirarEndereco(req: FastifyRequest): string | null {
  const v = req.headers[CABECALHO_ORIGEM_CANAL];
  delete req.headers[CABECALHO_ORIGEM_CANAL];
  const t = typeof v === 'string' ? v.trim() : '';
  return t !== '' && t.length <= 64 ? t : null;
}

/** A denúncia como o denunciante a vê pela consulta (RHC21): sem relato, sem id, sem nomes. */
async function paraConsulta(req: FastifyRequest, c: DenunciaPelaChave): Promise<RH.DenunciaConsultada> {
  const { db } = req.server.deps.banco;
  return {
    protocolo: c.protocol,
    situacao: c.status,
    abertaEm: c.created_at.slice(0, 10),
    categoria: (RH.CATEGORIAS_DENUNCIA as string[]).includes(c.category)
      ? (c.category as RH.CategoriaDenuncia)
      : 'outro',
    assunto: c.subject,
    conclusao: c.response ?? null,
    mensagens: await mensagensDaDenuncia(db, c.id, false),
    aceitaMensagem: !encerrada(c.status),
  };
}

export const rotasDoCanalSemRastro: FastifyPluginAsyncZod = async (app) => {
  const { config, redis } = app.deps;
  const { db } = app.deps.banco;
  const raizes = raizesDaConfig(config);

  await app.register(multipart, opcoesDoMultipart(PERFIL_RH, { quantos: 12, bytesPorCampo: 128 * 1024 }));

  /** A falha da consulta: conta (por HMAC), espera e responde a mensagem do PHP (RHC22). */
  async function falhar(reply: FastifyReply, endereco: string | null): Promise<FastifyReply> {
    const falhas = await falhasDoEndereco(redis, endereco);
    await espera(esperaDaFalha(falhas));
    await contarFalha(redis, endereco);
    const bloqueado = endereco !== null && falhas >= config.RH_CANAL_FALHAS_LIMITE;
    const mensagem = bloqueado ? MC.muitasTentativas : MC.credenciaisNaoConferem;
    return reply.code(422).send({ erro: 'credenciais', mensagem, erros: [mensagem] });
  }

  // ------------------------------------------------------------ abertura (RHC11–RHC16)
  app.post('/denuncias', { config: { public: true } }, async (req, reply) => {
    if (pedidoGrandeDemais(req, TETO_PEDIDO_ABERTURA)) {
      reply.header('connection', 'close');
      return reply.code(413).send({ erro: 'grande', mensagem: MENSAGEM_ABERTURA_GRANDE });
    }
    const aceitos = new Set(Object.keys(RH.AberturaDenuncia.shape));
    let form;
    try {
      form = await lerFormularioRh(req, config, aceitos, 'anexo', SUB_DENUNCIAS);
    } catch (e) {
      if (e instanceof PedidoRecusado)
        return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
      throw e;
    }
    const temporario = form.arquivo?.temporario;
    // DR201: o bilhete primeiro — sem ele, nada é gravado (e o temporário sai).
    if (!(await gastarBilhete(redis, form.campos.bilhete))) {
      await apagarSemErro(temporario);
      return reply.code(403).send({ erro: 'bilhete', mensagem: MC.bilheteInvalido });
    }
    const lido = RH.AberturaDenuncia.safeParse(form.campos);
    if (!lido.success) {
      await apagarSemErro(temporario);
      return reply.code(422).send({ erro: 'validacao', mensagem: MC.relatoCurto, erros: [MC.relatoCurto] });
    }
    const d = lido.data;
    if (!RH.relatoSuficiente(d)) {
      await apagarSemErro(temporario);
      return reply.code(422).send({ erro: 'validacao', mensagem: MC.relatoCurto, erros: [MC.relatoCurto] });
    }
    if (!d.consentimento) {
      await apagarSemErro(temporario);
      return reply
        .code(422)
        .send({ erro: 'validacao', mensagem: MC.semConsentimento, erros: [MC.semConsentimento] });
    }

    let anexoToken: string | null = null;
    let anexoNome: string | null = null;
    let anexoCaminho: string | null = null;
    if (veioArquivo(form)) {
      const recusa = (erro: string) => {
        const m = `${MC.anexoRecusado}${erro}`;
        return reply.code(422).send({ erro: 'validacao', mensagem: m, erros: [m], campos: ['anexo'] });
      };
      if (form.descartado || !form.arquivo) {
        await apagarSemErro(temporario);
        return recusa(MN.arquivoExcedeMb('5'));
      }
      try {
        const destino = destinoDoEnvio(PERFIL_RH, raizes, { sub: SUB_DENUNCIAS });
        if (!destino) return recusa(MN.erroAoMover);
        const v = await PERFIL_RH.validar(form.arquivo);
        if (v.erros.length > 0) return recusa(v.erros[0]!);
        // O nome guardado é neutro (o original pode identificar o autor) e o do
        // disco só aleatório (o do Upload levava o segundo exato da abertura).
        const ext = v.extensao.toLowerCase();
        const { nome, caminho } = await gravarAtomico(
          destino.pasta,
          form.arquivo.temporario,
          () => randomBytes(20).toString('hex') + (ext ? `.${ext}` : ''),
        );
        const hora = inicioDaHora();
        await utimes(caminho, hora, hora).catch(() => undefined);
        await utimes(dirname(caminho), hora, hora).catch(() => undefined);
        anexoToken = destino.token(nome);
        anexoNome = `anexo${ext ? `.${ext}` : ''}`;
        anexoCaminho = caminho;
      } finally {
        await apagarSemErro(temporario);
      }
    }

    let recibo: { protocolo: string; chave: string };
    try {
      const r = await abrirDenuncia(db, {
        categoria: d.categoria,
        assunto: d.assunto,
        relato: d.relato,
        envolvidos: d.envolvidos,
        ocorridoEm: d.ocorridoEm,
        local: d.local,
        contato: d.contato,
        anexoToken,
        anexoNome,
      });
      recibo = { protocolo: r.protocolo, chave: r.chave };
    } catch (e) {
      await apagarSemErro(anexoCaminho ?? undefined);
      throw e;
    }
    if (anexoCaminho) {
      const hora = inicioDaHora();
      await utimes(dirname(anexoCaminho), hora, hora).catch(() => undefined);
    }
    return reply.code(201).send(recibo satisfies RH.ReciboDenuncia);
  });

  // ------------------------------------------------------------ consulta (RHC21, RHC22)
  app.post('/denuncias/consulta', { config: { public: true } }, async (req, reply) => {
    const endereco = tirarEndereco(req);
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    const c = await procurarPorCredenciais(db, corpo.protocolo, corpo.chave);
    if (!c) return falhar(reply, endereco);
    return { denuncia: await paraConsulta(req, c) };
  });

  // ------------------------------------------------------------ resposta do denunciante (RHC23)
  app.post('/denuncias/resposta', { config: { public: true } }, async (req, reply) => {
    const endereco = tirarEndereco(req);
    const lido = RH.RespostaDenunciante.safeParse(req.body ?? {});
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    const c = await procurarPorCredenciais(db, corpo.protocolo, corpo.chave);
    if (!c) return falhar(reply, endereco);
    const texto = lido.success ? lido.data.mensagem : '';
    if (texto === '') return { denuncia: await paraConsulta(req, c) };
    if (encerrada(c.status)) {
      return reply.code(409).send({
        erro: 'conflito',
        mensagem: MC.denunciaEncerradaDenunciante,
        erros: [MC.denunciaEncerradaDenunciante],
      });
    }
    await gravarMensagem(db, c.id, 'denunciante', texto, null);
    return { mensagem: MC.mensagemDenuncianteEnviada, denuncia: await paraConsulta(req, c) };
  });
};
