/**
 * Diferencial das NOTIFICAÇÕES contra o PHP (docs/porte-nucleo.md §7.1;
 * NC1–NC16, XN4, XN16): o mesmo banco com notificações de vários módulos,
 * lidas e não lidas, o mesmo created_at com ids diferentes — contagem,
 * últimas 10 e 200, feed com since 0, no meio e acima do maior, e o
 * intervalo do sino para valores de settings variados; a gravação
 * (Notifications::add × notificar) e a do canal de denúncias
 * (Complaint::notifyCommittee × notificarCanalDaHora, seg2-01); e os gestos
 * da tela — marcar uma, marcar todas, abrir — pelo PHP de verdade
 * (ServidorPhp) × as rotas do Node: as mesmas linhas com read_at.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Nucleo } from '@unificar/shared';
import {
  intervalosDoSino,
  contarNaoLidas,
  feed,
  notificar,
  notificarCanalDaHora,
  ultimas,
} from '../../src/nucleo/notificacoes';
import { destinoDoLink } from '../../src/nucleo/tradutor';
import { MODULOS } from '../../src/modulos';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar } from '../apoio/http';
import { consultarNucleoPhp, definirSettings } from '../apoio/nucleo';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const PREFIXO = 'nucnotdif_';
const SENHA = 'Senha@Ficticia1';
let amb: AmbienteTeste;
let usuario = 0;
let outro = 0;

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, PREFIXO);
  usuario = await criarUsuario(amb.deps.banco.db, {
    username: `${PREFIXO}pessoa`,
    senha: SENHA,
    email: `${PREFIXO}pessoa@example.com`,
  });
  outro = await criarUsuario(amb.deps.banco.db, {
    username: `${PREFIXO}outra`,
    senha: SENHA,
    email: `${PREFIXO}outra@example.com`,
  });
});

afterAll(async () => {
  const { db } = amb.deps.banco;
  await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${usuario}, ${outro})`);
  await db.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'notifications.%'`);
  await limparFixtures(db, PREFIXO);
  await amb.encerrar();
});

const traduzir = (link: string | null) =>
  destinoDoLink(link, { appUrl: amb.deps.config.APP_URL, basePath: '/app', modulos: MODULOS })?.caminho ??
  null;
/** Chave do id opaco das do canal (XN21) nos testes desta camada. */
const SEGREDO_DO_ID = 'segredo-de-teste-do-id-opaco-do-canal';

