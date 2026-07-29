
const express=require('express'), http=require('http'), path=require('path'), fs=require('fs');
const {PNG}=require('pngjs'); const {Server}=require('socket.io');
const app=express(), server=http.createServer(app), io=new Server(server,{cors:{origin:'*'}});
const PORT=process.env.PORT||3000; app.use(express.static(path.join(__dirname,'public')));
const WORLD={width:1536,height:1024};
const BALL=10, MAX_PLAYERS=10, TICK=1000/60, SNAP=1000/20, POWER=485, STOP=6, GRAV=1220, HOLE_R=18;
const FRICTION=.985, ROUGH=.946, SAND=.922;
const colours=['#ffffff','#ff4f6d','#4dd0e1','#ffd166','#b892ff','#62d2a2','#ff9f1c','#c7f464','#7c9cff','#f4a261'];
const boundary=[{x:0,y:0,w:1536,h:20},{x:0,y:1004,w:1536,h:20},{x:0,y:0,w:20,h:1024},{x:1516,y:0,w:20,h:1024}];
const holeNames=['River Bend','Quarry Ridge','Twin Lakes','Forest Run','The Highlands','Horseshoe Lake','Canyon Pass','Windmill Meadow','Grand Lake Finish'];
const pars=[4,3,5,4,3,5,4,4,5], dists=['340m','175m','520m','360m','210m','500m','380m','320m','550m'];
const winds=[{x:7,y:-4},{x:-9,y:11},{x:6,y:4},{x:2,y:7},{x:16,y:-13},{x:10,y:5},{x:-6,y:-3},{x:8,y:3},{x:6,y:-5}];
const courses=Array.from({length:9},(_,i)=>({
  name:holeNames[i], par:pars[i], distance:dists[i], map:`maps/hole${i+1}.png`, zone:`zones/hole${i+1}.png`,
  start:{x:120,y:880}, hole:{x:1280,y:160}, wind:winds[i], powerMult:i===8?3:1,
  theme:i===8?'Hole 9 has 300% shot range for the lake carry.':'Clean artwork is displayed while the boundary template is used invisibly for physics.'
}));
const masks={};
for(let i=0;i<courses.length;i++){
  const fp=path.join(__dirname,'public',courses[i].zone);
  if(fs.existsSync(fp)){
    masks[i]=PNG.sync.read(fs.readFileSync(fp));
    const auto=scanStartHole(masks[i]);
    if(auto.start) courses[i].start=auto.start;
    if(auto.hole) courses[i].hole=auto.hole;
  }
}
function components(png,test){
  const seen=new Uint8Array(png.width*png.height), comps=[];
  for(let sy=0; sy<png.height; sy++) for(let sx=0; sx<png.width; sx++){
    const start=sy*png.width+sx; if(seen[start]) continue;
    const idx=start*4, r=png.data[idx], g=png.data[idx+1], b=png.data[idx+2];
    if(!test(r,g,b)){seen[start]=1; continue;}
    let q=[start], qi=0, count=0, sumX=0, sumY=0, minX=sx, maxX=sx, minY=sy, maxY=sy; seen[start]=1;
    while(qi<q.length){
      const n=q[qi++], x=n%png.width, y=Math.floor(n/png.width); count++; sumX+=x; sumY+=y; if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;
      const ns=[n-1,n+1,n-png.width,n+png.width];
      for(const nn of ns){ if(nn<0||nn>=png.width*png.height||seen[nn]) continue; const nx=nn%png.width, ny=Math.floor(nn/png.width); if(Math.abs(nx-x)+Math.abs(ny-y)!==1) continue; const ii=nn*4, rr=png.data[ii], gg=png.data[ii+1], bb=png.data[ii+2]; if(test(rr,gg,bb)){seen[nn]=1; q.push(nn)} else seen[nn]=1; }
    }
    if(count>20) comps.push({count,x:Math.round(sumX/count),y:Math.round(sumY/count),w:maxX-minX+1,h:maxY-minY+1});
  }
  return comps.sort((a,b)=>b.count-a.count);
}
function scanStartHole(png){
  const pink=components(png,(r,g,b)=>r>190&&g<90&&b>160);
  const yellow=components(png,(r,g,b)=>r>220&&g>185&&b<135);
  let start=pink[0]?{x:pink[0].x,y:pink[0].y}:null;
  let hole=null;
  if(yellow.length){
    const compact=yellow.filter(c=>c.count<2500).sort((a,b)=>a.count-b.count);
    const h=compact[0]||yellow[yellow.length-1]; hole={x:h.x,y:h.y};
    if(!start && yellow.length>1){ const s=yellow[0]; start={x:s.x,y:s.y}; }
  }
  return {start,hole};
}
function zoneAt(idx,x,y){
  const png=masks[idx]; if(!png)return 'course';
  const px=Math.max(0,Math.min(png.width-1,Math.round(x))), py=Math.max(0,Math.min(png.height-1,Math.round(y)));
  const i=(png.width*py+px)*4, r=png.data[i], g=png.data[i+1], b=png.data[i+2];
  if(r>200&&g<115&&b<115)return 'out';
  if(r<95&&g>135&&b>160)return 'water';
  if(r<110&&g>115&&b<115)return 'sand';
  if(r>220&&g>185&&b<135)return 'course';
  if(r>190&&g<100&&b>150)return 'course';
  if(r>190&&g>190&&b>180)return 'course';
  return 'rough';
}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function circRect(cx,cy,cr,r){let nx=clamp(cx,r.x,r.x+r.w),ny=clamp(cy,r.y,r.y+r.h),dx=cx-nx,dy=cy-ny;return dx*dx+dy*dy<=cr*cr}
function stopped(p){return Math.hypot(p.vx,p.vy)<STOP&&Math.abs(p.vz)<25&&p.z<1}
function code(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let c;do{c=Array.from({length:4},()=>chars[Math.floor(Math.random()*chars.length)]).join('')}while(rooms.has(c));return c}
function clean(n){return String(n||'Player').trim().slice(0,18)||'Player'}
function scores(){return Array(9).fill(0)} function off(i){return{x:(i%5-2)*18,y:(Math.floor(i/5)-.5)*18}} function cr(room){return courses[room.holeIndex]}
const rooms=new Map(), socketToRoom=new Map();
function reset(room,p){let c=cr(room),i=[...room.players.keys()].indexOf(p.id),o=off(Math.max(0,i));Object.assign(p,{x:c.start.x+o.x,y:c.start.y+o.y,vx:0,vy:0,z:0,vz:0,holed:false,strokes:0,shotStart:{x:c.start.x+o.x,y:c.start.y+o.y},settled:false,club:null,redPenaltyArmed:true})}
function pub(room){return{code:room.code,hostId:room.hostId,status:room.status,holeIndex:room.holeIndex,countdown:room.nextHoleAt?Math.max(0,Math.ceil((room.nextHoleAt-Date.now())/1000)):0,world:WORLD,boundary,holeR:HOLE_R,finishR1:HOLE_R*3.35,finishR2:HOLE_R*5.45,course:cr(room),players:[...room.players.values()].map(p=>({id:p.id,name:p.name,colour:p.colour,x:Math.round(p.x),y:Math.round(p.y),vx:p.vx,vy:p.vy,z:Math.round(p.z),holed:p.holed,strokes:p.strokes,score:p.score,club:p.club}))}}
function join(sock,room,name){let p={id:sock.id,name:clean(name),colour:colours[room.players.size%colours.length],score:scores()};room.players.set(sock.id,p); socketToRoom.set(sock.id,room.code); sock.join(room.code); if(!room.hostId)room.hostId=sock.id; reset(room,p); sock.emit('joined',{id:sock.id,roomCode:room.code}); io.to(room.code).emit('state',pub(room)); io.to(room.code).emit('notice',`${p.name} joined`)}
function advance(room){room.nextHoleAt=0;room.holeIndex++; if(room.holeIndex>=courses.length){room.status='finished';room.holeIndex=courses.length-1;return} for(const p of room.players.values())reset(room,p)}
io.on('connection',sock=>{sock.on('createRoom',({name}={})=>{let room={code:code(),hostId:null,status:'lobby',holeIndex:0,players:new Map(),lastSnap:0,nextHoleAt:0};rooms.set(room.code,room);join(sock,room,name)});sock.on('joinRoom',({roomCode,name}={})=>{let room=rooms.get(String(roomCode||'').toUpperCase().trim());if(!room)return sock.emit('joinError','Room not found.');if(room.players.size>=MAX_PLAYERS)return sock.emit('joinError','Room is full.');join(sock,room,name)});sock.on('startGame',()=>{let room=rooms.get(socketToRoom.get(sock.id));if(!room||room.hostId!==sock.id)return;room.status='playing';room.holeIndex=0;room.nextHoleAt=0;for(const p of room.players.values()){p.score=scores();reset(room,p)}io.to(room.code).emit('state',pub(room))});sock.on('hostNextHole',()=>{let room=rooms.get(socketToRoom.get(sock.id));if(!room||room.hostId!==sock.id)return;advance(room);io.to(room.code).emit('state',pub(room))});sock.on('restartGame',()=>{let room=rooms.get(socketToRoom.get(sock.id));if(!room||room.hostId!==sock.id)return;room.status='lobby';room.holeIndex=0;room.nextHoleAt=0;for(const p of room.players.values()){p.score=scores();reset(room,p)}io.to(room.code).emit('state',pub(room))});sock.on('shoot',({dx,dy,powerFactor}={})=>{let room=rooms.get(socketToRoom.get(sock.id)),p=room?.players.get(sock.id);if(!room||room.status!=='playing'||room.nextHoleAt||!p||p.holed||!stopped(p))return;let mag=Math.hypot(+dx||0,+dy||0);if(mag<8)return;let f=clamp(+powerFactor||.25,.08,1),a=Math.atan2(+dy||0,+dx||0),pow=POWER*(cr(room).powerMult||1)*f;p.shotStart={x:p.x,y:p.y};p.settled=false;p.redPenaltyArmed=true;Object.assign(p,{vx:Math.cos(a)*pow,vy:Math.sin(a)*pow,vz:120+280*f,z:1,club:{angle:a,until:Date.now()+260}});p.strokes++;p.score[room.holeIndex]=p.strokes});sock.on('disconnect',()=>{let room=rooms.get(socketToRoom.get(sock.id));if(!room)return;room.players.delete(sock.id);socketToRoom.delete(sock.id);if(room.players.size===0){rooms.delete(room.code);return}if(room.hostId===sock.id)room.hostId=room.players.keys().next().value;io.to(room.code).emit('state',pub(room))})});
function bounceBoundary(p,old){for(const r of boundary){if(circRect(p.x,p.y,BALL,r)){let hx=circRect(p.x,old.y,BALL,r),hy=circRect(old.x,p.y,BALL,r);if(hx&&!hy){p.x=old.x;p.vx*=-.78}else if(hy&&!hx){p.y=old.y;p.vy*=-.78}else{p.x=old.x;p.y=old.y;p.vx*=-.72;p.vy*=-.72}}}}
function ballCollision(room){let ps=[...room.players.values()].filter(p=>!p.holed&&p.z<28);for(let i=0;i<ps.length;i++)for(let j=i+1;j<ps.length;j++){let a=ps[i],b=ps[j],dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy),min=BALL*2;if(d>0&&d<min){let nx=dx/d,ny=dy/d,over=(min-d)/2;a.x-=nx*over;b.x+=nx*over;a.y-=ny*over;b.y+=ny*over;let va=a.vx*nx+a.vy*ny,vb=b.vx*nx+b.vy*ny;a.vx+=(vb*.92-va)*nx;a.vy+=(vb*.92-va)*ny;b.vx+=(va*.92-vb)*nx;b.vy+=(va*.92-vb)*ny}}}
function update(room,p,dt){if(p.holed)return;let c=cr(room),old={x:p.x,y:p.y},air=p.z>8;p.x+=p.vx*dt;p.y+=p.vy*dt;if(air){p.vx+=c.wind.x*dt*5.2;p.vy+=c.wind.y*dt*5.2}p.vz-=GRAV*dt;p.z+=p.vz*dt;if(p.z<0){p.z=0;if(Math.abs(p.vz)>145){p.vz=-p.vz*.28;p.vx*=.88;p.vy*=.88}else p.vz=0}let z=zoneAt(room.holeIndex,p.x,p.y),fr=FRICTION;if(z==='water'&&p.z<20){p.strokes++;p.score[room.holeIndex]=p.strokes;p.x=p.shotStart.x;p.y=p.shotStart.y;p.vx=p.vy=p.z=p.vz=0;p.settled=false;io.to(room.code).emit('notice',`${p.name} landed in water - +1 and replay from shot spot`);return}if(z==='out'&&p.z<20){if(p.redPenaltyArmed){p.strokes++;p.score[room.holeIndex]=p.strokes;p.redPenaltyArmed=false;io.to(room.code).emit('notice',`${p.name} landed in trees/out zone - +1 and bunker-speed roll`)}fr=SAND}else if(z==='sand')fr=SAND;else if(z==='rough')fr=ROUGH;p.vx*=Math.pow(fr,dt*60);p.vy*=Math.pow(fr,dt*60);bounceBoundary(p,old);if(Math.hypot(p.x-c.hole.x,p.y-c.hole.y)<28&&Math.hypot(p.vx,p.vy)<95&&p.z<12){p.x=c.hole.x;p.y=c.hole.y;p.vx=p.vy=p.vz=p.z=0;p.holed=true;p.score[room.holeIndex]=p.strokes||1;io.to(room.code).emit('holePulse',{x:c.hole.x,y:c.hole.y});io.to(room.code).emit('notice',`${p.name} dropped into the cup!`);return}if(Math.hypot(p.vx,p.vy)<STOP&&p.z<1){p.vx=p.vy=0;if(!p.settled){p.settled=true;settle(room,p)}}if(p.club&&Date.now()>p.club.until)p.club=null}
function settle(room,p){let c=cr(room),d=Math.hypot(p.x-c.hole.x,p.y-c.hole.y);if(d<HOLE_R*1.25){p.x=c.hole.x;p.y=c.hole.y;p.holed=true;p.score[room.holeIndex]=p.strokes||1;io.to(room.code).emit('holePulse',{x:c.hole.x,y:c.hole.y});io.to(room.code).emit('notice',`${p.name} sunk the putt!`)}else if(d<HOLE_R*3.35){p.strokes+=1;p.score[room.holeIndex]=p.strokes;p.holed=true;io.to(room.code).emit('holePulse',{x:c.hole.x,y:c.hole.y});io.to(room.code).emit('notice',`${p.name} finished in the +1 gimmie zone`)}else if(d<HOLE_R*5.45){p.strokes+=2;p.score[room.holeIndex]=p.strokes;p.holed=true;io.to(room.code).emit('holePulse',{x:c.hole.x,y:c.hole.y});io.to(room.code).emit('notice',`${p.name} finished in the +2 gimmie zone`)}}
let last=Date.now();setInterval(()=>{let now=Date.now(),dt=Math.min((now-last)/1000,.04);last=now;for(const room of rooms.values()){if(room.status==='playing'){for(const p of room.players.values())update(room,p,dt);ballCollision(room);if(room.players.size&&[...room.players.values()].every(p=>p.holed)&&!room.nextHoleAt){room.nextHoleAt=Date.now()+3500;io.to(room.code).emit('notice',room.holeIndex===8?'Round complete!':'Everyone finished - next hole loading')}if(room.nextHoleAt&&Date.now()>=room.nextHoleAt)advance(room)}if(now-room.lastSnap>SNAP){room.lastSnap=now;io.to(room.code).emit('state',pub(room))}}},TICK);
server.listen(PORT,'0.0.0.0',()=>console.log(`Mini Golf Party v13 running on port ${PORT}`));
