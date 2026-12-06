// Reviewed exceptions are exact path/kind/code pairs, not global exclusions.
export const literalExceptions = {
  "apps/api/src/admin-local.ts:AppError:LOCAL_ADMIN_ONLY": "Local CLI process boundary",
  "apps/api/src/admin-local.ts:AppError:INVALID_LOCAL_INPUT": "Local CLI input",
  "apps/api/src/admin-local.ts:AppError:INVALID_LOCAL_OPERATION": "Local CLI operation",
  "apps/api/src/modules/admin/auth/local-admin.ts:AppError:STAFF_ALREADY_INITIALIZED": "Local owner bootstrap",
  "apps/api/src/modules/admin/auth/local-admin.ts:AppError:OWNER_NOT_FOUND": "Local owner recovery",
  "apps/api/src/modules/admin/auth/local-admin.ts:AppError:OWNER_ALREADY_EXISTS": "Local owner adoption",
  "apps/api/src/modules/admin/auth/local-admin.ts:AppError:LEGACY_ADMIN_NOT_ELIGIBLE": "Local owner adoption",
  "apps/api/src/modules/payments/provider.mock.ts:AppError:UNVERIFIED_EVENT": "Isolated mock webhook fixture"
};
export const reviewedDynamic = {
  "apps/admin/src/api.ts:ApiError": {
    "count": 1,
    "reason": "Untrusted HTTP code, safe lookup/fallback"
  },
  "apps/web/src/api/client.ts:ApiError": {
    "count": 1,
    "reason": "Untrusted HTTP code, safe lookup/fallback"
  },
  "apps/api/src/lib/error-handler.ts:error-envelope": {
    "count": 2,
    "reason": "AppError forwarding and Fastify/plugin error code"
  },
  "apps/api/src/modules/auth/auth.routes.ts:error-envelope": {
    "count": 1,
    "reason": "INVALID_SESSION forwarding"
  },
  "apps/api/src/modules/auth/session.service.ts:AppError": {
    "count": 1,
    "reason": "INVALID_SESSION or REFRESH_RACE"
  },
  "apps/api/src/modules/commerce/commerce.routes.ts:AppError": {
    "count": 1,
    "reason": "Narrowed MAINTENANCE_MODE"
  },
  "apps/api/src/modules/commerce/orders.ts:AppError": {
    "count": 1,
    "reason": "Restriction callback; forwarded code, safe fallback"
  },
  "apps/api/src/modules/payments/attempts.ts:AppError": {
    "count": 1,
    "reason": "Restriction callback; forwarded code, safe fallback"
  },
  "apps/api/src/modules/oauth/oauth.routes.ts:oauth-redirect": {
    "count": 1,
    "reason": "AppError forwarding; URL code treated as untrusted"
  }
};
export function classifyAudit(gaps, dynamicSites) {
  const key = site => [site.path, site.kind, site.code].join(":");
  const excluded = gaps.filter(site => Object.hasOwn(literalExceptions,key(site)));
  const unclassified = gaps.filter(site => !Object.hasOwn(literalExceptions,key(site)));
  const seen = new Map();
  const unclassifiedDynamic = dynamicSites.filter(site => {
    const k = site.path + ":" + site.kind;
    const count = (seen.get(k) ?? 0) + 1;
    seen.set(k,count);
    return !Object.hasOwn(reviewedDynamic,k) || count > reviewedDynamic[k].count;
  });
  return { excluded, unclassified, unclassifiedDynamic };
}
