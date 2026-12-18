const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    // stored lowercase so "Rahul" and "rahul" count as the same username
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true }, // bcrypt hash, never the plain password
    ffUid: { type: String, default: '' }, // optional Free Fire UID
    bio: { type: String, default: "", maxlength: 160, trim: true },
    showStats: {type:Boolean, default:false},
    alerts: {type:[new mongoose.Schema({
      text:String, link:String, at:{type:Date, default:Date.now},
      read:{type:Boolean, default:false}
    })], default:[], select:false},
    following: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    agreedToTerms: { type: Boolean, required: true },
    role: { type: String, enum: ['player', 'admin'], default: 'player' },
  },
  { timestamps: true }
);

// Keep the most recent 50 messages. Do not turn a committed signup into a failed response.
userSchema.statics.notify = async function(ids,text,link) {
  if(!ids.length) return;
  try {
    await this.updateMany({_id:{$in:ids}},{$push:{alerts:{
      $each:[{text,link,at:new Date(),read:false}],$slice:-50
    }}},{timestamps:false});
  } catch(e) { console.error('Inbox write failed',e.name); }
};
module.exports = mongoose.model('User', userSchema);