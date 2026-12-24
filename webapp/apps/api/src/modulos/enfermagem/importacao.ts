/**
 * Importação de cirurgias por CSV — porte de modules/enfermagem/pages/
 * importar.php (docs/porte-enfermagem.md, EF64–EF73), com as correções só do
 * app:
 *
 *  - XE9 (PDE1, PDE2, PDE3): cabeçalho normalizado com Unicode ("MÉDICO" vale
 *    `medico`, "COLOCOU PRÓTESE" vale `colocouprotese`); o apelido
 *    "COLOCOU PROTESE (SIM OU NAO)" vale; campo entre aspas com quebra de
 *    linha não parte o registro (RFC 4180), e o número da linha nas mensagens
 *    continua sendo o da linha onde o registro começa. Um campo entre aspas
 *    que não fecha até o fim do arquivo vale só até o fim da linha, como no
 *    PHP (senão uma aspa solta engoliria o resto da planilha).
 *  - XE8 (PDE4): tudo ou nada, até TETO_LINHAS_IMPORTACAO linhas, uma
 *    importação por vez — a trava e a transação ficam na rota.
 *
 * O resto segue o PHP: não UTF-8 → Windows-1252; tira o BOM; separador `;`
 * se houver mais `;` que `,` no cabeçalho; cada campo lido como o
 * str_getcsv(…, '"', '') (espaço antes da aspa pulado, texto depois da aspa
 * de fechamento grudado no campo); datas aaaa-mm-dd ou d/m/aa(aa); repetidas
 * (data + paciente + procedimento, pela collation do banco) puladas sem
 * mensagem. As mensagens de linha pulada levam só o número da linha e a data
 * digitada — nunca nome ou outro dado da planilha — e vão só na resposta,
 * nunca no log (XE16).
 */
import { setImmediate as cederVez } from 'node:timers/promises';
import { and, eq, sql } from 'drizzle-orm';
import { enfCirurgias, enfMedicos, type Db } from '@unificar/db';
import { Enfermagem, trimPhp } from '@unificar/shared';
import { checkdate, cortar, dataValida, prazoDias, soDigitosDoCelular } from './regras';

const E = Enfermagem;
const M = E.MENSAGENS_ENFERMAGEM;

// ---------------------------------------------------------------------------
// Texto do arquivo (EF66)
// ---------------------------------------------------------------------------

/** O BOM do UTF-8 em bytes (EF BB BF). */
const BOM_UTF8 = [0xef, 0xbb, 0xbf] as const;

/**
 * O texto do arquivo como o PHP o lê: UTF-8 válido fica como está; senão,
 * Windows-1252 (mb_convert_encoding). O BOM do começo sai ANTES de decidir a
 * codificação (fid1-02): no PHP ele vira "ï»¿" grudado no primeiro cabeçalho
 * quando o resto não é UTF-8, e o $norm descarta esses bytes; tirá-lo antes
 * dá o mesmo cabeçalho e não muda nenhuma linha de dados.
 */
export function textoDoArquivo(bytes: Uint8Array): string {
  const semBom = BOM_UTF8.every((b, i) => bytes[i] === b) ? bytes.subarray(3) : bytes;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(semBom);
  } catch {
    return new TextDecoder('windows-1252', { ignoreBOM: true }).decode(semBom);
  }
}

/** isspace() do C: espaço, \t, \n, \v, \f, \r. */
function espacoC(c: string | undefined): boolean {
  return c === ' ' || c === '\t' || c === '\n' || c === '\v' || c === '\f' || c === '\r';
}

/**
 * Onde começa o conteúdo do próximo campo a partir de `i`, como o
 * str_getcsv: espaços antes de uma aspa são pulados; sem aspa, o campo
 * começa em `i` (os espaços ficam no campo). `aspas` diz se ele é entre aspas.
 */
function inicioDoCampo(s: string, i: number, delimitador: string): { i: number; aspas: boolean } {
  let j = i;
  while (j < s.length && s[j] !== delimitador && espacoC(s[j])) j++;
  return j < s.length && s[j] === '"' ? { i: j + 1, aspas: true } : { i, aspas: false };
}

