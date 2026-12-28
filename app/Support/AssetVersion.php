<?php

namespace App\Support;

class AssetVersion
{
    /** @var array<string, string> */
    private static array $cache = [];

    /**
     * Content hash of a public asset, used as its cache-busting version.
     * It changes only when the file's bytes change, so a deploy that leaves an
     * asset untouched keeps the same URL and the browser's cached copy.
     */
    public static function hash(string $path): string
    {
        $path = ltrim($path, '/');

        if (isset(self::$cache[$path])) {
            return self::$cache[$path];
        }

        $full = public_path($path);
        $hash = is_file($full) ? substr((string) sha1_file($full), 0, 10) : '';

        if ($hash === '') {
            $hash = (string) @filemtime($full);
        }

        return self::$cache[$path] = $hash;
    }

    /** Full URL of a public asset with its content hash as ?v= */
    public static function url(string $path): string
    {
        return asset($path) . '?v=' . self::hash($path);
    }
}
