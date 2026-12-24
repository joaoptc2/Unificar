/**
 * Painéis de configuração dos módulos (docs/porte-administracao.md
 * AD54–AD56): AdminPanel::modulesFor e tabsFor. As abas declaradas moram no
 * TypeScript (Administracao.PAINEIS_DOS_MODULOS, conferidas contra os
 * module.php); módulo desativado não tem painel; cada aba vale para quem tem
 * ao menos uma das chaves dela no módulo (o admin global, todas).
 */
import type { Db } from '@unificar/db';
import { Administracao } from '@unificar/shared';
import { metadadosDosModulos } from '../nucleo/modulos';
import type { Permissoes } from '../nucleo/permissoes';

const A = Administracao;

export async function paineisDaPessoa(
  db: Db,
  permissoes: Permissoes,
  usuario: { id: number; admin: boolean },
): Promise<Administracao.PainelDaPessoa[]> {
  const saida: Administracao.PainelDaPessoa[] = [];
  for (const m of await metadadosDosModulos(db)) {
    const decl = A.PAINEIS_DOS_MODULOS[m.slug];
    if (!decl || !m.ativo) continue;
    const efetivas = await permissoes.efetivas(usuario.id, m.slug);
    const abas = A.abasAlcancaveis(decl.abas, usuario.admin, (k) => efetivas.has(k));
    if (abas.length === 0) continue;
    saida.push({
      slug: m.slug,
      rotulo: decl.rotulo,
      icone: decl.icone,
      abas: abas.map((a) => ({
        chave: a.chave,
        rotulo: a.rotulo,
        icone: a.icone,
        escondida: a.escondida ?? false,
      })),
    });
  }
  return saida;
}
