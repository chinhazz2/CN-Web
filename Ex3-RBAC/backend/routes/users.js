const express = require('express');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const Role = require('../models/Role');
const { asyncRoute, fail, serializeRole, serializeUser, sendList } = require('../utils/http');
const { requirePermission } = require('../middleware/auth');
const {
  allowFields, escapeRegex, fieldIssue, parsePagination, parseSort,
  requireGrantable, requireObjectId, validateEmail, validatePassword, validatePhone,
} = require('../utils/rbac');

const router = express.Router();

async function getUserOr404(id) {
  requireObjectId(id, 'USER_NOT_FOUND', 'Không tìm thấy người dùng.');
  const user = await User.findOne({ _id: id, status: { $ne: 'deleted' } }).populate('roles');
  if (!user) throw fail(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng.');
  return user;
}

async function getRoleOr404(id) {
  requireObjectId(id, 'ROLE_NOT_FOUND', 'Không tìm thấy vai trò.');
  const role = await Role.findById(id);
  if (!role) throw fail(404, 'ROLE_NOT_FOUND', 'Không tìm thấy vai trò.');
  return role;
}

async function requireActiveAdminRemains(user, nextRoles, nextStatus) {
  if (user.status !== 'active') return;
  const adminRole = await Role.findOne({ code: 'super-admin' });
  if (!adminRole || !user.roles.some((role) => String(role._id || role) === String(adminRole._id))) return;
  const stillHasAdmin = nextStatus === 'active' && (nextRoles || []).some((role) => String(role._id || role) === String(adminRole._id));
  if (!stillHasAdmin) {
    const count = await User.countDocuments({ status: 'active', roles: adminRole._id });
    if (count <= 1) throw fail(409, 'LAST_SUPER_ADMIN', 'Hệ thống phải luôn còn ít nhất một super-admin đang hoạt động.');
  }
}

async function resolveRoleIds(roleIds) {
  if (!Array.isArray(roleIds) || roleIds.some((id) => typeof id !== 'string' || !mongoose.Types.ObjectId.isValid(id))) {
    throw fail(400, 'ROLE_NOT_FOUND', 'Danh sách roleIds không hợp lệ.');
  }
  const uniqueIds = [...new Set(roleIds.map(String))];
  const roles = await Role.find({ _id: { $in: uniqueIds } });
  if (roles.length !== uniqueIds.length) throw fail(400, 'ROLE_NOT_FOUND', 'Một hoặc nhiều vai trò không tồn tại.');
  return roles;
}

function validateUserFields(body, isCreate) {
  const details = [];
  if (body.email !== undefined && !validateEmail(body.email)) details.push(fieldIssue('email', 'INVALID_VALUE', 'Email không đúng định dạng.'));
  if (isCreate && body.email === undefined) details.push(fieldIssue('email', 'REQUIRED', 'Email là bắt buộc.'));
  if (body.fullName !== undefined && (typeof body.fullName !== 'string' || body.fullName.trim().length < 2 || body.fullName.trim().length > 100)) {
    details.push(fieldIssue('fullName', 'INVALID_VALUE', 'Họ tên phải có từ 2 đến 100 ký tự.'));
  }
  if (isCreate && body.fullName === undefined) details.push(fieldIssue('fullName', 'REQUIRED', 'Họ tên là bắt buộc.'));
  if (body.phone !== undefined && !validatePhone(body.phone)) details.push(fieldIssue('phone', 'INVALID_VALUE', 'Số điện thoại phải theo định dạng E.164.'));
  if (isCreate && !validatePassword(body.password)) details.push(fieldIssue('password', 'WEAK_PASSWORD', 'Mật khẩu cần ít nhất 8 ký tự, chữ hoa, chữ số và ký tự đặc biệt.'));
  if (isCreate && body.password === undefined) details.push(fieldIssue('password', 'REQUIRED', 'Mật khẩu là bắt buộc.'));
  if (body.status !== undefined && !['active', 'locked'].includes(body.status)) details.push(fieldIssue('status', 'INVALID_VALUE', 'status chỉ nhận active hoặc locked.'));
  return details;
}

router.get('/users', requirePermission('users:read'), asyncRoute(async (req, res) => {
  const allowedQuery = ['q', 'status', 'roleId', 'sort', 'page', 'limit'];
  const unexpected = Object.keys(req.query).filter((key) => !allowedQuery.includes(key));
  if (unexpected.length) throw fail(400, 'INVALID_QUERY_PARAMETER', `Tham số không được hỗ trợ: ${unexpected.join(', ')}.`);
  const { page, limit } = parsePagination(req.query);
  const sort = parseSort(req.query.sort, ['fullName', 'email', 'createdAt', 'lastLoginAt'], { createdAt: -1 });
  const filter = { status: { $ne: 'deleted' } };

  if (req.query.q !== undefined) {
    const q = String(req.query.q).trim();
    if (q.length < 2) throw fail(400, 'INVALID_QUERY_PARAMETER', 'q phải có ít nhất 2 ký tự.');
    const regex = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ fullName: regex }, { email: regex }];
  }
  if (req.query.status !== undefined) {
    if (!['active', 'locked'].includes(String(req.query.status))) throw fail(400, 'INVALID_QUERY_PARAMETER', 'status chỉ nhận active hoặc locked.');
    filter.status = String(req.query.status);
  }
  if (req.query.roleId !== undefined) {
    if (!mongoose.Types.ObjectId.isValid(String(req.query.roleId))) throw fail(400, 'INVALID_QUERY_PARAMETER', 'roleId phải là ObjectId hợp lệ.');
    filter.roles = String(req.query.roleId);
  }

  const [users, totalItems] = await Promise.all([
    User.find(filter).populate('roles').sort(sort).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter),
  ]);
  return sendList(res, users.map(serializeUser), page, limit, totalItems);
}));

