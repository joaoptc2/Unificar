/**
 * Conta da pessoa (docs/porte-administracao.md AD1–AD24) contra o build de
 * produção, com o gesto de quem usa:
 *
 *  - "Esqueci minha senha" a partir do login: a mesma resposta para e-mail
 *    que existe e que não existe; o link chega pela fila, com o Node como
 *    executor (o estado depois da virada; lido do corpo guardado como a
 *    rodada da fila o abriria no envio), a redefinição recusa confirmação
 *    divergente, troca a senha, e o link não serve duas vezes;
 *  - Meu perfil: nome e telefone gravados, "Meus acessos" com a contagem do
 *    módulo, recusa de nome vazio sem perder o que foi digitado;
 *  - Senha e 2FA: troca da senha pela tela; 2FA com a chave e o QR desenhados
 *    no navegador (nenhum pedido sai para outro endereço), ativação com o
 *    código do aplicativo, login pedindo o código e desativação;
 *  - celular (390 px), teclado, console e CSP limpos.
 */
import { expect, test, type Page } from '@playwright/test';
import { Administracao } from '@unificar/shared';
import { codigoTotp, esperarPasso, idDoUsuario, passoAtual, restaurarConta } from './apoio/administracao';
import { abrirBanco } from './apoio/banco';
import { CONTAS, SENHA } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { entrar, semRolagemHorizontal, vigiar } from './apoio/telas';
import { abrirCorpoDaRedefinicao } from '../../api/src/nucleo/linkDeRedefinicao';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const banco = abrirBanco();
const CONTA = CONTAS.admConta;
const NOVA_SENHA = 'Redefinida@2026';

test.afterAll(async () => {
  const id = await idDoUsuario(banco.pool, CONTA.usuario);
  await restaurarConta(banco.pool, CONTA.usuario);
  await banco.pool.query("DELETE FROM mail_queue WHERE ref_type = 'password_reset' AND to_email = ?", [
    CONTA.email,
  ]);
  await banco.pool.query('DELETE FROM password_resets WHERE user_id = ?', [id]);
  await banco.pool.query('UPDATE users SET name = ?, phone = NULL WHERE id = ?', [CONTA.nome, id]);
  await banco.encerrar();
});

async function entrarCom(page: Page, usuario: string, senha: string): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(usuario);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function abrirMenuDoUsuario(page: Page) {
  await page.locator('.portal-topbar .dropdown-toggle').click();
}

/**
 * O link da última mensagem de redefinição na fila (o token de 64
 * hexadecimais). Só com o Node como executor a mensagem passa pela fila, com
 * o token cifrado (com o PHP como executor ela sai na hora e nada fica na
 * fila: seg1-02). O teste abre o corpo como a rodada da fila o abriria no
 * envio (a API do e2e roda sem APP_KEY, a chave vazia do config).
 */
async function tokenDaFila(desde: number): Promise<string> {
  let token = '';
  await expect
    .poll(
      async () => {
        const [linhas] = (await banco.pool.query(
          `SELECT body_html FROM mail_queue
            WHERE ref_type = 'password_reset' AND to_email = ? AND id > ? ORDER BY id DESC LIMIT 1`,
          [CONTA.email, desde],
        )) as unknown as [{ body_html: string }[]];
        // O corpo guardado (token cifrado), nunca o link pronto (seg1-02).
        const guardado = linhas[0]?.body_html ?? '';
        const aberto = guardado
          ? abrirCorpoDaRedefinicao(guardado, process.env.APP_KEY ?? '', 'http://e2e.invalid')
          : null;
        token = /token=([0-9a-f]{64})/.exec(aberto ?? '')?.[1] ?? '';
        return token;
      },
      { timeout: 10_000 },
    )
    .not.toBe('');
  return token;
}

async function ultimoIdDaFila(): Promise<number> {
  const [linhas] = (await banco.pool.query(
    'SELECT COALESCE(MAX(id), 0) AS n FROM mail_queue',
  )) as unknown as [{ n: number }[]];
  return Number(linhas[0]?.n ?? 0);
}

