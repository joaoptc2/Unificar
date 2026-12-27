/**
 * Notificações GRAVADAS PELO PHP no sino do app (docs/porte-nucleo.md §15.4,
 * etapa Integrar): os links que estarão no banco no dia da virada — e os que
 * o PHP de retorno gravar — chegam à tela traduzidos, e nenhum leva para
 * fora do domínio (NC16, NC64, XN1, XN5).
 *
 * As notificações nascem do código do PHP, como em produção:
 *  - as rotinas dos módulos que ainda são do PHP (`php cron.php --module=`
 *    documentos, rh e manutencao) num banco semeado pelo
 *    scripts/ambiente-testes.php — os formatos de verdade, com
 *    http_build_query, fragmento e página;
 *  - o Notifications::add com os outros formatos de NC16 (o absoluto do
 *    core_module_url do Meu espaço e do Planejamento, com o host do pedido —
 *    inclusive de outro host —, o do chat, o da Intranet, o de um módulo sem
 *    tela no app) e o Complaint::notifyCommittee do canal de denúncias.
 *
 * Tudo vai para uma pessoa de teste, que entra no app: o feed do sino, a tela
 * geral e o abrir de cada uma devolvem o destino traduzido (o das rotinas de
 * Documentos, da Manutenção e do RH, o da Intranet e o do Meu espaço abrem a
 * tela do app; o de módulo sem tela no app e o de outro host, nenhum), sempre
 * `/app/...` sem esquema nem `//`, e o link cru nunca sai do servidor. Como
 * todo módulo do catálogo já tem telas desde o Meu espaço (etapa 8), o caso
 * "módulo sem tela" usa um módulo fictício, só de teste (MODULO_SEM_TELA, o
 * mesmo do apoio/nucleo.ts dos e2e). A do canal só aparece a partir da hora
 * cheia seguinte (XN4).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Nucleo } from '@unificar/shared';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { apagarBanco, consultarNucleoPhp, nomeDaCopia } from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const BANCO = nomeDaCopia('sinophp');
const SENHA = 'Senha@Ficticia1';
let pasta: string;
let configPhp: string;
let amb: AmbienteTeste;
let sessao: Sessao;
let pessoa = 0;

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'sino-php-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  configPhp = join(pasta, 'config.php');
  // As travas e os caches do cron.php ficam na pasta do teste, nunca no storage/ do repositório.
  writeFileSync(
    configPhp,
    `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};
$c['backup']['path'] = ${JSON.stringify(join(pasta, 'backups'))};
return $c;
`,
  );
  apagarBanco(BANCO);
  const php = process.env.PHP_BIN ?? 'php';
  execFileSync(php, [join(RAIZ, 'scripts/ambiente-testes.php'), BANCO], {
    cwd: RAIZ,
    stdio: 'ignore',
    env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
  // As rotinas dos módulos que ainda são do PHP, como o cron unificado as chama.
  for (const modulo of ['documentos', 'rh', 'manutencao']) {
    execFileSync(php, [join(RAIZ, 'cron.php'), `--module=${modulo}`], {
      cwd: RAIZ,
      stdio: 'ignore',
      env: { ...process.env, UNIFICAR_CONFIG: configPhp, UNIFICAR_DB_NAME: BANCO },
    });
  }
  amb = await montarAmbiente({ extra: { DB_NAME: BANCO } });
  pessoa = await criarUsuario(amb.deps.banco.db, {
    username: 'sino.php.ficticia',
    senha: SENHA,
    email: 'sino.php.ficticia@example.com',
  });
}, 120_000);

afterAll(async () => {
  await amb?.encerrar();
  apagarBanco(BANCO);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

const ORIGEM = 'http://localhost:5173';
/**
 * Um módulo que o app não registra (nenhuma tela, nenhum mapa de endereços
 * antigos): o caso "módulo sem tela no app → nenhum destino". Era o Meu
 * espaço até ele ganhar telas (etapa 8); é o mesmo fictício dos e2e do
 * núcleo (apps/web/e2e/apoio/nucleo.ts, MODULO_FICTICIO_E2E). O caso
 * "página de módulo portado que não tem tela" (cai na entrada do módulo) é o
 * page=scores do RH, no nucleo-tradutor.test.ts e no nucleo-rotas.test.ts.
 */
