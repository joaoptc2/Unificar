/**
 * Diferencial dos fluxos do Meu espaço (docs/porte-meu-espaco.md §7.1): o
 * PHP de verdade (php -S em 127.0.0.1, numa cópia do banco) e o app (noutra
 * cópia, do mesmo estado) recebem o mesmo gesto da pessoa, passo a passo;
 * depois de cada passo as linhas de meu_*, os avisos (notifications) e a
 * auditoria das duas cópias são comparadas linha a linha. Os ids coincidem
 * (mesmo estado, mesma ordem de gravação).
 *
 * Divergências aplicadas ao lado do PHP, explícitas: XMS19 (o link do aviso
 * é gravado relativo, `index.php?...`, sem o host do PHP). Datas de gravação
 * (respondida_em, concluida_em) comparam só "preenchida ou não".
 *
 * Depois, as leituras nos dois sentidos: as funções do lib.php (pelo
 * harness test/diferencial/php/meu.php) e as consultas do app leem CADA
 * cópia — a gravada pelo PHP e a gravada pelo app — e dão os mesmos ids na
 * mesma ordem; e o resumo do mês e o saldo do Assistente leem as mesmas
 * linhas de ia_uso nos dois lados.
 *
 * Porta do php -S: MEU_FLUXOS_PORTA_PHP, senão 9402 (a da etapa 8).
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Meu } from '@unificar/shared';
import { resumoDoMes, saldoParaTela } from '../../src/nucleo/assistente/uso';
import { listar as listarSolicitacoes } from '../../src/modulos/meu/solicitacoes';
import {
  eventosDoPeriodo,
  notasDaPessoa,
  pendentesRecebidas,
  tarefasAbertas,
} from '../../src/modulos/meu/organizacao';
import { meu as formularioDoDono } from '../../src/modulos/meu/formularios';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import {
  apagarBanco,
  bancoDaCopia,
  BANCO_TESTE,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
} from '../apoio/nucleo';
import { ClientePhp, CONFIG_PHP, ServidorPhp } from '../apoio/servidorPhp';

const P = 'meu8f_';
const SENHA = 'Senha@Ficticia1';
const PORTA_PHP = process.env.MEU_FLUXOS_PORTA_PHP ? Number(process.env.MEU_FLUXOS_PORTA_PHP) : 9402;
const COPIA_PHP = nomeDaCopia('fluxo_php');
const COPIA_NODE = nomeDaCopia('fluxo_node');
const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), 'php/meu.php');

type Nome = 'ana' | 'bia';
const ids = {} as Record<Nome, number>;
let servidor: ServidorPhp;
let amb: AmbienteTeste;
let bancoPhp: Banco;
const php = {} as Record<Nome, ClientePhp>;
const node = {} as Record<Nome, Sessao>;

function lerPhp<T>(banco: string, consultas: ({ tipo: string } & Record<string, unknown>)[]): T[] {
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [HARNESS], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: banco },
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

async function app(quem: Nome, metodo: string, url: string, corpo?: unknown) {
  const r = await amb.app.inject({
    method: metodo as 'GET',
    url: `${API}/meu${url}`,
    ...comSessao(node[quem]),
    ...(corpo === undefined ? {} : { payload: corpo as Record<string, unknown> }),
  });
  expect(r.statusCode, `${metodo} ${url}: ${r.body.slice(0, 200)}`).toBeLessThan(300);
  return r.json<{ id?: number }>();
}

const urlPhp = (page: string, extra = '') => `index.php?m=meu&page=${page}${extra}`;

type Linha = Record<string, unknown>;
interface Foto {
  eventos: Linha[];
  notas: Linha[];
  tarefas: Linha[];
  solicitacoes: Linha[];
  formularios: Linha[];
  campos: Linha[];
  respostas: Linha[];
  avisos: Linha[];
  auditoria: Linha[];
  contas: Linha[];
}

async function linhas(b: Banco, q: ReturnType<typeof sql>): Promise<Linha[]> {
  return ((await b.db.execute(q)) as unknown as [Linha[]])[0].map((l) => ({ ...l }));
}

async function foto(b: Banco): Promise<Foto> {
  const pessoas = sql`(${ids.ana}, ${ids.bia})`;
  return {
    eventos: await linhas(
      b,
      sql`SELECT id, user_id, titulo, descricao, local, inicio, fim, dia_inteiro, cor, lembrete_min, lembrete_em
      FROM meu_eventos WHERE user_id IN ${pessoas} ORDER BY id`,
    ),
    notas: await linhas(
      b,
      sql`SELECT id, user_id, titulo, conteudo, cor, fixada, arquivada FROM meu_notas WHERE user_id IN ${pessoas} ORDER BY id`,
    ),
    tarefas: await linhas(
      b,
      sql`SELECT id, user_id, titulo, detalhe, prazo, prioridade, situacao, concluida_em IS NOT NULL AS concluida,
      origem, origem_id FROM meu_tarefas WHERE user_id IN ${pessoas} ORDER BY id`,
    ),
    solicitacoes: await linhas(
      b,
      sql`SELECT id, remetente_id, destinatario_id, formulario_id, titulo, mensagem, prioridade, prazo, situacao,
      resposta, respondida_em IS NOT NULL AS respondida, tarefa_id FROM meu_solicitacoes WHERE remetente_id IN ${pessoas} ORDER BY id`,
    ),
    formularios: await linhas(
      b,
      sql`SELECT id, user_id, titulo, descricao, ativo FROM meu_formularios WHERE user_id IN ${pessoas} ORDER BY id`,
    ),
    campos: await linhas(
      b,
      sql`SELECT c.id, c.formulario_id, c.rotulo, c.tipo, c.opcoes, c.obrigatorio, c.ajuda, c.ordem
      FROM meu_formulario_campos c JOIN meu_formularios f ON f.id = c.formulario_id WHERE f.user_id IN ${pessoas} ORDER BY c.id`,
    ),
    respostas: await linhas(
      b,
      sql`SELECT r.solicitacao_id, r.campo_id, r.nota, r.resposta FROM meu_formulario_respostas r
      JOIN meu_solicitacoes s ON s.id = r.solicitacao_id WHERE s.remetente_id IN ${pessoas} ORDER BY r.solicitacao_id, r.campo_id`,
    ),
    avisos: await linhas(
      b,
      sql`SELECT user_id, module, type, title, message, link FROM notifications
      WHERE user_id IN ${pessoas} AND module = 'meu' ORDER BY id`,
    ),
    auditoria: await linhas(
      b,
      sql`SELECT user_id, module, action, entity, entity_id, details FROM audit_log
      WHERE user_id IN ${pessoas} AND action LIKE 'meu.%' ORDER BY id`,
    ),
    contas: await linhas(
      b,
      sql`SELECT user_id, host, porta, seguranca, usuario, caixa, smtp_host, smtp_porta, smtp_seg, ativo, ultimo_ok
      FROM meu_email_contas WHERE user_id IN ${pessoas} ORDER BY user_id`,
    ),
  };
}

/** XMS19: o link do aviso no app é relativo (o PHP grava a URL absoluta do próprio host). */
function comDivergencias(f: Foto): Foto {
  return {
    ...f,
    avisos: f.avisos.map((a) => ({
      ...a,
      link: (typeof a.link === 'string' ? a.link : '').replace(`${servidor.url}/`, ''),
    })),
  };
}

