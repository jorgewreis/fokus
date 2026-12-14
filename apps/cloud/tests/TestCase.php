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
            'public/backoffice/assets/js/backoffice-shell.js',
            'public/backoffice/assets/js/backoffice-bootstrap.js',
        ]));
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