test('esqueci minha senha: mesma resposta para quem existe e quem não existe, link pela fila, uma vez só', async ({
  page,
}) => {
  test.skip(EXTERNO, 'lê a fila de e-mail do banco do e2e');
  // O Node como executor da fila durante este teste (o banco do e2e não
  // define cron.executor; ausente é o PHP, e aí o e-mail sairia na hora).
  const [antes] = (await banco.pool.query(
    "SELECT setting_value FROM settings WHERE setting_key = 'cron.executor'",
  )) as unknown as [{ setting_value: string | null }[]];
  await banco.pool.query(
    "INSERT INTO settings (setting_key, setting_value) VALUES ('cron.executor', 'node') ON DUPLICATE KEY UPDATE setting_value = 'node'",
  );
  const restaurarExecutor = async () => {
    if (antes[0]) {
      await banco.pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'cron.executor'", [
        antes[0].setting_value,
      ]);
    } else {
      await banco.pool.query("DELETE FROM settings WHERE setting_key = 'cron.executor'");
    }
  };
  try {
    const vigia = vigiar(page);
    // As recusas esperadas (confirmação divergente, senha antiga, link usado).
    vigia.permitir(/status of (400|401|422)/);
    const desde = await ultimoIdDaFila();

    // Do login, pelo link (a pessoa não sabe o endereço da tela).
    await page.goto('/app/entrar');
    await page.getByRole('link', { name: M.esqueciMinhaSenha }).click();
    await expect(page).toHaveURL(/\/app\/esqueci-senha$/);
    await expect(page).toHaveTitle(new RegExp(`^${M.recuperarTitulo}`));
    await expect(page.getByText(M.recuperarTexto)).toBeVisible();

    // E-mail que não existe: a mesma resposta, de volta ao login.
    await page.getByLabel('E-mail', { exact: true }).pressSequentially('ninguem.e2e@example.com');
    await page.getByRole('button', { name: M.enviarLink }).click();
    await expect(page).toHaveURL(/\/app\/entrar$/);
    await expect(page.getByText(M.recuperacaoEnviada)).toBeVisible();

    // O e-mail da conta, digitado com espaços em volta (como quem cola do e-mail).
    // Espera a tela de recuperação e usa o rótulo exato: "E-mail" também casa
    // com "CPF, e-mail ou usuário" da tela de entrada, e o preenchimento caía
    // nela quando a troca de tela ainda não tinha terminado (revisão da
    // junção, rev3-05: falha intermitente).
    await page.getByRole('link', { name: M.esqueciMinhaSenha }).click();
    await expect(page).toHaveURL(/\/app\/esqueci-senha$/);
    await page.getByLabel('E-mail', { exact: true }).fill(`  ${CONTA.email} `);
    await page.getByLabel('E-mail', { exact: true }).press('Enter');
    await expect(page).toHaveURL(/\/app\/entrar$/);
    await expect(page.getByText(M.recuperacaoEnviada)).toBeVisible();

    const token = await tokenDaFila(desde);
    await page.goto(`/app/redefinir-senha#token=${token}`);
    await expect(page.getByText(M.redefinirTexto)).toBeVisible();
    // Confirmação divergente: o erro na tela, nada gravado.
    await page.getByLabel('Nova senha (mín. 8 caracteres)').fill(NOVA_SENHA);
    await page.getByLabel('Confirmar nova senha').fill(`${NOVA_SENHA}x`);
    await page.getByRole('button', { name: 'Redefinir senha' }).click();
    await expect(page.getByText(M.senhaCurtaOuDivergente)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/redefinir-senha/);

    await page.getByLabel('Confirmar nova senha').fill(NOVA_SENHA);
    await page.getByRole('button', { name: 'Redefinir senha' }).click();
    await expect(page).toHaveURL(/\/app\/entrar$/);
    await expect(page.getByText(M.senhaRedefinida)).toBeVisible();

    // A senha antiga não entra; a nova entra.
    await entrarCom(page, CONTA.usuario, SENHA);
    await expect(page.getByText('Credenciais inválidas.')).toBeVisible();
    await entrarCom(page, CONTA.usuario, NOVA_SENHA);
    await expect(page).toHaveURL(/\/app\/?$/);

    // O mesmo link de novo (voltar no histórico do e-mail): inválido, para o pedido de outro.
    await page.goto(`/app/redefinir-senha#token=${token}`);
    await page.getByLabel('Nova senha (mín. 8 caracteres)').fill('Outra@2026x');
    await page.getByLabel('Confirmar nova senha').fill('Outra@2026x');
    await page.getByRole('button', { name: 'Redefinir senha' }).click();
    await expect(page).toHaveURL(/\/app\/esqueci-senha$/);
    await expect(page.getByText(M.linkInvalido)).toBeVisible();
    vigia.conferir();
    await restaurarConta(banco.pool, CONTA.usuario);
  } finally {
    await restaurarExecutor();
  }
});

