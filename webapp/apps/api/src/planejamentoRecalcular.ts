/**
 * Recálculo em lote do progresso dos planos (docs/porte-planejamento.md,
 * PL155) — porte de scripts/planejamento-recalcular.php. O módulo não tem
 * rotina agendada: é um comando do operador, chamado pelo
 * apps/api/scripts/planejamento-recalcular.mjs (ou, no servidor, por
 * `node dist/planejamento-recalcular.js`).
 *
 *   sem opção   SOMENTE LEITURA: calcula e lista o que muda (nenhum UPDATE,
 *               nem dentro de transação — um usuário só com SELECT serve);
 *   --aplicar   grava numa transação o progresso novo dos planos e dos itens
 *               com filhos e audita "plan_progress_recalculated" (sem
 *               usuário, módulo planejamento) por plano em que algo mudou.
 *
 * O cálculo é o mesmo da tela (progresso.ts). A saída só traz ids e números
 * (XPL16: o PHP imprimia o título do plano). Códigos: 0 ok, 1 falhou (nada
 * gravado), 2 opção desconhecida.
 */
import { asc, isNull, sql } from 'drizzle-orm';
import { criarBanco, planPlans, type Db } from '@unificar/db';
import { carregarConfig } from './config';
import { registrarAuditoria } from './nucleo/auditoria';
import {
  calcularProgresso,
  linhasDoPlano,
  recalcularPlano,
  type MudancaItem,
} from './modulos/planejamento/progresso';

const COMANDO = 'node apps/api/scripts/planejamento-recalcular.mjs';
const TIPOS: Record<string, string> = { objective: 'objetivo', goal: 'meta', action: 'ação', task: 'tarefa' };

export interface SaidaRecalculo {
  linha: (texto: string) => void;
  erro: (texto: string) => void;
}

interface Mudanca {
  id: number;
  antes: number;
  depois: number;
  itens: MudancaItem[];
}

/** A auditoria só com números (o logger do script não escreve nada pessoal). */
const logDoScript = {
  error: (o: { acao?: string }) => process.stderr.write(`audit_log falhou (${o.acao ?? ''})\n`),
} as unknown as Parameters<typeof registrarAuditoria>[2];

export async function recalcularEmLote(
  db: Db,
  argumentos: readonly string[],
  saida: SaidaRecalculo,
): Promise<number> {
  let aplicar = false;
  for (const a of argumentos) {
    if (a === '--aplicar') aplicar = true;
    else {
      saida.erro(`Opção desconhecida: ${a}\nUso: ${COMANDO} [--aplicar]`);
      return 2;
    }
  }
  const mudam: Mudanca[] = [];
  let nItens = 0;
  let planos: { id: number; progress: number }[] = [];
  try {
    planos = await db
      .select({ id: planPlans.id, progress: planPlans.progress })
      .from(planPlans)
      .where(isNull(planPlans.deletedAt))
      .orderBy(asc(planPlans.id));
    const conferir = async (d: Db) => {
      for (const p of planos) {
        const r = aplicar
          ? await recalcularPlano(d, p.id, true)
          : calcularProgresso(await linhasDoPlano(d, p.id));
        if (r.progresso !== p.progress || r.mudam.length > 0) {
          mudam.push({ id: p.id, antes: p.progress, depois: r.progresso, itens: r.mudam });
          nItens += r.mudam.length;
        }
      }
    };
    if (aplicar) {
      await db.transaction(async (tx) => {
        const d = tx as unknown as Db;
        // carga2-05: as linhas dos planos travadas antes de ler os itens. Duas execuções ao mesmo
        // tempo partiam da mesma foto e auditavam a mesma mudança duas vezes; agora a segunda
        // espera a primeira terminar e lê o que ela gravou (nada a mudar, nada a auditar).
        const [travados] = (await d.execute(
          sql`SELECT id, progress FROM plan_plans WHERE deleted_at IS NULL ORDER BY id FOR UPDATE`,
        )) as unknown as [{ id: number; progress: number }[]];
        planos = travados.map((p) => ({ id: Number(p.id), progress: Number(p.progress) }));
        await conferir(d);
        for (const m of mudam) {
          await registrarAuditoria(
            d,
            {
              acao: 'plan_progress_recalculated',
              entidade: 'plan_plans',
              entidadeId: m.id,
              detalhes: {
                antes: m.antes,
                depois: m.depois,
                itens: m.itens.map((i) => ({ id: i.id, antes: i.antes, depois: i.depois })),
                origem: 'apps/api/scripts/planejamento-recalcular.mjs',
              },
              usuarioId: null,
              modulo: 'planejamento',
              ip: '',
            },
            logDoScript,
          );
        }
      });
    } else {
      await conferir(db);
    }
  } catch (e) {
    // Só o código do erro: a mensagem do banco pode trazer valores das linhas.
    const codigo = (e as { code?: string }).code ?? (e instanceof Error ? e.name : 'erro');
    saida.erro(`Falhou, nada foi gravado: ${codigo}`);
    return 1;
  }

  const nPlanos = mudam.filter((m) => m.antes !== m.depois).length;
  saida.linha(
    `${planos.length} plano(s) conferido(s); ${nPlanos} mudam de progresso; ${nItens} item(ns) com filhos ` +
      `(objetivo, meta, ação com tarefas) mudam${aplicar ? ' — GRAVADO.' : ' (somente leitura: nada foi gravado).'}`,
  );
  for (const m of mudam) {
    if (m.antes !== m.depois) saida.linha(`   - plano ${m.id}: ${m.antes}% → ${m.depois}%`);
    for (const i of m.itens) {
      saida.linha(
        `   - item ${i.id} (${TIPOS[i.tipo] ?? i.tipo}) do plano ${m.id}: ${i.antes}% → ${i.depois}%`,
      );
    }
  }
  if (!aplicar && mudam.length > 0) saida.linha(`\nPara gravar: ${COMANDO} --aplicar`);
  return 0;
}

async function principal(argumentos: string[]): Promise<number> {
  const config = carregarConfig();
  const banco = criarBanco({
    ...(config.DB_SOCKET ? { socketPath: config.DB_SOCKET } : { host: config.DB_HOST, port: config.DB_PORT }),
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    connectionLimit: 2,
  });
  try {
    return await recalcularEmLote(banco.db, argumentos, {
      linha: (t) => process.stdout.write(`${t}\n`),
      erro: (t) => process.stderr.write(`${t}\n`),
    });
  } finally {
    await banco.encerrar();
  }
}

// Executado como comando (não quando um teste importa recalcularEmLote).
// O código de saída vai em process.exitCode, sem process.exit(): com a saída
// num socket (outro processo lendo, como o execFile), process.exit() cortava
// a lista no meio (achado da etapa Integrar, docs/porte-planejamento.md
// §16.7); assim o processo só termina depois de entregar tudo o que escreveu.
if (
  process.argv[1] &&
  /planejamento-recalcular\.(?:mjs|js)$|planejamentoRecalcular\.ts$/.test(process.argv[1])
) {
  principal(process.argv.slice(2)).then(
    (codigo) => {
      process.exitCode = codigo;
    },
    (e: unknown) => {
      process.stderr.write(`Falhou, nada foi gravado: ${(e as { code?: string }).code ?? 'erro'}\n`);
      process.exitCode = 1;
    },
  );
}
