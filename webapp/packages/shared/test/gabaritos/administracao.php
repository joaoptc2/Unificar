<?php
/**
 * Gera o gabarito das regras puras de Conta e Administração
 * (administracao.php84.json), chamando o PHP de verdade:
 * Totp::provisioningUri, MailInbox::normalize e defaultPort, e as mesmas
 * expressões de MailConfig::save (C/admin_mail.php), de Administração >
 * Módulos e Configurações (C/admin.php:1080-1096, 1163-1167) e do diff da
 * ficha de permissões (C/admin.php:829-840). Uso, a partir de webapp/:
 *
 *   /opt/php84/bin/php packages/shared/test/gabaritos/administracao.php \
 *     > packages/shared/test/gabaritos/administracao.php84.json
 *   pnpm exec prettier --write packages/shared/test/gabaritos/administracao.php84.json
 */
$raiz = $argv[1] ?? dirname(__DIR__, 5);
require $raiz . '/core/src/Totp.php';
require $raiz . '/core/src/MailInbox.php';
require $raiz . '/core/src/MailConfig.php';
use Core\Totp; use Core\MailInbox; use Core\MailConfig;
$out = [];
foreach ([['JBSWY3DPEHPK3PXP','ana@example.com','Portal Corporativo'],
          ['ABCDEFGH','joão (teste)!@example.com',"Hospital São José's *"],
          ['ZZZZ','a+b~c@example.com','Org/Ação & Cia']] as [$s,$a,$i]) {
  $out['uri'][] = [$s,$a,$i, Totp::provisioningUri($s,$a,$i)];
}
$rm = new ReflectionMethod(MailInbox::class, 'normalize'); $rm->setAccessible(true);
$casos = ['', ' 1 ', '0', 'pop3', 'POP3', 'starttls', 'none', 'x', '0', '70000', '-5', '12abc', '1e2',
          'imap.example.com', ' host com espaço;rm ', '[::1]:993', "IN\r\nBOX", str_repeat('é', 150)];
foreach (array_keys(MailInbox::DEFAULTS) as $k) foreach ($casos as $c) $out['caixa'][] = [$k, $c, $rm->invoke(null, $k, $c)];
foreach ([['imap','ssl'],['imap','starttls'],['imap','none'],['pop3','ssl'],['pop3','starttls'],['pop3','none']] as [$p,$s])
  $out['porta'][] = [$p,$s,MailInbox::defaultPort($p,$s)];
// MailConfig::save, só a expressão de cada campo (sem Settings): o valor atual é 'atual@example.com'.
$enc = (new ReflectionClassConstant(MailConfig::class, 'ENCRYPTIONS'))->getValue();
$campos = ['enabled','host','port','encryption','user','from','from_name','reply_to','ehlo','timeout','fallback_mail'];
$valores = ['', '1', ' 0 ', '587', '0', '70000', 'abc', '25x', 'tls', 'ssl', 'TLS', 'auto', 'x@example.com',
            'invalido', "a\r\nb@example.com", ' smtp.example.com ', str_repeat('ç', 200), '99', '2'];
foreach ($campos as $key) foreach ($valores as $v) {
  $raw = MailConfig::clean($v);
  $value = match ($key) {
    'enabled' => $raw === '1' ? '1' : '0',
    'port' => (string) max(1, min(65535, (int) $raw ?: 587)),
    'timeout' => (string) max(3, min(60, (int) $raw ?: 15)),
    'encryption' => array_key_exists($raw, $enc) ? $raw : 'tls',
    'fallback_mail' => in_array($raw, ['auto','0','1'], true) ? $raw : 'auto',
    'from', 'reply_to' => $raw === '' || MailConfig::isEmail($raw) ? $raw : 'atual@example.com',
    default => mb_substr($raw, 0, 190),
  };
  $out['email'][] = [$key, $v, $value];
}
// Módulos (C/admin.php:1080-1096)
foreach ([['  Meu Rótulo  ', ' bi-house ', '12', true, false], ['', 'bi-X', '-3', false, true],
          [str_repeat('a', 120), 'bi-' . str_repeat('a', 51), '99999', false, false], ['x', 'fa-house', '7.9', true, true],
          ['ok', 'bi-a-1', '1e3', false, false]] as [$l,$i,$s,$a,$t]) {
  $label = trim($l); $icon = trim($i);
  $out['modulos'][] = [$l,$i,$s,$a,$t, ['active'=>$a?1:0, 'sort_order'=>max(0,min(9999,(int)$s)), 'show_in_topbar'=>$t?1:0,
    'label'=>$label !== '' ? mb_substr($label,0,100) : null, 'custom_icon'=>$icon !== '' && preg_match('/^bi-[a-z0-9-]{1,50}$/',$icon) ? $icon : null]];
}
// Configurações (C/admin.php:1163-1167)
foreach ([[' Hospital ', '0', '1', '5'], ['', 'abc', '500', '9999'], ['X', '7', '30', '0'], ['Y', '2.9', '1e1', '15x']] as [$o,$h,$pa,$pi]) {
  $out['geral'][] = [$o,$h,$pa,$pi, ['org_name'=>trim($o), 'default_hospital_id'=>(string) max(1,(int)$h),
    'notifications.poll_active'=>(string) max(2,min(120,(int)$pa)), 'notifications.poll_idle'=>(string) max(10,min(600,(int)$pi))]];
}
// Diff da ficha (C/admin.php:829-840)
$cenarios = [
  [['a.view','a.edit'], ['a.view','b.view'], ['a.view','a.edit']],
  [['a.view'], ['a.view'], ['a.view']],
  [['a.view','a.edit'], ['a.edit','c.x'], null],
  [['a.view','a.edit','b.view'], [], ['a.view','b.view']],
  [[], ['x.y','a.view'], ['a.view']],
  [['a.view'], ['a.view',''], ['','a.view']],
];
foreach ($cenarios as [$antes, $keys, $mostradas]) {
  $keys = array_values(array_filter($keys, fn($k) => $k !== ''));
  $res = $keys; $pula = false;
  if ($mostradas !== null) {
    $m = array_filter($mostradas, fn($k) => $k !== '');
    $marcou = array_diff($keys, $m); $desmarcou = array_diff($m, $keys);
    if (!$marcou && !$desmarcou) { $pula = true; }
    else $res = array_values(array_diff(array_unique([...$antes, ...$marcou]), $desmarcou));
  }
  $out['ficha'][] = [$antes, $keys, $mostradas, $pula ? null : $res];
}
echo json_encode($out, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
