/**
 * Administração do sistema: Atualizações de banco, Checkup e o status do
 * Backup (docs/porte-administracao.md AD93–AD112).
 *
 * - Atualizações de banco (C/admin.php:1443-1494): a tabela dos arquivos de
 *   sql/migrations/ com o estado; a tela só lê (XA24): quem aplica é o
 *   comando do servidor, com a conta de DDL e a trava, e a tela mostra o
 *   comando.
 * - Checkup (C/admin.php:1571-1663): o resumo, os selos por nível e os seis
 *   grupos, reescrito para o VPS (XA25); só leitura. O teste de exposição
 *   das pastas vira o smoke-test diário do servidor (o resultado aparece no
 *   grupo Segurança).
 * - Backup (DA1, padrão a confirmar pelo dono): não gera nem restaura pela
 *   tela; mostra o último backup oficial (dump do MariaDB + cópia externa),
 *   a conferência e o ensaio de restauração, e como restaurar pela linha de
 *   comando (inclusive os pacotes antigos do PHP).
 */
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Administracao } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { dataHoraBr } from '../../formatos';
import { useTituloDaTela } from '../../titulo';

const M = Administracao.MENSAGENS_ADMINISTRACAO;

export function Atualizacoes() {
  useTituloDaTela('Atualizações de banco');
  const estado = useQuery({
    queryKey: ['admin', 'migracoes'],
    queryFn: () => api.get('/admin/migracoes', Administracao.EstadoMigracoes),
  });
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-database-up me-2" aria-hidden="true" />
          {M.atualizacoesTitulo}
        </h1>
        <Link className="btn btn-outline-primary" to="/admin/checkup">
          <i className="bi bi-heart-pulse me-1" aria-hidden="true" />
          Checkup do sistema
        </Link>
      </div>
      <p className="text-muted small">
        Cada versão do sistema pode trazer alterações de estrutura (novas tabelas e colunas) em{' '}
        <code>sql/migrations/</code>. Os scripts são idempotentes: podem ser reaplicados com segurança.
        Recomenda-se um backup do banco antes de aplicar. A aplicação é feita no servidor, pelo responsável,
        com o comando abaixo — esta tela só mostra o que está aplicado e o que está pendente.
      </p>
      {estado.isPending ? (
        <Carregando />
      ) : estado.isError ? (
        <FalhaAoCarregar erro={estado.error} />
      ) : (
        <>
          {!estado.data.pastaEncontrada && (
            <div className="alert alert-warning">
              <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />A pasta das migrações desta
              versão não foi encontrada no servidor (<code>MIGRACOES_DIR</code>): não dá para dizer o que está
              pendente.
            </div>
          )}
          {estado.data.pendentes > 0 && (
            <div className="alert alert-warning" data-teste="migracoes-pendentes">
              <strong>{estado.data.pendentes} atualização(ões) pendente(s).</strong> No servidor, rode:{' '}
              <code className="user-select-all">{estado.data.comando}</code>
            </div>
          )}
          <div className="card">
            <div className="table-responsive">
              <table
                className="table table-hover mb-0 align-middle tabela-empilhada"
                data-teste="tabela-migracoes"
              >
                <thead>
                  <tr>
                    <th scope="col">Arquivo</th>
                    <th scope="col" className="text-center">
                      Status
                    </th>
                    <th scope="col">Aplicada em</th>
                  </tr>
                </thead>
                <tbody>
                  {estado.data.arquivos.length === 0 && (
                    <tr>
                      <td colSpan={3} className="text-center text-muted py-4">
                        {M.nenhumArquivoMigracao}
                      </td>
                    </tr>
                  )}
                  {estado.data.arquivos.map((a) => (
                    <tr key={a.arquivo}>
                      <td className="font-monospace small text-break">{a.arquivo}</td>
                      <td className="text-center" data-rotulo="Status">
                        {a.aplicada ? (
                          <span className="badge text-bg-success">aplicada</span>
                        ) : (
                          <span className="badge text-bg-warning">pendente</span>
                        )}
                      </td>
                      <td className="small text-muted" data-rotulo="Aplicada em">
                        {a.aplicadaEm ? dataHoraBr(a.aplicadaEm) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  );
}

const COR_NIVEL: Record<Administracao.NivelVerificacao, string> = {
  ok: 'success',
  aviso: 'warning',
  erro: 'danger',
  info: 'secondary',
};
const ICONE_NIVEL: Record<Administracao.NivelVerificacao, string> = {
  ok: 'bi-check-circle-fill',
  aviso: 'bi-exclamation-triangle-fill',
  erro: 'bi-x-octagon-fill',
  info: 'bi-info-circle-fill',
};

export function Checkup() {
  useTituloDaTela('Checkup do sistema');
  const checkup = useQuery({
    queryKey: ['admin', 'checkup'],
    queryFn: () => api.get('/admin/checkup', Administracao.Checkup),
    refetchOnWindowFocus: false,
  });
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-heart-pulse me-2" aria-hidden="true" />
          {M.checkupTitulo}
        </h1>
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn btn-outline-secondary" to="/admin/atualizacoes">
            <i className="bi bi-database-up me-1" aria-hidden="true" />
            Atualizações de banco
          </Link>
          <button
            type="button"
            className="btn btn-outline-primary"
            disabled={checkup.isFetching}
            onClick={() => void checkup.refetch()}
          >
            <i className="bi bi-arrow-clockwise me-1" aria-hidden="true" />
            Verificar de novo
          </button>
        </div>
      </div>
      {checkup.isPending ? (
        <Carregando texto="Verificando…" />
      ) : checkup.isError ? (
        <FalhaAoCarregar erro={checkup.error} />
      ) : (
        <ResultadoDoCheckup dados={checkup.data} />
      )}
    </>
  );
}

function ResultadoDoCheckup({ dados }: { dados: Administracao.Checkup }) {
  const resumo = Administracao.resumoDoCheckup(dados.grupos.flatMap((g) => g.itens));
  const cor = resumo.nivel === 'erro' ? 'danger' : resumo.nivel === 'aviso' ? 'warning' : 'success';
  const icone =
    resumo.nivel === 'erro'
      ? 'bi-x-octagon'
      : resumo.nivel === 'aviso'
        ? 'bi-exclamation-triangle'
        : 'bi-check-circle';
  return (
    <>
      <div
        className={`alert alert-${cor} d-flex flex-wrap align-items-center gap-3`}
        data-teste="resumo-checkup"
      >
        <div className="fs-2">
          <i className={`bi ${icone}`} aria-hidden="true" />
        </div>
        <div className="flex-grow-1">
          <h2 className="h5 mb-1">{resumo.titulo}</h2>
          <div className="small">
            <span className="badge text-bg-success me-1">{resumo.contagem.ok} ok</span>
            <span className="badge text-bg-warning me-1">{resumo.contagem.aviso} atenção</span>
            <span className="badge text-bg-danger me-1">{resumo.contagem.erro} problema</span>
            <span className="badge text-bg-secondary">{resumo.contagem.info} informação</span>
            <span className="text-muted ms-2">verificado em {dataHoraBr(dados.verificadoEm)}</span>
          </div>
        </div>
      </div>
      <p className="text-muted small">{M.checkupSoLeitura}</p>
      {dados.grupos.map((g) => {
        const meta = Administracao.GRUPOS_CHECKUP[g.chave];
        const erros = g.itens.filter((i) => i.nivel === 'erro').length;
        const avisos = g.itens.filter((i) => i.nivel === 'aviso').length;
        return (
          <section className="card mb-3" key={g.chave} aria-label={meta.rotulo}>
            <div className="card-header d-flex flex-wrap align-items-center gap-2">
              <i className={`bi ${meta.icone}`} aria-hidden="true" />
              <h3 className="h6 mb-0 fw-bold">{meta.rotulo}</h3>
              <span className="ms-auto small">
                {erros > 0 && <span className="badge text-bg-danger me-1">{erros} problema(s)</span>}
                {avisos > 0 && <span className="badge text-bg-warning">{avisos} atenção</span>}
                {erros === 0 && avisos === 0 && <span className="badge text-bg-success">tudo ok</span>}
              </span>
            </div>
            <ul className="list-group list-group-flush">
              {g.itens.map((i, n) => (
                <li className="list-group-item d-flex gap-3" key={n}>
                  <div className={`text-${COR_NIVEL[i.nivel]} pt-1`}>
                    <i className={`bi ${ICONE_NIVEL[i.nivel]}`} aria-hidden="true" />
                    <span className="visually-hidden">{Administracao.ROTULOS_NIVEL[i.nivel]}</span>
                  </div>
                  <div className="flex-grow-1 text-break">
                    <div className="fw-semibold">{i.titulo}</div>
                    <div className="small text-body-secondary">{i.detalhe}</div>
                    {i.acao && (
                      <div className="small mt-1">
                        <i className="bi bi-arrow-right-short" aria-hidden="true" />
                        <strong>O que fazer:</strong> {i.acao}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

/** Tamanho legível (1,2 MB), com a vírgula do português. */
function tamanho(bytes: number): string {
  const unidades = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let u = 0;
  while (v >= 1024 && u < unidades.length - 1) {
    v /= 1024;
    u++;
  }
  return `${u === 0 ? v : v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${unidades[u]}`;
}

function idadeEmTexto(horas: number): string {
  if (horas < 1) return 'há menos de 1 hora';
  if (horas < 48) return `há ${Math.floor(horas)} hora(s)`;
  return `há ${Math.floor(horas / 24)} dia(s)`;
}

export function Backup() {
  useTituloDaTela('Backup');
  const status = useQuery({
    queryKey: ['admin', 'backup'],
    queryFn: () => api.get('/admin/backup', Administracao.StatusBackup),
  });
  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-hdd-stack me-2" aria-hidden="true" />
        Backup
      </h1>
      <p className="text-muted small">
        O backup oficial é a cópia do banco (dump do MariaDB) e das pastas de arquivos, feita todo dia pela
        rotina do servidor e guardada fora dele. Esta tela só mostra o que a rotina registrou: gerar, baixar e
        restaurar não são feitos por aqui.
      </p>
      {status.isPending ? (
        <Carregando />
      ) : status.isError ? (
        <FalhaAoCarregar erro={status.error} />
      ) : (
        <StatusDoBackup dados={status.data} />
      )}
      <ComoRestaurar />
    </>
  );
}

function StatusDoBackup({ dados }: { dados: Administracao.StatusBackup }) {
  if (!dados.registrado || !dados.estado) {
    return (
      <div className="alert alert-warning" data-teste="sem-backup">
        <strong>{M.semBackupRegistrado}</strong> Confira se a rotina de backup do servidor está ligada (
        <code>unificar-backup.timer</code>) e se o arquivo de estado dela está configurado em{' '}
        <code>BACKUP_ESTADO</code> no <code>webapp.env</code>.
      </div>
    );
  }
  const { backup, conferencia, ensaio } = dados.estado;
  const cor = dados.nivel === 'ok' ? 'success' : dados.nivel === 'aviso' ? 'warning' : 'danger';
  return (
    <div className="row g-3 mb-3" data-teste="status-backup">
      <div className="col-12 col-lg-4">
        <div className="card h-100">
          <div className="card-header d-flex align-items-center gap-2">
            <h2 className="h6 mb-0 fw-normal">Último backup</h2>
            <span className={`badge text-bg-${cor} ms-auto`}>
              {dados.nivel === 'ok' ? 'em dia' : dados.nivel === 'aviso' ? 'atrasado' : 'muito atrasado'}
            </span>
          </div>
          <div className="card-body">
            {backup ? (
              <dl className="row small mb-0">
                <dt className="col-5">Término</dt>
                <dd className="col-7">
                  {dataHoraBr(backup.fim)}
                  {dados.idadeHoras !== null && (
                    <div className="text-muted">{idadeEmTexto(dados.idadeHoras)}</div>
                  )}
                </dd>
                <dt className="col-5">Cópia</dt>
                <dd className="col-7 font-monospace">{backup.snapshot.slice(0, 8)}</dd>
                <dt className="col-5">Banco (dump)</dt>
                <dd className="col-7">{tamanho(backup.bytesBanco)}</dd>
                <dt className="col-5">Arquivos</dt>
                <dd className="col-7">{backup.arquivos.toLocaleString('pt-BR')}</dd>
                <dt className="col-5">Enviado</dt>
                <dd className="col-7">{tamanho(backup.bytesAdicionados)}</dd>
              </dl>
            ) : (
              <p className="small text-muted mb-0">Nenhum backup concluído registrado.</p>
            )}
          </div>
        </div>
      </div>
      <div className="col-12 col-lg-4">
        <div className="card h-100">
          <div className="card-header">
            <h2 className="h6 mb-0 fw-normal">Conferência</h2>
          </div>
          <div className="card-body small">
            {conferencia ? (
              <>
                <p className="mb-1">
                  {conferencia.ok ? (
                    <span className="badge text-bg-success">íntegra</span>
                  ) : (
                    <span className="badge text-bg-danger">com problema</span>
                  )}
                </p>
                <p className="mb-0 text-muted">
                  Última conferência das cópias em {dataHoraBr(conferencia.fim)}.
                </p>
              </>
            ) : (
              <p className="mb-0 text-muted">A conferência semanal das cópias ainda não rodou.</p>
            )}
          </div>
        </div>
      </div>
      <div className="col-12 col-lg-4">
        <div className="card h-100">
          <div className="card-header">
            <h2 className="h6 mb-0 fw-normal">Ensaio de restauração</h2>
          </div>
          <div className="card-body small">
            {ensaio ? (
              <>
                <p className="mb-1">
                  {ensaio.ok ? (
                    <span className="badge text-bg-success">restaurou</span>
                  ) : (
                    <span className="badge text-bg-danger">falhou</span>
                  )}
                </p>
                <p className="mb-0 text-muted">
                  Último ensaio em {dataHoraBr(ensaio.fim)}, em {ensaio.segundos} s.
                </p>
              </>
            ) : (
              <p className="mb-0 text-muted">Nenhum ensaio de restauração registrado.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ComoRestaurar() {
  return (
    <div className="card">
      <div className="card-header">
        <h2 className="h6 mb-0 fw-normal">Como restaurar</h2>
      </div>
      <div className="card-body small">
        <p>
          A restauração é feita no servidor, pelo responsável, com <code>sudo unificar-restaurar</code> (a
          última cópia ou a escolhida com <code>--snapshot=ID</code>). Antes de tocar em qualquer coisa o
          comando guarda uma cópia do banco atual; depois carrega o banco e as pastas de arquivos (
          <code>--sem-arquivos</code> para só o banco) e faz a mesma higiene do sistema antigo: a fila de
          e-mails pendente é cancelada (<code>--fila-email=cancelar|apagar|manter</code>), os pedidos de
          redefinição de senha e as tentativas de login são apagados, todas as sessões caem e quem estava
          conectado entra de novo.
        </p>
        <p>
          Depois de uma restauração, “Reenfileirar falhas” na fila de e-mails devolveria as mensagens
          canceladas pela restauração: a aba Fila avisa quando houver.
        </p>
        <p className="mb-0">
          Os pacotes antigos gerados pelo sistema anterior (<code>.tar.gz</code>) só são restaurados com o
          código dele, numa máquina com o PHP de linha de comando e o repositório: primeiro em outro banco (
          <code>php scripts/restore.php --inspect</code> e o modo de teste), e em produção com o app e as
          rotinas parados, seguido da limpeza das sessões do <code>unificar-restaurar</code>.
        </p>
      </div>
    </div>
  );
}
