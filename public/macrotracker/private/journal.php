<?php
declare(strict_types=1);

const NUTRIENTS = ['energy', 'fat', 'protein', 'carbs', 'sugar'];

function invalid(): never {
    throw new InvalidArgumentException(tr('invalid_journal'));
}
function identifier(mixed $value): string {
    if (!is_string($value) || !preg_match('/^[a-zA-Z0-9_-]{1,80}$/D', $value)) {
        invalid();
    }
    return $value;
}
function baseText(mixed $value, int $limit): string {
    if (!is_string($value) || trim($value) === '' || strlen($value) > $limit) {
        invalid();
    }
    return trim($value);
}
function amount(mixed $value): float {
    if ((!is_int($value) && !is_float($value)) || !is_finite((float)$value) || $value < 0 || $value > 10000000) {
        invalid();
    }
    return (float)$value;
}
function dateKey(mixed $value): string {
    if (!is_string($value) || !preg_match('/^\d{4}-\d{2}-\d{2}$/D', $value)) {
        invalid();
    }
    [$y, $m, $d] = array_map('intval', explode('-', $value));
    if (!checkdate($m, $d, $y)) {
        invalid();
    }
    return $value;
}
function nutrients(mixed $values): array {
    if (!is_array($values)) {
        invalid();
    }
    $result = [];
    foreach (NUTRIENTS as $key) {
        $value = $values[$key] ?? null;
        $result[$key] = $value === null ? null : amount($value);
    }
    return $result;
}
function foodIdentity(array $item): array {
    $unit = $item['unit'] ?? null;
    if (!in_array($unit, ['g', 'ml'], true)) {
        invalid();
    }
    $code = $item['code'] ?? null;
    if ($code !== null && (!is_string($code) || !preg_match('/^(\d{8}|\d{12,14})$/D', $code))) {
        invalid();
    }
    return [
        'name' => baseText($item['name'] ?? null, 400),
        'code' => $code,
        'source' => ($item['source'] ?? null) === 'bls' ? 'bls' : null,
        'unit' => $unit,
    ];
}
function food(array $item): array {
    return foodIdentity($item) + ['values' => nutrients($item['values'] ?? null)];
}
function collection(mixed $value, int $max): array {
    if (!is_array($value) || !array_is_list($value) || count($value) > $max) {
        invalid();
    }
    return $value;
}
function journal(array $body): array {
    $result = ['entries' => [], 'favorites' => [], 'imports' => [], 'recent' => [], 'amounts' => []];
    foreach (collection($body['entries'] ?? null, 30000) as $item) {
        if (!is_array($item) || !in_array($item['status'] ?? null, ['planned', 'actual'], true)) {
            invalid();
        }
        $result['entries'][] = food($item) + [
            'id' => identifier($item['id'] ?? null),
            'date' => dateKey($item['date'] ?? null),
            'status' => $item['status'],
            'amount' => amount($item['amount'] ?? null),
        ];
    }
    foreach (collection($body['favorites'] ?? null, 2000) as $item) {
        if (!is_array($item)) {
            invalid();
        }
        $result['favorites'][] = food($item) + [
            'id' => identifier($item['id'] ?? null),
            'amount' => amount($item['amount'] ?? null),
        ];
    }
    foreach (collection($body['imports'] ?? null, 15000) as $item) {
        if (!is_array($item)) {
            invalid();
        }
        $result['imports'][] = [
            'date' => dateKey($item['date'] ?? null),
            'values' => nutrients($item['values'] ?? null),
        ];
    }
    foreach (collection($body['recent'] ?? [], 20) as $item) {
        if (!is_array($item)) {
            invalid();
        }
        $result['recent'][] = food($item) + [
            'amount' => amount($item['amount'] ?? null),
        ];
    }
    foreach (collection($body['amounts'] ?? [], 30000) as $item) {
        if (!is_array($item)) {
            invalid();
        }
        $result['amounts'][] = foodIdentity($item) + ['amount' => amount($item['amount'] ?? null)];
    }
    return $result;
}
