/**
 * Canal de denúncias anônimo (RH8; docs/porte-rh-parte-c.md RHC9–RHC25,
 * DR201–DR204, DR209, DR219, XR201–XR209): o bilhete de uso único, a
 * abertura, o protocolo e a chave, a consulta e a resposta do denunciante, a
 * lista e a apuração da comissão, as mensagens e o passo `canal` da rotina.
 *
 * Anonimato ESTRUTURAL (a regra de ouro do ComplaintController):
 *  - nada aqui grava, loga ou audita quem abriu, consultou ou respondeu — a
 *    linha não tem user_id, employee_id nem IP; o bilhete é ASSINADO e não
 *    fica em lugar nenhum na emissão (revisão 1, seg1-01), e o gasto fica só
 *    na memória do processo (revisão 2, seg2-01): o envio não toca o Redis
 *    (nem o OBJECT IDLETIME de uma chave guarda o segundo da denúncia);
 *  - nenhuma chave do canal no Redis tem prazo relativo ao pedido: todas
 *    vencem numa fronteira fixa de 15 minutos (seg1-01); o sal do HMAC do
 *    endereço não vai para o Redis (revisão 2, seg2-03);
 *  - toda hora gravada do canal é a hora CHEIA (a abertura, updated_at,
 *    responded_at, closed_at, as mensagens dos dois lados — XR206/DR209,
 *    seg1-03 — e o mtime do anexo; o anexo só chega à pasta definitiva na
 *    tarefa da hora seguinte, seg1-04); o id da mensagem é um passeio
 *    sorteado por denúncia (revisão 2, seg2-02): cresce dentro da conversa
 *    e não a põe entre as mensagens de outra denúncia;
 *  - as notificações da comissão saem SÓ pela tarefa da hora cheia
 *    (`passoCanal`, por `notificarCanalDaHora`; XR203);
 *  - as falhas do acompanhamento contam por um HMAC do endereço com um sal
 *    que gira a cada 15 min e mora só na memória do processo (XR204,
 *    seg2-03); o endereço nunca é guardado.
 *
 * Onde trocar cada decisão: `CotaDeBilhetes`/`emitirBilhete`/`gastarBilhete`
 * (DR201), `contarFalha` (DR203), `podeVerCanal` (DR204), `gravarMensagem`
 * (DR209) e `passoCanal`/`moverAnexosDaEspera` (DR219).
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { copyFile, readdir, stat, unlink, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import type { Config } from '../../config';
import { notificarCanalDaHora } from '../../nucleo/notificacoes';
import { Permissoes } from '../../nucleo/permissoes';
import { gravarConfiguracao, lerConfiguracao, tabelaDeConfiguracoes } from '../../nucleo/settings';
import { afetadas, chaveDuplicada, idInserido, linhas } from './comum';

const L = RH.LIMITES_RH_PARTE_C;

// ---------------------------------------------------------------------------
// Chaves do Redis (o keyPrefix do processo vem antes): nada da pessoa nelas
// ---------------------------------------------------------------------------

const PREFIXO = 'rh:canal:';
/**
 * O contador de falhas do acompanhamento: a única chave do canal no Redis
 * (revisão 2: os gastos do bilhete e o sal do HMAC saíram dele, seg2-01 e
 * seg2-03). O nome traz só o HMAC do endereço, que ninguém refaz sem o sal
 * da memória do processo.
 */
const chaveFalhas = (hmac: string) => `${PREFIXO}falhas:${hmac}`;

/**
 * A última hora cheia já tratada pelo passo `canal` da rotina (carga1-03):
 * em settings, no espaço `tarefas.` que a visão do Node grava (o mesmo do
 * registro de execução). Só a hora, nada da denúncia.
 */
export const CHAVE_ULTIMA_HORA_DO_CANAL = 'tarefas.rh-rotina.canal_ate_hora';

/** Período do sal das falhas e prazo do contador (DR203): baldes fixos de 15 min. */
const SEGUNDOS_PERIODO_SAL = 15 * 60;

const sha256 = (t: string | Buffer) => createHash('sha256').update(t).digest('hex');

// ---------------------------------------------------------------------------
// Bilhete de uso único (DR201; revisão 1: seg1-01, seg1-02, carga1-05)
// ---------------------------------------------------------------------------

/** Os bilhetes vencem em fronteiras fixas: baldes de 15 min. */
const SEGUNDOS_BALDE = 15 * 60;

/**
 * A chave que assina os bilhetes: aleatória, só na memória deste processo
 * (a unit sobe um `node` só). Reiniciar o processo — publicação, restauração
 * de backup — invalida os bilhetes ainda não gastos, e a tela pede outro.
 * Nada no Redis nem no disco: a emissão não deixa marca nenhuma.
 */
const CHAVE_DOS_BILHETES = randomBytes(32);

const baldeDe = (ms: number) => Math.floor(ms / 1000 / SEGUNDOS_BALDE);

/** Quantos baldes depois do da emissão o bilhete ainda vale (15 min → 1: vale de 15 a 30 min). */
function baldesDeValidade(minutos: number): number {
  return Math.max(1, Math.ceil((minutos * 60) / SEGUNDOS_BALDE));
}

const assinatura = (corpo: Buffer) =>
  createHmac('sha256', CHAVE_DOS_BILHETES).update(corpo).digest().subarray(0, 12);

/**
 * A cota de bilhetes, só na MEMÓRIA do processo (seg1-02, carga1-05): por
 * conta e por hora cheia (UTC), e um teto global da hora que vale só a
 * partir do segundo bilhete de cada conta — o primeiro de cada conta na hora
 * nunca é negado, então uma conta (ou várias) não fecha o canal para as
 * outras. A conta entra por um HMAC com um sal aleatório que é trocado (e o
 * mapa inteiro apagado) a cada hora: nada no Redis, no banco ou no log, e
 * nenhum instante guardado além da hora. Com mais de um processo, cada um
 * contaria o seu (hoje a unit sobe um só).
 */
