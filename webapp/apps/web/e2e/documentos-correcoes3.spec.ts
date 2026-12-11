/**
 * Documentos (parte 1) — correções da verificação independente das correções
 * da rodada 2 (docs/porte-documentos.md, §21), com o gesto da pessoa na tela:
 *  - v3-telas_fidelidade-02: o foco trocado em OUTRA aba não muda o campo
 *    Setor do formulário novo já aberto (nem quando a janela volta a ter
 *    foco e o seletor do topo é buscado de novo);
 *  - v3-carga_pdf-04: a visualização mostra as confirmações de ciência mais
 *    recentes dos ciclos anteriores, com o total.
 * Dados fictícios; os documentos levam o prefixo "E2E".
 */
import { expect, test } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { CONTAS } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { hojeSP, idDoSetor, pdfDeTeste, somarDias } from './apoio/documentos';
import { entrar, unico, vigiar } from './apoio/telas';
import { aviso, criarDocumento, focarSetor } from './apoio/telasDocumentos';

const VALIDADE = somarDias(hojeSP(), 400);

async function consultar<T>(sql: string, args: unknown[] = []): Promise<T[]> {
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query(sql, args)) as unknown as [T[]];
    return linhas;
  } finally {
    await banco.encerrar();
  }
}

async function setor(nome: string): Promise<number> {
  const banco = abrirBanco();
  try {
    return await idDoSetor(banco.pool, nome);
  } finally {
    await banco.encerrar();
  }
}

// ---------------------------------------------------------------------------
// v3-telas_fidelidade-02
// ---------------------------------------------------------------------------

test('v3-telas_fidelidade-02: o foco trocado em outra aba não muda o Setor do formulário novo aberto; o envio grava o que a tela mostrava', async ({
  page,
}) => {
  const vigia = vigiar(page.context());
  await entrar(page, 'docQualidade');
  const enf = await setor('Enfermagem');
  // O relógio da página: para passar dos 30 s em que o foco da sessão vale
  // como fresco no cache (staleTime do seletor) sem esperar de verdade.
  await page.clock.install();
  try {
    await page.goto('/app/documentos/novo');
    const campo = page.locator('#doc-setor');
    const topo = page.getByLabel('Setor em foco:');
    await expect(campo).toHaveValue('');
    await expect(topo).toHaveValue('0');

    // Outra aba (o mesmo cookie) troca o foco para a Enfermagem.
    const outra = await page.context().newPage();
    await outra.goto('/app/documentos/controlados');
    await focarSetor(outra, 'Enfermagem (ENF)');
    await outra.close();

    // A pessoa volta à aba do formulário: a janela recebe o foco e o seletor
    // do topo, vencido, é buscado de novo (refetchOnWindowFocus).
    await page.clock.fastForward(31_000);
    const busca = page.waitForResponse(
      (r) => r.url().endsWith('/api/documentos/setor-em-foco') && r.request().method() === 'GET',
    );
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await busca;
    await expect(topo).toHaveValue(String(enf));
    // antes: o campo Setor seguia a consulta e virava a Enfermagem
    await expect(campo).toHaveValue('');

    // Cadastrar grava o setor que a tela mostrava ("— Sem setor —"), como o PHP.
    const titulo = unico('Foco de outra aba');
    await page.getByLabel('Título').fill(titulo);
    await page.locator('#doc-categoria').selectOption({ index: 1 });
    await page.getByLabel('Validade').fill(VALIDADE);
    await page.getByLabel('Arquivo', { exact: true }).setInputFiles(pdfDeTeste('outra-aba'));
    await page.getByRole('button', { name: 'Cadastrar' }).click();
    await expect(aviso(page, 'Documento cadastrado com sucesso!')).toBeVisible();
    const [d] = await consultar<{ s: number | null }>(
      'SELECT sector_id AS s FROM doc_documents WHERE title = ?',
      [titulo],
    );
    expect(d!.s).toBeNull();

    // A troca feita no seletor DESTA aba continua levando o campo junto (fid-07).
    await page.goto('/app/documentos/novo');
    await expect(campo).toHaveValue(String(enf));
    await focarSetor(page, 'Todos os setores');
    await expect(campo).toHaveValue('');
  } finally {
    await focarSetor(page, 'Todos os setores');
  }
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// v3-carga_pdf-04
// ---------------------------------------------------------------------------

test('v3-carga_pdf-04: 1 500 ciências em 500 ciclos anteriores — a tela mostra as 1 000 mais recentes e os totais', async ({
  page,
}) => {
  test.skip(EXTERNO, 'grava direto no banco do e2e');
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  const titulo = unico('Muitas ciências');
  const id = await criarDocumento(page, { titulo, validade: VALIDADE, setorId: '' }, pdfDeTeste('ciencias'));
  const usuarios = [CONTAS.admin.usuario, CONTAS.editor.usuario, CONTAS.leitor.usuario];
  await consultar('UPDATE doc_documents SET ack_cycle = 501 WHERE id = ?', [id]);
  await consultar(
    `INSERT INTO doc_document_acknowledgments (document_id, user_id, cycle, document_version, document_status, acknowledged_at)
     SELECT ?, u.id, s.seq, 1, 'approved', '2026-01-01 00:00:00' + INTERVAL s.seq MINUTE
     FROM seq_1_to_500 s JOIN users u ON u.username IN (?, ?, ?)`,
    [id, ...usuarios],
  );
  await page.goto(`/app/documentos/${id}`);
  const historico = page.getByRole('button', { name: /Histórico de ciências anteriores/ });
  await expect(historico).toHaveText('Histórico de ciências anteriores (500 ciclo(s))');
  await historico.click();
  await expect(page.locator('[data-testid="ciencias-cortadas"]')).toHaveText(
    'Mostrando as 1000 confirmações mais recentes de 1500.',
  );
  // 1 000 linhas, não 1 500: os ciclos 500 a 168 inteiros (3 cada) e uma do 167
  const lista = page.locator(`[id="${await historico.getAttribute('aria-controls')}"]`);
  await expect(lista.locator('tbody tr')).toHaveCount(1000);
  const ciclos = lista.locator('.fw-semibold');
  await expect(ciclos).toHaveCount(334);
  await expect(ciclos.first()).toHaveText('Ciclo 500 — 3 leitura(s)');
  await expect(ciclos.last()).toHaveText('Ciclo 167 — 1 leitura(s)');
  vigia.conferir();
});
