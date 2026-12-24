/**
 * Dados do módulo Documentos para o e2e — o que o scripts/ambiente-testes.php
 * semeia para o roteiro (docs/roteiro-de-testes/documentos.md), recriado a
 * cada execução direto no banco do e2e: os setores Qualidade, Enfermagem,
 * Manutenção e CCIH (o Geral vem da instalação), quem participa de cada um,
 * os cinco documentos de exemplo (todos escritos no editor, na forma que o
 * editor grava — abrir e salvar sem mexer não gera versão, R31) e três
 * notificações do módulo para a Qualidade (as que o cron do PHP grava).
 *
 * Tudo fictício. Os documentos que os testes criam levam o prefixo "E2E " e
 * são apagados aqui na execução seguinte (as versões, a linha do tempo e as
 * ciências vão junto, ON DELETE CASCADE).
 */
import type { abrirBanco } from './banco';
import { CONTAS } from './contas';

type Pool = ReturnType<typeof abrirBanco>['pool'];

export const SETORES_DOC = [
  ['Qualidade', 'QUA'],
  ['Enfermagem', 'ENF'],
  ['Manutenção', 'MAN'],
  ['CCIH', 'CCI'],
] as const;

/**
 * Trava (apoio/banco.ts, `comTrava`) dos testes que mudam quem está no setor
 * Enfermagem do Documentos ou dependem disso — o contador "2 usuário(s)", a
 * Rita (RH) fora dele: com `--workers=2`, o web-09 gravava a Rita no setor
 * enquanto o web-04, no outro worker, esperava o contador em 2 (rodada limpa
 * da conferência final da etapa 5, docs/porte-enfermagem.md §19.2).
 */
export const TRAVA_SETOR_ENFERMAGEM = 'vinculos-do-setor-enfermagem';

/** Os títulos dos documentos de exemplo (os do roteiro). */
export const SEMEADOS = {
  pop: 'POP — Higienização das mãos (exemplo)',
  protocolo: 'Protocolo — Prevenção de quedas (exemplo)',
  alvara: 'Alvará sanitário (exemplo fictício)',
  plano: 'Plano de contingência de energia (exemplo)',
  comunicado: 'Comunicado — Horário da cantina (exemplo)',
} as const;

export const NOTIFICACOES_SEMEADAS = {
  vencendo: `Documento vencendo: ${SEMEADOS.alvara}`,
  vencido: `Documento vencido: ${SEMEADOS.plano}`,
  lida: 'Aviso já lido (e2e)',
} as const;

/** A data de hoje em São Paulo ('AAAA-MM-DD'), o "hoje" do PHP e do CURDATE() da conexão. */
export function hojeSP(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function partes(d: string): [number, number, number] {
  const [a, m, dia] = d.split('-').map(Number);
  return [a!, m!, dia!];
}
const doisDigitos = (n: number) => String(n).padStart(2, '0');
const montar = (a: number, m: number, d: number) =>
  `${String(a).padStart(4, '0')}-${doisDigitos(m)}-${doisDigitos(d)}`;

/** Core\Datas::somarMeses: o dia que não existe no mês de destino fica no último dia dele. */
export function somarMeses(d: string, meses: number): string {
  const [a, m, dia] = partes(d);
  const total = a * 12 + (m - 1) + meses;
  const na = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(na, nm, 0)).getUTCDate();
  return montar(na, nm, Math.min(dia, ultimo));
}

