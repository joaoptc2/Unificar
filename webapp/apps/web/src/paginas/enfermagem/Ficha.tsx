/**
 * Ficha da cirurgia — E/pages/paciente.php (EF37-EF55): identificação,
 * tentativas de ligação, questionário de 30 dias, retornos de 60/90 (só com
 * prótese), avaliação da CCIH e exclusão. Status, alerta e selos vêm
 * calculados pela API (EF16); depois de cada gravação a ficha é relida
 * inteira (status, alerta e tentativas mudam juntos).
 *
 * Como o PHP: o aviso da gravação aparece no topo e a página volta ao começo;
 * os botões e campos que a pessoa não pode usar ficam escondidos ou
 * desabilitados (EF41-EF45). Diferenças (docs/porte-enfermagem.md §3.1, §5):
 * - cada botão fica desabilitado enquanto o pedido está em andamento (o
 *   duplo clique do PHP gravava duas tentativas);
 * - erro (validação, rede que caiu) mostra a mensagem e NÃO apaga o que foi
 *   digitado, nem repete o pedido sozinho;
 * - XE5/PE5: a aba do navegador diz "Ficha da cirurgia", nunca o nome;
 * - XE4/PE3: excluir pede para digitar EXCLUIR, num diálogo que diz quantas
 *   ligações saem junto.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Enfermagem } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { Janela } from '../../componentes/Janela';
import { AVISO_ALTERACOES_DA_TELA, registrarAlteracoes } from '../../sessao';
import { useTituloDaTela } from '../../titulo';
import {
  avisarERolar,
  CHAVE,
  Exige,
  M,
  SeloAlerta,
  SeloStatus,
  dataBr,
  useEnfermagem,
  useTravaDeEnvio,
} from './comum';

type Ficha = Enfermagem.FichaResposta;

/** Sim/Não/vazio do select (o $selNota do PHP): só 1 e 0 aparecem marcados. */
function simNao(v: number | null): string {
  return v === 1 ? '1' : v === 0 ? '0' : '';
}

/** Valor de uma lista só se for conhecido (o `=== $k` do PHP); senão, o "—". */
function daLista(v: string | null, opcoes: readonly (readonly [string, string])[]): string {
  return v !== null && opcoes.some(([k]) => k === v) ? v : '';
}

/**
 * Data gravada como valor de <input type=date>: a que não existe no
 * calendário (zerada, mês ou dia 00) vira vazio, como o navegador faz.
 */
function dataDoCampo(v: string | null): string {
  const m = v === null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m === null) return '';
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  const existe =
    ano >= 1000 && d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
  return existe ? m[0] : '';
}

function mensagemDoErro(e: unknown): string {
  return e instanceof ErroDaApi ? e.message : 'Não foi possível gravar. Tente novamente.';
}

export function Ficha() {
  return (
    <Exige chave="ccih.view">
      <FichaDaCirurgia />
    </Exige>
  );
}

