/**
 * Trava do script de medição dos Documentos (apps/api/scripts/medir-documentos.mjs)
 * contra o banco da produção — docs/porte-documentos.md, §15.5. O script cria
 * contas ADMINISTRADORAS e milhares de documentos no banco de DB_NAME: sem
 * --aplicar só mostra o plano; com --aplicar recusa banco que não pareça de
 * teste, a não ser com --confirmar-banco igual ao DB_NAME.
 *
 * Nenhum banco é aberto aqui: o script roda com DB_SOCKET apontando para um
 * caminho que não existe, então "passou da trava" aparece como o erro de
 * conexão (e "não passou", como a recusa, antes de qualquer conexão).
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  conexaoDoBanco,
  decidirModo,
  ehContaDeMedicao,
  ehTituloDeMedicao,
  pareceBancoDeTeste,
} from '../../scripts/medir-documentos-trava.mjs';

const SCRIPT = join(import.meta.dirname, '..', '..', 'scripts', 'medir-documentos.mjs');

function rodar(args: string[], env: Record<string, string>) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    // Ambiente mínimo: nada de DB_HOST/DB_PASSWORD herdados do teste.
    env: { PATH: process.env.PATH ?? '', DB_SOCKET: '/caminho/que/nao/existe/mysqld.sock', ...env },
    encoding: 'utf8',
    timeout: 20_000,
  });
  return { codigo: r.status, saida: r.stdout, erro: r.stderr };
}

describe('pareceBancoDeTeste', () => {
  it('aceita os nomes dos bancos de teste do projeto', () => {
    for (const nome of [
      'unificar_testes',
      'unificar_teste',
      'unificar_doc1_final',
      'unificar_ensaio',
      'unificar_medicao',
      'unificar_e2e',
      'unificar_webapp_test',
      'UNIFICAR_TESTES',
      'unificar_doc1_v3_fix',
      'unificar_vps_ensaio',
    ]) {
      expect(pareceBancoDeTeste(nome), nome).toBe(true);
    }
  });

  it('v3-trava_deploy-05: a marca tem de ser um segmento inteiro, e cópia de dados reais recusa mesmo com ela', () => {
    for (const nome of [
      // o banco do restaurar-ensaio.sh: CÓPIA COMPLETA dos dados reais
      'unificar_restauro_ensaio',
      'hospital_contestes_prod',
      'producao_doc10',
      'unificar_producao_e2ecopia',
      'attestes',
      'portal_medicao_real',
      'unificar_teste_prod',
      'unificar_testesx',
    ]) {
      expect(pareceBancoDeTeste(nome), nome).toBe(false);
      expect(decidirModo({ aplicar: true, banco: nome, confirmarBanco: '' }).modo, nome).toBe('recusar');
    }
    // com a decisão consciente, segue
    expect(
      decidirModo({
        aplicar: true,
        banco: 'unificar_restauro_ensaio',
        confirmarBanco: 'unificar_restauro_ensaio',
      }).modo,
    ).toBe('aplicar');
  });

  it('recusa o da produção e nomes sem marca de teste', () => {
    for (const nome of [
      'unificar',
      'unificar_producao',
      'portal',
      'hospital_latest',
      'contest',
      '',
      undefined,
    ]) {
      expect(pareceBancoDeTeste(nome), String(nome)).toBe(false);
    }
  });
});

describe('decidirModo', () => {
  it('sem --aplicar: simula, qualquer que seja o banco', () => {
    for (const banco of ['unificar', 'unificar_testes', undefined]) {
      expect(decidirModo({ aplicar: false, banco, confirmarBanco: '' }).modo).toBe('simular');
    }
  });

  it('com --aplicar: segue no banco de teste e recusa o da produção', () => {
    expect(decidirModo({ aplicar: true, banco: 'unificar_testes', confirmarBanco: '' }).modo).toBe('aplicar');
    const r = decidirModo({ aplicar: true, banco: 'unificar', confirmarBanco: '' });
    expect(r.modo).toBe('recusar');
    expect(r.motivo).toContain('--confirmar-banco unificar');
    expect(decidirModo({ aplicar: true, banco: undefined, confirmarBanco: '' }).modo).toBe('recusar');
  });

  it('--confirmar-banco só vale repetindo exatamente o DB_NAME', () => {
    expect(decidirModo({ aplicar: true, banco: 'unificar', confirmarBanco: 'unificar' }).modo).toBe(
      'aplicar',
    );
    for (const outro of ['Unificar', 'unificar_testes', 'unificar ', 'x']) {
      expect(decidirModo({ aplicar: true, banco: 'unificar', confirmarBanco: outro }).modo, outro).toBe(
        'recusar',
      );
    }
    // num banco de teste, um --confirmar-banco errado também recusa (a pessoa se enganou de banco)
    expect(decidirModo({ aplicar: true, banco: 'unificar_testes', confirmarBanco: 'unificar' }).modo).toBe(
      'recusar',
    );
  });
});

describe('v3-trava_deploy-03: o banco aberto como a API o abre', () => {
  it('DB_SOCKET vence DB_HOST/DB_PORT (como em src/dependencias.ts); sem nenhum, o socket padrão', () => {
    expect(conexaoDoBanco({ DB_SOCKET: '/run/x.sock', DB_HOST: '127.0.0.2', DB_PORT: '3999' })).toEqual({
      socketPath: '/run/x.sock',
    });
    expect(conexaoDoBanco({ DB_HOST: '127.0.0.2', DB_PORT: '3999' })).toEqual({
      host: '127.0.0.2',
      port: 3999,
    });
    expect(conexaoDoBanco({})).toEqual({ socketPath: '/run/mysqld/mysqld.sock' });
  });

  it('o script de verdade, com DB_SOCKET e DB_HOST: tenta o socket (antes, ia ao DB_HOST)', () => {
    const r = rodar(['--aplicar', '--pid', '1'], {
      DB_NAME: 'unificar_testes',
      MEDIR_SENHA: 'fictícia',
      DB_HOST: '127.0.0.2',
      DB_PORT: '3999',
    });
    expect(r.erro).toContain('ENOENT');
    expect(r.erro).not.toContain('ECONNREFUSED');
  });
});

describe('o que o script reconhece como dele (--remover-sobras)', () => {
  it('contas medicao.N só com o e-mail medicao.N@teste.invalid; títulos "Medição-porte <8 hex> ..." byte a byte', () => {
    expect(ehContaDeMedicao('medicao.7', 'medicao.7@teste.invalid')).toBe(true);
    expect(ehContaDeMedicao('medicao.7', 'medicao.8@teste.invalid')).toBe(false);
    expect(ehContaDeMedicao('medicao.7', 'pessoa@hospital.invalid')).toBe(false);
    expect(ehContaDeMedicao('medicao.x', 'medicao.x@teste.invalid')).toBe(false);
    expect(ehTituloDeMedicao('Medição-porte 0a1b2c3d POP fictício 00001')).toBe(true);
    for (const t of [
      'Medição-porte da UTI — relatório anual 2025',
      'MEDICAO-PORTE 0a1b2c3d ata',
      'medição-porte 0a1b2c3d x',
      'Medição-porte 0A1B2C3D x',
      'Medição-porte  0a1b2c3d x',
    ]) {
      expect(ehTituloDeMedicao(t), t).toBe(false);
    }
  });
});

describe('o script de verdade', () => {
  it('sem --aplicar: mostra o plano e sai com 0, sem abrir o banco, sem senha nem --pid', () => {
    const r = rodar(['--etapas', 'simultaneos,lista,csv'], { DB_NAME: 'unificar' });
    expect(r.codigo, r.erro).toBe(0);
    expect(r.saida).toContain('Simulação');
    expect(r.saida).toContain('medicao.1 a medicao.5');
    expect(r.saida).toContain('medicao.6 a medicao.15');
    expect(r.saida).toContain('Com --aplicar: seria recusado');
    expect(r.erro).not.toContain('ENOENT');
  });

  it('v3-trava_deploy-05: a simulação no unificar_restauro_ensaio diz que --aplicar seria recusado', () => {
    const r = rodar(['--etapas', 'lista,csv'], { DB_NAME: 'unificar_restauro_ensaio' });
    expect(r.codigo, r.erro).toBe(0);
    expect(r.saida).toContain('Com --aplicar: seria recusado');
    const a = rodar(['--aplicar', '--pid', '1'], {
      DB_NAME: 'unificar_restauro_ensaio',
      MEDIR_SENHA: 'fictícia',
    });
    expect(a.codigo).toBe(3);
    expect(a.erro).not.toContain('ENOENT');
  });

  it('--aplicar num banco que não parece de teste: recusa com código 3 antes de conectar', () => {
    const r = rodar(['--aplicar', '--pid', '1'], { DB_NAME: 'unificar', MEDIR_SENHA: 'fictícia' });
    expect(r.codigo).toBe(3);
    expect(r.erro).toContain('Recusado');
    expect(r.erro).toContain('Nada foi gravado');
    expect(r.erro).not.toContain('ENOENT');
  });

  it('--confirmar-banco diferente do DB_NAME: recusa', () => {
    const r = rodar(['--aplicar', '--confirmar-banco', 'unificar_x', '--pid', '1'], {
      DB_NAME: 'unificar',
      MEDIR_SENHA: 'fictícia',
    });
    expect(r.codigo).toBe(3);
    expect(r.erro).toContain('não é o banco de DB_NAME');
  });

  it('--aplicar num banco de teste, ou com --confirmar-banco certo: passa da trava (e só então tenta conectar)', () => {
    for (const [banco, extra] of [
      ['unificar_testes', []],
      ['unificar', ['--confirmar-banco', 'unificar']],
    ] as const) {
      const r = rodar(['--aplicar', ...extra, '--pid', '1'], { DB_NAME: banco, MEDIR_SENHA: 'fictícia' });
      expect(r.codigo, banco).not.toBe(3);
      expect(r.codigo, banco).not.toBe(0);
      expect(r.erro, banco).not.toContain('Recusado');
      // o socket inexistente: a conexão só é tentada depois da trava
      expect(r.erro, banco).toContain('ENOENT');
    }
  });

  it('--aplicar sem MEDIR_SENHA: para antes de conectar', () => {
    const r = rodar(['--aplicar', '--pid', '1'], { DB_NAME: 'unificar_testes' });
    expect(r.codigo).toBe(2);
    expect(r.erro).not.toContain('ENOENT');
  });
});
