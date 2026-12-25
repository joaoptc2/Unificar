/**
 * Cadastro e edição do funcionário — views/employees/form.php (RHA39–RHA56):
 * as cinco seções do PHP (Dados Pessoais, Endereço, Dados Contratuais,
 * Conselho Regional, ASO), as máscaras de CPF, telefone e CEP do
 * assets/rh/app.js, a prévia da foto, as datas que aparecem conforme a
 * situação, o número e a validade do conselho escondidos com "N/A" e, na
 * edição, o painel "Acesso ao sistema" embaixo.
 *
 * Divergências (docs/porte-rh.md §5):
 *  - DR1: o CEP é consultado pelo servidor do app (só o CEP sai), não pelo
 *    navegador direto no ViaCEP.
 *  - XR23: o endereço do CEP preenche só o campo vazio ou o que o próprio CEP
 *    preencheu e não foi mexido (o PHP sobrescrevia o que a pessoa digitou).
 *  - XR24: o conselho gravado fora da lista aparece escolhido e marcado como
 *    inválido (o PHP mostrava "N/A" e o apagava ao salvar sem avisar).
 *  - XR1: o departamento/cargo inativo já gravado aparece com "(inativo)" e
 *    continua aceito; um inativo novo não aparece para escolher.
 *  - A recusa do servidor (422, todas as mensagens na ordem do PHP) aparece
 *    no topo do formulário e o que foi digitado fica (o PHP voltava à tela
 *    vazia no cadastro). A falha da foto é erro e nada é gravado (XR5).
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { useAindaNaTela } from '../../naTela';
import { PainelDeAcesso } from './Acesso';
import {
  avisarRh,
  CHAVE,
  ErrosDoFormulario,
  LIMITES_DE_DATA,
  rotuloDaOpcao,
  SemPermissao,
  textoDoErro,
  useRh,
} from './comum';
import { useFoto } from './Foto';

// ---------------------------------------------------------------------------
// Máscaras (assets/rh/app.js)

export function mascaraCpf(valor: string): string {
  let v = valor.replace(/\D/g, '').slice(0, 11);
  if (v.length > 9) v = v.replace(/(\d{3})(\d{3})(\d{3})(\d{1,2})/, '$1.$2.$3-$4');
  else if (v.length > 6) v = v.replace(/(\d{3})(\d{3})(\d{1,3})/, '$1.$2.$3');
  else if (v.length > 3) v = v.replace(/(\d{3})(\d{1,3})/, '$1.$2');
  return v;
}

export function mascaraTelefone(valor: string): string {
  let v = valor.replace(/\D/g, '').slice(0, 11);
  if (v.length > 10) v = v.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  else if (v.length > 6) v = v.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3');
  else if (v.length > 2) v = v.replace(/(\d{2})(\d{0,5})/, '($1) $2');
  return v;
}

export function mascaraCep(valor: string): string {
  let v = valor.replace(/\D/g, '').slice(0, 8);
  if (v.length > 5) v = v.replace(/(\d{5})(\d{1,3})/, '$1-$2');
  return v;
}

// ---------------------------------------------------------------------------

const CAMPOS = [
  'full_name',
  'cpf',
  'birth_date',
  'gender',
  'phone',
  'email',
  'address_zip',
  'address_street',
  'address_number',
  'address_complement',
  'address_neighborhood',
  'address_city',
  'address_state',
  'department_id',
  'job_position_id',
  'admission_date',
  'contract_type',
  'status',
  'termination_date',
  'leave_date',
  'return_date',
  'regional_council',
  'council_number',
  'council_expiry',
  'aso_admissional_date',
  'aso_next_date',
  'notes',
] as const;
type Campo = (typeof CAMPOS)[number];
type Valores = Record<Campo, string>;

const VAZIO: Valores = Object.fromEntries(CAMPOS.map((c) => [c, ''])) as Valores;
const NOVO: Valores = { ...VAZIO, contract_type: 'CLT', status: 'ativo', regional_council: 'N/A' };

function valoresDaFicha(f: RH.FichaResposta['funcionario']): Valores {
  const e = f.endereco;
  return {
    full_name: f.nome,
    cpf: f.cpf,
    birth_date: f.nascimento ?? '',
    gender: f.sexo ?? '',
    phone: f.telefone ?? '',
    email: f.email ?? '',
    address_zip: e.cep ?? '',
    address_street: e.rua ?? '',
    address_number: e.numero ?? '',
    address_complement: e.complemento ?? '',
    address_neighborhood: e.bairro ?? '',
    address_city: e.cidade ?? '',
    address_state: e.uf ?? '',
    department_id: f.departamento ? String(f.departamento.id) : '',
    job_position_id: f.cargo ? String(f.cargo.id) : '',
    admission_date: f.admissao ?? '',
    contract_type: f.contrato,
    status: f.status,
    termination_date: f.desligamento ?? '',
    leave_date: f.afastamento ?? '',
    return_date: f.retorno ?? '',
    regional_council: f.conselho.sigla || 'N/A',
    council_number: f.conselho.numero ?? '',
    council_expiry: f.conselho.validade ?? '',
    aso_admissional_date: f.aso.ultimo ?? '',
    aso_next_date: f.aso.proximo ?? '',
    notes: f.observacoes ?? '',
  };
}

const RespostaGravacao = z.object({
  id: z.number().int(),
  mensagem: z.string(),
  avisos: z.array(z.string()).default([]),
});

const EnderecoDoCep = z.object({
  cep: z.string(),
  rua: z.string(),
  bairro: z.string(),
  cidade: z.string(),
  uf: z.string(),
});

type SituacaoCep = { texto: string; classe: 'text-muted' | 'text-danger' | 'text-success' };
const CEP_INICIAL: SituacaoCep = {
  texto: 'Informe o CEP e perca o foco (ou clique na lupa) para preencher automaticamente.',
  classe: 'text-muted',
};

export function FormularioFuncionario() {
  const { id: idDaRota } = useParams();
  const edicao = idDaRota !== undefined;
  const id = edicao ? Number(idDaRota) : 0;
  const idValido = !edicao || (Number.isInteger(id) && id > 0);
  const { pode } = useRh();
  const permitido = pode('employees.view') && (edicao ? pode('employees.edit') : pode('employees.create'));
  useTituloDaTela(edicao ? 'Editar Funcionário' : 'Novo Funcionário');

  const opcoes = useQuery({
    queryKey: CHAVE.opcoes(id),
    queryFn: () => api.get(`/rh/funcionarios/opcoes?id=${id}`, RH.OpcoesFormularioFuncionario),
    enabled: permitido && idValido,
  });
  const ficha = useQuery({
    queryKey: CHAVE.ficha(id),
    queryFn: () => api.get(`/rh/funcionarios/${id}`, RH.FichaResposta),
    enabled: permitido && edicao && idValido,
  });

  if (!permitido) return <SemPermissao />;
  if (!idValido)
    return <FalhaAoCarregar erro={new ErroDaApi(404, 'nao_encontrado', 'Funcionário não encontrado.')} />;
  if (opcoes.isError) return <FalhaAoCarregar erro={opcoes.error} />;
  if (edicao && ficha.isError) return <FalhaAoCarregar erro={ficha.error} />;
  if (!opcoes.data || (edicao && !ficha.data)) return <Carregando />;
  return (
    <Formulario
      key={edicao ? `editar-${id}` : 'novo'}
      id={id}
      opcoes={opcoes.data}
      ficha={edicao ? ficha.data! : null}
    />
  );
}

function Formulario({
  id,
  opcoes,
  ficha,
}: {
  id: number;
  opcoes: RH.OpcoesFormularioFuncionario;
  ficha: RH.FichaResposta | null;
}) {
  const edicao = ficha !== null;
  const navegar = useNavigate();
  const aindaAqui = useAindaNaTela();
  const cliente = useQueryClient();
  const [v, setV] = useState<Valores>(() => (ficha ? valoresDaFicha(ficha.funcionario) : NOVO));
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [foto, setFoto] = useState<File | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const [cep, setCep] = useState<SituacaoCep>(CEP_INICIAL);
  const preenchidosPeloCep = useRef(new Map<Campo, string>());
  const consultaDoCep = useRef<AbortController | null>(null);
  const fotoAtual = useFoto(id, Boolean(ficha?.funcionario.temFoto));

  useEffect(() => () => consultaDoCep.current?.abort(), []);

  const conselhos = useMemo(() => opcoes.conselhos as readonly string[], [opcoes.conselhos]);
  const conselhoInvalido = !conselhos.includes(v.regional_council);

  function mudar(campo: Campo, valor: string) {
    setV((atual) => ({ ...atual, [campo]: valor }));
  }
  const ligar = (campo: Campo, mascara?: (s: string) => string) => ({
    name: campo,
    value: v[campo],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      mudar(campo, mascara ? mascara(e.target.value) : e.target.value),
  });

  function escolherFoto(e: ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0] ?? null;
    setFoto(arquivo);
    setPrevia(null);
    if (!arquivo || !arquivo.type.startsWith('image/')) return;
    const leitor = new FileReader();
    leitor.onload = () => {
      if (typeof leitor.result === 'string') setPrevia(leitor.result);
    };
    leitor.readAsDataURL(arquivo);
  }

  async function buscarCep() {
    const digitos = v.address_zip.replace(/\D/g, '');
    if (digitos.length !== 8) {
      setCep({ texto: 'CEP inválido (precisa ter 8 dígitos).', classe: 'text-danger' });
      return;
    }
    consultaDoCep.current?.abort();
    const controle = new AbortController();
    consultaDoCep.current = controle;
    setCep({ texto: 'Buscando...', classe: 'text-muted' });
    try {
      const r = await api.get(`/rh/cep?cep=${digitos}`, EnderecoDoCep);
      if (controle.signal.aborted) return;
      setV((atual) => {
        const novo = { ...atual };
        const preencher = (campo: Campo, valor: string) => {
          if (!valor) return;
          const anterior = preenchidosPeloCep.current.get(campo);
          // XR23: só o vazio ou o que o próprio CEP pôs e ninguém mexeu.
          if (atual[campo] === '' || (anterior !== undefined && anterior === atual[campo])) {
            novo[campo] = valor;
            preenchidosPeloCep.current.set(campo, valor);
          }
        };
        preencher('address_street', r.rua);
        preencher('address_neighborhood', r.bairro);
        preencher('address_city', r.cidade);
        if (r.uf && (RH.UFS as readonly string[]).includes(r.uf)) novo.address_state = r.uf;
        return novo;
      });
      setCep({ texto: 'Endereço preenchido — ajuste o número e complemento.', classe: 'text-success' });
    } catch (falha) {
      if (controle.signal.aborted) return;
      setCep({
        texto:
          falha instanceof ErroDaApi && falha.status !== 0
            ? falha.message
            : 'Falha ao consultar CEP (verifique sua conexão).',
        classe: 'text-danger',
      });
    }
  }

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    const naTela = aindaAqui();
    const dados = new FormData();
    for (const c of CAMPOS) dados.append(c, v[c]);
    if (foto) dados.append('photo', foto, foto.name);
    try {
      const r = edicao
        ? await api.formulario('PUT', `/rh/funcionarios/${id}`, RespostaGravacao, dados)
        : await api.formulario('POST', '/rh/funcionarios', RespostaGravacao, dados);
      await cliente.invalidateQueries({ queryKey: CHAVE.raiz });
      // web1-01: quem saiu da tela enquanto gravava fica onde está e vê o aviso lá.
      const destino = naTela() ? `/rh/funcionarios/${r.id}` : undefined;
      // A mensagem do cadastro já traz o resultado do acesso; os avisos (acesso não criado) vão à parte.
      avisarRh('sucesso', r.mensagem, destino);
      if (!edicao) for (const a of r.avisos) avisarRh('erro', a, destino);
      if (destino) void navegar(destino);
    } catch (falha) {
      if (naTela()) setErro(textoDoErro(falha));
      else avisarRh('erro', textoDoErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  const titulo = edicao ? 'Editar Funcionário' : 'Novo Funcionário';
  const imagem = previa ?? fotoAtual;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-person-plus me-2" aria-hidden="true" />
          {titulo}
        </h1>
        <Link to="/rh/funcionarios" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </div>

      <form onSubmit={(e) => void enviar(e)} encType="multipart/form-data" aria-label={titulo}>
        <ErrosDoFormulario erro={erro} />
        <div className="row g-3">
          <div className="col-12">
            <fieldset className="card border-0 shadow-sm">
              <legend className="card-header bg-white fw-semibold fs-6 mb-0">
                <i className="bi bi-person me-1" aria-hidden="true" /> Dados Pessoais
              </legend>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label required" htmlFor="rh-full_name">
                      Nome Completo
                    </label>
                    <input
                      id="rh-full_name"
                      type="text"
                      className="form-control"
                      required
                      {...ligar('full_name')}
                    />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label required" htmlFor="rh-cpf">
                      CPF
                    </label>
                    <input
                      id="rh-cpf"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      className="form-control"
                      required
                      {...ligar('cpf', mascaraCpf)}
                    />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label required" htmlFor="rh-birth_date">
                      Data de Nascimento
                    </label>
                    <input
                      id="rh-birth_date"
                      type="date"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      className="form-control"
                      required
                      {...ligar('birth_date')}
                    />
                  </div>
                  <div className="col-md-2">
                    <label className="form-label required" htmlFor="rh-gender">
                      Sexo
                    </label>
                    <select id="rh-gender" className="form-select" required {...ligar('gender')}>
                      <option value="">Selecione</option>
                      {RH.GENEROS.map((g) => (
                        <option key={g} value={g}>
                          {RH.ROTULOS_GENERO[g]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="rh-phone">
                      Telefone
                    </label>
                    <input
                      id="rh-phone"
                      type="text"
                      inputMode="tel"
                      className="form-control"
                      {...ligar('phone', mascaraTelefone)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="rh-email">
                      E-mail
                    </label>
                    <input id="rh-email" type="email" className="form-control" {...ligar('email')} />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="rh-photo">
                      Foto
                    </label>
                    <input
                      id="rh-photo"
                      type="file"
                      name="photo"
                      className="form-control"
                      accept="image/jpeg,image/png"
                      onChange={escolherFoto}
                    />
                    {imagem && <img src={imagem} className="mt-2 rh-previa-foto" alt="Prévia da foto" />}
                  </div>
                </div>
              </div>
            </fieldset>
          </div>

          <div className="col-12">
            <fieldset className="card border-0 shadow-sm">
              <legend className="card-header bg-white fw-semibold fs-6 mb-0">
                <i className="bi bi-geo-alt me-1" aria-hidden="true" /> Endereço
              </legend>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="rh-address_zip">
                      CEP
                    </label>
                    <div className="input-group">
                      <input
                        id="rh-address_zip"
                        type="text"
                        inputMode="numeric"
                        className="form-control"
                        placeholder="00000-000"
                        aria-describedby="rh-cep-situacao"
                        {...ligar('address_zip', mascaraCep)}
                        onBlur={() => {
                          if (v.address_zip.trim() !== '') void buscarCep();
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-outline-secondary"
                        title="Buscar endereço pelo CEP"
                        aria-label="Buscar endereço pelo CEP"
                        onClick={() => void buscarCep()}
                      >
                        <i className="bi bi-search" aria-hidden="true" />
                      </button>
                    </div>
                    <small className={cep.classe} id="rh-cep-situacao" aria-live="polite">
                      {cep.texto}
                    </small>
                  </div>
                  <div className="col-md-5">
                    <label className="form-label" htmlFor="rh-address_street">
                      Rua
                    </label>
                    <input
                      id="rh-address_street"
                      type="text"
                      className="form-control"
                      {...ligar('address_street')}
                    />
                  </div>
                  <div className="col-md-1">
                    <label className="form-label" htmlFor="rh-address_number">
                      Número
                    </label>
                    <input
                      id="rh-address_number"
                      type="text"
                      className="form-control"
                      {...ligar('address_number')}
                    />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="rh-address_complement">
                      Complemento
                    </label>
                    <input
                      id="rh-address_complement"
                      type="text"
                      className="form-control"
                      {...ligar('address_complement')}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="rh-address_neighborhood">
                      Bairro
                    </label>
                    <input
                      id="rh-address_neighborhood"
                      type="text"
                      className="form-control"
                      {...ligar('address_neighborhood')}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="rh-address_city">
                      Cidade
                    </label>
                    <input
                      id="rh-address_city"
                      type="text"
                      className="form-control"
                      {...ligar('address_city')}
                    />
                  </div>
                  <div className="col-md-2">
                    <label className="form-label" htmlFor="rh-address_state">
                      Estado
                    </label>
                    <select id="rh-address_state" className="form-select" {...ligar('address_state')}>
                      <option value="">UF</option>
                      {RH.UFS.map((uf) => (
                        <option key={uf} value={uf}>
                          {uf}
                        </option>
                      ))}
                      {v.address_state !== '' && !(RH.UFS as readonly string[]).includes(v.address_state) && (
                        <option value={v.address_state}>{v.address_state}</option>
                      )}
                    </select>
                  </div>
                </div>
              </div>
            </fieldset>
          </div>

          <div className="col-12">
            <fieldset className="card border-0 shadow-sm">
              <legend className="card-header bg-white fw-semibold fs-6 mb-0">
                <i className="bi bi-file-earmark-text me-1" aria-hidden="true" /> Dados Contratuais
              </legend>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="rh-department_id">
                      Departamento
                    </label>
                    <select id="rh-department_id" className="form-select" {...ligar('department_id')}>
                      <option value="">Selecione</option>
                      {opcoes.departamentos.map((d) => (
                        <option key={d.id} value={String(d.id)}>
                          {rotuloDaOpcao(d)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="rh-job_position_id">
                      Cargo
                    </label>
                    <select id="rh-job_position_id" className="form-select" {...ligar('job_position_id')}>
                      <option value="">Selecione</option>
                      {opcoes.cargos.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {rotuloDaOpcao(c)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-3">
                    <label className="form-label required" htmlFor="rh-admission_date">
                      Data de Admissão
                    </label>
                    <input
                      id="rh-admission_date"
                      type="date"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      className="form-control"
                      required
                      {...ligar('admission_date')}
                    />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="rh-contract_type">
                      Tipo de Contrato
                    </label>
                    <select id="rh-contract_type" className="form-select" {...ligar('contract_type')}>
                      {RH.CONTRATOS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-2">
                    <label className="form-label" htmlFor="rh-status">
                      Status
                    </label>
                    <select id="rh-status" className="form-select" {...ligar('status')}>
                      <option value="ativo">Ativo</option>
                      <option value="afastado">Afastado</option>
                      <option value="desligado">Desligado</option>
                    </select>
                  </div>
                  {/* Os campos escondidos continuam no envio, como no PHP (display:none). */}
                  <div className="col-md-3" hidden={v.status !== 'desligado'}>
                    <label className="form-label" htmlFor="rh-termination_date">
                      Data de Desligamento
                    </label>
                    <input
                      id="rh-termination_date"
                      type="date"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      className="form-control"
                      {...ligar('termination_date')}
                    />
                  </div>
                  <div className="col-md-3" hidden={v.status !== 'afastado'}>
                    <label className="form-label" htmlFor="rh-leave_date">
                      Data de Afastamento
                    </label>
                    <input
                      id="rh-leave_date"
                      type="date"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      className="form-control"
                      {...ligar('leave_date')}
                    />
                  </div>
                  <div className="col-md-3" hidden={v.status !== 'afastado'}>
                    <label className="form-label" htmlFor="rh-return_date">
                      Data de Retorno
                    </label>
                    <input
                      id="rh-return_date"
                      type="date"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      className="form-control"
                      {...ligar('return_date')}
                    />
                  </div>
                </div>
              </div>
            </fieldset>
          </div>

          <div className="col-12">
            <fieldset className="card border-0 shadow-sm">
              <legend className="card-header bg-white fw-semibold fs-6 mb-0">
                <i className="bi bi-award me-1" aria-hidden="true" /> Conselho Regional
              </legend>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="rh-regional_council">
                      Conselho
                    </label>
                    <select
                      id="rh-regional_council"
                      className={`form-select${conselhoInvalido ? ' is-invalid' : ''}`}
                      aria-describedby={conselhoInvalido ? 'rh-conselho-invalido' : undefined}
                      {...ligar('regional_council')}
                    >
                      {conselhos.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      {conselhoInvalido && <option value={v.regional_council}>{v.regional_council}</option>}
                    </select>
                    {conselhoInvalido && (
                      <div className="invalid-feedback" id="rh-conselho-invalido">
                        Conselho gravado fora da lista: escolha um dos valores acima.
                      </div>
                    )}
                  </div>
                  <div className="col-md-4" hidden={v.regional_council === 'N/A'}>
                    <label className="form-label" htmlFor="rh-council_number">
                      Número do Conselho
                    </label>
                    <input
                      id="rh-council_number"
                      type="text"
                      className="form-control"
                      {...ligar('council_number')}
                    />
                  </div>
                  <div className="col-md-4" hidden={v.regional_council === 'N/A'}>
                    <label className="form-label" htmlFor="rh-council_expiry">
                      Validade da Carteira
                    </label>
                    <input
                      id="rh-council_expiry"
                      type="date"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      className="form-control"
                      aria-describedby="rh-council_expiry-ajuda"
                      {...ligar('council_expiry')}
                    />
                    <small className="text-muted" id="rh-council_expiry-ajuda">
                      Gera um vencimento automático ao cadastrar.
                    </small>
                  </div>
                </div>
              </div>
            </fieldset>
          </div>

          <div className="col-12">
            <fieldset className="card border-0 shadow-sm">
              <legend className="card-header bg-white fw-semibold fs-6 mb-0">
                <i className="bi bi-file-medical me-1" aria-hidden="true" /> Exame Admissional / Periódico
                (ASO)
              </legend>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label required" htmlFor="rh-aso_admissional_date">
                      Último exame realizado
                    </label>
                    <input
                      id="rh-aso_admissional_date"
                      type="date"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      className="form-control"
                      required
                      {...ligar('aso_admissional_date')}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label required" htmlFor="rh-aso_next_date">
                      Próximo exame
                    </label>
                    <input
                      id="rh-aso_next_date"
                      type="date"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      className="form-control"
                      required
                      aria-describedby="rh-aso_next_date-ajuda"
                      {...ligar('aso_next_date')}
                    />
                    <small className="text-muted" id="rh-aso_next_date-ajuda">
                      Gera um vencimento automático ao cadastrar.
                    </small>
                  </div>
                </div>
              </div>
            </fieldset>
          </div>

          {!edicao && (
            <div className="col-12">
              <div className="alert alert-info mb-0 py-2 small">
                <i className="bi bi-person-lock me-1" aria-hidden="true" />
                Ao cadastrar, o acesso ao portal é criado automaticamente: login = <strong>CPF</strong> e
                senha inicial = <strong>data de nascimento (ddmmaaaa)</strong> (sem data de nascimento válida,
                o CPF só com números), com troca obrigatória no primeiro acesso.
              </div>
            </div>
          )}

          <div className="col-12">
            <div className="card border-0 shadow-sm">
              <div className="card-body">
                <label className="form-label" htmlFor="rh-notes">
                  Observações Gerais
                </label>
                <textarea id="rh-notes" className="form-control" rows={3} {...ligar('notes')} />
              </div>
            </div>
          </div>

          <div className="col-12 text-end">
            <Link to="/rh/funcionarios" className="btn btn-outline-secondary me-2">
              Cancelar
            </Link>
            <button type="submit" className="btn btn-primary" disabled={enviando} aria-busy={enviando}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" /> {edicao ? 'Atualizar' : 'Cadastrar'}
            </button>
          </div>
        </div>
      </form>

      {ficha && (
        <div className="mt-3">
          <PainelDeAcesso
            funcionarioId={id}
            cpf={ficha.funcionario.cpf}
            status={ficha.funcionario.status}
            anonimizado={ficha.funcionario.anonimizado}
            acesso={ficha.acesso}
          />
        </div>
      )}
    </>
  );
}
