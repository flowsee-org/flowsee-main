<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class CanonicalHost
{
    public function handle(Request $request, Closure $next): Response
    {
        $host = strtolower($request->getHost());
        $scheme = strtolower($request->getScheme());
        $forwarded = $request->header('X-Forwarded-Proto');
        if ($forwarded) {
            $scheme = strtolower(trim(explode(',', $forwarded)[0]));
        }

        if (in_array($host, ['flowsee.ir', 'www.flowsee.ir'], true) && ($host === 'www.flowsee.ir' || $scheme === 'http')) {
            return redirect()->away('https://flowsee.ir'.$request->getRequestUri(), 301);
        }

        return $next($request);
    }
}
