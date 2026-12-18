const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    // stored lowercase so "Rahul" and "rahul" count as the same username
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true }, // bcrypt hash, never the plain password
    ffUid: { type: String, default: '' }, // optional Free Fire UID
    agreedToTerms: { type: Boolean, required: true },
    role: { type: String, enum: ['player', 'admin'], default: 'player' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
