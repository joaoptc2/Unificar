/**
 * Gravação da identidade visual (docs/porte-aparencia.md AP39–AP42, AP44,
 * AP57–AP59, AP65; Branding::save/reset/deleteImage e admin_appearance.php):
 * a validação campo a campo do módulo único (Aparencia.normalizarCampo) com o
 * mural e o CSS filtrados pelos portes de @unificar/documentos, `settings` no
 * formato do PHP (vazio grava NULL), `org_name` acompanhando o nome e a
 * auditoria com o de/para.
 *
 * Divergências (§5): tudo lê o PORTAL, nunca a unidade da sessão (XA9,
 * corrige PDA2); a auditoria vai com o módulo `admin` (XA7, pela rota); o
 * de/para dos campos longos é cortado para o JSON caber no TEXT (XA8, corrige
 * PDA4); CSS ou mural que passam do TEXT depois do filtro são recusados com
 * mensagem, sem gravar nada (XA14); o aviso do CSS considera o enviado
 * aparado (PDA6). Cada gravação roda numa transação com a trava
 * `unificar:aparencia:<banco>` (GET_LOCK, com o banco no nome como as travas
 * das tarefas) pega antes do BEGIN e solta depois do COMMIT: duas gravações
 * ao mesmo tempo não misturam valores — o PHP não tinha trava nenhuma.
 */
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import { schema, type Banco } from '@unificar/db';
import { cssMudaria, sanitizarCss, sanitizarHtml } from '@unificar/documentos';
import { Aparencia, Nucleo, trimPhp } from '@unificar/shared';
import type { Config } from '../../config';
import { jsonComoPhp } from '../auditoria';
import { agoraSaoPaulo } from '../datas';
import { tabelaDeConfiguracoes } from '../settings';
import { esquecerMarcaGuardada } from './cacheMarca';
import { NumeroJson, jsonDecodePhp, textoDoDoublePhp, textoDoNumeroPhp } from './jsonPhp';
import { lerMarca, nomeDe, valoresDoPortal, type Conexao, type Tx, type ValoresMarca } from './marca';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;

/** Os filtros do mural (HtmlSanitizer::clean) e do CSS livre (CssSanitizer::clean). */
export const FILTROS: Aparencia.FiltrosDaMarca = { html: sanitizarHtml, css: sanitizarCss };

/**
 * Base do nome da trava das gravações da marca (GET_LOCK do MariaDB); o nome
 * completo leva o banco (Nucleo.SQL_NOME_DA_TRAVA), porque o GET_LOCK vale
 * para o servidor inteiro e a marca é de cada banco.
 */
export const TRAVA_APARENCIA = 'unificar:aparencia';

export class GravacaoRecusada extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

/** Espera máxima por uma gravação da marca (a fila do processo mais a trava do banco). */
export const ESPERA_TRAVA_MS = 15_000;

/** A fila das gravações da marca neste processo (o app é um processo só). */
let filaDaMarca: Promise<void> = Promise.resolve();

const ocupada = () =>
  new GravacaoRecusada(503, 'Outra gravação da aparência está em andamento. Tente de novo.');

/** Resolve com true quando `p` termina, ou com false quando passa de `ms`. */
function esperarAte(p: Promise<void>, ms: number): Promise<boolean> {
  return new Promise((resolver) => {
    const relogio = setTimeout(() => resolver(false), Math.max(0, ms));
    relogio.unref();
    void p.then(() => {
      clearTimeout(relogio);
      resolver(true);
    });
  });
}

/**
 * Uma transação com a trava da marca: as gravações (salvar, restaurar,
 * importar, aplicar tema, unidade, imagens) ficam em fila. A trava é pega
 * numa conexão própria ANTES do BEGIN e solta DEPOIS do COMMIT, na mesma
 * conexão: soltá-la dentro da transação (antes do COMMIT) deixava a próxima
 * gravação ler o banco sem a anterior — oito aplicações ao mesmo tempo
 * deixavam 6 retornos, e não 5. Se não der para soltar a trava, a conexão é
 * fechada (o que também a solta) em vez de voltar ao pool travada.
 *
 * A espera é numa fila EM MEMÓRIA, antes de pedir a conexão (revisão 1,
 * carga1-04): esperar o GET_LOCK com a conexão na mão fazia dez gravações
 * juntas ocuparem as dez conexões do pool, e o /me de todo mundo esperava na
 * fila do pool. Agora só a gravação da vez segura uma conexão; o GET_LOCK
 * continua como garantia entre processos (o comando das tarefas, um teste).
 * A espera inteira (fila e trava) tem o prazo de ESPERA_TRAVA_MS; passou, 503.
 */
