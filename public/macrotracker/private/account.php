<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require __DIR__ . '/bootstrap.php';
require __DIR__ . '/i18n.php';

$settings = settings();
[$command, $name] = array_pad(array_slice($argv, 1), 2, null);
if (!in_array($command, ['new', 'rotate'], true) || !$name || strlen($name) > 100) {
    fwrite(STDERR, tr('cli_account_usage') . PHP_EOL);
    exit(1);
}
$url = publicUrl($settings);
if ($url === null) {
    fwrite(STDERR, tr('cli_invalid_public_url') . PHP_EOL);
    exit(1);
}
if (str_starts_with($settings['dsn'], 'sqlite:')) {
    $directory = dirname(substr($settings['dsn'], strlen('sqlite:')));
    if (!is_dir($directory) && !mkdir($directory, 0700, true)) {
        throw new RuntimeException(tr('cli_database_directory'));
    }
    umask(0077);
}
$db = database($settings);
$db->exec('CREATE TABLE IF NOT EXISTS accounts (
    id CHAR(32) PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    secret_hash CHAR(64) NOT NULL UNIQUE,
    revision INTEGER NOT NULL DEFAULT 0,
    journal LONGTEXT NOT NULL
)');
$secret = token();
$hash = hash('sha256', $secret);
if ($command === 'new') {
    $db->prepare('INSERT INTO accounts (id, name, secret_hash, journal) VALUES (?, ?, ?, ?)')
        ->execute([bin2hex(random_bytes(16)), $name, $hash, initialJournal()]);
} else {
    $query = $db->prepare('UPDATE accounts SET secret_hash = ? WHERE name = ?');
    $query->execute([$hash, $name]);
    if ($query->rowCount() !== 1) {
        fwrite(STDERR, tr('cli_account_missing') . PHP_EOL);
        exit(1);
    }
}
echo $url . '#zugang=' . $secret . PHP_EOL;
