export {
  decodeJwtPreview,
  findMatchingOAuthToken,
  injectOAuthTokenHeader,
  isOAuthTokenExpired,
  maskOAuthToken,
  matchesOAuthUrlPattern,
  oauthHeaderError,
  redactAuthorizationHeaders,
  type JwtPreviewResult,
} from './oauthCore';

export {
  OAUTH_PERMISSION_PRESETS,
  classifyOAuthScope,
  inspectOAuthTokenScopes,
  matchGrantedScope,
  parseScopeList,
  validateOAuthPermissions,
  type OAuthAuditNotice,
  type OAuthInspectedScope,
  type OAuthPermissionCheckRow,
  type OAuthPermissionPreset,
  type OAuthPermissionValidationResult,
  type OAuthScopeInspection,
  type OAuthScopeRisk,
  type OAuthScopeSource,
} from './oauthScopes';
