/**
 * Aniversariantes (RH13; docs/porte-rh-parte-c.md RHC78, RHC79): a lista do
 * mês (V/birthdays/index.php) e o cartaz A4 no papel timbrado (o print do
 * BirthdayPoster), aberto em nova aba como no PHP. A foto vem da rota
 * autenticada como data: (a CSP do app não deixa o <img> apontar para a
 * API); o cartaz, num <iframe> servido pela API com CSP própria.
 */
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { RH, type MeResposta } from '@unificar/shared';
import { api, PREFIXO_API } from '../../../api';
import { ComSessao } from '../../../componentes/ComSessao';
import { PaginaDeErro, SEM_PERMISSAO } from '../../../componentes/Estados';
import { Espaco, PaginaDoPapel } from '../../../componentes/PaginaDoPapel';
import { podeNo } from '../../../permissoes';
import { useTituloDaTela } from '../../../titulo';
import { CarregandoNoCartao, FalhaNoCartao, SemPermissao, textoDoErro, useRh } from '../comum';
import { Cabecalho, CHAVE_C, useImagemDaApi } from '../parteC';

function hojeSp(): { dia: number; mes: number; ano: number } {
  const [a, m, d] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' })
    .format(new Date())
    .split('-')
    .map(Number);
  return { dia: d!, mes: m!, ano: a! };
}

/** Mês 1..12 (inválido → o atual) e ano (vazio → o atual), como o BirthdayController. */
function filtroDa(params: URLSearchParams) {
  const h = hojeSp();
  const m = Number(params.get('mes') ?? '');
  const a = Number(params.get('ano') ?? '');
  const d = Number(params.get('departamento') ?? '');
  return {
    mes: Number.isInteger(m) && m >= 1 && m <= 12 ? m : h.mes,
    ano: Number.isInteger(a) && a > 0 ? a : h.ano,
    departamento: Number.isInteger(d) && d > 0 ? d : 0,
  };
}

function consultaDo(f: { mes: number; ano: number; departamento: number }): string {
  const q = new URLSearchParams({ mes: String(f.mes), ano: String(f.ano) });
  if (f.departamento) q.set('departamento', String(f.departamento));
  return q.toString();
}

function Foto({ id, temFoto }: { id: number; temFoto: boolean }) {
  const img = useImagemDaApi(`/rh/aniversariantes/${id}/foto`, temFoto);
  if (img) return <img src={img} className="employee-photo-lg mb-2" alt="" />;
  return (
    <div className="employee-photo-lg bg-light d-flex align-items-center justify-content-center mx-auto mb-2">
      <i className="bi bi-person fs-1 text-muted" aria-hidden="true" />
    </div>
  );
}

