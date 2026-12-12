/**
 * Diferencial da TELA DE AUDITORIA contra o PHP (docs/porte-nucleo.md §7.1;
 * NC34, NC36, NC37): as mesmas linhas semeadas; a tela do PHP (o HTML que o
 * administrador global vê, lido pelo ServidorPhp) × a rota do Node — as
 * mesmas linhas, na mesma ordem, com a mesma data formatada, usuário, módulo
 * e entidade; o filtro por módulo (com o PDN3 como divergência aprovada); o
 * IP comparado mascarado (XN10); a atividade recente da Visão geral (12
 * linhas). E a gravação pela linha de comando (usuário nulo e IP vazio).
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Nucleo } from '@unificar/shared';
import { registrarAuditoria } from '../../src/nucleo/auditoria';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { consultarNucleoPhp } from '../apoio/nucleo';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const PREFIXO = 'nucauddif_';
const SENHA = 'Senha@Ficticia1';
const MARCA = 'auditoria-diferencial';
let amb: AmbienteTeste;
let servidor: ServidorPhp;
let php: ClientePhp;
let sessao: Sessao;
let admin = 0;

beforeAll(async () => {
  amb = await montarAmbiente();
  const { db } = amb.deps.banco;
  await limparFixtures(db, PREFIXO);
  admin = await criarUsuario(db, {
    username: `${PREFIXO}admin`,
    senha: SENHA,
    admin: true,
    nome: 'Administrador Fictício',
  });
  const comum = await criarUsuario(db, {
    username: `${PREFIXO}comum`,
    senha: SENHA,
    nome: 'Pessoa & <Comum>',
  });
  await db.execute(sql`DELETE FROM audit_log WHERE action LIKE ${`${MARCA}%`}`);
  const linhas: [number | null, string | null, string, string | null, string | null, string | null][] = [
    [admin, 'documentos', `${MARCA}.criar`, 'doc_documents', '12', '10.0.0.5'],
    [comum, null, `${MARCA}.login`, 'users', String(comum), '2001:db8:1:2:3:4:5:6'],
    [null, 'core', `${MARCA}.limpeza`, 'settings', null, ''],
    [comum, 'core', `${MARCA}.sem-entidade`, null, null, '::ffff:192.168.0.9'],
    [admin, 'admin', `${MARCA}.layout`, null, '7', '127.0.0.1'],
    [9999999, 'intranet', `${MARCA}.usuario-removido`, '#estranha#', ' 3 ', 'lixo'],
  ];
  for (let i = 0; i < 70; i++)
    linhas.push([
      comum,
      i % 3 ? 'documentos' : null,
      `${MARCA}.lote${i}`,
      'doc_documents',
      String(i),
      '10.1.2.3',
    ]);
  for (const [u, m, acao, ent, id, ip] of linhas) {
    await db.execute(sql`INSERT INTO audit_log (user_id, module, action, entity, entity_id, ip_address)
                         VALUES (${u}, ${m}, ${acao}, ${ent}, ${id}, ${ip})`);
  }
  servidor = await ServidorPhp.iniciar(
    process.env.DB_NAME ?? 'unificar_webapp_test',
    {},
    { sessoesProprias: true },
  );
  php = new ClientePhp(servidor.url);
  await php.entrar(`${PREFIXO}admin`, SENHA);
  const e = await entrar(amb.app, `${PREFIXO}admin`, SENHA);
  sessao = e.sessao!;
}, 60_000);

afterAll(async () => {
  const { db } = amb.deps.banco;
  await servidor?.parar();
  await db.execute(
    sql`DELETE FROM audit_log WHERE action LIKE ${`${MARCA}%`} OR action = ${Nucleo.ACAO_IP_REVELADO}`,
  );
  await limparFixtures(db, PREFIXO);
  await amb.encerrar();
});

const desescapar = (t: string) =>
  t
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();

interface LinhaTela {
  quando: string;
  usuario: string;
  modulo: string;
  acao: string;
  entidade: string;
  ip: string;
}

/** As linhas da tabela da tela do PHP (admin.php:1418-1434). */
function linhasDoPhp(html: string): LinhaTela[] {
  const corpo = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
  return [...corpo.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => {
    const tds = [...m[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) =>
      desescapar(c[1]!.replace(/<[^>]+>/g, '')),
    );
    return {
      quando: tds[0]!,
      usuario: tds[1]!,
      modulo: tds[2]!,
      acao: tds[3]!,
      entidade: tds[4]!,
      ip: tds[5]!,
    };
  });
}

/** A linha do Node como a tela do app a mostraria. */
function comoTela(l: Nucleo.LinhaAuditoria): LinhaTela {
  const [d, h] = l.em.split(' ');
  const [a, mes, dia] = d!.split('-');
  return {
    quando: `${dia}/${mes}/${a} ${h}`,
    usuario: l.usuario ?? '—',
    modulo: l.modulo ?? 'core',
    acao: l.acao,
    entidade: l.entidade,
    ip: l.ipMascarado ?? '',
  };
}

