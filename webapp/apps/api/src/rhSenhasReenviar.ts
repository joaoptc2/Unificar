/**
 * Reenvio em massa da senha padrão pela linha de comando (docs/porte-rh.md,
 * DR20; achado carga1-05 da revisão 1) — porte de scripts/senhas-reenviar.php,
 * que a etapa 11 arquiva. A tela recusa mais de 800 contas de uma vez
 * (RH.LIMITES_RH.reenvioLimiteTela, o tempo do bcrypt contra o do Nginx); acima
 * disso o operador roda este comando no servidor:
 *
 *   node dist/rh-senhas-reenviar.js [--todos]             SOMENTE LEITURA: contagens
 *        por motivo e os ids (conta/funcionário) de cada lista;
 *   node dist/rh-senhas-reenviar.js [--todos] --aplicar   redefine numa transação
 *        (todas ou nenhuma), audita employee_access.reset por conta e
 *        employee_access.reset_bulk (origem "script") e derruba as sessões.
 *
 * A regra é a mesma da tela (planoReenvio/reenviarSenhaPadrao, a trava
 * GET_LOCK com o nome do banco é a mesma: tela e comando não rodam juntos).
 * Quem roda é o operador do servidor: nenhuma conta fica de fora pelo motivo
 * "permissões além de quem age" (DR19), como no script do PHP. O gravador é o
 * da API (a visão de produção não alcança administradores).
 *
 * Saída e auditoria só com ids e contagens (LGPD): nada de nome, CPF, data de
 * nascimento ou senha. Códigos de saída (os do script do PHP): 0 ok, 1 falhou
 * ou recusado (nada gravado), 2 opção desconhecida.
 */
import type { Banco } from '@unificar/db';
import { carregarConfig } from './config';
import { criarDependencias, encerrarDependencias } from './dependencias';
import { registrarAuditoria } from './nucleo/auditoria';
import { gravadorDaApi, type GravadorDeContas } from './nucleo/contas';
import {
  planoReenvio,
  reenviarSenhaPadrao,
  ReenvioRecusado,
  type ContaParaReenvio,
} from './modulos/rh/acessos';

const COMANDO = 'node dist/rh-senhas-reenviar.js';
export const SAIDA_REENVIO = { ok: 0, falha: 1, uso: 2 } as const;

export interface DependenciasReenvio {
  banco: Banco;
  gravador: GravadorDeContas;
  /** Derruba as sessões abertas das contas redefinidas; devolve quantas caíram. */
  derrubarSessoes: (contas: readonly number[]) => Promise<number>;
  linha: (texto: string) => void;
  erro: (texto: string) => void;
}

/** A auditoria só com números (o logger do comando não escreve nada pessoal). */
const logDoComando = {
  error: (o: { acao?: string }) => process.stderr.write(`audit_log falhou (${o.acao ?? ''})\n`),
} as unknown as Parameters<typeof registrarAuditoria>[2];

/** Ids em linhas de até ~100 caracteres (senhas_ids do PHP). */
function ids(contas: readonly ContaParaReenvio[]): string {
  const texto = contas.map((c) => `${c.user_id}/${c.employee_id}`).join(', ');
  const linhas: string[] = [];
  let atual = '';
  for (const parte of texto.split(' ')) {
    if (atual !== '' && atual.length + 1 + parte.length > 100) {
      linhas.push(atual);
      atual = parte;
    } else atual = atual === '' ? parte : `${atual} ${parte}`;
  }
  if (atual !== '') linhas.push(atual);
  return linhas.map((l) => `      ${l}`).join('\n');
}

/** Só a classe e o código do erro: a mensagem do banco pode trazer valores das linhas. */
function resumo(e: unknown): string {
  const x = e as { name?: string; code?: string };
  return `${x?.name ?? 'Error'}${x?.code ? ` (${x.code})` : ''}`;
}