function FichaDaCirurgia() {
  const { id = '' } = useParams();
  useTituloDaTela(Enfermagem.TITULO_FICHA);
  // web1-01: a ficha é lida quando abre e depois de cada gravação, nunca
  // sozinha (voltar para a aba, inclusive do discador do tel:, ou a rede que
  // volta). Antes, uma releitura que falhava (sessão encerrada, 502 com o
  // Node reiniciando) trocava a ficha pela página de erro e o questionário
  // digitado sumia; o PHP não relê nada sozinho. Como os Documentos e a Intranet.
  const ficha = useQuery({
    queryKey: [...CHAVE, 'ficha', id],
    queryFn: () => api.get(`/enfermagem/cirurgias/${encodeURIComponent(id)}`, Enfermagem.FichaResposta),
    refetchOnMount: 'always',
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // Depois de cada gravação certa, os formulários recomeçam com o que ficou gravado.
  const [versao, setVersao] = useState(0);
  // web2-05: gravou, mas a releitura da ficha falhou — a tela não pode
  // recomeçar com os dados de antes como se estivessem certos.
  const [desatualizada, setDesatualizada] = useState(false);
  const [recarregarFalhou, setRecarregarFalhou] = useState(false);
  const aposGravar: AposGravar = (relida) => {
    setRecarregarFalhou(false);
    if (!relida) {
      setDesatualizada(true);
      return;
    }
    setDesatualizada(false);
    setVersao((v) => v + 1);
  };
  async function recarregar() {
    const r = await ficha.refetch();
    if (r.status === 'success') aposGravar(true);
    else setRecarregarFalhou(true);
  }

  // Com a ficha na tela, uma releitura que falha (a da gravação) não a tira:
  // a página de erro só quando não há o que mostrar.
  if (ficha.data === undefined)
    return ficha.isError ? <FalhaAoCarregar erro={ficha.error} /> : <Carregando />;
  return (
    <>
      {desatualizada && (
        <div
          className="alert alert-warning d-flex flex-wrap align-items-center gap-2"
          role="alert"
          data-teste="ficha-desatualizada"
        >
          <i className="bi bi-exclamation-triangle fs-5" aria-hidden="true" />
          <div className="flex-grow-1">
            <strong>{M.fichaDesatualizada}</strong> {M.fichaDesatualizadaDetalhe}
            {recarregarFalhou && <> {M.fichaAindaDesatualizada}</>}
          </div>
          <button
            type="button"
            className="btn btn-sm btn-warning"
            disabled={ficha.isFetching}
            onClick={() => void recarregar()}
          >
            <i className="bi bi-arrow-clockwise me-1" aria-hidden="true" />
            Recarregar
          </button>
        </div>
      )}
      <ConteudoDaFicha key={versao} dados={ficha.data} recomecar={aposGravar} desatualizada={desatualizada} />
    </>
  );
}

/** Depois de gravar: `relida` diz se a ficha foi lida de novo (senão, a tela avisa e espera "Recarregar"). */
type AposGravar = (relida: boolean) => void;

/** Grava, mostra o aviso, relê a ficha e recomeça os formulários (o redirect do PHP). */
function useGravar(recomecar: AposGravar) {
  const { id = '' } = useParams();
  const cliente = useQueryClient();
  const trava = useTravaDeEnvio();
  const mutacao = useMutation({
    mutationFn: (pedido: () => Promise<Enfermagem.MensagemResposta>) => pedido(),
    onSuccess: async (r) => {
      const chaveDaFicha = [...CHAVE, 'ficha', id];
      const antes = cliente.getQueryState(chaveDaFicha)?.dataUpdatedAt;
      // Relê (com as repetições da falha passageira) e só então confere: a
      // invalidação não lança quando a releitura falha (web2-05).
      await cliente.invalidateQueries({ queryKey: CHAVE });
      const depois = cliente.getQueryState(chaveDaFicha);
      const relida = depois?.status === 'success' && depois.dataUpdatedAt !== antes;
      avisarERolar(r.tipo, r.mensagem);
      recomecar(relida);
    },
    onError: (e) => avisarERolar('erro', mensagemDoErro(e)),
    onSettled: trava.liberar,
  });
  return {
    isPending: mutacao.isPending,
    /** Grava uma vez; um segundo envio enquanto o primeiro não terminou é ignorado. */
    mutate: (pedido: () => Promise<Enfermagem.MensagemResposta>) => {
      if (trava.tomar()) mutacao.mutate(pedido);
    },
  };
}

function ConteudoDaFicha({
  dados,
  recomecar,
  desatualizada,
}: {
  dados: Ficha;
  recomecar: AposGravar;
  desatualizada: boolean;
}) {
  const { pode } = useEnfermagem();
  const { cirurgia: c, derivado: d } = dados;
  const podeMexer = pode('ccih.manage');
  const podeCcih = pode('ccih.classify');
  // web1-01: algo digitado e não gravado nos formulários da ficha conta como
  // "algo por salvar" para a sessão (a faixa de sessão encerrada ou de outra
  // pessoa mantém a tela). Recomeçar (gravou) remonta e zera.
  const mexeu = useRef(false);
  useEffect(() => registrarAlteracoes(() => mexeu.current, AVISO_ALTERACOES_DA_TELA), []);

  return (
    // web2-05: com a ficha desatualizada, os formulários ficam desabilitados
    // até "Recarregar" (registrar de novo duplicaria a ligação já gravada).
    <fieldset
      disabled={desatualizada}
      onChangeCapture={() => {
        mexeu.current = true;
      }}
    >
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div className="d-flex align-items-center gap-2 min-w-0">
          <Link
            className="btn btn-outline-secondary btn-sm"
            to="/enfermagem/pacientes"
            aria-label="Voltar para Pacientes"
            title="Voltar para Pacientes"
          >
            <i className="bi bi-arrow-left" aria-hidden="true" />
          </Link>
          {/* web2-03: o nome inteiro quebra a linha no celular (antes era cortado com reticências). */}
          <h1 className="h4 mb-0 portal-quebra">{c.paciente}</h1>
        </div>
        <div className="d-flex gap-2">
          {podeMexer && (
            <Link className="btn btn-outline-secondary btn-sm" to={`/enfermagem/cirurgias/${c.id}/editar`}>
              <i className="bi bi-pencil me-1" aria-hidden="true" />
              Editar
            </Link>
          )}
        </div>
      </div>

      {d.dataCirurgiaInvalida && (
        <div className="alert alert-warning small" role="alert">
          {M.dataCirurgiaIlegivel}
        </div>
      )}

      <div className="row g-3">
        {/* Coluna esquerda: identificação + tentativas */}
        <div className="col-12 col-lg-4">
          <div className="card mb-3">
            <div className="card-body">
              <div className="d-flex flex-wrap gap-2 mb-3">
                <SeloStatus status={d.status} />
                <SeloAlerta alerta={d.alerta} />
                {d.protese && (
                  <span className="badge text-bg-dark">
                    <i className="bi bi-shield-plus me-1" aria-hidden="true" />
                    Prótese · 90 dias
                  </span>
                )}
              </div>
              <dl className="row mb-0 small">
                <Item rotulo="Cirurgia">{dataBr(c.dataCirurgia)}</Item>
                <Item rotulo="Procedimento">{c.procedimento}</Item>
                <Item rotulo="Médico">{c.medico}</Item>
                <Item rotulo="Celular">
                  {c.celular ? (
                    <a href={`tel:${c.celular}`}>{c.celular}</a>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </Item>
                <Item rotulo="E-mail" truncar>
                  {c.email ? c.email : <span className="text-muted">—</span>}
                </Item>
                <Item rotulo="Ligar a partir de">{dataBr(d.ligarAPartir)}</Item>
                <Item rotulo="Vigiar até">{dataBr(d.vigiarAte)}</Item>
              </dl>
            </div>
          </div>

          <Tentativas dados={dados} podeMexer={podeMexer} recomecar={recomecar} />
        </div>

        {/* Coluna direita: questionário + retornos + CCIH */}
        <div className="col-12 col-lg-8">
          <Questionario dados={dados} podeMexer={podeMexer} recomecar={recomecar} />
          {d.protese && dados.formularios.retornos && (
            <div className="row g-3 mb-1">
              <Retorno dias={60} dados={dados} podeMexer={podeMexer} recomecar={recomecar} />
              <Retorno dias={90} dados={dados} podeMexer={podeMexer} recomecar={recomecar} />
            </div>
          )}
          <Avaliacao dados={dados} podeCcih={podeCcih} recomecar={recomecar} />
          {podeMexer && <Excluir dados={dados} />}
        </div>
      </div>
    </fieldset>
  );
}

function Item({
  rotulo,
  truncar = false,
  children,
}: {
  rotulo: string;
  truncar?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <dt className="col-5 text-muted">{rotulo}</dt>
      <dd className={`col-7${truncar ? ' text-truncate' : ''}`}>{children}</dd>
    </>
  );
}

// ---------------------------------------------------------------------------
// Tentativas (paciente.php:314-368)
// ---------------------------------------------------------------------------

const RESULTADOS_SEM_SUCESSO = Enfermagem.CHAVES_RESULTADO.filter(
  (k) => !Enfermagem.RESULTADOS_CONTATO[k].sucesso,
);

function rotuloDoResultado(k: string): string {
  return (Enfermagem.RESULTADOS_CONTATO as Record<string, { rotulo: string } | undefined>)[k]?.rotulo ?? k;
}

function Tentativas({
  dados,
  podeMexer,
  recomecar,
}: {
  dados: Ficha;
  podeMexer: boolean;
  recomecar: AposGravar;
}) {
  const { cirurgia: c, tentativas, formularios: f } = dados;
  const [data, setData] = useState(f.dataMaxima);
  const [resultado, setResultado] = useState<string>(RESULTADOS_SEM_SUCESSO[0] ?? '');
  const [observacao, setObservacao] = useState('');
  const gravar = useGravar(recomecar);

  function enviar(e: FormEvent) {
    e.preventDefault();
    gravar.mutate(() =>
      api.post(`/enfermagem/cirurgias/${c.id}/tentativas`, Enfermagem.MensagemResposta, {
        fase: 'd30',
        data,
        resultado,
        observacao,
      }),
    );
  }

  return (
    <section className="card mb-3" aria-labelledby="enf-tentativas-titulo">
      <div className="card-header d-flex justify-content-between align-items-center">
        <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-tentativas-titulo">
          <i className="bi bi-clock-history me-1" aria-hidden="true" />
          Tentativas
        </h2>
        <span className="badge text-bg-light border">{dados.totalTentativas}</span>
      </div>
      {/* carga1-02: com muitas ligações, a ficha mostra as mais recentes e diz quantas são. */}
      {dados.totalTentativas > tentativas.length && (
        <div className="card-body py-2 small text-muted border-bottom" data-teste="tentativas-mostradas">
          {M.tentativasMostradas(tentativas.length, dados.totalTentativas)}
        </div>
      )}
      {tentativas.length === 0 ? (
        <div className="card-body text-muted small text-center py-3">{M.semTentativas}</div>
      ) : (
        <ul className="list-group list-group-flush small" data-teste="tentativas">
          {tentativas.map((t) => (
            <li className="list-group-item" key={t.id}>
              <div className="d-flex justify-content-between">
                <span>
                  {dataBr(t.data)}
                  <span className="badge text-bg-light border ms-1">{t.fase.toUpperCase()}</span>
                </span>
                <span className={t.sucesso === 1 ? 'text-success' : 'text-muted'}>
                  <i
                    className={`bi ${t.sucesso === 1 ? 'bi-check-circle' : 'bi-dash-circle'}`}
                    aria-hidden="true"
                  />
                  <span className="visually-hidden">
                    {t.sucesso === 1 ? 'Falou com o paciente' : 'Não falou'}
                  </span>
                </span>
              </div>
              <div className="text-muted">{rotuloDoResultado(t.resultado)}</div>
              {t.observacao && <div className="fst-italic">{t.observacao}</div>}
            </li>
          ))}
        </ul>
      )}

      {podeMexer && dados.derivado.status !== 'realizado' && (
        <div className="card-body border-top">
          <form className="row g-2" onSubmit={enviar} aria-label="Registrar tentativa">
            <div className="col-5">
              <label className="form-label small mb-1" htmlFor="enf-t-data">
                Data
              </label>
              <input
                id="enf-t-data"
                type="date"
                className="form-control form-control-sm"
                min={f.dataMinima}
                max={f.dataMaxima}
                value={data}
                onChange={(e) => setData(e.target.value)}
              />
            </div>
            <div className="col-7">
              <label className="form-label small mb-1" htmlFor="enf-t-resultado">
                Resultado
              </label>
              <select
                id="enf-t-resultado"
                className="form-select form-select-sm"
                value={resultado}
                onChange={(e) => setResultado(e.target.value)}
              >
                {RESULTADOS_SEM_SUCESSO.map((k) => (
                  <option key={k} value={k}>
                    {Enfermagem.RESULTADOS_CONTATO[k].rotulo}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-12">
              <input
                className="form-control form-control-sm"
                maxLength={Enfermagem.TAMANHOS.observacaoTentativa}
                placeholder="Observação (opcional)"
                aria-label="Observação (opcional)"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
              />
            </div>
            <div className="col-12">
              <button
                type="submit"
                className="btn btn-outline-primary btn-sm w-100"
                disabled={gravar.isPending}
                aria-describedby="enf-t-ajuda"
              >
                <i className="bi bi-telephone-plus me-1" aria-hidden="true" />
                Registrar tentativa
              </button>
              <div className="form-text" id="enf-t-ajuda">
                Não conseguiu falar? Registre a tentativa. Se falou, use o questionário ao lado.
              </div>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Questionário de 30 dias (paciente.php:375-449)
// ---------------------------------------------------------------------------

type CampoSimNao = 'febre' | 'vermelhidao' | 'dor' | 'feridaAbriu' | 'antibiotico';

function SelectSimNao({
  id,
  rotulo,
  valor,
  mudar,
  habilitado,
  obrigatorio,
  classeColuna = 'col-6 col-md-4',
  classeRotulo = 'form-label small fw-semibold',
}: {
  id: string;
  rotulo: string;
  valor: string;
  mudar: (v: string) => void;
  habilitado: boolean;
  obrigatorio: boolean;
  classeColuna?: string;
  classeRotulo?: string;
}) {
  return (
    <div className={classeColuna}>
      <label className={classeRotulo} htmlFor={id}>
        {rotulo}
      </label>
      <select
        id={id}
        className="form-select form-select-sm"
        value={valor}
        disabled={!habilitado}
        required={obrigatorio}
        onChange={(e) => mudar(e.target.value)}
      >
        <option value="">—</option>
        <option value="1">Sim</option>
        <option value="0">Não</option>
      </select>
    </div>
  );
}

function Questionario({
  dados,
  podeMexer,
  recomecar,
}: {
  dados: Ficha;
  podeMexer: boolean;
  recomecar: AposGravar;
}) {
  const { cirurgia: c, derivado: d, formularios: f } = dados;
  // fid2-01: a data padrão que não serve para o campo (zerada, mês 00) vira
  // hoje; o servidor já manda hoje nesses casos, e a tela não depende disso.
  const [contatoData, setContatoData] = useState(dataDoCampo(f.contatoData) || f.dataMaxima);
  const [comoFalou, setComoFalou] = useState(c.contatoResultado === 'whatsapp' ? 'whatsapp' : 'atendeu');
  const [respostas, setRespostas] = useState<Record<CampoSimNao, string>>({
    febre: simNao(c.febre),
    vermelhidao: simNao(c.vermelhidao),
    dor: simNao(c.dor),
    feridaAbriu: simNao(c.feridaAbriu),
    antibiotico: simNao(c.antibiotico),
  });
  const [secrecao, setSecrecao] = useState(daLista(c.secrecao, Enfermagem.OPCOES_SECRECAO));
  const [retornoMedico, setRetornoMedico] = useState(
    daLista(c.retornoMedico, Enfermagem.OPCOES_RETORNO_MEDICO),
  );
  const [observacoes, setObservacoes] = useState(c.observacoes ?? '');
  const gravar = useGravar(recomecar);
  const exige = f.exigeTodas;
  // O $temContato do PHP é empty(): '' e '0' não contam.
  const temContato = c.contatoData !== null && c.contatoData !== '' && c.contatoData !== '0';
  const sn = (campo: CampoSimNao) => ({
    valor: respostas[campo],
    mudar: (v: string) => setRespostas((r) => ({ ...r, [campo]: v })),
    habilitado: podeMexer,
    obrigatorio: exige,
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    gravar.mutate(() =>
      api.put(`/enfermagem/cirurgias/${c.id}/questionario`, Enfermagem.MensagemResposta, {
        contatoData,
        contatoResultado: comoFalou,
        ...respostas,
        secrecao,
        retornoMedico,
        observacoes,
      }),
    );
  }

  return (
    <section className="card mb-3" aria-labelledby="enf-q-titulo">
      <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-1">
        <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-q-titulo">
          <i className="bi bi-card-checklist me-1" aria-hidden="true" />
          Questionário de 30 dias
        </h2>
        {d.contatoAntecipado ? (
          <span className="badge text-bg-warning text-wrap text-start">
            Contato antecipado em {dataBr(c.contatoData)} — ligar de novo a partir de {dataBr(d.ligarAPartir)}
          </span>
        ) : (
          temContato && <span className="badge text-bg-success">Contato em {dataBr(c.contatoData)}</span>
        )}
      </div>
      <div className="card-body">
        <form className="row g-3" onSubmit={enviar} aria-labelledby="enf-q-titulo">
          <div className="col-6 col-md-4">
            <label className="form-label small fw-semibold" htmlFor="enf-q-data">
              Data do contato
            </label>
            <input
              id="enf-q-data"
              type="date"
              className="form-control form-control-sm"
              min={f.dataMinima}
              max={f.dataMaxima}
              disabled={!podeMexer}
              value={contatoData}
              onChange={(e) => setContatoData(e.target.value)}
            />
          </div>
          <div className="col-6 col-md-4">
            <label className="form-label small fw-semibold" htmlFor="enf-q-como">
              Como falou
            </label>
            <select
              id="enf-q-como"
              className="form-select form-select-sm"
              disabled={!podeMexer}
              value={comoFalou}
              onChange={(e) => setComoFalou(e.target.value)}
            >
              {Enfermagem.OPCOES_COMO_FALOU.map(([k, rotulo]) => (
                <option key={k} value={k}>
                  {rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-12">
            <hr className="my-1" />
          </div>

          <SelectSimNao id="enf-q-febre" rotulo="1. Febre ≥ 37,8 °C" {...sn('febre')} />
          <SelectSimNao id="enf-q-vermelhidao" rotulo="2. Vermelhidão/calor/inchaço" {...sn('vermelhidao')} />
          <SelectSimNao id="enf-q-dor" rotulo="3. Dor piorando" {...sn('dor')} />
          <div className="col-6 col-md-4">
            <label className="form-label small fw-semibold" htmlFor="enf-q-secrecao">
              4. Secreção (líquido)
            </label>
            <select
              id="enf-q-secrecao"
              className="form-select form-select-sm"
              required={exige}
              disabled={!podeMexer}
              value={secrecao}
              onChange={(e) => setSecrecao(e.target.value)}
            >
              <option value="">—</option>
              {Enfermagem.OPCOES_SECRECAO.map(([k, rotulo]) => (
                <option key={k} value={k}>
                  {rotulo}
                </option>
              ))}
            </select>
          </div>
          <SelectSimNao id="enf-q-ferida" rotulo="5. Ferida abriu" {...sn('feridaAbriu')} />
          <SelectSimNao id="enf-q-antibiotico" rotulo="6. Usou antibiótico" {...sn('antibiotico')} />
          <div className="col-12 col-md-8">
            <label className="form-label small fw-semibold" htmlFor="enf-q-retorno">
              7. Voltou ao médico
            </label>
            <select
              id="enf-q-retorno"
              className="form-select form-select-sm"
              required={exige}
              disabled={!podeMexer}
              value={retornoMedico}
              onChange={(e) => setRetornoMedico(e.target.value)}
            >
              <option value="">—</option>
              {Enfermagem.OPCOES_RETORNO_MEDICO.map(([k, rotulo]) => (
                <option key={k} value={k}>
                  {rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-12">
            <label className="form-label small fw-semibold" htmlFor="enf-q-obs">
              Observações (nas palavras do paciente)
            </label>
            <textarea
              id="enf-q-obs"
              className="form-control form-control-sm"
              rows={2}
              disabled={!podeMexer}
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
            />
          </div>
          {podeMexer && (
            <div className="col-12">
              <button type="submit" className="btn btn-primary btn-sm" disabled={gravar.isPending}>
                <i className="bi bi-check-lg me-1" aria-hidden="true" />
                Salvar questionário
              </button>
              <span className="text-muted small ms-2">
                O alerta é calculado automaticamente a partir das respostas.
              </span>
            </div>
          )}
        </form>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Retornos de 60 e 90 dias (paciente.php:451-499)
// ---------------------------------------------------------------------------

function Retorno({
  dias,
  dados,
  podeMexer,
  recomecar,
}: {
  dias: 60 | 90;
  dados: Ficha;
  podeMexer: boolean;
  recomecar: AposGravar;
}) {
  const { cirurgia: c, derivado: d, formularios: f } = dados;
  const padrao = f.retornos![dias === 60 ? '60' : '90'];
  const estado = dias === 60 ? d.r60 : d.r90;
  const ligar = dias === 60 ? d.ligar60 : d.ligar90;
  const selo = Enfermagem.SELOS_RETORNO[estado];
  const [data, setData] = useState(dataDoCampo(padrao.data) || f.dataMaxima); // fid2-01
  const [resultado, setResultado] = useState(padrao.resultado);
  const [sinais, setSinais] = useState(simNao(padrao.sinais));
  const gravar = useGravar(recomecar);
  const id = `enf-r${dias}`;

  function enviar(e: FormEvent) {
    e.preventDefault();
    gravar.mutate(() =>
      api.put(`/enfermagem/cirurgias/${c.id}/retornos/${dias}`, Enfermagem.MensagemResposta, {
        data,
        resultado,
        sinais,
      }),
    );
  }

  return (
    <div className="col-12 col-md-6">
      <section className="card h-100" aria-labelledby={`${id}-titulo`}>
        <div className="card-header d-flex justify-content-between align-items-center">
          <h2 className="fs-6 mb-0 fw-normal lh-base" id={`${id}-titulo`}>
            Retorno de {dias} dias
          </h2>
          <span className={`badge ${selo.classe}`}>{selo.rotulo}</span>
        </div>
        <div className="card-body">
          <form className="row g-2" onSubmit={enviar} aria-labelledby={`${id}-titulo`}>
            <div className="col-12 small text-muted">Ligar a partir de {dataBr(ligar)}</div>
            <div className="col-6">
              <label className="form-label small mb-1" htmlFor={`${id}-data`}>
                Data do contato
              </label>
              <input
                id={`${id}-data`}
                type="date"
                className="form-control form-control-sm"
                min={f.dataMinima}
                max={f.dataMaxima}
                disabled={!podeMexer}
                value={data}
                onChange={(e) => setData(e.target.value)}
              />
            </div>
            <div className="col-6">
              <label className="form-label small mb-1" htmlFor={`${id}-resultado`}>
                Resultado
              </label>
              <select
                id={`${id}-resultado`}
                className="form-select form-select-sm"
                disabled={!podeMexer}
                value={
                  Enfermagem.CHAVES_RESULTADO.includes(resultado as Enfermagem.ChaveResultado)
                    ? resultado
                    : 'atendeu'
                }
                onChange={(e) => setResultado(e.target.value)}
              >
                {Enfermagem.CHAVES_RESULTADO.map((k) => (
                  <option key={k} value={k}>
                    {Enfermagem.RESULTADOS_CONTATO[k].rotulo}
                  </option>
                ))}
              </select>
            </div>
            <SelectSimNao
              id={`${id}-sinais`}
              rotulo="Sinais de infecção relatados?"
              valor={sinais}
              mudar={setSinais}
              habilitado={podeMexer}
              obrigatorio={false}
              classeColuna="col-12"
              classeRotulo="form-label small mb-1"
            />
            {podeMexer && (
              <div className="col-12">
                <button
                  type="submit"
                  className="btn btn-outline-primary btn-sm w-100"
                  disabled={gravar.isPending}
                >
                  Salvar retorno de {dias} dias
                </button>
              </div>
            )}
          </form>
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Avaliação da CCIH (paciente.php:502-544)
// ---------------------------------------------------------------------------

function Avaliacao({
  dados,
  podeCcih,
  recomecar,
}: {
  dados: Ficha;
  podeCcih: boolean;
  recomecar: AposGravar;
}) {
  const { cirurgia: c, formularios: f } = dados;
  const [classificacao, setClassificacao] = useState(
    daLista(c.classificacao, Enfermagem.OPCOES_CLASSIFICACAO),
  );
  const [dataDiagnostico, setDataDiagnostico] = useState(dataDoCampo(c.dataDiagnostico));
  const [notificado, setNotificado] = useState(daLista(c.notificado, Enfermagem.OPCOES_NOTIFICADO));
  const [responsavel, setResponsavel] = useState(c.responsavelCcih ?? '');
  const gravar = useGravar(recomecar);

  function enviar(e: FormEvent) {
    e.preventDefault();
    gravar.mutate(() =>
      api.put(`/enfermagem/cirurgias/${c.id}/avaliacao`, Enfermagem.MensagemResposta, {
        classificacao,
        dataDiagnostico,
        notificado,
        responsavelCcih: responsavel,
      }),
    );
  }

  return (
    <section className="card mb-3 border-primary-subtle" aria-labelledby="enf-ccih-titulo">
      <div className="card-header bg-primary-subtle">
        <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-ccih-titulo">
          <i className="bi bi-clipboard2-pulse me-1" aria-hidden="true" />
          Avaliação da CCIH
        </h2>
      </div>
      <div className="card-body">
        {!podeCcih && (
          <p className="small text-muted mb-2">Preenchida apenas pela enfermeira ou médico da CCIH.</p>
        )}
        <form className="row g-3" onSubmit={enviar} aria-labelledby="enf-ccih-titulo">
          <div className="col-12 col-md-6">
            <label className="form-label small fw-semibold" htmlFor="enf-c-class">
              Classificação (ANVISA)
            </label>
            <select
              id="enf-c-class"
              className="form-select form-select-sm"
              disabled={!podeCcih}
              value={classificacao}
              onChange={(e) => setClassificacao(e.target.value)}
            >
              <option value="">—</option>
              {Enfermagem.OPCOES_CLASSIFICACAO.map(([k, rotulo]) => (
                <option key={k} value={k}>
                  {rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-6 col-md-3">
            <label className="form-label small fw-semibold" htmlFor="enf-c-data">
              Data do diagnóstico
            </label>
            <input
              id="enf-c-data"
              type="date"
              className="form-control form-control-sm"
              min={f.dataMinima}
              max={f.dataMaxima}
              disabled={!podeCcih}
              value={dataDiagnostico}
              onChange={(e) => setDataDiagnostico(e.target.value)}
            />
          </div>
          <div className="col-6 col-md-3">
            <label className="form-label small fw-semibold" htmlFor="enf-c-notif">
              Notificado?
            </label>
            <select
              id="enf-c-notif"
              className="form-select form-select-sm"
              disabled={!podeCcih}
              value={notificado}
              onChange={(e) => setNotificado(e.target.value)}
            >
              <option value="">—</option>
              {Enfermagem.OPCOES_NOTIFICADO.map(([k, rotulo]) => (
                <option key={k} value={k}>
                  {rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-12 col-md-8">
            <label className="form-label small fw-semibold" htmlFor="enf-c-resp">
              Responsável na CCIH
            </label>
            <input
              id="enf-c-resp"
              className="form-control form-control-sm"
              maxLength={Enfermagem.TAMANHOS.responsavelCcih}
              disabled={!podeCcih}
              value={responsavel}
              onChange={(e) => setResponsavel(e.target.value)}
            />
          </div>
          {podeCcih && (
            <div className="col-12">
              <button type="submit" className="btn btn-primary btn-sm" disabled={gravar.isPending}>
                <i className="bi bi-check-lg me-1" aria-hidden="true" />
                Salvar avaliação
              </button>
            </div>
          )}
        </form>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Excluir (paciente.php:546-554; XE4/PE3)
// ---------------------------------------------------------------------------

function Excluir({ dados }: { dados: Ficha }) {
  const { cirurgia: c, totalTentativas } = dados;
  const [aberta, setAberta] = useState(false);
  const [digitado, setDigitado] = useState('');
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const confirmado = digitado.trim() === Enfermagem.CONFIRMACAO_EXCLUSAO;
  // web1-05: "Excluir" (o teclado do celular põe a maiúscula só na primeira
  // letra) bate sem considerar a caixa, mas a confirmação pede EXCLUIR (PE3):
  // a dica diz o que falta, em vez de só deixar o botão desabilitado.
  const soFaltaCaixa =
    !confirmado && digitado.trim().toUpperCase() === Enfermagem.CONFIRMACAO_EXCLUSAO.toUpperCase();
  const trava = useTravaDeEnvio();
  const excluir = useMutation({
    mutationFn: () =>
      api.excluir(`/enfermagem/cirurgias/${c.id}`, Enfermagem.MensagemResposta, { confirmacao: digitado }),
    onSuccess: async (r) => {
      setAberta(false);
      cliente.removeQueries({ queryKey: [...CHAVE, 'ficha', String(c.id)] });
      await cliente.invalidateQueries({ queryKey: CHAVE });
      avisar(r.tipo, r.mensagem, '/enfermagem/pacientes');
      await navegar('/enfermagem/pacientes');
    },
    onSettled: trava.liberar,
  });

  function fechar() {
    if (excluir.isPending) return;
    setAberta(false);
    setDigitado('');
    excluir.reset();
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!confirmado || !trava.tomar()) return;
    excluir.mutate();
  }

  return (
    <div className="text-end">
      <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => setAberta(true)}>
        <i className="bi bi-trash me-1" aria-hidden="true" />
        Excluir cirurgia
      </button>
      <Janela titulo="Excluir cirurgia" aberta={aberta} fechar={fechar}>
        {() => (
          <form onSubmit={enviar} className="text-start">
            <div className="modal-body">
              <p className="mb-2">{M.confirmacaoExcluir}</p>
              <p className="small text-muted mb-3">{M.ligacoesQueSaem(totalTentativas)}</p>
              <label className="form-label small fw-semibold" htmlFor="enf-excluir-confirmacao">
                {M.digiteParaExcluir}
              </label>
              <input
                id="enf-excluir-confirmacao"
                className={`form-control${soFaltaCaixa ? ' is-invalid' : ''}`}
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                aria-describedby={soFaltaCaixa ? 'enf-excluir-caixa' : undefined}
                value={digitado}
                onChange={(e) => setDigitado(e.target.value)}
              />
              {soFaltaCaixa && (
                <div id="enf-excluir-caixa" className="invalid-feedback" role="status">
                  {M.confirmacaoEmMaiusculas}
                </div>
              )}
              {excluir.isError && (
                <div className="alert alert-danger small mt-3 mb-0" role="alert">
                  {mensagemDoErro(excluir.error)}
                </div>
              )}
            </div>
            <div className="modal-footer py-2">
              <button type="button" className="btn btn-outline-secondary btn-sm" onClick={fechar}>
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-danger btn-sm"
                disabled={!confirmado || excluir.isPending}
              >
                <i className="bi bi-trash me-1" aria-hidden="true" />
                Excluir cirurgia
              </button>
            </div>
          </form>
        )}
      </Janela>
    </div>
  );
}
