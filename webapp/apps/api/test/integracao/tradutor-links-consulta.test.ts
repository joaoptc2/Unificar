/**
 * sql/consultas/tradutor-links-producao.sql (etapa 11; webapp/docs/virada.md
 * V30; migracao-total.md §7.5 e §8.11, passo 14): a consulta somente
 * leitura que o dono roda na produção em T-7 e T0, agrupando
 * notifications.link pelos nomes dos parâmetros, sem valores nem ids.
 *
 * No banco de testes, dentro de uma transação desfeita no fim (a tabela fica
 * só com os links fictícios deste teste e volta como estava): os links que o
 * PHP grava (relativo, absoluto, com fragmento, a url dos Documentos), um
 * com nome e CPF fictícios na query, os sem link e um fora do formato. Cada
 * padrão devolvido (relativo ou absoluto) passa pelo tradutor e tem destino;
 * nenhum nome, CPF, id ou host aparece na saída; o arquivo só tem SELECT.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { MODULOS } from '../../src/modulos';
import { traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { RAIZ } from '../apoio/servidorPhp';
import { TOKEN_FICTICIO } from '../diferencial/gabaritos/enderecos';

const P = 'int11tl_';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const ARQUIVO = join(RAIZ, 'sql/consultas/tradutor-links-producao.sql');
const NOME = 'Pessoa+Ficticia+da+Consulta';
const CPF = '000.000.001-91';
/** Ids distintos o bastante para a busca na saída não achar outro número por acaso. */
const ID = (n: number) => String(987654300 + n);

/** Os links fictícios: [link, quantas vezes]. */
const LINKS: [string | null, number][] = [
  [`index.php?m=documentos&url=documents%2Fview&id=${ID(1)}`, 3],
  [`/index.php?m=rh&page=expirations&action=edit&id=${ID(2)}`, 2],
  [`https://portal.exemplo.test/index.php?m=manutencao&page=service-orders&action=view&id=${ID(3)}`, 1],
  [`index.php?m=chat&page=chat&channel_id=${ID(4)}#msg-${ID(5)}`, 1],
  [`index.php?m=enfermagem&page=pacientes&q=${NOME}&cpf=${CPF}`, 1],
  ['index.php?m=auth&a=notifications', 1],
  [`index.php?m=planejamento&page=plans&action=view&id=${ID(6)}`, 1],
  ['index.php?m=admin&a=module&slug=rh&tab=access', 1],
  [`index.php?m=documentos&url=documents/view/${ID(7)}`, 1],
  [`index.php?m=meu&page=solicitacoes&id=${ID(8)}&m=meu`, 1],
  [null, 2],
  ['', 1],
  ['/app/rh/ferias', 1],
];

let banco: Banco;
let usuario = 0;

const conexao = () => [
  ...(process.env.DB_HOST ? ['-h', process.env.DB_HOST, '-P', process.env.DB_PORT ?? '3306'] : []),
  '-u',
  process.env.DB_USER ?? 'root',
  ...(process.env.DB_PASSWORD ? [`-p${process.env.DB_PASSWORD}`] : []),
];

/** Os valores entre aspas simples do SQL (o mariadb do teste não usa NO_BACKSLASH_ESCAPES). */
const literal = (v: string | null) =>
  v === null ? 'NULL' : `'${v.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;

/** Roda o arquivo da consulta numa transação com só os links deste teste e a desfaz. */
function rodarConsulta(): string {
  const valores = LINKS.flatMap(([link, n]) =>
    Array.from({ length: n }, () => `(${usuario}, 'rh', ${literal(`${P}aviso`)}, ${literal(link)})`),
  );
  const entrada = [
    'START TRANSACTION;',
    'DELETE FROM notifications;',
    `INSERT INTO notifications (user_id, module, title, link) VALUES ${valores.join(', ')};`,
    readFileSync(ARQUIVO, 'utf8'),
    'ROLLBACK;',
  ].join('\n');
  return execFileSync('mariadb', [...conexao(), BANCO], { input: entrada, encoding: 'utf8' });
}

interface Padrao {
  formato: string;
  m: string;
  page: string;
  a: string;
  action: string;
  tab: string;
  slug: string;
  url: string;
  chaves: string;
  fragmento: string;
  links: number;
}

function lerPadroes(saida: string): { resumo: Record<string, number>; padroes: Padrao[] } {
  const linhas = saida.split('\n');
  const iResumo = linhas.findIndex((l) => l.startsWith('notificacoes\t'));
  const nomes = linhas[iResumo]!.split('\t');
  const valores = linhas[iResumo + 1]!.split('\t').map(Number);
  const resumo = Object.fromEntries(nomes.map((n, i) => [n, valores[i]!]));
  const iPadroes = linhas.findIndex((l) => l.startsWith('formato\t'));
  const cab = linhas[iPadroes]!.split('\t');
  const padroes = linhas
    .slice(iPadroes + 1)
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const c = l.split('\t');
      const o = Object.fromEntries(cab.map((n, i) => [n, c[i] ?? ''])) as Record<string, string>;
      return { ...o, links: Number(o.links) } as unknown as Padrao;
    });
  return { resumo, padroes };
}

/** A query de um padrão, com valores fictícios nas chaves que não são de rota. */
function consultaDoPadrao(p: Padrao): string {
  const rota: [string, string][] = (
    [
      ['m', p.m],
      ['page', p.page],
      ['a', p.a],
      ['action', p.action],
      ['tab', p.tab],
      ['slug', p.slug],
      ['url', p.url.replaceAll('(n)', '1')],
    ] as [string, string][]
  ).filter(([, v]) => v !== '');
  const deRota = new Set(['m', 'page', 'a', 'action', 'tab', 'slug', 'url']);
  const outras = p.chaves
    .split(',')
    .filter((k) => k !== '' && !deRota.has(k) && k !== '(outra)')
    .map((k): [string, string] => [k, k === 'token' ? TOKEN_FICTICIO : '1']);
  return [...rota, ...outras].map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2F/g, '/')}`).join('&');
}