/** Fatia de trabalho seguido no laço de eventos antes de ceder a vez (carga2-02). */
const FATIA_MS = 4;

/** Quantos caracteres de trabalho entre duas olhadas no relógio. */
const TRABALHO_ENTRE_OLHADAS = 8 * 1024;

/**
 * Soma o trabalho feito (em caracteres percorridos) e diz, a cada ~8 Ki
 * caracteres, se a fatia de tempo passou — quem chama cede a vez com
 * `await relogio.ceder()` (carga2-02). Um relógio por leitura, passado a
 * todas as voltas longas (linhas, campos, corridas de aspas), para nenhuma
 * delas prender o laço de eventos.
 */
export class Relogio {
  private desde = performance.now();
  private trabalho = 0;
  passou(caracteres = 1): boolean {
    this.trabalho += caracteres;
    if (this.trabalho < TRABALHO_ENTRE_OLHADAS) return false;
    this.trabalho = 0;
    return performance.now() - this.desde >= FATIA_MS;
  }
  async ceder(): Promise<void> {
    await cederVez();
    this.desde = performance.now();
  }
}

/** Aspas seguidas comparadas de uma vez ao medir uma corrida longa. */
const BLOCO_DE_ASPAS = '"'.repeat(1024);

/** Pedaço do campo entre aspas desfeito por vez (split/join nativo) quando ele tem pares. */
const PEDACO_DO_CAMPO = 256 * 1024;

/**
 * Fim de um campo entre aspas na linha `s`, a partir de `i` (já depois da
 * aspa de abertura, ou no começo da linha quando o campo veio da linha de
 * cima): o texto lido (aspas dobradas viram uma) e onde a leitura parou —
 * `fechou` falso = a linha acabou com a aspa aberta. Depois da aspa de
 * fechamento, o texto até o delimitador fica grudado no campo (o
 * str_getcsv(…, '"', '') do PHP).
 *
 * Por corridas de aspas (revisão 2, carga2-02): uma corrida par é feita só
 * de pares; uma ímpar termina na aspa que fecha o campo. O texto sai em
 * pedaços de 256 KiB cortados entre corridas (split/join nativo em cada um),
 * cedendo a vez entre eles — antes, `texto += '"'` a cada par prendia o laço
 * ~1 s num arquivo de 5 MiB de aspas. Sem `montar`, só percorre.
 */
async function campoEntreAspas(
  s: string,
  i: number,
  delimitador: string,
  relogio: Relogio,
  montar = true,
): Promise<{ texto: string; fim: number; fechou: boolean }> {
  let j = i;
  let fecha = s.length;
  let fechou = false;
  let temPares = false;
  // Onde o texto pode ser cortado sem partir um par: o fim de uma corrida par.
  const cortes: number[] = [];
  let ultimoCorte = i;
  for (;;) {
    const q = s.indexOf('"', j);
    if (q < 0) {
      if (relogio.passou(s.length - j)) await relogio.ceder();
      break;
    }
    let r = q + 1;
    // Uma corrida longa (o arquivo inteiro de aspas) anda em blocos de aspas
    // comparados de uma vez (startsWith nativo) e também cede a vez.
    while (s.startsWith(BLOCO_DE_ASPAS, r)) {
      r += BLOCO_DE_ASPAS.length;
      if (relogio.passou(BLOCO_DE_ASPAS.length)) await relogio.ceder();
    }
    while (s.charCodeAt(r) === 34) r++;
    if (relogio.passou(r - j)) await relogio.ceder();
    if (r - q >= 2) temPares = true;
    const impar = (r - q) % 2 === 1;
    // Cortes seguros até o fim desta corrida: no texto sem aspas antes dela ou
    // num ponto par dentro dela (entre dois pares).
    const limite = impar ? r - 1 : r;
    while (montar && limite - ultimoCorte >= PEDACO_DO_CAMPO) {
      let p = ultimoCorte + PEDACO_DO_CAMPO;
      if (p > q && (p - q) % 2 === 1) p++;
      if (p > limite) break;
      cortes.push(p);
      ultimoCorte = p;
    }
    if (impar) {
      fecha = r - 1;
      fechou = true;
      break;
    }
    j = r;
  }
  let fim = s.length;
  if (fechou) {
    const k = s.indexOf(delimitador, fecha + 1);
    if (k >= 0) fim = k;
  }
  if (!montar) return { texto: '', fim, fechou };
  let texto = '';
  if (!temPares) {
    texto = s.slice(i, fecha);
  } else {
    let de = i;
    for (const ate of [...cortes, fecha]) {
      texto += s.slice(de, ate).split('""').join('"');
      if (relogio.passou(ate - de)) await relogio.ceder();
      de = ate;
    }
  }
  return { texto: fechou ? texto + s.slice(fecha + 1, fim) : texto, fim, fechou };
}