export class CotaDeBilhetes {
  private hora = -1;
  private sal = randomBytes(32);
  private porConta = new Map<string, number>();
  private total = 0;

  /** true = pode emitir (e já conta); false = 429. */
  reservar(usuarioId: number, porConta: number, porHora: number, agora = Date.now()): boolean {
    const hora = Math.floor(agora / 3_600_000);
    if (hora !== this.hora) {
      this.hora = hora;
      this.sal = randomBytes(32);
      this.porConta = new Map();
      this.total = 0;
    }
    const marca = createHmac('sha256', this.sal).update(String(usuarioId)).digest('hex').slice(0, 32);
    const ja = this.porConta.get(marca) ?? 0;
    if (ja >= porConta) return false;
    if (ja >= 1 && this.total >= porHora) return false;
    this.porConta.set(marca, ja + 1);
    this.total += 1;
    return true;
  }
}

/**
 * Emite o bilhete que a abertura gasta no contexto sem rastro: 16 bytes
 * aleatórios, o balde de 15 min da emissão e 12 bytes de HMAC (32 bytes em
 * base64url). Nada é gravado: nem Redis, nem sessão (a rota não a renova),
 * nem log. null = cota da conta ou teto global da hora (429).
 */
export function emitirBilhete(
  cota: CotaDeBilhetes,
  config: Pick<
    Config,
    'RH_CANAL_BILHETE_MINUTOS' | 'RH_CANAL_BILHETES_POR_HORA' | 'RH_CANAL_BILHETES_POR_CONTA'
  >,
  usuarioId: number,
  agora = Date.now(),
): RH.BilheteDenuncia | null {
  if (!cota.reservar(usuarioId, config.RH_CANAL_BILHETES_POR_CONTA, config.RH_CANAL_BILHETES_POR_HORA, agora))
    return null;
  const balde = baldeDe(agora);
  const corpo = Buffer.alloc(20);
  randomBytes(16).copy(corpo, 0);
  corpo.writeUInt32BE(balde, 16);
  const bilhete = Buffer.concat([corpo, assinatura(corpo)]).toString('base64url');
  const vence = (balde + baldesDeValidade(config.RH_CANAL_BILHETE_MINUTOS) + 1) * SEGUNDOS_BALDE;
  return { bilhete, validoPor: Math.max(1, vence - Math.floor(agora / 1000)) };
}

/**
 * Os bilhetes já gastos, só na MEMÓRIA do processo (revisão 2, seg2-01): um
 * conjunto por balde da emissão, descartado quando o balde sai da validade.
 * Antes ficavam num conjunto do Redis, e o SADD do envio zerava o OBJECT
 * IDLETIME da chave: quem lê o Redis ao vivo tirava dali o segundo exato da
 * denúncia (e, pelo SCARD, quantas houve no balde). A chave que assina os
 * bilhetes também é da memória: reiniciar o processo invalida os não gastos
 * de qualquer jeito, então nada se perde guardando o gasto aqui. O tamanho é
 * limitado pela cota de emissão (por conta e global, por hora).
 */
export class GastosDosBilhetes {
  private porBalde = new Map<number, Set<string>>();

  /** true = ainda não tinha sido gasto (e agora foi). */
  gastar(balde: number, marca: string, atual: number, validade: number): boolean {
    for (const b of [...this.porBalde.keys()]) if (atual - b > validade) this.porBalde.delete(b);
    let gastos = this.porBalde.get(balde);
    if (!gastos) {
      gastos = new Set();
      this.porBalde.set(balde, gastos);
    }
    if (gastos.has(marca)) return false;
    gastos.add(marca);
    return true;
  }

  /** Quantos baldes estão guardados agora (os testes conferem o descarte). */
  baldes(): number {
    return this.porBalde.size;
  }
}

/** Os gastos deste processo (um só, como a chave dos bilhetes). */
export const GASTOS_DOS_BILHETES = new GastosDosBilhetes();

/**
 * Gasta o bilhete: confere a assinatura (tempo constante) e o balde, e marca
 * o gasto na memória do processo (seg2-01) — nenhum pedido ao Redis, nenhum
 * arquivo: o envio sem rastro não deixa marca de tempo em lugar nenhum.
 * true = valia e agora não vale mais.
 */
export function gastarBilhete(
  config: Pick<Config, 'RH_CANAL_BILHETE_MINUTOS'>,
  bilhete: unknown,
  agora = Date.now(),
  gastos: GastosDosBilhetes = GASTOS_DOS_BILHETES,
): boolean {
  if (typeof bilhete !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(bilhete)) return false;
  const bruto = Buffer.from(bilhete, 'base64url');
  if (bruto.length !== 32) return false;
  const corpo = bruto.subarray(0, 20);
  if (!timingSafeEqual(bruto.subarray(20), assinatura(corpo))) return false;
  const balde = corpo.readUInt32BE(16);
  const atual = baldeDe(agora);
  const n = baldesDeValidade(config.RH_CANAL_BILHETE_MINUTOS);
  if (balde > atual || atual - balde > n) return false;
  return gastos.gastar(balde, corpo.subarray(0, 16).toString('hex'), atual, n);
}

// ---------------------------------------------------------------------------
// Protocolo, chave e gravação da abertura (RHC13, RHC14)
// ---------------------------------------------------------------------------

