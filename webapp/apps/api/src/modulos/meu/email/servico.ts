/**
 * Serviço da caixa de e-mail pessoal (email.php e lib.php;
 * docs/porte-meu-espaco.md MS85–MS110). A conta (sem senha) fica em
 * meu_email_contas; a senha, cifrada na sessão (senhaNaSessao.ts). Toda
 * conexão passa pela trava de SSRF e vai ao IP conferido (rede.ts); só as
 * portas da lista; 'nenhuma' não conecta (XMS8). O motivo de uma falha
 * aparece para a pessoa sem a senha; nada disso vai a log ou auditoria.
 */
import { sql } from 'drizzle-orm';
import { parseFragment, serialize } from 'parse5';
import type { DefaultTreeAdapterMap } from 'parse5';
import type { Db } from '@unificar/db';
import { sanitizarHtml } from '@unificar/documentos';
import { Meu, emailValidoPhp, trimPhp } from '@unificar/shared';
import { ehloDoEmail } from '../../../nucleo/email/config';
import { conversarSmtp, ErroSmtp } from '../../../nucleo/email/smtp';
import { RecusaMeu, invalido, linhas } from '../comum';
import { ClienteImap, ErroImap } from './imap';
import { lerMensagem } from './mime';
import { conferirHostPessoal, HostRecusado, type RedeEmailPessoal } from './rede';
import { esquecerSenha, guardarSenha, lerSenha, type CofreDaSessao } from './senhaNaSessao';

const M = Meu.MENSAGENS_MEU;
const N = Meu.NOVAS_MENSAGENS_MEU;
const LE = Meu.LIMITES_EMAIL;

export interface LinhaConta {
  host: string;
  porta: number;
  seguranca: 'ssl' | 'starttls' | 'nenhuma';
  usuario: string;
  caixa: string;
  smtp_host: string;
  smtp_porta: number;
  smtp_seg: 'ssl' | 'tls' | 'nenhuma';
  ultimo_ok: string | null;
}

export async function conta(db: Db, eu: number): Promise<LinhaConta | null> {
  const [c] = linhas<LinhaConta>(
    await db.execute(sql`
      SELECT host, porta, seguranca, usuario, caixa, smtp_host, smtp_porta, smtp_seg, ultimo_ok
        FROM meu_email_contas WHERE user_id = ${eu}`),
  );
  return c ?? null;
}

export function respostaDaConta(
  c: LinhaConta | null,
  aberta: boolean,
  conexaoSegura: boolean,
): Meu.ContaResposta {
  return {
    configurada: c !== null,
    host: c?.host ?? '',
    porta: c ? Number(c.porta) : 993,
    seguranca: c?.seguranca ?? 'ssl',
    usuario: c?.usuario ?? '',
    caixa: c?.caixa ?? 'INBOX',
    smtpHost: c?.smtp_host ?? '',
    smtpPorta: c ? Number(c.smtp_porta) : 465,
    smtpSeg: c?.smtp_seg ?? 'ssl',
    ultimoOk: c?.ultimo_ok ?? null,
    aberta: c !== null && aberta,
    conexaoSegura,
  };
}

/** A senha nunca aparece numa mensagem de erro (email.php:157-165). */
function semSenha(texto: string, senha: string): string {
  return senha === '' ? texto : texto.split(senha).join('(senha omitida)');
}

/** Configurar (email.php:31-71) com a trava de SSRF e a lista de portas. */
export async function salvarConta(
  db: Db,
  rede: RedeEmailPessoal,
  eu: number,
  entrada: Meu.ContaEntrada,
): Promise<void> {
  const r = Meu.normalizarConta(entrada);
  if (!r.ok) throw invalido(r.erro);
  const v = r.valores;
  if (!rede.portasImap.includes(v.porta) || !rede.portasSmtp.includes(v.smtpPorta)) {
    throw invalido(N.portaNaoPermitida);
  }
  try {
    await conferirHostPessoal(rede, v.host);
    await conferirHostPessoal(rede, v.smtpHost);
  } catch (e) {
    if (e instanceof HostRecusado) throw invalido(M.servidorInvalido);
    throw e;
  }
  await db.execute(sql`
    INSERT INTO meu_email_contas (user_id, host, porta, seguranca, usuario, caixa, smtp_host, smtp_porta, smtp_seg, ativo)
    VALUES (${eu}, ${v.host}, ${v.porta}, ${v.seguranca}, ${v.usuario}, ${v.caixa}, ${v.smtpHost}, ${v.smtpPorta}, ${v.smtpSeg}, 1)
    ON DUPLICATE KEY UPDATE host = VALUES(host), porta = VALUES(porta), seguranca = VALUES(seguranca),
        usuario = VALUES(usuario), caixa = VALUES(caixa), smtp_host = VALUES(smtp_host),
        smtp_porta = VALUES(smtp_porta), smtp_seg = VALUES(smtp_seg), ativo = 1`);
}

