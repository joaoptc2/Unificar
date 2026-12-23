/**
 * Os cortes do aviso da Manutenção contra o Notifications::caber do PHP (U6
 * das correções urgentes, 23/12/2026; docs/correcoes-legado.md): desde então
 * o cron da Manutenção (modules/manutencao/cron/run.php) passa título,
 * mensagem, link e tipo pela régua do núcleo antes da conferência de
 * repetição e do INSERT — título acima de 190 caracteres vira 189 + "…", e
 * o e-mail leva o título cortado. O `notificar` do app recusa título longo
 * (XN17); o adaptador do módulo (caberNoAviso, usado por notificarGestores e
 * notificarComEmail, que a rotina da parte b vai chamar) corta igual.
 *
 *  - a função, caso a caso, contra o caber do PHP de verdade (php -r);
 *  - notificarComEmail com um nome longo grava a notificação e enfileira o
 *    e-mail com o título que o PHP gravaria;
 *  - rv7a-01: o mesmo com emoji (fora do BMP), cortado e não cortado. O
 *    corte conta pontos de código, como o mb_substr do PHP, e o contrato do
 *    `notificar` também (o `.max()` do zod 4.6 mede texto em pontos de
 *    código): o título que o PHP grava, e que cabe na coluna utf8mb4, passa.
 *
 * Dados fictícios (prefixo mt7l_), apagados no fim. Não usa o Redis.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mailQueue, notifications, type Banco } from '@unificar/db';
import { caberNoAviso, notificarComEmail, type AvisoDoModulo } from '../../src/modulos/manutencao/avisos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { bancoDaCopia } from '../apoio/nucleo';
import { RAIZ } from '../apoio/servidorPhp';

const P = 'mt7l_';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';

/** Notifications::caber do PHP para cada aviso (title, message, link, type). */
function caberNoPhp(avisos: AvisoDoModulo[]): AvisoDoModulo[] {
  const codigo = `
    require ${JSON.stringify(join(RAIZ, 'core/src/Notifications.php'))};
    $saida = [];
    foreach (json_decode(stream_get_contents(STDIN), true) as $a) {
      $v = Core\\Notifications::caber($a['titulo'], $a['mensagem'], $a['link'], $a['tipo'], 'manutencao');
      $saida[] = ['tipo' => $v['type'], 'titulo' => $v['title'], 'mensagem' => $v['message'], 'link' => $v['link']];
    }
    echo json_encode($saida, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
  `;
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', ['-r', codigo], {
    input: JSON.stringify(avisos),
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return JSON.parse(saida) as AvisoDoModulo[];
}

const aviso = (o: Partial<AvisoDoModulo>): AvisoDoModulo => ({
  tipo: 'stock_low',
  titulo: 'Estoque baixo: Fusível 10A',
  mensagem: 'Quantidade atual: 1 / mínimo: 5.',
  link: 'index.php?m=manutencao&page=stock&action=edit&id=1',
  ...o,
});

const LONGO = `Calibração VENCIDA: ${'Monitor multiparamétrico ç'.repeat(8)}`;
/** 190 pontos de código (o PHP grava sem cortar), 375 unidades UTF-16. */
const EMOJI_CABE = `Peça ${'😀'.repeat(185)}`;
/** 205 pontos de código: o PHP corta em 189 + "…". */
const EMOJI_LONGO = `Peça ${'😀'.repeat(200)}`;

describe('caberNoAviso × Notifications::caber do PHP', () => {
  it('os mesmos cortes, caso a caso', () => {
    const casos: AvisoDoModulo[] = [
      aviso({}),
      aviso({ titulo: `Calibração VENCIDA: ${'é'.repeat(170)}` }), // 190: passa igual
      aviso({ titulo: `Calibração VENCIDA: ${'é'.repeat(171)}` }), // 191: corta
      aviso({ titulo: LONGO }),
      aviso({ titulo: `Peça ${'😀'.repeat(200)}` }), // pontos de código, como o mb_substr
      aviso({ link: `index.php?m=manutencao&page=stock&x=${'a'.repeat(255 - 36)}` }), // 255: fica
      aviso({ link: `index.php?m=manutencao&page=stock&x=${'a'.repeat(256 - 36)}` }), // 256: não grava
      aviso({ tipo: 't'.repeat(61) }),
      aviso({ mensagem: `a${'ã'.repeat(33_000)}` }), // corte no meio de um caractere: recua
      aviso({ mensagem: 'ã'.repeat(32_767) + 'b' }), // 65 535 bytes: passa igual
    ];
    expect(casos[5]!.link!.length).toBe(255);
    expect(casos[6]!.link!.length).toBe(256);
    const php = caberNoPhp(casos);
    expect(casos.map(caberNoAviso)).toEqual(php);
    // E o que o PHP cortou é o que se esperava cortar.
    expect(Array.from(php[2]!.titulo)).toHaveLength(190);
    expect(php[2]!.titulo.endsWith('…')).toBe(true);
    expect(php[1]!.titulo).toBe(casos[1]!.titulo);
    expect(php[5]!.link).toBe(casos[5]!.link);
    expect(php[6]!.link).toBeNull();
    expect(new TextEncoder().encode(php[8]!.mensagem).length).toBeLessThanOrEqual(65_535);
  });
});

