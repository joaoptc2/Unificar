/**
 * Revisão 2 da parte (c) do RH, carga (docs/porte-rh-parte-c.md §19): numa
 * CÓPIA do banco de testes (apagada no fim), com dados fictícios:
 *
 *  - carga2-01: o despacho de um comunicado não prende a linha do
 *    comunicado — durante o envio de 300 e-mails (cada inserção na fila
 *    atrasada de propósito por um gatilho), a leitura do comunicado (que
 *    grava a leitura e confere a chave estrangeira) e um pedido sem relação
 *    terminam em menos de 1 s; uma falha no meio devolve a marca e o próximo
 *    salvamento manda só a quem faltou, sem repetir;
 *  - carga2-02: publicar para 2 000 pessoas um comunicado de ~2 MB (imagem
 *    embutida e texto longo) termina bem abaixo dos 60 s do Nginx, e cada
 *    linha da fila leva o corpo sem a imagem e com teto;
 *  - carga2-03: a lista com 200 comunicados de ~1 MB (corpo e HTML) não lê os
 *    corpos — 10 listas ao mesmo tempo ficam abaixo de 150 MB a mais de
 *    memória, e o trecho continua o do PHP (300 caracteres e "…");
 *  - carga2-04: o cartaz de um mês com 750 aniversariantes com foto de 5 MB é
 *    recusado (422) pelo tamanho dos arquivos, sem ler nenhuma foto.
 */
import { linkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expandir, MENSAGENS_INTRANET, presetsDoModulo, RH } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { AVISO_CORPO_NO_PORTAL } from '../../src/modulos/rh/comunicados';
import { corpoParaEmail } from '../../src/modulos/rh/despachoDeEmails';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';
import { apagarBanco, copiarBanco, nomeDaCopia } from '../apoio/nucleo';

const COPIA = nomeDaCopia('rh6cr2');
const P = 'rh6cr2_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
type Linha = Record<string, unknown>;

let amb: AmbienteTeste;
let pasta = '';
let sessao: Sessao;
const deps = { lento: 0, muitos: 0, cartaz: 0 };
const db = () => amb.deps.banco.db;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  return ((await db().execute(consulta)) as unknown as [Linha[]])[0];
}
const exec = (s: string) => db().execute(sql.raw(s));

const pedir = (method: 'GET' | 'POST' | 'PUT', url: string) =>
  amb.app.inject({ method, url: `${RHAPI}${url}`, ...comSessao(sessao) });
const enviar = (method: 'POST' | 'PUT', url: string, campos: Record<string, string>) => {
  const mp = multipart(campos);
  return amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    payload: mp.payload,
    ...comSessao(sessao, mp.headers),
  });
};

/** CPFs fictícios 000.000.0XX-XX que ainda não existem na cópia. */
let cpfs: () => string;
async function prepararCpfs(): Promise<void> {
  const usados = new Set(
    (await q(sql`SELECT cpf FROM rh_employees WHERE cpf LIKE '0000000%'`)).map((l) => String(l.cpf)),
  );
  let n = 9999;
  cpfs = () => {
    while (n >= 0) {
      const c = `0000000${String(n--).padStart(4, '0')}`;
      if (!usados.has(c)) return c;
    }
    throw new Error('sem CPF fictício livre');
  };
}

async function departamento(nome: string): Promise<number> {
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}${nome}`}, 1)`);
  return Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}${nome}`}`))[0]!.id);
}