/** meu_email_conectar: conferência de novo no uso (não só ao salvar), IP conferido, LOGIN. */
async function conectar(rede: RedeEmailPessoal, c: LinhaConta, senha: string): Promise<ClienteImap> {
  if (c.seguranca === 'nenhuma') throw new ErroImap(N.semCriptografia);
  if (!rede.portasImap.includes(Number(c.porta))) throw new ErroImap(N.portaNaoPermitida);
  let ip: string;
  try {
    ip = await conferirHostPessoal(rede, c.host);
  } catch {
    throw new ErroImap('Servidor de e-mail inválido: use um endereço público.');
  }
  const cli = new ClienteImap({
    host: c.host,
    endereco: rede.enderecoDeConexao(ip),
    porta: Number(c.porta),
    seguranca: c.seguranca,
    tempoLimite: LE.segundosImap,
    ...(rede.ca ? { ca: rede.ca } : {}),
  });
  try {
    await cli.conectar();
    await cli.autenticar(c.usuario, senha);
    return cli;
  } catch (e) {
    cli.fechar();
    throw e;
  }
}

/** Abrir a caixa (email.php:74-106). Devolve true se abriu (para a auditoria). */
export async function abrir(
  db: Db,
  rede: RedeEmailPessoal,
  cofre: CofreDaSessao,
  senha: string,
  requisicaoSegura: boolean,
  agora: string,
): Promise<string> {
  if (!requisicaoSegura) throw invalido(M.senhaPorHttp);
  const c = await conta(db, cofre.userId);
  if (senha === '' || c === null) throw invalido(M.informeSenha);
  try {
    const cli = await conectar(rede, c, senha);
    try {
      await cli.selecionar(c.caixa);
    } finally {
      cli.fechar();
    }
  } catch (e) {
    await esquecerSenha(cofre);
    throw invalido(M.naoAbriuCaixa(semSenha((e as Error).message, senha)));
  }
  if (!(await guardarSenha(cofre, senha))) throw new RecusaMeu(401, 'sessao', 'Sessão expirada.');
  await db.execute(sql`UPDATE meu_email_contas SET ultimo_ok = ${agora} WHERE user_id = ${cofre.userId}`);
  return M.caixaAberta;
}

export async function aberta(
  db: Db,
  cofre: CofreDaSessao,
): Promise<{ conta: LinhaConta | null; senha: string }> {
  const c = await conta(db, cofre.userId);
  return { conta: c, senha: c ? await lerSenha(cofre) : '' };
}

/** Lista das 25 mais recentes (email.php:171-195): erro com "recusad" tranca (MS101). */
export async function listar(
  db: Db,
  rede: RedeEmailPessoal,
  cofre: CofreDaSessao,
): Promise<Meu.ListaEmailResposta> {
  const { conta: c, senha } = await aberta(db, cofre);
  if (c === null || senha === '') throw new RecusaMeu(409, 'trancada', M.caixaTrancada);
  try {
    const cli = await conectar(rede, c, senha);
    try {
      const total = await cli.selecionar(c.caixa);
      const lista = await cli.listar(total, LE.mensagensNaLista);
      return {
        mensagens: lista
          .filter((m) => m.uid > 0)
          .map((m) => ({ uid: m.uid, de: m.de, assunto: m.assunto, data: m.data, lida: m.lida })),
        erro: null,
        trancou: false,
      };
    } finally {
      cli.fechar();
    }
  } catch (e) {
    const erro = semSenha((e as Error).message, senha);
    const trancou = /recusad/i.test(erro);
    if (trancou) await esquecerSenha(cofre);
    return { mensagens: [], erro, trancou };
  }
}

type No = DefaultTreeAdapterMap['childNode'];
const EXTERNO = /^\s*(https?:)?\/\//i;

/**
 * O HTML sanitizado (MS98) com as imagens remotas bloqueadas (XMS7): <img>,
 * <source> e srcset externos saem, e estilo com url(...) perde o atributo.
 */
