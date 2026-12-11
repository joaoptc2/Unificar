/**
 * Trava do script de medição dos Documentos (medir-documentos.mjs) contra o
 * banco da produção. O script cria contas ADMINISTRADORAS "medicao.N" e
 * milhares de documentos fictícios no banco de DB_NAME: sem `--aplicar` ele
 * só mostra o que faria (não abre o banco nem a API); com `--aplicar`, recusa
 * um DB_NAME que não tenha cara de banco de teste, a não ser que a pessoa
 * repita o nome do banco em `--confirmar-banco <nome>` (decisão consciente,
 * documentada no README do webapp, "Medição de Documentos").
 *
 * Fica num arquivo próprio para o teste de unidade
 * (test/unidade/medir-documentos-trava.test.ts) usar a mesma regra.
 */

/**
 * Nomes de banco de teste: os do ambiente de testes (unificar_testes), do
 * ensaio, das etapas do porte (doc1), da medição, do e2e e o
 * unificar_webapp_test dos testes do Node. A marca tem de ser um SEGMENTO
 * inteiro do nome (separado por "_"): "unificar_doc1_final" passa;
 * "producao_doc10", "attestes" e "hospital_contestes" não (v3-trava_deploy-05 —
 * antes, a marca valia em qualquer posição).
 */
export const PADRAO_BANCO_DE_TESTE = /(^|_)(testes?|ensaio|doc1|medicao|e2e|test)(_|$)/i;

/**
 * Nomes que lembram cópia de dados reais recusam mesmo com a marca: o
 * unificar_restauro_ensaio do restaurar-ensaio.sh é uma CÓPIA COMPLETA dos
 * dados de saúde e de RH (v3-trava_deploy-05), e "prod", "producao" e "real"
 * dizem o mesmo. Para medir num desses, --confirmar-banco.
 */
export const PADRAO_COPIA_DE_DADOS_REAIS = /restauro|(^|_)(prod|producao|real)(_|$)/i;

/** O nome do banco parece de teste? */
export function pareceBancoDeTeste(nome) {
  return (
    typeof nome === 'string' &&
    nome !== '' &&
    PADRAO_BANCO_DE_TESTE.test(nome) &&
    !PADRAO_COPIA_DE_DADOS_REAIS.test(nome)
  );
}

/**
 * Como abrir o banco, na mesma ordem da API (src/dependencias.ts;
 * v3-trava_deploy-03): DB_SOCKET, quando definido, vence DB_HOST/DB_PORT —
 * antes era o contrário, e com os dois definidos o script e a API podiam
 * abrir bancos diferentes. Sem nenhum dos dois, o socket padrão do MariaDB.
 */
export function conexaoDoBanco(env) {
  if (env.DB_SOCKET) return { socketPath: env.DB_SOCKET };
  if (env.DB_HOST) return { host: env.DB_HOST, port: Number(env.DB_PORT ?? 3306) };
  return { socketPath: '/run/mysqld/mysqld.sock' };
}

/** Conta criada pelo script: "medicao.N" com o e-mail medicao.N@teste.invalid. */
export function ehContaDeMedicao(usuario, email) {
  const m = /^medicao\.(\d+)$/.exec(String(usuario ?? ''));
  return m !== null && String(email ?? '') === `medicao.${m[1]}@teste.invalid`;
}

/** Título de documento criado pelo script: "Medição-porte <8 hex> ...", byte a byte. */
export function ehTituloDeMedicao(titulo) {
  return /^Medição-porte [0-9a-f]{8} /.test(String(titulo ?? ''));
}

/**
 * O que o script pode fazer com estes parâmetros:
 * - `simular`: sem `--aplicar` — mostra o plano e sai, sem gravar nada;
 * - `aplicar`: `--aplicar` num banco de teste, ou com `--confirmar-banco`
 *   igual ao DB_NAME;
 * - `recusar`: `--aplicar` num banco que não parece de teste (ou sem
 *   DB_NAME), com o motivo para a pessoa.
 *
 * @param {{ aplicar: boolean, banco: string | undefined, confirmarBanco: string | undefined }} p
 * @returns {{ modo: 'simular' | 'aplicar' | 'recusar', motivo: string }}
 */
export function decidirModo({ aplicar, banco, confirmarBanco }) {
  const nome = banco ?? '';
  const confirmado = typeof confirmarBanco === 'string' && confirmarBanco !== '' && confirmarBanco === nome;
  if (confirmarBanco && !confirmado && aplicar) {
    return {
      modo: 'recusar',
      motivo: `--confirmar-banco "${confirmarBanco}" não é o banco de DB_NAME ("${nome}"). Nada foi gravado.`,
    };
  }
  if (!aplicar) {
    return {
      modo: 'simular',
      motivo: 'Sem --aplicar: só o plano, nada é gravado (nem o banco nem a API são abertos).',
    };
  }
  if (!nome) return { modo: 'recusar', motivo: 'Defina DB_NAME no ambiente. Nada foi gravado.' };
  if (pareceBancoDeTeste(nome)) {
    return { modo: 'aplicar', motivo: `Banco de teste "${nome}".` };
  }
  if (confirmado) {
    return {
      modo: 'aplicar',
      motivo: `Banco "${nome}" confirmado com --confirmar-banco (não tem cara de banco de teste).`,
    };
  }
  return {
    modo: 'recusar',
    motivo:
      `O banco "${nome}" não parece de teste (nenhum segmento do nome é teste, testes, ensaio, doc1, medicao, e2e ` +
      'ou test, ou um deles lembra cópia de dados reais: restauro, prod, producao, real) ' +
      'e o script cria contas administradoras e milhares de documentos nele. Nada foi gravado. ' +
      `Se é mesmo para medir nele, repita o nome: --aplicar --confirmar-banco ${nome}`,
  };
}
