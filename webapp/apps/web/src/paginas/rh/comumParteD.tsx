/**
 * Peças comuns das telas do RH, parte (d) (docs/porte-rh-parte-d.md): as
 * chaves das consultas, a imagem pela rota autenticada como data: (a foto da
 * Minha Área e a do brinde: a CSP do app não deixa um <img> apontar para a
 * API, como a foto da ficha, XR26/DR311/DR312), o selo de prazo por dias de
 * calendário (XR312) e os textos da parte.
 *
 * As telas desta parte carregam num pedaço próprio do build (rotasParteD.tsx),
 * como as da parte (c): o pacote principal está no teto do precache do
 * service worker.
 */
import { useQuery } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { PREFIXO_API } from '../../api';

export const D = RH.MENSAGENS_RH_D;
export const BUSCA = RH.MENSAGENS_BUSCA_RH;

/** Chaves das consultas da parte (d) (o 'editar' fica de fora de foraDoFormulario). */
export const CHAVE_D = {
  minhaArea: ['rh', 'minha-area'] as const,
  solicitacoes: ['rh', 'solicitacoes'] as const,
  brindes: ['rh', 'brindes'] as const,
  brinde: (id: number) => ['rh', 'brindes', 'editar', id] as const,
  painel: ['rh', 'painel'] as const,
  imagem: (caminho: string, versao: string) => ['rh', 'imagem', caminho, versao] as const,
};

async function lerImagem(caminho: string, sinal: AbortSignal): Promise<string> {
  const r = await fetch(`${PREFIXO_API}${caminho}`, { credentials: 'same-origin', signal: sinal });
  if (!r.ok) throw new Error(String(r.status));
  const blob = await r.blob();
  if (!blob.type.startsWith('image/')) throw new Error('tipo');
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () =>
      typeof leitor.result === 'string' ? resolve(leitor.result) : reject(new Error('leitura'));
    leitor.onerror = () => reject(new Error('leitura'));
    leitor.readAsDataURL(blob);
  });
}

/**
 * A imagem de uma rota autenticada da API (`/rh/...`) como data:, ou null
 * enquanto carrega, sem imagem ou se ela não abre (a tela mostra o marcador).
 */
export function useImagemDaApi(caminho: string | null, versao = ''): string | null {
  const consulta = useQuery({
    queryKey: CHAVE_D.imagem(caminho ?? '', versao),
    queryFn: ({ signal }) => lerImagem(caminho ?? '', signal),
    enabled: caminho !== null,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return caminho ? (consulta.data ?? null) : null;
}

/** O endereço da imagem do brinde (DR311) — só quando ele tem imagem. */
export const caminhoDaImagem = (id: number, temImagem: boolean): string | null =>
  temImagem ? `/rh/brindes/${id}/imagem` : null;

/**
 * Selo de prazo (V/my/index.php:130-137 e V/dashboard/index.php) por dias de
 * calendário em São Paulo (XR312): "Vencido", "Em Nd" (até 7 dias destacado).
 * `classes` troca as classes do selo (o painel usa as do style.css do RH).
 */
export function SeloDePrazo({
  hoje,
  data,
  classes,
  prefixo,
}: {
  hoje: string;
  data: string;
  classes?: { vencido: string; proximo: string; depois: string };
  prefixo?: string;
}) {
  const dias = RH.diasAte(hoje, data);
  const s = RH.seloDePrazo(dias);
  const classe = classes
    ? dias < 0
      ? classes.vencido
      : dias <= 7
        ? classes.proximo
        : classes.depois
    : s.classe;
  return (
    <span className={`badge ${classe}`}>
      {prefixo}
      {s.texto}
    </span>
  );
}

/** "+N" / "N" (o sinal dos pontos do PHP: `($p >= 0 ? '+' : '') . $p`). */
export const comSinal = (n: number): string => `${n >= 0 ? '+' : ''}${n}`;

/**
 * As chaves que liberam a busca global (C/SearchController.php; DR309, XR322):
 * as dos grupos das partes (d) e (c) — o grupo "Candidatos" entrou na junção.
 */
export const CHAVES_DA_BUSCA = RH.GRUPOS_BUSCA_RH.flatMap((g) => g.perms);
