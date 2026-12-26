/**
 * A parte (c) do RH inteira pela API, rota a rota — o percurso que o
 * usuario-do-banco.test.ts roda com SÓ os GRANT de deploy/vps/mariadb/
 * webapp-privilegios.txt (docs/porte-rh-parte-c.md §8 e §16): comunicados
 * (capa, anexo, edição, publicação, leitura no portal, download, exclusão),
 * pesquisas (anônima e identificada, respostas, resultados, encerramento,
 * exclusão), recrutamento (vaga, candidatura pública com currículo,
 * consulta, kanban, avaliação, banco de talentos, CSV, exclusão pelo token e
 * pela tela), onboarding (modelo, atribuição, progresso), aniversariantes
 * (lista, cartaz, configuração, prévia, restaurar), o canal de denúncias
 * (bilhete, abertura sem rastro com anexo, consulta, resposta, comissão,
 * apuração, mensagem, download do anexo) e a anonimização com os limpadores
 * desta parte (DR205).
 *
 * Cada pedido tem de responder o código esperado: um GRANT faltando vira
 * 500 ("command denied") e reprova. Dados fictícios: nomes com o prefixo
 * recebido, CPF 000.000.0XX-XX, e-mails @example.com.
 */
import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { Db } from '@unificar/db';
import type { RH } from '@unificar/shared';
import type { App } from '../../src/servidor';
import { API, comSessao, type Sessao } from './http';
import { multipart, PNG_1PX } from './intranet';
import { cpfFicticioRh } from './rh-banco';

const RHAPI = `${API}/rh`;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface PercursoRhParteC {
  app: App;
  /** Conexão com privilégio total (a do teste), só para achar ids e preparar. */
  raiz: Db;
  /** Sessão de um administrador (todas as chaves do RH, inclusive o canal). */
  sessao: Sessao;
  /** Prefixo dos nomes fictícios (o do teste). */
  prefixo: string;
  /** Faixa dos CPFs fictícios: base + 0..4. */
  cpfBase: number;
  /**
   * A conta (não administradora, com my.view, announcements.view e
   * surveys.view) que o percurso vincula à funcionária: lê o comunicado e
   * responde as pesquisas pelo portal; a anonimização a limpa depois.
   */
  funcionaria: { sessao: Sessao; conta: number };
}

/** Apaga o que o percurso deixou (pela conexão com privilégio total). */
export async function limparPercursoRhParteC(raiz: Db, prefixo: string): Promise<void> {
  const like = `${prefixo}%`;
  await raiz.execute(sql`DELETE FROM rh_complaints WHERE subject LIKE ${like}`);
  await raiz.execute(sql`DELETE FROM rh_announcements WHERE title LIKE ${like}`);
  await raiz.execute(sql`DELETE FROM rh_surveys WHERE title LIKE ${like}`);
  await raiz.execute(sql`DELETE FROM rh_candidates WHERE email LIKE ${like} OR full_name LIKE ${like}`);
  await raiz.execute(sql`DELETE FROM rh_public_submissions WHERE email LIKE ${like}`);
  await raiz.execute(sql`DELETE FROM rh_recruitment_jobs WHERE title LIKE ${like}`);
  await raiz.execute(sql`DELETE FROM rh_onboarding_templates WHERE name LIKE ${like}`);
  await raiz.execute(
    sql`DELETE FROM notifications WHERE title LIKE ${`%${prefixo}%`} OR title = 'Aniversariante(s) do dia!'`,
  );
  await raiz.execute(sql`DELETE FROM mail_queue WHERE subject LIKE ${`%${prefixo}%`}`);
  await raiz.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'rh.birthdays.%'`);
  const [emps] = (await raiz.execute(
    sql`SELECT id FROM rh_employees WHERE full_name LIKE ${like} OR email LIKE ${like}`,
  )) as unknown as [{ id: number }[]];
  for (const { id } of emps) {
    await raiz.execute(sql`DELETE FROM rh_onboarding_progress WHERE employee_id = ${id}`);
    await raiz.execute(sql`DELETE FROM rh_user_profile WHERE employee_id = ${id}`);
    await raiz.execute(sql`DELETE FROM rh_employee_records WHERE employee_id = ${id}`);
    await raiz.execute(sql`DELETE FROM rh_employees WHERE id = ${id}`);
  }
  await raiz.execute(sql`DELETE FROM rh_departments WHERE name LIKE ${like}`);
  const [contas] = (await raiz.execute(
    sql`SELECT id FROM users WHERE username LIKE ${like} OR username LIKE 'anon\\_%' OR email = ${`${prefixo}funcc@example.com`}`,
  )) as unknown as [{ id: number }[]];
  for (const c of contas) {
    await raiz.execute(
      sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${c.id}`,
    );
    await raiz.execute(sql`DELETE FROM users WHERE id = ${c.id}`);
  }
}