/**
 * Trabalho contado por campo, além dos caracteres que ele ocupa: o custo fixo
 * de uma volta (início do campo, procura do delimitador, recorte). Sem ele,
 * uma linha só de vírgulas contava ~2 caracteres por campo e o relógio era
 * olhado a cada ~4 000 campos (correção das correções, carga2-02).
 */
const TRABALHO_POR_CAMPO = 16;

/**
 * Sem mais campos a guardar, a partir de `i` (começo de um campo fora de
 * aspas; `i` é 0 ou vem logo depois de um delimitador): onde começa o
 * conteúdo do próximo campo entre aspas da linha (logo depois da aspa que o
 * abre), ou -1 se nenhum campo adiante abre aspas. Os campos de antes não
 * têm aspas, então acabam no próximo delimitador e são pulados de uma vez.
 *
 * Correção das correções (carga2-02): antes, cada campo além dos guardados
 * olhava adiante com `indexOf('"')` desde a sua posição; numa linha de
 * vírgulas com uma aspa no fim, cada olhada percorria a linha inteira —
 * O(campos × comprimento), ~9 minutos num arquivo de 5 MiB. Aqui cada
 * caractere é percorrido no máximo duas vezes, e o relógio conta tudo o que
 * as procuras percorrem.
 */
async function proximoCampoEntreAspas(
  s: string,
  i: number,
  delimitador: string,
  relogio: Relogio,
): Promise<number> {
  for (;;) {
    const q = s.indexOf('"', i);
    if (relogio.passou((q < 0 ? s.length : q) - i + 1)) await relogio.ceder();
    if (q < 0) return -1;
    // A aspa abre um campo só se, no campo onde ela está, vier depois apenas
    // de espaços (o str_getcsv pula os espaços antes da aspa). Volta só pelos
    // espaços, sem passar de `i`: entre `i` e `q` não há outra aspa.
    let j = q - 1;
    while (j >= i && espacoC(s[j])) {
      j--;
      if (((q - j) & 0xffff) === 0 && relogio.passou(0x10000)) await relogio.ceder();
    }
    if (relogio.passou((q - j) & 0xffff)) await relogio.ceder();
    if (j < i || s[j] === delimitador) return q + 1;
    // A aspa está no meio de um campo sem aspas (é texto): o campo vai até o
    // próximo delimitador.
    const k = s.indexOf(delimitador, q + 1);
    if (relogio.passou((k < 0 ? s.length : k) - q)) await relogio.ceder();
    if (k < 0) return -1;
    i = k + 1;
  }
}

/**
 * Os campos da linha `s` (a partir de `i`, `aspas` = começa dentro de um
 * campo que veio da linha de cima), como o str_getcsv do PHP. Guarda só os
 * primeiros `maxCampos` (os de depois não são montados: nenhuma coluna da
 * planilha está além deles) e diz se a linha terminou com um campo entre
 * aspas aberto. Uma passada pela linha, cedendo a vez a cada fatia; depois do
 * último campo guardado, só os campos entre aspas são visitados
 * (proximoCampoEntreAspas) — sem aspas no resto da linha, nada mais pode
 * abrir um campo.
 */
