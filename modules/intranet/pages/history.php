<?php
/** INTRANET — histórico e acompanhamento das edições de um documento. */

declare(strict_types=1);

use Core\Audit;
use Core\Auth;
use Core\Csrf;
use Core\DB;
use Core\Flash;

core_require('history.view');

$id  = (int) ($_GET['id'] ?? $_POST['id'] ?? 0);
$doc = intra_find_document($id);
if (!$doc) {
    Flash::set('error', 'Documento não encontrado.');
    core_redirect('index.php?m=intranet&page=documents');
}

// ---- Restaurar versão -------------------------------------------------------
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'restore') {
    core_require('history.restore');
    Csrf::check();
    $v = (int) ($_POST['version'] ?? 0);
    // Numa transação, com a linha do documento travada: uma falha no meio não
    // deixa versão órfã, e duas gravações ao mesmo tempo viram versões em
    // sequência (antes, a segunda dava erro 500 na chave única uq_intraver).
    $newVersion = DB::transaction(static function () use ($id, $v): ?int {
        $atual = DB::queryOne('SELECT current_version FROM intra_documents WHERE id = ? FOR UPDATE', [$id]);
        $row   = $atual ? DB::queryOne('SELECT * FROM intra_document_versions WHERE document_id = ? AND version = ?', [$id, $v]) : null;
        if (!$row) {
            return null;
        }
        // Layout ou capa excluídos depois da versão: viram NULL e o documento
        // cai no layout padrão, como o ON DELETE SET NULL faz no documento.
        // Antes, o UPDATE violava fk_intrad_layout (erro 500) depois de já ter
        // gravado a versão nova, e todo salvamento seguinte falhava.
        $layoutOuNulo = static fn ($lid): ?int => $lid !== null && Core\DocLayout::find((int) $lid) ? (int) $lid : null;
        $layoutId     = $layoutOuNulo($row['layout_id']);
        $coverId      = $layoutOuNulo($row['cover_layout_id']);
        $nova         = (int) $atual['current_version'] + 1;
        DB::execute(
            'INSERT INTO intra_document_versions
                (document_id, version, title, layout_id, cover_layout_id, content_html, cover_html, font_family, font_size, note, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$id, $nova, $row['title'], $layoutId, $coverId, $row['content_html'], $row['cover_html'],
             $row['font_family'], $row['font_size'], "Restauração da versão v{$v}", Auth::id()]
        );
        DB::execute(
            'UPDATE intra_documents SET title = ?, layout_id = ?, cover_layout_id = ?, content_html = ?, cover_html = ?,
                    font_family = ?, font_size = ?, current_version = ?, updated_by = ? WHERE id = ?',
            [$row['title'], $layoutId, $coverId, $row['content_html'], $row['cover_html'],
             $row['font_family'], $row['font_size'], $nova, Auth::id(), $id]
        );
        return $nova;
    });
    if ($newVersion !== null) {
        Audit::log('intranet.document_restore', 'intra_documents', (string) $id, ['restored' => $v, 'new' => $newVersion]);
        Flash::set('success', "Versão v{$v} restaurada como v{$newVersion}.");
    }
    core_redirect('index.php?m=intranet&page=history&id=' . $id);
}

$versions = DB::query(
    'SELECT v.*, u.name AS author, l.name AS layout_name, cl.name AS cover_name
     FROM intra_document_versions v
     LEFT JOIN users u ON u.id = v.created_by
     LEFT JOIN intra_layouts l ON l.id = v.layout_id
     LEFT JOIN intra_layouts cl ON cl.id = v.cover_layout_id
     WHERE v.document_id = ? ORDER BY v.version DESC',
    [$id]
);

ob_start(); ?>
<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
    <h1 class="h4 mb-0"><i class="bi bi-clock-history me-2"></i>Histórico — <?= core_e($doc['title']) ?></h1>
    <div class="d-flex gap-2">
        <?php if (core_can('documents.edit')): ?>
            <a class="btn btn-outline-primary btn-sm" href="<?= MODULE_URL ?>&page=editor&id=<?= (int) $doc['id'] ?>"><i class="bi bi-pencil me-1"></i>Editar</a>
        <?php endif; ?>
        <a class="btn btn-outline-secondary btn-sm" href="<?= MODULE_URL ?>&page=documents">Voltar</a>
    </div>
</div>

<div class="card">
    <div class="table-responsive">
        <table class="table table-hover align-middle mb-0">
            <thead><tr><th class="text-center">Versão</th><th>O que mudou</th><th>Layout / capa / fonte</th><th>Autor</th><th>Quando</th><th class="text-end"></th></tr></thead>
            <tbody>
            <?php foreach ($versions as $v): $isCurrent = (int) $v['version'] === (int) $doc['current_version']; ?>
                <tr class="<?= $isCurrent ? 'table-primary' : '' ?>">
                    <td class="text-center">
                        <span class="badge <?= $isCurrent ? 'text-bg-primary' : 'text-bg-light border' ?>">v<?= (int) $v['version'] ?></span>
                        <?= $isCurrent ? '<div class="small text-muted">atual</div>' : '' ?>
                    </td>
                    <td>
                        <div class="fw-semibold small"><?= core_e($v['title']) ?></div>
                        <div class="small text-muted"><?= core_e($v['note'] ?? '—') ?></div>
                    </td>
                    <td class="small text-muted">
                        <?= core_e($v['layout_name'] ?? 'Layout padrão') ?>
                        <?php if (!empty($v['cover_name'])): ?><br><i class="bi bi-file-earmark-break me-1"></i>capa: <?= core_e($v['cover_name']) ?><?php endif; ?>
                        <?php if (!empty($v['font_family']) || !empty($v['font_size'])): ?><br><i class="bi bi-fonts me-1"></i><?= core_e(trim(($v['font_family'] ?? '') . ' ' . ($v['font_size'] ?? ''))) ?><?php endif; ?>
                    </td>
                    <td class="small"><?= core_e($v['author'] ?? '—') ?></td>
                    <td class="small text-muted"><?= core_e(date('d/m/Y H:i', strtotime((string) $v['created_at']))) ?></td>
                    <td class="text-end text-nowrap">
                        <a class="btn btn-sm btn-outline-secondary" title="Visualizar esta versão" target="_blank"
                           href="<?= MODULE_URL ?>&page=view&id=<?= (int) $doc['id'] ?>&v=<?= (int) $v['version'] ?>">
                            <i class="bi bi-eye"></i>
                        </a>
                        <?php if (!$isCurrent && core_can('history.restore')): ?>
                            <form method="post" class="d-inline" onsubmit="return confirm('Restaurar a versão v<?= (int) $v['version'] ?>? O conteúdo atual será preservado no histórico.')">
                                <?= Csrf::field() ?>
                                <input type="hidden" name="action" value="restore">
                                <input type="hidden" name="id" value="<?= (int) $doc['id'] ?>">
                                <input type="hidden" name="version" value="<?= (int) $v['version'] ?>">
                                <button class="btn btn-sm btn-outline-warning" title="Restaurar"><i class="bi bi-arrow-counterclockwise"></i></button>
                            </form>
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
</div>
<?php
intra_view('Histórico do documento', (string) ob_get_clean(), 'documents');
