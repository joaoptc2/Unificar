/**
 * Meu espaço e Assistente (etapa 8, docs/porte-meu-espaco.md §8 e §15): o
 * usuário do MariaDB do Node em produção com SÓ os GRANT da lista do VPS
 * (deploy/vps/mariadb/webapp-privilegios.txt, bloco "Meu espaço e
 * Assistente").
 *
 * As colunas foram levantadas pelo próprio MariaDB: o percurso abaixo (as
 * rotas de agenda, notas, tarefas, solicitações, formulários, Hoje, a conta
 * de e-mail pessoal, o Assistente e a configuração dele, e a tarefa
 * meu-lembretes) roda com um usuário descartável que recebe os MESMOS GRANT
 * que o provisionar.sh monta (lib/webapp.sh, webapp_sql_privilegios). O que
 * ficou de fora é recusado pelo banco: reescrever o dono ou o autor de uma
 * linha, apagar pedidos, respostas ou o registro de uso do Assistente, ler
 * o texto de erro do provedor ou quem usou o Assistente.
 *
 * Arquivo próprio (e não um bloco do usuario-do-banco.test.ts, que as
 * frentes do RH também mexem): a regra geral "toda tabela do schema Drizzle
 * está na lista" continua lá e já cobre as tabelas daqui desde que elas
 * entraram no objeto `schema` (etapa Deploy).
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
import mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, TABELAS_MEU } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Meu } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { CHAVE_MARCA_LEMBRETES } from '../../src/modulos/meu/lembretes';
import { criarModuloMeu } from '../../src/modulos/meu/modulo';
import type { RedeEmailPessoal } from '../../src/modulos/meu/email/rede';
import { executarTarefa } from '../../src/nucleo/tarefas/executor';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { IaFalsa, mensagemOk } from '../apoio/iaFalsa';
import { ImapFalso } from '../apoio/imapFalso';
import { definirSettings } from '../apoio/nucleo';
import { lerListaDePrivilegios, privilegiosEmSql, privilegiosPorOperacao } from '../apoio/privilegios';
import { apagarCertificado, gerarCertificado, type Certificado } from '../apoio/smtpFalso';

const LISTA = new URL('../../../../../deploy/vps/mariadb/webapp-privilegios.txt', import.meta.url);
const VISOES = new URL('../../../../../deploy/vps/mariadb/webapp-visoes.sql', import.meta.url);
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const P = 'tmeu8db_';
const SENHA = 'Senha@Ficticia1';
const APP_KEY = 'chave-de-teste-do-app-ficticia';
const SENHA_CAIXA = 'segredo-da-caixa-ficticia-321';
const CONTA = 'caixa.ficticia@example.com';
const HOST_IMAP = 'imap.restrito-ficticio.example';
const HOST_SMTP = 'smtp.restrito-ficticio.example';
const MODELOS = [
  { id: 'modelo-teste-a', rotulo: 'Modelo de teste A', entrada: 1000, saida: 600 },
  { id: 'modelo-teste-b', rotulo: 'Modelo de teste B', entrada: 100, saida: 500 },
];
/** As chaves de settings que o Meu espaço e o Assistente gravam (pela visão). */
const CHAVES_GRAVADAS = [
  'meu.lembretes.ate',
  'ia.ativo',
  'ia.chave',
  'ia.modelo',
  'ia.teto_centavos',
  'ia.modelos',
];
const TABELAS = [...TABELAS_MEU, 'ia_uso'] as const;
/** Linhas que nunca se apagam pelo app (porte-meu-espaco.md §8). */
const SEM_DELETE = ['meu_solicitacoes', 'meu_formulario_respostas', 'meu_email_contas', 'ia_uso'];
/** Colunas de dono/autor que nenhum UPDATE pode tocar. */
const AUTORIA = ['id', 'user_id', 'remetente_id', 'destinatario_id', 'formulario_id', 'solicitacao_id', 'campo_id', 'origem', 'origem_id', 'created_at']; // prettier-ignore

function linhaDe(tabela: string) {
  const l = lerListaDePrivilegios(LISTA).find((x) => x.tabela === tabela);
  if (!l) throw new Error(`sem linha na lista: ${tabela}`);
  return l;
}