async function passo(
  nome: string,
  noPhp: () => Promise<unknown>,
  noApp: () => Promise<unknown>,
): Promise<void> {
  await noPhp();
  await noApp();
  const [fp, fa] = [await foto(bancoPhp), await foto(amb.deps.banco)];
  expect(fa, nome).toEqual(comDivergencias(fp));
}

beforeAll(async () => {
  const base = bancoDaCopia(BANCO_TESTE);
  try {
    await base.db.execute(
      sql`DELETE s FROM meu_solicitacoes s JOIN users u ON u.id = s.remetente_id WHERE u.username LIKE ${`${P}%`}`,
    );
    await limparFixtures(base.db, P);
    ids.ana = await criarUsuario(base.db, {
      username: `${P}ana`,
      nome: 'Ana Fluxo Meu',
      email: `${P}ana@example.com`,
      senha: SENHA,
    });
    ids.bia = await criarUsuario(base.db, {
      username: `${P}bia`,
      nome: 'Bia Fluxo Meu',
      email: `${P}bia@example.com`,
      senha: SENHA,
    });
  } finally {
    await base.encerrar();
  }
  copiarBanco(COPIA_PHP);
  copiarBanco(COPIA_NODE);
  bancoPhp = bancoDaCopia(COPIA_PHP);
  servidor = await ServidorPhp.iniciar(COPIA_PHP, {}, { sessoesProprias: true, porta: PORTA_PHP });
  amb = await montarAmbiente({
    extra: { DB_NAME: COPIA_NODE, REDIS_PREFIX: `meu8:${randomBytes(4).toString('hex')}:` },
  });
  for (const n of ['ana', 'bia'] as const) {
    php[n] = new ClientePhp(servidor.url);
    await php[n].entrar(`${P}${n}`, SENHA);
    node[n] = (await entrar(amb.app, `${P}${n}`, SENHA)).sessao!;
  }
}, 180_000);

