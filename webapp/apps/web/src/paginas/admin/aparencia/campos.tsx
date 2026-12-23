/**
 * Os campos da tela de Aparência (core/controllers/admin_appearance.php):
 * a cor (seletor + texto, com o selo de contraste), a lista, o controle
 * deslizante com o número ao lado, a chave liga/desliga e o campo de imagem.
 * Os rótulos, as ajudas, as faixas e os `pattern` são os do PHP.
 */
import { useId, useState, type ChangeEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Aparencia } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { avisar } from '../../../avisos';
import { SeloDeContraste } from '../../../componentes/SeloDeContraste';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;

/** O estado do formulário: as 40 chaves que ele manda (sem as imagens), como texto. */
export type Valores = Record<string, string>;

/** Como a tela marca a mudança: digitar espera 350 ms; uma escolha, 150 ms (preview.js). */
export type Mudar = (chave: string, valor: string, tipo: 'digitando' | 'mudanca') => void;

const COR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Texto de cor fora do formato (vazio vale: volta ao padrão), como o servidor (Tokens::isColor). */
export function corInvalida(v: string): boolean {
  const t = v.trim();
  return t !== '' && !A.ehCor(t);
}

/**
 * O valor que o seletor nativo aceita (#rrggbb): o #abc do campo de texto
 * expandido; com o texto inválido, a última cor válida (revisão 1, web1-01 —
 * antes o seletor pulava para #000000).
 */
const ultimaValida = new Map<string, string>();
function corDoSeletor(v: string, chave = ''): string {
  if (!COR.test(v)) return ultimaValida.get(chave) ?? '#000000';
  const h = v.slice(1).toLowerCase();
  const cor = h.length === 3 ? `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : `#${h}`;
  if (chave !== '') ultimaValida.set(chave, cor);
  return cor;
}

/**
 * Lê um lado do par do selo (data-contraste="a|b" no PHP): nome de campo ou
 * cor fixa começando com "#".
 */
function ladoDoPar(valores: Valores, ref: string): string {
  return ref.startsWith('#') ? ref : (valores[ref] ?? '');
}

/**
 * Campo de cor (o $color de admin_appearance.php:216-235): seletor e texto
 * andam juntos (o texto só move o seletor quando é uma cor válida); o selo
 * avalia o par ao vivo. `efetiva` (XA36, revisão 2): a cor que vale com o
 * campo vazio — aparece no lugar do texto e no seletor, sem entrar no valor
 * (o campo continua vazio e é enviado vazio até a pessoa escolher).
 */
export function CampoCor({
  chave,
  rotulo,
  ajuda = '',
  contra = '',
  efetiva,
  valores,
  mudar,
}: {
  chave: string;
  rotulo: string;
  ajuda?: string;
  contra?: string;
  efetiva?: string;
  valores: Valores;
  mudar: Mudar;
}) {
  const valor = valores[chave] ?? '';
  const [frente = '', fundo = ''] = contra.split('|');
  const ajudaId = `${chave}_ajuda`;
  // Revisão 1 (web1-01): cor fora do formato fica marcada e não é enviada.
  const invalida = corInvalida(valor);
  const erroId = `${chave}_erro`;
  const descritores = [ajuda !== '' ? ajudaId : '', invalida ? erroId : ''].filter(Boolean).join(' ');
  return (
    // Três por linha a partir do lg (revisão 1, web1-10): com quatro, na coluna
    // do formulário (col-xl-7), o campo de texto cortava o último dígito.
    <div className="col-12 col-md-6 col-lg-4">
      {/* Revisão 2 (web2-04): o selo desce para a linha de baixo quando não
          cabe ao lado do rótulo (flex-wrap) e quebra o próprio texto dentro
          da coluna (portal-contraste, portal.css) — entre 1200 e 1400 px ele
          passava da coluna, cobria o rótulo vizinho e era cortado na borda
          do cartão. */}
      <label
        className="form-label small fw-semibold d-flex flex-wrap align-items-center gap-2"
        htmlFor={`f_${chave}`}
      >
        <span>{rotulo}</span>
        {contra !== '' && (
          <SeloDeContraste frente={ladoDoPar(valores, frente)} fundo={ladoDoPar(valores, fundo)} />
        )}
      </label>
      <div className="input-group input-group-sm">
        <input
          type="color"
          className="form-control form-control-color"
          value={corDoSeletor(valor === '' && efetiva !== undefined ? efetiva : valor, chave)}
          aria-label={`${rotulo} (seletor de cor)`}
          onChange={(e) => mudar(chave, e.target.value, 'digitando')}
        />
        <input
          type="text"
          className={`form-control portal-campo-cor${invalida ? ' is-invalid' : ''}`}
          aria-invalid={invalida || undefined}
          name={chave}
          id={`f_${chave}`}
          value={valor}
          {...(efetiva !== undefined ? { placeholder: efetiva } : {})}
          pattern="^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$"
          maxLength={7}
          spellCheck={false}
          {...(descritores !== '' ? { 'aria-describedby': descritores } : {})}
          onChange={(e) => mudar(chave, e.target.value, 'digitando')}
        />
        {invalida && (
          <div className="invalid-feedback" id={erroId}>
            Use o formato #rrggbb ou #rgb (ou deixe vazio).
          </div>
        )}
      </div>
      {ajuda !== '' && (
        <div className="form-text small" id={ajudaId}>
          {ajuda}
        </div>
      )}
    </div>
  );
}

