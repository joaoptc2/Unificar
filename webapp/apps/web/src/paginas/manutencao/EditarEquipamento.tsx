/**
 * Editar equipamento — M/pages/equipment.php, ação edit (MA36, MA37): exige
 * equipment.edit também para ver o formulário; equipamento inexistente ou de
 * outra unidade → "Equipamento não encontrado." e volta à lista. Salvar
 * leva ao histórico; a recusa do servidor fica no formulário (o aviso do
 * PHP), com o que foi digitado.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { avisarManutencao, CHAVE, M, SemPermissao, useManutencao } from './comum';
import { CamposDoEquipamento, CAMPOS_VAZIOS, type CamposEquipamento } from './Equipamentos';

const R = Manutencao;

function camposDe(e: Manutencao.DadosEquipamento): CamposEquipamento {
  return {
    nome: e.nome,
    codigo: R.formatarCodigo(e.codigo ?? ''),
    codigoPatrimonial: e.codigoPatrimonial ?? '',
    fabricante: e.fabricante ?? '',
    modelo: e.modelo ?? '',
    numeroSerie: e.numeroSerie ?? '',
    dataAquisicao: e.dataAquisicao ?? '',
    dataInstalacao: e.dataInstalacao ?? '',
    setorId: e.setorId ? String(e.setorId) : '',
    categoriaId: e.categoriaId ? String(e.categoriaId) : '',
    criticidade: e.criticidade,
    status: e.status,
    vidaUtilAnos: e.vidaUtilAnos !== null ? String(e.vidaUtilAnos) : '',
    descricao: e.descricao ?? '',
  };
}

export function EditarEquipamento() {
  const { pode } = useManutencao();
  useTituloDaTela('Editar equipamento');
  const { id } = useParams();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const formulario = useQuery({
    queryKey: [...CHAVE.equipamentos, 'formulario', id],
    queryFn: () => api.get(`/manutencao/equipamentos/${id}/formulario`, R.EquipamentoEmEdicao),
    enabled: pode('equipment.edit'),
    // web1-01: o formulário começa SEMPRE do que está gravado agora (gcTime 0:
    // nada de cache de uma visita anterior, que preencheria os campos com o
    // valor velho e o "Salvar" apagaria o que outra tela gravou no meio) e,
    // aberto, não é trocado por baixo da pessoa (staleTime Infinity, sem
    // refazer no foco).
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const [campos, setCampos] = useState<CamposEquipamento>(CAMPOS_VAZIOS);
  const [carregado, setCarregado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const dados = formulario.data;
  useEffect(() => {
    if (dados && !carregado) {
      setCampos(camposDe(dados.equipamento));
      setCarregado(true);
    }
  }, [dados, carregado]);

  if (!pode('equipment.edit')) return <SemPermissao />;
  if (formulario.isPending || (dados && !carregado)) return <Carregando />;
  if (formulario.isError) {
    const e = formulario.error;
    if (e instanceof ErroDaApi && e.status === 404)
      return (
        <VoltarComAviso tipo="erro" texto={M.equipamentoNaoEncontrado} para="/manutencao/equipamentos" />
      );
    return <FalhaAoCarregar erro={e} />;
  }
  const eq = formulario.data.equipamento;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (salvando) return;
    setSalvando(true);
    try {
      const r = await api.put(`/manutencao/equipamentos/${eq.id}`, R.GravacaoEquipamentoResposta, campos);
      await cliente.invalidateQueries({ queryKey: CHAVE.equipamentos });
      const destino = `/manutencao/equipamentos/${eq.id}`;
      avisarManutencao('sucesso', r.mensagem, destino);
      void navegar(destino);
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.status === 404) {
        avisarManutencao('erro', M.equipamentoNaoEncontrado, '/manutencao/equipamentos');
        void navegar('/manutencao/equipamentos');
        return;
      }
      avisarManutencao('erro', falha instanceof ErroDaApi ? falha.message : M.falhaSalvarEquipamento);
      window.scrollTo({ top: 0 });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-pencil me-2" aria-hidden="true" />
          Editar Equipamento
        </h1>
        <div className="d-flex gap-2">
          <Link to={`/manutencao/equipamentos/${eq.id}`} className="btn btn-outline-primary btn-sm">
            <i className="bi bi-clock-history me-1" aria-hidden="true" /> Histórico
          </Link>
          <Link to="/manutencao/equipamentos" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
          </Link>
        </div>
      </div>
      <div className="card border-0 shadow-sm">
        <div className="card-body">
          <form onSubmit={(e) => void salvar(e)}>
            <CamposDoEquipamento
              campos={campos}
              mudar={setCampos}
              opcoes={formulario.data.opcoes}
              prefixo="editar"
            />
            <button type="submit" className="btn btn-primary mt-3" disabled={salvando}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" /> Salvar
            </button>
          </form>
        </div>
      </div>
    </>
  );
}
