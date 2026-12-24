/**
 * Acessos padrão das contas criadas pelo login do Moodle (AD118; decisão DA3
 * de docs/porte-administracao.md, padrão a confirmar pelo dono) NOS DOIS
 * LADOS, numa CÓPIA do banco de testes:
 *
 *  - PHP: o laço da criação da conta (N/Auth.php:285-287) grava, para cada
 *    `módulo => nível` de moodle.default_access, a linha de
 *    user_module_access por Core\Access::set(id, módulo, nível, null); o
 *    efeito em micropermissões só existe depois do
 *    scripts/migrate_role_grants.php (Perms::setUserGrants com o preset
 *    expandido, só para quem não tem concessão no módulo) — os dois rodam de
 *    verdade aqui;
 *  - app: lerAcessosPadrao("slug:preset,...") e acessosPadraoDoMoodle, que a
 *    entrada pelo Moodle chama na transação da criação da conta.
 *
 * Conta gêmea por caso: uma conta para cada preset de cada módulo do
 * catálogo e uma com um preset de cada módulo que tem presets. Depois se
 * comparam as concessões individuais (módulo, chave, allowed, granted_by) de
 * cada par. É o "mesmo efeito de moodle.default_access de hoje, expresso em
 * micropermissões" que a decisão pede.
 *
 * E a divergência XA35 (defeito PDA23 do PHP): user_module_access tem chave
 * estrangeira para modules(slug), e os módulos sem SQL próprio (enfermagem,
 * meu) só ganham linha em modules quando alguém abre Administração >
 * Módulos (AD49). Antes disso, um nível desses módulos em
 * moodle.default_access derruba o laço do PHP (erro 1452) no primeiro login
 * da conta; permission_grants não tem essa chave, e o app grava.
 */
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CATALOGO, presetsDoModulo, SLUGS } from '@unificar/shared';
import { acessosPadraoDoMoodle, lerAcessosPadrao } from '../../src/nucleo/acessosPadrao';
import { apagarBanco, bancoDaCopia, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const HARNESS = resolve(__dirname, 'php/administracao.php');
const COPIA = nomeDaCopia('acpadrao');
const P = 'adm3ap_';

interface Caso {
  nome: string;
  /** moodle.default_access do PHP: módulo => nível. */
  mapa: Record<string, string>;
}

function casos(): Caso[] {
  const lista: Caso[] = [];
  const umDeCada: Record<string, string> = {};
  for (const slug of SLUGS) {
    const presets = Object.keys(presetsDoModulo(slug));
    for (const preset of presets) lista.push({ nome: `${slug}:${preset}`, mapa: { [slug]: preset } });
    // O último preset de cada módulo (em geral o mais amplo) no caso combinado.
    if (presets.length > 0) umDeCada[slug] = presets[presets.length - 1]!;
  }
  lista.push({ nome: 'um preset de cada módulo', mapa: umDeCada });
  return lista;
}

type Linha = { module_slug: string; perm_key: string; allowed: number; granted_by: number | null };

describe('acessos padrão do Moodle (AD118, DA3): Access::set + migrate_role_grants.php × o app', () => {
  beforeAll(() => {
    copiarBanco(COPIA);
  }, 120_000);

  afterAll(() => {
    apagarBanco(COPIA);
  });

  /** Conta como o Auth cria a do Moodle: sem senha local, auth_source moodle. */
  async function criar(db: ReturnType<typeof bancoDaCopia>['db'], usuario: string): Promise<number> {
    await db.execute(sql`
      INSERT INTO users (name, username, email, password_hash, is_admin, active, auth_source)
      VALUES (${`Conta ${usuario}`}, ${usuario}, ${`${usuario}@example.com`}, NULL, 0, 1, 'moodle')`);
    const [l] = (
      (await db.execute(sql`SELECT id FROM users WHERE username = ${usuario}`)) as unknown as [
        { id: number }[],
      ]
    )[0];
    return Number(l!.id);
  }

  /** O laço do Auth no PHP: { ok } ou o código do erro do MariaDB. */
  function harness(contas: { id: number; mapa: Record<string, string> }[]): { ok: boolean; erro?: number } {
    const r = spawnSync(process.env.PHP_BIN ?? 'php', [HARNESS], {
      input: JSON.stringify({ consultas: [{ tipo: 'acessosPadraoMoodle', contas }] }),
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: COPIA },
    });
    expect(r.status, r.stderr).toBe(0);
    return (JSON.parse(r.stdout) as { resultados: { ok: boolean; erro?: number }[] }).resultados[0]!;
  }

  it('XA35/PDA23: módulo ainda sem linha em modules — o laço do PHP cai (chave estrangeira), o app grava', async () => {
    const banco = bancoDaCopia(COPIA);
    try {
      const db = banco.db;
      const comLinha = (
        (await db.execute(sql`SELECT slug FROM modules`)) as unknown as [{ slug: string }[]]
      )[0].map((l) => l.slug);
      // Um módulo do catálogo cujo preset grava algo (no módulo 'todos' o
      // preset completo não grava nada: herança), de preferência um que já
      // está sem linha em modules — o banco recém-instalado não tem a de
      // enfermagem nem a de meu.
      const candidatos = SLUGS.filter(
        (s) => !CATALOGO[s].todos && Object.keys(presetsDoModulo(s)).length > 0,
      );
      const alvo = candidatos.find((s) => !comLinha.includes(s)) ?? candidatos[0];
      expect(alvo, 'algum módulo do catálogo com preset').toBeTruthy();
      // Outro teste pode ter aberto Administração > Módulos no banco de testes
      // antes da cópia (o GET do PHP insere as linhas que faltam, AD49): na
      // cópia, a linha sai, como no banco instalado.
      await db.execute(sql`DELETE FROM modules WHERE slug = ${alvo!}`);
      const preset = Object.keys(presetsDoModulo(alvo!))[0]!;
      const idPhp = await criar(db, `${P}pda23php`);
      const idApp = await criar(db, `${P}pda23app`);
      // 1452: Cannot add or update a child row (fk_uma_module).
      expect(harness([{ id: idPhp, mapa: { [alvo!]: preset } }])).toEqual({ ok: false, erro: 1452 });
      const [n] = (
        (await db.execute(
          sql`SELECT COUNT(*) AS n FROM user_module_access WHERE user_id = ${idPhp}`,
        )) as unknown as [{ n: number }[]]
      )[0];
      expect(Number(n!.n)).toBe(0);
      const gravadas = await acessosPadraoDoMoodle(db, idApp, lerAcessosPadrao(`${alvo}:${preset}`));
      expect(gravadas).toBeGreaterThan(0);
    } finally {
      await banco.encerrar();
    }
  }, 60_000);

  it('cada preset de cada módulo, e um de cada módulo juntos: as mesmas concessões individuais', async () => {
    const lista = casos();
    expect(lista.length).toBeGreaterThan(SLUGS.length);
    const banco = bancoDaCopia(COPIA);
    try {
      const db = banco.db;
      // O estado de um portal em que alguém já abriu Administração > Módulos
      // (o GET grava uma linha por módulo do disco, AD49): sem ela, o PHP cai
      // antes de comparar (o caso acima).
      for (const slug of SLUGS) {
        await db.execute(sql`
          INSERT IGNORE INTO modules (slug, name, icon, sort_order, active)
          VALUES (${slug}, ${CATALOGO[slug].nome}, ${CATALOGO[slug].icone}, 999, 1)`);
      }
      const criarConta = async (usuario: string): Promise<number> => {
        return criar(db, usuario);
      };

      const pares: { caso: Caso; php: number; app: number }[] = [];
      for (const [i, caso] of lista.entries()) {
        pares.push({ caso, php: await criarConta(`${P}php${i}`), app: await criarConta(`${P}app${i}`) });
      }

      // App: o que a entrada pelo Moodle grava na criação da conta.
      for (const { caso, app } of pares) {
        const texto = Object.entries(caso.mapa)
          .map(([slug, preset]) => `${slug}:${preset}`)
          .join(',');
        await acessosPadraoDoMoodle(db, app, lerAcessosPadrao(texto));
      }

      // PHP: o laço do Auth (Access::set) e depois o migrate_role_grants.php.
      expect(harness(pares.map(({ caso, php }) => ({ id: php, mapa: caso.mapa })))).toEqual({ ok: true });
      const migrou = spawnSync(
        process.env.PHP_BIN ?? 'php',
        [join(RAIZ, 'scripts/migrate_role_grants.php')],
        {
          cwd: RAIZ,
          encoding: 'utf8',
          env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: COPIA },
        },
      );
      expect(migrou.status, migrou.stderr).toBe(0);

      const concessoes = async (id: number): Promise<Linha[]> =>
        (
          (await db.execute(sql`
            SELECT module_slug, perm_key, allowed, granted_by FROM permission_grants
             WHERE subject_type = 'user' AND subject_id = ${id} ORDER BY module_slug, perm_key`)) as unknown as [
            Linha[],
          ]
        )[0].map((l) => ({ ...l, allowed: Number(l.allowed), granted_by: l.granted_by ?? null }));

      let total = 0;
      for (const { caso, php, app } of pares) {
        const doPhp = await concessoes(php);
        const doApp = await concessoes(app);
        expect(doApp, caso.nome).toEqual(doPhp);
        total += doPhp.length;
      }
      // O caso mede o que quer medir: os presets dos módulos comuns gravam
      // concessões (o do Meu espaço, módulo 'todos', é a herança: nada).
      expect(total).toBeGreaterThan(lista.length);
    } finally {
      await banco.encerrar();
    }
  }, 120_000);
});
