const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { authenticate, authSecret } = require('../middleware/auth');
const { asyncRoute, fail, serializeUser } = require('../utils/http');
const { allowFields, fieldIssue, requiredFields, validateEmail, validatePassword, validatePhone } = require('../utils/rbac');

const router = express.Router();

function expirySeconds(value) {
  const text = String(value || '1h');
  const match = text.match(/^(\d+)(s|m|h|d)?$/i);
  if (!match) return 3600;
  const amount = Number(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  return amount * ({ s: 1, m: 60, h: 3600, d: 86400 }[unit]);
}

router.post('/auth/tokens', asyncRoute(async (req, res) => {
  allowFields(req.body, ['grantType', 'email', 'password']);
  requiredFields(req.body, ['grantType', 'email', 'password']);
  const details = [];
  if (req.body.grantType !== 'password') details.push(fieldIssue('grantType', 'INVALID_VALUE', 'grantType phải là password.'));
  if (!validateEmail(req.body.email)) details.push(fieldIssue('email', 'INVALID_VALUE', 'Email không đúng định dạng.'));
  if (typeof req.body.password !== 'string') details.push(fieldIssue('password', 'INVALID_VALUE', 'Mật khẩu không hợp lệ.'));
  if (details.length) throw fail(400, 'VALIDATION_ERROR', 'Dữ liệu đăng nhập không hợp lệ.', details);

  const email = req.body.email.trim().toLowerCase();
  const user = await User.findOne({ email, status: { $ne: 'deleted' } }).select('+passwordHash').populate('roles');
  const passwordMatches = user ? await bcrypt.compare(req.body.password, user.passwordHash) : false;
  if (!user || !passwordMatches) throw fail(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
  if (user.status === 'locked') throw fail(403, 'ACCOUNT_LOCKED', 'Tài khoản đang bị khóa.');

  user.lastLoginAt = new Date();
  await user.save();
  const expiresIn = process.env.JWT_EXPIRES_IN || '1h';
  const accessToken = jwt.sign({ sub: String(user._id) }, authSecret(), { expiresIn });
  return res.status(200).json({ tokenType: 'Bearer', accessToken, expiresIn: expirySeconds(expiresIn) });
}));

router.get('/me', authenticate, asyncRoute(async (req, res) => {
  return res.json({ ...serializeUser(req.user), permissions: [...req.permissions] });
}));

router.patch('/me', authenticate, asyncRoute(async (req, res) => {
  allowFields(req.body, ['fullName', 'phone']);
  if (!Object.keys(req.body).length) throw fail(400, 'VALIDATION_ERROR', 'Gửi ít nhất một trường cần cập nhật.');
  const details = [];
  if (req.body.fullName !== undefined && (typeof req.body.fullName !== 'string' || req.body.fullName.trim().length < 2 || req.body.fullName.trim().length > 100)) {
    details.push(fieldIssue('fullName', 'INVALID_VALUE', 'Họ tên phải có từ 2 đến 100 ký tự.'));
  }
  if (req.body.phone !== undefined && !validatePhone(req.body.phone)) {
    details.push(fieldIssue('phone', 'INVALID_VALUE', 'Số điện thoại phải theo định dạng E.164.'));
  }
  if (details.length) throw fail(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.', details);
  if (req.body.fullName !== undefined) req.user.fullName = req.body.fullName.trim();
  if (req.body.phone !== undefined) req.user.phone = req.body.phone ? req.body.phone.trim() : null;
  await req.user.save();
  await req.user.populate('roles');
  return res.json({ ...serializeUser(req.user), permissions: [...req.permissions] });
}));

router.put('/me/password', authenticate, asyncRoute(async (req, res) => {
  allowFields(req.body, ['currentPassword', 'newPassword']);
  requiredFields(req.body, ['currentPassword', 'newPassword']);
  const user = await User.findById(req.user._id).select('+passwordHash');
  const matches = await bcrypt.compare(req.body.currentPassword, user.passwordHash);
  if (!matches) throw fail(401, 'INVALID_CREDENTIALS', 'Mật khẩu hiện tại không đúng.');
  if (!validatePassword(req.body.newPassword)) {
    throw fail(400, 'VALIDATION_ERROR', 'Mật khẩu mới chưa đủ mạnh.', [
      fieldIssue('newPassword', 'WEAK_PASSWORD', 'Mật khẩu cần ít nhất 8 ký tự, có chữ hoa, chữ số và ký tự đặc biệt.'),
    ]);
  }
  user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
  await user.save();
  return res.status(204).end();
}));

module.exports = router;
