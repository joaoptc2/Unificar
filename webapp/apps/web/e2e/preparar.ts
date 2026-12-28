/**
 * Antes do e2e, direto no banco (o mesmo que a API do e2e usa):
 *
 * - zera as tentativas de login do IP local e das contas do e2e (os testes
 *   de integração acumulam falhas de 127.0.0.1 em login_attempts, e o
 *   limite do PHP bloquearia o login);
 * - cria (ou recria) as contas do e2e, com a senha do admin do banco local e
 *   as concessões de cada perfil em permission_grants — o mesmo formato que a
 *   Administração > Permissões do PHP grava;
 * - apaga os documentos e layouts que um e2e anterior deixou (prefixo "E2E ")
 *   e garante a Intranet ativa;
 * - recria os setores, os vínculos e os documentos de exemplo do módulo
 *   Documentos (apoio/documentos.ts) e os indicadores e planos de ação de
 *   exemplo da parte 2 (apoio/indicadores.ts);
 * - apaga as notificações e as linhas de auditoria que os e2e do sino e da
 *   auditoria deixaram (apoio/nucleo.ts);
 * - recria os setores, as categorias, os equipamentos, as peças, as OS, os
 *   locais com QR e a notificação do módulo Manutenção (apoio/manutencao.ts);
 * - apaga os planos, quadros, diagramas e modelos que um e2e anterior do
 *   Planejamento deixou (prefixo "E2E ") e garante o módulo ativo
 *   (apoio/planejamento.ts);
 * - devolve a marca que um e2e da Aparência cortado no meio deixou mudada
 *   (apoio/aparencia.ts);
 * - apaga as contas, os grupos e as configurações de e-mail que os e2e da
 *   Administração deixaram (apoio/administracao.ts);
 * - recria as cirurgias fictícias da Busca Fonada da CCIH
 *   (apoio/enfermagem.ts);
 * - apaga os canais, as conversas e as mensagens que o e2e da Comunicação
 *   deixou e garante o módulo ativo (apoio/chat.ts).
 *
 * Antes de tudo, confere que o config do PHP do e2e lê esse banco
 * (apoio/uploads.ts, conferirConfigPhp) e para com a causa se não ler.
 */
import { devolverAparencia } from './apoio/aparencia';
import { prepararRh } from './apoio/rh';
// parte (c): início
import { prepararRhParteC } from './apoio/rhParteC';
// parte (c): fim
// parte (d): início
import { prepararRhParteD } from './apoio/rhParteD';
// parte (d): fim
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { limparAdministracao, MIGRACOES_E2E } from './apoio/administracao';
import { abrirBanco } from './apoio/banco';
import { limparChat } from './apoio/chat';
import { CONTAS } from './apoio/contas';
import { prepararDocumentos } from './apoio/documentos';
import { prepararEnfermagem } from './apoio/enfermagem';
import { EXTERNO } from './apoio/externo';
import { prepararManutencao } from './apoio/manutencao';
import { prepararIndicadores } from './apoio/indicadores';
import { limparNucleo } from './apoio/nucleo';
// Meu espaço e Assistente (etapa 8)
import { limparMeu } from './apoio/meu';
import { prepararPlanejamento } from './apoio/planejamento';
import { conferirConfigPhp } from './apoio/uploads';

