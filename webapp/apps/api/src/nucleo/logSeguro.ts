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

// "Failed query: <sql>\nparams: <valores>" — a linha dos valores some inteira.
const LINHA_PARAMS = /\nparams: [^\n]*/g;
// Literais entre aspas em mensagens do banco ('12345678900', 'joao@x').
const LITERAL = /'(?:[^'\\]|\\.)*'/g;

function ehErroDeBanco(e: Record<string, unknown>): boolean {
  // mysql2 (sqlState/sqlMessage/errno) ou DrizzleQueryError (query + params).
  return 'sqlState' in e || 'sqlMessage' in e || 'errno' in e || ('query' in e && 'params' in e);
}

function limparTexto(texto: string, deBanco: boolean): string {
  const semParams = texto.replace(LINHA_PARAMS, '');
  return deBanco ? semParams.replace(LITERAL, "'?'") : semParams;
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
  const saida: ErroSerializado = {
    type: e.constructor.name,
    message: limparTexto(e.message, deBanco),
    // O stack começa repetindo a mensagem: limpa do mesmo jeito.
    stack: typeof e.stack === 'string' ? limparTexto(e.stack, deBanco) : '',
  };
  if (typeof e.code === 'string') saida.code = e.code;
  if (typeof e.errno === 'number') saida.errno = e.errno;
  if (typeof e.sqlState === 'string') saida.sqlState = e.sqlState;
  // O SQL do Drizzle tem marcadores (?) no lugar dos valores: pode ficar.
  if (typeof e.query === 'string') saida.query = e.query;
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
