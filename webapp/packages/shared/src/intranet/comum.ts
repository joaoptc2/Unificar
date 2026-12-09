/**
 * Peças comuns dos contratos da Intranet: datas como o banco as guarda,
 * parâmetros de caminho e a leitura de campos de formulário com a semântica
 * do PHP ((int) e !empty()), usada onde o formulário ainda é multipart.
 */
import { z } from 'zod';

/**
 * DATETIME como texto, exatamente como o banco devolve com dateStrings
 * ('AAAA-MM-DD HH:MM:SS', fuso -03:00). A tela formata (d/m/Y H:i); a API
 * não converte para Date, que reinterpretaria o horário no fuso do processo.
 */
export const DataHoraBanco = z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
export type DataHoraBanco = z.infer<typeof DataHoraBanco>;

/** INT UNSIGNED das chaves primárias. */
export const IdRegistro = z.number().int().positive().max(4294967295);

/** Parâmetro de caminho :id (documento ou layout). */
export const ParamId = z.object({
  id: z.coerce.number().int().positive().max(4294967295),
});
export type ParamId = z.infer<typeof ParamId>;

/** intra_documents.status. */
export const StatusDocumento = z.enum(['draft', 'published']);
export type StatusDocumento = z.infer<typeof StatusDocumento>;

/** Maior texto que cabe numa coluna MEDIUMTEXT (bytes em UTF-8). */
export const BYTES_MAX_MEDIUMTEXT = 16_777_215;

/**
 * Barreira de abuso dos contratos para os textos que vão a uma MEDIUMTEXT:
 * o DOBRO do limite da coluna, em unidades UTF-16. O limite de verdade
 * (16 MB em bytes UTF-8, como o MariaDB conta) é conferido no servidor,
 * com a mensagem própria (D10). Com o teto do Zod igual ao da coluna, um
 * texto só ASCII — a imagem colada em base64, o caso comum de documento
 * grande — era recusado antes, com o genérico "Dados inválidos na
 * requisição." (achados fid-08 e fid-09).
 */
export const CARACTERES_MAX_CONTRATO_MEDIUMTEXT = 2 * (BYTES_MAX_MEDIUMTEXT + 1);

/**
 * Barreira de abuso dos textos curtos (título, nota, nome): bem acima das
 * colunas; o limite de cada coluna é decidido no servidor, com mensagem.
 */
export const CARACTERES_MAX_CONTRATO_CURTO = 1_000_000;

/**
 * (int) do PHP 8 sobre um texto de formulário: espaços iniciais, sinal,
 * dígitos, fração e expoente opcionais ("12abc" → 12, "1e2" → 100,
 * "abc" → 0, "" → 0). Serve aos campos numéricos do formulário multipart de
 * layouts, que o PHP lê com (int) e depois limita com max/min.
 */
export function inteiroPhp(valor: string | undefined): number {
  if (valor === undefined) return 0;
  const m = /^[ \t\n\r\v\f]*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(valor);
  if (!m?.[1]) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

/** !empty() do PHP para um campo de formulário: ausente, '' e '0' são "desmarcado". */
export function marcadoPhp(valor: string | undefined): boolean {
  return valor !== undefined && valor !== '' && valor !== '0';
}
