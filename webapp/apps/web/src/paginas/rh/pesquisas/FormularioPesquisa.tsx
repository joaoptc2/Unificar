/**
 * Nova e editar pesquisa — V/surveys/form.php (RHC40–RHC44; XR211, DR206).
 * Os dados à esquerda, o construtor de perguntas à direita (o componente de
 * perguntas, RHC52). A nova começa com uma pergunta de avaliação; com
 * respostas, as perguntas ficam somente leitura. A escolha com menos de 2
 * opções é barrada aqui, como no PHP; o resto o servidor confere e a recusa
 * fica no formulário, com o que foi digitado.
 */
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import {
  ConstrutorDePerguntas,
  escolhasIncompletas,
  novaPergunta,
  paraEdicao,
  paraEnvio,
  type PerguntaEditada,
} from '../../../componentes/perguntas/Perguntas';
import { useTituloDaTela } from '../../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  ErrosDoFormulario,
  FalhaNoCartao,
  LIMITES_DE_DATA,
  SemPermissao,
  textoDoErro,
  useRh,
} from '../comum';
import { Cabecalho, CHAVE_C, dataHoraCurta, LC, MC, OpcoesDeDepartamento, useAvisoAoSair } from '../parteC';

const ESCOLHA_INCOMPLETA = 'Perguntas de escolha precisam de ao menos 2 opções (uma por linha).';

export function FormularioPesquisa() {
  const { pode } = useRh();
  const id = Number(useParams().id ?? 0);
  const edicao = id > 0;
  const permitido = pode('surveys.view') && (edicao ? pode('surveys.edit') : pode('surveys.create'));
  const consulta = useQuery({
    queryKey: [...CHAVE_C.pesquisas, 'formulario', id],
    queryFn: async () =>
      edicao
        ? api.get(`/rh/pesquisas/${id}/edicao`, RH.EdicaoPesquisa)
        : {
            pesquisa: null,
            perguntas: [],
            congeladas: false,
            opcoes: await api.get('/rh/pesquisas/opcoes', RH.OpcoesPesquisa),
          },
    enabled: permitido,
    retry: false,
    refetchOnWindowFocus: false,
  });
  useTituloDaTela(edicao ? 'Editar Pesquisa' : 'Nova Pesquisa');
  if (!permitido) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return (
      <>
        <div className="alert alert-danger" role="alert">
          {MC.pesquisaNaoEncontrada}
        </div>
        <Link to="/rh/pesquisas" className="btn btn-outline-secondary btn-sm">
          Voltar
        </Link>
      </>
    );
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  const d = consulta.data;
  return (
    <Formulario
      p={d.pesquisa}
      perguntasIniciais={d.perguntas}
      congeladas={d.congeladas}
      departamentos={d.opcoes.departamentos}
    />
  );
}

