<?php
declare(strict_types=1);

function foldFoodName(string $value): string {
    $value = strtolower(strtr($value, ['Ä' => 'ä', 'Ö' => 'ö', 'Ü' => 'ü', 'ẞ' => 'ß']));
    return trim(preg_replace('/[^\p{L}\p{N}]+/u', ' ', $value) ?? '');
}

function searchBls(string $query): array {
    $query = foldFoodName($query);
    if ($query === '') {
        return [];
    }

    $file = __DIR__ . '/bls-4.0.json.gz';
    if (!is_readable($file)) {
        return [];
    }
    $names = ['zwiebel' => 'speisezwiebel roh'];
    $target = $names[$query] ?? $query;
    $terms = explode(' ', $query);
    $prefix = $query . ' ';
    $rows = json_decode(gzdecode(file_get_contents($file)), true, 512, JSON_THROW_ON_ERROR);
    $matches = [];

    foreach ($rows as $row) {
        $key = foldFoodName($row[0]);
        foreach ($terms as $term) {
            if (!str_contains($key, $term)) {
                continue 2;
            }
        }
        // Exact names first, followed by standalone terms and shorter names.
        $score = $key === $target ? 30 : (str_starts_with($key, $prefix) ? 20 : 10);
        if (str_ends_with($key, ' roh')) {
            $score += 2;
        }
        $matches[] = ['score' => $score, 'length' => strlen($row[0]), 'row' => $row];
    }

    usort($matches, static fn (array $a, array $b): int =>
        $b['score'] <=> $a['score'] ?: $a['length'] <=> $b['length']);
    return array_map(static function (array $match): array {
        [$name, $energy, $fat, $protein, $carbs, $sugar] = $match['row'];
        return [
            'name' => $name,
            'source' => 'bls',
            'unit' => 'g',
            'values' => compact('energy', 'fat', 'protein', 'carbs', 'sugar'),
        ];
    }, array_slice($matches, 0, 6));
}