afterAll(async () => {
  await amb?.encerrar();
  await servidor?.parar();
  await bancoPhp?.encerrar();
  apagarBanco(COPIA_PHP);
  apagarBanco(COPIA_NODE);
  const base = bancoDaCopia(BANCO_TESTE);
  try {
    await limparFixtures(base.db, P);
  } finally {
    await base.encerrar();
  }
});

describe('fluxos do Meu espaço: o mesmo gesto no PHP e no app', () => {
  it('as duas cópias partem iguais', async () => {
    expect(await foto(amb.deps.banco)).toEqual(await foto(bancoPhp));
  });

  const ev = {
    plantao: {
      titulo: 'Plantão noturno',
      dia: '2026-12-31',
      hora_inicio: '19:00',
      hora_fim: '07:00',
      local: 'UTI',
      cor: '#ABCDEF',
      descricao: 'troca',
      lembrete_min: '30',
    },
    inteiro: {
      titulo: 'Folga',
      dia: '2028-02-29',
      dia_inteiro: '1',
      hora_inicio: '',
      hora_fim: '',
      local: '',
      cor: 'red',
      descricao: '',
      lembrete_min: '1440',
    },
    comum: {
      titulo: 'Reunião',
      dia: '2026-11-30',
      hora_inicio: '',
      hora_fim: '',
      local: ' Sala 2 ',
      cor: '',
      descricao: '',
      lembrete_min: '45',
    },
  };

  it('agenda: criar (plantão que vira a noite, dia inteiro em 29/02 bissexto, horas padrão), editar e excluir', async () => {
    for (const [k, campos] of Object.entries(ev)) {
      await passo(
        `criar ${k}`,
        () => php.ana.postar(urlPhp('agenda'), { op: 'criar', ...campos }),
        () => app('ana', 'POST', '/agenda/eventos', campos),
      );
    }
    const [primeiro] = (await foto(bancoPhp)).eventos as { id: number }[];
    const editado = {
      ...ev.comum,
      titulo: 'Reunião remarcada',
      dia: '2026-12-01',
      hora_inicio: '10:00',
      hora_fim: '09:30',
      lembrete_min: '10',
    };
    await passo(
      'editar',
      () => php.ana.postar(urlPhp('agenda'), { op: 'editar', id: String(primeiro!.id), ...editado }),
      () => app('ana', 'PUT', `/agenda/eventos/${primeiro!.id}`, editado),
    );
    await passo(
      'excluir',
      () => php.ana.postar(urlPhp('agenda'), { op: 'excluir', id: String(primeiro!.id) }),
      () => app('ana', 'DELETE', `/agenda/eventos/${primeiro!.id}`),
    );
  });

  it('notas: criar (HTML sanitizado, cor fora da paleta), editar, fixar, arquivar, excluir', async () => {
    const n1 = {
      titulo: 'Lembretes',
      conteudo: '<p>Olá <b>mundo</b></p><script>alert(1)</script><a href="javascript:x">l</a>',
      cor: 'roxo-inexistente',
    };
    const n2 = { titulo: '', conteudo: '<ul><li>item</li></ul>', cor: '' };
    await passo(
      'criar 1',
      () => php.ana.postar(urlPhp('notas'), { op: 'criar', ...n1 }),
      () => app('ana', 'POST', '/notas', n1),
    );
    await passo(
      'criar 2',
      () => php.ana.postar(urlPhp('notas'), { op: 'criar', ...n2 }),
      () => app('ana', 'POST', '/notas', n2),
    );
    const [a, b] = (await foto(bancoPhp)).notas as { id: number }[];
    const ed = { titulo: 'Lembretes (editado)', conteudo: '<p>novo <i>texto</i></p>', cor: '' };
    await passo(
      'editar',
      () => php.ana.postar(urlPhp('notas'), { op: 'editar', id: String(a!.id), ...ed }),
      () => app('ana', 'PUT', `/notas/${a!.id}`, ed),
    );
    for (const op of ['fixar', 'arquivar', 'fixar'] as const) {
      await passo(
        op,
        () => php.ana.postar(urlPhp('notas'), { op, id: String(a!.id) }),
        () => app('ana', 'POST', `/notas/${a!.id}/${op}`),
      );
    }
    await passo(
      'excluir',
      () => php.ana.postar(urlPhp('notas'), { op: 'excluir', id: String(b!.id) }),
      () => app('ana', 'DELETE', `/notas/${b!.id}`),
    );
  });

  it('tarefas: criar, editar, situação (fazendo, concluída, aberta) e excluir', async () => {
    const t1 = { titulo: 'Conferir estoque', detalhe: '0', prazo: '2026-12-20', prioridade: 'alta' };
    const t2 = { titulo: 'Sem prazo', detalhe: '', prazo: '', prioridade: 'urgentissima' };
    await passo(
      'criar 1',
      () => php.ana.postar(urlPhp('tarefas'), { op: 'criar', ...t1 }),
      () => app('ana', 'POST', '/tarefas', t1),
    );
    await passo(
      'criar 2',
      () => php.ana.postar(urlPhp('tarefas'), { op: 'criar', ...t2 }),
      () => app('ana', 'POST', '/tarefas', t2),
    );
    const [a, b] = (await foto(bancoPhp)).tarefas as { id: number }[];
    const ed = { ...t1, titulo: 'Conferir estoque da UTI', prioridade: 'baixa' };
    await passo(
      'editar',
      () => php.ana.postar(urlPhp('tarefas'), { op: 'editar', id: String(a!.id), ...ed }),
      () => app('ana', 'PUT', `/tarefas/${a!.id}`, ed),
    );
    for (const situacao of ['fazendo', 'concluida', 'aberta', 'concluida'] as const) {
      await passo(
        situacao,
        () => php.ana.postar(urlPhp('tarefas'), { op: 'situacao', id: String(a!.id), situacao }),
        () => app('ana', 'PUT', `/tarefas/${a!.id}/situacao`, { situacao }),
      );
    }
    await passo(
      'excluir',
      () => php.ana.postar(urlPhp('tarefas'), { op: 'excluir', id: String(b!.id) }),
      () => app('ana', 'DELETE', `/tarefas/${b!.id}`),
    );
  });

  it('solicitações: enviar, aceitar (tarefa criada igual), concluir; enviar e recusar; enviar e cancelar', async () => {
    const s1 = {
      destinatario_id: String(ids.bia),
      titulo: 'Escala de janeiro',
      mensagem: 'Pode revisar?',
      prazo: '2027-01-05',
      prioridade: 'alta',
    };
    await passo(
      'enviar 1',
      () => php.ana.postar(urlPhp('solicitacoes'), { op: 'enviar', ...s1 }),
      () => app('ana', 'POST', '/solicitacoes', s1),
    );
    const id1 = ((await foto(bancoPhp)).solicitacoes.slice(-1)[0] as { id: number }).id;
    for (const [situacao, resposta] of [
      ['aceita', 'Vou ver'],
      ['concluida', ''],
    ] as const) {
      await passo(
        situacao,
        () =>
          php.bia.postar(urlPhp('solicitacoes'), { op: 'responder', id: String(id1), situacao, resposta }),
        () => app('bia', 'POST', `/solicitacoes/${id1}/resposta`, { situacao, resposta }),
      );
    }
    const s2 = {
      destinatario_id: String(ids.bia),
      titulo: 'Troca de plantão',
      mensagem: '',
      prazo: '',
      prioridade: 'normal',
    };
    await passo(
      'enviar 2',
      () => php.ana.postar(urlPhp('solicitacoes'), { op: 'enviar', ...s2 }),
      () => app('ana', 'POST', '/solicitacoes', s2),
    );
    const id2 = ((await foto(bancoPhp)).solicitacoes.slice(-1)[0] as { id: number }).id;
    await passo(
      'recusar',
      () =>
        php.bia.postar(urlPhp('solicitacoes'), {
          op: 'responder',
          id: String(id2),
          situacao: 'recusada',
          resposta: 'Não dá',
        }),
      () => app('bia', 'POST', `/solicitacoes/${id2}/resposta`, { situacao: 'recusada', resposta: 'Não dá' }),
    );
    await passo(
      'enviar 3',
      () => php.ana.postar(urlPhp('solicitacoes'), { op: 'enviar', ...s2, titulo: 'Para cancelar' }),
      () => app('ana', 'POST', '/solicitacoes', { ...s2, titulo: 'Para cancelar' }),
    );
    const id3 = ((await foto(bancoPhp)).solicitacoes.slice(-1)[0] as { id: number }).id;
    await passo(
      'cancelar',
      () => php.ana.postar(urlPhp('solicitacoes'), { op: 'cancelar', id: String(id3) }),
      () => app('ana', 'POST', `/solicitacoes/${id3}/cancelar`),
    );
  });

  it('formulários: salvar (perguntas e JSON das opções iguais), enviar (respostas iguais), editar congelado, excluir sem pedido', async () => {
    const campos = [
      {
        rotulo: 'Setor',
        tipo: 'choice',
        opcoes: 'UTI\nPS\nCentro/Cirúrgico',
        obrigatorio: '1',
        ajuda: ' escolha ',
      },
      { rotulo: 'Nota', tipo: 'rating', opcoes: '', obrigatorio: '1', ajuda: '' },
      { rotulo: '', tipo: 'text', opcoes: '', obrigatorio: '', ajuda: '' },
      { rotulo: 'Itens', tipo: 'multiple', opcoes: 'a\nb\nc', obrigatorio: '', ajuda: '' },
      { rotulo: 'Comentário', tipo: 'textarea', opcoes: '', obrigatorio: '', ajuda: '' },
    ];
    const plano: Record<string, string> = {};
    campos.forEach((c, i) => Object.entries(c).forEach(([k, v]) => (plano[`campos[${i}][${k}]`] = v)));
    const form = { titulo: 'Pedido de material', descricao: 'Use para pedir', ativo: '1' };
    await passo(
      'salvar novo',
      () => php.ana.postar(urlPhp('formularios'), { op: 'salvar', id: '0', ...form, ...plano }),
      () => app('ana', 'POST', '/formularios', { ...form, campos }),
    );
    const idForm = ((await foto(bancoPhp)).formularios.slice(-1)[0] as { id: number }).id;
    // a linha em branco do construtor não vira pergunta: 4 perguntas (Setor, Nota, Itens, Comentário)
    const ids5 = ((await foto(bancoPhp)).campos as { id: number; formulario_id: number }[])
      .filter((c) => c.formulario_id === idForm)
      .map((c) => c.id);
    const corpoPhp: Record<string, string> = { titulo: '', mensagem: 'Urgente' };
    await passo(
      'enviar respostas',
      async () => {
        // a múltipla vai como "campo[N][]" repetido (o ClientePhp acrescenta o [] às listas)
        await php.bia.postar(`index.php?m=meu&page=formulario&id=${idForm}`, {
          ...corpoPhp,
          [`campo[${ids5[0]}]`]: 'PS',
          [`campo[${ids5[1]}]`]: '12abc',
          [`campo[${ids5[2]}]`]: ['c', 'a', 'z'],
          [`campo[${ids5[3]}]`]: '  linhas\ncom texto  ',
        });
      },
      () =>
        app('bia', 'POST', `/formularios/${idForm}/envios`, {
          titulo: '',
          mensagem: 'Urgente',
          campo: {
            [ids5[0]!]: 'PS',
            [ids5[1]!]: '12abc',
            [ids5[2]!]: ['c', 'a', 'z'],
            [ids5[3]!]: '  linhas\ncom texto  ',
          },
        }),
    );
    await passo(
      'editar congelado (perguntas ficam)',
      () =>
        php.ana.postar(urlPhp('formularios'), {
          op: 'salvar',
          id: String(idForm),
          titulo: 'Pedido de material (v2)',
          descricao: '',
          ativo: '',
          'campos[0][rotulo]': 'Outra',
          'campos[0][tipo]': 'text',
        }),
      () =>
        app('ana', 'PUT', `/formularios/${idForm}`, {
          titulo: 'Pedido de material (v2)',
          descricao: '',
          ativo: '',
          campos: [{ rotulo: 'Outra', tipo: 'text' }],
        }),
    );
    await passo(
      'salvar e excluir um sem pedido',
      () =>
        php.ana.postar(urlPhp('formularios'), {
          op: 'salvar',
          id: '0',
          titulo: 'Rascunho',
          descricao: '',
          ativo: '1',
        }),
      () => app('ana', 'POST', '/formularios', { titulo: 'Rascunho', descricao: '', ativo: '1', campos: [] }),
    );
    const idRasc = ((await foto(bancoPhp)).formularios.slice(-1)[0] as { id: number }).id;
    await passo(
      'excluir',
      () => php.ana.postar(urlPhp('formularios'), { op: 'excluir', id: String(idRasc) }),
      () => app('ana', 'DELETE', `/formularios/${idRasc}`),
    );
  });
});

