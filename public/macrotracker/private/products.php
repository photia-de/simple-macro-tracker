<?php
declare(strict_types=1);

require_once __DIR__ . '/bls.php';

function foodFactsRequest(string $url, string $userAgent): CurlHandle {
    $request = curl_init($url);
    curl_setopt_array($request, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 4,
        CURLOPT_TIMEOUT => 9,
        CURLOPT_ACCEPT_ENCODING => '',
        CURLOPT_USERAGENT => $userAgent,
        CURLOPT_HTTPHEADER => ['Accept: application/json'],
    ]);
    return $request;
}

function foodFactsResponse(CurlHandle $request, mixed $payload, bool $allowMissing = false): ?array {
    $status = curl_getinfo($request, CURLINFO_RESPONSE_CODE);
    if ($allowMissing && $status === 404) {
        return null;
    }
    if ($status === 429) {
        throw new RuntimeException('Open Food Facts rate limit', 429);
    }
    $data = $status === 200 && is_string($payload) ? json_decode($payload, true) : null;
    if (!is_array($data)) {
        throw new RuntimeException('Open Food Facts HTTP ' . $status . ' cURL ' . curl_errno($request), 502);
    }
    return $data;
}

function productRequest(string $code, string $userAgent, string $language): CurlHandle {
    $fields = "code,product_name_$language,product_name,brands,product_quantity_unit,nutriments";
    return foodFactsRequest('https://world.openfoodfacts.org/api/v2/product/' . $code . '.json?fields=' . $fields, $userAgent);
}

function productDetails(?array $response, string $code, string $language): ?array {
    $product = $response['product'] ?? null;
    if (!is_array($product)) {
        return null;
    }
    $nutrition = $product['nutriments'] ?? [];
    $numbers = [
        'energy' => $nutrition['energy-kcal_100g'] ?? (isset($nutrition['energy-kj_100g']) && is_numeric($nutrition['energy-kj_100g']) ? $nutrition['energy-kj_100g'] / 4.184 : null),
        'fat' => $nutrition['fat_100g'] ?? null,
        'protein' => $nutrition['proteins_100g'] ?? null,
        'carbs' => $nutrition['carbohydrates_100g'] ?? null,
        'sugar' => $nutrition['sugars_100g'] ?? null,
    ];
    $values = array_map(static fn ($value) => is_numeric($value) && (float)$value >= 0 && (float)$value <= 1000000 ? (float)$value : null, $numbers);
    $known = array_filter($values, static fn ($value) => $value !== null);
    if (count($known) < count($values) && !array_filter($known, static fn ($value) => $value > 0)) {
        return null;
    }
    return [
        'code' => $code,
        'name' => trim($product['product_name_' . $language] ?? '') ?: (trim($product['product_name'] ?? '') ?: 'Barcode ' . $code),
        'detail' => trim($product['brands'] ?? ''),
        'unit' => ($product['product_quantity_unit'] ?? '') === 'ml' ? 'ml' : 'g',
        'values' => $values,
    ];
}

function searchProductNames(string $term, string $userAgent, string $language, bool $germany = false): array {
    $expression = $term . ' states:"en:nutrition-facts-completed"' . ($germany ? ' countries:"en:germany"' : '');
    $params = http_build_query([
        'q' => $expression, 'langs' => $language, 'page_size' => 12,
        'fields' => "code,product_name_$language,product_name,brands,states",
    ], '', '&', PHP_QUERY_RFC3986);
    $request = foodFactsRequest('https://search.openfoodfacts.org/search?' . $params, $userAgent);
    $data = foodFactsResponse($request, curl_exec($request));
    $products = [];
    foreach ($data['hits'] ?? [] as $hit) {
        $code = $hit['code'] ?? '';
        $name = trim($hit['product_name_' . $language] ?? '') ?: trim($hit['product_name'] ?? '');
        if (!preg_match('/^(\d{8}|\d{12,14})$/D', $code) || $name === '' ||
            !in_array('en:nutrition-facts-completed', $hit['states'] ?? [], true)) {
            continue;
        }
        $brands = array_map(static fn (string $brand): string => preg_replace('/^xx:/', '', $brand), $hit['brands'] ?? []);
        $products[$code] = ['code' => $code, 'name' => $name, 'detail' => implode(', ', $brands), 'needsDetails' => true];
    }
    return array_values($products);
}

function lookupProducts(mixed $term, string $userAgent, string $language): array {
    $term = baseText($term, 200);
    if (preg_match('/^(\d{8}|\d{12,14})$/D', $term)) {
        $request = productRequest($term, $userAgent, $language);
        $product = productDetails(foodFactsResponse($request, curl_exec($request), true), $term, $language);
        return $product === null ? [] : [$product];
    }
    $query = trim(preg_replace('/[^\p{L}\p{N}\s]+/u', ' ', $term) ?? '');
    if ($query === '') {
        return [];
    }
    $basic = searchBls($query);
    try {
        $brands = $language === 'de' ? searchProductNames($query, $userAgent, $language, true) : [];
        $brands = $brands ?: searchProductNames($query, $userAgent, $language);
    } catch (RuntimeException $error) {
        if (!$basic || !in_array($error->getCode(), [429, 502], true)) {
            throw $error;
        }
        error_log('MacroTracker: ' . $error->getMessage());
        return $basic;
    }
    return [...$basic, ...$brands];
}
