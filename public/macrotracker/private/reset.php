<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/i18n.php';

if ($argc !== 2 || trim($argv[1]) === '') {
    fwrite(STDERR, tr('cli_reset_usage') . PHP_EOL);
    exit(1);
}

$db = database(settings());
$reset = $db->prepare('UPDATE accounts SET journal = ?, revision = revision + 1 WHERE name = ?');
$reset->execute([initialJournal(), $argv[1]]);

if ($reset->rowCount() === 0) {
    fwrite(STDERR, tr('cli_account_missing') . PHP_EOL);
    exit(1);
}

echo tr('cli_reset_complete') . PHP_EOL;
