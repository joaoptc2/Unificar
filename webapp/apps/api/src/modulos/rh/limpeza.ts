/**
 * Passo `limpeza` da rotina do RH (docs/porte-rh.md RHA102–RHA107): o porte
 * do R/cron/cleanup.php, na mesma ordem e com as mesmas linhas de saída.
 *
 *  1. notificações lidas do módulo `rh` mais velhas que o prazo da limpeza
 *     do núcleo (Cleanup::dias('notifications'); desligada = nada apagado);
 *  2. marcas de aviso dos vencimentos RENOVADOS zeradas;
 *  3. envios do formulário público com mais de 30 dias;
 *  4. arquivos órfãos (U3): duas raízes (privada primeiro), pastas
 *     documents/certificates/resumes, referenciados = o nome final das 11
 *     colunas de arquivo; falha ao ler qualquer coluna suspende a varredura
 *     inteira; poupa arquivos com menos de 24 h; nome que o Upload não gera
 *     fica "na dúvida" e só é contado; pasta que existe e não se lê e
 *     arquivo que não sai são contados (o PHP calava) e a tarefa sai com
 *     erro (FalhaDaLimpezaRh, em tarefas.ts);
 *  5. cache expirado — no app o Redis expira as chaves sozinho (XR18), a
 *     linha sai com 0.
 *
 * A saída e o registro levam só contagens e nomes fixos (tabela.coluna da
 * suspensão), nunca nome de arquivo nem dado de pessoa; o erro do banco sai
 * só com o tipo (o PHP imprimia a mensagem da exceção).
 */
import { readdir, stat, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { sql } from 'drizzle-orm';
import { Nucleo, RH } from '@unificar/shared';
import type { Db } from '@unificar/db';
import type { Config } from '../../config';
import { lerConfiguracao } from '../../nucleo/settings';
import { agoraSaoPaulo } from '../../nucleo/datas';
import { raizesDaConfig } from '../../nucleo/arquivos';
import { afetadas, linhas } from './comum';

export interface OpcoesLimpezaRh {
  db: Db;
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>;
  simular: boolean;
  linha: (texto: string) => void;
  /** Para os testes: o "agora" da margem de 24 h (segundos desde 1970). */
  agoraSegundos?: number;
  /**
   * Os vencimentos que o passo `vencimentos` desta mesma rodada acabou de
   * avisar como próximos (XR121, PDR121): a marca `notified_at` deles não é
   * zerada junto com a `notified_expired_at` do vencido renovado — o PHP
   * zerava as duas e a rodada seguinte avisava de novo. A linha continua
   * contando como resetada (a mesma contagem do PHP).
   */
  avisadosNestaRodada?: readonly number[];
}

export interface ResultadoLimpezaRh {
  relatorio: RH.RelatorioLimpezaRh;
  /** Tipo do erro do banco que interrompeu o passo (null = terminou). */
  erro: string | null;
}

/** As duas raízes de arquivo do RH, privada primeiro (array_unique do PHP). */
export function raizesDoRh(config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>): string[] {
  const r = raizesDaConfig(config);
  const lista: string[] = [];
  if (r.storage) lista.push(join(r.storage, 'uploads', 'rh'));
  if (r.uploads) lista.push(join(r.uploads, 'rh'));
  return [...new Set(lista)];
}

interface Orfaos {
  removidos: number;
  duvida: number;
  suspensa: string | null;
  /** Pastas que existem mas não se leram (EACCES, EIO...): a varredura não aconteceu nelas. */
  semAcesso: number;
  /** Órfãos que não saíram (EACCES, EPERM, EROFS). */
  naoApagados: number;
}

/** O caminho não existe (ou não é pasta): o `is_dir` falso / o arquivo que já sumiu. */
function ausente(e: unknown): boolean {
  const codigo = (e as { code?: string }).code;
  return codigo === 'ENOENT' || codigo === 'ENOTDIR';
}

/** rh_cleanup_orphan_files (R/cron/cleanup.php:48-91). */
export async function limparOrfaosRh(
  db: Db,
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>,
  simular: boolean,
  agoraSegundos = Math.floor(Date.now() / 1000),
): Promise<Orfaos> {
  const r: Orfaos = { removidos: 0, duvida: 0, suspensa: null, semAcesso: 0, naoApagados: 0 };
  const referenciados = new Set<string>();
  for (const [tabela, coluna] of RH.COLUNAS_DE_ARQUIVO_RH) {
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT \`${coluna}\` AS v FROM \`${tabela}\` WHERE \`${coluna}\` IS NOT NULL AND \`${coluna}\` <> ''`,
        ),
      );
      for (const l of linhas<{ v: unknown }>(res)) referenciados.add(basename(String(l.v)));
    } catch {
      // Sem conferir todas as referências, qualquer apagamento é chute.
      r.suspensa = `${tabela}.${coluna}`;
      return r;
    }
  }
  const limite = agoraSegundos - RH.SEGUNDOS_PROTECAO_ORFAO;
  for (const sub of RH.PASTAS_DE_ORFAOS) {
    for (const raiz of raizesDoRh(config)) {
      const pasta = join(raiz, sub);
      let nomes: string[];
      try {
        // glob('*') do PHP: sem os ocultos, em ordem.
        nomes = (await readdir(pasta)).filter((n) => !n.startsWith('.')).sort();
      } catch (e) {
        // is_dir falso: nada a fazer nesta pasta. Outro erro (a pasta é do
        // usuário do PHP até o modo "sem PHP" do permissoes.sh) não é "pasta
        // vazia": conta, e a tarefa sai com erro em vez de dizer 0 removidos.
        if (!ausente(e)) r.semAcesso++;
        continue;
      }
      for (const nome of nomes) {
        const caminho = join(pasta, nome);
        let info;
        try {
          info = await stat(caminho);
        } catch {
          continue;
        }
        if (!info.isFile()) continue;
        if (Math.floor(info.mtimeMs / 1000) > limite) continue;
        if (referenciados.has(nome)) continue;
        if (!RH.NOME_DE_ENVIO_RH.test(nome)) {
          r.duvida++;
          continue;
        }
        if (simular) {
          r.removidos++;
          continue;
        }
        try {
          await unlink(caminho);
          r.removidos++;
        } catch (e) {
          // O @unlink do PHP calava qualquer falha. O arquivo que sumiu entre a
          // listagem e o unlink segue calado; o que ficou (EACCES, EPERM, EROFS
          // sem o complemento da unit) conta e não interrompe a varredura.
          if (!ausente(e)) r.naoApagados++;
        }
      }
    }
  }
  return r;
}

