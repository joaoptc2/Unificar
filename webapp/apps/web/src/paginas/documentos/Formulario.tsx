/**
 * Formulário de documento — M/views/documents/form.php e
 * assets/documentos/doc-form.js (D36–D46): controlado × não controlado,
 * arquivo enviado × escrito no sistema (o editor do piloto com o layout,
 * a fonte, o tamanho e a capa), status inicial, notas da alteração.
 *
 * - Um multipart só, como o formulário do PHP (§3.2): os campos e, quando há,
 *   o arquivo. O servidor lê e valida tudo de novo (D47–D57).
 * - Os editores nascem quando a origem "Escrever no sistema" é escolhida (o
 *   initEditors do doc-form.js), com as fontes do layout daquele momento; o
 *   HTML enviado é o que a próxima abertura monta (htmlParaGravar, R31) —
 *   abrir e salvar sem mexer não gera versão (DOC-11).
 * - Com erro, a tela continua com o que foi preenchido e mostra as mensagens
 *   num aviso só, uma por linha (X9).
 * - Como no PHP (noWarn nos dois editores), sair sem salvar não pergunta; o
 *   "sujo" fica registrado só para a sessão não adotar outra pessoa nem a
 *   troca de senha no meio do preenchimento (web-15, web-17).
 *
 * Carregado sob demanda (o Quill só vai para quem abre o formulário).
 */
// O quill.snow.css ANTES do doc-editor.css (web-10).
import 'quill/dist/quill.snow.css';
import '../../estilos/doc-editor.css';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos, type ConfigEditor } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisarDocumentos, VoltarComAviso } from '../../avisos';
import { EditorDeDocumento, type ControleDoEditor } from '../../componentes/editor/EditorDeDocumento';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { orientacaoBr } from '../../formatos';
import { useChaveDoMenu } from '../../menus';
import { registrarAlteracoes } from '../../sessao';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, M, PaginaDeErroDoModulo, useDocumentos } from './comum';
import { aoTrocarFocoNestaAba, useConferirFoco } from './SeletorDeSetor';
import { chaveDoDetalhe } from './Visualizacao';

const D = Documentos;

/** Sem categoria ativa, o campo de texto com estas sugestões (form.php:103-108). */
const SUGESTOES_CATEGORIA = [
  'Políticas',
  'Protocolos Clínicos',
  'POPs',
  'Manuais',
  'Contratos',
  'Alvarás e Licenças',
  'Certificações',
  'Outros',
];

/** web-11: o arquivo escolhido não pode mais ser lido (movido, apagado, pendrive retirado). */
const ARQUIVO_ILEGIVEL =
  'Não foi possível ler o arquivo escolhido (ele pode ter sido movido ou apagado). Escolha o arquivo de novo.';

/** fillSelect do doc-form.js: o desejado se estiver na lista; senão a reserva; senão o primeiro. */
function escolher(lista: readonly string[], desejado: string, reserva: string): string {
  if (lista.includes(desejado)) return desejado;
  if (reserva && lista.includes(reserva)) return reserva;
  return lista[0] ?? '';
}

