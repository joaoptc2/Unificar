/**
 * Rotas do canal de denúncias no contexto SEM RASTRO —
 * {BASE_PATH}/api/sem-rastro/rh/denuncias (docs/porte-rh-parte-c.md §3.3;
 * RHC11–RHC16, RHC21–RHC23, DR201–DR203, XR201–XR207).
 *
 * O contexto já apaga cookie, IP, cadeia de proxies, user-agent e referer,
 * tira o Set-Cookie, não loga e responde 404 a qualquer outro caminho ou
 * método (o GET da consulta incluso: XR205). Aqui:
 *  - a abertura lê o multipart em fluxo e gasta o bilhete assim que o campo
 *    chega, ANTES do anexo (a tela o manda primeiro): sem bilhete válido
 *    antes do arquivo, o arquivo é lido e descartado sem tocar o disco, 403 e
 *    nada gravado (revisão 1, seg1-07); o recibo (protocolo e chave) sai uma
 *    vez, na resposta 201 (XR201) — nunca em sessão, cookie ou Redis;
 *  - o anexo (opcional) passa pelo envio do RH e vai para a pasta de ESPERA
 *    `complaints/.espera/` com nome aleatório e o mtime da hora cheia; o
 *    passo `canal` da tarefa da hora seguinte o recria em `complaints/` (o
 *    ctime e o birthtime do arquivo final são os da tarefa, não do envio:
 *    seg1-04); `anexo.<ext>` é o nome guardado;
 *  - a consulta e a resposta levam protocolo e chave no CORPO (XR205); as
 *    falhas contam por um HMAC do endereço que o Nginx entrega num cabeçalho
 *    próprio, descartado na hora (DR203, XR204), com o sal só na memória
 *    (revisão 2, seg2-03);
 *  - a abertura não faz pedido nenhum ao Redis: o gasto do bilhete fica na
 *    memória do processo (revisão 2, seg2-01).
 * Nenhuma ação daqui audita, loga ou notifica: o aviso da comissão é da
 * tarefa da hora cheia (XR203).
 */
