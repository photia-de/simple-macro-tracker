<?php
declare(strict_types=1);

const DEVICE_COOKIE = 'macrotracker_device';
const LEGACY_COOKIE = 'macrotracker';
const DEVICE_LIFETIME = 365 * 86400;
const DEVICE_RENEW_AFTER = 7 * 86400;

function loginCookieOptions(bool $development): array {
    return [
        'path' => rtrim(dirname($_SERVER['SCRIPT_NAME']), '/') . '/',
        'secure' => !$development,
        'httponly' => true,
        'samesite' => 'Strict',
    ];
}

function setLoginCookie(string $name, string $value, int $expires, array $options): void {
    setcookie($name, $value, $options + ['expires' => $expires]);
}

function tokenHash(mixed $value): ?string {
    return is_string($value) && preg_match('/^[0-9a-f]{64}$/D', $value) ? hash('sha256', $value) : null;
}

function deviceSessionQuery(PDO $db, string $sql, array $params): ?PDOStatement {
    try {
        $query = $db->prepare($sql);
        $query->execute($params);
        return $query;
    } catch (PDOException $error) {
        // A stale cookie can outlive a database restored from before this table existed.
        if (($error->errorInfo[0] ?? null) === '42S02' ||
            str_contains($error->getMessage(), 'no such table: device_sessions')) {
            return null;
        }
        throw $error;
    }
}

function issueDeviceSession(PDO $db, string $id, string $accountHash, int $now): ?array {
    $db->exec('CREATE TABLE IF NOT EXISTS device_sessions (
        token_hash CHAR(64) PRIMARY KEY,
        account_id CHAR(32) NOT NULL,
        account_hash CHAR(64) NOT NULL,
        expires_at BIGINT NOT NULL
    )');
    $db->prepare('DELETE FROM device_sessions WHERE expires_at <= ?')->execute([$now]);

    $token = token();
    $hash = hash('sha256', $token);
    $expires = $now + DEVICE_LIFETIME;
    $insert = $db->prepare('INSERT INTO device_sessions (token_hash, account_id, account_hash, expires_at)
        SELECT ?, id, secret_hash, ? FROM accounts WHERE id = ? AND secret_hash = ?');
    $insert->execute([$hash, $expires, $id, $accountHash]);
    return $insert->rowCount() === 1 ? ['token' => $token, 'hash' => $hash, 'expires' => $expires] : null;
}

function revokeDeviceSession(PDO $db, string $hash): void {
    deviceSessionQuery($db, 'DELETE FROM device_sessions WHERE token_hash = ?', [$hash]);
}

function renewDeviceSession(PDO $db, string $hash, int $expires, int $now): int {
    if ($expires > $now + DEVICE_LIFETIME - DEVICE_RENEW_AFTER) {
        return $expires;
    }
    $renewed = $now + DEVICE_LIFETIME;
    $query = $db->prepare('UPDATE device_sessions SET expires_at = ?
        WHERE token_hash = ? AND expires_at = ? AND expires_at > ?');
    $query->execute([$renewed, $hash, $expires, $now]);
    return $query->rowCount() === 1 ? $renewed : $expires;
}

function openLegacySession(array $options): bool {
    if (!isset($_COOKIE[LEGACY_COOKIE])) {
        return false;
    }
    session_name(LEGACY_COOKIE);
    session_set_cookie_params($options + ['lifetime' => 30 * 86400]);
    return session_start([
        'use_strict_mode' => 1,
        'use_only_cookies' => 1,
        'cache_limiter' => '',
        'gc_probability' => 0,
    ]);
}

function clearLegacySession(array $options): void {
    if (session_status() === PHP_SESSION_ACTIVE) {
        $_SESSION = [];
        session_destroy();
    }
    if (isset($_COOKIE[LEGACY_COOKIE])) {
        setLoginCookie(LEGACY_COOKIE, '', 1, $options);
    }
}
