/**
 * Conferência dos arquivos referenciados (etapa 11, webapp/docs/virada.md
 * V12; migracao-total.md §8.3 e §8.11, passo 13): para cada coluna do banco
 * que guarda o caminho (o token) de um arquivo, quantos existem e quantos
 * faltam no disco; e, em cada pasta de envio, quantos arquivos nenhuma linha
 * cita (órfãos; uploads/chat/attachments incluída, porte-chat.md §14.9).
 *
 *   node dist/arquivos-conferir.js       # no servidor: sudo unificar-arquivos-conferir
 *
 * Roda antes do D (linha de base: o PHP já pode ter órfãos e faltas) e
 * depois (passo 13): os números têm de bater. SÓ LÊ: nenhum arquivo é
 * criado, movido ou apagado, e do banco só se faz SELECT das colunas de
 * caminho. A saída leva só tabela, coluna, pasta (o nome fixo dela) e
 * contagens — nunca nome de arquivo, caminho de arquivo nem valor de linha.
 *
 * Cada token é lido como o app o lê (nucleo/arquivos/raizes.ts,
 * caminhoDoToken): Documentos pela unidade da linha, RH nas duas raízes
 * (privada primeiro), chat e Manutenção nas raízes delas; os tokens públicos
 * (uploads/<pasta>/<nome>: layouts, marca, avatares) dentro de UPLOADS_DIR.
 * O anexo do canal de denúncias entra só na contagem (existe ou falta), como
 * qualquer outro: nada que identifique a denúncia sai daqui.
 *
 * Ambiente: DB_* do webapp.env, a conta só leitura do comando
 * (MIGRACOES_DB_USER/MIGRACOES_DB_PASSWORD, a conta de DDL, que lê todas as
 * tabelas), UPLOADS_DIR e STORAGE_DIR. Códigos: 0 conferido (mesmo com faltas
 * ou órfãos: é uma contagem), 2 uso ou configuração inválidos, 3 recusada.
 */
