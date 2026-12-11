const express = require('express');
const Role = require('../models/Role');
const User = require('../models/User');
const Permission = require('../models/Permission');
const { asyncRoute, fail, serializePermission, serializeRole, sendList } = require('../utils/http');
const { requirePermission } = require('../middleware/auth');
const {
  allowFields, escapeRegex, fieldIssue, parsePagination, parseSort,
  requireGrantable, requireObjectId,
} = require('../utils/rbac');

const router = express.Router();
const CODE_PATTERN = /^[a-z][a-z0-9-]{2,49}$/;

async function getRoleOr404(id) {
  requireObjectId(id, 'ROLE_NOT_FOUND', 'Không tìm thấy vai trò.');
  const role = await Role.findById(id);
  if (!role) throw fail(404, 'ROLE_NOT_FOUND', 'Không tìm thấy vai trò.');
  return role;
}

async function normalizePermissions(input) {
  if (!Array.isArray(input) || input.some((value) => typeof value !== 'string')) {
    throw fail(400, 'VALIDATION_ERROR', 'permissions phải là mảng mã quyền.', [
      fieldIssue('permissions', 'INVALID_VALUE', 'permissions phải là mảng chuỗi.'),
    ]);
  }
  const codes = [...new Set(input)];
  const found = await Permission.find({ code: { $in: codes } }).select('code');
  const foundCodes = new Set(found.map((item) => item.code));
  const missing = codes.filter((code) => !foundCodes.has(code));
  if (missing.length) throw fail(400, 'PERMISSION_NOT_FOUND', `Không tìm thấy mã quyền: ${missing.join(', ')}.`);
  return codes.sort();
}

router.get('/roles', requirePermission('roles:read'), asyncRoute(async (req, res) => {
  const { page, limit } = parsePagination(req.query);
  const sort = parseSort(req.query.sort, ['name', 'code', 'createdAt'], { name: 1 });
  const filter = {};
  if (req.query.q !== undefined) {
    const q = String(req.query.q).trim();
    if (q.length < 2) throw fail(400, 'INVALID_QUERY_PARAMETER', 'q phải có ít nhất 2 ký tự.');
    const regex = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: regex }, { code: regex }, { description: regex }];
  }

  const [roles, totalItems, counts] = await Promise.all([
    Role.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    Role.countDocuments(filter),
    User.aggregate([
      { $match: { status: { $ne: 'deleted' } } },
      { $unwind: '$roles' },
      { $group: { _id: '$roles', userCount: { $sum: 1 } } },
    ]),
  ]);
  const countByRole = new Map(counts.map((entry) => [String(entry._id), entry.userCount]));
  const data = roles.map((role) => serializeRole({ ...role, userCount: countByRole.get(String(role._id)) || 0 }));
  return sendList(res, data, page, limit, totalItems);
}));

router.post('/roles', requirePermission('roles:create'), asyncRoute(async (req, res) => {
  allowFields(req.body, ['code', 'name', 'description', 'permissions']);
  const details = [];
  if (typeof req.body.code !== 'string' || !CODE_PATTERN.test(req.body.code.trim())) {
    details.push(fieldIssue('code', 'INVALID_VALUE', 'code debe cumplir ^[a-z][a-z0-9-]{2,49}$.'));
  }
  if (typeof req.body.name !== 'string' || req.body.name.trim().length < 2 || req.body.name.trim().length > 100) {
    details.push(fieldIssue('name', 'INVALID_VALUE', 'name debe tener de 2 a 100 caracteres.'));
  }
  if (req.body.description !== undefined && (typeof req.body.description !== 'string' || req.body.description.length > 500)) {
    details.push(fieldIssue('description', 'INVALID_VALUE', 'description no puede superar 500 caracteres.'));
  }
  if (details.length) throw fail(400, 'VALIDATION_ERROR', 'Dữ liệu vai trò không hợp lệ.', details);
  const permissions = await normalizePermissions(req.body.permissions || []);
  requireGrantable(req.permissions, permissions);
  const code = req.body.code.trim().toLowerCase();
  if (await Role.exists({ code })) throw fail(409, 'ROLE_CODE_EXISTS', 'Mã vai trò đã tồn tại.');

  const role = await Role.create({
    code,
    name: req.body.name.trim(),
    description: (req.body.description || '').trim(),
    permissions,
    isSystem: false,
  });
  res.location(`/api/v1/roles/${role._id}`);
  return res.status(201).json(serializeRole(role));
}));

