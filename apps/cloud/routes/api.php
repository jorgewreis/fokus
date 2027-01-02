<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BackofficeController;
use App\Http\Controllers\Api\BillingQueueController;
use App\Http\Controllers\Api\CatalogReviewController;
use App\Http\Controllers\Api\CompanyIdempotencyController;
use App\Http\Controllers\Api\CompanyUserController;
use App\Http\Controllers\Api\LawAccessController;
use App\Http\Controllers\Api\LawAccessReviewController;
use App\Http\Controllers\Api\LawAdministrativeProcessController;
use App\Http\Controllers\Api\LawBetaApplicationController;
use App\Http\Controllers\Api\LawCaseController;
use App\Http\Controllers\Api\LawCompanyProfileController;
use App\Http\Controllers\Api\LawContactController;
use App\Http\Controllers\Api\LawHearingController;
use App\Http\Controllers\Api\LawMessageCreditController;
use App\Http\Controllers\Api\LawNoticeController;
use App\Http\Controllers\Api\LawNotificationController;
use App\Http\Controllers\Api\LawServiceCreditController;
use App\Http\Controllers\Api\LawServiceDatajudController;
use App\Http\Controllers\Api\LawServicePeopleController;
use App\Http\Controllers\Api\LawServiceSuggestionController;
use App\Http\Controllers\Api\LawServiceUnitController;
use App\Http\Controllers\Api\LawShellController;
use App\Http\Controllers\Api\LawSubscriptionController;
use App\Http\Controllers\Api\LawSuggestionController;
use App\Http\Controllers\Api\LawTaskController;
use App\Http\Controllers\Api\LawUnitController;
use App\Http\Controllers\Api\LawUnitLinkController;
use App\Http\Controllers\Api\LeadShellController;
use App\Http\Controllers\Api\PlatformAdminController;
use App\Http\Controllers\Api\PlatformAuditTrailController;
use App\Http\Controllers\Api\PlatformAuthController;
use App\Http\Controllers\Api\PlatformHealthController;
use App\Http\Controllers\Api\PlatformSupportController;
use App\Http\Controllers\Api\PlatformSupportTicketController;
use App\Http\Controllers\Api\PlatformUserDirectoryController;
use App\Http\Controllers\Api\ProductInterestBackofficeController;
use App\Http\Controllers\Api\ProductInterestController;
use App\Http\Controllers\Api\SubscriptionController;
use App\Http\Controllers\Api\TodayController;
use App\Http\Controllers\Api\UsageSnapshotController;
use App\Http\Controllers\Api\VoucherCodeBatchController;
use App\Http\Controllers\MfaRecoveryController;
use App\Http\Controllers\OidcController;
use App\Http\Middleware\EnsureCompanyContext;
use App\Http\Middleware\EnsureLawAdministrativeProcessContext;
use App\Http\Middleware\EnsureLawCaseContext;
use App\Http\Middleware\EnsurePlatformAdmin;
use App\Http\Middleware\EnsurePlatformPermission;
use App\Http\Middleware\EnsurePlatformSuperadmin;
use App\Http\Middleware\EnsureSubscriptionViewer;
use App\Http\Middleware\LawCaseTransaction;
use App\Http\Middleware\RejectCompanyIdempotencyEndpoints;
use App\Http\Middleware\RejectUnimplementedCompanyIdempotency;
use App\Http\Middleware\RequireApiCsrfToken;
use App\Http\Middleware\VerifyLawServiceSignature;
use Illuminate\Support\Facades\Route;

Route::get('/oauth/jwks.json', [OidcController::class, 'jwks'])->middleware('throttle:60,1,oidc-jwks');
Route::post('/oauth/token', [OidcController::class, 'token'])
    // Server-side token exchange uses PKCE and a single-use code; browser APIs keep CSRF.
    ->withoutMiddleware(RequireApiCsrfToken::class)
    ->middleware('throttle:10,1,oidc-token');

// Chamadas de serviço do law-api (REI-728): sem sessão nem CSRF, autenticadas só pela assinatura HMAC.
Route::prefix('internal/law/people')
    ->withoutMiddleware(RequireApiCsrfToken::class)
    ->middleware([VerifyLawServiceSignature::class, 'throttle:30,1,law-service-people'])
    ->group(function () {
        Route::post('/registrations', [LawServicePeopleController::class, 'register']);
        Route::post('/invitations', [LawServicePeopleController::class, 'invite']);
    });

Route::post('/internal/law/units/profile', [LawServiceUnitController::class, 'update'])
    ->withoutMiddleware(RequireApiCsrfToken::class)
    ->middleware([VerifyLawServiceSignature::class, 'throttle:30,1,law-service-units']);

Route::post('/internal/law/datajud/search', [LawServiceDatajudController::class, 'search'])
    ->withoutMiddleware(RequireApiCsrfToken::class)
    ->middleware([VerifyLawServiceSignature::class, 'throttle:60,1,law-service-datajud']);

// Compra de créditos do WhatsApp pelo Law. Os pedidos de todas as unidades chegam do mesmo servidor.
Route::prefix('internal/law/message-credits')
    ->withoutMiddleware(RequireApiCsrfToken::class)
    ->middleware([VerifyLawServiceSignature::class, 'throttle:120,1,law-service-credits'])
    ->group(function () {
        Route::post('/sales', [LawServiceCreditController::class, 'show']);
        Route::post('/orders', [LawServiceCreditController::class, 'buy']);
        Route::post('/refunds', [LawServiceCreditController::class, 'refund']);
        Route::post('/pack', [LawServiceCreditController::class, 'pack']);
    });

