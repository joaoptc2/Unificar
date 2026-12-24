/**
 * Lista de pacientes — E/pages/pacientes.php (EF31-EF36): filtros, 25 por
 * página, "Anterior · p / N · Próxima", a linha inteira abre a ficha.
 *
 * Diferenças deliberadas (docs/porte-enfermagem.md §5):
 * - XE3/PE4: a busca por nome, o procedimento e o médico NUNCA vão para a
 *   URL. A consulta é um POST com o filtro no corpo; a URL leva só status,
 *   alerta, prótese, retorno, mês, ano, "todas" e a página (voltar e
 *   recarregar repetem esses), e o texto fica na memória da tela
 *   (filtros.ts).
 * - XE2/PE1: sem mês, a lista mostra a janela de vigilância; "Todas as
 *   datas" mostra as antigas.
 * - XE13: os filtros que os cartões do painel põem (status=fila,
 *   retorno=vencido) aparecem no formulário e podem ser tirados.
 * - web2-02: outra pessoa que entra neste navegador com a lista aberta não
 *   herda a busca: a lista remonta vazia (key da pessoa) e a consulta com o
 *   texto da anterior não sai. A lista não se relê sozinha ao voltar para a
 *   aba: relê depois que o /me confere quem está na sessão.
 * - web2-04: filtrar não recria o formulário (o foco fica no controle usado)
 *   e o resultado é anunciado ("N pacientes encontrados").
 */
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Enfermagem } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { OUTRA_PESSOA, useMe } from '../../consultas';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, Exige, M, SeloAlerta, SeloStatus, dataBr, hojeSP, nomeDoMes, useEnfermagem } from './comum';
import {
  FILTROS_DE_TEXTO_VAZIOS,
  filtrosValemPara,
  guardarFiltrosDeTexto,
  lerFiltrosDeTexto,
  pedeSemBusca,
  type FiltrosDeTexto,
} from './filtros';

/** Os filtros que vão na URL (sem texto livre, XE3). */
interface FiltrosDaUrl {
  status: string;
  alerta: string;
  protese: string;
  retorno: string;
  mes: string;
  ano: string;
  todas: boolean;
  pagina: string;
}

function lerDaUrl(params: URLSearchParams): FiltrosDaUrl {
  return {
    status: params.get('status') ?? '',
    alerta: params.get('alerta') ?? '',
    protese: params.get('protese') ?? '',
    retorno: params.get('retorno') ?? '',
    mes: params.get('mes') ?? '',
    ano: params.get('ano') ?? '',
    todas: params.get('todas') === '1',
    pagina: params.get('p') ?? '1',
  };
}

/** A URL da lista com os filtros não vazios (o $qbase do PHP, sem q/proc/medico). */
function urlDe(f: FiltrosDaUrl): string {
  const q = new URLSearchParams();
  if (f.status) q.set('status', f.status);
  if (f.alerta) q.set('alerta', f.alerta);
  if (f.protese) q.set('protese', f.protese);
  if (f.retorno) q.set('retorno', f.retorno);
  if (f.mes) q.set('mes', f.mes);
  if (f.ano) q.set('ano', f.ano);
  if (f.todas) q.set('todas', '1');
  if (f.pagina && f.pagina !== '1') q.set('p', f.pagina);
  const s = q.toString();
  return `/enfermagem/pacientes${s ? `?${s}` : ''}`;
}

export function Pacientes() {
  return (
    <Exige chave="ccih.view">
      <ListaDaPessoa />
    </Exige>
  );
}

/** web2-02: outra pessoa na mesma aba é outra lista (a busca da anterior não fica no campo). */
function ListaDaPessoa() {
  const { me } = useEnfermagem();
  return <ListaDePacientes key={me.usuario.id} />;
}