/** Chave de acompanhamento: 16 bytes aleatórios em 32 hexadecimais. */
export function gerarChave(): string {
  return randomBytes(16).toString('hex');
}

/** Protocolo DEN-<ano>-<6 caracteres do alfabeto sem 0, 1, I e O> (o ano do servidor, como o date('Y') do PHP). */
export function gerarProtocolo(ano: number): string {
  let suf = '';
  for (let i = 0; i < 6; i++) suf += RH.ALFABETO_PROTOCOLO[randomInt(0, RH.ALFABETO_PROTOCOLO.length)];
  return `DEN-${ano}-${suf}`;
}

export interface DadosDaAbertura {
  categoria: RH.CategoriaDenuncia;
  assunto: string;
  relato: string;
  envolvidos: string;
  ocorridoEm: string | null;
  local: string;
  contato: string;
  anexoToken: string | null;
  anexoNome: string | null;
}

/** Hora cheia do banco: o created_at do canal (Complaint.php:47-81). */
const HORA_CHEIA_DO_BANCO = sql`DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00')`;

/**
 * Complaint::open: grava a denúncia com a hora cheia (created_at e
 * updated_at no mesmo INSERT — o PHP fazia um UPDATE logo depois) e devolve
 * o protocolo e a chave, que só a resposta do POST leva (XR201). O
 * protocolo repetido sorteia de novo (até 5 vezes, como o PHP).
 */
export async function abrirDenuncia(
  db: Db,
  d: DadosDaAbertura,
): Promise<{ id: number; protocolo: string; chave: string }> {
  const chave = gerarChave();
  const [{ ano }] = linhas<{ ano: number }>(await db.execute(sql`SELECT YEAR(NOW()) AS ano`)) as [
    { ano: number },
  ];
  for (let tentativa = 1; ; tentativa++) {
    const protocolo = gerarProtocolo(Number(ano));
    try {
      const r = await db.execute(sql`
        INSERT INTO rh_complaints (protocol, key_hash, category, subject, body, involved, occurred_at, location,
                                   contact, attachment_path, attachment_name, status, created_at, updated_at)
        VALUES (${protocolo}, ${sha256(chave)}, ${d.categoria}, ${d.assunto}, ${d.relato}, ${d.envolvidos || null},
                ${d.ocorridoEm}, ${d.local || null}, ${d.contato || null}, ${d.anexoToken}, ${d.anexoNome},
                'nova', ${HORA_CHEIA_DO_BANCO}, ${HORA_CHEIA_DO_BANCO})`);
      return { id: idInserido(r), protocolo, chave };
    } catch (e) {
      if (tentativa >= L.tentativasProtocolo || !chaveDuplicada(e, 'uq_rh_cmp_protocol')) throw e;
    }
  }
}

// ---------------------------------------------------------------------------
// Consulta pelo protocolo e pela chave (RHC21)
// ---------------------------------------------------------------------------

export interface DenunciaPelaChave {
  id: number;
  protocol: string;
  status: RH.SituacaoDenuncia;
  category: string;
  subject: string;
  response: string | null;
  created_at: string;
}

/**
 * Complaint::findByCredentials: protocolo e chave no formato do PHP (aparados,
 * caixa), o hash comparado em tempo constante. O hash nunca sai daqui.
 */
export async function procurarPorCredenciais(
  db: Db,
  protocoloCru: unknown,
  chaveCrua: unknown,
): Promise<DenunciaPelaChave | null> {
  const protocolo = RH.normalizarProtocolo(protocoloCru);
  const chave = RH.normalizarChave(chaveCrua);
  if (!protocolo || !chave) return null;
  const [l] = linhas<DenunciaPelaChave & { key_hash: string }>(
    await db.execute(sql`
      SELECT id, protocol, key_hash, status, category, subject, response,
             DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
        FROM rh_complaints WHERE protocol = ${protocolo} LIMIT 1`),
  );
  const esperado = Buffer.from(sha256(chave), 'utf8');
  const gravado = Buffer.from(
    String(l?.key_hash ?? '')
      .padEnd(64, '0')
      .slice(0, 64),
    'utf8',
  );
  const confere = timingSafeEqual(esperado, gravado) && l !== undefined;
  if (!confere || !l) return null;
  return {
    id: Number(l.id),
    protocol: l.protocol,
    status: l.status,
    category: l.category,
    subject: l.subject,
    response: l.response,
    created_at: l.created_at,
  };
}

/** Encerrada não aceita mensagem (RHC20, RHC23). */
export function encerrada(situacao: string): boolean {
  return (RH.SITUACOES_DENUNCIA_ENCERRADA as readonly string[]).includes(situacao);
}

// ---------------------------------------------------------------------------
// Falhas do acompanhamento (DR203, XR204)
// ---------------------------------------------------------------------------

/**
 * O sal do período (aleatório), só na MEMÓRIA do processo (revisão 2,
 * seg2-03): antes ficava no Redis ao lado dos contadores, e quem lesse os
 * dois na janela de 15 a 30 min refazia o HMAC de cada endereço por força
 * bruta (uma /16 em ~50 ms; o IPv4 inteiro em ~2 h). Agora o Redis só tem o
 * contador, com o HMAC no nome, e o sal some da memória no período seguinte
 * (ou ao reiniciar: os contadores recomeçam — a janela é de 15 min de
 * qualquer jeito).
 */
class SaisDoPeriodo {
  private sais = new Map<number, Buffer>();

  doPeriodo(periodo: number): Buffer {
    for (const p of [...this.sais.keys()]) if (p < periodo) this.sais.delete(p);
    let sal = this.sais.get(periodo);
    if (!sal) {
      sal = randomBytes(32);
      this.sais.set(periodo, sal);
    }
    return sal;
  }
}

