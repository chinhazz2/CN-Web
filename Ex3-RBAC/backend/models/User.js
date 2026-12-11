const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    match: /^\S+@\S+\.\S+$/,
  },
  fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  phone: { type: String, default: null, trim: true },
  passwordHash: { type: String, required: true, select: false },
  status: { type: String, enum: ['active', 'locked', 'deleted'], default: 'active', index: true },
  roles: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Role' }],
  lastLoginAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

userSchema.index({ fullName: 1 });
userSchema.index({ status: 1, createdAt: -1 });
userSchema.index({ roles: 1 });

module.exports = mongoose.model('User', userSchema);
