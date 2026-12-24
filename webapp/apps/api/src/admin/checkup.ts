/**
 * Checkup do sistema, reescrito para o VPS (docs/porte-administracao.md
 * AD103, AD104; XA25): banco, Node e serviços, pastas, segurança, rotinas e
 * e-mail, backup. Só LEITURA: nada aqui grava. Nenhuma mensagem crua de
 * erro do banco aparece — só a classe e o código (AD104); cada item que não
 * está ok traz o que fazer.
 */
import { constants } from 'node:fs';
import { access, readFile, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { sql, is } from 'drizzle-orm';
import { getTableConfig, MySqlTable } from 'drizzle-orm/mysql-core';
import type { Redis } from 'ioredis';
import { schema, type Db } from '@unificar/db';
import { Administracao, Nucleo } from '@unificar/shared';
import type { Config } from '../config';
import { agoraSaoPaulo } from '../nucleo/datas';
import { configDoEmail } from '../nucleo/email/config';
import { estatisticaDaFila } from '../nucleo/email/fila';
import type { ModuloDefinido } from '../nucleo/modulos';
import { lerConfiguracao, lerConfiguracoes } from '../nucleo/settings';
import { listarTarefas } from '../nucleo/tarefas/executor';
import { horasEntre, statusDoBackup } from './backup';
import { estadoDasMigracoes } from './migracoes';

const A = Administracao;
type Item = Administracao.ItemVerificacao;
type Grupo = Administracao.GrupoCheckup;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

const item = (nivel: Item['nivel'], titulo: string, detalhe: string, acao?: string): Item =>
  acao !== undefined && nivel !== 'ok' && nivel !== 'info'
    ? { nivel, titulo, detalhe, acao }
    : { nivel, titulo, detalhe };

/** Erro de uma verificação: só a classe e o código, nunca a mensagem (AD104). */
function falhaDaVerificacao(titulo: string, e: unknown): Item {
  const erro = e as { name?: string; code?: string; cause?: { code?: string } };
  return item(
    'aviso',
    titulo,
    `Não foi possível verificar (${erro.name ?? 'Error'}${erro.code || erro.cause?.code ? ` ${erro.code ?? erro.cause?.code}` : ''}).`,
    'Repita o checkup; se persistir, veja o journal da API no servidor.',
  );
}

async function verificar(titulo: string, f: () => Promise<Item | Item[]>): Promise<Item[]> {
  try {
    const r = await f();
    return Array.isArray(r) ? r : [r];
  } catch (e) {
    return [falhaDaVerificacao(titulo, e)];
  }
}

/** As tabelas do schema Drizzle do app (o que o schema-confere confere). */
export function tabelasDoSchema(): string[] {
  const nomes = new Set<string>();
  for (const v of Object.values(schema)) {
    if (is(v, MySqlTable)) nomes.add(getTableConfig(v).name);
  }
  return [...nomes].sort();
}

/**
 * Tabelas do schema Drizzle que o usuário do banco do Node ainda não enxerga
 * em produção: as linhas com "-" de deploy/vps/mariadb/webapp-privilegios.txt
 * (o teste usuario-do-banco.test.ts confere que esta lista é igual à de lá).
 * O information_schema só mostra a esse usuário as tabelas com algum
 * privilégio, então o checkup não as procura — senão acusaria "Faltam ...
 * tabela(s)" e mandaria aplicar migrações que não faltam (revisão da junção
 * da etapa 3, rev3-02). brand_themes: os privilégios entram com a Aparência do
 * app na etapa 11 (porte-aparencia.md §3.8); rh_*: com a etapa Publicar do RH.
 */
export const TABELAS_FORA_DO_NODE: readonly string[] = [
  'brand_themes',
  // RH, parte (a): o schema entra na especificação (porte-rh.md §10) e os
  // privilégios, na etapa Publicar da parte (porte-rh.md §8).
  'rh_departments',
  'rh_digital_signatures',
  'rh_employee_compliments',
  'rh_employee_dependents',
  'rh_employee_documents',
  'rh_employee_records',
  'rh_employee_scores',
  'rh_employees',
  'rh_expirations',
  'rh_job_positions',
  'rh_medical_certificates',
  'rh_salary_history',
  'rh_schedules',
  'rh_training_catalog',
  'rh_training_records',
  'rh_user_profile',
  'rh_warnings',
];

/** As tabelas que o checkup procura: as do schema, menos as que o Node não enxerga. */
export function tabelasEsperadas(): string[] {
  return tabelasDoSchema().filter((t) => !TABELAS_FORA_DO_NODE.includes(t));
}

/** O intervalo de uma agenda OnCalendar das tarefas, em horas (para a idade "2× a agenda"). */
export function horasDaAgenda(agenda: string): number {
  const m = /^\*:0\/(\d+)$/.exec(agenda);
  if (m) return Number(m[1]) / 60;
  return 24;
}

export interface DependenciasCheckup {
  db: Db;
  redis: Redis;
  config: Config;
  modulos: readonly ModuloDefinido[];
}

async function banco(d: DependenciasCheckup): Promise<Item[]> {
  const { db, config } = d;
  const itens: Item[] = [];
  itens.push(
    ...(await verificar('Servidor de banco', async () => {
      const [v] = linhas<{ v: string }>(await db.execute(sql`SELECT VERSION() AS v`));
      return item('info', 'Servidor de banco', v?.v ?? '');
    })),
  );
  itens.push(
    ...(await verificar('Atualizações de banco', async () => {
      const e = await estadoDasMigracoes(db, config.MIGRACOES_DIR);
      if (!e.pastaEncontrada) {
        return item(
          'aviso',
          'Atualizações de banco',
          'A pasta sql/migrations da versão publicada não foi encontrada: não dá para afirmar que tudo foi aplicado.',
          'Confira MIGRACOES_DIR no webapp.env (a pasta sql/migrations da versão publicada).',
        );
      }
      return e.pendentes > 0
        ? item(
            'erro',
            'Atualizações de banco',
            `${e.pendentes} atualização(ões) pendente(s).`,
            `Rode no servidor: ${A.COMANDO_APLICAR}`,
          )
        : item('ok', 'Atualizações de banco', `Todas as ${e.arquivos.length} aplicadas.`);
    })),
  );
  itens.push(
    ...(await verificar('Tabelas esperadas', async () => {
      const esperadas = tabelasEsperadas();
      const existentes = new Set(
        linhas<{ n: string }>(
          await db.execute(
            sql`SELECT table_name AS n FROM information_schema.tables WHERE table_schema = DATABASE()`,
          ),
        ).map((l) => l.n),
      );
      const faltam = esperadas.filter((t) => !existentes.has(t));
      return faltam.length === 0
        ? item('ok', 'Tabelas esperadas', `${esperadas.length} tabelas do app presentes.`)
        : item(
            'erro',
            'Tabelas esperadas',
            `Faltam ${faltam.length} tabela(s): ${faltam.join(', ')}.`,
            `Aplique as atualizações de banco (${A.COMANDO_APLICAR}).`,
          );
    })),
  );
  itens.push(
    ...(await verificar('Motor e codificação', async () => {
      const [r] = linhas<{ fora_innodb: number; fora_utf8: number; bytes: number }>(
        await db.execute(sql`
          SELECT SUM(engine <> 'InnoDB') AS fora_innodb,
                 SUM(table_collation NOT LIKE 'utf8mb4%') AS fora_utf8,
                 SUM(data_length + index_length) AS bytes
            FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`),
      );
      const foraInno = Number(r?.fora_innodb ?? 0);
      const foraUtf8 = Number(r?.fora_utf8 ?? 0);
      return [
        foraInno === 0
          ? item('ok', 'Motor InnoDB', 'Todas as tabelas em InnoDB.')
          : item(
              'aviso',
              'Motor InnoDB',
              `${foraInno} tabela(s) fora do InnoDB.`,
              'Converta para InnoDB (ALTER TABLE ... ENGINE=InnoDB) numa janela de manutenção.',
            ),
        foraUtf8 === 0
          ? item('ok', 'Codificação utf8mb4', 'Todas as tabelas em utf8mb4.')
          : item(
              'aviso',
              'Codificação utf8mb4',
              `${foraUtf8} tabela(s) fora do utf8mb4.`,
              'Converta para utf8mb4 numa janela de manutenção.',
            ),
        item('info', 'Tamanho do banco', `${(Number(r?.bytes ?? 0) / 1048576).toFixed(1)} MB`),
      ];
    })),
  );
  itens.push(
    ...(await verificar('Configuração da conexão', async () => {
      const [r] = linhas<{ pacote: number; fuso: string }>(
        await db.execute(
          sql`SELECT @@max_allowed_packet AS pacote, TIME_FORMAT(TIMEDIFF(NOW(), UTC_TIMESTAMP()), '%H:%i') AS fuso`,
        ),
      );
      const pacote = Number(r?.pacote ?? 0);
      const fuso = String(r?.fuso ?? '');
      return [
        pacote >= 16 * 1048576
          ? item('ok', 'max_allowed_packet', `${Math.round(pacote / 1048576)} MB`)
          : item(
              'aviso',
              'max_allowed_packet',
              `${Math.round(pacote / 1048576)} MB (menos de 16 MB).`,
              'Ajuste max_allowed_packet para 16M ou mais no MariaDB.',
            ),
        fuso === '-03:00'
          ? item('ok', 'Fuso da conexão', '-03:00')
          : item(
              'aviso',
              'Fuso da conexão',
              fuso,
              'A conexão do app deve usar -03:00 (packages/db/src/conexao.ts).',
            ),
      ];
    })),
  );
  return itens;
}

async function node(d: DependenciasCheckup): Promise<Item[]> {
  const itens: Item[] = [
    item(
      'info',
      'Node',
      `${process.version}${d.config.UNIFICAR_VERSAO ? ` · versão publicada ${d.config.UNIFICAR_VERSAO}` : ''}`,
    ),
  ];
  itens.push(
    ...(await verificar('Redis', async () => {
      const r = await d.redis.ping();
      return r === 'PONG'
        ? item('ok', 'Redis', 'Responde.')
        : item(
            'erro',
            'Redis',
            'Não respondeu como esperado.',
            'Confira o serviço redis-server no servidor.',
          );
    })),
  );
  const mem = process.memoryUsage();
  itens.push(item('info', 'Memória do processo', `${Math.round(mem.rss / 1048576)} MB em uso`));
  itens.push(item('info', 'Gerador de PDF', 'Verificado sob demanda em /healthz/pdf (abre o Chromium).'));
  return itens;
}

async function arquivos(d: DependenciasCheckup): Promise<Item[]> {
  const raiz = d.config.UPLOADS_DIR;
  if (!raiz) {
    return [
      item(
        'aviso',
        'Pasta de uploads',
        'UPLOADS_DIR não configurado: imagens dos layouts e arquivos dos documentos não gravam.',
        'Defina UPLOADS_DIR no webapp.env.',
      ),
    ];
  }
  const itens: Item[] = [];
  for (const sub of ['layouts', 'documentos']) {
    const caminho = join(raiz, sub);
    itens.push(
      ...(await verificar(`uploads/${sub}`, async () => {
        try {
          await access(caminho, constants.W_OK);
          return item('ok', `uploads/${sub}`, 'Existe e o app grava.');
        } catch (e) {
          const codigo = (e as { code?: string }).code ?? 'erro';
          return item(
            'erro',
            `uploads/${sub}`,
            `Sem gravação (${codigo}).`,
            'Rode deploy/vps/permissoes.sh no servidor.',
          );
        }
      })),
    );
  }
  itens.push(
    ...(await verificar('Espaço em disco', async () => {
      const s = await statfs(raiz);
      const livre = (Number(s.bavail) / Number(s.blocks)) * 100;
      const detalhe = `${livre.toFixed(1)}% livre na partição dos uploads.`;
      const L = A.LIMITES_CHECKUP;
      if (livre < L.discoErroPct)
        return item('erro', 'Espaço em disco', detalhe, 'Libere espaço no disco do servidor.');
      if (livre < L.discoAvisoPct)
        return item('aviso', 'Espaço em disco', detalhe, 'Planeje liberar espaço no disco.');
      return item('ok', 'Espaço em disco', detalhe);
    })),
  );
  return itens;
}

async function seguranca(d: DependenciasCheckup): Promise<Item[]> {
  const { db, config } = d;
  const itens: Item[] = [
    config.APP_URL.startsWith('https://')
      ? item('ok', 'Endereço em https', config.origem)
      : item(
          'aviso',
          'Endereço em https',
          `${config.origem} (sem https).`,
          'Em produção o APP_URL precisa ser https.',
        ),
    item('ok', 'Segredo da sessão', 'Configurado (32 caracteres ou mais).'),
  ];
  itens.push(
    ...(await verificar('Chave do aplicativo', async () => {
      const e = await configDoEmail(db, config);
      if (e.senhaIlegivel) {
        return item(
          'erro',
          'Chave do aplicativo',
          'A senha do e-mail guardada não abre com o APP_KEY.',
          'Coloque no APP_KEY o valor exato da app.key do PHP, ou digite a senha de novo em Administração > E-mail.',
        );
      }
      return item(
        'ok',
        'Chave do aplicativo',
        config.APP_KEY !== '' ? 'Configurada.' : 'Nenhuma senha guardada depende dela.',
      );
    })),
  );
  itens.push(
    ...(await verificar('Administradores ativos', async () => {
      const [r] = linhas<{ n: number }>(
        await db.execute(sql`SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND active = 1`),
      );
      const n = Number(r?.n ?? 0);
      if (n === 0)
        return item(
          'erro',
          'Administradores ativos',
          'Nenhum.',
          'Promova um administrador pelo comando do servidor (unificar-contas promover).',
        );
      if (n > A.LIMITES_CHECKUP.adminsAviso) {
        return item(
          'aviso',
          'Administradores ativos',
          `${n} contas.`,
          'Revise quem precisa mesmo ser administrador global.',
        );
      }
      return item('ok', 'Administradores ativos', `${n} conta(s).`);
    })),
  );
  if (config.SMOKE_ESTADO !== '') {
    itens.push(
      ...(await verificar('Exposição das pastas', async () => {
        const bruto = JSON.parse(await readFile(config.SMOKE_ESTADO, 'utf8')) as {
          fim?: string;
          ok?: boolean;
        };
        return bruto.ok === true
          ? item(
              'ok',
              'Exposição das pastas',
              `Último smoke-test em ${String(bruto.fim ?? '')}: nada exposto.`,
            )
          : item(
              'erro',
              'Exposição das pastas',
              `Último smoke-test em ${String(bruto.fim ?? '')} acusou problema.`,
              'Veja a saída do smoke-test --raiz no journal.',
            );
      })),
    );
  }
  return itens;
}

async function rotinas(d: DependenciasCheckup): Promise<Item[]> {
  const { db, config } = d;
  const itens: Item[] = [];
  const executor = ((await lerConfiguracao(db, Nucleo.CHAVE_EXECUTOR)) ?? '').trim().toLowerCase();
  itens.push(
    executor === Nucleo.EXECUTOR_NODE
      ? item('ok', 'Executor das rotinas', 'node')
      : item(
          'aviso',
          'Executor das rotinas',
          executor === '' ? 'não definido' : executor,
          'No dia da virada, settings cron.executor = node (plano §8.5).',
        ),
  );
  const tarefas = listarTarefas(d.modulos);
  const registros = await lerConfiguracoes(
    db,
    tarefas.map((t) => Nucleo.chaveExecucao(t.nome)),
  );
  const agora = agoraSaoPaulo();
  for (const t of tarefas) {
    const bruto = registros.get(Nucleo.chaveExecucao(t.nome));
    const titulo = `Rotina ${t.nome}`;
    if (!bruto) {
      itens.push(
        item(
          'aviso',
          titulo,
          'Nunca executou pelo Node.',
          'Confira o timer unificar-tarefa@' + t.nome + '.timer.',
        ),
      );
      continue;
    }
    const r = Nucleo.RegistroExecucao.safeParse(JSON.parse(bruto));
    if (!r.success) {
      itens.push(item('aviso', titulo, 'Registro ilegível.', 'Rode a tarefa de novo.'));
      continue;
    }
    const idade = horasEntre(r.data.fim, agora);
    const detalhe = `Última em ${r.data.fim} (${r.data.situacao}).`;
    if (r.data.situacao !== 'ok') {
      itens.push(item('erro', titulo, detalhe, `Veja o journal: journalctl -u unificar-tarefa@${t.nome}.`));
    } else if (idade > 2 * horasDaAgenda(t.agenda)) {
      itens.push(
        item('aviso', titulo, `${detalhe} Atrasada.`, `Confira o timer unificar-tarefa@${t.nome}.timer.`),
      );
    } else {
      itens.push(item('ok', titulo, detalhe));
    }
  }
  itens.push(
    ...(await verificar('Envio de e-mail', async () => {
      const e = await configDoEmail(db, config);
      return e.campos.enabled === '1'
        ? item('ok', 'Envio de e-mail', `Ligado${e.campos.host ? ` · ${e.campos.host}` : ''}.`)
        : item(
            'aviso',
            'Envio de e-mail',
            'Desligado: comunicados e avisos ficam na fila.',
            'Ligue em Administração > E-mail.',
          );
    })),
  );
  itens.push(
    ...(await verificar('Fila de e-mail', async () => {
      const e = await estatisticaDaFila(db);
      const [p] = linhas<{ n: number }>(
        await db.execute(
          sql`SELECT COUNT(*) AS n FROM mail_queue WHERE status = 'pending' AND created_at < (NOW() - INTERVAL ${A.LIMITES_CHECKUP.filaParadaHoras} HOUR)`,
        ),
      );
      const paradas = Number(p?.n ?? 0);
      const r: Item[] = [
        e.falhas > 0
          ? item(
              'aviso',
              'Fila de e-mail',
              `${e.pendentes} pendente(s), ${e.falhas} com falha.`,
              'Veja Administração > E-mail > Fila.',
            )
          : item('ok', 'Fila de e-mail', `${e.pendentes} pendente(s).`),
      ];
      if (paradas > 0) {
        r.push(
          item(
            'erro',
            'Mensagens paradas há mais de um dia',
            `${paradas} mensagem(ns).`,
            'Veja o diagnóstico em Administração > E-mail.',
          ),
        );
      }
      return r;
    })),
  );
  itens.push(
    ...(await verificar('Notificações não lidas', async () => {
      const [r] = linhas<{ n: number }>(
        await db.execute(sql`SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NULL`),
      );
      return item('info', 'Notificações não lidas', String(Number(r?.n ?? 0)));
    })),
  );
  return itens;
}

async function backup(d: DependenciasCheckup): Promise<Item[]> {
  const s = await statusDoBackup(d.config.BACKUP_ESTADO);
  if (!s.registrado || !s.estado?.backup) {
    return [
      item(
        'erro',
        'Último backup',
        A.MENSAGENS_ADMINISTRACAO.semBackupRegistrado,
        'Confira o timer unificar-backup.timer e BACKUP_ESTADO no webapp.env.',
      ),
    ];
  }
  const b = s.estado.backup;
  const itens: Item[] = [
    item(
      s.nivel,
      'Último backup',
      `${b.fim} (há ${s.idadeHoras} h) · snapshot ${b.snapshot.slice(0, 8)} · banco ${(b.bytesBanco / 1048576).toFixed(1)} MB`,
      'Veja o journal do unificar-backup.service.',
    ),
  ];
  const c = s.estado.conferencia;
  itens.push(
    c
      ? item(
          c.ok ? 'ok' : 'erro',
          'Conferência do backup',
          `restic check em ${c.fim}: ${c.ok ? 'ok' : 'falhou'}.`,
          'Veja o journal do unificar-restic-check.service.',
        )
      : item(
          'aviso',
          'Conferência do backup',
          'Nenhuma conferência registrada.',
          'Rode deploy/vps/backup.sh --conferir.',
        ),
  );
  const en = s.estado.ensaio;
  itens.push(
    en
      ? item(
          en.ok ? 'ok' : 'erro',
          'Ensaio de restauração',
          `${en.fim}: ${en.ok ? 'ok' : 'falhou'} (${en.segundos} s).`,
          'Repita o deploy/vps/restaurar-ensaio.sh.',
        )
      : item(
          'aviso',
          'Ensaio de restauração',
          'Nenhum ensaio registrado.',
          'Rode deploy/vps/restaurar-ensaio.sh.',
        ),
  );
  return itens;
}

export async function checkup(d: DependenciasCheckup): Promise<Administracao.Checkup> {
  const grupos: { chave: Grupo; itens: Item[] }[] = [
    { chave: 'banco', itens: await banco(d) },
    { chave: 'node', itens: await node(d) },
    { chave: 'arquivos', itens: await arquivos(d) },
    { chave: 'seguranca', itens: await seguranca(d) },
    { chave: 'rotinas', itens: await rotinas(d) },
    { chave: 'backup', itens: await backup(d) },
  ];
  return { grupos, verificadoEm: agoraSaoPaulo() };
}
