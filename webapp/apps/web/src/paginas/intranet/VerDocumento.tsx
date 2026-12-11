/**
 * Visualização e impressão — modules/intranet/pages/render.php, page=view e
 * page=print (R48-R54): o papel timbrado em tela cheia, com a barra do PHP
 * — título, versão, selo "versão do histórico", "Salvar em PDF / Imprimir"
 * (documents.export), "Editar" (documents.edit e versão atual) e "Voltar".
 * Novo: "Baixar PDF", o PDF gerado no servidor (§5).
 *
 * Quem decide é o servidor (view exige documents.view, print exige
 * documents.export, versão antiga exige history.view); a tela mostra a
 * recusa com o texto dele.
 */
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { VisualizacaoDocumento, inteiroPhp, type ModoPagina } from '@unificar/shared';
import { api, PREFIXO_API } from '../../api';
import { ComSessao, TelaSimples } from '../../componentes/ComSessao';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { Espaco, PaginaDoPapel } from '../../componentes/PaginaDoPapel';
import { mensagemDoErro, useBaixarPdf } from './pdf';

/** O botão de impressão da barra do papel da Intranet (o aviso da impressão o cita, web-13). */
const ROTULO_IMPRIMIR = 'Salvar em PDF / Imprimir';

export function VerDocumento({ modo }: { modo: ModoPagina }) {
  const id = Number(useParams().id);
  const [params] = useSearchParams();
  // (int) $_GET['v'] do PHP: os links antigos redirecionados (§3.6) trazem o v como veio (fid-06)
  const v = inteiroPhp(params.get('v') ?? undefined);
  return <ComSessao>{() => <Conteudo id={id} modo={modo} v={v} />}</ComSessao>;
}

function Conteudo({ id, modo, v }: { id: number; modo: ModoPagina; v: number }) {
  const pdf = useBaixarPdf();
  const [erroPdf, setErroPdf] = useState<string | null>(null);
  const consulta = useQuery({
    queryKey: ['intranet', 'visualizacao', id, modo, v],
    queryFn: () =>
      api.get(`/intranet/documentos/${id}/visualizacao?modo=${modo}&v=${v}`, VisualizacaoDocumento),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const titulo = consulta.data?.titulo;
  useEffect(() => {
    // O <title> do papel no PHP é o título do documento.
    if (titulo !== undefined) document.title = titulo;
  }, [titulo]);

  if (consulta.isError) {
    return (
      <TelaSimples>
        <FalhaAoCarregar erro={consulta.error} />
      </TelaSimples>
    );
  }
  if (consulta.isPending) {
    return (
      <TelaSimples>
        <Carregando />
      </TelaSimples>
    );
  }
  const d = consulta.data;
  const src = `${PREFIXO_API}/intranet/documentos/${d.id}/pagina?modo=${modo}&v=${v}`;

  async function baixar() {
    setErroPdf(null);
    try {
      await pdf.baixar(d.id, d.versaoDoHistorico ? d.versao : undefined);
    } catch (e) {
      setErroPdf(mensagemDoErro(e));
    }
  }

  return (
    <PaginaDoPapel
      src={src}
      titulo={`Documento: ${d.titulo}`}
      autoImprimir={modo === 'imprimir'}
      rotuloImprimir={d.podeExportar ? ROTULO_IMPRIMIR : null}
      barra={(imprimir) => (
        <>
          <strong>{d.titulo}</strong> <span className="intra-versao">v{d.versao}</span>
          {d.versaoDoHistorico && <span className="intra-selo-historico">versão do histórico</span>}
          <Espaco />
          {erroPdf && (
            <span className="intra-erro" role="alert">
              {erroPdf}
            </span>
          )}
          {d.podeExportar && (
            <>
              <button type="button" onClick={imprimir}>
                {ROTULO_IMPRIMIR}
              </button>
              <button type="button" onClick={() => void baixar()} disabled={pdf.baixando !== null}>
                {pdf.baixando !== null ? 'Gerando PDF…' : 'Baixar PDF'}
              </button>
            </>
          )}
          {d.podeEditar && <Link to={`/intranet/editor/${d.id}`}>Editar</Link>}
          <Link to="/intranet/documentos">Voltar</Link>
        </>
      )}
    />
  );
}
