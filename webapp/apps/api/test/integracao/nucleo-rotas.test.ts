/**
 * Rotas do núcleo (docs/porte-nucleo.md §3.1, §7.2): o sino, a tela geral e
 * a abertura de notificações; a tela de auditoria do administrador global.
 *
 *  - matriz de acesso: sem sessão, troca de senha pendente, pessoa comum,
 *    administrador global; CSRF nos POST;
 *  - notificação de outra pessoa → 404; o link cru nunca aparece na resposta
 *    (só o destino interno ou nulo, XN1/XN5);
 *  - o feed e a contagem não renovam a sessão (XN3); as outras rotas renovam;
 *  - o canal de denúncias só aparece a partir da hora cheia seguinte e nunca
 *    em `novas` (XN4);
 *  - tetos: 10 no sino, 200 na tela geral, 50 por página na auditoria;
 *  - revelar o IP audita quem viu (XN10); nada das notificações audita.
 */
import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { contarNaoLidas, notificar, notificarCanalDaHora } from '../../src/nucleo/notificacoes';

const PREFIXO = 'nucrotas_';
const SENHA = 'Senha@Ficticia1';
const MARCA_LINK = 'marcador-link-cru-7f3a';
let amb: AmbienteTeste;
let comum: Sessao;
let admin: Sessao;
let trocar: Sessao;
let idComum = 0;
let idOutro = 0;

beforeAll(async () => {
  amb = await montarAmbiente();
  const { db } = amb.deps.banco;
  await limparFixtures(db, PREFIXO);
  idComum = await criarUsuario(db, {
    username: `${PREFIXO}comum`,
    senha: SENHA,
    email: `${PREFIXO}comum@example.com`,
  });
  idOutro = await criarUsuario(db, { username: `${PREFIXO}outro`, senha: SENHA });
  await criarUsuario(db, { username: `${PREFIXO}admin`, senha: SENHA, admin: true });
  await criarUsuario(db, { username: `${PREFIXO}trocar`, senha: SENHA, trocarSenha: true });
  comum = (await entrar(amb.app, `${PREFIXO}comum`, SENHA)).sessao!;
  admin = (await entrar(amb.app, `${PREFIXO}admin`, SENHA)).sessao!;
  trocar = (await entrar(amb.app, `${PREFIXO}trocar`, SENHA)).sessao!;
});

