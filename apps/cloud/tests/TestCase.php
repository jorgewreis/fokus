<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    /**
     * The Backoffice shell markup plus the scripts it loads. The shell code left
     * the HTML so the Backoffice CSP can forbid inline script (REI-788).
     */
    protected function backofficeShellSource(): string
    {
        return implode("\n", array_map(fn (string $path): string => (string) file_get_contents(base_path($path)), [
            'public/backoffice/index.html',
            'public/backoffice/assets/js/backoffice-command-palette.js',
            'public/backoffice/assets/js/backoffice-shell.js',
            'public/backoffice/assets/js/backoffice-bootstrap.js',
        ]));
    }

    /**
     * One entry of the Backoffice page registry (backoffice-router.js), which is
     * the only list of pages: route, label, icon, group, permission and role
     * (REI-792 etapa 4a). Returns the entry's source line.
     */
    protected function backofficeRegistryEntry(string $pageId): string
    {
        $router = (string) file_get_contents(base_path('public/backoffice/assets/js/backoffice-router.js'));
        $this->assertSame(1, preg_match_all('/^\s*\{ id: "'.preg_quote($pageId, '/').'",[^\n]*\},?$/m', $router, $matches), "Página {$pageId} deve aparecer uma vez no registro.");

        return $matches[0][0];
    }

    protected function tearDown(): void
    {
        try {
            if ($this->app) {
                // Keep Redis-backed rate-limit state isolated between cases;
                // each test still exercises the shared store within its own flow.
                $this->app['cache']->flush();
            }
        } finally {
            parent::tearDown();
        }
    }
}
