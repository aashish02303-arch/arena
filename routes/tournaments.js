const express = require('express');
const mongoose = require('mongoose');
const Tournament = require('../models/Tournament');
const User = require('../models/User');
const { requireAuth } = require('./auth');
const router = express.Router();

const sizes = { Solo: 1, Duo: 2, Squad: 4, 'Clash Squad': 4 };
const transitions = {
  draft: ['draft', 'open', 'closed', 'cancelled'],
  open: ['open', 'closed', 'live', 'cancelled'],
  closed: ['closed', 'open', 'live', 'cancelled'],
  live: ['live', 'cancelled']
};
const listingProjection = {name:1,mode:1,map:1,startsAt:1,slots:1,prize:1,rules:1,status:1,taken:{$size:'$registrations'}};
const fail = (status, message) => Object.assign(new Error(message), { status });
const requireAdmin = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ message: 'Admin access required.' });
const guarded = handler => [requireAuth, requireAdmin, run(handler)];
function run(handler) {
  return async (req, res) => {
    try { await handler(req, res); }
    catch (err) {
      if (err.name === 'VersionError') return res.status(409).json({ message: 'This tournament changed. Refresh and try again.' });
      if (err.status) return res.status(err.status).json({ message: err.message });
      console.error('Tournament request failed', err.name);
      res.status(500).json({ message: 'Unable to complete the request. Please try again.' });
    }
  };
}
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
function integer(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    throw fail(400, label + ' must be between ' + min + ' and ' + max + '.');
  return value;
}
function string(value, max, label, min = 0) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max)
    throw fail(400, 'Enter a valid ' + label + ' (' + min + '–' + max + ' characters).');
  return value.trim();
}
function effectiveStatus(t) {
  return t.status === 'open' && new Date(t.startsAt) <= new Date() ? 'closed' : t.status;
}
function summary(t) {
  return { id: String(t._id), name: t.name, mode: t.mode, map: t.map,
    startsAt: t.startsAt, slots: t.slots, prize: t.prize, rules: t.rules,
    status: effectiveStatus(t), taken: t.taken ?? t.registrations.length };
}
function publicResults(t) {
  return t.status === 'completed' ? t.registrations.filter(r => r.result).map(r => ({
    username:r.username, teamName:r.teamName, placement:r.result.placement,
    kills:r.result.kills, points:r.result.points
  })).sort((a,b)=>a.placement-b.placement) : [];
}
function adminDetail(t) {
  return { ...summary(t), status: t.status, version: t.__v, roomId:t.roomId || '', roomPassword:t.roomPassword || '',
    roomReleased:t.roomReleased, registrations:t.registrations.map(r=>({
      id:String(r._id), username:r.username, teamName:r.teamName,
      players:r.players.map(p=>({ign:p.ign,uid:p.uid})), joinedAt:r.joinedAt, result:r.result
    })) };
}
async function getTournament(id, admin = false, includeRoom = false) {
  if (!mongoose.isValidObjectId(id)) throw fail(404,'Tournament not found.');
  let q = Tournament.findOne(admin ? {_id:id} : {_id:id, status:{$ne:'draft'}});
  if (includeRoom) q = q.select('+roomId +roomPassword');
  const t = await q;
  if (!t) throw fail(404,'Tournament not found.');
  return t;
}
function parseForm(b, previous) {
  if (!b || typeof b !== 'object') throw fail(400,'Enter tournament details.');
  const name = string(b.name, 80, 'tournament name', 3);
  const map = string(b.map, 40, 'map', 2);
  if (!Object.hasOwn(sizes,b.mode)) throw fail(400,'Select a valid game mode.');
  const startsAt = new Date(b.startsAt);
  if (typeof b.startsAt !== 'string' || !Number.isFinite(startsAt.getTime())) throw fail(400,'Choose a valid start time.');
  const slots = integer(b.slots,2,128,'Slots');
  const prize = integer(b.prize,0,1000000,'Prize pool');
  if (!Array.isArray(b.rules) || b.rules.length > 20) throw fail(400,'Use up to 20 rules.');
  const rules = b.rules.map(line=>string(line,240,'rule',1));
  const status = b.status;
  if (!(previous ? transitions[previous.status] || [] : ['draft','open','closed']).includes(status))
    throw fail(400,'This status change is not allowed.');
  if (status === 'open' && startsAt <= new Date()) throw fail(400,'Open registration requires a future match time.');
  if (previous?.registrations.length && (previous.mode !== b.mode || slots < previous.registrations.length)) {
    throw fail(409,'Keep the mode and enough slots for current registrations.');
  }
  const roomId = string(b.roomId ?? '',80,'room ID');
  const roomPassword = string(b.roomPassword ?? '',80,'room password');
  const roomReleased = b.roomReleased === true && ['closed','live'].includes(status);
  if (b.roomReleased === true && !['closed','live'].includes(status)) throw fail(400,'Close registration or mark the match live before releasing room details.');
  if (roomReleased && (!roomId || !roomPassword)) throw fail(400,'Enter a room ID and password before release.');
  return {name,map,mode:b.mode,startsAt,slots,prize,rules,status,roomId,roomPassword,roomReleased};
}

