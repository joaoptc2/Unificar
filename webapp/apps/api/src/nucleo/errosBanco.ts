/**
 * Erros do banco que o código trata como "módulo não instalado".
 *
 * Algumas consultas tocam tabelas de OUTRO módulo (doc_documents,
 * doc_hospitals) que podem não existir numa instalação sem ele — o PHP
 * engole a exceção e segue. Aqui só a tabela AUSENTE é engolida: em
 * produção o usuário do MariaDB do Node tem só os privilégios de
 * deploy/vps/mariadb/webapp-privilegios.txt, e um "SELECT command denied"
 * tratado como "tabela ausente" faria, por exemplo, a exclusão de um layout
 * em uso nos Documentos apagá-lo em vez de desativá-lo. Permissão negada (ou
 * qualquer outro erro) sobe e vira 500, com o motivo no log.
 */

/** ER_NO_SUCH_TABLE (1146): a tabela não existe neste banco. */
const ER_NO_SUCH_TABLE = 1146;

/** O erro (do mysql2, ou o DrizzleQueryError que o embrulha) é "tabela não existe"? */
export function tabelaAusente(erro: unknown): boolean {
  let atual: unknown = erro;
  for (let i = 0; i < 4 && typeof atual === 'object' && atual !== null; i++) {
    const e = atual as { errno?: unknown; code?: unknown; cause?: unknown };
    if (e.errno === ER_NO_SUCH_TABLE || e.code === 'ER_NO_SUCH_TABLE') return true;
    atual = e.cause;
  }
  return false;
}
