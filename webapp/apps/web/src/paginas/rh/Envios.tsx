/**
 * "Enviar Documento" (views/documents/form.php, RHA77, RHA78) e "Novo
 * Atestado" (views/employees/certificate_form.php, RHA73–RHA76): o cartão
 * "… para: <nome>", os campos do PHP e a volta à ficha com o aviso.
 *
 * O envio sobe pelo cliente da API com o progresso e pode ser cancelado ao
 * sair da tela; a falha do arquivo é erro e nada é gravado (XR5). A recusa
 * (422, todas as mensagens na ordem do PHP) fica no topo do formulário com o
 * que foi digitado — o PHP voltava ao formulário vazio.
 */
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import {
  avisarRh,
  CHAVE,
  ErrosDoFormulario,
  L,
  LIMITES_DE_DATA,
  SemPermissao,
  textoDoErro,
  useRh,
} from './comum';

const Resumo = z.object({ id: z.number().int(), nome: z.string(), tiposDocumento: z.array(z.string()) });

function useResumo(id: number, permitido: boolean) {
  return useQuery({
    queryKey: [...CHAVE.ficha(id), 'resumo'],
    queryFn: () => api.get(`/rh/funcionarios/${id}/resumo`, Resumo),
    enabled: permitido && Number.isInteger(id) && id > 0,
  });
}

/** O envio com progresso, cancelado ao sair da tela (web-01 dos Documentos). */
function useEnvio() {
  const controle = useRef<AbortController | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  useEffect(() => () => controle.current?.abort(), []);
  async function enviar(caminho: string, dados: FormData) {
    controle.current?.abort();
    const c = new AbortController();
    controle.current = c;
    setProgresso(0);
    try {
      return await api.formulario('POST', caminho, RH.MensagemResposta, dados, {
        sinal: c.signal,
        aoProgresso: (enviados, total) =>
          setProgresso(total > 0 ? Math.round((enviados / total) * 100) : null),
      });
    } finally {
      setProgresso(null);
    }
  }
  return { enviar, progresso };
}

function Moldura({
  titulo,
  icone,
  para,
  voltar,
  children,
}: {
  titulo: string;
  icone: string;
  para: string;
  voltar: string;
  children: ReactNode;
}) {
  return (
    <>
      <div className="page-header">
        <h1>
          <i className={`bi ${icone} me-2`} aria-hidden="true" />
          {titulo}
        </h1>
        <Link to={voltar} className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </div>
      <div className="row justify-content-center">
        <div className="col-md-8">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold text-break">{para}</div>
            <div className="card-body">{children}</div>
          </div>
        </div>
      </div>
    </>
  );
}

function BarraDeEnvio({ progresso }: { progresso: number | null }) {
  if (progresso === null) return null;
  return (
    <div
      className="progress mt-2"
      role="progressbar"
      aria-label="Envio do arquivo"
      aria-valuenow={progresso}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="progress-bar" style={{ width: `${progresso}%` }} />
    </div>
  );
}

function arquivoGrande(arquivo: File | null | undefined): boolean {
  return !!arquivo && arquivo.size > L.bytesUpload;
}

