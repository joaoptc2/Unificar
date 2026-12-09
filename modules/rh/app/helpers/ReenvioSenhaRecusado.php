<?php
/**
 * O reenvio em massa da senha padrão foi RECUSADO antes de gravar, por um
 * motivo previsto (EmployeeAccess::reenviarSenhaPadrao):
 *   - 'em_andamento': outro reenvio (tela ou script) segura a trava do banco;
 *   - 'mudou': a contagem não é a que a pessoa viu na prévia.
 * A mensagem da exceção é o próprio motivo. Qualquer outra exceção do reenvio
 * (erro do banco, PDOException...) é uma FALHA, que a tela trata à parte:
 * PDOException também é RuntimeException, e por isso a tela não pode separar
 * os casos por RuntimeException.
 */
final class ReenvioSenhaRecusado extends RuntimeException
{
    public const EM_ANDAMENTO = 'em_andamento';
    public const MUDOU        = 'mudou';
}
