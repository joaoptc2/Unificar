import { describe, expect, it } from 'vitest';
import {
  CATALOGO,
  chavesDoModulo,
  expandir,
  permKey,
  presetsDoModulo,
  separarPermKey,
  PERM_KEYS,
  SLUGS,
  type PermKey,
} from '../src/permissoes';

describe('catálogo de permissões', () => {
  it('lista as chaves na ordem do manifesto', () => {
    expect(chavesDoModulo('intranet')).toEqual([
      'documents.view',
      'documents.create',
      'documents.edit',
      'documents.delete',
      'documents.publish',
      'documents.export',
      'history.view',
      'history.restore',
      'layouts.view',
      'layouts.create',
      'layouts.edit',
      'layouts.delete',
    ]);
  });

  it('módulo desconhecido não tem chaves', () => {
    expect(chavesDoModulo('inexistente')).toEqual([]);
  });

  it('expande curingas como Perms::expand', () => {
    expect(expandir('intranet', ['history.*', 'documents.view', 'nao.existe'])).toEqual([
      'history.view',
      'history.restore',
      'documents.view',
    ]);
    expect(expandir('intranet', ['documents.view', '*'])).toEqual(chavesDoModulo('intranet'));
  });

  it('PermKey tem módulo e chave', () => {
    const pk = permKey('intranet', 'documents.view');
    expect(pk).toBe('intranet:documents.view');
    expect(separarPermKey(pk)).toEqual(['intranet', 'documents.view']);
    expect(PERM_KEYS).toContain('rh:complaints.create');
  });
});

describe('catálogo escrito à mão (AD119)', () => {
  it('PERM_KEYS é exatamente o que o CATALOGO declara, na mesma ordem, sem repetição', () => {
    const derivadas: string[] = [];
    for (const slug of SLUGS) {
      for (const chave of chavesDoModulo(slug)) derivadas.push(`${slug}:${chave}`);
    }
    expect([...PERM_KEYS]).toEqual(derivadas);
    expect(new Set(PERM_KEYS).size).toBe(PERM_KEYS.length);
  });

  it('SLUGS são as chaves do CATALOGO, na mesma ordem', () => {
    expect([...SLUGS]).toEqual(Object.keys(CATALOGO));
  });

  it('todo preset só cita chaves do próprio módulo (ou curingas que casam com alguma)', () => {
    for (const slug of SLUGS) {
      for (const [nome, def] of Object.entries(presetsDoModulo(slug))) {
        for (const padrao of def.chaves) {
          expect(expandir(slug, [padrao]).length, `${slug}.${nome}: ${padrao}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('chave fora do catálogo não é PermKey (o tipo derivado recusa)', () => {
    // @ts-expect-error — 'intranet:documents.voar' não existe no catálogo
    const invalida: PermKey = 'intranet:documents.voar';
    expect(PERM_KEYS).not.toContain(invalida);
  });
});
