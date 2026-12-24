/**
 * Cópia pública — render.php, page=public (R55-R57): sem login e sem o
 * shell. Documento publicado e marcado como público → o papel com a barra
 * "<título>" + "Salvar em PDF / Imprimir"; &pdf=1 imprime sozinho. Senão, a
 * página simples "Documento não disponível" (404), igual para todo motivo.
 *
 * Nada aqui chama /auth/me: quem abre o link não tem (nem precisa de) conta.
 * O token vai na query, nunca no caminho (D14).
 */
import { useEffect, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CopiaPublicaResposta, MENSAGENS_INTRANET } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { useMarcaPublica } from '../../consultas';
import { Carregando } from '../../componentes/Estados';
import { Espaco, PaginaDoPapel } from '../../componentes/PaginaDoPapel';
import { aplicarMarca, classeDoCorpo } from '../../marca';

export function CopiaPublica() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const imprimir = (params.get('pdf') ?? '') !== '' && params.get('pdf') !== '0';
  const { data: publica } = useMarcaPublica();
  const consulta = useQuery({
    queryKey: ['publico', 'intranet', token],
    queryFn: () =>
      api.get(
        `/publico/intranet/documento?${new URLSearchParams({ token }).toString()}`,
        CopiaPublicaResposta,
      ),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const titulo =
    consulta.data?.titulo ?? (consulta.isError ? MENSAGENS_INTRANET.copiaIndisponivelTitulo : undefined);
  useEffect(() => {
    if (publica) aplicarMarca(publica, titulo, 'marca');
    if (titulo !== undefined && consulta.data) document.title = titulo;
  }, [publica, titulo, consulta.data]);

  const nome = publica?.marca.nome ?? '';
  if (consulta.isPending) {
    return (
      <CartaoSimples nome={nome}>
        <Carregando />
      </CartaoSimples>
    );
  }
  if (consulta.isError) {
    const erro = consulta.error;
    // Módulo desativado: a página de erro do index.php (renderError sem sessão);
    // qualquer outro 404: "Documento não disponível", igual para todo motivo (R55).
    const desativado = erro instanceof ErroDaApi && erro.message === MENSAGENS_INTRANET.moduloDesativado;
    const indisponivel = erro instanceof ErroDaApi && erro.status === 404 && !desativado;
    return (
      <CartaoSimples nome={nome}>
        <div className="text-center">
          <h1 className="h5">
            {indisponivel
              ? MENSAGENS_INTRANET.copiaIndisponivelTitulo
              : desativado
                ? 'Página não encontrada'
                : 'Erro'}
          </h1>
          <p className="text-muted mb-0">
            {indisponivel
              ? MENSAGENS_INTRANET.copiaIndisponivelTexto
              : erro instanceof ErroDaApi
                ? erro.message
                : 'Não foi possível abrir o documento.'}
          </p>
        </div>
      </CartaoSimples>
    );
  }

  const d = consulta.data;
  return (
    <PaginaDoPapel
      src={`${PREFIXO_API}/publico/intranet/documento/pagina?${new URLSearchParams({ token }).toString()}`}
      titulo={`Documento: ${d.titulo}`}
      autoImprimir={imprimir}
      rotuloImprimir="Salvar em PDF / Imprimir"
      barra={(imprimirAgora) => (
        <>
          <strong>{d.titulo}</strong>
          <Espaco />
          <button type="button" onClick={imprimirAgora}>
            Salvar em PDF / Imprimir
          </button>
        </>
      )}
    />
  );
}

/** Core\Layout::renderBare (core/views/bare.php): a marca e o cartão no meio, sobre o fundo da marca. */
function CartaoSimples({ nome, children }: { nome: string; children: ReactNode }) {
  useEffect(() => {
    classeDoCorpo('portal-bare');
  }, []);
  return (
    <main className="d-flex flex-column align-items-center justify-content-center min-vh-100">
      <div className="portal-bare-card card shadow-sm">
        <div className="card-body p-4 p-md-5">
          <div className="text-center mb-4">
            <div className="portal-bare-logo">
              <i className="bi bi-grid-3x3-gap-fill" aria-hidden="true" />
            </div>
            <div className="fw-semibold fs-5 mt-2">{nome}</div>
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}
