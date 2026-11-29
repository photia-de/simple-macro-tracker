<?php
declare(strict_types=1);
require __DIR__ . '/private/i18n.php';

const APP_VERSION = '0.1.0';

header('Content-Language: ' . appLanguage());
header('Vary: Accept-Language, Cookie');
$scriptNonce = base64_encode(random_bytes(18));
header("Cache-Control: no-cache");
header("Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-$scriptNonce'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');

function assetUrl(string $path): string {
    $file = __DIR__ . '/' . $path;
    if (!is_file($file) || !is_readable($file)) {
        return './' . $path;
    }
    $day = gmdate('Ymd', filemtime($file));
    $hash = substr(hash_file('sha256', $file), 0, 12);
    return './' . $path . '?v=' . $day . '-' . $hash;
}

$imports = [];
foreach (['i18n.js', 'model.js', 'health.js', 'scanner.js', 'vendor/fflate.min.js', 'vendor/zxing-browser.min.js'] as $module) {
    $imports['./' . $module] = assetUrl($module);
}
$iconSprite = assetUrl('vendor/icons.svg');
$appIcon = assetUrl('icon.svg');
$languageData = [
    'preference' => languagePreference(),
    'cookie' => LANGUAGE_COOKIE,
    'choices' => languageChoices(),
    'strings' => array_replace(languageCatalog('en'), languageCatalog(appLanguage())),
];
?>
<!doctype html>
<html lang="<?= appLanguage() ?>">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#f5f6fa">
  <script nonce="<?= $scriptNonce ?>">
    try {
      if (localStorage.getItem('macrotracker.theme') === 'dark') {
        document.documentElement.dataset.theme = 'dark';
      }
    } catch {}
  </script>
  <title>MacroTracker</title>
  <link rel="icon" href="<?= $appIcon ?>" type="image/svg+xml">
  <link rel="apple-touch-icon" href="<?= assetUrl('icon-192.png') ?>">
  <link rel="manifest" href="<?= assetUrl('manifest.webmanifest') ?>">
  <link rel="stylesheet" href="<?= assetUrl('style.css') ?>">
  <script type="importmap" nonce="<?= $scriptNonce ?>"><?= json_encode(['imports' => $imports], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES) ?></script>
  <link rel="modulepreload" href="<?= $imports['./i18n.js'] ?>">
  <link rel="modulepreload" href="<?= $imports['./model.js'] ?>">
  <script type="application/json" id="language-data" nonce="<?= $scriptNonce ?>"><?= json_encode($languageData, JSON_THROW_ON_ERROR | JSON_HEX_TAG) ?></script>
  <script type="module" src="<?= assetUrl('app.js') ?>"></script>
</head>
<body data-icon-sprite="<?= $iconSprite ?>" data-app-version="<?= APP_VERSION ?>">
<header class="site-header">
  <div class="site-bar">
    <a class="brand" href="./" aria-label="<?= htmlText('home') ?>"><img class="brand-icon" src="<?= $appIcon ?>" width="32" height="32" alt=""><span>MacroTracker</span></a>
    <div class="profile" hidden><strong id="profile-name"></strong><button id="logout" type="button"><?= htmlText('sign_out') ?></button></div>
  </div>
  <nav class="nav" aria-label="<?= htmlText('main_navigation') ?>" hidden>
    <button type="button" data-view="diary"><svg class="icon" aria-hidden="true"><use href="<?= $iconSprite ?>#book-open"></use></svg><?= htmlText('diary') ?></button>
    <button type="button" data-view="week"><svg class="icon" aria-hidden="true"><use href="<?= $iconSprite ?>#chart-no-axes-column-increasing"></use></svg><?= htmlText('week') ?></button>
    <button type="button" data-view="favorites"><svg class="icon" aria-hidden="true"><use href="<?= $iconSprite ?>#star"></use></svg><?= htmlText('favorites') ?></button>
    <button type="button" data-view="settings"><svg class="icon" aria-hidden="true"><use href="<?= $iconSprite ?>#settings"></use></svg><?= htmlText('settings') ?></button>
  </nav>
</header>
  <main id="main" aria-live="off">
    <section class="login panel" id="login" hidden>
      <div class="empty-icon"><svg class="icon" aria-hidden="true"><use href="<?= $iconSprite ?>#lock-keyhole"></use></svg></div>
      <h1><?= htmlText('open_app') ?></h1>
      <p><?= htmlText('login_help') ?></p>
      <form class="form login-form" id="login-form" method="post">
        <label><?= htmlText('access_link') ?>
          <input name="access" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="2048" required>
        </label>
        <button class="button primary" type="submit"><?= htmlText('sign_in') ?></button>
      </form>
      <p id="login-status" role="status"></p>
    </section>
    <div id="app" hidden></div>
    <p id="notice" role="status" hidden></p>
  </main>
<dialog id="dialog" aria-labelledby="dialog-title">
  <div class="dialog-inner"><div class="dialog-head"><h2 id="dialog-title"></h2><div class="dialog-toolbar"><div id="dialog-tools" class="dialog-toolbar"></div><button type="button" class="icon-button" id="close-dialog" aria-label="<?= htmlText('close') ?>"><svg class="icon" aria-hidden="true"><use href="<?= $iconSprite ?>#x"></use></svg></button></div></div><div id="dialog-content"></div></div>
</dialog>
</body>
</html>
