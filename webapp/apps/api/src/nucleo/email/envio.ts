/**
 * Um envio de e-mail — o Mailer::sendDetailed do PHP (NC20, NC21, NC26;
 * N/Mailer.php:67-144): a casca (a menos que o envio seja "cru"), o destino
 * e o remetente validados, o envio desligado, a conversa SMTP e o resultado
 * com o caminho, o código, o erro (já sem segredos), as etapas, a
 * transcrição e o tempo.
 *
 * Divergências: sem servidor configurado é sempre SEM_SERVIDOR (XN7 — o Node
 * não tem a função mail(); `fallback_mail` é lido e ignorado: com servidor e
 * `fallback_mail = '1'`, a falha do SMTP fica com o código real e gasta
 * tentativa, como no padrão 'auto' do PHP, onde o PHP do VPS cairia no mail()
 * e reteria tudo como FUNCAO_MAIL — fid1-01); o log de uma
 * falha leva só o código (XN6 — nunca a resposta do servidor, que costuma
 * repetir o endereço do destinatário). Nunca loga destinatário, assunto ou
 * corpo.
 */
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../config';
import { aplicarCasca, contextoDaCasca, type ContextoDaCasca, type OpcoesCasca } from './casca';
import { configDoEmail, configDoEnvio, ehloDoEmail, tempoLimiteDoEmail, type ConfigEmail } from './config';
import { ehEmail, ocultarSegredos } from './enderecos';
import type { ConferirDestino } from './redeSegura';
import { conversarSmtp, ErroSmtp } from './smtp';

const M = Nucleo.MENSAGENS_NUCLEO;

/** Só o que um log sem dado pessoal precisa: o nível e uma linha com números e códigos. */
export type LogDoEnvio = Pick<FastifyBaseLogger, 'info' | 'warn'>;

export interface OpcoesEnvio {
  /** Não aplica a casca (o corpo já é o documento inteiro). */
  cru?: boolean;
  casca?: OpcoesCasca;
  /** Guarda a conversa com o servidor (a tela de teste). */
  transcricao?: boolean;
  /** Valores ainda não gravados (a tela de teste). */
  trocas?: Partial<Record<Nucleo.CampoConfigEmail, string>>;
  senha?: string;
  tempoLimite?: number;
  responderPara?: string;
  /** Só nos testes: a autoridade do certificado do SMTP de teste. */
  ca?: string | Buffer;
  /** Para não reler settings a cada mensagem de uma rodada da fila. */
  efetiva?: ConfigEmail;
  contextoCasca?: ContextoDaCasca;
  log?: LogDoEnvio;
  /** A trava de rede (XA17): o IP conferido em que conectar. */
  conferirDestino?: ConferirDestino | null;
}

/** Envia uma mensagem; nunca lança por falha de envio (o resultado diz o código). */
export async function enviarEmail(
  db: Db,
  config: Config,
  destino: string,
  assunto: string,
  html: string,
  opcoes: OpcoesEnvio = {},
): Promise<Nucleo.ResultadoEnvio> {
  const t0 = performance.now();
  const efetiva = opcoes.efetiva ?? (await configDoEmail(db, config));
  const cfg = configDoEnvio(efetiva, opcoes.trocas);
  // vc-seg-01: as credenciais que a conversa USA (a senha e o usuário digitados na tela de teste
  // valem no lugar dos gravados), senão o token do AUTH repetido pelo servidor sairia intacto.
  const senhaDaConversa = opcoes.senha ?? efetiva.senha;
  const segredos = { senha: senhaDaConversa, usuario: cfg.user };
  const r: Nucleo.ResultadoEnvio = {
    ok: false,
    caminho: 'nenhum',
    codigo: null,
    erro: '',
    etapas: {},
    transcricao: [],
    ms: 0,
  };
  const fim = (codigo: Nucleo.CodigoErroEmail | null, erro: string): Nucleo.ResultadoEnvio => {
    r.codigo = codigo;
    r.erro = ocultarSegredos(erro, segredos);
    r.ms = Math.max(0, Math.round(performance.now() - t0));
    return r;
  };

  let corpo = html;
  if (!opcoes.cru) {
    corpo = aplicarCasca(
      assunto,
      html,
      opcoes.casca ?? {},
      opcoes.contextoCasca ?? (await contextoDaCasca(db, config)),
    );
  }

  if (!ehEmail(destino)) return fim('ENDERECO_INVALIDO', M.destinoInvalido);
  if (!ehEmail(cfg.from)) return fim('ENDERECO_INVALIDO', M.remetenteInvalido(cfg.from));
  if (cfg.enabled !== '1') {
    // Sem o destinatário e sem o assunto (F2 de Documentos): com o envio
    // desligado, TODA mensagem passa por aqui.
    opcoes.log?.warn('Mailer desabilitado — e-mail não enviado (Administração > E-mail).');
    return fim('DESABILITADO', M.envioDesligado);
  }
  if (cfg.host === '') return fim('SEM_SERVIDOR', M.semServidor);

  r.caminho = 'smtp';
  try {
    const conversa = await conversarSmtp(cfg, destino, assunto, corpo, {
      senha: senhaDaConversa,
      ehlo: ehloDoEmail(cfg),
      tempoLimite: tempoLimiteDoEmail(opcoes.tempoLimite ?? cfg.timeout),
      transcricao: opcoes.transcricao === true,
      segredos,
      ...(opcoes.responderPara !== undefined ? { responderPara: opcoes.responderPara } : {}),
      ...(opcoes.ca ? { ca: opcoes.ca } : {}),
      ...(opcoes.conferirDestino ? { conferirDestino: opcoes.conferirDestino } : {}),
    });
    r.etapas = conversa.etapas;
    r.transcricao = conversa.transcricao;
    r.ok = true;
    return fim(null, '');
  } catch (e) {
    if (e instanceof ErroSmtp) {
      r.etapas = e.etapas;
      r.transcricao = e.transcricao;
      // XN6: só o código; a mensagem (com a resposta do servidor) não vai para log.
      opcoes.log?.warn({ codigo: e.codigo }, 'SMTP falhou');
      return fim(e.codigo, e.message);
    }
    opcoes.log?.warn({ codigo: 'CONEXAO' }, 'SMTP falhou');
    return fim('CONEXAO', (e as Error).message ?? '');
  }
}
