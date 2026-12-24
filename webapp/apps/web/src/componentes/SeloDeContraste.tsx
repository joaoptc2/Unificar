/**
 * Selo de legibilidade ao lado dos seletores de cor — o PortalContraste do
 * PHP (assets/core/contrast.js; docs/porte-aparencia.md AP9). A conta é a do
 * módulo único dos Tokens (`relatorioDoSelo`), a MESMA que o servidor usa:
 * a cópia em JavaScript que o PHP mantinha (e conferia com
 * scripts/test_contraste.php) deixou de existir — a paridade agora é o teste
 * do módulo único.
 *
 * Campo vazio apaga o selo; o texto é "<razão> · <resumo>" e o `title` traz a
 * frase do nível. Atualiza a cada tecla (o estado do formulário).
 */
import { Aparencia } from '@unificar/shared';

const M = Aparencia.MENSAGENS_APARENCIA;
const CLASSES = { ok: 'text-bg-success', aviso: 'text-bg-warning', erro: 'text-bg-danger' } as const;
const ICONES = { ok: 'bi-check-lg', aviso: 'bi-exclamation-triangle', erro: 'bi-x-lg' } as const;
const TITULOS = { ok: M.seloOk, aviso: M.seloAviso, erro: M.seloErro } as const;

export function SeloDeContraste({ frente, fundo }: { frente: string; fundo: string }) {
  if (frente === '' || fundo === '') return null;
  const r = Aparencia.relatorioDoSelo(frente, fundo);
  return (
    <span
      className={`badge ${CLASSES[r.nivel]} portal-contraste`}
      title={TITULOS[r.nivel]}
      data-teste="selo-contraste"
    >
      <i className={`bi ${ICONES[r.nivel]} me-1`} aria-hidden="true" />
      {r.texto} · {r.resumo}
    </span>
  );
}