export function htmlSeguroSemImagens(html: string): { html: string; bloqueadas: boolean } {
  const limpo = sanitizarHtml(html);
  const frag = parseFragment(limpo);
  let bloqueadas = false;
  const andar = (nos: No[]) => {
    for (let i = nos.length - 1; i >= 0; i--) {
      const n = nos[i]!;
      if (!('tagName' in n)) continue;
      const el = n;
      const attr = (nome: string) => el.attrs.find((a) => a.name === nome)?.value ?? '';
      if (
        (el.tagName === 'img' || el.tagName === 'source' || el.tagName === 'image') &&
        (EXTERNO.test(attr('src')) ||
          EXTERNO.test(attr('srcset')) ||
          EXTERNO.test(attr('href')) ||
          EXTERNO.test(attr('xlink:href')))
      ) {
        nos.splice(i, 1);
        bloqueadas = true;
        continue;
      }
      if (/url\s*\(/i.test(attr('style'))) {
        el.attrs = el.attrs.filter((a) => a.name !== 'style');
        bloqueadas = true;
      }
      if (attr('background') !== '') {
        el.attrs = el.attrs.filter((a) => a.name !== 'background');
        bloqueadas = true;
      }
      andar(el.childNodes);
    }
  };
  andar(frag.childNodes);
  return { html: serialize(frag), bloqueadas };
}

/** Ler uma mensagem (marca lida), com o assunto e a citação da resposta (MS96–MS100, MS104). */
export async function ler(
  db: Db,
  rede: RedeEmailPessoal,
  cofre: CofreDaSessao,
  uid: number,
): Promise<Meu.MensagemLida> {
  const { conta: c, senha } = await aberta(db, cofre);
  if (c === null || senha === '') throw new RecusaMeu(409, 'trancada', M.caixaTrancada);
  let bruta: { bruto: string; truncada: boolean } | null;
  try {
    const cli = await conectar(rede, c, senha);
    try {
      await cli.selecionar(c.caixa);
      bruta = await cli.mensagemBruta(uid, true);
    } finally {
      cli.fechar();
    }
  } catch (e) {
    const erro = semSenha((e as Error).message, senha);
    if (/recusad/i.test(erro)) await esquecerSenha(cofre);
    throw new RecusaMeu(502, 'imap', erro);
  }
  if (bruta === null) throw new RecusaMeu(404, 'nao_encontrado', 'Mensagem não encontrada.');
  const m = lerMensagem(bruta.bruto);
  const seguro = m.html !== '' ? htmlSeguroSemImagens(m.html) : { html: null, bloqueadas: false };
  const quando =
    m.data !== ''
      ? `${m.data.slice(8, 10)}/${m.data.slice(5, 7)}/${m.data.slice(0, 4)} às ${m.data.slice(11, 16)}`
      : '';
  const quem = m.de.nome !== '' ? m.de.nome : m.de.email;
  return {
    uid,
    de: m.de,
    para: m.para,
    assunto: m.assunto,
    data: m.data,
    texto: m.texto,
    html: seguro.html,
    imagensBloqueadas: seguro.bloqueadas,
    truncada: bruta.truncada,
    anexos: m.anexos.slice(0, LE.anexosListados).map((a) => ({
      nome: Array.from(a.nome).slice(0, LE.caracteresNomeAnexo).join(''),
      tipo: a.tipo,
      bytes: a.bytes,
    })),
    assuntoResposta: Meu.assuntoDeResposta(m.assunto),
    citacao: Meu.citarMensagem(quando, quem, m.texto),
  };
}

function escaparHtml(t: string): string {
  return t
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** nl2br(htmlspecialchars($corpo)): o <br /> antes de cada quebra. */
function nl2br(t: string): string {
  return t.replace(/(\r\n|\n\r|\n|\r)/g, '<br />$1');
}

/**
 * Responder (email.php:114-166) pelo SMTP da própria pessoa, no IP
 * conferido. Devolve { ok, mensagem } — a auditoria grava só o ok.
 */
export async function responder(
  db: Db,
  rede: RedeEmailPessoal,
  cofre: CofreDaSessao,
  nome: string,
  entrada: Meu.ResponderEmailEntrada,
): Promise<{ ok: boolean; mensagem: string }> {
  const { conta: c, senha } = await aberta(db, cofre);
  if (c === null || senha === '') throw new RecusaMeu(409, 'trancada', M.caixaTrancada);
  const corpo = trimPhp(entrada.corpo);
  if (!emailValidoPhp(entrada.para) || corpo === '') throw invalido(M.confiraDestinatario);
  if (c.smtp_seg === 'nenhuma') throw invalido(N.semCriptografia);
  if (!rede.portasSmtp.includes(Number(c.smtp_porta))) throw invalido(N.portaNaoPermitida);
  let ip: string;
  try {
    ip = await conferirHostPessoal(rede, c.smtp_host);
  } catch {
    throw invalido(M.smtpInvalido);
  }
  try {
    await conversarSmtp(
      {
        host: c.smtp_host,
        port: String(c.smtp_porta),
        encryption: c.smtp_seg,
        user: c.usuario,
        from: c.usuario,
        from_name: nome,
        reply_to: '',
      },
      entrada.para,
      entrada.assunto,
      nl2br(escaparHtml(corpo)),
      {
        senha,
        ehlo: ehloDoEmail({ ehlo: '' } as Parameters<typeof ehloDoEmail>[0]),
        tempoLimite: LE.segundosImap,
        transcricao: false,
        segredos: { senha, usuario: c.usuario },
        // O destino já conferido: o cliente do núcleo conecta neste IP, com o nome no SNI.
        conferirDestino: async () => rede.enderecoDeConexao(ip),
        ...(rede.ca ? { ca: rede.ca } : {}),
      },
    );
    return { ok: true, mensagem: M.respostaEnviada(entrada.para) };
  } catch (e) {
    const motivo = e instanceof ErroSmtp || e instanceof Error ? e.message : 'falha no servidor de envio.';
    return { ok: false, mensagem: M.naoEnviou(semSenha(motivo || 'falha no servidor de envio.', senha)) };
  }
}
