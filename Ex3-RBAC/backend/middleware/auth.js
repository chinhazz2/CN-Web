const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { fail } = require('../utils/http');

function authSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw fail(500, 'INTERNAL_ERROR', 'JWT_SECRET chưa được cấu hình.');
  return secret;
}

async function authenticate(req, res, next) {
  try {
    const header = req.get('authorization') || '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) throw fail(401, 'UNAUTHENTICATED', 'Cần cung cấp Bearer access token.');

    let payload;
    try {
      payload = jwt.verify(match[1], authSecret());
    } catch (error) {
      if (error.name === 'TokenExpiredError') throw fail(401, 'TOKEN_EXPIRED', 'Access token đã hết hạn.');
      throw fail(401, 'INVALID_TOKEN', 'Access token không hợp lệ.');
    }
    if (!payload.sub) throw fail(401, 'UNAUTHENTICATED', 'Access token không hợp lệ.');

    // Read the account and its current roles for every request so role changes apply immediately.
    const user = await User.findById(payload.sub).populate('roles');
    if (!user || user.status === 'deleted') throw fail(401, 'INVALID_TOKEN', 'Phiên đăng nhập không còn hiệu lực.');
    if (user.status === 'locked') throw fail(403, 'ACCOUNT_LOCKED', 'Tài khoản đang bị khóa.');

    req.user = user;
    req.permissions = [...new Set((user.roles || []).flatMap((role) => role.permissions || []))].sort();
    return next();
  } catch (error) {
    return next(error);
  }
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) return next(fail(401, 'UNAUTHENTICATED', 'Cần đăng nhập để tiếp tục.'));
    console.log('Effective permissions:', req.permissions);
    if (!req.permissions.includes(permission)) {
      return next(fail(403, 'FORBIDDEN', `Bạn không có quyền ${permission}.`));
    }
    return next();
  };
}

module.exports = { authenticate, requirePermission, authSecret };