function colunasDoSchema(tabela: string): string[] {
  const t = Object.values(schema).find(
    (v) => typeof v === 'object' && v !== null && getTableConfigSeguro(v)?.name === tabela,
  ) as MySqlTable | undefined;
  if (!t) throw new Error(`tabela fora do schema: ${tabela}`);
  return getTableConfig(t).columns.map((c) => c.name);
}

function getTableConfigSeguro(v: unknown): { name: string } | null {
  try {
    return getTableConfig(v as MySqlTable);
  } catch {
    return null;
  }
}

/** Os CREATE VIEW de webapp-visoes.sql como o provisionar.sh os aplica (com a trava MAIL_LOCK). */
function sqlDasVisoes(): string[] {
  return readFileSync(VISOES, 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .filter((l) => !l.includes('-- só com MAIL_LOCK=0'))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((c) => c.trim())
    .filter((c) => c !== '');
}

describe('a lista de privilégios do Meu espaço e do Assistente', () => {
  it('cada tabela tem linha "drizzle", com SELECT/INSERT/UPDATE por coluna e colunas que existem', () => {
    for (const t of TABELAS) {
      const l = linhaDe(t);
      expect(l.origem, t).toBe('drizzle');
      const ops = privilegiosPorOperacao(l.privilegios);
      const colunas = colunasDoSchema(t);
      for (const op of ['SELECT', 'INSERT', 'UPDATE'] as const) {
        const v = ops[op];
        if (v === undefined) continue;
        expect(v, `${t} ${op} por coluna`).not.toBe('tabela');
        for (const c of v as string[]) expect(colunas, `${t}.${c}`).toContain(c);
      }
      expect(() => privilegiosEmSql(l.privilegios)).not.toThrow();
    }
  });

  it('sem DELETE nos pedidos, nas respostas, na conta de e-mail e no registro de uso', () => {
    for (const t of SEM_DELETE)
      expect(privilegiosPorOperacao(linhaDe(t).privilegios).DELETE, t).toBeUndefined();
    for (const t of ['meu_eventos', 'meu_notas', 'meu_tarefas', 'meu_formularios', 'meu_formulario_campos']) {
      expect(privilegiosPorOperacao(linhaDe(t).privilegios).DELETE, t).toBe('tabela');
    }
  });

  it('UPDATE nunca troca o dono nem o autor (a única exceção é o upsert da conta de e-mail)', () => {
    for (const t of TABELAS) {
      const up = privilegiosPorOperacao(linhaDe(t).privilegios).UPDATE;
      if (up === undefined) continue;
      const proibidas = t === 'meu_email_contas' ? AUTORIA.filter((c) => c !== 'user_id') : AUTORIA;
      for (const c of up as string[]) expect(proibidas, `${t}.${c}`).not.toContain(c);
    }
    // O upsert (INSERT ... ON DUPLICATE KEY UPDATE) do MariaDB pede UPDATE em toda coluna do INSERT.
    const conta = privilegiosPorOperacao(linhaDe('meu_email_contas').privilegios);
    for (const c of conta.INSERT as string[]) expect(conta.UPDATE as string[]).toContain(c);
  });

  it('ia_uso: grava a reserva e o resultado; lê só números (nem quem, nem o erro, nem o texto)', () => {
    const ops = privilegiosPorOperacao(linhaDe('ia_uso').privilegios);
    expect((ops.UPDATE as string[]).sort()).toEqual([
      'erro',
      'milicentavos',
      'ms',
      'ok',
      'tokens_in',
      'tokens_out',
    ]);
    for (const c of ['user_id', 'funcao', 'modelo', 'erro', 'chars_enviados']) {
      expect(ops.SELECT as string[], c).not.toContain(c);
    }
  });

  it('a conta de e-mail não tem coluna de senha (a senha da caixa fica só na sessão, cifrada)', () => {
    for (const c of colunasDoSchema('meu_email_contas')) expect(c).not.toMatch(/senha|pass|secret/i);
  });

  it('a visão das configurações deixa gravar as chaves do Meu espaço e do Assistente, e não o interruptor do e-mail', () => {
    const visoes = sqlDasVisoes().join('\n');
    for (const k of CHAVES_GRAVADAS) expect(visoes, k).toContain(`'${k}'`);
    expect(visoes).not.toContain("'meu.email.ativo'");
  });
});

describe.skipIf(Boolean(process.env.DB_HOST))(
  'o Meu espaço e o Assistente com SÓ os privilégios da lista',
  () => {
    const usuarioBanco = `tw_${randomBytes(4).toString('hex')}`;
    const senhaBanco = randomBytes(16).toString('hex');
    let raiz: AmbienteTeste;
    let restrito: AmbienteTeste;
    let conexao: mysql.Connection;
    let falsa: IaFalsa;
    let imap: ImapFalso;
    let cert: Certificado;
    const ids = { ana: 0, bia: 0, adm: 0 };
    const s = {} as Record<'ana' | 'bia' | 'adm', Sessao>;
    let antes: Record<string, string | null> = {};

    type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';
    async function pedir(quem: Sessao, metodo: Metodo, url: string, payload?: unknown) {
      const r = await restrito.app.inject({
        method: metodo,
        url: `${API}${url}`,
        ...comSessao(quem),
        ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
      });
      return r;
    }
    async function ok(quem: Sessao, metodo: Metodo, url: string, payload?: unknown) {
      const r = await pedir(quem, metodo, url, payload);
      expect(r.statusCode, `${metodo} ${url}: ${r.body}`).toBeLessThan(300);
      return r;
    }
    async function q<T>(texto: ReturnType<typeof sql>): Promise<T[]> {
      return (await raiz.deps.banco.db.execute(texto))[0] as unknown as T[];
    }

    async function limpar() {
      const db = raiz.deps.banco.db;
      const like = `${P}%`;
      await db.execute(
        sql`DELETE i FROM ia_uso i JOIN users u ON u.id = i.user_id WHERE u.username LIKE ${like}`,
      );
      await db.execute(
        sql`DELETE n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.username LIKE ${like}`,
      );
      await limparFixtures(db, P);
    }

    beforeAll(async () => {
      raiz = await montarAmbiente();
      const db = raiz.deps.banco.db;
      const chaves = [
        ...CHAVES_GRAVADAS,
        'cron.executor',
        'tarefas.meu-lembretes.ultima_execucao',
        'meu.email.ativo',
      ];
      const linhas = await q<{ k: string; v: string | null }>(
        sql`SELECT setting_key AS k, setting_value AS v FROM settings WHERE setting_key IN (${sql.join(
          chaves.map((c) => sql`${c}`),
          sql`, `,
        )})`,
      );
      antes = Object.fromEntries(chaves.map((c) => [c, linhas.find((l) => l.k === c)?.v ?? null]));
      await limpar();
      await db.execute(sql.raw(`CREATE USER '${usuarioBanco}'@'localhost' IDENTIFIED BY '${senhaBanco}'`));
      const [existentes] = (await db.execute(
        sql`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ${BANCO}`,
      )) as unknown as [{ t: string }[]];
      const nomes = new Set(existentes.map((e) => e.t));
      for (const comando of sqlDasVisoes()) await db.execute(sql.raw(comando));
      for (const c of sqlDasVisoes()) nomes.add(/VIEW `([a-z_]+)`/.exec(c)![1]!);
      for (const l of lerListaDePrivilegios(LISTA)) {
        if (l.privilegios === '-' || !nomes.has(l.tabela)) continue;
        await db.execute(
          sql.raw(
            `GRANT ${privilegiosEmSql(l.privilegios)} ON \`${BANCO}\`.\`${l.tabela}\` TO '${usuarioBanco}'@'localhost'`,
          ),
        );
      }
      falsa = await IaFalsa.iniciar();
      cert = gerarCertificado(`DNS:${HOST_IMAP},DNS:${HOST_SMTP}`);
      imap = await ImapFalso.iniciar(cert, CONTA, SENHA_CAIXA);
      imap.mensagens = [
        {
          uid: 3,
          bruto:
            'From: Ana <ana@example.com>\r\nSubject: Fictícia\r\nDate: Mon, 14 Dec 2026 08:00:00 -0300\r\n\r\ncorpo',
        },
      ];
      const rede: RedeEmailPessoal = {
        resolver: async (h) => {
          if (h === HOST_IMAP) return ['8.8.8.8'];
          if (h === HOST_SMTP) return ['8.8.4.4'];
          throw new Error('NXDOMAIN');
        },
        enderecoDeConexao: () => '127.0.0.1',
        ca: cert.ca,
        portasImap: [993, 143, imap.porta],
        portasSmtp: [465, 587],
      };
      restrito = await montarAmbiente({
        modulos: [...MODULOS.filter((m) => m.slug !== 'meu'), criarModuloMeu({ rede })],
        extra: {
          DB_USER: usuarioBanco,
          DB_PASSWORD: senhaBanco,
          DB_CONTAS_PELA_VISAO: '1',
          DB_CONFIGURACOES_PELA_VISAO: '1',
          APP_KEY,
          IA_MODELOS: '',
        },
        ia: { baseURL: falsa.baseURL },
      });
      ids.ana = await criarUsuario(db, { username: `${P}ana`, nome: 'Ana Restrita', email: `${P}ana@example.com`, senha: SENHA }); // prettier-ignore
      ids.bia = await criarUsuario(db, { username: `${P}bia`, nome: 'Bia Restrita', email: `${P}bia@example.com`, senha: SENHA }); // prettier-ignore
      ids.adm = await criarUsuario(db, { username: `${P}adm`, nome: 'Adm Restrito', email: `${P}adm@example.com`, senha: SENHA, admin: true }); // prettier-ignore
      for (const k of ['ana', 'bia', 'adm'] as const)
        s[k] = (await entrar(restrito.app, `${P}${k}`, SENHA)).sessao!;
      conexao = await mysql.createConnection({
        socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
        user: usuarioBanco,
        password: senhaBanco,
        database: BANCO,
      });
    }, 60_000);

    afterAll(async () => {
      // O banco primeiro (configurações de volta, usuário descartável apagado), mesmo se algo
      // abaixo falhar: o banco de testes é dividido com os outros arquivos.
      try {
        if (raiz) {
          await definirSettings(raiz.deps.banco.db, antes);
          await limpar();
          await raiz.deps.banco.db.execute(sql.raw(`DROP USER IF EXISTS '${usuarioBanco}'@'localhost'`));
        }
      } finally {
        await conexao?.end();
        await restrito?.encerrar();
        await falsa?.parar();
        await imap?.encerrar();
        if (cert) apagarCertificado(cert);
        await raiz?.encerrar();
      }
    });

    it('agenda, notas e tarefas: criar, ler, editar, alternar, concluir e excluir', async () => {
      const ev = await ok(s.ana, 'POST', '/meu/agenda/eventos', {
        titulo: 'Reunião fictícia',
        dia: '2026-12-20',
        hora_inicio: '14:00',
        hora_fim: '15:00',
        lembrete_min: '30',
      });
      const idEv = ev.json<{ id: number }>().id;
      await ok(s.ana, 'GET', `/meu/agenda/eventos/${idEv}`);
      await ok(s.ana, 'GET', '/meu/agenda?mes=2026-12');
      await ok(s.ana, 'PUT', `/meu/agenda/eventos/${idEv}`, {
        titulo: 'Reunião fictícia 2',
        dia: '2026-12-21',
        hora_inicio: '09:00',
        hora_fim: '10:00',
      });
      const nt = await ok(s.ana, 'POST', '/meu/notas', { titulo: 'Nota fictícia', conteudo: '<p>texto</p>' });
      const idNt = nt.json<{ id: number }>().id;
      await ok(s.ana, 'GET', '/meu/notas');
      await ok(s.ana, 'PUT', `/meu/notas/${idNt}`, {
        titulo: 'Nota 2',
        conteudo: '<p>outro</p>',
        cor: 'amarelo',
      });
      await ok(s.ana, 'POST', `/meu/notas/${idNt}/fixar`);
      await ok(s.ana, 'POST', `/meu/notas/${idNt}/arquivar`);
      const tf = await ok(s.ana, 'POST', '/meu/tarefas', { titulo: 'Tarefa fictícia', prazo: '2026-12-22' });
      const idTf = tf.json<{ id: number }>().id;
      await ok(s.ana, 'GET', '/meu/tarefas');
      await ok(s.ana, 'PUT', `/meu/tarefas/${idTf}`, { titulo: 'Tarefa 2', prioridade: 'alta' });
      await ok(s.ana, 'PUT', `/meu/tarefas/${idTf}/situacao`, { situacao: 'concluida' });
      await ok(s.ana, 'GET', '/meu/hoje');
      await ok(s.ana, 'DELETE', `/meu/tarefas/${idTf}`);
      await ok(s.ana, 'DELETE', `/meu/notas/${idNt}`);
      await ok(s.ana, 'DELETE', `/meu/agenda/eventos/${idEv}`);
      expect(await q(sql`SELECT id FROM meu_eventos WHERE user_id = ${ids.ana}`)).toEqual([]);
    });

    it('solicitações e formulários: enviar, aceitar (vira tarefa), cancelar, responder e excluir', async () => {
      await ok(s.ana, 'GET', '/meu/pessoas?q=Restrit');
      const sol = await ok(s.ana, 'POST', '/meu/solicitacoes', {
        destinatario_id: ids.bia,
        titulo: 'Pedido fictício',
        mensagem: 'Detalhe',
        prazo: '2026-12-28',
        prioridade: 'alta',
      });
      const idSol = sol.json<{ id: number }>().id;
      await ok(s.bia, 'GET', `/meu/solicitacoes/${idSol}`);
      await ok(s.bia, 'POST', `/meu/solicitacoes/${idSol}/resposta`, {
        situacao: 'aceita',
        resposta: 'Feito',
      });
      const [t] = await q<{ origem: string }>(sql`SELECT origem FROM meu_tarefas WHERE user_id = ${ids.bia} AND origem_id = ${idSol}`); // prettier-ignore
      expect(t?.origem).toBe('solicitacao');
      const sol2 = await ok(s.ana, 'POST', '/meu/solicitacoes', {
        destinatario_id: ids.bia,
        titulo: 'Outro pedido',
      });
      await ok(s.ana, 'POST', `/meu/solicitacoes/${sol2.json<{ id: number }>().id}/cancelar`);
      await ok(s.ana, 'GET', '/meu/solicitacoes?aba=enviadas');

      const f = await ok(s.ana, 'POST', '/meu/formularios', {
        titulo: 'Formulário fictício',
        ativo: '1',
        campos: [
          { rotulo: 'Material', tipo: 'text' },
          { rotulo: 'Quantidade', tipo: 'number' },
        ],
      });
      const fid = f.json<{ id: number }>().id;
      await ok(s.ana, 'PUT', `/meu/formularios/${fid}`, {
        titulo: 'Formulário fictício 2',
        ativo: '1',
        campos: [
          { rotulo: 'Material', tipo: 'text', obrigatorio: '1' },
          { rotulo: 'Quantidade', tipo: 'number' },
        ],
      });
      const form = (await ok(s.bia, 'GET', `/meu/formularios/${fid}/responder`)).json<{
        campos: { id: number }[];
      }>();
      await ok(s.bia, 'POST', `/meu/formularios/${fid}/envios`, {
        campo: { [form.campos[0]!.id]: 'Luvas', [form.campos[1]!.id]: '12' },
      });
      await ok(s.ana, 'GET', '/meu/solicitacoes');
      // Com envios o formulário fica congelado (só desativar); sem envios, exclui (os campos vão junto).
      expect((await pedir(s.ana, 'DELETE', `/meu/formularios/${fid}`)).statusCode).toBe(409);
      await ok(s.ana, 'PUT', `/meu/formularios/${fid}`, { titulo: 'Formulário fictício 2', ativo: '0' });
      const f2 = await ok(s.ana, 'POST', '/meu/formularios', { titulo: 'Sem envios', ativo: '1', campos: [{ rotulo: 'P', tipo: 'text' }] }); // prettier-ignore
      await ok(s.ana, 'DELETE', `/meu/formularios/${f2.json<{ id: number }>().id}`);
    });

    it('caixa de e-mail pessoal: salvar a conta (upsert), abrir, listar, ler e trancar', async () => {
      await definirSettings(raiz.deps.banco.db, { 'meu.email.ativo': null });
      const conta = {
        usuario: CONTA,
        host: HOST_IMAP,
        porta: String(imap.porta),
        seguranca: 'ssl',
        caixa: 'INBOX',
        smtp_host: HOST_SMTP,
        smtp_porta: '465',
        smtp_seg: 'ssl',
      };
      await ok(s.ana, 'PUT', '/meu/email/conta', conta);
      await ok(s.ana, 'PUT', '/meu/email/conta', { ...conta, caixa: 'INBOX' });
      await ok(s.ana, 'POST', '/meu/email/abrir', { senha: SENHA_CAIXA });
      expect((await ok(s.ana, 'GET', '/meu/email')).json<Meu.ContaResposta>().aberta).toBe(true);
      await ok(s.ana, 'GET', '/meu/email/mensagens');
      await ok(s.ana, 'GET', '/meu/email/mensagens/3');
      await ok(s.ana, 'POST', '/meu/email/trancar');
      const [c] = await q<{ ultimo_ok: string | null }>(sql`SELECT ultimo_ok FROM meu_email_contas WHERE user_id = ${ids.ana}`); // prettier-ignore
      expect(c?.ultimo_ok).not.toBeNull();
    });

    it('Assistente: configurar (pela visão), testar, prévia, envio e o uso do mês', async () => {
      falsa.programa = () => ({ corpo: mensagemOk('- tarefa um\n- tarefa dois') });
      const r = await ok(s.adm, 'PUT', '/admin/assistente', {
        ativo: '1',
        chave: 'chave-api-ficticia-0000',
        modelo: 'modelo-teste-a',
        teto: '500',
        modelos: MODELOS,
      });
      expect(r.json().configuracao).toMatchObject({ ativo: true, temChave: true, modelo: 'modelo-teste-a' });
      await ok(s.adm, 'POST', '/admin/assistente/teste');
      await ok(s.ana, 'GET', '/meu/assistente');
      const pv = (
        await ok(s.ana, 'POST', '/meu/assistente/previa', {
          funcao: 'organizar',
          texto: 'lista fictícia',
          intencao: '',
        })
      ).json<Meu.PreviaResposta>();
      await ok(s.ana, 'POST', '/meu/assistente/envio', {
        funcao: pv.funcao,
        texto: pv.texto,
        assinatura: pv.assinatura,
        confirmo: '',
      });
      const uso = await q<{ ok: number; funcao: string }>(sql`SELECT ok, funcao FROM ia_uso WHERE user_id IN (${ids.ana}, ${ids.adm}) ORDER BY id`); // prettier-ignore
      expect(uso.map((u) => [u.funcao, u.ok])).toEqual([
        ['teste', 1],
        ['organizar', 1],
      ]);
      expect((await ok(s.adm, 'GET', '/admin/assistente')).json()).toMatchObject({ ativo: true });
      // A chave nunca fica em claro no banco.
      const [k] = await q<{ v: string }>(
        sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'ia.chave'`,
      );
      expect(k?.v).not.toContain('chave-api-ficticia');
    });

    it("meu-lembretes com esse usuário: executor php não roda; node grava o aviso e a marca d'água", async () => {
      const db = raiz.deps.banco.db;
      const relogio = new Date(Date.UTC(2026, 11, 16, 13, 0, 0)); // 16/12 10:00 em São Paulo
      await db.execute(sql`
      INSERT INTO meu_eventos (user_id, titulo, inicio, fim, dia_inteiro, lembrete_min, lembrete_em)
      VALUES (${ids.bia}, 'Compromisso fictício', '2026-12-16 10:20:00', '2026-12-16 11:00:00', 0, 30, '2026-12-16 09:50:00')`);
      const rodar = async () => {
        const linhas: string[] = [];
        const codigo = await executarTarefa('meu-lembretes', {
          banco: restrito.deps.banco,
          config: restrito.deps.config,
          modulos: [criarModuloMeu({ relogio: { agora: () => relogio } })],
          saida: (l) => linhas.push(l),
        });
        return { codigo, saida: linhas.join('\n') };
      };
      await definirSettings(db, { 'cron.executor': 'php', [CHAVE_MARCA_LEMBRETES]: '2026-12-16 09:40:00' });
      let r = await rodar();
      expect(r.codigo).toBe(Nucleo.SAIDA_TAREFA.ok);
      expect(await q(sql`SELECT id FROM notifications WHERE user_id = ${ids.bia} AND module = 'meu' AND type = 'lembrete'`)).toEqual([]); // prettier-ignore
      await definirSettings(db, { 'cron.executor': 'node' });
      r = await rodar();
      expect(r.codigo, r.saida).toBe(Nucleo.SAIDA_TAREFA.ok);
      expect(r.saida).toMatch(/avisos=1 compromissos=1/);
      expect(r.saida).not.toContain('fictício');
      const [marca] = await q<{ v: string }>(sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${CHAVE_MARCA_LEMBRETES}`); // prettier-ignore
      expect(marca?.v).toBe('2026-12-16 10:00:00');
      // A segunda rodada não repete o aviso.
      r = await rodar();
      expect(r.saida).toMatch(/avisos=0/);
      await definirSettings(db, { 'cron.executor': antes['cron.executor'] ?? null });
    });

    it('fora da lista: trocar dono ou autor, apagar pedidos, respostas e uso, ler quem usou o Assistente', async () => {
      const negado = /denied/;
      await expect(conexao.query('UPDATE meu_eventos SET user_id = 1 WHERE id = 0')).rejects.toThrow(negado);
      await expect(conexao.query('UPDATE meu_notas SET user_id = 1 WHERE id = 0')).rejects.toThrow(negado);
      await expect(conexao.query('UPDATE meu_tarefas SET origem_id = 1 WHERE id = 0')).rejects.toThrow(
        negado,
      );
      await expect(
        conexao.query('UPDATE meu_solicitacoes SET remetente_id = 1 WHERE id = 0'),
      ).rejects.toThrow(negado);
      await expect(conexao.query('UPDATE meu_formularios SET user_id = 1 WHERE id = 0')).rejects.toThrow(
        negado,
      );
      await expect(conexao.query('UPDATE meu_formulario_respostas SET resposta = 1 WHERE id = 0')).rejects.toThrow(negado); // prettier-ignore
      await expect(conexao.query('DELETE FROM meu_solicitacoes WHERE id = 0')).rejects.toThrow(negado);
      await expect(conexao.query('DELETE FROM meu_formulario_respostas WHERE id = 0')).rejects.toThrow(
        negado,
      );
      await expect(conexao.query('DELETE FROM meu_email_contas WHERE user_id = 0')).rejects.toThrow(negado);
      await expect(conexao.query('DELETE FROM ia_uso WHERE id = 0')).rejects.toThrow(negado);
      await expect(conexao.query('UPDATE ia_uso SET user_id = NULL WHERE id = 0')).rejects.toThrow(negado);
      await expect(conexao.query('UPDATE ia_uso SET funcao = 1 WHERE id = 0')).rejects.toThrow(negado);
      await expect(conexao.query('SELECT user_id FROM ia_uso LIMIT 1')).rejects.toThrow(negado);
      await expect(conexao.query('SELECT erro FROM ia_uso LIMIT 1')).rejects.toThrow(negado);
      await expect(conexao.query("UPDATE unificar_webapp_configuracoes SET setting_value = '0' WHERE setting_key = 'meu.email.ativo'")).resolves.toBeDefined(); // prettier-ignore
      const [linhas] = (await conexao.query(
        "SELECT setting_key FROM unificar_webapp_configuracoes WHERE setting_key = 'meu.email.ativo'",
      )) as unknown as [unknown[]];
      expect(linhas).toEqual([]);
    });
  },
);