// Sugestões de quem usa o Law. As consultas de todas as pessoas chegam do mesmo servidor, daí o limite maior.
Route::prefix('internal/law/suggestions')
    ->withoutMiddleware(RequireApiCsrfToken::class)
    ->middleware([VerifyLawServiceSignature::class, 'throttle:300,1,law-service-suggestions'])
    ->group(function () {
        Route::post('/list', [LawServiceSuggestionController::class, 'index']);
        Route::post('/create', [LawServiceSuggestionController::class, 'store']);
        Route::post('/vote', [LawServiceSuggestionController::class, 'vote']);
        Route::post('/checkin', [LawServiceSuggestionController::class, 'checkin']);
        Route::post('/sync', [LawServiceSuggestionController::class, 'sync']);
    });

Route::post('/auth/register-company', [AuthController::class, 'registerCompany'])->middleware('throttle:5,10,customer-registration');
Route::get('/auth/login-companies', [AuthController::class, 'loginCompanies'])->middleware('throttle:30,1,customer-login-companies');
Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:5,1,customer-login');
Route::post('/auth/logout', [AuthController::class, 'logout'])->middleware('auth');
Route::post('/auth/verify-email', [AuthController::class, 'verifyEmail'])->middleware('throttle:10,1,customer-email-verification');
Route::post('/auth/request-password-reset', [AuthController::class, 'requestPasswordReset'])->middleware('throttle:5,10,customer-password-reset');
Route::post('/auth/set-password', [AuthController::class, 'setPassword'])->middleware('throttle:10,1,customer-password-setting');
Route::post('/auth/accept-membership', [AuthController::class, 'acceptMembership'])->middleware('throttle:10,1,customer-membership');
Route::post('/auth/accept-admin-transfer', [AuthController::class, 'acceptAdminTransfer'])->middleware('throttle:10,1,customer-admin-transfer');
Route::post('/auth/decline-admin-transfer', [AuthController::class, 'declineAdminTransfer'])->middleware('throttle:10,1,customer-admin-transfer');
Route::get('/auth/preview-membership', [AuthController::class, 'previewMembership'])->middleware('throttle:10,1,customer-membership-preview');
Route::get('/auth/preview-admin-transfer', [AuthController::class, 'previewAdminTransfer'])->middleware('throttle:10,1,customer-transfer-preview');
Route::post('/webhooks/mercado-pago', [SubscriptionController::class, 'webhook'])->middleware('throttle:mercado-pago-webhook');
Route::post('/integrations/usage', [UsageSnapshotController::class, 'store'])->middleware('throttle:60,1,usage-ingestion');
Route::get('/catalog/{product}', [SubscriptionController::class, 'publicCatalog']);
Route::post('/catalog/{product}/quote', [SubscriptionController::class, 'publicQuote'])->where('product', 'law|fokus-law|lead|fokus-lead')->middleware('throttle:30,1,public-catalog-quote');
Route::get('/analytics/config', fn () => response()->json(['measurement_id' => config('services.ga4.measurement_id')]))->middleware('throttle:30,1,analytics-config');
Route::post('/product-interests', [ProductInterestController::class, 'store'])->middleware('throttle:5,10,product-interest');
Route::post('/law/beta-applications', [LawBetaApplicationController::class, 'store'])->middleware('throttle:5,10,law-beta-application');

Route::prefix('backoffice/auth')->group(function () {
    Route::post('/login', [PlatformAuthController::class, 'login'])->middleware('throttle:5,1,platform-login');
    Route::post('/verify-mfa', [PlatformAuthController::class, 'verifyMfa'])->middleware('throttle:5,1,platform-mfa');
    Route::post('/mfa-reset/request', [PlatformAuthController::class, 'requestMfaReset'])->middleware('throttle:3,10,platform-mfa-reset-request');
    Route::post('/mfa-reset/confirm', [PlatformAuthController::class, 'confirmMfaReset'])->middleware('throttle:5,1,platform-mfa-reset-confirm');
    Route::post('/activate-invitation', [PlatformAuthController::class, 'activateInvitation'])->middleware('throttle:5,1,platform-invitation');
    Route::post('/confirm-email-change', [PlatformAdminController::class, 'confirmEmailChange'])->middleware('throttle:5,1,platform-email-change');
});