async function camposDaLinha(
  s: string,
  i: number,
  aspas: boolean,
  delimitador: string,
  maxCampos: number,
  relogio: Relogio,
): Promise<{ campos: string[]; aberto: boolean }> {
  const campos: string[] = [];
  let emAspas = aspas;
  let visto = i;
  for (;;) {
    if (relogio.passou(i - visto + TRABALHO_POR_CAMPO)) await relogio.ceder();
    visto = i;
    const guardar = campos.length < maxCampos;
    if (!emAspas && !guardar) {
      const abre = await proximoCampoEntreAspas(s, i, delimitador, relogio);
      if (abre < 0) return { campos, aberto: false };
      i = visto = abre;
    } else if (!emAspas) {
      const c = inicioDoCampo(s, i, delimitador);
      if (!c.aspas) {
        let k = s.indexOf(delimitador, i);
        if (k < 0) k = s.length;
        campos.push(s.slice(i, k));
        if (k >= s.length) return { campos, aberto: false };
        i = k + 1;
        continue;
      }
      i = c.i;
    }
    const f = await campoEntreAspas(s, i, delimitador, relogio, guardar);
    if (guardar) campos.push(f.texto);
    if (!f.fechou) return { campos, aberto: true };
    emAspas = false;
    if (f.fim >= s.length) return { campos, aberto: false };
    i = f.fim + 1;
  }
}

/**
 * A linha `s` termina com um campo entre aspas aberto? `continuando` = a
 * linha começa dentro de um campo que veio da linha de cima. É a mesma
 * leitura de lerRegistro, sem guardar os campos: decide, em tempo linear, se
 * um registro atravessa a quebra de linha.
 */
export async function terminaComAspaAberta(
  s: string,
  delimitador: string,
  continuando: boolean,
  relogio = new Relogio(),
): Promise<boolean> {
  return (await camposDaLinha(s, 0, continuando, delimitador, 0, relogio)).aberto;
}

/**
 * Os campos de um registro a partir da linha `inicio`, como o str_getcsv do
 * PHP (aspas '"', sem escape). Com `multilinha`, um campo entre aspas aberto
 * no fim da linha continua na próxima (com a quebra dentro do campo); se não
 * fechar até o fim do arquivo, devolve null (quem chama lê a linha sozinha).
 * Guarda só os primeiros `maxCampos`; depois deles, só os campos entre aspas
 * são visitados (proximoCampoEntreAspas), porque só eles podem levar o
 * registro à linha de baixo.
 */
export async function lerRegistro(
  linhas: readonly string[] | Linhas,
  inicio: number,
  delimitador: string,
  multilinha: boolean,
  maxCampos = Number.POSITIVE_INFINITY,
  relogio = new Relogio(),
): Promise<{ campos: string[]; proxima: number } | null> {
  const lista = Array.isArray(linhas) ? (linhas as readonly string[]) : null;
  const total = lista ? lista.length : (linhas as Linhas).quantidade;
  const linha = (k: number) => (lista ? (lista[k] ?? '') : (linhas as Linhas).linha(k));
  let li = inicio;
  let s = linha(li);
  let i = 0;
  const campos: string[] = [];
  let visto = 0;
  for (;;) {
    if (relogio.passou(Math.max(i - visto, 0) + TRABALHO_POR_CAMPO)) await relogio.ceder();
    visto = i;
    const guardar = campos.length < maxCampos;
    // Onde começa o conteúdo do campo entre aspas (logo depois da aspa), ou -1
    // para um campo sem aspas.
    let abre: number;
    if (guardar) {
      const c = inicioDoCampo(s, i, delimitador);
      abre = c.aspas ? c.i : -1;
    } else {
      abre = await proximoCampoEntreAspas(s, i, delimitador, relogio);
      if (abre < 0) return { campos, proxima: li + 1 };
      visto = abre;
    }
    if (abre >= 0) {
      let campo = '';
      let f = await campoEntreAspas(s, abre, delimitador, relogio, guardar);
      while (!f.fechou && multilinha) {
        if (li + 1 >= total) return null;
        if (guardar) campo += `${f.texto}\n`;
        li++;
        s = linha(li);
        f = await campoEntreAspas(s, 0, delimitador, relogio, guardar);
      }
      if (guardar) campos.push(campo + f.texto);
      i = f.fim;
    } else {
      let k = s.indexOf(delimitador, i);
      if (k < 0) k = s.length;
      campos.push(s.slice(i, k));
      i = k;
    }
    if (i < s.length && s[i] === delimitador) {
      i++;
      continue;
    }
    return { campos, proxima: li + 1 };
  }
}

