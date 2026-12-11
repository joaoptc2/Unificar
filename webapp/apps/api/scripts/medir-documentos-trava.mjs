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
 * unificar_webapp_test dos testes do Node.
 */
export const PADRAO_BANCO_DE_TESTE = /teste|ensaio|doc1|medicao|e2e|(^|_)test(_|$)/i;

/** O nome do banco parece de teste? */
export function pareceBancoDeTeste(nome) {
  return typeof nome === 'string' && nome !== '' && PADRAO_BANCO_DE_TESTE.test(nome);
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
      `O banco "${nome}" não parece de teste (o nome não tem teste, ensaio, doc1, medicao, e2e nem _test) ` +
      'e o script cria contas administradoras e milhares de documentos nele. Nada foi gravado. ' +
      `Se é mesmo para medir nele, repita o nome: --aplicar --confirmar-banco ${nome}`,
  };
}
