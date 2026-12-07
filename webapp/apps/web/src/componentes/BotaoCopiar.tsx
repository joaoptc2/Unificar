/**
 * Botão de copiar o link público (documents.php:118-123 e editor.php:226-231):
 * copia o texto e o ícone vira um ✓. Sem a API de área de transferência
 * (http fora do localhost), cai na seleção + execCommand.
 */
import { useState } from 'react';

async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    const campo = document.createElement('textarea');
    campo.value = texto;
    campo.setAttribute('readonly', '');
    campo.className = 'position-fixed top-0 start-0 opacity-0';
    document.body.appendChild(campo);
    campo.select();
    const ok = document.execCommand('copy');
    campo.remove();
    return ok;
  }
}

export function BotaoCopiar({
  texto,
  className,
  icone,
  rotulo,
}: {
  texto: string;
  className: string;
  icone: string;
  rotulo: string;
}) {
  const [copiado, setCopiado] = useState(false);
  return (
    <button
      type="button"
      className={className}
      title={rotulo}
      aria-label={copiado ? `${rotulo}: copiado` : rotulo}
      onClick={() => {
        void copiar(texto).then(setCopiado);
      }}
    >
      <i className={`bi ${copiado ? 'bi-check' : icone}`} aria-hidden="true" />
    </button>
  );
}