afterAll(async () => {
  const { db } = amb.deps.banco;
  await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${idComum}, ${idOutro})`);
  await db.execute(sql`DELETE FROM audit_log WHERE action = ${Nucleo.ACAO_IP_REVELADO}`);
  await limparFixtures(db, PREFIXO);
  await amb.encerrar();
});

async function inserir(
  usuario: number,
  campos: { modulo?: string | null; link?: string | null; titulo?: string; em?: string; lida?: boolean } = {},
) {
  const r = await amb.deps.banco.db.execute(
    sql`INSERT INTO notifications (user_id, module, title, link, created_at, read_at)
        VALUES (${usuario}, ${campos.modulo === undefined ? 'documentos' : campos.modulo}, ${campos.titulo ?? 'Fictícia'},
                ${campos.link ?? null}, ${sql.raw(campos.em ?? 'NOW()')}, ${campos.lida ? sql`NOW()` : null})`,
  );
  return (r as unknown as [{ insertId: number }])[0].insertId;
}

const ROTAS = [
  { metodo: 'GET', url: '/notificacoes/feed?desde=0', admin: false },
  { metodo: 'GET', url: '/notificacoes/contagem', admin: false },
  { metodo: 'GET', url: '/notificacoes', admin: false },
  { metodo: 'POST', url: '/notificacoes/marcar-todas-lidas', admin: false },
  { metodo: 'GET', url: '/admin/auditoria', admin: true },
  { metodo: 'GET', url: '/admin/auditoria/recentes', admin: true },
] as const;

describe('matriz de acesso (§3.1)', () => {
  for (const r of ROTAS) {
    it(`${r.metodo} ${r.url}`, async () => {
      const pedir = (s?: Sessao) =>
        amb.app.inject({ method: r.metodo, url: `${API}${r.url}`, ...(s ? comSessao(s) : {}) });
      expect((await pedir()).statusCode).toBe(401);
      const t = await pedir(trocar);
      expect(t.statusCode).toBe(403);
      expect(t.json().erro).toBe('troca_de_senha');
      const c = await pedir(comum);
      if (r.admin) {
        expect(c.statusCode).toBe(403);
        expect(c.json()).toEqual({
          erro: 'permissao',
          mensagem: 'Acesso restrito aos administradores da plataforma.',
        });
      } else {
        expect(c.statusCode).toBe(200);
      }
      expect((await pedir(admin)).statusCode).toBe(200);
    });
  }

  it('POST sem o token CSRF é recusado (marcar, abrir, revelar IP)', async () => {
    const id = await inserir(idComum);
    for (const url of [
      `/notificacoes/${id}/lida`,
      `/notificacoes/${id}/abrir`,
      '/notificacoes/marcar-todas-lidas',
    ]) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${API}${url}`,
        cookies: { unificar_sessao: comum.cookie },
      });
      expect(r.statusCode).toBe(403);
      expect(r.json().erro).toBe('csrf');
    }
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/auditoria/1/ip`,
      cookies: { unificar_sessao: admin.cookie },
    });
    expect(r.statusCode).toBe(403);
    expect(r.json().erro).toBe('csrf');
  });
});

describe('notificações (NC5–NC11, XN1–XN5)', () => {
  it('a de outra pessoa (ou inexistente) é 404 ao marcar e ao abrir, e nada muda', async () => {
    const daOutra = await inserir(idOutro);
    for (const url of [
      `/notificacoes/${daOutra}/lida`,
      `/notificacoes/${daOutra}/abrir`,
      '/notificacoes/999999999/abrir',
    ]) {
      const r = await amb.app.inject({ method: 'POST', url: `${API}${url}`, ...comSessao(comum) });
      expect(r.statusCode).toBe(404);
    }
    const [l] = (
      (await amb.deps.banco.db.execute(
        sql`SELECT read_at FROM notifications WHERE id = ${daOutra}`,
      )) as unknown as [{ read_at: string | null }[]]
    )[0];
    expect(l!.read_at).toBeNull();
  });

  it('o link cru nunca sai: só o destino interno ou nulo', async () => {
    await amb.deps.banco.db.execute(sql`DELETE FROM notifications WHERE user_id = ${idComum}`);
    const interna = await inserir(idComum, {
      link: `index.php?m=documentos&url=documents%2Fview&id=12&x=${MARCA_LINK}`,
    });
    const fora = await inserir(idComum, {
      link: `https://atacante.test/index.php?m=documentos&${MARCA_LINK}=1`,
    });
    // A página `escala` da Enfermagem não tem endereço no app (o tradutor dela devolve nulo).
    // O RH está por inteiro (etapas 6a a 6d) e uma página dele sem tela, como `scores` (só
    // POST, C/ScoreController.php), cai na entrada do módulo. As junções das etapas 6c e 6d
    // trocaram a página daqui (antes as pesquisas, depois as solicitações, que as partes c e
    // d portaram); `scores` nunca terá tela.
    const naoPortado = await inserir(idComum, {
      modulo: 'enfermagem',
      link: `index.php?m=enfermagem&page=escala&${MARCA_LINK}=1`,
    });
    const doRh = await inserir(idComum, {
      modulo: 'rh',
      link: `index.php?m=rh&page=scores&${MARCA_LINK}=1`,
    });
    const respostas = [
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes/feed?desde=1`, ...comSessao(comum) }),
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes`, ...comSessao(comum) }),
      await amb.app.inject({ method: 'POST', url: `${API}/notificacoes/${fora}/abrir`, ...comSessao(comum) }),
    ];
    for (const r of respostas) {
      expect(r.statusCode).toBe(200);
      expect(r.body).not.toContain(MARCA_LINK);
      expect(r.body).not.toContain('atacante.test');
      expect(r.body).not.toContain('index.php');
    }
    const lista = respostas[1]!.json<Nucleo.ListaNotificacoesGeral>();
    const porId = new Map(lista.itens.map((i) => [i.id, i.destino]));
    expect(porId.get(interna)).toBe('/app/documentos/12');
    expect(porId.get(fora)).toBeNull();
    expect(porId.get(naoPortado)).toBeNull();
    expect(porId.get(doRh)).toBe('/app/rh');
    expect(respostas[2]!.json()).toMatchObject({ destino: null });
    const aberta = await amb.app.inject({
      method: 'POST',
      url: `${API}/notificacoes/${interna}/abrir`,
      ...comSessao(comum),
    });
    expect(aberta.json()).toMatchObject({ destino: '/app/documentos/12' });
  });

  it('tetos: 10 no sino e 200 na tela geral; o feed traz os intervalos e novas só com desde > 0', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${idComum}`);
    await db.execute(
      sql.raw(`INSERT INTO notifications (user_id, module, title)
      SELECT ${idComum}, 'documentos', CONCAT('Fictícia ', seq) FROM
        (SELECT a.n + b.n * 10 + c.n * 100 AS seq FROM
          (SELECT 0 n UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) a,
          (SELECT 0 n UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) b,
          (SELECT 0 n UNION SELECT 1 UNION SELECT 2) c) s WHERE seq < 205`),
    );
    const feed = (
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes/feed?desde=0`, ...comSessao(comum) })
    ).json<Nucleo.FeedNotificacoes>();
    expect(feed.itens).toHaveLength(10);
    expect(feed.novas).toHaveLength(0);
    expect(feed.naoLidas).toBe(205);
    expect(feed.intervalos).toEqual({ ativo: 5, oculto: 20 });
    const comDesde = (
      await amb.app.inject({
        method: 'GET',
        url: `${API}/notificacoes/feed?desde=${feed.ultimoId - 3}`,
        ...comSessao(comum),
      })
    ).json<Nucleo.FeedNotificacoes>();
    expect(comDesde.novas.map((n) => n.id)).toEqual(
      feed.itens.filter((i) => i.id > feed.ultimoId - 3).map((i) => i.id),
    );
    const lista = (
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes`, ...comSessao(comum) })
    ).json<Nucleo.ListaNotificacoesGeral>();
    expect(lista.itens).toHaveLength(200);
    const lixo = await amb.app.inject({
      method: 'GET',
      url: `${API}/notificacoes/feed?desde=abc`,
      ...comSessao(comum),
    });
    expect(lixo.statusCode).toBe(200);
    const todas = await amb.app.inject({
      method: 'POST',
      url: `${API}/notificacoes/marcar-todas-lidas`,
      ...comSessao(comum),
    });
    expect(todas.json()).toEqual({ naoLidas: 0 });
  });

  it('canal de denúncias: invisível antes da hora cheia seguinte; depois, na lista e nunca em novas (XN4)', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${idComum}`);
    const link = 'index.php?m=rh&page=complaints&action=show&id=5';
    const agora = await inserir(idComum, {
      modulo: 'rh',
      link,
      titulo: 'Nova denúncia P-1',
      em: `DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00')`,
    });
    const antiga = await inserir(idComum, {
      modulo: 'rh',
      link,
      titulo: 'Nova denúncia P-0',
      em: `DATE_FORMAT(NOW() - INTERVAL 2 HOUR, '%Y-%m-%d %H:00:00')`,
    });
    const feed = (
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes/feed?desde=1`, ...comSessao(comum) })
    ).json<Nucleo.FeedNotificacoes>();
    // Só a antiga; com o id opaco (XN21), não o do banco.
    expect(feed.itens.map((i) => i.titulo)).toEqual(['Nova denúncia P-0']);
    expect(feed.itens[0]!.id).toBeLessThan(0);
    expect(feed.itens[0]!.id).not.toBe(antiga);
    expect(feed.novas).toEqual([]);
    // As novidades que o sino calcula no navegador também a deixam de fora (semAviso).
    expect(feed.semAviso).toEqual([feed.itens[0]!.id]);
    expect(feed.naoLidas).toBe(1);
    const abrir = await amb.app.inject({
      method: 'POST',
      url: `${API}/notificacoes/${agora}/abrir`,
      ...comSessao(comum),
    });
    expect(abrir.statusCode).toBe(404);
    await amb.app.inject({
      method: 'POST',
      url: `${API}/notificacoes/marcar-todas-lidas`,
      ...comSessao(comum),
    });
    const [l] = (
      (await db.execute(sql`SELECT read_at FROM notifications WHERE id = ${agora}`)) as unknown as [
        { read_at: string | null }[],
      ]
    )[0];
    expect(l!.read_at).toBeNull();
  });

  it('canal de denúncias: o id do banco não sai e a hora vai cheia, mesmo com o segundo gravado (XN21)', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${idComum}`);
    const link = 'index.php?m=rh&page=complaints&action=show&id=888888';
    // seg1-01: comum A, a do canal e comum B, gravadas nessa ordem (ids seguidos) — duas horas atrás,
    // para a do canal já estar visível; a do canal com a hora cheia (XN16).
    const hora = `DATE_FORMAT(NOW() - INTERVAL 2 HOUR, '%Y-%m-%d %H`;
    const a = await inserir(idComum, { titulo: 'Comum A', em: `${hora}:30:01')` });
    const canal = await inserir(idComum, {
      modulo: 'rh',
      link,
      titulo: 'Nova mensagem na denúncia VS-FICT-1',
      em: `${hora}:00:00')`,
    });
    const b = await inserir(idComum, { titulo: 'Comum B', em: `${hora}:30:04')` });
    // seg1-02: uma do canal antiga, com o segundo exato (gravada pelo PHP antes da correção).
    const antiga = await inserir(idComum, {
      modulo: 'rh',
      link,
      titulo: 'Nova mensagem na denúncia VS-FICT-2',
      em: `NOW() - INTERVAL 2 DAY - INTERVAL 1234 SECOND`,
    });
    const [gravadas] = (await db.execute(
      sql`SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS em FROM notifications WHERE id = ${antiga}`,
    )) as unknown as [{ em: string }[]];
    expect(gravadas[0]!.em).not.toMatch(/:00:00$/);

    const feedR = (
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes/feed?desde=0`, ...comSessao(comum) })
    ).json<Nucleo.FeedNotificacoes>();
    const geral = (
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes`, ...comSessao(comum) })
    ).json<Nucleo.ListaNotificacoesGeral>();
    for (const itens of [feedR.itens, geral.itens]) {
      const ids = itens.map((i) => i.id);
      // As comuns com o id do banco; as do canal com um id opaco negativo, que não é o do banco.
      expect(ids).toContain(a);
      expect(ids).toContain(b);
      expect(ids).not.toContain(canal);
      expect(ids).not.toContain(antiga);
      const doCanal = itens.filter((i) => i.titulo.startsWith('Nova mensagem na denúncia'));
      expect(doCanal).toHaveLength(2);
      for (const i of doCanal) {
        expect(i.id).toBeLessThan(0);
        // A hora cheia, também na antiga com o segundo gravado.
        expect(i.em).toMatch(/T\d{2}:00:00-0[23]:00$/);
      }
      // A ordem usa a hora cheia: a do canal depois (mais antiga que) das duas comuns da mesma hora.
      const pos = (titulo: string) => itens.findIndex((i) => i.titulo === titulo);
      expect(pos('Comum B')).toBeLessThan(pos('Comum A'));
      expect(pos('Comum A')).toBeLessThan(pos('Nova mensagem na denúncia VS-FICT-1'));
    }
    // O ultimoId não conta as do canal; o semAviso traz os ids opacos.
    expect(feedR.ultimoId).toBe(b);
    expect(feedR.semAviso.every((id) => id < 0)).toBe(true);
    expect(feedR.semAviso).toHaveLength(2);
    // Pelo id do banco, a do canal não é achada (senão "marcar" diria que o id é dela)...
    for (const acao of ['lida', 'abrir'] as const) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${API}/notificacoes/${canal}/${acao}`,
        ...comSessao(comum),
      });
      expect(r.statusCode).toBe(404);
    }
    // ...e pelo id opaco, sim: abrir marca como lida e devolve o destino — a tela da comissão,
    // desde a parte (c) do RH (XR225; antes, nenhum).
    const opaco = feedR.itens.find((i) => i.titulo === 'Nova mensagem na denúncia VS-FICT-1')!.id;
    const aberta = await amb.app.inject({
      method: 'POST',
      url: `${API}/notificacoes/${opaco}/abrir`,
      ...comSessao(comum),
    });
    expect(aberta.statusCode).toBe(200);
    expect(JSON.stringify(aberta.json<{ destino: unknown }>().destino)).toContain('/rh/denuncias/888888');
    const opacoAntiga = feedR.itens.find((i) => i.titulo === 'Nova mensagem na denúncia VS-FICT-2')!.id;
    const lida = await amb.app.inject({
      method: 'POST',
      url: `${API}/notificacoes/${opacoAntiga}/lida`,
      ...comSessao(comum),
    });
    expect(lida.statusCode).toBe(200);
    const [lidas] = (await db.execute(
      sql`SELECT id FROM notifications WHERE user_id = ${idComum} AND read_at IS NOT NULL ORDER BY id`,
    )) as unknown as [{ id: number }[]];
    expect(lidas.map((l) => Number(l.id))).toEqual([canal, antiga]);
    // O id opaco é da pessoa: outra pessoa com o mesmo número não acha nada.
    const outraR = await amb.app.inject({
      method: 'POST',
      url: `${API}/notificacoes/${opaco}/abrir`,
      ...comSessao(admin),
    });
    expect(outraR.statusCode).toBe(404);
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${idComum}`);
  });

  it('seg2-01: o canal só entra pela tarefa da hora cheia, já visível — o buraco dos ids não situa a denúncia', async () => {
    const { db } = amb.deps.banco;
    const comissao = [idComum];
    for (const nome of ['m2', 'm3', 'm4']) {
      comissao.push(await criarUsuario(db, { username: `${PREFIXO}${nome}`, senha: SENHA }));
    }
    await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${sql.join(comissao, sql`, `)})`);
    const link = 'index.php?m=rh&page=complaints&action=show&id=999991';
    const daDenuncia = { tipo: 'warning', titulo: 'Nova denúncia DEN-FICT-01', link };
    const contar = async () =>
      Number(
        (
          (await db.execute(
            sql`SELECT COUNT(*) AS n FROM notifications WHERE user_id IN (${sql.join(comissao, sql`, `)})`,
          )) as unknown as [{ n: number }[]]
        )[0][0]!.n,
      );

    await notificar(db, { destinatarios: [idComum], modulo: 'documentos', titulo: 'Comum antes (fictícia)' });
    // Na hora da denúncia, nada a grava: nem o notificar (pelo link do canal ou com o antigo
    // canalDeDenuncias), nem a gravação da hora cheia com a hora que ainda não acabou.
    await expect(notificar(db, { destinatarios: comissao, modulo: 'rh', ...daDenuncia })).rejects.toThrow();
    await expect(
      notificar(db, {
        destinatarios: comissao,
        modulo: 'documentos',
        titulo: 'x',
        canalDeDenuncias: true,
      } as unknown as Nucleo.NotificacaoNova),
    ).rejects.toThrow();
    const [h] = (await db.execute(
      sql`SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00') AS atual,
                 DATE_FORMAT(NOW() - INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00') AS anterior`,
    )) as unknown as [{ atual: string; anterior: string }[]];
    await expect(
      notificarCanalDaHora(db, {
        hora: h[0]!.atual,
        notificacoes: [{ destinatarios: comissao, ...daDenuncia }],
      }),
    ).rejects.toThrow(/hora cheia já encerrada/);
    expect(await contar()).toBe(1);

    // A tarefa da hora cheia grava as da hora anterior: as linhas nascem visíveis, então os ids
    // são consumidos no mesmo instante em que a notificação aparece.
    expect(
      await notificarCanalDaHora(db, {
        hora: h[0]!.anterior,
        notificacoes: [{ destinatarios: comissao, ...daDenuncia }],
      }),
    ).toBe(4);
    const logoDepois = (
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes/feed?desde=0`, ...comSessao(comum) })
    ).json<Nucleo.FeedNotificacoes>();
    const doCanal = logoDepois.itens.find((i) => i.titulo === daDenuncia.titulo);
    expect(doCanal).toBeDefined();
    expect(doCanal!.id).toBeLessThan(0);
    expect(logoDepois.naoLidas).toBe(2);
    await notificar(db, {
      destinatarios: [idComum],
      modulo: 'documentos',
      titulo: 'Comum depois (fictícia)',
    });

    const f = (
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes/feed?desde=0`, ...comSessao(comum) })
    ).json<Nucleo.FeedNotificacoes>();
    const antes = f.itens.find((i) => i.titulo === 'Comum antes (fictícia)')!;
    const depois = f.itens.find((i) => i.titulo === 'Comum depois (fictícia)')!;
    // O buraco entre as comuns é o tamanho da comissão — mas ele diz só quando a tarefa rodou:
    // a hora da denúncia (a mostrada) acabou antes da primeira comum, gravada já na hora seguinte.
    expect(depois.id - antes.id - 1).toBe(4);
    const fimDaHoraDaDenuncia = Date.parse(f.itens.find((i) => i.id < 0)!.em) + 3_600_000;
    expect(fimDaHoraDaDenuncia).toBeLessThanOrEqual(Date.parse(antes.em));
    await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${sql.join(comissao, sql`, `)})`);
  });

  it('carga2-03: a contagem do sino só lê o índice (como o PHP) e acha as do canal ainda invisíveis', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${idOutro}`);
    // Quem acumula não lidas antigas (a limpeza só apaga as lidas).
    await db.execute(sql`INSERT INTO notifications (user_id, module, title, created_at)
      SELECT ${idOutro}, 'documentos', 'Antiga (fictícia)', NOW() - INTERVAL 3 DAY FROM seq_1_to_3000`);
    const link = 'index.php?m=rh&page=complaints&action=show&id=7';
    // Do canal, gravadas pelo PHP: uma desta hora (invisível) e uma de duas horas atrás (visível);
    // e uma comum recente.
    await inserir(idOutro, { modulo: 'rh', link, em: `DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00')` });
    await inserir(idOutro, {
      modulo: 'rh',
      link,
      em: `DATE_FORMAT(NOW() - INTERVAL 2 HOUR, '%Y-%m-%d %H:00:00')`,
    });
    await inserir(idOutro, { titulo: 'Comum recente' });

    // As consultas que a contagem faz, cada uma conferida pelo EXPLAIN do próprio banco.
    const consultas: { sql: string; params: unknown[] }[] = [];
    const comLog = drizzle(amb.deps.banco.pool, {
      schema,
      mode: 'default',
      logger: { logQuery: (q, params) => consultas.push({ sql: q, params }) },
    });
    const planosDe = async (lista: typeof consultas) => {
      const planos: {
        doCanal: boolean;
        indiceSo: boolean;
        ordena: boolean;
        acesso: string;
        linhas: number;
      }[] = [];
      for (const c of lista) {
        const [r] = (await amb.deps.banco.pool.query(
          `EXPLAIN FORMAT=JSON ${c.sql}`,
          c.params,
        )) as unknown as [{ EXPLAIN: string }[]];
        const plano = r[0]!.EXPLAIN;
        planos.push({
          // a consulta das do canal ainda invisíveis (vc-carga-02) é a que leva o link do canal
          doCanal: c.params.some((p) => String(p).startsWith('index.php?m=rh&page=complaints')),
          indiceSo: /"using_index":\s*true/.test(plano),
          ordena: /filesort/.test(plano),
          acesso: /"access_type":\s*"(\w+)"/.exec(plano)?.[1] ?? '',
          linhas: Number(/"rows":\s*(\d+)/.exec(plano)?.[1] ?? -1),
        });
      }
      return planos;
    };
    expect(await contarNaoLidas(comLog, idOutro)).toBe(3002);
    const planos = await planosDe(consultas);
    // O COUNT só pelo índice (user_id, read_at); a procura das invisíveis anda pelo mesmo índice,
    // sem ordenar.
    expect(planos.filter((p) => !p.doCanal).map((p) => [p.indiceSo, p.ordena])).toEqual([[true, false]]);
    expect(planos.filter((p) => p.doCanal).every((p) => !p.ordena)).toBe(true);
    expect(consultas.length).toBeLessThanOrEqual(2);
    // vc-carga-02: com a marca de id de duas horas antes (a desta hora, vista agora), a procura das
    // invisíveis só passa pelas não lidas mais novas que a marca (range no índice, sem as 3 000
    // antigas); as gravadas depois da marca continuam contadas.
    const [h2] = (await db.execute(
      sql`SELECT DATE_FORMAT(NOW() + INTERVAL 2 HOUR, '%Y-%m-%d %H:30:00') AS t,
                 DATE_FORMAT(NOW() + INTERVAL 2 HOUR, '%Y-%m-%d %H:05:00') AS futura`,
    )) as unknown as [{ t: string; futura: string }[]];
    await inserir(idOutro, { modulo: 'rh', link, em: `'${h2[0]!.futura}'` });
    consultas.length = 0;
    // 3 000 + 2 do canal já visíveis + a comum recente; a do canal "futura" ainda não aparece.
    expect(await contarNaoLidas(comLog, idOutro, { agora: h2[0]!.t })).toBe(3003);
    const comMarca = await planosDe(consultas);
    expect(comMarca.filter((p) => p.doCanal)).toEqual([
      expect.objectContaining({ acesso: 'range', ordena: false }),
    ]);
    expect(comMarca.find((p) => p.doCanal)!.linhas).toBeLessThan(50);
    await db.execute(
      sql`DELETE FROM notifications WHERE user_id = ${idOutro} AND created_at = ${h2[0]!.futura}`,
    );
    // Com o relógio uma hora à frente, a desta hora também aparece.
    const [h] = (await db.execute(
      sql`SELECT DATE_FORMAT(NOW() + INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00') AS t`,
    )) as unknown as [{ t: string }[]];
    expect(await contarNaoLidas(db, idOutro, { agora: h[0]!.t })).toBe(3003);
    // Só o módulo do RH pode ter invisível; as dos outros módulos contam direto.
    expect(await contarNaoLidas(db, idOutro, { modulo: 'rh' })).toBe(1);
    expect(await contarNaoLidas(db, idOutro, { modulo: 'documentos' })).toBe(3001);
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${idOutro}`);
  });

  it('vc-carga-02: uma comum com data antiga e id maior não faz o sino contar as do canal ainda invisíveis', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${idOutro}`);
    await db.execute(sql`INSERT INTO notifications (user_id, module, title, created_at)
      SELECT ${idOutro}, 'documentos', 'Antiga (fictícia)', NOW() - INTERVAL 10 DAY FROM seq_1_to_3000`);
    const link = 'index.php?m=rh&page=complaints&action=show&id=8';
    // Do canal, gravadas pelo PHP: com o segundo exato de agora (antes do UPDATE que trunca), a
    // truncada desta hora (as duas invisíveis) e uma de dois dias atrás (visível).
    await inserir(idOutro, { modulo: 'rh', link, em: 'NOW()' });
    await inserir(idOutro, { modulo: 'rh', link, em: `DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00')` });
    await inserir(idOutro, { modulo: 'rh', link, em: 'NOW() - INTERVAL 2 DAY' });
    // Um Db novo a cada contagem: sem marca de id, a procura passa por todas as não lidas.
    const novoDb = () => drizzle(amb.deps.banco.pool, { schema, mode: 'default' });
    const outro = (await entrar(amb.app, `${PREFIXO}outro`, SENHA)).sessao!;
    const contagemPelaRota = async () =>
      (
        await amb.app.inject({ method: 'GET', url: `${API}/notificacoes/contagem`, ...comSessao(outro) })
      ).json<{ naoLidas: number }>().naoLidas;
    expect(await contarNaoLidas(novoDb(), idOutro)).toBe(3001);
    // Uma comum gravada com data explícita antiga (importação, restauração), com id MAIOR.
    await inserir(idOutro, { titulo: 'Importada (fictícia)', em: 'NOW() - INTERVAL 5 DAY' });
    expect(await contarNaoLidas(novoDb(), idOutro)).toBe(3002);
    expect(await contagemPelaRota()).toBe(3002);
    // E a lista também não as mostra: o sino e a lista dizem o mesmo.
    const lista = (
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes`, ...comSessao(outro) })
    ).json<Nucleo.ListaNotificacoesGeral>();
    expect(lista.itens.filter((i) => i.id < 0)).toHaveLength(1);
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${idOutro}`);
  });

  it('vc-seg-02: maiúsculas, acentos e formas largas no módulo ou no link — o canal é decidido pelo banco, uma régua só', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${idComum}`);
    const variantes: [string, string, string][] = [
      ['rh', 'index.php?m=RH&page=Complaints&action=show&id=1', 'Caso fictício A'],
      ['RH', 'index.php?m=rh&page=complaints&action=show&id=2', 'Caso fictício B'],
      ['rh ', 'index.php?m=rh&page=complaints&action=show&id=3', 'Caso fictício C'],
      ['rh', 'index.php?m=rh&page=c\u00f3mplaints&action=show&id=4', 'Caso fictício D'],
      ['rh', 'index.php?m=rh&page=co\uff4dplaints&action=show&id=5', 'Caso fictício E'],
      ['rh', 'index.php?m=rh&page=complaints&action=show&id=6', 'Caso fictício F'],
    ];
    const ids: number[] = [];
    for (const [modulo, link, titulo] of variantes) {
      ids.push(
        await inserir(idComum, { modulo, link, titulo, em: 'NOW() - INTERVAL 2 DAY - INTERVAL 37 SECOND' }),
      );
    }
    // Uma comum mais nova que todas, para o ultimoId.
    const idNova = await inserir(idComum, { titulo: 'Comum fictícia', em: 'NOW() - INTERVAL 1 DAY' });
    const feedR = (
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes/feed?desde=1`, ...comSessao(comum) })
    ).json<Nucleo.FeedNotificacoes>();
    const geral = (
      await amb.app.inject({ method: 'GET', url: `${API}/notificacoes`, ...comSessao(comum) })
    ).json<Nucleo.ListaNotificacoesGeral>();
    for (const itens of [feedR.itens, geral.itens]) {
      for (const [, , titulo] of variantes) {
        const i = itens.find((x) => x.titulo === titulo)!;
        expect(i, titulo).toBeDefined();
        // id opaco e hora cheia, como toda do canal
        expect(i.id, titulo).toBeLessThan(0);
        expect(i.em, titulo).toMatch(/T\d{2}:00:00-0[23]:00$/);
      }
    }
    expect(feedR.ultimoId).toBe(idNova);
    expect(feedR.novas.map((i) => i.titulo)).toEqual(['Comum fictícia']);
    expect(feedR.semAviso).toHaveLength(variantes.length);
    // Abrir pelo id opaco funciona (antes: 404 pelo id do banco E pelo opaco); pelo do banco, não.
    for (const [k, [, , titulo]] of variantes.entries()) {
      const pelaBase = await amb.app.inject({
        method: 'POST',
        url: `${API}/notificacoes/${ids[k]}/abrir`,
        ...comSessao(comum),
      });
      expect(pelaBase.statusCode, titulo).toBe(404);
      const opaco = feedR.itens.find((x) => x.titulo === titulo)!.id;
      const aberta = await amb.app.inject({
        method: 'POST',
        url: `${API}/notificacoes/${opaco}/abrir`,
        ...comSessao(comum),
      });
      expect(aberta.statusCode, titulo).toBe(200);
    }
    // E o notificar() recusa gravar qualquer uma delas com o segundo exato — sem consumir id.
    const [antes] = (await db.execute(
      sql`SELECT AUTO_INCREMENT AS a FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'notifications'`,
    )) as unknown as [{ a: number }[]];
    for (const link of variantes.map((v) => v[1])) {
      await expect(
        notificar(db, { destinatarios: [idComum], modulo: 'rh', titulo: 'Fictícia', link }),
        link,
      ).rejects.toThrow(/canal de denúncias/);
    }
    const [depois] = (await db.execute(
      sql`SELECT AUTO_INCREMENT AS a FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'notifications'`,
    )) as unknown as [{ a: number }[]];
    expect(Number(depois[0]!.a)).toBe(Number(antes[0]!.a));
    // Fora do canal continua gravando (o RH tem outras telas).
    expect(
      await notificar(db, {
        destinatarios: [idComum],
        modulo: 'rh',
        titulo: 'Fictícia',
        link: 'index.php?m=rh&page=vaccines',
      }),
    ).toBe(1);
    await db.execute(sql`DELETE FROM notifications WHERE user_id = ${idComum}`);
  });

  it('nenhuma ação das notificações audita (NC38)', async () => {
    const { db } = amb.deps.banco;
    const antes = (
      (await db.execute(sql`SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ${idComum}`)) as unknown as [
        { n: number }[],
      ]
    )[0][0]!.n;
    const id = await inserir(idComum);
    await amb.app.inject({ method: 'POST', url: `${API}/notificacoes/${id}/lida`, ...comSessao(comum) });
    await amb.app.inject({ method: 'POST', url: `${API}/notificacoes/${id}/abrir`, ...comSessao(comum) });
    await amb.app.inject({
      method: 'POST',
      url: `${API}/notificacoes/marcar-todas-lidas`,
      ...comSessao(comum),
    });
    const depois = (
      (await db.execute(sql`SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ${idComum}`)) as unknown as [
        { n: number }[],
      ]
    )[0][0]!.n;
    expect(Number(depois)).toBe(Number(antes));
  });
});

