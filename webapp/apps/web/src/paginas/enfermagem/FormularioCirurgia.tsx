/**
 * Cadastro e edição da cirurgia — E/pages/editar.php (EF56-EF62): os mesmos
 * campos, limites e textos; o médico com as sugestões (EF21); o procedimento
 * entre os ativos, e escolher um com prótese padrão MARCA a chave (nunca
 * desmarca; quem manda no envio é a chave, EF62).
 *
 * Diferença deliberada (XE19): com erro de validação, a mensagem do PHP
 * aparece no topo e o que foi digitado continua no formulário (o PHP
 * redireciona e perde tudo).
 *
 * web2-01: o digitado e não gravado conta como "algo por salvar" para a
 * sessão, como na ficha: outra pessoa que entra neste navegador não toma a
 * tela (a faixa explica e o formulário fica como está), e Sair, "Ir para a
 * tela de entrada" e "Atualizar agora" perguntam antes.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Enfermagem } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { AVISO_ALTERACOES_DA_TELA, registrarAlteracoes } from '../../sessao';
import { useTituloDaTela } from '../../titulo';
import { avisarERolar, CHAVE, Exige, hojeSP, useTravaDeEnvio } from './comum';

export function FormularioCirurgia() {
  return (
    <Exige chave="ccih.manage">
      <CarregarFormulario />
    </Exige>
  );
}

function CarregarFormulario() {
  const { id } = useParams();
  const edicao = id !== undefined;
  useTituloDaTela(edicao ? 'Editar cirurgia' : 'Nova cirurgia');
  // web1-03: nenhuma releitura sozinha com o formulário aberto (voltar para a
  // aba, a rede que cai e volta): a releitura trocava o formulário por
  // "Carregando" e o remontava com o que estava gravado, ou pela página de
  // erro se falhasse — e o digitado sumia. Como os formulários dos Documentos.
  const opcoes = useQuery({
    queryKey: [...CHAVE, 'opcoes'],
    queryFn: () => api.get('/enfermagem/opcoes', Enfermagem.OpcoesResposta),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const ficha = useQuery({
    queryKey: [...CHAVE, 'ficha', id ?? ''],
    queryFn: () => api.get(`/enfermagem/cirurgias/${encodeURIComponent(id ?? '')}`, Enfermagem.FichaResposta),
    enabled: edicao,
    // A edição começa do que está gravado agora (outra aba pode ter mudado):
    // a leitura de quando a tela abre, e só ela.
    refetchOnMount: 'always',
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (opcoes.data === undefined) {
    return opcoes.isError ? <FalhaAoCarregar erro={opcoes.error} /> : <Carregando />;
  }
  if (edicao && !ficha.isFetchedAfterMount) return <Carregando />;
  if (edicao && ficha.data === undefined) return <FalhaAoCarregar erro={ficha.error} />;
  return <Formulario opcoes={opcoes.data} cirurgia={edicao ? (ficha.data?.cirurgia ?? null) : null} />;
}

function Formulario({
  opcoes,
  cirurgia,
}: {
  opcoes: Enfermagem.OpcoesResposta;
  cirurgia: Enfermagem.CirurgiaNaFicha | null;
}) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const anoMax = Enfermagem.anoMaximo(hojeSP());
  const nomes = opcoes.procedimentos.map((p) => p.nome);
  const [dataCirurgia, setDataCirurgia] = useState(cirurgia?.dataCirurgia ?? '');
  const [paciente, setPaciente] = useState(cirurgia?.paciente ?? '');
  const [medico, setMedico] = useState(cirurgia?.medico ?? '');
  const [celular, setCelular] = useState(cirurgia?.celular ?? '');
  const [email, setEmail] = useState(cirurgia?.email ?? '');
  // Procedimento gravado que não está entre os ativos: "— escolha —", como o PHP.
  const [procedimento, setProcedimento] = useState(
    cirurgia && nomes.includes(cirurgia.procedimento) ? cirurgia.procedimento : '',
  );
  const [protese, setProtese] = useState(cirurgia?.protese === 1);
  const trava = useTravaDeEnvio();
  const mexeu = useRef(false);
  useEffect(() => registrarAlteracoes(() => mexeu.current, AVISO_ALTERACOES_DA_TELA), []);

  const gravar = useMutation({
    mutationFn: () => {
      const corpo: Enfermagem.CirurgiaEntradaFormulario = {
        dataCirurgia,
        paciente,
        medico,
        celular,
        email,
        procedimento,
        protese,
      };
      return cirurgia
        ? api.put(`/enfermagem/cirurgias/${cirurgia.id}`, Enfermagem.CirurgiaGravadaResposta, corpo)
        : api.post('/enfermagem/cirurgias', Enfermagem.CirurgiaGravadaResposta, corpo);
    },
    onSuccess: async (r) => {
      mexeu.current = false; // gravado: ir para a ficha não pergunta nada
      await cliente.invalidateQueries({ queryKey: CHAVE });
      const destino = `/enfermagem/cirurgias/${r.id}`;
      avisar(r.tipo, r.mensagem, destino);
      await navegar(destino);
    },
    onError: (e) =>
      avisarERolar('erro', e instanceof ErroDaApi ? e.message : 'Não foi possível gravar. Tente novamente.'),
    onSettled: trava.liberar,
  });

  function escolherProcedimento(nome: string) {
    setProcedimento(nome);
    if (opcoes.procedimentos.find((p) => p.nome === nome)?.protesePadrao) setProtese(true);
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (trava.tomar()) gravar.mutate();
  }

  const cancelar = cirurgia ? `/enfermagem/cirurgias/${cirurgia.id}` : '/enfermagem/pacientes';

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-heart-pulse me-2" aria-hidden="true" />
          {cirurgia ? 'Editar cirurgia' : 'Nova cirurgia'}
        </h1>
        <Link className="btn btn-outline-secondary btn-sm" to="/enfermagem/pacientes">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" />
          Voltar
        </Link>
      </div>

      <div className="card">
        <div className="card-body">
          <form
            className="row g-3"
            onSubmit={enviar}
            onChangeCapture={() => {
              mexeu.current = true;
            }}
          >
            <div className="col-6 col-md-3">
              <label className="form-label small fw-semibold" htmlFor="f_data">
                Data da cirurgia *
              </label>
              <input
                type="date"
                className="form-control"
                id="f_data"
                required
                min={`${Enfermagem.ANO_MINIMO}-01-01`}
                max={`${anoMax}-12-31`}
                value={dataCirurgia}
                onChange={(e) => setDataCirurgia(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-5">
              <label className="form-label small fw-semibold" htmlFor="f_pac">
                Paciente *
              </label>
              <input
                className="form-control"
                id="f_pac"
                maxLength={Enfermagem.TAMANHOS.paciente}
                required
                autoComplete="off"
                value={paciente}
                onChange={(e) => setPaciente(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-4">
              <label className="form-label small fw-semibold" htmlFor="f_med">
                Médico *
              </label>
              <input
                className="form-control"
                id="f_med"
                list="lst_medicos"
                maxLength={Enfermagem.TAMANHOS.medico}
                required
                autoComplete="off"
                value={medico}
                onChange={(e) => setMedico(e.target.value)}
              />
              <datalist id="lst_medicos">
                {opcoes.medicos.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              {opcoes.medicosCortados && (
                // seg2-01 (XE23): as sugestões vêm cortadas; o nome é livre.
                <div className="form-text">
                  As sugestões mostram os primeiros{' '}
                  {Enfermagem.TETO_NOMES_POR_RESPOSTA.toLocaleString('pt-BR')} nomes; digite o nome completo
                  se ele não aparecer.
                </div>
              )}
            </div>

            <div className="col-6 col-md-3">
              <label className="form-label small fw-semibold" htmlFor="f_cel">
                Celular (com DDD)
              </label>
              <input
                className="form-control"
                id="f_cel"
                inputMode="numeric"
                maxLength={Enfermagem.TAMANHOS.celular}
                placeholder="31999990000"
                autoComplete="off"
                value={celular}
                onChange={(e) => setCelular(e.target.value)}
              />
            </div>
            <div className="col-6 col-md-4">
              <label className="form-label small fw-semibold" htmlFor="f_email">
                E-mail
              </label>
              <input
                type="email"
                className="form-control"
                id="f_email"
                maxLength={Enfermagem.TAMANHOS.email}
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-5">
              <label className="form-label small fw-semibold" htmlFor="f_proc">
                Procedimento *
              </label>
              <select
                className="form-select"
                id="f_proc"
                required
                value={procedimento}
                onChange={(e) => escolherProcedimento(e.target.value)}
              >
                <option value="">— escolha —</option>
                {opcoes.procedimentos.map((p) => (
                  <option key={p.nome} value={p.nome}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-12">
              <div className="form-check form-switch">
                <input
                  className="form-check-input"
                  type="checkbox"
                  role="switch"
                  id="f_protese"
                  checked={protese}
                  onChange={(e) => setProtese(e.target.checked)}
                />
                <label className="form-check-label" htmlFor="f_protese">
                  Colocou <strong>prótese/implante</strong>?{' '}
                  <span className="text-muted small">
                    — com prótese, a vigilância passa a ser de 90 dias (regra ANVISA), com ligações extras aos
                    60 e 90 dias.
                  </span>
                </label>
              </div>
            </div>

            <div className="col-12 d-flex gap-2">
              <button type="submit" className="btn btn-primary" disabled={gravar.isPending}>
                <i className="bi bi-check-lg me-1" aria-hidden="true" />
                {cirurgia ? 'Salvar' : 'Cadastrar'}
              </button>
              <Link className="btn btn-link" to={cancelar}>
                Cancelar
              </Link>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