export default async function preparar(): Promise<void> {
  // O PHP do e2e lê o banco do teste? Num servidor externo, o PHP é o de lá.
  if (!EXTERNO) conferirConfigPhp(process.env.DB_NAME ?? 'unificar_webapp_test');
  const banco = abrirBanco();
  const { pool } = banco;
  try {
    const usuarios = Object.values(CONTAS).map((c) => c.usuario);
    await pool.query('DELETE FROM login_attempts WHERE identifier IN (?)', [
      ['admin', '127.0.0.1', '::1', ...usuarios],
    ]);
    // O limite conta por conta ('conta:<id>', como o PHP): as das contas do e2e.
    await pool.query(
      "DELETE la FROM login_attempts la JOIN users u ON la.identifier = CONCAT('conta:', u.id) WHERE u.username IN (?)",
      [['admin', ...usuarios]],
    );

    const [admins] = (await pool.query(
      "SELECT password_hash FROM users WHERE username = 'admin'",
    )) as unknown as [{ password_hash: string }[]];
    const hash = admins[0]?.password_hash;
    if (!hash) throw new Error("O banco do e2e precisa do usuário 'admin' (scripts/banco-local.php).");
    // O banco do app tem as migrações do D (sql/migrations/node/; etapa 11,
    // webapp/docs/virada.md V2): sem elas a API grava colunas que não existem
    // e a tela de Atualizações acusa pendência. Recriar: node scripts/bancos-de-teste.mjs.
    const doD = readdirSync(join(MIGRACOES_E2E, 'node')).filter((f) => f.endsWith('.sql'));
    const [marcadas] = (await pool.query(
      "SELECT filename FROM schema_migrations WHERE filename LIKE 'node/%'",
    )) as unknown as [{ filename: string }[]];
    const faltam = doD.filter((f) => !marcadas.some((m) => m.filename === `node/${f}`));
    if (faltam.length > 0)
      throw new Error(
        `O banco do e2e não tem ${faltam.length} migração(ões) do D (sql/migrations/node/): recrie com "node scripts/bancos-de-teste.mjs".`,
      );

    for (const conta of Object.values(CONTAS)) {
      if (conta.usuario === 'admin') continue;
      const trocar = 'trocarSenha' in conta && conta.trocarSenha ? 1 : 0;
      await pool.query(
        `INSERT INTO users (name, username, email, password_hash, is_admin, active, force_password_change)
         VALUES (?, ?, ?, ?, 0, 1, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), password_hash = VALUES(password_hash),
           is_admin = 0, active = 1, force_password_change = VALUES(force_password_change), two_factor_enabled = 0`,
        [
          conta.nome,
          conta.usuario,
          'email' in conta ? conta.email : `${conta.usuario}@e2e.invalid`,
          hash,
          trocar,
        ],
      );
      const [linhas] = (await pool.query('SELECT id FROM users WHERE username = ?', [
        conta.usuario,
      ])) as unknown as [{ id: number }[]];
      const id = linhas[0]!.id;
      await pool.query("DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ?", [id]);
      await pool.query('DELETE FROM user_group_members WHERE user_id = ?', [id]);
      for (const [modulo, chaves] of Object.entries(conta.concessoes)) {
        for (const chave of chaves) {
          await pool.query(
            `INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
             VALUES ('user', ?, ?, ?, 1)`,
            [id, modulo, chave],
          );
        }
      }
      // Meu espaço e Assistente (etapa 8): início — as negações (allowed = 0).
      for (const [modulo, chaves] of Object.entries('negacoes' in conta ? (conta.negacoes ?? {}) : {})) {
        for (const chave of chaves) {
          await pool.query(
            `INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
             VALUES ('user', ?, ?, ?, 0)`,
            [id, modulo, chave],
          );
        }
      }
      // Meu espaço e Assistente (etapa 8): fim
    }

    // Restos dos e2e da Administração (apoio/administracao.ts): as contas e os
    // grupos criados pela tela ("e2e_tela_*", "E2E ..."), com as concessões.
    await limparAdministracao(pool);
    // Restos de execuções anteriores (as versões vão junto, ON DELETE CASCADE).
    await pool.query("DELETE FROM intra_documents WHERE title LIKE 'E2E %'");
    await pool.query("DELETE FROM intra_layouts WHERE name LIKE 'E2E %'");
    await pool.query("UPDATE modules SET active = 1 WHERE slug = 'intranet'");
    // O layout semeado pela instalação (R98) ativo, e padrão se nenhum outro for.
    await pool.query("UPDATE intra_layouts SET active = 1 WHERE name = 'Padrão A4 (retrato)'");
    const [padroes] = (await pool.query(
      'SELECT COUNT(*) AS n FROM intra_layouts WHERE is_default = 1 AND active = 1',
    )) as unknown as [{ n: number }[]];
    if (Number(padroes[0]?.n ?? 0) === 0) {
      await pool.query("UPDATE intra_layouts SET is_default = 1 WHERE name = 'Padrão A4 (retrato)'");
    }
    await prepararDocumentos(pool);
    // Indicadores e planos de ação da parte 2 (depois dos setores e das contas).
    await prepararIndicadores(pool);
    // Restos dos e2e do sino e da auditoria (apoio/nucleo.ts) de uma execução cortada.
    await limparNucleo(pool);
    await prepararManutencao(pool);
    await prepararRh(pool);
    // parte (c): início — depois da parte (a), que apaga funcionários e setores (apoio/rhParteC.ts).
    await prepararRhParteC(pool);
    // parte (c): fim
    // parte (d): início — a funcionária com vínculo, pontos, brindes, resgate e solicitação.
    await prepararRhParteD(pool);
    // parte (d): fim
    await prepararPlanejamento(pool);
    // A marca que um e2e da Aparência cortado deixou (cor, Início, menu, temas, unidade).
    await devolverAparencia(pool);
    await prepararEnfermagem(pool);
    // Restos do e2e da Comunicação (apoio/chat.ts).
    await limparChat(pool);
    // Meu espaço e Assistente (etapa 8): início — restos e configuração de fábrica (apoio/meu.ts).
    await limparMeu(pool);
    // Meu espaço e Assistente (etapa 8): fim
  } finally {
    await banco.encerrar();
  }
}
