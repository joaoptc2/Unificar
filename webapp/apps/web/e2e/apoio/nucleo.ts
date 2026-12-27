/**
 * Apoio dos e2e dos serviços do núcleo (docs/porte-nucleo.md §7.3): as
 * notificações são criadas pelo MESMO `notificar()` que os módulos e as
 * tarefas do app chamam (apps/api/src/nucleo/notificacoes.ts) — com o link no
 * formato antigo, como o PHP grava — ou pelo próprio Notifications::add do
 * PHP (`notificarPeloPhp`), e as linhas de auditoria entram direto no banco,
 * no formato do Core\Audit.
 *
 * Tudo fictício e marcado: os títulos das notificações levam MARCA e as
 * ações da auditoria começam por ACAO_E2E; o preparar.ts e o fim de cada
 * spec apagam o que sobrou.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Nucleo } from '@unificar/shared';
import { notificar } from '../../../api/src/nucleo/notificacoes';
import type { abrirBanco } from './banco';
import { CONTAS, type NomeConta } from './contas';
import { SEMEADOS } from './documentos';
import { CONFIG_PHP } from './uploads';

/** O harness do núcleo dos testes da API: chama o código PHP de verdade (Notifications::add). */
const HARNESS_NUCLEO = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../api/test/diferencial/php/nucleo.php',
);

type Banco = ReturnType<typeof abrirBanco>;
type Pool = Banco['pool'];

/** Marca dos títulos das notificações destes e2e. */
export const MARCA = '(e2e núcleo)';
/** Início das ações de auditoria semeadas por estes e2e. */
export const ACAO_E2E = 'e2e.auditoria.';
/**
 * Módulo das linhas semeadas: um do catálogo que nenhuma tela do app audita.
 * Era o "chat" até a Comunicação ganhar telas (docs/porte-chat.md §13); o
 * branch do chat trocou por "planejamento", que no principal já audita
 * (planos, quadros e diagramas): as linhas que os e2e do Planejamento deixam
 * entravam no filtro e no "Mais antigos" (junção da etapa 10,
 * docs/porte-chat.md §19.9). Depois foi o "meu", até o Meu espaço ganhar
 * telas e auditar (etapa 8, docs/porte-meu-espaco.md §12.2): como todo módulo
 * do catálogo já tem tela, passou a um módulo fictício, só destes testes
 * (nenhuma tela o audita; o filtro o mostra porque vem no endereço).
 */
export const MODULO_FICTICIO_E2E = 'teste_nao_portado';
export const MODULO_AUDITORIA_E2E = MODULO_FICTICIO_E2E;

export async function idDaConta(pool: Pool, conta: NomeConta): Promise<number> {
  const [linhas] = (await pool.query('SELECT id FROM users WHERE username = ?', [
    CONTAS[conta].usuario,
  ])) as unknown as [{ id: number }[]];
  const id = linhas[0]?.id;
  if (!id) throw new Error(`Conta do e2e ausente: ${conta}`);
  return id;
}

/** O id do POP de exemplo (setor Enfermagem), que a leitora do núcleo abre. */
export async function idDoPop(pool: Pool): Promise<number> {
  const [linhas] = (await pool.query(
    'SELECT id FROM doc_documents WHERE title = ? AND deleted_at IS NULL ORDER BY id LIMIT 1',
    [SEMEADOS.pop],
  )) as unknown as [{ id: number }[]];
  const id = linhas[0]?.id;
  if (!id) throw new Error('O POP de exemplo não foi semeado (apoio/documentos.ts).');
  return id;
}

/**
 * Põe (ou tira) a conta no setor Enfermagem do Documentos — o do POP de
 * exemplo. Só durante o spec do sino: as contagens de usuários do setor dos
 * e2e de Documentos continuam as mesmas (o preparar.ts também desfaz).
 */
