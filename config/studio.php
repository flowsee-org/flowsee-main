<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Studio Superadmin Email
    |--------------------------------------------------------------------------
    |
    | The email address of the primary Studio superadmin. Studio management
    | endpoints only accept a session whose verified identity matches this
    | address. It is read from the environment so no address is hard-coded.
    |
    */

    'admin_email' => env('STUDIO_ADMIN_EMAIL', 'ceo@flowsee.local'),

    /*
    |--------------------------------------------------------------------------
    | Studio Base URL
    |--------------------------------------------------------------------------
    |
    | Base URL of the Studio application. Used to resolve the current Studio
    | session server-side. Override per environment (local, staging,
    | production) instead of editing the controllers.
    |
    */

    'base_url' => env('STUDIO_BASE_URL', 'https://studio.flowsee.ir'),

    /*
    |--------------------------------------------------------------------------
    | Studio App Identifier
    |--------------------------------------------------------------------------
    |
    | App ID segment used in Studio API routes (/api/apps/{app_id}/...).
    | Defaults to "studio" to match the production Studio client.
    |
    */

    'app_id' => env('STUDIO_APP_ID', 'studio'),

    /*
    |--------------------------------------------------------------------------
    | Studio Session Cache TTL (seconds)
    |--------------------------------------------------------------------------
    |
    | Short-lived cache for verified Studio identities so repeated management
    | requests avoid redundant server-to-server round-trips. Failed checks
    | (401/403/5xx) are never cached. Set to 0 to disable caching.
    |
    */

    'session_cache_ttl' => (int) env('STUDIO_SESSION_CACHE_TTL', 45),

];
