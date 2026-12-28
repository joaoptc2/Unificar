/**
 * Os endereços antigos do portal depois da virada (etapa 11;
 * webapp/docs/virada.md V26; migracao-total.md §8.7). A rota pública do
 * tradutor (`/index.php?...` → /app/api/publico/endereco-antigo) manda para:
 *
 *  - a tela equivalente (nada aqui);
 *  - a tela mais próxima com `?aviso=endereco-antigo` quando não há
 *    equivalente exato: o aviso abaixo (AvisoDeEnderecoAntigo), na raiz das
 *    rotas, que vale dentro e fora do shell;
 *  - "Este endereço mudou" quando o endereço não tem tela no app;
 *  - "O portal foi atualizado" quando o endereço antigo chegou num POST (um
 *    formulário aberto antes da virada): nada do que ele enviou foi lido.
 *
 * As duas páginas ficam fora do shell e sem sessão (quem chega por um link
 * antigo pode não ter entrado ainda); o "Início" leva à entrada se faltar a
 * sessão.
 */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { TelaAvulsa } from '../../componentes/TelaAvulsa';

/** O parâmetro que a rota pública acrescenta ao destino sem equivalente exato. */
export const PARAMETRO_DO_AVISO = 'aviso';
export const VALOR_DO_AVISO = 'endereco-antigo';

export const TEXTOS_DOS_ENDERECOS_ANTIGOS = {
  mudouTitulo: 'Este endereço mudou',
  mudouTexto:
    'O portal foi atualizado e o endereço que você abriu (um favorito, um link de e-mail ou de aviso) não tem uma tela equivalente. Comece pelo Início e procure a tela pelo menu.',
  atualizadoTitulo: 'O portal foi atualizado',
  atualizadoTexto:
    'O formulário que você enviou foi aberto antes da atualização do portal e não foi gravado. Abra a tela de novo pelo Início e refaça o envio.',
  aviso:
    'O endereço antigo que você abriu não tem uma tela equivalente no portal atualizado: esta é a tela mais próxima.',
  inicio: 'Ir para o Início',
} as const;

const T = TEXTOS_DOS_ENDERECOS_ANTIGOS;

function PaginaDoEnderecoAntigo({
  tela,
  titulo,
  texto,
  icone,
}: {
  tela: string;
  titulo: string;
  texto: string;
  icone: string;
}) {
  return (
    <TelaAvulsa titulo={titulo}>
      <div className="text-center" data-tela={tela}>
        <div className="display-4 text-secondary">
          <i className={`bi ${icone}`} aria-hidden="true" />
        </div>
        <h1 className="h4 mt-3">{titulo}</h1>
        <p className="text-muted">{texto}</p>
        <Link className="btn btn-primary" to="/">
          <i className="bi bi-house me-1" aria-hidden="true" /> {T.inicio}
        </Link>
      </div>
    </TelaAvulsa>
  );
}

/** /endereco-mudou: o endereço antigo sem tela no app. */
export function EnderecoMudou() {
  return (
    <PaginaDoEnderecoAntigo
      tela="endereco-mudou"
      titulo={T.mudouTitulo}
      texto={T.mudouTexto}
      icone="bi-signpost-split"
    />
  );
}

/** /portal-atualizado: o POST de um formulário antigo, que nunca é lido nem reenviado. */
export function PortalAtualizado() {
  return (
    <PaginaDoEnderecoAntigo
      tela="portal-atualizado"
      titulo={T.atualizadoTitulo}
      texto={T.atualizadoTexto}
      icone="bi-arrow-repeat"
    />
  );
}

/**
 * O aviso do destino sem equivalente exato: lê `?aviso=endereco-antigo`, tira
 * o parâmetro do endereço (recarregar não repete o aviso) e mostra a faixa no
 * topo até ser fechada.
 */
export function AvisoDeEnderecoAntigo() {
  const [busca, setBusca] = useSearchParams();
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    if (busca.get(PARAMETRO_DO_AVISO) !== VALOR_DO_AVISO) return;
    setAberto(true);
    const sem = new URLSearchParams(busca);
    sem.delete(PARAMETRO_DO_AVISO);
    setBusca(sem, { replace: true });
  }, [busca, setBusca]);
  if (!aberto) return null;
  return (
    <div
      className="alert alert-info alert-dismissible position-fixed top-0 start-50 translate-middle-x mt-2 shadow"
      style={{ zIndex: 1080, maxWidth: 'min(40rem, calc(100% - 2rem))' }}
      role="status"
      data-aviso-endereco-antigo=""
    >
      <i className="bi bi-info-circle me-2" aria-hidden="true" />
      {T.aviso}
      <button type="button" className="btn-close" aria-label="Fechar" onClick={() => setAberto(false)} />
    </div>
  );
}