export async function noSetorDoPop(pool: Pool, conta: NomeConta, dentro: boolean): Promise<void> {
  const usuario = await idDaConta(pool, conta);
  const [setores] = (await pool.query(
    "SELECT id FROM doc_sectors WHERE hospital_id = 1 AND name = 'Enfermagem' AND deleted_at IS NULL ORDER BY id LIMIT 1",
  )) as unknown as [{ id: number }[]];
  const setor = setores[0]?.id;
  if (!setor) throw new Error('O setor Enfermagem não foi semeado (apoio/documentos.ts).');
  if (dentro) {
    await pool.query('INSERT IGNORE INTO doc_user_sectors (user_id, sector_id) VALUES (?, ?)', [
      usuario,
      setor,
    ]);
  } else {
    await pool.query('DELETE FROM doc_user_sectors WHERE user_id = ? AND sector_id = ?', [usuario, setor]);
  }
}

/** O link que a rotina de vencimento do PHP grava para um documento (a barra codificada, NC16). */
export const linkAntigoDoDocumento = (id: number) => `index.php?m=documentos&url=documents%2Fview&id=${id}`;

/** notificar() do núcleo, com a marca no título. Devolve o id da linha criada. */
export async function notificarPeloNucleo(
  banco: Banco,
  conta: NomeConta,
  entrada: Omit<Nucleo.NotificacaoNova, 'destinatarios'>,
): Promise<number> {
  const usuario = await idDaConta(banco.pool, conta);
  await notificar(banco.db, { ...entrada, titulo: `${entrada.titulo} ${MARCA}`, destinatarios: [usuario] });
  const [linhas] = (await banco.pool.query(
    'SELECT MAX(id) AS id FROM notifications WHERE user_id = ? AND title = ?',
    [usuario, `${entrada.titulo} ${MARCA}`],
  )) as unknown as [{ id: number }[]];
  return Number(linhas[0]!.id);
}

/**
 * Notificações gravadas PELO PHP (o Notifications::add de verdade, pelo
 * harness do núcleo dos testes da API) — como as rotinas e as telas dos
 * módulos ainda no PHP gravam, com o link no formato delas (NC16). A marca
 * vai no título, para a limpeza de sempre.
 */
export function notificarPeloPhp(
  usuario: number,
  entradas: { modulo: string; titulo: string; link: string | null }[],
): void {
  const consultas = entradas.map((e) => ({
    tipo: 'notificar',
    destinatarios: [usuario],
    titulo: `${e.titulo} ${MARCA}`,
    mensagem: null,
    link: e.link,
    tipoNotificacao: 'info',
    modulo: e.modulo,
  }));
  execFileSync(process.env.PHP_BIN ?? 'php', [HARNESS_NUCLEO], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: {
      ...process.env,
      UNIFICAR_CONFIG: CONFIG_PHP,
      UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
    },
  });
}

/** A notificação está lida (read_at preenchido)? */
export async function lida(pool: Pool, id: number): Promise<boolean> {
  const [linhas] = (await pool.query('SELECT read_at FROM notifications WHERE id = ?', [id])) as unknown as [
    { read_at: string | null }[],
  ];
  return linhas[0]?.read_at !== null && linhas[0]?.read_at !== undefined;
}

/** Apaga as notificações e as linhas de auditoria destes e2e (e as revelações de IP delas). */
export async function limparNucleo(pool: Pool): Promise<void> {
  await pool.query('DELETE FROM notifications WHERE title LIKE ?', [`%${MARCA}`]);
  const [semeadas] = (await pool.query('SELECT id FROM audit_log WHERE action LIKE ?', [
    `${ACAO_E2E}%`,
  ])) as unknown as [{ id: number }[]];
  const ids = semeadas.map((l) => String(l.id));
  if (ids.length > 0) {
    await pool.query("DELETE FROM audit_log WHERE action = 'audit.ip_revelado' AND entity_id IN (?)", [ids]);
    await pool.query('DELETE FROM audit_log WHERE action LIKE ?', [`${ACAO_E2E}%`]);
  }
}