const MODULO_SEM_TELA = 'teste_nao_portado';

/** Os outros formatos de NC16, gravados pelo Notifications::add do PHP. */
function notificarPeloPhp(destinatario: number): void {
  const add = (modulo: string, titulo: string, link: string | null) => ({
    tipo: 'notificar',
    destinatarios: [destinatario],
    titulo,
    mensagem: 'Mensagem fictícia.',
    link,
    tipoNotificacao: 'info',
    modulo,
  });
  consultarNucleoPhp(
    [
      // core_module_url do Meu espaço e do Planejamento: absoluto, com o host do pedido.
      add('meu', 'Nova solicitação (fictícia)', `${ORIGEM}/index.php?m=meu&page=solicitacoes&ver=5`),
      // Módulo sem tela no app: absoluto do nosso host e relativo, nenhum destino.
      add(
        MODULO_SEM_TELA,
        'Escala publicada (fictícia)',
        `${ORIGEM}/index.php?m=${MODULO_SEM_TELA}&page=escala&action=show&id=3`,
      ),
      add(
        MODULO_SEM_TELA,
        'Escala pelo endereço relativo (fictícia)',
        `index.php?m=${MODULO_SEM_TELA}&page=escala&action=show&id=4#hoje`,
      ),
      add(
        'planejamento',
        'Plano atualizado (fictício)',
        `${ORIGEM}/index.php?m=planejamento&page=plano&id=2`,
      ),
      add(
        'documentos',
        'Documento pelo endereço absoluto',
        `${ORIGEM}/index.php?m=documentos&url=documents%2Fview&id=3`,
      ),
      // O host do pedido era de outro lugar (Host forjado ou proxy mal configurado).
      add(
        'documentos',
        'Host de fora',
        'http://portal.invasor.example/index.php?m=documentos&url=documents%2Fview&id=3',
      ),
      add(
        'documentos',
        'Host parecido',
        `${ORIGEM}.invasor.example/index.php?m=documentos&url=documents%2Fview&id=3`,
      ),
      add(
        'documentos',
        'Sem esquema',
        '//portal.invasor.example/index.php?m=documentos&url=documents/view&id=3',
      ),
      add('documentos', 'Esquema perigoso', 'javascript:alert(1)//index.php?m=documentos'),
      add(
        'documentos',
        'Com usuário na URL',
        `http://pessoa:senha@localhost:5173/index.php?m=documentos&url=documents/view&id=3`,
      ),
      // Chat: relativo, sem m= ganha m=chat (Notification.php:53-62).
      add('chat', 'Mensagem no chat (fictícia)', 'index.php?m=chat&page=conversa&id=9'),
      // Intranet (portada): a lista e um documento.
      add('intranet', 'Intranet', 'index.php?m=intranet&action=view&id=1'),
      add('portal', 'Notificações', 'index.php?m=auth&a=notifications'),
      add('portal', 'Sem endereço', null),
    ],
    { banco: BANCO, config: configPhp },
  );
}

