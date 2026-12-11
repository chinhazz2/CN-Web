const express = require('express');
const crypto = require('crypto');
const Permission = require('../models/Permission');
const { asyncRoute, serializePermission, sendList } = require('../utils/http');
const { requirePermission } = require('../middleware/auth');

const router = express.Router();

router.get('/permissions', requirePermission('permissions:read'), asyncRoute(async (req, res) => {
  const permissions = (await Permission.find().sort({ resource: 1, action: 1 })).map(serializePermission);
  const payload = { data: permissions, meta: { page: 1, limit: permissions.length || 1, totalItems: permissions.length, totalPages: permissions.length ? 1 : 0 } };
  const tag = `"${crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')}"`;
  res.set('ETag', tag);
  res.set('Cache-Control', 'private, max-age=0, must-revalidate');
  if (req.get('If-None-Match') === tag) return res.status(304).end();
  return res.json(payload);
}));

module.exports = router;