/** Uma lista de opções (os catálogos do Branding, com os rótulos exatos). */
export function CampoLista({
  chave,
  rotulo,
  opcoes,
  valores,
  mudar,
  ajuda = '',
  classe = 'col-12 col-md-6',
}: {
  chave: string;
  rotulo: string;
  opcoes: Record<string, string>;
  valores: Valores;
  mudar: Mudar;
  ajuda?: string;
  classe?: string;
}) {
  const ajudaId = `${chave}_ajuda`;
  return (
    <div className={classe}>
      <label className="form-label small fw-semibold" htmlFor={`f_${chave}`}>
        {rotulo}
      </label>
      <select
        className="form-select form-select-sm"
        name={chave}
        id={`f_${chave}`}
        value={valores[chave] ?? ''}
        {...(ajuda !== '' ? { 'aria-describedby': ajudaId } : {})}
        onChange={(e) => mudar(chave, e.target.value, 'mudanca')}
      >
        {Object.entries(opcoes).map(([k, r]) => (
          <option key={k} value={k}>
            {r}
          </option>
        ))}
      </select>
      {ajuda !== '' && (
        <div className="form-text small" id={ajudaId}>
          {ajuda}
        </div>
      )}
    </div>
  );
}

/** Controle deslizante com o número ao lado do rótulo (admin_appearance.php:849-854). */
export function CampoDeslizante({
  chave,
  rotulo,
  min,
  max,
  passo,
  valores,
  mudar,
  ajuda = '',
  classe = 'col-12 col-md-3',
}: {
  chave: string;
  rotulo: string;
  min: number;
  max: number;
  passo: number;
  valores: Valores;
  mudar: Mudar;
  ajuda?: string;
  classe?: string;
}) {
  const valor = valores[chave] ?? '';
  return (
    <div className={classe}>
      <label className="form-label small fw-semibold" htmlFor={`f_${chave}`}>
        {rotulo}: <span id={`v_${chave}`}>{valor}</span> px
      </label>
      <input
        type="range"
        className="form-range"
        min={min}
        max={max}
        step={passo}
        name={chave}
        id={`f_${chave}`}
        value={valor}
        aria-valuetext={`${valor} px`}
        onChange={(e) => mudar(chave, e.target.value, 'digitando')}
      />
      {ajuda !== '' && <div className="form-text small">{ajuda}</div>}
    </div>
  );
}

