<?php

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

class PlatformAdmin extends Authenticatable
{
    use Notifiable;

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['id', 'name', 'email', 'password', 'status', 'platform_role_id', 'email_verified_at', 'last_login_at', 'failed_login_count', 'failed_login_window_started_at', 'locked_until', 'manual_blocked_at', 'manual_blocked_by', 'blocked_reason', 'deactivated_at'];

    protected $hidden = ['password', 'remember_token', 'totp_secret'];

    protected function casts(): array
    {
        return ['password' => 'hashed', 'email_verified_at' => 'datetime', 'last_login_at' => 'datetime', 'failed_login_window_started_at' => 'datetime', 'locked_until' => 'datetime', 'manual_blocked_at' => 'datetime', 'deactivated_at' => 'datetime', 'totp_enabled_at' => 'datetime', 'session_generation' => 'integer'];
    }

    public function role()
    {
        return $this->belongsTo(PlatformRole::class, 'platform_role_id');
    }

    public function hasPermission(string $permission): bool
    {
        return $this->role()->whereHas('permissions', fn ($query) => $query->where('code', $permission))->exists();
    }

    /**
     * Quem recebe os avisos de interesse e de candidatura ao beta.
     *
     * @return array<int, string>
     */
    public static function productInterestRecipients(): array
    {
        return self::query()
            ->where('status', 'ativo')
            ->whereNull('deactivated_at')
            ->whereHas('role.permissions', fn ($query) => $query->where('code', 'platform.product_interests.manage'))
            ->pluck('email')
            ->filter()
            ->unique()
            ->values()
            ->all();
    }

    public function isAvailableForLogin(): bool
    {
        return $this->status === 'ativo' && ! $this->manual_blocked_at && ! $this->deactivated_at && (! $this->locked_until || $this->locked_until->isPast());
    }
}