test('meu perfil: grava nome e telefone, recusa nome vazio sem perder o digitado, mostra os acessos', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'admConta');
  await abrirMenuDoUsuario(page);
  await page.getByRole('link', { name: 'Meu perfil' }).click();
  await expect(page).toHaveURL(/\/app\/perfil$/);
  await expect(page.getByRole('heading', { level: 1, name: M.meuPerfil })).toBeVisible();
  await expect(page.getByLabel('E-mail')).toHaveValue(CONTA.email);
  await expect(page.getByLabel('E-mail')).toBeDisabled();
  const acessos = page.locator('[data-teste="meus-acessos"]');
  await expect(acessos).toContainText('Intranet');
  await expect(acessos).toContainText(M.permissoesDoModulo(1, 12));

  // Nome em branco: a recusa na tela, o telefone digitado continua lá.
  await page.getByLabel('Nome').fill('   ');
  await page.getByLabel('Telefone').fill('(00) 0000-0000');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText(M.informeONome)).toBeVisible();
  await expect(page.getByLabel('Telefone')).toHaveValue('(00) 0000-0000');

  await page.getByLabel('Nome').fill('Cora Conta Editada (e2e)');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText(M.perfilAtualizado)).toBeVisible();
  // O nome novo no topo, sem recarregar; e depois de reabrir a tela.
  await expect(page.locator('.portal-topbar .dropdown-toggle')).toContainText('Cora Conta Editada (e2e)');
  await page.reload();
  await expect(page.getByLabel('Nome')).toHaveValue('Cora Conta Editada (e2e)');
  await expect(page.getByLabel('Telefone')).toHaveValue('(00) 0000-0000');
  vigia.conferir();
});

test.describe('web2-01: perfil de conta que o Node não grava', () => {
  // O service worker atende os pedidos antes do page.route.
  test.use({ serviceWorkers: 'block' });

  test('administrador com o gravador pela visão: o aviso no topo, campos só de leitura e "Salvar" desligado', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    // A resposta de verdade, com o sinal que a API dá para a conta de
    // administrador quando o Node grava pela visão (DA2/XA27; o e2e comum
    // roda com o usuário root do banco, que grava tudo).
    await page.route(/\/app\/api\/conta\/perfil$/, async (rota) => {
      if (rota.request().method() !== 'GET') return rota.continue();
      const resposta = await rota.fetch();
      const corpo = (await resposta.json()) as Record<string, unknown>;
      await rota.fulfill({ response: resposta, json: { ...corpo, gravacaoBloqueada: true } });
    });
    await entrar(page, 'admConta');
    await page.goto('/app/perfil');
    await expect(page.getByRole('heading', { level: 1, name: M.meuPerfil })).toBeVisible();
    await expect(page.locator('.alert-info').filter({ hasText: M.contaDeAdministrador })).toBeVisible();
    await expect(page.getByLabel('Nome')).toHaveAttribute('readonly', '');
    await expect(page.getByLabel('Telefone')).toHaveAttribute('readonly', '');
    await expect(page.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    // "Meus acessos" e o caminho para a "Senha e 2FA" continuam.
    await expect(page.locator('[data-teste="meus-acessos"]')).toContainText('Intranet');
    await expect(page.getByRole('link', { name: 'Senha e 2FA' })).toBeVisible();
    await page.unrouteAll({ behavior: 'wait' });
    vigia.conferir();
  });
});

