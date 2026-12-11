require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Permission = require('./models/Permission');
const Role = require('./models/Role');
const User = require('./models/User');

const permissionRows = [
  ['users:read', 'Xem người dùng', 'Xem danh sách và chi tiết người dùng'],
  ['users:create', 'Tạo người dùng', 'Tạo tài khoản người dùng'],
  ['users:update', 'Cập nhật người dùng', 'Sửa thông tin, khóa hoặc mở khóa người dùng'],
  ['users:delete', 'Xóa người dùng', 'Xóa mềm người dùng'],
  ['roles:read', 'Xem vai trò', 'Xem vai trò và quyền của vai trò'],
  ['roles:create', 'Tạo vai trò', 'Tạo vai trò mới'],
  ['roles:update', 'Cập nhật vai trò', 'Sửa vai trò và thay bộ quyền'],
  ['roles:delete', 'Xóa vai trò', 'Xóa vai trò tự tạo chưa được sử dụng'],
  ['roles:assign', 'Gán vai trò', 'Gán hoặc gỡ vai trò cho người dùng'],
  ['permissions:read', 'Xem danh mục quyền', 'Xem các quyền cố định trong hệ thống'],
].map(([code, name, description]) => {
  const [resource, action] = code.split(':');
  return { code, name, description, resource, action };
});

const allCodes = permissionRows.map((permission) => permission.code);
const roleRows = [
  { code: 'super-admin', name: 'Quản trị viên hệ thống', description: 'Toàn quyền quản trị RBAC.', permissions: allCodes },
  { code: 'user-manager', name: 'Quản lý người dùng', description: 'Quản lý tài khoản và gán vai trò phù hợp.', permissions: ['users:read', 'users:create', 'users:update', 'roles:read', 'roles:assign', 'permissions:read'] },
  { code: 'auditor', name: 'Kiểm toán viên', description: 'Chỉ xem người dùng, vai trò và danh mục quyền.', permissions: ['users:read', 'roles:read', 'permissions:read'] },
  { code: 'member', name: 'Thành viên', description: 'Tài khoản cơ bản, không có quyền quản trị.', permissions: [] },
].map((role) => ({ ...role, isSystem: true }));

const demoAccounts = [
  { key: 'ADMIN', email: 'admin@rbac.local', password: 'Admin@2026', fullName: 'Demo Super Admin', role: 'super-admin' },
  { key: 'MANAGER', email: 'manager@rbac.local', password: 'Manager@2026', fullName: 'Demo User Manager', role: 'user-manager' },
  { key: 'AUDITOR', email: 'auditor@rbac.local', password: 'Auditor@2026', fullName: 'Demo Auditor', role: 'auditor' },
  { key: 'MEMBER', email: 'member@rbac.local', password: 'Member@2026', fullName: 'Demo Member', role: 'member' },
];

async function seed() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  if (process.env.NODE_ENV === 'production') {
    const missing = demoAccounts.filter((account) => !process.env[`SEED_${account.key}_PASSWORD`]);
    if (missing.length) throw new Error('Production seed requires a unique SEED_*_PASSWORD for each demo account.');
  }
  await mongoose.connect(process.env.MONGODB_URI);
  await Permission.bulkWrite(permissionRows.map((permission) => ({
    updateOne: { filter: { code: permission.code }, update: { $set: permission }, upsert: true },
  })));

  const roleByCode = new Map();
  for (const row of roleRows) {
    const role = await Role.findOneAndUpdate(
      { code: row.code },
      { $set: { name: row.name, description: row.description, permissions: row.permissions, isSystem: true } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    roleByCode.set(row.code, role);
  }

  for (const account of demoAccounts) {
    const email = (process.env[`SEED_${account.key}_EMAIL`] || account.email).trim().toLowerCase();
    const password = process.env[`SEED_${account.key}_PASSWORD`] || account.password;
    const passwordHash = await bcrypt.hash(password, 12);
    await User.findOneAndUpdate(
      { email },
      {
        $set: {
          email,
          fullName: account.fullName,
          phone: null,
          passwordHash,
          status: 'active',
          roles: [roleByCode.get(account.role)._id],
        },
        $setOnInsert: { lastLoginAt: null },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
  }
  console.log(`Seeded ${permissionRows.length} permissions, ${roleRows.length} system roles, and ${demoAccounts.length} demo accounts.`);
}

seed().catch((error) => {
  console.error('Seed failed:', error.message);
  process.exitCode = 1;
}).finally(async () => {
  if (mongoose.connection.readyState) await mongoose.disconnect();
});
