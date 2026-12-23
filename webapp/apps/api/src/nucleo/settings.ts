/**
 * Leitura e gravação da tabela settings como o Core\Settings do PHP
 * (core/src/Settings.php): valor NULO conta como ausente (quem lê cai no
 * padrão), vazio é vazio, e a gravação é um INSERT ... ON DUPLICATE KEY
 * UPDATE do valor. Os serviços do núcleo (intervalos do sino, e-mail, casca,
 * prazos da limpeza, executor das tarefas, registro de execução) leem daqui.
 *
 * Gravação em produção (DB_CONFIGURACOES_PELA_VISAO=1,
 * deploy/vps/webapp/webapp.env.modelo): o usuário do MariaDB do Node não tem
 * INSERT nem UPDATE em settings. As chaves que o Node grava (o registro de
 * execução das tarefas, tarefas.<nome>.ultima_execucao, e as marcas da
 * limpeza, cleanup.last_run_at e cleanup.last_run_count) passam pela visão
 * unificar_webapp_configuracoes (deploy/vps/mariadb/webapp-visoes.sql), que
 * só enxerga essas chaves e recusa (CHECK OPTION) qualquer outra: quem
 * tivesse SQL no Node não troca o servidor de e-mail, a época da sessão nem
 * a marca do portal. Fora de produção (testes e desenvolvimento, com o root
 * do banco local), a mesma gravação vai direto em settings; o caminho da
 * visão é exercitado em test/integracao/usuario-do-banco.test.ts e no ensaio
 * local do VPS.
 */
import { inArray, like, or, sql } from 'drizzle-orm';
import { settings, type Db } from '@unificar/db';
import type { Config } from '../config';

export const VISAO_DE_CONFIGURACOES = 'unificar_webapp_configuracoes';

/** A tabela (ou visão) em que o Node grava as chaves dele. */
export function tabelaDeConfiguracoes(config: Pick<Config, 'DB_CONFIGURACOES_PELA_VISAO'>): string {
  return config.DB_CONFIGURACOES_PELA_VISAO ? VISAO_DE_CONFIGURACOES : 'settings';
}

/** Os valores das chaves pedidas; ausente ou nulo → undefined (o `?? padrão` do PHP). */
export async function lerConfiguracoes(db: Db, chaves: readonly string[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  if (chaves.length === 0) return mapa;
  const linhas = await db
    .select({ k: settings.settingKey, v: settings.settingValue })
    .from(settings)
    .where(inArray(settings.settingKey, [...chaves]));
  for (const l of linhas) if (l.v !== null) mapa.set(l.k, l.v);
  return mapa;
}

/** As chaves que começam por um prefixo (ex.: 'mail.layout.'), sem as nulas. */
export async function lerConfiguracoesComPrefixo(
  db: Db,
  ...prefixos: string[]
): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  if (prefixos.length === 0) return mapa;
  const linhas = await db
    .select({ k: settings.settingKey, v: settings.settingValue })
    .from(settings)
    .where(or(...prefixos.map((p) => like(settings.settingKey, `${p.replace(/[\\%_]/g, '\\$&')}%`))));
  for (const l of linhas) if (l.v !== null) mapa.set(l.k, l.v);
  return mapa;
}

/** Uma chave só (ausente ou nula → undefined). */
export async function lerConfiguracao(db: Db, chave: string): Promise<string | undefined> {
  return (await lerConfiguracoes(db, [chave])).get(chave);
}

/**
 * Settings::set: grava (ou troca) o valor da chave — em settings ou, em
 * produção, pela visão (tabelaDeConfiguracoes).
 */
export async function gravarConfiguracao(
  db: Db,
  chave: string,
  valor: string | null,
  tabela: string = 'settings',
): Promise<void> {
  if (tabela !== 'settings' && tabela !== VISAO_DE_CONFIGURACOES) {
    throw new Error(`tabela de configurações inesperada: ${tabela}`);
  }
  await db.execute(
    sql`INSERT INTO ${sql.identifier(tabela)} (setting_key, setting_value) VALUES (${chave}, ${valor})
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
  );
}

/**
 * Settings::delete: apaga chaves (a chave some e quem lê cai no padrão) — em
 * settings ou, em produção, pela visão (tabelaDeConfiguracoes): pela visão,
 * só as chaves que ela enxerga são apagadas. `chaves` são nomes exatos; com
 * `prefixo`, todas as que começam por ele (ex.: 'mail.layout.').
 */
export async function apagarConfiguracoes(
  db: Db,
  alvo: { chaves: readonly string[] } | { prefixo: string },
  tabela: string = 'settings',
): Promise<void> {
  if (tabela !== 'settings' && tabela !== VISAO_DE_CONFIGURACOES) {
    throw new Error(`tabela de configurações inesperada: ${tabela}`);
  }
  if ('chaves' in alvo) {
    if (alvo.chaves.length === 0) return;
    await db.execute(
      sql`DELETE FROM ${sql.identifier(tabela)} WHERE setting_key IN (${sql.join(
        alvo.chaves.map((k) => sql`${k}`),
        sql`, `,
      )})`,
    );
    return;
  }
  if (alvo.prefixo === '') throw new Error('prefixo vazio apagaria todas as chaves');
  await db.execute(
    sql`DELETE FROM ${sql.identifier(tabela)} WHERE setting_key LIKE ${`${alvo.prefixo.replace(/[\\%_]/g, '\\$&')}%`}`,
  );
}
