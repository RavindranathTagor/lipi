import { createHostedHandler } from '../scripts/hosted.mjs'
import { classifier, models } from '../scripts/nvidia.mjs'
import { createQuota, validLimit } from './quota.mjs'
import { authorized, privatePreview } from './evaluation.mjs'

export function enabled(env) {
  try {
    const origin = new URL(env.LIPI_ORIGIN)
    return origin.protocol === 'https:' && origin.origin === env.LIPI_ORIGIN &&
      env.LIPI_ALLOW_FREE_AI === 'yes' && privatePreview(env) &&
      (env.LIPI_REQUEST_LIMIT === 'provider' || validLimit(env.LIPI_REQUEST_LIMIT)) &&
      Object.hasOwn(models, env.LIPI_MODEL || 'nemotron') &&
      typeof env.NVIDIA_API_KEY === 'string' && /^[a-zA-Z0-9_.~+/-]{16,512}=*$/.test(env.NVIDIA_API_KEY) &&
      !/placeholder|your[_-]?api[_-]?key|changeme|example|^x+$/i.test(env.NVIDIA_API_KEY)
  } catch { return false }
}

export function available(request, env = process.env) {
  return enabled(env) && new URL(request.url).origin === env.LIPI_ORIGIN &&
    authorized(request.headers.get('cookie'), env)
}

export function POST({request}) {
  if (!available(request)) return new Response(null, {status:503,headers:{'Cache-Control':'no-store'}})
  const env = process.env
  return createHostedHandler({
    origin: env.LIPI_ORIGIN,
    reserveRequest: env.LIPI_REQUEST_LIMIT === 'provider'
      ? ({signal}) => !signal.aborted
      : createQuota(env.LIPI_REQUEST_LIMIT),
    classify: classifier(env.NVIDIA_API_KEY, env.LIPI_MODEL || 'nemotron'),
  })(request)
}
