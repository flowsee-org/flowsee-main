<?php

namespace App\Support;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

class StudioAuthBridge
{
    public static function sessionUrl(): string
    {
        $baseUrl = rtrim((string) config('studio.base_url'), '/');
        $appId = rawurlencode((string) config('studio.app_id', 'studio'));

        return "{$baseUrl}/api/apps/{$appId}/entities/User/me";
    }

    /**
     * @param  list<string>  $requiredModules
     */
    public static function authorize(
        Request $request,
        array $requiredModules,
        string $forbiddenMessage = 'Studio superadmin access required.'
    ): ?JsonResponse {
        $resolved = self::resolveIdentity($request);
        if (isset($resolved['error'])) {
            return $resolved['error'];
        }

        $identity = $resolved['identity'];
        if (! self::isPrimarySuperadmin($identity) && ! self::hasAnyModuleAccess($identity, $requiredModules)) {
            return response()->json(['message' => $forbiddenMessage], 403);
        }

        return null;
    }

    /**
     * @return array{identity: array<string, mixed>}|array{error: JsonResponse}
     */
    public static function resolveIdentity(Request $request): array
    {
        $token = $request->bearerToken();
        if (! $token) {
            return ['error' => response()->json(['message' => 'Studio sign-in required.'], 401)];
        }

        $ttl = max(0, (int) config('studio.session_cache_ttl', 45));
        $cacheKey = 'studio_session:'.hash('sha256', $token);

        if ($ttl > 0) {
            $cached = Cache::get($cacheKey);
            if (is_array($cached)) {
                return ['identity' => $cached];
            }
        }

        // Verify the current Studio session server-side; never trust client-supplied roles.
        try {
            $identityResponse = Http::connectTimeout(3)
                ->timeout(6)
                ->acceptJson()
                ->withToken($token)
                ->get(self::sessionUrl());
        } catch (\Throwable $exception) {
            report($exception);

            return ['error' => response()->json(['message' => 'Could not verify Studio session.'], 503)];
        }

        if ($identityResponse->status() === 401 || $identityResponse->status() === 403) {
            return ['error' => response()->json(['message' => 'Studio session expired or invalid.'], 401)];
        }

        if (! $identityResponse->successful()) {
            return ['error' => response()->json(['message' => 'Could not verify Studio session.'], 503)];
        }

        $identity = $identityResponse->json();
        if (! is_array($identity)) {
            return ['error' => response()->json(['message' => 'Studio identity is invalid.'], 403)];
        }

        if ($ttl > 0) {
            Cache::put($cacheKey, $identity, $ttl);
        }

        return ['identity' => $identity];
    }

    /**
     * @param  array<string, mixed>  $identity
     */
    public static function isPrimarySuperadmin(array $identity): bool
    {
        $role = $identity['role'] ?? null;
        $email = is_string($identity['email'] ?? null) ? $identity['email'] : '';

        return $role === 'superadmin'
            && $email !== ''
            && mb_strtolower($email) === mb_strtolower((string) config('studio.admin_email'));
    }

    /**
     * @param  array<string, mixed>  $identity
     * @param  list<string>  $requiredModules
     */
    public static function hasAnyModuleAccess(array $identity, array $requiredModules): bool
    {
        $modules = is_array($identity['module_access'] ?? null) ? $identity['module_access'] : [];
        foreach ($requiredModules as $module) {
            if (in_array($module, $modules, true)) {
                return true;
            }
        }

        return false;
    }
}
