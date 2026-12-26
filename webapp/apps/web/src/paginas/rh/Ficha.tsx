/**
 * Ficha Funcional — views/employees/show.php (RHA57–RHA66, RHA71–RHA82,
 * RHA97–RHA99): o perfil com a foto, as "Ações Rápidas", o painel "Acesso ao
 * sistema" e as abas (Dados, Salário, Documentos, Treinamentos, EPIs,
 * Vencimentos, Atestados, Pontuação, Elogios, Histórico) com a contagem e o
 * "#tabX" no endereço, como o PHP.
 *
 * Divergências e recortes (docs/porte-rh.md §5 e §12):
 *  - XR4: o CID, o médico, o CRM e o arquivo do atestado só aparecem para quem
 *    tem certificates.view; com employees.view a aba mostra a data e os dias.
 *  - DR4: a aba "Treinamentos" lista os documentos do tipo Treinamento (como
 *    o PHP), não os registros de conclusão (rota sem tela, DR3).
 *  - Parte (b) (docs/porte-rh.md §30): "Novo Vencimento" nas Ações Rápidas
 *    (expirations.create), o lápis de editar na aba Vencimentos (só com
 *    expirations.edit; o PHP mostrava a todos e recusava ao salvar) e a aba
 *    Vacinas (vaccines.view), aberta por `#tabVacinas` ou pelo `#vacinas` que
 *    o tradutor dos links antigos entrega (o endereço não é reescrito ao
 *    abrir). O checklist é da parte (c).
 *  - As gravações da ficha (salário, pontos, elogios, exclusões) ficam na
 *    própria tela: o aviso aparece e a lista se atualiza, sem recarregar.
 *  - XR39 (carga2-01 da revisão 2): cada aba traz os primeiros
 *    LIMITES_RH.linhasPorAbaFicha registros; o selo conta TODOS (os totais
 *    vêm da API) e "Mostrar mais" busca a página seguinte.
 *  - XR31 (seg2-03/fid2-05 da revisão 2): no anonimizado não aparece nenhum
 *    botão ou formulário que grave na ficha (a API recusa com 409).
 *  - web2-02 (revisão 2): todos os painéis das abas ficam no documento (os
 *    de fora, `hidden`): o aria-controls de cada aba aponta para um painel
 *    que existe e o que se digitou numa aba não se perde ao trocar de aba.
 *  - web2-04 (revisão 2): "Excluir Funcionário" não dispara duas vezes.
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { api, BASE, ErroDaApi } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { PainelDeAcesso } from './Acesso';
import {
  avisarRh,
  CHAVE,
  dataBr,
  dataHoraBr,
  hojeIso,
  L,
  LIMITES_DE_DATA,
  reais,
  rotuloDaOpcao,
  SeloSituacao,
  SemPermissao,
  textoDoErro,
  ucfirst,
  umaCasa,
  urlDoArquivo,
  useRh,
} from './comum';
import { FotoDoFuncionario } from './Foto';
import { AbaVacinas, alertasDeVacina, useVacinasDaFicha } from './Vacinas';

type Ficha = RH.FichaResposta;

/** A ação de gravar/excluir da ficha: aviso, lista atualizada, sem recarregar. */
function useAcaoDaFicha(id: number) {
  const cliente = useQueryClient();
  const [ocupado, setOcupado] = useState(false);
  async function executar(fazer: () => Promise<{ mensagem: string }>): Promise<boolean> {
    if (ocupado) return false;
    setOcupado(true);
    try {
      const r = await fazer();
      avisarRh('sucesso', r.mensagem);
      return true;
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
      return false;
    } finally {
      setOcupado(false);
      await cliente.invalidateQueries({ queryKey: CHAVE.ficha(id) });
      await cliente.invalidateQueries({ queryKey: CHAVE.funcionarios });
    }
  }
  return { ocupado, executar };
}

export function Ficha() {
  const { id: idDaRota } = useParams();
  const id = Number(idDaRota);
  const idValido = Number.isInteger(id) && id > 0;
  const { pode } = useRh();
  const ficha = useQuery({
    queryKey: CHAVE.ficha(id),
    queryFn: () => api.get(`/rh/funcionarios/${id}`, RH.FichaResposta),
    enabled: pode('employees.view') && idValido,
  });
  useTituloDaTela('Ficha Funcional');
  if (!pode('employees.view')) return <SemPermissao />;
  if (!idValido)
    return <FalhaAoCarregar erro={new ErroDaApi(404, 'nao_encontrado', 'Funcionário não encontrado.')} />;
  if (ficha.isError && !ficha.data) return <FalhaAoCarregar erro={ficha.error} />;
  if (!ficha.data) return <Carregando />;
  return <TelaDaFicha ficha={ficha.data} />;
}