export function Formulario() {
  const { pode } = useDocumentos();
  const { id: param } = useParams();
  const [params] = useSearchParams();
  const id = param === undefined ? null : Number(param);
  // ?tipo=nao-controlado → não controlado; qualquer outro valor → controlado (D36).
  const tipo = params.get('tipo') ?? '';
  const precisa = id === null ? 'documents.create' : 'documents.edit';
  const valido = id === null || (Number.isInteger(id) && id > 0);

  const consulta = useQuery({
    queryKey: ['documentos-formulario', id ?? 'novo', id === null ? tipo : ''],
    queryFn: () =>
      api.get(
        id === null
          ? `/documentos/formulario${tipo ? `?tipo=${encodeURIComponent(tipo)}` : ''}`
          : `/documentos/documentos/${id}/formulario`,
        D.DadosFormularioDocumento,
      ),
    enabled: pode(precisa) && valido,
    retry: false,
    // O formulário não recarrega sozinho (o texto digitado se perderia).
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const controlado = consulta.data?.controlado ?? tipo !== 'nao-controlado';
  useTituloDaTela(
    id !== null
      ? 'Editar documento'
      : controlado
        ? 'Novo documento controlado'
        : 'Novo documento não controlado',
  );
  useChaveDoMenu(consulta.data ? (controlado ? 'documents' : 'documents-uncontrolled') : null);

  // A permissão vem antes da existência do documento (core_require primeiro).
  if (!pode(precisa)) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;
  if (!valido || (consulta.error instanceof ErroDaApi && consulta.error.status === 404)) {
    return (
      <VoltarComAviso
        documentos
        tipo="erro"
        texto={M.documentoNaoEncontrado}
        para="/documentos/controlados"
      />
    );
  }
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  if (consulta.isPending) return <Carregando />;
  return <FormularioDoDocumento dados={consulta.data} />;
}

function FormularioDoDocumento({ dados }: { dados: Documentos.DadosFormularioDocumento }) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const doc = dados.documento;
  const editando = doc !== null;
  // web-03: no novo, o setor pré-escolhido é o foco que o servidor aplicou.
  useConferirFoco(editando ? undefined : (dados.setorPadraoId ?? 0));
  const controlado = dados.controlado;
  const lista = controlado ? '/documentos/controlados' : '/documentos/nao-controlados';
  const temLayouts = dados.layoutsPagina.length > 0;

  // Layout pré-escolhido (form.php:13-17); um layout inativo não está na
  // lista e o select fica no primeiro, como o navegador faz no PHP.
  const layoutInicial = dados.layoutsPagina.some((l) => l.id === dados.layoutAtualId)
    ? String(dados.layoutAtualId)
    : dados.layoutsPagina[0]
      ? String(dados.layoutsPagina[0].id)
      : '';
  const configDo = (lid: string): ConfigEditor | null =>
    dados.layoutsPagina.find((l) => String(l.id) === lid)?.config ?? null;
  const config0 = configDo(layoutInicial);

  const [titulo, setTitulo] = useState(doc?.titulo ?? '');
  const [codigo, setCodigo] = useState(doc?.codigo ?? '');
  const [categoria, setCategoria] = useState(doc?.categoria ?? '');
  const [setorId, setSetorId] = useState(dados.setorPadraoId ? String(dados.setorPadraoId) : '');
  const [responsavel, setResponsavel] = useState(doc?.responsavel ?? '');
  const [orgao, setOrgao] = useState(doc?.orgaoEmissor ?? '');
  const [validade, setValidade] = useState(doc?.validade ?? '');
  const [avisoDias, setAvisoDias] = useState(String(doc?.avisoDias ?? D.AVISO_DIAS.padrao));
  const [revisaoMeses, setRevisaoMeses] = useState(String(doc?.revisaoMeses ?? D.REVISAO_MESES.padrao));
  const [baseLegal, setBaseLegal] = useState(doc?.baseLegal ?? '');
  const [confidencialidade, setConfidencialidade] = useState<string>(doc?.confidencialidade ?? 'internal');
  const [observacoes, setObservacoes] = useState(doc?.observacoes ?? '');
  const [origem, setOrigem] = useState<Documentos.OrigemDocumento>(
    doc?.origem === 'editor' ? 'editor' : 'upload',
  );
  const [layoutId, setLayoutId] = useState(layoutInicial);
  const [fonte, setFonte] = useState(() =>
    config0 ? escolher(config0.fontes, dados.fonteAtual || config0.fontePadrao, config0.fontePadrao) : '',
  );
  const [tamanho, setTamanho] = useState(() =>
    config0
      ? escolher(config0.tamanhos, dados.tamanhoAtual || config0.tamanhoPadrao, config0.tamanhoPadrao)
      : '',
  );
  // Capa inativa não está na lista: o select fica em "Sem capa", como no PHP.
  const [capaId, setCapaId] = useState(
    dados.capaAtualId && dados.layoutsCapa.some((l) => l.id === dados.capaAtualId)
      ? String(dados.capaAtualId)
      : '',
  );
  const [notas, setNotas] = useState('');
  const [status, setStatus] = useState<string>(dados.podeAprovar ? 'approved' : 'pending_review');
  const [salvando, setSalvando] = useState(false);
  // web-12: porcentagem do arquivo que já subiu (null = sem arquivo subindo).
  const [progresso, setProgresso] = useState<number | null>(null);
  const estadoDoEnvio = useRef<HTMLDivElement>(null);
  const enviandoArquivo = progresso !== null;
  // O botão desabilitado perderia o foco para o <body>: o foco vai para o
  // estado do envio, que o leitor de tela anuncia (WCAG 4.1.3). Num efeito,
  // depois do commit: a leitura de um byte do arquivo (web-11) vem antes, com
  // await, e um requestAnimationFrame podia rodar antes de o estado existir
  // na tela (sob carga o foco ficava no <body>).
  useEffect(() => {
    if (enviandoArquivo) estadoDoEnvio.current?.focus();
  }, [enviandoArquivo]);
  // Os editores nascem com a origem "editor" (initEditors) e não somem mais.
  const [editoresProntos, setEditoresProntos] = useState(origem === 'editor');
  const [configDosEditores, setConfigDosEditores] = useState(config0);

  const arquivo = useRef<HTMLInputElement>(null);
  const conteudo = useRef<ControleDoEditor>(null);
  const capa = useRef<ControleDoEditor>(null);
  const tocado = useRef(false);
  const envio = useRef<AbortController | null>(null);
  const config = configDo(layoutId);

  // web-08: o editor da capa também é preenchimento — mexer só nela conta
  // como "algo por salvar" (a faixa de outra pessoa e o aviso ao sair da sessão).
  useEffect(
    () =>
      registrarAlteracoes(
        () => tocado.current || (conteudo.current?.sujo() ?? false) || (capa.current?.sujo() ?? false),
      ),
    [],
  );

  // fid-07: no PHP, trocar o "Setor em foco" com o formulário novo aberto
  // desenha a página de novo com o setor novo pré-escolhido. Aqui o que foi
  // digitado fica, e o campo Setor acompanha o foco — enquanto a pessoa não
  // escolheu um setor ela mesma (aí a escolha dela vale).
  // v3-telas_fidelidade-02: só a troca feita no seletor DESTA aba. Antes o
  // campo seguia a consulta do foco, que é buscada de novo quando a janela
  // volta a ter foco (ou a rede volta): o foco trocado em outra aba mudava o
  // setor do formulário já preenchido, e o documento ia para esse setor.
  const setorEscolhido = useRef(false);
  useEffect(() => {
    if (editando) return;
    return aoTrocarFocoNestaAba((foco) => {
      if (setorEscolhido.current) return;
      if (foco === 0) setSetorId('');
      else if (dados.setores.some((x) => x.id === foco)) setSetorId(String(foco));
    });
  }, [editando, dados.setores]);
  // web-01: sair do formulário (Cancelar, Voltar, outro link) no meio do envio
  // cancela o envio, como o navegador faz com o POST do PHP: nada é gravado
  // se o servidor ainda não terminou, e a tela não é levada depois para o
  // documento nem mostra aviso.
  useEffect(() => () => envio.current?.abort(), []);

  /** Marca o formulário como alterado (para a sessão) e devolve o valor. */
  function mudou<T>(f: (v: T) => void) {
    return (v: T) => {
      tocado.current = true;
      f(v);
    };
  }

  function trocarOrigem(nova: Documentos.OrigemDocumento) {
    tocado.current = true;
    setOrigem(nova);
    if (nova === 'editor' && !editoresProntos) {
      setConfigDosEditores(configDo(layoutId));
      setEditoresProntos(true);
    }
  }

  // Trocar o layout recarrega fontes e tamanhos, mantendo a escolha quando ela existe no novo (D41).
  function trocarLayout(novo: string) {
    tocado.current = true;
    const c = configDo(novo);
    setLayoutId(novo);
    if (c) {
      setFonte((atual) => escolher(c.fontes, atual, c.fontePadrao));
      setTamanho((atual) => escolher(c.tamanhos, atual, c.tamanhoPadrao));
    }
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (salvando) return;
    const f = new FormData();
    f.set('controlado', controlado ? '1' : '0');
    f.set('codigo', codigo);
    f.set('titulo', titulo);
    f.set('categoria', categoria);
    f.set('setorId', setorId);
    f.set('responsavel', responsavel);
    if (controlado) {
      f.set('orgaoEmissor', orgao);
      f.set('validade', validade);
      f.set('avisoDias', avisoDias);
      f.set('revisaoMeses', revisaoMeses);
      f.set('baseLegal', baseLegal);
    }
    f.set('confidencialidade', confidencialidade);
    f.set('observacoes', observacoes);
    // fid-08: sem layout de página, o rádio "Escrever no sistema" sai
    // desabilitado, e o navegador não envia campo desabilitado — o PHP lê a
    // origem padrão ("upload"). O mesmo aqui: a mensagem é a do PHP.
    if (temLayouts || origem !== 'editor') f.set('origem', origem);
    if (temLayouts) {
      f.set('layoutId', layoutId);
      f.set('fonte', fonte);
      f.set('tamanho', tamanho);
      f.set('capaLayoutId', capaId);
    }
    if (origem === 'editor') {
      // DocEditor.html (R31); capa sem capa escolhida vai vazia (D46).
      f.set('conteudoHtml', conteudo.current?.html() ?? doc?.conteudoHtml ?? '');
      f.set('capaHtml', capaId ? (capa.current?.html() ?? doc?.capaHtml ?? '') : '');
    }
    if (editando) f.set('notasVersao', notas);
    if (!editando && controlado) f.set('status', status);
    const escolhido = origem === 'upload' ? arquivo.current?.files?.[0] : undefined;
    if (escolhido) {
      // web-11: o navegador guarda só a referência ao arquivo; se ele foi
      // movido depois de escolhido, o envio falha como se fosse a rede (e
      // repetir dá o mesmo). Lê um byte antes: sem leitura, a causa certa e o
      // campo limpo para escolher de novo.
      // (O Chromium não dá erro no pedaço de um arquivo que sumiu — devolve
      // vazio — e passa a dizer tamanho 0: um byte pedido de um arquivo que
      // não é vazio tem de vir; o "vazio" é lido inteiro, que no sumido falha.)
      let legivel: boolean;
      try {
        legivel =
          escolhido.size === 0
            ? (await escolhido.arrayBuffer()).byteLength === 0
            : (await escolhido.slice(0, 1).arrayBuffer()).byteLength === 1;
      } catch {
        legivel = false;
      }
      if (!legivel) {
        if (arquivo.current) arquivo.current.value = '';
        avisarDocumentos('erro', ARQUIVO_ILEGIVEL);
        window.scrollTo(0, 0);
        return;
      }
      f.set(D.CAMPO_ARQUIVO_DOCUMENTO, escolhido, escolhido.name);
    }

    const controle = new AbortController();
    envio.current = controle;
    const opcoes = {
      sinal: controle.signal,
      ...(escolhido
        ? {
            aoProgresso: (enviados: number, total: number) =>
              setProgresso(Math.floor((enviados / total) * 100)),
          }
        : {}),
    };
    if (escolhido) {
      // O botão desabilitado perderia o foco para o <body>: o foco vai para o
      // estado do envio, que o leitor de tela anuncia (WCAG 4.1.3). O arquivo
      // já foi lido acima (await), então isto corre fora do evento do envio e
      // o React desenharia o estado depois; com um requestAnimationFrame o
      // foco podia ser pedido antes de o <div> existir e ficava no <body>
      // (web-12 com a máquina carregada). O flushSync põe o estado na tela já
      // aqui, e o foco vai em seguida.
      flushSync(() => {
        setSalvando(true);
        setProgresso(0);
      });
      estadoDoEnvio.current?.focus();
    } else {
      setSalvando(true);
    }
    try {
      const r = doc
        ? await api.formulario(
            'PUT',
            `/documentos/documentos/${doc.id}`,
            D.GravacaoDocumentoResposta,
            f,
            opcoes,
          )
        : await api.formulario('POST', '/documentos/documentos', D.GravacaoDocumentoResposta, f, opcoes);
      // Cancelado depois de a resposta chegar: a pessoa já saiu do formulário.
      if (controle.signal.aborted) return;
      tocado.current = false;
      conteudo.current?.marcarLimpo();
      capa.current?.marcarLimpo();
      const destino = `/documentos/${r.id}`;
      avisarDocumentos('sucesso', r.mensagem, destino);
      cliente.removeQueries({ queryKey: chaveDoDetalhe(r.id) });
      await cliente.invalidateQueries({ queryKey: CHAVE });
      await navegar(destino);
    } catch (falha) {
      if (controle.signal.aborted) return;
      if (falha instanceof ErroDaApi && falha.status === 404) {
        avisarDocumentos('erro', falha.message, '/documentos/controlados');
        await navegar('/documentos/controlados');
        return;
      }
      // X9: o que foi preenchido continua na tela.
      avisarDocumentos('erro', falha instanceof ErroDaApi ? falha.message : M.erroSalvarDocumento);
      window.scrollTo(0, 0);
      setSalvando(false);
      setProgresso(null);
    }
  }

  const categoriasNomes = dados.categorias.map((c) => c.nome);
  const folha = configDosEditores ?? config;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className={`bi ${editando ? 'bi-pencil' : 'bi-plus-circle'} me-2`} aria-hidden="true" />{' '}
          {editando ? 'Editar documento' : 'Novo documento'}{' '}
          <span className={`badge ${controlado ? 'bg-primary' : 'bg-secondary'} ms-2 doc-selo-titulo`}>
            {controlado ? 'Controlado' : 'Não controlado'}
          </span>
        </h1>
        <div className="d-flex gap-2 flex-wrap">
          {!editando && (
            <div className="btn-group btn-group-sm" role="group" aria-label="Tipo de documento">
              <Link
                to="/documentos/novo"
                className={`btn ${controlado ? 'btn-primary' : 'btn-outline-primary'}`}
                aria-current={controlado ? 'page' : undefined}
              >
                <i className="bi bi-shield-check me-1" aria-hidden="true" />
                Controlado
              </Link>
              <Link
                to="/documentos/novo?tipo=nao-controlado"
                className={`btn ${!controlado ? 'btn-primary' : 'btn-outline-primary'}`}
                aria-current={!controlado ? 'page' : undefined}
              >
                <i className="bi bi-archive me-1" aria-hidden="true" />
                Não controlado
              </Link>
            </div>
          )}
          <Link to={lista} className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" />
            Voltar
          </Link>
        </div>
      </div>

      {!controlado && (
        <div className="alert alert-secondary py-2 small">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          <strong>Documento não controlado:</strong> apenas armazenado para acesso fácil — sem validade
          obrigatória, sem fluxo de aprovação/revisão e sem avisos de vencimento.
        </div>
      )}

      <form onSubmit={(e) => void salvar(e)} aria-label={editando ? 'Editar documento' : 'Novo documento'}>
        <div className="row g-3">
          <div className="col-lg-8">
            <section className="card border-0 shadow-sm mb-3" aria-labelledby="doc-form-info">
              <div className="card-header bg-white fw-semibold" id="doc-form-info">
                <i className="bi bi-info-circle me-1" aria-hidden="true" />
                Informações do documento
              </div>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="doc-codigo">
                      Código
                    </label>
                    <input
                      id="doc-codigo"
                      type="text"
                      className="form-control"
                      value={codigo}
                      onChange={(e) => mudou(setCodigo)(e.target.value)}
                      placeholder="POP-UTI-001"
                    />
                  </div>
                  <div className="col-md-9">
                    <label className="form-label required" htmlFor="doc-titulo">
                      Título
                    </label>
                    <input
                      id="doc-titulo"
                      type="text"
                      className="form-control"
                      required
                      value={titulo}
                      onChange={(e) => mudou(setTitulo)(e.target.value)}
                      placeholder="Ex: Alvará de Funcionamento"
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label required" htmlFor="doc-categoria">
                      Categoria
                    </label>
                    {categoriasNomes.length > 0 ? (
                      <select
                        id="doc-categoria"
                        className="form-select"
                        required
                        value={categoria}
                        onChange={(e) => mudou(setCategoria)(e.target.value)}
                      >
                        <option value="">Selecione...</option>
                        {categoriasNomes.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                        {doc && doc.categoria !== '' && !categoriasNomes.includes(doc.categoria) && (
                          <option value={doc.categoria}>{doc.categoria}</option>
                        )}
                      </select>
                    ) : (
                      <>
                        <input
                          id="doc-categoria"
                          type="text"
                          className="form-control"
                          required
                          value={categoria}
                          onChange={(e) => mudou(setCategoria)(e.target.value)}
                          placeholder="Ex: Protocolos"
                          list="doc-categorias-sugeridas"
                        />
                        <datalist id="doc-categorias-sugeridas">
                          {SUGESTOES_CATEGORIA.map((c) => (
                            <option key={c} value={c} />
                          ))}
                        </datalist>
                      </>
                    )}
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="doc-setor">
                      Setor
                    </label>
                    <select
                      id="doc-setor"
                      className="form-select"
                      value={setorId}
                      onChange={(e) => {
                        setorEscolhido.current = true;
                        mudou(setSetorId)(e.target.value);
                      }}
                    >
                      <option value="">— Sem setor —</option>
                      {dados.setores.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.nome}
                          {s.codigo ? ` (${s.codigo})` : ''}
                        </option>
                      ))}
                      {/* fid-02: o setor inativo que a gravação mantém (X4) aparece como está, escolhido. */}
                      {dados.setorMantido && (
                        <option value={String(dados.setorMantido.id)}>
                          {dados.setorMantido.nome}
                          {dados.setorMantido.codigo ? ` (${dados.setorMantido.codigo})` : ''} (inativo)
                        </option>
                      )}
                    </select>
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="doc-responsavel">
                      Responsável
                    </label>
                    <input
                      id="doc-responsavel"
                      type="text"
                      className="form-control"
                      value={responsavel}
                      onChange={(e) => mudou(setResponsavel)(e.target.value)}
                      placeholder="Nome"
                    />
                  </div>

                  {controlado && (
                    <>
                      <div className="col-md-4">
                        <label className="form-label" htmlFor="doc-orgao">
                          Órgão emissor
                        </label>
                        <input
                          id="doc-orgao"
                          type="text"
                          className="form-control"
                          value={orgao}
                          onChange={(e) => mudou(setOrgao)(e.target.value)}
                          placeholder="ANVISA, MS, etc"
                        />
                      </div>
                      <div className="col-md-4">
                        <label className="form-label required" htmlFor="doc-validade">
                          Validade
                        </label>
                        <input
                          id="doc-validade"
                          type="date"
                          className="form-control"
                          required
                          value={validade}
                          onChange={(e) => mudou(setValidade)(e.target.value)}
                        />
                      </div>
                      <div className="col-md-4">
                        <label className="form-label" htmlFor="doc-aviso">
                          Aviso prévio (dias)
                        </label>
                        <input
                          id="doc-aviso"
                          type="number"
                          className="form-control"
                          min={D.AVISO_DIAS.min}
                          max={D.AVISO_DIAS.max}
                          value={avisoDias}
                          onChange={(e) => mudou(setAvisoDias)(e.target.value)}
                          placeholder="30"
                        />
                      </div>
                      <div className="col-md-4">
                        <label className="form-label" htmlFor="doc-revisao">
                          Revisão a cada
                        </label>
                        <div className="input-group">
                          <input
                            id="doc-revisao"
                            type="number"
                            className="form-control"
                            min={D.REVISAO_MESES.min}
                            max={D.REVISAO_MESES.maxTela}
                            value={revisaoMeses}
                            aria-describedby="doc-revisao-unidade"
                            onChange={(e) => mudou(setRevisaoMeses)(e.target.value)}
                          />
                          <span className="input-group-text" id="doc-revisao-unidade">
                            meses
                          </span>
                        </div>
                      </div>
                      <div className="col-md-8">
                        <label className="form-label" htmlFor="doc-base-legal">
                          Base legal / normativa
                        </label>
                        <input
                          id="doc-base-legal"
                          type="text"
                          className="form-control"
                          value={baseLegal}
                          onChange={(e) => mudou(setBaseLegal)(e.target.value)}
                          placeholder="RDC nº 36/2013, Portaria MS nº..."
                        />
                      </div>
                    </>
                  )}

                  <div className="col-md-4">
                    <label className="form-label" htmlFor="doc-confidencialidade">
                      Confidencialidade
                    </label>
                    <select
                      id="doc-confidencialidade"
                      className="form-select"
                      value={confidencialidade}
                      onChange={(e) => mudou(setConfidencialidade)(e.target.value)}
                    >
                      {D.Confidencialidade.options.map((v) => (
                        <option key={v} value={v}>
                          {D.ROTULOS_CONFIDENCIALIDADE[v]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-8">
                    <label className="form-label" htmlFor="doc-observacoes">
                      Observações
                    </label>
                    <textarea
                      id="doc-observacoes"
                      className="form-control"
                      rows={2}
                      value={observacoes}
                      onChange={(e) => mudou(setObservacoes)(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </section>

            <section className="card border-0 shadow-sm mb-3" aria-labelledby="doc-form-conteudo">
              <div className="card-header bg-white fw-semibold d-flex flex-wrap align-items-center gap-3">
                <span id="doc-form-conteudo">
                  <i className="bi bi-file-earmark-richtext me-1" aria-hidden="true" />
                  Conteúdo do documento
                </span>
                <div
                  className="btn-group btn-group-sm ms-auto"
                  role="radiogroup"
                  aria-label="Origem do documento"
                >
                  <input
                    type="radio"
                    className="btn-check"
                    name="origem"
                    id="doc-origem-arquivo"
                    value="upload"
                    checked={origem === 'upload'}
                    onChange={() => trocarOrigem('upload')}
                  />
                  <label className="btn btn-outline-primary" htmlFor="doc-origem-arquivo">
                    <i className="bi bi-upload me-1" aria-hidden="true" />
                    Enviar arquivo
                  </label>
                  <input
                    type="radio"
                    className="btn-check"
                    name="origem"
                    id="doc-origem-editor"
                    value="editor"
                    checked={origem === 'editor'}
                    disabled={!temLayouts}
                    onChange={() => trocarOrigem('editor')}
                  />
                  <label className="btn btn-outline-primary" htmlFor="doc-origem-editor">
                    <i className="bi bi-pencil-square me-1" aria-hidden="true" />
                    Escrever no sistema
                  </label>
                </div>
              </div>
              <div className="card-body">
                <div hidden={origem !== 'upload'}>
                  <div className="row g-3">
                    <div className="col-md-8">
                      <label className="form-label" htmlFor="doc-arquivo">
                        Arquivo
                      </label>
                      <input
                        ref={arquivo}
                        id="doc-arquivo"
                        type="file"
                        className="form-control"
                        accept={D.UPLOAD_DOCUMENTOS.aceitar}
                        aria-describedby="doc-arquivo-ajuda"
                        onChange={() => {
                          tocado.current = true;
                        }}
                      />
                      <small className="text-muted" id="doc-arquivo-ajuda">
                        Máx: {D.UPLOAD_DOCUMENTOS.rotuloMaxArquivo} — PDF, Word, Excel, imagens ou texto.
                      </small>
                      {editando && doc.nomeArquivo && (
                        <div className="mt-1 small text-success doc-quebra">
                          <i className="bi bi-paperclip me-1" aria-hidden="true" />
                          Atual: {doc.nomeArquivo}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div hidden={origem !== 'editor'}>
                  {!temLayouts ? (
                    <div className="alert alert-warning py-2 small mb-0">
                      <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
                      Nenhum layout de página ativo. Cadastre um em{' '}
                      <Link to="/admin/layouts">Administração › Padronização › Layouts de documentos</Link>.
                    </div>
                  ) : (
                    <>
                      <div className="row g-3 mb-3">
                        <div className="col-md-4">
                          <label className="form-label" htmlFor="doc-layout">
                            Layout de página (papel timbrado)
                          </label>
                          <select
                            id="doc-layout"
                            className="form-select form-select-sm"
                            value={layoutId}
                            onChange={(e) => trocarLayout(e.target.value)}
                          >
                            {dados.layoutsPagina.map((l) => (
                              <option key={l.id} value={String(l.id)}>
                                {l.nome} — {l.tamanhoPagina} {orientacaoBr(l.orientacao)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-6 col-md-3">
                          <label className="form-label" htmlFor="doc-fonte">
                            Fonte do texto
                          </label>
                          <select
                            id="doc-fonte"
                            className="form-select form-select-sm"
                            value={fonte}
                            onChange={(e) => mudou(setFonte)(e.target.value)}
                          >
                            {(config?.fontes ?? []).map((x) => (
                              <option key={x} value={x}>
                                {x}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-6 col-md-2">
                          <label className="form-label" htmlFor="doc-tamanho">
                            Tamanho
                          </label>
                          <select
                            id="doc-tamanho"
                            className="form-select form-select-sm"
                            value={tamanho}
                            onChange={(e) => mudou(setTamanho)(e.target.value)}
                          >
                            {(config?.tamanhos ?? []).map((x) => (
                              <option key={x} value={x}>
                                {x}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-md-3">
                          <label className="form-label" htmlFor="doc-capa">
                            Capa (opcional)
                          </label>
                          <select
                            id="doc-capa"
                            className="form-select form-select-sm"
                            value={capaId}
                            onChange={(e) => mudou(setCapaId)(e.target.value)}
                          >
                            <option value="">Sem capa</option>
                            {dados.layoutsCapa.map((l) => (
                              <option key={l.id} value={String(l.id)}>
                                {l.nome}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {editoresProntos && folha && (
                        <>
                          <div className="mb-3" hidden={!capaId}>
                            <div className="form-label" id="doc-capa-rotulo">
                              Conteúdo da capa{' '}
                              <small className="text-muted fw-normal">
                                (variáveis:{' '}
                                {
                                  '{{titulo}} {{codigo}} {{setor}} {{autor}} {{data}} {{versao}} {{subtitulo}} {{org}} {{logo}}'
                                }
                                )
                              </small>
                            </div>
                            <EditorDeDocumento
                              ref={capa}
                              htmlInicial={doc?.capaHtml ?? ''}
                              fontes={folha.fontes}
                              tamanhos={folha.tamanhos}
                              folha={config ?? folha}
                              fonte={fonte}
                              tamanho={tamanho}
                              classeExtra="doc-editor-cover"
                              rotulo="Conteúdo da capa"
                              placeholder="Conteúdo da capa (título, código, setor...). Deixe vazio para usar o modelo de capa do layout."
                            />
                          </div>

                          <div className="form-label" id="doc-texto-rotulo">
                            Texto do documento
                          </div>
                          <EditorDeDocumento
                            ref={conteudo}
                            htmlInicial={doc?.conteudoHtml ?? ''}
                            fontes={folha.fontes}
                            tamanhos={folha.tamanhos}
                            folha={config ?? folha}
                            fonte={fonte}
                            tamanho={tamanho}
                            rotulo="Texto do documento"
                            placeholder="Escreva o conteúdo do documento..."
                          />
                          <small className="text-muted">
                            O documento é impresso/exportado em PDF com o cabeçalho, rodapé e fundo do layout
                            escolhido.
                          </small>
                        </>
                      )}
                    </>
                  )}
                </div>

                {editando && (
                  <div className="mt-3">
                    <label className="form-label" htmlFor="doc-notas">
                      Notas da alteração
                    </label>
                    <input
                      id="doc-notas"
                      type="text"
                      className="form-control"
                      value={notas}
                      aria-describedby="doc-notas-ajuda"
                      onChange={(e) => mudou(setNotas)(e.target.value)}
                      placeholder="Ex: Renovação do alvará, atualização do protocolo"
                    />
                    <small className="text-muted" id="doc-notas-ajuda">
                      Ao alterar arquivo, conteúdo, layout, fonte, título ou validade, a versão anterior é
                      guardada automaticamente (v{doc.versaoAtual || 1} → v{(doc.versaoAtual || 1) + 1}).
                    </small>
                  </div>
                )}
              </div>
            </section>
          </div>

          <div className="col-lg-4">
            {!editando && controlado && (
              <section className="card border-0 shadow-sm mb-3" aria-labelledby="doc-form-status">
                <div className="card-header bg-white fw-semibold" id="doc-form-status">
                  <i className="bi bi-send me-1" aria-hidden="true" />
                  <label htmlFor="doc-status" className="mb-0">
                    Status inicial
                  </label>
                </div>
                <div className="card-body">
                  <select
                    id="doc-status"
                    className="form-select"
                    value={status}
                    aria-describedby="doc-status-ajuda"
                    onChange={(e) => mudou(setStatus)(e.target.value)}
                  >
                    <option value="draft">Rascunho</option>
                    <option value="pending_review">Enviar para revisão</option>
                    {dados.podeAprovar && <option value="approved">Aprovado (publicar direto)</option>}
                  </select>
                  <small className="text-muted" id="doc-status-ajuda">
                    {dados.podeAprovar
                      ? 'Você pode publicar direto ou deixar para aprovação.'
                      : 'A publicação depende da aprovação de um gestor.'}
                  </small>
                </div>
              </section>
            )}

            <section className="card border-0 shadow-sm mb-3" aria-labelledby="doc-form-ajuda">
              <div className="card-header bg-white fw-semibold" id="doc-form-ajuda">
                <i className="bi bi-question-circle me-1" aria-hidden="true" />
                Como funciona
              </div>
              <div className="card-body small text-muted">
                <p className="mb-2">
                  <strong>Enviar arquivo:</strong> anexe o PDF/Word/imagem já pronto.
                </p>
                <p className="mb-0">
                  <strong>Escrever no sistema:</strong> use o editor com o layout (papel timbrado) do
                  hospital, escolha a fonte permitida pelo layout e, se quiser, uma capa. A impressão/PDF sai
                  fiel ao timbrado e cada alteração gera uma nova versão.
                </p>
              </div>
            </section>

            <div className="d-flex flex-column gap-2">
              {progresso !== null && (
                <div
                  ref={estadoDoEnvio}
                  tabIndex={-1}
                  role="status"
                  className="small"
                  data-testid="progresso-do-envio"
                >
                  <label className="d-block mb-1" htmlFor="doc-progresso-envio">
                    {progresso < 100
                      ? `Enviando o arquivo… ${progresso}% — não feche esta tela`
                      : 'Arquivo enviado. Gravando o documento…'}
                  </label>
                  <progress id="doc-progresso-envio" className="w-100" max={100} value={progresso}>
                    {progresso}%
                  </progress>
                </div>
              )}
              <button type="submit" className="btn btn-primary" disabled={salvando}>
                {salvando ? (
                  <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                ) : (
                  <i className="bi bi-check-lg me-1" aria-hidden="true" />
                )}
                {editando ? 'Atualizar' : 'Cadastrar'}
              </button>
              <Link to={lista} className="btn btn-outline-secondary">
                Cancelar
              </Link>
            </div>
          </div>
        </div>
      </form>
    </>
  );
}
