/**
 * Endereços antigos da Intranet → telas do app (docs/piloto-intranet.md
 * §3.6; docs/porte-nucleo.md NC62). Lidos como o roteador do PHP os lê
 * (modules/intranet/index.php:12): `page` em minúsculas, só [a-z0-9-],
 * ausente = documentos; o id pelo (int) do PHP; o token da cópia pública só
 * com [a-f0-9] (pages/render.php:47). O cadastro de layouts da
 * Administração (m=admin&a=layouts...) é do núcleo (nucleo/tradutor.ts).
 */
import {
  inteiroPositivoPhp,
  minusculasPhp,
  naoVazioPhp,
  type MapaEnderecosAntigos,
} from '../../nucleo/tradutor';

export const enderecosAntigosDaIntranet: MapaEnderecosAntigos = (q, via) => {
  if (via === 'admin') return null;
  const pagina = minusculasPhp(q.texto('page') ?? 'documents').replace(/[^a-z0-9-]/g, '');
  const id = inteiroPositivoPhp(q.texto('id'));
  const versao = inteiroPositivoPhp(q.texto('v'));
  switch (pagina) {
    case 'documents':
      return {
        caminho: '/intranet/documentos',
        consulta: [
          ['q', (q.texto('q') ?? '').trim()],
          ['status', q.texto('status') ?? ''],
        ],
        exato: true,
      };
    case 'editor':
      return { caminho: id ? `/intranet/editor/${id}` : '/intranet/editor', exato: true };
    case 'history':
      return id ? { caminho: `/intranet/documentos/${id}/historico`, exato: true } : null;
    case 'view':
      return id
        ? {
            caminho: `/intranet/documentos/${id}/ver`,
            consulta: [['v', versao ? String(versao) : '']],
            exato: true,
          }
        : null;
    case 'print':
      return id
        ? {
            caminho: `/intranet/documentos/${id}/imprimir`,
            consulta: [['v', versao ? String(versao) : '']],
            exato: true,
          }
        : null;
    case 'preview':
      return id ? { caminho: `/intranet/layouts/${id}/previa`, exato: true } : null;
    case 'layouts':
      return { caminho: '/admin/layouts', exato: true };
    case 'public': {
      const token = (q.texto('token') ?? '').replace(/[^a-f0-9]/g, '');
      if (token === '') return null;
      return {
        caminho: '/publico/intranet/documento',
        consulta: [
          ['token', token],
          ['pdf', naoVazioPhp(q.texto('pdf')) ? '1' : ''],
        ],
        exato: true,
      };
    }
    default:
      return null;
  }
};
