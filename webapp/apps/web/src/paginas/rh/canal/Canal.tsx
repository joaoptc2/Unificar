/**
 * Canal de denúncias anônimo — as telas de quem denuncia (RH8;
 * docs/porte-rh-parte-c.md RHC10–RHC16, RHC21–RHC24, DR201–DR203, DR213,
 * XR201–XR208): /canal/denuncia (abrir, com login) e /canal/acompanhar
 * (acompanhar e responder, sem login). Textos de V/my/_denuncias.php,
 * V/my/complaint_receipt.php e V/complaints/track.php.
 *
 * Anonimato estrutural, do lado da tela:
 *  - fora do shell (sem sino, sem poller, sem menu): a página não faz outro
 *    pedido além dos do canal; a de acompanhamento nem pergunta quem está
 *    logado (nenhum /auth/me);
 *  - o bilhete de uso único é pedido no contexto autenticado ao abrir o
 *    formulário (e renovado antes de vencer, a cada 10 min no máximo), não
 *    na hora do envio: o pedido autenticado não marca o instante da
 *    denúncia (revisão 1, seg1-02). Fica só numa ref desta tela (nada em
 *    armazenamento do navegador), vai como o primeiro campo do POST sem
 *    rastro (o anexo, o último: o servidor confere o bilhete antes de ler o
 *    arquivo, seg1-07) e é esquecido depois de cada envio e ao sair da
 *    página. Se o servidor recusar o bilhete (403: vencido ou já gasto), a
 *    tela pede outro e tenta uma vez só (DR201);
 *  - nos casos de borda (o pedido ao abrir falhou, o guardado está perto de
 *    vencer, o servidor recusou o guardado depois de uma reinicialização),
 *    o bilhete pedido na hora não segue colado ao envio: a tela espera um
 *    intervalo sorteado de 15 a 45 s ("Preparando o envio protegido…")
 *    antes do POST sem rastro (revisão 2, seg2-01);
 *  - o recibo (protocolo e chave) existe só no estado desta tela (XR201,
 *    DR202): nada em URL, histórico, localStorage, sessionStorage ou cache;
 *    ao sair da página (pagehide) ou ao voltar a ela do cache de páginas do
 *    navegador (pageshow persistido), some;
 *  - os pedidos sem rastro saem sem cookie, sem token CSRF e sem Referer
 *    (semRastro.ts).
 * As duas telas ficam no pacote principal (sem import() próprio): nenhum
 * pedaço de código só do canal entrega, pelo nome, quem abriu o canal (XR208).
 *
 * Diferenças da tela (DR213): a abertura e a consulta são páginas próprias
 * (a aba "Denúncias" da Minha Área é da parte d e só aponta para elas); a
 * consulta logada não manda protocolo e chave para outra aba (o PHP postava
 * o formulário num alvo _blank): abre a página de acompanhamento, onde a
 * pessoa os digita. O nome da instituição não aparece no topo do canal: buscá-
 * lo seria mais um pedido, fora do contexto sem rastro.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Nucleo, RH, type MeResposta } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi } from '../../../api';
import { ComSessao } from '../../../componentes/ComSessao';
import { PaginaDeErro, SEM_PERMISSAO } from '../../../componentes/Estados';
import { classeDoCorpo } from '../../../marca';
import { podeNo } from '../../../permissoes';
import { hojeIso, LIMITES_DE_DATA } from '../comum';
import { BarraDeEnvioC, dataCurta, LC, MC, quandoDaComissao, seloDenuncia } from '../parteC';
import { enviarSemRastro } from './semRastro';

/** Os textos do app desta tela (os do PHP estão em MENSAGENS_RH_PARTE_C ou no próprio JSX). */
export const TEXTOS_CANAL = {
  /** DR202: a resposta do envio se perdeu na rede. */
  semConfirmacao:
    'Não foi possível confirmar o envio. Se a denúncia foi registrada, ela será apurada; sem o recibo, você não poderá acompanhá-la.',
  anexoGrande: `${MC.anexoRecusado}${Nucleo.MENSAGENS_NUCLEO.arquivoExcedeMb('5')}`,
  /** seg2-01: a espera sorteada antes do envio, nos casos de borda do bilhete. */
  preparando:
    'Preparando o envio protegido… Isto leva até um minuto; não feche a página. O envio sai sozinho em seguida.',
  /** web2-05: quem tocou em "Cancelar envio" (o servidor pode já ter recebido tudo). */
  envioCancelado:
    'Envio cancelado. Se a barra já tinha chegado ao fim, a denúncia pode ter sido registrada; sem o recibo, você não poderá acompanhá-la.',
} as const;