const SAIS = new SaisDoPeriodo();

const periodoAtual = () => Math.floor(Date.now() / 1000 / SEGUNDOS_PERIODO_SAL);

/** HMAC-SHA256(sal, endereço) em 16 bytes hexadecimais; o endereço é descartado por quem chama. */
function marcaDoEndereco(endereco: string, periodo: number): string {
  return createHmac('sha256', SAIS.doPeriodo(periodo)).update(endereco, 'utf8').digest('hex').slice(0, 32);
}

/** Falhas recentes do endereço (0 sem endereço: sem o cabeçalho do Nginx não há contagem). */
export async function falhasDoEndereco(redis: Redis, endereco: string | null): Promise<number> {
  if (!endereco) return 0;
  const v = await redis.get(chaveFalhas(marcaDoEndereco(endereco, periodoAtual())));
  return Number(v ?? 0) || 0;
}

/**
 * Conta uma falha do endereço até o fim do período de 15 min (o HMAC muda
 * com o sal do período seguinte); nada no banco, nada no log, e o sal fica
 * fora do Redis (seg2-03).
 */
export async function contarFalha(redis: Redis, endereco: string | null): Promise<void> {
  if (!endereco) return;
  const periodo = periodoAtual();
  const chave = chaveFalhas(marcaDoEndereco(endereco, periodo));
  await redis
    .multi()
    .incr(chave)
    .expireat(chave, (periodo + 1) * SEGUNDOS_PERIODO_SAL)
    .exec();
}

/** A espera da falha: min(3 s, 0,4 s × (1 + min(falhas, 6))) (RHC22). */
export function esperaDaFalha(falhas: number): number {
  return Math.min(3000, 400 * (1 + Math.min(Math.max(0, falhas), 6)));
}

// ---------------------------------------------------------------------------
// Mensagens (RHC18, RHC20, RHC21, RHC23; XR206, DR209)
// ---------------------------------------------------------------------------

/**
 * Os ids das mensagens (revisão 2, seg2-02): a PRIMEIRA mensagem de cada
 * denúncia ganha um id sorteado em [ID_MENSAGEM_MINIMO, ID_MENSAGEM_MINIMO +
 * FAIXA_PRIMEIRA_MENSAGEM); cada mensagem seguinte, o maior id da própria
 * denúncia mais um passo sorteado de 1 a PASSO_MAXIMO_MENSAGEM. Dentro da
 * conversa o id cresce (a ordem é a mesma do PHP, que ordena por id); entre
 * denúncias diferentes, os ids não guardam relação com o tempo.
 */
export const ID_MENSAGEM_MINIMO = 2 ** 30;
export const ID_MENSAGEM_MAXIMO = 2 ** 31 - 1;
export const FAIXA_PRIMEIRA_MENSAGEM = 2 ** 29;
export const PASSO_MAXIMO_MENSAGEM = 2 ** 16;
/** Sorteios antes de desistir (a colisão com o passeio de outra denúncia é rara). */
const SORTEIOS_ID_MENSAGEM = 8;

/** O próximo id da conversa (seg2-02): o sorteio do começo ou o passo sorteado depois do último. */
export function proximoIdDaMensagem(ultimo: number | null): number {
  if (ultimo === null) return randomInt(ID_MENSAGEM_MINIMO, ID_MENSAGEM_MINIMO + FAIXA_PRIMEIRA_MENSAGEM);
  const id = ultimo + randomInt(1, PASSO_MAXIMO_MENSAGEM + 1);
  // ~8 mil mensagens numa denúncia antes do teto: aí o passo vira 1.
  return id <= ID_MENSAGEM_MAXIMO ? id : ultimo + 1;
}

/**
 * Complaint::addMessage com a hora CHEIA nos dois lados (XR206/DR209): a do
 * denunciante sem user_id; a da comissão com o user_id de quem escreve e
 * responded_at = a hora cheia na denúncia (seg1-03: nem responded_at nem o
 * updated_at do ON UPDATE ficam com o segundo exato).
 *
 * Revisão 2 (seg2-02, XR240): o id não vem mais do AUTO_INCREMENT, que era
 * um relógio global — o id da resposta do denunciante ficava entre os ids
 * das mensagens da comissão de QUALQUER denúncia, e com o horário daquelas
 * (log do Node, do Nginx) a resposta ficava presa entre dois instantes
 * exatos. Agora o id é um passeio sorteado POR DENÚNCIA
 * (proximoIdDaMensagem): só diz a ordem dentro da própria conversa, que a
 * comissão já vê. Duas mensagens ao mesmo tempo na mesma denúncia podem sair
 * em qualquer ordem entre si (a ordem entre elas não tem sentido).
 */
export async function gravarMensagem(
  db: Db,
  denunciaId: number,
  autor: 'denunciante' | 'comissao',
  corpo: string,
  usuarioId: number | null,
): Promise<void> {
  for (let tentativa = 1; ; tentativa++) {
    const [u] = linhas<{ ultimo: number | string | null }>(
      await db.execute(
        sql`SELECT MAX(id) AS ultimo FROM rh_complaint_messages WHERE complaint_id = ${denunciaId}`,
      ),
    );
    const ultimo = u?.ultimo === null || u?.ultimo === undefined ? null : Number(u.ultimo);
    try {
      await db.execute(sql`
        INSERT INTO rh_complaint_messages (id, complaint_id, author, user_id, body, created_at)
        VALUES (${proximoIdDaMensagem(ultimo)}, ${denunciaId}, ${autor}, ${autor === 'comissao' ? usuarioId : null},
                ${corpo}, ${HORA_CHEIA_DO_BANCO})`);
      break;
    } catch (e) {
      if (chaveDuplicada(e, 'PRIMARY') && tentativa < SORTEIOS_ID_MENSAGEM) continue;
      throw e;
    }
  }
  if (autor === 'comissao') {
    await db.execute(
      sql`UPDATE rh_complaints SET responded_at = ${HORA_CHEIA_DO_BANCO}, updated_at = ${HORA_CHEIA_DO_BANCO} WHERE id = ${denunciaId}`,
    );
  }
}

