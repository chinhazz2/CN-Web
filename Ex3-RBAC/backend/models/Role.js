const mongoose = require('mongoose');

const roleSchema = new mongoose.Schema({
  code: {
    type: String,
    required: true,
    unique: true,
    immutable: true,
    lowercase: true,
    trim: true,
    match: /^[a-z][a-z0-9-]{2,49}$/,
  },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  description: { type: String, default: '', trim: true, maxlength: 500 },
  isSystem: { type: Boolean, default: false },
  permissions: { type: [String], default: [] },
}, { timestamps: true, versionKey: false });

roleSchema.index({ name: 1 });

module.exports = mongoose.model('Role', roleSchema);