/**
 * As linhas do texto sem o split (revisão 2, carga2-02): os limites numa
 * passada (\r\n, \r ou \n, como o preg_split do PHP) e cada linha recortada
 * quando é lida. O split de 5 MiB de quebras criava 5 milhões de textos de
 * uma vez (~250 ms seguidos no laço de eventos).
 */
export class Linhas {
  private constructor(
    private readonly texto: string,
    /** Onde começa cada linha (e, na última posição, o fim do texto + 1). */
    private readonly inicios: Int32Array,
    readonly quantidade: number,
  ) {}

  /** Os limites numa passada (a tabela de inícios dobra quando enche), cedendo a vez a cada fatia. */
  static async de(texto: string, relogio = new Relogio()): Promise<Linhas> {
    let inicios = new Int32Array(1024);
    let n = 1;
    const marcar = (posicao: number) => {
      if (n + 1 >= inicios.length) {
        const maior = new Int32Array(inicios.length * 2);
        maior.set(inicios);
        inicios = maior;
      }
      inicios[n++] = posicao;
    };
    for (let i = 0; i < texto.length; i++) {
      if ((i & 0xfff) === 0 && relogio.passou(0x1000)) await relogio.ceder();
      const c = texto.charCodeAt(i);
      if (c === 10) marcar(i + 1);
      else if (c === 13) {
        if (texto.charCodeAt(i + 1) === 10) i++;
        marcar(i + 1);
      }
    }
    inicios[n] = texto.length + 1;
    return new Linhas(texto, inicios, n);
  }

  linha(k: number): string {
    if (k < 0 || k >= this.quantidade) return '';
    const de = this.inicios[k]!;
    let ate = this.inicios[k + 1]! - 1;
    if (
      k + 1 < this.quantidade &&
      ate > de &&
      this.texto.charCodeAt(ate - 1) === 13 &&
      this.texto.charCodeAt(ate) === 10
    )
      ate--;
    return this.texto.slice(de, ate);
  }
}

/**
 * O BOM lido como Windows-1252 ("ï»¿") no começo do primeiro cabeçalho: vem
 * de um arquivo salvo em UTF-8 depois de aberto como Latin-1. O $norm do PHP
 * descarta esses bytes (o "ï" não está no mapa de acentos); o NFD daqui faria
 * do "ï" um "i" e o cabeçalho não casaria (fid1-02).
 */
const BOM_COMO_1252 = /^\u00EF\u00BB\u00BF/;

/**
 * Cabeçalho normalizado: minúsculas, sem acento, só letras (importar.php:28-33
 * com a correção de XE9 — o strtolower do PHP não baixava letra acentuada e
 * o mapa só tinha minúsculas).
 */
export function normalizarCabecalho(s: string): string {
  return trimPhp(s)
    .replace(BOM_COMO_1252, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z]/g, '');
}

/**
 * dd/mm/aaaa, aaaa-mm-dd ou dd-mm-aaaa → 'AAAA-MM-DD', ou null
 * (importar.php:36-48): o resto da célula depois da data é ignorado; ano de
 * 2 dígitos + 2000.
 */