/**
 * A conversa na ordem do id (Complaint::messages; o id cresce dentro da
 * conversa também nas mensagens do app, seg2-02). A da comissão sai com a
 * data e a hora CHEIA ("por volta das HH h"), mesmo as que o PHP gravou com
 * o segundo exato; a do denunciante, só com a data. O nome da conta só nas
 * mensagens da comissão e só para a comissão.
 */
export async function mensagensDaDenuncia(
  db: Db,
  denunciaId: number,
  paraComissao: boolean,
): Promise<RH.MensagemDenuncia[]> {
  const ls = linhas<{
    author: 'denunciante' | 'comissao';
    body: string;
    quando: string;
    user_name: string | null;
  }>(
    await db.execute(sql`
      SELECT m.author, m.body, DATE_FORMAT(m.created_at, '%Y-%m-%d %H:00:00') AS quando, u.name AS user_name
        FROM rh_complaint_messages m LEFT JOIN users u ON u.id = m.user_id
       WHERE m.complaint_id = ${denunciaId} ORDER BY m.id`),
  );
  return ls.map((m) => ({
    autor: m.author,
    nome: paraComissao && m.author === 'comissao' ? (m.user_name ?? null) : null,
    corpo: m.body,
    quando: m.author === 'comissao' ? m.quando : m.quando.slice(0, 10),
  }));
}

// ---------------------------------------------------------------------------
// Comissão: lista, apuração (RHC17–RHC20)
// ---------------------------------------------------------------------------

/**
 * Complaint::listing (RHC17): filtros exatos, ordem da situação e a abertura
 * mais nova, até 300. "Aguardando": mensagem do denunciante com id maior que
 * a última da comissão (o id cresce dentro da conversa, seg2-02).
 */
export async function listaDaComissao(db: Db, f: RH.FiltroDenuncias): Promise<RH.DenunciaDaLista[]> {
  const conds = [sql`1 = 1`];
  if (f.situacao !== '') conds.push(sql`c.status = ${f.situacao}`);
  if (f.categoria !== '') conds.push(sql`c.category = ${f.categoria}`);
  const ls = linhas<{
    id: number;
    protocol: string;
    category: string;
    subject: string;
    status: RH.SituacaoDenuncia;
    handled_by_name: string | null;
    aberta: string;
    messages: number;
    awaiting_reply: number;
    com_anexo: number;
  }>(
    await db.execute(sql`
      SELECT c.id, c.protocol, c.category, c.subject, c.status, u.name AS handled_by_name,
             DATE_FORMAT(c.created_at, '%Y-%m-%d') AS aberta,
             (c.attachment_path IS NOT NULL AND c.attachment_path <> '') AS com_anexo,
             (SELECT COUNT(*) FROM rh_complaint_messages m WHERE m.complaint_id = c.id) AS messages,
             (SELECT COUNT(*) FROM rh_complaint_messages m WHERE m.complaint_id = c.id AND m.author = 'denunciante'
                 AND m.id > COALESCE((SELECT MAX(m2.id) FROM rh_complaint_messages m2
                                       WHERE m2.complaint_id = c.id AND m2.author = 'comissao'), 0)
                 AND m.created_at >= DATE_FORMAT(COALESCE(c.responded_at, c.created_at), '%Y-%m-%d %H:00:00')) AS awaiting_reply
        FROM rh_complaints c
        LEFT JOIN users u ON u.id = c.handled_by
       WHERE ${sql.join(conds, sql` AND `)}
       ORDER BY FIELD(c.status,'nova','em_apuracao','concluida','arquivada'), c.created_at DESC
       LIMIT ${L.denunciasNaLista}`),
  );
  return ls.map((c) => ({
    id: Number(c.id),
    protocolo: c.protocol,
    categoria: c.category,
    assunto: c.subject,
    situacao: c.status,
    responsavel: c.handled_by_name ?? null,
    abertaEm: c.aberta,
    mensagens: Number(c.messages),
    aguardando: Number(c.awaiting_reply) > 0,
    comAnexo: Number(c.com_anexo) === 1,
  }));
}

/** Complaint::openCount (o dashboard da parte d): SÓ a contagem das denúncias em aberto. */
export async function contarDenunciasEmAberto(db: Db): Promise<number> {
  const [l] = linhas<{ n: number }>(
    await db.execute(sql`SELECT COUNT(*) AS n FROM rh_complaints WHERE status IN ('nova','em_apuracao')`),
  );
  return Number(l?.n ?? 0);
}

/**
 * O texto livre da apuração como o PHP grava (`$x ?: null`): vazio e "0"
 * viram NULL — "0" é falso em PHP (revisão 2, fid2-03).
 */
export function textoOuNulo(v: string): string | null {
  return v === '' || v === '0' ? null : v;
}