export async function comTravaDaMarca<T>(
  banco: Pick<Banco, 'pool'>,
  fazer: (tx: Tx) => Promise<T>,
): Promise<T> {
  const prazo = Date.now() + ESPERA_TRAVA_MS;
  let soltarVez!: () => void;
  const minhaVez = new Promise<void>((r) => (soltarVez = r));
  const anterior = filaDaMarca;
  filaDaMarca = anterior.then(() => minhaVez);
  try {
    if (!(await esperarAte(anterior, prazo - Date.now()))) throw ocupada();
    const conexao = await banco.pool.getConnection();
    let travada = false;
    try {
      const espera = Math.max(1, Math.ceil((prazo - Date.now()) / 1000));
      const [linhas] = await conexao.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, ?) AS ok`, [
        TRAVA_APARENCIA,
        espera,
      ]);
      travada = Number((linhas as { ok: unknown }[])[0]?.ok) === 1;
      if (!travada) throw ocupada();
      return await drizzle(conexao, { schema, mode: 'default' }).transaction(fazer);
    } finally {
      let devolver = true;
      if (travada) {
        try {
          await conexao.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [TRAVA_APARENCIA]);
        } catch {
          devolver = false;
        }
      }
      if (devolver) conexao.release();
      else conexao.destroy();
      // As folhas guardadas em memória (cacheMarca.ts) valem a partir daqui.
      esquecerMarcaGuardada(banco);
    }
  } finally {
    soltarVez();
  }
}

/** Settings::set: grava (vazio → NULL) na tabela de configurações (ou na visão, em produção). */
export async function gravarChave(
  con: Conexao,
  config: Pick<Config, 'DB_CONFIGURACOES_PELA_VISAO'>,
  chave: string,
  valor: string | null,
): Promise<void> {
  const tabela = tabelaDeConfiguracoes(config);
  await con.execute(
    sql`INSERT INTO ${sql.identifier(tabela)} (setting_key, setting_value) VALUES (${chave}, ${valor})
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
  );
}

const bytes = (t: string) => Buffer.byteLength(t, 'utf8');

/** Campos cujo de/para pode estourar o TEXT da auditoria (XA8). */
const CAMPOS_LONGOS = new Set(['custom_css', 'home_message']);
const MARCA_DE_CORTE = '…(cortado)';

export interface DePara {
  alterados: string[];
  valores: Record<string, { de: string; para: string }>;
}

/** O de/para de `antes` → `depois`, na ordem das chaves do PHP (Branding::DEFAULTS). */
export function dePara(antes: ValoresMarca, depois: ValoresMarca): DePara | null {
  const valores: DePara['valores'] = {};
  for (const k of A.CHAVES_MARCA) {
    if (antes[k] !== depois[k]) valores[k] = { de: antes[k], para: depois[k] };
  }
  const alterados = Object.keys(valores);
  return alterados.length > 0 ? { alterados, valores } : null;
}

/**
 * XA8: o JSON do de/para cabe no TEXT de audit_log.details? Se não, corta
 * os campos longos (CSS, mural) com a marca "…(cortado)", cada vez mais, até
 * caber; a lista de alterados vai sempre inteira.
 */
