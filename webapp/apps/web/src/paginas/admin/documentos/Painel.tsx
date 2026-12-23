/**
 * Painel de configuração do módulo Documentos na Administração —
 * core/controllers/admin.php (a=module), M/admin_panel.php e
 * M/module.php ('admin'), D102: a moldura comum dos painéis
 * (../paineis.tsx; docs/porte-administracao.md AD55) com as abas Setores
 * (sectors.view) e Categorias (categories.view) e a aba escondida "Usuários
 * do setor", que só aparece na barra quando aberta. Módulo desativado →
 * 404; sem aba nenhuma → 403; aba sem permissão → 403. Sem o seletor de
 * setor (D16).
 */
import { Documentos } from '@unificar/shared';
import { PaginaDeErro } from '../../../componentes/Estados';
import { MolduraDoPainel, PrimeiraAbaDoPainel, useContextoPainel, type ContextoPainel } from '../paineis';

const M = Documentos.MENSAGENS_DOCUMENTOS;

export type { ContextoPainel };

export function PainelDocumentos() {
  return <MolduraDoPainel slug="documentos" classe="doc-modulo" />;
}

export function usePainel(): ContextoPainel<'documentos'> {
  return useContextoPainel<'documentos'>();
}

/** Sem aba no endereço: a primeira acessível (admin.php: array_key_first). */
export function PrimeiraAba() {
  return <PrimeiraAbaDoPainel slug="documentos" />;
}

/** Aba sem a permissão dela (o 403 do admin.php). */
export function SemPermissaoNaAba() {
  return <PaginaDeErro status={403} mensagem={M.semPermissaoConfiguracao} />;
}
