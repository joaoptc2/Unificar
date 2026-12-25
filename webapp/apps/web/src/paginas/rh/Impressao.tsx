/**
 * Impressão da ficha — views/employees/print.php (RHA30): a folha A4 com o
 * nome da instituição, "Ficha Funcional — emitida em", os dados pessoais e
 * contratuais, vencimentos, atestados, documentos, histórico e observações,
 * a barra "← Voltar" / "Imprimir / Salvar como PDF" (some na impressão) e o
 * rodapé "Documento gerado automaticamente…". Fora do shell, como o PHP.
 *
 * O CID, o médico e o CRM só vêm para quem tem certificates.view (XR4): sem
 * a permissão, a tabela de atestados mostra a data e os dias. A foto vem pela
 * rota autenticada (DR5).
 *
 * XR39 (carga2-01 da revisão 2): cada seção traz até
 * LIMITES_RH.linhasPorSecaoImpressao linhas; quando há mais, a seção diz
 * "Mostrando N de M" (os totais vêm da API). web2-05: o texto longo sem
 * espaço (e-mail, título, uma URL colada nas Observações) quebra onde
 * estiver — a regra vale para a folha inteira (.sheet, rh.css), não só para
 * as células —, e a folha não estoura a largura no celular.
 */
import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { classeDoCorpo } from '../../marca';
import { Carregando, PaginaDeErro } from '../../componentes/Estados';
import { CHAVE, dataBr, dataHoraBr, ucfirst } from './comum';
import { useFoto } from './Foto';

const RespostaImpressao = RH.FichaResposta.extend({ instituicao: z.string(), geradoEm: z.string() });

const SELO = { valido: 'Válido', proximo: 'Próximo', vencido: 'Vencido' } as const;

/** "Mostrando N de M" quando a seção foi cortada no teto da impressão (XR39). */
function Parcial({ mostrados, total }: { mostrados: number; total: number }) {
  if (mostrados >= total) return null;
  return (
    <p className="nota-parcial">
      Mostrando {mostrados} de {total} registros; a ficha na tela traz todos.
    </p>
  );
}