/**
 * Salvar a apuração (RHC19): situação fora da lista mantém a atual; notas
 * e conclusão com o `?: null` do PHP (fid2-03); closed_at = a hora cheia ao
 * encerrar (seg1-03; updated_at também).
 *
 * responded_at (revisão 2, fid2-02; XR241, PDR230): o PHP escreve
 * `response = ?` ANTES do `responded_at = CASE WHEN ? <> COALESCE(response,
 * '')`; o MariaDB avalia o SET da esquerda para a direita, o CASE compara
 * com a conclusão já trocada e só grava a hora quando a conclusão postada é
 * "0" (que vira NULL). O app corrige: responded_at = a hora cheia quando a
 * conclusão GRAVADA muda (o CASE vem antes de `response`, e compara o valor
 * que vai ser gravado) — a conclusão é a resposta que o denunciante lê, e o
 * selo "aguardando" da lista (RHC17) conta a partir dela.
 * Devolve as situações antiga e nova (para a auditoria) ou null se a
 * denúncia não existe.
 */
export async function salvarApuracao(
  db: Db,
  id: number,
  a: RH.ApuracaoDenuncia,
  usuarioId: number,
): Promise<{ antes: RH.SituacaoDenuncia; depois: RH.SituacaoDenuncia } | null> {
  const [c] = linhas<{ status: RH.SituacaoDenuncia }>(
    await db.execute(sql`SELECT status FROM rh_complaints WHERE id = ${id} LIMIT 1`),
  );
  if (!c) return null;
  const situacao = a.situacao ?? c.status;
  const fechou = encerrada(situacao);
  const notas = textoOuNulo(a.notasInternas);
  const conclusao = textoOuNulo(a.conclusao);
  await db.execute(sql`
    UPDATE rh_complaints
       SET responded_at = CASE WHEN BINARY ${conclusao ?? ''} <> BINARY COALESCE(response, '') THEN ${HORA_CHEIA_DO_BANCO}
                               ELSE responded_at END,
           status = ${situacao}, internal_notes = ${notas}, response = ${conclusao},
           handled_by = ${usuarioId},
           closed_at = ${fechou ? HORA_CHEIA_DO_BANCO : sql`NULL`},
           updated_at = ${HORA_CHEIA_DO_BANCO}
     WHERE id = ${id}`);
  return { antes: c.status, depois: situacao };
}

/**
 * Mensagem da comissão (RHC20): grava (hora cheia, XR206) e a denúncia
 * `nova` passa a `em_apuracao`, ganhando o responsável se não tinha.
 */
export async function mensagemDaComissao(
  db: Db,
  id: number,
  corpo: string,
  usuarioId: number,
): Promise<void> {
  await gravarMensagem(db, id, 'comissao', corpo, usuarioId);
  await db.execute(sql`
    UPDATE rh_complaints SET status = 'em_apuracao', handled_by = COALESCE(handled_by, ${usuarioId}),
                             updated_at = ${HORA_CHEIA_DO_BANCO}
     WHERE id = ${id} AND status = 'nova'`);
}

// ---------------------------------------------------------------------------
// Quem lê o canal (DR204, XR209)
// ---------------------------------------------------------------------------

/**
 * A chave do canal vale para a conta? Com RH_CANAL_ADMIN_GLOBAL=le
 * (paridade), as permissões efetivas do núcleo (o curinga do administrador
 * incluso); com `nao`, o administrador global só lê com a chave DADA (pela
 * ficha ou por um grupo, sem negação individual).
 */
export async function podeVerCanal(
  db: Db,
  permissoes: Permissoes,
  config: Pick<Config, 'RH_CANAL_ADMIN_GLOBAL'>,
  usuarioId: number,
  chave: 'complaints.view' | 'complaints.respond' | 'complaints.create',
): Promise<boolean> {
  if (!(await permissoes.pode(usuarioId, 'rh', chave))) return false;
  if (config.RH_CANAL_ADMIN_GLOBAL === 'le') return true;
  const [u] = linhas<{ is_admin: number }>(
    await db.execute(sql`SELECT is_admin FROM users WHERE id = ${usuarioId} LIMIT 1`),
  );
  if (Number(u?.is_admin ?? 0) !== 1) return true;
  return chaveDada(db, usuarioId, chave);
}

/** A chave foi concedida à conta (ficha ou grupo) e não negada na ficha? */
async function chaveDada(db: Db, usuarioId: number, chave: string): Promise<boolean> {
  const [l] = linhas<{ dada: number; negada: number }>(
    await db.execute(sql`
      SELECT
        (EXISTS (SELECT 1 FROM permission_grants g WHERE g.subject_type = 'user' AND g.subject_id = ${usuarioId}
                   AND g.module_slug = 'rh' AND g.perm_key = ${chave} AND g.allowed = 1)
         OR EXISTS (SELECT 1 FROM permission_grants g JOIN user_group_members m ON m.group_id = g.subject_id
                   WHERE g.subject_type = 'group' AND m.user_id = ${usuarioId}
                     AND g.module_slug = 'rh' AND g.perm_key = ${chave} AND g.allowed = 1)) AS dada,
        EXISTS (SELECT 1 FROM permission_grants g WHERE g.subject_type = 'user' AND g.subject_id = ${usuarioId}
                   AND g.module_slug = 'rh' AND g.perm_key = ${chave} AND g.allowed = 0) AS negada`),
  );
  return Number(l?.dada ?? 0) === 1 && Number(l?.negada ?? 0) !== 1;
}

/** Os destinatários dos avisos do canal: complaints.view (Perms::usersWith), com a regra da DR204. */
export async function comissao(db: Db, config: Pick<Config, 'RH_CANAL_ADMIN_GLOBAL'>): Promise<number[]> {
  const permissoes = new Permissoes(db);
  const ids = await permissoes.usuariosCom('rh', 'complaints.view');
  if (config.RH_CANAL_ADMIN_GLOBAL === 'le') return ids;
  const saida: number[] = [];
  for (const id of ids) if (await podeVerCanal(db, permissoes, config, id, 'complaints.view')) saida.push(id);
  return saida;
}

