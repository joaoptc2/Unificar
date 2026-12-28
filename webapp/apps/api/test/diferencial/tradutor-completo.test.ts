/**
 * O tradutor completo (etapa 11; webapp/docs/virada.md V25; migracao-total.md
 * §7.5 e §4.7): cada padrão de endereço antigo que os roteadores do PHP
 * aceitam — a lista extraída do código do PHP (gabaritos/enderecos-antigos.json,
 * gerada por gabaritos/extrair-enderecos.php) — tem destino no tradutor:
 * exato, a tela mais próxima com `exato: false` ou "sem destino" declarado
 * com o motivo (gabaritos/enderecos-esperados.ts). Um padrão novo do PHP sem
 * linha nos esperados reprova; um ramo apagado de um mapa de módulo também,
 * com o padrão no nome da falha. Nenhum destino sai do domínio nem do
 * BASE_PATH.
 *
 * Sem PHP_BIN, roda só pelo gabarito. Com o PHP 8.4 no PHP_BIN, confere
 * também que o gabarito está em dia com o código do PHP (o mesmo que
 * `pnpm gerar:gabarito-enderecos -- --verificar`).
 */
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { MODULOS } from '../../src/modulos';
import { traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';
import { consultaDoPadrao, diferencas, extrairComPhp, lerGabarito } from './gabaritos/enderecos';
import { ESPERADOS, M } from './gabaritos/enderecos-esperados';

const OPCOES = { basePath: '/app', modulos: MODULOS };
const gabarito = lerGabarito();
const padroes = Object.keys(gabarito.padroes);
const MOTIVOS = new Set<string>(Object.values(M));

/** O destino de um padrão no formato dos esperados ('/app/..', '~/app/..' ou null). */
function destinoDoPadrao(padrao: string): string | null {
  const r = traduzirEnderecoAntigo(consultaDoPadrao(padrao), OPCOES);
  return r === null ? null : `${r.exato ? '' : '~'}${r.caminho}`;
}

function versaoDoPhp(): string | null {
  const php = process.env.PHP_BIN;
  if (!php) return null;
  try {
    return execFileSync(php, ['-r', 'echo PHP_VERSION;'], { encoding: 'utf8' });
  } catch {
    return null;
  }
}

describe('gabarito dos endereços antigos (extraído do código do PHP)', () => {
  it('tem os padrões dos módulos (>= 81), de m=auth e de m=admin', () => {
    const doModulo = padroes.filter((p) => !/^m=(?:auth|admin)(?:&|$)/.test(p));
    const auth = padroes.filter((p) => /^m=auth(?:&|$)/.test(p));
    const admin = padroes.filter((p) => /^m=admin(?:&|$)/.test(p));
    console.info(
      `Tradutor completo: ${padroes.length} padrões do PHP ${gabarito.php} — ${doModulo.length} dos módulos, ` +
        `${auth.length} de m=auth, ${admin.length} de m=admin.`,
    );
    expect(doModulo.length).toBeGreaterThanOrEqual(81);
    expect(auth.length).toBeGreaterThan(1);
    expect(admin.length).toBeGreaterThan(1);
  });

  const versao = versaoDoPhp();
  it.skipIf(!versao?.startsWith('8.4.'))('está em dia com o código do PHP (PHP 8.4 no PHP_BIN)', () => {
    const { soNoA: novos, soNoB: sumidos } = diferencas(extrairComPhp(), gabarito);
    expect({ novos, sumidos }, 'rode pnpm gerar:gabarito-enderecos e mapeie os padrões novos').toEqual({
      novos: [],
      sumidos: [],
    });
  });
});

describe('cada padrão tem destino no tradutor', () => {
  it('nenhum padrão do PHP fica sem linha nos esperados, e nenhum esperado sobra', () => {
    const semMapa = padroes.filter((p) => !(p in ESPERADOS));
    const sobrando = Object.keys(ESPERADOS).filter((p) => !(p in gabarito.padroes));
    expect({ semMapa, sobrando }).toEqual({ semMapa: [], sobrando: [] });
  });

  it('o destino de cada padrão é o esperado (exato, a tela mais próxima ou sem destino declarado)', () => {
    const divergentes: string[] = [];
    let exatos = 0;
    let proximos = 0;
    let semDestino = 0;
    for (const p of padroes) {
      const esperado = ESPERADOS[p];
      if (esperado === undefined) continue;
      const obtido = destinoDoPadrao(p);
      const esperadoNormal = esperado.startsWith('/') || esperado.startsWith('~/') ? esperado : null;
      if (esperadoNormal === null && !MOTIVOS.has(esperado)) {
        divergentes.push(`${p}: motivo não declarado em M ("${esperado}")`);
        continue;
      }
      if (obtido !== esperadoNormal) {
        divergentes.push(
          `${p}: esperado ${esperadoNormal ?? 'sem destino'}, obtido ${obtido ?? 'sem destino'}`,
        );
        continue;
      }
      if (obtido === null) semDestino++;
      else if (obtido.startsWith('~')) proximos++;
      else exatos++;
    }
    console.info(
      `Destinos: ${exatos} exatos, ${proximos} sem equivalente exato, ${semDestino} sem destino declarado.`,
    );
    expect(divergentes).toEqual([]);
  });

  it('nenhum destino sai do domínio nem do BASE_PATH', () => {
    const fora = padroes.filter((p) => {
      const d = destinoDoPadrao(p);
      if (d === null) return false;
      const caminho = d.replace(/^~/, '');
      return !caminho.startsWith('/app/') || caminho.startsWith('//') || /[\\\s]/.test(caminho);
    });
    expect(fora).toEqual([]);
  });
});