beforeAll(async () => {
  banco = criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: BANCO,
  });
  await limparFixtures(banco.db, P);
  usuario = await criarUsuario(banco.db, { username: `${P}pessoa` });
});

afterAll(async () => {
  await limparFixtures(banco.db, P);
  await banco.encerrar();
});

describe('sql/consultas/tradutor-links-producao.sql', () => {
  it('o arquivo só tem SELECT (sem gravação, sem SET, sem INTO)', () => {
    const semComentario = readFileSync(ARQUIVO, 'utf8')
      .replace(/--[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const comandos = semComentario
      .split(';')
      .map((c) => c.trim())
      .filter(Boolean);
    expect(comandos.length).toBe(2);
    for (const c of comandos) expect(c).toMatch(/^(SELECT|WITH)\b/i);
    expect(semComentario).not.toMatch(
      /\b(INSERT|UPDATE|DELETE|REPLACE\s+INTO|DROP|ALTER|CREATE|GRANT|REVOKE|TRUNCATE|SET|CALL|LOCK|LOAD|HANDLER|RENAME|INTO|OUTFILE)\b/i,
    );
  });

  it('agrupa pelos nomes, sem valores nem ids, e cada padrão devolvido tem destino no tradutor', () => {
    const saida = rodarConsulta();
    const { resumo, padroes } = lerPadroes(saida);
    expect(resumo).toEqual({ notificacoes: 17, sem_link: 3, relativos: 12, absolutos: 1, outros: 1 });

    // LGPD: nenhum nome, CPF, id, host ou fragmento na saída.
    for (const proibido of [NOME, 'Ficticia', CPF, '000.000', 'portal.exemplo.test', 'msg-', P]) {
      expect(saida, proibido).not.toContain(proibido);
    }
    for (let n = 1; n <= 8; n++) expect(saida).not.toContain(ID(n));

    const chave = (p: Padrao) =>
      `${p.formato} ${p.m}|${p.page}|${p.a}|${p.action}|${p.tab}|${p.slug}|${p.url} [${p.chaves}] ${p.fragmento}`;
    expect(padroes.map((p) => `${chave(p)} ×${p.links}`).sort()).toEqual(
      [
        'relativo documentos||||||documents/view [id,m,url]  ×3',
        'relativo rh|expirations||edit||| [action,id,m,page]  ×2',
        'absoluto manutencao|service-orders||view||| [action,id,m,page]  ×1',
        'relativo chat|chat||||| [channel_id,m,page] sim ×1',
        'relativo enfermagem|pacientes||||| [cpf,m,page,q]  ×1',
        'relativo auth||notifications|||| [a,m]  ×1',
        'relativo planejamento|plans||view||| [action,id,m,page]  ×1',
        'relativo admin||module||access|rh| [a,m,slug,tab]  ×1',
        'relativo documentos||||||documents/view/(n) [m,url]  ×1',
        'relativo meu|solicitacoes||||| [id,m,page]  ×1',
        'outro |||||| []  ×1',
      ].sort(),
    );

    // Todo padrão do formato do PHP tem destino no tradutor, dentro de /app/.
    const semDestino: string[] = [];
    for (const p of padroes.filter((x) => x.formato !== 'outro')) {
      const d = traduzirEnderecoAntigo(
        consultaDoPadrao(p),
        { basePath: '/app', modulos: MODULOS },
        p.fragmento ? 'msg-1' : undefined,
      );
      if (d === null || !d.caminho.startsWith('/app/')) semDestino.push(chave(p));
    }
    expect(semDestino).toEqual([]);
  });
});
