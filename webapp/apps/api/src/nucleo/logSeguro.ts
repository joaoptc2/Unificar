/**
 * O que o log do servidor pode e não pode guardar.
 *
 * O log do Node fica em disco (journald, 14 dias no VPS) e ninguém o audita
 * como audita o banco. Nele não podem parar senha, token, CPF, nome de
 * paciente nem busca de funcionário — a mesma regra que o Nginx do deploy já
 * segue ao gravar o access_log sem a query string e sem o Referer.
 *
 * Dois vazamentos que os serializadores padrão do Fastify/pino deixavam
 * passar (verificados em teste, test/integracao/revisao-adversarial.test.ts):
 *
 *  - URL com query string: o "incoming request" grava req.url inteiro, e a
 *    query string deste sistema carrega texto livre (a busca da enfermagem
 *    traz nome de paciente). Aqui sai só o caminho.
 *  - Erro de banco: o DrizzleQueryError põe os PARÂMETROS da consulta na
 *    mensagem ("params: 12345678900,15"), no stack e no campo params; o erro
 *    do mysql2 traz o SQL formatado (campo sql) e mensagens como
 *    "Duplicate entry '<valor>' for key ...". Um banco fora do ar no meio de
 *    um login gravava no log o CPF de quem tentava entrar. Aqui saem o tipo,
 *    o código e o SQL com os marcadores (?), nunca os valores.
 *
 * Nada aqui apaga valor por expressão regular: o valor pode ter quebra de
 * linha (seg2-01) ou apóstrofo — o MariaDB não escapa o ' do valor na
 * mensagem do ER_DUP_ENTRY ("Duplicate entry 'D'Ávila ...' for key ..."),
 * e uma expressão de literais casava só "'D'" e deixava o resto no log
 * (v3-lgpd_logs-01). A mensagem que vai ao log é MONTADA só com o que não é
 * valor: o SQL com marcadores, o código do erro e um texto fixo por código.
 */

interface ErroSerializado {
  [campo: string]: unknown;
  type: string;
  message: string;
  stack: string;
  code?: string;
  errno?: number;
  sqlState?: string;
  query?: string;
  cause?: ErroSerializado;
}

// O nome da chave no fim da mensagem do ER_DUP_ENTRY: o servidor escreve o
// valor (sem escapar) e DEPOIS " for key '<nome>'"; ancorado no fim, o nome
// é sempre o da chave, nunca um pedaço do valor.
const CHAVE_NO_FIM = / for key '([A-Za-z0-9_$.]{1,192})'$/;
// Mensagens do servidor que são texto fixo (sem valor nenhum dentro).
const MENSAGENS_FIXAS_DO_BANCO: Readonly<Record<string, string>> = {
  ER_LOCK_WAIT_TIMEOUT: 'Lock wait timeout exceeded; try restarting transaction',
  ER_LOCK_DEADLOCK: 'Deadlock found when trying to get lock; try restarting transaction',
  ER_CON_COUNT_ERROR: 'Too many connections',
  ER_QUERY_INTERRUPTED: 'Query execution was interrupted',
  ER_STATEMENT_TIMEOUT: 'Query execution was interrupted (max_statement_time exceeded)',
  ER_SERVER_SHUTDOWN: 'Server shutdown in progress',
  ER_OPTION_PREVENTS_STATEMENT: 'The MariaDB server is running with an option that prevents this statement',
};
// Defesa extra: nem a mensagem nem o stack passam disto no log.
export const TETO_MENSAGEM_NO_LOG = 2000;
export const TETO_STACK_NO_LOG = 8000;

/** Erro devolvido pelo servidor do banco (o mysql2 põe sqlState e sqlMessage). */
function ehErroDoServidorDoBanco(e: Record<string, unknown>): boolean {
  return typeof e.sqlMessage === 'string' || typeof e.sqlState === 'string';
}

function ehErroDeBanco(e: Record<string, unknown>): boolean {
  // mysql2 (sqlState/sqlMessage/errno) ou DrizzleQueryError (query + params).
  return 'sqlState' in e || 'sqlMessage' in e || 'errno' in e || ('query' in e && 'params' in e);
}

function cortar(texto: string, teto: number): string {
  return texto.length > teto ? `${texto.slice(0, teto)}…[cortado]` : texto;
}

/**
 * A mensagem do servidor do banco, montada sem o texto que ele mandou: o
 * ER_DUP_ENTRY vira "Duplicate entry '?' for key '<chave>'" (a chave tirada
 * do sufixo ancorado no fim); os códigos de texto fixo, o texto fixo; o
 * resto, só o código — o errno e o sqlState vão em campos próprios.
 */
function mensagemDoServidorDoBanco(e: Error & Record<string, unknown>): string {
  const codigo = typeof e.code === 'string' ? e.code : `errno ${typeof e.errno === 'number' ? e.errno : '?'}`;
  if (codigo === 'ER_DUP_ENTRY' || codigo === 'ER_DUP_ENTRY_WITH_KEY_NAME') {
    const texto = typeof e.sqlMessage === 'string' ? e.sqlMessage : e.message;
    const chave = CHAVE_NO_FIM.exec(texto)?.[1] ?? '?';
    return `Duplicate entry '?' for key '${chave}'`;
  }
  return MENSAGENS_FIXAS_DO_BANCO[codigo] ?? `${codigo}: texto do banco omitido no log`;
}