describe('conta da caixa de e-mail pessoal: o mesmo gesto no PHP e no app', () => {
  // O PHP confere o servidor com o DNS de verdade (gethostbynamel), que o
  // ambiente de testes não tem: os hosts são IPs literais públicos, que os
  // dois lados conferem sem resolver nome (lib.php:430-433; rede.ts).
  const conta = {
    usuario: ' pessoa.caixa@example.com ',
    host: '203.0.114.10',
    porta: '',
    seguranca: 'starttls',
    caixa: '',
    smtp_host: '203.0.114.11',
    smtp_porta: '587',
    smtp_seg: 'tls',
  };

  it('salvar (linha igual: porta padrão da segurança, INBOX, e-mail aparado) e salvar de novo por cima', async () => {
    await passo(
      'salvar',
      () => php.ana.postar(urlPhp('email'), { op: 'salvar', ...conta }),
      () => app('ana', 'PUT', '/email/conta', conta),
    );
    const [linha] = (await foto(bancoPhp)).contas as Record<string, unknown>[];
    expect(linha).toMatchObject({ porta: 143, caixa: 'INBOX', usuario: 'pessoa.caixa@example.com' });
    const outra = { ...conta, seguranca: 'qualquer', porta: '993', caixa: ' Arquivo ', smtp_seg: 'nenhuma' };
    await passo(
      'salvar por cima (segurança fora da lista vira ssl, como no PHP)',
      () => php.ana.postar(urlPhp('email'), { op: 'salvar', ...outra }),
      () => app('ana', 'PUT', '/email/conta', outra),
    );
  });

  it('XMS23: CGNAT, faixas de documentação e de teste de rede — o PHP grava, o app recusa', async () => {
    // FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE deixa passar
    // 100.64.0.0/10 (CGNAT, rede interna de provedor), 192.0.2.0/24,
    // 198.51.100.0/24, 203.0.113.0/24 (documentação) e 198.18.0.0/15 (teste
    // de rede); o app usa a lista da rede segura do núcleo (redeSegura.ts),
    // que recusa as cinco. A linha de cada lado fica como estava antes.
    for (const host of ['100.64.1.1', '192.0.2.5', '198.51.100.7', '203.0.113.10', '198.18.0.1']) {
      const antes = await foto(amb.deps.banco);
      const r = await php.bia.postar(urlPhp('email'), { op: 'salvar', ...conta, host });
      expect(
        r.avisos.map((a) => a.texto),
        host,
      ).toContain(Meu.MENSAGENS_MEU.caixaConfigurada);
      const [lPhp] = ((await foto(bancoPhp)).contas as Record<string, unknown>[]).filter(
        (l) => Number(l.user_id) === ids.bia,
      );
      expect(lPhp?.host, host).toBe(host);
      const resp = await amb.app.inject({
        method: 'PUT',
        url: `${API}/meu/email/conta`,
        ...comSessao(node.bia),
        payload: { ...conta, host },
      });
      expect(resp.statusCode, host).toBe(422);
      expect(resp.json<{ mensagem: string }>().mensagem).toBe(Meu.MENSAGENS_MEU.servidorInvalido);
      expect(await foto(amb.deps.banco), host).toEqual(antes);
    }
  });

  it('porta fora da lista configurada (XMS8): o PHP grava qualquer uma, o app recusa', async () => {
    const r = await php.bia.postar(urlPhp('email'), { op: 'salvar', ...conta, porta: '2525' });
    expect(r.avisos.map((a) => a.texto)).toContain(Meu.MENSAGENS_MEU.caixaConfigurada);
    const resp = await amb.app.inject({
      method: 'PUT',
      url: `${API}/meu/email/conta`,
      ...comSessao(node.bia),
      payload: { ...conta, porta: '2525' },
    });
    expect(resp.statusCode).toBe(422);
    expect(resp.json<{ mensagem: string }>().mensagem).toBe(Meu.NOVAS_MENSAGENS_MEU.portaNaoPermitida);
  });
});

