/**
 * Abas "Fila" e "Diagnóstico" do e-mail (docs/porte-administracao.md
 * AD75–AD83, AD112; C/admin_mail.php:467-625).
 *
 * - Fila: os números (com as que esperam a próxima tentativa, XN31), o
 *   alerta das retidas, o aviso da espera com a hora da próxima tentativa,
 *   "Processar agora" (a mesma trava da rotina e teto de 60 s, XA20: o 409
 *   vira o aviso; respeita a espera entre as tentativas — porte-nucleo.md
 *   §21.5) e "Reenfileirar falhas", e as 60 últimas mensagens. Com
 *   mensagens canceladas por uma restauração, o aviso de que reenfileirar
 *   as devolveria (AD112).
 * - Diagnóstico: "Este servidor" e "Fila e rotina automática" (itens do
 *   Node, XA21), as verificações que saem para a rede (DNS e portas, só sob
 *   clique; o resultado fica na tela até sair dela) e o que fica fora do
 *   alcance do sistema.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao, Nucleo } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { avisar } from '../../../avisos';
import { Carregando, FalhaAoCarregar } from '../../../componentes/Estados';
import { useTituloDaTela } from '../../../titulo';
import { CHAVES_ADMIN, ListaDeVerificacao } from '../comum';
import { LimitesDoTeste } from './Testes';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const CHAVE_FILA = [...CHAVES_ADMIN.email, 'fila'] as const;
/** XN31: a espera efetiva entre as tentativas (nunca menos que a reserva), a mesma da API. */
const ESPERA_MIN = Math.max(Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos, Nucleo.FILA_EMAIL.reservaMinutos);

const NUMEROS_FILA = [
  { chave: 'pendentes', rotulo: 'Pendentes', icone: 'bi-hourglass-split', classe: 'text-bg-warning' },
  {
    chave: 'esperando',
    rotulo: 'Esperando a próxima tentativa',
    icone: 'bi-clock-history',
    classe: 'text-bg-info',
  },
  {
    chave: 'retidos',
    rotulo: 'Retidas por configuração',
    icone: 'bi-pause-circle',
    classe: 'text-bg-secondary',
  },
  { chave: 'falhas', rotulo: 'Com falha', icone: 'bi-x-octagon', classe: 'text-bg-danger' },
  { chave: 'enviados', rotulo: 'Enviadas', icone: 'bi-check2-circle', classe: 'text-bg-success' },
] as const;

const ESTADO_FILA: Record<Administracao.LinhaFila['estado'], [string, string]> = {
  enviada: ['enviada', 'text-bg-success'],
  falhou: ['falhou', 'text-bg-danger'],
  retida: ['retida', 'text-bg-secondary'],
  pendente: ['pendente', 'text-bg-warning'],
};

/** date('d/m H:i'). */
function quandoCurto(em: string): string {
  return `${em.slice(8, 10)}/${em.slice(5, 7)} ${em.slice(11, 16)}`;
}