export function deParaQueCabe(d: DePara): DePara {
  if (bytes(jsonComoPhp(d)) <= A.LIMITES.textoBytes) return d;
  for (let limite = 8192; limite >= 0; limite = limite === 0 ? -1 : Math.floor(limite / 2)) {
    const valores: DePara['valores'] = {};
    for (const [k, v] of Object.entries(d.valores)) {
      if (!CAMPOS_LONGOS.has(k)) {
        valores[k] = v;
        continue;
      }
      const cortar = (t: string) =>
        A.contarPontos(t) > limite ? A.cortarPontos(t, limite) + MARCA_DE_CORTE : t;
      valores[k] = { de: cortar(v.de), para: cortar(v.para) };
    }
    const candidato = { alterados: d.alterados, valores };
    if (bytes(jsonComoPhp(candidato)) <= A.LIMITES.textoBytes) return candidato;
  }
  return { alterados: d.alterados, valores: {} };
}

/**
 * Branding::save sobre o PORTAL (XA9): só chaves conhecidas presentes no
 * pedido, cada uma normalizada contra o valor atual do portal; vazio grava
 * NULL; com `name` presente e não vazio depois de gravar, `org_name` recebe o
 * nome GRAVADO (XA21: o PHP copiava o nome do cache de antes da gravação, um
 * passo atrás — PDA12). Devolve os valores antes e depois.
 */
export async function salvarValores(
  tx: Tx,
  config: Pick<Config, 'DB_CONFIGURACOES_PELA_VISAO'>,
  entrada: Readonly<Partial<Record<string, string>>>,
): Promise<{ antes: ValoresMarca; depois: ValoresMarca }> {
  const { gravadas } = await lerMarca(tx, null);
  const antes = valoresDoPortal(gravadas);
  const depois = { ...antes };
  const novos: [Aparencia.ChaveMarca, string][] = [];
  for (const k of A.CHAVES_MARCA) {
    const bruto = entrada[k];
    if (bruto === undefined) continue;
    const v = A.normalizarCampo(k, bruto, antes[k], FILTROS);
    novos.push([k, v]);
  }
  // XA36 (revisão 2, fid2-01 e web2-02): a cor do topo e a primária no
  // escuro iguais à primária do mesmo envio gravam vazio — continuam
  // seguindo a primária. No PHP o "Salvar" as fixava na primária do momento.
  const primaria = novos.find(([k]) => k === 'primary')?.[1] ?? antes.primary;
  for (const par of novos) {
    if ((A.CORES_QUE_SEGUEM_A_PRIMARIA as readonly string[]).includes(par[0])) {
      par[1] = A.corPropria(par[1], primaria);
    }
  }
  // XA14: o TEXT de settings (o PHP derrubava o pedido com "Data too long").
  for (const [k, v] of novos) {
    if (bytes(v) > A.LIMITES.textoBytes) {
      throw new GravacaoRecusada(422, k === 'home_message' ? M.muralGrandeParaOBanco : M.cssGrandeParaOBanco);
    }
  }
  for (const [k, v] of novos) {
    await gravarChave(tx, config, `${A.SETTINGS_MARCA.prefixo}${k}`, v === '' ? null : v);
    depois[k] = v === '' ? A.PADROES_MARCA[k] : v;
  }
  if (Object.hasOwn(entrada, 'name') && entrada.name !== undefined && depois.name !== '') {
    await gravarChave(tx, config, A.SETTINGS_MARCA.nomeDaOrganizacao, depois.name);
  }
  return { antes, depois };
}

/**
 * Os avisos do CSS de AP39, na ordem do PHP: cortado (mais de 16 384
 * caracteres), recusado inteiro (gravado vazio) ou alterado pelo filtro. O
 * enviado só de espaços não gera aviso (PDA6).
 */
export function avisosDoCss(enviado: string | undefined, gravado: string): string[] {
  if (enviado === undefined || trimPhp(enviado) === '') return [];
  if (A.contarPontos(enviado) > A.LIMITES.cssCaracteres) return [M.cssCortado(A.contarPontos(enviado))];
  if (gravado === '') return [M.cssRecusado];
  if (cssMudaria(enviado)) return [M.cssAlterado];
  return [];
}

/**
 * Revisão 1 (web1-01): as cores enviadas fora do formato. A gravação mantém
 * a anterior (AP40), e o pedido avisa — a tela já não envia cor inválida,
 * então só chega aqui um pedido feito por fora dela.
 */
