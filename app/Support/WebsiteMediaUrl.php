<?php

namespace App\Support;

use Illuminate\Support\Facades\Storage;

class WebsiteMediaUrl
{
    /** Bundled cover used when a stored media file is missing. */
    private const FALLBACK_COVER = 'assets/flowsee-social.jpg';

    public static function dimensionsFor(?string $path, int $width = 1920, int $height = 1080): array
    {
        $key = ltrim((string) parse_url($path ?? '', PHP_URL_PATH), '/');

        return config('website-media.dimensions', [])[$key] ?? [$width, $height];
    }

    /** Resolve the bundled technology logos in old article HTML without rewriting editor content. */
    public static function localizeArticleImages(string $content): string
    {
        return preg_replace_callback('/(<img\b[^>]*\bsrc=["\'])(https:\/\/cdn\.simpleicons\.org\/[^"\']+)(["\'])/i',
            fn ($match) => $match[1].self::for($match[2]).$match[3], $content) ?? $content;
    }

    /** Use generated thumbnails only for known public covers; preserve other media URLs. */
    public static function previewFor(?string $path, int $width = 1120): string
    {
        $preview = self::previewBase($path);

        return $preview ? asset($preview.'-'.($width <= 640 ? 640 : 1120).'.webp') : self::for($path);
    }

    public static function previewSrcsetFor(?string $path): ?string
    {
        $preview = self::previewBase($path);

        return $preview ? asset($preview.'-640.webp').' 640w, '.asset($preview.'-1120.webp').' 1120w' : null;
    }

    private static function previewBase(?string $path): ?string
    {
        if (! $path) {
            return null;
        }

        if (preg_match('#^https?://#i', $path)) {
            $host = strtolower((string) parse_url($path, PHP_URL_HOST));
            if (! in_array($host, ['flowsee.ir', 'www.flowsee.ir'], true)) {
                return null;
            }
            $path = (string) parse_url($path, PHP_URL_PATH);
        }

        return config('website-media.previews', [])[ltrim($path, '/')] ?? null;
    }

    /** The public disk is only reachable on the web when public/storage points at it. */
    private static function publicDiskIsServed(): bool
    {
        return file_exists(public_path('storage'));
    }

    public static function for(?string $path): string
    {
        if (! $path) {
            return '';
        }

        if ($local = config('website-media.remote_media', [])[$path] ?? null) {
            return asset($local);
        }

        if (preg_match('#^https?://#i', $path)) {
            return $path;
        }

        $path = ltrim($path, '/');

        // Older portfolio art is committed in public/, while newly uploaded
        // content is stored on Laravel's public storage disk.
        if (str_starts_with($path, 'assets/') || preg_match('/^\d+\.jpg$/i', $path)) {
            return asset($path);
        }

        // An article keeps its own artwork even when the upload behind the row
        // is gone: the bundled cover is matched by the stored file name.
        $bundled = config('website-media.blog_covers', [])[pathinfo($path, PATHINFO_FILENAME)] ?? null;
        if ($bundled) {
            return asset($bundled);
        }

        // Uploaded media lives on the public disk, but a row can outlive its file
        // (an import, a wiped storage volume). Serving a 404 there breaks the
        // card and the share preview, so fall back to the bundled brand cover.
        if (! self::publicDiskIsServed() || ! Storage::disk('public')->exists($path)) {
            return asset(self::FALLBACK_COVER);
        }

        return Storage::disk('public')->url($path);
    }
}
