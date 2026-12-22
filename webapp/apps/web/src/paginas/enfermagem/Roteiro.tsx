/**
 * Roteiro da ligação — E/pages/roteiro.php (EF78): texto fixo, sem banco. As
 * duas listas (perguntas e o que fazer depois) vêm do catálogo
 * (PERGUNTAS_ROTEIRO, AVISOS_ROTEIRO); o resto é o texto da página do PHP.
 */
import { Link } from 'react-router';
import { Enfermagem } from '@unificar/shared';
import { useTituloDaTela } from '../../titulo';
import { Exige } from './comum';

export function Roteiro() {
  return (
    <Exige chave="ccih.view">
      <RoteiroDaLigacao />
    </Exige>
  );
}

function RoteiroDaLigacao() {
  useTituloDaTela('Roteiro');
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-card-checklist me-2" aria-hidden="true" />
          Roteiro da ligação
        </h1>
        <Link className="btn btn-outline-secondary btn-sm" to="/enfermagem">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" />
          Painel
        </Link>
      </div>

      <p className="text-muted">
        Fale com calma, em linguagem simples. Você <strong>não precisa saber de medicina</strong>: basta
        anotar exatamente o que o paciente responder. Quem decide se é infecção é a CCIH.
      </p>

      <section className="card mb-3" aria-labelledby="enf-rot-apresentacao">
        <div className="card-header">
          <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-rot-apresentacao">
            <i className="bi bi-chat-quote me-1" aria-hidden="true" />
            Apresentação
          </h2>
        </div>
        <div className="card-body">
          <p className="mb-2 fst-italic">
            &quot;Bom dia/boa tarde. Meu nome é ______, falo do hospital, do setor que acompanha a recuperação
            dos pacientes. Posso falar com [NOME]? Estou ligando para saber como está a recuperação da
            cirurgia do dia [DATA]. É rápido, uns 3 minutos. Tudo bem?&quot;
          </p>
          <ul className="small text-muted mb-0">
            <li>
              <strong>Se não for o paciente:</strong> pergunte se é responsável/familiar que acompanha. Se
              for, pode fazer as perguntas. Se não, combine melhor horário e anote nas observações.
            </li>
            <li>
              <strong>Se recusar:</strong> agradeça, registre &apos;PACIENTE RECUSOU&apos; e não insista.
            </li>
          </ul>
        </div>
      </section>

      <section className="card mb-3" aria-labelledby="enf-rot-perguntas">
        <div className="card-header">
          <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-rot-perguntas">
            <i className="bi bi-list-ol me-1" aria-hidden="true" />
            Perguntas (faça TODAS, na ordem)
          </h2>
        </div>
        <ul className="list-group list-group-flush">
          {Enfermagem.PERGUNTAS_ROTEIRO.map(([titulo, texto]) => (
            <li className="list-group-item" key={titulo}>
              <div className="fw-semibold">{titulo}</div>
              <div className="small text-muted">{texto}</div>
            </li>
          ))}
        </ul>
        <div className="card-footer small text-muted">
          Não pule perguntas: mesmo que o paciente diga &quot;está tudo bem&quot;, faça todas — muitas vezes
          ele só lembra do sintoma quando perguntado.
        </div>
      </section>

      <section className="card mb-3" aria-labelledby="enf-rot-encerramento">
        <div className="card-header">
          <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-rot-encerramento">
            <i className="bi bi-chat-heart me-1" aria-hidden="true" />
            Encerramento
          </h2>
        </div>
        <div className="card-body">
          <p className="mb-2 fst-italic">
            &quot;Muito obrigada. Se aparecer febre, vermelhidão, pus ou a ferida abrir, procure o seu
            cirurgião ou o hospital. Tenha uma boa recuperação!&quot;
          </p>
          <p className="mb-0 small text-muted">
            Para pacientes com <strong>prótese</strong>: &quot;Vamos ligar de novo daqui a um e dois meses,
            tudo bem?&quot;
          </p>
        </div>
      </section>

      <section className="card mb-3" aria-labelledby="enf-rot-depois">
        <div className="card-header">
          <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-rot-depois">
            <i className="bi bi-flag me-1" aria-hidden="true" />O que fazer depois da ligação
          </h2>
        </div>
        <ul className="list-group list-group-flush">
          {Enfermagem.AVISOS_ROTEIRO.map(([cor, titulo, texto]) => (
            <li className="list-group-item" key={titulo}>
              <span className={`badge text-bg-${cor} mb-1`}>{titulo}</span>
              <div className="small text-muted">{texto}</div>
            </li>
          ))}
        </ul>
      </section>

      <div className="alert alert-light border small mb-0">
        <strong>Palavras que indicam possível infecção</strong> (anote sempre que ouvir): pus · secreção
        grossa · cheiro ruim/forte · vermelho e quente · inchou de repente · febre · calafrio · ponto abriu ·
        a ferida abriu · precisou drenar · o médico abriu para limpar · tomando antibiótico · internou de novo
        · fez outra cirurgia.
        <div className="mt-2 text-danger">
          <i className="bi bi-shield-lock me-1" aria-hidden="true" />
          Dados de saúde são sigilosos (LGPD): não compartilhe fora da CCIH.
        </div>
      </div>
    </>
  );
}