describe('notificarComEmail com nome longo', () => {
  let b: Banco;
  let pessoa = 0;
  const cortado = () => caberNoPhp([aviso({ titulo: LONGO })])[0]!.titulo;

  beforeAll(async () => {
    b = bancoDaCopia(BANCO);
    await limparFixtures(b.db, P);
    pessoa = await criarUsuario(b.db, { username: `${P}gestor`, email: `${P}gestor@example.com` });
    await conceder(b.db, 'user', pessoa, 'manutencao', ['stock.edit']);
  });

  afterAll(async () => {
    for (const { titulo } of caberNoPhp([LONGO, EMOJI_CABE, EMOJI_LONGO].map((t) => aviso({ titulo: t })))) {
      await b.db.delete(notifications).where(eq(notifications.title, titulo));
      await b.db.delete(mailQueue).where(eq(mailQueue.subject, `[Manutenção] ${titulo}`));
    }
    await limparFixtures(b.db, P);
    await b.pool.end();
  });

  it('grava e enfileira com o título que o PHP gravaria, sem recusar', async () => {
    const titulo = cortado();
    const r = await notificarComEmail(b.db, aviso({ titulo: LONGO }), 'stock.edit');
    expect(r.notificacoes).toBeGreaterThan(0);
    const [dela] = await b.db
      .select({ titulo: notifications.title, link: notifications.link })
      .from(notifications)
      .where(and(eq(notifications.userId, pessoa), eq(notifications.module, 'manutencao')));
    expect(dela).toEqual({ titulo, link: aviso({}).link });
    const [email] = await b.db
      .select({ assunto: mailQueue.subject })
      .from(mailQueue)
      .where(eq(mailQueue.toEmail, `${P}gestor@example.com`));
    expect(email?.assunto).toBe(`[Manutenção] ${titulo}`);
  });

  it('rv7a-01: com emoji, grava e enfileira o título do PHP, cortado ou não, sem recusar', async () => {
    const [cabe, longo] = caberNoPhp([aviso({ titulo: EMOJI_CABE }), aviso({ titulo: EMOJI_LONGO })]);
    // O que o PHP grava: o de 190 caracteres passa igual; o de 205 vira 189 + "…".
    expect(cabe!.titulo).toBe(EMOJI_CABE);
    expect(EMOJI_CABE.length).toBe(375);
    expect(Array.from(longo!.titulo)).toHaveLength(190);
    expect(longo!.titulo.endsWith('…')).toBe(true);
    for (const [inteiro, doPhp] of [
      [EMOJI_CABE, cabe!.titulo],
      [EMOJI_LONGO, longo!.titulo],
    ] as const) {
      const r = await notificarComEmail(b.db, aviso({ titulo: inteiro }), 'stock.edit');
      expect(r.notificacoes).toBeGreaterThan(0);
      const linhas = await b.db
        .select({ titulo: notifications.title })
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, pessoa),
            eq(notifications.module, 'manutencao'),
            eq(notifications.title, doPhp),
          ),
        );
      // A coluna devolve exatamente o que o PHP gravaria (utf8mb4, sem perder o emoji).
      expect(linhas.map((l) => l.titulo)).toEqual([doPhp]);
      const emails = await b.db
        .select({ assunto: mailQueue.subject })
        .from(mailQueue)
        .where(
          and(
            eq(mailQueue.toEmail, `${P}gestor@example.com`),
            eq(mailQueue.subject, `[Manutenção] ${doPhp}`),
          ),
        );
      expect(emails).toHaveLength(1);
    }
  });
});
