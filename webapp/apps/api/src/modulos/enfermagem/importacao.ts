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

/**
 * O texto do arquivo como o PHP o lê: UTF-8 válido fica como está; senão,
 * Windows-1252 (mb_convert_encoding). O BOM do começo sai depois da
 * conversão (o preg_replace do PHP), e só ele.
 */
export function textoDoArquivo(bytes: Uint8Array): string {
  let texto: string;
  try {
    texto = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    texto = new TextDecoder('windows-1252', { ignoreBOM: true }).decode(bytes);
  }
  return texto.startsWith('\uFEFF') ? texto.slice(1) : texto;
}

/** isspace() do C: espaço, \t, \n, \v, \f, \r. */
function espacoC(c: string | undefined): boolean {
  return c === ' ' || c === '\t' || c === '\n' || c === '\v' || c === '\f' || c === '\r';
}

/**
 * Os campos de um registro a partir da linha `inicio`, como o str_getcsv do
 * PHP (aspas '"', sem escape). Com `multilinha`, um campo entre aspas aberto
 * no fim da linha continua na próxima (com a quebra dentro do campo); se não
 * fechar até o fim do arquivo, devolve null (quem chama lê a linha sozinha).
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
    let j = i;
    while (j < s.length && s[j] !== delimitador && espacoC(s[j])) j++;
    if (j < s.length && s[j] === '"') i = j;
    if (i < s.length && s[i] === '"') {
      i++;
      let campo = '';
      for (;;) {
        if (i >= s.length) {
          if (!multilinha) break;
          if (li + 1 >= linhas.length) return null;
          campo += '\n';
          li++;
          s = linhas[li]!;
          i = 0;
          continue;
        }
        const c = s[i]!;
        if (c === '"') {
          if (s[i + 1] === '"') {
            campo += '"';
            i += 2;
            continue;
          }
          i++;
          let k = s.indexOf(delimitador, i);
          if (k < 0) k = s.length;
          campo += s.slice(i, k);
          i = k;
          break;
        }
        campo += c;
        i++;
      }
      campos.push(campo);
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
 * Cabeçalho normalizado: minúsculas, sem acento, só letras (importar.php:28-33
 * com a correção de XE9 — o strtolower do PHP não baixava letra acentuada e
 * o mapa só tinha minúsculas).
 */
export function normalizarCabecalho(s: string): string {
  return trimPhp(s)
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
  /** Registros de dados (sem as linhas em branco): o que conta para o teto. */
  registros: number;
  validas: LinhaDaPlanilha[];
  /** Puladas na validação (data inválida ou dado obrigatório faltando). */
  puladas: number;
  /** As mensagens de EF69, no máximo 15. */
  erros: string[];
}

type Coluna = keyof typeof E.APELIDOS_COLUNAS_IMPORTACAO;

/** Lê a planilha inteira (sem gravar nada). `hoje` decide o ano máximo das datas (EF13). */
export function lerPlanilha(texto: string, hoje: string): PlanilhaLida {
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

  let n = 1;
  while (n < linhas.length) {
    if (trimPhp(linhas[n]!) === '') {
      n++;
      continue;
    }
    const registro = lerRegistro(linhas, n, delimitador, true) ?? lerRegistro(linhas, n, delimitador, false)!;
    const numero = n + 1;
    n = registro.proxima;
    r.registros++;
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