/** Notificações de vários módulos e formatos de link (NC16), algumas com o mesmo created_at. */
async function semear(): Promise<void> {
  const { db } = amb.deps.banco;
  await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${usuario}, ${outro})`);
  const linhas: [
    string | null,
    string | null,
    string,
    string | null,
    string | null,
    string,
    string | null,
  ][] = [
    // módulo, tipo, título, mensagem, link, created_at, read_at
    [
      'documentos',
      'info',
      'Documento vencendo',
      'Mensagem fictícia',
      'index.php?m=documentos&url=documents%2Fview&id=12',
      '2026-12-10 08:00:00',
      null,
    ],
    [
      'documentos',
      'warning',
      'Mesmo instante A',
      null,
      'index.php?m=documentos&url=documents/print/3&version=2',
      '2026-12-10 09:00:00',
      null,
    ],
    ['documentos', 'warning', 'Mesmo instante B', '', null, '2026-12-10 09:00:00', '2026-12-10 10:00:00'],
    [
      'rh',
      'info',
      'Férias aprovadas',
      'x',
      'index.php?m=rh&page=vacations#ferias',
      '2026-12-09 07:00:00',
      null,
    ],
    [
      'meu',
      null,
      'Solicitação',
      null,
      'https://portal.exemplo.test/index.php?m=meu&page=solicitacoes',
      '2026-12-08 07:00:00',
      null,
    ],
    [null, null, 'Sem módulo', null, 'index.php', '2026-12-08 06:00:00', '2026-12-08 06:30:00'],
    [
      'intranet',
      'success',
      'Publicado',
      null,
      'index.php?m=intranet&page=view&id=4&v=2',
      '2026-12-07 07:00:00',
      null,
    ],
    ['chat', null, 'Mensagem nova', null, 'index.php?m=chat&page=canal&id=1', '2026-12-06 07:00:00', null],
    [
      'manutencao',
      null,
      'OS aberta',
      null,
      'index.php?m=manutencao&page=os&id=9',
      '2026-12-05 07:00:00',
      null,
    ],
    [
      'documentos',
      null,
      'De outro host',
      null,
      'https://atacante.test/index.php?m=documentos&url=documents',
      '2026-12-04 07:00:00',
      null,
    ],
  ];
  for (let i = 0; i < 15; i++) {
    linhas.push([
      'documentos',
      'info',
      `Antiga ${i}`,
      null,
      null,
      `2026-11-${String(10 + i).padStart(2, '0')} 07:00:00`,
      i % 2 ? '2026-11-30 07:00:00' : null,
    ]);
  }
  for (const [modulo, tipo, titulo, mensagem, link, em, lida] of linhas) {
    await db.execute(sql`INSERT INTO notifications (user_id, module, type, title, message, link, created_at, read_at)
                         VALUES (${usuario}, ${modulo}, ${tipo}, ${titulo}, ${mensagem}, ${link}, ${em}, ${lida})`);
  }
  await db.execute(
    sql`INSERT INTO notifications (user_id, module, title) VALUES (${outro}, 'documentos', 'De outra pessoa')`,
  );
}

interface FeedPhp {
  count: number;
  last_id: number;
  items: {
    id: number;
    title: string;
    message: string;
    link: string;
    module: string;
    type: string;
    read: boolean;
    created_at: string;
  }[];
  novas: { id: number }[];
}

describe('notificações: as funções do PHP × as do Node (NC3–NC6)', () => {
  it('contagem, últimas 10 e 200 e feed com since 0, no meio e acima do maior', async () => {
    await semear();
    const { db } = amb.deps.banco;
    const todas = await ultimas(db, usuario, 200);
    const ids = todas.map((l) => l.id).sort((a, b) => a - b);
    const desdes = [0, ids[Math.floor(ids.length / 2)]!, ids[ids.length - 1]! + 5, -3];
    const [php] = consultarNucleoPhp<{
      naoLidas: number;
      naoLidasDoModulo: number;
      ultimas10: number[];
      ultimas200: number[];
      feeds: FeedPhp[];
    }>([{ tipo: 'notificacoes', usuario, modulo: 'documentos', desde: desdes }]);
    expect(await contarNaoLidas(db, usuario)).toBe(php!.naoLidas);
    expect(await contarNaoLidas(db, usuario, { modulo: 'documentos' })).toBe(php!.naoLidasDoModulo);
    expect((await ultimas(db, usuario, 10)).map((l) => l.id)).toEqual(php!.ultimas10);
    expect(todas.map((l) => l.id)).toEqual(php!.ultimas200);
    for (const [i, desde] of desdes.entries()) {
      const f = await feed(db, usuario, Math.max(0, desde), { traduzir, segredo: SEGREDO_DO_ID });
      const p = php!.feeds[i]!;
      expect(f.naoLidas).toBe(p.count);
      expect(f.ultimoId).toBe(p.last_id);
      expect(f.novas.map((n) => n.id)).toEqual(p.novas.map((n) => n.id));
      expect(f.itens.map(({ destino, ...resto }) => ({ ...resto, destino }))).toEqual(
        p.items.map((x) => ({
          id: x.id,
          titulo: x.title,
          mensagem: x.message,
          modulo: x.module,
          tipo: x.type,
          lida: x.read,
          em: x.created_at,
          // XN5: o link cru não sai; vai o destino traduzido do mesmo link.
          destino: traduzir(x.link === '' ? null : x.link),
        })),
      );
    }
  });

  it('intervalos do sino para valores variados de settings (NC6)', async () => {
    const valores: [string | null, string | null][] = [
      [null, null],
      ['1', '5'],
      ['200', '700'],
      ['0', '0'],
      ['abc', 'abc'],
      ['30', '60'],
      ['-5', '-5'],
      ['1e1', '1e3'],
    ];
    for (const [ativo, oculto] of valores) {
      await definirSettings(amb.deps.banco.db, {
        'notifications.poll_active': ativo,
        'notifications.poll_idle': oculto,
      });
      const [php] = consultarNucleoPhp<{ intervalos: { ativo: number; oculto: number } }>([
        { tipo: 'notificacoes', usuario },
      ]);
      expect(await intervalosDoSino(amb.deps.banco.db)).toEqual(php!.intervalos);
    }
  });
});

describe('gravação (NC1, NC15, XN16)', () => {
  it('Notifications::add × notificar: as mesmas colunas', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${usuario}, ${outro})`);
    const dados = {
      titulo: 'Aviso fictício',
      mensagem: 'Mensagem fictícia com acento',
      link: 'index.php?m=documentos&url=documents%2Fview&id=7',
      tipo: 'warning',
      modulo: 'documentos',
    };
    consultarNucleoPhp([
      {
        tipo: 'notificar',
        destinatarios: [usuario, outro],
        titulo: dados.titulo,
        mensagem: dados.mensagem,
        link: dados.link,
        modulo: dados.modulo,
        tipoNotificacao: dados.tipo,
      },
    ]);
    const colunas = sql`SELECT user_id, module, type, title, message, link, read_at FROM notifications
                         WHERE user_id IN (${usuario}, ${outro}) ORDER BY id`;
    const doPhp = (await db.execute(colunas)) as unknown as [unknown[]];
    await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${usuario}, ${outro})`);
    expect(
      await notificar(db, {
        destinatarios: [usuario, outro],
        modulo: dados.modulo,
        tipo: dados.tipo,
        titulo: dados.titulo,
        mensagem: dados.mensagem,
        link: dados.link,
      }),
    ).toBe(2);
    const doNode = (await db.execute(colunas)) as unknown as [unknown[]];
    expect(doNode[0]).toEqual(doPhp[0]);
  });

  it('canal de denúncias: as mesmas colunas e a hora truncada do Complaint::notifyCommittee, gravadas pela tarefa da hora cheia (seg2-01)', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${usuario}, ${outro})`);
    await conceder(db, 'user', usuario, 'rh', ['complaints.view']);
    consultarNucleoPhp([
      { tipo: 'notificarComissao', id: 5, protocolo: 'P-FICT-1', categoria: 'assedio_moral' },
    ]);
    const consulta = sql`SELECT module, type, title, message, link, created_at FROM notifications
                          WHERE user_id = ${usuario} ORDER BY id`;
    const doPhp = ((await db.execute(consulta)) as unknown as [Record<string, string>[]])[0];
    expect(doPhp).toHaveLength(1);
    expect(doPhp[0]!.created_at).toMatch(/:00:00$/);
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${usuario}`);
    // XN4: o PHP a conta e anuncia na hora (a gravada no instante da denúncia).
    // O Node grava a da hora já encerrada (a mesma hora truncada que o PHP deixa), na hora cheia
    // seguinte: a da hora anterior à do PHP, para o teste não esperar uma hora.
    const [horas] = (await db.execute(
      sql`SELECT DATE_FORMAT(CAST(${doPhp[0]!.created_at} AS DATETIME) - INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00') AS anterior`,
    )) as unknown as [{ anterior: string }[]];
    const anterior = horas[0]!.anterior;
    const daDenuncia = {
      destinatarios: [usuario],
      tipo: 'warning',
      titulo: 'Nova denúncia P-FICT-1',
      mensagem: 'Categoria: Assédio moral. Abra para apurar.',
      link: 'index.php?m=rh&page=complaints&action=show&id=5',
    };
    // A hora da denúncia que ainda não acabou é recusada, sem gravar nada.
    await expect(
      notificarCanalDaHora(db, { hora: doPhp[0]!.created_at!, notificacoes: [daDenuncia] }),
    ).rejects.toThrow(/hora cheia já encerrada/);
    expect(((await db.execute(consulta)) as unknown as [unknown[]])[0]).toEqual([]);
    expect(await notificarCanalDaHora(db, { hora: anterior, notificacoes: [daDenuncia] })).toBe(1);
    const doNode = ((await db.execute(consulta)) as unknown as [Record<string, string>[]])[0];
    expect(doNode).toEqual([{ ...doPhp[0], created_at: anterior }]);
    // Já nasce visível: contada e na lista, nunca em novas.
    expect(await contarNaoLidas(db, usuario)).toBe(1);
    const f = await feed(db, usuario, 1, { traduzir, segredo: SEGREDO_DO_ID });
    expect(f.itens).toHaveLength(1);
    expect(f.novas).toHaveLength(0);
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: 'rh', link: doNode[0]!.link! })).toBe(true);
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${usuario}`);
    await db.execute(
      sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${usuario}`,
    );
  });

  it('canal de denúncias gravado pelo PHP na hora da denúncia: nada antes da hora cheia seguinte (XN4)', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${usuario}, ${outro})`);
    await conceder(db, 'user', usuario, 'rh', ['complaints.view']);
    consultarNucleoPhp([
      { tipo: 'notificarComissao', id: 6, protocolo: 'P-FICT-2', categoria: 'assedio_moral' },
    ]);
    const [php] = consultarNucleoPhp<{ naoLidas: number }>([{ tipo: 'notificacoes', usuario }]);
    expect(php!.naoLidas).toBe(1);
    expect(await contarNaoLidas(db, usuario)).toBe(0);
    const umaHoraDepois = (await db.execute(
      sql`SELECT DATE_FORMAT(NOW() + INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00') AS t`,
    )) as unknown as [{ t: string }[]];
    const depois = umaHoraDepois[0][0]!.t;
    expect(await contarNaoLidas(db, usuario, { agora: depois })).toBe(1);
    const f = await feed(db, usuario, 1, { traduzir, segredo: SEGREDO_DO_ID }, { agora: depois });
    expect(f.itens).toHaveLength(1);
    expect(f.novas).toHaveLength(0);
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${usuario}`);
    await db.execute(
      sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${usuario}`,
    );
  });
});

