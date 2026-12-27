/**
 * Serviço da caixa de e-mail pessoal (email.php e lib.php;
 * docs/porte-meu-espaco.md MS85–MS110). A conta (sem senha) fica em
 * meu_email_contas; a senha, cifrada na sessão (senhaNaSessao.ts). Toda
 * conexão passa pela trava de SSRF e vai ao IP conferido (rede.ts); só as
 * portas da lista; 'nenhuma' não conecta (XMS8). O motivo de uma falha
 * aparece para a pessoa sem a senha; nada disso vai a log ou auditoria.
 */
import { sql } from 'drizzle-orm';
import type { DefaultTreeAdapterMap } from 'parse5';
import type { Db } from '@unificar/db';
import {
  corpoDoDocumento,
  estimarNos,
  filtroRapido,
  imagemComoImg,
  percorrer,
  serializarFilhos,
} from '@unificar/documentos';
import { Meu, emailValidoPhp, trimPhp } from '@unificar/shared';
import { ehloDoEmail } from '../../../nucleo/email/config';
import { conversarSmtp, ErroSmtp } from '../../../nucleo/email/smtp';
import { RecusaMeu, invalido, linhas } from '../comum';
import { ClienteImap, CredencialRecusada, ErroImap } from './imap';
import { lerMensagem } from './mime';
import { conferirHostPessoal, HostRecusado, type RedeEmailPessoal } from './rede';
import { esquecerSenha, guardarSenha, lerSenha, type CofreDaSessao } from './senhaNaSessao';
import type { LimiteDeTentativas } from './tentativas';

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

/**
 * Vagas de conversa com um servidor de e-mail: no máximo `porPessoa` por
 * pessoa e `noProcesso` no processo; acima disso, 429 sem tocar na sessão
 * (a senha guardada continua lá). Com o orçamento de bytes de cada conversa,
 * a memória que a caixa pessoal pode prender fica limitada.
 */
function criarVagas(porPessoa: number, noProcesso: number, mensagem: string) {
  const porId = new Map<number, number>();
  let abertas = 0;
  return async function comVaga<T>(eu: number, fazer: () => Promise<T>): Promise<T> {
    const minhas = porId.get(eu) ?? 0;
    if (minhas >= porPessoa || abertas >= noProcesso) throw new RecusaMeu(429, 'ocupado', mensagem);
    porId.set(eu, minhas + 1);
    abertas++;
    try {
      return await fazer();
    } finally {
      abertas--;
      const resto = (porId.get(eu) ?? 1) - 1;
      if (resto <= 0) porId.delete(eu);
      else porId.set(eu, resto);
    }
  };
}

/** Conversas IMAP (revisão 1, carga1-03): 2 por pessoa, 16 no processo. */
export const comVagaNaCaixa = criarVagas(LE.conexoesImapPorPessoa, LE.conexoesImapNoProcesso, N.caixaOcupada);

/**
 * Envios pelo SMTP pessoal (revisão 2, carga2-01; XMS35): o "Responder" não
 * passava por teto nenhum, e centenas de envios simultâneos contra um SMTP
 * calado prendiam a mensagem montada de cada um por até 3 × 20 s (1,6 GB com
 * 600). Agora 1 por pessoa e 8 no processo; a mensagem só é montada depois
 * de conseguir a vaga.
 */
export const comVagaNoEnvio = criarVagas(LE.enviosSmtpPorPessoa, LE.enviosSmtpNoProcesso, N.envioOcupado);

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

/**
 * A conexão ou o LOGIN falhou ao abrir a caixa: a mesma resposta 422 de
 * antes, numa classe própria para a rota auditar a falha (revisão 2,
 * seg2-01: só o id e ok=false, XMS2/XMS33).
 */
export class FalhaAoAbrir extends RecusaMeu {
  constructor(mensagem: string) {
    super(422, 'invalido', mensagem);
  }
}

/**
 * Abrir a caixa (email.php:74-106). Antes de conectar, o teto de falhas
 * (revisão 2, seg2-01; revisão 3, verif-seg-01; XMS33): passou → 429 sem
 * conectar. Só a credencial recusada pelo servidor conta (erro de conexão,
 * de TLS ou de porta, não); o sucesso zera os contadores da pessoa.
 */
export async function abrir(
  db: Db,
  rede: RedeEmailPessoal,
  cofre: CofreDaSessao,
  senha: string,
  requisicaoSegura: boolean,
  agora: string,
  tentativas: LimiteDeTentativas,
): Promise<string> {
  if (!requisicaoSegura) throw invalido(M.senhaPorHttp);
  const c = await conta(db, cofre.userId);
  if (senha === '' || c === null) throw invalido(M.informeSenha);
  const daConta = { usuario: c.usuario, host: c.host };
  await tentativas.conferir(cofre.userId, daConta);
  await comVagaNaCaixa(cofre.userId, async () => {
    try {
      const cli = await conectar(rede, c, senha);
      try {
        await cli.selecionar(c.caixa);
      } finally {
        cli.fechar();
      }
    } catch (e) {
      await esquecerSenha(cofre);
      if (e instanceof CredencialRecusada) await tentativas.falhou(cofre.userId, daConta);
      throw new FalhaAoAbrir(M.naoAbriuCaixa(semSenha((e as Error).message, senha)));
    }
  });
  await tentativas.abriu(cofre.userId, daConta);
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
  return comVagaNaCaixa(cofre.userId, () => listarAberta(rede, cofre, c, senha));
}