Route::middleware('auth')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::patch('/auth/profile', [AuthController::class, 'updateProfile']);
    Route::post('/auth/register-company-for-current-user', [AuthController::class, 'registerCompanyForCurrentUser']);
    Route::post('/auth/select-company', [AuthController::class, 'selectCompany']);
    Route::post('/auth/resend-verification', [AuthController::class, 'resendVerification'])->middleware('throttle:2,10,customer-resend-verification');
    Route::middleware(EnsureCompanyContext::class)->group(function () {
        Route::get('/law/shell-context', [LawShellController::class, 'context']);
        Route::get('/lead/shell-context', [LeadShellController::class, 'context']);
        Route::prefix('law/admin-cases')->middleware([EnsureLawAdministrativeProcessContext::class, 'law.permission:law.cases.view', LawCaseTransaction::class])->group(function () {
            Route::get('/search', [LawAdministrativeProcessController::class, 'search']);
            Route::get('/dashboard', [LawAdministrativeProcessController::class, 'dashboard']);
            Route::get('/references', [LawAdministrativeProcessController::class, 'references']);
            Route::get('/', [LawAdministrativeProcessController::class, 'index']);
            Route::post('/', [LawAdministrativeProcessController::class, 'store']);
            Route::post('/types', [LawAdministrativeProcessController::class, 'saveType']);
            Route::post('/options/{kind}', [LawAdministrativeProcessController::class, 'addOption']);
            Route::delete('/options/{kind}/{id}', [LawAdministrativeProcessController::class, 'deactivateOption']);
            Route::get('/{case}', [LawAdministrativeProcessController::class, 'show']);
            Route::patch('/{case}', [LawAdministrativeProcessController::class, 'update']);
            Route::post('/{case}/archive', [LawAdministrativeProcessController::class, 'archive']);
            Route::post('/{case}/reopen', [LawAdministrativeProcessController::class, 'reopen']);
            Route::post('/{case}/contacts', [LawAdministrativeProcessController::class, 'addContact']);
            Route::delete('/{case}/contacts/{link}', [LawAdministrativeProcessController::class, 'removeContact']);
            Route::post('/{case}/tags', [LawAdministrativeProcessController::class, 'addTag']);
            Route::delete('/{case}/tags/{tag}', [LawAdministrativeProcessController::class, 'removeTag']);
        });
        Route::prefix('law/cases')->middleware([EnsureLawCaseContext::class, 'law.permission:law.cases.view', LawCaseTransaction::class])->group(function () {
            Route::get('/search', [LawCaseController::class, 'search']);
            Route::get('/', [LawCaseController::class, 'index']);
            Route::get('/references', [LawCaseController::class, 'references']);
            Route::get('/dashboard', [LawCaseController::class, 'dashboard']);
            Route::get('/access-management', [LawCaseController::class, 'accessManagement']);
            Route::post('/portfolio/import', [LawCaseController::class, 'importPortfolio'])->middleware('law.permission:law.cases.create');
            Route::post('/', [LawCaseController::class, 'store'])->middleware('law.permission:law.cases.create');
            Route::post('/options/statuses', [LawCaseController::class, 'createStatusOption']);
            Route::post('/options/tags', [LawCaseController::class, 'createTag']);
            Route::post('/options/roles', [LawCaseController::class, 'createRoleOption']);
            Route::put('/settings/cnj-defaults', [LawCaseController::class, 'updateCnjDefaults']);
            Route::delete('/options/{type}/{option}', [LawCaseController::class, 'deactivateOption']);
            Route::get('/{case}', [LawCaseController::class, 'show']);
            Route::patch('/{case}/publications/{key}', [LawCaseController::class, 'updatePublication'])->middleware('law.permission:law.cases.update');
            Route::patch('/{case}', [LawCaseController::class, 'update'])->middleware('law.permission:law.cases.update');
            Route::post('/{case}/archive', [LawCaseController::class, 'archive'])->middleware('law.permission:law.cases.archive');
            Route::post('/{case}/reopen', [LawCaseController::class, 'reopen'])->middleware('law.permission:law.cases.reopen');
            Route::post('/{case}/datajud', [LawCaseController::class, 'syncDatajud'])->middleware(['law.permission:law.cases.update', 'throttle:10,1,law-case-datajud']);
            Route::post('/{case}/djen', [LawCaseController::class, 'syncDjen'])->middleware(['law.permission:law.cases.update', 'throttle:10,1,law-case-djen']);
            Route::post('/{case}/conflicts/{conflict}', [LawCaseController::class, 'resolveConflict'])->middleware('law.permission:law.cases.update');
            Route::post('/{case}/contacts', [LawCaseController::class, 'addContact'])->middleware('law.permission:law.cases.update');
            Route::delete('/{case}/contacts/{link}', [LawCaseController::class, 'removeContact'])->middleware('law.permission:law.cases.update');
            Route::post('/{case}/relations', [LawCaseController::class, 'addRelation'])->middleware('law.permission:law.cases.update');
            Route::delete('/{case}/relations/{relation}', [LawCaseController::class, 'removeRelation'])->middleware('law.permission:law.cases.update');
            Route::post('/{case}/tags', [LawCaseController::class, 'addTag'])->middleware('law.permission:law.cases.update');
            Route::delete('/{case}/tags/{tagId}', [LawCaseController::class, 'removeTag'])->middleware('law.permission:law.cases.update');
            Route::get('/{case}/access', [LawCaseController::class, 'accessList']);
            Route::post('/{case}/access', [LawCaseController::class, 'grantAccess']);
            Route::delete('/{case}/access/{access}', [LawCaseController::class, 'revokeAccess']);
        });
        Route::get('/law/company-profile', [LawCompanyProfileController::class, 'show'])->middleware('law.permission:law.company.view');
        Route::patch('/law/company-profile', [LawCompanyProfileController::class, 'update'])->middleware('law.permission:law.company.update');
        Route::get('/law/units', [LawUnitController::class, 'index']);
        Route::post('/law/units', [LawUnitController::class, 'store']);
        Route::patch('/law/units/{unitId}', [LawUnitController::class, 'update']);
        Route::post('/law/active-unit', [LawUnitController::class, 'select']);
        Route::get('/law/subscription', [LawSubscriptionController::class, 'show']);
        Route::get('/law/addresses/cep/{postalCode}', [LawContactController::class, 'lookupCep'])->whereNumber('postalCode')->middleware('throttle:30,1,law-cep-lookup');
        Route::post('/law/subscription/quote', [LawSubscriptionController::class, 'quote']);
        Route::post('/law/subscription/change', [LawSubscriptionController::class, 'change']);
        Route::patch('/law/subscription/change', [LawSubscriptionController::class, 'updatePending']);
        Route::delete('/law/subscription/change', [LawSubscriptionController::class, 'cancelPending']);
        Route::get('/law/access/permissions', [LawAccessController::class, 'permissions']);
        Route::get('/law/access/roles', [LawAccessController::class, 'roles']);
        Route::post('/law/access/roles', [LawAccessController::class, 'store']);
        Route::patch('/law/access/roles/{roleId}', [LawAccessController::class, 'update']);
        Route::get('/law/notifications', [LawNotificationController::class, 'index'])->middleware('law.permission:law.notifications.view');
        Route::patch('/law/notifications/{notification}/read', [LawNotificationController::class, 'read'])->middleware('law.permission:law.notifications.update');
        Route::get('/law/contacts', [LawContactController::class, 'index'])->middleware('law.permission:law.contacts.view');
        Route::get('/law/contacts/context', [LawContactController::class, 'context'])->middleware('law.permission:law.contacts.view');
        Route::put('/law/contacts/context', [LawContactController::class, 'updateContext'])->middleware('law.permission:law.contacts.update');
        Route::get('/law/contacts/dashboard', [LawContactController::class, 'dashboard'])->middleware('law.permission:law.contacts.view');
        Route::get('/law/contacts/quality/duplicates', [LawContactController::class, 'duplicateAnalysis'])->middleware('law.permission:law.contacts.view');
        Route::get('/law/contacts/quality/review', [LawContactController::class, 'qualityReview'])->middleware('law.permission:law.contacts.view');
        Route::post('/law/contacts/quality/suggestions', [LawContactController::class, 'duplicateSuggestions'])->middleware('law.permission:law.contacts.create');
        Route::get('/law/contacts/export', [LawContactController::class, 'export'])->middleware('law.permission:law.contacts.view');
        Route::post('/law/contacts/import/preview', [LawContactController::class, 'importPreview'])->middleware('law.permission:law.contacts.create');
        Route::post('/law/contacts/import/commit', [LawContactController::class, 'importCommit'])->middleware('law.permission:law.contacts.create');
        Route::get('/law/contacts/{contactId}', [LawContactController::class, 'show'])->middleware('law.permission:law.contacts.view');
        Route::post('/law/contacts', [LawContactController::class, 'store'])->middleware('law.permission:law.contacts.create');
        Route::patch('/law/contacts/{contactId}', [LawContactController::class, 'update'])->middleware('law.permission:law.contacts.update');
        Route::delete('/law/contacts/{contactId}', [LawContactController::class, 'destroy'])->middleware('law.permission:law.contacts.delete');
        Route::post('/law/contacts/{contactId}/merge', [LawContactController::class, 'merge'])->middleware('law.permission:law.contacts.merge');
        Route::get('/law/contact-sharing', [LawContactController::class, 'companiesForSharing'])->middleware('law.permission:law.contacts.share.manage');
        Route::put('/law/contact-sharing', [LawContactController::class, 'saveSharing'])->middleware('law.permission:law.contacts.share.manage');
        Route::delete('/law/contact-sharing/{recipientCompanyId}', [LawContactController::class, 'revokeSharing'])->middleware('law.permission:law.contacts.share.manage');
        Route::get('/subscriptions', [SubscriptionController::class, 'index'])->middleware(EnsureSubscriptionViewer::class);
        Route::post('/subscriptions/checkout', [SubscriptionController::class, 'checkout']);
        Route::post('/subscriptions/{subscription}/change', [SubscriptionController::class, 'change']);
        Route::delete('/subscriptions/{subscription}', [SubscriptionController::class, 'destroy']);
        Route::prefix('law/tasks')->group(function () {
            Route::get('/', [LawTaskController::class, 'index'])->middleware('law.permission:law.tasks.view');
            Route::get('/references', [LawTaskController::class, 'references'])->middleware('law.permission:law.tasks.view');
            Route::get('/{task}', [LawTaskController::class, 'show'])->middleware('law.permission:law.tasks.view');
            Route::post('/', [LawTaskController::class, 'store'])->middleware('law.permission:law.tasks.create');
            Route::patch('/{task}', [LawTaskController::class, 'update'])->middleware('law.permission:law.tasks.update');
            Route::post('/{task}/status', [LawTaskController::class, 'status'])->middleware('law.permission:law.tasks.status.update');
            Route::delete('/{task}', [LawTaskController::class, 'destroy'])->middleware('law.permission:law.tasks.delete');
        });
        Route::get('/law/hearings', [LawHearingController::class, 'index'])->middleware('law.permission:law.hearings.view');
        Route::post('/law/hearings', [LawHearingController::class, 'store'])->middleware('law.permission:law.hearings.create');
        Route::get('/law/hearings/{hearing}', [LawHearingController::class, 'show'])->middleware('law.permission:law.hearings.view');
        Route::patch('/law/hearings/{hearing}', [LawHearingController::class, 'update'])->middleware('law.permission:law.hearings.update');
        Route::post('/law/hearings/{hearing}/status', [LawHearingController::class, 'status'])->middleware('law.permission:law.hearings.status.update');
        Route::get('/law/hearings/{hearing}/timeline', [LawHearingController::class, 'timeline'])->middleware('law.permission:law.hearings.view');
        Route::post('/law/hearings/{hearing}/external-access', [LawHearingController::class, 'createExternalAccess'])->middleware('law.permission:law.hearings.external_access.manage');
        Route::delete('/law/hearings/{hearing}/external-access/{access}', [LawHearingController::class, 'revokeExternalAccess'])->middleware('law.permission:law.hearings.external_access.manage');
    });

    Route::middleware(EnsureCompanyContext::class)->prefix('portal')->group(function () {
        Route::get('/users', [CompanyUserController::class, 'index']);
        Route::post('/users', [CompanyUserController::class, 'store']);
        Route::post('/users/batch', [CompanyUserController::class, 'storeBatch']);
        Route::patch('/users/{membership}', [CompanyUserController::class, 'update']);
        Route::post('/users/{membership}/restore', [CompanyUserController::class, 'restore']);
        Route::put('/users/{membership}/law-access', [CompanyUserController::class, 'updateLawAccess']);
        Route::post('/users/{membership}/law-access/restore', [CompanyUserController::class, 'restoreLawAccess']);
        Route::post('/transfer-admin', [CompanyUserController::class, 'transferAdmin']);
        Route::get('/audit-history', [CompanyUserController::class, 'auditHistory']);
        // REI-845: revisão semestral de acessos do Law.
        Route::get('/law-access-reviews', [LawAccessReviewController::class, 'index']);
        Route::get('/law-access-reviews/{review}', [LawAccessReviewController::class, 'show']);
        Route::post('/law-access-reviews/{review}/items/{item}/decision', [LawAccessReviewController::class, 'decide']);
        Route::get('/law-access-reviews/{review}/export', [LawAccessReviewController::class, 'export']);
    });
});