test('senha e 2FA: troca da senha; 2FA com QR local, login pedindo o código e desativação', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const vigia = vigiar(page);
  // As recusas esperadas (senha atual errada, código errado).
  vigia.permitir(/status of (400|401|422)/);
  const externos: string[] = [];
  const origem = new URL(test.info().project.use.baseURL ?? 'http://localhost').host;
  page.on('request', (r) => {
    const host = new URL(r.url()).host;
    if (/^https?:/.test(r.url()) && host !== origem) externos.push(r.url());
  });
  await entrar(page, 'admConta');
  await abrirMenuDoUsuario(page);
  await page.getByRole('link', { name: 'Senha e 2FA' }).click();
  await expect(page).toHaveURL(/\/app\/perfil\/seguranca$/);
  await expect(page.getByRole('heading', { level: 1, name: M.segurancaTitulo })).toBeVisible();

  // Senha: atual errada é recusada; a certa troca e volta ao início.
  await page.getByLabel('Senha atual').fill('errada-123');
  await page.getByLabel('Nova senha (mín. 8 caracteres)').fill(NOVA_SENHA);
  await page.getByLabel('Confirmar nova senha').fill(NOVA_SENHA);
  await page.getByRole('button', { name: 'Alterar senha' }).click();
  await expect(page.getByText('Senha atual incorreta.')).toBeVisible();
  // A recusa limpa os campos de senha (como o PHP, que recarregava a tela): digitar de novo.
  await expect(page.getByLabel('Nova senha (mín. 8 caracteres)')).toHaveValue('');
  await page.getByLabel('Senha atual').fill(SENHA);
  await page.getByLabel('Nova senha (mín. 8 caracteres)').fill(NOVA_SENHA);
  await page.getByLabel('Confirmar nova senha').fill(NOVA_SENHA);
  await page.getByRole('button', { name: 'Alterar senha' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
  await expect(page.getByText('Senha alterada com sucesso.')).toBeVisible();
  await restaurarConta(banco.pool, CONTA.usuario);

  // 2FA: a chave e o QR (desenhado aqui, sem serviço de fora).
  await page.goto('/app/perfil/seguranca');
  await page.getByRole('button', { name: 'Configurar 2FA' }).click();
  const chave = (await page.locator('[data-teste="chave-2fa"]').innerText()).trim();
  expect(chave).toMatch(/^[A-Z2-7]{16,}$/);
  const qr = page.locator('[data-teste="qr-2fa"]');
  await expect(qr).toBeVisible();
  await expect(qr).toHaveAttribute('role', 'img');
  await expect(qr.locator('path')).toHaveAttribute('d', /^M/);

  // Código errado: o 2FA não liga.
  await page.locator('#seg-codigo-ativar').fill('000000');
  await page.getByRole('button', { name: 'Ativar 2FA' }).click();
  await expect(page.getByText(M.doisFatoresNaoAtivado)).toBeVisible();

  const passo = passoAtual();
  await page.locator('#seg-codigo-ativar').fill(codigoTotp(chave, passo));
  await page.getByRole('button', { name: 'Ativar 2FA' }).click();
  await expect(page.getByText(M.doisFatoresAtivado)).toBeVisible();
  await expect(page.getByText(M.doisFatoresAtivo)).toBeVisible();
  if (!EXTERNO) {
    const id = await idDoUsuario(banco.pool, CONTA.usuario);
    const [linhas] = (await banco.pool.query(
      "SELECT details FROM audit_log WHERE action = '2fa.enable' AND user_id = ? ORDER BY id DESC LIMIT 1",
      [id],
    )) as unknown as [{ details: string }[]];
    expect(JSON.parse(linhas[0]!.details)).toEqual({ ...Administracao.DETALHES_2FA_ATIVADO });
  }

  // Sair e entrar: a senha leva ao código; o código do passo seguinte entra.
  await abrirMenuDoUsuario(page);
  await page.getByRole('button', { name: 'Sair' }).click();
  await entrarCom(page, CONTA.usuario, SENHA);
  await expect(page.getByText('Digite o código de 6 dígitos do seu aplicativo autenticador.')).toBeVisible();
  // rev3-05: o campo do código nasce vazio (antes, o <input> da senha era
  // reaproveitado e a senha aparecia nele, à mostra, e ia no lugar do código).
  await expect(page.getByLabel('Código')).toHaveValue('');
  await page.getByLabel('Código').pressSequentially(codigoTotp(chave, passo + 1));
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);

  // Desativar pede um código ainda não usado (o anti-replay): o do passo seguinte.
  await esperarPasso(passo + 1);
  await page.goto('/app/perfil/seguranca');
  await page.locator('#seg-codigo-desativar').fill(codigoTotp(chave, passoAtual() + 1));
  await page.getByRole('button', { name: 'Desativar' }).click();
  await expect(page.getByText(M.doisFatoresDesativado)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Configurar 2FA' })).toBeVisible();

  expect(externos, 'pedidos a outros endereços').toEqual([]);
  vigia.conferir();
});

test('celular e teclado: as telas da conta sem rolagem de lado, o login chega ao "Esqueci" pelo Tab', async ({
  browser,
}) => {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await contexto.newPage();
  const vigia = vigiar(contexto);
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').focus();
  // Usuário → senha → Entrar → Esqueci minha senha.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: M.esqueciMinhaSenha })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app\/esqueci-senha$/);
  await semRolagemHorizontal(page);
  await page.goto('/app/redefinir-senha');
  await semRolagemHorizontal(page);

  await entrar(page, 'admConta');
  for (const caminho of ['/app/perfil', '/app/perfil/seguranca']) {
    await page.goto(caminho);
    await expect(page.locator('h1')).toBeVisible();
    await semRolagemHorizontal(page);
  }
  vigia.conferir();
  await contexto.close();
});