describe('leituras nos dois sentidos (lib.php × consultas do app, em cada cópia)', () => {
  it('agenda, notas, tarefas, solicitações, pendentes e formulário: mesmos ids na mesma ordem', async () => {
    for (const [nomeBanco, banco] of [
      [COPIA_PHP, bancoPhp],
      [COPIA_NODE, amb.deps.banco],
    ] as const) {
      const db = banco.db;
      const [form] = (await foto(banco)).formularios as { id: number }[];
      const p = lerPhp<unknown>(nomeBanco, [
        { tipo: 'eventos', user: ids.ana, de: '2026-11-01 00:00:00', ate: '2029-01-01 00:00:00' },
        { tipo: 'notas', user: ids.ana, arquivadas: false },
        { tipo: 'notas', user: ids.ana, arquivadas: true },
        { tipo: 'tarefas_abertas', user: ids.ana },
        { tipo: 'tarefas_abertas', user: ids.bia },
        { tipo: 'solicitacoes', user: ids.ana, papel: 'enviadas', fechadas: true },
        { tipo: 'solicitacoes', user: ids.bia, papel: 'recebidas', fechadas: false },
        { tipo: 'solicitacoes', user: ids.bia, papel: 'recebidas', fechadas: true },
        { tipo: 'pendentes', user: ids.bia },
        { tipo: 'formulario', user: ids.ana, id: form!.id, doDono: true },
      ]);
      const doApp = [
        (await eventosDoPeriodo(db, ids.ana, '2026-11-01 00:00:00', '2029-01-01 00:00:00')).eventos.map(
          (e) => e.id,
        ),
        (await notasDaPessoa(db, ids.ana, false)).map((n) => n.id),
        (await notasDaPessoa(db, ids.ana, true)).map((n) => n.id),
        (await tarefasAbertas(db, ids.ana)).map((t) => t.id),
        (await tarefasAbertas(db, ids.bia)).map((t) => t.id),
        (await listarSolicitacoes(db, ids.ana, 'enviadas', true)).itens.map((s) => s.id),
        (await listarSolicitacoes(db, ids.bia, 'recebidas', false)).itens.map((s) => s.id),
        (await listarSolicitacoes(db, ids.bia, 'recebidas', true)).itens.map((s) => s.id),
        await pendentesRecebidas(db, ids.bia),
      ];
      expect(doApp, nomeBanco).toEqual(p.slice(0, 9));
      const f = await formularioDoDono(db, ids.ana, form!.id);
      const fp = p[9] as {
        id: number;
        titulo: string;
        ativo: number;
        campos: { id: number; rotulo: string; tipo: string; opcoes: string | null; obrigatorio: number }[];
      };
      expect(
        { id: f.id, titulo: f.titulo, campos: f.campos.map((c) => [c.id, c.rotulo, c.tipo, c.obrigatorio]) },
        nomeBanco,
      ).toEqual({
        id: fp.id,
        titulo: fp.titulo,
        campos: fp.campos.map((c) => [c.id, c.rotulo, c.tipo, c.obrigatorio === 1]),
      });
    }
  });

  it('resumo do mês e saldo do Assistente: as mesmas linhas de ia_uso nos dois lados', async () => {
    const db = amb.deps.banco.db;
    await db.execute(sql`INSERT INTO ia_uso (user_id, funcao, modelo, tokens_in, tokens_out, milicentavos, chars_enviados, ok, erro, ms)
      VALUES (${ids.ana}, 'organizar', 'modelo-teste-a', 10, 5, 1999, 40, 1, NULL, 100),
             (${ids.ana}, 'resumir', 'modelo-teste-a', 0, 0, 501, 8, 0, 'A resposta veio vazia.', 50)`);
    await definirSettings(db, { 'ia.teto_centavos': '7' });
    const [resumo, saldo] = lerPhp<unknown>(COPIA_NODE, [{ tipo: 'ia_resumo' }, { tipo: 'ia_saldo' }]);
    expect(await resumoDoMes(db)).toEqual(resumo);
    expect(await saldoParaTela(db, 7)).toBe(saldo);
  });
});