describe('os gestos da tela: o PHP de verdade × as rotas do Node (NC7–NC9)', () => {
  async function lidas(): Promise<number[]> {
    const r = (await amb.deps.banco.db.execute(
      sql`SELECT id FROM notifications WHERE user_id IN (${usuario}, ${outro}) AND read_at IS NOT NULL ORDER BY id`,
    )) as unknown as [{ id: number }[]];
    return r[0].map((l) => Number(l.id));
  }

  it('marcar uma, abrir uma, abrir de outra pessoa e marcar todas: as mesmas linhas lidas', async () => {
    const servidor = await ServidorPhp.iniciar(
      process.env.DB_NAME ?? 'unificar_webapp_test',
      {},
      { sessoesProprias: true },
    );
    try {
      const php = new ClientePhp(servidor.url);
      await php.entrar(`${PREFIXO}pessoa`, SENHA);
      const { sessao } = await entrar(amb.app, `${PREFIXO}pessoa`, SENHA);
      expect(sessao).not.toBeNull();
      const ids = async () => (await ultimas(amb.deps.banco.db, usuario, 200)).map((l) => l.id);
      const daOutra = async () => {
        const r = (await amb.deps.banco.db.execute(
          sql`SELECT id FROM notifications WHERE user_id = ${outro} LIMIT 1`,
        )) as unknown as [{ id: number }[]];
        return Number(r[0][0]!.id);
      };

      // marcar uma
      await semear();
      const alvo = (await ids())[0]!;
      await php.postar('index.php?m=auth&a=notifications_read_ajax', { id: String(alvo) });
      const lidasPhp = await lidas();
      await semear();
      const alvo2 = (await ids())[0]!;
      const r1 = await amb.app.inject({
        method: 'POST',
        url: `${API}/notificacoes/${alvo2}/lida`,
        ...comSessao(sessao!),
      });
      expect(r1.statusCode).toBe(200);
      expect((await lidas()).length).toBe(lidasPhp.length);

      // abrir: marca como lida; a de outra pessoa não muda nada
      await semear();
      const abrirPhp = (await ids())[1]!;
      await php.get(`index.php?m=auth&a=notification_open&id=${abrirPhp}`);
      await php.get(`index.php?m=auth&a=notification_open&id=${await daOutra()}`);
      const depoisPhp = (await lidas()).length;
      await semear();
      const abrirNode = (await ids())[1]!;
      const r2 = await amb.app.inject({
        method: 'POST',
        url: `${API}/notificacoes/${abrirNode}/abrir`,
        ...comSessao(sessao!),
      });
      expect(r2.statusCode).toBe(200);
      const r3 = await amb.app.inject({
        method: 'POST',
        url: `${API}/notificacoes/${await daOutra()}/abrir`,
        ...comSessao(sessao!),
      });
      expect(r3.statusCode).toBe(404);
      expect((await lidas()).length).toBe(depoisPhp);

      // marcar todas
      await semear();
      await php.get('index.php?m=auth&a=notifications_read_all');
      const todasPhp = (await lidas()).length;
      await semear();
      const r4 = await amb.app.inject({
        method: 'POST',
        url: `${API}/notificacoes/marcar-todas-lidas`,
        ...comSessao(sessao!),
      });
      expect(r4.statusCode).toBe(200);
      expect(r4.json()).toEqual({ naoLidas: 0 });
      expect((await lidas()).length).toBe(todasPhp);
    } finally {
      await servidor.parar();
    }
  }, 60_000);
});