export function somarDias(d: string, dias: number): string {
  const [a, m, dia] = partes(d);
  const t = new Date(Date.UTC(a, m - 1, dia + dias));
  return montar(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** dd/mm/aaaa. */
export function dataBr(d: string): string {
  const [a, m, dia] = partes(d);
  return `${doisDigitos(dia)}/${doisDigitos(m)}/${String(a).padStart(4, '0')}`;
}

/** Lista na forma que o editor (Quill 2) grava, como o semeador do ambiente de testes. */
function listaDoEditor(itens: string[]): string {
  return `<ol>${itens.map((i) => `<li data-list="ordered"><span class="ql-ui"></span>${i}</li>`).join('')}</ol>`;
}
const texto = (t: string) =>
  `<h2>${t}</h2><p>Conteúdo fictício do ambiente de testes. Objetivo, responsabilidades e passo a passo inventados para conferir a tela.</p>` +
  listaDoEditor(['Primeiro passo de exemplo.', 'Segundo passo de exemplo.']);

type Linha = Record<string, string | number | null>;

async function idDe(pool: Pool, sqlTexto: string, args: unknown[]): Promise<number> {
  const [linhas] = (await pool.query(sqlTexto, args)) as unknown as [{ id: number }[]];
  const id = linhas[0]?.id;
  if (!id) throw new Error(`não achei: ${sqlTexto} ${JSON.stringify(args)}`);
  return Number(id);
}

export async function prepararDocumentos(pool: Pool): Promise<void> {
  await pool.query("UPDATE modules SET active = 1 WHERE slug = 'documentos'");

  // Setores (o Geral é o id 1 da instalação).
  const setor: Record<string, number> = {};
  setor['Geral'] = await idDe(
    pool,
    "SELECT id FROM doc_sectors WHERE hospital_id = 1 AND name = 'Geral' AND deleted_at IS NULL ORDER BY id LIMIT 1",
    [],
  );
  for (const [nome, codigo] of SETORES_DOC) {
    const [achados] = (await pool.query(
      'SELECT id FROM doc_sectors WHERE hospital_id = 1 AND name = ? AND deleted_at IS NULL ORDER BY id LIMIT 1',
      [nome],
    )) as unknown as [{ id: number }[]];
    if (achados[0]) {
      setor[nome] = Number(achados[0].id);
      await pool.query('UPDATE doc_sectors SET code = ?, is_active = 1 WHERE id = ?', [codigo, setor[nome]]);
    } else {
      const [r] = (await pool.query(
        "INSERT INTO doc_sectors (hospital_id, name, code, description, is_active) VALUES (1, ?, ?, 'Setor fictício do e2e', 1)",
        [nome, codigo],
      )) as unknown as [{ insertId: number }];
      setor[nome] = r.insertId;
    }
  }
  // Setores criados pelos testes numa execução anterior ("E2E ...").
  await pool.query("DELETE FROM doc_sectors WHERE name LIKE 'E2E %'");
  // Categorias criadas pelos testes.
  await pool.query("DELETE FROM doc_document_categories WHERE name LIKE 'E2E %'");

  // Quem participa de cada setor: só as contas do e2e são mexidas.
  const usuarios: Record<string, number> = {};
  for (const [chave, conta] of Object.entries(CONTAS)) {
    usuarios[chave] = await idDe(pool, 'SELECT id FROM users WHERE username = ?', [conta.usuario]);
    await pool.query('DELETE FROM doc_user_sectors WHERE user_id = ?', [usuarios[chave]]);
    for (const s of ('setoresDoc' in conta ? conta.setoresDoc : undefined) ?? []) {
      await pool.query('INSERT IGNORE INTO doc_user_sectors (user_id, sector_id) VALUES (?, ?)', [
        usuarios[chave],
        setor[s],
      ]);
    }
  }

  // Documentos: os de exemplo e os que os testes criaram.
  await pool.query("DELETE FROM doc_documents WHERE title LIKE 'E2E %' OR title IN (?)", [
    Object.values(SEMEADOS),
  ]);
  const [layouts] = (await pool.query(
    "SELECT id FROM intra_layouts WHERE active = 1 AND is_default = 1 AND kind IN ('page', 'both') ORDER BY id LIMIT 1",
  )) as unknown as [{ id: number }[]];
  const layout = layouts[0]?.id ?? null;
  const hoje = hojeSP();
  const qualidade = usuarios['docQualidade']!;
  const agora = 'NOW()';

  async function documento(d: Linha): Promise<number> {
    const linha: Linha = {
      hospital_id: 1,
      is_controlled: 1,
      category: 'Procedimento Operacional Padrão (POP)',
      responsible: 'Qualidade (fictício)',
      confidentiality: 'internal',
      notify_days_before: 30,
      source: 'editor',
      layout_id: layout,
      font_family: 'Arial',
      font_size: '11pt',
      current_version: 1,
      ack_cycle: 1,
      created_by: qualidade,
      ...d,
    };
    const colunas = Object.keys(linha);
    const [r] = (await pool.query(
      `INSERT INTO doc_documents (${colunas.join(', ')}, created_at, updated_at)
       VALUES (${colunas.map(() => '?').join(', ')}, ${agora}, ${agora})`,
      Object.values(linha),
    )) as unknown as [{ insertId: number }];
    const id = r.insertId;
    await pool.query(
      `INSERT INTO doc_document_versions (document_id, version, content_html, layout_id, font_family, font_size, expiration_date, notes, created_by)
       VALUES (?, 1, ?, ?, ?, ?, ?, 'Versão inicial (fictícia)', ?)`,
      [
        id,
        linha['content_html'],
        linha['layout_id'],
        'Arial',
        '11pt',
        linha['expiration_date'] ?? null,
        qualidade,
      ],
    );
    await pool.query(
      `INSERT INTO doc_document_history (document_id, event, to_status, version, cycle, summary, user_id)
       VALUES (?, 'created', ?, 1, 1, 'Documento cadastrado', ?)`,
      [id, linha['status'] ?? 'approved', qualidade],
    );
    return id;
  }

  // Validade 31/08 do ano que vem e revisão a cada 6 meses: próxima revisão em 28 ou 29/02.
  const fimDeAgosto = `${Number(hoje.slice(0, 4)) + 1}-08-31`;
  const pop = await documento({
    sector_id: setor['Enfermagem']!,
    status: 'approved',
    title: SEMEADOS.pop,
    document_code: 'POP-ENF-001',
    expiration_date: fimDeAgosto,
    review_interval_months: 6,
    next_review_date: somarMeses(fimDeAgosto, 6),
    content_html: texto('Higienização das mãos'),
    approved_by: qualidade,
  });
  await pool.query('UPDATE doc_documents SET approved_at = NOW() - INTERVAL 10 DAY WHERE id = ?', [pop]);
  const umAno = somarMeses(hoje, 12);
  await documento({
    sector_id: setor['Enfermagem']!,
    status: 'pending_review',
    title: SEMEADOS.protocolo,
    document_code: 'PRT-ENF-002',
    expiration_date: umAno,
    review_interval_months: 12,
    next_review_date: somarMeses(umAno, 12),
    content_html: texto('Prevenção de quedas'),
  });
  const vinteDias = somarDias(hoje, 20);
  await documento({
    sector_id: setor['Qualidade']!,
    status: 'approved',
    title: SEMEADOS.alvara,
    category: 'Licença / Alvará',
    issuing_body: 'Vigilância sanitária (fictício)',
    document_code: 'ALV-001',
    expiration_date: vinteDias,
    review_interval_months: 12,
    next_review_date: somarMeses(vinteDias, 12),
    content_html: texto('Alvará sanitário'),
    approved_by: qualidade,
  });
  const noveDiasAtras = somarDias(hoje, -9);
  await documento({
    sector_id: setor['Manutenção']!,
    status: 'expired',
    title: SEMEADOS.plano,
    document_code: 'PLN-MAN-001',
    expiration_date: noveDiasAtras,
    review_interval_months: 12,
    next_review_date: somarMeses(noveDiasAtras, 12),
    content_html: texto('Plano de contingência de energia'),
  });
  await documento({
    sector_id: setor['Geral'],
    status: 'approved',
    is_controlled: 0,
    title: SEMEADOS.comunicado,
    category: 'Comunicado',
    content_html: texto('Horário da cantina'),
    review_interval_months: 12,
  });
  // Uma leitura no ciclo 1 do POP (o "1 leitura" do DOC-04).
  await pool.query(
    "INSERT INTO doc_document_acknowledgments (document_id, user_id, cycle, document_version, document_status) VALUES (?, ?, 1, 1, 'approved')",
    [pop, usuarios['docFuncionario']],
  );

  // Notificações do módulo para a Qualidade (as do cron do PHP: vencendo, vencido) e uma já lida.
  await pool.query("DELETE FROM notifications WHERE user_id = ? AND module = 'documentos'", [qualidade]);
  await pool.query(
    `INSERT INTO notifications (user_id, module, type, title, message, link, read_at, created_at) VALUES
     (?, 'documentos', 'document_expiring', ?, 'O documento vence em 20 dias.', 'index.php?m=documentos&url=documents/view&id=0', NULL, NOW() - INTERVAL 2 HOUR),
     (?, 'documentos', 'document_expired', ?, 'O documento venceu há 9 dias.', 'index.php?m=documentos&url=documents/view&id=0', NULL, NOW() - INTERVAL 1 HOUR),
     (?, 'documentos', 'info', ?, 'Aviso fictício já lido.', NULL, NOW() - INTERVAL 1 DAY, NOW() - INTERVAL 3 DAY)`,
    [
      qualidade,
      NOTIFICACOES_SEMEADAS.vencendo,
      qualidade,
      NOTIFICACOES_SEMEADAS.vencido,
      qualidade,
      NOTIFICACOES_SEMEADAS.lida,
    ],
  );
}

// ---------------------------------------------------------------------------
// Apoio dos testes de tela
// ---------------------------------------------------------------------------

export interface ArquivoDeTeste {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** Um PDF mínimo (o libmagic o lê como application/pdf), sem dado pessoal. */
export function pdfDeTeste(rotulo = 'e2e'): ArquivoDeTeste {
  const corpo = `%PDF-1.4\n% arquivo ficticio ${rotulo}\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`;
  return { name: `arquivo-${rotulo}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(corpo, 'latin1') };
}

/** Um .txt com texto fictício. */
export function txtDeTeste(rotulo = 'e2e'): ArquivoDeTeste {
  return {
    name: `texto-${rotulo}.txt`,
    mimeType: 'text/plain',
    buffer: Buffer.from(`Texto fictício do teste ${rotulo}.\nSegunda linha inventada.\n`, 'utf8'),
  };
}

/** O id de um setor de Documentos pelo nome (os do preparo). */
export async function idDoSetor(pool: Pool, nome: string): Promise<number> {
  return idDe(
    pool,
    'SELECT id FROM doc_sectors WHERE hospital_id = 1 AND name = ? AND deleted_at IS NULL ORDER BY id LIMIT 1',
    [nome],
  );
}

/** O id de um documento (não removido) pelo título. */
export async function idDoDocumento(pool: Pool, titulo: string): Promise<number> {
  return idDe(
    pool,
    'SELECT id FROM doc_documents WHERE title = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
    [titulo],
  );
}