export async function reenviarPelaLinhaDeComando(
  d: DependenciasReenvio,
  argumentos: readonly string[],
): Promise<number> {
  let aplicar = false;
  let todos = false;
  for (const a of argumentos) {
    if (a === '--aplicar') aplicar = true;
    else if (a === '--todos') todos = true;
    else {
      d.erro(`Opção desconhecida: ${a}\nUso: ${COMANDO} [--todos] [--aplicar]`);
      return SAIDA_REENVIO.uso;
    }
  }

  let plano;
  try {
    plano = await planoReenvio(d.banco.db, todos, false, null);
  } catch (e) {
    d.erro(`Falhou, nada foi gravado: ${resumo(e)}`);
    return SAIDA_REENVIO.falha;
  }
  const n = plano.redefinir.length;
  d.linha(
    `Escopo: ${todos ? 'todas as contas de funcionários ativos (--todos)' : 'senha no formato antigo ou sem senha (padrão)'}`,
  );
  d.linha(`Serão redefinidas: ${n} conta(s)`);
  if (n > 0) d.linha(`   ids (conta/funcionário):\n${ids(plano.redefinir)}`);
  const motivos = Object.entries<ContaParaReenvio[]>(plano.fora);
  d.linha(`Ficam de fora: ${motivos.reduce((s, [, l]) => s + l.length, 0)} conta(s)`);
  for (const [motivo, contas] of motivos) {
    d.linha(`   - ${motivo}: ${contas.length}`);
    if (motivo !== 'ja_custo_12') d.linha(ids(contas));
  }
  d.linha(
    `Contas sem funcionário vinculado ainda com a senha no formato antigo (fora do alcance): ${plano.semVinculoFormatoAntigo}`,
  );

  if (!aplicar) {
    d.linha(
      `\nSomente leitura: nada foi gravado.${n > 0 ? ` Para redefinir: ${COMANDO}${todos ? ' --todos' : ''} --aplicar` : ''}`,
    );
    return SAIDA_REENVIO.ok;
  }
  if (n === 0) {
    d.linha('\nNada a redefinir.');
    return SAIDA_REENVIO.ok;
  }

  const inicio = Date.now();
  let saida;
  try {
    saida = await reenviarSenhaPadrao(d.banco, d.gravador, todos, null, null, 'script');
  } catch (e) {
    if (e instanceof ReenvioRecusado) {
      d.erro(
        `\nRecusado, nada foi gravado: ${
          e.motivo === 'em_andamento'
            ? 'já há um reenvio em andamento (tela ou outro comando).'
            : 'a lista de contas mudou; rode de novo sem --aplicar e confira.'
        }`,
      );
    } else {
      d.erro(`\nFalhou, nada foi gravado: ${resumo(e)}`);
    }
    return SAIDA_REENVIO.falha;
  }
  // Gravado: a auditoria e as sessões vêm depois do COMMIT (como na tela);
  // uma falha aqui não desfaz a redefinição, só é avisada.
  let avisos = 0;
  for (const a of saida.auditorias) {
    try {
      await registrarAuditoria(
        d.banco.db,
        {
          acao: a.acao,
          entidade: a.entidade,
          entidadeId: a.id,
          detalhes: a.detalhes,
          usuarioId: null,
          modulo: 'rh',
          ip: '',
        },
        logDoComando,
      );
    } catch {
      avisos++;
    }
  }
  let sessoes = 0;
  try {
    sessoes = await d.derrubarSessoes(saida.resultado.contas);
  } catch (e) {
    avisos++;
    d.erro(`Atenção: as sessões abertas não puderam ser encerradas (${resumo(e)}); rode de novo depois.`);
  }
  const r = saida.resultado;
  d.linha(
    `\nGRAVADO: ${r.redefinidas} conta(s) redefinida(s) em ${Math.round((Date.now() - inicio) / 1000)} s ` +
      `(auditoria employee_access.reset_bulk); sessões encerradas: ${sessoes}.`,
  );
  if (r.redefinidas !== n) {
    d.linha(
      'Atenção: a contagem mudou entre a prévia e a gravação (outra pessoa mexeu nos cadastros); confira rodando de novo sem --aplicar.',
    );
  }
  if (avisos > 0)
    d.erro(`Atenção: ${avisos} registro(s) de auditoria ou de sessão falharam depois da gravação.`);
  return SAIDA_REENVIO.ok;
}

async function principal(argumentos: string[]): Promise<number> {
  const config = carregarConfig();
  const deps = criarDependencias(config);
  try {
    return await reenviarPelaLinhaDeComando(
      {
        banco: deps.banco,
        gravador: gravadorDaApi(config),
        derrubarSessoes: async (contas) => {
          let n = 0;
          for (const id of contas) n += await deps.sessoes.destruirTodasDoUsuario(id);
          return n;
        },
        linha: (t) => process.stdout.write(`${t}\n`),
        erro: (t) => process.stderr.write(`${t}\n`),
      },
      argumentos,
    );
  } finally {
    await encerrarDependencias(deps);
  }
}

// Executado como comando (não quando um teste importa a função). O código vai
// em process.exitCode, sem process.exit(), para não cortar a saída num pipe.
if (process.argv[1] && /rh-senhas-reenviar\.(?:mjs|js)$|rhSenhasReenviar\.ts$/.test(process.argv[1])) {
  principal(process.argv.slice(2)).then(
    (codigo) => {
      process.exitCode = codigo;
    },
    (e: unknown) => {
      process.stderr.write(`Falhou, nada foi gravado: ${resumo(e)}\n`);
      process.exitCode = SAIDA_REENVIO.falha;
    },
  );
}
