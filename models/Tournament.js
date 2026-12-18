const mongoose = require('mongoose');
const { Schema } = mongoose;

const playerSchema = new Schema({
  ign: { type: String, required: true, maxlength: 40 },
  uid: { type: String, required: true, match: /^\d{9,12}$/ }
}, { _id: false });

const registrationSchema = new Schema({
  captain: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  username: { type: String, required: true },
  teamName: { type: String, required: true, maxlength: 60 },
  players: { type: [playerSchema], required: true },
  joinedAt: { type: Date, default: Date.now },
  result: {
    type: new Schema({
      individuals: {type:[new Schema({
        username:String, account:{type:Schema.Types.ObjectId,ref:'User'},
        kills:Number, award:Number
      },{_id:false})],default:undefined},
      placement: { type: Number, required: true },
      kills: { type: Number, required: true },
      points: { type: Number, required: true }
    }, { _id: false }),
    default: null
  }
});

const tournamentSchema = new Schema({
  name: { type: String, required: true, maxlength: 80 },
  mode: { type: String, required: true, enum: ['Solo', 'Duo', 'Squad', 'Clash Squad'] },
  map: { type: String, required: true, maxlength: 40 },
  startsAt: { type: Date, required: true },
  slots: { type: Number, required: true, min: 2, max: 128 },
  prize: { type: Number, default: 0, min: 0, max: 1000000 },
  rules: { type: [String], default: [] },
  status: { type: String, required: true, enum: ['draft', 'open', 'closed', 'live', 'completed', 'cancelled'], default: 'draft' },
  roomId: { type: String, default: '', maxlength: 80, select: false },
  roomPassword: { type: String, default: '', maxlength: 80, select: false },
  roomReleased: { type: Boolean, default: false },
  registrations: { type: [registrationSchema], default: [] },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true, optimisticConcurrency: true });

tournamentSchema.index({status:1, startsAt:1});
tournamentSchema.index({'registrations.captain':1,status:1});
tournamentSchema.index({'registrations.result.individuals.account':1,status:1});
module.exports = mongoose.model('Tournament', tournamentSchema);