const mongoose = require('mongoose');
const { fail } = require('./http');

function permissionSet(permissions) {
  return new Set(permissions || []);
}

function hasPermission(permissions, required) {
  return permissionSet(permissions).has(required);
}

function hasAllPermissions(permissions, requested) {
  const available = permissionSet(permissions);
  return (requested || []).every((permission) => available.has(permission));
}

function requireGrantable(permissions, requested) {
  if (!hasAllPermissions(permissions, requested)) {
    throw fail(403, 'PRIVILEGE_ESCALATION', 'Bạn không thể cấp quyền vượt quá quyền hiệu lực của mình.');
  }
}

function requireObjectId(value, code, message) {
  if (!mongoose.Types.ObjectId.isValid(value) || String(new mongoose.Types.ObjectId(value)) !== String(value)) {
    throw fail(404, code, message);
  }
  return value;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function requiredFields(body, names) {
  const missing = names.filter((name) => body[name] === undefined || body[name] === null || body[name] === '');
  if (missing.length) {
    throw fail(400, 'VALIDATION_ERROR', 'Thiếu dữ liệu bắt buộc.', missing.map((field) => ({
      field, issue: 'REQUIRED', message: `Trường ${field} là bắt buộc.`,
    })));
  }
}

function allowFields(body, allowed) {
  const extra = Object.keys(body || {}).filter((key) => !allowed.includes(key));
  if (extra.length) {
    throw fail(400, 'FIELD_NOT_ALLOWED', 'Yêu cầu chứa trường không được phép.', extra.map((field) => ({
      field, issue: 'FIELD_NOT_ALLOWED', message: `Trường ${field} không được phép trong yêu cầu này.`,
    })));
  }
}

function validateEmail(email) {
  return typeof email === 'string' && /^\S+@\S+\.\S+$/.test(email.trim());
}

function validatePassword(password) {
  return typeof password === 'string' && /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(password);
}

function validatePhone(phone) {
  return phone === null || phone === undefined || phone === '' || /^\+[1-9]\d{7,14}$/.test(phone);
}

function fieldIssue(field, issue, message) {
  return { field, issue, message };
}

function parsePagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 10 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw fail(400, 'INVALID_QUERY_PARAMETER', 'Tham số page hoặc limit không hợp lệ.');
  }
  return { page, limit };
}

function parseSort(value, allowed, fallback) {
  if (!value) return fallback;
  const sort = {};
  for (const part of String(value).split(',').map((item) => item.trim()).filter(Boolean)) {
    const descending = part.startsWith('-');
    const field = descending ? part.slice(1) : part;
    if (!allowed.includes(field)) throw fail(400, 'INVALID_QUERY_PARAMETER', 'Trường sort không được hỗ trợ.');
    sort[field] = descending ? -1 : 1;
  }
  return Object.keys(sort).length ? sort : fallback;
}

module.exports = {
  hasPermission, hasAllPermissions, requireGrantable, requireObjectId, escapeRegex,
  requiredFields, allowFields, validateEmail, validatePassword, validatePhone,
  fieldIssue, parsePagination, parseSort,
};
