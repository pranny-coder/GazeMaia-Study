import test from 'node:test'
import assert from 'node:assert/strict'
import {square,eyeFeatures,fit,targets,checks,quality,usable} from './core.mjs'
import {reply} from './bot.mjs'
import {Chess} from './chess.mjs'
import {audit} from './audit.mjs'
test('orientation and edges',()=>{
  assert.equal(square(0,0),'a8')
  assert.equal(square(.99,.99,'b'),'a8')
  assert.equal(square(.55,.55),'e4')
  assert.equal(square(1,.9),null)
  assert.equal(square(.1,-.01),null)
})
test('missing eyes and closed eyelids',()=>{
  assert.equal(eyeFeatures([],1),null)
  const p=Array.from({length:478},()=>({x:.5,y:.5}))
  for(const [i,x] of [[33,.2],[133,.4],[362,.6],[263,.8],[468,.3],[473,.7]])p[i].x=x
  assert.equal(eyeFeatures(p,1),null)
  for(const i of [159,386])p[i].y=.45
  assert.equal(eyeFeatures(p,1).length,8)
})
test('calibration recovers synthetic linear relationship',()=>{
  const pred=fit(targets.map(([x,y])=>({target:[x,y],v:[x,-y,1,1,1,1,1,1]})))
  for(const [x,y] of checks){
    const [a,b]=pred([x,-y,1,1,1,1,1,1])
    assert.ok(Math.hypot(a-x,b-y)<.02)
  }
})
test('failed calibration blocks study',()=>{
  assert.ok(quality([1,.5,.6,2,1]).pass)
  assert.ok(!quality([.2,.1,.1,.1,4]).pass)
  assert.ok(!quality([.1,.2,2,2,2]).pass)
})
test('exclude late, early and off-board gaze',()=>{
  const samples=[{t:0,ready:30,square:'e4'},{t:320,ready:330,square:null},{t:730,ready:750,square:'a8'},{t:745,ready:751,square:'b2'}]
  assert.deepEqual(usable({start:1,firstAction:1000,samples}),[samples[2]])
})
test('local opponent replies legally to e4',()=>{
  const board=new Chess()
  board.move('e2e4')
  assert.equal(board.move(reply(board.fen())).color,'b')
})
test('session audit replays game and checks cutoffs and labels',()=>{
  const turn={ply:1,fen:new Chess().fen(),start:5,firstAction:450,commit:500,preActionCount:1,
    target_uci:'e2e4',samples:[{t:150,ready:155,x:.53,y:.53,square:'e4'}]}
  const session={schema:'gazemaia-pilot-v1',study:true,localConsent:true,side:'w',result:'0-1',
    moves:[{uci:'e2e4',san:'e4',commit:500}],validation:{pass:true,errors:[1,1,1,1,1]},turns:[turn]}
  assert.equal(audit(session).withGaze,1)
  assert.equal(audit(session,500).withGaze,0)
  turn.target_uci='d2d4'
  assert.throws(()=>audit(session))
})