router.post('/users', requirePermission('users:create'), asyncRoute(async (req, res) => {
  allowFields(req.body, ['email', 'fullName', 'phone', 'password', 'roleIds']);
  const details = validateUserFields(req.body, true);
  if (req.body.roleIds !== undefined && !Array.isArray(req.body.roleIds)) {
    details.push(fieldIssue('roleIds', 'INVALID_VALUE', 'roleIds phải là một mảng.'));
  }
  if (details.length) throw fail(400, 'VALIDATION_ERROR', 'Dữ liệu người dùng không hợp lệ.', details);

  const email = req.body.email.trim().toLowerCase();
  if (await User.exists({ email })) throw fail(409, 'EMAIL_ALREADY_EXISTS', 'Email đã tồn tại.');

  let roles;
  if (Array.isArray(req.body.roleIds) && req.body.roleIds.length) {
    if (!req.permissions.includes('roles:assign')) throw fail(403, 'FORBIDDEN', 'Bạn không có quyền gán vai trò khi tạo người dùng.');
    roles = await resolveRoleIds(req.body.roleIds);
    requireGrantable(req.permissions, roles.flatMap((role) => role.permissions));
  } else {
    const member = await Role.findOne({ code: 'member' });
    if (!member) throw fail(500, 'INTERNAL_ERROR', 'Vai trò mặc định member chưa được khởi tạo.');
    roles = [member];
  }

  const user = await User.create({
    email,
    fullName: req.body.fullName.trim(),
    phone: req.body.phone ? req.body.phone.trim() : null,
    passwordHash: await bcrypt.hash(req.body.password, 12),
    roles: roles.map((role) => role._id),
    status: 'active',
  });
  await user.populate('roles');
  res.location(`/api/v1/users/${user._id}`);
  return res.status(201).json(serializeUser(user));
}));

router.get('/users/:userId', requirePermission('users:read'), asyncRoute(async (req, res) => {
  return res.json(serializeUser(await getUserOr404(req.params.userId)));
}));

