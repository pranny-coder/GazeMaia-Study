import {Chess} from './chess.mjs'
import {icon} from './pieces.mjs'
import {square,eyeFeatures,center,fit,targets,checks,quality,usable} from './core.mjs'

const $=id=>document.getElementById(id), video=$('video'), board=$('board')
const clock=()=>performance.now(), color=s=>s==='w'?'White':'Black'
const base='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304'
const model='https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
let chess=new Chess(),side='w',page,session,worker,active,selected,last,botTimer
let epoch=0,detector,stream,predict,cal,raf,geometry,seen=0,lastSeen=0
function show(name){
  page=name
  for(const id of ['home','setup','game','done'])$(id).hidden=id!==name
  $('stop').hidden=name==='home'
  $('error').textContent=''
}
function status(msg,on=false){
  $('status').textContent=msg
  $('status').classList.toggle('on',on)
}
function shutdown(){
  epoch++
  clearTimeout(botTimer)
  worker?.terminate()
  worker=null
  cancelAnimationFrame(raf)
  stream?.getTracks().forEach(t=>t.stop())
  video.srcObject=null
  stream=null
  detector?.close()
  detector=cal=predict=geometry=active=null
  $('overlay').hidden=true
  status('Camera off')
}
function reset(message=''){
  shutdown()
  session=last=selected=null
  chess=new Chess()
  for(const id of ['heat','history','promote','summary','note','guide'])$(id).replaceChildren()
  $('consent').checked=false
  $('start').disabled=true
  show('home')
  draw()
  $('error').textContent=message
}
$('stop').onclick=()=>reset()
$('again').onclick=()=>reset()
$('consent').onchange=()=>$('start').disabled=!$('consent').checked
$('side').onchange=()=>{side=$('side').value;draw()}
function draw(){
  $('you').textContent='You · '+color(side)
  $('you').classList.toggle('white',side==='w')
  $('opponent').classList.toggle('white',side==='b')
  const legal=selected?chess.moves({square:selected,verbose:true}).map(m=>m.to):[]
  board.replaceChildren()
  for(let i=0;i<64;i++){
    const c=i%8,r=i>>3,s=square(c/8,r/8,side),p=chess.get(s)
    const el=document.createElement('div')
    el.dataset.square=s
    el.className=['cell',(c+r)%2?'dark':'',selected===s?'selected':'',legal.includes(s)?'target':'',
      last && (last.from===s||last.to===s)?'last':''].join(' ')
    el.innerHTML=(p?icon(p.type,p.color):'')+(!c?'<i>'+s[1]+'</i>':'')+(r===7?'<b>'+s[0]+'</b>':'')
    board.append(el)
  }
}
function newSession(study){
  side=$('side').value
  session={schema:'gazemaia-pilot-v1',id:crypto.randomUUID(),study,side,
    playerCode:study?$('code').value.trim()||null:null,rapidRating:study?$('rating').valueAsNumber||null:null,
    localConsent:study,opponent:'local-2ply-v1',clock:'performance.now ms',marginMs:250,
    moves:[],turns:[]}
  draw()
}
function rect(){
  const {left,top,width,height}=board.getBoundingClientRect()
  return {left,top,width,height,dpr:devicePixelRatio}
}
function moved(){
  if(!geometry)return false
  const current=rect()
  return Object.keys(geometry).some(k=>Math.abs(current[k]-geometry[k])>.01)
}
function interrupt(reason){
  if(geometry && page==='game' && session.turns.length){
    finish('Interrupted',reason)
  }else reset(reason)
}
for(const name of ['resize','scroll'])window.addEventListener(name,()=>{
  if(moved())interrupt('The board moved. Please restart calibration.')
})
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && session?.study && ['setup','game'].includes(page))interrupt('Tab hidden. Camera stopped.')
})
window.addEventListener('pagehide',()=>{if(page!=='home')reset()})
$('start').onclick=async()=>{
  if(!$('consent').checked||!$('rating').reportValidity())return
  if(!/^[a-zA-Z0-9_-]{0,16}$/.test($('code').value.trim())){
    $('error').textContent='Use only letters, numbers, hyphens or underscores in your code.'
    return
  }
  if(innerWidth<876||innerHeight<620||!navigator.mediaDevices?.getUserMedia){
    $('error').textContent='Use HTTPS or localhost in a desktop browser with a webcam. Enlarge the window to at least 876 × 620.'
    return
  }
  newSession(true)
  show('setup')
  window.scrollTo(0,0)
  $('stage').textContent='CAMERA SETUP'
  $('heading').textContent='Position your face'
  $('guide').textContent='Loading the eye tracker. Allow camera access when prompted.'
  $('begin').hidden=true
  $('calibrate').hidden=false
  $('calibrate').disabled=true
  $('calibrate').textContent='Begin calibration'
  video.className=''
  status('Loading tracker')
  const run=++epoch
  let requesting=false
  try{
    const {FilesetResolver,FaceLandmarker}=await import(base+'/vision_bundle.mjs')
    const wasm=await FilesetResolver.forVisionTasks(base+'/wasm')
    if(run!==epoch)return
    const tracker=await FaceLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:model},runningMode:'VIDEO',numFaces:1})
    if(run!==epoch){tracker.close();return}
    detector=tracker
    requesting=true
    const camera=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720},facingMode:'user'},audio:false})
    if(run!==epoch){camera.getTracks().forEach(t=>t.stop());return}
    stream=camera
    const track=camera.getVideoTracks()[0]
    track.onended=()=>{if(run===epoch)interrupt('Camera disconnected.')}
    video.srcObject=camera
    await video.play()
    if(run!==epoch)return
    $('guide').textContent='Face the light. Keep your head still and your eyes open. When ready, follow the dots with your eyes only.'
    seen=lastSeen=0
    let previous=-1
    function tick(){
      if(run!==epoch)return
      try{
        if(moved()){interrupt('Board position changed. Recalibrate before playing again.');return}
        const t=clock()
        if(video.readyState>=2 && video.currentTime!==previous){
          previous=video.currentTime
          const face=detector.detectForVideo(video,t).faceLandmarks[0]
          const v=eyeFeatures(face,video.videoWidth/video.videoHeight)
          if(v){lastSeen=t;seen++}else seen=0
          if(cal)collect(v,t)
          else if(page==='setup'&&!predict)$('calibrate').disabled=seen<6
          else if(active){
            active.frames++
            if(v){
              const [x,y]=predict(v)
              if(Number.isFinite(x+y))active.samples.push({t,ready:clock(),x,y,square:square(x,y,side)})
            }
          }
        }
        status(t-lastSeen>1200?'Camera on · eyes lost':'Camera on · tracking',true)
        raf=requestAnimationFrame(tick)
      }catch{interrupt('Eye tracking stopped. Check your camera and try again.')}
    }
    tick()
  }catch(err){
    if(run===epoch)reset(requesting?'Camera unavailable. Check browser permissions and close other camera apps.':'Tracker failed to load. Check access to jsDelivr and Google Storage, then retry.')
  }
}
$('calibrate').onclick=()=>{
  const box=rect()
  if(box.top<0||box.top+box.height>innerHeight){
    $('error').textContent='Scroll until the whole board is visible and try again.'
    return
  }
  session.board=geometry=box
  $('error').textContent=''
  video.className='mini'
  $('overlay').hidden=false
  $('calibrate').hidden=true
  $('heading').textContent='Follow the dot'
  $('guide').textContent='Look at the center of each dot until it moves. Blink naturally and keep your head still.'
  cal={index:0,rows:[],errors:[]}
  nextDot()
}
function nextDot(){
  const i=cal.index
  if(i===targets.length)predict=fit(cal.rows)
  const check=i>=targets.length
  cal.target=check?checks[i-targets.length]:targets[i]
  $('stage').textContent=check?'ACCURACY CHECK · '+(i-targets.length+1)+' / 5':'CALIBRATION · '+(i+1)+' / 16'
  $('dot').style.left=cal.target[0]*100+'%'
  $('dot').style.top=cal.target[1]*100+'%'
  cal.frames=[]
  cal.after=clock()+650
}
function collect(v,t){
  if(t<cal.after||!v)return
  cal.frames.push(v)
  if(cal.frames.length<10)return
  const point=center(cal.frames),target=cal.target
  if(!predict)cal.rows.push({v:point,target})
  else{
    const [x,y]=predict(point)
    cal.errors.push(8*Math.hypot(x-target[0],y-target[1]))
  }
  if(++cal.index<targets.length+checks.length){nextDot();return}
  const q=quality(cal.errors)
  session.validation={...q,errors:cal.errors}
  cal=null
  $('overlay').hidden=true
  $('stage').textContent='ACCURACY CHECK'
  $('heading').textContent=q.pass?'Ready to play':'Let’s try again'
  $('guide').textContent='Median error '+q.medianSquares.toFixed(2)+' squares. Largest error '+q.maxSquares.toFixed(2)+' squares. '+(q.pass?'Keep your posture steady. Your gaze will be logged on your turns.':'Improve lighting and keep your face centered. The camera is still on.')
  $('begin').hidden=!q.pass
  if(!q.pass){
    predict=geometry=null
    video.className=''
    $('calibrate').hidden=false
    $('calibrate').textContent='Calibrate again'
  }
}
$('begin').onclick=()=>{if(session.validation?.pass)play()}
$('practice').onclick=()=>{newSession(false);play()}
function play(){
  show('game')
  $('mode').textContent=session.study?'PILOT · GAZE RECORDING':'PRACTICE · CAMERA OFF'
  $('promote').hidden=true
  chess.header('White',side==='w'?'Player':'Computer','Black',side==='b'?'Player':'Computer')
  worker=new Worker('./bot.mjs',{type:'module'})
  worker.onmessage=e=>{if(page==='game'&&chess.turn()!==side)move(e.data)}
  worker.onerror=()=>interrupt('Computer unavailable. Please reload the page.')
  turn()
}
function turn(){
  selected=null
  draw()
  const history=chess.history()
  $('history').innerHTML=history.map((san,i)=>(i%2?'':'<span>'+(i/2+1)+'.</span>')+'<span>'+san+'</span>').join('')
  $('history').scrollTop=$('history').scrollHeight
  if(chess.isGameOver()){
    finish(chess.isCheckmate()?(chess.turn()===side?'You lost':'You won'):'Draw',chess.isCheckmate()?'Checkmate':'Draw by game rules')
    return
  }
  const mine=chess.turn()===side
  $('turn').textContent=mine?(chess.inCheck()?'You’re in check':'Your move'):'Computer’s move'
  $('hint').textContent=mine?'Select your piece, then its destination.':'Waiting for the local opponent.'
  if(mine){
    active={ply:history.length+1,fen:chess.fen(),start:clock(),firstAction:null,samples:[],frames:0}
  }else botTimer=setTimeout(()=>worker.postMessage(chess.fen()),650)
}
function move(input){
  const commit=clock()
  const m=chess.move(input)
  last=m
  if(active){
    active.commit=commit
    active.target_uci=m.lan
    active.preActionCount=usable(active).length
    session.turns.push(active)
    active=null
  }
  session.moves.push({uci:m.lan,san:m.san,commit})
  $('promote').hidden=true
  turn()
}
board.addEventListener('pointerdown',e=>{
  if(!active||!$('promote').hidden)return
  const s=e.target.closest('.cell')?.dataset.square
  if(!s)return
  active.firstAction??=Math.min(e.timeStamp,clock())
  if(e.button!==0)return
  if(chess.get(s)?.color===side){
    selected=selected===s?null:s
    draw()
    return
  }
  if(!selected)return
  const choices=chess.moves({verbose:true,square:selected}).filter(m=>m.to===s)
  if(choices.length>1){
    $('promote').replaceChildren()
    $('promote').hidden=false
    for(const opt of choices){
      const btn=document.createElement('button')
      btn.textContent=({q:'Queen',b:'Bishop',r:'Rook',n:'Knight'})[opt.promotion]
      btn.onclick=()=>move(opt.lan)
      $('promote').append(btn)
    }
  }else if(choices.length)move(choices[0].lan)
  else{selected=null;draw()}
})
$('resign').onclick=()=>finish('You resigned','Resignation')
function finish(outcome,reason){
  shutdown()
  show('done')
  const winner=outcome==='You won'?side:side==='w'?'b':'w'
  session.result=outcome==='Interrupted'?'*':outcome==='Draw'?'1/2-1/2':winner==='w'?'1-0':'0-1'
  session.termination=reason
  chess.header('Result',session.result)
  session.pgn=chess.pgn()
  $('result').textContent=outcome
  const total=session.turns.length
  $('summary').textContent=reason+' · '+total+' player moves.'
  $('save').hidden=!session.study||!total
  $('heat').hidden=!session.study||!total
  $('note').textContent='Practice game. No gaze data collected.'
  if(session.study){
    const samples=session.turns.flatMap(t=>usable(t))
    const counts={}
    for(const s of samples)counts[s.square]=(counts[s.square]||0)+1
    const peak=Math.max(1,...Object.values(counts))
    $('heat').replaceChildren()
    for(let i=0;i<64;i++){
      const sq=square(i%8/8,(i>>3)/8,side),n=counts[sq]||0
      const cell=document.createElement('div')
      cell.title=sq+' · '+n+' samples'
      cell.style.background='rgba(15,104,88,'+Math.sqrt(n/peak)+')'
      $('heat').append(cell)
    }
    const hits=session.turns.filter(t=>t.preActionCount>0).length
    $('summary').textContent+=' '+hits+' moves with pre-action gaze, '+samples.length+' on-board samples.'
    $('note').textContent=total?'Darker squares have more gaze samples before your first click. Save privately before leaving. Nothing has been uploaded.':'No completed player moves to save.'
  }
}
function save(body,ext){
  const a=document.createElement('a')
  a.download='gazemaia-'+session.id+'.'+ext
  a.href=URL.createObjectURL(new Blob([body],{type:ext==='json'?'application/json':'text/plain'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
$('save').onclick=()=>save(JSON.stringify(session),'json')
$('pgn').onclick=()=>save(session.pgn,'pgn')
reset()