function Formulario({
  p,
  perguntasIniciais,
  congeladas,
  departamentos,
}: {
  p: RH.PesquisaEdicao | null;
  perguntasIniciais: RH.PerguntaDaPesquisa[];
  congeladas: boolean;
  departamentos: RH.OpcaoRh[];
}) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [v, setV] = useState({
    titulo: p?.titulo ?? '',
    descricao: p?.descricao ?? '',
    tipo: String(p?.tipo ?? 'clima'),
    situacao: String(p?.situacao ?? 'rascunho'),
    inicio: p?.inicio ?? '',
    fim: p?.fim ?? '',
    departamentoId: p?.departamentoId ? String(p.departamentoId) : '',
    anonima: p ? p.anonima : true,
    portal: p ? p.portal : true,
    enviarEmail: p?.enviarEmail ?? false,
  });
  const [perguntas, setPerguntas] = useState<PerguntaEditada[]>(() =>
    perguntasIniciais.length > 0
      ? perguntasIniciais.map(paraEdicao)
      : congeladas
        ? []
        : [novaPergunta('rating')],
  );
  // web1-03: campos ou perguntas mexidos perguntam antes de sair.
  const [inicial] = useState(() => JSON.stringify({ v, perguntas }));
  const aviso = useAvisoAoSair(() => JSON.stringify({ v, perguntas }) !== inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enviado = !!p?.emailEnviadoEm;

  const texto = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((a) => ({ ...a, [k]: e.target.value }));
  const marca = (k: keyof typeof v) => (e: { target: { checked: boolean } }) =>
    setV((a) => ({ ...a, [k]: e.target.checked }));

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    if (!congeladas && escolhasIncompletas(perguntas)) {
      setErro(ESCOLHA_INCOMPLETA);
      return;
    }
    setErro(null);
    const corpo = {
      titulo: v.titulo,
      descricao: v.descricao,
      tipo: v.tipo,
      situacao: v.situacao,
      inicio: v.inicio,
      fim: v.fim,
      departamentoId: v.departamentoId,
      anonima: v.anonima ? '1' : '',
      portal: v.portal ? '1' : '',
      enviarEmail: (enviado ? p?.enviarEmail : v.enviarEmail) ? '1' : '',
      perguntas: perguntas.map(paraEnvio),
    };
    setEnviando(true);
    try {
      const r = p
        ? await api.put(`/rh/pesquisas/${p.id}`, RH.GravacaoParteC, corpo)
        : await api.post('/rh/pesquisas', RH.GravacaoParteC, corpo);
      aviso.liberar();
      await cliente.invalidateQueries({ queryKey: CHAVE_C.pesquisas });
      avisarRh('sucesso', r.mensagem, '/rh/pesquisas');
      void navegar('/rh/pesquisas');
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <Cabecalho icone="bi-clipboard-data" titulo={p ? 'Editar Pesquisa' : 'Nova Pesquisa'}>
        <Link to="/rh/pesquisas" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      <ErrosDoFormulario erro={erro} />
      <form onSubmit={(e) => void salvar(e)} aria-label={p ? 'Editar pesquisa' : 'Nova pesquisa'}>
        <div className="row g-3">
          <div className="col-lg-4">
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <i className="bi bi-info-circle me-1" aria-hidden="true" /> Dados da pesquisa
              </div>
              <div className="card-body">
                <div className="mb-3">
                  <label className="form-label required" htmlFor="pesq-titulo">
                    Título
                  </label>
                  <input
                    id="pesq-titulo"
                    type="text"
                    className="form-control"
                    required
                    maxLength={LC.caracteresTituloPesquisa}
                    value={v.titulo}
                    onChange={texto('titulo')}
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="pesq-descricao">
                    Descrição / instruções
                  </label>
                  <textarea
                    id="pesq-descricao"
                    className="form-control"
                    rows={3}
                    value={v.descricao}
                    onChange={texto('descricao')}
                  />
                </div>
                <div className="row g-2 mb-3">
                  <div className="col-6">
                    <label className="form-label" htmlFor="pesq-tipo">
                      Tipo
                    </label>
                    <select id="pesq-tipo" className="form-select" value={v.tipo} onChange={texto('tipo')}>
                      {RH.TIPOS_PESQUISA.map((t) => (
                        <option key={t} value={t}>
                          {RH.ROTULOS_TIPO_PESQUISA[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-6">
                    <label className="form-label" htmlFor="pesq-situacao">
                      Status
                    </label>
                    <select
                      id="pesq-situacao"
                      className="form-select"
                      value={v.situacao}
                      onChange={texto('situacao')}
                    >
                      {RH.SITUACOES_PESQUISA.map((s) => (
                        <option key={s} value={s}>
                          {RH.ROTULOS_SITUACAO_PESQUISA[s]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-6">
                    <label className="form-label" htmlFor="pesq-inicio">
                      Início
                    </label>
                    <input
                      id="pesq-inicio"
                      type="date"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      className="form-control"
                      value={v.inicio}
                      onChange={texto('inicio')}
                    />
                  </div>
                  <div className="col-6">
                    <label className="form-label" htmlFor="pesq-fim">
                      Fim
                    </label>
                    <input
                      id="pesq-fim"
                      type="date"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      className="form-control"
                      value={v.fim}
                      onChange={texto('fim')}
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <i className="bi bi-people me-1" aria-hidden="true" /> Público e divulgação
              </div>
              <div className="card-body">
                <div className="mb-3">
                  <label className="form-label" htmlFor="pesq-departamento">
                    Departamento-alvo
                  </label>
                  <select
                    id="pesq-departamento"
                    className="form-select"
                    value={v.departamentoId}
                    onChange={texto('departamentoId')}
                  >
                    <option value="">Todos os departamentos</option>
                    <OpcoesDeDepartamento opcoes={departamentos} />
                  </select>
                </div>
                <div className="form-check form-switch mb-2">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="pesq-anonima"
                    checked={v.anonima}
                    onChange={marca('anonima')}
                  />
                  <label className="form-check-label" htmlFor="pesq-anonima">
                    <i className="bi bi-incognito me-1" aria-hidden="true" />
                    Anônima (respostas sem identificação)
                  </label>
                </div>
                <div className="form-check form-switch mb-2">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="pesq-portal"
                    checked={v.portal}
                    onChange={marca('portal')}
                  />
                  <label className="form-check-label" htmlFor="pesq-portal">
                    <i className="bi bi-person-badge me-1" aria-hidden="true" />
                    Exibir na Minha Área (portal)
                  </label>
                </div>
                <div className="form-check form-switch">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="pesq-email"
                    checked={enviado ? !!p?.enviarEmail : v.enviarEmail}
                    disabled={enviado}
                    aria-describedby="pesq-email-dica"
                    onChange={marca('enviarEmail')}
                  />
                  <label className="form-check-label" htmlFor="pesq-email">
                    <i className="bi bi-envelope me-1" aria-hidden="true" />
                    Enviar por e-mail ao ativar
                  </label>
                  {enviado ? (
                    <div className="form-text text-success" id="pesq-email-dica">
                      E-mails enfileirados em {dataHoraCurta(p?.emailEnviadoEm)}.
                    </div>
                  ) : (
                    <div className="form-text" id="pesq-email-dica">
                      Link direto para responder, aos funcionários com e-mail real.
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="d-grid gap-2 mb-3">
              <button type="submit" className="btn btn-primary" disabled={enviando}>
                <i className="bi bi-check-lg me-1" aria-hidden="true" />{' '}
                {enviando ? 'Salvando…' : p ? 'Salvar alterações' : 'Criar pesquisa'}
              </button>
              <Link to="/rh/pesquisas" className="btn btn-outline-secondary">
                Cancelar
              </Link>
            </div>
          </div>
          <div className="col-lg-8">
            <ConstrutorDePerguntas perguntas={perguntas} aoMudar={setPerguntas} congeladas={congeladas} />
          </div>
        </div>
      </form>
    </>
  );
}