export function avisosDeCor(entrada: Readonly<Partial<Record<string, string>>>): string[] {
  const avisos: string[] = [];
  for (const [k, rotulo] of Object.entries(A.ROTULOS_DAS_CORES)) {
    const bruto = entrada[k];
    if (bruto === undefined) continue;
    const raw = trimPhp(bruto);
    if (raw !== '' && !A.ehCor(raw)) avisos.push(M.corInvalida(rotulo));
  }
  return avisos;
}

/**
 * Revisão 1 (seg1-03): o mural tem <img> de endereço que a CSP do app não
 * deixa carregar? (fora de `data:` e das pastas de imagem do portal). No PHP,
 * sem CSP, a imagem carregava e entregava o IP de quem abre o portal ao dono
 * do endereço; no app ela não aparece, e a gravação avisa.
 */
export function muralComImagemDeFora(
  html: string,
  permitidas: readonly string[],
  paginaDoInicio: string,
): boolean {
  const re = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const bruto = (m[1] ?? m[2] ?? m[3] ?? '').replace(/&amp;/g, '&').trim();
    if (/^data:/i.test(bruto)) continue;
    let href: string;
    try {
      href = new URL(bruto, paginaDoInicio).href;
    } catch {
      return true;
    }
    if (!permitidas.some((p) => p !== 'data:' && href.startsWith(p))) return true;
  }
  return false;
}

/** Os avisos de contraste do servidor (core_appearance_contrast_warnings, AP36): valores gravados. */
export function avisosDeContraste(v: ValoresMarca): Aparencia.AvisoDeContraste[] {
  const pares = [
    ['menu', v.sidebar_text, v.sidebar_bg, M.contrasteRotuloMenu],
    ['primaria', v.primary, v.body_bg, M.contrasteRotuloPrimaria],
  ] as const;
  const out: Aparencia.AvisoDeContraste[] = [];
  for (const [par, frente, fundo, rotulo] of pares) {
    if (frente === '' || fundo === '') continue;
    const r = A.razaoDeContraste(frente, fundo);
    if (r < 3) out.push({ par, razao: r, texto: M.contrasteQuaseSome(rotulo, r) });
    else if (r < 4.5) out.push({ par, razao: r, texto: M.contrasteNoLimite(rotulo, r) });
  }
  return out;
}

/** O caminho gravado de uma imagem pode ser apagado do disco? (só dentro de uploads/branding, AP44). */
export function caminhoApagavel(caminho: string): string | null {
  if (!caminho.startsWith(`${A.PASTA_IMAGENS}/`)) return null;
  const nome = caminho.slice(A.PASTA_IMAGENS.length + 1);
  // Mais estrito que o PHP (str_starts_with): só um nome no formato que o app e o PHP geram.
  return A.NOME_IMAGEM.test(nome) ? nome : null;
}

/**
 * Branding::reset (AP57): NULL nas 44 chaves (menos as imagens, com
 * "manter imagens") e em brand.preset; devolve os nomes de arquivo a apagar
 * DEPOIS do commit (sem "manter imagens").
 */
export async function restaurar(
  tx: Tx,
  config: Pick<Config, 'DB_CONFIGURACOES_PELA_VISAO'>,
  manterImagens: boolean,
): Promise<{ apagar: string[]; antes: ValoresMarca }> {
  const { gravadas } = await lerMarca(tx, null);
  const antes = valoresDoPortal(gravadas);
  const apagar: string[] = [];
  for (const k of A.CHAVES_MARCA) {
    const ehImagem = (A.CAMPOS_IMAGEM as readonly string[]).includes(k);
    if (ehImagem && manterImagens) continue;
    if (ehImagem) {
      const nome = caminhoApagavel(gravadas.get(`${A.SETTINGS_MARCA.prefixo}${k}`) ?? '');
      if (nome) apagar.push(nome);
    }
    await gravarChave(tx, config, `${A.SETTINGS_MARCA.prefixo}${k}`, null);
  }
  await gravarChave(tx, config, A.SETTINGS_MARCA.temaPronto, null);
  return { apagar, antes };
}

/**
 * Cada valor importado como o PHP o lê: escalar vira texto ((string) do PHP:
 * true "1", false "", número no formato do PHP — jsonPhp.ts), o resto é o
 * padrão.
 */
