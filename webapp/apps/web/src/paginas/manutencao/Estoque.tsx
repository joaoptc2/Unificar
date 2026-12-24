/**
 * Estoque de Peças — M/pages/stock.php (MA237–MA242): a lista com a busca
 * (nome ou código) e o nível no endereço, paginada de 20, a quantidade em
 * vermelho no mínimo ou abaixo, "Nova Peça" (com a entrada "Estoque inicial"
 * na mesma transação, XM107) e excluir (recusado com a mensagem do PHP
 * quando a peça já foi usada em OS). A tela da peça (edição, movimentação e
 * histórico) é a Peca.tsx.
 */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { api } from '../../api';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CarregandoNoCartao,
  FalhaNoCartao,
  PaginacaoManutencao,
  reais,
  SeloAtivo,
  SemPermissao,
  useManutencao,
} from './comum';
import { campoDe, CHAVE_GESTAO, ErroNaJanela, LG, mensagemDe, useAlteracoesDoFormulario } from './gestao';

const R = Manutencao;

export function Estoque() {
  const { pode } = useManutencao();
  useTituloDaTela('Estoque');
  const cliente = useQueryClient();
  const [params, setParams] = useSearchParams();
  const busca = params.get('busca') ?? '';
  const saldo = params.get('saldo') ?? '';
  const pagina = params.get('pagina') ?? '';
  const consulta = new URLSearchParams();
  if (busca) consulta.set('busca', busca);
  if (saldo === 'low' || saldo === 'ok') consulta.set('saldo', saldo);
  if (pagina) consulta.set('pagina', pagina);
  const q = consulta.toString();
  const [nova, setNova] = useState(false);
  const [excluindo, setExcluindo] = useState<number | null>(null);

  const lista = useQuery({
    queryKey: [...CHAVE_GESTAO.estoque, q],
    queryFn: () => api.get(`/manutencao/estoque${q ? `?${q}` : ''}`, R.ListaEstoqueResposta),
    enabled: pode('stock.view'),
  });
  if (!pode('stock.view')) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const novo = new URLSearchParams();
    const b = campoDe(d, 'busca').trim();
    const s = campoDe(d, 'saldo');
    if (b) novo.set('busca', b);
    if (s) novo.set('saldo', s);
    setParams(novo);
  }

  async function excluir(p: Manutencao.LinhaPeca) {
    if (excluindo !== null) return;
    if (!window.confirm('Tem certeza que deseja excluir esta peça?')) return;
    setExcluindo(p.id);
    try {
      const r = await api.excluir(`/manutencao/estoque/${p.id}`, R.MensagemResposta);
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao('erro', mensagemDe(falha, 'Não foi possível excluir a peça. Tente novamente.'));
    } finally {
      setExcluindo(null);
      await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.estoque });
    }
  }

  const itens = lista.data?.itens ?? [];
  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-box-seam me-2" aria-hidden="true" />
          Estoque de Peças
        </h1>
        <div className="d-flex gap-2">
          {pode('stock.create') && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setNova(true)}>
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Nova Peça
            </button>
          )}
        </div>
      </div>

      <div className="filter-panel">
        <form className="row g-2 align-items-end" role="search" onSubmit={filtrar} key={q}>
          <div className="col-md-5">
            <label className="form-label" htmlFor="estoque-busca">
              Buscar
            </label>
            <input
              id="estoque-busca"
              type="text"
              className="form-control"
              name="busca"
              defaultValue={busca}
              placeholder="Nome ou código..."
            />
          </div>
          <div className="col-md-3">
            <label className="form-label" htmlFor="estoque-saldo">
              Nível
            </label>
            <select id="estoque-saldo" className="form-select" name="saldo" defaultValue={saldo}>
              <option value="">Todos</option>
              <option value="low">Estoque Baixo</option>
              <option value="ok">Estoque OK</option>
            </select>
          </div>
          <div className="col-md-2 d-flex gap-1">
            <button type="submit" className="btn btn-primary btn-sm" aria-label="Buscar" title="Buscar">
              <i className="bi bi-search" aria-hidden="true" />
            </button>
            <Link
              to="/manutencao/estoque"
              className="btn btn-outline-secondary btn-sm"
              aria-label="Limpar filtros"
              title="Limpar filtros"
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
            </Link>
          </div>
        </form>
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={mensagemDe(lista.error, 'Não foi possível carregar o estoque.')}
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Peças em estoque</caption>
                <thead>
                  <tr>
                    <th scope="col">Código</th>
                    <th scope="col">Nome</th>
                    <th scope="col">Qtd.</th>
                    <th scope="col">Mín.</th>
                    <th scope="col">Unidade</th>
                    <th scope="col">Custo Unit.</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={8} className="text-center text-muted py-4">
                        Nenhuma peça cadastrada.
                      </td>
                    </tr>
                  )}
                  {itens.map((p) => (
                    <tr key={p.id}>
                      <td data-rotulo="Código" className="text-muted">
                        {p.codigo ?? '—'}
                      </td>
                      <td data-rotulo="Nome" className="man-quebra">
                        <strong>{p.nome}</strong>
                      </td>
                      <td data-rotulo="Qtd.">
                        {p.quantidade <= p.minimo ? (
                          <span className="text-danger fw-bold">
                            {p.quantidade}
                            <span className="visually-hidden"> (no mínimo ou abaixo)</span>
                          </span>
                        ) : (
                          p.quantidade
                        )}
                      </td>
                      <td data-rotulo="Mín.">{p.minimo}</td>
                      <td data-rotulo="Unidade">{p.unidade}</td>
                      <td data-rotulo="Custo Unit.">R$ {reais(p.custoUnitario)}</td>
                      <td data-rotulo="Status">
                        <SeloAtivo valor={p.status} />
                      </td>
                      <td className="text-end acoes">
                        <div className="d-inline-flex gap-1">
                          <Link
                            to={`/manutencao/estoque/${p.id}`}
                            className="btn btn-outline-warning btn-action"
                            title="Editar"
                            aria-label={`${pode('stock.edit') ? 'Editar' : 'Abrir'} a peça ${p.nome}`}
                          >
                            <i className="bi bi-pencil" aria-hidden="true" />
                          </Link>
                          {pode('stock.delete') && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir a peça ${p.nome}`}
                              aria-disabled={excluindo === p.id}
                              onClick={() => void excluir(p)}
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {lista.data && (
          <div className="card-footer bg-transparent">
            <PaginacaoManutencao paginacao={lista.data.paginacao} />
          </div>
        )}
      </div>

      <Janela titulo="Nova Peça" icone="bi-box-seam" tamanho="lg" aberta={nova} fechar={() => setNova(false)}>
        {() => (
          <NovaPeca
            fechar={() => setNova(false)}
            gravada={async () => {
              setNova(false);
              await cliente.invalidateQueries({ queryKey: ['manutencao'] });
            }}
          />
        )}
      </Janela>
    </>
  );
}

function NovaPeca({ fechar, gravada }: { fechar: () => void; gravada: () => Promise<void> }) {
  const [erro, setErro] = useState<string | null>(null);
  const alteracoes = useAlteracoesDoFormulario();
  const [vez, setVez] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const C = LG.colunas;

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (salvando) return;
    const d = new FormData(e.currentTarget);
    const campo = (n: string) => campoDe(d, n);
    setSalvando(true);
    setErro(null);
    try {
      const r = await api.post('/manutencao/estoque', R.GravacaoPecaResposta, {
        nome: campo('nome'),
        codigo: campo('codigo'),
        quantidade: campo('quantidade'),
        minimo: campo('minimo'),
        unidade: campo('unidade'),
        custoUnitario: campo('custoUnitario'),
        fornecedor: campo('fornecedor'),
        localizacao: campo('localizacao'),
        descricao: campo('descricao'),
      });
      avisarManutencao(r.tipo, r.mensagem);
      alteracoes.limpar();
      await gravada();
    } catch (falha) {
      setErro(mensagemDe(falha, 'Não foi possível salvar a peça. Tente novamente.'));
      setVez((v) => v + 1);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={(e) => void enviar(e)} onChange={alteracoes.mexeu}>
      <div className="modal-body">
        <ErroNaJanela erro={erro} vez={vez} />
        <div className="row g-3">
          <div className="col-md-6">
            <label className="form-label required" htmlFor="peca-nome">
              Nome
            </label>
            <input
              id="peca-nome"
              type="text"
              className="form-control"
              name="nome"
              required
              maxLength={C.nomePeca}
            />
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="peca-codigo">
              Código
            </label>
            <input
              id="peca-codigo"
              type="text"
              className="form-control"
              name="codigo"
              maxLength={C.codigoPeca}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="peca-quantidade">
              Quantidade Inicial
            </label>
            <input
              id="peca-quantidade"
              type="number"
              className="form-control"
              name="quantidade"
              defaultValue={0}
              min={0}
              max={C.quantidadeMax}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="peca-minimo">
              Qtd. Mínima
            </label>
            <input
              id="peca-minimo"
              type="number"
              className="form-control"
              name="minimo"
              defaultValue={5}
              min={0}
              max={C.quantidadeMax}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="peca-unidade">
              Unidade
            </label>
            <input
              id="peca-unidade"
              type="text"
              className="form-control"
              name="unidade"
              defaultValue="un"
              maxLength={C.unidadePeca}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="peca-custo">
              Custo Unitário (R$)
            </label>
            <input
              id="peca-custo"
              type="number"
              className="form-control"
              name="custoUnitario"
              defaultValue={0}
              step="0.01"
              min={0}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="peca-fornecedor">
              Fornecedor
            </label>
            <input
              id="peca-fornecedor"
              type="text"
              className="form-control"
              name="fornecedor"
              maxLength={C.fornecedor}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="peca-localizacao">
              Localização
            </label>
            <input
              id="peca-localizacao"
              type="text"
              className="form-control"
              name="localizacao"
              maxLength={C.localizacao}
            />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="peca-descricao">
              Descrição
            </label>
            <textarea id="peca-descricao" className="form-control" name="descricao" rows={3} />
          </div>
        </div>
      </div>
      <div className="modal-footer py-2">
        {salvando && (
          <span className="me-auto small text-muted" role="status">
            <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
            Salvando…
          </span>
        )}
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={fechar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary btn-sm" aria-disabled={salvando}>
          <i className="bi bi-check-lg me-1" aria-hidden="true" /> Adicionar Peça
        </button>
      </div>
    </form>
  );
}
