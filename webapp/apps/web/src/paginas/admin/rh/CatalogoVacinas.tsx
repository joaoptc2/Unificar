/**
 * Administração › RH › Vacinas — o catálogo de vacinas (V/vaccines/catalog.php,
 * RHB63): a lista com categoria, esquema, calendário por dose, reforço e as
 * ações (editar, ativar/inativar, excluir) e, ao lado, o formulário de
 * adicionar ou editar (`?editar=<id>`, o `&id=` do PHP traduzido).
 *
 * Divergências (docs/porte-rh.md §30):
 *  - A recusa do servidor (nome vazio, lista de dias inválida, nome
 *    repetido) fica no formulário com o que foi digitado; o PHP voltava ao
 *    catálogo vazio com o aviso.
 *  - `?editar=` de vacina inexistente mostra o formulário vazio com um
 *    aviso (XR118: o PHP abria "Adicionar" e, ao salvar, dizia "Vacina
 *    atualizada." sem gravar).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { api } from '../../../api';
import { PaginaDeErro, SEM_PERMISSAO } from '../../../componentes/Estados';
import { useTituloDaTela } from '../../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  CHAVE,
  ErrosDoFormulario,
  FalhaNoCartao,
  textoDoErro,
} from '../../rh/comum';
import { B, useAcaoRh } from '../../rh/comumParteB';
import { seloDaCategoria } from '../../rh/Vacinas';
import { useContextoPainel } from '../paineis';

const CHAVE_CATALOGO = [...CHAVE.vacinas, 'catalogo'] as const;
const Alternada = z.object({ ativa: z.boolean() });

interface Campos {
  name: string;
  category: string;
  doses_total: string;
  target: string;
  schedule: string;
  next_dose_days: string;
  booster_months: string;
  dose_schedule_days: string;
  dose_min_gap_days: string;
  dose_min_from_first_days: string;
  validity_rule: string;
  serology: string;
  serology_required: boolean;
  notes: string;
  applies_to_all: boolean;
  sort_order: string;
}

const VAZIO: Campos = {
  name: '',
  category: 'recomendada',
  doses_total: '1',
  target: '',
  schedule: '',
  next_dose_days: '',
  booster_months: '',
  dose_schedule_days: '',
  dose_min_gap_days: '',
  dose_min_from_first_days: '',
  validity_rule: '',
  serology: '',
  serology_required: false,
  notes: '',
  applies_to_all: true,
  sort_order: '0',
};

function camposDe(v: RH.VacinaDoCatalogo): Campos {
  return {
    name: v.name,
    category: v.category,
    doses_total: String(v.doses_total),
    target: v.target ?? '',
    schedule: v.schedule ?? '',
    // `(int) ... ?: ''` do PHP: 0 aparece vazio.
    next_dose_days: v.next_dose_days ? String(v.next_dose_days) : '',
    booster_months: v.booster_months ? String(v.booster_months) : '',
    dose_schedule_days: v.dose_schedule_days ?? '',
    dose_min_gap_days: v.dose_min_gap_days ?? '',
    dose_min_from_first_days: v.dose_min_from_first_days ?? '',
    validity_rule: v.validity_rule ?? '',
    serology: v.serology ?? '',
    serology_required: v.serology_required === true,
    notes: v.notes ?? '',
    applies_to_all: v.applies_to_all,
    sort_order: String(v.sort_order),
  };
}

export function AbaVacinasDoCatalogo() {
  const { pode } = useContextoPainel<'rh'>();
  useTituloDaTela('Catálogo de vacinas');
  const [params] = useSearchParams();
  const permitido = pode('vaccines.config');
  const lista = useQuery({
    queryKey: CHAVE_CATALOGO,
    queryFn: () => api.get('/rh/config/vacinas', RH.CatalogoVacinasResposta),
    enabled: permitido,
  });
  const { ocupado, fazer } = useAcaoRh([CHAVE.vacinas]);
  const cliente = useQueryClient();
  const [alternando, setAlternando] = useState(false);
  if (!permitido) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  const editarId = Number(params.get('editar') ?? '0');
  const itens = lista.data?.itens;
  const editando = itens && editarId > 0 ? (itens.find((i) => i.id === editarId) ?? null) : null;

  async function alternar(id: number) {
    if (alternando) return;
    setAlternando(true);
    try {
      await api.post(`/rh/config/vacinas/${id}/alternar`, Alternada);
      await cliente.invalidateQueries({ queryKey: CHAVE.vacinas });
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setAlternando(false);
    }
  }

  return (
    <>
      <h2 className="visually-hidden">Catálogo de vacinas</h2>
      <div className="row g-3">
        <div className="col-lg-7">
          <div className="card border-0 shadow-sm">
            <div className="card-body p-0">
              {lista.isPending ? (
                <CarregandoNoCartao />
              ) : lista.isError ? (
                <FalhaNoCartao mensagem={textoDoErro(lista.error)} tentar={() => void lista.refetch()} />
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-hover mb-0 align-middle">
                    <caption className="visually-hidden">Vacinas do catálogo</caption>
                    <thead className="table-light">
                      <tr>
                        <th scope="col">Vacina</th>
                        <th scope="col">Categoria</th>
                        <th scope="col">Esquema</th>
                        <th scope="col">Reforço</th>
                        <th scope="col" className="text-end">
                          <span className="visually-hidden">Ações</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {itens!.map((i) => (
                        <tr key={i.id} className={i.active ? '' : 'text-muted'}>
                          <td className="text-break">
                            {i.name}
                            {!i.applies_to_all && (
                              <>
                                {' '}
                                <small className="text-muted">(só quando registrada)</small>
                              </>
                            )}
                            {!i.active && (
                              <>
                                {' '}
                                <span className="badge bg-light text-dark border">inativa</span>
                              </>
                            )}
                            {i.target && <small className="text-muted d-block">{i.target}</small>}
                          </td>
                          <td>
                            <span className={`badge ${seloDaCategoria(i.category)}`}>
                              {RH.ROTULOS_CATEGORIA_VACINA[i.category as RH.CategoriaVacina] ?? i.category}
                            </span>
                          </td>
                          <td className="small">
                            {i.doses_total} dose(s)
                            {i.schedule ? ` — ${i.schedule}` : ''}
                            {i.dose_schedule_days && (
                              <span className="d-block text-muted">
                                calendário (dias desde a 1ª): {i.dose_schedule_days}
                                {i.dose_min_gap_days
                                  ? ` · mínimo desde a anterior: ${i.dose_min_gap_days}`
                                  : ''}
                                {i.dose_min_from_first_days
                                  ? ` · mínimo desde a 1ª: ${i.dose_min_from_first_days}`
                                  : ''}
                              </span>
                            )}
                            {i.serology_required === true && (i.serology ?? '').trim() !== '' && (
                              <span className="d-block text-muted">sorologia pós-vacinal obrigatória</span>
                            )}
                          </td>
                          <td className="small">
                            {i.booster_months ? `a cada ${i.booster_months} meses` : '—'}
                          </td>
                          <td className="text-end text-nowrap">
                            <Link
                              to={`/admin/rh/vacinas?editar=${i.id}`}
                              className="btn btn-outline-primary btn-action"
                              title="Editar"
                              aria-label={`Editar ${i.name}`}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </Link>{' '}
                            <button
                              type="button"
                              className="btn btn-outline-secondary btn-action"
                              title="Ativar/inativar"
                              aria-label={`${i.active ? 'Inativar' : 'Ativar'} ${i.name}`}
                              aria-pressed={i.active}
                              disabled={alternando}
                              onClick={() => void alternar(i.id)}
                            >
                              <i className={`bi bi-toggle-${i.active ? 'on' : 'off'}`} aria-hidden="true" />
                            </button>{' '}
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir ${i.name}`}
                              disabled={ocupado}
                              onClick={() =>
                                void fazer(
                                  () => api.excluir(`/rh/config/vacinas/${i.id}`, RH.MensagemResposta),
                                  `Excluir "${i.name}" do catálogo?`,
                                )
                              }
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                      {itens!.length === 0 && (
                        <tr>
                          <td colSpan={5} className="text-center text-muted py-4">
                            Nenhuma vacina no catálogo.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="col-lg-5">
          {itens && editarId > 0 && !editando && (
            <div className="alert alert-warning py-2 small" role="alert">
              {B.catalogoNaoEncontrada}
            </div>
          )}
          {itens ? (
            <FormularioDoCatalogo key={editando?.id ?? 0} editando={editando} />
          ) : (
            !lista.isError && <CarregandoNoCartao />
          )}
          <div className="small text-muted mt-2">
            Base: NR-32 (32.2.4.17), Calendário Nacional de Vacinação (PNI/MS) e Calendário SBIm ocupacional.
            Vacinas obrigatórias/PNI que valem para todos aparecem como <em>pendentes</em> até serem
            registradas.
          </div>
        </div>
      </div>
    </>
  );
}

function FormularioDoCatalogo({ editando }: { editando: RH.VacinaDoCatalogo | null }) {
  const [c, setC] = useState<Campos>(() => (editando ? camposDe(editando) : VAZIO));
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const nome = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editando) nome.current?.focus();
  }, [editando]);
  const texto = (k: keyof Campos) => (v: string) => setC((x) => ({ ...x, [k]: v }));

  async function gravar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    const corpo = {
      ...c,
      serology_required: c.serology_required ? '1' : '',
      applies_to_all: c.applies_to_all ? '1' : '',
    };
    try {
      const r = editando
        ? await api.put(`/rh/config/vacinas/${editando.id}`, RH.MensagemResposta, corpo)
        : await api.post('/rh/config/vacinas', RH.MensagemResposta, corpo);
      avisarRh(r.tipo, r.mensagem);
      await cliente.invalidateQueries({ queryKey: CHAVE.vacinas });
      if (editando) void navegar('/admin/rh/vacinas');
      else setC(VAZIO);
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  const id = (s: string) => `cat-${s}`;
  return (
    <div className="card border-0 shadow-sm">
      <h3 className="card-header bg-white fw-semibold h6 mb-0" id="cat-titulo">
        {editando ? 'Editar vacina' : 'Adicionar outra vacina'}
      </h3>
      <div className="card-body">
        <form aria-labelledby="cat-titulo" onSubmit={(e) => void gravar(e)}>
          <ErrosDoFormulario erro={erro} />
          <div className="mb-2">
            <label className="form-label small required" htmlFor={id('nome')}>
              Nome
            </label>
            <input
              id={id('nome')}
              ref={nome}
              className="form-control form-control-sm"
              required
              maxLength={120}
              value={c.name}
              onChange={(e) => texto('name')(e.target.value)}
            />
          </div>
          <div className="row g-2">
            <div className="col-7 mb-2">
              <label className="form-label small" htmlFor={id('categoria')}>
                Categoria
              </label>
              <select
                id={id('categoria')}
                className="form-select form-select-sm"
                value={c.category}
                onChange={(e) => texto('category')(e.target.value)}
              >
                {RH.CATEGORIAS_VACINA.map((k) => (
                  <option key={k} value={k}>
                    {RH.ROTULOS_CATEGORIA_VACINA[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-5 mb-2">
              <label className="form-label small" htmlFor={id('doses')}>
                Doses do esquema
              </label>
              <input
                id={id('doses')}
                type="number"
                className="form-control form-control-sm"
                min={1}
                max={10}
                value={c.doses_total}
                onChange={(e) => texto('doses_total')(e.target.value)}
              />
            </div>
          </div>
          <div className="mb-2">
            <label className="form-label small" htmlFor={id('alvo')}>
              Para quem
            </label>
            <input
              id={id('alvo')}
              className="form-control form-control-sm"
              maxLength={200}
              value={c.target}
              onChange={(e) => texto('target')(e.target.value)}
            />
          </div>
          <div className="mb-2">
            <label className="form-label small" htmlFor={id('esquema')}>
              Esquema (texto)
            </label>
            <input
              id={id('esquema')}
              className="form-control form-control-sm"
              maxLength={200}
              placeholder="ex.: 3 doses: 0, 1 e 6 meses"
              value={c.schedule}
              onChange={(e) => texto('schedule')(e.target.value)}
            />
          </div>
          <div className="row g-2">
            <div className="col-6 mb-2">
              <label className="form-label small" htmlFor={id('proxima')}>
                Próxima dose (dias)
              </label>
              <input
                id={id('proxima')}
                type="number"
                className="form-control form-control-sm"
                min={0}
                value={c.next_dose_days}
                onChange={(e) => texto('next_dose_days')(e.target.value)}
              />
            </div>
            <div className="col-6 mb-2">
              <label className="form-label small" htmlFor={id('reforco')}>
                Reforço / validade (meses)
              </label>
              <input
                id={id('reforco')}
                type="number"
                className="form-control form-control-sm"
                min={0}
                placeholder="vazio = sem reforço"
                value={c.booster_months}
                onChange={(e) => texto('booster_months')(e.target.value)}
              />
            </div>
          </div>
          <fieldset>
            <legend className="small fw-semibold mt-1 mb-0 fs-6">
              <span className="small">
                Calendário por dose (opcional, em dias; um número por dose, a 1ª posição é a 1ª dose)
              </span>
            </legend>
            <div className="row g-2">
              {(
                [
                  ['dose_schedule_days', 'Dia de cada dose, desde a 1ª', 'ex.: 0,30,180'],
                  ['dose_min_gap_days', 'Mínimo desde a anterior', 'ex.: 0,30,60'],
                  ['dose_min_from_first_days', 'Mínimo desde a 1ª', 'ex.: 0,30,120'],
                ] as const
              ).map(([k, rotulo, exemplo]) => (
                <div key={k} className="col-12 col-sm-4 mb-1">
                  <label className="form-label small" htmlFor={id(k)}>
                    {rotulo}
                  </label>
                  <input
                    id={id(k)}
                    className="form-control form-control-sm"
                    maxLength={100}
                    pattern="[0-9, ]*"
                    placeholder={exemplo}
                    aria-describedby="cat-calendario-ajuda"
                    value={c[k]}
                    onChange={(e) => texto(k)(e.target.value)}
                  />
                </div>
              ))}
            </div>
          </fieldset>
          <div className="form-text mb-2" id="cat-calendario-ajuda">
            A próxima dose vence no dia recomendado, nunca antes dos mínimos. Uma dose aplicada mais de{' '}
            {RH.MOTOR_VACINAS.folgaIntervaloMinimo} dias antes de um mínimo não conta e aparece como
            &quot;precisa ser repetida&quot;. Vazio = vale só o prazo único de &quot;Próxima dose
            (dias)&quot;. Meses do PNI/MS em dias: 1 mês = 30, 2 = 60, 4 = 120; para seguir as semanas do CDC,
            use 28, 56, 112.
          </div>
          <div className="mb-2">
            <label className="form-label small" htmlFor={id('regra')}>
              Regra de validade (texto)
            </label>
            <input
              id={id('regra')}
              className="form-control form-control-sm"
              maxLength={255}
              value={c.validity_rule}
              onChange={(e) => texto('validity_rule')(e.target.value)}
            />
          </div>
          <div className="mb-2">
            <label className="form-label small" htmlFor={id('sorologia')}>
              Sorologia associada
            </label>
            <input
              id={id('sorologia')}
              className="form-control form-control-sm"
              maxLength={120}
              placeholder="ex.: Anti-HBs"
              aria-describedby="cat-sorologia-ajuda"
              value={c.serology}
              onChange={(e) => texto('serology')(e.target.value)}
            />
            <div className="form-text" id="cat-sorologia-ajuda">
              Só vacina com sorologia associada aceita registro de sorologia, e só nela a sorologia muda a
              situação: reagente = em dia sem precisar das doses; não reagente = dose extra/novo esquema. Em
              branco, a sorologia não vale (ex.: influenza, COVID-19, dT).
            </div>
          </div>
          <div className="mb-2 form-check">
            <input
              className="form-check-input"
              type="checkbox"
              id="v_soro"
              checked={c.serology_required}
              onChange={(e) => setC((x) => ({ ...x, serology_required: e.target.checked }))}
            />
            <label className="form-check-label small" htmlFor="v_soro">
              Sorologia pós-vacinal obrigatória (vacina sem reforço): o esquema completo só fica em dia com a
              sorologia reagente; não reagente depois de 2 esquemas = não respondedor (suscetível)
            </label>
          </div>
          <div className="mb-2">
            <label className="form-label small" htmlFor={id('obs')}>
              Observações
            </label>
            <textarea
              id={id('obs')}
              className="form-control form-control-sm"
              rows={2}
              maxLength={2000}
              value={c.notes}
              onChange={(e) => texto('notes')(e.target.value)}
            />
          </div>
          <div className="row g-2 align-items-end">
            <div className="col-7 mb-2">
              <div className="form-check">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="v_all"
                  checked={c.applies_to_all}
                  onChange={(e) => setC((x) => ({ ...x, applies_to_all: e.target.checked }))}
                />
                <label className="form-check-label small" htmlFor="v_all">
                  Vale para todos (cobra de quem não tem)
                </label>
              </div>
            </div>
            <div className="col-5 mb-2">
              <label className="form-label small" htmlFor={id('ordem')}>
                Ordem
              </label>
              <input
                id={id('ordem')}
                type="number"
                className="form-control form-control-sm"
                value={c.sort_order}
                onChange={(e) => texto('sort_order')(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary btn-sm" disabled={ocupado} aria-busy={ocupado}>
            <i className="bi bi-check-lg me-1" aria-hidden="true" /> {editando ? 'Salvar' : 'Adicionar'}
          </button>
          {editando && (
            <Link to="/admin/rh/vacinas" className="btn btn-link btn-sm">
              Cancelar
            </Link>
          )}
        </form>
      </div>
    </div>
  );
}