export function ImpressaoFicha() {
  const { id: idDaRota } = useParams();
  const id = Number(idDaRota);
  const valido = Number.isInteger(id) && id > 0;
  const consulta = useQuery({
    queryKey: [...CHAVE.ficha(id), 'impressao'],
    queryFn: () => api.get(`/rh/funcionarios/${id}/impressao`, RespostaImpressao),
    enabled: valido,
    // A impressão é um retrato do momento: não volta a buscar sozinha.
    refetchOnWindowFocus: false,
  });
  // O print.php é uma página solta: sem a barra do portal nem o padding-top
  // que o <body class="portal-body"> reserva para ela.
  useEffect(() => {
    classeDoCorpo('rh-print-corpo');
  }, []);
  const nome = consulta.data?.funcionario.nome;
  useEffect(() => {
    document.title = nome ? `Ficha Funcional — ${nome}` : 'Ficha Funcional';
  }, [nome]);
  const foto = useFoto(id, Boolean(consulta.data?.funcionario.temFoto));

  if (!valido) return <PaginaDeErro status={404} mensagem="Funcionário não encontrado." />;
  if (consulta.isError) {
    const e = consulta.error;
    if (e instanceof ErroDaApi && e.status === 401)
      return (
        <PaginaDeErro status={401} mensagem="Sua sessão terminou. Entre de novo para imprimir a ficha." />
      );
    return (
      <PaginaDeErro
        status={e instanceof ErroDaApi ? e.status : 500}
        mensagem={e instanceof ErroDaApi ? e.message : 'Não foi possível carregar a ficha.'}
      />
    );
  }
  if (!consulta.data) return <Carregando />;
  const d = consulta.data;
  const f = d.funcionario;
  const e = f.endereco;
  // trim(..., ', -/') do print.php sobre a linha montada.
  const endereco =
    `${e.rua ?? ''}, ${e.numero ?? ''} ${e.complemento ? `— ${e.complemento}` : ''} — ${e.bairro ?? ''}, ${e.cidade ?? ''}/${e.uf ?? ''} — CEP ${e.cep ?? ''}`.replace(
      /^[\s,\-/]+|[\s,\-/]+$/g,
      '',
    );
  const clinico = d.atestados.some((a) => a.cid !== undefined);
  const emitida = d.geradoEm;

  return (
    <div className="rh-impressao">
      <div className="toolbar">
        <Link className="btn-secondary" to={`/rh/funcionarios/${f.id}`}>
          &larr; Voltar
        </Link>
        <button type="button" onClick={() => window.print()}>
          Imprimir / Salvar como PDF
        </button>
      </div>
      <main className="sheet">
        <div className="sheet-header">
          <div>
            <h1>{d.instituicao}</h1>
            <small>Ficha Funcional — emitida em {dataHoraBr(emitida)}</small>
          </div>
          <div className="photo-wrap">{foto && <img src={foto} alt="" />}</div>
        </div>

        <section className="section">
          <h2>Dados Pessoais</h2>
          <table className="info">
            <tbody>
              <tr>
                <td className="label">Nome completo</td>
                <td>{f.nome}</td>
                <td className="label">CPF</td>
                <td>{f.cpf}</td>
              </tr>
              <tr>
                <td className="label">Nascimento</td>
                <td>{dataBr(f.nascimento)}</td>
                <td className="label">Sexo</td>
                <td>{f.sexo ?? ''}</td>
              </tr>
              <tr>
                <td className="label">E-mail</td>
                <td>{f.email || '-'}</td>
                <td className="label">Telefone</td>
                <td>{f.telefone || '-'}</td>
              </tr>
              <tr>
                <td className="label">Endereço</td>
                <td colSpan={3}>{endereco}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="section">
          <h2>Dados Contratuais</h2>
          <table className="info">
            <tbody>
              <tr>
                <td className="label">Cargo</td>
                <td>{f.cargo?.nome || '-'}</td>
                <td className="label">Departamento</td>
                <td>{f.departamento?.nome || '-'}</td>
              </tr>
              <tr>
                <td className="label">Admissão</td>
                <td>{dataBr(f.admissao)}</td>
                <td className="label">Contrato</td>
                <td>{f.contrato}</td>
              </tr>
              <tr>
                <td className="label">Status</td>
                <td>
                  <span className={`badge-st st-${f.status}`}>{f.status.toUpperCase()}</span>
                </td>
                <td className="label">Desligamento</td>
                <td>{dataBr(f.desligamento)}</td>
              </tr>
              {/* print.php: if ($employee['regional_council']) — '' e '0' são falsos no PHP; 'N/A' aparece. */}
              {f.conselho.sigla !== '' && f.conselho.sigla !== '0' && (
                <tr>
                  <td className="label">Conselho Regional</td>
                  <td>{`${f.conselho.sigla} ${f.conselho.numero ?? ''}`}</td>
                  <td className="label">Validade</td>
                  <td>{dataBr(f.conselho.validade)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        {d.vencimentos.length > 0 && (
          <section className="section">
            <h2>Vencimentos e Obrigações</h2>
            <table className="data">
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Título</th>
                  <th>Emissão</th>
                  <th>Vencimento</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {d.vencimentos.map((v) => (
                  <tr key={v.id}>
                    <td>{v.tipo.replaceAll('_', ' ')}</td>
                    <td>{v.titulo}</td>
                    <td>{dataBr(v.emissao)}</td>
                    <td>{dataBr(v.vence)}</td>
                    <td>
                      <span className={`badge-st st-${v.situacao}`}>{SELO[v.situacao]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Parcial mostrados={d.vencimentos.length} total={d.totais.vencimentos} />
          </section>
        )}

        {d.atestados.length > 0 && (
          <section className="section">
            <h2>Atestados Médicos</h2>
            <table className="data">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Dias</th>
                  {clinico && (
                    <>
                      <th>CID</th>
                      <th>Médico</th>
                      <th>CRM</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {d.atestados.map((a) => (
                  <tr key={a.id}>
                    <td>{dataBr(a.emissao)}</td>
                    <td>{a.dias}</td>
                    {clinico && (
                      <>
                        <td>{a.cid || '-'}</td>
                        <td>{a.medico || '-'}</td>
                        <td>{a.crm || '-'}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <Parcial mostrados={d.atestados.length} total={d.totais.atestados} />
          </section>
        )}

        {d.documentos.length > 0 && (
          <section className="section">
            <h2>Documentos da Ficha</h2>
            <table className="data">
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Título</th>
                  <th>Enviado em</th>
                </tr>
              </thead>
              <tbody>
                {d.documentos.map((x) => (
                  <tr key={x.id}>
                    <td>{x.tipo}</td>
                    <td>{x.titulo}</td>
                    <td>{dataHoraBr(x.enviadoEm)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Parcial
              mostrados={d.documentos.length}
              total={d.totais.documentos + d.totais.treinamentos + d.totais.epis}
            />
          </section>
        )}

        {d.historico.length > 0 && (
          <section className="section">
            <h2>Histórico Funcional</h2>
            <table className="data">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Evento</th>
                  <th>Descrição</th>
                  <th>Responsável</th>
                </tr>
              </thead>
              <tbody>
                {d.historico.map((r) => (
                  <tr key={r.id}>
                    <td>{dataBr(r.data)}</td>
                    <td>{ucfirst(r.tipo)}</td>
                    <td>{r.descricao}</td>
                    <td>{r.autor || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Parcial mostrados={d.historico.length} total={d.totais.historico} />
          </section>
        )}

        {f.observacoes && (
          <section className="section">
            <h2>Observações</h2>
            <p className="rh-texto-livre">{f.observacoes}</p>
          </section>
        )}

        <div className="footer-note">
          Documento gerado automaticamente pelo sistema RH em {dataBr(emitida.slice(0, 10))}{' '}
          {emitida.slice(11, 19)}.
        </div>
      </main>
    </div>
  );
}