/** "N pacientes encontrados" para a região viva (web2-04). */
function totalEncontrado(total: number): string {
  if (total === 0) return 'Nenhum paciente encontrado';
  const n = total.toLocaleString('pt-BR');
  return total === 1 ? '1 paciente encontrado' : `${n} pacientes encontrados`;
}

function ListaDePacientes() {
  const { pode, me } = useEnfermagem();
  useTituloDaTela('Pacientes');
  const [params] = useSearchParams();
  const estadoDaNavegacao: unknown = useLocation().state;
  const navegar = useNavigate();
  const daUrl = lerDaUrl(params);
  // PE4: o texto vem da memória da tela (nunca da URL). Os cartões do painel
  // abrem a lista sem a busca guardada (SEM_BUSCA, XE13): ela é esquecida.
  const [texto, setTexto] = useState<FiltrosDeTexto>(() => {
    if (!pedeSemBusca(estadoDaNavegacao)) return lerFiltrosDeTexto(me.usuario.id);
    guardarFiltrosDeTexto(me.usuario.id, FILTROS_DE_TEXTO_VAZIOS);
    return FILTROS_DE_TEXTO_VAZIOS;
  });
  // Cada "Filtrar"/"Limpar" recria o formulário com o que foi aplicado.
  const [versaoDoFormulario, setVersaoDoFormulario] = useState(0);

  const corpo: Enfermagem.FiltroCirurgiasEntrada = {
    busca: texto.busca,
    procedimento: texto.procedimento,
    medico: texto.medico,
    status: daUrl.status,
    alerta: daUrl.alerta,
    protese: daUrl.protese,
    retorno: daUrl.retorno,
    mes: daUrl.mes,
    ano: daUrl.ano,
    todasAsDatas: daUrl.todas,
    pagina: daUrl.pagina,
  };
  const lista = useQuery({
    queryKey: [...CHAVE, 'consulta', corpo],
    queryFn: ({ signal }): Promise<Enfermagem.ListaCirurgiasResposta> => {
      // web2-02: a busca foi esquecida porque outra pessoa entrou neste
      // navegador; a consulta com o texto da anterior não sai (a lista remonta).
      const temTexto = corpo.busca !== '' || corpo.procedimento !== '' || corpo.medico !== '';
      if (temTexto && !filtrosValemPara(me.usuario.id)) {
        return Promise.reject(new ErroDaApi(409, OUTRA_PESSOA, 'Outra pessoa entrou neste navegador.'));
      }
      return api.post('/enfermagem/cirurgias/consulta', Enfermagem.ListaCirurgiasResposta, corpo, signal);
    },
    placeholderData: keepPreviousData,
    // Voltar para a aba relê a lista só depois de o /me conferir a sessão (abaixo).
    refetchOnWindowFocus: false,
  });
  const sessaoConferidaEm = useMe().dataUpdatedAt;
  const conferidaAntes = useRef(sessaoConferidaEm);
  const { refetch: reler } = lista;
  useEffect(() => {
    if (conferidaAntes.current === sessaoConferidaEm) return;
    conferidaAntes.current = sessaoConferidaEm;
    void reler();
  }, [sessaoConferidaEm, reler]);
  const opcoes = useQuery({
    queryKey: [...CHAVE, 'opcoes'],
    queryFn: () => api.get('/enfermagem/opcoes', Enfermagem.OpcoesResposta),
    staleTime: 60_000,
  });

  function aplicar(novoTexto: FiltrosDeTexto, novaUrl: FiltrosDaUrl) {
    guardarFiltrosDeTexto(me.usuario.id, novoTexto);
    setTexto(novoTexto);
    setVersaoDoFormulario((v) => v + 1);
    void navegar(urlDe(novaUrl));
  }

  const total = lista.data?.paginacao.total;
  const anuncio =
    lista.data && !lista.isPlaceholderData && !lista.isError
      ? totalEncontrado(lista.data.paginacao.total)
      : '';

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-telephone me-2" aria-hidden="true" />
          Pacientes {total !== undefined && <span className="text-muted fs-6">({total})</span>}
        </h1>
        {pode('ccih.manage') && (
          <Link className="btn btn-primary btn-sm" to="/enfermagem/cirurgias/nova">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" />
            Nova cirurgia
          </Link>
        )}
      </div>

      {/* web2-04: o resultado de cada filtro, para quem usa leitor de tela. */}
      <p className="visually-hidden" role="status" data-teste="resultado-da-lista">
        {anuncio}
      </p>

      <FormularioDeFiltros
        // Voltar/avançar do navegador muda a URL e cada "Filtrar"/"Limpar" muda a
        // versão: o formulário passa a mostrar o que foi aplicado, sem ser recriado.
        origem={`${versaoDoFormulario}:${params.toString()}`}
        texto={texto}
        daUrl={daUrl}
        opcoes={opcoes.data}
        aplicar={aplicar}
      />

      {lista.data?.janela && (
        <p className="small text-muted mb-2" data-teste="nota-janela">
          <i className="bi bi-calendar-range me-1" aria-hidden="true" />
          {M.notaJanelaLista(dataBr(lista.data.janela.desde))}{' '}
          <button
            type="button"
            className="btn btn-link btn-sm p-0 align-baseline"
            onClick={() => {
              // A nota (e o botão) some com "todas as datas": o foco vai para a chave do formulário.
              document.getElementById('enf-f-todas')?.focus();
              aplicar(texto, { ...daUrl, todas: true, pagina: '1' });
            }}
          >
            Todas as datas
          </button>
        </p>
      )}

      <div
        className={`card${lista.isPlaceholderData ? ' enf-atualizando' : ''}`}
        aria-busy={lista.isFetching}
      >
        {lista.isPending ? (
          <div className="card-body">
            <div className="d-flex align-items-center gap-2 text-muted" role="status">
              <span className="spinner-border spinner-border-sm" aria-hidden="true" />
              <span>Carregando…</span>
            </div>
          </div>
        ) : lista.isError ? (
          <div className="card-body text-center text-danger py-4" role="alert">
            <i className="bi bi-exclamation-triangle fs-3 d-block mb-2" aria-hidden="true" />
            {lista.error instanceof ErroDaApi
              ? lista.error.message
              : 'Não foi possível carregar a lista.'}{' '}
            <button type="button" className="btn btn-link btn-sm" onClick={() => void lista.refetch()}>
              Tentar de novo
            </button>
          </div>
        ) : (
          <TabelaDePacientes itens={lista.data.itens} />
        )}
      </div>

      {lista.data && (
        <Paginacao
          pagina={lista.data.paginacao.pagina}
          paginas={lista.data.paginacao.paginas}
          irPara={(p) => void navegar(urlDe({ ...daUrl, pagina: String(p) }))}
          href={(p) => urlDe({ ...daUrl, pagina: String(p) })}
        />
      )}
    </>
  );
}