async function listarAberta(
  rede: RedeEmailPessoal,
  cofre: CofreDaSessao,
  c: LinhaConta,
  senha: string,
): Promise<Meu.ListaEmailResposta> {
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

/**
 * Imagem que pode ficar: só a embutida (`data:image/...`). Todo o resto —
 * http(s), `//host`, `\\host`, `https:\\host`, relativa — sai (revisão 1,
 * seg1-03/web1-07: o teste antigo, por "http(s)://" ou "//", deixava passar as
 * formas com barra invertida, que o navegador resolve para outro host). Antes
 * de olhar, o que o leitor de URL do navegador ignora: tab e quebras em
 * qualquer lugar, espaços e controles nas pontas.
 */
function imagemEmbutida(src: string): boolean {
  // eslint-disable-next-line no-control-regex
  const limpo = src.replace(/[\t\n\r]/g, '').replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '');
  return /^data:image\//i.test(limpo);
}

/**
 * Sinais de recurso remoto que o sanitizador já remove sozinho (fundo,
 * pôster, srcset, url() e image-set() no estilo, @import): não chegam a
 * fazer pedido, mas a tela avisa que algo foi bloqueado (revisão 1, web1-07).
 * Busca simples, sem regex, para não ter custo além do linear.
 */
function temRecursoRemoto(html: string): boolean {
  const baixo = html.toLowerCase();
  return ['url(', 'image-set(', 'background=', 'poster=', 'srcset=', '@import', 'lowsrc=', 'dynsrc='].some(
    (m) => baixo.includes(m),
  );
}

/**
 * Propriedades de estilo que o HTML de um e-mail pode manter (revisão 2,
 * seg2-05; XMS26). Antes (revisão 1, seg1-02) era uma lista NEGRA de
 * posição, e um comentário CSS entre o nome e os dois-pontos (`position`,
 * comentário, `:fixed`) passava. Agora é uma lista de PERMITIDAS:
 * cor, fundo sem imagem, fonte e texto, margem e recuo não negativos, borda,
 * tamanho, tabela e lista. Fica de fora tudo o que tira um pedaço do lugar
 * (position, z-index, top/left…, inset, transform, translate, float…),
 * prefixos de navegador e o resto.
 */
const ESTILO_PERMITIDO = new Set([
  'color',
  'background',
  'background-color',
  'font',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'font-variant',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'text-align',
  'text-decoration',
  'text-decoration-line',
  'text-decoration-color',
  'text-decoration-style',
  'text-transform',
  'text-indent',
  'vertical-align',
  'white-space',
  'word-break',
  'word-wrap',
  'overflow-wrap',
  'direction',
  'unicode-bidi',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-color',
  'border-style',
  'border-width',
  'border-radius',
  'border-collapse',
  'border-spacing',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-top-style',
  'border-right-style',
  'border-bottom-style',
  'border-left-style',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'width',
  'min-width',
  'max-width',
  'height',
  'min-height',
  'max-height',
  'display',
  'table-layout',
  'caption-side',
  'empty-cells',
  'list-style',
  'list-style-type',
  'list-style-position',
  'opacity',
  'visibility',
  'box-sizing',
  'overflow',
  'overflow-x',
  'overflow-y',
  'text-overflow',
]);

/** Margem e recuo negativos puxam o conteúdo para fora da caixa da mensagem. */
const SEM_VALOR_NEGATIVO = /^(margin(-top|-right|-bottom|-left)?|text-indent)$/;

/**
 * O estilo só com as declarações permitidas. Os comentários CSS viram
 * espaço ANTES de separar (como o navegador faz: o comentário separa
 * símbolos), e o nome é comparado sem espaços, em minúsculas; declarações
 * separadas por ";" fora de aspas e parênteses.
 */