/** Apaga o estado da tela ao sair da página ou ao voltar a ela pelo cache de páginas (bfcache). */
function useEsquecerAoSair(esquecer: () => void): void {
  const ref = useRef(esquecer);
  useEffect(() => {
    ref.current = esquecer;
  }, [esquecer]);
  useEffect(() => {
    const sair = () => ref.current();
    const voltar = (e: PageTransitionEvent) => {
      if (e.persisted) ref.current();
    };
    window.addEventListener('pagehide', sair);
    window.addEventListener('pageshow', voltar);
    return () => {
      window.removeEventListener('pagehide', sair);
      window.removeEventListener('pageshow', voltar);
    };
  }, []);
}

/** A moldura das telas do canal (a barra escura da página pública do PHP), sem shell. */
export function MolduraDoCanal({ titulo, children }: { titulo: string; children: ReactNode }) {
  useEffect(() => {
    classeDoCorpo('portal-body', ['rh-canal']);
    document.body.classList.add('sem-topo');
    document.title = titulo;
    // A página pública não entra em buscadores (RHC21).
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [titulo]);
  return (
    <>
      <nav className="navbar bg-dark rh-faixa-do-canal" aria-label="Canal de denúncias">
        <div className="container">
          <span className="navbar-brand fw-bold text-wrap">
            <i className="bi bi-shield-exclamation me-1" aria-hidden="true" /> Canal de denúncias
          </span>
        </div>
      </nav>
      <main className="container py-4">{children}</main>
    </>
  );
}

// ---------------------------------------------------------------------------
// Abrir denúncia (RHC10–RHC16)

export function AbrirDenuncia() {
  return (
    <ComSessao titulo="Canal de denúncias">
      {(me) => (
        <MolduraDoCanal titulo="Abrir denúncia anônima">
          <PortaDaAbertura me={me} />
        </MolduraDoCanal>
      )}
    </ComSessao>
  );
}

function PortaDaAbertura({ me }: { me: MeResposta }) {
  const pode = podeNo(me, 'rh');
  if (me.modulosDesativados.includes('rh'))
    return <PaginaDeErro status={404} mensagem="Módulo não encontrado ou desativado." />;
  // RHC10: my.view + complaints.create; não exige vínculo com funcionário.
  if (!pode('my.view') || !pode('complaints.create'))
    return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  return <Abertura />;
}

const VAZIA = {
  categoria: RH.CATEGORIAS_DENUNCIA[0] as string,
  ocorridoEm: '',
  assunto: '',
  relato: '',
  local: '',
  envolvidos: '',
  contato: '',
  consentimento: false,
};

/** De quanto em quanto tempo, no máximo, o bilhete guardado é trocado por um novo (seg1-02). */
export const RENOVAR_BILHETE_MS = 10 * 60 * 1000;
/** Folga antes do vencimento: um bilhete a menos disso do fim não vai no envio. */
const FOLGA_DO_BILHETE_MS = 60 * 1000;
/**
 * A espera sorteada entre um bilhete pedido na hora e o envio (seg2-01): o
 * pedido autenticado do bilhete e o POST sem rastro não saem no mesmo
 * segundo, e a distância entre eles não é fixa.
 */
export const ESPERA_DESCOLADA_MS = { minima: 15_000, maxima: 45_000 } as const;

function esperaSorteada(): number {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  const faixa = ESPERA_DESCOLADA_MS.maxima - ESPERA_DESCOLADA_MS.minima;
  return ESPERA_DESCOLADA_MS.minima + Math.floor((n[0]! / 2 ** 32) * faixa);
}

/** Resolve depois da espera sorteada; `false` se a tela saiu antes. */
function esperarDescolado(viva: { current: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    window.setTimeout(() => resolve(viva.current), esperaSorteada());
  });
}