export function NovoDocumento() {
  const { id: idDaRota } = useParams();
  const id = Number(idDaRota);
  const [params] = useSearchParams();
  const { pode } = useRh();
  const permitido = pode('employee_documents.view') && pode('employee_documents.create');
  const resumo = useResumo(id, permitido);
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const { enviar, progresso } = useEnvio();
  const pedido = params.get('tipo') ?? '';
  const [tipo, setTipo] = useState((RH.TIPOS_DOCUMENTO as readonly string[]).includes(pedido) ? pedido : '');
  const [titulo, setTitulo] = useState('');
  const [notas, setNotas] = useState('');
  const arquivo = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useTituloDaTela('Enviar Documento');

  if (!permitido) return <SemPermissao />;
  if (!Number.isInteger(id) || id <= 0)
    return <FalhaAoCarregar erro={new ErroDaApi(404, 'nao_encontrado', 'Funcionário não encontrado.')} />;
  if (resumo.isError) return <FalhaAoCarregar erro={resumo.error} />;
  if (!resumo.data) return <Carregando />;
  const voltar = `/rh/funcionarios/${id}`;

  async function enviarDocumento(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    const f = arquivo.current?.files?.[0];
    if (arquivoGrande(f)) {
      setErro(RH.MENSAGENS_RH.falhaNoEnvio('Arquivo muito grande. Máximo: 5MB.'));
      return;
    }
    setOcupado(true);
    setErro(null);
    const dados = new FormData();
    dados.append('employee_id', String(id));
    dados.append('doc_type', tipo);
    dados.append('title', titulo);
    dados.append('notes', notas);
    if (f) dados.append('file', f, f.name);
    try {
      const r = await enviar(`/rh/funcionarios/${id}/documentos`, dados);
      avisarRh('sucesso', r.mensagem, voltar);
      await cliente.invalidateQueries({ queryKey: CHAVE.ficha(id) });
      void navegar(voltar);
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO) return;
      setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Moldura
      titulo="Enviar Documento"
      icone="bi-upload"
      para={`Documento para: ${resumo.data.nome}`}
      voltar={voltar}
    >
      <form
        onSubmit={(e) => void enviarDocumento(e)}
        encType="multipart/form-data"
        aria-label="Enviar Documento"
      >
        <ErrosDoFormulario erro={erro} />
        <div className="row g-3">
          <div className="col-md-4">
            <label className="form-label required" htmlFor="rh-doc-tipo">
              Tipo de Documento
            </label>
            <select
              id="rh-doc-tipo"
              className="form-select"
              required
              value={tipo}
              onChange={(e) => setTipo(e.target.value)}
            >
              <option value="">Selecione</option>
              {resumo.data.tiposDocumento.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-8">
            <label className="form-label required" htmlFor="rh-doc-titulo">
              Título / Descrição
            </label>
            <input
              id="rh-doc-titulo"
              type="text"
              className="form-control"
              required
              maxLength={200}
              placeholder="Ex: Contrato de trabalho 2024"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
            />
          </div>
          <div className="col-12">
            <label className="form-label required" htmlFor="rh-doc-arquivo">
              Arquivo
            </label>
            <input
              id="rh-doc-arquivo"
              ref={arquivo}
              type="file"
              className="form-control"
              required
              accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx"
              aria-describedby="rh-doc-arquivo-ajuda"
            />
            <small className="text-muted" id="rh-doc-arquivo-ajuda">
              Formatos: PDF, JPG, PNG, DOC, DOCX, XLS, XLSX. Máximo: 5MB.
            </small>
            <BarraDeEnvio progresso={progresso} />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="rh-doc-notas">
              Observações
            </label>
            <textarea
              id="rh-doc-notas"
              className="form-control"
              rows={2}
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
            />
          </div>
          <div className="col-12 text-end">
            <button type="submit" className="btn btn-primary" disabled={ocupado} aria-busy={ocupado}>
              <i className="bi bi-upload me-1" aria-hidden="true" /> Enviar Documento
            </button>
          </div>
        </div>
      </form>
    </Moldura>
  );
}

export function NovoAtestado() {
  const { id: idDaRota } = useParams();
  const id = Number(idDaRota);
  const { pode } = useRh();
  const permitido = pode('certificates.create');
  const resumo = useResumo(id, permitido);
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const { enviar, progresso } = useEnvio();
  const [v, setV] = useState({
    issue_date: '',
    days: '1',
    cid: '',
    doctor_name: '',
    doctor_crm: '',
    notes: '',
  });
  const arquivo = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useTituloDaTela('Novo Atestado');

  if (!permitido) return <SemPermissao />;
  if (!Number.isInteger(id) || id <= 0)
    return <FalhaAoCarregar erro={new ErroDaApi(404, 'nao_encontrado', 'Funcionário não encontrado.')} />;
  if (resumo.isError) return <FalhaAoCarregar erro={resumo.error} />;
  if (!resumo.data) return <Carregando />;
  const voltar = `/rh/funcionarios/${id}`;
  const campo = (k: keyof typeof v) => ({
    value: v[k],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value }),
  });

  async function cadastrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    const f = arquivo.current?.files?.[0];
    if (arquivoGrande(f)) {
      setErro(RH.MENSAGENS_RH.falhaNoEnvio('Arquivo muito grande. Máximo: 5MB.'));
      return;
    }
    setOcupado(true);
    setErro(null);
    const dados = new FormData();
    dados.append('employee_id', String(id));
    for (const [k, valor] of Object.entries(v)) dados.append(k, valor);
    if (f) dados.append('file', f, f.name);
    try {
      const r = await enviar(`/rh/funcionarios/${id}/atestados`, dados);
      avisarRh('sucesso', r.mensagem, voltar);
      await cliente.invalidateQueries({ queryKey: CHAVE.raiz });
      void navegar(voltar);
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO) return;
      setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Moldura
      titulo="Novo Atestado"
      icone="bi-file-medical"
      para={`Atestado para: ${resumo.data.nome}`}
      voltar={voltar}
    >
      <form onSubmit={(e) => void cadastrar(e)} encType="multipart/form-data" aria-label="Novo Atestado">
        <ErrosDoFormulario erro={erro} />
        <div className="row g-3">
          <div className="col-md-4">
            <label className="form-label required" htmlFor="rh-at-data">
              Data do Atestado
            </label>
            <input
              id="rh-at-data"
              type="date"
              min={LIMITES_DE_DATA.min}
              max={LIMITES_DE_DATA.max}
              className="form-control"
              required
              {...campo('issue_date')}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label required" htmlFor="rh-at-dias">
              Dias de Afastamento
            </label>
            <input
              id="rh-at-dias"
              type="number"
              className="form-control"
              min={1}
              max={L.diasAtestado}
              required
              {...campo('days')}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="rh-at-cid">
              CID
            </label>
            <input
              id="rh-at-cid"
              type="text"
              className="form-control"
              placeholder="Ex: J11"
              maxLength={20}
              autoComplete="off"
              {...campo('cid')}
            />
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="rh-at-medico">
              Nome do Médico
            </label>
            <input
              id="rh-at-medico"
              type="text"
              className="form-control"
              maxLength={200}
              {...campo('doctor_name')}
            />
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="rh-at-crm">
              CRM
            </label>
            <input
              id="rh-at-crm"
              type="text"
              className="form-control"
              maxLength={50}
              {...campo('doctor_crm')}
            />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="rh-at-arquivo">
              Arquivo do Atestado
            </label>
            <input
              id="rh-at-arquivo"
              ref={arquivo}
              type="file"
              className="form-control"
              accept=".pdf,.jpg,.jpeg,.png"
            />
            <BarraDeEnvio progresso={progresso} />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="rh-at-notas">
              Observações
            </label>
            <textarea id="rh-at-notas" className="form-control" rows={2} {...campo('notes')} />
          </div>
          <div className="col-12 text-end">
            <button type="submit" className="btn btn-primary" disabled={ocupado} aria-busy={ocupado}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" /> Cadastrar Atestado
            </button>
          </div>
        </div>
      </form>
    </Moldura>
  );
}