export function estiloPermitidoNoEmail(estilo: string): string {
  const semComentarios = estilo.replace(/\/\*[\s\S]*?(\*\/|$)/g, ' ');
  const declaracoes: string[] = [];
  let atual = '';
  let aspas = '';
  let parenteses = 0;
  for (const c of semComentarios) {
    if (aspas !== '') {
      if (c === aspas) aspas = '';
    } else if (c === '"' || c === "'") aspas = c;
    else if (c === '(') parenteses++;
    else if (c === ')') parenteses = Math.max(0, parenteses - 1);
    else if (c === ';' && parenteses === 0) {
      declaracoes.push(atual);
      atual = '';
      continue;
    }
    atual += c;
  }
  declaracoes.push(atual);
  const mantidas: string[] = [];
  for (const d of declaracoes) {
    const p = d.indexOf(':');
    if (p === -1) continue;
    const nome = d.slice(0, p).trim().toLowerCase();
    const valor = d.slice(p + 1).trim();
    if (!ESTILO_PERMITIDO.has(nome) || valor === '') continue;
    if (SEM_VALOR_NEGATIVO.test(nome) && /(^|[\s(,])-\s*[\d.]/.test(valor)) continue;
    mantidas.push(`${nome}:${valor}`);
  }
  return mantidas.join('; ');
}

const MIDIA_EXTERNA = new Set(['img', 'source', 'image', 'input', 'video', 'audio', 'picture']);

/**
 * O HTML sanitizado (MS98) com as imagens remotas bloqueadas (XMS7), só com
 * os estilos permitidos e sem `class` (revisão 2, seg2-05: as utilidades do
 * próprio app, como `position-fixed`, valiam dentro da mensagem). Numa
 * árvore só (revisão 2, carga2-04): o sanitizador e este filtro andam na
 * mesma árvore, sem serializar e analisar de novo; a caminhada é com pilha
 * (sem recursão).
 *
 * O que cada camada garante: o servidor entrega o HTML sem `position`,
 * `z-index`, deslocamentos, `transform`, margem negativa e `class`; a caixa
 * da tela (`.meu-email-corpo`, `contain: layout paint`) ainda prende e
 * recorta o que um navegador ler de outro jeito.
 */
export function htmlSeguroSemImagens(html: string): { html: string; bloqueadas: boolean } {
  let bloqueadas = temRecursoRemoto(html);
  if (trimPhp(html) === '') return { html: '', bloqueadas };
  const corpo = corpoDoDocumento(imagemComoImg(filtroRapido(html)));
  percorrer(corpo);
  const pilha: { childNodes: No[] }[] = [corpo];
  while (pilha.length > 0) {
    const pai = pilha.pop()!;
    const nos = pai.childNodes;
    for (let i = nos.length - 1; i >= 0; i--) {
      const n = nos[i]!;
      if (!('tagName' in n)) continue;
      const el = n;
      const attr = (nome: string) => el.attrs.find((a) => a.name === nome)?.value ?? null;
      if (MIDIA_EXTERNA.has(el.tagName)) {
        const fontes = ['src', 'srcset', 'href', 'xlink:href', 'poster'].map(attr).filter((v) => v !== null);
        if (fontes.some((v) => v.trim() !== '' && !imagemEmbutida(v)) || attr('srcset') !== null) {
          nos.splice(i, 1);
          bloqueadas = true;
          continue;
        }
      }
      const estilo = attr('style');
      if (estilo !== null) {
        if (/url\s*\(/i.test(estilo)) {
          el.attrs = el.attrs.filter((a) => a.name !== 'style');
          bloqueadas = true;
        } else {
          const novo = estiloPermitidoNoEmail(estilo);
          el.attrs =
            novo === ''
              ? el.attrs.filter((a) => a.name !== 'style')
              : el.attrs.map((a) => (a.name === 'style' ? { ...a, value: novo } : a));
        }
      }
      if (attr('background') !== null) bloqueadas = true;
      el.attrs = el.attrs.filter((a) => a.name !== 'background' && a.name !== 'class');
      pilha.push(el);
    }
  }
  return { html: serializarFilhos(corpo), bloqueadas };
}

/**
 * O HTML pode ser mostrado formatado? (revisão 2, carga2-04; XMS37). A
 * sanitização é síncrona e roda no laço único do processo: um HTML denso de
 * 2 MiB (meio milhão de nós) prendia todo mundo por mais de 1 s a cada
 * abertura. A estimativa de nós é linear e não monta nada.
 */
export function htmlCabeNaTela(html: string): boolean {
  return Buffer.byteLength(html, 'utf8') <= LE.bytesHtmlExibido && estimarNos(html) <= LE.nosHtmlExibido;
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
  const bruta = await comVagaNaCaixa(cofre.userId, async () => {
    try {
      const cli = await conectar(rede, c, senha);
      try {
        await cli.selecionar(c.caixa);
        return await cli.mensagemBruta(uid, true);
      } finally {
        cli.fechar();
      }
    } catch (e) {
      const erro = semSenha((e as Error).message, senha);
      if (/recusad/i.test(erro)) await esquecerSenha(cofre);
      throw new RecusaMeu(502, 'imap', erro);
    }
  });
  if (bruta === null) throw new RecusaMeu(404, 'nao_encontrado', 'Mensagem não encontrada.');
  const m = lerMensagem(bruta.bruto);
  const grandeDemais = m.html !== '' && !htmlCabeNaTela(m.html);
  const seguro =
    m.html !== '' && !grandeDemais ? htmlSeguroSemImagens(m.html) : { html: null, bloqueadas: false };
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
    htmlGrandeDemais: grandeDemais,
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
  return comVagaNoEnvio(cofre.userId, () => enviarResposta(rede, c, senha, nome, entrada, corpo, ip));
}

async function enviarResposta(
  rede: RedeEmailPessoal,
  c: LinhaConta,
  senha: string,
  nome: string,
  entrada: Meu.ResponderEmailEntrada,
  corpo: string,
  ip: string,
): Promise<{ ok: boolean; mensagem: string }> {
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
