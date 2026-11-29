<?php
declare(strict_types=1);

$started = hrtime(true);
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');

function reportPhpTime(int $started): void {
    $milliseconds = (hrtime(true) - $started) / 1_000_000;
    header('Server-Timing: php;dur=' . number_format($milliseconds, 3, '.', ''));
}

if (($_GET['probe'] ?? '') === 'php') {
    header('Content-Type: text/plain; charset=utf-8');
    reportPhpTime($started);
    echo "OK\n";
    exit;
}

$nonce = base64_encode(random_bytes(18));
header('Content-Type: text/html; charset=utf-8');
header("Content-Security-Policy: default-src 'none'; script-src 'nonce-$nonce'; style-src 'nonce-$nonce'; connect-src 'self'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
reportPhpTime($started);
?>
<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>MacroTracker Ladezeit-Test</title>
  <link rel="icon" href="data:,">
  <style nonce="<?= $nonce ?>">
    :root { color-scheme: light dark; font: 1rem/1.5 system-ui, sans-serif; }
    body { max-width: 68rem; margin: 0 auto; padding: 1rem; }
    h1 { margin: 0; font-size: 1.55rem; }
    p { margin: .5rem 0 1rem; }
    label { display: grid; gap: .35rem; max-width: 33rem; }
    [hidden] { display: none !important; }
    input, button, textarea { font: inherit; padding: .5rem .65rem; }
    .controls { display: flex; flex-wrap: wrap; gap: .5rem; margin: .75rem 0; }
    .results { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { border-bottom: 1px solid GrayText; padding: .55rem; text-align: left; white-space: nowrap; }
    textarea { box-sizing: border-box; width: 100%; min-height: 10rem; }
  </style>
</head>
<body>
  <h1>MacroTracker Ladezeit-Test</h1>
  <p>Der erste Eintrag misst das Öffnen dieser Testseite. Die Messreihe vergleicht danach die HTTP-Antwortzeiten ohne Browsercache.</p>
  <label>Vergleichsseite auf derselben Domain (optional)
    <input id="comparison" type="text" placeholder="/andere-app/" spellcheck="false" autocapitalize="none">
  </label>
  <div class="controls">
    <button id="run" type="button">Messreihe starten</button>
    <button id="copy" type="button">Ergebnisse kopieren</button>
  </div>
  <p id="status" role="status"></p>
  <div class="results">
    <table aria-label="Ladezeiten">
      <thead><tr>
        <th>Messung</th><th>HTTP</th><th>Vor Anfrage</th><th>Antwortwartezeit</th><th>Download</th><th>Gesamt</th><th>PHP</th><th>Größe</th>
      </tr></thead>
      <tbody id="results"></tbody>
    </table>
  </div>
  <p id="connection"></p>
  <label id="manual-copy" hidden>Kopiertext
    <textarea id="copy-text" readonly></textarea>
  </label>

  <script nonce="<?= $nonce ?>">
    const rows = [];
    const testPage = 'speedtest.php';
    const table = document.querySelector('#results');
    const comparison = document.querySelector('#comparison');
    const run = document.querySelector('#run');
    const status = document.querySelector('#status');
    const connection = document.querySelector('#connection');
    const columns = [...document.querySelectorAll('th')].map((heading) => heading.textContent);
    const started = new Date().toLocaleString('de-DE', { timeZoneName: 'short' });
    let probeNumber = 0;

    const ms = (value) => Number.isFinite(value) ? Math.round(value) + ' ms' : '–';
    const delta = (timing, end, begin) => timing && timing[end] >= timing[begin] && timing[end] > 0
      ? timing[end] - timing[begin] : null;

    function addRow(label, responseStatus, timing, elapsed, bytes = null) {
      const php = timing?.serverTiming?.find(({ name }) => name === 'php')?.duration;
      const size = timing?.decodedBodySize || bytes;
      const values = [
        label, [responseStatus, timing?.nextHopProtocol].filter(Boolean).join(' ') || '–',
        ms(delta(timing, 'requestStart', 'startTime')),
        ms(delta(timing, 'responseStart', 'requestStart')),
        ms(delta(timing, 'responseEnd', 'responseStart')),
        ms(timing?.duration > 0 ? timing.duration : elapsed),
        php == null ? '–' : php.toFixed(2) + ' ms',
        size == null ? '–' : new Intl.NumberFormat('de-DE').format(size) + ' B',
      ];
      rows.push(values);
      const row = table.insertRow();
      for (const value of values) row.insertCell().textContent = value;
    }

    window.addEventListener('load', () => {
      const timing = performance.getEntriesByType('navigation')[0];
      addRow('Öffnen der Testseite', timing?.responseStatus || 200, timing, performance.now());
      if (timing) {
        const tls = timing.secureConnectionStart > 0 ? delta(timing, 'connectEnd', 'secureConnectionStart') : null;
        connection.textContent = 'Beim Öffnen: DNS ' + ms(delta(timing, 'domainLookupEnd', 'domainLookupStart')) +
          ', Verbindung inkl. TLS ' + ms(delta(timing, 'connectEnd', 'connectStart')) + ', davon TLS ' + ms(tls) + '.';
      }
    });

    async function measure(label, path, credentials) {
      const url = new URL(path, location.href);
      url.searchParams.set('_speed', performance.timeOrigin + '-' + ++probeNumber);
      const timer = new AbortController();
      const begin = performance.now();
      const limit = setTimeout(() => timer.abort(), 20000);
      try {
        const response = await fetch(url, { mode: 'same-origin', cache: 'no-store', credentials, signal: timer.signal });
        const bytes = (await response.arrayBuffer()).byteLength;
        const timing = performance.getEntriesByName(url.href, 'resource').pop();
        addRow(label, response.status, timing, performance.now() - begin, bytes);
        return response.status;
      } catch {
        addRow(label, timer.signal.aborted ? 'Timeout' : 'Fehler', null, performance.now() - begin);
        return null;
      } finally {
        clearTimeout(limit);
      }
    }

    run.addEventListener('click', async () => {
      let other = null;
      if (comparison.value.trim()) {
        try {
          other = new URL(comparison.value.trim(), location.href);
          if (other.origin !== location.origin || other.username || other.password) throw new Error();
          other.search = '';
          other.hash = '';
        } catch {
          status.textContent = 'Gib einen Pfad oder eine Adresse auf derselben Domain ein.';
          return;
        }
      }
      run.disabled = true;
      const probes = [
        ['Statische Datei', 'worker.js', 'omit'],
        ['Minimales PHP', testPage + '?probe=php', 'omit'],
        ['App-Startseite', './', 'omit'],
        ['Tagebuch-API', 'api.php?action=state', 'same-origin'],
      ];
      if (other) probes.push(['Vergleichsseite', other.href, 'omit']);
      let unsigned = false;
      for (let pass = 1; pass <= 3; pass++) {
        status.textContent = 'Messrunde ' + pass + ' von 3 …';
        for (const [label, path, credentials] of probes) {
          const code = await measure(pass + ' · ' + label, path, credentials);
          if (path === 'api.php?action=state' && code === 401) unsigned = true;
        }
      }
      status.textContent = 'Fertig.' + (unsigned ? ' HTTP 401 bei der Tagebuch-API bedeutet, dass in diesem Browser keine Anmeldung vorliegt.' : '');
      run.disabled = false;
    });

    document.querySelector('#copy').addEventListener('click', async () => {
      const report = ['MacroTracker Ladezeit-Test · ' + started, connection.textContent, columns.join(' | '),
        ...rows.map((values) => values.join(' | ')), status.textContent].filter(Boolean).join('\n');
      try {
        await navigator.clipboard.writeText(report);
        status.textContent = 'Ergebnisse kopiert.';
      } catch {
        const field = document.querySelector('#copy-text');
        field.value = report;
        document.querySelector('#manual-copy').hidden = false;
        field.focus();
        field.select();
        status.textContent = 'Kopiere den markierten Text.';
      }
    });
  </script>
</body>
</html>
