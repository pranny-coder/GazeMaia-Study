// Local-only session audit. Usage: node audit.mjs /path/to/gazemaia-....json
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Chess} from './chess.mjs'
import {quality,square,usable} from './core.mjs'

function requireValid(ok){
  if(!ok)throw new Error('Session format, calibration, timing or move validation failed')
}
export function audit(data,margin=250){
  requireValid(data.schema==='gazemaia-pilot-v1'&&data.study===true&&data.localConsent===true)
  requireValid(['w','b'].includes(data.side)&&data.validation.pass&&quality(data.validation.errors).pass)
  const board=new Chess(),rows=[]
  let last=0
  for(const [i,m] of data.moves.entries()){
    requireValid(Number.isFinite(m.commit)&&m.commit>=last)
    if(board.turn()===data.side){
      const turn=data.turns[rows.length]
      requireValid(turn.ply===i+1 && board.fen()===turn.fen && turn.target_uci===m.uci)
      requireValid(turn.commit===m.commit&&[turn.start,turn.firstAction].every(Number.isFinite)
        &&last<=turn.start&&turn.start<=turn.firstAction&&turn.firstAction<=m.commit)
      let previous=turn.start
      for(const s of turn.samples){
        requireValid([s.x,s.y,s.t,s.ready].every(Number.isFinite)&&previous<=s.t&&s.t<=s.ready
          &&s.ready<=turn.commit&&square(s.x,s.y,data.side)===s.square)
        previous=s.ready
      }
      requireValid(turn.preActionCount===usable(turn).length)
      const samples=usable(turn,margin)
      rows.push({count:samples.length,span:samples.length?samples.at(-1).t-samples[0].t:0})
    }
    const move=board.move(m.uci)
    requireValid(move.lan===m.uci&&move.san===m.san)
    last=m.commit
  }
  requireValid(rows.length===data.turns.length&&rows.length>0)
  return {finished:data.result!=='*',playerMoves:rows.length,marginMs:margin,
    withGaze:rows.filter(r=>r.count>0).length,
    withFiveSamplesOver200ms:rows.filter(r=>r.count>=5&&r.span>=200).length,
    samples:rows.reduce((a,r)=>a+r.count,0),medianErrorSquares:quality(data.validation.errors).medianSquares}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length<3)throw new Error('Pass a downloaded session JSON path.')
  for(const path of process.argv.slice(2)){
    const data=JSON.parse(readFileSync(path,'utf8'))
    console.table([100,250,500].map(m=>audit(data,m)))
  }
}
