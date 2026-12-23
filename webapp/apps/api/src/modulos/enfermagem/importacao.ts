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

/**
 * Fim de um campo entre aspas na linha `s`, a partir de `i` (já depois da
 * aspa de abertura, ou no começo da linha quando o campo veio da linha de
 * cima): o texto lido (aspas dobradas viram uma) e onde a leitura parou —
 * `fechou` falso = a linha acabou com a aspa aberta. Depois da aspa de
 * fechamento, o texto até o delimitador fica grudado no campo (o
 * str_getcsv(…, '"', '') do PHP). Uma passada só, por fatias (seg1-01).
 */
function campoEntreAspas(
  s: string,
  i: number,
  delimitador: string,
): { texto: string; fim: number; fechou: boolean } {
  let texto = '';
  for (;;) {
    const q = s.indexOf('"', i);
    if (q < 0) return { texto: texto + s.slice(i), fim: s.length, fechou: false };
    texto += s.slice(i, q);
    if (s[q + 1] === '"') {
      texto += '"';
      i = q + 2;
      continue;
    }
    let k = s.indexOf(delimitador, q + 1);
    if (k < 0) k = s.length;
    return { texto: texto + s.slice(q + 1, k), fim: k, fechou: true };
  }
}

/**
 * A linha `s` termina com um campo entre aspas aberto? `continuando` = a
 * linha começa dentro de um campo que veio da linha de cima. É a mesma
 * leitura de lerRegistro, sem guardar os campos: decide, em tempo linear, se
 * um registro atravessa a quebra de linha.
 */
export function terminaComAspaAberta(s: string, delimitador: string, continuando: boolean): boolean {
  let i = 0;
  let aspas = continuando;
  for (;;) {
    if (!aspas) {
      const c = inicioDoCampo(s, i, delimitador);
      if (!c.aspas) {
        const k = s.indexOf(delimitador, i);
        if (k < 0) return false;
        i = k + 1;
        continue;
      }
      i = c.i;
    }
    const f = campoEntreAspas(s, i, delimitador);
    if (!f.fechou) return true;
    aspas = false;
    if (f.fim >= s.length) return false;
    i = f.fim + 1;
  }
}

/**
 * Os campos de um registro a partir da linha `inicio`, como o str_getcsv do
 * PHP (aspas '"', sem escape). Com `multilinha`, um campo entre aspas aberto
 * no fim da linha continua na próxima (com a quebra dentro do campo); se não
 * fechar até o fim do arquivo, devolve null (quem chama lê a linha sozinha).
 * Quem chama com `multilinha` sabe, por terminaComAspaAberta, que o
 * registro fecha (lerPlanilha): cada linha é percorrida uma vez.
 */
export function lerRegistro(
  linhas: readonly string[],
  inicio: number,
  delimitador: string,
  multilinha: boolean,
): { campos: string[]; proxima: number } | null {
  let li = inicio;
  let s = linhas[li] ?? '';
  let i = 0;
  const campos: string[] = [];
  for (;;) {
    const c = inicioDoCampo(s, i, delimitador);
    if (c.aspas) {
      let campo = '';
      let f = campoEntreAspas(s, c.i, delimitador);
      while (!f.fechou && multilinha) {
        if (li + 1 >= linhas.length) return null;
        campo += `${f.texto}\n`;
        li++;
        s = linhas[li]!;
        f = campoEntreAspas(s, 0, delimitador);
      }
      campos.push(campo + f.texto);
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
 * uma vez por linha e guardado. Antes, cada linha com aspa aberta relia o
 * arquivo até o fim (O(n²): 14 000 linhas de 6 bytes travavam o processo
 * ~13 s).
 */
export function lerPlanilha(texto: string, hoje: string, teto = Number.POSITIVE_INFINITY): PlanilhaLida {
  const linhas = texto.split(/\r\n|\r|\n/);
  const cabecalho = linhas[0] ?? '';
  const contar = (c: string) => cabecalho.split(c).length - 1;
  const delimitador = contar(';') > contar(',') ? ';' : ',';

  // Cabeçalho repetido: vale o último (o $idx[$norm($h)] = $i do PHP).
  const indice = new Map<string, number>();
  lerRegistro(linhas, 0, delimitador, false)!.campos.forEach((h, i) => indice.set(normalizarCabecalho(h), i));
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
  const fechaEm = new Int32Array(linhas.length).fill(NAO_CALCULADO);
  const continuacaoFechaEm = (j: number): number => {
    const visitadas: number[] = [];
    let k = j;
    let fim: number;
    for (;;) {
      if (k >= linhas.length) {
        fim = -1;
        break;
      }
      if (fechaEm[k] !== NAO_CALCULADO) {
        fim = fechaEm[k]!;
        break;
      }
      visitadas.push(k);
      if (!terminaComAspaAberta(linhas[k]!, delimitador, true)) {
        fim = k;
        break;
      }
      k++;
    }
    for (const v of visitadas) fechaEm[v] = fim;
    return fim;
  };

  let n = 1;
  while (n < linhas.length) {
    if (trimPhp(linhas[n]!) === '') {
      n++;
      continue;
    }
    // Atravessa a quebra só se o campo aberto fecha antes do fim do arquivo;
    // senão vale até o fim da linha, como no PHP.
    const atravessa = terminaComAspaAberta(linhas[n]!, delimitador, false) && continuacaoFechaEm(n + 1) >= 0;
    const registro = lerRegistro(linhas, n, delimitador, atravessa)!;
    const numero = n + 1;
    n = registro.proxima;
    r.registros++;
    if (r.registros > teto) break;
    const campos = registro.campos;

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
 * gravada como o cadastro (EF59) e o médico vira sugestão (EF60).
 */
export async function gravarLinhas(
  tx: Db,
  validas: readonly LinhaDaPlanilha[],
  procedimentosDaLista: readonly { nome: string; protesePadrao: number }[],
  usuarioId: number,
): Promise<{ inseridos: number; repetidas: number }> {
  const maiusculas = procedimentosDaLista.map((p) => p.nome.toUpperCase());
  const medicosJaSugeridos = new Set<string>();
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
    if (!medicosJaSugeridos.has(l.medico)) {
      medicosJaSugeridos.add(l.medico);
      await tx.execute(sql`INSERT IGNORE INTO ${enfMedicos} (nome) VALUES (${l.medico})`);
    }
    inseridos++;
  }
  return { inseridos, repetidas };
}
