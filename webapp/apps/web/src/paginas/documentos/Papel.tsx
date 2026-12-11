/**
 * O papel de um documento escrito no sistema — documents_print
 * (M/controllers/documents.php:389-481, D83–D88) em tela cheia, fora do
 * shell: a barra do PHP (título, "vN", selos "versão do histórico" e "não
 * controlado", "Imprimir / Salvar em PDF" com documents.export, "Versão
 * atual" numa versão do histórico e "Voltar") e o papel num <iframe> com a
 * CSP própria (X12). Novo: "Baixar PDF", o PDF gerado no servidor (X11).
 *
 * ?imprimir=1 (o &pdf=1 do PHP) imprime sozinho, só com documents.export, e
 * só então o servidor grava document_printed (D86). As recusas viram o aviso
 * do PHP na tela de destino: documento não encontrado → lista; versão sem
 * conteúdo ou documento de arquivo → visualização.
 */
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { VoltarComAviso } from '../../avisos';
import { ComSessao, TelaSimples } from '../../componentes/ComSessao';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { Espaco, PaginaDoPapel } from '../../componentes/PaginaDoPapel';

const M = Documentos.MENSAGENS_DOCUMENTOS;
/** O botão de impressão da barra do papel dos Documentos (o aviso da impressão o cita, web-13). */
const ROTULO_IMPRIMIR = 'Imprimir / Salvar em PDF';

export function PapelDocumento() {
  const id = Number(useParams().id);
  const [params] = useSearchParams();
  // O número da versão vai como veio (sanitize_int no servidor, D83).
  const versao = params.get('versao') ?? '';
  const imprimir = params.get('imprimir') === '1';
  return <ComSessao>{() => <Conteudo id={id} versao={versao} imprimir={imprimir} />}</ComSessao>;
}

function Conteudo({ id, versao, imprimir }: { id: number; versao: string; imprimir: boolean }) {
  const [baixando, setBaixando] = useState(false);
  const [erroPdf, setErroPdf] = useState<string | null>(null);
  const valido = Number.isInteger(id) && id > 0;
  const qs = versao !== '' ? `?versao=${encodeURIComponent(versao)}` : '';
  const consulta = useQuery({
    queryKey: ['documentos-papel', id, versao],
    queryFn: () => api.get(`/documentos/documentos/${id}/papel${qs}`, Documentos.DadosPapelDocumento),
    enabled: valido,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const titulo = consulta.data?.titulo;
  useEffect(() => {
    // O <title> do papel no PHP é o título do documento.
    if (titulo !== undefined) document.title = titulo;
  }, [titulo]);

  const erro = consulta.error;
  if (!valido || (erro instanceof ErroDaApi && erro.codigo === 'nao_encontrado')) {
    return (
      <VoltarComAviso
        documentos
        tipo="erro"
        texto={M.documentoNaoEncontrado}
        para="/documentos/controlados"
      />
    );
  }
  if (erro instanceof ErroDaApi && erro.codigo === 'versao_sem_conteudo') {
    return <VoltarComAviso documentos tipo="erro" texto={erro.message} para={`/documentos/${id}`} />;
  }
  if (erro instanceof ErroDaApi && erro.codigo === 'arquivo_enviado') {
    return <VoltarComAviso documentos tipo="info" texto={erro.message} para={`/documentos/${id}`} />;
  }
  if (consulta.isError) {
    return (
      <TelaSimples>
        <FalhaAoCarregar erro={erro} />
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
  const autoImprimir = imprimir && d.podeImprimir;
  const pagina = new URLSearchParams();
  if (versao !== '') pagina.set('versao', versao);
  if (autoImprimir) pagina.set('imprimir', '1');
  const qsPagina = pagina.toString();
  const src = `${PREFIXO_API}/documentos/documentos/${d.id}/papel/pagina${qsPagina ? `?${qsPagina}` : ''}`;

  async function baixarPdf() {
    setErroPdf(null);
    setBaixando(true);
    try {
      await api.baixar(
        `/documentos/documentos/${d.id}/pdf${d.historico ? `?versao=${d.versao}` : ''}`,
        `documento-${d.id}.pdf`,
        'application/pdf',
      );
    } catch (e) {
      setErroPdf(e instanceof ErroDaApi ? e.message : 'Não foi possível gerar o PDF agora.');
    } finally {
      setBaixando(false);
    }
  }

  return (
    <PaginaDoPapel
      src={src}
      titulo={`Documento: ${d.titulo}`}
      autoImprimir={autoImprimir}
      rotuloImprimir={d.podeImprimir ? ROTULO_IMPRIMIR : null}
      barra={(imprimirAgora) => (
        <>
          <strong>{d.titulo}</strong> <span className="intra-versao">v{d.versao}</span>
          {d.historico && <span className="intra-selo-historico">versão do histórico</span>}
          {d.naoControlado && <span className="doc-selo-nao-controlado">não controlado</span>}
          <Espaco />
          {erroPdf && (
            <span className="intra-erro" role="alert">
              {erroPdf}
            </span>
          )}
          {d.podeImprimir && (
            <>
              <button type="button" onClick={imprimirAgora}>
                {ROTULO_IMPRIMIR}
              </button>
              <button type="button" onClick={() => void baixarPdf()} disabled={baixando}>
                {baixando ? 'Gerando PDF…' : 'Baixar PDF'}
              </button>
            </>
          )}
          {d.historico && <Link to={`/documentos/${d.id}/papel`}>Versão atual</Link>}
          <Link to={`/documentos/${d.id}`}>Voltar</Link>
        </>
      )}
    />
  );
}