// ---------------------------------------------------------------------------
// Anexo: espera até a hora cheia seguinte (seg1-04)
// ---------------------------------------------------------------------------

/**
 * A pasta de espera do anexo, dentro de `complaints/`: o arquivo nasce aqui
 * (o ctime e o birthtime dele têm o instante do envio, que não se apaga do
 * userland) e só é RECRIADO na pasta definitiva pela tarefa da hora cheia
 * seguinte. A espera fica fora do backup (deploy/vps/backup.sh).
 */
export const PASTA_ESPERA_DO_CANAL = '.espera';

/** Início da hora cheia de um instante, em segundos (o @touch do PHP: floor(time()/3600)*3600). */
export const inicioDaHora = (ms = Date.now()) => Math.floor(ms / 1000 / 3600) * 3600;

/**
 * Leva para `complaints/` os anexos da espera cujas horas já acabaram: cópia
 * para um arquivo NOVO (ctime e birthtime da rodada da tarefa, não do envio),
 * com o mtime da hora cheia do envio, e só então apaga o da espera. Os da
 * hora corrente ficam para a rodada seguinte (movê-los agora entregaria que o
 * envio foi entre a hora cheia e a rodada). Devolve quantos foram e quantos
 * ficaram por falta de acesso à pasta.
 */
export async function moverAnexosDaEspera(
  pastaDenuncias: string,
  simular: boolean,
  agora = Date.now(),
): Promise<{ movidos: number; semAcesso: number }> {
  const espera = join(pastaDenuncias, PASTA_ESPERA_DO_CANAL);
  let nomes: string[];
  try {
    nomes = await readdir(espera);
  } catch (e) {
    const codigo = (e as NodeJS.ErrnoException).code;
    if (codigo === 'ENOENT') return { movidos: 0, semAcesso: 0 };
    if (codigo === 'EACCES' || codigo === 'EPERM') return { movidos: 0, semAcesso: 1 };
    throw e;
  }
  const horaAtual = inicioDaHora(agora);
  let movidos = 0;
  let semAcesso = 0;
  for (const nome of nomes) {
    // Só os nomes do canal: <40 hex>[.<ext>]; o temporário do envio (.envio-*.part) fica.
    if (!/^[0-9a-f]{40}(\.[a-z0-9]{1,10})?$/.test(nome)) continue;
    const origem = join(espera, nome);
    let hora: number;
    try {
      hora = Math.floor((await stat(origem)).mtimeMs / 1000 / 3600) * 3600;
    } catch {
      continue;
    }
    if (hora >= horaAtual) continue;
    if (simular) {
      movidos++;
      continue;
    }
    const destino = join(pastaDenuncias, nome);
    try {
      await copyFile(origem, destino, fsConstants.COPYFILE_EXCL);
    } catch (e) {
      const codigo = (e as NodeJS.ErrnoException).code;
      if (codigo === 'EACCES' || codigo === 'EPERM' || codigo === 'EROFS') {
        semAcesso++;
        continue;
      }
      if (codigo !== 'EEXIST') throw e;
      // Já copiado numa rodada interrompida: só falta apagar o da espera.
    }
    await utimes(destino, hora, hora);
    await unlink(origem);
    movidos++;
  }
  if (movidos > 0 && !simular) await utimes(pastaDenuncias, horaAtual, horaAtual).catch(() => undefined);
  return { movidos, semAcesso };
}

// ---------------------------------------------------------------------------
// Passo `canal` da rh-rotina (DR219, XR203; revisão 1: carga1-03/04/07, fid1-05)
// ---------------------------------------------------------------------------

