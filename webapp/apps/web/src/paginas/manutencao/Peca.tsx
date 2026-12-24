/**
 * A tela da peça — M/pages/stock.php `action=edit` (MA239–MA241):
 * "Editar Peça: <nome>" com "Salvar Alterações" (`stock.edit`; quem só vê lê
 * os mesmos dados sem campos, XM115), o cartão "Lançar Movimentação (Qtd.
 * atual: N)" (`stock.create`) e o "Histórico de Movimentações" (as 20 mais
 * recentes). Gravar volta à lista com o aviso, como o redirect do PHP; a
 * recusa fica no formulário com o que foi digitado. Peça de outra unidade ou
 * que não existe → "Peça não encontrada." na lista.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CarregandoNoCartao,
  FalhaNoCartao,
  formatarData,
  reais,
  SemPermissao,
  useManutencao,
} from './comum';
import {
  campoDe,
  CHAVE_GESTAO,
  ErroNaJanela,
  G,
  LG,
  mensagemDe,
  rotulo,
  useAlteracoesDoFormulario,
} from './gestao';

const R = Manutencao;

/** O selo do tipo da movimentação (stock.php:274): entrada ativa, saída cancelada, ajuste média. */
const CLASSE_MOVIMENTACAO: Record<string, string> = {
  entry: 'active',
  exit: 'cancelled',
  adjustment: 'medium',
};

export function Peca() {
  const { pode } = useManutencao();
  const { id } = useParams();
  const navegar = useNavigate();
  const peca = useQuery({
    queryKey: [...CHAVE_GESTAO.estoque, 'peca', id],
    queryFn: () => api.get(`/manutencao/estoque/${id}`, R.PecaDetalhe),
    enabled: pode('stock.view'),
    retry: false,
  });
  const nome = peca.data?.peca.nome;
  const edita = pode('stock.edit');
  useTituloDaTela(nome ? `${edita ? 'Editar Peça' : 'Peça'}: ${nome}` : 'Estoque');
  const naoEncontrada = peca.isError && peca.error instanceof ErroDaApi && peca.error.status === 404;
  const podeVer = pode('stock.view');
  useEffect(() => {
    if (!podeVer || !naoEncontrada) return;
    avisarManutencao('erro', G.pecaNaoEncontrada, '/manutencao/estoque');
    void navegar('/manutencao/estoque', { replace: true });
  }, [podeVer, naoEncontrada, navegar]);
  if (!podeVer) return <SemPermissao />;
  if (naoEncontrada) return null;

  const d = peca.data;
  return (
    <>
      <div className="page-header">
        <h1>
          <i className={`bi ${edita ? 'bi-pencil' : 'bi-box-seam'} me-2`} aria-hidden="true" />
          {edita ? 'Editar Peça' : 'Peça'}
          {d ? `: ${d.peca.nome}` : ''}
        </h1>
        <Link to="/manutencao/estoque" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </div>
      {peca.isPending && <CarregandoNoCartao />}
      {peca.isError && !naoEncontrada && (
        <FalhaNoCartao
          mensagem={mensagemDe(peca.error, 'Não foi possível carregar a peça.')}
          tentar={() => void peca.refetch()}
        />
      )}
      {d && (
        <>
          {edita ? <EdicaoDaPeca detalhe={d} /> : <LeituraDaPeca detalhe={d} />}
          {pode('stock.create') && <Movimentacao detalhe={d} />}
          <HistoricoDeMovimentacoes detalhe={d} />
        </>
      )}
    </>
  );
}