export function textoDoEscalarPhp(v: unknown, padrao: string): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? '1' : '';
  if (v instanceof NumeroJson) return textoDoNumeroPhp(v);
  if (typeof v === 'number') {
    return Number.isSafeInteger(v) ? String(v) : textoDoDoublePhp(v);
  }
  return padrao;
}

/**
 * O arquivo de tema lido como o core_admin_appearance_import: json_decode
 * (…, true) que dê array (objeto ou lista); UTF-8 inválido, BOM, JSON
 * quebrado, escape de UTF-16 sem par ou aninhamento de 512 níveis → "não é
 * um tema válido" (jsonDecodePhp, revisão 1 fid1-02). Devolve os 40 valores
 * (sem as imagens): ausente ou não escalar = o padrão.
 */
export function valoresDoArquivoDeTema(conteudo: Buffer): Record<string, string> | null {
  let texto: string;
  try {
    // ignoreBOM: o BOM fica no texto e o jsonDecodePhp o recusa, como o PHP.
    texto = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(conteudo);
  } catch {
    return null;
  }
  const dados = jsonDecodePhp(texto);
  if (typeof dados !== 'object' || dados === null || dados instanceof NumeroJson) return null;
  const mapa = Array.isArray(dados) ? {} : (dados as Record<string, unknown>);
  const valores: Record<string, string> = {};
  for (const k of A.CHAVES_MARCA) {
    if ((A.CAMPOS_IMAGEM as readonly string[]).includes(k)) continue;
    valores[k] = textoDoEscalarPhp(Object.hasOwn(mapa, k) ? mapa[k] : undefined, A.PADROES_MARCA[k]);
  }
  return valores;
}

/** json_encode(…, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES): sem escapar a barra; U+2028/U+2029 escapados. */
export function jsonSemBarras(valor: unknown, espacos?: number): string {
  return JSON.stringify(valor, null, espacos)
    .replace(new RegExp(String.fromCharCode(0x2028), 'g'), '\\u2028')
    .replace(new RegExp(String.fromCharCode(0x2029), 'g'), '\\u2029');
}

/** date('c') no fuso de São Paulo (o _gerado_em do arquivo exportado). */
function dataIsoSaoPaulo(agora: Date): string {
  const parede = agoraSaoPaulo(agora).replace(' ', 'T');
  // o deslocamento da hora de parede (sem horário de verão desde 2019: -03:00)
  const utc = Date.UTC(
    Number(parede.slice(0, 4)),
    Number(parede.slice(5, 7)) - 1,
    Number(parede.slice(8, 10)),
    Number(parede.slice(11, 13)),
    Number(parede.slice(14, 16)),
    Number(parede.slice(17, 19)),
  );
  const desloc = Math.round((utc - Math.floor(agora.getTime() / 1000) * 1000) / 60000);
  const sinal = desloc < 0 ? '-' : '+';
  const abs = Math.abs(desloc);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${parede}${sinal}${p2(Math.floor(abs / 60))}:${p2(abs % 60)}`;
}

/**
 * core_admin_appearance_export (AP58): o formato, a data e as 40 chaves sem
 * as imagens, com os valores do PORTAL (XA9), identado com 4 espaços, e o
 * nome do arquivo "tema-<nome>-<aaaa-mm-dd>.json".
 */
export function arquivoExportado(
  valores: ValoresMarca,
  orgName: string,
  nomeReserva: string,
  agora = new Date(),
): { nome: string; conteudo: string } {
  const tema: Record<string, string> = {
    _formato: A.FORMATO_TEMA,
    _gerado_em: dataIsoSaoPaulo(agora),
  };
  for (const k of A.CHAVES_MARCA) {
    if ((A.CAMPOS_IMAGEM as readonly string[]).includes(k)) continue;
    tema[k] = valores[k];
  }
  const nomeDaOrg = nomeDe(valores, orgName, nomeReserva)
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-');
  const data = agoraSaoPaulo(agora).slice(0, 10);
  return { nome: `tema-${nomeDaOrg}-${data}.json`, conteudo: jsonSemBarras(tema, 4) };
}
