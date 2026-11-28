<?php
declare(strict_types=1);

function settings(): array {
    $defaults = [
        'dsn' => 'sqlite:' . __DIR__ . '/var/macrotracker.sqlite',
        'db_user' => null,
        'db_password' => null,
        'development' => false,
        'public_url' => '',
    ];
    $local = __DIR__ . '/config.php';
    $settings = array_replace($defaults, is_file($local) ? require $local : []);
    $url = publicUrl($settings);
    $settings['product_user_agent'] ??= $url === null ? 'MacroTracker/0.1' : 'MacroTracker/0.1 (' . $url . ')';
    return $settings;
}

function publicUrl(array $settings): ?string {
    $url = $settings['public_url'] ?? '';
    if (!is_string($url) || !filter_var($url, FILTER_VALIDATE_URL)) {
        return null;
    }
    $parts = parse_url($url);
    if (!in_array($parts['scheme'] ?? '', $settings['development'] ? ['https', 'http'] : ['https'], true) ||
        isset($parts['query']) || isset($parts['fragment']) || isset($parts['user']) || isset($parts['pass'])) {
        return null;
    }
    return rtrim($url, '/') . '/';
}

function database(array $settings): PDO {
    return new PDO($settings['dsn'], $settings['db_user'], $settings['db_password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
}

function initialJournal(): string {
    return '{"entries":[],"favorites":[],"imports":[]}';
}

function token(): string {
    return bin2hex(random_bytes(32));
}
