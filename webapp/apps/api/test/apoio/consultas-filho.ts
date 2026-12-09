/**
 * Processo filho do teste de consultas leves (test/integracao/consultas-leves.test.ts):
 * roda UMA consulta da lista, do histórico ou dos layouts do editor com um
 * heap pequeno e diz quantas linhas vieram. Com as colunas de texto grande
 * no SELECT (o `d.*`/`v.*`/`l.*` do PHP), o processo morre com "Reached heap
 * limit" antes de responder; com as colunas leves, responde "ok <n>".
 *
 * Uso: consultas-filho.ts <lista|historico|layouts|layouts-admin|controle-lista|controle-historico|controle-layouts> <arg>
 */
import { eq, like } from 'drizzle-orm';
import { criarBanco, intraDocumentVersions, intraDocuments, intraLayouts } from '@unificar/db';
import { listaDeDocumentos, versoesDoHistorico } from '../../src/modulos/intranet/consultas';
import { layoutsAtivosDoEditor, listaDeLayouts } from '../../src/nucleo/documentos/layouts';

const [qual = '', arg = ''] = process.argv.slice(2);
const banco = criarBanco({
  ...(process.env.DB_HOST
    ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
    : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
  user: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'unificar_webapp_test',
  connectionLimit: 1,
});

async function contar(): Promise<number> {
  const { db } = banco;
  switch (qual) {
    case 'lista':
      return (await listaDeDocumentos(db, arg, undefined)).length;
    case 'historico':
      return (await versoesDoHistorico(db, Number(arg))).length;
    case 'layouts':
      return (await layoutsAtivosDoEditor(db, 'page')).filter((l) => l.name.startsWith(arg)).length;
    case 'layouts-admin':
      return (await listaDeLayouts(db)).filter((l) => l.name.startsWith(arg)).length;
    // Controles: a mesma leitura com todas as colunas (o SELECT d.* / v.* / l.* do PHP).
    case 'controle-lista':
      return (
        await db
          .select()
          .from(intraDocuments)
          .where(like(intraDocuments.title, `${arg}%`))
      ).length;
    case 'controle-historico':
      return (
        await db
          .select()
          .from(intraDocumentVersions)
          .where(eq(intraDocumentVersions.documentId, Number(arg)))
      ).length;
    case 'controle-layouts':
      return (
        await db
          .select()
          .from(intraLayouts)
          .where(like(intraLayouts.name, `${arg}%`))
      ).length;
    default:
      throw new Error(`consulta desconhecida: ${qual}`);
  }
}

try {
  const n = await contar();
  process.stdout.write(`ok ${n}\n`);
} finally {
  await banco.encerrar();
}