/**
 * O bilhete da abertura, pedido ao abrir o formulário e renovado antes de
 * vencer (seg1-02): o pedido autenticado não acompanha o envio. Só numa ref.
 */
function useBilheteDaAbertura(ativo: boolean) {
  const guardado = useRef<{ valor: string; vence: number } | null>(null);
  const pedindo = useRef<Promise<string> | null>(null);
  const pedir = useCallback((): Promise<string> => {
    pedindo.current ??= api
      .post('/rh/denuncias/bilhete', RH.BilheteDenuncia)
      .then((b) => {
        guardado.current = { valor: b.bilhete, vence: Date.now() + b.validoPor * 1000 };
        return b.bilhete;
      })
      .finally(() => {
        pedindo.current = null;
      });
    return pedindo.current;
  }, []);
  useEffect(() => {
    if (!ativo) return;
    let parado = false;
    let relogio: number | undefined;
    const ciclo = () => {
      pedir()
        .then(() => {
          if (parado) return;
          const resta = (guardado.current?.vence ?? 0) - Date.now() - 2 * FOLGA_DO_BILHETE_MS;
          relogio = window.setTimeout(ciclo, Math.max(30_000, Math.min(RENOVAR_BILHETE_MS, resta)));
        })
        .catch(() => {
          // Sem bilhete agora (cota da hora, rede): o envio pede um.
        });
    };
    ciclo();
    return () => {
      parado = true;
      window.clearTimeout(relogio);
    };
  }, [ativo, pedir]);
  return {
    /**
     * O bilhete guardado, se ainda vale com folga; o pedido que já saiu ao
     * abrir, se ainda não voltou; senão, um novo, pedido agora (`agora:
     * true`: o envio espera antes de seguir, seg2-01).
     */
    obter: async (): Promise<{ valor: string; agora: boolean }> => {
      const b = guardado.current;
      guardado.current = null;
      if (b && b.vence - Date.now() > FOLGA_DO_BILHETE_MS) return { valor: b.valor, agora: false };
      const emCurso = pedindo.current;
      if (emCurso) {
        await emCurso;
        const veio = guardado.current as { valor: string } | null;
        guardado.current = null;
        if (veio) return { valor: veio.valor, agora: false };
      }
      return { valor: await pedir(), agora: true };
    },
    /** Outro bilhete (o anterior foi recusado). */
    novo: (): Promise<string> => {
      guardado.current = null;
      return pedir();
    },
    esquecer: () => {
      guardado.current = null;
    },
    /** Depois de um envio que falhou, já deixa outro na mão para a próxima tentativa. */
    repor: () => {
      void pedir().catch(() => undefined);
    },
  };
}

