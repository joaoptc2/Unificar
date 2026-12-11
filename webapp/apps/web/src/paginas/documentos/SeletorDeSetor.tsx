/**
 * Seletor do setor em foco — _doc_sector_selector_html
 * (M/includes/helpers.php:106-143, D16, D17): no topo de todas as telas do
 * módulo (menos as do painel de configuração). Escolher na lista já aplica
 * (sem botão, como o onchange do PHP); o setor fica na sessão do Node (X1) e
 * as listas recarregam com o filtro novo. Ao lado, o selo do filtro ou a
 * explicação do escopo.
 */
import { useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisarDocumentos } from '../../avisos';
import { CHAVE } from './chaves';

export const CHAVE_SETOR = [...CHAVE, 'setor-em-foco'] as const;

/**
 * web-03: o setor em foco mora na sessão do servidor, e outra aba pode
 * trocá-lo. A tela que recebe do servidor o foco que ele aplicou (a lista, o
 * formulário novo) o confere com o seletor do topo: diferente, o seletor é
 * buscado de novo — senão a lista viria filtrada por um setor enquanto o
 * topo diz "Todos os setores" (no PHP, cada página desenha os dois a partir
 * da mesma sessão).
 */
export function useConferirFoco(focoDoServidor: number | undefined): void {
  const cliente = useQueryClient();
  useEffect(() => {
    if (focoDoServidor === undefined) return;
    const atual = cliente.getQueryData<Documentos.SetorEmFocoResposta>(CHAVE_SETOR);
    if (atual && atual.setorId !== focoDoServidor) {
      void cliente.invalidateQueries({ queryKey: CHAVE_SETOR, exact: true });
    }
  }, [focoDoServidor, cliente]);
}

/**
 * v3-telas_fidelidade-02: quem quer saber da troca do foco feita NESTA aba,
 * no seletor do topo (o formulário novo, fid-07). A consulta do foco também
 * muda quando a janela volta a ter foco ou a rede volta, com o foco trocado
 * em OUTRA aba — e o campo Setor do formulário já preenchido não pode mudar
 * por isso (no PHP, a página aberta não muda e o envio grava o setor que ela
 * mostrava).
 */
type OuvinteDoFoco = (setorId: number) => void;
const ouvintesDoFoco = new Set<OuvinteDoFoco>();

/** Avisa `f` a cada troca do foco feita no seletor desta aba; devolve quem desliga. */
export function aoTrocarFocoNestaAba(f: OuvinteDoFoco): () => void {
  ouvintesDoFoco.add(f);
  return () => {
    ouvintesDoFoco.delete(f);
  };
}

/** O setor em foco da sessão (o mesmo cache do seletor do topo). */
export function useSetorEmFoco() {
  return useQuery({
    queryKey: CHAVE_SETOR,
    queryFn: () => api.get('/documentos/setor-em-foco', Documentos.SetorEmFocoResposta),
    staleTime: 30_000,
  });
}

export function SeletorDeSetor() {
  const id = useId();
  const cliente = useQueryClient();
  const [trocando, setTrocando] = useState(false);
  const consulta = useSetorEmFoco();

  if (consulta.isPending || consulta.isError) {
    // Sem o seletor a tela continua (o PHP também desenha a página sem ele quando não há setores).
    return consulta.isError ? null : (
      <div className="doc-sector-bar mb-3 text-muted small">Carregando setores…</div>
    );
  }
  const s = consulta.data;

  async function trocar(valor: string) {
    setTrocando(true);
    try {
      const r = await api.put('/documentos/setor-em-foco', Documentos.TrocaSetorResposta, {
        setorId: Number(valor),
      });
      cliente.setQueryData(CHAVE_SETOR, r);
      for (const f of ouvintesDoFoco) f(r.setorId);
      if (r.aviso) avisarDocumentos(r.tipoAviso ?? 'erro', r.aviso);
    } catch (e) {
      avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : 'Não foi possível trocar o setor.');
    } finally {
      setTrocando(false);
      // As listas e o resto do módulo dependem do foco; o formulário novo
      // acompanha só a troca feita aqui (aoTrocarFocoNestaAba, fid-07).
      await cliente.invalidateQueries({ queryKey: CHAVE });
    }
  }

  return (
    <div className="doc-sector-bar d-flex flex-wrap align-items-center gap-2 mb-3">
      <div className="d-flex align-items-center gap-2 flex-wrap">
        <label className="form-label mb-0 small text-muted" htmlFor={id}>
          <i className="bi bi-diagram-3 me-1" aria-hidden="true" />
          Setor em foco:
        </label>
        <select
          id={id}
          className="form-select form-select-sm doc-sector-select"
          value={String(s.setorId)}
          disabled={trocando}
          onChange={(e) => void trocar(e.target.value)}
        >
          <option value="0">{s.escopoTotal ? 'Todos os setores' : 'Todos os meus setores'}</option>
          {s.setores.map((x) => (
            <option key={x.id} value={String(x.id)}>
              {x.nome}
              {x.codigo ? ` (${x.codigo})` : ''}
            </option>
          ))}
        </select>
      </div>
      {s.setorId > 0 ? (
        <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
          <i className="bi bi-funnel me-1" aria-hidden="true" />
          Filtrando por: {s.setorNome}
        </span>
      ) : s.escopoTotal ? (
        <span className="text-muted small">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          Sem filtro de setor
        </span>
      ) : s.setores.length === 0 ? (
        <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle doc-selo-quebra">
          <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
          Você não está incluído em nenhum setor — peça ao administrador para incluí-lo
        </span>
      ) : (
        <span className="text-muted small">
          <i className="bi bi-person-check me-1" aria-hidden="true" />
          {s.setores.length} setor(es) atribuído(s) a você
        </span>
      )}
    </div>
  );
}
