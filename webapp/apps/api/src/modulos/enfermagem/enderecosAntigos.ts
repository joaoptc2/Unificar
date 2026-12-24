/**
 * Endereços antigos da Enfermagem → telas do app (docs/porte-enfermagem.md,
 * EF85; docs/porte-nucleo.md NC61). O `page` é lido como o roteador do PHP o
 * lê (modules/enfermagem/index.php:14): minúsculas só ASCII (o strtolower do
 * PHP 8 não mexe em "İ" e outras letras de fora do ASCII; revisão 2,
 * fid2-02), só [a-z0-9-], ausente = painel. Os números vêm pelo (int) do PHP.
 *
 * XE3: a busca por nome (`q`), o procedimento (`proc`) e o médico (`medico`)
 * NUNCA vão para o destino — dado de paciente fora da URL. O módulo não tem
 * painel na Administração (m=admin&a=module&slug=enfermagem): sem destino.
 * Status e alerta só passam com os valores que existem (um valor
 * desconhecido dava lista vazia no PHP; aqui fica fora do endereço).
 */
import { Enfermagem, inteiroPhp } from '@unificar/shared';
import { inteiroPositivoPhp, type MapaEnderecosAntigos } from '../../nucleo/tradutor';
import { minusculasAscii } from './regras';

/** Só valores conhecidos vão adiante: nenhum texto livre de um endereço antigo chega à URL do app. */
const conhecido = (v: string | undefined, validos: readonly string[]): string =>
  v !== undefined && validos.includes(v) ? v : '';

/** (int) do PHP como texto para a query; 0 (ausente ou inválido) fica de fora. */
const numero = (v: string | undefined): string => {
  const n = inteiroPhp(v);
  return Number.isSafeInteger(n) && n !== 0 ? String(n) : '';
};

export const enderecosAntigosDaEnfermagem: MapaEnderecosAntigos = (q, via) => {
  if (via === 'admin') return null;
  const pagina = minusculasAscii(q.texto('page') ?? 'painel').replace(/[^a-z0-9-]/g, '');
  switch (pagina) {
    case 'painel':
      return { caminho: '/enfermagem', exato: true };
    case 'pacientes': {
      const protese = q.texto('protese');
      return {
        caminho: '/enfermagem/pacientes',
        consulta: [
          ['status', conhecido(q.texto('status'), Enfermagem.CHAVES_STATUS)],
          ['alerta', conhecido(q.texto('alerta'), ['vermelho', 'amarelo', 'verde'])],
          ['protese', protese === '1' || protese === '0' ? protese : ''],
          ['mes', numero(q.texto('mes'))],
          ['ano', numero(q.texto('ano'))],
          ['p', numero(q.texto('p'))],
        ],
        exato: true,
      };
    }
    case 'paciente': {
      const id = inteiroPositivoPhp(q.texto('id'));
      return id ? { caminho: `/enfermagem/cirurgias/${id}`, exato: true } : null;
    }
    case 'editar': {
      const id = inteiroPositivoPhp(q.texto('id'));
      return {
        caminho: id ? `/enfermagem/cirurgias/${id}/editar` : '/enfermagem/cirurgias/nova',
        exato: true,
      };
    }
    case 'relatorio':
      return {
        caminho: '/enfermagem/relatorio',
        consulta: [
          ['mes', numero(q.texto('mes'))],
          ['ano', numero(q.texto('ano'))],
        ],
        exato: true,
      };
    case 'roteiro':
      return { caminho: '/enfermagem/roteiro', exato: true };
    case 'importar':
      return { caminho: '/enfermagem/importar', exato: true };
    case 'config':
      return { caminho: '/enfermagem/listas', exato: true };
    default:
      return null;
  }
};