function tipoDoErro(e: unknown): string {
  const erro = e as { name?: string; code?: string; cause?: { code?: string } };
  const codigo = erro.code ?? erro.cause?.code;
  return codigo ? `${erro.name ?? 'Error'} ${codigo}` : (erro.name ?? 'Error');
}

/** O passo inteiro, com as linhas do cleanup.php. */
export async function limpezaRh(o: OpcoesLimpezaRh): Promise<ResultadoLimpezaRh> {
  const { db } = o;
  const rel: RH.RelatorioLimpezaRh = {
    notificacoesApagadas: 0,
    marcasDeVencimentoZeradas: 0,
    envioPublicoApagados: 0,
    orfaosRemovidos: 0,
    orfaosNaDuvida: 0,
    orfaosSuspensa: null,
    orfaosPastasSemAcesso: 0,
    orfaosNaoApagados: 0,
    cacheExpiradoApagado: 0,
  };
  const sim = o.simular ? ' (simulação)' : '';
  o.linha(`[${agoraSaoPaulo()}] [rh] Iniciando limpeza...${sim}`);
  try {
    // 1. Notificações do módulo lidas, com o prazo da Administração.
    const ligada = Nucleo.limpezaLigada(await lerConfiguracao(db, 'cleanup.enabled'));
    const dias = ligada
      ? Nucleo.prazoDoAlvo('notifications', await lerConfiguracao(db, Nucleo.chavePrazo('notifications')))
      : 0;
    if (dias > 0) {
      const onde = sql`module = 'rh' AND read_at IS NOT NULL AND created_at < DATE_SUB(NOW(), INTERVAL ${dias} DAY)`;
      rel.notificacoesApagadas = o.simular
        ? Number(
            linhas<{ n: number }>(
              await db.execute(sql`SELECT COUNT(*) AS n FROM notifications WHERE ${onde}`),
            )[0]?.n ?? 0,
          )
        : afetadas(await db.execute(sql`DELETE FROM notifications WHERE ${onde}`));
      o.linha(`  Notificações antigas removidas: ${rel.notificacoesApagadas}`);
    } else {
      o.linha('  Notificações antigas: limpeza desligada na Administração, nada removido');
    }

    // 2. Só o vencimento RENOVADO perde a marca (R/cron/cleanup.php:122-131).
    const renovado = sql`(notified_expired_at IS NOT NULL AND expiry_date > CURDATE())
         OR (notified_at IS NOT NULL AND expiry_date > DATE_ADD(CURDATE(), INTERVAL COALESCE(alert_days, 30) DAY))`;
    rel.marcasDeVencimentoZeradas = o.simular
      ? Number(
          linhas<{ n: number }>(
            await db.execute(sql`SELECT COUNT(*) AS n FROM rh_expirations WHERE ${renovado}`),
          )[0]?.n ?? 0,
        )
      : afetadas(
          await db.execute(
            sql`UPDATE rh_expirations SET notified_at = ${
              o.avisadosNestaRodada && o.avisadosNestaRodada.length > 0
                ? sql`CASE WHEN id IN (${sql.join(
                    o.avisadosNestaRodada.map((i) => sql`${i}`),
                    sql`, `,
                  )}) THEN notified_at ELSE NULL END`
                : sql`NULL`
            }, notified_expired_at = NULL WHERE ${renovado}`,
          ),
        );
    o.linha(`  Flags de vencimento resetadas: ${rel.marcasDeVencimentoZeradas}`);

    // 3. Rate-limit do formulário público com mais de 30 dias.
    const velho = sql`submitted_at < DATE_SUB(NOW(), INTERVAL ${RH.DIAS_ENVIO_PUBLICO} DAY)`;
    rel.envioPublicoApagados = o.simular
      ? Number(
          linhas<{ n: number }>(
            await db.execute(sql`SELECT COUNT(*) AS n FROM rh_public_submissions WHERE ${velho}`),
          )[0]?.n ?? 0,
        )
      : afetadas(await db.execute(sql`DELETE FROM rh_public_submissions WHERE ${velho}`));
    o.linha(`  Registros de rate-limit removidos: ${rel.envioPublicoApagados}`);

    // 4. Arquivos órfãos.
    const orfaos = await limparOrfaosRh(db, o.config, o.simular, o.agoraSegundos);
    if (orfaos.suspensa !== null) {
      rel.orfaosSuspensa = 'leitura_do_banco';
      o.linha(
        `  Arquivos órfãos: limpeza de órfãos suspensa — não foi possível ler ${orfaos.suspensa}; nada foi apagado`,
      );
    } else {
      rel.orfaosRemovidos = orfaos.removidos;
      rel.orfaosNaDuvida = orfaos.duvida;
      rel.orfaosPastasSemAcesso = orfaos.semAcesso;
      rel.orfaosNaoApagados = orfaos.naoApagados;
      o.linha(`  Arquivos órfãos removidos: ${orfaos.removidos}`);
      if (orfaos.duvida > 0) {
        o.linha(
          `  Sem referência, mantido(s) na dúvida (nome que o upload do RH não gera): ${orfaos.duvida}`,
        );
      }
      if (orfaos.semAcesso > 0 || orfaos.naoApagados > 0) {
        // Só contagens: nem a pasta nem o nome do arquivo vão para o journal.
        o.linha(
          `  Arquivos órfãos: ${orfaos.semAcesso} pasta(s) sem acesso e ${orfaos.naoApagados} arquivo(s) que não saíram — confira o dono das pastas do RH e o complemento da unit`,
        );
      }
    }

    // 5. Cache expirado: o Redis apaga as chaves vencidas sozinho (XR18).
    o.linha(`  Entradas de cache expiradas removidas: ${rel.cacheExpiradoApagado}`);

    o.linha(`[${agoraSaoPaulo()}] [rh] Limpeza concluída.`);
    return { relatorio: rel, erro: null };
  } catch (e) {
    const tipo = tipoDoErro(e);
    o.linha(`[ERRO] ${tipo}`);
    return { relatorio: rel, erro: tipo };
  }
}
