class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function fail(status, code, message, details) {
  return new ApiError(status, code, message, details);
}

function sendError(res, status, code, message, details) {
  const error = { code, message };
  if (Array.isArray(details) && details.length) error.details = details;
  return res.status(status).json({ error });
}

function sendList(res, items, page, limit, totalItems) {
  return res.json({
    data: items,
    meta: { page, limit, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / limit)) },
  });
}

function objectValue(document) {
  return document && typeof document.toObject === 'function'
    ? document.toObject({ depopulate: false })
    : document;
}

function serializeRole(document) {
  if (!document) return null;
  const role = objectValue(document);
  return {
    id: String(role._id || role.id),
    code: role.code,
    name: role.name,
    description: role.description || '',
    isSystem: Boolean(role.isSystem),
    permissions: [...(role.permissions || [])].sort(),
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
    ...(role.userCount === undefined ? {} : { userCount: role.userCount }),
  };
}

function serializeUser(document) {
  if (!document) return null;
  const user = objectValue(document);
  return {
    id: String(user._id || user.id),
    email: user.email,
    fullName: user.fullName,
    phone: user.phone || null,
    status: user.status,
    roles: (user.roles || []).map((role) => {
      if (role && typeof role === 'object' && (role.code || role.name)) {
        return { id: String(role._id || role.id), code: role.code, name: role.name };
      }
      return { id: String(role), code: null, name: null };
    }),
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function serializePermission(document) {
  const permission = objectValue(document);
  return {
    id: String(permission._id || permission.id),
    code: permission.code,
    name: permission.name,
    description: permission.description || '',
    resource: permission.resource,
    action: permission.action,
  };
}

function asyncRoute(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { ApiError, fail, sendError, sendList, serializeRole, serializeUser, serializePermission, asyncRoute };