function Abertura() {
  const [v, setV] = useState(VAZIA);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [preparando, setPreparando] = useState(false);
  // web2-05: a subida em curso (a barra sem porcentagem e o "Cancelar envio").
  const [subindo, setSubindo] = useState(false);
  const controle = useRef<AbortController | null>(null);
  const [recibo, setRecibo] = useState<RH.ReciboDenuncia | null>(null);
  const anexo = useRef<HTMLInputElement>(null);
  const avisoErro = useRef<HTMLDivElement>(null);
  const viva = useRef(true);
  useEffect(() => {
    viva.current = true;
    return () => {
      viva.current = false;
      controle.current?.abort();
    };
  }, []);
  // Depois de um envio aceito, nenhum bilhete novo nesta visita: um pedido
  // autenticado logo depois da denúncia marcaria quem acabou de abri-la.
  const [enviou, setEnviou] = useState(false);
  const bilhete = useBilheteDaAbertura(!enviou);
  useEsquecerAoSair(() => {
    setRecibo(null);
    setV(VAZIA);
    bilhete.esquecer();
  });
  useEffect(() => {
    if (erro) avisoErro.current?.focus();
  }, [erro]);

  const campo = (k: keyof typeof VAZIA) => (e: { target: { value: string } }) =>
    setV((a) => ({ ...a, [k]: e.target.value }));

  /** A espera sorteada de seg2-01, com o aviso na tela; `false` se a tela saiu. */
  async function descolar(): Promise<boolean> {
    setPreparando(true);
    const seguiu = await esperarDescolado(viva);
    if (seguiu) setPreparando(false);
    return seguiu;
  }

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    setErro(null);
    // A conferência do servidor, na mesma ordem (RHC11), antes de gastar o bilhete.
    if (v.assunto.trim() === '' || Array.from(v.relato.trim()).length < LC.caracteresMinimoRelato) {
      setErro(MC.relatoCurto);
      return;
    }
    if (!v.consentimento) {
      setErro(MC.semConsentimento);
      return;
    }
    const arquivo = anexo.current?.files?.[0];
    if (arquivo && arquivo.size > LC.bytesAnexoDenuncia) {
      setErro(TEXTOS_CANAL.anexoGrande);
      return;
    }
    setEnviando(true);
    let valor: string;
    try {
      const obtido = await bilhete.obter();
      valor = obtido.valor;
      if (obtido.agora && !(await descolar())) return;
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : MC.bilheteInvalido);
      setEnviando(false);
      return;
    }
    // O bilhete primeiro e o anexo por último: o servidor recusa um bilhete
    // ruim antes de ler o arquivo (seg1-07).
    const montar = (b: string) => {
      const dados = new FormData();
      dados.set('bilhete', b);
      dados.set('categoria', v.categoria);
      dados.set('ocorridoEm', v.ocorridoEm);
      dados.set('assunto', v.assunto);
      dados.set('relato', v.relato);
      dados.set('local', v.local);
      dados.set('envolvidos', v.envolvidos);
      dados.set('contato', v.contato);
      dados.set('consentimento', '1');
      if (arquivo) dados.set('anexo', arquivo);
      return dados;
    };
    const subir = async (b: string): Promise<RH.ReciboDenuncia> => {
      const c = new AbortController();
      controle.current = c;
      setSubindo(true);
      try {
        return await enviarSemRastro('/denuncias', RH.ReciboDenuncia, montar(b), c.signal);
      } finally {
        if (controle.current === c) controle.current = null;
        if (viva.current) setSubindo(false);
      }
    };
    try {
      let r: RH.ReciboDenuncia;
      try {
        r = await subir(valor);
      } catch (falha) {
        if (!(falha instanceof ErroDaApi && falha.status === 403)) throw falha;
        // Vencido ou já gasto: outro bilhete, uma vez só, e a espera antes
        // de reenviar (o bilhete novo não vai colado ao envio, seg2-01).
        const outro = await bilhete.novo();
        if (!(await descolar())) return;
        r = await subir(outro);
      }
      if (!viva.current) return;
      bilhete.esquecer();
      setEnviou(true);
      setRecibo(r);
      setV(VAZIA);
      if (anexo.current) anexo.current.value = '';
      window.scrollTo(0, 0);
    } catch (falha) {
      if (!viva.current) return;
      bilhete.repor();
      setErro(
        falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO
          ? TEXTOS_CANAL.envioCancelado
          : falha instanceof ErroDaApi && falha.status === 0
            ? TEXTOS_CANAL.semConfirmacao
            : falha instanceof ErroDaApi
              ? falha.message
              : TEXTOS_CANAL.semConfirmacao,
      );
    } finally {
      setEnviando(false);
    }
  }

  if (recibo) return <Recibo recibo={recibo} />;

  return (
    <div className="row g-3">
      <div className="col-lg-7">
        <div className="card border-0 shadow-sm mb-4">
          <div className="card-header bg-white fw-semibold">
            <i className="bi bi-shield-exclamation me-1" aria-hidden="true" /> Abrir denúncia anônima
          </div>
          <div className="card-body">
            <div className="alert alert-light border small">
              <i className="bi bi-incognito me-1" aria-hidden="true" /> <strong>Como funciona:</strong> o
              sistema <u>não grava</u> quem abriu a denúncia (nem seu usuário, nem o computador). Ao enviar,
              você recebe um <strong>protocolo</strong> e uma <strong>chave</strong> — guarde-os: são a única
              forma de acompanhar a apuração e de conversar com a comissão. Evite colocar no texto ou no anexo
              algo que identifique você, a menos que queira se identificar.
            </div>
            {erro && (
              <div ref={avisoErro} tabIndex={-1} role="alert" className="alert alert-danger">
                {erro}
              </div>
            )}
            <form onSubmit={(e) => void enviar(e)} autoComplete="off" aria-label="Abrir denúncia anônima">
              <div className="row g-2">
                <div className="col-md-6 mb-2">
                  <label className="form-label small required" htmlFor="den-categoria">
                    Categoria
                  </label>
                  <select
                    id="den-categoria"
                    className="form-select form-select-sm"
                    required
                    value={v.categoria}
                    onChange={campo('categoria')}
                  >
                    {RH.CATEGORIAS_DENUNCIA.map((c) => (
                      <option key={c} value={c}>
                        {RH.ROTULOS_CATEGORIA_DENUNCIA[c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-md-6 mb-2">
                  <label className="form-label small" htmlFor="den-quando">
                    Quando ocorreu
                  </label>
                  <input
                    id="den-quando"
                    type="date"
                    className="form-control form-control-sm"
                    min={LIMITES_DE_DATA.min}
                    max={hojeIso()}
                    value={v.ocorridoEm}
                    onChange={campo('ocorridoEm')}
                  />
                </div>
              </div>
              <div className="mb-2">
                <label className="form-label small required" htmlFor="den-assunto">
                  Assunto
                </label>
                <input
                  id="den-assunto"
                  className="form-control form-control-sm"
                  required
                  maxLength={LC.caracteresAssuntoDenuncia}
                  value={v.assunto}
                  onChange={campo('assunto')}
                />
              </div>
              <div className="mb-2">
                <label className="form-label small required" htmlFor="den-relato">
                  Relato
                </label>
                <textarea
                  id="den-relato"
                  className="form-control form-control-sm"
                  rows={6}
                  required
                  minLength={LC.caracteresMinimoRelato}
                  maxLength={LC.caracteresRelatoDenuncia}
                  placeholder="Descreva o que aconteceu, com o máximo de detalhes que puder (o quê, quando, onde, quem presenciou)."
                  value={v.relato}
                  onChange={campo('relato')}
                />
              </div>
              <div className="row g-2">
                <div className="col-md-6 mb-2">
                  <label className="form-label small" htmlFor="den-local">
                    Local / setor
                  </label>
                  <input
                    id="den-local"
                    className="form-control form-control-sm"
                    maxLength={LC.caracteresLocal}
                    value={v.local}
                    onChange={campo('local')}
                  />
                </div>
                <div className="col-md-6 mb-2">
                  <label className="form-label small" htmlFor="den-envolvidos">
                    Pessoas envolvidas
                  </label>
                  <input
                    id="den-envolvidos"
                    className="form-control form-control-sm"
                    maxLength={LC.caracteresEnvolvidos}
                    value={v.envolvidos}
                    onChange={campo('envolvidos')}
                  />
                </div>
              </div>
              <div className="mb-2">
                <label className="form-label small" htmlFor="den-anexo">
                  Anexo (opcional)
                </label>
                <input
                  id="den-anexo"
                  ref={anexo}
                  type="file"
                  className="form-control form-control-sm"
                  accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                  aria-describedby="den-anexo-ajuda"
                />
                <div className="form-text" id="den-anexo-ajuda">
                  O nome do arquivo é descartado; só o conteúdo é guardado.
                </div>
              </div>
              <div className="mb-2">
                <label className="form-label small" htmlFor="den-contato">
                  Quer se identificar? (opcional)
                </label>
                <input
                  id="den-contato"
                  className="form-control form-control-sm"
                  maxLength={LC.caracteresContato}
                  placeholder="Deixe em branco para permanecer anônimo"
                  value={v.contato}
                  onChange={campo('contato')}
                />
              </div>
              <div className="form-check mb-3">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="den-consentimento"
                  required
                  checked={v.consentimento}
                  onChange={(e) => setV((a) => ({ ...a, consentimento: e.target.checked }))}
                />
                <label className="form-check-label small" htmlFor="den-consentimento">
                  Li como o canal funciona e vou guardar o protocolo e a chave.
                </label>
              </div>
              <div className="d-grid">
                <button type="submit" className="btn btn-danger btn-sm" disabled={enviando}>
                  <i className="bi bi-send me-1" aria-hidden="true" />{' '}
                  {preparando ? 'Preparando o envio protegido…' : enviando ? 'Enviando…' : 'Enviar denúncia'}
                </button>
              </div>
              <div role="status" className="form-text small" id="den-preparando">
                {preparando && TEXTOS_CANAL.preparando}
              </div>
              <BarraDeEnvioC
                progresso={subindo ? 'sem-porcentagem' : null}
                aoCancelar={() => controle.current?.abort()}
              />
            </form>
          </div>
        </div>
      </div>
      <div className="col-lg-5">
        <div className="card border-0 shadow-sm mb-4">
          <div className="card-header bg-white fw-semibold">
            <i className="bi bi-search me-1" aria-hidden="true" /> Acompanhar uma denúncia
          </div>
          <div className="card-body">
            <p className="small text-muted">
              Informe o protocolo e a chave na página de acompanhamento. A consulta não exige login e não
              registra quem consultou.
            </p>
            <div className="d-grid">
              <a
                href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/canal/acompanhar`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-outline-primary btn-sm"
              >
                <i className="bi bi-search me-1" aria-hidden="true" /> Consultar
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** O recibo (RHC16), mostrado uma vez, só no estado da tela (XR201). */
function Recibo({ recibo }: { recibo: RH.ReciboDenuncia }) {
  const [copiado, setCopiado] = useState('');
  const titulo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    titulo.current?.focus();
  }, []);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(`Protocolo: ${recibo.protocolo}\nChave: ${recibo.chave}`);
      setCopiado('Copiado.');
    } catch {
      setCopiado('Não foi possível copiar: selecione e copie os campos.');
    }
  }
  const selecionar = (e: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) =>
    e.currentTarget.select();
  return (
    <div className="row justify-content-center">
      <div className="col-lg-7">
        <div className="card border-0 shadow-sm">
          {/* rev6c-01 (junção da etapa 6c): o verde fica num elemento sem
              classe bg-*: a camada escura do .text-success (portal.css) pula
              quem tem bg-* e, no mesmo elemento que o bg-white (a superfície
              do cartão no escuro), o verde puro ficava a 3,44:1. */}
          <div ref={titulo} tabIndex={-1} className="card-header bg-white fw-semibold" role="status">
            <span className="text-success">
              <i className="bi bi-check-circle me-1" aria-hidden="true" /> Denúncia registrada
            </span>
          </div>
          <div className="card-body">
            <p>
              Sua denúncia foi registrada <strong>sem identificação</strong>. Guarde os dados abaixo: eles são
              a <strong>única</strong> forma de acompanhar a apuração e de responder à comissão — o sistema
              não consegue recuperá-los depois.
            </p>
            <div className="row g-2 mb-3">
              <div className="col-md-5">
                <label className="form-label small text-muted mb-0" htmlFor="den-protocolo">
                  Protocolo
                </label>
                <input
                  id="den-protocolo"
                  className="form-control form-control-lg fw-bold"
                  readOnly
                  value={recibo.protocolo}
                  onClick={selecionar}
                  onFocus={selecionar}
                />
              </div>
              <div className="col-md-7">
                <label className="form-label small text-muted mb-0" htmlFor="den-chave">
                  Chave de acompanhamento
                </label>
                {/* web2-07: inteira também no celular (quebra em qualquer ponto). */}
                <textarea
                  id="den-chave"
                  className="form-control form-control-lg rh-codigo-recibo"
                  readOnly
                  rows={2}
                  value={recibo.chave}
                  onClick={selecionar}
                  onFocus={selecionar}
                />
              </div>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => void copiar()}>
                <i className="bi bi-clipboard me-1" aria-hidden="true" /> Copiar
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                onClick={() => window.print()}
              >
                <i className="bi bi-printer me-1" aria-hidden="true" /> Imprimir
              </button>
              <a
                className="btn btn-outline-secondary btn-sm"
                href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/canal/acompanhar`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <i className="bi bi-search me-1" aria-hidden="true" /> Página de acompanhamento
              </a>
            </div>
            <p className="small mt-2 mb-0" role="status" aria-live="polite">
              {copiado}
            </p>
            <p className="small text-muted mt-3 mb-0">
              Para acompanhar, use a página de acompanhamento (sem login), informando protocolo e chave.
            </p>
          </div>
        </div>
        <div className="text-center mt-3">
          <Link to="/" className="btn btn-link btn-sm">
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Acompanhar denúncia, sem login (RHC21–RHC23)

export function AcompanharDenuncia() {
  return (
    <MolduraDoCanal titulo="Acompanhar denúncia">
      <Acompanhamento />
    </MolduraDoCanal>
  );
}

function Acompanhamento() {
  const [protocolo, setProtocolo] = useState('');
  const [chave, setChave] = useState('');
  const [denuncia, setDenuncia] = useState<RH.DenunciaConsultada | null>(null);
  const [resposta, setResposta] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const aviso = useRef<HTMLDivElement>(null);
  const esquecer = () => {
    setDenuncia(null);
    setChave('');
    setProtocolo('');
    setResposta('');
    setOk(null);
    setErro(null);
  };
  useEsquecerAoSair(esquecer);
  useEffect(() => {
    if (erro || ok) aviso.current?.focus();
  }, [erro, ok]);

  async function consultar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    setOk(null);
    try {
      const r = await enviarSemRastro('/denuncias/consulta', RH.RespostaConsultaDenuncia, {
        protocolo,
        chave,
      });
      setDenuncia(r.denuncia);
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : MC.credenciaisNaoConferem);
    } finally {
      setEnviando(false);
    }
  }

  async function responder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando || !denuncia) return;
    setEnviando(true);
    setErro(null);
    setOk(null);
    try {
      const r = await enviarSemRastro('/denuncias/resposta', RH.RespostaConsultaDenuncia, {
        protocolo: denuncia.protocolo,
        chave,
        mensagem: resposta,
      });
      setDenuncia(r.denuncia);
      if (r.mensagem) setOk(r.mensagem);
      setResposta('');
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : 'Não foi possível enviar. Tente novamente.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="row justify-content-center">
      <div className="col-lg-7">
        <div ref={aviso} tabIndex={-1} aria-live="polite">
          {erro && (
            <div className="alert alert-danger" role="alert">
              {erro}
            </div>
          )}
          {ok && (
            <div className="alert alert-success" role="status">
              {ok}
            </div>
          )}
        </div>
        {!denuncia ? (
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-search me-1" aria-hidden="true" /> Acompanhar denúncia
            </div>
            <div className="card-body">
              <p className="small text-muted">
                Informe o protocolo e a chave recebidos ao abrir a denúncia. Esta consulta não exige login e
                não registra quem consultou.
              </p>
              <form onSubmit={(e) => void consultar(e)} autoComplete="off" aria-label="Acompanhar denúncia">
                <div className="mb-2">
                  <label className="form-label small" htmlFor="den-c-protocolo">
                    Protocolo
                  </label>
                  <input
                    id="den-c-protocolo"
                    type="text"
                    className="form-control"
                    placeholder="DEN-2026-XXXXXX"
                    required
                    maxLength={40}
                    value={protocolo}
                    onChange={(e) => setProtocolo(e.target.value)}
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label small" htmlFor="den-c-chave">
                    Chave
                  </label>
                  <input
                    id="den-c-chave"
                    type="password"
                    className="form-control"
                    placeholder="32 caracteres"
                    required
                    maxLength={80}
                    value={chave}
                    onChange={(e) => setChave(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary w-100" disabled={enviando}>
                  <i className="bi bi-search me-1" aria-hidden="true" />{' '}
                  {enviando ? 'Consultando…' : 'Consultar'}
                </button>
              </form>
            </div>
          </div>
        ) : (
          <>
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
                <span className="fw-semibold">
                  Protocolo <code>{denuncia.protocolo}</code>
                </span>
                <span className={`badge ${seloDenuncia(denuncia.situacao)}`}>
                  {RH.ROTULOS_SITUACAO_DENUNCIA[denuncia.situacao]}
                </span>
              </div>
              <div className="card-body">
                <div className="small text-muted mb-2">
                  Aberta em {dataCurta(denuncia.abertaEm)} ·{' '}
                  {RH.ROTULOS_CATEGORIA_DENUNCIA[denuncia.categoria]}
                </div>
                <h2 className="h6 fw-semibold">{denuncia.assunto}</h2>
                {denuncia.conclusao ? (
                  <div className="alert alert-success mt-3 mb-0">
                    <strong>Conclusão da comissão:</strong>
                    <br />
                    <span className="texto-livre">{denuncia.conclusao}</span>
                  </div>
                ) : denuncia.situacao === 'nova' || denuncia.situacao === 'em_apuracao' ? (
                  <div className="small text-muted">Ainda sem conclusão. Volte a consultar mais tarde.</div>
                ) : null}
              </div>
            </div>
            <div className="card border-0 shadow-sm">
              <div className="card-header bg-white fw-semibold">
                <i className="bi bi-chat-dots me-1" aria-hidden="true" /> Mensagens
              </div>
              <div className="card-body">
                {denuncia.mensagens.length === 0 && (
                  <p className="text-muted small mb-0">Nenhuma mensagem.</p>
                )}
                {denuncia.mensagens.map((m, i) => {
                  const daComissao = m.autor === 'comissao';
                  return (
                    <div
                      key={i}
                      className={`mb-2 p-2 rounded ${daComissao ? 'rh-balao-da-comissao me-4' : 'bg-light ms-4'}`}
                    >
                      <div className="small text-muted">
                        {daComissao ? 'Comissão' : 'Você'} ·{' '}
                        {daComissao ? quandoDaComissao(m.quando) : dataCurta(m.quando)}
                      </div>
                      <div className="texto-livre">{m.corpo}</div>
                    </div>
                  );
                })}
                {denuncia.aceitaMensagem && (
                  <form className="mt-3" onSubmit={(e) => void responder(e)} autoComplete="off">
                    <label className="visually-hidden" htmlFor="den-c-resposta">
                      Responder à comissão
                    </label>
                    <textarea
                      id="den-c-resposta"
                      className="form-control form-control-sm"
                      rows={3}
                      maxLength={LC.caracteresMensagemDenuncia}
                      required
                      placeholder="Acrescentar informações ou responder à comissão"
                      value={resposta}
                      onChange={(e) => setResposta(e.target.value)}
                    />
                    <button type="submit" className="btn btn-outline-primary btn-sm mt-2" disabled={enviando}>
                      <i className="bi bi-send me-1" aria-hidden="true" /> Enviar
                    </button>
                  </form>
                )}
              </div>
            </div>
            <div className="text-center mt-3">
              <button type="button" className="btn btn-link btn-sm" onClick={esquecer}>
                Consultar outro protocolo
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