/** "AAAA-MM-DD HH:00:00" + n horas (texto do banco, sem fuso). */
function somarHoras(hora: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):/.exec(hora);
  if (!m) return hora;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) + n));
  const p = (v: number) => String(v).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:00:00`;
}

/** Sem marcador (primeira rodada do executor do Node): as últimas 72 horas encerradas. */
const HORAS_SEM_MARCADOR = 72;
/** Teto da volta atrás com marcador (uma parada de até 31 dias não perde aviso nenhum). */
const HORAS_NO_MAXIMO = 31 * 24;

const FORMATO_HORA = /^\d{4}-\d{2}-\d{2} \d{2}:00:00$/;

export interface OpcoesPassoCanal {
  db: Db;
  config: Pick<Config, 'RH_CANAL_ADMIN_GLOBAL' | 'DB_CONFIGURACOES_PELA_VISAO'>;
  simular: boolean;
  /** A pasta `complaints/` da raiz privada do RH (null/ausente: os anexos esperam). */
  pastaDenuncias?: string | null;
  /** Relógio do processo (os testes avançam a hora para os anexos). */
  agora?: number;
}

/**
 * As notificações da comissão das horas cheias encerradas DESDE A ÚLTIMA
 * TRATADA (carga1-03): o marcador `tarefas.rh-rotina.canal_ate_hora` em
 * settings (só a hora); sem ele, as últimas 72 horas; com ele, no máximo 31
 * dias para trás. Duas consultas pela faixa inteira (as denúncias e as
 * respostas do denunciante), agrupadas por hora cheia; para cada hora,
 * "Nova denúncia <protocolo>" (warning) por denúncia aberta nela e "Nova
 * mensagem na denúncia <protocolo>" (info) por denúncia com resposta nela —
 * um aviso por denúncia por hora, mesmo com várias respostas (XR231) —,
 * gravadas por `notificarCanalDaHora` com created_at = a hora. Antes de
 * gravar, confere se o aviso já existe para as contas da comissão (pelo
 * índice de user_id: carga1-04). O marcador avança depois de gravar; os
 * anexos das horas encerradas vão para a pasta definitiva (seg1-04). Só
 * contagens saem daqui: canalRespostas conta MENSAGENS (fid1-05).
 */
export async function passoCanal(o: OpcoesPassoCanal): Promise<RH.RelatorioCanalRh> {
  const rel: RH.RelatorioCanalRh = {
    canalDenuncias: 0,
    canalRespostas: 0,
    canalNotificacoes: 0,
    canalAnexos: 0,
  };
  const [{ agora }] = linhas<{ agora: string }>(
    await o.db.execute(sql`SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00') AS agora`),
  ) as [{ agora: string }];
  const ultimaEncerrada = somarHoras(agora, -1);
  const marcador = await lerConfiguracao(o.db, CHAVE_ULTIMA_HORA_DO_CANAL);
  const limiteAtras = somarHoras(ultimaEncerrada, -(HORAS_NO_MAXIMO - 1));
  let inicio =
    marcador && FORMATO_HORA.test(marcador)
      ? somarHoras(marcador, 1)
      : somarHoras(ultimaEncerrada, -(HORAS_SEM_MARCADOR - 1));
  if (inicio < limiteAtras) inicio = limiteAtras;

  if (inicio <= ultimaEncerrada) {
    const novas = linhas<{ id: number; protocol: string; category: string; hora: string }>(
      await o.db.execute(sql`
        SELECT id, protocol, category, DATE_FORMAT(created_at, '%Y-%m-%d %H:00:00') AS hora
          FROM rh_complaints WHERE created_at BETWEEN ${inicio} AND ${ultimaEncerrada} ORDER BY id`),
    );
    const respostas = linhas<{ id: number; protocol: string; hora: string; n: number }>(
      await o.db.execute(sql`
        SELECT c.id, c.protocol, DATE_FORMAT(m.created_at, '%Y-%m-%d %H:00:00') AS hora, COUNT(*) AS n
          FROM rh_complaint_messages m JOIN rh_complaints c ON c.id = m.complaint_id
         WHERE m.author = 'denunciante' AND m.created_at BETWEEN ${inicio} AND ${ultimaEncerrada}
         GROUP BY c.id, c.protocol, hora ORDER BY hora, c.id`),
    );
    rel.canalDenuncias = novas.length;
    rel.canalRespostas = respostas.reduce((t, r) => t + Number(r.n), 0);
    const porHora = new Map<string, { titulo: string; mensagem: string; link: string; tipo: string }[]>();
    const avisar = (hora: string, a: { titulo: string; mensagem: string; link: string; tipo: string }) => {
      const lista = porHora.get(hora) ?? [];
      lista.push(a);
      porHora.set(hora, lista);
    };
    for (const n of novas) {
      const rotulo =
        RH.ROTULOS_CATEGORIA_DENUNCIA[n.category as RH.CategoriaDenuncia] ??
        RH.ROTULOS_CATEGORIA_DENUNCIA.outro;
      avisar(n.hora, {
        titulo: `Nova denúncia ${n.protocol}`,
        mensagem: `Categoria: ${rotulo}. Abra para apurar.`,
        link: `index.php?m=rh&page=complaints&action=show&id=${Number(n.id)}`,
        tipo: 'warning',
      });
    }
    for (const r of respostas) {
      avisar(r.hora, {
        titulo: `Nova mensagem na denúncia ${r.protocol}`,
        mensagem: 'O denunciante respondeu.',
        link: `index.php?m=rh&page=complaints&action=show&id=${Number(r.id)}`,
        tipo: 'info',
      });
    }
    if (porHora.size > 0) {
      const destinatarios = await comissao(o.db, o.config);
      for (const hora of [...porHora.keys()].sort()) {
        const avisos = porHora.get(hora)!;
        const pendentes = [];
        // XRI201 (§17.7): o aviso já gravado vale até a hora cheia SEGUINTE
        // inclusive (o pedido do PHP que atravessa a hora). carga1-04: pelas
        // contas da comissão, que o índice idx_notif_user(user_id, …) alcança.
        const ateAHoraSeguinte = somarHoras(hora, 1);
        for (const a of avisos) {
          if (destinatarios.length === 0) break;
          const [ja] = linhas<{ n: number }>(
            await o.db.execute(sql`
              SELECT COUNT(*) AS n FROM notifications
               WHERE user_id IN (${sql.join(
                 destinatarios.map((d) => sql`${d}`),
                 sql`, `,
               )})
                 AND module = 'rh' AND title = ${a.titulo} AND link = ${a.link}
                 AND created_at BETWEEN ${hora} AND ${ateAHoraSeguinte}`),
          );
          if (Number(ja?.n ?? 0) === 0) pendentes.push(a);
        }
        if (pendentes.length === 0 || destinatarios.length === 0) continue;
        if (o.simular) {
          rel.canalNotificacoes += pendentes.length * destinatarios.length;
          continue;
        }
        rel.canalNotificacoes += await notificarCanalDaHora(o.db, {
          hora,
          notificacoes: pendentes.map((a) => ({ ...a, destinatarios })),
        });
      }
    }
    if (!o.simular) {
      await gravarConfiguracao(
        o.db,
        CHAVE_ULTIMA_HORA_DO_CANAL,
        ultimaEncerrada,
        tabelaDeConfiguracoes(o.config),
      );
    }
  }

  if (o.pastaDenuncias) {
    const r = await moverAnexosDaEspera(o.pastaDenuncias, o.simular, o.agora);
    rel.canalAnexos = r.movidos;
    if (r.semAcesso > 0) rel.canalAnexosSemAcesso = r.semAcesso;
  }
  return rel;
}

/** Linhas afetadas (reexportado para as rotas do canal). */
export { afetadas };
