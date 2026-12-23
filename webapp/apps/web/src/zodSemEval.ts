/**
 * O Zod 4 testa, no primeiro parse de objeto, se pode compilar validadores
 * com `Function('')` — e, sob a CSP do app (script-src 'self', sem
 * 'unsafe-eval'), esse teste dispara uma violação de CSP (script-src eval) a
 * cada carregamento de tela, inclusive nas públicas (web2-06 da Manutenção).
 * Sem a compilação o Zod valida do mesmo jeito, só sem o atalho. Importado
 * PRIMEIRO no main.tsx, antes de qualquer outro módulo usar o Zod.
 */
import { z } from 'zod';

z.config({ jitless: true });