describe('o sino do app com as notificações que o PHP grava', () => {
  it('rotinas do PHP e Notifications::add: destino traduzido ou nenhum; nunca fora do domínio; o link cru não sai', async () => {
    const { db } = amb.deps.banco;
    const [doCron] = (await db.execute(
      sql`SELECT module, link FROM notifications ORDER BY id`,
    )) as unknown as [{ module: string; link: string }[]];
    // As três rotinas gravaram (o ambiente semeia casos para cada uma).
    expect(new Set(doCron.map((l) => l.module))).toEqual(new Set(['documentos', 'rh', 'manutencao']));
    await db.execute(sql`UPDATE notifications SET user_id = ${pessoa}`);
    notificarPeloPhp(pessoa);
    // O canal de denúncias, pelo modelo do RH: só aparece depois da hora cheia seguinte (XN4).
    consultarNucleoPhp(
      [{ tipo: 'notificarComissao', id: 1, protocolo: 'DEN-FICTICIA-1', categoria: 'outros' }],
      {
        banco: BANCO,
        config: configPhp,
      },
    );
    await db.execute(sql`UPDATE notifications SET user_id = ${pessoa}`);

    const [gravadas] = (await db.execute(
      sql`SELECT id, module, title, link FROM notifications WHERE user_id = ${pessoa} ORDER BY id`,
    )) as unknown as [{ id: number; module: string; title: string; link: string | null }[]];
    const doCanal = gravadas.filter((g) => Nucleo.ehNotificacaoDoCanal({ modulo: g.module, link: g.link }));
    expect(doCanal.length).toBeGreaterThan(0);
    const visiveis = gravadas.filter((g) => !doCanal.includes(g));
    expect(visiveis.length).toBeLessThanOrEqual(200);

    sessao = (await entrar(amb.app, 'sino.php.ficticia', SENHA)).sessao!;
    const pedir = (method: 'GET' | 'POST', url: string) =>
      amb.app.inject({ method, url: `${API}${url}`, ...comSessao(sessao) });

    // A tela geral (as 200 últimas): uma linha por notificação visível, nenhuma do canal.
    const tela = await pedir('GET', '/notificacoes');
    expect(tela.statusCode).toBe(200);
    const itens = Nucleo.ListaNotificacoesGeral.parse(tela.json()).itens;
    expect(itens.map((i) => i.id).sort((a, b) => a - b)).toEqual(visiveis.map((g) => Number(g.id)));

    // O feed do sino traz as mesmas, com o mesmo destino.
    const feed = Nucleo.FeedNotificacoes.parse((await pedir('GET', '/notificacoes/feed?desde=0')).json());
    expect(feed.naoLidas).toBe(visiveis.length);
    for (const f of feed.itens) expect(f.destino).toBe(itens.find((i) => i.id === f.id)!.destino);

    const respostas = [tela.body, JSON.stringify(feed)];
    const porTitulo = new Map<string, string | null>();
    for (const item of itens) {
      // Abrir devolve o mesmo destino da lista (e marca como lida).
      const aberta = await pedir('POST', `/notificacoes/${item.id}/abrir`);
      expect(aberta.statusCode).toBe(200);
      expect(aberta.json().destino).toBe(item.destino);
      respostas.push(aberta.body);
      porTitulo.set(item.titulo, item.destino);
      if (item.destino !== null) {
        // Sempre no próprio domínio: dentro do BASE_PATH, sem esquema, sem "//", sem barra invertida.
        expect(
          Nucleo.DestinoTraduzido.safeParse({ caminho: item.destino, exato: true }).success,
          item.destino,
        ).toBe(true);
        expect(item.destino).toMatch(/^\/app\/[^/\\]/);
        expect(item.destino).not.toMatch(/\/\/|:|\\/);
        expect(new URL(item.destino, ORIGEM).origin).toBe(ORIGEM);
      }
    }
    // O link cru (formato antigo) nunca sai do servidor.
    for (const g of gravadas) {
      if (!g.link) continue;
      for (const r of respostas) expect(r).not.toContain(g.link);
    }

    // As rotinas: Documentos abre a tela do documento; a Manutenção abre a OS (parte a), a
    // peça do estoque e a lista de calibrações na faixa do aviso (parte b, com o filtro do
    // equipamento quando o PHP o põe no link); o RH abre a ficha do funcionário (parte a,
    // etapa 6a; a aba Vacinas pelo fragmento, parte b), o vencimento (parte b, etapa 6b), os
    // aniversariantes do mês (parte c, etapa 6c) e a aba Vacinas da Minha Área (parte d,
    // etapa 6d); uma página sem tela própria cai na entrada do módulo (porte-rh.md XR22,
    // §29; porte-rh-parte-c.md §3.5).
    const destinosDoCron = itens.filter((i) => ['documentos', 'rh', 'manutencao'].includes(i.modulo));
    for (const i of destinosDoCron) {
      const link = gravadas.find((g) => Number(g.id) === i.id)!.link!;
      const os = /^index\.php\?m=manutencao&page=service-orders&action=edit&id=(\d+)$/.exec(link);
      const peca = /^index\.php\?m=manutencao&page=stock&action=edit&id=(\d+)$/.exec(link);
      const calibracao =
        /^index\.php\?m=manutencao&page=calibration&status=(overdue|due_soon)(?:&equipment_id=(\d+))?$/.exec(
          link,
        );
      if (link.startsWith('index.php?m=documentos&url=documents%2Fview&id=')) {
        expect(i.destino).toBe(`/app/documentos/${link.split('id=')[1]}`);
      } else if (os) {
        expect(i.destino, link).toBe(`/app/manutencao/os/${os[1]}`);
      } else if (peca) {
        expect(i.destino, link).toBe(`/app/manutencao/estoque/${peca[1]}`);
      } else if (calibracao) {
        const filtro = calibracao[2] ? `&equipamento=${calibracao[2]}` : '';
        expect(i.destino, link).toBe(`/app/manutencao/calibracao?status=${calibracao[1]}${filtro}`);
      } else if (link.startsWith('index.php?m=manutencao&')) {
        // Nenhum outro formato sai da rotina da Manutenção (cron/run.php).
        expect.fail(`link da rotina da Manutenção sem destino conferido: ${link}`);
      } else if (link.startsWith('index.php?m=rh&')) {
        const ficha = /^index\.php\?m=rh&page=employees&action=show&id=(\d+)(?:#(\w*))?$/.exec(link);
        const vencimento = /^index\.php\?m=rh&page=expirations&action=edit&id=(\d+)$/.exec(link);
        // check_birthdays.php: o mês sem zero à esquerda, (int)date('n')
        const aniversariantes = /^index\.php\?m=rh&page=birthdays&month=(\d{1,2})$/.exec(link);
        // check_vaccines.php: o aviso da própria pessoa, na aba Vacinas da Minha Área
        const minhaArea = link === 'index.php?m=rh&page=my&tab=vacinas';
        const esperado = ficha
          ? `/app/rh/funcionarios/${ficha[1]}${ficha[2] === 'tabVacinas' ? '#vacinas' : ''}`
          : vencimento
            ? `/app/rh/vencimentos/${vencimento[1]}`
            : aniversariantes
              ? `/app/rh/aniversariantes?mes=${aniversariantes[1]}`
              : minhaArea
                ? '/app/rh/minha-area#vacinas'
                : '/app/rh';
        expect(i.destino, link).toBe(esperado);
      }
    }
    expect(destinosDoCron.some((i) => i.destino?.startsWith('/app/documentos/'))).toBe(true);
    expect(destinosDoCron.some((i) => i.modulo === 'rh' && i.destino?.startsWith('/app/rh'))).toBe(true);

    // Os outros formatos de NC16.
    expect(Object.fromEntries(porTitulo)).toMatchObject({
      // Meu espaço com telas (etapa 8, MS14): o pedido abre no app.
      'Nova solicitação (fictícia)': '/app/meu/solicitacoes?ver=5',
      // Módulo sem tela no app (MODULO_SEM_TELA): nenhum destino, absoluto ou relativo.
      'Escala publicada (fictícia)': null,
      'Escala pelo endereço relativo (fictícia)': null,
      // O Planejamento tem telas, mas `plano` não é página do módulo no PHP (as dele são
      // plans, boards, diagrams...): nenhum destino.
      'Plano atualizado (fictício)': null,
      'Documento pelo endereço absoluto': '/app/documentos/3',
      'Host de fora': null,
      'Host parecido': null,
      'Sem esquema': null,
      'Esquema perigoso': null,
      'Com usuário na URL': null,
      'Mensagem no chat (fictícia)': null,
      Intranet: expect.stringMatching(/^\/app\/intranet\b/),
      Notificações: '/app/notificacoes',
      'Sem endereço': null,
    });

    // O canal: nem na contagem, nem na lista, nem abre (404) antes da hora cheia seguinte.
    for (const g of doCanal) {
      expect((await pedir('POST', `/notificacoes/${g.id}/abrir`)).statusCode).toBe(404);
    }
    const contagem = (await pedir('GET', '/notificacoes/contagem')).json();
    expect(contagem.naoLidas).toBe(0);
  }, 120_000);
});
