<?php
declare(strict_types=1);

const LANGUAGE_COOKIE = 'macrotracker_language';

function languageFile(string $language): string {
    return __DIR__ . '/../lang/' . $language . '.json';
}

function languageCatalog(string $language): array {
    static $catalogs = [];
    return $catalogs[$language] ??= json_decode(file_get_contents(languageFile($language)), true, 512, JSON_THROW_ON_ERROR);
}

function resolveLanguage(mixed $locale): ?string {
    if (!is_string($locale)) {
        return null;
    }
    $locale = strtolower(trim($locale));
    if (!preg_match('/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/D', $locale)) {
        return null;
    }
    $base = explode('-', $locale, 2)[0];
    if (is_file(languageFile($locale))) {
        return $locale;
    }
    return is_file(languageFile($base)) ? $base : null;
}

function languagePreference(): ?string {
    return resolveLanguage($_COOKIE[LANGUAGE_COOKIE] ?? null);
}

function appLanguage(): string {
    static $language;
    $browser = preg_split('/[,;]/', $_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '', 2)[0];
    return $language ??= languagePreference() ?? resolveLanguage($browser) ?? 'en';
}

function languageChoices(): array {
    $choices = [];
    foreach (glob(__DIR__ . '/../lang/*.json') ?: [] as $file) {
        $code = basename($file, '.json');
        if (resolveLanguage($code) === $code) {
            $choices[$code] = languageCatalog($code)['language_name'] ?? $code;
        }
    }
    return $choices;
}

function tr(string $key): string {
    return languageCatalog(appLanguage())[$key] ?? languageCatalog('en')[$key] ?? $key;
}

function htmlText(string $key): string {
    return htmlspecialchars(tr($key), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
