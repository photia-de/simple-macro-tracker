<?php
declare(strict_types=1);
require __DIR__ . '/private/i18n.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('Content-Language: ' . appLanguage());
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');

function send(int $status, array $data): never {
    http_response_code($status);
    echo json_encode($data, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

try {
    require __DIR__ . '/private/bootstrap.php';
    require __DIR__ . '/private/journal.php';
    require __DIR__ . '/private/sessions.php';
    $settings = settings();
    if (!$settings['development'] && (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS'] === 'off')) {
        send(403, ['message' => tr('use_https')]);
    }

    $action = $_GET['action'] ?? 'state';
    $post = $_SERVER['REQUEST_METHOD'] === 'POST';
    $body = [];
    if ($post) {
        if (($_SERVER['HTTP_X_MACROTRACKER'] ?? '') !== '1' ||
            !str_starts_with($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) {
            send(403, ['message' => tr('forbidden_request')]);
        }
        $raw = file_get_contents('php://input', false, null, 0, 8000001);
        if ($raw === false || strlen($raw) > 8000000) {
            send(413, ['message' => tr('request_too_large')]);
        }
        $body = json_decode($raw, true);
        if (!is_array($body)) {
            send(400, ['message' => tr('invalid_request')]);
        }
    }
    $cookieOptions = loginCookieOptions($settings['development']);
    $deviceToken = $_COOKIE[DEVICE_COOKIE] ?? null;
    $deviceHash = tokenHash($deviceToken);
    $now = time();

    if ($action === 'logout' && $post) {
        if ($deviceHash !== null) {
            revokeDeviceSession(database($settings), $deviceHash);
        }
        setLoginCookie(DEVICE_COOKIE, '', 1, $cookieOptions);
        openLegacySession($cookieOptions);
        clearLegacySession($cookieOptions);
        send(200, []);
    }

    if ($action === 'login' && $post) {
        $hash = tokenHash($body['secret'] ?? null);
        if ($hash === null) {
            send(401, ['message' => tr('invalid_access_link')]);
        }
        $db = database($settings);
        $query = $db->prepare('SELECT id FROM accounts WHERE secret_hash = ?');
        $query->execute([$hash]);
        $id = $query->fetchColumn();
        if ($id === false) {
            send(401, ['message' => tr('invalid_access_link')]);
        }
        $session = issueDeviceSession($db, $id, $hash, $now);
        if ($session === null) {
            send(401, ['message' => tr('invalid_access_link')]);
        }
        if ($deviceHash !== null) {
            revokeDeviceSession($db, $deviceHash);
        }
        setLoginCookie(DEVICE_COOKIE, $session['token'], $session['expires'], $cookieOptions);
        openLegacySession($cookieOptions);
        clearLegacySession($cookieOptions);
        send(200, []);
    }

    $columns = match (true) {
        $action !== 'state' => 'a.id, a.secret_hash',
        $post => 'a.id, a.secret_hash, a.revision',
        default => 'a.id, a.secret_hash, a.name, a.revision, a.journal',
    };
    $expired = tr('access_link_required');
    if ($deviceHash !== null) {
        $db = database($settings);
        $query = deviceSessionQuery($db, "SELECT $columns, s.expires_at FROM device_sessions s
            JOIN accounts a ON a.id = s.account_id AND a.secret_hash = s.account_hash
            WHERE s.token_hash = ? AND s.expires_at > ?", [$deviceHash, $now]);
        $account = $query?->fetch();
        if (!$account) {
            send(401, ['message' => $expired]);
        }
        $expires = renewDeviceSession($db, $deviceHash, (int)$account['expires_at'], $now);
        if (($action === 'state' && !$post) || $expires !== (int)$account['expires_at']) {
            setLoginCookie(DEVICE_COOKIE, $deviceToken, $expires, $cookieOptions);
        }
    } else {
        if (!openLegacySession($cookieOptions) || !isset($_SESSION['id'], $_SESSION['hash']) ||
            ($_SESSION['expires'] ?? 0) <= $now) {
            send(401, ['message' => $expired]);
        }
        $db = database($settings);
        $query = $db->prepare("SELECT $columns FROM accounts a WHERE a.id = ? AND a.secret_hash = ?");
        $query->execute([$_SESSION['id'], $_SESSION['hash']]);
        $account = $query->fetch();
        if (!$account) {
            send(401, ['message' => $expired]);
        }
        $session = issueDeviceSession($db, $account['id'], $account['secret_hash'], $now);
        if ($session === null) {
            send(401, ['message' => $expired]);
        }
        $deviceHash = $session['hash'];
        setLoginCookie(DEVICE_COOKIE, $session['token'], $session['expires'], $cookieOptions);
        clearLegacySession($cookieOptions);
    }

    if ($action === 'search' && !$post) {
        require __DIR__ . '/private/products.php';
        $language = explode('-', appLanguage(), 2)[0];
        send(200, ['products' => lookupProducts($_GET['q'] ?? '', $settings['product_user_agent'], $language)]);
    }
    if ($action !== 'state') {
        send(404, ['message' => tr('unknown_action')]);
    }
    $revision = (int)$account['revision'];
    if ($post) {
        if (($body['revision'] ?? null) !== $revision) {
            send(409, ['message' => tr('revision_conflict')]);
        }
        $next = journal(is_array($body['data'] ?? null) ? $body['data'] : []);
        $save = $db->prepare('UPDATE accounts SET journal = ?, revision = revision + 1
            WHERE id = ? AND revision = ? AND secret_hash = ?
            AND EXISTS (SELECT 1 FROM device_sessions WHERE token_hash = ? AND expires_at > ?)');
        $save->execute([json_encode($next, JSON_THROW_ON_ERROR), $account['id'], $revision, $account['secret_hash'], $deviceHash, time()]);
        if ($save->rowCount() !== 1) {
            send(409, ['message' => tr('revision_conflict')]);
        }
        send(200, ['revision' => $revision + 1]);
    }
    send(200, ['name' => $account['name'], 'revision' => $revision, 'data' => json_decode($account['journal'], true, 512, JSON_THROW_ON_ERROR)]);
} catch (InvalidArgumentException $error) {
    send(422, ['message' => $error->getMessage()]);
} catch (RuntimeException $error) {
    if ($error->getCode() === 429) {
        send(429, ['message' => tr('off_rate_limit')]);
    }
    if ($error->getCode() === 502) {
        error_log('MacroTracker: ' . $error->getMessage());
        send(502, ['message' => tr('off_unavailable')]);
    }
    error_log('MacroTracker: ' . get_class($error));
    send(500, ['message' => tr('server_error')]);
} catch (Throwable $error) {
    error_log('MacroTracker: ' . get_class($error));
    send(500, ['message' => tr('server_error')]);
}