function TelaDaFicha({ ficha }: { ficha: Ficha }) {
  const f = ficha.funcionario;
  const { pode } = useRh();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const { ocupado, executar } = useAcaoDaFicha(f.id);
  const [excluindo, setExcluindo] = useState(false);
  // O estado só vale no próximo desenho; a marca vale já no segundo clique.
  const excluindoAgora = useRef(false);
  // Correção das correções (achado na rodada final): o cache da ficha apagada
  // só sai quando a ficha sai da tela. Tirar antes, com a ficha e o painel de
  // acesso ainda montados, fazia o próximo desenho refazer as consultas (a
  // ficha, as contas livres) de um funcionário que já não existe: GET com 404.
  // A lista é marcada como velha na mesma hora e se refaz ao abrir.
  const apagado = useRef(false);
  useEffect(() => {
    const id = f.id;
    return () => {
      if (!apagado.current) return;
      cliente.removeQueries({ queryKey: CHAVE.ficha(id) });
      cliente.removeQueries({ queryKey: CHAVE.opcoes(id) });
      void cliente.invalidateQueries({ queryKey: CHAVE.funcionarios });
    };
  }, [cliente, f.id]);

  function anonimizar() {
    if (
      !window.confirm(
        'Anonimizar este funcionário (LGPD)? Esta ação remove dados pessoais e arquivos, mantendo apenas registros estatísticos. Não é reversível.',
      )
    )
      return;
    void executar(() => api.post(`/rh/funcionarios/${f.id}/anonimizar`, RH.MensagemResposta));
  }

  async function excluir() {
    // web2-04: o segundo clique (ou Enter repetido) não manda outro DELETE.
    if (excluindoAgora.current) return;
    if (!window.confirm('Tem certeza que deseja excluir este funcionário? Esta ação é irreversível.')) return;
    excluindoAgora.current = true;
    setExcluindo(true);
    try {
      const r = await api.excluir(`/rh/funcionarios/${f.id}`, RH.MensagemResposta);
      avisarRh('sucesso', r.mensagem, '/rh/funcionarios');
      // Nada de estado nem de cache aqui: a ficha vai embora com a navegação,
      // o botão fica desligado até lá e a limpeza é a do efeito acima.
      apagado.current = true;
      void navegar('/rh/funcionarios');
    } catch (falha) {
      excluindoAgora.current = false;
      setExcluindo(false);
      avisarRh('erro', textoDoErro(falha));
    }
  }

  return (
    <>
      <div className="page-header flex-wrap">
        <h1>
          <i className="bi bi-person-badge me-2" aria-hidden="true" />
          Ficha Funcional
        </h1>
        <div className="d-flex gap-2 flex-wrap">
          <a
            href={`${BASE}/rh/funcionarios/${f.id}/impressao`}
            target="_blank"
            rel="noopener"
            className="btn btn-outline-primary btn-sm"
          >
            <i className="bi bi-printer me-1" aria-hidden="true" /> Imprimir / PDF
          </a>
          {pode('employees.edit') && !f.anonimizado && (
            <Link to={`/rh/funcionarios/${f.id}/editar`} className="btn btn-warning btn-sm">
              <i className="bi bi-pencil me-1" aria-hidden="true" /> Editar
            </Link>
          )}
          {pode('employees.delete') && f.status === 'desligado' && !f.anonimizado && (
            <button
              type="button"
              className="btn btn-outline-danger btn-sm"
              onClick={anonimizar}
              disabled={ocupado}
            >
              <i className="bi bi-shield-lock me-1" aria-hidden="true" /> Anonimizar (LGPD)
            </button>
          )}
          <Link to="/rh/funcionarios" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
          </Link>
        </div>
        {f.anonimizado && (
          <div className="alert alert-secondary mt-2 mb-0 py-2 w-100">
            <i className="bi bi-shield-check me-1" aria-hidden="true" />
            Registro anonimizado em {dataHoraBr(f.anonimizadoEm)} conforme LGPD.
          </div>
        )}
      </div>

      <div className="row g-3">
        <div className="col-md-4">
          <div className="card border-0 shadow-sm text-center">
            <div className="card-body py-4">
              <FotoDoFuncionario id={f.id} temFoto={f.temFoto} grande />
              <h2 className="h5 fw-bold mb-1 text-break">{f.nome}</h2>
              <p className="text-muted mb-2">{f.cargo?.nome ?? 'Sem cargo'}</p>
              <SeloSituacao status={f.status} classe="px-3 py-2" />
            </div>
          </div>

          <div className="card border-0 shadow-sm mt-3">
            <div className="card-body">
              <h2 className="h6 fw-semibold mb-3">Ações Rápidas</h2>
              {pode('employee_documents.create') && !f.anonimizado && (
                <Link
                  to={`/rh/funcionarios/${f.id}/documentos/novo`}
                  className="btn btn-outline-primary btn-sm w-100 mb-2"
                >
                  <i className="bi bi-upload me-1" aria-hidden="true" /> Enviar Documento
                </Link>
              )}
              {pode('expirations.create') && !f.anonimizado && (
                <Link
                  to={`/rh/vencimentos/novo?funcionario=${f.id}`}
                  className="btn btn-outline-primary btn-sm w-100 mb-2"
                >
                  <i className="bi bi-clock me-1" aria-hidden="true" /> Novo Vencimento
                </Link>
              )}
              {pode('certificates.create') && !f.anonimizado && (
                <Link
                  to={`/rh/funcionarios/${f.id}/atestados/novo`}
                  className="btn btn-outline-primary btn-sm w-100 mb-2"
                >
                  <i className="bi bi-file-medical me-1" aria-hidden="true" /> Novo Atestado
                </Link>
              )}
              {/* parte (c): início — RHC7 (V/employees/show.php:81-84) */}
              {pode('onboarding.view') && (
                <Link
                  to={`/rh/onboarding/funcionarios/${f.id}`}
                  className="btn btn-outline-primary btn-sm w-100 mb-2"
                >
                  <i className="bi bi-list-check me-1" aria-hidden="true" /> Checklist de
                  admissão/desligamento
                </Link>
              )}
              {/* parte (c): fim */}
              {pode('employees.delete') && (
                <button
                  type="button"
                  className="btn btn-outline-danger btn-sm w-100 mt-3"
                  onClick={() => void excluir()}
                  disabled={excluindo || ocupado}
                  aria-busy={excluindo}
                >
                  <i className="bi bi-trash me-1" aria-hidden="true" /> Excluir Funcionário
                </button>
              )}
            </div>
          </div>

          <div className="mt-3">
            <PainelDeAcesso
              funcionarioId={f.id}
              cpf={f.cpf}
              status={f.status}
              anonimizado={f.anonimizado}
              acesso={ficha.acesso}
            />
          </div>
        </div>

        <div className="col-md-8">
          <Abas ficha={ficha} />
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Abas (#tabX no endereço, como o PHP)

interface Aba {
  chave: string;
  rotulo: string;
  selo: ReactNode;
  conteudo: ReactNode;
}

/**
 * "Mostrar mais" de uma aba (XR39): os registros que a ficha trouxe e as
 * páginas seguintes de GET /rh/funcionarios/:id/registros/:aba. A ficha
 * recarregada (depois de gravar ou excluir) recomeça da primeira página.
 */
function useMais<T>(
  fichaId: number,
  aba: RH.AbaDaFicha,
  iniciais: T[],
  total: number,
  esquema: z.ZodType<T>,
): { itens: T[]; mais: ReactNode } {
  const [base, setBase] = useState(iniciais);
  const [extra, setExtra] = useState<T[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  if (base !== iniciais) {
    setBase(iniciais);
    setExtra([]);
    setErro(null);
  }
  const itens = extra.length > 0 ? [...iniciais, ...extra] : iniciais;
  async function buscar() {
    if (carregando) return;
    setCarregando(true);
    setErro(null);
    try {
      const r = await api.get(
        `/rh/funcionarios/${fichaId}/registros/${aba}?deslocamento=${itens.length}`,
        z.object({ itens: z.array(esquema), total: z.number(), deslocamento: z.number() }),
      );
      setExtra((e) => [...e, ...r.itens]);
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setCarregando(false);
    }
  }
  const mais =
    itens.length < total ? (
      <div className="text-center mt-2 rh-mostrar-mais">
        <p className="small text-muted mb-1" aria-live="polite">
          Mostrando {itens.length} de {total}.
        </p>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => void buscar()}
          disabled={carregando}
          aria-busy={carregando}
        >
          {carregando ? 'Carregando…' : 'Mostrar mais'}
        </button>
        {erro && (
          <div className="text-danger small mt-1" role="alert">
            {erro}
          </div>
        )}
      </div>
    ) : null;
  return { itens, mais };
}

function Contagem({ n }: { n: number }) {
  return <span className="badge bg-secondary">{n}</span>;
}

function sinal(n: number): string {
  return `${n >= 0 ? '+' : ''}${n}`;
}

function Abas({ ficha }: { ficha: Ficha }) {
  const { hash } = useLocation();
  const navegar = useNavigate();
  const { pode } = useRh();
  const botoes = useRef<Record<string, HTMLButtonElement | null>>({});
  const veVacinas = pode('vaccines.view');
  const vacinas = useVacinasDaFicha(ficha.funcionario.id, veVacinas);
  const alertas = alertasDeVacina(vacinas.data);
  const abas: Aba[] = [
    { chave: 'tabDados', rotulo: 'Dados', selo: null, conteudo: <AbaDados ficha={ficha} /> },
    ...(ficha.salario
      ? [
          {
            chave: 'tabSalario',
            rotulo: 'Salário',
            selo: <Contagem n={ficha.totais.salario} />,
            conteudo: <AbaSalario ficha={ficha} salario={ficha.salario} />,
          },
        ]
      : []),
    {
      chave: 'tabDocumentos',
      rotulo: 'Documentos',
      selo: <Contagem n={ficha.totais.documentos} />,
      conteudo: <AbaDocumentos ficha={ficha} />,
    },
    {
      chave: 'tabTreinamentos',
      rotulo: 'Treinamentos',
      selo: <Contagem n={ficha.totais.treinamentos} />,
      conteudo: <AbaDocumentosDoTipo ficha={ficha} tipo="Treinamento" />,
    },
    {
      chave: 'tabEpis',
      rotulo: 'EPIs',
      selo: <Contagem n={ficha.totais.epis} />,
      conteudo: <AbaDocumentosDoTipo ficha={ficha} tipo="EPI" />,
    },
    {
      chave: 'tabVencimentos',
      rotulo: 'Vencimentos',
      selo: <Contagem n={ficha.totais.vencimentos} />,
      conteudo: <AbaVencimentos ficha={ficha} />,
    },
    {
      chave: 'tabAtestados',
      rotulo: 'Atestados',
      selo: <Contagem n={ficha.totais.atestados} />,
      conteudo: <AbaAtestados ficha={ficha} />,
    },
    ...(veVacinas
      ? [
          {
            chave: 'tabVacinas',
            rotulo: 'Vacinas',
            // Selo do PHP (show.php:120): vencida/vencendo/pendente/incompleta, vermelho se houver.
            selo: vacinas.data ? (
              <span className={`badge ${alertas ? 'bg-danger' : 'bg-success'}`}>{alertas}</span>
            ) : null,
            conteudo: (
              <AbaVacinas funcionarioId={ficha.funcionario.id} anonimizado={ficha.funcionario.anonimizado} />
            ),
          },
        ]
      : []),
    {
      chave: 'tabPontos',
      rotulo: 'Pontuação',
      selo: (
        <span className={`badge ${ficha.pontos.total >= 0 ? 'bg-success' : 'bg-danger'}`}>
          {sinal(ficha.pontos.total)}
        </span>
      ),
      conteudo: <AbaPontos ficha={ficha} />,
    },
    {
      chave: 'tabElogios',
      rotulo: 'Elogios',
      selo: <Contagem n={ficha.totais.elogios} />,
      conteudo: <AbaElogios ficha={ficha} />,
    },
    {
      chave: 'tabHistorico',
      rotulo: 'Histórico',
      selo: <Contagem n={ficha.totais.historico} />,
      conteudo: <AbaHistorico ficha={ficha} />,
    },
  ];
  // `#vacinas` é o destino do tradutor (links antigos e avisos da rotina).
  const pedida = hash === '#vacinas' ? 'tabVacinas' : /^#tab[A-Za-z]+$/.test(hash) ? hash.slice(1) : '';
  const ativa = abas.find((a) => a.chave === pedida) ?? abas[0]!;

  function abrir(chave: string, focar = false) {
    void navegar({ hash: chave === 'tabDados' ? '' : `#${chave}` }, { replace: true });
    if (focar) botoes.current[chave]?.focus();
  }

  function teclas(e: KeyboardEvent<HTMLButtonElement>) {
    const i = abas.findIndex((a) => a.chave === ativa.chave);
    let alvo = -1;
    if (e.key === 'ArrowRight') alvo = (i + 1) % abas.length;
    else if (e.key === 'ArrowLeft') alvo = (i - 1 + abas.length) % abas.length;
    else if (e.key === 'Home') alvo = 0;
    else if (e.key === 'End') alvo = abas.length - 1;
    if (alvo < 0) return;
    e.preventDefault();
    abrir(abas[alvo]!.chave, true);
  }

  return (
    <>
      <div className="rh-abas">
        <ul className="nav nav-tabs" role="tablist" aria-label="Seções da ficha">
          {abas.map((a) => {
            const sel = a.chave === ativa.chave;
            return (
              <li className="nav-item" key={a.chave} role="presentation">
                <button
                  type="button"
                  role="tab"
                  id={`${a.chave}-aba`}
                  aria-selected={sel}
                  aria-controls={a.chave}
                  tabIndex={sel ? 0 : -1}
                  className={`nav-link${sel ? ' active' : ''}`}
                  ref={(el) => {
                    botoes.current[a.chave] = el;
                  }}
                  onClick={() => abrir(a.chave)}
                  onKeyDown={teclas}
                >
                  {a.rotulo} {a.selo}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="tab-content">
        {abas.map((a) => {
          const sel = a.chave === ativa.chave;
          return (
            <div
              key={a.chave}
              className={`tab-pane${sel ? ' show active' : ''}`}
              id={a.chave}
              role="tabpanel"
              aria-labelledby={`${a.chave}-aba`}
              tabIndex={0}
              hidden={!sel}
            >
              <div className="card border-0 shadow-sm border-top-0 rounded-top-0">
                <div className="card-body">{a.conteudo}</div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Campo({
  rotulo,
  children,
  col = 'col-md-6',
}: {
  rotulo: string;
  children: ReactNode;
  col?: string;
}) {
  return (
    <div className={col}>
      <small className="text-muted">{rotulo}</small>
      <div className="text-break">{children}</div>
    </div>
  );
}

function Titulo({ children }: { children: ReactNode }) {
  return <h3 className="h6 fw-semibold text-primary mb-3">{children}</h3>;
}

function Vazio({ children }: { children: ReactNode }) {
  return <p className="text-muted text-center py-3">{children}</p>;
}

function AbaDados({ ficha }: { ficha: Ficha }) {
  const f = ficha.funcionario;
  const e = f.endereco;
  const linha1 = [
    e.rua ?? '',
    e.numero ? `, ${e.numero}` : '',
    e.complemento ? ` - ${e.complemento}` : '',
  ].join('');
  const linha2 = [
    e.bairro ?? '',
    e.cidade ? ` - ${e.cidade}` : '',
    e.uf ? `/${e.uf}` : '',
    e.cep ? ` - CEP: ${e.cep}` : '',
  ].join('');
  return (
    <>
      <Titulo>Dados Pessoais</Titulo>
      <div className="row g-2 mb-4">
        <Campo rotulo="CPF">{f.cpf}</Campo>
        <Campo rotulo="Data de Nascimento">{dataBr(f.nascimento)}</Campo>
        <Campo rotulo="Sexo">{f.sexo === 'M' ? 'Masculino' : f.sexo === 'F' ? 'Feminino' : 'Outro'}</Campo>
        <Campo rotulo="Telefone">{f.telefone || '-'}</Campo>
        <Campo rotulo="E-mail">{f.email || '-'}</Campo>
      </div>
      <Titulo>Endereço</Titulo>
      <div className="row g-2 mb-4">
        <div className="col-12 text-break">
          <div>{linha1}</div>
          <div>{linha2}</div>
        </div>
      </div>
      <Titulo>Dados Contratuais</Titulo>
      <div className="row g-2 mb-4">
        <Campo rotulo="Departamento">
          {f.departamento
            ? rotuloDaOpcao({ rotulo: f.departamento.nome, inativo: f.departamento.inativo })
            : '-'}
        </Campo>
        <Campo rotulo="Cargo">
          {f.cargo ? rotuloDaOpcao({ rotulo: f.cargo.nome, inativo: f.cargo.inativo }) : '-'}
        </Campo>
        <Campo rotulo="Admissão" col="col-md-4">
          {dataBr(f.admissao)}
        </Campo>
        <Campo rotulo="Contrato" col="col-md-4">
          {f.contrato}
        </Campo>
        <Campo rotulo="Status" col="col-md-4">
          <SeloSituacao status={f.status} />
        </Campo>
        {f.desligamento && (
          <Campo rotulo="Desligamento" col="col-md-4">
            {dataBr(f.desligamento)}
          </Campo>
        )}
        {f.afastamento && (
          <Campo rotulo="Afastamento" col="col-md-4">
            {dataBr(f.afastamento)}
          </Campo>
        )}
        {f.retorno && (
          <Campo rotulo="Retorno" col="col-md-4">
            {dataBr(f.retorno)}
          </Campo>
        )}
      </div>
      {f.conselho.sigla !== '' && f.conselho.sigla !== 'N/A' && (
        <>
          <Titulo>Conselho Regional</Titulo>
          <div className="row g-2 mb-4">
            <Campo rotulo="Conselho" col="col-md-4">
              {f.conselho.sigla}
            </Campo>
            <Campo rotulo="Número" col="col-md-4">
              {f.conselho.numero ?? '-'}
            </Campo>
            <Campo rotulo="Validade" col="col-md-4">
              {dataBr(f.conselho.validade)}
            </Campo>
          </div>
        </>
      )}
      <Titulo>Exame Admissional (ASO)</Titulo>
      <div className="row g-2 mb-4">
        <Campo rotulo="Último exame">{dataBr(f.aso.ultimo)}</Campo>
        <Campo rotulo="Próximo exame">{dataBr(f.aso.proximo)}</Campo>
      </div>
      {f.observacoes && (
        <>
          <Titulo>Observações</Titulo>
          <p className="mb-0 rh-texto-livre">{f.observacoes}</p>
        </>
      )}
    </>
  );
}

function AbaSalario({ ficha, salario }: { ficha: Ficha; salario: NonNullable<Ficha['salario']> }) {
  const f = ficha.funcionario;
  const { itens, mais } = useMais(f.id, 'salario', salario.itens, ficha.totais.salario, RH.SalarioDaFicha);
  const { pode } = useRh();
  const { ocupado, executar } = useAcaoDaFicha(f.id);
  const hoje = hojeIso();
  const vigente = salario.itens.find((s) => s.vigencia <= hoje) ?? null;
  const [valor, setValor] = useState('');
  const [vigencia, setVigencia] = useState(hoje);
  const [motivo, setMotivo] = useState('');

  async function lancar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ok = await executar(() =>
      api.post(`/rh/funcionarios/${f.id}/salarios`, RH.MensagemResposta, {
        salary: valor,
        effective_date: vigencia,
        reason: motivo,
      }),
    );
    if (ok) {
      setValor('');
      setMotivo('');
      setVigencia(hojeIso());
    }
  }

  const n = itens.length;
  return (
    <>
      <div className="row g-3 align-items-stretch mb-3">
        <div className="col-md-5">
          <div className="border rounded-3 p-3 h-100 rh-salario-atual">
            <div className="text-muted small text-uppercase fw-semibold">Salário atual</div>
            {vigente ? (
              <>
                <div className="display-6 fw-bold">R$ {reais(Number(vigente.valor))}</div>
                <div className="small text-muted">
                  Vigente desde {dataBr(vigente.vigencia)}
                  {vigente.motivo ? ` · ${vigente.motivo}` : ''}
                </div>
              </>
            ) : (
              <>
                <div className="h4 text-muted mt-2 mb-0">Não informado</div>
                <div className="small text-muted">Lance o primeiro salário para começar o histórico.</div>
              </>
            )}
          </div>
        </div>
        {pode('salary_history.create') && !f.anonimizado && (
          <div className="col-md-7">
            <div className="border rounded-3 p-3 h-100">
              <div className="fw-semibold mb-2">
                <i className="bi bi-plus-circle me-1" aria-hidden="true" />
                Lançar alteração salarial
              </div>
              <form className="row g-2" onSubmit={(e) => void lancar(e)}>
                <div className="col-sm-6">
                  <label className="form-label small mb-1" htmlFor="sh_salary">
                    Novo salário (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="form-control form-control-sm"
                    id="sh_salary"
                    placeholder="0,00"
                    required
                    value={valor}
                    onChange={(e) => setValor(e.target.value)}
                  />
                </div>
                <div className="col-sm-6">
                  <label className="form-label small mb-1" htmlFor="sh_date">
                    Vigência a partir de
                  </label>
                  <input
                    type="date"
                    min={LIMITES_DE_DATA.min}
                    max={LIMITES_DE_DATA.max}
                    className="form-control form-control-sm"
                    id="sh_date"
                    required
                    value={vigencia}
                    onChange={(e) => setVigencia(e.target.value)}
                  />
                </div>
                <div className="col-12">
                  <label className="form-label small mb-1" htmlFor="sh_reason">
                    Motivo
                  </label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    id="sh_reason"
                    maxLength={200}
                    placeholder="Ex.: promoção, dissídio, mudança de função"
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                  />
                </div>
                <div className="col-12">
                  <button type="submit" className="btn btn-primary btn-sm" disabled={ocupado}>
                    <i className="bi bi-check-lg me-1" aria-hidden="true" />
                    Lançar
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
      {n === 0 ? (
        <Vazio>Nenhum lançamento salarial ainda.</Vazio>
      ) : (
        <div className="table-responsive">
          <table className="table table-sm table-hover align-middle">
            <caption className="visually-hidden">Histórico salarial</caption>
            <thead>
              <tr>
                <th scope="col">Vigência</th>
                <th scope="col" className="text-end">
                  Salário
                </th>
                <th scope="col" className="text-end">
                  Variação
                </th>
                <th scope="col">Motivo</th>
                <th scope="col">Registrado por</th>
                {pode('salary_history.delete') && (
                  <th scope="col">
                    <span className="visually-hidden">Ações</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {itens.map((s, i) => {
                const v = Number(s.valor);
                const anterior = i + 1 < n ? Number(itens[i + 1]!.valor) : null;
                const delta = anterior !== null ? v - anterior : null;
                const pct =
                  anterior !== null && anterior > 0 && delta !== null ? (delta / anterior) * 100 : null;
                return (
                  <tr key={s.id}>
                    <td>{dataBr(s.vigencia)}</td>
                    <td className="text-end fw-semibold">R$ {reais(v)}</td>
                    <td className="text-end">
                      {delta === null ? (
                        <span className="text-muted small">—</span>
                      ) : (
                        <span
                          className={`badge ${delta > 0 ? 'bg-success' : delta < 0 ? 'bg-danger' : 'bg-secondary'}`}
                        >
                          {delta >= 0 ? '+' : '−'}R$ {reais(Math.abs(delta))}
                          {pct !== null && ` (${delta >= 0 ? '+' : '−'}${umaCasa(Math.abs(pct))}%)`}
                        </span>
                      )}
                    </td>
                    <td className="small">{s.motivo ? s.motivo : <span className="text-muted">—</span>}</td>
                    <td className="small text-muted">{s.autor || '—'}</td>
                    {pode('salary_history.delete') && (
                      <td className="text-end">
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-action"
                          title="Remover"
                          aria-label={`Remover o lançamento de ${dataBr(s.vigencia)}`}
                          disabled={ocupado}
                          onClick={() => {
                            if (!window.confirm('Remover este lançamento salarial?')) return;
                            void executar(() => api.excluir(`/rh/salarios/${s.id}`, RH.MensagemResposta));
                          }}
                        >
                          <i className="bi bi-trash" aria-hidden="true" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {mais}
        </div>
      )}
    </>
  );
}

function LinkDoArquivo({
  id,
  temArquivo,
  rotulo = 'Baixar',
}: {
  id: number;
  temArquivo: boolean;
  rotulo?: string;
}) {
  if (!temArquivo) return <span className="text-muted">-</span>;
  return (
    <a
      href={urlDoArquivo(BASE, 'document', id)}
      target="_blank"
      rel="noopener"
      className="text-decoration-none"
    >
      <i className="bi bi-download me-1" aria-hidden="true" />
      {rotulo}
    </a>
  );
}

function BotaoExcluirDocumento({
  fichaId,
  docId,
  pergunta,
  titulo,
}: {
  fichaId: number;
  docId: number;
  pergunta: string;
  titulo: string;
}) {
  const { ocupado, executar } = useAcaoDaFicha(fichaId);
  return (
    <button
      type="button"
      className="btn btn-outline-danger btn-action"
      title="Excluir"
      aria-label={`Excluir ${titulo}`}
      disabled={ocupado}
      onClick={() => {
        if (!window.confirm(pergunta)) return;
        void executar(() => api.excluir(`/rh/documentos/${docId}`, RH.MensagemResposta));
      }}
    >
      <i className="bi bi-trash" aria-hidden="true" />
    </button>
  );
}

function AbaDocumentos({ ficha }: { ficha: Ficha }) {
  const { pode } = useRh();
  const { itens, mais } = useMais(
    ficha.funcionario.id,
    'documentos',
    ficha.documentos,
    ficha.totais.documentos,
    RH.DocumentoDaFicha,
  );
  if (itens.length === 0) return <Vazio>Nenhum documento cadastrado.</Vazio>;
  return (
    <div className="table-responsive">
      <table className="table table-sm table-hover">
        <caption className="visually-hidden">Documentos</caption>
        <thead>
          <tr>
            <th scope="col">Tipo</th>
            <th scope="col">Título</th>
            <th scope="col">Arquivo</th>
            <th scope="col">Data</th>
            <th scope="col">
              <span className="visually-hidden">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {itens.map((d) => (
            <tr key={d.id}>
              <td>
                <span className="badge bg-info">{d.tipo}</span>
              </td>
              <td className="text-break">{d.titulo}</td>
              <td>
                <LinkDoArquivo id={d.id} temArquivo={d.temArquivo} />
              </td>
              <td className="text-nowrap">{dataHoraBr(d.enviadoEm)}</td>
              <td>
                {pode('employee_documents.delete') && (
                  <BotaoExcluirDocumento
                    fichaId={ficha.funcionario.id}
                    docId={d.id}
                    pergunta="Excluir este documento?"
                    titulo={d.titulo}
                  />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {mais}
    </div>
  );
}

function AbaDocumentosDoTipo({ ficha, tipo }: { ficha: Ficha; tipo: 'Treinamento' | 'EPI' }) {
  const { pode } = useRh();
  const f = ficha.funcionario;
  const treino = tipo === 'Treinamento';
  const { itens, mais } = useMais(
    f.id,
    treino ? 'treinamentos' : 'epis',
    treino ? ficha.treinamentos : ficha.epis,
    treino ? ficha.totais.treinamentos : ficha.totais.epis,
    RH.DocumentoDaFicha,
  );
  return (
    <>
      {pode('employee_documents.create') && !f.anonimizado && (
        <Link
          className="btn btn-sm btn-outline-primary mb-2"
          to={`/rh/funcionarios/${f.id}/documentos/novo?tipo=${tipo}`}
        >
          <i className="bi bi-plus-lg me-1" aria-hidden="true" />{' '}
          {treino ? 'Novo treinamento' : 'Registrar entrega de EPI'}
        </Link>
      )}
      {itens.length === 0 ? (
        <Vazio>{treino ? 'Nenhum treinamento registrado.' : 'Nenhum EPI registrado.'}</Vazio>
      ) : (
        <div className="table-responsive">
          <table className="table table-sm table-hover">
            <caption className="visually-hidden">{treino ? 'Treinamentos' : 'EPIs'}</caption>
            <thead>
              <tr>
                <th scope="col">{treino ? 'Título' : 'Descrição'}</th>
                <th scope="col">{treino ? 'Arquivo' : 'Comprovante'}</th>
                <th scope="col">Data</th>
                <th scope="col">
                  <span className="visually-hidden">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {itens.map((d) => (
                <tr key={d.id}>
                  <td className="text-break">{d.titulo}</td>
                  <td>
                    <LinkDoArquivo id={d.id} temArquivo={d.temArquivo} />
                  </td>
                  <td className="text-nowrap">{dataHoraBr(d.enviadoEm)}</td>
                  <td>
                    {pode('employee_documents.delete') && (
                      <BotaoExcluirDocumento
                        fichaId={f.id}
                        docId={d.id}
                        pergunta="Excluir?"
                        titulo={d.titulo}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {mais}
        </div>
      )}
    </>
  );
}

const SELO_VENCIMENTO = {
  valido: ['badge-valido', 'Válido'],
  proximo: ['badge-proximo', 'Próximo'],
  vencido: ['badge-vencido', 'Vencido'],
} as const;

function AbaVencimentos({ ficha }: { ficha: Ficha }) {
  const { pode } = useRh();
  const editar = pode('expirations.edit') && !ficha.funcionario.anonimizado;
  const { itens, mais } = useMais(
    ficha.funcionario.id,
    'vencimentos',
    ficha.vencimentos,
    ficha.totais.vencimentos,
    RH.VencimentoDaFicha,
  );
  if (itens.length === 0) return <Vazio>Nenhum vencimento cadastrado.</Vazio>;
  return (
    <div className="table-responsive">
      <table className="table table-sm table-hover">
        <caption className="visually-hidden">Vencimentos</caption>
        <thead>
          <tr>
            <th scope="col">Tipo</th>
            <th scope="col">Título</th>
            <th scope="col">Vencimento</th>
            <th scope="col">Status</th>
            {editar && (
              <th scope="col">
                <span className="visually-hidden">Ações</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {itens.map((v) => {
            const [classe, texto] = SELO_VENCIMENTO[v.situacao];
            return (
              <tr key={v.id}>
                <td>
                  <small>{v.tipo.replaceAll('_', ' ')}</small>
                </td>
                <td className="text-break">{v.titulo}</td>
                <td>{dataBr(v.vence)}</td>
                <td>
                  <span className={`badge ${classe}`}>{texto}</span>
                </td>
                {editar && (
                  <td>
                    <Link
                      to={`/rh/vencimentos/${v.id}`}
                      className="btn btn-outline-primary btn-action"
                      title="Editar"
                      aria-label={`Editar o vencimento ${v.titulo}`}
                    >
                      <i className="bi bi-pencil" aria-hidden="true" />
                    </Link>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {mais}
    </div>
  );
}

function AbaAtestados({ ficha }: { ficha: Ficha }) {
  const { itens, mais } = useMais(
    ficha.funcionario.id,
    'atestados',
    ficha.atestados,
    ficha.totais.atestados,
    RH.AtestadoDaFicha,
  );
  if (itens.length === 0) return <Vazio>Nenhum atestado cadastrado.</Vazio>;
  // XR4: sem certificates.view a API não manda o CID, o médico, o CRM nem o arquivo.
  const clinico = itens.some((a) => a.cid !== undefined);
  return (
    <div className="table-responsive">
      <table className="table table-sm table-hover">
        <caption className="visually-hidden">Atestados</caption>
        <thead>
          <tr>
            <th scope="col">Data</th>
            <th scope="col">Dias</th>
            {clinico && (
              <>
                <th scope="col">CID</th>
                <th scope="col">Médico</th>
                <th scope="col">CRM</th>
                <th scope="col">
                  <span className="visually-hidden">Arquivo</span>
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {itens.map((a) => (
            <tr key={a.id}>
              <td>{dataBr(a.emissao)}</td>
              <td>{a.dias}</td>
              {clinico && (
                <>
                  <td>{a.cid || '-'}</td>
                  <td className="text-break">{a.medico || '-'}</td>
                  <td>{a.crm || '-'}</td>
                  <td>
                    {a.temArquivo && (
                      <a
                        href={urlDoArquivo(BASE, 'certificate', a.id)}
                        target="_blank"
                        rel="noopener"
                        className="btn btn-outline-primary btn-action"
                        title="Baixar"
                        aria-label={`Baixar o atestado de ${dataBr(a.emissao)}`}
                      >
                        <i className="bi bi-download" aria-hidden="true" />
                      </a>
                    )}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {mais}
    </div>
  );
}

function AbaPontos({ ficha }: { ficha: Ficha }) {
  const { pode } = useRh();
  const f = ficha.funcionario;
  const { ocupado, executar } = useAcaoDaFicha(f.id);
  const [pontos, setPontos] = useState('1');
  const [categoria, setCategoria] = useState('');
  const [motivo, setMotivo] = useState('');
  const total = ficha.pontos.total;
  const { itens, mais } = useMais(f.id, 'pontos', ficha.pontos.itens, ficha.totais.pontos, RH.PontoDaFicha);

  async function lancar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ok = await executar(() =>
      api.post(`/rh/funcionarios/${f.id}/pontos`, RH.MensagemResposta, {
        points: pontos,
        category: categoria,
        reason: motivo,
      }),
    );
    if (ok) {
      setPontos('1');
      setCategoria('');
      setMotivo('');
    }
  }

  return (
    <>
      <div className="d-flex justify-content-between align-items-center mb-3">
        <div>
          <span className="text-muted small">Saldo atual</span>
          <p className={`h3 mb-0 ${total >= 0 ? 'text-success' : 'text-danger'}`}>{sinal(total)} pts</p>
        </div>
      </div>
      {pode('scores.create') && !f.anonimizado && (
        <form
          className="border rounded p-3 mb-3 bg-light"
          onSubmit={(e) => void lancar(e)}
          aria-label="Lançar pontos"
        >
          <div className="row g-2 align-items-end">
            <div className="col-md-2">
              <label className="form-label small" htmlFor="rh-pontos">
                Pontos
              </label>
              <input
                id="rh-pontos"
                type="number"
                className="form-control"
                required
                min={-L.pontosMaximo}
                max={L.pontosMaximo}
                placeholder="Positivo ou negativo"
                value={pontos}
                onChange={(e) => setPontos(e.target.value)}
              />
            </div>
            <div className="col-md-3">
              <label className="form-label small" htmlFor="rh-pontos-categoria">
                Categoria (opcional)
              </label>
              <input
                id="rh-pontos-categoria"
                type="text"
                className="form-control"
                placeholder="Ex: Disciplina"
                maxLength={50}
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
              />
            </div>
            <div className="col-md-5">
              <label className="form-label small" htmlFor="rh-pontos-motivo">
                Motivo
              </label>
              <input
                id="rh-pontos-motivo"
                type="text"
                className="form-control"
                required
                placeholder="Justifique o lançamento"
                maxLength={L.caracteresMotivoPontos}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </div>
            <div className="col-md-2">
              <button type="submit" className="btn btn-primary w-100" disabled={ocupado}>
                <i className="bi bi-plus-lg" aria-hidden="true" /> Lançar
              </button>
            </div>
          </div>
        </form>
      )}
      {itens.length === 0 ? (
        <Vazio>Nenhum lançamento ainda.</Vazio>
      ) : (
        <div className="table-responsive">
          <table className="table table-sm table-hover">
            <caption className="visually-hidden">Lançamentos de pontos</caption>
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Pontos</th>
                <th scope="col">Categoria</th>
                <th scope="col">Motivo</th>
                <th scope="col">Lançado por</th>
                <th scope="col">
                  <span className="visually-hidden">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {itens.map((p) => (
                <tr key={p.id}>
                  <td className="text-nowrap">{dataHoraBr(p.data)}</td>
                  <td>
                    <strong className={p.pontos >= 0 ? 'text-success' : 'text-danger'}>
                      {sinal(p.pontos)}
                    </strong>
                  </td>
                  <td>{p.categoria || '-'}</td>
                  <td className="rh-texto-livre text-break">{p.motivo}</td>
                  <td>{p.autor || '-'}</td>
                  <td>
                    {pode('scores.delete') && (
                      <button
                        type="button"
                        className="btn btn-outline-danger btn-action"
                        title="Remover"
                        aria-label={`Remover o lançamento de ${dataHoraBr(p.data)}`}
                        disabled={ocupado}
                        onClick={() => {
                          if (!window.confirm('Remover este lançamento?')) return;
                          void executar(() => api.excluir(`/rh/pontos/${p.id}`, RH.MensagemResposta));
                        }}
                      >
                        <i className="bi bi-trash" aria-hidden="true" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {mais}
        </div>
      )}
    </>
  );
}

function AbaElogios({ ficha }: { ficha: Ficha }) {
  const { pode } = useRh();
  const f = ficha.funcionario;
  const { ocupado, executar } = useAcaoDaFicha(f.id);
  const [de, setDe] = useState('');
  const [mensagem, setMensagem] = useState('');
  const { itens, mais } = useMais(f.id, 'elogios', ficha.elogios, ficha.totais.elogios, RH.ElogioDaFicha);

  async function registrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ok = await executar(() =>
      api.post(`/rh/funcionarios/${f.id}/elogios`, RH.MensagemResposta, {
        compliment_from: de,
        message: mensagem,
      }),
    );
    if (ok) {
      setDe('');
      setMensagem('');
    }
  }

  return (
    <>
      {pode('compliments.create') && !f.anonimizado && (
        <form
          className="border rounded p-3 mb-3 bg-light"
          onSubmit={(e) => void registrar(e)}
          aria-label="Registrar elogio"
        >
          <div className="row g-2 align-items-end">
            <div className="col-md-4">
              <label className="form-label small" htmlFor="rh-elogio-de">
                De (opcional)
              </label>
              <input
                id="rh-elogio-de"
                type="text"
                className="form-control"
                placeholder="Cliente, paciente, colega, etc."
                maxLength={200}
                value={de}
                onChange={(e) => setDe(e.target.value)}
              />
            </div>
            <div className="col-md-6">
              <label className="form-label small" htmlFor="rh-elogio-mensagem">
                Mensagem
              </label>
              <input
                id="rh-elogio-mensagem"
                type="text"
                className="form-control"
                required
                placeholder="Descreva o elogio"
                maxLength={L.caracteresElogio}
                value={mensagem}
                onChange={(e) => setMensagem(e.target.value)}
              />
            </div>
            <div className="col-md-2">
              <button type="submit" className="btn btn-primary w-100" disabled={ocupado}>
                <i className="bi bi-heart" aria-hidden="true" /> Registrar
              </button>
            </div>
          </div>
        </form>
      )}
      {itens.length === 0 ? (
        <Vazio>Nenhum elogio registrado ainda.</Vazio>
      ) : (
        itens.map((c) => (
          <div className="border-start border-4 border-warning ps-3 mb-3" key={c.id}>
            <p className="mb-1 rh-texto-livre text-break">
              <i className="bi bi-quote text-warning" aria-hidden="true" /> {c.mensagem}
            </p>
            <small className="text-muted">
              {c.de && (
                <>
                  de <strong>{c.de}</strong> &middot;{' '}
                </>
              )}
              {dataHoraBr(c.data)}
              {c.autor && ` · registrado por ${c.autor}`}
            </small>
            {pode('compliments.delete') && (
              <button
                type="button"
                className="btn btn-link btn-sm text-danger p-0 ms-2"
                aria-label="Remover elogio"
                disabled={ocupado}
                onClick={() => {
                  if (!window.confirm('Remover elogio?')) return;
                  void executar(() => api.excluir(`/rh/elogios/${c.id}`, RH.MensagemResposta));
                }}
              >
                <i className="bi bi-trash" aria-hidden="true" />
              </button>
            )}
          </div>
        ))
      )}
      {mais}
    </>
  );
}

function AbaHistorico({ ficha }: { ficha: Ficha }) {
  const { itens, mais } = useMais(
    ficha.funcionario.id,
    'historico',
    ficha.historico,
    ficha.totais.historico,
    RH.RegistroDoHistorico,
  );
  if (itens.length === 0) return <Vazio>Nenhum registro no histórico.</Vazio>;
  return (
    <>
      <ol className="list-unstyled mb-0">
        {itens.map((r) => (
          <li className="d-flex mb-3" key={r.id}>
            <div className="me-3 text-center rh-linha-tempo-data">
              <small className="text-muted">{dataBr(r.data)}</small>
            </div>
            <div className="border-start border-2 border-primary ps-3">
              <span className="badge bg-primary mb-1">{ucfirst(r.tipo.replaceAll('_', ' '))}</span>
              <p className="mb-0 small text-break">{r.descricao}</p>
              {r.autor && <small className="text-muted">por {r.autor}</small>}
            </div>
          </li>
        ))}
      </ol>
      {mais}
    </>
  );
}
