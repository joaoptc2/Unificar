/**
 * A volta depois do login para as páginas que o SERVIDOR monta (fid2-01):
 * as etiquetas, o CSV e a impressão das OS. Aberto sem sessão (um favorito,
 * o QR antigo traduzido), o servidor manda para a entrada com a volta numa
 * destas rotas do app; daqui o navegador segue para o endereço da API com a
 * mesma query, como o intended_url do PHP leva de volta à página pedida.
 *
 * O caminho do servidor é fixo por rota: só a query passa adiante.
 */
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { PREFIXO_API } from '../../api';
import { useTituloDaTela } from '../../titulo';

const DESTINOS = {
  etiquetas: { caminho: '/manutencao/equipamentos/etiquetas', titulo: 'Etiquetas de equipamento' },
  csv: { caminho: '/manutencao/os/csv', titulo: 'Exportar ordens de serviço (CSV)' },
  impressao: { caminho: '/manutencao/os/impressao', titulo: 'Imprimir ordens de serviço' },
} as const;

export function PaginaDoServidor({ destino }: { destino: keyof typeof DESTINOS }) {
  const { search } = useLocation();
  const d = DESTINOS[destino];
  const url = `${PREFIXO_API}${d.caminho}${search}`;
  useTituloDaTela(d.titulo);
  useEffect(() => {
    window.location.replace(url);
  }, [url]);
  return (
    <div className="py-4">
      <h1 className="h5">{d.titulo}</h1>
      <p className="text-muted">
        {destino === 'csv' ? 'O download vai começar.' : 'Abrindo a página…'} Se nada acontecer,{' '}
        <a href={url}>clique aqui</a>.
      </p>
      <Link to={destino === 'etiquetas' ? '/manutencao/equipamentos' : '/manutencao/os'}>
        <i className="bi bi-arrow-left me-1" aria-hidden="true" />
        Voltar
      </Link>
    </div>
  );
}
