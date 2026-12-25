/**
 * Onboarding e offboarding do RH (RH12; docs/porte-rh-parte-c.md
 * RHC71–RHC77, XR221, DR211): o painel, os modelos e seus itens, a
 * atribuição (só a funcionários não desligados e não anonimizados) e o
 * progresso. Os textos do PHP ficam sem acento, como lá.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { linhas } from './comum';

export const MENSAGENS_ONBOARDING = {
  modeloNaoEncontrado: RH.MENSAGENS_RH_PARTE_C.modeloNaoEncontrado,
  nomeObrigatorio: 'Nome e obrigatorio.',
  modeloCriado: (n: number) => `Template criado com ${n} itens.`,
  selecione: 'Selecione funcionario e template.',
  atribuido: (n: number) => `Checklist atribuido com ${n} itens.`,
  funcionarioNaoEncontrado: 'Funcionario nao encontrado.',
  modeloExcluido: 'Template excluido.',
  /** app (XR215): o progresso que não existe. */
  itemNaoEncontrado: 'Item do checklist nao encontrado.',
  /** app (XR221): desligado ou anonimizado. */
  funcionarioIndisponivel: 'Funcionario desligado ou anonimizado: escolha outro.',
} as const;

function tipo(t: string): RH.TipoOnboarding {
  return t === 'offboarding' ? 'offboarding' : 'onboarding';
}

/** O painel (RHC71): uma linha por funcionário e tipo; os não concluídos primeiro. */
export async function checklistsEmAndamento(db: Db) {
  const ls = linhas<{
    id: number;
    full_name: string;
    status: string;
    type: string;
    total: number;
    feitos: number;
    ultima: string | null;
  }>(
    await db.execute(sql`
      SELECT e.id, e.full_name, e.status, t.type, COUNT(*) AS total, SUM(p.completed) AS feitos,
             DATE_FORMAT(MAX(p.completed_at), '%Y-%m-%d %H:%i:%s') AS ultima
        FROM rh_onboarding_progress p
        JOIN rh_employees e ON e.id = p.employee_id
        JOIN rh_onboarding_templates t ON t.id = p.template_id
       GROUP BY e.id, e.full_name, e.status, t.type
       ORDER BY (SUM(p.completed) = COUNT(*)), t.type, e.full_name, e.id`),
  );
  return ls.map((l) => ({
    funcionarioId: Number(l.id),
    nome: l.full_name,
    situacaoFuncionario: l.status,
    tipo: tipo(l.type),
    total: Number(l.total),
    feitos: Number(l.feitos ?? 0),
    ultimaBaixa: l.ultima,
  }));
}

export async function listaDeModelos(db: Db, soAtivos = false) {
  const ls = linhas<{ id: number; name: string; type: string; active: number; department_id: number | null }>(
    await db.execute(sql`
      SELECT id, name, type, active, department_id FROM rh_onboarding_templates
       ${soAtivos ? sql`WHERE active = 1` : sql``}
       ORDER BY type, name, id`),
  );
  return ls.map((l) => ({
    id: Number(l.id),
    nome: l.name,
    tipo: tipo(l.type),
    ativo: Number(l.active) === 1,
    departamentoId: l.department_id === null ? null : Number(l.department_id),
  }));
}

export async function buscarModelo(db: Db, id: number) {
  const [m] = linhas<{ id: number; name: string; type: string; active: number; department: string | null }>(
    await db.execute(sql`
      SELECT t.id, t.name, t.type, t.active, d.name AS department
        FROM rh_onboarding_templates t LEFT JOIN rh_departments d ON d.id = t.department_id
       WHERE t.id = ${id} LIMIT 1`),
  );
  if (!m) return null;
  const itens = linhas<{
    id: number;
    title: string;
    description: string | null;
    responsible_role: string | null;
  }>(
    await db.execute(sql`
      SELECT id, title, description, responsible_role FROM rh_onboarding_template_items
       WHERE template_id = ${id} ORDER BY sort_order, id`),
  );
  const [c] = linhas<{ n: number }>(
    await db.execute(
      sql`SELECT COUNT(DISTINCT employee_id) AS n FROM rh_onboarding_progress WHERE template_id = ${id}`,
    ),
  );
  return {
    modelo: {
      id: Number(m.id),
      nome: m.name,
      tipo: tipo(m.type),
      ativo: Number(m.active) === 1,
      departamento: m.department,
    },
    itens: itens.map((i) => ({
      id: Number(i.id),
      titulo: i.title,
      descricao: i.description,
      responsavel: i.responsible_role,
    })),
    atribuidos: Number(c?.n ?? 0),
  };
}

/** Funcionários que podem receber um checklist (XR221): não desligados e não anonimizados. */
export async function funcionariosAtribuiveis(db: Db) {
  return linhas<{ id: number; full_name: string }>(
    await db.execute(sql`
      SELECT id, full_name FROM rh_employees
       WHERE status <> 'desligado' AND anonymized_at IS NULL ORDER BY full_name, id`),
  ).map((f) => ({ id: Number(f.id), rotulo: f.full_name }));
}

/** O progresso de um funcionário (RHC75), por tipo e ordem do item. */
export async function progressoDoFuncionario(db: Db, funcionarioId: number) {
  const [f] = linhas<{ id: number; full_name: string }>(
    await db.execute(sql`SELECT id, full_name FROM rh_employees WHERE id = ${funcionarioId} LIMIT 1`),
  );
  if (!f) return null;
  const ls = linhas<{
    id: number;
    item_id: number;
    title: string;
    description: string | null;
    responsible_role: string | null;
    template_name: string;
    template_type: string;
    completed: number;
    completed_by_name: string | null;
    completed_at: string | null;
    notes: string | null;
  }>(
    await db.execute(sql`
      SELECT p.id, p.item_id, i.title, i.description, i.responsible_role, t.name AS template_name,
             t.type AS template_type, p.completed, u.name AS completed_by_name,
             DATE_FORMAT(p.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at, p.notes
        FROM rh_onboarding_progress p
        JOIN rh_onboarding_template_items i ON p.item_id = i.id
        JOIN rh_onboarding_templates t ON p.template_id = t.id
        LEFT JOIN users u ON p.completed_by = u.id
       WHERE p.employee_id = ${funcionarioId}
       ORDER BY t.type, i.sort_order, p.id`),
  );
  const itens = ls.map((l) => ({
    progressoId: Number(l.id),
    modelo: l.template_name,
    tipo: tipo(l.template_type),
    ...({
      itemId: Number(l.item_id),
      titulo: l.title,
      descricao: l.description,
      responsavel: l.responsible_role,
      feito: Number(l.completed) === 1,
      feitoPor: l.completed_by_name,
      feitoEm: l.completed_at,
      notas: l.notes,
    } satisfies RH.ItemDoProgresso),
  }));
  const feitos = itens.filter((i) => i.feito).length;
  return {
    funcionario: { id: Number(f.id), nome: f.full_name },
    itens,
    total: itens.length,
    feitos,
    percentual: itens.length ? RH.arredondarPhp((feitos * 100) / itens.length) : 0,
  };
}
