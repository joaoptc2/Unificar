/**
 * Impressão do diagrama em paisagem — pages/diagrams.php:804-857 (PL133;
 * XPL13): tela cheia, fora do shell, sem script inline. A barra (A4, A3,
 * "Imprimir / PDF", "Fechar") some na impressão; o tamanho do papel vem das
 * páginas nomeadas do CSS (pdg-a4 / pdg-a3), porque a CSP não deixa a tela
 * escrever um @page. ?tamanho=a3, ?v=N (versão) e ?auto=0 (não imprime ao
 * abrir) como o size, o v e o auto do PHP.
 */
import { useEffect, useRef } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api } from '../../api';
import { ComSessao, TelaSimples } from '../../componentes/ComSessao';
import { Carregando, PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import { classeDoCorpo } from '../../marca';
import { podeNo } from '../../permissoes';
import { dataHoraBr } from './comum';
import { DesenhoDoDiagrama } from './desenho';
import { RecusaDoDiagrama, useDiagrama } from './VerDiagrama';

export function ImprimirDiagrama() {
  return (
    <ComSessao>
      {(me) =>
        podeNo(me, 'planejamento')('diagrams.export') && podeNo(me, 'planejamento')('diagrams.view') ? (
          <Conteudo />
        ) : (
          <TelaSimples>
            <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />
          </TelaSimples>
        )
      }
    </ComSessao>
  );
}

function Conteudo() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const v = Number(params.get('v') ?? 0) || 0;
  const tamanho = (params.get('tamanho') ?? 'a4') === 'a3' ? 'A3' : 'A4';
  const auto = (params.get('auto') ?? '1') !== '0';
  const atual = useDiagrama(id, true);
  const versao = useQuery({
    queryKey: ['planejamento', 'diagrama-versao', id, v],
    queryFn: () => api.get(`/planejamento/diagramas/${id}/versoes/${v}`, Planejamento.VersaoDiagramaResposta),
    enabled: v > 0,
    retry: false,
  });
  const impresso = useRef(false);
  // ?v inexistente → a atual, como o PHP (pdg_version devolve nada e cai no data do diagrama).
  const usaVersao = v > 0 && versao.isSuccess;
  const pronto = atual.isSuccess && (v === 0 || versao.isSuccess || versao.isError);
  const titulo = atual.data ? `${atual.data.diagrama.titulo}${usaVersao ? ` (v${v})` : ''}` : '';

  useEffect(() => {
    classeDoCorpo('pdg-print-corpo');
  }, []);
  useEffect(() => {
    if (titulo) document.title = titulo;
  }, [titulo]);
  useEffect(() => {
    if (!pronto || !auto || impresso.current) return;
    impresso.current = true;
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, [pronto, auto]);

  if (atual.isError)
    return (
      <TelaSimples>
        <RecusaDoDiagrama erro={atual.error} />
      </TelaSimples>
    );
  if (!pronto || !atual.data)
    return (
      <TelaSimples>
        <Carregando />
      </TelaSimples>
    );
  const d = atual.data.diagrama;
  const dados = usaVersao && versao.data ? versao.data.dados : atual.data.dados;
  const quando = usaVersao && versao.data ? versao.data.versao.criadoEm : d.atualizadoEm;
  const endereco = (t: 'a4' | 'a3') =>
    `/planejamento/diagramas/${d.id}/imprimir?${v ? `v=${v}&` : ''}tamanho=${t}&auto=0`;

  return (
    <>
      <div className="pdg-print-bar" role="toolbar" aria-label="Impressão">
        <span>{titulo}</span>
        <span style={{ flex: 1 }} />
        <Link
          to={endereco('a4')}
          className={tamanho === 'A4' ? 'active' : ''}
          aria-current={tamanho === 'A4'}
        >
          A4
        </Link>
        <Link
          to={endereco('a3')}
          className={tamanho === 'A3' ? 'active' : ''}
          aria-current={tamanho === 'A3'}
        >
          A3
        </Link>
        <button type="button" onClick={() => window.print()}>
          Imprimir / PDF
        </button>
        <button type="button" onClick={() => window.close()}>
          Fechar
        </button>
      </div>
      <main className={`pdg-print-pg pdg-${tamanho.toLowerCase()}`}>
        <h1>{titulo}</h1>
        <div className="meta">
          {Planejamento.ROTULOS_TIPO_DIAGRAMA[d.tipo]} · {d.autor ?? ''} · atualizado em {dataHoraBr(quando)}{' '}
          · {tamanho} paisagem
        </div>
        <div className="fig">
          <DesenhoDoDiagrama
            dados={dados}
            opcoes={{ fit: true, width: '100%', height: '100%', links: false, id: 'pdp' }}
            rotulo={`Diagrama: ${titulo}`}
          />
        </div>
      </main>
    </>
  );
}