export function dataDaPlanilha(v: string): string | null {
  const t = trimPhp(v);
  if (t === '') return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (iso)
    return checkdate(Number(iso[2]), Number(iso[3]), Number(iso[1])) ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
  const br = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/.exec(t);
  if (br) {
    const d = Number(br[1]);
    const m = Number(br[2]);
    let y = Number(br[3]);
    if (y < 100) y += 2000;
    const p2 = (n: number) => String(n).padStart(2, '0');
    return checkdate(m, d, y) ? `${String(y).padStart(4, '0')}-${p2(m)}-${p2(d)}` : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Leitura da planilha (EF66-EF69)
// ---------------------------------------------------------------------------

/** Uma linha que passou na validação, pronta para gravar (EF67). */
export interface LinhaDaPlanilha {
  linha: number;
  data: string;
  paciente: string;
  medico: string;
  procedimento: string;
  celular: string;
  email: string;
  protese: boolean;
}

export interface PlanilhaLida {
  /**
   * Registros de dados (sem as linhas em branco): o que conta para o teto.
   * Com `teto`, a leitura para no primeiro registro acima dele (registros =
   * teto + 1) e quem chama recusa o arquivo.
   */
  registros: number;
  validas: LinhaDaPlanilha[];
  /** Puladas na validação (data inválida ou dado obrigatório faltando). */
  puladas: number;
  /** As mensagens de EF69, no máximo 15. */
  erros: string[];
}

type Coluna = keyof typeof E.APELIDOS_COLUNAS_IMPORTACAO;

/** Quantas vezes `c` aparece em `s`, sem criar a lista do split. */
function contar(s: string, c: string): number {
  let n = 0;
  for (let i = s.indexOf(c); i >= 0; i = s.indexOf(c, i + 1)) n++;
  return n;
}

/** Pode virar letra de a a z no normalizarCabecalho (ASCII ou qualquer caractere fora dele). */
const PODE_TER_LETRA = /[A-Za-z\u0080-\uFFFF]/;

/**
 * Lê a planilha inteira (sem gravar nada). `hoje` decide o ano máximo das
 * datas (EF13); `teto` para a leitura no primeiro registro acima dele (PE6).
 *
 * Tempo linear no tamanho do arquivo (seg1-01): o PHP lê linha a linha
 * (preg_split + str_getcsv) e o max_execution_time derruba só aquele pedido;
 * aqui a leitura roda no laço de eventos do único processo do Node. O campo
 * entre aspas que atravessa linhas (XE9) é decidido sem reler o resto do
 * arquivo a cada registro: um campo aberto que entra na linha j continua do
 * mesmo jeito venha de onde vier, então "em que linha ele fecha" é calculado
 * uma vez por linha e guardado.
 *
 * E cede a vez (revisão 2, carga2-02): a cada ~4 ms de trabalho seguido a
 * leitura devolve o laço de eventos aos outros pedidos (`setImmediate`). As
 * linhas são recortadas uma a uma (sem o split), cada linha é percorrida uma
 * vez (os campos e "terminou com aspa aberta?" na mesma passada), só os
 * campos até a última coluna da planilha são montados, e o campo entre aspas
 * sai por corridas, sem `+=` por par. Antes, o pior arquivo de 5 MiB (uma
 * linha só de aspas) prendia o laço ~1 s seguido, e uma pessoa reenviando em
 * laço deixava o /auth/me das outras com p50 de ~0,8 s.
 */
export async function lerPlanilha(
  texto: string,
  hoje: string,
  teto = Number.POSITIVE_INFINITY,
): Promise<PlanilhaLida> {
  const relogio = new Relogio();
  const linhas = await Linhas.de(texto, relogio);
  const cabecalho = linhas.linha(0);
  const delimitador = contar(cabecalho, ';') > contar(cabecalho, ',') ? ';' : ',';

  // Cabeçalho repetido: vale o último (o $idx[$norm($h)] = $i do PHP).
  const indice = new Map<string, number>();
  const normalizados = new Map<string, string>();
  const nomes = (await lerRegistro(linhas, 0, delimitador, false, Number.POSITIVE_INFINITY, relogio))!.campos;
  for (let i = 0; i < nomes.length; i++) {
    const h = nomes[i]!;
    if (relogio.passou(h.length + 1)) await relogio.ceder();
    // Sem nada que vire letra, o nome normalizado é '' e nenhuma coluna o procura.
    if (!PODE_TER_LETRA.test(h)) continue;
    let n = normalizados.get(h);
    if (n === undefined) {
      n = normalizarCabecalho(h);
      normalizados.set(h, n);
    }
    indice.set(n, i);
  }
  // Só os campos até a última coluna da planilha importam (coluna() devolve '' além deles).
  let maxCampos = 0;
  for (const apelidos of Object.values(E.APELIDOS_COLUNAS_IMPORTACAO)) {
    for (const k of apelidos) {
      const i = indice.get(k);
      if (i !== undefined) maxCampos = Math.max(maxCampos, i + 1);
    }
  }
  const coluna = (campos: readonly string[], c: Coluna): string => {
    for (const k of E.APELIDOS_COLUNAS_IMPORTACAO[c]) {
      const i = indice.get(k);
      if (i !== undefined && i < campos.length) return trimPhp(campos[i]!);
    }
    return '';
  };

  const r: PlanilhaLida = { registros: 0, validas: [], puladas: 0, erros: [] };
  const pular = (mensagem: string) => {
    r.puladas++;
    if (r.erros.length < E.MAX_MENSAGENS_IMPORTACAO) r.erros.push(mensagem);
  };
  const anoMax = E.anoMaximo(hoje);

  // Linha em que fecha o campo aberto que entra na linha j (-1: não fecha até
  // o fim do arquivo; NAO_CALCULADO: ainda não visto). Cada linha é
  // percorrida uma vez aqui, e as linhas visitadas guardam a resposta.
  const NAO_CALCULADO = -2;
  const fechaEm = new Int32Array(linhas.quantidade).fill(NAO_CALCULADO);
  const continuacaoFechaEm = async (j: number): Promise<number> => {
    const visitadas: number[] = [];
    let k = j;
    let fim: number;
    for (;;) {
      if (k >= linhas.quantidade) {
        fim = -1;
        break;
      }
      if (fechaEm[k] !== NAO_CALCULADO) {
        fim = fechaEm[k]!;
        break;
      }
      if (relogio.passou(linhas.linha(k).length + 1)) await relogio.ceder();
      visitadas.push(k);
      if (!(await terminaComAspaAberta(linhas.linha(k), delimitador, true, relogio))) {
        fim = k;
        break;
      }
      k++;
    }
    for (const v of visitadas) fechaEm[v] = fim;
    return fim;
  };

  let n = 1;
  while (n < linhas.quantidade) {
    const s = linhas.linha(n);
    if (relogio.passou(s.length + 1)) await relogio.ceder();
    if (trimPhp(s) === '') {
      n++;
      continue;
    }
    const numero = n + 1;
    // Uma passada pela linha: os campos e se ela terminou com aspa aberta.
    // Atravessa a quebra só se o campo aberto fecha antes do fim do arquivo;
    // senão vale até o fim da linha, como no PHP.
    const primeira = await camposDaLinha(s, 0, false, delimitador, maxCampos, relogio);
    let campos = primeira.campos;
    if (primeira.aberto && (await continuacaoFechaEm(n + 1)) >= 0) {
      const registro = (await lerRegistro(linhas, n, delimitador, true, maxCampos, relogio))!;
      campos = registro.campos;
      n = registro.proxima;
    } else {
      n++;
    }
    r.registros++;
    if (r.registros > teto) break;

    const dataBruta = coluna(campos, 'data');
    const lida = dataDaPlanilha(dataBruta);
    const data = lida !== null ? dataValida(lida, hoje) : null;
    const paciente = cortar(coluna(campos, 'paciente'), E.TAMANHOS.paciente);
    const medico = cortar(coluna(campos, 'medico'), E.TAMANHOS.medico);
    const procedimento = cortar(coluna(campos, 'procedimento'), E.TAMANHOS.procedimento);
    const celular = soDigitosDoCelular(coluna(campos, 'celular'));
    const email = cortar(coluna(campos, 'email'), E.TAMANHOS.email);
    const protese = (E.VALORES_PROTESE_SIM as readonly string[]).includes(
      coluna(campos, 'protese').toLowerCase(),
    );

    if (data === null && dataBruta !== '') {
      pular(M.linhaDataInvalida(numero, dataBruta, anoMax));
      continue;
    }
    if (data === null || paciente === '' || medico === '' || procedimento === '') {
      pular(M.linhaIncompleta(numero));
      continue;
    }
    r.validas.push({ linha: numero, data, paciente, medico, procedimento, celular, email, protese });
  }
  return r;
}

// ---------------------------------------------------------------------------
// Gravação (EF70-EF72), dentro da transação da rota
// ---------------------------------------------------------------------------

/**
 * Grava as linhas válidas, na ordem: prótese forçada pelo procedimento da
 * lista com prótese padrão (maiúsculas, ativo ou não, o primeiro na ordem da
 * lista); repetida (mesma data, paciente e procedimento já no banco,
 * inclusive uma linha anterior do mesmo arquivo) pulada sem mensagem;
 * gravada como o cadastro (EF59).
 *
 * O médico de cada linha gravada vira sugestão (EF60) DEPOIS do COMMIT
 * (`sugerirMedicos`, revisão 2, carga2-04): dentro da transação única de XE8,
 * o INSERT IGNORE em enf_medicos prendia a linha do médico novo até o fim da
 * importação, e o cadastro com o mesmo nome esperava (14 s medidos; acima do
 * innodb_lock_wait_timeout de 50 s, 500). Aqui só a lista de nomes, na ordem
 * das linhas, sem repetir.
 */
export async function gravarLinhas(
  tx: Db,
  validas: readonly LinhaDaPlanilha[],
  procedimentosDaLista: readonly { nome: string; protesePadrao: number }[],
  usuarioId: number,
): Promise<{ inseridos: number; repetidas: number; medicos: string[] }> {
  const maiusculas = procedimentosDaLista.map((p) => p.nome.toUpperCase());
  const medicos = new Set<string>();
  let inseridos = 0;
  let repetidas = 0;
  for (const l of validas) {
    const i = maiusculas.indexOf(l.procedimento.toUpperCase());
    const protese = l.protese || (i >= 0 && procedimentosDaLista[i]!.protesePadrao === 1);
    const [existe] = await tx
      .select({ id: enfCirurgias.id })
      .from(enfCirurgias)
      .where(
        and(
          eq(enfCirurgias.dataCirurgia, l.data),
          eq(enfCirurgias.paciente, l.paciente),
          eq(enfCirurgias.procedimento, l.procedimento),
        ),
      )
      .limit(1);
    if (existe) {
      repetidas++;
      continue;
    }
    await tx.insert(enfCirurgias).values({
      dataCirurgia: l.data,
      medico: l.medico,
      paciente: l.paciente,
      celular: l.celular === '' ? null : l.celular,
      email: l.email === '' ? null : l.email,
      procedimento: l.procedimento,
      protese: protese ? 1 : 0,
      prazoDias: prazoDias(protese),
      createdBy: usuarioId,
    });
    // O mesmo nome exato duas vezes é o mesmo INSERT IGNORE sem efeito.
    medicos.add(l.medico);
    inseridos++;
  }
  return { inseridos, repetidas, medicos: [...medicos] };
}

/** Quantos nomes por INSERT IGNORE em sugerirMedicos. */
const MEDICOS_POR_INSERT = 500;

/**
 * Os médicos das linhas gravadas viram sugestões (EF60) — fora da transação da
 * importação, depois do COMMIT (carga2-04). É o INSERT IGNORE do cadastro, em
 * blocos e na ordem das linhas: o tudo ou nada das cirurgias não muda (um
 * médico que já existe, ativo ou não, fica como está), e cada bloco se
 * confirma sozinho, como cada linha no PHP (PDE4).
 */
export async function sugerirMedicos(db: Db, nomes: readonly string[]): Promise<void> {
  for (let i = 0; i < nomes.length; i += MEDICOS_POR_INSERT) {
    const bloco = nomes.slice(i, i + MEDICOS_POR_INSERT);
    await db.execute(
      sql`INSERT IGNORE INTO ${enfMedicos} (nome) VALUES ${sql.join(
        bloco.map((n) => sql`(${n})`),
        sql`, `,
      )}`,
    );
  }
}