/** A chave liga/desliga: "1" ou "0" (o campo oculto "0" antes da caixa, no PHP). */
export function CampoChave({
  chave,
  rotulo,
  valores,
  mudar,
}: {
  chave: string;
  rotulo: string;
  valores: Valores;
  mudar: Mudar;
}) {
  return (
    <div className="form-check form-switch">
      <input
        className="form-check-input"
        type="checkbox"
        role="switch"
        name={chave}
        id={`f_${chave}`}
        checked={valores[chave] === '1'}
        onChange={(e) => mudar(chave, e.target.checked ? '1' : '0', 'mudanca')}
      />
      <label className="form-check-label small" htmlFor={`f_${chave}`}>
        {rotulo}
      </label>
    </div>
  );
}

/**
 * Campo de imagem (admin_appearance.php:486-507; AP35, AP43, AP44). No app o
 * arquivo vai na hora em que é escolhido, e "remover" também é imediato
 * (XA20): cada um é um pedido próprio, auditado com o de/para da imagem. A
 * miniatura mostra a gravada.
 */
export function CampoImagem({
  campo,
  imagem,
  aoMudar,
}: {
  campo: Aparencia.CampoImagemMarca;
  imagem: { caminho: string; url: string } | null;
  aoMudar: (nova: { caminho: string; url: string } | null) => void;
}) {
  const info = A.IMAGENS_DA_TELA[campo];
  const id = useId();
  const cliente = useQueryClient();
  const [ocupado, setOcupado] = useState(false);

  async function depois(nova: { caminho: string; url: string } | null, texto: string) {
    aoMudar(nova);
    avisar('sucesso', texto);
    // O topo (logo), o favicon e a entrada mudam sem recarregar.
    await Promise.all([
      cliente.invalidateQueries({ queryKey: ['me'] }),
      cliente.invalidateQueries({ queryKey: ['marca'] }),
      cliente.invalidateQueries({ queryKey: ['aparencia', 'tela'] }),
    ]);
  }

  async function enviar(e: ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    const entrada = e.target;
    if (!arquivo) return;
    setOcupado(true);
    try {
      const dados = new FormData();
      dados.append('arquivo', arquivo);
      const r = await api.formulario('POST', `/aparencia/imagens/${campo}`, A.ResultadoImagem, dados);
      await depois(r.imagem, M.imagemGravada(info.rotulo));
    } catch (falha) {
      avisar(
        'erro',
        M.avisoDeImagem(info.rotulo, falha instanceof ErroDaApi ? falha.message : M.falhaNoEnvio),
      );
    } finally {
      entrada.value = '';
      setOcupado(false);
    }
  }

  async function remover() {
    if (!window.confirm(M.confirmarRemoverImagem(info.rotulo))) return;
    setOcupado(true);
    try {
      await api.excluir(`/aparencia/imagens/${campo}`, A.ResultadoImagem);
      await depois(null, M.imagemRemovida(info.rotulo));
    } catch (falha) {
      avisar(
        'erro',
        M.avisoDeImagem(info.rotulo, falha instanceof ErroDaApi ? falha.message : M.falhaNoEnvio),
      );
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="col-12 col-md-6">
      <label className="form-label" htmlFor={id}>
        {info.rotulo}
      </label>
      {imagem && (
        <div className="d-flex align-items-center gap-2 mb-2">
          <img src={imagem.url} alt={`${info.rotulo} atual`} className="portal-miniatura-marca" />
          <button
            type="button"
            className="btn btn-link btn-sm p-0 text-danger"
            disabled={ocupado}
            onClick={() => void remover()}
          >
            remover<span className="visually-hidden"> {info.rotulo.toLocaleLowerCase('pt-BR')}</span>
          </button>
        </div>
      )}
      <input
        type="file"
        className="form-control form-control-sm"
        id={id}
        name={campo}
        accept={info.aceita}
        disabled={ocupado}
        aria-describedby={`${id}-ajuda`}
        onChange={(e) => void enviar(e)}
      />
      <div className="form-text small" id={`${id}-ajuda`}>
        {info.ajuda}
      </div>
      {ocupado && (
        <div className="small text-muted mt-1" role="status">
          <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
          Gravando…
        </div>
      )}
    </div>
  );
}
