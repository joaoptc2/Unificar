/**
 * Leitura e gravação da tabela settings como o Core\Settings do PHP
 * (core/src/Settings.php): valor NULO conta como ausente (quem lê cai no
 * padrão), vazio é vazio, e a gravação é um INSERT ... ON DUPLICATE KEY
 * UPDATE do valor. Os serviços do núcleo (intervalos do sino, e-mail, casca,
 * prazos da limpeza, executor das tarefas, registro de execução) leem daqui.
 */
import { inArray, like, or, sql } from 'drizzle-orm';
import { settings, type Db } from '@unificar/db';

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

/** Settings::set: grava (ou troca) o valor da chave. */
export async function gravarConfiguracao(db: Db, chave: string, valor: string | null): Promise<void> {
  await db.execute(
    sql`INSERT INTO settings (setting_key, setting_value) VALUES (${chave}, ${valor})
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
  );
}
