/**
 * Minha Área — o portal do funcionário (C/MyController.php, V/my/index.php,
 * _top.php e _bottom.php; docs/porte-rh-parte-d.md RHD7-RHD21).
 *
 * - Dentro do shell do app (DR318): o menu, o sino e o tema são os do núcleo;
 *   o herói com a foto, o nome, "cargo · departamento" e a admissão, o botão
 *   "Painel RH" (dashboard.view) e o rodapé da senha continuam como no PHP.
 * - Uma ida ao servidor (DR302): GET /api/rh/minha-area traz o cabeçalho, as
 *   abas visíveis com os selos e os dados de cada aba registrada.
 * - Sem vínculo com funcionário (DR305, XR307): o aviso e mais nada — nenhum
 *   redirecionamento, então não há laço possível com a entrada do RH.
 * - Abas: a do `#hash` (o link gravado nas notificações, `#solicitacoes`) ou
 *   a do `?aba=`; trocar de aba reescreve o hash sem recarregar (replaceState
 *   do script da página) e as setas andam entre as abas (padrão de abas ARIA).
 * - A aba já aberta continua montada (escondida) quando se troca de aba, como
 *   os painéis do PHP, que ficam todos na página: o texto digitado num
 *   formulário não se perde ao olhar outra aba (revisão 1, web1-02). Só se
 *   monta a aba na primeira visita (cada aba tem só o que a GET já trouxe).
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api } from '../../../api';
import { Carregando, FalhaAoCarregar } from '../../../componentes/Estados';
import { useTituloDaTela } from '../../../titulo';
import { dataBr, SemPermissao, useRh } from '../comum';
import { CHAVE_D, useImagemDaApi } from '../comumParteD';
import { ABAS_DA_WEB } from './abas';

function Heroi({ cabecalho, painel }: { cabecalho: RH.CabecalhoMinhaArea; painel: boolean }) {
  const foto = useImagemDaApi(cabecalho.temFoto ? '/rh/minha-area/foto' : null);
  return (
    <div className="my-hero py-4 px-3 px-md-4 mb-4">
      <div className="d-flex align-items-center gap-3 flex-wrap">
        {foto ? (
          <img src={foto} className="my-photo" alt="" />
        ) : (
          <div
            className="my-photo my-photo-vazia d-flex align-items-center justify-content-center"
            aria-hidden="true"
          >
            <i className="bi bi-person fs-1" />
          </div>
        )}
        <div className="flex-grow-1 rh-quebra">
          <h2 className="h3 mb-0 fw-bold">{cabecalho.nome}</h2>
          <div className="small my-hero-sub">
            {cabecalho.cargo ?? 'Funcionário'}
            {cabecalho.departamento ? ` · ${cabecalho.departamento}` : ''}
          </div>
          <div className="small my-hero-sub mt-1">
            <i className="bi bi-calendar-check me-1" aria-hidden="true" />
            Admissão: {dataBr(cabecalho.admissao)}
          </div>
        </div>
        {painel && (
          <Link to="/rh/painel" className="btn btn-outline-light btn-sm my-hero-botao">
            <i className="bi bi-speedometer2 me-1" aria-hidden="true" /> Painel RH
          </Link>
        )}
      </div>
    </div>
  );
}

function SemVinculo({
  vinculo,
  painel,
}: {
  vinculo: Extract<RH.VinculoMinhaArea, { ok: false }>;
  painel: boolean;
}) {
  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-person-badge me-2" aria-hidden="true" />
          Minha Área
        </h1>
      </div>
      <div className="alert alert-warning" role="alert">
        <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
        {vinculo.mensagem}
        {vinculo.podePainel && painel && (
          <>
            {' '}
            <Link to="/rh/painel" className="alert-link">
              Ir para o Dashboard
            </Link>
          </>
        )}
      </div>
    </>
  );
}

export function MinhaArea() {
  const { pode } = useRh();
  useTituloDaTela('Minha Área');
  const local = useLocation();
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const lista = useRef<HTMLDivElement>(null);
  const [visitadas, setVisitadas] = useState<readonly string[]>([]);
  const permitido = pode('my.view');
  const consulta = useQuery({
    queryKey: CHAVE_D.minhaArea,
    queryFn: () => api.get('/rh/minha-area', RH.MinhaAreaResposta),
    enabled: permitido,
  });

  if (!permitido) return <SemPermissao />;
  if (consulta.isPending) return <Carregando />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  const r = consulta.data;
  const painel = pode('dashboard.view');
  if (!r.vinculo.ok || !r.cabecalho) {
    const v = r.vinculo.ok
      ? ({
          ok: false,
          motivo: 'sem_funcionario',
          mensagem: RH.MENSAGENS_RH_D.funcionarioNaoEncontrado,
          podePainel: false,
        } as const)
      : r.vinculo;
    return <SemVinculo vinculo={v} painel={painel} />;
  }

  const abas = r.abas.filter((a) => ABAS_DA_WEB[a.id as RH.IdAbaMinhaArea]);
  const pedida = RH.abaInicialValida(local.hash.replace(/^#/, '') || params.get('aba'));
  const atual = abas.find((a) => a.id === pedida)?.id ?? abas[0]?.id ?? 'inicio';
  // A aba aberta entra nas montadas e não sai mais (web1-02).
  if (!visitadas.includes(atual)) setVisitadas([...visitadas, atual]);
  const montada = (id: string) => id === atual || visitadas.includes(id);

  const irPara = (id: string, foco = false) => {
    void navegar({ pathname: local.pathname, search: local.search, hash: `#${id}` }, { replace: true });
    window.scrollTo({ top: 0 });
    if (foco) requestAnimationFrame(() => lista.current?.querySelector<HTMLElement>(`#aba-${id}`)?.focus());
  };

  function teclas(e: KeyboardEvent<HTMLDivElement>) {
    const i = abas.findIndex((a) => a.id === atual);
    let alvo = -1;
    if (e.key === 'ArrowRight') alvo = (i + 1) % abas.length;
    else if (e.key === 'ArrowLeft') alvo = (i - 1 + abas.length) % abas.length;
    else if (e.key === 'Home') alvo = 0;
    else if (e.key === 'End') alvo = abas.length - 1;
    if (alvo < 0) return;
    e.preventDefault();
    irPara(abas[alvo]!.id, true);
  }

  return (
    <div className="rh-minha-area">
      <h1 className="visually-hidden">Minha Área</h1>
      <Heroi cabecalho={r.cabecalho} painel={painel} />
      <div className="my-tabs" role="tablist" aria-label="Minha Área" ref={lista} onKeyDown={teclas}>
        {abas.map((a) => {
          const ativa = a.id === atual;
          return (
            <a
              key={a.id}
              id={`aba-${a.id}`}
              href={`#${a.id}`}
              role="tab"
              aria-selected={ativa}
              aria-controls={montada(a.id) ? `painel-${a.id}` : undefined}
              tabIndex={ativa ? 0 : -1}
              className={ativa ? 'active' : undefined}
              onClick={(e) => {
                e.preventDefault();
                irPara(a.id);
              }}
            >
              <i className={`bi ${a.icone}`} aria-hidden="true" /> {a.rotulo}
              {a.selo ? (
                <span
                  className={`badge ${a.id === 'solicitacoes' ? 'bg-warning text-dark' : 'bg-danger'}`}
                  aria-label={`${a.selo} pendente(s)`}
                >
                  {a.selo}
                </span>
              ) : null}
            </a>
          );
        })}
      </div>
      <div id="painel-minha-area">
        {abas
          .filter((a) => montada(a.id))
          .map((a) => {
            const Conteudo = ABAS_DA_WEB[a.id as RH.IdAbaMinhaArea];
            return (
              <section
                key={a.id}
                id={`painel-${a.id}`}
                role="tabpanel"
                aria-labelledby={`aba-${a.id}`}
                tabIndex={-1}
                hidden={a.id !== atual}
              >
                {Conteudo && (
                  <Conteudo dados={r.dados} hoje={r.hoje} irPara={(id) => irPara(id)} pode={pode} />
                )}
              </section>
            );
          })}
      </div>
      <div className="text-center text-muted small mt-4">
        Precisa alterar sua senha? Acesse <Link to="/perfil/seguranca">Senha e Segurança</Link>.
      </div>
    </div>
  );
}