/**
 * A mensagem que pode ir ao log.
 *
 * O DrizzleQueryError monta `Failed query: <sql>\nparams: <valores>`, e a
 * lista dos valores é um Array.toString: sem aspas, separada por vírgula, e
 * um valor com quebra de linha (as observações, o HTML do editor) se espalha
 * por várias linhas. Apagar "a linha dos params" não basta (seg2-01): a
 * mensagem é MONTADA de novo só com o SQL, que tem marcadores (?) no lugar
 * dos valores. O erro do servidor do banco vira texto fixo por código
 * (v3-lgpd_logs-01). Outro erro com errno (de sistema: conexão recusada,
 * arquivo) fica com a primeira linha só até o primeiro apóstrofo — o que
 * vem antes é o texto do Node; o que vem depois pode ser valor.
 */
function mensagemLimpa(e: Error & Record<string, unknown>, deBanco: boolean): string {
  if (typeof e.query === 'string' && 'params' in e)
    return cortar(`Failed query: ${e.query}`, TETO_MENSAGEM_NO_LOG);
  if (!deBanco) return cortar(e.message, TETO_MENSAGEM_NO_LOG);
  if (ehErroDoServidorDoBanco(e)) return mensagemDoServidorDoBanco(e);
  const fimDaLinha = e.message.indexOf('\n');
  const linha = fimDaLinha === -1 ? e.message : e.message.slice(0, fimDaLinha);
  const aspa = linha.indexOf("'");
  return cortar(aspa === -1 ? linha : `${linha.slice(0, aspa)}'?'`, TETO_MENSAGEM_NO_LOG);
}

/**
 * Só as linhas de pilha ("    at ..."), sem o cabeçalho que o V8 monta com
 * a mensagem original. O cabeçalho é tirado pelo texto exato da mensagem;
 * se o stack não começa por ela (alguém o reescreveu), ficam só as linhas
 * que vêm depois da última linha que não é de pilha.
 */
function framesDoStack(stack: string, mensagemOriginal: string): string {
  if (mensagemOriginal !== '') {
    const i = stack.indexOf(mensagemOriginal);
    if (i !== -1 && !stack.slice(0, i).includes('\n')) return stack.slice(i + mensagemOriginal.length);
  } else {
    const fim = stack.indexOf('\n');
    if (fim !== -1 && !/^\s+at /.test(stack.slice(0, fim))) return stack.slice(fim);
  }
  const linhas = stack.split('\n');
  let ultimaQueNaoEPilha = -1;
  linhas.forEach((l, i) => {
    if (!/^\s+at /.test(l)) ultimaQueNaoEPilha = i;
  });
  const frames = linhas.slice(ultimaQueNaoEPilha + 1);
  return frames.length > 0 ? `\n${frames.join('\n')}` : '';
}

/** Serializador de `err`: tipo, mensagem e stack sem os dados da consulta. */
export function serializarErro(valor: unknown, profundidade = 0): ErroSerializado {
  if (!(valor instanceof Error)) {
    // Algo lançado que não é Error (uma string, um objeto): só o tipo, que o
    // conteúdo pode ser qualquer coisa.
    return { type: typeof valor, message: '(valor lançado que não é Error)', stack: '' };
  }
  const e = valor as Error & Record<string, unknown>;
  const deBanco = ehErroDeBanco(e);
  const type = e.constructor.name;
  const message = mensagemLimpa(e, deBanco);
  // O stack começa repetindo a mensagem original: o cabeçalho é refeito com a
  // mensagem limpa e, dele, ficam só as linhas de pilha.
  const stack =
    typeof e.stack === 'string'
      ? cortar(`${type}: ${message}${framesDoStack(e.stack, e.message)}`, TETO_STACK_NO_LOG)
      : '';
  const saida: ErroSerializado = { type, message, stack };
  if (typeof e.code === 'string') saida.code = e.code;
  if (typeof e.errno === 'number') saida.errno = e.errno;
  if (typeof e.sqlState === 'string') saida.sqlState = e.sqlState;
  // O SQL do Drizzle tem marcadores (?) no lugar dos valores: pode ficar.
  if (typeof e.query === 'string') saida.query = cortar(e.query, TETO_STACK_NO_LOG);
  if (e.cause !== undefined && profundidade < 3) saida.cause = serializarErro(e.cause, profundidade + 1);
  return saida;
}

/** Só o caminho: a query string fica fora do log. */
export function caminhoSemQuery(url: string): string {
  const i = url.indexOf('?');
  return i === -1 ? url : url.slice(0, i);
}

interface RequisicaoParaLog {
  method: string;
  url: string;
  ip?: string;
}

/**
 * Serializadores do logger do Fastify. Substituem os padrões de `req` e
 * `err` (o de `res` já só grava o status).
 */
export const serializadoresDeLog = {
  req(req: RequisicaoParaLog) {
    return { method: req.method, url: caminhoSemQuery(req.url), remoteAddress: req.ip };
  },
  err: (e: Error) => serializarErro(e),
};

/**
 * Cabeçalhos que nunca vão para o log, mesmo que alguém passe a registrar
 * cabeçalhos no futuro (os serializadores acima não os registram hoje).
 */
export const CAMINHOS_OCULTOS_NO_LOG = [
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-csrf-token"]',
];
