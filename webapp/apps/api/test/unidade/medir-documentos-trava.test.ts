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
import { decidirModo, pareceBancoDeTeste } from '../../scripts/medir-documentos-trava.mjs';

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
    ]) {
      expect(pareceBancoDeTeste(nome), nome).toBe(true);
    }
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
