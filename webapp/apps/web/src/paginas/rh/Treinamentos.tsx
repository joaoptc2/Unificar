/**
 * Treinamentos — views/trainings/index.php (RHA83, RHA84, RHA86): o aviso dos
 * treinamentos que vencem nos próximos 30 dias, "Adicionar ao catálogo"
 * (trainings.create) e o "Catálogo de Treinamentos". Os textos sem acento
 * são os do PHP (a tela foi escrita assim). A conclusão de treinamento é
 * rota sem tela (DR3).
 */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { api } from '../../api';
import { useTituloDaTela } from '../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  CHAVE,
  FalhaNoCartao,
  L,
  SemPermissao,
  textoDoErro,
  useRh,
} from './comum';

const RespostaTreinamentos = z.object({
  catalogo: z.array(
    z.object({
      id: z.number().int(),
      titulo: z.string(),
      descricao: z.string().nullable(),
      categoria: z.string().nullable(),
      horas: z.string().nullable(),
      obrigatorio: z.boolean(),
      validadeMeses: z.number().int().nullable(),
      departamento: z.string().nullable(),
    }),
  ),
  vencendo: z.array(
    z.object({
      id: z.number().int(),
      funcionarioId: z.number().int(),
      funcionario: z.string(),
      titulo: z.string(),
      vence: z.string(),
    }),
  ),
  aviso: z.string().nullable(),
  podeCriar: z.boolean(),
});

const VAZIO = { title: '', category: '', hours: '', validity_months: '', mandatory: false };

export function Treinamentos() {
  const { pode } = useRh();
  useTituloDaTela('Treinamentos');
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: CHAVE.treinamentos,
    queryFn: () => api.get('/rh/treinamentos', RespostaTreinamentos),
    enabled: pode('trainings.view'),
  });
  const [v, setV] = useState(VAZIO);
  const [ocupado, setOcupado] = useState(false);

  if (!pode('trainings.view')) return <SemPermissao />;

  async function adicionar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await api.post('/rh/treinamentos/catalogo', RH.MensagemResposta, {
        ...v,
        mandatory: v.mandatory ? '1' : '',
      });
      avisarRh('sucesso', r.mensagem);
      setV(VAZIO);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await cliente.invalidateQueries({ queryKey: CHAVE.treinamentos });
    }
  }

  const d = consulta.data;
  const quantos = d?.vencendo.length ?? 0;
  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-mortarboard me-2" aria-hidden="true" />
          Treinamentos
        </h1>
      </div>
      {quantos > 0 && (
        <div className="alert alert-warning" role="status">
          <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" /> <strong>{quantos}</strong>{' '}
          treinamento(s) vencem nos proximos {L.diasTreinamentoVencendo} dias.
        </div>
      )}
      {(d?.podeCriar ?? pode('trainings.create')) && (
        <div className="card border-0 shadow-sm mb-3">
          <div className="card-header bg-white fw-semibold">
            <i className="bi bi-plus-circle me-1" aria-hidden="true" /> Adicionar ao catalogo
          </div>
          <div className="card-body">
            <form
              className="row g-2 align-items-end"
              onSubmit={(e) => void adicionar(e)}
              aria-label="Adicionar ao catalogo"
            >
              <div className="col-md-3">
                <label className="form-label small" htmlFor="rh-tr-titulo">
                  Titulo
                </label>
                <input
                  id="rh-tr-titulo"
                  type="text"
                  className="form-control form-control-sm"
                  required
                  maxLength={200}
                  value={v.title}
                  onChange={(e) => setV({ ...v, title: e.target.value })}
                />
              </div>
              <div className="col-md-2">
                <label className="form-label small" htmlFor="rh-tr-categoria">
                  Categoria
                </label>
                <input
                  id="rh-tr-categoria"
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="NR-32, BLS..."
                  maxLength={100}
                  value={v.category}
                  onChange={(e) => setV({ ...v, category: e.target.value })}
                />
              </div>
              <div className="col-md-1">
                <label className="form-label small" htmlFor="rh-tr-horas">
                  Horas
                </label>
                <input
                  id="rh-tr-horas"
                  type="number"
                  className="form-control form-control-sm"
                  step="0.5"
                  min="0"
                  value={v.hours}
                  onChange={(e) => setV({ ...v, hours: e.target.value })}
                />
              </div>
              <div className="col-md-2">
                <label className="form-label small" htmlFor="rh-tr-validade">
                  Validade (meses)
                </label>
                <input
                  id="rh-tr-validade"
                  type="number"
                  className="form-control form-control-sm"
                  min="0"
                  max={L.mesesValidadeTreinamento}
                  placeholder="0=sem"
                  value={v.validity_months}
                  onChange={(e) => setV({ ...v, validity_months: e.target.value })}
                />
              </div>
              <div className="col-md-1">
                <div className="form-check mt-3">
                  <input
                    id="rh-tr-obrig"
                    className="form-check-input"
                    type="checkbox"
                    checked={v.mandatory}
                    onChange={(e) => setV({ ...v, mandatory: e.target.checked })}
                  />
                  <label className="form-check-label small" htmlFor="rh-tr-obrig">
                    Obrig.
                  </label>
                </div>
              </div>
              <div className="col-md-1">
                <button
                  type="submit"
                  className="btn btn-primary btn-sm w-100"
                  disabled={ocupado}
                  aria-label="Adicionar"
                >
                  <i className="bi bi-plus-lg" aria-hidden="true" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <div className="card border-0 shadow-sm">
        <div className="card-header bg-white fw-semibold">Catalogo de Treinamentos</div>
        <div className="card-body p-0">
          {consulta.isPending ? (
            <CarregandoNoCartao />
          ) : consulta.isError ? (
            <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />
          ) : (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0">
                <caption className="visually-hidden">Catalogo de Treinamentos</caption>
                <thead>
                  <tr>
                    <th scope="col">Titulo</th>
                    <th scope="col">Categoria</th>
                    <th scope="col">Horas</th>
                    <th scope="col">Validade</th>
                    <th scope="col">Obrigatorio</th>
                  </tr>
                </thead>
                <tbody>
                  {d!.catalogo.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center text-muted py-4">
                        Catalogo vazio.
                      </td>
                    </tr>
                  ) : (
                    d!.catalogo.map((c) => (
                      <tr key={c.id}>
                        <td className="fw-semibold text-break">{c.titulo}</td>
                        <td>{c.categoria ?? '-'}</td>
                        <td>{c.horas && Number(c.horas) ? `${Number(c.horas).toFixed(1)}h` : '-'}</td>
                        <td>{c.validadeMeses ? `${c.validadeMeses} meses` : 'Sem vencimento'}</td>
                        <td>
                          {c.obrigatorio ? (
                            <span className="badge bg-danger">Sim</span>
                          ) : (
                            <span className="badge bg-secondary">Nao</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
