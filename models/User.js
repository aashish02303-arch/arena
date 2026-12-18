const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 60
    },

    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },

    password: {
      type: String,
      required: true
    },

    ffUid: {
      type: String,
      default: ''
    },

    bio: {
      type: String,
      default: '',
      maxlength: 160,
      trim: true
    },

    following: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      }
    ],

    agreedToTerms: {
      type: Boolean,
      required: true
    },

    role: {
      type: String,
      enum: ['player', 'admin'],
      default: 'player'
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model('User', userSchema);