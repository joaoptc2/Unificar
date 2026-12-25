/**
 * Foto do funcionário (DR5): servida pela rota autenticada
 * /api/rh/funcionarios/:id/foto, nunca pelo endereço público do PHP
 * (PDR17). A CSP do app não deixa um <img> apontar para a API (img-src só
 * data: e as pastas da marca), então a tela busca a imagem com o cookie da
 * sessão e a mostra como data: — como a foto da OS da Manutenção.
 *
 * Sem foto (ou se ela não abre), o círculo cinza com o ícone de pessoa do PHP.
 */
import { useQuery } from '@tanstack/react-query';
import { PREFIXO_API } from '../../api';
import { CHAVE } from './comum';

async function lerFoto(id: number, sinal: AbortSignal): Promise<string> {
  const r = await fetch(`${PREFIXO_API}/rh/funcionarios/${id}/foto`, {
    credentials: 'same-origin',
    signal: sinal,
  });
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

/** A imagem da foto (data:) ou null enquanto carrega/sem foto. */
export function useFoto(id: number, temFoto: boolean, versao = ''): string | null {
  const consulta = useQuery({
    queryKey: [...CHAVE.raiz, 'foto', id, versao],
    queryFn: ({ signal }) => lerFoto(id, signal),
    enabled: temFoto,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return temFoto ? (consulta.data ?? null) : null;
}

export function FotoDoFuncionario({
  id,
  temFoto,
  grande = false,
  versao = '',
}: {
  id: number;
  temFoto: boolean;
  grande?: boolean;
  versao?: string;
}) {
  const imagem = useFoto(id, temFoto, versao);
  const classe = grande ? 'employee-photo-lg' : 'employee-photo';
  if (imagem) return <img src={imagem} className={`${classe}${grande ? ' mb-3' : ' me-2'}`} alt="" />;
  return (
    <div
      className={`${classe} bg-light d-flex align-items-center justify-content-center${grande ? ' mx-auto mb-3' : ' me-2'}`}
      aria-hidden="true"
    >
      <i className={`bi bi-person text-muted${grande ? ' fs-1' : ''}`} />
    </div>
  );
}