describe('sessão (XN3)', () => {
  const atividade = async (s: Sessao) => {
    const h = createHmac('sha256', amb.deps.config.SESSION_SECRET).update(s.cookie).digest('hex');
    return Number(await amb.deps.redis.hget(`sess:${h}`, 'atividade'));
  };

  it('o feed e a contagem não renovam a última atividade; a tela geral renova', async () => {
    const s = (await entrar(amb.app, `${PREFIXO}comum`, SENHA)).sessao!;
    const inicial = await atividade(s);
    await new Promise((ok) => setTimeout(ok, 20));
    await amb.app.inject({ method: 'GET', url: `${API}/notificacoes/feed?desde=0`, ...comSessao(s) });
    await amb.app.inject({ method: 'GET', url: `${API}/notificacoes/contagem`, ...comSessao(s) });
    expect(await atividade(s)).toBe(inicial);
    await amb.app.inject({ method: 'GET', url: `${API}/notificacoes`, ...comSessao(s) });
    expect(await atividade(s)).toBeGreaterThan(inicial);
  });
});

describe('auditoria (NC36, XN10, XN11)', () => {
  it('IP mascarado na lista; revelar devolve o completo e audita quem viu', async () => {
    const { db } = amb.deps.banco;
    const r = await db.execute(
      sql`INSERT INTO audit_log (user_id, module, action, ip_address) VALUES (${idComum}, 'core', 'teste.ip', '10.20.30.40')`,
    );
    const id = (r as unknown as [{ insertId: number }])[0].insertId;
    const pagina = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/auditoria`, ...comSessao(admin) })
    ).json<Nucleo.PaginaAuditoria>();
    const linha = pagina.itens.find((i) => i.id === id)!;
    expect(linha.ipMascarado).toBe('10.20.30.x');
    expect(JSON.stringify(pagina)).not.toContain('10.20.30.40');
    const revelado = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/auditoria/${id}/ip`,
      ...comSessao(admin),
    });
    expect(revelado.json()).toEqual({ id, ip: '10.20.30.40' });
    const aud = (
      (await db.execute(
        sql`SELECT module, entity, entity_id, details FROM audit_log WHERE action = ${Nucleo.ACAO_IP_REVELADO} ORDER BY id DESC LIMIT 1`,
      )) as unknown as [Record<string, unknown>[]]
    )[0][0];
    expect(aud).toEqual({ module: 'admin', entity: 'audit_log', entity_id: String(id), details: null });
    const inexistente = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/auditoria/999999999/ip`,
      ...comSessao(admin),
    });
    expect(inexistente.statusCode).toBe(404);
    const daPessoaComum = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/auditoria/${id}/ip`,
      ...comSessao(comum),
    });
    expect(daPessoaComum.statusCode).toBe(403);
    await db.execute(sql`DELETE FROM audit_log WHERE id = ${id}`);
  });

  it('50 por página, cursor que anda sem repetir, e antes inválido vale do começo', async () => {
    const p1 = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/auditoria`, ...comSessao(admin) })
    ).json<Nucleo.PaginaAuditoria>();
    expect(p1.itens.length).toBeLessThanOrEqual(Nucleo.AUDITORIA_POR_PAGINA);
    const lixo = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/auditoria?antes=abc`, ...comSessao(admin) })
    ).json<Nucleo.PaginaAuditoria>();
    expect(lixo.itens.map((i) => i.id)).toEqual(p1.itens.map((i) => i.id));
    if (p1.proximoAntes) {
      const p2 = (
        await amb.app.inject({
          method: 'GET',
          url: `${API}/admin/auditoria?antes=${p1.proximoAntes}`,
          ...comSessao(admin),
        })
      ).json<Nucleo.PaginaAuditoria>();
      expect(Math.max(...p2.itens.map((i) => i.id))).toBeLessThan(Math.min(...p1.itens.map((i) => i.id)));
    }
    expect(JSON.stringify(p1)).not.toContain('"details"');
  });
});