export function AbaFila() {
  useTituloDaTela('E-mail — fila');
  const cliente = useQueryClient();
  const fila = useQuery({
    queryKey: CHAVE_FILA,
    queryFn: () => api.get('/admin/email/fila', Administracao.TelaFila),
  });
  const [ocupado, setOcupado] = useState(false);

  async function executar(acao: () => Promise<string>, erro: string) {
    setOcupado(true);
    try {
      avisar('sucesso', await acao());
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : erro);
    } finally {
      setOcupado(false);
      await cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.email });
      window.scrollTo(0, 0);
    }
  }

  const processar = () =>
    void executar(async () => {
      const r = await api.post('/admin/email/fila/processar', Nucleo.ResultadoProcessamento);
      const feito = M.processado(r.enviados, r.falhas, r.reagendados);
      // XN31 (porte-nucleo.md §21.5, item 4): o botão respeita a espera; os zeros têm explicação.
      const depois = await api.get('/admin/email/fila', Administracao.TelaFila);
      const e = depois.estatistica;
      return e.esperando > 0
        ? `${feito} ${M.filaEsperando(e.esperando, ESPERA_MIN, e.proximaTentativa)}`
        : feito;
    }, 'Não foi possível processar a fila.');
  const reenfileirar = () =>
    void executar(async () => {
      const r = await api.post('/admin/email/fila/reenfileirar', Administracao.RespostaComAviso);
      return r.mensagem;
    }, 'Não foi possível reenfileirar as falhas.');

  if (fila.isPending) return <Carregando />;
  if (fila.isError) return <FalhaAoCarregar erro={fila.error} />;
  const { estatistica, linhas, canceladasPelaRestauracao } = fila.data;
  return (
    <>
      <div className="row g-3 mb-3" data-teste="numeros-fila">
        {NUMEROS_FILA.map((n) => (
          <div className="col-6 col-lg" key={n.chave} data-teste={`fila-${n.chave}`}>
            <div className="card h-100">
              <div className="card-body d-flex align-items-center gap-3">
                <span className={`badge ${n.classe} fs-6`}>
                  <i className={`bi ${n.icone}`} aria-hidden="true" />
                </span>
                <div>
                  <div className="fs-4 fw-semibold">{estatistica[n.chave]}</div>
                  <div className="small text-muted">{n.rotulo}</div>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      {estatistica.retidos > 0 && (
        <div className="alert alert-warning">
          <strong>Mensagens retidas.</strong> Elas falharam por um motivo que vale para todas (envio
          desligado, servidor não informado, autenticação recusada) e por isso <em>não</em> gastaram
          tentativas: assim que a configuração for corrigida, a próxima execução da rotina as envia.
        </div>
      )}
      {estatistica.esperando > 0 && (
        <div className="alert alert-info" data-teste="aviso-espera">
          {M.filaEsperando(estatistica.esperando, ESPERA_MIN, estatistica.proximaTentativa)}
        </div>
      )}
      {canceladasPelaRestauracao > 0 && (
        <div className="alert alert-warning" data-teste="canceladas-restauracao">
          <strong>{canceladasPelaRestauracao} mensagem(ns) cancelada(s) pela restauração do backup.</strong>{' '}
          Elas voltaram do backup e reenviariam e-mails já entregues: “Reenfileirar falhas” as devolveria à
          fila junto com as outras falhas.
        </div>
      )}
      <div className="d-flex flex-wrap gap-1">
        <button type="button" className="btn btn-sm btn-primary" disabled={ocupado} onClick={processar}>
          <i className="bi bi-play me-1" aria-hidden="true" />
          Processar agora
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          disabled={ocupado}
          onClick={reenfileirar}
        >
          <i className="bi bi-arrow-repeat me-1" aria-hidden="true" />
          Reenfileirar falhas
        </button>
      </div>
      <div className="table-responsive mt-3">
        <table className="table table-sm align-middle tabela-empilhada" data-teste="linhas-fila">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Quando</th>
              <th scope="col">Para</th>
              <th scope="col">Assunto</th>
              <th scope="col">Estado</th>
              <th scope="col">Via</th>
              <th scope="col">Erro</th>
            </tr>
          </thead>
          <tbody>
            {linhas.length === 0 && (
              <tr>
                <td colSpan={7} className="text-center text-muted py-4">
                  {M.filaVazia}
                </td>
              </tr>
            )}
            {linhas.map((l) => {
              const [rotulo, classe] = ESTADO_FILA[l.estado];
              return (
                <tr key={l.id}>
                  <td className="text-muted">{l.id}</td>
                  <td className="text-nowrap small" data-rotulo="Quando">
                    {quandoCurto(l.quando)}
                  </td>
                  <td className="small text-break" data-rotulo="Para">
                    {l.para} {l.teste && <span className="badge text-bg-light border">teste</span>}
                  </td>
                  <td className="small" data-rotulo="Assunto">
                    {Administracao.cortarCaracteres(l.assunto, 60)}
                  </td>
                  <td data-rotulo="Estado">
                    <span className={`badge ${classe}`}>{rotulo}</span>
                    {l.tentativas > 0 && <span className="small text-muted"> {l.tentativas}x</span>}
                  </td>
                  <td className="small" data-rotulo="Via">
                    {l.via === 'mail' ? (
                      <span title="Entregue ao sendmail local — prova menos que um 250 do SMTP">mail()</span>
                    ) : (
                      (l.via ?? '')
                    )}
                  </td>
                  <td className="small text-muted coluna-erro" data-rotulo="Erro">
                    {l.codigo && <span className="badge text-bg-light border me-1">{l.codigo}</span>}
                    {Administracao.cortarCaracteres(l.erro ?? '', 160)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function AbaDiagnostico() {
  useTituloDaTela('E-mail — diagnóstico');
  const diagnostico = useQuery({
    queryKey: [...CHAVES_ADMIN.email, 'diagnostico'],
    queryFn: () => api.get('/admin/email/diagnostico', Administracao.Diagnostico),
  });
  const [resultado, setResultado] = useState<Administracao.ItensDiagnostico | null>(null);
  const [verificando, setVerificando] = useState<'dns' | 'portas' | null>(null);

  async function verificar(qual: 'dns' | 'portas') {
    setVerificando(qual);
    try {
      setResultado(await api.post(`/admin/email/diagnostico/${qual}`, Administracao.ItensDiagnostico));
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'A verificação não pôde ser feita.');
    } finally {
      setVerificando(null);
    }
  }

  if (diagnostico.isPending) return <Carregando />;
  if (diagnostico.isError) return <FalhaAoCarregar erro={diagnostico.error} />;
  const d = diagnostico.data;
  return (
    <div className="row g-3">
      <div className="col-12 col-xl-6">
        <div className="card mb-3">
          <div className="card-header">
            <h2 className="h6 mb-0 fw-normal">Este servidor</h2>
          </div>
          <ListaDeVerificacao itens={d.servidor} />
        </div>
        <div className="card">
          <div className="card-header">
            <h2 className="h6 mb-0 fw-normal">Fila e rotina automática</h2>
          </div>
          <ListaDeVerificacao itens={d.fila} />
        </div>
      </div>
      <div className="col-12 col-xl-6">
        <div className="card mb-3">
          <div className="card-header">
            <h2 className="h6 mb-0 fw-normal">Verificações que saem para a rede</h2>
          </div>
          <div className="card-body">
            <p className="small text-muted">
              Estas consultas podem demorar alguns segundos e por isso só rodam quando você pede.
            </p>
            <div className="d-flex flex-wrap gap-1">
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                disabled={verificando !== null}
                onClick={() => void verificar('dns')}
              >
                <i className="bi bi-shield-check me-1" aria-hidden="true" />
                Verificar SPF, DKIM e DMARC
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                disabled={verificando !== null}
                onClick={() => void verificar('portas')}
              >
                <i className="bi bi-ethernet me-1" aria-hidden="true" />
                Testar portas de saída
              </button>
            </div>
            {verificando && (
              <div className="mt-2" aria-live="polite">
                <Carregando texto="Verificando…" />
              </div>
            )}
          </div>
          {resultado && (
            <div data-teste="resultado-rede" aria-live="polite">
              <div className="card-header bg-transparent small text-muted">
                Resultado de{' '}
                {`${resultado.verificadoEm.slice(8, 10)}/${resultado.verificadoEm.slice(5, 7)}/${resultado.verificadoEm.slice(0, 4)} ${resultado.verificadoEm.slice(11, 19)}`}
              </div>
              <ListaDeVerificacao itens={resultado.itens} />
            </div>
          )}
        </div>
        <div className="card">
          <div className="card-header">
            <h2 className="h6 mb-0 fw-normal">Fora do alcance do sistema</h2>
          </div>
          <div className="card-body small">
            <LimitesDoTeste />
          </div>
        </div>
      </div>
    </div>
  );
}