Route::get('/law/external/hearings/{token}', [LawHearingController::class, 'external'])->where('token', '[A-Za-z0-9]+');

Route::middleware(EnsurePlatformAdmin::class)->prefix('backoffice')->group(function () {
    Route::get('/auth/me', [PlatformAuthController::class, 'me']);
    Route::post('/auth/logout', [PlatformAuthController::class, 'logout']);
    Route::get('/mfa-recuperacao', [MfaRecoveryController::class, 'pendingForPlatform'])->middleware(EnsurePlatformPermission::class.':platform.companies.manage');
    Route::post('/mfa-recuperacao/{recovery}/aprovar', [MfaRecoveryController::class, 'approveAsPlatform'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', 'throttle:20,1']);
    Route::post('/mfa-recuperacao/{recovery}/recusar', [MfaRecoveryController::class, 'refuseAsPlatform'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', 'throttle:20,1']);
    Route::middleware(EnsurePlatformPermission::class.':platform.companies.manage')->prefix('support')->group(function (): void {
        Route::get('/companies', [PlatformSupportTicketController::class, 'companies']);
        Route::get('/tickets', [PlatformSupportTicketController::class, 'index']);
        Route::post('/tickets', [PlatformSupportTicketController::class, 'store']);
        Route::get('/tickets/{ticket}', [PlatformSupportTicketController::class, 'show'])->whereNumber('ticket');
        Route::post('/tickets/{ticket}/resolve', [PlatformSupportTicketController::class, 'resolve'])->whereNumber('ticket');
        Route::post('/tickets/{ticket}/reopen', [PlatformSupportTicketController::class, 'reopen'])->whereNumber('ticket');
        Route::post('/tickets/{ticket}/law-entry', [PlatformSupportTicketController::class, 'lawEntry'])->whereNumber('ticket')->middleware([EnsurePlatformPermission::class.':platform.law_support', 'throttle:10,1']);
    });
    Route::get('/dashboard', TodayController::class)->middleware(EnsurePlatformPermission::class.':platform.dashboard.view');
    Route::get('/search', [BackofficeController::class, 'search'])->middleware(EnsurePlatformPermission::class.':platform.dashboard.view');
    Route::get('/alerts', [BackofficeController::class, 'alerts'])->middleware(EnsurePlatformPermission::class.':platform.dashboard.view');
    Route::get('/catalog/review', [CatalogReviewController::class, 'show'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::get('/catalog/{product}/compare', [CatalogReviewController::class, 'compare'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::get('/catalog/{type}/{id}/impact', [CatalogReviewController::class, 'impact'])->whereIn('type', ['modules', 'plans'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::get('/catalog', [BackofficeController::class, 'catalog'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::middleware(EnsurePlatformSuperadmin::class)->group(function (): void {
        Route::get('/support/law-context', [PlatformSupportController::class, 'lawContext']);
        Route::post('/support/access', [PlatformSupportController::class, 'start']);
        Route::post('/support/exit', [PlatformSupportController::class, 'exit']);
        Route::get('/catalog/products', [BackofficeController::class, 'products']);
        Route::post('/catalog/products', [BackofficeController::class, 'createProduct']);
        Route::patch('/catalog/products/{product}', [BackofficeController::class, 'updateProduct']);
        Route::post('/catalog/products/{product}/pause', [BackofficeController::class, 'pauseProduct']);
        Route::post('/catalog/products/{product}/activate', [BackofficeController::class, 'activateProduct']);
        Route::delete('/catalog/products/{product}', [BackofficeController::class, 'deleteProduct']);
    });
    Route::post('/catalog/modules', [BackofficeController::class, 'createModule'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::patch('/catalog/modules/{module}', [BackofficeController::class, 'updateModule'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::post('/catalog/modules/{module}/publish', [BackofficeController::class, 'publishModule'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::post('/catalog/plans/{plan}/publish', [BackofficeController::class, 'publishPlan'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::delete('/catalog/modules/{module}', [BackofficeController::class, 'deleteModule'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::post('/catalog/plans', [BackofficeController::class, 'createPlan'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::patch('/catalog/plans/{plan}', [BackofficeController::class, 'updatePlan'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::delete('/catalog/plans/{plan}', [BackofficeController::class, 'deletePlan'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::put('/catalog/plans/{plan}/modules', [BackofficeController::class, 'syncPlanModules'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::post('/catalog/{product}/publish', [BackofficeController::class, 'publishCatalog'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::delete('/catalog/publications/{publication}', [BackofficeController::class, 'deleteCatalogPublication'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::post('/catalog/{type}/{id}/pause', [BackofficeController::class, 'pauseCatalogItem'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::post('/catalog/{type}/{id}/activate', [BackofficeController::class, 'activateCatalogItem'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::post('/catalog/{type}/{id}/archive', [BackofficeController::class, 'archiveCatalogItem'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::get('/plans', [BackofficeController::class, 'plans'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::post('/plans', [BackofficeController::class, 'createPlan'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::patch('/plans/{plan}', [BackofficeController::class, 'updatePlan'])->middleware(EnsurePlatformPermission::class.':platform.catalog.manage');
    Route::delete('/plans/{plan}', [BackofficeController::class, 'deletePlan'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::get('/companies', [BackofficeController::class, 'companies'])->middleware(EnsurePlatformPermission::class.':platform.companies.view');
    Route::post('/company-idempotency/issue', [CompanyIdempotencyController::class, 'issue'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', RejectCompanyIdempotencyEndpoints::class, 'throttle:5,1,company-idempotency-issue']);
    Route::post('/company-idempotency/status', [CompanyIdempotencyController::class, 'status'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', RejectCompanyIdempotencyEndpoints::class]);
    Route::post('/company-idempotency/revoke', [CompanyIdempotencyController::class, 'revoke'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', RejectCompanyIdempotencyEndpoints::class]);
    Route::get('/companies/{company}', [BackofficeController::class, 'company'])->middleware(EnsurePlatformPermission::class.':platform.companies.view');
    Route::get('/companies/{company}/record', [BackofficeController::class, 'companyRecord'])->middleware(EnsurePlatformPermission::class.':platform.companies.view');
    Route::get('/companies/{company}/people', [PlatformUserDirectoryController::class, 'companyPeople'])->middleware(EnsurePlatformPermission::class.':platform.users.view');
    Route::get('/companies/{company}/audit', [BackofficeController::class, 'companyAudit'])->middleware(EnsurePlatformPermission::class.':platform.audit.view_commercial');
    Route::post('/companies/{company}/law-units/{unit}/resend', [BackofficeController::class, 'resendLawUnit'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', 'throttle:10,1']);
    Route::get('/companies/{company}/law-units/{unit}/link', [LawUnitLinkController::class, 'show'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', 'throttle:30,1,law-unit-directory']);
    Route::post('/companies/{company}/law-units/{unit}/link', [LawUnitLinkController::class, 'store'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', 'throttle:10,1,law-unit-link']);
    Route::post('/companies', [BackofficeController::class, 'createCompany'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', RejectUnimplementedCompanyIdempotency::class]);
    Route::get('/companies/{company}/law-units/{unit}/message-credits', [LawMessageCreditController::class, 'show'])->middleware([EnsurePlatformPermission::class.':platform.companies.view', 'throttle:60,1,law-message-credits-view']);
    Route::post('/companies/{company}/law-units/{unit}/message-credits', [LawMessageCreditController::class, 'store'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', 'throttle:10,1,law-message-credits']);
    Route::patch('/companies/{company}', [BackofficeController::class, 'updateCompany'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', RejectUnimplementedCompanyIdempotency::class]);
    Route::post('/companies/{company}/deactivate', [BackofficeController::class, 'deactivateCompany'])->middleware(EnsurePlatformPermission::class.':platform.companies.manage');
    Route::post('/companies/{company}/activate', [BackofficeController::class, 'activateCompany'])->middleware(EnsurePlatformPermission::class.':platform.companies.manage');
    Route::delete('/companies/{company}', [BackofficeController::class, 'deleteCompany'])->middleware(EnsurePlatformPermission::class.':platform.companies.manage');
    Route::get('/subscriptions', [BackofficeController::class, 'subscriptions'])->middleware(EnsurePlatformPermission::class.':platform.subscriptions.manage');
    Route::get('/subscriptions/checkout-options', [SubscriptionController::class, 'assistedCheckoutOptions'])->middleware(EnsurePlatformPermission::class.':platform.subscriptions.manage');
    Route::post('/subscriptions/checkout', [SubscriptionController::class, 'assistedCheckout'])->middleware(EnsurePlatformPermission::class.':platform.subscriptions.manage');
    Route::post('/subscriptions/{subscription}/free-voucher', [SubscriptionController::class, 'activateWithFreeVoucher'])->middleware(EnsurePlatformPermission::class.':platform.subscriptions.manage');
    Route::get('/subscriptions/{subscription}', [BackofficeController::class, 'subscription'])->middleware(EnsurePlatformPermission::class.':platform.subscriptions.manage');
    Route::post('/subscriptions/{subscription}/quote', [BackofficeController::class, 'quoteSubscriptionChange'])->middleware(EnsurePlatformPermission::class.':platform.subscriptions.manage');
    Route::delete('/subscriptions/{subscription}/change', [BackofficeController::class, 'cancelSubscriptionChange'])->middleware(EnsurePlatformPermission::class.':platform.subscriptions.manage');
    Route::patch('/subscriptions/{subscription}', [BackofficeController::class, 'changeSubscription'])->middleware(EnsurePlatformPermission::class.':platform.subscriptions.manage');
    Route::patch('/subscriptions/{subscription}/public-name', [BackofficeController::class, 'updateSubscriptionPublicName'])->middleware(EnsurePlatformSuperadmin::class);
    Route::get('/billing/queue', [BillingQueueController::class, 'index'])->middleware(EnsurePlatformPermission::class.':platform.payments.view');
    Route::get('/billing/queue/export', [BillingQueueController::class, 'export'])->middleware(EnsurePlatformPermission::class.':platform.payments.view');
    Route::get('/payments', [BackofficeController::class, 'payments'])->middleware(EnsurePlatformPermission::class.':platform.payments.view');
    Route::get('/payments/{payment}', [BackofficeController::class, 'payment'])->middleware(EnsurePlatformPermission::class.':platform.payments.view');
    Route::get('/reconciliation', [BackofficeController::class, 'reconciliation'])->middleware(EnsurePlatformPermission::class.':platform.reconciliation.view');
    Route::get('/reconciliation/{alert}', [BackofficeController::class, 'reconciliationDetail'])->middleware(EnsurePlatformPermission::class.':platform.reconciliation.view');
    Route::patch('/reconciliation/{alert}', [BackofficeController::class, 'updateReconciliation'])->middleware(EnsurePlatformPermission::class.':platform.reconciliation.view');
    Route::get('/refunds', [BackofficeController::class, 'refunds'])->middleware(EnsurePlatformPermission::class.':platform.refunds.request');
    Route::get('/refunds/{refund}', [BackofficeController::class, 'refund'])->middleware(EnsurePlatformPermission::class.':platform.refunds.request');
    Route::post('/refunds', [BackofficeController::class, 'createRefund'])->middleware(EnsurePlatformPermission::class.':platform.refunds.request');
    Route::patch('/refunds/{refund}', [BackofficeController::class, 'updateRefund'])->middleware(EnsurePlatformPermission::class.':platform.refunds.manage');
    Route::get('/vouchers', [BackofficeController::class, 'vouchers'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::post('/vouchers', [BackofficeController::class, 'createVoucher'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::patch('/vouchers/{voucher}', [BackofficeController::class, 'updateVoucher'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::get('/vouchers/{voucher}', [BackofficeController::class, 'voucher'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::post('/vouchers/{voucher}/archive', [BackofficeController::class, 'archiveVoucher'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    Route::delete('/vouchers/{voucher}', [BackofficeController::class, 'deleteVoucher'])->middleware(EnsurePlatformPermission::class.':platform.catalog.publish');
    // Lote de códigos individuais (REI-798). Gerar, ativar, descartar e revogar exigem também o superadministrador, verificado no controller.
    Route::post('/vouchers/code-lookup', [VoucherCodeBatchController::class, 'lookup'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::get('/vouchers/{voucher}/code-batches', [VoucherCodeBatchController::class, 'index'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::post('/vouchers/{voucher}/code-batches', [VoucherCodeBatchController::class, 'store'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::post('/vouchers/{voucher}/code-batches/{batch}/activate', [VoucherCodeBatchController::class, 'activate'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::post('/vouchers/{voucher}/code-batches/{batch}/discard', [VoucherCodeBatchController::class, 'discard'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::post('/vouchers/{voucher}/code-batches/{batch}/revoke', [VoucherCodeBatchController::class, 'revoke'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::post('/vouchers/{voucher}/code-batches/{batch}/codes/{serial}/revoke', [VoucherCodeBatchController::class, 'revokeCode'])->whereNumber('serial')->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::get('/vouchers/{voucher}/code-batches/{batch}/report', [VoucherCodeBatchController::class, 'report'])->middleware(EnsurePlatformPermission::class.':platform.vouchers.manage');
    Route::get('/admins', [PlatformAdminController::class, 'index'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::get('/admins/roles', [PlatformAdminController::class, 'roles'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::get('/admins/sessions', [PlatformAdminController::class, 'sessions'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::post('/admins/sessions/{session}/end', [PlatformAdminController::class, 'endSession'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::post('/admins/{admin}/invitation', [PlatformAdminController::class, 'resendInvitation'])->middleware([EnsurePlatformPermission::class.':platform.security.manage', 'throttle:10,1']);
    Route::post('/admins/invitations', [PlatformAdminController::class, 'invite'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::get('/directory/users', [PlatformUserDirectoryController::class, 'index'])->middleware(EnsurePlatformPermission::class.':platform.users.view');
    Route::get('/directory/companies', [PlatformUserDirectoryController::class, 'companiesForCreation'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::post('/directory/users', [PlatformUserDirectoryController::class, 'createExternal'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::post('/directory/users/empresa/{id}/reset-mfa', [PlatformUserDirectoryController::class, 'resetMfa'])->middleware([EnsurePlatformPermission::class.':platform.security.manage', 'throttle:10,1']);
    Route::get('/directory/users/{type}/{id}', [PlatformUserDirectoryController::class, 'show'])->middleware(EnsurePlatformPermission::class.':platform.users.view');
    Route::get('/directory/platform-admins/{id}/law-support/candidates', [PlatformUserDirectoryController::class, 'supportCandidates'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::put('/directory/platform-admins/{id}/law-support', [PlatformUserDirectoryController::class, 'linkSupportAccount'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::delete('/directory/platform-admins/{id}/law-support', [PlatformUserDirectoryController::class, 'unlinkSupportAccount'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::patch('/admins/{admin}/role', [PlatformAdminController::class, 'updateRole'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::patch('/admins/{admin}/profile', [PlatformAdminController::class, 'updateProfile'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::post('/admins/{admin}/block', [PlatformAdminController::class, 'block'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::post('/admins/{admin}/unblock', [PlatformAdminController::class, 'unblock'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::post('/admins/{admin}/deactivate', [PlatformAdminController::class, 'deactivate'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::get('/admins/{admin}/security-events', [PlatformAdminController::class, 'securityEvents'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    Route::post('/users/{user}/force-password-reset', [BackofficeController::class, 'forcePasswordReset'])->middleware(EnsurePlatformPermission::class.':platform.security.manage');
    // Página Saúde: o que está gravado no Cloud, a resposta do Law na hora e o reenvio de todas as unidades.
    Route::get('/health', [PlatformHealthController::class, 'index'])->middleware(EnsurePlatformPermission::class.':platform.audit.view_all');
    Route::get('/health/law', [PlatformHealthController::class, 'law'])->middleware([EnsurePlatformPermission::class.':platform.audit.view_all', 'throttle:30,1']);
    Route::post('/health/law-units/resend', [PlatformHealthController::class, 'resend'])->middleware([EnsurePlatformPermission::class.':platform.companies.manage', 'throttle:5,1']);
    // Avisos na faixa do topo do Fokus Law.
    Route::middleware(EnsurePlatformPermission::class.':platform.notices.manage')->prefix('law-notices')->group(function (): void {
        Route::get('/', [LawNoticeController::class, 'index']);
        Route::get('/companies', [LawNoticeController::class, 'companies']);
        Route::post('/', [LawNoticeController::class, 'store'])->middleware('throttle:10,1,law-notices');
        Route::post('/{notice}/end', [LawNoticeController::class, 'end'])->middleware('throttle:10,1,law-notices');
    });
    // Sugestões, problemas e pedidos de quem usa o Fokus Law, e os participantes do beta.
    Route::middleware(EnsurePlatformPermission::class.':platform.suggestions.manage')->prefix('law-suggestions')->group(function (): void {
        Route::get('/', [LawSuggestionController::class, 'index']);
        Route::get('/beta', [LawSuggestionController::class, 'beta']);
        Route::post('/beta', [LawSuggestionController::class, 'startBeta'])->middleware('throttle:20,1,law-suggestions');
        Route::post('/beta/{participant}/end', [LawSuggestionController::class, 'endBeta'])->whereNumber('participant')->middleware('throttle:20,1,law-suggestions');
        Route::get('/{suggestion}', [LawSuggestionController::class, 'show'])->whereNumber('suggestion');
        Route::post('/{suggestion}/decide', [LawSuggestionController::class, 'decide'])->whereNumber('suggestion')->middleware('throttle:60,1,law-suggestions');
        Route::post('/{suggestion}/merge', [LawSuggestionController::class, 'merge'])->whereNumber('suggestion')->middleware('throttle:60,1,law-suggestions');
    });
    // Trilha de auditoria: os acessos são só do superadministrador, conferido no controlador.
    Route::get('/audit', [PlatformAuditTrailController::class, 'index'])->middleware(EnsurePlatformPermission::class.':platform.audit.view_commercial');
    Route::get('/audit/export', [PlatformAuditTrailController::class, 'export'])->middleware([EnsurePlatformPermission::class.':platform.audit.view_commercial', 'throttle:10,1']);
    Route::get('/audit/system-events', [PlatformAuditTrailController::class, 'systemEvents'])->middleware(EnsurePlatformPermission::class.':platform.audit.view_all');
    Route::get('/product-interests', [ProductInterestBackofficeController::class, 'index'])->middleware(EnsurePlatformPermission::class.':platform.product_interests.manage');
    Route::get('/product-interests-options', [ProductInterestBackofficeController::class, 'options'])->middleware(EnsurePlatformPermission::class.':platform.product_interests.manage');
    Route::get('/product-interests/{interest}', [ProductInterestBackofficeController::class, 'show'])->middleware(EnsurePlatformPermission::class.':platform.product_interests.manage');
    Route::patch('/product-interests/{interest}', [ProductInterestBackofficeController::class, 'update'])->middleware(EnsurePlatformPermission::class.':platform.product_interests.manage');
});
