/**
 * Visualizar um diagrama (somente leitura) — pages/diagrams.php:676-736
 * (PL131, PL132, PL134): o desenho ajustado com os links dos nós (os
 * relativos traduzidos, XPL12), título, tipo, "vN", "Privado", autor e
 * datas, plano; Editar, Versões, SVG/PNG/JSON/Imprimir e Excluir conforme a
 * permissão. O SVG e o JSON são os downloads da API (com a auditoria); o PNG
 * é feito no navegador.
 */
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar, PaginaDeErro } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { dataHoraBr, M, mensagemDoErro, SemPermissao, usePlanejamento } from './comum';
import { baixarPng, DesenhoDoDiagrama } from './desenho';

export function useDiagrama(id: string | undefined, habilitado: boolean) {
  return useQuery({
    queryKey: ['planejamento', 'diagrama', id],
    queryFn: () => api.get(`/planejamento/diagramas/${id}`, Planejamento.DetalheDiagramaResposta),
    enabled: habilitado,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** A recusa de um diagrama (404 inexistente, 403 privado — PL108). */
export function RecusaDoDiagrama({ erro }: { erro: unknown }) {
  if (erro instanceof ErroDaApi && (erro.status === 404 || erro.status === 403))
    return <PaginaDeErro status={erro.status} mensagem={erro.message} />;
  return <FalhaAoCarregar erro={erro} />;
}

export function VerDiagrama() {
  const { id } = useParams();
  const { pode } = usePlanejamento();
  const consulta = useDiagrama(id, pode('diagrams.view'));
  const cliente = useQueryClient();
  const navegar = useNavigate();
  useTituloDaTela(consulta.data?.diagrama.titulo ?? 'Diagrama');
  if (!pode('diagrams.view')) return <SemPermissao />;
  if (consulta.isPending) return <Carregando />;
  if (consulta.isError) return <RecusaDoDiagrama erro={consulta.error} />;
  const { diagrama: d, dados, pode: pd, links } = consulta.data;
  const exportar = `${PREFIXO_API}/planejamento/diagramas/${d.id}/exportar`;

  async function excluir() {
    if (!window.confirm('Excluir este diagrama?')) return;
    try {
      const r = await api.excluir(`/planejamento/diagramas/${d.id}`, Planejamento.AvisoResposta);
      avisar(r.tipo, r.mensagem, '/planejamento/diagramas');
      // Só marca como velhas: buscar já pediria o diagrama excluído (404) antes de sair da tela.
      await cliente.invalidateQueries({ queryKey: ['planejamento'], refetchType: 'none' });
      await navegar('/planejamento/diagramas');
    } catch (e) {
      avisar('erro', mensagemDoErro(e));
    }
  }

  async function png() {
    if (!(await baixarPng(dados, d.titulo))) window.alert(M.pngFalhou);
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h1 className="h4 mb-1">
            <i className="bi bi-diagram-3 me-2" aria-hidden="true" />
            {d.titulo}{' '}
            <span className="badge text-bg-light border">{Planejamento.ROTULOS_TIPO_DIAGRAMA[d.tipo]}</span>{' '}
            <span className="badge text-bg-secondary">v{d.versao}</span>
            {!d.publico && (
              <>
                {' '}
                <span className="badge text-bg-warning">
                  <i className="bi bi-lock me-1" aria-hidden="true" />
                  Privado
                </span>
              </>
            )}
          </h1>
          <div className="small text-muted">
            Criado por {d.autor || '—'} em {dataHoraBr(d.criadoEm)} · atualizado {dataHoraBr(d.atualizadoEm)}
            {d.atualizadoPor ? ` por ${d.atualizadoPor}` : ''}
            {d.planoId && (
              <>
                {' '}
                · <i className="bi bi-clipboard2-check" aria-hidden="true" />{' '}
                <Link to={`/planejamento/planos/${d.planoId}`}>{d.planoTitulo || `Plano #${d.planoId}`}</Link>
              </>
            )}
          </div>
        </div>
        <div className="d-flex flex-wrap gap-1">
          <Link className="btn btn-sm btn-outline-secondary" to="/planejamento/diagramas">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" />
            Voltar
          </Link>
          {pd.editar && (
            <Link className="btn btn-sm btn-primary" to={`/planejamento/diagramas/${d.id}/editar`}>
              <i className="bi bi-pencil me-1" aria-hidden="true" />
              Editar
            </Link>
          )}
          <Link className="btn btn-sm btn-outline-secondary" to={`/planejamento/diagramas/${d.id}/versoes`}>
            <i className="bi bi-clock-history me-1" aria-hidden="true" />
            Versões
          </Link>
          {pd.exportar && (
            <div className="btn-group btn-group-sm" role="group" aria-label="Exportar">
              <a className="btn btn-outline-secondary" href={`${exportar}?formato=svg`} download>
                <i className="bi bi-filetype-svg me-1" aria-hidden="true" />
                SVG
              </a>
              <button type="button" className="btn btn-outline-secondary" onClick={() => void png()}>
                <i className="bi bi-filetype-png me-1" aria-hidden="true" />
                PNG
              </button>
              <a className="btn btn-outline-secondary" href={`${exportar}?formato=json`} download>
                <i className="bi bi-filetype-json me-1" aria-hidden="true" />
                JSON
              </a>
              <Link
                className="btn btn-outline-secondary"
                to={`/planejamento/diagramas/${d.id}/imprimir`}
                target="_blank"
              >
                <i className="bi bi-printer me-1" aria-hidden="true" />
                Imprimir
              </Link>
            </div>
          )}
          {pd.excluir && (
            <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => void excluir()}>
              <i className="bi bi-trash me-1" aria-hidden="true" />
              Excluir
            </button>
          )}
        </div>
      </div>
      {d.descricao && (
        <p className="text-muted" style={{ whiteSpace: 'pre-line' }}>
          {d.descricao}
        </p>
      )}
      <div className="pdg-view" id="pdgView">
        <DesenhoDoDiagrama
          dados={dados}
          opcoes={{ fit: true, width: '100%', height: '100%', links: true, id: 'pdv' }}
          links={links}
          rotulo={`Diagrama: ${d.titulo}`}
        />
      </div>
    </>
  );
}