async function paginaNode(modulo = '', antes = ''): Promise<Nucleo.PaginaAuditoria> {
  const r = await amb.app.inject({
    method: 'GET',
    url: `${API}/admin/auditoria?modulo=${encodeURIComponent(modulo)}&antes=${antes}`,
    ...comSessao(sessao),
  });
  expect(r.statusCode).toBe(200);
  return r.json();
}

describe('tela de auditoria: o HTML do PHP × a rota do Node (NC36)', () => {
  it('as mesmas linhas, na mesma ordem, com o IP mascarado; e a paginação anda até o fim das 300', async () => {
    const tela = linhasDoPhp((await php.get('index.php?m=admin&a=audit')).corpo);
    expect(tela.length).toBeGreaterThan(70);
    const node: LinhaTela[] = [];
    let antes = '';
    while (node.length < tela.length) {
      const p = await paginaNode('', antes);
      node.push(...p.itens.map(comoTela));
      if (!p.proximoAntes) break;
      antes = String(p.proximoAntes);
    }
    expect(node.slice(0, tela.length)).toEqual(
      tela.map((l) => ({ ...l, ip: Nucleo.mascararIp(l.ip) ?? '' })),
    );
  });

  it('filtro por módulo igual; "core" traz também as linhas sem módulo (PDN3)', async () => {
    const doc = linhasDoPhp((await php.get('index.php?m=admin&a=audit&module=documentos')).corpo);
    expect((await paginaNode('documentos')).itens.map(comoTela)).toEqual(
      doc.slice(0, Nucleo.AUDITORIA_POR_PAGINA).map((l) => ({ ...l, ip: Nucleo.mascararIp(l.ip) ?? '' })),
    );
    const core = linhasDoPhp((await php.get('index.php?m=admin&a=audit&module=core')).corpo);
    const coreNode = (await paginaNode('core')).itens;
    expect(coreNode.some((l) => l.modulo === null)).toBe(true);
    // As linhas com module = 'core' do PHP estão todas no Node, na mesma ordem.
    expect(coreNode.filter((l) => l.modulo === 'core').map(comoTela)).toEqual(
      core
        .slice(0, coreNode.filter((l) => l.modulo === 'core').length)
        .map((l) => ({ ...l, ip: Nucleo.mascararIp(l.ip) ?? '' })),
    );
    expect((await paginaNode('modulo-que-nao-existe')).itens).toEqual([]);
  });

  it('as opções do filtro começam por core e admin, seguidas dos módulos instalados', async () => {
    const html = (await php.get('index.php?m=admin&a=audit')).corpo;
    const opcoesPhp = [...html.matchAll(/<option value="([^"]*)"/g)]
      .map((m) => m[1]!)
      .filter((v) => v !== '');
    expect((await paginaNode()).modulos).toEqual(opcoesPhp);
  });

  it('atividade recente da Visão geral: as 12 últimas', async () => {
    const html = (await php.get('index.php?m=admin')).corpo;
    const i = html.indexOf('Atividade recente');
    expect(i).toBeGreaterThan(0);
    const trecho = html.slice(html.indexOf('<tbody>', i), html.indexOf('</tbody>', i));
    const tela = [...trecho.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => {
      const tds = [...m[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) =>
        desescapar(c[1]!.replace(/<[^>]+>/g, '')),
      );
      return { quando: tds[0], usuario: tds[1], modulo: tds[2], acao: tds[3] };
    });
    const r = await amb.app.inject({
      method: 'GET',
      url: `${API}/admin/auditoria/recentes`,
      ...comSessao(sessao),
    });
    const node = r.json<Nucleo.AtividadeRecente>().itens.map((l) => {
      const [d, h] = l.em.split(' ');
      const [, mes, dia] = d!.split('-');
      return {
        quando: `${dia}/${mes} ${h!.slice(0, 5)}`,
        usuario: l.usuario ?? '—',
        modulo: l.modulo ?? 'core',
        acao: l.acao,
      };
    });
    expect(node).toEqual(tela);
    expect(node).toHaveLength(Nucleo.ATIVIDADE_RECENTE_LINHAS);
  });
});

describe('gravação pela linha de comando (NC34)', () => {
  it('Audit::log × registrarAuditoria: usuário nulo, IP vazio, detalhes como o json_encode', async () => {
    const { db } = amb.deps.banco;
    const detalhes = { registros: 12, texto: 'barra / e acento ç', unicode: ' ' };
    consultarNucleoPhp([
      {
        tipo: 'auditar',
        acao: `${MARCA}.cli`,
        entidade: 'settings',
        entidadeId: null,
        detalhes,
        modulo: 'core',
      },
    ]);
    await registrarAuditoria(
      db,
      {
        acao: `${MARCA}.cli`,
        entidade: 'settings',
        entidadeId: null,
        detalhes,
        usuarioId: null,
        modulo: 'core',
        ip: '',
      },
      amb.app.log,
    );
    const r = (await db.execute(
      sql`SELECT user_id, module, action, entity, entity_id, details, ip_address FROM audit_log WHERE action = ${`${MARCA}.cli`} ORDER BY id`,
    )) as unknown as [unknown[]];
    expect(r[0]).toHaveLength(2);
    expect(r[0][1]).toEqual(r[0][0]);
  });
});
