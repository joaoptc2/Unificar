/**
 * Pré-visualização de um layout de documento no papel, em tela cheia:
 *
 * - pela Intranet (render.php, page=preview — R58): exige
 *   intranet:layouts.view; amostra da Intranet; "Voltar" vai para
 *   page=layouts, que leva à Administração;
 * - pela Administração (admin_layouts.php, layout_preview — R97): exige
 *   layouts.view em qualquer módulo; amostra própria; "Voltar" vai à lista.
 *
 * Barra: "Pré-visualização do layout: <nome>" + "Testar impressão/PDF" +
 * "Voltar". O nome vem de /layouts/:id/resumo; o papel, da rota de cada um.
 */
import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ResumoLayout } from '@unificar/shared';
import { api, PREFIXO_API } from '../api';
import { ComSessao, TelaSimples } from '../componentes/ComSessao';
import { Carregando, FalhaAoCarregar, PaginaDeErro, SEM_PERMISSAO } from '../componentes/Estados';
import { Espaco, PaginaDoPapel } from '../componentes/PaginaDoPapel';
import { podeLayouts, podeNo } from '../permissoes';

export function PreviaLayout({ origem }: { origem: 'intranet' | 'admin' }) {
  const id = Number(useParams().id);
  return (
    <ComSessao>
      {(me) => {
        const pode = origem === 'intranet' ? podeNo(me, 'intranet')('layouts.view') : podeLayouts(me, 'view');
        if (!pode) {
          return (
            <TelaSimples>
              <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />
            </TelaSimples>
          );
        }
        return <Conteudo id={id} origem={origem} />;
      }}
    </ComSessao>
  );
}

function Conteudo({ id, origem }: { id: number; origem: 'intranet' | 'admin' }) {
  const resumo = useQuery({
    queryKey: ['layouts', 'resumo', id],
    queryFn: () => api.get(`/layouts/${id}/resumo`, ResumoLayout),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const nome = resumo.data?.nome;
  useEffect(() => {
    if (nome !== undefined) document.title = `Pré-visualização — ${nome}`;
  }, [nome]);

  if (resumo.isError) {
    return (
      <TelaSimples>
        <FalhaAoCarregar erro={resumo.error} />
      </TelaSimples>
    );
  }
  if (resumo.isPending) {
    return (
      <TelaSimples>
        <Carregando />
      </TelaSimples>
    );
  }
  const src =
    origem === 'intranet'
      ? `${PREFIXO_API}/intranet/layouts/${id}/previa`
      : `${PREFIXO_API}/layouts/${id}/previa`;
  return (
    <PaginaDoPapel
      src={src}
      titulo={`Pré-visualização do layout ${resumo.data.nome}`}
      rotuloImprimir="Testar impressão/PDF"
      barra={(imprimir) => (
        <>
          <strong>Pré-visualização do layout: {resumo.data.nome}</strong>
          <Espaco />
          <button type="button" onClick={imprimir}>
            Testar impressão/PDF
          </button>
          <Link to={origem === 'intranet' ? '/intranet/layouts' : '/admin/layouts'}>Voltar</Link>
        </>
      )}
    />
  );
}