// Public listings use an explicit projection and never return roster or room credentials.
router.get('/', run(async (req,res)=>{
  const tournaments=await Tournament.aggregate([{$match:{status:{$ne:'draft'}}},{$sort:{startsAt:-1}},{$limit:200},{$project:listingProjection}]);
  const list=tournaments.map(summary);
  list.sort((a,b)=>{
    const order={open:0,closed:1,live:2,completed:3,cancelled:4};
    return order[a.status]-order[b.status] || new Date(a.startsAt)-new Date(b.startsAt);
  });
  res.json(list);
}));
router.get('/rankings', run(async(req,res)=>{
  const rows=await Tournament.aggregate([
    {$match:{status:'completed'}},{$unwind:'$registrations'},
    {$match:{'registrations.result':{$ne:null}}},
    {$group:{_id:'$registrations.captain',username:{$last:'$registrations.username'},
      points:{$sum:'$registrations.result.points'},kills:{$sum:'$registrations.result.kills'},matches:{$sum:1}}},
    {$sort:{points:-1,kills:-1,username:1}},{$limit:100},
    {$project:{_id:0,username:1,points:1}}
  ]);
  res.json(rows);
}));

// Admin APIs: every endpoint checks the current role from MongoDB.
router.get('/admin/overview', ...guarded(async(req,res)=>{
  const [users, tournaments, active, completed, counts] = await Promise.all([
    User.countDocuments(),Tournament.countDocuments(),Tournament.countDocuments({status:{$in:['open','closed','live']}}),
    Tournament.countDocuments({status:'completed'}),
    Tournament.aggregate([{$group:{_id:null,total:{$sum:{$size:'$registrations'}}}}])
  ]);
  res.json({users,tournaments,active,completed,registrations:counts[0]?.total||0});
}));
router.get('/admin/tournaments', ...guarded(async(req,res)=>{
  const list=await Tournament.aggregate([{$sort:{createdAt:-1}},{$limit:200},{$project:listingProjection}]);
  res.json(list.map(t=>({...summary(t),status:t.status})));
}));
router.post('/admin/tournaments', ...guarded(async(req,res)=>{
  const t=await Tournament.create({...parseForm(req.body),createdBy:req.user._id});
  res.status(201).json(adminDetail(t));
}));
router.get('/admin/tournaments/:id', ...guarded(async(req,res)=>{
  res.json(adminDetail(await getTournament(req.params.id,true,true)));
}));
router.put('/admin/tournaments/:id', ...guarded(async(req,res)=>{
  const t=await getTournament(req.params.id,true,true);
  if (typeof req.body?.version !== 'number' || req.body.version !== t.__v)
    throw fail(409,'This tournament changed. Reopen it to edit.');
  const next=parseForm(req.body,t);
  const announce=next.roomReleased&&(!t.roomReleased||t.roomId!==next.roomId||t.roomPassword!==next.roomPassword);
  Object.assign(t,next);
  await t.save();
  if(announce)await User.notify(t.registrations.map(r=>r.captain),'Room details available for '+t.name+'.','/#tournament-'+t.id);
  res.json(adminDetail(t));
}));
router.delete('/admin/tournaments/:id/registrations/:registrationId', ...guarded(async(req,res)=>{
  const t=await getTournament(req.params.id,true);
  if (!['draft','open','closed'].includes(t.status)) throw fail(409,'Registrations cannot be removed after the match starts.');
  const row=t.registrations.id(req.params.registrationId);
  if (!row) throw fail(404,'Registration not found.');
  row.deleteOne();
  await t.save();
  res.json({ok:true});
}));
router.put('/admin/tournaments/:id/results', ...guarded(async(req,res)=>{
  const t=await getTournament(req.params.id,true);
  if (!['closed','live','completed'].includes(t.status)) throw fail(409,'Close registration or start the match before publishing.');
  if (typeof req.body?.version !== 'number' || req.body.version !== t.__v) throw fail(409,'Results changed. Refresh and try again.');
  const rows=req.body.results;
  if (!Array.isArray(rows)||!rows.length||rows.length!==t.registrations.length)
    throw fail(400,'Enter a result for every registered team.');
  const ids=new Set(), places=new Set(), credited=new Set();
  let totalAward=0;
  const handles=new Set();
  for(const row of rows){
    if(!Array.isArray(row?.individuals)||row.individuals.length>4)throw fail(400,'Enter the individual results for each roster.');
    for(const p of row.individuals){
      if(typeof p?.username!=='string'||!/^[a-z0-9_]{0,20}$/.test(p.username))throw fail(400,'Check the player usernames.');
      if(p.username)handles.add(p.username);
    }
  }
  const accounts=new Map((await User.find({username:{$in:[...handles]}},'username').lean()).map(u=>[u.username,u._id]));
  for(const row of rows){
    if (!row || typeof row.id !== 'string' || !mongoose.isValidObjectId(row.id)) throw fail(400,'Invalid result row.');
    const entry=t.registrations.id(row.id);
    if(!entry||ids.has(entry.id)) throw fail(400,'Results must refer to distinct registrations.');
    ids.add(entry.id);
    const placement=integer(row.placement,1,rows.length,'Placement');
    if(places.has(placement)) throw fail(400,'Each placement must be unique.');
    places.add(placement);
    if(row.individuals.length!==entry.players.length)throw fail(400,'Complete each roster.');
    const individuals=row.individuals.map((p,i)=>{
      const username=i===0?entry.username:p.username;
      const account=i===0?entry.captain:accounts.get(username);
      if(username&&!account)throw fail(400,'Unknown player @'+username);
      if(account){
        if(credited.has(String(account)))throw fail(400,'Only one result per player is allowed.');
        credited.add(String(account));
      }
      const award=integer(p.award,0,t.prize,'Prize');
      totalAward+=award;
      return {username,account,kills:integer(p.kills,0,10000,'Kills'),award};
    });
    entry.result={placement,individuals,kills:individuals.reduce((n,x)=>n+x.kills,0),points:integer(row.points,0,100000,'Points')};
  }
  if(totalAward>t.prize) throw fail(400,'Total awards exceed the tournament prize pool.');
  t.status='completed';t.roomReleased=false;
  await t.save();
  res.json({ok:true});
}));
router.get('/admin/users', ...guarded(async(req,res)=>{
  const q=String(req.query.q||'').trim().toLowerCase();
  if(q.length>80) throw fail(400,'Search is too long.');
  const escaped=q.replace(/[.*+?^$\x7B\x7D()|\[\]\\]/g,'\\$&');
  const filter=q?{$or:[{username:{$regex:escaped}},{email:{$regex:escaped}},{fullName:{$regex:escaped,$options:'i'}}]}:{};
  const page=Math.max(1,Math.min(100000,parseInt(req.query.page,10)||1));
  const [users,total]=await Promise.all([
    User.find(filter,'username fullName email ffUid role createdAt -_id').sort({createdAt:-1}).skip((page-1)*25).limit(25).lean(),
    User.countDocuments(filter)
  ]);
  res.json({users,total,page});
}));