async function funcionarios(
  qtd: number,
  depto: number,
  rotulo: string,
  extra: (i: number) => { nascimento?: string; foto?: string | null } = () => ({}),
): Promise<void> {
  for (let i = 0; i < qtd; i += 500) {
    const lote = Array.from({ length: Math.min(500, qtd - i) }, (_v, k) => {
      const n = i + k;
      const x = extra(n);
      return sql`(${`${P}${rotulo} ${n}`}, ${cpfs()}, ${x.nascimento ?? '1990-06-15'}, 'O',
        ${`${P}${rotulo}${n}@example.com`}, '2020-01-01', 'CLT', 'ativo', ${depto}, ${x.foto ?? null})`;
    });
    await db().execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, admission_date, contract_type,
                                status, department_id, photo)
      VALUES ${sql.join(lote, sql`, `)}`);
  }
}

/** O pico de RSS (MB acima do início) enquanto `fazer` roda. */
async function picoDeMemoria<T>(fazer: () => Promise<T>): Promise<{ valor: T; picoMb: number }> {
  globalThis.gc?.();
  const base = process.memoryUsage().rss;
  let pico = base;
  const t = setInterval(() => {
    pico = Math.max(pico, process.memoryUsage().rss);
  }, 10);
  try {
    const valor = await fazer();
    pico = Math.max(pico, process.memoryUsage().rss);
    return { valor, picoMb: (pico - base) / 1048576 };
  } finally {
    clearInterval(t);
  }
}

beforeAll(async () => {
  copiarBanco(COPIA);
  pasta = mkdtempSync(join(tmpdir(), 'rh6cr2-'));
  const uploads = join(pasta, 'uploads');
  const storage = join(pasta, 'storage');
  for (const r of [join(uploads, 'rh', 'fotos'), join(storage, 'uploads', 'rh'), join(storage, 'logs')]) {
    mkdirSync(r, { recursive: true });
  }
  amb = await montarAmbiente({ extra: { DB_NAME: COPIA, UPLOADS_DIR: uploads, STORAGE_DIR: storage } });
  await definirModuloAtivo(db(), 'rh', true);
  await prepararCpfs();
  const id = await criarUsuario(db(), {
    username: `${P}gestor`,
    hash: await gerarHashSenha(SENHA),
    email: `${P}gestor@example.com`,
  });
  await conceder(db(), 'user', id, 'rh', expandir('rh', presetsDoModulo('rh').rh!.chaves));
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
  deps.lento = await departamento('Setor lento');
  deps.muitos = await departamento('Setor grande');
  deps.cartaz = await departamento('Setor cartaz');
  await funcionarios(300, deps.lento, 'Lento');
  await funcionarios(2000, deps.muitos, 'Grande');
}, 180_000);

afterAll(async () => {
  await amb?.encerrar();
  apagarBanco(COPIA);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
describe('carga2-01: o despacho não prende o comunicado', () => {
  it('durante 300 e-mails lentos, a leitura do comunicado e outro pedido terminam em < 1 s', async () => {
    await exec(`
      CREATE TRIGGER rh6cr2_lento BEFORE INSERT ON mail_queue FOR EACH ROW
      BEGIN
        IF NEW.subject LIKE '%rh6cr2_lento%' THEN SET @rh6cr2 = SLEEP(0.008); END IF;
      END`);
    try {
      const r = await enviar('POST', '/comunicados', {
        titulo: `${P}lento`,
        resumo: 'Resumo fictício',
        corpoHtml: '<p>Corpo fictício.</p>',
        tipo: 'informativo',
        departamentoId: String(deps.lento),
        enviarEmail: '1',
      });
      expect(r.statusCode, r.body).toBe(201);
      const id = r.json<{ id: number }>().id;
      const publicando = pedir('POST', `/comunicados/${id}/publicar`);
      // Espera a fila começar a receber (o gatilho dormindo numa inserção;
      // o INFO mostra a instrução do gatilho, não o INSERT).
      let comecou = false;
      for (let i = 0; i < 200 && !comecou; i++) {
        const [l] = await q(sql`
          SELECT COUNT(*) AS n FROM information_schema.PROCESSLIST
           WHERE STATE = 'User sleep' AND DB = DATABASE()`);
        comecou = Number(l!.n) > 0;
        if (!comecou) await new Promise((ok) => setTimeout(ok, 10));
      }
      expect(comecou, 'o despacho começou a enfileirar').toBe(true);
      const medir = async (url: string) => {
        const t0 = performance.now();
        const resp = await pedir('GET', url);
        return { status: resp.statusCode, ms: performance.now() - t0 };
      };
      const [leitura, outro] = await Promise.all([medir(`/comunicados/${id}`), medir('/pesquisas')]);
      const fim = await publicando;
      expect(fim.statusCode, fim.body).toBe(200);
      expect(leitura.status).toBe(200);
      expect(outro.status).toBe(200);
      expect(leitura.ms, 'leitura do comunicado durante o despacho').toBeLessThan(1000);
      expect(outro.ms, 'pedido sem relação durante o despacho').toBeLessThan(1000);
      expect(fim.json<{ mensagem: string }>().mensagem).toContain('300 e-mail(s) enfileirado(s)');
      const [n] = await q(
        sql`SELECT COUNT(*) AS n FROM mail_queue WHERE ref_type = 'announcement' AND ref_id = ${id}`,
      );
      expect(Number(n!.n)).toBe(300);
    } finally {
      await exec('DROP TRIGGER IF EXISTS rh6cr2_lento');
    }
  }, 60_000);

  it('falha no segundo lote: a marca volta; salvar de novo manda só a quem faltou', async () => {
    const alvo = `${P}lento250@example.com`;
    await exec(`
      CREATE TRIGGER rh6cr2_falha BEFORE INSERT ON mail_queue FOR EACH ROW
      BEGIN
        IF NEW.to_email = '${alvo}' AND NEW.subject LIKE '%rh6cr2_parcial%' THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falha de teste';
        END IF;
      END`);
    const campos = {
      titulo: `${P}parcial`,
      corpoHtml: '<p>Corpo fictício.</p>',
      tipo: 'informativo',
      departamentoId: String(deps.lento),
      enviarEmail: '1',
      publicarAgora: '1',
    };
    const criado = { id: 0 };
    try {
      const r = await enviar('POST', '/comunicados', campos);
      expect(r.statusCode, r.body).toBe(201);
      criado.id = r.json<{ id: number }>().id;
      const id = criado.id;
      expect(r.json<{ mensagem: string }>().mensagem).toContain(
        RH.MENSAGENS_RH_PARTE_C.despachoPendente.trim(),
      );
      const [l] = await q(sql`SELECT emailed_at FROM rh_announcements WHERE id = ${id}`);
      expect(l!.emailed_at).toBeNull();
      const [n] = await q(
        sql`SELECT COUNT(*) AS n FROM mail_queue WHERE ref_type = 'announcement' AND ref_id = ${id}`,
      );
      expect(Number(n!.n)).toBe(200); // o primeiro lote entrou
    } finally {
      await exec('DROP TRIGGER IF EXISTS rh6cr2_falha');
    }
    const r2 = await enviar('PUT', `/comunicados/${criado.id}`, campos);
    expect(r2.statusCode, r2.body).toBe(200);
    expect(r2.json<{ mensagem: string }>().mensagem).toContain('100 e-mail(s) enfileirado(s)');
    const [t] = await q(sql`
      SELECT COUNT(*) AS n, COUNT(DISTINCT to_email) AS d FROM mail_queue
       WHERE ref_type = 'announcement' AND ref_id = ${criado.id}`);
    expect([Number(t!.n), Number(t!.d)]).toEqual([300, 300]);
  }, 60_000);
});

// ---------------------------------------------------------------------------
describe('carga2-02: o corpo do e-mail sem imagem embutida e com teto', () => {
  it('a imagem embutida sai e o texto fica; acima do teto, o aviso', () => {
    const img = `<img src="data:image/png;base64,${'A'.repeat(1000)}" alt="">`;
    expect(corpoParaEmail(`<p>Olá</p>${img}<p>fim</p>`, 'aviso')).toEqual({
      corpo: '<p>Olá</p><p>fim</p>',
      cortado: false,
    });
    expect(corpoParaEmail(`<p>${'x'.repeat(RH.LIMITES_RH_PARTE_C.bytesCorpoEmail)}</p>`, 'aviso')).toEqual({
      corpo: '<p>aviso</p>',
      cortado: true,
    });
    const externa = '<p><img src="https://example.com/a.png" alt=""></p>';
    expect(corpoParaEmail(externa, 'aviso').corpo).toBe(externa);
  });

  it('publicar para 2 000 pessoas um comunicado de ~2 MB termina bem abaixo de 60 s', async () => {
    // Duas imagens embutidas de ~950 KB e ~57 KB de texto (o texto puro cabe na
    // coluna `body`, TEXT de 64 KB, como no PHP).
    const imagem = `<p><img src="data:image/png;base64,${'A'.repeat(950_000)}" alt=""></p>`;
    const corpoHtml = `<p>Texto fictício.</p>${imagem}<p>${'Texto longo fictício. '.repeat(2_500)}</p>${imagem}`;
    const t0 = performance.now();
    const r = await enviar('POST', '/comunicados', {
      titulo: `${P}grande`,
      corpoHtml,
      tipo: 'informativo',
      departamentoId: String(deps.muitos),
      enviarEmail: '1',
      publicarAgora: '1',
    });
    const ms = performance.now() - t0;
    expect(r.statusCode, r.body.slice(0, 300)).toBe(201);
    expect(ms).toBeLessThan(20_000);
    const id = r.json<{ id: number }>().id;
    const [l] = await q(sql`
      SELECT COUNT(*) AS n, MAX(LENGTH(body_html)) AS maior,
             SUM(body_html LIKE '%data:image%') AS com_imagem,
             SUM(body_html LIKE ${`%${AVISO_CORPO_NO_PORTAL}%`}) AS com_aviso
        FROM mail_queue WHERE ref_type = 'announcement' AND ref_id = ${id}`);
    expect(Number(l!.n)).toBe(2000);
    expect(Number(l!.maior)).toBeLessThan(RH.LIMITES_RH_PARTE_C.bytesCorpoEmail + 20_000);
    expect(Number(l!.com_imagem)).toBe(0);
    expect(Number(l!.com_aviso)).toBe(2000);
  }, 60_000);
});

// ---------------------------------------------------------------------------
describe('carga2-03: a lista não lê os corpos', () => {
  it('200 comunicados de ~1 MB: 10 listas ao mesmo tempo com pouca memória e o trecho do PHP', async () => {
    await exec(`
      INSERT INTO rh_announcements (title, summary, body, body_html, type, published_at, show_in_portal, send_email)
      SELECT CONCAT('${P}lista ', s.n), NULL, CONCAT(REPEAT('á', 299), 'bc', REPEAT('x', 60000)),
             CONCAT('<p>', REPEAT('y', 1048576), '</p>'), 'informativo', NOW(), 1, 0
        FROM (SELECT a.n * 10 + b.n AS n FROM
               (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
                UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9
                UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12 UNION ALL SELECT 13
                UNION ALL SELECT 14 UNION ALL SELECT 15 UNION ALL SELECT 16 UNION ALL SELECT 17
                UNION ALL SELECT 18 UNION ALL SELECT 19) a,
               (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
                UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b
             ) s`);
    const { valor, picoMb } = await picoDeMemoria(() =>
      Promise.all(Array.from({ length: 10 }, () => pedir('GET', '/comunicados'))),
    );
    for (const r of valor) expect(r.statusCode).toBe(200);
    expect(picoMb, 'memória a mais durante 10 listas').toBeLessThan(150);
    const itens = valor[0]!.json<{ itens: RH.ComunicadoDaLista[] }>().itens;
    const meu = itens.find((i) => i.titulo.startsWith(`${P}lista`));
    expect(meu?.trecho).toBe(`${'á'.repeat(299)}b…`);
  }, 120_000);
});

// ---------------------------------------------------------------------------
describe('carga2-04: o cartaz mede as fotos antes de lê-las', () => {
  it('750 aniversariantes com foto de 5 MB: 422 rápido, sem ler as fotos', async () => {
    const fotos = join(pasta, 'uploads', 'rh', 'fotos');
    const original = join(fotos, `${P}original.jpg`);
    const jpeg = Buffer.alloc(5 * 1024 * 1024);
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]).copy(jpeg);
    writeFileSync(original, jpeg);
    // Ligações do mesmo arquivo: 750 fotos de 5 MB sem ocupar 3,7 GB do disco.
    for (let i = 0; i < 750; i++) linkSync(original, join(fotos, `${P}f${i}.jpg`));
    await funcionarios(750, deps.cartaz, 'Aniversario', (i) => ({
      nascimento: `1990-03-${String((i % 28) + 1).padStart(2, '0')}`,
      foto: `fotos/${P}f${i}.jpg`,
    }));
    const { valor: r, picoMb } = await picoDeMemoria(async () => {
      const t0 = performance.now();
      const resp = await pedir('GET', `/aniversariantes/cartaz?mes=3&ano=2026&departamento=${deps.cartaz}`);
      return { resp, ms: performance.now() - t0 };
    });
    expect(r.resp.statusCode, r.resp.body.slice(0, 300)).toBe(422);
    expect(r.resp.body).toContain(MENSAGENS_INTRANET.papelGrandeDemais);
    expect(r.ms).toBeLessThan(5_000);
    expect(picoMb, 'memória a mais no cartaz recusado').toBeLessThan(100);
  }, 120_000);
});