import { readdir, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createPool, type Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import {
  PERFIS_ARQUIVO,
  caminhoDoToken,
  raizesDaConfig,
  tokenRecusado,
  type RaizesDeArquivo,
} from './nucleo/arquivos';

export const SAIDA_ARQUIVOS_CONFERIR = { ok: 0, uso: 2, recusada: 3 } as const;

type Tipo = 'documentos' | 'rh' | 'chat' | 'manutencao' | 'publico';

/** Uma coluna de caminho de arquivo: a tabela, a coluna e como o token é lido. */
export interface ColunaDeArquivo {
  tabela: string;
  coluna: string;
  tipo: Tipo;
  /** O SELECT do token (e da unidade, nos Documentos). Sem ele, a coluna inteira não nula. */
  consulta?: string;
}

/**
 * As colunas de caminho de arquivo do banco, por módulo. Toda coluna nova
 * que guarde um arquivo entra aqui (o teste confere que cada uma existe no
 * schema Drizzle).
 */
export const COLUNAS_DE_ARQUIVO: readonly ColunaDeArquivo[] = [
  // Documentos: só o nome, na pasta da unidade do documento.
  {
    tabela: 'doc_documents',
    coluna: 'file_path',
    tipo: 'documentos',
    consulta: `SELECT file_path AS token, hospital_id AS unidade FROM doc_documents
                WHERE file_path IS NOT NULL AND file_path <> ''`,
  },
  {
    tabela: 'doc_document_versions',
    coluna: 'file_path',
    tipo: 'documentos',
    consulta: `SELECT v.file_path AS token, d.hospital_id AS unidade
                 FROM doc_document_versions v JOIN doc_documents d ON d.id = v.document_id
                WHERE v.file_path IS NOT NULL AND v.file_path <> ''`,
  },
  // Layouts (Intranet e Documentos), marca e avatares: uploads/<pasta>/<nome>.
  { tabela: 'intra_layouts', coluna: 'logo_path', tipo: 'publico' },
  { tabela: 'intra_layouts', coluna: 'background_path', tipo: 'publico' },
  { tabela: 'intra_layouts', coluna: 'cover_background_path', tipo: 'publico' },
  {
    tabela: 'settings',
    coluna: 'brand.*',
    tipo: 'publico',
    consulta: `SELECT setting_value AS token FROM settings
                WHERE setting_key LIKE 'brand.%' AND setting_value LIKE 'uploads/%'`,
  },
  { tabela: 'users', coluna: 'avatar', tipo: 'publico' },
  // Chat.
  { tabela: 'chat_message_attachments', coluna: 'file_path', tipo: 'chat' },
  { tabela: 'chat_custom_emojis', coluna: 'image_path', tipo: 'chat' },
  // RH (as colunas da limpeza de órfãos, U3, e o anexo do canal).
  ...RH.COLUNAS_DE_ARQUIVO_RH.map(([tabela, coluna]) => ({ tabela, coluna, tipo: 'rh' as const })),
  { tabela: 'rh_complaints', coluna: 'attachment_path', tipo: 'rh' },
  // Manutenção.
  { tabela: 'man_service_orders', coluna: 'photo_path', tipo: 'manutencao' },
  { tabela: 'man_equipment_calibrations', coluna: 'certificate_path', tipo: 'manutencao' },
  { tabela: 'man_cleaning_executions', coluna: 'photo_path', tipo: 'manutencao' },
  { tabela: 'man_inspection_executions', coluna: 'photo_path', tipo: 'manutencao' },
];

/** As pastas de envio cujos arquivos sem referência são contados (rótulo fixo → caminho). */
export function pastasDeEnvio(raizes: RaizesDeArquivo): { rotulo: string; pasta: string }[] {
  const r: { rotulo: string; pasta: string }[] = [];
  const { uploads, storage } = raizes;
  if (uploads) {
    r.push({ rotulo: 'uploads/documentos', pasta: join(uploads, 'documentos') });
    r.push({ rotulo: 'uploads/layouts', pasta: join(uploads, 'layouts') });
    r.push({ rotulo: 'uploads/branding', pasta: join(uploads, 'branding') });
    r.push({ rotulo: 'uploads/avatars', pasta: join(uploads, 'avatars') });
    r.push({ rotulo: 'uploads/chat/attachments', pasta: join(uploads, 'chat', 'attachments') });
    r.push({ rotulo: 'uploads/chat/emojis', pasta: join(uploads, 'chat', 'emojis') });
    r.push({ rotulo: 'uploads/rh', pasta: join(uploads, 'rh') });
    r.push({ rotulo: 'uploads/manutencao', pasta: join(uploads, 'manutencao') });
  }
  if (storage) {
    r.push({ rotulo: 'storage/uploads/rh', pasta: join(storage, 'uploads', 'rh') });
    r.push({ rotulo: 'storage/uploads/manutencao', pasta: join(storage, 'uploads', 'manutencao') });
  }
  return r;
}

export interface ContagemDaColuna {
  tabela: string;
  coluna: string;
  existentes: number;
  faltando: number;
  /** Tokens fora do formato que o app lê (".." , absoluto, esquema): contados à parte, nunca seguidos. */
  foraDoFormato: number;
  /** A coluna ou a tabela não existe neste banco (módulo não instalado). */
  ausente: boolean;
}

export interface ContagemDaPasta {
  rotulo: string;
  arquivos: number;
  orfaos: number;
  /** A pasta existe mas não se leu (EACCES): a contagem dela não aconteceu. */
  semAcesso: boolean;
}

export interface Conferencia {
  colunas: ContagemDaColuna[];
  pastas: ContagemDaPasta[];
}

/** O token público (uploads/<pasta>/<nome>) dentro de UPLOADS_DIR, como arquivo comum. */
async function caminhoPublico(uploads: string | null, token: string): Promise<string | null> {
  const t = token.replace(/^\/+/, '');
  if (!uploads || !t.startsWith('uploads/')) return null;
  try {
    const base = await realpath(uploads);
    const real = await realpath(join(base, t.slice('uploads/'.length)));
    if (!real.startsWith(`${base}/`)) return null;
    return (await stat(real)).isFile() ? real : null;
  } catch {
    return null;
  }
}

async function resolver(
  raizes: RaizesDeArquivo,
  tipo: Tipo,
  token: string,
  unidade: number,
): Promise<string | null> {
  if (tipo === 'publico') return caminhoPublico(raizes.uploads, token);
  return caminhoDoToken(PERFIS_ARQUIVO[tipo], raizes, token, { unidade, permitirDenuncias: true });
}

/** Todos os arquivos comuns sob a pasta (recursivo), pelo caminho real; links não são seguidos. */
async function arquivosSob(pasta: string, saida: string[]): Promise<void> {
  const entradas = await readdir(pasta, { withFileTypes: true });
  for (const e of entradas) {
    const c = join(pasta, e.name);
    if (e.isDirectory()) {
      try {
        await arquivosSob(c, saida);
      } catch {
        // subpasta sem acesso: fica de fora da contagem desta pasta
      }
    } else if (e.isFile()) {
      saida.push(await realpath(c).catch(() => c));
    }
  }
}

export async function conferirArquivos(pool: Pool, raizes: RaizesDeArquivo): Promise<Conferencia> {
  const referenciados = new Set<string>();
  const colunas: ContagemDaColuna[] = [];
  for (const c of COLUNAS_DE_ARQUIVO) {
    const cont: ContagemDaColuna = {
      tabela: c.tabela,
      coluna: c.coluna,
      existentes: 0,
      faltando: 0,
      foraDoFormato: 0,
      ausente: false,
    };
    let linhas: { token: unknown; unidade?: unknown }[];
    try {
      const [r] = await pool.query(
        c.consulta ??
          `SELECT \`${c.coluna}\` AS token FROM \`${c.tabela}\` WHERE \`${c.coluna}\` IS NOT NULL AND \`${c.coluna}\` <> ''`,
      );
      linhas = r as typeof linhas;
    } catch (e) {
      const codigo = (e as { errno?: number }).errno;
      // 1146 tabela ausente, 1054 coluna ausente: módulo não instalado neste banco.
      if (codigo === 1146 || codigo === 1054) {
        cont.ausente = true;
        colunas.push(cont);
        continue;
      }
      throw e;
    }
    for (const l of linhas) {
      const token = String(l.token);
      if (tokenRecusado(token.replace(/^\/+/, '')) && c.tipo !== 'publico') {
        cont.foraDoFormato++;
        continue;
      }
      if (c.tipo === 'publico' && (token.includes('..') || !/^\/?uploads\//.test(token))) {
        cont.foraDoFormato++;
        continue;
      }
      const achado = await resolver(raizes, c.tipo, token, Number(l.unidade ?? 0));
      if (achado) {
        cont.existentes++;
        referenciados.add(achado);
      } else {
        cont.faltando++;
      }
    }
    colunas.push(cont);
  }
  const pastas: ContagemDaPasta[] = [];
  for (const { rotulo, pasta } of pastasDeEnvio(raizes)) {
    const arquivos: string[] = [];
    let semAcesso = false;
    try {
      await arquivosSob(pasta, arquivos);
    } catch (e) {
      const codigo = (e as { code?: string }).code;
      if (codigo !== 'ENOENT' && codigo !== 'ENOTDIR') semAcesso = true;
    }
    // .gitkeep, .htaccess e afins não são envio de ninguém.
    const comuns = arquivos.filter((a) => !a.slice(a.lastIndexOf('/') + 1).startsWith('.'));
    pastas.push({
      rotulo,
      arquivos: comuns.length,
      orfaos: comuns.filter((a) => !referenciados.has(a)).length,
      semAcesso,
    });
  }
  return { colunas, pastas };
}

/** As linhas da saída: só tabela, coluna, rótulo da pasta e contagens. */
export function linhasDaConferencia(c: Conferencia): string[] {
  const l: string[] = ['Arquivos referenciados (tabela.coluna: existentes / faltando):'];
  for (const x of c.colunas) {
    if (x.ausente) {
      l.push(`  ${x.tabela}.${x.coluna}: (não existe neste banco)`);
      continue;
    }
    l.push(
      `  ${x.tabela}.${x.coluna}: ${x.existentes} / ${x.faltando}${x.foraDoFormato ? ` (${x.foraDoFormato} fora do formato)` : ''}`,
    );
  }
  l.push('Pastas de envio (pasta: arquivos / órfãos):');
  for (const p of c.pastas)
    l.push(`  ${p.rotulo}: ${p.semAcesso ? 'SEM ACESSO' : `${p.arquivos} / ${p.orfaos}`}`);
  const faltam = c.colunas.reduce((s, x) => s + x.faltando, 0);
  const orfaos = c.pastas.reduce((s, p) => s + p.orfaos, 0);
  l.push(`Total: ${faltam} faltando, ${orfaos} órfãos`);
  return l;
}

const Ambiente = z.object({
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_SOCKET: z.string().optional(),
  DB_NAME: z.string().regex(/^[A-Za-z0-9_]{1,64}$/),
  MIGRACOES_DB_USER: z.string().default(''),
  MIGRACOES_DB_PASSWORD: z.string().default(''),
  UPLOADS_DIR: z.string().default(''),
  STORAGE_DIR: z.string().default(''),
});

export async function principal(
  argumentos: string[],
  saida: (l: string) => void,
  env = process.env,
): Promise<number> {
  if (argumentos.length > 0) {
    saida('uso: node dist/arquivos-conferir.js');
    return SAIDA_ARQUIVOS_CONFERIR.uso;
  }
  const amb = Ambiente.safeParse(env);
  if (!amb.success || (amb.data.UPLOADS_DIR === '' && amb.data.STORAGE_DIR === '')) {
    saida(
      'configuração inválida: confira DB_NAME, DB_SOCKET/DB_HOST, UPLOADS_DIR e STORAGE_DIR no webapp.env',
    );
    return SAIDA_ARQUIVOS_CONFERIR.uso;
  }
  const a = amb.data;
  if (a.MIGRACOES_DB_USER === '') {
    saida('recusada: sem a conta do comando (MIGRACOES_DB_USER em /etc/unificar/migracoes.env)');
    return SAIDA_ARQUIVOS_CONFERIR.recusada;
  }
  const pool = createPool({
    ...(a.DB_SOCKET ? { socketPath: a.DB_SOCKET } : { host: a.DB_HOST, port: a.DB_PORT }),
    user: a.MIGRACOES_DB_USER,
    password: a.MIGRACOES_DB_PASSWORD,
    database: a.DB_NAME,
    charset: 'utf8mb4',
    connectionLimit: 1,
  });
  try {
    // Só leitura, também do lado do banco.
    await pool.query('SET SESSION TRANSACTION READ ONLY');
    const c = await conferirArquivos(pool, raizesDaConfig(a));
    for (const l of linhasDaConferencia(c)) saida(l);
    return SAIDA_ARQUIVOS_CONFERIR.ok;
  } finally {
    await pool.end();
  }
}

// Ponto de entrada (só quando executado como comando, não quando importado por um teste).
if (process.argv[1] && /arquivos-?[cC]onferir\.(js|ts)$/.test(process.argv[1])) {
  principal(process.argv.slice(2), (l) => process.stdout.write(`${l}\n`)).then(
    (codigo) => process.exit(codigo),
    (e: unknown) => {
      const erro = e as { name?: string; code?: string };
      process.stdout.write(`falha: ${erro.name ?? 'Error'} codigo=${erro.code ?? '-'}\n`);
      process.exit(1);
    },
  );
}
