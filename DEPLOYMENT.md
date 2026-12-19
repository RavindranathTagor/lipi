# LIPI on AWS Amplify Gen 3

## Start with a preview

Use the **Basic** plan. Check the selected project and Region in AWS Settings and confirm the plan in the Amplify console. Leave paid upgrades, custom domains, paid integrations and optional log exports off. AWS publishes [plan limits and separate charges](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html). This package does not change a plan or enforce an AWS spending limit.

The ZIP is a **source project**. Extract it to its own directory. Run commands there, with `amplify.jsonc` in the working directory. Do not upload the ZIP as a static website or deploy the entire research workspace. Amplify builds the source on its servers.

On this PC, use the newer AWS CLI installed alongside LIPI. Other installations with a current AWS CLI v2 can skip the first line.

```powershell
$env:Path = "$env:LOCALAPPDATA\LIPI\tools\AWS-2.44.5\Amazon\AWSCLIV2;$env:Path"
$env:AWS_PROFILE = "lipi"
$env:AWS_REGION = "ap-south-1"
aws amplifygen3 app list
aws amplifygen3 deploy --app lipi-formatter --env preview
```

If the session has expired, use `aws login --profile lipi --region ap-south-1`. Confirm the app name before first deployment. If it is already in use, verify that it belongs to this project. The first CLI deployment provisions the app, its preview environment and the managed database branch declared in `amplify.jsonc`. Use the URL printed by the CLI. A Git push alone does not create the initial database backend.

For Git deployments, use the extracted source tree as the project root. Review all files before publishing. The local research repository may have older files on its remote branch. The web app requires the Gen 3 build command `npm run build:amplify` and output directory `.amplify`. Leave the Gen 3 settings in `amplify.jsonc` intact.

## Check the preview

1. Open the preview and try the sample, a DOCX and a PDF with selectable text. Check direct edits, image sizing, table cells, equation entry, undo and the Word and print downloads.
2. Open `/api/status` on the same origin. Without hosted AI configured, it should return `{"ai":false}`. This flag covers the online service only. The public editor can still use its browser model to identify headings. The first eligible upload fetches the model and runtime from the same site.
3. Verify that the network panel shows no manuscript upload. Standard formatting runs in the tab. Do not use private research for testing hosted assistance.
4. For failures, inspect `aws amplifygen3 deployment get --app lipi-formatter --env preview`. Do not post credentials, user content or unredacted logs.

## Browser AI and private online evaluation

Visitors can use browser AI for possible headings without an application request counter. Parsing, scientific content preservation, editing and downloads work without an AI service. The model is downloaded on demand. Browser inference uses the visitor's device and the hosting plan's data transfer allowance. Keep an eye on the [Amplify plan allowances](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html).

Online evaluation uses NVIDIA for headings, equations and tables. The [NVIDIA trial terms](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf) restrict trial use to internal testing and evaluation. The hosted server requires an authenticated preview session, an exact origin and explicit consent for excerpts. Picture excerpts need a separate opt-in. Only use material you are authorized to share. Production and public visitors retain browser AI.

### Preview settings

Use [Amplify variables and secrets](https://docs.aws.amazon.com/amplify/latest/userguide/environment-variables.html) scoped to preview. Changes take effect on the next deployment. Set these only after checking eligibility, remaining free usage and that the provider cannot bill for overflow.

| Setting | Value |
| --- | --- |
| `LIPI_ORIGIN` | Stable preview HTTPS origin, without a trailing slash |
| `LIPI_MODEL` | `nemotron` by default |
| `LIPI_REQUEST_LIMIT` | `provider` for provider limits alone, or a positive integer for an additional shared request ceiling |
| `NVIDIA_API_KEY` | Server secret for the free evaluation endpoint |
| `LIPI_PREVIEW_SECRET` | Separate server secret of 32 random bytes in lowercase hexadecimal |
| `LIPI_ALLOW_FREE_AI` | `yes` to enable internal evaluation |

Set secrets via `aws amplifygen3 var set NAME --secret -e preview` with hidden input or a private stdin pipe. Never use a command argument, a frontend variable or Git for secret values. Keep the key out of the browser. The server also checks the Amplify-provided environment name.

A private launcher outside the repository submits a form with field `code` to `/api/session` on the exact HTTPS origin. Generate this code locally using `launchCode` in [hosting/evaluation.mjs](hosting/evaluation.mjs) with the origin and preview signing secret. Protect the launcher as a credential. Opening it and choosing **Open LIPI with online AI** starts an eight-hour session in that browser. To return to public mode immediately, clear site data or use a separate browser profile. An ordinary visitor cannot start an evaluation using the origin or the consent header alone.

In numeric mode each attempted provider call reserves one request in `public.lipi_request_budget` on that database branch. The ceiling persists across builds and changing the number cannot raise a previously reserved ceiling. Database failures and exhausted quotas prevent calls. Provider mode skips this counter. Neither mode guarantees a dollar limit. The app stores no paper content in the database.

Unset `LIPI_ALLOW_FREE_AI` and redeploy to stop new online checks on the active build. Rotate the preview secret and regenerate the launcher if lost. Previously deployed builds may retain their environment settings. Revoke the NVIDIA credential at the provider for an immediate stop across all builds.

## Production and recovery

After the preview passes and you decide to publish, run `aws amplifygen3 deploy --app lipi-formatter --env production` in the same configured terminal. Use the returned URL. A production deployment creates or updates the live app and applies migrations. A web rollback does not undo database schema changes. Preserve old migrations unchanged.

## Reproduce the build locally

Use Node.js 24. These checks need an installed Chrome or Edge browser. For Edge, set `$env:BROWSER_CHANNEL = "msedge"`.

```powershell
npm ci --include=dev --ignore-scripts --no-audit --no-fund
npm run build:amplify
npm run test:amplify
npm test
```

The app uses the AWS deployment manifest validator and local emulator. The emulator check uses no project credentials. For the optional local browser-model edition, see [README](README.md).
