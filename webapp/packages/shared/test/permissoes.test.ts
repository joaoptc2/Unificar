import { describe, expect, it } from 'vitest';
import { chavesDoModulo, expandir, permKey, separarPermKey, PERM_KEYS } from '../src/permissoes';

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
