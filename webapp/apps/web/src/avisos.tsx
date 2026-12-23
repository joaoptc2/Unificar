/**
 * Avisos de uma tela para a seguinte — o Core\Flash do PHP. No PHP, a ação
 * grava a mensagem na sessão, redireciona e a página de destino a mostra
 * uma vez, no topo, fechável e sumindo sozinha em 8 s (assets/core/app.js).
 *
 * Aqui o aviso fica em memória com a rota onde deve aparecer: quem salva
 * chama avisar(...) e navega; o shell mostra os avisos da rota atual e
 * descarta os das outras quando a rota muda. Nada vai para o histórico do
 * navegador (voltar ou recarregar não repete o aviso, como no PHP).
 *
 * Os avisos do módulo Documentos são os do helpers.php do módulo
 * (_doc_flash_html): quatro tipos (também "info"), com o ícone de cada um, e
 * somem em 5 s (assets/documentos/app.js) — `avisarDocumentos`.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router';

export type TipoAviso = 'sucesso' | 'erro' | 'aviso' | 'info';

interface Aviso {
  id: number;
  tipo: TipoAviso;
  texto: string;
  rota: string;
  /** Com o ícone do tipo (os avisos do módulo Documentos). */
  icone: boolean;
  /** Tempo até sumir sozinho; 0 = só some pelo "Fechar" (o erro da Manutenção, web2-02). */
  ms: number;
}

let avisos: Aviso[] = [];
let proximoId = 1;
const ouvintes = new Set<() => void>();

function publicar(novos: Aviso[]): void {
  avisos = novos;
  for (const o of ouvintes) o();
}

/**
 * Agenda um aviso. `rota` é o caminho (sem o BASE) da tela que vai mostrá-lo;
 * sem ela, a tela atual.
 */
export function avisar(
  tipo: TipoAviso,
  texto: string,
  rota?: string,
  opcoes: { icone?: boolean; ms?: number } = {},
): void {
  const destino = rota ?? window.location.pathname.slice(import.meta.env.BASE_URL.length - 1);
  // O mesmo texto repetido na mesma tela (dois cliques) aparece uma vez só.
  publicar([
    ...avisos.filter((a) => !(a.rota === destino && a.texto === texto)),
    { id: proximoId++, tipo, texto, rota: destino, icone: opcoes.icone ?? false, ms: opcoes.ms ?? 8000 },
  ]);
}

/** O aviso do módulo Documentos: com ícone, fechando em 5 s (D8). */
export function avisarDocumentos(tipo: TipoAviso, texto: string, rota?: string): void {
  avisar(tipo, texto, rota, { icone: true, ms: 5000 });
}

export function fecharAviso(id: number): void {
  publicar(avisos.filter((a) => a.id !== id));
}

const assinar = (o: () => void) => {
  ouvintes.add(o);
  return () => ouvintes.delete(o);
};

const CLASSE: Record<TipoAviso, string> = {
  sucesso: 'success',
  erro: 'danger',
  aviso: 'warning',
  info: 'info',
};
const ICONE: Record<TipoAviso, string> = {
  sucesso: 'bi-check-circle',
  erro: 'bi-exclamation-circle',
  aviso: 'bi-exclamation-triangle',
  info: 'bi-info-circle',
};

function UmAviso({ aviso }: { aviso: Aviso }) {
  useEffect(() => {
    if (aviso.ms <= 0) return;
    const t = setTimeout(() => fecharAviso(aviso.id), aviso.ms);
    return () => clearTimeout(t);
  }, [aviso.id, aviso.ms]);
  // Vários erros de validação chegam num aviso só, um por linha (o <br> do PHP).
  const linhas = aviso.texto.split('\n');
  return (
    <div className={`alert alert-${CLASSE[aviso.tipo]} alert-dismissible fade show`} role="alert">
      {aviso.icone && <i className={`bi ${ICONE[aviso.tipo]} me-2`} aria-hidden="true" />}
      {linhas.map((l, i) => (
        <span key={i}>
          {i > 0 && <br />}
          {l}
        </span>
      ))}
      <button type="button" className="btn-close" aria-label="Fechar" onClick={() => fecharAviso(aviso.id)} />
    </div>
  );
}

/** Os avisos da rota atual (no topo do conteúdo, como o layout.php). */
export function Avisos() {
  const lista = useSyncExternalStore(assinar, () => avisos);
  const { pathname } = useLocation();
  useEffect(() => {
    if (avisos.some((a) => a.rota !== pathname)) publicar(avisos.filter((a) => a.rota === pathname));
  }, [pathname]);
  const daqui = lista.filter((a) => a.rota === pathname);
  if (daqui.length === 0) return null;
  return (
    <div className="portal-avisos">
      {daqui.map((a) => (
        <UmAviso key={a.id} aviso={a} />
      ))}
    </div>
  );
}

/**
 * O "Flash::set + core_redirect" do PHP numa tela que não pode abrir (ex.:
 * documento inexistente): agenda o aviso e vai para o destino.
 */
export function VoltarComAviso({
  tipo,
  texto,
  para,
  documentos = false,
}: {
  tipo: TipoAviso;
  texto: string;
  para: string;
  /** No formato dos avisos do módulo Documentos (ícone, 5 s). */
  documentos?: boolean;
}) {
  const navegar = useNavigate();
  useEffect(() => {
    if (documentos) avisarDocumentos(tipo, texto, para);
    else avisar(tipo, texto, para);
    void navegar(para, { replace: true });
  }, [tipo, texto, para, navegar, documentos]);
  return null;
}