router.get('/:id', run(async(req,res)=>{
  const t=await getTournament(req.params.id);
  res.json({...summary(t),results:publicResults(t)});
}));
router.get('/:id/mine', requireAuth, run(async(req,res)=>{
  const t=await getTournament(req.params.id,false,true);
  const entry=t.registrations.find(r=>r.captain.equals(req.user._id));
  const room=entry && t.roomReleased && ['closed','live'].includes(effectiveStatus(t)) ?
    {id:t.roomId,password:t.roomPassword}:null;
  res.json({registration:entry?{teamName:entry.teamName,players:entry.players}:null,room});
}));
router.post('/:id/join', requireAuth, run(async(req,res)=>{
  const t=await getTournament(req.params.id);
  if(effectiveStatus(t)!=='open') throw fail(409,'Registration is closed.');
  const teamName=string(req.body?.teamName,60,'team name',2);
  const players=req.body.players;
  if(!Array.isArray(players)||players.length!==sizes[t.mode]) throw fail(400,'Enter the full roster for this mode.');
  const roster=players.map(p=>{
    const ign=string(p?.ign,40,'in-game name',1),uid=string(p?.uid,12,'Free Fire UID',9);
    if(!/^\d{9,12}$/.test(uid))throw fail(400,'UIDs must contain 9 to 12 digits.');
    return {ign,uid};
  });
  const uids=roster.map(p=>p.uid);
  if(new Set(uids).size!==uids.length)throw fail(400,'Each roster UID must be different.');
  if(t.registrations.some(r=>r.captain.equals(req.user._id)))throw fail(409,'You are already registered.');
  if(t.registrations.some(r=>r.players.some(p=>uids.includes(p.uid))))throw fail(409,'A roster UID is already registered in this tournament.');
  if(t.registrations.length>=t.slots)throw fail(409,'Tournament is full.');
  // Optimistic concurrency prevents two overlapping signups taking the final slot.
  t.registrations.push({captain:req.user._id,username:req.user.username,teamName,players:roster});
  await t.save();
  await User.notify([req.user._id],'Registration confirmed for '+t.name+'.','/#tournament-'+t.id);
  res.status(201).json({ok:true});
}));
router.delete('/:id/join', requireAuth, run(async(req,res)=>{
  const t=await getTournament(req.params.id);
  if(effectiveStatus(t)!=='open')throw fail(409,'Registration is closed.');
  const entry=t.registrations.find(r=>r.captain.equals(req.user._id));
  if(!entry)throw fail(404,'Registration not found.');
  entry.deleteOne();await t.save();res.json({ok:true});
}));
module.exports=router;