import { createWriteStream } from 'node:fs';
import { utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomBytes } from 'node:crypto';
import multipart from '@fastify/multipart';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { Nucleo, RH } from '@unificar/shared';
import {
  EnvioInterrompido,
  PERFIL_RH,
  PedidoRecusado,
  apagarSemErro,
  contarBytesDoPedido,
  criarPastaCompartilhada,
  destinoDoEnvio,
  gravarAtomico,
  nomeComoOPhp,
  opcoesDoMultipart,
  pedidoGrandeDemais,
  raizesDaConfig,
  type ArquivoRecebido,
} from '../../nucleo/arquivos';
import { erroDoParserMultipart, pedidoInterrompidoPeloCliente } from '../../nucleo/pedidoInterrompido';
import {
  PASTA_ESPERA_DO_CANAL,
  abrirDenuncia,
  contarFalha,
  encerrada,
  esperaDaFalha,
  falhasDoEndereco,
  gastarBilhete,
  gravarMensagem,
  inicioDaHora,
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

/** Sumidouro do anexo que chega sem bilhete válido antes dele: lido e jogado fora, nada no disco. */
const paraNada = () =>
  new Writable({
    write(_c, _e, feito) {
      feito();
    },
  });

interface FormularioDaAbertura {
  campos: Record<string, string>;
  arquivo: ArquivoRecebido | null;
  /** Veio arquivo escolhido acima do teto (descartado). */
  descartado: boolean;
  /** O bilhete chegou ANTES do anexo (ou sem anexo) e foi gasto agora. */
  bilheteValido: boolean;
}

/**
 * Lê a abertura em fluxo (seg1-07): os campos para a memória; o bilhete é
 * gasto no momento em que o campo chega; o anexo só é gravado (num
 * temporário da pasta de espera) se o bilhete já veio e valia. Sem multipart
 * (JSON, sem anexo), o bilhete do corpo é gasto aqui.
 */
async function lerAbertura(
  req: FastifyRequest,
  pastaEspera: string | null,
  aceitos: ReadonlySet<string>,
  gastar: (bilhete: unknown) => Promise<boolean>,
): Promise<FormularioDaAbertura> {
  const campos: Record<string, string> = {};
  if (!req.isMultipart()) {
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    for (const k of aceitos) {
      const v = corpo[k];
      if (typeof v === 'string') campos[k] = v;
      else if (typeof v === 'number' && Number.isFinite(v)) campos[k] = String(v);
      else if (typeof v === 'boolean') campos[k] = v ? '1' : '';
    }
    return { campos, arquivo: null, descartado: false, bilheteValido: await gastar(campos.bilhete) };
  }
  contarBytesDoPedido(req, TETO_PEDIDO_ABERTURA);
  let bilhete: 'ausente' | 'valido' | 'invalido' = 'ausente';
  let arquivo: ArquivoRecebido | null = null;
  let descartado = false;
  let temporario: string | null = null;
  try {
    for await (const parte of req.parts()) {
      if (parte.type === 'file') {
        const nome = nomeComoOPhp(parte.filename ?? '');
        const aceita = parte.fieldname === 'anexo' && nome !== '' && !arquivo && !descartado;
        if (!aceita || bilhete !== 'valido' || !pastaEspera) {
          // Sem bilhete válido antes do arquivo: nada vai para o disco (seg1-07).
          if (aceita && bilhete === 'ausente') bilhete = 'invalido';
          await pipeline(parte.file, paraNada());
          if (aceita && bilhete === 'valido' && !pastaEspera)
            throw new PedidoRecusado(500, 'sem_pasta', MN.erroAoMover);
          continue;
        }
        await criarPastaCompartilhada(pastaEspera);
        temporario = join(pastaEspera, `.envio-${randomBytes(8).toString('hex')}.part`);
        const destino = createWriteStream(temporario, { flags: 'wx', mode: 0o640 });
        await pipeline(parte.file, destino);
        if (parte.file.truncated) {
          await apagarSemErro(temporario);
          temporario = null;
          descartado = true;
          continue;
        }
        arquivo = { nome, tipoDoNavegador: parte.mimetype, temporario, bytes: destino.bytesWritten };
      } else {
        if (!aceitos.has(parte.fieldname)) continue;
        const valor = typeof parte.value === 'string' ? parte.value : String(parte.value);
        if (parte.fieldname === 'bilhete' && bilhete === 'ausente') {
          bilhete = (await gastar(valor)) ? 'valido' : 'invalido';
        }
        campos[parte.fieldname] = valor;
      }
    }
  } catch (e) {
    await apagarSemErro(temporario);
    if (e instanceof PedidoRecusado) throw e;
    const codigo = (e as { code?: string }).code;
    if (codigo === 'FST_PARTS_LIMIT' || codigo === 'FST_FILES_LIMIT' || codigo === 'FST_FIELDS_LIMIT') {
      throw new PedidoRecusado(413, 'grande', MENSAGEM_ABERTURA_GRANDE);
    }
    if (pedidoInterrompidoPeloCliente(req, e)) throw new EnvioInterrompido();
    if (erroDoParserMultipart(e)) throw new PedidoRecusado(400, 'requisicao', 'Requisição inválida.');
    throw e;
  }
  return { campos, arquivo, descartado, bilheteValido: bilhete === 'valido' };
}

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
    const destino = destinoDoEnvio(PERFIL_RH, raizes, { sub: SUB_DENUNCIAS });
    const pastaEspera = destino ? join(destino.pasta, PASTA_ESPERA_DO_CANAL) : null;
    let form: FormularioDaAbertura;
    try {
      // seg2-01: o gasto fica na memória do processo — o envio não toca o Redis.
      form = await lerAbertura(req, pastaEspera, aceitos, async (b) => gastarBilhete(config, b));
    } catch (e) {
      if (e instanceof PedidoRecusado)
        return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
      throw e;
    }
    const temporario = form.arquivo?.temporario;
    // DR201: sem o bilhete gasto (antes do anexo), nada é gravado.
    if (!form.bilheteValido) {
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
    if (form.arquivo !== null || form.descartado) {
      const recusa = (erro: string) => {
        const m = `${MC.anexoRecusado}${erro}`;
        return reply.code(422).send({ erro: 'validacao', mensagem: m, erros: [m], campos: ['anexo'] });
      };
      if (form.descartado || !form.arquivo) {
        await apagarSemErro(temporario);
        return recusa(MN.arquivoExcedeMb('5'));
      }
      try {
        if (!destino || !pastaEspera) return recusa(MN.erroAoMover);
        const v = await PERFIL_RH.validar(form.arquivo);
        if (v.erros.length > 0) return recusa(v.erros[0]!);
        // O nome guardado é neutro (o original pode identificar o autor) e o do
        // disco só aleatório (o do Upload levava o segundo exato da abertura).
        // O arquivo espera em .espera/ até a tarefa da hora seguinte (seg1-04);
        // o token já aponta para o lugar definitivo.
        const ext = v.extensao.toLowerCase();
        const { nome, caminho } = await gravarAtomico(
          pastaEspera,
          form.arquivo.temporario,
          () => randomBytes(20).toString('hex') + (ext ? `.${ext}` : ''),
        );
        const hora = inicioDaHora();
        await utimes(caminho, hora, hora).catch(() => undefined);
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