router.patch('/users/:userId', requirePermission('users:update'), asyncRoute(async (req, res) => {
  allowFields(req.body, ['email', 'fullName', 'phone', 'status']);
  if (!Object.keys(req.body).length) throw fail(400, 'VALIDATION_ERROR', 'Gửi ít nhất một trường cần cập nhật.');
  const user = await getUserOr404(req.params.userId);
  const details = validateUserFields(req.body, false);
  if (details.length) throw fail(400, 'VALIDATION_ERROR', 'Dữ liệu người dùng không hợp lệ.', details);

  if (req.body.status === 'locked' && String(user._id) === String(req.user._id)) {
    throw fail(403, 'SELF_ACTION_FORBIDDEN', 'Bạn không thể tự khóa tài khoản của mình.');
  }
  const nextStatus = req.body.status === undefined ? user.status : req.body.status;
  await requireActiveAdminRemains(user, user.roles, nextStatus);

  if (req.body.email !== undefined) {
    const email = req.body.email.trim().toLowerCase();
    if (await User.exists({ email, _id: { $ne: user._id } })) throw fail(409, 'EMAIL_ALREADY_EXISTS', 'Email đã tồn tại.');
    user.email = email;
  }
  if (req.body.fullName !== undefined) user.fullName = req.body.fullName.trim();
  if (req.body.phone !== undefined) user.phone = req.body.phone ? req.body.phone.trim() : null;
  if (req.body.status !== undefined) user.status = req.body.status;
  await user.save();
  await user.populate('roles');
  return res.json(serializeUser(user));
}));

router.delete('/users/:userId', requirePermission('users:delete'), asyncRoute(async (req, res) => {
  const user = await getUserOr404(req.params.userId);
  if (String(user._id) === String(req.user._id)) throw fail(403, 'SELF_ACTION_FORBIDDEN', 'Bạn không thể tự xóa tài khoản của mình.');
  await requireActiveAdminRemains(user, [], user.status);
  user.status = 'deleted';
  await user.save();
  return res.status(204).end();
}));

router.get('/users/:userId/roles', requirePermission('users:read'), asyncRoute(async (req, res) => {
  const user = await getUserOr404(req.params.userId);
  const roles = (user.roles || []).map(serializeRole);
  return res.json({ data: roles, meta: { totalItems: roles.length } });
}));

router.put('/users/:userId/roles/:roleId', requirePermission('roles:assign'), asyncRoute(async (req, res) => {
  const user = await getUserOr404(req.params.userId);
  const role = await getRoleOr404(req.params.roleId);
  requireGrantable(req.permissions, role.permissions);
  const alreadyAssigned = user.roles.some((item) => String(item._id || item) === String(role._id));
  if (!alreadyAssigned) {
    user.roles.push(role._id);
    await user.save();
  }
  return res.status(204).end();
}));

router.delete('/users/:userId/roles/:roleId', requirePermission('roles:assign'), asyncRoute(async (req, res) => {
  const user = await getUserOr404(req.params.userId);
  const role = await getRoleOr404(req.params.roleId);
  if (String(user._id) === String(req.user._id)) throw fail(403, 'SELF_ACTION_FORBIDDEN', 'Bạn không thể tự gỡ vai trò của mình.');
  requireGrantable(req.permissions, role.permissions);
  const hasRole = user.roles.some((item) => String(item._id || item) === String(role._id));
  if (hasRole) {
    await requireActiveAdminRemains(user, user.roles.filter((item) => String(item._id || item) !== String(role._id)), user.status);
    user.roles = user.roles.filter((item) => String(item._id || item) !== String(role._id));
    await user.save();
  }
  return res.status(204).end();
}));

router.get('/users/:userId/permissions', requirePermission('users:read'), asyncRoute(async (req, res) => {
  const user = await getUserOr404(req.params.userId);
  const sources = new Map();
  for (const role of user.roles) {
    for (const code of role.permissions || []) {
      if (!sources.has(code)) sources.set(code, []);
      sources.get(code).push({ id: String(role._id), code: role.code, name: role.name });
    }
  }
  const permissions = [...sources.keys()].sort().map((code) => ({ code, roles: sources.get(code) }));
  return res.json({ data: permissions, meta: { totalItems: permissions.length } });
}));

module.exports = router;
