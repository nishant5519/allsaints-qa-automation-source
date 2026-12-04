param(
    [ValidateSet(
        'Homepage', 'Navigation', 'AccountCreation', 'SignIn', 'AccountOverview',
        'Search', 'PLP', 'PDP', 'Wishlist', 'Cart', 'Checkout', 'Payment'
    )]
    [string]$StartAt = 'Homepage',

    [ValidateSet(
        'Homepage', 'Navigation', 'AccountCreation', 'SignIn', 'AccountOverview',
        'Search', 'PLP', 'PDP', 'Wishlist', 'Cart', 'Checkout', 'Payment'
    )]
    [string]$Through = 'Payment',

    [ValidatePattern('^https://[^/]*staging[^/]*(/.*)?$')]
    [string]$BaseUrl = 'https://beta.staging-allsaints.com'
)

$ErrorActionPreference = 'Stop'

$modules = @(
    [pscustomobject]@{ Name = 'Homepage';        Spec = 'tests/e2e/allsaints-home.spec.js' },
    [pscustomobject]@{ Name = 'Navigation';      Spec = 'tests/e2e/allsaints-navigation.spec.js' },
    [pscustomobject]@{ Name = 'AccountCreation'; Spec = 'tests/e2e/allsaints-create-account.spec.js' },
    [pscustomobject]@{ Name = 'SignIn';          Spec = 'tests/e2e/allsaints-login.spec.js' },
    [pscustomobject]@{ Name = 'AccountOverview'; Spec = 'tests/e2e/allsaints-account.spec.js' },
    [pscustomobject]@{ Name = 'Search';          Spec = 'tests/e2e/allsaints-search.spec.js' },
    [pscustomobject]@{ Name = 'PLP';             Spec = 'tests/e2e/allsaints-product-listing.spec.js' },
    [pscustomobject]@{ Name = 'PDP';             Spec = 'tests/e2e/allsaints-product-detail.spec.js' },
    [pscustomobject]@{ Name = 'Wishlist';        Spec = 'tests/e2e/allsaints-wishlist.spec.js' },
    [pscustomobject]@{ Name = 'Cart';            Spec = 'tests/e2e/allsaints-cart-page.spec.js' },
    [pscustomobject]@{ Name = 'Checkout';        Spec = 'tests/e2e/allsaints-checkout-page-validation.spec.js' },
    [pscustomobject]@{ Name = 'Payment';         Spec = 'tests/e2e/allsaints-payment-full-journey.spec.js' }
)

$startIndex = [array]::IndexOf([string[]]($modules.Name), $StartAt)
$endIndex = [array]::IndexOf([string[]]($modules.Name), $Through)
if ($startIndex -lt 0 -or $endIndex -lt 0 -or $startIndex -gt $endIndex) {
    throw "Invalid module range: StartAt '$StartAt' must come before or be the same as Through '$Through'."
}

if (-not (Test-Path -LiteralPath 'package.json')) {
    throw 'Run this script from the Playwright repository root (the folder containing package.json).'
}
if (-not (Test-Path -LiteralPath '.env')) {
    throw 'Missing .env. Copy .env.example to .env and configure staging credentials before running.'
}

$env:BASE_URL = $BaseUrl.TrimEnd('/')
Write-Host "Staging base URL: $env:BASE_URL" -ForegroundColor Cyan
Write-Host "Module range: $StartAt through $Through" -ForegroundColor Cyan

for ($index = $startIndex; $index -le $endIndex; $index++) {
    $module = $modules[$index]
    Write-Host "`n[$($index + 1)/$($modules.Count)] Running $($module.Name): $($module.Spec)" -ForegroundColor Yellow

    & npx.cmd playwright test $module.Spec --project=chromium --workers=1
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Module '$($module.Name)' failed (exit code $LASTEXITCODE). Later modules were not run. Review the Playwright report, then resume with -StartAt $($module.Name)."
        exit $LASTEXITCODE
    }

    Write-Host "Passed: $($module.Name)" -ForegroundColor Green
}

Write-Host "`nRequested staging module sequence completed successfully." -ForegroundColor Green
