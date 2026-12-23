/**
 * O plano no papel timbrado — pages/plans.php:131-234 (PL64 a PL68) em tela
 * cheia, fora do shell: a barra do PHP (título, "Salvar em PDF / Imprimir",
 * "Com capa"/"Sem capa", "Voltar") e o papel num <iframe> servido pela API
 * com a CSP própria (XPL21). Novo: "Baixar PDF", o PDF do servidor, como nos
 * Documentos. ?imprimir=1 (o &pdf=1 do PHP) imprime ao abrir; ?capa=1 põe a
 * capa; ?layout escolhe o layout.
 *
 * Uma recusa da API dentro do quadro (nenhum layout cadastrado, plano que
 * não existe) chega como JSON: a tela lê a mensagem e a mostra no lugar do
 * papel.
 */
import { useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ErroApi, Planejamento } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { ComSessao, TelaSimples } from '../../componentes/ComSessao';
import { Carregando, FalhaAoCarregar, PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import { Espaco, PaginaDoPapel } from '../../componentes/PaginaDoPapel';
import { podeNo } from '../../permissoes';
import { M } from './comum';

const ROTULO_IMPRIMIR = 'Salvar em PDF / Imprimir';

export function PapelPlano() {
  const id = Number(useParams().id);
  const [params] = useSearchParams();
  return (
    <ComSessao>
      {(me) => {
        const pode = podeNo(me, 'planejamento');
        if (!pode('plans.view') || !pode('plans.export'))
          return (
            <TelaSimples>
              <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />
            </TelaSimples>
          );
        return (
          <Conteudo
            id={id}
            capa={(params.get('capa') ?? '') !== ''}
            imprimir={(params.get('imprimir') ?? '') !== ''}
            layout={params.get('layout') ?? ''}
          />
        );
      }}
    </ComSessao>
  );
}

function Conteudo({
  id,
  capa,
  imprimir,
  layout,
}: {
  id: number;
  capa: boolean;
  imprimir: boolean;
  layout: string;
}) {
  const [baixando, setBaixando] = useState(false);
  const [erroPdf, setErroPdf] = useState<string | null>(null);
  const [recusa, setRecusa] = useState<string | null>(null);
  const valido = Number.isInteger(id) && id > 0;
  const consulta = useQuery({
    queryKey: ['planejamento', 'plano', String(id)],
    queryFn: () => api.get(`/planejamento/planos/${id}`, Planejamento.DetalhePlanoResposta),
    enabled: valido,
    retry: false,
  });
  const quadro = useRef<HTMLIFrameElement | null>(null);
  if (!valido || (consulta.error instanceof ErroDaApi && consulta.error.status === 404))
    return (
      <TelaSimples>
        <PaginaDeErro status={404} mensagem={M.planoNaoEncontrado} />
      </TelaSimples>
    );
  if (consulta.isError)
    return (
      <TelaSimples>
        <FalhaAoCarregar erro={consulta.error} />
      </TelaSimples>
    );
  if (consulta.isPending)
    return (
      <TelaSimples>
        <Carregando />
      </TelaSimples>
    );
  const titulo = consulta.data.plano.titulo;
  if (document.title !== titulo) document.title = titulo;

  const qs = new URLSearchParams();
  if (capa) qs.set('capa', '1');
  if (layout) qs.set('layout', layout);
  const src = `${PREFIXO_API}/planejamento/planos/${id}/papel${qs.size ? `?${qs.toString()}` : ''}`;
  const comOutraCapa = new URLSearchParams(qs);
  if (capa) comOutraCapa.delete('capa');
  else comOutraCapa.set('capa', '1');

  async function baixarPdf() {
    setErroPdf(null);
    setBaixando(true);
    try {
      await api.baixar(
        `/planejamento/planos/${id}/pdf${qs.size ? `?${qs.toString()}` : ''}`,
        `plano-${id}.pdf`,
        'application/pdf',
      );
    } catch (e) {
      setErroPdf(e instanceof ErroDaApi ? e.message : 'Não foi possível gerar o PDF agora.');
    } finally {
      setBaixando(false);
    }
  }

  // A recusa da API dentro do quadro vem em JSON (o papel em si é HTML).
  function conferirQuadro() {
    const doc = quadro.current?.contentDocument;
    if (!doc || !doc.contentType.includes('json')) return;
    try {
      const e = ErroApi.safeParse(JSON.parse(doc.body.innerText));
      setRecusa(e.success ? e.data.mensagem : 'Não foi possível abrir o papel.');
    } catch {
      setRecusa('Não foi possível abrir o papel.');
    }
  }

  if (recusa)
    return (
      <TelaSimples>
        <div className="alert alert-danger" role="alert">
          {recusa}
        </div>
        <Link className="btn btn-outline-secondary" to={`/planejamento/planos/${id}`}>
          Voltar
        </Link>
      </TelaSimples>
    );

  return (
    <PaginaDoPapel
      src={src}
      titulo={`Plano: ${titulo}`}
      autoImprimir={imprimir}
      rotuloImprimir={ROTULO_IMPRIMIR}
      aoCarregar={(el) => {
        quadro.current = el;
        conferirQuadro();
      }}
      barra={(imprimirAgora) => (
        <>
          <strong>{titulo}</strong>
          <Espaco />
          {erroPdf && (
            <span className="intra-erro" role="alert">
              {erroPdf}
            </span>
          )}
          <button type="button" onClick={imprimirAgora}>
            {ROTULO_IMPRIMIR}
          </button>
          <button type="button" onClick={() => void baixarPdf()} disabled={baixando}>
            {baixando ? 'Gerando PDF…' : 'Baixar PDF'}
          </button>
          <Link
            to={`/planejamento/planos/${id}/papel${comOutraCapa.size ? `?${comOutraCapa.toString()}` : ''}`}
          >
            {capa ? 'Sem capa' : 'Com capa'}
          </Link>
          <Link to={`/planejamento/planos/${id}`}>Voltar</Link>
        </>
      )}
    />
  );
}