export function Aniversariantes() {
  const { pode } = useRh();
  useTituloDaTela('Aniversariantes');
  const [params, setParams] = useSearchParams();
  const f = filtroDa(params);
  const consulta = useQuery({
    queryKey: [...CHAVE_C.aniversariantes, f.mes, f.ano, f.departamento],
    queryFn: () => api.get(`/rh/aniversariantes?${consultaDo(f)}`, RH.ListaAniversariantes),
    enabled: pode('birthdays.view'),
  });
  const [mes, setMes] = useState(String(f.mes));
  const [ano, setAno] = useState(String(f.ano));
  const [departamento, setDepartamento] = useState(f.departamento ? String(f.departamento) : '');
  if (!pode('birthdays.view')) return <SemPermissao />;
  const d = consulta.data;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = new URLSearchParams({ mes, ano });
    if (departamento) q.set('departamento', departamento);
    setParams(q);
  }

  return (
    <>
      <Cabecalho icone="bi-gift" titulo="Aniversariantes">
        {pode('birthdays.export') && (
          <Link
            to={`/rh/aniversariantes/cartaz?${consultaDo(f)}`}
            target="_blank"
            className="btn btn-primary btn-sm"
          >
            <i className="bi bi-printer me-1" aria-hidden="true" /> Exportar A4 (imprimir/PDF)
          </Link>
        )}
        {pode('birthdays.configure') && (
          <Link
            to="/admin/rh/aniversariantes"
            className="btn btn-outline-secondary btn-sm"
            title="Personalizar o layout do cartaz A4"
          >
            <i className="bi bi-sliders me-1" aria-hidden="true" /> Layout do A4
          </Link>
        )}
      </Cabecalho>
      <div className="filter-panel">
        <form className="row g-2 align-items-end" onSubmit={filtrar} aria-label="Filtrar aniversariantes">
          <div className="col-md-3">
            <label className="form-label" htmlFor="aniv-mes">
              Mês
            </label>
            <select
              id="aniv-mes"
              className="form-select form-select-sm"
              value={mes}
              onChange={(e) => setMes(e.target.value)}
            >
              {RH.MESES_RH.slice(1).map((nome, i) => (
                <option key={nome} value={i + 1}>
                  {nome}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="aniv-ano">
              Ano (idade / cartaz)
            </label>
            <input
              id="aniv-ano"
              type="number"
              className="form-control form-control-sm"
              min={2000}
              max={2100}
              value={ano}
              onChange={(e) => setAno(e.target.value)}
            />
          </div>
          <div className="col-md-3">
            <label className="form-label" htmlFor="aniv-departamento">
              Departamento
            </label>
            <select
              id="aniv-departamento"
              className="form-select form-select-sm"
              value={departamento}
              onChange={(e) => setDepartamento(e.target.value)}
            >
              <option value="">Todos</option>
              {(d?.departamentos ?? []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <button type="submit" className="btn btn-primary btn-sm">
              <i className="bi bi-search me-1" aria-hidden="true" />
              Filtrar
            </button>
          </div>
        </form>
      </div>
      <section className="card border-0 shadow-sm" aria-labelledby="aniv-titulo">
        <div className="card-header bg-white fw-semibold">
          <h2 className="h6 mb-0 fw-semibold d-inline" id="aniv-titulo">
            <i className="bi bi-cake2 me-1" aria-hidden="true" /> Aniversariantes de{' '}
            {d?.nomeDoMes ?? RH.MESES_RH[f.mes]}
          </h2>
          {d && (
            <span className="badge bg-primary ms-2" aria-label={`${d.itens.length} aniversariante(s)`}>
              {d.itens.length}
            </span>
          )}
        </div>
        <div className="card-body">
          {consulta.isPending ? (
            <CarregandoNoCartao />
          ) : consulta.isError || !d ? (
            <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />
          ) : d.itens.length === 0 ? (
            <p className="text-muted text-center py-4 mb-0">Nenhum aniversariante neste mês.</p>
          ) : (
            <div className="row g-3">
              {d.itens.map((b) => {
                const hoje = b.dia === d.hoje.dia && d.mes === d.hoje.mes;
                return (
                  <div className="col-md-4 col-lg-3" key={b.id}>
                    <article
                      className={`card h-100 ${hoje ? 'border-warning' : 'border-0'} shadow-sm`}
                      aria-label={b.nome}
                    >
                      <div className="card-body text-center py-3">
                        {hoje && <span className="badge bg-warning text-dark mb-2">Hoje!</span>}
                        <Foto id={b.id} temFoto={b.foto} />
                        <h3 className="h6 fw-bold mb-0">{b.nome}</h3>
                        <small className="text-muted">{b.departamento ?? ''}</small>
                        <div className="mt-2">
                          <span className="badge bg-light text-dark">
                            {String(b.dia).padStart(2, '0')}/{String(d.mes).padStart(2, '0')} — {b.idade} anos
                          </span>
                        </div>
                      </div>
                    </article>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </>
  );
}

/** O cartaz A4 em tela cheia (nova aba), com a barra "Imprimir / Salvar em PDF" e "Voltar". */
export function CartazDeAniversariantes() {
  return <ComSessao titulo="Aniversariantes">{(me) => <PortaDoCartaz me={me} />}</ComSessao>;
}

const ROTULO_IMPRIMIR = 'Imprimir / Salvar em PDF';

function PortaDoCartaz({ me }: { me: MeResposta }) {
  const pode = podeNo(me, 'rh');
  if (me.modulosDesativados.includes('rh'))
    return <PaginaDeErro status={404} mensagem="Módulo não encontrado ou desativado." />;
  if (!pode('birthdays.view') || !pode('birthdays.export'))
    return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  return <Cartaz />;
}

function Cartaz() {
  const [params] = useSearchParams();
  const f = filtroDa(params);
  const pdf = params.get('pdf') === '1';
  useTituloDaTela(`Aniversariantes de ${RH.MESES_RH[f.mes]}/${f.ano}`);
  return (
    <PaginaDoPapel
      src={`${PREFIXO_API}/rh/aniversariantes/cartaz?${consultaDo(f)}`}
      titulo={`Aniversariantes de ${RH.MESES_RH[f.mes]}/${f.ano}`}
      autoImprimir={pdf}
      rotuloImprimir={ROTULO_IMPRIMIR}
      barra={(imprimir) => (
        <>
          <strong>
            Aniversariantes de {RH.MESES_RH[f.mes]}/{f.ano}
          </strong>
          <Espaco />
          <button type="button" onClick={imprimir}>
            {ROTULO_IMPRIMIR}
          </button>
          <Link to={`/rh/aniversariantes?${consultaDo(f)}`}>Voltar</Link>
        </>
      )}
    />
  );
}