function FormularioDeFiltros({
  origem,
  texto,
  daUrl,
  opcoes,
  aplicar,
}: {
  /** Muda quando o que vale mudou (filtro aplicado, voltar/avançar): os campos mostram o aplicado. */
  origem: string;
  texto: FiltrosDeTexto;
  daUrl: FiltrosDaUrl;
  opcoes: Enfermagem.OpcoesResposta | undefined;
  aplicar: (texto: FiltrosDeTexto, url: FiltrosDaUrl) => void;
}) {
  const [busca, setBusca] = useState(texto.busca);
  const [procedimento, setProcedimento] = useState(texto.procedimento);
  const [medico, setMedico] = useState(texto.medico);
  const [status, setStatus] = useState(daUrl.status);
  const [alerta, setAlerta] = useState(daUrl.alerta);
  const [protese, setProtese] = useState(daUrl.protese);
  const [mes, setMes] = useState(daUrl.mes);
  const [ano, setAno] = useState(daUrl.ano);
  const [todas, setTodas] = useState(daUrl.todas);
  // web2-04: antes o formulário era recriado (key) a cada filtro e o foco caía
  // no <body>; agora só os valores acompanham o que foi aplicado.
  const [origemMostrada, setOrigemMostrada] = useState(origem);
  if (origemMostrada !== origem) {
    setOrigemMostrada(origem);
    setBusca(texto.busca);
    setProcedimento(texto.procedimento);
    setMedico(texto.medico);
    setStatus(daUrl.status);
    setAlerta(daUrl.alerta);
    setProtese(daUrl.protese);
    setMes(daUrl.mes);
    setAno(daUrl.ano);
    setTodas(daUrl.todas);
  }
  // O filtro do cartão "Retornos vencidos" (XE13) só sai pelo X do selo, que o tira na hora (web1-04).
  const retorno = daUrl.retorno;
  const anoAtual = Number(hojeSP().slice(0, 4));
  const procedimentos = opcoes?.procedimentos.map((p) => p.nome) ?? [];
  const medicos = opcoes?.medicos ?? [];

  function filtrar(e: FormEvent) {
    e.preventDefault();
    aplicar(
      { busca: busca.trim(), procedimento, medico },
      { status, alerta, protese, retorno, mes, ano: ano.trim(), todas, pagina: '1' },
    );
  }

  function limpar(e: MouseEvent) {
    e.preventDefault();
    aplicar(
      { busca: '', procedimento: '', medico: '' },
      { status: '', alerta: '', protese: '', retorno: '', mes: '', ano: '', todas: false, pagina: '1' },
    );
  }

  return (
    <form className="card card-body mb-3" role="search" aria-label="Filtros" onSubmit={filtrar}>
      <div className="row g-2 align-items-end">
        <div className="col-12 col-md-4">
          <label className="form-label small mb-1" htmlFor="enf-f-busca">
            Buscar
          </label>
          <input
            id="enf-f-busca"
            className="form-control form-control-sm"
            value={busca}
            placeholder="Nome, médico ou celular"
            autoComplete="off"
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <div className="col-6 col-md-2">
          <label className="form-label small mb-1" htmlFor="enf-f-status">
            Status
          </label>
          <select
            id="enf-f-status"
            className="form-select form-select-sm"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">Todos</option>
            {Enfermagem.CHAVES_STATUS.map((k) => (
              <option key={k} value={k}>
                {Enfermagem.SELOS_STATUS[k].rotulo}
              </option>
            ))}
            {/* XE13: o "Ver todas" da fila do painel (ligar + em andamento). */}
            {daUrl.status === 'fila' && <option value="fila">{M.filtroFila}</option>}
          </select>
        </div>
        <div className="col-6 col-md-2">
          <label className="form-label small mb-1" htmlFor="enf-f-alerta">
            Alerta
          </label>
          <select
            id="enf-f-alerta"
            className="form-select form-select-sm"
            value={alerta}
            onChange={(e) => setAlerta(e.target.value)}
          >
            <option value="">Todos</option>
            <option value="vermelho">Avisar CCIH</option>
            <option value="amarelo">Observar</option>
            <option value="verde">Sem queixas</option>
          </select>
        </div>
        <div className="col-6 col-md-2">
          <label className="form-label small mb-1" htmlFor="enf-f-protese">
            Prótese
          </label>
          <select
            id="enf-f-protese"
            className="form-select form-select-sm"
            value={protese}
            onChange={(e) => setProtese(e.target.value)}
          >
            <option value="">Todas</option>
            <option value="1">Com prótese</option>
            <option value="0">Sem prótese</option>
          </select>
        </div>
        <div className="col-6 col-md-2">
          <span className="form-label small mb-1 d-block" id="enf-f-mes-rotulo">
            Mês da cirurgia
          </span>
          <div className="input-group input-group-sm" role="group" aria-labelledby="enf-f-mes-rotulo">
            <select
              className="form-select"
              aria-label="Mês"
              value={mes}
              onChange={(e) => setMes(e.target.value)}
            >
              <option value="">—</option>
              {Enfermagem.MESES.map((_, i) => (
                <option key={i} value={String(i + 1)}>
                  {nomeDoMes(i + 1)}
                </option>
              ))}
            </select>
            <input
              type="number"
              className="form-control enf-campo-ano"
              aria-label="Ano"
              placeholder={String(anoAtual)}
              min={Enfermagem.ANO_MINIMO}
              max={anoAtual + 1}
              value={ano}
              onChange={(e) => setAno(e.target.value)}
            />
          </div>
        </div>
        <div className="col-12 col-md-4">
          <label className="form-label small mb-1" htmlFor="enf-f-proc">
            Procedimento
          </label>
          <select
            id="enf-f-proc"
            className="form-select form-select-sm"
            value={procedimento}
            onChange={(e) => setProcedimento(e.target.value)}
          >
            <option value="">Todos</option>
            {procedimentos.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
            {procedimento !== '' && opcoes && !procedimentos.includes(procedimento) && (
              <option value={procedimento}>{procedimento}</option>
            )}
          </select>
        </div>
        <div className="col-8 col-md-4">
          <label className="form-label small mb-1" htmlFor="enf-f-medico">
            Médico
          </label>
          {opcoes?.medicosCortados ? (
            // seg2-01 (XE23): com mais nomes que o teto, o menu não cabe todos;
            // o filtro vira texto (o nome exato, sem caixa nem acento, como o
            // menu) com as sugestões que vieram.
            <>
              <input
                id="enf-f-medico"
                className="form-control form-control-sm"
                list="enf-f-medicos"
                maxLength={Enfermagem.TAMANHOS.medico}
                autoComplete="off"
                placeholder="Todos"
                aria-describedby="enf-f-medico-ajuda"
                value={medico}
                onChange={(e) => setMedico(e.target.value)}
              />
              <datalist id="enf-f-medicos">
                {medicos.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <div id="enf-f-medico-ajuda" className="form-text">
                Digite o nome do médico (vazio: todos).
              </div>
            </>
          ) : (
            <select
              id="enf-f-medico"
              className="form-select form-select-sm"
              value={medico}
              onChange={(e) => setMedico(e.target.value)}
            >
              <option value="">Todos</option>
              {medicos.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              {medico !== '' && opcoes && !medicos.includes(medico) && (
                <option value={medico}>{medico}</option>
              )}
            </select>
          )}
        </div>
        <div className="col-4 col-md-4 d-flex flex-wrap gap-2">
          <button type="submit" className="btn btn-outline-primary btn-sm">
            <i className="bi bi-funnel me-1" aria-hidden="true" />
            Filtrar
          </button>
          <Link className="btn btn-outline-secondary btn-sm" to="/enfermagem/pacientes" onClick={limpar}>
            Limpar
          </Link>
        </div>
        <div className="col-12 d-flex flex-wrap align-items-center gap-3">
          {/* XE2/PE1: sem mês, a janela de vigilância; marcado, todas as datas. */}
          <div className="form-check form-switch mb-0">
            <input
              className="form-check-input"
              type="checkbox"
              role="switch"
              id="enf-f-todas"
              checked={todas}
              onChange={(e) => setTodas(e.target.checked)}
            />
            <label className="form-check-label small" htmlFor="enf-f-todas">
              Todas as datas
            </label>
          </div>
          {retorno === 'vencido' && (
            <span className="badge text-bg-dark d-inline-flex align-items-center gap-1">
              {M.filtroRetornoVencido}
              <button
                type="button"
                className="btn-close btn-close-white enf-fechar-selo"
                aria-label={`Tirar o filtro: ${M.filtroRetornoVencido}`}
                // web1-04: o X tira o filtro na hora (URL, consulta e contagem), como promete o
                // nome; antes só escondia o selo e o filtro continuava valendo até "Filtrar".
                onClick={() => {
                  // web2-04: o selo some com o filtro; o foco vai para a chave ao lado.
                  document.getElementById('enf-f-todas')?.focus();
                  aplicar(texto, { ...daUrl, retorno: '', pagina: '1' });
                }}
              />
            </span>
          )}
        </div>
      </div>
    </form>
  );
}

function TabelaDePacientes({ itens }: { itens: Enfermagem.ItemListaCirurgias[] }) {
  const navegar = useNavigate();
  return (
    <div className="table-responsive">
      <table className="table table-hover align-middle mb-0">
        <thead className="table-light">
          <tr>
            <th scope="col">Paciente</th>
            <th scope="col" className="d-none d-md-table-cell">
              Cirurgia
            </th>
            <th scope="col" className="d-none d-lg-table-cell">
              Procedimento
            </th>
            <th scope="col">Status</th>
            <th scope="col">Alerta</th>
          </tr>
        </thead>
        <tbody>
          {itens.length === 0 ? (
            <tr>
              <td colSpan={5} className="text-center text-muted py-4">
                {M.listaVazia}
              </td>
            </tr>
          ) : (
            itens.map((c) => {
              const url = `/enfermagem/cirurgias/${c.id}`;
              return (
                // A linha inteira abre a ficha com o mouse (o onclick do PHP); pelo
                // teclado e pelo leitor de tela, o link do nome.
                <tr key={c.id} className="enf-linha-clicavel" onClick={() => void navegar(url)}>
                  <td>
                    <Link
                      to={url}
                      className="fw-semibold text-decoration-none"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {c.paciente}
                    </Link>
                    {c.protese && (
                      <>
                        <i
                          className="bi bi-shield-plus text-primary ms-1"
                          title="Prótese — 90 dias"
                          aria-hidden="true"
                        />
                        <span className="visually-hidden">Prótese — 90 dias</span>
                      </>
                    )}
                    <div className="small text-muted d-md-none">
                      {dataBr(c.dataCirurgia)} · {c.medico}
                    </div>
                  </td>
                  <td className="d-none d-md-table-cell">
                    {dataBr(c.dataCirurgia)}
                    <div className="small text-muted">{c.medico}</div>
                  </td>
                  <td className="d-none d-lg-table-cell small">{c.procedimento}</td>
                  <td>
                    <SeloStatus status={c.status} />
                  </td>
                  <td>
                    <SeloAlerta alerta={c.alerta} />
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

/** "Anterior · p / N · Próxima" (pacientes.php:189-195), só com mais de uma página. */
function Paginacao({
  pagina,
  paginas,
  irPara,
  href,
}: {
  pagina: number;
  paginas: number;
  irPara: (p: number) => void;
  href: (p: number) => string;
}) {
  if (paginas <= 1) return null;
  const item = (p: number, texto: string, inativo: boolean) => (
    <li className={`page-item${inativo ? ' disabled' : ''}`}>
      {inativo ? (
        <span className="page-link">{texto}</span>
      ) : (
        <Link
          className="page-link"
          to={href(p)}
          onClick={(e) => {
            e.preventDefault();
            irPara(p);
          }}
        >
          {texto}
        </Link>
      )}
    </li>
  );
  return (
    <nav className="mt-3" aria-label="Páginas da lista">
      <ul className="pagination pagination-sm justify-content-center mb-0">
        {item(pagina - 1, 'Anterior', pagina <= 1)}
        <li className="page-item disabled">
          <span className="page-link" aria-current="page">
            {pagina} / {paginas}
          </span>
        </li>
        {item(pagina + 1, 'Próxima', pagina >= paginas)}
      </ul>
    </nav>
  );
}