router.get('/roles/:roleId', requirePermission('roles:read'), asyncRoute(async (req, res) => {
  const role = await getRoleOr404(req.params.roleId);
  const userCount = await User.countDocuments({ roles: role._id, status: { $ne: 'deleted' } });
  return res.json(serializeRole({ ...role.toObject(), userCount }));
}));

router.patch('/roles/:roleId', requirePermission('roles:update'), asyncRoute(async (req, res) => {
  allowFields(req.body, ['name', 'description']);
  if (!Object.keys(req.body).length) throw fail(400, 'VALIDATION_ERROR', 'Gửi ít nhất một trường cần cập nhật.');
  const role = await getRoleOr404(req.params.roleId);
  const details = [];
  if (req.body.name !== undefined && (typeof req.body.name !== 'string' || req.body.name.trim().length < 2 || req.body.name.trim().length > 100)) {
    details.push(fieldIssue('name', 'INVALID_VALUE', 'name phải có từ 2 đến 100 ký tự.'));
  }
  if (req.body.description !== undefined && (typeof req.body.description !== 'string' || req.body.description.length > 500)) {
    details.push(fieldIssue('description', 'INVALID_VALUE', 'description không hợp lệ.'));
  }
  if (details.length) throw fail(400, 'VALIDATION_ERROR', 'Dữ liệu vai trò không hợp lệ.', details);
  if (req.body.name !== undefined) role.name = req.body.name.trim();
  if (req.body.description !== undefined) role.description = req.body.description.trim();
  await role.save();
  const userCount = await User.countDocuments({ roles: role._id, status: { $ne: 'deleted' } });
  return res.json(serializeRole({ ...role.toObject(), userCount }));
}));

router.delete('/roles/:roleId', requirePermission('roles:delete'), asyncRoute(async (req, res) => {
  const role = await getRoleOr404(req.params.roleId);
  if (role.isSystem) throw fail(409, 'SYSTEM_ROLE_PROTECTED', 'Không thể xóa vai trò hệ thống.');
  const inUse = await User.exists({ roles: role._id, status: { $ne: 'deleted' } });
  if (inUse) throw fail(409, 'ROLE_IN_USE', 'Không thể xóa vai trò đang được gán cho người dùng.');
  await role.deleteOne();
  return res.status(204).end();
}));

router.get('/roles/:roleId/permissions', requirePermission('roles:read'), asyncRoute(async (req, res) => {
  const role = await getRoleOr404(req.params.roleId);
  const permissions = await Permission.find({ code: { $in: role.permissions } }).sort({ code: 1 });
  return res.json({ data: permissions.map(serializePermission), meta: { totalItems: permissions.length } });
}));

router.put('/roles/:roleId/permissions', requirePermission('roles:update'), asyncRoute(async (req, res) => {
  allowFields(req.body, ['permissions']);
  const role = await getRoleOr404(req.params.roleId);
  if (role.isSystem) throw fail(409, 'SYSTEM_ROLE_PROTECTED', 'Không thể thay đổi quyền của vai trò hệ thống.');
  if (req.body.permissions === undefined) throw fail(400, 'VALIDATION_ERROR', 'permissions là trường bắt buộc.');
  const permissions = await normalizePermissions(req.body.permissions);
  requireGrantable(req.permissions, permissions);
  role.permissions = permissions;
  await role.save();
  return res.json(serializeRole(role));
}));

router.get('/roles/:roleId/users', requirePermission('roles:read'), asyncRoute(async (req, res) => {
  const role = await getRoleOr404(req.params.roleId);
  const { page, limit } = parsePagination(req.query);
  const [users, totalItems] = await Promise.all([
    User.find({ roles: role._id, status: { $ne: 'deleted' } }).populate('roles').sort({ fullName: 1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments({ roles: role._id, status: { $ne: 'deleted' } }),
  ]);
  return sendList(res, users.map((user) => require('../utils/http').serializeUser(user)), page, limit, totalItems);
}));

module.exports = router;