/** O percurso inteiro; devolve os ids que o teste confere depois. */
export async function percorrerRhParteC(
  p: PercursoRhParteC,
): Promise<{ denuncia: number; funcionario: number; conta: number }> {
  const { app, raiz, sessao, prefixo: P, cpfBase, funcionaria } = p;
  const conta = funcionaria.conta;
  const origem = app.deps.config.origem;

  const pedir = async (method: Metodo, url: string, corpo?: unknown, esperado = 200) => {
    const r = await app.inject({
      method,
      url: `${RHAPI}${url}`,
      ...comSessao(sessao, corpo === undefined ? {} : { 'content-type': 'application/json' }),
      ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
    });
    expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
    return r;
  };
  const comoFuncionaria = async (method: Metodo, url: string, corpo?: unknown, esperado = 200) => {
    const r = await app.inject({
      method,
      url: `${RHAPI}${url}`,
      ...comSessao(funcionaria.sessao, corpo === undefined ? {} : { 'content-type': 'application/json' }),
      ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
    });
    expect(r.statusCode, `${method} ${url} (funcionária): ${r.body.slice(0, 300)}`).toBe(esperado);
    return r;
  };
  const enviar = async (
    method: 'POST' | 'PUT',
    url: string,
    campos: Record<string, string>,
    arquivos: Parameters<typeof multipart>[1] = {},
    esperado = 200,
  ) => {
    const m = multipart(campos, arquivos);
    const r = await app.inject({
      method,
      url: `${RHAPI}${url}`,
      ...comSessao(sessao, m.headers),
      payload: m.payload,
    });
    expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
    return r;
  };
  const publico = async (
    method: 'GET' | 'POST',
    url: string,
    corpo?: unknown,
    headers: Record<string, string> = {},
    esperado = 200,
  ) => {
    const r = await app.inject({
      method,
      url: `${API}/publico/rh${url}`,
      ...(corpo === undefined ? {} : { payload: corpo as Record<string, unknown> }),
      headers: { origin: origem, ...headers },
    });
    expect(r.statusCode, `${method} público ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
    return r;
  };
  const semRastro = async (
    url: string,
    corpo: unknown,
    headers: Record<string, string> = {},
    esperado = 200,
  ) => {
    const r = await app.inject({
      method: 'POST',
      url: `${API}/sem-rastro/rh${url}`,
      payload: corpo as Record<string, unknown>,
      headers: { origin: origem, ...headers },
    });
    expect(r.statusCode, `POST sem-rastro ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
    return r;
  };
  const um = async (consulta: ReturnType<typeof sql>): Promise<number> => {
    const [l] = (await raiz.execute(consulta)) as unknown as [{ id: number }[]];
    expect(l[0], 'linha esperada').toBeDefined();
    return Number(l[0]!.id);
  };

  // ---- preparo (pela conexão total): um departamento, uma funcionária
  // aniversariante hoje e a conta dela (para os limpadores da anonimização)
  await raiz.execute(
    sql`INSERT INTO rh_departments (name, description, active) VALUES (${`${P}DeptoC`}, '', 1)`,
  );
  const depto = await um(sql`SELECT id FROM rh_departments WHERE name = ${`${P}DeptoC`}`);
  const hoje = new Date().toLocaleString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 10);
  const mmdd = hoje.slice(5) === '02-29' ? '02-28' : hoje.slice(5);
  const email = `${P}funcc@example.com`;
  await raiz.execute(sql`DELETE FROM rh_user_profile WHERE user_id = ${conta}`);
  const cpf = cpfFicticioRh(cpfBase);
  await raiz.execute(
    sql`INSERT INTO rh_employees (full_name, cpf, birth_date, email, admission_date, contract_type, status, department_id)
        VALUES (${`${P}Funcionaria C`}, ${cpf}, ${`1990-${mmdd}`}, ${email}, '2020-01-01', 'CLT', 'ativo', ${depto})`,
  );
  const func = await um(sql`SELECT id FROM rh_employees WHERE cpf = ${cpf} ORDER BY id DESC LIMIT 1`);
  await raiz.execute(
    sql`INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (${conta}, ${func}, ${depto})`,
  );

  // ---- comunicados (capa, anexo, edição, publicação, portal, download) -----
  const campos = {
    titulo: `${P}Comunicado`,
    tipo: 'informativo',
    resumo: 'Resumo fictício',
    corpoHtml: '<p>Corpo <b>fictício</b></p>',
    departamentoId: String(depto),
    portal: '1',
    enviarEmail: '1',
    publicarAgora: '0',
  };
  const com = (
    await enviar(
      'POST',
      '/comunicados',
      campos,
      {
        capa: { nome: 'capa.png', tipo: 'image/png', bytes: PNG_1PX },
        anexo: { nome: 'regras.pdf', tipo: 'application/pdf', bytes: PDF },
      },
      201,
    )
  ).json<{ id: number }>().id;
  await pedir('GET', '/comunicados');
  await pedir('GET', '/comunicados/opcoes');
  await pedir('GET', `/comunicados/${com}/edicao`);
  await pedir('GET', `/comunicados/${com}`);
  await enviar('PUT', `/comunicados/${com}`, { ...campos, resumo: 'Resumo editado' });
  await pedir('POST', `/comunicados/${com}/publicar`, {});
  await pedir('GET', `/comunicados/${com}/capa`);
  await pedir('GET', `/arquivos/announcement/${com}`);
  // a leitura da funcionária pelo portal (apagada pela anonimização, DR205)
  await comoFuncionaria('GET', '/comunicados');
  await comoFuncionaria('GET', `/comunicados/${com}/portal`);
  await comoFuncionaria('GET', `/arquivos/announcement/${com}`);

  // ---- pesquisas (U4: o contador acima de 2^40, DR207) -----------------------
  const [ai] = (await raiz.execute(
    sql`SELECT AUTO_INCREMENT AS ai FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rh_survey_responses'`,
  )) as unknown as [{ ai: number }[]];
  if (Number(ai[0]?.ai) < 2 ** 40 + 1) {
    await raiz.execute(sql.raw(`ALTER TABLE rh_survey_responses AUTO_INCREMENT = ${2 ** 41}`));
  }
  const perguntas = [
    { question: 'Nota geral', type: 'rating', required: '1' },
    { question: 'Comentário', type: 'text' },
    { question: 'Escolha', type: 'choice', options: 'A\nB' },
  ];
  const anon = (
    await pedir(
      'POST',
      '/pesquisas',
      { titulo: `${P}Pesquisa anônima`, situacao: 'ativa', anonima: '1', portal: '1', perguntas },
      201,
    )
  ).json<{ id: number }>().id;
  const ident = (
    await pedir(
      'POST',
      '/pesquisas',
      { titulo: `${P}Pesquisa identificada`, situacao: 'ativa', perguntas },
      201,
    )
  ).json<{ id: number }>().id;
  await pedir('GET', '/pesquisas');
  await pedir('GET', '/pesquisas/opcoes');
  await pedir('GET', `/pesquisas/${anon}/edicao`);
  await comoFuncionaria('GET', `/pesquisas/${anon}/portal`);
  for (const s of [anon, ident]) {
    const [qs] = (await raiz.execute(
      sql`SELECT id FROM rh_survey_questions WHERE survey_id = ${s} ORDER BY sort_order`,
    )) as unknown as [{ id: number }[]];
    await comoFuncionaria('POST', `/pesquisas/${s}/respostas`, {
      respostas: {
        [String(qs[0]!.id)]: '4',
        [String(qs[1]!.id)]: 'Texto fictício',
        [String(qs[2]!.id)]: 'A',
      },
    });
  }
  await pedir('GET', `/pesquisas/${anon}/resultados`);
  await pedir('PUT', `/pesquisas/${anon}`, {
    titulo: `${P}Pesquisa anônima`,
    situacao: 'ativa',
    anonima: '1',
    portal: '1',
    perguntas,
  });
  await pedir('POST', `/pesquisas/${anon}/encerrar`, {});

  // ---- recrutamento, candidatura pública e banco de talentos ---------------
  const vaga = (
    await pedir('POST', '/recrutamento/vagas', { titulo: `${P}Vaga`, departamentoId: String(depto) }, 201)
  ).json<{ id: number }>().id;
  await pedir('GET', '/recrutamento/vagas');
  await pedir('GET', '/recrutamento/vagas/opcoes');
  await pedir('PUT', `/recrutamento/vagas/${vaga}`, {
    titulo: `${P}Vaga`,
    descricao: 'Descrição',
    requisitos: 'Requisitos',
    departamentoId: String(depto),
  });
  await publico('GET', '/vagas');
  await publico('GET', `/vagas/${vaga}`);
  await publico('GET', '/privacidade');
  const carimbo = String(Math.floor(Date.now() / 1000) - 10);
  const form = (em: string) =>
    multipart(
      { vagaId: String(vaga), nome: `${P}Candidata`, email: em, cpf: '', aceite: '1', carimbo },
      { curriculo: { nome: 'cv.pdf', tipo: 'application/pdf', bytes: PDF } },
    );
  const f1 = form(`${P}cand1@example.com`);
  const token = (await publico('POST', '/candidaturas', f1.payload, f1.headers, 201)).json<{
    token: string;
  }>().token;
  const f2 = form(`${P}cand2@example.com`);
  await publico('POST', '/candidaturas', f2.payload, f2.headers, 201);
  await publico('POST', '/candidaturas/consulta', { token });
  const cand = await um(sql`SELECT id FROM rh_candidates WHERE access_token = ${token}`);
  const cand2 = await um(sql`SELECT id FROM rh_candidates WHERE email = ${`${P}cand2@example.com`}`);
  const etapa = await um(
    sql`SELECT id FROM rh_recruitment_steps WHERE job_id = ${vaga} ORDER BY step_order LIMIT 1`,
  );
  await pedir('GET', `/recrutamento/vagas/${vaga}`);
  await pedir('POST', `/recrutamento/vagas/${vaga}/mover`, { candidatoId: cand2, etapaId: etapa });
  await pedir('POST', `/recrutamento/vagas/${vaga}/avaliar`, {
    candidatoId: cand2,
    etapaId: etapa,
    resultado: 'reprovado',
  });
  await pedir('GET', `/arquivos/resume/${cand2}`);
  await pedir('GET', '/banco-de-talentos');
  await pedir('GET', '/banco-de-talentos/exportar.csv');
  await pedir('GET', `/banco-de-talentos/${cand2}`);
  await pedir('DELETE', `/banco-de-talentos/${cand2}`);
  await publico('POST', '/candidaturas/exclusao', { token });
  expect(cand).toBeGreaterThan(0);
  // a candidatura com o e-mail da funcionária (apagada pela anonimização)
  await raiz.execute(
    sql`INSERT INTO rh_candidates (job_id, full_name, email, access_token, status) VALUES (NULL, ${`${P}Funcionaria C`}, ${email}, ${'c'.repeat(64)}, 'inscrito')`,
  );
  await raiz.execute(
    sql`INSERT INTO rh_public_submissions (ip_address, job_id, email) VALUES ('192.0.2.71', NULL, ${email})`,
  );

  // ---- onboarding ------------------------------------------------------------
  const modelo = (
    await pedir(
      'POST',
      '/onboarding/modelos',
      {
        nome: `${P}Modelo`,
        tipo: 'onboarding',
        itens: [{ titulo: 'Crachá' }, { titulo: 'Treinamento', responsavel: 'rh' }],
      },
      201,
    )
  ).json<{ id: number }>().id;
  await pedir('GET', '/onboarding');
  await pedir('GET', '/onboarding/opcoes');
  await pedir('GET', `/onboarding/modelos/${modelo}`);
  await pedir('POST', '/onboarding/atribuicoes', { funcionarioId: func, modeloId: modelo });
  const itens = (await pedir('GET', `/onboarding/funcionarios/${func}`)).json<{
    itens: { progressoId: number }[];
  }>().itens;
  await pedir('POST', `/onboarding/progresso/${itens[0]!.progressoId}/alternar`, {});

  // ---- aniversariantes ---------------------------------------------------------
  const mes = Number(hoje.slice(5, 7));
  await pedir('GET', `/aniversariantes?mes=${mes}&ano=2026`);
  await pedir('GET', `/aniversariantes/cartaz?mes=${mes}&ano=2026`);
  const tela = (await pedir('GET', '/config/aniversariantes')).json<RH.TelaConfigCartaz>();
  await pedir('PUT', '/config/aniversariantes', tela.config);
  const { previa } = (
    await pedir('POST', '/config/aniversariantes/previa', { ...tela.config, mes, ano: 2026 })
  ).json<{ previa: string }>();
  await pedir('GET', `/config/aniversariantes/previa/${previa}`);
  await pedir('POST', '/config/aniversariantes/restaurar-visual', {});

  // ---- canal de denúncias ------------------------------------------------------
  const { bilhete } = (await pedir('POST', '/denuncias/bilhete', {})).json<{ bilhete: string }>();
  const mp = multipart(
    {
      bilhete,
      categoria: 'assedio_moral',
      assunto: `${P}Assunto fictício`,
      relato: 'Relato fictício com mais de vinte caracteres.',
      consentimento: '1',
    },
    { anexo: { nome: 'prova.png', tipo: 'image/png', bytes: PNG_1PX } },
  );
  const recibo = (await semRastro('/denuncias', mp.payload, mp.headers, 201)).json<RH.ReciboDenuncia>();
  await semRastro('/denuncias/consulta', { protocolo: recibo.protocolo, chave: recibo.chave });
  await semRastro('/denuncias/resposta', {
    protocolo: recibo.protocolo,
    chave: recibo.chave,
    mensagem: 'Complemento fictício.',
  });
  const denuncia = await um(sql`SELECT id FROM rh_complaints WHERE protocol = ${recibo.protocolo}`);
  await pedir('GET', '/denuncias');
  await pedir('GET', `/denuncias/${denuncia}`);
  await pedir('PUT', `/denuncias/${denuncia}/apuracao`, {
    situacao: 'em_apuracao',
    notasInternas: 'nota',
    conclusao: 'Conclusão fictícia',
  });
  await pedir('POST', `/denuncias/${denuncia}/mensagens`, { mensagem: 'Pergunta fictícia da comissão.' });
  await pedir('GET', `/arquivos/complaint/${denuncia}`);

  // ---- exclusões e a anonimização (limpadores da parte c) -------------------
  await pedir('DELETE', `/comunicados/${com}`);
  await pedir('DELETE', `/pesquisas/${anon}`);
  await pedir('DELETE', `/onboarding/modelos/${modelo}`);
  // a fila e o aviso de aniversário com o endereço e o nome da funcionária (revisão 2, seg2-04):
  // a anonimização os tira pela visão unificar_webapp_fila_anonimizada e pela tabela de avisos
  await raiz.execute(sql`
    INSERT INTO mail_queue (to_email, to_name, subject, body_html, module)
    VALUES (${email}, ${`${P}Funcionaria C`}, ${`${P}Aviso para a funcionária`}, '<p>x</p>', 'rh')`);
  await raiz.execute(sql`
    INSERT INTO notifications (user_id, module, type, title, message, link)
    SELECT id, 'rh', 'info', 'Aniversariante(s) do dia!', ${`Hoje fazem aniversário: ${P}Funcionaria C.`},
           ${`index.php?m=rh&page=birthdays&month=${mes}`}
      FROM users WHERE username = ${`${P}adm`}`);
  await raiz.execute(
    sql`UPDATE rh_employees SET status = 'desligado', termination_date = CURDATE() WHERE id = ${func}`,
  );
  await pedir('POST', `/funcionarios/${func}/anonimizar`, {});
  await pedir('DELETE', `/recrutamento/vagas/${vaga}`);
  await pedir('DELETE', `/pesquisas/${ident}`);
  return { denuncia, funcionario: func, conta };
}