function EdicaoDaPeca({ detalhe }: { detalhe: Manutencao.PecaDetalhe }) {
  const p = detalhe.peca;
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const [salvando, setSalvando] = useState(false);
  // web2-01: o que foi digitado aqui conta como "algo por salvar" (web1-03).
  const alteracoes = useAlteracoesDoFormulario();
  const C = LG.colunas;

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (salvando) return;
    const f = new FormData(e.currentTarget);
    const campo = (n: string) => campoDe(f, n);
    setSalvando(true);
    setErro(null);
    try {
      const r = await api.put(`/manutencao/estoque/${p.id}`, R.MensagemResposta, {
        nome: campo('nome'),
        codigo: campo('codigo'),
        unidade: campo('unidade'),
        minimo: campo('minimo'),
        custoUnitario: campo('custoUnitario'),
        status: campo('status'),
        fornecedor: campo('fornecedor'),
        localizacao: campo('localizacao'),
        descricao: campo('descricao'),
      });
      alteracoes.limpar();
      avisarManutencao(r.tipo, r.mensagem, '/manutencao/estoque');
      await cliente.invalidateQueries({ queryKey: ['manutencao'] });
      await navegar('/manutencao/estoque');
    } catch (falha) {
      setErro(mensagemDe(falha, 'Não foi possível concluir a operação. Tente novamente.'));
      setVez((v) => v + 1);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-body">
        <form onSubmit={(e) => void salvar(e)} onChange={alteracoes.mexeu}>
          <ErroNaJanela erro={erro} vez={vez} />
          <div className="row g-3">
            <div className="col-md-4">
              <label className="form-label required" htmlFor="peca-ed-nome">
                Nome
              </label>
              <input
                id="peca-ed-nome"
                type="text"
                className="form-control"
                name="nome"
                defaultValue={p.nome}
                required
                maxLength={C.nomePeca}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="peca-ed-codigo">
                Código
              </label>
              <input
                id="peca-ed-codigo"
                type="text"
                className="form-control"
                name="codigo"
                defaultValue={p.codigo ?? ''}
                maxLength={C.codigoPeca}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="peca-ed-unidade">
                Unidade
              </label>
              <input
                id="peca-ed-unidade"
                type="text"
                className="form-control"
                name="unidade"
                defaultValue={p.unidade ?? ''}
                maxLength={C.unidadePeca}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="peca-ed-minimo">
                Qtd. Mínima
              </label>
              <input
                id="peca-ed-minimo"
                type="number"
                className="form-control"
                name="minimo"
                defaultValue={p.minimo}
                min={0}
                max={C.quantidadeMax}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="peca-ed-custo">
                Custo Unitário (R$)
              </label>
              <input
                id="peca-ed-custo"
                type="number"
                className="form-control"
                name="custoUnitario"
                defaultValue={p.custoUnitario.toFixed(2)}
                step="0.01"
                min={0}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="peca-ed-status">
                Status
              </label>
              <select id="peca-ed-status" className="form-select" name="status" defaultValue={p.status}>
                <option value="active">Ativo</option>
                <option value="inactive">Inativo</option>
              </select>
            </div>
            <div className="col-md-6">
              <label className="form-label" htmlFor="peca-ed-fornecedor">
                Fornecedor
              </label>
              <input
                id="peca-ed-fornecedor"
                type="text"
                className="form-control"
                name="fornecedor"
                defaultValue={p.fornecedor ?? ''}
                maxLength={C.fornecedor}
              />
            </div>
            <div className="col-md-6">
              <label className="form-label" htmlFor="peca-ed-localizacao">
                Localização
              </label>
              <input
                id="peca-ed-localizacao"
                type="text"
                className="form-control"
                name="localizacao"
                defaultValue={p.localizacao ?? ''}
                maxLength={C.localizacao}
              />
            </div>
            <div className="col-12">
              <label className="form-label" htmlFor="peca-ed-descricao">
                Descrição
              </label>
              <textarea
                id="peca-ed-descricao"
                className="form-control"
                name="descricao"
                rows={3}
                defaultValue={p.descricao ?? ''}
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary mt-3" aria-disabled={salvando}>
            <i className="bi bi-check-lg me-1" aria-hidden="true" /> Salvar Alterações
          </button>
        </form>
      </div>
    </div>
  );
}

/** XM115: quem só tem `stock.view` lê os dados sem formulário (no PHP o envio dava 403). */
function LeituraDaPeca({ detalhe }: { detalhe: Manutencao.PecaDetalhe }) {
  const p = detalhe.peca;
  const linhas: [string, string][] = [
    ['Nome', p.nome],
    ['Código', p.codigo ?? '—'],
    ['Unidade', p.unidade ?? ''],
    ['Quantidade', String(p.quantidade)],
    ['Qtd. Mínima', String(p.minimo)],
    ['Custo Unitário (R$)', reais(p.custoUnitario)],
    ['Status', p.status === 'active' ? 'Ativo' : 'Inativo'],
    ['Fornecedor', p.fornecedor ?? '—'],
    ['Localização', p.localizacao ?? '—'],
    ['Descrição', p.descricao ?? '—'],
  ];
  return (
    <div className="card border-0 shadow-sm">
      <div className="card-body">
        <dl className="row mb-0 man-dados-peca">
          {linhas.map(([r, v]) => (
            <div key={r} className="col-md-4 mb-2">
              <dt className="form-label mb-0">{r}</dt>
              <dd className="mb-0 man-quebra">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function Movimentacao({ detalhe }: { detalhe: Manutencao.PecaDetalhe }) {
  const p = detalhe.peca;
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const alteracoes = useAlteracoesDoFormulario();

  async function lancar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    const f = new FormData(e.currentTarget);
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.post(`/manutencao/estoque/${p.id}/movimentacoes`, R.MensagemResposta, {
        tipo: campoDe(f, 'tipo'),
        quantidade: campoDe(f, 'quantidade'),
        motivo: campoDe(f, 'motivo'),
      });
      alteracoes.limpar();
      avisarManutencao(r.tipo, r.mensagem, '/manutencao/estoque');
      await cliente.invalidateQueries({ queryKey: ['manutencao'] });
      await navegar('/manutencao/estoque');
    } catch (falha) {
      setErro(mensagemDe(falha, 'Não foi possível concluir a operação. Tente novamente.'));
      setVez((v) => v + 1);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="card border-0 shadow-sm mt-3">
      <div className="card-header bg-white fw-semibold" id="mov-titulo">
        <i className="bi bi-arrow-left-right me-1" aria-hidden="true" /> Lançar Movimentação (Qtd. atual:{' '}
        <strong>{p.quantidade}</strong>)
      </div>
      <div className="card-body">
        <ErroNaJanela erro={erro} vez={vez} />
        <form
          className="row g-2 align-items-end"
          aria-labelledby="mov-titulo"
          onSubmit={(e) => void lancar(e)}
          onChange={alteracoes.mexeu}
        >
          <div className="col-md-3">
            <label className="form-label" htmlFor="mov-tipo">
              Tipo
            </label>
            <select id="mov-tipo" className="form-select" name="tipo" defaultValue="entry">
              <option value="entry">Entrada</option>
              <option value="exit">Saída</option>
              <option value="adjustment">Ajuste (definir qtd.)</option>
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="mov-quantidade">
              Quantidade
            </label>
            <input
              id="mov-quantidade"
              type="number"
              className="form-control"
              name="quantidade"
              defaultValue={1}
              min={1}
              max={LG.colunas.quantidadeMax}
              required
            />
          </div>
          <div className="col-md-5">
            <label className="form-label" htmlFor="mov-motivo">
              Motivo (opcional)
            </label>
            <input
              id="mov-motivo"
              type="text"
              className="form-control"
              name="motivo"
              placeholder="Motivo..."
              maxLength={LG.colunas.motivoMovimentacao}
            />
          </div>
          <div className="col-md-2">
            <button type="submit" className="btn btn-success w-100" aria-disabled={enviando}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" /> Lançar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function HistoricoDeMovimentacoes({ detalhe }: { detalhe: Manutencao.PecaDetalhe }) {
  const m = detalhe.movimentacoes;
  return (
    <div className="card border-0 shadow-sm mt-3">
      <div className="card-header bg-white fw-semibold">
        <i className="bi bi-clock-history me-1" aria-hidden="true" /> Histórico de Movimentações
      </div>
      <div className="card-body p-0">
        <div className="table-responsive">
          <table className="table table-sm table-hover mb-0 tabela-empilhada">
            <caption className="visually-hidden">Histórico de movimentações</caption>
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Tipo</th>
                <th scope="col">Quantidade</th>
                <th scope="col">Motivo</th>
                <th scope="col">Usuário</th>
              </tr>
            </thead>
            <tbody>
              {m.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center text-muted py-4">
                    Nenhuma movimentação.
                  </td>
                </tr>
              )}
              {m.map((x, i) => (
                <tr key={i}>
                  <td data-rotulo="Data">{formatarData(x.em, true)}</td>
                  <td data-rotulo="Tipo">
                    <span className={`badge badge-${CLASSE_MOVIMENTACAO[x.tipo] ?? 'medium'}`}>
                      {rotulo(R.ROTULOS_TIPO_MOVIMENTACAO, x.tipo)}
                    </span>
                  </td>
                  <td data-rotulo="Quantidade">{x.quantidade}</td>
                  <td data-rotulo="Motivo" className="man-quebra">
                    {x.motivo ?? '-'}
                  </td>
                  <td data-rotulo="Usuário">{x.usuario ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
